# -*- coding: utf-8 -*-
"""Шина NERON_CLIP / the NERON_CLIP bus.

RU: Шина — обычный Python dict, который передаётся между пятью нодами
    Neron Music Video. В нём:
      app, v          — метка и версия формата шины (NeronMusicVideo, 1)
      slug            — имя проекта (папка в output/Neron_Music_Video)
      root, project   — абсолютные пути к папке проекта и project.json
      stage           — какая нода собрала шину: song | analyze | storyboard | scene | assemble
      audio           — живой тензор звука в формате ComfyUI AUDIO (dict) или None
      image           — живой тензор кадра (IMAGE, float32 [1,H,W,3]) или None
      video           — живой VIDEO-объект ComfyUI или None
      hero            — живое фото героя (IMAGE) или None
      frames          — живые кадры «лестницы»: dict {first, mid1, mid2, last} (IMAGE или None)
      media           — пути к готовым файлам проекта (только существующие)
      status          — статусы этапов из паспорта
      updated         — время сборки шины
    Тензоры живут только в памяти текущего запуска; на диске — пути в media и
    файлы в папке проекта. Любая нода при отсутствии шины может открыть проект
    с диска по имени (см. passport.find_project).

EN: The bus is a plain Python dict passed between the five Neron Music Video
    nodes: project slug and paths, producing stage, live ComfyUI tensors
    (AUDIO dict, IMAGE tensor, VIDEO object, hero IMAGE, frames dict), existing
    media file paths, and stage statuses from the passport.
"""

import os
import time

from . import APP, BUS_TYPE
from . import passport as P
from .i18n import bi

BUS_FIELDS = ("audio", "image", "video", "hero", "frames")


def is_bus(value):
    """Похоже ли значение на шину Neron Music Video."""
    return isinstance(value, dict) and value.get("app") == APP and isinstance(value.get("slug"), str) and bool(value.get("slug"))


def bus_slug(bus):
    return bus.get("slug") if is_bus(bus) else ""


def _rel_existing(slug, rel):
    return P.existing_in_project(slug, rel or "")


def media_paths(slug, pp):
    """Пути к существующим файлам проекта (для превью и скрытых выходов)."""
    p = P.project_paths(slug)
    song = pp.get("song") or {}
    an = pp.get("analysis") or {}
    sb = pp.get("storyboard") or {}
    rd = pp.get("render") or {}
    hero = pp.get("hero") or {}
    fr = pp.get("frames") or {}
    media = {
        "project": p["project"],
        "song_audio": _rel_existing(slug, song.get("audio_file")),
        "hero": _rel_existing(slug, hero.get("image")),
        "frame_inputs": {
            "first": _rel_existing(slug, hero.get("image")),
            "mid1": _rel_existing(slug, (fr.get("mid1") or {}).get("image")),
            "mid2": _rel_existing(slug, (fr.get("mid2") or {}).get("image")),
            "last": _rel_existing(slug, (fr.get("last") or {}).get("image")),
        },
        "vocals": _rel_existing(slug, an.get("vocals_file")),
        "instrumental": _rel_existing(slug, an.get("instrumental_file")),
        "words": _rel_existing(slug, an.get("words_file")),
        "beats": _rel_existing(slug, an.get("beats_file")),
        "envelope": _rel_existing(slug, an.get("envelope_file")),
        "storyboard": _rel_existing(slug, sb.get("file") or "storyboard/storyboard.json"),
        "frames": {},
        "final": {},
        "drafts": {},
    }
    frames = sb.get("frames")
    if isinstance(frames, dict):
        for fmt, rel in frames.items():
            path = _rel_existing(slug, rel)
            if path:
                media["frames"][str(fmt)] = path
    formats = rd.get("formats")
    if isinstance(formats, dict):
        for fmt, info in formats.items():
            if not isinstance(info, dict):
                continue
            final = _rel_existing(slug, info.get("final_file"))
            draft = _rel_existing(slug, info.get("draft_file"))
            if final:
                media["final"][str(fmt)] = final
            if draft:
                media["drafts"][str(fmt)] = draft
    return media


def status_summary(pp):
    song = pp.get("song") or {}
    an = pp.get("analysis") or {}
    sb = pp.get("storyboard") or {}
    rd = pp.get("render") or {}
    return {
        "song": song.get("status") or "draft",
        "song_approved": P.song_approved(pp),
        "has_song": bool(song.get("audio_file")),
        "analysis": an.get("status") or "none",
        "storyboard": sb.get("status") or "draft",
        "storyboard_approved": P.storyboard_approved(pp),
        "scenes": int(sb.get("scenes_count") or 0),
        "render": rd.get("status") or "none",
    }


def make_bus(slug, stage, audio=None, image=None, video=None, hero=None, frames=None, extra=None):
    """Собрать шину по паспорту проекта и живым значениям."""
    slug = str(slug or "").strip().lower()
    pp = P.load_project(slug)
    if pp is None:
        raise ValueError(bi("project_not_found") + ": " + slug)
    p = P.project_paths(slug)
    bus = {
        "app": APP,
        "v": 1,
        "slug": slug,
        "root": p["dir"],
        "project": p["project"],
        "stage": stage,
        "audio": audio,
        "image": image,
        "video": video,
        "hero": hero,
        "frames": frames,
        "media": media_paths(slug, pp),
        "status": status_summary(pp),
        "updated": time.time(),
    }
    if isinstance(extra, dict):
        for k, v in extra.items():
            if k not in bus:
                bus[k] = v
    return bus


def carry(prev_bus, slug, stage, extra=None, **updates):
    """Продолжить шину: живые тензоры из prev_bus + обновлённые поля.

    updates заменяют одноимённые живые поля (audio/image/video/hero/frames), если
    значение не None; extra добавляет произвольные ключи (не перетирая ядро).
    """
    prev = prev_bus if is_bus(prev_bus) else {}
    fields = {k: prev.get(k) for k in BUS_FIELDS}
    for k in BUS_FIELDS:
        if k in updates and updates[k] is not None:
            fields[k] = updates[k]
    return make_bus(slug, stage, extra=extra, **fields)
