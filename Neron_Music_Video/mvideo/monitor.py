# -*- coding: utf-8 -*-
"""Сводка для ноды «🛰 Монитор процессов» / Process Monitor summary.

RU: Независимый наблюдатель: собирает в один JSON всё, что происходит в Neron Music
    Video прямо сейчас — выбранный проект, состояние этапов, активные фоновые задачи
    (песня, разбор, раскадровка, сцены, сборка) с прогрессом и временем, а также
    «что загружено» в проект. Глобальные события ComfyUI (какой узел выполняется,
    шаг сэмплера, VRAM/RAM, очередь) монитор читает на клиенте через websocket и
    /system_stats; здесь — только серверная часть Neron Music Video.

EN: Independent observer: one JSON with the current Neron Music Video project, stage
    states, live background jobs (song, analysis, storyboard, scenes, assembly) with
    progress/time, and what is already loaded in the project. Global ComfyUI events
    (running node, sampler step, VRAM/RAM, queue) are read on the client via websocket
    and /system_stats; this module is the Neron Music Video server-side part only.
"""

import os
import shutil
import subprocess
import time

from . import analysis, assemble, passport as P, scene, song, storyboard

# Порядок этапов пайплайна / pipeline stage order.
STAGES = (
    ("song", song),
    ("analysis", analysis),
    ("storyboard", storyboard),
    ("scene", scene),
    ("assemble", assemble),
)

_JOB_KEYS = (
    "h3_mode", "render_phase", "step", "steps",
    "id", "state", "kind", "stage", "started", "finished", "error_key", "error",
    "progress", "stage_progress", "stage_index", "current", "total", "done_count",
    "scene_id", "format", "part", "parts", "quality", "engine", "hd", "number",
    "seed", "model", "prompt_id", "requested_duration", "title", "formats", "stages",
)


def _num(v, default=0.0):
    try:
        x = float(v)
        return x if x == x else default  # NaN -> default
    except (TypeError, ValueError):
        return default


def _job_public(job):
    """Компактная копия job без тяжёлых списков ops / a compact job copy."""
    if not isinstance(job, dict):
        return None
    out = {}
    for k in _JOB_KEYS:
        v = job.get(k)
        if k == "stages" and isinstance(v, list):
            out[k] = [
                {"id": s.get("id"), "state": s.get("state"), "progress": _num(s.get("progress"))}
                for s in v if isinstance(s, dict)
            ]
        elif k == "formats" and isinstance(v, list):
            out[k] = [str(x) for x in v if isinstance(x, (str, int, float))]
        elif k == "part" and isinstance(v, int):
            out[k] = v
        elif v not in (None, ""):
            out[k] = v
    out.setdefault("state", "")
    return out


def _live_info():
    """slug -> [(stage, job), ...] по живым словарям _JOBS всех этапов."""
    live = {}
    for name, mod in STAGES:
        jobs = getattr(mod, "_JOBS", None)
        if not isinstance(jobs, dict):
            continue
        try:
            items = list(jobs.items())
        except Exception:
            items = []
        for slug, job in items:
            s = str(slug or "").strip().lower()
            if s:
                live.setdefault(s, []).append((name, job if isinstance(job, dict) else {}))
    return live


def _pick_auto(live, items):
    """Активный проект с самой свежей задачей; иначе самый свежий проект."""
    best_slug, best_t = "", -1.0
    for slug in live:
        if P.load_project(slug) is None:
            continue
        for _name, job in live.get(slug) or []:
            t = _num(job.get("started"))
            if t > best_t:
                best_t, best_slug = t, slug
    if best_slug:
        return best_slug
    return items[0]["slug"] if items else ""


def _comfy_live(prompt_id=None):
    """Что ComfyUI выполняет прямо сейчас (включая суб-промпты фоновых задач).

    Читает серверный реестр прогресса comfy_execution.progress (события websocket
    получает только клиент, поставивший промпт, поэтому для суб-промптов Neron
    Music Video смотрим реестр прямо в процессе сервера).
    """
    try:
        from comfy_execution import progress as CP
        regs = getattr(CP, "progress_registries", None) or {}
        items = list(regs.items())
    except Exception:
        return None
    if not items:
        return None
    best = None
    for pid, reg in items:
        if prompt_id and str(pid) != str(prompt_id):
            continue
        nodes = getattr(reg, "nodes", None) or {}
        running = []
        done = 0
        for nid, st in list(nodes.items()):
            if not isinstance(st, dict):
                continue
            sv = getattr(st.get("state"), "value", st.get("state"))
            if sv == "running":
                running.append((nid, st))
            elif sv == "finished":
                done += 1
        dp = getattr(reg, "dynprompt", None)

        def _info(nid):
            title, ctype = "", ""
            try:
                nd = dp.get_node(nid) if dp is not None else None
                if isinstance(nd, dict):
                    title = str(((nd.get("_meta") or {}).get("title") or nd.get("class_type") or ""))
                    ctype = str(nd.get("class_type") or "")
            except Exception:
                pass
            return title, ctype

        pick = None
        for nid, st in running:
            mx = _num(st.get("max"))
            if mx > 0 and _num(st.get("value")) < mx:
                pick = (nid, st)
                break
        if pick is None and running:
            pick = running[0]
        entry = {
            "prompt_id": str(pid), "node_id": None, "title": "", "type": "",
            "value": 0.0, "max": 0.0, "state": "between", "done": done,
        }
        if pick is not None:
            nid, st = pick
            title, ctype = _info(nid)
            entry.update({
                "node_id": str(nid), "title": title, "type": ctype,
                "value": _num(st.get("value")), "max": _num(st.get("max")), "state": "running",
            })
        if best is None or (entry["state"] == "running" and best["state"] != "running"):
            best = entry
    return best


def _log_path():
    """Путь к системному логу ComfyUI (user/comfyui.log) / path to the ComfyUI system log."""
    candidates = []
    try:
        import folder_paths
        base = folder_paths.get_user_directory()
        if base:
            candidates.append(os.path.join(base, "comfyui.log"))
    except Exception:
        pass
    # monitor.py лежит в <ComfyUI>/custom_nodes/Neron_Music_Video/mvideo/
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    candidates.append(os.path.join(root, "user", "comfyui.log"))
    for p in candidates:
        if os.path.isfile(p):
            return p
    return candidates[0] if candidates else ""


def log_tail(lines=300):
    """Последние строки системного лога ComfyUI для кнопки «Прочитать лог» в мониторе."""
    try:
        n = int(lines)
    except (TypeError, ValueError):
        n = 300
    n = max(20, min(1500, n))
    path = _log_path()
    exists = bool(path) and os.path.isfile(path)
    out_lines = []
    mtime = 0.0
    size = 0
    if exists:
        try:
            mtime = os.path.getmtime(path)
            size = os.path.getsize(path)
            with open(path, "rb") as fh:
                fh.seek(0, os.SEEK_END)
                end = fh.tell()
                start = max(0, end - 262144)  # последние ~256 КБ
                fh.seek(start)
                raw = fh.read()
            text = raw.decode("utf-8", errors="replace")
            parts = text.splitlines()
            if start > 0 and parts:
                parts = parts[1:]  # первая строка может быть обрезана
            out_lines = parts[-n:]
        except Exception as e:
            return {"ok": False, "path": path, "exists": exists, "error": "%s: %s" % (type(e).__name__, str(e)[:200]),
                    "lines": [], "count": 0, "mtime": mtime, "size": size}
    return {"ok": True, "path": path, "exists": exists, "lines": out_lines, "count": len(out_lines),
            "mtime": mtime, "size": size}


_TEMP_CACHE = {"t": 0.0, "data": {}}
_CPU_TEMP_CACHE = {"t": 0.0, "val": None, "src": ""}
_SUBPROC_FLAGS = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW


def _run_quiet(cmd, timeout=2.5):
    try:
        # без CREATE_NO_WINDOW: под ним Get-Counter в PowerShell возвращает пустой stdout
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, errors="replace")
    except Exception:
        return None


def _gpu_temp_nvidia():
    exe = shutil.which("nvidia-smi")
    if not exe and os.name == "nt":
        p = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "nvidia-smi.exe")
        if os.path.isfile(p):
            exe = p
    if not exe:
        return None, None
    r = _run_quiet([exe, "--query-gpu=temperature.gpu,utilization.gpu", "--format=csv,noheader,nounits"], timeout=2.0)
    if r is None or getattr(r, "returncode", 1) != 0:
        return None, None
    lines = [x.strip() for x in (r.stdout or "").splitlines() if x.strip()]
    if not lines:
        return None, None
    parts = [x.strip() for x in lines[0].split(",")]
    try:
        temp = float(parts[0])
    except (TypeError, ValueError, IndexError):
        temp = None
    try:
        util = float(parts[1])
    except (TypeError, ValueError, IndexError):
        util = None
    return (int(round(temp)) if temp is not None and temp >= 0 else None), (int(round(util)) if util is not None and util >= 0 else None)


def _kelvinish_to_c(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    if x <= 0:
        return None
    if x > 1000:      # десятые Кельвина (High Precision / MSAcpi), напр. 2900 -> 16.85 C
        x = x / 10.0
    if x > 150:       # Кельвины, напр. 290 -> 16.85 C
        x = x - 273.15
    if -20 <= x <= 140:
        return int(round(x))
    return None


def _cpu_temp_ps():
    """Температура CPU/термозоны через PowerShell (WMI/счётчики Windows; без прав администратора часто доступен Get-Counter)."""
    if os.name != "nt":
        return None, ""
    ps = shutil.which("powershell") or shutil.which("pwsh")
    if not ps:
        return None, ""
    # 1) .NET PerformanceCounter напрямую — работает даже когда сервер запущен скрыто (без консоли),
    #    в отличие от cmdлета Get-Counter, который в скрытом процессе возвращает пустой вывод.
    r = _run_quiet([ps, "-NoProfile", "-NonInteractive", "-Command",
                    "$cat = New-Object System.Diagnostics.PerformanceCounterCategory('Thermal Zone Information'); "
                    "foreach ($inst in $cat.GetInstanceNames()) { try { "
                    "$c = New-Object System.Diagnostics.PerformanceCounter('Thermal Zone Information','High Precision Temperature',$inst); "
                    "$v = $c.NextValue(); if ($v -gt 0) { Write-Output $v } } catch {} }"], timeout=5.0)
    if r is not None and getattr(r, "returncode", 1) == 0:
        vals = []
        for line in (r.stdout or "").splitlines():
            c = _kelvinish_to_c(line.strip())
            if c is not None:
                vals.append(c)
        if vals:
            return max(vals), "ACPI thermal zone"
    # 1b) fallback: cmdлет Get-Counter (работает, если у процесса есть консоль)
    r = _run_quiet([ps, "-NoProfile", "-NonInteractive", "-Command",
                    "(Get-Counter '\\Thermal Zone Information(*)\\High Precision Temperature' -ErrorAction SilentlyContinue).CounterSamples | ForEach-Object { $_.CookedValue }"], timeout=4.0)
    if r is not None and getattr(r, "returncode", 1) == 0:
        vals = []
        for line in (r.stdout or "").splitlines():
            c = _kelvinish_to_c(line.strip())
            if c is not None:
                vals.append(c)
        if vals:
            return max(vals), "ACPI thermal zone"
    # 2) MSAcpi_ThermalZoneTemperature (десятые Кельвина; может требовать прав)
    r = _run_quiet([ps, "-NoProfile", "-NonInteractive", "-Command",
                    "(Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue).CurrentTemperature"], timeout=4.0)
    if r is not None and getattr(r, "returncode", 1) == 0:
        vals = []
        for line in (r.stdout or "").splitlines():
            c = _kelvinish_to_c(line.strip())
            if c is not None:
                vals.append(c)
        if vals:
            return max(vals), "ACPI WMI"
    return None, ""


def temps():
    """Температуры GPU/CPU + загрузка (кэш 2.5 с, чтобы не дёргать nvidia-smi/PowerShell на каждый poll)."""
    now = time.time()
    if now - float(_TEMP_CACHE.get("t") or 0.0) < 2.5 and _TEMP_CACHE.get("data"):
        return dict(_TEMP_CACHE["data"])
    gpu, gpu_util = _gpu_temp_nvidia()
    cpu = None
    cpu_src = ""
    # psutil: есть на Linux; на Windows sensors_temperatures обычно нет
    try:
        import psutil
        fn = getattr(psutil, "sensors_temperatures", None)
        if callable(fn):
            st = fn() or {}
            vals = []
            for grp in ("coretemp", "k10temp", "cpu_thermal", "zenpower"):
                for it in (st.get(grp) or []):
                    try:
                        v = float(getattr(it, "current", None) if not isinstance(it, dict) else it.get("current"))
                        if -20 <= v <= 140:
                            vals.append(int(round(v)))
                    except (TypeError, ValueError):
                        pass
            if vals:
                cpu, cpu_src = max(vals), "psutil"
    except Exception:
        pass
    if cpu is None:
        if now - float(_CPU_TEMP_CACHE.get("t") or 0.0) > 7.0 or not _CPU_TEMP_CACHE.get("t"):
            cv, cs = _cpu_temp_ps()
            _CPU_TEMP_CACHE.update({"t": now, "val": cv, "src": cs})
        cpu, cpu_src = _CPU_TEMP_CACHE.get("val"), str(_CPU_TEMP_CACHE.get("src") or "")
        if cpu is None and not cpu_src:
            cpu_src = "no sensor"
    cpu_load = None
    try:
        import psutil
        cpu_load = int(round(float(psutil.cpu_percent(interval=None))))
    except Exception:
        pass
    data = {"gpu": gpu, "gpu_util": gpu_util, "gpu_source": "nvidia-smi" if gpu is not None else "",
            "cpu": cpu, "cpu_source": cpu_src, "cpu_load": cpu_load}
    _TEMP_CACHE.update({"t": now, "data": data})
    return dict(data)


def collect(slug=None, graph_only=False):
    """Собрать сводку. slug=None/'' — авто: активная задача или свежий проект
    (но при graph_only=True авто-выбор запрещён: монитор без проекта своего графа
    показывает только свой граф и не подтягивает чужой/старый проект)."""
    now = time.time()
    try:
        items = P.list_projects()
    except Exception:
        items = []
    live = _live_info()
    for it in items:
        s = it.get("slug") or ""
        it["active"] = s in live
        it["active_stages"] = [name for name, _job in (live.get(s) or [])]

    requested = str(slug or "").strip().lower()
    chosen = requested if requested and P.load_project(requested) is not None else ""
    auto = False
    if not chosen:
        auto = True
        if not graph_only:
            chosen = _pick_auto(live, items)
        else:
            auto = False

    out = {
        "ok": True, "now": now, "slug": chosen, "auto": auto,
        "projects": items[:12], "jobs": {}, "active": None,
        "project": None, "stages": {}, "errors": {},
        "comfy": _comfy_live(), "temps": temps(),
    }
    if not chosen:
        return out
    pp = P.load_project(chosen)
    if pp is None:
        return out

    packs = {}
    for name, mod in STAGES:
        try:
            packs[name] = mod.job_status(chosen) or {}
        except Exception as e:  # монитор не должен падать из-за одного этапа
            packs[name] = {"_error": "%s: %s" % (type(e).__name__, str(e)[:200])}
            out["errors"][name] = packs[name]["_error"]

    active = []
    for name, _mod in STAGES:
        pack = packs.get(name) or {}
        if isinstance(pack, dict) and pack.get("_error"):
            continue
        j = _job_public(pack.get("job"))
        if not j:
            continue
        out["jobs"][name] = j
        if j.get("state") in ("running", "queued"):
            active.append((_num(j.get("started")), name, j))
    if active:
        active.sort(key=lambda x: x[0], reverse=True)
        a = dict(active[0][2])
        # stage внутри job — шаг движка (prepare/demucs/frame/render/encode); этап пайплайна — отдельно
        a["pipeline_stage"] = active[0][1]
        out["active"] = a

    ps, pa, pb, pc, pm = (packs.get(k) or {} for k in ("song", "analysis", "storyboard", "scene", "assemble"))
    song_st = pp.get("song") or {}
    an_st = pp.get("analysis") or {}
    sb_st = pp.get("storyboard") or {}
    rd_st = pp.get("render") or {}
    meta = pp.get("meta") or {}
    hero_rel = str((pp.get("hero") or {}).get("image") or "")
    hero_ok = bool(hero_rel) and bool(P.existing_in_project(chosen, hero_rel))

    fs = pb.get("frame_stats") if isinstance(pb.get("frame_stats"), dict) else {}
    ss = pc.get("stats") if isinstance(pc.get("stats"), dict) else {}
    an_view = pa.get("analysis") if isinstance(pa.get("analysis"), dict) else {}

    formats = []
    for f in (pm.get("formats") or []):
        if not isinstance(f, dict):
            continue
        formats.append({
            k: f.get(k) for k in (
                "id", "enabled", "final_exists", "draft_exists", "final_file", "draft_file",
                "width", "height", "parts",
            )
        })

    song_ok = song_st.get("status") == "approved"
    an_ok = an_st.get("status") == "done" and not bool(an_view.get("stale"))
    sb_ok = sb_st.get("status") == "approved" and not bool(pb.get("storyboard_stale"))
    sc_ok = bool(ss.get("ready_to_assemble"))
    finals_total = int(pm.get("finals_total") or 0)
    finals_done = int(pm.get("finals_done") or 0)
    drafts_done = int(pm.get("drafts_done") or 0)
    as_ok = finals_total > 0 and finals_done >= finals_total

    out["project"] = {
        "slug": chosen,
        "title": meta.get("title") or chosen,
        "artist": meta.get("artist") or "",
        "updated": pp.get("updated") or 0,
        "hero": hero_ok,
        "primary_format": pm.get("primary_format") or pc.get("primary_format") or "",
        "song": {
            "status": song_st.get("status") or "draft",
            "mode": song_st.get("mode") or "",
            "title": song_st.get("title") or "",
            "engine": song_st.get("engine") or "",
            "duration": _num(song_st.get("duration")),
            "audio": bool(song_st.get("audio_file") and P.existing_in_project(chosen, song_st.get("audio_file"))),
            "takes": len(ps.get("takes") or []),
            "seed": song_st.get("seed"),
        },
        "analysis": {
            "status": an_st.get("status") or "none",
            "stale": bool(an_view.get("stale")),
            "bpm": _num(an_st.get("bpm")),
            "key": an_st.get("key") or "",
            "words": int(an_st.get("words_count") or 0),
            "lines": int(an_st.get("lines_count") or 0),
            "beats": int(an_st.get("beats_count") or 0),
        },
        "storyboard": {
            "status": sb_st.get("status") or "draft",
            "stale": bool(pb.get("storyboard_stale")),
            "scenes": int(fs.get("scenes") or 0),
            "frames_done": int(fs.get("frames_done") or 0),
            "frames_total": int(fs.get("frames_total") or 0),
        },
        "scene": {
            "status": rd_st.get("status") or "none",
            "scenes": int(ss.get("scenes") or 0),
            "rendered": int(ss.get("scenes_rendered") or 0),
            "parts_total": int(ss.get("parts_total") or 0),
            "missing": [str(x) for x in (ss.get("missing") or [])],
            "stale": bool(pc.get("renders_stale")),
            "engine": str((rd_st.get("settings") or {}).get("engine") or "h3"),
            "hd": bool((rd_st.get("settings") or {}).get("hd")),
        },
        "assemble": {
            "finals_done": finals_done,
            "finals_total": finals_total,
            "drafts_done": drafts_done,
            "primary_format": pm.get("primary_format") or "",
            "formats": formats,
        },
    }
    out["stages"] = {
        "song": {"status": song_st.get("status") or "draft", "ok": song_ok,
                 "has": bool(song_st.get("audio_file"))},
        "analysis": {"status": an_st.get("status") or "none", "stale": bool(an_view.get("stale")),
                     "ok": an_ok, "has": an_st.get("status") not in (None, "", "none")},
        "storyboard": {"status": sb_st.get("status") or "draft", "stale": bool(pb.get("storyboard_stale")),
                       "ok": sb_ok, "has": bool(fs.get("scenes"))},
        "scene": {"status": rd_st.get("status") or "none", "stale": bool(pc.get("renders_stale")),
                  "ok": sc_ok, "has": bool(ss.get("scenes_rendered"))},
        "assemble": {"status": rd_st.get("status") or "none", "ok": as_ok,
                     "has": drafts_done > 0 or finals_done > 0},
    }
    return out
