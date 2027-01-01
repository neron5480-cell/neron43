// ============================================================================
//  Neron Music Video · общие детали панелей (RU / EN)
//  Свой самодостаточный набор: пакет не зависит от других папок Neron.
//  Оформление — как у нод Neron Audio Studio: те же переменные темы (--nt-*),
//  тот же нижний футер с «Справка» / «Сброс», та же подгонка размера ноды.
// ============================================================================
import { app } from "../../scripts/app.js";

// Язык интерфейса один на все ноды Neron: ключ темы Audio Studio + свой ключ MV.
// / One UI language for all Neron nodes: the Audio Studio theme key + an MV key.
const LANG_KEY = "neron-audio-theme-lang";
const LANG_KEY_MV = "neron-mv-lang";

function readLang() {
    try {
        const a = localStorage.getItem(LANG_KEY);
        if (a === "ru" || a === "en") return a;
        const b = localStorage.getItem(LANG_KEY_MV);
        if (b === "ru" || b === "en") return b;
    } catch (e) { /* ок */ }
    return /^ru/i.test((typeof navigator !== "undefined" && navigator.language) || "ru") ? "ru" : "en";
}

export const LANG = { cur: readLang(), listeners: new Set() };
export const T = (ru, en) => (LANG.cur === "en" ? en : ru);

export function setLang(l) {
    l = l === "en" ? "en" : "ru";
    if (l === LANG.cur) return;
    LANG.cur = l;
    try { localStorage.setItem(LANG_KEY, l); localStorage.setItem(LANG_KEY_MV, l); } catch (e) { /* ок */ }
    for (const f of [...LANG.listeners]) {
        try { f(l); } catch (e) { console.warn("[Neron MV] lang listener:", e); }
    }
    try { window.dispatchEvent(new CustomEvent("neron-mv-lang", { detail: l })); } catch (e) { /* ок */ }
}

// Другой пакет Neron (Audio Studio) переключил язык — подхватить без перезагрузки.
try {
    window.addEventListener("storage", (e) => {
        if (e.key === LANG_KEY && (e.newValue === "ru" || e.newValue === "en") && e.newValue !== LANG.cur) {
            LANG.cur = e.newValue;
            for (const f of [...LANG.listeners]) { try { f(LANG.cur); } catch (err) { /* ок */ } }
        }
    });
} catch (e) { /* ок */ }

export function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

function injectCommonStyles() {
    if (document.getElementById("neron-common-styles")) return;
    const s = document.createElement("style");
    s.id = "neron-common-styles";
    s.textContent = `
.nl-seg{display:inline-flex;border-radius:7px;overflow:hidden;border:1px solid var(--nt-line2,#3a3d46);flex:none;vertical-align:middle}
.nl-seg button{height:24px;padding:0 8px;border:none;background:var(--nt-input,#17181c);color:var(--nt-muted,#9aa0ae);font-size:10px;font-weight:800;cursor:pointer;white-space:nowrap;
  font-family:"Segoe UI",Arial,sans-serif;line-height:24px}
.nl-seg button:hover{color:var(--nt-text,#cfd2d8)}
.nl-seg button.on{background:var(--nt-bright,#ffd166);color:#111}
/* Справка (?) и сброс — общие для всех нод / Help and reset — shared by every node */
.nhr{display:inline-flex;align-items:center;gap:4px;flex:none}
.nas-panel{width:100%;display:flex;flex-direction:column;min-width:0}
.nas-panel>:first-child{flex:none}
.nas-footer{display:flex;align-items:center;gap:8px;padding:4px 8px;box-sizing:border-box;flex:none;background:var(--nt-panel,#1b1d23);border-radius:6px}
.nas-footer>button{flex:1;min-width:0;height:28px!important;line-height:26px!important;padding:0 5px!important;border:0;border-radius:5px;font:700 13px "Segoe UI",Arial,sans-serif;color:white!important;background:#3063a5!important;cursor:pointer}
.nas-footer>.nhr-reset{flex:0 1 34%;background:#484e5c!important}
.nas-footer>.armed{background:#af3743!important}
.nas-footer>button:hover{filter:brightness(1.2)}
.nhr-btn{height:24px;min-width:26px;padding:0 6px;border:none;border-radius:5px;background:var(--nt-btn,#4a4e5a);color:var(--nt-text,#e6e8ee);
  font-size:13px;font-weight:700;line-height:24px;cursor:pointer;flex:none;white-space:nowrap;font-family:"Segoe UI",Arial,sans-serif}
.nhr-btn:hover{filter:brightness(1.18)}
.nhr-btn.armed{background:#b3414a;color:#fff;font-size:10px}
.nhr-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;
  padding:20px;font-family:"Segoe UI",Arial,sans-serif}
.nhr-card{width:100%;max-width:620px;max-height:80vh;display:flex;flex-direction:column;background:#1b1d24;color:#e6e8ee;
  border:1px solid #3a3d46;border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,.55);overflow:hidden}
.nhr-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;background:#23262e;font-size:13px}
.nhr-x{width:26px;height:26px;border:none;border-radius:6px;background:#3a3d46;color:#e6e8ee;font-size:13px;cursor:pointer;line-height:26px;padding:0}
.nhr-x:hover{filter:brightness(1.2)}
.nhr-body{padding:12px 16px 14px;font-size:12.5px;line-height:1.6;overflow:auto;user-select:text}
.nhr-body b{color:#ffd166}
.nhr-body ul{margin:6px 0 8px 18px;padding:0}
.nhr-body li{margin:2px 0}
.nhr-body p{margin:6px 0}
.nhr-body code{background:#23262e;border-radius:4px;padding:0 4px;font-size:12px}
`;
    document.head.appendChild(s);
}

export function langSwitcher() {
    injectCommonStyles();
    const seg = el("span", "nl-seg");
    seg.title = T("Язык интерфейса", "Interface language");
    for (const [code, label] of [["ru", "RU"], ["en", "EN"]]) {
        const b = el("button", LANG.cur === code ? "on" : "", label);
        b.type = "button";
        b.title = code === "ru" ? "Русский" : "English";
        b.addEventListener("pointerdown", (e) => e.stopPropagation());
        b.addEventListener("click", (e) => { e.stopPropagation(); setLang(code); });
        seg.appendChild(b);
    }
    return seg;
}

// ----------------------------------------------------------------------------
//  Окно справки / help modal
// ----------------------------------------------------------------------------
let nhrModal = null;
function nhrOnKey(e) {
    if (e.key === "Escape" && nhrModal) { e.stopPropagation(); closeHelpModal(); }
}
function closeHelpModal() {
    if (nhrModal) { try { nhrModal.remove(); } catch (e) { /* ок */ } nhrModal = null; }
    document.removeEventListener("keydown", nhrOnKey, true);
}
function openHelpModal(title, html) {
    closeHelpModal();
    const wrap = el("div", "nhr-modal");
    const card = el("div", "nhr-card");
    const head = el("div", "nhr-head");
    head.appendChild(el("b", "", title || T("Справка", "Help")));
    const x = el("button", "nhr-x", "✕");
    x.type = "button";
    x.title = T("Закрыть (Esc)", "Close (Esc)");
    head.appendChild(x);
    const body = el("div", "nhr-body");
    body.innerHTML = html || "";
    card.appendChild(head); card.appendChild(body); wrap.appendChild(card);
    wrap.addEventListener("pointerdown", (e) => { e.stopPropagation(); if (e.target === wrap) closeHelpModal(); });
    x.addEventListener("click", closeHelpModal);
    document.body.appendChild(wrap);
    nhrModal = wrap;
    document.addEventListener("keydown", nhrOnKey, true);
}

// opts: { helpRu, helpEn, titleRu, titleEn, onReset, resetTitleRu, resetTitleEn }
export function makeHelpReset(opts) {
    injectCommonStyles();
    const o = opts || {};
    const box = el("span", "nhr");
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    box.addEventListener("dblclick", (e) => e.stopPropagation());
    if (o.helpRu || o.helpEn) {
        const help = el("button", "nhr-btn", T("Справка", "Help"));
        help.type = "button";
        help.title = T("Справка", "Help");
        help.setAttribute("aria-label", help.title);
        help.addEventListener("click", (e) => {
            e.stopPropagation();
            const en = LANG.cur === "en";
            const title = (en ? o.titleEn : o.titleRu) || o.titleRu || o.titleEn || T("Справка", "Help");
            openHelpModal(title, en ? (o.helpEn || o.helpRu) : (o.helpRu || o.helpEn));
        });
        box.appendChild(help);
    }
    if (typeof o.onReset === "function") {
        const rst = el("button", "nhr-btn nhr-reset", T("Сброс", "Reset"));
        rst.type = "button";
        const label = T("Сброс настроек", "Reset settings");
        rst.setAttribute("aria-label", label);
        rst.title = (o.resetTitleRu && o.resetTitleEn ? T(o.resetTitleRu, o.resetTitleEn) : label)
            + T(". Нажмите дважды. Файлы на диске останутся.", ". Click twice. Files on disk are kept.");
        let armed = null;
        const disarm = () => { armed = null; rst.classList.remove("armed"); rst.textContent = T("Сброс", "Reset"); };
        rst.addEventListener("click", (e) => {
            e.stopPropagation();
            if (!armed) {
                rst.classList.add("armed");
                rst.textContent = T("ТОЧНО?", "SURE?");
                armed = setTimeout(disarm, 2500);
                return;
            }
            clearTimeout(armed);
            disarm();
            try { o.onReset(); } catch (err) { console.warn("[Neron MV] reset:", err); }
        });
        box.appendChild(rst);
    }
    return box;
}

export const FOOTER_H = 36;

// DOM-виджет панели в оболочке с нижним футером (Справка / Сброс переезжают в футер).
export function addStudioWidget(node, name, type, panel, options) {
    if (node.__ntsPanel) return node.addDOMWidget(name, type, panel, options);
    const shell = el("div", "nas-panel");
    const footer = el("div", "nas-footer");
    footer.style.height = FOOTER_H + "px";
    const help = [...panel.querySelectorAll("button")].find((b) => b.textContent === T("Справка", "Help"));
    const reset = panel.querySelector(".nhr-reset");
    const setup = panel.querySelector(".nas-models");
    for (const button of [help, setup, reset]) {
        if (!button) continue;
        const old = button.closest(".nhr");
        footer.appendChild(button);
        if (old && !old.children.length) old.remove();
    }
    for (const ev of ["pointerdown", "mousedown", "dblclick", "click"]) {
        footer.addEventListener(ev, (e) => e.stopPropagation());
    }
    shell.append(panel, footer);
    return node.addDOMWidget(name, type, shell, options);
}

// ----------------------------------------------------------------------------
//  Пересборка панели при смене языка (как в нодах Audio Studio)
// ----------------------------------------------------------------------------
const DISPOSE_KEYS = ["neronDispose", "neronClipDispose", "neronDisposeVideo"];

export function relocalize(node, setup) {
    let added = [];
    let disposeKey = null;
    let origDispose = null;   // настоящий dispose от setup (без обёртки) / the real dispose set by setup
    const originalResize = node.onResize;
    const originalMenu = node.getExtraMenuOptions;
    const disposeOld = () => {
        const k = disposeKey || DISPOSE_KEYS.find((x) => typeof node[x] === "function");
        if (!k) return;
        const fn = origDispose || node[k];
        if (typeof fn === "function") {
            try { fn.call(node); } catch (e) { console.warn("[Neron MV] dispose:", e); }
        }
        try { delete node[k]; } catch (e) { node[k] = undefined; }
        disposeKey = null;
        origDispose = null;
    };
    const onLang = () => {
        // нода ещё не на холсте или уже пересобирается — слушатель не теряем
        if (!node.graph || node.__nlBusy) return;
        node.__nlBusy = true;
        try {
            const size = node.size ? [node.size[0], node.size[1]] : null;
            disposeOld();
            node.onResize = originalResize;
            node.getExtraMenuOptions = originalMenu;
            for (const w of added) {
                try {
                    if (node.removeWidget) node.removeWidget(w);
                    else { const i = (node.widgets || []).indexOf(w); if (i >= 0) node.widgets.splice(i, 1); }
                } catch (e) { /* ок */ }
                try { if (w.element && w.element.remove) w.element.remove(); } catch (e) { /* ок */ }
            }
            added = build();
            try { if (size && node.setSize) node.setSize(size); } catch (e) { /* ок */ }
            try { if (node.setDirtyCanvas) node.setDirtyCanvas(true, true); } catch (e) { /* ок */ }
        } finally {
            node.__nlBusy = false;
        }
    };
    const build = () => {
        const before = new Set(node.widgets || []);
        for (const k of DISPOSE_KEYS) { try { delete node[k]; } catch (e) { node[k] = undefined; } }
        disposeKey = null;
        origDispose = null;
        setup(node);
        const k = DISPOSE_KEYS.find((x) => typeof node[x] === "function") || null;
        if (k) {
            const orig = node[k];
            const wrapped = () => {
                LANG.listeners.delete(onLang);
                try { delete node.__neronLangWrap; } catch (e) { /* ок */ }
                if (disposeKey === k && origDispose === orig) { disposeKey = null; origDispose = null; }
                return orig.apply(node, arguments);
            };
            node[k] = wrapped;
            node.__neronLangWrap = k;
            disposeKey = k;
            origDispose = orig;
        }
        return (node.widgets || []).filter((w) => !before.has(w));
    };
    try { added = build(); } catch (e) { console.error("[Neron MV] setup:", e); }
    LANG.listeners.add(onLang);
}

// ----------------------------------------------------------------------------
//  Размер ноды задаёт пользователь; пока не трогали — высота по содержимому.
//  Как в Audio Studio: правый клик → «Авто-размер» возвращает автоподгонку.
// ----------------------------------------------------------------------------
export function makeUserSized(node, domWidget, root, opts) {
    const minH = opts.minH || 120;
    const autoH = opts.autoH;
    const margin = opts.margin ?? 14;
    node.properties = node.properties || {};
    const manual = () => node.properties.neron_manual_size === true;
    const curH = () => {
        if (!manual()) return autoH();
        const h = Number(node.properties.neron_panel_h);
        const v = h > 0 ? Math.max(minH, h) : autoH();
        return opts.grow ? Math.max(v, autoH()) : v;
    };
    const o = domWidget.options || (domWidget.options = {});
    o.getMinHeight = () => FOOTER_H + (manual() ? minH : curH());
    o.getHeight = () => FOOTER_H + curH();
    o.getMaxHeight = () => FOOTER_H + curH();
    // пока ноду тянут мышью — просим минимум, чтобы её можно было и уменьшить
    domWidget.computeSize = (width) => [width, FOOTER_H + (manual() && app.canvas?.resizing_node === node ? minH : curH())];
    let fitting = false;
    const apply = () => {
        root.style.height = curH() + "px";
        if (opts.onLayout) { try { opts.onLayout(curH()); } catch (e) { /* ок */ } }
    };
    // высота ноды под содержимое — только пока размер не трогали руками
    let tries = 0;
    const fit = () => {
        apply();
        const top = domWidget.last_y;
        // нода ещё не нарисована: позиция панели неизвестна — попробовать чуть позже
        if (top == null && tries++ < 30) { setTimeout(fit, 100); return; }
        if (fitting || top == null || !node.size) return;
        tries = 0;
        const need = Math.round(top + FOOTER_H + curH() + margin);
        if (manual() ? node.size[1] < need : Math.abs(node.size[1] - need) > 2) {
            fitting = true;
            node.setSize([node.size[0], need]);
            fitting = false;
        }
        if (typeof node.setDirtyCanvas === "function") node.setDirtyCanvas(true, true);
    };
    const onResize0 = node.onResize;
    node.onResize = function () {
        const r = onResize0 ? onResize0.apply(this, arguments) : undefined;
        if (!fitting && app.canvas?.resizing_node === node) {
            node.properties.neron_manual_size = true;
            const top = domWidget.last_y;
            if (top != null) node.properties.neron_panel_h = Math.max(minH, Math.round(node.size[1] - top - FOOTER_H - margin));
            requestAnimationFrame(apply);
        } else if (!fitting && !manual()) {
            requestAnimationFrame(fit);      // ширина поменялась — высота под содержимое
        } else {
            requestAnimationFrame(apply);
        }
        return r;
    };
    const menu0 = node.getExtraMenuOptions;
    node.getExtraMenuOptions = function (canvas, options) {
        const r = menu0 ? menu0.apply(this, arguments) : undefined;
        if (manual() && Array.isArray(options)) {
            options.push(null, {
                content: T("↕ Авто-размер", "↕ Auto size"),
                callback: () => { node.properties.neron_manual_size = false; fit(); },
            });
        }
        return r;
    };
    root.style.overflow = "auto";
    apply();
    setTimeout(fit, 60);
    return { curH, manual, fit, apply };
}

export { openHelpModal };
