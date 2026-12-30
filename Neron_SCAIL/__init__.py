# -*- coding: utf-8 -*-
"""🎭 Neron SCAIL — замена героя в видео на SCAIL-2: фото нового героя + видео-донор → герой с фото
заменяет человека в ролике, фон донора сохраняется. Свой пакет: ни от одной другой папки Neron не
зависит (студия кадров и полировка Clarity по возможности берут ядро из neron-h3-full-pipeline, если
оно уже стоит в ComfyUI)."""
from .node import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS
from . import downloader
from . import studio
from . import caption

downloader.register_routes()
studio.register_routes()
caption.register_routes()

WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
