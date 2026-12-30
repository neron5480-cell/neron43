// 🎭 Neron H3 Swap
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { attachStudio } from "./swap_studio.js";

const NODE = "NeronH3HeroSwap";
const NODE_COLOR = "#4a2f1e";
const NODE_BGCOLOR = "#2e1c10";
const MODELS_BTN = "📥 Модели / Models";
const EVENT_PROGRESS = "neron_h3swap.progress";
const EVENT_DOWNLOAD = "neron_h3swap.download";
const ROUTE = "/neron_h3swap";

function wv(node, name) {
    const w = node.widgets?.find((x) => x.name === name);
    return w ? w.value : undefined;
}

function getWidget(node, name) {
    return node.widgets?.find((w) => w.name === name);
}

function wiredSize(node) {
    // провода width + height главнее — тогда качество, форма и ручной размер не работают и прячутся
    const linked = (n) => (node.inputs || []).some((i) => i.name === n && i.link != null);
    return linked("width") && linked("height");
}
function fmt(ms) {
    const t = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = (x) => String(x).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

// Состояние часов — одно на всю страницу, а не в ноде: ComfyUI иногда пересоздаёт ноду (переключение вкладок
// со схемами, Ctrl+Z, смена значения в списке), и тогда часы «забывали», что прогон идёт, и показывали «--:--».
// События тоже слушаем один раз на страницу — без утечек от старых копий ноды.
const CLOCK = { start: null, end: null, running: false, result: "", stage: "", i: 0, total: 0, stageT0: 0,
                current: null, timer: null, approx: false, hooked: false };

function clockRedraw() { for (const node of liveNodes()) node.__swapSync?.(); }

function clockFinish(r) {
    if (!CLOCK.running) return;
    CLOCK.running = false; CLOCK.end = Date.now(); CLOCK.result = r; CLOCK.current = null;
    clearInterval(CLOCK.timer); CLOCK.timer = null; clockRedraw();
}

function clockStart(approx) {
    Object.assign(CLOCK, { start: Date.now(), end: null, running: true, result: "", stage: "", i: 0, total: 0,
                           current: null, approx, segment:0, segments:0, etaEnd:0, stageT0:0 });
    clearInterval(CLOCK.timer); CLOCK.timer = setInterval(clockRedraw, 500); clockRedraw();
}

function hookClock() {
    if (CLOCK.hooked) return;
    CLOCK.hooked = true;
    
    api.addEventListener("executing", (e) => {
        const d = e.detail;
        const id = (d && typeof d === "object") ? (d.display_node ?? d.node) : d;
        if (id == null) { clockFinish("ok"); return; }
        if (app.graph?.getNodeById?.(id)?.type !== NODE) { clockFinish("ok"); return; }
        if (!CLOCK.running) clockStart(false);      // страницу открыли посреди прогона
        CLOCK.current = id;
    });
    api.addEventListener("execution_success", () => clockFinish("ok"));
    api.addEventListener("execution_error", () => clockFinish("error"));
    api.addEventListener("execution_interrupted", () => clockFinish("stop"));
    api.addEventListener(EVENT_PROGRESS, (e) => {
        const d = e.detail || {};
        if (d.segment) {
            CLOCK.segment = d.segment;
            CLOCK.segments = d.segments;
            CLOCK.etaEnd = d.eta ? Date.now() + d.eta*1000 : 0;
        }
        if (d.stage !== CLOCK.stage) { CLOCK.stage = d.stage; CLOCK.stageT0 = Date.now(); }
        CLOCK.i = d.i || 0; CLOCK.total = d.total || 0;
    });
    api.addEventListener("progress", (e) => {         // шаги сэмплера — штатное событие Comfy
        const d = e.detail || {};
        if (!d.max || String(d.node) !== String(CLOCK.current)) return;
        if (app.graph?.getNodeById?.(d.node)?.type !== NODE) return;
        CLOCK.i = d.value; CLOCK.total = d.max;
    });
}
// ---------- 📥 модели ----------
// A closed graph can disappear without LiteGraph calling onRemoved.
const refs = new Set();
function* liveNodes() {
    for (const ref of refs) {
        const node = ref.deref();
        if (node) yield node;
        else refs.delete(ref);
    }
}
const DL = { status: null, hooked: false, dialog: null, autoShown: false };

function gb(b) { return (b / 1024 ** 3).toFixed(1); }

async function fetchStatus() {
    try {
        const r = await api.fetchApi(ROUTE + "/status");
        DL.status = await r.json();
    } catch (_) { DL.status = null; }
    refreshButtons();
    return DL.status;
}

function refreshButtons() {
    const s = DL.status;
    let label = MODELS_BTN;
    if (s) {
        const miss = s.files.filter((f) => !f.present).length;
        const st = s.download?.state;
        if (st === "downloading" || st === "probing") label = "⏬ Качаю модели… / Downloading…";
        else if (miss === 0) label = "✅ Модели на месте / Models OK";
        else label = `📥 Скачать модели (нет ${miss} из ${s.files.length}) / Download models`;
    }
    for (const node of liveNodes()) {
        node.__swapModelLabel = label;
        node.__swapSync?.(true);
    }
    app.graph?.setDirtyCanvas(true, false);
}

function hookDownload() {
    if (DL.hooked) return;
    DL.hooked = true;
    api.addEventListener(EVENT_DOWNLOAD, (e) => {
        if (DL.status) DL.status.download = e.detail || {};
        const st = e.detail?.state;
        if (st === "done") {
            // новые файлы — сразу в списки моделей, без перезапуска ComfyUI
            try { app.refreshComboInNodes?.(); } catch (_) {}
            fetchStatus().then(() => DL.dialog?.render());
        }
        else { refreshButtons(); DL.dialog?.render(); }
    });
}

function el(tag, css, text) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
}

function btn(text, bg, onClick) {
    const b = el("button", `padding:8px 16px;background:${bg};color:#fff;border:none;border-radius:5px;` +
        "cursor:pointer;font:13px sans-serif;margin:4px 6px 4px 0;", text);
    b.onclick = onClick;
    return b;
}

function openModelsDialog(greeting) {
    if (DL.dialog) { DL.dialog.render(); return; }
    const overlay = el("div", "position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:99999;display:flex;" +
        "align-items:center;justify-content:center;");
    const box = el("div", "background:#14202a;color:#e0e0e0;border:1px solid #3d6273;border-radius:10px;padding:20px 22px;" +
        "width:min(680px,92vw);max-height:88vh;overflow-y:auto;font:13px/1.5 sans-serif;" +
        "box-shadow:0 10px 40px rgba(0,0,0,0.85);");
    overlay.append(box);
    const close = () => { overlay.remove(); DL.dialog = null; };
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    let tokenInput = null;

    const render = () => {
        const s = DL.status;
        box.innerHTML = "";
        box.append(el("div", "font:bold 17px sans-serif;margin-bottom:6px;color:#bfe9ff;",
                      "📥 Модели для Замены героя / Models for Hero Swap"));
        if (!s) {
            box.append(el("div", "color:#ff8a80;margin:10px 0;", "Не удалось узнать состояние моделей. Перезапусти ComfyUI.\n" +
                          "EN: Could not read model status. Restart ComfyUI."));
            box.append(btn("Закрыть / Close", "#455a64", close));
            return;
        }
        const missing = s.files.filter((f) => !f.present);
        const d = s.download || {};
        if (greeting && missing.length) {
            box.append(el("div", "background:#1f3a2a;border:1px solid #3f7a52;border-radius:6px;padding:10px 12px;margin:8px 0;",
                "👋 Каких-то моделей для замены героя у тебя пока нет. Не беда — нажми «Скачать пакет»: нода скачает недостающее " +
                "сама и разложит по папкам. Что уже лежит — не трогает.\n\n" +
                "EN: Some models for Hero Swap are missing. Press «Download pack» — the node downloads what is missing and " +
                "puts it in the right folders. What you already have is left alone."));
            box.lastChild.style.whiteSpace = "pre-wrap";
        }
        box.append(el("div", "font:bold 14px sans-serif;margin-top:10px;", s.pack_title));
        const desc = el("div", "color:#b0bec5;white-space:pre-wrap;margin:4px 0 8px;", s.pack_description);
        box.append(desc);
        const list = el("div", "background:#0d171e;border-radius:6px;padding:8px 12px;margin:6px 0;font:12px monospace;");
        for (const f of s.files) {
            const part = (!f.present && f.partial_bytes) ? `  (скачано ${gb(f.partial_bytes)} ГБ — докачаю)` : "";
            const alt = (f.present && f.have && f.have !== f.name) ? `  (есть замена / have: ${f.have})` : "";
            list.append(el("div", f.present ? "color:#9be7a0;" : "color:#ffcc80;",
                           `${f.present ? "✅" : "❌"} ${f.name}${alt}${part}`));
        }
        box.append(list);
        const info = [];
        if (s.size_note) info.push(`Объём пакета / pack size: ${s.size_note}`);
        if (s.free_gb != null) info.push(`Свободно на диске моделей / free disk: ${s.free_gb.toFixed(0)} ГБ`);
        if (s.vram_gb) info.push(`Видеокарта / GPU: ${s.vram_gb.toFixed(0)} ГБ` + (s.ram_gb ? `, оперативка / RAM: ${s.ram_gb.toFixed(0)} ГБ` : ""));
        box.append(el("div", "color:#90a4ae;white-space:pre-wrap;margin-bottom:8px;", info.join("\n")));

        const busy = d.state === "downloading" || d.state === "probing";
        if (!missing.length) {
            box.append(el("div", "color:#9be7a0;font:bold 14px sans-serif;margin:10px 0;",
                          "✅ Всё на месте! Подключи клип (Load Video) и фото (Load Image) и жми Run.\nEN: All set! Connect a clip (Load Video) and a photo (Load Image) and press Run."));
            box.lastChild.style.whiteSpace = "pre-wrap";
            box.append(btn("Закрыть / Close", "#2a5d9c", close));
            return;
        }

        // доступ к Hugging Face
        const needToken = missing.some((f) => f.gated) || ["gated", "no_token"].includes(d.error);
        if (needToken) {
            const t = el("div", "border:1px solid #3d6273;border-radius:6px;padding:10px 12px;margin:8px 0;");
            t.append(el("div", "font:bold 13px sans-serif;margin-bottom:4px;",
                        s.token_set ? "🔑 Доступ к Hugging Face: токен сохранён ✅ / token saved"
                                    : "🔑 Доступ к Hugging Face — один раз / one time only"));
            t.append(el("div", "color:#b0bec5;white-space:pre-wrap;",
                "Hugging Face попросил вход. Это бесплатно и один раз:\n" +
                "1) Открой страницу модели, войди (можно через Google); если есть «Agree and access» — нажми.\n" +
                "2) Открой страницу токенов → «Create new token» → тип «Read» → скопируй.\n" +
                "3) Вставь токен сюда и нажми «Сохранить», потом «Докачать». Он хранится только на твоём компьютере.\n" +
                "Токен от H3 Story и LTX Engine подхватывается сам.\n\n" +
                "EN: Hugging Face asked for a sign-in (free, once): 1) open the model page, sign in, accept if asked; " +
                "2) create a Read token; 3) paste it here, save, resume. It stays on your computer."));
            const row = el("div", "margin-top:6px;");
            row.append(btn("1. Страница модели / Model page", "#37474f", () => window.open(s.license_url, "_blank")));
            row.append(btn("2. Страница токенов / Tokens page", "#37474f", () => window.open(s.token_url, "_blank")));
            t.append(row);
            if (!s.token_from_env) {
                const r2 = el("div", "display:flex;gap:6px;align-items:center;margin-top:4px;");
                tokenInput = el("input", "flex:1;padding:7px;background:#0d171e;color:#e0e0e0;border:1px solid #3d6273;" +
                    "border-radius:4px;font:12px monospace;");
                tokenInput.type = "password";
                tokenInput.placeholder = s.token_set ? "токен уже сохранён — можно заменить / saved, can replace" : "hf_…";
                r2.append(tokenInput);
                r2.append(btn("3. Сохранить / Save", "#2e7d32", async () => {
                    const v = tokenInput.value.trim();
                    if (!v) return;
                    await api.fetchApi(ROUTE + "/token", { method: "POST", body: JSON.stringify({ token: v }) });
                    await fetchStatus(); render();
                }));
                t.append(r2);
            }
            box.append(t);
        }

        // прогресс и ошибки
        if (busy || d.state === "error" || d.state === "cancelled") {
            const p = el("div", "margin:8px 0;");
            if (busy) {
                const pct = d.total ? Math.min(100, d.done / d.total * 100) : 0;
                p.append(el("div", "", d.state === "probing" ? "Проверяю файлы… / Checking files…"
                    : `Файл ${d.file_i} из ${d.files_n}: ${d.file}`));
                const bar = el("div", "height:14px;background:#0d171e;border-radius:7px;overflow:hidden;margin:6px 0;");
                bar.append(el("div", `height:100%;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,#2a8fc4,#5fd0ff);`));
                p.append(bar);
                if (d.total) p.append(el("div", "color:#90a4ae;font:12px monospace;",
                    `${gb(d.done)} / ${gb(d.total)} ГБ · ${pct.toFixed(1)}% · ${(d.speed || 0).toFixed(1)} МБ/с` +
                    (d.speed > 0 ? ` · ≈ ещё ${fmt((d.total - d.done) / (d.speed * 1024 * 1024) * 1000)}` : "")));
                p.append(el("div", "color:#78909c;font-size:12px;margin-top:4px;",
                    "Окно можно закрыть — скачивание продолжится. EN: You can close this window, the download continues."));
            } else {
                p.append(el("div", "color:#ff8a80;white-space:pre-wrap;background:#2a1414;border-radius:6px;padding:8px 10px;",
                            d.message || "Ошибка / Error"));
            }
            box.append(p);
        }

        const row = el("div", "margin-top:10px;");
        if (busy) {
            row.append(btn("⏹ Остановить / Stop", "#8e3b3b", async () => {
                await api.fetchApi(ROUTE + "/cancel", { method: "POST", body: "{}" });
            }));
        } else {
            const resume = s.files.some((f) => !f.present && f.partial_bytes);
            row.append(btn(resume ? "⏬ Докачать / Resume" : "⏬ Скачать пакет / Download pack", "#2a7fc4", async () => {
                if (needToken && !s.token_set && tokenInput && tokenInput.value.trim()) {
                    await api.fetchApi(ROUTE + "/token", { method: "POST", body: JSON.stringify({ token: tokenInput.value.trim() }) });
                }
                await api.fetchApi(ROUTE + "/download", { method: "POST", body: JSON.stringify({ pack: s.pack_id }) });
                await fetchStatus(); render();
            }));
        }
        row.append(btn("Закрыть / Close", "#455a64", close));
        box.append(row);
    };

    DL.dialog = { render };
    document.body.append(overlay);
    fetchStatus().then(render);
    render();
}

// ---------- справка ----------
const HELP_TEXT = `
🎭 NERON H3 ЗАМЕНА ГЕРОЯ / HERO SWAP
===================================================

🇷🇺 ЧТО ДЕЛАЕТ
Меняет человека в клипе на человека с фото. Движение, камера, свет и звук — из клипа.
• 🧍 весь облик — внешность и одежда с фото, движение и поза из клипа.
• 🙂 лицо и причёска — голова с фото (с волосами); тело и одежда — из клипа.
• 👤 только лицо — лицо с фото; причёска, тело и одежда — из клипа.

КАК ПОЛЬЗОВАТЬСЯ
1. Load Video — клип (любая частота кадров, нода переводит в 24 к/с).
2. Load Image — фото: лицо хорошо видно, ровный свет; для «весь облик» — в полный рост.
3. Кого менять, что менять, качество, длина. Run.
4. «Маска»: слева — кого нашла нода (оранжевым), справа — что получила модель.

ВРЕМЯ (16 ГБ, 5 с клипа): 480p — 5–7 мин; 768p — дольше, резче.
Проба на 480p → понравился сид (⚙ «управление после генерации» = fixed) → тот же сид на 768p.

НАСТРОЙКИ
• В процессе Neron_H3_Swap.json для «Весь облик» выбран 🎬 Фон одним слоем.
• Новая нода и «Сброс»: Авто → Только человека. Для лица и причёски сохраняется обычная вклейка.
• точная вклейка по альфе = вкл; причёска под фото = вкл.
• быстрое внимание = выкл — чище, время почти то же.
• сила размытия 0.5; запас маски 0 = авто (голова и лицо 1, весь облик 25).

⚙ ЭКСПЕРТ
• 🎬 Фон одним слоем — «весь облик», один человек, неподвижное окружение, камера может двигаться.
  Фон собирается на весь план. Прохожие, вода и листва могут застыть. Нужны BiRefNet,
  «Сохранять фон» и «Вклейка по альфе». При потере отслеживания — обычная вклейка.
• 🎥 Единый фон (тест) — для «весь облик». Собирает фон одного непрерывного плана.
  Включи «Сохранять фон» и «Вклейка по альфе». При потере отслеживания вернётся обычная вклейка.
• Сила размытия 0.4–1.0: насколько размыт оригинал в образце. 0.5 — норма, 1.0 — больше от фото,
  0.4 — смесь оригинала и фото. На крупном плане — не ниже 0.5.
• Рисовать: 🎯 только человека — вокруг пиксели клипа (рекомендуется); 🖼 весь кадр — модель рисует кадр
  целиком (нет краёв, но фон, субтитры и детали перерисовываются заново и в движении могут плавать).
• Маттинг краёв (BiRefNet): маленькая сеть для точных краёв. Вырезает фото с мягкой альфой по волосам,
  вклеивает нового героя попиксельно (alpha нового героя), старые волосы/контур донора зачищает по его
  альфе. 🤖 авто — BiRefNet-matting или birefnet из models/background_removal. Нет модели — старый способ.
• Точная вклейка по альфе (вкл): вклейка по alpha-карте BiRefNet вместо полосы пера вокруг маски SAM3.
• Причёска под фото (вкл, «лицо и причёска»): силуэт волос с фото переносится на голову донора (5 точек
  лица YuNet), маска генерации расширяется — длинные/пышные волосы с фото не обрезаются.
• Быстрое внимание INT8: вкл — легче для памяти, но бывают огрехи и возврат к оригиналу.
• Запас маски: больше — модели свободнее (пышная причёска, банты); меньше — ближе к клипу.
• Точные края (вкл, старый путь): после генерации вклеивается только новый человек, фон — пиксели клипа.
• Качество фото-образца: match — быстрее; max — лицо узнаётся лучше, медленнее.
• Входы width / height: кадр не больше width × height, форма клипа; «качество» отключается.

ПОДГОНКА ПОД ФОТО И КЛИП (сравнивайте на одном сиде)
• Ореол вокруг фигуры на неподвижном фоне → 🎬 Фон одним слоем. Фон должен двигаться → 🎯 Только человека.
• Лицо «подмешивается», мелкие огрехи → быстрое внимание = выкл, сила размытия 0.5+.
• «Только лицо» берёт с фото причёску и одежду → рисовать = 🎯 только человека.
• Волосы с фото срезаны («лицо и причёска») → причёска под фото = вкл; запас маски 10–25.
• В режиме «весь облик» фон у старого силуэта выравнивается автоматически. При движении камеры
  нода совмещает соседние кадры через OpenCV. «Мягкий край» задаёт ширину перехода.
• Подбородок или шея не на месте → сообщите: правится в самой ноде.

КАК УСТРОЕНО
• SAM 3.1 находит человека и ведёт маску по клипу; голова, волосы, лицо — на каждом кадре.
• BiRefNet-маттинг: фото — мягкая альфа; кадры донора и результат — alpha старый/новый герой.
• Причёска под фото: SAM3 «hair» на фото + YuNet (5 точек лица) → силуэт волос в координатах кадра.
• Человек (голова, лицо) в образце размывается: черт оригинала модель не видит, свет и движение
  остаются. Сила — по крупности плана на каждом кадре. Силуэт и скелет модель копирует буквально.
• Фото: человек вырезан на серый фон — фон фото не попадает в кадр.
• MiniMax H3 Ref2VA: клип — <Video 1>, фото — <Picture 1>, звук клипа — образец (губы по звуку).
• LoRA Character Swap V1.5 + турбо-LoRA, 8 шагов, CFG 1.
• Звук — оригинал клипа, байт в байт.

МОДЕЛИ — «📥 Модели» на ноде: H3 Ref2VA (не fl2va от Story / Engine), энкодер и VAE (общие с H3),
турбо-LoRA, LoRA замены (Akatz Labs), SAM 3.1, BiRefNet-маттинг.

ОГРАНИЧЕНИЯ
• До 60 с. Свыше 15 с — фрагментами с перекрытием; на стыках может меняться внешность.
• «Автоперекрытие» сокращает число блоков, если хватает 11 кадров для стыка. Выкл — ручное значение.
• После сбоя снова запусти тот же граф с файлом Load Video. «Авто» возьмёт блоки и сид из прерванной сборки.
  «Заново» игнорирует заготовки. Файлы в user/__neron_h3_swap удаляются после сборки, до Save Video.
• Кэш масок в «Эксперте» работает только с идентичными кадрами, трекинг выполняется полностью.
• Формат и пожелание — в главном разделе. Свой размер: шаг 32 px, обрезка по центру.
• Пара в кадре — два прогона («⬅ левый», потом «➡ правый»).
• Быстрые движения, профиль, руки перед лицом — возможны огрехи. 768p тяжёл для 16 ГБ.

Идея процесса и LoRA замены — Akatz Labs («H3 Character Swap», MiniMax H3 Community License).

===================================================

🇬🇧 WHAT IT DOES
Replaces the person in a clip with the person from a photo. Motion, camera, light and sound come from the clip.
• 🧍 whole look — appearance and clothing from the photo, movement and pose from the clip.
• 🙂 face & hair — the head from the photo (with hair); body and clothes from the clip.
• 👤 face only — the face from the photo; hair, body and clothes from the clip.

HOW TO USE
1. Load Video — the clip (any frame rate, converted to 24 fps).
2. Load Image — the photo: face clearly visible, even light; full body for «whole look».
3. Who, what, quality, length. Run.
4. «Mask»: left — who was found (orange), right — what the model got.

TIME (16 GB, 5 s clip): 480p — 5–7 min; 768p — longer, sharper.
Try at 480p → keep the seed you like (⚙ «control after generate» = fixed) → the same seed at 768p.

SETTINGS
• Neron_H3_Swap.json uses 🎬 Single background layer for Whole look.
• New nodes and Reset: Auto → Person only. Face and hair modes keep regular compositing.
• precise alpha paste = on; hair fit = on.
• fast attention = off — cleaner, about the same time.
• blur strength 0.5; mask margin 0 = auto (head and face 1, whole look 25).

⚙ EXPERT
• Blur strength 0.4–1.0: how blurred the original is in the reference. 0.5 — normal, 1.0 — more from
  the photo, 0.4 — a mix of original and photo. On a close-up keep 0.5+.
• 🎬 Single background layer: whole look, one person in a static scene. The camera may move.
  Other moving objects may freeze. Enable Keep background and Alpha paste with BiRefNet.
  Falls back to regular compositing if tracking fails.
• 🎥 Shared background (test): one continuous shot, whole look only. Enable Keep background and
  Alpha paste. Falls back to regular compositing if tracking fails.
• Draw: 🎯 person only — clip pixels around (recommended); 🖼 whole frame — the model paints the full frame
  (no edges, but background, captions and details are all re-painted and may drift in motion).
• Edge matting (BiRefNet): a small net for precise edges. Soft-alpha photo cutout by hair; pixel-accurate
  pasting of the new hero (new-person alpha); old hair/outline of the donor cleaned by the old-person alpha.
  auto — BiRefNet-matting or birefnet from models/background_removal. No model — the old way.
• Precise alpha paste (on): paste by the BiRefNet alpha map instead of a feather band around the SAM3 mask.
• Hair fit (on, «face & hair»): the photo's hair silhouette is projected onto the donor's head (YuNet 5 face
  points) and the generation mask is expanded — long or big hair from the photo is not cut by the donor mask.
• Fast attention INT8: on — lighter on memory, but glitches and drifting back to the original happen.
• Mask margin: more — more room (big hair, bows); less — closer to the clip.
• Tight edges (on, old path): after generation only the new person is pasted in; the background is clip pixels.
• Photo quality: match — faster; max — better likeness, slower.
• width / height inputs: the frame fits inside width × height, clip shape; «quality» is ignored.

FITTING YOUR PHOTO AND CLIP (compare on one seed)
• Halo on a static background → 🎬 Single background layer. For moving backgrounds use 🎯 Person only.
• The face «blends», small glitches → fast attention = off, blur strength 0.5+.
• «Face only» takes the photo's hair and clothes → draw = 🎯 person only.
• The photo's hair is cut («face & hair») → hair fit = on; mask margin 10–25.
• Whole look blends the background around the original silhouette. With moving cameras, OpenCV
  aligns nearby frames. Feather controls the width of the transition.
• The chin or neck is off → report it: it is tuned inside the node.

HOW IT WORKS
• SAM 3.1 finds the person and tracks the mask; head, hair and face are searched on every frame.
• BiRefNet matting: soft alpha on the photo; old-person and new-person alpha on the donor and result frames.
• Hair fit: SAM3 «hair» on the photo + YuNet (5 face points) → hair silhouette in frame coordinates.
• The person (head, face) in the reference is blurred: the model cannot see the original's features,
  light and motion stay. Strength follows the shot size per frame. Silhouettes and skeletons are copied literally.
• Photo: the person is cut out onto gray — the photo's background does not get into the frame.
• MiniMax H3 Ref2VA: clip — <Video 1>, photo — <Picture 1>, clip sound — a reference (lips follow it).
• Character Swap V1.5 LoRA + turbo LoRA, 8 steps, CFG 1.
• Sound — the clip's original, byte for byte.

MODELS — «📥 Models» on the node: H3 Ref2VA (not the fl2va of Story / Engine), encoder and VAEs
(shared with H3), turbo LoRA, swap LoRA (Akatz Labs), SAM 3.1, BiRefNet matting.

LIMITS
• Up to 60 s. Over 15 s: overlapping segments; appearance may change at joins.
• Auto overlap can reduce the number of segments with seams down to 11 frames. Off keeps the manual value.
• Run the same Load Video graph after interruption. Auto resumes from saved parts with the original seed.
  Restart ignores saved parts. Files in user/__neron_h3_swap are deleted after assembly, before Save Video.
• Expert → reuse masks: identical frames only. All frames are tracked.
• Aspect ratio and hint are in Main. Custom size: 32 px increments, center crop.
• A couple in frame — two runs («⬅ leftmost», then «➡ rightmost»).
• Fast moves, profile, hands in front of the face — glitches are possible. 768p is heavy for 16 GB.

Workflow idea and swap LoRA — Akatz Labs («H3 Character Swap», MiniMax H3 Community License).
`;

function showHelpDialog() {
    const overlay = document.createElement("div");
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:99999;display:flex;" +
        "align-items:center;justify-content:center;";
    const box = document.createElement("div");
    box.style.cssText = "background:#1a1a1a;color:#e0e0e0;border:1px solid #444;border-radius:8px;padding:20px;" +
        "max-width:820px;max-height:85vh;overflow-y:auto;font:13px/1.5 monospace;white-space:pre-wrap;" +
        "box-shadow:0 8px 32px rgba(0,0,0,0.8);";
    const [notice, ru, en] = HELP_TEXT.split("===================================================").slice(1);
    box.textContent = notice + tr(ru, en);
    const btn = document.createElement("button");
    btn.textContent = "Close / Закрыть";
    btn.style.cssText = "display:block;margin:16px auto 0;padding:8px 24px;background:#2a5d9c;color:#fff;" +
        "border:none;border-radius:4px;cursor:pointer;font:13px sans-serif;";
    btn.onclick = () => overlay.remove();
    box.append(btn);
    overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
    overlay.append(box);
    document.body.append(overlay);
}

// сброс: всё к заводским, кроме выбранных файлов моделей (их пользователь подбирал сам)
// ---------- значения по ИМЕНАМ ----------
// ComfyUI раскладывает сохранённые значения по полям по НОМЕРАМ. При смене вкладки / выходе из трея это иногда
// сдвигалось на одно поле (в «секундах» — сид, в списках — чужие слова, нода краснела). Поэтому храним ещё и
// по именам (properties.neron_values), после загрузки раскладываем по именам и проверяем каждое поле.
const NAMED = "neron_values";
function comboList(w) {
    const v = w.options?.values;
    try { return typeof v === "function" ? v(w) : v; } catch (_) { return null; }
}
function saneWidget(w, o) {
    if (w.type === "combo") {
        const list = comboList(w);
        if (Array.isArray(list) && list.length && !list.includes(w.value))
            w.value = (o && list.includes(o.default)) ? o.default : list[0];
        return;
    }
    if (!o || !("default" in o)) return;
    const d = o.default;
    if (typeof d === "number") {
        const v = typeof w.value === "number" ? w.value : NaN;
        if (!isFinite(v) || (o.min != null && v < o.min) || (o.max != null && v > o.max)) w.value = d;
    } else if (typeof d === "boolean") {
        if (typeof w.value !== "boolean") w.value = d;
    } else if (typeof d === "string") {
        if (typeof w.value !== "string") w.value = d;
    }
}
// ---------- самолечение (13.11, Роман: «делаешь ещё прогон, а нода красная — стоят не те значения», NaN после
// сворачивания) ----------
// Раз в секунду, при возврате окна и ПЕРЕД КАЖДЫМ «Запустить» нода проверяет свои поля. Сломанное (NaN, чужое слово
// в списке, число вне диапазона) возвращается к ПОСЛЕДНЕМУ ХОРОШЕМУ значению, а не к умолчанию. В консоль браузера
// пишется, какое поле сломалось и когда — чтобы найти виновника.
function validValue(w, o, v) {
    if (w.type === "combo") {
        const list = comboList(w);
        return !(Array.isArray(list) && list.length) || list.includes(v);
    }
    if (!o || !("default" in o)) return true;
    const d = o.default;
    if (typeof d === "number")
        return typeof v === "number" && isFinite(v) && !(o.min != null && v < o.min) && !(o.max != null && v > o.max);
    if (typeof d === "boolean") return typeof v === "boolean";
    if (typeof d === "string") return typeof v === "string";
    return true;
}
const HEAL_SPECS = new WeakMap();
let healTimer = null;
function untrack(node) {
    refs.delete(node.__swapRef);
    clearTimeout(node.__neronWire);
    node.__swapDisconnect?.();
    node.__swapStudioRemove?.();
    HEAL_SPECS.delete(node);
    if (!refs.size) {
        clearInterval(healTimer);
        healTimer = null;
    }
}
function checkNodes() {
    for (const node of liveNodes()) {
        const graph = node.graph;
        if (graph && (!graph.getNodeById || graph.getNodeById(node.id) === node)) node.__swapAttached = true;
        else if (node.__swapAttached) {
            untrack(node);
            continue;
        }
        try { healNode(node, "проверка"); node.__swapSync?.(); }
        catch (err) { console.warn("[Neron H3 Swap]", err); }
    }
    if (!refs.size) {
        clearInterval(healTimer);
        healTimer = null;
    }
}
function track(node, specs) {
    if (HEAL_SPECS.has(node)) return;
    HEAL_SPECS.set(node, specs);
    node.__swapRef = new WeakRef(node);
    node.__swapAttached = false;
    refs.add(node.__swapRef);
    node.__swapObserve?.();
    healTimer ??= setInterval(checkNodes, 1000);
}
function healNode(node, why) {
    const specs = HEAL_SPECS.get(node);
    if (!specs || !node.widgets) return;
    const good = node.__neronGood || {};
    const fixed = [];
    for (const w of node.widgets) {
        if (!w.name || !(specs[w.name] || w.name === "control_after_generate")) continue;
        const o = specs[w.name];
        if (validValue(w, o, w.value)) continue;
        const was = w.value;
        if (Object.prototype.hasOwnProperty.call(good, w.name) && validValue(w, o, good[w.name])) w.value = good[w.name];
        else saneWidget(w, o);
        fixed.push(`${w.name}: ${String(was)} → ${String(w.value)}`);
    }
    if (fixed.length) {
        console.warn(`[Neron H3 Swap] самолечение (${why}): ` + fixed.join("; "));
        try { node.setDirtyCanvas?.(true, true); app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
    }
    node.__neronGood = namedValues(node, specs);     // запомнить хорошие
}
function healAll(why) {
    for (const n of liveNodes()) { try { healNode(n, why); } catch (_) {} }
}
let HEAL_HOOKED = false;
function hookHeal() {
    if (HEAL_HOOKED) return;
    HEAL_HOOKED = true;
    document.addEventListener("visibilitychange", () => { if (!document.hidden) healAll("окно вернулось"); });
    window.addEventListener("focus", () => healAll("окно в фокусе"));
    const orig = app.graphToPrompt?.bind(app);
    if (orig) app.graphToPrompt = async function (...args) { healAll("перед запуском"); return orig(...args); };
}

function namedValues(node, specs) {
    const out = {};
    for (const w of node.widgets || [])
        if (w.name && (specs[w.name] || w.name === "control_after_generate")) out[w.name] = w.value;
    return out;
}
function restoreNamed(node, specs, named) {
    for (const w of node.widgets || []) {
        if (!w.name || !(specs[w.name] || w.name === "control_after_generate")) continue;
        if (named && Object.prototype.hasOwnProperty.call(named, w.name)) w.value = named[w.name];
        saneWidget(w, specs[w.name]);
    }
}

function resetAll(node, specs) {
    for (const w of node.widgets || []) {
        const o = specs[w.name];
        if (!o || w.name.endsWith("_model") || !("default" in o)) continue;
        w.value = o.default;
        try { w.callback?.(w.value, app.canvas, node, [0, 0], null); } catch (_) {}
    }
}

function ensureCss() {
    if (document.getElementById("nsw-css")) return;
    const st = document.createElement("style");
    st.id = "nsw-css";
    st.textContent = `
.nsw-root{box-sizing:border-box;width:100%;height:auto;color:#dde;font:12px sans-serif;padding:2px;display:block}
.nsw-root *{box-sizing:border-box}
.nsw-panel{display:flex;flex-direction:column;gap:6px;background:linear-gradient(180deg,#1f1b14,#16130e);border:1px solid #4f4333;border-radius:10px;padding:8px}
.nsw-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font:700 11px sans-serif;letter-spacing:.8px;color:#f0b46a;min-width:0}
.nsw-head-r{display:flex;align-items:center;gap:5px;flex:none}
.nsw-clock{font:700 11px ui-monospace,Consolas,monospace;letter-spacing:.2px;color:#f0a030;background:#1b1a14;border:1px solid #4a3b1b;border-radius:999px;padding:1px 7px;min-width:56px;text-align:center;white-space:nowrap}
.nsw-clock.run{color:#ffd28a;border-color:#8a6a2a}
.nsw-clock.done{color:#8fd694;border-color:#2e5a3a;background:#13201a}
.nsw-clock.err{color:#ff8b7b;border-color:#5a2e2a;background:#211414}
.nsw-lang{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0}
.nsw-expert-btn{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0;opacity:.85}
.nsw-expert-btn.on{background:#5a3b15;border-color:#c98a2b;color:#ffd28a;opacity:1}
.nsw-simple .nsw-exp{display:none !important}
.nsw-ctl{display:flex;flex-direction:column;gap:5px}
.nsw-sec{padding:3px 8px;border-radius:4px;font:700 10px sans-serif;letter-spacing:.7px;color:#fff;background:#3b4a63}
.nsw-row{display:flex;align-items:center;gap:7px;min-height:22px}
.nsw-row label{flex:0 0 42%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#cdbfae;font-size:12px}
.nsw-row input[type=range]{flex:1;min-width:0;accent-color:#f0a030}
.nsw-row .nsw-v{flex:0 0 44px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;font-size:12px}
.nsw-row select{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px;font-size:12px}
.nsw-row input[type=number]{flex:1;min-width:0;background:#241f18;color:#eee;border:1px solid #5a5040;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.nsw-row .nsw-x{flex:none;color:#cdbfae;font-size:12px}
.nsw-row input[type=checkbox]{accent-color:#f0a030;width:15px;height:15px}
.nsw-area{display:flex;flex-direction:column;gap:3px}
.nsw-lab{color:#cdbfae;font-size:11px}
.nsw-ta{width:100%;min-height:44px;background:#12151b;color:#e8f1ff;border:1px solid #3a4a5e;border-radius:6px;padding:6px 8px;font:12px/1.4 sans-serif;outline:none;resize:vertical}
.nsw-ta:focus{border-color:#c98a2b}
.nsw-note{color:#93a2b4;font-size:11px;line-height:1.4}
.nsw-note.blue{color:#8fb3d9}
.nsw-note.warn{color:#e0b26a}
.nsw-btns{display:flex;gap:6px;flex-wrap:wrap}
.nsw-btns .nsw-btn{flex:1 1 21%;width:auto}
.nsw-btn{flex:none;min-width:34px;padding:5px 9px;border:1px solid #5a5040;border-radius:6px;background:#2e2820;color:#f3ead9;cursor:pointer;font:600 12px sans-serif}
.nsw-btn:hover{background:#3d3529}
.nsw-btn.warn{background:#4a2c22;border-color:#8a4a38}
.nsw-btn.go{background:#22543d;border-color:#2f855a}
.nsw-status{color:#9ab;font-size:11px;min-height:14px}
.nsw-status.busy{color:#f0c674}
.nsw-status.ok{color:#8fd694}
.nsw-status.err{color:#ff8b7b}
.nsw-bar{height:4px;background:#222a35;border-radius:3px;overflow:hidden}
.nsw-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#2d8a5e,#f0a030);transition:width .25s linear}
.nsw-box{background:#1b1d23;color:#dde;border:1px solid #555;border-radius:8px;max-width:680px;max-height:84vh;overflow:auto;padding:16px 20px;font:13px/1.55 sans-serif;white-space:pre-wrap}
`;
    document.head.appendChild(st);
}
const language = () => localStorage.getItem("neron_swap_lang") || (navigator.language.startsWith("ru") ? "ru" : "en");
const tr = (ru, en) => language() === "ru" ? ru : en;
function translated(s) {
    const parts = String(s).split(" / ");
    return parts.length === 2 ? tr(...parts) : s;
}
function mk(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls ? "nsw-" + cls : "";
    if (text != null) e.textContent = text;
    return e;
}
function button(text, click, cls = "") {
    const e = mk("button", "btn", text);
    if (cls) e.classList.add("nsw-" + cls);
    e.type = "button";
    e.onclick = click;
    return e;
}
const groups = [
    ["ГЛАВНОЕ / MAIN", "#2d6a4f", {
        who:"Кого заменить / Target", what:"Что заменить / Replace", seconds:"Длительность, с / Duration, s",
        auto_overlap:"Автоперекрытие / Auto overlap", recovery:"После сбоя / Recovery",
        frame_format:"Формат / Aspect ratio", quality:"Качество / Quality",
        custom_w:"Ширина, px / Width, px", custom_h:"Высота, px / Height, px",
        sound:"Звук / Audio", hint:"Пожелание / Hint",
    }],
    ["СИД / SEED", "#6b4a8a", {seed:"Сид / Seed", control_after_generate:"После запуска / After run"}],
    ["ГЕНЕРАЦИЯ / GENERATION", "#2f5f8a", {
        steps:"Шаги / Steps", swap_strength:"Сила замены / Swap strength",
        overlap_frames:"Перекрытие, кадры / Overlap frames",
        reuse_frames:"Кэш масок / Reuse masks",
        ref_quality:"Фото-образец / Photo quality",fast_attention:"Быстрое внимание / Fast attention",
    }],
    ["МАСКА И КРАЯ / MASK & EDGES", "#2e6f5e", {
        draw:"Рисовать / Draw", keep_outside:"Сохранять фон / Keep background", expand_px:"Запас маски, px / Mask margin, px",
        feather_px:"Мягкий край, px / Feather, px", threshold:"Порог поиска / Threshold", blur_strength:"Размытие образца / Reference blur",
        tight_edges:"Точные края SAM3 / Tight SAM3 edges", precise_edges:"Вклейка по альфе / Alpha paste",
        hair_fit:"Причёска под фото / Fit hairstyle",
    }],
    ["МОДЕЛИ / MODELS", "#7a5033", {
        unet_model:"Модель H3 / H3 model", clip_model:"Текст / Text encoder", vae_video_model:"VAE видео / Video VAE",
        vae_audio_model:"VAE звука / Audio VAE",turbo_lora_model:"Турбо LoRA / Turbo LoRA",
        swap_lora_model:"Замена LoRA / Swap LoRA",sam_model:"SAM3",matte_model:"Маттинг / Matting",
    }],
];
const actions = {
    fixed:"Фиксированный / Fixed", randomize:"Случайный / Randomize", increment:"Увеличить / Increment", decrement:"Уменьшить / Decrement",
};
function mountPanel(node, specs) {
    ensureCss();
    for (const w of node.widgets) {
        w.hidden = true;
        w.computeSize = () => [0, -4];
        if (w.element?.style) w.element.style.display = "none";
        if (w.inputEl?.style) w.inputEl.style.display = "none";
    }
    const root = mk("div","root"), panel = mk("div","panel");
    root.append(panel);
    for (const ev of ["pointerdown","mousedown","wheel","keydown","contextmenu"]) {
        root.addEventListener(ev,e => { if (e.target.closest("select,input,textarea,button")) e.stopPropagation(); });
    }
    const head = mk("div","head"), right = mk("div","head-r"), clock = mk("span","clock");
    const controls = mk("div","ctl"), buttons = mk("div","btns"), status = mk("div","status");
    const bar = mk("div","bar"), fill = mk("i");
    bar.append(fill);
    const change = (w, value) => {
        if (value === w.value) return;
        w.value = value;
        w.callback?.(value,app.canvas,node,[0,0],null);
        node.graph?.change?.();
        node.setDirtyCanvas(true,true);
    };
    const expert = button("", () => {
        change(getWidget(node,"expert"), !wv(node,"expert"));
        sync();
    }, "expert-btn");
    const lang = button("", () => {
        localStorage.setItem("neron_swap_lang",tr("en","ru"));
        window.dispatchEvent(new Event("neron-h3swap-lang"));
        for (const n of liveNodes()) n.__swapSync?.(true);
    }, "lang");
    right.append(clock,expert,lang);
    head.append(mk("span","","🎭 Neron H3 Swap"),right);
    const models = button("",()=>openModelsDialog(false));
    const reset = button("",()=>{resetAll(node,specs);sync(true);});
    const help = button("",showHelpDialog);
    buttons.append(models, reset, help);
    panel.append(head,controls,buttons,bar,status);
    const height = () => panel.scrollHeight + 12;
    const dw = node.addDOMWidget("neron_swap_ui","neron_swap_ui",root,
        {serialize:false,hideOnZoom:false,getMinHeight:height,getHeight:height});
    dw.serialize = false;
    dw.computeSize = () => [Math.max(440,node.size[0]),height()];
    const fit = () => {
        if (!panel.scrollHeight || !node.graph) return;
        const h = node.computeSize()[1];
        if (Math.abs(h-node.size[1])>1 || node.size[0]<440) node.setSize([Math.max(440,node.size[0]),h]);
    };
    const observer = new ResizeObserver(fit);
    const studio = button("", attachStudio(node, panel, fit, liveNodes));
    buttons.prepend(studio);
    node.__swapObserve = () => observer.observe(panel);
    node.__swapDisconnect = () => observer.disconnect();
    let fields = [];
    function addField(name, title) {
        const w = getWidget(node,name);
        if (!w) return;
        const cfg = specs[name] || {};
        const row = mk("div",name==="hint" ? "area" : "row");
        const label = mk("label","",translated(title));
        row.title = cfg.tooltip?.split(/\n\nEN:\s*/)[language()==="en"?1:0] || cfg.tooltip || "";
        row.dataset.field = name;
        row.append(label);
        let input, value, list;
        if (w.type === "combo" || name==="control_after_generate") {
            input = mk("select");
            list = comboList(w) || [];
            for (const option of list) {
                const text = actions[option] || option;
                input.add(new Option(translated(text),option));
            }
            input.onchange = () => { change(w,input.value); sync(); };
        } else if (name === "hint") {
            input = mk("textarea","ta");
            input.rows = 2;
            input.oninput = () => change(w,input.value);
        } else if (typeof cfg.default === "boolean") {
            input = mk("input");
            input.type = "checkbox";
            input.onchange = () => { change(w,input.checked); sync(); };
        } else {
            input = mk("input");
            const dimension = name==="custom_w" || name==="custom_h";
            input.type = name==="seed" || dimension ? "number" : "range";
            input.min = cfg.min; input.max = cfg.max; input.step = cfg.step || 1;
            if (dimension) {
                input.onchange = () => {
                    const px = Math.round((input.valueAsNumber || w.value) / cfg.step) * cfg.step;
                    change(w,Math.max(cfg.min,Math.min(cfg.max,px)));
                    input.value = w.value;
                };
            } else if (name==="seed") {
                input.onchange = () => {
                    change(w,Math.max(0,Math.min(Number.MAX_SAFE_INTEGER, Math.round(input.valueAsNumber || 0))));
                    input.value = w.value;
                };
                value = button("🎲",()=>{ change(w,Math.floor(Math.random()*2**48)); input.value=w.value; });
            } else {
                value = mk("span","v");
                input.oninput = () => { change(w,input.valueAsNumber); value.textContent = input.value; };
            }
        }
        input.setAttribute("aria-label",label.textContent);
        row.append(input);
        if (value) row.append(value);
        controls.append(row);
        if (name==="auto_overlap") {
            const plan = mk("div","note");
            controls.append(plan);
            fields.push(() => {
                const seconds = Number(wv(node,"seconds"));
                plan.hidden = !(seconds > 15);
                if (plan.hidden) return;
                const frames = Math.round(seconds*24);
                const limit = Number(wv(node,"overlap_frames")) || 22;
                const min = wv(node,"auto_overlap") ? Math.min(11,limit) : limit;
                const count = Math.ceil((frames-min)/(124-min));
                const overlap = Math.min(limit,Math.floor((124*count-frames)/(count-1)));
                plan.textContent = tr(`На ${seconds} с · блоков: ${count} · кадров на стыке: ${overlap}`,
                    `For ${seconds} s: ${count} segments, ${overlap} frames of overlap.`);
            });
        }
        if (name==="custom_h") {
            const warning = mk("div","note warn");
            controls.append(warning);
            fields.push(() => {
                const pixels = wv(node,"custom_w") * wv(node,"custom_h");
                const show = !wiredSize(node) && wv(node,"frame_format")==="Свой размер / Custom" && pixels>1344*768;
                warning.hidden = !show;
                if (show) {
                    const gib = (pixels*12*24*wv(node,"seconds")/2**30).toFixed(1);
                    warning.textContent = tr(`⚠ Объём кадров: до ${gib} ГиБ. Проверь место на диске и видеопамять.`,
                        `⚠ Frame data: up to ${gib} GiB. Check disk space and VRAM.`);
                }
            });
        }
        fields.push(() => {
            if (document.activeElement !== input) {
                if (input.type==="checkbox") input.checked = w.value;
                else if (input.value !== String(w.value)) input.value = w.value;
            }
            if (input.type==="range") value.textContent = input.value;
            if (list) input.title = w.value;
            if (["overlap_frames","auto_overlap","recovery"].includes(name))
                row.style.display = wv(node,"seconds") > 15 ? "" : "none";
            if (name==="overlap_frames") label.textContent = wv(node,"auto_overlap")
                ? tr("Макс. перекрытие","Max overlap") : translated(title);
            if (["frame_format","quality","custom_w","custom_h"].includes(name)) {
                const custom = wv(node,"frame_format") === "Свой размер / Custom";
                const visible = name==="frame_format" || (name==="quality" ? !custom : custom);
                row.style.display = visible && !wiredSize(node) ? "" : "none";
            }
        });
    }
    let mode;
    function sync(force=false) {
        const ex = !!wv(node,"expert");
        if (force || mode!==ex) {
            mode=ex;
            controls.replaceChildren();
            fields=[];
            expert.classList.toggle("on",ex);
            expert.textContent=tr("⚙ Эксперт","⚙ Expert");
            lang.textContent="🌐 "+language().toUpperCase();
            reset.textContent=tr("↺ Сброс","↺ Reset");
            help.textContent=tr("❓ Справка","❓ Help");
            studio.textContent=tr("✨ Студия","✨ Studio");
            node.__swapStudioLang?.();
            for (const [title,color,entries] of groups) {
                const sec=mk("div","sec",translated(title));
                sec.style.background=color;
                controls.append(sec);
                for (const [key,label] of Object.entries(entries)) addField(key,label);
                if (!ex) break;
            }
            requestAnimationFrame(fit);
        }
        for (const update of fields) update();
        models.textContent=translated(node.__swapModelLabel || MODELS_BTN);
        const {running,start,end,result,i,total,stage} = CLOCK;
        clock.textContent="⏱ "+(start?fmt((end||Date.now())-start):"--:--");
        clock.className="nsw-clock "+(running?"run":result==="ok"?"done":result?"err":"");
        status.className="nsw-status "+(running?"busy":result==="ok"?"ok":result?"err":"");
        status.textContent = running ? (translated(stage) || tr("Подготовка…","Preparing…")) + (total?` · ${i}/${total}`:"")
            : result==="ok"?tr("✅ Готово","✅ Done"):result==="error"?tr("Ошибка генерации","Generation error")
            : result==="stop"?tr("Остановлено","Stopped"):tr("Ожидание запуска","Waiting for a run");
        if (running && CLOCK.stageT0) status.textContent += ` · ${fmt(Date.now()-CLOCK.stageT0)}`;
        if (running && CLOCK.segment) {
            status.textContent = `${CLOCK.segment}/${CLOCK.segments} · ` + status.textContent;
            if (CLOCK.etaEnd > Date.now()) status.textContent += tr(" · осталось ≈"," · ETA ≈") + fmt(CLOCK.etaEnd-Date.now());
        }
        fill.style.width = (running ? total?Math.min(100,100*i/total):0 : result==="ok"?100:0)+"%";
    }
    node.__swapSync = sync;
    sync();
}

app.registerExtension({
    name: "Neron.H3.HeroSwap",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE) return;
        const specs = {};
        for (const grp of ["required", "optional"])
            for (const [k, s] of Object.entries(nodeData.input?.[grp] || {}))
                specs[k] = (Array.isArray(s) && s[1] && typeof s[1] === "object") ? s[1] : {};

        const origCreated = nodeType.prototype.onNodeCreated;
        const origConfigure = nodeType.prototype.onConfigure;
        const origRemoved = nodeType.prototype.onRemoved;
        const origAdded = nodeType.prototype.onAdded;
        nodeType.prototype.onAdded = function () {
            const r = origAdded?.apply(this, arguments);
            track(this, specs);
            this.__swapAttached = true;
            return r;
        };
        nodeType.prototype.onRemoved = function () {
            untrack(this);
            return origRemoved?.apply(this, arguments);
        };

        nodeType.prototype.onNodeCreated = function () {
            const r = origCreated?.apply(this, arguments);
            const node = this;
            node.color = NODE_COLOR;
            node.bgcolor = NODE_BGCOLOR;
            hookHeal();
            mountPanel(node, specs);
            track(node, specs);
            hookClock();
            hookDownload();
            fetchStatus().then((s) => {
                if (s && !s.all_present && !DL.autoShown) { DL.autoShown = true; openModelsDialog(true); }
            });
            return r;
        };
        const origConn = nodeType.prototype.onConnectionsChange;
        nodeType.prototype.onConnectionsChange = function () {
            const r = origConn?.apply(this, arguments);
            clearTimeout(this.__neronWire);
            this.__neronWire = setTimeout(() => this.__swapSync?.(), 30);
            return r;
        };
        const origSerialize = nodeType.prototype.onSerialize;
        nodeType.prototype.onSerialize = function (o) {
            const r = origSerialize?.apply(this, arguments);
            try {
                o.properties = o.properties || {};
                o.properties[NAMED] = namedValues(this, specs);
            } catch (_) {}
            return r;
        };
        nodeType.prototype.onConfigure = function (info) {
            const r = origConfigure?.apply(this, arguments);
            const named = info?.properties?.[NAMED] || this.properties?.[NAMED];
            restoreNamed(this, specs, named);
            this.__neronGood = namedValues(this, specs);
            this.__swapSync?.(true);
            this.__swapRestore?.();
            return r;
        };
    },
});
