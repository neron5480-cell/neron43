# -*- coding: utf-8 -*-
"""🎬 Neron H3 Cinema — максимум качества MiniMax H3 за приемлемое время.

Идея:
  • ролик 1–15 с собирается цепочкой коротких блоков (3–5 с на сетке H3 17k+5);
  • каждый следующий блок начинается с ХВОСТА прошлого (22 кадра + его звук) через
    «Add Guide for MiniMax H3» — модель продолжает движение и звук, перехлёст вырезается,
    звук сводится плавно, цвет блока подтягивается к стыку;
  • фото-старт идёт образом <Picture 1> в каждый блок (внешность, одежда, причёска);
  • прямо в генерацию добавляются лёгкие LoRA качества (Realism People ×0.7,
    Beauty & Clarity Enhancer Epoch 5 ×0.7) — 0,1–0,3 ГБ, без токенов;
  • живое превью кадров и плеер прямо на ноде — через крошечный TAEH3 (22,7 МБ, MIT);
  • финал 2K — RelayVSR ×2 (родные ноды ComfyUI, Apache-2.0, без токенов).

Всё скачивается само (installer.py), ничего не требует токенов и лицензионных страниц.
"""

import asyncio
import base64
import gc
import io
import logging
import math
import os
import time
import uuid

import numpy as np
import torch

import comfy.model_management

from . import installer

log = logging.getLogger("Neron.H3.Cinema")
TAG = "[H3 Cinema]"
EVENT_PREVIEW = "neron_h3cinema.preview"
EVENT_STATUS = "neron_h3cinema.status"

FPS = 24
SEAM = 22                      # хвост-перехлёст: 22 кадра = 0.917 с (сетка H3 17k+5)
MAX_SECONDS = 15.0
MIN_SECONDS = 1.0
CLIP_TYPE = "minimax"
GRID_BLOCKS = [39, 56, 73, 90, 107, 124]   # 1.63 … 5.17 с — «короткие блоки на полную мощь»
SHIFT_VIDEO = 6.0
SHIFT_AUDIO = 3.0
COLOR_MATCH = 0.3
APPEARANCE_LINE = (" <Picture 1> is only an identity reference for the people, creatures and objects: take from it "
                   "their faces, hair, bodies, clothing and colors, nothing else. Ignore the background, framing, "
                   "camera angle and poses of <Picture 1>.")
FIRST_LINE = "A single continuous shot with no cuts and no scene changes."
NEXT_LINE = ("A single continuous shot with no cuts and no scene changes: it continues directly from the opening "
             "frames, in the same place, with the same camera position and framing, and the action flows on from "
             "them.")

REALISM_TRIGGER = "r34l1sm"
REALISM_LORA = installer.REALISM_LORA
ENHANCER_LORA = installer.ENHANCER_LORA

MODE_FAST = "⚡ Быстро — 8 шагов / 8 steps"
MODE_QUALITY = "🔥 Качество — 12 шагов / 12 steps"
MODES = {MODE_FAST: 8, MODE_QUALITY: 12}

ENH_CINEMA = "🎬 Кино — Realism + Enhancer / cinema"
ENH_REALISM = "✨ Реализм — Realism People / realism"
ENH_CLEAN = "💎 Чистота — Enhancer / clarity"
ENH_OFF = "⬜ Без LoRA / none"
ENHANCES = [ENH_CINEMA, ENH_REALISM, ENH_CLEAN, ENH_OFF]
REALISM_STRENGTH = 0.7
ENHANCER_STRENGTH = 0.7

UP_RELAY = "🤖 RelayVSR ×2 — 2K / upscale"
UP_LANCZOS = "🔢 Ланцош ×2 / lanczos"
UP_NONE = "⬜ Без апскейла / none"
UPSCALES = [UP_RELAY, UP_LANCZOS, UP_NONE]

OOM_EXC = getattr(comfy.model_management, "OOM_EXCEPTION", torch.cuda.OutOfMemoryError)


class FriendlyError(RuntimeError):
    pass


# ---------------- сервис ----------------

def _node(class_name, **kwargs):
    try:
        import nodes as comfy_nodes
    except Exception as e:
        raise FriendlyError(f"{TAG} ComfyUI не загружен: {e}")
    cls = comfy_nodes.NODE_CLASS_MAPPINGS.get(class_name)
    if cls is None:
        raise FriendlyError(f"{TAG} В ComfyUI нет ноды '{class_name}' — нужно свежее ядро с поддержкой MiniMax H3 "
                            f"(0.49+).")
    return getattr(cls(), cls.FUNCTION)(**kwargs)


def _find(kind, name, required=True):
    import folder_paths
    want = name.lower()
    try:
        for f in folder_paths.get_filename_list(kind):
            if str(f).replace("\\", "/").split("/")[-1].lower() == want:
                return f
    except Exception:
        pass
    if required:
        raise FriendlyError(f"{TAG} Не найден файл модели «{name}» в папке models/{kind}.")
    return None


def _send(event, payload):
    try:
        from server import PromptServer
        PromptServer.instance.send_sync(event, payload)
    except Exception as e:
        log.warning("%s событие %s: %s", TAG, event, e)


def _status(node_id, text, progress=None, label=None):
    _send(EVENT_STATUS, {"node": node_id, "text": str(text), "progress": progress, "label": label})
    log.info("%s %s", TAG, text)


def free_memory(reason=""):
    if reason:
        log.info("%s память: %s", TAG, reason)
    try:
        comfy.model_management.unload_all_models()
        comfy.model_management.cleanup_models()
    except Exception as e:
        log.warning("%s unload_all_models: %s", TAG, e)
    gc.collect()
    try:
        comfy.model_management.soft_empty_cache(force=True)
    except Exception as e:
        log.warning("%s soft_empty_cache: %s", TAG, e)
    if torch.cuda.is_available():
        try:
            torch.cuda.synchronize()
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
        except Exception as e:
            log.warning("%s cuda cleanup: %s", TAG, e)


def vram_free_gb():
    if not torch.cuda.is_available():
        return 0.0
    try:
        free, _ = torch.cuda.mem_get_info()
        return free / (1024 ** 3)
    except Exception:
        return 0.0


def _pick_auto_tile(free_gb):
    if free_gb > 12.0:
        return 1024
    if free_gb > 8.0:
        return 768
    if free_gb > 5.0:
        return 512
    if free_gb > 3.0:
        return 384
    return 256


def _has_node(class_name):
    try:
        import nodes as comfy_nodes
        return class_name in comfy_nodes.NODE_CLASS_MAPPINGS
    except Exception:
        return False


MOTION_FIX_NODES = ("MiniMaxH3TemporalUpscaler", "MiniMaxH3CropMotionWindow", "MiniMaxH3UpscaleSchedule",
                    "MiniMaxH3MergeMotionWindow", "MiniMaxH3TemporalVAEDecode")


def motion_fix_available():
    return all(_has_node(n) for n in MOTION_FIX_NODES)


def _motion_fix_block(out, positive, model, seed, base_frames, report):
    """Motion Fix на латенте блока: Temporal Upscaler V2 → кроп окна движения → Pass-2 (2 шага) → merge.
    Возвращает (latent, expanded_frames, hold_map). Если блок спокойный — исходный латент и expanded<=base_frames."""
    res = _node("MiniMaxH3TemporalUpscaler", samples=out, conditioning=positive,
                checkpoint=installer.TEMPORAL_FILE, motion_mode="auto_adaptive_4x (1x/2x/3x/4x)",
                spatial_scale=1.0, spatial_checkpoint="auto", manual_ranges="",
                four_x_method="auto", latent_sharpen=0.0)
    up_lat, up_cond, hold_map, expanded, report_txt, _dil_guide = res[0], res[1], res[2], int(res[3]), res[4], res[5]
    if expanded <= int(base_frames):
        return out, int(base_frames), "", "Motion Fix: спокойный блок — 1× (Pass 2 пропущен)"
    t0 = time.time()
    res_c = _node("MiniMaxH3CropMotionWindow", samples=up_lat, conditioning=up_cond, handle_blocks=1)
    cropped, cropped_cond, stitch_plan = res_c[0], res_c[1], res_c[2]
    sig = _node("MiniMaxH3UpscaleSchedule", model=model, samples=cropped, scheduler="distilled_2step",
                total_steps=12, inject=0.42, skip_if_unmasked=True)[0]
    n_sig = len(sig) if sig is not None and hasattr(sig, "__len__") else 0
    if n_sig <= 1:
        report.append(f"Motion Fix: {expanded} кадр. (растяжение {expanded / float(base_frames):.2f}×), "
                      f"Pass 2 пропущен планировщиком")
        return up_lat, expanded, hold_map, f"Motion Fix: {expanded} кадр., Pass 2 пропущен"
    guider = _node("BasicGuider", model=model, conditioning=cropped_cond)[0]
    sampler = _node("KSamplerSelect", sampler_name="euler")[0]
    noise = _node("RandomNoise", noise_seed=int(seed))[0]
    sampled = _node("SamplerCustomAdvanced", noise=noise, guider=guider, sampler=sampler, sigmas=sig,
                    latent_image=cropped)[0]
    merged = _node("MiniMaxH3MergeMotionWindow", full_samples=up_lat, sampled_crop=sampled,
                   stitch_plan=stitch_plan)[0]
    del res, res_c, up_lat, up_cond, cropped, cropped_cond, guider, sampler, noise, sampled, sig
    dt = time.time() - t0
    note = (f"Motion Fix: {expanded} рабочих кадров → {base_frames} итог. "
            f"({expanded / float(base_frames):.2f}× в быстрых блоках), Pass 2: {n_sig - 1} шаг(а), {dt:.1f} с")
    report.append(note)
    log.info("%s %s", TAG, note)
    return merged, expanded, hold_map, note


def _motion_decode(merged, hold_map, sol_vae_file):
    vae = _node("VAELoader", vae_name=sol_vae_file)[0]
    img = _node("MiniMaxH3TemporalVAEDecode", samples=merged, vae=vae, hold_map=hold_map,
                trim_tail_padding=True, unload_models_first=False, post_sharpen=0.0)[0]
    if img.dim() == 5:
        img = img.reshape(-1, *img.shape[-3:])
    return img


def _decode_video(latent, vae):
    tile = _pick_auto_tile(vram_free_gb())
    temporal, temporal_overlap, overlap = 64, 8, 64
    while tile >= 128:
        try:
            log.info("%s VAE-видео: tile=%s temporal=%s (свободно VRAM %.1f ГБ)", TAG, tile, temporal, vram_free_gb())
            img = _node("VAEDecodeTiled", samples=latent, vae=vae, tile_size=int(tile), overlap=int(overlap),
                        temporal_size=int(temporal), temporal_overlap=int(temporal_overlap))[0]
            return img, f"плитки {tile}"
        except Exception as e:
            if not isinstance(e, (OOM_EXC, torch.cuda.OutOfMemoryError)) or tile <= 128:
                raise
            log.warning("%s OOM на tile=%s → уменьшаю вдвое", TAG, tile)
            free_memory("OOM VAE")
            tile //= 2
            temporal = max(16, temporal // 2)
    raise RuntimeError(f"{TAG} Не удалось декодировать видео даже с tile=128.")


# ---------------- размеры, блоки, звук, цвет ----------------

def _canvas(iw, ih):
    """Паспорт H3: короткая сторона 768, площадь ≤ 768×1344, стороны кратны 32."""
    r = float(iw) / float(max(1, ih))
    nw, nh = (768.0 * r, 768.0) if r >= 1 else (768.0, 768.0 / r)
    max_area = 768.0 * 1344.0
    if nw * nh > max_area:
        s = math.sqrt(max_area / (nw * nh))
        nw, nh = nw * s, nh * s
    w2, h2 = max(256, int(round(nw / 32.0)) * 32), max(256, int(round(nh / 32.0)) * 32)
    while w2 * h2 > max_area:
        if w2 >= h2:
            w2 -= 32
        else:
            h2 -= 32
    return int(w2), int(h2)


# ---------------- готовые форматы кадра (aspect presets) ----------------
ASPECT_PHOTO = "🖼 Как на фото / Match photo"
ASPECT_RATIOS = {
    "1:1 — квадрат / square": (1, 1),
    "16:9 — широкий / landscape": (16, 9),
    "9:16 — вертикальный / vertical": (9, 16),
    "4:3 — классика / classic": (4, 3),
    "3:4 — портрет / portrait": (3, 4),
    "3:2 — фото / photo": (3, 2),
    "2:3 — фото вертикаль / photo vertical": (2, 3),
    "4:5 — соцсети / social": (4, 5),
    "5:4 — соцсети широкий / social wide": (5, 4),
    "21:9 — кино / cinema": (21, 9),
}
ASPECTS = [ASPECT_PHOTO] + list(ASPECT_RATIOS.keys())


def _canvas_aspect(iw, ih, aspect=ASPECT_PHOTO):
    """Кадр под выбранный формат: «как на фото» — по пропорциям фото, иначе готовый пресет.
    Возвращает (w, h, подпись). При несовпадении с фото H3 обрежет стартовый кадр по центру (crop)."""
    ratio = ASPECT_RATIOS.get(str(aspect))
    if ratio is None:
        return (*_canvas(iw, ih), "как на фото")
    w, h = _canvas(ratio[0], ratio[1])
    return w, h, str(aspect).split(" — ")[0]


def plan_blocks(total_frames):
    """→ (длина блока B, число блоков n). Все блоки одинаковые, на сетке 17k+5, 3–5 с."""
    best = None
    for B in GRID_BLOCKS:
        adv = B - SEAM
        n = 1 if total_frames <= B else 1 + int(math.ceil((total_frames - B) / float(adv)))
        if n > 12:
            continue
        total = n * B
        key = (total, n)
        if best is None or key < best[0]:
            best = (key, B, n)
    if best is None:
        raise FriendlyError(f"{TAG} Не удалось разбить {total_frames} кадров на блоки.")
    return best[1], best[2]


def audio_slice(audio, sec0, sec1):
    wf, sr = audio["waveform"], int(audio["sample_rate"])
    a = max(0, int(round(sec0 * sr)))
    b = min(wf.shape[-1], int(round(sec1 * sr)))
    return {"waveform": wf[..., a:max(a + 1, b)].clone(), "sample_rate": sr}


def audio_join(full, new, overlap_sec):
    if full is None:
        return new
    sr = int(full["sample_rate"])
    a, b = full["waveform"], new["waveform"]
    if int(new["sample_rate"]) != sr:
        import comfy.audio
        b = comfy.audio.resample(b, int(new["sample_rate"]), sr)
    if b.shape[1] != a.shape[1]:
        b = b.mean(1, keepdim=True).expand(-1, a.shape[1], -1) if a.shape[1] > 1 else b.mean(1, keepdim=True)
    n = int(round(overlap_sec * sr))
    n = max(1, min(n, a.shape[-1], b.shape[-1]))
    fade = torch.linspace(0.0, 1.0, n, dtype=a.dtype, device=a.device)
    mix = a[..., -n:] * (1.0 - fade) + b[..., :n].to(a) * fade
    wf = torch.cat([a[..., :-n], mix, b[..., n:].to(a)], dim=-1)
    return {"waveform": wf, "sample_rate": sr}


COLOR_STD_LIMITS = (0.7, 1.4)


def match_colors(video, ref_tail, head, strength, chunk=16):
    """Подгонка цвета блока к прошлому по повторяющемуся стыку. → величина сдвига (0…1)."""
    s = float(strength)
    if s <= 0:
        return 0.0
    r = ref_tail.float().reshape(-1, 3)
    h = head.float().reshape(-1, 3)
    mr, sr_ = r.mean(0), r.std(0)
    mh, sh = h.mean(0), h.std(0)
    ratio = (sr_ / sh.clamp(min=1e-4)).clamp(*COLOR_STD_LIMITS)
    a = 1.0 + s * (ratio - 1.0)
    b = s * (mr - mh * ratio)
    for i in range(0, int(video.shape[0]), chunk):
        v = video[i:i + chunk]
        v.mul_(a.to(v.dtype)).add_(b.to(v.dtype)).clamp_(0.0, 1.0)
    return float((mr - mh).abs().max())


# ---------------- TAEH3: превью-декодер ----------------

_TAE = {}


def _tae_path():
    installer.ensure([installer.TAEH3_FILE])
    p = installer.locate("vae_approx", installer.TAEH3_FILE)
    if not p:
        # запасной путь — вдруг folder_paths ещё не увидел файл
        for d in installer._dest_dir("vae_approx"), :
            cand = os.path.join(d, installer.TAEH3_FILE)
            if os.path.exists(cand):
                p = cand
                break
    if not p or not os.path.exists(p):
        raise FriendlyError(f"{TAG} Нет {installer.TAEH3_FILE} в models/vae_approx.")
    return p


def _get_tae():
    p = _tae_path()
    if p not in _TAE:
        import comfy.utils
        import comfy.sd
        sd = comfy.utils.load_torch_file(p)
        _TAE[p] = comfy.sd.VAE(sd)
    return _TAE[p]


def _valid_tae_T(T):
    """TAEH3 временной: 5n+2 латентных кадров → 17n+5 видеокадров."""
    T = int(T)
    if T <= 1:
        return 1
    if T < 2:
        return 1
    n = max(0, (T - 2) // 5)
    return 5 * n + 2


def _tae_decode_video(video_lat, max_latent_frames=37):
    """video_lat: [B,24,T,H,W] → torch [N,H,W,3] float32 0..1."""
    T = _valid_tae_T(video_lat.shape[2])
    T = min(T, int(max_latent_frames))
    T = _valid_tae_T(T)
    z = video_lat[:1, :, :T].float()
    vae = _get_tae()
    out = vae.decode(z)
    if out.ndim == 5:
        out = out[0]
    elif out.ndim == 4:
        out = out[0]
    return out.detach().cpu()


def _frames_to_jpegs(frames, max_res=420, quality=78, max_frames=60):
    """frames: torch [N,H,W,3] 0..1 → (data_urls, fps_scale_info)."""
    from PIL import Image
    n = int(frames.shape[0])
    if n <= 0:
        return [], 0, 0
    if n > max_frames:
        idx = [int(round(i * (n - 1) / float(max_frames - 1))) for i in range(max_frames)]
    else:
        idx = list(range(n))
    urls = []
    for i in idx:
        f = frames[i]
        if isinstance(f, torch.Tensor):
            f = f.detach().cpu().numpy()
        arr = np.clip(f[..., :3] * 255.0, 0, 255).astype(np.uint8) if f.dtype != np.uint8 else f[..., :3]
        img = Image.fromarray(arr)
        img.thumbnail((int(max_res), int(max_res)))
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=int(quality))
        urls.append("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"))
    return urls, len(idx), n


def _send_preview(node_id, kind, frames, fps=24.0, meta=None, **extra):
    payload = {"node": node_id, "kind": kind, "frames": frames, "fps": float(fps), "meta": meta or {}}
    payload.update(extra)
    _send(EVENT_PREVIEW, payload)


def _live_callback(node_id, tae_vae, every_n=2, max_lat=7, info=None):
    """Живое превью во время сэмплинга: на КАЖДОМ шаге — лёгкий тик счётчика (блок, шаг X/Y, прогресс,
    без кадров), а на каждом every_n-м и последнем шаге — ещё и кадры TAEH3 из первого кусочка x0."""
    info = dict(info or {})
    bw, bh = int(info.get("width", 0)), int(info.get("height", 0))
    block, blocks = int(info.get("block", 0)), int(info.get("blocks", 0))
    base, span, bsec = float(info.get("base", 0.0)), float(info.get("span", 0.0)), float(info.get("seconds", 0.0))

    def cb(step, x0, x, total_steps):
        try:
            i = int(step)
            total = int(total_steps)
            step_no = min(total, i + 1)
            prog = base + span * (step_no / float(max(1, total)))
            if (i % int(every_n) != 0) and (i != total - 1):
                _send_preview(node_id, "step", [], fps=FPS,
                              meta={"width": bw, "height": bh, "seconds": bsec, "fps": FPS},
                              step=step_no, total=total, block=block, blocks=blocks, progress=prog)
                return
            vid = x0.tensors[0] if getattr(x0, "is_nested", False) else x0
            T = _valid_tae_T(vid.shape[2])
            T = min(T, int(max_lat))
            T = _valid_tae_T(T)
            z = vid[:1, :, :T].float()
            out = tae_vae.decode(z)
            fr = out[0].detach().cpu() if out.ndim == 5 else out.detach().cpu()
            urls, used, nfr = _frames_to_jpegs(fr, max_res=420, quality=78, max_frames=8)
            _send_preview(node_id, "live", urls, fps=FPS * used / max(1, nfr),
                          meta={"width": int(fr.shape[2]), "height": int(fr.shape[1]), "frames_source": nfr,
                                "frames_preview": used, "seconds": nfr / FPS, "fps": FPS},
                          step=step_no, total=total, block=block, blocks=blocks, progress=prog)
        except Exception as e:
            log.warning("%s живое превью (шаг %s): %s", TAG, step, e)
    return cb


def _write_preview_mp4(frames, fps, path, out_w=480):
    """Маленький mp4 для плеера на ноде. frames: tensor [T,H,W,3] float 0..1 или uint8."""
    import av
    from PIL import Image
    T, H, W = int(frames.shape[0]), int(frames.shape[1]), int(frames.shape[2])
    ow = min(int(out_w), W)
    oh = max(2, int(round(H * ow / float(W) / 2.0)) * 2)
    ow = max(2, ow - (ow % 2))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    container = av.open(path, "w", format="mp4")
    stream = container.add_stream("libx264", rate=max(1, int(round(fps))))
    stream.width, stream.height = ow, oh
    stream.pix_fmt = "yuv420p"
    try:
        stream.options = {"crf": "24", "preset": "veryfast", "movflags": "+faststart"}
    except Exception:
        pass
    step = max(1, T // 240)  # предохранитель от гигантских роликов
    for i in range(0, T, step):
        f = frames[i]
        arr = (f[..., :3] * 255.0).clamp(0, 255).to(torch.uint8).numpy() if isinstance(f, torch.Tensor) else f[..., :3]
        img = Image.fromarray(arr.astype(np.uint8)).resize((ow, oh), Image.BILINEAR)
        vf = av.VideoFrame.from_ndarray(np.asarray(img), format="rgb24")
        for pkt in stream.encode(vf):
            container.mux(pkt)
    for pkt in stream.encode():
        container.mux(pkt)
    container.close()


# ---------------- латенты .h3latent ----------------

def _save_latent_file(samples, path, fps=FPS):
    from safetensors.torch import save_file
    s = samples["samples"] if isinstance(samples, dict) else samples
    tensors = {}
    if getattr(s, "is_nested", False):
        tensors["video_latent"] = s.tensors[0].detach().float().cpu().contiguous()
        tensors["audio_latent"] = s.tensors[1].detach().float().cpu().contiguous()
    else:
        tensors["video_latent"] = s.detach().float().cpu().contiguous()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    save_file(tensors, path, metadata={"format": "neron_h3_latent", "fps": str(int(fps))})


def _load_latent_file(path):
    if not path or not os.path.exists(path):
        raise FriendlyError(f"{TAG} Файл латента не найден: {path}")
    if path.lower().endswith((".latent", ".pt", ".pth", ".bin")):
        d = torch.load(path, map_location="cpu", weights_only=False)
    else:
        from safetensors.torch import load_file
        d = load_file(path)
    if not isinstance(d, dict):
        raise FriendlyError(f"{TAG} Непонятный файл латента: {path}")
    vid = d.get("video_latent")
    if vid is None:
        vid = d.get("latent") or d.get("samples") or d.get("latent_tensor")
    if vid is None:
        for v in d.values():
            if isinstance(v, torch.Tensor) and v.ndim == 5:
                vid = v
                break
    if not isinstance(vid, torch.Tensor):
        raise FriendlyError(f"{TAG} В файле {os.path.basename(path)} нет видео-латента.")
    aud = d.get("audio_latent") if isinstance(d, dict) else None
    if isinstance(aud, torch.Tensor):
        try:
            import comfy.nested_tensor
            s = comfy.nested_tensor.NestedTensor((vid, aud))
        except Exception:
            s = vid
    else:
        s = vid
    return {"samples": s}


def _resolve_latent_file(name):
    name = str(name or "").strip().strip('"')
    if not name:
        return None
    if os.path.isabs(name) and os.path.exists(name):
        return name
    try:
        import folder_paths
        cand = os.path.join(folder_paths.get_input_directory(), name)
        if os.path.exists(cand):
            return cand
        out = folder_paths.get_output_directory()
        for c in (os.path.join(out, name), os.path.join(out, "Neron_Cinema", "latents", name)):
            if os.path.exists(c):
                return c
    except Exception:
        pass
    return name if os.path.exists(name) else None


def _latent_video_tensor(latent):
    s = latent["samples"] if isinstance(latent, dict) else latent
    if getattr(s, "is_nested", False):
        return s.tensors[0]
    return s


def _decode_latent_preview(latent, fps=FPS, max_res=640, quality=80, max_latent=37):
    vid = _latent_video_tensor(latent)
    fr = _tae_decode_video(vid, max_latent_frames=max_latent)
    urls, used, total = _frames_to_jpegs(fr, max_res=max_res, quality=quality, max_frames=120)
    eff_fps = float(fps) * used / max(1, total)
    meta = {"width": int(fr.shape[2]), "height": int(fr.shape[1]), "frames_source": total,
            "frames_preview": used, "seconds": total / float(fps), "fps": float(fps)}
    return urls, eff_fps, meta


def _upload_and_route():
    """HTTP-маршруты для плеера: загрузка .h3latent и превью без запуска графа."""
    try:
        from server import PromptServer
        from aiohttp import web
        routes = PromptServer.instance.routes
    except Exception as e:
        log.warning("%s HTTP-маршруты плеера недоступны: %s", TAG, e)
        return
    if getattr(_upload_and_route, "_done", False):
        return
    _upload_and_route._done = True

    @routes.post("/neron_cinema/upload_latent")
    async def _upload_latent(request):
        try:
            name = os.path.basename(str(request.query.get("name", "upload.h3latent")))
            name = "".join(c for c in name if c not in '<>:"|?*') or "upload.h3latent"
            body = await request.read()
            if not body:
                return web.json_response({"error": "пустой файл"}, status=400)
            import folder_paths
            d = folder_paths.get_input_directory()
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, name), "wb") as f:
                f.write(body)
            return web.json_response({"file": name, "size": len(body)})
        except Exception as e:
            return web.json_response({"error": str(e)}, status=500)

    @routes.get("/neron_cinema/latent_preview")
    async def _latent_preview(request):
        try:
            name = request.query.get("file", "")
            fps = float(request.query.get("fps", FPS))
            max_res = int(request.query.get("max_res", 640))
            quality = int(request.query.get("quality", 80))
            path = await asyncio.to_thread(_resolve_latent_file, name)
            if not path:
                return web.json_response({"error": f"Файл не найден: {name}"}, status=404)

            def _work():
                lat = _load_latent_file(path)
                return _decode_latent_preview(lat, fps=fps, max_res=max_res, quality=quality)

            urls, eff_fps, meta = await asyncio.to_thread(_work)
            return web.json_response({"frames": urls, "fps": eff_fps, "meta": meta, "file": os.path.basename(path)})
        except Exception as e:
            log.warning("%s latent_preview: %s", TAG, e)
            return web.json_response({"error": str(e)}, status=500)


# ---------------- аггрегация промпта ----------------

def _enhance_plan(enhance):
    e = str(enhance)
    realism = e in (ENH_CINEMA, ENH_REALISM)
    enhancer = e in (ENH_CINEMA, ENH_CLEAN)
    loras = []
    if realism:
        loras.append((REALISM_LORA, REALISM_STRENGTH))
    if enhancer:
        loras.append((ENHANCER_LORA, ENHANCER_STRENGTH))
    return realism, loras


def _prompt_for(k, base_prompt, realism):
    line = FIRST_LINE if k == 0 else NEXT_LINE
    p = base_prompt.strip()
    if realism and not p.lower().startswith(REALISM_TRIGGER):
        p = f"{REALISM_TRIGGER}, {p}"
    return f"{p} {line}{APPEARANCE_LINE}"


# ---------------- апскейл ----------------

def _relay_upscale(video, report):
    ts = time.time()
    installer.ensure([installer.RELAY_UNET, installer.RELAY_VAE])
    unet_file = _find("diffusion_models", installer.RELAY_UNET)
    vae_file = _find("vae", installer.RELAY_VAE)
    free_memory("перед RelayVSR")
    model = _node("UNETLoader", unet_name=unet_file, weight_dtype="default")[0]
    pos, lat = _node("RelayVSRConditioning", model=model, images=video)
    res = _node("KSampler", model=model, positive=pos, negative=pos, latent_image=lat, seed=0, steps=1,
                cfg=1.0, sampler_name="euler", scheduler="simple", denoise=1.0)
    out_lat = res[0]
    vae = _node("VAELoader", vae_name=vae_file)[0]
    up = _node("VSRDecode", vae=vae, samples=out_lat, images=video, detail=1.0)[0]
    del model, vae, out_lat, pos, lat, res
    free_memory("после RelayVSR")
    report.append(f"RelayVSR ×2: {int(video.shape[2])}×{int(video.shape[1])} → {int(up.shape[2])}×{int(up.shape[1])} "
                  f"за {time.time() - ts:.1f} с")
    return up


# ---------------- нода-движок ----------------

class NeronH3Cinema:
    CATEGORY = "Neron/H3"
    FUNCTION = "generate"
    RETURN_TYPES = ("IMAGE", "AUDIO", "IMAGE", "INT", "FLOAT")
    RETURN_NAMES = ("video", "audio", "last_frame", "frames_count", "seconds")

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "prompt": ("STRING", {"default": "", "multiline": True,
                                      "tooltip": "Что происходит в ролике. Для танца: «девушка плавно танцует, "
                                                 "улыбается, поворачивается…». Можно по-русски, английский "
                                                 "надёжнее.\n\nEN: What happens in the video."}),
                "image": ("IMAGE", {"tooltip": "Стартовое фото (первый кадр + образец внешности <Picture 1>)."}),
                "seconds": ("FLOAT", {"default": 15.0, "min": MIN_SECONDS, "max": MAX_SECONDS, "step": 0.5,
                                      "tooltip": "Длина ролика 1–15 с (если подключён seconds_in — берётся оттуда, например "
                                                 "из 🧠 Neron AutoPrompt). Длиннее 5 с — автоматически цепочкой коротких "
                                                 "блоков по 3–5 с с перехлёстом (без «уплывания»).\n\nEN: 1–15 s; "
                                                 "overridden by seconds_in when connected; longer than ~5 s is split "
                                                 "into short chained blocks."}),
                "mode": (list(MODES.keys()), {"default": MODE_QUALITY,
                                              "tooltip": "🔥 Качество — 12 шагов (по умолчанию): точнее держит лицо с фото и детали; "
                                                         "⚡ Быстро — 8 шагов: примерно на треть быстрее."}),
                "enhance": (ENHANCES, {"default": ENH_CINEMA,
                                       "tooltip": "Лёгкие LoRA качества прямо в генерации (скачиваются сами): "
                                                  "Realism People ×0.7 (кожа, глаза, мимика) + Beauty & Clarity "
                                                  "Enhancer Epoch 5 ×0.7 (детали, лицо, фон)."}),
                "upscale": (UPSCALES, {"default": UP_RELAY,
                                       "tooltip": "🤖 RelayVSR ×2 — нейросетевой апскейл 2K (родные ноды ComfyUI, "
                                                  "5 ГБ, скачивается сам). 🔢 Ланцош — цифровой. ⬜ — оставить 768p."}),
                "seed": ("INT", {"default": 1, "min": 0, "max": 0xFFFFFFFFFFFFFFFF}),
                "save_latents": ("BOOLEAN", {"default": True,
                                             "tooltip": "Сохранять латенты блоков (.h3latent) в output/Neron_Cinema/"
                                                        "latents — их можно крутить в ноде «H3 Latent Player»."}),
                "motion_fix": ("BOOLEAN", {"default": True,
                                           "tooltip": "🎬 Motion Fix — убрать размытие и «верёвки» в быстром движении "
                                                      "(MiniMax H3 Temporal Upscaler V2, работает по латентам: быстрые "
                                                      "17-кадровые блоки растягиваются по времени 2–4× и чинятся в 2 шага). "
                                                      "Нужен пакет custom_nodes/Minimax-H3-Temporal-Latent-Upscaler; веса "
                                                      "CC BY-NC 4.0 (некоммерческое использование/сообщество), качаются сами."}),
                "aspect": (ASPECTS, {"default": ASPECT_PHOTO,
                                     "tooltip": "Готовый формат кадра: 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3, 4:5, 5:4, 21:9 "
                                                "или «как на фото». Если формат не совпадает с фото, стартовый кадр "
                                                "обрезается по центру (crop), внешность берётся из <Picture 1>.\n\n"
                                                "EN: Output aspect preset; the start photo is center-cropped if its "
                                                "aspect differs."}),
            },
            "optional": {
                "prompt_in": ("STRING", {"forceInput": True,
                                         "tooltip": "Ступенька 📝 Neron Prompt (или автопромтер): заменяет текст промта."}),
                "seed_in": ("INT", {"forceInput": True,
                                    "tooltip": "Ступенька 🎲 Neron Seed: заменяет сид на ноде."}),
                "loras_in": ("NERON_LORAS", {"forceInput": True,
                                             "tooltip": "Ступенька 🎨 Neron LoRA Stack: дополнительные LoRA к модели."}),
                "seconds_in": ("FLOAT", {"forceInput": True,
                                         "tooltip": "Синхронизация времени с 🧠 Neron AutoPrompt (выход seconds): "
                                                    "заменяет длительность на ноде. Не подключён — берётся поле seconds."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def generate(self, prompt, image, seconds, mode, enhance, upscale, seed, save_latents=True, motion_fix=True,
                 aspect=ASPECT_PHOTO, prompt_in=None, seed_in=None, loras_in=None, seconds_in=None, unique_id=None):
        t0 = time.time()
        report = []
        node_id = "" if unique_id is None else str(unique_id)
        prompt = str(prompt or "").strip()
        if prompt_in is not None and str(prompt_in).strip():
            prompt = str(prompt_in).strip()
        if seed_in is not None:
            try:
                seed = int(seed_in)
            except Exception:
                pass
        if seconds_in is not None:
            try:
                seconds = float(seconds_in)
            except Exception:
                pass
        if not prompt:
            raise FriendlyError(f"{TAG} Напиши промпт — что происходит в ролике. Например: «девушка плавно танцует, "
                                f"улыбается, поворачивается к камере, мягкий студийный свет».")
        if image is None:
            raise FriendlyError(f"{TAG} Подключи стартовое фото к входу image — с него начинается ролик и с него "
                                f"берётся внешность героя.")
        sec = max(MIN_SECONDS, min(MAX_SECONDS, float(seconds)))
        total_frames = max(1, int(round(sec * FPS)))
        ih, iw = int(image.shape[1]), int(image.shape[2])
        w, h, aspect_label = _canvas_aspect(iw, ih, aspect)
        B, n_blocks = plan_blocks(total_frames)
        steps = int(MODES.get(str(mode), 8))
        realism, q_loras = _enhance_plan(enhance)
        seed = int(seed)

        # всё нужное — докачивается само (без токенов)
        need = list(installer.H3_FILES) + [installer.TAEH3_FILE]
        if realism:
            need.append(installer.REALISM_LORA)
        if q_loras and any(n == installer.ENHANCER_LORA for n, _ in q_loras):
            need.append(installer.ENHANCER_LORA)
        if str(upscale).startswith("🤖"):
            need += [installer.RELAY_UNET, installer.RELAY_VAE]
        mf_lib = bool(motion_fix) and motion_fix_available()
        if motion_fix and not mf_lib:
            report.append("Motion Fix: пакет Minimax-H3-Temporal-Latent-Upscaler не установлен — пропускаю")
            log.warning("%s Motion Fix: нет пакета %s — пропускаю", TAG, installer.TEMPORAL_PACK)
        if mf_lib:
            need += [installer.TEMPORAL_FILE, installer.SOL_VAE]
        _status(node_id, "Проверяю модели (недостающее скачается само)…", 0.0, "Модели")
        try:
            installer.ensure(list(dict.fromkeys(need)))
        except Exception as e:
            raise FriendlyError(f"{TAG} Не удалось получить модели: {e}")
        unet_file = _find("diffusion_models", installer.H3_FILES[0])
        clip_file = _find("text_encoders", installer.H3_FILES[1])
        vae_v_file = _find("vae", installer.H3_FILES[2])
        vae_a_file = _find("vae", installer.H3_FILES[3])
        lora_file = _find("loras", installer.H3_FILES[4])

        report.append(f"Формат {aspect_label} → кадр {w}×{h} (фото {iw}×{ih}) · {total_frames} кадров ({sec:g} с) · блоков "
                      f"{n_blocks} × {B} кадров ({B / FPS:.2f} с, перехлёст {SEAM} кадров) · {steps} шагов · seed {seed}")
        report.append("Качество: " + ", ".join(f"{n.replace('.safetensors', '')} ×{s:g}" for n, s in q_loras)
                      if q_loras else "Качество: без LoRA")
        for line in report:
            log.info("%s %s", TAG, line)
        _status(node_id, report[-1], 0.01, "Старт")
        free_memory("перед стартом")

        # ---- 1. ТЕКСТ И ЛАТЕНТЫ ВСЕХ БЛОКОВ (CLIP + видео-VAE → условия → выгрузка) ----
        ts = time.time()
        _status(node_id, "Кодирую текст и стартовый кадр…", 0.02, "Текст")
        clip = _node("CLIPLoader", clip_name=clip_file, type=CLIP_TYPE, device="default")[0]
        vae_video = _node("VAELoader", vae_name=vae_v_file)[0]
        conds = []
        for k in range(n_blocks):
            p = _prompt_for(k, prompt, realism)
            enc = _node("MiniMaxH3ReferenceToVideo", clip=clip, vae=vae_video, prompt=p, width=w, height=h,
                        length=B, ref_image_size="match", ref_images={"ref_image_0": image[:1]})
            positive, latent = enc[0], enc[1]
            if k == 0:
                positive = _node("MiniMaxH3AddGuide", positive=positive, latent=latent, frame_idx=0,
                                 vae=vae_video, image=image[:1])[0]
            conds.append((positive, latent))
            del positive, latent, enc
        clip = vae_video = None
        free_memory("после кодирования текста")
        report.append(f"Текст и латенты: {time.time() - ts:.1f} с")
        log.info("%s %s", TAG, report[-1])

        # ---- 2. МОДЕЛЬ + LoRA (один раз на весь ролик) ----
        ts = time.time()
        _status(node_id, "Загружаю модель и LoRA качества…", 0.05, "Модель")
        unet = _node("UNETLoader", unet_name=unet_file, weight_dtype="default")[0]
        model = _node("LoraLoaderModelOnly", model=unet, lora_name=lora_file, strength_model=1.0)[0]
        for qname, qstr in q_loras:
            qfile = _find("loras", qname)
            model = _node("LoraLoaderModelOnly", model=model, lora_name=qfile, strength_model=float(qstr))[0]
        # ступенька Neron LoRA Stack (доп. LoRA сверху)
        extra_loras = []
        for item in (loras_in or []):
            try:
                lname, lstr = item[0], float(item[1])
            except Exception:
                continue
            lname = str(lname or "").replace("\\", "/")
            if not lname or lname == "none" or lstr <= 0:
                continue
            try:
                lfile = _find("loras", lname)
                model = _node("LoraLoaderModelOnly", model=model, lora_name=lfile, strength_model=lstr)[0]
                extra_loras.append(f"{os.path.basename(lname)} ×{lstr:g}")
            except Exception as e:
                log.warning("%s LoRA из стека %s не применена: %s", TAG, lname, e)
                report.append(f"LoRA {lname}: не применена ({type(e).__name__})")
        if extra_loras:
            report.append("LoRA из пульта: " + ", ".join(extra_loras))
        model = _node("MiniMaxH3SigmaShift", model=model, shift_video=SHIFT_VIDEO, shift_audio=SHIFT_AUDIO)[0]
        try:
            model = _node("ModelAttentionBackend", model=model, attention="comfy kitchen attention")[0]
        except Exception as e:
            log.warning("%s внимание comfy kitchen недоступно (%s) — обычное", TAG, e)
        report.append(f"Модель и LoRA: {time.time() - ts:.1f} с")

        # ---- 3. БЛОКИ ПО ЦЕПОЧКЕ ----
        chunks = []
        full_audio = None
        prev_video = prev_audio = None
        last = None
        tae_vae = None
        latent_dir = None
        latent_files = []
        if save_latents:
            try:
                import folder_paths
                latent_dir = os.path.join(folder_paths.get_output_directory(), "Neron_Cinema", "latents")
                os.makedirs(latent_dir, exist_ok=True)
            except Exception as e:
                log.warning("%s папка латентов: %s", TAG, e)
                latent_dir = None

        for k in range(n_blocks):
            tb = time.time()
            label = f"Блок {k + 1}/{n_blocks}"
            positive, latent = conds[k]
            conds[k] = None
            if k > 0:
                # прикрепить хвост прошлого блока (22 кадра + их звук)
                vae = _node("VAELoader", vae_name=vae_v_file)[0]
                kw = {"positive": positive, "latent": latent, "frame_idx": 0, "vae": vae,
                      "image": prev_video[-SEAM:].float()}
                if prev_audio is not None:
                    n_prev = int(prev_video.shape[0])
                    kw["audio"] = audio_slice(prev_audio, (n_prev - SEAM) / float(FPS), n_prev / float(FPS))
                    kw["audio_vae"] = _node("VAELoader", vae_name=vae_a_file)[0]
                positive = _node("MiniMaxH3AddGuide", **kw)[0]
                del vae, kw
                free_memory(f"{label}: хвост прикреплён")
            base_prog = 0.08 + 0.72 * (k / float(n_blocks))
            span_prog = 0.72 / float(n_blocks)
            _status(node_id, f"{label}: генерация, {steps} шагов…", base_prog, label)
            # сразу сообщаем плееру новый блок и шаг 0/8 — чтобы на экране не висела мета прошлого блока
            _send_preview(node_id, "step", [], fps=FPS,
                          meta={"width": w, "height": h, "seconds": B / float(FPS), "fps": FPS},
                          step=0, total=steps, block=k + 1, blocks=n_blocks, progress=base_prog)
            if tae_vae is None:
                try:
                    tae_vae = _get_tae()
                except Exception as e:
                    log.warning("%s TAEH3 недоступен: %s", TAG, e)
            cb = _live_callback(node_id, tae_vae, every_n=2, max_lat=7, info={
                "width": w, "height": h, "block": k + 1, "blocks": n_blocks, "steps": steps,
                "base": base_prog, "span": span_prog, "seconds": B / float(FPS),
            }) if tae_vae is not None else None
            ts = time.time()
            out = _sample(model, positive, latent, seed + k, steps, callback=cb)
            t_samp = time.time() - ts
            report.append(f"{label}: сэмплинг {t_samp:.1f} с")
            log.info("%s %s", TAG, report[-1])

            # сохраняем латент Pass-1 (обычный H3-латент — его крутит H3 Latent Player)
            out_pass1 = out
            if latent_dir is not None:
                try:
                    stamp = time.strftime("%Y%m%d_%H%M%S")
                    fn = f"cinema_s{seed}_{stamp}_b{k + 1}.h3latent"
                    _save_latent_file(out_pass1, os.path.join(latent_dir, fn))
                    latent_files.append(fn)
                except Exception as e:
                    log.warning("%s сохранить латент блока %d: %s", TAG, k + 1, e)

            # ---- Motion Fix: временная чистка быстрых блоков (латентно) ----
            motion_used = False
            hold_map = ""
            sol_file = None
            if mf_lib:
                _status(node_id, f"{label}: Motion Fix (быстрое движение)…",
                        0.08 + 0.72 * ((k + 1) / float(n_blocks)) - 0.05, label)
                try:
                    sol_file = _find("vae", installer.SOL_VAE)
                    ts_mf = time.time()
                    out_mf, expanded, hold_map, mnote = _motion_fix_block(out_pass1, positive, model, seed + k, B,
                                                                           report)
                    if expanded > B and hold_map:
                        motion_used = True
                        out = out_mf
                    report.append(f"{label}: {mnote}")
                    log.info("%s %s: %s (%.1f с)", TAG, label, mnote, time.time() - ts_mf)
                except Exception as e:
                    log.warning("%s Motion Fix на блоке %d не сработал: %s: %s", TAG, k + 1, type(e).__name__, e)
                    report.append(f"{label}: Motion Fix не сработал ({type(e).__name__}: {e}) — обычный проход")
                    free_memory("после ошибки Motion Fix")
                    motion_used = False
            del positive, latent
            free_memory(f"{label}: модель в оперативку")

            _status(node_id, f"{label}: раскодировка…", 0.08 + 0.72 * ((k + 1) / float(n_blocks)) - 0.04, label)
            if motion_used:
                try:
                    video = _motion_decode(out, hold_map, sol_file).cpu()
                    how = f"Motion Fix + Sol-VAE, {int(video.shape[0])} кадров"
                except Exception as e:
                    log.warning("%s Temporal-декод не сработал (%s) — Motion Fix откатан на Pass-1", TAG, e)
                    report.append(f"{label}: декод Motion Fix не сработал ({type(e).__name__}) — откат на Pass-1")
                    motion_used = False
                    out = out_pass1
            if not motion_used:
                vae = _node("VAELoader", vae_name=vae_v_file)[0]
                video, how = _decode_video(out, vae)
                if video.dim() == 5:
                    video = video.reshape(-1, *video.shape[-3:])
                video = video.cpu()
                del vae
                free_memory(f"{label}: видео-VAE выгружен")
            else:
                free_memory(f"{label}: видео-VAE (Sol) выгружен")
            avae = _node("VAELoader", vae_name=vae_a_file)[0]
            try:
                audio = _node("VAEDecodeAudio", samples=out_pass1, vae=avae)[0]
            except Exception as e:
                if not isinstance(e, (OOM_EXC, torch.cuda.OutOfMemoryError)):
                    raise
                free_memory("звук: повтор")
                audio = _node("VAEDecodeAudio", samples=out_pass1, vae=avae)[0]
            audio = {"waveform": audio["waveform"].cpu(), "sample_rate": int(audio["sample_rate"])}
            del avae
            free_memory(f"{label}: аудио-VAE выгружен")

            if k > 0 and prev_video is not None and int(video.shape[0]) >= SEAM and SEAM >= 5:
                try:
                    drift = match_colors(video, prev_video[-SEAM:], video[:SEAM], COLOR_MATCH)
                    if drift >= 0.01:
                        report.append(f"{label}: цвет подтянут к прошлому (сдвиг {drift * 100:.0f} %)")
                except Exception as e:
                    log.warning("%s color match: %s", TAG, e)

            if k == 0:
                chunks.append(video.half())
                full_audio = audio
            else:
                chunks.append(video[SEAM:].half())
                full_audio = audio_join(full_audio, audio, SEAM / float(FPS))
            prev_video, prev_audio = video, audio

            # превью готового блока (сразу видно, что получилось)
            try:
                urls, used, total = _frames_to_jpegs(video, max_res=420, quality=78, max_frames=16)
                _send_preview(node_id, "block", urls, fps=FPS * used / max(1, total),
                              meta={"width": int(video.shape[2]), "height": int(video.shape[1]),
                                    "frames_source": total, "frames_preview": used,
                                    "seconds": total / FPS, "fps": FPS},
                              block=k + 1, blocks=n_blocks)
            except Exception as e:
                log.warning("%s превью блока: %s", TAG, e)
            report.append(f"{label}: {time.time() - tb:.0f} с всего ({how})")
            _status(node_id, f"{label} готов за {time.time() - tb:.0f} с", 0.08 + 0.72 * ((k + 1) / float(n_blocks)), label)
            del out, video, audio

        model = unet = None
        free_memory("всё выгружено")
        try:
            del prev_video, prev_audio, tae_vae
        except Exception:
            pass

        # ---- 4. СКЛЕЙКА ----
        _status(node_id, "Склеиваю блоки…", 0.81, "Склейка")
        video = torch.cat([c.float() for c in chunks], dim=0)
        del chunks
        if int(video.shape[0]) > total_frames:
            video = video[:total_frames]
        sr = int(full_audio["sample_rate"])
        want = int(round(int(video.shape[0]) / float(FPS) * sr))
        full_audio = {"waveform": full_audio["waveform"][..., :want].contiguous().float(), "sample_rate": sr}
        last = video[-1:].clone()
        n = int(video.shape[0])
        report.append(f"Собрано: {n} кадров ({n / FPS:.2f} с) за {time.time() - t0:.1f} с")

        # ---- 5. ПРЕВЬЮ-ПЛЕЕР (маленький mp4 из 768p-кадров) ----
        preview_url = None
        try:
            import folder_paths
            prev_dir = os.path.join(folder_paths.get_output_directory(), "Neron_Cinema", "previews")
            os.makedirs(prev_dir, exist_ok=True)
            fn = f"cinema_{node_id or 'node'}_{int(time.time())}.mp4"
            _write_preview_mp4(video, FPS, os.path.join(prev_dir, fn), out_w=480)
            preview_url = f"/view?filename={fn}&subfolder=Neron_Cinema/previews&type=output&t={int(time.time())}"
        except Exception as e:
            log.warning("%s превью-mp4: %s", TAG, e)

        # ---- 6. АПСКЕЙЛ ----
        video_out = video
        if str(upscale).startswith("🤖"):
            _status(node_id, "Апскейл 2K: RelayVSR ×2…", 0.84, "Апскейл")
            try:
                video_out = _relay_upscale(video, report)
            except Exception as e:
                log.warning("%s RelayVSR не сработал (%s) — откат на Ланцош", TAG, e)
                report.append(f"RelayVSR не сработал ({type(e).__name__}: {e}) — Ланцош ×2")
                free_memory("после ошибки RelayVSR")
                video_out = _node("ImageScaleBy", image=video, upscale_method="lanczos", scale_by=2.0)[0]
        elif str(upscale).startswith("🔢"):
            _status(node_id, "Апскейл: Ланцош ×2…", 0.84, "Апскейл")
            video_out = _node("ImageScaleBy", image=video, upscale_method="lanczos", scale_by=2.0)[0]
        last_out = video_out[-1:].clone()

        report.append(f"Готово за {time.time() - t0:.1f} с · выход {int(video_out.shape[2])}×{int(video_out.shape[1])}")
        for line in report:
            log.info("%s %s", TAG, line)
        meta = {"width": int(video_out.shape[2]), "height": int(video_out.shape[1]), "frames": n,
                "seconds": n / float(FPS), "fps": FPS, "steps": steps, "blocks": n_blocks,
                "block_frames": B, "seed": seed, "aspect": aspect_label, "latents": latent_files,
                "elapsed": round(time.time() - t0, 1)}
        if preview_url:
            _send_preview(node_id, "final", [], fps=FPS, meta=meta, video_url=preview_url)
        _status(node_id, f"✅ Готово за {time.time() - t0:.1f} с · {meta['width']}×{meta['height']} · {n / FPS:.1f} с",
                1.0, "Готово")
        return (video_out, full_audio, last_out, n, float(sec))


def _sample(model, positive, latent, seed, steps, callback=None):
    """Сэмплинг как SamplerCustomAdvanced, но со своим callback (живое превью на ноде)."""
    import comfy.sample
    import comfy.utils
    import comfy.model_management as mm
    sampler = _node("KSamplerSelect", sampler_name="res_multistep")[0]
    noise = _node("RandomNoise", noise_seed=int(seed))[0]
    sigmas = _node("BasicScheduler", model=model, scheduler="simple", steps=int(steps), denoise=1.0)[0]
    guider = _node("BasicGuider", model=model, conditioning=positive)[0]
    latent2 = latent.copy()
    latent_image = latent2["samples"]
    latent_image = comfy.sample.fix_empty_latent_channels(guider.model_patcher, latent_image,
                                                          latent2.get("downscale_ratio_spacial"),
                                                          latent2.get("downscale_ratio_temporal"))
    latent2["samples"] = latent_image
    noise_mask = latent2.get("noise_mask")
    try:
        disable_pbar = not comfy.utils.PROGRESS_BAR_ENABLED
    except Exception:
        disable_pbar = True
    samples = guider.sample(noise.generate_noise(latent2), latent_image, sampler, sigmas,
                            denoise_mask=noise_mask, callback=callback, disable_pbar=disable_pbar,
                            seed=noise.seed)
    samples = samples.to(mm.intermediate_device())
    out = latent2.copy()
    out.pop("downscale_ratio_spacial", None)
    out.pop("downscale_ratio_temporal", None)
    out["samples"] = samples
    return out


# ---------------- нода-плеер латентов ----------------

class NeronH3LatentPlayer:
    CATEGORY = "Neron/H3"
    FUNCTION = "play"
    RETURN_TYPES = ("LATENT",)
    RETURN_NAMES = ("latent",)

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "latent_file": ("STRING", {"default": "", "multiline": False,
                                           "tooltip": "Имя .h3latent из папки ComfyUI/input (или полный путь, или "
                                                      "файл из output/Neron_Cinema/latents). Можно выбрать кнопкой "
                                                      "«📂 Открыть .h3latent» прямо на ноде — без запуска графа."}),
                "preview_fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 60.0, "step": 1.0}),
                "max_resolution": ("INT", {"default": 640, "min": 128, "max": 1344, "step": 16}),
                "jpeg_quality": ("INT", {"default": 82, "min": 40, "max": 95, "step": 1}),
            },
            "optional": {
                "latent": ("LATENT", {"tooltip": "Латент (например, denoised_output из сэмплера). Если подключён — "
                                                 "берётся он, файл не читается."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def play(self, latent_file="", preview_fps=24.0, max_resolution=640, jpeg_quality=82, latent=None,
             unique_id=None):
        node_id = "" if unique_id is None else str(unique_id)
        if latent is None:
            path = _resolve_latent_file(latent_file)
            if not path:
                raise FriendlyError(f"{TAG} Укажи файл .h3latent (кнопка «📂 Открыть .h3latent» на ноде) или "
                                    f"подключи вход latent.")
            latent = _load_latent_file(path)
        try:
            urls, eff_fps, meta = _decode_latent_preview(latent, fps=float(preview_fps),
                                                        max_res=int(max_resolution), quality=int(jpeg_quality))
            _send_preview(node_id, "player", urls, fps=eff_fps, meta=meta, file=str(latent_file or ""))
        except Exception as e:
            log.warning("%s плеер: %s", TAG, e)
        return (latent,)


NODE_CLASS_MAPPINGS = {"NeronH3Cinema": NeronH3Cinema, "NeronH3LatentPlayer": NeronH3LatentPlayer}
NODE_DISPLAY_NAME_MAPPINGS = {
    "NeronH3Cinema": "🎬 Neron H3 Cinema — кино-движок (H3, блоки, превью, 2K)",
    "NeronH3LatentPlayer": "🎞 H3 Latent Player — плеер латентов (.h3latent)",
}

try:
    _upload_and_route()
except Exception as _e:
    log.warning("%s маршруты плеера: %s", TAG, _e)
