# -*- coding: utf-8 -*-
"""🎬 Neron Animate — оживление фото на Wan Animate 2 (одна нода).

Фото персонажа + видео-донор → персонаж с фото повторяет движение из видео.
Без скелета и извлечения поз: движение берётся из сырых кадров донора (как в официальном шаблоне ComfyUI).
Короткий ролик (до 81 кадра ≈ 3.4 с) — одним проходом; длиннее (до 30 с) — кусками по 81 кадр
с продолжением движения (continue_motion / video_frame_offset / trim_image, как в официальном шаблоне).
Пустой prompt — сцена, фон и одежда как на фото; кнопка «👁 Опиши фото» в панели заполнит prompt по фото.
После генерации кадры остаются в RAM для «✨ Студии» (studio.py + роуты /neron_animate/studio/*): превью «до/после»,
карточки кадров и полировка Clarity (из neron-h3-full-pipeline, если стоит) + сохранение mp4 без перегенерации.
"""
import json
import logging

from comfy_execution.graph import ExecutionBlocker

from . import animate_engine as E
from . import studio

log = logging.getLogger("Neron.Animate")


class NeronAnimate:
    CATEGORY = "Neron/Animate"
    FUNCTION = "generate"
    RETURN_TYPES = ("VIDEO", "IMAGE", "FLOAT")
    RETURN_NAMES = ("video", "frames", "fps")
    OUTPUT_TOOLTIPS = ("Видео после подтверждения в Студии → Save Video. EN: Studio-approved video → Save Video.",
                       "Кадры картинками (IMAGE) для превью/обработки. EN: output frames as IMAGE.",
                       "Частота кадров ролика (как у видео-донора). EN: frame rate of the output clip.")
    DESCRIPTION = ("Оживление фото: фото персонажа + видео-донор → персонаж с фото повторяет движение из видео "
                   "(Wan Animate 2, без извлечения скелета). Пустой prompt — сцена и одежда как на фото; длинные "
                   "ролики — кусками (до 30 с), кнопка «👁 Опиши фото» — локальный vision-капшен. Авто-докачка "
                   "моделей, два режима: стандарт 6 шагов + LoRA и дистилл 10 шагов. Кнопка «✨ Студия»: кадры "
                   "готового ролика в RAM, превью до/после, карточки и полировка Clarity, сохранение без "
                   "перегенерации. EN: photo animation with Wan Animate 2 (empty prompt keeps the photo's scene; "
                   "long clips in chunks; optional photo caption; Studio edits and saves the rendered clip "
                   "without re-rendering).")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                # ---------- ГЛАВНОЕ / MAIN ----------
                "prompt": ("STRING", {"multiline": True, "default": E.PROMPT_DEFAULT,
                           "tooltip": "Пусто — сцена, фон, свет и одежда остаются как на фото (проверено: лучший "
                                      "результат). Непустой текст перезаписывает сцену/образ по описанию — тогда "
                                      "две строки: Character Description (кто в кадре) и Background description "
                                      "(фон и свет), лучше по-английски. Кнопка «👁 Опиши фото» в панели заполнит "
                                      "поле по фото из LoadImage.\n\n"
                                      "EN: empty — the scene, background, light and outfit stay as in the photo "
                                      "(tested: best result). Non-empty text overrides the scene/look with your "
                                      "description (Character Description / Background description, best in "
                                      "English). The «👁 Describe photo» button fills it from the LoadImage photo."}),
                "pose_prompt": ("STRING", {"multiline": True, "default": E.POSE_DEFAULT,
                                "tooltip": "Что происходит: описание движения донора (танец, шаги, жесты, камера). "
                                           "Подсказывает модели, что именно повторять. Лучше по-английски.\n\n"
                                           "EN: what happens — a description of the driving motion (dance, steps, "
                                           "gestures, camera). Best in English."}),
                "seconds": ("FLOAT", {"default": E.DEFAULT_SECONDS, "min": E.MIN_SECONDS, "max": E.MAX_SECONDS,
                            "step": 0.1,
                            "tooltip": "Длительность ролика, с (1–30). До 3.4 с (81 кадр при 24 к/с) — один проход; "
                                       "длиннее — кусками по 81 кадр с продолжением движения (как в официальном "
                                       "шаблоне Wan Animate 2). 5 с ≈ 2 куска ≈ 4 мин, 10 с ≈ 3 куска ≈ 7–8 мин, "
                                       "15 с ≈ 11–12 мин, 20 с ≈ 15 мин (стандарт, 480×848). Если донор короче — "
                                       "берётся вся его длина до «начать с секунды».\n\n"
                                       "EN: clip length in seconds (1–30). Up to 3.4 s (81 frames at 24 fps) — one "
                                       "pass; longer — chunks of 81 frames continuing the motion (same as the "
                                       "official Wan Animate 2 template): 5 s ≈ 2 chunks ≈ 4 min, 10 s ≈ 3 chunks "
                                       "≈ 7–8 min, 15 s ≈ 11–12 min, 20 s ≈ 15 min (standard, 480×848). A shorter "
                                       "donor is used up to its full length after skip_sec."}),
                "size": (E.SIZE_CHOICES, {"default": E.SIZE_CHOICES[0],
                          "tooltip": "Размер кадра. По умолчанию 480×848 — проверено на портретном фото в 16 ГБ VRAM. "
                                     "«Авто по фото» — форма как у фото, короткая сторона 480. «Свой размер» — "
                                     "ширина×высота из ⚙ Эксперт (кратно 16).\n\nEN: frame size. Default 480×848 "
                                     "(tested on a portrait photo, 16 GB VRAM). Auto = photo aspect, short side 480. "
                                     "Custom = width×height from Expert."}),
                "quality": (E.QUALITY_CHOICES, {"default": E.QUALITY_CHOICES[0],
                            "tooltip": "🎯 Стандарт — база Wan Animate 2 + LoRA lightx2v, 6 шагов: быстрее, детали чуть "
                                       "чётче (≈ 2:24 на 81 кадр). ⚡ Дистилл — одна дистиллированная модель, 10 шагов: "
                                       "качество не хуже, но дольше (≈ 3:30–3:45). У каждого режима свои файлы — "
                                       "кнопка «📥 Модели» качает только нужные.\n\nEN: 🎯 Standard — base + lightx2v "
                                       "LoRA, 6 steps (faster, slightly crisper). ⚡ Distill — one distilled model, "
                                       "10 steps (on par quality, slower). Models downloads only what the chosen mode needs."}),
                # ---------- ⚙ ЭКСПЕРТ / EXPERT ----------
                "seed": ("INT", {"default": 42, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                          "tooltip": "Сид (номер варианта). Одинаковый сид + те же входы = тот же ролик.\n\nEN: seed."}),
                "width": ("INT", {"default": 480, "min": 128, "max": 1280, "step": 16,
                          "tooltip": "Ручная ширина — только при размере «🔧 свой размер». Кратно 16.\n\n"
                                     "EN: manual width (only with custom size), multiple of 16."}),
                "height": ("INT", {"default": 848, "min": 128, "max": 1280, "step": 16,
                           "tooltip": "Ручная высота — только при размере «🔧 свой размер». Кратно 16.\n\n"
                                      "EN: manual height (only with custom size), multiple of 16."}),
                "steps": ("INT", {"default": 0, "min": 0, "max": 50, "step": 1,
                          "tooltip": "Шаги сэмплинга. 0 = авто: 6 для стандарта, 10 для дистилла. Меньше — быстрее и "
                                     "грубее, больше — обычно без пользы (lcm).\n\nEN: sampling steps; 0 = auto (6 "
                                     "standard / 10 distill)."}),
                "cfg": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 10.0, "step": 0.1,
                          "tooltip": "CFG. В шаблоне 1.0 (lcm + LoRA почти не реагируют на cfg). Меняй только если "
                                     "понимаешь зачем.\n\nEN: CFG; the template uses 1.0."}),
                "shift": ("FLOAT", {"default": 5.0, "min": 0.0, "max": 20.0, "step": 0.5,
                           "tooltip": "Shift расписания (ModelSamplingSD3). В шаблоне 5.0.\n\nEN: schedule shift "
                                      "(template: 5.0)."}),
                "pose_strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 10.0, "step": 0.05,
                                 "tooltip": "Сила влияния движения донора. 1.0 — как обучено; ниже — слабее "
                                            "повторяет, выше — жёстче. 0.0 не выключает движение полностью.\n\n"
                                            "EN: pose influence strength (1.0 = trained behaviour)."}),
                "pose_start": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.05,
                              "tooltip": "С какого процента шагов подключается движение (0.0 — с самого начала). "
                                         "Вне окна ветка поз пропускается — быстрее.\n\nEN: at which sampling percent "
                                         "the pose influence starts."}),
                "pose_end": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05,
                            "tooltip": "До какого процента шагов работает движение. Например 0.7 — хореография "
                                       "остаётся, а мелкие детали свободнее.\n\nEN: at which sampling percent the pose "
                                       "influence ends."}),
                "ref_strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 10.0, "step": 0.05,
                                "tooltip": "Сила привязки к фото (похожесть/одежда). 1.0 — как обучено; ниже — "
                                           "свободнее, выше — жёстче держит фото.\n\nEN: reference image strength."}),
                "skip_sec": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 600.0, "step": 0.1,
                             "tooltip": "Начать брать движение не с начала донора, а с этой секунды. Удобно выбрать "
                                        "лучший кусок длинного видео.\n\nEN: start reading the driving video from this "
                                        "second."}),
                "keep_audio": ("BOOLEAN", {"default": True,
                              "tooltip": "Приложить звук из видео-донора к результату (обрезается ровно под длину "
                                         "ролика). Модель звук не генерирует — это дорожка донора.\n\nEN: mux the "
                                         "driving video's audio into the result (trimmed to clip length)."}),
                "negative": ("STRING", {"multiline": True, "default": E.NEGATIVE_DEFAULT,
                             "tooltip": "Негативный промпт. По умолчанию — стандартный негатив Wan из официального "
                                        "шаблона; обычно его не трогают.\n\nEN: negative prompt (Wan's standard one)."}),
                "cache_device": (["cpu", "gpu"], {"default": "cpu",
                                 "tooltip": "Где держать кэш поз (активации ветки движения). cpu — в оперативке: "
                                            "безопасно для 16 ГБ VRAM (int8 ≈ 6 ГБ RAM). gpu — быстрее, если "
                                            "влезает в видеопамять.\n\nEN: where to keep the pose cache; cpu is the "
                                            "safe choice for 16 GB VRAM."}),
                "cache_dtype": (["int8", "default", "int4"], {"default": "int8",
                                "tooltip": "Точность кэша поз: int8 — вдвое меньше памяти, чем default (bf16), "
                                           "качество то же; int4 — вчетверо меньше, но может подмыливать.\n\n"
                                           "EN: pose cache precision; int8 halves the RAM vs default."}),
            },
            "optional": {
                "photo": ("IMAGE", {"forceInput": True,
                          "tooltip": "Фото персонажа (LoadImage → photo). Лучше в полный рост и с тем же планом, "
                                     "что у видео-донора (полный рост → полный рост). По этому же фото работает "
                                     "кнопка «👁 Опиши фото».\n\nEN: character photo (LoadImage → photo); match "
                                     "the framing of the driving video. The «👁 Describe photo» button reads it."}),
                "video": ("VIDEO", {"forceInput": True,
                          "tooltip": "Видео-донор с движением (LoadVideo → video). Любой длины — берётся кусок "
                                     "под длительность ролика, начиная с «начать с секунды» (длинный ролик "
                                     "считается кусками по 81 кадр с продолжением движения).\n\nEN: driving video "
                                     "with the motion (LoadVideo → video). Any length — a piece for the clip length "
                                     "is taken from skip_sec (long clips are generated in continuing chunks)."}),
                "color_lock": ("FLOAT", {"default": .85, "min": 0., "max": 1., "step": .05}),
                "expression": ("BOOLEAN", {"default": True}),
                "studio_request": ("STRING", {"default": ""}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def generate(self, prompt, pose_prompt, seconds, size, quality, seed, width, height, steps, cfg, shift,
                 pose_strength, pose_start, pose_end, ref_strength, skip_sec, keep_audio, negative,
                 cache_device, cache_dtype, photo=None, video=None, unique_id=None, color_lock=.85,
                 expression=True, studio_request=""):
        if studio_request:
            frames, fps, audio = studio.for_graph(unique_id, json.loads(studio_request))
            result = E._node("CreateVideo", images=frames, fps=fps, audio=audio)[0]
            return (result, frames, fps)
        _, frames, fps, report, audio = E.generate(
            photo=photo, video=video, prompt=prompt, pose_prompt=pose_prompt, seconds=seconds, size=size,
            quality=quality, seed=seed, width=width, height=height, steps=steps, cfg=cfg, shift=shift,
            pose_strength=pose_strength, pose_start=pose_start, pose_end=pose_end, ref_strength=ref_strength,
            skip_sec=skip_sec, keep_audio=keep_audio, negative=negative, cache_device=cache_device,
            cache_dtype=cache_dtype, color_lock=color_lock, expression=expression)
        for line in report:
            log.info("%s %s", E.TAG, line)
        # Выходы графа открываются только после подтверждения в Студии.
        studio.put(unique_id, frames, fps, audio)
        return {"ui": {"text": ["\n".join(report)]}, "result": (ExecutionBlocker(None),) * 3}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # A cached blocker would leave Studio empty after the user drops the clip.
        return float("nan")


NODE_CLASS_MAPPINGS = {"NeronAnimate": NeronAnimate}
NODE_DISPLAY_NAME_MAPPINGS = {"NeronAnimate": "🎬 Neron Animate / Оживление фото (Wan Animate 2)"}
