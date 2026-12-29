import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
// Язык интерфейса один на всю студию — тот же, что у ноды темы (ключ neron-audio-theme-lang). / One studio UI language, shared with the theme node.
import { LANG, T, setLang } from "./nts_core.js";
import { quickStart } from "./studio_help.js";

// ============================================================================
//  Общие детали для всех нод Neron: панель проектов (СОХРАНИТЬ / ОТКРЫТЬ / НОВЫЙ)
//  Проекты лежат в  output/Neron_Projects/<тип>/<название>.json
// ============================================================================

function el(tag, className, text) {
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
.nc-proj{display:flex;align-items:center;gap:6px;min-width:0;height:24px;flex:none;
  font-family:"Segoe UI",Arial,sans-serif}
.nc-lbl{font-size:11px;font-weight:700;color:#b388ff;letter-spacing:.5px;flex:none}
.nc-in{flex:1;min-width:60px;height:22px;box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);border:1px solid var(--nt-line,#33363e);
  border-radius:4px;font-size:11px;padding:0 6px;outline:none}
.nc-in:focus{border-color:#6b4fb3}
.nc-sel{width:150px;flex:none;height:22px;box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);border:1px solid var(--nt-line,#33363e);
  border-radius:4px;font-size:11px;outline:none;padding:0 2px}
.nc-sel option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
.nc-btn{height:22px;padding:0 9px;border:none;border-radius:5px;color:#fff;font-size:10px;font-weight:700;cursor:pointer;
  flex:none;line-height:22px;background:var(--nt-btn,#4a4e5a);white-space:nowrap}
.nc-btn:hover{filter:brightness(1.18)}
.nc-check{display:flex;align-items:center;gap:3px;font-size:10px;font-weight:700;color:var(--nt-muted2,#9aa0ae);white-space:nowrap;
  cursor:pointer;flex:none}
.nl-seg{display:inline-flex;border-radius:7px;overflow:hidden;border:1px solid var(--nt-line2,#3a3d46);flex:none;vertical-align:middle}
.nl-seg button{height:24px;padding:0 8px;border:none;background:var(--nt-input,#17181c);color:var(--nt-muted,#9aa0ae);font-size:10px;font-weight:800;cursor:pointer;white-space:nowrap;
  font-family:"Segoe UI",Arial,sans-serif;line-height:24px}
.nl-seg button:hover{color:var(--nt-text,#cfd2d8)}
.nl-seg button.on{background:var(--nt-bright,#ffd166);color:#111}
/* Справка (?) и сброс (↺) — общие для всех нод / Help and reset — shared by every node */
.nhr{display:inline-flex;align-items:center;gap:4px;flex:none}
.nas-panel{width:100%;display:flex;flex-direction:column;min-width:0}
.nas-panel>:first-child{flex:none}
.nas-footer{display:flex;align-items:center;gap:8px;padding:4px 8px;box-sizing:border-box;flex:none;background:var(--nt-panel,#1b1d23);border-radius:6px}
.nas-footer>button{flex:1;min-width:0;height:28px!important;line-height:26px!important;padding:0 5px!important;border:0;border-radius:5px;font:700 13px "Segoe UI",Arial,sans-serif;color:white!important;background:#3063a5!important;cursor:pointer}
.nas-footer>.nhr-reset{flex:0 1 34%;background:#484e5c!important}
.nas-footer>.armed{background:#af3743!important}
.nas-footer>button:hover{filter:brightness(1.2)}
.nmu-help>.nhr{margin-top:6px}
.nhr-btn{height:24px;min-width:26px;padding:0 6px;border:none;border-radius:5px;background:var(--nt-btn,#4a4e5a);color:var(--nt-text,#e6e8ee);
  font-size:13px;font-weight:700;line-height:24px;cursor:pointer;flex:none;white-space:nowrap;font-family:"Segoe UI",Arial,sans-serif}
.nhr-btn:hover{filter:brightness(1.18)}
.nhr-btn.armed{background:#b3414a;color:#fff;font-size:10px}
.nhr-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;
  padding:20px;font-family:"Segoe UI",Arial,sans-serif}
.nhr-card{width:100%;max-width:600px;max-height:80vh;display:flex;flex-direction:column;background:#1b1d24;color:#e6e8ee;
  border:1px solid #3a3d46;border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,.55);overflow:hidden}
.nhr-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;background:#23262e;font-size:13px}
.nhr-x{width:26px;height:26px;border:none;border-radius:6px;background:#3a3d46;color:#e6e8ee;font-size:13px;cursor:pointer;line-height:26px;padding:0}
.nhr-x:hover{filter:brightness(1.2)}
.nhr-body{padding:12px 16px 14px;font-size:12.5px;line-height:1.6;overflow:auto}
.nhr-body b{color:#ffd166}
.nhr-body ul{margin:6px 0 8px 18px;padding:0}
.nhr-body li{margin:2px 0}
.nhr-body p{margin:6px 0}
`;
    document.head.appendChild(s);
}

// ============================================================================
//  Язык интерфейса RU / EN
//  langSwitcher() — маленький переключатель RU | EN для шапки панели.
//  relocalize(node, setup) — пересобирает панель ноды при смене языка:
//  убирает старую панель (dispose + виджет) и зовёт setup(node) заново.
// ============================================================================
function langSwitcher() {
    injectCommonStyles();
    const seg = el("span", "nl-seg");
    seg.title = T("Язык интерфейса студии", "Studio interface language");
    for (const [code, label] of [["ru", "RU"], ["en", "EN"]]) {
        const b = el("button", LANG.cur === code ? "on" : "", label);
        b.title = code === "ru" ? "Русский" : "English";
        b.addEventListener("pointerdown", (e) => e.stopPropagation());
        b.addEventListener("click", (e) => { e.stopPropagation(); setLang(code); });
        seg.appendChild(b);
    }
    return seg;
}

// ============================================================================
//  Справка и сброс в каждой ноде (📖 / ↺)
//  makeHelpReset({ helpRu, helpEn, onReset, resetTitleRu, resetTitleEn, titleRu, titleEn })
//  helpRu / helpEn — HTML для окна справки (нет текста — кнопки справки нет).
//  onReset — что сделать при сбросе (нет функции — кнопки сброса нет).
//  Сброс срабатывает со второго клика (как в панели проектов).
// ============================================================================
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
export const FOOTER_H = 36;
export function addStudioWidget(node, name, type, panel, options) {
    if (node.__ntsPanel) return node.addDOMWidget(name, type, panel, options);
    const shell = el("div", "nas-panel");
    const footer = el("div", "nas-footer");
    footer.style.height = FOOTER_H + "px";
    const help = [...panel.querySelectorAll("button")].find(b => b.textContent === T("Справка", "Help"));
    const reset = panel.querySelector(".nhr-reset");
    const setup = panel.querySelector(".nas-models");
    for (const button of [help, setup, reset]) {
        if (!button) continue;
        const old = button.closest(".nhr");
        footer.appendChild(button);
        if (old && !old.children.length) old.remove();
    }
    for (const ev of ["pointerdown", "mousedown", "dblclick", "click"]) footer.addEventListener(ev, e => e.stopPropagation());
    shell.append(panel, footer);
    return node.addDOMWidget(name, type, shell, options);
}

function makeHelpReset(opts) {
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
            const intro = o.guide ? quickStart(o.guide) : "";
            openHelpModal(title, intro + (en ? (o.helpEn || o.helpRu) : (o.helpRu || o.helpEn)));
        });
        box.appendChild(help);
    }
    if (typeof o.onReset === "function") {
        const rst = el("button", "nhr-btn nhr-reset", T("Сброс", "Reset"));
        rst.type = "button";
        const label = T("Сброс настроек", "Reset settings");
        rst.setAttribute("aria-label", label);
        rst.title = T(o.resetTitleRu, o.resetTitleEn) || label;
        rst.title += T(". Нажмите дважды. Файлы на диске останутся.", ". Click twice. Files on disk are kept.");
        let armed = null;
        const disarm = () => { armed = null; rst.classList.remove("armed"); rst.textContent = rst.dataset.resetLabel || T("Сброс", "Reset"); };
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
            try {
                if (o.onReset() === false) return;
                const name = o.node?.widgets?.find(w => w.name === "save_name");
                const initial = o.node?.constructor?.nodeData?.input?.required?.save_name?.[1]?.default;
                if (name && initial !== undefined) {
                    name.value = initial;
                    name.callback?.(initial);
                }
                o.node?.setDirtyCanvas?.(true, true);
            } catch (err) {
                console.warn("[Neron] reset:", err);
                openHelpModal(label, T("Не удалось сбросить настройки. Обновите страницу и попробуйте снова.",
                    "Could not reset settings. Refresh the page and try again."));
            }
        });
        box.appendChild(rst);
    }
    return box;
}

const DISPOSE_KEYS = ["neronDispose", "neronDJDispose", "neronClipDispose", "neronDisposeVideo"];

function relocalize(node, setup) {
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
            try { fn.call(node); } catch (e) { console.warn("[Neron] dispose:", e); }
        }
        try { delete node[k]; } catch (e) { node[k] = undefined; }
        disposeKey = null;
        origDispose = null;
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
    const onLang = () => {
        // нода ещё не на холсте или уже собирается — слушатель не теряем / not on the canvas or busy yet: keep listening
        if (!node.graph || node.__nlBusy) return;
        if (node.neronGenerating) {
            node.neronPendingLanguage = onLang;
            return;
        }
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
    try { added = build(); } catch (e) { console.error("[Neron] setup:", e); }
    LANG.listeners.add(onLang);
}

// opts: { kind, getData(), setData(data), onNew(), setStatus(text, isError), extra (необязательно: элемент справа) }
function createProjectBar(opts) {
    injectCommonStyles();
    const { kind, getData, setData, onNew, setStatus, extra } = opts;

    const root = el("div", "nc-proj");
    root.appendChild(el("span", "nc-lbl", T("ПРОЕКТ", "PROJECT")));

    const nameIn = el("input", "nc-in");
    nameIn.type = "text";
    nameIn.placeholder = T("название проекта", "project name");
    nameIn.title = T("Название, под которым сохранится проект", "The name the project is saved under");
    nameIn.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") saveBtn.click();
    });
    root.appendChild(nameIn);

    const sel = el("select", "nc-sel");
    sel.title = T("Ранее сохранённые проекты", "Previously saved projects");
    root.appendChild(sel);

    function mk(text, color, title) {
        const b = el("button", "nc-btn", text);
        if (color) b.style.background = color;
        if (title) b.title = title;
        return b;
    }
    const saveBtn = mk(T("СОХРАНИТЬ", "SAVE"), "#3b6fb6", T("Сохранить проект в файл (output/Neron_Projects)", "Save the project to a file (output/Neron_Projects)"));
    const openBtn = mk(T("ОТКРЫТЬ", "OPEN"), "#4a4e5a", T("Открыть проект, выбранный в списке", "Open the project selected in the list"));
    const newBtn = mk(T("НОВЫЙ", "NEW"), "#7a3b3b", T("Начать с чистого листа (нажать дважды)", "Start from scratch (click twice)"));
    root.appendChild(saveBtn);
    root.appendChild(openBtn);
    root.appendChild(newBtn);
    if (extra) root.appendChild(extra);

    let names = [];

    async function refresh(selectName) {
        try {
            const res = await api.fetchApi(`/neron_audio/project_list?kind=${encodeURIComponent(kind)}&t=${Date.now()}`);
            const d = await res.json();
            names = d.ok && Array.isArray(d.names) ? d.names : [];
        } catch (e) {
            names = [];
        }
        sel.innerHTML = "";
        const first = el("option", "", names.length ? T(`- сохранённые (${names.length}) -`, `- saved (${names.length}) -`) : T("- пока пусто -", "- empty so far -"));
        first.value = "";
        sel.appendChild(first);
        for (const n of names) {
            const o = el("option", "", n);
            o.value = n;
            sel.appendChild(o);
        }
        if (selectName && names.includes(selectName)) sel.value = selectName;
    }

    sel.addEventListener("change", () => {
        if (sel.value) nameIn.value = sel.value;
    });

    saveBtn.addEventListener("click", async () => {
        const name = nameIn.value.trim() || sel.value;
        if (!name) {
            setStatus(T("Введите название проекта и нажмите СОХРАНИТЬ", "Type a project name and press SAVE"), true);
            nameIn.focus();
            return;
        }
        try {
            const res = await api.fetchApi("/neron_audio/project_save", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kind, name, data: getData() }),
            });
            const d = await res.json();
            if (!d.ok) {
                setStatus(T("Не удалось сохранить проект: ", "Could not save the project: ") + d.error, true);
                return;
            }
            nameIn.value = d.name;
            await refresh(d.name);
            setStatus(T(`Проект «${d.name}» сохранён: ${d.path}`, `Project "${d.name}" saved: ${d.path}`), false);
        } catch (e) {
            setStatus(T("Ошибка сохранения проекта: ", "Project save error: ") + e, true);
        }
    });

    openBtn.addEventListener("click", async () => {
        const name = sel.value || nameIn.value.trim();
        if (!name) {
            setStatus(T("Выберите проект в списке и нажмите ОТКРЫТЬ", "Pick a project in the list and press OPEN"), true);
            return;
        }
        try {
            const res = await api.fetchApi(`/neron_audio/project_load?kind=${encodeURIComponent(kind)}&name=${encodeURIComponent(name)}&t=${Date.now()}`);
            const d = await res.json();
            if (!d.ok) {
                setStatus(T("Не удалось открыть проект: ", "Could not open the project: ") + d.error, true);
                return;
            }
            setData(d.data || {});
            nameIn.value = d.name;
            setStatus(T(`Проект «${d.name}» открыт`, `Project "${d.name}" opened`), false);
        } catch (e) {
            setStatus(T("Ошибка открытия проекта: ", "Project open error: ") + e, true);
        }
    });

    let armed = null;
    newBtn.addEventListener("click", () => {
        if (!armed) {
            newBtn.textContent = T("ТОЧНО?", "SURE?");
            armed = setTimeout(() => { armed = null; newBtn.textContent = T("НОВЫЙ", "NEW"); }, 2000);
            return;
        }
        clearTimeout(armed);
        armed = null;
        newBtn.textContent = T("НОВЫЙ", "NEW");
        nameIn.value = "";
        sel.value = "";
        onNew();
        setStatus(T("Новый пустой проект", "New empty project"), false);
    });

    refresh();
    return { root, refresh, nameInput: nameIn };
}


// ============================================================================
//  Размер ноды задаёт пользователь (как в Пульте Perception Relay)
//  RU: Пока ноду не трогали, она подстраивает высоту под содержимое (autoH).
//      Как только её растянули мышью, размер запоминается в схеме и нода больше
//      сама его не меняет: содержимое подстраивается, лишнее прокручивается.
//      Правый клик по ноде → «Авто-размер» возвращает подгонку.
//  EN: Until touched, the node fits its content (autoH). Once resized by mouse,
//      the size is saved in the workflow and the node never changes it again:
//      the content adapts and scrolls. Right click → "Auto size" undoes it.
// ============================================================================
function makeUserSized(node, domWidget, root, opts) {
    const minH = opts.minH || 120;
    const autoH = opts.autoH;
    const margin = opts.margin ?? 14;
    node.properties = node.properties || {};
    const manual = () => node.properties.neron_manual_size === true;
    // grow: содержимое важнее — нода не бывает ниже того, что в ней лежит (мышкой можно только больше)
    // grow: content wins — the node is never shorter than its content (the mouse can only make it taller)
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

// ============================================================================
//  Индикаторы уровня (прыгающие столбики) — общие для Пульта и Сэмплера
// ----------------------------------------------------------------------------

// цвета ручек и индикаторов — из темы (переменные --nt-*), обновляются, когда тема меняется
const NT = { line: "#363a44", knob: "#22252d", knobOn: "#2b2f3a", muted: "#8b90a0", bright: "#ffffff", led: "#23262e" };
function readNT() {
    try {
        const cs = getComputedStyle(document.documentElement);
        const v = (k) => cs.getPropertyValue("--nt-" + k).trim();
        NT.line = v("line2") || v("line") || "#363a44";
        NT.knob = v("input") || "#22252d";
        NT.knobOn = v("btn2") || v("card") || "#2b2f3a";
        NT.muted = v("muted") || "#8b90a0";
        NT.bright = v("bright") || "#ffffff";
        NT.led = v("well") || "#23262e";
    } catch (e) { /* ок */ }
}
readNT();
window.addEventListener("neron-audio-theme", () => { readNT(); for (const f of KNOBS) f(); });
const KNOBS = new Set();

const meterBuf = new Float32Array(512);
function peakOf(an) {
    if (!an) return 0;
    an.getFloatTimeDomainData(meterBuf);
    let p = 0;
    for (let i = 0; i < meterBuf.length; i++) { const v = Math.abs(meterBuf[i]); if (v > p) p = v; }
    return p;
}
// 0..1 по шкале -48..0 дБ
const toLevel = (p) => (p > 0.00001 ? Math.max(0, Math.min(1, (20 * Math.log10(p) + 48) / 48)) : 0);
// сглаживание: подскакивает сразу, опускается плавно; пиковая метка держится 1 с
function meterStep(m, peak, now) {
    const v = toLevel(peak);
    m.v = Math.max(v, (m.v || 0) - 0.025);
    if (v >= (m.hold || 0) || now - (m.holdT || 0) > 1000) { m.hold = v; m.holdT = now; }
    return m;
}
const ledColor = (f) => (f > 0.9 ? "#e5484d" : f > 0.72 ? "#e0b030" : "#3fbf5a");
// vertical=true: два столбика снизу вверх (L, R); иначе две полосы слева направо
function drawMeter(cv, mL, mR, vertical) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 14, h = cv.clientHeight || 36;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const bars = [mL, mR];
    const seg = 3, gap = 1;
    for (let b = 0; b < 2; b++) {
        const m = bars[b] || {};
        if (vertical) {
            const bw = (w - 3) / 2, x = 1 + b * (bw + 1);
            const n = Math.floor((h - 2) / (seg + gap));
            const on = Math.round((m.v || 0) * n);
            for (let i = 0; i < n; i++) {
                const f = (i + 1) / n;
                g.fillStyle = i < on ? ledColor(f) : NT.led;
                g.fillRect(x, h - 1 - (i + 1) * (seg + gap) + gap, bw, seg);
            }
            if (m.hold > 0.02) { const i = Math.min(n - 1, Math.round(m.hold * n) - 1); g.fillStyle = ledColor((i + 1) / n); g.fillRect(x, h - 1 - (i + 1) * (seg + gap) + gap, bw, seg); }
        } else {
            const bh = (h - 3) / 2, y = 1 + b * (bh + 1);
            const n = Math.floor((w - 2) / (seg + gap));
            const on = Math.round((m.v || 0) * n);
            for (let i = 0; i < n; i++) {
                const f = (i + 1) / n;
                g.fillStyle = i < on ? ledColor(f) : NT.led;
                g.fillRect(1 + i * (seg + gap), y, seg, bh);
            }
            if (m.hold > 0.02) { const i = Math.min(n - 1, Math.round(m.hold * n) - 1); g.fillStyle = ledColor((i + 1) / n); g.fillRect(1 + i * (seg + gap), y, seg, bh); }
        }
    }
}

// отвод на индикатор: слушает узел, звук не меняет
function meterTap(ctx, nodeOut) {
    const tap = ctx.createChannelSplitter(2);
    const aL = ctx.createAnalyser(), aR = ctx.createAnalyser();
    aL.fftSize = 512; aR.fftSize = 512;
    nodeOut.connect(tap);
    tap.connect(aL, 0);
    tap.connect(aR, 1);
    return { aL, aR };
}

// ============================================================================
//  Эхо и ручки — общие для Пульта и Студии
// ----------------------------------------------------------------------------

// ---------- эхо: отклик помещения (тот же шум, что в fx.py) ----------
const ROOMS = { room: [0.9, 0.008], hall: [2.2, 0.02], cathedral: [4.5, 0.035] };
const ROOM_ORDER = ["room", "hall", "cathedral"];
const ROOM_NAME = { room: ["КОМН", "ROOM"], hall: ["ЗАЛ", "HALL"], cathedral: ["СОБОР", "CHURCH"] };
// подпись комнаты на текущем языке интерфейса / room label in the current UI language
const roomName = (r) => { const p = ROOM_NAME[r] || ROOM_NAME.hall; return T(p[0], p[1]); };
function mulberry32(a) {
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function roomImpulse(ctx, room) {
    window.__nasIR = window.__nasIR || {};
    const key = room + "@" + ctx.sampleRate;
    if (window.__nasIR[key]) return window.__nasIR[key];
    const [dur, preS] = ROOMS[room] || ROOMS.hall;
    const sr = ctx.sampleRate, n = Math.floor(dur * sr), pre = Math.floor(preS * sr);
    const buf = ctx.createBuffer(2, pre + n, sr);
    [1234, 5678].forEach((seed, ch) => {
        const rnd = mulberry32(seed + room.length);
        const d = buf.getChannelData(ch);
        let e2 = 0;
        for (let i = 0; i < n; i++) {
            const t = i / sr;
            const env = Math.exp(-6.9 * t / dur) * Math.min(1, t / 0.004 + 0.05);
            const v = (rnd() * 2 - 1) * env;
            d[pre + i] = v; e2 += v * v;
        }
        const k = 1 / (Math.sqrt(e2) + 1e-9);
        for (let i = 0; i < d.length; i++) d[i] *= k;
    });
    window.__nasIR[key] = buf;
    return buf;
}

// ---------- ручка (крутилка) ----------
function makeKnob(o) {
    const box = el("div", "nm-knob");
    const cv = el("canvas");
    cv.width = 52; cv.height = 52;
    const lab = el("span", "", o.label);
    box.appendChild(cv); box.appendChild(lab);
    let v = o.value;
    const span = o.max - o.min;
    const draw = () => {
        const g = cv.getContext("2d");
        g.clearRect(0, 0, 52, 52);
        const cx = 26, cy = 26, r = 19;
        const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
        const frac = (v - o.min) / span;
        const av = a0 + (a1 - a0) * frac;
        const az = o.bipolar ? a0 + (a1 - a0) * ((0 - o.min) / span) : a0;
        g.lineCap = "round";
        g.lineWidth = 5; g.strokeStyle = NT.line;
        g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
        const active = Math.abs(v - o.def) > 1e-3;
        if (active) {
            g.strokeStyle = o.color;
            g.beginPath(); g.arc(cx, cy, r, Math.min(az, av), Math.max(az, av)); g.stroke();
        }
        g.fillStyle = active ? NT.knobOn : NT.knob;
        g.beginPath(); g.arc(cx, cy, 13, 0, Math.PI * 2); g.fill();
        g.strokeStyle = active ? NT.bright : NT.muted; g.lineWidth = 3.5;
        g.beginPath(); g.moveTo(cx + Math.cos(av) * 4, cy + Math.sin(av) * 4); g.lineTo(cx + Math.cos(av) * 12, cy + Math.sin(av) * 12); g.stroke();
        box.title = o.title + "\n" + o.fmt(v) + "\n" + T("тянуть вверх/вниз или колесо · двойной клик — сброс", "drag up/down or wheel · double-click — reset");
        lab.style.color = active ? o.color : "";
    };
    const setV = (nv, fire) => {
        nv = Math.max(o.min, Math.min(o.max, nv));
        if (o.step) nv = Math.round(nv / o.step) * o.step;
        if (Math.abs(nv - o.def) < (o.step || 0.01) * 0.5) nv = o.def;   // притягивается к середине
        if (nv === v) return;
        v = nv; draw();
        if (fire) o.onChange(v);
    };
    let drag = null;
    cv.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        cv.setPointerCapture(e.pointerId);
        drag = { y: e.clientY, v };
    });
    cv.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const k = e.shiftKey ? 600 : 150;
        setV(drag.v + (drag.y - e.clientY) * span / k, true);
    });
    const end = () => { if (drag) { drag = null; if (o.onEnd) o.onEnd(v); } };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("dblclick", (e) => { e.stopPropagation(); setV(o.def, true); if (o.onEnd) o.onEnd(v); });
    cv.addEventListener("wheel", (e) => {
        e.preventDefault(); e.stopPropagation();
        setV(v + (e.deltaY < 0 ? 1 : -1) * (o.wheel || span / 24), true);
        if (o.onEnd) o.onEnd(v);
    }, { passive: false });
    draw();
    const redraw = () => { if (!box.isConnected && box.__seen) { KNOBS.delete(redraw); return; } if (box.isConnected) box.__seen = true; draw(); };
    KNOBS.add(redraw);
    box.setValue = (nv) => { v = nv; draw(); };
    return box;
}

// ============================================================================
//  Шина уровня: все звуки Neron отводятся сюда — по ней живая тема «слышит» музыку
// ----------------------------------------------------------------------------
function neronTap(ctx, nodeOut) {
    try {
        if (!window.__nasBus || window.__nasBus.context !== ctx) {
            const g = ctx.createGain();
            const an = ctx.createAnalyser();
            an.fftSize = 1024; an.smoothingTimeConstant = 0.2;
            const z = ctx.createGain(); z.gain.value = 0;      // тишина: только чтобы шина «жила»
            // второй «слух» — по частотам: по басам ловим удары бочки
            const af = ctx.createAnalyser();
            af.fftSize = 2048; af.smoothingTimeConstant = 0;
            g.connect(an); an.connect(z); g.connect(af); af.connect(z); z.connect(ctx.destination);
            window.__nasBus = g; window.__nasBusAn = an; window.__nasBusAf = af;
        }
        nodeOut.connect(window.__nasBus);
    } catch (e) { /* не страшно */ }
}

export { neronTap, el, createProjectBar, makeHelpReset, makeUserSized, peakOf, meterStep, drawMeter, meterTap, ROOMS, ROOM_ORDER, ROOM_NAME, roomName, roomImpulse, makeKnob, LANG, T, setLang, langSwitcher, relocalize };

