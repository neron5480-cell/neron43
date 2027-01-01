# -*- coding: utf-8 -*-
"""Форматы кадра Neron Music Video / Frame formats for Neron Music Video.

RU: Песня и тайминги общие для всех форматов. Здесь только размеры кадра:
    «база» — для генерации сцен, «финал» — после RelayVSR ×2.
EN: One song and one set of timings for every format. This module only holds
    frame sizes: the "base" used for scene generation and the "final" size
    after RelayVSR ×2.
"""

FORMATS = {
    "16:9": {
        "aspect": "16:9",
        "base": (1344, 768),
        "final": (2688, 1536),
        "label_ru": "16:9 · горизонтальный",
        "label_en": "16:9 · landscape",
    },
    "9:16": {
        "aspect": "9:16",
        "base": (768, 1344),
        "final": (1536, 2688),
        "label_ru": "9:16 · вертикальный",
        "label_en": "9:16 · vertical",
    },
    "1:1": {
        "aspect": "1:1",
        "base": (1024, 1024),
        "final": (2048, 2048),
        "label_ru": "1:1 · квадрат",
        "label_en": "1:1 · square",
    },
    "4:5": {
        "aspect": "4:5",
        "base": (896, 1120),
        "final": (1792, 2240),
        "label_ru": "4:5 · портрет для ленты",
        "label_en": "4:5 · feed portrait",
    },
}

FORMAT_ORDER = ("16:9", "9:16", "1:1", "4:5")
PRIMARY_FORMAT = "16:9"
# По умолчанию — только основной 16:9; остальные форматы пользователь включает сам (проблема 4 из §38).
DEFAULT_ENABLED = ("16:9",)
ADAPT_MODES = ("reframe", "regen")


def default_formats():
    """Настройки форматов по умолчанию для паспорта проекта."""
    return {key: {"enabled": key in DEFAULT_ENABLED, "adapt": "reframe"} for key in FORMAT_ORDER}


def formats_public():
    """Список форматов для интерфейса и API (JSON-безопасный)."""
    out = []
    for key in FORMAT_ORDER:
        item = FORMATS[key]
        out.append({
            "id": key,
            "aspect": item["aspect"],
            "base": list(item["base"]),
            "final": list(item["final"]),
            "label_ru": item["label_ru"],
            "label_en": item["label_en"],
            "enabled_default": key in DEFAULT_ENABLED,
            "primary": key == PRIMARY_FORMAT,
        })
    return out
