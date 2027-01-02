# 🎬 Neron Animate — оживление фото на Wan Animate 2

English version: [English](#english).

**Что это.** Одна нода для ComfyUI: **фото персонажа + видео-донор → персонаж с фото повторяет движение из видео**.
Движок — **Wan Animate 2** (Wan-Video / Alibaba) из ядра ComfyUI 0.49+: без скелета и извлечения поз, модель сама
берёт сырые кадры донора (reference image + driving video). Лицо, причёска и одежда — с фото.
**Пустой `prompt`** — сцена, фон, свет и одежда остаются как на фото (проверено: лучший результат). Непустой текст
перезаписывает сцену/образ по описанию. Длинные ролики (до **30 с**) считаются кусками по 81 кадру с продолжением
движения. Кнопка «👁 Опиши фото» заполняет `prompt` по фото локальной vision-моделью Qwen3.5-9B (необязательно).
Кнопка **«✨ Студия»** в шапке ноды открывает правку готового ролика **без перегенерации**: кадры последнего рендера
остаются в RAM, показываются превью «до/после» со шторкой, карточки кадров и полировка Clarity (стабилизация,
антимерцание, судья по движению RAFT, грейдинг) → полный просмотр со звуком → «Сохранить видео» → Save Video.

**Изменение в 0.4.0:** обычный запуск создаёт черновик. Все три выхода ждут подтверждения в Студии.
Это касается и старых графов, и вызовов через API. Повторный запуск заменяет ролик в памяти.
Параметр «Цвет по фото» (0–1, по умолчанию 0,85) корректирует яркость, контраст, света, оттенок и
насыщенность каждого блока относительно фото. Последний исправленный кадр передаётся в следующий блок.
Если освещение в сцене должно меняться, уменьши значение. Утраченные детали в пересветах не восстанавливаются.

«Мимика» — экспериментальный режим. Для каждого блока используется соответствующий кадр донора в CLIP Vision.
Если установлены OpenCV и `models/neron_face/yunet.onnx`, дополнительно усиливаются детали глаз и рта
самого крупного лица на видео-доноре. Скачивания нет. Сравни режимы с одним сидом, особенно на мелких лицах.

Проверено на живом ComfyUI 0.49.3: RTX 5070 Ti 16 ГБ VRAM, 47 ГБ RAM, Windows. Замеры на 81 кадр 480×848:

| Режим | Что внутри | Шаги | Время на 81 кадр |
|---|---|---|---|
| 🎯 Стандарт (по умолчанию) | база Wan Animate 2 (int8) + LoRA lightx2v | 6, cfg 1.0, sampler lcm | ≈ **2:24** (143.7 с) |
| ⚡ Дистилл | одна дистиллированная Wan Animate 2 (int8), без LoRA | 10, cfg 1.0, sampler lcm | ≈ **3:30–3:45** |

Качество на тесте у обоих режимов хорошее; стандарт быстрее и детали чуть чётче. Кэш поз: `cpu` + `int8`
(безопасно для 16 ГБ VRAM, ≈ 6 ГБ оперативки).

**Длинные ролики** (стандарт, 480×848; на каждый кусок — свой проход ≈ 2:24):

| Длительность | Кадров (24 к/с) | Куски (кадров) | Время ≈ |
|---|---|---|---|
| до 3.4 с | 5–81 | один проход | 2:24 |
| 5 с | 121 | 2 (41 + 81) | ≈ 3:40 (замерено: 3:38–3:40) |
| 10 с | 241 | 3 (81 + 81 + 81) | ≈ 7:40 (замерено: 7:40) |
| 15 с | 362 | 5 (45 + 81×4) | ≈ 11:40 |
| 20 с | 481 | 6 (81×6) | ≈ 15:20 |
| 30 с | 721 | 9 (81×9) | ≈ 23 мин |

Дистилл — примерно в 1.4–1.5 раза дольше. VRAM с числом кусков не растёт (куски идут по очереди).
Если донор короче — берётся вся его длина после «начать с секунды». План кусков — та же математика, что в
официальном шаблоне `video_wan_animate2.json`: первый кусок короче (4k+1), дальше по 81 кадру; каждый следующий
продолжает прошлый (`continue_motion` — последний кадр, `video_frame_offset`, 1 кадр перекрытия отбрасывается),
в конце склейка и точная обрезка хвоста. Сид куска = `seed + номер куска`; звук донора — на всю длину.

## Нода

**🎬 Neron Animate** (категория `Neron/Animate`)

Входы: **`photo`** (IMAGE, фото персонажа, LoadImage) и **`video`** (VIDEO, видео-донор, LoadVideo) — оба подключаются
проводом; в самой панели ноды их нет.

После подтверждения: **`video`** (VIDEO → Save Video), **`frames`** (IMAGE), **`fps`** (FLOAT — как у донора).

Панель (тёмная, как у Neron LTX Engine / H3):

- **Главное:** `prompt` (по умолчанию **пусто** — как на фото; при желании две строки `Character Description:` и
  `Background description:`), кнопка **«👁 Опиши фото»** под ним, `pose_prompt` (что происходит: танец, шаги, жесты),
  `seconds` (1.0–30.0 с; под слайдером — число кадров/кусков и оценка времени), `size` (📱 480×848 · портрет —
  по умолчанию, 🤖 авто по фото, 🖥 848×480, 🖥 832×480, ⬛ 640×640, 🔧 свой размер — тогда под выбором размера
  появляются поля **Ширина × Высота** в пикселях, 128–1280 кратно 16), `quality` (🎯 Стандарт / ⚡ Дистилл).
- **⚙ Эксперт** (кнопка в шапке, состояние помнится в графе): `seed` (+🎲), `steps` (0 = авто: 6 / 10), `cfg`, `shift`,
  `pose_strength`, `pose_start`, `pose_end`, `ref_strength`,
  `skip_sec` («начать с секунды» донора), `keep_audio` (звук донора в результат), `negative` (стандартный негатив Wan),
  `cache_device` (cpu/gpu), `cache_dtype` (int8/default/int4).
- **Шапка:** «✨ Студия» (см. ниже), часы прогона ⏱, «⚙ Эксперт», «🌐 RU/EN» (весь интерфейс и справка на двух языках, запоминается).
- **Кнопки:** «📥 Модели» (окно с файлами обоих режимов, прогресс, докачка после обрыва, токен при необходимости),
  «↺ Сброс» (вернуть значения по умолчанию), «❓ Справка».
- **Статус:** этапы движка (донор → текст → модель → движение → куски: генерация → декод → сборка) и прогресс
  сэмплинга; для длинного ролика — «Кусок 2/3 · Генерация» и шаги 0–6/10.
- **Лента кадров:** миниатюры идут с шагом 20 кадров (1, 21, 41, …), последний кадр виден всегда. Клик по миниатюре открывает
  студию на этом кадре. Лента и студия работают с последним рендером этой ноды в памяти сервера.

## ✨ Студия — правка готового ролика без перегенерации

Кнопка **«✨ Студия»** в шапке ноды (или клик по миниатюре/ленте) открывает полноэкранную мастерскую. После генерации
`NeronAnimate` отдаёт кадры (float32 CPU) и звук в кэш студии — **Wan Animate 2 заново не запускается**.

- **🎬 Сцена** — превью «до/после» через каждые 20 кадров и на последнем кадре. Для 30 секунд при 30 к/с это 46 превью. Клик по
  превью открывает этот кадр на весь экран.
- **🎞 Кадры** — список правок и та же лента миниатюр. Нажми на номер или миниатюру, чтобы открыть кадр.
- **Экран кадра** — «Показать целиком» возвращает весь кадр в окно. «Исходный размер» показывает его при 100%. В режиме «Сравнить до и после» потяни линию: слева оригинал, справа результат.
  Введи номер кадра и нажми Enter или листай кадры стрелками. ↶ убирает одну правку, «Убрать правки этого кадра» — все изменения, сделанные на этом кадре.
- **Плавно между правками** включено по умолчанию. На кадре 1 установи яркость 1,00 или нажми ◇ рядом с ползунком, чтобы закрепить текущее значение. На кадре 21 установи 1,20. Яркость изменится на каждом промежуточном кадре: на кадре 11 она будет 1,10. Резкость и другие параметры меняются независимо. Первая правка действует с выбранного кадра, последняя сохраняется до конца. Сними галочку, чтобы значения менялись сразу на кадрах правок.
  **Esc** → «Весь ролик · после» → «Сохранить видео». «Запомнить настройки» сохраняет только настройки в браузере.
- **Проверить концовку** — последние четыре секунды с правками. Останови видео там, где начинает меняться цвет, и закрепи насыщенность кнопкой ◇. Затем отрегулируй её на последнем кадре.
- **Сайдбар стены:** «Сохранить видео» обрабатывает кадры из памяти и запускает подключённые выходы.
  Имя файла задаёт Save Video. «🎛 Пресеты» — встроенные
  **look H3** и **Нейтрально (без полировки)** плюс свои (хранятся в этом браузере); **глобальная полировка Clarity**:
  стабилизация кадра и сила, антимерцание и сила, судья по движению (RAFT), защита кожи; «🧹 Выгрузить кадры из памяти».
- **Настройки** студии (карточки, глобальные параметры) хранятся в `properties.neron_animate_studio` ноды и
  переживают сохранение workflow; после перезагрузки страницы лента и студия подхватывают последний рендер сервера.

**Зависимости.** Ядро полировки — `neron_clarity_studio` из соседнего пакета **Neron H3 Full Pipeline**
(`processing`, `cards`, `relay`, `studio2`), если он установлен; без него студия всё равно листает кадры и умеет
«Сохранить оригинал» (Clarity ✓/— видно в шапке студии). В новой Студии стартовые настройки нейтральные.
Чтобы перейти из плеера к нужной карточке, останови видео и нажми «Править этот кадр».

**Замеры версии 0.3 (3 с, 72 кадра, 480×848, RTX 5070 Ti 16 ГБ, ComfyUI 0.49.3):** рендер Wan Animate 2 — 147 с; превью по ленте
холодное 5.3 с, тёплое (после правок) 0.9–1.1 с, без судьи RAFT 0.11 с; кадр «до/после» 67–170 мс; «Применить и
сохранить» 2.5 с (полировка 1.9 с, остальное — сборка mp4), файл `video/Neron_Studio_00001_.mp4` 1.4 МБ, h264 480×848
72 кадра + aac 44 кГц стерео 2.99 с. Кэш кадров ≈ 335 МБ RAM на 3 с 480×848 (хранится только последний рендер; живёт
до перезапуска ComfyUI, следующего рендера или кнопки «Выгрузить»). Временные превью-картинки лежат в `temp` и
чистятся при выгрузке/новом рендере. В синтетическом тесте 48 кадров 240×424 (без Wan): кэш 3.7 с, превью 2.4 с / 0.4 с,
сохранение 0.6 с — полировка идёт по всем кадрам и через границы кусков.

## Кнопка «👁 Опиши фото»

Смотрит фото из `LoadImage → photo` и заполняет `prompt` двумя строками официального формата Wan Animate 2:

```
Character Description: <кто в кадре: внешность, причёска, видимая одежда и детали>
Background description: <фон, поверхности, предметы, свет и настроение>
```

Модель описывает **только видимое на фото** (без позы, действий, домыслов; не видно обуви — не упоминает). Поле
заполняется — текст можно поправить или стереть (пусто = как на фото). Повторное фото берётся из кэша (sha1 файла,
`%TEMP%\neron_animate_captions.json`) мгновенно.

Что нужно (всё уже есть, если установлен пакет **Neron H3 Full Pipeline** / AutoPrompter Studio):

- `llama-server.exe` — ищется в `custom_nodes/*/…/neron_autoprompter_studio/vendor/`, `custom_nodes/*/vendor/`,
  `PATH` или в `NERON_ANIMATE_LLAMA_SERVER`;
- в `models/LLM/`: vision-модель `Qwen3.5-9B-…gguf` (предпочитается `…-NEO-MAX-Q8_0.gguf`) и `mmproj-F16.gguf`.

Как работает: перед запуском выгружает модели ComfyUI из VRAM (`free_memory`), поднимает llama-server на
свободном порту (`-ngl 999 -c 4096 --reasoning-budget 0` — Qwen3.5 иначе тратит весь ответ на «размышления»), шлёт фото (≤1024 px JPEG) и системный промпт, после ответа гасит сервер
(`taskkill /F /T`). Первый раз ≈ 7–10 с (загрузка ~10 ГБ весов), поэтому следующая генерация стартует холодной
(~+10–15 с). Кнопка не работает, пока очередь ComfyUI занята, и подсказывает, если сервера/модели нет.
Модель описания — необязательная часть пакета: без неё `prompt` можно заполнить вручную.

## Как пользоваться

1. `LoadImage` → `photo`: фото персонажа. План должен совпадать с донором (полный рост → полный рост, по грудь → по грудь).
2. `LoadVideo` → `video`: видео-донор с движением. Любой длины — берётся кусок под длительность ролика с начала
   (или с «начать с секунды» в эксперте).
3. `prompt`: оставь пустым (сцена и одежда как на фото) или нажми «👁 Опиши фото» / опиши сам; `pose_prompt` — что
   происходит. `seconds` — длительность (до 30 с), `size` — 480×848 по умолчанию.
4. Запусти граф, открой Студию. «Весь ролик · до» показывает рендер, «Весь ролик · после» — обработанный
   черновик. Просмотр использует временный MP4. После правок обнови просмотр.
5. «Сохранить видео» → `SaveVideo` (папка `output/video/...`). Закрытие окна оставляет правки в черновике.

Готовый workflow: `workflows/Neron_Animate.json` (LoadImage + LoadVideo + Neron Animate + SaveVideo + памятка).

## Модели

Официальные файлы **Comfy-Org/Wan-Animate-2** на Hugging Face (не gated). Кнопка «📥 Модели» в ноде скачивает
только то, чего не хватает, кладёт в правильные папки `models/...`, проверяет размер и заголовок safetensors,
докачивает с места обрыва (Range) и не качает файл заново, если он уже лежит.

| Файл | Куда | Размер | Для чего |
|---|---|---|---|
| `diffusion_models/wan_animate_2_int8_convrot.safetensors` | diffusion_models | 15.5 ГБ | база (стандарт) |
| `loras/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors` | loras | 0.7 ГБ | LoRA ускорения (стандарт, 6 шагов) |
| `diffusion_models/wan_animate_2_distill_int8_convrot.safetensors` | diffusion_models | 15.5 ГБ | дистилл (10 шагов) |
| `text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors` | text_encoders | 6.3 ГБ | энкодер текста (общий) |
| `clip_vision/clip_vision_h.safetensors` | clip_vision | 1.2 ГБ | CLIP vision, похожесть на фото (общий) |
| `vae/Wan2_1_VAE_bf16.safetensors` | vae | 0.25 ГБ | VAE видео (общий) |

Пакет `standard` ≈ 23.9 ГБ, `distill` ≈ 23.2 ГБ (общие файлы не качаются дважды). Если файлов выбранного режима нет,
нода не запускает генерацию и пишет в ошибке, чего не хватает, и что нажать «📥 Модели».

## Память и ограничения

- Модель 14B в int8 (15.5 ГБ) ComfyUI стримит сам. Кэш поз (ветка движения) в bf16 на 480×848/81 кадр ≈ 12.5 ГБ,
  int8 — вдвое меньше. `cpu` + `int8` — рабочий безопасный вариант для 16 ГБ VRAM; `gpu` быстрее, если влезает.
- Больше кадров/пикселей — дольше и риск нехватки памяти. При нехватке памяти нода подсказывает, что уменьшить.
- Один персонаж в кадре. Длинный ролик считается кусками; стыки кусков могут давать мелкие различия мимики/деталей.
- Разный план фото и донора — персонаж «плывёт»; активная камера в доноре — лучше статичная; фон в промпте описывай
  словами, а не «как на фото».

## Установка

Скопировать папку `Neron_Animate` в `ComfyUI/custom_nodes/` и перезапустить ComfyUI. Зависимостей сверх ComfyUI нет
(нужно ядро ComfyUI 0.49+ с нодами Wan Animate 2). Для кнопки «👁 Опиши фото» — `llama-server` и Qwen3.5-9B+mmproj
(см. выше); без них всё остальное работает. Для полировки в «✨ Студии» — пакет **Neron H3 Full Pipeline**
(`neron_clarity_studio`) в `custom_nodes`; без него студия листает кадры и передаёт оригинал в граф.

## Изменения и лицензия

- **v0.4.2:** подписи версии в готовом workflow приведены к 0.4.2.
- **v0.4.1:** «✨ Студия»: независимые правки кадров с плавным переходом между ними (ползунки вживую, ◇ — закрепить значение), превью через каждые 20 кадров и на последнем кадре, кнопка «Проверить концовку», «Сохранить видео» вместо «Применить и передать».
- **v0.4.0:** сверка цвета блоков с фото, режим мимики, черновик, масштаб кадра и просмотр полного ролика перед передачей в граф.
- **v0.3.4:** «🎞 Кадры»: ползунки стали отзывчивее — сначала картинка обновляется быстрым грейдингом (без
  stabilize/deflicker/RAFT), затем через ~0.45 с досчитывается полное качество; запросы кадра идут по одному и не
  копят очередь. «💾 Применить и сохранить»: результат явно пишет путь `output/video/Neron_Studio_….mp4` и размер,
  кнопки «▶ Открыть видео», «📋 Скопировать путь» и (после перезапуска ComfyUI) «📂 Показать в проводнике»; в панели
  ноды остаётся строка «💾 Сохранено из студии: output/…». Исходный ролик в ComfyUI / Save Video не меняется —
  готовый файл лежит отдельно в `output`.
- **v0.3.3:** поля «Ширина × Высота» для «🔧 свой размер» вынесены из «⚙ Эксперт» полностью: появляются под
  выбором «Размер кадра» только для своего размера; дублирующие ползунки из эксперта убраны.
- **v0.3.2:** «🔧 свой размер» стал наглядным: при его выборе прямо под селектором «Размер кадра» появляются поля
  «Ширина × Высота, пикс» (128–1280, кратно 16; Enter или потеря фокуса нормализует значение) — больше не нужно искать
  их в «⚙ Эксперт»; поля синхронизированы с ползунками эксперта, у пресетов скрыты.
- **v0.3.1:** язык панели при первом входе определяется по браузеру (`navigator.language`: `ru*` → RU, иначе EN), если
  пользователь ещё не переключал язык вручную; выбор «🌐 RU/EN» по-прежнему сохраняется в `localStorage`.
  Студия: кэш потоков RAFT-судьи сбрасывается при новом рендере и выгрузке кадров (кадры нового ролика могут получить
  тот же адрес в памяти — иначе судья взял бы потоки прошлого); имя сохранённого mp4 берётся прямо из `SaveVideo`;
  префикс с символами `<>:"|?*`, `..` или абсолютным путём — понятная ошибка (RU/EN) до полировки вместо сырого
  исключения; в заметке о длительности — тот же план кусков, что у движка (72 кадра → 73 слота); кнопка «↻ Повторить»
  после ошибки загрузки студии работает; закрытие студии во время «Применить и сохранить» больше не смешивает
  результат со следующим запуском. Превью стены считается по одному запросу за раз (быстрые переключения пресетов не
  копят запросы), а при возврате из кадра с правками старые картинки не перезапрашиваются и не дают 404, пока идёт
  пересчёт. Движок: OOM ловится и по типу `torch.cuda.OutOfMemoryError`; капшен: если llama-server не завершился —
  предупреждение в лог, запасной разбор reasoning чуть осторожнее (больше стоп-слов, не больше 12 строк).
- **v0.3.0:** **«✨ Студия»** в ноде `NeronAnimate` (без новой ноды): после генерации кадры и звук остаются в RAM
  (`studio.py`, роуты `POST /neron_animate/studio/{state,preview,frame,apply,release}`, событие `neron_animate.render`);
  лента из 12 миниатюр в панели; полноэкранная студия: превью «до/после» со шторкой, экран кадра с большой шторкой и
  перелистыванием (←/→, Пробел, Esc), карточки кадров Clarity (8 параметров, «с кадра N и дальше», ✚/↺/🗑/наследование),
  глобальная полировка (стабилизация, антимерцание, RAFT-судья, защита кожи, плавный переход), пресеты (look H3,
  Нейтрально, свои в localStorage), «Применить и сохранить» без перегенерации (mp4 h264+aac, префикс
  `video/Neron_Studio`), выгрузка кадров; состояние — в `properties.neron_animate_studio`; RU/EN. Ядро Clarity берётся
  из `neron-h3-full-pipeline` мягко (без него — просмотр и сохранение как есть). Исправлен план кусков для короткого
  ролика, не кратного 4n+1 (72 кадра → 73 слота вместо 69).
- **v0.2.0:** пустой `prompt` по умолчанию (сцена как на фото); длинные ролики до 30 с кусками (план как в официальном
  шаблоне); кнопка «👁 Опиши фото» (Qwen3.5-9B через llama-server, кэш по фото); динамическая заметка о кусках/времени;
  прогресс по кускам; в отчёт добавлены куски и сиды.
- **v0.1.0:** первая версия — один проход до 81 кадра, два режима, авто-докачка моделей.
- Код пакета — Neron ComfyUI Nodes — Non-Commercial License (см. [LICENSE](LICENSE)), автор: Роман (neron43), оригинал: https://github.com/neron5480-cell/neron43/tree/main/Neron_Animate · Civitai: https://civitai.com/user/neron43. Перелицензирование и ребрендинг запрещены; коммерческое использование — только по отдельной лицензии автора.
- Веса моделей — от Wan-Video / Alibaba и Comfy-Org, лицензия на странице модели; пакет их не распространяет, а скачивает
  с Hugging Face по кнопке.
- Движок использует нативные ноды ComfyUI: `UNETLoader`, `LoraLoaderModelOnly`, `WanAnimate2Cache`, `ModelSamplingSD3`,
  `CLIPLoader`, `CLIPTextEncode`, `CLIPVisionLoader`, `CLIPVisionEncode`, `VAELoader`, `WanAnimate2ToVideo`,
  `BasicScheduler`, `KSamplerSelect`, `SamplerCustom`, `TrimVideoLatent`, `VAEDecode`, `CreateVideo`.
- Загрузчик (`downloader.py`) — тот же, что у 🖼 Neron Image и 🎭 Neron H3 Swap.

---

## English

**What it is.** One ComfyUI node: **character photo + driving video → the character from the photo performs the motion
from the video**. Engine: **Wan Animate 2** (Wan-Video / Alibaba) shipped in ComfyUI 0.49+, end-to-end — no skeleton,
no pose extraction: raw driving frames are fed to the model (reference image + driving video). Identity, hair and outfit
come from the photo. **Empty `prompt`** — scene, background, light and outfit stay as in the photo (tested: best result).
Non-empty text overrides the scene/look with your description. Long clips (up to **30 s**) are generated in chunks of
81 frames continuing the motion. The «👁 Describe photo» button fills `prompt` from the photo with a local vision model
Qwen3.5-9B (optional). The **«✨ Studio»** button in the node header edits the rendered clip **without re-rendering**:
the latest render's frames stay in RAM, with before/after previews and a curtain, Clarity frame cards and polish
(stabilisation, anti-flicker, RAFT motion judge, grading) → watch the full draft → Save video → Save Video.

**0.4.0:** Run creates a draft and holds all outputs until Studio approval, including older graphs and API runs.
Reference colour (default 0.85; 0 disables it) corrects every block against the photo before passing the last
frame to the next block. Experimental Expression refreshes CLIP Vision per block. With local OpenCV and
`models/neron_face/yunet.onnx` it also enhances eye and mouth detail on the largest detected donor face.

Measured on ComfyUI 0.49.3, RTX 5070 Ti 16 GB VRAM, 47 GB RAM, Windows, 81 frames at 480×848:

| Mode | Contents | Steps | Time per 81 frames |
|---|---|---|---|
| 🎯 Standard (default) | Wan Animate 2 base (int8) + lightx2v LoRA | 6, cfg 1.0, lcm | ≈ **2:24** (143.7 s) |
| ⚡ Distill | single distilled Wan Animate 2 (int8), no LoRA | 10, cfg 1.0, lcm | ≈ **3:30–3:45** |

Quality is on par in tests; standard is faster with slightly crisper details. Pose cache: `cpu` + `int8`
(safe for 16 GB VRAM, ≈ 6 GB RAM).

**Long clips** (standard, 480×848; each chunk is its own pass ≈ 2:24):

| Length | Frames (24 fps) | Chunks (frames) | Time ≈ |
|---|---|---|---|
| up to 3.4 s | 5–81 | one pass | 2:24 |
| 5 s | 121 | 2 (41 + 81) | ≈ 3:40 (measured: 3:38–3:40) |
| 10 s | 241 | 3 (81 + 81 + 81) | ≈ 7:40 (measured: 7:40) |
| 15 s | 362 | 5 (45 + 81×4) | ≈ 11:40 |
| 20 s | 481 | 6 (81×6) | ≈ 15:20 |
| 30 s | 721 | 9 (81×9) | ≈ 23 min |

Distill is ≈ 1.4–1.5× slower. VRAM does not grow with the number of chunks (they run sequentially). A shorter donor
is used up to its full length after "start at second". The chunk plan uses the same math as the official
`video_wan_animate2.json` template: the first chunk is shorter (4k+1), then 81-frame chunks; every next chunk continues
the previous one (`continue_motion` — its last frame, `video_frame_offset`, one overlap frame dropped), then frames are
stitched and trimmed to the exact count. Chunk seed = `seed + chunk index`; donor audio spans the whole clip.

### Node

**🎬 Neron Animate** (`Neron/Animate`). Inputs: **`photo`** (IMAGE, LoadImage) and **`video`** (VIDEO, LoadVideo) —
both are wired inputs. Outputs: **`video`** (VIDEO → Save Video), **`frames`** (IMAGE), **`fps`** (FLOAT).

Panel: Main (`prompt` — **empty by default** = as in the photo, or two lines `Character Description:` /
`Background description:`; the **«👁 Describe photo»** button under it; `pose_prompt`; `seconds` 1.0–30.0 with a live
note showing frames/chunks and estimated time; `size` — when custom size is selected, **Width × Height** number fields
appear right under it, 128–1280 multiple of 16; `quality`), **⚙ Expert** (`seed`+🎲, `steps` 0 = auto 6/10, `cfg`,
`shift`, `pose_strength`, `pose_start`, `pose_end`, `ref_strength`, `skip_sec`,
`keep_audio`, `negative`, `cache_device`, `cache_dtype`), run clock ⏱, 🌐 RU/EN switch, buttons «📥 Models» (both modes,
progress, resume, token if ever needed), Reset, Help, stage status and sampling progress (per chunk for long clips).
The strip shows frames 1, 21, 41, … and always includes the final frame. Click a thumbnail to open that frame.
The strip and the studio work with the latest render of this node kept in server memory.

### ✨ Studio — edit the rendered clip without re-rendering

After generation `NeronAnimate` hands the frames (float32 CPU) and audio to the studio cache — **Wan Animate 2 is not
run again**.

- **🎬 Scene** — before/after previews every 20 frames plus the last frame (46 previews for 30 seconds at 30 fps). Click a
  preview to open that frame full screen.
- **🎞 Frames** — edit summary and the same thumbnail strip. Click a frame number or thumbnail to open it.
- **Frame screen** — Show full frame centers the image, Actual size shows 100%. Drag the divider to compare the original and the result.
  Enter a frame number or step with the arrow keys. ↶ removes one slider edit.
- **Blend between edits** is on by default. Pin brightness at 1.00 on frame 1 with ◇ and set it to 1.20 on frame 21. Every intervening frame is graded, reaching 1.10 at frame 11. Each slider is independent. The first edit starts on its own frame and the last value holds through the end. Turn blending off for step changes.
  **Esc** → Full clip · after → Save video. Remember settings stores a browser preset only.
- **Review ending** plays the final four seconds with edits. Pin saturation with ◇ where the shift begins, then adjust it on the last frame.
- **Wall sidebar** — Save video processes the cached frames and runs downstream nodes.
  Save Video sets the filename. «🎛 Presets» — built-in **look H3** and **Neutral (no
  polish)** plus your own (kept in this browser); **Clarity global polish** — frame stabilisation and strength,
  anti-flicker and strength, RAFT motion judge, skin protection; «🧹 Drop frames from RAM».
- **Settings** (cards and globals) are stored in `properties.neron_animate_studio` and survive saving the workflow;
  after a page reload the strip/studio pick up the server's latest render.

**Dependencies.** The polish core is `neron_clarity_studio` from the sibling **Neron H3 Full Pipeline** package
(`processing`, `cards`, `relay`, `studio2`), if installed; without it you can browse frames and send the original.
New Studio settings start neutral. Pause the player and select Edit this frame to jump to that frame.

**Measured in 0.3 (3 s, 72 frames, 480×848, RTX 5070 Ti 16 GB, ComfyUI 0.49.3):** Wan Animate 2 render 147 s; clip previews cold
5.3 s, warm (after edits) 0.9–1.1 s, without the RAFT judge 0.11 s; before/after frame 67–170 ms; Apply & save 2.5 s
(polish 1.9 s, the rest is mp4 muxing) → `video/Neron_Studio_00001_.mp4`, 1.4 MB, h264 480×848 72 frames + aac 44 kHz
stereo 2.99 s. Frame cache ≈ 335 MB RAM for 3 s at 480×848 (only the latest render is kept; it lives until ComfyUI
restarts, the next render or «Drop frames»). Temporary preview JPEGs live in `temp` and are cleaned on release/next render.
In a synthetic 48-frame 240×424 test (no Wan): cache 3.7 s, preview 2.4 s / 0.4 s, save 0.6 s — polish runs over every
frame and across chunk seams.

### «👁 Describe photo» button

Looks at the `LoadImage → photo` file and fills `prompt` with the two official Wan Animate 2 lines:

```
Character Description: <who is in the photo: looks, hair, visible outfit and details>
Background description: <background, surfaces, objects, lighting and mood>
```

The model describes **only what is visible** (no pose, actions or guesses; no shoes if the feet are out of frame).
The field is filled — you can edit it or clear it (empty = as in the photo). The same photo again comes from the cache
(sha1 of the file, `%TEMP%\neron_animate_captions.json`) instantly.

Requirements (already present if **Neron H3 Full Pipeline** / AutoPrompter Studio is installed):

- `llama-server.exe` — searched in `custom_nodes/*/…/neron_autoprompter_studio/vendor/`, `custom_nodes/*/vendor/`,
  `PATH`, or `NERON_ANIMATE_LLAMA_SERVER`;
- in `models/LLM/`: a vision model `Qwen3.5-9B-…gguf` (`…-NEO-MAX-Q8_0.gguf` preferred) and `mmproj-F16.gguf`.

How it works: it unloads ComfyUI models from VRAM (`free_memory`), starts llama-server on a free port
(`-ngl 999 -c 4096 --reasoning-budget 0` — otherwise Qwen3.5 spends the whole answer on "thinking"), sends the photo (≤1024 px JPEG) with the system prompt, then kills the server (`taskkill /F /T`).
First run ≈ 7–10 s (loading ~10 GB weights), so the next generation starts cold (~+10–15 s). The button refuses while
the ComfyUI queue is busy and explains what is missing if there is no server/model. The caption model is optional:
you can describe the photo by hand.

### How to use

1. `LoadImage` → `photo`: character photo; match the framing of the driving video.
2. `LoadVideo` → `video`: driving video, any length — the piece for the clip length is taken from the start
   (or from "start at second" in Expert).
3. `prompt`: leave empty (scene and outfit as in the photo), or press «👁 Describe photo», or write your own;
   `pose_prompt`: what happens (dance, steps, gestures). `seconds`: clip length (up to 30 s); `size`: 480×848 default.
4. Run → Studio. Compare full Before and After clips with audio in temporary MP4 previews. Use the wheel or
   ± to zoom, drag to pan, or switch to fullscreen. Refresh After whenever edits change.
5. Save video → `SaveVideo`. Closing Studio keeps the draft. Workflow: `workflows/Neron_Animate.json`.

### Models (Comfy-Org/Wan-Animate-2 on Hugging Face, not gated)

`diffusion_models/wan_animate_2_int8_convrot.safetensors` (15.5 GB) + `loras/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors`
(0.7 GB) for standard; `diffusion_models/wan_animate_2_distill_int8_convrot.safetensors` (15.5 GB) for distill; shared:
`text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors` (6.3 GB), `clip_vision/clip_vision_h.safetensors` (1.2 GB),
`vae/Wan2_1_VAE_bf16.safetensors` (0.25 GB). Standard pack ≈ 23.9 GB, distill ≈ 23.2 GB. Files go into the matching
`models/...` folders; partial downloads resume with HTTP Range and are validated (size + safetensors header).

### Memory and limits

The 14B int8 model (15.5 GB) is streamed by ComfyUI. The pose cache is ≈ 12.5 GB in bf16 at 480×848/81 frames and
halves with int8 — `cpu` + `int8` is the safe choice for 16 GB VRAM; `gpu` is faster if it fits. More frames/pixels —
slower and risk of OOM (the node tells you what to lower). One character per clip. Long clips are generated in chunks;
chunk seams may show slight changes in facial expression or details. Match photo/donor framing; prefer a static camera;
describe the background in words.

### Install / license

Copy the `Neron_Animate` folder into `ComfyUI/custom_nodes/` and restart ComfyUI (needs the ComfyUI 0.49+ kernel with
Wan Animate 2 nodes; no extra Python dependencies). The photo caption button additionally needs `llama-server` and
Qwen3.5-9B + mmproj (see above); everything else works without them. Studio polish additionally needs the **Neron H3
Full Pipeline** package (`neron_clarity_studio`) in `custom_nodes`; without it the studio browses frames and sends the original.

- **v0.4.2:** version labels in the bundled workflow now read 0.4.2.
- **v0.4.1:** «✨ Studio»: independent frame edits blended smoothly between edited frames (live sliders, ◇ pins a value), before/after previews every 20 frames plus the last frame, «Check the ending» button, «Save video» instead of «Apply & send».
- **v0.4.0:** reference colour correction per chunk, experimental expression guidance, drafts, frame zoom and full clip previews before graph approval.
- **v0.3.4:** «🎞 Frames»: sliders are much more responsive — the frame first updates with fast grading (no
  stabilise/deflicker/RAFT), then full quality is recomputed in ~0.45 s; frame requests run one at a time and never
  pile up. «💾 Apply & save»: the result now clearly shows the path `output/video/Neron_Studio_….mp4` and size, with
  «▶ Open video», «📋 Copy path» and (after a ComfyUI restart) «📂 Show in folder» buttons; the node panel keeps a
  «💾 Saved from studio: output/…» line. The original ComfyUI / Save Video clip is unchanged — the finished file is
  saved separately in `output`.
- **v0.3.3:** custom-size **Width × Height** fields are now fully out of «⚙ Expert»: they appear under the «Frame size»
  selector and only for custom size; the duplicate expert sliders are gone.
- **v0.3.2:** custom size is now obvious: picking «🔧 custom size» shows **Width × Height, px** fields right under the
  «Frame size» selector (128–1280, multiple of 16; Enter or blur normalises the value) — no need to look for them in
  «⚙ Expert»; the fields stay in sync with the expert sliders and are hidden for presets.
- **v0.3.1:** on first visit the panel language follows the browser (`navigator.language`: `ru*` → RU, otherwise EN)
  unless the user has already switched it manually; the «🌐 RU/EN» choice is still saved in `localStorage`.
  Studio: the RAFT judge's flow cache is reset on a new render and on dropping frames (a new clip's frames may reuse
  the same memory address — otherwise the judge would reuse the previous clip's flows); the saved mp4 name is taken
  straight from `SaveVideo`; a prefix with `<>:"|?*`, `..` or an absolute path gives a clear RU/EN error before
  polishing instead of a raw exception; the length note uses the same chunk plan as the engine (72 frames → 73 slots);
  «↻ Retry» after a studio load error works; closing the studio while saving no longer mixes the result with the next
  run. Wall previews run one request at a time (rapid preset switches don't pile up requests), and returning from a
  frame with edits no longer re-requests old images (404s) while the new preview is being rebuilt. Engine: OOM is also
  detected by type (`torch.cuda.OutOfMemoryError`); caption: a warning is logged if llama-server did not exit, and the
  reasoning fallback is a bit more cautious (more stop words, at most 12 lines).
- **v0.3.0:** **«✨ Studio»** in the `NeronAnimate` node (no new node): after a run the frames and audio stay in RAM
  (`studio.py`, routes `POST /neron_animate/studio/{state,preview,frame,apply,release}`, event `neron_animate.render`);
  a 12-thumbnail strip in the panel; full-screen studio with before/after previews and curtain, a frame screen with a
  large curtain and stepping (←/→, Space, Esc), Clarity frame cards (8 parameters, "from frame N onward", ✚/↺/🗑 and
  inheritance), global polish (stabilisation, anti-flicker, RAFT judge, skin protection, smooth transitions), presets
  (look H3, Neutral, custom in localStorage), «Apply & save» without re-rendering (h264+aac mp4, prefix
  `video/Neron_Studio`), frame release; state in `properties.neron_animate_studio`; RU/EN. Clarity core is picked up
  from `neron-h3-full-pipeline` softly (without it — browsing and save-as-is). Fixed chunk planning for short clips not
  a multiple of 4n+1 (72 frames → 73 slots instead of 69).
- **v0.2.0:** empty default `prompt` (scene as in the photo); long clips up to 30 s in chunks (official template plan);
  «👁 Describe photo» button (Qwen3.5-9B via llama-server, cached per photo); live chunk/time note; per-chunk progress;
  report lists chunks and seeds.
- **v0.1.0:** first release — one pass of up to 81 frames, two modes, automatic model downloads.
- Package code: Neron ComfyUI Nodes — Non-Commercial License (see [LICENSE](LICENSE)), author: Roman (neron43), original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_Animate · Civitai: https://civitai.com/user/neron43. No relicensing and no rebranding; commercial use only under a separate license from the author. Model weights belong to Wan-Video / Alibaba and Comfy-Org
  under their own license on the model page; the package downloads them from Hugging Face.
