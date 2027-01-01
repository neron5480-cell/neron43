// ============================================================================
//  🔎 Neron Music Video · Разбор песни / Song Analysis (M2)
//  Утверждённая песня → Demucs (вокал/инструментал), MMS_FA / faster-whisper
//  (слова и тайминги), beat_this (биты), librosa (огибающие, темп, тональность).
//  Панель: запуск/повтор/стоп, прогресс по шагам, итоги, плееры стемов,
//  предпросмотр слов и битов. «⚙ Эксперт»: шаги, движок слов, сброс разбора.
// ============================================================================
import { T } from "./neron_common.js";
import {
    registerMVNode, MV_API, MV_ERRORS, mvPost, mvGet, mvError, gateChip, noteEl, el,
} from "./mvideo_core.js";

const ALL_STEPS = ["demucs", "words", "beats", "envelope"];
const ENGINES = ["auto", "mms_fa", "whisper"];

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

function stepLabel(id) {
    const m = {
        prepare: ["подготовка звука", "preparing audio"],
        demucs: ["вокал и инструментал (Demucs)", "vocals and instrumental (Demucs)"],
        words: ["слова и тайминги", "words and timings"],
        beats: ["биты и сильные доли", "beats and downbeats"],
        envelope: ["громкость, темп, тональность", "loudness, tempo, key"],
    };
    const x = m[String(id || "")];
    return x ? T(x[0], x[1]) : String(id || "");
}

function stepShort(id) {
    const m = {
        prepare: ["подготовка", "prepare"],
        demucs: ["Demucs", "Demucs"],
        words: ["слова", "words"],
        beats: ["биты", "beats"],
        envelope: ["огибающие", "envelopes"],
    };
    const x = m[String(id || "")];
    return x ? T(x[0], x[1]) : String(id || "");
}

function wordsSourceLabel(src) {
    const s = String(src || "");
    if (s === "mms_fa") return T("MMS_FA (по тексту)", "MMS_FA (by lyrics)");
    if (s === "whisper") return T("faster-whisper (распознано)", "faster-whisper (recognised)");
    if (s === "none") return T("без слов", "no words");
    return "—";
}

function jobErrorText(j) {
    if (!j) return "";
    const k = j.error_key || "";
    const known = k && MV_ERRORS[k] ? T(MV_ERRORS[k][0], MV_ERRORS[k][1]) : "";
    const msg = known || j.error || k || T("Разбор не удался.", "The analysis failed.");
    return msg;
}

registerMVNode("NeronMusicAnalyze", {
    emoji: "🔎",
    titleRu: "Разбор песни",
    titleEn: "Song Analysis",
    outputs: {
        bus: ["шина проекта", "project bus"],
        vocals: ["вокал", "vocals"],
        instrumental: ["инструментал", "instrumental"],
        words: ["слова с таймингами", "timed words"],
        beats: ["биты", "beats"],
    },
    chip: (pp) => {
        const r = gateChip(pp, "analyze");
        if (r && r[1] === "ok" && ((pp.analysis || {}).stale)) {
            return [T("разбор устарел — песня изменилась", "analysis stale — song changed"), "warn"];
        }
        return r;
    },
    helpRu: `<p><b>🔎 Разбор песни</b> — второй этап. Он берёт <b>утверждённую</b> песню и раскладывает её на всё, что нужно для клипа:</p>
<ul>
<li><b>Demucs</b> — отделяет вокал от инструментала (нужно для липсинка);</li>
<li><b>слова и тайминги</b> — <b>MMS_FA</b> выравнивает ваш текст по вокалу, а для своей песни без текста (или если MMS_FA не смог) <b>faster-whisper</b> распознаёт слова; для инструментала слов нет;</li>
<li><b>beat_this</b> — сетка битов и сильных долей, по ней режутся сцены;</li>
<li><b>librosa</b> — громкость, огибающие, темп и тональность, чтобы сцены совпадали с музыкой.</li>
</ul>
<p><b>Как пользоваться.</b> Нажмите <b>«🔎 Разобрать песню»</b> — разбор идёт на сервере в фоне (можно свернуть ноду), прогресс виден по шагам. Эту же ноду можно просто поставить в очередь ComfyUI: если разбор ещё не готов или устарел, она запустит его сама и вернёт вокал, инструментал, файлы слов и битов. После правки песни (новый дубль, другой текст) разбор помечается «устарел» — нажмите <b>«Разобрать заново»</b>.</p>
<p><b>⚙ Эксперт</b> — выбрать нужные шаги, движок распознавания слов (авто / MMS_FA / faster-whisper) и сбросить разбор. Внизу — плееры вокала и инструментала, первые строки слов с таймингами и первые биты.</p>`,
    helpEn: `<p><b>🔎 Song Analysis</b> is the second step. It takes the <b>approved</b> song and breaks it down into everything the clip needs:</p>
<ul>
<li><b>Demucs</b> — splits vocals from the instrumental (needed for lip-sync);</li>
<li><b>words and timings</b> — <b>MMS_FA</b> aligns your lyrics to the vocals, and for your own song without lyrics (or if MMS_FA fails) <b>faster-whisper</b> recognises the words; an instrumental has no words;</li>
<li><b>beat_this</b> — beat and downbeat grid used to cut scenes;</li>
<li><b>librosa</b> — loudness, envelopes, tempo and key so scenes match the music.</li>
</ul>
<p><b>How to use.</b> Press <b>“🔎 Run analysis”</b>: it runs on the server in the background (you can leave the panel), with per-step progress. You can also just queue this node in ComfyUI: if the analysis is missing or stale it runs it and returns vocals, instrumental, timed words and beats. After the song changes (new take, edited lyrics) the analysis is marked “stale” — press <b>“Run analysis again”</b>.</p>
<p><b>⚙ Expert</b> — pick the steps to recompute, the word engine (auto / MMS_FA / faster-whisper) and reset the analysis. Below are players for vocals and instrumental, the first timed lines and the first beats.</p>`,
    resetTitleRu: "Сбросить настройки панели разбора",
    resetTitleEn: "Reset analysis panel settings",

    body(ctx) {
        const st = ctx.state;
        if (!Array.isArray(st.anSteps)) st.anSteps = ALL_STEPS.slice();
        if (ENGINES.indexOf(st.anEngine) < 0) st.anEngine = "auto";

        let info = null;
        let infoLoading = false;
        let pack = null;
        let pp = ctx.project || null;
        let lastSlug = null;
        let applying = false;
        let busy = false;
        let pollTimer = null;
        let pollFails = 0;
        let resetTimer = null;
        const audioState = { voc: "", inst: "" };

        // ---------- вычисляемые поля ----------
        const curPack = () => pack || {};
        const curAn = () => {
            const p = curPack();
            if (p.analysis) return p.analysis;
            return (pp && pp.analysis) || {};
        };
        const curJob = () => curPack().job || null;
        const isRunning = () => {
            const j = curJob();
            return !!j && (j.state === "running" || j.state === "queued");
        };
        const isStale = () => {
            const p = curPack();
            if (p.analysis_stale != null) return !!p.analysis_stale;
            const a = curAn();
            return !!a.stale;
        };
        const songOk = () => !!(pp && pp.song && pp.song.status === "approved");
        const hasAudio = () => !!(pp && pp.song && pp.song.audio_file);
        const previews = () => {
            const p = curPack();
            return { w: p.words_preview || null, b: p.beats_preview || null };
        };

        // ---------- DOM ----------
        const gateEl = noteEl("");
        ctx.body.appendChild(gateEl);

        const staleEl = el("div", "mv-hint warn", "");
        staleEl.style.display = "none";
        ctx.body.appendChild(staleEl);

        const actRow = el("div", "mv-row");
        const runBtn = el("button", "mv-btn pri big", "");
        runBtn.type = "button";
        const cancelBtn = el("button", "mv-btn danger", "⏹ " + T("Стоп", "Stop"));
        cancelBtn.type = "button";
        actRow.append(runBtn, cancelBtn);
        ctx.body.appendChild(actRow);

        // прогресс
        const progSec = el("div", "mv-sec");
        const pills = el("div", "mv-pills");
        const bar = el("div", "mv-bar");
        const barI = el("i");
        bar.appendChild(barI);
        const progText = el("div", "mv-hint", "");
        progSec.append(pills, bar, progText);
        ctx.body.appendChild(progSec);

        // итоги
        const statsSec = el("div", "mv-grid");
        const mkStat = (label) => {
            const cell = el("div", "mv-stat");
            const sp = el("span", "", label);
            const b = el("b", "", "—");
            cell.append(sp, b);
            statsSec.appendChild(cell);
            return { cell, sp, b };
        };
        const statDur = mkStat(T("Длительность", "Duration"));
        const statBpm = mkStat("BPM");
        const statKey = mkStat(T("Тональность", "Key"));
        const statMeter = mkStat(T("Размер", "Meter"));
        const statWords = mkStat(T("Слова", "Words"));
        const statBeats = mkStat(T("Биты", "Beats"));
        ctx.body.appendChild(statsSec);

        // плееры стемов
        const playSec = el("div", "mv-sec");
        const mkPlayer = (label) => {
            const row = el("div", "mv-cell");
            const lb = el("div", "mv-hint", label);
            const au = el("audio", "mv-audio");
            au.controls = true;
            au.preload = "none";
            row.append(lb, au);
            playSec.appendChild(row);
            return { row, lb, au };
        };
        const playVoc = mkPlayer("🎤 " + T("Вокал (отдельно от инструментала)", "Vocals (separated)"));
        const playInst = mkPlayer("🎸 " + T("Инструментал (без вокала)", "Instrumental (no vocals)"));
        ctx.body.appendChild(playSec);

        // предпросмотр слов и битов
        const prevSec = el("div", "mv-sec");
        const prevHead = el("div", "mv-hint", "");
        const linesEl = el("div", "mv-lines", "");
        const wordsEl = el("div", "mv-words", "");
        const beatsEl = el("div", "mv-hint", "");
        prevSec.append(prevHead, linesEl, wordsEl, beatsEl);
        ctx.body.appendChild(prevSec);

        // «⚙ Эксперт»
        const expBox = el("div", "mv-exp");
        const expTitle = el("div", "mv-hint", T("Шаги разбора (снятый шаг не пересчитывается — берутся готовые файлы; Demucs добавится сам, если стемов нет или песня изменилась):",
            "Analysis steps (an unchecked step is not recomputed — existing files are reused; Demucs is added automatically if stems are missing or the song changed):"));
        const stepsWrap = el("div", "mv-row");
        const stepBoxes = {};
        const stepNames = {
            demucs: ["Demucs — вокал и инструментал", "Demucs — vocals and instrumental"],
            words: ["Слова и тайминги", "Words and timings"],
            beats: ["Биты (beat_this)", "Beats (beat_this)"],
            envelope: ["Огибающие, темп, тональность (librosa)", "Envelopes, tempo, key (librosa)"],
        };
        for (const id of ALL_STEPS) {
            const lab = el("label", "mv-chk");
            const cb = el("input");
            cb.type = "checkbox";
            cb.checked = st.anSteps.indexOf(id) >= 0;
            cb.addEventListener("change", () => {
                const on = ALL_STEPS.filter((k) => stepBoxes[k] && stepBoxes[k].checked);
                st.anSteps = on;
                ctx.save();
            });
            stepBoxes[id] = cb;
            lab.append(cb, document.createTextNode(T(stepNames[id][0], stepNames[id][1])));
            stepsWrap.appendChild(lab);
        }
        const engRow = el("div", "mv-row");
        engRow.appendChild(el("span", "mv-lbl", T("ДВИЖОК СЛОВ", "WORD ENGINE")));
        const selEngine = el("select", "mv-sel");
        selEngine.style.width = "auto";
        selEngine.style.flex = "1";
        const engOpts = [
            ["auto", T("Авто: MMS_FA по тексту, иначе faster-whisper", "Auto: MMS_FA by lyrics, else faster-whisper")],
            ["mms_fa", T("Только MMS_FA (выравнивание по тексту песни)", "Only MMS_FA (align to the song lyrics)")],
            ["whisper", T("Только faster-whisper (распознавание речи)", "Only faster-whisper (speech recognition)")],
        ];
        for (const [val, txt] of engOpts) {
            const o = el("option", "", txt);
            o.value = val;
            selEngine.appendChild(o);
        }
        selEngine.value = st.anEngine;
        selEngine.addEventListener("change", () => {
            st.anEngine = ENGINES.indexOf(selEngine.value) >= 0 ? selEngine.value : "auto";
            ctx.save();
        });
        engRow.appendChild(selEngine);
        const resetBtn = el("button", "mv-btn danger", "♻ " + T("Сбросить разбор", "Reset analysis"));
        resetBtn.type = "button";
        resetBtn.title = T("Удалить файлы разбора и вернуть статус «нет»", "Delete analysis files and set the status back to none");
        const infoEl = el("div", "mv-hint", "");
        const resetRow = el("div", "mv-row");
        resetRow.appendChild(resetBtn);
        expBox.append(expTitle, stepsWrap, engRow, resetRow, infoEl);
        ctx.body.appendChild(expBox);

        const nextEl = el("div", "mv-hint ok", "");
        nextEl.style.display = "none";
        ctx.body.appendChild(nextEl);

        // ---------- аудио ----------
        const setAudio = (which, au, rel) => {
            const slug = ctx.slug;
            const key = (slug && rel) ? (slug + "|" + rel) : "";
            if (audioState[which] === key) return;
            audioState[which] = key;
            try { au.pause(); } catch (e) { /* ок */ }
            if (key) {
                au.src = MV_API + "/file?slug=" + encodeURIComponent(slug) + "&rel=" + encodeURIComponent(rel) + "&t=" + Date.now();
            } else {
                try { au.removeAttribute("src"); } catch (e) { /* ок */ }
                try { au.load(); } catch (e) { /* ок */ }
            }
        };
        const resetAudio = () => {
            setAudio("voc", playVoc.au, "");
            setAudio("inst", playInst.au, "");
        };

        // ---------- опрос статуса ----------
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
                try {
                    d = await mvGet(MV_API + "/analyze/status?slug=" + encodeURIComponent(slug));
                } catch (e) { d = null; }
                if (!ctx.alive || ctx.slug !== slug) return;
                if (!d || !d.ok) {
                    pollFails += 1;
                    if (pollFails <= 8) schedulePoll(2500);
                    return;
                }
                pollFails = 0;
                const prevJob = curJob();
                const prevState = prevJob ? prevJob.state : "";
                const prevId = prevJob ? prevJob.id : "";
                applyPack(d);
                refreshUI();
                const j = curJob();
                if (j && (j.state === "running" || j.state === "queued")) {
                    ctx.setStatus("⏳ " + T("Идёт разбор: ", "Analysing: ") + stepLabel(j.stage) + " · " + Math.round((Number(j.progress) || 0) * 100) + "%", "warn");
                    schedulePoll(1100);
                    return;
                }
                if (j && j.state === "done" && (prevState === "running" || prevState === "queued" || prevId === j.id)) {
                    ctx.setStatus(T("Разбор готов ✓", "Analysis ready ✓"), "ok");
                } else if (j && j.state === "error" && (prevState === "running" || prevState === "queued" || (prevId && prevId === j.id))) {
                    ctx.setStatus(jobErrorText(j), "err");
                }
                if (j && (j.state === "done" || j.state === "error") && (prevState === "running" || prevState === "queued" || (prevId && prevId === j.id))) {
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
            if (info || infoLoading) return;
            infoLoading = true;
            try {
                const d = await mvGet(MV_API + "/analyze/info");
                if (ctx.alive) { info = d; refreshUI(); }
            } catch (e) { /* сервер недоступен — строку готовности не покажем */ }
            finally { infoLoading = false; }
        };

        const loadState = async (slug) => {
            try {
                const d = await mvGet(MV_API + "/analyze/state?slug=" + encodeURIComponent(slug));
                if (!ctx.alive || ctx.slug !== slug) return;
                applyPack(d);
                refreshUI();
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

        const selectedSteps = () => {
            const on = ALL_STEPS.filter((k) => stepBoxes[k] && stepBoxes[k].checked);
            return on.length ? on : ALL_STEPS.slice();
        };

        const runAnalysis = (force) => act(async () => {
            const p = await ctx.requireProject(false);
            if (!p) return;
            if (!songOk()) {
                ctx.setStatus(T("Песня ещё не утверждена. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                    "The song is not approved yet. Complete the Song step and press \"Approve song\"."), "err");
                return;
            }
            const body = { slug: ctx.slug, force: !!force };
            if (ctx.state.expert) {
                body.steps = selectedSteps();
                body.engine = ENGINES.indexOf(selEngine.value) >= 0 ? selEngine.value : "auto";
            }
            const d = await mvPost(MV_API + "/analyze/run", body);
            if (!ctx.alive) return;
            const prevJob = curJob();
            applyPack(d);
            refreshUI();
            const j = curJob();
            if (j && (j.state === "running" || j.state === "queued")) {
                pollFails = 0;
                ctx.setStatus("⏳ " + T("Разбор запущен. Можно свернуть ноду — задача идёт на сервере.",
                    "Analysis started. You can leave the panel — it runs on the server."), "warn");
                schedulePoll(800);
            } else if (d.unchanged) {
                ctx.setStatus(T("Разбор уже готов и свежий — пересчитывать нечего.", "The analysis is already up to date — nothing to redo."), "ok");
            } else if (j && j.state === "done" && prevJob && prevJob.state !== "done") {
                ctx.setStatus(T("Разбор готов ✓", "Analysis ready ✓"), "ok");
            }
        });

        const cancelAnalysis = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/analyze/cancel", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d);
            refreshUI();
            ctx.setStatus(T("Останавливаю разбор…", "Stopping the analysis…"), "warn");
            if (isRunning()) schedulePoll(500);
        });

        const resetAnalysis = () => act(async () => {
            if (!ctx.slug) return;
            const d = await mvPost(MV_API + "/analyze/reset", { slug: ctx.slug });
            if (!ctx.alive) return;
            applyPack(d);
            resetAudio();
            refreshUI();
            try { ctx.notifyProjectChanged(d.project || ctx.project || null, true); } catch (e) { /* ок */ }
            ctx.setStatus(T("Разбор сброшен — файлы анализа удалены.", "Analysis reset — analysis files removed."), "ok");
        });

        // ---------- отрисовка ----------
        function refreshUI() {
            const a = curAn();
            const j = curJob();
            const ok = songOk();
            const running = isRunning();
            const stale = isStale();

            // гейт
            if (!pp) {
                gateEl.textContent = T("Откройте проект в строке «ПРОЕКТ» или подключите шину от ноды «🎵 Песня».",
                    "Open a project in the PROJECT row or connect the bus from the Song node.");
            } else if (!ok) {
                gateEl.textContent = T("⏳ Ждёт утверждения песни. Пройдите этап «🎵 Песня» и нажмите «Принять песню».",
                    "⏳ Waiting for song approval. Complete the Song step and press \"Approve song\".");
            } else if (pp.song?.engine === "silent") {
                gateEl.textContent = T("Клип без звука. Разбор не требуется — переходите к раскадровке.", "Silent video. Continue to Storyboard.");
            } else if (!hasAudio()) {
                gateEl.textContent = T("⚠ У утверждённой песни нет файла звука — создайте и утвердите песню заново.",
                    "⚠ The approved song has no audio file — create and approve the song again.");
            } else {
                gateEl.textContent = T("Песня утверждена ✓. Нажмите «🔎 Разобрать песню» — или запустите ноду в очереди, разбор пойдёт сам.",
                    "Song approved ✓. Press “🔎 Run analysis” — or queue the node and the analysis runs by itself.");
            }

            // подсказка об устаревшем разборе
            const showStale = !!pp && ok && a.status === "done" && stale;
            staleEl.style.display = showStale ? "" : "none";
            if (showStale) {
                staleEl.textContent = T("⚠ Песня изменилась после разбора — нажмите «🔎 Разобрать заново». Старые результаты ниже можно послушать, но для клипа нужен новый разбор.",
                    "⚠ The song changed after the analysis — press “🔎 Run analysis again”. You can still listen to the old results below, but the clip needs a fresh analysis.");
            }

            // кнопки
            runBtn.textContent = running
                ? "🔎 " + T("Идёт разбор…", "Analysing…")
                : (a.status === "done" ? "🔎 " + T("Разобрать заново", "Run analysis again")
                    : (a.status === "error" ? "🔎 " + T("Повторить разбор", "Retry analysis")
                        : "🔎 " + T("Разобрать песню", "Run analysis")));
            runBtn.title = running
                ? T("Разбор уже идёт", "The analysis is already running")
                : (a.status === "done"
                    ? T("Пересчитать разбор (можно выбрать шаги в «⚙ Эксперт»)", "Recompute the analysis (pick steps in Expert mode)")
                    : T("Запустить разбор утверждённой песни", "Run the analysis of the approved song"));
            runBtn.disabled = !(pp && ok && hasAudio()) || running || busy;
            if (pp?.song?.engine === "silent") {
                runBtn.textContent = T("Без звука · разбор пропущен", "Silent · analysis skipped");
                runBtn.disabled = true;
            }
            cancelBtn.style.display = running ? "" : "none";
            cancelBtn.disabled = busy || !running;

            // прогресс
            progSec.style.display = (j && (running || j.state === "error")) ? "" : "none";
            if (j && progSec.style.display !== "none") {
                pills.innerHTML = "";
                for (const s of (j.stages || [])) {
                    const state = s.state || "pending";
                    const icon = state === "done" ? "✓" : (state === "running" ? "⟳" : (state === "error" ? "✕" : "·"));
                    const cls = state === "done" ? "done" : (state === "running" ? "run" : (state === "error" ? "err" : ""));
                    const pill = el("span", "mv-pill" + (cls ? " " + cls : ""), icon + " " + stepShort(s.id));
                    try {
                        const prog = Math.round((Number(s.progress) || 0) * 100);
                        pill.title = stepLabel(s.id) + (state === "done" ? " — ✓" : (state === "running" ? " · " + prog + "%" : ""));
                    } catch (e) { /* ок */ }
                    pills.appendChild(pill);
                }
                const pct = Math.max(0, Math.min(100, Math.round((Number(j.progress) || 0) * 100)));
                barI.style.width = (j.state === "error" ? 0 : pct) + "%";
                if (j.state === "error") {
                    progText.textContent = "✕ " + jobErrorText(j);
                    progText.className = "mv-hint";
                    progText.style.color = "#ff9a9a";
                } else {
                    progText.textContent = stepLabel(j.stage) + " · " + pct + "%" + (j.force ? " · " + T("заново", "full rerun") : "");
                    progText.className = "mv-hint";
                    progText.style.color = "";
                }
            }

            // итоги
            const done = a.status === "done";
            statsSec.style.display = done ? "" : "none";
            if (done) {
                statDur.b.textContent = a.duration ? fmtDur(a.duration) : "—";
                statDur.b.title = a.sample_rate ? T("Разбор: ", "Analysis: ") + a.sample_rate + T(" Гц (оригинал " + (a.source_sr || "?") + " Гц)", " Hz (source " + (a.source_sr || "?") + " Hz)") : "";
                statBpm.b.textContent = a.bpm ? String(Math.round(Number(a.bpm) * 10) / 10) : "—";
                statBpm.b.title = a.tempo_librosa ? T("librosa: ", "librosa: ") + a.tempo_librosa + " BPM" : "";
                statKey.b.textContent = a.key || "—";
                statKey.b.title = a.key_confidence ? T("Уверенность: ", "Confidence: ") + Math.round(Number(a.key_confidence) * 100) + "%" : "";
                statMeter.b.textContent = a.time_signature || (a.meter ? (a.meter + "/4") : "—");
                const ws = String(a.words_source || "");
                statWords.b.textContent = ws === "none" ? T("инструментал", "instrumental")
                    : (a.words_count ? String(a.words_count) : "—");
                statWords.b.title = ws === "none" ? T("Инструментал — слов нет", "Instrumental — no words") : wordsSourceLabel(ws) + (a.lines_count ? " · " + a.lines_count + T(" строк", " lines") : "");
                statBeats.b.textContent = a.beats_count ? String(a.beats_count) : "—";
                statBeats.b.title = (a.downbeats_count ? T("Сильных долей: ", "Downbeats: ") + a.downbeats_count : "") + (a.meter ? " · " + a.meter + "/4" : "");
            }

            // плееры
            const vocRel = a.vocals_file || "";
            const instRel = a.instrumental_file || "";
            playSec.style.display = (vocRel || instRel) ? "" : "none";
            playVoc.row.style.display = vocRel ? "" : "none";
            playInst.row.style.display = instRel ? "" : "none";
            setAudio("voc", playVoc.au, vocRel);
            setAudio("inst", playInst.au, instRel);
            if (vocRel) playVoc.lb.textContent = "🎤 " + T("Вокал (отдельно от инструментала)", "Vocals (separated)") + (a.duration ? " · " + fmtDur(a.duration) : "");
            if (instRel) playInst.lb.textContent = "🎸 " + T("Инструментал (без вокала)", "Instrumental (no vocals)") + (a.duration ? " · " + fmtDur(a.duration) : "");

            // предпросмотр слов и битов
            const pv = previews();
            const w = pv.w;
            const b = pv.b;
            const lines = (w && w.lines) ? w.lines : [];
            const words = (w && w.words) ? w.words : [];
            const hasWords = lines.length > 0 || words.length > 0;
            const hasBeats = !!(b && (b.count > 0 || b.bpm > 0));
            prevSec.style.display = (hasWords || hasBeats) ? "" : "none";
            if (hasWords || hasBeats) {
                let head = T("Предпросмотр разбора", "Analysis preview");
                if (hasWords) {
                    head += " · " + T("слова: ", "words: ") + wordsSourceLabel(w.source)
                        + (w.language ? " (" + String(w.language).toUpperCase() + ")" : "");
                }
                prevHead.textContent = head;
                linesEl.style.display = lines.length ? "" : "none";
                linesEl.innerHTML = "";
                for (const ln of lines) {
                    const row = el("div");
                    const t = el("span", "t", "[" + fmtClock(ln.start) + " – " + fmtClock(ln.end) + "]");
                    row.append(t, document.createTextNode(String(ln.text || "")));
                    linesEl.appendChild(row);
                }
                wordsEl.style.display = words.length ? "" : "none";
                wordsEl.innerHTML = "";
                for (const wd of words) {
                    const chip = el("span", "mv-word", String(wd.word || ""));
                    chip.title = "[" + fmtClock(wd.start) + " – " + fmtClock(wd.end) + "]";
                    wordsEl.appendChild(chip);
                }
                if (hasBeats) {
                    const parts = [];
                    if (b.bpm) parts.push(T("темп ", "tempo ") + (Math.round(Number(b.bpm) * 10) / 10) + " BPM");
                    if (b.time_signature) parts.push(T("размер ", "meter ") + b.time_signature);
                    parts.push(T("битов: ", "beats: ") + (b.count || 0));
                    if (b.downbeats_count) parts.push(T("сильных долей: ", "downbeats: ") + b.downbeats_count);
                    let txt = "🥁 " + parts.join(" · ");
                    if (b.beats && b.beats.length) {
                        txt += " · " + T("первые: ", "first: ") + b.beats.slice(0, 10).map((x) => Number(x).toFixed(2)).join(", ") + "…";
                    }
                    beatsEl.textContent = txt;
                    beatsEl.title = (b.downbeats && b.downbeats.length)
                        ? T("Сильные доли: ", "Downbeats: ") + b.downbeats.slice(0, 10).map((x) => Number(x).toFixed(2)).join(", ")
                        : "";
                } else {
                    beatsEl.textContent = "";
                }
            }

            // эксперт
            expBox.style.display = ctx.state.expert ? "" : "none";
            if (ctx.state.expert) {
                resetBtn.disabled = !pp || running || busy;
                if (info) {
                    const E = info.engines || {};
                    const mk = (k, nm) => nm + " " + ((E[k] && E[k].ready) ? "✓" : "✗");
                    const dev = info.gpu
                        ? "GPU: " + info.gpu + (info.vram_gb ? " (" + info.vram_gb + " GB)" : "")
                        : T("устройство: CPU", "device: CPU");
                    infoEl.textContent = dev + " · " + [mk("demucs", "Demucs"), mk("mms_fa", "MMS_FA"), mk("whisper", "faster-whisper"),
                        mk("beat_this", "beat_this"), mk("librosa", "librosa")].join(" · ");
                    infoEl.title = T("Готовность инструментов и моделей разбора (локально, без сети)",
                        "Readiness of analysis tools and models (local, offline)");
                } else {
                    infoEl.textContent = "";
                }
            }

            // следующий шаг
            const showNext = !!pp && ok && done && !stale;
            nextEl.style.display = showNext ? "" : "none";
            if (showNext) {
                nextEl.textContent = T("Разбор готов ✓. Дальше — 🎬 Раскадровка: подключите шину от этой ноды к ноде «🎬 Раскадровка».",
                    "Analysis is ready ✓. Next — 🎬 Storyboard: connect the bus from this node to the Storyboard node.");
            }
            ctx.scheduleFit();
        }

        // ---------- обработчики ----------
        runBtn.addEventListener("click", () => {
            const a = curAn();
            const force = a.status === "done" || a.status === "error";
            runAnalysis(force);
        });
        cancelBtn.addEventListener("click", cancelAnalysis);

        const disarmReset = () => {
            if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; }
            resetBtn.textContent = "♻ " + T("Сбросить разбор", "Reset analysis");
        };
        resetBtn.addEventListener("click", () => {
            if (resetTimer) {
                disarmReset();
                resetAnalysis();
                return;
            }
            resetBtn.textContent = "♻ " + T("ТОЧНО СБРОСИТЬ?", "REALLY RESET?");
            resetTimer = setTimeout(disarmReset, 2300);
        });

        // ---------- жизненный цикл ----------
        const onProject = (p) => {
            if (!p) {
                pp = null;
                pack = null;
                lastSlug = null;
                stopPoll();
                resetAudio();
                refreshUI();
                return;
            }
            pp = p;
            if (applying) { refreshUI(); return; }
            if (p.slug !== lastSlug) {
                lastSlug = p.slug;
                pack = null;
                pollFails = 0;
                stopPoll();
                resetAudio();
                disarmReset();
                refreshUI();
                loadState(p.slug);
                return;
            }
            // тот же проект переоткрыт/обновлён извне — подтянуть свежий статус
            pack = null;
            refreshUI();
            loadState(p.slug);
        };

        const onReload = () => {
            if (!Array.isArray(ctx.state.anSteps)) ctx.state.anSteps = ALL_STEPS.slice();
            if (ENGINES.indexOf(ctx.state.anEngine) < 0) ctx.state.anEngine = "auto";
            for (const id of ALL_STEPS) {
                if (stepBoxes[id]) stepBoxes[id].checked = ctx.state.anSteps.indexOf(id) >= 0;
            }
            selEngine.value = ctx.state.anEngine;
            lastSlug = null;
            pack = null;
            info = null;
            infoLoading = false;
            stopPoll();
            resetAudio();
            refreshUI();
            loadInfo();
        };

        refreshUI();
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
                if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; }
                try { playVoc.au.pause(); playVoc.au.removeAttribute("src"); } catch (e) { /* ок */ }
                try { playInst.au.pause(); playInst.au.removeAttribute("src"); } catch (e) { /* ок */ }
            },
        };
    },
});
