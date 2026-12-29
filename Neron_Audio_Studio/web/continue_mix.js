import { api } from "../../scripts/api.js";
import { T, el } from "./neron_common.js";

// Queue just the continuation graph. Never execute the user's other output nodes.
export function continuation(node, button, host, snapshot, stop, layout) {
    const panel = el("div", "nm-vrow nas-continuation");
    const status = el("span", "");
    status.style.cssText = "flex:1;min-width:150px;font-size:12px;overflow-wrap:anywhere";
    const cancel = el("button", "nm-btn", T("Остановить ИИ", "Cancel AI"));
    const more = el("button", "nm-btn", T("Ещё 8 тактов", "8 more bars"));
    const player = document.createElement("audio");
    const seam = el("button", "nm-btn", T("▶ Переход", "▶ Transition"));
    seam.title = T("Слушать за два удара до начала продолжения", "Listen from two beats before the extension");
    seam.onclick = async () => {
        if (!Number.isFinite(player.duration)) return;
        player.currentTime = Math.max(0, player.duration - last.seconds - 120 / last.bpm);
        try { await player.play(); } catch (e) { status.textContent = e.message; }
    };
    player.controls = true;
    player.style.cssText = "height:32px;width:290px;max-width:100%";
    player.onplay = stop;
    const close = el("button", "nm-btn", T("Закрыть", "Close"));
    const length = el("select", "nm-sel nas-bars");
    length.title = T("Длина продолжения, размер 4/4", "Continuation length, 4/4 time");
    for (const n of [4,8,16]) length.add(new Option(`${n} ${T(n === 4 ? "такта" : "тактов", "bars")}`, n));
    length.value = "8";
    length.onchange = () => { more.textContent = T("Ещё ", "Add ") + length.selectedOptions[0].text; };
    panel.append(status, player, seam, more, cancel, close);
    host.appendChild(panel);
    panel.style.display = "none";
    let job = null, last = node.__nasResult, dead = false;
    const text = T("Продолжить", "Continue");
    const handlers = {};
    const on = (type, fn) => {
        handlers[type] = e => { if (job && e.detail?.prompt_id === job.pid) fn(e.detail); };
        api.addEventListener(type, handlers[type]);
    };
    function cleanup() {
        for (const [type, fn] of Object.entries(handlers)) api.removeEventListener(type, fn);
        job = null;
        node.neronGenerating = false;
        const rebuild = node.neronPendingLanguage;
        node.neronPendingLanguage = null;
        if (!dead && rebuild) queueMicrotask(rebuild);
    }
    function paint(message) {
        status.textContent = message;
        panel.style.display = "flex";
        button.disabled = length.disabled = !!job;
        button.textContent = job ? T("ИИ сочиняет…", "Composing…") : text;
        cancel.style.display = job ? "" : "none";
        close.style.display = job ? "none" : "";
        player.style.display = seam.style.display = more.style.display = last && !job ? "" : "none";
        if (last && !job) {
            const {filename, subfolder, type} = last;
            const url = api.apiURL("/view?" + new URLSearchParams({filename, subfolder, type}));
            if (player.getAttribute("src") !== url) player.src = url;
        }
        layout();
    }
    const finish = (message, file) => {
        if (file?.filename) {
            last = node.__nasResult = {filename:file.filename, subfolder:file.subfolder || "", type:file.type || "output",
                seconds:job.seconds, bpm:job.bpm};
            message = T("Готово: ", "Saved: ") + "output/" + [last.subfolder,last.filename].filter(Boolean).join("/");
        }
        cleanup();
        if (!dead) paint(message);
    };
    async function run(extendLast) {
        if (job || dead) return;
        player.pause();
        stop();
        const current = job = {pid:globalThis.crypto?.randomUUID?.() || `nas-${Date.now()}-${Math.random()}`};
        node.neronGenerating = true;
        cancel.disabled = true;
        paint(T("Подготавливаю микс…", "Preparing mix…"));
        try {
            const {mix, bpm:tempo} = snapshot();
            const bpm = current.bpm = extendLast ? last.bpm : tempo;
            current.seconds = Number(length.value) * 240 / bpm;
            const source = extendLast ? {master:1, channels:[{vol:1, src:{type:"file",name:last.filename,
                subfolder:last.subfolder,kind:last.type,start:0,end:0}}]} : mix;
            const post = async (path, data) => {
                const r = await api.fetchApi(path, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
                const j = await r.json();
                if (!r.ok || j.error) throw Error(j.error?.message || j.error || `HTTP ${r.status}`);
                return j;
            };
            // Модель XL нужна для продолжения: если её нет, сервер сам начнёт загрузку (202),
            // покажем проценты и повторим запрос, когда всё скачается.
            let prompt = null;
            const ask = {mix:source, bpm, bars:Number(length.value)};
            for (let attempt = 0; attempt < 40; attempt++) {
                const r = await api.fetchApi("/neron_audio/continue", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(ask)});
                const j = await r.json();
                if (job !== current) return;
                if (r.status === 202 && j.code === "downloading") {
                    current.phase = "download";
                    cancel.disabled = false;
                    let st = j.job || {};
                    while (st && st.running && job === current) {
                        status.textContent = T("Скачиваю модель XL: ", "Downloading XL model: ") + (st.file || "") + " · " + (st.percent ?? 0) + "%";
                        await new Promise(res => setTimeout(res, 1200));
                        if (job !== current) return;
                        try { st = await (await api.fetchApi("/neron_audio/setup?t=" + Date.now())).json(); } catch (e) { st = null; }
                    }
                    if (job !== current) return;
                    if (st && st.error) throw Error(st.error);
                    continue;
                }
                if (!r.ok || j.error) throw Error(j.error?.message || j.error || `HTTP ${r.status}`);
                prompt = j.prompt;
                break;
            }
            if (!prompt) throw Error(T("Не удалось подготовить продолжение", "Could not prepare the continuation"));
            if (job !== current) return;
            current.phase = "run";
            cancel.disabled = true;
            on("execution_error", e => finish(e.exception_message || T("Ошибка ИИ", "AI error")));
            on("execution_interrupted", () => finish(T("Остановлено", "Stopped")));
            on("progress", e => { status.textContent = T("Продолжение: ", "Continuing: ") + `${e.value}/${e.max}`; });
            on("executed", e => { if (e.output?.audio?.[0]?.filename) finish("", e.output.audio[0]); });
            on("execution_success", async () => {
                try {
                    const h = await (await api.fetchApi("/history/" + encodeURIComponent(current.pid))).json();
                    if (job === current) finish(T("Проверьте output/audio", "Check output/audio"), h[current.pid]?.outputs?.["8"]?.audio?.[0]);
                } catch (e) { if (job === current) finish(e.message); }
            });
            paint(T("ИИ слушает микс и сочиняет продолжение…", "AI is listening to the mix and composing…"));
            const accepted = await post("/prompt",{prompt,prompt_id:current.pid,client_id:api.clientId ?? api.initialClientId});
            current.pid = accepted.prompt_id || current.pid;
            cancel.disabled = false;
        } catch (e) { if (job === current) finish(String(e.message)); }
    }
    cancel.onclick = async () => {
        const current = job;
        if (!current) return;
        if (current.phase === "download") { finish(T("Остановлено", "Stopped")); return; }
        try {
            const r = await api.fetchApi("/jobs/" + encodeURIComponent(current.pid) + "/cancel",{method:"POST"});
            if (!r.ok) throw Error(`HTTP ${r.status}`);
            if (job === current) finish(T("Остановлено", "Stopped"));
        } catch (e) { status.textContent = e.message; }
    };
    close.onclick = () => { player.pause(); panel.style.display = "none"; layout(); };
    more.onclick = () => run(true);
    button.onclick = () => run(false);
    if (last) queueMicrotask(() => { if (!dead) paint(last.filename); });
    return {length, pause:() => player.pause(),
        reset() {
            if (job) return false;
            close.onclick();
            last = node.__nasResult = null;
            length.value = "8"; length.onchange();
            player.removeAttribute("src");
            return true;
        },
        dispose() { dead = true; player.pause(); cleanup(); }};
}
