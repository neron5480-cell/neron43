# -*- coding: utf-8 -*-
"""Двуязычные сообщения сервера / Bilingual server messages (RU / EN).

RU: Интерфейс нод — на JS (web/neron_common.js, T(ru, en)). Сервер отдаёт
    ключи ошибок (`error_key`) и, для API/логов/исключений, готовый текст
    «RU / EN» через bi(key). Панели используют ключ для перевода, а готовый
    текст — как запасной вариант.
EN: Node UI strings live in JS (T(ru, en)). The server returns error keys
    (`error_key`) plus a bilingual "RU / EN" fallback text via bi(key). Panels
    translate by key and show the fallback if the key is unknown.
"""

MESSAGES = {
    "gate.song": (
        "Песня ещё не утверждена. Пройдите этап «Песня» и нажмите «Принять песню».",
        "The song is not approved yet. Complete the Song step and press \"Approve song\".",
    ),
    "gate.song_file": (
        "Файл утверждённой песни не найден. Создайте песню заново на этапе «Песня».",
        "The approved song file is missing. Create the song again in the Song step.",
    ),
    "gate.storyboard": (
        "Раскадровка ещё не утверждена. Пройдите этап «Раскадровка» и нажмите «Утвердить раскадровку».",
        "The storyboard is not approved yet. Complete the Storyboard step and press \"Approve storyboard\".",
    ),
    "no_project": (
        "Проект не выбран. Создайте или откройте проект в панели ноды либо подключите шину NERON_CLIP.",
        "No project selected. Create or open a project in the node panel, or connect the NERON_CLIP bus.",
    ),
    "project_not_found": (
        "Проект не найден",
        "Project not found",
    ),
    "project_exists": (
        "Проект уже существует",
        "Project already exists",
    ),
    "bad_name": (
        "Введите название проекта",
        "Enter a project name",
    ),
    "bad_slug": (
        "Недопустимое имя проекта",
        "Invalid project name",
    ),
    "bad_path": (
        "Недопустимый путь к файлу",
        "Invalid file path",
    ),
    "file_not_found": (
        "Файл не найден",
        "File not found",
    ),
    "bad_request": (
        "Некорректный запрос",
        "Bad request",
    ),
    "internal": (
        "Внутренняя ошибка сервера",
        "Internal server error",
    ),
    "project_created": (
        "Проект создан",
        "Project created",
    ),
    # --- песня (M1) ---
    "song.no_take": (
        "В проекте ещё нет песни. Создайте дубль или выберите свою запись.",
        "This project has no song yet. Create a take or pick your own recording.",
    ),
    "song.empty_brief": (
        "Сначала опишите песню словами в поле брифа.",
        "Describe the song in words in the brief field first.",
    ),
    "song.no_caption": (
        "Нет описания звука. Нажмите «Придумать звук» или впишите его вручную.",
        "No sound description. Press \"Write sound\" or type it in.",
    ),
    "song.no_lyrics": (
        "Нет текста песни. Нажмите «Придумать текст», впишите слова или включите «Без вокала».",
        "No lyrics. Press \"Write lyrics\", type the words or switch on Instrumental.",
    ),
    "song.no_model": (
        "Модель ACE Music v1 Flash не найдена в models/checkpoints.",
        "ACE Music v1 Flash model was not found in models/checkpoints.",
    ),
    "song.no_nodes": (
        "В ComfyUI нет нужных нод ACE Music — обновите ComfyUI.",
        "This ComfyUI lacks the required ACE Music nodes — update ComfyUI.",
    ),
    "song.no_llm": (
        "Локальный LLM не найден: нужен llama-server и модель .gguf в models/LLM.",
        "Local LLM not found: llama-server and a .gguf model in models/LLM are required.",
    ),
    "song.no_xl": (
        "Модели ACE-Step 1.5 XL не найдены (diffusion_models, text_encoders, vae).",
        "ACE-Step 1.5 XL models were not found (diffusion_models, text_encoders, vae).",
    ),
    "song.bad_file": (
        "Файл песни не найден или формат не поддерживается.",
        "Song file is missing or its format is not supported.",
    ),
    "song.llm_failed": (
        "LLM не смог придумать ответ — попробуйте ещё раз.",
        "The LLM failed to answer — try again.",
    ),
    "song.gen_failed": (
        "ComfyUI не смог создать песню.",
        "ComfyUI could not create the song.",
    ),
    "song.busy": (
        "Уже идёт другая задача — дождитесь её окончания.",
        "Another task is already running — wait for it to finish.",
    ),
    "song.too_big": (
        "Файл слишком большой (предел 400 МБ).",
        "The file is too large (400 MB limit).",
    ),
    "song.interrupted": (
        "Задача прервана перезапуском сервера — запустите ещё раз.",
        "The task was interrupted by a server restart — run it again.",
    ),
    "song.cancelled": (
        "Генерация остановлена.",
        "Generation stopped.",
    ),
    "song.bad_take": (
        "Такого дубля нет в проекте.",
        "This take does not exist in the project.",
    ),
    "song.empty_file": (
        "Файл пустой или не читается как аудио.",
        "The file is empty or cannot be read as audio.",
    ),
    "bad_audio": (
        "Нужен звуковой файл: flac, wav, mp3, ogg, opus, m4a, aac или aiff.",
        "An audio file is required: flac, wav, mp3, ogg, opus, m4a, aac or aiff.",
    ),
    # --- разбор песни (M2) ---
    "analysis.no_audio": (
        "Файл песни для разбора не найден — создайте и утвердите песню заново.",
        "The song file to analyse is missing — create and approve the song again.",
    ),
    "analysis.busy": (
        "Уже идёт другой разбор — дождитесь его окончания.",
        "Another analysis is already running — wait for it to finish.",
    ),
    "analysis.song_busy": (
        "Идёт генерация песни — дождитесь её окончания и запустите разбор.",
        "The song is being generated — wait for it to finish, then run the analysis.",
    ),
    "analysis.interrupted": (
        "Разбор был прерван перезапуском сервера — запустите его ещё раз.",
        "The analysis was interrupted by a server restart — run it again.",
    ),
    "analysis.cancelled": (
        "Разбор остановлен.",
        "Analysis stopped.",
    ),
    "analysis.failed": (
        "Разбор не удался.",
        "The analysis failed.",
    ),
    "analysis.prepare_failed": (
        "Не удалось прочитать звук песни для разбора.",
        "Could not read the song audio for analysis.",
    ),
    "analysis.demucs_failed": (
        "Demucs не смог разделить песню на вокал и инструментал.",
        "Demucs could not split the song into vocals and instrumental.",
    ),
    "analysis.words_failed": (
        "Не удалось получить слова с таймингами (MMS_FA и faster-whisper).",
        "Could not get timed words (MMS_FA and faster-whisper).",
    ),
    "analysis.beats_failed": (
        "beat_this не смог найти биты в песне.",
        "beat_this could not find beats in the song.",
    ),
    "analysis.envelope_failed": (
        "librosa не смог посчитать огибающие громкости.",
        "librosa could not compute loudness envelopes.",
    ),
    "analysis.missing": (
        "Для разбора не хватает инструментов или моделей",
        "Analysis tools or models are missing",
    ),
    "analysis.bad_steps": (
        "Неизвестный шаг разбора.",
        "Unknown analysis step.",
    ),
    "analysis.bad_engine": (
        "Неизвестный движок распознавания слов.",
        "Unknown word recognition engine.",
    ),
    # --- раскадровка и ключевые кадры (M3) ---
    "storyboard.empty": (
        "В раскадровке ещё нет сцен — сначала нажмите «Придумать раскадровку».",
        "The storyboard has no scenes yet — press \"Plan storyboard\" first.",
    ),
    "storyboard.bad_scene": (
        "Сцена не найдена.",
        "Scene not found.",
    ),
    "storyboard.bad_board": (
        "Некорректный JSON раскадровки: нужен объект со списком scenes.",
        "Invalid storyboard JSON: an object with a scenes list is required.",
    ),
    "storyboard.busy": (
        "Уже идёт задача раскадровки или отрисовки кадров — дождитесь окончания.",
        "A storyboard or key-frame job is already running — wait for it to finish.",
    ),
    "storyboard.other_busy": (
        "Идёт генерация песни или разбор — дождитесь окончания.",
        "The song is being generated or analysed — wait for it to finish.",
    ),
    "storyboard.cancelled": (
        "Задача раскадровки остановлена.",
        "The storyboard job was stopped.",
    ),
    "storyboard.interrupted": (
        "Задача раскадровки была прервана перезапуском сервера — запустите ещё раз.",
        "The storyboard job was interrupted by a server restart — run it again.",
    ),
    "storyboard.plan_failed": (
        "Не удалось придумать раскадровку.",
        "Could not plan the storyboard.",
    ),
    "storyboard.frames_failed": (
        "Не удалось нарисовать ключевые кадры.",
        "Could not draw the key frames.",
    ),
    "storyboard.image_missing": (
        "Для ключевых кадров нужен Neron Image (Krea 2) с моделями",
        "Key frames need Neron Image (Krea 2) with its models",
    ),
    "storyboard.image_failed": (
        "Neron Image не смог нарисовать кадр.",
        "Neron Image could not draw the frame.",
    ),
    "storyboard.missing_frames": (
        "Не у всех сцен есть ключевые кадры",
        "Some scenes have no key frame yet",
    ),
    "storyboard.no_formats": (
        "Не выбран ни один формат клипа.",
        "No clip format is enabled.",
    ),
    # --- сцена (M4) ---
    "scene.busy": (
        "Уже идёт рендер сцен — дождитесь окончания.",
        "Scene rendering is already running — wait for it to finish.",
    ),
    "scene.other_busy": (
        "Идёт другая тяжёлая задача (песня, разбор, раскадровка или сборка) — дождитесь окончания.",
        "Another heavy job is running (song, analysis, storyboard or assembly) — wait for it to finish.",
    ),
    "scene.cancelled": (
        "Рендер сцен остановлен.",
        "Scene rendering was stopped.",
    ),
    "scene.interrupted": (
        "Рендер сцен был прерван перезапуском сервера — запустите ещё раз.",
        "Scene rendering was interrupted by a server restart — run it again.",
    ),
    "scene.render_failed": (
        "Не удалось отрендерить сцену.",
        "Could not render the scene.",
    ),
    "scene.no_vocals": (
        "Для липсинка нужен свежий разбор песни с вокал-стемом — пройдите «🔎 Разбор песни».",
        "Lip-sync needs a fresh song analysis with the vocals stem — run “🔎 Song Analysis”.",
    ),
    "scene.missing_frame": (
        "У сцены нет ключевого кадра — нарисуйте кадры в «🎬 Раскадровке».",
        "A scene has no key frame — draw key frames in “🎬 Storyboard”.",
    ),
    "scene.no_nodes": (
        "Для рендера сцен не хватает нод или моделей H3",
        "Scene rendering lacks the required H3 nodes or models",
    ),
    # --- сборка клипа (M5) ---
    "assemble.busy": (
        "Сборка клипа уже идёт — дождитесь окончания.",
        "Clip assembly is already running — wait for it to finish.",
    ),
    "assemble.other_busy": (
        "Идёт другая тяжёлая задача (песня, разбор, раскадровка или рендер сцен) — дождитесь окончания.",
        "Another heavy job is running (song, analysis, storyboard or scene rendering) — wait for it to finish.",
    ),
    "assemble.cancelled": (
        "Сборка клипа остановлена.",
        "Clip assembly was stopped.",
    ),
    "assemble.interrupted": (
        "Сборка клипа была прервана перезапуском сервера — запустите ещё раз.",
        "Clip assembly was interrupted by a server restart — run it again.",
    ),
    "assemble.failed": (
        "Не удалось собрать клип.",
        "Could not assemble the clip.",
    ),
    "assemble.missing_scenes": (
        "Не все сцены отрендерены — сначала пройдите «🎥 Сцена».",
        "Some scenes are not rendered yet — run “🎥 Scene” first.",
    ),
    "assemble.no_ffmpeg": (
        "Не найден ffmpeg (imageio-ffmpeg) для сборки клипа.",
        "ffmpeg (imageio-ffmpeg) was not found for clip assembly.",
    ),
}

# Ключи, которые панели знают и переводят сами (T(key_ru, key_en) в mvideo_core.js).
ERROR_KEYS = tuple(MESSAGES.keys())


class ApiError(Exception):
    """Ошибка API с ключом сообщения (routes превращает её в _fail)."""

    def __init__(self, key, status=400, text=None, **extra):
        self.key = key
        self.status = int(status)
        self.text = text or bi(key)
        self.extra = extra
        super().__init__(self.text)


def t(key, lang=None):
    """Текст сообщения: lang='ru' | 'en'; без языка — «RU / EN»."""
    ru, en = MESSAGES.get(key, (key, key))
    if lang == "en":
        return en
    if lang == "ru":
        return ru
    return ru + " / " + en


def bi(key):
    """Двуязычная строка «RU / EN» для исключений, логов и API."""
    return t(key)
