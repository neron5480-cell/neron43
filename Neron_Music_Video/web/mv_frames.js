// ============================================================================
//  🖼 Neron Music Video · Кадры / Frames — четыре окна «лестницы» прямо в ноде
//  (первый, промежуточный 1, промежуточный 2, последний): клик или перетащить
//  файл, превью, ✕ — убрать. Один выход frames (NERON_MV_FRAMES) уходит в
//  «🎵 Песню» на вход frames. Картинки любого размера вписываются в окно.
//  Загруженный кадр сразу сохраняется в открытый проект «Песни» (если она
//  подключена и проект уже есть), чтобы панель «Песни» показывала превью
//  без запуска очереди.
// ============================================================================
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { T } from "./neron_common.js";
import { MV_API, mvPost, notifyProjectChanged } from "./mvideo_core.js";

const NONE = "— нет / none —";
const SLOTS = [
    { widget: "first_image", key: "first", ru: "1 · ПЕРВЫЙ КАДР", en: "first frame", color: "#5fd0ff" },
    { widget: "mid_image_1", key: "mid1", ru: "2 · ПРОМЕЖУТОЧНЫЙ", en: "middle 1", color: "#ffd166" },
    { widget: "mid_image_2", key: "mid2", ru: "3 · ПРОМЕЖУТОЧНЫЙ", en: "middle 2", color: "#ffd166" },
    { widget: "last_image", key: "last", ru: "4 · ПОСЛЕДНИЙ КАДР", en: "last frame", color: "#ff8fa3" },
];
const PAD = 10, GAP = 8, CAP_H = 30, INFO_H = 18, CLOSE = 18;

const HELP_RU = [
    "🖼 NERON MUSIC · КАДРЫ",
    "===================================================",
    "",
    "Все кадры-ориентиры клипа в ОДНОЙ ноде. Один провод",
    "'frames' уходит в «🎵 Песню» на вход frames.",
    "",
    "КАК ЗАГРУЗИТЬ",
    "Нажми на окно — выбери файл. Или перетащи файл из",
    "папки прямо на окно. ✕ в углу — убрать. Картинки",
    "ЛЮБОГО размера и формы: каждая вписывается в окно,",
    "движок сам приводит её к формату ролика.",
    "",
    "Ширину ноды можно тянуть: от 560 и шире — все четыре",
    "окна в ряд, уже — по два в ряд.",
    "",
    "ЧЕТЫРЕ ОКНА (все необязательные)",
    "1 · первый кадр — начало клипа. Он же фото героя:",
    "    по нему рисуется раскадровка, он задаёт внешность",
    "    героя во всех сценах.",
    "2, 3 · промежуточные — что появится по ходу клипа:",
    "    место, герой, предмет, поворот сюжета.",
    "4 · последний кадр — чем клип закончится. Лучше та",
    "    же сцена и ракурс, что у остальных кадров.",
    "",
    "Нет ноды «Кадры»? Открой «⚙ Эксперт» в «Песне» —",
    "там те же слоты пинами IMAGE (hero, mid_frame_1,",
    "mid_frame_2, last_frame) под LoadImage.",
    "",
    "Прямой пин главнее шины frames для своего слота.",
    "Без кадров всё работает как раньше — по описанию.",
].join("\n");

const HELP_EN = [
    "🖼 NERON MUSIC · FRAMES",
    "===================================================",
    "",
    "All guidance frames of the clip in ONE node. One",
    "wire 'frames' goes into the 🎵 Song node (frames input).",
    "",
    "HOW TO LOAD",
    "Click a window — pick a file. Or drag a file from your",
    "folder straight onto a window. ✕ in the corner removes",
    "it. Pictures of ANY size and shape are fine: each fits",
    "its window; the engine brings it to the video size.",
    "",
    "Drag the node wider: from 560px all four windows sit in",
    "one row, narrower — two per row.",
    "",
    "THE FOUR WINDOWS (all optional)",
    "1 · first frame — the opening frame. Also the hero",
    "    photo: the storyboard is drawn from it and it sets",
    "    the hero's look in every scene.",
    "2, 3 · middle frames — what appears during the clip:",
    "    a place, the hero, an object, a story beat.",
    "4 · last frame — how the clip ends. Same scene and",
    "    angle as the others works best.",
    "",
    "No Frames node? Open ⚙ Expert in Song: the same slots",
    "are IMAGE pins there (hero, mid_frame_1, mid_frame_2,",
    "last_frame) for plain LoadImage nodes.",
    "",
    "A direct pin wins over the frames wire for its slot.",
    "With no frames everything works as before — from text.",
].join("\n");

function showHelpDialog() {
    const text = T(HELP_RU, HELP_EN);
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:99999;display:flex;" +
        "align-items:center;justify-content:center;";
    const box = document.createElement("div");
    box.style.cssText = "background:#1a1a1a;color:#e0e0e0;border:1px solid #444;border-radius:8px;padding:20px;" +
        "max-width:820px;max-height:85vh;overflow-y:auto;font:13px/1.5 monospace;white-space:pre-wrap;" +
        "box-shadow:0 8px 32px rgba(0,0,0,0.8);";
    box.textContent = text;
    const btn = document.createElement("button");
    btn.textContent = T("Закрыть", "Close");
    btn.style.cssText = "display:block;margin:16px auto 0;padding:8px 24px;background:#2a5d9c;color:#fff;" +
        "border:none;border-radius:4px;cursor:pointer;font:13px sans-serif;";
    btn.onclick = () => overlay.remove();
    box.append(btn);
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    overlay.append(box);
    document.body.append(overlay);
}

// ---------- раскладка: все в ряд на широкой ноде, по два на узкой ----------
function layout(width, n = 4) {
    const cols = width >= 560 ? n : Math.min(2, n);
    const rows = Math.ceil(n / cols);
    const slotW = Math.max(60, (width - PAD * 2 - GAP * (cols - 1)) / cols);
    const imgH = Math.round(slotW * 1.25);
    const slotH = CAP_H + imgH + INFO_H;
    return { cols, rows, slotW, imgH, slotH, height: rows * slotH + (rows - 1) * GAP + 6 };
}

function slotRect(node, i, top) {
    const L = layout(node.size[0], SLOTS.length);
    const c = i % L.cols, r = Math.floor(i / L.cols);
    const x = PAD + c * (L.slotW + GAP), y = top + r * (L.slotH + GAP);
    return {
        x, y, w: L.slotW, h: L.slotH,
        img: { x: x + 4, y: y + CAP_H, w: L.slotW - 8, h: L.imgH },
        close: { x: x + L.slotW - 4 - CLOSE - 3, y: y + CAP_H + 3, w: CLOSE, h: CLOSE },
    };
}

function inside(p, r) { return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h; }

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.rect(x, y, w, h);
}

function fitText(ctx, t, maxW) {
    if (ctx.measureText(t).width <= maxW) return t;
    while (t.length > 2 && ctx.measureText(t + "…").width > maxW) t = t.slice(0, -1);
    return t + "…";
}

// ---------- превью ----------
const CACHE = new Map();       // имя файла → Image
function preview(name) {
    if (!name || name === NONE) return null;
    let im = CACHE.get(name);
    if (!im) {
        const i = name.lastIndexOf("/");
        const sub = i >= 0 ? name.slice(0, i) : "", file = i >= 0 ? name.slice(i + 1) : name;
        im = new Image();
        im.onload = () => { delete im.__failed; app.graph?.setDirtyCanvas(true, false); };
        im.onerror = () => { im.__failed = true; app.graph?.setDirtyCanvas(true, false); };
        im.src = api.apiURL(`/view?filename=${encodeURIComponent(file)}&type=input&subfolder=${encodeURIComponent(sub)}&t=${Date.now()}`);
        CACHE.set(name, im);
    }
    return im;
}

// Невидимая распорка: свой тип виджета, клик по ней ничего не открывает
function addBlank(node, name, height) {
    return node.addCustomWidget({
        name, type: "neron_blank", value: "", serialize: false,
        options: { serialize: false }, draw() {}, computeSize: () => [0, height],
        mouse() { return false; },
    });
}

function widgetOf(node, name) { return node.widgets?.find((w) => w.name === name); }

function slotValue(node, key) {
    const s = SLOTS.find((x) => x.key === key);
    const v = s ? widgetOf(node, s.widget)?.value : "";
    return v && v !== NONE ? String(v) : "";
}

function setSlot(node, slot, value, push = true) {
    const w = widgetOf(node, slot.widget);
    if (!w) return;
    const vals = w.options?.values;
    if (Array.isArray(vals) && value !== NONE && !vals.includes(value)) vals.push(value);
    w.value = value;
    try { w.callback?.(value); } catch (_) { /* ок */ }
    node.setDirtyCanvas?.(true, true);
    app.graph?.setDirtyCanvas(true, true);
    if (push) syncProject(node, slot.key);
}

async function upload(node, slot, file) {
    if (!file || !file.type?.startsWith("image/")) return;
    const body = new FormData();
    body.append("image", file);
    body.append("type", "input");
    try {
        const r = await api.fetchApi("/upload/image", { method: "POST", body });
        if (r.status !== 200) { console.warn("[Neron MV] frames upload", r.status); return; }
        const d = await r.json();
        const value = d.subfolder ? `${d.subfolder}/${d.name}` : d.name;
        CACHE.delete(value);
        setSlot(node, slot, value);
    } catch (e) {
        console.warn("[Neron MV] frames upload failed", e);
    }
}

function pickFile(node, slot) {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/png,image/jpeg,image/webp,image/bmp,image/gif";
    inp.style.display = "none";
    inp.onchange = () => { if (inp.files?.[0]) upload(node, slot, inp.files[0]); inp.remove(); };
    document.body.append(inp);
    inp.click();
}

// ---------- передача кадров в проект «Песни» (для превью в панели без очереди) ----------
function linksOf(graph) {
    const links = graph?.links;
    if (!links) return [];
    try {
        if (typeof links.values === "function") return [...links.values()];
        return Object.values(links);
    } catch (e) { return []; }
}

function asLink(l) {
    if (!l) return null;
    if (Array.isArray(l)) {
        return { id: l[0], origin_id: l[1], origin_slot: l[2], target_id: l[3], target_slot: l[4], type: l[5] };
    }
    return l;
}

function downstreamSongs(node) {
    const graph = node.graph || app.graph;
    const out = [];
    if (!graph) return out;
    for (const raw of linksOf(graph)) {
        const l = asLink(raw);
        if (!l || l.origin_id !== node.id || (l.origin_slot ?? 0) !== 0) continue;
        const target = graph.getNodeById?.(l.target_id) || (graph._nodes || []).find((n) => n.id === l.target_id);
        if (!target) continue;
        const cls = String(target.type || target.comfyClass || "");
        if (cls !== "NeronMusicSong") continue;
        const tin = (target.inputs || [])[l.target_slot];
        if (tin && tin.name && tin.name !== "frames") continue;
        out.push(target);
    }
    return out;
}

function songSlug(song) {
    const w = (song.widgets || []).find((x) => x && x.name === "state");
    try {
        const s = typeof w?.value === "string" ? JSON.parse(w.value || "{}") : (w?.value || {});
        return String((s && s.slug) || "").trim();
    } catch (e) { return ""; }
}

// slotKey: ключ изменившегося слота (first/mid1/mid2/last) или null — отправить все заполненные окна.
async function syncProject(node, slotKey) {
    if (!node.graph) return;
    const songs = downstreamSongs(node);
    if (!songs.length) return;
    for (const song of songs) {
        const slug = songSlug(song);
        if (!slug) continue;
        const images = {};
        if (slotKey) {
            images[slotKey] = slotValue(node, slotKey);
        } else {
            for (const s of SLOTS) {
                const v = slotValue(node, s.key);
                if (v) images[s.key] = v;
            }
            if (!Object.keys(images).length) continue;
        }
        try {
            const d = await mvPost(MV_API + "/project/input_frames", { slug, images });
            if (d && d.project) notifyProjectChanged(d.project, node, false);
        } catch (e) {
            console.warn("[Neron MV] frames → project:", e);
        }
    }
}

// ---------- окно-сетка ----------
function gridTop(node) {
    const g = widgetOf(node, "_frames_grid");
    return g ? (g.last_y ?? g.y ?? 0) : 0;
}

function drawGrid(node, ctx, top) {
    for (let i = 0; i < SLOTS.length; i++) {
        const s = SLOTS[i], R = slotRect(node, i, top);
        const w = widgetOf(node, s.widget);
        const val = w?.value;
        ctx.save();
        // рамка окна
        ctx.fillStyle = "rgba(10, 20, 28, 0.85)";
        roundRect(ctx, R.x, R.y, R.w, R.h, 8); ctx.fill();
        ctx.strokeStyle = s.color; ctx.globalAlpha = 0.8; ctx.lineWidth = 1.5;
        roundRect(ctx, R.x, R.y, R.w, R.h, 8); ctx.stroke();
        ctx.globalAlpha = 1;
        // подпись: по-русски крупно, по-английски мельче
        ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
        ctx.fillStyle = s.color; ctx.font = "bold 11px sans-serif";
        ctx.fillText(fitText(ctx, s.ru, R.w - 8), R.x + R.w / 2, R.y + 14);
        ctx.fillStyle = "rgba(200, 220, 230, 0.75)"; ctx.font = "10px sans-serif";
        ctx.fillText(fitText(ctx, s.en, R.w - 8), R.x + R.w / 2, R.y + 26);
        // поле картинки — всё рисуем строго внутри него
        const A = R.img;
        ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
        roundRect(ctx, A.x, A.y, A.w, A.h, 6); ctx.fill();
        ctx.save();
        roundRect(ctx, A.x, A.y, A.w, A.h, 6); ctx.clip();
        let info = "";
        const im = preview(val);
        if (im && im.complete && im.naturalWidth > 0) {
            const k = Math.min(A.w / im.naturalWidth, A.h / im.naturalHeight);
            const dw = im.naturalWidth * k, dh = im.naturalHeight * k;
            ctx.drawImage(im, A.x + (A.w - dw) / 2, A.y + (A.h - dh) / 2, dw, dh);
            info = `${im.naturalWidth}×${im.naturalHeight}`;
        } else if (im && im.__failed) {
            ctx.fillStyle = "#ff8a80"; ctx.font = "11px sans-serif"; ctx.textBaseline = "middle";
            ctx.fillText(fitText(ctx, "⚠ файла нет", A.w - 8), A.x + A.w / 2, A.y + A.h / 2 - 8);
            ctx.fillText(fitText(ctx, "missing file", A.w - 8), A.x + A.w / 2, A.y + A.h / 2 + 10);
            info = fitText(ctx, String(val), R.w - 8);
        } else if (im) {
            ctx.fillStyle = "#90a4ae"; ctx.font = "11px sans-serif"; ctx.textBaseline = "middle";
            ctx.fillText("…", A.x + A.w / 2, A.y + A.h / 2);
        } else {
            ctx.fillStyle = "rgba(180, 200, 210, 0.55)"; ctx.textBaseline = "middle";
            ctx.font = "26px sans-serif"; ctx.fillText("＋", A.x + A.w / 2, A.y + A.h / 2 - 16);
            ctx.font = "10px sans-serif";
            ctx.fillText(fitText(ctx, "нажми или перетащи", A.w - 8), A.x + A.w / 2, A.y + A.h / 2 + 10);
            ctx.fillText(fitText(ctx, "click or drop", A.w - 8), A.x + A.w / 2, A.y + A.h / 2 + 24);
        }
        ctx.restore();
        // ✕ — убрать
        if (val && val !== NONE) {
            const C = R.close;
            ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
            roundRect(ctx, C.x, C.y, C.w, C.h, 4); ctx.fill();
            ctx.fillStyle = "#ffffff"; ctx.font = "bold 12px sans-serif"; ctx.textBaseline = "middle";
            ctx.fillText("✕", C.x + C.w / 2, C.y + C.h / 2 + 1);
        }
        // размер под картинкой
        if (info) {
            ctx.fillStyle = "rgba(200, 220, 230, 0.8)"; ctx.font = "10px monospace"; ctx.textBaseline = "middle";
            ctx.fillText(fitText(ctx, info, R.w - 8), R.x + R.w / 2, A.y + A.h + INFO_H / 2);
        }
        ctx.restore();
    }
}

function slotAt(node, pos) {
    const top = gridTop(node);
    for (let i = 0; i < SLOTS.length; i++) {
        const R = slotRect(node, i, top);
        if (inside(pos, R)) return { i, R };
    }
    return null;
}

let lastClick = 0;
function clickAt(node, pos) {
    const hit = slotAt(node, pos);
    if (!hit) return false;
    const now = Date.now();
    if (now - lastClick < 400) return true;      // виджет и нода могут сообщить об одном клике дважды
    lastClick = now;
    const s = SLOTS[hit.i];
    const val = widgetOf(node, s.widget)?.value;
    if (val && val !== NONE && inside(pos, hit.R.close)) { setSlot(node, s, NONE); return true; }
    pickFile(node, s);
    return true;
}

// Высота ноды — ровно по окнам: ширину тянешь сам, высота подстраивается
function fixHeight(node) {
    try {
        const g = widgetOf(node, "_frames_grid");
        const top = g ? (g.last_y ?? g.y) : undefined;
        let need = node.computeSize()[1];
        if (top !== undefined) {
            const btn = node.widgets.find((w) => w.type === "button");
            need = top + layout(node.size[0], SLOTS.length).height + 6 + (btn ? 28 : 0) + 16 + 8;
        }
        if (Math.abs(node.size[1] - need) > 2) node.setSize([node.size[0], need]);
        app.graph?.setDirtyCanvas(true, true);
    } catch (_) { /* ок */ }
}

function hookConnections(node) {
    if (node.__mvFramesConnInit) return;
    node.__mvFramesConnInit = true;
    const orig = node.onConnectionsChange;
    node.onConnectionsChange = function () {
        const r = orig ? orig.apply(this, arguments) : undefined;
        if (!node.__mvQuiet) {
            clearTimeout(node.__mvFramesConnTimer);
            node.__mvFramesConnTimer = setTimeout(() => { syncProject(node, null); }, 450);
        }
        return r;
    };
}

app.registerExtension({
    name: "Neron.MusicVideo.Frames",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "NeronMusicFrames") return;
        const origCreated = nodeType.prototype.onNodeCreated;
        const origConfigure = nodeType.prototype.onConfigure;
        const origExecuted = nodeType.prototype.onExecuted;
        const origDrawFg = nodeType.prototype.onDrawForeground;
        const origMouse = nodeType.prototype.onMouseDown;
        const origResize = nodeType.prototype.onResize;

        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated?.apply(this, arguments);
            const node = this;
            node.color = "#1e3a4a";
            node.bgcolor = "#10232e";
            node.resizable = true;
            node.__neronSummary = "";
            // имена файлов храним в обычных списках (сохраняются со схемой), но не показываем — вместо них окна
            for (const s of SLOTS) {
                const w = widgetOf(node, s.widget);
                if (w) { w.hidden = true; w.options = Object.assign({}, w.options, { hidden: true }); }
            }
            // четыре окна — свой виджет: клик по окну = выбрать файл, ✕ = убрать
            node.addCustomWidget({
                name: "_frames_grid", type: "neron_frames", value: "", serialize: false,
                options: { serialize: false },
                draw(ctx, n, width, y) { drawGrid(n, ctx, y); },
                computeSize(width) { return [width, layout(width ?? node.size[0], SLOTS.length).height]; },
                mouse(e, pos, n) {
                    const t = e?.type || "";
                    if (t === "pointerdown" || t === "mousedown") return clickAt(n, pos);
                    return true;
                },
            });
            node.addWidget("button", "📖 " + T("Справка", "Help"), null, () => showHelpDialog());
            addBlank(node, "_frames_info", 16);       // место под строку отчёта
            try {
                node.setSize([Math.max(node.size[0], 420), node.size[1]]);
                node.setSize([node.size[0], node.computeSize()[1]]);
            } catch (_) { /* ок */ }
            for (const t of [60, 300]) setTimeout(() => fixHeight(node), t);
            hookConnections(node);
            return r;
        };
        nodeType.prototype.onConfigure = function () {
            const r = origConfigure?.apply(this, arguments);
            for (const s of SLOTS) {
                const w = widgetOf(this, s.widget);
                if (w) { w.hidden = true; w.options = Object.assign({}, w.options, { hidden: true }); }
            }
            // при загрузке схемы связи восстанавливаются — не шлём кадры в проект на каждый чих
            this.__mvQuiet = true;
            clearTimeout(this.__mvQuietTimer);
            this.__mvQuietTimer = setTimeout(() => { this.__mvQuiet = false; }, 1500);
            setTimeout(() => fixHeight(this), 50);
            return r;
        };
        nodeType.prototype.onResize = function () {
            const r = origResize?.apply(this, arguments);
            clearTimeout(this.__mvFramesFix);
            this.__mvFramesFix = setTimeout(() => fixHeight(this), 30);   // ширина поменялась — окна выше/ниже
            return r;
        };
        nodeType.prototype.onMouseDown = function (e, pos) {
            if (slotAt(this, pos)) return clickAt(this, pos);
            return origMouse?.apply(this, arguments);
        };
        // перетащить файл прямо на окно
        nodeType.prototype.onDragOver = function (e) {
            return !!e?.dataTransfer?.types?.includes?.("Files");
        };
        nodeType.prototype.onDragDrop = function (e) {
            const file = [...(e?.dataTransfer?.files || [])].find((f) => f.type?.startsWith("image/"));
            if (!file) return false;
            let slot = null;
            try {
                const gm = app.canvas.graph_mouse;
                const hit = slotAt(this, [gm[0] - this.pos[0], gm[1] - this.pos[1]]);
                if (hit) slot = SLOTS[hit.i];
            } catch (_) { /* ок */ }
            if (!slot) slot = SLOTS.find((s) => { const v = widgetOf(this, s.widget)?.value; return !v || v === NONE; }) || SLOTS[0];
            upload(this, slot, file);
            return true;
        };
        nodeType.prototype.onExecuted = function (msg) {
            const r = origExecuted?.apply(this, arguments);
            this.__neronSummary = (msg?.text || []).join(" ");
            app.graph?.setDirtyCanvas(true, false);
            return r;
        };
        nodeType.prototype.onDrawForeground = function (ctx) {
            const r = origDrawFg?.apply(this, arguments);
            const node = this;
            if (!node.flags?.collapsed) {
                if (node.__neronSummary) {
                    ctx.save();
                    ctx.textAlign = "left"; ctx.font = "11px sans-serif"; ctx.fillStyle = "rgba(170, 210, 230, 0.9)";
                    ctx.fillText(fitText(ctx, node.__neronSummary, node.size[0] - 20), 10, node.size[1] - 6);
                    ctx.restore();
                }
            }
            // подсказка о проекте «Песни», если кадры уходят в подключённую ноду
            if (!node.flags?.collapsed) {
                const songs = downstreamSongs(node);
                const slugs = [...new Set(songs.map(songSlug).filter(Boolean))];
                if (slugs.length) {
                    ctx.save();
                    ctx.textAlign = "right"; ctx.font = "10px sans-serif"; ctx.fillStyle = "rgba(126, 224, 138, 0.85)";
                    ctx.fillText(fitText(ctx, "🎵 → " + slugs.join(", "), node.size[0] - 16), node.size[0] - 10, node.size[1] - 20);
                    ctx.restore();
                }
            }
            return r;
        };
    },
});
