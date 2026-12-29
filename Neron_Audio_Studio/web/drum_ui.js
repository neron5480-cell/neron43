import { addStudioWidget, FOOTER_H } from "./neron_common.js";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { neronTap, createProjectBar, makeHelpReset, makeUserSized, T, LANG, langSwitcher, relocalize } from "./neron_common.js";

// ============================================================================
//  Neron Drum Machine - интерфейс
//  * Библиотека звуков: папка input/Neron_Drums/<кит> (по умолчанию default).
//    Кладите туда скачанные паки с любыми вложенными папками.
//  * У каждой дорожки свои: название, цвет, папка с сэмплами, звук, громкость, баланс.
//  * Звук играет прямо в браузере, кнопка Queue для прослушивания не нужна.
// ============================================================================

const STEPS = 16;          // шагов в одном такте
const MIN_BARS = 1;
const MAX_BARS = 8;
const TOTAL = MAX_BARS * STEPS;
const DEFAULT_VOL = 0.8;
const DEFAULT_BPM = 90;
const BPM_MIN = 40;
const BPM_MAX = 300;
const MAX_TRACKS = 24;
const BASE_NODE_HEIGHT = 160;
const panelHeightFor = (rows) => 146 + 28 * rows;

const zeros = () => new Array(TOTAL).fill(0);

// Известные названия папок: для них свой цвет и стартовый рисунок.
const KNOWN = {
    KICKS:       { color: "#ff5a5f", steps: [1,0,0,0, 1,0,0,0, 1,0,0,0, 1,0,0,0] },
    HIHATS:      { color: "#ffd166", steps: [1,0,1,0, 1,0,1,0, 1,0,1,0, 1,0,1,0] },
    OPENHIHATS:  { color: "#f4a261" },
    PERCS:       { color: "#06d6a0" },
    SHAKERS:     { color: "#4cc9f0" },
    TAMBOURINES: { color: "#b388ff" },
    TOMS:        { color: "#ff8fab" },
};
const PALETTE = ["#ff9f43", "#54a0ff", "#1dd1a1", "#feca57", "#ff6b81", "#48dbfb", "#c8d6e5", "#ee5253", "#10ac84", "#a29bfe"];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// тексты кнопок «играть / стоп» — их ищет вкладка «Музыка» / play & stop captions, looked up by the Music tabs
const DRUM_PLAY_TXT = { get play() { return T("▶ ИГРАТЬ", "▶ PLAY"); }, get stop() { return T("■ СТОП", "■ STOP"); } };

function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

// "ＨＩＨＡＴＳ", "H I H A T S", "hihats" -> "HIHATS" (для сравнения)
function normKey(name) {
    return String(name).normalize("NFKC").toUpperCase().replace(/\s+/g, "");
}

// Красивое имя для подписи (реальное имя папки не меняется)
function displayName(name) {
    const n = String(name).normalize("NFKC").trim();
    return n.split(/ {2,}/).map((w) => (/^\S( \S)+$/.test(w) ? w.replace(/ /g, "") : w)).join(" ");
}

// "Packs/808/Kicks" -> "Packs / 808 / Kicks"
function prettyPath(path) {
    return String(path).split("/").map(displayName).join(" / ");
}

function lastPart(path) {
    const parts = String(path).split("/");
    return displayName(parts[parts.length - 1]);
}

function knownFor(folder) {
    const parts = String(folder).split("/");
    return KNOWN[normKey(parts[parts.length - 1])];
}

function defaultSteps(folder) {
    const k = knownFor(folder);
    return k && k.steps ? Array.from({ length: TOTAL }, (_, i) => k.steps[i % STEPS]) : zeros();
}

function colorFor(folder, index) {
    const k = knownFor(folder);
    return k ? k.color : PALETTE[index % PALETTE.length];
}

const isHex = (c) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);

function injectStyles() {
    if (document.getElementById("neron-drum-styles2")) return;
    const s = document.createElement("style");
    s.id = "neron-drum-styles2";
    s.textContent = `
.neron-root{box-sizing:border-box;width:100%;padding:8px 10px;background:#17181c;border-radius:8px;
  font-family:"Segoe UI",Arial,sans-serif;color:var(--nt-text,#cfd2d8);user-select:none;display:flex;flex-direction:column;
  gap:4px;overflow:hidden}
.neron-rows{display:flex;flex-direction:column;gap:4px;flex:none}
.neron-row{display:grid;grid-template-columns:150px 112px 100px 56px 56px repeat(16,minmax(0,1fr));column-gap:4px;
  align-items:center;height:24px;flex:none}
.neron-root.nas-basic .neron-row{grid-template-columns:130px 68px repeat(16,minmax(0,1fr))}
.neron-root.nas-basic .neron-row>:is(:nth-child(2),:nth-child(3),:nth-child(5)),
.neron-root.nas-basic :is(.neron-rm,.neron-color,.nas-advanced){display:none!important}
.neron-head{height:14px;font-size:9px;color:#7d8290;letter-spacing:.5px}
.neron-head div{overflow:hidden;white-space:nowrap}
.neron-labelbox{display:flex;align-items:center;gap:4px;min-width:0}
.neron-rm{width:16px;height:16px;flex:none;border:none;border-radius:4px;background:#2b2e36;color:var(--nt-muted2,#9aa0ae);
  font-size:13px;line-height:16px;padding:0;cursor:pointer}
.neron-rm:hover{background:#b3414a;color:#fff}
.neron-color{width:18px;height:18px;flex:none;padding:0;border:none;border-radius:4px;background:none;cursor:pointer}
.neron-color::-webkit-color-swatch-wrapper{padding:0}
.neron-color::-webkit-color-swatch{border:1px solid #444;border-radius:4px}
.neron-name{flex:1;min-width:0;height:20px;box-sizing:border-box;background:transparent;border:1px solid transparent;
  border-radius:4px;font-size:10px;font-weight:700;letter-spacing:.3px;padding:0 3px;outline:none;color:var(--c)}
.neron-name:hover{border-color:var(--nt-line,#33363e)}
.neron-name:focus{border-color:#4a4f5c;background:var(--nt-card2,#1f2228)}
.neron-sample{width:100%;height:22px;box-sizing:border-box;font-size:10px;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);
  border:1px solid var(--nt-line,#33363e);border-radius:4px;padding:0 2px;outline:none;min-width:0}
.neron-sample option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
.neron-range{width:100%;height:14px;margin:0;padding:0;accent-color:var(--c);cursor:pointer}
.neron-cell{height:22px;box-sizing:border-box;border-radius:4px;background:var(--nt-row2,#272a31);border:1px solid #343841;cursor:pointer}
.neron-cell.grp{background:#2f333b}
.neron-cell:hover{border-color:#5a5f6b}
.neron-cell.on{background:var(--c);border-color:var(--c);box-shadow:0 0 5px var(--c)}
.neron-cell.play{outline:2px solid rgba(255,255,255,.65);outline-offset:-2px}
.neron-barsrow{display:flex;align-items:center;gap:6px;height:24px;flex:none}
.neron-lbl2{width:108px;flex:none;font-size:11px;font-weight:700;color:#54a0ff;letter-spacing:.5px}
.neron-tabs{display:flex;gap:4px;flex:none}
.neron-tab{min-width:26px;height:22px;box-sizing:border-box;padding:0 6px;border:1px solid #343841;border-radius:5px;
  background:var(--nt-row2,#272a31);color:var(--nt-muted2,#9aa0ae);font-size:11px;font-weight:700;cursor:pointer;position:relative}
.neron-tab:hover{border-color:#5a5f6b;color:#fff}
.neron-tab.sel{background:#54a0ff;border-color:#54a0ff;color:#10151c}
.neron-tab.playing::after{content:"";position:absolute;left:4px;right:4px;bottom:2px;height:2px;background:#fff;border-radius:1px}
.neron-bpm{display:flex;align-items:center;gap:8px;height:24px;flex:none}
.neron-bpm-label{width:108px;flex:none;font-size:11px;font-weight:700;color:#ff9f43;letter-spacing:.5px;cursor:pointer}
.neron-bpm-slider{flex:1;min-width:0;height:16px;margin:0;accent-color:#ff9f43;cursor:pointer}
.neron-num{width:56px;height:22px;box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);border:1px solid var(--nt-line,#33363e);
  border-radius:4px;font-size:11px;text-align:center;outline:none}
.neron-bar{display:flex;align-items:center;gap:6px;height:28px;margin-top:2px;flex:none}
.neron-btn{height:24px;padding:0 10px;border:none;border-radius:5px;color:#fff;font-size:11px;font-weight:700;
  cursor:pointer;flex:none;line-height:24px}
.neron-btn:hover{filter:brightness(1.15)}
.neron-small{height:22px;padding:0 8px;line-height:22px;font-size:10px}
.neron-status{flex:1;min-width:0;font-size:10px;color:var(--nt-muted,#8b90a0);white-space:nowrap;overflow:hidden;
  text-overflow:ellipsis;text-align:right}
.neron-status.err{color:#ff8a80}
.neron-addform{display:none;flex:1;min-width:0;align-items:center;gap:6px}
.neron-bar.adding .neron-addform{display:flex}
.neron-bar.adding .neron-status{display:none}
.neron-addform input[type=text]{flex:1;min-width:60px;height:22px;box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);
  border:1px solid #6b4fb3;border-radius:4px;font-size:11px;padding:0 6px;outline:none}
.neron-addform select{width:190px;flex:none;height:22px;box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);
  border:1px solid #6b4fb3;border-radius:4px;font-size:11px;outline:none}
.neron-addform select option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
`;
    document.head.appendChild(s);
}

// ----------------------------------------------------------------------------
//  Звуковой движок (общий для всех нод)
// ----------------------------------------------------------------------------

let sharedCtx = null;
const bufferPromises = new Map();
const bufferReady = new Map();

// один звуковой движок на всю страницу (общий для всех нод Neron)
function getCtx() {
    if (!sharedCtx) {
        if (!window.__nasAudioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            window.__nasAudioCtx = new AC();
        }
        sharedCtx = window.__nasAudioCtx;
    }
    return sharedCtx;
}

function toStereo(ctx, buf) {
    const out = ctx.createBuffer(2, buf.length, buf.sampleRate);
    const left = buf.getChannelData(0);
    const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;
    out.copyToChannel(left, 0);
    out.copyToChannel(right, 1);
    return out;
}

function bufferKey(kit, folder, file) {
    return `${kit}|${folder}|${file}`;
}

function loadBuffer(kit, folder, file) {
    const key = bufferKey(kit, folder, file);
    if (bufferPromises.has(key)) return bufferPromises.get(key);

    const promise = (async () => {
        try {
            const url = `/neron_audio/get_sample?kit=${encodeURIComponent(kit)}&inst=${encodeURIComponent(folder)}&file=${encodeURIComponent(file)}`;
            const res = await api.fetchApi(url, { cache: "no-store" });
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.arrayBuffer();
            const ctx = getCtx();
            const decoded = await ctx.decodeAudioData(data);
            const stereo = toStereo(ctx, decoded);
            bufferReady.set(key, stereo);
            return stereo;
        } catch (e) {
            console.warn(T("[Neron] Не удалось загрузить сэмпл:", "[Neron] Failed to load sample:"), folder, file, e);
            return null;
        }
    })();

    bufferPromises.set(key, promise);
    promise.then((b) => { if (!b) bufferPromises.delete(key); });
    return promise;
}

function buildTrackChain(ctx, master) {
    // сэмпл -> разделение на L/R -> баланс -> громкость -> общий выход
    const input = ctx.createGain();
    input.channelCount = 2;
    input.channelCountMode = "explicit";
    input.channelInterpretation = "speakers";

    const split = ctx.createChannelSplitter(2);
    const gl = ctx.createGain();
    const gr = ctx.createGain();
    const merge = ctx.createChannelMerger(2);
    const vol = ctx.createGain();

    input.connect(split);
    split.connect(gl, 0);
    split.connect(gr, 1);
    gl.connect(merge, 0, 0);
    gr.connect(merge, 0, 1);
    merge.connect(vol);
    vol.connect(master);

    return { input, gl, gr, vol };
}

// ----------------------------------------------------------------------------
//  Интерфейс ноды
// ----------------------------------------------------------------------------

function setupNeronUI(node, host) {
    injectStyles();

    const getWidget = (name) => (node.widgets || []).find((x) => x.name === name);

    function hideWidget(w) {
        if (!w) return;
        w.type = "hidden";
        w.hidden = true;
        w.computeSize = () => [0, -4];
    }

    const patternWidget = getWidget("pattern_json");
    const bpmWidget = getWidget("bpm");
    hideWidget(patternWidget);
    hideWidget(bpmWidget); // вместо числа - ползунок в панели ниже

    // tracks: список { id, name, color, folder, sample, steps, vol, pan }
    const state = { tracks: [], bars: 1, auto: false, seeded: false };
    let uid = 1;
    let page = 0;           // какой такт показан сейчас
    let playPage = -1;      // в каком такте сейчас играет
    let playGlobal = -1;    // номер шага, который играет сейчас
    let follow = true;      // переключать страницу вслед за игрой
    let autoTimer = null;
    const ui = new Map();   // id дорожки -> элементы строки
    let kitInfo = { ok: false, instruments: {}, searched: [] };
    let lastSig = "";
    let panelH = panelHeightFor(0);
    let audio = null;
    let playing = false;
    let starting = false;
    let timer = null;
    let raf = null;
    let pollTimer = null;
    let bpmTimer = null;
    let nextTime = 0;
    let stepIndex = 0;
    let lastCol = -1;
    let loadToken = 0;
    const queue = [];
    const sources = new Set();

    // ---------- данные ----------

    function currentKit() {
        const v = getWidget("kit_name")?.value;
        const s = (v === undefined || v === null) ? "" : String(v).trim();
        return s === "" ? "default" : s;
    }

    function getBpm() {
        const v = Number(bpmWidget?.value);
        return clamp(Number.isFinite(v) && v > 0 ? v : DEFAULT_BPM, BPM_MIN, BPM_MAX);
    }

    function allFolders() {
        return kitInfo.ok && kitInfo.instruments ? Object.keys(kitInfo.instruments) : [];
    }

    function filesOf(folder) {
        return (kitInfo.instruments && kitInfo.instruments[folder]) || [];
    }

    function makeTrack(folder, name, color, steps) {
        const files = filesOf(folder);
        return {
            id: uid++, name: name || lastPart(folder), color, folder,
            sample: files.length ? files[0] : "", steps: steps || zeros(), vol: DEFAULT_VOL, pan: 0,
        };
    }

    function cleanTrack(raw, i) {
        if (Array.isArray(raw)) raw = { steps: raw };
        if (!raw || typeof raw !== "object" || typeof raw.folder !== "string" || !raw.folder) return null;
        const folder = raw.folder;
        const t = {
            id: uid++, folder,
            name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 40) : lastPart(folder),
            color: isHex(raw.color) ? raw.color : colorFor(folder, i),
            sample: typeof raw.sample === "string" ? raw.sample : "",
            steps: defaultSteps(folder), vol: DEFAULT_VOL, pan: 0,
        };
        if (Array.isArray(raw.steps)) t.steps = Array.from({ length: TOTAL }, (_, k) => (raw.steps[k] ? 1 : 0));
        if (typeof raw.vol === "number") t.vol = clamp(raw.vol, 0, 1);
        if (typeof raw.pan === "number") t.pan = clamp(raw.pan, -1, 1);
        return t;
    }

    // Понимает новый формат (список) и старый (словарь: папка -> дорожка)
    function loadState(value) {
        const tracks = [];
        let bars = null;
        let longest = STEPS;
        let auto = false;
        let seeded = false;
        try {
            const raw = JSON.parse(value);
            if (raw && typeof raw.bars === "number") bars = raw.bars;
            if (raw && raw.auto) auto = true;
            if (raw && raw.seeded) seeded = true;
            const src = raw && (Array.isArray(raw.tracks) || (raw.tracks && typeof raw.tracks === "object")) ? raw.tracks : raw;
            if (Array.isArray(src)) {
                src.forEach((t, i) => {
                    const c = cleanTrack(t, i);
                    if (c) tracks.push(c);
                    if (t && Array.isArray(t.steps)) longest = Math.max(longest, t.steps.length);
                });
            } else if (src && typeof src === "object") {
                let i = 0;
                for (const folder of Object.keys(src)) {
                    let t = src[folder];
                    if (Array.isArray(t)) t = { steps: t };
                    if (!t || typeof t !== "object" || t.hidden) continue;
                    if (Array.isArray(t.steps)) longest = Math.max(longest, t.steps.length);
                    const c = cleanTrack({ ...t, folder, name: displayName(folder) }, i);
                    if (c) { tracks.push(c); i++; }
                }
            }
        } catch (e) { /* оставляем пустое состояние */ }
        state.tracks = tracks.slice(0, MAX_TRACKS);
        state.auto = auto;
        state.seeded = seeded || tracks.length > 0;
        state.bars = clamp(Math.round(bars !== null ? bars : Math.ceil(longest / STEPS)), MIN_BARS, MAX_BARS);
        if (page >= state.bars) page = state.bars - 1;
    }

    function buildJson() {
        return JSON.stringify({
            version: 4, bars: state.bars, auto: state.auto, seeded: state.seeded,
            tracks: state.tracks.map((t) => ({
                name: t.name, color: t.color, folder: t.folder, sample: t.sample, steps: t.steps, vol: t.vol, pan: t.pan,
            })),
        });
    }

    function saveState() {
        if (!patternWidget) return;
        patternWidget.value = buildJson();
        if (typeof patternWidget.callback === "function") {
            try { patternWidget.callback(patternWidget.value); } catch (e) { /* не страшно */ }
        }
        clearTimeout(autoTimer);
        if (state.auto) {
            autoTimer = setTimeout(() => { renderToFile(true); }, 1500);
        }
    }

    function freeColor() {
        const used = new Set(state.tracks.map((t) => t.color.toLowerCase()));
        return PALETTE.find((c) => !used.has(c.toLowerCase())) || PALETTE[state.tracks.length % PALETTE.length];
    }

    // Первый запуск: по дорожке на каждую папку первого уровня, где есть звуки
    function seedTracks(withPattern) {
        if (state.seeded || !kitInfo.ok) return false;
        const top = allFolders().filter((f) => !f.includes("/") && filesOf(f).length);
        if (!top.length) return false;
        top.slice(0, MAX_TRACKS).forEach((f, i) => {
            state.tracks.push(makeTrack(f, lastPart(f), colorFor(f, i), withPattern ? defaultSteps(f) : zeros()));
        });
        state.seeded = true;
        return true;
    }

    function fixSamples() {
        let changed = false;
        if (!kitInfo.ok) return changed;
        for (const t of state.tracks) {
            const files = filesOf(t.folder);
            if (files.length && !files.includes(t.sample)) {
                t.sample = files[0];
                changed = true;
            }
        }
        return changed;
    }

    // ---------- каркас панели ----------

    const root = el("div", "neron-root");

    // Проекты: сохранить / открыть (файл проекта, как во FL Studio)
    const autoLabel = el("label", "nc-check");
    autoLabel.title = T("Сам сохранять WAV через 1.5 сек после каждой правки", "Auto-save WAV 1.5 s after every change");
    const autoChk = el("input");
    autoChk.type = "checkbox";
    autoLabel.appendChild(autoChk);
    autoLabel.appendChild(document.createTextNode(T("АВТО WAV", "AUTO WAV")));

    const projBar = createProjectBar({
        kind: "drum",
        getData: () => ({ kit: currentKit(), bpm: getBpm(), pattern: JSON.parse(buildJson()) }),
        setData: (d) => applyProject(d),
        onNew: () => newProject(),
        setStatus: (t, e) => setStatus(t, e),
        extra: autoLabel,
    });
    root.appendChild(projBar.root);

    // BPM: ползунок + число
    const bpmRow = el("div", "neron-bpm");
    const bpmLabel = el("span", "neron-bpm-label", "BPM");
    bpmLabel.title = T("Темп. Двойной клик - вернуть 90", "Tempo. Double-click - back to 90");
    const bpmSlider = el("input", "neron-bpm-slider");
    bpmSlider.type = "range";
    bpmSlider.min = String(BPM_MIN);
    bpmSlider.max = String(BPM_MAX);
    bpmSlider.step = "1";
    const bpmNum = el("input", "neron-num");
    bpmNum.type = "number";
    bpmNum.min = String(BPM_MIN);
    bpmNum.max = String(BPM_MAX);
    bpmRow.appendChild(bpmLabel);
    bpmRow.appendChild(bpmSlider);
    bpmRow.appendChild(bpmNum);
    root.appendChild(bpmRow);

    function showBpm(v) {
        const n = Math.round(clamp(Number(v) || DEFAULT_BPM, BPM_MIN, BPM_MAX));
        bpmSlider.value = String(n);
        bpmNum.value = String(n);
        return n;
    }
    function setBpmFromUser(v) {
        const n = showBpm(v);
        if (bpmWidget) {
            bpmWidget.value = n;
            if (typeof bpmWidget.callback === "function") {
                try { bpmWidget.callback(n); } catch (e) { /* не страшно */ }
            }
        }
    }
    bpmSlider.addEventListener("input", () => setBpmFromUser(bpmSlider.value));
    bpmNum.addEventListener("change", () => setBpmFromUser(bpmNum.value));
    bpmLabel.addEventListener("dblclick", () => setBpmFromUser(DEFAULT_BPM));

    // Такты (страницы): 1 2 3 ... + - x2
    const barsRow = el("div", "neron-barsrow");
    barsRow.appendChild(el("span", "neron-lbl2", T("ТАКТЫ", "BARS")));
    const tabsBox = el("div", "neron-tabs");
    barsRow.appendChild(tabsBox);
    function mkSmall(text, color, title) {
        const b = el("button", "neron-btn neron-small", text);
        b.style.background = color;
        if (title) b.title = title;
        return b;
    }
    const barsMinus = mkSmall("−", "#4a4e5a", T("Убрать последний такт (его рисунок не стирается, вернётся при ＋)", "Remove the last bar (its pattern is kept and comes back with ＋)"));
    const barsPlus = mkSmall("＋", "#4a4e5a", T("Добавить такт", "Add a bar"));
    const barsDouble = mkSmall("×2", "#6b4fb3", T("Удвоить длину: весь бит копируется во вторую половину", "Double the length: the whole beat is copied into the second half"));
    const followBtn = mkSmall(T("СЛЕДИТЬ", "FOLLOW"), "#3fa34d", T("При игре страница сама переключается на играющий такт", "While playing the page follows the bar being played"));
    barsRow.appendChild(barsMinus);
    barsRow.appendChild(barsPlus);
    barsRow.appendChild(barsDouble);
    barsRow.appendChild(followBtn);
    root.appendChild(barsRow);

    // шапка
    const head = el("div", "neron-row neron-head");
    [T("ДОРОЖКА", "TRACK"), T("ПАПКА", "FOLDER"), T("ЗВУК", "SOUND"), T("ГРОМ.", "VOL"), T("БАЛ.", "PAN")].forEach((t) => head.appendChild(el("div", "", t)));
    for (let i = 0; i < STEPS; i++) {
        const d = el("div", "", i % 4 === 0 ? String(i / 4 + 1) : "·");
        d.style.textAlign = "center";
        head.appendChild(d);
    }
    root.appendChild(head);

    const rowsBox = el("div", "neron-rows");
    root.appendChild(rowsBox);

    // нижняя панель
    const bar = el("div", "neron-bar");
    function makeButton(text, color, title) {
        const b = el("button", "neron-btn", text);
        b.style.background = color;
        if (title) b.title = title;
        return b;
    }
    const playBtn = makeButton(DRUM_PLAY_TXT.play, "#3fa34d", T("Играть бит по кругу", "Play the beat in a loop"));
    const stopBtn = makeButton(DRUM_PLAY_TXT.stop, "#b3414a", T("Остановить", "Stop"));
    const saveBtn = makeButton(T("СОХР. WAV", "SAVE WAV"), "#3b6fb6", T("Сохранить бит в файл (папка output/Neron_Loops)", "Save the beat to a file (output/Neron_Loops folder)"));
    const reloadBtn = makeButton("⟳", "#4a4e5a", T("Заново прочитать папки с сэмплами", "Re-read the sample folders"));
    const folderBtn = makeButton(T("ПАПКА ЗВУКОВ", "SOUND FOLDER"), "#4a4e5a", T("Открыть библиотеку звуков в проводнике: сюда кладите скачанные сэмплы", "Open the sound library in Explorer: put downloaded samples here"));
    const addBtn = makeButton("＋ " + T("ДОРОЖКА", "TRACK"), "#6b4fb3", T("Добавить дорожку: название, папка со звуками", "Add a track: name, folder with sounds"));
    const status = el("div", "neron-status", "");

    const addForm = el("div", "neron-addform");
    const addName = el("input");
    addName.type = "text";
    addName.placeholder = T("Название дорожки", "Track name");
    const addFolder = el("select");
    const addOk = makeButton("OK", "#6b4fb3");
    const addCancel = makeButton("✕", "#4a4e5a");
    addForm.appendChild(addName);
    addForm.appendChild(addFolder);
    addForm.appendChild(addOk);
    addForm.appendChild(addCancel);

    bar.appendChild(playBtn);
    bar.appendChild(stopBtn);
    bar.appendChild(saveBtn);
    bar.appendChild(reloadBtn);
    bar.appendChild(folderBtn);
    bar.appendChild(addBtn);
    const expert = makeButton(T("Эксперт", "Expert"), "#484e5c");
    expert.title = T("Сэмплы, баланс, дорожки и проекты", "Samples, pan, tracks and projects");
    for (const item of [projBar.root, reloadBtn, folderBtn, addBtn, addForm]) item.classList.add("nas-advanced");
    root.classList.add("nas-basic");
    expert.onclick = () => {
        const simple = root.classList.toggle("nas-basic");
        expert.textContent = simple ? T("Эксперт", "Expert") : T("Просто", "Simple");
    };
    bpmRow.appendChild(expert);
    bar.appendChild(makeHelpReset({
        guide: "NeronDrumMachine",
        node: host ? null : node,
        titleRu: "🥁 Барабаны",
        titleEn: "🥁 Drums",
        helpRu: "<b>🥁 Барабаны</b><br>Ритм из сэмплов: включайте шаги мышкой — звук сразу играет в браузере."
            + "<ul><li>Сетка: 16 шагов = 1 такт. Кнопки тактов и <b>＋ − ×2</b> меняют длину бита.</li>"
            + "<li>У дорожки: название, папка со звуками, файл, громкость и баланс. <b>＋ ДОРОЖКА</b> — добавить свою.</li>"
            + "<li><b>BPM</b> — темп; двойной клик возвращает 90. В ноде «Музыка» темп общий с пианино.</li>"
            + "<li><b>▶ ИГРАТЬ / ■ СТОП</b> — слушать, <b>СОХР. WAV</b> — сохранить файл в output/Neron_Loops.</li>"
            + "<li><b>ПАПКА ЗВУКОВ</b> — открыть библиотеку для своих сэмплов, <b>⟳</b> — перечитать папки. Папка = инструмент: кладите WAV/FLAC/OGG/MP3 в <b>input/Neron_Drums/&lt;кит&gt;/&lt;папка&gt;/</b> (пакеты — можно с вложенными папками).</li>"
            + "<li><b>↺ Сброс</b> — кит default, 90 BPM и стандартный бит.</li></ul>",
        helpEn: "<b>🥁 Drums</b><br>A beat from samples: click steps to switch them on — the sound plays right in the browser."
            + "<ul><li>Grid: 16 steps = 1 bar. Bar buttons and <b>＋ − ×2</b> change the beat length.</li>"
            + "<li>Each track has a name, sound folder, file, volume and pan. <b>＋ TRACK</b> adds your own.</li>"
            + "<li><b>BPM</b> — tempo; double-click returns 90. In the Music node the tempo is shared with piano.</li>"
            + "<li><b>▶ PLAY / ■ STOP</b> — listen, <b>SAVE WAV</b> — save the file to output/Neron_Loops.</li>"
            + "<li><b>SOUND FOLDER</b> opens the library for your own samples, <b>⟳</b> re-reads the folders. One folder = one instrument: put WAV/FLAC/OGG/MP3 files into <b>input/Neron_Drums/&lt;kit&gt;/&lt;folder&gt;/</b> (packs with nested folders work too).</li>"
            + "<li><b>↺ Reset</b> — the default kit, 90 BPM and the standard beat.</li></ul>",
        resetTitleRu: "Сброс: кит default, 90 BPM, стандартный бит",
        resetTitleEn: "Reset: default kit, 90 BPM, standard beat",
        onReset: () => resetDefaults(),
    }));
    if (!host) bar.appendChild(langSwitcher());
    bar.appendChild(status);
    bar.appendChild(addForm);
    root.appendChild(bar);

    function setStatus(text, isError) {
        status.textContent = text;
        status.title = text;
        status.className = "neron-status" + (isError ? " err" : "");
    }

    // ---------- звук ----------

    function ensureAudio() {
        const ctx = getCtx();
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        if (!audio) {
            const master = ctx.createGain();
            master.gain.value = 0.9;
            master.connect(ctx.destination); neronTap(ctx, master);
            audio = { ctx, master, tracks: new Map() };
        }
        return audio;
    }

    function getChain(t) {
        const a = ensureAudio();
        if (!a.tracks.has(t.id)) {
            a.tracks.set(t.id, buildTrackChain(a.ctx, a.master));
            applyMix(t, true);
        }
        return a.tracks.get(t.id);
    }

    function applyMix(t, immediate) {
        if (!audio) return;
        const tr = audio.tracks.get(t.id);
        if (!tr) return;
        const left = Math.min(1, 1 - t.pan);
        const right = Math.min(1, 1 + t.pan);
        if (immediate) {
            tr.vol.gain.value = t.vol;
            tr.gl.gain.value = left;
            tr.gr.gain.value = right;
        } else {
            const now = audio.ctx.currentTime;
            tr.vol.gain.setTargetAtTime(t.vol, now, 0.01);
            tr.gl.gain.setTargetAtTime(left, now, 0.01);
            tr.gr.gain.setTargetAtTime(right, now, 0.01);
        }
    }

    function trigger(t, when) {
        if (!audio || !t.sample) return false;
        const buf = bufferReady.get(bufferKey(currentKit(), t.folder, t.sample));
        if (!buf) return false;
        const src = audio.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(getChain(t).input);
        src.onended = () => sources.delete(src);
        sources.add(src);
        src.start(when);
        return true;
    }

    async function preview(t) {
        ensureAudio();
        if (!t.sample) {
            const where = kitInfo.kit_dir ? kitInfo.kit_dir + "\\" + t.folder.replace(/\//g, "\\") : t.folder;
            setStatus(T(`В папке «${prettyPath(t.folder)}» нет звуков. Положите их сюда: ${where}`, `The folder "${prettyPath(t.folder)}" has no sounds. Put them here: ${where}`), true);
            return;
        }
        const buf = await loadBuffer(currentKit(), t.folder, t.sample);
        if (!buf) {
            setStatus(T(`Не удалось загрузить ${t.sample}`, `Could not load ${t.sample}`), true);
            return;
        }
        trigger(t, 0);
    }

    // ---------- проигрывание по кругу ----------

    function schedule() {
        if (!audio) return;
        const ctx = audio.ctx;
        const stepDur = 60 / getBpm() / 4;
        const total = state.bars * STEPS;
        while (nextTime < ctx.currentTime + 0.15) {
            if (stepIndex >= total) stepIndex = 0;
            for (const t of state.tracks) {
                if (t.steps[stepIndex]) trigger(t, nextTime);
            }
            queue.push({ step: stepIndex, time: nextTime });
            nextTime += stepDur;
            stepIndex = (stepIndex + 1) % total;
        }
        if (queue.length > 64) queue.splice(0, queue.length - 64);
    }

    function markCol(col) {
        if (lastCol >= 0) {
            for (const u of ui.values()) u.cells[lastCol].classList.remove("play");
        }
        if (col >= 0) {
            for (const u of ui.values()) u.cells[col].classList.add("play");
        }
        lastCol = col;
    }

    // g - номер шага с начала бита (или -1, если не играет)
    function setPlayhead(g) {
        playGlobal = g;
        if (g < 0) {
            markCol(-1);
            playPage = -1;
            paintTabs();
            return;
        }
        const gp = g >> 4;
        if (gp !== playPage) {
            playPage = gp;
            if (follow && playing && page !== gp) setPage(gp);
            else paintTabs();
        }
        markCol(gp === page ? (g & 15) : -1);
    }

    function drawLoop() {
        if (!playing || !audio) return;
        const t = audio.ctx.currentTime;
        let step = -1;
        while (queue.length && queue[0].time <= t) step = queue.shift().step;
        if (step >= 0 && step !== playGlobal) setPlayhead(step);
        raf = requestAnimationFrame(drawLoop);
    }

    async function startPlayback() {
        if (playing || starting) return;
        starting = true;
        const a = ensureAudio();
        try {
            const jobs = [];
            for (const t of state.tracks) {
                if (t.sample && t.steps.some(Boolean)) jobs.push(loadBuffer(currentKit(), t.folder, t.sample));
            }
            await Promise.all(jobs);
        } finally {
            starting = false;
        }
        playing = true;
        stepIndex = 0;
        queue.length = 0;
        nextTime = a.ctx.currentTime + 0.08;
        timer = setInterval(schedule, 25);
        raf = requestAnimationFrame(drawLoop);
    }

    function stopPlayback() {
        playing = false;
        if (timer) { clearInterval(timer); timer = null; }
        if (raf) { cancelAnimationFrame(raf); raf = null; }
        for (const s of sources) { try { s.stop(); } catch (e) { /* уже остановлен */ } }
        sources.clear();
        queue.length = 0;
        setPlayhead(-1);
    }

    // ---------- строки дорожек ----------

    function paintCell(t, i) {
        const u = ui.get(t.id);
        if (!u) return;
        u.cells[i].classList.toggle("on", !!t.steps[page * STEPS + i]);
    }

    function paintPage() {
        for (const t of state.tracks) {
            for (let i = 0; i < STEPS; i++) paintCell(t, i);
        }
    }

    function paintTabs() {
        tabsBox.innerHTML = "";
        for (let b = 0; b < state.bars; b++) {
            const tab = el("button", "neron-tab" + (b === page ? " sel" : "") + (b === playPage && playing ? " playing" : ""), String(b + 1));
            tab.title = T("Показать такт ", "Show bar ") + (b + 1);
            tab.addEventListener("click", () => setPage(b));
            tabsBox.appendChild(tab);
        }
        barsMinus.style.opacity = state.bars <= MIN_BARS ? "0.4" : "1";
        barsPlus.style.opacity = state.bars >= MAX_BARS ? "0.4" : "1";
        barsDouble.style.opacity = state.bars * 2 > MAX_BARS ? "0.4" : "1";
        followBtn.style.background = follow ? "#3fa34d" : "#4a4e5a";
    }

    function setPage(p) {
        p = clamp(p, 0, state.bars - 1);
        markCol(-1);
        page = p;
        paintPage();
        paintTabs();
        if (playing && playGlobal >= 0 && (playGlobal >> 4) === page) markCol(playGlobal & 15);
    }

    function setBars(n) {
        n = clamp(n, MIN_BARS, MAX_BARS);
        if (n === state.bars) return;
        state.bars = n;
        if (page >= n) page = n - 1;
        saveState();
        setPage(page);
        setStatus(T(`Тактов в цикле: ${n}`, `Bars in the loop: ${n}`), false);
    }

    function fillFolderSelect(sel, t) {
        sel.innerHTML = "";
        for (const f of allFolders()) {
            const o = el("option", "", prettyPath(f));
            o.value = f;
            sel.appendChild(o);
        }
        if (!allFolders().includes(t.folder)) {
            const o = el("option", "", prettyPath(t.folder) + T(" (нет папки)", " (no folder)"));
            o.value = t.folder;
            sel.appendChild(o);
        }
        sel.value = t.folder;
    }

    function fillSampleSelect(sel, t) {
        sel.innerHTML = "";
        const files = filesOf(t.folder);
        sel.disabled = !files.length;
        if (!files.length) {
            const o = el("option", "", T("- нет файлов -", "- no files -"));
            o.value = "";
            sel.appendChild(o);
            return;
        }
        for (const f of files) {
            const o = el("option", "", f);
            o.value = f;
            sel.appendChild(o);
        }
        sel.value = files.includes(t.sample) ? t.sample : files[0];
    }

    function colorize(t, row, nameIn) {
        row.style.setProperty("--c", t.color);
        nameIn.style.color = t.color;
    }

    function buildRow(t) {
        const row = el("div", "neron-row");

        const labelBox = el("div", "neron-labelbox");
        const rm = el("button", "neron-rm", "−");
        rm.title = T("Убрать дорожку из ноды (файлы на диске остаются)", "Remove the track from the node (files stay on disk)");
        const colorIn = el("input", "neron-color");
        colorIn.type = "color";
        colorIn.value = t.color;
        colorIn.title = T("Цвет дорожки", "Track color");
        const nameIn = el("input", "neron-name");
        nameIn.type = "text";
        nameIn.value = t.name;
        nameIn.title = T("Название дорожки (можно переименовать)", "Track name (editable)");
        labelBox.appendChild(rm);
        labelBox.appendChild(colorIn);
        labelBox.appendChild(nameIn);
        row.appendChild(labelBox);
        colorize(t, row, nameIn);

        const folderSel = el("select", "neron-sample");
        folderSel.title = T("Из какой папки берутся звуки этой дорожки", "Which folder this track takes its sounds from");
        fillFolderSelect(folderSel, t);
        row.appendChild(folderSel);

        const select = el("select", "neron-sample");
        select.title = T("Какой звук играет на этой дорожке", "Which sound plays on this track");
        fillSampleSelect(select, t);
        row.appendChild(select);

        const vol = el("input", "neron-range");
        vol.type = "range"; vol.min = "0"; vol.max = "1"; vol.step = "0.01";
        vol.value = String(t.vol);
        vol.title = T("Громкость (двойной клик - сбросить)", "Volume (double-click - reset)");
        row.appendChild(vol);

        const pan = el("input", "neron-range");
        pan.type = "range"; pan.min = "-1"; pan.max = "1"; pan.step = "0.05";
        pan.value = String(t.pan);
        pan.title = T("Баланс лево-право (двойной клик - в центр)", "Pan left-right (double-click - center)");
        row.appendChild(pan);

        const cells = [];
        for (let i = 0; i < STEPS; i++) {
            const cell = el("div", "neron-cell" + (((i >> 2) & 1) ? " grp" : ""));
            if (t.steps[page * STEPS + i]) cell.classList.add("on");
            cell.addEventListener("click", () => {
                const idx = page * STEPS + i;
                t.steps[idx] = t.steps[idx] ? 0 : 1;
                paintCell(t, i);
                saveState();
                if (t.steps[idx]) preview(t);
            });
            row.appendChild(cell);
            cells.push(cell);
        }

        ui.set(t.id, { row, select, folderSel, vol, pan, cells });

        rm.addEventListener("click", () => removeTrack(t));
        nameIn.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") nameIn.blur(); });
        nameIn.addEventListener("change", () => {
            t.name = nameIn.value.trim().slice(0, 40) || lastPart(t.folder);
            nameIn.value = t.name;
            saveState();
        });
        colorIn.addEventListener("input", () => {
            t.color = colorIn.value;
            colorize(t, row, nameIn);
            saveState();
        });
        folderSel.addEventListener("change", () => {
            const oldFolder = t.folder;
            if (t.name === lastPart(oldFolder)) {
                t.name = lastPart(folderSel.value);
                nameIn.value = t.name;
            }
            t.folder = folderSel.value;
            const files = filesOf(t.folder);
            t.sample = files.length ? files[0] : "";
            fillSampleSelect(select, t);
            saveState();
            preview(t);
        });
        vol.addEventListener("input", () => {
            t.vol = parseFloat(vol.value);
            applyMix(t, false);
            saveState();
        });
        vol.addEventListener("dblclick", () => {
            vol.value = String(DEFAULT_VOL);
            vol.dispatchEvent(new Event("input"));
        });
        pan.addEventListener("input", () => {
            t.pan = parseFloat(pan.value);
            applyMix(t, false);
            saveState();
        });
        pan.addEventListener("dblclick", () => {
            pan.value = "0";
            pan.dispatchEvent(new Event("input"));
        });
        select.addEventListener("change", () => {
            t.sample = select.value;
            saveState();
            preview(t);
        });

        rowsBox.appendChild(row);
    }

    let sizer = null;
    function relayout(shrinkBy) {
        if (sizer) { sizer.fit(); return; }     // размер задаёт пользователь (см. makeUserSized)
        root.style.height = panelH + "px";
        if (node.size) {
            const need = BASE_NODE_HEIGHT + panelH;
            let h = node.size[1];
            if (shrinkBy) h = Math.max(need, h - shrinkBy);
            if (h < need) h = need;
            if (h !== node.size[1]) node.setSize([node.size[0], h]);
        }
        if (typeof node.setDirtyCanvas === "function") node.setDirtyCanvas(true, true);
    }

    function rebuildRows(shrinkBy) {
        lastCol = -1;
        rowsBox.innerHTML = "";
        ui.clear();
        for (const t of state.tracks) buildRow(t);
        for (const t of state.tracks) applyMix(t, false);
        panelH = panelHeightFor(state.tracks.length);
        relayout(shrinkBy);
    }

    // ---------- папки с сэмплами ----------

    function kitSignature(info) {
        return JSON.stringify([info.ok, info.kit_dir, info.instruments]);
    }

    async function fetchKit() {
        try {
            const res = await api.fetchApi(`/neron_audio/list_samples?kit=${encodeURIComponent(currentKit())}&t=${Date.now()}`);
            return await res.json();
        } catch (e) {
            return { ok: false, instruments: {}, searched: [] };
        }
    }

    async function applyKit(info, token) {
        kitInfo = info;
        lastSig = kitSignature(info);
        const kit = currentKit();

        let changed = false;
        if (info.ok) {
            if (seedTracks(true)) changed = true;
            if (fixSamples()) changed = true;
            // старый формат сохранения -> переписать в новый
            if (patternWidget && !String(patternWidget.value).includes('"version":4')) changed = true;
        }
        if (changed) saveState();

        rebuildRows(0);
        paintTabs();

        if (!info.ok) {
            const where = (info.searched && info.searched[0]) || "?";
            setStatus(T(`Папка со звуками не найдена. Ищу здесь: ${where}`, `Sound folder not found. Looked here: ${where}`), true);
            return;
        }
        const folders = Object.keys(info.instruments);
        if (folders.length === 0) {
            setStatus(T(`В библиотеке (${info.kit_dir}) нет папок. Нажмите ПАПКА ЗВУКОВ и положите туда папки со звуками`, `The library (${info.kit_dir}) has no folders. Press SOUND FOLDER and put sound folders there`), true);
            return;
        }
        let total = 0;
        const jobs = [];
        for (const name of folders) total += info.instruments[name].length;
        for (const t of state.tracks) {
            if (t.sample) jobs.push(loadBuffer(kit, t.folder, t.sample));
        }
        if (total === 0) {
            setStatus(T(`Папок: ${folders.length}, но звуковых файлов в них нет (${info.kit_dir})`, `Folders: ${folders.length}, but no sound files in them (${info.kit_dir})`), true);
            return;
        }
        const results = await Promise.all(jobs);
        if (token !== loadToken) return;
        const failed = results.filter((r) => !r).length;
        if (failed) setStatus(T(`Звуков: ${total}. Не загрузились: ${failed} (смотрите консоль F12)`, `Sounds: ${total}. Failed to load: ${failed} (see the F12 console)`), true);
        else setStatus(T(`Библиотека «${kit}»: папок ${folders.length}, звуков ${total}`, `Library "${kit}": ${folders.length} folders, ${total} sounds`), false);
    }

    async function reloadKit(clearCache) {
        const token = ++loadToken;
        if (clearCache) {
            bufferPromises.clear();
            bufferReady.clear();
        }
        setStatus(T("Загружаю звуки...", "Loading sounds..."), false);
        const info = await fetchKit();
        if (token !== loadToken) return;
        await applyKit(info, token);
    }

    // автоматически подхватываем новые папки и файлы
    async function pollKit() {
        if (document.hidden) return;
        const info = await fetchKit();
        if (kitSignature(info) !== lastSig) {
            const token = ++loadToken;
            await applyKit(info, token);
        }
    }

    function removeTrack(t) {
        const idx = state.tracks.indexOf(t);
        if (idx < 0) return;
        state.tracks.splice(idx, 1);
        if (audio) {
            const ch = audio.tracks.get(t.id);
            if (ch) { try { ch.vol.disconnect(); } catch (e) { /* ок */ } audio.tracks.delete(t.id); }
        }
        saveState();
        rebuildRows(28);
        setStatus(T(`Дорожка «${t.name}» убрана (файлы остались на диске)`, `Track "${t.name}" removed (files stay on disk)`), false);
    }

    // ---------- новая дорожка ----------

    function fillAddFolders() {
        addFolder.innerHTML = "";
        for (const f of allFolders()) {
            const o = el("option", "", prettyPath(f) + (filesOf(f).length ? "" : T(" (пусто)", " (empty)")));
            o.value = f;
            addFolder.appendChild(o);
        }
        const n = el("option", "", T("＋ новая папка с таким названием", "＋ new folder with this name"));
        n.value = "__new__";
        addFolder.appendChild(n);
    }

    function openAddForm() {
        if (state.tracks.length >= MAX_TRACKS) {
            setStatus(T(`Максимум ${MAX_TRACKS} дорожек`, `Maximum ${MAX_TRACKS} tracks`), true);
            return;
        }
        fillAddFolders();
        bar.classList.add("adding");
        addName.value = "";
        addName.focus();
    }
    function closeAddForm() {
        bar.classList.remove("adding");
    }

    async function createTrack() {
        const name = addName.value.trim();
        let folder = addFolder.value;
        closeAddForm();

        if (folder === "__new__") {
            if (!name) {
                setStatus(T("Введите название: по нему создастся папка", "Type a name: a folder will be created from it"), true);
                return;
            }
            try {
                const res = await api.fetchApi("/neron_audio/add_instrument", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ kit_name: currentKit(), name }),
                });
                const data = await res.json();
                if (!data.ok) {
                    setStatus(T("Не удалось создать папку: ", "Could not create the folder: ") + data.error, true);
                    return;
                }
                folder = data.folder;
                await reloadKit(false);
                setStatus(T(`Папка создана: ${data.path}. Положите в неё звуки (кнопка ПАПКА ЗВУКОВ)`, `Folder created: ${data.path}. Put sounds into it (SOUND FOLDER button)`), false);
            } catch (e) {
                setStatus(T("Ошибка: ", "Error: ") + e, true);
                return;
            }
        }
        if (!folder) return;

        const t = makeTrack(folder, name || lastPart(folder), freeColor(), zeros());
        state.tracks.push(t);
        state.seeded = true;
        saveState();
        rebuildRows(0);
        if (!t.sample) {
            const where = kitInfo.kit_dir ? kitInfo.kit_dir + "\\" + folder.replace(/\//g, "\\") : folder;
            setStatus(T(`Дорожка «${t.name}» добавлена, но в папке нет звуков. Положите их сюда: ${where}`, `Track "${t.name}" added, but the folder has no sounds. Put them here: ${where}`), true);
        } else {
            setStatus(T(`Дорожка «${t.name}» добавлена`, `Track "${t.name}" added`), false);
        }
    }

    addBtn.addEventListener("click", openAddForm);
    addOk.addEventListener("click", createTrack);
    addCancel.addEventListener("click", closeAddForm);
    addName.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") createTrack();
        else if (e.key === "Escape") closeAddForm();
    });

    folderBtn.addEventListener("click", async () => {
        try {
            const res = await api.fetchApi("/neron_audio/open_folder", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kit_name: currentKit() }),
            });
            const data = await res.json();
            if (data.ok) setStatus(T("Открыта папка: ", "Folder opened: ") + data.path, false);
            else setStatus(T(`Не удалось открыть папку автоматически. Она здесь: ${data.path || (kitInfo.kit_dir || "?")}`, `Could not open the folder automatically. It is here: ${data.path || (kitInfo.kit_dir || "?")}`), true);
        } catch (e) {
            setStatus(T("Ошибка: ", "Error: ") + e, true);
        }
    });

    // ---------- кнопки ----------

    playBtn.addEventListener("click", () => { startPlayback(); });
    stopBtn.addEventListener("click", () => { stopPlayback(); });
    reloadBtn.addEventListener("click", () => { reloadKit(true); projBar.refresh(); });
    saveBtn.addEventListener("click", () => { renderToFile(false); });

    async function renderToFile(silent) {
        clearTimeout(autoTimer);
        if (saveBtn.disabled) {
            if (silent && state.auto) autoTimer = setTimeout(() => renderToFile(true), 1500);
            return;
        }
        saveBtn.disabled = true;
        if (!silent) setStatus(T("Сохраняю...", "Saving..."), false);
        try {
            const res = await api.fetchApi("/neron_audio/render", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    kit_name: currentKit(),
                    bpm: getBpm(),
                    pattern_json: buildJson(),
                    save_name: (getWidget("save_name")?.value || "neron_beat_01") + (host ? "_drums" : ""),
                }),
            });
            const data = await res.json();
            if (data.ok) {
                setStatus((silent ? T("Авто-сохранение ", "Auto-saved ") + new Date().toLocaleTimeString() + ": " : T("Сохранено: ", "Saved: ")) + data.path, false);
            } else {
                setStatus(T("Ошибка: ", "Error: ") + data.error, true);
            }
        } catch (e) {
            setStatus(T("Ошибка сохранения: ", "Save error: ") + e, true);
        } finally {
            saveBtn.disabled = false;
        }
    }

    // кнопки тактов
    barsMinus.addEventListener("click", () => setBars(state.bars - 1));
    barsPlus.addEventListener("click", () => setBars(state.bars + 1));
    barsDouble.addEventListener("click", () => {
        if (state.bars * 2 > MAX_BARS) {
            setStatus(T(`Максимум ${MAX_BARS} тактов`, `Maximum ${MAX_BARS} bars`), true);
            return;
        }
        const shift = state.bars * STEPS;
        for (const t of state.tracks) {
            for (let i = 0; i < shift; i++) t.steps[shift + i] = t.steps[i];
        }
        state.bars *= 2;
        saveState();
        setPage(page);
        setStatus(T(`Тактов в цикле: ${state.bars} (бит скопирован)`, `Bars in the loop: ${state.bars} (beat copied)`), false);
    });
    followBtn.addEventListener("click", () => { follow = !follow; paintTabs(); });
    autoChk.addEventListener("change", () => {
        state.auto = autoChk.checked;
        saveState();
        if (state.auto) setStatus(T("АВТО WAV включён: бит сам сохраняется в output/Neron_Loops", "AUTO WAV on: the beat is saved to output/Neron_Loops automatically"), false);
    });

    // ---------- проекты ----------

    function afterStateReplaced() {
        stopPlayback();
        autoChk.checked = state.auto;
        page = clamp(page, 0, state.bars - 1);
        seedTracks(false);
        fixSamples();
        saveState();
        rebuildRows(0);
        paintTabs();
    }

    function newProject() {
        state.tracks = [];
        state.bars = 1;
        state.seeded = false;
        state.auto = autoChk.checked;
        page = 0;
        afterStateReplaced();
    }

    // Сброс к значениям по умолчанию: кит default, 90 BPM, стандартный бит / Reset to defaults
    function resetDefaults() {
        stopPlayback();
        const kitW = getWidget("kit_name");
        const wasKit = currentKit();
        if (kitW) kitW.value = "default";
        setBpmFromUser(DEFAULT_BPM);
        state.tracks = [];
        state.bars = 1;
        state.auto = false;
        state.seeded = false;
        page = 0;
        autoChk.checked = false;
        const msg = T("Сброс: кит default, 90 BPM, стандартный бит", "Reset: default kit, 90 BPM, standard beat");
        if (currentKit() !== wasKit) {
            saveState();
            paintTabs();
            rebuildRows(0);
            Promise.resolve(reloadKit(false)).then(() => setStatus(msg, false));
        } else {
            if (kitInfo.ok) seedTracks(true);
            afterStateReplaced();
            setStatus(msg, false);
        }
    }

    function applyProject(d) {
        const kitWidget2 = getWidget("kit_name");
        const newKit = d && typeof d.kit === "string" && d.kit.trim() ? d.kit.trim() : currentKit();
        const kitChanged = newKit !== currentKit();
        if (kitChanged && kitWidget2) kitWidget2.value = newKit;
        if (d && d.bpm) setBpmFromUser(d.bpm);
        page = 0;
        loadState(JSON.stringify((d && d.pattern) || {}));
        if (kitChanged) { reloadKit(false); return; }
        afterStateReplaced();
    }

    // смена названия кита -> перечитать папки
    const kitWidget = getWidget("kit_name");
    if (kitWidget) {
        node.__neronKitReload = () => reloadKit(false);
        if (!kitWidget.__neronWrapped) {
            kitWidget.__neronWrapped = true;
            const origCallback = kitWidget.callback;
            kitWidget.callback = function () {
                const r = origCallback ? origCallback.apply(this, arguments) : undefined;
                if (node.__neronKitReload) node.__neronKitReload();
                return r;
            };
        }
    }

    // ---------- запуск ----------

    loadState(patternWidget ? patternWidget.value : "");
    showBpm(getBpm());
    autoChk.checked = state.auto;
    paintTabs();

    let domWidget = null;
    if (host) {
        host.mount(root, () => panelH);
        sizer = host;
    } else {
        domWidget = addStudioWidget(node, "neron_sequencer", "neron_sequencer", root, {
            serialize: false,
            hideOnZoom: false,
        });
        sizer = makeUserSized(node, domWidget, root, { minH: 150, autoH: () => panelH });
    
        const wanted = node.computeSize ? node.computeSize() : [900, 260];
        node.setSize([Math.max(wanted[0], 900), Math.max(wanted[1], BASE_NODE_HEIGHT + panelH)]);
    }

    node.__neronDrumReset = resetDefaults;
    node.neronReload = () => {
        loadState(patternWidget ? patternWidget.value : "");
        showBpm(getBpm());
        autoChk.checked = state.auto;
        paintTabs();
        reloadKit(false);
    };
    node.neronDispose = () => {
        stopPlayback();
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (bpmTimer) { clearInterval(bpmTimer); bpmTimer = null; }
        if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    };

    pollTimer = setInterval(pollKit, 4000);
    // BPM могли изменить снаружи (например, микшер синхронизирует темп) - обновить ползунок
    bpmTimer = setInterval(() => {
        if (bpmWidget && Number(bpmWidget.value) !== Number(bpmSlider.value)) showBpm(bpmWidget.value);
    }, 500);
    reloadKit(false);
}

// ----------------------------------------------------------------------------
//  Регистрация расширения
// ----------------------------------------------------------------------------

app.registerExtension({
    name: "NeronAudio.DrumMachineUI",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "NeronDrumMachine") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
            relocalize(this, (n) => setupNeronUI(n));
            return r;
        };

        // после загрузки сохранённой схемы - восстановить рисунок бита
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure ? onConfigure.apply(this, arguments) : undefined;
            if (this.neronReload) this.neronReload();
            return r;
        };

        const onRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            if (this.neronDispose) this.neronDispose();
            return onRemoved ? onRemoved.apply(this, arguments) : undefined;
        };
    },
});

export { setupNeronUI, DRUM_PLAY_TXT };
