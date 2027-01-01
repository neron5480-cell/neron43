// ============================================================================
//  Neron Music Video · общий слой панелей (RU / EN)
//  - строка проекта: открыть сохранённый / создать новый (паспорт на сервере)
//  - шапка: название, чип статуса, «⚙ Эксперт», RU|EN, справка/сброс в футере
//  - шина: в обычном режиме виден только выход bus; экспертные выходы
//    показываются в режиме «⚙ Эксперт» (подключённые провода не рвутся)
//  - состояния нод M1–M5 встраиваются через cfg.body(ctx)
// ============================================================================
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import {
    T, LANG, el, langSwitcher, relocalize, addStudioWidget, makeUserSized, makeHelpReset,
} from "./neron_common.js";

export const MV_API = "/neron_mv";

export function renderPhase(j) {
    const phase = {
        loading: T("Подготовка H3", "Preparing H3"),
        draft: T("Черновик HD", "HD draft"),
        upscale: T("Увеличение и подготовка детализации", "Upscaling and preparing refinement"),
        refine: T("Детализация HD", "HD refinement"),
        turbo: T("Турбо", "Turbo"),
        decode: T("Декодирование видео и звука", "Decoding video and audio"),
        matte: T("Фиксация фона", "Background lock"),
        composite: T("Сведение с фоном", "Compositing"),
        relay: "RelayVSR ×2",
        encode: T("Запись видео", "Encoding video"),
        check: T("Подготовка и проверка сцены", "Preparing and checking scene"),
    }[j.render_phase];
    if (!phase) return null;
    const steps = j.steps > 0 && j.step < j.steps;
    const unit = j.render_phase === "matte" ? T("кадр", "frame") : T("шаг", "step");
    return {label: phase + (steps ? ` · ${unit} ${j.step}/${j.steps}` : ""),
        progress: steps ? j.step / j.steps : null};
}

// Те же сообщения, что в mvideo/i18n.py: ключ → [RU, EN].
export const MV_ERRORS = {
    "gate.song": ["Песня ещё не утверждена. Пройдите этап «Песня» и нажмите «Принять песню».",
        "The song is not approved yet. Complete the Song step and press \"Approve song\"."],
    "gate.song_file": ["Файл утверждённой песни не найден. Создайте песню заново на этапе «Песня».",
        "The approved song file is missing. Create the song again in the Song step."],
    "gate.storyboard": ["Раскадровка ещё не утверждена. Пройдите этап «Раскадровка» и нажмите «Утвердить раскадровку».",
        "The storyboard is not approved yet. Complete the Storyboard step and press \"Approve storyboard\"."],
    "no_project": ["Проект не выбран. Создайте или откройте проект в панели ноды либо подключите шину NERON_CLIP.",
        "No project selected. Create or open a project in the node panel, or connect the NERON_CLIP bus."],
    "project_not_found": ["Проект не найден", "Project not found"],
    "project_exists": ["Проект уже существует", "Project already exists"],
    "bad_name": ["Введите название проекта", "Enter a project name"],
    "bad_slug": ["Недопустимое имя проекта", "Invalid project name"],
    "bad_path": ["Недопустимый путь к файлу", "Invalid file path"],
    "file_not_found": ["Файл не найден", "File not found"],
    "bad_request": ["Некорректный запрос", "Bad request"],
    "internal": ["Внутренняя ошибка сервера", "Internal server error"],
    // --- песня (M1) ---
    "song.no_take": ["В проекте ещё нет песни. Создайте дубль или выберите свою запись.",
        "This project has no song yet. Create a take or pick your own recording."],
    "song.empty_brief": ["Сначала опишите песню словами в поле брифа.",
        "Describe the song in words in the brief field first."],
    "song.no_caption": ["Нет описания звука. Нажмите «Придумать звук» или впишите его вручную.",
        "No sound description. Press \"Write sound\" or type it in."],
    "song.no_lyrics": ["Нет текста песни. Нажмите «Придумать текст», впишите слова или включите «Без вокала».",
        "No lyrics. Press \"Write lyrics\", type the words or switch on Instrumental."],
    "song.no_model": ["Модель ACE Music v1 Flash не найдена в models/checkpoints.",
        "ACE Music v1 Flash model was not found in models/checkpoints."],
    "song.no_nodes": ["В ComfyUI нет нужных нод ACE Music — обновите ComfyUI.",
        "This ComfyUI lacks the required ACE Music nodes — update ComfyUI."],
    "song.no_llm": ["Локальный LLM не найден: нужен llama-server и модель .gguf в models/LLM.",
        "Local LLM not found: llama-server and a .gguf model in models/LLM are required."],
    "song.no_xl": ["Модели ACE-Step 1.5 XL не найдены (diffusion_models, text_encoders, vae).",
        "ACE-Step 1.5 XL models were not found (diffusion_models, text_encoders, vae)."],
    "song.bad_file": ["Файл песни не найден или формат не поддерживается.",
        "Song file is missing or its format is not supported."],
    "song.llm_failed": ["LLM не смог придумать ответ — попробуйте ещё раз.",
        "The LLM failed to answer — try again."],
    "song.gen_failed": ["ComfyUI не смог создать песню.", "ComfyUI could not create the song."],
    "song.busy": ["Уже идёт другая задача — дождитесь её окончания.",
        "Another task is already running — wait for it to finish."],
    "song.too_big": ["Файл слишком большой (предел 400 МБ).", "The file is too large (400 MB limit)."],
    "song.interrupted": ["Задача прервана перезапуском сервера — запустите ещё раз.",
        "The task was interrupted by a server restart — run it again."],
    "song.cancelled": ["Генерация остановлена.", "Generation stopped."],
    "song.bad_take": ["Такого дубля нет в проекте.", "This take does not exist in the project."],
    "song.empty_file": ["Файл пустой или не читается как аудио.", "The file is empty or cannot be read as audio."],
    "bad_audio": ["Нужен звуковой файл: flac, wav, mp3, ogg, opus, m4a, aac или aiff.",
        "An audio file is required: flac, wav, mp3, ogg, opus, m4a, aac or aiff."],
    // --- разбор песни (M2) ---
    "analysis.no_audio": ["Файл песни для разбора не найден — создайте и утвердите песню заново.",
        "The song file to analyse is missing — create and approve the song again."],
    "analysis.busy": ["Уже идёт другой разбор — дождитесь его окончания.",
        "Another analysis is already running — wait for it to finish."],
    "analysis.song_busy": ["Идёт генерация песни — дождитесь её окончания и запустите разбор.",
        "The song is being generated — wait for it to finish, then run the analysis."],
    "analysis.interrupted": ["Разбор был прерван перезапуском сервера — запустите его ещё раз.",
        "The analysis was interrupted by a server restart — run it again."],
    "analysis.cancelled": ["Разбор остановлен.", "Analysis stopped."],
    "analysis.failed": ["Разбор не удался.", "The analysis failed."],
    "analysis.prepare_failed": ["Не удалось прочитать звук песни для разбора.",
        "Could not read the song audio for analysis."],
    "analysis.demucs_failed": ["Demucs не смог разделить песню на вокал и инструментал.",
        "Demucs could not split the song into vocals and instrumental."],
    "analysis.words_failed": ["Не удалось получить слова с таймингами (MMS_FA и faster-whisper).",
        "Could not get timed words (MMS_FA and faster-whisper)."],
    "analysis.beats_failed": ["beat_this не смог найти биты в песне.", "beat_this could not find beats in the song."],
    "analysis.envelope_failed": ["librosa не смог посчитать огибающие громкости.",
        "librosa could not compute loudness envelopes."],
    "analysis.missing": ["Для разбора не хватает инструментов или моделей",
        "Analysis tools or models are missing"],
    "analysis.bad_steps": ["Неизвестный шаг разбора.", "Unknown analysis step."],
    "analysis.bad_engine": ["Неизвестный движок распознавания слов.", "Unknown word recognition engine."],
    // --- раскадровка и ключевые кадры (M3) ---
    "storyboard.empty": ["В раскадровке ещё нет сцен — сначала нажмите «Придумать раскадровку».",
        "The storyboard has no scenes yet — press \"Plan storyboard\" first."],
    "storyboard.bad_scene": ["Сцена не найдена.", "Scene not found."],
    "storyboard.bad_board": ["Некорректный JSON раскадровки: нужен объект со списком scenes.",
        "Invalid storyboard JSON: an object with a scenes list is required."],
    "storyboard.busy": ["Уже идёт задача раскадровки или отрисовки кадров — дождитесь окончания.",
        "A storyboard or key-frame job is already running — wait for it to finish."],
    "storyboard.other_busy": ["Идёт генерация песни или разбор — дождитесь окончания.",
        "The song is being generated or analysed — wait for it to finish."],
    "storyboard.cancelled": ["Задача раскадровки остановлена.", "The storyboard job was stopped."],
    "storyboard.interrupted": ["Задача раскадровки была прервана перезапуском сервера — запустите ещё раз.",
        "The storyboard job was interrupted by a server restart — run it again."],
    "storyboard.plan_failed": ["Не удалось придумать раскадровку.", "Could not plan the storyboard."],
    "storyboard.frames_failed": ["Не удалось нарисовать ключевые кадры.", "Could not draw the key frames."],
    "storyboard.image_missing": ["Для ключевых кадров нужен Neron Image (Krea 2) с моделями",
        "Key frames need Neron Image (Krea 2) with its models"],
    "storyboard.image_failed": ["Neron Image не смог нарисовать кадр.", "Neron Image could not draw the frame."],
    "storyboard.missing_frames": ["Не у всех сцен есть ключевые кадры", "Some scenes have no key frame yet"],
    "storyboard.no_formats": ["Не выбран ни один формат клипа.", "No clip format is enabled."],
    // --- сцена (M4) ---
    "scene.busy": ["Уже идёт рендер сцен — дождитесь окончания.", "Scene rendering is already running — wait for it to finish."],
    "scene.other_busy": ["Идёт другая тяжёлая задача (песня, разбор, раскадровка или сборка) — дождитесь окончания.",
        "Another heavy job is running (song, analysis, storyboard or assembly) — wait for it to finish."],
    "scene.cancelled": ["Рендер сцен остановлен.", "Scene rendering was stopped."],
    "scene.interrupted": ["Рендер сцен был прерван перезапуском сервера — запустите ещё раз.",
        "Scene rendering was interrupted by a server restart — run it again."],
    "scene.render_failed": ["Не удалось отрендерить сцену.", "Could not render the scene."],
    "scene.no_vocals": ["Для липсинка нужен свежий разбор песни с вокал-стемом — пройдите «🔎 Разбор песни».",
        "Lip-sync needs a fresh song analysis with the vocals stem — run “🔎 Song Analysis”."],
    "scene.missing_frame": ["У сцены нет ключевого кадра — нарисуйте кадры в «🎬 Раскадровке».",
        "A scene has no key frame — draw key frames in “🎬 Storyboard”."],
    "scene.no_nodes": ["Для рендера сцен не хватает нод или моделей H3", "Scene rendering lacks the required H3 nodes or models"],
    // --- сборка клипа (M5–M6) ---
    "assemble.busy": ["Сборка клипа уже идёт — дождитесь окончания.", "Clip assembly is already running — wait for it to finish."],
    "assemble.other_busy": ["Идёт другая тяжёлая задача (песня, разбор, раскадровка или рендер сцен) — дождитесь окончания.",
        "Another heavy job is running (song, analysis, storyboard or scene rendering) — wait for it to finish."],
    "assemble.cancelled": ["Сборка клипа остановлена.", "Clip assembly was stopped."],
    "assemble.interrupted": ["Сборка клипа была прервана перезапуском сервера — запустите ещё раз.",
        "Clip assembly was interrupted by a server restart — run it again."],
    "assemble.failed": ["Не удалось собрать клип.", "Could not assemble the clip."],
    "assemble.missing_scenes": ["Не все сцены отрендерены — сначала пройдите «🎥 Сцена».",
        "Some scenes are not rendered yet — run “🎥 Scene” first."],
    "assemble.no_ffmpeg": ["Не найден ffmpeg (imageio-ffmpeg) для сборки клипа.", "ffmpeg (imageio-ffmpeg) was not found for clip assembly."],
};

export function mvError(err) {
    const d = err && err.data;
    if (d && d.error_key && MV_ERRORS[d.error_key]) return T(MV_ERRORS[d.error_key][0], MV_ERRORS[d.error_key][1]);
    if (err && err.message) return err.message;
    return String(err);
}

// ----------------------------------------------------------------------------
//  HTTP-обёртки
// ----------------------------------------------------------------------------
export async function mvFetch(url, options) {
    const res = await api.fetchApi(url, options);
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || (data && data.ok === false)) {
        const e = new Error((data && (data.error || data.message)) || ("HTTP " + res.status));
        e.status = res.status;
        e.data = data || null;
        throw e;
    }
    return data || {};
}

export function mvGet(path) {
    return mvFetch(path + (path.includes("?") ? "&" : "?") + "t=" + Date.now());
}

let setupTimer = null;
function watchSetup() {
    if (setupTimer !== null) return;
    const badge = document.createElement("div");
    badge.style.cssText = "position:fixed;bottom:20px;right:22px;z-index:10010;background:#202932;color:white;padding:10px 16px;border-radius:8px;font:13px sans-serif;pointer-events:none;max-width:80vw;overflow-wrap:anywhere";
    let idle = 0;
    const tick = async () => {
        try {
            const d = (await mvGet(MV_API + "/setup/status")).download;
            if (d?.file) {
                idle = 0;
                badge.textContent = T("Подготовка: ", "Preparing: ") + d.file + " · " +
                    (d.done === d.size ? T("проверка SHA-256", "verifying SHA-256") :
                    `${Math.floor(100*d.done/d.size)}% (${(d.done/1e9).toFixed(2)} / ${(d.size/1e9).toFixed(2)} GB)`);
                if (!badge.isConnected) document.body.appendChild(badge);
            } else {
                badge.remove();
                idle++;
            }
        } catch { idle = 4; }
        if (idle >= 4) { badge.remove(); setupTimer = null; }
        else setupTimer = setTimeout(tick, 1200);
    };
    setupTimer = setTimeout(tick, 700);
}

export function mvPost(path, body) {
    if (/\/(song\/(split|text|sound|generate)|analyze\/run|scene\/run|storyboard\/(plan|frames))$/.test(path)) watchSetup();
    return mvFetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
    });
}

// Единый активный проект для всех панелей Neron Music Video: любая панель, открывшая/
// создавшая проект или утвердившая этап, будит остальные (они перечитывают паспорт и статус).
export const ACTIVE_PROJECT_KEY = "neron_mv_active_project";

export function notifyProjectChanged(project, source = null, follow = true) {
    try {
        const slug = project && project.slug ? String(project.slug) : "";
        if (!slug) return;
        try { localStorage.setItem(ACTIVE_PROJECT_KEY, slug); } catch (e) { /* ок */ }
        window.dispatchEvent(new CustomEvent("neron-mv-project-changed", {
            detail: { slug, project: project || null, source: source || null, follow: !!follow },
        }));
    } catch (e) { /* ок */ }
}

// Класс ноды (type / comfyClass) — в разных версиях фронтенда заполнено то или другое.
function nodeClass(n) {
    return String((n && (n.comfyClass || n.type)) || "");
}

// Найти ноду «Песня» в текущем графе: саму ноду или подняться вверх по шине bus.
function findSongNode(node) {
    try {
        let cur = node;
        const seen = new Set();
        while (cur && nodeClass(cur) !== "NeronMusicSong") {
            if (seen.has(cur)) return null;
            seen.add(cur);
            const index = (cur.inputs || []).findIndex(i => i && i.name === "bus");
            if (index < 0) return null;
            const graph = cur.graph || app.graph;
            const id = cur.inputs[index].link;
            const link = graph?.links?.get?.(id) || graph?.links?.[id];
            cur = cur.getInputNode?.(index) || (link && graph?.getNodeById?.(link.origin_id));
        }
        return cur || null;
    } catch (e) { return null; }
}

// Подключённый источник входа ноды по имени (null — не подключён).
function inputSource(node, key) {
    const inputs = node.inputs || [];
    const index = inputs.findIndex(i => i && i.name === key);
    if (index < 0) return { linked: false, origin: null };
    const inp = inputs[index];
    if (inp.link == null) return { linked: false, origin: null };
    const graph = node.graph || app.graph;
    const link = graph?.links?.get?.(inp.link) || graph?.links?.[inp.link];
    let origin = node.getInputNode?.(index) || null;
    if (!origin && link) {
        origin = graph?.getNodeById?.(link.origin_id)
            || (graph?._nodes || []).find(n => n && n.id === link.origin_id) || null;
    }
    return { linked: true, origin: origin || null };
}

// Состояние IMAGE-входа «Песни» (hero, mid_frame_1 и т.д.):
// подключён ли источник, не в обходе/не выключен ли, и имя файла, если это LoadImage.
export function inputImageState(songNode, key) {
    try {
        const { linked, origin } = inputSource(songNode, key);
        if (!linked) return { ok: false, reason: "unlinked", title: "", image: null, songNode };
        if (!origin) return { ok: false, reason: "unlinked", title: "", image: null, songNode };
        const title = String(origin.title || origin.type || origin.comfyClass || "");
        if (origin.mode === 4) return { ok: false, reason: "bypass", title, image: null, songNode };
        if (origin.mode === 2) return { ok: false, reason: "muted", title, image: null, songNode };
        const image = nodeClass(origin) === "LoadImage"
            ? String(origin.widgets?.find(w => w && w.name === "image")?.value || "")
            : null;
        return { ok: true, reason: "connected", title, image, songNode };
    } catch (e) { return null; }
}

// Состояние входа hero у ноды «Песня» в текущем графе: подключён ли Load Image и не выключен ли он.
// Нужно, чтобы панель честно предупреждала: «фото героя отключено / не подключено».
export function heroGraphState(node) {
    try {
        const songNode = findSongNode(node);
        if (!songNode) return null;
        return inputImageState(songNode, "hero");
    } catch (e) { return null; }
}

export const FRAMES_NONE = "— нет / none —";
const FRAMES_WIDGETS = [
    ["first", "first_image"],
    ["mid1", "mid_image_1"],
    ["mid2", "mid_image_2"],
    ["last", "last_image"],
];

function framesNodeValues(origin) {
    const out = { first: "", mid1: "", mid2: "", last: "" };
    if (!origin) return out;
    for (const [key, wname] of FRAMES_WIDGETS) {
        const v = origin.widgets?.find(w => w && w.name === wname)?.value;
        out[key] = v && String(v) !== FRAMES_NONE ? String(v) : "";
    }
    return out;
}

// Состояние входа frames у ноды «Песня»: подключена ли нода «Кадры» и что в её окнах.
export function framesGraphState(node) {
    try {
        const songNode = findSongNode(node);
        if (!songNode) return null;
        const { linked, origin } = inputSource(songNode, "frames");
        if (!linked || !origin) return { ok: false, reason: "unlinked", title: "", frames: null, isFrames: false, count: 0, songNode };
        const title = String(origin.title || origin.type || origin.comfyClass || "");
        if (origin.mode === 4) return { ok: false, reason: "bypass", title, frames: null, isFrames: false, count: 0, songNode };
        if (origin.mode === 2) return { ok: false, reason: "muted", title, frames: null, isFrames: false, count: 0, songNode };
        const isFrames = nodeClass(origin) === "NeronMusicFrames";
        const frames = isFrames ? framesNodeValues(origin) : null;
        const count = frames ? Object.values(frames).filter(Boolean).length : 0;
        return { ok: true, reason: "connected", title, origin, isFrames, frames, count, songNode };
    } catch (e) { return null; }
}

// Прямые пины кадров (mid_frame_1/2, last_frame) из активных LoadImage: {mid1?, mid2?, last?} или null.
function directFramePins(songNode) {
    try {
        const out = {};
        for (const [key, pin] of [["mid1", "mid_frame_1"], ["mid2", "mid_frame_2"], ["last", "last_frame"]]) {
            const st = inputImageState(songNode, pin);
            if (st && st.ok && st.image) out[key] = st.image;
        }
        return Object.keys(out).length ? out : null;
    } catch (e) { return null; }
}

export async function syncVisualInput(ctx) {
    const slug = ctx.slug;
    const state = heroGraphState(ctx.node);
    const fs = framesGraphState(ctx.node);
    if (!state || !slug) return;
    if (state.songNode !== ctx.node && state.songNode.neronSaveBrief) {
        await state.songNode.neronSaveBrief(slug);
    }
    if (!ctx.alive || ctx.slug !== slug) return;
    if (state.ok && state.image === null) {
        if (!ctx.project?.hero?.image) throw new Error(T("Запустите «Песню» для передачи IMAGE или подключите LoadImage.", "Run Song to pass IMAGE or connect LoadImage."));
        return;
    }
    // Кадры «лестницы» из графа: прямой пин главнее шины для своего слота,
    // остальные слоты добирает шина frames (нода «Кадры»), а без неё — прямые LoadImage-пины.
    const busOk = !!(fs && fs.ok && fs.frames && fs.songNode === state.songNode);
    if (state.ok && !state.image && !(busOk && fs.frames.first)) {
        throw new Error(T("Выберите файл в LoadImage или отключите его для работы по тексту.", "Choose a file or bypass LoadImage for text only."));
    }
    const direct = directFramePins(state.songNode);
    const images = {};
    let hasImages = false;
    if (state.ok && state.image) {
        images.first = state.image;
        hasImages = true;
    } else if (busOk) {
        images.first = fs.frames.first || "";
        hasImages = true;
    }
    if (busOk) {
        for (const k of ["mid1", "mid2", "last"]) images[k] = fs.frames[k] || "";
        hasImages = true;
    }
    if (direct) {
        for (const k of ["mid1", "mid2", "last"]) if (direct[k]) images[k] = direct[k];
        hasImages = true;
    }
    if (!hasImages) {
        if (!state.ok && !ctx.project?.hero?.image) return;
        const d = await mvPost(MV_API + "/project/input_photo", { slug, image: state.image || "" });
        if (!ctx.alive || ctx.slug !== slug) throw new Error(T("Проект изменился", "Project changed"));
        ctx.applyProject(d.project, false);
        ctx.notifyProjectChanged(d.project, false);
        return;
    }
    const d = await mvPost(MV_API + "/project/input_frames", { slug, images });
    if (!ctx.alive || ctx.slug !== slug) throw new Error(T("Проект изменился", "Project changed"));
    ctx.applyProject(d.project, false);
    ctx.notifyProjectChanged(d.project, false);
}

export function heroGraphWarning(state, hasProjectHero) {
    if (!state || state.ok) return "";
    return hasProjectHero ? T("Вход hero отключён. Новые кадры будут созданы по тексту.", "Hero off. New frames will use text only.") : "";
}

// ----------------------------------------------------------------------------
//  Подписи статусов
// ----------------------------------------------------------------------------
export function stageLabel(stage, status) {
    const s = String(status || "none").toLowerCase();
    if (stage === "song") {
        return s === "approved" ? T("песня утверждена", "song approved") : T("песня: черновик", "song: draft");
    }
    if (stage === "analysis") {
        const m = {
            none: T("разбор: нет", "analysis: none"),
            running: T("разбор идёт…", "analysis running…"),
            done: T("разбор готов", "analysis ready"),
            error: T("разбор: ошибка", "analysis: error"),
        };
        return m[s] || s;
    }
    if (stage === "storyboard") {
        return s === "approved" ? T("раскадровка утверждена", "storyboard approved") : T("раскадровка: черновик", "storyboard: draft");
    }
    if (stage === "render") {
        const m = {
            none: T("сборка: нет", "assembly: none"),
            running: T("сборка идёт…", "assembly running…"),
            done: T("клип готов", "clip ready"),
            error: T("сборка: ошибка", "assembly: error"),
        };
        return m[s] || s;
    }
    return s;
}

// Чип статуса для этапов, зависящих от утверждённой песни (и раскадровки).
export function gateChip(pp, stage) {
    if (!pp) return null;
    if ((pp.song || {}).status !== "approved") {
        return [T("ждёт утверждения песни", "waiting for song approval"), "warn"];
    }
    if (stage === "analyze") {
        const st = (pp.analysis || {}).status || "none";
        return [stageLabel("analysis", st), st === "done" ? "ok" : st === "error" ? "bad" : "warn"];
    }
    if (stage === "storyboard") {
        const st = (pp.storyboard || {}).status || "draft";
        return [stageLabel("storyboard", st), st === "approved" ? "ok" : "warn"];
    }
    if (stage === "scene") {
        if ((pp.storyboard || {}).status !== "approved") {
            return [T("ждёт утверждения раскадровки", "waiting for storyboard approval"), "warn"];
        }
        const n = Number((pp.storyboard || {}).scenes_count) || 0;
        return [T("сцен: " + n, "scenes: " + n), n ? "ok" : "warn"];
    }
    if (stage === "assemble") {
        if ((pp.storyboard || {}).status !== "approved") {
            return [T("ждёт утверждения раскадровки", "waiting for storyboard approval"), "warn"];
        }
        const st = (pp.render || {}).status || "none";
        return [stageLabel("render", st), st === "done" ? "ok" : st === "error" ? "bad" : "warn"];
    }
    return null;
}

export function songChip(pp) {
    if (!pp) return null;
    const song = pp.song || {};
    if (song.status === "approved") return [stageLabel("song", "approved"), "ok"];
    return [stageLabel("song", "draft") + (song.audio_file ? "" : T(" · звука нет", " · no audio")), "warn"];
}

// ----------------------------------------------------------------------------
//  Стили панелей MV
// ----------------------------------------------------------------------------
export function injectMVStyles() {
    if (document.getElementById("neron-mv-styles")) return;
    const s = document.createElement("style");
    s.id = "neron-mv-styles";
    s.textContent = `
.mv-root{box-sizing:border-box;width:100%;padding:8px 10px;background:var(--nt-panel,#1b1d23);border-radius:8px;
  font-family:"Segoe UI",Arial,sans-serif;color:var(--nt-text,#cfd2d8);user-select:none}
.mv-inner{display:flex;flex-direction:column;gap:7px;min-width:0}
.mv-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:24px}
.mv-title{font-size:12px;font-weight:800;color:var(--nt-bright,#ffd166);letter-spacing:.4px;white-space:nowrap}
.mv-sp{flex:1;min-width:4px}
.mv-chip{font-size:10px;font-weight:700;padding:2px 7px;border-radius:9px;border:1px solid var(--nt-line2,#3a3d46);
  color:var(--nt-muted2,#9aa0ae);white-space:nowrap;cursor:help;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.mv-chip.ok{color:#7ee08a;border-color:#2f6b3a;background:#16281c}
.mv-chip.bad{color:#ff9a9a;border-color:#7a3a3a;background:#2a1717}
.mv-chip.warn{color:#ffd166;border-color:#6b5a2a;background:#282214}
.mv-btn{height:24px;padding:0 10px;border:none;border-radius:5px;color:#fff;font-size:11px;font-weight:800;cursor:pointer;
  line-height:24px;background:var(--nt-btn,#4a4e5a);white-space:nowrap;font-family:inherit;flex:none}
.mv-btn:hover{filter:brightness(1.15)}
.mv-btn:disabled{opacity:.45;cursor:default;filter:none}
.mv-btn.pri{background:#3b6fb6}
.mv-btn.ok{background:#3f8f4f}
.mv-btn.warn{background:#9a6a1f}
.mv-btn.danger{background:#a84545}
.mv-btn.exp{background:var(--nt-btn,#4a4e5a)}
.mv-btn.exp.on{background:#7c5cd6}
.mv-btn.big{height:34px;line-height:34px;font-size:13px;padding:0 16px;border-radius:7px}
.mv-proj{display:flex;align-items:center;gap:6px;min-width:0}
.mv-lbl{font-size:10px;font-weight:700;color:var(--nt-muted,#8b90a0);letter-spacing:.5px;white-space:nowrap;flex:none}
.mv-in,.mv-sel,.mv-ta{box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);
  border:1px solid var(--nt-line,#33363e);border-radius:5px;font-size:11px;font-family:inherit;outline:none;padding:0 7px;user-select:text}
.mv-in{flex:1;min-width:70px;height:24px}
.mv-sel{width:150px;flex:none;height:24px;padding:0 3px}
.mv-sel option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
.mv-in:focus,.mv-sel:focus,.mv-ta:focus{border-color:#6b4fb3}
.mv-ta{width:100%;resize:none;line-height:1.45;padding:6px 8px;font-size:12px;display:block;overflow:hidden}
.mv-body{display:flex;flex-direction:column;gap:6px;min-width:0}
.mv-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.mv-note{font-size:11px;line-height:1.45;color:var(--nt-muted2,#9aa0ae);white-space:normal}
.mv-note b{color:var(--nt-bright,#ffd166)}
.mv-status{font-size:11px;line-height:1.4;color:var(--nt-muted2,#9aa0ae);white-space:normal;user-select:text;min-height:15px;word-break:break-word}
.mv-status.err{color:#ff9a9a}
.mv-status.ok{color:#7ee08a}
.mv-status.warn{color:#ffd166}
.mv-status:empty{display:none}
.mv-hint{font-size:10px;line-height:1.4;color:var(--nt-muted,#8b90a0)}
.mv-hint.ok{color:#7ee08a}
.mv-hint.warn{color:#ffd166}
.mv-seg{display:flex;border-radius:6px;overflow:hidden;border:1px solid var(--nt-line,#33363e);flex:none}
.mv-seg button{height:24px;padding:0 10px;border:none;background:var(--nt-btn,#4a4e5a);color:var(--nt-text,#cfd2d8);font-size:11px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
.mv-seg button.on{background:#3b6fb6;color:#fff}
.mv-seg button:disabled{opacity:.45;cursor:default}
.mv-sec{display:flex;flex-direction:column;gap:5px;min-width:0;border-top:1px solid var(--nt-line,#33363e);padding-top:7px}
.mv-sec-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.mv-cols{display:grid;grid-template-columns:1fr 1fr;gap:6px;min-width:0}
.mv-cell{display:flex;flex-direction:column;gap:3px;min-width:0}
.mv-line{display:flex;align-items:center;gap:6px;min-width:0}
.mv-ta.sm{min-height:40px;font-size:11px;padding:4px 6px;line-height:1.4}
.mv-in.num{flex:none;width:118px;text-align:right;padding:0 6px}
.mv-chk{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--nt-text,#cfd2d8);cursor:pointer;white-space:nowrap;user-select:none}
.mv-chk input{margin:0;accent-color:#7c5cd6}
.mv-audio{width:100%;height:32px;display:block;border-radius:5px}
.mv-takes{display:flex;flex-direction:column;gap:3px;max-height:148px;overflow:auto;min-width:0}
.mv-take{display:flex;align-items:center;gap:6px;padding:3px 7px;border-radius:5px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b);cursor:pointer;font-size:11px;min-width:0;user-select:none}
.mv-take:hover{border-color:#6b4fb3}
.mv-take.cur{border-color:#3b6fb6;background:#1f2c40}
.mv-take .tid{font-weight:800;color:var(--nt-bright,#ffd166);flex:none}
.mv-take .tmeta{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--nt-muted2,#9aa0ae)}
.mv-take .ttag{flex:none;font-size:10px;color:#7ee08a;font-weight:700}
.mv-take .tdel{flex:none;margin-left:2px;padding:1px 6px;font-size:10px;line-height:1.45;border-radius:5px;border:1px solid var(--nt-line,#33363e);background:#23252b;color:#9aa0ae;cursor:pointer;font-family:inherit}
.mv-take .tdel:hover{color:#ff9a9a;border-color:#7a3a3a}
.mv-take .tdel.arm{color:#fff;background:#7a2b2b;border-color:#c44}
.mv-take .tdel:disabled{opacity:.45;cursor:default}
.mv-hero{display:flex;flex-direction:column;gap:5px;min-width:0}
.mv-frames{display:flex;gap:6px;flex-wrap:wrap;min-width:0}
.mv-frame{display:flex;flex-direction:column;gap:2px;align-items:center;flex:none;width:74px}
.mv-frame img{display:block;width:74px;height:74px;object-fit:cover;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:#111;cursor:zoom-in}
.mv-frame span{font-size:9px;font-weight:700;color:var(--nt-muted,#8b90a0);white-space:nowrap;letter-spacing:.3px}
.mv-exp{display:flex;flex-direction:column;gap:6px;min-width:0;padding:7px 8px;border:1px dashed var(--nt-line2,#3a3d46);border-radius:6px;background:var(--nt-panel2,#1f2128)}
.mv-bar{height:8px;border-radius:4px;background:var(--nt-input,#23252b);border:1px solid var(--nt-line,#33363e);overflow:hidden;min-width:80px}
.mv-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#3b6fb6,#7c5cd6);transition:width .35s ease}
.mv-pills{display:flex;gap:4px;flex-wrap:wrap;min-width:0}
.mv-pill{font-size:10px;font-weight:700;padding:1px 6px;border-radius:9px;border:1px solid var(--nt-line,#33363e);color:var(--nt-muted,#8b90a0);white-space:nowrap;background:var(--nt-input,#23252b)}
.mv-pill.run{color:#fff;border-color:#3b6fb6;background:#1f2c40}
.mv-pill.done{color:#7ee08a;border-color:#2f6b3a;background:#16281c}
.mv-pill.err{color:#ff9a9a;border-color:#7a3a3a;background:#2a1717}
.mv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;min-width:0}
.mv-stat{display:flex;flex-direction:column;gap:1px;min-width:0;padding:5px 7px;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b)}
.mv-stat span{font-size:9px;font-weight:700;letter-spacing:.4px;text-transform:uppercase;color:var(--nt-muted,#8b90a0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mv-stat b{font-size:12px;font-weight:800;color:var(--nt-bright,#ffd166);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mv-lines{display:flex;flex-direction:column;gap:2px;max-height:150px;overflow:auto;font-size:11px;line-height:1.4;color:var(--nt-text,#cfd2d8);user-select:text}
.mv-lines .t{color:var(--nt-muted,#8b90a0);font-variant-numeric:tabular-nums;margin-right:6px}
.mv-words{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.mv-word{font-size:10px;padding:1px 5px;border-radius:4px;background:var(--nt-input,#23252b);border:1px solid var(--nt-line,#33363e);color:var(--nt-text,#cfd2d8);cursor:help;white-space:nowrap}
.mv-word:hover{border-color:#3b6fb6;color:#fff}
.mv-scenes{display:flex;flex-direction:column;gap:7px;min-width:0;max-height:560px;overflow:auto;padding-right:2px}
.mv-scene{border:1px solid var(--nt-line,#33363e);border-radius:7px;background:var(--nt-panel2,#1f2128);padding:6px 8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.mv-scene.approved{border-color:#2f6b3a}
.mv-scene.editing{border-color:#7c5cd6}
.mv-scene-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.mv-scene-num{font-weight:800;color:var(--nt-bright,#ffd166);font-size:11px;flex:none}
.mv-scene-time{font-size:10px;color:var(--nt-muted,#8b90a0);font-variant-numeric:tabular-nums;flex:none}
.mv-scene-title{font-size:11px;font-weight:700;color:var(--nt-text,#cfd2d8);flex:1 1 90px;min-width:60px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mv-type{font-size:10px;font-weight:800;padding:1px 6px;border-radius:9px;border:1px solid var(--nt-line,#33363e);white-space:nowrap;flex:none}
.mv-type.lipsync{color:#ffd166;border-color:#6b5a2a;background:#282214}
.mv-type.sing{color:#9ad1ff;border-color:#2b4f73;background:#162536}
.mv-type.scene{color:#c7b3ff;border-color:#4a3a73;background:#211a33}
.mv-scene-grid{display:flex;gap:7px;min-width:0;align-items:flex-start}
.mv-thumbs{display:flex;gap:4px;flex:none;align-items:flex-start;flex-wrap:wrap;max-width:160px}
.mv-thumb{position:relative;width:72px;border-radius:5px;overflow:hidden;border:1px solid var(--nt-line,#33363e);background:#111;flex:none}
.mv-thumb img{display:block;width:72px;height:54px;object-fit:cover;cursor:pointer}
.mv-thumb .fmt{position:absolute;left:2px;top:2px;font-size:8px;font-weight:800;padding:0 3px;border-radius:3px;background:rgba(0,0,0,.65);color:#fff}
.mv-thumb .ph{display:flex;align-items:center;justify-content:center;width:72px;height:54px;font-size:9px;color:var(--nt-muted,#8b90a0);text-align:center;padding:2px;box-sizing:border-box}
.mv-thumb.err{border-color:#7a3a3a}
.mv-scene-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.mv-scene-prompt{font-size:10.5px;line-height:1.5;color:var(--nt-muted2,#9aa0ae);max-height:none;overflow:visible;user-select:text;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}
.mv-scene-text{font-size:10.5px;line-height:1.45;color:var(--nt-text,#cfd2d8);font-style:italic;white-space:pre-wrap;overflow-wrap:anywhere;max-height:none;overflow:visible;user-select:text}
.mv-scene-fields{display:flex;flex-direction:column;gap:4px;min-width:0;border-top:1px dashed var(--nt-line,#33363e);padding-top:5px}
.mv-ta.xs{min-height:32px;font-size:10.5px;padding:4px 5px;line-height:1.35}
.mv-in.sm{height:22px;font-size:10.5px;flex:none;width:64px}
.mv-sel.sm{height:22px;font-size:10.5px;width:auto;flex:0 1 auto;max-width:180px}
.mv-scene .mv-row{gap:4px}
.mv-fmt-row{display:grid;grid-template-columns:58px 1fr 1fr;gap:5px;align-items:center;font-size:10.5px;color:var(--nt-text,#cfd2d8)}
.mv-grow{flex:1 1 auto;min-width:0}
.mv-jpath{font-family:Consolas,monospace;font-size:10px;line-height:1.35}
.mv-vid{width:100%;max-height:230px;border-radius:6px;background:#000;display:block;border:1px solid var(--nt-line,#33363e)}
.mv-vid.sm{max-height:150px}
.mv-fmtcard{border:1px solid var(--nt-line,#33363e);border-radius:7px;background:var(--nt-panel2,#1f2128);padding:6px 8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.mv-fmtcard.done{border-color:#2f6b3a}
.mv-fmtcard .mv-fmt-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.mv-fmtcard .mv-fmt-name{font-weight:800;color:var(--nt-bright,#ffd166);font-size:12px;flex:none}
.mv-fmtcard .mv-fmt-dims{font-size:10px;color:var(--nt-muted,#8b90a0);font-variant-numeric:tabular-nums}
.mv-fmtcard video{width:100%;max-height:200px;border-radius:5px;background:#000}
`;
    document.head.appendChild(s);
}

// ----------------------------------------------------------------------------
//  Вспомогательные функции для панелей
// ----------------------------------------------------------------------------
export function noteEl(text) {
    return el("div", "mv-note", text);
}

export function readStateWidget(node) {
    const w = (node.widgets || []).find((x) => x.name === "state");
    if (!w) return {};
    let v = w.value;
    if (typeof v === "string") {
        try { v = JSON.parse(v || "{}"); } catch (e) { v = {}; }
    }
    return v && typeof v === "object" ? v : {};
}

function isOutputConnected(node, i) {
    try {
        if (typeof node.isOutputConnected === "function") return !!node.isOutputConnected(i);
        const o = node.outputs && node.outputs[i];
        return !!(o && (o.link != null || (o.links && o.links.length)));
    } catch (e) { return false; }
}

// ----------------------------------------------------------------------------
//  Регистрация панели для ноды (одна на класс ноды)
// ----------------------------------------------------------------------------
export function registerMVNode(nodeName, cfg) {
    app.registerExtension({
        name: "NeronMusicVideo." + nodeName,
        async beforeRegisterNodeDef(nodeType, nodeData) {
            if (nodeData.name !== nodeName) return;
            const full = (nodeData.output || []).map((type, i) => ({
                type,
                name: (nodeData.output_name && nodeData.output_name[i]) || type,
            }));
            const onNodeCreated = nodeType.prototype.onNodeCreated;
            nodeType.prototype.onNodeCreated = function () {
                const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
                this.__mvFull = full;
                relocalize(this, (n) => setupMVNode(n, cfg));
                const self = this;
                // прячем экспертные выходы/входы после того, как ComfyUI восстановит связи
                setTimeout(() => {
                    try { self.__mvSyncOutputs?.(); } catch (e) { /* ок */ }
                    try { self.__mvSyncInputs?.(); } catch (e) { /* ок */ }
                }, 90);
                return r;
            };
            const onConfigure = nodeType.prototype.onConfigure;
            nodeType.prototype.onConfigure = function () {
                const r = onConfigure ? onConfigure.apply(this, arguments) : undefined;
                const self = this;
                setTimeout(() => {
                    try { self.neronReload?.(); } catch (e) { console.warn("[Neron MV] reload:", e); }
                    setTimeout(() => {
                        try { self.__mvSyncOutputs?.(); } catch (e) { /* ок */ }
                        try { self.__mvSyncInputs?.(); } catch (e) { /* ок */ }
                    }, 40);
                }, 0);
                return r;
            };
            const onRemoved = nodeType.prototype.onRemoved;
            nodeType.prototype.onRemoved = function () {
                try { this.neronDispose?.(); } catch (e) { /* ок */ }
                return onRemoved ? onRemoved.apply(this, arguments) : undefined;
            };
        },
    });
}

// ----------------------------------------------------------------------------
//  Панель ноды
// ----------------------------------------------------------------------------
function setupMVNode(node, cfg) {
    injectMVStyles();
    const widgets = node.widgets || [];
    const stW = widgets.find((w) => w.name === "state");
    if (stW) {
        stW.type = "hidden";
        stW.hidden = true;
        stW.computeSize = () => [0, -4];
    }

    const readState = () => {
        if (!stW) return {};
        let v = stW.value;
        if (typeof v === "string") {
            try { v = JSON.parse(v || "{}"); } catch (e) { v = {}; }
        }
        return v && typeof v === "object" ? v : {};
    };

    const S = Object.assign({}, readState());
    S.slug = typeof S.slug === "string" ? S.slug : "";
    S.name = typeof S.name === "string" ? S.name : "";
    S.expert = !!S.expert;
    const saveState = () => { if (stW) stW.value = JSON.stringify(S); };

    let alive = true;
    let pp = null;
    let sizer = null;
    let ctl = null;
    let connTimer = null;
    let openSeq = 0;
    let busyOpen = false;
    let creating = false;

    // ---------- DOM ----------
    const root = el("div", "mv-root");
    const inner = el("div", "mv-inner");
    root.appendChild(inner);

    const top = el("div", "mv-top");
    const titleEl = el("span", "mv-title", (cfg.emoji ? cfg.emoji + " " : "") + T(cfg.titleRu, cfg.titleEn));
    top.appendChild(titleEl);
    const chip = el("span", "mv-chip", "");
    top.appendChild(chip);
    top.appendChild(el("span", "mv-sp"));

    const expBtn = el("button", "mv-btn exp" + (S.expert ? " on" : ""), "⚙ " + T("Эксперт", "Expert"));
    expBtn.type = "button";
    expBtn.title = T("Показать экспертные выходы ноды и тонкие настройки", "Show the node's expert outputs and fine settings");
    top.appendChild(expBtn);
    top.appendChild(langSwitcher());

    let statusTimer = null;
    const fit = () => {
        if (!alive || !sizer) return;
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        try { sizer.fit(); } catch (e) { /* ок */ }
    };
    const scheduleFit = () => {
        if (!alive) return;
        requestAnimationFrame(() => fit());
        if (statusTimer) clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { statusTimer = null; try { if (alive && sizer) sizer.fit(); } catch (e) { /* ок */ } }, 80);
    };

    const statusEl = el("div", "mv-status", "");
    const setStatus = (text, kind) => {
        statusEl.textContent = text || "";
        statusEl.className = "mv-status" + (kind === true || kind === "err" || kind === "error" ? " err" : kind === "ok" ? " ok" : kind === "warn" ? " warn" : "");
        scheduleFit();
    };

    // ---------- строка проекта ----------
    const proj = el("div", "mv-proj");
    proj.appendChild(el("span", "mv-lbl", T("ПРОЕКТ", "PROJECT")));
    const nameIn = el("input", "mv-in");
    nameIn.type = "text";
    nameIn.placeholder = T("название проекта", "project name");
    nameIn.title = T("Имя проекта: введите своё для нового или выберите из списка сохранённых",
        "Project name: type your own for a new one or pick a saved one");
    nameIn.value = S.name || S.slug || "";
    const sel = el("select", "mv-sel");
    sel.title = T("Сохранённые проекты в output/Neron_Music_Video", "Saved projects in output/Neron_Music_Video");
    const openBtn = el("button", "mv-btn pri", T("ОТКРЫТЬ", "OPEN"));
    openBtn.type = "button";
    openBtn.title = T("Открыть выбранный проект с диска", "Open the selected project from disk");
    const newBtn = el("button", "mv-btn", T("НОВЫЙ", "NEW"));
    newBtn.type = "button";
    newBtn.title = T("Создать новый проект с этим названием (нажать дважды)", "Create a new project with this name (click twice)");
    proj.append(nameIn, sel, openBtn, newBtn);
    inner.appendChild(proj);

    // ---------- тело этапа ----------
    const body = el("div", "mv-body");
    inner.appendChild(body);
    inner.appendChild(statusEl);

    // ---------- чип статуса ----------
    const paintChip = () => {
        let text = "";
        let kind = "";
        if (!pp) {
            text = T("проект не выбран", "no project");
        } else if (typeof cfg.chip === "function") {
            try {
                const r = cfg.chip(pp);
                if (Array.isArray(r)) { text = r[0] || ""; kind = r[1] || ""; }
                else if (typeof r === "string") text = r;
            } catch (e) { console.warn("[Neron MV] chip:", e); }
        }
        if (!text) text = pp ? (stageLabel("song", (pp.song || {}).status)) : T("проект не выбран", "no project");
        chip.textContent = text;
        chip.className = "mv-chip" + (kind ? " " + kind : "");
        chip.title = pp
            ? T("Проект: ", "Project: ") + pp.slug + "\n" + ((pp.meta && pp.meta.title) || "")
            : T("Проект ещё не выбран: создайте новый или откройте сохранённый",
                "No project yet: create a new one or open a saved one");
    };

    // ---------- список проектов ----------
    const refreshList = async (selectSlug) => {
        let list = [];
        try {
            const d = await mvGet(MV_API + "/projects");
            list = Array.isArray(d.projects) ? d.projects : [];
        } catch (e) { list = []; }
        if (!alive) return list;
        sel.innerHTML = "";
        const first = el("option", "", list.length
            ? T(`— сохранённые (${list.length}) —`, `— saved (${list.length}) —`)
            : T("— пока пусто —", "— empty so far —"));
        first.value = "";
        sel.appendChild(first);
        for (const it of list) {
            const o = el("option", "", it.title || it.slug);
            o.value = it.slug;
            sel.appendChild(o);
        }
        const want = selectSlug || (pp ? pp.slug : "");
        if (want && list.some((it) => it.slug === want)) sel.value = want;
        return list;
    };

    // ---------- применить паспорт / сбросить ----------
    const applyProject = (p, announce) => {
        if (p && pp && p.slug === pp.slug && p.updated < pp.updated) return;
        pp = p && p.slug ? p : null;
        if (pp) {
            S.slug = pp.slug;
            S.name = (pp.meta && pp.meta.title) ? pp.meta.title : pp.slug;
            saveState();
            nameIn.value = S.name;
            sel.value = pp.slug;
        } else if (!S.slug) {
            paintChip();
        }
        paintChip();
        if (ctl && typeof ctl.onProject === "function") {
            try { ctl.onProject(pp); } catch (e) { console.warn("[Neron MV] onProject:", e); }
        }
        if (ctl && typeof ctl.fit === "function") { try { ctl.fit(); } catch (e) { /* ок */ } }
        if (announce && pp) {
            const t = (pp.meta && pp.meta.title) || pp.slug;
            setStatus(T(`Проект «${t}» открыт.`, `Project "${t}" is open.`), "ok");
        } else {
            setStatus("");
        }
    };

    const clearProject = (text) => {
        pp = null;
        if (text) setStatus(text, "err");
        paintChip();
        if (ctl && typeof ctl.onProject === "function") {
            try { ctl.onProject(null); } catch (e) { console.warn("[Neron MV] onProject:", e); }
        }
        scheduleFit();
    };

    const openByText = async (text, announce = true) => {
        const q = String(text || "").trim();
        if (!q) {
            setStatus(T("Выберите проект в списке или введите название", "Pick a project in the list or type a name"), "err");
            return false;
        }
        const seq = ++openSeq;
        try {
            const d = await mvGet(MV_API + "/project?name=" + encodeURIComponent(q));
            if (!alive || seq !== openSeq) return false;
            applyProject(d.project, announce);
            await refreshList(d.slug);
            notifyProjectChanged(d.project, node, true);
            return true;
        } catch (e) {
            if (!alive || seq !== openSeq) return false;
            setStatus(mvError(e), "err");
            return false;
        }
    };

    const doCreate = async () => {
        if (creating) return null;
        creating = true;
        newBtn.disabled = true;
        try {
            const name = nameIn.value.trim() || T("мой-клип", "my-clip");
            const seq = ++openSeq;
            const d = await mvPost(MV_API + "/project/new", { name });
            if (!alive || seq !== openSeq) return null;
            if (!pp && ctl?.prepareNew) d.project = await ctl.prepareNew(d.project);
            if (!alive || seq !== openSeq) return null;
            applyProject(d.project, false);
            await refreshList(d.slug);
            notifyProjectChanged(d.project, node, true);
            const t = (d.project.meta && d.project.meta.title) || d.slug;
            setStatus(T(`Создан проект «${t}» (папка ${d.slug}).`, `Created project "${t}" (folder ${d.slug}).`), "ok");
            return d.project;
        } catch (e) {
            setStatus(mvError(e), "err");
            return null;
        } finally {
            creating = false;
            if (alive) newBtn.disabled = false;
        }
    };

    // ---------- ctx для тел этапов ----------
    const ctx = {
        node, root, body, T, LANG, el,
        get state() { return S; },
        get project() { return pp; },
        get slug() { return pp ? pp.slug : ""; },
        get alive() { return alive; },
        save: saveState,
        setStatus, fit, scheduleFit,
        refreshList,
        openProject: (text, announce = true) => openByText(text, announce),
        createProject: () => doCreate(),
        notifyProjectChanged: (project, follow = true) => notifyProjectChanged(project || pp, node, follow),
        applyProject: (p, announce = false) => { if (p && (!pp || p.slug === pp.slug)) applyProject(p, announce); },
        reloadProject: async (announce = false) => {
            if (!pp) return null;
            const slug = pp.slug;
            try {
                const d = await mvGet(MV_API + "/project?slug=" + encodeURIComponent(slug));
                if (pp && pp.slug === slug) applyProject(d.project, announce);
                return d.project;
            } catch (e) {
                setStatus(mvError(e), "err");
                return null;
            }
        },
        requireProject: async (createIfName = false) => {
            if (pp) return pp;
            const typed = nameIn.value.trim();
            if (typed) {
                const ok = await openByText(typed, false);
                if (ok && pp) { clearStatus(); return pp; }
                if (createIfName) { const p = await doCreate(); if (p) clearStatus(); return p; }
                return null;
            }
            if (createIfName) { const p = await doCreate(); if (p) clearStatus(); return p; }
            setStatus(T("Сначала создайте или откройте проект в строке «ПРОЕКТ» выше.",
                "Create or open a project in the PROJECT row above first."), "err");
            return null;
        },
    };
    const clearStatus = () => setStatus("");

    // ---------- справка / сброс (уезжают в футер) ----------
    const hr = makeHelpReset({
        helpRu: cfg.helpRu,
        helpEn: cfg.helpEn,
        titleRu: cfg.titleRu ? ((cfg.emoji ? cfg.emoji + " " : "") + cfg.titleRu) : undefined,
        titleEn: cfg.titleEn ? ((cfg.emoji ? cfg.emoji + " " : "") + cfg.titleEn) : undefined,
        resetTitleRu: cfg.resetTitleRu || "Сбросить настройки панели",
        resetTitleEn: cfg.resetTitleEn || "Reset panel settings",
        onReset: typeof cfg.onReset === "function" ? () => cfg.onReset(ctx) : undefined,
    });
    top.appendChild(hr);
    inner.appendChild(top);
    // порядок в inner: шапка → проект → тело → статус (шапка должна быть первой)
    inner.insertBefore(top, proj);

    // ---------- тела этапов ----------
    if (typeof cfg.body === "function") {
        try { ctl = cfg.body(ctx) || null; } catch (e) { console.error("[Neron MV] body:", e); }
    }

    // ---------- выходы ноды: bus всегда, экспертные — в «⚙ Эксперт» ----------
    const applyOutputLabels = () => {
        const map = cfg.outputs || {};
        for (const o of (node.outputs || [])) {
            const m = map[o.name];
            if (m) o.label = T(m[0], m[1]);
        }
    };

    const syncOutputs = () => {
        const full = node.__mvFull || [];
        if (!full.length || !node.outputs) return;
        if (S.expert) {
            // вернуть все выходы в точном серверном порядке
            for (let i = 0; i < full.length; i++) {
                const o = node.outputs[i];
                if (!o) {
                    if (typeof node.addOutput === "function") node.addOutput(full[i].name, full[i].type);
                } else if ((o.name !== full[i].name || o.type !== full[i].type) && !isOutputConnected(node, i)) {
                    o.name = full[i].name;
                    o.type = full[i].type;
                }
            }
            while (node.outputs.length > full.length) {
                const last = node.outputs.length - 1;
                if (isOutputConnected(node, last)) break;
                if (typeof node.removeOutput === "function") node.removeOutput(last);
                else node.outputs.splice(last, 1);
            }
        } else {
            // обычный режим: прячем только хвост несвязанных экспертных выходов,
            // чтобы индексы оставшихся слотов совпадали с серверными
            for (let i = (node.outputs.length || 0) - 1; i >= 1; i--) {
                if (isOutputConnected(node, i)) break;
                if (typeof node.removeOutput === "function") node.removeOutput(i);
                else node.outputs.splice(i, 1);
            }
        }
        applyOutputLabels();
        try { node.setDirtyCanvas?.(true, true); } catch (e) { /* ок */ }
        scheduleFit();
    };
    node.__mvSyncOutputs = syncOutputs;

    // ---------- входы ноды: публичные всегда, экспертные пины — в «⚙ Эксперт» или если подключены ----------
    // cfg.publicInputs: [[имя, тип], ...] — должны быть на ноде всегда (напр. шина frames у «Песни»).
    // cfg.expertInputs: [[имя, тип], ...] — прячутся в обычном режиме, если к ним не подведён провод
    // (подключённый LoadImage → hero остаётся видимым в сохранённом графе).
    const applyInputLabels = () => {
        const map = cfg.inputs || {};
        for (const inp of (node.inputs || [])) {
            if (!inp) continue;
            const m = map[inp.name];
            if (m) inp.label = T(m[0], m[1]);
        }
    };
    const syncInputs = () => {
        if (!node.inputs) return;
        const pub = cfg.publicInputs || [];
        const exp = cfg.expertInputs || [];
        if (pub.length || exp.length) {
            const idxOf = (n) => node.inputs.findIndex((x) => x && x.name === n);
            for (const [name, type] of pub) {
                if (idxOf(name) < 0 && typeof node.addInput === "function") node.addInput(name, type);
            }
            if (S.expert) {
                for (const [name, type] of exp) {
                    if (idxOf(name) < 0 && typeof node.addInput === "function") node.addInput(name, type);
                }
            } else {
                // прячем только несвязанные экспертные входы; подключённые провода не рвём
                for (let i = node.inputs.length - 1; i >= 0; i--) {
                    const inp = node.inputs[i];
                    if (!inp || inp.link != null) continue;
                    if (!exp.some(([n]) => n === inp.name)) continue;
                    if (typeof node.removeInput === "function") node.removeInput(i);
                    else node.inputs.splice(i, 1);
                }
            }
        }
        applyInputLabels();
        try { node.setDirtyCanvas?.(true, true); } catch (e) { /* ок */ }
    };
    node.__mvSyncInputs = syncInputs;

    expBtn.onclick = (e) => {
        e.stopPropagation();
        S.expert = !S.expert;
        saveState();
        expBtn.classList.toggle("on", S.expert);
        syncOutputs();
        syncInputs();
        if (ctl && typeof ctl.onExpert === "function") {
            try { ctl.onExpert(S.expert); } catch (err) { console.warn("[Neron MV] onExpert:", err); }
        }
    };

    // Пересчитать выходы/входы, когда пользователь подключил/отключил провод.
    // Один общий обработчик на ноду, переживающий смену языка.
    if (!node.__mvConnInit) {
        node.__mvConnInit = true;
        node.__mvOrigConn = node.onConnectionsChange || null;
        node.onConnectionsChange = function () {
            const orig = node.__mvOrigConn;
            const r = orig ? orig.apply(this, arguments) : undefined;
            clearTimeout(node.__mvConnTimer);
            node.__mvConnTimer = setTimeout(() => {
                try { if (node.__mvConnHook) node.__mvConnHook(); } catch (e) { /* ок */ }
            }, 50);
            return r;
        };
    }
    const connHook = () => { if (!alive) return; syncOutputs(); syncInputs(); };
    node.__mvConnHook = connHook;

    // ---------- DOM-виджет ----------
    const dom = addStudioWidget(node, "neron_mv", "neron_mv", root, { serialize: false, hideOnZoom: false });
    sizer = makeUserSized(node, dom, root, {
        minH: 150,
        autoH: () => Math.max(64, inner.offsetHeight + 18),
    });
    const wanted = node.computeSize ? node.computeSize() : [560, 300];
    const w = Math.min(Math.max(wanted[0] || 0, 540), 720);
    if (!node.size || !node.size[0] || node.size[0] < 480) node.setSize([w, wanted[1] || 320]);
    setTimeout(() => { if (alive) fit(); }, 100);

    // ---------- события ----------
    nameIn.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { openBtn.click(); }
    });
    nameIn.addEventListener("input", () => { if (sel.value) sel.value = ""; });
    sel.addEventListener("change", () => {
        if (!sel.value) return;
        const opt = [...sel.options].find((o) => o.value === sel.value);
        if (opt) nameIn.value = opt.textContent || sel.value;
    });
    openBtn.addEventListener("click", () => {
        if (busyOpen) return;
        busyOpen = true;
        const text = sel.value || nameIn.value.trim();
        openByText(text, true).finally(() => { busyOpen = false; });
    });

    let armTimer = null;
    const disarmNew = () => {
        if (armTimer) { clearTimeout(armTimer); armTimer = null; }
        newBtn.textContent = T("НОВЫЙ", "NEW");
        newBtn.classList.remove("danger");
    };
    newBtn.addEventListener("click", () => {
        if (armTimer) {
            disarmNew();
            doCreate();
            return;
        }
        newBtn.textContent = T("ТОЧНО?", "SURE?");
        newBtn.classList.add("danger");
        armTimer = setTimeout(disarmNew, 2200);
    });

    // ---------- загрузка / перезагрузка ----------
    const initialLoad = async () => {
        await refreshList(S.slug);
        if (!alive) return;
        // ВАЖНО: автоматически НЕ открываем «общий/последний» проект при пустом S.slug.
        // Новый workflow/новая нода должны стартовать чисто (без чужих старых песен и дублей);
        // проект открывается только если он сохранён в этом воркфлоу (S.slug) или выбран пользователем.
        const want = S.slug;
        if (want) {
            const seq = ++openSeq;
            try {
                const d = await mvGet(MV_API + "/project?slug=" + encodeURIComponent(want));
                if (alive && seq === openSeq) { applyProject(d.project, false); await refreshList(d.slug); }
            } catch (e) {
                if (alive && seq === openSeq) {
                    clearProject(mvError(e));
                    refreshList();
                }
            }
        } else {
            paintChip();
            if (ctl && typeof ctl.onProject === "function") {
                try { ctl.onProject(null); } catch (e) { /* ок */ }
            }
            setStatus(T("Создайте или откройте проект в строке «ПРОЕКТ» — или подключите шину от предыдущей ноды.",
                "Create or open a project in the PROJECT row — or connect the bus from the previous node."));
        }
    };

    // Другая нода Neron Music Video открыла/создала проект или утвердила этап — подхватываем.
    const onExternalProject = (ev) => {
        const d = (ev && ev.detail) || {};
        if (!alive || !d.slug || d.source === node) return;
        // События другой вкладки/другого workflow (другого графа) игнорируем:
        // открытие/смена проекта в одном процессе не должна перетягивать проект в другом процессе.
        try {
            if (d.source && node.graph && d.source.graph && d.source.graph !== node.graph) return;
        } catch (e) { /* ок */ }
        if (d.follow && d.project) {
            if (!pp || pp.slug !== d.slug) {
                openSeq++;
                applyProject(d.project, false);
                refreshList(d.slug);
            } else {
                // тот же проект: перерисовать панель свежим паспортом (onProject сам перечитает статус)
                applyProject(d.project, false);
            }
            return;
        }
        if (S.slug !== d.slug) return;
        if (d.project) applyProject(d.project, false);
    };
    window.addEventListener("neron-mv-project-changed", onExternalProject);

    node.neronReload = () => {
        const st = readState();
        // сохраняем возможные доп. поля панели, обновляем служебные
        for (const k of Object.keys(S)) { if (!(k in st)) delete S[k]; }
        for (const k of Object.keys(st)) S[k] = st[k];
        S.slug = typeof S.slug === "string" ? S.slug : "";
        S.name = typeof S.name === "string" ? S.name : "";
        S.expert = !!S.expert;
        nameIn.value = S.name || S.slug || "";
        expBtn.classList.toggle("on", S.expert);
        syncOutputs();
        syncInputs();
        if (ctl && typeof ctl.onReload === "function") {
            try { ctl.onReload(); } catch (e) { console.warn("[Neron MV] onReload:", e); }
        }
        initialLoad();
    };

    node.neronDispose = () => {
        alive = false;
        try { window.removeEventListener("neron-mv-project-changed", onExternalProject); } catch (e) { /* ок */ }
        clearTimeout(node.__mvConnTimer);
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
        if (armTimer) { clearTimeout(armTimer); armTimer = null; }
        if (node.__mvConnHook === connHook) node.__mvConnHook = null;
        if (ctl && typeof ctl.dispose === "function") {
            try { ctl.dispose(); } catch (e) { console.warn("[Neron MV] dispose ctl:", e); }
        }
    };

    if (ctl && typeof ctl.onExpert === "function") {
        try { ctl.onExpert(S.expert); } catch (e) { /* ок */ }
    }
    // Выходы не трогаем синхронно: при загрузке workflow связи ещё не восстановлены.
    // Скрытие/показ экспертных выходов делает syncOutputs() после onConfigure.
    applyOutputLabels();
    initialLoad();
}

export { T, LANG, el };
