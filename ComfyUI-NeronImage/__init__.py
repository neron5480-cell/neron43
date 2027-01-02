# -*- coding: utf-8 -*-
# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/ComfyUI-NeronImage
"""🖼 Neron Image — картинка по тексту на Krea 2 (официальные модели Comfy-Org) с автопромтером.
Свой пакет: ни от одной другой папки Neron не зависит."""
from . import downloader, node, theme_node

downloader.register_routes()

NODE_CLASS_MAPPINGS = dict(node.NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS = dict(node.NODE_DISPLAY_NAME_MAPPINGS)
# Тема вшита в сам процесс: отдельный пакет Neron Theme не нужен.
NODE_CLASS_MAPPINGS.update(theme_node.NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS.update(theme_node.NODE_DISPLAY_NAME_MAPPINGS)
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
