# 🖼 Neron Image — text to image and photo editing (Krea 2 + Flux Fill)

Russian version: [README.md](README.md).

## Install — three steps

1. Put the `ComfyUI-NeronImage` folder into `ComfyUI/custom_nodes/` (Comfy Desktop has its own custom_nodes folder; open it from the app menu).
2. Restart Comfy Desktop.
3. Open `workflows/Neron_Image_Krea2.json`, press «📥 Models» on the node — it downloads what is missing and puts it in the right folders. Then write what to draw and press Run.

Even easier once the pack shows up in Manager: find **Neron Image — Krea 2** and press Install — updates arrive on their own, no folder swapping.

If Manager says «'neron-image' is not a CNR node», its list is one step behind right after publication. Close and reopen Comfy Desktop once: the list refreshes and Install works. If the `ComfyUI-NeronImage` folder is already in `custom_nodes`, remove it before installing from Manager so you don't get two copies.

The **RU / EN** buttons in the top row of the node switch the whole process: labels, help, model window and the ready workflow.

**The theme is already on.** The process brings its own look and switches it on by itself; you do not need to install a separate theme node. Pick another look with **«🎨 Change look»** in the ⚙ expert section. The small collapsed **«🎨 Theme»** node on the left only keeps the choice — you do not need to touch it. The look follows the language and belongs only to this workflow: open another one and ComfyUI returns to its normal look.

## How to use

One node: write what to draw (in any language) and get a picture up to 2K with **Krea 2 Turbo**. The models are official, from Comfy-Org.

Connect a photo to the `image` input (Load Image) and the node becomes an editor: **image → image editing** and an optional **📐 fit to size** via Flux Fill (see below).

**Always visible:** what to draw · prompter · aspect · quality (1K / 1.5K / **2K**) · sharpness · seed.
**Behind ⚙ expert:** image count, steps, CFG, sampler, prompter settings, style LoRA, keep models loaded, model files.

### Prompter
- **🎨 every detail** (default) — your words stay as written and come first. Everything you did not specify is filled with concrete details: clothing and fabrics, materials, mechanism parts, setting, light, lens, style.
- **✨ expand** — the official Krea instruction: restrained, no invented details.
- **🌐 polish** — translation and light polishing only.
- **✍ as is** — your text goes to the model unchanged.

It is the same Qwen3-VL 4B that encodes text for Krea, so there is nothing extra to download. In «expand» the instruction is the official one (Comfy-Org / Krea) with two changes:
- text in the picture follows the Krea authors' rule: only words in quotes;
- input in any language becomes an English prompt.

The final prompt sits in the collapsed **«Final prompt ▸»** row at the bottom of the node (click the row to expand it). If the text and mode have not changed, the prompter does not run again. In the expanded block **✏ Edit final prompt** puts the prompt into the text field so you can edit it by hand. Long prompts are easiest in the **📝 Big prompt editor**: it opens from the small **📝 editor** button in the prompt heading (and by itself when you pick «✍ as is»). A prompt can also come by wire into the `prompt_text` input.

> ⚠ **Where the prompter falls short** (tested live). It is small (4B) and great for light scenes: one or two characters, a landscape, an object, a machine. A busy scene with many characters, each described separately, is beyond it: the people come out alike, and no instruction tweak fixes that. For such scenes write the prompt yourself (in English) or ask a big AI (Gemini, ChatGPT, Claude…) to describe *every character separately and differently*, then paste its answer with **✍ as is**.

### Image editing (image → image, Krea 2 Edit)

Connect a source photo to the `image` input. The panel switches to «WHAT TO CHANGE» — describe the change (Russian is fine): «change the dress to black», «make this photo black and white», «place her in a modern living room». Everything you did not ask to change (face, pose, background, light) stays.

- **Size** follows the source photo (same proportions, up to ~2 MP depending on quality).
- **Prompter** in edit mode turns your request into a short English edit instruction («what to change and what to keep»). Krea Edit expects English — the prompter handles that.
- **Edit LoRA** row in the main panel («auto» picks Identity for «the same person» tasks, otherwise General). Fine settings live in **⚙ expert** → «IMAGE EDITING (FINE)»: **Reference boost (ref_boost)** (default 4.0 — higher keeps the source more strictly), **Vision grounding (px)** (default 768 — resolution at which Qwen3-VL looks at the picture), **Edit LoRA strength** (default 1.0).
- **Edit LoRAs** (872 MB each, into `models/loras`): `krea2_general_edit_v2_r128.safetensors` (general edits) and `krea2_identity_edit_v2_r128.safetensors` (same person in a new scene/outfit) from <https://huggingface.co/conradlocke/krea2-identity-edit> (full versions and `_r64` also work). V2 license: free for personal / non-commercial use, commercial by agreement with the author.
- A style LoRA is ignored in edit mode (the edit LoRA is used instead).

### Fit to size (optional, Flux Fill)

For «photo of any size → any format» (e.g. a portrait → 16:9) and/or «fit, then edit». With a photo connected, the node shows the **FIT TO SIZE (FLUX FILL)** section:

- **📐 Fit to size** checkbox (off by default; when off, Flux Fill is never loaded).
- **Target size**: 1:1 (1024×1024), 16:9 (1344×768), 9:16 (768×1344), 4:5 (1024×1280), 3:4 (960×1280), 4:3 (1280×960), 3:2 (1344×896), 2:3 (896×1344), or custom (width/height, multiples of 16, up to ~2.1 MP).
- **What to paint at the edges** (`fit_prompt`): default is an **empty background with no people** (`empty studio background, soft draped fabric backdrop continuing seamlessly to the edges, plain background, no people, no figures, soft lighting`). Do not describe people there — Flux would paint extra figures on the edges.
- **Empty «What to change»** → fit only: Flux Fill outpainting the edges (20 steps), the original is composited back untouched.
- **Non-empty «What to change»** → fit first (Flux Fill), then Krea Edit on the fitted picture; Flux models are unloaded before Krea loads.
- Same format already → plain resize, Flux is not run.
- **Flux Fill models** (the «Flux Fill» pack in «📥 Models», ~17.4 GB, downloaded only when needed): `flux1-fill-dev-fp8.safetensors` (11.9 GB, `diffusion_models`; alternative `flux1-fill-dev.safetensors` from Comfy-Org/Flux-1-Dev), `t5xxl_fp8_e4m3fn.safetensors` (4.9 GB) + `clip_l.safetensors` (246 MB) (`text_encoders`, `comfyanonymous/flux_text_encoders`), `ae.safetensors` (335 MB, `vae`, `Comfy-Org/Lumina_Image_2.0_Repackaged/split_files/vae/ae.safetensors` — the Flux VAE).
- FLUX.1 Fill [dev] is under Black Forest Labs' non-commercial license; T5/CLIP keep their own licenses.

### Example in the ready workflow
`workflows/Neron_Image_Krea2.json` has a green **«📝 Example big prompt»** node. It is **not connected on purpose**: it is a sample of a detailed prompt for a complex scene. To draw it:
1. Connect its `STRING` output to `prompt_text`.
2. Set the prompter to «✍ as is».
3. Use aspect 16:9, quality 2K, sharpness 0.6–0.8.

### Sharpness
After drawing, a gentle unsharp mask makes the edges crisper without adding new detail. The default is **1.0**, tested at 2K. Tune it to the picture:
- close-up portraits — 0.5–0.8, so the skin does not look grainy;
- landscapes, fabric, machines — 1.0–1.3;
- 0 — exactly as the model drew it.

### Models — the «📥 Models» button (Comfy-Org/Krea-2)
- `krea2_turbo_bf16` — 26.3 GB, goes to `models/diffusion_models`;
- `qwen3vl_4b_fp8_scaled` — 4.9 GB, goes to `models/text_encoders`;
- `qwen_image_vae` — 242 MB, goes to `models/vae`.

If bf16 is missing, the node uses a compressed Turbo (fp8 / int8 / nvfp4) when one is present and says so.

The «📥 Models» window also shows the **Flux Fill pack** for the «📐 Fit to size» option (downloaded only by its own button, only if you need it). The **edit LoRAs** are not in that window — put them into `models/loras` manually once (see «Image editing»).

**Why Turbo, not RAW.** The Krea authors' advice: «train on RAW, run on Turbo». Turbo is tuned for looks and draws up to 2K in 8 steps. RAW is a base model for training LoRAs: up to 1K, 52 steps, CFG 3.5.

**Recipe** (Krea 2 Turbo authors): 8 steps, CFG 1, euler / simple, shift 1.15. ComfyUI sets the shift itself.

**Krea 2 license:** the authors' community license. Personal use is allowed; commercial use needs a separate license from Krea.

---

## Лицензия и атрибуция / License & Attribution

Код пакета распространяется по лицензии **Neron ComfyUI Nodes — Non-Commercial License** (полный текст — в файле [LICENSE](LICENSE)):

- **Только личное некоммерческое использование.** Коммерческое использование, платные продукты и сборки, платные курсы и подписки, платные облачные GPU-сервисы и боты, монетизированные платформы — только по отдельной коммерческой лицензии автора.
- **Обязательная атрибуция.** В любых копиях, форках и сборках должны сохраняться уведомление об авторских правах, имя автора **neron43** и ссылка на оригинальный репозиторий: https://github.com/neron5480-cell/neron43 (этот пакет: https://github.com/neron5480-cell/neron43/tree/main/ComfyUI-NeronImage).
- **Запрет ребрендинга и перелицензирования.** Нельзя убирать или заменять бренд «Neron», переименовывать пакет/ноды под другой бренд, перелицензировать код (в т.ч. под MIT, Apache-2.0, GPL) или выдавать его за свою работу без письменного разрешения автора.

The package code is licensed under the **Neron ComfyUI Nodes — Non-Commercial License** (full text: [LICENSE](LICENSE)):

- **Personal, non-commercial use only.** Commercial use, paid products and bundles, paid courses and subscriptions, paid cloud GPU services and bots, monetized platforms require a separate commercial license from the author.
- **Mandatory attribution.** All copies, forks and bundles must keep the copyright notice, the author name **neron43** and a working link to the original repository: https://github.com/neron5480-cell/neron43 (this package: https://github.com/neron5480-cell/neron43/tree/main/ComfyUI-NeronImage).
- **No rebranding, no relicensing.** You may not remove or replace the “Neron” branding, rename the package/nodes to another brand, relicense the code (including under MIT, Apache-2.0 or GPL), or present it as your own work without written permission from the author.

Author: **Roman (neron43)** · GitHub: https://github.com/neron5480-cell · Civitai: https://civitai.com/user/neron43

Model weights, ComfyUI and third-party libraries are **not** part of the package code and remain under their own licenses.
