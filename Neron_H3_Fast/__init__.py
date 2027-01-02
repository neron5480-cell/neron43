# -*- coding: utf-8 -*-
# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Fast
"""⚡ Neron H3 Fast — быстрый движок MiniMax H3: промпт (+ кадр) → видео со звуком.
Одна нода, без обвязки: только генерация. / Fast MiniMax H3 engine: generation only."""
from .fast_engine import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
