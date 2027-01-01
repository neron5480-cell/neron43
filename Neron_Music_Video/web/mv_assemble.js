// ============================================================================
//  🎞 Neron Music Video · Сборка клипа / Clip Assembly (M5–M6)
//  Отрендеренные сцены + звук утверждённой песни → клипы форматов через ffmpeg:
//  черновики (база формата) и финалы (RelayVSR ×2 / 2K-размер), перекадрирование
//  с фокусом сцены, Clarity-грейд, титры (название/исполнитель).
//  «⚙ Эксперт»: Clarity, титры, выбор форматов, готовность ffmpeg/шрифта, сброс.
// ============================================================================
import { T } from "./neron_common.js";
import {
    registerMVNode, MV_API, MV_ERRORS, mvPost, mvGet, mvError, gateChip, noteEl, el,
} from "./mvideo_core.js";

const TITLE_MODES = ["intro", "lower_third", "end"];

function pad2(n) { return (n < 10 ? "0" : "") + n; }
function fmtDur(sec) { const s = Math.max(0, Math.round(Number(sec) || 0)); return Math.floor(s / 60) + ":" + pad2(s % 60); }
function jobErrorText(j) {
    if (!j) return "";
    const k = j.error_key || "";
    const known = k && MV_ERRORS[k] ? T(MV_ERRORS[k][0], MV_ERRORS[k][1]) : "";
    const detail = j.error ? String(j.error) : "";
    let msg = known || detail || k || T("Задача не удалась.", "The job failed.");
    if (known && detail && detail !== known) msg += " — " + detail;
    return msg;
}
function stopKeys(node) {
    node.addEventListener("keydown", (e) => e.stopPropagation());
    return node;
}
function mkBtn(text, cls, title) {
    const b = el("button", "mv-btn" + (cls ? " " + cls : ""), text);
    b.type = "button";
    if (title) b.title = title;
    return b;
}
function titleModeLabel(m) {
    if (m === "lower_third") return T("плашка внизу (с 1.5 с)", "lower third (from 1.5 s)");
    if (m === "end") return T("в конце клипа", "at the clip end");
    return T("в начале клипа", "at the clip start");
}

registerMVNode("NeronMusicAssemble", {
    emoji: "🎞",
    titleRu: "Сборка клипа",
    titleEn: "Clip Assembly",
    outputs: {
        bus: ["шина проекта", "project bus"],
        video: ["финальный клип", "final clip"],
        path: ["путь к финальному клипу", "final clip path"],
    },
    chip: (pp) => {
        const r = gateChip(pp, "assemble");
        const sb = pp.storyboard || {};
        if (r && r[1] === "ok" && sb.stale) return [T("раскадровка устарела", "storyboard stale"), "warn"];
        const rd = pp.render || {};
        if (r && r[1] === "ok" && rd.error && !String(rd.error).startsWith("scene.")) return [T("сборка: ошибка", "assembly: error"), "bad"];
        return r;
    },
    helpRu: `<p><b>🎞 Сборка клипа</b> — последний этап. Он берёт отрендеренные сцены («🎥 Сцена») и звук утверждённой песни и собирает готовые клипы через ffmpeg:</p>
<ul>
<li><b>🎬 Черновики</b> — быстрые клипы в размере базы форматов: 16:9 1344×768, 9:16 768×1344, 1:1 1024×1024, 4:5 896×1120;</li>
<li><b>🏁 Финалы</b> — размеры после RelayVSR ×2: 2688×1536, 1536×2688, 2048×2048, 1792×2240. Если сцены отрендерены в HD (RelayVSR ×2 в «🎥 Сцене»), финал получает настоящий 2K; иначе — аккуратный Lanczos-апскейл (видно в карточке формата);</li>
<li><b>форматы</b> — основной рендер 16:9 перекадрируется под формат с учётом фокуса сцены; для форматов с адаптацией <code>regen</code> берутся их собственные рендеры сцен, если они есть;</li>
<li><b>✨ Студия (Clarity)</b> — большое окно с раскадровкой по всем кадрам: у каждого кадра свои яркость, контраст, насыщенность, резкость и гамма (как в Neron Clarity), плюс общий грейд для кадров без своих настроек. <b>Титры</b> — в «⚙ Эксперте».</li>
</ul>
<p><b>Как пользоваться.</b> 1) Убедитесь, что все сцены отрендерены. 2) «🎬 Собрать черновики» — быстро посмотреть сборку. 3) «🏁 Собрать финалы» — финальные клипы форматов. 4) Готовые файлы — в <code>render/draft/</code> и <code>render/final/</code>, превью — в карточках форматов. Кнопка в очереди ComfyUI (нода «Сборка») сама доснимает сцены и соберёт финалы.</p>`,
    helpEn: `<p><b>🎞 Clip Assembly</b> is the final step. It takes the rendered scenes (“🎥 Scene”) and the approved song audio and builds finished clips with ffmpeg:</p>
<ul>
<li><b>🎬 Drafts</b> — fast clips at the base size of each format: 16:9 1344×768, 9:16 768×1344, 1:1 1024×1024, 4:5 896×1120;</li>
<li><b>🏁 Finals</b> — sizes after RelayVSR ×2: 2688×1536, 1536×2688, 2048×2048, 1792×2240. If scenes were rendered in HD (RelayVSR ×2 in Scene), the final gets true 2K; otherwise a clean Lanczos upscale is used (shown in the format card);</li>
<li><b>formats</b> — the primary 16:9 render is reframed to each format using the scene focus; formats with <code>regen</code> adaptation use their own scene renders when available;</li>
<li><b>✨ Studio (Clarity)</b> — a big frame-storyboard window: every frame has its own brightness, contrast, saturation, sharpness and gamma (like Neron Clarity), plus a global grade for frames without custom settings. <b>Titles</b> — in Expert mode.</li>
</ul>
<p><b>How to use.</b> 1) Make sure every scene is rendered. 2) “🎬 Build drafts” for a quick preview. 3) “🏁 Build finals” for the final format clips. 4) Files are in <code>render/draft/</code> and <code>render/final/</code>, previews are in the format cards. The queued Assembly node renders missing scenes and builds finals automatically.</p>`,
    resetTitleRu: "Сбросить настройки панели сборки",
    resetTitleEn: "Reset assembly panel settings",

    body(ctx) {
        const st = ctx.state;
        if (!Array.isArray(st.asFormats)) st.asFormats = [];
        let info = null, infoLoading = false;
        let pack = null;
        let pp = ctx.project || null;
        let lastSlug = null;
        let applying = false, busy = false;
        let pollTimer = null, pollFails = 0;
        let cardSig = "";
        let setDirty = false;
        let armTimer = null, armKey = null;

        const curPack = () => pack || {};
        const curJob = () => curPack().job || null;
        const isRunning = () => { const j = curJob(); return !!j && (j.state === "running" || j.state === "queued"); };
        const songOk = () => !!(pp && pp.song && pp.song.status === "approved");
        const sbOk = () => !!(pp && pp.storyboard && pp.storyboard.status === "approved");
        const curFormats = () => Array.isArray(curPack().formats) ? curPack().formats : [];
        const curSettings = () => curPack().settings || {};
        const selectedFormats = () => {
            const en = curPack().enabled_formats || [];
            const sel = (st.asFormats || []).filter((f) => en.indexOf(f) >= 0);
            return sel.length ? sel : en;
        };

        // ---------- DOM ----------
        const gateEl = noteEl("");
        ctx.body.appendChild(gateEl);
        const staleEl = el("div", "mv-hint warn", "");
        staleEl.style.display = "none";
        ctx.body.appendChild(staleEl);

        const actRow = el("div", "mv-row");
        const draftBtn = mkBtn("🎬 " + T("Собрать черновики", "Build drafts"), "pri big");
        const finalBtn = mkBtn("🏁 " + T("Собрать финалы", "Build finals"), "ok big");
        const cancelBtn = mkBtn("⏹ " + T("Стоп", "Stop"), "danger", T("Остановить сборку", "Stop assembly"));
        actRow.append(draftBtn, finalBtn, cancelBtn);
        ctx.body.appendChild(actRow);

        const statsEl = el("div", "mv-hint", "");
        ctx.body.appendChild(statsEl);

        const progSec = el("div", "mv-sec");
        const bar = el("div", "mv-bar");
        const barI = el("i");
        bar.appendChild(barI);
        const progText = el("div", "mv-hint", "");
        progSec.append(bar, progText);
        ctx.body.appendChild(progSec);

        const fmtsEl = el("div", "mv-scenes");
        ctx.body.appendChild(fmtsEl);

        const nextEl = el("div", "mv-hint ok", "");
        nextEl.style.display = "none";
        ctx.body.appendChild(nextEl);

        // «⚙ Эксперт»
        const expBox = el("div", "mv-exp");
        const infoEl = el("div", "mv-hint", "");
        // ✨ Студия (Clarity): общий грейд + БОЛЬШОЕ ОКНО с раскадровкой по всем кадрам
        // (у каждого кадра/сцены свои ползунки, как в Neron Clarity — кадры / Frames).
        const clLabel = el("label", "mv-chk");
        const chkClarity = el("input");
        chkClarity.type = "checkbox";
        clLabel.title = T("✨ Clarity: общий грейд (яркость/контраст/насыщенность/резкость/гамма) при сборке клипа. Открой студию — большое окно с раскадровкой по всем кадрам, где можно настроить каждый кадр отдельно.", "✨ Clarity: global grade (brightness/contrast/saturation/sharpness/gamma) at clip assembly. Open Studio — a big frame storyboard window where every frame can be tuned individually.");
        clLabel.append(chkClarity, document.createTextNode("✨ " + T("Clarity: покадровая правка кадров при сборке", "Clarity: per-frame grade at assembly")));
        ctx.body.appendChild(clLabel);

        const studioOpenRow = el("div", "mv-row");
        const btnOpenStudio = mkBtn("🖼 " + T("Открыть студию (Clarity) — раскадровка кадров ▾", "Open Studio (Clarity) — frame storyboard ▾"), "pri",
            T("Большое окно с раскадровкой по всем кадрам: у каждого кадра свои яркость/контраст/насыщенность/резкость/гамма", "Big window with the storyboard of all frames: per-frame brightness/contrast/saturation/sharpness/gamma"));
        studioOpenRow.appendChild(btnOpenStudio);
        ctx.body.appendChild(studioOpenRow);

        const studioSummary = el("div", "mv-hint", "");
        ctx.body.appendChild(studioSummary);

        if (!document.getElementById("mv-st-style")) {
            const stCss = el("style");
            stCss.id = "mv-st-style";
            stCss.textContent = `
.mv-st-overlay{position:fixed;inset:0;z-index:99999;background:rgba(4,5,10,.72);display:flex;align-items:center;justify-content:center;padding:14px;box-sizing:border-box}
.mv-st-win{width:min(1520px,97vw);height:92vh;display:flex;flex-direction:column;gap:8px;background:#16171d;color:#e6e8ee;border:1px solid #4b3a85;border-radius:12px;padding:12px;box-shadow:0 18px 60px rgba(0,0,0,.6);box-sizing:border-box;font-family:inherit}
.mv-st-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-bottom:1px solid #2d2f3a;padding-bottom:8px}
.mv-st-title{font-weight:800;font-size:15px;color:#ffd166;letter-spacing:.2px}
.mv-st-global{display:flex;flex-direction:column;gap:4px;border:1px solid #3b2f66;border-radius:8px;padding:8px;background:#1b1c25;flex:none}
.mv-st-gfields{display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:4px 12px}
.mv-st-grid{flex:1 1 auto;min-height:0;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:10px;padding:2px 4px 8px 2px;align-content:start}
.mv-st-card{border:1px solid #343746;border-radius:9px;background:#1e2029;padding:8px;display:flex;flex-direction:column;gap:5px;min-width:0}
.mv-st-card.own{border-color:#7c5cd6;box-shadow:0 0 0 1px rgba(124,92,214,.35)}
.mv-st-thumb{width:100%;aspect-ratio:16/9;border-radius:6px;overflow:hidden;background:#0d0e14;display:flex;align-items:center;justify-content:center;border:1px solid #2c2f3b}
.mv-st-thumb img{width:100%;height:100%;object-fit:contain;display:block}
.mv-st-thumb span{color:#6c7183;font-size:11px}
.mv-st-card-h{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.mv-st-card-h b{font-size:12px;color:#f0d488}
.mv-st-card-h .mv-hint{font-size:10px;margin:0}
.mv-st-pill{font-size:10px;font-weight:700;border-radius:10px;padding:1px 7px;border:1px solid #343746;color:#9aa0ae;flex:none}
.mv-st-card.own .mv-st-pill{color:#d7c6ff;border-color:#7c5cd6;background:#2a2142}
.mv-st-f{display:flex;align-items:center;gap:5px;min-width:0}
.mv-st-f .mv-lbl{font-size:9.5px;min-width:88px;flex:none;color:#aeb3c2}
.mv-st-f input[type=range]{flex:1;min-width:50px;height:14px;accent-color:#7c5cd6}
.mv-st-f input[type=text]{width:52px;flex:none;font-size:10px;padding:1px 4px;background:#12131a;color:#e6e8ee;border:1px solid #343746;border-radius:4px}
.mv-st-f input:disabled{opacity:.45}
.mv-st-card-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.mv-st-card-actions label{display:flex;align-items:center;gap:4px;font-size:10.5px;color:#cfd2d8;cursor:pointer}
.mv-st-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border-top:1px solid #2d2f3a;padding-top:8px;flex:none}
`;
            document.head.appendChild(stCss);
        }

        const STUDIO_DEF = { clarity_brightness: 0.01, clarity_contrast: 1.05, clarity_saturation: 1.06, clarity_sharpness: 0.45, clarity_gamma: 1.0 };
        const STUDIO_PRESETS = {
            natural: { clarity_brightness: 0.01, clarity_contrast: 1.05, clarity_saturation: 1.06, clarity_sharpness: 0.45, clarity_gamma: 1.0 },
            soft: { clarity_brightness: 0.02, clarity_contrast: 1.02, clarity_saturation: 1.02, clarity_sharpness: 0.20, clarity_gamma: 1.0 },
            vivid: { clarity_brightness: 0.03, clarity_contrast: 1.10, clarity_saturation: 1.18, clarity_sharpness: 0.60, clarity_gamma: 1.0 },
            cinematic: { clarity_brightness: 0.0, clarity_contrast: 1.12, clarity_saturation: 0.95, clarity_sharpness: 0.35, clarity_gamma: 0.98 },
        };
        const STUDIO_FIELDS = [
            { key: "clarity_brightness", lbl: T("ЯРКОСТЬ", "BRIGHTNESS"), min: -0.3, max: 0.3, step: 0.005 },
            { key: "clarity_contrast", lbl: T("КОНТРАСТ", "CONTRAST"), min: 0.5, max: 2.0, step: 0.01 },
            { key: "clarity_saturation", lbl: T("НАСЫЩЕННОСТЬ", "SATURATION"), min: 0, max: 2.0, step: 0.01 },
            { key: "clarity_sharpness", lbl: T("РЕЗКОСТЬ (UNSHARP)", "SHARPNESS (UNSHARP)"), min: 0, max: 2.0, step: 0.01 },
            { key: "clarity_gamma", lbl: T("ГАММА / СРЕДНИЕ ТОНА", "GAMMA / MIDTONES"), min: 0.5, max: 2.0, step: 0.01 },
        ];
        const studioCtl = {};
        let draftFrames = {};
        const modalOpen = () => stOverlay.style.display !== "none";
        const normFrames = (s) => {
            const out = {};
            const f = s && s.clarity_frames;
            if (f && typeof f === "object") {
                for (const [sid, ent] of Object.entries(f)) {
                    if (!ent || typeof ent !== "object" || ent.enabled === false) continue;
                    const v = {};
                    for (const fl of STUDIO_FIELDS) {
                        const n = Number(ent[fl.key]);
                        v[fl.key] = isFinite(n) ? Math.max(fl.min, Math.min(fl.max, n)) : STUDIO_DEF[fl.key];
                    }
                    out[String(sid)] = v;
                }
            }
            return out;
        };
        const studioVals = () => {
            const out = {};
            for (const f of STUDIO_FIELDS) {
                const v = Number(String(studioCtl[f.key].num.value || "").replace(",", "."));
                out[f.key] = isFinite(v) ? Math.max(f.min, Math.min(f.max, v)) : STUDIO_DEF[f.key];
            }
            return out;
        };
        const studioApply = (vals) => {
            for (const f of STUDIO_FIELDS) {
                const raw = vals && vals[f.key] != null ? Number(vals[f.key]) : STUDIO_DEF[f.key];
                const v = isFinite(raw) ? Math.max(f.min, Math.min(f.max, raw)) : STUDIO_DEF[f.key];
                studioCtl[f.key].range.value = String(v);
                studioCtl[f.key].num.value = String(v);
            }
        };
        const studioPresetMatch = (s) => {
            for (const [name, p] of Object.entries(STUDIO_PRESETS)) {
                let ok = true;
                for (const f of STUDIO_FIELDS) {
                    const v = s && s[f.key] != null ? Number(s[f.key]) : STUDIO_DEF[f.key];
                    if (!isFinite(v) || Math.abs(v - p[f.key]) > Math.max(0.003, Math.abs(p[f.key]) * 0.002)) { ok = false; break; }
                }
                if (ok) return name;
            }
            return "custom";
        };
        const collectFrames = () => {
            const out = {};
            for (const [sid, v] of Object.entries(draftFrames || {})) {
                const row = { enabled: true };
                for (const f of STUDIO_FIELDS) {
                    const n = Number(v && v[f.key]);
                    row[f.key] = isFinite(n) ? Math.max(f.min, Math.min(f.max, n)) : STUDIO_DEF[f.key];
                }
                out[sid] = row;
            }
            return out;
        };

        // ---------- большое окно студии ----------
        const stOverlay = el("div", "mv-st-overlay");
        stOverlay.style.display = "none";
        const stWin = el("div", "mv-st-win");
        const stModalHead = el("div", "mv-st-head");
        stModalHead.appendChild(el("span", "mv-st-title", "✨ " + T("СТУДИЯ CLARITY — РАСКАДРОВКА ПО КАДРАМ", "CLARITY STUDIO — FRAME STORYBOARD")));
        const stChip = el("span", "mv-hint", "");
        stModalHead.appendChild(stChip);
        stModalHead.appendChild(el("span", "mv-sp"));
        const btnStClose = mkBtn("✕ " + T("Закрыть", "Close"), "");
        stModalHead.appendChild(btnStClose);
        stWin.appendChild(stModalHead);

        const stGlobal = el("div", "mv-st-global");
        const gRow = el("div", "mv-row");
        gRow.appendChild(el("span", "mv-lbl", "🎛 " + T("ОБЩИЙ ГРЕЙД (БАЗА ДЛЯ КАДРОВ БЕЗ СВОИХ НАСТРОЕК)", "GLOBAL GRADE (BASE FOR FRAMES WITHOUT OWN SETTINGS)")));
        const selStudioPreset = el("select", "mv-sel sm");
        stopKeys(selStudioPreset);
        for (const [v, nm] of [["natural", T("Как было (Natural)", "Natural (default)")], ["soft", T("Мягче (Soft)", "Soft")], ["vivid", T("Ярче (Vivid)", "Vivid")], ["cinematic", T("Кино (Cinematic)", "Cinematic")], ["custom", T("Свои значения", "Custom")]]) {
            const o = el("option", "", nm); o.value = v; selStudioPreset.appendChild(o);
        }
        gRow.appendChild(selStudioPreset);
        const stReset = mkBtn("↺ " + T("Сброс (Natural)", "Reset (Natural)"), "", T("Вернуть общий грейд Natural: ярк +0.01, кон 1.05, нас 1.06, резк 0.45, гамма 1.0", "Reset global grade to Natural: brightness +0.01, contrast 1.05, saturation 1.06, sharpness 0.45, gamma 1.0"));
        gRow.appendChild(stReset);
        const btnAllGlobal = mkBtn("🎯 " + T("Применить общий ко всем кадрам", "Apply global to all frames"), "",
            T("Сбросить покадровые переопределения — все кадры будут использовать общий грейд", "Remove per-frame overrides — all frames will use the global grade"));
        gRow.appendChild(btnAllGlobal);
        const chkShowGlobal = el("label", "mv-chk");
        chkShowGlobal.style.fontSize = "10.5px";
        chkShowGlobal.style.marginLeft = "auto";
        const chkClarity2 = el("input");
        chkClarity2.type = "checkbox";
        chkShowGlobal.append(chkClarity2, document.createTextNode(T("Общий грейд включён", "Global grade enabled")));
        gRow.appendChild(chkShowGlobal);
        stGlobal.appendChild(gRow);
        const gFields = el("div", "mv-st-gfields");
        stGlobal.appendChild(gFields);
        for (const f of STUDIO_FIELDS) {
            const row = el("div", "mv-st-f");
            const lb = el("span", "mv-lbl", f.lbl);
            lb.style.minWidth = "118px";
            row.appendChild(lb);
            const rng = el("input", "mv-range");
            rng.type = "range"; rng.min = String(f.min); rng.max = String(f.max); rng.step = String(f.step);
            stopKeys(rng);
            const num = el("input", "mv-in sm");
            num.type = "text"; num.inputMode = "decimal";
            stopKeys(num);
            rng.addEventListener("input", () => { num.value = rng.value; if (selStudioPreset.value !== "custom") selStudioPreset.value = "custom"; setDirty = true; });
            rng.addEventListener("change", () => { try { renderStudioGrid(); } catch (e) { /* ок */ } updateStudioSummary(); });
            num.addEventListener("input", () => {
                const v = Number(String(num.value || "").replace(",", "."));
                if (isFinite(v)) rng.value = String(Math.max(f.min, Math.min(f.max, v)));
                if (selStudioPreset.value !== "custom") selStudioPreset.value = "custom";
                setDirty = true;
            });
            num.addEventListener("change", () => { try { renderStudioGrid(); } catch (e) { /* ок */ } updateStudioSummary(); });
            row.append(rng, num);
            gFields.appendChild(row);
            studioCtl[f.key] = { range: rng, num: num };
        }
        stWin.appendChild(stGlobal);

        const nav = el("div", "mv-st-head");
        const stride = el("select", "mv-sel sm");
        stride.appendChild(new Option(T("Сцены", "Scenes"), "0"));
        for (const n of [1, 2, 5, 10, 24]) stride.appendChild(new Option(T("Шаг: ", "Step: ") + n, String(n)));
        const back = mkBtn("◀", "");
        const ahead = mkBtn("▶", "");
        const jump = stopKeys(el("input", "mv-in num"));
        jump.type = "number"; jump.min = "1"; jump.style.width = "80px";
        const go = mkBtn(T("Перейти", "Go"), "");
        const smooth = el("input");
        smooth.type = "checkbox";
        const smoothLabel = el("label", "mv-chk");
        smoothLabel.append(smooth, document.createTextNode(T("Плавно между ключами", "Interpolate keys")));
        smoothLabel.title = T("Переход между отмеченными кадрами внутри сцены. Выкл. — править только отмеченные кадры.", "Interpolate within each scene. Off: edit only marked frames.");
        const preview = mkBtn(T("С коррекцией", "Graded"), "pri");
        const source = mkBtn(T("Оригинал", "Source"), "");
        const pageInfo = el("span", "mv-hint");
        nav.append(stride, back, el("span", "", "№"), jump, go, ahead, smoothLabel, source, preview, pageInfo);
        stWin.appendChild(nav);
        let pageStart = 0, pageRows = [], requestId = 0, graded = false;
        const totalFrames = () => Math.round((curPack().scenes?.at(-1)?.end || 0) * 24);
        const loadPage = async (start, corrected = graded) => {
            const seq = ++requestId;
            const slug = ctx.slug;
            const step = Number(stride.value);
            graded = corrected;
            pageStart = Math.min(Math.max(0, Math.floor(start) || 0), Math.max(0, totalFrames()-1));
            jump.value = String(pageStart+1);
            back.disabled = !step || !pageStart;
            ahead.disabled = !step || pageStart + 16*step >= totalFrames();
            source.disabled = preview.disabled = !step;
            pageRows = [];
            stGrid.scrollTop = 0;
            if (!step) {
                pageInfo.textContent = T("Ключевые картинки. Видео — после рендера сцен.", "Storyboard stills. Render scenes for video frames.");
                renderStudioGrid();
                return;
            }
            pageInfo.textContent = T("Читаю видео…", "Reading video…");
            stGrid.replaceChildren();
            try {
                const params = {slug, step, start:pageStart, preview:graded};
                if (graded) Object.assign(params, {clarity:chkClarity.checked, global:studioVals(),
                    clarity_frames:collectFrames(), interpolate:smooth.checked});
                const data = await mvPost(MV_API + "/assemble/clarity", params);
                if (!ctx.alive || ctx.slug !== slug || seq !== requestId) return;
                pageRows = data.frames;
                pageInfo.textContent = `${data.format} · ${graded ? T("С коррекцией", "Graded") : T("Оригинал", "Source")} · ${pageRows.length} / ${data.total}` +
                    (data.missing.length ? T(" · Нет рендера: ", " · Missing: ") + data.missing.join(", ") : "");
                renderStudioGrid();
            } catch (e) {
                if (seq === requestId) pageInfo.textContent = mvError(e);
            }
        };
        stride.onchange = () => loadPage(pageStart);
        back.onclick = () => loadPage(pageStart - 16*Number(stride.value));
        ahead.onclick = () => loadPage(pageStart + 16*Number(stride.value));
        go.onclick = () => { if (stride.value === "0") stride.value = "1"; loadPage(Number(jump.value)-1); };
        jump.onkeydown = e => { if (e.key === "Enter") go.click(); };
        source.onclick = () => loadPage(pageStart, false);
        preview.onclick = () => loadPage(pageStart, true);
        const stGrid = el("div", "mv-st-grid");
        stWin.appendChild(stGrid);

        const stFoot = el("div", "mv-st-foot");
        const stFootInfo = el("span", "mv-hint", T("Шаг меняет только просмотр. № кадра — с 1. «С коррекцией» обновляет превью. Сохраните настройки и пересоберите клип.", "Step affects browsing only. Frame numbers start at 1. Click Graded to refresh, then save and rebuild."));
        const btnStClose2 = mkBtn("✕ " + T("Закрыть", "Close"), "");
        const btnStSave = mkBtn("💾 " + T("Сохранить настройки кадров", "Save frame settings"), "pri");
        stFoot.append(stFootInfo, el("span", "mv-sp"), btnStClose2, btnStSave);
        stWin.appendChild(stFoot);
        stOverlay.appendChild(stWin);
        document.body.appendChild(stOverlay);

        const frameTypeLabel = (tp) => {
            if (tp === "lipsync") return T("Липсинк", "Lip sync");
            if (tp === "sing") return T("Поёт", "Singing");
            return T("Сцена", "Scene");
        };
        const renderStudioGrid = () => {
            const all = curPack().scenes || [];
            const video = Number(stride.value) > 0;
            const scenes = video ? pageRows : all;
            const gv = studioVals();
            const enFormats = curPack().enabled_formats || [];
            const prim = curPack().primary_format || enFormats[0] || "16:9";
            stGrid.innerHTML = "";
            stChip.textContent = `🎬 ${video ? totalFrames() + T(" кадров", " frames") : all.length + T(" сцен", " scenes")} · ${T("правок", "edits")}: ${Object.keys(draftFrames).length}`;
            if (!scenes.length) {
                const emp = el("div", "mv-hint", T("В проекте пока нет раскадровки/кадров. Сначала придумай раскадровку в ноде «🎬 Раскадровка».", "No storyboard/frames in the project yet. Plan the storyboard in the “🎬 Storyboard” node first."));
                if (video) emp.textContent = T("В этом диапазоне нет готового видео H3. Отрендерите сцены или выберите «Сцены».", "No H3 video in this range. Render scenes or select Scenes.");
                emp.style.gridColumn = "1 / -1";
                stGrid.appendChild(emp);
                return;
            }
            const anchors = {};
            if (video && smooth.checked) {
                for (const id of Object.keys(draftFrames)) {
                    const [key, idx] = id.split("@");
                    if (idx !== undefined) (anchors[key] ||= []).push(Number(idx));
                }
                for (const list of Object.values(anchors)) list.sort((a,b) => a-b);
            }
            for (let i = 0; i < scenes.length; i++) {
                const sc = scenes[i];
                const sid = String(sc.id || ("s" + (i + 1)));
                const own = Object.prototype.hasOwnProperty.call(draftFrames, sid);
                let inherited = (video && draftFrames[sc.scene]) || gv;
                let between = false;
                if (video && !own && anchors[sc.scene]) {
                    const n = Number(sid.split("@")[1]), list = anchors[sc.scene];
                    const j = list.findIndex(v => v > n);
                    if (j > 0) {
                        const a = list[j-1], b = list[j], t = (n-a)/(b-a);
                        const left = draftFrames[`${sc.scene}@${a}`], right = draftFrames[`${sc.scene}@${b}`];
                        inherited = {};
                        for (const {key} of STUDIO_FIELDS) inherited[key] = Number((left[key]*(1-t) + right[key]*t).toFixed(3));
                        between = true;
                    }
                }
                const eff = own ? draftFrames[sid] : inherited;
                const card = el("div", "mv-st-card" + (own ? " own" : ""));
                const th = el("div", "mv-st-thumb");
                const frel = sc.frames ? (sc.frames[prim] || Object.values(sc.frames)[0] || "") : "";
                if (video || frel) {
                    const im = el("img");
                    im.loading = "lazy";
                    im.alt = sid;
                    im.src = video ? "data:image/jpeg;base64," + sc.jpeg : MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(frel);
                    th.appendChild(im);
                } else {
                    th.appendChild(el("span", "", T("нет кадра", "no frame")));
                }
                card.appendChild(th);
                const ch = el("div", "mv-st-card-h");
                ch.appendChild(el("b", "", video ? `#${sc.frame+1} · ${sc.scene}` : `#${i+1} · ${sid}`));
                ch.appendChild(el("span", "mv-hint", video ? `${fmtDur(Math.floor(sc.frame/24))}:${pad2(sc.frame%24)} · 24 fps` : `${fmtDur(sc.start)}–${fmtDur(sc.end)} · ${frameTypeLabel(sc.type)}${sc.title ? " · " + sc.title : ""}`));
                ch.appendChild(el("span", "mv-sp"));
                const pill = el("span", "mv-st-pill", own ? T("свои настройки", "custom") : T("базовый", "base"));
                if (between) pill.textContent = T("переход", "interpolated");
                ch.appendChild(pill);
                card.appendChild(ch);
                if (sc.text) {
                    const txt = el("div", "mv-hint", String(sc.text).replace(/\s+/g, " ").slice(0, 110));
                    txt.style.fontSize = "9.5px";
                    card.appendChild(txt);
                }
                const acts = el("div", "mv-st-card-actions");
                const lbl = el("label");
                const cb = el("input");
                cb.type = "checkbox";
                cb.checked = own;
                lbl.append(cb, document.createTextNode(video ? T("Свой грейд для кадра", "Custom frame grade") : T("Грейд всей сцены", "Scene grade")));
                const btnRst = mkBtn("↺ " + T("К общему", "To global"), "", T("Сбросить настройки этого кадра к общему грейду", "Reset this frame to the global grade"));
                btnRst.disabled = !own;
                acts.append(lbl, btnRst);
                card.appendChild(acts);
                const fieldRefs = {};
                for (const f of STUDIO_FIELDS) {
                    const row = el("div", "mv-st-f");
                    row.appendChild(el("span", "mv-lbl", f.lbl));
                    const rng = el("input");
                    rng.type = "range"; rng.min = String(f.min); rng.max = String(f.max); rng.step = String(f.step);
                    rng.value = String(eff[f.key]); rng.disabled = !own;
                    stopKeys(rng);
                    const num = el("input");
                    num.type = "text"; num.inputMode = "decimal";
                    num.value = String(eff[f.key]); num.disabled = !own;
                    stopKeys(num);
                    rng.addEventListener("input", () => {
                        if (!draftFrames[sid]) return;
                        num.value = rng.value;
                        draftFrames[sid][f.key] = Number(rng.value);
                        setDirty = true;
                    });
                    num.addEventListener("input", () => {
                        if (!draftFrames[sid]) return;
                        const v = Number(String(num.value || "").replace(",", "."));
                        if (isFinite(v)) {
                            const c = Math.max(f.min, Math.min(f.max, v));
                            rng.value = String(c);
                            draftFrames[sid][f.key] = c;
                        }
                        setDirty = true;
                    });
                    row.append(rng, num);
                    card.appendChild(row);
                    fieldRefs[f.key] = { range: rng, num: num };
                }
                const setCardOwn = (on) => {
                    if (on) {
                        draftFrames[sid] = {...inherited};
                        setDirty = true;
                    } else {
                        delete draftFrames[sid];
                        setDirty = true;
                    }
                    renderStudioGrid();
                    updateStudioSummary();
                };
                cb.addEventListener("change", () => setCardOwn(cb.checked));
                btnRst.addEventListener("click", () => setCardOwn(false));
                stGrid.appendChild(card);
            }
        };

        const updateStudioSummary = () => {
            if (!studioSummary) return;
            const n = Object.keys(collectFrames()).length;
            studioSummary.textContent = "✨ " + T("Clarity: ", "Clarity: ") + (chkClarity.checked ? T("общий грейд вкл", "global grade on") : T("общий грейд выкл", "global grade off")) +
                ` · ${T("индивидуальных правок", "custom edits")}: ${n}` +
                " · " + T("студия применяется при сборке клипа (ffmpeg eq+unsharp), кадры не перерисовываются.", "studio applies at clip assembly (ffmpeg eq+unsharp), frames are not re-rendered.");
        };
        const studioSyncVis = () => { updateStudioSummary(); };
        smooth.onchange = () => { setDirty = true; renderStudioGrid(); };
        stWin.addEventListener("change", e => {
            if (graded && e.target !== stride && e.target !== jump && stride.value !== "0")
                pageInfo.textContent = T("Правки изменены → нажмите «С коррекцией»", "Edits changed → click Graded");
        });

        selStudioPreset.addEventListener("change", () => {
            if (selStudioPreset.value !== "custom") {
                studioApply(STUDIO_PRESETS[selStudioPreset.value]);
                chkClarity.checked = true;
                setDirty = true;
                try { renderStudioGrid(); } catch (e) { /* ок */ }
                studioSyncVis();
            }
        });
        stReset.onclick = () => {
            selStudioPreset.value = "natural";
            studioApply(STUDIO_PRESETS.natural);
            chkClarity.checked = true;
            setDirty = true;
            try { renderStudioGrid(); } catch (e) { /* ок */ }
            studioSyncVis();
        };
        btnAllGlobal.onclick = () => {
            draftFrames = {};
            setDirty = true;
            renderStudioGrid();
            updateStudioSummary();
        };
        const syncClarity2 = () => { chkClarity2.checked = !!chkClarity.checked; };
        syncClarity2();
        chkClarity.addEventListener("change", () => { setDirty = true; syncClarity2(); try { renderStudioGrid(); } catch (e) { /* ок */ } studioSyncVis(); });
        chkClarity2.addEventListener("change", () => { chkClarity.checked = chkClarity2.checked; setDirty = true; try { renderStudioGrid(); } catch (e) { /* ок */ } studioSyncVis(); });
        const openStudio = () => {
            const s = curSettings();
            if (!setDirty) {
                chkClarity.checked = s.clarity !== false;
                syncClarity2();
                studioApply(s);
                selStudioPreset.value = studioPresetMatch(s);
                draftFrames = normFrames(s);
                smooth.checked = !!s.clarity_interpolate;
            }
            stride.value = curPack().scenes_stats?.scenes_rendered ? "5" : "0";
            jump.max = String(totalFrames());
            loadPage(0, false);
            updateStudioSummary();
            stOverlay.style.display = "flex";
        };
        const closeStudio = () => { requestId++; pageRows = []; stGrid.replaceChildren(); stOverlay.style.display = "none"; };
        btnOpenStudio.addEventListener("click", openStudio);
        btnStClose.addEventListener("click", closeStudio);
        btnStClose2.addEventListener("click", closeStudio);
        stOverlay.addEventListener("mousedown", (e) => { if (e.target === stOverlay) closeStudio(); });
        btnStSave.addEventListener("click", () => { try { saveStudio(); } catch (e) { /* ок */ } });
        studioSyncVis();

        const tLabel = el("label", "mv-chk");
        const chkTitles = el("input");
        chkTitles.type = "checkbox";
        tLabel.append(chkTitles, document.createTextNode(T("Титры: название и исполнитель", "Titles: song title and artist")));
        chkTitles.addEventListener("change", () => { setDirty = true; });
        expBox.appendChild(tLabel);

        const tRow1 = el("div", "mv-row");
        const inTitle = stopKeys(el("input", "mv-in"));
        inTitle.type = "text";
        inTitle.placeholder = T("название (пусто — из песни)", "title (empty — from the song)");
        inTitle.addEventListener("input", () => { setDirty = true; });
        const inArtist = stopKeys(el("input", "mv-in"));
        inArtist.type = "text";
        inArtist.placeholder = T("исполнитель", "artist");
        inArtist.addEventListener("input", () => { setDirty = true; });
        tRow1.append(inTitle, inArtist);
        expBox.appendChild(tRow1);

        const tRow2 = el("div", "mv-row");
        tRow2.appendChild(el("span", "mv-lbl", T("ТИТРЫ", "TITLES")));
        const selMode = el("select", "mv-sel sm");
        for (const m of TITLE_MODES) { const o = el("option", "", titleModeLabel(m)); o.value = m; selMode.appendChild(o); }
        stopKeys(selMode);
        selMode.addEventListener("change", () => { setDirty = true; });
        tRow2.appendChild(selMode);
        tRow2.appendChild(el("span", "mv-lbl", T("СЕК", "SEC")));
        const inSec = stopKeys(el("input", "mv-in sm"));
        inSec.type = "number"; inSec.step = "0.5"; inSec.min = "1"; inSec.max = "15";
        inSec.style.width = "70px";
        inSec.addEventListener("input", () => { setDirty = true; });
        tRow2.appendChild(inSec);
        const saveSetBtn = mkBtn("💾 " + T("Применить", "Apply"), "pri", T("Сохранить Clarity и титры (применяются при следующей сборке)", "Save Clarity and titles (used on the next assembly)"));
        tRow2.appendChild(saveSetBtn);
        expBox.appendChild(tRow2);

        const resetRow = el("div", "mv-row");
        const resetBtn = mkBtn("♻ " + T("Сбросить сборку", "Reset assembly"), "danger",
            T("Удалить собранные черновики и финалы (сцены остаются)", "Delete built drafts and finals (scenes stay)"));
        resetRow.appendChild(resetBtn);
        expBox.append(resetRow, infoEl);
        ctx.body.appendChild(expBox);

        // ---------- опрос ----------
        const stopPoll = () => { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };
        const disarm = () => {
            if (armTimer) { clearTimeout(armTimer); armTimer = null; }
            armKey = null;
            for (const b of [draftBtn, finalBtn, resetBtn]) b.classList.remove("danger");
        };
        const schedulePoll = (ms) => {
            stopPoll();
            const slug = ctx.slug;
            if (!slug) return;
            pollTimer = setTimeout(async () => {
                pollTimer = null;
                if (!ctx.alive || ctx.slug !== slug) return;
                let d = null;
                try { d = await mvGet(MV_API + "/assemble/status?slug=" + encodeURIComponent(slug)); } catch (e) { d = null; }
                if (!ctx.alive || ctx.slug !== slug) return;
                if (!d || !d.ok) { pollFails += 1; if (pollFails <= 8) schedulePoll(2500); return; }
                pollFails = 0;
                const prev = curJob();
                const prevState = prev ? prev.state : "";
                applyPack(d);
                refreshUI(true);
                const j = curJob();
                if (j && (j.state === "running" || j.state === "queued")) {
                    ctx.setStatus("⏳ " + T("Сборка клипа: ", "Clip assembly: ") + (j.done_count || 0) + "/" + (j.total || 0) +
                        (j.current ? " · " + j.current : "") + " · " + Math.round((Number(j.progress) || 0) * 100) + "%", "warn");
                    schedulePoll(1200);
                    return;
                }
                if (j && j.state === "done" && (prevState === "running" || prevState === "queued")) {
                    ctx.setStatus(j.quality === "draft" ? T("Черновики собраны ✓", "Drafts are built ✓") : T("Финалы собраны ✓", "Finals are built ✓"), "ok");
                } else if (j && j.state === "error" && (prevState === "running" || prevState === "queued")) {
                    ctx.setStatus(jobErrorText(j), "err");
                }
                if (j && (j.state === "done" || j.state === "error") && (prevState === "running" || prevState === "queued")) {
                    try { ctx.notifyProjectChanged(ctx.project || null, true); } catch (e) { /* ок */ }
                }
            }, ms);
        };

        const applyPack = (d) => {
            if (!d) return;
            const prevEn = (pack && Array.isArray(pack.enabled_formats)) ? pack.enabled_formats.slice() : [];
            pack = d;
            if (d.project) {
                applying = true;
                try { ctx.applyProject(d.project, false); } finally { applying = false; }
                pp = ctx.project || d.project;
            }
            // синхронизация галочек форматов с раскадровкой: новый включённый формат автоматически отмечается к сборке
            if (Array.isArray(d.enabled_formats)) {
                const newEn = d.enabled_formats;
                const added = newEn.filter((x) => prevEn.indexOf(x) < 0);
                if (prevEn.length && added.length) {
                    let cur = Array.isArray(st.asFormats) ? st.asFormats.filter((x) => newEn.indexOf(x) >= 0) : [];
                    if (!cur.length) cur = prevEn.filter((x) => newEn.indexOf(x) >= 0);
                    for (const x of added) if (cur.indexOf(x) < 0) cur.push(x);
                    st.asFormats = cur;
                    try { ctx.save(); } catch (e) { /* ок */ }
                } else if (Array.isArray(st.asFormats) && st.asFormats.length) {
                    const filtered = st.asFormats.filter((x) => newEn.indexOf(x) >= 0);
                    if (filtered.length !== st.asFormats.length) { st.asFormats = filtered; try { ctx.save(); } catch (e) { /* ок */ } }
                }
            }
        };
        const loadInfo = async () => {
            if (infoLoading) return;
            infoLoading = true;
            try { const d = await mvGet(MV_API + "/assemble/info"); if (ctx.alive) { info = d; refreshUI(); } }
            catch (e) { /* ок */ } finally { infoLoading = false; }
        };
        const loadState = async (slug) => {
            try {
                const d = await mvGet(MV_API + "/assemble/state?slug=" + encodeURIComponent(slug));
                if (!ctx.alive || ctx.slug !== slug) return;
                applyPack(d);
                refreshUI(true);
                if (isRunning()) { pollFails = 0; schedulePoll(700); }
            } catch (e) { if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err"); }
        };

        // ---------- действия ----------
        const act = async (fn) => {
            if (busy) return;
            busy = true; refreshUI();
            try { await fn(); }
            catch (e) { if (ctx.alive) ctx.setStatus(mvError(e), "err"); }
            finally { if (ctx.alive) { busy = false; refreshUI(); } }
        };
        const needReady = async () => {
            const p = await ctx.requireProject(false);
            if (!p) return null;
            if (!songOk()) {
                ctx.setStatus(T("Песня ещё не утверждена. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                    "The song is not approved yet. Complete the Song step and press \"Approve song\"."), "err");
                return null;
            }
            // Утверждение раскадровки для сборки не требуется — нужны готовые сцены (см. проверку ниже в панели).
            return p;
        };

        const runAssembly = (quality, force, formats) => act(async () => {
            const p = await needReady();
            if (!p) return;
            const body = { slug: ctx.slug, quality: quality, force: !!force };
            body.formats = Array.isArray(formats) && formats.length ? formats : selectedFormats();
            const d = await mvPost(MV_API + "/assemble/run", body);
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI(true);
            const j = curJob();
            if (j && (j.state === "running" || j.state === "queued")) {
                pollFails = 0;
                ctx.setStatus("⏳ " + T("Собираю клип через ffmpeg…", "Assembling the clip with ffmpeg…"), "warn");
                schedulePoll(800);
            } else if (d.unchanged) {
                ctx.setStatus(T("Выбранные клипы уже собраны — нажмите ещё раз для пересборки.", "The selected clips are already built — click again to rebuild."), "ok");
            }
        });

        const cancelJob = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/assemble/cancel", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d); refreshUI();
            ctx.setStatus(T("Останавливаю сборку…", "Stopping assembly…"), "warn");
            if (isRunning()) schedulePoll(500);
        });

        const saveSettings = () => act(async () => {
            if (!ctx.slug) return;
            const body = {
                slug: ctx.slug, clarity: !!chkClarity.checked,
                ...studioVals(),
                clarity_frames: collectFrames(),
                clarity_interpolate: smooth.checked,
                titles_enabled: !!chkTitles.checked,
                titles_mode: selMode.value, titles_text: inTitle.value, titles_artist: inArtist.value,
            };
            const sv = String(inSec.value).trim();
            if (sv !== "") body.titles_seconds = Number(sv);
            const d = await mvPost(MV_API + "/scene/settings", body);
            if (!ctx.alive || ctx.slug !== body.slug) return;
            setDirty = false;
            closeStudio();
            await loadState(ctx.slug);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("Настройки сборки сохранены (Clarity применится при следующей сборке).", "Assembly settings saved (Clarity applies on the next assembly)."), "ok");
        });
        const saveStudio = () => saveSettings();

        const resetAssembly = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/assemble/reset", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d); refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            ctx.setStatus(T("Сборка сброшена — черновики и финалы удалены.", "Assembly reset — drafts and finals removed."), "ok");
        });

        function renderCards(force) {
            const fmtsAll = curFormats();
            const enOrder = curPack().enabled_formats || [];
            const rank = (f) => {
                const i = enOrder.indexOf(f.id);
                if (f.enabled && i >= 0) return i;
                return 100 + fmtsAll.findIndex((x) => x.id === f.id);
            };
            // Включённые форматы (и основной первым) — сверху; выключенные — ниже.
            const fmts = fmtsAll.slice().sort((a, b) => rank(a) - rank(b));
            const sig = JSON.stringify([ctx.slug, fmts.map((f) => [f.id, f.enabled, f.adapt, f.draft_file, f.final_file, f.draft_exists,
                f.final_exists, f.missing_scenes, f.upscale, f.note, f.updated, f.parts]), (st.asFormats || []).slice(), curPack().board_revision, selectedFormats()]);
            if (!force && sig === cardSig) return;
            cardSig = sig;
            fmtsEl.innerHTML = "";
            if (!fmts.length) return;
            const running = isRunning();
            const sel = selectedFormats();
            const en = curPack().enabled_formats || [];
            for (const f of fmts) {
                const card = el("div", "mv-fmtcard" + (f.final_exists ? " done" : ""));
                const head = el("div", "mv-fmt-head");
                const chk = el("input");
                chk.type = "checkbox";
                chk.title = f.enabled ? T("Формат включён в раскадровке ✓; галочка = собирать его в общем пакете (можно снять для отдельной сборки)", "Format is enabled in the storyboard ✓; checkbox = include in batch assembly (uncheck to build it separately)") : T("Формат выключен в раскадровке", "Format is off in the storyboard");
                chk.disabled = !f.enabled;
                chk.checked = f.enabled && sel.indexOf(f.id) >= 0;
                chk.addEventListener("change", () => {
                    const cur = selectedFormats().slice();
                    const i = cur.indexOf(f.id);
                    if (chk.checked && i < 0) cur.push(f.id);
                    if (!chk.checked && i >= 0) cur.splice(i, 1);
                    st.asFormats = cur.filter((k) => en.indexOf(k) >= 0);
                    ctx.save();
                    refreshUI(true);
                });
                head.appendChild(chk);
                head.appendChild(el("span", "mv-fmt-name", f.id));
                head.appendChild(el("span", "mv-fmt-dims", `${f.base[0]}×${f.base[1]} → ${f.final[0]}×${f.final[1]}`));
                const tagTxt = f.adapt === "regen" ? T("regen", "regen") : T("reframe", "reframe");
                const tag = el("span", "mv-pill" + (f.enabled ? "" : " "), f.enabled ? tagTxt : T("выключен", "off"));
                if (!f.enabled) tag.title = T("Формат выключен в «⚙ Эксперте» раскадровки", "Format is off in Storyboard Expert mode");
                head.appendChild(tag);
                const stt = f.final_exists ? el("span", "mv-pill done", "🏁 " + T("финал ✓", "final ✓"))
                    : f.draft_exists ? el("span", "mv-pill run", "🎬 " + T("черновик ✓", "draft ✓"))
                        : el("span", "mv-pill", T("нет", "none"));
                head.appendChild(stt);
                if (f.final_exists) {
                    const up = el("span", "mv-hint", f.upscale === "relayvsr" ? "RelayVSR ×2" : T("Lanczos ×2 (HD-сцены не рендерились)", "Lanczos ×2 (scenes not rendered in HD)"));
                    up.title = f.upscale === "relayvsr" ? T("Финалы собраны из HD-сцен (RelayVSR ×2)", "Finals built from HD scenes (RelayVSR ×2)")
                        : T("Для настоящего RelayVSR ×2 включите HD в «🎥 Сцене» (Эксперт) и перерисуйте сцены", "Enable HD in Scene Expert mode and redraw scenes for true RelayVSR ×2");
                    head.appendChild(up);
                }
                card.appendChild(head);

                if (!f.enabled) {
                    card.appendChild(el("div", "mv-hint", T("Формат выключен в раскадровке (⚙ Эксперт → Форматы).", "Format is disabled in the storyboard (Expert → Formats).")));
                } else if ((f.missing_scenes || []).length) {
                    card.appendChild(el("div", "mv-hint warn", T("Не хватает сцен: ", "Missing scenes: ") + f.missing_scenes.join(", ") + T(" — отрендерите в «🎥 Сцена».", " — render them in “🎥 Scene”.")));
                } else {
                    const rows = el("div", "mv-row");
                    const dBtn = mkBtn(f.draft_exists ? "🔄 " + T("Пересобрать черновик", "Rebuild draft") : "🎬 " + T("Черновик", "Draft"), f.draft_exists ? "" : "pri",
                        T("Быстрый черновик в размере базы", "Fast draft at base size"));
                    dBtn.disabled = running || busy || !chk.checked;
                    dBtn.onclick = () => runAssembly("draft", !!f.draft_exists, [f.id]);
                    const fBtn = mkBtn(f.final_exists ? "🔄 " + T("Пересобрать финал", "Rebuild final") : "🏁 " + T("Финал", "Final"), f.final_exists ? "" : "ok",
                        T("Финальный клип в размере ×2", "Final clip at 2× size"));
                    fBtn.disabled = running || busy || !chk.checked;
                    fBtn.onclick = () => runAssembly("final", !!f.final_exists, [f.id]);
                    rows.append(dBtn, fBtn);
                    if (f.width && f.height) rows.appendChild(el("span", "mv-hint", `${f.width}×${f.height}` + (f.titles ? " · " + T("титры", "titles") : "") + (f.clarity ? " · ✨" : "")));
                    card.appendChild(rows);
                    if (!chk.checked) card.appendChild(el("div", "mv-hint", T("Не выбран для общей сборки (галочка слева).", "Not selected for batch assembly (checkbox on the left).")));
                    if (f.note) card.appendChild(el("div", "mv-hint warn", f.note));
                    const basePath = "output/Neron_Music_Video/" + ctx.slug + "/";
                    if (f.final_exists && f.final_file) card.appendChild(el("div", "mv-hint", "📁 " + T("Финал: ", "Final: ") + basePath + f.final_file + (f.width && f.height ? " · " + f.width + "×" + f.height : "")));
                    if (f.draft_exists && f.draft_file) card.appendChild(el("div", "mv-hint", "📁 " + T("Черновик: ", "Draft: ") + basePath + f.draft_file));
                    if (f.final_exists && f.final_file) {
                        const v = el("video", "mv-vid");
                        v.controls = true; v.preload = "metadata";
                        v.src = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(f.final_file) + "&t=" + Math.round(Number(f.updated) || 0);
                        v.title = "final · " + f.final_file;
                        card.appendChild(v);
                    } else if (f.draft_exists && f.draft_file) {
                        const v = el("video", "mv-vid sm");
                        v.controls = true; v.preload = "metadata";
                        v.src = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(f.draft_file) + "&t=" + Math.round(Number(f.updated) || 0);
                        v.title = "draft · " + f.draft_file;
                        card.appendChild(v);
                    }
                }
                fmtsEl.appendChild(card);
            }
        }

        function refreshUI(forceCards) {
            const j = curJob();
            const running = isRunning();
            const ok = songOk();
            const stt = curPack().scenes_stats || { scenes: 0, scenes_rendered: 0, missing: [] };
            const settings = curSettings();
            const fmts = curFormats();
            const en = curPack().enabled_formats || [];

            if (!pp) gateEl.textContent = T("Откройте проект в строке «ПРОЕКТ» или подключите шину от ноды «🎥 Сцена».",
                "Open a project in the PROJECT row or connect the bus from the Scene node.");
            else if (!ok) gateEl.textContent = T("⏳ Ждёт утверждения песни. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                "⏳ Waiting for song approval. Complete the Song step and press \"Approve song\".");
            else if ((stt.missing || []).length) gateEl.textContent = T(`Сцены отрендерены не все (${stt.scenes_rendered}/${stt.scenes}) — сначала «🎥 Сцена» → «▶ Отрендерить недостающие».`,
                `Not all scenes are rendered (${stt.scenes_rendered}/${stt.scenes}) — run “🎥 Scene” → “▶ Render missing” first.`);
            else gateEl.textContent = T("Песня и сцены готовы ✓. Соберите черновики для проверки и финалы включённых форматов.",
                "Song and scenes are ready ✓. Build drafts to check and finals for the enabled formats.");

            const staleShow = !!pp && ok && (curPack().renders_stale || curPack().storyboard_stale);
            staleEl.style.display = staleShow ? "" : "none";
            if (staleShow) staleEl.textContent = T("⚠ Раскадровка или сцены изменились после сборки/рендера — пересоберите клип (и при необходимости перерисуйте сцены в «🎥 Сцене»).",
                "⚠ The storyboard or scenes changed after rendering/assembly — rebuild the clip (and redraw scenes in Scene if needed).");

            const noScenes = !stt.scenes || (stt.missing || []).length > 0;
            const finalsDone = curPack().finals_done || 0;
            const finalsTotal = curPack().finals_total || en.length;
            const draftLabel = armKey === "draft" ? T("ТОЧНО ПЕРЕСОБРАТЬ ЧЕРНОВИКИ?", "REALLY REBUILD DRAFTS?")
                : running && j && j.quality === "draft" ? "🎬 " + T("Собираю черновики…", "Building drafts…")
                    : "🎬 " + T("Собрать черновики", "Build drafts");
            const finalLabel = armKey === "final" ? T("ТОЧНО ПЕРЕСОБРАТЬ ФИНАЛЫ?", "REALLY REBUILD FINALS?")
                : running && j && j.quality !== "draft" ? "🏁 " + T("Собираю финалы…", "Building finals…")
                    : "🏁 " + T("Собрать финалы", "Build finals");
            draftBtn.textContent = draftLabel;
            finalBtn.textContent = finalLabel;
            const canRun = !!(pp && ok) && !noScenes && !running && !busy && !!(info ? info.ffmpeg : true);
            draftBtn.disabled = !canRun;
            finalBtn.disabled = !canRun;
            draftBtn.title = noScenes ? T("Сначала отрендерите все сцены", "Render all scenes first")
                : T("Собрать черновики (базовые размеры) выбранных форматов; если уже собраны — два клика для пересборки", "Build drafts (base sizes) of selected formats; click twice to rebuild existing ones");
            finalBtn.title = noScenes ? T("Сначала отрендерите все сцены", "Render all scenes first")
                : T("Собрать финалы (×2 размеры) выбранных форматов; если уже собраны — два клика для пересборки", "Build finals (2× sizes) of selected formats; click twice to rebuild existing ones");
            cancelBtn.style.display = running ? "" : "none";
            cancelBtn.disabled = busy || !running;

            statsEl.textContent = stt.scenes
                ? T(`Сцены: ${stt.scenes_rendered}/${stt.scenes} · форматы: ${en.join(", ")} · финалы: ${finalsDone}/${finalsTotal} · черновики: ${curPack().drafts_done || 0}` +
                    (settings.clarity ? " · ✨ Clarity" : "") + (settings.titles_enabled ? " · " + T("титры", "titles") : ""),
                    `Scenes: ${stt.scenes_rendered}/${stt.scenes} · formats: ${en.join(", ")} · finals: ${finalsDone}/${finalsTotal} · drafts: ${curPack().drafts_done || 0}` +
                    (settings.clarity ? " · ✨ Clarity" : "") + (settings.titles_enabled ? " · titles" : ""))
                : "";

            progSec.style.display = (j && (running || j.state === "error")) ? "" : "none";
            if (j && progSec.style.display !== "none") {
                const pct = Math.max(0, Math.min(100, Math.round((Number(j.progress) || 0) * 100)));
                const failed = j.state === "error";
                barI.style.width = (failed ? 0 : pct) + "%";
                if (failed) { progText.textContent = "✕ " + jobErrorText(j); progText.style.color = "#ff9a9a"; }
                else {
                    progText.style.color = "";
                    progText.textContent = (j.quality === "draft" ? T("Черновик", "Draft") : T("Финал", "Final")) +
                        " · " + T(`формат ${j.done_count || 0} из ${j.total || 0}`, `format ${j.done_count || 0} of ${j.total || 0}`) +
                        (j.current ? " · " + j.current : "") + " · " + pct + "%" + (j.force ? T(" · заново", " · rebuild") : "");
                }
            }

            renderCards(!!forceCards);

            const allFinals = finalsTotal > 0 && finalsDone >= finalsTotal && !noScenes;
            nextEl.style.display = allFinals ? "" : "none";
            if (allFinals) nextEl.textContent = T("Финалы всех включённых форматов готовы ✓ — файлы в render/final/, превью выше. Можно скачать из папки проекта.",
                "Finals for all enabled formats are ready ✓ — files are in render/final/, previews above. Download them from the project folder.");
            if (!nextEl.textContent && fmts.length && finalsDone > 0 && finalsDone < finalsTotal) {
                nextEl.style.display = "";
                nextEl.textContent = T("Часть финалов готова — соберите оставшиеся форматы кнопкой «🏁 Собрать финалы».",
                    "Some finals are ready — build the remaining formats with “🏁 Build finals”.");
            }

            if (!setDirty) {
                chkClarity.checked = settings.clarity !== false;
                syncClarity2();
                for (const f of STUDIO_FIELDS) {
                    const raw = settings[f.key] != null ? Number(settings[f.key]) : STUDIO_DEF[f.key];
                    const v = isFinite(raw) ? Math.max(f.min, Math.min(f.max, raw)) : STUDIO_DEF[f.key];
                    if (document.activeElement !== studioCtl[f.key].range) studioCtl[f.key].range.value = String(v);
                    if (document.activeElement !== studioCtl[f.key].num) studioCtl[f.key].num.value = String(v);
                }
                selStudioPreset.value = studioPresetMatch(settings);
                if (!modalOpen()) {
                    draftFrames = normFrames(settings);
                    smooth.checked = !!settings.clarity_interpolate;
                }
            }
            studioSyncVis();
            expBox.style.display = ctx.state.expert ? "" : "none";
            if (ctx.state.expert) {
                if (info) {
                    infoEl.textContent = "ffmpeg " + (info.ffmpeg ? "✓" : "✗") + " · " + T("шрифт титров: ", "titles font: ") + (info.font || "—") +
                        " · " + T("Clarity: покадровая студия встроена", "Clarity: per-frame studio built-in");
                    infoEl.title = T("Сборка идёт локально через ffmpeg (imageio-ffmpeg из окружения ComfyUI)", "Assembly runs locally with ffmpeg (imageio-ffmpeg from ComfyUI)");
                } else infoEl.textContent = "";
                if (!setDirty) {
                    chkTitles.checked = !!settings.titles_enabled;
                    const pv = curPack().titles_preview || {};
                    if (document.activeElement !== inTitle) inTitle.value = settings.titles_text || "";
                    if (document.activeElement !== inArtist) inArtist.value = settings.titles_artist || "";
                    if (document.activeElement !== selMode) selMode.value = TITLE_MODES.indexOf(settings.titles_mode) >= 0 ? settings.titles_mode : "intro";
                    if (document.activeElement !== inSec) inSec.value = String(Number(settings.titles_seconds || 4));
                    inTitle.placeholder = T("название (пусто — «" + (pv.text || "из песни") + "»)", "title (empty — \"" + (pv.text || "from the song") + "\")");
                    inArtist.placeholder = pv.artist ? T("исполнитель (сейчас «" + pv.artist + "»)", "artist (now \"" + pv.artist + "\")") : T("исполнитель", "artist");
                }
                resetBtn.textContent = armKey === "reset" ? T("ТОЧНО СБРОСИТЬ?", "REALLY RESET?") : "♻ " + T("Сбросить сборку", "Reset assembly");
                resetBtn.disabled = !pp || running || busy || (!finalsDone && !(curPack().drafts_done || 0));
            }
            ctx.scheduleFit();
        }

        // ---------- обработчики ----------
        const armed = (key, fn) => {
            if (armKey !== key) {
                disarm(); armKey = key;
                armTimer = setTimeout(disarm, 2400);
                refreshUI();
                return;
            }
            disarm();
            fn();
        };
        draftBtn.addEventListener("click", () => {
            const anyDraft = curFormats().some((f) => f.enabled && (selectedFormats().indexOf(f.id) >= 0) && f.draft_exists);
            if (anyDraft) armed("draft", () => runAssembly("draft", true, null));
            else runAssembly("draft", false, null);
        });
        finalBtn.addEventListener("click", () => {
            const anyFinal = curFormats().some((f) => f.enabled && (selectedFormats().indexOf(f.id) >= 0) && f.final_exists);
            if (anyFinal) armed("final", () => runAssembly("final", true, null));
            else runAssembly("final", false, null);
        });
        cancelBtn.addEventListener("click", cancelJob);
        saveSetBtn.addEventListener("click", saveSettings);
        resetBtn.addEventListener("click", () => armed("reset", resetAssembly));

        const onProject = (p) => {
            if (applying) { pp = p; return; }
            if (!p || p.slug !== lastSlug) closeStudio();
            if (!p) {
                pp = null; pack = null; lastSlug = null; stopPoll(); disarm(); setDirty = false; cardSig = "";
                refreshUI(true); return;
            }
            pp = p;
            if (p.slug !== lastSlug) {
                lastSlug = p.slug; pack = null; stopPoll(); disarm(); setDirty = false; cardSig = "";
                refreshUI(true); loadState(p.slug); return;
            }
            loadState(p.slug);
        };
        const onReload = () => {
            lastSlug = null; pack = null; info = null; infoLoading = false; setDirty = false; cardSig = "";
            stopPoll(); disarm();
            refreshUI(true); loadInfo();
            if (pp && pp.slug) { lastSlug = pp.slug; loadState(pp.slug); }
        };

        refreshUI(true);
        loadInfo();
        if (pp && pp.slug) { lastSlug = pp.slug; loadState(pp.slug); }

        return {
            onProject,
            onReload,
            onExpert() { refreshUI(); },
            dispose() {
                stopPoll(); disarm();
                try { stOverlay.remove(); } catch (e) { /* ок */ }
            },
        };
    },
});
