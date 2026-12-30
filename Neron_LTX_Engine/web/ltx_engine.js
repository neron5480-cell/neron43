// 🎬 Neron LTX Engine — панель в стиле H3 Cinema: тёмная панель, цветные секции,
// переключатель языка 🌐 RU/EN, «⚙ Эксперт» для тонких настроек, часы прогона,
// прогресс, окно моделей 📥 и справка. Все значения хранятся в настоящих виджетах
// (панель их рисует и прячет нативные).
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const NODE = "NeronLTXEngine";
const LS_LANG = "neron_ltx_lang";
const getLang = () => (localStorage.getItem(LS_LANG) === "en" ? "en" : "ru");
const setLang = (l) => { localStorage.setItem(LS_LANG, l); window.dispatchEvent(new Event("neron-ltx-lang")); };
const tr = (pair) => {
    const [ru, en] = Array.isArray(pair) ? pair : String(pair).split(" / ");
    return getLang() === "en" ? (en ?? ru) : ru;
};

// Перевод строк, которые движок пишет в статус (neron_ltx.progress) и в отчёт
const SERVER_EN = [
    [/^Проверяю модели.*$/, "Checking models (missing ones download automatically)…"],
    [/^Текст \/ Text$/, "Text / prompt"],
    [/^Заготовка \/ Latent$/, "Preparing latent"],
    [/^Загрузка модели \/ Loading model$/, "Loading model"],
    [/^Генерация \/ Generating$/, "Generating"],
    [/^Дочистка \/ Refining$/, "Refining"],
    [/^Раскодировка видео \/ Decoding video$/, "Decoding video"],
    [/^Раскодировка звука \/ Decoding audio$/, "Decoding audio"],
    [/^Дочистка деталей \/ Refine details$/, "Refining details"],
    [/^Плавность ×2 \/ Smoothing ×2$/, "Smoothing ×2 (RIFE)"],
    [/^Сборка видео \/ Building video$/, "Building video"],
    [/^Готово \/ Done$/, "Done"],
    [/^Кусок (\d+)\/(\d+).*$/, "Chunk $1/$2"],
    [/^⏳ Идёт генерация…$/, "⏳ Generating…"],
    [/^Ждёт запуска\.?$/, "Waiting for a run."],
    [/^✅ Готово$/, "✅ Done"],
    [/^❌ Ошибка.*$/, "❌ Error — see log/console"],
    [/^Остановлено$/, "Interrupted"],
];
const trServer = (txt) => {
    const s = String(txt || "");
    if (getLang() !== "en") return s;
    for (const [re, rep] of SERVER_EN) if (re.test(s)) return s.replace(re, rep);
    return s;
};

function ensureCss() {
    if (document.getElementById("ltx-css")) return;
    const st = document.createElement("style");
    st.id = "ltx-css";
    st.textContent = `
.ltx-root{box-sizing:border-box;width:100%;height:auto;color:#dde;font:12px sans-serif;padding:2px;display:block}
.ltx-root *{box-sizing:border-box}
.ltx-panel{display:flex;flex-direction:column;gap:6px;background:linear-gradient(180deg,#1b1f27,#15181e);border:1px solid #33404f;border-radius:10px;padding:8px}
.ltx-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font:700 11px sans-serif;letter-spacing:.8px;color:#9fc4ea;min-width:0}
.ltx-head-r{display:flex;align-items:center;gap:5px;flex:none}
.ltx-badge{font-weight:600;letter-spacing:0;color:#f0a030;background:#2a2213;border:1px solid #5c4520;border-radius:999px;padding:1px 8px;font-size:10px;white-space:nowrap}
.ltx-clock{font:700 11px ui-monospace,Consolas,monospace;letter-spacing:.2px;color:#f0a030;background:#1b1a14;border:1px solid #4a3b1b;border-radius:999px;padding:1px 7px;min-width:56px;text-align:center;white-space:nowrap}
.ltx-clock.run{color:#ffd28a;border-color:#8a6a2a}
.ltx-clock.done{color:#8fd694;border-color:#2e5a3a;background:#13201a}
.ltx-clock.err{color:#ff8b7b;border-color:#5a2e2a;background:#211414}
.ltx-lang{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0}
.ltx-expert-btn{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0;opacity:.85}
.ltx-expert-btn.on{background:#4b3415;border-color:#c98a2b;color:#ffd28a;opacity:1}
.ltx-simple .ltx-exp{display:none !important}
.ltx-root:not(.ltx-simple) .ltx-simple-only{display:none !important}
.ltx-ctl{display:flex;flex-direction:column;gap:5px}
.ltx-sec{padding:3px 8px;border-radius:4px;font:700 10px sans-serif;letter-spacing:.7px;color:#fff;background:#3b4a63}
.ltx-row{display:flex;align-items:center;gap:7px;min-height:22px}
.ltx-row label{flex:0 0 40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#bbc;font-size:12px}
.ltx-row input[type=range]{flex:1;min-width:0;accent-color:#f0a030}
.ltx-row .ltx-v{flex:0 0 46px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;font-size:12px}
.ltx-row select{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px;font-size:12px}
.ltx-row input[type=number],.ltx-row input[type=text]{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.ltx-row input[type=checkbox]{accent-color:#40916c;width:15px;height:15px}
.ltx-lab{color:#bbc;font-size:12px}
.ltx-note{color:#7f8fa3;font-size:10px;line-height:1.35}
.ltx-note.blue{color:#8fb3d9}
.ltx-note.warn{color:#e0b26a}
.ltx-seedrow{display:flex;gap:7px;align-items:center;min-height:22px}
.ltx-seedrow label{flex:0 0 40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#bbc;font-size:12px}
.ltx-seedrow input[type=number]{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.ltx-seedrow .ltx-btn{width:auto;padding:3px 10px;flex:none}
.ltx-btns{display:flex;gap:6px;flex-wrap:wrap}
.ltx-btns .ltx-btn{flex:1 1 30%;width:auto}
.ltx-btn{flex:none;min-width:34px;padding:5px 9px;border:1px solid #4a5566;border-radius:6px;background:#262c36;color:#e8eef7;cursor:pointer;font:600 12px sans-serif}
.ltx-btn:hover{background:#333b48}
.ltx-btn.warn{background:#4a2c22;border-color:#8a4a38}
.ltx-btn.go{background:#22543d;border-color:#2f855a}
.ltx-status{color:#9ab;font-size:11px;min-height:14px}
.ltx-status.busy{color:#f0c674}
.ltx-status.ok{color:#8fd694}
.ltx-status.err{color:#ff8b7b}
.ltx-bar{height:4px;background:#222a35;border-radius:3px;overflow:hidden}
.ltx-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#2d8a5e,#f0a030);transition:width .25s linear}
.ltx-modal{position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:99999;display:flex;align-items:center;justify-content:center}
.ltx-box{background:#1b1d23;color:#dde;border:1px solid #555;border-radius:8px;max-width:680px;max-height:84vh;overflow:auto;padding:16px 20px;font:13px/1.55 sans-serif;white-space:pre-wrap}
.ltx-hidden{display:none !important}
`;
    document.head.appendChild(st);
}

// ---------- tiny DOM helpers ----------
const mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const setT = (el, pair) => { el.dataset.t = JSON.stringify(pair); el.textContent = tr(pair); return el; };
const relabelTree = (root) => root.querySelectorAll("[data-t]").forEach((n) => { try { n.textContent = tr(JSON.parse(n.dataset.t)); } catch (_) {} });
const domVisible = (el) => !!(el && el.isConnected && el.getClientRects().length > 0);
const isExpert = (node) => !!(node && node.properties && node.properties.neron_ltx_expert);
const getNode = (name) => (node) => node?.widgets?.find((w) => w.name === name) || null;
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
function uiSection(pair, color) { const s = setT(mkEl("div", "ltx-sec"), pair); if (color) s.style.background = color; return s; }
function uiButton(pair, onClick, cls = "") {
    const b = setT(mkEl("button", "ltx-btn " + cls), pair); b.type = "button"; b.onclick = onClick; return b;
}
function uiNote(pair, cls = "") { const n = setT(mkEl("div", "ltx-note " + cls), pair); return n; }
function uiSlider(node, name, pair, min, max, step, onChange, cls = "") {
    const row = mkEl("div", "ltx-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const r = mkEl("input"); r.type = "range"; r.min = min; r.max = max; r.step = step;
    const v = mkEl("span", "ltx-v");
    const dec = String(step).includes(".") ? String(step).split(".")[1].length : 0;
    r.oninput = () => { v.textContent = (+r.value).toFixed(dec); wset(node, name, (step < 1 || dec > 0) ? +r.value : parseInt(r.value, 10)); onChange?.(+r.value); };
    row.append(lab, r, v);
    return { row, set(val) { if (val == null) return; r.value = val; v.textContent = (+val).toFixed(dec); } };
}
function uiSelect(node, name, pair, options, onChange, cls = "") {
    const row = mkEl("div", "ltx-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const s = mkEl("select");
    (options || []).forEach((o) => { const op = setT(mkEl("option"), o); op.value = o; s.appendChild(op); });
    s.onchange = () => { wset(node, name, s.value); onChange?.(s.value); };
    row.append(lab, s);
    return { row, set(v) { if (v != null) s.value = v; }, el: s };
}
function uiToggle(node, name, pair, onChange, cls = "") {
    const row = mkEl("div", "ltx-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const c = mkEl("input"); c.type = "checkbox";
    c.onchange = () => { wset(node, name, c.checked); onChange?.(c.checked); };
    row.append(lab, c);
    return { row, set(v) { c.checked = !!v; } };
}
function uiText(node, name, pair, cls = "") {
    const row = mkEl("div", "ltx-row " + cls);
    const lab = setT(mkEl("label"), pair);
    const c = mkEl("input"); c.type = "text";
    c.onchange = () => wset(node, name, c.value.trim());
    row.append(lab, c);
    return { row, set(v) { if (document.activeElement !== c && v != null) c.value = String(v); } };
}
const pairOf = (val) => {
    const s = String(val ?? "");
    const map = {
        "🧬 Licon MSR V2 (натив для LTX 2.5)": ["🧬 Licon MSR V2 (натив для LTX 2.5)", "🧬 Licon MSR V2 (native LTX 2.5)"],
        "🧬 Best-Face-ID + Reinforcer": ["🧬 Best-Face-ID + Reinforcer", "🧬 Best-Face-ID + Reinforcer"],
        "— выкл / off —": ["— выкл", "— off —"],
        "— нет / none —": ["— нет", "— none —"],
        "Качество / Quality": ["🎯 Качество (2 прохода)", "🎯 Quality (2 passes)"],
        "Быстро / Fast": ["⚡ Быстро (черновик)", "⚡ Fast (draft)"],
    };
    if (map[s]) return map[s];
    if (s.includes(" / ")) return s.split(" / ");
    return [s, s];
};
// для select: опции могут быть строками "ru / en" или произвольными — рисуем перевод, значение оставляем исходным
function fillSelect(sel, options) {
    sel.innerHTML = "";
    (options || []).forEach((o) => {
        const op = mkEl("option");
        op.value = o;
        op.dataset.t = JSON.stringify(pairOf(o));
        op.textContent = tr(pairOf(o));
        sel.appendChild(op);
    });
}

// ---------- часы и статус ----------
const CLOCK = { start: null, end: null, running: false, result: "", stage: "", i: 0, total: 0, stageT0: 0,
                current: null, timer: null, approx: false, hooked: false, nodes: new Set() };
function fmt(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (x) => String(x).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
function clockRedraw() {
    for (const node of CLOCK.nodes) { try { node.__ltxClock?.(); } catch (_) {} }
}
function clockFinish(r) {
    if (!CLOCK.running) return;
    CLOCK.running = false; CLOCK.end = Date.now(); CLOCK.result = r; CLOCK.current = null;
    clearInterval(CLOCK.timer); CLOCK.timer = null;
    for (const node of CLOCK.nodes) { try { node.__ltxStatusFn?.(r === "ok" ? ["✅ Готово", "✅ Done"] : r === "error" ? ["❌ Ошибка — подробности в логе/консоли", "❌ Error — see log/console"] : ["Остановлено", "Interrupted"], r === "ok" ? "ok" : "err"); } catch (_) {} }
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
    api.addEventListener("execution_start", () => { clockStart(false); for (const n of CLOCK.nodes) { try { n.__ltxStatusFn?.(["⏳ Идёт генерация…", "⏳ Generating…"], "busy"); n.__ltxProgress?.(null); } catch (_) {} } });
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
    api.addEventListener("neron_ltx.progress", (e) => {
        const d = e.detail || {};
        if (d.stage !== CLOCK.stage) { CLOCK.stage = d.stage; CLOCK.stageT0 = Date.now(); }
        CLOCK.i = d.i || 0; CLOCK.total = d.total || 0;
        for (const node of CLOCK.nodes) { try { node.__ltxProgressFn?.(d); } catch (_) {} }
    });
    api.addEventListener("progress", (e) => {
        const d = e.detail || {};
        if (!d.max) return;
        const n = app.graph?.getNodeById?.(d.node);
        if (n?.type !== NODE) return;
        CLOCK.i = d.value; CLOCK.total = d.max;
        for (const node of CLOCK.nodes) { try { node.__ltxProgressFn?.({ stage: "", i: d.value, total: d.max }); } catch (_) {} }
    });
}

// ---------- 📥 модели ----------
const DL = { status: null, hooked: false, dialog: null, autoShown: false, nodes: new Set() };
function gb(b) { return (b / 1024 ** 3).toFixed(1); }
async function fetchStatus() {
    try { const r = await api.fetchApi("/neron_ltx/status"); DL.status = await r.json(); } catch (_) { DL.status = null; }
    refreshButtons();
    return DL.status;
}
function refreshButtons() {
    const s = DL.status;
    let pair = ["📥 Модели", "📥 Models"];
    if (s) {
        const miss = s.files.filter((f) => !f.present).length;
        const st = s.download?.state;
        if (st === "downloading" || st === "probing") pair = ["⏬ Качаю модели…", "⏬ Downloading…"];
        else if (miss === 0) pair = ["✅ Модели на месте", "✅ Models OK"];
        else pair = [`📥 Скачать модели (нет ${miss})`, `📥 Download models (missing ${miss})`];
    }
    for (const node of DL.nodes) { try { node.__ltxModelsLabel?.(pair); } catch (_) {} }
}
function hookDownload() {
    if (DL.hooked) return;
    DL.hooked = true;
    api.addEventListener("neron_ltx.download", (e) => {
        if (DL.status) DL.status.download = e.detail || {};
        const st = e.detail?.state;
        if (st === "done") {
            try { app.refreshComboInNodes?.(); } catch (_) {}
            fetchStatus().then(() => DL.dialog?.render());
            for (const n of CLOCK.nodes) { try { n.__ltxSync?.(); } catch (_) {} }
        } else { refreshButtons(); DL.dialog?.render(); }
    });
}
function modalEl(text, okBtn) {
    const m = mkEl("div", "ltx-modal");
    const box = mkEl("div", "ltx-box"); box.textContent = text;
    if (okBtn) { const b = uiButton(["Закрыть", "Close"], () => m.remove()); b.style.marginTop = "12px"; box.appendChild(b); }
    m.onclick = (e) => { if (e.target === m) m.remove(); };
    m.appendChild(box); document.body.appendChild(m);
    return { m, box };
}
function openModelsDialog(greeting) {
    if (DL.dialog) { DL.dialog.render(); return; }
    ensureCss();
    const overlay = mkEl("div", "ltx-modal");
    const box = mkEl("div", "ltx-box");
    box.style.cssText = "max-width:700px;white-space:normal;";
    overlay.append(box);
    const close = () => { overlay.remove(); DL.dialog = null; };
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    let tokenInput = null;
    const render = () => {
        const s = DL.status;
        box.innerHTML = "";
        const h = mkEl("div", "", "📥 Модели для LTX 2.5 / Models for LTX 2.5");
        h.style.cssText = "font:bold 17px sans-serif;margin-bottom:6px;color:#bfe9ff;";
        box.append(h);
        if (!s) {
            const e = mkEl("div", "", "Не удалось узнать состояние моделей. Перезапусти ComfyUI.\nEN: Could not read model status. Restart ComfyUI.");
            e.style.cssText = "color:#ff8a80;margin:10px 0;white-space:pre-wrap;"; box.append(e);
            const b = mkEl("button", "ltx-btn", "Закрыть / Close"); b.onclick = close; box.append(b);
            return;
        }
        const missing = s.files.filter((f) => !f.present);
        const d = s.download || {};
        if (greeting && missing.length) {
            const g = mkEl("div", "", "👋 Моделей LTX 2.5 у тебя пока нет. Не беда — нода скачает всё сама и разложит по папкам.\nEN: You don't have the LTX 2.5 models yet. The node downloads everything into the right folders.");
            g.style.cssText = "background:#1f3a2a;border:1px solid #3f7a52;border-radius:6px;padding:10px 12px;margin:8px 0;white-space:pre-wrap;";
            box.append(g);
        }
        const title = mkEl("div", "", s.pack_title); title.style.cssText = "font:bold 14px sans-serif;margin-top:10px;"; box.append(title);
        const desc = mkEl("div", "", s.pack_description); desc.style.cssText = "color:#b0bec5;white-space:pre-wrap;margin:4px 0 8px;"; box.append(desc);
        const list = mkEl("div", ""); list.style.cssText = "background:#0d171e;border-radius:6px;padding:8px 12px;margin:6px 0;font:12px monospace;";
        for (const f of s.files) {
            const part = (!f.present && f.partial_bytes) ? `  (скачано ${gb(f.partial_bytes)} ГБ — докачаю)` : "";
            const line = mkEl("div", "", `${f.present ? "✅" : "❌"} ${f.name}${part}`);
            line.style.color = f.present ? "#9be7a0" : "#ffcc80";
            list.append(line);
        }
        box.append(list);
        const info = [];
        if (s.size_note) info.push(`Объём пакета / pack size: ${s.size_note}`);
        if (s.free_gb != null) info.push(`Свободно на диске моделей / free disk: ${s.free_gb.toFixed(0)} ГБ`);
        if (s.vram_gb) info.push(`Видеокарта / GPU: ${s.vram_gb.toFixed(0)} ГБ` + (s.ram_gb ? `, оперативка / RAM: ${s.ram_gb.toFixed(0)} ГБ` : ""));
        const inf = mkEl("div", "", info.join("\n")); inf.style.cssText = "color:#90a4ae;white-space:pre-wrap;margin-bottom:8px;"; box.append(inf);
        const busy = d.state === "downloading" || d.state === "probing";
        if (!missing.length) {
            const ok = mkEl("div", "", "✅ Всё на месте!\nEN: All set!"); ok.style.cssText = "color:#9be7a0;font:bold 14px sans-serif;margin:10px 0;white-space:pre-wrap;"; box.append(ok);
            const b = mkEl("button", "ltx-btn", "Закрыть / Close"); b.onclick = close; box.append(b);
            return;
        }
        const needToken = missing.some((f) => f.gated);
        if (needToken) {
            const t = mkEl("div", ""); t.style.cssText = "border:1px solid #3d6273;border-radius:6px;padding:10px 12px;margin:8px 0;";
            const tt = mkEl("div", "", s.token_set ? "🔑 Доступ к Hugging Face: токен сохранён ✅ / token saved" : "🔑 Доступ к Hugging Face — один раз / one time only");
            tt.style.cssText = "font:bold 13px sans-serif;margin-bottom:4px;"; t.append(tt);
            const tx = mkEl("div", "", "Авторы закрыли модели LTX 2.5 регистрацией. Это бесплатно:\n1) Открой страницу модели, войди и нажми «Agree and access».\n2) Создай Read-токен и скопируй.\n3) Вставь токен сюда и сохрани.\nEN: gated models: accept the license, create a Read token, paste it here.");
            tx.style.cssText = "color:#b0bec5;white-space:pre-wrap;"; t.append(tx);
            const row = mkEl("div", ""); row.style.marginTop = "6px";
            const b1 = mkEl("button", "ltx-btn", "1. Страница модели / Model page"); b1.onclick = () => window.open(s.license_url, "_blank"); row.append(b1);
            const b2 = mkEl("button", "ltx-btn", "2. Токены / Tokens"); b2.onclick = () => window.open(s.token_url, "_blank"); row.append(b2);
            t.append(row);
            if (!s.token_from_env) {
                const r2 = mkEl("div", ""); r2.style.cssText = "display:flex;gap:6px;align-items:center;margin-top:4px;";
                tokenInput = mkEl("input"); tokenInput.type = "password";
                tokenInput.style.cssText = "flex:1;padding:7px;background:#0d171e;color:#e0e0e0;border:1px solid #3d6273;border-radius:4px;font:12px monospace;";
                tokenInput.placeholder = s.token_set ? "токен уже сохранён — можно заменить / saved" : "hf_…";
                r2.append(tokenInput);
                const bs = mkEl("button", "ltx-btn go", "3. Сохранить / Save");
                bs.onclick = async () => { const v = tokenInput.value.trim(); if (!v) return; await api.fetchApi("/neron_ltx/token", { method: "POST", body: JSON.stringify({ token: v }) }); await fetchStatus(); render(); };
                r2.append(bs); t.append(r2);
            }
            box.append(t);
        }
        if (busy || d.state === "error" || d.state === "cancelled") {
            const p = mkEl("div", ""); p.style.margin = "8px 0";
            if (busy) {
                const pct = d.total ? Math.min(100, d.done / d.total * 100) : 0;
                const l1 = mkEl("div", "", d.state === "probing" ? "Проверяю файлы… / Checking files…" : `Файл ${d.file_i} из ${d.files_n}: ${d.file}`); p.append(l1);
                const bar = mkEl("div", ""); bar.style.cssText = "height:14px;background:#0d171e;border-radius:7px;overflow:hidden;margin:6px 0;";
                const fill = mkEl("i"); fill.style.cssText = `display:block;height:100%;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,#2a8fc4,#5fd0ff);`; bar.append(fill); p.append(bar);
                if (d.total) { const l2 = mkEl("div", "", `${gb(d.done)} / ${gb(d.total)} ГБ · ${pct.toFixed(1)}% · ${(d.speed || 0).toFixed(1)} МБ/с` + (d.speed > 0 ? ` · ≈ ещё ${fmt((d.total - d.done) / (d.speed * 1024 * 1024) * 1000)}` : "")); l2.style.cssText = "color:#90a4ae;font:12px monospace;"; p.append(l2); }
                const l3 = mkEl("div", "", "Окно можно закрыть — скачивание продолжится. EN: You can close this window, the download continues."); l3.style.cssText = "color:#78909c;font-size:12px;margin-top:4px;"; p.append(l3);
            } else {
                const er = mkEl("div", "", d.message || "Ошибка / Error"); er.style.cssText = "color:#ff8a80;white-space:pre-wrap;background:#2a1414;border-radius:6px;padding:8px 10px;"; p.append(er);
            }
            box.append(p);
        }
        const row = mkEl("div", ""); row.style.cssText = "margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;";
        if (busy) {
            const bs = mkEl("button", "ltx-btn warn", "⏹ Остановить / Stop");
            bs.onclick = async () => { await api.fetchApi("/neron_ltx/cancel", { method: "POST", body: "{}" }); };
            row.append(bs);
        } else {
            const resume = s.files.some((f) => !f.present && f.partial_bytes);
            const bd = mkEl("button", "ltx-btn go", resume ? "⏬ Докачать / Resume" : "⏬ Скачать пакет / Download pack");
            bd.onclick = async () => {
                if (needToken && !s.token_set && tokenInput && tokenInput.value.trim()) {
                    await api.fetchApi("/neron_ltx/token", { method: "POST", body: JSON.stringify({ token: tokenInput.value.trim() }) });
                }
                await api.fetchApi("/neron_ltx/download", { method: "POST", body: JSON.stringify({ pack: s.pack_id }) });
                await fetchStatus(); render();
            };
            row.append(bd);
        }
        const bc = mkEl("button", "ltx-btn", "Закрыть / Close"); bc.onclick = close; row.append(bc);
        box.append(row);
    };
    DL.dialog = { render };
    document.body.append(overlay);
    fetchStatus().then(render);
    render();
}

const HELP_RU = `🎬 Neron LTX Engine — движок LTX 2.5 для максимального качества (15–20 секунд одним проходом).

• ЧТО ЭТО. Видео + звук за одну генерацию: LTX 2.5 distilled (int8) + Gemma 4 + VAE, без нарезки на блоки — на 15–20 с свет, лицо, физика и звук держатся целиком.
• ГЛАВНОЕ (простая панель): длительность 1–20 с, режим (🎯 Качество — 8 шагов + дочистка 3 шага; ⚡ Быстро — черновик 8 шагов), размер кадра, ✨ дочистка деталей (Refine Details), кнопки Модели / Сброс / Справка.
• ⚙ ЭКСПЕРТ прячет всё тонкое: ручной размер, fps, силы кадров, STG, контекстные окна, Refine Details, замок лица, LoRA, модели, сид, длинный ролик кусками (аварийный режим).
• КАЧЕСТВО: по умолчанию — один проход + замок лица. STG, контекстные окна 145/40 и Refine Details IC-LoRA ВЫКЛЮЧЕНЫ по умолчанию (в эксперте/галочкой): на 10-секундном тесте 00021 они дали 22 минуты и артефакты (контекстные окна — второй «спин» и двойную экспозицию на стыке окон ~5.5 с, STG/Refine — глянец и лишнее время). Включай осознанно и проверяй на коротком тесте; замок лица Licon MSR V2 остаётся.
• ВХОДЫ: prompt — что происходит (проза, настоящее время, со звуком); camera_prompt — поведение камеры одной фразой; first_frame — первый кадр; mid_frame_1/2 — якоря на треть и две трети; last_frame — последний кадр (самый сильный рычаг); identity_ref — фото для замка лица (то же фото).
• СОВЕТЫ ДЛЯ 15–20 С: 4–5 смысловых битов (один на 4–5 с), последний бит-завершение («замирает и смотрит в камеру»), один камерный мув словами LTX (static frame, pushes in, tracks…), один источник света, движение с понятным концом. Для максимума резкости ставьте last_frame-якорь.
• МОДЕЛИ И LORA: кнопка 📥 Модели качает стандартный пакет. Дополнительно скачаны: Refine Details LoRA (ltx-2.5-22b-ic-lora-refine-details-1.0), LMS A Little More Sharpness (ltx25_little_more_sharpness_r16_v1), латентный ×2 апскейлер (ltx-2.5-latent-spatial-upscaler-x2) и пак ComfyUI-LTXVideo.
• ПАМЯТЬ И ВРЕМЯ: один проход 15–20 с на 1536×864 — это долго (генерация + Refine Details); прогресс и время видны в шапке панели. Если не хватает памяти — уменьшите размер кадра или выключите Refine Details в эксперте.`;

const HELP_EN = `🎬 Neron LTX Engine — an LTX 2.5 engine for maximum quality (15–20 seconds in a single pass).

• WHAT IT IS. Video + audio in one generation: LTX 2.5 distilled (int8) + Gemma 4 + VAE, no chunk splitting — lighting, face, physics and sound hold for the full 15–20 s.
• MAIN (simple panel): duration 1–20 s, mode (🎯 Quality — 8 steps + 3 refine; ⚡ Fast — 8-step draft), frame size, ✨ detail refine (Refine Details), Models / Reset / Help buttons.
• ⚙ EXPERT hides all fine controls: manual size, fps, frame strengths, STG, context windows, Refine Details, face lock, LoRA, models, seed, chunk-chain fallback.
• QUALITY: by default — single pass + face lock. STG, 145/40 context windows and Refine Details IC-LoRA are OFF by default (enable in expert/checkbox): on the 10 s test 00021 they cost 22 minutes and added artifacts (context windows → a second spin and double exposure at the window seam ~5.5 s; STG/Refine → glossy skin and extra time). Enable deliberately and test short first. Licon MSR V2 face lock stays on.
• INPUTS: prompt — what happens (prose, present tense, with sound); camera_prompt — camera behaviour, one sentence; first_frame; mid_frame_1/2 — anchors at 1/3 and 2/3; last_frame — the strongest lever; identity_ref — reference photo for face lock (same photo).
• TIPS FOR 15–20 s: 4–5 beats (one per 4–5 s), a closing beat (“she settles and looks into the camera”), one camera move from the LTX vocabulary (static frame, pushes in, tracks…), one light source, motion with a clear end. Use a last_frame anchor for maximum sharpness.
• MODELS & LORA: the 📥 Models button downloads the standard pack. Also installed: Refine Details LoRA (ltx-2.5-22b-ic-lora-refine-details-1.0), LMS A Little More Sharpness (ltx25_little_more_sharpness_r16_v1), latent ×2 upscaler (ltx-2.5-latent-spatial-upscaler-x2) and the ComfyUI-LTXVideo pack.
• MEMORY & TIME: a 15–20 s single pass at 1536×864 is slow (generation + Refine Details); progress and time are shown in the panel header. If VRAM is tight, lower the frame size or disable Refine Details in expert mode.`;

function showHelp() { ensureCss(); modalEl(getLang() === "en" ? HELP_EN : HELP_RU, true); }

// ---------- панель ноды ----------
function mountPanel(node, specs) {
    ensureCss();
    for (const w of (node.widgets || [])) hideWidget(w);
    const root = mkEl("div", "ltx-root" + (isExpert(node) ? "" : " ltx-simple"));
    node.__ltxRoot = root;
    const panel = mkEl("div", "ltx-panel"); root.appendChild(panel);
    const head = mkEl("div", "ltx-head");
    const title = mkEl("span", "", "🎬 Neron LTX Engine");
    title.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
    const headR = mkEl("span", "ltx-head-r");
    const clockEl = mkEl("span", "ltx-clock", "⏱ --:--"); clockEl.title = "время генерации / run time";
    const expertBtn = mkEl("button", "ltx-btn ltx-expert-btn"); expertBtn.type = "button";
    expertBtn.onclick = () => { node.properties = node.properties || {}; node.properties.neron_ltx_expert = !isExpert(node); applyLang(); };
    const langBtn = mkEl("button", "ltx-btn ltx-lang"); langBtn.type = "button";
    langBtn.onclick = () => setLang(getLang() === "ru" ? "en" : "ru");
    headR.append(clockEl, expertBtn, langBtn);
    head.append(title, headR); panel.appendChild(head);

    const box = mkEl("div", "ltx-ctl"); panel.appendChild(box);
    const statusEl = mkEl("div", "ltx-status"); panel.appendChild(statusEl);
    const barEl = mkEl("div", "ltx-bar"); barEl.innerHTML = "<i></i>"; panel.appendChild(barEl);
    const barFill = barEl.querySelector("i");
    let lastStatus = { pair: ["Ждёт запуска.", "Waiting for a run."], cls: "" };
    const setStatus = (pair, cls = "") => {
        lastStatus = { pair, cls };
        statusEl.textContent = trServer(Array.isArray(pair) ? tr(pair) : pair);
        statusEl.className = "ltx-status " + cls;
        fit();
    };
    node.__ltxStatusFn = setStatus;
    node.__ltxProgressFn = (d) => {
        if (!d) { barFill.style.width = "0%"; return; }
        if (d.stage) {
            const st = trServer(d.stage);
            statusEl.textContent = st + (d.total > 1 ? ` · ${d.i}/${d.total}` : "");
            statusEl.className = "ltx-status busy";
        }
        if (d.total > 0) barFill.style.width = Math.min(100, (d.i / d.total) * 100).toFixed(1) + "%";
        fit();
    };
    node.__ltxClock = () => {
        const c = CLOCK;
        const mine = c.current != null && String(c.current) === String(node.id);
        let big = "⏱ --:--", cls = "";
        if (c.running) {
            big = (c.approx ? "⏱ ≥" : "⏱ ") + fmt(Date.now() - c.start); cls = "run";
            if (mine && c.stage) {
                const st = trServer(c.stage) + (c.total > 1 ? ` · ${c.i}/${c.total}` : "");
                if (statusEl.textContent !== st) { statusEl.textContent = st; statusEl.className = "ltx-status busy"; }
            }
        } else if (c.start) {
            big = "⏱ " + fmt(c.end - c.start);
            cls = c.result === "ok" ? "done" : "err";
        }
        clockEl.textContent = big; clockEl.className = "ltx-clock " + cls;
    };

    // ===== ПРОСТАЯ ПАНЕЛЬ =====
    box.append(uiSection(["ГЛАВНОЕ / MAIN", "ГЛАВНОЕ / MAIN"], "#2d6a4f"));
    const secSl = uiSlider(node, "seconds", ["Длительность, с", "Length, s"], 1, 20, 0.5, () => sync());
    box.append(secSl.row);
    const secNote = uiNote(["🔗 Длительность приходит с входа seconds_in (автопромптер); ползунок — запасной.", "🔗 Duration comes from the seconds_in input (autoprompter); the slider is a fallback."], "blue");
    secNote.style.display = "none"; box.append(secNote);
    const modeSel = uiSelect(node, "mode", ["Режим", "Mode"], specs.mode?.options, () => sync());
    box.append(modeSel.row);
    const sizeSel = uiSelect(node, "size", ["Размер кадра", "Frame size"], specs.size?.options, () => sync());
    box.append(sizeSel.row);
    const refineT = uiToggle(node, "refine_details", ["✨ Дочистка деталей (Refine Details)", "✨ Detail refine (Refine Details)"], () => sync(), "ltx-simple-only");
    box.append(refineT.row);
    const qNote = uiNote(["Базовый режим: один проход • замок лица. Дополнительно — ✨ Refine Details (галочка выше) или STG/контекстные окна в «⚙ Эксперт» (осторожно: дольше и бывают артефакты).", "Base mode: single pass • face lock. Extras — ✨ Refine Details (checkbox above) or STG/context windows in “⚙ Expert” (slower, may add artifacts)."], "blue");
    box.append(qNote);

    // ===== ЭКСПЕРТ =====
    // РАЗМЕР
    const expSize = mkEl("div", "ltx-exp ltx-ctl");
    expSize.append(uiSection(["РАЗМЕР И FPS (эксперт) / SIZE & FPS (expert)", "РАЗМЕР И FPS (эксперт) / SIZE & FPS (expert)"], "#7a5c2e"));
    const mwSl = uiSlider(node, "manual_width", ["Ручная ширина", "Manual width"], 256, 4096, 32, () => sync()); expSize.append(mwSl.row);
    const mhSl = uiSlider(node, "manual_height", ["Ручная высота", "Manual height"], 256, 4096, 32, () => sync()); expSize.append(mhSl.row);
    const mpSl = uiSlider(node, "megapixels", ["Площадь, Мп", "Area, MP"], 0.2, 4.0, 0.05, () => sync()); expSize.append(mpSl.row);
    const fpsSl = uiSlider(node, "fps", ["Кадров в секунду, fps", "Frames per second, fps"], 8, 60, 1, () => sync()); expSize.append(fpsSl.row);
    const aspectSel = uiSelect(node, "t2v_aspect", ["Форма без картинок", "Shape without images"], specs.t2v_aspect?.options, () => sync()); expSize.append(aspectSel.row);
    box.append(expSize);

    // КАДРЫ
    const expFrames = mkEl("div", "ltx-exp ltx-ctl");
    expFrames.append(uiSection(["КАДРЫ-ЯКОРИ (эксперт) / ANCHOR FRAMES (expert)", "КАДРЫ-ЯКОРИ (эксперт) / ANCHOR FRAMES (expert)"], "#2e6f5e"));
    const fsSl = uiSlider(node, "first_strength", ["Сила первого кадра", "First frame strength"], 0, 1, 0.05, () => sync()); expFrames.append(fsSl.row);
    const msSl = uiSlider(node, "mid_strength", ["Сила промежуточных", "Middle frames strength"], 0, 1, 0.05, () => sync()); expFrames.append(msSl.row);
    const lsSl = uiSlider(node, "last_strength", ["Сила последнего кадра", "Last frame strength"], 0, 1, 0.05, () => sync()); expFrames.append(lsSl.row);
    const m1Sl = uiSlider(node, "mid1_sec", ["Промежуточный 1, с (0 = сам)", "Middle 1 at, s (0 = auto)"], 0, 20, 0.1, () => sync()); expFrames.append(m1Sl.row);
    const m2Sl = uiSlider(node, "mid2_sec", ["Промежуточный 2, с (0 = сам)", "Middle 2 at, s (0 = auto)"], 0, 20, 0.1, () => sync()); expFrames.append(m2Sl.row);
    expFrames.append(uiNote(["Совет: для 15–20 с поставь last_frame-якорь и, если есть, mid_frame_1/2 — движение не «уплывёт».", "Tip: for 15–20 s wire a last_frame anchor and mid_frame_1/2 if available — motion will not drift."]));
    box.append(expFrames);

    // КАЧЕСТВО
    const expQ = mkEl("div", "ltx-exp ltx-ctl");
    expQ.append(uiSection(["КАЧЕСТВО (эксперт) / QUALITY (expert)", "КАЧЕСТВО (эксперт) / QUALITY (expert)"], "#2f5f8a"));
    const stgT = uiToggle(node, "stg", ["⚡ STG — детали и связность движения", "⚡ STG — detail & motion coherence"], () => sync()); expQ.append(stgT.row);
    const stgScaleSl = uiSlider(node, "stg_scale", ["STG · сила", "STG · scale"], 0, 2, 0.05, () => sync()); expQ.append(stgScaleSl.row);
    const stgBlocksTx = uiText(node, "stg_blocks", ["STG · блоки", "STG · blocks"]); expQ.append(stgBlocksTx.row);
    const ctxT = uiToggle(node, "ctx_windows", ["🪟 Контекстные окна (длинный проход)", "🪟 Context windows (long pass)"], () => sync()); expQ.append(ctxT.row);
    const ctxLenSl = uiSlider(node, "ctx_length", ["окна · длина, кадров", "windows · length, frames"], 97, 241, 8, () => sync()); expQ.append(ctxLenSl.row);
    const ctxOvSl = uiSlider(node, "ctx_overlap", ["окна · перекрытие, кадров", "windows · overlap, frames"], 0, 80, 8, () => sync()); expQ.append(ctxOvSl.row);
    const refineExpT = uiToggle(node, "refine_details", ["✨ Refine Details — дочистка деталей", "✨ Refine Details — detail pass"], () => sync()); expQ.append(refineExpT.row);
    const refineScaleSl = uiSlider(node, "refine_scale", ["дочистка · масштаб канваса", "refine · canvas scale"], 1, 2, 0.05, () => sync()); expQ.append(refineScaleSl.row);
    const outShSl = uiSlider(node, "output_sharpen", ["Резкость выхода", "Output sharpen"], 0, 1, 0.05, () => sync()); expQ.append(outShSl.row);
    const smoothT = uiToggle(node, "smooth", ["Плавность ×2 (RIFE)", "Smoothness ×2 (RIFE)"], () => sync()); expQ.append(smoothT.row);
    const inUpSel = uiSelect(node, "input_upscale", ["Апскейл входа", "Input upscale"], specs.input_upscale?.options, () => sync()); expQ.append(inUpSel.row);
    const inShSl = uiSlider(node, "input_sharpen", ["Резкость входа", "Input sharpen"], 0, 2, 0.05, () => sync()); expQ.append(inShSl.row);
    const compSl = uiSlider(node, "img_compression", ["Сжатие кадра (Lightricks 18 / Neron 0)", "Image compression (Lightricks 18 / Neron 0)"], 0, 100, 1, () => sync()); expQ.append(compSl.row);
    box.append(expQ);

    // ЗАМОК ЛИЦА
    const expFace = mkEl("div", "ltx-exp ltx-ctl");
    expFace.append(uiSection(["ЗАМОК ЛИЦА (вход identity_ref) / FACE LOCK (identity_ref input)", "ЗАМОК ЛИЦА (вход identity_ref) / FACE LOCK (identity_ref input)"], "#2f6f6a"));
    const faceSel = uiSelect(node, "face_lock", ["Режим замка", "Lock mode"], specs.face_lock?.options, () => sync()); expFace.append(faceSel.row);
    const faceStrSl = uiSlider(node, "face_lock_strength", ["Сила замка", "Lock strength"], 0, 2, 0.05, () => sync()); expFace.append(faceStrSl.row);
    const faceLoraSl = uiSlider(node, "face_lock_lora", ["Сила LoRA замка", "Lock LoRA strength"], -2, 2, 0.05, () => sync()); expFace.append(faceLoraSl.row);
    const faceZoomSl = uiSlider(node, "face_crop_zoom", ["Кроп лица, ×", "Face crop zoom, ×"], 1.2, 4, 0.1, () => sync()); expFace.append(faceZoomSl.row);
    const faceNote = uiNote(["Подключи фото-референс во вход identity_ref — замок лица работает только с ним.", "Wire a reference photo into identity_ref — face lock works only with it."], "warn"); expFace.append(faceNote);
    box.append(expFace);

    // LORA
    const expLora = mkEl("div", "ltx-exp ltx-ctl");
    expLora.append(uiSection(["LORA (эксперт) / LORA (expert)", "LORA (эксперт) / LORA (expert)"], "#5b3f7a"));
    const lora1Sel = uiSelect(node, "lora_1", ["LoRA 1", "LoRA 1"], specs.lora_1?.options, () => sync()); expLora.append(lora1Sel.row);
    const lora1Sl = uiSlider(node, "lora_1_strength", ["LoRA 1 · сила", "LoRA 1 · strength"], -2, 2, 0.05, () => sync()); expLora.append(lora1Sl.row);
    const lora2Sel = uiSelect(node, "lora_2", ["LoRA 2", "LoRA 2"], specs.lora_2?.options, () => sync()); expLora.append(lora2Sel.row);
    const lora2Sl = uiSlider(node, "lora_2_strength", ["LoRA 2 · сила", "LoRA 2 · strength"], -2, 2, 0.05, () => sync()); expLora.append(lora2Sl.row);
    expLora.append(uiNote(["LMS A Little More Sharpness уже в списке LoRA (ставь 0.5–0.8). Refine Details включается галочкой выше.", "LMS A Little More Sharpness is already in the LoRA list (use 0.5–0.8). Refine Details is toggled above."]));
    box.append(expLora);

    // МОДЕЛИ
    const expModels = mkEl("div", "ltx-exp ltx-ctl");
    expModels.append(uiSection(["МОДЕЛИ (эксперт) / MODELS (expert)", "МОДЕЛИ (эксперт) / MODELS (expert)"], "#7a3f3f"));
    const unetSel = uiSelect(node, "unet_model", ["Модель LTX", "LTX model"], specs.unet_model?.options, () => sync()); expModels.append(unetSel.row);
    const clipSel = uiSelect(node, "clip_model", ["Текстовый энкодер", "Text encoder"], specs.clip_model?.options, () => sync()); expModels.append(clipSel.row);
    const vvSel = uiSelect(node, "vae_video_model", ["VAE видео", "Video VAE"], specs.vae_video_model?.options, () => sync()); expModels.append(vvSel.row);
    const vaSel = uiSelect(node, "vae_audio_model", ["VAE звука", "Audio VAE"], specs.vae_audio_model?.options, () => sync()); expModels.append(vaSel.row);
    const interpSel = uiSelect(node, "interp_model", ["Модель плавности", "Smoothness model"], specs.interp_model?.options, () => sync()); expModels.append(interpSel.row);
    box.append(expModels);

    // СИД
    const expSeed = mkEl("div", "ltx-exp ltx-ctl");
    expSeed.append(uiSection(["СИД (эксперт) / SEED (expert)", "СИД (эксперт) / SEED (expert)"], "#4d4d55"));
    const seedRow = mkEl("div", "ltx-seedrow");
    const seedLab = setT(mkEl("label"), ["Сид", "Seed"]);
    const seedInp = mkEl("input"); seedInp.type = "number"; seedInp.min = "0"; seedInp.step = "1";
    seedInp.onchange = () => { const v = Number(seedInp.value); if (isFinite(v)) wset(node, "seed", Math.max(0, Math.trunc(v))); };
    const dice = uiButton(["🎲", "🎲"], () => { wset(node, "seed", Math.floor(Math.random() * 0xFFFFFFFF)); sync(); });
    seedRow.append(seedLab, seedInp, dice); expSeed.append(seedRow);
    box.append(expSeed);

    // ДЛИННЫЙ РОЛИК
    const expLong = mkEl("div", "ltx-exp ltx-ctl");
    expLong.append(uiSection(["ДЛИННЫЙ РОЛИК (эксперт) / LONG CLIP (expert)", "ДЛИННЫЙ РОЛИК (эксперт) / LONG CLIP (expert)"], "#6f5a3a"));
    const longSel = uiSelect(node, "long_mode", ["Режим длинного ролика", "Long clip mode"], specs.long_mode?.options, () => sync()); expLong.append(longSel.row);
    const chunkSl = uiSlider(node, "chunk_seconds", ["Длина куска, с", "Chunk length, s"], 2, 10, 0.5, () => sync()); expLong.append(chunkSl.row);
    const overSl = uiSlider(node, "overlap_frames", ["Перекрытие, кадров", "Overlap, frames"], 9, 33, 8, () => sync()); expLong.append(overSl.row);
    expLong.append(uiNote(["«Один проход» — главный режим для 15–20 с. «Кусками» — аварийный fallback для очень длинных клипов (на стыках возможны ступеньки).", "“Single pass” is the main mode for 15–20 s. “Chunk chain” is a fallback for very long clips (seams may show)."], "warn"));
    box.append(expLong);

    // КНОПКИ
    const foot = mkEl("div", "ltx-btns");
    const modelsBtn = uiButton(["📥 Модели", "📥 Models"], () => openModelsDialog(false), "");
    node.__ltxModelsLabel = (pair) => { modelsBtn.dataset.t = JSON.stringify(pair); modelsBtn.textContent = tr(pair); };
    foot.append(modelsBtn);
    foot.append(uiButton(["↺ Сброс", "↺ Reset"], () => resetAll(node, specs)));
    foot.append(uiButton(["❓ Справка", "❓ Help"], () => showHelp()));
    box.append(foot);

    // ---------- синхронизация ----------
    function applyLang() {
        root.classList.toggle("ltx-simple", !isExpert(node));
        relabelTree(root);
        expertBtn.classList.toggle("on", isExpert(node));
        expertBtn.textContent = isExpert(node) ? tr(["⚙ Эксперт", "⚙ Expert"]) : tr(["⚙ Эксперт", "⚙ Expert"]);
        expertBtn.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]);
        langBtn.textContent = getLang() === "en" ? "🌐 EN" : "🌐 RU";
        langBtn.title = tr(["Переключить язык (RU/EN)", "Switch language (RU/EN)"]);
        // опции select-ов перерисовываем с переводом, сохраняя выбранное
        for (const [sel, pair] of selectRefs) {
            const cur = sel.value;
            const opts = specs[pair.name]?.options || [];
            fillSelect(sel, opts);
            if (cur) sel.value = cur;
            else sel.selectedIndex = 0;
        }
        sync();
        fit();
    }
    const selectRefs = [
        [modeSel.el, { name: "mode" }], [sizeSel.el, { name: "size" }], [aspectSel.el, { name: "t2v_aspect" }],
        [inUpSel.el, { name: "input_upscale" }], [faceSel.el, { name: "face_lock" }],
        [lora1Sel.el, { name: "lora_1" }], [lora2Sel.el, { name: "lora_2" }], [unetSel.el, { name: "unet_model" }],
        [clipSel.el, { name: "clip_model" }], [vvSel.el, { name: "vae_video_model" }], [vaSel.el, { name: "vae_audio_model" }],
        [interpSel.el, { name: "interp_model" }], [longSel.el, { name: "long_mode" }],
    ];
    function sync() {
        relabelTree(root);
        const g = (n) => wget(node, n);
        const v = (n, d) => { const w = g(n); return w ? w.value : d; };
        secSl.set(v("seconds", 5));
        const secLinked = (node.inputs || []).some((i) => i.name === "seconds_in" && i.link != null);
        secNote.style.display = secLinked ? "" : "none";
        modeSel.set(v("mode", specs.mode?.options?.[0]));
        sizeSel.set(v("size", specs.size?.options?.[0]));
        refineT.set(v("refine_details", false));
        const size = String(v("size", ""));
        const show = (row, on) => { row.style.display = on ? "" : "none"; };
        show(mwSl.row, size.startsWith("Ручной")); show(mhSl.row, size.startsWith("Ручной"));
        show(mpSl.row, size.startsWith("По площади"));
        show(aspectSel.row, size.startsWith("Авто") || size.startsWith("По площади"));
        mwSl.set(v("manual_width", 1280)); mhSl.set(v("manual_height", 704)); mpSl.set(v("megapixels", 1.0));
        fpsSl.set(v("fps", 24)); aspectSel.set(v("t2v_aspect"));
        fsSl.set(v("first_strength", 0.7)); msSl.set(v("mid_strength", 1)); lsSl.set(v("last_strength", 1));
        m1Sl.set(v("mid1_sec", 0)); m2Sl.set(v("mid2_sec", 0));
        const stg = v("stg", false); stgT.set(stg); show(stgScaleSl.row, stg); show(stgBlocksTx.row, stg);
        stgScaleSl.set(v("stg_scale", 1)); stgBlocksTx.set(v("stg_blocks", "29"));
        const ctx = v("ctx_windows", false); ctxT.set(ctx); show(ctxLenSl.row, ctx); show(ctxOvSl.row, ctx);
        ctxLenSl.set(v("ctx_length", 145)); ctxOvSl.set(v("ctx_overlap", 40));
        const rd = v("refine_details", false); refineExpT.set(rd); show(refineScaleSl.row, rd);
        refineScaleSl.set(v("refine_scale", 1));
        outShSl.set(v("output_sharpen", 0.1)); smoothT.set(v("smooth", true));
        inUpSel.set(v("input_upscale")); inShSl.set(v("input_sharpen", 0.5)); compSl.set(v("img_compression", 0));
        const idLinked = (node.inputs || []).some((i) => i.name === "identity_ref" && i.link != null);
        faceSel.set(v("face_lock")); faceStrSl.set(v("face_lock_strength", 1)); faceLoraSl.set(v("face_lock_lora", 1)); faceZoomSl.set(v("face_crop_zoom", 2));
        const fl = String(v("face_lock", "🧬")); const flOn = !fl.startsWith("—") && !fl.startsWith("выкл");
        show(faceSel.row, idLinked); show(faceStrSl.row, idLinked && flOn); show(faceLoraSl.row, idLinked && flOn);
        show(faceZoomSl.row, idLinked && fl.startsWith("🧬 Best")); show(faceNote, !idLinked);
        lora1Sel.set(v("lora_1")); lora1Sl.set(v("lora_1_strength", 1)); lora2Sel.set(v("lora_2")); lora2Sl.set(v("lora_2_strength", 1));
        unetSel.set(v("unet_model")); clipSel.set(v("clip_model")); vvSel.set(v("vae_video_model")); vaSel.set(v("vae_audio_model")); interpSel.set(v("interp_model"));
        if (document.activeElement !== seedInp) seedInp.value = String(v("seed", 1));
        const lm = String(v("long_mode", "")); longSel.set(lm);
        show(chunkSl.row, lm.startsWith("Кусками")); show(overSl.row, lm.startsWith("Кусками"));
        chunkSl.set(v("chunk_seconds", 5)); overSl.set(v("overlap_frames", 17));
    }
    node.__ltxSync = () => { try { sync(); } catch (_) {} };

    // размер ноды
    let raf = 0, fittedAttached = false;
    const height = () => Math.ceil(panel.scrollHeight) + 12;
    const fit = (force) => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
            if (!domVisible(root)) { fittedAttached = false; return; }
            fittedAttached = true;
            try {
                const w = Math.max(node.size?.[0] || 420, 420);
                const sz = node.computeSize();
                if (force || Math.abs((node.size?.[1] || 0) - sz[1]) > 1) node.setSize([w, sz[1]]);
            } catch (_) {}
            try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
        });
    };
    const dw = node.addDOMWidget("ltx_ui", "ltx_ui", root, {
        serialize: false, hideOnZoom: false, getMinHeight: height, getHeight: height,
    });
    if (dw) { dw.serialize = false; dw.computeSize = () => [Math.max(node.size?.[0] || 420, 420), height()]; }
    const odf = node.onDrawForeground;
    node.onDrawForeground = function () { if (!fittedAttached && domVisible(root)) fit(false); return odf?.apply(this, arguments); };
    const visTmr = setInterval(() => {
        if (!(app.graph?._nodes || []).includes(node)) { clearInterval(visTmr); return; }
        if (!fittedAttached && domVisible(root)) fit(false);
    }, 450);
    window.addEventListener("neron-ltx-lang", applyLang);

    node.__ltxApplyLang = applyLang;
    node.__ltxFit = fit;
    sync();
    applyLang();
    setTimeout(() => fit(true), 60);
    setTimeout(() => fit(true), 350);
}

function resetAll(node, specs) {
    for (const w of node.widgets || []) {
        const o = specs[w.name];
        if (!o || !("default" in o)) continue;
        if (w.name === "input_upscale") continue;
        w.value = o.default;
        try { w.callback?.(w.value, app.canvas, node, [0, 0], null); } catch (_) {}
    }
    try { node.__ltxSync?.(); node.__ltxFit?.(true); } catch (_) {}
}

app.registerExtension({
    name: "Neron.LTX.Engine",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE) return;
        const specs = {};
        for (const grp of ["required", "optional"])
            for (const [k, s] of Object.entries(nodeData.input?.[grp] || {}))
            {
                if (Array.isArray(s) && s[1] && typeof s[1] === "object") {
                    specs[k] = Object.assign({}, s[1]);
                    if (Array.isArray(s[0])) specs[k].options = s[0];
                } else {
                    specs[k] = {};
                }
            }
        const origCreated = nodeType.prototype.onNodeCreated;
        const origConfigure = nodeType.prototype.onConfigure;
        const origRemoved = nodeType.prototype.onRemoved;
        const origConns = nodeType.prototype.onConnectionsChange;

        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated?.apply(this, arguments);
            const node = this;
            node.color = "#1d3a48"; node.bgcolor = "#102530"; node.resizable = true;
            for (const w of node.widgets || []) {
                if (!["seconds", "long_mode", "face_lock", "size", "ident", "expert"].includes(w.name)) continue;
            }
            hookClock(); hookDownload(); DL.nodes.add(node); CLOCK.nodes.add(node);
            mountPanel(node, specs);
            const origRem = node.onRemoved;
            node.onRemoved = function () { DL.nodes.delete(this); CLOCK.nodes.delete(this); window.removeEventListener("neron-ltx-lang", this.__ltxApplyLang); return origRem?.apply(this, arguments); };
            const origCfg = node.onConfigure;
            node.onConfigure = function () { const rr = origCfg?.apply(this, arguments); setTimeout(() => { this.__ltxSync?.(); this.__ltxApplyLang?.(); this.__ltxFit?.(true); }, 60); return rr; };
            const origCC = node.onConnectionsChange;
            node.onConnectionsChange = function () { const rr = origCC?.apply(this, arguments); setTimeout(() => this.__ltxSync?.(), 30); return rr; };
            fetchStatus().then((s) => { if (s && !s.all_present && !DL.autoShown) { DL.autoShown = true; openModelsDialog(true); } });
            return r;
        };
        nodeType.prototype.onConfigure = function () {
            const r = origConfigure?.apply(this, arguments);
            setTimeout(() => { this.__ltxSync?.(); this.__ltxApplyLang?.(); this.__ltxFit?.(true); }, 60);
            return r;
        };
    },
});
