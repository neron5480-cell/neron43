import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
const LS_LANG = "neron_swap_lang";
const getLang = () => {
    const saved = localStorage.getItem(LS_LANG);
    if (saved) return saved === "en" ? "en" : "ru";
    return (navigator.language || "").toLowerCase().startsWith("ru") ? "ru" : "en";
};
const asPair = (s) => (Array.isArray(s) ? s : (String(s).includes(" / ") ? String(s).split(" / ") : [String(s), String(s)]));
const tr = (pair) => {
    const [ru, en] = asPair(pair);
    return getLang() === "en" ? (en ?? ru) : ru;
};
const mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const setT = (el, pair) => { el.dataset.t = JSON.stringify(pair); el.textContent = tr(pair); return el; };
const setPair = (el, pair) => { setT(el, pair); };
const relabelTree = (root) => {
    root.querySelectorAll("[data-t]").forEach((n) => { try { n.textContent = tr(JSON.parse(n.dataset.t)); } catch (_) {} });
    root.querySelectorAll("[data-ph]").forEach((n) => { try { n.placeholder = tr(JSON.parse(n.dataset.ph)); } catch (_) {} });
};
const domVisible = (el) => !!(el && el.isConnected && el.getClientRects().length > 0);
// CSS студии (инжектится один раз при первом узле)
function ensureStudioCss() {
    if (document.getElementById("nswap-st-css")) return;
    const st = document.createElement("style");
    st.id = "nswap-st-css";
    st.textContent = `
/* ——— лента кадров в панели ноды ——— */
.nswap-studio-btn{background:#3b2a12;border-color:#c98a2b;color:#ffd9a6}
.nswap-strip{display:none;flex-direction:column;gap:4px;background:#141a16;border:1px solid #2e4a3a;border-radius:7px;padding:5px 6px}
.nswap-strip.on{display:flex}
.nswap-strip-h{display:flex;align-items:center;justify-content:space-between;gap:6px;color:#9fd9b4;font-size:10px}
.nswap-strip-h button{flex:none;background:#1f3a2c;border:1px solid #2f855a;border-radius:999px;color:#d8ffe9;font-size:10px;padding:1px 8px;cursor:pointer}
.nswap-strip-h button:hover{background:#28503c}
.nswap-strip-row{display:flex;gap:4px;overflow-x:auto;padding-bottom:2px}
.nswap-strip-row img{height:56px;flex:0 0 auto;border-radius:4px;border:1px solid #3a4a40;cursor:pointer;display:block;transition:transform .12s,border-color .12s}
.nswap-strip-row img:hover{transform:scale(1.06);border-color:#f0a030}
/* ——— оверлей студии ——— */
.nswap-st{position:fixed;inset:0;z-index:99980;overflow:auto;padding:16px;color:#e9e2d6;font:13px/1.4 sans-serif;background:radial-gradient(1100px 620px at 78% -8%,rgba(240,160,48,.16),transparent 62%),radial-gradient(800px 500px at 0% 100%,rgba(70,130,200,.10),transparent 60%),rgba(7,9,13,.9);backdrop-filter:blur(9px);animation:nswap-st-fade .18s ease-out}
.nswap-st *{box-sizing:border-box}
.nswap-st-in{width:min(1480px,100%);min-height:calc(100vh - 32px);display:flex;flex-direction:column;gap:12px;margin:0 auto;animation:nswap-st-rise .22s ease-out}
.nswap-st-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-height:34px}
.nswap-st-title{font:800 18px sans-serif;letter-spacing:.4px;background:linear-gradient(90deg,#ffe2b8,#f0a030 58%,#ff8a5c);-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.nswap-st-meta{color:#97a5b6;font-size:12px;flex:1 1 180px;min-width:0}
.nswap-st-banner{border:1px solid #7a5a24;background:#2a2112;color:#f0c680;border-radius:9px;padding:8px 12px;font-size:12px}
.nswap-st-body{display:flex;gap:14px;align-items:flex-start;flex:1;min-height:0}
.nswap-st-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.nswap-st-side{flex:0 0 324px;display:flex;flex-direction:column;gap:10px}
@media (max-width:1020px){.nswap-st-body{flex-direction:column}.nswap-st-main,.nswap-st-side{flex:none;width:100%}}
.nswap-st-tools{display:flex;flex-wrap:wrap;align-items:center;gap:5px}
.nswap-st-tools .nswap-st-btn[aria-pressed=true]{color:#ffd693;border-color:#ed9c34;background:#48331d}
.nswap-st-tools output{min-width:48px;text-align:center;font-variant-numeric:tabular-nums}
.nswap-st-main .nswap-st-view{height:clamp(175px,calc(100dvh - 245px),1000px);min-height:0;padding:0;flex:none}
.nswap-st-view .nswap-st-cmp{flex:none;transform-origin:center}
.nswap-st-view .nswap-st-cmp img.nswap-st-fafter{width:100%;height:100%;max-height:none}
.nswap-st-main:fullscreen{background:#101116;padding:10px;overflow:auto}
.nswap-st-main:fullscreen .nswap-st-view{flex:1;min-height:140px}
@media(min-width:1021px){.nswap-st-main:not(:fullscreen) .nswap-st-view{resize:vertical;min-height:160px;max-height:95dvh}}
@media(max-width:620px){.nswap-st{padding:6px}.nswap-st-title{font-size:15px;white-space:normal}.nswap-st-tools .nswap-st-btn{padding:5px 7px}.nswap-st-main .nswap-st-stat{white-space:normal}.nswap-st-top{gap:4px}}
@media(max-width:1020px){.nswap-st-main .nswap-st-view{height:45dvh}.nswap-st-body:has(.nswap-st-view) .nswap-st-main{position:sticky;top:0;z-index:8;background:#101116}.nswap-st-main:has(.nswap-st-view) .nswap-st-foot{display:none}}
@media(max-height:540px){.nswap-st-body:has(.nswap-st-view) .nswap-st-main{position:static}}
.nswap-st-box{background:linear-gradient(180deg,rgba(34,32,30,.92),rgba(20,20,24,.92));border:1px solid #3d3a38;border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:7px;box-shadow:0 8px 24px rgba(0,0,0,.28)}
.nswap-st-h{font:700 11px sans-serif;letter-spacing:.8px;text-transform:uppercase;color:#f0b46a}
.nswap-st-note{color:#93a2b4;font-size:11px;line-height:1.45}
.nswap-st-stat{color:#a4b2c2;font-size:11px;margin-left:auto;white-space:nowrap}
.nswap-st-stat.busy{color:#f0c674}
.nswap-st-stat.err{color:#ff8b7b;white-space:pre-wrap;white-space-collapse:preserve-breaks}
.nswap-st-tabs{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.nswap-st-tab{border:1px solid #4a4338;background:#1d1c1a;color:#cfc3b0;border-radius:999px;padding:6px 15px;font:700 12px sans-serif;cursor:pointer;transition:all .15s}
.nswap-st-tab:hover{border-color:#c98a2b;color:#ffe0b0}
.nswap-st-tab.on{background:linear-gradient(180deg,#6a4a17,#3f2c0e);border-color:#f0a030;color:#fff2d6;box-shadow:0 0 14px rgba(240,160,48,.22)}
.nswap-st-tabbody{min-height:160px}
.nswap-st-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:10px}
.nswap-st-grid.th{grid-template-columns:repeat(auto-fill,minmax(120px,1fr))}
.nswap-st-pv{position:relative;border-radius:11px;overflow:hidden;border:1px solid #3a3840;background:#0e1014;cursor:pointer;transition:transform .15s,border-color .15s,box-shadow .15s;box-shadow:0 4px 16px rgba(0,0,0,.35)}
.nswap-st-pv:hover{transform:translateY(-2px);border-color:#f0a030;box-shadow:0 10px 26px rgba(0,0,0,.5),0 0 0 1px rgba(240,160,48,.35)}
.nswap-st-pv img.nswap-st-after{display:block;width:100%;height:auto;user-select:none;-webkit-user-drag:none}
.nswap-st-pv img.nswap-st-before{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 calc(100% - var(--p,50%)) 0 0);pointer-events:none;user-select:none}
.nswap-st-line{position:absolute;top:0;bottom:0;left:var(--p,50%);width:2px;margin-left:-1px;background:linear-gradient(#ffe0b0,#f0a030);box-shadow:0 0 8px rgba(0,0,0,.8);pointer-events:none;z-index:3}
.nswap-st-badge{position:absolute;left:8px;top:8px;z-index:4;background:rgba(8,10,14,.72);border:1px solid rgba(240,160,48,.35);color:#ffe0b0;border-radius:999px;padding:1px 8px;font:700 11px ui-monospace,Consolas,monospace;pointer-events:none}
.nswap-st-badge.r{left:auto;right:8px;border-color:#4a5566;color:#c9d6e6;font:600 10px sans-serif;opacity:0;transition:opacity .15s}
.nswap-st-pv:hover .nswap-st-badge.r{opacity:1}
.nswap-st-pv-rng{position:absolute;left:8px;right:8px;bottom:8px;width:calc(100% - 16px);z-index:5;accent-color:#f0a030;opacity:0;transition:opacity .15s;cursor:ew-resize}
.nswap-st-pv:hover .nswap-st-pv-rng,.nswap-st-pv-rng:active{opacity:.95}
.nswap-st-load{display:flex;align-items:center;justify-content:center;gap:10px;min-height:180px;color:#c9b89a;font-size:12px}
.nswap-st-spin{display:inline-block;width:18px;height:18px;border:2px solid rgba(240,160,48,.25);border-top-color:#f0a030;border-radius:50%;animation:nswap-st-spin .8s linear infinite;flex:none}
.nswap-st-err{border:1px solid #6a322c;background:#2a1716;color:#ffb0a4;border-radius:9px;padding:9px 12px;font-size:12px;white-space:pre-wrap}
@keyframes nswap-st-spin{to{transform:rotate(360deg)}}
@keyframes nswap-st-fade{from{opacity:0}to{opacity:1}}
@keyframes nswap-st-rise{from{opacity:0;transform:translateY(8px) scale(.995)}to{opacity:1;transform:none}}
.nswap-st-btn{flex:none;border:1px solid #55483a;background:linear-gradient(180deg,#332c24,#241f1a);color:#f3ead9;border-radius:8px;padding:6px 11px;font:600 12px sans-serif;cursor:pointer;transition:all .15s;white-space:nowrap}
.nswap-st-btn:hover{border-color:#f0a030;color:#fff}
.nswap-st-btn:disabled{opacity:.45;cursor:not-allowed}
.nswap-st-btn.go{background:linear-gradient(180deg,#8a5d1a,#5a3a0e);border-color:#e6a23c;color:#fff4dc;font-weight:700}
.nswap-st-btn.go:hover{background:linear-gradient(180deg,#a06c1e,#6a4512);box-shadow:0 0 16px rgba(240,160,48,.3)}
.nswap-st-btn.ghost{background:transparent;border-style:dashed;color:#a8b4c2;font-weight:500}
.nswap-st-btn.sq{padding:6px 9px;font-size:11px}
.nswap-st-btn.danger{background:#3a1f1a;border-color:#7a4034;color:#ffc9bd}
.nswap-st-plist{display:flex;flex-direction:column;gap:5px}
.nswap-st-pitem{display:flex;align-items:center;gap:6px}
.nswap-st-pitem>button.nswap-st-pbtn{flex:1;text-align:left;border:1px solid #47423a;background:#211f1c;color:#e6dccb;border-radius:7px;padding:5px 9px;font:600 12px sans-serif;cursor:pointer}
.nswap-st-pitem>button.nswap-st-pbtn:hover{border-color:#c98a2b;color:#ffe0b0}
.nswap-st-pitem.on>button.nswap-st-pbtn{border-color:#f0a030;background:#382a14;color:#fff2d6}
.nswap-st-px{flex:none;width:24px;height:24px;border-radius:6px;border:1px solid #4a3a34;background:#231b19;color:#d99;cursor:pointer;font-size:11px;padding:0}
.nswap-st-px:hover{background:#4a2420;border-color:#c96a55;color:#fff}
.nswap-st-prow{display:flex;gap:6px;align-items:center}
.nswap-st-jump{display:flex;gap:8px;align-items:center;font-size:13px}
.nswap-st-jump input.nswap-st-inp{flex:0 0 70px;width:70px;font-size:14px}
.nswap-st-jump input:focus{border-color:#ed9c34}
.nswap-st-srow button.nswap-st-revert{background:transparent;color:#ffd693;border:0;cursor:pointer;font-size:16px;padding:0 2px}
.nswap-st-srow button.nswap-st-revert:disabled{opacity:.25;cursor:default}
.nswap-st-inp{flex:1;min-width:0;width:100%;background:#12151b;color:#e8f1ff;border:1px solid #3a4a5e;border-radius:7px;padding:5px 8px;font:12px sans-serif;outline:none}
.nswap-st-inp:focus{border-color:#f0a030}
.nswap-st-chk{display:flex;align-items:flex-start;gap:7px;color:#dbd2c4;font-size:12px;cursor:pointer;line-height:1.35;user-select:none}
.nswap-st-chk input{margin:2px 0 0;accent-color:#f0a030;width:14px;height:14px;flex:none}
.nswap-st-chk.off{opacity:.5;cursor:not-allowed}
.nswap-st-srow{display:flex;align-items:center;gap:7px;min-height:22px}
.nswap-st-srow label{flex:0 0 123px;color:#b9ad9c;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nswap-st-srow input[type=range]{flex:1;min-width:0;accent-color:#f0a030;height:16px}
.nswap-st-sv{flex:0 0 38px;text-align:right;color:#fff;font:600 11px ui-monospace,Consolas,monospace}
.nswap-st-srow.dis{opacity:.45}
.nswap-st-res{display:flex;flex-direction:column;gap:7px}
.nswap-st-ok{color:#9fe0b0;font-size:12px;word-break:break-all}
.nswap-st-video{width:100%;max-height:300px;border-radius:9px;background:#000;border:1px solid #3d3a38;display:block}
.nswap-st-resbtns{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.nswap-st-resbtns .nswap-st-btn{width:auto;padding:4px 9px;font-size:11px}
.nswap-st-link{color:#f0b46a;font-size:11px;text-decoration:none;word-break:break-all}
.nswap-st-link:hover{text-decoration:underline;color:#ffd9a6}
.nswap-st-cardsum{display:flex;flex-direction:column;gap:5px;margin-bottom:10px}
.nswap-st-crow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;text-align:left;border:1px solid #3a3a42;background:#171a20;color:#d9d2c6;border-radius:9px;padding:6px 10px;cursor:pointer;font:12px sans-serif}
.nswap-st-crow:hover{border-color:#f0a030;background:#201d18}
.nswap-st-ctag{font:700 11px ui-monospace,Consolas,monospace;color:#ffd9a6;white-space:nowrap}
.nswap-st-cvals{color:#93a2b4;font-size:11px}
.nswap-st-th{position:relative;border-radius:9px;overflow:hidden;border:1px solid #3a3840;background:#0e1014;cursor:pointer;line-height:0}
.nswap-st-th:hover{border-color:#f0a030}
.nswap-st-th img{width:100%;height:auto;display:block;user-select:none;-webkit-user-drag:none}
.nswap-st-th .nswap-st-badge{font-size:10px;left:6px;top:6px;padding:0 6px}
.nswap-st-view{position:relative;display:flex;align-items:center;justify-content:center;min-height:260px;background:radial-gradient(600px 400px at 50% 40%,rgba(50,50,62,.5),rgba(10,11,15,.85));border:1px solid #34343e;border-radius:14px;padding:12px;overflow:hidden}
.nswap-st-cmp{position:relative;display:inline-block;max-width:100%;line-height:0;border-radius:12px;overflow:hidden;cursor:ew-resize;touch-action:none;user-select:none;background:#000;box-shadow:0 14px 40px rgba(0,0,0,.55)}
.nswap-st-cmp img{display:block;user-select:none;-webkit-user-drag:none;pointer-events:none}
.nswap-st-cmp img.nswap-st-fafter{max-width:100%;max-height:calc(100vh - 265px);width:auto;height:auto}
.nswap-st-cmp img.nswap-st-fbefore{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;clip-path:inset(0 calc(100% - var(--p,50%)) 0 0)}
.nswap-st-cmp .nswap-st-line{left:var(--p,50%)}
.nswap-st-cmp .nswap-st-line::after{content:"⇆";position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:34px;height:34px;border-radius:50%;background:rgba(18,15,12,.88);border:1px solid #f0a030;color:#ffd9a6;font:700 15px sans-serif;line-height:32px;text-align:center;box-shadow:0 0 0 4px rgba(240,160,48,.16),0 4px 14px rgba(0,0,0,.5)}
.nswap-st-cmp.before .nswap-st-line{display:none}
.nswap-st-cmp.busy::after{content:"";position:absolute;right:10px;top:10px;width:18px;height:18px;border:2px solid rgba(255,210,150,.25);border-top-color:#f0a030;border-radius:50%;animation:nswap-st-spin .8s linear infinite;z-index:6}
.nswap-st-vbadge{position:absolute;left:10px;top:10px;z-index:5;background:rgba(8,10,14,.72);border:1px solid rgba(240,160,48,.4);color:#ffe0b0;border-radius:999px;padding:2px 10px;font:700 11px ui-monospace,Consolas,monospace;pointer-events:none}
.nswap-st-scrub{display:flex;align-items:center;gap:8px}
.nswap-st-range{flex:1;min-width:0;accent-color:#f0a030;height:18px}
.nswap-st-foot{color:#8794a4;font-size:11px}
.nswap-st-chips{display:flex;flex-wrap:wrap;gap:5px}
.nswap-st-chip{border:1px solid #45484f;background:#1b1e25;color:#c9d4e0;border-radius:999px;padding:3px 10px;font:700 11px ui-monospace,Consolas,monospace;cursor:pointer;position:relative}
.nswap-st-chip:hover{border-color:#f0a030;color:#ffe0b0}
.nswap-st-chip.on{border-color:#f0a030;background:#3d2c12;color:#fff2d6}
.nswap-st-chip.gov::after{content:"";position:absolute;right:-1px;top:-1px;width:7px;height:7px;border-radius:50%;background:#6fe09a;box-shadow:0 0 0 2px #14161a}
.nswap-st-cmeta{border-left:2px solid #c98a2b;padding:2px 0 2px 8px;color:#d9cfbe;font-size:11px;line-height:1.5}
.nswap-st-cmeta b{color:#ffd9a6}
.nswap-st-cbtns{display:flex;gap:6px;flex-wrap:wrap}
.nswap-st-cbtns .nswap-st-btn{flex:1 1 auto;text-align:center;padding:6px 8px;font-size:11px}
.nswap-st-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:38px 18px;border:1px dashed #45423c;border-radius:16px;background:rgba(18,19,23,.6);margin:auto 0}
.nswap-st-empty-h{font:800 17px sans-serif;color:#ffd9a6}
.nswap-st-empty .nswap-st-note{max-width:620px;font-size:12px}
.nswap-st-erow{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.nswap-st-wait{display:flex;align-items:center;gap:9px;color:#f0c674;font-size:12px;max-width:620px;text-align:left}
`;
    document.head.appendChild(st);
}

// ==================== ✨ СТУДИЯ ====================
// Оверлей поверх окна ComfyUI: «стена» (сцена / кадры + пресеты + глобальные настройки) и «экран кадра»
// (до/после со шторкой, карточки настроек с кадра N, «Сохранить видео» без перегенерации H3).
// Кадры последнего рендера держит сервер (studio.py); здесь только состояние, запросы и UI.
const ST_LS_PRESETS = "neron_h3swap_studio_presets_v1";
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
                  judge: true, smooth: false, blend: true };
const ST = {
    overlay: null, node: null, state: null, srv: null, render: null, clarity: true, tab: "scene", mode: "wall",
    frame: 0, split: 50, showBefore: false, preview: null, frameData: null,
    busyPv: false, busyFr: false, busyApply: false, pvErr: "", frErr: "", applyErr: "", result: null,
    presets: {}, refs: {}, hooked: false, liveNodes: null,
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
    if (!out.length || out[0].f > 0) out.unshift({ f: 0, p: {} });
    return out;
}
// те же правила, что в ядре Clarity: карточка меняет только указанные параметры, действуя «с кадра N и дальше»
function stRows(cards) {
    const cur = { ...ST_NEUTRAL }, rows = [];
    for (const c of stCardsNorm(cards)) { Object.assign(cur, c.p); rows.push([c.f, { ...cur }]); }
    return rows;
}
function stGov(i, rows) {
    let k = -1;
    for (let j = 0; j < rows.length; j++) if (rows[j][0] <= i) k = j;
    return k;
}
// Clarity interpolates complete rows. Fill each slider's curve independently
// so a sharpness edit in the middle of a brightness ramp cannot interrupt it.
function stGradeKeys(cards, params, n) {
    if (!params.blend) return { cards, params };
    const keys = cards.filter(c => c.f < n);
    const times = new Set(keys.map(c => c.f));
    const tracks = [];
    for (const [key] of ST_PKEYS) {
        const points = keys.filter(c => c.p[key] != null);
        if (!points.length) continue;
        if (points[0].f > 0) times.add(points[0].f - 1);
        tracks.push({ key, points, cursor: 0 });
    }
    const compiled = [...times].sort((a,b) => a-b).map(f => {
        const p = { ...ST_NEUTRAL };
        for (const track of tracks) {
            const {key, points} = track;
            if (f < points[0].f) continue;
            while (points[track.cursor + 1]?.f <= f) track.cursor++;
            const a = points[track.cursor], b = points[track.cursor + 1];
            p[key] = b ? a.p[key] + (b.p[key] - a.p[key]) * ((f - a.f) / (b.f - a.f)) : a.p[key];
        }
        return {f, p};
    });
    return {cards: compiled, params: {...params, smooth: true}};
}
function stLookAt(i, rows, smooth) {
    const k = stGov(i, rows);
    if (k < 0) return { ...ST_NEUTRAL };
    const [start, values] = rows[k], next = rows[k + 1];
    const look = { ...values };
    if (smooth && next && i > start) {
        const t = (i - start) / (next[0] - start);
        for (const key of Object.keys(look)) look[key] += (next[1][key] - values[key]) * t;
    }
    return look;
}
// Older versions saved all eight sliders together. Keep only the values that changed.
function stIndependentCards(cards, params, n) {
    if (!params.smooth && cards.every(c => Object.keys(c.p).length < ST_PKEYS.length)) return stDeep(cards);
    const rows = stRows(cards);
    const out = [];
    let previous = ST_NEUTRAL;
    function add(f, values) {
        const p = {};
        for (const key of Object.keys(values)) {
            if (values[key] !== previous[key]) p[key] = values[key];
        }
        if (!f || Object.keys(p).length) out.push({ f, p });
        previous = values;
    }
    rows.forEach(([f, values], i) => {
        add(f, values);
        const next = rows[i + 1];
        if (!params.smooth || !next) return;
        // Preserve an existing smooth grade when switching to independent, forward-only edits.
        for (let j = f + 1; j < Math.min(next[0], Math.max(n, 1800)); j++) {
            const t = (j - f) / (next[0] - f);
            const mixed = {};
            for (const key of Object.keys(values)) mixed[key] = values[key] + (next[1][key] - values[key]) * t;
            add(j, mixed);
        }
    });
    params.smooth = false;
    return out;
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
function stBanner(pair) { return setT(mkEl("div", "nswap-st-banner"), pair); }

// ---------- пресеты (localStorage) ----------
function stLoadPresets() {
    try {
        const d = JSON.parse(localStorage.getItem(ST_LS_PRESETS) || "{}");
        const out = {};
        if (d && typeof d === "object") for (const name of Object.keys(d)) {
            const v = d[name];
            if (v && Array.isArray(v.cards)) out[name] = { cards: stCardsNorm(v.cards), params: { ...v.params } };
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
    const saved = node?.properties?.neron_h3swap_studio;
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
    ST.state = { cards: params?.blend != null ? cards : stIndependentCards(cards, out, srv?.render?.n ?? 0), params: out };
    ST.clarity = !!srv?.clarity;
    ST.srv = srv || null;
}
function stSaveNodeStateNow() {
    clearTimeout(ST.saveTimer); ST.saveTimer = 0;
    const node = ST.node; if (!node || !ST.state) return;
    node.properties = node.properties || {};
    node.properties.neron_h3swap_studio = { cards: stDeep(ST.state.cards), params: { ...ST.state.params } };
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
    if (ST.busyPv) { el.className = "nswap-st-stat busy"; el.textContent = tr(["обновляю превью…", "updating preview…"]); }
    else if (ST.preview && ST.render) {
        el.className = "nswap-st-stat";
        el.textContent = tr([`Шаг 20 · показано ${ST.preview.items.length} из ${ST.render.n} кадров`, `Every 20 frames · showing ${ST.preview.items.length} of ${ST.render.n}`]);
    }
    else { el.className = "nswap-st-stat"; el.textContent = ""; }
}
function stSchedulePreview(delay = 240) {
    clearTimeout(ST.pvTimer);
    ST.pvDirty = true;
    if (ST.mode !== "wall") return;
    ST.pvTimer = setTimeout(() => { ST.pvTimer = 0; stRefreshPreview(); }, delay);
}
// A running server still holds the user's clip in RAM. Until it restarts,
// use its single-frame API and keep the JPEGs before the next request removes them.
async function stReadPreviewImage(url) {
    const response = await api.fetchApi(url);
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}
async function stPreviewCurrentSession(request, seq) {
    const render = ST.render;
    const cache = render.sampleCache ??= new Map();
    const rows = stRows(request.cards);
    const items = [];
    const indices = [];
    for (let i = 0; i < render.n; i += 20) indices.push(i);
    if (indices.at(-1) !== render.n - 1) indices.push(render.n - 1);
    const active = () => seq === ST.pvSeq && ST.mode === "wall" && !ST.pvDirty;
    for (const i of indices) {
        if (!active()) return null;
        const key = JSON.stringify([request.params, stLookAt(i, rows, request.params.smooth)]);
        if (cache.get(i)?.key !== key) {
            const r = await stPost("/neron_h3swap/studio/frame", {...request, i, fast:false});
            if (!active()) return null;
            const [before, after] = await Promise.all([r.before, r.after].map(stReadPreviewImage));
            cache.set(i, {key, item:{index:i, seconds:r.seconds, before, after}});
        }
        items.push(cache.get(i).item);
        if (active() && ST.refs.pvStat) ST.refs.pvStat.textContent = `${items.length} / ${indices.length}`;
    }
    if (!active()) return null;
    if (render.thumbs?.length !== items.length || render.thumbs.some((t,i) => t.index !== items[i].index)) {
        render.thumbs = items.map(({index, seconds, before}) => ({index, seconds, url:before}));
        ST.node.__nswapRender?.(render);
        if (ST.tab === "frames") stRenderTabBody();
    }
    return {items};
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
        const request = stRequest();
        const r = ST.render.preview_step ? await stPost("/neron_h3swap/studio/preview", request) :
            await stPreviewCurrentSession(request, seq);
        if (seq !== ST.pvSeq) return;
        ok = true;
        if (!r) ST.pvDirty = true;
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
    const row = mkEl("div", "nswap-st-erow"); row.style.marginTop = "8px";
    const b = setT(mkEl("button", "nswap-st-btn"), pair); b.type = "button"; b.onclick = fn;
    row.append(b); return row;
}

// ---------- стена: сцена (каждый 20-й кадр и последний) ----------
function stRenderScene(el) {
    if (!ST.preview) {
        if (ST.busyPv) {
            const l = mkEl("div", "nswap-st-note"); l.append(mkEl("i", "nswap-st-spin"), setT(mkEl("span"), ["Готовлю превью через каждые 20 кадров…", "Preparing previews every 20 frames…"]));
            el.append(l);
            const placeholders = mkEl("div", "nswap-st-grid");
            for (const t of ST.render.thumbs || []) {
                const cell = mkEl("div", "nswap-st-pv");
                cell.style.aspectRatio = `${ST.render.w}/${ST.render.h}`;
                const img = mkEl("img", "nswap-st-after");
                img.loading = "lazy"; img.src = t.url; img.style.opacity = ".5";
                cell.append(img, mkEl("span", "nswap-st-badge", `#${t.index + 1}`));
                cell.onclick = () => stOpenFrame(t.index);
                placeholders.append(cell);
            }
            el.append(placeholders);
        } else if (ST.pvErr) {
            el.append(mkEl("div", "nswap-st-err", ST.pvErr)); el.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => stRefreshPreview()));
        } else {
            el.append(setT(mkEl("div", "nswap-st-load"), ["Превью пока нет.", "No previews yet."]));
        }
        return;
    }
    const grid = mkEl("div", "nswap-st-grid");
    el.append(setT(mkEl("div", "nswap-st-note"), [
        "Кадры через каждые 20 и последний. Нажми на миниатюру и листай по одному кадру стрелками ← →.",
        "Every 20 frames plus the last frame. Click a thumbnail, then use ← → to step one frame at a time."]));
    for (const it of ST.preview.items) {
        const card = mkEl("div", "nswap-st-pv"); card.style.setProperty("--p", "50%");
        card.style.aspectRatio = `${ST.render.w}/${ST.render.h}`;
        const after = new Image(); after.loading = "lazy"; after.src = it.after; after.draggable = false; after.className = "nswap-st-after"; after.alt = "";
        const before = new Image(); before.loading = "lazy"; before.src = it.before; before.draggable = false; before.className = "nswap-st-before"; before.alt = "";
        const line = mkEl("div", "nswap-st-line");
        const badge = mkEl("span", "nswap-st-badge", `#${it.index + 1} · ${(+it.seconds).toFixed(2)} с`);
        const hint = setT(mkEl("span", "nswap-st-badge r"), ["⇆ шторка · клик — открыть кадр", "⇆ curtain · click to open"]);
        const rng = mkEl("input", "nswap-st-pv-rng"); rng.type = "range"; rng.min = 0; rng.max = 100; rng.step = 1; rng.value = 50;
        rng.title = tr(["Потяни, чтобы сравнить «до/после»", "Drag to compare before/after"]);
        rng.oninput = (e) => { e.stopPropagation(); card.style.setProperty("--p", rng.value + "%"); };
        rng.onclick = (e) => e.stopPropagation();
        rng.onpointerdown = (e) => e.stopPropagation();
        card.onclick = () => stOpenFrame(it.index);
        card.append(after, before, line, badge, rng, hint);
        grid.append(card);
    }
    el.append(grid);
    if (ST.pvErr) { el.append(mkEl("div", "nswap-st-err", ST.pvErr)); el.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => stRefreshPreview())); }
}

// ---------- стена: кадры (сводка карточек + миниатюры) ----------
function stRenderFrames(el) {
    const R = ST.render; if (!R) return;
    if (ST.clarity && ST.state) {
        const grade = stRequest();
        const rows = stRows(grade.cards);
        const sum = mkEl("div", "nswap-st-cardsum");
        sum.append(setT(mkEl("div", "nswap-st-h"), ["Кадры с правками · нажми номер для перехода", "Edited frames · click a number to jump"]));
        ST.state.cards.forEach(({f}) => {
            if (f >= R.n) return;
            const b = mkEl("button", "nswap-st-crow"); b.type = "button";
            const tag = setT(mkEl("span", "nswap-st-ctag"), [`#${f + 1} · ${stSec(f, stFps())} с`, `#${f + 1} · ${stSec(f, stFps())} s`]);
            b.append(tag, mkEl("span", "nswap-st-cvals", stLookText(stLookAt(f, rows, grade.params.smooth))));
            b.onclick = () => stOpenFrame(f);
            sum.append(b);
        });
        el.append(sum);
    }
    const h = setT(mkEl("div", "nswap-st-h"), [`Каждые 20 кадров и последний · всего кадров: ${R.n}`, `Every 20 frames plus the last · ${R.n} frames total`]);
    h.style.marginBottom = "8px"; el.append(h);
    const grid = mkEl("div", "nswap-st-grid th");
    for (const t of (R.thumbs || [])) {
        const c = mkEl("div", "nswap-st-th");
        const im = new Image(); im.src = t.url; im.draggable = false; im.loading = "lazy"; im.alt = "";
        const bd = mkEl("span", "nswap-st-badge", `#${t.index + 1} · ${(+t.seconds).toFixed(2)} с`);
        c.append(im, bd);
        c.onclick = () => stOpenFrame(t.index);
        grid.append(c);
    }
    if (!(R.thumbs || []).length) grid.append(setT(mkEl("div", "nswap-st-note"), ["Миниатюр нет.", "No thumbnails."]));
    el.append(grid);
}

// ---------- результат «Сохранить видео» ----------
function stRenderResult() {
    const R = ST.refs || {};
    if (R.applyBtn) {
        R.applyBtn.disabled = ST.busyApply || ST.node?.__nswapSending || !ST.render;
        const pair = ST.clarity ? ["💾 Сохранить видео", "💾 Save video"] : ["Сохранить оригинал", "Save original video"];
        R.applyBtn.dataset.t = JSON.stringify(pair); R.applyBtn.textContent = tr(pair);
    }
    if (R.applyStat) {
        if (ST.busyApply || ST.node?.__nswapSending) { R.applyStat.className = "nswap-st-stat busy"; R.applyStat.textContent = tr(["Сохраняю видео…","Saving video…"]); }
        else if (ST.applyErr && !ST.result) { R.applyStat.className = "nswap-st-stat err"; R.applyStat.textContent = ST.applyErr; }
        else if (ST.result) {
            R.applyStat.className = "nswap-st-stat";
            R.applyStat.textContent = ST.result.file ? tr(["✓ Видео сохранено", "✓ Video saved"]) : tr(["Файл не найден. Проверь выход Save Video.", "File not reported. Check Save Video."]);
        } else { R.applyStat.className = "nswap-st-stat"; R.applyStat.textContent = tr(["Черновик · видео ещё не сохранено", "Draft · output on hold"]); }
    }
    if (R.resultBox) {
        R.resultBox.innerHTML = "";
        if (ST.busyApply) {
            const d = mkEl("div", "nswap-st-wait");
            d.append(mkEl("i", "nswap-st-spin"), setT(mkEl("span"), ["Жду завершения графа…", "Waiting for graph…"]));
            R.resultBox.append(d);
        } else if (ST.applyErr && !ST.result) {
            R.resultBox.append(mkEl("div", "nswap-st-err", ST.applyErr));
        } else if (ST.result?.file) {
            const r = ST.result;
            const rel = "output/" + r.file;
            const size = r.size_mb != null ? ` (${r.size_mb} ${tr(["МБ", "MB"])})` : "";
            const ok = setT(mkEl("div", "nswap-st-ok"), [`✅ Сохранено: ${rel}${size}`, `✅ Saved: ${rel}${size}`]);
            const v = mkEl("video", "nswap-st-video"); v.controls = true; v.loop = true; v.playsInline = true; v.src = r.url;
            const row = mkEl("div", "nswap-st-resbtns");
            const a = setT(mkEl("a", "nswap-st-btn"), ["▶ Открыть видео ↗", "▶ Open video ↗"]); a.href = r.url; a.target = "_blank"; a.rel = "noopener";
            a.style.cssText = "text-decoration:none;display:inline-block";
            const cp = setT(mkEl("button", "nswap-st-btn"), ["📋 Скопировать путь", "📋 Copy path"]); cp.type = "button";
            cp.onclick = async () => {
                const txt = rel;
                let okCopy = false;
                try { await navigator.clipboard.writeText(txt); okCopy = true; } catch (_) {}
                if (!okCopy) { try { const ta = mkEl("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;left:-9999px;top:0"; document.body.append(ta); ta.select(); okCopy = document.execCommand("copy"); ta.remove(); } catch (_) {} }
                cp.textContent = okCopy ? tr(["✓ Путь скопирован", "✓ Path copied"]) : tr(["Путь: " + txt, "Path: " + txt]);
                setTimeout(() => { try { cp.textContent = tr(["📋 Скопировать путь", "📋 Copy path"]); } catch (_) {} }, 1600);
            };
            const tail = setT(mkEl("button", "nswap-st-btn"), ["▶ Конец сохранённого файла", "▶ Review saved ending"]);
            tail.type = "button";
            tail.onclick = () => {
                R.movie?.querySelector("video")?.pause();
                const play = () => {
                    v.loop = false;
                    v.currentTime = Math.max(0, v.duration - 4);
                    v.play().catch(() => {});
                };
                if (v.readyState >= 1) play();
                else v.addEventListener("loadedmetadata", play, {once:true});
            };
            row.append(tail, a, cp);
            if (r.file) {
                const rev = setT(mkEl("button", "nswap-st-btn"), ["📂 Показать в проводнике", "📂 Show in folder"]); rev.type = "button"; rev.onclick = () => stReveal(r);
                row.append(rev);
            }
            R.resultBox.append(ok, v, row);
        }
    }
}
async function stReveal(r) {
    try {
        const res = await stPost("/neron_h3swap/studio/reveal", { filename: r.filename, subfolder: r.subfolder || "" });
        if (ST.refs?.applyStat) {
            ST.refs.applyStat.className = "nswap-st-stat";
            ST.refs.applyStat.textContent = tr([`📂 Открыто в проводнике: ${res.path}`, `📂 Shown in file manager: ${res.path}`]);
        }
    } catch (e) {
        if (ST.refs?.applyStat) { ST.refs.applyStat.className = "nswap-st-stat err"; ST.refs.applyStat.textContent = e.message || String(e); }
    }
}
// ---------- пресеты и сайдбар стены ----------
function stApplyPreset(p) {
    const pr = { ...ST_DEFG, ...(stDeep(p.params) || {}) };
    const out = {};
    for (const k of Object.keys(ST_DEFG)) out[k] = typeof ST_DEFG[k] === "boolean" ? !!pr[k] : (Number.isFinite(+pr[k]) ? +pr[k] : ST_DEFG[k]);
    ST.state.cards = p.params?.blend != null ? stDeep(p.cards) : stIndependentCards(p.cards, out, ST.render.n);
    ST.state.params = out;
    stAfterChange(true);
}
function stRenderPresets() {
    const list = ST.refs.plist; if (!list) return;
    list.innerHTML = "";
    const items = [];
    for (const b of stBuiltinPresets()) items.push({ id: b.id, name: stPresetName(b), p: b });
    for (const name of Object.keys(ST.presets)) items.push({ id: "u:" + name, name, p: ST.presets[name], user: true });
    for (const it of items) {
        const row = mkEl("div", "nswap-st-pitem" + (ST.basePreset === it.id ? " on" : ""));
        const b = mkEl("button", "nswap-st-pbtn", it.name); b.type = "button";
        b.title = tr(["Применить пресет (карточки + глобальные)", "Apply preset (cards + globals)"]);
        b.onclick = () => { ST.basePreset = it.id; stApplyPreset(it.p); };
        row.append(b);
        if (it.user) {
            const x = mkEl("button", "nswap-st-px", "✕"); x.type = "button"; x.title = tr(["Удалить пресет", "Delete preset"]);
            x.onclick = () => { delete ST.presets[it.id.slice(2)]; stSavePresets(); if (ST.basePreset === it.id) ST.basePreset = ""; stRenderPresets(); };
            row.append(x);
        }
        list.append(row);
    }
}
function stChk(pair, key, hint) {
    const row = mkEl("label", "nswap-st-chk" + (ST.clarity ? "" : " off"));
    const inp = mkEl("input"); inp.type = "checkbox"; inp.checked = !!ST.state.params[key]; inp.disabled = !ST.clarity;
    inp.onchange = () => { ST.state.params[key] = inp.checked; stAfterChange(key === "blend"); };
    row.append(inp, setT(mkEl("span"), pair));
    if (hint) row.title = tr(hint);
    return row;
}
function stSld(pair, key, min, max, step) {
    const row = mkEl("div", "nswap-st-srow" + (ST.clarity ? "" : " dis"));
    const lab = setT(mkEl("label"), pair);
    const inp = mkEl("input"); inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = ST.state.params[key]; inp.disabled = !ST.clarity;
    const val = mkEl("span", "nswap-st-sv", (+inp.value).toFixed(2));
    inp.oninput = () => { ST.state.params[key] = +inp.value; val.textContent = (+inp.value).toFixed(2); stAfterChange(false); };
    row.append(lab, inp, val);
    return row;
}
function stBuildSide() {
    const side = mkEl("div", "nswap-st-side");
    // 1) сохранение
    const sbox = mkEl("div", "nswap-st-box");
    sbox.append(setT(mkEl("div", "nswap-st-h"), ["Готовый ролик", "Final video"]));
    const applyBtn = mkEl("button", "nswap-st-btn go"); applyBtn.type = "button";
    applyBtn.style.padding = "9px 12px"; applyBtn.onclick = stApplyAndSend;
    const stat = mkEl("div", "nswap-st-stat"); stat.style.marginLeft = "0"; stat.style.whiteSpace = "normal";
    const res = mkEl("div", "nswap-st-res");
    ST.refs.applyBtn = applyBtn; ST.refs.applyStat = stat; ST.refs.resultBox = res;
    sbox.append(stat, applyBtn, setT(mkEl("div","nswap-st-note"), ["Проверь «Весь ролик · после». Кнопка сохранит весь ролик через Save Video в папку output. Закрытие окна оставит черновик.", "Review Full clip · after. Save video writes the entire clip to output via Save Video. Closing keeps the draft."]), res);
    side.append(sbox);
    stRenderResult();
    // 2) пресеты
    const pbox = mkEl("div", "nswap-st-box");
    pbox.append(setT(mkEl("div", "nswap-st-h"), ["🎛 Пресеты", "🎛 Presets"]));
    const plist = mkEl("div", "nswap-st-plist"); ST.refs.plist = plist; pbox.append(plist);
    const prow = mkEl("div", "nswap-st-prow");
    const pInp = mkEl("input", "nswap-st-inp"); pInp.dataset.ph = JSON.stringify(["название пресета…", "preset name…"]); pInp.placeholder = tr(JSON.parse(pInp.dataset.ph));
    const pSave = setT(mkEl("button", "nswap-st-btn"), ["Запомнить настройки", "Remember settings"]); pSave.type = "button";
    pSave.onclick = () => {
        const n = Object.keys(ST.presets).length + 1;
        const name = (pInp.value || "").trim() || tr([`Пресет ${n}`, `Preset ${n}`]);
        ST.presets[name] = { cards: stDeep(ST.state.cards), params: { ...ST.state.params } };
        stSavePresets(); ST.basePreset = "u:" + name; pInp.value = ""; stRenderPresets();
    };
    prow.append(pInp, pSave); pbox.append(prow);
    pbox.append(setT(mkEl("div", "nswap-st-note"), ["Для других роликов: запомнить настройки в этом браузере. Видеофайл не создаётся.", "Reuse these settings in this browser. No video file is created."]));
    side.append(pbox);
    stRenderPresets();
    // 3) глобальные настройки Clarity
    const gbox = mkEl("div", "nswap-st-box");
    gbox.append(setT(mkEl("div", "nswap-st-h"), ["🎚 Полировка Clarity — глобально", "🎚 Clarity polish — global"]));
    if (!ST.clarity) gbox.append(setT(mkEl("div", "nswap-st-note"), ["Clarity не найден — глобальные настройки недоступны.", "Clarity not found — global settings are unavailable."]));
    gbox.append(stChk(["Плавно между правками", "Blend between edits"], "blend",
        ["Плавно менять каждый параметр между его правками, включая кадры между миниатюрами.", "Blend each slider independently, including frames between thumbnails."]));
    gbox.append(stChk(["Стабилизация кадра", "Frame stabilisation"], "stabilize"));
    gbox.append(stSld(["Сила стабилизации", "Stabilise strength"], "stab_strength", 0, 1, 0.01));
    gbox.append(stChk(["Антимерцание", "Anti-flicker"], "deflicker"));
    gbox.append(stSld(["Сила антимерцания", "Anti-flicker strength"], "deflick_strength", 0, 1, 0.01));
    gbox.append(stChk(["Судья по движению (RAFT)", "Motion judge (RAFT)"], "judge",
                      ["Умная стабилизация с оценкой движения — точнее на движении, но медленнее.", "Motion-aware stabilisation — better on motion, a bit slower."]));
    gbox.append(stSld(["Защита кожи", "Skin protection"], "skin_protect", 0, 1, 0.01));
    side.append(gbox);
    // 4) освобождение кэша студии
    const rbox = mkEl("div", "nswap-st-box"); rbox.style.padding = "8px 12px";
    const rel = setT(mkEl("button", "nswap-st-btn ghost"), ["🧹 Очистить кэш студии", "🧹 Clear Studio cache"]); rel.type = "button";
    if (ST.render) {
        const mb = Math.round(ST.render.n * ST.render.w * ST.render.h * 3 * 4 / 1048576);
        rel.textContent = tr([`🧹 Очистить кэш студии (~${mb} МиБ)`, `🧹 Clear Studio cache (~${mb} MiB)`]);
    }
    rel.title = tr(["Студия отпустит кадры. Граф ComfyUI может ещё хранить их в кэше.", "Release Studio frames. ComfyUI may still cache graph outputs."]);
    rel.onclick = stRelease;
    rbox.append(rel);
    side.append(rbox);
    return side;
}
function stRequest() {
    return {token: ST.render.token, ...stGradeKeys(ST.state.cards, ST.state.params, ST.render.n), clarity: ST.clarity};
}

async function stWatchMovie(original, ending = false) {
    const node = ST.node, request = stRequest(), key = JSON.stringify(request);
    const box = ST.refs.movie;
    const old = box.querySelector("video"), time = node.__nswapTime ?? 0;
    old?.pause();
    ST.refs.resultBox?.querySelector("video")?.pause();
    const movies = node.__nswapMovies ??= {};
    const fast = !ending && ST.refs.fastMovie.checked;
    const offset = ending ? Math.max(0, ST.render.n - Math.round(4 * ST.render.fps)) / ST.render.fps : 0;
    const kind = ending ? "ending" : `${original ? "original" : "edited"}-${fast}`;
    box.textContent = tr(["Готовлю временный просмотр со звуком…", "Preparing temporary preview with audio…"]);
    const seq = ST.movieSeq = (ST.movieSeq || 0) + 1;
    const buttons = ST.refs.movieButtons;
    buttons.forEach(b => b.disabled = true);
    try {
        const cached = movies[kind];
        const r = cached && (original || cached.key === key) ? cached :
            await stPost("/neron_h3swap/studio/movie", {...request, original, fast, ending});
        if (seq !== ST.movieSeq || ST.node !== node || !box.isConnected) return;
        if (!original && key !== JSON.stringify(stRequest())) return;
        if (!original) node.__nswapStale = false;
        movies[kind] = {url:r.url,key};
        buttons.forEach((b,i) => b.setAttribute("aria-pressed",String(i === (ending ? 2 : original ? 0 : 1))));
        const video = mkEl("video", "nswap-st-video");
        video.style.maxHeight = "65dvh";
        video.controls = true; video.loop = !ending; video.playsInline = true;
        video.onloadedmetadata = () => {
            if (!ending && time < video.duration) video.currentTime = time;
        };
        video.ontimeupdate = () => { if (video.isConnected) node.__nswapTime = offset + video.currentTime; };
        video.onerror = () => {
            if (!video.isConnected) return;
            delete movies[kind];
            box.textContent = tr(["Просмотр недоступен. Нажми ещё раз.", "Preview unavailable. Try again."]);
        };
        video.src = api.apiURL(r.url);
        const edit = setT(mkEl("button","nswap-st-btn"), ["Править этот кадр", "Edit this frame"]);
        edit.type = "button";
        edit.onclick = () => {
            video.pause(); node.__nswapTime = offset + video.currentTime;
            stOpenFrame(Math.min(ST.render.n - 1, Math.floor(node.__nswapTime * ST.render.fps)));
        };
        box.replaceChildren(setT(mkEl("strong"), ending ? ["Концовка с правками · останови на первом кадре, где меняется цвет", "Edited ending · pause where the color starts to change"] :
            original ? ["До · оригинал рендера", "Before · raw render"] :
            fast ? ["После · быстрый просмотр без RAFT", "After · fast preview without RAFT"] :
            ["После · черновик со всеми правками", "After · draft with all edits"]), video, edit);
        video.play().catch(() => {});
    } catch (e) { if (seq === ST.movieSeq) box.textContent = e.message; }
    finally { buttons.forEach(b => b.disabled = false); }
}

async function stSendGraph(node, request) {
    const id = String(node.id);
    const {output, workflow} = await app.graphToPrompt();
    const me = output[id];
    if (me?.class_type !== "NeronH3HeroSwap") throw Error(tr(["Проверь ноду в графе", "Check the node in the graph"]));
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
    if (ST.busyApply || !ST.render || !ST.state || ST.node.__nswapSending) return;
    const seq = ++ST.applySeq, node = ST.node, request = JSON.stringify(stRequest());
    ST.refs.movie?.querySelector("video")?.pause();
    stSaveNodeStateNow();
    ST.busyApply = true; ST.applyErr = ""; ST.result = null; ST.applyT0 = Date.now();
    clearInterval(ST.applyTimer);
    const tick = () => {
        const el = ST.refs?.applyStat;
        if (el && ST.busyApply) el.textContent = tr(["⏳ Сохраняю видео…", "⏳ Saving video…"]) + " " + ((Date.now() - ST.applyT0) / 1000).toFixed(1) + tr([" с", " s"]);
    };
    ST.applyTimer = setInterval(tick, 200);
    stRenderResult(); tick();
    let r = null, err = "";
    node.__nswapSending = true;
    try {
        r = await stSendGraph(node, request);
    } catch (e) { err = e.message || String(e); }
    finally { node.__nswapSending = false; }
    if (seq !== ST.applySeq) {
        const saved = node.properties?.neron_h3swap_studio;
        const sent = JSON.parse(request);
        if (!saved || node.__nswapLastRender?.token !== sent.token) return;
        const grade = stGradeKeys(saved.cards, saved.params, node.__nswapLastRender.n);
        if (JSON.stringify(grade) !== JSON.stringify({cards:sent.cards, params:sent.params})) return;
        if (r) { node.__nswapApproved = {request,result:r}; node.__nswapSaved?.(r); }
        else node.__nswapDraft?.();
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
    if (ST.result) { node.__nswapApproved = {request, result:r}; node.__nswapSaved?.(r); }
    if (ST.mode !== "wall") stRebuild();
}
async function stRelease() {
    if (!ST.render || ST.busyApply) return;
    try {
        const r = await stPost("/neron_h3swap/studio/release", { token: ST.render.token });
        const node = ST.node;
        ST.render = r.render && node && String(r.render.node) === String(node.id) ? r.render : null;
        if (node) node.__nswapRender?.(ST.render || { thumbs: [] });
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
    const top = mkEl("div", "nswap-st-top");
    if (backPair) { const b = setT(mkEl("button", "nswap-st-btn"), backPair); b.type = "button"; b.onclick = stBackToWall; top.append(b); }
    top.append(titleEl);
    if (metaEl) top.append(metaEl);
    const x = setT(mkEl("button", "nswap-st-btn"), ["Закрыть ✕", "Close ✕"]);
    x.type = "button"; x.style.marginLeft = "auto";
    x.title = tr(["Закрыть и оставить черновик", "Close without sending (Esc)"]); x.onclick = closeStudio;
    top.append(x);
    return top;
}
function stBuildWall() {
    const inner = mkEl("div", "nswap-st-in");
    const meta = mkEl("div", "nswap-st-meta"); ST.refs.meta = meta; stMetaText();
    inner.append(stTopBar(mkEl("div", "nswap-st-title", tr(["✨ Студия Neron H3 Swap", "✨ Neron H3 Swap Studio"])), meta));
    if (!ST.clarity) inner.append(stBanner([
        "⚠ Clarity не найден: рядом нет пакета neron-h3-full-pipeline (neron_clarity_studio). Полировка и карточки кадров недоступны — можно смотреть кадры и сохранить ролик как есть.",
        "⚠ Clarity not found. Install neron-h3-full-pipeline next to Neron_H3_Swap to edit frames. You can still browse frames and save the clip as is."]));
    const body = mkEl("div", "nswap-st-body");
    const main = mkEl("div", "nswap-st-main");
    const tabs = mkEl("div", "nswap-st-tabs");
    const tScene = setT(mkEl("button", "nswap-st-tab"), ["🎬 Сцена", "🎬 Scene"]); tScene.type = "button"; tScene.onclick = () => { ST.tab = "scene"; stSyncTabs(); };
    const tFrames = setT(mkEl("button", "nswap-st-tab"), ["🎞 Кадры", "🎞 Frames"]); tFrames.type = "button"; tFrames.onclick = () => { ST.tab = "frames"; stSyncTabs(); };
    const pvStat = mkEl("span", "nswap-st-stat"); ST.refs.pvStat = pvStat;
    ST.refs.tScene = tScene; ST.refs.tFrames = tFrames;
    tabs.append(tScene, tFrames, pvStat);
    const tabBody = mkEl("div", "nswap-st-tabbody"); ST.refs.tabBody = tabBody;
    const tools = mkEl("div", "nswap-st-tools");
    const movie = mkEl("div", "nswap-st-note"); ST.refs.movie = movie;
    if (ST.node.__nswapStale) movie.textContent = tr(["Есть правки. Обнови просмотр «После».","Edits pending. Refresh After."]);
    ST.refs.movieButtons = [["▶ Весь ролик · до", "▶ Full clip · before"], ["▶ Весь ролик · после", "▶ Full clip · after"], ["▶ Проверить концовку", "▶ Review ending"]].map((pair,i) => {
        const b = setT(mkEl("button","nswap-st-btn"), pair); b.type = "button";
        if (i === 2) b.title = tr(["Последние 4 секунды с правками. Видео остановится на последнем кадре.", "Watch the last 4 edited seconds and stop on the final frame."]);
        b.onclick = () => stWatchMovie(i === 0, i === 2); tools.append(b); return b;
    });
    const label = mkEl("label","nswap-st-note");
    const fast = ST.refs.fastMovie = mkEl("input");
    fast.type = "checkbox";
    fast.checked = ST.node.__nswapQuick ?? (ST.render.seconds > 15);
    fast.onchange = () => { ST.node.__nswapQuick = fast.checked; };
    label.append(fast, tr([" Быстрый просмотр всего ролика (до 640 px, без RAFT)", " Quick full clip preview (up to 640 px, no RAFT)"]));
    tools.append(label);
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
    if (ST.node.__nswapApproved || !ST.node.__nswapStale) ST.node.__nswapDraft?.();
    ST.node.__nswapApproved = null;
    ST.node.__nswapStale = true;
    if (ST.refs.movie) ST.refs.movie.textContent = tr(["Правки изменились. Обнови просмотр «После».", "Edits changed. Refresh After."]);
    ST.refs.movieButtons?.forEach(b => b.setAttribute("aria-pressed","false"));
    stRenderResult();
    stSaveNodeStateSoon();
    ST.pvDirty = true;
    if (ST.mode === "frame") {
        if (struct && ST.overlay) stRenderCardPanel();
        stLiveColor();
        stScheduleFrame();
    } else if (ST.mode === "wall") {
        if (ST.tab === "frames" && ST.overlay) stRenderTabBody();
        stSchedulePreview(struct ? 60 : 240);
    }
    if (struct && ST.overlay && ST.mode === "wall") stRenderPresets();
}

// ---------- открыть / закрыть / назад на стену ----------
async function openStudio(node, frameIndex) {
    if (!node) return;
    ensureStudioCss(); hookStudioOnce();
    if (ST.overlay && ST.node === node) { if (frameIndex != null && ST.render) stOpenFrame(frameIndex); return; }
    if (ST.overlay) closeStudio();
    const ov = mkEl("div", "nswap-st"); ov.tabIndex = -1;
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
    const loading = mkEl("div", "nswap-st-load"); loading.style.minHeight = "50vh";
    loading.append(mkEl("i", "nswap-st-spin"), setT(mkEl("span"), ["Заглядываю в память студии…", "Checking the studio memory…"]));
    ov.append(loading);
    let srv = null;
    try { srv = await stPost("/neron_h3swap/studio/state", {}); }
    catch (e) {
        if (ST.overlay !== ov) return;
        ov.innerHTML = "";
        const inn = mkEl("div", "nswap-st-in");
        inn.append(stTopBar(mkEl("div", "nswap-st-title", tr(["✨ Студия Neron H3 Swap", "✨ Neron H3 Swap Studio"]))));
        inn.append(mkEl("div", "nswap-st-err", e.message || String(e)));
        inn.append(stRetryRow(["↻ Повторить", "↻ Retry"], () => { closeStudio(); openStudio(node, frameIndex); }));
        ov.append(inn); return;
    }
    if (ST.overlay !== ov) return;
    stEnsureState(node, srv);
    const sr = srv.render;
    const mine = sr && String(sr.node) === String(node.id) ? sr : null;
    ST.render = mine;
    if (mine && node.__nswapApproved?.request === JSON.stringify(stRequest())) ST.result = node.__nswapApproved.result;
    if (node.__nswapRender) node.__nswapRender(mine || { thumbs: [] });
    try { ov.focus({ preventScroll: true }); } catch (_) {}
    if (frameIndex != null && ST.render) {
        ST.mode = "frame"; ST.frame = Math.max(0, Math.min(ST.render.n - 1, +frameIndex || 0));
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
    if (ST.render) ST.node.__nswapTime = ST.frame / ST.render.fps;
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
    if (ST.refs.badge) ST.refs.badge.textContent = tr([["ОРИГИНАЛ", "ДО / ПОСЛЕ", "РЕЗУЛЬТАТ"][mode], ["ORIGINAL","BEFORE / AFTER","RESULT"][mode]]);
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
    const tools = mkEl("div","nswap-st-tools");
    const button = (pair, fn, hint) => {
        const b = setT(mkEl("button","nswap-st-btn"),pair);
        b.title = tr(hint);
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
    button(["−","−"],()=>magnify(zoom/1.25),["Отдалить кадр","Zoom out"]); tools.append(pct);
    button(["+","+"],()=>magnify(zoom*1.25),["Приблизить кадр","Zoom in"]);
    button(["Показать целиком","Show full frame"],()=>{x=y=0; magnify(1);},
        ["Вернуть весь кадр в центр окна. Размер видео не изменится.","Center the entire frame without resizing the video."]);
    button(["Исходный размер","Actual size"],()=>magnify(1/fit()),
        ["Масштаб 100%. Если видна только часть кадра, перетащи его мышью.","View at 100%. Drag to see other parts of the frame."]);
    const hints = [
        ["Кадр до цветокоррекции. Правки сохранятся.","Show the unedited render without losing edits."],
        ["Перетащи линию: слева оригинал, справа результат.","Drag the line: original on the left, result on the right."],
        ["Показать весь кадр с правками.","Show the edited frame."]
    ];
    ST.refs.compare = [["Оригинал","Original"],["Сравнить до и после","Compare before and after"],["Результат","Result"]].map((pair,i) =>
        button(pair,()=>{ ST.showBefore=i===0; ST.split=i===2 ? 0 : 50; stApplySplit(); }, hints[i]));
    button(["⛶ На весь экран","⛶ Full screen"],async()=>{
        if (document.fullscreenElement === main) await document.exitFullscreen();
        else await main.requestFullscreen();
    },["Развернуть просмотр. Esc — выйти из полноэкранного режима.","Expand the viewer. Press Esc to exit full screen."]);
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
    const inner = mkEl("div", "nswap-st-in");
    const title = mkEl("div", "nswap-st-title"); ST.refs.title = title;
    const meta = mkEl("div", "nswap-st-meta"); ST.refs.fmeta = meta;
    inner.append(stTopBar(title, meta, ["← К обзору", "← Overview"]));
    const body = mkEl("div", "nswap-st-body");
    const main = mkEl("div", "nswap-st-main");
    const viewer = mkEl("div", "nswap-st-view");
    const cmp = mkEl("div", "nswap-st-cmp");
    const after = mkEl("img", "nswap-st-fafter"); after.alt = ""; after.draggable = false;
    const before = mkEl("img", "nswap-st-fbefore"); before.alt = ""; before.draggable = false;
    const line = mkEl("div", "nswap-st-line");
    const badge = mkEl("span", "nswap-st-vbadge");
    cmp.append(after, before, line, badge);
    viewer.append(cmp);
    ST.refs.cmp = cmp; ST.refs.before = before; ST.refs.after = after; ST.refs.badge = badge;
    stBindCmp(cmp,viewer,main);
    const scrubRow = mkEl("div", "nswap-st-scrub");
    const prev = mkEl("button", "nswap-st-btn sq", "◀"); prev.type = "button"; prev.title = tr(["Предыдущий кадр (←)", "Previous frame (←)"]); prev.onclick = () => stStepFrame(-1);
    const next = mkEl("button", "nswap-st-btn sq", "▶"); next.type = "button"; next.title = tr(["Следующий кадр (→)", "Next frame (→)"]); next.onclick = () => stStepFrame(1);
    const scrub = mkEl("input", "nswap-st-range"); scrub.type = "range"; scrub.min = 0; scrub.max = Math.max(0, ST.render.n - 1); scrub.step = 1; scrub.value = String(ST.frame);
    scrub.title = tr(["Перетащи, чтобы перелистнуть кадры", "Drag to scrub frames"]);
    const lab = mkEl("span", "nswap-st-meta"); lab.style.cssText = "flex:none;white-space:nowrap;min-width:118px;text-align:right;font-variant-numeric:tabular-nums";
    ST.refs.scrubLab = lab; ST.refs.scrub = scrub;
    scrub.oninput = () => {
        if (!ST.render) return;
        ST.frame = Math.max(0, Math.min(ST.render.n - 1, +scrub.value || 0));
        ST.frSeq++;
        ST.frameData = null;
        stFrameHeader();
        stRenderCardPanel();
        if (ST.refs.cmp) ST.refs.cmp.classList.add("busy");
        stScheduleFrame();
    };
    scrubRow.append(prev, scrub, next, lab);
    const stat = mkEl("div", "nswap-st-stat"); stat.style.marginLeft = "0"; stat.style.minHeight = "14px"; ST.refs.stat = stat;
    const foot = setT(mkEl("div", "nswap-st-foot"), ["← → — перелистывать кадры · Пробел — «до/после» · тяни шторку мышкой · Esc — назад к студии",
        "← → — step frames · Space — before/after · drag the curtain · Esc — back to the studio"]);
    main.append(viewer, scrubRow, stat, foot);
    body.append(main, stBuildFrameSide());
    inner.append(body);
    stFrameHeader();
    if (ST.frameData) stApplyFrameData(); else { cmp.classList.toggle("busy", !!ST.busyFr); stApplySplit(); }
    return inner;
}
// Estimate only the change since the displayed image. The decoded server image
// replaces this temporary filter, including when a slider returns to neutral.
function stLiveColor() {
    const { after, look } = ST.refs;
    const base = ST.frameData?.look;
    if (!after) return;
    let filter = "";
    if (base && look && ST.frameData.index === ST.frame) {
        if (look.brightness !== base.brightness) filter = `brightness(${look.brightness / base.brightness})`;
        if (look.saturation !== base.saturation && base.saturation > 0) {
            filter += ` saturate(${Math.min(4, look.saturation / base.saturation)})`;
        }
    }
    after.style.filter = filter;
}
async function stRefreshFrame(fast = false) {
    if (!ST.render || ST.mode !== "frame" || !ST.overlay) return;
    if (ST.frBusy) {
        ST.frAgain = fast ? "fast" : "full";
        return;
    }
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    const seq = ++ST.frSeq;
    ST.refs.lastFrameStart = performance.now();
    ST.frBusy = true; ST.busyFr = true; ST.frErr = "";
    if (!ST.frameData) ST.refs.cmp?.classList.add("busy");
    const want = ST.frame;
    const look = { ...ST.refs.look };
    const polish = ST.state.params.stabilize || ST.state.params.deflicker;
    let r = null, err = "";
    try {
        r = await stPost("/neron_h3swap/studio/frame", { ...stRequest(), i: want, fast: !!fast });
        if (seq === ST.frSeq && r.index === ST.frame) {
            // The server removes the previous JPEGs on the next request.
            await Promise.all([r.before, r.after].map(src => {
                const image = new Image();
                image.src = src;
                return image.decode();
            }));
            r.look = look;
            r.fast = !!r.fast && polish;
        }
    } catch (e) { r = null; err = e.message || String(e); }
    ST.frBusy = false;
    const alive = seq === ST.frSeq && ST.mode === "frame" && !!ST.overlay;
    if (alive) {
        if (err && !ST.frAgain && !ST.frTimer) {
            ST.busyFr = false;
            if (ST.refs.after) ST.refs.after.style.filter = "";
            if (ST.refs.cmp) ST.refs.cmp.classList.remove("busy");
            if (ST.refs.stat) { ST.refs.stat.className = "nswap-st-stat err"; ST.refs.stat.textContent = err; }
            return;
        }
        if (r && r.index === ST.frame && (fast || (!ST.frAgain && !ST.frTimer))) {
            ST.frameData = r;
            stApplyFrameData();
        }
    }
    const again = ST.frAgain; ST.frAgain = "";
    if (again && ST.render && ST.mode === "frame" && ST.overlay) {
        if (again === "fast") stScheduleFrame();
        else stRefreshFrame(false);
        return;
    }
    if (alive) {
        ST.busyFr = false;
        if (ST.refs.cmp) ST.refs.cmp.classList.remove("busy");
        // быстрый кадр показан сразу; через мгновение досчитаем полное качество (stabilize/deflicker/RAFT)
        if (fast && r?.fast && !ST.frTimer) stScheduleFrameFull(260);
    } else if (!ST.overlay || ST.mode !== "frame") {
        ST.busyFr = false;
    }
}
function stApplyFrameData() {
    const r = ST.frameData, R = ST.refs || {};
    if (!r || ST.mode !== "frame") return;
    if (R.before && r.before && R.before.getAttribute("src") !== r.before) R.before.src = r.before;
    if (R.after && r.after && R.after.getAttribute("src") !== r.after) R.after.src = r.after;
    stLiveColor();
    stApplySplit(); stFrameHeader();
    if (R.stat) {
        R.stat.className = "nswap-st-stat";
        R.stat.textContent = r.fast
            ? tr([`⚡ ${r.ms} мс · кадр ${r.index + 1} (быстрый просмотр, полировка досчитывается)`, `⚡ ${r.ms} ms · frame ${r.index + 1} (quick look, polish finishing)`])
            : tr([`обновлено за ${r.ms} мс · кадр ${r.index + 1}`, `updated in ${r.ms} ms · frame ${r.index + 1}`]);
    }
    if (R.cmp) R.cmp.classList.remove("busy");
}
function stScheduleFrame() {
    clearTimeout(ST.frFullTimer); ST.frFullTimer = 0;
    if (ST.frBusy) { ST.frAgain = "fast"; return; }
    if (ST.frTimer) return;
    // Limit request starts without postponing the next update on every input.
    const delay = 32 - (performance.now() - (ST.refs.lastFrameStart ?? -Infinity));
    if (delay <= 0) stRefreshFrame(true);
    else ST.frTimer = setTimeout(() => { ST.frTimer = 0; stRefreshFrame(true); }, delay);
}
function stScheduleFrameFull(delay) {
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
    if (ST.refs.scrub) ST.refs.scrub.value = String(ST.frame);
    stFrameHeader();
    stRenderCardPanel();
    stRefreshFrame();
}
// ---------- экран кадра: карточки настроек (как в Clarity, «с кадра N и дальше») ----------
function stBuildFrameSide() {
    const side = mkEl("div", "nswap-st-side");
    const box = mkEl("div", "nswap-st-box nswap-st-cards"); box.style.gap = "8px";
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
        box.append(setT(mkEl("div", "nswap-st-h"), ["🎴 Карточки кадров", "🎴 Frame cards"]));
        box.append(setT(mkEl("div", "nswap-st-note"), [
            "Clarity не установлен (нет пакета neron-h3-full-pipeline) — карточки и полировка недоступны. Можно листать кадры и сохранить ролик как есть.",
            "Clarity is not installed (no neron-h3-full-pipeline package) — frame cards and polishing are unavailable. You can still browse frames and save the clip as is."]));
        return;
    }
    const cards = ST.state.cards;
    const frame = ST.frame;
    const rows = stRows(cards);
    const gov = stGov(frame, rows);
    let card = cards[gov]?.f === frame ? cards[gov] : null;
    const blend = ST.state.params.blend;
    const grade = stGradeKeys(cards, ST.state.params, R.n);
    const eff = stLookAt(frame, stRows(grade.cards), grade.params.smooth);
    ST.refs.look = eff;
    const jump = mkEl("label", "nswap-st-jump");
    const number = mkEl("input", "nswap-st-inp");
    number.type = "number"; number.min = 1; number.max = R.n; number.step = 1;
    number.value = String(frame + 1);
    number.title = tr(["Введи номер кадра и нажми Enter", "Enter a frame number and press Enter"]);
    number.onchange = () => {
        const target = +number.value;
        if (!Number.isInteger(target) || target < 1 || target > R.n) number.value = String(frame + 1);
        else if (target !== frame + 1) stFrameMove(target - 1);
    };
    number.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); number.blur(); } };
    jump.append(tr(["Кадр", "Frame"]), number, tr([`из ${R.n}`, `of ${R.n}`]));
    box.append(jump, stChk(["Плавно между правками", "Blend between edits"], "blend",
        ["Для всего ролика. Каждый ползунок меняется независимо.", "Applies to the whole clip, independently for each slider."]),
        setT(mkEl("div", "nswap-st-note"), blend ? [
        "Задай значение на двух кадрах. Все кадры между ними изменятся плавно. ◇ закрепляет текущее значение без движения ползунка.",
        "Set a value on two frames to blend every frame in between. ◇ pins the current value without moving the slider."] : [
        "Выбери кадр и двигай ползунок. Значение действует с этого кадра и дальше, пока ты снова не изменишь этот же ползунок.",
        "Pick a frame and move a slider. Its value applies from this frame forward until the next change to that slider."]));
    const chips = mkEl("div", "nswap-st-chips");
    chips.style.maxHeight = "78px"; chips.style.overflowY = "auto";
    const status = mkEl("div", "nswap-st-note"); status.style.color = "#ffd693";
    const clear = setT(mkEl("button", "nswap-st-btn"), ["Убрать правки этого кадра", "Remove edits made here"]);
    clear.type = "button";
    clear.title = tr(["Убрать настройки только этой точки и пересчитать переходы.", "Remove this edit point and recalculate transitions."]);
    box.append(chips, status);
    function point(c) {
        const b = mkEl("button", "nswap-st-chip" + (c === card ? " on gov" : ""), `#${c.f + 1}`);
        b.type = "button";
        b.onclick = () => stFrameMove(c.f);
        b.onmouseenter = () => {
            b.title = ST_PKEYS.filter(([key]) => key in c.p).map(([key, pair]) => `${tr(pair)}: ${c.p[key].toFixed(2)}`).join(" · ") || tr(["Начало видео", "Start of video"]);
        };
        return b;
    }
    function revert(key) {
        if (!card || frame !== ST.frame || cards !== ST.state.cards) return;
        if (key) delete card.p[key]; else card.p = {};
        if (frame && !Object.keys(card.p).length) cards.splice(cards.indexOf(card), 1);
        stAfterChange(true);
    }
    clear.onclick = () => revert();
    for (const c of cards) if (c.f < R.n) chips.append(point(c));
    clear.disabled = !card || !Object.keys(card.p).length;
    const lastFrame = frame === R.n - 1;
    const singleFrame = tr([`Только кадр ${frame + 1} (${Math.round(1000 / R.fps)} мс). Чтобы изменить концовку, перейди назад к началу изменения цвета.`,
        `Only frame ${frame + 1} (${Math.round(1000 / R.fps)} ms). Step back to where the color shift starts to edit the ending.`]);
    status.textContent = blend ? tr(["Пример: задай яркость на кадрах 1 и 21. На кадре 11 будет среднее значение.", "Set brightness on frames 1 and 21. Frame 11 will have the midpoint value."]) :
        lastFrame ? singleFrame : tr([`Правки с кадра ${frame + 1}. Предыдущие кадры сохранят свой вид.`, `Editing from frame ${frame + 1}. Earlier frames stay unchanged.`]);
    const tips = {
        brightness: ["Осветлить или затемнить кадр.", "Lighten or darken the frame."],
        saturation: ["Изменить насыщенность цвета. На нуле кадр чёрно-белый.", "Adjust color intensity. Zero gives a monochrome frame."],
        highlights: ["Изменить самые светлые участки кадра.", "Adjust the brightest areas."],
        skin: ["Смягчить текстуру кожи.", "Soften skin texture."],
        sharpen: ["Сделать изображение чётче.", "Sharpen the image."],
        contrast: ["Усилить разницу между светлыми и тёмными участками.", "Increase the difference between lights and shadows."],
        details: ["Подчеркнуть мелкие детали и текстуру.", "Emphasize fine textures."],
        edge: ["Выделить контуры предметов.", "Enhance outlines."]
    };
    for (const [key, pair, min, max, step] of ST_PKEYS) {
        const row = mkEl("div", "nswap-st-srow");
        const lab = setT(mkEl("label"), pair); lab.title = tr(tips[key]);
        const inp = mkEl("input"); inp.type = "range"; inp.min = min; inp.max = max; inp.step = step;
        inp.value = String(eff[key]); inp.setAttribute("aria-label", tr(pair));
        const v = mkEl("span", "nswap-st-sv", eff[key].toFixed(2));
        const undo = mkEl("button", "nswap-st-revert", "↶");
        undo.type = "button";
        function updateButton() {
            const pinned = card?.p[key] != null;
            undo.disabled = !blend && !pinned;
            undo.textContent = pinned || !blend ? "↶" : "◇";
            undo.title = pinned ? tr([`Убрать правку «${pair[0]}» на этом кадре`, `Remove ${pair[1]} at this frame`]) :
                tr([`Закрепить «${pair[0]}» на этом кадре`, `Pin ${pair[1]} at this frame`]);
            undo.setAttribute("aria-label", undo.title);
        }
        updateButton();
        undo.onclick = () => card?.p[key] != null ? revert(key) : setValue(eff[key]);
        const prev = cards.findLast(c => c.f < frame && c.p[key] != null);
        const next = cards.find(c => c.f > frame && c.f < R.n && c.p[key] != null);
        const last = Math.min(next?.f ?? R.n, R.n);
        const path = [prev?.f, frame, next?.f].filter(f => f != null).map(f => f + 1).join(" → ");
        const scope = blend && (prev || next) ? tr([`${pair[0]}: плавно ${path}`, `${pair[1]}: blend ${path}`]) :
            lastFrame ? singleFrame : tr([`${pair[0]}: с кадра ${frame + 1} по ${last} (${stSec(last - frame, R.fps)} с)`, `${pair[1]}: frames ${frame + 1} through ${last} (${stSec(last - frame, R.fps)} s)`]);
        inp.title = `${lab.title} ${scope}`;
        inp.oninput = () => setValue(+inp.value);
        function setValue(value) {
            if (frame !== ST.frame || cards !== ST.state.cards) return;
            if (!card) {
                card = { f: frame, p: {} };
                cards.splice(gov + 1, 0, card);
                chips.insertBefore(point(card), chips.children[gov + 1] || null);
            }
            card.p[key] = value;
            eff[key] = card.p[key];
            v.textContent = card.p[key].toFixed(2);
            updateButton();
            status.textContent = scope;
            clear.disabled = false;
            if (ST.showBefore || ST.split === 100) {
                ST.showBefore = false; ST.split = 0; stApplySplit();
            }
            stAfterChange(false);
        }
        row.append(lab, inp, v, undo);
        box.append(row);
    }
    box.append(clear, setT(mkEl("div", "nswap-st-note"), [
        "Например, яркость с кадра 1 останется на всём видео. Добавь резкость на кадре 6 — она появится с шестого. ↶ убирает правку одного ползунка. «К обзору» → «Сохранить видео».",
        "Brightness set on frame 1 stays throughout. Sharpen on frame 6 to add sharpness from there. ↶ removes one slider edit. Overview → Save video."]));
}
// ---------- пустое состояние / запуск рендера из студии ----------
function stBuildEmpty() {
    const inner = mkEl("div", "nswap-st-in");
    const title = mkEl("div", "nswap-st-title", tr(["✨ Студия Neron H3 Swap", "✨ Neron H3 Swap Studio"]));
    inner.append(stTopBar(title));
    const box = mkEl("div", "nswap-st-empty");
    box.append(setT(mkEl("div", "nswap-st-empty-h"), ["В памяти пока нет готового ролика", "No finished clip in memory yet"]));
    box.append(setT(mkEl("div", "nswap-st-note"), [
        "Сгенерируй ролик в H3 Swap. Здесь появятся сравнение «до/после», карточки кадров и сохранение без повторной генерации. Студия хранит только последний ролик до перезапуска ComfyUI.",
        "Generate a clip in H3 Swap to compare frames, edit cards and save without running H3 again. Studio keeps the latest clip until ComfyUI restarts."]));
    if (ST.waitRender === true) {
        const w = mkEl("div", "nswap-st-wait");
        w.append(mkEl("i", "nswap-st-spin"), setT(mkEl("span"), [
            "Идёт генерация… ролик подхватится сам, как только будет готов. Можно закрыть студию — лента кадров появится в ноде.",
            "Generating… the clip will be picked up automatically once ready. You can close the studio — the frame strip will appear in the node."]));
        box.append(w);
    } else if (ST.waitRender === "err") {
        box.append(setT(mkEl("div", "nswap-st-err"), [
            "Не удалось поставить ролик в очередь из студии. Нажми ▶ Run в ComfyUI, затем «↻ Проверить».",
            "Could not queue the clip from the studio. Press ▶ Run in ComfyUI, then “↻ Check”."]));
    }
    const row = mkEl("div", "nswap-st-erow");
    const gen = setT(mkEl("button", "nswap-st-btn go"), ["▶ Сгенерировать ролик", "▶ Generate clip"]); gen.type = "button"; gen.disabled = ST.waitRender === true; gen.onclick = stStartGenerate;
    const chk = setT(mkEl("button", "nswap-st-btn"), ["↻ Проверить", "↻ Check"]); chk.type = "button";
    chk.onclick = async () => { chk.disabled = true; await studioRestore(ST.node, true); chk.disabled = false; };
    const x = setT(mkEl("button", "nswap-st-btn"), ["✕ Закрыть", "✕ Close"]); x.type = "button"; x.onclick = closeStudio;
    row.append(gen, chk, x);
    box.append(row);
    inner.append(box);
    return inner;
}
function stStartGenerate() {
    try {
        if (typeof app.queuePrompt !== "function") throw new Error("queuePrompt is unavailable");
        const p = app.queuePrompt(0, 1);
        if (p && p.catch) p.catch((e) => { console.warn("[Neron H3 Swap Studio] queuePrompt:", e); ST.waitRender = "err"; if (ST.mode === "wall" && !ST.render) stRebuild(); });
        ST.waitRender = true;
    } catch (e) { console.warn("[Neron H3 Swap Studio] queuePrompt:", e); ST.waitRender = "err"; }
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
    ST.mode = "wall"; ST.tab = "scene";
    stRebuild();
    stRefreshPreview();
}
async function studioRestore(node, force) {
    if (!node) return;
    try {
        const srv = await stPost("/neron_h3swap/studio/state", {});
        if (!srv || !srv.ok) return;
        if (ST.node === node) ST.srv = srv;
        const sr = srv.render;
        const mine = sr && String(sr.node) === String(node.id) ? sr : null;
        if (mine) {
            node.__nswapRender?.(mine);
            if (ST.overlay && ST.node === node && ST.render?.token !== mine.token) studioOnRender(mine);
        } else if (node.__nswapLastRender && node.__nswapLastRender.token) {
            node.__nswapRender?.({ thumbs: [] });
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
    if (textField || t?.matches?.("input[type=range]")) return;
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
    window.addEventListener("neron-h3swap-lang", () => { try { studioApplyLang(); } catch (e) { console.warn("[Neron H3 Swap Studio]", e); } });
    try {
        api.addEventListener("execution_error", () => {
            if (ST.overlay && ST.node && !ST.render && ST.waitRender) {
                ST.waitRender = false;
                if (ST.mode === "wall") stRebuild();
            }
        });
    } catch (_) {}
    try {
        api.addEventListener("neron_h3swap.render", (e) => {
            const meta = e.detail || {};
            for (const n of ST.liveNodes()) {
                try {
                    if (String(n.id) === String(meta.node)) n.__nswapRender?.(meta);
                    else if (n.__nswapLastRender && n.__nswapLastRender.token) n.__nswapRender?.({ thumbs: [] });
                } catch (_) {}
            }
            if (ST.overlay && ST.node) {
                if (String(ST.node.id) === String(meta.node)) {
                    try { studioOnRender(meta); } catch (err) { console.warn("[Neron H3 Swap Studio]", err); }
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

export function attachStudio(node, panel, fit, liveNodes) {
    ST.liveNodes = liveNodes;
    hookStudioOnce();
    // лента кадров в панели ноды: появляется, когда ролик лёг в память студии
    const strip = mkEl("div", "nswap-strip");
    const stripH = mkEl("div", "nswap-strip-h");
    const stripTitle = setT(mkEl("span"), ["✨ Студия · кадры в памяти — правь и сохраняй без перегенерации", "✨ Studio · clip in memory — edit & save without re-rendering"]);
    const stripOpen = mkEl("button"); stripOpen.type = "button"; setT(stripOpen, ["Открыть ✨", "Open ✨"]);
    stripOpen.onclick = () => openStudio(node);
    stripH.append(stripTitle, stripOpen);
    const stripRow = mkEl("div", "nswap-strip-row");
    strip.append(stripH, stripRow);
    node.__nswapRender = (meta) => {
        if (meta?.token !== node.__nswapLastRender?.token) {
            node.__nswapApproved = null;
            node.__nswapStale = false;
            node.__nswapMovies = {};
            node.__nswapTime = 0;
            node.__nswapDraft?.();
        }
        if (meta?.token && meta.token === node.__nswapLastRender?.token && node.__nswapLastRender.sampleCache && !meta.sampleCache) {
            meta.sampleCache = node.__nswapLastRender.sampleCache;
            meta.thumbs = node.__nswapLastRender.thumbs;
        }
        node.__nswapLastRender = meta || null;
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

    panel.append(strip);
    node.__swapRestore = () => studioRestore(node);
    node.__swapStudioLang = () => relabelTree(strip);
    node.__swapStudioRemove = () => {
        if (ST.node === node) closeStudio();
    };
    return () => openStudio(node);
}
