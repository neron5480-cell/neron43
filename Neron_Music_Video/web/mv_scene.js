// ============================================================================
//  🎥 Neron Music Video · Сцена / Scene (M4)
//  Утверждённая раскадровка → рендер видео-черновиков сцен через ComfyUI:
//  липсинк — H3 Ref2VA (окно вокал-стема + ключевой кадр, статика),
//  поющие/сюжетные сцены — H3 fl2va / Fast / Cinema по ключевому кадру.
//  Прогресс по сценам и частям, превью видео, повторный рендер, «✨ Студия»
//  (Clarity-грейд при сборке), движок/HD/seed в «⚙ Эксперт».
// ============================================================================
import { T } from "./neron_common.js";
import { renderPhase } from "./mvideo_core.js";
import {
    registerMVNode, MV_API, MV_ERRORS, mvPost, mvGet, mvError, gateChip, noteEl, el,
} from "./mvideo_core.js";

const ENGINES = ["h3", "fast", "cinema"];
const H3_LABELS = {balance:"HD 8 + 3", clean:"HD 8 + 6", turbo:"Turbo"};

function pad2(n) { return (n < 10 ? "0" : "") + n; }
function fmtDur(sec) { const s = Math.max(0, Math.round(Number(sec) || 0)); return Math.floor(s / 60) + ":" + pad2(s % 60); }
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
function engineLabel(e) {
    if (e === "fast") return T("H3 Fast", "H3 Fast");
    if (e === "cinema") return T("H3 Cinema", "H3 Cinema");
    return "H3";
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

registerMVNode("NeronMusicScene", {
    emoji: "🎥",
    titleRu: "Сцена",
    titleEn: "Scene",
    outputs: {
        bus: ["шина проекта", "project bus"],
        video: ["видео сцены", "scene video"],
        path: ["путь к файлу сцены", "scene file path"],
    },
    chip: (pp) => {
        const r = gateChip(pp, "scene");
        const sb = pp.storyboard || {};
        if (r && r[1] === "ok" && sb.stale) return [T("раскадровка устарела", "storyboard stale"), "warn"];
        const rd = pp.render || {};
        if (r && r[1] === "ok" && rd.error) return [T("сцена: ошибка", "scene: error"), "bad"];
        return r;
    },
    helpRu: `<p><b>🎥 Сцена</b> — четвёртый этап. Он берёт <b>утверждённую раскадровку</b> и рендерит видео-черновик каждой сцены через ComfyUI:</p>
<ul>
<li><b>💬 липсинк</b> — H3 Ref2VA получает кадр, вокал из разбора и выбранную камеру. В клипе звучит ваша песня;</li>
<li><b>🎤 Поёт</b> — Ref2VA с вокалом и паузами. В эксперте Audio Guide дополнительно привязывает голос к началу видео. Сохраните настройки и перерисуйте нужную сцену. <b>🎬 Сцена</b> — H3, Fast или Cinema.</li>
<li>сцены длиннее 15 с автоматически режутся на части; результаты — в <code>render/scenes/&lt;формат&gt;/</code>, превью в карточках;</li>
<li><b>✨ Студия (Clarity)</b> — применяется в ноде «🎞 Сборка клипа»: галочка + раскрывающаяся панель (яркость/контраст/насыщенность/резкость/гамма).</li>
</ul>
<p><b>Как пользоваться.</b> 1) «▶ Отрендерить сцены» — H3 отрендерит недостающие (или «▶» у отдельной сцены). 2) Посмотрите превью, при желании перерисуйте сцену с другим seed. 3) Дальше — «🎞 Сборка клипа». Если раскадровка или песня меняются, рендеры помечаются устаревшими — перерисуйте нужные сцены.</p>
<p><b>Внимание:</b> H3 — тяжёлая модель: первая сцена грузится дольше, одна сцена 5–10 с рендерится несколько минут. Прогресс виден по частям; можно остановить кнопкой «⏹ Стоп».</p>`,
    helpEn: `<p><b>🎥 Scene</b> is the fourth step. It takes the <b>approved storyboard</b> and renders a video draft of every scene through ComfyUI:</p>
<ul>
<li><b>💬 lip-sync</b> — H3 Ref2VA uses the scene key frame, a vocal window and your camera settings. The clip uses your song;</li>
<li><b>🎤 Singing</b> — Ref2VA with vocal timing and rests. Expert Audio Guide anchors the voice to frame zero. Save settings and redraw the shot. <b>🎬 Story</b> — H3, Fast or Cinema.</li>
<li>scenes longer than 15 s are split into parts automatically; results live in <code>render/scenes/&lt;format&gt;/</code> with previews in the cards;</li>
<li><b>✨ Studio (Clarity)</b> — applied in the “🎞 Clip Assembly” node: checkbox + expandable panel (brightness/contrast/saturation/sharpness/gamma).</li>
</ul>
<p><b>How to use.</b> 1) “▶ Render scenes” renders the missing ones (or “▶” on a single scene). 2) Check the previews, redraw a scene with another seed if needed. 3) Next — “🎞 Clip Assembly”. When the storyboard or the song changes, renders are marked stale — redraw the needed scenes.</p>
<p><b>Note:</b> H3 is a heavy model: the first scene loads longer and a 5–10 s scene takes a few minutes. Progress is shown per part; press “⏹ Stop” to cancel.</p>`,
    resetTitleRu: "Сбросить настройки панели сцены",
    resetTitleEn: "Reset scene panel settings",

    body(ctx) {
        const st = ctx.state;
        if (ENGINES.indexOf(st.scEngine) < 0) st.scEngine = "";
        let info = null, infoLoading = false;
        let pack = null;
        let pp = ctx.project || null;
        let lastSlug = null;
        let applying = false, busy = false;
        let pollTimer = null, pollFails = 0;
        const cardState = new WeakMap();
        let setDirty = false;
        let armTimer = null, armKey = null;

        const curPack = () => pack || {};
        const curJob = () => curPack().job || null;
        const isRunning = () => { const j = curJob(); return !!j && (j.state === "running" || j.state === "queued"); };
        const songOk = () => !!(pp && pp.song && pp.song.status === "approved");
        const sbOk = () => !!(pp && pp.storyboard && pp.storyboard.status === "approved");
        const curScenes = () => Array.isArray(curPack().scenes) ? curPack().scenes : [];
        const curSettings = () => curPack().settings || {};
        const curStats = () => curPack().stats || { scenes: 0, scenes_rendered: 0, missing: [] };
        const primaryFmt = () => curPack().primary_format || "16:9";

        // ---------- DOM ----------
        const gateEl = noteEl("");
        ctx.body.appendChild(gateEl);
        const staleEl = el("div", "mv-hint warn", "");
        staleEl.style.display = "none";
        ctx.body.appendChild(staleEl);

        const actRow = el("div", "mv-row");
        const renderAllBtn = mkBtn("", "pri big", "");
        const cancelBtn = mkBtn("⏹ " + T("Стоп", "Stop"), "danger", T("Остановить рендер", "Stop rendering"));
        actRow.append(renderAllBtn, cancelBtn);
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

        const scenesEl = el("div", "mv-scenes");
        ctx.body.appendChild(scenesEl);

        // «⚙ Эксперт»
        const expBox = el("div", "mv-exp");
        const infoEl = el("div", "mv-hint", "");
        const setRow = el("div", "mv-row");
        setRow.appendChild(el("span", "mv-lbl", T("ДВИЖОК", "ENGINE")));
        const selEngine = el("select", "mv-sel sm");
        const engOpts = [
            ["h3", T("H3 (липсинк Ref2VA, сцены fl2va)", "H3 (lip-sync Ref2VA, scenes fl2va)")],
            ["fast", T("H3 Fast (быстрый черновик сцен)", "H3 Fast (fast scene draft)")],
            ["cinema", T("H3 Cinema (кино-LoRA + RelayVSR ×2)", "H3 Cinema (cinema LoRA + RelayVSR ×2)")],
        ];
        for (const [v, t] of engOpts) { const o = el("option", "", t); o.value = v; selEngine.appendChild(o); }
        stopKeys(selEngine);
        selEngine.addEventListener("change", () => { setDirty = true; });
        setRow.appendChild(selEngine);
        const h3Mode = el("select", "mv-sel sm");
        h3Mode.append(new Option(T("Баланс HD · 8 + 3", "Balance HD · 8 + 3"), "balance"),
            new Option(T("Чисто HD · 8 + 6", "Clean HD · 8 + 6"), "clean"),
            new Option(T("Турбо · вокал 4 / сцена 8", "Turbo · vocals 4 / scene 8"), "turbo"));
        h3Mode.title = T("Режим H3 для поющих сцен и обычного движка H3. Для готовой сцены нажмите «Перерисовать».",
            "H3 mode for vocal shots and the H3 engine. Redraw completed scenes to apply.");
        stopKeys(h3Mode);
        h3Mode.addEventListener("change", () => { setDirty = true; });
        setRow.appendChild(h3Mode);

        const hdLabel = el("label", "mv-chk");
        const chkHd = el("input");
        chkHd.type = "checkbox";
        hdLabel.append(chkHd, document.createTextNode(T("Доп. увеличение RelayVSR ×2", "Extra upscale RelayVSR ×2")));
        chkHd.addEventListener("change", () => { setDirty = true; });
        setRow.appendChild(hdLabel);
        const guideLabel = el("label", "mv-chk");
        const chkGuide = el("input");
        chkGuide.type = "checkbox";
        chkGuide.checked = true;
        chkGuide.addEventListener("change", () => { setDirty = true; });
        guideLabel.append(chkGuide, document.createTextNode(T("Привязка вокала H3", "H3 Audio Guide")));
        guideLabel.title = T("Сохраните и перерисуйте поющую сцену. Требуется H3 с audio_guide.", "Save and redraw the singing shot. Requires H3 with audio_guide.");
        setRow.appendChild(guideLabel);
        const bgLabel = el("label", "mv-chk");
        const chkBackground = el("input");
        chkBackground.type = "checkbox";
        chkBackground.checked = true;
        chkBackground.addEventListener("change", () => { setDirty = true; });
        bgLabel.append(chkBackground, document.createTextNode(T("Статика: закрепить фон", "Static: lock background")));
        bgLabel.title = T("Для одного исполнителя на фото. BiRefNet отделяет силуэт, фон берётся с фото. Отключите при дефектах по краям.",
            "Single performer in a photo. BiRefNet separates the subject from the background. Disable if edges look wrong.");
        setRow.appendChild(bgLabel);

        setRow.appendChild(el("span", "mv-lbl", "SEED"));
        const seedIn = stopKeys(el("input", "mv-in sm"));
        seedIn.type = "text";
        seedIn.inputMode = "numeric";
        seedIn.style.width = "92px";
        seedIn.title = T("Зерно рендера сцен: одинаковый seed + сцена + часть = повторяемый результат", "Scene render seed: same seed + scene + part = reproducible result");
        seedIn.addEventListener("input", () => { setDirty = true; });
        setRow.appendChild(seedIn);
        const diceBtn = mkBtn("🎲", "", T("Случайный seed", "Random seed"));
        diceBtn.onclick = () => { seedIn.value = String(Math.floor(Math.random() * 999999999) + 1); setDirty = true; refreshUI(); };
        setRow.appendChild(diceBtn);

        const saveSetBtn = mkBtn("💾 " + T("Применить", "Apply"), "pri", T("Сохранить настройки рендера сцен", "Save scene render settings"));
        setRow.appendChild(saveSetBtn);
        expBox.appendChild(setRow);

        // «✨ Студия (Clarity)» применяется только при сборке; единая панель правки — в ноде «🎞 Сборка клипа» (§50/§52)
        const studioNote = el("div", "mv-hint", "");
        expBox.appendChild(studioNote);

        // LoRA-стек H3: до 3 слотов (движение / стиль-аниме / окружение-детали) + триггер-слова в промпт
        const loraSlots = [
            { key: "motion_lora", sk: "motion_lora_strength", lbl: T("LoRA 1 · ДВИЖЕНИЕ", "LoRA 1 · MOTION"),
              tip: T("Доп. H3-LoRA для движения/динамики (напр. AnimateDiff V2) — поверх turbo-LoRA; пусто = выкл",
                  "Extra H3 LoRA for motion/dynamics (e.g. AnimateDiff V2) stacked over turbo-LoRA; empty = off") },
            { key: "style_lora", sk: "style_lora_strength", lbl: T("LoRA 2 · СТИЛЬ / АНИМЕ", "LoRA 2 · STYLE / ANIME"),
              tip: T("Стилевая H3-LoRA (аниме, реализм, ретро и т.п.) — применяется ко всем сценам; файл должен лежать в models/loras",
                  "Style H3 LoRA (anime, realism, retro etc.) — applies to all scenes; file must be in models/loras") },
            { key: "extra_lora", sk: "extra_lora_strength", lbl: T("LoRA 3 · ОКРУЖЕНИЕ / ДЕТАЛИ", "LoRA 3 · ENVIRONMENT / DETAILS"),
              tip: T("Третья H3-LoRA (окружение, свет, детали, персонаж) — третий слот стека H3 (макс. 3 за раз)",
                  "Third H3 LoRA (environment, light, details, character) — third slot of the H3 stack (max 3 at once)") },
        ];
        const loraSel = {}, loraStr = {};
        const loraStrengthOf = (inp) => {
            const lv = Number(String((inp && inp.value) || "").replace(",", "."));
            return isFinite(lv) ? Math.max(0, Math.min(2, lv)) : 0;
        };
        for (const sl of loraSlots) {
            const row = el("div", "mv-row");
            row.appendChild(el("span", "mv-lbl", sl.lbl));
            const sel = el("select", "mv-sel sm");
            stopKeys(sel);
            sel.title = sl.tip;
            sel.addEventListener("change", () => { setDirty = true; });
            row.appendChild(sel);
            const si = stopKeys(el("input", "mv-in sm"));
            si.type = "text";
            si.inputMode = "decimal";
            si.style.width = "64px";
            si.title = T("Сила LoRA (0–2; обычно 0.6–1.0, у аниме-стилей 0.8–1.25)", "LoRA strength (0–2; usually 0.6–1.0, anime styles 0.8–1.25)");
            si.addEventListener("input", () => { setDirty = true; });
            row.appendChild(si);
            expBox.appendChild(row);
            loraSel[sl.key] = sel;
            loraStr[sl.key] = si;
        }
        const trigRow = el("div", "mv-row");
        trigRow.appendChild(el("span", "mv-lbl", T("ТРИГГЕР LoRA (СЛОВА В ПРОМПТ)", "LoRA TRIGGER (PROMPT WORDS)")));
        const loraTrigIn = stopKeys(el("input", "mv-in"));
        loraTrigIn.type = "text";
        loraTrigIn.placeholder = T("напр. 2danime, r2anime style, inbtsint — вставится в начало промптов сцен и кадров",
            "e.g. 2danime, r2anime style, inbtsint — prepended to scene and frame prompts");
        loraTrigIn.title = T("Триггер-слово(а) выбранной LoRA (если нужно). Добавляется в начало промптов сцен и ключевых кадров, чтобы стиль включился. Можно оставить пустым.",
            "Trigger word(s) of the selected LoRA (if any). Prepended to scene and key-frame prompts so the style kicks in. May be empty.");
        loraTrigIn.addEventListener("input", () => { setDirty = true; });
        trigRow.appendChild(loraTrigIn);
        expBox.appendChild(trigRow);
        const loraHint = el("div", "mv-hint", T("H3-стек: до 3 LoRA одновременно (файлы из ComfyUI-Shared\\models\\loras; список общий — бери H3-совместимые). Для аниме: LoRA 2 + триггер (2danime / r2anime style / inbtsint / retroanime80sstyle). Кадры рисует Krea, поэтому стиль кадра задаётся триггером/промптом и референсом; видео-LoRA меняет стиль движения.",
            "H3 stack: up to 3 LoRAs at once (files from ComfyUI-Shared\\models\\loras; list is shared — pick H3-compatible ones). For anime: LoRA 2 + trigger (2danime / r2anime style / inbtsint / retroanime80sstyle). Key frames are drawn by Krea, so frame style comes from trigger/prompt and reference; video LoRA shifts the motion look."));
        expBox.appendChild(loraHint);
        const resetRow = el("div", "mv-row");
        const resetBtn = mkBtn("♻ " + T("Сбросить рендер сцен", "Reset scene renders"), "danger",
            T("Удалить отрендеренные сцены (раскадровка и кадры остаются)", "Delete rendered scenes (storyboard and key frames stay)"));
        resetRow.appendChild(resetBtn);
        expBox.append(resetRow, infoEl);
        ctx.body.appendChild(expBox);

        // ---------- опрос ----------
        const stopPoll = () => { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };
        const disarm = () => {
            if (armTimer) { clearTimeout(armTimer); armTimer = null; }
            armKey = null;
            if (renderAllBtn) { renderAllBtn.classList.remove("danger"); }
        };
        const schedulePoll = (ms) => {
            stopPoll();
            const slug = ctx.slug;
            if (!slug) return;
            pollTimer = setTimeout(async () => {
                pollTimer = null;
                if (!ctx.alive || ctx.slug !== slug) return;
                let d = null;
                try { d = await mvGet(MV_API + "/scene/status?slug=" + encodeURIComponent(slug)); } catch (e) { d = null; }
                if (!ctx.alive || ctx.slug !== slug) return;
                if (!d || !d.ok) { pollFails += 1; if (pollFails <= 8) schedulePoll(2500); return; }
                pollFails = 0;
                const prev = curJob();
                const prevState = prev ? prev.state : "";
                applyPack(d);
                refreshUI(true);
                const j = curJob();
                if (j && (j.state === "running" || j.state === "queued")) {
                    ctx.setStatus("⏳ " + T("Готово: ", "Completed: ") + (j.done_count || 0) + "/" + (j.total || 0) +
                        (j.current ? " · " + j.current : "") + " · " + (renderPhase(j)?.label || T("Рендер", "Rendering")), "warn");
                    schedulePoll(1400);
                    return;
                }
                if (j && j.state === "done" && (prevState === "running" || prevState === "queued")) {
                    ctx.setStatus(T("Сцены отрендерены ✓ Дальше — «🎞 Сборка клипа».", "Scenes are rendered ✓ Next — Clip Assembly."), "ok");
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
            pack = d;
            if (d.project) {
                applying = true;
                try { ctx.applyProject(d.project, false); } finally { applying = false; }
                pp = ctx.project || d.project;
            }
        };
        const loadInfo = async () => {
            if (infoLoading) return;
            infoLoading = true;
            try { const d = await mvGet(MV_API + "/scene/info"); if (ctx.alive) { info = d; refreshUI(); } }
            catch (e) { /* ок */ } finally { infoLoading = false; }
        };
        const loadState = async (slug) => {
            try {
                const d = await mvGet(MV_API + "/scene/state?slug=" + encodeURIComponent(slug));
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
            if (!sbOk()) {
                ctx.setStatus(T("Раскадровка ещё не утверждена. Пройдите этап «🎬 Раскадровка» и нажмите «✅ Утвердить раскадровку».",
                    "The storyboard is not approved yet. Complete the Storyboard step and press “✅ Approve storyboard”."), "err");
                return null;
            }
            return p;
        };

        const renderScenes = (sceneIds, force) => act(async () => {
            const p = await needReady();
            if (!p) return;
            const body = { slug: ctx.slug, force: !!force };
            if (Array.isArray(sceneIds) && sceneIds.length) body.scene_ids = sceneIds;
            const s = curSettings();
            if (ctx.state.expert) {
                body.engine = ENGINES.indexOf(selEngine.value) >= 0 ? selEngine.value : "h3";
                body.hd = !!chkHd.checked;
                body.h3_mode = h3Mode.value;
                body.lock_background = chkBackground.checked;
            }
            const d = await mvPost(MV_API + "/scene/run", body);
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI(true);
            const j = curJob();
            if (j && (j.state === "running" || j.state === "queued")) {
                pollFails = 0;
                ctx.setStatus("⏳ " + T("Рендерю сцены через H3… это может занять несколько минут.", "Rendering scenes with H3… this may take a few minutes."), "warn");
                schedulePoll(900);
            } else if (d.unchanged) {
                ctx.setStatus(T("Все выбранные сцены уже отрендерены.", "All selected scenes are already rendered."), "ok");
            }
        });

        const cancelJob = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/scene/cancel", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d); refreshUI();
            ctx.setStatus(T("Останавливаю рендер…", "Stopping rendering…"), "warn");
            if (isRunning()) schedulePoll(500);
        });

        const saveSettings = () => act(async () => {
            if (!ctx.slug) return;
            const body = {
                slug: ctx.slug,
                engine: ENGINES.indexOf(selEngine.value) >= 0 ? selEngine.value : "h3",
                hd: !!chkHd.checked,
                h3_mode: h3Mode.value,
                lock_background: chkBackground.checked,
                audio_guide: !!chkGuide.checked,
                motion_lora: loraSel.motion_lora.value || "",
                motion_lora_strength: loraStrengthOf(loraStr.motion_lora),
                style_lora: loraSel.style_lora.value || "",
                style_lora_strength: loraStrengthOf(loraStr.style_lora),
                extra_lora: loraSel.extra_lora.value || "",
                extra_lora_strength: loraStrengthOf(loraStr.extra_lora),
                lora_trigger: String(loraTrigIn.value || "").trim(),
            };
            const sv = String(seedIn.value).trim();
            if (sv !== "") body.seed = Number(sv);
            const d = await mvPost(MV_API + "/scene/settings", body);
            if (!ctx.alive) return;
            setDirty = false;
            applyPack(d); refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, false); } catch (e) { /* ок */ }
            ctx.setStatus(T("Настройки сцены сохранены.", "Scene settings saved."), "ok");
        });

        const resetScenes = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/scene/reset", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d); refreshUI(true);
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            ctx.setStatus(T("Рендер сцен сброшен.", "Scene renders reset."), "ok");
        });

        function renderAllLabel() {
            const st = curStats();
            const missing = (st.missing || []).length;
            if (!st.scenes) return "▶ " + T("Отрендерить сцены", "Render scenes");
            if (missing > 0) return "▶ " + T("Отрендерить недостающие (" + missing + ")", "Render missing (" + missing + ")");
            return "🔄 " + T("Перерисовать все сцены", "Redraw all scenes");
        }

        function renderCards() {
            const scenes = curScenes();
            if (!scenes.length) {
                scenesEl.innerHTML = "";
                scenesEl.appendChild(el("div", "mv-note", !pp
                    ? T("Откройте проект в строке «ПРОЕКТ» или подключите шину от предыдущей ноды.",
                        "Open a project in the PROJECT row or connect the bus from the previous node.")
                    : !songOk() || !sbOk()
                        ? T("Ждёт утверждённую песню и раскадровку: 🎵 Песня → ✅ Принять, 🎬 Раскадровка → ✅ Утвердить.",
                            "Waiting for the approved song and storyboard: 🎵 Song → ✅ Approve, 🎬 Storyboard → ✅ Approve.")
                        : T("В раскадровке нет сцен — сначала придумайте раскадровку.",
                            "The storyboard has no scenes — plan the storyboard first.")));
                return;
            }
            const running = isRunning();
            const job = curJob();
            const jobActive = running && job && job.kind === "scenes";
            const doneSceneIds = new Set(((job && job.done_scene_ids) || []).map(String));
            const clearIds = new Set();
            if (jobActive) {
                for (const id of (job.scene_ids || [])) if (!doneSceneIds.has(String(id))) clearIds.add(String(id));
            }
            const currentSid = jobActive ? String(job.scene_id || "") : "";
            // Keep completed players attached during status polling, including while playing.
            const primary = primaryFmt();
            for (const [index, s] of scenes.entries()) {
                const sid = String(s.id);
                const clearing = clearIds.has(sid);
                const currentNow = jobActive && (currentSid === sid || String((job && job.current) || "").startsWith(sid + " "));
                const rp = clearing ? null : (s.renders || {})[primary];
                const noVocal = (s.type === "lipsync" || s.type === "sing") && !curPack().analysis?.ok;
                const disabled = running || busy || !s.has_frame || noVocal;
                const previous = scenesEl.children[index];
                const cached = cardState.get(previous);
                const sig = JSON.stringify([ctx.slug, primary, curPack().board_revision, T("ru", "en"),
                    sid, s.index, s.type, s.title, s.start, s.end, s.text, s.prompt, s.has_frame, s.frames,
                    rp?.file, rp?.updated, rp?.hd, rp?.review_pause, rp?.framing, rp?.h3_mode, Object.keys(s.renders || {}),
                    clearing, clearing && currentNow, noVocal]);
                if (cached?.sig === sig) {
                    cached.btn.disabled = disabled;
                    continue;
                }
                const card = el("div", "mv-scene" + (rp ? " approved" : ""));
                const head = el("div", "mv-scene-head");
                head.appendChild(el("span", "mv-scene-num", "#" + (Number(s.index) + 1)));
                head.appendChild(el("span", "mv-scene-time", fmtClock(s.start) + "–" + fmtClock(s.end)));
                head.appendChild(el("span", "mv-type " + (s.type || "scene"), typeLabel(s.type)));
                head.appendChild(el("span", "mv-scene-title", s.title || T("Сцена", "Scene")));
                const chip = el("span", "mv-pill" + (clearing ? " run" : (rp ? " done" : "")), clearing ? "⏳" : (rp ? "✓" : "·"));
                chip.title = clearing ? (currentNow ? T("Сцена перерисовывается сейчас", "Scene is being redrawn now") : T("Сцена в очереди на перерисовку", "Scene is queued for redraw"))
                    : (rp ? T("Сцена отрендерена", "Scene is rendered") : T("Сцена ещё не отрендерена", "Scene is not rendered yet"));
                head.appendChild(chip);
                if (rp?.framing?.length) {
                    const labels = {background:T("фон", "background"), scale:T("масштаб лица", "face scale"), headroom:T("отступ над головой", "headroom")};
                    const warn = el("span", "mv-pill warn", T("⚠ Композиция", "⚠ Framing"));
                    warn.title = T("Проверьте: ", "Check: ") + rp.framing.map(k => labels[k]).join(", ");
                    head.appendChild(warn);
                }
                if (rp?.h3_mode) chip.title += " · " + H3_LABELS[rp.h3_mode];
                if (rp && rp.review_pause) {
                    const warn = el("span", "mv-pill warn", T("⚠ Пауза", "⚠ Rest"));
                    warn.title = T("Во время паузы вокала рот заметно открыт. Проверьте сцену.", "Mouth open during a vocal pause. Review this scene.");
                    head.appendChild(warn);
                }
                if (rp && rp.hd) { const h = el("span", "mv-pill done", "HD"); h.title = T("Отрендерено с RelayVSR ×2", "Rendered with RelayVSR ×2"); head.appendChild(h); }
                card.appendChild(head);

                const grid = el("div", "mv-scene-grid");
                const thumbs = el("div", "mv-thumbs");
                const frameRel = (s.frames || {})[primary] || (s.frames || {})[Object.keys(s.frames || {})[0]] || "";
                if (frameRel) {
                    const th = el("div", "mv-thumb");
                    const img = el("img");
                    img.src = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(frameRel) + "&t=" + (curPack().board_revision || 0);
                    img.alt = "frame";
                    img.title = T("Ключевой кадр сцены", "Scene key frame");
                    th.append(img, el("span", "fmt", primary));
                    thumbs.appendChild(th);
                } else {
                    const th = el("div", "mv-thumb");
                    th.appendChild(el("span", "ph", T("нет кадра", "no frame")));
                    thumbs.appendChild(th);
                }
                grid.appendChild(thumbs);

                const main = el("div", "mv-scene-main");
                if (s.text) main.appendChild(el("div", "mv-scene-text", s.text));
                main.appendChild(el("div", "mv-scene-prompt", s.prompt || ""));
                const btns = el("div", "mv-row");
                const btnLabel = clearing ? (currentNow ? "⏳ " + T("Рендерится…", "Rendering…") : "⏳ " + T("В очереди…", "Queued…"))
                    : (rp ? "🔄 " + T("Перерисовать", "Redraw") : "▶ " + T("Отрендерить", "Render"));
                const btn = mkBtn(btnLabel, (rp || clearing) ? "" : "pri",
                    clearing ? (currentNow ? T("Идёт рендер этой сцены — старый рендер скрыт до готовности", "This scene is rendering — old render hidden until ready")
                        : T("Сцена ждёт очереди на перерендер — старый рендер скрыт", "Scene is queued for redraw — old render hidden"))
                        : (rp ? T("Перерисовать сцену (тот же seed; смените seed в эксперте для нового варианта)", "Redraw the scene (same seed; change seed in Expert for a new variant)")
                            : T("Отрендерить черновик сцены (H3)", "Render the scene draft (H3)")));
                btn.disabled = disabled;
                btn.onclick = () => renderScenes([s.id], !!(rp || (s.renders || {})[primary]));
                btns.appendChild(btn);
                if (rp && s.renders) {
                    const fmts = Object.keys(s.renders).filter((k) => k !== primary);
                    if (fmts.length) btns.appendChild(el("span", "mv-hint", T("форматы: ", "formats: ") + fmts.join(", ")));
                }
                main.appendChild(btns);
                if (!s.has_frame) main.appendChild(el("div", "mv-hint warn", T("Нет ключевого кадра — нарисуйте кадры в раскадровке.", "No key frame — draw frames in the Storyboard.")));
                else if (noVocal) main.appendChild(el("div", "mv-hint warn", T("Для липсинка нужен свежий разбор песни с вокал-стемом (🔎 Разбор).", "Lip-sync needs a fresh song analysis with the vocals stem (🔎 Analysis).")));
                if (clearing) {
                    // старый рендер НЕ показываем, пока сцена не перерисована: поле очищается и показывает прогресс
                    const ph = el("div", "mv-vid sm");
                    ph.style.display = "flex"; ph.style.alignItems = "center"; ph.style.justifyContent = "center";
                    ph.style.textAlign = "center"; ph.style.padding = "12px"; ph.style.boxSizing = "border-box";
                    ph.style.minHeight = "96px"; ph.style.color = "#ffd166"; ph.style.background = "#12101f";
                    ph.style.borderStyle = "dashed"; ph.style.fontSize = "12px"; ph.style.lineHeight = "1.35";
                    ph.textContent = currentNow
                        ? "⏳ " + T("Перерисовывается сейчас… старый рендер скрыт до готовности", "Rendering now… old render hidden until ready")
                        : "⏳ " + T("В очереди на перерисовку… старый рендер скрыт", "Queued for redraw… old render hidden");
                    main.appendChild(ph);
                } else if (rp && rp.file) {
                    const v = el("video", "mv-vid sm");
                    v.controls = true; v.preload = "none"; v.playsInline = true;
                    v.style.background = "#000";
                    // постер — ключевой кадр сцены (чтобы готовый рендер сразу показывал кадр, а не вечный спиннер)
                    try {
                        const frs = s.frames || {};
                        const relPoster = frs[primary] || frs[Object.keys(frs)[0]] || "";
                        if (relPoster) v.poster = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(relPoster) + "&t=" + (curPack().board_revision || 0);
                    } catch (e) { /* ок */ }
                    v.src = MV_API + "/file?slug=" + encodeURIComponent(ctx.slug) + "&rel=" + encodeURIComponent(rp.file) + "&t=" + (Number(rp.updated) || 0);
                    main.appendChild(v);
                }
                grid.appendChild(main);
                card.appendChild(grid);
                cardState.set(card, {sig, btn});
                if (previous) previous.replaceWith(card);
                else scenesEl.appendChild(card);
            }
            while (scenesEl.childElementCount > scenes.length) scenesEl.lastElementChild.remove();
        }

        function refreshUI() {
            const j = curJob();
            const running = isRunning();
            const ok = songOk(), sb = sbOk();
            const settings = curSettings();
            const stt = curStats();
            const scenes = curScenes();

            if (!pp) gateEl.textContent = T("Откройте проект в строке «ПРОЕКТ» или подключите шину от ноды «🎬 Раскадровка».",
                "Open a project in the PROJECT row or connect the bus from the Storyboard node.");
            else if (!ok) gateEl.textContent = T("⏳ Ждёт утверждения песни. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                "⏳ Waiting for song approval. Complete the Song step and press \"Approve song\".");
            else if (!sb) gateEl.textContent = T("⏳ Ждёт утверждения раскадровки. Пройдите этап «🎬 Раскадровка» и нажмите «✅ Утвердить раскадровку».",
                "⏳ Waiting for storyboard approval. Complete the Storyboard step and press “✅ Approve storyboard”.");
            else gateEl.textContent = T("Песня и раскадровка утверждены ✓. Рендер сцен: липсинк — H3 Ref2VA (вокал-стем + ключевой кадр), поющие и сюжетные — H3 по ключевому кадру.",
                "Song and storyboard approved ✓. Scene render: lip-sync — H3 Ref2VA (vocals stem + key frame), singing/story — H3 from the key frame.");

            const staleShow = !!pp && ok && sb && scenes.length > 0 && (curPack().renders_stale || curPack().storyboard_stale);
            staleEl.style.display = staleShow ? "" : "none";
            if (staleShow) staleEl.textContent = T("⚠ Раскадровка или песня изменились после рендера сцен — перерисуйте сцены (кнопка «Перерисовать все сцены») перед сборкой.",
                "⚠ The storyboard or song changed after scenes were rendered — redraw scenes (Redraw all scenes) before assembly.");

            renderAllBtn.textContent = armKey === "all"
                ? T("ТОЧНО ПЕРЕРИСОВАТЬ ВСЁ?", "REALLY REDRAW ALL?")
                : running ? "▶ " + T("Рендерю сцены…", "Rendering scenes…") : renderAllLabel();
            const infoEng = info && info.engines ? info.engines : null;
            const engineNow = (ctx.state.expert && ENGINES.indexOf(selEngine.value) >= 0) ? selEngine.value : (settings.engine || "h3");
            const engReady = infoEng ? (infoEng[engineNow + (chkHd && chkHd.checked && engineNow === "h3" ? "_hd" : "")] || infoEng[engineNow] || infoEng.h3) : null;
            renderAllBtn.disabled = !(pp && ok && sb) || !scenes.length || running || busy;
            renderAllBtn.title = (engReady && !engReady.ok) ? T("При запуске недостающие модели загрузятся автоматически.", "Missing models will download on launch.")
                : T("Отрендерить недостающие сцены (или перерисовать все — два клика)", "Render missing scenes (or redraw all — click twice)");
            cancelBtn.style.display = running ? "" : "none";
            cancelBtn.disabled = busy || !running;

            const engineText = engineLabel(settings.engine || "h3") +
                (settings.engine === "h3" && settings.h3_mode ? " " + H3_LABELS[settings.h3_mode] : "") +
                (settings.hd ? " · RelayVSR ×2" : "");
            statsEl.textContent = scenes.length
                ? T(`Сцен: ${stt.scenes} · отрендерено ${stt.scenes_rendered}/${stt.scenes}` + (curPack().renders_stale ? " · ⚠ устарели" : "") +
                    ` · формат ${primaryFmt()} · движок ${engineText}` +
                    (settings.clarity !== false ? " · ✨ Clarity (" + T("в Сборке", "in Assembly") + ")" : ""),
                    `Scenes: ${stt.scenes} · rendered ${stt.scenes_rendered}/${stt.scenes}` + (curPack().renders_stale ? " · ⚠ stale" : "") +
                    ` · format ${primaryFmt()} · engine ${engineText}` +
                    (settings.clarity !== false ? " · ✨ Clarity (" + T("в Сборке", "in Assembly") + ")" : ""))
                : "";

            progSec.style.display = (j && (running || j.state === "error")) ? "" : "none";
            if (j && progSec.style.display !== "none") {
                const phase = renderPhase(j);
                const pct = Math.round(100 * (phase ? phase.progress || 0 : Number(j.progress) || 0));
                const failed = j.state === "error";
                barI.style.width = (failed ? 0 : pct) + "%";
                if (failed) { progText.textContent = "✕ " + jobErrorText(j); progText.style.color = "#ff9a9a"; }
                else {
                    progText.style.color = "";
                    progText.textContent = T(`Готово ${j.done_count || 0} из ${j.total || 0}`, `Completed ${j.done_count || 0} of ${j.total || 0}`) +
                        (j.current ? " · " + j.current : "") + " · " + (phase ? phase.label : pct + "%") +
                        (j.hd ? " · RelayVSR ×2" : "") + (j.force ? T(" · заново", " · rerun") : "");
                }
            }

            renderCards();

            expBox.style.display = ctx.state.expert ? "" : "none";
            if (ctx.state.expert) {
                if (infoEng) {
                    const mk = (k, nm) => nm + " " + ((infoEng[k] && infoEng[k].ok) ? "✓" : "✗");
                    const miss = [];
                    for (const k of Object.keys(infoEng)) {
                        if (!infoEng[k].ok && infoEng[k].missing && infoEng[k].missing.length) miss.push(k + ": " + infoEng[k].missing.slice(0, 3).join(", "));
                    }
                    infoEl.textContent = [mk("h3", "H3"), mk("h3_hd", "H3+RelayVSR"), mk("fast", "H3 Fast"), mk("cinema", "H3 Cinema")].join(" · ") +
                        (miss.length ? " — " + miss.join(" | ") : "");
                    infoEl.title = T("Готовность нод и моделей H3 для рендера сцен", "Readiness of H3 nodes and models for scene rendering");
                } else infoEl.textContent = "";
                const loras = (info && Array.isArray(info.motion_loras)) ? info.motion_loras
                    : ((info && Array.isArray(info.loras)) ? info.loras : []);
                for (const sl of loraSlots) {
                    const sel = loraSel[sl.key], si = loraStr[sl.key];
                    const curL = String(settings[sl.key] || "");
                    const loraSig = loras.join("|") + "##" + curL;
                    if (sel.dataset.sig !== loraSig) {
                        sel.innerHTML = "";
                        const o0 = el("option", "", T("— без LoRA —", "— no LoRA —"));
                        o0.value = "";
                        sel.appendChild(o0);
                        for (const nm of loras) { const o = el("option", "", nm); o.value = nm; sel.appendChild(o); }
                        if (curL && loras.indexOf(curL) < 0) {
                            const ox = el("option", "", curL + T(" (файла нет)", " (missing)"));
                            ox.value = curL;
                            sel.appendChild(ox);
                        }
                        sel.dataset.sig = loraSig;
                    }
                    if (!setDirty) {
                        if (document.activeElement !== sel) sel.value = curL;
                        if (document.activeElement !== si) si.value = (Number(settings[sl.sk]) || 0) ? String(settings[sl.sk]) : "";
                    }
                }
                if (!setDirty) {
                    const e = ENGINES.indexOf(settings.engine) >= 0 ? settings.engine : "h3";
                    if (document.activeElement !== selEngine) selEngine.value = e;
                    chkHd.checked = !!settings.hd;
                    h3Mode.value = settings.h3_mode || "balance";
                    chkBackground.checked = settings.lock_background !== false;
                    chkGuide.checked = settings.audio_guide !== false;
                    if (document.activeElement !== seedIn) seedIn.value = settings.seed ? String(settings.seed) : "";
                    if (document.activeElement !== loraTrigIn) loraTrigIn.value = String(settings.lora_trigger || "");
                }
                {
                    const fmtN = (v, d) => { const x = Number(v); return isFinite(x) ? x.toFixed(2) : Number(d).toFixed(2); };
                    const clOn = settings.clarity !== false;
                    studioNote.textContent = (clOn ? "✨ " + T("Студия (Clarity): ВКЛЮЧЕНА", "Studio (Clarity): ON") : "✨ " + T("Студия (Clarity): выключена", "Studio (Clarity): OFF")) + " · " +
                        T("применяется при сборке клипа в ноде «🎞 Сборка клипа»", "applied during clip assembly in the “🎞 Clip Assembly” node") +
                        " · " + T("ярк ", "bright ") + fmtN(settings.clarity_brightness, 0.01) +
                        " · " + T("кон ", "contr ") + fmtN(settings.clarity_contrast, 1.05) +
                        " · " + T("нас ", "sat ") + fmtN(settings.clarity_saturation, 1.06) +
                        " · " + T("резк ", "sharp ") + fmtN(settings.clarity_sharpness, 0.45) +
                        " · " + T("гамма ", "gamma ") + fmtN(settings.clarity_gamma, 1.0) +
                        " — " + T("настройка/ползунки там же («⚙ Эксперт»)", "settings/sliders there (Expert mode)");
                    studioNote.title = T("Clarity-грейд применяется при сборке (ffmpeg eq+unsharp), не при рендере сцен. Включается и настраивается в ноде «🎞 Сборка клипа» → ⚙ Эксперт → ✨ Студия (Clarity).", "Clarity grade is applied during assembly (ffmpeg eq+unsharp), not during scene rendering. Toggle and tune it in the “🎞 Clip Assembly” node → Expert → Studio (Clarity).");
                }
                resetBtn.textContent = armKey === "reset" ? T("ТОЧНО СБРОСИТЬ?", "REALLY RESET?") : "♻ " + T("Сбросить рендер сцен", "Reset scene renders");
                resetBtn.disabled = !pp || running || busy || !scenes.length;
            }
            ctx.scheduleFit();
        }

        // ---------- обработчики ----------
        renderAllBtn.addEventListener("click", () => {
            const stt = curStats();
            const missing = (stt.missing || []).length;
            if (missing > 0) { renderScenes(null, false); return; }
            if (armKey !== "all") {
                disarm(); armKey = "all";
                armTimer = setTimeout(disarm, 2400);
                refreshUI();
                return;
            }
            disarm();
            renderScenes(null, true);
        });
        cancelBtn.addEventListener("click", cancelJob);
        saveSetBtn.addEventListener("click", saveSettings);
        resetBtn.addEventListener("click", () => {
            if (armKey !== "reset") {
                disarm(); armKey = "reset";
                armTimer = setTimeout(disarm, 2400);
                refreshUI();
                return;
            }
            disarm();
            resetScenes();
        });

        const onProject = (p) => {
            if (applying) { pp = p; return; }
            if (!p) {
                pp = null; pack = null; lastSlug = null; stopPoll(); disarm(); setDirty = false;
                refreshUI(true); return;
            }
            pp = p;
            if (p.slug !== lastSlug) {
                lastSlug = p.slug; pack = null; stopPoll(); disarm(); setDirty = false;
                refreshUI(true); loadState(p.slug); return;
            }
            loadState(p.slug);
        };
        const onReload = () => {
            lastSlug = null; pack = null; info = null; infoLoading = false; setDirty = false;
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
            dispose() { stopPoll(); disarm(); },
        };
    },
});
