// ============================================================================
//  🎵 Neron Music Video · Песня / Song
//  M1: бриф → части (о чём песня / как звучит / о чём клип) → «Придумать текст»
//  и «Придумать звук» → дубли ACE Flash / ACE-Step XL → плеер, выбор дубля,
//  «Принять песню». Режим «Своя песня» — файл из output или загрузка.
//  Звук, язык и исполнитель находятся на основной панели.
// ============================================================================
import { T } from "./neron_common.js";
import {
    registerMVNode, MV_API, MV_ERRORS, mvPost, mvGet, mvFetch, mvError, songChip, noteEl, el,
    heroGraphState, heroGraphWarning, framesGraphState, syncVisualInput,
} from "./mvideo_core.js";

const SEED_MAX = 0xFFFFFFFF;
const MAX_UPLOAD = 400 * 1024 * 1024;
const BRIEF_KEYS = ["briefRaw", "what_song", "how_sounds", "what_clip", "ref_desc", "motion_mode", "motion"];
const DRAFT_KEYS = ["title", "lyrics", "caption"];
const GROW_KEYS = ["briefRaw", "what_song", "how_sounds", "what_clip", "ref_desc", "motion", "lyrics", "caption"];

function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
}

function engName(e) {
    if (e === "silent") return T("Клип без звука", "Silent video");
    if (e === "ace_xl") return "ACE-Step 1.5 XL";
    if (e === "own") return T("своя запись", "own file");
    return "ACE Music Flash";
}

function rndSeed() {
    return Math.floor(Math.random() * (SEED_MAX + 1));
}

function reasonText(r) {
    const m = {
        "new take": ["добавлен новый дубль", "a new take was added"],
        "take switched": ["выбран другой дубль", "another take was selected"],
        "song text changed": ["изменены текст или звук", "lyrics or sound were changed"],
    };
    const x = m[String(r || "")];
    return x ? T(x[0], x[1]) : "";
}

function jobErrorText(j) {
    if (!j) return "";
    const k = j.error_key || "";
    const known = k && MV_ERRORS[k] ? T(MV_ERRORS[k][0], MV_ERRORS[k][1]) : "";
    let msg = known || j.error || k;
    if (j.error && k !== "song.cancelled" && k !== "song.interrupted") {
        const extra = String(j.error).slice(0, 300);
        if (extra && msg.indexOf(extra) < 0) msg += (msg ? " — " : "") + extra;
    }
    return msg;
}

registerMVNode("NeronMusicSong", {
    emoji: "🎵",
    titleRu: "Песня",
    titleEn: "Song",
    outputs: {
        bus: ["шина проекта", "project bus"],
        audio: ["звук песни", "song audio"],
        path: ["путь к файлу", "file path"],
    },
    inputs: {
        hero: ["фото героя (пин)", "hero photo (pin)"],
        frames: ["кадры «лестницы»", "frame ladder"],
        mid_frame_1: ["промежуточный 1 (пин)", "middle 1 (pin)"],
        mid_frame_2: ["промежуточный 2 (пин)", "middle 2 (pin)"],
        last_frame: ["последний кадр (пин)", "last frame (pin)"],
    },
    // В обычном режиме видна только шина frames; четыре IMAGE-пина — в «⚙ Эксперт»
    // (или если к ним уже подведён провод).
    publicInputs: [["frames", "NERON_MV_FRAMES"]],
    expertInputs: [["hero", "IMAGE"], ["mid_frame_1", "IMAGE"], ["mid_frame_2", "IMAGE"], ["last_frame", "IMAGE"]],
    chip: songChip,
    helpRu: `<p><b>🎵 Песня</b> — начало клипа. Здесь рождается песня, которая станет общей основой для всех форматов видео.</p>
<ol>
<li><b>Опишите песню словами</b> в большом поле и нажмите <b>«✨ Разобрать бриф»</b>: локальная нейросеть разложит описание на «О чём песня» (это видит только поэт), «Как звучит» и «О чём клип» (пригодится для раскадровки). Части можно править вручную.</li>
<li><b>«✍ Придумать текст»</b> — поэт напишет название и текст; <b>«🎛 Придумать звук»</b> — продюсер опишет звук по-английски. Оба поля можно править вручную.</li>
<li><b>«🎵 Создать песню»</b> запускает генерацию с seed из поля; <b>«➕ Ещё дубль»</b> — новый случайный seed. Слушайте дубли в плеере, выбирайте нужный в списке (клик по строке) и нажмите <b>«✅ Принять песню»</b>.</li>
<li><b>«📁 Своя песня»</b> — взять готовый звук из output или загрузить файл (до 400 МБ). Это тоже дубль.</li>
<li>Любая правка текста/звука или новый дубль снимает утверждение — примите песню заново. Без утверждённой песни «Разбор песни» не запустится.</li>
<li>Формат и камера применяются ко всему проекту. <b>Кадры необязательны.</b> Нода <b>«🖼 Кадры»</b> (четыре окна: первый, промежуточный 1, промежуточный 2, последний) подключается одним проводом <b>frames</b> к «Песне»; первый кадр становится фото героя. Без ноды «Кадры» откройте <b>«⚙ Эксперт»</b> — там те же входы пинами <b>hero</b>, <b>mid_frame_1</b>, <b>mid_frame_2</b>, <b>last_frame</b> под LoadImage. Прямой пин главнее шины для своего слота. Для генерации по тексту оставьте кадры пустыми.</li>
<li>Вверху выберите звук, язык вокала и исполнителя. Задайте 1–600 секунд. Для загруженной песни 0 означает весь трек. «Клип без звука» пропускает генерацию музыки и разбор песни.</li>
</ol>
<p>Генерация идёт на сервере: можно свернуть ноду — дубль появится в списке. Если ComfyUI перезапустили во время генерации, задача помечается как прерванная: запустите ещё раз.</p>`,
    helpEn: `<p><b>🎵 Song</b> is the start of the clip. Here the song is born — it becomes the shared base for every video format.</p>
<ol>
<li><b>Describe the song in words</b> in the big field and press <b>“✨ Split brief”</b>: the local LLM splits it into “What the song is about” (only the lyricist sees it), “How it sounds” and “What the clip is about” (used by the storyboard). The parts can be edited by hand.</li>
<li><b>“✍ Write lyrics”</b> — the lyricist writes the title and lyrics; <b>“🎛 Write sound”</b> — the producer describes the sound in English. Both fields can be edited by hand.</li>
<li><b>“🎵 Create song”</b> generates with the seed in the field; <b>“➕ Another take”</b> uses a new random seed. Listen to the takes in the player, pick one in the list (click a row) and press <b>“✅ Approve song”</b>.</li>
<li><b>“📁 My own song”</b> — take a finished audio file from output or upload one (up to 400 MB). It becomes a take too.</li>
<li>Any edit of the lyrics/sound or a new take drops the approval — approve the song again. Without an approved song the Song Analysis node will not start.</li>
<li>The aspect ratio and camera apply to all scenes. <b>Frames are optional.</b> The <b>🖼 Frames</b> node (four windows: first, middle 1, middle 2, last) connects with one <b>frames</b> wire to Song; the first frame becomes the hero photo. Without the Frames node open <b>⚙ Expert</b>: the same inputs are IMAGE pins there (<b>hero</b>, <b>mid_frame_1</b>, <b>mid_frame_2</b>, <b>last_frame</b>) for plain LoadImage nodes. A direct pin wins over the frames wire for its slot. Leave frames empty for text-only generation.</li>
<li>Choose audio, vocal language and singer at the top. Set 1–600 seconds. For uploaded audio, 0 uses the whole track. Silent video skips music generation and analysis.</li>
</ol>
<p>Generation runs on the server: you can leave the panel — the take appears in the list. If ComfyUI is restarted during generation the job is marked as interrupted: run it again.</p>`,
    resetTitleRu: "Очистить черновик брифа (сохранённый бриф на сервере не тронет)",
    resetTitleEn: "Clear the brief draft (the saved brief on the server is kept)",

    body(ctx) {
        const st = ctx.state;
        let info = null;
        let infoLoading = false;
        let takes = [];
        let curId = "";
        let job = null;
        let busy = false;
        let cameraPending = null;
        let mode = st.songMode === "own" ? "own" : "ai";
        let lastSlug = null;
        let hadProject = false;
        let keepDraftOnce = !!st.briefDraft;
        let loadingFields = false;
        let savingBrief = false;
        let savingSong = false;
        let pollTimer = null;
        let pollFails = 0;
        let lastAudioKey = "";
        let audioList = null;
        let ro = null;
        let lastW = 0;
        const dirty = new Set();
        const saveTimers = {};
        const els = {};

        const isRunning = () => !!job && (job.state === "running" || job.state === "queued");
        const dirtyFields = (keys) => keys.some((k) => dirty.has(k));
        const cancelSave = (k) => { if (saveTimers[k]) { clearTimeout(saveTimers[k]); saveTimers[k] = null; } };
        const setDis = (b, dis) => { if (b) b.disabled = !!dis; };

        // ---------- мелкие конструкторы ----------
        const mkTa = (min, max, ph) => {
            const t = el("textarea", "mv-ta");
            t.spellcheck = false;
            t.rows = 1;
            t.__min = min;
            t.__max = max;
            if (ph) t.placeholder = ph;
            t.addEventListener("keydown", (e) => {
                e.stopPropagation();
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); t.blur(); }
            });
            return t;
        };
        const grow = (t) => {
            if (!t || t.style.display === "none") return;
            t.style.height = "auto";
            const h = Math.max(t.__min || 40, Math.min(t.__max || 240, t.scrollHeight + 2));
            t.style.height = h + "px";
            ctx.scheduleFit();
        };
        const growAll = () => { for (const k of GROW_KEYS) grow(els[k]); };

        // ================= 1. БРИФ =================
        const secBrief = el("div", "mv-sec");
        const bHead = el("div", "mv-sec-h");
        bHead.appendChild(el("span", "mv-lbl", T("1 · ЧТО ЗА ПЕСНЯ — ОПИШИТЕ СЛОВАМИ", "1 · WHAT IS THE SONG — DESCRIBE IN WORDS")));
        const splitHint = el("span", "mv-hint", "");
        bHead.appendChild(splitHint);
        secBrief.appendChild(bHead);

        const taBrief = mkTa(84, 220, T(
            "Например: тёплая лирическая песня о возвращении домой после долгой дороги. Герой вспоминает город, дождь и друзей. Мужской голос, средний темп, гитара и мягкие барабаны, немного грустно, но со светлым финалом…",
            "For example: a warm lyrical song about coming back home after a long road. The hero remembers the city, the rain and friends. Male voice, mid tempo, guitar and soft drums, a bit sad but with a bright ending…"));
        els.briefRaw = taBrief;
        secBrief.appendChild(taBrief);

        const bRow = el("div", "mv-row");
        const btnSaveBrief = el("button", "mv-btn pri", "💾 " + T("Сохранить бриф", "Save brief"));
        btnSaveBrief.type = "button";
        btnSaveBrief.title = T("Сохранить описание песни в паспорт проекта", "Save the song description into the project passport");
        const btnSplit = el("button", "mv-btn", "✨ " + T("Разобрать бриф", "Split brief"));
        btnSplit.type = "button";
        btnSplit.title = T("Нейросеть разложит описание на три части: о чём песня, как звучит, о чём клип",
            "The LLM splits the description into three parts: what the song is about, how it sounds, what the clip is about");
        const briefHint = el("span", "mv-hint", T("сохраняется автоматически", "saved automatically"));
        bRow.append(btnSaveBrief, btnSplit, briefHint);
        secBrief.appendChild(bRow);

        const cellSong = el("div", "mv-cell");
        cellSong.appendChild(el("span", "mv-lbl", T("О ЧЁМ ПЕСНЯ (ВИДИТ ПОЭТ)", "WHAT THE SONG IS ABOUT (THE LYRICIST SEES THIS)")));
        const taWhat = mkTa(40, 130, T("тема, история, настроение, голос", "theme, story, mood, voice"));
        els.what_song = taWhat;
        cellSong.appendChild(taWhat);
        secBrief.appendChild(cellSong);

        const cols = el("div", "mv-cols");
        const cellSound = el("div", "mv-cell");
        cellSound.appendChild(el("span", "mv-lbl", T("КАК ЗВУЧИТ", "HOW IT SOUNDS")));
        const taHow = mkTa(40, 130, T("жанр, темп, инструменты", "genre, tempo, instruments"));
        els.how_sounds = taHow;
        cellSound.appendChild(taHow);
        const cellClip = el("div", "mv-cell");
        cellClip.appendChild(el("span", "mv-lbl", T("О ЧЁМ КЛИП", "WHAT THE CLIP IS ABOUT")));
        const taClip = mkTa(40, 130, T("герой, места, действие, стиль", "hero, places, action, style"));
        els.what_clip = taClip;
        cellClip.appendChild(taClip);
        cols.append(cellSound, cellClip);
        secBrief.appendChild(cols);

        const cellRef = el("div", "mv-cell");
        cellRef.appendChild(el("span", "mv-lbl", T("ОПИСАНИЕ ФОТО ГЕРОЯ / РЕФЕРЕНСА (КТО НА ФОТО — НЕОБЯЗАТЕЛЬНО)",
            "REFERENCE / HERO PHOTO DESCRIPTION (WHO IS ON IT — OPTIONAL)")));
        const taRef = mkTa(38, 120, T(
            "например: длинные тёмные волосы, серебристое платье, фотореализм",
            "e.g. long dark hair, silver dress, photorealism"));
        taRef.title = T("Текстовый якорь для раскадровщика: сколько людей на референсе, внешность/волосы/одежда/стиль. Картинка всё равно передаётся движку; описание только помогает LLM не выдумывать лишних людей и детали.",
            "Text anchor for the storyboard planner: how many people are on the reference, look/hair/outfit/style. The real image is still sent to the engine; this only helps the LLM avoid inventing extra people and details.");
        els.ref_desc = taRef;
        cellRef.appendChild(taRef);
        const refHint = el("div", "mv-hint", T("Помогает раскадровке держать героя/группу и стиль; меняется — сбрасывает утверждение раскадровки.",
            "Helps the storyboard keep the hero/group and style; changing it resets storyboard approval."));
        cellRef.appendChild(refHint);
        secBrief.appendChild(cellRef);
        const motionHead = el("div", "mv-row");
        const motionMode = el("select", "mv-sel sm");
        motionMode.append(new Option(T("Авто", "Auto"), "auto"),
            new Option(T("По описанию", "Guided"), "guided"),
            new Option(T("Строго по тексту", "Exact text"), "strict"));
        const taMotion = mkTa(38, 130, T("Например: машина плавно разгоняется и входит в правый поворот",
            "Example: the car accelerates gently into a right turn"));
        taMotion.maxLength = 1500;
        const motionHint = el("div", "mv-hint");
        const showMotion = () => {
            motionHint.textContent = motionMode.value === "strict"
                ? T("Ваше действие без дополнений. Камера и вокал задаются отдельно.", "Use the action as written. Camera and voice are separate.")
                : motionMode.value === "guided"
                    ? T("Ваш текст остаётся в каждой сцене. Автопромптер уточняет только исполнение.", "Keep your text in every scene and add only performance details.")
                    : T("Если есть текст, автопромптер только дополняет его. Без текста подбирает движение по фото, описанию и ритму.", "Enter an action to add details only. Leave blank to plan from the photo, description and rhythm.");
        };
        els.motion_mode = motionMode;
        els.motion = taMotion;
        motionHead.append(el("span", "mv-lbl", T("ДВИЖЕНИЕ В КАДРЕ", "SUBJECT MOTION")), motionMode);
        secBrief.append(motionHead, taMotion, motionHint);
        showMotion();
        ctx.body.appendChild(secBrief);

        // ================= РЕЖИМ =================
        const secMode = el("div", "mv-row");
        const seg = el("div", "mv-seg");
        const btnModeAI = el("button", "", "🎵 " + T("Сгенерировать песню", "Generate a song"));
        const btnModeOwn = el("button", "", "📁 " + T("Своя песня", "My own song"));
        btnModeAI.type = "button";
        btnModeOwn.type = "button";
        btnModeAI.title = T("Текст и звук придумывает нейросеть, песню поёт ACE Music", "The LLM writes lyrics and sound, ACE Music sings the song");
        btnModeOwn.title = T("Взять готовую запись из output или загрузить свой файл", "Take a finished recording from output or upload your own file");
        seg.append(btnModeAI, btnModeOwn);
        const modeHint = el("span", "mv-hint", "");
        secMode.append(seg, modeHint);
        ctx.body.appendChild(secMode);

        // ---- ДЛИНА КЛИПА (видна всем, не в Эксперте) ----
        const secClip = el("div", "mv-sec");
        const clipHead = el("div", "mv-sec-h");
        clipHead.appendChild(el("span", "mv-lbl", T("ДЛИНА КЛИПА, СЕК", "CLIP LENGTH, SEC")));
        const inClip = el("input", "mv-in num");
        inClip.type = "text"; inClip.inputMode = "numeric";
        inClip.placeholder = "1–600";
        inClip.maxLength = 4;
        inClip.title = T("Длительность в секундах. 0 — только для готовой записи.", "Seconds. 0 is only for existing recordings.");
        clipHead.appendChild(inClip);
        // ползунок длины клипа: любое целое число секунд (0 = вся песня), без «жёстких» пресетов
        const clipRow = el("div", "mv-row");
        const clipRange = el("input", "mv-range");
        clipRange.type = "range"; clipRange.min = "0"; clipRange.max = "600"; clipRange.step = "1"; clipRange.value = "0";
        clipRange.style.flex = "1"; clipRange.style.minWidth = "120px"; clipRange.style.accentColor = "#7c5cd6";
        clipRange.title = inClip.title;
        const clipVal = el("span", "mv-hint ok", "");
        clipVal.style.minWidth = "84px"; clipVal.style.fontWeight = "800";
        clipVal.style.color = "#ffd166";
        const clipHint = el("div", "mv-hint");
        clipHint.setAttribute("role", "alert");
        const durationWarning = T("Укажите длительность песни от 1 до 600 секунд. Генерация не запущена.", "Set the song length to 1–600 seconds. Generation has not started.");
        const clipLabel = (syncInput = true) => {
            const v = parseInt(String(clipRange.value || "0"), 10) || 0;
            clipVal.textContent = v > 0 ? (v + " " + T("с", "s") + " · " + Math.floor(v / 60) + ":" + (v % 60 < 10 ? "0" : "") + (v % 60)) : mode === "own" ? T("вся песня", "whole song") : T("не задано", "not set");
            if (syncInput) inClip.value = v > 0 ? String(v) : "";
            clipHint.className = "mv-hint" + (!v && mode === "ai" ? " warn" : "");
            clipHint.textContent = mode === "own" ? T("0 — вся запись. Иначе берутся первые N секунд.", "0 uses the whole track. Otherwise use the first N seconds.")
                : T("Для генерации обязательно укажите 1–600 секунд.", "Generation requires a length of 1–600 seconds.");
            inClip.placeholder = mode === "own" ? "0" : "1–600";
        };
        const readSeconds = () => /^\d+$/.test(inClip.value.trim()) && Number(inClip.value) <= 600 ? Number(inClip.value) : 0;
        const warnDuration = () => {
            clipHint.className = "mv-hint warn";
            clipHint.textContent = "⚠ " + durationWarning;
            ctx.setStatus(durationWarning, "err");
            requestAnimationFrame(() => { if (ctx.alive) { inClip.focus(); inClip.select(); } });
        };
        const ratios = ["16:9", "9:16", "1:1", "4:5"];
        const ratio = el("select", "mv-sel sm");
        ratio.title = T("Формат всего клипа. Несколько форматов — в раскадровке.", "Clip aspect ratio. Select multiple formats in Storyboard.");
        ratio.style.flex = "0 0 auto";
        for (const key of ratios) ratio.appendChild(new Option(key, key));
        const multi = new Option("", "multi");
        multi.disabled = true;
        ratio.appendChild(multi);
        const saveRatio = async (slug, key) => {
            const formats = Object.fromEntries(ratios.map(id => [id, {enabled: id === key}]));
            return (await mvPost(MV_API + "/storyboard/formats", {slug, formats})).project;
        };
        ratio.addEventListener("change", async () => {
            if (!ctx.project) return;
            const slug = ctx.slug;
            ratio.disabled = true;
            try {
                const p = await saveRatio(slug, ratio.value);
                if (!ctx.alive || ctx.slug !== slug) return;
                ctx.applyProject(p);
                ctx.notifyProjectChanged(p, false);
            } catch (e) {
                ctx.setStatus(mvError(e), "err");
            } finally {
                ratio.disabled = false;
                if (ctx.project) fillFields(ctx.project, false);
            }
        });
        clipRow.append(clipRange, clipVal, ratio);
        secClip.append(clipHead, clipRow, clipHint);
        clipLabel();
        ctx.body.appendChild(secClip);

        // ---- КАМЕРА (словарь H3-автопромптера; видна всем) ----
        const secCam = el("div", "mv-sec");
        secCam.appendChild(el("span", "mv-lbl", T("🎥 КАМЕРА (H3)", "🎥 CAMERA (H3)")));
        const camMode = el("select", "mv-sel sm");
        camMode.append(new Option(T("Статика", "Static"), "static"),
            new Option(T("Свободный полёт", "Free movement"), "flight"),
            new Option(T("Своими словами", "Custom prompt"), "custom"),
            new Option(T("Авто по сценам", "Auto per scene"), "auto"));
        const opt = (pairs) => { const sl = el("select", "mv-sel sm"); for (const [v, t] of pairs) { const o = el("option", "", t); o.value = v; sl.appendChild(o); } return sl; };
        const camMove = opt([["static","Заморозить / Static"],["dolly_in","Наезд / Dolly in"],["dolly_out","Отъезд / Dolly out"],["pan_left","Панорама влево"],["pan_right","Панорама вправо"],["tilt_up","Наклон вверх"],["tilt_down","Наклон вниз"],["orbit","Облёт / Orbit"],["tracking","Следование / Tracking"],["crane_up","Кран вверх"],["crane_down","Кран вниз"],["zoom_in","Зум вперёд"],["handheld","С рук / Handheld"]]);
        const camAngle = opt([["eye_level","На уровне глаз"],["high","Сверху / High"],["low","Снизу / Low"],["top_down","Вид сверху / Top-down"],["dutch","Наклонная / Dutch"],["over_shoulder","Из-за плеча"],["pov","От первого лица / POV"],["side","Сбоку ~90° / Side"],["behind","Сзади / Behind"]]);
        const camSize = opt([["auto","Крупность: авто"],["wide","Общий / Wide"],["full","Полный рост / Full"],["medium","Средний / Medium"],["close_up","Крупный / Close-up"],["extreme_close_up","Очень крупный / Extreme"]]);
        const camLens = opt([["auto","Объектив: авто"],["24","24 мм"],["35","35 мм"],["50","50 мм"],["85","85 мм"],["135","135 мм"]]);
        const camSpeed = opt([["auto","Скорость: авто"],["slow","Медленно"],["medium","Средне"],["fast","Быстро"]]);
        const camExtra = el("input", "mv-in"); camExtra.type = "text"; camExtra.placeholder = T("своё: напр. «камера медленно отъезжает и поднимается»", "extra: e.g. “camera slowly pulls back and rises”");
        camMove.options[0].remove();
        camMove.prepend(new Option(T("Только ракурс", "Angle only"), "angle"));
        camMove.append(new Option(T("Зум назад", "Zoom out"), "zoom_out"));
        camAngle.prepend(new Option(T("Исходный ракурс", "Original angle"), "auto"));
        camMove.value = "angle";
        camAngle.value = "auto";
        const camRow1 = el("div", "mv-row"); camRow1.append(el("span", "mv-lbl", T("РЕЖИМ", "MODE")), camMode);
        const flightRow = el("div", "mv-row"); flightRow.append(camMove, camAngle);
        const camRow2 = el("div", "mv-row"); camRow2.append(camSize, camLens, camSpeed);
        const camRow3 = el("div", "mv-row"); camRow3.append(camExtra);
        const camHint = el("div", "mv-hint");
        const showCamera = () => {
            const mode = camMode.value;
            flightRow.style.display = camRow2.style.display = mode === "flight" ? "" : "none";
            camRow3.style.display = mode === "custom" ? "" : "none";
            for (const e of [camMove, camAngle, camSize, camLens, camSpeed]) e.disabled = mode !== "flight";
            camSpeed.disabled ||= camMove.value === "angle";
            camExtra.disabled = mode !== "custom";
            camHint.textContent = ({
                static: T("Камера неподвижна. Без зума и смены ракурса.", "Locked framing. No zoom or angle changes."),
                flight: T("Движение и ракурс действуют во всех сценах, включая липсинк.", "Movement and angle apply to all scenes, including lip sync."),
                custom: T("Введите команду для H3 и нажмите Enter.", "Enter your H3 camera instructions and press Enter."),
                auto: T("Планировщик выбирает камеру по сценам.", "The planner chooses the camera per scene.")
            })[mode];
            ctx.scheduleFit?.();
        };
        secCam.append(camRow1, flightRow, camRow2, camRow3, camHint);
        showCamera();
        ctx.body.appendChild(secCam);

        // ================= 2. ТЕКСТ И ЗВУК =================
        const secAI = el("div", "mv-sec");
        secAI.appendChild(el("span", "mv-lbl", T("2 · ТЕКСТ И ЗВУК ПЕСНИ", "2 · LYRICS AND SOUND")));
        const aiRow = el("div", "mv-row");
        const btnText = el("button", "mv-btn", "✍ " + T("Придумать текст", "Write lyrics"));
        btnText.type = "button";
        btnText.title = T("Локальная нейросеть-поэт напишет текст по полю «О чём песня»",
            "The local LLM lyricist writes lyrics from “What the song is about”");
        const btnSound = el("button", "mv-btn", "🎛 " + T("Придумать звук", "Write sound"));
        btnSound.type = "button";
        btnSound.title = T("Локальная нейросеть-продюсер опишет звук по-английски для генератора",
            "The local LLM producer describes the sound in English for the generator");
        const llmHint = el("span", "mv-hint", "");
        aiRow.append(btnText, btnSound, llmHint);
        secAI.appendChild(aiRow);

        const titleRow = el("div", "mv-line");
        titleRow.appendChild(el("span", "mv-lbl", T("НАЗВАНИЕ", "TITLE")));
        const inTitle = el("input", "mv-in");
        inTitle.type = "text";
        inTitle.placeholder = T("название песни", "song title");
        els.title = inTitle;
        titleRow.appendChild(inTitle);
        secAI.appendChild(titleRow);

        const lyrCell = el("div", "mv-cell");
        const lyrLbl = el("span", "mv-lbl", T("ТЕКСТ ПЕСНИ (ТЕГИ В [КВАДРАТНЫХ СКОБКАХ])", "LYRICS (TAGS IN [SQUARE BRACKETS])"));
        lyrCell.appendChild(lyrLbl);
        const taLyr = mkTa(84, 230, T("Текст песни с тегами [Verse 1], [Chorus]… или кнопка «Придумать текст»",
            "Lyrics with [Verse 1], [Chorus]… tags, or press “Write lyrics”"));
        els.lyrics = taLyr;
        lyrCell.appendChild(taLyr);
        secAI.appendChild(lyrCell);

        const capCell = el("div", "mv-cell");
        capCell.appendChild(el("span", "mv-lbl", T("ЗВУК (ПО-АНГЛИЙСКИ — ДЛЯ ГЕНЕРАТОРА)", "SOUND (ENGLISH — FOR THE GENERATOR)")));
        const taCap = mkTa(46, 150, T("жанр, темп (BPM), инструменты, голос…", "genre, tempo (BPM), instruments, voice…"));
        els.caption = taCap;
        capCell.appendChild(taCap);
        secAI.appendChild(capCell);
        ctx.body.appendChild(secAI);

        // ================= 2. СВОЯ ПЕСНЯ =================
        const secOwn = el("div", "mv-sec");
        secOwn.appendChild(el("span", "mv-lbl", T("2 · СВОЯ ПЕСНЯ — ГОТОВАЯ ЗАПИСЬ", "2 · OWN SONG — A FINISHED RECORDING")));
        const ownRow = el("div", "mv-row");
        const selAudio = el("select", "mv-sel");
        selAudio.style.flex = "1";
        selAudio.style.width = "auto";
        selAudio.style.minWidth = "90px";
        selAudio.title = T("Звуковые файлы в папке output (кроме проектов Neron Music Video)", "Audio files in the output folder (except Neron Music Video projects)");
        const btnList = el("button", "mv-btn", "⟳");
        btnList.type = "button";
        btnList.title = T("Обновить список звуковых файлов в output", "Refresh the list of audio files in output");
        const btnOwn = el("button", "mv-btn pri", "📁 " + T("Взять из output", "Take from output"));
        btnOwn.type = "button";
        ownRow.append(selAudio, btnList, btnOwn);
        secOwn.appendChild(ownRow);
        const upRow = el("div", "mv-row");
        const btnUpload = el("button", "mv-btn", "⬆ " + T("Загрузить файл", "Upload a file"));
        btnUpload.type = "button";
        const fileIn = el("input");
        fileIn.type = "file";
        fileIn.accept = "audio/*,.flac,.wav,.mp3,.ogg,.oga,.opus,.m4a,.aac,.aiff,.aif";
        fileIn.style.display = "none";
        const upHint = el("span", "mv-hint", T("flac, wav, mp3, ogg, opus, m4a… до 400 МБ", "flac, wav, mp3, ogg, opus, m4a… up to 400 MB"));
        upRow.append(btnUpload, fileIn, upHint);
        secOwn.appendChild(upRow);
        secOwn.appendChild(noteEl(T("Файл копируется в проект и становится дублем — его можно утвердить и разбирать как обычную песню.",
            "The file is copied into the project as a take — approve it and analyse it like any other song.")));
        ctx.body.appendChild(secOwn);

        // ================= ЭКСПЕРТ =================
        const secExp = el("div", "mv-exp");
        secExp.appendChild(el("span", "mv-lbl", "⚙ " + T("ТОНКИЕ НАСТРОЙКИ ПЕСНИ (ЭКСПЕРТ)", "FINE SONG SETTINGS (EXPERT)")));
        const vocals = el("div", "mv-sec");
        vocals.style.border = "1px solid #8d74cb";
        const soundMode = el("select", "mv-sel");
        soundMode.append(new Option(T("Песня с вокалом", "Song with vocals"), "song"),
            new Option(T("Музыка без вокала", "Instrumental music"), "instrumental"),
            new Option(T("Клип без звука", "Silent video"), "silent"));
        const soundRow = el("label", "mv-row");
        soundRow.append(el("span", "mv-lbl", T("ЗВУК", "AUDIO")), soundMode);
        const singer = el("select", "mv-sel");
        singer.append(new Option(T("Авто", "Auto"), "auto"), new Option(T("Женщина", "Female"), "female"),
            new Option(T("Мужчина", "Male"), "male"));
        const singerRow = el("label", "mv-row");
        singerRow.append(el("span", "mv-lbl", T("КТО ПОЁТ", "LEAD SINGER")), singer);
        const langRow = el("label", "mv-row");
        langRow.appendChild(el("span", "mv-lbl", T("ЯЗЫК ВОКАЛА", "VOCAL LANGUAGE")));
        const selLang = el("select", "mv-sel");
        for (const [v, ru, en] of [["auto", "Авто (по описанию)", "Auto (from brief)"], ["ru", "Русский", "Russian"], ["en", "Английский", "English"]]) {
            const o = el("option", "", T(ru, en));
            o.value = v;
            selLang.appendChild(o);
        }
        selLang.title = T("На каком языке поёт вокалист", "The language of the vocals");
        langRow.appendChild(selLang);
        const langHint = el("div", "mv-hint");
        for (const row of [soundRow,langRow,singerRow]) {
            row.style.display = "grid";
            row.style.gridTemplateColumns = "minmax(105px, 36%) minmax(0, 1fr)";
            row.lastChild.style.width = "100%";
        }
        vocals.append(soundRow, langRow, singerRow, langHint);
        ctx.body.insertBefore(vocals, secBrief);

        const expRow2 = el("div", "mv-row");
        expRow2.appendChild(el("span", "mv-lbl", T("ДВИЖОК", "ENGINE")));
        const selEngine = el("select", "mv-sel");
        selEngine.style.flex = "1";
        selEngine.style.width = "auto";
        selEngine.style.minWidth = "100px";
        const oF = el("option", "", "ACE Music Flash (" + T("рекомендуется", "recommended") + ")");
        oF.value = "ace_flash";
        const oX = el("option", "", "ACE-Step 1.5 XL (" + T("эксперимент", "experimental") + ")");
        oX.value = "ace_xl";
        selEngine.append(oF, oX);
        expRow2.appendChild(selEngine);
        secExp.appendChild(expRow2);
        const engHint = el("span", "mv-hint", "");
        secExp.appendChild(engHint);
        secExp.appendChild(noteEl(T("Seed виден в строке «Создать песню». «Создать песню» использует seed из поля, «Ещё дубль» — новый случайный. Одинаковый seed и текст дают похожий результат.",
            "The seed is shown in the “Create the song” row. “Create song” uses the seed in the field, “Another take” picks a new random one. The same seed and text give a similar result.")));
        ctx.body.appendChild(secExp);

        // ================= 3. СОЗДАТЬ ПЕСНЮ =================
        const secCreate = el("div", "mv-sec");
        secCreate.appendChild(el("span", "mv-lbl", T("3 · СОЗДАТЬ ПЕСНЮ", "3 · CREATE THE SONG")));
        const gRow = el("div", "mv-row");
        gRow.appendChild(el("span", "mv-lbl", "SEED"));
        const inSeed = el("input", "mv-in num");
        inSeed.type = "text";
        inSeed.inputMode = "numeric";
        inSeed.placeholder = T("случайный", "random");
        inSeed.title = T("Зерно генерации: одинаковый seed и текст дают похожий результат. Пусто — случайный.",
            "Generation seed: the same seed and text give a similar result. Empty — random.");
        els.seed = inSeed;
        const btnDice = el("button", "mv-btn", "🎲");
        btnDice.type = "button";
        btnDice.title = T("Новый случайный seed", "New random seed");
        const btnGen = el("button", "mv-btn pri", "🎵 " + T("Создать песню", "Create song"));
        btnGen.type = "button";
        btnGen.title = T("Сгенерировать песню с seed из поля", "Generate the song with the seed in the field");
        const btnMore = el("button", "mv-btn", "➕ " + T("Ещё дубль", "Another take"));
        btnMore.type = "button";
        btnMore.title = T("Сгенерировать ещё один дубль с новым случайным seed", "Generate one more take with a new random seed");
        const btnStop = el("button", "mv-btn danger", "⏹ " + T("Стоп", "Stop"));
        btnStop.type = "button";
        btnStop.title = T("Остановить генерацию", "Stop the generation");
        gRow.append(inSeed, btnDice, btnGen, btnMore, btnStop);
        secCreate.appendChild(gRow);
        const jobLine = el("div", "mv-hint", "");
        secCreate.appendChild(jobLine);
        ctx.body.appendChild(secCreate);

        // ================= ДУБЛИ + ПЛЕЕР + УТВЕРЖДЕНИЕ =================
        const secTakes = el("div", "mv-sec");
        secTakes.appendChild(el("span", "mv-lbl", T("ДУБЛИ ПЕСНИ", "SONG TAKES")));
        const takesBox = el("div", "mv-takes");
        secTakes.appendChild(takesBox);
        const takeInfo = el("span", "mv-hint", "");
        secTakes.appendChild(takeInfo);
        const audioEl = el("audio", "mv-audio");
        audioEl.controls = true;
        audioEl.preload = "none";
        audioEl.style.display = "none";
        secTakes.appendChild(audioEl);
        const apprRow = el("div", "mv-row");
        const btnApprove = el("button", "mv-btn ok big", "✅ " + T("Принять песню", "Approve song"));
        btnApprove.type = "button";
        btnApprove.title = T("Утвердить выбранный дубль — после этого песню можно разбирать и строить клип",
            "Approve the selected take — after that the song can be analysed and the clip built");
        apprRow.appendChild(btnApprove);
        const apprHint = el("span", "mv-hint", "");
        apprRow.appendChild(apprHint);
        secTakes.appendChild(apprRow);
        ctx.body.appendChild(secTakes);

        // Кадры «лестницы» проекта (первый = фото героя): превью из сохранённых файлов
        const FRAME_SLOTS = [
            ["first", "1 · первый", "1 · first"],
            ["mid1", "2 · промежуточный", "2 · middle 1"],
            ["mid2", "3 · промежуточный", "3 · middle 2"],
            ["last", "4 · последний", "4 · last"],
        ];
        const heroBox = el("div", "mv-hero");
        heroBox.style.display = "none";
        const framesRow = el("div", "mv-frames");
        const heroNote = el("span", "mv-hint", "");
        heroBox.append(framesRow, heroNote);
        const frameCells = {};
        for (const [key, ru, en] of FRAME_SLOTS) {
            const cell = el("div", "mv-frame");
            cell.style.display = "none";
            const img = el("img");
            img.alt = key;
            img.style.display = "none";
            img.title = T("Открыть кадр в новой вкладке", "Open the frame in a new tab");
            img.addEventListener("click", () => { try { window.open(img.src, "_blank"); } catch (e) { /* ок */ } });
            const cap = el("span", "", T(ru, en));
            cell.append(img, cap);
            framesRow.appendChild(cell);
            frameCells[key] = { cell, img, cap, lastKey: "", lastUrl: "" };
        }
        ctx.body.appendChild(heroBox);

        // ---------- отрисовка ----------
        const renderTakes = () => {
            takesBox.innerHTML = "";
            const pp = ctx.project;
            if (!pp) return;
            if (!takes.length) {
                takesBox.appendChild(noteEl(T("Дублей пока нет. Создайте песню или выберите свою запись.",
                    "No takes yet. Create a song or pick your own recording.")));
                return;
            }
            const approved = (pp.song || {}).status === "approved" ? (pp.song || {}).approved_take : null;
            for (const t of takes) {
                const row = el("div", "mv-take" + (t.id === curId ? " cur" : ""));
                row.title = T("Нажмите, чтобы выбрать дубль", "Click to select this take");
                row.appendChild(el("span", "tid", t.id || ""));
                const parts = [engName(t.engine)];
                if (t.duration) parts.push(fmtDur(t.duration));
                if (t.seed != null) parts.push("🎲 " + t.seed);
                if (t.own && t.source_name) parts.push(t.source_name);
                else if (t.title) parts.push("«" + t.title + "»");
                row.appendChild(el("span", "tmeta", parts.join(" · ")));
                if (t.id === curId) row.appendChild(el("span", "ttag", "● " + T("выбран", "current")));
                if (approved && approved === t.id) row.appendChild(el("span", "ttag", "✅"));
                const delBtn = el("button", "tdel", "🗑");
                delBtn.type = "button";
                delBtn.title = T("Удалить дубль (нажать дважды)", "Delete take (click twice)");
                delBtn.disabled = busy || isRunning() || !pp;
                let delArmed = false, delTimer = null;
                delBtn.addEventListener("click", (ev) => {
                    ev.stopPropagation();
                    if (busy || isRunning() || !pp) return;
                    if (!delArmed) {
                        delArmed = true;
                        delBtn.classList.add("arm");
                        delBtn.textContent = "✕?";
                        delBtn.title = T("Нажмите ещё раз для удаления дубля", "Click again to delete this take");
                        delTimer = setTimeout(() => {
                            delArmed = false;
                            delBtn.classList.remove("arm");
                            delBtn.textContent = "🗑";
                            delBtn.title = T("Удалить дубль (нажать дважды)", "Delete take (click twice)");
                        }, 2200);
                        return;
                    }
                    clearTimeout(delTimer);
                    delArmed = false;
                    doDeleteTake(t.id);
                });
                row.appendChild(delBtn);
                row.addEventListener("click", () => { if (!busy && !isRunning() && t.id !== curId) doSelect(t.id); });
                takesBox.appendChild(row);
            }
        };

        const renderPlayer = () => {
            const pp = ctx.project;
            const sg = (pp && pp.song) || {};
            const rel = sg.audio_file;
            if (!pp || !rel || sg.engine === "silent") {
                if (audioEl.style.display !== "none") {
                    audioEl.style.display = "none";
                    try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (e) { /* ок */ }
                }
                lastAudioKey = "";
                return;
            }
            audioEl.style.display = "";
            const key = pp.slug + "|" + rel + "|" + (sg.attempt || 0);
            if (key !== lastAudioKey) {
                lastAudioKey = key;
                audioEl.src = MV_API + "/file?slug=" + encodeURIComponent(pp.slug) + "&rel=" + encodeURIComponent(rel) + "&t=" + Date.now();
                try { audioEl.load(); } catch (e) { /* ок */ }
            }
        };

        const renderHero = () => {
            const pp = ctx.project;
            const h = (pp && pp.hero) || {};
            const fr = (pp && pp.frames) || {};
            const rels = {
                first: h.image || "",
                mid1: (fr.mid1 || {}).image || "",
                mid2: (fr.mid2 || {}).image || "",
                last: (fr.last || {}).image || "",
            };
            const have = FRAME_SLOTS.filter(([k]) => !!rels[k]).length;
            const hs = heroGraphState(ctx.node);
            const fs = framesGraphState(ctx.node);
            const connected = !!(fs && fs.ok);
            // подключена нода «Кадры» — вход hero не нужен, не пугаем предупреждением
            const hw = connected ? "" : heroGraphWarning(hs, !!(pp && h.image));
            for (const [key] of FRAME_SLOTS) {
                const c = frameCells[key];
                const rel = rels[key];
                if (!pp || !rel) {
                    c.cell.style.display = "none";
                    c.lastKey = "";
                    continue;
                }
                c.cell.style.display = "";
                c.img.style.display = "";
                const k = pp.slug + "|" + rel;
                if (k !== c.lastKey) {
                    c.lastKey = k;
                    c.lastUrl = MV_API + "/file?slug=" + encodeURIComponent(pp.slug) + "&rel=" + encodeURIComponent(rel) + "&t=" + Date.now();
                    c.img.src = c.lastUrl;
                }
                c.img.title = rel;
            }
            let note = "";
            if (hw) {
                note = hw;
            } else if (connected) {
                const n = (fs && fs.count) || 0;
                if (fs.isFrames) {
                    note = n > 0
                        ? T(`🎞 Нода «Кадры» подключена: заполнено ${n} из 4 окон. Первый кадр — фото героя.`,
                            `🎞 The Frames node is connected: ${n} of 4 windows filled. The first frame is the hero photo.`)
                        : T("🎞 Нода «Кадры» подключена, но окна пусты: клип будет по описанию. Заполните окна или отключите вход frames.",
                            "🎞 The Frames node is connected but its windows are empty: the clip will follow the text. Fill the windows or disconnect frames.");
                } else {
                    note = T("🎞 Вход frames подключён: кадры «лестницы» придут при запуске «Песни».",
                        "🎞 The frames input is connected: ladder frames arrive when Song runs.");
                }
            } else if (have > 0) {
                note = T("Кадры «лестницы» сохранены в проект. Первый кадр — фото героя (раскадровка и сцены).",
                    "Ladder frames are saved in the project. The first frame is the hero photo (storyboard and scenes).");
            } else {
                note = T("Кадров нет: подключите ноду «🖼 Кадры» к входу frames — или откройте «⚙ Эксперт» и подайте фото в hero. Без кадров клип собирается по описанию.",
                    "No frames: connect the 🖼 Frames node to the frames input — or open ⚙ Expert and feed a photo to hero. Without frames the clip follows the text.");
            }
            heroNote.textContent = note;
            heroNote.className = "mv-hint" + (hw ? " warn" : "");
            const show = have > 0 || connected || !!st.expert || !!hw;
            heroBox.style.display = show ? "" : "none";
        };

        const refreshUI = () => {
            const pp = ctx.project;
            const sg = (pp && pp.song) || {};
            const b = (pp && pp.brief) || {};
            const has = !!pp;
            const running = isRunning();
            const lock = busy || running;
            setDis(inClip, lock);
            setDis(clipRange, lock);
            if (running && job.requested_duration) {
                clipHint.textContent = T("Дубль уже запущен: ", "Take in progress: ") + job.requested_duration + T(" с. Для изменения нажмите «Стоп».", " s. Stop to change length.");
            }

            btnModeAI.classList.toggle("on", mode === "ai");
            btnModeOwn.classList.toggle("on", mode === "own");
            setDis(btnModeAI, lock);
            setDis(btnModeOwn, lock);
            const silent = soundMode.value === "silent";
            vocals.style.display = mode === "ai" ? "" : "none";
            btnModeAI.textContent = silent && mode === "ai" ? T("Создать клип без звука", "Prepare silent video")
                : "🎵 " + T("Сгенерировать песню", "Generate a song");
            secAI.style.display = mode === "ai" && !silent ? "" : "none";
            secCreate.style.display = mode === "ai" && !silent ? "" : "none";
            secOwn.style.display = mode === "own" ? "" : "none";
            secExp.style.display = st.expert ? "" : "none";
            modeHint.textContent = mode === "ai" && silent ? T("После подготовки переходите к раскадровке.", "Continue to Storyboard after preparation.") : mode === "ai"
                ? T("нейросеть придумает текст и звук, затем соберёт песню", "the LLM writes lyrics and sound, then the engine builds the song")
                : T("готовая запись: файл из output или загрузка", "a finished recording: a file from output or an upload");

            // ---- подсказка о разборе брифа ----
            const raw = String(b.raw || "").trim();
            const partsAny = !!(String(b.what_song || "").trim() || String(b.how_sounds || "").trim() || String(b.what_clip || "").trim());
            if (!has || !raw) {
                splitHint.textContent = raw ? "" : T("сначала опишите песню", "describe the song first");
                splitHint.className = "mv-hint";
            } else if (b.split_raw === b.raw) {
                splitHint.textContent = "✓ " + T("бриф разобран", "brief split");
                splitHint.className = "mv-hint ok";
            } else {
                splitHint.textContent = "⚠ " + (partsAny
                    ? T("бриф изменён после разбора — «Разобрать бриф» обновит части", "brief changed after the split — “Split brief” updates the parts")
                    : T("бриф ещё не разобран — нажмите «Разобрать бриф»", "brief not split yet — press “Split brief”"));
                splitHint.className = "mv-hint warn";
            }

            // ---- LLM ----
            const llmOk = !!(info && info.llm && info.llm.ready);
            const llmBad = !!info && !llmOk;
            llmHint.textContent = llmBad ? T("При первом запросе загрузятся Qwen и локальный сервер.", "Qwen and the local server will download on first use.") : "";
            llmHint.className = "mv-hint" + (llmBad ? " warn" : "");

            // ---- готовность движка ----
            if (info && info.engines) {
                const eng = selEngine.value === "ace_xl" ? "ace_xl" : "ace_flash";
                const e = info.engines[eng] || {};
                if (e.ready) {
                    engHint.textContent = eng === "ace_xl"
                        ? "✓ " + T("ACE-Step 1.5 XL готова (эксперимент: дольше и тяжелее Flash)", "ACE-Step 1.5 XL is ready (experimental: slower and heavier than Flash)")
                        : "✓ " + T("ACE Music Flash готова", "ACE Music Flash is ready");
                    engHint.className = "mv-hint ok";
                } else {
                    const miss = [];
                    if (e.missing_nodes && e.missing_nodes.length) miss.push(T("нет нод: ", "missing nodes: ") + e.missing_nodes.join(", "));
                    else if (e.missing_models && e.missing_models.length) miss.push(T("нет моделей: ", "missing models: ") + e.missing_models.join(", "));
                    else if (eng === "ace_flash") miss.push(T("нет модели ", "no model ") + (e.filename || ""));
                    engHint.textContent = "✗ " + T("движок не готов", "engine is not ready") + (miss.length ? " — " + miss.join("; ") : "");
                    engHint.className = "mv-hint warn";
                }
            } else {
                engHint.textContent = "";
                engHint.className = "mv-hint";
            }

            // ---- кнопки ----
            const effRaw = (dirty.has("briefRaw") ? taBrief.value : raw).trim();
            const effWhat = (dirty.has("what_song") ? taWhat.value : (b.what_song || "")).trim();
            const effHow = (dirty.has("how_sounds") ? taHow.value : (b.how_sounds || "")).trim();
            const effCap = dirty.has("caption") ? taCap.value : (sg.caption || "");
            const effLyr = dirty.has("lyrics") ? taLyr.value : (sg.lyrics || "");
            const effInst = soundMode.value !== "song";
            const ideaAny = !!(effRaw || effWhat || effHow);
            const fullAI = !!effCap.trim() && (effInst || !!effLyr.trim());
            const canAI = !lock && mode === "ai";
            setDis(btnSaveBrief, lock || !effRaw);
            setDis(btnSplit, lock || !effRaw);
            setDis(btnText, lock || !ideaAny);
            setDis(btnSound, lock || !ideaAny);
            setDis(btnGen, !(canAI && (fullAI || ideaAny)));
            setDis(btnMore, !(canAI && (fullAI || ideaAny)));
            setDis(btnStop, !(running && !busy));
            setDis(btnDice, lock);
            setDis(btnList, has && !lock);
            setDis(btnOwn, has && !lock && !!selAudio.value);
            setDis(btnUpload, has && !lock);
            setDis(btnApprove, !has || lock || !sg.audio_file || sg.status === "approved");

            // ---- текст: инструментал ----
            const instShow = mode === "ai" && effInst;
            soundMode.disabled = lock || dirty.has("vocal_language");
            selLang.disabled = singer.disabled = soundMode.disabled || instShow;
            langHint.textContent = silent ? T("Без музыки и вокала. Укажите длительность клипа.", "No audio. Set the video length.")
                : instShow ? T("Выбран инструментал.", "Instrumental selected.")
                : T("Описание можно писать по-русски. Язык задаёт текст и вокал.", "The song language is independent of the brief.");
            lyrLbl.textContent = instShow
                ? T("ТЕКСТ ПЕСНИ — НЕ НУЖЕН (ИНСТРУМЕНТАЛ)", "LYRICS — NOT NEEDED (INSTRUMENTAL)")
                : T("ТЕКСТ ПЕСНИ (ТЕГИ В [КВАДРАТНЫХ СКОБКАХ])", "LYRICS (TAGS IN [SQUARE BRACKETS])");
            taLyr.disabled = instShow;
            taLyr.style.opacity = instShow ? "0.5" : "1";

            // ---- строка задачи ----
            if (job && (job.state === "running" || job.state === "queued")) {
                const t0 = Number(job.started) || 0;
                const secs = t0 ? Math.max(0, Math.round(Date.now() / 1000 - t0)) : 0;
                jobLine.textContent = "⏳ " + T("Идёт генерация дубля", "Generating take")
                    + (job.number ? " " + (job.number < 10 ? "0" : "") + job.number : "")
                    + " · " + engName(job.engine)
                    + (job.seed != null ? " · seed " + job.seed : "")
                    + (secs ? " · " + fmtDur(secs) : "") + "…";
                jobLine.className = "mv-hint warn";
            } else if (job && job.state === "error") {
                jobLine.textContent = "⚠ " + jobErrorText(job);
                jobLine.className = "mv-hint warn";
            } else if (job && job.state === "done") {
                jobLine.textContent = "✓ " + T("Последний дубль готов", "The last take is ready") + (job.seed != null ? " · seed " + job.seed : "");
                jobLine.className = "mv-hint ok";
            } else {
                jobLine.textContent = "";
                jobLine.className = "mv-hint";
            }

            // ---- дубли, плеер, герой ----
            renderTakes();
            renderPlayer();
            renderHero();
            const t = takes.find((x) => x.id === curId);
            if (t) {
                const parts = [T("выбран", "selected") + " " + t.id, engName(t.engine)];
                if (t.duration) parts.push(fmtDur(t.duration));
                if (t.seed != null) parts.push("seed " + t.seed);
                if (t.title) parts.push("«" + t.title + "»");
                if (t.file) parts.push("📁 output/Neron_Music_Video/" + ctx.slug + "/" + t.file);
                takeInfo.textContent = parts.join(" · ");
            } else {
                takeInfo.textContent = "";
            }

            // ---- утверждение ----
            btnApprove.textContent = sg.status === "approved"
                ? "✅ " + T("Песня утверждена", "Song approved")
                : "✅ " + T("Принять песню", "Approve song");
            if (!has) {
                apprHint.textContent = T("сначала создайте песню — проект создастся сам", "create the song first — the project is created automatically");
                apprHint.className = "mv-hint";
            } else if (sg.status === "approved" && sg.audio_file) {
                apprHint.textContent = "✓ " + T("Песня утверждена. Дальше — нода «🔎 Разбор песни».", "Song approved. Next — the “🔎 Song Analysis” node.");
                apprHint.className = "mv-hint ok";
            } else if (sg.audio_file) {
                let s = T("черновик: прослушайте дубль и нажмите «Принять песню»", "draft: listen to the take and press “Approve song”");
                const why = reasonText(sg.draft_reason);
                if (why) s += " (" + why + ")";
                apprHint.textContent = s;
                apprHint.className = "mv-hint warn";
            } else {
                apprHint.textContent = T("песни ещё нет: придумайте текст и звук и нажмите «Создать песню»",
                    "no song yet: write lyrics and sound and press “Create song”");
                apprHint.className = "mv-hint";
            }
            ctx.scheduleFit();
        };

        // ---------- паспорт → поля ----------
        const fillFields = (pp, force) => {
            const b = (pp && pp.brief) || {};
            const sg = (pp && pp.song) || {};
            const stg = (pp && pp.settings) || {};
            if (!ratio.disabled) {
                const active = ratios.filter(k => stg.formats?.[k]?.enabled);
                multi.textContent = active.join(" + ");
                ratio.value = active.length > 1 ? "multi" : active[0] || "16:9";
            }
            loadingFields = true;
            const put = (name, val) => {
                const e = els[name];
                if (!e) return;
                if (!force && (dirty.has(name) || document.activeElement === e)) return;
                if (e.value !== val) e.value = val;
                if (e.tagName === "TEXTAREA") grow(e);
            };
            put("briefRaw", b.raw || "");
            put("what_song", b.what_song || "");
            put("how_sounds", b.how_sounds || "");
            put("what_clip", b.what_clip || "");
            put("ref_desc", b.ref_desc || "");
            put("motion_mode", b.motion_mode || "auto");
            put("motion", b.motion || "");
            showMotion();
            put("title", sg.title || "");
            put("lyrics", sg.lyrics || "");
            put("caption", sg.caption || "");
            put("seed", sg.seed == null ? "" : String(sg.seed));
            {
                const c = (pp && pp.settings && pp.settings.camera) || {};
                if (cameraPending || (!force && camMode.value === "custom" && document.activeElement === camExtra)) { /* preserve draft */ }
                else {
                    camMode.value = c.mode === "auto" ? "auto" : !c.move || c.move === "static" ? "static" : c.move === "custom" ? "custom" : "flight";
                    camMove.value = camMode.value === "flight" ? c.move : "angle"; camAngle.value = c.angle || "auto";
                    camSize.value = c.size || "auto"; camLens.value = c.lens || "auto"; camSpeed.value = c.speed || "auto";
                    camExtra.value = c.extra || "";
                    showCamera();
                }
            }
            {
                const cs = Number((pp && pp.settings && pp.settings.clip_seconds) || 0);
                if (!force && (document.activeElement === inClip || document.activeElement === clipRange)) { /* не мешаем вводу/перетаскиванию */ }
                else {
                    if (inClip.value !== (cs > 0 ? String(Math.round(cs)) : "")) inClip.value = cs > 0 ? String(Math.round(cs)) : "";
                    const cv = String(Math.max(0, Math.min(600, Math.round(cs))));
                    if (clipRange.value !== cv) { clipRange.value = cv; clipLabel(); }
                }
            }
            if (force || !dirty.has("vocal_language")) {
                selLang.value = ["auto", "ru", "en"].indexOf(stg.vocal_language) >= 0 ? stg.vocal_language : "auto";
                singer.value = stg.vocal_gender || "auto";
                soundMode.value = stg.sound_mode || (sg.engine === "silent" ? "silent" : sg.instrumental ? "instrumental" : "song");
            }
            if (force || !dirty.has("song_engine")) selEngine.value = stg.song_engine === "ace_xl" ? "ace_xl" : "ace_flash";
            loadingFields = false;
            try { clipLabel(); } catch (e) { /* ок */ }
        };

        const applyPack = (d) => {
            if (!d) return;
            if (Array.isArray(d.takes)) takes = d.takes;
            if (typeof d.current === "string") curId = d.current;
            if ("job" in d) job = d.job || null;
            if (d.project) ctx.applyProject(d.project, false);
            else refreshUI();
        };

        // ---------- опрос задачи ----------
        const schedulePoll = (ms) => {
            if (pollTimer) clearTimeout(pollTimer);
            pollTimer = null;
            const slug = ctx.slug;
            if (!slug) return;
            pollTimer = setTimeout(async () => {
                pollTimer = null;
                if (!ctx.alive || ctx.slug !== slug) return;
                let d = null;
                try {
                    d = await mvGet(MV_API + "/song/status?slug=" + encodeURIComponent(slug));
                } catch (e) { d = null; }
                if (!ctx.alive || ctx.slug !== slug) return;
                if (!d || !d.ok) {
                    pollFails += 1;
                    if (pollFails <= 8) schedulePoll(2500);
                    return;
                }
                pollFails = 0;
                const prev = job ? job.state : "";
                const prevId = job ? job.id : "";
                applyPack(d);
                refreshUI();
                if (job && (job.state === "running" || job.state === "queued")) {
                    ctx.setStatus(T("⏳ Песня создаётся… Можно свернуть ноду — задача идёт на сервере.",
                        "⏳ Creating the song… You can leave the panel — the job runs on the server."), "warn");
                    schedulePoll(1400);
                    return;
                }
                if (prev === "running" || prev === "queued" || (prevId && prevId === (job && job.id))) {
                    if (job && job.state === "done") {
                        ctx.setStatus(T("Дубль готов! Прослушайте и нажмите «Принять песню».",
                            "The take is ready! Listen to it and press \"Approve song\"."), "ok");
                    } else if (job && job.state === "error") {
                        ctx.setStatus(jobErrorText(job), "err");
                    }
                    // дубль готов/ошибка — другие панели (и монитор) увидят новый паспорт
                    try { ctx.notifyProjectChanged(ctx.project || null, true); } catch (e) { /* ок */ }
                }
            }, ms);
        };

        const loadInfo = async () => {
            if (info || infoLoading) return;
            infoLoading = true;
            try {
                const d = await mvGet(MV_API + "/song/info");
                if (ctx.alive) { info = d; refreshUI(); }
            } catch (e) { /* сервер недоступен — подсказки просто не покажем */ }
            finally { infoLoading = false; }
        };

        const loadState = async (slug) => {
            try {
                const d = await mvGet(MV_API + "/song/state?slug=" + encodeURIComponent(slug));
                if (!ctx.alive || ctx.slug !== slug) return;
                applyPack(d);
                refreshUI();
                if (job && (job.state === "running" || job.state === "queued")) {
                    pollFails = 0;
                    schedulePoll(1000);
                }
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
            }
        };

        // ---------- сохранение: бриф ----------
        const scheduleBriefSave = (ms) => {
            cancelSave("brief");
            saveTimers.brief = setTimeout(async () => {
                saveTimers.brief = null;
                if (!ctx.project) return;
                const fields = BRIEF_KEYS.filter((k) => dirty.has(k));
                if (!fields.length) return;
                const d = await pushBrief(fields, { silent: true });
                if (d === undefined || (d && dirtyFields(BRIEF_KEYS))) scheduleBriefSave(500);
            }, ms == null ? 900 : ms);
        };

        // ---------- сохранение: дубль ----------
        const scheduleDraftSave = (ms) => {
            cancelSave("draft");
            saveTimers.draft = setTimeout(async () => {
                saveTimers.draft = null;
                if (!ctx.project) return;
                const fields = DRAFT_KEYS.filter((k) => dirty.has(k));
                if (!fields.length) return;
                const d = await pushDraftFields(fields);
                if (d === undefined || (d && dirtyFields(DRAFT_KEYS))) scheduleDraftSave(500);
            }, ms == null ? 900 : ms);
        };

        const scheduleSeedSave = (ms) => {
            cancelSave("seed");
            saveTimers.seed = setTimeout(() => {
                saveTimers.seed = null;
                pushSeed();
            }, ms == null ? 700 : ms);
        };

        // ---------- действия ----------
        const act = async (fn) => {
            if (busy) return;
            busy = true;
            refreshUI();
            try { await fn(); }
            catch (e) { if (ctx.alive) ctx.setStatus(mvError(e), "err"); }
            finally { if (ctx.alive) { busy = false; refreshUI(); } }
        };

        let languageSave = null;
        const flushBefore = async () => {
            if (languageSave && !(await languageSave)) return false;
            cancelSave("brief");
            cancelSave("draft");
            cancelSave("seed");
            for (let i = 0; i < 25 && (savingBrief || savingSong); i++) {
                await new Promise((r) => setTimeout(r, 60));
            }
            for (let round = 0; round < 3; round++) {
                const bf = BRIEF_KEYS.filter((k) => dirty.has(k));
                if (bf.length) {
                    const d = await pushBrief(bf, { silent: true });
                    if (!d) return false;
                }
                const df = DRAFT_KEYS.filter((k) => dirty.has(k));
                if (df.length) {
                    const d = await pushDraftFields(df);
                    if (!d) return false;
                }
                if (dirty.has("seed") && /^\d+$/.test(String(inSeed.value || "").trim())) {
                    await pushSeed();
                }
                if (!dirtyFields(BRIEF_KEYS) && !dirtyFields(DRAFT_KEYS)) return true;
            }
            return !dirtyFields(BRIEF_KEYS) && !dirtyFields(DRAFT_KEYS);
        };

        // ---- панель → проект: снимок всех полей и сохранение после автосоздания проекта ----
        const snapshotPanel = () => {
            const rawBrief = String(taBrief.value || "").trim() ? taBrief.value : String(ctx.state.briefDraft || "");
            return {
                brief: {
                    briefRaw: rawBrief || "",
                    what_song: taWhat.value || "",
                    how_sounds: taHow.value || "",
                    what_clip: taClip.value || "",
                    ref_desc: taRef.value || "",
                    motion_mode: motionMode.value,
                    motion: taMotion.value,
                },
                draft: { title: inTitle.value || "", lyrics: taLyr.value || "", caption: taCap.value || "" },
                instrumental: soundMode.value !== "song",
                sound_mode: soundMode.value, vocal_gender: singer.value,
                seed: String(inSeed.value || "").trim(),
                vocal_language: ["auto", "ru", "en"].indexOf(selLang.value) >= 0 ? selLang.value : "auto",
                song_engine: selEngine.value === "ace_xl" ? "ace_xl" : "ace_flash",
                clip_seconds: readSeconds(),
                camera: camValues(),
            };
        };
        const applySnapshotToFields = (snap) => {
            loadingFields = true;
            taBrief.value = snap.brief.briefRaw || "";
            taWhat.value = snap.brief.what_song || "";
            taHow.value = snap.brief.how_sounds || "";
            taClip.value = snap.brief.what_clip || "";
            taRef.value = snap.brief.ref_desc || "";
            motionMode.value = snap.brief.motion_mode || "auto";
            taMotion.value = snap.brief.motion || "";
            showMotion();
            inTitle.value = snap.draft.title || "";
            taLyr.value = snap.draft.lyrics || "";
            taCap.value = snap.draft.caption || "";
            singer.value = snap.vocal_gender || "auto";
            soundMode.value = snap.sound_mode || "song";
            selLang.value = snap.vocal_language || "auto";
            loadingFields = false;
            growAll();
        };
        const saveSnapshotToProject = async (slug, snap) => {
            cancelSave("brief"); cancelSave("draft"); cancelSave("seed"); cancelSave("inst");
            const d1 = await mvPost(MV_API + "/project/brief", {
                slug,
                raw: snap.brief.briefRaw || "",
                what_song: snap.brief.what_song || "",
                how_sounds: snap.brief.how_sounds || "",
                what_clip: snap.brief.what_clip || "",
                ref_desc: snap.brief.ref_desc || "",
                motion_mode: snap.brief.motion_mode || "auto",
                motion: snap.brief.motion || "",
            });
            if (!ctx.alive || ctx.slug !== slug) return false;
            if (d1.project) ctx.applyProject(d1.project, false);
            for (const k of BRIEF_KEYS) dirty.delete(k);
            const draftBody = {
                slug,
                title: snap.draft.title || "",
                lyrics: snap.draft.lyrics || "",
                caption: snap.draft.caption || "",
                instrumental: !!snap.instrumental,
            };
            if (/^\d+$/.test(snap.seed)) draftBody.seed = Math.min(SEED_MAX, parseInt(snap.seed, 10));
            const d2 = await mvPost(MV_API + "/song/draft", draftBody);
            if (!ctx.alive || ctx.slug !== slug) return false;
            for (const k of DRAFT_KEYS) dirty.delete(k);
            dirty.delete("seed"); dirty.delete("instrumental");
            applyPack(d2);
            const sbody = { vocal_language: snap.vocal_language, vocal_gender: snap.vocal_gender, sound_mode: snap.sound_mode,
                song_engine: snap.song_engine, clip_seconds: Math.max(0, Math.min(600, Number(snap.clip_seconds) || 0)), camera: snap.camera || {} };
            const d3 = await mvPost(MV_API + "/song/settings", Object.assign({ slug }, sbody));
            if (!ctx.alive || ctx.slug !== slug) return false;
            dirty.delete("vocal_language"); dirty.delete("song_engine");
            applyPack(d3);
            if (ctx.state.briefDraft) { ctx.state.briefDraft = ""; ctx.save(); }
            refreshUI();
            return true;
        };
        // Если проект ещё не выбран, а поля панели заполнены — создаём проект и сохраняем в него ВСЁ, что в панели
        // (после создания onProject/loadState могут перерисовать поля пустым паспортом).
        const ensureProjectForDraft = async (opts) => {
            opts = opts || {};
            if (ctx.project) return true;
            const snap = snapshotPanel();
            if (opts.requireIdea) {
                const hasIdea = !!(String(snap.brief.briefRaw).trim() || String(snap.brief.what_song).trim()
                    || String(snap.draft.lyrics).trim() || String(snap.draft.caption).trim());
                if (!hasIdea) {
                    ctx.setStatus(T("Опишите песню в поле брифа (или заполните текст и звук) — проект создастся сам.",
                        "Describe the song in the brief field (or fill in lyrics and sound) — the project will be created automatically."), "err");
                    return false;
                }
            }
            await ctx.requireProject(true);
            if (!ctx.project) return false;
            return await saveSnapshotToProject(ctx.slug, snap);
        };

        const doSplit = () => act(async () => {
            if (!(await ensureProjectForDraft())) return;
            const slug = ctx.slug;
            cancelSave("brief");
            const bfDirty = BRIEF_KEYS.filter((k) => dirty.has(k));
            if (bfDirty.length) {
                const d0 = await pushBrief(bfDirty, { silent: true });
                if (!d0) return;
            }
            ctx.setStatus(T("Разбираю бриф… (локальный LLM, до минуты)", "Splitting the brief… (local LLM, up to a minute)"), "warn");
            const d = await mvPost(MV_API + "/song/split", { slug, force: true });
            if (!ctx.alive || ctx.slug !== slug) return;
            applyPack(d);
            refreshUI();
            ctx.setStatus(d.source === "llm"
                ? T("Бриф разобран: проверьте и поправьте части, если нужно.", "Brief split: check and edit the parts if needed.")
                : T("LLM недоступен — бриф разложен по шаблону; поправьте поля вручную.", "LLM unavailable — brief split by template; edit the fields by hand."),
                d.source === "llm" ? "ok" : "warn");
        });

        const prepareTimedAction = async (requireIdea = false) => {
            if (languageSave && !(await languageSave)) return 0;
            const seconds = readSeconds();
            if (!seconds) { warnDuration(); return 0; }
            if (!(await ensureProjectForDraft({requireIdea}))) return 0;
            if (Number(ctx.project.settings?.clip_seconds) !== seconds) {
                const d = await pushSettings({clip_seconds: seconds});
                if (!d || Number(ctx.project.settings?.clip_seconds) !== seconds) {
                    ctx.setStatus(T("Длительность не сохранена. Повторите выбор.", "Length was not saved. Select it again."), "err");
                    return 0;
                }
            }
            if (soundMode.value !== "silent" && !!ctx.project.song?.instrumental !== (soundMode.value === "instrumental")) {
                const slug = ctx.slug;
                const d = await mvPost(MV_API + "/song/draft", {slug, instrumental:soundMode.value === "instrumental"});
                if (!ctx.alive || ctx.slug !== slug) return 0;
                applyPack(d);
            }
            return seconds;
        };
        const doText = () => act(async () => {
            if (!(await prepareTimedAction())) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            const snapTitle = inTitle.value;
            const snapLyr = taLyr.value;
            ctx.setStatus(T("Поэт пишет текст… (локальный LLM, это может занять до минуты)",
                "The lyricist is writing… (local LLM, can take up to a minute)"), "warn");
            const d = await mvPost(MV_API + "/song/text", { slug });
            if (!ctx.alive || ctx.slug !== slug) return;
            if (inTitle.value === snapTitle) dirty.delete("title");
            if (taLyr.value === snapLyr) dirty.delete("lyrics");
            applyPack(d);
            refreshUI();
            ctx.setStatus(d.source === "llm"
                ? T("Текст готов — можно поправить вручную.", "Lyrics are ready — edit them by hand if you like.")
                : T("LLM недоступен — текст по шаблону; поправьте вручную.", "LLM unavailable — template lyrics; edit them by hand."),
                d.source === "llm" ? "ok" : "warn");
        });

        const doSound = () => act(async () => {
            if (!(await prepareTimedAction())) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            const snapCap = taCap.value;
            ctx.setStatus(T("Продюсер придумывает звук… (локальный LLM, это может занять до минуты)",
                "The producer is writing the sound… (local LLM, can take up to a minute)"), "warn");
            const d = await mvPost(MV_API + "/song/sound", { slug });
            if (!ctx.alive || ctx.slug !== slug) return;
            if (taCap.value === snapCap) dirty.delete("caption");
            applyPack(d);
            refreshUI();
            ctx.setStatus(d.source === "llm"
                ? T("Описание звука готово — можно поправить вручную.", "The sound description is ready — edit it by hand if you like.")
                : T("LLM недоступен — звук по шаблону; поправьте вручную.", "LLM unavailable — template sound; edit it by hand."),
                d.source === "llm" ? "ok" : "warn");
        });

        const runGenerate = (another, opts) => act(async () => {
            opts = opts || {};
            const silent = soundMode.value === "silent";
            const seconds = await prepareTimedAction(!ctx.project && !silent);
            if (!seconds) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            if (silent) {
                const d = await mvPost(MV_API + "/song/generate", {slug,engine:"silent",clip_seconds:seconds});
                if (!ctx.alive || ctx.slug !== slug) return;
                applyPack(d);
                refreshUI();
                ctx.setStatus(T("Клип без звука: длительность задана. Переходите к раскадровке.", "Silent timeline ready. Continue to Storyboard."), "ok");
                return;
            }
            const sg0 = (ctx.project || {}).song || {};
            const inst = soundMode.value === "instrumental";
            const plan = sg0.arrangement;
            const changedLength = plan && plan.lyrics === sg0.lyrics &&
                Number(plan.duration) !== seconds;
            const changedLanguage = plan?.lyrics && plan.lyrics === sg0.lyrics &&
                selLang.value !== "auto" && sg0.language && sg0.language !== selLang.value;
            const lacksText = !inst && (changedLength || changedLanguage || !String(sg0.lyrics || "").trim());
            const lacksSound = !String(sg0.caption || "").trim();
            if (opts.autoFill && (lacksText || lacksSound)) {
                if (lacksText) {
                    ctx.setStatus(T("Придумываю текст песни… (локальный LLM, до минуты)", "Writing the lyrics… (local LLM, up to a minute)"), "warn");
                    const dt = await mvPost(MV_API + "/song/text", { slug });
                    if (!ctx.alive || ctx.slug !== slug) return;
                    dirty.delete("lyrics"); dirty.delete("title");
                    applyPack(dt);
                    refreshUI();
                }
                if (!String(((ctx.project || {}).song || {}).caption || "").trim()) {
                    ctx.setStatus(T("Придумываю звук песни… (локальный LLM, до минуты)", "Writing the sound… (local LLM, up to a minute)"), "warn");
                    const ds = await mvPost(MV_API + "/song/sound", { slug });
                    if (!ctx.alive || ctx.slug !== slug) return;
                    dirty.delete("caption");
                    applyPack(ds);
                    refreshUI();
                }
            }
            const sg1 = (ctx.project || {}).song || {};
            if (!inst && !String(sg1.lyrics || "").trim()) {
                ctx.setStatus(T("Нет текста песни: нажмите «✍ Придумать текст» или впишите текст вручную.",
                    "No lyrics: press “Write lyrics” or type them in by hand."), "err");
                return;
            }
            if (!String(sg1.caption || "").trim()) {
                ctx.setStatus(T("Нет описания звука: нажмите «🎛 Придумать звук» или впишите его вручную.",
                    "No sound description: press “Write sound” or type it in by hand."), "err");
                return;
            }
            let seed = null;
            if (another) {
                seed = rndSeed();
            } else {
                const rawSeed = String(inSeed.value || "").trim();
                seed = /^\d+$/.test(rawSeed) ? Math.min(SEED_MAX, parseInt(rawSeed, 10)) : rndSeed();
            }
            inSeed.value = String(seed);
            dirty.delete("seed");
            ctx.setStatus(T("Запускаю генерацию…", "Starting the generation…"));
            if (ctx.slug !== slug || Number(ctx.project?.settings?.clip_seconds) !== seconds) {
                ctx.setStatus(T("Длительность или проект изменились. Проверьте выбор и запустите снова.", "Length or project changed. Check and retry."), "err");
                return;
            }
            const d = await mvPost(MV_API + "/song/generate", { slug, seed, engine: selEngine.value || "ace_flash", clip_seconds: seconds });
            if (!ctx.alive || ctx.slug !== slug) return;
            applyPack(d);
            refreshUI();
            if (job && (job.state === "running" || job.state === "queued")) {
                pollFails = 0;
                ctx.setStatus(T("⏳ Песня создаётся… Это может занять 1–3 минуты. Можно свернуть ноду — задача идёт на сервере.",
                    "⏳ Creating the song… This can take 1–3 minutes. You can leave the panel — the job runs on the server."), "warn");
                schedulePoll(1000);
            } else if (job && job.state === "done") {
                ctx.setStatus(T("Дубль готов! Прослушайте и нажмите «Принять песню».",
                    "The take is ready! Listen to it and press \"Approve song\"."), "ok");
            } else if (job && job.state === "error") {
                ctx.setStatus(jobErrorText(job), "err");
            }
        });

        const doCancel = () => act(async () => {
            if (!ctx.project) return;
            const slug = ctx.slug;
            const d = await mvPost(MV_API + "/song/cancel", { slug });
            if (!ctx.alive || ctx.slug !== slug) return;
            applyPack(d);
            refreshUI();
            ctx.setStatus(T("Останавливаю…", "Stopping…"), "warn");
            schedulePoll(800);
        });

        const doSelect = (id) => act(async () => {
            if (!ctx.project || !id || id === curId) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            const d = await mvPost(MV_API + "/song/take/select", { slug, take_id: id });
            if (!ctx.alive || ctx.slug !== slug) return;
            for (const k of DRAFT_KEYS) dirty.delete(k);
            dirty.delete("seed");
            lastAudioKey = "";
            applyPack(d);
            refreshUI();
            ctx.setStatus(T("Выбран дубль " + id + ".", "Take " + id + " selected."), "ok");
        });

        const doDeleteTake = (id) => act(async () => {
            if (!ctx.project || !id) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            const d = await mvPost(MV_API + "/song/take/delete", { slug, take_id: id });
            if (!ctx.alive || ctx.slug !== slug) return;
            lastAudioKey = "";
            applyPack(d);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("Дубль " + id + " удалён.", "Take " + id + " deleted."), "ok");
        });

        const doApprove = () => act(async () => {
            if (!ctx.project) return;
            const slug = ctx.slug;
            if (!(await flushBefore())) return;
            await syncVisualInput(ctx);
            const d = await mvPost(MV_API + "/song/approve", { slug });
            if (!ctx.alive || ctx.slug !== slug) return;
            applyPack(d);
            refreshUI();
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            // Сразу будим следующую ноду — «Разбор песни»: запускаем анализ, прогресс появится в её панели.
            let tail = "";
            let tailKind = "ok";
            try {
                const ap = await mvPost(MV_API + "/analyze/run", { slug });
                if (!ctx.alive || ctx.slug !== slug) return;
                try { ctx.notifyProjectChanged(ap.project || d.project || null, true); } catch (e) { /* ок */ }
                const aj = ap.job || null;
                if (ap.unchanged) {
                    tail = T("Разбор уже готов и свежий.", "Analysis is already up to date.");
                } else if (aj && (aj.state === "running" || aj.state === "queued")) {
                    tail = T("Запущен разбор песни — прогресс в ноде «🔎 Разбор песни».",
                        "Song analysis started — see the “🔎 Song Analysis” node for progress.");
                    tailKind = "warn";
                } else if (((ap.project || {}).analysis || {}).status === "done") {
                    tail = T("Разбор песни готов.", "Song analysis is ready.");
                } else {
                    tail = T("Разбор песни запущен.", "Song analysis started.");
                }
            } catch (e) {
                tail = T("Разбор не запустился: ", "Analysis did not start: ") + mvError(e);
                tailKind = "err";
            }
            ctx.setStatus(T("Песня утверждена. ", "Song approved. ") + tail, tailKind);
        });

        // ---------- запросы сохранения ----------
        const pushBrief = async (fields, opts) => {
            opts = opts || {};
            if (!ctx.project) {
                if (!opts.silent) {
                    ctx.setStatus(T("Сначала создайте или откройте проект — бриф сохранится в него.",
                        "Create or open a project first — the brief will be saved into it."), "err");
                }
                return null;
            }
            if (savingBrief) return undefined;
            const slug = ctx.slug;
            const sent = {};
            const body = { slug };
            for (const k of fields) {
                sent[k] = els[k].value;
                // DOM-ключ поля брифа — briefRaw, а сервер /project/brief ждёт raw
                body[k === "briefRaw" ? "raw" : k] = sent[k];
            }
            savingBrief = true;
            try {
                const d = await mvPost(MV_API + "/project/brief", body);
                if (!ctx.alive || ctx.slug !== slug) return null;
                for (const k of fields) if (els[k].value === sent[k]) dirty.delete(k);
                if (d.project) ctx.applyProject(d.project, false);
                if (!opts.silent) ctx.setStatus(T("Бриф сохранён.", "Brief saved."), "ok");
                return d;
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
                return null;
            } finally { savingBrief = false; }
        };

        const pushDraftFields = async (fields) => {
            if (!ctx.project) return null;
            if (savingSong) return undefined;
            const slug = ctx.slug;
            const sent = {};
            const body = { slug };
            for (const k of fields) { sent[k] = els[k].value; body[k] = sent[k]; }
            savingSong = true;
            try {
                const d = await mvPost(MV_API + "/song/draft", body);
                if (!ctx.alive || ctx.slug !== slug) return null;
                for (const k of fields) if (els[k].value === sent[k]) dirty.delete(k);
                applyPack(d);
                return d;
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
                return null;
            } finally { savingSong = false; }
        };

        const pushSeed = async () => {
            if (!ctx.project) return;
            const rawSeed = String(inSeed.value || "").trim();
            if (!/^\d+$/.test(rawSeed)) { dirty.delete("seed"); return; }
            const val = Math.min(SEED_MAX, parseInt(rawSeed, 10));
            if (savingSong) { scheduleSeedSave(400); return; }
            const slug = ctx.slug;
            savingSong = true;
            try {
                const d = await mvPost(MV_API + "/song/draft", { slug, seed: val });
                if (!ctx.alive || ctx.slug !== slug) return;
                if (String(inSeed.value).trim() === rawSeed) dirty.delete("seed");
                applyPack(d);
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
            } finally { savingSong = false; }
        };

        const pushSettings = async (body) => {
            if (!ctx.project) return null;
            const slug = ctx.slug;
            try {
                const d = await mvPost(MV_API + "/song/settings", Object.assign({ slug }, body));
                if (!ctx.alive || ctx.slug !== slug) return null;
                applyPack(d);
                return d;
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
                return null;
            }
        };

        function camValues() {
            const mode = camMode.value, flight = mode === "flight";
            return {mode: mode === "auto" ? "auto" : "manual",
                move: flight ? camMove.value : mode === "custom" ? "custom" : "static",
                angle: flight ? camAngle.value : "auto", size: flight ? camSize.value : "auto",
                lens: flight ? camLens.value : "auto", speed: flight && camMove.value !== "angle" ? camSpeed.value : "auto",
                extra: mode === "custom" ? camExtra.value.trim().slice(0,300) : ""};
        }
        function applyCamera() {
            showCamera();
            const camera = camValues();
            if (camera.move === "custom" && !camera.extra) { camExtra.focus(); return; }
            const slug = ctx.slug;
            const save = Promise.resolve(cameraPending).then(async () => {
                if (!ctx.alive || (slug && ctx.slug !== slug)) return false;
                if (!ctx.project && !(await ensureProjectForDraft())) return false;
                const d = await pushSettings({ camera });
                if (d) ctx.setStatus(T("Камера сохранена. Обновите раскадровку.", "Camera saved. Rebuild the storyboard."), "ok");
                return !!d;
            }).catch(e => { ctx.setStatus(mvError(e), "err"); return false; });
            cameraPending = save;
            save.then(() => { if (cameraPending === save) cameraPending = null; });
        }
        camExtra.maxLength = 300;
        for (const e of [camMode, camMove, camAngle, camSize, camLens, camSpeed, camExtra])
            e.addEventListener("change", applyCamera);
        camExtra.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); camExtra.blur(); } });

        const applyClip = (forced) => act(async () => {
            let v = forced !== undefined ? forced : readSeconds();
            v = Math.max(0, Math.min(600, v));
            inClip.value = v ? String(v) : "";
            clipRange.value = String(v);
            clipLabel();
            if (!v && !ctx.project) return;
            if (!(await ensureProjectForDraft())) return;
            const d = await pushSettings({ clip_seconds: v });
            if (!d) return;
            refreshUI();
            ctx.setStatus(v ? T("Длина клипа: " + v + " с (тайминги и раскадровка будут по этой длине; раскадровку при необходимости пересоздайте).",
                "Clip length: " + v + " s (timings and storyboard follow this length; re-plan the storyboard if needed).")
                : mode === "own" ? T("Длина клипа: вся песня.", "Clip length: whole song.") : durationWarning, !v && mode === "ai" ? "warn" : "ok");
        });
        inClip.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); inClip.blur(); } });
        inClip.addEventListener("input", () => {
            clipRange.value = String(readSeconds());
            clipLabel(false);
        });
        inClip.addEventListener("change", () => applyClip());
        clipRange.addEventListener("input", clipLabel);
        clipRange.addEventListener("change", () => applyClip(parseInt(String(clipRange.value || "0"), 10) || 0));

        // ---------- своя песня ----------
        const fillAudioList = () => {
            const prev = selAudio.value;
            selAudio.innerHTML = "";
            const list = audioList || [];
            const first = el("option", "", list.length
                ? T(`— выберите файл в output (${list.length}) —`, `— pick a file in output (${list.length}) —`)
                : T("— звуковых файлов в output нет —", "— no audio files in output —"));
            first.value = "";
            selAudio.appendChild(first);
            for (const f of list) {
                const o = el("option", "", (f.name || f.rel) + " · " + (f.size_mb != null ? f.size_mb + " " + T("МБ", "MB") : ""));
                o.value = f.rel;
                o.title = f.rel;
                selAudio.appendChild(o);
            }
            if (prev && list.some((f) => f.rel === prev)) selAudio.value = prev;
        };

        const loadAudioList = async () => {
            if (!ctx.project) return;
            selAudio.innerHTML = "";
            const o = el("option", "", T("загрузка списка…", "loading the list…"));
            o.value = "";
            selAudio.appendChild(o);
            refreshUI();
            try {
                const d = await mvGet(MV_API + "/song/audio-list");
                if (!ctx.alive) return;
                audioList = Array.isArray(d.files) ? d.files : [];
                fillAudioList();
            } catch (e) {
                if (!ctx.alive) return;
                audioList = [];
                fillAudioList();
                ctx.setStatus(mvError(e), "err");
            }
            refreshUI();
        };

        // ---------- ввод: бриф ----------
        const onBriefInput = (name) => () => {
            if (loadingFields) return;
            dirty.add(name);
            if (name === "briefRaw") { ctx.state.briefDraft = taBrief.value; ctx.save(); }
            if (name !== "motion_mode") grow(els[name]);
            if (ctx.project) scheduleBriefSave(900);
            refreshUI();
        };
        taBrief.addEventListener("input", onBriefInput("briefRaw"));
        taWhat.addEventListener("input", onBriefInput("what_song"));
        taHow.addEventListener("input", onBriefInput("how_sounds"));
        taClip.addEventListener("input", onBriefInput("what_clip"));
        taRef.addEventListener("input", onBriefInput("ref_desc"));
        taMotion.addEventListener("input", onBriefInput("motion"));
        motionMode.addEventListener("change", () => { showMotion(); onBriefInput("motion_mode")(); });
        for (const [name, e] of [["briefRaw", taBrief], ["what_song", taWhat], ["how_sounds", taHow], ["what_clip", taClip], ["ref_desc", taRef]]) {
            e.addEventListener("blur", () => { if (dirty.has(name) && ctx.project) scheduleBriefSave(120); });
        }
        btnSaveBrief.addEventListener("click", () => act(async () => {
            if (!(await ensureProjectForDraft())) return;
            cancelSave("brief");
            const fl = BRIEF_KEYS.filter((k) => dirty.has(k));
            if (!fl.length) { ctx.setStatus(T("Бриф сохранён.", "Brief saved."), "ok"); return; }
            await pushBrief(fl, {});
            if (ctx.alive) refreshUI();
        }));

        // ---------- ввод: текст и звук ----------
        for (const [name, e] of [["title", inTitle], ["lyrics", taLyr], ["caption", taCap]]) {
            e.addEventListener("input", () => {
                if (loadingFields) return;
                dirty.add(name);
                if (e.tagName === "TEXTAREA") grow(e);
                if (ctx.project) scheduleDraftSave(900);
                refreshUI();
            });
            e.addEventListener("blur", () => { if (dirty.has(name) && ctx.project) scheduleDraftSave(120); });
        }
        inTitle.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); inTitle.blur(); }
        });
        inSeed.addEventListener("input", () => {
            if (loadingFields) return;
            const clean = String(inSeed.value || "").replace(/[^\d]/g, "").slice(0, 10);
            if (inSeed.value !== clean) inSeed.value = clean;
            dirty.add("seed");
            if (ctx.project) scheduleSeedSave(700);
        });
        inSeed.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") { e.preventDefault(); inSeed.blur(); }
        });
        inSeed.addEventListener("blur", () => {
            if (dirty.has("seed") && ctx.project) { cancelSave("seed"); pushSeed(); }
        });
        btnDice.addEventListener("click", () => {
            inSeed.value = String(rndSeed());
            dirty.add("seed");
            if (ctx.project) scheduleSeedSave(150);
            refreshUI();
        });

        btnSplit.addEventListener("click", doSplit);
        btnText.addEventListener("click", doText);
        btnSound.addEventListener("click", doSound);
        btnGen.addEventListener("click", () => runGenerate(false, { autoFill: true }));
        btnMore.addEventListener("click", () => runGenerate(true, { autoFill: true }));
        btnStop.addEventListener("click", doCancel);
        btnApprove.addEventListener("click", doApprove);

        // ---------- режим ----------
        const setMode = (m) => {
            mode = m === "own" ? "own" : "ai";
            clipLabel();
            ctx.state.songMode = mode;
            ctx.save();
            if (mode === "own" && !audioList) loadAudioList();
            refreshUI();
        };
        btnModeAI.addEventListener("click", () => {
            // переключились из «Своя песня» — показываем раздел ИИ; если уже в ИИ — сразу генерируем песню
            if (mode !== "ai") { setMode("ai"); return; }
            runGenerate(false, { autoFill: true });
        });
        btnModeOwn.addEventListener("click", () => setMode("own"));

        for (const input of [selLang, singer, soundMode]) input.addEventListener("change", async () => {
            if (!ctx.project) { refreshUI(); return; }
            dirty.add("vocal_language");
            refreshUI();
            languageSave = pushSettings({ vocal_language: selLang.value, vocal_gender:singer.value, sound_mode:soundMode.value });
            const d = await languageSave;
            languageSave = null;
            dirty.delete("vocal_language");
            if (!d && ctx.project) fillFields(ctx.project, false);
            refreshUI();
        });
        selEngine.addEventListener("change", async () => {
            if (!ctx.project) { selEngine.value = "ace_flash"; return; }
            const val = selEngine.value === "ace_xl" ? "ace_xl" : "ace_flash";
            dirty.add("song_engine");
            refreshUI();
            const d = await pushSettings({ song_engine: val });
            dirty.delete("song_engine");
            if (!d && ctx.project) selEngine.value = (ctx.project.settings || {}).song_engine === "ace_xl" ? "ace_xl" : "ace_flash";
            refreshUI();
        });

        // ---------- своя песня: кнопки ----------
        selAudio.addEventListener("change", () => refreshUI());
        btnList.addEventListener("click", () => act(loadAudioList));
        btnOwn.addEventListener("click", () => act(async () => {
            const rel = selAudio.value;
            if (!rel) { ctx.setStatus(T("Выберите файл в списке.", "Pick a file in the list."), "warn"); return; }
            const slug = ctx.slug;
            if (!slug) return;
            ctx.setStatus(T("Копирую файл в проект…", "Copying the file into the project…"), "warn");
            const d = await mvPost(MV_API + "/song/own", { slug, rel });
            if (!ctx.alive || ctx.slug !== slug) return;
            lastAudioKey = "";
            applyPack(d);
            refreshUI();
            ctx.setStatus(T("Файл добавлен как дубль. Прослушайте и нажмите «Принять песню».",
                "The file was added as a take. Listen to it and press \"Approve song\"."), "ok");
        }));
        btnUpload.addEventListener("click", () => fileIn.click());
        fileIn.addEventListener("change", () => {
            const f = fileIn.files && fileIn.files[0];
            fileIn.value = "";
            if (!f || !ctx.project) return;
            if (f.size > MAX_UPLOAD) {
                ctx.setStatus(T("Файл слишком большой (предел 400 МБ).", "The file is too large (400 MB limit)."), "err");
                return;
            }
            act(async () => {
                const slug = ctx.slug;
                ctx.setStatus(T("Загружаю файл…", "Uploading the file…") + " " + (f.name || ""), "warn");
                const d = await mvFetch(MV_API + "/song/upload?slug=" + encodeURIComponent(slug) + "&name=" + encodeURIComponent(f.name || "song"), {
                    method: "POST",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: f,
                });
                if (!ctx.alive || ctx.slug !== slug) return;
                lastAudioKey = "";
                applyPack(d);
                refreshUI();
                ctx.setStatus(T("Файл загружен и добавлен как дубль. Прослушайте и нажмите «Принять песню».",
                    "The file was uploaded and added as a take. Listen to it and press \"Approve song\"."), "ok");
            });
        });

        // ---------- жизненный цикл ----------
        const onProject = (pp) => {
            if (!pp) {
                lastSlug = null;
                clipRange.value = "0";
                clipLabel();
                takes = [];
                curId = "";
                job = null;
                dirty.clear();
                for (const k of Object.keys(saveTimers)) cancelSave(k);
                if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
                if (!ctx.state.briefDraft && !hadProject) {
                    loadingFields = true;
                    taBrief.value = "";
                    loadingFields = false;
                    grow(taBrief);
                }
                refreshUI();
                return;
            }
            if (pp.slug !== lastSlug) {
                const prev = lastSlug;
                const wasProject = hadProject;
                lastSlug = pp.slug;
                hadProject = true;
                dirty.clear();
                for (const k of Object.keys(saveTimers)) cancelSave(k);
                if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
                pollFails = 0;
                takes = [];
                curId = "";
                job = null;
                lastAudioKey = "";
                for (const [key] of FRAME_SLOTS) { frameCells[key].lastKey = ""; }
                audioList = null;
                fillFields(pp, true);
                const b = pp.brief || {};
                const raw = String(b.raw || "");
                const draft = ctx.state.briefDraft || "";
                const pending = (keepDraftOnce && draft && draft !== raw) || (!raw && draft && !prev);
                keepDraftOnce = false;
                if (pending) {
                    taBrief.value = draft;
                    dirty.add("briefRaw");
                    grow(taBrief);
                    ctx.state.briefDraft = "";
                    ctx.save();
                    scheduleBriefSave(80);
                } else if (ctx.state.briefDraft && (raw || prev || wasProject)) {
                    ctx.state.briefDraft = "";
                    ctx.save();
                }
                refreshUI();
                loadInfo();
                loadState(pp.slug);
                return;
            }
            fillFields(pp, false);
            refreshUI();
        };

        const onReload = () => {
            keepDraftOnce = true;
            lastSlug = null;
            hadProject = false;
            mode = ctx.state.songMode === "own" ? "own" : "ai";
            info = null;
            infoLoading = false;
            audioList = null;
            if (ctx.state.briefDraft && !dirty.has("briefRaw")) {
                loadingFields = true;
                taBrief.value = ctx.state.briefDraft;
                loadingFields = false;
            }
            requestAnimationFrame(growAll);
            loadInfo();
            refreshUI();
        };

        if (typeof ResizeObserver !== "undefined") {
            ro = new ResizeObserver(() => {
                const w = ctx.root.clientWidth;
                if (!w || w === lastW) return;
                lastW = w;
                growAll();
            });
            try { ro.observe(ctx.root); } catch (e) { ro = null; }
        }

        refreshUI();
        requestAnimationFrame(growAll);
        loadInfo();

        ctx.node.neronSaveBrief = async (slug) => {
            if (camMode.value === "custom" && !camExtra.value.trim()) throw new Error(T("Введите команду камеры.", "Enter camera instructions."));
            if (cameraPending && !(await cameraPending)) throw new Error(T("Камера не сохранена.", "Camera was not saved."));
            if (ctx.slug !== slug) throw new Error(T("В «Песне» выбран другой проект.", "Song is using another project."));
            if ((savingBrief || dirtyFields(BRIEF_KEYS)) && !(await flushBefore()))
                throw new Error(T("Не удалось сохранить бриф.", "Could not save brief."));
        };
        return {
            onProject,
            async prepareNew(p) {
                const key = ratio.value;
                const snap = snapshotPanel();
                const fields = snap.brief;
                const {briefRaw, ...rest} = fields;
                if (Object.entries(fields).some(([k,v]) => k === "motion_mode" ? v !== "auto" : !!v)) {
                    p = (await mvPost(MV_API + "/project/brief", {slug:p.slug, raw:briefRaw, ...rest})).project;
                }
                if (key !== "16:9" && ratios.includes(key)) p = await saveRatio(p.slug, key);
                p = (await mvPost(MV_API + "/song/settings", {slug:p.slug, vocal_language:snap.vocal_language,
                    vocal_gender:snap.vocal_gender, sound_mode:snap.sound_mode, clip_seconds:snap.clip_seconds})).project;
                return p;
            },
            onReload,
            onExpert() { refreshUI(); },
            dispose() {
                delete ctx.node.neronSaveBrief;
                if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
                for (const k of Object.keys(saveTimers)) cancelSave(k);
                if (ro) { try { ro.disconnect(); } catch (e) { /* ок */ } ro = null; }
                try { if (audioEl.getAttribute("src")) { audioEl.pause(); audioEl.removeAttribute("src"); } } catch (e) { /* ок */ }
            },
        };
    },

    onReset(ctx) {
        ctx.state.briefDraft = "";
        ctx.save();
        ctx.setStatus(T("Черновик очищен. Нажмите «Открыть» или перезагрузите проект, чтобы вернуть сохранённый бриф.",
            "Draft cleared. Press Open or reload the project to bring the saved brief back."));
    },
});



