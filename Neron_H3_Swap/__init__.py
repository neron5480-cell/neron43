# -*- coding: utf-8 -*-
# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Swap
"""🎭 Neron H3 Замена героя / Hero Swap — тот же клип, другой человек (MiniMax H3 Ref2VA + SAM 3.1).
Свой пакет: ни от одной другой папки Neron не зависит."""
from . import downloader, node, studio

downloader.register_routes()
studio.register_routes()

NODE_CLASS_MAPPINGS = dict(node.NODE_CLASS_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS = dict(node.NODE_DISPLAY_NAME_MAPPINGS)
WEB_DIRECTORY = "./web"
__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
