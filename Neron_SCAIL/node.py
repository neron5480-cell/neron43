# -*- coding: utf-8 -*-
"""🎭 Neron SCAIL — замена героя в видео на SCAIL-2 (одна нода).

Фото нового героя + видео-донор → герой с фото заменяет человека в ролике, фон, поза и свет донора
сохраняются (replacement mode SCAIL-2). Маски SAM3.1 строятся по тексту (кто в доноре и кто на фото),
цветные маски — SCAIL2ColoredMask. Короткий ролик (до 81 кадра ≈ 3.4 с при 24 к/с) — одним проходом;
длиннее (до 30 с) — кусками по 81 кадр с перекрытием 5 кадров (previous_frames), сдвигом позы на 76
кадров и ColorTransfer хвоста к прошлому куску (как в официальном шаблоне ComfyUI SCAIL-2).
После генерации кадры остаются в RAM для «✨ Студии» (studio.py + роуты /neron_scail/studio/*):
превью «до/после», карточки кадров и полировка Clarity (из neron-h3-full-pipeline, если стоит)
+ сохранение mp4 без перегенерации.
"""
import json
import logging

from comfy_execution.graph import ExecutionBlocker

from . import scail_engine as E
from . import studio

log = logging.getLogger("Neron.SCAIL")


class NeronSCAIL:
    CATEGORY = "Neron/SCAIL"
    FUNCTION = "generate"
    RETURN_TYPES = ("VIDEO", "IMAGE", "FLOAT")
    RETURN_NAMES = ("video", "frames", "fps")
    OUTPUT_TOOLTIPS = ("Видео после подтверждения в Студии → Save Video. EN: Studio-approved video → Save Video.",
                       "Кадры картинками (IMAGE) для превью/обработки. EN: output frames as IMAGE.",
                       "Частота кадров ролика (как у видео-донора). EN: frame rate of the output clip.")
    DESCRIPTION = ("Замена героя в видео: фото нового героя + видео-донор → герой с фото заменяет человека в "
                   "ролике, фон донора сохраняется (SCAIL-2 replacement mode, маски SAM3.1 по тексту). Промпт "
                   "описывает итоговое видео и важен для фона: пустой prompt в режиме замены движок описывает сам по "
                   "фото и донору (Qwen3.5-9B, только GPU), кнопка «✨ Заполнить сцену» — вручную; пожелание в "
                   "мини-поле «кот танцует вместо девушки» склеивается со сценой. Длинные ролики — "
                   "кусками до 30 с, режимы Турбо (int8, 6 шагов) и Максимум (fp16, 40 шагов), LoRA DPO и Relight. "
                   "Авто-докачка моделей. Кнопка «✨ Студия»: кадры готового ролика в RAM, превью до/после, карточки "
                   "и полировка Clarity, сохранение без перегенерации. EN: in-video character replacement with "
                   "SCAIL-2 (SAM3.1 text masks; the prompt describes the output video and is auto-filled when empty; "
                   "long clips in chunks; Turbo int8 6-step and Maximum fp16 40-step; DPO + relight LoRAs; Studio "
                   "edits and saves the rendered clip without re-rendering).")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                # ---------- ГЛАВНОЕ / MAIN ----------
                "prompt": ("STRING", {"multiline": True, "default": E.PROMPT_DEFAULT,
                           "tooltip": "Описание ИТОГОВОГО видео (не инструкция): кто теперь в кадре, во что одет, "
                                      "что делает и ЧТО ВОКРУГ (фон и свет донора!). Лучше по-английски и подробно — "
                                      "SCAIL-2 обучен на длинных описаниях; с пустым промптом он часто тянет фон с фото "
                                      "героя вместо фона донора. Пусто + включено авто-описание — движок сам опишет "
                                      "сцену по фото и донору (Qwen3.5, если есть llama-server и модель в models/LLM). "
                                      "Кнопка «✨ Заполнить сцену» в панели заполняет поле вручную; пожелание в мини-поле "
                                      "«idea» («кот танцует вместо девушки») движок сам переведёт и склеит со сценой. Например: «A young woman "
                                      "with red hair in a yellow raincoat is walking along a rainy street holding a "
                                      "black umbrella.»\n\n"
                                      "EN: describe the OUTPUT video itself (who is in the frame now, outfit, actions "
                                      "and WHAT IS AROUND — the donor background), best in detailed English. An empty "
                                      "prompt often makes SCAIL-2 copy the photo background; with auto-describe on, the "
                                      "engine fills it from the photo and donor (Qwen3.5 if available)."}),
                "seconds": ("FLOAT", {"default": E.DEFAULT_SECONDS, "min": E.MIN_SECONDS, "max": E.MAX_SECONDS,
                            "step": 0.1,
                            "tooltip": "Длительность ролика, с (1–30). До 3.4 с (81 кадр при 24 к/с) — один проход; "
                                       "длиннее — кусками по 81 кадр с перекрытием 5 кадров и привязкой к прошлому "
                                       "куску (как в официальном шаблоне SCAIL-2). Если донор короче — берётся вся "
                                       "его длина после «начать с секунды».\n\n"
                                       "EN: clip length in seconds (1–30). Up to 3.4 s (81 frames at 24 fps) — one "
                                       "pass; longer — chunks of 81 frames with 5-frame overlap continuing from the "
                                       "previous chunk. A shorter donor is used up to its full length."}),
                "size": (E.SIZE_CHOICES, {"default": E.SIZE_CHOICES[0],
                          "tooltip": "Размер кадра (кратно 32). «Авто по донору» — форма как у видео донора, короткая "
                                     "сторона 512 (512p) или 704 (704p, детальнее и тяжелее). Готовые 512×896 / "
                                     "896×512 — как в официальном шаблоне; 704×1280 / 1280×704 — 704p. «Свой "
                                     "размер» — ширина×высота из панели (кратно 32).\n\nEN: frame size (multiple of "
                                     "32). Auto = donor aspect, short side 512 or 704. Presets match the official "
                                     "template; Custom = width×height from the panel."}),
                "quality": (E.QUALITY_CHOICES, {"default": E.QUALITY_CHOICES[0],
                            "tooltip": "⚡ Турбо — база SCAIL-2 int8 + LoRA lightx2v 0.8 и DPO 1.0 (+ relight 1.0, "
                                       "если не выключить): 6 шагов, cfg 1.0 (как официальный шаблон Int8). "
                                       "🎯 Максимум — база fp16 + DPO (+ relight), 40 шагов, cfg 5.0, без дистилла: "
                                       "точнее, но в разы дольше. У каждого режима свои файлы — кнопка «📥 Модели» "
                                       "качает только нужные.\n\nEN: ⚡ Turbo — int8 base + lightx2v 0.8 and DPO 1.0 "
                                       "(+ relight 1.0 unless turned off), 6 steps, cfg 1.0 (official Int8 template). "
                                       "🎯 Maximum — fp16 base + DPO (+ relight), 40 steps, cfg 5.0, no distill: more "
                                       "accurate, much slower."}),
                # ---------- ⚙ ЭКСПЕРТ / EXPERT ----------
                "seed": ("INT", {"default": 42, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                          "tooltip": "Сид (номер варианта). Одинаковый сид + те же входы = тот же ролик.\n\nEN: seed."}),
                "width": ("INT", {"default": 896, "min": 128, "max": 1536, "step": 32,
                          "tooltip": "Ручная ширина — только при размере «🔧 свой размер». Кратно 32.\n\n"
                                     "EN: manual width (custom size only), multiple of 32."}),
                "height": ("INT", {"default": 512, "min": 128, "max": 1536, "step": 32,
                           "tooltip": "Ручная высота — только при размере «🔧 свой размер». Кратно 32.\n\n"
                                      "EN: manual height (custom size only), multiple of 32."}),
                "steps": ("INT", {"default": 0, "min": 0, "max": 80, "step": 1,
                          "tooltip": "Шаги сэмплинга. 0 = авто: 6 для Турбо, 40 для Максимума.\n\nEN: sampling steps; "
                                     "0 = auto (6 turbo / 40 max)."}),
                "cfg": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 20.0, "step": 0.1,
                          "tooltip": "CFG. 0 = авто: 1.0 для Турбо, 5.0 для Максимума (как в официальном шаблоне). "
                                     "Меняй только если понимаешь зачем.\n\nEN: CFG; 0 = auto (1.0 turbo / 5.0 max)."}),
                "shift": ("FLOAT", {"default": 5.0, "min": 0.0, "max": 20.0, "step": 0.5,
                           "tooltip": "Shift расписания (ModelSamplingSD3). В официальном шаблоне ComfyUI 5.0.\n\n"
                                      "EN: schedule shift (template: 5.0)."}),
                "pose_strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 10.0, "step": 0.05,
                                 "tooltip": "Сила влияния движения и позы донора. 1.0 — как обучено; ниже — "
                                            "свободнее, выше — жёстче.\n\nEN: pose influence strength (1.0 = trained)."}),
                "pose_start": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.05,
                              "tooltip": "С какого процента шагов подключается поза (0.0 — с самого начала).\n\n"
                                         "EN: at which sampling percent the pose conditioning starts."}),
                "pose_end": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05,
                            "tooltip": "До какого процента шагов работает поза (1.0 — до конца).\n\nEN: at which "
                                       "sampling percent the pose conditioning ends."}),
                "dpo_lora": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 2.0, "step": 0.05,
                             "tooltip": "Сила DPO LoRA (кисти, лицо, синхрон губ и глаз). 1.0 — как в шаблоне; "
                                        "0 — выключить.\n\nEN: DPO LoRA strength (hands, face, lip/eye sync); 1.0 "
                                        "in the template, 0 = off."}),
                "relight_lora": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 2.0, "step": 0.05,
                                 "tooltip": "Сила Relight LoRA — вписывает героя в свет и тени донора (только "
                                            "режим замены). В официальном шаблоне ComfyUI этой LoRA нет (там только "
                                            "DPO + lightx2v); 1.0 — по README модели для замены героя, 0 — выключить "
                                            "(как в шаблоне).\n\nEN: Relight LoRA strength (blends the hero into the "
                                            "donor's lighting, replacement mode only). The official ComfyUI template "
                                            "does not use it (DPO + lightx2v only); 1.0 — per the model README for "
                                            "replacement, 0 = off (as in the template)."}),
                "skip_sec": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 600.0, "step": 0.1,
                             "tooltip": "Начать брать донора не с начала, а с этой секунды — выбрать лучший кусок "
                                        "длинного видео.\n\nEN: start reading the driving video from this second."}),
                "keep_audio": ("BOOLEAN", {"default": True,
                              "tooltip": "Приложить звук из видео-донора к результату (обрезается ровно под длину "
                                         "ролика). Модель звук не генерирует — это дорожка донора.\n\nEN: mux the "
                                         "driving video's audio into the result (trimmed to clip length)."}),
                "negative": ("STRING", {"multiline": True, "default": E.NEGATIVE_DEFAULT,
                             "tooltip": "Негативный промпт. В официальном шаблоне SCAIL-2 пустой — обычно его не "
                                        "трогают.\n\nEN: negative prompt (empty in the official SCAIL-2 template)."}),
                "sam3_video_object": ("STRING", {"default": "human",
                                      "tooltip": "Кого заменяем в видео-доноре: текст для SAM3. «human», «man», "
                                                 "«woman», «girl»… Если в кадре несколько людей — уточни («man in "
                                                 "blue jacket») и при необходимости выбери индекс в object_indices.\n\n"
                                                 "EN: SAM3 text for the person to replace in the driving video "
                                                 "(human, man, woman, girl…)."}),
                "sam3_image_object": ("STRING", {"default": "human",
                                      "tooltip": "Кто на фото нового героя: текст для SAM3. «human», «girl», «man»… "
                                                 "По этой маске герой вырезается с фото и вписывается в ролик.\n\n"
                                                 "EN: SAM3 text for the hero on the reference photo (human, girl, "
                                                 "man…)."}),
                "object_indices": ("STRING", {"default": "",
                                   "tooltip": "Необязательно: какие объекты брать, через запятую (например «0» или "
                                              "«0,2»; пусто — все). Пригодится, если SAM3 нашёл лишних людей.\n\n"
                                              "EN: optional comma-separated object indices (e.g. 0 or 0,2; empty = all)."}),
                "sort_by": (E.SORT_CHOICES, {"default": "left_to_right",
                            "tooltip": "Как назначать цвета объектам (одинаково для донора и фото): left_to_right — "
                                       "левый получает синий; area — самый большой; none — порядок SAM3. Цвета "
                                       "жёстко зашиты в обучение SCAIL-2.\n\nEN: palette order for tracked objects: "
                                       "left_to_right (default), area or SAM3 order (none)."}),
                "replacement": ("BOOLEAN", {"default": True,
                              "tooltip": "Вкл — замена героя (фон донора сохраняется, маска донора на белом, фото на "
                                         "чёрном). Выкл — анимация фото (референс танцует как донор, фон чёрный).\n\n"
                                         "EN: on = character replacement (default), off = photo animation."}),
            },
            "optional": {
                "photo": ("IMAGE", {"forceInput": True,
                          "tooltip": "Фото нового героя (LoadImage → photo). Лучше в полный рост и с тем же планом, "
                                     "что у донора. Можно батч из нескольких ракурсов — SCAIL-2 поддерживает "
                                     "мульти-референс (первое фото главное).\n\nEN: new hero photo (LoadImage → "
                                     "photo); match the donor framing. A batch adds extra reference views."}),
                "video": ("VIDEO", {"forceInput": True,
                          "tooltip": "Видео-донор, в котором меняем героя (LoadVideo → video). Любой длины — берётся "
                                     "кусок под длительность ролика, начиная с «начать с секунды».\n\nEN: driving "
                                     "video where the hero is replaced (LoadVideo → video). Any length."}),
                "color_lock": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05,
                               "tooltip": "Сшивка цвета между кусками: хвост нового куска подтягивается по цвету к "
                                          "последнему кадру прошлого (ColorTransfer reinhard_lab, как в официальном "
                                          "шаблоне). 0 — выключить.\n\nEN: colour match between chunks (ColorTransfer "
                                          "to the previous chunk's last frame); 0 = off."}),
                "studio_request": ("STRING", {"default": ""}),
                "auto_prompt": ("BOOLEAN", {"default": True,
                                "tooltip": "Если prompt пустой, в режиме замены описать итоговое видео автоматически: "
                                           "фото героя + кадры донора → подробный английский промпт (Qwen3.5-9B через "
                                           "llama-server, только GPU; нужны llama-server и модель в models/LLM). Без "
                                           "промпта SCAIL-2 часто подставляет фон с фото героя вместо фона донора. Нет "
                                           "модели — просто идёт с пустым промптом и пишет предупреждение в отчёт.\n\n"
                                           "EN: when prompt is empty in replacement mode, describe the output video "
                                           "automatically (hero photo + donor frames → detailed English prompt, "
                                           "Qwen3.5-9B via llama-server, GPU only). Without a prompt SCAIL-2 often "
                                           "copies the photo background instead of the donor's."}),
                "idea": ("STRING", {"multiline": False, "default": "",
                                    "tooltip": "Пожелание: что ты хочешь изменить в кадре — простыми словами, можно "
                                               "по-русски. Например: «кот танцует вместо девушки». Движок переведёт "
                                               "и склеит пожелание с описанием сцены (фон и движение — от донора, в "
                                               "кадре — то, что просишь). Пусто — обычная замена героем с фото. Для "
                                               "кота/пса/робота в эксперте поставь «Кто на фото · текст SAM3» = cat / "
                                               "dog / robot и подключи фото этого существа.\n\n"
                                               "EN: wish — what you want in the frame instead, in any language "
                                               "(e.g. «a cat dances instead of the girl»); merged with the scene "
                                               "description automatically. Empty = plain replacement. For a non-human "
                                               "subject set the photo SAM3 text (Expert) to cat / dog / robot."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def generate(self, prompt, seconds, size, quality, seed, width, height, steps, cfg, shift,
                 pose_strength, pose_start, pose_end, dpo_lora, relight_lora, skip_sec, keep_audio, negative,
                 sam3_video_object, sam3_image_object, object_indices, sort_by, replacement,
                 photo=None, video=None, unique_id=None, color_lock=1.0, studio_request="", auto_prompt=True, idea=""):
        if studio_request:
            frames, fps, audio = studio.for_graph(unique_id, json.loads(studio_request))
            result = E._node("CreateVideo", images=frames, fps=fps, audio=audio)[0]
            return (result, frames, fps)
        _, frames, fps, report, audio = E.generate(
            photo=photo, video=video, prompt=prompt, seconds=seconds, size=size, quality=quality,
            seed=seed, width=width, height=height, steps=steps, cfg=cfg, shift=shift,
            pose_strength=pose_strength, pose_start=pose_start, pose_end=pose_end,
            dpo_lora=dpo_lora, relight_lora=relight_lora, skip_sec=skip_sec, keep_audio=keep_audio,
            negative=negative, sam3_video_object=sam3_video_object, sam3_image_object=sam3_image_object,
            object_indices=object_indices, sort_by=sort_by, replacement=replacement, color_lock=color_lock,
            auto_prompt=bool(auto_prompt), idea=idea)
        for line in report:
            log.info("%s %s", E.TAG, line)
        # Выходы графа открываются только после подтверждения в Студии.
        studio.put(unique_id, frames, fps, audio)
        return {"ui": {"text": ["\n".join(report)]}, "result": (ExecutionBlocker(None),) * 3}

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        # A cached blocker would leave Studio empty after the user drops the clip.
        return float("nan")


NODE_CLASS_MAPPINGS = {"NeronSCAIL": NeronSCAIL}
NODE_DISPLAY_NAME_MAPPINGS = {"NeronSCAIL": "🎭 Neron SCAIL / Замена героя в видео (SCAIL-2)"}
