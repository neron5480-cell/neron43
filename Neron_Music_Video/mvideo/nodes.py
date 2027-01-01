# -*- coding: utf-8 -*-
"""Пять нод Neron Music Video на шине NERON_CLIP / the five Neron Music Video nodes.

RU: В обычном режиме у каждой ноды виден только выход `bus`; экспертные выходы
    (audio/path, слова/биты, кадры, видео) прячет панель (web/mvideo_core.js) и
    показывает в режиме «⚙ Эксперт». Индексы и порядок выходов на сервере —
    источник истины; фронтенд их не переставляет.
    Гейты: «Разбор песни» и всё дальше требуют song.status=approved;
    «Сцена» и «Сборка» дополнительно требуют storyboard.status=approved.

EN: In normal mode only the `bus` output is visible; expert outputs are hidden
    by the panel and revealed in Expert mode. Server output order is the source
    of truth. Gates: Analysis and everything downstream need song.status=approved;
    Scene and Assembly additionally need storyboard.status=approved.
"""

import hashlib
import json
import os

from . import (
    APP,
    BUS_TYPE,
    FRAMES_TYPE,
    STAGE_ANALYZE,
    STAGE_ASSEMBLE,
    STAGE_SCENE,
    STAGE_SONG,
    STAGE_STORYBOARD,
)
from . import bus as B
from . import passport as P
from .i18n import bi

CATEGORY = "Neron/Music Video"


def _state(raw):
    """Прочитать скрытый виджет state (JSON-строка) в dict."""
    if isinstance(raw, dict):
        return dict(raw)
    if not isinstance(raw, str) or not raw.strip():
        return {}
    try:
        val = json.loads(raw)
    except ValueError:
        return {}
    return val if isinstance(val, dict) else {}


def _resolve(state, bus_in, create=False):
    """Определить проект: шина важнее панели; без шины — проект из панели.

    create=True (нода «Песня»): если проекта ещё нет, создать его по имени из
    панели. Остальные ноды проект только открывают.
    """
    st = _state(state)
    if B.is_bus(bus_in):
        slug = bus_in.get("slug") or ""
        pp = P.load_project(slug)
        if pp is None:
            raise P.GateError(bi("project_not_found") + ": " + slug)
        return slug, pp, st
    slug = str(st.get("slug") or "").strip().lower()
    if slug:
        pp = P.load_project(slug)
        if pp is None:
            if create:
                pp = P.create_project(slug)
                slug = pp["slug"]
            else:
                raise P.GateError(bi("project_not_found") + ": " + slug)
        return slug, pp, st
    if create:
        name = str(st.get("name") or st.get("project_name") or "my-song").strip() or "my-song"
        pp = P.create_project(name)
        return pp["slug"], pp, st
    raise P.GateError(bi("no_project"))


def _rel_file(slug, rel):
    return P.existing_in_project(slug, rel or "")


def _stored_frames(slug, pp):
    """Сохранённые в проекте кадры «лестницы» → {first, mid1, mid2, last}: IMAGE или None."""
    out = {"first": None, "mid1": None, "mid2": None, "last": None}
    hero_rel = (pp.get("hero") or {}).get("image") or ""
    fr = pp.get("frames") or {}
    rels = {
        "first": hero_rel,
        "mid1": (fr.get("mid1") or {}).get("image") or "",
        "mid2": (fr.get("mid2") or {}).get("image") or "",
        "last": (fr.get("last") or {}).get("image") or "",
    }
    try:
        from . import media as M
    except Exception as e:  # pragma: no cover
        print("[Neron MV] кадры недоступны:", e)
        return out
    for slot, rel in rels.items():
        path = _rel_file(slug, rel)
        if not path:
            continue
        try:
            out[slot] = M.load_image_tensor(path)
        except Exception as e:
            print("[Neron MV] не удалось прочитать кадр %s:" % slot, e)
    return out


# ---------------------------------------------------------------------------
#  🖼 Кадры «лестницы» / frame ladder bundle node
# ---------------------------------------------------------------------------

FRAME_NONE = "— нет / none —"
FRAME_WIDGET_SLOTS = (
    ("first_image", "first"),
    ("mid_image_1", "mid1"),
    ("mid_image_2", "mid2"),
    ("last_image", "last"),
)


def _frames_input_files():
    try:
        import folder_paths
        d = folder_paths.get_input_directory()
        files = [f for f in os.listdir(d) if os.path.isfile(os.path.join(d, f))]
        try:
            files = folder_paths.filter_files_content_types(files, ["image"])
        except Exception:
            files = [f for f in files if f.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"))]
        return sorted(files)
    except Exception:
        return []


def _frames_input_path(name):
    if not name or name == FRAME_NONE:
        return None
    try:
        import folder_paths
        p = folder_paths.get_annotated_filepath(name)
        return p if p and os.path.isfile(p) else None
    except Exception:
        return None


def _load_frames_tensor(name):
    """Файл из input → IMAGE [1, H, W, 3] (поворот по EXIF, RGB)."""
    p = _frames_input_path(name)
    if p is None:
        return None
    try:
        import numpy as np
        import torch
        from PIL import Image, ImageOps
        with Image.open(p) as im:
            im = ImageOps.exif_transpose(im).convert("RGB")
            arr = np.asarray(im).astype(np.float32) / 255.0
        return torch.from_numpy(arr)[None, ...]
    except Exception as e:
        print("[Neron MV] не удалось прочитать кадр:", e)
        return None


class NeronMusicFrames:
    """🖼 Кадры — четыре окна ролика (первый, промежуточный 1, промежуточный 2,
    последний) в одной ноде; один провод `frames` уходит в «Песню».

    Картинки любого размера и формы: движок сам приводит их к формату ролика.
    Входов-проводов нет — всё загружается прямо в ноде.
    """

    CATEGORY = CATEGORY
    FUNCTION = "make"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        files = [FRAME_NONE] + _frames_input_files()
        tips = {
            "first_image": "Первый кадр — начало ролика; он же фото героя и образец внешности во всех сценах.\n\n"
                           "EN: Opening frame; also the hero photo and appearance reference in every scene.",
            "mid_image_1": "Промежуточный кадр 1 — что появится по ходу клипа (место, герой, предмет).\n\n"
                           "EN: Middle picture 1 — what appears during the clip.",
            "mid_image_2": "Промежуточный кадр 2 — ещё одна остановка по сюжету.\n\n"
                           "EN: Middle picture 2 — another story beat.",
            "last_image": "Последний кадр — чем клип закончится. Лучше та же сцена и ракурс.\n\n"
                          "EN: Last frame — how the clip ends; same scene and angle works best.",
        }
        return {"required": {w: (files, {"default": FRAME_NONE, "tooltip": tips[w]}) for w, _ in FRAME_WIDGET_SLOTS}}

    @classmethod
    def VALIDATE_INPUTS(cls, first_image=FRAME_NONE, mid_image_1=FRAME_NONE, mid_image_2=FRAME_NONE,
                        last_image=FRAME_NONE, **kw):
        # Файла из чужой схемы может не быть — окно просто пустое, не красная ошибка
        return True

    @classmethod
    def IS_CHANGED(cls, first_image=FRAME_NONE, mid_image_1=FRAME_NONE, mid_image_2=FRAME_NONE,
                   last_image=FRAME_NONE, **kw):
        h = hashlib.sha256()
        for name in (first_image, mid_image_1, mid_image_2, last_image):
            p = _frames_input_path(name)
            h.update(str(name).encode("utf-8"))
            if p:
                try:
                    st = os.stat(p)
                    h.update(("%d:%d" % (st.st_size, st.st_mtime_ns)).encode())
                except OSError:
                    pass
        return h.hexdigest()

    RETURN_TYPES = (FRAMES_TYPE,)
    RETURN_NAMES = ("frames",)
    OUTPUT_TOOLTIPS = (
        "Пучок кадров {first, mid1, mid2, last} для входа frames ноды «Песня» / "
        "Frames bundle {first, mid1, mid2, last} for the Song node's frames input",
    )
    DESCRIPTION = (
        "Neron Music Video · Кадры: первый, два промежуточных и последний кадр «лестницы» "
        "в одной ноде — загрузка прямо в окна, один провод в «🎵 Песню». / "
        "Frame ladder: first, two middle and last frame in one node, one wire into Song."
    )

    def make(self, first_image=FRAME_NONE, mid_image_1=FRAME_NONE, mid_image_2=FRAME_NONE,
             last_image=FRAME_NONE):
        names = {"first_image": first_image, "mid_image_1": mid_image_1,
                 "mid_image_2": mid_image_2, "last_image": last_image}
        got, lost = {}, []
        for widget, slot in FRAME_WIDGET_SLOTS:
            img = _load_frames_tensor(names[widget])
            if img is None and names[widget] and names[widget] != FRAME_NONE:
                lost.append(names[widget])
            got[slot] = img
        bundle = {"first": got["first"], "mid1": got["mid1"], "mid2": got["mid2"], "last": got["last"]}
        labels = {"first": "первый", "mid1": "промеж. 1", "mid2": "промеж. 2", "last": "последний"}
        parts = []
        for _, slot in FRAME_WIDGET_SLOTS:
            t = got[slot]
            if t is not None:
                parts.append("%s %d×%d" % (labels[slot], int(t.shape[2]), int(t.shape[1])))
        text = " · ".join(parts) if parts else "кадров нет / no frames"
        if lost:
            text += " · ⚠ нет файла / missing: " + ", ".join(lost)
        return {"ui": {"text": [text]}, "result": (bundle,)}


class NeronMusicSong:
    """🎵 Песня — бриф, текст, звук, дубли и утверждение песни."""

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True     # каждая нода может быть концом цепочки: Queue работает и без нод после неё

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # статусы и файлы проекта меняются в обход графа (кнопки панели, HTTP),
        # поэтому всегда пересчитываем; тяжёлые этапы в M2+ получат отпечаток паспорта
        return float("NaN")
    RETURN_TYPES = (BUS_TYPE, "AUDIO", "STRING")
    RETURN_NAMES = ("bus", "audio", "path")
    OUTPUT_TOOLTIPS = (
        "Шина проекта NERON_CLIP для следующих нод / NERON_CLIP project bus",
        "Звук песни (эксперт) / Song audio (expert)",
        "Путь к файлу песни (эксперт) / Song file path (expert)",
    )
    DESCRIPTION = (
        "Neron Music Video · Песня: опишите песню словами, придумайте текст и звук, "
        "создайте дубли и утвердите лучший. Создаёт проект в output/Neron_Music_Video. "
        "Кадры «лестницы» приходят с шины frames (нода «Кадры») или с прямых входов в Эксперте. "
        "/ Song step: describe the song, write lyrics and sound, make takes, approve the best."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": {
                "hero": ("IMAGE", {
                    "tooltip": "Первый кадр (экспертный пин, виден если подключён). Обычно не нужен: "
                               "подключите ноду «Кадры» к входу frames / First frame pin (expert); "
                               "normally use the Frames node via the frames input.",
                }),
                "frames": (FRAMES_TYPE, {
                    "forceInput": True,
                    "tooltip": "Шина кадров «лестницы» от ноды «🖼 Кадры»: первый, промежуточный 1, "
                               "промежуточный 2, последний / Frame ladder bundle from the Frames node.",
                }),
                "mid_frame_1": ("IMAGE", {
                    "tooltip": "Промежуточный кадр 1 напрямую (эксперт). Главнее шины frames для своего слота / "
                               "Middle frame 1 pin (expert), wins over the frames input for its slot.",
                }),
                "mid_frame_2": ("IMAGE", {
                    "tooltip": "Промежуточный кадр 2 напрямую (эксперт). Главнее шины frames для своего слота / "
                               "Middle frame 2 pin (expert), wins over the frames input for its slot.",
                }),
                "last_frame": ("IMAGE", {
                    "tooltip": "Последний кадр напрямую (эксперт). Главнее шины frames для своего слота / "
                               "Last frame pin (expert), wins over the frames input for its slot.",
                }),
            },
        }

    def run(self, state="{}", hero=None, frames=None, mid_frame_1=None, mid_frame_2=None, last_frame=None):
        slug, pp, _st = _resolve(state, None, create=True)
        # Черновик брифа из панели (если проект только что создан по Queue) — сохраняем в паспорт
        draft = str((_st or {}).get("briefDraft") or "").strip()
        if draft and not str((pp.get("brief") or {}).get("raw") or "").strip():
            try:
                pp = P.update_brief(slug, raw=draft)
            except Exception as e:
                print("[Neron MV] не удалось сохранить черновик брифа:", e)
        # Кадры «лестницы»: прямой пин главнее шины frames для своего слота.
        # Первый кадр — это фото героя (hero в паспорте), его используют раскадровка и сцены.
        from . import storyboard as SB
        bus_frames = frames if isinstance(frames, dict) else None
        first = hero if hero is not None else (bus_frames.get("first") if bus_frames else None)
        if first is not None or (pp.get("hero") or {}).get("start_frame"):
            pp = SB.sync_input_photo(slug, "", tensor=first)
        updates = {}
        for key, pin in (("mid1", mid_frame_1), ("mid2", mid_frame_2), ("last", last_frame)):
            if pin is not None:
                updates[key] = pin
            elif bus_frames is not None:
                updates[key] = bus_frames.get(key)
        if updates:
            pp = SB.sync_input_frames(slug, updates)
        frames_live = _stored_frames(slug, pp)
        song = pp.get("song") or {}
        path = _rel_file(slug, song.get("audio_file"))
        audio = None
        if path:
            try:
                from . import media as M
                audio = M.load_audio_tensor(path)
            except Exception as e:
                print("[Neron MV] не удалось прочитать файл песни:", e)
        bus = B.make_bus(slug, STAGE_SONG, audio=audio, hero=frames_live.get("first"),
                         frames=frames_live, image=None)
        return (bus, audio, path)


class NeronMusicAnalyze:
    """🔎 Разбор песни — вокал/инструментал, слова, биты, огибающие."""

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True     # каждая нода может быть концом цепочки: Queue работает и без нод после неё

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # статусы и файлы проекта меняются в обход графа (кнопки панели, HTTP),
        # поэтому всегда пересчитываем; тяжёлые этапы в M2+ получат отпечаток паспорта
        return float("NaN")
    RETURN_TYPES = (BUS_TYPE, "AUDIO", "AUDIO", "STRING", "STRING")
    RETURN_NAMES = ("bus", "vocals", "instrumental", "words", "beats")
    OUTPUT_TOOLTIPS = (
        "Шина проекта NERON_CLIP / NERON_CLIP project bus",
        "Вокал (эксперт) / Vocals (expert)",
        "Инструментал (эксперт) / Instrumental (expert)",
        "Файл слов с таймингами (эксперт) / Timed words file (expert)",
        "Файл битов (эксперт) / Beats file (expert)",
    )
    DESCRIPTION = (
        "Neron Music Video · Разбор песни: Demucs (вокал/инструментал), MMS_FA или "
        "faster-whisper (слова и тайминги), beat_this (биты), librosa (огибающие). "
        "Требует утверждённую песню. / Song analysis: stems, timed words, beats, envelopes."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": {
                "bus": (BUS_TYPE, {"forceInput": True}),
            },
        }

    def run(self, state="{}", bus=None):
        slug, pp, _st = _resolve(state, bus)
        P.require_song_approved(pp)
        from . import analysis as A
        from . import media as M
        # Готовый и свежий разбор — берём как есть; устаревший/отсутствующий — запускаем
        # и дожидаемся (ошибка шага всплывёт понятным GateError в очереди ComfyUI).
        st = A.run_sync(slug)
        pp = st.get("project") or P.load_project(slug) or pp
        an = pp.get("analysis") or {}
        out = B.carry(bus, slug, STAGE_ANALYZE)
        vocals = instrumental = None
        vp = _rel_file(slug, an.get("vocals_file"))
        ip = _rel_file(slug, an.get("instrumental_file"))
        if vp:
            try:
                vocals = M.load_audio_tensor(vp)
            except Exception as e:
                print("[Neron MV] не удалось прочитать вокал:", e)
        if ip:
            try:
                instrumental = M.load_audio_tensor(ip)
            except Exception as e:
                print("[Neron MV] не удалось прочитать инструментал:", e)
        words = _rel_file(slug, an.get("words_file"))
        beats = _rel_file(slug, an.get("beats_file"))
        return (out, vocals, instrumental, words, beats)


class NeronMusicStoryboard:
    """🎬 Раскадровка — сцены, промпты и ключевые кадры в форматах."""

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True     # каждая нода может быть концом цепочки: Queue работает и без нод после неё

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # статусы и файлы проекта меняются в обход графа (кнопки панели, HTTP),
        # поэтому всегда пересчитываем; тяжёлые этапы в M2+ получат отпечаток паспорта
        return float("NaN")
    RETURN_TYPES = (BUS_TYPE, "IMAGE", "STRING")
    RETURN_NAMES = ("bus", "frames", "board")
    OUTPUT_TOOLTIPS = (
        "Шина проекта NERON_CLIP / NERON_CLIP project bus",
        "Ключевой кадр (эксперт) / Key frame (expert)",
        "Файл раскадровки storyboard.json (эксперт) / Storyboard file (expert)",
    )
    DESCRIPTION = (
        "Neron Music Video · Раскадровка: делит песню на сцены по смыслу и музыке, "
        "пишет промпты и генерирует ключевые кадры по фото героя. Требует утверждённую "
        "песню. / Storyboard: scenes, prompts and key frames from the hero photo."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": {
                "bus": (BUS_TYPE, {"forceInput": True}),
            },
        }

    def run(self, state="{}", bus=None):
        slug, pp, _st = _resolve(state, bus)
        P.require_song_approved(pp)
        from . import storyboard as SB
        from . import media as M
        # Если сцен ещё нет — придумываем раскадровку (LLM или шаблон), как «Разбор»
        # сам запускает разбор. Кадры и утверждение — в панели (пауза пользователя).
        st = SB.ensure_planned(slug)
        pp = st.get("project") or P.load_project(slug) or pp
        board_data = st.get("board") or {}
        sb = pp.get("storyboard") or {}
        out = B.carry(bus, slug, STAGE_STORYBOARD)
        board = _rel_file(slug, "storyboard/storyboard.json")
        primary = (pp.get("settings") or {}).get("primary_format") or "16:9"
        image = out.get("image")
        rel = (sb.get("frames") or {}).get(primary) or ""
        if not rel:
            fr = sb.get("frames") or {}
            rel = next(iter(fr.values()), "")
        if not rel and isinstance(board_data, dict):
            for sc in board_data.get("scenes") or []:
                rel2 = (sc.get("frames") or {}).get(primary) or ""
                if rel2:
                    rel = rel2
                    break
        if rel:
            ip = _rel_file(slug, rel)
            if ip:
                try:
                    image = M.load_image_tensor(ip)
                except Exception as e:
                    print("[Neron MV] не удалось прочитать ключевой кадр:", e)
        return (out, image, board)


class NeronMusicScene:
    """🎥 Сцена — липсинк, поющая или сюжетная сцена."""

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True     # каждая нода может быть концом цепочки: Queue работает и без нод после неё

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # статусы и файлы проекта меняются в обход графа (кнопки панели, HTTP),
        # поэтому всегда пересчитываем; тяжёлые этапы в M2+ получат отпечаток паспорта
        return float("NaN")
    RETURN_TYPES = (BUS_TYPE, "VIDEO", "STRING")
    RETURN_NAMES = ("bus", "video", "path")
    OUTPUT_TOOLTIPS = (
        "Шина проекта NERON_CLIP / NERON_CLIP project bus",
        "Видео сцены (эксперт) / Scene video (expert)",
        "Путь к файлу сцены (эксперт) / Scene file path (expert)",
    )
    DESCRIPTION = (
        "Neron Music Video · Сцена: липсинк по окну вокала (H3 ref2va, статика, крупный "
        "план), поющая или сюжетная сцена (H3 fl2va / LTX), «✨ Студия» как в Animate/SCAIL. "
        "Требует утверждённые песню и раскадровку. / Scene step: lip-sync, singing or story scene."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": {
                "bus": (BUS_TYPE, {"forceInput": True}),
            },
        }

    def run(self, state="{}", bus=None):
        slug, pp, _st = _resolve(state, bus)
        P.require_song_approved(pp)
        P.require_storyboard_approved(pp)
        from . import scene as SC
        # Сцены рендерятся по утверждённой раскадровке: недостающие — сами (H3),
        # уже готовые — берутся с диска (как «Разбор» и «Раскадровка»).
        st = SC.run_sync(slug)
        pp = st.get("project") or P.load_project(slug) or pp
        out = B.carry(bus, slug, STAGE_SCENE)
        primary = st.get("primary_format") or "16:9"
        renders = (pp.get("render") or {}).get("scenes") or {}
        path = ""
        order = [primary] + [f for f in (st.get("enabled_formats") or []) if f != primary]
        for fmt in order:
            for sid, fmts in (renders.items() if isinstance(renders, dict) else []):
                ent = (fmts or {}).get(fmt) if isinstance(fmts, dict) else None
                if isinstance(ent, dict):
                    rels = ent.get("parts") or []
                    if rels:
                        p = _rel_file(slug, rels[0])
                        if p:
                            path = p
                            break
            if path:
                break
        video = out.get("video")
        return (out, video, path)


class NeronMusicAssemble:
    """🎞 Сборка клипа — HD, RelayVSR ×2, Clarity и форматы 16:9, 9:16, 1:1, 4:5."""

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True     # каждая нода может быть концом цепочки: Queue работает и без нод после неё

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # статусы и файлы проекта меняются в обход графа (кнопки панели, HTTP),
        # поэтому всегда пересчитываем; тяжёлые этапы в M2+ получат отпечаток паспорта
        return float("NaN")
    RETURN_TYPES = (BUS_TYPE, "VIDEO", "STRING")
    RETURN_NAMES = ("bus", "video", "path")
    OUTPUT_TOOLTIPS = (
        "Шина проекта NERON_CLIP / NERON_CLIP project bus",
        "Финальный клип (эксперт) / Final clip (expert)",
        "Путь к финальному клипу (эксперт) / Final clip file (expert)",
    )
    DESCRIPTION = (
        "Neron Music Video · Сборка клипа: сцены + песня, финал RelayVSR ×2, Clarity, "
        "экспорт в 16:9, 9:16, 1:1 и 4:5. Требует утверждённые песню и раскадровку. "
        "/ Clip assembly: scenes + song, RelayVSR ×2, Clarity, export in every format."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "state": ("STRING", {"default": "{}", "multiline": False}),
            },
            "optional": {
                "bus": (BUS_TYPE, {"forceInput": True}),
            },
        }

    def run(self, state="{}", bus=None):
        slug, pp, _st = _resolve(state, bus)
        P.require_song_approved(pp)
        P.require_storyboard_approved(pp)
        from . import assemble as AS
        # Сборка как конец цепочки: доснять недостающие сцены и собрать финалы
        # включённых форматов (черновики и отдельные форматы — из панели).
        st = AS.run_sync(slug, quality="final")
        pp = st.get("project") or P.load_project(slug) or pp
        out = B.carry(bus, slug, STAGE_ASSEMBLE)
        primary = st.get("primary_format") or "16:9"
        fmts = (pp.get("render") or {}).get("formats") or {}
        rel = ""
        ent = fmts.get(primary) if isinstance(fmts.get(primary), dict) else {}
        if ent.get("final_file") and _rel_file(slug, ent.get("final_file")):
            rel = ent["final_file"]
        if not rel:
            for f in st.get("formats") or []:
                if f.get("final_exists") and f.get("final_file"):
                    rel = f["final_file"]
                    break
        path = _rel_file(slug, rel) if rel else ""
        video = out.get("video")
        return (out, video, path)


class NeronMusicMonitor:
    """🛰 Монитор процессов — независимая нода-наблюдатель (без проводов).

    RU: Слушает все процессы ComfyUI и Neron Music Video: какой проект загружен,
        какой этап идёт, что делает ComfyUI прямо сейчас (узел, шаг сэмплера),
        сколько идёт по времени и сколько осталось, очередь, VRAM/RAM, журнал.
        Необязательный вход bus просто привязывает монитор к проекту с шины;
        без него монитор сам берёт активный или самый свежий проект.
    EN: Watches every ComfyUI / Neron Music Video process: the loaded project, the
        active stage, the running ComfyUI node and sampler step, elapsed / ETA,
        queue, VRAM/RAM, event log. Optional bus input pins the monitor to the bus
        project; without it the monitor auto-picks the active or latest project.
    """

    CATEGORY = CATEGORY
    FUNCTION = "run"
    OUTPUT_NODE = True

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float("NaN")

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("summary",)
    OUTPUT_TOOLTIPS = ("Сводка монитора в JSON (эксперт) / Monitor summary as JSON (expert)",)
    DESCRIPTION = (
        "Neron Music Video · Монитор процессов: что загружено, какой этап идёт, что "
        "делает ComfyUI сейчас (узел, шаг, прогресс, время), очередь, VRAM/RAM, журнал. "
        "Работает без проводов; вход bus необязателен. / Process monitor: what is loaded, "
        "active stage, running node/step/progress/time, queue, VRAM/RAM, event log."
    )

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {},
            "optional": {
                "bus": ("*", {
                    "forceInput": True,
                    "tooltip": "Необязательно: шина проекта NERON_CLIP (или любой dict с slug) — "
                               "монитор покажет именно этот проект / Optional project bus to pin the project",
                }),
            },
        }

    def run(self, bus=None):
        from . import monitor as MON
        slug = ""
        if B.is_bus(bus):
            slug = str(bus.get("slug") or "")
        data = MON.collect(slug or None)
        return (json.dumps(data, ensure_ascii=False),)


NODE_CLASS_MAPPINGS = {
    "NeronMusicFrames": NeronMusicFrames,
    "NeronMusicSong": NeronMusicSong,
    "NeronMusicAnalyze": NeronMusicAnalyze,
    "NeronMusicStoryboard": NeronMusicStoryboard,
    "NeronMusicScene": NeronMusicScene,
    "NeronMusicAssemble": NeronMusicAssemble,
    "NeronMusicMonitor": NeronMusicMonitor,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "NeronMusicFrames": "🖼 Neron Music · Кадры / Frames",
    "NeronMusicSong": "🎵 Neron Music · Песня / Song",
    "NeronMusicAnalyze": "🔎 Neron Music · Разбор песни / Song Analysis",
    "NeronMusicStoryboard": "🎬 Neron Music · Раскадровка / Storyboard",
    "NeronMusicScene": "🎥 Neron Music · Сцена / Scene",
    "NeronMusicAssemble": "🎞 Neron Music · Сборка клипа / Clip Assembly",
    "NeronMusicMonitor": "🛰 Neron Music · Монитор процессов / Process Monitor",
}
