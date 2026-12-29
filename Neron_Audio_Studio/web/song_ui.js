import { addStudioWidget, FOOTER_H } from "./neron_common.js";
import { quickStart } from "./studio_help.js";
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { makeUserSized, makeHelpReset, T, LANG, langSwitcher, relocalize, el } from "./neron_common.js";

// ============================================================================
//  Neron Song Generator / Генератор песен 🎵
//  RU: Пишем песню словами. Идея + стиль + настроение + язык вокала -> «✨ Придумать текст»
//      (LLM-директор напишет название, описание звука и слова; без LLM — шаблоны) -> «🎵 Создать
//      песню» (панель сама отправляет граф ACE Music v1 Flash в ComfyUI) -> плеер и «🎛 Открыть
//      в студии» (переход к Пульту). «🔁 Ещё дубль» — тот же текст,
//      новый seed. Язык интерфейса (RU/EN) и язык вокала — независимые переключатели.
//  EN: Write a song with words. Idea + style + mood + vocal language -> "✨ Write lyrics"
//      (the LLM director writes title, sound caption and lyrics; without an LLM — templates) ->
//      "🎵 Create song" (the panel submits the ACE Music v1 Flash graph by itself) -> player and
//      "🎛 Open in Studio" (go to the mixer). "🔁 Another take" —
//      same words, new seed. Interface language (RU/EN) and vocal language are independent.
// ============================================================================

const NODE = "NeronSongGenerator";
const DUR_MIN = 20, DUR_MAX = 300, DUR_DEF = 90;
const TEXT_MAX = 3900;

const STYLES = [
    ["auto", "Авто", "Auto"], ["pop", "Поп", "Pop"], ["rock", "Рок", "Rock"], ["hiphop", "Хип-хоп", "Hip-hop"],
    ["electronic", "Электроника", "Electronic"], ["rnb", "R&B / Соул", "R&B / Soul"], ["indie", "Инди", "Indie"],
    ["folk", "Фолк / Акустика", "Folk / Acoustic"], ["metal", "Метал", "Metal"], ["jazz", "Джаз", "Jazz"],
    ["lofi", "Lo-Fi", "Lo-Fi"], ["disco", "Диско / Фанк", "Disco / Funk"], ["country", "Кантри", "Country"],
];
const MOODS = [
    ["auto", "Авто", "Auto"], ["happy", "Весёлое", "Happy"], ["sad", "Грустное", "Sad"],
    ["energetic", "Энергичное", "Energetic"], ["calm", "Спокойное", "Calm"], ["romantic", "Романтичное", "Romantic"],
    ["epic", "Эпичное", "Epic"], ["dark", "Мрачное", "Dark"], ["funny", "Смешное", "Funny"],
];
const PRESETS = [
    { icon: "🌊", lru: "Летний хит", len: "Summer hit", style: "pop", mood: "happy",
        ru: "Летний хит про море, закат и компанию друзей", en: "A summer hit about the sea, a sunset and friends" },
    { icon: "💔", lru: "Баллада", len: "Ballad", style: "indie", mood: "sad",
        ru: "Грустная баллада о расставании и памяти о любви", en: "A sad ballad about saying goodbye and remembering love" },
    { icon: "🎸", lru: "Рок-гимн", len: "Rock anthem", style: "rock", mood: "epic",
        ru: "Рок-гимн для стадиона о том, как подняться после падения", en: "A stadium rock anthem about rising after a fall" },
    { icon: "🪩", lru: "Танцы", len: "Dance", style: "electronic", mood: "energetic",
        ru: "Танцевальный трек для ночной вечеринки до рассвета", en: "A dance track for a late-night party until sunrise" },
    { icon: "🌙", lru: "Колыбельная", len: "Lullaby", style: "folk", mood: "calm",
        ru: "Тёплая колыбельная для малыша про звёзды и сон", en: "A warm lullaby for a baby about stars and sleep" },
    { icon: "🎤", lru: "Рэп", len: "Rap", style: "hiphop", mood: "dark",
        ru: "Дерзкий рэп о большом городе, мечте и своём пути", en: "A bold rap about the big city, a dream and finding your own way" },
];
// шаги графа ACE Music Flash: id ноды -> что происходит
const STEPS = {
    "1": ["Загружаю модель ACE Music Flash… (первый раз долго)", "Loading the ACE Music Flash model… (slow the first time)"],
    "2": ["Пишу ноты и аранжировку (ABC)…", "Writing the score and arrangement (ABC)…"],
    "3": ["Придумываю музыкальные токены…", "Writing music tokens…"],
    "6": ["Свожу звук (сэмплер)…", "Rendering audio (sampler)…"],
    "7": ["Декодирую звук…", "Decoding audio…"],
    "8": ["Сохраняю файл…", "Saving the file…"],
};

function injectStyles() {
    if (document.getElementById("neron-song-styles")) return;
    const s = document.createElement("style");
    s.id = "neron-song-styles";
    s.textContent = `
.nsg-root{box-sizing:border-box;width:100%;padding:8px 10px;background:var(--nt-panel,#1b1d23);border-radius:8px;
  font-family:"Segoe UI",Arial,sans-serif;color:var(--nt-text,#cfd2d8);user-select:none;overflow:hidden}
.nsg-body{display:flex;flex-direction:column;gap:6px}
.nsg-top{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:24px}
.nsg-title{font-size:12px;font-weight:800;color:var(--nt-bright,#ffd166);letter-spacing:.4px;white-space:nowrap}
.nsg-sp{flex:1;min-width:6px}
.nsg-chip{font-size:10px;font-weight:700;padding:2px 7px;border-radius:9px;border:1px solid var(--nt-line2,#3a3d46);
  color:var(--nt-muted2,#9aa0ae);white-space:nowrap;cursor:help}
.nsg-chip.ok{color:#7ee08a;border-color:#2f6b3a;background:#16281c}
.nsg-chip.bad{color:#ff9a9a;border-color:#7a3a3a;background:#2a1717}
.nsg-chip.warn{color:#ffd166;border-color:#6b5a2a;background:#282214}
.nsg-btn{height:28px;padding:0 12px;border:none;border-radius:6px;color:#fff;font-size:11px;font-weight:800;cursor:pointer;
  line-height:28px;background:var(--nt-btn,#4a4e5a);white-space:nowrap;font-family:inherit;flex:none}
.nsg-btn:hover{filter:brightness(1.15)}
.nsg-btn:disabled{opacity:.45;cursor:default;filter:none}
.nsg-pre{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.nsg-lbl{font-size:10px;font-weight:700;color:var(--nt-muted,#8b90a0);letter-spacing:.5px;white-space:nowrap}
.nsg-pre button{height:22px;padding:0 8px;border:1px solid var(--nt-line2,#3a3d46);border-radius:11px;background:var(--nt-input,#23252b);
  color:var(--nt-text,#cfd2d8);font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap;font-family:inherit}
.nsg-pre button:hover{border-color:var(--nt-bright,#ffd166);color:var(--nt-bright,#ffd166)}
.nsg-ta,.nsg-in,.nsg-sel{box-sizing:border-box;background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8);
  border:1px solid var(--nt-line,#33363e);border-radius:5px;font-size:12px;font-family:inherit;outline:none;padding:5px 7px;user-select:text}
.nsg-ta{width:100%;resize:none;line-height:1.4;display:block}
.nsg-ta:focus,.nsg-in:focus,.nsg-sel:focus{border-color:#6b4fb3}
.nsg-in{flex:1;min-width:80px;height:26px;padding:0 8px}
.nsg-sel{height:24px;padding:0 4px;font-size:11px}
.nsg-sel option{background:var(--nt-input,#23252b);color:var(--nt-text,#cfd2d8)}
.nsg-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.nsg-seg{display:inline-flex;border-radius:6px;overflow:hidden;border:1px solid var(--nt-line2,#3a3d46);flex:none}
.nsg-seg button{height:24px;padding:0 9px;border:none;background:var(--nt-input,#17181c);color:var(--nt-muted,#9aa0ae);
  font-size:10px;font-weight:800;cursor:pointer;white-space:nowrap;font-family:inherit}
.nsg-seg button:hover{color:var(--nt-text,#cfd2d8)}
.nsg-seg button.on{background:#3fa34d;color:#fff}
.nsg-seg button.on.inst{background:#7c5cd6}
.nsg-rng{flex:1;min-width:90px;height:20px;accent-color:#ffd166;cursor:pointer}
.nsg-val{font-size:11px;font-weight:700;color:var(--nt-bright,#ffd166);min-width:44px;text-align:right;white-space:nowrap}
.nsg-block{display:flex;flex-direction:column;gap:3px}
.nsg-hd{display:flex;align-items:center;gap:6px}
.nsg-cnt{margin-left:auto;font-size:10px;color:var(--nt-muted,#8b90a0);white-space:nowrap}
.nsg-cnt.over{color:#ff8a8a;font-weight:700}
.nsg-note{font-size:11px;color:var(--nt-muted2,#9aa0ae);padding:4px 2px;line-height:1.4}
.nsg-res{display:none;flex-direction:column;gap:4px}
.nsg-audio{width:100%;height:34px;display:block}
.nsg-last{font-size:11px;color:var(--nt-muted2,#9aa0ae);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nsg-status{font-size:11px;line-height:1.35;color:var(--nt-muted2,#9aa0ae);white-space:normal;user-select:text;min-height:15px}
.nsg-status.err{color:#ff9a9a}
.nsg-help{font-size:11px;line-height:1.5;color:var(--nt-text,#cfd2d8);background:var(--nt-input,#23252b);
  border:1px solid var(--nt-line,#33363e);border-radius:6px;padding:8px 10px;display:none;user-select:text}
.nsg-help b{color:var(--nt-bright,#ffd166)}
.nsg-mode{display:inline-flex;border-radius:11px;overflow:hidden;border:1px solid var(--nt-line2,#3a3d46);flex:none}
.nsg-mode button{height:22px;padding:0 8px;border:none;background:var(--nt-input,#23252b);color:var(--nt-muted,#9aa0ae);
  font-size:10px;font-weight:800;cursor:pointer;white-space:nowrap;font-family:inherit}
.nsg-mode button:hover{color:var(--nt-text,#cfd2d8)}
.nsg-mode button.on{background:#7c5cd6;color:#fff}
.nsg-btn.nsg-big{height:40px;line-height:40px;font-size:14px;padding:0 18px;flex:1;border-radius:8px}
.nsg-hint{font-size:11px;color:var(--nt-muted2,#9aa0ae);line-height:1.4}
`;
    document.head.appendChild(s);
}

function setupSongUI(node) {
    injectStyles();
    const widgets = node.widgets || [];
    const stW = widgets.find((w) => w.name === "song_json");
    if (stW) { stW.type = "hidden"; stW.hidden = true; stW.computeSize = () => [0, -4]; }

    const readStore = () => {
        try {
            const o = JSON.parse(stW ? stW.value : "{}");
            return o && typeof o === "object" ? o : {};
        } catch (e) { return {}; }
    };
    const DEFAULTS = { idea: "", style: "auto", mood: "auto", vocalLang: "en", instrumental: false,
        duration: DUR_DEF, title: "", caption: "", lyrics: "", simple: true, engine: "flash" };
    const S = Object.assign({}, DEFAULTS, readStore().state || {});
    S.simple = S.simple !== false;
    S.duration = Math.max(DUR_MIN, Math.min(DUR_MAX, Math.round((Number(S.duration) || DUR_DEF) / 5) * 5));
    if (S.vocalLang !== "ru") S.vocalLang = "en";
    if (!STYLES.some((x) => x[0] === S.style)) S.style = "auto";
    if (!MOODS.some((x) => x[0] === S.mood)) S.mood = "auto";
    S.instrumental = !!S.instrumental;
    ["idea", "title", "caption", "lyrics"].forEach((k) => { S[k] = String(S[k] || ""); });

    let store = readStore();
    let lastRequest = store.last_request || "";
    let last = store.last_file && typeof store.last_file === "object" && store.last_file.name ? store.last_file : null;
    let lastInfo = { title: store.last_title || "", seed: store.last_seed ?? null,
        duration: Number(store.last_duration) || 0, source: store.last_source || "" };

    let alive = true, info = null, busy = false, busyDirect = false;
    let curPid = "", pending = null, runId = 0, watchEvs = null, sizer = null;

    // ---------- размер панели ----------

    const root = el("div", "nsg-root");
    const body = el("div", "nsg-body");
    root.appendChild(body);
    const fit = () => { if (sizer && alive) sizer.fit(); };

    // ---------- шапка ----------

    const top = el("div", "nsg-top");
    top.appendChild(el("span", "nsg-title", "🎵 " + T("ГЕНЕРАТОР ПЕСЕН", "SONG GENERATOR")));
    const aceChip = el("span", "nsg-chip", "ACE: …");
    const llmChip = el("span", "nsg-chip", "LLM: …");
    top.appendChild(aceChip);
    top.appendChild(llmChip);
    const engine = el("select", "nsg-sel nas-engine");
    engine.title = T("Быстро: ACE Music Flash. Качество: ACE-Step 1.5 XL SFT, 50 шагов.", "Fast: ACE Music Flash. Quality: ACE-Step 1.5 XL SFT, 50 steps.");
    engine.setAttribute("aria-label", T("Модель музыки", "Music model"));
    engine.add(new Option(T("Быстро · Flash", "Fast · Flash"), "flash"));
    engine.add(new Option(T("Качество · XL", "Quality · XL"), "xl"));
    engine.onchange = () => { S.engine = engine.value; save(); paintInfo(); fit(); };
    top.appendChild(engine);
    const modelsBtn = el("button", "nas-models", T("Модели", "Models"));
    top.appendChild(modelsBtn);
    modelsBtn.onclick = async () => {
        if (modelsBtn.disabled) return;
        modelsBtn.disabled = true;
        try {
            await refreshInfo();
            const url = "/neron_audio/setup";
            const read = async options => {
                const response = await api.fetchApi(url, options);
                if (!response.ok) throw Error(T("Откройте ComfyUI локально и перезапустите сервер.", "Restart ComfyUI and open it locally."));
                return response.json();
            };
            let job = await read();
            if (!job.running) {
                const xl = S.engine === "xl";
                const selected = xl ? info?.xl : info?.ace;
                if (!selected || selected.missing_nodes?.length) throw Error(T("Обновите ComfyUI для ACE Music.", "Update ComfyUI for ACE Music."));
                if (selected.ready && info.llm.ready) {
                    setStatus(T("ACE и Qwen уже установлены.", "ACE and Qwen are installed."));
                    return;
                }
                const files = [];
                if (!selected.ready) files.push(xl ? `ACE-Step 1.5 XL SFT · ${selected.size_gb} GB` : "ACE Music Flash · 6.92 GB");
                if (!info.llm.model) files.push("Qwen 3.5 9B · 5.68 GB");
                if (!info.llm.exe) files.push(T("llama-server (llama.cpp под вашу видеокарту, ~0,2–0,4 ГБ + CUDA-библиотеки ~0,4 ГБ)",
                    "llama-server (llama.cpp build for your GPU, ~0.2–0.4 GB + CUDA libraries ~0.4 GB)"));
                if (!confirm(T("Скачать недостающие компоненты с Hugging Face и GitHub?", "Download missing components from Hugging Face and GitHub?") + "\n\n" + files.join("\n"))) return;
                const full = !info.llm.ready && (job.win || !!info.llm.exe);
                if (!full && !info.llm.ready && selected.ready) throw Error(T("Установите runtime/llama-server вручную.", "Install runtime/llama-server manually."));
                job = await read({method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({full,xl})});
            }
            while (job.running && alive) {
                setStatus(T("Загрузка: ", "Downloading: ") + job.file + " · " + job.percent + "%");
                await new Promise(resolve => setTimeout(resolve, 1200));
                job = await read();
            }
            if (!alive) return;
            await refreshInfo();
            if (job.error) throw Error(job.error);
            setStatus((S.engine === "xl" ? info?.xl : info?.ace)?.ready && info.llm.ready ? T("ACE и Qwen готовы.", "ACE and Qwen are ready.") :
                T("Проверьте индикаторы ACE и LLM. Для LLM нужен runtime/llama-server.", "Check ACE and LLM status. LLM requires runtime/llama-server."));
        } catch (e) { if (alive) setStatus(e.message, true); }
        finally { modelsBtn.disabled = false; }
    };
    top.appendChild(el("span", "nsg-sp"));
    const modeSeg = el("span", "nsg-mode");
    const modeSimple = el("button", "", "🙂 " + T("ПРОСТО", "SIMPLE"));
    const modeExpert = el("button", "", "⚙ " + T("ПОДРОБНО", "DETAILED"));
    modeSimple.title = T("Одна кнопка: опишите идею — слова придумает директор, споёт ACE. Поля для правки скрыты.",
        "One button: describe the idea — the director writes the words and ACE sings. Editing fields are hidden.");
    modeExpert.title = T("Все поля видны: название, описание звука, текст песни — можно править руками.",
        "All fields are visible: title, sound description, lyrics — edit them by hand.");
    modeSeg.appendChild(modeSimple);
    modeSeg.appendChild(modeExpert);
    top.appendChild(modeSeg);
    const helpBtn = el("button", "nsg-btn", T("Справка", "Help"));
    helpBtn.style.background = "#4a4e5a";
    helpBtn.style.height = "24px";
    helpBtn.style.lineHeight = "24px";
    helpBtn.title = T("Как это работает — 4 шага", "How it works — 4 steps");
    top.appendChild(langSwitcher());
    top.appendChild(helpBtn);
    top.appendChild(makeHelpReset({
        resetTitleRu: "Сброс: очистить плеер и поля песни, выбрать «Авто», 90 секунд и простой режим",
        resetTitleEn: "Reset: clear the player and song fields, select Auto, 90 seconds and simple mode",
        onReset: () => resetDefaults(),
    }));
    body.appendChild(top);

    const help = el("div", "nsg-help");
    const HELP_FULL = LANG.cur === "en"
        ? ("<b>4 steps.</b><br>"
            + "<b>1.</b> Describe your idea in your own words (or press a preset chip) and press <b>✨ Write lyrics</b>: "
            + "the LLM director writes the title, the sound description and the words. No LLM — simple templates are used.<br>"
            + "<b>2.</b> Check the fields: <b>Sound (caption)</b> stays in English (genre, mood, instruments, voice), "
            + "<b>Lyrics</b> are in the vocal language. For instrumental music no lyrics are needed.<br>"
            + "<b>3.</b> <b>🎵 Create song</b> — Flash or XL builds the track right in ComfyUI (the first run is slower: "
            + "the model loads). <b>🔁 Another take</b> — same words, new seed, a different version.<br>"
            + "<b>4.</b> <b>🎛 Open in Studio</b> takes you to the mixer. Press Play. Turn off S on the song channel to mix other tracks in.<br>"
            + "Model: <b>ace_music_v1_flash_int8_convrot.safetensors</b> (~6.9 GB) in <b>models/checkpoints</b>.")
        : ("<b>4 шага.</b><br>"
            + "<b>1.</b> Опишите идею своими словами (или нажмите пресет) и нажмите <b>✨ Придумать текст</b>: "
            + "LLM-директор напишет название, описание звука и слова. Нет LLM — сработают простые шаблоны.<br>"
            + "<b>2.</b> Проверьте поля: <b>Звук (caption)</b> — по-английски (жанр, настроение, инструменты, голос), "
            + "<b>Текст песни</b> — на языке вокала. Для инструментала слова не нужны.<br>"
            + "<b>3.</b> <b>🎵 Создать песню</b> — Flash или XL соберёт трек прямо в ComfyUI (первый запуск дольше: "
            + "грузится модель). <b>🔁 Ещё дубль</b> — те же слова, новый seed, другой вариант.<br>"
            + "<b>4.</b> <b>🎛 Открыть в студии</b> перенесёт вас к Пульту. Нажмите «Играть». Чтобы добавить другие дорожки, выключите S на канале песни.<br>"
            + "Модель: <b>ace_music_v1_flash_int8_convrot.safetensors</b> (~6.9 ГБ) в <b>models/checkpoints</b>.");
    const HELP_SIMPLE = LANG.cur === "en"
        ? ("<b>It is simple.</b><br>"
            + "Write what the song is about (or press a preset chip) and press <b>🎵 Create song</b>: the director invents the words, "
            + "Flash or XL sings them. Did not like it — <b>🔁 Another take</b>. Liked it — <b>🎛 Open in Studio</b>.<br>"
            + "Want to edit the words or the sound description yourself? Switch to <b>⚙ Detailed</b> on top.<br>"
            + "Model: <b>ace_music_v1_flash_int8_convrot.safetensors</b> (~6.9 GB) in <b>models/checkpoints</b>.")
        : ("<b>Всё просто.</b><br>"
            + "Напишите, о чём песня (или нажмите пресет), и нажмите <b>🎵 Создать песню</b>: слова придумает музыкальный директор, "
            + "а Flash или XL споёт. Не понравилось — <b>🔁 Ещё дубль</b>. Понравилось — <b>🎛 Открыть в студии</b>.<br>"
            + "Хотите сами поправить слова или описание звука? Переключите <b>⚙ Подробно</b> в шапке.<br>"
            + "Модель: <b>ace_music_v1_flash_int8_convrot.safetensors</b> (~6.9 ГБ) в <b>models/checkpoints</b>.");
    help.innerHTML = quickStart("NeronSongGenerator") + (S.simple ? HELP_SIMPLE : HELP_FULL);
    body.appendChild(help);
    helpBtn.addEventListener("click", () => {
        help.style.display = help.style.display === "block" ? "none" : "block";
        helpBtn.style.background = help.style.display === "block" ? "#7c5cd6" : "#4a4e5a";
        fit();
    });

    // ---------- состояние виджета song_json ----------

    function save() {
        if (!stW) return;
        const o = readStore();
        o.state = { idea: S.idea, style: S.style, mood: S.mood, vocalLang: S.vocalLang, instrumental: !!S.instrumental,
            duration: S.duration, title: S.title, caption: S.caption, lyrics: S.lyrics, simple: !!S.simple, engine: S.engine };
        if (last) {
            o.last_request = lastRequest;
            o.last_file = { name: last.name, subfolder: last.subfolder || "", type: last.type || "output" };
            o.last_title = lastInfo.title || "";
            o.last_seed = lastInfo.seed ?? null;
            o.last_duration = lastInfo.duration || 0;
            o.last_source = lastInfo.source || "";
        }
        stW.value = JSON.stringify(o);
    }

    // ---------- 1. идея и пресеты ----------

    const preRow = el("div", "nsg-pre");
    preRow.appendChild(el("span", "nsg-lbl", T("ИДЕЯ:", "IDEA:")));
    for (const p of PRESETS) {
        const b = el("button", "", `${p.icon} ${T(p.lru, p.len)}`);
        b.title = T(p.ru, p.en);
        b.addEventListener("click", () => {
            S.idea = LANG.cur === "en" ? p.en : p.ru;
            S.style = p.style;
            S.mood = p.mood;
            ideaEl.value = S.idea;
            styleSel.value = S.style;
            moodSel.value = S.mood;
            save();
        });
        preRow.appendChild(b);
    }
    body.appendChild(preRow);

    const ideaEl = el("textarea", "nsg-ta");
    ideaEl.rows = 2;
    ideaEl.style.height = "46px";
    ideaEl.placeholder = T("О чём песня и как она звучит? Например: «Встреча под дождём. Соул, 88 BPM, тёплый бас, рояль, нежный вокал».",
        "What’s the story and sound? Try “A chance meeting in the rain. Soul, 88 BPM, warm bass, piano and soft vocals.”");
    ideaEl.addEventListener("keydown", (e) => e.stopPropagation());
    ideaEl.addEventListener("wheel", (e) => e.stopPropagation());
    ideaEl.addEventListener("input", () => { S.idea = ideaEl.value; save(); });
    body.appendChild(ideaEl);

    // ---------- 2. стиль, настроение, вокал, длительность ----------

    const mkSel = (options, value) => {
        const s = el("select", "nsg-sel");
        for (const o of options) {
            const opt = el("option", "", T(o[1], o[2]));
            opt.value = o[0];
            s.appendChild(opt);
        }
        s.value = value;
        s.addEventListener("keydown", (e) => e.stopPropagation());
        s.addEventListener("wheel", (e) => e.stopPropagation());
        return s;
    };
    const styleRow = el("div", "nsg-row");
    styleRow.appendChild(el("span", "nsg-lbl", T("СТИЛЬ", "STYLE")));
    const styleSel = mkSel(STYLES, S.style);
    styleSel.addEventListener("change", () => { S.style = styleSel.value; save(); });
    styleRow.appendChild(styleSel);
    styleRow.appendChild(el("span", "nsg-lbl", T("НАСТРОЕНИЕ", "MOOD")));
    const moodSel = mkSel(MOODS, S.mood);
    moodSel.addEventListener("change", () => { S.mood = moodSel.value; save(); });
    styleRow.appendChild(moodSel);
    body.appendChild(styleRow);
    const langSel = mkSel([["en", "🇬🇧 English", "🇬🇧 English"], ["ru", "🇷🇺 Русский", "🇷🇺 Русский"]], S.vocalLang);
    langSel.title = T("Язык, на котором поёт певец (не зависит от языка интерфейса). English — основной, русский поддерживается.",
        "The language the singer sings in (independent of the interface language). English is primary, Russian is supported.");
    langSel.addEventListener("change", () => { S.vocalLang = langSel.value; save(); });

    const ctl2 = el("div", "nsg-row");
    const vocSeg = el("span", "nsg-seg");
    const vocOn = el("button", "", "🎤 " + T("С ВОКАЛОМ", "VOCALS"));
    const vocOff = el("button", "inst", "🎹 " + T("БЕЗ ВОКАЛА", "INSTRUMENTAL"));
    vocOn.title = T("Певец поёт слова из поля «Текст песни»", "A singer performs the words from the Lyrics field");
    vocOff.title = T("Только музыка, без голоса", "Music only, no voice");
    vocSeg.appendChild(vocOn);
    vocSeg.appendChild(vocOff);
    ctl2.appendChild(vocSeg);
    ctl2.appendChild(el("span", "nsg-lbl", T("ПОЁТ", "SINGING IN")));
    ctl2.appendChild(langSel);
    ctl2.appendChild(el("span", "nsg-sp"));
    ctl2.appendChild(el("span", "nsg-lbl", T("ДЛИТЕЛЬНОСТЬ", "LENGTH")));
    const durRng = el("input", "nsg-rng");
    durRng.type = "range";
    durRng.min = String(DUR_MIN);
    durRng.max = String(DUR_MAX);
    durRng.step = "5";
    durRng.value = String(S.duration);
    durRng.title = T("Максимальная длина песни в секундах: модель может закончить раньше", "Maximum song length in seconds: the model may finish earlier");
    const durVal = el("span", "nsg-val", S.duration + T(" с", " s"));
    durRng.addEventListener("input", () => {
        S.duration = Math.round(Number(durRng.value) || DUR_DEF);
        durVal.textContent = S.duration + T(" с", " s");
        save();
    });
    durRng.addEventListener("keydown", (e) => e.stopPropagation());
    durRng.addEventListener("wheel", (e) => e.stopPropagation());
    ctl2.appendChild(durRng);
    ctl2.appendChild(durVal);
    body.appendChild(ctl2);

    // ---------- 3. кнопки ----------

    const acts = el("div", "nsg-row");
    const mkBtn = (text, color, title) => {
        const b = el("button", "nsg-btn", text);
        b.style.background = color;
        b.title = title || "";
        acts.appendChild(b);
        return b;
    };
    const btnIdea = mkBtn("✨ " + T("ПРИДУМАТЬ ТЕКСТ", "WRITE LYRICS"), "#7c5cd6",
        T("LLM-директор придумает название, описание звука и слова по вашей идее (без LLM — по шаблону)",
            "The LLM director writes the title, sound description and lyrics from your idea (template without an LLM)"));
    const btnGo = mkBtn("🎵 " + T("СОЗДАТЬ ПЕСНЮ", "CREATE SONG"), "#3fa34d",
        T("Создать песню. Для нового варианта с теми же настройками нажмите «Ещё дубль».", "Create a song. Use Another take for a new version with the same settings."));
    const btnAgain = mkBtn("🔁 " + T("ЕЩЁ ДУБЛЬ", "ANOTHER TAKE"), "#3b6fb6",
        T("Тот же текст и настройки, новый seed — другой вариант песни", "Same words and settings, new seed — another version of the song"));
    const btnStop = mkBtn("⏹ " + T("СТОП", "STOP"), "#b3414a",
        T("Остановить генерацию", "Stop the generation"));
    btnStop.style.visibility = "hidden";
    body.appendChild(acts);
    const simpleNote = el("div", "nsg-hint", T("Нажмите одну кнопку — директор придумает слова, ACE споёт. Хотите править слова и описание звука — переключите «⚙ Подробно» в шапке.",
        "Press one button — the director writes the words, ACE sings. To edit lyrics and the sound description, switch to “⚙ Detailed” on top."));
    body.appendChild(simpleNote);

    // ---------- 4. поля песни ----------

    const titleRow = el("div", "nsg-row");
    titleRow.appendChild(el("span", "nsg-lbl", T("НАЗВАНИЕ", "TITLE")));
    const titleEl = el("input", "nsg-in");
    titleEl.type = "text";
    titleEl.placeholder = T("Название песни", "Song title");
    titleEl.addEventListener("keydown", (e) => e.stopPropagation());
    titleEl.addEventListener("wheel", (e) => e.stopPropagation());
    titleEl.addEventListener("input", () => { S.title = titleEl.value; save(); });
    titleRow.appendChild(titleEl);
    body.appendChild(titleRow);

    const capBox = el("div", "nsg-block");
    const capHd = el("div", "nsg-hd");
    capHd.appendChild(el("span", "nsg-lbl", T("ЗВУК (CAPTION, ENGLISH)", "SOUND (CAPTION, ENGLISH)")));
    const cnt = el("span", "nsg-cnt", "");
    capHd.appendChild(cnt);
    capBox.appendChild(capHd);
    const capEl = el("textarea", "nsg-ta");
    capEl.rows = 3;
    capEl.style.height = "62px";
    capEl.placeholder = T("Жанр, настроение, темп, инструменты, голос — по-английски. Например: Modern pop-rock anthem, 124 BPM, driving guitars, punchy drums, male English vocals…",
        "Genre, mood, tempo, instruments, voice — in English. For example: Modern pop-rock anthem, 124 BPM, driving guitars, punchy drums, male English vocals…");
    capEl.addEventListener("keydown", (e) => e.stopPropagation());
    capEl.addEventListener("wheel", (e) => e.stopPropagation());
    capBox.appendChild(capEl);
    body.appendChild(capBox);

    const lyrBox = el("div", "nsg-block");
    const lyrHd = el("div", "nsg-hd");
    lyrHd.appendChild(el("span", "nsg-lbl", T("ТЕКСТ ПЕСНИ (НА ЯЗЫКЕ ВОКАЛА)", "LYRICS (IN THE VOCAL LANGUAGE)")));
    lyrBox.appendChild(lyrHd);
    const lyrEl = el("textarea", "nsg-ta");
    lyrEl.rows = 8;
    lyrEl.style.height = "148px";
    lyrEl.placeholder = T("[Intro]\n\n[Verse 1]\n…\n\n[Chorus]\n…", "[Intro]\n\n[Verse 1]\n…\n\n[Chorus]\n…");
    lyrEl.addEventListener("keydown", (e) => e.stopPropagation());
    lyrEl.addEventListener("wheel", (e) => e.stopPropagation());
    lyrBox.appendChild(lyrEl);
    body.appendChild(lyrBox);
    const instNote = el("div", "nsg-note", T("Без вокала — слова не нужны: модель сыграет инструментал по описанию звука.",
        "Instrumental — no words needed: the model plays music that matches the sound description."));
    body.appendChild(instNote);

    // ---------- 5. результат ----------

    const resBox = el("div", "nsg-res");
    const audioEl = document.createElement("audio");
    audioEl.className = "nsg-audio";
    audioEl.controls = true;
    audioEl.preload = "metadata";
    audioEl.addEventListener("pointerdown", (e) => e.stopPropagation());
    audioEl.addEventListener("wheel", (e) => e.stopPropagation());
    resBox.appendChild(audioEl);
    const resRow = el("div", "nsg-row");
    const lastLbl = el("div", "nsg-last", "");
    lastLbl.style.flex = "1";
    const btnOpen = el("button", "nsg-btn", "🎛 " + T("ОТКРЫТЬ В СТУДИИ", "OPEN IN STUDIO"));
    btnOpen.style.background = "#d97706";
    btnOpen.style.height = "26px";
    btnOpen.style.lineHeight = "26px";
    btnOpen.title = T("Перейти к Пульту. Если провод снят, подключить песню.", "Go to the mixer. Reconnect the song if disconnected.");
    resRow.appendChild(lastLbl);
    resRow.appendChild(btnOpen);
    resBox.appendChild(resRow);
    body.appendChild(resBox);

    const status = el("div", "nsg-status", "");
    body.appendChild(status);

    // ---------- отображение ----------

    function setStatus(t, err) {
        status.textContent = t || "";
        status.title = t || "";
        status.className = "nsg-status" + (err ? " err" : "");
        fit();
    }

    function updateCounts() {
        const total = S.caption.length + (S.instrumental ? 0 : S.lyrics.length);
        cnt.textContent = `${total} / ${TEXT_MAX}`;
        cnt.classList.toggle("over", total > TEXT_MAX);
        cnt.title = T("Длина описания звука и текста вместе (лимит модели ACE — около 4000 символов)",
            "Length of the sound description plus lyrics (the ACE limit is about 4000 characters)");
    }

    function applyLayout() {
        const sm = !!S.simple, inst = !!S.instrumental;
        styleRow.style.display = sm ? "none" : "flex";
        titleRow.style.display = sm ? "none" : "flex";
        capBox.style.display = sm ? "none" : "flex";
        lyrBox.style.display = (sm || inst) ? "none" : "flex";
        instNote.style.display = (inst && !sm) ? "block" : "none";
        simpleNote.style.display = sm ? "block" : "none";
        btnIdea.style.display = sm ? "none" : "";
        btnAgain.style.display = (sm && !last) ? "none" : "";
        btnGo.classList.toggle("nsg-big", sm);
        modeSimple.classList.toggle("on", sm);
        modeExpert.classList.toggle("on", !sm);
        help.innerHTML = quickStart("NeronSongGenerator") + (sm ? HELP_SIMPLE : HELP_FULL);
        paintInfo();
        fit();
    }

    function paintVocal() {
        vocOn.classList.toggle("on", !S.instrumental);
        vocOff.classList.toggle("on", !!S.instrumental);
        updateCounts();
        applyLayout();
    }

    function syncFields() {
        engine.value = S.engine === "xl" ? "xl" : "flash";
        ideaEl.value = S.idea;
        titleEl.value = S.title;
        capEl.value = S.caption;
        lyrEl.value = S.lyrics;
        styleSel.value = S.style;
        moodSel.value = S.mood;
        langSel.value = S.vocalLang;
        durRng.value = String(S.duration);
        durVal.textContent = S.duration + T(" с", " s");
        paintVocal();
    }

    function showResult() {
        btnAgain.style.display = (S.simple && !last) ? "none" : "";
        if (!last) { resBox.style.display = "none"; return; }
        resBox.style.display = "flex";
        const q = `filename=${encodeURIComponent(last.name)}&subfolder=${encodeURIComponent(last.subfolder || "")}`
            + `&type=${encodeURIComponent(last.type || "output")}&t=${Date.now()}`;
        const url = api.apiURL("/view?" + q);
        audioEl.src = url;
        const bits = [lastInfo.title || last.name];
        audioEl.onloadedmetadata = () => {
            if (!Number.isFinite(audioEl.duration)) return;
            lastInfo.duration = audioEl.duration;
            lastLbl.textContent = [...bits, Math.round(audioEl.duration) + T(" с", " s")].join(" · ");
            save();
        };
        if (lastInfo.seed !== null && lastInfo.seed !== undefined && lastInfo.seed !== "") bits.push("seed " + lastInfo.seed);
        lastLbl.textContent = bits.join(" · ");
        lastLbl.title = (last.subfolder ? last.subfolder + "/" : "") + last.name;
    }

    function resetDefaults() {
        if (busy || busyDirect) {
            setStatus(T("Идёт генерация — дождитесь окончания или нажмите СТОП", "Generation is running — wait or press STOP"), true);
            return;
        }
        Object.assign(S, DEFAULTS);
        audioEl.pause();
        audioEl.onloadedmetadata = null;
        audioEl.removeAttribute("src");
        audioEl.load();
        last = null;
        lastRequest = "";
        lastInfo = { title: "", seed: null, duration: 0, source: "" };
        if (stW) stW.value = "{}";
        directDone = "";
        syncFields();
        showResult();
        applyLayout();
        save();
        setStatus(T("Настройки сброшены: поля пустые, стиль и настроение «Авто», 90 секунд, простой режим",
            "Settings reset: fields empty, style and mood Auto, 90 seconds, simple mode"), false);
    }

    function updateGenerationState() {
        node.neronGenerating = busy || busyDirect;
        if (!node.neronGenerating && node.neronPendingLanguage) {
            setTimeout(() => {
                if (!alive || node.neronGenerating) return;
                const refresh = node.neronPendingLanguage;
                delete node.neronPendingLanguage;
                refresh?.();
            }, 0);
        }
    }

    function setBusy(b) {
        busy = !!b;
        engine.disabled = busy || busyDirect;
        if (!busy) curPid = "";
        updateGenerationState();
        btnGo.disabled = busy || busyDirect;
        btnAgain.disabled = busy || busyDirect;
        btnIdea.disabled = busy || busyDirect;
        btnStop.style.visibility = busy ? "visible" : "hidden";
    }

    function setDirect(b) {
        busyDirect = !!b;
        engine.disabled = busy || busyDirect;
        updateGenerationState();
        btnGo.disabled = busy || busyDirect;
        btnAgain.disabled = busy || busyDirect;
        btnIdea.disabled = busy || busyDirect;
    }

    // ---------- сведения о модели и LLM ----------

    function paintInfo() {
        const sm = !!S.simple;
        llmChip.style.display = sm ? "none" : "";
        if (!info) {
            aceChip.textContent = "ACE: ?";
            aceChip.className = "nsg-chip bad";
            aceChip.style.display = "";
            llmChip.textContent = "LLM: ?";
            llmChip.className = "nsg-chip warn";
            return;
        }
        const xl = S.engine === "xl";
        const ace = (xl ? info.xl : info.ace) || {};
        aceChip.style.display = (sm && ace.ready) ? "none" : "";
        aceChip.textContent = (xl ? "XL: " : "ACE: ") + (ace.ready ? T("готово", "ready")
            : (ace.missing_nodes && ace.missing_nodes.length ? T("нужны ноды ACE", "ACE nodes missing") : T("нет модели", "no model")));
        aceChip.className = "nsg-chip " + (ace.ready ? "ok" : "bad");
        aceChip.title = ace.ready
            ? T("Модель на месте: ", "Model found: ") + ace.model
            : T(`Модель скачается сама при первом запуске (${ace.size_gb || "?"} ГБ). Можно и кнопкой «Модели».`,
                `The model downloads automatically on first run (${ace.size_gb || "?"} GB). The Models button works too.`);
        const llm = info.llm || {};
        llmChip.textContent = "LLM: " + (llm.ready ? T("готов", "ready") : T("шаблоны", "templates"));
        llmChip.className = "nsg-chip " + (llm.ready ? "ok" : "warn");
        llmChip.title = llm.ready
            ? T("Музыкальный директор: ", "Music director: ") + llm.model + T(" (llama-server: ", " (llama-server: ") + llm.exe + ")"
            : T("llama-server или Qwen (.gguf) не найдены — скачаю сам при первом запуске (Qwen 5.68 ГБ + сервер). Пока можно по шаблону.",
                "No llama-server or Qwen (.gguf) yet — I will download them on first run (Qwen 5.68 GB + server). Templates work meanwhile.");
    }

    async function refreshInfo() {
        try {
            const r = await api.fetchApi("/neron_audio/song/info?t=" + Date.now());
            const d = await r.json();
            if (!alive) return;
            info = d && d.ok ? d : null;
        } catch (e) { info = null; }
        if (!alive) return;
        paintInfo();
    }

    // ждём фоновую автозагрузку моделей (GET /neron_audio/setup) и показываем проценты
    async function waitSetup(label) {
        let job = null;
        try { job = await (await api.fetchApi("/neron_audio/setup?t=" + Date.now())).json(); } catch (e) { job = null; }
        while (job && job.running && alive) {
            setStatus(label + (job.file ? ": " + job.file : "") + (typeof job.percent === "number" ? " · " + job.percent + "%" : ""));
            await new Promise(res => setTimeout(res, 1200));
            if (!alive) return job;
            try { job = await (await api.fetchApi("/neron_audio/setup?t=" + Date.now())).json(); } catch (e) { job = null; break; }
        }
        if (alive) await refreshInfo();
        return job;
    }

    // ---------- «Придумать текст» (LLM-директор или шаблон) ----------

    function directSig() { return JSON.stringify([S.idea, S.style, S.mood, S.vocalLang, !!S.instrumental]); }
    function drafted() { return !!(S.caption.trim() && (S.instrumental || S.lyrics.trim())); }
    // после загрузки сохранённые слова считаются уже придуманными: «Ещё дубль» не зовёт директора заново
    let directDone = drafted() ? directSig() : "";

    async function writeLyrics() {
        if (busy || busyDirect) return false;
        const requested = JSON.stringify(S);
        setDirect(true);
        const llmReady = !!(info && info.llm && info.llm.ready);
        setStatus(llmReady
            ? T("Придумываю текст… LLM загружается (первый раз до 1–2 минут)", "Writing lyrics… the LLM is loading (first run up to 1–2 min)")
            : T("Проверяю ИИ-директора (Qwen + сервер)…", "Checking the AI director (Qwen + server)…"));
        try {
            let d = null;
            for (let attempt = 0; attempt < 40; attempt++) {
                const r = await api.fetchApi("/neron_audio/song/direct", {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ idea: S.idea, style: S.style, mood: S.mood, vocal_lang: S.vocalLang,
                        instrumental: S.instrumental, duration: S.duration }),
                });
                d = await r.json();
                if (!alive) return false;
                if (requested !== JSON.stringify(S)) {
                    setStatus(T("Настройки изменились. Запустите ещё раз.", "Settings changed. Please try again."), true);
                    return false;
                }
                if (r.status === 202 && d && d.code === "downloading") {
                    await waitSetup(T("Скачиваю ИИ-директора (Qwen + сервер)", "Downloading the AI director (Qwen + server)"));
                    if (!alive) return false;
                    if (requested !== JSON.stringify(S)) {
                        setStatus(T("Настройки изменились. Запустите ещё раз.", "Settings changed. Please try again."), true);
                        return false;
                    }
                    continue;
                }
                break;
            }
            if (!d || !d.ok) throw new Error((d && d.error) || "HTTP error");
            S.title = d.title || S.title;
            S.caption = d.caption || "";
            S.lyrics = S.instrumental ? "" : (d.lyrics || "");
            directDone = directSig();
            syncFields();
            save();
            if (d.source === "llm") {
                setStatus(T("✅ Текст готов — проверьте поля и нажмите «🎵 Создать песню»", "✅ Lyrics are ready — check the fields and press “🎵 Create song”"));
            } else {
                setStatus(T("Текст по шаблону (LLM недоступен: " + (d.note || "—") + "). Можно править вручную и создавать песню.",
                    "Template lyrics (LLM unavailable: " + (d.note || "—") + "). You can edit them by hand and create the song."));
            }
            return true;
        } catch (e) {
            if (alive) setStatus(T("Ошибка: ", "Error: ") + (e && e.message ? e.message : e), true);
            return false;
        } finally {
            setDirect(false);
        }
    }

    // простой режим: одна кнопка — сначала слова (если их нет или идея поменялась), потом песня
    async function oneClick() {
        if (busy || busyDirect) return;
        const need = !S.caption.trim() || (!S.instrumental && !S.lyrics.trim()) || directDone !== directSig();
        if (need) {
            const ok = await writeLyrics();
            if (!ok || !alive) return;
        }
        if (!alive || busy || busyDirect) return;
        createSong();
    }

    function setSimple(v) {
        S.simple = !!v;
        save();
        applyLayout();
    }

    // ---------- запуск ACE Music Flash через /prompt ----------

    function describePromptError(j, status) {
        if (j && j.error) {
            let t = String(j.error.message || j.error || "");
            if (j.error.details) t += " — " + j.error.details;
            const ne = j.node_errors && typeof j.node_errors === "object" ? Object.values(j.node_errors)[0] : null;
            const e0 = ne && Array.isArray(ne.errors) ? ne.errors[0] : null;
            if (e0) t += " [" + (ne.class_type || "node") + ": " + (e0.message || "") + (e0.details ? " — " + e0.details : "") + "]";
            return t;
        }
        return (j && (j.message || JSON.stringify(j).slice(0, 300))) || ("HTTP " + status);
    }

    function describeDetail(d) {
        if (!d) return "?";
        const msg = String(d.exception_message || d.exception_type || "?").trim().split("\n").pop();
        return (d.node_type ? d.node_type + ": " : "") + msg.slice(0, 300);
    }

    function stopWatch() {
        if (watchEvs) for (const [k, f] of Object.entries(watchEvs)) api.removeEventListener(k, f);
        watchEvs = null;
    }

    async function historyAudio(pid) {
        try {
            const r = await api.fetchApi("/history/" + encodeURIComponent(pid));
            const j = await r.json();
            const outs = (j && j[pid] && j[pid].outputs) || {};
            for (const k of ["8", ...Object.keys(outs)]) {
                const a = outs[k] && Array.isArray(outs[k].audio) ? outs[k].audio[0] : null;
                if (a && a.filename) return a;
            }
        } catch (e) { /* нет истории — не беда */ }
        return null;
    }

    function watchRun(myRun, pid) {
        stopWatch();
        let got = false;
        const evs = {};
        const mine = (e) => { const d = e && e.detail; return !!d && d.prompt_id === pid && myRun === runId && alive; };
        const take = (output) => {
            const a = output && Array.isArray(output.audio) ? output.audio[0] : null;
            if (!a || !a.filename) return false;
            if (got) return true;
            got = true;
            const firstTake = !last;
            lastRequest = pending.signature;
            last = { name: a.filename, subfolder: a.subfolder || "", type: a.type || "output" };
            lastInfo = { title: (pending && pending.title) || "", seed: pending ? pending.seed : null,
                duration: 0, source: S.engine };
            showResult();
            save();
            if (firstTake) for (const m of node.graph?._nodes || []) m.neronFirstSong?.(node);
            fit();
            return true;
        };
        evs.executing = (e) => {
            // событие executing приходит как строка id ноды, без prompt_id
            if (myRun !== runId || !busy || !alive) return;
            if (S.engine === "xl") return;
            const s = STEPS[String(e ? e.detail : "")];
            if (s) setStatus(T(s[0], s[1]));
        };
        evs.progress = (e) => {
            if (!mine(e)) return;
            const d = e.detail || {};
            if (d.max) setStatus(T(`Генерирую… шаг ${d.value} из ${d.max}`, `Generating… step ${d.value} of ${d.max}`));
        };
        evs.executed = (e) => {
            if (!mine(e)) return;
            const d = e.detail || {};
            const nid = String(d.display_node ?? d.node ?? "");
            if ((nid === "8" || String(d.node ?? "") === "8") && d.output) take(d.output);
        };
        evs.execution_success = async (e) => {
            if (!mine(e)) return;
            if (!got) {
                const a = await historyAudio(pid);
                if (a && alive && myRun === runId) take({ audio: [a] });
            }
            if (myRun !== runId || !alive) return;
            stopWatch();
            setBusy(false);
            if (got) {
                const meta = [lastInfo.title || last.name];
                if (lastInfo.duration) meta.push(Math.round(lastInfo.duration) + T(" с", " s"));
                setStatus(T(`✅ Песня готова: ${meta.join(" · ")} — слушайте и жмите «🎛 Открыть в студии»`,
                    `✅ Song is ready: ${meta.join(" · ")} — listen and press “🎛 Open in Studio”`));
            } else {
                setStatus(T("Готово, но файл не пришёл в ответе — загляните в папку output/audio.", "Finished, but no file arrived in the reply — check output/audio."), true);
            }
        };
        evs.execution_error = (e) => {
            if (!mine(e)) return;
            stopWatch();
            if (!alive) return;
            setBusy(false);
            setStatus(T("Ошибка ComfyUI: ", "ComfyUI error: ") + describeDetail(e.detail), true);
        };
        evs.execution_interrupted = (e) => {
            if (!mine(e)) return;
            stopWatch();
            if (!alive) return;
            setBusy(false);
            setStatus(T("⏹ Остановлено", "⏹ Stopped"));
        };
        for (const [k, f] of Object.entries(evs)) api.addEventListener(k, f);
        watchEvs = evs;
    }

    function showGraphError(g) {
        setBusy(false);
        let msg = g.error || T("Не удалось подготовить запуск", "Could not prepare the run");
        if (g.code === "no_model" && g.url) {
            msg += T(" Нажмите «Модели» внизу ноды.", " Click Models at the bottom of the node.");
            refreshInfo();
        }
        setStatus(msg, true);
    }

    async function createSong(newTake = false) {
        if (busy || busyDirect) return;
        const caption = S.caption.trim();
        const lyrics = S.instrumental ? "" : S.lyrics.trim();
        if (!caption) {
            setStatus(T("Сначала опишите песню: впишите идею и нажмите «✨ Придумать текст» (или заполните поле «Звук» вручную).",
                "Describe the song first: type an idea and press “✨ Write lyrics” (or fill the Sound field by hand)."), true);
            return;
        }
        if (!S.instrumental && !lyrics) {
            setStatus(T("Нет текста песни. Впишите слова, нажмите «✨ Придумать текст» или включите «Без вокала».",
                "No lyrics. Type the words, press “✨ Write lyrics”, or switch to Instrumental."), true);
            return;
        }
        const request = [caption, lyrics, S.duration, S.title, !!S.instrumental];
        if (S.engine === "xl") request.push("xl", S.vocalLang);
        const signature = JSON.stringify(request);
        if (!newTake && last && signature === lastRequest && !audioEl.error) {
            setStatus(T("Эта песня уже в плеере. Для нового варианта нажмите «Ещё дубль».",
                "This song is already in the player. Choose Another take for a new version."));
            return;
        }
        const myRun = ++runId;
        setBusy(true);
        try {
            const seed = Math.floor(Math.random() * 0xFFFFFFFF);
            const graphBody = JSON.stringify({ caption, lyrics, duration: S.duration, seed, title: S.title, instrumental: S.instrumental, engine:S.engine, language:S.vocalLang });
            let g = null;
            for (let attempt = 0; attempt < 40; attempt++) {
                setStatus(T("Проверяю модель…", "Checking the model…"));
                const gr = await api.fetchApi("/neron_audio/song/graph", {
                    method: "POST", headers: { "Content-Type": "application/json" }, body: graphBody,
                });
                g = await gr.json();
                if (!alive || myRun !== runId) return;
                if (gr.status === 202 && g && g.code === "downloading") {
                    await waitSetup(T("Скачиваю модель для песни", "Downloading the song model"));
                    if (!alive || myRun !== runId) return;
                    continue;
                }
                break;
            }
            if (!g || !g.ok) { showGraphError(g || {}); return; }
            const pid = (crypto && crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(16) + "-" + Math.random().toString(16).slice(2)));
            pending = { title: g.title, seed: g.seed, signature };
            const body = {
                client_id: api.clientId ?? api.initialClientId,
                prompt_id: pid,
                prompt: g.prompt,
                extra_data: { extra_pnginfo: { workflow: app.graph && app.graph.serialize ? app.graph.serialize() : undefined } },
            };
            watchRun(myRun, pid);
            setStatus(T(`Отправляю в ComfyUI… (seed ${g.seed})`, `Sending to ComfyUI… (seed ${g.seed})`));
            btnStop.disabled = true;
            const r = await api.fetchApi("/prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            if (myRun !== runId || !busy) return;
            if (!alive) { stopWatch(); return; }
            if (!r.ok) {
                const j = await r.json().catch(() => null);
                stopWatch();
                setBusy(false);
                setStatus(T("ComfyUI отклонил запуск: ", "ComfyUI rejected the run: ") + describePromptError(j, r.status), true);
                return;
            }
            const accepted = await r.json();
            if (myRun !== runId || !busy) return;
            curPid = accepted.prompt_id || pid;
            if (curPid !== pid) watchRun(myRun, curPid);
            setStatus(T("Песня в работе…", "The song is in progress…"));
        } catch (e) {
            if (myRun !== runId) return;
            stopWatch();
            if (alive) {
                setBusy(false);
                setStatus(T("Ошибка: ", "Error: ") + (e && e.message ? e.message : e), true);
            }
        } finally {
            if (myRun === runId) btnStop.disabled = false;
        }
    }

    async function stopSong() {
        if (!busy) return;
        const myRun = runId, pid = curPid;
        setStatus(T("Останавливаю…", "Stopping…"));
        if (!pid) {
            runId++;
            setBusy(false);
            setStatus(T("⏹ Остановлено", "⏹ Stopped"));
            return;
        }
        try {
            const res = await api.fetchApi("/jobs/" + encodeURIComponent(pid) + "/cancel", { method: "POST" });
            if (!res.ok) throw new Error("HTTP " + res.status);
        } catch (e) {
            if (busy && myRun === runId) setStatus(T("Не удалось остановить задачу: ", "Could not stop this job: ") + e.message, true);
            return;
        }
        // если задача ещё стояла в очереди и её просто удалили, события не будет — снимаем «занято» сами
        setTimeout(() => {
            if (!alive || myRun !== runId || !busy) return;
            runId += 1;
            stopWatch();
            setBusy(false);
            setStatus(T("⏹ Остановлено", "⏹ Stopped"));
        }, 1500);
    }

    // ---------- «Открыть в студии»: генератор → Пульт ----------

    function ensureSlot(mixer) {
        const ins = mixer.inputs || [];
        let free = 0, maxN = 0;
        for (const inp of ins) {
            const m = /^audio_(\d+)$/.exec(inp.name || "");
            if (!m) continue;
            const n = parseInt(m[1], 10);
            if (n > maxN) maxN = n;
            if (!free && (inp.link === null || inp.link === undefined)) free = n;
        }
        if (free) return free;
        if (maxN >= 8) return 0;
        const n = Math.max(1, maxN + 1);
        mixer.addInput("audio_" + n, "AUDIO,NERON_SOUNDS");
        return n;
    }

    function openInStudio() {
        if (!last) { setStatus(T("Сначала создайте песню.", "Create a song first."), true); return; }
        const g = app.graph, L = window.LiteGraph;
        if (!g || !L || typeof L.createNode !== "function") {
            setStatus(T("Холст ещё не готов — попробуйте ещё раз.", "The canvas is not ready — try again."), true);
            return;
        }
        const all = g._nodes || [];
        const value = (last.subfolder ? last.subfolder + "/" : "") + last.name + " [" + (last.type || "output") + "]";
        const loaders = all.filter(n => (n.comfyClass || n.type) === "NeronAudioLoader"
            && n.widgets?.some(w => w.name === "audio_file" && w.value === value));
        const mixers = all.filter((n) => (n.comfyClass || n.type) === "NeronMixer");
        const wired = mixers.find(m => m.inputs.some((input, i) => /^audio_\d+$/.test(input.name)
                && (m.getInputNode(i) === node || loaders.includes(m.getInputNode(i)))));
        if (wired) {
            audioEl.pause();
            app.canvas?.centerOnNode?.(wired);
            setStatus(T("Песня уже на Пульте. Нажмите «Играть».", "Song is on the mixer. Press Play."));
            return;
        }
        let mixer = null, slot = 0;
        for (const m of mixers) {
            const s = ensureSlot(m);
            if (s) { mixer = m; slot = s; break; }
        }
        const nw = (node.size && node.size[0]) || 680;
        let mx, my, created = false;
        if (mixer) { mx = mixer.pos[0]; my = mixer.pos[1]; }
        else {
            mx = node.pos[0] + nw + 380;
            my = node.pos[1] + 20;
            mixer = L.createNode("NeronMixer");
            mixer.pos = [mx, my];
            g.add(mixer);
            slot = ensureSlot(mixer);
            created = true;
        }
        const idx = (mixer.inputs || []).findIndex((i) => i.name === "audio_" + slot);
        const out = node.outputs.findIndex(o => o.name === "audio");
        if (idx >= 0 && out >= 0) node.connect(out, mixer, idx);
        try { g.setDirtyCanvas(true, true); } catch (e) { /* ок */ }
        if (idx < 0 || mixer.inputs[idx].link == null) {
            if (created) g.remove(mixer);
            setStatus(T("Не удалось подключить песню. Проверьте входы Пульта.", "Could not connect the song. Check the mixer inputs."), true);
            return;
        }
        audioEl.pause();
        app.canvas?.centerOnNode?.(mixer);
        setStatus(T(`Песня подключена к Пульту (audio_${slot}). Нажмите ▶ на Пульте.`,
            `Song connected to the mixer (audio_${slot}). Press ▶ on the mixer.`));
    }

    // ---------- обработчики ----------

    vocOn.addEventListener("click", () => { if (S.instrumental) { S.instrumental = false; paintVocal(); save(); fit(); } });
    vocOff.addEventListener("click", () => { if (!S.instrumental) { S.instrumental = true; paintVocal(); save(); fit(); } });
    modeSimple.addEventListener("click", () => setSimple(true));
    modeExpert.addEventListener("click", () => setSimple(false));
    btnIdea.addEventListener("click", writeLyrics);
    btnGo.addEventListener("click", () => { if (S.simple) oneClick(); else createSong(); });
    btnAgain.addEventListener("click", () => {
        if (S.simple && (!drafted() || directDone !== directSig())) oneClick();
        else createSong(true);
    });
    btnStop.addEventListener("click", stopSong);
    btnOpen.addEventListener("click", openInStudio);
    capEl.addEventListener("input", () => { S.caption = capEl.value; updateCounts(); save(); });
    lyrEl.addEventListener("input", () => { S.lyrics = lyrEl.value; updateCounts(); save(); });

    syncFields();
    showResult();

    const dom = addStudioWidget(node, "neron_song", "neron_song", root, { serialize: false, hideOnZoom: false });
    sizer = makeUserSized(node, dom, root, { minH: 260, autoH: () => Math.max(120, body.offsetHeight + 16) });
    const wanted = node.computeSize ? node.computeSize() : [680, 560];
    const w = Math.min(Math.max(wanted[0] || 0, 660), 760);
    node.setSize([w, wanted[1] || 560]);
    setTimeout(() => { if (alive) fit(); }, 120);
    refreshInfo();

    // фоновая автозагрузка (например, после Queue): показываем ход в строке статуса
    let setupSeen = false;
    const setupTimer = setInterval(async () => {
        if (!alive) { clearInterval(setupTimer); return; }
        if (busy || busyDirect) return;
        try {
            const j = await (await api.fetchApi("/neron_audio/setup?t=" + Date.now())).json();
            if (j.running) {
                setupSeen = true;
                setStatus(T("Скачиваю модели: ", "Downloading models: ") + (j.file || "") + " · " + (j.percent ?? 0) + "%", false);
            } else if (setupSeen) {
                setupSeen = false;
                await refreshInfo();
                setStatus(j.error ? (T("Ошибка загрузки: ", "Download error: ") + j.error) : T("Модели готовы.", "Models are ready."), !!j.error);
            }
        } catch (e) { /* сервер занят — попробуем в следующий раз */ }
    }, 1500);

    node.neronReload = () => {
        const st = readStore();
        lastRequest = st.last_request || "";
        Object.assign(S, DEFAULTS, st.state || {});
        S.duration = Math.max(DUR_MIN, Math.min(DUR_MAX, Math.round((Number(S.duration) || DUR_DEF) / 5) * 5));
        if (S.vocalLang !== "ru") S.vocalLang = "en";
        if (!STYLES.some((x) => x[0] === S.style)) S.style = "auto";
        if (!MOODS.some((x) => x[0] === S.mood)) S.mood = "auto";
        S.simple = S.simple !== false;
        S.instrumental = !!S.instrumental;
        ["idea", "title", "caption", "lyrics"].forEach((k) => { S[k] = String(S[k] || ""); });
        directDone = drafted() ? directSig() : "";
        last = st.last_file && typeof st.last_file === "object" && st.last_file.name ? st.last_file : null;
        lastInfo = { title: st.last_title || "", seed: st.last_seed ?? null,
            duration: Number(st.last_duration) || 0, source: st.last_source || "" };
        syncFields();
        showResult();
        fit();
        refreshInfo();
    };
    node.neronDispose = () => {
        alive = false;
        clearInterval(setupTimer);
        runId += 1;
        stopWatch();
        try { audioEl.pause(); audioEl.removeAttribute("src"); audioEl.load(); } catch (e) { /* ок */ }
    };
}

app.registerExtension({
    name: "NeronAudio.SongUI",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE) return;
        const onNodeCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onNodeCreated ? onNodeCreated.apply(this, arguments) : undefined;
            relocalize(this, setupSongUI);
            return r;
        };
        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            const r = onConfigure ? onConfigure.apply(this, arguments) : undefined;
            const self = this;
            setTimeout(() => { if (self.neronReload) self.neronReload(); }, 0);
            return r;
        };
        const onRemoved = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            if (this.neronDispose) this.neronDispose();
            return onRemoved ? onRemoved.apply(this, arguments) : undefined;
        };
    },
});
