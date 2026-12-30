// 🎬 Neron H3 Cinema — плеер и живое превью прямо на ноде (TAEH3), плюс «H3 Latent Player».
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

const LS_LANG = "neron_cinema_lang";
const getLang = () => (localStorage.getItem(LS_LANG) === "en" ? "en" : "ru");
const setLang = (l) => { localStorage.setItem(LS_LANG, l); window.dispatchEvent(new Event("neron-cinema-lang")); };
const tr = (pair) => {
  const [ru, en] = Array.isArray(pair) ? pair : String(pair).split(" / ");
  return getLang() === "en" ? (en ?? ru) : ru;
};
const SERVER_EN = [
  [/^Проверяю модели.*$/, "Checking models (missing ones download automatically)…"],
  [/^Кодирую текст.*$/, "Encoding prompt and starting frame…"],
  [/^Загружаю модель.*$/, "Loading model and quality LoRAs…"],
  [/^Блок (\d+)\/(\d+): генерация, (\d+) шагов…/, "Block $1/$2: generating, $3 steps…"],
  [/^Блок (\d+)\/(\d+): раскодировка…/, "Block $1/$2: decoding…"],
  [/^Блок (\d+)\/(\d+) готов за (\d+) с/, "Block $1/$2 ready in $3 s"],
  [/^Склеиваю блоки…/, "Joining blocks…"],
  [/^Апскейл 2K: RelayVSR ×2…/, "2K upscale: RelayVSR ×2…"],
  [/^Апскейл: Ланцош ×2…/, "Upscale: Lanczos ×2…"],
  [/^✅ Готово за ([\d.]+) с · (\d+)×(\d+) · ([\d.]+) с/, "✅ Done in $1 s · $2×$3 · $4 s"],
  [/^⏳ Идёт генерация…/, "⏳ Generating…"],
  [/^❌ Ошибка — подробности в логе\/консоли/, "❌ Error — see log/console"],
  [/^Остановлено$/, "Interrupted"],
  [/^Ждёт запуска\. Превью появится прямо здесь\./, "Waiting for a run. The preview will appear right here."],
  [/^Ждёт запуска\.$/, "Waiting for a run."],
  [/^Открой \.h3latent — покажу без запуска графа\./, "Open a .h3latent — I will show it without running the graph."],
  [/^Здесь появится превью: живые кадры, кадры блока или готовый ролик\./, "Preview appears here: live frames, block frames or the final clip."],
  [/^Здесь появится превью: кадры танца, кадры блока или готовый ролик\./, "Preview appears here: live frames, block frames or the final clip."],
  [/^Кадры появятся здесь\. Плеер работает без запуска графа\./, "Frames will appear here. The player works without running the graph."],
  [/^Кадры с входа пульта \(видео-превью\)$/, "Pult input frames (video preview)"],
  [/^Живое превью: шаг (\d+)\/(\d+) — сцена складывается…/, "Live preview: step $1/$2 — the scene is taking shape…"],
  [/^Живое превью: шаг (\d+)\/(\d+) — танец складывается…/, "Live preview: step $1/$2 — the scene is taking shape…"],
  [/^Блок (\d+)\/(\d+) готов \(превью TAEH3, приближённое\)/, "Block $1/$2 ready (TAEH3 preview, approximate)"],
  [/^Латент проигран через TAEH3/, "Latent played via TAEH3"],
  [/^Загружаю (.+)…/, "Uploading $1…"],
  [/^Декодирую TAEH3…/, "Decoding with TAEH3…"],
  [/^Готово: (.+) — ([\d.]+) с/, "Done: $1 — $2 s"],
  [/^Ошибка: (.+)/, "Error: $1"],
  [/^Автопромптер: проверяю llama-server…$/, "AutoPrompt: checking llama-server…"],
  [/^Автопромптер: проверяю модель и mmproj…$/, "AutoPrompt: checking model and mmproj…"],
  [/^Автопромптер: качаю (.+?) — (\d+)% \((.+?)\)…$/, "AutoPrompt: downloading $1 — $2% ($3)…"],
  [/^Автопромптер: качаю (.+?) \((.+?)\) — один раз…$/, "AutoPrompt: downloading $1 ($2) — one time…"],
  [/^Автопромптер: загружаю LLM в память…$/, "AutoPrompt: loading LLM into memory…"],
  [/^Автопромптер: думаю над промтом.*$/, "AutoPrompt: writing the prompt (scene, mechanics, sound)…"],
  [/^Автопромптер: выгружаю LLM из видеопамяти…$/, "AutoPrompt: unloading LLM from VRAM…"],
  [/^✅ Автопромптер: готово за ([\d.]+) с \(LLM ([\d.]+) с\) · (\d+) слов · (\d+) симв\.(.*)$/, "✅ AutoPrompt: done in $1 s (LLM $2 s) · $3 words · $4 chars.$5"],
  [/^❌ Автопромптер: (.*)$/, "❌ AutoPrompt: $1"],
];
const trServer = (txt) => {
  const s = String(txt || "");
  if (getLang() !== "en") return s;
  for (const [re, rep] of SERVER_EN) if (re.test(s)) return s.replace(re, rep);
  return s;
};

function ensureCss() {
  if (document.getElementById("cjn-css")) return;
  const st = document.createElement("style");
  st.id = "cjn-css";
  st.textContent = `
.cjn-root{box-sizing:border-box;width:100%;height:100%;min-height:0;color:#dde;font:12px sans-serif;padding:2px;display:flex;flex-direction:column}
.cjn-root *{box-sizing:border-box}
.cjn-panel{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:6px;background:linear-gradient(180deg,#1b1f27,#15181e);border:1px solid #33404f;border-radius:10px;padding:8px}
.cjn-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font:700 11px sans-serif;letter-spacing:.8px;color:#9fc4ea;min-width:0}
.cjn-head-r{display:flex;align-items:center;gap:5px;flex:none}
.cjn-head .cjn-badge{font-weight:600;letter-spacing:0;color:#f0a030;background:#2a2213;border:1px solid #5c4520;border-radius:999px;padding:1px 8px;font-size:10px;white-space:nowrap}
.cjn-clock{font:700 11px ui-monospace,Consolas,monospace;letter-spacing:.2px;color:#f0a030;background:#1b1a14;border:1px solid #4a3b1b;border-radius:999px;padding:1px 7px;min-width:56px;text-align:center;white-space:nowrap}
.cjn-clock.run{color:#ffd28a;border-color:#8a6a2a}
.cjn-clock.done{color:#8fd694;border-color:#2e5a3a;background:#13201a}
.cjn-clock.err{color:#ff8b7b;border-color:#5a2e2a;background:#211414}
.cjn-lang{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0}
.cjn-expert-btn{flex:none;padding:2px 7px;font-size:10px;min-width:0;border-radius:999px;letter-spacing:0;opacity:.85}
.cjn-expert-btn.on{background:#4b3415;border-color:#c98a2b;color:#ffd28a;opacity:1}
.cjn-simple .cjn-exp{display:none !important}
.cjn-root:not(.cjn-simple) .cjn-simple-only{display:none !important}
.cjn-ctl{display:flex;flex-direction:column;gap:5px}
.cjn-sec{padding:3px 8px;border-radius:4px;font:700 10px sans-serif;letter-spacing:.7px;color:#fff;background:#3b4a63}
.cjn-row{display:flex;align-items:center;gap:7px;min-height:22px}
.cjn-row label{flex:0 0 40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#bbc;font-size:12px}
.cjn-row input[type=range]{flex:1;min-width:0;accent-color:#f0a030}
.cjn-row .cjn-v{flex:0 0 42px;text-align:right;color:#fff;font-variant-numeric:tabular-nums;font-size:12px}
.cjn-row select{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px;font-size:12px}
.cjn-row input[type=checkbox]{accent-color:#40916c;width:15px;height:15px}
.cjn-lab{color:#bbc;font-size:12px}
.cjn-ta{width:100%;min-height:72px;resize:vertical;background:#101a2b;color:#e8f1ff;border:1px solid #334c72;border-radius:6px;padding:6px 8px;font:13px/1.45 sans-serif;outline:none}
.cjn-seedrow{display:flex;gap:7px;align-items:center;min-height:22px}
.cjn-seedrow label{flex:0 0 40%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#bbc;font-size:12px}
.cjn-seedrow input[type=number]{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.cjn-seedrow .cjn-btn{width:auto;padding:3px 10px;flex:none}
.cjn-fileinput{flex:1;min-width:0;background:#1f2127;color:#eee;border:1px solid #555;border-radius:4px;padding:3px 6px;font:12px sans-serif}
.cjn-btns{display:flex;gap:6px}
.cjn-btns .cjn-btn{flex:1;width:auto}
.cjn-modal{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99999;display:flex;align-items:center;justify-content:center}
.cjn-modal .cjn-box{background:#1b1d23;color:#dde;border:1px solid #555;border-radius:8px;max-width:640px;max-height:82vh;overflow:auto;padding:16px 20px;font:13px/1.55 sans-serif;white-space:pre-wrap}
.cjn-hidden{display:none !important}
.cjn-lora{display:flex;flex-direction:column;gap:3px;border-top:1px dashed #2a3542;padding-top:4px}
.cjn-lora:first-of-type{border-top:none;padding-top:0}
.cjn-stage{flex:1 1 auto;position:relative;width:100%;background:#0c0f14;border:1px solid #2a3542;border-radius:8px;overflow:hidden;display:flex;align-items:center;justify-content:center;min-height:60px}
.cjn-stage canvas{display:none;width:auto;height:auto;max-width:100%;max-height:100%;background:#000}
.cjn-stage video{display:none;width:auto;height:auto;max-width:100%;max-height:100%;background:#000}
.cjn-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#5d6b7c;font-size:12px;text-align:center;padding:10px 14px;pointer-events:none}
.cjn-ctrl{display:flex;align-items:center;gap:6px}
.cjn-btn{flex:none;min-width:34px;padding:4px 9px;border:1px solid #4a5566;border-radius:6px;background:#262c36;color:#e8eef7;cursor:pointer;font:600 12px sans-serif}
.cjn-btn:hover{background:#333b48}
.cjn-btn.on{background:#4b3415;border-color:#c98a2b;color:#ffd28a}
.cjn-range{flex:1;min-width:0;accent-color:#f0a030}
.cjn-time{flex:none;min-width:74px;text-align:right;font-variant-numeric:tabular-nums;color:#cfd8e3;font-size:11px}
.cjn-meta{color:#8fa0b4;font-size:11px;line-height:1.35;min-height:14px;word-break:break-word}
.cjn-status{color:#9ab;font-size:11px;min-height:14px}
.cjn-status.busy{color:#f0c674}
.cjn-status.ok{color:#8fd694}
.cjn-status.err{color:#ff8b7b}
.cjn-openrow{display:flex;align-items:center;gap:6px}
.cjn-openrow .cjn-btn{flex:none}
.cjn-openrow .cjn-file{flex:1;min-width:0;color:#8fa0b4;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cjn-bar{height:4px;background:#222a35;border-radius:3px;overflow:hidden}
.cjn-bar>i{display:block;height:100%;width:0%;background:linear-gradient(90deg,#2d8a5e,#f0a030);transition:width .25s linear}
`;
  document.head.appendChild(st);
}

function hasWidget(node, name) { return !!(node.widgets && node.widgets.find((w) => w.name === name)); }
function wget(node, name) { return (node.widgets && node.widgets.find((w) => w.name === name)) || null; }
function wset(node, name, value) {
  const w = wget(node, name);
  if (!w) return;
  w.value = value;
  try { w.callback?.(value, app.canvas, node, [0, 0], null); } catch (_) {}
  try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}

function hideWidget(w) {
  if (!w) return;
  w.type = "hidden"; w.hidden = true; w.computeSize = () => [0, -4];
  for (const e of [w.inputEl, w.element]) if (e && e.style) e.style.display = "none";
}
const mkEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const setT = (el, pair) => { el.dataset.t = JSON.stringify(pair); el.textContent = tr(pair); return el; };
const relabelTree = (root) => root.querySelectorAll("[data-t]").forEach((n) => { try { n.textContent = tr(JSON.parse(n.dataset.t)); } catch (_) {} });
function uiSection(pair, color) { const s = setT(mkEl("div", "cjn-sec"), pair); if (color) s.style.background = color; return s; }
function uiButton(pair, onClick, cls = "") {
  const b = setT(mkEl("button", "cjn-btn " + cls), pair); b.type = "button"; b.onclick = onClick; return b;
}
function uiSlider(pair, min, max, step, onInput) {
  const row = mkEl("div", "cjn-row");
  const lab = setT(mkEl("label"), pair);
  const r = mkEl("input"); r.type = "range"; r.min = min; r.max = max; r.step = step;
  const v = mkEl("span", "cjn-v");
  const dec = String(step).includes(".") ? String(step).split(".")[1].length : 0;
  r.oninput = () => { v.textContent = (+r.value).toFixed(dec); onInput(+r.value); };
  row.append(lab, r, v);
  return { row, set(val) { r.value = val; v.textContent = (+val).toFixed(dec); } };
}
function uiSelect(pair, options, onChange) {
  const row = mkEl("div", "cjn-row");
  const lab = setT(mkEl("label"), pair);
  const s = mkEl("select");
  (options || []).forEach((o) => { const op = setT(mkEl("option"), o); op.value = o; s.appendChild(op); });
  s.onchange = () => onChange(s.value);
  row.append(lab, s);
  return { row, set(v) { s.value = v; } };
}
function uiToggle(pair, onChange) {
  const row = mkEl("div", "cjn-row");
  const lab = setT(mkEl("label"), pair);
  const c = mkEl("input"); c.type = "checkbox"; c.onchange = () => onChange(c.checked);
  row.append(lab, c);
  return { row, set(v) { c.checked = !!v; } };
}
const domVisible = (el) => !!(el && el.isConnected && el.getClientRects().length > 0);
const isExpert = (node) => !!(node && node.properties && node.properties.neron_expert);
function addExpertBtn(node, parent) {
  const b = mkEl("button", "cjn-btn cjn-expert-btn"); b.type = "button";
  b.dataset.t = JSON.stringify(["⚙ Эксперт", "⚙ Expert"]);
  b.textContent = tr(["⚙ Эксперт", "⚙ Expert"]);
  b.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]);
  b.onclick = () => setExpert(node, !isExpert(node));
  (node.__cjnExpertBtns = node.__cjnExpertBtns || []).push(b);
  b.classList.toggle("on", isExpert(node));
  parent.append(b);
  return b;
}
function applyExpert(node) {
  const exp = isExpert(node);
  const root = node.__cjnDomRoot || (node.__cjnPlayer && node.__cjnPlayer.root) || null;
  if (root) root.classList.toggle("cjn-simple", !exp);
  (node.__cjnExpertBtns || []).forEach((b) => {
    b.classList.toggle("on", exp);
    b.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]);
  });
  try { node.__cjnExpertSync && node.__cjnExpertSync(); } catch (_) {}
  try { node.__cjnSimpleFit && node.__cjnSimpleFit(); } catch (_) {}
  try { node.__cjnPlayer && node.__cjnPlayer.refit && node.__cjnPlayer.refit(true); } catch (_) {}
  try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}
function setExpert(node, v) {
  node.properties = node.properties || {};
  node.properties.neron_expert = !!v;
  applyExpert(node);
}
function expGroup(...els) { const d = mkEl("div", "cjn-exp"); d.style.cssText = "display:flex;flex-direction:column;gap:5px"; d.append(...els); return d; }

function showHelpModal(pairTitle, pairText) {
  const m = mkEl("div", "cjn-modal");
  const box = mkEl("div", "cjn-box");
  box.textContent = tr(pairText);
  const close = uiButton(["Закрыть", "Close"], () => m.remove());
  close.style.marginTop = "12px"; close.style.width = "auto";
  box.appendChild(close);
  m.onclick = (e) => { if (e.target === m) m.remove(); };
  m.appendChild(box);
  document.body.appendChild(m);
}
const LABEL_RU = { prompt: "prompt", seconds: "seconds" };

function buildCinemaControls(node, panel, specs) {
  const box = mkEl("div", "cjn-ctl");
  box.append(uiSection(["ГЛАВНОЕ / MAIN", "ГЛАВНОЕ / MAIN"], "#2d6a4f"));
  const pLab = setT(mkEl("div", "cjn-lab"), ["Что происходит в ролике", "What happens in the video"]);
  const ta = mkEl("textarea", "cjn-ta"); ta.spellcheck = false;
  ta.dataset.ph = JSON.stringify(["Например: девушка в белом платье плавно танцует, улыбается, поворачивается к камере…", "For example: the girl in a white dress dances smoothly, smiles, turns to the camera…"]);
  ta.oninput = () => wset(node, "prompt", ta.value);
  const pNote = mkEl("div", "cjn-note"); pNote.style.cssText = "color:#8fb3d9;font-size:10px;line-height:1.3;display:none";
  const promptWrap = mkEl("div", "cjn-promptwrap"); promptWrap.style.cssText = "display:flex;flex-direction:column;gap:5px";
  promptWrap.append(pLab, ta, pNote);
  box.append(promptWrap);
  const secSl = uiSlider(["Длительность, с", "Length, s"], 1, 15, 0.5, (v) => { wset(node, "seconds", v); pushSecondsUp(node, v); }); box.append(secSl.row);
  node.__cjnSetSec = (v) => { secSl.set(Number(v)); };
  const secNote = setT(mkEl("div", "cjn-note"), ["🔗 Синхронизировано с 🧠 AutoPrompt (вход seconds_in): длина берётся с его выхода seconds. Ползунок здесь — запасной, если автопромптер выключен (Ctrl+B).", "🔗 Synced with 🧠 AutoPrompt (seconds_in input): length comes from its seconds output. The slider here is the fallback when AutoPrompt is bypassed (Ctrl+B)."]);
  secNote.style.color = "#8fb3d9"; secNote.style.fontSize = "10px"; secNote.style.lineHeight = "1.3"; secNote.style.display = "none"; box.append(secNote);
  const aspectSel = uiSelect(["Формат кадра", "Frame aspect"], specs.aspect?.[0], (v) => wset(node, "aspect", v)); box.append(aspectSel.row);
  const aspNote = setT(mkEl("div", "cjn-exp cjn-note"), ["1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 — или «как на фото». Если формат не совпадает с фото, стартовый кадр обрезается по центру (crop).", "1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 — or “match photo”. If it differs from the photo, the start frame is center-cropped."]);
  aspNote.style.color = "#7f8fa3"; aspNote.style.fontSize = "10px"; aspNote.style.lineHeight = "1.3"; box.append(aspNote);
  const enhSel = uiSelect(["Качество", "Quality"], specs.enhance?.[0], (v) => wset(node, "enhance", v)); box.append(enhSel.row);
  const mfT = uiToggle(["🎬 Motion Fix — убрать размытие в движении", "🎬 Motion Fix — de-blur fast motion"], (v) => wset(node, "motion_fix", v)); box.append(mfT.row);
  const mfNote = setT(mkEl("div", "cjn-exp cjn-note"), ["Латентная чистка быстрых блоков (Temporal Upscaler V2, 2 шага). Веса CC BY-NC 4.0.", "Latent repair of fast-motion blocks (Temporal Upscaler V2, 2 steps). Weights CC BY-NC 4.0."]);
  mfNote.style.color = "#7f8fa3"; mfNote.style.fontSize = "10px"; mfNote.style.lineHeight = "1.3"; box.append(mfNote);
  const modeSel = uiSelect(["Режим (шагов)", "Mode (steps)"], specs.mode?.[0], (v) => wset(node, "mode", v)); modeSel.row.classList.add("cjn-exp"); box.append(modeSel.row);
  const upSel = uiSelect(["Финал (2K) — внутри движка", "Final (2K) — inside engine"], specs.upscale?.[0], (v) => wset(node, "upscale", v)); upSel.row.classList.add("cjn-exp"); box.append(upSel.row);

  const seedRow = mkEl("div", "cjn-seedrow");
  const seedLab = setT(mkEl("label"), ["Сид", "Seed"]);
  const seedInp = mkEl("input"); seedInp.type = "number"; seedInp.min = "0"; seedInp.max = "4294967295"; seedInp.step = "1";
  seedInp.onchange = () => { const v = Number(seedInp.value); if (isFinite(v)) wset(node, "seed", Math.max(0, Math.trunc(v))); };
  const dice = uiButton(["🎲", "🎲"], () => { wset(node, "seed", Math.floor(Math.random() * 0xFFFFFFFF)); sync(); });
  seedRow.append(seedLab, seedInp, dice);
  const saveT = uiToggle(["Сохранять латенты (.h3latent)", "Save latents (.h3latent)"], (v) => wset(node, "save_latents", v));
  box.append(expGroup(uiSection(["СИД И ЛАТЕНТЫ (эксперт) / SEED & LATENTS (expert)", "СИД И ЛАТЕНТЫ (эксперт) / SEED & LATENTS (expert)"], "#6b4a8a"), seedRow, saveT.row));

  const foot = mkEl("div", "cjn-btns");
  foot.append(uiButton(["❓ Справка", "❓ Help"], () => showHelpModal(null, [
    "🎬 Neron H3 Cinema — максимум качества H3 за приемлемое время.\n\n• prompt — что происходит в ролике (можно по-русски, английский надёжнее).\n• Длительность 1–15 с: дольше ~5 с движок сам режет на короткие блоки 3–5 с с перехлёстом (хвост 22 кадра + звук) — без «уплывания».\n• Длительность и 🧠 AutoPrompt: подключи выход seconds автопромптера к входу seconds_in — длина промта и ролика будет одинаковой; без автопромптера длина берётся с ползунка здесь.\n• Формат кадра: «как на фото» или готовый — 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 (если формат не совпадает с фото, стартовый кадр обрезается по центру).\n• Режим: ⚡ Быстро 8 шагов / 🔥 Качество 12 шагов.\n• Качество: LoRA прямо в генерации — Realism People ×0.7 + Beauty & Clarity Enhancer ×0.7 (скачиваются сами).\n• 🎬 Motion Fix — убирает размытие и «верёвки» в быстром движении (Temporal Upscaler V2, 2 шага, латентно; веса CC BY-NC 4.0, качаются сами; нужен пакет Minimax-H3-Temporal-Latent-Upscaler).\n• Финал: RelayVSR ×2 (2K, ~30–40 с) или Ланцош/без.\n• В плеере: ⏱ часы прогона, 🌐 RU/EN; кадры идут во время сэмплинга, после блока и в конце — готовый ролик.\n• Латенты блоков — в output/Neron_Cinema/latents, их откроет H3 Latent Player без запуска графа.\n• Всё для работы скачивается само, без токенов.",
    "🎬 Neron H3 Cinema — maximum H3 quality in reasonable time.\n\n• prompt — what happens (any language; English is safer).\n• Length 1–15 s: above ~5 s the engine splits into short 3–5 s blocks with an overlap (22-frame tail + its sound) — no drift.\n• Length & 🧠 AutoPrompt: connect the autoprompter's seconds output to seconds_in — the prompt and the video get the same length; without AutoPrompt the slider here sets the length.\n• Frame aspect: match photo or a preset — 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 (the start frame is center-cropped when it differs).\n• Mode: ⚡ Fast 8 steps / 🔥 Quality 12 steps.\n• Quality: in-generation LoRAs — Realism People ×0.7 + Beauty & Clarity Enhancer ×0.7 (auto-download).\n• 🎬 Motion Fix — removes blur and ghost trails in fast motion (Temporal Upscaler V2, 2 steps, latent-space; weights CC BY-NC 4.0, auto-download; requires the Minimax-H3-Temporal-Latent-Upscaler pack).\n• Final: RelayVSR ×2 (2K, ~30–40 s) or Lanczos/none.\n• Player: ⏱ run clock, 🌐 RU/EN; live frames while sampling, per-block frames and the final clip.\n• Block latents go to output/Neron_Cinema/latents; open them with H3 Latent Player without running the graph.\n• All models download automatically, zero tokens."
  ]), "warn"));
  foot.append(uiButton(["↺ Сброс", "↺ Reset"], () => {
    wset(node, "seconds", 15.0); wset(node, "aspect", specs.aspect?.[0]?.[0]); wset(node, "mode", specs.mode?.[0]?.[0]);
    wset(node, "enhance", specs.enhance?.[0]?.[0]); wset(node, "upscale", specs.upscale?.[0]?.[0]); wset(node, "seed", 1);
    wset(node, "save_latents", true); wset(node, "motion_fix", true); sync();
  }));
  box.append(foot);
  panel.appendChild(box);

  function sync() {
    relabelTree(box);
    ta.placeholder = tr(JSON.parse(ta.dataset.ph));
    if (document.activeElement !== ta) ta.value = String(wget(node, "prompt")?.value ?? "");
    const promLinked = (node.inputs || []).some((i) => i.name === "prompt_in" && i.link != null);
    setPairText(pLab, promLinked
      ? ["✏️ Что происходит в ролике (запасной — в прогоне работает промт из prompt_in)", "✏️ What happens in the video (fallback — the prompt from prompt_in is used in the run)"]
      : ["Что происходит в ролике", "What happens in the video"]);
    pNote.style.display = promLinked ? "" : "none";
    if (promLinked) setPairText(pNote, ["🔗 Активный промт приходит из подключённого входа prompt_in (📝 Neron Prompt ← 🧠 AutoPrompt); этот текст сработает, только если отключить prompt_in.", "🔗 The active prompt comes from the connected prompt_in input (📝 Neron Prompt ← 🧠 AutoPrompt); this text is used only if prompt_in is disconnected."]);
    ta.style.opacity = promLinked ? "0.78" : "1";
    promptWrap.style.display = (isExpert(node) || !promLinked) ? "" : "none";
    secSl.set(Number(wget(node, "seconds")?.value ?? 15));
    secNote.style.display = upstreamSecondsSource(node) ? "" : "none";
    aspectSel.set(wget(node, "aspect")?.value ?? specs.aspect?.[0]?.[0]);
    modeSel.set(wget(node, "mode")?.value);
    enhSel.set(wget(node, "enhance")?.value);
    upSel.set(wget(node, "upscale")?.value);
    if (document.activeElement !== seedInp) seedInp.value = String(wget(node, "seed")?.value ?? 1);
    saveT.set(wget(node, "save_latents")?.value ?? true);
    mfT.set(wget(node, "motion_fix")?.value ?? true);
    const mfOn = !!(wget(node, "motion_fix")?.value ?? true);
    mfNote.style.display = mfOn ? "" : "none";
  }
  sync();
  return { sync, box };
}

function buildSeedControls(node, box) {
  const seedRow = mkEl("div", "cjn-seedrow");
  const lab = setT(mkEl("label"), ["Сид", "Seed"]);
  const inp = mkEl("input"); inp.type = "number"; inp.min = "0"; inp.max = "4294967295"; inp.step = "1";
  inp.onchange = () => { const v = Number(inp.value); if (isFinite(v)) wset(node, "seed", Math.max(0, Math.trunc(v))); };
  const dice = uiButton(["🎲", "🎲"], () => { wset(node, "seed", Math.floor(Math.random() * 0xFFFFFFFF)); sync(); });
  seedRow.append(lab, inp, dice); box.append(seedRow);
  const afterSel = uiSelect(["После запуска", "After run"], ["fixed / фиксированный", "randomize / случайный", "increment / +1"],
    (v) => wset(node, "after_generate", v));
  box.append(afterSel.row);
  function sync() {
    if (document.activeElement !== inp) inp.value = String(wget(node, "seed")?.value ?? 1);
    afterSel.set(wget(node, "after_generate")?.value);
  }
  node.__cjnSeedAfter = () => {
    const v = String(wget(node, "after_generate")?.value || "");
    if (v.startsWith("randomize")) wset(node, "seed", Math.floor(Math.random() * 0xFFFFFFFF));
    else if (v.startsWith("increment")) wset(node, "seed", ((Number(wget(node, "seed")?.value) || 0) + 1) >>> 0);
    sync();
  };
  sync();
  return { sync };
}

function promptIncoming(node) {
  const inp = (node.inputs || []).find((i) => i.name === "text_in");
  if (!inp || inp.link == null) return { linked: false, active: false, off: false, incoming: "" };
  const l = getLinkObj(inp.link);
  const origin = l ? findNode(l.origin_id) : null;
  const off = !!origin && (origin.mode === 2 || origin.mode === 4);
  return { linked: true, active: !off, off, origin, incoming: String(node.__cjnIncoming || "") };
}
function setPairText(el, pair) {
  el.dataset.t = JSON.stringify(pair);
  el.textContent = tr(pair);
}

function buildPromptControls(node, box) {
  // 1) активный промт из подключённого входа text_in (автопромтер / другая нода с текстом)
  const inSec = uiSection(["🔗 АКТИВНЫЙ ПРОМТ — ИЗ ПОДКЛЮЧЁННОГО ВХОДА (text_in)", "🔗 ACTIVE PROMPT — FROM CONNECTED INPUT (text_in)"], "#3f6b8a");
  const inStatus = mkEl("div", "cjn-note"); inStatus.style.cssText = "color:#bcd7ee;font-size:11px;line-height:1.3";
  const inTa = mkEl("textarea", "cjn-ta cjn-inta"); inTa.readOnly = true; inTa.spellcheck = false;
  inTa.style.cssText = "min-height:96px;max-height:190px;font-size:11px;background:#0e1622;color:#dbe9ff;border-color:#3f6185";
  inTa.dataset.ph = JSON.stringify(["Здесь появится готовый промт от 🧠 AutoPrompt после его запуска — именно он уйдёт в движок.", "The finished prompt from 🧠 AutoPrompt will appear here after it runs — this is what goes to the engine."]);
  const inWrap = mkEl("div"); inWrap.style.cssText = "display:flex;flex-direction:column;gap:5px";
  inWrap.append(inSec, inStatus, inTa);
  box.append(inWrap);

  // 2) ручной промт (запасной, если text_in не подключён или источник обойдён)
  const manLab = setT(mkEl("div", "cjn-lab"), ["✏️ Что происходит в ролике — ручной промт", "✏️ What happens in the video — manual prompt"]);
  const manNote = mkEl("div", "cjn-note"); manNote.style.cssText = "color:#c9a66b;font-size:10px;line-height:1.3;display:none";
  const ta = mkEl("textarea", "cjn-ta"); ta.spellcheck = false;
  ta.dataset.ph = JSON.stringify(["Например: девушка в белом платье плавно танцует, улыбается…", "For example: the girl in a white dress dances smoothly, smiles…"]);
  ta.oninput = () => wset(node, "prompt", ta.value);
  box.append(manLab, manNote, ta);
  const note = setT(mkEl("div", "cjn-note"), ["Выход prompt → NeronH3Cinema.prompt_in. Если подключён text_in (🧠 AutoPrompt) — на запуске сработает его текст, а поле ниже останется запасным (для Ctrl+B / без провода).", "Output prompt → NeronH3Cinema.prompt_in. When text_in (🧠 AutoPrompt) is connected, its text is used at run time and the field below stays as the fallback (for Ctrl+B / no wire)."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px"; note.style.lineHeight = "1.3"; box.append(note);

  function sync() {
    const st = promptIncoming(node);
    inWrap.style.display = st.linked ? "" : "none";
    if (st.linked) {
      const src = st.origin ? (st.origin.title || st.origin.type || "") : "";
      const txt = st.incoming;
      inTa.placeholder = tr(JSON.parse(inTa.dataset.ph));
      inTa.value = txt;
      if (st.off) {
        setPairText(inStatus, ["⏸ Источник text_in сейчас обойдён или выключен (Ctrl+B) → движок возьмёт ручной текст из поля ниже.", "⏸ The text_in source is bypassed or muted right now (Ctrl+B) → the engine will use the manual text below."]);
      } else if (txt) {
        const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
        setPairText(inStatus, [`✅ Получен из «${src}»: ${txt.length} симв. · ${words} слов — сейчас в движок идёт ИМЕННО ЭТОТ промт (поле ниже — запасной ручной).`, `✅ Received from “${src}”: ${txt.length} chars · ${words} words — THIS is the prompt sent to the engine now (the field below is the manual fallback).`]);
      } else {
        setPairText(inStatus, [`⏳ Ждёт запуска «${src}»: после его работы здесь появится готовый промт (именно он пойдёт в движок). Пока в поле ниже — запасной ручной текст.`, `⏳ Waiting for “${src}” to run: the finished prompt will appear here (it will be sent to the engine). The manual text below is the fallback for now.`]);
      }
    }
    const useManual = !st.linked || st.off;
    setPairText(manLab, useManual
      ? ["✏️ Что происходит в ролике — ручной промт (активен)", "✏️ What happens in the video — manual prompt (active)"]
      : ["✏️ Ручной промт (запасной — не используется, пока активен text_in)", "✏️ Manual prompt (fallback — not used while text_in is active)"]);
    manNote.style.display = useManual ? "none" : "";
    if (!useManual) setPairText(manNote, ["Сейчас в движок уйдёт промт из блока выше (text_in). Этот текст сработает, если обойти 🧠 AutoPrompt (Ctrl+B) или отключить провод text_in.", "The prompt above (text_in) goes to the engine now. This text is used if 🧠 AutoPrompt is bypassed (Ctrl+B) or the text_in wire is removed."]);
    ta.style.opacity = useManual ? "1" : "0.78";
    ta.placeholder = tr(JSON.parse(ta.dataset.ph));
    if (document.activeElement !== ta) ta.value = String(wget(node, "prompt")?.value ?? "");
  }
  node.__cjnPromptSync = sync;
  // Ctrl+B (bypass) на источнике не шлёт событий — следим за сменой состояния входа/режима источника
  let lastSig = "";
  const tmr = setInterval(() => {
    if (!(app.graph?._nodes || []).includes(node)) { clearInterval(tmr); return; }
    const st = promptIncoming(node);
    const sig = `${st.linked}|${st.off}|${st.incoming.length}`;
    if (sig !== lastSig) { lastSig = sig; try { node.__cjnSimpleSync?.(); } catch (_) {} }
  }, 700);
  const rmNode = node.onRemoved;
  node.onRemoved = function () { clearInterval(tmr); return rmNode?.apply(this, arguments); };
  sync();
  return { sync };
}

function buildLoraControls(node, box, specs) {
  const opts = specs.lora_1?.[0] || ["none"];
  const rows = [];
  const summary = mkEl("div", "cjn-lab cjn-simple-only"); summary.style.cssText = "font-size:12px;line-height:1.35;color:#cfd8e3";
  box.append(summary);
  const exp = expGroup();
  for (let i = 1; i <= 4; i++) {
    const wrap = mkEl("div", "cjn-lora");
    const r1 = mkEl("div", "cjn-row");
    const c = mkEl("input"); c.type = "checkbox"; c.onchange = () => { wset(node, `enabled_${i}`, c.checked); sync(); };
    const lab = setT(mkEl("label"), [`LoRA ${i}`, `LoRA ${i}`]); lab.style.flex = "0 0 auto";
    const s = mkEl("select"); s.style.flex = "1";
    opts.forEach((o) => { const op = setT(mkEl("option"), o === "none" ? ["— выкл —", "— off —"] : o); op.value = o; s.appendChild(op); });
    s.onchange = () => { wset(node, `lora_${i}`, s.value); if (s.value !== "none" && !c.checked) { c.checked = true; wset(node, `enabled_${i}`, true); } sync(); };
    r1.append(c, lab, s);
    const sl = uiSlider(["Сила", "Strength"], 0, 2, 0.05, (v) => { wset(node, `strength_${i}`, v); sync(); });
    wrap.append(r1, sl.row);
    exp.append(wrap);
    rows.push({ c, s, sl, i, wrap });
  }
  const note = setT(mkEl("div", "cjn-note"), ["LoRA из models/loras; выход loras → NeronH3Cinema.loras_in. Ноль или «— выкл —» = не применяется.", "LoRAs from models/loras; output loras → NeronH3Cinema.loras_in. Zero or off = skipped."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px";
  exp.prepend(uiSection(["ЭКСПЕРТ: LORA / EXPERT: LORA"], "#3f3a5c"));
  exp.append(note);
  box.append(exp);
  function sync() {
    const active = [];
    for (const r of rows) {
      r.c.checked = !!wget(node, `enabled_${r.i}`)?.value;
      r.s.value = String(wget(node, `lora_${r.i}`)?.value || "none");
      r.sl.set(Number(wget(node, `strength_${r.i}`)?.value ?? 1));
      const nm = r.s.value, st = Number(wget(node, `strength_${r.i}`)?.value ?? 1);
      if (r.c.checked && nm && nm !== "none" && st > 0) active.push(`${nm.replace(/\.safetensors$/i, "")} ×${st.toFixed(2).replace(/\.?0+$/, "")}`);
    }
    setPairText(summary, active.length
      ? [`LoRA: ${active.join(" · ")}`, `LoRA: ${active.join(" · ")}`]
      : ["LoRA: не выбраны — включить можно в «⚙ Эксперт»", "LoRA: none selected — enable them under “⚙ Expert”"]);
  }
  sync();
  return { sync };
}

function buildUpscaleControls(node, box, specs) {
  box.append(uiSection(["АПСКЕЙЛ / UPSCALE", "АПСКЕЙЛ / UPSCALE"], "#2f5f8a"));
  const sel = uiSelect(["Способ", "Method"], specs.method?.[0], (v) => wset(node, "method", v));
  box.append(sel.row);
  const note = setT(mkEl("div", "cjn-note"), ["🤖 RelayVSR ×2 — 2K нейросетью (родные ноды, ~35–40 с на 15 с). 🔢 Ланцош — цифровой, 2–3 с. Ставится после декода/Clarity.", "🤖 RelayVSR ×2 — neural 2K (~35–40 s per 15 s). 🔢 Lanczos — digital, 2–3 s. Place after decode/Clarity."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px"; box.append(note);
  function sync() { sel.set(wget(node, "method")?.value); }
  sync();
  return { sync };
}

function buildFaceControls(node, box, specs) {
  box.append(uiSection(["ДЕТАЛИЗАЦИЯ ЛИЦ / FACE DETAIL", "ДЕТАЛИЗАЦИЯ ЛИЦ / FACE DETAIL"], "#7a3b6b"));
  const sel = uiSelect(["Модель", "Model"], specs.method?.[0], (v) => wset(node, "method", v));
  box.append(sel.row);
  const noteSimple = setT(mkEl("div", "cjn-note cjn-simple-only"), [
    "Детализация лиц после апскейла; модели качаются сами (SeedVR2, Apache-2.0). Запас кропа и сила вклейки — в «⚙ Эксперт».",
    "Face detail after upscale; models download automatically (SeedVR2, Apache-2.0). Crop margin and blend strength are under “⚙ Expert”."]);
  noteSimple.style.color = "#7f8fa3"; noteSimple.style.fontSize = "10px"; noteSimple.style.lineHeight = "1.3"; box.append(noteSimple);
  const marginSl = uiSlider(["Запас вокруг лица", "Crop margin"], 1.4, 3.2, 0.1, (v) => wset(node, "margin", v));
  const strSl = uiSlider(["Сила вклейки", "Blend strength"], 0, 1, 0.05, (v) => wset(node, "strength", v));
  const note = setT(mkEl("div", "cjn-note"), [
    "Находит лицо (YuNet), вырезает кроп с запасом, восстанавливает SeedVR2 и вклеивает обратно с мягкой маской. Модели Apache-2.0, качаются сами. Ставь после апскейла/Clarity, перед пультом.",
    "Detects the face (YuNet), crops with margin, restores with SeedVR2 and blends back with a soft mask. Models Apache-2.0, auto-download. Place after upscale/Clarity, before the pult."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px"; note.style.lineHeight = "1.3";
  box.append(expGroup(
    uiSection(["ЭКСПЕРТ: КРОП И ВКЛЕЙКА / EXPERT: CROP & BLEND", "ЭКСПЕРТ: КРОП И ВКЛЕЙКА / EXPERT: CROP & BLEND"], "#4f2a47"),
    marginSl.row, strSl.row, note));
  function sync() {
    sel.set(wget(node, "method")?.value);
    marginSl.set(Number(wget(node, "margin")?.value ?? 2.3));
    strSl.set(Number(wget(node, "strength")?.value ?? 0.65));
  }
  sync();
  return { sync };
}

function buildSaveControls(node, box, specs) {
  box.append(uiSection(["СОХРАНЕНИЕ ВИДЕО / VIDEO SAVE", "СОХРАНЕНИЕ ВИДЕО / VIDEO SAVE"], "#8a5a2b"));
  const pRow = mkEl("div", "cjn-row");
  const pLab = setT(mkEl("label"), ["Папка и имя", "Folder & name"]);
  const pInp = mkEl("input", "cjn-fileinput"); pInp.type = "text";
  pInp.onchange = () => wset(node, "filename_prefix", pInp.value.trim() || "Neron_H3_Cinema/Neron_Cinema_Final");
  pRow.append(pLab, pInp); box.append(pRow);
  const codecSel = uiSelect(["Кодек", "Codec"], specs.codec?.[0], (v) => wset(node, "codec", v)); box.append(codecSel.row);
  const qSl = uiSlider(["Качество CRF (меньше = лучше)", "Quality CRF (lower = better)"], 0, 51, 1, (v) => wset(node, "quality", v)); box.append(qSl.row);
  const noteSimple = setT(mkEl("div", "cjn-note cjn-simple-only"), [
    "MP4, звук AAC — разумно по умолчанию. Контейнер, пресет, глубина цвета, звук и fps — в «⚙ Эксперт». Последний кадр берётся из сохранённого файла.",
    "MP4 with AAC audio is the sensible default. Container, preset, bit depth, audio and fps are under “⚙ Expert”. The last frame is decoded from the saved file."]);
  noteSimple.style.color = "#7f8fa3"; noteSimple.style.fontSize = "10px"; noteSimple.style.lineHeight = "1.3"; box.append(noteSimple);
  // превью сохранённого видео (и последний кадр как запасная картинка)
  const prevWrap = mkEl("div", "cjn-saveprev"); prevWrap.style.cssText = "display:none;flex-direction:column;gap:4px";
  const prevVid = mkEl("video"); prevVid.controls = true; prevVid.loop = true; prevVid.muted = true; prevVid.playsInline = true; prevVid.preload = "metadata";
  prevVid.style.cssText = "width:100%;max-height:260px;border-radius:8px;background:#000;display:none";
  const prevImg = mkEl("img"); prevImg.alt = "last frame";
  prevImg.style.cssText = "width:100%;max-height:260px;object-fit:contain;border-radius:8px;background:#0c0f14;display:none";
  prevVid.onloadeddata = () => { prevVid.style.display = "block"; prevImg.style.display = "none"; try { node.__cjnSimpleFit?.(); } catch (_) {} };
  prevVid.onerror = () => { prevVid.style.display = "none"; if (prevImg.getAttribute("src")) prevImg.style.display = "block"; try { node.__cjnSimpleFit?.(); } catch (_) {} };
  prevWrap.append(prevVid, prevImg);
  box.append(prevWrap);
  node.__cjnSavePreview = (out) => {
    try {
      const v = Array.isArray(out?.video) ? out.video[0] : null;
      const lst = Array.isArray(out?.last_frame) ? out.last_frame[0] : null;
      if (!v && !lst) return;
      prevWrap.style.display = "flex";
      if (lst) {
        prevImg.src = `/view?filename=${encodeURIComponent(lst.filename)}&subfolder=${encodeURIComponent(lst.subfolder || "")}&type=${lst.type || "temp"}&t=${Date.now()}`;
        prevImg.style.display = "block";
      }
      if (v) {
        prevVid.style.display = "none";
        prevVid.src = `/view?filename=${encodeURIComponent(v.filename)}&subfolder=${encodeURIComponent(v.subfolder || "")}&type=${v.type || "output"}&t=${Date.now()}`;
        try { prevVid.load(); } catch (_) {}
      }
      try { node.__cjnSimpleFit?.(); } catch (_) {}
    } catch (e) { console.warn("[Neron Video Save preview]", e); }
  };
  const contSel = uiSelect(["Контейнер", "Container"], specs.container?.[0], (v) => wset(node, "container", v));
  const prSel = uiSelect(["Скорость (preset)", "Preset"], specs.preset?.[0], (v) => wset(node, "preset", v));
  const dSel = uiSelect(["Глубина цвета", "Bit depth"], specs.bit_depth?.[0], (v) => wset(node, "bit_depth", v));
  const aSel = uiSelect(["Звук", "Audio"], specs.audio_codec?.[0], (v) => wset(node, "audio_codec", v));
  const abSel = uiSelect(["Битрейт звука, кбит/с", "Audio bitrate, kbps"], specs.audio_bitrate?.[0], (v) => wset(node, "audio_bitrate", v));
  const fpsSl = uiSlider(["Кадров в секунду, fps", "Frames per second, fps"], 1, 120, 1, (v) => wset(node, "fps", v));
  const note = setT(mkEl("div", "cjn-note"), [
    "Последний кадр (last_frame) декодируется из уже сохранённого файла — цвет совпадает с готовым видео. Выходы: last_frame, file_path, frames_count.",
    "The last_frame output is decoded back from the saved file — its color matches the final video. Outputs: last_frame, file_path, frames_count."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px"; note.style.lineHeight = "1.3";
  box.append(expGroup(
    uiSection(["ЭКСПЕРТ: КОНТЕЙНЕР, ЗВУК, FPS / EXPERT: CONTAINER, AUDIO, FPS", "ЭКСПЕРТ: КОНТЕЙНЕР, ЗВУК, FPS / EXPERT: CONTAINER, AUDIO, FPS"], "#5c4022"),
    contSel.row, prSel.row, dSel.row, aSel.row, abSel.row, fpsSl.row, note));
  function sync() {
    if (document.activeElement !== pInp) pInp.value = String(wget(node, "filename_prefix")?.value ?? "");
    contSel.set(wget(node, "container")?.value);
    codecSel.set(wget(node, "codec")?.value);
    qSl.set(Number(wget(node, "quality")?.value ?? 16));
    prSel.set(wget(node, "preset")?.value);
    dSel.set(wget(node, "bit_depth")?.value);
    aSel.set(wget(node, "audio_codec")?.value);
    abSel.set(wget(node, "audio_bitrate")?.value);
    fpsSl.set(Number(wget(node, "fps")?.value ?? 24));
  }
  sync();
  return { sync };
}

function buildAutoPromptControls(node, box, specs) {
  box.append(uiSection(["АВТОПРОМПТЕР / AUTO-PROMPTER (LLM)", "АВТОПРОМПТЕР / AUTO-PROMPTER (LLM)"], "#5b3f8c"));
  const ideaLab = setT(mkEl("div", "cjn-lab"), ["Идея ролика (по-русски или по-английски)", "Video idea (Russian or English)"]);
  const ideaTa = mkEl("textarea", "cjn-ta"); ideaTa.spellcheck = false;
  ideaTa.dataset.ph = JSON.stringify(["Например: девушка в белом платье плавно танцует, улыбается, поворачивается к камере, мягкий студийный свет, спокойный фон…", "For example: the girl in a white dress dances smoothly, smiles and turns to the camera, soft studio light, calm background…"]);
  ideaTa.oninput = () => wset(node, "idea", ideaTa.value);
  box.append(ideaLab, ideaTa);
  const secSl = uiSlider(["Длительность ролика, с", "Video length, s"], 1, 15, 0.5, (v) => { wset(node, "seconds", v); pushSecondsDown(node, v); }); box.append(secSl.row);
  node.__cjnSetSec = (v) => { secSl.set(Number(v)); };
  const secNote = setT(mkEl("div", "cjn-note"), ["🔗 Длительность сама уходит в 🎬 NeronH3Cinema (выход seconds → вход seconds_in) — промт и ролик будут одной длины. Если автопромптер обойти (Ctrl+B), длина берётся с движка.", "🔗 Length is pushed to 🎬 NeronH3Cinema (seconds output → seconds_in input) — prompt and video stay the same length. If AutoPrompt is bypassed (Ctrl+B), the length comes from the engine."]);
  secNote.style.color = "#8fb3d9"; secNote.style.fontSize = "10px"; secNote.style.lineHeight = "1.3"; box.append(secNote);
  const outLab = setT(mkEl("div", "cjn-lab"), ["Готовый промт (последний ответ LLM)", "Generated prompt (last LLM answer)"]);
  const outTa = mkEl("textarea", "cjn-ta cjn-outta"); outTa.readOnly = true; outTa.spellcheck = false;
  outTa.style.minHeight = "64px"; outTa.style.maxHeight = "150px"; outTa.style.fontSize = "10px";
  node.__cjnAutoOut = outTa;
  box.append(outLab, outTa);
  const noteSimple = setT(mkEl("div", "cjn-note cjn-simple-only"), [
    "Идея + фото → готовый промт H3 (6 блоков, чистый системник). Модель и llama-server качаются сами (чистый Qwen3.5-9B, unsloth). Камера, выбор LLM и тонкие настройки — в «⚙ Эксперт». Ctrl+B = ручной промт.",
    "Idea + photo → finished H3 prompt (6 blocks, clean system prompt). Model and llama-server download automatically (clean Qwen3.5-9B, unsloth). Camera, LLM choice and fine settings are under “⚙ Expert”. Ctrl+B = manual prompt."]);
  noteSimple.style.color = "#7f8fa3"; noteSimple.style.fontSize = "10px"; noteSimple.style.lineHeight = "1.3"; box.append(noteSimple);

  // ---- экспертные настройки (скрыты, пока не нажат «⚙ Эксперт»)
  const camMove = uiSelect(["Камера: движение", "Camera: move"], specs.camera_move?.[0], (v) => wset(node, "camera_move", v));
  const camAngle = uiSelect(["Камера: ракурс", "Camera: angle"], specs.camera_angle?.[0], (v) => wset(node, "camera_angle", v));
  const shotSz = uiSelect(["Крупность плана", "Shot size"], specs.shot_size?.[0], (v) => wset(node, "shot_size", v));
  const lensSel = uiSelect(["Объектив", "Lens"], specs.lens?.[0], (v) => wset(node, "lens", v));
  const camSpd = uiSelect(["Камера: скорость", "Camera: speed"], specs.camera_speed?.[0], (v) => wset(node, "camera_speed", v));
  const exRow = mkEl("div", "cjn-row");
  const exLab = setT(mkEl("label"), ["Камера: своё", "Camera: extra"]);
  const exInp = mkEl("input", "cjn-fileinput"); exInp.type = "text";
  exInp.dataset.ph = JSON.stringify(["напр.: медленно облететь по дуге слева", "e.g.: slowly arc around from the left"]);
  exInp.onchange = () => wset(node, "camera_extra", exInp.value.trim());
  exRow.append(exLab, exInp);
  const modelSel = uiSelect(["LLM-модель (GGUF)", "LLM model (GGUF)"], specs.model?.[0], (v) => wset(node, "model", v));
  const mmSel = uiSelect(["Проектор зрения mmproj", "Vision projector mmproj"], specs.mmproj?.[0], (v) => wset(node, "mmproj", v));
  const sysSel = uiSelect(["Системный промт", "System prompt"], specs.system_prompt?.[0], (v) => wset(node, "system_prompt", v));
  const tempSl = uiSlider(["Температура", "Temperature"], 0, 2, 0.05, (v) => wset(node, "temperature", v));
  const unloadTg = uiToggle(["Выгружать LLM после ответа", "Unload LLM after answer"], (v) => wset(node, "unload_after", v));
  const note = setT(mkEl("div", "cjn-note"), [
    "Идея + фото → готовый промт H3 (6 блоков, чистый системник без NSFW). Выходы: prompt → 📝 Neron Prompt.text_in, seconds → 🎬 движок.seconds_in, image — фото насквозь → движок.image. Модель и llama-server качаются сами; в моделях — чистый Qwen3.5-9B (unsloth). Ctrl+B на ноде = ручной промт (фото и длина проходят насквозь).",
    "Idea + photo → finished H3 prompt (6 blocks, clean community system prompt). Outputs: prompt → 📝 Neron Prompt.text_in, seconds → 🎬 engine.seconds_in, image — photo passthrough → engine.image. Model and llama-server download automatically; recommended model is clean Qwen3.5-9B (unsloth). Ctrl+B bypass = manual prompt (photo and length pass through)."]);
  note.style.color = "#7f8fa3"; note.style.fontSize = "10px"; note.style.lineHeight = "1.3";
  box.append(expGroup(
    uiSection(["ЭКСПЕРТ: КАМЕРА И LLM / EXPERT: CAMERA & LLM", "ЭКСПЕРТ: КАМЕРА И LLM / EXPERT: CAMERA & LLM"], "#3f3a5c"),
    camMove.row, camAngle.row, shotSz.row, lensSel.row, camSpd.row, exRow,
    modelSel.row, mmSel.row, sysSel.row, tempSl.row, unloadTg.row, note));
  function sync() {
    if (document.activeElement !== ideaTa) ideaTa.value = String(wget(node, "idea")?.value ?? "");
    ideaTa.placeholder = tr(JSON.parse(ideaTa.dataset.ph));
    exInp.placeholder = tr(JSON.parse(exInp.dataset.ph));
    if (document.activeElement !== exInp) exInp.value = String(wget(node, "camera_extra")?.value ?? "");
    secSl.set(Number(wget(node, "seconds")?.value ?? 15));
    secNote.style.display = (node.outputs?.[1]?.links || []).length ? "" : "none";
    camMove.set(wget(node, "camera_move")?.value);
    camAngle.set(wget(node, "camera_angle")?.value);
    shotSz.set(wget(node, "shot_size")?.value);
    lensSel.set(wget(node, "lens")?.value);
    camSpd.set(wget(node, "camera_speed")?.value);
    modelSel.set(wget(node, "model")?.value);
    mmSel.set(wget(node, "mmproj")?.value);
    sysSel.set(wget(node, "system_prompt")?.value);
    tempSl.set(Number(wget(node, "temperature")?.value ?? 0.7));
    unloadTg.set(wget(node, "unload_after")?.value !== false);
    outTa.value = String(node.__cjnAutoText || "");
  }
  sync();
  return { sync };
}

function mountSimpleNode(node, titlePair, fill, opts = {}) {
  ensureCss();
  for (const w of (node.widgets || [])) hideWidget(w);
  const root = mkEl("div", "cjn-root cjn-simple"); root.style.height = "auto"; root.style.display = "block";
  if (isExpert(node)) root.classList.remove("cjn-simple");
  node.__cjnDomRoot = root;
  const panel = mkEl("div", "cjn-panel"); root.appendChild(panel);
  const head = mkEl("div", "cjn-head");
  const title = setT(mkEl("span"), titlePair);
  title.style.cssText = "white-space:nowrap;overflow:hidden;text-overflow:ellipsis";
  const headR = mkEl("span", "cjn-head-r");
  if (opts.expert) addExpertBtn(node, headR);
  const langBtn = mkEl("button", "cjn-btn cjn-lang"); langBtn.type = "button";
  langBtn.onclick = () => setLang(getLang() === "ru" ? "en" : "ru");
  headR.append(langBtn); head.append(title, headR); panel.appendChild(head);
  const box = mkEl("div", "cjn-ctl"); panel.appendChild(box);
  const f = (fill ? fill(node, box) : {}) || {};
  node.__cjnExpertSync = () => { try { f.sync?.(); } catch (_) {} };
  const statusEl = mkEl("div", "cjn-status"); statusEl.style.display = "none"; panel.appendChild(statusEl);
  let lastStatus = null;
  const setStatus = (raw, cls = "") => {
    lastStatus = { raw, cls };
    statusEl.style.display = ""; statusEl.textContent = trServer(Array.isArray(raw) ? tr(raw) : raw);
    statusEl.className = "cjn-status " + cls; fit();
  };
  node.__cjnSimpleStatusFn = setStatus;
  const height = () => Math.ceil(panel.scrollHeight) + 10;
  const dw = node.addDOMWidget("cjn_ui", "cjn_ui", root, {
    serialize: false, hideOnZoom: false, getMinHeight: height, getHeight: height,
  });
  if (dw) { dw.serialize = false; dw.computeSize = () => [Math.max(node.size?.[0] || 320, 320), height()]; }
  let raf = 0;
  let fittedAttached = false;
  const fit = (force) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      // ComfyUI прячет/отцепляет DOM-виджеты нод вне экрана — у скрытого элемента scrollHeight = 0,
      // поэтому не меряем: иначе нода схлопнется в один заголовок. Догоним размер, когда появится на экране.
      if (!domVisible(root)) { fittedAttached = false; return; }
      fittedAttached = true;
      try {
        const sz = node.computeSize();
        const w = Math.max(node.size?.[0] || 320, 360);
        if (force || Math.abs((node.size?.[1] || 0) - sz[1]) > 1) node.setSize([w, sz[1]]);
      } catch (_) {}
      try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
    });
  };
  const odf = node.onDrawForeground;
  node.onDrawForeground = function () {
    if (!fittedAttached && domVisible(root)) fit(false);
    return odf?.apply(this, arguments);
  };
  const visTmr = setInterval(() => {
    if (!(app.graph?._nodes || []).includes(node)) { clearInterval(visTmr); return; }
    if (!fittedAttached && domVisible(root)) fit(false);
  }, 450);
  function applyLang() {
    root.classList.toggle("cjn-simple", !isExpert(node));
    relabelTree(root);
    (node.__cjnExpertBtns || []).forEach((b) => { b.classList.toggle("on", isExpert(node)); b.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]); });
    langBtn.textContent = getLang() === "en" ? "🌐 EN" : "🌐 RU";
    langBtn.title = tr(["Переключить язык (RU/EN)", "Switch language (RU/EN)"]);
    try { f.sync?.(); } catch (_) {}
    if (lastStatus) setStatus(lastStatus.raw, lastStatus.cls);
    fit();
  }
  window.addEventListener("neron-cinema-lang", applyLang);
  const rm = node.onRemoved; node.onRemoved = function () { clearInterval(visTmr); window.removeEventListener("neron-cinema-lang", applyLang); return rm?.apply(this, arguments); };
  const oc = node.onConfigure; node.onConfigure = function () { oc?.apply(this, arguments); setTimeout(() => { try { f.sync?.(); applyLang(); fit(true); } catch (_) {} }, 50); };
  setTimeout(() => { applyLang(); fit(true); }, 50);
  setTimeout(() => fit(true), 300);
  node.__cjnSimpleSync = () => { try { f.sync?.(); } catch (_) {} };
  node.__cjnSimpleFit = () => fit(true);
}

function buildPlayerControls(node, panel) {
  const box = mkEl("div", "cjn-ctl");
  box.append(uiSection(["ПЛЕЕР ЛАТЕНТОВ / LATENT PLAYER", "ПЛЕЕР ЛАТЕНТОВ / LATENT PLAYER"], "#2f5f8a"));
  const fileRow = mkEl("div", "cjn-row");
  const fileLab = setT(mkEl("label"), ["Файл .h3latent", ".h3latent file"]);
  const fileInp = mkEl("input", "cjn-fileinput"); fileInp.type = "text"; fileInp.placeholder = "cinema_s1_..._b1.h3latent";
  fileInp.onchange = () => wset(node, "latent_file", fileInp.value.trim());
  fileRow.append(fileLab, fileInp); box.append(fileRow);
  const fpsSl = uiSlider(["Частота кадров, fps", "Preview frame rate, fps"], 1, 60, 1, (v) => wset(node, "preview_fps", v)); box.append(fpsSl.row);
  const resSl = uiSlider(["Макс. разрешение, px", "Max resolution, px"], 128, 1344, 16, (v) => wset(node, "max_resolution", v)); box.append(resSl.row);
  const qSl = uiSlider(["Качество JPEG", "JPEG quality"], 40, 95, 1, (v) => wset(node, "jpeg_quality", v)); box.append(qSl.row);
  const foot = mkEl("div", "cjn-btns");
  foot.append(uiButton(["❓ Справка", "❓ Help"], () => showHelpModal(null, [
    "🎞 H3 Latent Player — проигрывает .h3latent (латенты блоков Neron H3 Cinema) через TAEH3 без запуска графа.\n\n• Нажми «📂 Открыть .h3latent» и выбери файл (они лежат в ComfyUI-Shared/output/Neron_Cinema/latents).\n• Или впиши имя файла из папки ComfyUI/input и запусти граф — плеер покажет кадры, а латент уйдёт дальше по цепочке (выход latent).\n• preview_fps / max_resolution / jpeg_quality — только для превью, на сам латент не влияют.\n• TAEH3 — приближённый декодер: композиция и движение видны, цвет/детали — не финальные.\n• В шапке: ⏱ часы и 🌐 RU/EN.",
    "🎞 H3 Latent Player — plays .h3latent (Neron H3 Cinema block latents) through TAEH3 without running the graph.\n\n• Click “📂 Open .h3latent” and choose a file (they live in ComfyUI-Shared/output/Neron_Cinema/latents).\n• Or type a filename from ComfyUI/input and run the graph — the player shows frames and the latent passes downstream.\n• preview_fps / max_resolution / jpeg_quality affect only the preview, not the latent.\n• TAEH3 is an approximate decoder: composition and motion are visible, colour/detail are not final.\n• Header: ⏱ run clock and 🌐 RU/EN."
  ]), "warn"));
  foot.append(uiButton(["↺ Сброс", "↺ Reset"], () => {
    wset(node, "preview_fps", 24); wset(node, "max_resolution", 640); wset(node, "jpeg_quality", 82); sync();
  }));
  box.append(foot);
  panel.appendChild(box);
  function sync() {
    relabelTree(box);
    if (document.activeElement !== fileInp) fileInp.value = String(wget(node, "latent_file")?.value ?? "");
    fpsSl.set(Number(wget(node, "preview_fps")?.value ?? 24));
    resSl.set(Number(wget(node, "max_resolution")?.value ?? 640));
    qSl.set(Number(wget(node, "jpeg_quality")?.value ?? 82));
  }
  sync();
  return { sync, box };
}

function makePlayer(node, opts = {}) {
  ensureCss();
  const root = document.createElement("div");
  root.className = "cjn-root" + (isExpert(node) ? "" : " cjn-simple");
  node.__cjnDomRoot = root;
  const panel = document.createElement("div");
  panel.className = "cjn-panel";
  root.appendChild(panel);

  const head = document.createElement("div");
  head.className = "cjn-head";
  const title = document.createElement("span");
  title.style.whiteSpace = "nowrap"; title.style.overflow = "hidden"; title.style.textOverflow = "ellipsis";
  const headR = document.createElement("span");
  headR.className = "cjn-head-r";
  const badge = document.createElement("span");
  badge.className = "cjn-badge";
  const clockEl = document.createElement("span");
  clockEl.className = "cjn-clock";
  clockEl.textContent = "⏱ 00:00";
  const langBtn = document.createElement("button");
  langBtn.className = "cjn-btn cjn-lang"; langBtn.type = "button";
  langBtn.onclick = () => setLang(getLang() === "ru" ? "en" : "ru");
  if (opts.expert) addExpertBtn(node, headR);
  headR.append(badge, clockEl, langBtn);
  head.append(title, headR);
  panel.appendChild(head);
  let ctlObj = null;
  if (typeof opts.makeControls === "function") {
    try { ctlObj = opts.makeControls(node, panel); } catch (e) { console.warn("[H3 Cinema UI] controls", e); }
  }
  node.__cjnExpertSync = () => { if (ctlObj) { try { ctlObj.sync(); } catch (_) {} } };

  let openRow = null, fileInput = null, fileLabel = null, openBtn = null;
  if (opts.openButton) {
    openRow = document.createElement("div");
    openRow.className = "cjn-openrow";
    openBtn = document.createElement("button");
    openBtn.className = "cjn-btn";
    fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".h3latent,.safetensors,.latent,.pt";
    fileInput.style.display = "none";
    fileLabel = document.createElement("span");
    fileLabel.className = "cjn-file";
    openRow.append(openBtn, fileLabel, fileInput);
    panel.appendChild(openRow);
  }

  const stage = document.createElement("div");
  stage.className = "cjn-stage idle";
  const canvas = document.createElement("canvas");
  canvas.width = 480; canvas.height = 270;
  canvas.style.display = "none";
  const video = document.createElement("video");
  video.controls = true; video.loop = true; video.playsInline = true; video.muted = true;
  const empty = document.createElement("div");
  empty.className = "cjn-empty";
  stage.append(canvas, video, empty);
  panel.appendChild(stage);

  const bar = document.createElement("div");
  bar.className = "cjn-bar";
  const barFill = document.createElement("i");
  bar.appendChild(barFill);
  panel.appendChild(bar);

  const ctrl = document.createElement("div");
  ctrl.className = "cjn-ctrl";
  const playBtn = document.createElement("button");
  playBtn.className = "cjn-btn"; playBtn.textContent = "▶"; playBtn.title = "Пуск / пауза";
  const range = document.createElement("input");
  range.type = "range"; range.className = "cjn-range"; range.min = 0; range.max = 0; range.step = 1; range.value = 0;
  const timeLbl = document.createElement("span");
  timeLbl.className = "cjn-time"; timeLbl.textContent = "0.00 / 0.00 с";
  const loopBtn = document.createElement("button");
  loopBtn.className = "cjn-btn on"; loopBtn.textContent = "🔁"; loopBtn.title = "Повтор";
  ctrl.append(playBtn, range, timeLbl, loopBtn);
  panel.appendChild(ctrl);

  const meta = document.createElement("div");
  meta.className = "cjn-meta";
  const status = document.createElement("div");
  status.className = "cjn-status";
  panel.append(meta, status);

  for (const ev of ["pointerdown", "mousedown", "wheel", "keydown", "contextmenu"]) {
    root.addEventListener(ev, (e) => { if (e.target.closest("input,button,select,textarea,video")) e.stopPropagation(); }, { passive: true });
  }

  let fitRaf = 0;
  const getDw = () => (node.widgets || []).find((w) => w.name === "cjn_player" || w.name === "cjn_player_ui") || null;
  const P = {
    node, root, panel, stage, canvas, video, empty, meta, status, barFill, playBtn, range, timeLbl, loopBtn, clockEl,
    imgs: [], urls: [], fps: 24, idx: 0, playing: false, loop: true, raf: 0, lastT: 0, acc: 0, mode: "none",
    clockStart: 0, clockInt: 0, clockFinal: null, fileName: "", _lastStatus: null, _lastMeta: null,
    setClock(sec) {
      const s = Math.max(0, Math.floor(sec));
      const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
      const p2 = (x) => String(x).padStart(2, "0");
      clockEl.textContent = "⏱ " + (h > 0 ? `${h}:${p2(m)}:${p2(ss)}` : `${p2(m)}:${p2(ss)}`);
    },
    startClock() {
      clearInterval(P.clockInt);
      P.clockStart = performance.now(); P.clockFinal = null;
      clockEl.classList.remove("done", "err"); clockEl.classList.add("run");
      P.setClock(0);
      P.clockInt = setInterval(() => { if (P.clockStart) P.setClock((performance.now() - P.clockStart) / 1000); }, 500);
    },
    stopClock(ok = true) {
      if (!P.clockStart) return;
      const sec = (performance.now() - P.clockStart) / 1000;
      clearInterval(P.clockInt); P.clockInt = 0; P.clockStart = 0; P.clockFinal = sec;
      clockEl.classList.remove("run"); clockEl.classList.add(ok ? "done" : "err");
      P.setClock(sec);
    },
    resetClock() {
      clearInterval(P.clockInt); P.clockInt = 0; P.clockStart = 0; P.clockFinal = null;
      clockEl.classList.remove("run", "done", "err"); P.setClock(0);
    },
    syncUI() {
      if (ctlObj) { relabelTree(ctlObj.box); try { ctlObj.sync(); } catch (e) { console.warn("[H3 Cinema UI] sync", e); } }
      if (P._lastStatus) P.setStatus(P._lastStatus.raw, P._lastStatus.cls);
      P.refit();
    },
    applyLang() {
      root.classList.toggle("cjn-simple", !isExpert(node));
      (node.__cjnExpertBtns || []).forEach((b) => { b.textContent = tr(["⚙ Эксперт", "⚙ Expert"]); b.title = tr(["Показать все настройки (для опытных)", "Show all settings (expert mode)"]); b.classList.toggle("on", isExpert(node)); });
      if (ctlObj) { relabelTree(ctlObj.box); try { ctlObj.sync(); } catch (_) {} }
      title.textContent = tr(opts.title || ["ПЛЕЕР H3 · TAEH3 / H3 PLAYER · TAEH3"]);
      badge.textContent = tr(["латент-превью", "latent preview"]);
      langBtn.textContent = getLang() === "en" ? "🌐 EN" : "🌐 RU";
      langBtn.title = tr(["Переключить язык (RU/EN)", "Switch language (RU/EN)"]);
      if (openBtn) { openBtn.textContent = tr(["📂 Открыть .h3latent", "📂 Open .h3latent"]); openBtn.title = tr(["Загрузить .h3latent и проиграть кадры без запуска графа", "Upload .h3latent and play frames without running the graph"]); }
      if (fileLabel) fileLabel.textContent = P.fileName ? P.fileName : tr(["файл не выбран — плеер работает без запуска графа", "no file selected — the player works without running the graph"]);
      empty.textContent = tr(opts.emptyText || ["Здесь появится превью: живые кадры, кадры блока или готовый ролик.", "Preview appears here: live frames, block frames or the final clip."]);
      playBtn.title = tr(["Пуск / пауза", "Play / pause"]);
      loopBtn.title = tr(["Повтор", "Loop"]);
      if (P._lastStatus) P.setStatus(P._lastStatus.raw, P._lastStatus.cls);
      else P.setStatus(opts.idle || ["Ждёт запуска.", "Waiting for a run."], "");
      if (P._lastMeta) P.updateMeta(P._lastMeta.m, P._lastMeta.o);
      if (P.mode === "frames") P.draw();
      P.refit();
    },
    stageNaturalH: 84, userHeight: null, fillH: null, topPad: null, _fitting: false, _born: performance.now(),
    naturalHeight() {
      const cs = getComputedStyle(panel);
      const gap = parseFloat(cs.rowGap) || 6;
      let h = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      let n = 0;
      for (const c of panel.children) {
        if (c.style.display === "none") continue;
        h += Math.max(0, c === stage ? P.stageNaturalH : c.offsetHeight);
        n++;
      }
      if (n > 1) h += gap * (n - 1);
      return Math.ceil(h) + 10;
    },
    height() { return P.naturalHeight(); },
    updateStageNatural() {
      const w = Math.max(220, (node.size?.[0] || 520) - 28);
      if (P.mode === "frames" && P.imgs.length && P.imgs[0].naturalWidth) {
        const im = P.imgs[0];
        P.stageNaturalH = Math.max(96, Math.min(300, Math.round(w * im.naturalHeight / im.naturalWidth)));
      } else if (P.mode === "video" && video.videoWidth) {
        P.stageNaturalH = Math.max(96, Math.min(300, Math.round(w * video.videoHeight / video.videoWidth)));
      } else {
        P.stageNaturalH = 84;
      }
    },
    targetHeight() { return P.naturalHeight(); },
    applyWidgetSize() {
      const dw = getDw();
      if (dw) dw.computeSize = () => [Math.max(node.size?.[0] || 520, 480), P.naturalHeight()];
    },
    applyDomFill() {
      if (P.fillH != null) {
        const px = Math.round(P.fillH) + "px";
        root.style.height = px;
        panel.style.height = px;
      } else {
        root.style.height = "";
        panel.style.height = "";
      }
    },
    _attachedFit: false,
    refit(force) {
      cancelAnimationFrame(fitRaf);
      fitRaf = requestAnimationFrame(() => {
        if (!domVisible(root)) { P._attachedFit = false; return; }
        P._attachedFit = true;
        P.updateStageNatural();
        const nat = P.naturalHeight();
        if (P.fillH != null && P.fillH <= nat + 2) P.fillH = null;
        P.applyWidgetSize();
        P.applyDomFill();
        if (!P._fitting) {
          P._fitting = true;
          try {
            if (P.fillH == null) {
              const sz = node.computeSize();
              const wantH = sz[1];
              if (force || Math.abs((node.size?.[1] || 0) - wantH) > 1) {
                node.setSize([Math.max(node.size?.[0] || 520, 520), wantH]);
              }
              const d = getDw();
              if (d && d.computedHeight && node.size?.[1]) {
                const tp = Math.round(node.size[1] - d.computedHeight);
                if (tp > 20) P.topPad = tp;
              }
            } else {
              // пользователь растянул ноду — панель тянется до самого низа
              const top = P.topPad != null ? P.topPad : ((getDw()?.y) || 0);
              const wantH = top + P.fillH + 8;
              if ((node.size?.[1] || 0) < wantH - 1) node.setSize([Math.max(node.size?.[0] || 520, 520), wantH]);
            }
          } catch (_) {} finally { setTimeout(() => { P._fitting = false; }, 100); }
        }
        try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
      });
    },
    onUserResize() {
      if (P._fitting) return;
      if (P._born && (performance.now() - P._born) < 1200) return;  // загрузка/первичная раскладка — не «ручной» ресайз
      requestAnimationFrame(() => {
        if (P._fitting) return;
        const dw = getDw();
        const top = P.topPad != null ? P.topPad : (dw?.y || 0);
        const avail = (node.size?.[1] || 0) - top - 8;
        const nat = P.naturalHeight();
        if (avail <= nat + 2) {
          P.fillH = null; P.userHeight = null;
          P.applyDomFill(); P.refit(true);
        } else {
          P.fillH = avail; P.userHeight = avail;
          P.applyDomFill();
          setTimeout(() => { try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {} }, 30);
        }
      });
    },
    setStatus(raw, cls = "") {
      P._lastStatus = { raw, cls };
      status.textContent = trServer(Array.isArray(raw) ? tr(raw) : raw);
      status.className = "cjn-status " + cls;
      P.refit();
    },
    setProgress(p) { if (p == null) return; barFill.style.width = Math.max(0, Math.min(1, Number(p))) * 100 + "%"; },
    showEmpty(show, text) { empty.style.display = show ? "flex" : "none"; if (text) empty.textContent = text; },
    setFrames(urls, fps, metaObj, opts2 = {}) {
      P.mode = "frames";
      video.style.display = "none"; try { video.pause(); } catch (_) {}
      P.urls = Array.isArray(urls) ? urls : [];
      P.fps = Math.max(0.1, Number(fps) || 24);
      P.idx = 0;
      P.imgs = [];
      P.showEmpty(P.urls.length === 0, P.urls.length ? "" : "Нет кадров для превью.");
      if (P.urls.length === 0) {
        canvas.style.display = "none"; stage.classList.add("idle"); P.stageNaturalH = 84; P.refit(true);
      } else {
        canvas.style.display = "block"; stage.classList.remove("idle");
      }
      P.range.max = Math.max(0, P.urls.length - 1);
      P.range.value = 0;
      P.imgs = P.urls.map((u) => {
        const im = new Image();
        im.onload = () => { if (P.idx === P.imgs.indexOf(im)) P.draw(); };
        im.src = u;
        return im;
      });
      if (P.imgs.length) {
        const setSize = () => {
          const im = P.imgs[0];
          if (im.naturalWidth) {
            canvas.width = im.naturalWidth; canvas.height = im.naturalHeight;
            P.updateStageNatural(); P.draw(); P.refit(true);
          }
        };
        if (P.imgs[0].complete && P.imgs[0].naturalWidth) setSize(); else P.imgs[0].addEventListener("load", setSize, { once: true });
      }
      if (opts2.autoPlay !== false && P.imgs.length > 1) P.play(); else { P.playing = false; P.playBtn.textContent = "▶"; P.draw(); }
      P.updateMeta(metaObj, opts2);
      P.refit(true);
    },
    setVideo(url, metaObj, opts2 = {}) {
      P.mode = "video";
      P.playing = false; P.playBtn.textContent = "▶";
      cancelAnimationFrame(P.raf);
      canvas.style.display = "none";
      P.showEmpty(false);
      stage.classList.remove("idle");
      video.style.display = "block";
      video.src = url;
      try { video.load(); } catch (_) {}
      const fin = () => { P.updateStageNatural(); P.refit(true); };
      video.onloadedmetadata = fin; video.onresize = fin;
      setTimeout(fin, 300);
      P.updateMeta(metaObj, opts2);
      P.range.disabled = true; P.range.max = 0;
      P.refit(true);
    },
    updateMeta(m, o = {}) {
      m = m || {};
      P._lastMeta = { m, o };
      const en = getLang() === "en";
      const parts = [];
      if (m.width && m.height) parts.push(`${m.width}×${m.height}`);
      if (m.frames_preview && m.frames_source) parts.push(en ? `${m.frames_preview} / ${m.frames_source} preview frames` : `${m.frames_preview} / ${m.frames_source} кадров превью`);
      if (m.seconds != null) parts.push(`${Number(m.seconds).toFixed(2)} ${en ? "s" : "с"}`);
      if (m.fps) parts.push(`${Math.round(m.fps * 10) / 10} fps`);
      if (o.block && o.blocks) parts.push(en ? `block ${o.block}/${o.blocks}` : `блок ${o.block}/${o.blocks}`);
      if (o.step != null && o.total) parts.push(en ? `step ${o.step}/${o.total}` : `шаг ${o.step}/${o.total}`);
      if (m.blocks) parts.push(en ? `${m.blocks} bl. × ${m.block_frames} frames` : `${m.blocks} бл. × ${m.block_frames} кадров`);
      if (m.steps) parts.push(en ? `${m.steps} steps` : `${m.steps} шагов`);
      if (m.elapsed) parts.push(en ? `total ${m.elapsed} s` : `всего ${m.elapsed} с`);
      meta.textContent = parts.join(" · ");
      meta.style.display = parts.length ? "" : "none";
      const f = Number(P.fps) || 24;
      P.dur = P.mode === "frames" ? P.imgs.length / f : (m.seconds || 0);
      P.refit();
    },
    draw() {
      if (!canvas.width) return;
      const ctx = canvas.getContext("2d");
      const im = P.imgs[P.idx];
      if (im && im.complete && im.naturalWidth) {
        ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(im, 0, 0, canvas.width, canvas.height);
      }
      const f = P.fps || 24;
      const t = P.imgs.length ? P.idx / f : 0; const dur = P.imgs.length ? P.imgs.length / f : 0;
      range.value = P.idx;
      timeLbl.textContent = `${t.toFixed(2)} / ${dur.toFixed(2)} ${tr(["с", "s"])}`;
    },
    tick(ts) {
      if (!P.playing || P.mode !== "frames") return;
      if (!P.lastT) P.lastT = ts;
      const dt = Math.min(0.25, (ts - P.lastT) / 1000);
      P.lastT = ts;
      P.acc += dt * P.fps;
      if (P.acc >= 1) {
        const step = Math.floor(P.acc); P.acc -= step;
        let ni = P.idx + step;
        if (ni >= P.imgs.length) {
          if (P.loop) ni = ni % P.imgs.length;
          else { ni = P.imgs.length - 1; P.playing = false; P.playBtn.textContent = "▶"; }
        }
        P.idx = ni;
        P.draw();
      }
      if (P.playing) P.raf = requestAnimationFrame(P.tick);
    },
    play() {
      if (P.mode !== "frames" || !P.imgs.length) return;
      if (P.idx >= P.imgs.length - 1) P.idx = 0;
      P.playing = true; P.playBtn.textContent = "⏸"; P.lastT = 0; P.acc = 0;
      cancelAnimationFrame(P.raf);
      P.raf = requestAnimationFrame(P.tick);
    },
    pause() { P.playing = false; P.playBtn.textContent = "▶"; cancelAnimationFrame(P.raf); },
  };

  playBtn.onclick = () => { if (P.playing) P.pause(); else P.play(); };
  loopBtn.onclick = () => { P.loop = !P.loop; loopBtn.classList.toggle("on", P.loop); };
  const odfP = node.onDrawForeground;
  node.onDrawForeground = function () {
    if (!P._attachedFit && domVisible(root)) P.refit(false);
    return odfP?.apply(this, arguments);
  };
  P._visTmr = setInterval(() => {
    if (!(app.graph?._nodes || []).includes(node)) { clearInterval(P._visTmr); return; }
    if (!P._attachedFit && domVisible(root)) P.refit(false);
  }, 450);
  const onGlobalLang = () => { try { P.applyLang(); } catch (e) { console.warn("[H3 Cinema UI] lang", e); } };
  window.addEventListener("neron-cinema-lang", onGlobalLang);
  { const rm = node.onRemoved; node.onRemoved = function () { clearInterval(P._visTmr); window.removeEventListener("neron-cinema-lang", onGlobalLang); return rm?.apply(this, arguments); }; }
  try { P.applyLang(); } catch (e) { console.warn("[H3 Cinema UI] init lang", e); }
  range.oninput = () => { P.idx = Number(range.value) || 0; P.draw(); };
  video.addEventListener("play", () => { P.playBtn.textContent = "⏸"; });
  video.addEventListener("pause", () => { P.playBtn.textContent = "▶"; });

  if (opts.openButton) {
    openBtn.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      P.setStatus("Загружаю " + f.name + "…", "busy");
      try {
        const up = await fetch(`/neron_cinema/upload_latent?name=${encodeURIComponent(f.name)}`, { method: "POST", body: await f.arrayBuffer() });
        const j = await up.json();
        if (!up.ok || j.error) throw new Error(j.error || ("HTTP " + up.status));
        P.fileName = j.file;
        fileLabel.textContent = j.file;
        wset(node, "latent_file", j.file);
        const fps = Number(wget(node, "preview_fps")?.value ?? 24);
        const mr = Number(wget(node, "max_resolution")?.value ?? 640);
        const q = Number(wget(node, "jpeg_quality")?.value ?? 82);
        P.setStatus("Декодирую TAEH3…", "busy");
        const r = await fetch(`/neron_cinema/latent_preview?file=${encodeURIComponent(j.file)}&fps=${fps}&max_res=${mr}&quality=${q}`);
        const d = await r.json();
        if (!r.ok || d.error) throw new Error(d.error || ("HTTP " + r.status));
        P.setFrames(d.frames, d.fps, d.meta, {});
        P.setStatus(`Готово: ${d.file} — ${(d.meta?.seconds || 0).toFixed(2)} с`, "ok");
      } catch (e) {
        console.error("[H3 Latent Player]", e);
        P.setStatus("Ошибка: " + (e.message || e), "err");
      }
    };
  }

  const applyPreview = (d) => {
    if (!d) return;
    if (d.video_url) {
      P.setVideo(d.video_url, d.meta, {});
      P.setProgress(1);
      if (d.kind === "pult") P.setStatus("Кадры с входа пульта (видео-превью)", "ok");
      return;
    }
    if (d.kind === "step") {
      // лёгкий тик счётчика шага без кадров: мета (блок + шаг X/Y) и прогресс-бар двигаются каждый шаг
      P.updateMeta(d.meta, { block: d.block, blocks: d.blocks, step: d.step, total: d.total });
      if (d.progress != null) P.setProgress(d.progress);
      if (Number(d.step) > 0) P.setStatus(`Живое превью: шаг ${d.step}/${d.total} — сцена складывается…`, "busy");
    } else if (d.kind === "live") {
      P.setFrames(d.frames, d.fps, d.meta, { step: d.step, total: d.total, block: d.block, blocks: d.blocks, autoPlay: true });
      if (d.progress != null) P.setProgress(d.progress);
      P.setStatus(`Живое превью: шаг ${d.step}/${d.total} — сцена складывается…`, "busy");
    } else if (d.kind === "block") {
      P.setFrames(d.frames, d.fps, d.meta, { block: d.block, blocks: d.blocks, autoPlay: true });
      P.setStatus(`Блок ${d.block}/${d.blocks} готов (превью TAEH3, приближённое)`, "busy");
    } else if (d.kind === "player") {
      P.setFrames(d.frames, d.fps, d.meta, { autoPlay: true });
      P.setStatus("Латент проигран через TAEH3" + (d.file ? `: ${d.file}` : ""), "ok");
    } else if (d.kind === "pult") {
      P.setFrames(d.frames, d.fps, d.meta, { autoPlay: true });
      P.setStatus("Кадры с входа пульта (TAEH3-превью)", "ok");
    }
  };

  let lastH = 0;
  node.__cjnPlayer = P;
  node.__cjnApply = applyPreview;
  return P;
}

function addPlayerWidget(node, player) {
  const h = () => player.targetHeight();
  const dw = node.addDOMWidget("cjn_player", "cjn_player", player.root, {
    serialize: false, hideOnZoom: false,
    getMinHeight: h, getHeight: h, selectOnDraw: false,
  });
  if (dw) {
    dw.serialize = false;
    dw.computeSize = () => [Math.max(node.size?.[0] || 480, 480), player.targetHeight()];
  }
  player.applyWidgetSize();
  const prevResize = node.onResize;
  node.onResize = function () {
    const r = prevResize?.apply(this, arguments);
    try { player.onUserResize(); } catch (e) { console.warn("[H3 Cinema UI] resize", e); }
    return r;
  };
  setTimeout(() => player.refit(true), 40);
  setTimeout(() => player.refit(true), 260);
  try { app.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}

function findNode(id) {
  if (id == null) return null;
  try {
    const n = app.graph?.getNodeById?.(Number(id));
    if (n) return n;
  } catch (_) {}
  try {
    return (app.graph?._nodes || []).find((n) => String(n.id) === String(id)) || null;
  } catch (_) { return null; }
}

function originNodeId(linkId) {
  if (linkId == null) return null;
  const g = app.graph; if (!g || !g.links) return null;
  let l = null;
  try { l = typeof g.links.get === "function" ? g.links.get(linkId) : g.links[linkId]; } catch (_) {}
  if (!l) return null;
  if (Array.isArray(l)) return l[1];
  return l.origin_id ?? l.originId ?? null;
}

function getLinkObj(linkId) {
  if (linkId == null) return null;
  const g = app.graph; if (!g || !g.links) return null;
  let l = null;
  try { l = typeof g.links.get === "function" ? g.links.get(linkId) : g.links[linkId]; } catch (_) {}
  if (!l) return null;
  if (Array.isArray(l)) return { origin_id: l[1], origin_slot: l[2], target_id: l[3], target_slot: l[4], type: l[5] };
  return l;
}
function linkedSecondsTargets(node) {
  const out = [];
  const o = node?.outputs?.[1];
  for (const lid of (o?.links || [])) {
    const l = getLinkObj(lid); if (!l) continue;
    const t = findNode(l.target_id); if (!t) continue;
    const inp = t.inputs?.[l.target_slot];
    if (inp && inp.name === "seconds_in") out.push(t);
  }
  return out;
}
function upstreamSecondsSource(node) {
  const inp = (node?.inputs || []).find((i) => i.name === "seconds_in");
  if (!inp || inp.link == null) return null;
  const l = getLinkObj(inp.link); if (!l) return null;
  return findNode(l.origin_id);
}
function pushSecondsDown(node, v) {
  const val = Math.max(1, Math.min(15, Number(v) || 15));
  for (const t of linkedSecondsTargets(node)) {
    wset(t, "seconds", val);
    try { t.__cjnSetSec?.(val); } catch (_) {}
  }
}
function pushSecondsUp(node, v) {
  const src = upstreamSecondsSource(node);
  if (!src) return;
  wset(src, "seconds", v);
  try { src.__cjnSetSec?.(v); } catch (_) {}
}

function nodeWatches(srcNode, targetId) {
  const seen = new Set(); const stack = [srcNode]; let steps = 0;
  while (stack.length && steps < 64) {
    const cur = stack.pop(); steps++;
    for (const inp of (cur.inputs || [])) {
      if (inp.link == null) continue;
      const oid = originNodeId(inp.link);
      if (oid == null) continue;
      if (String(oid) === String(targetId)) return true;
      const on = findNode(oid);
      if (on && !seen.has(on)) { seen.add(on); stack.push(on); }
    }
  }
  return false;
}

app.registerExtension({
  name: "Neron.H3.Cinema.UI",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name === "NeronH3Cinema") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try {
          for (const w of (this.widgets || [])) hideWidget(w);
          const specs = nodeData.input?.required || {};
          const p = makePlayer(this, {
            title: ["🎬 H3 CINEMA · TAEH3-ПРЕВЬЮ", "🎬 H3 CINEMA · TAEH3 PREVIEW"],
            idle: ["Ждёт запуска. Превью появится прямо здесь.", "Waiting for a run. The preview will appear right here."],
            emptyText: ["Здесь появится превью: живые кадры, кадры блока или готовый ролик.", "Preview appears here: live frames, block frames or the final clip."],
            expert: true,
            makeControls: (n, panel) => buildCinemaControls(n, panel, specs),
          });
          addPlayerWidget(this, p);
          const oc = this.onConfigure;
          this.onConfigure = function () { oc?.apply(this, arguments); setTimeout(() => { try { this.__cjnPlayer?.applyLang?.(); } catch (_) {} }, 40); };
          const occ = this.onConnectionsChange;
          this.onConnectionsChange = function () { occ?.apply(this, arguments); setTimeout(() => { try { this.__cjnPlayer?.syncUI(); } catch (_) {} }, 20); };
        } catch (e) { console.error("[Neron H3 Cinema UI]", e); }
      };
    } else if (nodeData.name === "NeronH3LatentPlayer") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try {
          for (const w of (this.widgets || [])) hideWidget(w);
          const p = makePlayer(this, {
            title: ["🎞 H3 LATENT PLAYER · TAEH3", "🎞 H3 LATENT PLAYER · TAEH3"],
            idle: ["Открой .h3latent — покажу без запуска графа.", "Open a .h3latent — I will show it without running the graph."],
            openButton: true,
            emptyText: ["Кадры появятся здесь. Плеер работает без запуска графа.", "Frames will appear here. The player works without running the graph."],
            makeControls: (n, panel) => buildPlayerControls(n, panel),
          });
          addPlayerWidget(this, p);
          const oc = this.onConfigure;
          this.onConfigure = function () { oc?.apply(this, arguments); setTimeout(() => { try { this.__cjnPlayer?.syncUI(); } catch (_) {} }, 40); };
        } catch (e) { console.error("[H3 Latent Player UI]", e); }
      };
    } else if (nodeData.name === "NeronH3Pult") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try {
          for (const w of (this.widgets || [])) hideWidget(w);
          const p = makePlayer(this, {
            title: ["🎛 NERON H3 PULT · TAEH3", "🎛 NERON H3 PULT · TAEH3"],
            idle: ["Ждёт запуска. Подключи латент или кадры — покажу здесь.", "Waiting for a run. Connect a latent or frames — I'll show them here."],
            openButton: true,
            emptyText: ["Здесь появится превью: кадры с входа пульта или .h3latent.", "Preview appears here: pult input frames or .h3latent."],
          });
          addPlayerWidget(this, p);
        } catch (e) { console.error("[Neron H3 Pult UI]", e); }
      };
    } else if (nodeData.name === "NeronSeed") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try { mountSimpleNode(this, ["🎲 Neron Seed — сид / seed", "🎲 Neron Seed — seed"], (n, box) => buildSeedControls(n, box)); }
        catch (e) { console.error("[Neron Seed UI]", e); }
      };
    } else if (nodeData.name === "NeronPrompt") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try {
          mountSimpleNode(this, ["📝 Neron Prompt — промт / prompt", "📝 Neron Prompt — prompt"], (n, box) => buildPromptControls(n, box));
          const occ = this.onConnectionsChange;
          this.onConnectionsChange = function () { occ?.apply(this, arguments); setTimeout(() => { try { this.__cjnSimpleSync?.(); } catch (_) {} }, 20); };
        } catch (e) { console.error("[Neron Prompt UI]", e); }
      };
    } else if (nodeData.name === "NeronLoraStack") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try { mountSimpleNode(this, ["🎨 Neron LoRA Stack", "🎨 Neron LoRA Stack"], (n, box) => buildLoraControls(n, box, nodeData.input?.required || {}), { expert: true }); }
        catch (e) { console.error("[Neron LoRA Stack UI]", e); }
      };
    } else if (nodeData.name === "NeronCinemaUpscale") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try { mountSimpleNode(this, ["🔼 Апскейл / Upscale (ступенька)", "🔼 Upscale step"], (n, box) => buildUpscaleControls(n, box, nodeData.input?.required || {})); }
        catch (e) { console.error("[Neron Upscale UI]", e); }
      };
    } else if (nodeData.name === "NeronFaceDetail") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try { mountSimpleNode(this, ["🙂 Neron Face Detail — лица / faces", "🙂 Neron Face Detail — faces"], (n, box) => buildFaceControls(n, box, nodeData.input?.required || {}), { expert: true }); }
        catch (e) { console.error("[Neron Face Detail UI]", e); }
      };
    } else if (nodeData.name === "NeronVideoSave") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try { mountSimpleNode(this, ["💾 Neron Video Save — сохранение / save", "💾 Neron Video Save — save"], (n, box) => buildSaveControls(n, box, nodeData.input?.required || {}), { expert: true }); }
        catch (e) { console.error("[Neron Video Save UI]", e); }
      };
    } else if (nodeData.name === "NeronAutoPrompt") {
      const orig = nodeType.prototype.onNodeCreated;
      nodeType.prototype.onNodeCreated = function () {
        orig?.apply(this, arguments);
        try {
          mountSimpleNode(this, ["🧠 Neron AutoPrompt — автопромптер / auto-prompt", "🧠 Neron AutoPrompt — auto-prompt"], (n, box) => buildAutoPromptControls(n, box, nodeData.input?.required || {}), { expert: true });
          const occ = this.onConnectionsChange;
          this.onConnectionsChange = function () { occ?.apply(this, arguments); setTimeout(() => { try { this.__cjnSimpleSync?.(); } catch (_) {} }, 20); };
        } catch (e) { console.error("[Neron AutoPrompt UI]", e); }
      };
    }
  },
  setup() {
    const pultsWatching = (srcId) => {
      const out = [];
      if (srcId == null) return out;
      for (const n of (app.graph?._nodes || [])) {
        if (n.type === "NeronH3Pult" && n.__cjnApply && String(n.id) !== String(srcId) && nodeWatches(n, srcId)) out.push(n);
      }
      return out;
    };
    api.addEventListener("neron_h3cinema.preview", (ev) => {
      const d = ev?.detail || {};
      const n = findNode(d.node);
      if (n && n.__cjnApply) n.__cjnApply(d);
      for (const pn of pultsWatching(d.node)) { try { pn.__cjnApply(d); } catch (_) {} }
    });
    api.addEventListener("neron_h3cinema.status", (ev) => {
      const d = ev?.detail || {};
      const n = findNode(d.node);
      const txt = String(d.text || "");
      const cls = txt.startsWith("✅") ? "ok" : (txt.startsWith("❌") ? "err" : "busy");
      const raw = (d.label && !txt.startsWith(d.label) && !txt.startsWith("✅") && !txt.startsWith("❌") && !txt.startsWith("Блок") ? d.label + ": " : "") + txt;
      const targets = [];
      if (n && n.__cjnPlayer) targets.push(n.__cjnPlayer);
      for (const pn of pultsWatching(d.node)) { if (pn.__cjnPlayer) targets.push(pn.__cjnPlayer); }
      for (const P of targets) {
        if (!P.clockStart && P.clockFinal == null && d.progress != null && Number(d.progress) < 1) P.startClock();
        if (d.progress != null && Number(d.progress) >= 1) P.stopClock(true);
        else if (txt.startsWith("✅")) P.stopClock(true);
        else if (txt.startsWith("❌")) P.stopClock(false);
        P.setStatus(raw, cls);
        P.setProgress(d.progress);
      }
      if (n && n.__cjnSimpleStatusFn) { try { n.__cjnSimpleStatusFn(raw, cls); } catch (_) {} }
    });
    api.addEventListener("executing", (e) => {
      const nid = e?.detail?.node ?? e?.detail;
      if (nid == null) return;
      const n = findNode(nid);
      const list = [];
      if (n && n.__cjnPlayer) list.push(n.__cjnPlayer);
      if (n) for (const pn of pultsWatching(nid)) { if (pn.__cjnPlayer) list.push(pn.__cjnPlayer); }
      for (const P of list) {
        P.resetClock(); P.startClock();
        P.setStatus("⏳ Идёт генерация…", "busy");
      }
    });
    api.addEventListener("executed", (e) => {
      const n = findNode(e?.detail?.node);
      if (n && n.__cjnPlayer) { n.__cjnPlayer.stopClock(true); try { n.__cjnPlayer.syncUI(); } catch (_) {} }
      for (const pn of pultsWatching(e?.detail?.node)) { if (pn.__cjnPlayer) pn.__cjnPlayer.stopClock(true); }
      for (const sn of (app.graph?._nodes || [])) {
        if (sn.type === "NeronSeed" && sn.__cjnSeedAfter) { try { sn.__cjnSeedAfter(); } catch (_) {} }
        if (sn.type === "NeronLoraStack" && sn.__cjnSimpleSync) { try { sn.__cjnSimpleSync(); } catch (_) {} }
        if (sn.type === "NeronAutoPrompt" && sn.__cjnAutoOut && String(sn.id) === String(e?.detail?.node)) {
          try {
            const out = e?.detail?.output;
            const txt = Array.isArray(out?.text) ? String(out.text[0] || "") : "";
            if (txt) { sn.__cjnAutoText = txt; sn.__cjnSimpleSync?.(); }
            if (Array.isArray(out?.seconds) && out.seconds.length) {
              const sv = Number(out.seconds[0]);
              if (isFinite(sv)) { wset(sn, "seconds", sv); sn.__cjnSetSec?.(sv); pushSecondsDown(sn, sv); }
            }
          } catch (_) {}
        }
        if (sn.type === "NeronVideoSave" && sn.__cjnSavePreview && String(sn.id) === String(e?.detail?.node)) {
          try { const out = e?.detail?.output; if (out) sn.__cjnSavePreview(out); } catch (_) {}
        }
        if (sn.type === "NeronPrompt" && sn.__cjnPromptSync) {
          try {
            const inp = (sn.inputs || []).find((i) => i.name === "text_in");
            if (inp && inp.link != null) {
              const l = getLinkObj(inp.link);
              if (l && String(l.origin_id) === String(e?.detail?.node)) {
                const out = e?.detail?.output;
                const txt = Array.isArray(out?.text) ? String(out.text[0] || "") : "";
                if (txt) { sn.__cjnIncoming = txt; sn.__cjnPromptSync(); }
              }
            }
          } catch (_) {}
        }
      }
    });
    api.addEventListener("execution_error", () => {
      for (const n of (app.graph?._nodes || [])) {
        if (n.__cjnPlayer) { n.__cjnPlayer.stopClock(false); n.__cjnPlayer.setStatus("❌ Ошибка — подробности в логе/консоли", "err"); }
        if ((n.type === "NeronCinemaUpscale" || n.type === "NeronAutoPrompt") && n.__cjnSimpleStatusFn) { try { n.__cjnSimpleStatusFn("❌ Ошибка — подробности в логе/консоли", "err"); } catch (_) {} }
      }
    });
    api.addEventListener("execution_interrupted", () => {
      for (const n of (app.graph?._nodes || [])) {
        if (n.__cjnPlayer) { n.__cjnPlayer.stopClock(false); n.__cjnPlayer.setStatus("Остановлено", "err"); }
      }
    });
  },
});
