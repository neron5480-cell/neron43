# -*- coding: utf-8 -*-
# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Cinema
"""🎬 Neron H3 Cinema — кино-движок MiniMax H3: короткие блоки с перехлёстом, LoRA качества,
живое превью и плеер латентов (TAEH3), финальный апскейл 2K (RelayVSR). Всё — без токенов."""
from .cinema_engine import NODE_CLASS_MAPPINGS as _A, NODE_DISPLAY_NAME_MAPPINGS as _DA
from .modular import NODE_CLASS_MAPPINGS as _B, NODE_DISPLAY_NAME_MAPPINGS as _DB

NODE_CLASS_MAPPINGS = {**_A, **_B}
NODE_DISPLAY_NAME_MAPPINGS = {**_DA, **_DB}

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
