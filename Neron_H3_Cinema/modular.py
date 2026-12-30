# -*- coding: utf-8 -*-
"""🎛 Neron H3 Cinema — модульные ступеньки: пульт-плеер, сид, промт, набор LoRA, апскейл.

Идея: генератор (NeronH3Cinema) остаётся вычислительным ядром, а вокруг него — сменные
«ступеньки», которые подключаются проводами по желанию:
  • NeronSeed      → INT  → NeronH3Cinema.seed_in
  • NeronPrompt    → STRING → NeronH3Cinema.prompt_in
  • NeronLoraStack → NERON_LORAS → NeronH3Cinema.loras_in
  • NeronCinemaUpscale (IMAGE → IMAGE) — RelayVSR ×2 / Ланцош
  • NeronH3Pult    — главный экран: TAEH3-плеер, часы, статус; принимает LATENT / IMAGE / AUDIO
                     (passthrough), показывает кадры и зеркалит живое превью upstream-ноды.
"""

import logging
import os
import time

from . import installer
from .cinema_engine import (
    _node, _send, _status, _find, _has_node, _status as _st, _decode_latent_preview, _frames_to_jpegs,
    _write_preview_mp4, _relay_upscale, free_memory, FPS, EVENT_PREVIEW, EVENT_STATUS,
)

log = logging.getLogger("Neron.H3.Cinema.Modular")
TAG = "[H3 Cinema]"

UP_RELAY = "🤖 RelayVSR ×2 — 2K / upscale"
UP_LANCZOS2 = "🔢 Ланцош ×2 / lanczos 2x"
UP_LANCZOS15 = "🔢 Ланцош ×1.5 / lanczos 1.5x"
UPSCALES = [UP_RELAY, UP_LANCZOS2, UP_LANCZOS15]


# ---------------- Cиид ----------------

class NeronSeed:
    CATEGORY = "Neron/H3"
    FUNCTION = "make"
    RETURN_TYPES = ("INT",)
    RETURN_NAMES = ("seed",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "seed": ("INT", {"default": 1, "min": 0, "max": 0xFFFFFFFFFFFFFFFF,
                                 "tooltip": "Число-сид генерации."}),
                "after_generate": (["fixed / фиксированный", "randomize / случайный", "increment / +1"],
                                   {"default": "fixed / фиксированный",
                                    "tooltip": "Что делать с сидом после прогона."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def make(self, seed, after_generate="fixed / фиксированный", unique_id=None):
        return (int(seed),)


# ---------------- Промт ----------------

class NeronPrompt:
    CATEGORY = "Neron/H3"
    FUNCTION = "make"
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("prompt",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "prompt": ("STRING", {"default": "", "multiline": True,
                                      "tooltip": "Текст промта. Можно по-русски, английский надёжнее."}),
            },
            "optional": {
                "text_in": ("STRING", {"forceInput": True,
                                       "tooltip": "Сюда можно подключить автопромтер (STRING) — он заменит текст."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def make(self, prompt="", text_in=None, unique_id=None):
        p = str(prompt or "").strip()
        if text_in is not None and str(text_in).strip():
            p = str(text_in)
        return (p,)


# ---------------- Набор LoRA ----------------

def _lora_names():
    try:
        import folder_paths
        names = [str(f).replace("\\", "/") for f in folder_paths.get_filename_list("loras") if f]
    except Exception:
        names = []
    return ["none"] + names


class NeronLoraStack:
    CATEGORY = "Neron/H3"
    FUNCTION = "make"
    RETURN_TYPES = ("NERON_LORAS",)
    RETURN_NAMES = ("loras",)

    @classmethod
    def INPUT_TYPES(cls):
        names = _lora_names()
        d = {}
        for i in range(1, 5):
            d[f"lora_{i}"] = (names, {"default": "none", "tooltip": f"LoRA #{i} из models/loras (none — выключено)."})
            d[f"strength_{i}"] = ("FLOAT", {"default": 1.0, "min": 0.0, "max": 2.0, "step": 0.05,
                                            "tooltip": f"Сила LoRA #{i}."})
        d["enabled_1"] = ("BOOLEAN", {"default": False})
        d["enabled_2"] = ("BOOLEAN", {"default": False})
        d["enabled_3"] = ("BOOLEAN", {"default": False})
        d["enabled_4"] = ("BOOLEAN", {"default": False})
        return {"required": d, "hidden": {"unique_id": "UNIQUE_ID"}}

    def make(self, lora_1="none", strength_1=1.0, lora_2="none", strength_2=1.0,
             lora_3="none", strength_3=1.0, lora_4="none", strength_4=1.0,
             enabled_1=False, enabled_2=False, enabled_3=False, enabled_4=False, unique_id=None):
        out = []
        for i, (name, st, en) in enumerate([(lora_1, strength_1, enabled_1), (lora_2, strength_2, enabled_2),
                                            (lora_3, strength_3, enabled_3), (lora_4, strength_4, enabled_4)], 1):
            nm = str(name or "none").replace("\\", "/")
            if nm and nm != "none" and float(st) > 0 and bool(en):
                out.append((nm, float(st)))
        return (out,)


# ---------------- Апскейл (отдельная ступенька) ----------------

class NeronCinemaUpscale:
    CATEGORY = "Neron/H3"
    FUNCTION = "upscale"
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Кадры видео (IMAGE) для увеличения."}),
                "method": (UPSCALES, {"default": UP_RELAY,
                                      "tooltip": "🤖 RelayVSR ×2 — нейросеть 2K (родные ноды ComfyUI, ~5 ГБ, "
                                                 "качается сама, ~35–40 с на 15 с). 🔢 Ланцош — быстро, цифровой."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def upscale(self, image, method=UP_RELAY, unique_id=None):
        t0 = time.time()
        node_id = "" if unique_id is None else str(unique_id)
        report = []
        if str(method).startswith("🤖"):
            _status(node_id, "Проверяю модели RelayVSR…", 0.05, "Апскейл")
            installer.ensure([installer.RELAY_UNET, installer.RELAY_VAE])
            _status(node_id, "Апскейл 2K: RelayVSR ×2…", 0.15, "Апскейл")
            try:
                out = _relay_upscale(image, report)
            except Exception as e:
                log.warning("%s RelayVSR не сработал (%s) — откат на Ланцош", TAG, e)
                free_memory("после ошибки RelayVSR")
                out = _node("ImageScaleBy", image=image, upscale_method="lanczos", scale_by=2.0)[0]
        elif str(method).startswith("🔢"):
            k = 1.5 if "1.5" in str(method) else 2.0
            _status(node_id, f"Апскейл: Ланцош ×{k:g}…", 0.2, "Апскейл")
            out = _node("ImageScaleBy", image=image, upscale_method="lanczos", scale_by=k)[0]
        else:
            out = image
        dt = time.time() - t0
        msg = f"✅ Готово за {dt:.1f} с · {int(out.shape[2])}×{int(out.shape[1])}"
        _status(node_id, msg, 1.0, "Апскейл")
        log.info("%s Upscale (%s): %s×%s → %s×%s за %.1f с", TAG, method, int(image.shape[2]),
                 int(image.shape[1]), int(out.shape[2]), int(out.shape[1]), dt)
        return (out,)


# ---------------- Пульт-плеер ----------------

class NeronH3Pult:
    """Главный экран: TAEH3-плеер, часы, статус. Пропускает входы сквозь себя (latent, image, audio)."""
    CATEGORY = "Neron/H3"
    FUNCTION = "show"
    RETURN_TYPES = ("LATENT", "IMAGE", "AUDIO")
    RETURN_NAMES = ("latent", "image", "audio")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "preview_fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 60.0, "step": 1.0}),
                "max_resolution": ("INT", {"default": 720, "min": 128, "max": 1344, "step": 16}),
                "jpeg_quality": ("INT", {"default": 82, "min": 40, "max": 95, "step": 1}),
            },
            "optional": {
                "latent": ("LATENT", {"tooltip": "Латент (например, из NeronH3Cinema / сэмплера) — плеер покажет его через TAEH3."}),
                "image": ("IMAGE", {"tooltip": "Кадры видео (IMAGE) — плеер покажет их (превью) и пропустит дальше."}),
                "audio": ("AUDIO", {"tooltip": "Звук — просто пропускается дальше."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def show(self, preview_fps=24.0, max_resolution=720, jpeg_quality=82, latent=None, image=None, audio=None,
             unique_id=None):
        node_id = "" if unique_id is None else str(unique_id)
        if latent is not None:
            try:
                urls, eff_fps, meta = _decode_latent_preview(latent, fps=float(preview_fps),
                                                             max_res=int(max_resolution), quality=int(jpeg_quality))
                _send(EVENT_PREVIEW, {"node": node_id, "kind": "player", "frames": urls, "fps": eff_fps,
                                      "meta": meta, "file": "латент"})
            except Exception as e:
                log.warning("%s Pult latent preview: %s", TAG, e)
        if image is not None:
            try:
                import torch
                n = int(image.shape[0])
                meta = {"width": int(image.shape[2]), "height": int(image.shape[1]),
                        "seconds": n / float(FPS), "fps": float(FPS)}
                # Сначала пробуем маленький mp4-ролик: 24 JPEG-кадра на 15-секундном видео раньше
                # проигрывались за 1 секунду вместо 15 (fps считался от числа сэмплов, а не от длины).
                video_url = None
                if n > 1:
                    try:
                        import folder_paths
                        prev_dir = os.path.join(folder_paths.get_output_directory(), "Neron_Cinema", "previews")
                        os.makedirs(prev_dir, exist_ok=True)
                        fn = f"pult_{node_id or 'node'}_{int(time.time())}.mp4"
                        _write_preview_mp4(image, FPS, os.path.join(prev_dir, fn), out_w=int(max_resolution))
                        video_url = (f"/view?filename={fn}&subfolder=Neron_Cinema/previews"
                                     f"&type=output&t={int(time.time())}")
                    except Exception as e:
                        log.warning("%s Pult mp4 preview: %s", TAG, e)
                if video_url:
                    _send(EVENT_PREVIEW, {"node": node_id, "kind": "pult", "frames": [], "fps": float(FPS),
                                          "meta": meta, "video_url": video_url})
                else:
                    maxf = 24
                    if n > maxf:
                        idx = [int(round(i * (n - 1) / float(maxf - 1))) for i in range(maxf)]
                    else:
                        idx = list(range(n))
                    fr = image[idx]
                    urls, used, _total = _frames_to_jpegs(fr, max_res=int(max_resolution), quality=int(jpeg_quality),
                                                          max_frames=24)
                    fps_eff = float(preview_fps) * used / max(1, n)
                    meta.update({"frames_source": n, "frames_preview": used})
                    _send(EVENT_PREVIEW, {"node": node_id, "kind": "pult", "frames": urls, "fps": fps_eff, "meta": meta})
            except Exception as e:
                log.warning("%s Pult image preview: %s", TAG, e)
        return (latent, image, audio)


# ---------------- Face Detail (SeedVR2 + YuNet, IMAGE → IMAGE) ----------------

FD_FAST = "🙂 SeedVR2 3B — быстро / fast"
FD_MAX = "💎 SeedVR2 7B Sharp — максимум / max"
FD_METHODS = [FD_MAX, FD_FAST]


def _models_root():
    try:
        import folder_paths
        paths = folder_paths.get_folder_paths("vae") or []
        if paths:
            return os.path.dirname(paths[0])
        return folder_paths.models_dir
    except Exception:
        return os.path.join(os.path.expanduser("~"), "models")


def _ensure_yunet():
    import urllib.request
    d = os.path.join(_models_root(), "neron_face")
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, "yunet.onnx")
    if not os.path.exists(p) or os.path.getsize(p) < 50000:
        log.info("%s качаю YuNet (детектор лиц)…", TAG)
        tmp = p + ".part"
        with urllib.request.urlopen(urllib.request.Request(installer.YUNET_URL, headers={"User-Agent": "neron-h3-cinema"}), timeout=60) as r:
            with open(tmp, "wb") as f:
                f.write(r.read())
        os.replace(tmp, p)
    return p


def _detect_face_boxes(frames_u8, yunet_path):
    """frames_u8: [T,H,W,3] uint8 RGB → список (cx, cy, size, score) или None на кадр."""
    import cv2
    import numpy as np
    T, H, W = frames_u8.shape[:3]
    sc = 1.0
    max_side = 1024
    if max(H, W) > max_side:
        sc = max_side / float(max(H, W))
    det = cv2.FaceDetectorYN.create(yunet_path, "", (int(W * sc), int(H * sc)), 0.6, 0.3, 5000)
    out = []
    for i in range(T):
        img = frames_u8[i]
        if sc < 1.0:
            img = cv2.resize(img, (int(W * sc), int(H * sc)), interpolation=cv2.INTER_AREA)
        ih, iw = img.shape[:2]
        det.setInputSize((iw, ih))
        ok, faces = det.detect(cv2.cvtColor(img, cv2.COLOR_RGB2BGR))
        if faces is None or len(faces) == 0:
            out.append(None)
            continue
        best = None
        for f in faces:
            x, y, w, h = [float(v) for v in f[:4]]
            score = float(f[-1])
            if w < 2 or h < 2:
                continue
            if best is None or w * h > best[2] * best[3]:
                best = (x / sc, y / sc, w / sc, h / sc, score)
        out.append(best)
    return out


def _smooth_face_tracks(boxes):
    """Центр — по детекту каждого кадра + лёгкое 3-точечное сглаживание [0.25, 0.5, 0.25] (на равномерном
    движении не запаздывает, в отличие от окна из 5 кадров), пропуски — линейная интерполяция.
    → list (cx, cy, size, ok), число найденных кадров."""
    import numpy as np
    T = len(boxes)
    idx = [i for i, b in enumerate(boxes) if b]
    if not idx:
        return None, 0
    cx = np.zeros(T); cy = np.zeros(T); sz = np.zeros(T); ok = np.zeros(T)
    for i in idx:
        b = boxes[i]
        cx[i] = b[0] + b[2] / 2.0
        cy[i] = b[1] + b[3] / 2.0
        sz[i] = max(b[2], b[3])
        ok[i] = 1.0
    if T > 1:
        all_i = np.arange(T)
        cx = np.interp(all_i, idx, cx[idx])
        cy = np.interp(all_i, idx, cy[idx])
        sz = np.interp(all_i, idx, sz[idx])
        def g3(a):
            if len(a) < 3:
                return a
            ap = np.pad(a, (1, 1), mode="edge")
            return 0.25 * ap[:-2] + 0.5 * ap[1:-1] + 0.25 * ap[2:]
        cx, cy, sz = g3(cx), g3(cy), g3(sz)
    return list(zip(cx.tolist(), cy.tolist(), sz.tolist(), ok.tolist())), int(ok.sum())


def _seedvr_chunk(frames, k, side, model, vae, tag=""):
    """Один временной чанк кропов [n,side,side,3] → восстановленные [n,side,side,3] (side×side)."""
    import torch
    import torch.nn.functional as F
    resized = _node("ImageScaleBy", image=frames, upscale_method="lanczos", scale_by=float(k))[0]
    pre = _node("SeedVR2Preprocess", resized_images=resized)[0]
    latent = _node("VAEEncode", pixels=pre, vae=vae)[0]
    cond = _node("SeedVR2Conditioning", model=model, vae_conditioning=latent)
    pos, neg = cond[0], cond[1]
    out_lat = _node("KSampler", model=model, positive=pos, negative=neg, latent_image=latent, seed=0, steps=1,
                    cfg=1.0, sampler_name="euler", scheduler="simple", denoise=1.0)[0]
    dec = _node("VAEDecode", samples=out_lat, vae=vae)[0]
    post = _node("SeedVR2PostProcessing", images=dec, original_resized_images=resized,
                 color_correction_method="none")[0]
    del resized, pre, latent, cond, pos, neg, out_lat, dec
    if post.dim() == 5:
        post = post.reshape(-1, *post.shape[-3:])
    post = post.float()
    if int(post.shape[1]) != side or int(post.shape[2]) != side:
        x = post.permute(0, 3, 1, 2)
        down = int(post.shape[1]) > side
        x = F.interpolate(x, size=(side, side), mode="area" if down else "bilinear",
                          align_corners=None if down else False)
        post = x.permute(0, 2, 3, 1)
    return post.clamp(0.0, 1.0).cpu()


class NeronFaceDetail:
    """🙂 Face Detail: находит лицо (YuNet), вырезает кроп, восстанавливает/детализирует SeedVR2 и вклеивает обратно.
    IMAGE → IMAGE; ставится после апскейла/Clarity, перед пультом или Create Video."""
    CATEGORY = "Neron/H3"
    FUNCTION = "process"
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Кадры видео (IMAGE); лицо ищется детектором и обрабатывается кропом."}),
                "method": (FD_METHODS, {"default": FD_MAX,
                                        "tooltip": "💎 SeedVR2 7B Sharp — максимум деталей (медленнее). 🙂 SeedVR2 3B — быстрее. "
                                                   "Модели Apache-2.0 (Comfy-Org/SeedVR2), качаются сами."}),
                "margin": ("FLOAT", {"default": 2.3, "min": 1.4, "max": 3.2, "step": 0.1,
                                     "tooltip": "Размер кропа вокруг лица: 2.3 = сторона кропа в 2.3 раза больше лица (с запасом на волосы/шею)."}),
                "strength": ("FLOAT", {"default": 0.65, "min": 0.0, "max": 1.0, "step": 0.05,
                                       "tooltip": "Насколько сильно вклеивать восстановленное лицо (1.0 = полностью; 0.65 = мягче — меньше «рябит» и меньше эффекта чужого/AI-лица; 0.5 = микс с оригиналом)."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def process(self, image, method=FD_MAX, margin=2.3, strength=0.65, unique_id=None):
        import time as _t
        import numpy as np
        import torch
        import torch.nn.functional as F
        t0 = _t.time()
        node_id = "" if unique_id is None else str(unique_id)
        if strength <= 0:
            return (image,)
        T, H, W = int(image.shape[0]), int(image.shape[1]), int(image.shape[2])
        side = 0
        _status(node_id, "Face Detail: ищу лицо (YuNet)…", 0.02, "Лицо")
        try:
            yunet = _ensure_yunet()
        except Exception as e:
            log.warning("%s YuNet недоступен: %s", TAG, e)
            raise RuntimeError(f"Не удалось получить детектор лиц YuNet: {e}")
        # кадры в uint8 RGB для детектора
        frames_u8 = (image[..., :3].detach().cpu().numpy() * 255.0).clip(0, 255).astype(np.uint8)
        boxes = _detect_face_boxes(frames_u8, yunet)
        tracks, n_ok = _smooth_face_tracks(boxes)
        if tracks is None or n_ok == 0:
            msg = "✅ Готово: лицо не найдено — кадры без изменений"
            _status(node_id, msg, 1.0, "Лицо")
            log.info("%s Face Detail: лицо не найдено (%d кадров)", TAG, T)
            return (image,)
        max_fs = max(t[2] for t in tracks)
        side = int(np.ceil(max_fs * float(margin) / 16.0) * 16)
        side = max(128, min(side, min(H, W) // 16 * 16))
        log.info("%s Face Detail: лицо найдено в %d/%d кадрах, кроп %d×%d, метод %s", TAG, n_ok, T, side, side, method)
        _status(node_id, f"Face Detail: лицо в {n_ok}/{T} кадрах, кроп {side}×{side} — готовлю SeedVR2…", 0.06, "Лицо")

        # кропы
        crops = torch.zeros((T, side, side, 3), dtype=torch.float32)
        pos_info = []
        for i, (cx, cy, fs, ok) in enumerate(tracks):
            x0 = int(round(cx - side / 2.0)); y0 = int(round(cy - side / 2.0))
            x0 = max(0, min(W - side, x0)); y0 = max(0, min(H - side, y0))
            pos_info.append((x0, y0, ok))
            crops[i] = image[i, y0:y0 + side, x0:x0 + side, :3].detach().cpu().float()

        # модели
        max_q = str(method).startswith("💎")
        model_file = installer.SEEDVR_7B if max_q else installer.SEEDVR_3B
        _status(node_id, "Face Detail: проверяю модели SeedVR2…", 0.08, "Лицо")
        installer.ensure([model_file, installer.SEEDVR_VAE])
        unet_name = _find("diffusion_models", model_file)
        vae_name = _find("vae", installer.SEEDVR_VAE)
        try:
            from .cinema_engine import free_memory as _free
            _free("перед Face Detail")
        except Exception:
            pass
        unet = _node("UNETLoader", unet_name=unet_name, weight_dtype="default")[0]
        model = unet
        vae = _node("VAELoader", vae_name=vae_name)[0]

        # коэффициент увеличения кропа для SeedVR2 (макс. сторона ~1024)
        k = 2.0 if side * 2 <= 1024 else max(1.0, 1024.0 / float(side))
        CH, OV = 21, 5
        chunks = []
        if T <= CH:
            plan = [(0, T)]
        else:
            plan = []
            s = 0
            while s < T:
                e = min(T, s + CH)
                plan.append((s, e))
                if e >= T:
                    break
                s = e - OV
        restored_parts = []
        prev_end = 0
        for ci, (s, e) in enumerate(plan):
            n = e - s
            prog = 0.12 + 0.8 * (ci / float(max(1, len(plan))))
            _status(node_id, f"Face Detail: SeedVR2 {ci + 1}/{len(plan)} ({n} кадров)…", prog, "Лицо")
            try:
                part = _seedvr_chunk(crops[s:e], k, side, model, vae, TAG)
            except Exception as ex:
                log.warning("%s SeedVR2 чанк %d/%d не сработал: %s: %s", TAG, ci + 1, len(plan), type(ex).__name__, ex)
                _status(node_id, f"❌ SeedVR2: {type(ex).__name__}: {ex}", 1.0, "Лицо")
                raise
            if ci == 0:
                cur = part
            else:
                ov = max(0, min(OV, prev_end - s, int(cur.shape[0]), int(part.shape[0])))
                if ov > 0:
                    ramp = torch.linspace(0.0, 1.0, ov).view(ov, 1, 1, 1)
                    cur[-ov:] = cur[-ov:] * (1.0 - ramp) + part[:ov] * ramp
                    cur = torch.cat([cur, part[ov:]], 0)
                else:
                    cur = torch.cat([cur, part], 0)
            prev_end = e
        restored = cur
        if int(restored.shape[0]) != T:
            log.warning("%s Face Detail: длина восстановленных кропов %d != %d — обрезаю/дополняю", TAG, int(restored.shape[0]), T)
            restored = restored[:T]
        del crops, plan

        # маска с мягким пером
        f = max(6, int(side * 0.09))
        yy = torch.ones(side); xx = torch.ones(side)
        ramp = torch.linspace(0.0, 1.0, f)
        yy[:f] = ramp; yy[-f:] = ramp.flip(0)
        xx[:f] = ramp; xx[-f:] = ramp.flip(0)
        mask2d = torch.outer(yy, xx).clamp(0, 1)

        out = image  # правим на месте, чтобы не копировать гигабайты 2K-кадров
        st = float(strength)
        for i in range(T):
            x0, y0, ok = pos_info[i]
            if not ok:
                continue
            m = (mask2d * st).to(dtype=image.dtype).unsqueeze(-1)
            orig = image[i, y0:y0 + side, x0:x0 + side, :3]
            rec = restored[i].to(device=orig.device, dtype=orig.dtype)
            out[i, y0:y0 + side, x0:x0 + side, :3] = orig * (1.0 - m) + rec * m
            if out.shape[-1] > 3:
                pass
        try:
            _free("после Face Detail")
        except Exception:
            pass
        dt = _t.time() - t0
        log.info("%s Face Detail готов: %d кадров, кроп %d, k=%.2f, %s, %.1f с", TAG, T, side, k, method, dt)
        # превью для пульта (если он смотрит на эту ноду)
        try:
            idx = list(range(T)) if T <= 12 else [int(round(j * (T - 1) / 11.0)) for j in range(12)]
            urls, used, total = _frames_to_jpegs(out[idx], max_res=720, quality=82, max_frames=12)
            fps_eff = 24.0 * used / max(1, total)
            meta = {"width": int(out.shape[2]), "height": int(out.shape[1]), "frames_source": total,
                    "frames_preview": used, "seconds": T / 24.0, "fps": 24.0}
            _send(EVENT_PREVIEW, {"node": node_id, "kind": "pult", "frames": urls, "fps": fps_eff, "meta": meta})
        except Exception as e:
            log.warning("%s Face Detail preview: %s", TAG, e)
        _status(node_id, f"✅ Face Detail готов за {dt:.1f} с · лицо в {n_ok}/{T} кадрах, кроп {side}×{side}"
                         + (f" · {int(out.shape[2])}×{int(out.shape[1])}"), 1.0, "Лицо")
        return (out,)


# ---------------- Видео-сохранение (свой энкодер с выбором) ----------------

SAVE_CONTAINERS = [
    "MP4 — универсальный / mp4",
    "MKV — всё подряд / mkv",
    "WebM — для сети / webm",
]
SAVE_CODECS = [
    "H.264 — libx264 (совместимый) / h264",
    "H.265/HEVC — libx265 (меньше размер) / hevc",
    "AV1 — SVT-AV1 (максимальное сжатие) / av1",
]
SAVE_PRESETS = ["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower", "veryslow"]
SAVE_SVT_PRESETS = {"ultrafast": "13", "superfast": "12", "veryfast": "10", "faster": "9", "fast": "8",
                    "medium": "6", "slow": "4", "slower": "2", "veryslow": "0"}
SAVE_DEPTHS = ["8 бит / 8-bit", "10 бит / 10-bit"]
SAVE_AUDIO = ["AAC — mp4/mkv / aac", "Opus — webm/mkv / opus", "Без звука / mute"]
SAVE_AUDIO_BR = ["128", "192", "256", "320"]


class NeronVideoSave:
    """💾 Своё сохранение видео: контейнер, кодек, CRF-качество, preset, 8/10 бит, звук (AAC/Opus/без), fps.
    Последний кадр выходит ИЗ ЭТОЙ НОДЫ — он декодируется обратно из уже сохранённого файла,
    поэтому цвет/яркость совпадают с готовым видео (нет разногласий с превью/картинками)."""
    CATEGORY = "Neron/H3"
    FUNCTION = "save"
    OUTPUT_NODE = True
    RETURN_TYPES = ("IMAGE", "STRING", "INT")
    RETURN_NAMES = ("last_frame", "file_path", "frames_count")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE", {"tooltip": "Кадры видео (IMAGE)."}),
                "filename_prefix": ("STRING", {"default": "Neron_H3_Cinema/Neron_Cinema_Final",
                                               "tooltip": "Префикс пути файла в output (папка/имя). Нумерация добавится сама."}),
                "container": (SAVE_CONTAINERS, {"default": SAVE_CONTAINERS[0],
                                                "tooltip": "MP4 — универсальный; MKV — любые кодеки; WebM — для сети (AV1/Opus)."}),
                "codec": (SAVE_CODECS, {"default": SAVE_CODECS[0],
                                        "tooltip": "H.264 — совместимость; H.265/HEVC — меньше размер; AV1 (SVT-AV1) — максимальное сжатие (медленнее)."}),
                "quality": ("INT", {"default": 16, "min": 0, "max": 51, "step": 1,
                                    "tooltip": "CRF: меньше = лучше качество и больше файл (12 — максимум, 16 — высокое, 20 — баланс, 24 — компактно)."}),
                "preset": (SAVE_PRESETS, {"default": "medium",
                                          "tooltip": "Скорость кодирования: ultrafast…medium…veryslow (медленнее = чуть меньше файл при том же CRF)."}),
                "bit_depth": (SAVE_DEPTHS, {"default": SAVE_DEPTHS[0],
                                            "tooltip": "8 бит — совместимость; 10 бит — больше цветовых оттенков (HEVC/AV1; для H.264 принудительно 8 бит)."}),
                "audio_codec": (SAVE_AUDIO, {"default": SAVE_AUDIO[0], "tooltip": "Звук: AAC (mp4/mkv), Opus (webm/mkv) или без звука."}),
                "audio_bitrate": (SAVE_AUDIO_BR, {"default": "192", "tooltip": "Битрейт звука, кбит/с."}),
                "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0, "step": 1.0,
                                  "tooltip": "Кадров в секунду (24 — как у H3)."}),
            },
            "optional": {
                "audio": ("AUDIO", {"tooltip": "Звук (AUDIO) — AAC/Opus или без него."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def save(self, image, filename_prefix="Neron_H3_Cinema/Neron_Cinema_Final", container=SAVE_CONTAINERS[0],
             codec=SAVE_CODECS[0], quality=16, preset="medium", bit_depth=SAVE_DEPTHS[0], audio_codec=SAVE_AUDIO[0],
             audio_bitrate="192", fps=24.0, audio=None, unique_id=None):
        import time as _t
        from fractions import Fraction
        import numpy as np
        import torch
        import av
        try:
            from av.video.reformatter import VideoReformatter, Colorspace, ColorRange
        except Exception:
            VideoReformatter = None
        t0 = _t.time()
        node_id = "" if unique_id is None else str(unique_id)
        T, H, W = int(image.shape[0]), int(image.shape[1]), int(image.shape[2])
        _status(node_id, "Сохранение: готовлю кодировщик…", 0.02, "Сохранение")

        # --- совместимость контейнер/кодек/звук ---
        cont = "mp4" if str(container).startswith("MP4") else ("mkv" if str(container).startswith("MKV") else "webm")
        if str(codec).startswith("H.264"):
            vcodec, ckey = "libx264", "h264"
        elif str(codec).startswith("H.265"):
            vcodec, ckey = "libx265", "hevc"
        else:
            vcodec, ckey = "libsvtav1", "av1"
        notes = []
        if cont == "webm" and ckey != "av1":
            cont = "mkv"
            notes.append("WebM поддерживает только AV1 → сохраняю в MKV")
        if cont == "mp4" and ckey == "av1":
            pass  # mp4 + av1 допустимо
        pix = "yuv420p10le" if (str(bit_depth).startswith("10") and ckey in ("hevc", "av1")) else "yuv420p"
        if str(bit_depth).startswith("10") and ckey == "h264":
            notes.append("H.264 10-бит несовместим → 8 бит")
            pix = "yuv420p"
        use_audio = audio is not None and not str(audio_codec).startswith("Без")
        acodec = "aac" if str(audio_codec).startswith("AAC") else "libopus"
        if use_audio and cont == "webm" and acodec == "aac":
            acodec = "libopus"; notes.append("WebM не поддерживает AAC → Opus")
        if use_audio and cont == "mp4" and acodec == "libopus":
            acodec = "aac"; notes.append("MP4 не поддерживает Opus → AAC")

        # --- путь ---
        try:
            import folder_paths
            full_output_folder, filename, counter, subfolder, filename_prefix = folder_paths.get_save_image_path(
                str(filename_prefix), folder_paths.get_output_directory(), W, H)
        except Exception as e:
            raise RuntimeError(f"Не удалось получить папку output: {e}")
        ext = {"mp4": "mp4", "mkv": "mkv", "webm": "webm"}[cont]
        fname = f"{filename}_{counter:05}_.{ext}"
        path = os.path.join(full_output_folder, fname)
        os.makedirs(full_output_folder, exist_ok=True)
        rel = os.path.relpath(path, folder_paths.get_output_directory()).replace("\\", "/")

        # --- размеры: чётные для yuv420 ---
        Wp = W + (W % 2); Hp = H + (H % 2)
        rate = Fraction(float(fps)).limit_denominator(1001) if abs(float(fps) - round(float(fps))) > 1e-4 else int(round(float(fps)))
        crf = int(max(0, min(51, int(quality))))
        if vcodec == "libsvtav1":
            codec_opts = {"crf": str(crf), "preset": SAVE_SVT_PRESETS.get(str(preset), "6")}
        elif vcodec == "libx265":
            codec_opts = {"crf": str(crf), "preset": str(preset), "x265-params": "log-level=error"}
        else:
            codec_opts = {"crf": str(crf), "preset": str(preset)}

        # --- кадры в numpy uint8 RGB ---
        frames_np = (image[..., :3].detach().cpu().float().numpy() * 255.0).clip(0, 255).astype(np.uint8)
        pad_w, pad_h = Wp - W, Hp - H

        container_obj = av.open(path, mode="w")
        try:
            vs = container_obj.add_stream(vcodec, rate=rate)
            vs.width, vs.height = Wp, Hp
            vs.pix_fmt = pix
            try:
                vs.options = codec_opts
            except Exception:
                for k, v in codec_opts.items():
                    try:
                        vs.options[k] = v
                    except Exception:
                        pass
            if cont == "mp4":
                try:
                    container_obj.options["movflags"] = "+faststart"
                except Exception:
                    pass
            try:
                cc = vs.codec_context
                cc.colorspace = 1      # BT.709
                cc.color_primaries = 1
                cc.color_trc = 1
                cc.color_range = 1     # MPEG/tv
            except Exception:
                pass

            # аудио-поток добавляем ДО первой записи пакетов (иначе PyAV ломается)
            astream = None; audio_af = None; audio_res = None
            if use_audio:
                try:
                    wf = audio["waveform"]
                    if wf.dim() == 3:
                        wf = wf[0]
                    ch = int(wf.shape[0])
                    arr = wf.detach().cpu().float().numpy()
                    if ch > 1:
                        arr = arr[:2]
                        if arr.shape[0] == 2:
                            audio_layout = "stereo"
                        else:
                            arr = arr.reshape(1, -1); audio_layout = "mono"
                    else:
                        arr = arr.reshape(1, -1); audio_layout = "mono"
                    sr_in = int(audio.get("sample_rate", 32000))
                    out_sr = 48000 if acodec == "libopus" else sr_in
                    astream = container_obj.add_stream(acodec, rate=out_sr)
                    try:
                        astream.layout = audio_layout
                    except Exception:
                        pass
                    try:
                        astream.bit_rate = int(float(audio_bitrate) * 1000)
                    except Exception:
                        pass
                    try:
                        astream.time_base = Fraction(1, out_sr)
                    except Exception:
                        pass
                    if acodec == "libopus":
                        try:
                            astream.options = {"application": "audio"}
                        except Exception:
                            pass
                    audio_af = av.AudioFrame.from_ndarray(arr, format="fltp", layout=audio_layout)
                    audio_af.sample_rate = sr_in
                    audio_af.pts = 0
                    audio_af.time_base = Fraction(1, sr_in)
                    audio_res = av.AudioResampler(format="fltp", layout=audio_layout, rate=out_sr)
                except Exception as e:
                    log.warning("%s не удалось подготовить звук (%s) — сохраняю без звука", TAG, e)
                    notes.append(f"звук не закодирован ({type(e).__name__})")
                    use_audio = False
                    astream = None

            rf = VideoReformatter() if VideoReformatter is not None else None

            def enc_vframe(arr):
                if pad_w or pad_h:
                    arr = np.pad(arr, ((0, pad_h), (0, pad_w), (0, 0)), mode="edge")
                vf = av.VideoFrame.from_ndarray(arr, format="rgb24")
                if rf is not None:
                    try:
                        return rf.reformat(vf, width=Wp, height=Hp, format=pix,
                                           src_colorspace=Colorspace.ITU709, dst_colorspace=Colorspace.ITU709,
                                           src_color_range=ColorRange.JPEG, dst_color_range=ColorRange.MPEG)
                    except Exception:
                        pass
                return vf.reformat(width=Wp, height=Hp, format=pix)

            last_status = 0
            for i in range(T):
                vfr = enc_vframe(frames_np[i])
                try:
                    vfr.pts = None
                except Exception:
                    pass
                for pkt in vs.encode(vfr):
                    container_obj.mux(pkt)
                if i - last_status >= max(1, T // 20):
                    last_status = i
                    _status(node_id, f"Сохранение: кадр {i + 1}/{T}…", 0.05 + 0.65 * (i + 1) / float(T), "Сохранение")
            for pkt in vs.encode():
                container_obj.mux(pkt)
            _status(node_id, "Сохранение: звук…", 0.75, "Сохранение")

            # --- звук ---
            if astream is not None:
                try:
                    outs = []
                    outs += audio_res.resample(audio_af)
                    outs += audio_res.resample(None)
                    for outf in outs:
                        for pkt in astream.encode(outf):
                            container_obj.mux(pkt)
                    for pkt in astream.encode():
                        container_obj.mux(pkt)
                except Exception as e:
                    log.warning("%s сохранение звука не удалось (%s) — сохраняю без звука", TAG, e)
                    notes.append(f"звук не закодирован ({type(e).__name__})")
                    use_audio = False
        finally:
            container_obj.close()

        # --- последний кадр: декодируем ИЗ СОХРАНЁННОГО ФАЙЛА (цвет = как в видео) ---
        _status(node_id, "Сохранение: последний кадр из файла…", 0.9, "Сохранение")
        last_tensor = None
        try:
            with av.open(path, mode="r") as rc:
                vstream = rc.streams.video[0]
                for fr in rc.decode(vstream):
                    arr = fr.to_ndarray(format="rgb24")
                    last_tensor = torch.from_numpy(arr.astype(np.float32) / 255.0).unsqueeze(0)
        except Exception as e:
            log.warning("%s декод последнего кадра из файла: %s", TAG, e)
        if last_tensor is None:
            last_tensor = image[-1:, :, :, :3].detach().cpu().float().clone()
        else:
            try:
                import folder_paths
                out_dir = folder_paths.get_output_directory()
            except Exception:
                out_dir = ""
        dt = _t.time() - t0
        msg = (f"✅ Сохранено: {rel} · {Wp}×{Hp} · {float(fps):g} fps · {ckey.upper()} CRF {crf} ({preset}) · "
               f"{pix} · " + (f"{'AAC' if acodec == 'aac' else 'Opus'} {audio_bitrate} кбит/с" if use_audio else "без звука")
               + f" · {dt:.1f} с" + (" · " + "; ".join(notes) if notes else ""))
        log.info("%s %s", TAG, msg)
        _status(node_id, msg, 1.0, "Сохранение")
        # превью для самой ноды: сохранённый файл + последний кадр (запасная картинка, если браузер не проиграет кодек)
        ui = {"text": [rel]}
        try:
            ui["video"] = [{"filename": fname, "subfolder": str(subfolder).replace("\\", "/"), "type": "output"}]
        except Exception:
            pass
        try:
            import folder_paths
            from PIL import Image as _PILImage
            tmp_dir = folder_paths.get_temp_directory()
            os.makedirs(tmp_dir, exist_ok=True)
            arr = (last_tensor[0].detach().cpu().numpy() * 255.0).clip(0, 255).astype("uint8")
            thumb_name = f"neron_save_{node_id or 'node'}_{int(t0 * 1000)}.jpg"
            _PILImage.fromarray(arr).save(os.path.join(tmp_dir, thumb_name), quality=90)
            ui["last_frame"] = [{"filename": thumb_name, "subfolder": "", "type": "temp"}]
        except Exception as e:
            log.warning("%s превью последнего кадра для ноды: %s", TAG, e)
        return {"ui": ui, "result": (last_tensor, rel, T)}


from .autoprompt import NeronAutoPrompt  # noqa: E402  (автопромптер на локальной LLM)

NODE_CLASS_MAPPINGS = {
    "NeronAutoPrompt": NeronAutoPrompt,
    "NeronVideoSave": NeronVideoSave,
    "NeronFaceDetail": NeronFaceDetail,
    "NeronSeed": NeronSeed,
    "NeronPrompt": NeronPrompt,
    "NeronLoraStack": NeronLoraStack,
    "NeronCinemaUpscale": NeronCinemaUpscale,
    "NeronH3Pult": NeronH3Pult,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "NeronAutoPrompt": "🧠 Neron AutoPrompt — автопромптер (LLM)",
    "NeronVideoSave": "💾 Neron Video Save — сохранение видео (кодек/CRF/звук)",
    "NeronFaceDetail": "🙂 Neron Face Detail — детализация лиц (SeedVR2)",
    "NeronSeed": "🎲 Neron Seed — сид (ступенька)",
    "NeronPrompt": "📝 Neron Prompt — промт (ступенька)",
    "NeronLoraStack": "🎨 Neron LoRA Stack — набор LoRA (ступенька)",
    "NeronCinemaUpscale": "🔼 Neron H3 Cinema — апскейл (ступенька)",
    "NeronH3Pult": "🎛 Neron H3 Pult — главный пульт и плеер",
}
