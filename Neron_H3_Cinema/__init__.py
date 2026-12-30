# -*- coding: utf-8 -*-
"""🎬 Neron H3 Cinema — кино-движок MiniMax H3: короткие блоки с перехлёстом, LoRA качества,
живое превью и плеер латентов (TAEH3), финальный апскейл 2K (RelayVSR). Всё — без токенов."""
from .cinema_engine import NODE_CLASS_MAPPINGS as _A, NODE_DISPLAY_NAME_MAPPINGS as _DA
from .modular import NODE_CLASS_MAPPINGS as _B, NODE_DISPLAY_NAME_MAPPINGS as _DB

NODE_CLASS_MAPPINGS = {**_A, **_B}
NODE_DISPLAY_NAME_MAPPINGS = {**_DA, **_DB}

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
