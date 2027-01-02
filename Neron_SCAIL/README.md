# 🎭 Neron SCAIL — замена героя в видео на SCAIL-2

English version: [English](#english).

**Что это.** Нода для ComfyUI: **фото нового героя + видео-донор → герой с фото заменяет человека в ролике**, а фон, поза, мимика, движение и свет донора сохраняются (replacement mode). Модель — **SCAIL-2** (zai-org) на ядре ComfyUI 0.49+ (Wan 2.1 14B база): без скелета и извлечения поз, сырые кадры донора идут в `WanSCAILToVideo`. Кто в кадре — подсказывают **маски SAM3.1 по тексту** (`human`, `girl`, `man in blue jacket`…), цветные маски для модели собирает `SCAIL2ColoredMask`.

**Новое в 0.1.0:** первый выпуск отдельного пайплайна. Сделано по образцу `Neron_Animate`: одна нода, панель RU/EN, авто-докачка моделей, длинные ролики кусками, «✨ Студия» с правкой кадров готового ролика без перегенерации. Сценарий теперь обратный: не «оживить фото», а **поменять героя в готовом видео**.

## Как работает

- **Один проход** — до 81 кадра (≈ 3.4 с при 24 к/с): `SAM3_VideoTrack` по фото нового героя (один раз) и по куску донора → `SCAIL2ColoredMask(replacement_mode=True)` → `WanSCAILToVideo` → `SamplerCustom` (euler, simple) → `VAEDecode`.
- **Длинный ролик** (до 30 с) — кусками, как Base + Extend в официальном шаблоне ComfyUI «SCAIL-2: Character Replacement»:
  - первый кусок — кадры донора `[0, 81)`;
  - каждый следующий — окно 81 кадр со сдвигом **76** (перекрытие **5** кадров), `previous_frames` = выход прошлого куска (5 кадров якоря), `video_frame_offset` сбрасывается, длина куска по сетке 4n+1 под остаток;
  - после декода у кусков 2+ отбрасываются 5 кадров перекрытия, хвост подтягивается по цвету к последнему кадру прошлого куска (`ColorTransfer`, `reinhard_lab`, `per_frame`), затем склейка и точный обрез до нужного числа кадров;
  - сид кусков = `seed + номер куска`; звук донора прикладывается на всю длину ролика.
- **Модели** (официальные файлы на Hugging Face): `UNETLoader` → DPO LoRA 1.0 → relight LoRA (в режиме замены, если `relight_lora` > 0; в официальном шаблоне ComfyUI её нет) → в турбо ещё lightx2v 0.8 → `ModelSamplingSD3(shift=5.0)`; `BasicScheduler` (simple), `KSamplerSelect` (euler); текст — `CLIPLoader` (umt5, wan) + `CLIPTextEncode`; похожесть на фото — `CLIPVisionEncode(crop="none")`; маски — `CheckpointLoaderSimple(sam3.1_multiplex_fp16)` + `CLIPTextEncode` (тексты SAM3) + `SAM3_VideoTrack`.
- **Промпт обязателен для фона донора.** SCAIL-2 обучен на подробных английских описаниях итогового видео. Проверено на 704×1280: с подробным промптом фон донора сохраняется, а с **пустым** промптом модель подставляет фон с фото героя (и с relight 1.0, и с relight 0). Поэтому пустой `prompt` в режиме замены движок заполняет сам: фото героя + 2 кадра донора → подробное описание (Qwen3.5-9B через llama-server, только GPU, ~10–15 с; кнопка «✨ Заполнить сцену» в панели делает то же вручную). Если заполнено мини-поле **«Пожелание»** (что хочешь в кадре вместо героя, можно по-русски — «кот танцует вместо девушки»), движок через ту же Qwen3.5 переводит пожелание и склеивает его с описанием сцены: фон и движение остаются донора, в кадре — то, что просишь. Итоговый промпт всегда пишется в отчёт/лог.

## Нода

**🎭 Neron SCAIL** (категория `Neron/SCAIL`)

Входы: **`photo`** (IMAGE, фото нового героя, LoadImage) и **`video`** (VIDEO, видео-донор, LoadVideo) — обязательные; в сам граф можно не подключать (студия передаёт их сама). Необязательные: `color_lock`, `studio_request`, `auto_prompt`, `idea`.

Выходы после подтверждения в Студии: **`video`** (VIDEO → Save Video), **`frames`** (IMAGE), **`fps`** (FLOAT — как у донора).

Ви́джеты (главное):

- **`prompt`** (поле «Сцена») — техническое описание **итогового** видео, лучше по-английски и подробно: кто теперь в кадре (внешность, одежда), что делает и **что вокруг (фон и свет донора!)**. SCAIL-2 обучен на длинных описаниях; с пустым промптом он часто тянет фон с фото героя вместо фона донора. Пусто при включённом `auto_prompt` — движок сам заполнит сцену при запуске (см. ниже). Под полем — кнопка **«✨ Заполнить сцену»**: берёт фото из `LoadImage → photo` и 2 кадра из `LoadVideo → video` (с учётом `seconds` и `skip_sec`) и заполняет поле (нужны `llama-server` и vision-модель Qwen3.5 в `models/LLM` — те же файлы, что у AutoPrompter Studio / Neron Animate; путь к серверу можно задать в `NERON_SCAIL_LLAMA_SERVER`).
- **`idea`** (мини-поле «Пожелание», необязательно) — что ты хочешь изменить в кадре, простыми словами и на любом языке: «кот танцует вместо девушки», «бабушка в красном платье», «робот в костюме». Движок переводит пожелание и склеивает его с описанием сцены (тот же Qwen3.5, только GPU): фон и движение остаются донора, в кадре — то, что просишь. Пусто — обычная замена героем с фото. Для не-человека (кот, пёс, робот) поставь в эксперте `sam3_image_object` = `cat` / `dog` / `robot` и подключи фото этого существа в `photo` (в доноре остаётся `human`). Итоговый промпт пишется в отчёт/лог строкой `Промпт + пожелание`.
- **`seconds`** — длительность 1–30 с (донор короче — берётся вся его длина).
- **`size`** — размер кадра, кратно 32: «🤖 авто по донору · 512p / 704p» (форма как у донора, короткая сторона 512 или 704), `📱 512×896`, `🖥 896×512`, `📱 704×1280`, `🖥 1280×704`, «🔧 свой размер» (ширина×высота из панели, 128–1536, кратно 32). У авторов SCAIL-2 замена на 704p получается лучше, но это тяжелее и дольше.
- **`quality`** — **⚡ Турбо** (база int8 + lightx2v 0.8 + DPO 1.0 + relight 1.0; 6 шагов, cfg 1.0, euler — как официальный шаблон Int8, только в шаблоне ещё нет relight) или **🎯 Максимум** (база fp16 + DPO + relight; 40 шагов, cfg 5.0, без дистилла — точнее, но в разы дольше). У каждого режима свои файлы, «📥 Модели» качает только недостающие.

**⚙ Эксперт** (кнопка в шапке панели):

- `seed` (+🎲);
- маски SAM3: `sam3_video_object` («кого меняем в доноре», по умолчанию `human`), `sam3_image_object` («кто на фото», `human`; для кота/пса/робота — `cat` / `dog` / `robot`), `object_indices` (пусто = все; например `0` или `0,2`), `sort_by` (`left_to_right` / `area` / `none` — порядок назначения цветов, одинаковый для донора и фото), `replacement` (вкл = замена героя; выкл = анимация фото с чёрным фоном);
- движение: `pose_strength` (1.0), `pose_start` / `pose_end` (доля шагов, 0 → 1), `skip_sec` («начать с секунды» донора);
- генерация: `steps` (0 = авто 6/40), `cfg` (0 = авто 1.0/5.0), `shift` (5.0), `dpo_lora` (1.0), `relight_lora` (1.0, только для замены; 0 = как в официальном шаблоне), `color_lock` (цветосшивка кусков, 1.0; 0 = выкл), `keep_audio` (звук донора в результат);
- `negative` — в официальном шаблоне SCAIL-2 пустой, обычно не трогают;
- `auto_prompt` (вкл) — если `prompt` пустой и режим замены (или задано пожелание), заполнить сцену автоматически (Qwen3.5-9B, только GPU). Нет llama-server/модели — идёт с пустым промптом и пишет предупреждение в отчёт;
- `idea` — то же мини-поле «Пожелание» (виджет в конце, чтобы старые воркфлоу не ломались).

Кнопки: **📥 Модели** (статус, докачка выбранного пакета или обоих, прогресс, отмена), **✨ Заполнить сцену** (под полем сцены), **↺ Сброс**, **❓ Справка**, **🌐 RU/EN**.

**Размер и ориентация.** Если выбранный размер не совпадает с ориентацией донора (например, альбом 896×512 под портретный донор), кадр донора обрезается по центру и голова может срезаться — движок пишет об этом предупреждение в отчёт. Лучше «🤖 авто по донору».

## ✨ Студия — правка и сохранение ролика без перегенерации

После генерации кадры (float32, CPU) остаются в RAM, а выходы графа закрыты, пока не нажмёшь «Применить и передать». Ноды SCAIL-2 при этом выгружаются — Студия работает без повторного запуска модели.

- **🎬 Сцена** — превью «до/после» со шторкой, кнопки «▶ Весь ролик · до / после» (со звуком, во временном просмотре), карточки настроек с выбранного кадра (9 видов `<RU/EN>`: цвет, яркость, контраст, насыщенность, тепло, резкость, зерно, виньетка, карточка «look H3» — если рядом стоит `neron-h3-full-pipeline`).
- **🎞 Кадры** — сетка миниатюр по 12 кадров: правка с любого кадра, сравнение «До / Шторка / После», навигация ←/→, «Применить ко всем» для карточек.
- **Просмотр кадра** — зум колесом или −/+, `1:1`, «Вписать», «Экран», перетаскивание; **Пробел** — оригинал; **Esc** — назад. Карточка действует с текущего кадра.
- **«Применить и передать»** запускает только нижестоящие ноды (например Save Video) с уже готовыми кадрами и правками. Закрытие Студии оставляет черновик.
- Правки и параметры хранятся в `properties.neron_scail_studio` и переживают сохранение/загрузку workflow; после перезапуска сервера кадры в памяти теряются (нужна перегенерация).
- У Clarity-ядра (`neron_clarity_studio` из пакета **Neron H3 Full Pipeline**) — мягкая зависимость: без него работает просмотр кадров, цветокор и сохранение, а полировка/карточки кадра подскажут, что пакета нет.

## Как пользоваться

1. `LoadImage → photo`: фото нового героя. План по возможности как у донора (полный рост → полный рост, по грудь → по грудь), фон фото почище. Батч из нескольких ракурсов даёт дополнительные референсы (первое фото — главное).
2. `LoadVideo → video`: видео-донор, где меняем героя.
3. `prompt` («Сцена»): подробное английское описание итогового ролика (кто в кадре, одежда, действие, предметы рядом, фон донора). Можно оставить пустым — движок сам заполнит сцену, — или нажать **«✨ Заполнить сцену»** и поправить текст руками. В мини-поле **«Пожелание»** можно написать, что хочешь изменить, хоть по-русски: «кот танцует вместо девушки» — движок переведёт и склеит с описанием сцены.
4. При необходимости поправь маски SAM3 в ⚙ Эксперте (кто в доноре / кто на фото / индексы).
5. Выбери длительность, размер и режим; ▶ Запустить.
6. Открой ✨ Студию, проверь кадры, при желании поправь цвет/свет, нажми **«Применить и передать»** → ролик сохранит подключённая **Save Video**.

## Модели

Кнопка **«📥 Модели»** на ноде (или авто-докачка при первом запуске): качает только недостающие файлы выбранного пакета, в `models/` ComfyUI, с прогрессом, докачкой и отменой. Токен Hugging Face не нужен — файлы открытые; если он уже сохранён другими нодами Neron, подхватится автоматически.

| Файл | Куда | Размер | Пакет |
|---|---|---|---|
| `wan2.1_14B_SCAIL_2_int8_convrot.safetensors` | `diffusion_models` | 16.7 ГБ | ⚡ Турбо |
| `wan2.1_14B_SCAIL_2_fp16.safetensors` | `diffusion_models` | 32.8 ГБ | 🎯 Максимум |
| `lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors` | `loras` | 0.7 ГБ | ⚡ Турбо |
| `wan2.1_SCAIL_2_DPO_lora_bf16.safetensors` | `loras` | 1.2 ГБ | оба |
| `wan2.1_SCAIL_2_relight_lora_bf16.safetensors` | `loras` | 1.2 ГБ | оба (только для замены героя) |
| `sam3.1_multiplex_fp16.safetensors` | `checkpoints` | 1.75 ГБ | оба |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `text_encoders` | 6.3 ГБ | оба |
| `clip_vision_h.safetensors` | `clip_vision` | 1.2 ГБ | оба |
| `Wan2_1_VAE_bf16.safetensors` | `vae` | 0.25 ГБ | оба |

Репозитории на Hugging Face: [Comfy-Org/SCAIL-2](https://huggingface.co/Comfy-Org/SCAIL-2), [Comfy-Org/sam3.1](https://huggingface.co/Comfy-Org/sam3.1), [Comfy-Org/Wan-Animate-2](https://huggingface.co/Comfy-Org/Wan-Animate-2) (общие файлы). Оригинал модели — [zai-org/SCAIL-2](https://huggingface.co/zai-org/SCAIL-2) и [код](https://github.com/zai-org/SCAIL-2).

Relight LoRA (для режима замены) в оригинальном репозитории используется как обычная LoRA: подключается в replacement-режиме и делает свет и тени героя естественнее для сцены донора; отдельных триггер-слов не требует. В официальном шаблоне ComfyUI её нет (там DPO + lightx2v); в нашей ноде она включается в режиме замены с силой `relight_lora` (1.0 — как рекомендует README модели, 0 — выкл, как в шаблоне). На фон это не влияет: проверено, что при пустом промпте фон с фото подставляется и с relight 1.0, и с 0.

## Память и ограничения

- ComfyUI сам раскладывает модель между VRAM и RAM (int8 ≈ 16.7 ГБ, fp16 ≈ 32.8 ГБ) — на 16 ГБ VRAM и 47 ГБ RAM работают оба режима; fp16 просто заметно медленнее. Между кусками и после генерации память чистится.
- До 81 кадра — один проход; дальше время растёт примерно линейно числу кусков. Замеры на RTX 5070 Ti 16 ГБ + 47 ГБ RAM, ⚡ Турбо, 896×512: 48 кадров — 106 с (из них сэмплинг 74 с), 121 кадр (5 с, два куска 81 + 45) — 291 с (первый кусок ~170 с, второй ~80 с). Оценка в панели — очень грубая; точное время — в таймере шапки ноды. Режим 🎯 Максимум (fp16, 40 шагов) ещё медленнее — в разы; он рассчитан на короткие ролики и терпение.
- Самое хрупкое место любой такой модели — руки, мелкие предметы и профиль в быстром движении: помогает DPO LoRA, подробный промпт и 704p.
- Разный план фото и донора — герой «плывёт» по размеру; активная камера в доноре хуже статичной; на стыках кусков возможны мелкие отличия мимики/деталей.
- Если в кадре несколько людей — уточняй текст SAM3 (`man in blue jacket`) или выбирай `object_indices`; цвета объектов жёстко зашиты в обучение SCAIL-2, поэтому `sort_by` меняй только при путанице.

## Установка

1. Скопируй папку `Neron_SCAIL` в `ComfyUI/custom_nodes/` (рядом с другими нодами Neron) и перезапусти ComfyUI.
2. Открой готовый workflow: `workflows/Neron_SCAIL.json`.
3. На ноде нажми **📥 Модели** (или просто ▶ Запустить — нода сама предложит скачать недостающее).

Зависимостей сверх ComfyUI нет; нужны ядро ComfyUI с нодами SCAIL-2 и SAM3.1 (`WanSCAILToVideo`, `SCAIL2ColoredMask`, `SAM3_VideoTrack`, `ColorTransfer` — ComfyUI 0.49+), а также `huggingface_hub` в окружении ComfyUI (уже есть в ComfyUI Desktop).

## Изменения и лицензия

- **0.1.0** — первый выпуск: нода `NeronSCAIL`, движок SCAIL-2 (Base + Extend кусками до 30 с, ColorTransfer, звук донора), маски SAM3.1 по тексту, пакеты `turbo` (int8) и `max` (fp16), авто-докачка, панель RU/EN, «✨ Студия» (просмотр, карточки, Clarity-полировка при наличии ядра, сохранение без перегенерации).
- Код папки — Neron ComfyUI Nodes — Non-Commercial License ([LICENSE](LICENSE)), автор: Roman (neron43), оригинал: https://github.com/neron5480-cell/neron43/tree/main/Neron_SCAIL · Civitai: https://civitai.com/user/neron43. Перелицензирование и ребрендинг запрещены; коммерческое использование — только по отдельной лицензии автора. Лицензии моделей и весов — на страницах их авторов (SCAIL-2 — MIT, zai-org).

---

<a id="english"></a>
# English

**What it is.** A ComfyUI node: **new hero photo + driving video → the hero from the photo replaces the person in the video**, keeping the donor's background, pose, expression, motion and lighting (replacement mode). Model — **SCAIL-2** (zai-org) on ComfyUI 0.49+ (Wan 2.1 14B base): no skeleton or pose extraction, raw donor frames go into `WanSCAILToVideo`. **SAM3.1 text-prompted masks** tell who is who (`human`, `girl`, `man in blue jacket`…), `SCAIL2ColoredMask` builds the coloured masks.

**New in 0.1.0:** first release of this separate pipeline, modelled on `Neron_Animate`: one node, RU/EN panel, model auto-download, long clips in chunks, and a Studio that edits and saves the rendered clip without re-rendering.

## How it works

- **One pass** — up to 81 frames (≈ 3.4 s at 24 fps): `SAM3_VideoTrack` on the hero photo (once) and on the donor chunk → `SCAIL2ColoredMask(replacement_mode=True)` → `WanSCAILToVideo` → `SamplerCustom` (euler, simple) → `VAEDecode`.
- **Long clips** (up to 30 s) in chunks, like Base + Extend of the official ComfyUI template: the first chunk is donor frames `[0, 81)`; each next chunk is an 81-frame window shifted by **76** (5-frame overlap) with `previous_frames` = previous chunk output and the first 5 frames dropped after decoding; the tail is colour-matched to the previous chunk's last frame (`ColorTransfer`, `reinhard_lab`, `per_frame`), then frames are stitched and trimmed to the exact count. Chunk seeds = `seed + chunk index`; donor audio spans the whole clip.
- **Models**: `UNETLoader` → DPO LoRA 1.0 → relight LoRA (replacement mode, when `relight_lora` > 0; not used by the official ComfyUI template) → in turbo also lightx2v 0.8 → `ModelSamplingSD3(shift=5.0)`; `BasicScheduler` (simple), `KSamplerSelect` (euler); text — `CLIPLoader` (umt5, wan) + `CLIPTextEncode`; likeness — `CLIPVisionEncode(crop="none")`; masks — `CheckpointLoaderSimple(sam3.1_multiplex_fp16)` + `CLIPTextEncode` + `SAM3_VideoTrack`.
- **The prompt is what keeps the donor background.** SCAIL-2 is trained on detailed English descriptions of the output video. Verified at 704×1280: with a detailed prompt the donor background is kept, while an **empty** prompt makes the model copy the photo's background (both with relight 1.0 and relight 0). So an empty `prompt` in replacement mode is filled automatically: hero photo + 2 donor frames → detailed description (Qwen3.5-9B via llama-server, GPU only, ~10–15 s; the «✨ Fill scene» button does the same on demand). If the **«Wish»** mini-field is filled (what you want in the frame instead of the hero, any language — e.g. Russian «кот танцует вместо девушки» = a cat dances instead of the girl), the same Qwen3.5 translates the wish and merges it with the scene description: the donor background and motion stay, while the frame shows what you asked for. The final prompt is always written to the report/log.

## Node

**🎭 Neron SCAIL** (category `Neron/SCAIL`)

Inputs: **`photo`** (IMAGE, LoadImage) and **`video`** (VIDEO, LoadVideo) — required; optional `color_lock`, `studio_request`, `auto_prompt`, `idea`. Outputs after Studio approval: **`video`** (→ Save Video), **`frames`** (IMAGE), **`fps`** (FLOAT, same as the donor).

Main widgets:

- **`prompt`** (the «Scene» field) — technical description of the **output** video, detailed English: who is in the frame now (looks, outfit), what they do and **what is around (the donor background and lighting!)**. SCAIL-2 is trained on long descriptions; with an empty prompt it often copies the photo background instead of the donor's. Empty with `auto_prompt` on — the engine fills the scene when you run (see below). Under the field there is a **«✨ Fill scene»** button: it takes the photo from `LoadImage → photo` and 2 frames from `LoadVideo → video` (honouring `seconds` and `skip_sec`) and fills the field (needs `llama-server` and the Qwen3.5 vision model in `models/LLM` — the same files as AutoPrompter Studio / Neron Animate; set `NERON_SCAIL_LLAMA_SERVER` to point at the server binary).
- **`idea`** (the «Wish» mini-field, optional) — what you want to change in the frame, in plain words and any language: «a cat dances instead of the girl», «a grandma in a red dress», «a robot in a suit». The engine translates the wish and merges it with the scene description (same Qwen3.5, GPU only): the donor background and motion stay, while the frame shows what you asked for. Empty = plain replacement by the hero photo. For a non-human subject (cat, dog, robot) set `sam3_image_object` in Expert to `cat` / `dog` / `robot` and connect a photo of that creature to `photo` (the donor mask stays `human`). The final prompt is logged in the report as `Промпт + пожелание`.
- **`seconds`** — 1–30 s (a shorter donor is used up to its full length).
- **`size`** — multiples of 32: donor-auto 512p / 704p, `512×896`, `896×512`, `704×1280`, `1280×704`, custom 128–1536. The authors note replacement works better at 704p (heavier and slower).
- **`quality`** — **⚡ Turbo** (int8 base + lightx2v 0.8 + DPO 1.0 + relight 1.0; 6 steps, cfg 1.0, euler — like the official Int8 template, except the template has no relight) or **🎯 Maximum** (fp16 base + DPO + relight; 40 steps, cfg 5.0, no distill — more accurate, much slower). Each mode has its own files; «📥 Models» downloads only what is missing.

**⚙ Expert**: `seed` (+🎲); SAM3 masks `sam3_video_object` (who to replace in the donor, default `human`), `sam3_image_object` (who on the photo, `human`), `object_indices` (empty = all; e.g. `0` or `0,2`), `sort_by` (`left_to_right` / `area` / `none`, applied to both donor and photo), `replacement` (on = character replacement; off = photo animation on black); `pose_strength` (1.0), `pose_start` / `pose_end` (share of steps), `skip_sec` (start at donor second); `steps` (0 = auto 6/40), `cfg` (0 = auto 1.0/5.0), `shift` (5.0), `dpo_lora` (1.0), `relight_lora` (1.0, replacement only; 0 = as in the official template), `color_lock` (chunk colour lock, 1.0; 0 = off), `keep_audio` (mux donor audio); `negative` (empty in the official SCAIL-2 template); `auto_prompt` (on — an empty scene in replacement mode is filled automatically, Qwen3.5-9B, GPU only; without llama-server/model it runs with an empty prompt and warns in the report); `idea` (the same «Wish» mini-field, appended last so old workflows keep working).

Buttons: **📥 Models**, **✨ Fill scene** (under the scene field), **↺ Reset**, **❓ Help**, **🌐 RU/EN**.

**Size and orientation.** If the chosen size does not match the donor orientation (e.g. landscape 896×512 for a portrait donor), the donor frame is centre-cropped and the head may be cut off — the engine adds a warning to the report. «🤖 auto from donor» is the safe choice.

## ✨ Studio — edit and save the rendered clip without re-rendering

After generation the frames (float32, CPU) stay in RAM and graph outputs are held until you click Apply & send. The SCAIL-2 models are unloaded, so the Studio never re-runs generation.

- **🎬 Scene** — before/after split preview, «▶ Full clip · before / after» (with audio, temporary preview), 9 per-frame look cards (colour, brightness, contrast, saturation, warmth, sharpness, grain, vignette, look H3 — when `neron-h3-full-pipeline` is installed).
- **🎞 Frames** — thumbnail grid of 12-frame blocks: edit from any frame, Before / Split / After, ←/→ navigation, «Apply to all».
- **Frame viewer** — wheel or −/+ zoom, `1:1`, Fit, Fullscreen, drag to pan; **Space** — original; **Esc** — back. A card applies from the current frame.
- **Apply & send** runs only downstream nodes (e.g. Save Video) with the finished frames and edits. Closing the Studio keeps the draft.
- Edits and params live in `properties.neron_scail_studio` and survive workflow save/load; a server restart drops the in-memory frames (re-run needed). The Clarity core (`neron_clarity_studio` from **Neron H3 Full Pipeline**) is an optional soft dependency: without it you can still browse frames, colour-grade and save the clip.

## How to use

1. `LoadImage → photo`: new hero photo. Match the donor framing (full body → full body, chest-up → chest-up) and keep the photo background clean; a batch adds extra reference views (first photo is primary).
2. `LoadVideo → video`: the donor video where the hero is replaced.
3. `prompt` («Scene»): detailed English description of the resulting clip (who is in the frame, outfit, action, nearby objects, donor background). You can leave it empty — the engine fills the scene itself — or click **«✨ Fill scene»** and edit the text. In the **«Wish»** mini-field write what you want to change, any language: «a cat dances instead of the girl» — the engine translates it and merges it with the scene description.
4. Adjust SAM3 masks in ⚙ Expert if needed.
5. Pick length, size, mode; ▶ Run.
6. Open ✨ Studio, review the frames, grade if you like, click **Apply & send** → the connected **Save Video** node saves the clip.

## Models

The **«📥 Models»** button on the node (or auto-prompt on the first run) downloads only the missing files of the selected pack into ComfyUI's `models/` folders, with progress, resume and cancel. No Hugging Face token is needed; a token saved by other Neron nodes is picked up automatically.

| File | Folder | Size | Pack |
|---|---|---|---|
| `wan2.1_14B_SCAIL_2_int8_convrot.safetensors` | `diffusion_models` | 16.7 GB | ⚡ Turbo |
| `wan2.1_14B_SCAIL_2_fp16.safetensors` | `diffusion_models` | 32.8 GB | 🎯 Maximum |
| `lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors` | `loras` | 0.7 GB | ⚡ Turbo |
| `wan2.1_SCAIL_2_DPO_lora_bf16.safetensors` | `loras` | 1.2 GB | both |
| `wan2.1_SCAIL_2_relight_lora_bf16.safetensors` | `loras` | 1.2 GB | both (replacement only) |
| `sam3.1_multiplex_fp16.safetensors` | `checkpoints` | 1.75 GB | both |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `text_encoders` | 6.3 GB | both |
| `clip_vision_h.safetensors` | `clip_vision` | 1.2 GB | both |
| `Wan2_1_VAE_bf16.safetensors` | `vae` | 0.25 GB | both |

Repositories: [Comfy-Org/SCAIL-2](https://huggingface.co/Comfy-Org/SCAIL-2), [Comfy-Org/sam3.1](https://huggingface.co/Comfy-Org/sam3.1), [Comfy-Org/Wan-Animate-2](https://huggingface.co/Comfy-Org/Wan-Animate-2) (shared files). Original model: [zai-org/SCAIL-2](https://huggingface.co/zai-org/SCAIL-2), [code](https://github.com/zai-org/SCAIL-2). The relight LoRA is a normal LoRA for replacement mode (no trigger words); the official ComfyUI template does not use it (DPO + lightx2v only), while this node applies it in replacement mode with strength `relight_lora` (1.0 as recommended by the model README, 0 = off as in the template). It does not affect the background choice: with an empty prompt the photo background was copied both at relight 1.0 and 0.

## Memory and limits

ComfyUI splits the model between VRAM and RAM (int8 ≈ 16.7 GB, fp16 ≈ 32.8 GB) — both modes run on 16 GB VRAM + 47 GB RAM; fp16 is just much slower. Memory is cleaned up between chunks and after generation. Up to 81 frames is one pass; beyond that the time grows roughly linearly with the chunk count. Measured on an RTX 5070 Ti 16 GB + 47 GB RAM, ⚡ Turbo, 896×512: 48 frames — 106 s (74 s of sampling), 121 frames (5 s, chunks 81 + 45) — 291 s (first chunk ~170 s, second ~80 s). The panel estimate is very rough — trust the header clock. 🎯 Maximum (fp16, 40 steps) is several times slower — meant for short clips and patience. Hands, small objects and fast profile motion remain the hardest part (DPO LoRA, a detailed prompt and 704p help). Different photo/donor framing makes the hero drift in size; seams may show slight detail changes; with several people refine the SAM3 text or pick `object_indices` (palette colours are baked into SCAIL-2 training, so change `sort_by` only if people get mixed up).

## Install

1. Copy the `Neron_SCAIL` folder into `ComfyUI/custom_nodes/` and restart ComfyUI.
2. Open `workflows/Neron_SCAIL.json`.
3. Click **📥 Models** (or just ▶ Run — the node will prompt to download what's missing).

No extra dependencies beyond ComfyUI; requires a ComfyUI kernel with SCAIL-2 and SAM3.1 nodes (`WanSCAILToVideo`, `SCAIL2ColoredMask`, `SAM3_VideoTrack`, `ColorTransfer` — ComfyUI 0.49+) and `huggingface_hub` in the ComfyUI environment (already bundled with ComfyUI Desktop).

## Changes and license

- **0.1.0** — first release: `NeronSCAIL` node, SCAIL-2 engine (Base + Extend chunks up to 30 s, ColorTransfer, donor audio), SAM3.1 text masks, `turbo` (int8) and `max` (fp16) packs, auto-download, RU/EN panel, Studio (preview, cards, optional Clarity polish, save without re-rendering).
- Folder code — Neron ComfyUI Nodes — Non-Commercial License ([LICENSE](LICENSE)), author: Roman (neron43), original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_SCAIL · Civitai: https://civitai.com/user/neron43. No relicensing and no rebranding; commercial use only under a separate license from the author. Model and weight licenses — on their authors' pages (SCAIL-2 is MIT, zai-org).
