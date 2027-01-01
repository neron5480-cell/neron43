import { addStudioWidget, FOOTER_H } from "./neron_common.js";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { makeUserSized, makeHelpReset, T, LANG, langSwitcher, relocalize } from "./neron_common.js";

// ============================================================================
//  Neron Video Combine
//  После Queue готовое видео появляется прямо на ноде: со звуком, с перемоткой
//  и во весь размер ноды. Файл сохраняется в output/Neron_Videos.
// ============================================================================

const PANEL_H = 300;

function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

function injectStyles() {
    if (document.getElementById("neron-vc-styles")) return;
    const s = document.createElement("style");
    s.id = "neron-vc-styles";
    s.textContent = `
.nv-root{box-sizing:border-box;width:100%;height:${PANEL_H}px;padding:8px;background:var(--nt-panel,#1b1d23);border-radius:8px;
  font-family:"Segoe UI",Arial,sans-serif;color:var(--nt-text,#cfd2d8);display:flex;flex-direction:column;gap:6px;overflow:hidden}
.nv-box{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:var(--nt-well,#101216);border-radius:6px;overflow:hidden}
.nv-box video{max-width:100%;max-height:100%;display:none;background:#000}
.nv-hint{font-size:11px;color:var(--nt-muted,#8b90a0);text-align:center;padding:0 12px;line-height:1.5}
.nv-info{flex:none;font-size:10px;color:var(--nt-muted,#8b90a0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;
    document.head.appendChild(s);
}

function setupVideoCombine(node) {
    injectStyles();
    const root = el("div", "nv-root");
    const box = el("div", "nv-box");
    const video = document.createElement("video");
    video.controls = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    const hint = el("div", "nv-hint", T("Подключите video, images или bus (шину проекта Neron) и нажмите Queue. Результат появится здесь.", "Wire video, images or bus (a Neron project bus) and press Queue. The result appears here."));
    box.appendChild(video);
    box.appendChild(hint);
    const info = el("div", "nv-info", "");
    const bar = el("div", "nv-bar");
    bar.style.cssText = "display:flex;align-items:center;justify-content:flex-end;flex:none;gap:6px";
    const getW = (name) => (node.widgets || []).find((x) => x.name === name);
    const setW = (name, v) => {
        const w = getW(name);
        if (!w) return;
        w.value = v;
        if (typeof w.callback === "function") { try { w.callback(v); } catch (e) { /* ок */ } }
    };
    bar.appendChild(makeHelpReset({
        guide: "NeronAudioVideoCombine",
        titleRu: "💾 Видео и звук (Video Combine)",
        titleEn: "💾 Video & audio (Video Combine)",
        helpRu: "<b>💾 Видео и звук</b><br>Собирает готовое видео из клипа и звука и сохраняет его в <b>output/Neron_Videos</b>."
            + "<ul><li>Подключите <b>video</b> (ролик или монтаж из Поля) и <b>audio</b> (звук из Пульта или Поля).</li>"
            + "<li><b>fps</b> — кадров в секунду для монтажа без готового fps.</li>"
            + "<li><b>filename_prefix</b> — начало имени файла.</li>"
            + "<li><b>format</b> — «mp4 как есть» просто копирует поток без перекодирования; «mp4 (h264)» перекодирует (если нужен точный fps или другой кодек).</li>"
            + "<li><b>quality_crf</b> — качество: меньше = лучше (18 — хорошее).</li>"
            + "<li>Нажмите <b>▶ Queue</b> в ComfyUI — результат появится прямо в ноде.</li></ul>",
        helpEn: "<b>💾 Video & audio</b><br>Builds a finished video from a clip and a sound and saves it into <b>output/Neron_Videos</b>."
            + "<ul><li>Wire <b>video</b> (a clip or an edit from the Field) and <b>audio</b> (sound from the Pult or Field).</li>"
            + "<li><b>fps</b> — frames per second for an edit without a ready fps.</li>"
            + "<li><b>filename_prefix</b> — the start of the file name.</li>"
            + "<li><b>format</b> — \"mp4 as is\" copies the stream without re-encoding; \"mp4 (h264)\" re-encodes (for an exact fps or another codec).</li>"
            + "<li><b>quality_crf</b> — quality: lower = better (18 is good).</li>"
            + "<li>Press <b>▶ Queue</b> in ComfyUI — the result appears right in the node.</li></ul>",
        resetTitleRu: "Сброс: имя Neron_Video, mp4 как есть, CRF 18, 24 fps",
        resetTitleEn: "Reset: name Neron_Video, mp4 as is, CRF 18, 24 fps",
        onReset: () => {
            setW("filename_prefix", "Neron_Video");
            const fmt = getW("format");
            if (fmt && Array.isArray(fmt.options && fmt.options.values) && fmt.options.values.length) fmt.value = fmt.options.values[0];
            else setW("format", "mp4 (как есть, без перекодирования)");
            setW("quality_crf", 18);
            setW("fps", 24);
            info.textContent = T("Настройки сброшены: Neron_Video · mp4 как есть · CRF 18 · 24 fps", "Settings reset: Neron_Video · mp4 as is · CRF 18 · 24 fps");
            info.title = info.textContent;
            if (typeof node.setDirtyCanvas === "function") node.setDirtyCanvas(true, true);
        },
    }));
    bar.appendChild(langSwitcher());
    root.appendChild(bar);
    root.appendChild(box);
    root.appendChild(info);
    // стрелки и пробел внутри плеера не должны управлять схемой
    root.addEventListener("keydown", (e) => e.stopPropagation());

    const dom = addStudioWidget(node, "neron_video_player", "neron_video_player", root, {
        serialize: false,
        hideOnZoom: false,
    });
    // размер задаёт пользователь: плеер растёт вместе с нодой
    makeUserSized(node, dom, root, { minH: 140, autoH: () => PANEL_H });

    node.neronShowVideo = (f) => {
        if (!f) {
            video.pause();
            video.removeAttribute("src");
            video.load();
            video.style.display = "none";
            hint.style.display = "block";
            hint.textContent = T("Звук готов. Для клипа добавьте видео на Пульт или Поле.",
                "Audio is ready. Add video to the mixer or Field to make a clip.");
            info.textContent = "";
            return;
        }
        const q = `/view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder || "")}&type=${encodeURIComponent(f.type || "output")}&t=${Date.now()}`;
        video.src = typeof api.apiURL === "function" ? api.apiURL(q) : q;
        video.style.display = "block";
        hint.style.display = "none";
        info.textContent = T(`Сохранено: output/${f.subfolder ? f.subfolder + "/" : ""}${f.filename}`, `Saved: output/${f.subfolder ? f.subfolder + "/" : ""}${f.filename}`);
        info.title = info.textContent;
        const p = video.play();
        if (p && p.catch) p.catch(() => {});
    };
    node.neronDisposeVideo = () => { try { video.pause(); video.removeAttribute("src"); video.load(); } catch (e) { /* ок */ } };

    const wanted = node.computeSize ? node.computeSize() : [420, 460];
    node.setSize([Math.max(wanted[0], 420), Math.max(wanted[1], PANEL_H + 220)]);
}

app.registerExtension({
    // своё имя: в других пакетах может лежать старая копия с прежним именем NeronAudio.VideoCombineUI / own name: other packs may ship an old copy
    name: "NeronAudioStudio.VideoCombineUI",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "NeronAudioVideoCombine") return;

        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
            relocalize(this, setupVideoCombine);
            return r;
        };

        const onExecuted = nodeType.prototype.onExecuted;
        nodeType.prototype.onExecuted = function (message) {
            const r = onExecuted ? onExecuted.apply(this, arguments) : undefined;
            const list = message && message.neron_video;
            if (Array.isArray(list) && this.neronShowVideo) this.neronShowVideo(list[0]);
            return r;
        };

        const onRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            if (this.neronDisposeVideo) this.neronDisposeVideo();
            return onRemoved ? onRemoved.apply(this, arguments) : undefined;
        };
    },
});
