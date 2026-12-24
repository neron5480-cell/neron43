# Neron Nodes for ComfyUI

Здесь четыре проекта для ComfyUI:

| Проект | Что это | Где ставить |
|---|---|---|
| **Neron H3 Full Pipeline** | Картинка + идея → автопромт (локальная LLM) → видео со звуком на MiniMax H3 → чистка/грейдинг кадров → MP4. Один пакет, 7 нод + встроенная нода «Промт», без лишнего. | ComfyUI Manager → **Neron H3 Full Pipeline** (Comfy Registry) или папка [`Neron_H3_Full_Pipeline`](Neron_H3_Full_Pipeline/) |
| **Neron Animate** | Оживление фото по видео-донору на Wan Animate 2: одна нода, пустой `prompt` = сцена как на фото, длинные ролики до 30 с кусками, два режима (стандарт / дистилл), «👁 Опиши фото», цветокор по фото и мимика, черновик → «✨ Студия» (правка кадров, полировка Clarity и просмотр перед передачей в граф без перегенерации). | ComfyUI Manager → **Neron Animate** (Comfy Registry) или папка [`Neron_Animate`](Neron_Animate/) |
| **Neron H3 Fast** | Лёгкое ядро MiniMax H3 для слабых ПК (8 ГБ VRAM / 32 ГБ RAM): промпт (+ кадр) → видео со звуком, 6–8 шагов, авто-докачка моделей, отдельная нода апскейла, оформление в стиле Clarity. | ComfyUI Manager → **Neron H3 Fast** (Comfy Registry) или папка [`Neron_H3_Fast`](Neron_H3_Fast/) |
| **Neron Image — Krea 2** | Одна нода вместо двадцати: text-to-image до 2K на Krea 2 Turbo, правка фото (картинка → картинка) и опциональная подгонка под любой формат через Flux Fill, автопромптер, RU/EN, тема. | ComfyUI Manager → **Neron Image — Krea 2** (Comfy Registry) или папка [`ComfyUI-NeronImage`](ComfyUI-NeronImage/) |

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
- **⚡ Neron H3 Fast** — движок: `prompt`, `seconds` (0–15), `size` (авто 576p по кадру / 1024×576 / 576×1024 / 768×448 / нативно 1344×768), `mode` (⚡ Быстро 8 шагов / 🎯 Средне 6 шагов), `seed`; опциональные входы `image`, `last_image`, `mid_frame_1`, `mid_frame_2` (якоря раскадровки ~1/3 и ~2/3). Выходы `video`, `audio`, `last_frame`.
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

## Лицензия

MIT — см. [LICENSE](LICENSE).
