# -*- coding: utf-8 -*-
# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_Music_Video
"""
🎬 Neron Music Video — песня по описанию → клип 2–3 минуты.

RU: Отдельный локальный пакет: ни от одной другой папки Neron не зависит.
    Пять нод на общей шине NERON_CLIP:
      🎵 Песня (NeronMusicSong)          — бриф, текст, звук, дубли, «Принять песню»
      🔎 Разбор песни (NeronMusicAnalyze) — вокал/инструментал, слова, биты, огибающие
      🎬 Раскадровка (NeronMusicStoryboard) — сцены, промпты, ключевые кадры
      🎥 Сцена (NeronMusicScene)         — липсинк / поющая / сюжетная сцена
      🎞 Сборка клипа (NeronMusicAssemble) — финальный клип и форматы 16:9, 9:16, 1:1, 4:5
    Состояние проекта — output/Neron_Music_Video/<slug>/project.json (+ бэкап перед
    каждой записью), медиа и song.json, storyboard.json — в подпапках проекта.
EN: A standalone local package: it does not depend on any other Neron folder.
    Five nodes on one shared NERON_CLIP bus (Song → Analysis → Storyboard → Scene →
    Clip assembly). Project state lives in output/Neron_Music_Video/<slug>/, with a
    backup before every write and media / song.json / storyboard.json in subfolders.
"""
from .mvideo import nodes, routes

try:
    routes.register()
except Exception as _e:  # pragma: no cover - сервер без PromptServer (юнит-тесты)
    import logging
    logging.getLogger("Neron.MusicVideo").warning("routes not registered: %s", _e)

NODE_CLASS_MAPPINGS = dict(nodes.NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS = dict(nodes.NODE_DISPLAY_NAME_MAPPINGS)

WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
