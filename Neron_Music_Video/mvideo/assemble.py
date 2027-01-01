# -*- coding: utf-8 -*-
"""Сборка клипа Neron Music Video (вехи M5–M6) / clip assembly (milestones M5–M6).

RU: Логика этапа «🎞 Сборка клипа», без привязки к HTTP (роуты — в routes.py):
      берёт отрендеренные сцены (render/scenes/...), склеивает их по порядку
      раскадровки, подрезает каждую часть до её плановой длительности (синхрон
      с песней), накладывает звук утверждённой песни и собирает клипы форматов
      через ffmpeg (imageio-ffmpeg):
        • черновик (draft): размер базы формата (16:9 1344×768, 9:16 768×1344,
          1:1 1024×1024, 4:5 896×1120);
        • финал (final): размер после RelayVSR ×2 (2688×1536, 1536×2688,
          2048×2048, 1792×2240). Если сцены отрендерены в HD (RelayVSR ×2 на
          этапе «Сцена»), финал получает настоящий 2K; иначе — аккуратный
          Lanczos-апскейл (в паспорте отмечается upscale: relayvsr | lanczos).
      Формат: основной рендер (16:9) или собственные рендеры сцены для формата
      с adapt="regen"; перекадрирование — cover-кроп с фокусом сцены (focus).
      Опции (render.settings): Clarity-грейд (контраст/резкость/насыщенность),
      титры (название/исполнитель: intro, lower_third, end).
      Файлы: render/draft/<fmt>/clip_<fmt>.mp4, render/final/<fmt>/clip_<fmt>.mp4,
      render/assemble_job.json; паспорт: render.formats{fmt: {...}}, render.status.

EN: Clip assembly stage logic, HTTP-agnostic. Concatenates rendered scene parts
    with exact per-part trims (song sync), muxes the approved song, and builds
    per-format draft (base size) and final (2× size) MP4s with ffmpeg
    (cover-crop reframing with scene focus, optional `regen` scene renders,
    optional Clarity grade and title overlays).
"""

import base64
import io
import os
from bisect import bisect_left
from PIL import Image
import shutil
import subprocess
import threading
import time
import traceback
import uuid

from . import APP
from . import formats as F
from . import passport as P
from . import scene as SC
from . import storyboard as SB
from .i18n import MESSAGES, ApiError, bi

GateError = P.GateError

ASSEMBLE_VERSION = 1
FPS = 24
POLL_SECONDS = 0.4
ENCODE_TIMEOUT = 7200.0
CRF = {"draft": 24, "final": 18}
PRESET = {"draft": "veryfast", "final": "medium"}
QUALITIES = ("draft", "final")

_CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

_STATE_LOCK = threading.RLock()
_JOBS = {}                  # slug -> живая задача сборки
TAG = "[Neron MV]"


class _JobCancelled(Exception):
    pass


class _AsmError(Exception):
    def __init__(self, key, text=""):
        self.key = key
        self.text = text or ""
        super().__init__(text or key)


# ---------------------------------------------------------------------------
#  Пути / paths
# ---------------------------------------------------------------------------


def _load(slug):
    slug = str(slug or "").strip().lower()
    if not slug:
        raise ApiError("bad_request", 400)
    pp = P.load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + slug)
    return pp


def _render_dir(slug):
    d = os.path.join(P.project_dir(slug), "render")
    os.makedirs(d, exist_ok=True)
    return d


def _job_path(slug):
    return os.path.join(_render_dir(slug), "assemble_job.json")


def _out_rel(fmt, quality):
    fid = SB.FMT_IDS.get(fmt, str(fmt).replace(":", "x"))
    sub = "draft" if quality == "draft" else "final"
    return "render/%s/%s/clip_%s.mp4" % (sub, fid, fid)


def _size(fmt, quality):
    item = F.FORMATS.get(fmt, F.FORMATS[F.PRIMARY_FORMAT])
    return tuple(int(x) for x in item["final" if quality == "final" else "base"])


def _ffmpeg_exe():
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        return exe if exe and os.path.isfile(exe) else ""
    except Exception:
        return ""


def _font_path():
    cands = [
        os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "arialbd.ttf"),
        os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "arial.ttf"),
        os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", "segoeuib.ttf"),
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for p in cands:
        if os.path.isfile(p):
            return p
    return ""


def info():
    return {
        "ffmpeg": bool(_ffmpeg_exe()),
        "ffmpeg_exe": _ffmpeg_exe(),
        "font": os.path.basename(_font_path()) if _font_path() else "",
        "qualities": list(QUALITIES), "fps": FPS,
        "formats": F.formats_public(),
        "clarity_filters": True, "clarity_filter": _clarity_filter({}),
        "clarity_defaults": {"brightness": 0.01, "contrast": 1.05, "saturation": 1.06, "sharpness": 0.45, "gamma": 1.0},
        "titles": bool(_font_path()),
        "version": ASSEMBLE_VERSION,
    }


# ---------------------------------------------------------------------------
#  Источники по формату / format sources
# ---------------------------------------------------------------------------


def _resolve_format_sources(slug, pp, board, fmt):
    """Части видео для формата: свои рендеры (regen) или основной рендер. → (parts, missing)."""
    enabled = SB._enabled_formats(pp)
    primary = enabled[0]
    fmts_cfg = (pp.get("settings") or {}).get("formats") or {}
    adapt = str((fmts_cfg.get(fmt) or {}).get("adapt") or "reframe")
    renders = (pp.get("render") or {}).get("scenes") or {}
    out, missing = [], []
    for scene in board.get("scenes") or []:
        sid = str(scene.get("id") or "")
        plan = SC._scene_parts(scene)
        rels = []
        own = (renders.get(sid) or {}).get(fmt) if isinstance(renders.get(sid), dict) else None
        if fmt != primary and adapt == "regen" and isinstance(own, dict):
            cand = list(own.get("parts") or [])
            if len(cand) == len(plan) and all(SC._part_current(slug, pp, scene, fmt, i, plan, board=board) for i in range(len(plan))):
                rels = cand
        if not rels:
            ent = (renders.get(sid) or {}).get(primary) if isinstance(renders.get(sid), dict) else None
            cand = list(ent.get("parts") or []) if isinstance(ent, dict) else []
            if len(cand) == len(plan) and all(SC._part_current(slug, pp, scene, primary, i, plan, board=board) for i in range(len(plan))):
                rels = cand
        if not rels:
            missing.append(sid)
            continue
        focus = SB._scene_focus(scene)
        for pi, (off, sec) in enumerate(plan):
            out.append({"scene": scene, "path": P.existing_in_project(slug, rels[pi]),
                        "seconds": float(sec), "focus": focus,
                        "first": round((float(scene["start"]) + off) * FPS)})
    return out, missing


def _all_scenes_hd(pp):
    renders = (pp.get("render") or {}).get("scenes") or {}
    seen = False
    for sid, fmts in renders.items():
        if not isinstance(fmts, dict):
            continue
        for fmt, ent in fmts.items():
            if isinstance(ent, dict):
                seen = True
                if not ent.get("hd"):
                    return False
    return seen


def _output_current(slug, pp, rel, parts, missing):
    if not rel or missing or not parts:
        return False
    output = P.existing_in_project(slug, rel)
    audio = P.existing_in_project(slug, (pp.get("song") or {}).get("audio_file") or "")
    if not output or not audio:
        return False
    try:
        stamp = os.path.getmtime(output)
        if stamp < (pp.get("render") or {}).get("assembly_changed", 0):
            return False
        return os.path.getmtime(audio) <= stamp and all(os.path.getmtime(p["path"]) <= stamp for p in parts)
    except OSError:
        return False


def _formats_state(slug, pp, board):
    fmts_cfg = (pp.get("settings") or {}).get("formats") or {}
    finfo = (pp.get("render") or {}).get("formats") or {}
    out = []
    for fmt in F.FORMAT_ORDER:
        cfg = fmts_cfg.get(fmt) or {}
        info_f = finfo.get(fmt) if isinstance(finfo.get(fmt), dict) else {}
        enabled = bool(cfg.get("enabled", fmt in F.DEFAULT_ENABLED))
        parts, missing = _resolve_format_sources(slug, pp, board, fmt)
        out.append({
            "id": fmt, "enabled": enabled, "adapt": cfg.get("adapt") or "reframe",
            "base": list(F.FORMATS[fmt]["base"]), "final": list(F.FORMATS[fmt]["final"]),
            "draft_file": info_f.get("draft_file") or "", "final_file": info_f.get("final_file") or "",
            "draft_exists": _output_current(slug, pp, info_f.get("draft_file"), parts, missing),
            "final_exists": _output_current(slug, pp, info_f.get("final_file"), parts, missing),
            "missing_scenes": missing, "parts": len(parts), "upscale": info_f.get("upscale") or "",
            "width": info_f.get("width"), "height": info_f.get("height"),
            "titles": bool(info_f.get("titles")), "clarity": bool(info_f.get("clarity")),
            "note": info_f.get("note") or "", "updated": info_f.get("updated"),
        })
    return out


# ---------------------------------------------------------------------------
#  ffmpeg / command builder
# ---------------------------------------------------------------------------


def _title_lines(pp, board, st):
    song = pp.get("song") or {}
    meta = pp.get("meta") or {}
    text = str(st.get("titles_text") or "").strip() or str(song.get("title") or "").strip() or str(meta.get("title") or "").strip()
    artist = str(st.get("titles_artist") or "").strip() or str(meta.get("artist") or "").strip()
    clean = lambda s: " ".join(str(s or "").replace("\r", " ").replace("\n", " ").split())[:120]
    return clean(text), clean(artist)


def _clarity_filter(st):
    """ffmpeg-фильтр «✨ Студия (Clarity)» из настроек render.settings (яркость/контраст/насыщенность/гамма/резкость)."""
    def _num(key, default, lo, hi):
        try:
            v = float(st.get(key))
        except (TypeError, ValueError):
            v = float(default)
        return max(lo, min(hi, v))
    br = _num("clarity_brightness", 0.01, -0.5, 0.5)
    ct = _num("clarity_contrast", 1.05, 0.3, 2.5)
    sa = _num("clarity_saturation", 1.06, 0.0, 2.5)
    ga = _num("clarity_gamma", 1.0, 0.3, 2.5)
    sh = _num("clarity_sharpness", 0.45, 0.0, 2.5)
    parts = ["eq=contrast=%.3f:brightness=%.3f:saturation=%.3f:gamma=%.3f" % (ct, br, sa, ga)]
    if sh > 0.0005:
        parts.append("unsharp=5:5:%.3f:5:5:0.0" % sh)
    return ",".join(parts)


def _frame_grades(st, scene, indices):
    """Frame overrides use the local scene clock, including across H3 parts."""
    sid = scene["id"]
    overrides = st.get("clarity_frames") or {}
    anchors = {int(k[len(sid)+1:]): v for k, v in overrides.items()
               if k.startswith(sid + "@") and k[len(sid)+1:].isdecimal()}
    keys = sorted(anchors)
    base = overrides.get(sid) or (st if st.get("clarity") else None)
    for i in indices:
        if i in anchors:
            yield anchors[i]
        elif st.get("clarity_interpolate") and keys and keys[0] < i < keys[-1]:
            j = bisect_left(keys, i)
            a, b = keys[j-1], keys[j]
            t = (i-a)/(b-a)
            yield {k: anchors[a][k]*(1-t) + anchors[b][k]*t for k, *_ in SC.CLARITY_RANGES}
        else:
            yield base


def _grade_chain(grades):
    # Each filter runs only on its own disjoint frame ranges. No double grading.
    spans = {}
    previous = None
    for n, grade in enumerate(grades):
        filt = _clarity_filter(grade) if grade else ""
        if filt:
            if filt == previous:
                spans[filt][-1][1] = n
            else:
                spans.setdefault(filt, []).append([n, n])
        previous = filt
    chain = []
    for filt, runs in spans.items():
        if runs == [[0, len(grades)-1]]:
            return filt
        cond = "+".join(f"eq(n,{a})" if a == b else f"between(n,{a},{b})" for a,b in runs)
        chain.extend(f"{part}:enable='{cond}'" for part in filt.split(","))
    return ",".join(chain)


def clarity_page(slug, body):
    pp = _load(slug)
    board = SB._load_board(slug)
    fmt = SB._enabled_formats(pp)[0]
    step = int(body.get("step", 5))
    if step not in (1, 2, 5, 10, 24):
        raise ApiError("bad_request", 400)
    start = max(0, int(body.get("start", 0)))
    total = round(float(board.get("duration") or 0)*FPS)
    wanted = range(start, min(total, start + 16*step), step)
    parts, missing = _resolve_format_sources(slug, pp, board, fmt)
    st = SC._settings(pp)
    if body.get("preview"):
        st["clarity_frames"] = SC._clean_clarity_frames(body.get("clarity_frames"))
        st.update(SC._clean_clarity_frames({"global": body.get("global")}).get("global", {}))
        st["clarity"] = bool(body.get("clarity"))
        st["clarity_interpolate"] = bool(body.get("interpolate"))
    w, h = _size(fmt, "draft")
    scale = 448/max(w,h)
    w, h = round(w*scale/2)*2, round(h*scale/2)*2
    rows = []
    for part in parts:
        first = part["first"]
        points = [n for n in wanted if first <= n < first + round(part["seconds"]*FPS)]
        if not points:
            continue
        sc = part["scene"]
        local = [n-round(sc["start"]*FPS) for n in points]
        grades = list(_frame_grades(st, sc, local))
        select = "+".join(f"eq(n,{n-first})" for n in points)
        filters = [f"fps={FPS}", "tpad=stop_mode=clone:stop=1", f"select='{select}'"]
        if body.get("preview"):
            chain = _grade_chain(grades)
            if chain:
                filters.append(chain)
        filters.append(f"scale={w}:{h}:flags=area")
        cmd = [_ffmpeg_exe(), "-nostdin", "-v", "error", "-i", part["path"],
               "-vf", ",".join(filters), "-fps_mode", "passthrough", "-frames:v", str(len(points)),
               "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]
        raw = subprocess.run(cmd, capture_output=True, timeout=60, check=True, creationflags=_CREATE_NO_WINDOW).stdout
        size = w*h*3
        for j, n in enumerate(points):
            if len(raw) < (j+1)*size:
                raise ApiError("assemble.failed", 409, text=f"{sc['id']}: отсутствует кадр {n+1}")
            buf = io.BytesIO()
            Image.frombytes("RGB", (w,h), raw[j*size:(j+1)*size]).save(buf, "JPEG", quality=90)
            rows.append({"frame": n, "scene": sc["id"], "id": f"{sc['id']}@{local[j]}",
                         "jpeg": base64.b64encode(buf.getvalue()).decode("ascii")})
    return {"frames": rows, "total": total, "missing": missing, "format": fmt}


def _build_cmd(pp, board, fmt, quality, st, parts, out_abs, tmp_dir, use_titles=True):
    exe = _ffmpeg_exe()
    if not exe:
        raise _AsmError("assemble.no_ffmpeg", "")
    W, H = _size(fmt, quality)
    dur = max(0.5, float(board.get("duration") or 0.0))
    cmd = [exe, "-nostdin", "-y", "-v", "error"]
    for p in parts:
        cmd += ["-i", p["path"]]
    audio_abs = P.existing_in_project(pp.get("slug") or "", (pp.get("song") or {}).get("audio_file") or "")
    if not audio_abs:
        raise _AsmError("assemble.failed", "song audio file is missing")
    audio_idx = len(parts)
    silent = pp["song"].get("engine") == "silent"
    if not silent:
        cmd += ["-i", audio_abs]
    fc = []
    grade_used = False
    for i, p in enumerate(parts):
        fx = SB._clamp01((p.get("focus") or [0.5, 0.5])[0])
        fy = SB._clamp01((p.get("focus") or [0.5, 0.5])[1])
        frames = max(1, round(float(p["seconds"]) * FPS))
        # Покадровый Clarity: у каждой сцены/кадра свой грейд (переопределение или общий).
        scene = p["scene"]
        offset = p.get("first", round(scene["start"]*FPS)) - round(scene["start"]*FPS)
        gflt = _grade_chain(list(_frame_grades(st, scene, range(offset, offset+frames))))
        if gflt:
            grade_used = True
            gchain = "," + gflt
        else:
            gchain = ""
        fc.append(
            "[%d:v]fps=%d,scale=%d:%d:force_original_aspect_ratio=increase:flags=lanczos,"
            "crop=%d:%d:(in_w-out_w)*%.4f:(in_h-out_h)*%.4f,setsar=1,"
            "tpad=stop_mode=clone:stop=1,trim=end_frame=%d,setpts=PTS-STARTPTS%s[v%d]" % (
                i, FPS, W, H, W, H, fx, fy, frames, gchain, i))
    fc.append("".join("[v%d]" % i for i in range(len(parts))) +
              "concat=n=%d:v=1:a=0,settb=1/%d,setpts=N[vc]" % (len(parts), FPS))
    cur = "vc"
    title_used = False
    if use_titles and st.get("titles_enabled"):
        text, artist = _title_lines(pp, board, st)
        font = _font_path()
        if font and (text or artist):
            try:
                shutil.copy2(font, os.path.join(tmp_dir, "title_font.ttf"))
                lines = []
                if text:
                    lines.append((text, max(18, int(round(H * 0.055))), 0.40))
                if artist:
                    lines.append((artist, max(14, int(round(H * 0.033))), 0.40 + 0.075))
                mode = st.get("titles_mode") or "intro"
                tsec = max(1.0, float(st.get("titles_seconds") or 4.0))
                if mode == "lower_third":
                    start = 1.5
                    end = min(dur, start + tsec)
                    x_expr = "w*0.06"
                    y_base = 0.80
                    sizes = [(l[0], max(16, int(round(H * 0.040))), y_base),
                             (l[0] if False else None, 0, 0)]
                    seq = []
                    if text:
                        seq.append((text, max(16, int(round(H * 0.040))), y_base))
                    if artist:
                        seq.append((artist, max(12, int(round(H * 0.028))), y_base + 0.060))
                    items = seq
                elif mode == "end":
                    start = max(0.0, dur - tsec)
                    end = dur
                    x_expr = "(w-text_w)/2"
                    items = [(l[0], l[1], l[2]) for l in lines]
                else:
                    start = 0.0
                    end = min(dur, tsec)
                    x_expr = "(w-text_w)/2"
                    items = [(l[0], l[1], l[2]) for l in lines]
                k = 0
                for (txt, fs, yfrac) in items:
                    tf = "title_%d.txt" % k
                    with open(os.path.join(tmp_dir, tf), "w", encoding="utf-8", newline="\n") as fh:
                        fh.write(txt)
                    y = int(round(H * yfrac))
                    nxt = "vt%d" % k
                    alpha = "if(lt(t,%.2f),t/%.2f,if(gt(t,%.2f),(%.2f-t)/%.2f,1))" % (
                        start + 0.6, 0.6, max(start + 0.6, end - 0.8), end, 0.8)
                    filt = ("drawtext=fontfile=title_font.ttf:textfile=%s:fontcolor=white:fontsize=%d:"
                            "borderw=3:bordercolor=black@0.7:x=%s:y=%d:enable='between(t,%.2f,%.2f)':alpha='%s'" % (
                                tf, int(fs), x_expr, y, start, end, alpha))
                    fc.append("[%s]%s[%s]" % (cur, filt, nxt))
                    cur = nxt
                    k += 1
                title_used = k > 0
            except Exception:
                title_used = False
    graph = ";".join(fc)
    if len(graph) > 12000:
        script = os.path.join(tmp_dir, "clarity.ffgraph")
        with open(script, "w", encoding="utf8") as f:
            f.write(graph)
        cmd += ["-filter_complex_script", script]
    else:
        cmd += ["-filter_complex", graph]
    cmd += ["-map", "[%s]" % cur]
    cmd += ["-an"] if silent else ["-map", "%d:a:0" % audio_idx, "-c:a", "aac", "-b:a", "192k"]
    cmd += ["-t", "%.3f" % dur, "-r", str(FPS), "-c:v", "libx264", "-preset", PRESET[quality],
            "-crf", str(CRF[quality]), "-pix_fmt", "yuv420p",
            "-movflags", "+faststart", "-max_muxing_queue_size", "4096", out_abs]
    return cmd, title_used, grade_used


def _run_ffmpeg(job, cmd, cwd, timeout=ENCODE_TIMEOUT):
    proc = subprocess.Popen(cmd, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, creationflags=_CREATE_NO_WINDOW)
    job["_proc"] = proc
    t0 = time.time()
    cancelled = False
    try:
        while proc.poll() is None:
            if job.get("cancel"):
                cancelled = True
                try:
                    proc.terminate()
                except Exception:
                    pass
                time.sleep(0.5)
                if proc.poll() is None:
                    try:
                        proc.kill()
                    except Exception:
                        pass
                break
            if time.time() - t0 > timeout:
                try:
                    proc.kill()
                except Exception:
                    pass
                raise _AsmError("assemble.failed", "ffmpeg timeout after %d s" % int(timeout))
            time.sleep(POLL_SECONDS)
        try:
            out, err = proc.communicate(timeout=15)
        except Exception:
            out, err = b"", b""
    finally:
        job["_proc"] = None
    if cancelled:
        raise _JobCancelled()
    if proc.returncode != 0:
        tail = err.decode("utf-8", errors="replace").strip().splitlines()[-6:]
        raise _AsmError("assemble.failed", "ffmpeg: " + " | ".join(tail)[-700:])
    return proc.returncode


# ---------------------------------------------------------------------------
#  Задача сборки / assembly job
# ---------------------------------------------------------------------------


def _snapshot_job(job):
    if not isinstance(job, dict):
        return None
    keys = ("id", "state", "kind", "stage", "started", "finished", "error_key", "error", "progress",
            "current", "total", "done_count", "format", "quality", "formats", "force", "result")
    snap = {k: job.get(k) for k in keys}
    snap["formats"] = list(job.get("formats") or [])
    snap["result"] = dict(job.get("result") or {})
    snap["cancel"] = bool(job.get("cancel"))
    return snap


def _persist_job(slug, job):
    try:
        P.write_json(_job_path(slug), _snapshot_job(job), backup=False)
    except Exception as e:          # pragma: no cover
        print(TAG, "assemble job persist:", e)


def _other_busy():
    try:
        with SC._STATE_LOCK:
            if SC._JOBS:
                return True
    except Exception:
        pass
    return SC._other_busy()


def _own_busy(slug):
    with _STATE_LOCK:
        return _JOBS.get(slug) is not None


def state_pack(slug, pp=None, board=None, job=None):
    pp = pp or _load(slug)
    board = board if board is not None else SB._load_board(slug)
    if job is None:
        with _STATE_LOCK:
            live = _JOBS.get(slug)
            if live is not None:
                job = _snapshot_job(live)
    if job is None:
        saved = P.read_json(_job_path(slug))
        job = saved if isinstance(saved, dict) else None
    render = dict(pp.get("render") or {})
    st = SC._settings(pp)
    fstate = _formats_state(slug, pp, board)
    en = [f for f in fstate if f["enabled"]]
    sstats = SC._scene_stats(slug, pp, board)
    tunes = _title_lines(pp, board, st)
    scenes_pub = []
    for si, sc in enumerate(board.get("scenes") or []):
        fr = {}
        for fk, rel in (sc.get("frames") or {}).items():
            if rel and P.existing_in_project(slug, rel):
                fr[fk] = rel
        scenes_pub.append({
            "id": str(sc.get("id") or ""), "index": int(sc.get("index") if sc.get("index") is not None else si),
            "start": float(sc.get("start") or 0.0), "end": float(sc.get("end") or 0.0),
            "type": str(sc.get("type") or ""), "title": str(sc.get("title") or ""),
            "text": str(sc.get("text") or "")[:240], "frames": fr,
        })
    return {
        "slug": slug, "project": pp, "song_approved": bool(P.song_approved(pp)),
        "storyboard_approved": bool(P.storyboard_approved(pp)),
        "storyboard_stale": bool(P.storyboard_stale(pp)),
        "render": render, "settings": st, "job": job, "scenes": scenes_pub,
        "formats": fstate, "enabled_formats": [f["id"] for f in en],
        "primary_format": (en[0]["id"] if en else F.PRIMARY_FORMAT),
        "scenes_stats": sstats,
        "finals_done": sum(1 for f in en if f["final_exists"]),
        "drafts_done": sum(1 for f in en if f["draft_exists"]),
        "finals_total": len(en),
        "titles_preview": {"text": tunes[0], "artist": tunes[1]},
        "renders_stale": bool(sstats["scenes"] and int(render.get("revision") or 0) != int(board.get("revision") or 0)),
        "formats_public": F.formats_public(),
        "limits": {"fps": FPS, "qualities": list(QUALITIES)},
        "unchanged": False,
    }


def job_status(slug):
    pp = _load(slug)
    job = None
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is not None:
            job = _snapshot_job(live)
    if job is None:
        saved = P.read_json(_job_path(slug))
        if isinstance(saved, dict):
            job = saved
            if job.get("state") in ("running", "queued"):
                job["state"] = "error"
                job["error_key"] = "assemble.interrupted"
                job["error"] = ""
                job["finished"] = job.get("finished") or time.time()
                try:
                    P.write_json(_job_path(slug), job, backup=False)
                except Exception:
                    pass
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["render"]["error"] = "assemble.interrupted"
                        cur["render"]["updated"] = time.time()
                        try:
                            pp = P.save_project(cur)
                        except Exception:
                            pass
    return state_pack(slug, pp=pp, job=job)


def start_assemble(slug, formats=None, quality="final", force=False):
    """Запустить фоновую сборку клипов (draft/final) выбранных форматов."""
    quality = str(quality or "final").strip().lower()
    if quality not in QUALITIES:
        raise ApiError("bad_request", 400)
    pp = _load(slug)
    P.require_song_approved(pp)
    # Раскадровка для сборки не нужна: достаточно готовых отрендеренных сцен и утверждённой песни (§38 п.8).
    board = SB._load_board(slug)
    scenes = board.get("scenes") or []
    if not scenes:
        raise ApiError("storyboard.empty", 400)
    with _STATE_LOCK:
        if _JOBS:
            raise ApiError("assemble.busy", 409)
        if _other_busy():
            raise ApiError("assemble.other_busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = SB._load_board(slug)
        if not _ffmpeg_exe():
            raise ApiError("assemble.no_ffmpeg", 409)
        enabled = SB._enabled_formats(pp)
        req = [f for f in enabled if (not formats or f in set(formats))]
        if not req:
            req = enabled
        ops = []
        missing_all = []
        for fmt in req:
            parts, missing = _resolve_format_sources(slug, pp, board, fmt)
            if missing:
                missing_all.extend(missing)
                continue
            rel = _out_rel(fmt, quality)
            if not force and _output_current(slug, pp, rel, parts, missing):
                continue
            ops.append({"format": fmt, "quality": quality, "rel": rel})
        if missing_all:
            uniq = sorted(set(missing_all))
            raise ApiError("assemble.missing_scenes", 409, text=bi("assemble.missing_scenes") + ": " + ", ".join(uniq),
                           missing=uniq)
        if not ops:
            pack = state_pack(slug, pp, board)
            pack["unchanged"] = True
            return pack
        job = {
            "id": uuid.uuid4().hex[:12], "state": "running", "kind": "assemble", "slug": slug,
            "stage": "encode", "started": time.time(), "finished": None, "error_key": "", "error": "",
            "progress": 0.01, "current": "", "total": len(ops), "done_count": 0,
            "format": "", "quality": quality, "formats": [o["format"] for o in ops],
            "force": bool(force), "result": {}, "cancel": False, "ops": ops,
        }
        _JOBS[slug] = job
        _persist_job(slug, job)
        try:
            pp["render"]["error"] = ""
            pp["render"]["updated"] = time.time()
            pp = P.save_project(pp)
        except Exception:
            pass
    th = threading.Thread(target=_run_assemble_job, args=(slug, job), daemon=True, name="neron-mv-assemble")
    th.start()
    pack = state_pack(slug, pp, board)
    pack["job"] = _snapshot_job(job)
    pack["unchanged"] = False
    return pack


def _run_assemble_job(slug, job):
    ops = list(job.get("ops") or [])
    error_key, error_text = "", ""
    t_start = time.time()
    done_files = []
    try:
        for n, op in enumerate(ops):
            if job.get("cancel"):
                raise _JobCancelled()
            fmt = str(op.get("format") or "")
            quality = str(op.get("quality") or "final")
            rel = str(op.get("rel") or _out_rel(fmt, quality))
            pp = _load(slug)
            board = SB._load_board(slug)
            st = SC._settings(pp)
            parts, missing = _resolve_format_sources(slug, pp, board, fmt)
            if missing:
                raise _AsmError("assemble.missing_scenes", ", ".join(sorted(set(missing))))
            output = os.path.join(P.project_dir(slug), *rel.split("/"))
            os.makedirs(os.path.dirname(output), exist_ok=True)
            tmp_dir = os.path.join(_render_dir(slug), "tmp", "%s_%s" % (fmt.replace(":", "x"), quality))
            shutil.rmtree(tmp_dir, ignore_errors=True)
            os.makedirs(tmp_dir, exist_ok=True)
            dest = os.path.join(tmp_dir, "assembled.mp4")
            job["stage"] = "encode"
            job["format"] = fmt
            job["current"] = "%s · %s (%d×%d)" % (fmt, quality, *_size(fmt, quality))
            _persist_job(slug, job)
            W, H = _size(fmt, quality)
            cmd, title_used, grade_used = _build_cmd(pp, board, fmt, quality, st, parts, dest, tmp_dir, use_titles=True)
            note = ""
            try:
                _run_ffmpeg(job, cmd, tmp_dir)
            except _AsmError as e1:
                low = str(e1.text).lower()
                if st.get("titles_enabled") and ("drawtext" in low or "font" in low or "textfile" in low):
                    note = "titles skipped: " + str(e1.text)[:160]
                    try:
                        if os.path.exists(dest):
                            os.remove(dest)
                    except OSError:
                        pass
                    cmd2, title_used, grade_used = _build_cmd(pp, board, fmt, quality, st, parts, dest, tmp_dir, use_titles=False)
                    _run_ffmpeg(job, cmd2, tmp_dir)
                else:
                    raise
            if not os.path.isfile(dest) or os.path.getsize(dest) <= 0:
                raise _AsmError("assemble.failed", "ffmpeg finished without output for " + fmt)
            import av
            with av.open(dest) as media:
                expected = round(float(board["duration"]) * FPS)
                actual = media.streams.video[0].frames
                if actual != expected or bool(media.streams.audio) != (pp["song"].get("engine") != "silent"):
                    raise _AsmError("assemble.failed", "Проверка MP4: %d/%d кадров, аудиодорожек: %d" %
                                    (actual, expected, len(media.streams.audio)))
            os.replace(dest, output)
            shutil.rmtree(tmp_dir, ignore_errors=True)
            done_files.append(rel)
            with _STATE_LOCK:
                cur = _load(slug)
                rb = cur["render"]
                fdict = rb.setdefault("formats", {}).setdefault(fmt, {})
                now = time.time()
                hd_src = quality == "final" and _all_scenes_hd(cur)
                fdict.update({
                    "updated": now, "width": int(W), "height": int(H),
                    "quality": quality, "titles": bool(title_used), "clarity": bool(grade_used),
                })
                if note:
                    fdict["note"] = note
                if quality == "draft":
                    fdict["draft_file"] = rel
                    fdict["draft_updated"] = now
                else:
                    fdict["final_file"] = rel
                    fdict["final_updated"] = now
                    fdict["upscale"] = "relayvsr" if hd_src else "lanczos"
                    fdict["status"] = "done"
                en = SB._enabled_formats(cur)
                all_final = all(isinstance((rb.get("formats") or {}).get(f), dict)
                                and (rb["formats"][f].get("final_file")) for f in en)
                any_file = any(isinstance((rb.get("formats") or {}).get(f), dict) and
                               ((rb["formats"][f].get("final_file")) or (rb["formats"][f].get("draft_file"))) for f in en)
                rb["status"] = "done" if all_final else ("draft" if any_file else "none")
                rb["error"] = ""
                rb["updated"] = now
                P.save_project(cur)
            job["done_count"] = n + 1
            job["progress"] = round(float(n + 1) / max(1, len(ops)), 4)
            _persist_job(slug, job)
        job["state"] = "done"
        job["finished"] = time.time()
        job["progress"] = 1.0
        job["stage"] = "done"
        job["current"] = ""
        job["result"] = {"formats": [o["format"] for o in ops], "quality": job.get("quality"),
                         "files": done_files, "seconds": round(time.time() - t_start, 1)}
    except _JobCancelled:
        error_key, error_text = "assemble.cancelled", ""
    except _AsmError as e:
        error_key, error_text = e.key, e.text
        if job.get("cancel"):
            error_key = "assemble.cancelled"
    except GateError as e:
        error_key = getattr(e, "key", "assemble.failed")
        if error_key not in MESSAGES:
            error_key = "assemble.failed"
        error_text = str(e)
    except Exception as e:
        error_key, error_text = "assemble.failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print(TAG, "assemble job failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            if error_key not in ("assemble.cancelled",):
                print(TAG, "сборка: %s %s" % (error_key, error_text))
            try:
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["render"]["error"] = error_key
                        cur["render"]["updated"] = time.time()
                        P.save_project(cur)
            except Exception:
                pass
        try:
            _persist_job(slug, job)
        except Exception:
            pass
        with _STATE_LOCK:
            if _JOBS.get(slug) is job:
                del _JOBS[slug]


def cancel_assemble(slug):
    _load(slug)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is None:
            return job_status(slug)
        live["cancel"] = True
        snap = _snapshot_job(live)
        proc = live.get("_proc")
    if proc is not None:
        try:
            proc.terminate()
        except Exception:
            pass
    pack = state_pack(slug)
    pack["job"] = snap
    return pack


def reset_assembly(slug):
    """Удалить собранные черновики/финалы (сцены остаются)."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("assemble.busy", 409)
        pp = _load(slug)
        rdir = _render_dir(slug)
        for sub in ("draft", "final", "tmp"):
            d = os.path.join(rdir, sub)
            if os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
        p = _job_path(slug)
        if os.path.isfile(p):
            try:
                os.remove(p)
            except OSError:
                pass
        rb = pp["render"]
        rb["formats"] = {}
        rb["status"] = "draft" if (rb.get("scenes") and any(rb["scenes"].values())) else "none"
        rb["error"] = ""
        rb["updated"] = time.time()
        pp = P.save_project(pp)
    return state_pack(slug, pp)


# ---------------------------------------------------------------------------
#  Синхронная сборка для ноды / node sync
# ---------------------------------------------------------------------------


def _wait_job(slug, timeout=10800.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        with _STATE_LOCK:
            if _JOBS.get(slug) is None:
                break
        time.sleep(0.3)
    return job_status(slug)


def run_sync(slug, quality="final"):
    """Для ноды «Сборка»: дорисовать недостающие сцены, собрать финалы форматов и вернуть state."""
    pp = _load(slug)
    P.require_song_approved(pp)
    P.require_storyboard_approved(pp)
    # 1) сцены
    SC.run_sync(slug)
    # 2) сборка
    with _STATE_LOCK:
        live = _JOBS.get(slug)
    if live is not None:
        st = _wait_job(slug)
    else:
        if _other_busy():
            raise GateError("assemble.other_busy")
        try:
            pack = start_assemble(slug, quality=quality)
        except ApiError as e:
            key = e.key if e.key in MESSAGES else "assemble.failed"
            raise GateError(key, e.text)
        if pack.get("unchanged"):
            st = pack
        else:
            st = _wait_job(slug)
    job = st.get("job") or {}
    if job.get("state") == "error":
        key = job.get("error_key") or "assemble.failed"
        if key not in MESSAGES:
            key = "assemble.failed"
        detail = job.get("error") or ""
        raise GateError(key, bi(key) + ((" — " + detail) if detail else ""))
    return st
