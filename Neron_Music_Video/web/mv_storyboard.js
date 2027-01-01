// ============================================================================
//  🎬 Neron Music Video · Раскадровка / Storyboard (M3)
//  Утверждённая песня (+ разбор) → сцены по строкам и битам, типы
//  lipsync / sing / scene, камера, промпты ключевых кадров и движения (LLM
//  или шаблон) → ключевые кадры через Neron Image (Krea 2) по фото героя →
//  правка сцен (в т.ч. JSON) → «✅ Утвердить раскадровку» (гейт для «Сцены»).
//  «⚙ Эксперт»: стиль, seed, качество кадров, форматы (reframe / regen),
//  JSON, сброс, готовность LLM и Neron Image.
// ============================================================================
import { T } from "./neron_common.js";
import {
    registerMVNode, MV_API, MV_ERRORS, mvPost, mvGet, mvError, gateChip, noteEl, el,
    heroGraphState, heroGraphWarning, syncVisualInput,
} from "./mvideo_core.js";

const FORMAT_KEYS = ["16:9", "9:16", "1:1", "4:5"];
const QUALITIES = ["1K", "1.5K", "2K"];
const TYPE_KEYS = ["lipsync", "sing", "scene"];
const SHOT_KEYS = ["close_up", "medium", "wide"];
const FALLBACK_CAMERA = [
    { id: "static", ru: "Статичная камера (по умолчанию)", en: "Static camera (default)" },
    { id: "slow_push_in", ru: "Медленный наезд", en: "Slow push-in" },
    { id: "slow_pull_out", ru: "Медленный отъезд", en: "Slow pull-out" },
    { id: "pan_left", ru: "Панорама влево", en: "Pan left" },
    { id: "pan_right", ru: "Панорама вправо", en: "Pan right" },
    { id: "orbit_left", ru: "Облёт слева", en: "Orbit left" },
    { id: "orbit_right", ru: "Облёт справа", en: "Orbit right" },
];

function pad2(n) { return (n < 10 ? "0" : "") + n; }

function fmtDur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return Math.floor(s / 60) + ":" + pad2(s % 60);
}

function fmtClock(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m + ":" + (r < 10 ? "0" : "") + r.toFixed(1);
}

function typeLabel(t) {
    if (t === "lipsync") return T("💬 Липсинк", "💬 Lip-sync");
    if (t === "sing") return T("🎤 Поёт", "🎤 Singing");
    return T("🎬 Сцена", "🎬 Story");
}

function shotLabel(s) {
    if (s === "close_up") return T("крупный план", "close-up");
    if (s === "medium") return T("средний план", "medium");
    return T("общий план", "wide");
}

function adaptLabel(a) {
    return a === "regen" ? T("перерисовать", "redraw") : T("перекадрировать", "reframe");
}

function qualityLabel(q) {
    if (q === "2K") return T("💎 2K — максимум", "💎 2K — max");
    if (q === "1.5K") return T("🎯 1.5K — детальнее", "🎯 1.5K — more detail");
    return T("⚡ 1K — быстро", "⚡ 1K — fast");
}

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

registerMVNode("NeronMusicStoryboard", {
    emoji: "🎬",
    titleRu: "Раскадровка",
    titleEn: "Storyboard",
    outputs: {
        bus: ["шина проекта", "project bus"],
        frames: ["ключевой кадр", "key frame"],
        board: ["файл раскадровки", "storyboard file"],
    },
    chip: (pp) => {
        const r = gateChip(pp, "storyboard");
        const sb = pp.storyboard || {};
        if (r && r[1] === "ok" && sb.stale) return [T("раскадровка устарела", "storyboard stale"), "warn"];
        return r;
    },
    helpRu: `<p><b>🎬 Раскадровка</b> — третий этап. Он берёт утверждённую песню (и её разбор, если он готов) и придумывает клип:</p>
<ul>
<li><b>сцены</b> — границы по строкам текста с таймингами, паузам вокала и битам; каждая сцена получает тип:
<b>💬 липсинк</b> (крупный план героя, поёт в камеру — для ключевых строк и припевов), <b>🎤 поёт</b> (средний/общий план с героем) или <b>🎬 сцена</b> (сюжет или атмосфера; может быть без людей);</li>
<li><b>промпт кадра</b> (по-английски) и <b>движение</b> внутри плана; камера — из словаря (по умолчанию статичная, как в AutoPrompter);</li>
<li><b>Ключевые кадры</b>: активный LoadImage задаёт все кадры. Без фото используется описание. Если и оно пустое, оформление выбирает планировщик.</li>
<li>сцены можно <b>править</b> (поля, тайминг, разделить, удалить, JSON) и <b>утвердить</b>.</li>
</ul>
<p><b>Как пользоваться.</b> 1) «🎬 Придумать раскадровку» — локальный LLM (или шаблон, если LLM недоступен) придумает сцены. 2) Просмотрите и поправьте сцены. 3) «🖼 Нарисовать кадры» — Neron Image нарисует ключевые кадры (можно по одной сцене кнопкой «🖼»). 4) «✅ Утвердить раскадровку». Пока раскадровка не утверждена, «Сцена» и «Сборка клипа» не запустятся. Любая правка после утверждения (или смена описания клипа / песни / форматов) сбрасывает статус в черновик.</p>
<p>После изменения фото или стиля пересоздайте раскадровку. <b>⚙ Эксперт</b> — стиль, seed, качество, JSON, сброс и готовность движков.</p>`,
    helpEn: `<p><b>🎬 Storyboard</b> is the third step. It takes the approved song (and its analysis, if ready) and invents the clip:</p>
<ul>
<li><b>scenes</b> — cut on timed lyric lines, vocal pauses and beats; every scene gets a type: <b>💬 lip-sync</b> (hero close-up singing to camera — for hooks and key lines), <b>🎤 singing</b> (medium/wide shot with the hero) or <b>🎬 story</b> (story or atmosphere; may have no people);</li>
<li>an English <b>key-frame prompt</b> and <b>motion</b> inside the shot; camera from a fixed vocabulary (static by default, like AutoPrompter);</li>
<li>LoadImage supplies every key frame. Otherwise the planner uses the visual description, or invents a setting if none is provided.</li>
<li>scenes can be <b>edited</b> (fields, timing, split, delete, raw JSON) and <b>approved</b>.</li>
</ul>
<p><b>How to use.</b> 1) “🎬 Plan storyboard” — the local LLM (or the template if the LLM is unavailable) invents the scenes. 2) Review and adjust them. 3) “🖼 Draw key frames” — Neron Image paints the key frames (or one scene with its “🖼” button). 4) “✅ Approve storyboard”. Scene and Clip Assembly will not run until the storyboard is approved. Any edit after approval (or a change of the clip description / song / formats) resets the status to draft.</p>
<p>Re-plan after changing the photo or style. <b>⚙ Expert</b> — style, seed, quality, JSON, reset and engine readiness.</p>`,
    resetTitleRu: "Сбросить настройки панели раскадровки",
    resetTitleEn: "Reset storyboard panel settings",

    body(ctx) {
        const st = ctx.state;
        let info = null;
        let infoLoading = false;
        let pack = null;
        let pp = ctx.project || null;
        let board = null;
        let lastSlug = null;
        let applying = false;
        let busy = false;
        let pollTimer = null;
        let pollFails = 0;
        let editingId = null;
        let scenesSig = "";
        let jsonDirty = false;
        let setDirty = false;
        let fmtDirty = false;
        let armTimer = null;
        const armState = { plan: null, frames: null, reset: null };

        // ---------- вычисляемые ----------
        const curPack = () => pack || {};
        const curBoard = () => {
            const b = curPack().board || board;
            return b && typeof b === "object" ? b : { scenes: [], revision: 0, duration: 0 };
        };
        const curScenes = () => {
            const s = curBoard().scenes;
            return Array.isArray(s) ? s : [];
        };
        const curSb = () => curPack().storyboard || (pp && pp.storyboard) || {};
        const curJob = () => curPack().job || null;
        const isRunning = () => {
            const j = curJob();
            return !!j && (j.state === "running" || j.state === "queued");
        };
        const isStale = () => {
            const p = curPack();
            if (p.storyboard_stale != null) return !!p.storyboard_stale;
            return !!(curSb().stale);
        };
        const songOk = () => !!(pp && pp.song && pp.song.status === "approved");
        const stats = () => {
            const f = curPack().frame_stats;
            if (f && typeof f === "object") return f;
            const scenes = curScenes();
            const fmts = (curPack().enabled_formats || ["16:9"]);
            let done = 0, total = scenes.length * fmts.length, missing = [];
            for (const s of scenes) {
                const fr = s.frames || {};
                for (const fm of fmts) if (fr[fm]) done += 1;
                if (!fr[fmts[0]]) missing.push(s.id || "");
            }
            return { scenes: scenes.length, formats: fmts.length, frames_total: total, frames_done: done,
                missing_primary: missing, ready_to_approve: scenes.length > 0 && missing.length === 0,
                all_frames: scenes.length > 0 && done >= total };
        };
        const cameraList = () => {
            const c = curPack().camera || (info && info.camera);
            if (Array.isArray(c) && c.length) return c;
            return FALLBACK_CAMERA;
        };
        const camName = (id) => {
            const c = cameraList().find((x) => x.id === id);
            return c ? T(c.ru, c.en) : String(id || "static");
        };
        const enabledFormats = () => {
            const e = curPack().enabled_formats;
            return Array.isArray(e) && e.length ? e : ["16:9"];
        };
        const primaryFmt = () => curPack().primary_format || enabledFormats()[0] || "16:9";

        // ---------- DOM ----------
        const gateEl = noteEl("");
        ctx.body.appendChild(gateEl);

        const staleEl = el("div", "mv-hint warn", "");
        staleEl.style.display = "none";
        ctx.body.appendChild(staleEl);

        const heroWarnEl = el("div", "mv-hint warn", "");
        heroWarnEl.style.display = "none";
        ctx.body.appendChild(heroWarnEl);

        const actRow = el("div", "mv-row");
        const visualMode = el("select", "mv-sel sm");
        visualMode.append(new Option(T("Авто: одно лицо — вокал", "Auto: single face → vocals"), "auto"),
            new Option(T("Пение", "Singing"), "sing"), new Option(T("Без пения", "No singing"), "scene"));
        visualMode.value = st.visualMode || "auto";
        visualMode.onchange = () => { st.visualMode = visualMode.value; ctx.save(); };
        ctx.body.appendChild(visualMode);
        const planBtn = mkBtn("", "pri big", "");
        const framesBtn = mkBtn("", "ok big", "");
        const cancelBtn = mkBtn("⏹ " + T("Стоп", "Stop"), "danger", T("Остановить задачу", "Stop the job"));
        actRow.append(planBtn, framesBtn, cancelBtn);
        ctx.body.appendChild(actRow);

        const statsEl = el("div", "mv-hint", "");
        ctx.body.appendChild(statsEl);

        // прогресс
        const progSec = el("div", "mv-sec");
        const bar = el("div", "mv-bar");
        const barI = el("i");
        bar.appendChild(barI);
        const progText = el("div", "mv-hint", "");
        progSec.append(bar, progText);
        ctx.body.appendChild(progSec);

        // сцены
        const scenesEl = el("div", "mv-scenes");
        ctx.body.appendChild(scenesEl);

        // утверждение
        const approveRow = el("div", "mv-sec");
        const approveLine = el("div", "mv-row");
        const approveBtn = mkBtn("✅ " + T("Утвердить раскадровку", "Approve storyboard"), "ok big");
        approveLine.appendChild(approveBtn);
        const approveNote = el("div", "mv-hint", "");
        approveRow.append(approveLine, approveNote);
        ctx.body.appendChild(approveRow);

        const nextEl = el("div", "mv-hint ok", "");
        nextEl.style.display = "none";
        ctx.body.appendChild(nextEl);

        // «⚙ Эксперт»
        const expBox = el("div", "mv-exp");
        const infoEl = el("div", "mv-hint", "");
        // настройки: стиль, seed, качество
        const setRow = el("div", "mv-row");
        setRow.appendChild(el("span", "mv-lbl", T("СТИЛЬ", "STYLE")));
        const styleIn = stopKeys(el("input", "mv-in"));
        styleIn.type = "text";
        styleIn.placeholder = T("визуальный стиль клипа (English)", "visual style of the clip (English)");
        styleIn.title = T("Общий стиль всех кадров: свет, плёнка, цвет, настроение. Пишите по-английски.", "Shared look of all frames: light, film, colour, mood. Write in English.");
        styleIn.style.minWidth = "160px";
        styleIn.addEventListener("input", () => { setDirty = true; });
        setRow.appendChild(styleIn);
        setRow.appendChild(el("span", "mv-lbl", "SEED"));
        const seedIn = stopKeys(el("input", "mv-in sm"));
        seedIn.type = "text";
        seedIn.inputMode = "numeric";
        seedIn.style.width = "92px";
        seedIn.title = T("Зерно вариантов кадров: один seed + номер сцены = одинаковые кадры", "Frame variant seed: same seed + scene index = reproducible frames");
        seedIn.addEventListener("input", () => { setDirty = true; });
        setRow.appendChild(seedIn);
        const diceBtn = mkBtn("🎲", "", T("Случайный seed", "Random seed"));
        diceBtn.onclick = () => { seedIn.value = String(Math.floor(Math.random() * 999999999) + 1); setDirty = true; refreshUI(); };
        setRow.appendChild(diceBtn);
        setRow.appendChild(el("span", "mv-lbl", T("КАЧЕСТВО", "QUALITY")));
        const qualitySel = el("select", "mv-sel sm");
        for (const q of QUALITIES) {
            const o = el("option", "", qualityLabel(q));
            o.value = q;
            qualitySel.appendChild(o);
        }
        stopKeys(qualitySel);
        qualitySel.addEventListener("change", () => { setDirty = true; });
        setRow.appendChild(qualitySel);
        const saveSetBtn = mkBtn("💾 " + T("Применить", "Apply"), "pri", T("Сохранить стиль, seed и качество кадров", "Save style, seed and frame quality"));
        setRow.appendChild(saveSetBtn);
        expBox.appendChild(setRow);

        // форматы — всегда на виду (не в «Эксперте»): видно, в каких размерах будет клип
        const fmtSec = el("div", "mv-sec");
        const fmtHead = el("div", "mv-hint", T("Форматы клипа (основной — первый включённый; по умолчанию только 16:9): основной ключевой кадр рисуется, остальные перекадрируются из него. Перерисовка (regen) — только если выберешь сам. После смены форматов утверждение сбрасывается.",
            "Clip formats (the first enabled one is primary; only 16:9 by default): the primary key frame is generated, other formats are reframed from it. Redraw (regen) only if you choose it. Changing formats resets approval."));
        fmtSec.appendChild(fmtHead);
        const fmtWrap = el("div", "mv-cell");
        const fmtRows = {};
        for (const fk of FORMAT_KEYS) {
            const row = el("div", "mv-fmt-row");
            row.appendChild(el("span", "", fk));
            const chk = el("input");
            chk.type = "checkbox";
            chk.style.justifySelf = "start";
            chk.addEventListener("change", () => { fmtDirty = true; applyFormats(); });
            row.appendChild(chk);
            const sel = el("select", "mv-sel sm");
            for (const a of ["reframe", "regen"]) {
                const o = el("option", "", adaptLabel(a));
                o.value = a;
                sel.appendChild(o);
            }
            sel.addEventListener("change", () => { fmtDirty = true; applyFormats(); });
            row.appendChild(sel);
            fmtRows[fk] = { row, chk, sel };
            fmtWrap.appendChild(row);
        }
        const fmtBtnRow = el("div", "mv-row");
        const applyFmtBtn = mkBtn("💾 " + T("Применить форматы", "Apply formats"), "pri",
            T("Сохранить набор форматов и способ адаптации", "Save enabled formats and adaptation"));
        fmtBtnRow.appendChild(applyFmtBtn);
        fmtSec.append(fmtWrap, fmtBtnRow);
        ctx.body.appendChild(fmtSec);

        // JSON
        const jsonHead = el("div", "mv-hint", T("JSON раскадровки (эксперт): можно править сцены, промпты, тайминги и seed вручную. Тайминги выравниваются автоматически.",
            "Storyboard JSON (expert): edit scenes, prompts, timings and seed by hand. Timings are normalised automatically."));
        const jsonTa = stopKeys(el("textarea", "mv-ta xs mv-jpath"));
        jsonTa.rows = 9;
        jsonTa.spellcheck = false;
        jsonTa.addEventListener("input", () => { jsonDirty = true; });
        const jsonRow = el("div", "mv-row");
        const saveJsonBtn = mkBtn("💾 " + T("Сохранить JSON", "Save JSON"), "pri", T("Применить JSON и пересобрать раскадровку", "Apply JSON and rebuild the storyboard"));
        const reloadJsonBtn = mkBtn("↺ " + T("Взять из текущей", "Reload from current"), "", T("Забыть правки JSON и взять текущую раскадровку", "Discard JSON edits and load the current storyboard"));
        jsonRow.append(saveJsonBtn, reloadJsonBtn);
        expBox.append(jsonHead, jsonTa, jsonRow);

        const resetRow = el("div", "mv-row");
        const resetBtn = mkBtn("♻ " + T("Сбросить раскадровку", "Reset storyboard"), "danger",
            T("Удалить сцены и ключевые кадры, вернуть статус «черновик»", "Delete scenes and key frames, set the status back to draft"));
        resetRow.appendChild(resetBtn);
        expBox.append(resetRow, infoEl);
        ctx.body.appendChild(expBox);

        // ---------- армирование кнопок (два клика) ----------
        const disarm = (key) => {
            armState[key] = null;
            const btn = key === "plan" ? planBtn : key === "frames" ? framesBtn : resetBtn;
            if (key === "plan") btn.textContent = curScenes().length ? "🎬 " + T("Пересоздать раскадровку", "Re-plan storyboard") : "🎬 " + T("Придумать раскадровку", "Plan storyboard");
            else if (key === "frames") btn.textContent = framesBtnLabel();
            else btn.textContent = "♻ " + T("Сбросить раскадровку", "Reset storyboard");
            btn.classList.remove("danger");
        };
        const disarmAll = () => { for (const k of Object.keys(armState)) if (armState[k]) disarm(k); };
        const armedClick = (key, confirmText, fn) => {
            if (armState[key]) {
                disarm(key);
                fn();
                return;
            }
            armState[key] = setTimeout(() => disarm(key), 2400);
            const btn = key === "plan" ? planBtn : key === "frames" ? framesBtn : resetBtn;
            btn.textContent = confirmText;
            btn.classList.add("danger");
        };

        // ---------- опрос ----------
        const stopPoll = () => {
            if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
        };

        const schedulePoll = (ms) => {
            stopPoll();
            const slug = ctx.slug;
            if (!slug) return;
            pollTimer = setTimeout(async () => {
                pollTimer = null;
                if (!ctx.alive || ctx.slug !== slug) return;
                let d = null;
                try { d = await mvGet(MV_API + "/storyboard/status?slug=" + encodeURIComponent(slug)); }
                catch (e) { d = null; }
                if (!ctx.alive || ctx.slug !== slug) return;
                if (!d || !d.ok) {
                    pollFails += 1;
                    if (pollFails <= 8) schedulePoll(2500);
                    return;
                }
                pollFails = 0;
                const prevJob = curJob();
                const prevState = prevJob ? prevJob.state : "";
                const prevKind = prevJob ? prevJob.kind : "";
                applyPack(d);
                refreshUI();
                const j = curJob();
                if (j && (j.state === "running" || j.state === "queued")) {
                    if (j.kind === "frames") {
                        ctx.setStatus("⏳ " + T("Рисую кадры: ", "Drawing frames: ") + (j.done_count || 0) + "/" + (j.total || 0) +
                            (j.current ? " · " + j.current : "") + " · " + Math.round((Number(j.progress) || 0) * 100) + "%", "warn");
                    } else {
                        ctx.setStatus("⏳ " + T("Придумываю раскадровку… ", "Planning the storyboard… ") + Math.round((Number(j.progress) || 0) * 100) + "%", "warn");
                    }
                    schedulePoll(1100);
                    return;
                }
                if (j && j.state === "done" && (prevState === "running" || prevState === "queued")) {
                    if (j.result?.photo_frames) ctx.setStatus(T("Раскадровка и кадры из фото готовы ✓ Проверьте и утвердите.", "Storyboard and photo frames ready ✓ Review and approve."), "ok");
                    else if (prevKind === "frames") ctx.setStatus(T("Ключевые кадры готовы ✓", "Key frames are ready ✓"), "ok");
                    else ctx.setStatus(T("Раскадровка готова ✓ — проверьте сцены и нарисуйте кадры.", "Storyboard is ready ✓ — review the scenes and draw the frames."), "ok");
                    refreshUI();
                    try { ctx.notifyProjectChanged(ctx.project || null, false); } catch (e) { /* ок */ }
                } else if (j && j.state === "error" && (prevState === "running" || prevState === "queued")) {
                    ctx.setStatus(jobErrorText(j), "err");
                    refreshUI();
                    try { ctx.notifyProjectChanged(ctx.project || null, false); } catch (e) { /* ок */ }
                }
            }, ms);
        };

        const applyPack = (d) => {
            if (!d) return;
            pack = d;
            if (d.board) board = d.board;
            if (d.project) {
                applying = true;
                try { ctx.applyProject(d.project, false); } finally { applying = false; }
                pp = ctx.project || d.project;
            }
        };

        const loadInfo = async () => {
            if (infoLoading) return;
            infoLoading = true;
            try {
                const d = await mvGet(MV_API + "/storyboard/info");
                if (ctx.alive) { info = d; refreshUI(); }
            } catch (e) { /* сервер недоступен */ }
            finally { infoLoading = false; }
        };

        const loadState = async (slug) => {
            try {
                const d = await mvGet(MV_API + "/storyboard/state?slug=" + encodeURIComponent(slug));
                if (!ctx.alive || ctx.slug !== slug) return;
                applyPack(d);
                refreshUI(true);
                if (isRunning()) {
                    pollFails = 0;
                    schedulePoll(700);
                }
            } catch (e) {
                if (ctx.alive && ctx.slug === slug) ctx.setStatus(mvError(e), "err");
            }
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

        const needReady = async () => {
            const p = await ctx.requireProject(false);
            if (!p) return null;
            if (!songOk()) {
                ctx.setStatus(T("Песня ещё не утверждена. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                    "The song is not approved yet. Complete the Song step and press \"Approve song\"."), "err");
                return null;
            }
            return p;
        };

        const planStoryboard = (force) => act(async () => {
            const p = await needReady();
            if (!p) return;
            await syncVisualInput(ctx);
            const d = await mvPost(MV_API + "/storyboard/plan", { slug: ctx.slug, force: !!force, visual_mode: visualMode.value });
            if (!ctx.alive) return;
            applyPack(d);
            editingId = null;
            jsonDirty = false;
            refreshUI(true);
            const j = curJob();
            if (j && (j.state === "running" || j.state === "queued")) {
                pollFails = 0;
                ctx.setStatus("⏳ " + T("Придумываю раскадровку… это может занять до минуты.", "Planning the storyboard… this may take up to a minute."), "warn");
                schedulePoll(800);
            } else if (d.unchanged) {
                ctx.setStatus(T("Раскадровка уже есть — правьте сцены, рисуйте кадры или нажмите «Пересоздать».",
                    "A storyboard already exists — edit scenes, draw frames or press \"Re-plan\"."), "ok");
            }
        });

        const drawFrames = (sceneIds, force) => act(async () => {
            const p = await needReady();
            if (!p) return;
            await syncVisualInput(ctx);
            const body = { slug: ctx.slug, force: !!force };
            if (Array.isArray(sceneIds) && sceneIds.length) body.scene_ids = sceneIds;
            const d = await mvPost(MV_API + "/storyboard/frames", body);
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI(true);
            const j = curJob();
            if (j && (j.state === "running" || j.state === "queued")) {
                pollFails = 0;
                ctx.setStatus("⏳ " + T("Рисую ключевые кадры через Neron Image…", "Drawing key frames with Neron Image…"), "warn");
                schedulePoll(800);
            } else if (d.unchanged) {
                ctx.setStatus(T("Все нужные кадры уже готовы.", "All needed frames are ready."), "ok");
            }
        });

        const cancelJob = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/storyboard/cancel", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI();
            ctx.setStatus(T("Останавливаю задачу…", "Stopping the job…"), "warn");
            if (isRunning()) schedulePoll(500);
        });

        const approveBoard = () => act(async () => {
            const p = await needReady();
            if (!p) return;
            const d = await mvPost(MV_API + "/storyboard/approve", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            ctx.setStatus(T("Раскадровка утверждена ✓ Дальше — нода «🎥 Сцена».", "Storyboard approved ✓ Next — the Scene node."), "ok");
        });

        const resetBoard = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/storyboard/reset", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d);
            editingId = null;
            jsonDirty = false;
            fmtDirty = false;
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            ctx.setStatus(T("Раскадровка сброшена — сцены и кадры удалены.", "Storyboard reset — scenes and frames removed."), "ok");
        });

        const saveSettings = () => act(async () => {
            if (!ctx.slug) return;
            const body = { slug: ctx.slug, style: styleIn.value, frame_quality: qualitySel.value };
            if (String(seedIn.value).trim() !== "") body.seed = Number(String(seedIn.value).trim());
            const d = await mvPost(MV_API + "/storyboard/save", body);
            if (!ctx.alive) return;
            setDirty = false;
            jsonDirty = false;
            applyPack(d);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("Настройки раскадровки сохранены.", "Storyboard settings saved."), "ok");
        });

        const applyFormats = () => act(async () => {
            if (!ctx.slug) return;
            const formats = {};
            for (const fk of FORMAT_KEYS) {
                formats[fk] = { enabled: !!fmtRows[fk].chk.checked, adapt: fmtRows[fk].sel.value };
            }
            if (!Object.values(formats).some(f => f.enabled)) {
                ctx.setStatus(T("Выберите новый формат для сохранения.", "Select a format to save."), "warn");
                return;
            }
            const slug = ctx.slug;
            let d;
            try { d = await mvPost(MV_API + "/storyboard/formats", { slug, formats }); }
            finally { if (ctx.slug === slug) fmtDirty = false; }
            if (!ctx.alive || ctx.slug !== slug) return;
            applyPack(d);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("Форматы сохранены. Для новых форматов нарисуйте кадры.", "Formats saved. Draw frames for the new formats."), "ok");
        });

        const saveJson = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/storyboard/save", { slug: ctx.slug, board: jsonTa.value });
            if (!ctx.alive) return;
            jsonDirty = false;
            editingId = null;
            applyPack(d);
            refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("JSON раскадровки сохранён.", "Storyboard JSON saved."), "ok");
        });

        // ---------- отрисовка сцен ----------
        function framesBtnLabel() {
            if (pp?.hero?.image) return "🖼 " + (stats().all_frames
                ? T("Обновить кадры из фото", "Refresh photo frames")
                : T("Подготовить кадры из фото", "Prepare frames from photo"));
            const sc = curScenes();
            if (!sc.length) return "🖼 " + T("Нарисовать кадры", "Draw key frames");
            const st = stats();
            const missing = Math.max(0, (st.frames_total || 0) - (st.frames_done || 0));
            if (missing > 0) return "🖼 " + T("Нарисовать кадры (" + missing + ")", "Draw key frames (" + missing + ")");
            return "🖼 " + T("Перерисовать все кадры", "Redraw all frames");
        }

        function renderScenes(force) {
            const b = curBoard();
            const scenes = curScenes();
            if (editingId && !force) return;
            if (editingId && force && !scenes.some((s) => s.id === editingId)) editingId = null;
            const job0 = curJob();
            const framesActive0 = isRunning() && job0 && job0.kind === "frames";
            const doneIds0 = new Set(((job0 && job0.done_scene_ids) || []).map(String));
            const clearIds0 = [];
            if (framesActive0) for (const id of (job0.scene_ids || [])) if (!doneIds0.has(String(id))) clearIds0.push(String(id));
            const curSid0 = framesActive0 ? String(job0.scene_id || "") : "";
            const sig = JSON.stringify([ctx.slug, b.revision, b.style, b.seed, b.duration, scenes.length,
                curPack().frame_anchors || [],
                scenes.map((s) => [s.id, s.title, s.type, s.start, s.end, s.prompt, s.motion_prompt, s.text, s.hero_in_frame,
                    s.shot, s.camera, s.focus, s.frames, s.frame_error, s.frame_seeds]),
                framesActive0, clearIds0, curSid0]);
            if (!force && sig === scenesSig) return;
            scenesSig = sig;
            scenesEl.innerHTML = "";
            if (!scenes.length) {
                const empty = el("div", "mv-note", !pp
                    ? T("Откройте проект в строке «ПРОЕКТ» или подключите шину от предыдущей ноды.",
                        "Open a project in the PROJECT row or connect the bus from the previous node.")
                    : !songOk()
                        ? T("Ждёт утверждения песни: 🎵 Песня → «Принять песню».", "Waiting for song approval: 🎵 Song → Approve song.")
                        : T("Создайте раскадровку. Фото задаёт оформление всех сцен. Камера настраивается в «Песне».",
                            "Plan the storyboard. The photo defines all scenes. Choose camera settings in Song."));
                scenesEl.appendChild(empty);
                return;
            }
            const fmts = enabledFormats();
            const anchorsAll = Array.isArray(curPack().frame_anchors) ? curPack().frame_anchors : [];
            const sbStatus = (curSb().status || "draft");
            const running = isRunning();
            const job = curJob();
            const framesActive = running && job && job.kind === "frames";
            const doneIds = new Set(((job && job.done_scene_ids) || []).map(String));
            const clearIds = new Set();
            if (framesActive) for (const id of (job.scene_ids || [])) if (!doneIds.has(String(id))) clearIds.add(String(id));
            const currentSid = framesActive ? String(job.scene_id || "") : "";
            for (let i = 0; i < scenes.length; i++) {
                const s = scenes[i];
                const sid = String(s.id);
                const clearing = clearIds.has(sid);
                const currentNow = framesActive && currentSid === sid;
                const editing = editingId === s.id;
                const card = el("div", "mv-scene" + (sbStatus === "approved" && !clearing ? " approved" : "") + (editing ? " editing" : ""));
                // ---- шапка ----
                const head = el("div", "mv-scene-head");
                head.appendChild(el("span", "mv-scene-num", "#" + (i + 1)));
                head.appendChild(el("span", "mv-scene-time", fmtClock(s.start) + "–" + fmtClock(s.end)));
                head.appendChild(el("span", "mv-type " + (s.type || "scene"), typeLabel(s.type)));
                head.appendChild(el("span", "mv-scene-title", s.title || T("Сцена", "Scene")));
                for (const a of anchorsAll) {
                    if (!(a.t >= s.start - 0.001 && (a.t < s.end - 0.001 || i === scenes.length - 1))) continue;
                    const chip = el("span", "mv-pill", "🖼" + (a.no || "?") + " @" + fmtClock(a.t));
                    chip.title = (a.desc ? a.desc + "\n" : "") +
                        (a.source === "llm" ? T("время задано в описании клипа", "time set in the clip brief")
                            : T("равномерная раскладка", "even spacing"));
                    head.appendChild(chip);
                }
                const okPrimary = !clearing && !!((s.frames || {})[primaryFmt()]);
                const stChip = el("span", "mv-pill" + (clearing ? " run" : (s.frame_error ? " err" : okPrimary ? " done" : "")),
                    clearing ? "⏳" : (s.frame_error ? "✕" : (okPrimary ? "✓" : "·")));
                stChip.title = clearing ? (currentNow ? T("Кадр перерисовывается сейчас", "Key frame is being redrawn now") : T("Кадр в очереди на перерисовку", "Key frame is queued for redraw"))
                    : (s.frame_error ? T("Ошибка кадра: ", "Frame error: ") + s.frame_error : (okPrimary ? T("Ключевой кадр готов", "Key frame ready") : T("Кадра ещё нет", "No frame yet")));
                head.appendChild(stChip);
                card.appendChild(head);

                // ---- превью / поля ----
                const grid = el("div", "mv-scene-grid");
                const thumbs = el("div", "mv-thumbs");
                for (const fk of fmts) {
                    const rel = (s.frames || {})[fk] || "";
                    const th = el("div", "mv-thumb" + ((!clearing && s.frame_error && fk === primaryFmt()) ? " err" : ""));
                    if (clearing) {
                        th.appendChild(el("span", "ph", currentNow ? "⏳ …" : "⏳"));
                        th.appendChild(el("span", "fmt", fk));
                    } else if (rel) {
                        const img = el("img");
                        const url = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(rel) + "&t=" + (b.revision || 0);
                        img.src = url;
                        img.alt = fk;
                        img.title = T("Открыть кадр ", "Open frame ") + fk;
                        img.addEventListener("click", () => { try { window.open(MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(rel), "_blank"); } catch (e) { /* ок */ } });
                        th.append(img, el("span", "fmt", fk));
                    } else {
                        th.appendChild(el("span", "ph", (running && job && job.kind === "frames") ? "…" : T("нет кадра", "no frame")));
                        th.appendChild(el("span", "fmt", fk));
                    }
                    thumbs.appendChild(th);
                }
                grid.appendChild(thumbs);

                const main = el("div", "mv-scene-main");
                if (!editing) {
                    if (s.text) main.appendChild(el("div", "mv-scene-text", s.text));
                    main.appendChild(el("div", "mv-scene-prompt", s.prompt || ""));
                    if (s.motion_prompt || s.opening_pose) {
                        const details = el("details");
                        const source = ({vision:"Qwen Vision", text:"Qwen", supplement:T("ваш текст + детали", "your text + details"), strict:T("строго", "exact"), manual:T("вручную", "manual")})[s.motion_source];
                        details.appendChild(el("summary", "mv-hint", T("Движение", "Motion") + (source ? " · " + source : "")));
                        if (s.opening_pose) details.appendChild(el("div", "mv-hint", s.opening_pose));
                        details.appendChild(el("div", "mv-note", s.motion_prompt || ""));
                        details.ontoggle = () => ctx.scheduleFit();
                        main.appendChild(details);
                    }
                    const btns = el("div", "mv-row");
                    const editBtn = mkBtn("✎ " + T("Править", "Edit"), "", T("Редактировать сцену", "Edit the scene"));
                    editBtn.onclick = () => { editingId = s.id; refreshUI(true); };
                    const frameBtn = mkBtn(clearing ? (currentNow ? "⏳ " + T("Рисуется…", "Drawing…") : "⏳ " + T("В очереди…", "Queued…")) : "🖼 " + T("Кадр", "Frame"), "",
                        clearing ? T("Кадр перерисовывается — старый скрыт до готовности", "Key frame is being redrawn — old one hidden until ready")
                            : T("Перерисовать ключевой кадр этой сцены (все включённые форматы)", "Redraw this scene's key frame (all enabled formats)"));
                    frameBtn.disabled = !songOk() || running || busy;
                    frameBtn.onclick = () => drawFrames([s.id], true);
                    const splitBtn = mkBtn("✂", "", T("Разделить сцену пополам", "Split the scene in half"));
                    splitBtn.disabled = running || busy || (Number(s.end) - Number(s.start)) < 1.0;
                    splitBtn.onclick = () => act(async () => {
                        const d = await mvPost(MV_API + "/storyboard/scene/split", { slug: ctx.slug, scene_id: s.id });
                        if (!ctx.alive) return;
                        applyPack(d); editingId = null; jsonDirty = false; refreshUI(true);
                        try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
                        ctx.setStatus(T("Сцена разделена на две.", "The scene was split in two."), "ok");
                    });
                    let delArm = false, delTimer = null;
                    const delBtn = mkBtn("✕", "", T("Удалить сцену (нажать дважды)", "Delete the scene (click twice)"));
                    delBtn.disabled = running || busy;
                    delBtn.onclick = () => {
                        if (!delArm) {
                            delArm = true;
                            delBtn.textContent = T("Точно?", "Sure?");
                            delBtn.classList.add("danger");
                            delTimer = setTimeout(() => { delArm = false; delBtn.textContent = "✕"; delBtn.classList.remove("danger"); }, 2200);
                            return;
                        }
                        clearTimeout(delTimer);
                        delArm = false;
                        act(async () => {
                            const d = await mvPost(MV_API + "/storyboard/scene/delete", { slug: ctx.slug, scene_id: s.id });
                            if (!ctx.alive) return;
                            applyPack(d); editingId = null; jsonDirty = false; refreshUI(true);
                            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
                            ctx.setStatus(T("Сцена удалена.", "Scene deleted."), "ok");
                        });
                    };
                    btns.append(editBtn, frameBtn, splitBtn, delBtn);
                    main.appendChild(btns);
                } else {
                    main.classList.add("mv-grow");
                    const fields = el("div", "mv-scene-fields");
                    // строка 1: тип, план, камера, герой
                    const r1 = el("div", "mv-row");
                    const selType = el("select", "mv-sel sm");
                    for (const t of TYPE_KEYS) {
                        const o = el("option", "", typeLabel(t));
                        o.value = t;
                        selType.appendChild(o);
                    }
                    selType.value = TYPE_KEYS.indexOf(s.type) >= 0 ? s.type : "scene";
                    const selShot = el("select", "mv-sel sm");
                    for (const sh of SHOT_KEYS) {
                        const o = el("option", "", shotLabel(sh));
                        o.value = sh;
                        selShot.appendChild(o);
                    }
                    selShot.value = SHOT_KEYS.indexOf(s.shot) >= 0 ? s.shot : "medium";
                    selShot.disabled = pp?.settings?.camera?.mode === "manual";
                    const selCam = el("select", "mv-sel sm");
                    for (const c of cameraList()) {
                        const o = el("option", "", T(c.ru, c.en));
                        o.value = c.id;
                        selCam.appendChild(o);
                    }
                    if (![...selCam.options].some((o) => o.value === s.camera)) {
                        const o = el("option", "", String(s.camera || "static"));
                        o.value = s.camera || "static";
                        selCam.appendChild(o);
                    }
                    selCam.value = s.camera || "static";
                    selCam.disabled = pp?.settings?.camera?.mode === "manual";
                    selCam.title = selCam.disabled ? T("Камера задана в «Песне»", "Camera set in Song") : "";
                    const heroLabel = el("label", "mv-chk");
                    const chkHero = el("input");
                    chkHero.type = "checkbox";
                    chkHero.checked = !!s.hero_in_frame;
                    heroLabel.append(chkHero, document.createTextNode(T("Герой в кадре", "Hero in frame")));
                    selType.addEventListener("change", () => {
                        if (selType.value === "lipsync") {
                            chkHero.checked = true;
                        }
                    });
                    for (const n of [selType, selShot, selCam]) stopKeys(n);
                    r1.append(selType, selShot, selCam, heroLabel);
                    fields.appendChild(r1);
                    // строка 2: тайминг и название
                    const r2 = el("div", "mv-row");
                    r2.appendChild(el("span", "mv-lbl", T("С", "FROM")));
                    const inStart = stopKeys(el("input", "mv-in sm"));
                    inStart.type = "number"; inStart.step = "0.1"; inStart.min = "0";
                    inStart.value = Number(s.start || 0).toFixed(2);
                    r2.appendChild(inStart);
                    r2.appendChild(el("span", "mv-lbl", T("ДО", "TO")));
                    const inEnd = stopKeys(el("input", "mv-in sm"));
                    inEnd.type = "number"; inEnd.step = "0.1"; inEnd.min = "0";
                    inEnd.value = Number(s.end || 0).toFixed(2);
                    r2.appendChild(inEnd);
                    const inTitle = stopKeys(el("input", "mv-in sm"));
                    inTitle.type = "text";
                    inTitle.style.width = "auto";
                    inTitle.style.flex = "1 1 120px";
                    inTitle.placeholder = T("название сцены", "scene title");
                    inTitle.value = s.title || "";
                    r2.appendChild(inTitle);
                    fields.appendChild(r2);
                    // поля текста
                    const taText = stopKeys(el("textarea", "mv-ta xs"));
                    taText.rows = 2; taText.placeholder = T("строки песни в этой сцене", "song lines in this scene"); taText.value = s.text || "";
                    const taPrompt = stopKeys(el("textarea", "mv-ta xs"));
                    taPrompt.rows = 3; taPrompt.placeholder = T("промпт ключевого кадра (English)", "key-frame prompt (English)"); taPrompt.value = s.prompt || "";
                    const taMotion = stopKeys(el("textarea", "mv-ta xs"));
                    taMotion.rows = 4; taMotion.maxLength = 1800; taMotion.placeholder = T("Движение в кадре", "Subject motion"); taMotion.value = s.motion_prompt || "";
                    fields.append(taText, taPrompt, taMotion);
                    const er = el("div", "mv-row");
                    const saveBtn = mkBtn("💾 " + T("Сохранить сцену", "Save scene"), "pri");
                    saveBtn.disabled = running || busy;
                    saveBtn.onclick = () => act(async () => {
                        const patch = {
                            type: selType.value, shot: selShot.value, camera: selCam.value,
                            hero_in_frame: !!chkHero.checked, title: inTitle.value,
                            start: Number(inStart.value), end: Number(inEnd.value),
                            text: taText.value, prompt: taPrompt.value, motion_prompt: taMotion.value,
                        };
                        const d = await mvPost(MV_API + "/storyboard/scene", { slug: ctx.slug, scene_id: s.id, patch });
                        if (!ctx.alive) return;
                        applyPack(d);
                        editingId = null;
                        jsonDirty = false;
                        refreshUI(true);
                        try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
                        ctx.setStatus(T("Сцена сохранена. Если раскадровка была утверждена — статус сброшен в черновик.",
                            "Scene saved. If the storyboard was approved, it is back to draft."), "ok");
                    });
                    const cancelBtn2 = mkBtn(T("Отмена", "Cancel"), "");
                    cancelBtn2.onclick = () => { editingId = null; refreshUI(true); };
                    er.append(saveBtn, cancelBtn2);
                    const seeds = s.frame_seeds || {};
                    const seedTxt = Object.keys(seeds).length
                        ? Object.keys(seeds).map((k) => k + ": " + seeds[k]).join(" · ")
                        : T("seed кадра: ", "frame seed: ") + String(s.frame_seed || "—");
                    er.appendChild(el("span", "mv-hint", seedTxt));
                    fields.appendChild(er);
                    main.appendChild(fields);
                }
                grid.appendChild(main);
                card.appendChild(grid);
                scenesEl.appendChild(card);
            }
        }

        // ---------- общая отрисовка ----------
        function refreshUI(forceScenes) {
            try {
                const hw = heroGraphWarning(heroGraphState(ctx.node), !!(pp && (pp.hero || {}).image));
                heroWarnEl.textContent = hw || "";
                heroWarnEl.style.display = hw ? "" : "none";
            } catch (e) { /* ок */ }
            const sb = curSb();
            const j = curJob();
            const running = isRunning();
            const ok = songOk();
            const fcfg = pp?.settings?.formats || {};
            for (const fk of FORMAT_KEYS) {
                const {chk, sel} = fmtRows[fk];
                chk.disabled = sel.disabled = !pp || running || busy;
                if (!fmtDirty) {
                    chk.checked = !!fcfg[fk]?.enabled;
                    sel.value = fcfg[fk]?.adapt === "regen" ? "regen" : "reframe";
                }
            }
            applyFmtBtn.disabled = !pp || running || busy;
            fmtBtnRow.style.display = fmtDirty ? "" : "none";
            const sc = curScenes();
            const st = stats();
            const an = curPack().analysis || {};
            const approved = (sb.status || "draft") === "approved";

            // гейт / подсказка по разбору
            if (!pp) {
                gateEl.textContent = T("Откройте проект в строке «ПРОЕКТ» или подключите шину от ноды «🎵 Песня».",
                    "Open a project in the PROJECT row or connect the bus from the Song node.");
            } else if (!ok) {
                gateEl.textContent = T("⏳ Ждёт утверждения песни. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                    "⏳ Waiting for song approval. Complete the Song step and press \"Approve song\".");
            } else if (an.status === "done" && an.stale) {
                gateEl.textContent = T("⚠ Песня изменилась после разбора — границы сцен лучше пересчитать: 🔎 Разбор → «Разобрать заново».",
                    "⚠ The song changed after the analysis — scene timings are better recomputed: 🔎 Analysis → “Run analysis again”.");
            } else if (an.status === "done") {
                gateEl.textContent = T("Песня утверждена ✓, разбор готов ✓ — сцены лягут по строкам с таймингами, паузам и битам.",
                    "Song approved ✓, analysis ready ✓ — scenes cut on timed lines, pauses and beats.");
            } else {
                gateEl.textContent = T("Песня утверждена ✓. Разбор ещё не готов — сцены будут по битам или равномерно; для точных границ пройдите 🔎 Разбор.",
                    "Song approved ✓. Analysis is not ready — scenes will follow beats or be even; run 🔎 Analysis for exact boundaries.");
            }

            // устаревшая раскадровка
            const staleSb = !!pp && ok && sc.length > 0 && (isStale() || !!sb.stale);
            staleEl.style.display = staleSb ? "" : "none";
            if (staleSb) {
                staleEl.textContent = T("⚠ Песня или описание клипа изменились после создания раскадровки — лучше нажмите «🎬 Пересоздать раскадровку» (или поправьте сцены вручную).",
                    "⚠ The song or the clip description changed after the storyboard was made — press “🎬 Re-plan storyboard” (or adjust scenes by hand).");
            }

            // кнопки
            const jobKind = j ? j.kind : "";
            planBtn.textContent = armState.plan
                ? T("ТОЧНО ПЕРЕСОЗДАТЬ?", "REALLY RE-PLAN?")
                : running && jobKind === "plan"
                    ? "🎬 " + T("Планирую…", "Planning…")
                    : sc.length ? "🎬 " + T("Пересоздать раскадровку", "Re-plan storyboard") : "🎬 " + T("Создать раскадровку", "Plan storyboard");
            visualMode.disabled = running || busy;
            planBtn.disabled = !(pp && ok) || running || busy;
            planBtn.title = sc.length
                ? T("Заново построить тайминги и сцены (текущие сцены и кадры будут заменены)", "Rebuild timings and scenes (current scenes and frames will be replaced)")
                : T("Тайминг из песни, оформление из фото или описания", "Use song timing, photo or visual instructions");

            framesBtn.textContent = armState.frames
                ? T("ТОЧНО ПЕРЕРИСОВАТЬ ВСЁ?", "REALLY REDRAW ALL?")
                : running && jobKind === "frames"
                    ? "🖼 " + T("Рисую кадры…", "Drawing frames…")
                    : framesBtnLabel();
            const imgOk = !!pp?.hero?.image || !(info && info.image && !info.image.ok);
            framesBtn.disabled = !(pp && ok) || !sc.length || running || busy;
            framesBtn.title = pp?.hero?.image
                ? T("Кадры создаются вместе с планом. Здесь можно обновить их без изменения сцен.", "Photo frames are prepared with the plan. Refresh them here without changing scenes.")
                : !imgOk
                ? T("При запуске загрузятся недостающие модели Krea 2.", "Missing Krea 2 models will download on launch.")
                : T("Нарисовать недостающие ключевые кадры (Neron Image / Krea 2)", "Draw missing key frames (Neron Image / Krea 2)");
            cancelBtn.style.display = running ? "" : "none";
            cancelBtn.disabled = busy || !running;

            // статистика
            const fmtTxt = enabledFormats().join(", ");
            statsEl.textContent = sc.length
                ? T(`Сцен: ${sc.length} · кадров: ${st.frames_done}/${st.frames_total} (${fmtTxt}) · длительность ${fmtDur(curBoard().duration)}` + (sb.source ? ` · план: ${sb.source === "llm" ? "LLM" : sb.source === "template" ? "шаблон" : sb.source}` : ""),
                    `Scenes: ${sc.length} · frames: ${st.frames_done}/${st.frames_total} (${fmtTxt}) · duration ${fmtDur(curBoard().duration)}` + (sb.source ? ` · plan: ${sb.source}` : ""))
                : "";

            const anchorsPub = Array.isArray(curPack().frame_anchors) ? curPack().frame_anchors : [];
            if (anchorsPub.length) {
                statsEl.textContent += " · " + T("кадры: ", "frames: ") +
                    anchorsPub.map((a) => (a.no || "?") + "→" + fmtClock(a.t) + (a.source === "llm" ? "*" : "")).join(", ");
            }
            // прогресс
            if (curBoard().motion_warning) statsEl.textContent += " · " + curBoard().motion_warning;
            progSec.style.display = (j && (running || j.state === "error")) ? "" : "none";
            if (j && progSec.style.display !== "none") {
                const pct = Math.max(0, Math.min(100, Math.round((Number(j.progress) || 0) * 100)));
                const failed = j.state === "error";
                barI.style.width = (failed ? 0 : pct) + "%";
                if (failed) {
                    progText.textContent = "✕ " + jobErrorText(j);
                    progText.style.color = "#ff9a9a";
                } else {
                    progText.style.color = "";
                    if (j.kind === "frames") {
                        progText.textContent = T(`Кадр ${j.done_count || 0} из ${j.total || 0}`, `Frame ${j.done_count || 0} of ${j.total || 0}`) +
                            (j.current ? " · " + j.current : "") + " · " + pct + "%" + (j.force ? T(" · заново", " · full rerun") : "");
                    } else {
                        const stTxt = j.stage === "llm" ? T("LLM пишет сцены", "LLM writes scenes")
                            : j.stage === "motion" ? T("планирую движение", "planning motion") + ` · ${j.done_count || 0}/${j.total || 0}`
                            : j.stage === "anchors" ? T("раскладываю кадры по времени", "timing the reference frames")
                            : j.stage === "photo" ? T("готовлю кадры из фото", "preparing photo frames")
                            : j.stage === "scenes" ? T("сборка сцен", "assembling scenes")
                                : j.stage === "timing" ? T("тайминги", "timings") : (j.stage || "");
                        progText.textContent = T("Придумываю раскадровку: ", "Planning: ") + stTxt + " · " + pct + "%";
                    }
                }
            }

            // сцены
            renderScenes(!!forceScenes);

            // утверждение
            approveRow.style.display = (pp && ok && sc.length) ? "" : "none";
            approveBtn.disabled = running || busy || approved || !st.ready_to_approve;
            if (approved) {
                approveBtn.textContent = "✅ " + T("Раскадровка утверждена ✓", "Storyboard approved ✓");
                approveNote.textContent = T("Утверждена ✓. Дальше — нода «🎥 Сцена»: подключите шину от «🎬 Раскадровки».",
                    "Approved ✓. Next — the Scene node: connect the bus from the Storyboard node.");
                approveNote.className = "mv-hint ok";
            } else {
                approveBtn.textContent = "✅ " + T("Утвердить раскадровку", "Approve storyboard");
                if (!st.ready_to_approve) {
                    const miss = (st.missing_primary || []).length;
                    approveNote.textContent = T(`Чтобы утвердить, нарисуйте ключевые кадры основного формата (${primaryFmt()}) — не хватает у сцен: ${miss}.`,
                        `Draw the primary-format (${primaryFmt()}) key frames to approve — ${miss} scene(s) still missing.`);
                    approveNote.className = "mv-hint warn";
                } else if (st.frames_done < st.frames_total) {
                    approveNote.textContent = T("Все сцены с кадрами основного формата — можно утверждать (другие форматы можно дорисовать позже, но правка сбросит утверждение).",
                        "Every scene has a primary-format frame — you can approve (other formats can be drawn later, but edits reset approval).");
                    approveNote.className = "mv-hint";
                } else {
                    approveNote.textContent = T("Все ключевые кадры готовы — проверьте сцены и утвердите.", "All key frames are ready — review the scenes and approve.");
                    approveNote.className = "mv-hint ok";
                }
            }
            const showNext = !!pp && ok && approved && sc.length > 0;
            nextEl.style.display = showNext ? "" : "none";
            if (showNext) nextEl.textContent = T("Раскадровка утверждена ✓ — гейт для «🎥 Сцены» и «🎞 Сборки» открыт.",
                "Storyboard approved ✓ — the gate for Scene and Clip Assembly is open.");

            // эксперт
            expBox.style.display = ctx.state.expert ? "" : "none";
            if (ctx.state.expert) {
                resetBtn.textContent = armState.reset ? T("ТОЧНО СБРОСИТЬ?", "REALLY RESET?") : "♻ " + T("Сбросить раскадровку", "Reset storyboard");
                resetBtn.disabled = !pp || running || busy;
                // готовность
                if (info) {
                    const li = info.llm || {};
                    const im = info.image || {};
                    const llmTxt = "LLM " + (li.ready ? "✓ " + (li.model || "") : "✗ (" + T("шаблон", "template") + ")");
                    const imgTxt = "Neron Image " + (im.ok ? "✓ Krea 2" : "✗ (" + ((im.missing || []).join(", ") || "?") + ")");
                    const loraTxt = T("LoRA правки: ", "edit LoRA: ") + ((im.loras || []).length ? im.loras.join(", ") : "—");
                    infoEl.textContent = llmTxt + " · " + imgTxt + " · " + loraTxt;
                    infoEl.title = T("Готовность локальных движков раскадровки (LLM не обязателен — есть шаблон)", "Readiness of local storyboard engines (LLM is optional — a template exists)");
                } else {
                    infoEl.textContent = "";
                }
                // настройки
                const b = curBoard();
                if (!setDirty) {
                    if (document.activeElement !== styleIn) styleIn.value = b.style || "";
                    if (document.activeElement !== seedIn) seedIn.value = b.seed ? String(b.seed) : "";
                    const q = QUALITIES.indexOf(b.frame_quality) >= 0 ? b.frame_quality : "1K";
                    if (document.activeElement !== qualitySel) qualitySel.value = q;
                }
                // JSON
                if (!jsonDirty && document.activeElement !== jsonTa) {
                    try { jsonTa.value = JSON.stringify(curBoard(), null, 2); } catch (e) { jsonTa.value = ""; }
                }
            }
            ctx.scheduleFit();
        }

        // ---------- обработчики ----------
        planBtn.addEventListener("click", () => {
            if (curScenes().length) armedClick("plan", T("ТОЧНО ПЕРЕСОЗДАТЬ?", "REALLY RE-PLAN?"), () => planStoryboard(true));
            else planStoryboard(false);
        });
        framesBtn.addEventListener("click", () => {
            const st = stats();
            const missing = Math.max(0, (st.frames_total || 0) - (st.frames_done || 0));
            if (missing > 0) drawFrames(null, false);
            else armedClick("frames", T("ТОЧНО ПЕРЕРИСОВАТЬ ВСЁ?", "REALLY REDRAW ALL?"), () => drawFrames(null, true));
        });
        cancelBtn.addEventListener("click", cancelJob);
        approveBtn.addEventListener("click", approveBoard);
        saveSetBtn.addEventListener("click", saveSettings);
        applyFmtBtn.addEventListener("click", applyFormats);
        saveJsonBtn.addEventListener("click", saveJson);
        reloadJsonBtn.addEventListener("click", () => { jsonDirty = false; refreshUI(true); });
        resetBtn.addEventListener("click", () => {
            armedClick("reset", T("ТОЧНО СБРОСИТЬ?", "REALLY RESET?"), () => resetBoard());
        });

        // ---------- жизненный цикл ----------
        const onProject = (p) => {
            if (applying) { pp = p; return; }
            if (!p) {
                pp = null; pack = null; board = null; lastSlug = null; editingId = null;
                stopPoll(); disarmAll();
                jsonDirty = false; setDirty = false; fmtDirty = false; scenesSig = "";
                refreshUI(true);
                return;
            }
            pp = p;
            if (p.slug !== lastSlug) {
                lastSlug = p.slug;
                pack = null; board = null; editingId = null;
                jsonDirty = false; setDirty = false; fmtDirty = false; scenesSig = "";
                stopPoll(); disarmAll();
                refreshUI(true);
                loadState(p.slug);
                return;
            }
            // тот же проект обновлён извне — подтянуть состояние, если не редактируем
            if (!busy && !editingId && !jsonDirty) loadState(p.slug);
            else refreshUI();
        };

        const onReload = () => {
            lastSlug = null; pack = null; board = null; info = null; infoLoading = false;
            editingId = null; jsonDirty = false; setDirty = false; fmtDirty = false; scenesSig = "";
            stopPoll(); disarmAll();
            refreshUI(true);
            loadInfo();
            if (pp && pp.slug) { lastSlug = pp.slug; loadState(pp.slug); }
        };

        refreshUI(true);
        loadInfo();
        if (pp && pp.slug) {
            lastSlug = pp.slug;
            loadState(pp.slug);
        }

        return {
            onProject,
            onReload,
            onExpert() { refreshUI(); },
            dispose() {
                stopPoll();
                disarmAll();
            },
        };
    },
});
