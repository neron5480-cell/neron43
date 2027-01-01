# -*- coding: utf-8 -*-
"""Сцена Neron Music Video (веха M4) / scene rendering (milestone M4).

RU: Логика этапа «🎥 Сцена», без привязки к HTTP (роуты — в routes.py):
      берёт утверждённую песню и утверждённую раскадровку, для каждой сцены
      собирает граф в ComfyUI (/prompt) и рендерит видео-черновик сцены:
        • lipsync / sing — H3 Ref2VA: ref_audio = окно вокал-стема (analysis/vocals.flac),
          ref_image_0 = ключевой кадр сцены, камера как в «Песне»; звук H3
          выбрасывается (в финале звучит песня);
        • scene — H3 fl2va (NeronH3EngineV2) или быстрый/кино-движок
          (NeronH3Fast / NeronH3Cinema) по ключевому кадру, движение из
          motion_prompt и камера из словаря (не static — DIRECTED_CAMERA);
        • «✨ Студия» — Clarity-грейд при сборке (render.settings.clarity).
      Длинные сцены (>15 с) режутся на части; формат рендера — основной (16:9),
      плюс форматы с adapt="regen". Файлы: render/scenes/<fmt>/<scene_id>.mp4
      (или _pN.mp4), render/scenes.json, render/job.json; паспорт:
      render{status, revision, scenes{}, settings{}, formats{}, error}.
      Результат: черновики сцен для «🎞 Сборки клипа» (M5). После правки
      раскадровки/песни рендеры помечаются устаревшими (revision).

EN: Scene rendering stage logic, HTTP-agnostic. Builds ComfyUI /prompt graphs
    per storyboard scene: H3 Ref2VA (vocal-stem window + key frame) for
    lip-sync and singing, H3 fl2va / Fast / Cinema for story scenes.
    Renders scene drafts into render/scenes/, tracks job/render state in the
    passport; assembly (M5) cuts them to formats and muxes the song.
"""

import re
import json
import math
import os
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid

import numpy as np

from . import APP
from . import analysis as A
from . import anchors as AN
from . import formats as F
from . import framing
from . import setup
from . import media as M
from . import passport as P
from . import storyboard as SB
from .i18n import MESSAGES, ApiError, bi

GateError = P.GateError

SCENE_VERSION = 1
CHAIN_VERSION = 2
H3_FPS = 24
MAX_PART_SEC = 15.0
POLL_SECONDS = 1.0
RENDER_TIMEOUT = 3600.0

# H3 (MiniMax) — имена файлов из ComfyUI (models/unet, clip, vae, loras)
H3_UNET_FL2VA = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
H3_UNET_REF2VA = "minimax_h3_ref2va_pruned_int8_convrot.safetensors"
H3_LORA_FL2V = "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors"
H3_LORA_REF2V = "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors"
H3_CLIP = "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"
H3_VAE_VIDEO = "minimax_h3_video_vae_fp16.safetensors"
H3_VAE_AUDIO = "minimax_h3_audio_vae_fp32.safetensors"
H3_MODE_TURBO = "Turbo / Турбо"
H3_MODES = {"turbo": H3_MODE_TURBO, "balance": "Баланс HD / Balance HD", "clean": "Чисто HD / Clean HD"}
H3_RES_MANUAL = "Ручной / Manual"
H3_RES_PRESET_169 = "Кино 16:9 (1344x768)"
H3_STEPS_FL2V = 8
H3_STEPS_REF2V = 4
# NeronH3Fast / NeronH3Cinema / NeronCinemaUpscale — строки списков нод
FAST_SIZE_AUTO = "🤖 авто — 576p по кадру / auto 576p"
FAST_MODE_FAST = "⚡ Быстро — 8 шагов / 8 steps"
CINEMA_MODE_FAST = "⚡ Быстро — 8 шагов / 8 steps"
CINEMA_ENHANCE = "🎬 Кино — Realism + Enhancer / cinema"
CINEMA_UPSCALE_HD = "🤖 RelayVSR ×2 — 2K / upscale"
CINEMA_UPSCALE_NONE = "⬜ Без апскейла / none"
CINE_UPSCALE_RELAY = "🤖 RelayVSR ×2 — 2K / upscale"
CINE_ASPECT = {
    "16:9": "16:9 — широкий / landscape",
    "9:16": "9:16 — вертикальный / vertical",
    "1:1": "1:1 — квадрат / square",
    "4:5": "4:5 — соцсети / social",
}
VIDEO_FORMAT_H264 = "mp4 (h264)"
ENGINES = ("h3", "fast", "cinema")
DEFAULT_SETTINGS = {
    "engine": "h3", "hd": False, "seed": 0, "clarity": True, "audio_guide": True,
    "h3_mode": "balance",
    "lock_background": True,
    "clarity_brightness": 0.01, "clarity_contrast": 1.05, "clarity_saturation": 1.06,
    "clarity_sharpness": 0.45, "clarity_gamma": 1.0,
    "clarity_frames": {},       # scene_id or scene_id@local_frame (zero based)
    "clarity_interpolate": False,
    "titles_enabled": False, "titles_mode": "intro", "titles_seconds": 4.0,
    "titles_text": "", "titles_artist": "",
    "motion_lora": "", "motion_lora_strength": 0.0,
    "style_lora": "", "style_lora_strength": 0.0,
    "extra_lora": "", "extra_lora_strength": 0.0,
    "lora_trigger": "",
}
H3_NO_LORA = "None / Не выбрано"

_STATE_LOCK = threading.RLock()
_JOBS = {}                  # slug -> живая задача рендера сцен

TAG = "[Neron MV]"


class _JobCancelled(Exception):
    pass


class _SceneError(Exception):
    def __init__(self, key, text=""):
        self.key = key
        self.text = text or ""
        super().__init__(text or key)


# ---------------------------------------------------------------------------
#  Локальные HTTP-вызовы к ComfyUI / local ComfyUI calls
# ---------------------------------------------------------------------------


def _port():
    try:
        from server import PromptServer
        return int(getattr(PromptServer.instance, "port", None) or 8188)
    except Exception:
        return 8188


def _local(method, path, payload=None, timeout=30):
    url = "http://127.0.0.1:%d%s" % (_port(), path)
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            obj = json.loads(raw.decode("utf-8"))
            if not isinstance(obj, dict):
                obj = {}
        except Exception:
            obj = {}
        obj["_status"] = e.code
        return obj
    try:
        obj = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:
        obj = {}
    return obj if isinstance(obj, dict) else {}


def _free_comfy():
    try:
        _local("POST", "/free", {"unload_models": True, "free_memory": True}, timeout=20)
    except Exception:
        pass


# ---------------------------------------------------------------------------
#  Готовность движков / readiness
# ---------------------------------------------------------------------------


def _comfy_nodes():
    try:
        import nodes as comfy_nodes
        return getattr(comfy_nodes, "NODE_CLASS_MAPPINGS", {}) or {}
    except Exception:
        return {}


def _have_file(kinds, name):
    try:
        import folder_paths
    except Exception:
        return False
    for kind in kinds:
        try:
            files = list(folder_paths.get_filename_list(kind) or [])
        except Exception:
            files = []
        if any(os.path.basename(str(f)).lower() == name.lower() for f in files):
            return True
    return False


def _lora_files():
    try:
        import folder_paths
        files = [str(f) for f in (folder_paths.get_filename_list("loras") or [])]
    except Exception:
        files = []
    return sorted(f for f in files if f and f != H3_NO_LORA)


def _engine_ready(engine="h3", hd=False, lipsync=False):
    nodes = _comfy_nodes()
    missing = []
    base_nodes = ["NeronH3EngineV2", "NeronPromptText", "LoadImage", "LoadAudio", "NeronVideoCombine",
                  "NeronH3LoraStackV2"]
    if engine == "h3":
        need = base_nodes
    elif engine == "fast":
        need = ["NeronH3EngineV2", "NeronH3Fast", "NeronPromptText", "LoadImage", "LoadAudio", "NeronVideoCombine"]
    else:
        need = ["NeronH3EngineV2", "NeronH3Cinema", "NeronPromptText", "LoadImage", "LoadAudio", "NeronVideoCombine"]
    if hd and engine == "h3":
        need = need + ["NeronCinemaUpscale"]
    for n in need:
        if n not in nodes:
            missing.append(n)
    models = {}
    if engine in ("h3", "fast", "cinema") and "NeronH3EngineV2" in nodes:
        models["h3_fl2va"] = _have_file(("diffusion_models", "unet"), H3_UNET_FL2VA)
        models["h3_ref2va"] = _have_file(("diffusion_models", "unet"), H3_UNET_REF2VA)
        models["h3_clip"] = _have_file(("text_encoders", "clip"), H3_CLIP)
        models["h3_lora_fl2v"] = _have_file(("loras",), H3_LORA_FL2V)
        models["h3_lora_ref2v"] = _have_file(("loras",), H3_LORA_REF2V)
        models["h3_vae_video"] = _have_file(("vae",), H3_VAE_VIDEO)
        models["h3_vae_audio"] = _have_file(("vae",), H3_VAE_AUDIO)
        for k, ok in models.items():
            if not ok:
                missing.append(k)
    return {"ok": not missing, "missing": missing, "nodes": len(nodes), "models": models}


def info():
    _loras = _lora_files()
    out = {
        "engines": {
            "h3": _engine_ready("h3", False),
            "h3_hd": _engine_ready("h3", True),
            "fast": _engine_ready("fast", False),
            "cinema": _engine_ready("cinema", False),
        },
        "defaults": dict(DEFAULT_SETTINGS),
        "motion_loras": _loras,
        "loras": _loras,
        "lora_slots": 3,
        "limits": {"max_part_sec": MAX_PART_SEC, "fps": H3_FPS},
        "formats": F.formats_public(),
        "scene_types": list(SB.SCENE_TYPES),
        "version": SCENE_VERSION,
    }
    out["can_run"] = bool(out["engines"]["h3"]["ok"] or out["engines"]["fast"]["ok"])
    return out


# ---------------------------------------------------------------------------
#  Загрузка / настройки / state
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


def _scenes_dir(slug):
    d = os.path.join(_render_dir(slug), "scenes")
    os.makedirs(d, exist_ok=True)
    return d


def _job_path(slug):
    return os.path.join(_render_dir(slug), "job.json")


def _scenes_json_path(slug):
    return os.path.join(_render_dir(slug), "scenes.json")


CLARITY_RANGES = (
    ("clarity_brightness", 0.01, -0.5, 0.5),
    ("clarity_contrast", 1.05, 0.3, 2.5),
    ("clarity_saturation", 1.06, 0.0, 2.5),
    ("clarity_sharpness", 0.45, 0.0, 2.5),
    ("clarity_gamma", 1.0, 0.3, 2.5),
)


def _clean_clarity_frames(raw):
    """Нормализовать покадровые настройки Clarity: {scene_id: {clarity_*: float}}."""
    out = {}
    if not isinstance(raw, dict):
        return out
    for sid, ent in raw.items():
        if not isinstance(ent, dict):
            continue
        sid = str(sid or "").strip()[:64]
        if not sid or not bool(ent.get("enabled", True)):
            continue
        vals = {}
        for key, dflt, lo, hi in CLARITY_RANGES:
            try:
                v = float(dflt if ent.get(key) in (None, "") else ent.get(key))
            except (TypeError, ValueError):
                v = float(dflt)
            vals[key] = max(lo, min(hi, v))
        out[sid] = vals
    return out


def _settings(pp):
    st = dict(DEFAULT_SETTINGS)
    st["clarity_frames"] = {}
    raw = ((pp or {}).get("render") or {}).get("settings") or {}
    if isinstance(raw, dict):
        for k in DEFAULT_SETTINGS:
            if k in raw and raw[k] is not None:
                if k == "clarity_frames":
                    st[k] = _clean_clarity_frames(raw[k])
                else:
                    st[k] = raw[k]
    if "clarity_frames" not in st or not isinstance(st.get("clarity_frames"), dict):
        st["clarity_frames"] = {}
    if st.get("engine") not in ENGINES:
        st["engine"] = "h3"
    st["hd"] = bool(st.get("hd"))
    if str(st["h3_mode"]) not in H3_MODES:
        st["h3_mode"] = DEFAULT_SETTINGS["h3_mode"]
    st["clarity"] = bool(st.get("clarity"))
    for _ck, _cdef, _clo, _chi in (
        ("clarity_brightness", 0.01, -0.5, 0.5),
        ("clarity_contrast", 1.05, 0.3, 2.5),
        ("clarity_saturation", 1.06, 0.0, 2.5),
        ("clarity_sharpness", 0.45, 0.0, 2.5),
        ("clarity_gamma", 1.0, 0.3, 2.5),
    ):
        _cv = st.get(_ck)
        try:
            _cv = float(_cdef if _cv in (None, "") else _cv)
        except (TypeError, ValueError):
            _cv = float(_cdef)
        st[_ck] = max(_clo, min(_chi, _cv))
    st["titles_enabled"] = bool(st.get("titles_enabled"))
    if st.get("titles_mode") not in ("intro", "lower_third", "end"):
        st["titles_mode"] = "intro"
    try:
        st["seed"] = max(0, min(P.MAX_SEED, int(st.get("seed") or 0)))
    except (TypeError, ValueError):
        st["seed"] = 0
    try:
        st["titles_seconds"] = max(1.0, min(15.0, float(st.get("titles_seconds") or 4.0)))
    except (TypeError, ValueError):
        st["titles_seconds"] = 4.0
    st["titles_text"] = str(st.get("titles_text") or "")[:120]
    st["titles_artist"] = str(st.get("titles_artist") or "")[:120]
    for _lk in ("motion_lora", "style_lora", "extra_lora"):
        _lv = str(st.get(_lk) or "").strip()[:200]
        st[_lk] = "" if _lv == H3_NO_LORA else _lv
        try:
            st[_lk + "_strength"] = max(0.0, min(2.0, float(st.get(_lk + "_strength") or 0.0)))
        except (TypeError, ValueError):
            st[_lk + "_strength"] = 0.0
    st["lora_trigger"] = str(st.get("lora_trigger") or "").strip()[:200]
    return st


def _load_scenes_json(slug):
    d = P.read_json(_scenes_json_path(slug), {})
    if not isinstance(d, dict) or not isinstance(d.get("scenes"), dict):
        d = {"app": APP, "kind": "scene_renders", "slug": slug, "version": SCENE_VERSION,
             "updated": time.time(), "scenes": {}}
    return d


def _save_scenes_json(slug, data):
    data["app"] = APP
    data["kind"] = "scene_renders"
    data["slug"] = slug
    data["version"] = SCENE_VERSION
    data["updated"] = time.time()
    P.write_json(_scenes_json_path(slug), data, backup=True)
    return data


def _fmt_id(fmt):
    return SB.FMT_IDS.get(fmt, str(fmt).replace(":", "x"))


def _part_rel(fmt, scene_id, part=0, parts=1):
    base = "render/scenes/%s/%s" % (_fmt_id(fmt), scene_id)
    if parts <= 1:
        return base + ".mp4"
    return "%s_p%d.mp4" % (base, int(part) + 1)


def _part_plan(duration):
    """Разбить длительность сцены на части ≤15 с (H3). → [(offset, seconds), ...]."""
    dur = max(0.5, float(duration or 0.5))
    if dur <= MAX_PART_SEC + 0.01:
        return [(0.0, round(dur, 3))]
    n = int(math.ceil(dur / MAX_PART_SEC))
    each = dur / n
    out = []
    off = 0.0
    for i in range(n):
        sec = each if i < n - 1 else dur - off
        out.append((round(off, 3), round(sec, 3)))
        off += each
    return out


def _scene_parts(scene):
    # Snap absolute boundaries once; neighbouring cuts share one frame index.
    start = float(scene.get("start", 0.0))
    end = float(scene.get("end", 0.0))
    first, last = round(start * H3_FPS), round(end * H3_FPS)
    frames = max(1, last - first)
    count = max(1, math.ceil(frames / (MAX_PART_SEC * H3_FPS)))
    cuts = [first + round(i * frames / count) for i in range(count + 1)]
    return [(a / H3_FPS - start, (b - a) / H3_FPS) for a, b in zip(cuts, cuts[1:])]


def _chain_prev_scene(board, scene):
    """Предыдущий блок того же непрерывного fixed_visual дубля (или None).

    В режиме «по фото» раскадровка режет один длинный дубль на сцены, у всех
    один и тот же опорный кадр. Сцены 2+ должны начинаться не с исходного
    фото, а с последнего кадра предыдущей сцены. Для разных сцен/кадров
    (LLM-раскадровка) цепочку не включаем — там каждый блок начинает свой кадр.
    """
    if not isinstance(scene, dict):
        return None
    fixed = bool(scene.get("fixed_visual"))
    director = bool(scene.get("director"))
    if not fixed and not director:
        return None
    scenes = (board or {}).get("scenes") or []
    sid = str(scene.get("id") or "")
    idx = next((i for i, s in enumerate(scenes)
                if isinstance(s, dict) and str(s.get("id") or "") == sid), -1)
    if idx <= 0:
        return None
    prev = scenes[idx - 1]
    if not isinstance(prev, dict):
        return None
    if not ((fixed and prev.get("fixed_visual")) or (director and prev.get("director"))):
        return None
    try:
        gap = float(scene.get("start") or 0.0) - float(prev.get("end") or 0.0)
    except (TypeError, ValueError):
        return None
    return prev if abs(gap) <= 0.05 else None


def _part_parent(board, scene, fmt, pi, parts):
    """Родительский блок для непрерывности → (scene, fmt, part, parts) | None."""
    if int(pi) > 0:
        return scene, fmt, int(pi) - 1, parts
    prev = _chain_prev_scene(board, scene)
    if prev is None:
        return None
    p_parts = _scene_parts(prev)
    if not p_parts:
        return None
    return prev, fmt, len(p_parts) - 1, p_parts


def _part_parent_rel(parent):
    p_scene, p_fmt, p_pi, p_parts = parent
    return _part_rel(p_fmt, str(p_scene.get("id") or ""), int(p_pi), len(p_parts))


def _part_parent_label(parent):
    p_scene, _p_fmt, p_pi, p_parts = parent
    label = str(p_scene.get("id") or "?")
    if len(p_parts) > 1:
        label += " · часть %d/%d" % (int(p_pi) + 1, len(p_parts))
    return label


def _enabled_formats(pp):
    return SB._enabled_formats(pp)


def _scene_render_formats(pp, board, scene, formats=None, only_primary=False):
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    fmts_cfg = (pp.get("settings") or {}).get("formats") or {}
    if formats:
        req = [f for f in enabled if f in set(formats)]
        if not req:
            req = [primary]
    elif only_primary:
        req = [primary]
    else:
        req = [primary] + [f for f in enabled if f != primary and (fmts_cfg.get(f) or {}).get("adapt") == "regen"]
    if primary not in req:
        req.insert(0, primary)
    # regen-формат без кадра сцены — не рендерим отдельно (соберётся из основного)
    frames = scene.get("frames") or {}
    out = [primary]
    for f in req:
        if f == primary:
            continue
        if f in frames and P.existing_in_project(pp.get("slug") or "", frames.get(f) or ""):
            out.append(f)
    return out


def _scene_key_frame(slug, scene, fmt, primary):
    frames = scene.get("frames") or {}
    rel = frames.get(fmt) or frames.get(primary) or ""
    return P.existing_in_project(slug, rel) if rel else ""


def _part_anchors(pp, board, scene, pi, parts):
    """Якоря кадров «лестницы», попавшие в блок сцены (подпись актуальности + рендер)."""
    if isinstance(scene, dict) and scene.get("director"):
        return []
    try:
        scenes = (board or {}).get("scenes") or []
        sid = str(scene.get("id") or "")
        is_first = bool(scenes) and str((scenes[0] or {}).get("id") or "") == sid
        items = AN.board_items(pp, board or {})
        off, sec = parts[pi]
        return AN.for_part(items, scene, pi, len(parts), off, sec, is_first_scene=is_first)
    except Exception as e:
        print(TAG, "якоря кадров пропущены:", str(e)[:160])
        return []


def _part_current(slug, pp, scene, fmt, pi, parts, board=None, _depth=0):
    if _depth > 64:
        return False
    if board is None:
        board = SB._load_board(slug)
    sid = scene["id"]
    ent = ((pp.get("render") or {}).get("scenes") or {}).get(sid, {}).get(fmt) or {}
    rel = _part_rel(fmt, sid, pi, len(parts))
    path = P.existing_in_project(slug, rel)
    if not path or rel not in (ent.get("parts") or []):
        return False
    parent = _part_parent(board, scene, fmt, pi, parts) if parts else None
    # Блок с родителем (часть 2+ или сцена 2+ одного дубля) должен быть
    # отрендерен по цепочке, а не старым способом «от исходного фото».
    if parent is not None and int(ent.get("chain") or 0) != CHAIN_VERSION:
        return False
    primary = _enabled_formats(pp)[0]
    frame = _scene_key_frame(slug, scene, fmt, primary)
    if parent is None and not frame:
        return False
    stamp = os.path.getmtime(path)
    if len(parts) == 1:
        stamp = max(stamp, float(ent.get("updated") or 0))
    if stamp < float((pp.get("settings") or {}).get("camera_changed") or 0):
        return False
    if parent is None and os.path.getmtime(frame) > stamp:
        return False
    if parent is not None:
        p_scene, p_fmt, p_pi, p_parts = parent
        if not _part_current(slug, pp, p_scene, p_fmt, p_pi, p_parts, board=board, _depth=_depth + 1):
            return False
        p_path = P.existing_in_project(slug, _part_parent_rel(parent))
        if not p_path or os.path.getmtime(p_path) > stamp:
            return False
    if scene["type"] in ("sing", "lipsync"):
        stem = P.existing_in_project(slug, "analysis/vocals.flac")
        if not stem or os.path.getmtime(stem) > stamp:
            return False
    saved = (ent.get("timing") or {}).get(str(pi))
    if saved is None:
        return ent.get("timing") is None and pp["render"].get("revision") == pp["storyboard"].get("revision")
    return saved == _part_timing(scene, parts[pi], _part_anchors(pp, board, scene, pi, parts))


def _part_timing(scene, part, anchors=None):
    off, seconds = part
    out = [scene["type"], round((float(scene["start"]) + off) * H3_FPS), round(seconds * H3_FPS)]
    sig = AN.signature(anchors)
    if sig:
        out.append(sig)
    return out


def _plan_ops(slug, pp, board, scene_ids=None, force=False, formats=None, only_primary=False):
    scenes = board.get("scenes") or []
    sel = set(str(x) for x in (scene_ids or []) if x)
    requested = set(sel)
    if sel:
        # Точечная перерисовка сцены из середины непрерывной цепочки: если
        # предыдущий блок отсутствует/устарел, сначала досчитаем его (без force).
        by_id = {str(s.get("id") or ""): s for s in scenes if isinstance(s, dict)}
        queue = list(sel)
        while queue:
            cur = by_id.get(queue.pop())
            prev = _chain_prev_scene(board, cur) if cur is not None else None
            pid = str((prev or {}).get("id") or "")
            if pid and pid not in sel:
                sel.add(pid)
                queue.append(pid)
    ops = []
    missing_frames = []
    missing_vocals = []
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    an = pp.get("analysis") or {}
    analysis_ok = bool(an.get("status") == "done" and not P.analysis_stale(pp))
    voc_abs = P.existing_in_project(slug, "analysis/vocals.flac")
    vocs_ok = bool(analysis_ok and voc_abs)
    for s in scenes:
        sid = str(s.get("id") or "")
        if sel and sid not in sel:
            continue
        if not _scene_key_frame(slug, s, primary, primary):
            missing_frames.append(sid)
            continue
        if s.get("type") in ("lipsync", "sing") and not vocs_ok:
            missing_vocals.append(sid)
        parts = _scene_parts(s)
        req = _scene_render_formats(pp, board, s, formats, only_primary=only_primary)
        forced = bool(force and (not requested or sid in requested))
        for fmt in req:
            for pi, (off, sec) in enumerate(parts):
                rel = _part_rel(fmt, sid, pi, len(parts))
                if forced or not _part_current(slug, pp, s, fmt, pi, parts, board=board):
                    ops.append({"scene_id": sid, "format": fmt, "part": pi, "parts": len(parts),
                                "offset": off, "seconds": sec, "rel": rel})
    return ops, missing_frames, missing_vocals


def _snapshot_job(job):
    keys = ("id", "state", "kind", "stage", "started", "finished", "error_key", "error", "progress",
            "current", "total", "done_count", "scene_id", "format", "part", "parts", "force",
            "scene_ids", "formats", "done_scene_ids", "engine", "hd", "h3_mode", "result", "prompt_id")
    if not isinstance(job, dict):
        return None
    snap = {k: job.get(k) for k in keys}
    snap["scene_ids"] = list(job.get("scene_ids") or [])
    snap["formats"] = list(job.get("formats") or [])
    snap["done_scene_ids"] = list(job.get("done_scene_ids") or [])
    snap["result"] = dict(job.get("result") or {})
    snap["cancel"] = bool(job.get("cancel"))
    return snap


def _persist_job(slug, job):
    try:
        P.write_json(_job_path(slug), _snapshot_job(job), backup=False)
    except Exception as e:          # pragma: no cover
        print(TAG, "scene job persist:", e)


def _scene_stats(slug, pp, board):
    scenes = board.get("scenes") or []
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    rendered = 0
    missing = []
    parts_total = 0
    for s in scenes:
        sid = str(s.get("id") or "")
        parts = _scene_parts(s)
        need = len(parts)
        have = 0
        for pi in range(need):
            if _part_current(slug, pp, s, primary, pi, parts, board=board):
                have += 1
        parts_total += need
        if have >= need and need > 0:
            rendered += 1
        else:
            missing.append(sid)
    return {"scenes": len(scenes), "scenes_rendered": rendered, "parts_total": parts_total,
            "missing": missing, "primary_format": primary, "ready_to_assemble": bool(scenes) and not missing}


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
    settings = _settings(pp)
    scenes_renders = _load_scenes_json(slug).get("scenes") or {}
    stats = _scene_stats(slug, pp, board)
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    rendered_rev = render.get("revision")
    stale = bool(scenes_renders) and rendered_rev is not None and int(rendered_rev or 0) != int(board.get("revision") or 0)
    # сцены для панели: тайминг/тип/кадр + что уже отрендерено
    scenes_out = []
    for s in board.get("scenes") or []:
        sid = str(s.get("id") or "")
        parts = _scene_parts(s)
        rinfo = {}
        for fmt in enabled:
            ent = (scenes_renders.get(sid) or {}).get(fmt)
            if isinstance(ent, dict):
                rels = ent.get("parts") or ([ent.get("file")] if ent.get("file") else [])
                ok = len(rels) == len(parts) and all(_part_current(slug, pp, s, fmt, i, parts, board=board) for i in range(len(parts)))
                if ok:
                    rinfo[fmt] = {"file": ent.get("file") or rels[0], "parts": rels,
                                  "engine": ent.get("engine") or "", "hd": bool(ent.get("hd")),
                                  "seed": ent.get("seed"), "seconds": ent.get("seconds"),
                                   "updated": ent.get("updated"),
                                   "framing": sorted({k for v in (ent.get("framing_checks") or {}).values() for k in v}),
                                   "h3_mode": ent.get("h3_mode", ""),
                                   "review_pause": any(v.get("review") for v in (ent.get("vocal_checks") or {}).values())}
        scenes_out.append({
            "id": sid, "index": int(s.get("index") or 0), "type": s.get("type") or "scene",
            "title": s.get("title") or "", "start": float(s.get("start") or 0.0),
            "end": float(s.get("end") or 0.0), "duration": round(float(s.get("end") or 0.0) - float(s.get("start") or 0.0), 3),
            "text": s.get("text") or "", "prompt": s.get("prompt") or "", "motion_prompt": s.get("motion_prompt") or "",
            "camera": s.get("camera") or "static", "camera_move": s.get("camera_move") or "",
            "lens_mm": int(s.get("lens_mm") or 50), "hero_in_frame": bool(s.get("hero_in_frame")),
            "focus": s.get("focus") or [0.5, 0.5],
            "has_frame": bool(_scene_key_frame(slug, s, primary, primary)),
            "frames": {k: v for k, v in (s.get("frames") or {}).items() if P.existing_in_project(slug, v or "")},
            "parts_expected": len(parts), "renders": rinfo,
            "rendered": bool(rinfo.get(primary)),
        })
    an = pp.get("analysis") or {}
    an_ok = bool(an.get("status") == "done" and not P.analysis_stale(pp)
                 and P.existing_in_project(slug, "analysis/vocals.flac"))
    return {
        "slug": slug, "project": pp, "song_approved": bool(P.song_approved(pp)),
        "storyboard_approved": bool(P.storyboard_approved(pp)),
        "storyboard_stale": bool(P.storyboard_stale(pp)),
        "analysis": {"status": an.get("status") or "none", "stale": bool(P.analysis_stale(pp)), "ok": an_ok},
        "board_revision": int(board.get("revision") or 0),
        "scenes": scenes_out, "settings": settings,
        "render": render, "job": job, "stats": stats,
        "enabled_formats": enabled, "primary_format": primary,
        "renders_stale": stale,
        "formats_public": F.formats_public(),
        "engines": list(ENGINES),
        "unchanged": False,
    }


def _render_progress(job, live):
    if job.get("state") == "running" and job.get("stage") == "render" and not job.get("prompt_id"):
        job["render_phase"] = "check"
        return
    if not live or not job.get("prompt_id") or live.get("prompt_id") != job["prompt_id"]:
        return
    typ = live.get("type")
    if typ in ("NeronVideoCombine", "NeronCinemaUpscale"):
        job["render_phase"] = "encode" if typ == "NeronVideoCombine" else "relay"
        return
    if typ != "NeronH3EngineV2":
        return
    steps = int(live.get("max") or 0)
    step = min(steps, max(0, int(live.get("value") or 0)))
    hd = job.get("h3_mode") in ("balance", "clean")
    if not steps:
        phase = "loading"
    elif steps > 8:
        phase = "matte" if step < steps else "composite"
    elif hd and steps == 8:
        phase = "draft" if step < steps else "upscale"
    elif step == steps:
        phase = "decode"
    else:
        phase = "refine" if hd else "turbo"
    job.update(render_phase=phase, step=step, steps=steps)


def job_status(slug):
    pp = _load(slug)
    job = None
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is not None:
            job = _snapshot_job(live)
    if job and job.get("state") == "running":
        from .monitor import _comfy_live
        _render_progress(job, _comfy_live(job["prompt_id"]) if job.get("prompt_id") else None)
    if job is None:
        saved = P.read_json(_job_path(slug))
        if isinstance(saved, dict):
            job = saved
            if job.get("state") in ("running", "queued"):
                job["state"] = "error"
                job["error_key"] = "scene.interrupted"
                job["error"] = ""
                job["finished"] = job.get("finished") or time.time()
                try:
                    P.write_json(_job_path(slug), job, backup=False)
                except Exception:
                    pass
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["render"]["error"] = "scene.interrupted"
                        cur["render"]["updated"] = time.time()
                        try:
                            pp = P.save_project(cur)
                        except Exception:
                            pass
    return state_pack(slug, pp=pp, job=job)


# ---------------------------------------------------------------------------
#  Занятость / busy guards
# ---------------------------------------------------------------------------


def _other_busy():
    try:
        with SB._STATE_LOCK:
            if SB._JOBS:
                return True
    except Exception:
        pass
    try:
        with A._STATE_LOCK:
            if A._JOBS:
                return True
    except Exception:
        pass
    try:
        from . import song as S_
        with S_._JOB_LOCK:
            if S_._JOBS:
                return True
    except Exception:
        pass
    try:
        from . import assemble as AS_
        with AS_._STATE_LOCK:
            if AS_._JOBS:
                return True
    except Exception:
        pass
    return False


def _own_busy(slug):
    with _STATE_LOCK:
        return _JOBS.get(slug) is not None


# ---------------------------------------------------------------------------
#  Графы ComfyUI / ComfyUI graphs
# ---------------------------------------------------------------------------


_CONT_LEAD = ("This is a seamless continuation of the same shot from the previous clip at the current pose. "
              "Everything described earlier has already happened — do not repeat any turn, step or gesture; "
              "the motion carries on naturally from where it is now.")


def _part_timeline(motion, off, dur, scene_dur):
    """Тайм-биты сцены (0..scene_dur) → окно части [off, off+dur] с метками 0.00..dur."""
    try:
        dur = max(0.1, float(dur))
        off = max(0.0, float(off))
        scene_dur = max(float(scene_dur or 0.0), off + dur)
    except (TypeError, ValueError):
        return ""
    beats = SB._parse_beats(motion)
    if not beats:
        tm = SB._normalize_motion(motion or "continuous smooth action", scene_dur)
        beats = SB._parse_beats(tm)
    if not beats:
        return SB._normalize_motion(motion or "continuous smooth action", dur)
    a0, b0 = off, off + dur
    selected = []
    for a, b, t in beats:
        if b <= a0 + 0.01 or a >= b0 - 0.01:
            continue
        aa = max(0.0, a - a0)
        bb = min(dur, b - a0)
        if bb > aa + 0.02:
            selected.append((aa, bb, t))
    if not selected:
        return SB._normalize_motion(motion or "continuous smooth action", dur)
    out = []
    prev = 0.0
    for i, (a, b, t) in enumerate(selected):
        st = 0.0 if i == 0 else prev
        en = dur if i == len(selected) - 1 else round(b, 2)
        if en <= st + 0.02:
            if i == len(selected) - 1:
                break
            continue
        out.append((st, en, t))
        prev = en
    if not out:
        return SB._normalize_motion(motion or "continuous smooth action", dur)
    out[-1] = (out[-1][0], dur, out[-1][2])
    return SB._format_beats(out, dur)


_ARTICULATION = re.compile(
    r"\b(?:mouth|lips?|jaw|vowels?|consonants?|syllables?|phonemes?|articulat\w*|"
    r"high note|held note|sings?|singing|lip[- ]?sync\w*)\b|<audio\s*1>|"
    r"\b(?:рот|губ[ыауе]|губами|челюст\w*|по[её]т|слог\w*)\b", re.I)


_CAM_ACTION = re.compile(
    r"\b(?:zoom\w*|push(?:es|ing)?[ -]in|pull(?:s|ing)?[ -]out|doll(?:y|ies)\w*|handheld|"
    r"pan(?:s|ning)?|tilt(?:s|ing)? (?:up|down)|orbit\w*|tracking shot|close[ -]?up|"
    r"camera (?:\w+ ){0,2}(?:move|follow|track|approach|push|pull|swing|drift|rise|bob)\w*|"
    r"refram\w*|cutaway\w*|reaction shot|insert shot|camera angle|dutch angle|"
    r"зум\w*|наезд\w*|отъезд\w*|крупн\w* план\w*|камер[ауыой]+ (?:\w+ ){0,2}"
    r"(?:приближа|отдаля|движ|едет|облета|следу|поднима|опуска|плыв|летит|враща|панорам)\w*)\b", re.I)


def _static_text(text):
    text = re.sub(r"\[Shot\s+\d+\]|(?:LOCKED_MASTER|DIRECTED_CAMERA)\s*:", "", text, flags=re.I)
    return " ".join(c.strip() for c in re.split(r"(?<=[,;.!?])\s+|\n+", text)
                    if not _CAM_ACTION.search(c))


_LOCKED_MASTER = (
    "The entire video is presented as one continuous locked-off master shot. "
    "The camera remains physically fixed in the exact viewpoint established by <Picture 1>, "
    "preserving the same framing, focal length, field of view, perspective, visible background area, "
    "headroom, and subject scale throughout. Within this unchanged master composition, ")

_LOCKED_END = (
    "Identities, anatomy, hair, accessories, clothing, lighting, room geometry, "
    "background placement, and the established composition remain consistent throughout.")


def _anchor_marks(anchors, vocal=False):
    """Строки «на X.XX с: <что на кадре>» для промпта части (якоря кадров «лестницы»)."""
    marks = []
    for a in (anchors or []):
        d = _static_text(str(a.get("desc") or ""))
        if vocal:
            d = ", ".join(c.strip() for c in re.split(r"[,;]", d) if not _ARTICULATION.search(c))
        d = " ".join(d.split()).strip(" ,;.-")
        if d:
            marks.append("at %.2f seconds: %s" % (float(a.get("t_local") or 0.0), d))
    return marks


_DIR_APPEARANCE = (" <Picture 1> is only an identity reference for the people, creatures and objects: take from it "
                   "their faces, hair, bodies, clothing and colors, nothing else. Ignore the background, framing, "
                   "camera angle and poses of <Picture 1>.")
_DIR_FIRST = "A single continuous shot with no cuts and no scene changes."
_DIR_NEXT = ("A single continuous shot with no cuts and no scene changes: it continues directly from the opening "
             "frames, in the same place, with the same camera position and framing, and the action flows on from them.")


def _director_prompt(scene, first, nav_slots):
    """Промпт блока-сцены режима «режиссёр» (Story-стиль): текст режиссёра + <Picture N>."""
    base = str(scene.get("prompt") or "").strip()
    if base and "<Picture" not in base:
        base = (base.rstrip() + _DIR_APPEARANCE).strip()
    n = 2
    for _slot in (nav_slots or []):
        if ("<Picture %d>" % n) not in base:
            base += (" Also use <Picture %d> as a reference for the place, creature or object shown in it, "
                     "with its exact look, whenever it appears." % n)
        n += 1
    return ((_DIR_FIRST if first else _DIR_NEXT) + " " + base).strip()


def _h3_prompt(scene, prompt, motion, seconds, off, vocal, pauses, continuation=False, anchors=None):
    """H3 Director Mode B: one picture, one shot. Camera policy belongs next to the action."""
    locked = scene.get("camera", "static") == "static"
    pose = _static_text(scene.get("opening_pose") or "") or prompt or "The visible subjects retain their original positions."
    pose = " ".join(pose.split()).strip(" .")
    people = scene.get("people", -1)
    cast = "The same subjects remain present throughout."
    if people == 1:
        cast = "Exactly one person is visible throughout, <Subject 1> alone."
    elif people == 0 and not vocal:
        cast = "The scene remains unpopulated."
    elif people > 1:
        cast = f"Exactly the same {people} people remain visible throughout."
    beats = SB._parse_beats(motion)
    if beats:
        # The director uses continuous prose unless the user supplied a timed script.
        selected = [(max(a-off, 0.), min(b-off, seconds), text) for a,b,text in beats
                    if b > off + .01 and a < off + seconds - .01]
        motion = (SB._format_beats(selected) if scene.get("motion_source") in ("strict", "manual", "supplement")
                  else ". ".join(t.rstrip(".") for a,b,t in selected))
    action = motion.strip(" .") or "the visible subjects maintain their natural positions"
    if anchors:
        marks = _anchor_marks(anchors, vocal)
        if marks:
            action += (". Anchor moments inside this clip - the picture must show these states at these exact "
                       "times: " + "; ".join(marks))
    if locked:
        direction = _LOCKED_MASTER
        if vocal:
            direction += ("the performer maintains the original distance and head height, "
                          "keeping the same amount of space above the head. ")
        closing = _LOCKED_END
    else:
        move = scene.get("camera_directive") or scene.get("camera_move") or SB.CAMERA_MOVES.get(scene["camera"], {}).get("prompt", "")
        direction = move.strip(" .") + ". "
        closing = ("Once the requested movement is complete, hold the resulting composition. "
                   "The original appearance, clothing and lighting remain consistent throughout.")
    sound = "N/A"
    sync = ""
    if vocal:
        sync = " Synchronize singing only to <Audio 1>. Lips rest during silence and resume with the voice."
        if pauses:
            sync += " Vocal pauses (seconds): " + ", ".join("%.2f-%.2f" % p for p in pauses) + "."
        sound = "The original vocal performance from <Audio 1>."
    if continuation:
        # Часть 2+ / следующая сцена одного дубля: <Picture 1> — последний кадр
        # предыдущего блока. Нельзя вставлять исходную opening_pose: H3 вернётся к фото.
        alignment = ("How the reference pictures align with the target video - <Picture 1> is the final frame "
                     "of the preceding clip and aligns with the 0.00-second mark of the target video as the leading "
                     "first frame. This is a seamless continuation of the same take, not a new shot. "
                     f"Target duration {seconds:.2f} seconds.")
        summary = ("summary:\n[continuation + reference generation] One continuous take continuing seamlessly "
                   "from <Picture 1>, with no cut, no reset and no return to any earlier pose.")
        subject = (f"<Subject 1> is the main subject visible in <Picture 1>. {cast} The current appearance, pose, "
                   "framing, and lighting at the 0.00-second mark follow <Picture 1>.")
        opening = ("The shot opens on the exact position, pose, framing, and lighting established by <Picture 1> "
                   "and continues naturally from that exact moment.")
        carry = (" Everything before <Picture 1> has already happened: do not restart the scene, do not repeat "
                 "earlier gestures, and do not return to the opening pose of the original reference photo.")
    else:
        alignment = ("How the reference pictures align with the target video - <Picture 1> aligns with the "
                     f"0.00-second mark of the target video and is the leading first frame. Target duration {seconds:.2f} seconds.")
        summary = ("summary:\n[keyframe completion + reference generation] One continuous take of the original scene in <Picture 1>.")
        subject = (f"<Subject 1> is the main subject visible in <Picture 1>. {cast} The original appearance, opening pose, "
                   "framing, and lighting follow <Picture 1>.")
        opening = f"The shot opens on the position, framing, and lighting established by <Picture 1>: {pose}."
        carry = ""
    return (
        alignment + "\n\n" + summary + "\n\n"
        "subject_definitions:\n" + subject + "\n\n"
        "integrated_multimodal_description: [Shot 1] Live-action observational footage with the original lighting, exposure and "
        "color temperature of <Picture 1>. " + opening + carry + " "
        f"{direction}{action}.{sync} {closing}\n\n"
        f"overall_soundscape: {sound}\n\nnon_diegetic_music: N/A")


def _video_prompt(scene, typ, part=0, parts=1, off=0.0, seconds=None, lora_prompt="", vocal_pauses=(), h3=True,
                  continuation=False, anchors=None):
    prompt = str(scene.get("prompt") or "").strip()
    _lp = str(lora_prompt or "").strip()
    if _lp and not scene.get("fixed_visual") and _lp.lower() not in prompt.lower():
        prompt = (_lp + ", " + prompt).strip(", ")
    motion = str(scene.get("motion_prompt") or "").strip()
    vocal = typ in ("lipsync", "sing")
    if vocal:
        # Old boards can prescribe vowels over silence. Never rewrite saved prompts.
        prompt = ", ".join(c.strip() for c in re.split(r"[,;]", prompt) if not _ARTICULATION.search(c))
        if _ARTICULATION.search(motion) and scene.get("motion_source") not in ("strict", "manual", "supplement"):
            motion = ""
    cam = str(scene.get("camera") or "static")
    locked = cam == "static"
    if locked or scene.get("camera_directive"):
        prompt = _static_text(prompt)
        beats = SB._parse_beats(motion)
        motion = (SB._format_beats([(a, b, _static_text(t)) for a, b, t in beats])
                  if beats else _static_text(motion))
    cam_move = str(scene.get("camera_move") or SB.CAMERA_MOVES.get(cam, {}).get("prompt") or "")
    try:
        scene_dur = float(scene.get("duration") or 0.0)
    except (TypeError, ValueError):
        scene_dur = 0.0
    try:
        _dur = float(seconds) if seconds is not None else scene_dur
    except (TypeError, ValueError):
        _dur = scene_dur
    if _dur <= 0.2:
        _dur = scene_dur
    try:
        _off = float(off or 0.0)
        _p = int(part or 0)
    except (TypeError, ValueError):
        _off, _p = 0.0, 0
    if h3:
        return _h3_prompt(scene, prompt, motion, _dur, _off, vocal, vocal_pauses, continuation=continuation,
                          anchors=anchors)
    base = prompt
    if not base:
        base = "Preserve the original reference image."
    if continuation:
        base = _CONT_LEAD + " " + base
    if scene.get("fixed_visual"):
        base += " " + motion
    elif _dur > 0.2 and (motion or not vocal):
        _beats = _part_timeline(motion or prompt, _off, _dur, scene_dur or _dur)
        if _beats:
            base += (" [VIDEO DURATION - mandatory] Target duration: %.2f seconds. "
                     "Every timing beat stays within 0.00-%.2f seconds. Timeline: %s" % (_dur, _dur, _beats))
    _cam_dir = str(scene.get("camera_directive") or "").strip()
    if vocal:
        sync = ("Synchronize singing only to <Audio 1>. Natural expressions, lips at rest during silence. "
                "Resume singing only when the voice returns. ")
        if vocal_pauses:
            sync += "Vocal pauses (seconds): " + ", ".join("%.2f-%.2f" % p for p in vocal_pauses) + ". "
        base = sync + base
    _marks = _anchor_marks(anchors, vocal)
    if _marks:
        base += (" Anchor moments - the picture must show these states at these exact times: "
                 + "; ".join(_marks) + ".")
    if locked:
        base = _LOCKED_MASTER.replace("<Picture 1>", "the reference image") + base + " " + _LOCKED_END
    else:
        base = (_cam_dir or cam_move) + " " + base + " Hold the resulting composition after the requested move."
    return base[:4000]


def _hero_key_in_input(slug, scene, fmt, primary):
    """Скопировать ключевой кадр сцены в input ComfyUI под уникальным именем."""
    src = _scene_key_frame(slug, scene, fmt, primary)
    if not src:
        return ""
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        inp = ""
    if not inp or not os.path.isdir(inp):
        return ""
    name = "neron_mv_scene_%s_%s_%s.png" % (slug, scene.get("id") or "s", _fmt_id(fmt))
    dst = os.path.join(inp, name)
    try:
        from PIL import Image
        im = Image.open(src)
        im = im.convert("RGB")
        im.save(dst, format="PNG")
    except Exception:
        try:
            shutil.copy2(src, dst)
        except Exception:
            return ""
    return name


def _chain_lead_in_input(slug, sid, fmt, part, prev_path):
    """Последний кадр предыдущего блока → PNG в input ComfyUI. → (name, abs_path) | ("", "")."""
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        inp = ""
    if not inp or not os.path.isdir(inp):
        return "", ""
    name = "neron_mv_scene_%s_%s_%s_p%d_lead.png" % (slug, sid, _fmt_id(fmt), int(part) + 1)
    dst = os.path.join(inp, name)
    try:
        import cv2
        cap = cv2.VideoCapture(prev_path)
        if not cap.isOpened():
            return "", ""
        last = None
        try:
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                last = frame
        finally:
            cap.release()
        if last is None:
            return "", ""
        from PIL import Image
        Image.fromarray(cv2.cvtColor(last, cv2.COLOR_BGR2RGB)).save(dst, format="PNG")
        return name, dst
    except Exception as e:
        print(TAG, "Кадр-склейка не взят:", str(e)[:200])
        return "", ""


def _anchor_in_input(slug, sid, fmt, part, j, src_rel):
    """Картинка-якорь кадра «лестницы» из проекта → PNG в input ComfyUI. → имя | ''."""
    src = P.existing_in_project(slug, str(src_rel or ""))
    if not src:
        return ""
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        inp = ""
    if not inp or not os.path.isdir(inp):
        return ""
    name = "neron_mv_scene_%s_%s_%s_p%d_a%d.png" % (slug, sid, _fmt_id(fmt), int(part) + 1, int(j) + 1)
    dst = os.path.join(inp, name)
    try:
        from PIL import Image
        with Image.open(src) as im:
            im.convert("RGB").save(dst, format="PNG")
    except Exception:
        try:
            shutil.copy2(src, dst)
        except Exception:
            return ""
    return name


def _h3_frames(seconds, fps=H3_FPS):
    """Точно как engine/frames.py::seconds_to_frames — округление ВВЕРХ до сетки 17k+5 кадров."""
    raw = max(5, int(round(float(seconds) * int(fps))))
    rem = raw % 17
    if rem != 5:
        raw += (5 - rem) if rem < 5 else (5 - rem + 17)
    return int(raw)


def _vocal_window_in_input(slug, sid, part, start_abs, seconds, pauses=None):
    """Вырезать окно вокал-стема под длину видео H3 и положить WAV в input ComfyUI (LoadAudio).
    ВАЖНО: H3 принимает только сетку 17k+5 кадров, т.е. видео длиннее запрошенных seconds на 0..0.7 с.
    Референс-аудио должно быть РОВНО длиной с видео (кадры/24): хвост после конца окна добиваем
    настоящей тишиной, иначе H3 повторяет конец фразы / продолжает петь после конца песни."""
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        inp = ""
    if not inp or not os.path.isdir(inp):
        return ""
    voc = os.path.join(P.project_dir(slug), "analysis", "vocals.flac")
    if not os.path.isfile(voc):
        return ""
    import soundfile as sf
    with sf.SoundFile(voc) as src:
        sr = src.samplerate
        start = max(0, round(start_abs * sr))
        if start >= len(src):
            return ""
        src.seek(start)
        data = src.read(round((start_abs + seconds) * sr) - start, dtype="float32", always_2d=True)
    if data.ndim == 1:
        data = data[:, None]
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    frames = _h3_frames(max(1.0, float(seconds)))
    video_sec = float(frames) / float(H3_FPS)
    chunk = np.clip(data[:, :2], -1.0, 1.0)
    if pauses is not None:
        pauses.extend(SB.vocal_pauses(chunk, sr, seconds))
    need = int(round(video_sec * sr))
    if len(chunk) < need:
        pad = np.zeros((need - len(chunk), 2), dtype=np.float32)
        chunk = np.concatenate([chunk, pad], axis=0)
    elif len(chunk) > need:
        chunk = chunk[:need]
    if len(chunk) < int(0.05 * sr):
        chunk = np.zeros((int(0.05 * sr), 2), dtype=np.float32)
    name = "neron_mv_scene_%s_%s_p%d_vocal.wav" % (slug, sid, int(part) + 1)
    dst = os.path.join(inp, name)
    sf.write(dst, chunk.astype(np.float32), int(sr), subtype="PCM_16", format="WAV")
    return name


def _check_pauses(path, pauses, seconds):
    if not any(b - a >= .75 for a, b in pauses):
        return {}
    import folder_paths
    roots = [folder_paths.models_dir] + [os.path.dirname(os.path.normpath(d))
                                        for d in folder_paths.get_folder_paths("checkpoints")]
    for root in roots:
        model = os.path.join(root, "neron_face", "face_landmarker.task")
        if os.path.isfile(model):
            break
    else:
        return {}
    try:
        proc = subprocess.run([sys.executable, "-I", "-B", os.path.join(os.path.dirname(__file__), "vocal_check.py"),
                               path, model, json.dumps(pauses), str(round(seconds * H3_FPS))],
                              capture_output=True, timeout=45, check=True,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        return json.loads(proc.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        print(TAG, "Проверка пауз пропущена:", str(error)[:150])
        return {}


def _scene_graph(slug, scene, fmt, part, parts, engine, hd, seed, prompt_text, img_name, vocal_name,
                 out_w, out_h, motion_lora="", motion_lora_strength=0.0,
                  style_lora="", style_lora_strength=0.0, extra_lora="", extra_lora_strength=0.0,
                  audio_guide=True, h3_mode="balance", photo=False, anchors=None, director=None):
    """Собрать граф /prompt для части сцены. → (graph, save_node_id)."""
    typ = str(scene.get("type") or "scene")
    lipsync = typ == "lipsync"
    # Поющий герой на любом плане (крупный/средний/общий) должен идти через Ref2VA с ref_audio:
    # раньше 'sing' шёл через fl2va без звука — рот двигался сам по себе (особенно заметно на дальних планах).
    use_ref = bool(lipsync or (typ == "sing" and vocal_name))
    g = {}
    p_idx = int(part.get("part") or 0) if isinstance(part, dict) else int(part or 0)
    prefix = "Neron_Music_Video/%s/render/raw/%s_%s_p%d" % (slug, scene.get("id") or "s", _fmt_id(fmt), p_idx + 1)
    combine = {
        "filename_prefix": prefix, "format": VIDEO_FORMAT_H264, "quality_crf": 18,
        "fps": float(H3_FPS),
    }
    # ---- lipsync и поющие сцены (sing) — на H3 Ref2VA (ref_audio + ref_image_0) ----
    if use_ref or engine == "h3":
        g["1"] = {"class_type": "NeronPromptText", "inputs": {"prompt": prompt_text}}
        g["2"] = {"class_type": "LoadImage", "inputs": {"image": img_name}}
        use_lipsync = use_ref
        if use_lipsync and vocal_name:
            g["3"] = {"class_type": "LoadAudio", "inputs": {"audio": vocal_name}}
        # H3 рисует базовый размер; HD (RelayVSR ×2) делает NeronCinemaUpscale ниже
        w, h = int(out_w), int(out_h)
        eng_inputs = {
            "mode": H3_MODES[h3_mode],
            "seconds": round(float(part.get("seconds") or 1.0), 3),
            "resolution_mode": H3_RES_MANUAL,
            "resolution_preset": H3_RES_PRESET_169,
            "manual_width": w,
            "manual_height": h,
            "divisible_by": 32,
            "turbo_steps": H3_STEPS_REF2V if use_lipsync and h3_mode == "turbo" else H3_STEPS_FL2V,
            "normal_steps": 20,
            "seed": int(seed) & 0x7fffffff,
            "free_after_run": True,
            "decode_tile_size": 0,
            "unet_model": H3_UNET_REF2VA if use_lipsync else H3_UNET_FL2VA,
            "clip_model": H3_CLIP,
            "vae_video_model": H3_VAE_VIDEO,
            "vae_audio_model": H3_VAE_AUDIO,
            "turbo_lora_model": H3_LORA_REF2V if use_lipsync else H3_LORA_FL2V,
            "prompt": ["1", 0],
            "ref_image_0": ["2", 0],
        }
        cls = _comfy_nodes().get("NeronH3EngineV2")
        optional = cls.INPUT_TYPES().get("optional", {}) if hasattr(cls, "INPUT_TYPES") else {}
        if (not director and (use_lipsync or scene.get("camera", "static") == "static")
                and "first_frame_guide" in optional):
            eng_inputs["first_frame_guide"] = True
        if (photo and use_lipsync and scene.get("camera", "static") == "static"
                and scene.get("people", -1) in (-1, 1) and "locked_portrait" in optional):
            eng_inputs["locked_portrait"] = True
        if use_lipsync and vocal_name:
            eng_inputs["ref_audio"] = ["3", 0]
            if audio_guide and "audio_guide" in optional:
                eng_inputs["audio_guide"] = True
        # LoRA-стек H3 (до 3 слотов: движение / стиль-аниме / окружение-детали) → отдельный H3_LORAS → вход loras движка
        lora_slots = []
        for _nm, _sv in ((motion_lora, motion_lora_strength), (style_lora, style_lora_strength),
                         (extra_lora, extra_lora_strength)):
            nm = str(_nm or "").strip()
            try:
                sv = float(_sv or 0.0)
            except (TypeError, ValueError):
                sv = 0.0
            if not nm or nm == H3_NO_LORA or abs(sv) <= 1e-6 or not _have_file(("loras",), nm):
                continue
            if any(nm == x[0] for x in lora_slots):
                continue
            lora_slots.append((nm, round(sv, 3)))
        if lora_slots:
            li = {}
            for k in range(3):
                if k < len(lora_slots):
                    li["slot_%d_enabled" % (k + 1)] = True
                    li["slot_%d_lora" % (k + 1)] = lora_slots[k][0]
                    li["slot_%d_strength" % (k + 1)] = lora_slots[k][1]
                else:
                    li["slot_%d_enabled" % (k + 1)] = False
                    li["slot_%d_lora" % (k + 1)] = H3_NO_LORA
                    li["slot_%d_strength" % (k + 1)] = 1.0
            g["7"] = {"class_type": "NeronH3LoraStackV2", "inputs": li}
            eng_inputs["loras"] = ["7", 0]
        # Режим «режиссёр» (Story-стиль): <Picture 1> = герой-внешность в каждом блоке,
        # средние кадры — <Picture 2..> (Ref2VA), начало блока и финал последнего — через NeronH3Guides.
        if director:
            g["2"] = {"class_type": "LoadImage", "inputs": {"image": director.get("appearance") or img_name}}
            for _j, _nm in enumerate(list(director.get("navs") or [])[:3], start=1):
                _lid = str(14 + _j)
                g[_lid] = {"class_type": "LoadImage", "inputs": {"image": _nm}}
                eng_inputs["ref_image_%d" % _j] = [_lid, 0]
            if "guides" in optional and "NeronH3Guides" in _comfy_nodes():
                _gi = {}
                if director.get("first"):
                    g["10"] = {"class_type": "LoadImage", "inputs": {"image": director["first"]}}
                    _gi["image_1"] = ["10", 0]
                    _gi["frame_1"] = 0
                if director.get("last"):
                    g["11"] = {"class_type": "LoadImage", "inputs": {"image": director["last"]}}
                    _gi["image_2"] = ["11", 0]
                    _gi["frame_2"] = -1
                if _gi:
                    g["14"] = {"class_type": "NeronH3Guides", "inputs": _gi}
                    eng_inputs["guides"] = ["14", 0]
        # Якоря кадров «лестницы»: LoadImage → NeronH3Guides → движок (MiniMaxH3AddGuide, frame_idx).
        elif anchors and "guides" in optional and "NeronH3Guides" in _comfy_nodes():
            gi = {}
            for j, a in enumerate(list(anchors)[:4], start=1):
                nm = str(a.get("name") or "")
                if not nm:
                    continue
                lid = str(10 + j - 1)
                g[lid] = {"class_type": "LoadImage", "inputs": {"image": nm}}
                gi["image_%d" % j] = [lid, 0]
                gi["frame_%d" % j] = int(a.get("local") or 0)
            if gi:
                g["14"] = {"class_type": "NeronH3Guides", "inputs": gi}
                eng_inputs["guides"] = ["14", 0]
        g["4"] = {"class_type": "NeronH3EngineV2", "inputs": eng_inputs}
        upstream = ["4", 0]
        if hd:
            g["5"] = {"class_type": "NeronCinemaUpscale", "inputs": {"image": ["4", 0], "method": CINE_UPSCALE_RELAY}}
            upstream = ["5", 0]
        combine["images"] = upstream
        g["6"] = {"class_type": "NeronVideoCombine", "inputs": combine}
        return g, "6"
    # ---- sing / scene: быстрый или кино-движок ----
    if engine == "fast":
        g["2"] = {"class_type": "LoadImage", "inputs": {"image": img_name}}
        g["4"] = {"class_type": "NeronH3Fast", "inputs": {
            "prompt": prompt_text, "seconds": round(float(part.get("seconds") or 1.0), 3),
            "size": FAST_SIZE_AUTO, "mode": FAST_MODE_FAST, "seed": int(seed) & 0x7fffffff,
            "image": ["2", 0],
        }}
        combine["images"] = ["4", 0]
        g["6"] = {"class_type": "NeronVideoCombine", "inputs": combine}
        return g, "6"
    # cinema: H3 + кино-LoRA + (RelayVSR ×2 / без апскейла)
    g["2"] = {"class_type": "LoadImage", "inputs": {"image": img_name}}
    g["4"] = {"class_type": "NeronH3Cinema", "inputs": {
        "prompt": prompt_text, "image": ["2", 0], "seconds": round(float(part.get("seconds") or 1.0), 3),
        "mode": CINEMA_MODE_FAST, "enhance": CINEMA_ENHANCE,
        "upscale": CINEMA_UPSCALE_HD if hd else CINEMA_UPSCALE_NONE,
        "seed": int(seed) & 0x7fffffff, "save_latents": False, "motion_fix": False,
        "aspect": CINE_ASPECT.get(fmt, CINE_ASPECT[F.PRIMARY_FORMAT]),
    }}
    combine["images"] = ["4", 0]
    g["6"] = {"class_type": "NeronVideoCombine", "inputs": combine}
    return g, "6"


def _video_from_outputs(entry):
    outs = (entry or {}).get("outputs") or {}
    keys = ["6"] + [k for k in outs.keys() if k != "6"]
    for key in keys:
        v = outs.get(key)
        if not isinstance(v, dict):
            continue
        arr = v.get("neron_video")
        if isinstance(arr, list) and arr and isinstance(arr[0], dict) and arr[0].get("filename"):
            return arr[0]
        for kk in ("images", "audio"):
            pass
    return None


def _describe_prompt_reject(resp):
    return SB._describe_prompt_reject(resp)


def _describe_history_error(entry):
    return SB._describe_history_error(entry)


def _run_one_graph(slug, job, graph, save_id, timeout=RENDER_TIMEOUT):
    """POST /prompt → ждать /history → путь к сохранённому mp4. Отмена/ошибки — _SceneError/_JobCancelled."""
    resp = _local("POST", "/prompt", {"prompt": graph, "client_id": "neron_mv_sc_%s" % job["id"]}, timeout=60)
    pid = str((resp or {}).get("prompt_id") or "")
    if not pid:
        raise _SceneError("scene.render_failed", _describe_prompt_reject(resp) or ("HTTP %s" % resp.get("_status", "?")))
    job["prompt_id"] = pid
    _persist_job(slug, job)
    if job.get("cancel"):
        try:
            _local("POST", "/queue", {"delete": [pid]}, timeout=15)
        except Exception:
            pass
        try:
            _local("POST", "/interrupt", {"prompt_id": pid}, timeout=15)
        except Exception:
            pass
        job["prompt_id"] = ""
        raise _JobCancelled()
    t0 = time.time()
    entry, missing = None, 0
    while True:
        if job.get("cancel"):
            raise _JobCancelled()
        if time.time() - t0 > timeout:
            raise _SceneError("scene.render_failed", "timeout after %d s" % int(timeout))
        h = _local("GET", "/history/" + urllib.parse.quote(pid), timeout=20)
        cand = h.get(pid) if isinstance(h, dict) else None
        if isinstance(cand, dict):
            st = cand.get("status") or {}
            sstr = str(st.get("status_str") or "")
            if sstr == "error":
                if job.get("cancel"):
                    raise _JobCancelled()
                raise _SceneError("scene.render_failed", _describe_history_error(cand))
            if sstr == "success" or (st.get("completed") is True and cand.get("outputs")) or (cand.get("outputs") and not sstr):
                entry = cand
                break
        elif time.time() - t0 > 3.0:
            q = _local("GET", "/queue", timeout=20)
            qids = []
            for key in ("queue_running", "queue_pending"):
                for it in (q.get(key) or []):
                    try:
                        qids.append(str(it[1]))
                    except Exception:
                        pass
            if pid not in qids:
                h2 = _local("GET", "/history/" + urllib.parse.quote(pid), timeout=20)
                if isinstance(h2, dict) and isinstance(h2.get(pid), dict):
                    continue
                missing += 1
                if missing >= 3:
                    raise _SceneError("scene.cancelled" if job.get("cancel") else "scene.interrupted", "")
            else:
                missing = 0
        time.sleep(POLL_SECONDS)
    job["prompt_id"] = ""
    out = _video_from_outputs(entry)
    if not out:
        raise _SceneError("scene.render_failed", "no video in outputs")
    import folder_paths
    src = os.path.join(folder_paths.get_output_directory(), out.get("subfolder") or "", out["filename"])
    if not os.path.isfile(src):
        raise _SceneError("scene.render_failed", "saved video not found: " + str(out.get("filename")))
    return src


# ---------------------------------------------------------------------------
#  Запуск рендера сцен / start
# ---------------------------------------------------------------------------


def start_scenes(slug, scene_ids=None, force=False, engine=None, hd=None, formats=None, only_primary=False,
                 h3_mode=None, lock_background=None):
    """Запустить фоновый рендер сцен (H3). Возвращает state_pack с job."""
    pp = _load(slug)
    P.require_song_approved(pp)
    P.require_storyboard_approved(pp)
    board = SB._load_board(slug)
    scenes = board.get("scenes") or []
    if not scenes:
        raise ApiError("storyboard.empty", 400)
    ids = [str(x).strip() for x in (scene_ids or []) if str(x).strip()]
    known = {str(s.get("id") or "") for s in scenes}
    bad = [i for i in ids if i not in known]
    if bad:
        raise ApiError("storyboard.bad_scene", 404, text=bi("storyboard.bad_scene") + ": " + ", ".join(bad), missing=bad)
    with _STATE_LOCK:
        if _JOBS:
            raise ApiError("scene.busy", 409)
        if _other_busy():
            raise ApiError("scene.other_busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        P.require_storyboard_approved(pp)
        board = SB._load_board(slug)
        st = _settings(pp)
        if engine is not None:
            eng = str(engine or "").strip().lower()
            if eng not in ENGINES:
                raise ApiError("bad_request", 400)
            st["engine"] = eng
        if hd is not None:
            st["hd"] = bool(hd)
        if lock_background is not None:
            st["lock_background"] = bool(lock_background)
        if h3_mode is not None:
            if str(h3_mode) not in H3_MODES:
                raise ApiError("bad_request", 400)
            st["h3_mode"] = h3_mode
        ops, missing_frames, missing_vocals = _plan_ops(slug, pp, board, ids or None, bool(force), formats,
                                                         only_primary=only_primary)
        if missing_frames:
            raise ApiError("scene.missing_frame", 400, text=bi("scene.missing_frame") + ": " + ", ".join(missing_frames),
                           missing=missing_frames)
        if missing_vocals:
            raise ApiError("scene.no_vocals", 409, text=bi("scene.no_vocals") + ": " + ", ".join(missing_vocals),
                           missing=missing_vocals)
        if not ops:
            pack = state_pack(slug, pp, board)
            pack["unchanged"] = True
            return pack
        rdy = _engine_ready(st["engine"], bool(st["hd"]))
        if not any(not key.startswith("h3_") for key in rdy["missing"]):
            ids_to_render = {o["scene_id"] for o in ops}
            selected = [s for s in board["scenes"] if s["id"] in ids_to_render]
            vocal = [s for s in selected if s["type"] in ("sing", "lipsync")]
            groups = ["h3", "face"]
            if st["h3_mode"] != "turbo":
                groups.append("hd")
            if st["hd"] and st["engine"] == "h3":
                groups.append("relay")
            if vocal:
                groups.append("mouth")
                if st["lock_background"] and (pp.get("hero") or {}).get("image") and any(
                        s.get("camera", "static") == "static" and s.get("people", -1) in (-1,1) for s in vocal):
                    groups.append("matte")
            skip = set()
            if not vocal:
                skip.update((H3_UNET_REF2VA, H3_LORA_REF2V))
            if len(vocal) == len(selected) and st["engine"] == "h3":
                skip.update((H3_UNET_FL2VA, H3_LORA_FL2V))
            setup.ensure(*groups, skip=skip)
            rdy = _engine_ready(st["engine"], bool(st["hd"]))
            if H3_UNET_FL2VA in skip:
                rdy["missing"] = [k for k in rdy["missing"] if k not in ("h3_fl2va","h3_lora_fl2v")]
            if H3_UNET_REF2VA in skip:
                rdy["missing"] = [k for k in rdy["missing"] if k not in ("h3_ref2va","h3_lora_ref2v")]
            rdy["ok"] = not rdy["missing"]
        if not rdy.get("ok"):
            raise ApiError("scene.no_nodes", 409,
                           text=bi("scene.no_nodes") + ": " + ", ".join(rdy.get("missing") or []),
                           missing=rdy.get("missing") or [])
        job = {
            "id": uuid.uuid4().hex[:12], "state": "running", "kind": "scenes", "slug": slug,
            "stage": "queue", "started": time.time(), "finished": None, "error_key": "", "error": "",
            "progress": 0.01, "current": "", "total": len(ops), "done_count": 0,
            "scene_id": "", "format": "", "part": 0, "parts": 1, "force": bool(force),
            "scene_ids": sorted({o["scene_id"] for o in ops}), "formats": sorted({o["format"] for o in ops}),
            "done_scene_ids": [],
            "h3_mode": st["h3_mode"],
            "engine": st["engine"], "hd": bool(st["hd"]), "result": {}, "prompt_id": "", "cancel": False,
            "seed": int(st.get("seed") or 0) or SB._new_seed(),
            "clarity": bool(st.get("clarity")), "ops": ops,
        }
        _JOBS[slug] = job
        _persist_job(slug, job)
        try:
            rb = pp["render"]
            rb["settings"] = st
            rb["error"] = ""
            rb["updated"] = time.time()
            pp = P.save_project(pp)
        except Exception:
            pass
    th = threading.Thread(target=_run_scenes_job, args=(slug, job), daemon=True, name="neron-mv-scene")
    th.start()
    # state_pack прочитает живой job из _JOBS
    pack = state_pack(slug, pp, board)
    pack["job"] = _snapshot_job(job)
    pack["unchanged"] = False
    return pack


def _cleanup_input_temps(slug):
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        return
    if not inp or not os.path.isdir(inp):
        return
    pre = "neron_mv_scene_%s_" % slug
    try:
        for name in os.listdir(inp):
            if name.startswith(pre):
                try:
                    os.remove(os.path.join(inp, name))
                except OSError:
                    pass
    except OSError:
        pass


def _scene_seed_for(job, scene, fmt, part):
    base_seed = int(job.get("seed") or 0) or 1
    idx = int(scene.get("index") or 0)
    fi = F.FORMAT_ORDER.index(fmt) if fmt in F.FORMAT_ORDER else 0
    return SB._scene_seed(base_seed, idx * 11 + fi * 5 + int(part) * 3 + 2)


def _render_checked(slug, job, graph, save_id, scene, reference, seconds, seed, random_seed, anchors=None):
    src = _run_one_graph(slug, job, graph, save_id)
    if anchors:
        # В блоке есть жёсткий якорь кадра: композиция законно меняется к якорю,
        # проверка «как в исходном ключевом кадре» тут неприменима.
        return src, seed, {}
    if scene.get("camera", "static") != "static":
        return src, seed, {}
    portrait = scene["type"] in ("sing", "lipsync") or scene.get("people") == 1
    count = round(seconds * H3_FPS)
    drift = framing.check(src, reference, count, portrait)
    # Keep fixed seeds reproducible. A major miss stays in raw, never overwrite a good take.
    if max(drift.values(), default=0) >= 1.5 and random_seed and not job.get("cancel"):
        job["current"] += " · Статика: повтор 1/1"
        _persist_job(slug, job)
        seed = SB._new_seed()
        graph["4"]["inputs"]["seed"] = seed
        src = _run_one_graph(slug, job, graph, save_id)
        drift = framing.check(src, reference, count, portrait)
    if job.get("cancel"):
        raise _JobCancelled()
    if max(drift.values(), default=0) >= 1.5:
        labels = {"scale": "масштаб лица", "headroom": "отступ над головой", "background": "положение фона"}
        raise _SceneError("scene.render_failed", "Статика · %s: нарушена композиция (%s). Дубль в render/raw. "
                          "Перерисуйте с другим seed." % (scene["id"], ", ".join(labels[k] for k in drift)))
    return src, seed, drift


def _run_scenes_job(slug, job):
    ops = list(job.get("ops") or [])
    error_key, error_text = "", ""
    generated = 0
    t_start = time.time()
    try:
        _scenes_dir(slug)
        for n, op in enumerate(ops):
            if job.get("cancel"):
                raise _JobCancelled()
            pp = _load(slug)
            board = SB._load_board(slug)
            scenes = board.get("scenes") or []
            sid = str(op.get("scene_id") or "")
            fmt = str(op.get("format") or "")
            scene = next((s for s in scenes if str(s.get("id") or "") == sid), None)
            if scene is None:
                job["done_count"] = n + 1
                job["progress"] = round(float(n + 1) / max(1, len(ops)), 4)
                continue
            st = _settings(pp)
            engine = job.get("engine") or st["engine"]
            hd = bool(job.get("hd"))
            enabled = _enabled_formats(pp)
            primary = enabled[0]
            part = int(op.get("part") or 0)
            parts = int(op.get("parts") or 1)
            sec = float(op.get("seconds") or 1.0)
            off = float(op.get("offset") or 0.0)
            job["stage"] = "render"
            job["scene_id"] = sid
            job["format"] = fmt
            job["part"] = part
            job["parts"] = parts
            job["current"] = "%s · %s%s" % (sid, fmt, (" · часть %d/%d" % (part + 1, parts)) if parts > 1 else "")
            _persist_job(slug, job)
            # ---- подготовка входа ComfyUI ----
            camera = (pp.get("settings") or {}).get("camera") or {}
            if camera.get("mode") == "manual" and not scene.get("director"):
                scene = dict(scene)
                SB._set_camera([scene], camera)
            typ = str(scene.get("type") or "scene")
            # Кадры «лестницы»: якоря, попавшие в этот блок (жёсткий guide в движке + текст в промпт).
            parts_raw = _scene_parts(scene)
            a_part = [] if scene.get("director") else _part_anchors(pp, board, scene, part, parts_raw)
            for j, a in enumerate(a_part):
                a["name"] = _anchor_in_input(slug, sid, fmt, part, j, a.get("image") or "")
            a_part = [a for a in a_part if a.get("name")]
            # Непрерывность: каждая часть 2+ и каждая следующая сцена одного
            # fixed_visual дубля стартует с последнего кадра предыдущего блока.
            parent = _part_parent(board, scene, fmt, part, _scene_parts(scene))
            if parent is not None:
                prev_rel = _part_parent_rel(parent)
                prev_path = P.existing_in_project(slug, prev_rel)
                if not prev_path:
                    raise _SceneError("scene.render_failed",
                                      "Нет предыдущего блока %s для продолжения %s — сначала отрендерите его."
                                      % (_part_parent_label(parent), sid))
                img_name, ref_path = _chain_lead_in_input(slug, sid, fmt, part, prev_path)
                if not img_name:
                    raise _SceneError("scene.render_failed",
                                      "Не удалось взять последний кадр блока %s для продолжения %s."
                                      % (_part_parent_label(parent), sid))
            else:
                if scene.get("director"):
                    # блок 1 режима «режиссёр» стартует с первого кадра (герой), не с ключевого кадра сцены
                    hero_rel = (pp.get("hero") or {}).get("image") or ""
                    img_name = _anchor_in_input(slug, sid, fmt, part, 90, hero_rel) if hero_rel else ""
                else:
                    img_name = ""
                if not img_name:
                    img_name = _hero_key_in_input(slug, scene, fmt, primary)
                if not img_name:
                    raise _SceneError("scene.missing_frame", "no key frame for " + sid)
                ref_path = _scene_key_frame(slug, scene, fmt, primary)
            vocal_name = ""
            pauses = []
            if typ in ("lipsync", "sing"):
                vocal_name = _vocal_window_in_input(slug, sid, part, float(scene.get("start") or 0.0) + off, sec, pauses)
                if not vocal_name:
                    raise _SceneError("scene.no_vocals", "vocals stem missing for " + sid)
            director_ctx = None
            if scene.get("director"):
                hero_rel = (pp.get("hero") or {}).get("image") or ""
                appearance = _anchor_in_input(slug, sid, fmt, part, 99, hero_rel) if hero_rel else ""
                navs, nav_names = [], []
                for j, slot in enumerate(scene.get("director_assets") or []):
                    ent = (pp.get("frames") or {}).get(slot) or {}
                    rel = ent.get("image") if isinstance(ent, dict) else ""
                    nm = _anchor_in_input(slug, sid, fmt, part, 20 + j, rel) if rel else ""
                    if nm:
                        navs.append(slot)
                        nav_names.append(nm)
                last_name = ""
                if scene.get("director_last"):
                    ent = (pp.get("frames") or {}).get("last") or {}
                    rel = ent.get("image") if isinstance(ent, dict) else ""
                    last_name = _anchor_in_input(slug, sid, fmt, part, 30, rel) if rel else ""
                director_ctx = {"appearance": appearance or img_name, "first": img_name, "navs": nav_names,
                                "nav_slots": navs, "last": last_name}
                prompt_text = _director_prompt(scene, parent is None, navs)
            else:
                prompt_text = _video_prompt(scene, typ, part=part, parts=parts, off=off, seconds=sec,
                                             lora_prompt=st.get("lora_trigger") or "", vocal_pauses=pauses,
                                             h3=bool(vocal_name) or engine == "h3",
                                             continuation=parent is not None, anchors=a_part)
            seed = _scene_seed_for(job, scene, fmt, part)
            base_w, base_h = SB._base_size(fmt)
            graph, save_id = _scene_graph(slug, scene, fmt, {"part": part, "seconds": max(1.0, sec)}, parts, engine, hd,
                                          seed, prompt_text, img_name, vocal_name, base_w, base_h,
                                          h3_mode=job.get("h3_mode", st["h3_mode"]), audio_guide=st["audio_guide"],
                                          photo=bool(st["lock_background"] and (pp.get("hero") or {}).get("image")),
                                          motion_lora="" if scene.get("camera") == "static" else st.get("motion_lora") or "",
                                          motion_lora_strength=st.get("motion_lora_strength") or 0.0,
                                          style_lora=st.get("style_lora") or "",
                                          style_lora_strength=st.get("style_lora_strength") or 0.0,
                                          extra_lora=st.get("extra_lora") or "",
                                          extra_lora_strength=st.get("extra_lora_strength") or 0.0,
                                          anchors=a_part, director=director_ctx)
            src, seed, drift = _render_checked(slug, job, graph, save_id, scene,
                                              ref_path, sec, seed, not st.get("seed"), anchors=a_part)
            check = _check_pauses(src, pauses, sec)
            rel = op.get("rel") or _part_rel(fmt, sid, part, parts)
            dest = os.path.join(P.project_dir(slug), *rel.split("/"))
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            try:
                if os.path.exists(dest):
                    os.remove(dest)
            except OSError:
                pass
            try:
                os.replace(src, dest)
            except OSError:
                shutil.move(src, dest)
            generated += 1
            # ---- обновить render/scenes.json и паспорт ----
            with _STATE_LOCK:
                cur_pp = _load(slug)
                cur_board = SB._load_board(slug)
                data = _load_scenes_json(slug)
                ent = data["scenes"].setdefault(sid, {}).setdefault(fmt, {})
                rels = list(ent.get("parts") or [])
                need = len(_scene_parts(scene))
                if len(rels) != need or len(set(rels)) != need:
                    rels = [_part_rel(fmt, sid, i, need) for i in range(need)]
                rels[part] = rel
                ent.setdefault("timing", {})[str(part)] = _part_timing(scene, (off, sec), a_part)
                ent.setdefault("anchors", {})[str(part)] = AN.signature(a_part)
                ent.setdefault("vocal_checks", {})[str(part)] = check
                ent.setdefault("framing_checks", {})[str(part)] = drift
                ent["chain"] = CHAIN_VERSION
                ent["h3_mode"] = job.get("h3_mode", st["h3_mode"]) if graph["4"]["class_type"] == "NeronH3EngineV2" else ""
                ent.update({"file": rels[0] if rels else rel, "parts": rels, "parts_count": int(parts),
                            "engine": engine, "hd": hd, "seed": seed, "seconds": round(sec, 3),
                            "updated": time.time()})
                _save_scenes_json(slug, data)
                rb = cur_pp["render"]
                rsc = rb.setdefault("scenes", {})
                rsc.setdefault(sid, {})[fmt] = {
                    "file": ent["file"], "parts": list(ent["parts"]), "engine": engine, "hd": hd,
                    "seed": seed, "updated": ent["updated"], "timing": ent["timing"],
                    "chain": CHAIN_VERSION,
                }
                rb["revision"] = int(cur_board.get("revision") or 0)
                rb["error"] = ""
                rb["updated"] = time.time()
                # статус: done, если финалы уже есть; иначе draft
                fmts_done = rb.get("formats") or {}
                en = _enabled_formats(cur_pp)
                if en and all(isinstance(fmts_done.get(f), dict) and fmts_done[f].get("final_file") for f in en):
                    rb["status"] = "done"
                else:
                    rb["status"] = "draft"
                P.save_project(cur_pp)
            if not any(str(o.get("scene_id") or "") == sid for o in ops[n + 1:]):
                _ds = job.setdefault("done_scene_ids", [])
                if sid not in _ds:
                    _ds.append(sid)
            job["done_count"] = n + 1
            job["progress"] = round(float(n + 1) / max(1, len(ops)), 4)
            _persist_job(slug, job)
        job["state"] = "done"
        job["finished"] = time.time()
        job["progress"] = 1.0
        job["stage"] = "done"
        job["current"] = ""
        job["result"] = {"parts": len(ops), "generated": generated, "seconds": round(time.time() - t_start, 1),
                         "engine": job.get("engine"), "hd": bool(job.get("hd"))}
    except _JobCancelled:
        error_key, error_text = "scene.cancelled", ""
    except _SceneError as e:
        error_key, error_text = e.key, e.text
        if job.get("cancel"):
            error_key = "scene.cancelled"
    except GateError as e:
        error_key = getattr(e, "key", "scene.render_failed")
        if error_key not in MESSAGES:
            error_key = "scene.render_failed"
        error_text = str(e)
    except Exception as e:
        error_key, error_text = "scene.render_failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print(TAG, "scene job failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            if error_key not in ("scene.cancelled",):
                print(TAG, "сцена: %s %s" % (error_key, error_text))
            try:
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["render"]["error"] = error_key
                        cur["render"]["updated"] = time.time()
                        try:
                            P.save_project(cur)
                        except Exception:
                            pass
            except Exception:
                pass
        _cleanup_input_temps(slug)
        if generated:
            _free_comfy()
        try:
            _persist_job(slug, job)
        except Exception:
            pass
        with _STATE_LOCK:
            if _JOBS.get(slug) is job:
                del _JOBS[slug]


def cancel_scenes(slug):
    _load(slug)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is None:
            return job_status(slug)
        live["cancel"] = True
        pid = str(live.get("prompt_id") or "")
        snap = _snapshot_job(live)
    if pid:
        try:
            _local("POST", "/queue", {"delete": [pid]}, timeout=15)
        except Exception as e:
            print(TAG, "cancel /queue:", e)
        try:
            _local("POST", "/interrupt", {"prompt_id": pid}, timeout=15)
        except Exception as e:
            print(TAG, "cancel /interrupt:", e)
    pack = state_pack(slug)
    pack["job"] = snap
    return pack


# ---------------------------------------------------------------------------
#  Настройки и сброс / settings and reset
# ---------------------------------------------------------------------------


def update_settings(slug, patch=None):
    if not isinstance(patch, dict):
        patch = {}
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("scene.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        st = _settings(pp)
        previous = st.copy()
        if "h3_mode" in patch:
            if str(patch["h3_mode"]) not in H3_MODES:
                raise ApiError("bad_request", 400)
            st["h3_mode"] = patch["h3_mode"]
        if "engine" in patch:
            eng = str(patch.get("engine") or "").strip().lower()
            if eng not in ENGINES:
                raise ApiError("bad_request", 400)
            st["engine"] = eng
        for key in ("hd", "lock_background", "clarity", "titles_enabled", "audio_guide", "clarity_interpolate"):
            if key in patch:
                st[key] = bool(patch.get(key))
        if "seed" in patch:
            try:
                v = int(patch.get("seed") or 0)
            except (TypeError, ValueError):
                raise ApiError("bad_request", 400)
            st["seed"] = max(0, min(P.MAX_SEED, v))
        if "titles_mode" in patch:
            m = str(patch.get("titles_mode") or "intro").strip().lower()
            if m not in ("intro", "lower_third", "end"):
                raise ApiError("bad_request", 400)
            st["titles_mode"] = m
        if "titles_seconds" in patch:
            try:
                v = float(patch.get("titles_seconds") or 4.0)
            except (TypeError, ValueError):
                raise ApiError("bad_request", 400)
            st["titles_seconds"] = max(1.0, min(15.0, v))
        if "titles_text" in patch:
            st["titles_text"] = str(patch.get("titles_text") or "").strip()[:120]
        if "titles_artist" in patch:
            st["titles_artist"] = str(patch.get("titles_artist") or "").strip()[:120]
        for _lk in ("motion_lora", "style_lora", "extra_lora"):
            if _lk in patch:
                ml = str(patch.get(_lk) or "").strip()[:200]
                st[_lk] = "" if ml == H3_NO_LORA else ml
            if _lk + "_strength" in patch:
                try:
                    st[_lk + "_strength"] = max(0.0, min(2.0, float(patch.get(_lk + "_strength") or 0.0)))
                except (TypeError, ValueError):
                    raise ApiError("bad_request", 400)
        if "lora_trigger" in patch:
            st["lora_trigger"] = str(patch.get("lora_trigger") or "").strip()[:200]
        for _ck, _cdef, _clo, _chi in (
            ("clarity_brightness", 0.01, -0.5, 0.5),
            ("clarity_contrast", 1.05, 0.3, 2.5),
            ("clarity_saturation", 1.06, 0.0, 2.5),
            ("clarity_sharpness", 0.45, 0.0, 2.5),
            ("clarity_gamma", 1.0, 0.3, 2.5),
        ):
            if _ck in patch:
                _cv = patch.get(_ck)
                try:
                    _cv = float(_cdef if _cv in (None, "") else _cv)
                except (TypeError, ValueError):
                    raise ApiError("bad_request", 400)
                st[_ck] = max(_clo, min(_chi, _cv))
        if "clarity_frames" in patch:
            st["clarity_frames"] = _clean_clarity_frames(patch.get("clarity_frames"))
        rb = pp["render"]
        if any(st[k] != previous[k] for k in st if k.startswith(("clarity", "titles_"))):
            rb["assembly_changed"] = time.time()
            rb["status"] = "draft"
        rb["settings"] = st
        rb["updated"] = time.time()
        pp = P.save_project(pp)
    return state_pack(slug, pp)


def reset_scenes(slug):
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("scene.busy", 409)
        pp = _load(slug)
        rdir = _render_dir(slug)
        for sub in ("scenes", "raw"):
            d = os.path.join(rdir, sub)
            if os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
        for p in (_job_path(slug), _scenes_json_path(slug), _scenes_json_path(slug)[:-5] + ".bak.json"):
            if os.path.isfile(p):
                try:
                    os.remove(p)
                except OSError:
                    pass
        old_st = _settings(pp)
        pp["render"] = P.default_render_state()
        pp["render"]["settings"] = old_st
        pp = P.save_project(pp)
    return state_pack(slug, pp)


# ---------------------------------------------------------------------------
#  Синхронный рендер для ноды / node sync
# ---------------------------------------------------------------------------


def _wait_job(slug, timeout=7200.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        with _STATE_LOCK:
            if _JOBS.get(slug) is None:
                break
        time.sleep(0.25)
    return job_status(slug)


def run_sync(slug, scene_ids=None, force=False):
    """Синхронно отрендерить недостающие сцены (для ноды «Сцена»)."""
    pp = _load(slug)
    P.require_song_approved(pp)
    P.require_storyboard_approved(pp)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
    if live is not None:
        st = _wait_job(slug)
    else:
        if _other_busy():
            raise GateError("scene.other_busy")
        board = SB._load_board(slug)
        ops, miss_f, miss_v = _plan_ops(slug, pp, board, scene_ids, force)
        if miss_f:
            raise GateError("scene.missing_frame", bi("scene.missing_frame") + ": " + ", ".join(miss_f))
        if miss_v:
            raise GateError("scene.no_vocals", bi("scene.no_vocals") + ": " + ", ".join(miss_v))
        if not ops:
            st = state_pack(slug, pp, board)
        else:
            try:
                pack = start_scenes(slug, scene_ids=scene_ids, force=force)
            except ApiError as e:
                key = e.key if e.key in MESSAGES else "scene.render_failed"
                raise GateError(key, e.text)
            if pack.get("unchanged"):
                st = pack
            else:
                st = _wait_job(slug)
    job = st.get("job") or {}
    if job.get("state") == "error":
        key = job.get("error_key") or "scene.render_failed"
        if key not in MESSAGES:
            key = "scene.render_failed"
        detail = job.get("error") or ""
        raise GateError(key, bi(key) + ((" — " + detail) if detail else ""))
    return st
