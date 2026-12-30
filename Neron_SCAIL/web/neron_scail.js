// 🎭 Neron SCAIL — панель ноды в стиле Neron (Animate / H3): тёмная панель, цветные секции,
// переключатель языка 🌐 RU/EN, «⚙ Эксперт» для тонких настроек, часы прогона, прогресс, окно моделей 📥 и справка.
// Все значения хранятся в настоящих виджетах (панель их рисует и прячет нативные).
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE = "NeronSCAIL";
const LS_LANG = "neron_scail_lang";
const getLang = () => {
    const saved = localStorage.getItem(LS_LANG);
    if (saved) return saved === "en" ? "en" : "ru";
    return (navigator.language || "").toLowerCase().startsWith("ru") ? "ru" : "en";
};
const setLang = (l) => { localStorage.setItem(LS_LANG, l); window.dispatchEvent(new Event("neron-scail-lang")); };
const asPair = (s) => (Array.isArray(s) ? s : (String(s).includes(" / ") ? String(s).split(" / ") : [String(s), String(s)]));
const tr = (pair) => {
    const [ru, en] = asPair(pair);
    return getLang() === "en" ? (en ?? ru) : ru;
};

// Перевод строк, которые движок пишет в статус (стадии приходят парой «RU / EN»).
const S = {
    idle: ["Ждёт запуска.", "Waiting for a run."],
    busy: ["⏳ Идёт генерация…", "⏳ Generating…"],
    ok: ["✅ Готово", "✅ Done"],
    err: ["❌ Ошибка — подробности в логе/консоли", "❌ Error — see log/console"],
    stop: ["Остановлено", "Interrupted"],
    gen: ["Генерация / Generating", "Generating"],
};

function ensureCss() {
    if (document.getElementById("ns-css")) return;
    const st = document.createElement("style");
    st.id = "ns-css";
    st.textContent = `
.ns-root{box-sizing:border-box;width:100%;height:auto;color:#dde;font:12px sans-serif;padding:2px;display:block}
.ns-root *{box-sizing:border-box}
.ns-panel{display:flex;flex-direction:column;gap:6px;background:linear-gradient(180deg,#1f1b14,#16130e);border:1px solid #4f4333;border-radius:10px;padding:8px}
.ns-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font:700 11px sans-serif;letter-spacing:.8px;color:#f0b46a;min-width:0}
.ns-head-r{display:flex;align-items:center;gap:5px;flex:none}
.ns-clock{font:700 11px ui-monospace,Consolas,monospace;letter-spacing:.2px;color:#f0a030;background:#1b1a14;border:1px solid #4a3b1b;border-radius:999px;padding:1px 7px;min-width:56px;text-align:center;white-space:nowrap}
.ns-clock.run{color:#ffd28a;border-color:#8a6a2a}
.ns-clock.done{color:#8fd694;border-color:#2e5a3a;background:#13201a}
.ns-clock.err{color:#ff8b7b;border-color:#5a2e2a;background:#211414}
.ns-lang{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0}
.ns-expert-btn{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0;opacity:.85}
.ns-expert-btn.on{background:#5a3b15;border-color:#c98a2b;color:#ffd28a;opacity:1}
.ns-simple .ns-exp{display:none !important}
.ns-ctl{display:flex;flex-direction:column;gap:5px}
.ns-sec{padding:3px 8px;border-radius:4px;font:700 10px sans-serif;letter-spacing:.7px;color:#fff;background:#3b4a63}
.ns-row{display:flex;align-items:center;gap:7px;min-height:22px}
.ns-row label{flex:0 0 42%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#cdbfae;font-size:12px}
.ns-row input[type=range]{flex:1;min-width:0;accent-color:#f0a030}
.ns-row .ns-v{flex:0 0 44px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;font-size:12px}
.ns-row select{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px;font-size:12px}
.ns-row input[type=number]{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.ns-row input[type=text]{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.ns-row .ns-x{flex:none;color:#cdbfae;font-size:12px}
.ns-row input[type=checkbox]{accent-color:#f0a030;width:15px;height:15px}
.ns-area{display:flex;flex-direction:column;gap:3px}
.ns-lab{color:#cdbfae;font-size:11px}
.ns-ta{width:100%;min-height:44px;background:#12151b;color:#e8f1ff;border:1px solid #3a4a5e;border-radius:6px;padding:6px 8px;font:12px/1.4 sans-serif;outline:none;resize:vertical}
.ns-ta:focus{border-color:#c98a2b}
.ns-note{color:#93a2b4;font-size:11px;line-height:1.4}
.ns-note.blue{color:#8fb3d9}
.ns-note.warn{color:#e0b26a}
.ns-caprow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ns-caprow .ns-btn{flex:none;width:auto;padding:3px 9px;font-size:11px}
.ns-capst{color:#93a2b4;font-size:11px;line-height:1.35;white-space:pre-wrap;flex:1 1 140px}
.ns-capst.busy{color:#f0c674}
.ns-capst.ok{color:#8fd694}
.ns-capst.err{color:#ff8b7b}
.ns-seedrow{display:flex;gap:7px;align-items:center;min-height:22px}
.ns-seedrow label{flex:0 0 42%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#cdbfae;font-size:12px}
.ns-seedrow input[type=number]{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.ns-seedrow .ns-btn{width:auto;padding:3px 10px;flex:none}
.ns-btns{display:flex;gap:6px;flex-wrap:wrap}
.ns-btns .ns-btn{flex:1 1 30%;width:auto}
.ns-btn{flex:none;min-width:34px;padding:5px 9px;border:1px solid #5a5040;border-radius:6px;background:#2e2820;color:#f3ead9;cursor:pointer;font:600 12px sans-serif}
.ns-btn:hover{background:#3d3529}
.ns-btn.warn{background:#4a2c22;border-color:#8a4a38}
.ns-btn.go{background:#22543d;border-color:#2f855a}
.ns-status{color:#9ab;font-size:11px;min-height:14px}
.ns-status.busy{color:#f0c674}
.ns-status.ok{color:#8fd694}
.ns-status.err{color:#ff8b7b}
.ns-bar{height:4px;background:#222a35;border-radius:3px;overflow:hidden}
.ns-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#2d8a5e,#f0a030);transition:width .25s linear}
.ns-modal{position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:99999;display:flex;align-items:center;justify-content:center}
.ns-box{background:#1b1d23;color:#dde;border:1px solid #555;border-radius:8px;max-width:680px;max-height:84vh;overflow:auto;padding:16px 20px;font:13px/1.55 sans-serif;white-space:pre-wrap}
`;
    document.head.appendChild(st);
}

// ---------- tiny DOM helpers ----------
const mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const setT = (el, pair) => { el.dataset.t = JSON.stringify(pair); el.textContent = tr(pair); return el; };
const setPair = (el, pair) => { setT(el, pair); };
const relabelTree = (root) => {
    root.querySelectorAll("[data-t]").forEach((n) => { try { n.textContent = tr(JSON.parse(n.dataset.t)); } catch (_) {} });
    root.querySelectorAll("[data-ph]").forEach((n) => { try { n.placeholder = tr(JSON.parse(n.dataset.ph)); } catch (_) {} });
};
const domVisible = (el) => !!(el && el.isConnected && el.getClientRects().length > 0);
const isExpert = (node) => !!(node && node.properties && node.properties.neron_scail_expert);
// Имя файла из виджета ноды-источника, подключённой к входу inputName (LoadImage → "image", LoadVideo → "file").
function upSourceFile(node, inputName, names) {
    try {
        const inp = (node?.inputs || []).find((i) => i.name === inputName);
        if (!inp || inp.link == null) return null;
        const l = inp.link;
        const g = app.graph;
        let originId = null;
        if (l && typeof l === "object") {
            if (l.origin_id != null) originId = l.origin_id;
            else if (l.originId != null) originId = l.originId;
        }
        if (originId == null) {
            const lid = (l && typeof l === "object") ? (l.id ?? l.link_id ?? null) : l;
            if (lid == null) return null;
            const links = g?.links;
            let lk = null;
            if (links && typeof links.get === "function") lk = links.get(lid);
            if (!lk && links && !Array.isArray(links)) lk = links[lid];
            if (!lk && Array.isArray(links)) lk = links.find((x) => x && x.id === lid);
            originId = lk?.origin_id ?? lk?.originId ?? null;
        }
        if (originId == null) return null;
        const src = g.getNodeById(originId);
        if (!src) return null;
        for (const nm of names) {
            const w = (src.widgets || []).find((x) => x && x.name === nm);
            if (w && typeof w.value === "string" && w.value) return w.value;
        }
        return null;
    } catch (_) { return null; }
}
const wget = (node, name) => (node?.widgets || []).find((w) => w.name === name) || null;
function wset(node, name, value) {
    const w = wget(node, name);
    if (!w) return;
    w.value = value;
    try { w.callback?.(value, app.canvas, node, [0, 0], null); } catch (_) {}
    try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}
function hideWidget(w) {
    if (!w) return;
    w.type = "hidden"; w.hidden = true; w.computeSize = () => [0, -4];
    for (const e of [w.inputEl, w.element]) if (e && e.style) e.style.display = "none";
}
function uiSection(pair, color) { const s = setT(mkEl("div", "ns-sec"), pair); if (color) s.style.background = color; return s; }
function uiButton(pair, onClick, cls = "") {
    const b = setT(mkEl("button", "ns-btn " + cls), pair); b.type = "button"; b.onclick = onClick; return b;
}
function uiNote(pair, cls = "") { return setT(mkEl("div", "ns-note " + cls), pair); }
function uiSlider(node, name, pair, min, max, step, onChange, cls = "") {
    const row = mkEl("div", "ns-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const r = mkEl("input"); r.type = "range"; r.min = min; r.max = max; r.step = step;
    const v = mkEl("span", "ns-v");
    const dec = String(step).includes(".") ? String(step).split(".")[1].length : 0;
    r.oninput = () => { v.textContent = (+r.value).toFixed(dec); wset(node, name, (step < 1 || dec > 0) ? +r.value : parseInt(r.value, 10)); onChange?.(+r.value); };
    row.append(lab, r, v);
    return { row, set(val) { if (val == null) return; r.value = val; v.textContent = (+val).toFixed(dec); } };
}
function uiSelect(node, name, pair, options, onChange, cls = "") {
    const row = mkEl("div", "ns-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const s = mkEl("select");
    (options || []).forEach((o) => { const op = mkEl("option"); op.value = o; op.dataset.t = JSON.stringify(asPair(o)); op.textContent = tr(o); s.appendChild(op); });
    s.onchange = () => { wset(node, name, s.value); onChange?.(s.value); };
    row.append(lab, s);
    return { row, set(v) { if (v != null) s.value = v; }, el: s };
}
function uiToggle(node, name, pair, onChange, cls = "") {
    const row = mkEl("div", "ns-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const c = mkEl("input"); c.type = "checkbox";
    c.onchange = () => { wset(node, name, c.checked); onChange?.(c.checked); };
    row.append(lab, c);
    return { row, set(v) { c.checked = !!v; } };
}
function uiArea(node, name, pair, rows = 3, placeholder = null) {
    const wrap = mkEl("div", "ns-area");
    const lab = setT(mkEl("label", "ns-lab"), pair);
    const ta = mkEl("textarea", "ns-ta");
    ta.spellcheck = false; ta.rows = rows;
    if (placeholder) { ta.dataset.ph = JSON.stringify(placeholder); ta.placeholder = tr(placeholder); }
    ta.oninput = () => wset(node, name, ta.value);
    wrap.append(lab, ta);
    return { row: wrap, el: ta, set(v) { if (document.activeElement !== ta) ta.value = String(v ?? ""); } };
}

// Кусочки для длинного ролика — та же математика, что в plan_chunks (scail_engine.py) и официальном шаблоне SCAIL-2:
// первый кусок до 81 кадра, дальше по 81 кадру с перекрытием 5 (сдвиг позы 76), хвост — куском по остатку.
function planChunksJS(total) {
    const t = Math.max(0, Math.round(total));
    if (t < 5) return [];
    const grid = (n) => 4 * Math.ceil((Math.max(1, n) - 1) / 4) + 1;
    if (t <= 81) return [grid(t)];
    const out = [81];
    let filled = 81;
    while (filled < t) {
        const len = Math.min(81, grid(5 + (t - filled)));
        out.push(len);
        filled += len - 5;
    }
    return out;
}

function fillSelect(sel, options) {
    sel.innerHTML = "";
    (options || []).forEach((o) => {
        const op = mkEl("option");
        op.value = o;
        op.dataset.t = JSON.stringify(asPair(o));
        op.textContent = tr(o);
        sel.appendChild(op);
    });
}

// ---------- часы и статус ----------
const CLOCK = { start: null, end: null, running: false, result: "", stage: "", i: 0, total: 0,
                current: null, timer: null, approx: false, hooked: false, nodes: new Set() };
function fmt(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (x) => String(x).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
function clockRedraw() {
    for (const node of CLOCK.nodes) { try { node.__nsClock?.(); } catch (_) {} }
}
function clockFinish(r) {
    if (!CLOCK.running) return;
    CLOCK.running = false; CLOCK.end = Date.now(); CLOCK.result = r; CLOCK.current = null;
    clearInterval(CLOCK.timer); CLOCK.timer = null;
    for (const node of CLOCK.nodes) { try { node.__nsDone?.(r); } catch (_) {} }
    clockRedraw();
}
function clockStart(approx) {
    Object.assign(CLOCK, { start: Date.now(), end: null, running: true, result: "", stage: "", i: 0, total: 0,
                           current: null, approx });
    clearInterval(CLOCK.timer); CLOCK.timer = setInterval(clockRedraw, 500); clockRedraw();
}
function hookClock() {
    if (CLOCK.hooked) return;
    CLOCK.hooked = true;
    api.addEventListener("execution_start", () => {
        clockStart(false);
        for (const n of CLOCK.nodes) { try { n.__nsStart?.(); } catch (_) {} }
    });
    api.addEventListener("executing", (e) => {
        const d = e.detail;
        const id = (d && typeof d === "object") ? (d.display_node ?? d.node) : d;
        if (id == null) { clockFinish("ok"); return; }
        if (!CLOCK.running) clockStart(true);
        CLOCK.current = id;
    });
    api.addEventListener("execution_success", () => clockFinish("ok"));
    api.addEventListener("execution_error", () => clockFinish("error"));
    api.addEventListener("execution_interrupted", () => clockFinish("stop"));
    api.addEventListener("neron_scail.progress", (e) => {
        const d = e.detail || {};
        if (d.stage !== CLOCK.stage) { CLOCK.stage = d.stage || ""; }
        CLOCK.i = d.i || 0; CLOCK.total = d.total || 0;
        for (const node of CLOCK.nodes) { try { node.__nsStage?.(d); } catch (_) {} }
    });
    api.addEventListener("progress", (e) => {
        const d = e.detail || {};
        if (!d.max) return;
        const n = app.graph?.getNodeById?.(d.node);
        if (n?.type !== NODE) return;
        CLOCK.i = d.value; CLOCK.total = d.max;
        for (const node of CLOCK.nodes) { try { node.__nsStep?.(d.value, d.max); } catch (_) {} }
    });
}

// ---------- 📥 модели ----------
const DL = { status: null, hooked: false, dialog: null, autoShown: false, nodes: new Set() };
function gb(b) { return (b / 1024 ** 3).toFixed(1); }
function packOfQuality(q) { return String(q || "").startsWith("🎯") ? "max" : "turbo"; }
function statusForQuality(s, q) {
    if (!s) return null;
    const pid = packOfQuality(q);
    if (pid === s.pack_id) return s;
    const x = s.extra_packs && s.extra_packs[pid];
    if (!x) return s;
    return Object.assign({}, s, { pack_id: pid, pack_title: x.title, pack_description: x.description,
                                  size_note: x.size_note, files: x.files, all_present: x.all_present });
}
function modelsLabel(s) {
    let pair = ["📥 Модели", "📥 Models"];
    if (s) {
        const miss = s.files.filter((f) => !f.present).length;
        const d = s.download || {};
        const busy = (d.state === "downloading" || d.state === "probing") && (!d.pack || d.pack === s.pack_id);
        if (busy) pair = ["⏬ Качаю модели…", "⏬ Downloading…"];
        else if (miss === 0) pair = ["✅ Модели на месте", "✅ Models OK"];
        else pair = [`📥 Скачать модели (нет ${miss})`, `📥 Download models (missing ${miss})`];
    }
    return pair;
}
async function fetchStatus(packId) {
    try {
        const url = packId ? `/neron_scail/status?pack=${encodeURIComponent(packId)}` : "/neron_scail/status";
        const r = await api.fetchApi(url);
        DL.status = await r.json();
    } catch (_) { DL.status = null; }
    refreshButtons();
    return DL.status;
}
function refreshButtons() {
    for (const node of DL.nodes) { try { node.__nsModelsLabel?.(); } catch (_) {} }
}
function hookDownload() {
    if (DL.hooked) return;
    DL.hooked = true;
    api.addEventListener("neron_scail.download", (e) => {
        const d = e.detail || {};
        if (DL.status) DL.status.download = d;
        if (d.state === "done") {
            try { app.refreshComboInNodes?.(); } catch (_) {}
            fetchStatus().then(() => DL.dialog?.render());
        } else {
            refreshButtons();
            DL.dialog?.render();
        }
    });
}
function modalEl(text, okBtn) {
    const m = mkEl("div", "ns-modal");
    const box = mkEl("div", "ns-box"); box.textContent = text;
    if (okBtn) { const b = uiButton(["Закрыть", "Close"], () => m.remove()); b.style.marginTop = "12px"; box.appendChild(b); }
    m.onclick = (e) => { if (e.target === m) m.remove(); };
    m.appendChild(box); document.body.appendChild(m);
    return { m, box };
}

function packBlock(s, pid, title, desc, files, greeting, state, tokenInput) {
    const wrap = mkEl("div", "");
    wrap.style.cssText = "border:1px solid #3f4a5a;border-radius:8px;padding:10px 12px;margin:8px 0;background:#161a21;";
    const h = mkEl("div", "", title);
    h.style.cssText = "font:bold 14px sans-serif;color:#ffe0b0;margin-bottom:2px;";
    wrap.append(h);
    if (desc) { const t = mkEl("div", "", desc); t.style.cssText = "color:#b0bec5;white-space:pre-wrap;margin:4px 0 6px;"; wrap.append(t); }
    const list = mkEl("div", "");
    list.style.cssText = "background:#0c1118;border-radius:6px;padding:8px 10px;margin:6px 0;font:12px monospace;";
    let miss = 0;
    for (const f of files) {
        if (!f.present) miss++;
        const line = mkEl("div", "", `${f.present ? "✅" : "⬜"} ${f.name}` + ((!f.present && f.partial_bytes) ? `  —  ${gb(f.partial_bytes)} ГБ скачано, докачаю / resumed` : ""));
        line.style.cssText = "word-break:break-all;" + (f.present ? "color:#9be7a0;" : "color:#ffcc80;");
        list.append(line);
        if (f.note) { const n = mkEl("div", "", "    " + tr(f.note)); n.style.cssText = "color:#7f8fa3;font-size:11px;margin-bottom:3px;"; list.append(n); }
    }
    wrap.append(list);
    const d = state || {};
    const mine = !d.pack || d.pack === pid;
    const busy = (d.state === "downloading" || d.state === "probing") && mine;
    if (greeting && miss > 0) {
        const g = mkEl("div", "", tr(["👋 Моделей для этого режима пока нет. Не беда — нода скачает всё сама и разложит по папкам.",
                                       "👋 You don't have the models for this mode yet. The node downloads everything into the right folders."]));
        g.style.cssText = "background:#1f3a2a;border:1px solid #3f7a52;border-radius:6px;padding:8px 10px;margin:6px 0;white-space:pre-wrap;color:#cfe9d1;";
        wrap.append(g);
    }
    if (busy) {
        const p = mkEl("div", ""); p.style.margin = "6px 0";
        const pct = d.total ? Math.min(100, d.done / d.total * 100) : 0;
        p.append(mkEl("div", "", d.state === "probing" ? "Проверяю файлы… / Checking files…" : `Файл ${d.file_i} из ${d.files_n}: ${d.file}`));
        const bar = mkEl("div", ""); bar.style.cssText = "height:14px;background:#0d171e;border-radius:7px;overflow:hidden;margin:6px 0;";
        const fill = mkEl("i"); fill.style.cssText = `display:block;height:100%;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,#2a8fc4,#5fd0ff);`; bar.append(fill); p.append(bar);
        if (d.total) {
            const l2 = mkEl("div", "", `${gb(d.done)} / ${gb(d.total)} ГБ · ${pct.toFixed(1)}% · ${(d.speed || 0).toFixed(1)} МБ/с` + (d.speed > 0 ? ` · ≈ ещё ${fmt((d.total - d.done) / (d.speed * 1024 * 1024) * 1000)}` : ""));
            l2.style.cssText = "color:#90a4ae;font:12px monospace;"; p.append(l2);
        }
        const l3 = mkEl("div", "", tr(["Окно можно закрыть — скачивание продолжится.", "You can close this window, the download continues."]));
        l3.style.cssText = "color:#78909c;font-size:12px;margin-top:4px;"; p.append(l3);
        const bs = mkEl("button", "ns-btn warn", tr(["⏹ Остановить", "⏹ Stop"]));
        bs.style.marginTop = "6px";
        bs.onclick = async () => { await api.fetchApi("/neron_scail/cancel", { method: "POST", body: "{}" }); };
        p.append(bs);
        wrap.append(p);
    } else {
        if (mine && (d.state === "error" || d.state === "cancelled") && d.message) {
            const er = mkEl("div", "", d.message);
            er.style.cssText = "color:" + (d.state === "error" ? "#ff8a80" : "#ffd28a") + ";white-space:pre-wrap;background:#22161a;border-radius:6px;padding:8px 10px;margin:6px 0;";
            wrap.append(er);
        }
        if (miss > 0) {
            const resume = files.some((f) => !f.present && f.partial_bytes);
            const bd = mkEl("button", "ns-btn go", resume ? tr(["⏬ Докачать", "⏬ Resume"]) : tr([`⏬ Скачать (${miss})`, `⏬ Download (${miss})`]));
            bd.onclick = async () => {
                const tok = tokenInput && tokenInput.value.trim();
                if (tok && !s.token_set) await api.fetchApi("/neron_scail/token", { method: "POST", body: JSON.stringify({ token: tok }) });
                await api.fetchApi("/neron_scail/download", { method: "POST", body: JSON.stringify({ pack: pid }) });
                await fetchStatus(DL.dialog?.packId || pid);
                DL.dialog?.render();
            };
            wrap.append(bd);
        } else {
            const ok = mkEl("div", "", tr(["✅ всё на месте", "✅ all present"]));
            ok.style.cssText = "color:#9be7a0;font:600 12px sans-serif;";
            wrap.append(ok);
        }
    }
    return wrap;
}

function openModelsDialog(packId, greeting) {
    ensureCss();
    if (DL.dialog && DL.dialog.overlay) { try { DL.dialog.overlay.remove(); } catch (_) {} DL.dialog = null; }
    const overlay = mkEl("div", "ns-modal");
    const box = mkEl("div", "ns-box");
    box.style.cssText = "max-width:720px;white-space:normal;";
    overlay.append(box);
    const close = () => { overlay.remove(); if (DL.dialog && DL.dialog.overlay === overlay) DL.dialog = null; };
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    let tokenInput = null;
    const render = () => {
        const s = DL.status;
        box.innerHTML = "";
        const h = mkEl("div", "", tr(["📥 Модели SCAIL-2", "📥 SCAIL-2 models"]));
        h.style.cssText = "font:bold 17px sans-serif;margin-bottom:6px;color:#ffd9a6;";
        box.append(h);
        if (!s) {
            const e = mkEl("div", "", "Не удалось узнать состояние моделей. Перезапусти ComfyUI.\nEN: Could not read model status. Restart ComfyUI.");
            e.style.cssText = "color:#ff8a80;margin:10px 0;white-space:pre-wrap;"; box.append(e);
            const b = mkEl("button", "ns-btn", "Закрыть / Close"); b.onclick = close; box.append(b);
            return;
        }
        const greetingOn = !!(greeting && s.files.some((f) => !f.present));
        box.append(packBlock(s, s.pack_id, s.pack_title, s.pack_description, s.files, greetingOn, s.download, null));
        const extra = s.extra_packs || {};
        if (Object.keys(extra).length) {
            const eh = mkEl("div", "", tr(["Другой режим — та же нода, другие файлы:", "Other mode — same node, different files:"]));
            eh.style.cssText = "color:#93a2b4;font-size:12px;margin-top:10px;"; box.append(eh);
            for (const [xid, x] of Object.entries(extra)) {
                box.append(packBlock(s, xid, x.title, x.description, x.files, false, s.download, null));
            }
        }
        const info = [];
        if (s.size_note) info.push(tr(["Объём пакета: ", "Pack size: "]) + s.size_note);
        if (s.free_gb != null) info.push(tr(["Свободно на диске моделей: ", "Free disk: "]) + s.free_gb.toFixed(0) + " ГБ / GB");
        if (s.vram_gb) info.push(tr(["Видеокарта: ", "GPU: "]) + s.vram_gb.toFixed(0) + " ГБ / GB" + (s.ram_gb ? tr([", оперативка: ", ", RAM: "]) + s.ram_gb.toFixed(0) + " ГБ / GB" : ""));
        const inf = mkEl("div", "", info.join("\n")); inf.style.cssText = "color:#90a4ae;white-space:pre-wrap;margin:8px 0 4px;font-size:12px;"; box.append(inf);
        // токен — только если какой-то недостающий файл закрыт (gated)
        const gatedMissing = [...s.files, ...Object.values(extra).flatMap((x) => x.files || [])].some((f) => !f.present && f.gated);
        if (gatedMissing) {
            const t = mkEl("div", ""); t.style.cssText = "border:1px solid #3d6273;border-radius:6px;padding:10px 12px;margin:8px 0;";
            const tt = mkEl("div", "", s.token_set ? tr(["🔑 Доступ к Hugging Face: токен сохранён ✅", "🔑 Hugging Face access: token saved ✅"]) : tr(["🔑 Доступ к Hugging Face — один раз", "🔑 Hugging Face access — one time only"]));
            tt.style.cssText = "font:bold 13px sans-serif;margin-bottom:4px;"; t.append(tt);
            const tx = mkEl("div", "", tr(["Авторы закрыли модель регистрацией. Это бесплатно:\n1) Открой страницу модели, войди и нажми «Agree and access».\n2) Создай Read-токен и скопируй.\n3) Вставь токен сюда и сохрани.",
                                            "Gated model: accept the license on the model page, create a Read token, paste it here and save."]));
            tx.style.cssText = "color:#b0bec5;white-space:pre-wrap;"; t.append(tx);
            const row = mkEl("div", ""); row.style.marginTop = "6px";
            const b1 = mkEl("button", "ns-btn", tr(["1. Страница модели", "1. Model page"])); b1.onclick = () => window.open(s.license_url, "_blank"); row.append(b1);
            const b2 = mkEl("button", "ns-btn", tr(["2. Токены", "2. Tokens"])); b2.onclick = () => window.open(s.token_url, "_blank"); row.append(b2);
            t.append(row);
            if (!s.token_from_env) {
                const r2 = mkEl("div", ""); r2.style.cssText = "display:flex;gap:6px;align-items:center;margin-top:4px;";
                tokenInput = mkEl("input"); tokenInput.type = "password";
                tokenInput.style.cssText = "flex:1;padding:7px;background:#0d171e;color:#e0e0e0;border:1px solid #3d6273;border-radius:4px;font:12px monospace;";
                tokenInput.placeholder = s.token_set ? "токен уже сохранён — можно заменить / saved" : "hf_…";
                r2.append(tokenInput);
                const bs = mkEl("button", "ns-btn go", tr(["3. Сохранить", "3. Save"]));
                bs.onclick = async () => { const v = tokenInput.value.trim(); if (!v) return; await api.fetchApi("/neron_scail/token", { method: "POST", body: JSON.stringify({ token: v }) }); await fetchStatus(DL.dialog?.packId); DL.dialog?.render(); };
                r2.append(bs); t.append(r2);
            }
            box.append(t);
        }
        const row = mkEl("div", ""); row.style.cssText = "margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;";
        const bc = mkEl("button", "ns-btn", "Закрыть / Close"); bc.onclick = close; row.append(bc);
        box.append(row);
    };
    DL.dialog = { overlay, packId, render, close };
    document.body.append(overlay);
    fetchStatus(packId).then(render);
    render();
}

// ---------- справка ----------
const HELP_RU = `🎭 Neron SCAIL — замена героя в видео на SCAIL-2 (движок в ядре ComfyUI 0.49+).

• ЧТО ЭТО. Фото нового героя + видео-донор → человек в ролике заменяется героем с фото: поза, мимика, движение и фон донора сохраняются, герой вписывается в свет и тени сцены. Модель end-to-end (SCAIL-2 от zai-org): без скелета; кто в кадре — подсказывают маски SAM3.1 по тексту.
• КАК ПОЛЬЗОВАТЬСЯ.
  1) LoadImage → photo: фото нового героя. Чем ближе план к донору (полный рост → полный рост, по грудь → по грудь) и чем чище фон на фото — тем лучше. Можно батч из нескольких ракурсов (первое фото главное).
  2) LoadVideo → video: видео-донор, где меняем героя. Любой длины — берётся кусок под длительность (с «начать с секунды» в ⚙ Эксперте).
  3) Сцена (техническое поле): описание ИТОГОВОГО видео по-английски — кто теперь в кадре (внешность, одежда), что делает, какие предметы вокруг и ЧТО ЗА СПИНОЙ (фон и свет донора). SCAIL-2 обучен на длинных описаниях; с пустым промптом он часто подставляет фон с фото героя вместо фона донора. Кнопка «✨ Заполнить сцену» под полем заполняет его по фото и донору (Qwen3.5-9B через llama-server, только GPU, нужны llama-server и модель в models/LLM). Пусто при включённом «Пусто → заполнить сцену автоматически» — движок заполнит поле сам при запуске. Текст можно поправить руками.
  4) Пожелание (необязательное мини-поле под сценой): что ты хочешь изменить в кадре, по-русски как удобно — например «кот танцует вместо девушки». Движок сам переведёт и склеит пожелание с описанием сцены: фон и движение останутся донора, а в кадре будет то, что просишь (кот, пёс, робот, другая одежда…). Пусто — обычная замена героем с фото. Для не-человека в ⚙ Эксперте поменяй «Кто на фото · текст SAM3» на cat / dog / robot и подключи фото этого существа.
  5) Длительность 1–30 с: до 3.4 с (81 кадр при 24 к/с) — один проход, длиннее — кусками по 81 кадру с перекрытием 5 кадров (как Base + Extend в официальном шаблоне) и цветосшивкой ColorTransfer. ▶ Запустить → Студия → Применить и передать → SaveVideo.
• ВЫХОДЫ: video (VIDEO — после подтверждения в Save Video), frames (IMAGE), fps (как у донора).
• РЕЖИМЫ. ⚡ Турбо — база SCAIL-2 int8 + LoRA lightx2v 0.8, DPO 1.0, relight 1.0: 6 шагов, cfg 1.0, euler — как официальный шаблон Int8 (в шаблоне без relight; relight 0 = как в шаблоне). 🎯 Максимум — база fp16 + DPO и relight: 40 шагов, cfg 5.0, без дистилла — точнее, но в разы дольше. Файлы у режимов разные (модель 16.7 или 32.8 ГБ), общие — SAM3.1, энкодер текста, CLIP vision, VAE, DPO и relight LoRA; «📥 Модели» качает только недостающее.
• ДЛИННЫЕ РОЛИКИ. Первые 81 кадр — один проход; дальше каждый кусок идёт по донору со сдвигом 76 кадров, привязывается к прошлому куску (previous_frames — 5 кадров якоря) и подтягивается по цвету к его последнему кадру (ColorTransfer reinhard_lab). Затем склейка и точное число кадров; звук донора — на всю длину; сид кусков = seed + номер куска.
• МАСКИ SAM3. «Кто в доноре» — текст для SAM3 на видео (human, man, woman, girl…); если людей несколько — уточни («man in blue jacket») или выбери индексы в «Индексах объектов» (0 или 0,2; пусто = все). «Кто на фото» — что вырезать с фото героя (human, girl…; для кота/пса/робота — cat / dog / robot и фото этого существа). «Порядок цветов» (left_to_right / area / none) — как назначать цвета объектам: цвета жёстко зашиты в обучение SCAIL-2, поэтому менять только если путаются люди. «Замена героя» выкл = режим анимации фото (референс повторяет движение, фон чёрный).
• ⚙ ЭКСПЕРТ: сид и 🎲; маски SAM3; сила движения и окно pose_start / pose_end (доля шагов); «начать с секунды» донора; шаги (0 = авто: 6 / 40); cfg (0 = авто: 1.0 / 5.0); shift; сила DPO и relight LoRA (0 = выкл); авто-заполнение сцены при пустом поле; цветосшивка между кусками; звук донора; негатив.
• ГРАБЛИ: разный план фото и донора — герой «плывёт» и меняется в размере; активная камера в доноре — хуже, статичная лучше; руки и мелкие предметы в движении — самое хрупкое место любой такой модели, помогает DPO LoRA и подробный промпт; на стыках кусков возможны мелкие различия мимики и деталей; больше пикселей (704p) или кусков — дольше и риск нехватки памяти.
• ✨ СТУДИЯ — весь ролик до/после со звуком во временном просмотре. Колесо или ± — масштаб, 1:1 — исходный размер, перетаскивание — перемещение, Пробел — оригинал, Esc — назад. Карточка действует с выбранного кадра. «Применить и передать» запускает выходы графа без повторной генерации. Новый запуск или перезапуск сервера сбрасывает ролик.
• МОДЕЛИ: официальные файлы Comfy-Org/SCAIL-2, Comfy-Org/sam3.1 и Comfy-Org/Wan-Animate-2 (общие) на Hugging Face — кнопка «📥 Модели». Лицензия — на странице авторов модели.`;

const HELP_EN = `🎭 Neron SCAIL — in-video character replacement with SCAIL-2 (ComfyUI 0.49+ kernel).

• WHAT IT IS. New hero photo + driving video → the person in the video is replaced by the hero from the photo: pose, expression, motion and the donor background are preserved, and the hero is blended into the scene lighting. An end-to-end model (SCAIL-2 by zai-org): no skeleton; SAM3.1 text-prompted masks tell who is who.
• HOW TO USE.
  1) LoadImage → photo: new hero photo. Match the donor framing (full body → full body, chest-up → chest-up) and keep the photo background clean. A batch adds extra reference views (the first photo is primary).
  2) LoadVideo → video: driving video where the hero is replaced. Any length — a piece for the clip length is taken from the start (or from "start at second" in ⚙ Expert).
  3) Scene (technical field): detailed English description of the OUTPUT video — who is in the frame now (looks, outfit), what they do, nearby objects and WHAT IS BEHIND THEM (the donor background and lighting). SCAIL-2 is trained on long descriptions; with an empty prompt it often copies the photo background instead of the donor's. The «✨ Fill scene» button under the field fills it from the photo and donor (Qwen3.5-9B via llama-server, GPU only; needs llama-server and a model in models/LLM). Empty with «Empty → fill the scene automatically» on — the engine fills it when you run. You can edit the text.
  4) Wish (optional mini-field under the scene): what you want to change in the frame, in any language — e.g. «a cat dances instead of the girl». The engine translates it and merges it with the scene description: the background and motion stay the donor's, while the frame shows what you asked for (a cat, a dog, a robot, another outfit…). Empty = plain replacement by the hero photo. For a non-human subject set «Who on the photo · SAM3 text» in ⚙ Expert to cat / dog / robot and connect a photo of that creature.
  5) Length 1–30 s: up to 3.4 s (81 frames at 24 fps) — one pass; longer — chunks of 81 frames with a 5-frame overlap (Base + Extend of the official template) and ColorTransfer colour matching. ▶ Run → Studio → Apply & send → SaveVideo.
• OUTPUTS: video (VIDEO — after approval into Save Video), frames (IMAGE), fps (same as the donor).
• MODES. ⚡ Turbo — SCAIL-2 int8 base + lightx2v 0.8, DPO 1.0, relight 1.0 LoRAs: 6 steps, cfg 1.0, euler — like the official Int8 template (the template has no relight; relight 0 = as in the template). 🎯 Maximum — fp16 base + DPO and relight: 40 steps, cfg 5.0, no distill — more accurate, much slower. The modes use different files (16.7 vs 32.8 GB model); shared files are SAM3.1, text encoder, CLIP vision, VAE, DPO and relight LoRA; «📥 Models» downloads only what is missing.
• LONG CLIPS. The first 81 frames run in one pass; each next chunk follows the donor with a 76-frame offset, continues from the previous chunk (previous_frames — 5 anchor frames) and matches its colour to the previous chunk's last frame (ColorTransfer reinhard_lab). Then frames are stitched to the exact count; donor audio spans the whole clip; chunk seeds = seed + chunk index.
• SAM3 MASKS. "Who in the donor" is the SAM3 text for the video (human, man, woman, girl…); with several people refine it ("man in blue jacket") or pick "Object indices" (0 or 0,2; empty = all). "Who on the photo" is what to cut out of the hero photo (human, girl…; for a cat/dog/robot use cat / dog / robot and a photo of that creature). "Palette order" (left_to_right / area / none) decides how colours are assigned: colours are baked into SCAIL-2 training, so change it only if people get mixed up. "Character replacement" off = photo animation mode (the reference copies the motion, black background).
• ⚙ EXPERT: seed and 🎲; SAM3 masks; pose strength and pose_start / pose_end window (share of steps); donor "start at second"; steps (0 = auto: 6 / 40); cfg (0 = auto: 1.0 / 5.0); shift; DPO and relight LoRA strength (0 = off); auto-fill of an empty scene; chunk colour lock; donor audio; negative prompt.
• GOTCHAS: different framing of photo and donor — the hero drifts and changes size; a moving camera in the donor is harder, static is better; hands and small objects in motion are the fragile spot of any such model — DPO LoRA and a detailed prompt help; chunk seams may show slight expression/detail changes; more pixels (704p) or chunks — slower and risk of running out of memory.
• ✨ STUDIO — preview the entire Before / After clip with audio. Wheel or ± to zoom, 1:1 for native size, drag to pan, Space for original, Esc to go back. Each card applies from its frame. Apply & send runs downstream nodes without re-rendering. A new run or restart drops the clip.
• MODELS: official Comfy-Org/SCAIL-2, Comfy-Org/sam3.1 and Comfy-Org/Wan-Animate-2 (shared) files on Hugging Face — the «📥 Models» button. License — on the model authors' page.`;

function showHelp() { ensureCss(); modalEl(getLang() === "en" ? HELP_EN : HELP_RU, true); }

// ---------- панель ноды ----------
function mountPanel(node, specs) {
    ensureCss();
    for (const w of (node.widgets || [])) hideWidget(w);
    const root = mkEl("div", "ns-root" + (isExpert(node) ? "" : " ns-simple"));
    node.__nsRoot = root;
    const panel = mkEl("div", "ns-panel"); root.appendChild(panel);
    for (const ev of ["pointerdown", "mousedown", "wheel", "keydown", "contextmenu"]) {
        root.addEventListener(ev, (e) => { if (e.target.closest("select,input,textarea,button")) e.stopPropagation(); }, { passive: true });
    }
    const head = mkEl("div", "ns-head");
    const title = mkEl("span", "", "🎭 Neron SCAIL");
    title.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    const headR = mkEl("span", "ns-head-r");
    const studioBtn = mkEl("button", "ns-btn ns-studio-btn"); studioBtn.type = "button";
    setT(studioBtn, ["✨ Студия", "✨ Studio"]);
    studioBtn.title = tr(["Студия: правь кадры готового ролика и сохраняй без перегенерации", "Studio: edit the rendered clip's frames and save without re-rendering"]);
    studioBtn.onclick = () => openStudio(node);
    const clockEl = mkEl("span", "ns-clock", "⏱ --:--"); clockEl.title = tr(["время генерации", "run time"]);
    const expertBtn = mkEl("button", "ns-btn ns-expert-btn"); expertBtn.type = "button";
    expertBtn.onclick = () => { node.properties = node.properties || {}; node.properties.neron_scail_expert = !isExpert(node); applyLang(); };
    const langBtn = mkEl("button", "ns-btn ns-lang"); langBtn.type = "button";
    langBtn.onclick = () => setLang(getLang() === "ru" ? "en" : "ru");
    headR.append(studioBtn, clockEl, expertBtn, langBtn);
    head.append(title, headR); panel.appendChild(head);

    // лента кадров в панели ноды: появляется, когда ролик лёг в память студии
    const strip = mkEl("div", "ns-strip");
    const stripH = mkEl("div", "ns-strip-h");
    const stripTitle = setT(mkEl("span"), ["✨ Студия · кадры в памяти — правь и сохраняй без перегенерации", "✨ Studio · clip in memory — edit & save without re-rendering"]);
    const stripOpen = mkEl("button"); stripOpen.type = "button"; setT(stripOpen, ["Открыть ✨", "Open ✨"]);
    stripOpen.onclick = () => openStudio(node);
    stripH.append(stripTitle, stripOpen);
    const stripRow = mkEl("div", "ns-strip-row");
    strip.append(stripH, stripRow);
    node.__nsRender = (meta) => {
        if (meta?.token !== node.__nsLastRender?.token) {
            node.__nsApproved = null;
            node.__nsStale = false;
            node.__nsMovies = {};
            node.__nsTime = 0;
            node.__nsDraft();
        }
        node.__nsLastRender = meta || null;
        stripRow.innerHTML = "";
        const thumbs = (meta && meta.thumbs) || [];
        if (!thumbs.length) { strip.classList.remove("on"); stripRow.innerHTML = ""; fit(); return; }
        for (const t of thumbs) {
            const im = mkEl("img"); im.src = t.url; im.loading = "lazy"; im.draggable = false;
            im.title = tr([`Кадр ${t.index + 1} · ${(+t.seconds).toFixed(2)} с — открыть в студии`, `Frame ${t.index + 1} · ${(+t.seconds).toFixed(2)} s — open in studio`]);
            im.onclick = () => openStudio(node, t.index);
            stripRow.append(im);
        }
        strip.classList.add("on");
        fit(true);
    };
    node.__nsRestore = () => { try { studioRestore(node); } catch (_) {} };

    const box = mkEl("div", "ns-ctl"); panel.appendChild(box);
    const statusEl = mkEl("div", "ns-status"); panel.appendChild(statusEl);
    panel.insertBefore(strip, statusEl);
    const savedEl = mkEl("div", "ns-saved"); savedEl.style.display = "none";
    node.__nsDraft = () => {
        setT(stripTitle, ["Исходные кадры · черновик, выход закрыт", "Original frames · draft, output on hold"]);
        savedEl.style.display = "none";
        const graph = node.graph;
        for (const link of node.outputs?.[0]?.links || []) {
            const target = graph?.getNodeById(graph.links[link]?.target_id);
            if (target?.type !== "SaveVideo") continue;
            const player = target.widgets?.find(w => w.name === "video-preview")?.element?.querySelector("video");
            if (player?.getAttribute("src")) {
                player.pause(); player.removeAttribute("src"); player.load();
            }
            if (!app.nodeOutputs?.[target.id]) continue;
            const outputs = {...app.nodeOutputs};
            delete outputs[target.id];
            app.nodeOutputs = outputs;
            target.setDirtyCanvas(true, true);
        }
    };
    panel.insertBefore(savedEl, statusEl);
    node.__nsSaved = (r) => {
        setT(stripTitle, ["Исходные кадры · правки переданы в граф ✓", "Original frames · edits sent to graph ✓"]);
        if (!r?.file) return;
        const a = mkEl("a", "ns-st-link"); a.href = r.url; a.target = "_blank"; a.rel = "noopener";
        a.textContent = `💾 ${tr(["Сохранено графом", "Saved by graph"])}: output/${r.file}` +
            (r.size_mb != null ? ` (${r.size_mb} ${tr(["МБ", "MB"])})` : "");
        savedEl.innerHTML = ""; savedEl.append(a); savedEl.style.display = "";
        try { fit(true); } catch (_) {}
    };
    const barEl = mkEl("div", "ns-bar"); barEl.innerHTML = "<i></i>"; panel.appendChild(barEl);
    const barFill = barEl.querySelector("i");

    // ---------- статус ----------
    let lastStatus = { pair: S.idle, cls: "", suffix: "" };
    function renderStatus() {
        statusEl.textContent = tr(lastStatus.pair) + (lastStatus.suffix || "");
        statusEl.className = "ns-status " + (lastStatus.cls || "");
    }
    function setStatus(pair, cls = "", suffix = "") {
        lastStatus = { pair: asPair(pair), cls, suffix };
        renderStatus();
        fit();
    }
    node.__nsStart = () => { barFill.style.width = "0%"; setStatus(S.busy, "busy"); };
    node.__nsStage = (d) => {
        if (!d || !d.stage) return;
        const sfx = d.total > 1 ? ` · ${d.i}/${d.total}` : "";
        if (d.total > 1) barFill.style.width = Math.min(100, (d.i / d.total) * 100).toFixed(1) + "%";
        setStatus(asPair(d.stage), "busy", sfx);
    };
    node.__nsStep = (value, max) => {
        const pct = max ? Math.min(100, (value / max) * 100) : 0;
        barFill.style.width = pct.toFixed(1) + "%";
        setStatus(asPair(CLOCK.stage || S.gen), "busy", max ? ` · ${value}/${max}` : "");
    };
    node.__nsDone = (r) => {
        if (r === "ok") {
            barFill.style.width = "100%";
            setStatus(node.__nsSending ? S.ok : ["Черновик готов · открой Студию", "Draft ready · open Studio"], "ok");
        }
        else if (r === "error") setStatus(S.err, "err");
        else setStatus(S.stop, "");
    };
    node.__nsClock = () => {
        const c = CLOCK;
        let big = "⏱ --:--", cls = "";
        if (c.running) { big = (c.approx ? "⏱ ≥" : "⏱ ") + fmt(Date.now() - c.start); cls = "run"; }
        else if (c.start) { big = "⏱ " + fmt(c.end - c.start); cls = c.result === "ok" ? "done" : "err"; }
        clockEl.textContent = big; clockEl.className = "ns-clock " + cls;
    };
    node.__nsState = () => ({ statusPair: lastStatus.pair, statusCls: lastStatus.cls, suffix: lastStatus.suffix, running: CLOCK.running });

    // ===== ГЛАВНОЕ =====
    box.append(uiSection(["ГЛАВНОЕ / MAIN", "ГЛАВНОЕ / MAIN"], "#2d6a4f"));
    box.append(uiNote(["Запустить → черновик в Студии. Проверь кадры и нажми «Применить и передать». Видео сохранит подключённая нода Save Video. Новый запуск заменит черновик.",
                       "Run → Studio draft. Review frames and click Apply & send. Connect Save Video to save the result. A new run replaces the draft."], "blue"));
    const PROMPT_PH = ["Техническое описание сцены (англ.): кто на фото, во что одет, что делает в доноре и ЧТО ВОКРУГ (фон донора). Пусто — нажми «✨ Заполнить сцену» или включи авто-заполнение. Например: A young woman with red hair in a yellow raincoat walks along a rainy street holding a black umbrella.",
                       "Technical scene description (English): who is in the photo, outfit, action in the donor and WHAT IS AROUND (the donor background). Empty — click «✨ Fill scene» or enable auto-fill. E.g. A young woman with red hair in a yellow raincoat walks along a rainy street holding a black umbrella."];
    const promptArea = uiArea(node, "prompt", ["Сцена (англ., заполняется само)", "Scene (English, auto-filled)"], 3, PROMPT_PH);
    box.append(promptArea.row);

    // ✨ описание сцены (Qwen3.5-9B через llama-server, только GPU; необязательно)
    const CAP = { busy: false };
    const capRow = mkEl("div", "ns-caprow");
    const capBtn = uiButton(["✨ Заполнить сцену", "✨ Fill scene"], () => captionScene(), "");
    const capSt = mkEl("span", "ns-capst", "");
    capRow.append(capBtn, capSt);
    promptArea.row.append(capRow);
    function setCap(pair, cls = "") { capSt.dataset.t = JSON.stringify(asPair(pair)); capSt.textContent = tr(pair); capSt.className = "ns-capst " + cls; }
    function capHint() {
        capBtn.title = tr(["Заполнит техническое поле «Сцена» по фото героя (LoadImage → photo) и кадрам видео-донора (LoadVideo → video): кто теперь в кадре, что делает и ЧТО ВОКРУГ (фон донора). Qwen3.5-9B через llama-server, только GPU. Нужны llama-server и vision-модель в models/LLM (есть в пакете Neron H3 Full Pipeline).",
                           "Fills the technical «Scene» field from the hero photo (LoadImage → photo) and driving video frames (LoadVideo → video): who is in the frame, what they do and WHAT IS AROUND (the donor background). Qwen3.5-9B via llama-server, GPU only. Needs llama-server and a vision model in models/LLM (from Neron H3 Full Pipeline)."]);
    }
    async function captionScene() {
        if (CAP.busy) return;
        const img = upSourceFile(node, "photo", ["image"]);
        if (!img) { setCap(["⚠ Подключи фото к входу photo (LoadImage → photo) — опишу его.", "⚠ Connect a photo to the photo input (LoadImage → photo) — I'll describe it."], "err"); try { fit(); } catch (_) {} return; }
        const vid = upSourceFile(node, "video", ["file", "video"]);
        CAP.busy = true; capBtn.disabled = true;
        const t0 = Date.now();
        const tick = setInterval(() => setCap([`👁 Смотрю фото и донора… ${((Date.now() - t0) / 1000).toFixed(0)} с`, `👁 Looking at the photo and donor… ${((Date.now() - t0) / 1000).toFixed(0)} s`], "busy"), 500);
        setCap(["👁 Смотрю фото и донора… (Qwen3.5-9B, ~10–40 с)", "👁 Looking at the photo and donor… (Qwen3.5-9B, ~10–40 s)"], "busy");
        try {
            const skip = Number(wget(node, "skip_sec")?.value ?? 0) || 0;
            const seconds = Number(wget(node, "seconds")?.value ?? 5) || 5;
            const r = await api.fetchApi("/neron_scail/caption", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: img, video: vid || "", skip, seconds }) });
            let d = {};
            try { d = await r.json(); } catch (_) {}
            if (!r.ok || !d.ok) throw new Error(d.error || ("HTTP " + r.status));
            wset(node, "prompt", d.prompt || "");
            sync();
            const okTxt = d.cached ? ["✅ сцена заполнена (из кэша)", "✅ scene filled (cached)"]
                                   : [`✅ сцена заполнена · ${Number(d.seconds || 0).toFixed(0)} с`, `✅ scene filled · ${Number(d.seconds || 0).toFixed(0)} s`];
            setCap(okTxt, "ok");
        } catch (e) {
            const m = String((e && e.message) || e);
            setCap(["❌ " + m, "❌ " + m], "err");
            console.warn("[Neron SCAIL] caption:", m);
        } finally {
            clearInterval(tick); CAP.busy = false; capBtn.disabled = false;
            try { fit(); } catch (_) {}
        }
    }
    const autoPrT = uiToggle(node, "auto_prompt", ["Пусто → заполнить сцену автоматически", "Empty → fill the scene automatically"], () => sync());
    box.append(autoPrT.row);

    // мини-поле «пожелание»: что пользователь хочет изменить в кадре (по-русски можно)
    const ideaInp = uiText("idea", ["Пожелание (необязательно)", "Wish (optional)"], ["Например: кот танцует вместо девушки / E.g. a cat dances instead of the girl"]);
    box.append(ideaInp.row);
    const ideaNote = uiNote(["Пиши как удобно (хоть по-русски): движок сам переведёт и склеит пожелание с описанием сцены. Пусто — обычная замена героем с фото. Заменяешь героя на кота/пса/робота? В ⚙ Эксперте поставь «Кто на фото · текст SAM3» = cat / dog / robot и подключи фото этого существа.",
                             "Write it however you like: the engine translates it and merges it with the scene description. Empty = plain replacement by the hero photo. Replacing the hero with a cat/dog/robot? In ⚙ Expert set «Who on the photo · SAM3 text» to cat / dog / robot and connect a photo of that creature."], "blue");
    box.append(ideaNote);

    const secSl = uiSlider(node, "seconds", ["Длительность, с", "Length, s"], 1, 30, 0.1, () => sync());
    box.append(secSl.row);
    const secNote = uiNote(["", ""], "blue");
    box.append(secNote);
    function updateSecNote() {
        const sec = Number(wget(node, "seconds")?.value ?? 5);
        const q = String(wget(node, "quality")?.value || "");
        const turbo = !q.startsWith("🎯");
        const F = Math.min(Math.max(1, Math.round(sec * 24)), 30 * 24);
        const plan = planChunksJS(F);
        const n = plan.length || 1;
        const gen = plan.reduce((a, b) => a + b, 0) || F;
        // очень грубая оценка для 512p: подготовка куска + кадры; точное время видно в часах ноды
        const est = Math.max(1, Math.round(n * (turbo ? 40 : 60) + gen * (turbo ? 2.2 : 14)));
        const mm = Math.floor(est / 60), ss = est % 60;
        const fRu = mm ? `≈ ${mm} мин ${String(ss).padStart(2, "0")} с` : `≈ ${ss} с`;
        const fEn = mm ? `≈ ${mm} min ${String(ss).padStart(2, "0")} s` : `≈ ${ss} s`;
        if (n <= 1) {
            setT(secNote, [`≈ ${F} кадров (донор 24 к/с) · один проход · оценка для 512p ${fRu}`, `≈ ${F} frames (24 fps donor) · one pass · 512p estimate ${fEn}`]);
        } else {
            setT(secNote, [`≈ ${F} кадров (донор 24 к/с) · кусков ${n}: ${plan.join(" + ")} · оценка для 512p ${fRu}`, `≈ ${F} frames (24 fps donor) · ${n} chunks: ${plan.join(" + ")} · 512p estimate ${fEn}`]);
        }
    }
    const sizeSel = uiSelect(node, "size", ["Размер кадра", "Frame size"], specs.size?.options, () => sync());
    box.append(sizeSel.row);
    // «🔧 свой размер»: поля ширины и высоты прямо под выбором размера
    const manualSize = (specs.size?.options || []).find((o) => String(o).includes("🔧")) || "🔧 свой размер / 🔧 custom size";
    const customRow = mkEl("div", "ns-row");
    customRow.append(setT(mkEl("label"), ["Ширина × Высота, пикс", "Width × Height, px"]));
    const wInp = mkEl("input"); wInp.type = "number"; wInp.min = "128"; wInp.max = "1536"; wInp.step = "32"; wInp.value = "896";
    const hInp = mkEl("input"); hInp.type = "number"; hInp.min = "128"; hInp.max = "1536"; hInp.step = "32"; hInp.value = "512";
    wInp.title = tr(["От 128 до 1536 пикселей, кратно 32", "128 to 1536 px, multiple of 32"]);
    hInp.title = wInp.title;
    const clampDim = (v, dflt) => {
        let x = Number(v);
        if (!isFinite(x) || x <= 0) x = dflt;
        x = Math.round(x / 32) * 32;
        return Math.max(128, Math.min(1536, x));
    };
    const commitDim = () => {
        const curW = Number(wget(node, "width")?.value ?? 896), curH = Number(wget(node, "height")?.value ?? 512);
        const nw = clampDim(wInp.value, curW), nh = clampDim(hInp.value, curH);
        wInp.value = String(nw); hInp.value = String(nh);
        if (nw !== curW) wset(node, "width", nw);
        if (nh !== curH) wset(node, "height", nh);
        sync();
    };
    for (const inp of [wInp, hInp]) {
        inp.onchange = commitDim;
        inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); commitDim(); inp.blur(); } };
    }
    customRow.append(wInp, mkEl("span", "ns-x", "×"), hInp);
    customRow.style.display = "none";
    box.append(customRow);
    const qSel = uiSelect(node, "quality", ["Режим", "Mode"], specs.quality?.options, () => sync());
    box.append(qSel.row);
    const qNote = uiNote(["", ""], "blue");
    box.append(qNote);

    // одноростковое текстовое поле виджета
    function uiText(name, pair, placeholder) {
        const row = mkEl("div", "ns-row");
        row.append(setT(mkEl("label"), pair));
        const inp = mkEl("input"); inp.type = "text"; inp.spellcheck = false;
        if (placeholder) { inp.dataset.ph = JSON.stringify(asPair(placeholder)); inp.placeholder = tr(placeholder); }
        inp.oninput = () => wset(node, name, inp.value);
        row.append(inp);
        return { row, el: inp, set(v) { if (document.activeElement !== inp) inp.value = String(v ?? ""); } };
    }

    // ===== ⚙ ЭКСПЕРТ =====
    const expSeed = mkEl("div", "ns-exp ns-ctl");
    expSeed.append(uiSection(["СИД / SEED", "СИД / SEED"], "#6b4a8a"));
    const seedRow = mkEl("div", "ns-seedrow");
    const seedLab = setT(mkEl("label"), ["Сид", "Seed"]);
    const seedInp = mkEl("input"); seedInp.type = "number"; seedInp.min = "0"; seedInp.step = "1";
    seedInp.onchange = () => { const v = Number(seedInp.value); if (isFinite(v)) wset(node, "seed", Math.max(0, Math.trunc(v))); };
    const dice = uiButton(["🎲", "🎲"], () => { wset(node, "seed", Math.floor(Math.random() * 0xFFFFFFFF)); sync(); });
    seedRow.append(seedLab, seedInp, dice); expSeed.append(seedRow);
    box.append(expSeed);

    const expMasks = mkEl("div", "ns-exp ns-ctl");
    expMasks.append(uiSection(["МАСКИ SAM3 / SAM3 MASKS", "МАСКИ SAM3 / SAM3 MASKS"], "#5a4a2a"));
    const drvObj = uiText("sam3_video_object", ["Кого меняем в доноре · текст SAM3", "Who to replace in the donor · SAM3 text"], ["human"]);
    const refObj = uiText("sam3_image_object", ["Кто на фото · текст SAM3", "Who on the photo · SAM3 text"], ["human"]);
    const objIdx = uiText("object_indices", ["Индексы объектов (пусто = все)", "Object indices (empty = all)"], ["0 или 0,2 / 0 or 0,2"]);
    const sortSel = uiSelect(node, "sort_by", ["Порядок цветов", "Palette order"], specs.sort_by?.options, () => sync());
    const replT = uiToggle(node, "replacement", ["Замена героя (выкл = анимация фото)", "Character replacement (off = photo animation)"], () => sync());
    expMasks.append(drvObj.row, refObj.row, objIdx.row, sortSel.row, replT.row);
    expMasks.append(uiNote(["«human» / «girl» / «man» — кого выделить SAM3; при нескольких людях уточни («man in blue jacket») или выбери индексы (0, 0,2). Цвета объектов зашиты в обучение SCAIL-2 — «Порядок цветов» меняй, только если люди путаются.",
                           "«human» / «girl» / «man» — who SAM3 should segment; with several people refine it («man in blue jacket») or pick indices (0, 0,2). Object colours are baked into SCAIL-2 training — change «Palette order» only if people get mixed up."]));
    box.append(expMasks);

    const expMotion = mkEl("div", "ns-exp ns-ctl");
    expMotion.append(uiSection(["ДВИЖЕНИЕ И ДОНОР / MOTION & DONOR", "ДВИЖЕНИЕ И ДОНОР / MOTION & DONOR"], "#2e6f5e"));
    const poseStrSl = uiSlider(node, "pose_strength", ["Сила движения", "Pose strength"], 0, 2, 0.05, () => sync()); expMotion.append(poseStrSl.row);
    const poseStartSl = uiSlider(node, "pose_start", ["Окно движения · с шага", "Pose window · start"], 0, 1, 0.05, () => sync()); expMotion.append(poseStartSl.row);
    const poseEndSl = uiSlider(node, "pose_end", ["Окно движения · до шага", "Pose window · end"], 0, 1, 0.05, () => sync()); expMotion.append(poseEndSl.row);
    const skipSl = uiSlider(node, "skip_sec", ["Начать с секунды донора", "Start at donor second"], 0, 60, 0.1, () => sync()); expMotion.append(skipSl.row);
    expMotion.append(uiNote(["1.0 — как обучено. Окно движения: доля шагов, на которых работает поза (0 → 1 = все шаги). «Начать с секунды» — выбрать лучший кусок длинного донора.",
                              "1.0 is the trained behaviour. Pose window: share of sampling steps where pose conditioning runs (0 → 1 = all steps). Start at second: pick the best piece of a long donor."]));
    box.append(expMotion);

    const expGen = mkEl("div", "ns-exp ns-ctl");
    expGen.append(uiSection(["ГЕНЕРАЦИЯ / GENERATION", "ГЕНЕРАЦИЯ / GENERATION"], "#2f5f8a"));
    const stepsSl = uiSlider(node, "steps", ["Шаги (0 = авто: 6 / 40)", "Steps (0 = auto: 6 / 40)"], 0, 60, 1, () => sync()); expGen.append(stepsSl.row);
    const cfgSl = uiSlider(node, "cfg", ["CFG (0 = авто: 1.0 / 5.0)", "CFG (0 = auto: 1.0 / 5.0)"], 0, 10, 0.1, () => sync()); expGen.append(cfgSl.row);
    const shiftSl = uiSlider(node, "shift", ["Shift (в шаблоне 5.0)", "Shift (template 5.0)"], 0, 20, 0.5, () => sync()); expGen.append(shiftSl.row);
    const dpoSl = uiSlider(node, "dpo_lora", ["DPO LoRA (кисти, лицо)", "DPO LoRA (hands, face)"], 0, 2, 0.05, () => sync()); expGen.append(dpoSl.row);
    const relightSl = uiSlider(node, "relight_lora", ["Relight LoRA (свет донора)", "Relight LoRA (donor lighting)"], 0, 2, 0.05, () => sync()); expGen.append(relightSl.row);
    const colour = uiSlider(node, "color_lock", ["Цветосшивка кусков · 0 = выкл", "Chunk colour lock · 0 = off"], 0, 1, .05, () => sync()); expGen.append(colour.row);
    const keepAudioT = uiToggle(node, "keep_audio", ["Звук донора в результат", "Mux donor audio"], () => sync()); expGen.append(keepAudioT.row);
    expGen.append(uiNote(["DPO 1.0 — как в официальном шаблоне; relight 1.0 — по README модели для замены (в официальном шаблоне его нет; 0 = как в шаблоне). 0 — выключить LoRA; на выбор фона промпт важнее: пустой промпт тянет фон с фото даже с relight 0. Цветосшивка подтягивает хвост куска к последнему кадру прошлого (ColorTransfer reinhard_lab). Звук: модель его не генерирует — прикладывается дорожка донора, обрезанная под длину ролика.",
                          "DPO 1.0 matches the official template; relight 1.0 is recommended by the model README for replacement (the official template does not use it; 0 = as in the template). 0 turns a LoRA off; the prompt matters more: an empty prompt copies the photo background even at relight 0. Colour lock matches a chunk's tail to the previous chunk's last frame (ColorTransfer reinhard_lab). Audio: the model generates no sound — the donor track is muxed, trimmed to the clip length."], "blue"));
    box.append(expGen);

    const expNeg = mkEl("div", "ns-exp ns-ctl");
    expNeg.append(uiSection(["НЕГАТИВ / NEGATIVE", "НЕГАТИВ / NEGATIVE"], "#7a3f3f"));
    const negArea = uiArea(node, "negative", ["Негативный промпт (в шаблоне SCAIL-2 пустой)", "Negative prompt (empty in the SCAIL-2 template)"], 2);
    expNeg.append(negArea.row);
    expNeg.append(uiNote(["В официальном шаблоне SCAIL-2 пустой — обычно не трогают.", "Empty in the official SCAIL-2 template — usually left as is."]));
    box.append(expNeg);

    // КНОПКИ
    const foot = mkEl("div", "ns-btns");
    const modelsBtn = uiButton(["📥 Модели", "📥 Models"], () => openModelsDialog(packOfQuality(wget(node, "quality")?.value), false), "");
    node.__nsModelsLabel = () => {
        const s = statusForQuality(DL.status, wget(node, "quality")?.value);
        const pair = modelsLabel(s);
        modelsBtn.dataset.t = JSON.stringify(pair); modelsBtn.textContent = tr(pair);
    };
    foot.append(modelsBtn);
    foot.append(uiButton(["↺ Сброс", "↺ Reset"], () => resetAll(node, specs)));
    foot.append(uiButton(["❓ Справка", "❓ Help"], () => showHelp()));
    box.append(foot);

    // ---------- синхронизация ----------
    const selectRefs = [
        [sizeSel.el, "size"], [qSel.el, "quality"], [sortSel.el, "sort_by"],
    ];
    function applyLang() {
        root.classList.toggle("ns-simple", !isExpert(node));
        relabelTree(root);
        expertBtn.classList.toggle("on", isExpert(node));
        expertBtn.textContent = tr(["⚙ Эксперт", "⚙ Expert"]);
        expertBtn.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]);
        const dimTip = tr(["От 128 до 1536 пикселей, кратно 32", "128 to 1536 px, multiple of 32"]);
        wInp.title = hInp.title = dimTip;
        langBtn.textContent = getLang() === "en" ? "🌐 EN" : "🌐 RU";
        langBtn.title = tr(["Переключить язык (RU/EN)", "Switch language (RU/EN)"]);
        try { capHint(); } catch (_) {}
        for (const [sel, name] of selectRefs) {
            const cur = sel.value;
            fillSelect(sel, specs[name]?.options || []);
            if (cur) sel.value = cur;
        }
        sync();
        fit(true);
    }
    function sync() {
        relabelTree(root);
        const g = (n, d) => { const w = wget(node, n); return w ? w.value : d; };
        promptArea.set(g("prompt", ""));
        autoPrT.set(g("auto_prompt", true) !== false);
        ideaInp.set(g("idea", ""));
        secSl.set(Number(g("seconds", 5)));
        sizeSel.set(g("size", specs.size?.options?.[0]));
        qSel.set(g("quality", specs.quality?.options?.[0]));
        const q = String(g("quality", ""));
        setPair(qNote, q.startsWith("🎯")
            ? ["🎯 Максимум: fp16 + DPO/relight · 40 шагов, cfg 5.0 · точнее, но в разы дольше турбо (без дистилла, 40 шагов — точное время покажет таймер в шапке).",
               "🎯 Maximum: fp16 + DPO/relight · 40 steps, cfg 5.0 · more accurate but much slower than turbo (no distill, 40 steps — the header clock shows the real time)."]
            : ["⚡ Турбо: int8 + lightx2v 0.8, DPO 1.0, relight 1.0 (можно 0) · 6 шагов, cfg 1.0 · замер: ≈ 1 мин 45 с на 48 кадров 896×512, ≈ 5 мин на 121 кадр (2 куска) на RTX 5070 Ti 16 ГБ.",
               "⚡ Turbo: int8 + lightx2v 0.8, DPO 1.0, relight 1.0 (0 allowed) · 6 steps, cfg 1.0 · measured: ≈ 1 min 45 s for 48 frames at 896×512, ≈ 5 min for 121 frames (2 chunks) on an RTX 5070 Ti 16 GB."]);
        if (document.activeElement !== seedInp) seedInp.value = String(g("seed", 42));
        const szVal = String(g("size", ""));
        const isCustomSize = szVal === manualSize || szVal.includes("🔧");
        customRow.style.display = isCustomSize ? "" : "none";
        if (isCustomSize) {
            if (document.activeElement !== wInp) wInp.value = clampDim(g("width", 896), 896);
            if (document.activeElement !== hInp) hInp.value = clampDim(g("height", 512), 512);
        }
        stepsSl.set(Number(g("steps", 0))); cfgSl.set(Number(g("cfg", 0))); shiftSl.set(Number(g("shift", 5.0)));
        dpoSl.set(Number(g("dpo_lora", 1.0))); relightSl.set(Number(g("relight_lora", 1.0)));
        poseStrSl.set(Number(g("pose_strength", 1.0))); poseStartSl.set(Number(g("pose_start", 0.0)));
        poseEndSl.set(Number(g("pose_end", 1.0)));
        skipSl.set(Number(g("skip_sec", 0.0)));
        colour.set(Number(g("color_lock", 1.0)));
        keepAudioT.set(!!g("keep_audio", true));
        replT.set(g("replacement", true) !== false);
        drvObj.set(g("sam3_video_object", "human")); refObj.set(g("sam3_image_object", "human"));
        objIdx.set(g("object_indices", ""));
        sortSel.set(g("sort_by", "left_to_right"));
        negArea.set(g("negative", ""));
        updateSecNote();
        node.__nsModelsLabel?.();
        for (const f of (node.__nsHooks || [])) { try { f(); } catch (_) {} }
        renderStatus();
        fit();
    }
    node.__nsSync = () => { try { sync(); } catch (_) {} };
    node.__nsApplyLang = applyLang;
    node.__nsSpecs = specs;

    // размер ноды
    let raf = 0, fittedAttached = false;
    const height = () => Math.ceil(panel.scrollHeight) + 12;
    const fit = (force) => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
            if (!domVisible(root)) { fittedAttached = false; return; }
            fittedAttached = true;
            try {
                const w = Math.max(node.size?.[0] || 440, 440);
                const sz = node.computeSize();
                if (force || Math.abs((node.size?.[1] || 0) - sz[1]) > 1) node.setSize([w, sz[1]]);
            } catch (_) {}
            try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
        });
    };
    const dw = node.addDOMWidget("ns_ui", "ns_ui", root, {
        serialize: false, hideOnZoom: false, getMinHeight: height, getHeight: height,
    });
    if (dw) { dw.serialize = false; dw.computeSize = () => [Math.max(node.size?.[0] || 440, 440), height()]; }
    const odf = node.onDrawForeground;
    node.onDrawForeground = function () { if (!fittedAttached && domVisible(root)) fit(false); return odf?.apply(this, arguments); };
    const visTmr = setInterval(() => {
        if (!(app.graph?._nodes || []).includes(node)) { clearInterval(visTmr); return; }
        if (!fittedAttached && domVisible(root)) fit(false);
    }, 450);
    window.addEventListener("neron-scail-lang", applyLang);

    node.__nsFit = fit;
    node.__nsClock();
    sync();
    applyLang();
    setTimeout(() => fit(true), 60);
    setTimeout(() => fit(true), 350);
    setTimeout(() => node.__nsRestore?.(), 500);
}

function resetAll(node, specs) {
    for (const w of node.widgets || []) {
        const o = specs[w.name];
        if (!o || !("default" in o)) continue;
        w.value = o.default;
        try { w.callback?.(w.value, app.canvas, node, [0, 0], null); } catch (_) {}
    }
    try { node.__nsSync?.(); node.__nsFit?.(true); } catch (_) {}
}


// CSS студии (инжектится один раз при первом узле)
function ensureStudioCss() {
    if (document.getElementById("ns-st-css")) return;
    const st = document.createElement("style");
    st.id = "ns-st-css";
    st.textContent = `
/* ——— лента кадров в панели ноды ——— */
.ns-studio-btn{background:#3b2a12;border-color:#c98a2b;color:#ffd9a6}
.ns-strip{display:none;flex-direction:column;gap:4px;background:#141a16;border:1px solid #2e4a3a;border-radius:7px;padding:5px 6px}
.ns-strip.on{display:flex}
.ns-strip-h{display:flex;align-items:center;justify-content:space-between;gap:6px;color:#9fd9b4;font-size:10px}
.ns-strip-h button{flex:none;background:#1f3a2c;border:1px solid #2f855a;border-radius:999px;color:#d8ffe9;font-size:10px;padding:1px 8px;cursor:pointer}
.ns-strip-h button:hover{background:#28503c}
.ns-strip-row{display:flex;gap:4px;overflow-x:auto;padding-bottom:2px}
.ns-strip-row img{height:56px;flex:0 0 auto;border-radius:4px;border:1px solid #3a4a40;cursor:pointer;display:block;transition:transform .12s,border-color .12s}
.ns-strip-row img:hover{transform:scale(1.06);border-color:#f0a030}
/* ——— оверлей студии ——— */
.ns-st{position:fixed;inset:0;z-index:99980;overflow:auto;padding:16px;color:#e9e2d6;font:13px/1.4 sans-serif;background:radial-gradient(1100px 620px at 78% -8%,rgba(240,160,48,.16),transparent 62%),radial-gradient(800px 500px at 0% 100%,rgba(70,130,200,.10),transparent 60%),rgba(7,9,13,.9);backdrop-filter:blur(9px);animation:ns-st-fade .18s ease-out}
.ns-st *{box-sizing:border-box}
.ns-st-in{width:min(1480px,100%);min-height:calc(100vh - 32px);display:flex;flex-direction:column;gap:12px;margin:0 auto;animation:ns-st-rise .22s ease-out}
.ns-st-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-height:34px}
.ns-st-title{font:800 18px sans-serif;letter-spacing:.4px;background:linear-gradient(90deg,#ffe2b8,#f0a030 58%,#ff8a5c);-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.ns-st-meta{color:#97a5b6;font-size:12px;flex:1 1 180px;min-width:0}
.ns-st-banner{border:1px solid #7a5a24;background:#2a2112;color:#f0c680;border-radius:9px;padding:8px 12px;font-size:12px}
.ns-st-body{display:flex;gap:14px;align-items:flex-start;flex:1;min-height:0}
.ns-st-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.ns-st-side{flex:0 0 324px;display:flex;flex-direction:column;gap:10px}
@media (max-width:1020px){.ns-st-body{flex-direction:column}.ns-st-main,.ns-st-side{flex:none;width:100%}}
.ns-st-tools{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.ns-st-tools .ns-st-btn[aria-pressed=true]{color:#ffd693;border-color:#ed9c34;background:#48331d}
.ns-st-tools output{min-width:48px;text-align:center;font-variant-numeric:tabular-nums}
.ns-st-main .ns-st-view{height:clamp(175px,calc(100dvh - 245px),1000px);min-height:0;padding:0;flex:none}
.ns-st-view .ns-st-cmp{flex:none;transform-origin:center}
.ns-st-view .ns-st-cmp img.ns-st-fafter{width:100%;height:100%;max-height:none}
.ns-st-main:fullscreen{background:#101116;padding:10px;overflow:auto}
.ns-st-main:fullscreen .ns-st-view{flex:1;min-height:140px}
@media(min-width:1021px){.ns-st-main:not(:fullscreen) .ns-st-view{resize:vertical;min-height:160px;max-height:95dvh}}
@media(max-width:620px){.ns-st{padding:6px}.ns-st-title{font-size:15px;white-space:normal}.ns-st-tools .ns-st-btn{padding:5px 7px}.ns-st-main .ns-st-stat{white-space:normal}.ns-st-top{gap:4px}}
@media(max-width:1020px){.ns-st-main .ns-st-view{height:45dvh}.ns-st-body:has(.ns-st-view) .ns-st-main{position:sticky;top:0;z-index:8;background:#101116}.ns-st-main:has(.ns-st-view) .ns-st-foot{display:none}}
@media(max-height:540px){.ns-st-body:has(.ns-st-view) .ns-st-main{position:static}}
.ns-st-box{background:linear-gradient(180deg,rgba(34,32,30,.92),rgba(20,20,24,.92));border:1px solid #3d3a38;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:7px;box-shadow:0 8px 24px rgba(0,0,0,.28)}
.ns-st-h{font:700 11px sans-serif;letter-spacing:.8px;text-transform:uppercase;color:#f0b46a}
.ns-st-note{color:#93a2b4;font-size:11px;line-height:1.45}
.ns-st-stat{color:#a4b2c2;font-size:11px;margin-left:auto;white-space:nowrap}
.ns-st-stat.busy{color:#f0c674}
.ns-st-stat.err{color:#ff8b7b;white-space:pre-wrap;white-space-collapse:preserve-breaks}
.ns-st-tabs{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ns-st-tab{border:1px solid #4a4338;background:#1d1c1a;color:#cfc3b0;border-radius:999px;padding:6px 15px;font:700 12px sans-serif;cursor:pointer;transition:all .15s}
.ns-st-tab:hover{border-color:#c98a2b;color:#ffe0b0}
.ns-st-tab.on{background:linear-gradient(180deg,#6a4a17,#3f2c0e);border-color:#f0a030;color:#fff2d6;box-shadow:0 0 14px rgba(240,160,48,.22)}
.ns-st-tabbody{min-height:160px}
.ns-st-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px}
.ns-st-grid.th{grid-template-columns:repeat(auto-fill,minmax(120px,1fr))}
.ns-st-pv{position:relative;border-radius:11px;overflow:hidden;border:1px solid #3a3840;background:#0e1014;cursor:pointer;transition:transform .15s,border-color .15s,box-shadow .15s;box-shadow:0 4px 16px rgba(0,0,0,.35)}
.ns-st-pv:hover{transform:translateY(-2px);border-color:#f0a030;box-shadow:0 10px 26px rgba(0,0,0,.5),0 0 0 1px rgba(240,160,48,.35)}
.ns-st-pv img.ns-st-after{display:block;width:100%;height:auto;user-select:none;-webkit-user-drag:none}
.ns-st-pv img.ns-st-before{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 calc(100% - var(--p,50%)) 0 0);pointer-events:none;user-select:none}
.ns-st-line{position:absolute;top:0;bottom:0;left:var(--p,50%);width:2px;margin-left:-1px;background:linear-gradient(#ffe0b0,#f0a030);box-shadow:0 0 8px rgba(0,0,0,.8);pointer-events:none;z-index:3}
.ns-st-badge{position:absolute;left:8px;top:8px;z-index:4;background:rgba(8,10,14,.72);border:1px solid rgba(240,160,48,.35);color:#ffe0b0;border-radius:999px;padding:1px 8px;font:700 11px ui-monospace,Consolas,monospace;pointer-events:none}
.ns-st-badge.r{left:auto;right:8px;border-color:#4a5566;color:#c9d6e6;font:600 10px sans-serif;opacity:0;transition:opacity .15s}
.ns-st-pv:hover .ns-st-badge.r{opacity:1}
.ns-st-pv-rng{position:absolute;left:8px;right:8px;bottom:8px;width:calc(100% - 16px);z-index:5;accent-color:#f0a030;opacity:0;transition:opacity .15s;cursor:ew-resize}
.ns-st-pv:hover .ns-st-pv-rng,.ns-st-pv-rng:active{opacity:.95}
.ns-st-load{display:flex;align-items:center;justify-content:center;gap:10px;min-height:180px;color:#c9b89a;font-size:12px}
.ns-st-spin{display:inline-block;width:18px;height:18px;border:2px solid rgba(240,160,48,.25);border-top-color:#f0a030;border-radius:50%;animation:ns-st-spin .8s linear infinite;flex:none}
.ns-st-err{border:1px solid #6a322c;background:#2a1716;color:#ffb0a4;border-radius:9px;padding:9px 12px;font-size:12px;white-space:pre-wrap}
@keyframes ns-st-spin{to{transform:rotate(360deg)}}
@keyframes ns-st-fade{from{opacity:0}to{opacity:1}}
@keyframes ns-st-rise{from{opacity:0;transform:translateY(8px) scale(.995)}to{opacity:1;transform:none}}
.ns-st-btn{flex:none;border:1px solid #55483a;background:linear-gradient(180deg,#332c24,#241f1a);color:#f3ead9;border-radius:8px;padding:6px 11px;font:600 12px sans-serif;cursor:pointer;transition:all .15s;white-space:nowrap}
.ns-st-btn:hover{border-color:#f0a030;color:#fff}
.ns-st-btn:disabled{opacity:.45;cursor:not-allowed}
.ns-st-btn.go{background:linear-gradient(180deg,#8a5d1a,#5a3a0e);border-color:#e6a23c;color:#fff4dc;font-weight:700}
.ns-st-btn.go:hover{background:linear-gradient(180deg,#a06c1e,#6a4512);box-shadow:0 0 16px rgba(240,160,48,.3)}
.ns-st-btn.ghost{background:transparent;border-style:dashed;color:#a8b4c2;font-weight:500}
.ns-st-btn.sq{padding:6px 9px;font-size:11px}
.ns-st-btn.danger{background:#3a1f1a;border-color:#7a4034;color:#ffc9bd}
.ns-st-plist{display:flex;flex-direction:column;gap:5px}
.ns-st-pitem{display:flex;align-items:center;gap:6px}
.ns-st-pitem>button.ns-st-pbtn{flex:1;text-align:left;border:1px solid #47423a;background:#211f1c;color:#e6dccb;border-radius:7px;padding:5px 9px;font:600 12px sans-serif;cursor:pointer}
.ns-st-pitem>button.ns-st-pbtn:hover{border-color:#c98a2b;color:#ffe0b0}
.ns-st-pitem.on>button.ns-st-pbtn{border-color:#f0a030;background:#382a14;color:#fff2d6}
.ns-st-px{flex:none;width:24px;height:24px;border-radius:6px;border:1px solid #4a3a34;background:#231b19;color:#d99;cursor:pointer;font-size:11px;padding:0}
.ns-st-px:hover{background:#4a2420;border-color:#c96a55;color:#fff}
.ns-st-prow{display:flex;gap:6px;align-items:center}
.ns-st-inp{flex:1;min-width:0;width:100%;background:#12151b;color:#e8f1ff;border:1px solid #3a4a5e;border-radius:7px;padding:5px 8px;font:12px sans-serif;outline:none}
.ns-st-inp:focus{border-color:#f0a030}
.ns-st-chk{display:flex;align-items:flex-start;gap:7px;color:#dbd2c4;font-size:12px;cursor:pointer;line-height:1.35;user-select:none}
.ns-st-chk input{margin:2px 0 0;accent-color:#f0a030;width:14px;height:14px;flex:none}
.ns-st-chk.off{opacity:.5;cursor:not-allowed}
.ns-st-srow{display:flex;align-items:center;gap:7px;min-height:22px}
.ns-st-srow label{flex:0 0 123px;color:#b9ad9c;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ns-st-srow input[type=range]{flex:1;min-width:0;accent-color:#f0a030;height:16px}
.ns-st-sv{flex:0 0 38px;text-align:right;color:#fff;font:600 11px ui-monospace,Consolas,monospace}
.ns-st-srow.dis{opacity:.45}
.ns-st-res{display:flex;flex-direction:column;gap:7px}
.ns-st-ok{color:#9fe0b0;font-size:12px;word-break:break-all}
.ns-st-video{width:100%;max-height:300px;border-radius:9px;background:#000;border:1px solid #3d3a38;display:block}
.ns-st-resbtns{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ns-st-resbtns .ns-st-btn{width:auto;padding:4px 9px;font-size:11px}
.ns-saved{margin:2px 0 2px;line-height:1.35;word-break:break-all;font-size:11px}
.ns-st-link{color:#f0b46a;font-size:11px;text-decoration:none;word-break:break-all}
.ns-st-link:hover{text-decoration:underline;color:#ffd9a6}
.ns-st-cardsum{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.ns-st-crow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;text-align:left;border:1px solid #3a3a42;background:#171a20;color:#d9d2c6;border-radius:9px;padding:6px 10px;cursor:pointer;font:12px sans-serif}
.ns-st-crow:hover{border-color:#f0a030;background:#201d18}
.ns-st-ctag{font:700 11px ui-monospace,Consolas,monospace;color:#ffd9a6;white-space:nowrap}
.ns-st-cvals{color:#93a2b4;font-size:11px}
.ns-st-th{position:relative;border-radius:9px;overflow:hidden;border:1px solid #3a3840;background:#0e1014;cursor:pointer;line-height:0}
.ns-st-th:hover{border-color:#f0a030}
.ns-st-th img{width:100%;height:auto;display:block;user-select:none;-webkit-user-drag:none}
.ns-st-th .ns-st-badge{font-size:10px;left:6px;top:6px;padding:0 6px}
.ns-st-view{position:relative;display:flex;align-items:center;justify-content:center;min-height:260px;background:radial-gradient(600px 400px at 50% 40%,rgba(50,50,62,.5),rgba(10,11,15,.85));border:1px solid #34343e;border-radius:14px;padding:12px;overflow:hidden}
.ns-st-cmp{position:relative;display:inline-block;max-width:100%;line-height:0;border-radius:12px;overflow:hidden;cursor:ew-resize;touch-action:none;user-select:none;background:#000;box-shadow:0 14px 40px rgba(0,0,0,.55)}
.ns-st-cmp img{display:block;user-select:none;-webkit-user-drag:none;pointer-events:none}
.ns-st-cmp img.ns-st-fafter{max-width:100%;max-height:calc(100vh - 265px);width:auto;height:auto}
.ns-st-cmp img.ns-st-fbefore{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 calc(100% - var(--p,50%)) 0 0)}
.ns-st-cmp .ns-st-line{left:var(--p,50%)}
.ns-st-cmp .ns-st-line::after{content:"⇆";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:34px;height:34px;border-radius:50%;background:rgba(18,15,12,.88);border:1px solid #f0a030;color:#ffd9a6;font:700 15px sans-serif;line-height:32px;text-align:center;box-shadow:0 0 0 4px rgba(240,160,48,.16),0 4px 14px rgba(0,0,0,.5)}
.ns-st-cmp.before .ns-st-line{display:none}
.ns-st-cmp.busy::after{content:"";position:absolute;right:10px;top:10px;width:18px;height:18px;border:2px solid rgba(255,210,150,.25);border-top-color:#f0a030;border-radius:50%;animation:ns-st-spin .8s linear infinite;z-index:6}
.ns-st-vbadge{position:absolute;left:10px;top:10px;z-index:5;background:rgba(8,10,14,.72);border:1px solid rgba(240,160,48,.4);color:#ffe0b0;border-radius:999px;padding:2px 10px;font:700 11px ui-monospace,Consolas,monospace;pointer-events:none}
.ns-st-scrub{display:flex;align-items:center;gap:8px}
.ns-st-range{flex:1;min-width:0;accent-color:#f0a030;height:18px}
.ns-st-foot{color:#8794a4;font-size:11px}
.ns-st-chips{display:flex;flex-wrap:wrap;gap:5px}
.ns-st-chip{border:1px solid #45484f;background:#1b1e25;color:#c9d4e0;border-radius:999px;padding:3px 10px;font:700 11px ui-monospace,Consolas,monospace;cursor:pointer;position:relative}
.ns-st-chip:hover{border-color:#f0a030;color:#ffe0b0}
.ns-st-chip.on{border-color:#f0a030;background:#3d2c12;color:#fff2d6}
.ns-st-chip.gov::after{content:"";position:absolute;right:-1px;top:-1px;width:7px;height:7px;border-radius:50%;background:#6fe09a;box-shadow:0 0 0 2px #14161a}
.ns-st-cmeta{border-left:2px solid #c98a2b;padding:2px 0 2px 8px;color:#d9cfbe;font-size:11px;line-height:1.5}
.ns-st-cmeta b{color:#ffd9a6}
.ns-st-cbtns{display:flex;gap:6px;flex-wrap:wrap}
.ns-st-cbtns .ns-st-btn{flex:1 1 auto;text-align:center;padding:6px 8px;font-size:11px}
.ns-st-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:38px 18px;border:1px dashed #45423c;border-radius:16px;background:rgba(18,19,23,.6);margin:auto 0}
.ns-st-empty-h{font:800 17px sans-serif;color:#ffd9a6}
.ns-st-empty .ns-st-note{max-width:620px;font-size:12px}
.ns-st-erow{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.ns-st-wait{display:flex;align-items:center;gap:9px;color:#f0c674;font-size:12px;max-width:620px;text-align:left}
`;
    document.head.appendChild(st);
}

// ==================== ✨ СТУДИЯ ====================
// Оверлей поверх окна ComfyUI: «стена» (сцена / кадры + пресеты + глобальные настройки) и «экран кадра»
// (до/после со шторкой, карточки настроек с кадра N, «Применить и передать» без перегенерации SCAIL-2).
// Кадры последнего рендера держит сервер (studio.py); здесь только состояние, запросы и UI.
const ST_LS_PRESETS = "neron_scail_studio_presets_v1";
const ST_NEUTRAL = { brightness: 1.0, saturation: 1.0, highlights: 0.0, skin: 0.0, sharpen: 0.0, contrast: 0.0, details: 0.0, edge: 0.0 };
const ST_PKEYS = [
    ["brightness", ["Яркость", "Brightness"], 0.5, 1.6, 0.01],
    ["saturation", ["Насыщенность", "Saturation"], 0.0, 2.0, 0.01],
    ["highlights", ["Света", "Highlights"], 0.0, 1.0, 0.01],
    ["skin", ["Кожа (сглаж.)", "Skin (smooth)"], 0.0, 1.0, 0.01],
    ["sharpen", ["Резкость", "Sharpen"], 0.0, 2.0, 0.01],
    ["contrast", ["Контраст", "Contrast"], 0.0, 1.0, 0.01],
    ["details", ["Детали", "Details"], 0.0, 2.0, 0.01],
    ["edge", ["Огранка (контуры)", "Edge (contours)"], 0.0, 1.0, 0.01],
];
const ST_SHORT = { brightness: ["ярк", "bri"], saturation: ["нас", "sat"], highlights: ["света", "hi"], skin: ["кожа", "skin"],
                   sharpen: ["резк", "sharp"], contrast: ["контр", "contr"], details: ["дет", "det"], edge: ["огр", "edge"] };
const ST_DEFG = { stabilize: true, stab_strength: 0.35, deflicker: true, deflick_strength: 0.5, skin_protect: 0.7,
                  judge: true, smooth: false, preview_count: 9 };
const ST = {
    overlay: null, node: null, state: null, srv: null, render: null, clarity: true, tab: "scene", mode: "wall",
    frame: 0, split: 50, showBefore: false, preview: null, frameData: null, selCard: 0,
    busyPv: false, busyFr: false, busyApply: false, pvErr: "", frErr: "", applyErr: "", result: null,
    presets: {}, refs: {}, hooked: false, nodes: new Set(),
    pvTimer: 0, frTimer: 0, pvSeq: 0, frSeq: 0, applyTimer: 0, applyT0: 0, saveTimer: 0, applySeq: 0,
    frBusy: false, frAgain: "", frFullTimer: 0,
    pvDirty: true, wallScroll: 0, waitRender: false, bound: false, basePreset: "",
};

function stDeep(x) { try { return JSON.parse(JSON.stringify(x)); } catch (_) { return null; } }
function stSec(f, fps) { return ((+f || 0) / (fps || 24)).toFixed(2); }
function stCardsNorm(cards) {
    const out = [];
    for (const c of (Array.isArray(cards) ? cards : [])) {
        if (!c || typeof c !== "object") continue;
        const f = Math.max(0, Math.round(+c.f || 0));
        const p = {};
        for (const k of Object.keys(ST_NEUTRAL)) {
            if (c.p && c.p[k] != null && Number.isFinite(+c.p[k])) p[k] = +c.p[k];
        }
        out.push({ f, p });
    }
    out.sort((a, b) => a.f - b.f);
    if (!out.length) out.push({ f: 0, p: {} });
    return out;
}
// те же правила, что в ядре Clarity: карточка меняет только указанные параметры, действуя «с кадра N и дальше»
function stRows(cards) {
    const cur = { ...ST_NEUTRAL }, rows = [];
    for (const c of stCardsNorm(cards)) { Object.assign(cur, c.p); rows.push([c.f, { ...cur }]); }
    return rows;
}
function stGov(i) {
    const rows = stRows(ST.state?.cards || []);
    let k = -1;
    for (let j = 0; j < rows.length; j++) if (rows[j][0] <= i) k = j;
    return k;
}
function stFps() { return +(ST.render?.fps || 24); }
function stLookText(eff) {
    const parts = [];
    for (const [k] of ST_PKEYS) {
        const v = eff && eff[k] != null ? +eff[k] : ST_NEUTRAL[k];
        if (Math.abs(v - ST_NEUTRAL[k]) > 0.004) parts.push(`${tr(ST_SHORT[k])} ${v.toFixed(2)}`);
    }
    return parts.length ? parts.join(" · ") : tr(["нейтрально", "neutral"]);
}
function stBanner(pair) { return setT(mkEl("div", "ns-st-banner"), pair); }

// ---------- пресеты (localStorage) ----------
function stLoadPresets() {
    try {
        const d = JSON.parse(localStorage.getItem(ST_LS_PRESETS) || "{}");
        const out = {};
        if (d && typeof d === "object") for (const name of Object.keys(d)) {
            const v = d[name];
            if (v && Array.isArray(v.cards)) out[name] = { cards: stCardsNorm(v.cards), params: { ...ST_DEFG, ...(v.params || {}) } };
        }
        return out;
    } catch (_) { return {}; }
}
function stSavePresets() { try { localStorage.setItem(ST_LS_PRESETS, JSON.stringify(ST.presets)); } catch (_) {} }
function stBuiltinPresets() {
    const defCards = stCardsNorm(ST.srv?.default_cards?.cards || [{ f: 0, p: {} }]);
    return [
        { id: "h3", name: "look H3", cards: stDeep(defCards), params: { ...ST_DEFG, ...(ST.srv?.globals || {}) } },
        { id: "neutral", pair: ["Нейтрально (без полировки)", "Neutral (no polish)"], cards: [{ f: 0, p: {} }],
          params: { ...ST_DEFG, stabilize: false, deflicker: false, judge: false, smooth: false } },
    ];
}
function stPresetName(b) { return b.name || tr(b.pair); }

// ---------- состояние ноды (node.properties) ----------
function stEnsureState(node, srv) {
    const saved = node?.properties?.neron_scail_studio;
    let cards = null, params = null;
    if (saved && typeof saved === "object") {
        if (Array.isArray(saved.cards)) cards = stCardsNorm(saved.cards);
        if (saved.params && typeof saved.params === "object") params = saved.params;
    }
    if (!cards) cards = stCardsNorm([{f:0,p:{}}]);
    const g = { ...ST_DEFG, ...(srv?.globals || {}), ...(params || {stabilize:false, deflicker:false, judge:false}) };
    const out = {};
    for (const k of Object.keys(ST_DEFG)) {
        if (typeof ST_DEFG[k] === "boolean") out[k] = !!g[k];
        else out[k] = Number.isFinite(+g[k]) ? +g[k] : ST_DEFG[k];
    }
    out.preview_count = Math.max(2, Math.min(24, Math.round(out.preview_count || 9)));
    ST.state = { cards, params: out };
    ST.clarity = !!srv?.clarity;
    ST.srv = srv || null;
}
function stSaveNodeStateNow() {
    clearTimeout(ST.saveTimer); ST.saveTimer = 0;
    const node = ST.node; if (!node || !ST.state) return;
    node.properties = node.properties || {};
    node.properties.neron_scail_studio = { cards: stDeep(ST.state.cards), params: { ...ST.state.params } };
    try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}
function stSaveNodeStateSoon() { clearTimeout(ST.saveTimer); ST.saveTimer = setTimeout(stSaveNodeStateNow, 350); }

async function stPost(url, body) {
    const r = await api.fetchApi(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    let data = null;
    try { data = await r.json(); } catch (_) {}
    if (!r.ok || !data || data.ok === false) throw new Error((data && data.error) || `HTTP ${r.status}`);
    return data;
}
// ---------- запросы: превью всей ленты ----------
function stPvStat() {
    const el = ST.refs?.pvStat; if (!el) return;
    if (ST.busyPv) { el.className = "ns-st-stat busy"; el.textContent = tr(["обновляю превью…", "updating preview…"]); }
    else if (ST.preview) { el.className = "ns-st-stat"; el.textContent = tr([`превью: ${ST.preview.items.length} · ${ST.preview.ms} мс`, `previews: ${ST.preview.items.length} · ${ST.preview.ms} ms`]); }
    else { el.className = "ns-st-stat"; el.textContent = ""; }
}
function stSchedulePreview(delay = 240) {
    clearTimeout(ST.pvTimer);
    ST.pvDirty = true;
    if (ST.mode !== "wall") return;
    ST.pvTimer = setTimeout(() => { ST.pvTimer = 0; stRefreshPreview(); }, delay);
}
async function stRefreshPreview() {
    if (!ST.render || !ST.overlay) return;
    // один запрос за раз: если превью уже считается, по завершении пересчитаем по свежим настройкам
    if (ST.busyPv) { ST.pvDirty = true; return; }
    const seq = ++ST.pvSeq;
    ST.busyPv = true; ST.pvDirty = false; ST.pvErr = "";
    // старые файлы превью сервер удалит при сборке новых — не показываем битые ссылки
    ST.preview = null;
    stPvStat();
    if (ST.mode === "wall" && ST.tab === "scene") stRenderTabBody();
    let ok = false;
    try {
        const r = await stPost("/neron_scail/studio/preview", { token: ST.render.token, cards: ST.state.cards, params: ST.state.params });
        if (seq !== ST.pvSeq) return;
        ok = true;
        if (!ST.pvDirty) ST.preview = r;
    } catch (e) {
        if (seq !== ST.pvSeq) return;
        ST.pvErr = e.message || String(e); ST.pvDirty = true;
    }
    if (seq !== ST.pvSeq) return;
    const again = ok && ST.pvDirty;
    ST.busyPv = false; stPvStat();
    if (ST.mode === "wall" && ST.tab === "scene") stRenderTabBody();
    if (again && ST.render && ST.overlay && ST.mode === "wall") stRefreshPreview();
}

function stRetryRow(pair, fn) {
    const row = mkEl("div", "ns-st-erow"); row.style.marginTop = "8px";
    const b = setT(mkEl("button", "ns-st-btn"), pair); b.type = "button"; b.onclick = fn;
    row.append(b); return row;
}

// ---------- стена: сцена (9 превью «до/после» со своей шторкой) ----------
function stRenderScene(el) {
    if (!ST.preview) {
        if (ST.busyPv) {
            const l = mkEl("div", "ns-st-load"); l.append(mkEl("i", "ns-st-spin"), setT(mkEl("span"), ["Считаю превью по всей ленте…", "Computing previews across the clip…"]));
            el.append(l);
        } else if (ST.pvErr) {
            el.append(mkEl("div", "ns-st-err", ST.pvErr)); el.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => stRefreshPreview()));
        } else {
            el.append(setT(mkEl("div", "ns-st-load"), ["Превью пока нет.", "No previews yet."]));
        }
        return;
    }
    const grid = mkEl("div", "ns-st-grid");
    for (const it of ST.preview.items) {
        const card = mkEl("div", "ns-st-pv"); card.style.setProperty("--p", "50%");
        const after = new Image(); after.src = it.after; after.draggable = false; after.className = "ns-st-after"; after.alt = "";
        const before = new Image(); before.src = it.before; before.draggable = false; before.className = "ns-st-before"; before.alt = "";
        const line = mkEl("div", "ns-st-line");
        const badge = mkEl("span", "ns-st-badge", `#${it.index + 1} · ${(+it.seconds).toFixed(2)} с`);
        const hint = setT(mkEl("span", "ns-st-badge r"), ["⇆ шторка · клик — открыть кадр", "⇆ curtain · click to open"]);
        const rng = mkEl("input", "ns-st-pv-rng"); rng.type = "range"; rng.min = 0; rng.max = 100; rng.step = 1; rng.value = 50;
        rng.title = tr(["Потяни, чтобы сравнить «до/после»", "Drag to compare before/after"]);
        rng.oninput = (e) => { e.stopPropagation(); card.style.setProperty("--p", rng.value + "%"); };
        rng.onclick = (e) => e.stopPropagation();
        rng.onpointerdown = (e) => e.stopPropagation();
        card.onclick = () => stOpenFrame(it.index);
        card.append(after, before, line, badge, rng, hint);
        grid.append(card);
    }
    el.append(grid);
    if (ST.pvErr) { el.append(mkEl("div", "ns-st-err", ST.pvErr)); el.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => stRefreshPreview())); }
}

// ---------- стена: кадры (сводка карточек + миниатюры) ----------
function stRenderFrames(el) {
    const R = ST.render; if (!R) return;
    if (ST.clarity && ST.state) {
        const rows = stRows(ST.state.cards);
        const sum = mkEl("div", "ns-st-cardsum");
        sum.append(setT(mkEl("div", "ns-st-h"), ["Карточки кадров · # — кадр, с которого действует (клик — открыть)", "Frame cards · # — starting frame (click to open)"]));
        rows.forEach((r, k) => {
            const f = r[0];
            const b = mkEl("button", "ns-st-crow"); b.type = "button";
            const tag = setT(mkEl("span", "ns-st-ctag"), [`#${f + 1} · ${stSec(f, stFps())} с`, `#${f + 1} · ${stSec(f, stFps())} s`]);
            b.append(tag, mkEl("span", "ns-st-cvals", stLookText(r[1])));
            b.onclick = () => stOpenFrame(f);
            sum.append(b);
        });
        el.append(sum);
    }
    const h = setT(mkEl("div", "ns-st-h"), [`Кадры ролика · ${R.n} — клик по кадру → экран кадра`, `Clip frames · ${R.n} — click a frame → frame screen`]);
    h.style.marginBottom = "8px"; el.append(h);
    const grid = mkEl("div", "ns-st-grid th");
    for (const t of (R.thumbs || [])) {
        const c = mkEl("div", "ns-st-th");
        const im = new Image(); im.src = t.url; im.draggable = false; im.loading = "lazy"; im.alt = "";
        const bd = mkEl("span", "ns-st-badge", `#${t.index + 1} · ${(+t.seconds).toFixed(2)} с`);
        c.append(im, bd);
        c.onclick = () => stOpenFrame(t.index);
        grid.append(c);
    }
    if (!(R.thumbs || []).length) grid.append(setT(mkEl("div", "ns-st-note"), ["Миниатюр нет.", "No thumbnails."]));
    el.append(grid);
}

// ---------- результат «Применить и передать» ----------
function stRenderResult() {
    const R = ST.refs || {};
    if (R.applyBtn) {
        R.applyBtn.disabled = ST.busyApply || ST.node?.__nsSending || !ST.render;
        const pair = ST.clarity ? ["✓ Применить и передать", "✓ Apply & send"] : ["✓ Передать оригинал", "✓ Send original"];
        R.applyBtn.dataset.t = JSON.stringify(pair); R.applyBtn.textContent = tr(pair);
    }
    if (R.applyStat) {
        if (ST.busyApply || ST.node?.__nsSending) { R.applyStat.className = "ns-st-stat busy"; R.applyStat.textContent = tr(["Передача в граф…","Sending to graph…"]); }
        else if (ST.applyErr && !ST.result) { R.applyStat.className = "ns-st-stat err"; R.applyStat.textContent = ST.applyErr; }
        else if (ST.result) {
            R.applyStat.className = "ns-st-stat";
            R.applyStat.textContent = tr(["✓ Передано в граф", "✓ Sent to graph"]);
        } else { R.applyStat.className = "ns-st-stat"; R.applyStat.textContent = tr(["Черновик · выход закрыт", "Draft · output on hold"]); }
    }
    if (R.resultBox) {
        R.resultBox.innerHTML = "";
        if (ST.busyApply) {
            const d = mkEl("div", "ns-st-wait");
            d.append(mkEl("i", "ns-st-spin"), setT(mkEl("span"), ["Жду завершения графа…", "Waiting for graph…"]));
            R.resultBox.append(d);
        } else if (ST.applyErr && !ST.result) {
            R.resultBox.append(mkEl("div", "ns-st-err", ST.applyErr));
        } else if (ST.result?.file) {
            const r = ST.result;
            const rel = "output/" + r.file;
            const size = r.size_mb != null ? ` (${r.size_mb} ${tr(["МБ", "MB"])})` : "";
            const ok = setT(mkEl("div", "ns-st-ok"), [`✅ Сохранено: ${rel}${size}`, `✅ Saved: ${rel}${size}`]);
            const v = mkEl("video", "ns-st-video"); v.controls = true; v.loop = true; v.playsInline = true; v.src = r.url;
            const row = mkEl("div", "ns-st-resbtns");
            const a = setT(mkEl("a", "ns-st-btn"), ["▶ Открыть видео ↗", "▶ Open video ↗"]); a.href = r.url; a.target = "_blank"; a.rel = "noopener";
            a.style.cssText = "text-decoration:none;display:inline-block";
            const cp = setT(mkEl("button", "ns-st-btn"), ["📋 Скопировать путь", "📋 Copy path"]); cp.type = "button";
            cp.onclick = async () => {
                const txt = rel;
                let okCopy = false;
                try { await navigator.clipboard.writeText(txt); okCopy = true; } catch (_) {}
                if (!okCopy) { try { const ta = mkEl("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;left:-9999px;top:0"; document.body.append(ta); ta.select(); okCopy = document.execCommand("copy"); ta.remove(); } catch (_) {} }
                cp.textContent = okCopy ? tr(["✓ Путь скопирован", "✓ Path copied"]) : tr(["Путь: " + txt, "Path: " + txt]);
                setTimeout(() => { try { cp.textContent = tr(["📋 Скопировать путь", "📋 Copy path"]); } catch (_) {} }, 1600);
            };
            row.append(a, cp);
            if (r.file) {
                const rev = setT(mkEl("button", "ns-st-btn"), ["📂 Показать в проводнике", "📂 Show in folder"]); rev.type = "button"; rev.onclick = () => stReveal(r);
                row.append(rev);
            }
            R.resultBox.append(ok, v, row);
        }
    }
}
async function stReveal(r) {
    try {
        const res = await stPost("/neron_scail/studio/reveal", { filename: r.filename, subfolder: r.subfolder || "" });
        if (ST.refs?.applyStat) {
            ST.refs.applyStat.className = "ns-st-stat";
            ST.refs.applyStat.textContent = tr([`📂 Открыто в проводнике: ${res.path}`, `📂 Shown in file manager: ${res.path}`]);
        }
    } catch (e) {
        if (ST.refs?.applyStat) { ST.refs.applyStat.className = "ns-st-stat err"; ST.refs.applyStat.textContent = e.message || String(e); }
    }
}
// ---------- пресеты и сайдбар стены ----------
function stApplyPreset(p) {
    ST.state.cards = stCardsNorm(stDeep(p.cards));
    const pr = { ...ST_DEFG, ...(stDeep(p.params) || {}) };
    const out = {};
    for (const k of Object.keys(ST_DEFG)) out[k] = typeof ST_DEFG[k] === "boolean" ? !!pr[k] : (Number.isFinite(+pr[k]) ? +pr[k] : ST_DEFG[k]);
    ST.state.params = out;
    ST.selCard = Math.max(0, stGov(ST.frame));
    stAfterChange(true);
}
function stRenderPresets() {
    const list = ST.refs.plist; if (!list) return;
    list.innerHTML = "";
    const items = [];
    for (const b of stBuiltinPresets()) items.push({ id: b.id, name: stPresetName(b), p: b });
    for (const name of Object.keys(ST.presets)) items.push({ id: "u:" + name, name, p: ST.presets[name], user: true });
    for (const it of items) {
        const row = mkEl("div", "ns-st-pitem" + (ST.basePreset === it.id ? " on" : ""));
        const b = mkEl("button", "ns-st-pbtn", it.name); b.type = "button";
        b.title = tr(["Применить пресет (карточки + глобальные)", "Apply preset (cards + globals)"]);
        b.onclick = () => { ST.basePreset = it.id; stApplyPreset(it.p); };
        row.append(b);
        if (it.user) {
            const x = mkEl("button", "ns-st-px", "✕"); x.type = "button"; x.title = tr(["Удалить пресет", "Delete preset"]);
            x.onclick = () => { delete ST.presets[it.id.slice(2)]; stSavePresets(); if (ST.basePreset === it.id) ST.basePreset = ""; stRenderPresets(); };
            row.append(x);
        }
        list.append(row);
    }
}
function stChk(pair, key, hint) {
    const row = mkEl("label", "ns-st-chk" + (ST.clarity ? "" : " off"));
    const inp = mkEl("input"); inp.type = "checkbox"; inp.checked = !!ST.state.params[key]; inp.disabled = !ST.clarity;
    inp.onchange = () => { ST.state.params[key] = inp.checked; stAfterChange(false); };
    row.append(inp, setT(mkEl("span"), pair));
    if (hint) row.title = tr(hint);
    return row;
}
function stSld(pair, key, min, max, step) {
    const row = mkEl("div", "ns-st-srow" + (ST.clarity ? "" : " dis"));
    const lab = setT(mkEl("label"), pair);
    const inp = mkEl("input"); inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = ST.state.params[key]; inp.disabled = !ST.clarity;
    const val = mkEl("span", "ns-st-sv", (+inp.value).toFixed(2));
    inp.oninput = () => { ST.state.params[key] = +inp.value; val.textContent = (+inp.value).toFixed(2); stAfterChange(false); };
    row.append(lab, inp, val);
    return row;
}
function stBuildSide() {
    const side = mkEl("div", "ns-st-side");
    // 1) сохранение
    const sbox = mkEl("div", "ns-st-box");
    sbox.append(setT(mkEl("div", "ns-st-h"), ["Выход в граф", "Graph output"]));
    const applyBtn = mkEl("button", "ns-st-btn go"); applyBtn.type = "button";
    applyBtn.style.padding = "9px 12px"; applyBtn.onclick = stApplyAndSend;
    const stat = mkEl("div", "ns-st-stat"); stat.style.marginLeft = "0"; stat.style.whiteSpace = "normal";
    const res = mkEl("div", "ns-st-res");
    ST.refs.applyBtn = applyBtn; ST.refs.applyStat = stat; ST.refs.resultBox = res;
    sbox.append(stat, applyBtn, setT(mkEl("div","ns-st-note"), ["Закрытие оставляет правки в Студии. Передача обрабатывает весь ролик из памяти. Путь задаётся в Save Video.", "Closing keeps edits in Studio. Send processes the cached clip. Set the path in Save Video."]), res);
    side.append(sbox);
    stRenderResult();
    // 2) пресеты
    const pbox = mkEl("div", "ns-st-box");
    pbox.append(setT(mkEl("div", "ns-st-h"), ["🎛 Пресеты", "🎛 Presets"]));
    const plist = mkEl("div", "ns-st-plist"); ST.refs.plist = plist; pbox.append(plist);
    const prow = mkEl("div", "ns-st-prow");
    const pInp = mkEl("input", "ns-st-inp"); pInp.dataset.ph = JSON.stringify(["название пресета…", "preset name…"]); pInp.placeholder = tr(JSON.parse(pInp.dataset.ph));
    const pSave = setT(mkEl("button", "ns-st-btn"), ["Сохранить пресет", "Save preset"]); pSave.type = "button";
    pSave.onclick = () => {
        const n = Object.keys(ST.presets).length + 1;
        const name = (pInp.value || "").trim() || tr([`Пресет ${n}`, `Preset ${n}`]);
        ST.presets[name] = { cards: stDeep(ST.state.cards), params: { ...ST.state.params } };
        stSavePresets(); ST.basePreset = "u:" + name; pInp.value = ""; stRenderPresets();
    };
    prow.append(pInp, pSave); pbox.append(prow);
    pbox.append(setT(mkEl("div", "ns-st-note"), ["Пресет хранит карточки кадров и глобальные настройки (в этом браузере).", "A preset stores frame cards and global settings (in this browser)."]));
    side.append(pbox);
    stRenderPresets();
    // 3) глобальные настройки Clarity
    const gbox = mkEl("div", "ns-st-box");
    gbox.append(setT(mkEl("div", "ns-st-h"), ["🎚 Полировка Clarity — глобально", "🎚 Clarity polish — global"]));
    if (!ST.clarity) gbox.append(setT(mkEl("div", "ns-st-note"), ["Clarity не найден — глобальные настройки недоступны.", "Clarity not found — global settings are unavailable."]));
    gbox.append(stChk(["Стабилизация кадра", "Frame stabilisation"], "stabilize"));
    gbox.append(stSld(["Сила стабилизации", "Stabilise strength"], "stab_strength", 0, 1, 0.01));
    gbox.append(stChk(["Антимерцание", "Anti-flicker"], "deflicker"));
    gbox.append(stSld(["Сила антимерцания", "Anti-flicker strength"], "deflick_strength", 0, 1, 0.01));
    gbox.append(stChk(["Судья по движению (RAFT)", "Motion judge (RAFT)"], "judge",
                      ["Умная стабилизация с оценкой движения — точнее на движении, но медленнее.", "Motion-aware stabilisation — better on motion, a bit slower."]));
    gbox.append(stSld(["Защита кожи", "Skin protection"], "skin_protect", 0, 1, 0.01));
    gbox.append(stChk(["Плавный переход настроек", "Smooth card transitions"], "smooth",
                      ["Вкл — настройки плавно перетекают от карточки к карточке; выкл — держатся до следующей.", "On — settings blend from card to card; off — held until the next card."]));
    side.append(gbox);
    // 4) выгрузка кадров из RAM
    const rbox = mkEl("div", "ns-st-box"); rbox.style.padding = "8px 12px";
    const rel = setT(mkEl("button", "ns-st-btn ghost"), ["🧹 Выгрузить кадры из памяти", "🧹 Drop frames from RAM"]); rel.type = "button";
    if (ST.render) {
        const mb = Math.round(ST.render.n * ST.render.w * ST.render.h * 3 * 4 / 1048576);
        rel.textContent = tr([`🧹 Выгрузить кадры из памяти (~${mb} МБ)`, `🧹 Drop frames from RAM (~${mb} MB)`]);
    }
    rel.title = tr(["Кадры лежат в RAM сервера до перезапуска ComfyUI или следующего рендера (освободи их, когда студия не нужна).", "Frames stay in server RAM until ComfyUI restarts or the next render (drop them when you no longer need the studio)."]);
    rel.onclick = stRelease;
    rbox.append(rel);
    side.append(rbox);
    return side;
}
function stRequest() {
    return {token: ST.render.token, cards: ST.state.cards, params: ST.state.params, clarity: ST.clarity};
}

async function stWatchMovie(original) {
    const node = ST.node, request = stRequest(), key = JSON.stringify(request);
    const box = ST.refs.movie;
    const old = box.querySelector("video"), time = old?.currentTime ?? node.__nsTime ?? 0;
    old?.pause();
    ST.refs.resultBox?.querySelector("video")?.pause();
    const movies = node.__nsMovies ??= {};
    const kind = original ? "original" : "edited";
    box.textContent = tr(["Готовлю временный просмотр со звуком…", "Preparing temporary preview with audio…"]);
    const seq = ST.movieSeq = (ST.movieSeq || 0) + 1;
    const buttons = ST.refs.movieButtons;
    buttons.forEach(b => b.disabled = true);
    try {
        const cached = movies[kind];
        const r = cached && (original || cached.key === key) ? cached :
            await stPost("/neron_scail/studio/movie", {...request, original});
        if (seq !== ST.movieSeq || ST.node !== node || !box.isConnected) return;
        if (!original && key !== JSON.stringify(stRequest())) return;
        if (!original) node.__nsStale = false;
        movies[kind] = {url:r.url,key};
        buttons.forEach((b,i) => b.setAttribute("aria-pressed",String(original === (i===0))));
        const video = mkEl("video", "ns-st-video");
        video.style.maxHeight = "65dvh";
        video.controls = true; video.loop = true; video.playsInline = true;
        video.onloadedmetadata = () => { if (time < video.duration) video.currentTime = time; };
        video.ontimeupdate = () => { if (video.isConnected) node.__nsTime = video.currentTime; };
        video.onerror = () => {
            if (!video.isConnected) return;
            delete movies[kind];
            box.textContent = tr(["Просмотр недоступен. Нажми ещё раз.", "Preview unavailable. Try again."]);
        };
        video.src = api.apiURL(r.url);
        const edit = setT(mkEl("button","ns-st-btn"), ["Править этот кадр", "Edit this frame"]);
        edit.type = "button";
        edit.onclick = () => {
            video.pause(); node.__nsTime = video.currentTime;
            stOpenFrame(Math.floor(video.currentTime * ST.render.fps));
        };
        box.replaceChildren(setT(mkEl("strong"), original ? ["До · оригинал рендера", "Before · raw render"] :
            ["После · черновик со всеми правками", "After · draft with all edits"]), video, edit);
        video.play().catch(() => {});
    } catch (e) { if (seq === ST.movieSeq) box.textContent = e.message; }
    finally { buttons.forEach(b => b.disabled = false); }
}

async function stSendGraph(node, request) {
    const id = String(node.id);
    const {output, workflow} = await app.graphToPrompt();
    const me = output[id];
    if (me?.class_type !== "NeronSCAIL") throw Error(tr(["Проверь ноду в графе", "Check the node in the graph"]));
    delete me.inputs.photo;
    delete me.inputs.video;
    me.inputs.studio_request = request;
    const down = new Set([id]);
    for (const source of down) {
        for (const [nid, n] of Object.entries(output)) {
            if (Object.values(n.inputs).some(v => Array.isArray(v) && String(v[0]) === source)) down.add(nid);
        }
    }
    down.delete(id);
    if (!down.size) throw Error(tr(["Подключи выход к Save Video", "Connect output to Save Video"]));
    const pid = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    const body = {prompt_id: pid, client_id: api.clientId ?? api.initialClientId, prompt: output,
        partial_execution_targets: [...down], extra_data: {extra_pnginfo: {workflow}}};
    return new Promise((resolve, reject) => {
        const result = {};
        const events = ["executed", "execution_success", "execution_error", "execution_interrupted"];
        const finish = err => {
            clearTimeout(timer);
            events.forEach(k => api.removeEventListener(k, listen));
            if (err) reject(err); else resolve(result);
        };
        const listen = e => {
            const d = e.detail;
            if (d?.prompt_id !== pid) return;
            if (e.type === "execution_success") return finish();
            if (e.type !== "executed") return finish(Error(d.exception_message || e.type));
            if (!down.has(String(d.node)) || !d.output) return;
            const item = d.output.images?.find(f => f.type === "output" && /\.(mp4|webm|mkv|mov)$/i.test(f.filename));
            if (item) {
                result.filename = item.filename;
                result.subfolder = item.subfolder || "";
                result.file = [item.subfolder, item.filename].filter(Boolean).join("/");
                result.url = api.apiURL("/view?" + new URLSearchParams({filename:item.filename, subfolder:item.subfolder || "", type:"output"}));
            }
            if (app.graph === node.graph) {
                app.nodeOutputs = {...app.nodeOutputs, [d.node]:d.output};
                app.graph.getNodeById(d.node)?.onExecuted?.(d.output);
            }
        };
        const timer = setTimeout(() => finish(Error(tr(["Проверь очередь ComfyUI: нет ответа", "Check ComfyUI queue: no response"]))), 900000);
        events.forEach(k => api.addEventListener(k, listen));
        api.fetchApi("/prompt", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)})
            .then(async res => {
                const j = await res.json();
                if (!res.ok) finish(Error(j.error?.message || JSON.stringify(j.error)));
            }).catch(finish);
    });
}
async function stApplyAndSend() {
    if (ST.busyApply || !ST.render || !ST.state || ST.node.__nsSending) return;
    const seq = ++ST.applySeq, node = ST.node, request = JSON.stringify(stRequest());
    ST.refs.movie?.querySelector("video")?.pause();
    stSaveNodeStateNow();
    ST.busyApply = true; ST.applyErr = ""; ST.result = null; ST.applyT0 = Date.now();
    clearInterval(ST.applyTimer);
    const tick = () => {
        const el = ST.refs?.applyStat;
        if (el && ST.busyApply) el.textContent = tr(["⏳ Передача в граф…", "⏳ Sending to graph…"]) + " " + ((Date.now() - ST.applyT0) / 1000).toFixed(1) + tr([" с", " s"]);
    };
    ST.applyTimer = setInterval(tick, 200);
    stRenderResult(); tick();
    let r = null, err = "";
    node.__nsSending = true;
    try {
        r = await stSendGraph(node, request);
    } catch (e) { err = e.message || String(e); }
    finally { node.__nsSending = false; }
    if (seq !== ST.applySeq) {
        const saved = node.properties?.neron_scail_studio;
        const sent = JSON.parse(request);
        if (node.__nsLastRender?.token !== sent.token || JSON.stringify([saved?.cards,saved?.params]) !== JSON.stringify([sent.cards,sent.params])) return;
        if (r) { node.__nsApproved = {request,result:r}; node.__nsSaved?.(r); }
        else node.__nsDraft?.();
        if (node === ST.node && ST.render && JSON.stringify(stRequest()) === request) {
            ST.result = r; ST.applyErr = err; stRenderResult();
        }
        return;
    }
    if (!ST.render || request !== JSON.stringify(stRequest())) {
        r = null; err = tr(["Передана предыдущая версия. Новые правки в черновике.", "Previous version sent. New edits are a draft."]);
    }
    ST.result = r; ST.applyErr = err;
    ST.busyApply = false; clearInterval(ST.applyTimer); ST.applyTimer = 0;
    stRenderResult(); stSaveNodeStateSoon();
    if (ST.result) { node.__nsApproved = {request, result:r}; node.__nsSaved?.(r); }
    if (ST.mode !== "wall") stRebuild();
}
async function stRelease() {
    if (!ST.render || ST.busyApply) return;
    try {
        const r = await stPost("/neron_scail/studio/release", { token: ST.render.token });
        const node = ST.node;
        ST.render = r.render && node && String(r.render.node) === String(node.id) ? r.render : null;
        if (node) node.__nsRender?.(ST.render || { thumbs: [] });
        ST.preview = null; ST.frameData = null; ST.pvDirty = true; ST.pvErr = ""; ST.frAgain = ""; ST.result = null; ST.applyErr = "";
        clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
        ST.mode = "wall"; ST.waitRender = false;
        stRebuild();
    } catch (e) { ST.applyErr = e.message || String(e); stRenderResult(); }
}
// ---------- стена: каркас, вкладки, общие части ----------
function stMetaText() {
    const el = ST.refs?.meta, R = ST.render; if (!el || !R) return;
    el.textContent = tr([
        `${R.n} кадр. · ${(+R.seconds).toFixed(2)} с · ${(+R.fps || 24).toFixed(1)} fps · ${R.w}×${R.h} · ${R.has_audio ? "звук ✓" : "без звука"} · Clarity ${ST.clarity ? "✓" : "—"}`,
        `${R.n} frames · ${(+R.seconds).toFixed(2)} s · ${(+R.fps || 24).toFixed(1)} fps · ${R.w}×${R.h} · ${R.has_audio ? "audio ✓" : "no audio"} · Clarity ${ST.clarity ? "✓" : "—"}`]);
}
function stTopBar(titleEl, metaEl, backPair) {
    const top = mkEl("div", "ns-st-top");
    if (backPair) { const b = setT(mkEl("button", "ns-st-btn"), backPair); b.type = "button"; b.onclick = stBackToWall; top.append(b); }
    top.append(titleEl);
    if (metaEl) top.append(metaEl);
    const x = setT(mkEl("button", "ns-st-btn"), ["К графу ✕", "Back to graph ✕"]);
    x.type = "button"; x.style.marginLeft = "auto";
    x.title = tr(["Закрыть без передачи в граф (Esc)", "Close without sending (Esc)"]); x.onclick = closeStudio;
    top.append(x);
    return top;
}
function stBuildWall() {
    const inner = mkEl("div", "ns-st-in");
    const meta = mkEl("div", "ns-st-meta"); ST.refs.meta = meta; stMetaText();
    inner.append(stTopBar(mkEl("div", "ns-st-title", tr(["✨ Студия Neron SCAIL", "✨ Neron SCAIL Studio"])), meta));
    if (!ST.clarity) inner.append(stBanner([
        "⚠ Clarity не найден: рядом нет пакета neron-h3-full-pipeline (neron_clarity_studio). Полировка и карточки кадров недоступны — можно смотреть кадры и сохранить ролик как есть.",
        "⚠ Clarity not found: the neron-h3-full-pipeline (neron_clarity_studio) package is not installed next to Neron_SCAIL. Polishing and frame cards are unavailable — you can still browse frames and save the clip as is."]));
    const body = mkEl("div", "ns-st-body");
    const main = mkEl("div", "ns-st-main");
    const tabs = mkEl("div", "ns-st-tabs");
    const tScene = setT(mkEl("button", "ns-st-tab"), ["🎬 Сцена", "🎬 Scene"]); tScene.type = "button"; tScene.onclick = () => { ST.tab = "scene"; stSyncTabs(); };
    const tFrames = setT(mkEl("button", "ns-st-tab"), ["🎞 Кадры", "🎞 Frames"]); tFrames.type = "button"; tFrames.onclick = () => { ST.tab = "frames"; stSyncTabs(); };
    const pvStat = mkEl("span", "ns-st-stat"); ST.refs.pvStat = pvStat;
    ST.refs.tScene = tScene; ST.refs.tFrames = tFrames;
    tabs.append(tScene, tFrames, pvStat);
    const tabBody = mkEl("div", "ns-st-tabbody"); ST.refs.tabBody = tabBody;
    const tools = mkEl("div", "ns-st-tools");
    const movie = mkEl("div", "ns-st-note"); ST.refs.movie = movie;
    if (ST.node.__nsStale) movie.textContent = tr(["Есть правки. Обнови просмотр «После».","Edits pending. Refresh After."]);
    ST.refs.movieButtons = [["▶ Весь ролик · до", "▶ Full clip · before"], ["▶ Весь ролик · после", "▶ Full clip · after"]].map((pair,i) => {
        const b = setT(mkEl("button","ns-st-btn"), pair); b.type = "button";
        b.onclick = () => stWatchMovie(i === 0); tools.append(b); return b;
    });
    tools.append(setT(mkEl("span","ns-st-note"), ["Просмотр без сохранения", "Preview only"]));
    main.append(tools, movie, tabs, tabBody);
    body.append(main, stBuildSide());
    inner.append(body);
    stSyncTabs();
    return inner;
}
function stSyncTabs() {
    const R = ST.refs;
    if (R.tScene) R.tScene.classList.toggle("on", ST.tab === "scene");
    if (R.tFrames) R.tFrames.classList.toggle("on", ST.tab === "frames");
    stRenderTabBody(); stPvStat();
}
function stRenderTabBody() {
    const el = ST.refs.tabBody; if (!el) return;
    el.innerHTML = "";
    if (ST.tab === "frames") stRenderFrames(el); else stRenderScene(el);
}
function stRebuild() {
    ST.refs.resize?.disconnect();
    const ov = ST.overlay; if (!ov) return;
    const sc = ov.scrollTop;
    ov.innerHTML = ""; ST.refs = {};
    if (!ST.render) { ov.append(stBuildEmpty()); return; }
    if (ST.mode === "frame") { ov.append(stBuildFrame()); ov.scrollTop = 0; }
    else { ov.append(stBuildWall()); ov.scrollTop = ST.wallScroll || 0; }
}
function stAfterChange(struct) {
    ST.result = null; ST.applyErr = "";
    ST.node.__nsApproved = null; ST.node.__nsDraft?.();
    ST.node.__nsStale = true;
    if (ST.refs.movie) ST.refs.movie.textContent = tr(["Правки изменились. Обнови просмотр «После».", "Edits changed. Refresh After."]);
    ST.refs.movieButtons?.forEach(b => b.setAttribute("aria-pressed","false"));
    stRenderResult();
    stSaveNodeStateSoon();
    ST.pvDirty = true;
    if (ST.mode === "frame") {
        if (struct && ST.overlay) stRenderCardPanel();
        stScheduleFrame(struct ? 60 : 110, true);
    } else if (ST.mode === "wall") {
        if (ST.tab === "frames" && ST.overlay) stRenderTabBody();
        stSchedulePreview(struct ? 60 : 240);
    }
    if (struct && ST.overlay && ST.mode === "wall") stRenderPresets();
}

// ---------- открыть / закрыть / назад на стену ----------
async function openStudio(node, frameIndex) {
    if (!node) return;
    ensureStudioCss(); hookStudioOnce(); ST.nodes.add(node);
    if (ST.overlay && ST.node === node) { if (frameIndex != null && ST.render) stOpenFrame(frameIndex); return; }
    if (ST.overlay) closeStudio();
    const ov = mkEl("div", "ns-st"); ov.tabIndex = -1;
    ov.addEventListener("pointerdown", (e) => e.stopPropagation(), { passive: true });
    ov.addEventListener("mousedown", (e) => e.stopPropagation(), { passive: true });
    ov.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
    ov.addEventListener("contextmenu", (e) => e.stopPropagation(), { passive: true });
    ov.addEventListener("keydown", (e) => { if (e.key !== "Escape") e.stopPropagation(); });
    document.body.append(ov);
    ST.overlay = ov; ST.node = node; ST.mode = "wall"; ST.tab = "scene"; ST.frame = 0; ST.showBefore = false; ST.split = 50;
    ST.render = null; ST.preview = null; ST.frameData = null; ST.result = null; ST.pvErr = ""; ST.frErr = ""; ST.applyErr = "";
    ST.pvDirty = true; ST.wallScroll = 0; ST.waitRender = false; ST.state = null; ST.basePreset = "";
    ST.presets = stLoadPresets();
    const loading = mkEl("div", "ns-st-load"); loading.style.minHeight = "50vh";
    loading.append(mkEl("i", "ns-st-spin"), setT(mkEl("span"), ["Заглядываю в память студии…", "Checking the studio memory…"]));
    ov.append(loading);
    let srv = null;
    try { srv = await stPost("/neron_scail/studio/state", {}); }
    catch (e) {
        if (ST.overlay !== ov) return;
        ov.innerHTML = "";
        const inn = mkEl("div", "ns-st-in");
        inn.append(stTopBar(mkEl("div", "ns-st-title", tr(["✨ Студия Neron SCAIL", "✨ Neron SCAIL Studio"]))));
        inn.append(mkEl("div", "ns-st-err", e.message || String(e)));
        inn.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => { closeStudio(); openStudio(node, frameIndex); }));
        ov.append(inn); return;
    }
    if (ST.overlay !== ov) return;
    stEnsureState(node, srv);
    const sr = srv.render;
    const mine = sr && String(sr.node) === String(node.id) ? sr : null;
    ST.render = mine;
    if (mine && node.__nsApproved?.request === JSON.stringify(stRequest())) ST.result = node.__nsApproved.result;
    if (node.__nsRender) node.__nsRender(mine || { thumbs: [] });
    try { ov.focus({ preventScroll: true }); } catch (_) {}
    if (frameIndex != null && ST.render) {
        ST.mode = "frame"; ST.frame = Math.max(0, Math.min(ST.render.n - 1, +frameIndex || 0));
        ST.selCard = Math.max(0, stGov(ST.frame));
    }
    stRebuild();
    if (ST.render && ST.mode === "wall") stRefreshPreview();
    if (ST.render && ST.mode === "frame") { stRefreshFrame(); ST.pvDirty = true; }
    if (!ST.render) setTimeout(() => { if (ST.overlay === ov && !ST.render) studioRestore(node, false); }, 0);
}
function closeStudio() {
    ST.refs.resize?.disconnect();
    const ov = ST.overlay;
    clearTimeout(ST.pvTimer); clearTimeout(ST.frTimer); clearTimeout(ST.frFullTimer); clearInterval(ST.applyTimer);
    ST.pvTimer = 0; ST.frTimer = 0; ST.frFullTimer = 0; ST.frAgain = ""; ST.applyTimer = 0;
    if (ST.state) stSaveNodeStateNow();
    ST.overlay = null; ST.node = null; ST.render = null; ST.preview = null; ST.frameData = null; ST.result = null;
    ST.busyPv = false; ST.busyFr = false; ST.busyApply = false; ST.waitRender = false; ST.mode = "wall"; ST.refs = {};
    ST.pvSeq++; ST.frSeq++; ST.applySeq++;
    if (ov) { try { ov.remove(); } catch (_) {} }
}
function stBackToWall() {
    if (!ST.overlay || ST.mode !== "frame") return;
    if (ST.render) ST.node.__nsTime = ST.frame / ST.render.fps;
    ST.mode = "wall"; ST.tab = "scene"; ST.showBefore = false;
    ST.frSeq++; ST.busyFr = false; ST.frAgain = ""; clearTimeout(ST.frTimer); ST.frTimer = 0;
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    const stale = ST.pvDirty || !ST.preview;
    if (stale) ST.preview = null; // иначе стена пересоздаст <img> на файлы, которые сервер уже готовится удалить
    stRebuild();
    ST.overlay.scrollTop = ST.wallScroll || 0;
    if (ST.render && stale && !ST.busyPv) stRefreshPreview();
}
function stOpenFrame(i) {
    if (!ST.render || !ST.overlay) return;
    if (ST.mode !== "frame") ST.wallScroll = ST.overlay.scrollTop || 0;
    clearTimeout(ST.pvTimer); ST.pvTimer = 0; clearTimeout(ST.frTimer); ST.frTimer = 0;
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0; ST.frAgain = "";
    ST.mode = "frame"; ST.frame = Math.max(0, Math.min(ST.render.n - 1, i | 0));
    ST.showBefore = false; ST.split = 50; ST.frameData = null; ST.frErr = ""; ST.busyFr = false;
    ST.selCard = Math.max(0, stGov(ST.frame));
    stRebuild();
    stRefreshFrame();
}
function stStepFrame(d) {
    if (!ST.render || ST.mode !== "frame") return;
    const n = ST.render.n; if (n <= 1) return;
    stFrameMove((ST.frame + d + n) % n);
}
function stToggleBefore() {
    if (ST.mode !== "frame") return;
    ST.showBefore = !ST.showBefore;
    stApplySplit();
}
// ---------- экран кадра: большой просмотр «до/после» со шторкой ----------
function stApplySplit() {
    const cmp = ST.refs?.cmp; if (!cmp) return;
    cmp.classList.toggle("before", !!ST.showBefore || ST.split === 0);
    cmp.style.setProperty("--p", (ST.showBefore ? 100 : ST.split).toFixed(1) + "%");
    const mode = ST.showBefore ? 0 : ST.split === 0 ? 2 : 1;
    ST.refs.compare?.forEach((b,i) => b.setAttribute("aria-pressed", String(i === mode)));
    if (ST.refs.badge) ST.refs.badge.textContent = tr([["ДО", "ДО / ПОСЛЕ", "ПОСЛЕ"][mode], ["BEFORE","BEFORE / AFTER","AFTER"][mode]]);
}
function stFrameHeader() {
    const R = ST.render; if (!R) return;
    const rf = ST.refs || {};
    const fps = +R.fps || 24, fpsT = fps.toFixed(1), sec = (ST.frame / fps).toFixed(2);
    if (rf.title) rf.title.textContent = tr([`Кадр ${ST.frame + 1} / ${R.n}`, `Frame ${ST.frame + 1} / ${R.n}`]);
    if (rf.fmeta) rf.fmeta.textContent = tr([`${sec} с · ${fpsT} fps · ${R.w}×${R.h}`, `${sec} s · ${fpsT} fps · ${R.w}×${R.h}`]);
    if (rf.scrubLab) rf.scrubLab.textContent = `${ST.frame + 1} / ${R.n} · ${sec} ${tr(["с", "s"])}`;
}
function stBindCmp(cmp, viewer, main) {
    const tools = mkEl("div","ns-st-tools");
    const button = (pair, fn) => {
        const b = setT(mkEl("button","ns-st-btn"),pair);
        b.type = "button"; b.onclick = fn; tools.append(b); return b;
    };
    let zoom = 1, x = 0, y = 0, drag = null;
    const pct = mkEl("output");
    const {w,h} = ST.render;
    const fit = () => Math.min(viewer.clientWidth / w, viewer.clientHeight / h);
    const draw = () => {
        const scale = fit() * zoom;
        const dx = Math.max(0,(w * scale - viewer.clientWidth)/2);
        const dy = Math.max(0,(h * scale - viewer.clientHeight)/2);
        x = Math.max(-dx,Math.min(dx,x)); y = Math.max(-dy,Math.min(dy,y));
        Object.assign(cmp.style,{width:`${w*scale}px`,height:`${h*scale}px`,maxWidth:"none",
            transform:`translate(${x}px,${y}px)`,cursor:zoom > 1 ? "grab" : "ew-resize"});
        pct.textContent = Math.round(scale*100) + "%";
    };
    function magnify(to, px=0, py=0) {
        const next = Math.max(Math.min(.25,1/fit()),Math.min(Math.max(12,1/fit()),to));
        x = px + (x-px)*next/zoom; y = py + (y-py)*next/zoom;
        zoom = next; draw();
    }
    button(["−","−"],()=>magnify(zoom/1.25)); tools.append(pct);
    button(["+","+"],()=>magnify(zoom*1.25));
    button(["Вписать","Fit"],()=>{x=y=0; magnify(1);});
    button(["1:1","1:1"],()=>magnify(1/fit()));
    ST.refs.compare = [["До","Before"],["Шторка","Split"],["После","After"]].map((pair,i) =>
        button(pair,()=>{ ST.showBefore=i===0; ST.split=i===2 ? 0 : 50; stApplySplit(); }));
    button(["⛶ Экран","⛶ Fullscreen"],async()=>{
        if (document.fullscreenElement === main) await document.exitFullscreen();
        else await main.requestFullscreen();
    });
    main.append(tools);
    const ro = new ResizeObserver(draw); ro.observe(viewer); ST.refs.resize = ro;
    viewer.addEventListener("wheel",e=>{
        e.preventDefault(); e.stopPropagation();
        const r=viewer.getBoundingClientRect();
        magnify(zoom*(e.deltaY<0?1.15:1/1.15),e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2);
    },{passive:false});
    const setP = (x) => {
        const r = cmp.getBoundingClientRect(); if (!r.width) return;
        ST.split = Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100));
        ST.showBefore = false; stApplySplit();
    };
    cmp.addEventListener("pointerdown", (e) => {
        if (e.button != null && e.button !== 0) return;
        const r = cmp.getBoundingClientRect();
        const divider = !ST.showBefore && ST.split > 0 && ST.split < 100;
        const pan = zoom > 1 && (!divider || Math.abs(e.clientX-r.left-r.width*ST.split/100)>20);
        if (!pan && !divider) return;
        drag = {pan, dx:e.clientX-x,dy:e.clientY-y};
        cmp.setPointerCapture(e.pointerId);
        if (!pan) setP(e.clientX);
        e.preventDefault();
    });
    cmp.addEventListener("pointermove", (e) => {
        if (!drag) return;
        if (drag.pan) {x=e.clientX-drag.dx;y=e.clientY-drag.dy;draw();}
        else setP(e.clientX);
    });
    const up = (e) => { if (!drag) return; drag = false; try { cmp.releasePointerCapture(e.pointerId); } catch (_) {} };
    cmp.addEventListener("pointerup", up); cmp.addEventListener("pointercancel", up);
    cmp.ondblclick = () => stToggleBefore();
}
function stBuildFrame() {
    const inner = mkEl("div", "ns-st-in");
    const title = mkEl("div", "ns-st-title"); ST.refs.title = title;
    const meta = mkEl("div", "ns-st-meta"); ST.refs.fmeta = meta;
    inner.append(stTopBar(title, meta, ["← К студии", "← To studio"]));
    const body = mkEl("div", "ns-st-body");
    const main = mkEl("div", "ns-st-main");
    const viewer = mkEl("div", "ns-st-view");
    const cmp = mkEl("div", "ns-st-cmp");
    const after = mkEl("img", "ns-st-fafter"); after.alt = ""; after.draggable = false;
    const before = mkEl("img", "ns-st-fbefore"); before.alt = ""; before.draggable = false;
    const line = mkEl("div", "ns-st-line");
    const badge = mkEl("span", "ns-st-vbadge");
    cmp.append(after, before, line, badge);
    viewer.append(cmp);
    ST.refs.cmp = cmp; ST.refs.before = before; ST.refs.after = after; ST.refs.badge = badge;
    stBindCmp(cmp,viewer,main);
    const scrubRow = mkEl("div", "ns-st-scrub");
    const prev = mkEl("button", "ns-st-btn sq", "◀"); prev.type = "button"; prev.title = "←"; prev.onclick = () => stStepFrame(-1);
    const next = mkEl("button", "ns-st-btn sq", "▶"); next.type = "button"; next.title = "→"; next.onclick = () => stStepFrame(1);
    const scrub = mkEl("input", "ns-st-range"); scrub.type = "range"; scrub.min = 0; scrub.max = Math.max(0, ST.render.n - 1); scrub.step = 1; scrub.value = String(ST.frame);
    scrub.title = tr(["Перетащи, чтобы перелистнуть кадры", "Drag to scrub frames"]);
    const lab = mkEl("span", "ns-st-meta"); lab.style.cssText = "flex:none;white-space:nowrap;min-width:118px;text-align:right;font-variant-numeric:tabular-nums";
    ST.refs.scrubLab = lab; ST.refs.scrub = scrub;
    let scrT = 0;
    scrub.oninput = () => {
        if (!ST.render) return;
        ST.frame = Math.max(0, Math.min(ST.render.n - 1, +scrub.value || 0));
        ST.frameData = null;
        stFrameHeader();
        if (ST.refs.cmp) ST.refs.cmp.classList.add("busy");
        clearTimeout(scrT);
        scrT = setTimeout(() => {
            scrT = 0; if (!ST.render || ST.mode !== "frame") return;
            ST.selCard = Math.max(0, stGov(ST.frame));
            stRenderCardPanel();
            stRefreshFrame(true);
        }, 90);
    };
    scrubRow.append(prev, scrub, next, lab);
    const stat = mkEl("div", "ns-st-stat"); stat.style.marginLeft = "0"; stat.style.minHeight = "14px"; ST.refs.stat = stat;
    const foot = setT(mkEl("div", "ns-st-foot"), ["← → — перелистывать кадры · Пробел — «до/после» · тяни шторку мышкой · Esc — назад к студии",
        "← → — step frames · Space — before/after · drag the curtain · Esc — back to the studio"]);
    main.append(viewer, scrubRow, stat, foot);
    body.append(main, stBuildFrameSide());
    inner.append(body);
    stFrameHeader();
    if (ST.frameData) stApplyFrameData(); else { cmp.classList.toggle("busy", !!ST.busyFr); stApplySplit(); }
    return inner;
}
async function stRefreshFrame(fast = false) {
    if (!ST.render || ST.mode !== "frame" || !ST.overlay) return;
    if (ST.frBusy) {
        // один запрос кадра за раз; новые правки запомним и пересчитаем после ответа (full важнее fast)
        if (!fast || ST.frAgain === "full") ST.frAgain = "full";
        else if (!ST.frAgain) ST.frAgain = "fast";
        ST.busyFr = true;
        if (ST.refs.cmp) ST.refs.cmp.classList.add("busy");
        return;
    }
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    const seq = ++ST.frSeq;
    ST.frBusy = true; ST.busyFr = true; ST.frErr = "";
    if (ST.refs.cmp) ST.refs.cmp.classList.add("busy");
    const want = ST.frame;
    let r = null, err = "";
    try {
        r = await stPost("/neron_scail/studio/frame", { token: ST.render.token, i: want, cards: ST.state.cards, params: ST.state.params, fast: !!fast });
    } catch (e) { err = e.message || String(e); }
    ST.frBusy = false;
    const alive = seq === ST.frSeq && ST.mode === "frame" && !!ST.overlay;
    if (alive) {
        if (err) {
            ST.busyFr = false; ST.frAgain = "";
            if (ST.refs.cmp) ST.refs.cmp.classList.remove("busy");
            if (ST.refs.stat) { ST.refs.stat.className = "ns-st-stat err"; ST.refs.stat.textContent = err; }
            return;
        }
        if (r && r.index === ST.frame) {
            ST.frameData = r;
            stApplyFrameData();
        }
    }
    const again = ST.frAgain; ST.frAgain = "";
    if (again && ST.render && ST.mode === "frame" && ST.overlay) {
        ST.busyFr = true;
        if (ST.refs.cmp) ST.refs.cmp.classList.add("busy");
        stRefreshFrame(again !== "full");
        return;
    }
    if (alive) {
        ST.busyFr = false;
        if (ST.refs.cmp) ST.refs.cmp.classList.remove("busy");
        // быстрый кадр показан сразу; через мгновение досчитаем полное качество (stabilize/deflicker/RAFT)
        if (fast && r && r.fast) stScheduleFrameFull(450);
    } else if (!ST.overlay || ST.mode !== "frame") {
        ST.busyFr = false;
    }
}
function stApplyFrameData() {
    const r = ST.frameData, R = ST.refs || {};
    if (!r || ST.mode !== "frame") return;
    if (R.before && r.before && R.before.getAttribute("src") !== r.before) R.before.src = r.before;
    if (R.after && r.after && R.after.getAttribute("src") !== r.after) R.after.src = r.after;
    stApplySplit(); stFrameHeader();
    if (R.stat) {
        R.stat.className = "ns-st-stat";
        R.stat.textContent = r.fast
            ? tr([`⚡ ${r.ms} мс · кадр ${r.index + 1} (быстрый просмотр, полировка досчитывается)`, `⚡ ${r.ms} ms · frame ${r.index + 1} (quick look, polish finishing)`])
            : tr([`обновлено за ${r.ms} мс · кадр ${r.index + 1}`, `updated in ${r.ms} ms · frame ${r.index + 1}`]);
    }
    if (R.cmp) R.cmp.classList.remove("busy");
}
function stScheduleFrame(delay = 120, fast = false) {
    clearTimeout(ST.frTimer); clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    ST.frTimer = setTimeout(() => { ST.frTimer = 0; if (ST.mode === "frame" && ST.render) stRefreshFrame(fast); }, delay);
}
function stScheduleFrameFull(delay = 450) {
    clearTimeout(ST.frFullTimer);
    ST.frFullTimer = setTimeout(() => { ST.frFullTimer = 0; if (ST.mode === "frame" && ST.render) stRefreshFrame(false); }, delay);
}
function stFrameMove(i) {
    if (!ST.render) return;
    const n = ST.render.n;
    ST.frame = Math.max(0, Math.min(n - 1, i | 0));
    ST.frameData = null; ST.frErr = ""; ST.busyFr = false;
    ST.frSeq++; ST.frAgain = ""; clearTimeout(ST.frTimer); ST.frTimer = 0;
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    ST.selCard = Math.max(0, stGov(ST.frame));
    if (ST.refs.scrub) ST.refs.scrub.value = String(ST.frame);
    stFrameHeader();
    stRenderCardPanel();
    stRefreshFrame();
}
// ---------- экран кадра: карточки настроек (как в Clarity, «с кадра N и дальше») ----------
function stBuildFrameSide() {
    const side = mkEl("div", "ns-st-side");
    const box = mkEl("div", "ns-st-box ns-st-cards"); box.style.gap = "8px";
    ST.refs.cardsBox = box;
    side.append(box);
    stRenderCardPanel();
    return side;
}
function stRenderCardPanel() {
    const box = ST.refs?.cardsBox; if (!box) return;
    box.innerHTML = "";
    const R = ST.render; if (!R || !ST.state) return;
    if (!ST.clarity) {
        box.append(setT(mkEl("div", "ns-st-h"), ["🎴 Карточки кадров", "🎴 Frame cards"]));
        box.append(setT(mkEl("div", "ns-st-note"), [
            "Clarity не установлен (нет пакета neron-h3-full-pipeline) — карточки и полировка недоступны. Можно листать кадры и сохранить ролик как есть.",
            "Clarity is not installed (no neron-h3-full-pipeline package) — frame cards and polishing are unavailable. You can still browse frames and save the clip as is."]));
        return;
    }
    const cards = ST.state.cards;
    const fps = stFps();
    const gov = stGov(ST.frame);
    const sel = Math.max(0, Math.min(cards.length - 1, ST.selCard | 0));
    ST.selCard = sel;
    const rows = stRows(cards);
    box.append(setT(mkEl("div", "ns-st-h"), ["🎴 Карточки кадров", "🎴 Frame cards"]));
    const chips = mkEl("div", "ns-st-chips");
    cards.forEach((cc, k) => {
        const ch = mkEl("button", "ns-st-chip" + (k === sel ? " on" : "") + (k === gov ? " gov" : ""), `#${cc.f + 1}`);
        ch.type = "button";
        ch.title = tr([`Карточка с кадра ${cc.f + 1} (${stSec(cc.f, fps)} с)`, `Card from frame ${cc.f + 1} (${stSec(cc.f, fps)} s)`]);
        ch.onclick = () => stFrameMove(cc.f);
        chips.append(ch);
    });
    box.append(chips);
    const c = cards[sel];
    const eff = (rows[sel] && rows[sel][1]) || { ...ST_NEUTRAL };
    const prevEff = sel > 0 && rows[sel - 1] ? rows[sel - 1][1] : ST_NEUTRAL;
    const nextC = cards[sel + 1];
    const meta = mkEl("div", "ns-st-cmeta");
    const end = Math.min(nextC?.f ?? R.n, R.n);
    const span = setT(mkEl("div", "ns-st-note"), ST.state.params.smooth ?
        ["Плавная смена: значения интерполируются между карточками.", "Smooth: values blend between cards."] :
        [`Диапазон карточки: ${c.f + 1}–${end} из ${R.n}.`, `Card range: ${c.f + 1}–${end} of ${R.n}.`]);
    span.style.color = "#ffd693";
    box.append(span);
    meta.append(setT(mkEl("b"), [`Карточка с кадра ${c.f + 1}`, `Card from frame ${c.f + 1}`]),
        ` (${stSec(c.f, fps)} ${tr(["с", "s"])}) → `,
        nextC ? tr([`до карточки с кадра ${nextC.f + 1}`, `until the card at frame ${nextC.f + 1}`]) : tr(["до конца ролика", "to the end of the clip"]), ". ");
    if (sel === gov) {
        const g = setT(mkEl("b"), ["действует на этом кадре", "active on this frame"]); g.style.color = "#8fe0a8"; meta.append(g);
    } else if (gov >= 0) {
        meta.append(setT(mkEl("span"), [`· на кадре ${ST.frame + 1} действует карточка с кадра ${cards[gov].f + 1}`, `· frame ${ST.frame + 1} is governed by the card at frame ${cards[gov].f + 1}`]));
    }
    box.append(meta);
    const hasHere = cards.some((cc) => cc.f === ST.frame);
    const add = setT(mkEl("button", "ns-st-btn" + (hasHere ? "" : " go")),
        hasHere ? ["✓ Карточка на этом кадре уже есть", "✓ A card already starts here"] : [`✚ Карточка здесь (кадр ${ST.frame + 1})`, `✚ Card here (frame ${ST.frame + 1})`]);
    add.type = "button"; add.disabled = hasHere;
    add.onclick = () => {
        const g = stGov(ST.frame);
        const base = g >= 0 ? { ...stRows(ST.state.cards)[g][1] } : { ...ST_NEUTRAL };
        ST.state.cards.push({ f: ST.frame, p: base });
        ST.state.cards = stCardsNorm(ST.state.cards);
        ST.selCard = Math.max(0, ST.state.cards.findIndex((cc) => cc.f === ST.frame));
        stAfterChange(true);
    };
    box.append(add);
    for (const [key, pair, min, max, step] of ST_PKEYS) {
        const row = mkEl("div", "ns-st-srow");
        const lab = setT(mkEl("label"), pair); lab.title = tr(pair);
        const inp = mkEl("input"); inp.type = "range"; inp.min = min; inp.max = max; inp.step = step;
        const cur = eff[key] != null ? +eff[key] : ST_NEUTRAL[key];
        inp.value = String(Math.min(max, Math.max(min, cur)));
        const v = mkEl("span", "ns-st-sv", cur.toFixed(2));
        inp.oninput = () => {
            const nv = +inp.value;
            v.textContent = nv.toFixed(2);
            const inh = prevEff[key] != null ? +prevEff[key] : ST_NEUTRAL[key];
            if (Math.abs(nv - inh) < 0.005) delete c.p[key]; else c.p[key] = nv;
            ST.selCard = sel;
            stAfterChange(false);
        };
        inp.ondblclick = () => {
            const inh = prevEff[key] != null ? +prevEff[key] : ST_NEUTRAL[key];
            delete c.p[key]; inp.value = String(inh); v.textContent = inh.toFixed(2);
            stAfterChange(false);
        };
        inp.title = tr(["Двойной клик — как на предыдущей карточке (наследовать)", "Double-click — same as the previous card (inherit)"]);
        row.append(lab, inp, v);
        box.append(row);
    }
    const btns = mkEl("div", "ns-st-cbtns");
    const rst = setT(mkEl("button", "ns-st-btn"), sel === 0 ? ["↺ Нейтрально", "↺ Neutral"] : ["↺ Как на предыдущей", "↺ Same as previous"]);
    rst.type = "button";
    rst.title = sel === 0 ? tr(["Все параметры по нулям (яркость/насыщенность = 1.0)", "All parameters neutral (brightness/saturation = 1.0)"])
                          : tr(["Убрать свои правки — карточка повторяет предыдущую", "Drop own overrides — repeat the previous card"]);
    rst.onclick = () => { c.p = {}; stAfterChange(true); };
    const del = setT(mkEl("button", "ns-st-btn danger"), ["🗑 Удалить", "🗑 Delete"]);
    del.type = "button"; del.disabled = cards.length <= 1;
    del.title = tr(["Первую карточку удалить нельзя — она задаёт старт", "The first card cannot be deleted — it sets the start"]);
    del.onclick = () => {
        if (ST.state.cards.length <= 1) return;
        ST.state.cards.splice(sel, 1);
        ST.state.cards = stCardsNorm(ST.state.cards);
        ST.selCard = Math.max(0, Math.min(ST.state.cards.length - 1, sel - 1));
        stAfterChange(true);
    };
    btns.append(rst, del);
    box.append(btns);
    box.append(setT(mkEl("div", "ns-st-note"), [
        "Карточка с кадра N действует на все следующие кадры, пока её не сменит следующая. Ползунки меняют только выбранную карточку; двойной клик по ползунку — вернуть наследование.",
        "A card at frame N applies to every following frame until the next card. Sliders edit only the selected card; double-click a slider to inherit again."]));
}
// ---------- пустое состояние / запуск рендера из студии ----------
function stBuildEmpty() {
    const inner = mkEl("div", "ns-st-in");
    const title = mkEl("div", "ns-st-title", tr(["✨ Студия Neron SCAIL", "✨ Neron SCAIL Studio"]));
    inner.append(stTopBar(title));
    const box = mkEl("div", "ns-st-empty");
    box.append(setT(mkEl("div", "ns-st-empty-h"), ["В памяти пока нет готового ролика", "No finished clip in memory yet"]));
    box.append(setT(mkEl("div", "ns-st-note"), [
        "Студия работает с последним рендером этой ноды. Сгенерируй ролик — кадры останутся в RAM, и здесь появятся превью «до/после», карточки кадров и «Применить и передать» без повторного запуска SCAIL-2. Кадры живут до перезапуска ComfyUI или следующего рендера.",
        "The studio works with this node's latest render. Generate a clip — its frames stay in RAM and you'll get before/after previews, frame cards and Apply & send without re-running SCAIL-2. Frames live until ComfyUI restarts or the next render."]));
    if (ST.waitRender === true) {
        const w = mkEl("div", "ns-st-wait");
        w.append(mkEl("i", "ns-st-spin"), setT(mkEl("span"), [
            "Идёт генерация… ролик подхватится сам, как только будет готов. Можно закрыть студию — лента кадров появится в ноде.",
            "Generating… the clip will be picked up automatically once ready. You can close the studio — the frame strip will appear in the node."]));
        box.append(w);
    } else if (ST.waitRender === "err") {
        box.append(setT(mkEl("div", "ns-st-err"), [
            "Не удалось поставить ролик в очередь из студии. Нажми ▶ Run в ComfyUI, затем «↻ Проверить».",
            "Could not queue the clip from the studio. Press ▶ Run in ComfyUI, then “↻ Check”."]));
    }
    const row = mkEl("div", "ns-st-erow");
    const gen = setT(mkEl("button", "ns-st-btn go"), ["▶ Сгенерировать ролик", "▶ Generate clip"]); gen.type = "button"; gen.disabled = ST.waitRender === true; gen.onclick = stStartGenerate;
    const chk = setT(mkEl("button", "ns-st-btn"), ["↻ Проверить", "↻ Check"]); chk.type = "button";
    chk.onclick = async () => { chk.disabled = true; await studioRestore(ST.node, true); chk.disabled = false; };
    const x = setT(mkEl("button", "ns-st-btn"), ["✕ Закрыть", "✕ Close"]); x.type = "button"; x.onclick = closeStudio;
    row.append(gen, chk, x);
    box.append(row);
    inner.append(box);
    return inner;
}
function stStartGenerate() {
    try {
        if (typeof app.queuePrompt !== "function") throw new Error("queuePrompt is unavailable");
        const p = app.queuePrompt(0, 1);
        if (p && p.catch) p.catch((e) => { console.warn("[Neron SCAIL Studio] queuePrompt:", e); ST.waitRender = "err"; if (ST.mode === "wall" && !ST.render) stRebuild(); });
        ST.waitRender = true;
    } catch (e) { console.warn("[Neron SCAIL Studio] queuePrompt:", e); ST.waitRender = "err"; }
    if (ST.mode === "wall" && !ST.render) stRebuild();
}

// ---------- события: новый рендер, восстановление ленты, язык, клавиши ----------
function studioOnRender(meta) {
    if (!ST.overlay || !ST.node || !meta || !ST.state) return;
    if (String(meta.node) !== String(ST.node.id)) return;
    clearTimeout(ST.pvTimer); ST.pvTimer = 0; clearTimeout(ST.frTimer); ST.frTimer = 0;
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0; ST.frAgain = "";
    ST.render = meta; ST.waitRender = false;
    ST.preview = null; ST.pvDirty = true; ST.frameData = null; ST.result = null; ST.applyErr = ""; ST.pvErr = ""; ST.frErr = "";
    ST.wallScroll = 0; ST.busyPv = false; ST.busyFr = false; ST.pvSeq++; ST.frSeq++;
    if (ST.frame >= meta.n) ST.frame = 0;
    ST.selCard = Math.max(0, stGov(ST.frame));
    ST.mode = "wall"; ST.tab = "scene";
    stRebuild();
    stRefreshPreview();
}
async function studioRestore(node, force) {
    if (!node) return;
    try {
        const srv = await stPost("/neron_scail/studio/state", {});
        if (!srv || !srv.ok) return;
        if (ST.node === node) ST.srv = srv;
        const sr = srv.render;
        const mine = sr && String(sr.node) === String(node.id) ? sr : null;
        if (mine) {
            node.__nsRender?.(mine);
            if (ST.overlay && ST.node === node && ST.render?.token !== mine.token) studioOnRender(mine);
        } else if (node.__nsLastRender && node.__nsLastRender.token) {
            node.__nsRender?.({ thumbs: [] });
        }
        if (force && ST.overlay && ST.node === node && !mine && ST.waitRender) { ST.waitRender = false; stRebuild(); }
    } catch (_) {}
}
function studioApplyLang() {
    if (!ST.overlay) return;
    try { stSaveNodeStateNow(); } catch (_) {}
    stRebuild();
    if (ST.render && ST.mode === "wall" && ST.preview && !ST.busyPv) stRenderTabBody();
    stPvStat();
}
function stGlobalKey(e) {
    if (!ST.overlay) return;
    const k = e.key, t = e.target;
    const textField = !!(t && t.matches && t.matches("input:not([type=range]),textarea,select,[contenteditable='true']"));
    if (k === "Escape") {
        if (document.fullscreenElement) return;
        e.preventDefault(); e.stopPropagation();
        if (textField) { try { t.blur(); } catch (_) {} return; }
        if (ST.mode === "frame") stBackToWall(); else closeStudio();
        return;
    }
    if (textField) return;
    if (!ST.render || ST.mode !== "frame") return;
    if (k === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); stStepFrame(-1); }
    else if (k === "ArrowRight") { e.preventDefault(); e.stopPropagation(); stStepFrame(1); }
    else if (k === " " || k === "Spacebar" || e.code === "Space") { e.preventDefault(); e.stopPropagation(); stToggleBefore(); }
}
function hookStudioOnce() {
    if (ST.hooked) return;
    ST.hooked = true;
    try { ensureStudioCss(); } catch (_) {}
    try { window.addEventListener("keydown", stGlobalKey, true); } catch (_) {}
    window.addEventListener("neron-scail-lang", () => { try { studioApplyLang(); } catch (e) { console.warn("[Neron SCAIL Studio]", e); } });
    try {
        api.addEventListener("execution_error", () => {
            if (ST.overlay && ST.node && !ST.render && ST.waitRender) {
                ST.waitRender = false;
                if (ST.mode === "wall") stRebuild();
            }
        });
    } catch (_) {}
    try {
        api.addEventListener("neron_scail.render", (e) => {
            const meta = e.detail || {};
            for (const n of ST.nodes) {
                try {
                    if (String(n.id) === String(meta.node)) n.__nsRender?.(meta);
                    else if (n.__nsLastRender && n.__nsLastRender.token) n.__nsRender?.({ thumbs: [] });
                } catch (_) {}
            }
            if (ST.overlay && ST.node) {
                if (String(ST.node.id) === String(meta.node)) {
                    try { studioOnRender(meta); } catch (err) { console.warn("[Neron SCAIL Studio]", err); }
                } else if (ST.render) {
                    // сервер хранит только последний рендер — кадры другой ноды вытеснены
                    ST.render = null; ST.preview = null; ST.frameData = null; ST.result = null; ST.mode = "wall"; ST.tab = "scene";
                    ST.busyPv = false; ST.busyFr = false; ST.pvSeq++; ST.frSeq++;
                    try { stRebuild(); } catch (_) {}
                }
            }
        });
    } catch (_) {}
}

app.registerExtension({
    name: "Neron.SCAIL",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE) return;
        const specs = {};
        for (const grp of ["required", "optional"])
            for (const [k, s] of Object.entries(nodeData.input?.[grp] || {})) {
                if (Array.isArray(s) && s[1] && typeof s[1] === "object") {
                    specs[k] = Object.assign({}, s[1]);
                    if (Array.isArray(s[0])) {
                        specs[k].options = s[0];
                        if (!("default" in specs[k])) specs[k].default = s[0][0];
                    }
                } else {
                    specs[k] = {};
                }
            }
        const origCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated?.apply(this, arguments);
            const node = this;
            node.color = "#4a3418"; node.bgcolor = "#241a0c"; node.resizable = true;
            hookClock(); hookDownload(); DL.nodes.add(node); CLOCK.nodes.add(node);
            try { ST.nodes.add(node); hookStudioOnce(); } catch (_) {}
            try { mountPanel(node, specs); } catch (e) { console.error("[Neron SCAIL UI]", e); }
            const origRem = node.onRemoved;
            node.onRemoved = function () {
                DL.nodes.delete(this); CLOCK.nodes.delete(this);
                try { ST.nodes.delete(this); if (ST.node === this) closeStudio(); } catch (_) {}
                window.removeEventListener("neron-scail-lang", this.__nsApplyLang);
                return origRem?.apply(this, arguments);
            };
            const origCfg = node.onConfigure;
            node.onConfigure = function () { const rr = origCfg?.apply(this, arguments); setTimeout(() => { this.__nsSync?.(); this.__nsApplyLang?.(); this.__nsFit?.(true); this.__nsRestore?.(); }, 60); return rr; };
            const origCC = node.onConnectionsChange;
            node.onConnectionsChange = function () { const rr = origCC?.apply(this, arguments); setTimeout(() => this.__nsSync?.(), 30); return rr; };
            fetchStatus().then((s) => {
                if (s && !s.all_present && !DL.autoShown) {
                    DL.autoShown = true;
                    openModelsDialog(packOfQuality(wget(node, "quality")?.value), true);
                }
            });
            return r;
        };
        const origConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = origConfigure?.apply(this, arguments);
            setTimeout(() => { this.__nsSync?.(); this.__nsApplyLang?.(); this.__nsFit?.(true); this.__nsRestore?.(); }, 80);
            return r;
        };
    },
});
