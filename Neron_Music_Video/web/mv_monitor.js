// ============================================================================
//  🛰 Neron Music Video · Монитор процессов / Process Monitor
//  Независимая нода-наблюдатель: видно всё, что происходит сейчас.
//  - проект: что загружено (песня, разбор, раскадровка, сцены, сборка, форматы);
//  - этапы пайплайна и активные фоновые задачи Neron Music Video (прогресс, время);
//  - ComfyUI в реальном времени: какой узел выполняется (включая внутренние ноды
//    суб-графов H3/ACE/Krea), шаг сэмплера, прогресс, прошло / осталось;
//  - кастомные события Neron (H3 Cinema, Neron Image, Animate, H3 Swap, LTX, SCAIL);
//  - очередь ComfyUI, VRAM / RAM, журнал событий.
//  Работает без проводов; необязательный вход bus привязывает к проекту с шины.
// ============================================================================
import { app } from "../../scripts/app.js";
import { renderPhase } from "./mvideo_core.js";
import { api } from "../../scripts/api.js";
import {
    T, LANG, el, langSwitcher, makeHelpReset, addStudioWidget, makeUserSized,
} from "./neron_common.js";
import { injectMVStyles, mvGet, MV_API } from "./mvideo_core.js";

const STAGES = ["song", "analysis", "storyboard", "scene", "assemble"];
const STAGE_NAMES = {
    song: ["Песня", "Song"], analysis: ["Разбор", "Analysis"], storyboard: ["Раскадровка", "Storyboard"],
    scene: ["Сцены", "Scenes"], assemble: ["Сборка", "Assembly"],
};
const STAGE_ICONS = { song: "🎵", analysis: "🔎", storyboard: "🎬", scene: "🎥", assemble: "🎞" };
const ENGINES = {
    ace_flash: "ACE Music Flash", ace_xl: "ACE-Step 1.5 XL",
    h3: "H3 Ref2VA / fl2va", fast: "H3 Fast", cinema: "H3 Cinema",
};

const HELP_RU = `<b>🛰 Монитор процессов</b> — отдельная нода-наблюдатель. Провода не нужны: она сама находит активный или самый свежий проект Neron Music Video и слушает всё, что делает ComfyUI.<br><br>
<b>Что показывает:</b>
<ul>
<li><b>Сейчас</b> — что выполняется прямо сейчас: узел, шаг сэмплера, прогресс-бар, сколько прошло и сколько осталось; если идёт фоновая задача (песня, разбор, раскадровка, сцены, сборка) — её этап и прогресс.</li>
<li><b>Этапы</b> — песня → разбор → раскадровка → сцены → сборка: что готово, что черновик, что идёт сейчас.</li>
<li><b>Загружено</b> — проект, песня (длительность, дубли), разбор (BPM, тональность, слова), раскадровка (сцены, кадры), сцены и форматы клипа, фото героя.</li>
<li><b>Система</b> — видеокарта и занятая VRAM, RAM, очередь ComfyUI.</li>
<li><b>Журнал</b> — последние события с временем: старты, готовые узлы, ошибки, остановки.</li>
</ul>
<b>Проект:</b> по умолчанию «авто» — активная задача или свежий проект. Можно выбрать проект в списке вручную. Если подключить шину <b>bus</b> от ноды Neron Music Video — монитор покажет проект с шины.<br><br>
<b>⚙ Эксперт</b> — технические подробности (prompt_id, тип узла, версия ComfyUI).<br>
Ноду можно растягивать за уголок; правый клик → «↕ Авто-размер».`;

const HELP_EN = `<b>🛰 Process Monitor</b> — a standalone observer node. No wires needed: it automatically finds the active or latest Neron Music Video project and listens to everything ComfyUI is doing.<br><br>
<b>What it shows:</b>
<ul>
<li><b>Now</b> — what is running right now: node, sampler step, progress bar, elapsed and ETA; background jobs (song, analysis, storyboard, scenes, assembly) show their stage and progress.</li>
<li><b>Stages</b> — song → analysis → storyboard → scenes → assembly: done, draft, or running now.</li>
<li><b>Loaded</b> — project, song (duration, takes), analysis (BPM, key, words), storyboard (scenes, frames), rendered scenes and clip formats, hero photo.</li>
<li><b>System</b> — GPU and VRAM usage, RAM, ComfyUI queue.</li>
<li><b>Log</b> — recent timed events: starts, finished nodes, errors, stops.</li>
</ul>
<b>Project:</b> “auto” picks the active job or the latest project; you can pick a project manually. Connect the <b>bus</b> wire from a Neron Music Video node to pin the monitor to that project.<br><br>
<b>⚙ Expert</b> — technical details (prompt_id, node type, ComfyUI version).<br>
Resize the node by its corner; right click → “↕ Auto size”.`;

// ---------------------------------------------------------------------------
//  Общее живое состояние (одно на страницу, общее для всех нод-мониторов)
// ---------------------------------------------------------------------------
const LIVE = {
    hooked: false,
    nodes: new Set(),
    run: {
        active: false, promptId: "", t0: 0, nodeId: null, nodeTitle: "", nodeType: "",
        value: 0, max: 0, cached: 0, done: 0, err: "", endedAt: 0,
    },
    last: { result: "", secs: 0, title: "", err: "" },
    queue: { running: 0, pending: 0 },
    custom: null,
    log: [],
    sys: null,
    prompts: new Map(),   // prompt_id -> { nodes: {id: {title, type}}, at }
    srv: { active: false, promptId: "", nodeId: null, title: "", type: "", value: 0, max: 0, t0: 0, state: "" },
    total: { active: false, t0: 0, end: 0 },   // (legacy fallback) общие часы
    totalMap: new Map(),                       // часы «весь процесс» ПО КАЖДОМУ ГРАФУ (свой workflow-таб)
    clock: null,
    rawLogOpen: false,                         // открыто ли окно «Прочитать лог» (сырой системный лог)
    srvLog: { lines: [], path: "", exists: false, err: "", at: 0, busy: false },  // comfyui.log (последние строки)
    logCopyAt: 0, logCopyMsg: "", logCopyOk: false,   // всплывающая подсказка «скопировано» в окне сырого лога
};

const TYPE_LABELS = {
    KSampler: ["Диффузия / сэмплинг", "Diffusion / sampling"],
    KSamplerAdvanced: ["Диффузия / сэмплинг", "Diffusion / sampling"],
    SamplerCustom: ["Диффузия / сэмплинг", "Diffusion / sampling"],
    SamplerCustomAdvanced: ["Диффузия / сэмплинг", "Diffusion / sampling"],
    BasicScheduler: ["Расписание шагов", "Scheduler"],
    CheckpointLoaderSimple: ["Загрузка модели в VRAM", "Loading model into VRAM"],
    UNETLoader: ["Загрузка модели в VRAM", "Loading model into VRAM"],
    LoraLoader: ["Загрузка LoRA", "Loading LoRA"],
    LoraLoaderModelOnly: ["Загрузка LoRA", "Loading LoRA"],
    DualCLIPLoader: ["Загрузка текстового энкодера", "Loading text encoder"],
    CLIPLoader: ["Загрузка текстового энкодера", "Loading text encoder"],
    VAELoader: ["Загрузка VAE", "Loading VAE"],
    CLIPTextEncode: ["Кодирование текста", "Encoding text"],
    VAEDecode: ["Декодирование кадра", "Decoding frame"],
    VAEDecodeAudio: ["Декодирование звука", "Decoding audio"],
    VAEEncode: ["Кодирование кадра", "Encoding frame"],
    SaveImage: ["Сохранение результата", "Saving result"],
    SaveAudio: ["Сохранение звука", "Saving audio"],
    SaveAudioAdvanced: ["Сохранение звука", "Saving audio"],
    VHS_VideoCombine: ["Сохранение видео", "Saving video"],
    CreateVideo: ["Сборка видео", "Assembling video"],
    LoadImage: ["Загрузка изображения", "Loading image"],
    LoadAudio: ["Загрузка звука", "Loading audio"],
    UpscaleModelLoader: ["Загрузка апскейлера", "Loading upscaler"],
    ImageUpscaleWithModel: ["Апскейл кадра", "Upscaling frame"],
    NeronVideoSampler: ["Видео-сэмплер", "Video Sampler"],
    NeronMixer: ["Микшер", "Mixer"],
    NeronStudio: ["Студия", "Studio"],
    NeronDrumMachine: ["Драм-машина", "Drum Machine"],
    NeronPianoRoll: ["Пиано-ролл", "Piano Roll"],
    NeronArrange: ["Аранжировка", "Arrange"],
    NeronSampler: ["Сэмплер", "Sampler"],
    NeronDJPult: ["DJ-пульт", "DJ Pult"],
    NeronSongGenerator: ["Генератор песни", "Song Generator"],
    NeronMusic: ["Музыка", "Music"],
    NeronAudioLoader: ["Загрузка аудио", "Audio Loader"],
    NeronVideoCube: ["Видео-куб", "Video Cube"],
    NeronSoundCube: ["Звук-куб", "Sound Cube"],
    NeronDancerClip: ["Танец по видео", "Dancer Clip"],
    NeronAudioVideoCombine: ["Видео-выход", "Video Output"],
};
function typeLabel(type) {
    const x = TYPE_LABELS[String(type || "")];
    return x ? T(x[0], x[1]) : "";
}
const _GRAPH_KEY_MAP = new WeakMap();
let _GRAPH_KEY_SEQ = 0;
function _graphKey(ctl) {
    try {
        const g = ctl && ctl.node && ctl.node.graph;
        if (g && typeof g === "object") {
            if (!_GRAPH_KEY_MAP.has(g)) _GRAPH_KEY_MAP.set(g, ++_GRAPH_KEY_SEQ);
            return "g" + _GRAPH_KEY_MAP.get(g);
        }
    } catch (e) { /* ок */ }
    return "global";
}
function _ctlOwnActive(ctl) {
    try {
        const gv = graphView(ctl);
        if (gv.activeMatch) return true;      // в этом графе сейчас выполняется его собственный промпт
        if (gv.pipeId === "mv" && ctl && ctl.server) {
            const srv = ctl.server;
            if (srv.active) return true;      // фоновая задача MV-проекта (его же этапы)
            const jobs = srv.jobs || {};
            for (const k of Object.keys(jobs)) {
                const st = jobs[k] && jobs[k].state;
                if (st === "running" || st === "queued") return true;
            }
        }
    } catch (e) { /* ок */ }
    return false;
}
function syncTotalClock() {
    const now = nowMs();
    for (const ctl of LIVE.nodes) {
        if (!ctl) continue;
        const key = _graphKey(ctl);
        const T0 = LIVE.totalMap.get(key) || { active: false, t0: 0, end: 0 };
        const act = _ctlOwnActive(ctl);
        if (act && !T0.active) {
            if (T0.end && (now - T0.end) < 4000) { T0.active = true; T0.end = 0; }
            else { T0.t0 = now; T0.end = 0; T0.active = true; }
        } else if (!act && T0.active) { T0.active = false; T0.end = now; }
        LIVE.totalMap.set(key, T0);
    }
}
function totalSecsFor(ctl) {
    const T0 = LIVE.totalMap.get(_graphKey(ctl)) || { active: false, t0: 0, end: 0 };
    if (!T0.t0) return 0;
    return Math.max(0, ((T0.active ? nowMs() : (T0.end || nowMs())) - T0.t0) / 1000);
}

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const pad2 = (n) => (n < 10 ? "0" : "") + n;
const nowMs = () => Date.now();

function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
        { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
}

function fmtClock(sec) {
    let s = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(s / 3600); s -= h * 3600;
    const m = Math.floor(s / 60); const r = s - m * 60;
    return (h ? h + ":" + pad2(m) : m) + ":" + pad2(r);
}

function fmtGb(bytes) {
    const gb = Math.max(0, Number(bytes) || 0) / 1073741824;
    return gb.toFixed(gb >= 10 ? 1 : 2) + " " + T("ГБ", "GB");
}

function fmtTime(ms) {
    try {
        const d = new Date(ms);
        return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
    } catch (e) { return ""; }
}

function pctText(p) { return Math.round(clamp01(p) * 100) + "%"; }

// Перевод частых сообщений движков на английский (сами движки пишут по-русски).
function engineText(s) {
    const t = String(s || "");
    if (LANG.cur !== "en" || !t) return t;
    const rules = [
        [/^Проверяю модели.*$/i, "Checking models (missing ones download automatically)…"],
        [/^Загружаю модель.*$/i, "Loading model and quality LoRAs…"],
        [/^Кодирую текст.*$/i, "Encoding text and the first frame…"],
        [/^Склеиваю блоки.*$/i, "Joining blocks…"],
        [/^Апскейл 2K.*$/i, "Upscale 2K: RelayVSR ×2…"],
        [/^Апскейл: Ланцош.*$/i, "Upscale: Lanczos ×2…"],
        [/^Готово за ([\d.,]+) с(.*)$/i, "Done in $1 s$2"],
        [/^(.+): генерация, (\d+) шагов…$/i, "$1: generating, $2 steps…"],
        [/^(.+): Motion Fix.*$/i, "$1: Motion Fix (fast motion)…"],
        [/^(.+): раскодировка…$/i, "$1: decoding…"],
        [/^(.+) готов за (\d+) с$/i, "$1 ready in $2 s"],
        [/\bсек\b/g, "s"],
    ];
    for (const [re, rep] of rules) { if (re.test(t)) return t.replace(re, rep); }
    return t;
}

// ---------------------------------------------------------------------------
//  Журнал / перерисовка
// ---------------------------------------------------------------------------
function logEvent(type, text) {
    const s = String(text || "").trim();
    if (!s) return;
    const last = LIVE.log[LIVE.log.length - 1];
    if (last && last.text === s && (nowMs() - last.t) < 1200) return;
    LIVE.log.push({ t: nowMs(), type: type || "info", text: s });
    if (LIVE.log.length > 80) LIVE.log.splice(0, LIVE.log.length - 80);
    paintAll();
}

function paintAll() {
    try { syncTotalClock(); } catch (e) { /* ок */ }
    for (const ctl of LIVE.nodes) {
        try { ctl.paint(); } catch (e) { /* ок */ }
    }
}

function ensureClock() {
    if (LIVE.clock) return;
    LIVE.clock = setInterval(() => { if (LIVE.nodes.size) paintAll(); }, 1000);
}

function stopClockIfIdle() {
    if (LIVE.nodes.size) return;
    if (LIVE.clock) { clearInterval(LIVE.clock); LIVE.clock = null; }
}

// ---------------------------------------------------------------------------
//  Карта узлов запущенного промпта (включая внутренние ноды суб-графов H3/ACE)
// ---------------------------------------------------------------------------
function _modelNames(res) {
    const out = [];
    const inputs = (res && typeof res === "object") ? res : {};
    for (const k of Object.keys(inputs)) {
        const v = inputs[k];
        if (typeof v !== "string" || !v.trim() || v.length > 140) continue;
        const isModelKey = /model|unet|clip|vae|lora|checkpoint|ckpt|turbo_lora/i.test(k);
        const isMedia = /\.(safetensors|ckpt|pt|pth|bin|gguf|onnx|wav|mp3|flac|ogg|m4a)$/i.test(v.trim());
        if (!isModelKey && !isMedia) continue;
        if (/^(None\b|Не выбрано|Auto|auto$|disabled|true$|false$)/i.test(v.trim())) continue;
        if (/^[a-z]+:\/\//i.test(v.trim())) continue;
        const base = v.trim().split(/[\\/]/).pop();
        if (base && !out.includes(base)) out.push(base);
    }
    return out;
}
function rememberPrompt(promptId, promptObj) {
    if (!promptId || !promptObj || typeof promptObj !== "object") return;
    const nodes = {};
    const models = [];
    const edges = [];
    const seen = new Set();
    const seenE = new Set();
    const addEdge = (from, to) => {
        const a = String(from), b = String(to);
        if (!a || !b || a === b) return;
        const key = a + ">" + b;
        if (seenE.has(key)) return;
        seenE.add(key); edges.push([a, b]);
    };
    for (const id of Object.keys(promptObj)) {
        const nd = promptObj[id];
        if (!nd || typeof nd !== "object" || !nd.class_type) continue;
        const meta = nd._meta || {};
        const ms = _modelNames(nd.inputs || {});
        for (const m of ms) if (!seen.has(m)) { seen.add(m); models.push(m); }
        nodes[String(id)] = {
            title: String(meta.title || nd.class_type),
            type: String(nd.class_type),
            models: ms,
        };
        // связи промпта: значения-входы вида [id_источника, слот] (в т.ч. вложенные ref_images/ref_audios)
        try {
            const walk = (v, depth) => {
                if (v == null || depth > 5) return;
                if (Array.isArray(v)) {
                    if (v.length === 2 && (typeof v[0] === "string" || typeof v[0] === "number") && (typeof v[1] === "number" || /^\d+$/.test(String(v[1]))) && promptObj[String(v[0])]) {
                        addEdge(v[0], id);
                        return;
                    }
                    for (const x of v) walk(x, depth + 1);
                } else if (typeof v === "object") {
                    for (const x of Object.values(v)) walk(x, depth + 1);
                }
            };
            walk(nd.inputs || {}, 0);
        } catch (e) { /* ок */ }
    }
    if (!Object.keys(nodes).length) return;
    LIVE.prompts.set(String(promptId), { nodes, models, edges, at: nowMs() });
    if (LIVE.prompts.size > 8) {
        const old = [...LIVE.prompts.entries()].sort((a, b) => a[1].at - b[1].at);
        for (let i = 0; i < LIVE.prompts.size - 8; i++) LIVE.prompts.delete(old[i][0]);
    }
}

function nodeInfo(id, promptId) {
    if (id == null) return { title: "", type: "" };
    const sid = String(id);
    const pid = promptId || LIVE.run.promptId || "";
    let pm = pid ? LIVE.prompts.get(String(pid)) : null;
    if (!pm && !pid) {
        // без prompt_id — самый свежий известный промпт
        const arr = [...LIVE.prompts.values()].sort((a, b) => b.at - a.at);
        pm = arr[0] || null;
    }
    if (pm && pm.nodes && pm.nodes[sid]) return pm.nodes[sid];
    try {
        const n = app.graph?.getNodeById?.(id) || (app.graph?._nodes || []).find((x) => String(x.id) === sid);
        if (n) return { title: String(n.title || n.type || ("#" + sid)), type: String(n.type || "") };
    } catch (e) { /* ок */ }
    return { title: "#" + sid, type: "" };
}

async function refreshQueueNow() {
    try {
        const r = await api.fetchApi("/queue");
        if (!r || !r.ok) return;
        const q = await r.json();
        handleQueue(q);
    } catch (e) { /* ок */ }
}

function handleQueue(q) {
    if (!q || typeof q !== "object") return;
    const run = Array.isArray(q.queue_running) ? q.queue_running : [];
    const pend = Array.isArray(q.queue_pending) ? q.queue_pending : [];
    LIVE.queue.running = run.length;
    LIVE.queue.pending = pend.length;
    for (const it of [...run, ...pend]) {
        try { if (it && it[1] && it[2]) rememberPrompt(it[1], it[2]); } catch (e) { /* ок */ }
    }
}

// ---------------------------------------------------------------------------
//  События ComfyUI и Neron (websocket → LIVE)
// ---------------------------------------------------------------------------
function finishRun(result, errText) {
    if (!LIVE.run.active && !LIVE.run.t0) {
        LIVE.last = { result, secs: 0, title: LIVE.run.nodeTitle || "", err: errText || "" };
        logEvent(result === "ok" ? "ok" : result === "error" ? "err" : "warn",
            result === "ok" ? T("✅ Готово", "✅ Done") : result === "error" ? ("❌ " + (errText || T("Ошибка", "Error"))) : T("⏹ Остановлено", "⏹ Interrupted"));
        return;
    }
    const secs = LIVE.run.t0 ? Math.max(0, (nowMs() - LIVE.run.t0) / 1000) : 0;
    LIVE.last = { result, secs, title: LIVE.run.nodeTitle || "", err: errText || "" };
    LIVE.run.active = false;
    LIVE.run.value = 0; LIVE.run.max = 0;
    LIVE.run.endedAt = nowMs();
    LIVE.custom = null;
    if (result === "ok") logEvent("ok", T("✅ Готово за " + secs.toFixed(1) + " с", "✅ Done in " + secs.toFixed(1) + " s"));
    else if (result === "error") logEvent("err", "❌ " + String(errText || T("Ошибка выполнения", "Execution error")).slice(0, 200));
    else logEvent("warn", T("⏹ Остановлено", "⏹ Interrupted"));
    paintAll();
}

function setRunningNode(id, promptId) {
    if (id == null) return;
    const sid = String(id);
    if (promptId) LIVE.run.promptId = String(promptId);
    const changed = String(LIVE.run.nodeId) !== sid;
    if (changed) {
        const info = nodeInfo(id, LIVE.run.promptId);
        LIVE.run.nodeId = id;
        LIVE.run.nodeTitle = info.title || ("#" + sid);
        LIVE.run.nodeType = info.type || "";
        LIVE.run.value = 0; LIVE.run.max = 0;
        if (LIVE.custom && LIVE.custom.node != null && String(LIVE.custom.node) !== sid) LIVE.custom = null;
        if (info.title) logEvent("step", "⚙ " + info.title);
    }
    if (!LIVE.run.active) { LIVE.run.active = true; if (!LIVE.run.t0) LIVE.run.t0 = nowMs(); }
    if (!LIVE.run.nodeTitle) {
        const info = nodeInfo(id, LIVE.run.promptId);
        LIVE.run.nodeTitle = info.title || ("#" + sid);
        LIVE.run.nodeType = info.type || "";
    }
}

function hookEvents() {
    if (LIVE.hooked) return;
    LIVE.hooked = true;

    api.addEventListener("execution_start", (e) => {
        const d = e.detail || {};
        const pid = d.prompt_id != null ? String(d.prompt_id) : "";
        Object.assign(LIVE.run, {
            active: true, promptId: pid, t0: nowMs(), nodeId: null, nodeTitle: "", nodeType: "",
            value: 0, max: 0, cached: 0, done: 0, err: "",
        });
        LIVE.custom = null;
        // подтянуть граф запущенного промпта (названия внутренних нод суб-графов)
        refreshQueueNow().then(() => {
            if (LIVE.run.active && LIVE.run.nodeId != null) {
                const info = nodeInfo(LIVE.run.nodeId, LIVE.run.promptId);
                if (info.title && info.title !== ("#" + LIVE.run.nodeId) && info.title !== LIVE.run.nodeTitle) {
                    LIVE.run.nodeTitle = info.title; LIVE.run.nodeType = info.type || "";
                    paintAll();
                }
            }
        });
        paintAll();
    });

    api.addEventListener("execution_cached", (e) => {
        const nodes = e.detail && e.detail.nodes;
        LIVE.run.cached = Array.isArray(nodes) ? nodes.length : 0;
    });

    api.addEventListener("executing", (e) => {
        const d = e.detail;
        if (d == null) return;
        const id = (typeof d === "object") ? (d.display_node ?? d.node) : d;
        if (id == null) return;
        const pid = (typeof d === "object" && d.prompt_id != null) ? String(d.prompt_id) : "";
        if (pid) LIVE.run.promptId = pid;
        const info = nodeInfo(id, pid || LIVE.run.promptId);
        if (String(LIVE.run.nodeId) !== String(id) || info.title !== LIVE.run.nodeTitle) {
            const sameNode = String(LIVE.run.nodeId) === String(id);
            LIVE.run.nodeId = id;
            LIVE.run.nodeTitle = info.title || ("#" + id);
            LIVE.run.nodeType = info.type || "";
            if (!sameNode) { LIVE.run.value = 0; LIVE.run.max = 0; }
            if (LIVE.custom && LIVE.custom.node != null && String(LIVE.custom.node) !== String(id)) LIVE.custom = null;
            if (!sameNode && info.title) logEvent("step", "⚙ " + info.title);
        }
        if (!LIVE.run.active) { LIVE.run.active = true; if (!LIVE.run.t0) LIVE.run.t0 = nowMs(); }
        paintAll();
    });

    api.addEventListener("progress", (e) => {
        const d = e.detail || {};
        const max = Number(d.max) || 0;
        if (max <= 0) return;
        if (d.node != null) {
            const pid = d.prompt_id != null ? String(d.prompt_id) : LIVE.run.promptId;
            setRunningNode(d.node, pid || LIVE.run.promptId);
        }
        LIVE.run.value = Math.max(0, Number(d.value) || 0);
        LIVE.run.max = max;
        paintAll();
    });

    api.addEventListener("progress_state", (e) => {
        const nodes = (e.detail && e.detail.nodes) || {};
        const arr = Object.values(nodes).filter((n) => n && typeof n === "object");
        const run = arr.find((n) => n.state === "running") || arr.find((n) => n.max && n.value != null && Number(n.value) < Number(n.max));
        if (!run) return;
        const id = run.display_node_id ?? run.node_id ?? run.real_node_id ?? LIVE.run.nodeId;
        const pid = (e.detail && e.detail.prompt_id) || LIVE.run.promptId;
        if (id != null) setRunningNode(id, pid);
        const max = Number(run.max) || 0;
        if (max > 0) { LIVE.run.value = Math.max(0, Number(run.value) || 0); LIVE.run.max = max; }
        paintAll();
    });

    api.addEventListener("executed", (e) => {
        const d = e.detail || {};
        const id = d.display_node ?? d.node;
        if (id == null) return;
        const pid = d.prompt_id != null ? String(d.prompt_id) : LIVE.run.promptId;
        const info = nodeInfo(id, pid || LIVE.run.promptId);
        LIVE.run.done++;
        if (info.title) logEvent("ok", "✓ " + info.title);
    });

    api.addEventListener("execution_success", () => finishRun("ok"));
    api.addEventListener("execution_error", (e) => {
        const d = e.detail || {};
        const msg = String(d.exception_message || d.exception_type || "").trim();
        finishRun("error", msg);
    });
    api.addEventListener("execution_interrupted", () => finishRun("stop"));

    // ---- H3 Cinema: статусы движка и живые кадры (блок / шаг / прогресс) ----
    api.addEventListener("neron_h3cinema.status", (e) => {
        const d = e.detail || {};
        const text = String(d.text || d.label || "");
        const label = String(d.label || "");
        const prog = d.progress != null && isFinite(Number(d.progress)) ? clamp01(d.progress) : null;
        const prev = LIVE.custom;
        LIVE.custom = { name: "H3 Cinema", node: d.node, kind: "status", text, label, progress: prog, t: nowMs() };
        if (text && (!prev || prev.text !== text || prev.label !== label)) {
            const typ = text.startsWith("✅") ? "ok" : (text.startsWith("❌") ? "err" : (label ? "info" : "info"));
            logEvent(typ, "🎬 " + engineText(text));
        } else paintAll();
    });
    api.addEventListener("neron_h3cinema.preview", (e) => {
        const d = e.detail || {};
        LIVE.custom = {
            name: "H3 Cinema", node: d.node, kind: "preview",
            step: d.step, total: d.total, block: d.block, blocks: d.blocks,
            progress: d.progress != null && isFinite(Number(d.progress)) ? clamp01(d.progress) : null,
            meta: d.meta || {}, t: nowMs(),
        };
        paintAll();
    });

    // ---- Универсальные прогресс-события других нод Neron: stage, i, total ----
    const PROG_EVENTS = {
        "neron_image.progress": "Neron Image",
        "neron_animate.progress": "Neron Animate",
        "neron_h3swap.progress": "Neron H3 Swap",
        "neron_ltx.progress": "Neron LTX",
        "neron_scail.progress": "Neron SCAIL",
    };
    for (const [evt, name] of Object.entries(PROG_EVENTS)) {
        api.addEventListener(evt, (e) => {
            const d = e.detail || {};
            const total = Number(d.total) || 0;
            const i = Number(d.i) || 0;
            const text = String(d.stage || name);
            const prev = LIVE.custom;
            const prog = total > 0 ? clamp01(i / total) : null;
            LIVE.custom = {
                name, node: LIVE.run.nodeId, kind: "progress", text,
                step: i, total, progress: prog, t: nowMs(),
            };
            if (!prev || prev.text !== text || prev.name !== name) logEvent("info", "🎨 " + name + ": " + engineText(text));
            else paintAll();
        });
    }

    // ---- Готовые рендеры других студий (метаданные) ----
    for (const [evt, name] of Object.entries({
        "neron_animate.render": "Neron Animate", "neron_h3swap.render": "Neron H3 Swap", "neron_scail.render": "Neron SCAIL",
    })) {
        api.addEventListener(evt, () => logEvent("ok", "✅ " + name + " — " + T("готово", "done")));
    }
}

// ---------------------------------------------------------------------------
//  Представление фоновых задач Neron Music Video
// ---------------------------------------------------------------------------
function jobView(stage, job) {
    if (!job) return { stage, title: "", detail: "", progress: null, state: "", job: null };
    const st = String(job.state || "");
    const done = Number(job.done_count) || 0;
    const total = Number(job.total) || 0;
    const cur = String(job.current || "");
    let title = "", detail = "";
    let p = (job.progress != null && isFinite(Number(job.progress))) ? clamp01(job.progress) : null;

    if (stage === "song") {
        const num = job.number ? " " + (Number(job.number) < 10 ? "0" : "") + Number(job.number) : "";
        title = "🎵 " + T("Песня: генерация дубля", "Song: generating take") + num;
        detail = [
            ENGINES[job.engine] || job.engine || "",
            job.seed != null ? "seed " + job.seed : "",
            job.title ? "«" + job.title + "»" : "",
        ].filter(Boolean).join(" · ");
        // у задачи песни нет своего progress — берём шаг сэмплера ACE из ComfyUI
        if ((p == null || p <= 0.001) && job.prompt_id && LIVE.run.active
            && String(LIVE.run.promptId) === String(job.prompt_id) && LIVE.run.max > 0) {
            p = clamp01(LIVE.run.value / LIVE.run.max);
        }
        if (p != null && p <= 0.001) p = null;
    } else if (stage === "analysis") {
        const smap = {
            prepare: ["подготовка звука", "preparing audio"],
            demucs: ["Demucs — вокал и инструментал", "Demucs — vocals & instrumental"],
            words: ["слова и тайминги", "words & timings"],
            beats: ["биты и сильные доли", "beats & downbeats"],
            envelope: ["громкость, темп, тональность", "loudness, tempo, key"],
        };
        const sm = smap[job.stage] || [job.stage || "…", job.stage || "…"];
        title = "🔎 " + T("Разбор песни", "Song analysis") + ": " + T(sm[0], sm[1]);
        const nst = Array.isArray(job.stages) ? job.stages.length : 0;
        detail = [
            (nst && job.stage_index != null) ? T("этап ", "stage ") + (Number(job.stage_index) + 1) + "/" + nst : "",
            job.stage_progress != null && isFinite(Number(job.stage_progress)) && p != null ? Math.round(clamp01(job.stage_progress) * 100) + "% " + T("шага", "of step") : "",
            job.gpu ? String(job.gpu) : "",
        ].filter(Boolean).join(" · ");
        if (p == null) p = 0;
    } else if (stage === "storyboard") {
        if (job.kind === "plan") {
            const smap = {
                timing: ["хронометраж сцен", "scene timing"],
                llm: ["LLM придумывает сцены", "LLM is planning scenes"],
                scenes: ["сборка раскадровки", "assembling storyboard"],
            };
            const sm = smap[job.stage] || [job.stage || "…", job.stage || "…"];
            title = "🎬 " + T("Раскадровка", "Storyboard") + ": " + T(sm[0], sm[1]);
            detail = job.stage === "llm" ? T("локальный LLM, до минуты", "local LLM, up to a minute") : "";
        } else {
            title = "🎬 " + T("Кадры раскадровки", "Storyboard key frames") + (total ? ": " + done + "/" + total : "");
            detail = [cur, job.format || "", cur ? "" : (job.scene_id || "")].filter(Boolean).join(" · ");
        }
    } else if (stage === "scene") {
        title = "🎥 " + T("Рендер сцен", "Scene rendering") + (total ? ": " + done + "/" + total : "");
        detail = [
            cur,
            ENGINES[job.engine] || job.engine || "",
            job.hd ? "HD RelayVSR ×2" : "",
        ].filter(Boolean).join(" · ");
    } else if (stage === "assemble") {
        const q = job.quality === "final" ? T("финалы", "final clips") : T("черновики", "drafts");
        title = "🎞 " + T("Сборка клипа", "Clip assembly") + ": " + q + (total ? " " + done + "/" + total : "");
        detail = cur || "";
    } else {
        title = stage; detail = cur;
    }
    return { stage, title, detail, progress: p, state: st, job };
}

function reconcileServer(prev, cur) {
    if (!cur || !cur.ok) return;
    const pj = (prev && prev.jobs) || {};
    const cj = cur.jobs || {};
    for (const st of STAGES) {
        const a = pj[st], b = cj[st];
        if (!b) continue;
        const active = (j) => j && (j.state === "running" || j.state === "queued");
        if (!a || a.id !== b.id) {
            if (active(b)) logEvent("start", "▶ " + jobView(st, b).title);
            continue;
        }
        if (a.state !== b.state) {
            const name = T(STAGE_NAMES[st][0], STAGE_NAMES[st][1]);
            if (active(b)) logEvent("start", "▶ " + jobView(st, b).title);
            else if (b.state === "done") {
                const secs = (b.started && b.finished) ? Math.max(0, Number(b.finished) - Number(b.started)) : 0;
                logEvent("ok", "✅ " + name + " — " + T("готово", "done") + (secs ? " · " + fmtClock(secs) : ""));
            } else if (b.state === "error") {
                logEvent("err", "❌ " + name + ": " + String(b.error_key || b.error || T("ошибка", "error")).slice(0, 160));
            }
        }
    }
}

// ---------------------------------------------------------------------------
//  «Сейчас»: ComfyUI-выполнение важнее фоновой задачи; иначе — активная задача
// ---------------------------------------------------------------------------
function syncServerComfy(c, ctl) {
    const S = LIVE.srv;
    if (!c || !c.prompt_id) {
        if (S.active) { S.active = false; S.promptId = ""; S.nodeId = null; S.state = ""; }
        return;
    }
    const pid = String(c.prompt_id);
    const nid = (c.node_id != null) ? String(c.node_id) : null;
    const title = String(c.title || (nid != null ? "#" + nid : ""));
    const type = String(c.type || "");
    if (!S.active || S.promptId !== pid) {
        Object.assign(S, { active: true, promptId: pid, nodeId: nid, title, type, value: Number(c.value) || 0, max: Number(c.max) || 0, t0: nowMs(), state: c.state || "" });
        // суб-промпт фоновой задачи (в браузере нет execution_start) — пишем в журнал сами
        if (!LIVE.run.active && nid != null && c.state === "running") logEvent("step", "⚙ " + title);
        return;
    }
    if (nid != null && nid !== S.nodeId) {
        S.nodeId = nid; S.title = title; S.type = type;
        if (!LIVE.run.active && c.state === "running") logEvent("step", "⚙ " + title);
    } else if (nid === null && S.nodeId === null && title && title !== S.title) {
        S.title = title; S.type = type;
    }
    S.state = c.state || "";
    S.value = Number(c.value) || 0;
    S.max = Number(c.max) || 0;
}

function currentView(ctl) {
    const srv = ctl.server;
    const run = LIVE.run;
    const S = LIVE.srv;
    const gv = graphView(ctl);
    const ownActive = !!gv.activeMatch;
    if (gv.pipeId === "mv" && srv?.active?.pipeline_stage === "scene") {
        const job = srv.active;
        let phase = renderPhase(job);
        // During an ongoing render the backend can still be the previous version.
        const c = srv.comfy;
        if (!phase && job.prompt_id && c?.prompt_id === job.prompt_id && c.type === "NeronH3EngineV2") {
            phase = c.max > 0 && c.value < c.max
                ? {label:`H3 · ${T("шаг", "step")} ${c.value}/${c.max}`,progress:c.value/c.max}
                : {label:c.max ? T("H3 · обработка после прохода", "H3 · processing pass output")
                                : T("Подготовка H3", "Preparing H3"),progress:null};
        }
        if (phase) {
            const index = Math.min(job.total, (job.done_count || 0) + 1);
            return {kind:"job", title:`🎥 ${T("Сцена", "Scene")} ${index}/${job.total}`,
                detail: [job.current, phase.label].filter(Boolean).join(" · "), progress:phase.progress,
                elapsed:Math.max(0, nowMs()/1000-job.started), eta:null,
                job:{title:T("Готово", "Completed")+`: ${job.done_count || 0}/${job.total}`,progress:null}};
        }
    }
    // Серверный реестр прогресса ComfyUI: самый точный источник, когда внутри идёт
    // сэмплинг (в т.ч. суб-промпты фоновых задач, чьи websocket-события идут бэкенду).
    if (S.active && S.nodeId != null && S.state === "running" && ownActive) {
        const elapsed = Math.max(0, (nowMs() - S.t0) / 1000);
        let p = S.max > 0 ? clamp01(S.value / S.max) : null;
        let detail = "";
        const c = LIVE.custom;
        const cFresh = c && (nowMs() - c.t < 25000);
        const cSame = cFresh && (c.node == null || String(c.node) === String(S.nodeId) || String(c.node) === String(run.nodeId));
        if (cSame) {
            if (c.kind === "preview") {
                const bits = ["H3 Cinema"];
                if (c.blocks) bits.push(T("блок ", "block ") + c.block + "/" + c.blocks);
                if (c.total) bits.push(T("шаг ", "step ") + c.step + "/" + c.total);
                if (c.meta && c.meta.seconds) bits.push(Number(c.meta.seconds).toFixed(1) + " " + T("с", "s"));
                detail = bits.join(" · ");
                if (c.progress != null) p = c.progress;
            } else if (c.kind === "status") {
                detail = engineText(c.text || c.label || "");
                if (c.progress != null) p = c.progress;
            } else if (c.kind === "progress") {
                detail = c.name + ": " + engineText(c.text) + (c.total ? " · " + c.step + "/" + c.total : "");
                if (c.progress != null) p = c.progress;
            }
        } else if (S.max > 0) {
            detail = T("шаг ", "step ") + S.value + "/" + S.max;
        }
        const eta = (p != null && p > 0.02 && p < 0.995 && elapsed > 1) ? elapsed * (1 - p) / p : null;
        const tl = typeLabel(S.type);
        const ttl = tl ? (tl + " · " + (S.title || S.type)) : (S.title || T("Выполняется…", "Running…"));
        return { kind: "comfy", title: "⚙ " + ttl, detail, progress: p, elapsed, eta, job: (srv && srv.active) ? jobView(srv.active.pipeline_stage || srv.active.stage, srv.active) : null };
    }
    if (run.active && ownActive) {
        const elapsed = run.t0 ? Math.max(0, (nowMs() - run.t0) / 1000) : 0;
        let title = run.nodeTitle || T("Выполняется…", "Running…");
        let detail = "";
        let p = run.max > 0 ? clamp01(run.value / run.max) : null;
        const c = LIVE.custom;
        const cFresh = c && (nowMs() - c.t < 25000);
        const cSame = cFresh && (c.node == null || run.nodeId == null || String(c.node) === String(run.nodeId));
        if (cSame) {
            if (c.kind === "preview") {
                const bits = ["H3 Cinema"];
                if (c.blocks) bits.push(T("блок ", "block ") + c.block + "/" + c.blocks);
                if (c.total) bits.push(T("шаг ", "step ") + c.step + "/" + c.total);
                if (c.meta && c.meta.seconds) bits.push(Number(c.meta.seconds).toFixed(1) + " " + T("с", "s"));
                detail = bits.join(" · ");
                if (c.progress != null) p = c.progress;
            } else if (c.kind === "status") {
                detail = engineText(c.text || c.label || "");
                if (c.progress != null) p = c.progress;
            } else if (c.kind === "progress") {
                detail = c.name + ": " + engineText(c.text) + (c.total ? " · " + c.step + "/" + c.total : "");
                if (c.progress != null) p = c.progress;
            }
        } else if (run.max > 0) {
            detail = T("шаг ", "step ") + run.value + "/" + run.max;
        }
        const eta = (p != null && p > 0.02 && p < 0.995 && elapsed > 1) ? elapsed * (1 - p) / p : null;
        return { kind: "run", title: "⚙ " + title, detail, progress: p, elapsed, eta, job: (srv && srv.active) ? jobView(srv.active.pipeline_stage || srv.active.stage, srv.active) : null };
    }
    if (srv && srv.active && gv.pipeId === "mv") {
        const v = jobView(srv.active.pipeline_stage || srv.active.stage, srv.active);
        const started = Number(srv.active.started) || 0;
        const elapsed = started ? Math.max(0, nowMs() / 1000 - started) : 0;
        const p = v.progress;
        const eta = (p != null && p > 0.02 && p < 0.995 && elapsed > 1) ? elapsed * (1 - p) / p : null;
        return { kind: "job", title: v.title, detail: v.detail, progress: p, elapsed, eta, job: null };
    }
    return null;
}

// ---------------------------------------------------------------------------
//  HTML секций
// ---------------------------------------------------------------------------
function totalClockHtml(ctl) {
    const T0 = LIVE.totalMap.get(_graphKey(ctl)) || { active: false, t0: 0, end: 0 };
    const secs = totalSecsFor(ctl);
    const has = !!T0.t0;
    const running = !!T0.active;
    return `<div class="nm-total${running ? " run" : ""}" title="${esc(T("Время процесса в ЭТОМ графе от старта первой активности до тишины (другие графы не учитываются)", "Total process time in THIS graph from first activity until idle (other graphs are not counted)"))}">
      <span class="nm-total-k">⏱ ${esc(T("ВЕСЬ ПРОЦЕСС", "TOTAL TIME"))}</span>
      <b class="nm-total-v">${has ? esc(fmtClock(secs)) : "—"}</b>
    </div>`;
}
function nowCardHtml(ctl) {
    const now = currentView(ctl);
    const srv = ctl.server;
    if (!srv && !ctl.serverErr) {
        return `<div class="nm-now idle"><div class="nm-now-top"><span class="nm-ico">⏳</span><span class="nm-now-title">${esc(T("Подключаюсь к серверу…", "Connecting to the server…"))}</span></div></div>`;
    }
    if (ctl.serverErr && !srv) {
        return `<div class="nm-now err"><div class="nm-now-top"><span class="nm-ico">⚠</span><span class="nm-now-title">${esc(T("Нет связи с сервером ComfyUI", "No connection to the ComfyUI server"))}</span></div><div class="nm-detail">${esc(ctl.serverErr).slice(0, 180)}</div></div>`;
    }
    const q = LIVE.queue;
    const queueTxt = T("Очередь: идёт " + q.running + " · ждёт " + q.pending, "Queue: running " + q.running + " · pending " + q.pending);
    if (!now) {
        let lastTxt = "";
        if (LIVE.last.result === "ok") {
            lastTxt = T("Последнее: ✅ готово за " + LIVE.last.secs.toFixed(1) + " с", "Last: ✅ done in " + LIVE.last.secs.toFixed(1) + " s")
                + (LIVE.last.title ? " · " + LIVE.last.title : "");
        } else if (LIVE.last.result === "error") {
            lastTxt = T("Последнее: ❌ ошибка", "Last: ❌ error") + (LIVE.last.err ? " — " + LIVE.last.err.slice(0, 120) : "");
        } else if (LIVE.last.result === "stop") {
            lastTxt = T("Последнее: ⏹ остановлено", "Last: ⏹ interrupted");
        }
        const hint = lastTxt || T("Нажми Queue или кнопку в панели — здесь сразу появится, что происходит.",
            "Press Queue or a panel button — everything happening will show up here.");
        return `<div class="nm-now idle">${totalClockHtml(ctl)}
          <div class="nm-now-top"><span class="nm-ico">💤</span><span class="nm-now-title">${esc(T("Сейчас ничего не выполняется", "Nothing is running now"))}</span></div>
          <div class="nm-detail">${esc(hint)}</div>
          <div class="nm-meta"><span>${esc(queueTxt)}</span></div>
        </div>`;
    }
    const p = now.progress;
    const barW = p != null ? Math.round(clamp01(p) * 100) : 0;
    const cls = now.kind === "run" ? "run" : "job";
    const ico = '<span class="nm-spin"></span>';
    const pctTxt = p != null ? pctText(p) : T("…", "…");
    const meta = [];
    meta.push(T("прошло ", "elapsed ") + fmtClock(now.elapsed));
    if (now.eta != null) meta.push(T("осталось ~", "ETA ~") + fmtClock(now.eta));
    meta.push(queueTxt);
    if (now.kind === "run" && LIVE.run.cached > 0) meta.push(T("из кэша: ", "cached: ") + LIVE.run.cached);
    let sub = "";
    if (now.job) {
        const jp = now.job.progress != null ? " · " + pctText(now.job.progress) : "";
        sub = `<div class="nm-subjob">${esc(T("Задача этапа: ", "Stage job: "))}${esc(now.job.title)}${jp}</div>`;
    }
    return `<div class="nm-now ${cls}">${totalClockHtml(ctl)}
      <div class="nm-now-top"><span class="nm-ico">${ico}</span><span class="nm-now-title" title="${esc(now.title)}">${esc(now.title)}</span><span class="nm-pct">${esc(pctTxt)}</span></div>
      ${now.detail ? `<div class="nm-detail">${esc(now.detail)}</div>` : ""}
      <div class="nm-bar ${p == null ? "indet" : ""}"><i style="width:${p == null ? "35" : barW}%"></i></div>
      <div class="nm-meta">${meta.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
      ${sub}
    </div>`;
}

function stageState(stage, pdata, activeJob) {
    // returns {cls, label, sub}
    const st = pdata && pdata.stages ? pdata.stages[stage] : null;
    const pr = pdata && pdata.project;
    if (!pr || !st) return { cls: "dim", label: "—", sub: "" };
    if (activeJob && (activeJob.pipeline_stage || activeJob.stage) === stage) {
        const v = jobView(stage, activeJob);
        return { cls: "run", label: T("идёт", "running"), sub: v.detail || "", progress: v.progress };
    }
    if (stage === "song") {
        const s = pr.song;
        if (s.status === "approved") return { cls: "ok", label: T("утверждена", "approved"), sub: (s.title ? "«" + s.title + "»" : "") + (s.duration ? " · " + fmtClock(s.duration) : "") };
        if (s.audio) return { cls: "warn", label: T("черновик", "draft"), sub: (s.title ? "«" + s.title + "»" : "") + (s.duration ? " · " + fmtClock(s.duration) : "") };
        return { cls: "dim", label: T("нет песни", "no song"), sub: "" };
    }
    if (stage === "analysis") {
        const a = pr.analysis;
        if (st.status === "done" && !a.stale) return { cls: "ok", label: T("готов", "done"), sub: [a.bpm ? Math.round(a.bpm) + " BPM" : "", a.key || "", a.words ? T("слов ", "words ") + a.words : ""].filter(Boolean).join(" · ") };
        if (st.status === "done" && a.stale) return { cls: "warn", label: T("устарел", "stale"), sub: T("песня изменилась", "song changed") };
        if (st.status === "error") return { cls: "err", label: T("ошибка", "error"), sub: "" };
        if (st.status === "running") return { cls: "run", label: T("идёт", "running"), sub: "" };
        return { cls: "dim", label: T("нет", "none"), sub: "" };
    }
    if (stage === "storyboard") {
        const b = pr.storyboard;
        if (st.status === "approved" && !b.stale) return { cls: "ok", label: T("утверждена", "approved"), sub: T("сцен ", "scenes ") + b.scenes + " · " + T("кадров ", "frames ") + b.frames_done + "/" + b.frames_total };
        if (b.stale) return { cls: "warn", label: T("устарела", "stale"), sub: T("сцен ", "scenes ") + b.scenes };
        if (b.scenes > 0) return { cls: "warn", label: T("черновик", "draft"), sub: T("сцен ", "scenes ") + b.scenes + " · " + T("кадров ", "frames ") + b.frames_done + "/" + b.frames_total };
        return { cls: "dim", label: T("нет сцен", "no scenes"), sub: "" };
    }
    if (stage === "scene") {
        const s = pr.scene;
        if (st.stale) return { cls: "warn", label: T("устарели", "stale"), sub: T("готово ", "rendered ") + s.rendered + "/" + s.scenes };
        if (st.ok) return { cls: "ok", label: T("готовы", "done"), sub: s.rendered + "/" + s.scenes + " · " + (ENGINES[s.engine] || s.engine) + (s.hd ? " · HD" : "") };
        if (s.rendered > 0) return { cls: "warn", label: T("частично", "partial"), sub: s.rendered + "/" + s.scenes };
        if (st.status === "error") return { cls: "err", label: T("ошибка", "error"), sub: "" };
        return { cls: "dim", label: T("нет", "none"), sub: s.scenes ? T("сцен ", "scenes ") + s.scenes : "" };
    }
    if (stage === "assemble") {
        const a = pr.assemble;
        if (st.ok) return { cls: "ok", label: T("финалы ", "finals ") + a.finals_done + "/" + a.finals_total, sub: T("черновики ", "drafts ") + a.drafts_done };
        if (a.finals_done > 0 || a.drafts_done > 0) return { cls: "warn", label: T("финалы ", "finals ") + a.finals_done + "/" + a.finals_total, sub: T("черновики ", "drafts ") + a.drafts_done };
        if (st.status === "error") return { cls: "err", label: T("ошибка", "error"), sub: "" };
        return { cls: "dim", label: T("нет", "none"), sub: "" };
    }
    return { cls: "dim", label: "—", sub: "" };
}

// Универсальный анализ графа: процесс/модели определяем по нодам, а кубики этапов строим
// ДИНАМИЧЕСКИ из реальных узлов и связей текущего графа (без готовых шаблонов кубиков под движок).
const PIPELINE_RULES = [
    // ВАЖНО: у Audio Studio есть класс NeronMusic (генератор песни) — не путать с NeronMusicSong/Scene/... из Music Video!
    { id: "mv", re: /NeronMusic(?:Song|Analyze|Storyboard|Scene|Assemble)\b/i, ru: "Neron Music Video", en: "Neron Music Video" },
    { id: "audio_studio", re: /NeronStudio|NeronAudioLoader|NeronVideoSampler|NeronVideoCube|NeronSoundCube|NeronMixer|NeronDrumMachine|NeronPianoRoll|NeronArrange|NeronDancerClip|NeronDJPult|NeronAudioVideoCombine|NeronAudioTheme|NeronAudioContinue|NeronSongGenerator|NeronSampler|NeronMusic\b/i, ru: "Neron Audio Studio", en: "Neron Audio Studio" },
    { id: "h3", re: /NeronH3|MiniMaxH3|H3_/i, ru: "H3 (MiniMax)", en: "H3 (MiniMax)" },
    { id: "wan_animate", re: /NeronAnimate|WanAnimate/i, ru: "Wan Animate", en: "Wan Animate" },
    { id: "ltx", re: /NeronLTX|LTX/i, ru: "LTX", en: "LTX" },
    { id: "image", re: /NeronImage|Krea/i, ru: "Neron Image / Krea 2", en: "Neron Image / Krea 2" },
    { id: "ace", re: /AceStep|AceMusic|AceFlash|NeronAudioStudio/i, ru: "ACE Audio", en: "ACE Audio" },
    { id: "scail", re: /SCAIL/i, ru: "SCAIL", en: "SCAIL" },
    { id: "swap", re: /NeronH3Swap|Swap/i, ru: "H3 Swap", en: "H3 Swap" },
    { id: "wan", re: /Wan/i, ru: "Wan", en: "Wan" },
];
const _UI_ONLY_NODE_RE = /^(Note|MarkdownNote|Reroute|PrimitiveNode|Fast Groups Bypasser.*|Fast Groups Muter.*|GetNode|SetNode|Label.*)$/i;
function _nodeIcon(n) {
    const s = String((n && n.type) || "") + " " + String((n && n.title) || "");
    if (/Load|Loader|Checkpoint|Download/i.test(s)) return "📦";
    if (/Prompt|Text|Token|Lyric|SongGenerator|NeronMusic\b/i.test(s)) return "📝";
    if (/Save|Combine|Output|VideoCombine|Export|Preview/i.test(s)) return "💾";
    if (/Decode|Upscale|Clarity|Post|FX|Effect|Grade|Interp|Mask|Paint/i.test(s)) return "🖼";
    if (/Sampler|Scheduler|Guider|Engine|Generate|Generator|Krea|NeronImage|H3|Wan|LTX|Ace|Animate|SCAIL|Swap|MiniMax/i.test(s)) return "⚡";
    if (/Audio|Sound|Drum|Piano|Music|Mixer|DJ|Studio|VideoCube|Dancer/i.test(s)) return "🎛";
    return "🔹";
}
function _ownGraph(ctl) {
    try {
        const g = ctl && ctl.node && ctl.node.graph;
        if (g && g._nodes) return g;
    } catch (e) { /* ок */ }
    try { return (app && app.graph) || null; } catch (e) { return null; }
}
function _graphProjectSlug(ctl) {
    // Проект СТРОГО из этого графа: скрытый state-виджет нод Neron Music (slug).
    // Никаких «последних/активных» проектов со стороны сервера — у каждого графа свой процесс.
    try {
        const g = _ownGraph(ctl);
        const gn = (g && g._nodes) || [];
        let fallback = "";
        for (const n of gn) {
            if (!n || !n.type) continue;
            const typ = String(n.type || "");
            if (typ === "NeronMusicMonitor") continue;
            const vals = [];
            const wv = n.widgets_values;
            if (Array.isArray(wv)) { for (const v of wv) vals.push(v); }
            else if (wv && typeof wv === "object") { for (const v of Object.values(wv)) vals.push(v); }
            else if (typeof wv === "string") vals.push(wv);
            for (const w of (n.widgets || [])) if (w && w.value != null) vals.push(w.value);
            if (n.properties && n.properties.state != null) vals.push(n.properties.state);
            for (const v of vals) {
                let obj = null;
                if (typeof v === "string") {
                    const i = v.indexOf("{");
                    if (i < 0) continue;
                    try { obj = JSON.parse(v.slice(i)); } catch (e) { obj = null; }
                } else if (v && typeof v === "object") obj = v;
                const sl = obj && typeof obj.slug === "string" ? obj.slug.trim().toLowerCase() : "";
                if (!sl) continue;
                if (/^NeronMusic(?:Song|Analyze|Storyboard|Scene|Assemble)$/i.test(typ)) return sl;
                if (!fallback) fallback = sl;
            }
        }
        return fallback;
    } catch (e) { return ""; }
}
function _graphNodesFromApp(ownGraph) {
    let nodes = [], models = [], edges = [];
    try {
        const g = ownGraph || (app && app.graph) || {};
        const gn = (g && g._nodes) || [];
        const byId = new Map();
        for (const n of gn) {
            if (!n || !n.type) continue;
            const id = String(n.id);
            const nm = [];
            const wv = n.widgets_values;
            const vals = Array.isArray(wv) ? wv : (wv && typeof wv === "object" ? Object.values(wv) : []);
            for (const v of vals) {
                if (typeof v !== "string" || v.length > 160) continue;
                if (!/\.(safetensors|ckpt|pt|pth|bin|gguf|onnx|wav|mp3|flac|ogg|m4a)$/i.test(v)) continue;
                const base = v.split(/[\\/]/).pop();
                if (base && !nm.includes(base)) { nm.push(base); if (!models.includes(base)) models.push(base); }
            }
            const rec = { id, type: String(n.type), title: String(n.title || n.type), mode: Number(n.mode || 0), models: nm };
            nodes.push(rec); byId.set(id, rec);
        }
        const links = g.links;
        const getLink = (lid) => {
            if (lid == null || !links) return null;
            if (typeof links.get === "function") return links.get(lid) || null;
            return links[lid] || null;
        };
        for (const n of gn) {
            if (!n || !n.type) continue;
            const to = String(n.id);
            for (const inp of (n.inputs || [])) {
                if (!inp) continue;
                const lk = getLink(inp.link);
                if (!lk) continue;
                const from = String(lk.origin_id != null ? lk.origin_id : (lk[1] != null ? lk[1] : ""));
                if (from && to && from !== to && byId.has(from) && byId.has(to)) edges.push([from, to]);
            }
        }
    } catch (e) { /* ок */ }
    return { nodes, models, edges };
}
function buildGraphStages(nodes, edges, activeId) {
    const all = (nodes || []).filter(n => n && n.type);
    const real = all.filter(n => !_UI_ONLY_NODE_RE.test(String(n.type)) && Number(n.mode || 0) !== 4 && Number(n.mode || 0) !== 2);
    const src = real.length ? real : all;
    if (!src.length) return [];
    const byId = new Map(src.map(n => [String(n.id), n]));
    const es = (edges || []).filter(e => e && byId.has(String(e[0])) && byId.has(String(e[1])) && String(e[0]) !== String(e[1]));
    const depth = new Map(src.map(n => [String(n.id), 0]));
    for (let it = 0; it < src.length; it++) {
        let ch = false;
        for (const e of es) {
            const a = String(e[0]), b = String(e[1]);
            const nd = (depth.get(a) || 0) + 1;
            if (nd > (depth.get(b) || 0) && nd < src.length) { depth.set(b, nd); ch = true; }
        }
        if (!ch) break;
    }
    const levels = [];
    for (const n of src) { const d = depth.get(String(n.id)) || 0; while (levels.length <= d) levels.push([]); levels[d].push(n); }
    let cubes = [];
    for (const lvl of levels) {
        if (!lvl.length) continue;
        if (lvl.length <= 3) { cubes.push(lvl); continue; }
        const buckets = new Map();
        for (const n of lvl) { const ic = _nodeIcon(n); if (!buckets.has(ic)) buckets.set(ic, []); buckets.get(ic).push(n); }
        for (const arr of buckets.values()) cubes.push(arr);
    }
    while (cubes.length > 8) {
        let best = 0, bestSz = Infinity;
        for (let i = 0; i < cubes.length - 1; i++) {
            const sz = cubes[i].length + cubes[i + 1].length;
            if (sz < bestSz) { bestSz = sz; best = i; }
        }
        cubes.splice(best, 2, cubes[best].concat(cubes[best + 1]));
    }
    if (cubes.length === 1 && cubes[0].length > 4) {
        const arr = cubes[0], per = Math.ceil(arr.length / 5), chunks = [];
        for (let i = 0; i < arr.length; i += per) chunks.push(arr.slice(i, i + per));
        cubes = chunks.slice(0, 6);
    }
    const aid = activeId != null && activeId !== "" ? String(activeId) : "";
    return cubes.map((arr) => {
        const titles = [], types = [], models = [];
        for (const n of arr) {
            const t = String(n.title || n.type || "").trim();
            if (t && !titles.includes(t)) titles.push(t);
            const ty = String(n.type || "");
            if (ty && !types.includes(ty)) types.push(ty);
            for (const m of (n.models || [])) if (!models.includes(m)) models.push(m);
        }
        const first = titles[0] || types[0] || "—";
        const shortFirst = first.length > 26 ? first.slice(0, 25) + "…" : first;
        const name = shortFirst + (arr.length > 1 ? " +" + (arr.length - 1) : "");
        const run = !!aid && arr.some(n => String(n.id) === aid);
        return { ico: _nodeIcon(arr[0] || {}), name, n: arr.length, titles, types, models, run };
    });
}
function _promptMatchesGraph(pm, ownNodes) {
    if (!pm || !pm.nodes || !ownNodes || !ownNodes.length) return false;
    const realOwn = ownNodes.filter((n) => n && n.type && String(n.type) !== "NeronMusicMonitor"
        && !_UI_ONLY_NODE_RE.test(String(n.type)) && Number(n.mode || 0) !== 4 && Number(n.mode || 0) !== 2);
    const list = realOwn.length ? realOwn : ownNodes;
    if (!list.length) return false;
    let hit = 0, total = 0;
    for (const n of list) {
        total += 1;
        const pn = pm.nodes[String(n.id)];
        if (pn && String(pn.type) === String(n.type)) hit += 1;
    }
    return hit >= Math.max(1, Math.ceil(total * 0.3));
}
function graphView(ctl) {
    const srv = (ctl && ctl.server) || {};
    const ownG = _ownGraph(ctl);
    const ga = _graphNodesFromApp(ownG);
    // Всегда смотрим ТОЛЬКО собственный граф этой ноды-монитора (свой workflow-таб/канвас).
    // Никаких чужих графов/прошлых промптов из памяти: несколько открытых процессов не смешиваются.
    const procNodes = (ga.nodes || []).filter((n) => String(n.type || "") !== "NeronMusicMonitor");
    let models = (ga.models || []).slice();
    const edges = ga.edges || [];
    const activeNow = !!((LIVE.srv && LIVE.srv.active) || LIVE.run.active || (LIVE.queue && LIVE.queue.running > 0));
    const pid = (LIVE.srv && LIVE.srv.promptId) || LIVE.run.promptId || (srv.comfy && srv.comfy.prompt_id) || "";
    const pm = pid ? LIVE.prompts.get(String(pid)) : null;
    // Активный промпт учитываем только если он принадлежит ЭТОМУ графу (совпадают id+тип большинства узлов).
    const activeMatch = !!(activeNow && pm && _promptMatchesGraph(pm, procNodes));
    if (activeMatch && Array.isArray(pm.models)) {
        for (const m of pm.models) if (m && !models.includes(m)) models.push(m);
    }
    const typesStr = procNodes.map((n) => n.type).join(" ");
    let pipe = null, engine = "";
    if (procNodes.length) {
        pipe = { id: "generic", ru: "ComfyUI / общий граф", en: "ComfyUI / generic graph" };
        for (const r of PIPELINE_RULES) if (r.re.test(typesStr)) { pipe = r; break; }
        engine = T(pipe.ru, pipe.en);
    }
    let activeId = "";
    if (activeMatch) {
        if (LIVE.srv && LIVE.srv.nodeId != null) activeId = String(LIVE.srv.nodeId);
        else if (LIVE.run && LIVE.run.active && LIVE.run.nodeId != null) activeId = String(LIVE.run.nodeId);
    }
    const stages = buildGraphStages(procNodes, edges, activeId);
    return { nodes: procNodes, models, edges, engine, pipeId: pipe ? pipe.id : "", stages, activeNow, activeMatch, pid, graph: ownG };
}
function graphModelChips(models, maxN) {
    const arr = (models || []).slice(0, maxN || 8);
    if (!arr.length) return "";
    return arr.map((m) => {
        const short = m.length > 30 ? (m.slice(0, 27) + "…") : m;
        return `<span class="nm-fmt" title="${esc(m)}">${esc(short)}</span>`;
    }).join("");
}
function graphHtml(ctl) {
    const gv = graphView(ctl);
    if (!gv.nodes.length) return "";
    const cards = gv.stages.map((st) => {
        const cls = st.run ? "run" : "ok";
        const tipParts = [st.titles.join(" · "), (st.types || []).join(", ")];
        if (st.models && st.models.length) tipParts.push(st.models.join(", "));
        const tip = tipParts.filter(Boolean).join("\n");
        const subTxt = (st.models && st.models.length) ? st.models[0] : (st.n + " " + T("нод", "nodes"));
        const bar = st.run
            ? `<div class="nm-bar sm indet"><i style="width:35%"></i></div>`
            : `<div class="nm-stage-sub">${esc(subTxt)}</div>`;
        return `<div class="nm-stage ${cls}" title="${esc(tip)}">
          <div class="nm-stage-top"><span class="nm-dot"></span><b>${st.ico} ${esc(st.name)}</b></div>
          <div class="nm-stage-state">${esc(st.run ? T("идёт", "running") : T("в графе", "in graph"))}</div>
          ${bar}
        </div>`;
    }).join("");
    const chips = graphModelChips(gv.models, 12);
    const sub = chips ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">${chips}</div>` : "";
    return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЭТАПЫ ГРАФА", "GRAPH STAGES"))} · ${esc(gv.engine)}</span><span class="nm-sp"></span><span class="nm-dim">${esc(T("узлов: ", "nodes: ") + gv.nodes.length + " · " + T("кубиков: ", "stages: ") + gv.stages.length + " · " + T("по связям графа", "from graph links"))}</span></div><div class="nm-stages">${cards}</div>${sub}`;
}

function pipelineHtml(ctl) {
    const srv = ctl.server || {};
    const pdata = srv.project ? srv : null;
    const active = srv.active || null;
    const gv = graphView(ctl);
    // Один монитор = один процесс:
    //  • граф Neron Music Video с проектом → только этапы ПРОЕКТА (Песня/Разбор/Раскадровка/Сцены/Сборка);
    //  • любой другой граф (или MV-граф без проекта) → только динамические кубики ЕГО графа.
    // Так «ЭТАПЫ ПРОЕКТА» и «ЭТАПЫ ГРАФА» больше не показываются вместе.
    const isMv = gv.pipeId === "mv";
    let out = "";
    if (isMv && pdata) {
        const cards = STAGES.map((st) => {
            const info = stageState(st, pdata, active);
            const icon = STAGE_ICONS[st];
            const name = T(STAGE_NAMES[st][0], STAGE_NAMES[st][1]);
            const bar = info.cls === "run"
                ? `<div class="nm-bar sm ${info.progress == null ? "indet" : ""}"><i style="width:${info.progress == null ? "35" : Math.round(clamp01(info.progress) * 100)}%"></i></div>`
                : `<div class="nm-stage-sub">${esc(info.sub || " ")}</div>`;
            return `<div class="nm-stage ${info.cls}" title="${esc(info.sub || "")}">
              <div class="nm-stage-top"><span class="nm-dot"></span><b>${icon} ${esc(name)}</b></div>
              <div class="nm-stage-state">${esc(info.label)}</div>
              ${bar}
            </div>`;
        }).join("");
        out += `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЭТАПЫ ПРОЕКТА", "PROJECT STAGES"))}</span><span class="nm-sp"></span><span class="nm-dim">${esc(T("процесс: ", "process: ") + "Neron Music Video")}</span></div><div class="nm-stages">${cards}</div>`;
    } else {
        const gh = graphHtml(ctl);
        if (gh) out += gh;
    }
    return out;
}

function loadedHtml(ctl) {
    const srv = ctl.server || {};
    const pr = srv.project;
    const gv0 = graphView(ctl);
    const graphOnly = gv0.nodes.length > 0 && gv0.pipeId && gv0.pipeId !== "mv";
    if (!pr || graphOnly) {
        const gv = gv0;
        if (gv.nodes.length) {
            const chips = graphModelChips(gv.models, 12);
            return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЧТО ЗАГРУЖЕНО", "WHAT IS LOADED"))}</span><span class="nm-sp"></span><span class="nm-dim">${esc(T("определено по графу (без проводов)", "detected from graph (no wires needed)"))}</span></div>
              <div class="nm-loaded">
                <div class="nm-row"><span class="nm-row-ic">🔧</span><span class="nm-row-k">${esc(T("Граф", "Graph"))}</span><span class="nm-row-v">${esc(gv.engine)}</span><span class="nm-row-s">${esc(T("узлов: ", "nodes: ") + gv.nodes.length)}${chips ? " · " + chips : ""}</span></div>
              </div>`;
        }
        return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЧТО ЗАГРУЖЕНО", "WHAT IS LOADED"))}</span></div>
          <div class="mv-note">${esc(T("Проектов пока нет. Запусти любой граф ComfyUI (H3, Wan, LTX, картинки, звук…) — монитор сам определит этапы и модели; проект «🎵 Песня» тоже появится здесь.", "No projects yet. Run any ComfyUI graph (H3, Wan, LTX, images, audio…) — the monitor detects its stages and models; a “🎵 Song” project will also show up here."))}</div>`;
    }
    const s = pr.song, a = pr.analysis, b = pr.storyboard, sc = pr.scene, asm = pr.assemble;
    const mark = (ok, warn) => ok ? `<span class="nm-ok">✓</span>` : (warn ? `<span class="nm-warn">•</span>` : `<span class="nm-dim">—</span>`);

    const songLine = s.audio
        ? [s.title ? "«" + s.title + "»" : T("без названия", "untitled"), s.duration ? fmtClock(s.duration) : "",
           ENGINES[s.engine] || s.engine || "", T("дублей: ", "takes: ") + s.takes].filter(Boolean).join(" · ")
        : T("звука ещё нет", "no audio yet");
    const songLbl = s.status === "approved" ? T("утверждена", "approved") : (s.audio ? T("черновик", "draft") : T("нет песни", "no song"));

    let anLbl, anLine;
    if (a.status === "done" && !a.stale) anLbl = T("готов", "done");
    else if (a.status === "done" && a.stale) anLbl = T("устарел", "stale");
    else if (a.status === "running") anLbl = T("идёт", "running");
    else if (a.status === "error") anLbl = T("ошибка", "error");
    else anLbl = T("нет", "none");
    anLine = a.status === "none" ? T("ещё не разбирали", "not analysed yet")
        : [a.bpm ? Math.round(a.bpm) + " BPM" : "", a.key || "", a.words ? T("слов ", "words ") + a.words : "",
           a.beats ? T("битов ", "beats ") + a.beats : ""].filter(Boolean).join(" · ");

    const sbLbl = b.stale ? T("устарела", "stale") : (b.status === "approved" ? T("утверждена", "approved") : (b.scenes ? T("черновик", "draft") : T("нет сцен", "no scenes")));
    const sbLine = b.scenes ? [T("сцен: ", "scenes: ") + b.scenes, T("кадров: ", "frames: ") + b.frames_done + "/" + b.frames_total].join(" · ") : T("раскадровки ещё нет", "no storyboard yet");

    const scLbl = sc.stale ? T("устарели", "stale") : (sc.rendered >= sc.scenes && sc.scenes > 0 ? T("готовы", "done") : (sc.rendered > 0 ? T("частично", "partial") : (sc.status === "error" ? T("ошибка", "error") : T("нет", "none"))));
    const scLine = sc.scenes ? [T("готово ", "rendered ") + sc.rendered + "/" + sc.scenes, ENGINES[sc.engine] || sc.engine, sc.hd ? "HD RelayVSR ×2" : "", sc.primary_format || ""].filter(Boolean).join(" · ") : T("сцен ещё нет", "no scenes yet");

    const asmLbl = asm.finals_total > 0 && asm.finals_done >= asm.finals_total ? T("финалы готовы", "finals ready") : ((asm.finals_done > 0 || asm.drafts_done > 0) ? T("есть черновики", "drafts ready") : T("нет", "none"));
    const fmts = (asm.formats || []).map((f) => {
        const cls = !f.enabled ? "off" : (f.final_exists ? "ok" : (f.draft_exists ? "warn" : ""));
        const sym = f.final_exists ? "✓" : (f.draft_exists ? "◐" : "—");
        const tip = f.id + ": " + (f.final_exists ? T("финал готов", "final ready") : (f.draft_exists ? T("черновик готов", "draft ready") : T("ещё не собран", "not assembled")))
            + (f.enabled ? "" : T(" · выключен", " · disabled"));
        return `<span class="nm-fmt ${cls}" title="${esc(tip)}">${esc(f.id)} ${sym}</span>`;
    }).join("");

    const rows = [
        [mark(s.status === "approved", s.audio), T("Песня", "Song"), songLbl, songLine],
        [mark(a.status === "done" && !a.stale, a.status !== "none"), T("Разбор", "Analysis"), anLbl, anLine],
        [mark(b.status === "approved" && !b.stale, b.scenes > 0), T("Раскадровка", "Storyboard"), sbLbl, sbLine],
        [mark(sc.rendered >= sc.scenes && sc.scenes > 0 && !sc.stale, sc.rendered > 0), T("Сцены", "Scenes"), scLbl, scLine],
        [mark(asm.finals_total > 0 && asm.finals_done >= asm.finals_total, asm.finals_done > 0 || asm.drafts_done > 0), T("Сборка", "Assembly"), asmLbl, fmts],
    ];
    return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЧТО ЗАГРУЖЕНО", "WHAT IS LOADED"))}</span>
        <span class="nm-proj-title" title="${esc(pr.slug)}">${esc(pr.title)}</span>
        <span class="nm-sp"></span><span class="nm-dim">${esc(pr.slug)} · ${esc(fmtTime((Number(pr.updated) || 0) * 1000))}</span></div>
      <div class="nm-loaded">
        <div class="nm-hero">${pr.hero ? "🖼 " + T("Фото героя загружено", "Hero photo loaded") : "👤 " + T("Кадры по описанию", "Frames from text")}</div>
        ${rows.map((r) => `<div class="nm-row"><span class="nm-row-ic">${r[0]}</span><span class="nm-row-k">${esc(r[1])}</span><span class="nm-row-v">${esc(r[2])}</span><span class="nm-row-s">${r[3]}</span></div>`).join("")}
      </div>`;
}

function systemHtml(ctl) {
    const sys = LIVE.sys;
    const q = LIVE.queue;
    const tm = (ctl && ctl.server && ctl.server.temps) || {};
    const dev = sys && Array.isArray(sys.devices) && sys.devices[0] ? sys.devices[0] : null;
    const sysd = sys && sys.system ? sys.system : null;
    const gpuName = dev ? String(dev.name || "").replace(/^cuda:\d+\s*/i, "").replace(/\s*:\s*cudaMallocAsync.*$/i, "").trim() : "—";
    const _tv = (v) => (v !== null && v !== undefined && v !== "" && isFinite(Number(v))) ? Math.round(Number(v)) : null;
    const gpuT = _tv(tm.gpu), gpuU = _tv(tm.gpu_util), cpuT = _tv(tm.cpu), cpuU = _tv(tm.cpu_load);
    const _tc = (v) => v == null ? "" : (v >= 88 ? "#ff8f8f" : (v >= 80 ? "#ffd166" : "#8fe09a"));
    const metric = (icon, txt, color, title, extra) => `<span class="nm-metric${extra ? " " + extra : ""}"${title ? ` title="${esc(title)}"` : ""}${color ? ` style="color:${color};border-color:${color}66"` : ""}>${icon ? icon + " " : ""}${esc(txt)}</span>`;

    let gpuBar = "", gpuVal = T("нет данных", "no data"), gpuPct = null;
    if (dev && Number(dev.vram_total) > 0) {
        const total = Number(dev.vram_total), free = Math.max(0, Number(dev.vram_free) || 0);
        const used = Math.max(0, total - free), p = clamp01(used / total), pp = Math.round(p * 100);
        gpuPct = pp;
        gpuBar = `<div class="nm-bar vram"><i style="width:${pp}%"></i></div>`;
        gpuVal = T("занято ", "used ") + fmtGb(used) + " / " + fmtGb(total) + " (" + pp + "%)";
    }
    let ramBar = "", ramVal = T("нет данных", "no data"), ramPct = null;
    if (sysd && Number(sysd.ram_total) > 0) {
        const total = Number(sysd.ram_total), free = Math.max(0, Number(sysd.ram_free) || 0);
        const used = Math.max(0, total - free), p = clamp01(used / total), pp = Math.round(p * 100);
        ramPct = pp;
        ramBar = `<div class="nm-bar ram"><i style="width:${pp}%"></i></div>`;
        ramVal = T("занято ", "used ") + fmtGb(used) + " / " + fmtGb(total) + " (" + pp + "%)";
    }
    const cpuBar = cpuU != null ? `<div class="nm-bar cpu"><i style="width:${Math.max(0, Math.min(100, cpuU))}%"></i></div>` : "";
    const cpuSub = cpuT != null
        ? T("Датчик: ", "Sensor: ") + (tm.cpu_source || "—")
        : T("Датчик температуры CPU недоступен (Windows без прав/драйвера мониторинга)", "CPU temperature sensor unavailable (Windows without admin/monitoring driver)");

    const gpuMetrics = [
        gpuT != null ? metric("🌡", gpuT + "°C", _tc(gpuT), T("Температура GPU", "GPU temperature"), "temp") : "",
        gpuU != null ? metric("⚡", gpuU + "%", "", T("Загрузка GPU", "GPU utilization"), "util") : "",
        gpuPct != null ? metric("▣", gpuPct + "%", "", T("Занято VRAM", "VRAM used"), "util") : ""
    ].filter(Boolean).join("");
    const cpuMetrics = [
        cpuT != null ? metric("🌡", T("CPU ", "CPU ") + cpuT + "°C", _tc(cpuT), T("Температура CPU/термозоны", "CPU/thermal zone temperature") + (tm.cpu_source ? " · " + tm.cpu_source : ""), "temp")
            : metric("🌡", T("CPU н/д", "CPU n/a"), "", cpuSub, "off"),
        cpuU != null ? metric("⚙", cpuU + "%", "", T("Загрузка CPU", "CPU load"), "util") : ""
    ].filter(Boolean).join("");
    const ramMetrics = ramPct != null ? metric("▣", ramPct + "%", "", T("Занято RAM", "RAM used"), "util") : "";

    const isExpert = !!ctl.expert;
    let expert = "";
    if (isExpert) {
        const bits = [];
        bits.push("ComfyUI " + (sysd && sysd.comfyui_version ? sysd.comfyui_version : "—"));
        bits.push("prompt_id: " + (LIVE.run.promptId || "—"));
        bits.push(T("узел: ", "node: ") + (LIVE.run.nodeId != null ? "#" + LIVE.run.nodeId + (LIVE.run.nodeType ? " · " + LIVE.run.nodeType : "") : "—"));
        if (dev) bits.push(T("устройство: ", "device: ") + (dev.type || "") + ":" + (dev.index != null ? dev.index : 0));
        if (gpuT != null) bits.push("GPU temp: " + gpuT + "°C (" + (tm.gpu_source || "?") + ")" + (gpuU != null ? ", util: " + gpuU + "%" : ""));
        if (cpuT != null) bits.push("CPU temp: " + cpuT + "°C (" + (tm.cpu_source || "?") + ")" + (cpuU != null ? ", load: " + cpuU + "%" : ""));
        const errs = (ctl.server && ctl.server.errors) ? Object.entries(ctl.server.errors).map(([k, v]) => k + ": " + v) : [];
        if (errs.length) bits.push("⚠ " + errs.join(" | "));
        expert = `<div class="nm-expert">${bits.map((x) => `<div>${esc(x)}</div>`).join("")}</div>`;
    }
    return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("СИСТЕМА", "SYSTEM"))}</span><span class="nm-sp"></span><span class="nm-dim" title="${esc(gpuName)}">${esc(gpuName)}</span></div>
      <div class="nm-sys2">
        <div class="nm-sys2-item">
          <div class="nm-sys2-head"><span class="nm-sys2-name">🎮 ${esc(T("Видеокарта", "Graphics card"))}</span><span class="nm-sys2-metrics">${gpuMetrics || metric("—", T("нет данных", "no data"), "", "", "off")}</span></div>
          <div class="nm-sys2-body">${gpuBar ? gpuBar + `<div class="nm-sys2-sub">${esc(gpuVal)}</div>` : `<div class="nm-sys2-sub">${esc(gpuVal)}</div>`}</div>
        </div>
        <div class="nm-sys2-item">
          <div class="nm-sys2-head"><span class="nm-sys2-name">🧠 ${esc(T("Процессор", "Processor"))}</span><span class="nm-sys2-metrics">${cpuMetrics}</span></div>
          <div class="nm-sys2-body">${cpuBar}<div class="nm-sys2-sub">${esc(cpuSub)}</div></div>
        </div>
        <div class="nm-sys2-item">
          <div class="nm-sys2-head"><span class="nm-sys2-name">🧱 ${esc(T("Память (RAM)", "Memory (RAM)"))}</span><span class="nm-sys2-metrics">${ramMetrics}</span></div>
          <div class="nm-sys2-body">${ramBar}<div class="nm-sys2-sub">${esc(ramVal)}</div></div>
        </div>
        <div class="nm-sys2-queue">${esc(T("Очередь ComfyUI: выполняется ", "ComfyUI queue: running ") + q.running + T(" · ждёт ", " · pending ") + q.pending)}</div>
        ${expert}
      </div>`;
}

function _sysBaseName(s) { return String(s || "").split(/[\\/]/).pop(); }
function serverLogPlain(lines, errText) {
    const out = [];
    const push = (type, text, ts) => {
        if (!text) return;
        const last = out[out.length - 1];
        if (last && last.text === text && last.type === type) return;
        out.push({ type: type, text: text, t: ts || "" });
    };
    const entries = lines || [];
    for (let i = 0; i < entries.length; i++) {
        const raw = entries[i];
        // Windows asyncio logs a full traceback when the client closes a socket during cleanup.
        if (/Exception in callback _ProactorBasePipeTransport\._call_connection_lost/.test(raw)) {
            let end = i + 1;
            while (end < entries.length && end < i + 18 && !/^\[\d{4}-/.test(entries[end])) {
                if (/^ConnectionResetError:\s*\[WinError 10054\]/.test(String(entries[end]).trim())) {
                    i = end;
                    break;
                }
                end++;
            }
            if (i === end) continue;
        }
        const m = String(raw).match(/^\[([^\]]+)\]\s*(.*)$/);
        let ts = "", s = "";
        if (m) { const tm = m[1].match(/\d\d:\d\d:\d\d/); ts = tm ? tm[0] : ""; s = String(m[2] || "").trim(); }
        else s = String(raw || "").trim();
        if (!s) continue;
        let x;
        if ((x = /^Prompt executed in ([\d.]+) seconds/i.exec(s))) push("ok", "✅ " + T("Задача выполнена за ", "Job finished in ") + Number(x[1]).toFixed(1) + " " + T("с", "s"), ts);
        else if (/^got prompt/i.test(s)) push("info", "▶ " + T("Получен запрос — начинаю выполнение", "Prompt received — starting"), ts);
        else if (/^requested to load|^loaded completely|^loaded partially|^model .* loaded/i.test(s)) push("info", "📦 " + T("Модель загружается/загружена в память", "Model loading/loaded into memory"), ts);
        else if (/cuda out of memory|outofmemoryerror|allocation on device|not enough memory/i.test(s)) push("err", "❌ " + T("Не хватило видеопамяти (CUDA OOM). Уменьши разрешение/закрой лишние программы и запусти сцену снова.", "Out of GPU memory (CUDA OOM). Lower resolution/close other apps and rerun."), ts);
        else if (/prompt outputs failed validation|value not in list|node_errors/i.test(s)) push("err", "❌ " + T("Ошибка настроек/нод: проверь выбранную модель, файл или значение поля (подробности — в сыром логе).", "Node/parameter validation error: check selected model, file or value (details in raw log)."), ts);
        else if (/filenotfounderror|no such file|cannot find the file|file not found/i.test(s)) push("err", "❌ " + T("Не найден файл или модель — проверь имя/путь (подробности в сыром логе).", "File or model not found — check name/path (details in raw log)."), ts);
        else if (/permissionerror|access is denied/i.test(s)) push("err", "❌ " + T("Нет доступа к файлу/папке — закрой программу, которая держит файл, или проверь права.", "Access denied to a file/folder — close the app locking it or check permissions."), ts);
        else if (/traceback \(most recent call last\)/i.test(s)) push("err", "⚠ " + T("В системном логе есть ошибка (traceback) — нажми «Прочитать лог» для подробностей.", "An error (traceback) is in the system log — press “Read log” for details."), ts);
        else if (/prompt interrupted|keyboardinterrupt|execution interrupted/i.test(s)) push("warn", "⏹ " + T("Выполнение остановлено пользователем.", "Execution interrupted by user."), ts);
        else if ((x = /\[H3 Pipeline\] Готово\. Кадров:\s*(\d+)\s*\(([\d.]+)\s*сек/i.exec(s))) push("ok", "✅ H3: " + T("готово — ", "done — ") + x[1] + " " + T("кадров", "frames") + " (" + x[2] + " " + T("с", "s") + ")", ts);
        else if ((x = /\[H3 Pipeline\] Загружаю (UNET|CLIP|VAE):\s*(.+)$/i.exec(s))) push("info", "📦 H3: " + T("загружаю ", "loading ") + x[1] + " · " + _sysBaseName(x[2]), ts);
        else if ((x = /\[H3 Pipeline\] Применяю LoRA:\s*(.+?)\s*\(([\d.]+)\)/i.exec(s))) push("info", "🎨 H3: " + T("применяю LoRA ", "applying LoRA ") + _sysBaseName(x[1]) + " (" + x[2] + ")", ts);
        else if (/\[H3 Pipeline\] Audio guide/i.test(s)) push("info", "🎧 H3: " + T("аудио-гид привязан к кадру 0", "audio guide anchored at frame 0"), ts);
        else if (/\[Neron MV\]/i.test(s)) {
            const body = s.replace(/^\[Neron MV\]\s*/i, "");
            if (/ошибк|error|failed|не удал|missing|no_vocals|render_failed|missing_frame/i.test(body)) push("err", "⚠ Neron MV: " + body.slice(0, 140), ts);
            else push("info", "🎬 Neron MV: " + body.slice(0, 120), ts);
        }
        else if (/\b(?:restarting|rebooting|shutting down|stopping)\s+(?:server|comfyui)\b|^(?:server |comfyui )?(?:restart|reboot|shutdown)\b/i.test(s)) push("warn", "🔄 " + T("Сервер перезапускается/останавливается — подожди немного.", "Server is restarting/stopping — wait a moment."), ts);
        else if (/^Starting server|^Starting ComfyUI|^To see the GUI|^Startup time/i.test(s)) push("ok", "🚀 " + T("Сервер ComfyUI запущен", "ComfyUI server started"), ts);
        else if (/connectionreseterror|winerror 10054|brokenpipe|client disconnected/i.test(s)) push("warn", "🔌 " + T("Клиент отключился от сервера (не критично при перезагрузке вкладки).", "Client disconnected from server (normal on page reload)."), ts);
        else if (/\b(error|exception|failed)\b|ошибка/i.test(s)) push("err", "❌ " + T("Ошибка в логе — открой «Прочитать лог» для подробностей.", "Error in log — open “Read log” for details."), ts);
    }
    if (errText) push("err", "⚠ " + T("Нет связи с сервером ComfyUI — возможно, он упал или перезапускается. Подожди или перезапусти ComfyUI Desktop.", "No connection to the ComfyUI server — it may have crashed or is restarting. Wait or restart ComfyUI Desktop."), "");
    return out.slice(-9);
}
function plainLogHtml(ctl) {
    const S = LIVE.srvLog || {};
    const events = serverLogPlain(S.lines || [], ctl && ctl.serverErr ? ctl.serverErr : "");
    const rows = events.map((e) => `<div class="nm-log-row ${esc(e.type)}"><span class="nm-log-t">${esc(e.t || "")}</span><span class="nm-log-x">${esc(e.text)}</span></div>`).join("");
    const body = rows || `<div class="nm-dim">${esc(S.at ? (S.exists ? T("Понятных событий пока нет — всё тихо.", "No plain events yet — quiet so far.") : T("Файл системного лога пока не найден.", "System log file not found yet.")) : T("Читаю системный лог…", "Reading system log…"))}</div>`;
    let raw = "";
    if (LIVE.rawLogOpen) {
        const lines = (S.lines || []).slice(-250);
        const rawBody = lines.length ? lines.map((ln) => `<div>${esc(ln)}</div>`).join("") : `<div>${esc(T("Лог пуст или файл ещё не создан.", "Log is empty or not created yet."))}</div>`;
        raw = `<div class="nm-logwin">
          <div class="nm-logwin-h"><b>📜 ${esc(T("СЫРОЙ СИСТЕМНЫЙ ЛОГ", "RAW SYSTEM LOG"))}</b><span class="nm-sp"></span>
            <span class="nm-dim" title="${esc(S.path || "")}">${esc(T("строк: ", "lines: ") + lines.length + (S.path ? " · " + _sysBaseName(S.path) : ""))}</span>
            <button type="button" class="mv-btn sm" data-nm-action="log-copy" title="${esc(T("Скопировать весь показанный лог (или выделенный фрагмент) в буфер обмена", "Copy the whole shown log (or selected fragment) to clipboard"))}">📋 ${esc(T("Скопировать", "Copy"))}</button>
            <button type="button" class="mv-btn sm" data-nm-action="log-refresh">↻ ${esc(T("Обновить", "Refresh"))}</button>
            <button type="button" class="mv-btn sm" data-nm-action="log-toggle">✕ ${esc(T("Закрыть", "Close"))}</button>
          </div>
          <div class="nm-rawlog">${rawBody}</div>
          <div class="nm-dim">${esc(T("Файл: ", "File: ") + (S.path || "—"))}${S.err ? " · " + esc(T("ошибка чтения: ", "read error: ") + S.err) : ""}${(LIVE.logCopyAt && nowMs() - LIVE.logCopyAt < 3500) ? ` · <span class="${LIVE.logCopyOk ? "nm-ok" : "nm-warn"}">${esc(LIVE.logCopyMsg)}</span>` : ""}${LIVE.logCopyAt && nowMs() - LIVE.logCopyAt < 3500 ? "" : ` · <span class="nm-dim">${esc(T("выдели фрагмент или жми «Скопировать»", "select a fragment or press Copy"))}</span>`}</div>
        </div>`;
    }
    return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("СИСТЕМНЫЙ ЛОГ ПОНЯТНЫМ ЯЗЫКОМ", "SYSTEM LOG IN PLAIN LANGUAGE"))}</span><span class="nm-sp"></span>
        <button type="button" class="mv-btn sm" data-nm-action="log-toggle" title="${esc(T("Открыть последние строки comfyui.log прямо здесь", "Open recent comfyui.log lines right here"))}">${LIVE.rawLogOpen ? "▾ " : "📜 "}${esc(T("Прочитать лог", "Read log"))}</button>
      </div>
      <div class="nm-plainlog">${body}</div>${raw}`;
}
async function _copyTextToClipboard(text) {
    const s = String(text || "");
    if (!s) return false;
    try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            await navigator.clipboard.writeText(s);
            return true;
        }
    } catch (e) { /* fallback ниже */ }
    try {
        const ta = document.createElement("textarea");
        ta.value = s;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        ta.style.top = "0";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return !!ok;
    } catch (e) { return false; }
}
async function refreshServerLog(force) {
    const S = LIVE.srvLog;
    if (S.busy) return;
    if (!force && nowMs() - (S.at || 0) < 3500) return;
    S.busy = true;
    try {
        const r = await api.fetchApi("/neron_mv/monitor/log?lines=300");
        if (r && r.ok) {
            const d = await r.json();
            if (d && d.ok !== false) {
                S.lines = Array.isArray(d.lines) ? d.lines : [];
                S.path = String(d.path || "");
                S.exists = d.exists !== false;
                S.err = String(d.error || "");
            } else S.err = "bad response";
        } else S.err = "HTTP " + (r ? r.status : "?");
    } catch (e) { S.err = String((e && e.message) || e); }
    finally { S.busy = false; S.at = nowMs(); }
}
function logHtml() {
    const rows = [...LIVE.log].reverse().slice(0, 8);
    if (!rows.length) {
        return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЖУРНАЛ", "EVENT LOG"))}</span></div><div class="mv-hint">${esc(T("Пока тихо.", "Quiet so far."))}</div>`;
    }
    return `<div class="nm-sec-h"><span class="mv-lbl">${esc(T("ЖУРНАЛ", "EVENT LOG"))}</span><span class="nm-sp"></span><span class="nm-dim">${esc(T("последние ", "last ") + rows.length)}</span></div>
      <div class="nm-log">${rows.map((e) => `<div class="nm-log-row ${esc(e.type)}"><span class="nm-log-t">${esc(fmtTime(e.t))}</span><span class="nm-log-x">${esc(e.text)}</span></div>`).join("")}</div>`;
}

// ---------------------------------------------------------------------------
//  Стили монитора
// ---------------------------------------------------------------------------
function injectMonitorStyles() {
    if (document.getElementById("neron-mv-monitor-styles")) return;
    const s = document.createElement("style");
    s.id = "neron-mv-monitor-styles";
    s.textContent = `
.nm-root{padding:8px 10px 6px}
.nm-inner{gap:7px}
.nm-sec-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.nm-sp{flex:1;min-width:4px}
.nm-dim{font-size:10px;line-height:1.35;color:var(--nt-muted,#8b90a0);overflow-wrap:anywhere}
.nm-ok{color:#7ee08a}.nm-warn{color:#ffd166}
.nm-proj-title{font-size:12px;font-weight:800;color:var(--nt-bright,#ffd166);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:55%}
.nm-proj{display:flex;align-items:center;gap:6px;min-width:0}
.nm-proj-sel{box-sizing:border-box;flex:1;min-width:80px;height:24px;padding:0 4px;font-size:11px;font-family:inherit;outline:none}
.nm-proj-sel option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
/* --- Сейчас / Now --- */
.nm-now{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--nt-line,#33363e);
  background:var(--nt-input,#23252b);min-width:0}
.nm-now.run{border-color:#3b6fb6;background:linear-gradient(180deg,#1f2c40,#1b2330)}
.nm-now.job{border-color:#7c5cd6;background:linear-gradient(180deg,#282140,#1e1c2c)}
.nm-now.idle{opacity:.92}
.nm-now.err{border-color:#a84545;background:#2a1717}
.nm-total{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:2px 2px 4px;border-bottom:1px dashed var(--nt-line,#33363e);margin-bottom:2px}
.nm-total-k{font-size:10px;font-weight:800;letter-spacing:.6px;color:var(--nt-muted,#8b90a0)}
.nm-total-v{font-size:22px;font-weight:900;line-height:1.05;color:var(--nt-bright,#ffd166);font-variant-numeric:tabular-nums}
.nm-total.run .nm-total-v{color:#8fb8ff}
.nm-now-top{display:flex;align-items:center;gap:7px;min-width:0}
.nm-ico{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;font-size:13px}
.nm-now-title{flex:1;min-width:0;font-size:13px;font-weight:800;color:var(--nt-text,#e6e8ee);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nm-pct{flex:none;font-size:14px;font-weight:800;color:var(--nt-bright,#ffd166);font-variant-numeric:tabular-nums}
.nm-detail{font-size:11px;line-height:1.45;color:var(--nt-text,#cfd2d8);overflow-wrap:anywhere;user-select:text}
.nm-meta{display:flex;gap:4px 10px;flex-wrap:wrap;font-size:10px;line-height:1.4;color:var(--nt-muted,#8b90a0);font-variant-numeric:tabular-nums}
.nm-subjob{font-size:10px;line-height:1.4;color:#b9a8f0;overflow-wrap:anywhere}
.nm-spin{width:13px;height:13px;border-radius:50%;border:2px solid rgba(255,255,255,.18);border-top-color:var(--nt-bright,#ffd166);display:inline-block;animation:nm-spin .8s linear infinite}
@keyframes nm-spin{to{transform:rotate(360deg)}}
.nm-bar{height:9px;border-radius:5px;background:var(--nt-panel,#1b1d23);border:1px solid var(--nt-line,#33363e);overflow:hidden;min-width:60px;position:relative}
.nm-bar.sm{height:6px;border-radius:3px}
.nm-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#3b6fb6,#7c5cd6);transition:width .35s ease;border-radius:inherit}
.nm-bar.vram>i{background:linear-gradient(90deg,#3b8fb6,#7c5cd6)}
.nm-bar.ram>i{background:linear-gradient(90deg,#2f8f7a,#3b8fb6)}
.nm-bar.indet>i{position:absolute;left:0;top:0;animation:nm-indet 1.25s ease-in-out infinite}
@keyframes nm-indet{0%{left:-35%;width:35%}50%{left:30%;width:45%}100%{left:100%;width:35%}}
/* --- Этапы / Stages --- */
.nm-stages{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;min-width:0}
.nm-stage{display:flex;flex-direction:column;gap:3px;min-width:0;padding:5px 6px;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b)}
.nm-stage.run{border-color:#3b6fb6;background:#1f2c40}
.nm-stage.ok{border-color:#2f6b3a}
.nm-stage.warn{border-color:#6b5a2a}
.nm-stage.err{border-color:#7a3a3a;background:#2a1717}
.nm-stage.dim{opacity:.62}
.nm-stage-top{display:flex;align-items:center;gap:4px;min-width:0}
.nm-stage-top b{font-size:10px;font-weight:800;color:var(--nt-text,#e6e8ee);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nm-dot{flex:none;width:6px;height:6px;border-radius:50%;background:#555b6b}
.nm-stage.ok .nm-dot{background:#57c96a}.nm-stage.warn .nm-dot{background:#e0b040}.nm-stage.err .nm-dot{background:#e05a5a}
.nm-stage.run .nm-dot{background:#5b9bff;animation:nm-pulse 1s ease-in-out infinite}
@keyframes nm-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.75)}}
.nm-stage-state{font-size:10px;font-weight:700;color:var(--nt-muted2,#9aa0ae);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nm-stage.ok .nm-stage-state{color:#7ee08a}.nm-stage.warn .nm-stage-state{color:#ffd166}.nm-stage.err .nm-stage-state{color:#ff9a9a}.nm-stage.run .nm-stage-state{color:#fff}
.nm-stage-sub{font-size:9px;line-height:1.3;color:var(--nt-muted,#8b90a0);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* --- Загружено / Loaded --- */
.nm-loaded{display:flex;flex-direction:column;gap:3px;min-width:0;padding:6px 8px;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b)}
.nm-hero{font-size:10px;color:var(--nt-muted2,#9aa0ae);padding-bottom:2px;border-bottom:1px dashed var(--nt-line,#33363e);margin-bottom:2px}
.nm-row{display:flex;align-items:baseline;gap:5px;min-width:0;font-size:11px;line-height:1.42}
.nm-row-ic{flex:none;width:11px;text-align:center;font-weight:800}
.nm-row-k{flex:none;width:78px;font-size:10px;font-weight:700;color:var(--nt-muted,#8b90a0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nm-row-v{flex:none;max-width:42%;font-weight:700;color:var(--nt-text,#e6e8ee);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nm-row-s{flex:1;min-width:0;color:var(--nt-muted2,#9aa0ae);font-size:10.5px;overflow-wrap:anywhere}
.nm-fmt{display:inline-block;margin:0 4px 2px 0;padding:1px 6px;border-radius:8px;font-size:10px;font-weight:700;border:1px solid var(--nt-line,#33363e);background:var(--nt-panel,#1b1d23);color:var(--nt-muted2,#9aa0ae);white-space:nowrap}
.nm-fmt.ok{color:#7ee08a;border-color:#2f6b3a;background:#16281c}
.nm-fmt.warn{color:#ffd166;border-color:#6b5a2a;background:#282214}
.nm-fmt.off{opacity:.45;text-decoration:line-through}
/* --- Система / System --- */
.nm-sys{display:flex;flex-direction:column;gap:5px;min-width:0;padding:6px 8px;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b)}
.nm-sys-row{display:flex;align-items:center;gap:6px;min-width:0}
.nm-sys-k{flex:none;width:30px;font-size:9px;font-weight:800;letter-spacing:.4px;color:var(--nt-muted,#8b90a0)}
.nm-sys-v{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.nm-bar.cpu>i{background:linear-gradient(90deg,#25a37a,#f0b429)}
.nm-sys2{display:flex;flex-direction:column;gap:6px;min-width:0}
.nm-sys2-item{display:flex;flex-direction:column;gap:5px;padding:7px 8px;border-radius:8px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b);min-width:0}
.nm-sys2-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.nm-sys2-name{font-size:11px;font-weight:800;color:var(--nt-text,#e6e8ee);margin-right:auto;white-space:nowrap}
.nm-sys2-metrics{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.nm-metric{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:8px;border:1px solid var(--nt-line,#33363e);background:#12141b;font-size:10.5px;font-weight:800;line-height:1.5;color:var(--nt-text,#e6e8ee);white-space:nowrap}
.nm-metric.off{color:var(--nt-muted,#8b90a0);font-weight:700}
.nm-sys2-body{display:flex;flex-direction:column;gap:4px;min-width:0}
.nm-sys2-sub{font-size:10px;line-height:1.35;color:var(--nt-muted,#8b90a0);overflow-wrap:anywhere}
.nm-sys2-queue{font-size:10px;color:var(--nt-muted2,#9aa0ae);text-align:center;padding-top:1px}
.nm-expert{font-size:10px;line-height:1.45;color:var(--nt-muted,#8b90a0);border-top:1px dashed var(--nt-line,#33363e);padding-top:4px;overflow-wrap:anywhere;user-select:text}
/* --- Журнал / Log --- */
.nm-log{display:flex;flex-direction:column;gap:1px;min-width:0;max-height:112px;overflow:auto}
.nm-log-row{display:flex;gap:6px;font-size:10.5px;line-height:1.45;min-width:0}
.nm-log-t{flex:none;color:var(--nt-muted,#8b90a0);font-variant-numeric:tabular-nums}
.nm-log-x{flex:1;min-width:0;color:var(--nt-text,#cfd2d8);overflow-wrap:anywhere}
.nm-log-row.ok .nm-log-x{color:#8fe09a}.nm-log-row.err .nm-log-x{color:#ff9a9a}
.nm-log-row.warn .nm-log-x{color:#ffd166}.nm-log-row.start .nm-log-x{color:#8fb8ff;font-weight:700}
.nm-log-row.step .nm-log-x{color:#b9a8f0}
.nm-plainlog{display:flex;flex-direction:column;gap:1px;min-width:0;padding:5px 7px;border-radius:6px;border:1px solid var(--nt-line,#33363e);background:var(--nt-input,#23252b);max-height:150px;overflow:auto}
.nm-logwin{display:flex;flex-direction:column;gap:4px;min-width:0;padding:6px;border-radius:6px;border:1px solid #7c5cd6;background:#15131f}
.nm-logwin-h{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:10.5px;color:var(--nt-text,#e6e8ee)}
.nm-rawlog{max-height:240px;overflow:auto;font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:9.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word;padding:5px 7px;border-radius:4px;background:#0d0c16;color:#cfd2d8;user-select:text;border:1px solid var(--nt-line,#33363e)}
`;
    document.head.appendChild(s);
}

// ---------------------------------------------------------------------------
//  Экземпляр ноды
// ---------------------------------------------------------------------------
function mountMonitor(node) {
    injectMVStyles();
    injectMonitorStyles();
    node.properties = node.properties || {};
    if (typeof node.properties.monitor_slug !== "string") node.properties.monitor_slug = "";
    let expert = !!node.properties.monitor_expert;

    const root = el("div", "mv-root nm-root");
    const inner = el("div", "mv-inner nm-inner");
    root.appendChild(inner);

    // ----- шапка (статичная, тексты обновляются в paint) -----
    const top = el("div", "mv-top");
    const titleEl = el("span", "mv-title", "");
    const chip = el("span", "mv-chip", "");
    top.appendChild(titleEl);
    top.appendChild(chip);
    top.appendChild(el("span", "mv-sp"));
    const expBtn = el("button", "mv-btn exp" + (expert ? " on" : ""), "⚙ " + T("Эксперт", "Expert"));
    expBtn.type = "button";
    top.appendChild(expBtn);
    const langSeg = langSwitcher();
    top.appendChild(langSeg);
    inner.appendChild(top);

    const bodyEl = el("div", "mv-body");
    inner.appendChild(bodyEl);

    const hr = makeHelpReset({
        helpRu: HELP_RU, helpEn: HELP_EN,
        titleRu: "🛰 Монитор процессов", titleEn: "🛰 Process Monitor",
        resetTitleRu: "Очистить журнал и вернуть проект «авто»", resetTitleEn: "Clear the log and switch the project back to auto",
        onReset: () => {
            node.properties.monitor_slug = "";
            expert = false; node.properties.monitor_expert = false;
            expBtn.classList.remove("on");
            LIVE.log.length = 0;
            ctl.prevServer = null;
            ctl.paint();
            ctl.poll();
        },
    });
    inner.appendChild(hr);

    let alive = true;
    let sizer = null;
    let pollTimer = null;
    let pollBusy = false;

    const updateHeader = () => {
        titleEl.textContent = "🛰 " + T("МОНИТОР ПРОЦЕССОВ", "PROCESS MONITOR");
        expBtn.textContent = "⚙ " + T("Эксперт", "Expert");
        expBtn.classList.toggle("on", expert);
        const btns = langSeg.querySelectorAll("button");
        if (btns.length >= 2) {
            btns[0].classList.toggle("on", LANG.cur !== "en");
            btns[1].classList.toggle("on", LANG.cur === "en");
        }
        langSeg.title = T("Язык интерфейса", "Interface language");
        const srv = ctl.server;
        if (ctl.serverErr) { chip.textContent = "⚠ " + T("нет связи", "offline"); chip.className = "mv-chip bad"; }
        else if (!srv) { chip.textContent = "… " + T("подключение", "connecting"); chip.className = "mv-chip"; }
        else if (srv.active) { chip.textContent = "● " + T("идёт работа", "busy"); chip.className = "mv-chip warn"; }
        else { chip.textContent = "● " + T("на связи", "online"); chip.className = "mv-chip ok"; }
        chip.title = T("Связь с сервером ComfyUI и активность задач", "Connection to the ComfyUI server and job activity");
    };

    const ctl = {
        node, alive: true, server: null, serverErr: "", prevServer: null,
        get expert() { return expert; },
        paint() {
            if (!alive) return;
            updateHeader();
            const srv = ctl.server;
            const sel = String(node.properties.monitor_slug || "");
            const gslug = _graphProjectSlug(ctl);
            const projects = (srv && Array.isArray(srv.projects)) ? srv.projects : [];
            const autoLbl = gslug
                ? `— ${T("по графу", "from graph")}: ${gslug} —`
                : `— ${T("по графу: проект не выбран", "from graph: no project")} —`;
            let opts = `<option value="">${esc(autoLbl)}</option>`;
            let hasSel = false;
            for (const p of projects) {
                const slug = String(p.slug || "");
                if (slug === sel) hasSel = true;
                const mark = p.active ? "● " : "";
                const stages = (p.active_stages || []).join(", ");
                opts += `<option value="${esc(slug)}"${slug === sel ? " selected" : ""}>${mark}${esc(p.title || slug)} (${esc(slug)})${stages ? " — " + esc(stages) : ""}</option>`;
            }
            if (sel && !hasSel) opts += `<option value="${esc(sel)}" selected>${esc(sel)}</option>`;
            const gvTop = graphView(ctl);
            const graphOnly = gvTop.nodes.length > 0 && gvTop.pipeId && gvTop.pipeId !== "mv";
            const projRow = graphOnly
                ? `<div class="nm-proj"><span class="mv-lbl">${esc(T("ПРОЦЕСС", "PROCESS"))}</span><span class="nm-proj-title">${esc(gvTop.engine)}</span><span class="nm-sp"></span><span class="nm-dim">${esc(T("определено по графу (без проводов)", "detected from graph (no wires)"))}</span></div>`
                : `<div class="nm-proj"><span class="mv-lbl">${esc(T("ПРОЕКТ", "PROJECT"))}</span><select class="mv-sel nm-proj-sel" title="${esc(T("Какой проект показывать", "Which project to show"))}">${opts}</select></div>`;
            bodyEl.innerHTML =
                projRow + nowCardHtml(ctl) + pipelineHtml(ctl) + loadedHtml(ctl) + systemHtml(ctl) + plainLogHtml(ctl) + logHtml();
            if (LIVE.rawLogOpen) {
                try { const rl = bodyEl.querySelector(".nm-rawlog"); if (rl) rl.scrollTop = rl.scrollHeight; } catch (e) { /* ок */ }
            }
        },
        async poll() {
            if (!alive || pollBusy) return;
            pollBusy = true;
            try {
                const manual = String(node.properties.monitor_slug || "").trim();
                const gslug = _graphProjectSlug(ctl);
                const slug = manual || gslug;
                const monUrl = slug
                    ? MV_API + "/monitor?slug=" + encodeURIComponent(slug)
                    : MV_API + "/monitor?graph_only=1";
                const [monRes, sysRes, qRes] = await Promise.allSettled([
                    mvGet(monUrl),
                    api.fetchApi("/system_stats").then((r) => (r && r.ok ? r.json() : null)),
                    api.fetchApi("/queue").then((r) => (r && r.ok ? r.json() : null)),
                ]);
                if (!alive) return;
                if (monRes.status === "fulfilled" && monRes.value) {
                    const cur = monRes.value;
                    reconcileServer(ctl.prevServer, cur);
                    syncServerComfy(cur.comfy, ctl);
                    ctl.prevServer = cur;
                    ctl.server = cur;
                    ctl.serverErr = "";
                } else {
                    ctl.serverErr = String((monRes.reason && monRes.reason.message) || monRes.reason || "error");
                }
                if (sysRes.status === "fulfilled" && sysRes.value) LIVE.sys = sysRes.value;
                if (qRes.status === "fulfilled" && qRes.value) handleQueue(qRes.value);
                refreshServerLog(false);
            } catch (e) {
                ctl.serverErr = String((e && e.message) || e);
            } finally {
                pollBusy = false;
                if (alive) ctl.paint();
            }
        },
        dispose() {
            alive = false; ctl.alive = false;
            if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
            LIVE.nodes.delete(ctl);
            LANG.listeners.delete(onLang);
            stopClockIfIdle();
        },
    };

    const onLang = () => { if (alive) ctl.paint(); };
    LANG.listeners.add(onLang);

    // события ввода (select) — делегируем
    inner.addEventListener("change", (e) => {
        const t = e.target;
        if (t && t.classList && t.classList.contains("nm-proj-sel")) {
            node.properties.monitor_slug = t.value || "";
            ctl.prevServer = null;
            ctl.poll();
        }
    });
    for (const ev of ["pointerdown", "mousedown", "dblclick"]) {
        inner.addEventListener(ev, (e) => {
            if (e.target && e.target.closest && e.target.closest("select, button, .nhr")) e.stopPropagation();
        });
    }
    inner.addEventListener("click", (e) => {
        const t = e.target && e.target.closest ? e.target.closest("[data-nm-action]") : null;
        if (!t) return;
        const a = t.getAttribute("data-nm-action");
        if (a === "log-toggle") {
            LIVE.rawLogOpen = !LIVE.rawLogOpen;
            if (LIVE.rawLogOpen) refreshServerLog(true).then(() => { try { paintAll(); } catch (err) { /* ок */ } });
            paintAll();
        } else if (a === "log-refresh") {
            refreshServerLog(true).then(() => { try { paintAll(); } catch (err) { /* ок */ } });
        } else if (a === "log-copy") {
            const S = LIVE.srvLog || {};
            let text = "";
            try {
                const sel = window.getSelection ? window.getSelection() : null;
                if (sel && !sel.isCollapsed && String(sel).trim()) {
                    const an = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
                    if (an && an.closest && an.closest(".nm-rawlog")) text = String(sel);
                }
            } catch (err) { /* ок */ }
            const allLines = (S.lines || []).slice(-250);
            if (!text) text = allLines.join("\n");
            if (!text.trim()) {
                LIVE.logCopyAt = nowMs(); LIVE.logCopyOk = false; LIVE.logCopyMsg = T("Лог пуст — копировать нечего", "Log is empty — nothing to copy");
                paintAll();
            } else {
                _copyTextToClipboard(text).then((ok) => {
                    LIVE.logCopyAt = nowMs(); LIVE.logCopyOk = !!ok;
                    const nLines = text.split(/\r?\n/).length;
                    LIVE.logCopyMsg = ok ? (T("Скопировано в буфер: ", "Copied to clipboard: ") + nLines + " " + T("строк", "lines"))
                        : T("Не удалось скопировать автоматически — выдели текст мышкой и нажми Ctrl+C", "Auto-copy failed — select the text and press Ctrl+C");
                    try { paintAll(); } catch (err) { /* ок */ }
                    setTimeout(() => { try { paintAll(); } catch (err) { /* ок */ } }, 3600);
                });
            }
        }
        e.stopPropagation();
    });
    expBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    expBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        expert = !expert;
        node.properties.monitor_expert = expert;
        ctl.paint();
    });

    hookEvents();
    LIVE.nodes.add(ctl);
    ensureClock();

    // ----- DOM-виджет -----
    const dom = addStudioWidget(node, "neron_mv_monitor", "neron_mv_monitor", root, { serialize: false, hideOnZoom: false });
    // монитор — фиксированная высота с прокруткой; пользователь может растянуть (правый клик → авто-размер)
    if (node.properties.neron_manual_size !== true) {
        node.properties.neron_manual_size = true;
        node.properties.neron_panel_h = Math.max(520, Number(node.properties.neron_panel_h) || 590);
    }
    sizer = makeUserSized(node, dom, root, { minH: 320, autoH: () => 590 });
    if (!node.size || !node.size[0] || node.size[0] < 480) {
        node.setSize([520, Math.max(640, Number(node.size && node.size[1]) || 0)]);
    }
    setTimeout(() => { try { sizer.fit(); } catch (e) { /* ок */ } ctl.paint(); }, 80);

    // ----- жизненный цикл -----
    node.neronReload = () => {
        if (!alive) return;
        expert = !!node.properties.monitor_expert;
        ctl.prevServer = null;
        ctl.paint();
        ctl.poll();
    };
    node.neronDispose = () => {
        try { ctl.dispose(); } catch (e) { /* ок */ }
    };

    ctl.paint();
    ctl.poll();
    pollTimer = setInterval(() => ctl.poll(), 1600);
    return ctl;
}

app.registerExtension({
    name: "Neron.MusicVideo.Monitor",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "NeronMusicMonitor") return;
        const origCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated ? origCreated.apply(this, arguments) : undefined;
            try { this.__monCtl = mountMonitor(this); } catch (e) { console.error("[Neron MV Monitor] mount:", e); }
            return r;
        };
        const origConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = origConfigure ? origConfigure.apply(this, arguments) : undefined;
            const self = this;
            setTimeout(() => {
                try { self.neronReload?.(); } catch (e) { /* ок */ }
            }, 0);
            return r;
        };
        const origRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            try { this.neronDispose?.(); } catch (e) { /* ок */ }
            return origRemoved ? origRemoved.apply(this, arguments) : undefined;
        };
    },
});
