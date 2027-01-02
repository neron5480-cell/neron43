# Neron Nodes for ComfyUI

Здесь девять проектов для ComfyUI (первые пять — в Comfy Registry, их ставит ComfyUI Manager; H3 Cinema, LTX Engine, SCAIL и H3 Hero Swap ставятся вручную из папок):

| Проект | Что это | Где ставить |
|---|---|---|
| **Neron H3 Full Pipeline** | Картинка + идея → автопромт (локальная LLM) → видео со звуком на MiniMax H3 → чистка/грейдинг кадров → MP4. Один пакет, 7 нод + встроенная нода «Промт», без лишнего. | ComfyUI Manager → **Neron H3 Full Pipeline** (Comfy Registry) или папка [`Neron_H3_Full_Pipeline`](Neron_H3_Full_Pipeline/) |
| **Neron Animate** | Оживление фото по видео-донору на Wan Animate 2: одна нода, пустой `prompt` = сцена как на фото, длинные ролики до 30 с кусками, два режима (стандарт / дистилл), «👁 Опиши фото», цветокор по фото и мимика, черновик → «✨ Студия» (правка кадров, полировка Clarity и просмотр перед передачей в граф без перегенерации). | ComfyUI Manager → **Neron Animate** (Comfy Registry) или папка [`Neron_Animate`](Neron_Animate/) |
| **Neron H3 Fast** | Лёгкое ядро MiniMax H3 для слабых ПК (8 ГБ VRAM / 32 ГБ RAM): промпт (+ кадр) → видео со звуком, 6–8 шагов, авто-докачка моделей, отдельная нода апскейла, оформление в стиле Clarity. | ComfyUI Manager → **Neron H3 Fast** (Comfy Registry) или папка [`Neron_H3_Fast`](Neron_H3_Fast/) |
| **Neron Image — Krea 2** | Одна нода вместо двадцати: text-to-image до 2K на Krea 2 Turbo, правка фото (картинка → картинка) и опциональная подгонка под любой формат через Flux Fill, автопромптер, RU/EN, тема. | ComfyUI Manager → **Neron Image — Krea 2** (Comfy Registry) или папка [`ComfyUI-NeronImage`](ComfyUI-NeronImage/) |
| **Neron Audio Studio** | Музыкальная студия прямо в ComfyUI: генератор песен (Flash / XL), «Продолжить» свою запись, барабаны, пианино, сэмплер, «Студия» со сборкой трека, Видео-сэмплер с переходами, Пульт (эквалайзер, эхо, монтаж, видео под музыку, Видео ×24), DJ-пульт, «Поле» (склейка до 24 роликов и дорожки со звуком), тема и RU/EN. Всё слушается на нодах без Queue. | ComfyUI Manager → **Neron Audio Studio** (Comfy Registry) или папка [`Neron_Audio_Studio`](Neron_Audio_Studio/) |
| **Neron H3 Cinema** | Максимум качества MiniMax H3: цепочка блоков 3–5 с со звуком, LoRA качества, живое превью и плеер `.h3latent`, Motion Fix, финал 2K (RelayVSR), автопромптер на локальной LLM; обычный и модульный процессы. | Вручную: папка [`Neron_H3_Cinema`](Neron_H3_Cinema/) в `ComfyUI/custom_nodes/` |
| **Neron LTX Engine** | Генератор LTX 2.5 одной нодой: видео и звук за один проход, первый / промежуточные / последний кадр, плавность ×2 (RIFE), авто-докачка моделей и автономный AutoPrompter. | Вручную: папка [`Neron_LTX_Engine`](Neron_LTX_Engine/) в `ComfyUI/custom_nodes/` |
| **Neron SCAIL** | Замена героя в видео на SCAIL-2: фото + видео-донор, маски SAM3.1, до 30 с кусками, режимы Турбо / Максимум, «Пожелание», Студия без перегенерации. Тестовая версия. | Вручную: папка [`Neron_SCAIL`](Neron_SCAIL/) в `ComfyUI/custom_nodes/` |
| **Neron H3 Замена героя (Hero Swap)** | Меняет человека в клипе на человека с фото (весь облик / лицо и причёска / только лицо): H3 Ref2VA + LoRA Swap, SAM 3.1 + BiRefNet, «фон одним слоем», до 60 с, Студия. Тестовая версия. | Вручную: папка [`Neron_H3_Swap`](Neron_H3_Swap/) в `ComfyUI/custom_nodes/` |

---

## 1. Neron H3 Full Pipeline (новый)

Готовый рабочий процесс ComfyUI: картинка и идея ролика → локальная LLM пишет подробный промт → MiniMax H3 генерирует видео со звуком → Neron Clarity стабилизирует, убирает мерцание, грейдит и обрабатывает звук → Neron Video Combine собирает MP4.

**Состав — один пакет для ComfyUI Manager, только то, что реально используется в графе:**

```
Neron_H3_Full_Pipeline/
├── __init__.py                     ← корень пакета: собирает все ноды + «Промт»
├── pyproject.toml                  ← метаданные Comfy Registry
├── workflows/Neron_H3_Full_Pipeline.json
├── web/                            ← общий интерфейс всех нод
├── neron_h3_engine_v2/             🎥 Neron H3 Engine v2 + 🎨 H3 LoRA Stack v2
├── neron_autoprompter_studio/      🎬 AutoPrompter + камера (LLM-бэкенд внутри)
├── neron_clarity_studio/           🎛 Neron Clarity — Main + 🎞 Frames
├── neron_video_combine/            Neron Video Combine (только сборка MP4)
├── NeronTheme/                     🎨 Neron Theme
├── install.bat
├── requirements.txt
└── README.md
```

**Автономные ноды — работают не только с H3:** **AutoPrompter + камера** (любая GGUF-модель + любой системный промт → `STRING` для любого движка) и **Neron Clarity** (обработка любых `IMAGE`-кадров и звука: стабилизация, антимерцание, грейдинг) не привязаны к MiniMax H3. Их можно использовать с **Wan, LTX Video** и другими движками ComfyUI. К H3 привязан только сам `Neron H3 Engine v2`.

**Установка:**

1. **ComfyUI Manager** → найти **Neron H3 Full Pipeline** → **Install** → перезапустить ComfyUI.
2. Или вручную: скопировать всю папку `Neron_H3_Full_Pipeline` в `ComfyUI/custom_nodes/` (или запустить `Neron_H3_Full_Pipeline\install.bat` и указать путь к ComfyUI).
3. Перезапустите ComfyUI.
4. Перетащите `Neron_H3_Full_Pipeline/workflows/Neron_H3_Full_Pipeline.json` на холст.
5. В **Load Image** загрузите свой первый кадр, в ноде **Промт** напишите идею ролика — и запускайте.

**Как работают кадры Clarity:** обычный запуск генерирует ролик один раз и останавливается на кадрах (кадры сразу показываются уже с текущими правками). Правите ползунки на карточках, затем **«✅ Применить ко всему видео»** — ролик целиком со звуком уходит в сохранение без повторной генерации; **«▶ Показать кадры»** пересчитывает только превью из уже готового видео. Чтобы загрузить кадры заново для ещё одной переработки, сначала нажмите **«↺ Сброс правок»** в блоке «Кадры» (правки хранятся в workflow и иначе перейдут на новое видео). Подробнее — в [`Neron_H3_Full_Pipeline/README.md`](Neron_H3_Full_Pipeline/README.md#как-работать-с-кадрами-neron-clarity).

**Модели** (≈ 44.5 ГБ H3 + ≈ 11.4 ГБ LLM) ноды умеют докачивать сами; список файлов, ссылки и требования — в [`Neron_H3_Full_Pipeline/README.md`](Neron_H3_Full_Pipeline/README.md).

Турбо-LoRA `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` берётся из репозитория авторов [lightx2v/Minimax-h3-Turbo](https://huggingface.co/lightx2v/Minimax-h3-Turbo).

---

## 2. Neron Image — Krea 2

Одна нода для генерации картинок по тексту до 2K на Krea 2 Turbo (официальные модели Comfy-Org): автопромптер для лёгких сцен, большой редактор и вход `prompt_text` для сложных сцен, форма кадра 1K / 1.5K / 2K, резкость, RU/EN-интерфейс и тема.

Плюс два режима, когда подключён вход `image` (картинка-источник):
- **Правка картинки (картинка → картинка)** — «поменяй платье на чёрное», «сделай ч/б», «перенеси в гостиную»: Krea 2 + LoRA правки (общая / тот же человек), всё, что не просили менять, сохраняется.
- **📐 Подогнать под размер (опция)** — приводит фото к выбранному формату (1:1, 16:9, 9:16, 4:5… или свой размер): недостающие края дорисовывает Flux Fill, оригинал остаётся без изменений. Пустое поле «что изменить» = только подгонка; заполненное = сначала подгонка, потом правка Krea Edit. Модели Flux Fill (~17,4 ГБ) качаются отдельным пакетом в «📥 Модели» только при необходимости.

**Установка:**

- **ComfyUI Manager** → найдите **Neron Image — Krea 2** → Install (Comfy Registry), или
- вручную: скопируйте папку [`ComfyUI-NeronImage`](ComfyUI-NeronImage/) в `ComfyUI/custom_nodes/` и перезапустите ComfyUI.
- Рабочий процесс: [`ComfyUI-NeronImage/workflows/Neron_Image_Krea2.json`](ComfyUI-NeronImage/workflows/Neron_Image_Krea2.json).
- Подробности: [`ComfyUI-NeronImage/README.md`](ComfyUI-NeronImage/README.md) (English: [`README_EN.md`](ComfyUI-NeronImage/README_EN.md)).

---

## 3. Neron H3 Fast

Лёгкий движок MiniMax H3 без тяжёлой обвязки: **промпт (+ первый кадр) → видео со звуком**. Рассчитан на слабые ПК (8 ГБ VRAM, 32 ГБ RAM, быстрый SSD), проверен на 16 ГБ VRAM + 47 ГБ RAM. В пакете:
- **⚡ Neron H3 Fast** — движок: `prompt`, `seconds` (0–15), `size` (авто 576p по кадру / 1024×576 / 576×1024 / 768×448 / нативно 1344×768), `mode` (⚡ Быстро 8 шагов / 🎯 Средне 6 шагов), `seed`; опциональные входы `prompt_in` (STRING с провода, например `RESPONSE` автопромптера — заменяет текст поля `prompt`), `image`, `last_image`, `mid_frame_1`, `mid_frame_2` (якоря раскадровки ~1/3 и ~2/3). Выходы `video`, `audio`, `last_frame`.
- **🔼 Neron H3 Fast — апскейл** — самостоятельная нода `image → image` (ставится после Clarity): цифровой Ланцош ×1.5/×2 (для видео, 2–3 с) или модель-нейросеть из `models/upscale_models` (чуть чище, но на видео 4–12 минут — только фото/короткие клипы).
- Оформление в стиле Neron Clarity (RU/EN, цветные секции, ползунки, справка/сброс). Модели (≈ 44.5 ГБ H3 + модели апскейла) докачиваются сами при первом запуске (с докачкой после обрыва).
- Процессы: `Neron_H3_Fast/workflows/Neron_H3_Fast.json` (голый движок) и `Neron_H3_Fast_Clarity.json` (Fast → Neron Clarity → апскейл → видео; Clarity берётся из Neron H3 Full Pipeline).
- Подробности, замеры и опции (AutoPrompter снаружи): [`Neron_H3_Fast/README.md`](Neron_H3_Fast/README.md).

---

## 4. Neron Animate — оживление фото (Wan Animate 2)

Одна нода для ComfyUI: **фото персонажа + видео-донор → персонаж с фото повторяет движение из видео**. Движок — **Wan Animate 2** из ядра ComfyUI 0.49+ (без скелета и извлечения поз). Пустой `prompt` сохраняет сцену, фон, свет и одежду с фото; непустой — переписывает образ по описанию. Длинные ролики до **30 с** считаются кусками по 81 кадру с продолжением движения.

- **🎬 Neron Animate** — режимы **🎯 Стандарт** (6 шагов + LoRA, ≈ 2:24 на 81 кадр 480×848) и **⚡ Дистилл** (10 шагов, ≈ 3:30–3:45), размеры 480×848 / авто по фото / 848×480 / 832×480 / 640×640 / свой, эксперт-настройки, RU/EN, авто-докачка моделей кнопкой «📥 Модели».
- **👁 Опиши фото** — необязательная кнопка: локальная Qwen3.5-9B заполняет `prompt` двумя строками (персонаж + фон) по фото из `LoadImage → photo`.
- **✨ Студия** — правка готового ролика **без перегенерации**. Превью «до/после» идут с шагом 20 кадров и включают последний кадр. Можно выбрать любой кадр и двигать ползунки с живым предпросмотром. «Проверить концовку» показывает последние четыре секунды. «Сохранить видео» запускает подключённую ноду Save Video. Для цветокоррекции и стабилизации нужен **Neron H3 Full Pipeline** (`neron_clarity_studio`); без него можно посмотреть и сохранить оригинал.
- **Плавно между правками** включено по умолчанию. Закрепи начальное значение кнопкой ◇ и измени тот же ползунок на следующем выбранном кадре. Студия рассчитает значения на всех промежуточных кадрах отдельно для каждого параметра. Для резкой смены сними галочку.
- **0.4.0** — цветокор блоков по фото (`color_lock`, по умолчанию 0.85), экспериментальная мимика (CLIP Vision на каждый блок + YuNet, если установлен OpenCV и `models/neron_face/yunet.onnx`), черновик до подтверждения в Студии (включая старые графы и API), масштаб кадра и просмотр полного ролика.
- Установка: **ComfyUI Manager** → **Neron Animate** (Comfy Registry) или скопировать папку [`Neron_Animate`](Neron_Animate/) в `ComfyUI/custom_nodes/`.
- Рабочий процесс: [`Neron_Animate/workflows/Neron_Animate.json`](Neron_Animate/workflows/Neron_Animate.json) (LoadImage + LoadVideo + Neron Animate + SaveVideo + памятка).
- Модели Wan Animate 2 (≈ 24 ГБ на режим) докачиваются из ноды; подробности, замеры и ограничения — в [`Neron_Animate/README.md`](Neron_Animate/README.md).

---

## 5. Neron Audio Studio 3.0 — студия, генератор песен и продолжение в ComfyUI

Студия для музыки и клипов: всё собирается и слушается прямо на нодах, кнопка Queue нужна только для генерации и сохранения. Один пакет, встроенная тема и RU/EN. **Ноды автономные:** у них стандартные типы ComfyUI (AUDIO, VIDEO, IMAGE), поэтому Пульт, «Готовый клип», DJ-пульт, барабаны, пианино, генератор песен и остальные можно встраивать в любой процесс, а не только в Full Studio (подробности — в README пакета).

- **Готовый рабочий стол** — [`Neron_Audio_Studio/workflow/Neron_Audio_Studio_v3.0_Full_Studio.json`](Neron_Audio_Studio/workflow/Neron_Audio_Studio_v3.0_Full_Studio.json): все инструменты уже подключены, для первого звука достаточно встроенного примера.
- **Генератор песен (Neron Song Generator)** — песня по описанию на выбор: **Быстро · Flash** (ACE Music V1 Flash, 6,92 ГБ) или **Качество · XL** (ACE-Step 1.5 XL SFT, 15,21 ГБ); локальный LLM-директор Qwen3.5-9B пишет текст и описывает музыку, «Ещё дубль» даёт новый вариант, «Открыть в студии» переносит песню к Пульту. Модели, Qwen, `llama-server` и CUDA-библиотеки скачиваются **сами** при первом запуске (кнопка «Модели» — для ручной загрузки и докачки), проверка SHA-256.
- **Продолжение музыки («Продолжить»)** — XL берёт до 24 последних секунд сведённого звука как образец и дописывает 4 / 8 / 16 тактов; «▶ Переход» даёт послушать стык, «Ещё» дописывает полученный файл. Результаты — `output/audio/NeronSong_*.flac` и `Neron_Continue_*.flac`.
- **Барабаны, пианино, сэмплер, «Студия»** — бит, мелодия и трек целиком: пианоролл, секвенсор, эффекты (эхо, реверб, задержка, хорус), сборка в WAV. Барабаны и пианино играют **любые свои сэмплы** (WAV/FLAC/OGG/MP3): папка = инструмент, библиотека — `input/Neron_Drums/<кит>/<папка>/`, в пианино — группа «Сэмплы из папок» с транспонированием от ноты записи (root).
- **Пульт (Neron Mixer)** — сердце студии: каналы с громкостью, балансом, LOW/MID/HIGH, ревербом и комнатой; монтаж дорожки (разрезать / сдвинуть / обрезать); видео под музыку, «ПО ДЛИНЕ ВИДЕО» и «ПО ДЛИНЕ ЗВУКА» (короткий ролик зацикливается, пока не кончится музыка), сохранение WAV (`output/Neron_Mixes/`) и mp4 (`output/Neron_Videos/`).
- **Видео ×24 → Пульт** — до 24 роликов подряд, точная склейка по кадрам; **Видео-сэмплер** между ними — переходы, резы и перестановка.
- **Neron Field / Поле** — общее поле в духе Playlist FL Studio: склейка до 24 роликов по кадрам и до 8 дорожек со звуком в одном окне.
- **DJ-пульт** — две деки, кроссфейдер, синхронизация темпа, лупы и запись сведения; плюс генераторы звука, танцор и танцевальный клип.
- **🎨 Тема студии (NeronAudioTheme)** — цвета, роли нод, свечение, готовые темы, генератор темы из цвета или картинки; RU/EN-переключатель в панели темы.
- **Установка:** **ComfyUI Manager** → **Neron Audio Studio** (Comfy Registry) или скопировать папку [`Neron_Audio_Studio`](Neron_Audio_Studio/) в `ComfyUI/custom_nodes/` и перезапустить ComfyUI (зависимости `soundfile` и `imageio-ffmpeg` ставятся автоматически). Подробности, модели и рецепты — в [`Neron_Audio_Studio/README.md`](Neron_Audio_Studio/README.md).

---

## 6. Neron H3 Cinema — максимум качества MiniMax H3

Движок для роликов 1–15 с из стартового фото: длинный ролик собирается цепочкой коротких блоков 3–5 с (сетка H3 `17k+5`) со звуком — каждый следующий блок продолжает хвост прошлого (22 кадра + звук) через `Add Guide for MiniMax H3`, перехлёст срезается, звук сводится плавно, цвет подтягивается по стыку. Внутри:

- **🔥 Качество 12 шагов** (по умолчанию) и другие режимы; лёгкие LoRA качества прямо в генерации (`fal/MiniMax-H3-Realism-People-LoRA` ×0.7 + `Zakyrie/minimax-h3-beauty-clarity-enhancer` ×0.7).
- **Живое превью по шагам** (TAEH3, 22,7 МБ) и плеер `.h3latent` на ноде — кадры видны прямо во время сэмплинга и после каждого блока.
- **🎬 Motion Fix (Temporal Upscaler V2, De-Smear)** — растягивает быстрые участки по времени 2×/3×/4× и чинит их в 2 шага.
- **Финал 2K** — `RelayVSR ×2` (родные ноды ComfyUI) или Ланцош ×2 / без апскейла; пресеты формата 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 или «как на фото».
- **🧠 Neron AutoPrompt** — автопромптер на локальной LLM (Qwen3.5-9B): идея + фото → готовый промт MiniMax H3 из 6 блоков (системник `prompts/H3_Cinema_Director_EN.txt`, без NSFW).

**Процессы:** [`Neron_H3_Cinema/workflows/Neron_H3_Cinema.json`](Neron_H3_Cinema/workflows/Neron_H3_Cinema.json) (простой: Load Image → Neron H3 Cinema → Create Video → Save Video) и [`Neron_H3_Cinema_Modular.json`](Neron_H3_Cinema/workflows/Neron_H3_Cinema_Modular.json) (модульный конструктор: AutoPrompt → Prompt → Cinema ← Seed + LoRA Stack → Clarity → Upscale → Face Detail → H3 Pult → Neron Video Save; Face Detail по умолчанию bypass).

**Замер (RTX 5070 Ti 16 ГБ / 47 ГБ RAM):** 15 с → 4 блока × 107 кадров → **11 мин 19 с**, выход 1536×2304, 24 fps + звук 32 кГц.

**Установка:** в Comfy Registry пока нет — скопируйте папку [`Neron_H3_Cinema`](Neron_H3_Cinema/) в `ComfyUI/custom_nodes/` и перезапустите ComfyUI. Модели (H3, LoRA качества, TAEH3, RelayVSR, SeedVR2, Qwen3.5-9B GGUF, llama-server) докачиваются из ноды сами. Подробности — в [`Neron_H3_Cinema/README.md`](Neron_H3_Cinema/README.md).

---

## 7. Neron LTX Engine — LTX 2.5 одной нодой

Генератор **LTX 2.5** по процессу Neron «LTX 2.5 Pure 2K/3K»: видео и звук за один проход, первый / два промежуточных / последний кадр, плавность ×2 (RIFE), только встроенные ноды ComfyUI. В пакете:

- **🎬 Neron LTX Engine** — режимы Качество / Быстро, длительность, выбор видеокарты (Авто); эксперт-настройки. Модели (≈ 36 ГБ: LTX 2.5 22B, Gemma 4 12B, видео- и аудио-VAE, RIFE; в `packs.json` — зеркало `comfyicu/LTX-2.5`) докачиваются из окна «📥 Модели».
- **🎬 Neron LTX AutoPrompter** — автопромптер под LTX 2.5 (бриф + камера + кадры → подробный промт со звуком); Qwen3.5-9B и llama-server находит или скачивает сам.

**Процессы:** [`Neron_LTX_Engine/workflows/Neron_LTX_Engine.json`](Neron_LTX_Engine/workflows/Neron_LTX_Engine.json) и [`Neron_LTX_AutoPrompter.json`](Neron_LTX_Engine/workflows/Neron_LTX_AutoPrompter.json). Подробности и замеры — в [`Neron_LTX_Engine/README.md`](Neron_LTX_Engine/README.md) (RU/EN).

**Установка:** в Comfy Registry пока нет — скопируйте папку [`Neron_LTX_Engine`](Neron_LTX_Engine/) в `ComfyUI/custom_nodes/` и перезапустите ComfyUI (llama-server для AutoPrompter нода скачивает сама).

---

## 8. Neron SCAIL — замена героя в видео (SCAIL-2)

Одна нода: **фото нового героя + видео-донор → герой с фото заменяет человека в ролике**, а фон, поза, мимика, движение и свет остаются от донора. Модель — **SCAIL-2** (Wan 2.1 14B), маски **SAM 3.1** по тексту.

- До **81 кадра** одним проходом; длинные ролики до **30 с** — кусками 81 кадр с перекрытием 5.
- Режимы **⚡ Турбо** (6 шагов) и **🎯 Максимум** (40 шагов, точнее и в разы дольше); модели докачиваются из ноды.
- **Промпт сцены** или мини-поле **«Пожелание»** (`idea`, например «кот танцует вместо девушки») — локальная Qwen3.5-9B переводит и склеивает с описанием сцены; при пустом промпте сцена заполняется автоматически.
- **✨ Студия** — правка кадров готового ролика без перегенерации (карточки, «до/после», «Применить и передать»).
- Замер (RTX 5070 Ti 16 ГБ, ⚡ Турбо, 896×512): 48 кадров — 106 с; 121 кадр (5 с) — 291 с.

**Процесс:** [`Neron_SCAIL/workflows/Neron_SCAIL.json`](Neron_SCAIL/workflows/Neron_SCAIL.json). Подробности, ограничения и модели — в [`Neron_SCAIL/README.md`](Neron_SCAIL/README.md).

**Установка:** в Comfy Registry пока нет — скопируйте папку [`Neron_SCAIL`](Neron_SCAIL/) в `ComfyUI/custom_nodes/` и перезапустите ComfyUI (нужен `huggingface_hub` в окружении ComfyUI — в Desktop уже есть). Тестовая версия.

---

## 9. Neron H3 Замена героя / Hero Swap

Меняет человека в клипе на человека с фото: движение, камера, свет и звук — из клипа. Три режима: **🧍 весь облик** (внешность и одежда с фото), **🙂 лицо и причёска** (голова с фото, тело и одежда — из клипа), **👤 только лицо**.

- Движок: MiniMax H3 **Ref2VA** + **LoRA Character Swap V1.5**; **SAM 3.1** ведёт маску человека, **BiRefNet** — точная вклейка по альфе и зачистка старых волос; «🎬 фон одним слоем» для «всего облика» при неподвижном окружении.
- До **60 с**: до 15 с — один проход, дольше — кусками с перекрытием (по умолчанию 22 кадра); незавершённые длинные прогоны можно продолжить после сбоя.
- **✨ Студия** — просмотр и сохранение результата без повторного запуска H3.
- Замер (RTX 5070 Ti 16 ГБ, 480×864): 3 с — 3–4 мин; 5 с 480p — 5–7 мин.

**Процесс:** [`Neron_H3_Swap/workflows/Neron_H3_Swap.json`](Neron_H3_Swap/workflows/Neron_H3_Swap.json). Дисклеймер, настройки и ограничения — в [`Neron_H3_Swap/README.md`](Neron_H3_Swap/README.md); история разработки — в [`Neron_H3_Swap/PLAN.md`](Neron_H3_Swap/PLAN.md).

**Установка:** в Comfy Registry пока нет — скопируйте папку [`Neron_H3_Swap`](Neron_H3_Swap/) в `ComfyUI/custom_nodes/` и перезапустите ComfyUI. Тестовая версия: используйте только с согласия людей на фото и в видео.

---

## Лицензия / License

Код всех пакетов в этом репозитории распространяется по лицензии **Neron ComfyUI Nodes — Non-Commercial License** (полный текст — в файле [LICENSE](LICENSE)):

- **Только личное некоммерческое использование.** Коммерческое использование, платные продукты и сборки, платные курсы и подписки, платные облачные GPU-сервисы и боты, монетизированные платформы — только по отдельной коммерческой лицензии автора.
- **Обязательная атрибуция.** В любых копиях, форках и сборках должны сохраняться уведомление об авторских правах, имя автора **neron43** и ссылка на оригинальный репозиторий: https://github.com/neron5480-cell/neron43.
- **Запрет ребрендинга и перелицензирования.** Нельзя убирать или заменять бренд «Neron», переименовывать пакет/ноды под другой бренд, перелицензировать код (в т.ч. под MIT, Apache-2.0, GPL) или выдавать его за свою работу без письменного разрешения автора.

All packages in this repository are licensed under the **Neron ComfyUI Nodes — Non-Commercial License** (full text: [LICENSE](LICENSE)):

- **Personal, non-commercial use only.** Commercial use, paid products and bundles, paid courses and subscriptions, paid cloud GPU services and bots, monetized platforms require a separate commercial license from the author.
- **Mandatory attribution.** All copies, forks and bundles must keep the copyright notice, the author name **neron43** and a working link to the original repository: https://github.com/neron5480-cell/neron43.
- **No rebranding, no relicensing.** You may not remove or replace the “Neron” branding, rename the package/nodes to another brand, relicense the code (including under MIT, Apache-2.0 or GPL), or present it as your own work without written permission from the author.

Author: **Roman (neron43)** · GitHub: https://github.com/neron5480-cell · Civitai: https://civitai.com/user/neron43

Model weights, ComfyUI and third-party libraries are **not** part of the package code and remain under their own licenses.
