# ⚡ Neron H3 Fast — быстрый движок MiniMax H3

Английская версия: [English](#english).

**Что это.** Лёгкое ядро для MiniMax H3: **промпт (+ первый кадр) → видео со звуком** и отдельная нода **апскейла**.
Без тяжёлой обвязки — только генерация. Рассчитано на слабые ПК: **8 ГБ VRAM, 32 ГБ RAM, M.2 ~4000 МБ/с** (проверено на 16 ГБ VRAM + 47 ГБ RAM).
AutoPrompter, Clarity и прочие «улучшайзеры» — снаружи, по желанию.

## Ноды

| Нода | Что делает |
|---|---|
| **⚡ Neron H3 Fast** | Движок. Входы-виджеты: `prompt`, `seconds` (0–15, по умолчанию 5), `size` (авто 576p по кадру / 1024×576 / 576×1024 / 768×448 / 1344×768), `mode` (⚡ Быстро — 8 шагов / 🎯 Средне — 6 шагов), `seed`. Опциональные входы: `prompt_in` (STRING — промт с провода, например `RESPONSE` автопромтера; заменяет текст поля `prompt`), `image` (первый кадр), `last_image` (последний кадр), `mid_frame_1`, `mid_frame_2` (кадры-якоря раскадровки ~1/3 и ~2/3 ролика). Выходы: `video`, `audio`, `last_frame`. |
| **🔼 Neron H3 Fast — апскейл** | Отдельная нода `image → image`: `scale` ×1.5/×2, `sharpness` 0–1.5, `method`. Ставится **после Clarity** (по сглаженным кадрам), перед Create Video. |

Оформление — в стиле Neron Clarity: кнопка «🌐 ● Русский ○ English», цветные секции, ползунки, статус, «❓ Справка» и «↺ Сброс».
4 шага убраны намеренно: на 4 шагах модель сильно галлюцинирует; 6–8 — рабочее качество.

## Процессы (`workflows/`)

1. **`Neron_H3_Fast.json`** — голый движок: `⚡ Neron H3 Fast → Create Video → Save Video`. Ничего лишнего.
2. **`Neron_H3_Fast_Clarity.json`** — полный: `LoadImage → Neron H3 Fast → Neron Clarity (Main + Frames) → Neron H3 Fast — апскейл → Create Video → Save Video`.
   Для Clarity нужен установленный пакет **Neron H3 Full Pipeline** (ноды `NeronClarityMain` / `NeronFrameGrade` из него).
   Запуск: ▶ Запустить → ролик генерируется и останавливается на кадрах Clarity → при желании правьте карточки → **«✅ Применить ко всему видео»** (без повторной генерации) → апскейл → MP4 в `output/Neron_H3_Fast/`.

## Апскейл — честно

- **🔢 Ланцош (цифровой)** — по умолчанию; для видео: **2–3 с** на 5-сек ролик. Деталей не придумывает, аккуратно увеличивает.
- **🤖 Модель (нейросеть)** — из `models/upscale_models` (`4xNomos8kDAT`, `4x-UltraSharp`): считает 4× и уменьшает до ×1.5/×2. Детали чуть чище, но **на видео очень медленно**: один кадр 4–10 с, 5-сек ролик — **4–12 минут** (UltraSharp быстрее, Nomos8kDAT медленнее). Выгоды на видео нет — способ для фото и коротких клипов.

## Модели — докачиваются сами

Перед первым запуском движок проверяет 5 файлов H3 и качает недостающие в обычные папки моделей ComfyUI (`.part` + докачка после обрыва, проверка размера, запас на диске 2 ГБ, прогресс в лог):

| Файл | Папка `models/` | Размер | Источник |
|---|---|---|---|
| `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | `diffusion_models` | 21.0 ГБ | Comfy-Org/MiniMax-H3 |
| `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | `text_encoders` | 15.7 ГБ | Comfy-Org/MiniMax-H3 |
| `minimax_h3_video_vae_fp16.safetensors` | `vae` | 5.2 ГБ | Comfy-Org/MiniMax-H3 |
| `minimax_h3_audio_vae_fp32.safetensors` | `vae` | 0.6 ГБ | Comfy-Org/MiniMax-H3 |
| `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` | `loras` | ~2 ГБ | lightx2v/Minimax-h3-Turbo |

Итого ≈ 44.5 ГБ. Нода апскейла таким же образом докачивает выбранную модель апскейла (`4xNomos8kDAT.safetensors` 154 МБ — Phips/4xNomos8kDAT; `4x-UltraSharp.pth` 67 МБ — lokCX/4x-Ultrasharp).
Лицензии моделей — на страницах авторов (MiniMax H3 Community License, lightx2v, Phips, lokCX).

## Требования

- Свежий ComfyUI с поддержкой MiniMax H3 в ядре (`MiniMaxH3ImageToVideo`, `MiniMaxH3AddGuide` и т.д.).
- NVIDIA GPU. Модель тяжёлая, но размер не привязан к видеопамяти: ComfyUI стримит веса, так что хватает **8 ГБ VRAM**; ОЗУ желательно **32 ГБ+** (пик движка ~22–24 ГБ), быстрый SSD.
- Если ComfyUI 0.49+ копит память между прогонами — запускайте с `--disable-comfy-compiler` (в Comfy Desktop: `%APPDATA%\Comfy Desktop\installations.json` → `launchArgs`).

## Скорость (RTX 5070 Ti 16 ГБ, модели в кэше ОС)

| Режим | Время |
|---|---|
| 1.5 с, 768×448, 8 шагов | ~27 с |
| 5 с, 576×864 (авто), 8 шагов | ~75–78 с (текст ~5, сэмплинг ~53–56, декод ~16) |
| 5 с, 768×448, 8 шагов + апскейл ×2 (Ланцош) | ~61 с (апскейл 2.8 с) |
| 5 с, 576×864, 8 шагов → Clarity → апскейл ×1.5 (Ланцош) | ~97 с (выход 864×1296) |
| 5 с, 1344×768 (нативно) + Clarity-кадры | ~1.5 мин (замер автора) |
| Эмуляция ~8 ГБ VRAM (`--reserve-vram`) | ~как на 16 ГБ (H3 и так стримит веса) |

## Опции снаружи (не входят в пакет)

- **AutoPrompter** (`NeronAutoPrompterStudioV2` из Neron H3 Full Pipeline) — подключить выход `RESPONSE` к входу `prompt_in` (и кадры к `image` / `mid_frame_*` / `last_image`): структурный промпт с таймингом, камерой и звуком; +~35 с. Если `prompt_in` не подключён — работает текст из поля `prompt`.
- **Neron Clarity** (оттуда же) — стабилизация, антимерцание, грейдинг по кадрам, звук.
- **Раскадровка**: якоря `mid_frame_1` / `mid_frame_2` ставятся на кадры ~1/3 и ~2/3 ролика; последний кадр — `last_image`.

---

## English

**What it is.** A lightweight core for MiniMax H3: **prompt (+ first frame) → video with sound**, plus a separate **upscaler** node. Generation only, no heavy wrapper. Built for modest PCs: **8 GB VRAM, 32 GB RAM, M.2 ~4000 MB/s** (tested on 16 GB VRAM + 47 GB RAM). AutoPrompter, Clarity etc. stay outside, as options.

**Nodes**
- **⚡ Neron H3 Fast** — engine. Widgets: `prompt`, `seconds` (0–15, default 5), `size` (auto 576p following the frame / 1024×576 / 576×1024 / 768×448 / 1344×768), `mode` (⚡ Fast — 8 steps / 🎯 Medium — 6 steps), `seed`. Optional inputs: `prompt_in` (STRING — prompt from a wire, e.g. AutoPrompter `RESPONSE`; overrides the `prompt` field), `image` (first frame), `last_image`, `mid_frame_1`, `mid_frame_2` (storyboard anchors at ~1/3 and ~2/3). Outputs: `video`, `audio`, `last_frame`. 4 steps were removed on purpose (the model hallucinates a lot); 6–8 steps are the working range.
- **🔼 Neron H3 Fast — апскейл** — standalone `image → image` node: `scale` ×1.5/×2, `sharpness` 0–1.5, `method`. Place it **after Clarity** (on smoothed frames), before Create Video. Digital Lanczos is the default and takes 2–3 s per 5-s clip; the neural model option (`4xNomos8kDAT`, `4x-UltraSharp` in `models/upscale_models`) is a bit cleaner but very slow on video (4–10 s per frame, 4–12 min per 5-s clip) — use it for photos and short clips.

**Workflows**
- `Neron_H3_Fast.json` — bare engine: Fast → Create Video → Save Video.
- `Neron_H3_Fast_Clarity.json` — full chain: LoadImage → Fast → Neron Clarity (Main + Frames, from the Neron H3 Full Pipeline package) → Upscale → Create Video → Save Video. Run stops on Clarity frames; «✅ Apply to whole video» finishes the clip without re-generating and sends it through upscale to MP4 in `output/Neron_H3_Fast/`.

**Models** download automatically on first run into the usual ComfyUI model folders (`.part` + HTTP Range resume, size check, 2 GB disk reserve, progress in the log): the five MiniMax H3 files (~44.5 GB: int8 UNET, Qwen3-VL 32B nvfp4 encoder, video/audio VAEs, turbo LoRA) and the selected upscaler model when used. Licenses: see the authors' model pages (MiniMax H3 Community License, lightx2v, Phips, lokCX).

**Requirements:** a recent ComfyUI with MiniMax H3 support in core; NVIDIA GPU (8 GB VRAM is enough — ComfyUI streams weights), 32 GB+ RAM preferred, fast SSD; for ComfyUI 0.49+ memory growth use `--disable-comfy-compiler`.

**Speed** (RTX 5070 Ti 16 GB, warm cache): 5 s 576×864 / 8 steps ≈ 75–78 s; + Lanczos upscale ×1.5 after Clarity ≈ 97 s total; 5 s 768×448 + Lanczos ×2 ≈ 61 s; 8 GB VRAM emulation is about the same as 16 GB.

**Optional outside tools:** `NeronAutoPrompterStudioV2` (`RESPONSE` → `prompt_in`, frames → `image`/`mid_frame_*`/`last_image`) for structured timed prompts (+~35 s; without `prompt_in` the `prompt` field is used), and Neron Clarity for grading/deflicker/audio.

---

## Лицензия и атрибуция / License & Attribution

Код пакета распространяется по лицензии **Neron ComfyUI Nodes — Non-Commercial License** (полный текст — в файле [LICENSE](LICENSE)):

- **Только личное некоммерческое использование.** Коммерческое использование, платные продукты и сборки, платные курсы и подписки, платные облачные GPU-сервисы и боты, монетизированные платформы — только по отдельной коммерческой лицензии автора.
- **Обязательная атрибуция.** В любых копиях, форках и сборках должны сохраняться уведомление об авторских правах, имя автора **neron43** и ссылка на оригинальный репозиторий: https://github.com/neron5480-cell/neron43 (этот пакет: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Fast).
- **Запрет ребрендинга и перелицензирования.** Нельзя убирать или заменять бренд «Neron», переименовывать пакет/ноды под другой бренд, перелицензировать код (в т.ч. под MIT, Apache-2.0, GPL) или выдавать его за свою работу без письменного разрешения автора.

The package code is licensed under the **Neron ComfyUI Nodes — Non-Commercial License** (full text: [LICENSE](LICENSE)):

- **Personal, non-commercial use only.** Commercial use, paid products and bundles, paid courses and subscriptions, paid cloud GPU services and bots, monetized platforms require a separate commercial license from the author.
- **Mandatory attribution.** All copies, forks and bundles must keep the copyright notice, the author name **neron43** and a working link to the original repository: https://github.com/neron5480-cell/neron43 (this package: https://github.com/neron5480-cell/neron43/tree/main/Neron_H3_Fast).
- **No rebranding, no relicensing.** You may not remove or replace the “Neron” branding, rename the package/nodes to another brand, relicense the code (including under MIT, Apache-2.0 or GPL), or present it as your own work without written permission from the author.

Author: **Roman (neron43)** · GitHub: https://github.com/neron5480-cell · Civitai: https://civitai.com/user/neron43

Model weights, ComfyUI and third-party libraries are **not** part of the package code and remain under their own licenses.
