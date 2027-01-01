# -*- coding: utf-8 -*-
"""Паспорт проекта Neron Music Video / Neron Music Video project passport.

RU: Один проект = одна папка output/Neron_Music_Video/<slug>/:
      project.json            — паспорт (этапы, статусы, пути, настройки, форматы)
      project.bak.json        — копия паспорта перед каждой записью
      song/song.json          — дубли и выбранный вариант песни
      storyboard/storyboard.json — сцены раскадровки и кадры
      analysis/...            — вокал, инструментал, слова, биты, огибающие
      storyboard/frames/...   — ключевые кадры
      render/...              — черновики и финальные ролики
    Запись всегда атомарная (tmp → replace), перед заменой существующий файл
    копируется в *.bak.json. Пустой проект создаётся сразу со всеми подпапками.

EN: One project = one folder output/Neron_Music_Video/<slug>/:
      project.json (passport: stages, statuses, paths, settings, formats),
      project.bak.json (copy before every write), song/song.json,
      storyboard/storyboard.json, analysis/, storyboard/frames/, render/.
    Writes are atomic (tmp → replace) and the previous file is copied to
    *.bak.json first. A new project is created together with its subfolders.
"""

import copy
import hashlib
import json
import os
import re
import shutil
import threading
import time

import folder_paths

from . import APP, PKG_VERSION
from .formats import ADAPT_MODES, FORMAT_ORDER, PRIMARY_FORMAT, default_formats
from .i18n import MESSAGES, ApiError, bi

_LOCK = threading.RLock()

# ---------------------------------------------------------------------------
#  Ошибки этапов / stage gate errors
# ---------------------------------------------------------------------------


class GateError(RuntimeError):
    """Понятная пользователю ошибка этапа (показывается в ComfyUI как есть)."""

    def __init__(self, key, text=None):
        self.key = key if key in MESSAGES else "internal"
        super().__init__(text or (bi(key) if key in MESSAGES else str(key)))


# ---------------------------------------------------------------------------
#  Транслитерация и slug / transliteration and slug
# ---------------------------------------------------------------------------

_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "і": "i", "ї": "yi", "є": "ye", "ґ": "g",
}

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
MAX_NAME = 80
MAX_BRIEF = 12000


def slugify(name, fallback="project"):
    """«Мой клип №1» → «moy-klip-1». Не-латиница, кроме транслита, отбрасывается."""
    s = str(name or "").strip().lower()
    out = []
    for ch in s:
        if ch in _TRANSLIT:
            out.append(_TRANSLIT[ch])
        elif ch.isascii() and ch.isalnum():
            out.append(ch)
        elif ch in "-_ " or ch.isspace():
            out.append("-")
        # остальное (пунктуация, эмодзи, не-латинские письмена) — пропускаем
    s = "".join(out)
    s = re.sub(r"-{2,}", "-", s).strip("-_")
    s = s[:60].strip("-_")
    return s or fallback


def valid_slug(slug):
    return isinstance(slug, str) and bool(_SLUG_RE.match(slug))


# ---------------------------------------------------------------------------
#  Пути / paths
# ---------------------------------------------------------------------------


def output_root():
    """Корень проектов: <output>/Neron_Music_Video (папка создаётся)."""
    root = os.path.join(folder_paths.get_output_directory(), "Neron_Music_Video")
    os.makedirs(root, exist_ok=True)
    return root


def project_dir(slug):
    return os.path.join(output_root(), slug)


def project_paths(slug):
    d = project_dir(slug)
    return {
        "dir": d,
        "project": os.path.join(d, "project.json"),
        "project_bak": os.path.join(d, "project.bak.json"),
        "song": os.path.join(d, "song", "song.json"),
        "storyboard": os.path.join(d, "storyboard", "storyboard.json"),
        "analysis_dir": os.path.join(d, "analysis"),
        "frames_dir": os.path.join(d, "storyboard", "frames"),
        "render_dir": os.path.join(d, "render"),
    }


def backup_path(path):
    """project.json → project.bak.json; storyboard.json → storyboard.bak.json."""
    if path.lower().endswith(".json"):
        return path[:-5] + ".bak.json"
    return path + ".bak"


def abs_in_project(slug, rel, must_exist=False):
    """Безопасный путь внутри папки проекта. Выход за пределы папки запрещён."""
    if not valid_slug(slug):
        raise ValueError(bi("bad_slug"))
    base = os.path.realpath(project_dir(slug))
    raw = str(rel or "").replace("\\", "/").strip()
    if not raw or raw.startswith("/") or ":" in raw:
        raise ValueError(bi("bad_path"))
    parts = [p for p in raw.split("/") if p and p != "."]
    if not parts or any(p == ".." for p in parts):
        raise ValueError(bi("bad_path"))
    path = os.path.realpath(os.path.join(base, *parts))
    try:
        if os.path.commonpath([base, path]) != base:
            raise ValueError(bi("bad_path"))
    except ValueError:
        raise ValueError(bi("bad_path"))
    if must_exist and not os.path.isfile(path):
        raise FileNotFoundError(bi("file_not_found"))
    return path


def existing_in_project(slug, rel):
    """Абсолютный путь к существующему файлу проекта или '' (без исключений)."""
    if not rel:
        return ""
    try:
        p = abs_in_project(slug, rel)
    except ValueError:
        return ""
    return p if os.path.isfile(p) else ""


def safe_under(base, rel, must_exist=True):
    """Путь внутри base по относительному rel (защита от .., абсолютных и дисковых путей)."""
    base_real = os.path.realpath(str(base))
    raw = str(rel or "").replace("\\", "/").strip()
    if not raw or raw.startswith("/") or ":" in raw:
        raise ValueError(bi("bad_path"))
    parts = [p for p in raw.split("/") if p and p != "."]
    if not parts or any(p == ".." for p in parts):
        raise ValueError(bi("bad_path"))
    path = os.path.realpath(os.path.join(base_real, *parts))
    try:
        if os.path.commonpath([base_real, path]) != base_real:
            raise ValueError(bi("bad_path"))
    except ValueError:
        raise ValueError(bi("bad_path"))
    if must_exist and not os.path.isfile(path):
        raise FileNotFoundError(bi("file_not_found"))
    return path


def rel_in_project(slug, abs_path):
    """Абсолютный путь → относительный путь проекта с '/' (ValueError — вне проекта)."""
    base = os.path.realpath(project_dir(slug))
    path = os.path.realpath(str(abs_path))
    if os.path.commonpath([base, path]) != base:
        raise ValueError(bi("bad_path"))
    rel = os.path.relpath(path, base).replace("\\", "/")
    if rel.startswith("../") or rel == "..":
        raise ValueError(bi("bad_path"))
    return rel


# ---------------------------------------------------------------------------
#  Атомарная запись JSON с бэкапом / atomic JSON write with backup
# ---------------------------------------------------------------------------


def read_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data, backup=True):
    """Записать JSON атомарно. Существующий файл сначала копируется в *.bak.json.

    Возвращает True, если файл изменился и был записан; False — если содержимое
    совпадает с уже лежащим на диске (тогда ни записи, ни бэкапа нет).
    """
    text = json.dumps(data, ensure_ascii=False, indent=2)
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    with _LOCK:
        if os.path.isfile(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    old = f.read()
            except OSError:
                old = None
            if old == text:
                return False
            if backup:
                try:
                    shutil.copy2(path, backup_path(path))
                except OSError:
                    pass
        tmp = path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8", newline="\n") as f:
                f.write(text)
                f.flush()
                try:
                    os.fsync(f.fileno())
                except OSError:
                    pass
            # на Windows os.replace может кратко падать (WinError 5), если файл в этот
            # момент читает панель/антивирус/индексатор — повторяем с нарастающей паузой
            last_err = None
            for attempt in range(14):
                try:
                    os.replace(tmp, path)
                    last_err = None
                    break
                except PermissionError as e:
                    last_err = e
                    time.sleep(0.04 + 0.04 * min(attempt, 8))
            if last_err is not None:
                raise last_err
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
    return True


# ---------------------------------------------------------------------------
#  Структура паспорта / passport structure
# ---------------------------------------------------------------------------


def default_song_state():
    return {
        "status": "draft",            # draft | approved
        "mode": "",                   # ai | own — как сделана текущая песня
        "title": "",
        "caption": "",                # описание звука (EN), оно же уходит в ACE
        "lyrics": "",
        "language": "",               # ru | en — язык вокала
        "instrumental": False,
        "engine": "",                 # ace_flash | ace_xl | own
        "seed": None,
        "attempt": 0,                 # номер дубля (take.number)
        "duration": 0.0,
        "audio_file": "",             # относительно папки проекта
        "approved_at": None,
        "approved_take": None,
        "draft_reason": "",
        "updated": None,
    }


def default_analysis_state():
    return {
        "status": "none",             # none | running | done | error
        "stale": False,               # песня изменилась после разбора
        "stale_reason": "",
        "updated": None,
        "started": None,
        "finished": None,
        "duration": 0.0,
        "sample_rate": 0,
        "source_sr": 0,
        "bpm": 0.0,
        "tempo_librosa": 0.0,
        "meter": 0,
        "time_signature": "",
        "key": "",
        "key_note": "",
        "key_mode": "",
        "key_confidence": 0.0,
        "words_source": "",           # mms_fa | whisper | none
        "words_count": 0,
        "lines_count": 0,
        "language": "",
        "language_probability": 0.0,
        "beats_count": 0,
        "downbeats_count": 0,
        "vocals_file": "",
        "instrumental_file": "",
        "words_file": "",
        "beats_file": "",
        "envelope_file": "",
        "summary_file": "",
        "fingerprint": "",            # отпечаток песни (audio_file + номер дубля)
        "steps_requested": [],
        "job_id": "",
        "progress": 0.0,
        "stage": "",
        "engine": {},
        "error": "",
        "error_key": "",
    }


def default_storyboard_state():
    return {
        "status": "draft",            # draft | approved
        "approved_at": None,
        "revision": 0,
        "scenes_count": 0,
        "duration": 0.0,
        "file": "storyboard/storyboard.json",
        "frames": {},                 # формат → относительный путь представительного кадра
        "updated": None,
        "error": "",
        "draft_reason": "",
        "source": "",                 # llm | template | manual
        "style": "",
        "stale": False,               # песня или описание клипа изменились после создания раскадровки
        "stale_reason": "",
        "fingerprint": "",            # отпечаток песни на момент создания/утверждения
    }


def default_render_state():
    return {
        "status": "none",             # none | draft | done | error
        "updated": None,
        "formats": {},                # "16:9" → {status, final_file, draft_file, updated, width, height, ...}
        "scenes": {},                 # scene_id → {fmt: {file, parts, engine, hd, seed, updated}}
        "revision": 0,                # revision раскадровки, под которую отрендерены сцены
        "error": "",
        "settings": {                 # настройки рендера сцен и сборки (M4–M6)
            "engine": "h3", "hd": False, "seed": 0, "clarity": True,
            "clarity_brightness": 0.01, "clarity_contrast": 1.05, "clarity_saturation": 1.06,
            "clarity_sharpness": 0.45, "clarity_gamma": 1.0,
            "clarity_frames": {},         # scene_id → {clarity_*: ...} — покадровые настройки Clarity
            "titles_enabled": False, "titles_mode": "intro", "titles_seconds": 4.0,
            "titles_text": "", "titles_artist": "",
            "motion_lora": "", "motion_lora_strength": 0.0,
            "style_lora": "", "style_lora_strength": 0.0,
            "extra_lora": "", "extra_lora_strength": 0.0,
            "lora_trigger": "",
        },
    }


def default_settings():
    return {
        "vocal_language": "auto",     # auto | ru | en | ...
        "vocal_gender": "auto",
        "song_engine": "ace_flash",   # ace_flash | ace_xl
        "song_seconds": 180.0,        # желаемая длина песни, сек (2–3 минуты)
        "fps": 24,
        "primary_format": PRIMARY_FORMAT,
        "formats": default_formats(),
        "formats_version": 2,         # 2: по умолчанию только основной 16:9 (см. §38 п.4)
        "clip_seconds": 0,            # длина клипа, сек; 0 = вся песня (проблема 12)
        "camera": {"mode": "manual", "move": "static", "angle": "auto", "size": "auto",
                   "lens": "auto", "speed": "auto", "extra": ""},   # камера H3 (словарь автопромптера)
    }


def default_frames_state():
    """Дополнительные кадры «лестницы» (первый кадр живёт в hero)."""
    return {
        "mid1": {"image": "", "name": ""},
        "mid2": {"image": "", "name": ""},
        "last": {"image": "", "name": ""},
        "updated": 0,
    }


def new_passport(slug, title=None):
    now = time.time()
    return {
        "app": APP,
        "version": 1,
        "pkg_version": PKG_VERSION,
        "slug": slug,
        "created": now,
        "updated": now,
        "meta": {"title": (title or slug), "artist": "", "language": ""},
        "brief": {"raw": "", "what_song": "", "how_sounds": "", "what_clip": "", "ref_desc": "", "split_raw": "",
                  "motion_mode": "auto", "motion": ""},
        "hero": {"image": "", "name": "", "notes": ""},
        "frames": default_frames_state(),
        "settings": default_settings(),
        "song": default_song_state(),
        "analysis": default_analysis_state(),
        "storyboard": default_storyboard_state(),
        "render": default_render_state(),
    }


def _merge(default, value):
    """Дополнить загруженный словарь недостающими полями из образца."""
    if isinstance(default, dict):
        out = copy.deepcopy(default)
        if isinstance(value, dict):
            for k, v in value.items():
                out[k] = _merge(default.get(k), v) if k in default else copy.deepcopy(v)
        return out
    if value is None:
        return copy.deepcopy(default)
    return copy.deepcopy(value)


def normalize_passport(pp):
    """Привести паспорт к актуальной структуре (старые проекты не ломаются)."""
    if not isinstance(pp, dict):
        return None
    base = new_passport(str(pp.get("slug") or "project"), title=pp.get("meta", {}).get("title") if isinstance(pp.get("meta"), dict) else None)
    raw_settings = pp.get("settings") if isinstance(pp.get("settings"), dict) else {}
    raw_ver = 0
    try:
        raw_ver = int(raw_settings.get("formats_version") or 0)
    except (TypeError, ValueError):
        raw_ver = 0
    out = _merge(base, pp)
    out["app"] = APP
    # форматы: только известные ключи, с корректными enabled/adapt
    fmts = default_formats()
    old_default = False
    src = (out.get("settings") or {}).get("formats")
    if isinstance(src, dict):
        for key in FORMAT_ORDER:
            val = src.get(key)
            if isinstance(val, dict):
                fmts[key]["enabled"] = bool(val.get("enabled", fmts[key]["enabled"]))
                adapt = str(val.get("adapt") or "reframe")
                fmts[key]["adapt"] = adapt if adapt in ("reframe", "regen") else "reframe"
        # Одноразовая миграция старых проектов: если в паспорте стоял прежний дефолт
        # (16:9 + 9:16 + 1:1, 4:5 выкл., всё reframe) и нет отметки formats_version —
        # оставляем только основной 16:9 (остальные пользователь включит сам).
        old_default = (
            bool(fmts["16:9"]["enabled"]) and bool(fmts["9:16"]["enabled"]) and bool(fmts["1:1"]["enabled"])
            and not bool(fmts["4:5"]["enabled"])
            and all(fmts[k]["adapt"] == "reframe" for k in FORMAT_ORDER)
        )
    if raw_ver < 2 and old_default:
        fmts = default_formats()
    out["settings"]["formats"] = fmts
    out["settings"]["formats_version"] = 2
    try:
        _cs = int(float(out["settings"].get("clip_seconds") or 0))
    except (TypeError, ValueError):
        _cs = 0
    out["settings"]["clip_seconds"] = max(0, min(600, _cs))
    _cam = out["settings"].get("camera") if isinstance(out["settings"].get("camera"), dict) else {}
    out["settings"]["camera"] = {
        "mode": "manual" if str(_cam.get("mode") or "auto").lower() == "manual" else "auto",
        "move": str(_cam.get("move") or "static"), "angle": str(_cam.get("angle") or "eye_level"),
        "size": str(_cam.get("size") or "auto"), "lens": str(_cam.get("lens") or "auto"),
        "speed": str(_cam.get("speed") or "auto"), "extra": str(_cam.get("extra") or "")[:300],
    }
    if out["settings"].get("primary_format") not in FORMAT_ORDER:
        out["settings"]["primary_format"] = PRIMARY_FORMAT
    # кадры «лестницы»: первый кадр хранится в hero, остальные — в frames
    fr_in = pp.get("frames") if isinstance(pp.get("frames"), dict) else {}
    fr_out = default_frames_state()
    for _slot in ("mid1", "mid2", "last"):
        _val = fr_in.get(_slot)
        _ent = _val if isinstance(_val, dict) else ({"image": _val} if isinstance(_val, str) else {})
        fr_out[_slot] = {"image": str(_ent.get("image") or ""), "name": str(_ent.get("name") or "")}
    try:
        fr_out["updated"] = float(fr_in.get("updated") or 0)
    except (TypeError, ValueError):
        fr_out["updated"] = 0
    out["frames"] = fr_out
    if not valid_slug(str(out.get("slug") or "")):
        out["slug"] = slugify(out.get("slug") or out.get("meta", {}).get("title") or "project")
    return out


# ---------------------------------------------------------------------------
#  Файлы этапов / stage files
# ---------------------------------------------------------------------------


def default_song_file(slug):
    return {
        "app": APP,
        "kind": "song",
        "slug": slug,
        "updated": time.time(),
        "takes": [],                  # история дублей: id, number, file, seed, engine, duration, ...
        "current": None,              # выбранный дубль (id)
        "job": None,                  # последняя/идущая задача этапа (снимок для панели)
    }


def default_storyboard_file(slug):
    return {
        "app": APP,
        "kind": "storyboard",
        "slug": slug,
        "revision": 0,
        "updated": time.time(),
        "scenes": [],
        "formats": {},                # адаптация сцен под форматы
    }


def load_song_file(slug):
    data = read_json(project_paths(slug)["song"])
    if not isinstance(data, dict):
        data = default_song_file(slug)
    data.setdefault("app", APP)
    data.setdefault("kind", "song")
    data.setdefault("slug", slug)
    data.setdefault("takes", [])
    return data


def save_song_file(slug, data):
    data = dict(data or {})
    data["app"] = APP
    data["kind"] = "song"
    data["slug"] = slug
    data["updated"] = time.time()
    write_json(project_paths(slug)["song"], data)
    return data


def load_storyboard_file(slug):
    data = read_json(project_paths(slug)["storyboard"])
    if not isinstance(data, dict):
        data = default_storyboard_file(slug)
    data.setdefault("app", APP)
    data.setdefault("kind", "storyboard")
    data.setdefault("slug", slug)
    data.setdefault("scenes", [])
    data.setdefault("formats", {})
    return data


def save_storyboard_file(slug, data):
    data = dict(data or {})
    data["app"] = APP
    data["kind"] = "storyboard"
    data["slug"] = slug
    data["updated"] = time.time()
    write_json(project_paths(slug)["storyboard"], data)
    return data


# ---------------------------------------------------------------------------
#  Проекты: создать / загрузить / сохранить / список / поиск
# ---------------------------------------------------------------------------


def unique_slug(name):
    base = slugify(name)
    candidate = base
    i = 2
    while os.path.exists(project_dir(candidate)):
        candidate = "%s-%d" % (base, i)
        i += 1
    return candidate


def create_project(name, title=None, slug=None):
    """Создать пустой проект со всеми подпапками и файлами этапов."""
    raw = str(name or "").strip()
    if slug is not None:
        if not valid_slug(slug):
            raise ValueError(bi("bad_slug"))
        if os.path.exists(project_dir(slug)):
            raise ValueError(bi("project_exists") + ": " + slug)
    else:
        if not raw:
            raise ValueError(bi("bad_name"))
        raw = raw[:MAX_NAME]
        slug = unique_slug(raw)
    title = (str(title or "").strip() or raw or slug)[:MAX_NAME]
    pp = new_passport(slug, title=title)
    p = project_paths(slug)
    for d in (p["dir"], os.path.join(p["dir"], "song"), p["analysis_dir"], p["frames_dir"], p["render_dir"]):
        os.makedirs(d, exist_ok=True)
    write_json(p["song"], default_song_file(slug))
    write_json(p["storyboard"], default_storyboard_file(slug))
    write_json(p["project"], pp)
    return pp


def load_project(slug):
    """Загрузить и нормализовать паспорт. None — если проекта нет."""
    slug = str(slug or "").strip().lower()
    if not valid_slug(slug):
        return None
    path = project_paths(slug)["project"]
    if not os.path.isfile(path):
        return None
    pp = read_json(path)
    if not isinstance(pp, dict) or pp.get("app") != APP:
        return None
    pp = normalize_passport(pp)
    pp["slug"] = slug
    return pp


def save_project(pp):
    """Сохранить паспорт (атомарно, с бэкапом). Возвращает сохранённый паспорт."""
    if not isinstance(pp, dict):
        raise ValueError(bi("bad_request"))
    slug = str(pp.get("slug") or "").strip().lower()
    if not valid_slug(slug):
        raise ValueError(bi("bad_slug"))
    pp = normalize_passport(pp)
    pp["slug"] = slug
    pp["app"] = APP
    pp["version"] = 1
    pp["pkg_version"] = PKG_VERSION
    pp["updated"] = time.time()
    write_json(project_paths(slug)["project"], pp)
    return pp


def project_summary(pp):
    song = pp.get("song") or {}
    an = pp.get("analysis") or {}
    sb = pp.get("storyboard") or {}
    rd = pp.get("render") or {}
    meta = pp.get("meta") or {}
    return {
        "slug": pp.get("slug") or "",
        "title": meta.get("title") or pp.get("slug") or "",
        "artist": meta.get("artist") or "",
        "created": pp.get("created"),
        "updated": pp.get("updated"),
        "song_status": song.get("status") or "draft",
        "song_title": song.get("title") or "",
        "has_song": bool(song.get("audio_file")),
        "analysis_status": an.get("status") or "none",
        "storyboard_status": sb.get("status") or "draft",
        "scenes_count": int(sb.get("scenes_count") or 0),
        "render_status": rd.get("status") or "none",
        "formats": (pp.get("settings") or {}).get("formats") or {},
    }


def list_projects():
    """Все проекты, свежие сверху."""
    root = output_root()
    items = []
    try:
        names = os.listdir(root)
    except OSError:
        return items
    for name in names:
        if not valid_slug(name):
            continue
        pp = load_project(name)
        if pp is None:
            continue
        s = project_summary(pp)
        s["created"] = s.get("created") or 0
        items.append(s)
    items.sort(key=lambda s: (s.get("updated") or 0), reverse=True)
    return items


def find_project(text):
    """Найти проект по slug, названию или его транслитерации."""
    raw = str(text or "").strip()
    if not raw:
        return None
    low = raw.lower()
    if valid_slug(low):
        pp = load_project(low)
        if pp is not None:
            return pp
    slug = slugify(raw, fallback="")
    if slug:
        pp = load_project(slug)
        if pp is not None:
            return pp
    # по точному названию среди всех проектов
    for item in list_projects():
        if str(item.get("title") or "").strip().lower() == low:
            pp = load_project(item["slug"])
            if pp is not None:
                return pp
    return None


# ---------------------------------------------------------------------------
#  Правки паспорта / passport edits
# ---------------------------------------------------------------------------


def update_meta(slug, title=None, artist=None):
    pp = load_project(slug)
    if pp is None:
        raise ValueError(bi("project_not_found") + ": " + str(slug))
    changed = False
    if title is not None:
        t = str(title).strip()[:MAX_NAME]
        if t and t != pp["meta"].get("title"):
            pp["meta"]["title"] = t
            changed = True
    if artist is not None:
        a = str(artist).strip()[:MAX_NAME]
        if a != pp["meta"].get("artist"):
            pp["meta"]["artist"] = a
            changed = True
    if changed:
        pp = save_project(pp)
    return pp


def update_brief(slug, raw=None, what_song=None, how_sounds=None, what_clip=None, split_raw=None, ref_desc=None,
                 motion_mode=None, motion=None):
    """Обновить бриф. Смена what_clip (описание клипа) или ref_desc (описание референса/канона) сбрасывает утверждение раскадровки.

    split_raw — с какого текста brief.raw разобраны what_song/how_sounds/what_clip
    (если raw изменился, LLM разберёт бриф заново).
    """
    pp = load_project(slug)
    if pp is None:
        raise ValueError(bi("project_not_found") + ": " + str(slug))
    brief = pp["brief"]
    changed = False
    clip_changed = ""
    clip_reason = ""
    if raw is not None:
        val = str(raw)[:MAX_BRIEF]
        if val != brief.get("raw"):
            brief["raw"] = val
            changed = True
    if split_raw is not None:
        val = str(split_raw)[:MAX_BRIEF]
        if val != brief.get("split_raw"):
            brief["split_raw"] = val
            changed = True
    if motion_mode is not None and motion_mode not in ("auto", "guided", "strict"):
        raise ApiError("bad_request", 400)
    if motion is not None and len(str(motion)) > 1500:
        raise ApiError("bad_request", 400)
    for key, val in (("what_song", what_song), ("how_sounds", how_sounds), ("what_clip", what_clip), ("ref_desc", ref_desc),
                     ("motion_mode", motion_mode), ("motion", motion)):
        if val is None:
            continue
        val = str(val)[:MAX_BRIEF]
        if val != brief.get(key):
            brief[key] = val
            if key == "what_clip" and split_raw is None:
                brief["manual_clip"] = bool(val.strip())
            changed = True
            if key in ("what_clip", "ref_desc", "motion_mode", "motion"):
                clip_changed = key
                clip_reason = key + " changed"
    if clip_changed:
        invalidate_storyboard(pp, reason=clip_reason, stale=True)
    if changed:
        pp = save_project(pp)
    return pp


# ---------------------------------------------------------------------------
#  Гейты этапов / stage gates
# ---------------------------------------------------------------------------


def song_approved(pp):
    return bool(pp) and (pp.get("song") or {}).get("status") == "approved"


def storyboard_approved(pp):
    return bool(pp) and (pp.get("storyboard") or {}).get("status") == "approved"


def require_song_approved(pp):
    """Гейт: без утверждённой песни разбор и всё дальше недоступны."""
    if not song_approved(pp):
        raise GateError("gate.song")
    slug = pp.get("slug") or ""
    audio = (pp.get("song") or {}).get("audio_file") or ""
    if not audio or not existing_in_project(slug, audio):
        raise GateError("gate.song_file")


def require_storyboard_approved(pp):
    """Гейт: без утверждённой раскадровки рендер сцен недоступен."""
    if not storyboard_approved(pp):
        raise GateError("gate.storyboard")


def invalidate_storyboard(pp, reason="", stale=False):
    """Сбросить утверждение раскадровки в draft (после правок). True — если сброшено.

    stale=True помечает раскадровку устаревшей (изменилось описание клипа или песня)
    — тогда её лучше пересоздать; на утверждение это не влияет, только предупреждает.
    """
    sb = pp.get("storyboard") or {}
    was = False
    if reason:
        sb["draft_reason"] = str(reason)[:200]
    if sb.get("status") == "approved":
        sb["status"] = "draft"
        sb["approved_at"] = None
        sb["updated"] = time.time()
        was = True
    if stale and int(sb.get("scenes_count") or 0) > 0:
        sb["stale"] = True
        sb["stale_reason"] = str(reason or "changed")[:200]
    return was


def storyboard_stale(pp):
    """True, если раскадровка есть, но песня (или описание клипа) изменились после неё."""
    sb = (pp or {}).get("storyboard") or {}
    if int(sb.get("scenes_count") or 0) <= 0:
        return False
    if sb.get("stale"):
        return True
    fp = sb.get("fingerprint") or ""
    return bool(fp) and fp != song_fingerprint(pp)


def song_fingerprint(pp):
    """Отпечаток песни для свежести разбора: файл, дубль, вокал/язык и текст.

    Разбор зависит не только от звука (Demucs, beat_this), но и от текста
    (MMS_FA выравнивает именно его) и признака «без вокала».
    """
    song = (pp or {}).get("song") or {}
    lyr = str(song.get("lyrics") or "")
    lyr_hash = hashlib.sha1(lyr.encode("utf-8")).hexdigest()[:12]
    raw = "%s|%s|%s|%s|%s" % (
        song.get("audio_file") or "", int(song.get("attempt") or 0),
        1 if song.get("instrumental") else 0, str(song.get("language") or ""), lyr_hash,
    )
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def analysis_stale(pp):
    """True, если готовый разбор сделан для другой песни (или без отпечатка)."""
    an = (pp or {}).get("analysis") or {}
    if an.get("status") != "done":
        return False
    return (an.get("fingerprint") or "") != song_fingerprint(pp)


def invalidate_song(pp, reason=""):
    """Сбросить утверждение песни в draft (после правок текста/звука/нового дубля).

    Готовый разбор при этом не удаляется, но помечается устаревшим (stale).
    """
    song = pp.get("song") or {}
    changed = False
    if song.get("status") == "approved":
        song["status"] = "draft"
        song["approved_at"] = None
        changed = True
    if reason:
        song["draft_reason"] = str(reason)[:200]
    an = pp.get("analysis") or {}
    if an.get("status") == "done":
        if analysis_stale(pp):
            an["stale"] = True
            an["stale_reason"] = str(reason or "song changed")[:200]
        else:
            an["stale"] = False
            an["stale_reason"] = ""
    sb = pp.get("storyboard") or {}
    if int(sb.get("scenes_count") or 0) > 0:
        sb["stale"] = True
        sb["stale_reason"] = str(reason or "song changed")[:200]
        if sb.get("status") == "approved":
            sb["status"] = "draft"
            sb["approved_at"] = None
            sb["updated"] = time.time()
            sb["draft_reason"] = str(reason or "song changed")[:200]
    return changed

# ---------------------------------------------------------------------------
#  Настройки, герой и песня (M1) / settings, hero and song
# ---------------------------------------------------------------------------

ENGINES = ("ace_flash", "ace_xl")
VOCAL_LANGS = ("auto", "ru", "en")
SONG_MIN_SECONDS = 10.0
SONG_MAX_SECONDS = 600.0
MAX_CAPTION = 4000
MAX_LYRICS = 9000
MAX_SEED = 0xFFFFFFFF


def update_settings(slug, song_engine=None, song_seconds=None, vocal_language=None, clip_seconds=None, camera=None,
                    vocal_gender=None, sound_mode=None):
    """Поправить настройки песни в паспорте (движок, длина, язык вокала, длина клипа, камера)."""
    pp = load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
    st = pp["settings"]
    changed = False
    if song_engine is not None:
        val = str(song_engine).strip().lower()
        if val not in ENGINES:
            raise ApiError("bad_request", 400)
        if val != st.get("song_engine"):
            st["song_engine"] = val
            changed = True
    if song_seconds is not None:
        try:
            val = float(song_seconds)
        except (TypeError, ValueError):
            raise ApiError("bad_request", 400)
        val = max(SONG_MIN_SECONDS, min(SONG_MAX_SECONDS, round(val * 25) / 25.0))
        if abs(val - float(st.get("song_seconds") or 0.0)) > 1e-6:
            st["song_seconds"] = val
            changed = True
    if vocal_language is not None:
        val = str(vocal_language).strip().lower()
        if val not in VOCAL_LANGS:
            raise ApiError("bad_request", 400)
        if val != st.get("vocal_language"):
            st["vocal_language"] = val
            changed = True
    for key, value, allowed in (("vocal_gender", vocal_gender, ("auto","male","female")),
                                ("sound_mode", sound_mode, ("song","instrumental","silent"))):
        if value is not None:
            if value not in allowed:
                raise ApiError("bad_request", 400)
            if st.get(key) != value:
                st[key] = value
                changed = True
    if camera is not None and isinstance(camera, dict):
        cur = dict(st.get("camera") or {})
        new = {
            "mode": "manual" if str(camera.get("mode") or cur.get("mode") or "auto").lower() == "manual" else "auto",
            "move": str(camera.get("move") or cur.get("move") or "static")[:40],
            "angle": str(camera.get("angle") or cur.get("angle") or "eye_level")[:40],
            "size": str(camera.get("size") or cur.get("size") or "auto")[:40],
            "lens": str(camera.get("lens") or cur.get("lens") or "auto")[:40],
            "speed": str(camera.get("speed") or cur.get("speed") or "auto")[:40],
            "extra": str(camera.get("extra") or "")[:300],
        }
        if new != cur:
            st["camera"] = new
            st["camera_changed"] = time.time()
            if (pp.get("storyboard") or {}).get("scenes_count"):
                invalidate_storyboard(pp, reason="camera changed", stale=True)
            changed = True
    if clip_seconds is not None:
        try:
            val = int(float(clip_seconds))
        except (TypeError, ValueError):
            raise ApiError("bad_request", 400)
        val = max(0, min(600, val))
        if val != int(st.get("clip_seconds") or 0):
            st["clip_seconds"] = val
            changed = True
            # длина клипа изменилась — раскадровка/сцены больше не соответствуют таймлайну
            if (pp.get("storyboard") or {}).get("scenes_count"):
                invalidate_storyboard(pp, reason="clip length changed", stale=True)
    if changed:
        pp = save_project(pp)
    return pp


def update_formats(slug, formats=None):
    """Поправить форматы клипа: включение и адаптация (reframe | regen).

    formats = {"16:9": {"enabled": true, "adapt": "reframe"}, ...}. Хотя бы один
    формат должен остаться включённым. Смена форматов сбрасывает утверждение
    раскадровки (кадры под новый набор форматов ещё не сделаны).
    """
    pp = load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
    st = pp["settings"]
    fmts = st.get("formats") or default_formats()
    changed = False
    if isinstance(formats, dict):
        for key in FORMAT_ORDER:
            val = formats.get(key)
            if not isinstance(val, dict):
                continue
            if "enabled" in val:
                e = bool(val.get("enabled"))
                if e != bool(fmts[key].get("enabled")):
                    fmts[key]["enabled"] = e
                    changed = True
            if "adapt" in val:
                a = str(val.get("adapt") or "reframe").strip().lower()
                if a not in ADAPT_MODES:
                    raise ApiError("bad_request", 400)
                if a != fmts[key].get("adapt"):
                    fmts[key]["adapt"] = a
                    changed = True
    if not any(bool((fmts.get(k) or {}).get("enabled")) for k in FORMAT_ORDER):
        raise ApiError("storyboard.no_formats", 400)
    # Основной формат — первый включённый (в порядке FORMAT_ORDER). Старый primary
    # больше не навязывается и не включается принудительно: выключил 16:9 — основным
    # становится 9:16 / 1:1 / 4:5, и именно он рисуется и собирается по умолчанию.
    primary = next((k for k in FORMAT_ORDER if (fmts.get(k) or {}).get("enabled")), PRIMARY_FORMAT)
    if st.get("primary_format") != primary:
        st["primary_format"] = primary
        changed = True
    if changed:
        st["formats"] = fmts
        invalidate_storyboard(pp, reason="formats changed")
        pp = save_project(pp)
    return pp


def save_hero(slug, rel, name=None):
    """Запомнить фото героя (путь внутри проекта)."""
    pp = load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
    hero = pp["hero"]
    changed = False
    if hero.get("image") != rel:
        hero["image"] = rel
        changed = True
    if name is not None and hero.get("name") != name:
        hero["name"] = name
        changed = True
    if changed:
        hero["updated"] = time.time()
        pp = save_project(pp)
    return pp


def update_song_draft(slug, title=None, caption=None, lyrics=None, language=None,
                      instrumental=None, seed=None, arrangement=None):
    """Правка полей песни в паспорте. Правка текста/звука/вокала сбрасывает утверждение."""
    pp = load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
    song = pp["song"]
    changed = False
    text_changed = False
    for key, val, limit in (("title", title, 120), ("caption", caption, MAX_CAPTION),
                            ("lyrics", lyrics, MAX_LYRICS), ("language", language, 8)):
        if val is None:
            continue
        val = str(val)[:limit]
        if val != song.get(key):
            song[key] = val
            changed = True
            text_changed = True
    if arrangement is not None:
        song["arrangement"] = arrangement
        changed = True
    elif lyrics is not None and (song.get("arrangement") or {}).get("lyrics") != lyrics:
        song.pop("arrangement", None)
    if instrumental is not None:
        val = bool(instrumental)
        if val != bool(song.get("instrumental")):
            song["instrumental"] = val
            changed = True
            text_changed = True
    if seed is not None:
        try:
            val = max(0, min(MAX_SEED, int(seed)))
        except (TypeError, ValueError):
            raise ApiError("bad_request", 400)
        if val != song.get("seed"):
            song["seed"] = val
            changed = True
    if changed:
        if text_changed:
            invalidate_song(pp, reason="song text changed")
        song["updated"] = time.time()
        pp = save_project(pp)
    return pp


def load_takes(slug):
    return list(load_song_file(slug).get("takes") or [])


def current_take_id(slug, song_file=None):
    sf = song_file or load_song_file(slug)
    return str(sf.get("current") or "")


def find_take(slug, take_id, song_file=None):
    sf = song_file or load_song_file(slug)
    for t in sf.get("takes") or []:
        if isinstance(t, dict) and t.get("id") == take_id:
            return t
    return None


def next_take_number(slug):
    nums = [int(t.get("number") or 0) for t in load_takes(slug) if isinstance(t, dict)]
    return (max(nums) + 1) if nums else 1


def _take_track_fields(take):
    own = bool(take.get("own"))
    return {
        "mode": "own" if own else "ai",
        "engine": take.get("engine") or ("own" if own else ""),
        "seed": take.get("seed"),
        "attempt": int(take.get("number") or 0),
        "duration": float(take.get("duration") or 0.0),
        "audio_file": take.get("file") or "",
        "title": take.get("title") or "",
        "caption": take.get("caption") or "",
        "lyrics": take.get("lyrics") or "",
        "arrangement": take.get("arrangement") or {},
        "language": take.get("language") or "",
        "instrumental": bool(take.get("instrumental")),
    }


def register_take(slug, take):
    """Добавить дубль в song.json, сделать его текущим и обновить паспорт.

    Новый дубль сбрасывает утверждение песни (статус → draft).
    """
    if not valid_slug(slug):
        raise ApiError("bad_slug", 400)
    take = dict(take or {})
    take.setdefault("number", next_take_number(slug))
    take.setdefault("id", "t%02d" % int(take["number"]))
    with _LOCK:
        sf = load_song_file(slug)
        takes = [t for t in (sf.get("takes") or [])
                 if not (isinstance(t, dict) and t.get("id") == take["id"])]
        takes.append(take)
        takes.sort(key=lambda t: int(t.get("number") or 0))
        sf["takes"] = takes
        sf["current"] = take["id"]
        save_song_file(slug, sf)
        pp = load_project(slug)
        if pp is None:
            raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
        song = pp["song"]
        song.update(_take_track_fields(take))
        invalidate_song(pp, reason="new take")
        song["updated"] = time.time()
        pp = save_project(pp)
    return pp, sf


def select_take(slug, take_id):
    """Сделать дубль текущим: его поля (текст, звук, seed, файл) переходят в паспорт."""
    with _LOCK:
        sf = load_song_file(slug)
        take = None
        for t in sf.get("takes") or []:
            if isinstance(t, dict) and t.get("id") == take_id:
                take = t
                break
        if take is None:
            raise ApiError("song.bad_take", 404)
        sf["current"] = take_id
        save_song_file(slug, sf)
        pp = load_project(slug)
        if pp is None:
            raise ApiError("project_not_found", 404)
        song = pp["song"]
        song.update(_take_track_fields(take))
        invalidate_song(pp, reason="take switched")
        song["updated"] = time.time()
        pp = save_project(pp)
    return pp, sf


def delete_take(slug, take_id):
    """Удалить дубль песни из проекта (запись в song.json + файл дубля).
    Если удалён текущий дубль — текущим становится последний оставшийся (или песня очищается без дублей);
    утверждение песни сбрасывается, если удалён утверждённый/текущий дубль."""
    take_id = str(take_id or "").strip()
    if not valid_slug(slug):
        raise ApiError("bad_slug", 400)
    if not take_id:
        raise ApiError("bad_request", 400)
    with _LOCK:
        sf = load_song_file(slug)
        takes = [t for t in (sf.get("takes") or []) if isinstance(t, dict)]
        victim = next((t for t in takes if str(t.get("id") or "") == take_id), None)
        if victim is None:
            raise ApiError("song.bad_take", 404)
        remaining = [t for t in takes if str(t.get("id") or "") != take_id]
        was_current = str(sf.get("current") or "") == take_id
        rel_del = str(victim.get("file") or "").replace("\\", "/").strip()
        used_by_other = any(str(t.get("file") or "").replace("\\", "/").strip() == rel_del for t in remaining)
        # удалить файл дубля (только внутри папки проекта)
        if rel_del and not used_by_other:
            try:
                fpath = abs_in_project(slug, rel_del)
                if os.path.isfile(fpath):
                    os.remove(fpath)
            except Exception:
                pass
        remaining.sort(key=lambda t: int(t.get("number") or 0))
        sf["takes"] = remaining
        pp = load_project(slug)
        if pp is None:
            raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + str(slug))
        song = pp["song"]
        if was_current:
            if remaining:
                nxt = remaining[-1]
                sf["current"] = str(nxt.get("id") or "")
                song.update(_take_track_fields(nxt))
                song["approved_at"] = None
                song["approved_take"] = None
                invalidate_song(pp, reason="take deleted")
                song["updated"] = time.time()
            else:
                sf["current"] = ""
                # оставляем текстовый черновик (title/caption/lyrics/language/instrumental), чистим всё, что относится к дублю
                song.update({
                    "status": "draft", "mode": "", "engine": "", "seed": None, "attempt": 0,
                    "duration": 0.0, "audio_file": "", "approved_at": None, "approved_take": None,
                    "draft_reason": "take deleted", "updated": time.time(),
                })
                invalidate_song(pp, reason="take deleted")
        else:
            if str(song.get("approved_take") or "") == take_id:
                song["approved_at"] = None
                song["approved_take"] = None
                invalidate_song(pp, reason="take deleted")
            elif song.get("approved_take") and not any(str(t.get("id") or "") == str(song.get("approved_take")) for t in remaining):
                song["approved_at"] = None
                song["approved_take"] = None
                invalidate_song(pp, reason="take deleted")
        save_song_file(slug, sf)
        pp = save_project(pp)
    return pp, sf


def approve_song(slug, take_id=None):
    """Утвердить текущий (или указанный) дубль. Без файла песни — ошибка song.no_take."""
    with _LOCK:
        if take_id:
            pp, _sf = select_take(slug, take_id)
        else:
            pp = load_project(slug)
        if pp is None:
            raise ApiError("project_not_found", 404)
        song = pp["song"]
        audio = song.get("audio_file") or ""
        if not audio or not existing_in_project(slug, audio):
            raise ApiError("song.no_take", 400)
        sf = load_song_file(slug)
        song["status"] = "approved"
        song["approved_at"] = time.time()
        song["approved_take"] = sf.get("current") or None
        song["draft_reason"] = ""
        song["updated"] = time.time()
        pp = save_project(pp)
    return pp
