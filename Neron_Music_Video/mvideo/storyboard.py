# -*- coding: utf-8 -*-
"""Раскадровка Neron Music Video (веха M3) / storyboard (milestone M3).

RU: Логика этапа «🎬 Раскадровка», без привязки к HTTP (роуты — в routes.py):
      1) plan   — тайминги сцен строятся детерминированно из разбора песни
                  (строки слов с таймингами, паузы, биты/сильные доли; если
                  разбора нет — равномерная сетка по битам или длительности),
                  а локальный LLM придумывает для каждой сцены тип
                  (lipsync / sing / scene), план, камеру, промпт ключевого
                  кадра и описание движения. LLM не видит фото героя; без LLM
                  или при сбое работает шаблонный план (source="template").
      2) frames — ключевые кадры через Neron Image (Krea 2) в ComfyUI (/prompt):
                  основной формат рисуется по фото героя (режим правки с
                  Identity LoRA — «тот же человек») или текстом, если героя в
                  кадре нет; остальные включённые форматы по умолчанию
                  перекадрируются из основного (adapt="reframe") или
                  перерисовываются (adapt="regen"). Фоновая задача с прогрессом,
                  отменой и докачкой недостающих кадров.
      3) правка сцен (поля/тайминг/разделение/удаление/JSON), форматы,
                  утверждение (гейт для «Сцены» и «Сборки»), сброс.

    Файлы: storyboard/storyboard.json (сцены, промпты, кадры), storyboard/job.json
    (снимок задачи), storyboard/frames/<fmt>/<scene_id>.png. Паспорт:
    storyboard{status, stale, revision, scenes_count, duration, frames, ...}.
    Сцена: {id, index, start, end, duration, type, lip_sync, title, section,
    text, hero_in_frame, shot, lens_mm, camera, camera_move, focus, prompt,
    motion_prompt, frame_seed, frames{fmt: rel}, frame_status{fmt}, frame_error}.
    Правка раскадровки (или what_clip / смена форматов / песни) сбрасывает
    утверждение в draft.

EN: Storyboard stage logic, HTTP-agnostic. Deterministic scene timings from the
    song analysis; local LLM fills scene types, camera, key-frame prompts and
    motion (template fallback without LLM). Key frames are drawn by Neron Image
    (Krea 2) through ComfyUI /prompt — hero scenes via Identity edit from the
    hero photo, other formats reframed or regenerated. Edit/approve/reset;
    results in storyboard/storyboard.json and storyboard/frames/.
"""

import copy
import hashlib
from pathlib import Path
import json
import math
import os
import random
import re
import shutil
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid

import numpy as np
from PIL import Image, ImageOps

from . import APP
from . import analysis as A
from . import anchors as AN
from . import director as DR
from . import formats as F
from . import llm
from . import motion as motion_planner
from . import media as M
from . import passport as P
from .i18n import MESSAGES, ApiError, bi

GateError = P.GateError

STORYBOARD_VERSION = 1

# тайминги сцен / scene timing
TARGET_SCENE = 8.0          # желаемая длина сцены, с
MIN_SCENE = 1.5             # сцены короче — сливаются с соседней
MAX_VOCAL_SCENE = 9.0       # максимум на одну поющую сцену
MAX_LINES_PER_SCENE = 2     # строк текста в одной поющей сцене
PAUSE_SPLIT = 1.2           # пауза между строками, после которой — новая сцена
GAP_SCENE_MIN = 2.2         # пауза без вокала длиннее — отдельная инструментальная сцена
MAX_SCENES = 36             # больше сцен — сливаем соседние

SCENE_TYPES = ("lipsync", "sing", "scene")
SHOTS = ("close_up", "medium", "wide")
LENS_MM = {"close_up": 85, "medium": 50, "wide": 35}
FRAME_QUALITIES = ("1K", "1.5K", "2K")
MAX_SEED = 0x7fffffff

# словарь камер (согласован с AutoPrompter: по умолчанию static / LOCKED_MASTER)
CAMERA_MOVES = {
    "static": {
        "ru": "Статичная камера (по умолчанию)",
        "en": "Static camera (default)",
        "prompt": "locked-off static camera, fixed composition",
    },
    "slow_push_in": {
        "ru": "Медленный наезд",
        "en": "Slow push-in",
        "prompt": "slow smooth dolly push-in toward the subject",
    },
    "slow_pull_out": {
        "ru": "Медленный отъезд",
        "en": "Slow pull-out",
        "prompt": "slow smooth dolly pull-back revealing the scene",
    },
    "pan_left": {
        "ru": "Панорама влево",
        "en": "Pan left",
        "prompt": "slow smooth pan to the left",
    },
    "pan_right": {
        "ru": "Панорама вправо",
        "en": "Pan right",
        "prompt": "slow smooth pan to the right",
    },
    "tilt_up": {
        "ru": "Наклон вверх",
        "en": "Tilt up",
        "prompt": "slow smooth tilt upward",
    },
    "tilt_down": {
        "ru": "Наклон вниз",
        "en": "Tilt down",
        "prompt": "slow smooth tilt downward",
    },
    "orbit_left": {
        "ru": "Облёт слева",
        "en": "Orbit left",
        "prompt": "slow smooth arc around the subject to the left",
    },
    "orbit_right": {
        "ru": "Облёт справа",
        "en": "Orbit right",
        "prompt": "slow smooth arc around the subject to the right",
    },
    "crane_up": {
        "ru": "Кран вверх",
        "en": "Crane up",
        "prompt": "slow crane move rising upward",
    },
    "handheld_follow": {
        "ru": "Ручная камера вслед",
        "en": "Handheld follow",
        "prompt": "subtle handheld camera following the subject",
    },
    "steadicam_follow": {
        "ru": "Стедикам вслед",
        "en": "Steadicam follow",
        "prompt": "smooth steadicam tracking with the subject",
    },
}
CAMERA_ORDER = tuple(CAMERA_MOVES.keys())

# --- Neron Image (Krea 2) через /prompt: точные значения списков ноды NeronImage ---
NI_AUTO_MODEL = "🤖 авто — из пакета / auto — from pack"
NI_MODE_ASIS = "✍ как есть — без автопромтера / as is"
NI_ASPECTS = {
    "16:9": "🖥 16:9 широкий / wide",
    "9:16": "📱 9:16 вертикаль / vertical",
    "1:1": "⬜ 1:1 квадрат / square",
    "4:5": "🖼 4:5 портрет / portrait",
}
NI_QUALITY = {
    "1K": "⚡ 1K — черновик, быстро / draft, fast",
    "1.5K": "🎯 1.5K — хорошо / good",
    "2K": "💎 2K — максимум / maximum",
}
NI_NO_LORA = "— без стиля / no style —"
NI_EDIT_IDENTITY = "🧍 Тот же человек — Identity Edit V2 / identity edit"
NI_FIT_PRESET0 = "⬜ 1:1 квадрат / square"
NI_FIT_PROMPT = ("empty studio background, soft draped fabric backdrop continuing seamlessly "
                 "to the edges, plain background, no people, no figures, soft lighting")
NI_UNET_FILES = ["krea2_turbo_bf16.safetensors", "krea2_turbo_fp8_scaled.safetensors",
                 "krea2_turbo_mxfp8.safetensors", "krea2_turbo_int8_convrot.safetensors",
                 "krea2_turbo_fp8.safetensors", "krea2_turbo_nvfp4.safetensors"]
NI_CLIP_FILES = ["qwen3vl_4b_fp8_scaled.safetensors", "qwen3vl_4b.safetensors"]
NI_VAE_FILES = ["qwen_image_vae.safetensors"]
NI_EDIT_LORA_FILES = {
    "identity": ["krea2_identity_edit_v2.safetensors", "krea2_identity_edit_v2_r128.safetensors",
                 "krea2_identity_edit_v2_r64.safetensors"],
    "general": ["krea2_general_edit_v2.safetensors", "krea2_general_edit_v2_r128.safetensors",
                "krea2_general_edit_v2_r64.safetensors"],
}

FMT_IDS = {"16:9": "16x9", "9:16": "9x16", "1:1": "1x1", "4:5": "4x5"}

POLL_SECONDS = 0.5
IMAGE_TIMEOUT = 1200.0
PLAN_TIMEOUT = 1800.0

_STATE_LOCK = threading.RLock()
_JOBS = {}                  # slug -> живая задача раскадровки (plan | frames)

TAG = "[Neron MV]"


class _JobCancelled(Exception):
    pass


class _FramesError(Exception):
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


def _describe_prompt_reject(resp):
    if not isinstance(resp, dict):
        return ""
    parts = []
    err = resp.get("error")
    if isinstance(err, dict):
        msg = str(err.get("message") or err.get("type") or "").strip()
        det = str(err.get("details") or "").strip()
        if msg:
            parts.append(msg + ((" — " + det) if det else ""))
    elif err:
        parts.append(str(err))
    ne = resp.get("node_errors")
    if isinstance(ne, dict):
        for ctype, inf in list(ne.items())[:2]:
            if not isinstance(inf, dict):
                continue
            errs = inf.get("errors") or []
            if errs and isinstance(errs[0], dict):
                e0 = errs[0]
                parts.append("%s: %s%s" % (
                    inf.get("class_type") or ctype, e0.get("message") or "",
                    (" — " + str(e0.get("details"))) if e0.get("details") else ""))
    return "; ".join(p for p in parts if p)[:600]


def _describe_history_error(entry):
    status = (entry or {}).get("status") or {}
    for m in status.get("messages") or []:
        if isinstance(m, (list, tuple)) and len(m) >= 2 and m[0] == "execution_error":
            d = m[1] or {}
            nt = str(d.get("node_type") or "").strip()
            em = str(d.get("exception_message") or "").strip().splitlines()
            em = em[-1] if em else str(d.get("exception_type") or "")
            return (nt + ": " if nt else "") + em[:400]
        if isinstance(m, (list, tuple)) and len(m) >= 2 and m[0] == "execution_interrupted":
            return "interrupted"
    return str(status.get("status_str") or "")[:200]


def _image_from_outputs(entry):
    outs = (entry or {}).get("outputs") or {}
    for key in ["3"] + [k for k in outs.keys() if k != "3"]:
        v = outs.get(key)
        if isinstance(v, dict) and isinstance(v.get("images"), list) and v["images"]:
            im = v["images"][0]
            if isinstance(im, dict) and im.get("filename"):
                return im
    return None


def _free_comfy():
    try:
        _local("POST", "/free", {"unload_models": True, "free_memory": True}, timeout=20)
    except Exception as e:
        print(TAG, "/free:", e)


# ---------------------------------------------------------------------------
#  Готовность движков / engines readiness
# ---------------------------------------------------------------------------


def _image_ready():
    """Готовность Neron Image (нода + модели Krea 2 + LoRA правки)."""
    res = {"node": False, "unet": "", "clip": "", "vae": "", "loras": [], "ok": False, "missing": []}
    try:
        import nodes as comfy_nodes
        res["node"] = "NeronImage" in getattr(comfy_nodes, "NODE_CLASS_MAPPINGS", {})
    except Exception:
        pass
    try:
        import folder_paths
    except Exception:
        folder_paths = None

    def first(kinds, names):
        if folder_paths is None:
            return ""
        for kind in kinds:
            try:
                files = list(folder_paths.get_filename_list(kind) or [])
            except Exception:
                files = []
            low = {os.path.basename(str(f)).lower(): str(f) for f in files}
            for n in names:
                if n.lower() in low:
                    return low[n.lower()]
        return ""

    res["unet"] = first(("diffusion_models", "unet"), NI_UNET_FILES)
    res["clip"] = first(("text_encoders", "clip"), NI_CLIP_FILES)
    res["vae"] = first(("vae",), NI_VAE_FILES)
    loras = []
    if folder_paths is not None:
        try:
            loras = [os.path.basename(str(f)).lower() for f in folder_paths.get_filename_list("loras") or []]
        except Exception:
            loras = []
    have = []
    for role, names in NI_EDIT_LORA_FILES.items():
        if any(n.lower() in loras for n in names):
            have.append(role)
    res["loras"] = have
    missing = []
    if not res["node"]:
        missing.append("NeronImage")
    if not res["unet"]:
        missing.append("Krea 2 model")
    if not res["clip"]:
        missing.append("Qwen3-VL 4B text encoder")
    if not res["vae"]:
        missing.append("Qwen Image VAE")
    res["missing"] = missing
    res["ok"] = bool(res["node"] and res["unet"] and res["clip"] and res["vae"])
    return res


def info():
    """Готовность M3: LLM (не обязателен), Neron Image (для кадров), словарь камер, форматы."""
    img = _image_ready()
    li = llm.llm_info()
    return {
        "llm": li,
        "image": img,
        "can_plan": True,                     # без LLM — шаблонный план
        "can_frames": bool(img.get("ok")),
        "camera": [{"id": k, "ru": CAMERA_MOVES[k]["ru"], "en": CAMERA_MOVES[k]["en"],
                    "prompt": CAMERA_MOVES[k]["prompt"]} for k in CAMERA_ORDER],
        "camera_default": "static",
        "scene_types": list(SCENE_TYPES),
        "shots": list(SHOTS),
        "formats": F.formats_public(),
        "frame_qualities": list(FRAME_QUALITIES),
        "limits": {"max_scenes": MAX_SCENES, "min_scene": MIN_SCENE, "max_scene": MAX_VOCAL_SCENE,
                   "target_scene": TARGET_SCENE},
        "storyboard_version": STORYBOARD_VERSION,
    }


# ---------------------------------------------------------------------------
#  Загрузка / сохранение раскадровки / board helpers
# ---------------------------------------------------------------------------


def _load(slug):
    slug = str(slug or "").strip().lower()
    if not slug:
        raise ApiError("bad_request", 400)
    pp = P.load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + slug)
    return pp


def _storyboard_dir(slug):
    d = os.path.join(P.project_dir(slug), "storyboard")
    os.makedirs(d, exist_ok=True)
    return d


def _frames_dir(slug):
    d = os.path.join(_storyboard_dir(slug), "frames")
    os.makedirs(d, exist_ok=True)
    return d


def _job_path(slug):
    return os.path.join(_storyboard_dir(slug), "job.json")


def _load_board(slug):
    board = P.load_storyboard_file(slug)
    if not isinstance(board, dict):
        board = {}
    if not isinstance(board.get("scenes"), list):
        board["scenes"] = []
    if not isinstance(board.get("formats"), dict):
        board["formats"] = {}
    for k, v in (("duration", 0.0), ("revision", 0), ("style", ""), ("seed", 0),
                 ("frame_quality", "1K"), ("source", ""), ("note", "")):
        if k not in board:
            board[k] = v
    if board.get("frame_quality") not in FRAME_QUALITIES:
        board["frame_quality"] = "1K"
    try:
        board["seed"] = int(board.get("seed") or 0)
    except (TypeError, ValueError):
        board["seed"] = 0
    try:
        board["duration"] = float(board.get("duration") or 0.0)
    except (TypeError, ValueError):
        board["duration"] = 0.0
    return board


def _empty_board(slug):
    return {"app": APP, "kind": "storyboard", "slug": slug, "version": STORYBOARD_VERSION,
            "revision": 0, "updated": time.time(), "duration": 0.0, "fps": 24, "style": "",
            "seed": 0, "frame_quality": "1K", "source": "", "note": "", "song": {},
            "formats": {}, "scenes": []}


def _formats_cfg(pp):
    settings = pp.get("settings") or {}
    fmts = settings.get("formats") or {}
    out = {}
    for k in F.FORMAT_ORDER:
        cfg = fmts.get(k) or {}
        out[k] = {"enabled": bool(cfg.get("enabled", k in F.DEFAULT_ENABLED)),
                  "adapt": cfg.get("adapt") if cfg.get("adapt") in F.ADAPT_MODES else "reframe",
                  "base": list(F.FORMATS[k]["base"]), "final": list(F.FORMATS[k]["final"])}
    return out


def _enabled_formats(pp):
    settings = pp.get("settings") or {}
    fmts = settings.get("formats") or {}
    # Только реально включённые форматы; основной — первый включённый.
    # Старый primary (16:9) не добавляется принудительно, если его выключили.
    out = [k for k in F.FORMAT_ORDER if (fmts.get(k) or {}).get("enabled")]
    if not out:
        out = [settings.get("primary_format") if settings.get("primary_format") in F.FORMATS else F.PRIMARY_FORMAT]
    return out


def _base_size(fmt):
    return tuple(int(x) for x in F.FORMATS.get(fmt, F.FORMATS[F.PRIMARY_FORMAT])["base"])


def _frame_rel(fmt, scene_id):
    return "storyboard/frames/%s/%s.png" % (FMT_IDS.get(fmt, str(fmt).replace(":", "x")), scene_id)


def _clear_frames_dir(slug):
    d = os.path.join(P.project_dir(slug), "storyboard", "frames")
    try:
        if os.path.isdir(d):
            shutil.rmtree(d, ignore_errors=True)
    except OSError:
        pass
    os.makedirs(d, exist_ok=True)


def _representative_frames(slug, scenes, enabled):
    out = {}
    for fmt in enabled:
        for s in scenes or []:
            rel = (s.get("frames") or {}).get(fmt) or ""
            if rel and P.existing_in_project(slug, rel):
                out[fmt] = rel
                break
    return out


def _enabled_frames_map(slug, scenes, enabled):
    """Сколько кадров готово и каких кадров основного формата не хватает."""
    missing = []
    for s in scenes or []:
        rel = (s.get("frames") or {}).get(enabled[0]) or ""
        if not (rel and P.existing_in_project(slug, rel)):
            missing.append(s.get("id") or "")
    return missing


def _persist_board(slug, board):
    board["app"] = APP
    board["kind"] = "storyboard"
    board["slug"] = slug
    board["updated"] = time.time()
    P.save_storyboard_file(slug, board)
    return board


def _commit(slug, board, invalidate=False, reason="", set_fp=False, bump_rev=True):
    """Записать раскадровку и синхронизировать паспорт. Возвращает (pp, board)."""
    with _STATE_LOCK:
        pp = _load(slug)
        if bump_rev:
            board["revision"] = int(board.get("revision") or 0) + 1
        board["formats"] = _formats_cfg(pp)
        _persist_board(slug, board)
        sb = pp["storyboard"]
        sb["revision"] = int(board.get("revision") or 0)
        sb["scenes_count"] = len(board.get("scenes") or [])
        sb["duration"] = float(board.get("duration") or 0.0)
        sb["source"] = str(board.get("source") or "")
        sb["style"] = str(board.get("style") or "")
        sb["updated"] = time.time()
        if set_fp:
            sb["fingerprint"] = P.song_fingerprint(pp)
            sb["stale"] = False
            sb["stale_reason"] = ""
        if invalidate:
            P.invalidate_storyboard(pp, reason=reason)
        sb["frames"] = _representative_frames(slug, board.get("scenes") or [], _enabled_formats(pp))
        pp = P.save_project(pp)
    return pp, board


# ---------------------------------------------------------------------------
#  Тайминги песни и слоты сцен / song timing and scene slots
# ---------------------------------------------------------------------------


def _timing(pp):
    """Данные для таймингов: длительность, строки с таймингами, биты (если разбор свежий)."""
    slug = pp.get("slug") or ""
    an = pp.get("analysis") or {}
    song = pp.get("song") or {}
    fresh = bool(an.get("status") == "done" and not P.analysis_stale(pp))
    dur = float(an.get("duration") or 0.0) if fresh else 0.0
    if dur <= 0.2:
        dur = float(song.get("duration") or 0.0)
    if dur <= 0.2:
        audio = P.existing_in_project(slug, song.get("audio_file") or "")
        if audio:
            dur = M.audio_duration(audio)
    if dur <= 0.2:
        dur = 30.0
    try:
        _clip = int((pp.get("settings") or {}).get("clip_seconds") or 0)
    except (TypeError, ValueError):
        _clip = 0
    if _clip > 0:
        dur = min(dur, float(_clip))
    out = {"fresh": False, "duration": round(dur, 3), "lines": [], "words": [], "beats": [],
           "downbeats": [], "bpm": 0.0, "meter": 0, "key": "", "words_source": str(an.get("words_source") or "")}
    if song.get("engine") == "silent":
        return out
    if fresh:
        an_dir = os.path.join(P.project_dir(slug), "analysis")
        wpath = os.path.join(an_dir, "words.json")
        bpath = os.path.join(an_dir, "beats.json")
        if os.path.isfile(wpath):
            wd = P.read_json(wpath, {}) or {}
            words = [w for w in (wd.get("words") or []) if isinstance(w, dict)]
            lines = []
            for ln in (wd.get("lines") or []):
                if not isinstance(ln, dict):
                    continue
                t = str(ln.get("text") or "").strip()
                try:
                    a, b = float(ln.get("start") or 0.0), float(ln.get("end") or 0.0)
                except (TypeError, ValueError):
                    continue
                if t and b > a:
                    lines.append({"text": t, "start": round(a, 3), "end": round(b, 3)})
            lines.sort(key=lambda x: x["start"])
            lines = [dict(x, end=min(float(x["end"]), dur)) for x in lines if float(x["start"]) < dur]
            words = [w for w in words if float(w.get("start") or 0.0) < dur]
            out["lines"] = lines
            out["words"] = words
            if wd.get("source"):
                out["words_source"] = str(wd.get("source") or "")
        if os.path.isfile(bpath):
            bd = P.read_json(bpath, {}) or {}
            out["beats"] = sorted(float(x) for x in (bd.get("beats") or []) if isinstance(x, (int, float)))
            out["downbeats"] = sorted(float(x) for x in (bd.get("downbeats") or []) if isinstance(x, (int, float)))
        out["bpm"] = float(an.get("bpm") or 0.0)
        out["meter"] = int(an.get("meter") or 0)
        out["key"] = str(an.get("key") or "")
        env = os.path.join(an_dir, "envelope.npz")
        if os.path.isfile(env) and not song.get("instrumental") and an.get("envelope_file"):
            try:
                with np.load(env, allow_pickle=False) as data:
                    fps = float(data["fps"].item())
                    level = data["vocal_rms"]
                    if 0 < fps <= 1000 and level.ndim == 1 and len(level) >= int(dur * fps):
                        out["pauses"] = _quiet_ranges(level, fps, dur)
            except (OSError, ValueError, KeyError, EOFError):
                pass
        if "pauses" in out and out["words_source"] == "mms_fa" and A.weak_alignment(out["words"]):
            # Do not use invented word timestamps from an older forced alignment.
            out["lines"] = []
        out["fresh"] = bool(out["lines"] or out["beats"] or out["downbeats"] or "pauses" in out)
    return out


def _inst(start, end):
    return {"kind": "instrumental", "start": float(start), "end": float(end), "lines": [], "text": ""}


def _vocal(start, end, lines):
    return {"kind": "vocal", "start": float(start), "end": float(end),
            "lines": [dict(x) for x in lines], "text": "\n".join(str(x.get("text") or "") for x in lines)}


def _beat_slots(dur, timing):
    """Сцены без вокала: по сильным долям / битам, иначе равномерно."""
    beats = [b for b in (timing.get("beats") or []) if 0.05 < b < dur - 0.05]
    downs = [b for b in (timing.get("downbeats") or []) if 0.05 < b < dur - 0.05]
    bounds = []
    ds = sorted(set(downs))
    if len(ds) >= 2:
        gaps = [b - a for a, b in zip(ds, ds[1:]) if b - a > 0.4]
        med = sorted(gaps)[len(gaps) // 2] if gaps else 0.0
        if 2.0 <= med <= 16.0:
            k = max(1, int(round(TARGET_SCENE / med)))
            bounds = [0.0] + [d for i, d in enumerate(ds) if i % k == 0 and 0.5 < d < dur - 0.5] + [dur]
    if len(bounds) <= 1 and len(beats) >= 4:
        bs = [0.0] + beats + [dur]
        bounds = [0.0]
        cur = 0.0
        guard = 0
        while cur + TARGET_SCENE * 0.6 < dur and guard < 200:
            guard += 1
            want = cur + TARGET_SCENE
            cands = [b for b in bs if b > cur + min(3.0, TARGET_SCENE * 0.5) and b <= min(dur - 0.5, cur + TARGET_SCENE * 1.5)]
            if not cands:
                break
            pick = min(cands, key=lambda b: abs(b - want))
            bounds.append(pick)
            cur = pick
        bounds.append(dur)
    if len(bounds) <= 2:
        n = max(1, int(round(dur / TARGET_SCENE)))
        bounds = [round(dur * k / n, 3) for k in range(n + 1)]
    slots = []
    for a, b in zip(bounds, bounds[1:]):
        if b - a >= 0.25:
            slots.append(_inst(a, b))
    return slots or [_inst(0.0, dur)]


def _vocal_slots(dur, lines):
    """Поющие сцены из строк с таймингами + инструментальные паузы между ними."""
    groups = []
    cur = None
    for ln in lines:
        st = max(0.0, min(dur, float(ln.get("start") or 0.0)))
        en = max(st, min(dur, float(ln.get("end") or 0.0)))
        if en - st < 0.05:
            continue
        if cur is not None:
            if (len(cur["lines"]) >= MAX_LINES_PER_SCENE or (en - cur["start"]) > MAX_VOCAL_SCENE
                    or (st - cur["end"]) > PAUSE_SPLIT):
                groups.append(cur)
                cur = None
        if cur is None:
            cur = {"start": st, "end": en, "lines": [dict(ln)]}
        else:
            cur["lines"].append(dict(ln))
            cur["end"] = max(cur["end"], en)
    if cur is not None:
        groups.append(cur)
    if not groups:
        return []
    raw = []
    prev_end = 0.0
    for gi, g in enumerate(groups):
        gs, ge = g["start"], g["end"]
        gap = gs - prev_end
        if gi == 0:
            if gap >= GAP_SCENE_MIN:
                raw.append(_inst(0.0, gs))
                start = gs
            else:
                start = 0.0
        else:
            if gap >= GAP_SCENE_MIN:
                raw.append(_inst(prev_end, gs))
                start = gs
            else:
                mid = (prev_end + gs) / 2.0
                raw[-1]["end"] = round(mid, 3)
                start = mid
        raw.append(_vocal(start, ge, g["lines"]))
        prev_end = ge
    tail = dur - prev_end
    if tail >= GAP_SCENE_MIN:
        raw.append(_inst(prev_end, dur))
    else:
        raw[-1]["end"] = round(dur, 3)
    return [s for s in raw if s["end"] - s["start"] > 0.05]


def _assign_lines_to_slots(slots, lines_src):
    """Без таймингов: распределить строки текста по средним слотам пропорционально длине."""
    flat = [{"text": str(ln.get("text") or "").strip()} for ln in lines_src if str(ln.get("text") or "").strip()]
    if not flat or not slots:
        return slots
    n = len(slots)
    if n <= 2:
        lo, hi = 0, n
    else:
        lo = 1 if n >= 4 else 0
        hi = n - 1 if n >= 3 else n
    vslots = list(range(lo, hi)) or list(range(n))
    total_chars = max(1, sum(len(l["text"]) for l in flat))
    weight_total = max(1e-6, sum(slots[i]["end"] - slots[i]["start"] for i in vslots))
    remaining = list(flat)
    for i in vslots:
        if not remaining:
            break
        share = total_chars * (slots[i]["end"] - slots[i]["start"]) / weight_total
        take, got = [], 0
        while remaining and (not take or got < share):
            ln = remaining.pop(0)
            take.append(ln)
            got += len(ln["text"])
            if got >= share * 1.15:
                break
        if take:
            slots[i]["kind"] = "vocal"
            slots[i]["lines"] = [{"text": l["text"], "start": slots[i]["start"], "end": slots[i]["end"]} for l in take]
            slots[i]["text"] = "\n".join(l["text"] for l in take)
    return slots


def _merge_pair(a, b):
    kind = "vocal" if (a.get("kind") == "vocal" or b.get("kind") == "vocal") else "instrumental"
    lines = list(a.get("lines") or []) + list(b.get("lines") or [])
    text = "\n".join(x for x in (str(a.get("text") or "").strip(), str(b.get("text") or "").strip()) if x)
    return {"kind": kind, "start": a["start"], "end": b["end"], "lines": lines, "text": text}


def _merge_short(slots, min_dur=MIN_SCENE):
    """Слить слишком короткие слоты с соседями, НЕ накапливая всё в одну гигантскую сцену:
    каждый раз берём самый короткий слот (<min_dur) и сливаем с лучшим соседом
    (предпочитаем тот же тип; при равенстве — с меньшим итогом)."""
    out = [dict(s) for s in slots]
    guard = 0
    while len(out) > 1 and guard < 500:
        guard += 1
        idx, best_d = None, None
        for i, s in enumerate(out):
            d = float(s["end"]) - float(s["start"])
            if d < min_dur and (best_d is None or d < best_d):
                idx, best_d = i, d
        if idx is None:
            break
        cands = []
        if idx + 1 < len(out):
            cands.append(idx)
        if idx - 1 >= 0:
            cands.append(idx - 1)
        def _score(c):
            a, b = out[c], out[c + 1]
            same = 0 if a.get("kind") == b.get("kind") else 1
            dur = (float(b["end"]) - float(a["start"]))
            return (same, dur)
        c = min(cands, key=_score)
        out[c:c + 2] = [_merge_pair(out[c], out[c + 1])]
    return out


def _cap_slots(slots, max_scenes=MAX_SCENES):
    out = [dict(s) for s in slots]
    while len(out) > max_scenes and len(out) > 1:
        best, best_key = 0, None
        for i in range(len(out) - 1):
            dur = out[i + 1]["end"] - out[i]["start"]
            key = (0 if out[i]["kind"] == out[i + 1]["kind"] else 1, dur)
            if best_key is None or key < best_key:
                best_key, best = key, i
        out[best:best + 2] = [_merge_pair(out[best], out[best + 1])]
    return out


def _quiet_ranges(level, fps, duration):
    """Sustained lows in the isolated vocal stem. Leave margins for consonants."""
    level = np.asarray(level[:round(duration * fps)], dtype=np.float32)
    if not level.size or not np.isfinite(level).all():
        raise ValueError("invalid vocal envelope")
    quiet = level < max(1e-6, float(np.percentile(level, 99.5)) * 0.045)
    edges = np.flatnonzero(np.diff(np.r_[False, quiet, False])).reshape(-1, 2)
    return [(round(a / fps + .08, 3) if a else 0.,
             round(b / fps - .08, 3) if b < len(level) else duration)
            for a, b in edges if b - a >= .5 * fps or b - a == len(level)]


def vocal_pauses(samples, sr, duration):
    """Local times for H3, including old storyboards and manually split scenes."""
    hop = max(1, round(sr / 50))
    n = min(len(samples), round(duration * sr)) // hop
    if not n:
        return []
    x = samples[:n * hop].reshape(n, -1)
    return _quiet_ranges(np.sqrt(np.mean(x * x, axis=1)), sr / hop, duration)


def _stem_slots(dur, timing):
    """Anchor cuts to the recording. Lyrics annotate shots without moving the cuts."""
    pauses = timing["pauses"]
    lines = timing.get("lines") or []
    rests = [(a, b) for a, b in pauses if b-a >= GAP_SCENE_MIN or (a == 0 and b == dur)]
    gaps = [(a+b)/2 for a, b in pauses]
    endings = [x["end"] for x in lines]
    slots = []
    start = 0.
    for end, resume in rests + [(dur, dur)]:
        while end - start > MAX_VOCAL_SCENE:
            target = start + (end-start) / math.ceil((end-start)/MAX_VOCAL_SCENE)
            lo, hi = start + MIN_SCENE, min(start + MAX_VOCAL_SCENE, end - MIN_SCENE)
            cut = target
            for marks in (gaps, endings):
                candidates = [x for x in marks if lo <= x <= hi and abs(x-target) < 1.6]
                if candidates:
                    cut = min(candidates, key=lambda x: abs(x-target))
                    break
            slots.append(_vocal(start, cut, []))
            start = cut
        if end > start:
            slots.append(_vocal(start, end, []))
        if resume > end:
            slots.append(_inst(end, resume))
        start = resume
    vocals = [s for s in slots if s["kind"] == "vocal"]
    for line in lines:
        def overlap(s):
            return min(s["end"], line["end"]) - max(s["start"], line["start"])
        slot = max(vocals, key=overlap, default=None)
        if slot and overlap(slot) > 0:
            slot["lines"].append(dict(line))
    for s in vocals:
        s["text"] = "\n".join(x["text"] for x in s["lines"])
    return slots


def _build_slots(pp, timing):
    dur = float(timing["duration"])
    song = pp.get("song") or {}
    instrumental = bool(song.get("instrumental"))
    lyrics_text = str(song.get("lyrics") or "")
    lines_src = [] if instrumental else A._lyric_lines(lyrics_text)
    slots = []
    if timing.get("fresh") and "pauses" in timing and not instrumental:
        slots = _stem_slots(dur, timing)
    elif timing.get("fresh") and timing.get("lines") and not instrumental:
        slots = _vocal_slots(dur, timing["lines"])
    if not slots:
        slots = _beat_slots(dur, timing)
    if not (timing.get("fresh") and (timing.get("lines") or "pauses" in timing)) and lines_src and not instrumental:
        slots = _assign_lines_to_slots(slots, lines_src)
    if "pauses" not in timing:
        slots = _merge_short(slots, MIN_SCENE)
    slots = _cap_slots(slots, MAX_SCENES)
    for i, s in enumerate(slots):
        s["index"] = i
        s["start"] = round(max(0.0, float(s["start"])), 3)
        s["end"] = round(min(dur, max(s["start"] + 0.1, float(s["end"]))), 3)
    if slots:
        slots[0]["start"] = 0.0
        slots[-1]["end"] = round(dur, 3)
    return slots


# ---------------------------------------------------------------------------
#  LLM-план и шаблон / LLM plan and template fallback
# ---------------------------------------------------------------------------

# Словарь камеры H3 (из Neron AutoPrompt / AutoPrompter + камера) — английские фразы для внутреннего декодера H3.
CAMERA_H3 = {
    "moves": {
        "static": "Static locked-off camera, no camera movement.",
        "angle": "Hold the selected viewpoint throughout the shot.",
        "zoom_out": "The camera slowly zooms out.",
        "dolly_in": "The camera slowly dollies in toward the subject.",
        "dolly_out": "The camera slowly dollies out, away from the subject.",
        "pan_left": "The camera pans left.", "pan_right": "The camera pans right.",
        "tilt_up": "The camera tilts up.", "tilt_down": "The camera tilts down.",
        "orbit": "The camera orbits around the subject.",
        "tracking": "The camera tracks the subject, following their movement.",
        "crane_up": "The camera cranes up and rises over the scene.",
        "crane_down": "The camera cranes down toward the scene.",
        "zoom_in": "The camera slowly zooms in.", "handheld": "Handheld camera with subtle natural shake.",
    },
    "angles": {
        "eye_level": "Eye-level camera angle.", "high": "High camera angle, looking down at the subject.",
        "low": "Low camera angle, looking up at the subject.", "top_down": "Top-down overhead camera angle.",
        "dutch": "Dutch angle, the horizon is tilted.", "over_shoulder": "Over-the-shoulder camera angle.",
        "pov": "First-person point-of-view camera.", "side": "Camera from the side of the subject (about 90 degrees).",
        "behind": "Camera from behind the subject.",
    },
    "sizes": {"auto": "", "wide": "Wide shot showing the whole scene.", "full": "Full shot, the whole body is in frame.",
              "medium": "Medium shot, framed from the waist up.", "close_up": "Close-up shot on the face.",
              "extreme_close_up": "Extreme close-up on a detail."},
    "lenses": {"auto": "", "24": "Wide-angle 24mm lens.", "35": "35mm lens.", "50": "50mm lens, natural perspective.",
               "85": "85mm portrait lens, shallow depth of field.", "135": "135mm telephoto lens, compressed background."},
    "speeds": {"auto": "", "slow": "Camera movement is slow and smooth.", "medium": "Camera movement is at a moderate speed.",
               "fast": "Camera movement is fast and dynamic."},
}


def camera_directive(cam):
    """Структура настроек камеры → английская директива для H3 ('' если auto/static без ракурса)."""
    if not isinstance(cam, dict):
        return ""
    if cam.get("move", "static") == "static":
        return CAMERA_H3["moves"]["static"]
    if cam.get("move") == "custom":
        return str(cam.get("extra") or "").strip()[:300]
    parts = [CAMERA_H3["moves"].get(str(cam.get("move") or "static"), ""),
             CAMERA_H3["angles"].get(str(cam.get("angle") or "eye_level"), ""),
             CAMERA_H3["sizes"].get(str(cam.get("size") or "auto"), ""),
             CAMERA_H3["lenses"].get(str(cam.get("lens") or "auto"), ""),
             CAMERA_H3["speeds"].get(str(cam.get("speed") or "auto"), "")]
    if cam.get("move") == "angle":
        parts[4] = ""
    if parts[4]:
        parts[0] = parts[0].replace("slowly ", "")
    parts = [p for p in parts if p]
    return " ".join(parts)


# Ручная H3-камера (dolly_in/side/...) → ближайший ключ CAMERA_MOVES для карточки сцены/UI.
_MANUAL_MOVE_TO_KEY = {
    "static": "static", "dolly_in": "slow_push_in", "dolly_out": "slow_pull_out",
    "pan_left": "pan_left", "pan_right": "pan_right", "tilt_up": "tilt_up", "tilt_down": "tilt_down",
    "orbit": "orbit_left", "tracking": "steadicam_follow", "crane_up": "crane_up", "crane_down": "crane_down",
    "zoom_in": "zoom_in", "zoom_out": "zoom_out", "handheld": "handheld_follow", "custom": "custom", "angle": "angle",
}
for _key, _ru in (("crane_down", "Кран вниз"), ("zoom_in", "Зум вперёд"), ("zoom_out", "Зум назад"),
                  ("angle", "Только ракурс"), ("custom", "Своими словами")):
    CAMERA_MOVES[_key] = dict(ru=_ru, en=_key, prompt=CAMERA_H3["moves"].get(_key, ""))


def _set_camera(scenes, cfg):
    if cfg.get("mode") != "manual":
        return
    move = cfg.get("move") or "static"
    direction = camera_directive(cfg)
    if move == "custom" and not direction:
        raise ApiError("bad_request", 400)
    for scene in scenes:
        scene.update(camera=_MANUAL_MOVE_TO_KEY.get(move, "static"), camera_directive=direction,
                     camera_move=direction)
        if move not in ("custom", "static"):
            size = cfg.get("size")
            if size in SHOTS:
                scene.update(shot=size, lens_mm=LENS_MM[size])
            if str(cfg.get("lens")) in CAMERA_H3["lenses"] and cfg.get("lens") != "auto":
                scene["lens_mm"] = int(cfg["lens"])
        if not scene.get("fixed_visual") and not scene.get("motion_source"):
            scene["motion_prompt"] = _strip_motion_camera(scene.get("motion_prompt"), scene["duration"],
                                                           "natural subject motion")
_MOTION_CAM_LEAD_RE = re.compile(
    r"^\s*(?:the\s+)?camera\s+[^.;]*?(?=(?:\s+(?:as|while|when)\s+)|[,.;]|$)\s*", re.IGNORECASE)
_MOTION_CAM_VERB_RE = re.compile(
    r"^\s*(?:pan|tilt|dolly|orbit|crane|zoom|track)(?:s|es|ing|ed)?\s+"
    r"(?:(?:continues?|keeps?|starts?|slowly|gently|smoothly|left|right|up|down|in|out|forward|backward|"
    r"toward|towards|away|around|across|over|to|from|showing|revealing)[^.;]*?)"
    r"(?=(?:\s+(?:as|while|when)\s+)|[,.;]|$)\s*", re.IGNORECASE)
_MOTION_CAM_ANY_RE = re.compile(
    r"\b(?:the\s+)?camera\s+(?:(?:slowly|gently|smoothly)\s+)?"
    r"(?:pans?|tilts?|doll(?:y|ies)|pushes?|pulls?|orbits?|cranes?|zooms?|tracks?|follows?|moves?|"
    r"remains?|holds?|stays?|continues?)\b[^,.;]*", re.IGNORECASE)


def _strip_motion_camera(motion, dur, fallback="the camera continues its directed smooth move"):
    """Ручная камера: выкинуть из тайм-битов собственные движения камеры от LLM (они спорят с [CAMERA DIRECTION]).
    Действие/биомеханика остаются; если бит был только про камеру — ставим нейтральную фразу fallback."""
    beats = _parse_beats(str(motion or ""))
    if not beats:
        return str(motion or "")
    out = []
    for a, b, t in beats:
        nt = str(t or "")
        if not _MOTION_CAM_LEAD_RE.match(nt):
            nt = _MOTION_CAM_VERB_RE.sub(" ", nt, count=1)
        nt = _MOTION_CAM_LEAD_RE.sub(" ", nt, count=1)
        nt = _MOTION_CAM_ANY_RE.sub(" ", nt)
        nt = re.sub(r"^[\s,;:.–—-]+", "", nt)
        nt = re.sub(r"^(?:as|while|when)\s+", "", nt, flags=re.IGNORECASE)
        nt = re.sub(r"\s+", " ", nt).strip(" ,;:.")
        if not nt:
            nt = fallback
        out.append((a, b, nt))
    return _format_beats(out, dur)


_LLM_SYSTEM = """You are a music-video director and storyboard artist. You get a CLIP BRIEF (what the video is about) and a FIXED timeline of slots (indices, start/end seconds, lyrics for vocal slots). Timings are locked - never change them. For EVERY slot invent one shot and return a single compact JSON object with this exact shape:

{"style": "one short sentence describing the overall visual style in English",
 "scenes": [
   {"index": 0,
    "type": "lipsync" | "sing" | "scene",
    "title": "short scene title in the brief's language (2-5 words)",
    "section": "intro" | "verse" | "prechorus" | "chorus" | "bridge" | "outro" | "instrumental",
    "shot": "close_up" | "medium" | "wide",
    "hero_in_frame": true | false,
    "camera": one of the allowed camera keys,
    "focus": [x, y],
    "prompt": "English opening key-frame prompt, 1-2 concise sentences",
    "motion_prompt": "English timed beats in the exact form: From 0.00 to 1.00 seconds, ... From 1.00 to 2.00 seconds, ..."}
 ]}

THE CLIP BRIEF IS THE LAW (strict canon):
- Use only the visual brief for subjects, places, props and style. Music genre describes sound. Preserve the specified event, season and visual medium.
- If a reference is supplied, the first shot starts on that image, hero_in_frame=true. Describe the person as "the person from the reference". Do not invent hair, face, clothing or age. Without an image, use the written description and keep the same subject across shots.
- Characters: preserve exactly who is in the reference photo - same faces, hair, hair colour, outfits and count. If the brief describes a group / dancers / several people: show that group, keep the same number of people across scenes. If the brief describes one character: one character. NEVER duplicate the character ("two identical women") and never add a second/third person unless the brief asks for it.
- If hero_in_frame=false: describe an empty environment: "empty scenery, deserted landscape, no humans, no figures" and show ZERO people.
- No microphone unless the brief explicitly mentions a microphone or a stage performance: for singing scenes write "singing without a microphone, no microphone, empty hands".
- Do not add camera-facing text, lyrics, subtitles, logos or watermarks.

DURATION AND TIMING (mandatory):
- The slot length is (end - start) seconds, given in the timeline. motion_prompt MUST be a sequence of timed beats that starts at 0.00 and ends EXACTLY at the slot length (e.g. slot length 1.51 s -> the last beat ends at 1.51). Two decimal places, always.
- Every beat lasts 0.5-1.0 seconds. Use one beat per ~1 second (slot length 1.51 s: 2 beats 0.00-0.76, 0.76-1.51; 3.81 s: 4 beats ~0.95 s each ending at 3.81; 8.54 s: 9 beats ~0.95 s each ending at 8.54). NEVER make a beat longer than 1.0 second.
- Exact format: "From 0.00 to 0.95 seconds, ... From 0.95 to 1.90 seconds, ... From 1.90 to 2.86 seconds, ... From 2.86 to 3.81 seconds, ...". Every next beat starts where the previous one ends; the last beat ends exactly at the slot length. No gaps, no overlaps, no time outside 0.00..slot length. Count the beats before answering: number of beats = ceil(slot length).
- Beats are phases of ONE continuous shot inside ONE unchanged frame and ONE location - never cuts, never new camera setups, never new characters or objects.
- The sum of the beats must equal the slot length.

PHYSICAL MECHANICS (mandatory - this is what makes the shot feel alive):
- Describe every motion with concrete biomechanics, not bare verbs. For every moving subject state: GROUND CONTACT (which foot/heel/sole touches the floor), WEIGHT (which leg carries the weight and when it shifts), HIP AND TORSO (orientation, lean), SHOULDERS (rotation relative to hips), ARMS AND HANDS (where each arm is, elbow bend, where each hand points or rests), HEAD AND GAZE, LEGS (which leg is forward/back, knee bend), TRAJECTORY (arc/sway/drop of each moving part).
- SINGING: the recorded voice controls articulation. Direct only eyes, expression, posture, hands and surroundings. Never script mouth shapes, syllables, vocal onsets, notes or breaths in either prompt.
- Ambient motion (wind in hair and clothes, waves, rain, fabric, light) also follows the beats - say when and how it reacts.

SHOT TYPES AND VARIETY (mandatory - a director never repeats the same shot):
- "lipsync" - singing with visible lips, vocal slots only. Respect the user's camera and framing. Use for at most a third of scenes, never twice in a row.
- "sing" - the main singing character performs in a medium/wide shot (not a direct-to-camera close-up). Only for vocal slots. This is the workhorse for most vocal lines: use it for the majority of vocal slots that are not lipsync.
- "scene" - a story or atmosphere shot: the character acts in the brief's setting (not singing to camera), or (hero_in_frame=false) an establishing / detail / landscape insert with no people. Use it for EVERY instrumental slot (always, no exception) and for 1-2 vocal story beats.
- Balanced plan example for 8 slots: 3 lipsync, 3 sing, 2 scene (all instrumental slots are scene). Vary shots medium/wide and vary camera moves; do NOT make every scene a close-up lipsync.

CAMERA (locked policy - obey it literally):
- Allowed keys: static, slow_push_in, slow_pull_out, pan_left, pan_right, tilt_up, tilt_down, orbit_left, orbit_right, crane_up, handheld_follow, steadicam_follow.
- Respect USER CAMERA for all scenes. Keep camera instructions out of prompt and motion_prompt; the renderer adds the chosen camera separately. Describe only the scene and subject motion.
- focus: [x, y] in 0..1 - where the main face/subject sits (default [0.5, 0.42] for hero close-ups/medium shots, [0.5, 0.5] otherwise).

PROMPTS:
- prompt describes ONE frozen opening key frame (0.00 s of the shot): who is in frame (from the brief/canon), pose, expression, location, time of day, weather, lighting, mood, lens. Keep it consistent with the brief and across scenes. Concrete and visual.
- motion_prompt describes timed body movement, ambient motion and camera behaviour. One shot only: no cuts, no scene changes, no new locations, no new characters.
- Vocal shots: keep the face visible. Instrumental slots: ambient or story action without singing. Do not quote or translate lyrics.
- Titles short (2-5 words). Keep language compact so the whole JSON fits the output limit; motion_prompt 350-750 characters."""



def _style_kind(pp):
    """Определить стиль из брифа/описания героя: 'photo' | '3d' | 'anime' | ''."""
    brief = pp.get("brief") or {}
    rs = (pp.get("render") or {}).get("settings") or {}
    lora_trig = str(rs.get("lora_trigger") or "").strip()
    ref = str(brief.get("ref_desc") or (pp.get("hero") or {}).get("notes") or "")
    clip = str(brief.get("what_clip") or "")
    raw = str(brief.get("raw") or "")
    # описание героя/референса — главный канон стиля; what_clip тоже учитываем
    for value in (ref, clip, raw, lora_trig):
        value = re.sub(r"\b(?:без|не|no|without)\s+(?:3d|анимац\w*|animation|anime|аниме|мульт\w*)", "", value.lower())
        if re.search(r"фото\s*реал|футурализм|photo[- ]?real|hyperreal|live[- ]action|realistic photo|real photography|как фото|реалистичн\w*\s+(?:фото|съ[её]мк|кадр)", value):
            return "photo"
        if re.search(r"2danime|r2anime|inbtsint|retroanime|аниме|anime|\b2d\b", value):
            return "anime"
        if re.search(r"\b3d\b|3-d|cgi|\bcg\b|pixar|disney|cartoon|мульт|анимац|animated", value):
            return "3d"
    return "photo" if (pp.get("hero") or {}).get("image") else ""


def _enforce_style(pp, text):
    """Жёстко приводим текст промпта/стиля к стилю из брифа (LLM часто игнорирует «фотореализм»)."""
    if not text:
        return text
    kind = _style_kind(pp)
    s = str(text)
    if kind == "photo":
        # убираем 3D/CG/мульт-маркеры, которые LLM вставил вопреки брифу
        s = re.sub(r"(?i)\brealistic render\b", "photorealistic live-action photo", s)
        s = re.sub(r"(?i)\b3d[\s-]*(?:animation[\s-]*style|animated[\s-]*style|animation|animated|render(?:ed)?|style|cgi|cg)?\b[\s,.;:-]*", "", s)
        s = re.sub(r"(?i)\b(?:animation|animated)(?:[\s-]*style)?\b[\s,.;:-]*", "", s)
        s = re.sub(r"(?i)\b(?:cgi(?:\s*render)?|pixar(?:[\s-]*style)?|cartoon(?:[\s-]*style)?|cg(?:[\s-]*style)?)\b[\s,.;:-]*", "", s)
        s = re.sub(r"\s{2,}", " ", s)
        s = re.sub(r"\s+([,.;:])", r"\1", s)
        s = re.sub(r"[,;:]\s*([.;])", r"\1", s)
        s = re.sub(r"\.\s*\.", ".", s)
        s = s.strip(" ,;:-")
        s = re.sub(r"^[\s,.;:-]+", "", s)
        if not re.search(r"(?i)photoreal|realistic photo|live[- ]action|real photography|cinematic photo", s):
            s = (s.rstrip(". ") + ". Photorealistic live-action photography, realistic textures.").strip(". ")
        return s
    if kind == "3d":
        s = re.sub(r"(?i)\b(?:live[- ]action|photorealistic|photorealism|realistic photo|real photography|photo)\b[\s,.;:-]*", "", s)
        s = re.sub(r"\s{2,}", " ", s)
        s = re.sub(r"\s+([,.;:])", r"\1", s)
        s = re.sub(r"[,;:]\s*([.;])", r"\1", s)
        s = re.sub(r"\.\s*\.", ".", s)
        s = s.strip(" ,;:-")
        s = re.sub(r"^[\s,.;:-]+", "", s)
        if not re.search(r"(?i)\b3d\b|3d animated|3d animation|cartoon|pixar|cgi|animated", s):
            s = (s.rstrip(". ") + " 3D animation style.").strip()
        return s
    return s


def _clip_desc(pp, limit=3000):
    brief = pp.get("brief") or {}
    txt = str(brief.get("what_clip") or "").strip()
    if not txt:
        txt = str(brief.get("raw") or "").strip()
    ref = str(brief.get("ref_desc") or (pp.get("hero") or {}).get("notes") or "").strip()
    if ref:
        txt = ("REFERENCE PHOTO DESCRIPTION: " + ref[:1400] + "\n" + txt).strip()
    if (pp.get("hero") or {}).get("image"):
        txt = "REFERENCE IMAGE PROVIDED to the image generator. Preserve identity, hairstyle and outfit unless explicitly changed by the user.\n" + txt
    rs = (pp.get("render") or {}).get("settings") or {}
    trig = str(rs.get("lora_trigger") or "").strip()
    if trig:
        txt = (txt + "\nOptional LoRA hint, subordinate to user style: " + trig).strip()
    sk = _style_kind(pp)
    if sk == "photo":
        txt = "STYLE (mandatory): PHOTOREALISM, live-action photography with realistic textures.\n" + txt
    elif sk == "3d" and not trig:
        txt = (txt + "\nSTYLE (mandatory): 3D ANIMATION — every scene stays 3D animated; NEVER live-action photo or photorealistic.").strip()
    return txt[:limit]


def _llm_messages(pp, timing, slots):
    song = pp.get("song") or {}
    brief = pp.get("brief") or {}
    meta = pp.get("meta") or {}
    clip = _clip_desc(pp)
    what_song = str(brief.get("what_song") or "").strip()[:900]
    how_sounds = str(brief.get("how_sounds") or "").strip()[:400]
    slot_lines = []
    for s in slots:
        txt = " / ".join((s.get("text") or "").splitlines())
        if len(txt) > 260:
            txt = txt[:257] + "…"
        kind = "vocal" if s.get("kind") == "vocal" else "instrumental"
        slen = max(0.0, float(s.get("end", 0.0)) - float(s.get("start", 0.0)))
        slot_lines.append("%d | %.2f–%.2f s | len %.2f s | %s%s" % (
            s["index"], s["start"], s["end"], slen, kind, ((" | " + txt) if txt else "")))
    user = []
    user.append("CLIP BRIEF (what the video is about - LAW, do not add anything not listed here):")
    user.append(clip or "Use a consistent performer and a simple setting matching the song.")
    if not (pp.get("hero") or {}).get("image"):
        user.append("TEXT ONLY. No reference image exists. Describe the subject in words in each shot featuring them.")
    user.append("")
    user.append("SONG:")
    user.append("title: %s" % (song.get("title") or meta.get("title") or ""))
    if what_song:
        user.append("about: " + what_song)
    if how_sounds:
        user.append("sound: " + how_sounds)
    user.append("language: %s; instrumental: %s" % (song.get("language") or "unknown",
                                                    "yes" if song.get("instrumental") else "no"))
    user.append("duration: %.2f s; bpm: %s; meter: %s; key: %s; timed lyrics: %s" % (
        float(timing.get("duration") or 0.0),
        ("%.1f" % float(timing.get("bpm") or 0.0)) if timing.get("bpm") else "unknown",
        (str(timing.get("meter")) + "/4") if timing.get("meter") else "unknown",
        timing.get("key") or "unknown",
        "yes" if (timing.get("fresh") and timing.get("lines")) else "no"))
    user.append("")
    user.append("TIMELINE (fixed, %d slots):" % len(slots))
    user.extend(slot_lines)
    user.append("")
    user.append("Allowed camera keys: " + ", ".join(CAMERA_ORDER))
    _cam_cfg = (pp.get("settings") or {}).get("camera") or {}
    if str(_cam_cfg.get("mode") or "auto").lower() == "manual":
        _cd = camera_directive(_cam_cfg)
        if _cd:
            user.append("USER CAMERA (applies to every scene including singing and lip sync): " + _cd)
            user.append("MANUAL CAMERA MODE: do NOT describe camera movements inside motion_prompt (the pipeline adds [CAMERA DIRECTION] and DIRECTED_CAMERA itself). motion_prompt beats describe ONLY the subject/scene action and biomechanics.")
    n_lip = max(1, int(len(slots) / 3.0 + 0.5))
    user.append("Allowed types: lipsync, sing, scene. Allowed shots: close_up, medium, wide.")
    user.append("SHOT MIX: lipsync for AT MOST %d of %d scenes, VOCAL slots only, never twice in a row; EVERY instrumental slot MUST be type=scene." % (n_lip, len(slots)))
    user.append("Keep the user's visual directions in every scene. Use camera moves as directed.")
    _sk = _style_kind(pp)
    if _sk == "photo":
        user.append("Use photorealistic live-action photography in every scene and in the style field.")
    elif _sk == "3d":
        user.append("STYLE REQUIREMENT (mandatory): the brief says 3D / animation. Every scene prompt and the \"style\" field MUST stay 3D animated; NEVER write live-action photo or photorealistic.")
    user.append("MANDATORY: every motion_prompt is timed beats \"From 0.00 to 1.00 seconds, ... From 1.00 to 2.00 seconds, ...\" - each beat 0.5-1.0 s, the last beat ends EXACTLY at the slot length (len), body motion only, no articulation cues, LOCKED_MASTER for static/lipsync and DIRECTED_CAMERA for camera moves.")
    user.append("Return ONLY valid JSON with \"style\" and \"scenes\" (one per slot, same index); keep prompts concise.")
    return [{"role": "system", "content": _LLM_SYSTEM},
            {"role": "user", "content": "\n".join(user)}]


def _plan_violations(slots, obj):
    """Проверка режиссёрского баланса плана: инструментал = scene, липсинк не чаще 1/3 и не подряд."""
    if not isinstance(obj, dict):
        return ""
    raw = obj.get("scenes")
    if not isinstance(raw, list):
        return ""
    types = {}
    for k, it in enumerate(raw):
        if not isinstance(it, dict):
            continue
        try:
            idx = int(it.get("index", k))
        except (TypeError, ValueError):
            idx = k
        types[idx] = str(it.get("type") or "").strip().lower()
    n = len(slots)
    if n <= 0:
        return ""
    n_lip_max = max(1, int(n / 3.0 + 0.5))
    probs = []
    lips = 0
    prev_lip = False
    for i, s in enumerate(slots):
        t = types.get(i, "")
        vocal = s.get("kind") == "vocal"
        if not vocal and t != "scene":
            probs.append("slot %d is instrumental and MUST be type=scene (now %s)" % (i, t or "?"))
        if t == "lipsync":
            lips += 1
            if prev_lip:
                probs.append("slot %d is lipsync right after another lipsync - vary the shots" % i)
            prev_lip = True
        else:
            prev_lip = False
    if lips > n_lip_max:
        probs.append("too many lipsync scenes: %d > %d allowed for %d slots" % (lips, n_lip_max, n))
    return "; ".join(probs)


def _llm_scenes(pp, timing, slots):
    """Спросить LLM. → ({"style", "scenes": {index: item}} | None, error_text)."""
    messages = _llm_messages(pp, timing, slots)
    # Тайминг-биты (0.5–1 с) с биомеханикой длиннее прежней одной фразы — бюджет на слот больше.
    budget = max(5200, min(28000, 1200 + len(slots) * 620))
    obj, err = None, ""
    for attempt, (mt, temp) in enumerate(((budget, 0.65), (min(32000, budget + 6000), 0.45), (min(32000, budget + 6000), 0.35))):
        try:
            obj = llm.chat_json(messages, max_tokens=int(mt), temperature=temp, timeout=900)
            err = ""
        except Exception as e:
            err = ("%s: %s" % (type(e).__name__, str(e)[:240])).strip()
            low = err.lower()
            retryable = any(k in low for k in ("json", "expecting", "delimiter", "unterminated", "decode", "truncat", "eof"))
            if attempt < 2 and retryable:
                continue
            obj = None
            break
        bad = _plan_violations(slots, obj)
        if bad and attempt < 2:
            err = bad
            messages = messages + [
                {"role": "assistant", "content": json.dumps(obj, ensure_ascii=False)[:14000]},
                {"role": "user", "content": ("Fix the shot plan: " + bad +
                                             ". Change ONLY the needed scene types/shots/prompts/motion_prompts so the plan obeys the SHOT MIX rules "
                                             "(instrumental slots = scene; lipsync only at emotional vocal peaks, at most 1/3 and never two in a row; most vocal slots = sing). "
                                             "Return the FULL corrected JSON only, same format.")},
            ]
            continue
        break
    if obj is None:
        return None, err
    if not isinstance(obj, dict):
        return None, "LLM returned no JSON object"
    style = str(obj.get("style") or "").strip()[:600]
    raw = obj.get("scenes")
    if not isinstance(raw, list):
        return None, "LLM returned no scenes list"
    by_index = {}
    for k, it in enumerate(raw):
        if not isinstance(it, dict):
            continue
        try:
            idx = int(it.get("index", k))
        except (TypeError, ValueError):
            idx = k
        if 0 <= idx < len(slots):
            by_index[idx] = it
    if not by_index:
        return None, "LLM returned no usable scenes"
    return {"style": style, "scenes": by_index}, ""


_TPL_STYLES = (
    "Consistent visual style matching the reference image, clean composition, soft natural light, rich color grade, consistent characters and setting",
    "Consistent visual style matching the reference image, gentle atmospheric light, clean background, rich color grade, consistent characters and setting",
    "Consistent visual style matching the reference image, warm rim light, soft shadows, rich color grade, consistent characters and setting",
)
_TPL_MOODS = ("calm and intimate", "gentle and reflective", "warm and hopeful",
              "softly dramatic", "warm and nostalgic", "quiet and peaceful")
_TPL_VOCAL_CYCLE = ("sing", "lipsync", "scene", "sing", "lipsync", "sing")
# движения камеры для шаблона (липсинк всегда static) — чтобы камера не была мёртвой
_TPL_CAMERA_CYCLE = ("static", "slow_push_in", "pan_right", "static", "slow_pull_out",
                     "tilt_up", "orbit_left", "static", "steadystatic", "pan_left", "crane_up", "steadicam_follow")
_TPL_CAMERA_CYCLE = tuple(c if c in CAMERA_MOVES else "static" for c in _TPL_CAMERA_CYCLE)


def _template_camera(i, typ):
    if typ == "lipsync":
        return "static"
    return _TPL_CAMERA_CYCLE[(i + 1) % len(_TPL_CAMERA_CYCLE)]


def _template_type(slot, i):
    if slot.get("kind") != "vocal":
        return "scene"
    return _TPL_VOCAL_CYCLE[i % len(_TPL_VOCAL_CYCLE)]


def _default_shot(typ):
    return {"lipsync": "close_up", "sing": "medium", "scene": "wide"}.get(typ, "medium")


def _default_focus(typ, hero):
    if hero and typ in ("lipsync", "sing"):
        return [0.5, 0.42]
    return [0.5, 0.5]


def _template_prompt(slot, i, typ, hero, style):
    mood = _TPL_MOODS[i % len(_TPL_MOODS)]
    if hero:
        if typ == "lipsync":
            who = ("The character from the reference image, consistent face, hair, outfit and style, in a close-up portrait, "
                   "singing without a microphone, no microphone, looking into the camera with emotion,")
        elif typ == "sing":
            who = ("The character from the reference image, consistent face, hair, outfit and style, in a medium shot, "
                   "singing without a microphone, no microphone, with feeling,")
        else:
            who = ("The character from the reference image, consistent face, hair, outfit and style, in a wide shot,")
    else:
        who = "Empty scenery, deserted landscape, no humans, no figures,"
    lens = {"close_up": "85mm portrait lens", "medium": "50mm lens", "wide": "35mm wide lens"}[_default_shot(typ)]
    txt = ("%s %s, %s, %s, %s, highly detailed, no text, no subtitles, no watermarks." % (
        who, mood, lens, style.rstrip("."), "no microphone" if hero else "no people"))
    return txt[:1500]


_BEAT_FROM_RE = re.compile(
    r"\bfrom\s+(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)?\s*(?:to|[-–—])\s*"
    r"(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)?\s*[,:;–—-]?\s*", re.IGNORECASE)
_BEAT_BRACKET_RE = re.compile(
    r"[\[(]\s*(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)?\s*[-–—]\s*"
    r"(\d+(?:[.,]\d+)?)\s*(?:seconds?|secs?|s)?\s*[\])]\s*[,:;]?\s*", re.IGNORECASE)
_DANGLING_FROM_RE = re.compile(
    r"(?:^|\s)(?:From|from)\s+\d+(?:[.,]\d+)?(?:\s*(?:seconds?|secs?|s))?\s*(?:(?:to|[-–—])\s*)?[.,;:]?\s*$")


def _strip_dangling_from(text):
    """Убрать хвост оборванного бита LLM вида «... From 25.00 to.»."""
    s = str(text or "").strip()
    for _ in range(3):
        n = _DANGLING_FROM_RE.sub("", s).strip(" .,;:–—-—")
        if n == s:
            break
        s = n
    return s


def _parse_beats(text):
    """«From 0.00 to 1.00 seconds, ...» / «[0.0s-1.0s] ...» → [(start, end, text), ...]."""
    s = str(text or "").strip()
    if not s:
        return []
    ms = list(_BEAT_FROM_RE.finditer(s))
    if not ms:
        ms = list(_BEAT_BRACKET_RE.finditer(s))
    if not ms:
        return []
    out = []
    for i, m in enumerate(ms):
        try:
            a = float(m.group(1).replace(",", "."))
            b = float(m.group(2).replace(",", "."))
        except (TypeError, ValueError):
            continue
        if b <= a + 0.02:
            continue
        t0 = m.end()
        t1 = ms[i + 1].start() if i + 1 < len(ms) else len(s)
        body = re.sub(r"\s+", " ", s[t0:t1]).strip(" .,;:–—-—\t\n")
        body = _strip_dangling_from(body)
        if body:
            out.append([a, b, body])
    return out


def _split_words_n(text, n):
    words = [w for w in str(text or "").split() if w]
    n = max(1, int(n))
    if not words:
        return [""] * n
    if len(words) <= n:
        return [words[i] if i < len(words) else words[-1] for i in range(n)]
    out = []
    for i in range(n):
        a = int(round(i * len(words) / n))
        b = int(round((i + 1) * len(words) / n))
        out.append(" ".join(words[a:max(a + 1, b)]))
    return out


def _format_beats(beats, dur=None, limit=1800):
    """→ «From a to b seconds, body.»; если не влезает в limit — режем тексты, не время битов."""
    items = []
    for a, b, t in beats:
        body = str(t or "").strip().rstrip(" .,;:")
        if body:
            items.append([float(a), float(b), body])
    if not items:
        return ""
    out = " ".join("From %.2f to %.2f seconds, %s." % (a, b, t) for a, b, t in items)
    if len(out) <= limit:
        return out
    # Сжимаем описания (пропорционально), тайминги битов сохраняем полностью.
    for _ in range(12):
        pref = sum(len("From %.2f to %.2f seconds, ." % (a, b)) for a, b, _ in items)
        room = max(8 * len(items), limit - pref)
        budget = max(8, room // len(items))
        for it in items:
            if len(it[2]) > budget:
                cut = it[2][:budget]
                if " " in cut:
                    cut = cut.rsplit(" ", 1)[0]
                it[2] = cut.rstrip(" ,;:") or it[2][:budget]
        out = " ".join("From %.2f to %.2f seconds, %s." % (a, b, t) for a, b, t in items)
        if len(out) <= limit:
            break
    return out[:limit]


def _retime_beats(beats, dur):
    """Сквозная непрерывная сетка 0.00 → dur по списку (a, b, text)."""
    out = []
    prev = 0.0
    for i, (a, b, t) in enumerate(beats):
        st = 0.0 if i == 0 else prev
        en = dur if i == len(beats) - 1 else round(min(dur, b), 2)
        if en <= st + 0.02:
            if i == len(beats) - 1:
                break
            continue
        out.append((st, en, t))
        prev = en
    if out:
        out[-1] = (out[-1][0], dur, out[-1][2])
    return out


_CLAUSE_SPLIT_RE = re.compile(
    r"(?<=[,;.!?])\s+|\s+(?=(?:while|as|and|then|but|when|before|after|until|to|into|across|through|toward|towards|around|behind|near|over|under)\b)",
    re.IGNORECASE)


def _chunk_clauses(text, n):
    """Текст → n читаемых кусков по границам клауз (запятые/точки/while/as/and), с балансом по длине."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    n = max(1, int(n))
    if not text:
        return [""] * n
    clauses = [c.strip() for c in _CLAUSE_SPLIT_RE.split(text) if c and c.strip(" .,;!?")]
    if not clauses:
        clauses = [text]
    # Клауз меньше, чем битов → делим самые длинные клаузы по словам пополам, пока не хватит.
    guard = 0
    while len(clauses) < n and guard < 4 * n:
        guard += 1
        k = max(range(len(clauses)), key=lambda j: len(clauses[j].split()))
        words = clauses[k].split()
        if len(words) < 2:
            break
        mid = len(words) // 2
        left, right = " ".join(words[:mid]), " ".join(words[mid:])
        clauses[k:k + 1] = [left, right]
    if len(clauses) < n:
        return _split_words_n(text.strip(" ."), n)
    if len(clauses) == n:
        return clauses
    lens = [len(c) for c in clauses]
    prefix = [0]
    for ln in lens:
        prefix.append(prefix[-1] + ln + 1)
    total = float(prefix[-1])
    cuts = [0]
    for k in range(1, n):
        want = total * k / float(n)
        lo = cuts[-1] + 1
        hi = len(clauses) - (n - k)
        if lo > hi:
            break
        j = min(range(lo, hi + 1), key=lambda jj: abs(prefix[jj] - want))
        cuts.append(j)
    if len(cuts) != n:
        return _split_words_n(text.strip(" ."), n)
    cuts.append(len(clauses))
    return [" ".join(clauses[cuts[k]:cuts[k + 1]]) for k in range(n)]


def _split_long_beats(beats, max_beat=1.0, max_beat_sparse=2.0):
    """Длинный бит LLM → под-биты по клаузам.
    Плотный текст: шаг ≤ max_beat (~1 с). Скупой текст (мало слов на секунду): меньше битов
    (до max_beat_sparse ~2 с), чтобы не резать фразу на «the camera. / slowly pulls back.»."""
    out = []
    for a, b, t in beats:
        span = float(b) - float(a)
        if span <= max_beat + 0.05:
            out.append((a, b, t))
            continue
        body = str(t or "").strip(" .,;:")
        words_n = len(body.split())
        n_full = max(1, int(math.ceil(span / max_beat - 1e-6)))       # каждый бит ≤ 1 с
        n_low = max(1, int(math.ceil(span / max_beat_sparse - 1e-6)))  # каждый бит ≤ 2 с
        n_want = int(round(words_n / 6.0))                             # ~6 слов на бит
        n = max(n_low, min(n_full, max(1, n_want)))
        chunks = _chunk_clauses(body, n)
        sub = span / float(n)
        for k in range(n):
            out.append((a + sub * k, a + sub * (k + 1), chunks[k]))
    return out


def _merge_short_beats(beats, dur, min_span=0.5, target_span=1.0):
    """Слишком мелкие биты (LLM иногда пишет 25 битов на 5 с → после масштаба 0.22 с) → читаемые 0.5–1 с.
    Группируем соседние биты по ближайшим границам к равномерной сетке ~1 с и склеиваем тексты."""
    seq = [(float(a), float(b), str(t or "").strip()) for a, b, t in beats if float(b) - float(a) > 0.02]
    if not seq:
        return []
    dur = float(dur)
    tiny = any((b - a) < min_span - 0.05 for a, b, _ in seq)
    if not tiny:
        return seq
    n_tgt = max(1, int(math.ceil(dur / target_span - 1e-6)))
    n = min(len(seq), n_tgt)
    if len(seq) > n:
        bounds = [seq[0][0]] + [b for _, b, _ in seq]
        cuts = [0]
        for k in range(1, n):
            want = bounds[0] + (bounds[-1] - bounds[0]) * k / float(n)
            lo = cuts[-1] + 1
            hi = len(seq) - (n - k)
            j = min(range(lo, hi + 1), key=lambda jj: abs(bounds[jj] - want))
            cuts.append(j)
        cuts.append(len(seq))
        grouped = []
        for k in range(n):
            i0, i1 = cuts[k], cuts[k + 1]
            if i1 <= i0:
                continue
            text = " ".join(seq[i][2] for i in range(i0, i1) if seq[i][2])
            grouped.append((seq[i0][0], seq[i1 - 1][1], text))
        seq = grouped
    out = []
    for a, b, t in seq:
        if out and (b - a) < min_span - 0.05:
            pa, pb, pt = out[-1]
            out[-1] = [pa, b, (pt + " " + t).strip()]
        else:
            out.append([a, b, t])
    if len(out) > 1 and (out[0][1] - out[0][0]) < min_span - 0.05:
        a, b, t = out[0]
        c, d, u = out[1]
        out[0:2] = [[a, d, (t + " " + u).strip()]]
    return [(a, b, t) for a, b, t in out]


def _normalize_motion(motion, dur):
    """Движение → тайм-биты 0.5–1 с; последний бит заканчивается ровно на dur."""
    try:
        dur = round(max(0.5, float(dur or 0.5)), 2)
    except (TypeError, ValueError):
        dur = 1.0
    text = re.sub(r"\s+", " ", str(motion or "")).strip()
    if not text:
        return ""
    seq = []
    beats = _parse_beats(text)
    if beats:
        end_max = max(b for _, b, _ in beats)
        scale = (dur / end_max) if end_max > 0.001 else 1.0
        prev = 0.0
        for a, b, t in beats:
            body = str(t).strip().strip(" .,;:")
            if not body:
                continue
            aa = prev
            bb = round(min(dur, b * scale), 2)
            if bb <= aa + 0.02:
                continue
            seq.append((aa, bb, body))
            prev = bb
    if not seq:
        # Нет тайм-меток → режем на биты ~1 с (не длиннее 12)
        n = max(1, min(12, int(math.ceil(dur - 1e-6))))
        sents = [x.strip(" .") for x in re.split(r"(?<=[.!?])\s+", text) if x.strip(" .")]
        if len(sents) >= n:
            chunks = [[] for _ in range(n)]
            for i, stx in enumerate(sents):
                chunks[min(n - 1, (i * n) // len(sents))].append(stx)
            parts = [" ".join(c) for c in chunks]
        else:
            parts = _split_words_n(text.rstrip(" ."), n)
        bounds = [0.0] + [dur * i / n for i in range(1, n)] + [dur]
        for i in range(n):
            if bounds[i + 1] > bounds[i] + 0.01:
                seq.append((bounds[i], bounds[i + 1], parts[i] if i < len(parts) else parts[-1]))
    if not seq:
        return ""
    seq = _retime_beats(seq, dur)
    seq = _split_long_beats(seq, 1.0)
    seq = _merge_short_beats(seq, dur)
    seq = _retime_beats(seq, dur)
    return _format_beats(seq, dur)


def _template_motion(slot, i, typ, camera, hero):
    """Шаблон без LLM: тайм-биты по ~1 с с биомеханикой, липсинком и камерой."""
    try:
        dur = max(0.5, float(slot.get("end", 0.0)) - float(slot.get("start", 0.0)))
    except (TypeError, ValueError):
        dur = 3.0
    cam_prompt = str(CAMERA_MOVES.get(camera, CAMERA_MOVES["static"]).get("prompt") or "")
    cam_prompt = cam_prompt.rstrip(".")
    static_line = ("the camera remains physically fixed at the exact viewpoint, with no zoom, pan, tilt, shake, drift or cut, "
                   "and all motion happens inside this unchanged frame")
    if typ == "lipsync":
        acts = [
            "her gaze settles on the lens; " + static_line,
            "her head tilts slightly, one brow lifting; the camera stays locked and unchanged",
            "her shoulders ease down, eyes softening; static locked framing",
            "she leans a fraction closer, hair swaying gently in the wind; the camera remains fixed with no zoom, pan or drift",
        ]
    elif typ == "sing":
        if camera != "static" and cam_prompt:
            cam_beat = "The camera " + cam_prompt[0].lower() + cam_prompt[1:] + ", one smooth continuous move, with no cuts and no extra moves"
        else:
            cam_beat = "The camera " + static_line
        acts = [
            "weight on the back leg, hips swaying toward the beat, arms opening from the elbows with palms turning up; " + cam_beat,
            "her weight shifts to the front foot, torso leaning in, right hand drawing an arc to her chest; the move stays continuous",
            "she rolls her shoulders back, head turning slightly toward the light, left arm swinging down and out as her hair lifts in the wind; no cuts",
            "she smiles through the line, knees softening on the beat, hands settling at her sides, eyes bright; the camera move continues smoothly",
        ]
    elif hero:
        cam_part = cam_prompt if camera != "static" and cam_prompt else ("the camera " + static_line)
        acts = [
            "she moves naturally through the scene, weight on the leading foot, arms swinging loosely, head turning to look around; " + cam_part,
            "her hips and shoulders counter-rotate with the next step, one hand brushing her hair back, gaze lifting toward the horizon; motion stays continuous",
            "she shifts weight to the other leg, torso turning toward the view, hand resting lightly at her hip as fabric and hair settle; no cuts",
            "she pauses in a balanced stance, chest lifting with a calm breath, eyes soft; the camera finishes its single smooth move",
        ]
    else:
        cam_part = cam_prompt if camera != "static" and cam_prompt else ("the camera " + static_line)
        acts = [
            "empty landscape with no people, slow ambient motion only; " + cam_part,
            "wind moves through the grass and light drifts across the ground, water rippling softly, no figures anywhere; motion stays continuous",
            "the wind lifts again, shadows shifting with the light, the horizon calm and deserted; no cuts",
            "the scene settles into stillness, gentle ripples and drifting light; the camera completes its single smooth move",
        ]
    return _normalize_motion(" ".join(a.rstrip(".") + "." for a in acts), dur)


def _clamp01(v, default=0.5):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return default
    return max(0.0, min(1.0, x))


def _norm_focus(val, typ, hero):
    if isinstance(val, (list, tuple)) and len(val) >= 2:
        return [_clamp01(val[0]), _clamp01(val[1])]
    if isinstance(val, dict):
        return [_clamp01(val.get("x"), 0.5), _clamp01(val.get("y"), 0.5)]
    return _default_focus(typ, hero)


def _new_seed():
    return int(random.randint(1, 999999999))


def _scene_seed(base_seed, k):
    s = (int(base_seed or 1) * 2654435761 + (int(k) + 1) * 40503) & 0x7fffffff
    return s % 2147483646 + 1


def _compose_scenes(pp, timing, slots, llm_obj, seed, note=""):
    """Слоты (тайминги) + ответ LLM (или шаблон) → сцены раскадровки, стиль, источник."""
    by_index = (llm_obj or {}).get("scenes") or {}
    style = str((llm_obj or {}).get("style") or "").strip()[:600] or _TPL_STYLES[int(seed or 0) % len(_TPL_STYLES)]
    style = _enforce_style(pp, style)[:600]
    source = "llm" if by_index else "template"
    scenes = []
    for i, slot in enumerate(slots):
        item = by_index.get(i) or {}
        is_vocal = slot.get("kind") == "vocal"
        if item:
            typ = str(item.get("type") or "").strip().lower()
            if typ not in SCENE_TYPES:
                typ = _template_type(slot, i)
            if typ in ("sing", "lipsync") and not is_vocal:
                # LLM не послушался: инструменталу нельзя lipsync — берём шаблон сцены, а не lipsync-описание
                typ = "scene"
                item = {}
            if item and not item.get("title") and not item.get("prompt"):
                typ = _template_type(slot, i)
        else:
            typ = _template_type(slot, i)
        if item:
            shot = str(item.get("shot") or "").strip().lower()
            if shot not in SHOTS:
                shot = _default_shot(typ)
            hero_raw = item.get("hero_in_frame")
            hero = bool(hero_raw) if isinstance(hero_raw, bool) else (typ in ("lipsync", "sing") or (i % 2 == 0))
            cam = str(item.get("camera") or "").strip().lower()
            if cam not in CAMERA_MOVES:
                cam = _template_camera(i, typ)
            focus = _norm_focus(item.get("focus"), typ, hero)
            title = re.sub(r"\s+", " ", str(item.get("title") or "")).strip()[:80]
            section = re.sub(r"\s+", " ", str(item.get("section") or "")).strip()[:30].lower()
            prompt = str(item.get("prompt") or "").strip()[:1500]
            prompt = _enforce_style(pp, prompt)[:1500]
            motion = str(item.get("motion_prompt") or "").strip()[:1800]
        else:
            shot = _default_shot(typ)
            hero = True if typ in ("lipsync", "sing") else (i % 2 == 0)
            cam = _template_camera(i, typ)
            focus = _default_focus(typ, hero)
            title, section, prompt, motion = "", ("instrumental" if not is_vocal else ""), "", ""
        if typ == "sing":
            hero = True
        if typ == "lipsync":
            hero = True
        if i == 0 and (pp.get("hero") or {}).get("start_frame"):
            hero = True
            prompt = "Start from the supplied photograph. Preserve the original composition, subject and background."
        if not title:
            if is_vocal and slot.get("text"):
                title = " ".join(str(slot["text"]).replace("\n", " ").split()[:4])
            elif is_vocal:
                title = "Вокал" if (pp.get("song") or {}).get("language") == "ru" else "Vocal"
            else:
                title = "Проигрыш" if (pp.get("song") or {}).get("language") == "ru" else "Instrumental"
        if not prompt:
            prompt = _template_prompt(slot, i, typ, hero, style)
            brief = pp.get("brief") or {}
            if not (pp.get("hero") or {}).get("image"):
                prompt = prompt.replace("The character from the reference image", brief.get("ref_desc") or "The performer")
                prompt = (brief.get("what_clip") or brief.get("raw") or "")[:600] + ". " + prompt
            prompt = _enforce_style(pp, prompt)[:1500]
        slot_dur = max(0.5, float(slot["end"]) - float(slot["start"]))
        if not motion:
            motion = _template_motion(slot, i, typ, cam, hero)
        else:
            motion = _normalize_motion(motion, slot_dur)
        scenes.append({
            "id": "s%02d" % (i + 1), "index": i,
            "start": float(slot["start"]), "end": float(slot["end"]),
            "duration": round(float(slot["end"]) - float(slot["start"]), 3),
            "type": typ, "lip_sync": typ == "lipsync",
            "title": title, "section": section,
            "text": str(slot.get("text") or ""),
            "hero_in_frame": bool(hero), "shot": shot, "lens_mm": LENS_MM[shot],
            "camera": cam,
            "camera_move": CAMERA_MOVES[cam]["prompt"] if cam != "static" else "",
            "camera_directive": "",
            "focus": focus,
            "prompt": prompt, "motion_prompt": motion,
            "frame_seed": _scene_seed(seed, i),
            "frame_seeds": {},
            "frames": {}, "frame_status": {}, "frame_error": "",
        })
    # хотя бы один липсинк, если есть поющие сцены
    if any(s["type"] in ("lipsync", "sing") for s in scenes) and not any(s["type"] == "lipsync" for s in scenes):
        for s in scenes:
            if s["type"] == "sing":
                s.update({"type": "lipsync", "lip_sync": True, "hero_in_frame": True,
                          "focus": _default_focus("lipsync", True)})
                break
    _set_camera(scenes, (pp.get("settings") or {}).get("camera") or {})
    return scenes, style, source


# ---------------------------------------------------------------------------
#  Нормализация / sanitize
# ---------------------------------------------------------------------------


def _fix_timeline(scenes, dur):
    """Сделать тайминги непрерывными в пределах [0, dur]."""
    dur = max(0.5, float(dur or 0.5))
    prev = 0.0
    n = len(scenes)
    minimum = min(.2, dur / max(1, n))
    for i, s in enumerate(scenes):
        st = prev
        try:
            en = float(s.get("end", st + 2.0))
        except (TypeError, ValueError):
            en = st + 2.0
        en = max(st + minimum, min(dur - (n - i - 1) * minimum, en))
        s["start"] = round(st, 3)
        s["end"] = round(en, 3)
        s["duration"] = round(en - st, 3)
        s["index"] = i
        prev = en
    if n:
        last = scenes[-1]
        last["end"] = round(dur, 3)
        last["duration"] = round(max(0.0, dur - last["start"]), 3)


def _sanitize_board(slug, board, pp):
    """Привести раскадровку к каноническому виду (после LLM, правок или JSON)."""
    board = board if isinstance(board, dict) else {}
    dur = 0.0
    try:
        dur = float(board.get("duration") or 0.0)
    except (TypeError, ValueError):
        dur = 0.0
    if dur <= 0.2:
        dur = float(((pp.get("song") or {}).get("duration")) or 0.0) or 30.0
    board["duration"] = round(dur, 3)
    board["fps"] = int((pp.get("settings") or {}).get("fps") or 24)
    board["version"] = STORYBOARD_VERSION
    board["app"] = APP
    board["kind"] = "storyboard"
    board["slug"] = slug
    board["style"] = str(board.get("style") or "")[:600]
    try:
        board["seed"] = max(0, min(MAX_SEED, int(board.get("seed") or 0)))
    except (TypeError, ValueError):
        board["seed"] = 0
    if board.get("frame_quality") not in FRAME_QUALITIES:
        board["frame_quality"] = "1K"
    if board.get("source") not in ("llm", "template", "manual"):
        board["source"] = "manual"
    board["note"] = str(board.get("note") or "")[:600]
    try:
        board["revision"] = max(0, int(board.get("revision") or 0))
    except (TypeError, ValueError):
        board["revision"] = 0
    song = pp.get("song") or {}
    sb_song = board.get("song") if isinstance(board.get("song"), dict) else {}
    board["song"] = {
        "title": str(song.get("title") or sb_song.get("title") or "")[:200],
        "language": str(song.get("language") or "")[:8],
        "instrumental": bool(song.get("instrumental")),
        "duration": round(float(song.get("duration") or dur or 0.0), 3),
        "bpm": float(sb_song.get("bpm") or 0.0), "meter": int(sb_song.get("meter") or 0),
        "key": str(sb_song.get("key") or "")[:40],
        "words_source": str(sb_song.get("words_source") or "")[:20],
        "timed": bool(sb_song.get("timed")),
    }
    board["formats"] = _formats_cfg(pp)
    raw_scenes = board.get("scenes")
    if not isinstance(raw_scenes, list):
        raw_scenes = []
    scenes = []
    used_ids = set()
    for k, raw in enumerate(raw_scenes):
        if not isinstance(raw, dict):
            continue
        sc = _sanitize_scene(slug, raw, k, dur, pp)
        if sc["id"] in used_ids:
            sc["id"] = _next_scene_id(scenes)
        used_ids.add(sc["id"])
        scenes.append(sc)
    if len(scenes) > MAX_SCENES * 2:
        scenes = scenes[:MAX_SCENES * 2]
    _fix_timeline(scenes, dur)
    for i, s in enumerate(scenes):
        s["index"] = i
    board["scenes"] = scenes
    board["frame_anchors"] = AN.sanitize_meta(board.get("frame_anchors"), pp, dur)
    return board


def _next_scene_id(scenes):
    used = {str(s.get("id") or "") for s in scenes}
    mx = 0
    for sid in used:
        m = re.match(r"^s(\d+)$", sid)
        if m:
            mx = max(mx, int(m.group(1)))
    n = mx + 1
    while ("s%02d" % n) in used:
        n += 1
    return "s%02d" % n


def _sanitize_scene(slug, raw, k, dur, pp):
    typ = str(raw.get("type") or "scene").strip().lower()
    if typ not in SCENE_TYPES:
        typ = "scene"
    is_vocal_slot = bool(raw.get("lip_sync")) or typ in ("lipsync", "sing")
    shot = str(raw.get("shot") or "").strip().lower()
    if shot not in SHOTS:
        shot = _default_shot(typ)
    hero = bool(raw.get("hero_in_frame", typ in ("lipsync", "sing")))
    cam = str(raw.get("camera") or "static").strip().lower()
    if cam not in CAMERA_MOVES:
        cam = "static"
    if typ == "lipsync":
        hero = True
    try:
        lens = int(raw.get("lens_mm") or LENS_MM[shot])
    except (TypeError, ValueError):
        lens = LENS_MM[shot]
    lens = max(24, min(135, lens))
    focus = _norm_focus(raw.get("focus"), typ, hero)
    try:
        st = float(raw.get("start", 0.0))
    except (TypeError, ValueError):
        st = 0.0
    try:
        en = float(raw.get("end", st + 2.0))
    except (TypeError, ValueError):
        en = st + 2.0
    try:
        fseed = max(0, min(MAX_SEED, int(raw.get("frame_seed") or 0)))
    except (TypeError, ValueError):
        fseed = 0
    frames, fstatus, fseeds = {}, {}, {}
    raw_frames = raw.get("frames") if isinstance(raw.get("frames"), dict) else {}
    for fmt in F.FORMAT_ORDER:
        rel = str(raw_frames.get(fmt) or "").replace("\\", "/").strip()
        if rel.startswith("storyboard/frames/"):
            if P.existing_in_project(slug, rel):
                frames[fmt] = rel
                fstatus[fmt] = "done"
    raw_seeds = raw.get("frame_seeds") if isinstance(raw.get("frame_seeds"), dict) else {}
    for fmt in F.FORMAT_ORDER:
        try:
            v = int(raw_seeds.get(fmt) or 0)
        except (TypeError, ValueError):
            v = 0
        if v > 0:
            fseeds[fmt] = max(0, min(MAX_SEED, v))
    sid = str(raw.get("id") or "").strip()
    if not re.match(r"^[A-Za-z0-9_-]{1,24}$", sid):
        sid = "s%02d" % (k + 1)
    title = re.sub(r"\s+", " ", str(raw.get("title") or "")).strip()[:80]
    section = re.sub(r"\s+", " ", str(raw.get("section") or "")).strip()[:30].lower()
    return {
        "id": sid, "index": k, "start": round(st, 3), "end": round(en, 3), "duration": round(max(0.0, en - st), 3),
        "fixed_visual": bool(raw.get("fixed_visual")),
        "motion_source": str(raw.get("motion_source") or "")[:16],
        "opening_pose": str(raw.get("opening_pose") or "")[:600],
        "people": raw.get("people", -1) if type(raw.get("people")) is int else -1,
        "type": typ, "lip_sync": typ == "lipsync",
        "title": title, "section": section, "text": str(raw.get("text") or "")[:2000],
        "hero_in_frame": bool(hero), "shot": shot, "lens_mm": lens,
        "camera": cam, "camera_move": CAMERA_MOVES[cam]["prompt"] if cam != "static" else "",
        "camera_directive": str(raw.get("camera_directive") or "").strip()[:800],
        "focus": focus,
        "prompt": str(raw.get("prompt") or "").strip()[:2000],
        "motion_prompt": (str(raw.get("motion_prompt") or "") if raw.get("fixed_visual") or raw.get("motion_source") else
                          _normalize_motion(raw.get("motion_prompt"), max(0.5, round(en - st, 3))))[:1800],
        "director": bool(raw.get("director")),
        "director_assets": [str(x) for x in (raw.get("director_assets") or []) if str(x) in FRAME_SLOT_IDS][:3],
        "director_last": bool(raw.get("director_last")),
        "frame_seed": fseed or _scene_seed(int(((pp.get("storyboard") or {}).get("revision") or 0)) + 1, k),
        "frame_seeds": fseeds,
        "frames": frames, "frame_status": fstatus,
        "frame_error": str(raw.get("frame_error") or "")[:300],
    }


def _new_board(slug, pp, timing, style, source, scenes, seed, frame_quality="1K", note="", revision=1,
               frame_anchors=None):
    song = pp.get("song") or {}
    return {
        "app": APP, "kind": "storyboard", "slug": slug, "version": STORYBOARD_VERSION,
        "revision": int(revision), "updated": time.time(),
        "duration": round(float(timing.get("duration") or 0.0), 3),
        "fps": int((pp.get("settings") or {}).get("fps") or 24),
        "style": style, "seed": int(seed), "frame_quality": frame_quality,
        "source": source, "note": note,
        "song": {"title": str(song.get("title") or "")[:200], "language": str(song.get("language") or "")[:8],
                 "instrumental": bool(song.get("instrumental")),
                 "duration": round(float(song.get("duration") or timing.get("duration") or 0.0), 3),
                 "bpm": float(timing.get("bpm") or 0.0), "meter": int(timing.get("meter") or 0),
                 "key": str(timing.get("key") or "")[:40],
                 "words_source": str(timing.get("words_source") or "")[:20],
                 "timed": bool(timing.get("fresh") and timing.get("lines"))},
        "formats": _formats_cfg(pp),
        "scenes": scenes,
        "frame_anchors": frame_anchors if isinstance(frame_anchors, dict)
        else AN.meta_default(timing.get("duration") or 0.5),
    }


def _frame_quality(board):
    q = str((board or {}).get("frame_quality") or "1K")
    return q if q in FRAME_QUALITIES else "1K"


# ---------------------------------------------------------------------------
#  Снимок задачи / job snapshots
# ---------------------------------------------------------------------------

_SNAP_KEYS = ("id", "state", "kind", "stage", "started", "finished", "error_key", "error", "progress",
              "current", "total", "done_count", "scene_id", "format", "op", "force", "scene_ids",
              "formats", "done_scene_ids", "result", "prompt_id")


def _snapshot_job(job):
    if not isinstance(job, dict):
        return None
    snap = {k: job.get(k) for k in _SNAP_KEYS}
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
        print(TAG, "storyboard job persist:", e)


def _set_stage(job, stage, progress):
    job["stage"] = stage
    job["progress"] = round(max(float(job.get("progress") or 0.0), float(progress)), 4)
    _persist_job(job.get("slug") or "", job)


# ---------------------------------------------------------------------------
#  Упаковка состояния / state pack
# ---------------------------------------------------------------------------


def _frame_stats(slug, pp, scenes):
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    total = len(scenes) * len(enabled)
    done = 0
    missing_primary = []
    for s in scenes:
        fr = s.get("frames") or {}
        for f in enabled:
            rel = fr.get(f) or ""
            if rel and P.existing_in_project(slug, rel):
                done += 1
        rel = fr.get(primary) or ""
        if not (rel and P.existing_in_project(slug, rel)):
            missing_primary.append(s.get("id") or "")
    return {"scenes": len(scenes), "formats": len(enabled), "frames_total": total, "frames_done": done,
            "missing_primary": missing_primary,
            "ready_to_approve": bool(scenes) and not missing_primary,
            "all_frames": bool(scenes) and done >= total}


def state_pack(slug, pp=None, board=None, job=None):
    pp = pp or _load(slug)
    board = board if board is not None else _load_board(slug)
    an = pp.get("analysis") or {}
    if job is None:
        with _STATE_LOCK:
            live = _JOBS.get(slug)
            if live is not None:
                job = _snapshot_job(live)
    if job is None:
        saved = P.read_json(_job_path(slug))
        job = saved if isinstance(saved, dict) else None
    scenes = board.get("scenes") or []
    enabled = _enabled_formats(pp)
    sb = dict(pp.get("storyboard") or {})
    return {
        "slug": slug,
        "project": pp,
        "song": pp.get("song") or {},
        "song_approved": bool(P.song_approved(pp)),
        "analysis": {
            "status": an.get("status") or "none",
            "stale": bool(P.analysis_stale(pp)),
            "duration": float(an.get("duration") or 0.0),
            "bpm": float(an.get("bpm") or 0.0),
            "key": str(an.get("key") or ""),
            "words_source": str(an.get("words_source") or ""),
            "words_count": int(an.get("words_count") or 0),
            "lines_count": int(an.get("lines_count") or 0),
            "beats_count": int(an.get("beats_count") or 0),
        },
        "storyboard": sb,
        "storyboard_stale": bool(P.storyboard_stale(pp)),
        "board": board,
        "frame_anchors": AN.public_items(pp, board),
        "job": job,
        "enabled_formats": enabled,
        "primary_format": enabled[0],
        "frame_stats": _frame_stats(slug, pp, scenes),
        "formats_public": F.formats_public(),
        "camera": [{"id": k, "ru": CAMERA_MOVES[k]["ru"], "en": CAMERA_MOVES[k]["en"],
                    "prompt": CAMERA_MOVES[k]["prompt"]} for k in CAMERA_ORDER],
        "scene_types": list(SCENE_TYPES),
        "shots": list(SHOTS),
        "frame_qualities": list(FRAME_QUALITIES),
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
                job["error_key"] = "storyboard.interrupted"
                job["error"] = ""
                job["finished"] = job.get("finished") or time.time()
                try:
                    P.write_json(_job_path(slug), job, backup=False)
                except Exception:
                    pass
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["storyboard"]["error"] = "storyboard.interrupted"
                        cur["storyboard"]["updated"] = time.time()
                        try:
                            pp = P.save_project(cur)
                        except Exception:
                            pass
    return state_pack(slug, pp=pp, job=job)


# ---------------------------------------------------------------------------
#  Проверки занятости / busy guards
# ---------------------------------------------------------------------------


def _song_busy():
    try:
        from . import song as S_
        with S_._JOB_LOCK:
            return bool(S_._JOBS)
    except Exception:
        return False


def _analysis_busy():
    try:
        with A._STATE_LOCK:
            return bool(A._JOBS)
    except Exception:
        return False


def _busy_other():
    return bool(_song_busy() or _analysis_busy() or llm.is_busy())


def _own_busy(slug):
    with _STATE_LOCK:
        return _JOBS.get(slug) is not None


# ---------------------------------------------------------------------------
#  План раскадровки / plan job
# ---------------------------------------------------------------------------


def start_plan(slug, force=False, visual_mode=None):
    """Запустить планирование раскадровки (LLM или шаблон) в фоне."""
    pp = _load(slug)
    P.require_song_approved(pp)
    with _STATE_LOCK:
        if _JOBS:
            raise ApiError("storyboard.busy", 409)
        if _busy_other():
            raise ApiError("storyboard.other_busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = _load_board(slug)
        if (board.get("scenes") or []) and not force:
            pack = state_pack(slug, pp, board)
            pack["unchanged"] = True
            return pack
        seed = int(board.get("seed") or 0) or _new_seed()
        quality = _frame_quality(board)
        job = {
            "visual_mode": visual_mode if visual_mode in ("sing", "scene") else "auto",
            "id": uuid.uuid4().hex[:12], "state": "running", "kind": "plan", "slug": slug,
            "stage": "timing", "started": time.time(), "finished": None, "error_key": "", "error": "",
            "progress": 0.02, "current": "", "total": 0, "done_count": 0, "scene_id": "", "format": "",
            "op": "", "force": bool(force), "scene_ids": [], "formats": [], "result": {},
            "prompt_id": "", "cancel": False, "seed": seed, "quality": quality,
        }
        _JOBS[slug] = job
        _persist_job(slug, job)
        try:
            pp["storyboard"]["error"] = ""
            pp = P.save_project(pp)
        except Exception:
            pass
    th = threading.Thread(target=_run_plan_job, args=(slug, job), daemon=True, name="neron-mv-storyboard-plan")
    th.start()
    pack = state_pack(slug, pp, board)
    pack["job"] = _snapshot_job(job)
    pack["unchanged"] = False
    return pack


def _single_face(slug, pp):
    """Local detection only. An uncertain/group picture is not a vocal cue."""
    try:
        import cv2, folder_paths, numpy as np
        roots = [folder_paths.models_dir] + [os.path.dirname(os.path.normpath(d))
                                             for d in folder_paths.get_folder_paths("checkpoints")]
        model = next(os.path.join(r, "neron_face", "yunet.onnx") for r in roots
                     if os.path.isfile(os.path.join(r, "neron_face", "yunet.onnx")))
        with Image.open(P.existing_in_project(slug, pp["hero"]["image"])) as im:
            im.thumbnail((1280, 1280))
            img = cv2.cvtColor(np.asarray(im.convert("RGB")), cv2.COLOR_RGB2BGR)
        faces = cv2.FaceDetectorYN.create(model, "", img.shape[1::-1], .8).detect(img)[1]
        return faces is not None and len(faces) == 1
    except Exception:
        return False


def _fixed_plan(slug, pp, slots, seed, mode, visual):
    photo = bool((pp.get("hero") or {}).get("image"))
    singer = mode == "sing"
    if mode == "auto" and not re.search(r"не по[её]т|без пения|молчит|not singing", visual, re.I):
        singer = _single_face(slug, pp) if photo else bool(re.search(
            r"\b(?:по[её]т|поют|певиц\w*|певец|вокалист\w*|singer|sings?|singing)\b", visual, re.I))
    cfg = (pp.get("settings") or {}).get("camera") or {}
    lock = ("Preserve the subjects, surroundings, lighting, colors and style of the reference. "
            "Only animate existing elements.")
    scenes = []
    for i, slot in enumerate(slots):
        vocal = singer and slot["kind"] == "vocal" and not pp["song"].get("instrumental")
        typ = "lipsync" if vocal else "scene"
        cam = _template_camera(i, typ) if cfg.get("mode") == "auto" else "static"
        motion = ("Natural expression." if vocal else
                  "Silent, relaxed lips, natural blinking, same position." if singer else
                  "Subtle continuous motion within the existing scene.")
        if visual:
            motion += " " + visual
        scenes.append(dict(id="s%02d" % (i+1), index=i, start=slot["start"], end=slot["end"],
                           duration=round(slot["end"]-slot["start"], 3), type=typ, lip_sync=typ=="lipsync",
                           title="№ %d" % (i+1), text=slot.get("text", ""), hero_in_frame=singer,
                           shot="medium", lens_mm=50, camera=cam, camera_directive="",
                           focus=[.5, .5], prompt=lock if photo else visual, motion_prompt=motion,
                           fixed_visual=True, frame_seed=_scene_seed(seed, 0)))
    _set_camera(scenes, cfg)
    return scenes, "Original image" if photo else visual[:600], "manual"


def _save_photo_plan(slug, pp, board, old, job):
    """Prepare every photo frame before replacing the previous draft."""
    src = P.existing_in_project(slug, pp["hero"]["image"])
    if not src:
        raise ValueError("Фото недоступно. Проверьте LoadImage.")
    root = Path(_storyboard_dir(slug))
    active = root / "frames"
    stage = root / ("frames-new-" + uuid.uuid4().hex)
    previous = root / ("frames-old-" + uuid.uuid4().hex)
    enabled = _enabled_formats(pp)
    try:
        for fmt in enabled:
            first = None
            for scene in board["scenes"]:
                if job.get("cancel"):
                    raise _JobCancelled()
                rel = _frame_rel(fmt, scene["id"])
                dest = stage / Path(rel).relative_to("storyboard/frames")
                if first is None:
                    _save_cover(src, str(dest), *_base_size(fmt), contain=True)
                    first = dest
                else:
                    shutil.copyfile(first, dest)
                scene["frames"][fmt] = rel
                scene["frame_status"][fmt] = "done"
        if job.get("cancel"):
            raise _JobCancelled()
        if active.exists():
            active.rename(previous)
        try:
            stage.rename(active)
            pp["storyboard"]["frames"] = _representative_frames(slug, board["scenes"], enabled)
            _persist_board(slug, board)
            try:
                P.save_project(pp)
            except Exception:
                P.save_storyboard_file(slug, old)
                raise
        except Exception:
            if not stage.exists():
                active.rename(stage)
            if previous.exists():
                previous.rename(active)
            raise
        shutil.rmtree(previous, ignore_errors=True)
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def _has_extra_frames(pp):
    fr = pp.get("frames") if isinstance(pp.get("frames"), dict) else {}
    return any(isinstance(fr.get(k), dict) and fr[k].get("image") for k in ("mid1", "mid2", "last"))


def _director_scenes(pp, slots, blocks, seed):
    scenes = []
    for i, slot in enumerate(slots):
        b = blocks[i] if i < len(blocks) else {}
        scenes.append({
            "id": "s%02d" % (i + 1), "index": i, "start": float(slot["start"]), "end": float(slot["end"]),
            "duration": round(float(slot["end"]) - float(slot["start"]), 3),
            "type": "scene", "lip_sync": False, "title": "№ %d" % (i + 1), "section": "",
            "text": str(slot.get("text") or ""), "hero_in_frame": True, "shot": "medium", "lens_mm": 50,
            "camera": "free", "camera_move": "", "camera_directive": "", "focus": [0.5, 0.42],
            "prompt": str(b.get("prompt") or "").strip(), "motion_prompt": "",
            "motion_source": "director", "fixed_visual": False,
            "director": True, "director_assets": list(b.get("assets") or []),
            "director_last": bool(b.get("last")),
            "frame_seed": _scene_seed(seed, i), "frame_seeds": {}, "frames": {}, "frame_status": {}, "frame_error": "",
        })
    return scenes


def _director_anchor_meta(pp, slots, info):
    dur = max(0.5, float(slots[-1]["end"]) if slots else 0.5)
    overrides, descs = {}, {}
    for slot, a in ((info or {}).get("assets") or {}).items():
        k = int(a.get("first_block", -1))
        if 0 <= k < len(slots):
            overrides[slot] = {"t": round(float(slots[k]["start"]), 3),
                               "reason": "director: picture appears in block %d" % (k + 1)}
            if a.get("desc"):
                descs[slot] = str(a["desc"])[:400]
    last = (pp.get("frames") or {}).get("last") or {}
    if isinstance(last, dict) and last.get("image") and slots:
        overrides["last"] = {"t": round(dur, 3), "reason": "end frame"}
    return {"duration": round(dur, 3), "source": "llm", "overrides": overrides, "descs": descs,
            "updated": time.time()}


def _director_thumbs(slug, pp, board):
    """Миниатюры сцен-блоков: где используется средний кадр — ключевой кадр сцены = этот кадр."""
    frames = pp.get("frames") or {}
    enabled = _enabled_formats(pp)
    if not enabled:
        return
    changed = False
    for sc in board.get("scenes") or []:
        use = [s for s in (sc.get("director_assets") or [])
               if isinstance(frames.get(s), dict) and frames.get(s, {}).get("image")]
        if not use:
            continue
        src = P.existing_in_project(slug, frames[use[0]]["image"])
        if not src:
            continue
        for fmt in enabled:
            rel = (sc.get("frames") or {}).get(fmt) or _frame_rel(fmt, sc["id"])
            dest = os.path.join(P.project_dir(slug), *rel.split("/"))
            try:
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                _save_cover(src, dest, *_base_size(fmt), contain=True)
                sc.setdefault("frames", {})[fmt] = rel
            except Exception:
                pass
        changed = True
    if changed:
        _persist_board(slug, board)
        pp["storyboard"]["frames"] = _representative_frames(slug, board.get("scenes") or [], enabled)
        P.save_project(pp)


def _run_plan_job(slug, job):
    error_key, error_text = "", ""
    try:
        pp = _load(slug)
        P.require_song_approved(pp)
        _set_stage(job, "timing", 0.05)
        if job.get("cancel"):
            raise _JobCancelled()
        timing = _timing(pp)
        slots = _build_slots(pp, timing)
        if not slots:
            raise RuntimeError("no timeline slots")
        job["total"] = len(slots)
        _set_stage(job, "llm", 0.2)
        if job.get("cancel"):
            raise _JobCancelled()
        brief = pp.get("brief") or {}
        visual = " ".join(str(brief.get(k) or "").strip() for k in ("ref_desc", "what_clip")).strip()
        photo = bool((pp.get("hero") or {}).get("image"))
        if photo:
            visual = str(brief.get("what_clip") or "").strip() if brief.get("manual_clip") else ""
        if not photo and not visual:
            visual = str(brief.get("motion") or "").strip()
        fixed = photo or bool(visual)
        if brief.get("motion_mode") in ("guided", "strict") and not str(brief.get("motion") or "").strip():
            raise ValueError("Заполните «Движение в кадре» или выберите «Авто».")
        from . import setup
        if pp["song"].get("instrumental"):
            job["visual_mode"] = "scene"
        if photo and job.get("visual_mode", "auto") == "auto":
            setup.ensure("face")
        if not fixed or brief.get("motion_mode") != "strict":
            setup.language(photo)
        # Режим «режиссёр» (порт Neron H3 Story): фото + средние/последний кадры → блоки-сцены
        # с английскими промптами и <Picture N>, как в проверенном длинном ролике Story.
        director_info, director_warn = None, ""
        use_director = (photo and _has_extra_frames(pp) and brief.get("motion_mode") != "strict"
                        and not any(s.get("kind") == "vocal" for s in slots))
        if use_director:
            _set_stage(job, "director", 0.25)
            director_info, director_warn = DR.plan_blocks(
                slug, pp, slots, progress=lambda k: not job.get("cancel"))
            if job.get("cancel"):
                raise _JobCancelled()
        llm_obj, note = (None, "") if (fixed or director_info) else _llm_scenes(pp, timing, slots)
        if job.get("cancel"):
            raise _JobCancelled()
        seed = int(job.get("seed") or 0) or _new_seed()
        if director_info:
            scenes = _director_scenes(pp, slots, director_info.get("blocks") or [], seed)
            style, source = "Director (Story style)", "llm"
            note = "режиссёр: %.0f с, блоков %d" % (float(director_info.get("seconds") or 0), len(slots))
        elif fixed:
            scenes, style, source = _fixed_plan(slug, pp, slots, seed, job.get("visual_mode", "auto"), visual)
        else:
            scenes, style, source = _compose_scenes(pp, timing, slots, llm_obj, seed, note)
        def progress(count):
            job["done_count"] = count
            _set_stage(job, "motion", .36 + .56 * count / len(scenes))
            return not job.get("cancel")

        if director_info:
            message = (("⚠ " + director_warn) if director_warn else "")
            anchor_meta = _director_anchor_meta(pp, slots, director_info)
            _set_stage(job, "scenes", .95)
        else:
            progress(0)
            message = motion_planner.plan(slug, pp, timing, scenes, progress)
            if job.get("cancel"):
                raise _JobCancelled()
            # Тайм-якоря кадров «лестницы»: равномерная сетка + override/описания от LLM.
            _set_stage(job, "anchors", .94)
            anchor_meta, anchor_warn = AN.plan(slug, pp, timing, scenes)
            if anchor_warn:
                message = ((message + " ") if message else "") + "⚠ " + anchor_warn
            if job.get("cancel"):
                raise _JobCancelled()
            _set_stage(job, "scenes", .95)
        with _STATE_LOCK:
            original = pp
            pp = _load(slug)
            if (pp["brief"] != original["brief"] or pp["hero"] != original["hero"]
                    or pp.get("frames") != original.get("frames")
                    or pp["settings"] != original["settings"] or P.song_fingerprint(pp) != P.song_fingerprint(original)):
                raise ValueError("Проект изменился во время планирования. Запустите раскадровку заново.")
            P.require_song_approved(pp)
            old = _load_board(slug)
            rev = max(int(old.get("revision") or 0), int(pp["storyboard"].get("revision") or 0)) + 1
            board = _new_board(slug, pp, timing, style, source, scenes, seed,
                               job.get("quality") or "1K", note=note, revision=rev,
                               frame_anchors=anchor_meta)
            board["motion_warning"] = message
            board = _sanitize_board(slug, board, pp)
            sb = pp["storyboard"]
            sb.update({
                "status": "draft", "approved_at": None, "revision": int(board["revision"]),
                "scenes_count": len(board["scenes"]), "duration": float(board["duration"]),
                "source": source, "style": style, "error": "", "draft_reason": "",
                "stale": False, "stale_reason": "", "fingerprint": P.song_fingerprint(pp),
                "updated": time.time(), "frames": {},
            })
            if photo:
                _set_stage(job, "photo", .97)
                _save_photo_plan(slug, pp, board, old, job)
                if director_info:
                    _director_thumbs(slug, pp, board)
            else:
                _clear_frames_dir(slug)
                _persist_board(slug, board)
                P.save_project(pp)
        job["result"] = {"scenes_count": len(board["scenes"]), "source": source, "style": style, "note": note,
                         "photo_frames": sum(len(s["frames"]) for s in board["scenes"]) if photo else 0}
        job["state"] = "done"
        job["finished"] = time.time()
        job["progress"] = 1.0
        job["stage"] = "done"
        job["done_count"] = int(job.get("total") or 0)
    except _JobCancelled:
        error_key, error_text = "storyboard.cancelled", ""
    except GateError as e:
        error_key = getattr(e, "key", "storyboard.plan_failed")
        if error_key not in MESSAGES:
            error_key = "storyboard.plan_failed"
        error_text = str(e)
    except Exception as e:
        error_key, error_text = "storyboard.plan_failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print(TAG, "storyboard plan failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            if error_key not in ("storyboard.cancelled",):
                print(TAG, "раскадровка: %s %s" % (error_key, error_text))
            try:
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["storyboard"]["error"] = error_key
                        cur["storyboard"]["updated"] = time.time()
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


def _wait_job(slug, timeout=PLAN_TIMEOUT):
    t0 = time.time()
    while time.time() - t0 < timeout:
        with _STATE_LOCK:
            live = _JOBS.get(slug)
        if live is None:
            break
        if time.time() - t0 > 0.2:
            # отменённая/завершённая задача удаляется из _JOBS в finally
            pass
        time.sleep(0.15)
    return job_status(slug)


def plan_sync(slug, force=False):
    """Синхронный план для ноды: запустить (если нужно) и дождаться. Ошибка → GateError."""
    pp = _load(slug)
    P.require_song_approved(pp)
    with _STATE_LOCK:
        if _JOBS:
            raise GateError("storyboard.busy")
        if _busy_other():
            raise GateError("storyboard.other_busy")
    board = _load_board(slug)
    if (board.get("scenes") or []) and not force:
        return state_pack(slug, pp, board)
    try:
        pack = start_plan(slug, force=True)
    except ApiError as e:
        key = e.key if e.key in MESSAGES else "storyboard.plan_failed"
        raise GateError(key, e.text)
    if pack.get("unchanged"):
        return pack
    st = _wait_job(slug)
    job = st.get("job") or {}
    if job.get("state") == "error":
        key = job.get("error_key") or "storyboard.plan_failed"
        if key not in MESSAGES:
            key = "storyboard.plan_failed"
        detail = job.get("error") or ""
        msg = bi(key) + ((" — " + detail) if detail else "")
        raise GateError(key, msg)
    return st


def ensure_planned(slug):
    """Для ноды: если сцен нет — придумать раскадровку (LLM/шаблон); вернуть state_pack."""
    pp = _load(slug)
    P.require_song_approved(pp)
    board = _load_board(slug)
    if not (board.get("scenes") or []):
        return plan_sync(slug, force=False)
    return state_pack(slug, pp, board)


# ---------------------------------------------------------------------------
#  Отрисовка ключевых кадров / key frame job
# ---------------------------------------------------------------------------


def _plan_frame_ops(slug, pp, board, scene_ids=None, force=False, formats=None):
    scenes = board.get("scenes") or []
    sel = set(str(x) for x in (scene_ids or []) if x)
    enabled = _enabled_formats(pp)
    primary = enabled[0]
    fmts_cfg = (pp.get("settings") or {}).get("formats") or {}
    if formats:
        req = [f for f in enabled if f in set(formats)]
    else:
        req = list(enabled)
    if not req:
        req = list(enabled)
    if primary not in req:
        req = [primary] + req
    req.sort(key=lambda k: (0 if k == primary else 1, enabled.index(k) if k in enabled else 99))
    ops = []
    for s in scenes:
        sid = str(s.get("id") or "")
        if sel and sid not in sel:
            continue
        fr = s.get("frames") or {}
        for f in req:
            rel = fr.get(f) or ""
            exists = bool(rel and P.existing_in_project(slug, rel))
            if (pp.get("hero") or {}).get("image"):
                if force or not exists:
                    ops.append({"op": "photo", "scene_id": sid, "format": f})
                continue
            adapt = str((fmts_cfg.get(f) or {}).get("adapt") or "reframe")
            is_primary = (f == primary)
            if is_primary or adapt == "regen":
                if force or not exists:
                    ops.append({"op": "gen", "scene_id": sid, "format": f})
            else:
                if force or not exists:
                    ops.append({"op": "reframe", "scene_id": sid, "format": f})
    return ops, req, primary


def start_frames(slug, scene_ids=None, force=False, formats=None):
    """Запустить фоновую отрисовку ключевых кадров (Neron Image через /prompt)."""
    pp = _load(slug)
    P.require_song_approved(pp)
    board = _load_board(slug)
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
            raise ApiError("storyboard.busy", 409)
        if _busy_other():
            raise ApiError("storyboard.other_busy", 409)
        pp = _load(slug)
        board = _load_board(slug)
        ops, req, primary = _plan_frame_ops(slug, pp, board, ids or None, bool(force), formats)
        if not ops:
            pack = state_pack(slug, pp, board)
            pack["unchanged"] = True
            return pack
        if any(o["op"] == "gen" for o in ops):
            ready = _image_ready()
            if ready["node"] and not ready["ok"]:
                from . import setup
                setup.ensure("image", skip={item[1] for item,key in zip(setup.ASSETS["image"], ("unet","clip","vae"))
                                            if ready[key]})
                ready = _image_ready()
            if not ready.get("ok"):
                miss = ready.get("missing") or []
                raise ApiError("storyboard.image_missing", 409,
                               text=bi("storyboard.image_missing") + (": " + ", ".join(miss) if miss else ""),
                               missing=miss)
        job = {
            "id": uuid.uuid4().hex[:12], "state": "running", "kind": "frames", "slug": slug,
            "stage": "queue", "started": time.time(), "finished": None, "error_key": "", "error": "",
            "progress": 0.01, "current": "", "total": len(ops), "done_count": 0,
            "scene_id": "", "format": "", "op": "", "force": bool(force),
            "scene_ids": sorted({o["scene_id"] for o in ops}), "formats": list(req),
            "done_scene_ids": [],
            "result": {}, "prompt_id": "", "cancel": False,
            "seed": int(board.get("seed") or 0) or _new_seed(),
            "quality": _frame_quality(board), "ops": ops,
        }
        _JOBS[slug] = job
        _persist_job(slug, job)
        try:
            pp["storyboard"]["error"] = ""
            pp = P.save_project(pp)
        except Exception:
            pass
    th = threading.Thread(target=_run_frames_job, args=(slug, job), daemon=True, name="neron-mv-storyboard-frames")
    th.start()
    pack = state_pack(slug, pp, board)
    pack["job"] = _snapshot_job(job)
    pack["unchanged"] = False
    return pack


def _image_graph(slug, scene_id, fmt, prompt_text, use_hero, hero_name, seed, quality, keep_loaded):
    ni = {
        "expert": False,
        "text": str(prompt_text or ""),
        "prompter": NI_MODE_ASIS,
        "aspect": NI_ASPECTS.get(fmt, NI_ASPECTS[F.PRIMARY_FORMAT]),
        "quality": NI_QUALITY.get(quality, NI_QUALITY["1K"]),
        "sharpness": 0.6,
        "seed": int(seed) & 0x7fffffff,
        "count": 1,
        "steps": 8,
        "cfg": 1.0,
        "sampler": "euler",
        "scheduler": "simple",
        "prompter_instruction": "",
        "prompter_seed": 0,
        "prompter_creativity": 0.7,
        "style_lora": NI_NO_LORA,
        "style_strength": 1.0,
        "keep_loaded": bool(keep_loaded),
        "unet_model": NI_AUTO_MODEL,
        "clip_model": NI_AUTO_MODEL,
        "vae_model": NI_AUTO_MODEL,
        "edit_lora": NI_EDIT_IDENTITY,
        "edit_boost": 1.5,
        "edit_grounding": 1024,
        "edit_strength": 1.0,
        "fit_size": False,
        "fit_preset": NI_FIT_PRESET0,
        "fit_width": 1024,
        "fit_height": 1024,
        "fit_prompt": NI_FIT_PROMPT,
    }
    g = {}
    if use_hero and hero_name:
        g["1"] = {"class_type": "LoadImage", "inputs": {"image": hero_name}}
        ni["image"] = ["1", 0]
    g["2"] = {"class_type": "NeronImage", "inputs": ni}
    g["3"] = {"class_type": "SaveImage", "inputs": {
        "images": ["2", 0],
        "filename_prefix": "Neron_Music_Video/%s/storyboard/raw/%s_%s" % (slug, scene_id, FMT_IDS.get(fmt, "f")),
    }}
    return g


def _generate_image(slug, job, scene_id, fmt, prompt_text, use_hero, hero_name, seed, quality, keep_loaded):
    """Один кадр через Neron Image: /prompt → /history → путь к сохранённому PNG."""
    graph = _image_graph(slug, scene_id, fmt, prompt_text, use_hero, hero_name, seed, quality, keep_loaded)
    resp = _local("POST", "/prompt", {"prompt": graph, "client_id": "neron_mv_sb_" + str(job["id"])}, timeout=60)
    pid = str((resp or {}).get("prompt_id") or "")
    if not pid:
        raise _FramesError("storyboard.image_failed",
                           _describe_prompt_reject(resp) or ("HTTP %s" % resp.get("_status", "?")))
    job["prompt_id"] = pid
    _persist_job(slug, job)
    if job.get("cancel"):
        # отменили, пока запрос летел в очередь — убираем его из ComfyUI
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
        if time.time() - t0 > IMAGE_TIMEOUT:
            raise _FramesError("storyboard.image_failed", "timeout after %d s" % int(IMAGE_TIMEOUT))
        h = _local("GET", "/history/" + urllib.parse.quote(pid), timeout=20)
        cand = h.get(pid) if isinstance(h, dict) else None
        if isinstance(cand, dict):
            st = cand.get("status") or {}
            sstr = str(st.get("status_str") or "")
            if sstr == "error":
                if job.get("cancel"):
                    raise _JobCancelled()
                raise _FramesError("storyboard.image_failed", _describe_history_error(cand))
            if sstr == "success" or (st.get("completed") is True and cand.get("outputs")) or (cand.get("outputs") and not sstr):
                entry = cand
                break
        elif time.time() - t0 > 2.0:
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
                    raise _FramesError("storyboard.cancelled" if job.get("cancel") else "storyboard.interrupted", "")
            else:
                missing = 0
        time.sleep(POLL_SECONDS)
    job["prompt_id"] = ""
    out = _image_from_outputs(entry)
    if not out:
        raise _FramesError("storyboard.image_failed", "no image in outputs")
    import folder_paths
    src = os.path.join(folder_paths.get_output_directory(), out.get("subfolder") or "", out["filename"])
    if not os.path.isfile(src):
        raise _FramesError("storyboard.image_failed", "saved image not found: " + str(out.get("filename")))
    return src


def _save_cover(src, dst, W, H, focus=None, contain=False):
    """Вписать картинку в W×H (cover) с фокусом focus=[x,y] (0..1) и сохранить PNG."""
    im = Image.open(src)
    try:
        im = ImageOps.exif_transpose(im)
    except Exception:
        pass
    im = im.convert("RGB")
    sw, sh = im.size
    if sw <= 0 or sh <= 0:
        raise RuntimeError("empty image")
    if contain:
        im = ImageOps.pad(im, (W, H), method=Image.LANCZOS, color="black")
        sw, sh = im.size
    scale = max(float(W) / sw, float(H) / sh)
    nw = max(W, int(round(sw * scale)))
    nh = max(H, int(round(sh * scale)))
    if (nw, nh) != (sw, sh):
        im = im.resize((nw, nh), Image.LANCZOS)
    fx = _clamp01((focus or [0.5, 0.5])[0], 0.5)
    fy = _clamp01((focus or [0.5, 0.5])[1], 0.5)
    left = int(round(fx * nw - W / 2.0))
    left = max(0, min(nw - W, left))
    top = int(round(fy * nh - H / 2.0))
    top = max(0, min(nh - H, top))
    if (nw, nh) != (W, H):
        im = im.crop((left, top, left + W, top + H))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + ".tmp.png"
    try:
        im.save(tmp, format="PNG", optimize=False)
        A._atomic_replace(tmp, dst)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass
    return dst


def _hero_src_name(slug, fmt):
    return "neron_mv_%s_hero_%s.png" % (slug, FMT_IDS.get(fmt, "f"))


_INPUT_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff", ".avif"}
FRAME_SLOT_IDS = ("mid1", "mid2", "last")


def _photo_from_value(value, default_name=""):
    """Тензор ComfyUI IMAGE или имя файла из input → (PIL RGB или None, имя файла)."""
    name = str(default_name or "")
    if isinstance(value, str):
        import folder_paths
        import nodes
        if not value.strip():
            return None, ""
        root = Path(folder_paths.get_input_directory()).resolve()
        source = (root / value).resolve()
        if not source.is_relative_to(root) or not source.is_file() or source.suffix.lower() not in _INPUT_IMAGE_EXTS:
            raise ApiError("bad_request", 400, text="LoadImage: файл не найден в input. Выберите фото заново.")
        value = nodes.LoadImage().load_image(source.relative_to(root).as_posix())[0]
        name = source.name
    if value is None:
        return None, ""
    arr = value[0] if getattr(value, "ndim", 0) == 4 else value
    if hasattr(arr, "detach"):
        arr = arr.detach().float().cpu().numpy()
    if arr.dtype != np.uint8:
        arr = np.clip(arr * 255., 0, 255).round().astype(np.uint8)
    return Image.fromarray(arr).convert("RGB"), name or "image.png"


def _save_input_png(slug, photo, folder, prefix):
    """PIL → PNG в папку проекта (имя по содержимому), вернуть относительный путь."""
    digest = hashlib.sha256(str(photo.size).encode() + photo.tobytes()).hexdigest()[:24]
    rel = "%s/%s_%s.png" % (folder, prefix, digest)
    dest = Path(P.project_dir(slug)) / rel
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        temp = dest.with_suffix(".tmp")
        photo.save(temp, format="PNG")
        os.replace(temp, dest)
    return rel


def sync_input_photo(slug, filename, tensor=None):
    """Read only a local ComfyUI input. Keep earlier project files intact."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        hero = pp["hero"]
        rel, name = "", ""
        if filename or tensor is not None:
            photo, name = _photo_from_value(filename if filename else tensor, "hero.png")
            if photo is not None:
                rel = _save_input_png(slug, photo, "hero", "input")
        if (hero.get("image") or "") == rel and bool(hero.get("start_frame")) == bool(rel):
            return pp
        hero.update(image=rel, name=name if rel else "", start_frame=bool(rel), updated=time.time())
        P.invalidate_storyboard(pp, reason="hero changed", stale=True)
        pp = P.save_project(pp)
        board = _load_board(slug)
        scenes = board.get("scenes") or []
        if scenes:
            for i, scene in enumerate(scenes):
                if i == 0 or scene.get("hero_in_frame"):
                    scene.update(frames={}, frame_status={}, frame_seeds={})
                    if i == 0 and rel:
                        scene["hero_in_frame"] = True
                    if not rel and scene.get("prompt", "").startswith("Start from the supplied photograph."):
                        scene["prompt"] = pp["brief"].get("what_clip") or pp["brief"].get("raw") or "The performer"
            pp, _ = _commit(slug, board, invalidate=True, reason="hero changed")
        return pp


def sync_input_frames(slug, images):
    """Сохранить дополнительные кадры «лестницы» (mid1/mid2/last) в проект.

    images: {"mid1": тензор | имя файла в input | None, ...}. None или "" убирает кадр слота.
    Первый кадр хранится в hero (sync_input_photo). Смена кадров сбрасывает утверждение
    раскадровки и помечает её устаревшей.
    """
    if not isinstance(images, dict):
        raise ApiError("bad_request", 400)
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        frames = pp.get("frames")
        if not isinstance(frames, dict):
            frames = P.default_frames_state()
            pp["frames"] = frames
        changed = False
        for slot in FRAME_SLOT_IDS:
            if slot not in images:
                continue
            value = images.get(slot)
            if isinstance(value, str) and not value.strip():
                value = None
            photo, name = _photo_from_value(value, slot + ".png") if value is not None else (None, "")
            rel = _save_input_png(slug, photo, "frames", slot) if photo is not None else ""
            old = frames.get(slot) if isinstance(frames.get(slot), dict) else {}
            if (old.get("image") or "") != rel:
                frames[slot] = {"image": rel, "name": name if rel else ""}
                changed = True
        if not changed:
            return pp
        frames["updated"] = time.time()
        P.invalidate_storyboard(pp, reason="frames changed", stale=True)
        pp = P.save_project(pp)
        board = _load_board(slug)
        if board.get("scenes"):
            pp, _ = _commit(slug, board, invalidate=True, reason="frames changed")
    return pp


def _prepare_hero_src(slug, hero_abs, fmt):
    """Обрезать фото героя под формат и положить в input ComfyUI (для LoadImage)."""
    try:
        import folder_paths
        inp = folder_paths.get_input_directory()
    except Exception:
        inp = ""
    if not inp or not os.path.isdir(inp):
        return ""
    W, H = _base_size(fmt)
    name = _hero_src_name(slug, fmt)
    dst = os.path.join(inp, name)
    try:
        im = Image.open(hero_abs)
        try:
            im = ImageOps.exif_transpose(im)
        except Exception:
            pass
        im = im.convert("RGB")
        im.thumbnail((max(W, H), max(W, H)), Image.LANCZOS)
        im.save(dst, format="PNG")
        return name
    except Exception as e:
        print(TAG, "hero src:", e)
        return ""


def _scene_focus(scene):
    f = scene.get("focus")
    if isinstance(f, (list, tuple)) and len(f) >= 2:
        return [_clamp01(f[0]), _clamp01(f[1])]
    if isinstance(f, dict):
        return [_clamp01(f.get("x")), _clamp01(f.get("y"))]
    return [0.5, 0.42] if (scene.get("hero_in_frame") and scene.get("type") != "scene") else [0.5, 0.5]


def _has_more_gen(ops, n):
    for op in ops[n + 1:]:
        if op.get("op") == "gen":
            return True
    return False


def _frame_seed_for(scene, fmt, board):
    sd = scene.get("frame_seeds") or {}
    try:
        v = int(sd.get(fmt) or 0)
    except (TypeError, ValueError):
        v = 0
    if v > 0:
        return v
    idx = int(scene.get("index") or 0)
    fi = F.FORMAT_ORDER.index(fmt) if fmt in F.FORMAT_ORDER else 0
    return _scene_seed(int(board.get("seed") or 1), idx * 7 + fi * 3 + 1)


def _run_frames_job(slug, job):
    ops = list(job.get("ops") or [])
    error_key, error_text = "", ""
    generated = 0
    t_start = time.time()
    try:
        _frames_dir(slug)
        pp = _load(slug)
        hero_rel = (pp.get("hero") or {}).get("image") or ""
        hero_abs = P.existing_in_project(slug, hero_rel)
        if hero_rel and not hero_abs:
            raise _FramesError("storyboard.image_failed", "Фото героя недоступно. Проверьте LoadImage.")
        hero_names = {}
        for n, op in enumerate(ops):
            if job.get("cancel"):
                raise _JobCancelled()
            pp = _load(slug)
            board = _load_board(slug)
            scenes = board.get("scenes") or []
            sid, fmt, kind = str(op.get("scene_id") or ""), str(op.get("format") or ""), str(op.get("op") or "")
            scene = next((s for s in scenes if str(s.get("id") or "") == sid), None)
            if scene is None:
                job["done_count"] = n + 1
                job["progress"] = round(float(job["done_count"]) / max(1, len(ops)), 4)
                continue
            enabled = _enabled_formats(pp)
            primary = enabled[0]
            job["stage"] = "frame"
            job["scene_id"] = sid
            job["format"] = fmt
            job["op"] = kind
            job["current"] = "%s · %s" % (sid, fmt)
            _persist_job(slug, job)
            rel = _frame_rel(fmt, sid)
            dest = os.path.join(P.project_dir(slug), *rel.split("/"))
            W, H = _base_size(fmt)
            focus = _scene_focus(scene)
            fmts_cfg = (pp.get("settings") or {}).get("formats") or {}
            adapt = str((fmts_cfg.get(fmt) or {}).get("adapt") or "reframe")
            if hero_abs:
                kind = "photo"
                _save_cover(hero_abs, dest, W, H, contain=True)
            elif kind == "photo":
                raise _FramesError("storyboard.image_failed", "LoadImage недоступен.")
            if kind == "reframe":
                src_rel = (scene.get("frames") or {}).get(primary) or ""
                src_abs = P.existing_in_project(slug, src_rel)
                if not src_abs:
                    # основного кадра нет — нарисуем его сейчас
                    kind = "gen"
                    op["op"] = "gen"
                else:
                    _save_cover(src_abs, dest, W, H, focus)
            if kind == "gen":
                prompt = str(scene.get("prompt") or "").strip()
                if not prompt:
                    prompt = _template_prompt(scene, int(scene.get("index") or 0), str(scene.get("type") or "scene"),
                                              bool(scene.get("hero_in_frame")), str(board.get("style") or _TPL_STYLES[0]))
                use_hero = bool(scene.get("hero_in_frame")) and bool(hero_abs)
                if use_hero:
                    if fmt not in hero_names:
                        hero_names[fmt] = _prepare_hero_src(slug, hero_abs, fmt)
                    hero_name = hero_names.get(fmt) or ""
                    if not hero_name:
                        raise _FramesError("storyboard.image_failed", "Не удалось подготовить фото героя.")
                else:
                    hero_name = ""
                _trig = str((((pp.get("render") or {}).get("settings") or {}).get("lora_trigger")) or "").strip()
                if not scene.get("fixed_visual") and _trig and _trig.lower() not in prompt.lower():
                    prompt = _trig + ", " + prompt
                if not scene.get("fixed_visual"):
                    prompt = _enforce_style(pp, prompt)
                edit_prompt = prompt
                if use_hero:
                    edit_prompt = ("Keep the same person from the reference photo (same face, identity, hair and outfit unless explicitly changed). "
                                   "New scene: " + prompt)
                seed = _frame_seed_for(scene, fmt, board)
                keep_loaded = _has_more_gen(ops, n)
                quality = job.get("quality") or _frame_quality(board)
                src = _generate_image(slug, job, sid, fmt, edit_prompt, use_hero, hero_name, seed,
                                      quality, keep_loaded)
                _save_cover(src, dest, W, H, focus)
                try:
                    os.remove(src)
                except OSError:
                    pass
                generated += 1
                scene.setdefault("frame_seeds", {})[fmt] = int(seed)
            if job.get("cancel"):
                raise _JobCancelled()
            scene.setdefault("frames", {})[fmt] = rel
            scene.setdefault("frame_status", {})[fmt] = "done"
            scene["frame_error"] = ""
            with _STATE_LOCK:
                cur_pp = _load(slug)
                cur_board = _load_board(slug)
                for s in cur_board.get("scenes") or []:
                    if str(s.get("id") or "") == sid:
                        s.setdefault("frames", {})[fmt] = rel
                        s.setdefault("frame_status", {})[fmt] = "done"
                        s["frame_error"] = ""
                        if scene.get("frame_seeds"):
                            s.setdefault("frame_seeds", {}).update(scene.get("frame_seeds") or {})
                        break
                cur_board["updated"] = time.time()
                _commit(slug, cur_board, invalidate=True, reason="key frame updated", bump_rev=True)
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
        job["result"] = {"frames": len(ops), "generated": generated,
                         "seconds": round(time.time() - t_start, 1)}
    except _JobCancelled:
        error_key, error_text = "storyboard.cancelled", ""
    except _FramesError as e:
        error_key, error_text = e.key, e.text
        if job.get("cancel"):
            error_key = "storyboard.cancelled"
    except GateError as e:
        error_key = getattr(e, "key", "storyboard.frames_failed")
        if error_key not in MESSAGES:
            error_key = "storyboard.frames_failed"
        error_text = str(e)
    except Exception as e:
        error_key, error_text = "storyboard.frames_failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print(TAG, "storyboard frames job failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            if error_key not in ("storyboard.cancelled",):
                print(TAG, "кадры раскадровки: %s %s" % (error_key, error_text))
            try:
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None:
                        cur["storyboard"]["error"] = error_key
                        cur["storyboard"]["updated"] = time.time()
                        P.save_project(cur)
            except Exception:
                pass
        # подчистить временные обрезанные фото героя из ComfyUI/input (как scene._cleanup_input_temps)
        try:
            import folder_paths as _fp
            _inp = _fp.get_input_directory()
            for _hn in set(str(v) for v in (hero_names or {}).values() if v):
                try:
                    _hp = os.path.join(_inp, _hn)
                    if os.path.isfile(_hp):
                        os.remove(_hp)
                except OSError:
                    pass
        except Exception:
            pass
        if generated:
            _free_comfy()
        try:
            _persist_job(slug, job)
        except Exception:
            pass
        with _STATE_LOCK:
            if _JOBS.get(slug) is job:
                del _JOBS[slug]


def cancel_job(slug):
    """Остановить задачу раскадровки/кадров (флаг + удалить из очереди и прервать)."""
    _load(slug)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is None:
            return job_status(slug)
        live["cancel"] = True
        pid = str(live.get("prompt_id") or "")
        snap = _snapshot_job(live)
    if pid and live.get("kind") == "frames":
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
#  Правка сцен / scene editing
# ---------------------------------------------------------------------------


def _scene_or_error(scenes, scene_id):
    sid = str(scene_id or "").strip()
    for i, s in enumerate(scenes):
        if str(s.get("id") or "") == sid:
            return i, s
    raise ApiError("storyboard.bad_scene", 404, text=bi("storyboard.bad_scene") + ": " + sid)


def update_scene(slug, scene_id=None, patch=None):
    """Поправить поля сцены (тайминг, тип, камера, промпт, ...). Сбрасывает утверждение."""
    if not isinstance(patch, dict):
        patch = {}
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = _load_board(slug)
        scenes = board.get("scenes") or []
        if not scenes:
            raise ApiError("storyboard.empty", 400)
        idx, scene = _scene_or_error(scenes, scene_id)
        dur = float(board.get("duration") or 0.0)
        if "type" in patch:
            t = str(patch.get("type") or "").strip().lower()
            if t not in SCENE_TYPES:
                raise ApiError("bad_request", 400)
            scene["type"] = t
        if "shot" in patch:
            sh = str(patch.get("shot") or "").strip().lower()
            if sh not in SHOTS:
                raise ApiError("bad_request", 400)
            scene["shot"] = sh
        if "camera" in patch:
            cm = str(patch.get("camera") or "").strip().lower()
            if cm not in CAMERA_MOVES:
                raise ApiError("bad_request", 400)
            if cm != scene.get("camera"):
                scene["camera_directive"] = ""
            scene["camera"] = cm
            scene["camera_move"] = CAMERA_MOVES[cm]["prompt"] if cm != "static" else ""
        if "hero_in_frame" in patch:
            scene["hero_in_frame"] = bool(patch.get("hero_in_frame"))
        for key, limit in (("title", 80), ("section", 30), ("text", 2000), ("prompt", 2000), ("motion_prompt", 1800)):
            if key in patch and patch.get(key) is not None:
                if key == "motion_prompt" and str(patch[key]).strip() != scene.get(key):
                    scene["motion_source"] = "manual"
                if key == "prompt" and str(patch[key]).strip() != scene.get(key):
                    scene["opening_pose"] = ""
                scene[key] = str(patch.get(key) or "").strip()[:limit]
        if "focus" in patch:
            scene["focus"] = _norm_focus(patch.get("focus"), str(scene.get("type") or "scene"),
                                         bool(scene.get("hero_in_frame")))
        if ("shot" in patch or "type" in patch) and "lens_mm" not in patch:
            scene["lens_mm"] = LENS_MM.get(str(scene.get("shot") or "medium"), 50)
        if "start" in patch or "end" in patch:
            prev_end = float(scenes[idx - 1]["end"]) if idx > 0 else 0.0
            next_start = float(scenes[idx + 1]["start"]) if idx < len(scenes) - 1 else dur
            try:
                st = float(patch.get("start", scene.get("start", prev_end)))
            except (TypeError, ValueError):
                st = float(scene.get("start", prev_end))
            try:
                en = float(patch.get("end", scene.get("end", next_start)))
            except (TypeError, ValueError):
                en = float(scene.get("end", next_start))
            if idx == 0:
                st = 0.0
            if idx == len(scenes) - 1:
                en = dur
            st = max(prev_end, min(st, max(prev_end, next_start - 0.3)))
            en = max(st + 0.3, min(en, next_start))
            if idx > 0 and st > prev_end:
                scenes[idx - 1]["end"] = round(st, 3)
                scenes[idx - 1]["duration"] = round(max(0.0, st - float(scenes[idx - 1]["start"])), 3)
            if idx < len(scenes) - 1 and en < next_start:
                scenes[idx + 1]["start"] = round(en, 3)
                scenes[idx + 1]["duration"] = round(max(0.0, float(scenes[idx + 1]["end"]) - en), 3)
            scene["start"], scene["end"] = round(st, 3), round(en, 3)
        board = _sanitize_board(slug, board, pp)
        pp, board = _commit(slug, board, invalidate=True, reason="storyboard edited")
    return state_pack(slug, pp, board)


def split_scene(slug, scene_id):
    """Разделить сцену пополам (тайминг, текст по строкам; второй половине — копия промпта)."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = _load_board(slug)
        scenes = board.get("scenes") or []
        if not scenes:
            raise ApiError("storyboard.empty", 400)
        idx, scene = _scene_or_error(scenes, scene_id)
        st, en = float(scene["start"]), float(scene["end"])
        if en - st < 1.0:
            raise ApiError("bad_request", 400, text="Сцена слишком короткая для деления / Scene is too short to split")
        mid = round((st + en) / 2.0, 3)
        new_scene = copy.deepcopy(scene)
        new_scene["id"] = _next_scene_id(scenes)
        new_scene["start"], new_scene["end"] = mid, en
        new_scene["frames"] = {}
        new_scene["frame_status"] = {}
        new_scene["frame_seeds"] = {}
        new_scene["frame_error"] = ""
        lines = [ln for ln in str(scene.get("text") or "").splitlines() if ln.strip()]
        if len(lines) >= 2:
            k = len(lines) // 2
            scene["text"] = "\n".join(lines[:k])
            new_scene["text"] = "\n".join(lines[k:])
        else:
            scene["text"] = str(scene.get("text") or "")
            new_scene["text"] = ""
        scene["end"] = mid
        scenes.insert(idx + 1, new_scene)
        board = _sanitize_board(slug, board, pp)
        pp, board = _commit(slug, board, invalidate=True, reason="storyboard edited")
    return state_pack(slug, pp, board)


def delete_scene(slug, scene_id):
    """Удалить сцену (время переходит соседям, файлы кадров сцены удаляются)."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = _load_board(slug)
        scenes = board.get("scenes") or []
        if not scenes:
            raise ApiError("storyboard.empty", 400)
        idx, scene = _scene_or_error(scenes, scene_id)
        st, en = float(scene["start"]), float(scene["end"])
        for rel in (scene.get("frames") or {}).values():
            p = P.existing_in_project(slug, rel or "")
            if p:
                try:
                    os.remove(p)
                except OSError:
                    pass
        del scenes[idx]
        if scenes:
            if idx > 0 and idx - 1 < len(scenes):
                scenes[idx - 1]["end"] = en
                scenes[idx - 1]["duration"] = round(max(0.0, en - float(scenes[idx - 1]["start"])), 3)
            elif idx == 0:
                scenes[0]["start"] = st
                scenes[0]["duration"] = round(max(0.0, float(scenes[0]["end"]) - st), 3)
        board = _sanitize_board(slug, board, pp)
        pp, board = _commit(slug, board, invalidate=True, reason="storyboard edited")
    return state_pack(slug, pp, board)


def save_board(slug, board=None, style=None, seed=None, frame_quality=None):
    """Сохранить раскадровку: полный JSON (эксперт) или отдельные поля (стиль, seed, качество)."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        cur = _load_board(slug)
        if board is not None:
            if isinstance(board, str):
                try:
                    board = json.loads(board)
                except ValueError:
                    raise ApiError("storyboard.bad_board", 400)
            if not isinstance(board, dict) or not isinstance(board.get("scenes"), list):
                raise ApiError("storyboard.bad_board", 400)
            merged = copy.deepcopy(cur)
            for k in ("style", "seed", "frame_quality", "duration", "song", "note", "source"):
                if k in board:
                    merged[k] = board[k]
            merged["scenes"] = board.get("scenes")
            merged["revision"] = int(cur.get("revision") or 0)
            cur = merged
        if style is not None:
            cur["style"] = str(style or "").strip()[:600]
        if frame_quality is not None:
            q = str(frame_quality or "").strip().upper()
            if q not in FRAME_QUALITIES:
                raise ApiError("bad_request", 400)
            cur["frame_quality"] = q
        if seed is not None and seed != "":
            try:
                v = int(seed)
            except (TypeError, ValueError):
                raise ApiError("bad_request", 400)
            cur["seed"] = max(0, min(MAX_SEED, v))
        cur = _sanitize_board(slug, cur, pp)
        if (cur.get("scenes") or []) and not cur.get("seed"):
            cur["seed"] = _new_seed()
        pp, cur = _commit(slug, cur, invalidate=True, reason="storyboard edited")
    return state_pack(slug, pp, cur)


def set_formats(slug, formats):
    """Обновить набор форматов и адаптацию (reframe|regen). Сбрасывает утверждение."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = P.update_formats(slug, formats)
        board = _load_board(slug)
        if board.get("scenes"):
            board["formats"] = _formats_cfg(pp)
            _persist_board(slug, board)
    return state_pack(slug, pp, board)


# ---------------------------------------------------------------------------
#  Утверждение и сброс / approve and reset
# ---------------------------------------------------------------------------


def approve_pack(slug):
    """Утвердить раскадровку. Нужны сцены и ключевой кадр основного формата у каждой сцены."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        P.require_song_approved(pp)
        board = _load_board(slug)
        scenes = board.get("scenes") or []
        if not scenes:
            raise ApiError("storyboard.empty", 400)
        enabled = _enabled_formats(pp)
        primary = enabled[0]
        missing = []
        for s in scenes:
            rel = (s.get("frames") or {}).get(primary) or ""
            if not (rel and P.existing_in_project(slug, rel)):
                missing.append(str(s.get("id") or ""))
        if missing:
            raise ApiError("storyboard.missing_frames", 400,
                           text=bi("storyboard.missing_frames") + ": " + ", ".join(missing), missing=missing)
        sb = pp["storyboard"]
        sb["status"] = "approved"
        sb["approved_at"] = time.time()
        sb["draft_reason"] = ""
        sb["error"] = ""
        sb["updated"] = time.time()
        sb["revision"] = int(board.get("revision") or sb.get("revision") or 0)
        sb["scenes_count"] = len(scenes)
        sb["duration"] = float(board.get("duration") or 0.0)
        sb["source"] = str(board.get("source") or "")
        sb["style"] = str(board.get("style") or "")
        sb["fingerprint"] = P.song_fingerprint(pp)
        sb["stale"] = False
        sb["stale_reason"] = ""
        sb["frames"] = _representative_frames(slug, scenes, enabled)
        pp = P.save_project(pp)
    return state_pack(slug, pp, board)


def reset_storyboard(slug):
    """Удалить сцены и кадры раскадровки, вернуть паспорт к черновику по умолчанию."""
    with _STATE_LOCK:
        if _own_busy(slug):
            raise ApiError("storyboard.busy", 409)
        pp = _load(slug)
        _clear_frames_dir(slug)
        for p in (_job_path(slug), _job_path(slug)[:-5] + ".bak.json"):
            if os.path.isfile(p):
                try:
                    os.remove(p)
                except OSError:
                    pass
        board = _empty_board(slug)
        P.save_storyboard_file(slug, board)
        pp["storyboard"] = P.default_storyboard_state()
        pp = P.save_project(pp)
    return state_pack(slug, pp, board)
