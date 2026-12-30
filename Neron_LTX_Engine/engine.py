# -*- coding: utf-8 -*-
"""Движок LTX 2.5: схема из процесса Neron «LTX 2.5 Pure 2K/3K», собранная в одну ноду.

Порядок (в памяти только то, что нужно этапу):
  1. Подготовка кадров: по желанию апскейл модели входа + резкость (как в процессе Neron).
  2. Текст: энкодер Gemma → условия → энкодер выгружается.
  3. Заготовка: пустое видео 8·n+1 кадров + звук; первый кадр вписывается в начало,
     промежуточные и последний — ключевыми кадрами (LTXVAddGuide) на свои места.
  4. Генерация, проход 1: 8 шагов distilled (CFG 1, euler_ancestral, сигмы Lightricks).
  5. Качество, проход 2: первый кадр вписывается заново на полной силе и ролик дочищается
     (сигмы второго этапа Lightricks 0.85 → 0) — так в процессе Neron.
  6. Раскодировка: по возможности вся длительность одной плиткой по времени (без временных швов),
     не влезло — плитки мельче; звук отдельно.
  7. Резкость выхода + плавность ×2 (RIFE, встроенная нода ComfyUI) → готовое видео со звуком.

Длинный ролик («Кусками»): ролик делится на куски по ~5 с (121 кадр). Каждый следующий кусок
стартует с хвоста прошлого: закрепляем на один латент МЕНЬШЕ перекрытия (pin = over − 8 кадров,
сила 1.0), чтобы «латентный удар» LTX (первый сгенерированный латент после закреплённого начала
бывает пересвечен/с хромой) попал в последний латент перекрытия; все over кадров перекрытия
отбрасываются, прошлый кусок продолжается со следующего чистого латента. Стык выравнивается по тону
(низкочастотная поправка с затуханием ~1 с) и мягким входом ~1/6 с (без ступеньки между блоками).
Звук — с коротким кроссфейдом на стыке. Затем общая резкость, RIFE и сборка. Длина итога складывается из кусков
и перекрытий. Промпт с тайм-маркерами («During the first two seconds…») режется по окну куска
(_chunk_prompt), куски 2+ получают фразу-продолжение «не повторять прошлое».

Все шаги — встроенные ноды ComfyUI, без чужих паков.
"""
import gc
import logging
import re
import time

import torch

from . import sizing

log = logging.getLogger("Neron.LTX.Engine")
TAG = "[LTX Engine]"

# Сигмы быстрой (distilled) LTX 2.5 — из официальных шаблонов Lightricks (8 шагов, затем 3 шага дочистки).
SIGMAS_PASS1 = "1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0"
SIGMAS_PASS2 = "0.85, 0.7250, 0.4219, 0.0"
SAMPLER = "euler_ancestral"
CFG = 1.0                    # distilled работает при CFG 1 (карточка модели)
CLIP_TYPE = "ltxv"

UNET_NAME = "ltx-2.5-22b-distilled-transformer-comfy-int8-convrot.safetensors"
CLIP_NAME = "gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors"
VAE_VIDEO_NAME = "ltx-2.5-video-vae-bf16.safetensors"
VAE_AUDIO_NAME = "ltx-2.5-audio-vae-bf16.safetensors"
INTERP_NAME = "rife_v4.26.safetensors"
UPSCALE_HINT = "swin2sr"     # апскейл входа из процесса Neron — подхватывается сам, если лежит в upscale_models

MODES = ["Качество / Quality", "Быстро / Fast"]

# Длинный ролик: один проход (как было) или цепочка кусков.
CHAIN_SINGLE = "Один проход / Single pass"
CHAIN_CHUNKS = "Кусками / Chunk chain"
LONG_MODES = [CHAIN_SINGLE, CHAIN_CHUNKS]

# «Латентный удар» LTX в начале генерации: первый сгенерированный латент (8 пиксельных кадров) бывает
# пересвечен/с хромой. Латент 0 = 1 кадр, латенты 1,2,… = по 8 кадров. Чтобы удар не попал в ролик,
# первые кадры (кадр 0 + первый сгенерированный латент) отбрасываются: старт с кадра HEAD_TRIM = 9.
# Для этого кусок генерируется длиннее на HEAD_EXTRA = 16 кадров (следующая допустимая длина 8·n+1).
HEAD_TRIM = 9
HEAD_EXTRA = 16

# --- Максимальное качество: финальная дочистка деталей (Refine Details IC-LoRA, LTX 2.5) ---
REFINE_LORA = "ltx-2.5-22b-ic-lora-refine-details-1.0.safetensors"
REFINE_POS = ("sharp photographic detail, crisp natural texture, fine surface detail, clean edges, "
              "natural film grain, high resolution footage")
REFINE_NEG = "blurry, soft, plastic, smeared detail, oversharpened halos, warped faces"
STG_DEFAULT_BLOCKS = "29"
SPATIAL_UPSCALER = "ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors"

# Замок лица: привязка личности к фото-референсу (вход identity_ref).
# MSR V2 — нативная LoRA LTX 2.5 (референс-фото как чистые видео-токены в self-attention: лицо + одежда).
# Best-Face-ID + Reinforcer — LoRA 2.3 + нода Reinforcer (авто-кроп лица, RoPE source-phase, i2v-safe, мягкая маска).
FACE_OFF = "— выкл / off —"
FACE_MSR = "🧬 Licon MSR V2 (натив для LTX 2.5)"
FACE_BEST = "🧬 Best-Face-ID + Reinforcer"
FACE_MODES = [FACE_MSR, FACE_BEST, FACE_OFF]
FACE_LABELS = {FACE_MSR: "Licon MSR V2 (LTX 2.5)", FACE_BEST: "Best-Face-ID + Reinforcer"}
FACE_LORA = "Best_FaceID_v1.0_LoRA.safetensors"     # models/loras (Alissonerdx/LTX-Best-Face-ID)
MSR_LORA = "LTX-2.5-Licon-MSR-V2.safetensors"       # models/loras (LiconStudio/LTX-2.5-Multiple-Subject-Reference)

REQUIRED_NODES = ["EmptyLTXVLatentVideo", "LTXVImgToVideoInplace", "LTXVAddGuide", "LTXVCropGuides",
                  "LTXVConditioning", "LTXVEmptyLatentAudio", "LTXVConcatAVLatent", "LTXVSeparateAVLatent",
                  "LTXVAudioVAEDecode", "ManualSigmas", "CFGGuider", "KSamplerSelect", "RandomNoise",
                  "SamplerCustomAdvanced", "CLIPLoader", "CLIPTextEncode", "UNETLoader", "VAELoader",
                  "VAEDecodeTiled", "CreateVideo"]


class FriendlyError(RuntimeError):
    """Ошибка, которую человек поймёт: что случилось и что сделать, на двух языках."""


# ---------------- служебное ----------------

def send(stage, i=0, total=0):
    try:
        from server import PromptServer
        PromptServer.instance.send_sync("neron_ltx.progress", {"stage": stage, "i": int(i), "total": int(total)})
    except Exception:
        pass


def free(reason=""):
    if reason:
        log.info("%s Память: %s", TAG, reason)
    try:
        import comfy.model_management as mm
        mm.unload_all_models()
        mm.soft_empty_cache()
    except Exception as e:
        log.warning("%s выгрузка: %s", TAG, e)
    gc.collect()
    if torch.cuda.is_available():
        try:
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
        except Exception:
            pass


def _join_audio_trim(prev, nxt, skip_frames, fps, xfade_sec=0.03):
    """Звук для «обрезанной» склейки кусков: берём nxt без первых skip_frames кадров (его перекрытие,
    которое мы отбрасываем) и приклеиваем к prev с коротким equal-power кроссфейдом на стыке."""
    sr = int(prev["sample_rate"])
    a, b = prev["waveform"], nxt["waveform"]
    if int(nxt["sample_rate"]) != sr or a.shape[:-1] != b.shape[:-1]:
        return {"waveform": torch.cat([a, b], dim=-1), "sample_rate": sr}
    skip = int(round(skip_frames * sr / float(fps)))
    skip = max(0, min(skip, max(0, int(b.shape[-1]) - 1)))
    b = b[..., skip:]
    c = min(int(round(xfade_sec * sr)), int(a.shape[-1]), int(b.shape[-1]))
    if c < 2:
        return {"waveform": torch.cat([a, b], dim=-1), "sample_rate": sr}
    t = torch.linspace(0.0, 1.0, c, dtype=a.dtype, device=a.device)
    wa = torch.sqrt(1.0 - t).view(1, 1, c)
    wb = torch.sqrt(t).view(1, 1, c)
    mixed = a[..., -c:] * wa + b[..., :c] * wb
    return {"waveform": torch.cat([a[..., :-c], mixed, b[..., c:]], dim=-1), "sample_rate": sr}


def _audio_slice(a, skip_frames, fps, keep_frames=None):
    """Отрезать у звука начало (skip_frames кадров видео) и при желании ограничить длину keep_frames."""
    sr = int(a["sample_rate"])
    wf = a["waveform"]
    skip = int(round(int(skip_frames) * sr / float(fps)))
    skip = max(0, min(skip, max(0, int(wf.shape[-1]) - 1)))
    wf = wf[..., skip:]
    if keep_frames is not None:
        keep = int(round(int(keep_frames) * sr / float(fps)))
        if 0 < keep < int(wf.shape[-1]):
            wf = wf[..., :keep]
    return {"waveform": wf.contiguous(), "sample_rate": sr}


def _gpu_free_raw():
    """Сколько видеопамяти реально свободно на видеокарте (с учётом чужих процессов: llama-server, браузер…)."""
    try:
        if torch.cuda.is_available():
            free_bytes, _total = torch.cuda.mem_get_info()
            return int(free_bytes)
    except Exception:
        pass
    return None


def _cuda_free_bytes():
    """Свободно + кэш PyTorch (reserved − active), который можно переиспользовать. Оценка самого ComfyUI."""
    try:
        if torch.cuda.is_available():
            try:
                import comfy.model_management as mm
                return int(mm.get_free_memory())
            except Exception:
                pass
            free_bytes, _total = torch.cuda.mem_get_info()
            stats = torch.cuda.memory_stats()
            free_bytes += max(0, int(stats.get("reserved_bytes.all.current", 0))
                              - int(stats.get("active_bytes.all.current", 0)))
            return int(free_bytes)
    except Exception:
        pass
    return None


def _interrupt_check():
    """Прервать работу, если пользователь нажал Stop (проверяем между плитками/этапами)."""
    try:
        import comfy.model_management as mm
        if getattr(mm, "interrupt_processing", False):
            raise mm.InterruptProcessingException()
    except AttributeError:
        pass


def _release_llm_vram(report):
    """Остановить llama-server автопромптера, если он ещё держит видеопамять.

    Автопромптер по умолчанию выгружает LLM сразу после ответа (unload_after), но старый процесс или
    сохранённый процесс с выключенной галочкой могут оставить сервер работать: GPU-llama-server держит
    ~6–7 ГБ VRAM, и раскодировке/генерации LTX не хватает памяти (декодер может «ползти» минутами).
    Освобождаем заранее; следующий промпт поднимет сервер сам (~5 с).
    """
    try:
        import psutil
    except Exception:
        return
    killed = []
    for p in psutil.process_iter(["name", "exe"]):
        try:
            nm = (p.info.get("name") or "").lower()
            exe = (p.info.get("exe") or "")
            if nm.startswith("llama-server") and ("autoprompter" in exe.lower() or "neron" in exe.lower()):
                p.terminate()
                killed.append(p)
        except Exception:
            pass
    if not killed:
        return
    try:
        _gone, alive = psutil.wait_procs(killed, timeout=5)
        for p in alive:
            try:
                p.kill()
            except Exception:
                pass
    except Exception:
        pass
    report.append("Видеопамять: остановлен llama-server автопромптера (держал ~6–7 ГБ VRAM) — "
                  "следующий промпт поднимет его сам")


def node(class_name, **kw):
    """Вызов встроенной ноды ComfyUI по имени (как в Neron H3 Engine)."""
    import nodes as comfy_nodes
    cls = comfy_nodes.NODE_CLASS_MAPPINGS.get(class_name)
    if cls is None:
        raise FriendlyError(f"{TAG} В твоём ComfyUI нет встроенной ноды «{class_name}». Обнови ComfyUI до свежей "
                            f"версии и перезапусти.\n\nEN: Your ComfyUI has no built-in node «{class_name}». "
                            f"Update ComfyUI and restart.")
    r = getattr(cls(), cls.FUNCTION)(**kw)
    if hasattr(r, "args") and not isinstance(r, (tuple, list)):     # новые ноды ComfyUI отдают NodeOutput
        r = tuple(r.args)
    elif isinstance(r, dict) and "result" in r:
        r = tuple(r["result"])
    return r


def has_node(class_name):
    try:
        import nodes as comfy_nodes
        return class_name in comfy_nodes.NODE_CLASS_MAPPINGS
    except Exception:
        return False


def missing_core_nodes():
    return [n for n in REQUIRED_NODES if not has_node(n)]


def find_file(kind, name):
    try:
        import folder_paths
        for f in folder_paths.get_filename_list(kind):
            if f.replace("\\", "/").split("/")[-1] == name or f == name:
                return f
    except Exception:
        pass
    return None


def is_oom(e):
    try:
        import comfy.model_management as mm
        if mm.is_oom(e):
            return True
    except Exception:
        pass
    return isinstance(e, torch.cuda.OutOfMemoryError) or "out of memory" in str(e).lower()


def looks_like_wrong_model(e):
    s = str(e).lower()
    return any(k in s for k in ("size mismatch", "error(s) in loading state_dict", "unexpected key",
                                "missing key", "shape", "could not detect model type"))


def system_memory():
    vram = ram = None
    if torch.cuda.is_available():
        try:
            vram = torch.cuda.get_device_properties(0).total_memory / 1024 ** 3
        except Exception:
            pass
    try:
        import psutil
        ram = psutil.virtual_memory().total / 1024 ** 3
    except Exception:
        pass
    return vram, ram


def _lora(model, name, strength):
    import comfy.sd
    import comfy.utils
    import folder_paths
    path = folder_paths.get_full_path_or_raise("loras", name)
    try:
        data, meta = comfy.utils.load_torch_file(path, safe_load=True, return_metadata=True)
    except TypeError:
        data, meta = comfy.utils.load_torch_file(path, safe_load=True), None
    try:
        patched, _ = comfy.sd.load_lora_for_models(model, None, data, strength, 0.0, lora_metadata=meta)
    except TypeError:
        patched, _ = comfy.sd.load_lora_for_models(model, None, data, strength, 0.0)
    del data
    return patched


def sharpen(images, strength, chunk=16):
    """Резкость как GLSL-шейдер в процессе Neron: центр·4 − соседи, добавить с силой strength."""
    if not strength or strength <= 0 or images is None:
        return images
    out = []
    for s in range(0, images.shape[0], chunk):
        x = images[s:s + chunk].movedim(-1, 1)                    # B,C,H,W
        p = torch.nn.functional.pad(x, (1, 1, 1, 1), mode="replicate")
        c = p[:, :, 1:-1, 1:-1]
        edges = c * 4 - p[:, :, :-2, 1:-1] - p[:, :, 2:, 1:-1] - p[:, :, 1:-1, :-2] - p[:, :, 1:-1, 2:]
        out.append((c + edges * float(strength)).clamp(0.0, 1.0).movedim(1, -1))
    return torch.cat(out, dim=0)


# ---------------- раскодировка ----------------

# Раскодировка видео без временных швов и с оглядкой на реально свободную видеопамять.
# Раньше VAEDecodeTiled резал время плитками по 64 кадра с перекрытием 8 (шаг 56 кадров = 2.33 с при
# 24 к/с): на каждом стыке картинка на пару кадров «расплывалась» (замерено на 10-секундном ролике:
# всплески на 2.35, 4.67, 7.0, 9.33 с). Теперь сначала пробуем раскодировать всю длительность одной
# плиткой по времени (швы только пространственные, с перекрытием 64 px), затем мельчим пространство
# (384, 256), и только в крайнем случае режем время крупными плитками с большим перекрытием.
#
# ВАЖНО (21.12, вечер): если свободной VRAM меньше, чем нужно плитке (например, рядом висит llama-server
# автопромптера и держит ~6–7 ГБ), Windows не падает с OOM, а уводит память в системный файл подкачки —
# плитка «считается» минутами при 99% загрузки GPU. Поэтому ДО запуска сверяем оценку памяти плитки со
# свободной VRAM (torch.cuda.mem_get_info) и пропускаем то, что не влезает, без запуска.
DECODE_ATTEMPTS = [
    # (плитка по кадру, px; плитка по времени в латент-кадрах: None = вся длина; перекрытие по времени в латент-кадрах)
    (512, None, 0),
    (384, None, 0),
    (256, None, 0),
    (512, 17, 4),
    (384, 17, 4),
    (256, 13, 4),
    (512, 13, 3),
    (384, 13, 3),
    (256, 9, 2),
    (192, 9, 2),
    (192, 5, 1),
]


def _decode_attempts(lt):
    tried = []
    for tile, t_size, t_over in DECODE_ATTEMPTS:
        full = t_size is None or int(t_size) >= lt
        t_size = lt if full else int(t_size)
        t_over = 0 if full else max(1, min(int(t_over), max(1, (t_size - 1) // 2)))
        key = (tile, t_size, t_over)
        if key not in tried:
            tried.append(key)
    return tried


def _decode_fits(vae, latent, lt, comp, vdtype, tile, t_size, t_over, budget):
    """Влезет ли плитка в бюджет свободной VRAM: оценка памяти VAE ×1.2 + 1.5 ГБ (веса VAE и буферы)."""
    if budget is None:
        return True
    tx = max(1, int(round(tile / float(comp))))
    shape = (int(latent.shape[0]), int(latent.shape[1]), min(lt, int(t_size)),
             min(int(latent.shape[3]), tx), min(int(latent.shape[4]), tx))
    try:
        est = float(vae.memory_used_decode(shape, vdtype))
    except Exception:
        return True
    return est * 1.2 + 1.5e9 <= budget


def decode_video(video_latent, vae, vram_free=None):
    """Раскодировка видео плитками: сначала без временных швов; плитки, не влезающие в свободную VRAM, пропускаем.

    vram_free — сколько VRAM было свободно на старте движка (до загрузки его моделей): это память, не занятая
    чужими процессами. Внутренний кэш нашего процесса (cudaMallocAsync / DynamicVRAM) сверх этого не считаем —
    он переиспользуется самим PyTorch. Если не передано — берём текущую оценку ComfyUI.
    """
    latent = video_latent["samples"] if isinstance(video_latent, dict) else video_latent
    if getattr(latent, "is_nested", False):
        latent = latent.unbind()[0]
    lt = int(latent.shape[2])                      # латент-кадров: 1 + 8·n пиксельных кадров
    comp = int(vae.spacial_compression_decode())
    vdtype = getattr(vae, "vae_dtype", torch.bfloat16)
    free_now = int(vram_free) if vram_free is not None else _cuda_free_bytes()
    budget = None if free_now is None else max(0.0, (free_now - 0.6e9) * 0.95)

    def run_tile(tile, t_size, t_over):
        tx = max(1, int(round(tile / float(comp))))
        ov = max(1, int(round(max(32, tile // 8) / float(comp))))
        out = vae.decode_tiled(latent, tile_x=tx, tile_y=tx, overlap=ov,
                               tile_t=int(t_size), overlap_t=int(t_over))
        if out.dim() == 5:
            out = out.reshape(-1, *out.shape[-3:])
        if t_size >= lt:
            how = f"плитками {tile} (вся длина по времени — без временных швов)"
        else:
            how = f"плитками {tile}, по времени {8 * (t_size - 1) + 1} кадров (перекрытие {8 * t_over})"
        return out, how

    ran = 0
    last = None
    for tile, t_size, t_over in _decode_attempts(lt):
        _interrupt_check()
        last = (tile, t_size, t_over)
        if not _decode_fits(vae, latent, lt, comp, vdtype, tile, t_size, t_over, budget):
            log.info("%s раскодировка: пропускаю плитку %s px / %s кадров — не хватит свободной VRAM "
                     "(свободно %.1f ГБ)", TAG, tile, 8 * (t_size - 1) + 1, (free_now or 0) / 2**30)
            continue
        px_t = 8 * (t_size - 1) + 1
        if ran:
            free(f"раскодировка: плитка {tile} не влезла")
            send(f"Раскодировка: плитка {tile} px, {px_t} кадров / Tiled decode")
        ran += 1
        try:
            return run_tile(tile, t_size, t_over)
        except Exception as e:
            if not is_oom(e):
                raise
            log.warning("%s плитка %s px / %s кадров не влезла, пробую следующую", TAG, tile, px_t)
            free("после нехватки памяти на раскодировке")
            free_now = _gpu_free_raw()
            if free_now is not None:
                budget = min(budget if budget is not None else 1e30, max(0.0, (free_now - 0.6e9) * 0.95))
    # крайний случай: самая мелкая плитка без проверки бюджета (если оценка памяти VAE соврала)
    _interrupt_check()
    tile, t_size, t_over = 192, min(lt, 5), 1
    try:
        return run_tile(tile, t_size, t_over)
    except Exception as e:
        if not is_oom(e):
            raise
        raise FriendlyError(f"{TAG} Не хватило видеопамяти даже на раскодировку мелкими плитками. Закрой лишние "
                            f"программы на видеокарте, выбери ступень видеокарты пониже или уменьши длительность."
                            f"\n\nEN: Not enough VRAM even for small-tile decoding. Close other GPU apps, pick a "
                            f"lower GPU tier or shorten the clip.") from e


def first_frame(img):
    if img is None:
        return None
    return img[:1] if img.dim() == 4 else img.unsqueeze(0)


# ---------------- склейка кусков ----------------

def _seam_blur(x, sigma):
    """Низкочастотный гауссиан кадра [H,W,C] (float32) с replicate-краями (для поправки тона на стыке)."""
    if sigma <= 0:
        return x
    r = max(1, int(3.0 * sigma + 0.5))
    xs = torch.arange(-r, r + 1, dtype=x.dtype, device=x.device)
    k = torch.exp(-0.5 * (xs / float(sigma)) ** 2)
    k = k / k.sum()
    c = int(x.shape[-1])
    t = x.permute(2, 0, 1).unsqueeze(0)              # 1,C,H,W
    kh = k.view(1, 1, -1, 1).repeat(c, 1, 1, 1)
    kw = k.view(1, 1, 1, -1).repeat(c, 1, 1, 1)
    t = torch.nn.functional.conv2d(torch.nn.functional.pad(t, (0, 0, r, r), mode="replicate"), kh, groups=c)
    t = torch.nn.functional.conv2d(torch.nn.functional.pad(t, (r, r, 0, 0), mode="replicate"), kw, groups=c)
    return t[0].permute(1, 2, 0)


def _seam_fix(prev, new, fps):
    """Убрать «ступеньку» между кусками без возврата пересвета.

    prev — уже собранные кадры [T,H,W,C], new — чистые кадры нового куска [M,H,W,C] ПОСЛЕ
    отброшенного «латентного удара». Куски LTX рендерятся с чуть разным тоном (яркость/контраст/
    насыщенность — на стыке видна ступенька), поэтому:
      1) низкочастотная поправка: new += blur(prev[-1]) − blur(new[0]) с плавным затуханием за ~1 с;
      2) мягкий вход: первые k кадров (~1/6 с) подмешиваются из хвоста prev по линейной рамке —
         сглаживает разницу в деталях/резкости и лёгкий сдвиг кадра, без «призраков».
    """
    if new.numel() == 0:
        return new
    h, w = int(new.shape[1]), int(new.shape[2])
    sigma = max(8.0, min(h, w) / 36.0)
    d = _seam_blur(prev[-1], sigma) - _seam_blur(new[0], sigma)
    # Общий сдвиг тона (среднее по кадру) снимаем полностью, локальные отклонения (свет/виньетка) —
    # не больше ±0.05 на канал: если поза/кадр чуть разошлись, поправка не нарисует цветной ореол.
    d_mean = d.mean(dim=(0, 1), keepdim=True)
    d = d_mean + (d - d_mean).clamp(-0.05, 0.05)
    fade = max(2, int(round(fps)))                    # ~1 с
    m = min(int(new.shape[0]), fade)
    t = torch.arange(m, dtype=new.dtype, device=new.device) / float(fade)
    wt = (0.5 * (1.0 + torch.cos(torch.pi * t))).view(m, 1, 1, 1)   # 1 → 0
    fixed = new.clone()
    fixed[:m] = (new[:m] + d.unsqueeze(0) * wt).clamp_(0.0, 1.0)
    k = max(2, int(round(fps / 12.0)))                # ~1/12 с мягкого входа (2 кадра при 24 к/с)
    k = min(k, int(fixed.shape[0]), int(prev.shape[0]))
    if k >= 2:
        wt2 = torch.linspace(0.0, 1.0, k + 2, dtype=new.dtype, device=new.device)[1:-1].view(k, 1, 1, 1)
        fixed[:k] = prev[-k:] * (1.0 - wt2) + fixed[:k] * wt2
    return fixed


def _blend_pair(prev, nxt, over):
    """Сшить кадры [T, ...]: первые over кадров nxt — пересозданный хвост prev.

    Последние over кадров prev линейно (0 → 1) перетекают в nxt[:over], дальше идёт nxt[over:].
    Стык непрерывный: на первом кадре смеси вес прошлого = 0, на последнем = 1 (это уже nxt).
    """
    over = min(int(over), int(prev.shape[0]), int(nxt.shape[0]))
    if over < 2:
        return torch.cat([prev, nxt[over:]], dim=0)
    w = torch.linspace(0.0, 1.0, over, dtype=prev.dtype, device=prev.device)
    w = w.view(over, *([1] * (prev.dim() - 1)))
    mixed = prev[-over:] * (1.0 - w) + nxt[:over] * w
    return torch.cat([prev[:-over], mixed, nxt[over:]], dim=0)


def _blend_audio(prev, nxt, over_frames, fps, prev_frames=None):
    """То же для звука [B, C, samples]: перекрытие по реальной длине звука → отсчёты, линейный кроссфейд.

    Звук куска из LTX-VAE чуть короче видео (на ~40 мс), поэтому перекрытие считаем по фактической
    длине накопленного звука: следующий кусок начинается в момент (prev_frames − over_frames)/fps.
    """
    sr = int(prev["sample_rate"])
    a, b = prev["waveform"], nxt["waveform"]
    if int(nxt["sample_rate"]) != sr or a.shape[:-1] != b.shape[:-1]:
        return {"waveform": torch.cat([a, b], dim=-1), "sample_rate": sr}
    if prev_frames is None:
        over = int(round(over_frames * sr / float(fps)))
    else:
        prev_end = a.shape[-1] / float(sr)
        next_start = (int(prev_frames) - int(over_frames)) / float(fps)
        over = int(round((prev_end - next_start) * sr))
    over = max(0, min(over, int(a.shape[-1]), int(b.shape[-1])))
    if over < 2:
        return {"waveform": torch.cat([a, b], dim=-1), "sample_rate": sr}
    w = torch.linspace(0.0, 1.0, over, dtype=a.dtype, device=a.device).view(1, 1, over)
    mixed = a[..., -over:] * (1.0 - w) + b[..., :over] * w
    return {"waveform": torch.cat([a[..., :-over], mixed, b[..., over:]], dim=-1), "sample_rate": sr}


# ---------------- главное ----------------

def _text_with_camera(prompt, camera_prompt, report):
    text = (prompt or "").strip()
    cam = (camera_prompt or "").strip()
    if cam:
        # Камера — в начало (официальное правило LTX: сначала план, потом всё остальное) и короткий повтор в конце:
        # в длинном промпте фраза только в хвосте тонет, и камера начинает «плыть».
        cam = cam.rstrip()
        if cam[-1:] not in ".!?":
            cam += "."
        text = f"{cam}\n\n{text}\n\n{cam}" if text else cam
        report.append("Камера: фраза из camera_prompt поставлена в начало промпта и повторена в конце")
    return text


# ---------------- таймлайн-промпт и куски ----------------
# Автопромптер пишет промпт на весь ролик, с привязкой к секундам («During the first two seconds…»,
# «From the fifth to the seventh second…», «In the final second…»). В режиме «Кусками» каждый кусок —
# это свежее окно генерации; если дать ему весь сценарий заново, модель отыгрывает прошлые действия
# по второму разу (пример: 10-секундный ролик с оборотом на 180° — второй кусок снова крутился на 5.4 с).
# Поэтому для каждого куска собираем промпт из описания сцены + частей сценария, попадающих в его
# временное окно (+ звук), а для кусков 2+ добавляем фразу-продолжение «не повторять прошлое».
_T_NUM = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16, "seventeen": 17,
    "eighteen": 18, "nineteen": 19, "twenty": 20,
    "first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8,
    "ninth": 9, "tenth": 10, "eleventh": 11, "twelfth": 12, "thirteenth": 13, "fourteenth": 14, "fifteenth": 15,
    "sixteenth": 16, "seventeenth": 17, "eighteenth": 18, "nineteenth": 19, "twentieth": 20,
}
_CONT_LEAD = ("This is a seamless continuation of the same shot from the previous frame at the current pose. "
              "Everything described earlier has already happened — do not repeat any turn, step or gesture; "
              "the motion carries on naturally from where it is now.")


def _time_span(sentence, total):
    """Временной интервал [start, end] в секундах, о котором говорит предложение (или None)."""
    low = sentence.lower()
    # «10-second single continuous shot» — это не привязка ко времени, а описание длины ролика
    low = re.sub(r"\b\d+(?:\.\d+)?[-\s]second\s+(?:single\s+)?(?:continuous\s+)?(?:shot|clip|video|sequence|film)", " ", low)
    m_fin = re.search(r"\b(?:final|last)\s+(?:(\w+)\s+)?seconds?\b", low)
    if m_fin:
        w = m_fin.group(1)
        if w is None or w in _T_NUM:
            n = _T_NUM.get(w, 1) if w else 1
            return (max(0.0, total - float(n)), total)
    nums = [int(m) for m in re.findall(r"\b(\d{1,2})(?:\.\d+)?\s*(?:s\b|sec\b|secs\b|second|seconds)", low)]
    words = re.findall(r"[a-z]+", low)
    wvals = []
    for i, w in enumerate(words):
        if w in _T_NUM:
            nxt = words[i + 1] if i + 1 < len(words) else ""
            nxt2 = words[i + 2] if i + 2 < len(words) else ""
            nxt3 = words[i + 3] if i + 3 < len(words) else ""
            if w in ("first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
                     "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth",
                     "eighteenth", "nineteenth", "twentieth"):
                # «the third second», «the first two seconds», «the fifth to the seventh second»
                if nxt in ("second", "seconds") or nxt2 in ("second", "seconds") or nxt in ("to", "and") \
                        or nxt2 in ("to", "and") or nxt3 in ("second", "seconds"):
                    wvals.append(_T_NUM[w])
            elif nxt in ("second", "seconds", "sec", "secs", "s"):
                wvals.append(_T_NUM[w])
    vals = nums + wvals
    if not vals:
        return None
    start, end = float(min(vals)), float(max(vals))
    if re.search(r"\bfirst\b[^.]{0,25}\bseconds?\b", low) or (re.search(r"\bfirst\b", low) and "second" in low):
        start = 0.0
    if start == end:
        # точка («around the third second», «by the seventh second»): окно ±0.5 с
        return (max(0.0, start - 0.5), min(total, end + 0.5))
    return (max(0.0, start), min(total, end))


def _chunk_prompt(text, t_start, t_end, total, chunk_index):
    """Промпт для куска [t_start, t_end] по таймлайн-сценарию. → (текст, был_ли_срез)."""
    parts = [p.strip() for p in text.split("\n\n") if p.strip()]
    cam = None
    if len(parts) >= 3 and parts[0] == parts[-1]:
        cam, body = parts[0], " ".join(parts[1:-1])
    elif len(parts) == 3:
        cam, body = parts[0], " ".join(parts[1:-1])
    else:
        cam, body = None, " ".join(parts)
    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", body.replace("\n", " ")) if s.strip()]
    info = []
    seen_time = False
    for s in sents:
        sp = _time_span(s, total)
        if sp is not None:
            seen_time = True
            info.append([s, sp, "timed"])
        else:
            info.append([s, None, "after" if seen_time else "static"])
    if not seen_time:
        # нет привязки ко времени — как раньше; для кусков 2+ хотя бы фраза-продолжение
        if chunk_index == 0:
            return text, False
        out = ((cam + "\n\n") if cam else "") + _CONT_LEAD + " " + body + (("\n\n" + cam) if cam else "")
        return out, False
    # untimed предложения после первого timed наследуют предыдущий интервал, кроме звука/музыки
    last = None
    for item in info:
        if item[2] == "timed":
            last = item[1]
        elif item[2] == "after":
            low = item[0].lower()
            if any(k in low for k in ("sound", "soundscape", "music", "ambien", "silence", "quiet", "voice", "whisper")):
                item[1] = (0.0, total)          # звук — на весь ролик, в каждом куске
            else:
                item[1] = last or (0.0, total)
    a, b = t_start - 0.35, t_end + 0.35
    kept = [s for s, sp, kind in info if kind == "static" or (sp is not None and sp[1] >= a and sp[0] <= b)]
    out = " ".join(kept)
    if chunk_index > 0:
        out = _CONT_LEAD + " " + out
    out = ((cam + "\n\n") if cam else "") + out + (("\n\n" + cam) if cam else "")
    return out, True


def _resolve_size(imgs, s, report, notes):
    """Форма и размер кадра: по первому (или иному) кадру и настройкам видеокарты."""
    shape_src = next((imgs[k] for k in ("first", "mid1", "mid2", "last") if imgs[k] is not None), None)
    if shape_src is not None:
        aspect = sizing.aspect_of(shape_src.shape)
    else:
        aspect = {"16:9": 16 / 9, "9:16": 9 / 16, "1:1": 1.0}.get(s["t2v_aspect"].split(" ")[0], 16 / 9)
    for k in ("mid1", "mid2", "last"):
        if imgs[k] is not None and shape_src is not None and imgs[k] is not shape_src:
            if sizing.aspect_mismatch(sizing.aspect_of(imgs[k].shape), aspect):
                notes.append(f"⚠ Кадр «{k}» другой формы, чем первый — он будет подогнан (обрезан по центру). "
                             f"EN: frame «{k}» has a different shape and will be center-cropped.")
    vram, ram = system_memory()
    fixed = s.get("fixed_size")
    if fixed:
        w, h, size_note = fixed
        report.append("Размер: " + size_note)
        if shape_src is not None and sizing.aspect_mismatch(w / float(h), aspect):
            notes.append(f"⚠ Форма {w}×{h} не совпадает с формой кадра — кадры будут обрезаны по центру. "
                         f"EN: {w}×{h} differs from the frame shape — frames will be center-cropped.")
        if w * h / 1e6 > sizing.BIG_AREA_MP:
            notes.append(f"⚠ {w}×{h} — это {w * h / 1e6:.1f} Мп. Может не хватить видеопамяти. "
                         f"EN: {w * h / 1e6:.1f} MP may run out of VRAM.")
    else:
        if s["megapixels"] and s["megapixels"] > 0:
            mp, tier_note = float(s["megapixels"]), f"по площади: {s['megapixels']:.2f} Мп"
        else:
            mp, label, tier_note = sizing.megapixels_for(s["gpu"], vram, ram)
        if tier_note:
            report.append("Видеокарта: " + tier_note)
        w, h = sizing.size_for(aspect, mp)
    return w, h, aspect


def _prepare_inputs(imgs, s, report, notes):
    """Апскейл/резкость/сжатие входных кадров (до генерации)."""
    up_name = s.get("input_upscale")
    if up_name and any(v is not None for v in imgs.values()):
        send("Подготовка кадров / Preparing frames")
        try:
            up = node("UpscaleModelLoader", model_name=up_name)[0]
            for k in imgs:
                if imgs[k] is not None:
                    imgs[k] = node("ImageUpscaleWithModel", upscale_model=up, image=imgs[k])[0]
            del up
            report.append(f"Вход: апскейл {up_name}")
        except FriendlyError:
            raise
        except Exception as e:
            if not is_oom(e):
                raise
            notes.append("⚠ На апскейл входа не хватило видеопамяти — кадры пошли без него. "
                         "EN: input upscale skipped (out of VRAM).")
        free("апскейл входа выгружен")
    if up_name and s["input_sharpen"] > 0:            # резкость — в паре с апскейлом, как в процессе Neron
        for k in imgs:
            if imgs[k] is not None:
                imgs[k] = sharpen(imgs[k], s["input_sharpen"])
    if s["img_compression"] > 0 and has_node("LTXVPreprocess"):
        for k in imgs:
            if imgs[k] is not None:
                imgs[k] = node("LTXVPreprocess", image=imgs[k], img_compression=int(s["img_compression"]))[0]
    return imgs


def _sample_chunk(text, first_img, first_strength, guides, s, models, user_loras, w, h, n, fps, seed, quality,
                  prefix=""):
    """Один проход генерации: текст → латент → сэмплинг → раскодировка.

    first_img — первый кадр (1 кадр) или хвост прошлого куска (8·n+1 кадров) — вписывается в латент
    через LTXVImgToVideoInplace. guides — список ключевых кадров LTXVAddGuide: {"name","img","idx","strength","desc"}.
    Возвращает (кадры [n,H,W,C] float32 CPU, звук-dict, как раскодировали, строки отчёта).
    """
    report = []
    send(prefix + "Текст / Text")
    clip = node("CLIPLoader", clip_name=models["clip"], type=CLIP_TYPE, device="default")[0]
    pos = node("CLIPTextEncode", clip=clip, text=text)[0]
    neg = node("CLIPTextEncode", clip=clip, text="")[0]     # при CFG 1 негатив не участвует (математика CFG)
    pos, neg = node("LTXVConditioning", positive=pos, negative=neg, frame_rate=fps)
    del clip
    free("текстовый энкодер выгружен")

    send(prefix + "Заготовка / Latent")
    vae = node("VAELoader", vae_name=models["vae_video"])[0]
    avae = node("VAELoader", vae_name=models["vae_audio"])[0]
    lat = node("EmptyLTXVLatentVideo", width=w, height=h, length=n, batch_size=1)[0]
    if first_img is not None:
        lat = node("LTXVImgToVideoInplace", vae=vae, image=first_img, latent=lat,
                   strength=float(first_strength), bypass=False)[0]
    for g in guides:
        pos, neg, lat = node("LTXVAddGuide", positive=pos, negative=neg, vae=vae, latent=lat, image=g["img"],
                             frame_idx=int(g["idx"]), strength=float(g["strength"]))
        report.append(f"Ключевой кадр «{g['name']}»: {g['desc']}, сила {g['strength']:g}")
    send(prefix + "Загрузка модели / Loading model")
    try:
        model = node("UNETLoader", unet_name=models["unet"], weight_dtype="default")[0]
    except FriendlyError:
        raise
    except Exception as e:
        if looks_like_wrong_model(e):
            raise FriendlyError(f"{TAG} Модель «{models['unet']}» не похожа на LTX 2.5. Выбери в эксперте файл "
                                f"LTX 2.5 или скачай пакет кнопкой 📥.\n\nEN: «{models['unet']}» does not look like "
                                f"LTX 2.5. Pick an LTX 2.5 file in expert mode or download the pack with 📥.") from e
        raise
    for name, strength in user_loras:
        model = _lora(model, name, float(strength))
        report.append(f"LoRA: {name} ×{strength:g}")

    # --- замок лица: референс личности в attention (до гридера) ---
    ident = s.get("identity") or {}
    if ident.get("ref") is not None and ident.get("mode", FACE_OFF) != FACE_OFF:
        try:
            if ident["mode"] == FACE_BEST:
                model = node("LoraLoaderModelOnly", model=model, lora_name=ident["lora_name"],
                             strength_model=float(ident["lora_strength"]))[0]
                model = node("LTXFaceIdentityReinforcer", model=model, vae=vae, reference_image=ident["ref"],
                             target_latent=lat, identity_strength=float(ident["strength"]), face_padding=0.15,
                             auto_face_crop=True, crop_zoom_factor=float(ident["crop_zoom"]),
                             spatial_gating="mask_soft", placement_mode="i2v_safe", source_id=2.0,
                             phase_scale=1.0, debug=False)[0]
                report.append(f"Лицо: Best-Face-ID LoRA ×{ident['lora_strength']:g} + Reinforcer "
                              f"(сила {ident['strength']:g}, кроп ×{ident['crop_zoom']:g})")
            elif ident["mode"] == FACE_MSR:
                model, msr_params = node("ComfyUILTX25MSRICLoRALoader", model=model, lora_name=ident["lora_name"],
                                         strength_model=float(ident["lora_strength"]))
                pos, neg, lat = node("ComfyUILTX25MSRMultiReferenceGuide", positive=pos, negative=neg, vae=vae,
                                     latent=lat, pic1=ident["ref"], msr_parameters=msr_params,
                                     strength=float(ident["strength"]), reference_frames="33",
                                     use_tiled_encode=False, tile_size=256, tile_overlap=64)
                report.append(f"Лицо: Licon MSR V2 LoRA ×{ident['lora_strength']:g} + Multi-Reference Guide "
                              f"(сила {ident['strength']:g}, референс 33 кадра)")
        except Exception as e:
            raise FriendlyError(f"{TAG} Замок лица не сработал: {type(e).__name__}: {e}\n\nEN: Face lock failed: {e}") from e

    # --- Максимальное качество: контекстные окна для длинных единых проходов (15–20 с) ---
    ctx_len = int(s.get("ctx_length") or 145)
    ctx_len = 1 + max(0, (ctx_len - 1) // 8) * 8
    if s.get("ctx_windows", False) and ctx_len > 1 and n > ctx_len and has_node("LTXVContextWindows"):
        try:
            co = max(0, int(s.get("ctx_overlap") or 40) // 8 * 8)
            model = node("LTXVContextWindows", model=model, context_length=ctx_len, context_overlap=co,
                         context_schedule="standard_uniform", context_stride=1, closed_loop=False,
                         fuse_method="pyramid", freenoise=True, retain_first_frame=bool(first_img is not None),
                         split_conds_to_windows=False)[0]
            report.append(f"Контекстные окна: {ctx_len} кадров, перекрытие {co}, FreeNoise, "
                          f"retain_first_frame={bool(first_img is not None)}")
        except Exception as e:
            report.append(f"⚠ Контекстные окна пропущены: {type(e).__name__}: {e}")
    # --- Максимальное качество: STG (детали + связность движения) ---
    stg_scale = float(s.get("stg_scale") if s.get("stg_scale") is not None else 1.0)
    if s.get("stg", False) and stg_scale > 0 and has_node("LTXVSpatioTemporalGuidance"):
        try:
            blocks = str(s.get("stg_blocks") or STG_DEFAULT_BLOCKS)
            model = node("LTXVSpatioTemporalGuidance", model=model, scale=stg_scale, blocks=blocks,
                         start_percent=0.0, end_percent=1.0)[0]
            report.append(f"STG: scale {stg_scale:g}, блоки {blocks}")
        except Exception as e:
            report.append(f"⚠ STG пропущен: {type(e).__name__}: {e}")

    alat = node("LTXVEmptyLatentAudio", frames_number=n, frame_rate=fps, batch_size=1, audio_vae=avae)[0]
    av = node("LTXVConcatAVLatent", video_latent=lat, audio_latent=alat)[0]
    del alat

    sampler = node("KSamplerSelect", sampler_name=SAMPLER)[0]
    guider = node("CFGGuider", model=model, positive=pos, negative=neg, cfg=CFG)[0]

    def run(latent, sigmas_txt, sd, label, steps):
        send(prefix + label, 0, steps)
        sig = node("ManualSigmas", sigmas=sigmas_txt)[0]
        noise = node("RandomNoise", noise_seed=sd)[0]
        try:
            return node("SamplerCustomAdvanced", noise=noise, guider=guider, sampler=sampler, sigmas=sig,
                        latent_image=latent)[0]
        except Exception as e:
            if is_oom(e):
                raise FriendlyError(f"{TAG} Не хватило видеопамяти на генерацию {w}×{h}, {n} кадров. Выбери ступень "
                                    f"видеокарты пониже или уменьши длительность.\n\nEN: Out of VRAM generating "
                                    f"{w}×{h}, {n} frames. Pick a lower GPU tier or shorten the clip.") from e
            if looks_like_wrong_model(e):
                raise FriendlyError(f"{TAG} Модель или LoRA не подходит к LTX 2.5 (не сходятся размеры весов). "
                                    f"Проверь файлы в эксперте.\n\nEN: The model or a LoRA does not match LTX 2.5. "
                                    f"Check the files in expert mode.") from e
            raise

    t_gen = time.time()
    out = run(av, SIGMAS_PASS1, seed, "Генерация / Generating", 8)
    report.append(f"Проход 1: 8 шагов, {time.time() - t_gen:.0f} с")
    if quality:
        t2 = time.time()
        v_lat, a_lat = node("LTXVSeparateAVLatent", av_latent=out)
        if first_img is not None:
            v_lat = node("LTXVImgToVideoInplace", vae=vae, image=first_img, latent=v_lat, strength=1.0,
                         bypass=False)[0]
        av2 = node("LTXVConcatAVLatent", video_latent=v_lat, audio_latent=a_lat)[0]
        out = run(av2, SIGMAS_PASS2, seed + 1, "Дочистка / Refining", 3)
        report.append(f"Проход 2 (дочистка): 3 шага, {time.time() - t2:.0f} с")
        del v_lat, a_lat, av2
    del model, guider, sampler, av
    free("основная модель выгружена")

    v_lat, a_lat = node("LTXVSeparateAVLatent", av_latent=out)
    pos, neg, v_lat = node("LTXVCropGuides", positive=pos, negative=neg, latent=v_lat)
    send(prefix + "Раскодировка видео / Decoding video")
    video, how = decode_video(v_lat, vae, vram_free=s.get("vram_base_free"))
    if video.dim() == 5:
        video = video.reshape(-1, *video.shape[-3:])
    video = video.cpu().float()
    del vae, v_lat
    free("видео-VAE выгружен")
    send(prefix + "Раскодировка звука / Decoding audio")
    audio = node("LTXVAudioVAEDecode", samples=a_lat, audio_vae=avae)[0]
    del avae, a_lat, out
    free("аудио-VAE выгружен")
    audio = {"waveform": audio["waveform"].detach().to("cpu", torch.float32).contiguous(),
             "sample_rate": int(audio["sample_rate"])}
    return video, audio, how, report


def _refine_details(video, s, models, fps, report, notes):
    """Финальная дочистка деталей: Refine Details IC-LoRA (LTX 2.5) через тайловый fusion-сэмплер.

    По официальному рецепту Lightricks: кадры → lanczos на канвас → LTXAddVideoICLoRAGuide (потоково, окна
    97 кадров для длинных клипов) → LTXVTiledFusionSampler (тайлы 1024×576, overlap 0.5, 8 шагов euler,
    cfg 1.0, LoRA 1.0) → декод. Промпт только про рендер (резкость/текстура/зерно), без имён героев.
    """
    if not s.get("refine_details", False):
        return video
    lora = find_file("loras", REFINE_LORA)
    need = ("LTXVTiledFusionSampler", "LTXAddVideoICLoRAGuide", "LTXICLoRALoaderModelOnly")
    miss = [x for x in need if not has_node(x)]
    if miss or not lora:
        why = ("нет нод " + ", ".join(miss) + " (нужен пак ComfyUI-LTXVideo)") if miss else \
              f"нет LoRA «{REFINE_LORA}» в models/loras"
        notes.append(f"⚠ Финальная дочистка деталей (Refine Details) пропущена: {why}.\n"
                     f"EN: Refine Details pass skipped — install ComfyUI-LTXVideo or download the LoRA.")
        return video
    T, H, W = int(video.shape[0]), int(video.shape[1]), int(video.shape[2])
    try:
        scale = float(s.get("refine_scale") if s.get("refine_scale") is not None else 1.0)
    except (TypeError, ValueError):
        scale = 1.0
    scale = max(1.0, min(2.0, scale))
    tw = max(32, int(round(W * scale / 32.0)) * 32)
    th = max(32, int(round(H * scale / 32.0)) * 32)
    if (T - 1) % 8 != 0:
        T2 = 1 + ((T - 1) // 8) * 8
        notes.append(f"⚠ Refine Details: подрезал хвост с {T} до {T2} кадров (сетка 8·n+1).")
        video = video[:T2]
        T = T2
    tile_w, tile_h = (1024, 576) if tw >= th else (576, 1024)
    tile_frames = 97 if T > 97 else 0
    send("Дочистка деталей / Refine details")
    t0 = time.time()
    report.append(f"Refine Details: {tw}×{th}, {T} кадров, тайлы {tile_w}×{tile_h}"
                  + (f", окна по {tile_frames} кадров (streaming)" if tile_frames else ", один проход по времени"))
    free("перед Refine Details")
    clip = node("CLIPLoader", clip_name=models["clip"], type=CLIP_TYPE, device="default")[0]
    pos = node("CLIPTextEncode", clip=clip, text=REFINE_POS)[0]
    neg = node("CLIPTextEncode", clip=clip, text=REFINE_NEG)[0]
    pos, neg = node("LTXVConditioning", positive=pos, negative=neg, frame_rate=fps)
    del clip
    free("энкодер Refine Details выгружен")
    vae = node("VAELoader", vae_name=models["vae_video"])[0]
    try:
        img = video
        if (tw, th) != (W, H):
            img = node("ImageScale", image=img, upscale_method="lanczos", width=tw, height=th, crop="disabled")[0]
        lat = node("EmptyLTXVLatentVideo", width=tw, height=th, length=T, batch_size=1)[0]
        pos, neg, lat = node("LTXAddVideoICLoRAGuide", positive=pos, negative=neg, vae=vae, latent=lat, image=img,
                             frame_idx=0, strength=1.0, latent_downscale_factor=1.0, crop="disabled",
                             use_tiled_encode=False, tile_size=256, tile_overlap=64,
                             use_streaming=bool(tile_frames), tile_frames=tile_frames if tile_frames else 97)
        report.append("Refine Details: гайд-видео закодировано" + (" (окна 97 кадров)" if tile_frames else ""))
        unet = node("UNETLoader", unet_name=models["unet"], weight_dtype="default")[0]
        model, _dsf = node("LTXICLoRALoaderModelOnly", model=unet, lora_name=lora, strength_model=1.0)
        del unet
        sampler = node("KSamplerSelect", sampler_name="euler")[0]
        sig = node("ManualSigmas", sigmas=SIGMAS_PASS1)[0]
        out = node("LTXVTiledFusionSampler", model=model, positive=pos, negative=neg, latents=lat, sigmas=sig,
                   sampler=sampler, seed=int(s.get("seed", 1)) + 100, cfg=1.0, tile_width=tile_w,
                   tile_height=tile_h, overlap_frac=0.5, blend_var=0.05, grid_cycle=1, tile_frames=tile_frames,
                   vae=vae, canvas_device="auto")[0]
        del model, pos, neg, lat, sampler, sig, img
        free("модель Refine Details выгружена")
        frames, how = decode_video(out, vae, vram_free=s.get("vram_base_free"))
    except Exception as e:
        del vae
        free("Refine Details: аварийная выгрузка")
        if is_oom(e):
            notes.append("⚠ Refine Details пропущен: не хватило видеопамяти. Уменьши масштаб дочистки или выключи её.\n"
                         "EN: Refine Details skipped — out of VRAM; lower refine scale or disable it.")
            return video
        raise FriendlyError(f"{TAG} Refine Details не сработал: {type(e).__name__}: {e}\n\n"
                            f"EN: Refine Details failed: {e}") from e
    if frames.dim() == 5:
        frames = frames.reshape(-1, *frames.shape[-3:])
    frames = frames.cpu().float()
    if frames.shape[0] > T:
        frames = frames[:T]
    del vae
    free("видео-VAE Refine Details выгружен")
    report.append(f"Refine Details: готово за {time.time() - t0:.0f} с — {frames.shape[2]}×{frames.shape[1]}, "
                  f"{int(frames.shape[0])} кадров ({how})")
    return frames


def _finish(video, audio, s, models, fps, t0, report, notes):
    """Общий финал: резкость выхода → плавность ×2 (RIFE) → видео со звуком."""
    if s["output_sharpen"] > 0:
        video = sharpen(video, s["output_sharpen"])
    out_fps = fps
    if s["smooth"]:
        interp = models.get("interp")
        if interp and has_node("FrameInterpolate") and has_node("FrameInterpolationModelLoader"):
            send("Плавность ×2 / Smoothing ×2")
            try:
                im = node("FrameInterpolationModelLoader", model_name=interp)[0]
                video = node("FrameInterpolate", interp_model=im, images=video, multiplier=2)[0].cpu()
                out_fps = fps * 2
                report.append(f"Плавность: ×2 → {out_fps:g} к/с ({interp})")
                del im
            except Exception as e:
                if not is_oom(e):
                    raise
                notes.append("⚠ На плавность не хватило памяти — видео без неё. EN: smoothing skipped (out of memory).")
            free("плавность выгружена")
        else:
            notes.append("⚠ Плавность выключена: нет модели RIFE (скачай пакет 📥) или ComfyUI старый. "
                         "EN: smoothing off — no RIFE model or old ComfyUI.")

    send("Сборка видео / Building video")
    vid = node("CreateVideo", images=video, fps=float(out_fps), audio=audio)[0]
    report.append(f"Готово: {int(video.shape[0])} кадров, {out_fps:g} к/с, за {time.time() - t0:.0f} с")
    send("Готово / Done", 1, 1)
    return vid, audio, video, float(out_fps), notes + report


def _run_chain(text, imgs, s, models, user_loras, w, h, plan, quality, fps, report, notes):
    """Цепочка кусков: кусок 1 от первого кадра, каждый следующий — с хвоста прошлого (сила 1.0)."""
    k, chunk_n, over = plan["chunks"], plan["chunk_n"], plan["overlap"]
    total_n = plan["total_n"]
    want = plan.get("want_n") or total_n
    report.append(f"Размер {w}×{h}. Кусками: {k} × {chunk_n} кадров ({chunk_n / fps:.2f} с), перекрытие {over} кадров "
                  f"→ итог {total_n} кадров ({(total_n - 1) / fps:.2f} с при {fps:g} к/с)")
    if abs(total_n - want) > 4:
        notes.append(f"⚠ Итоговая длина {(total_n - 1) / fps:.2f} с вместо {(want - 1) / fps:.2f} с: длина складывается "
                     f"из кусков по {chunk_n / fps:.2f} с с перекрытием {over} кадров. Поменяй «длительность» или "
                     f"«длину куска», чтобы попасть точнее.\nEN: actual {(total_n - 1) / fps:.2f} s vs requested "
                     f"{(want - 1) / fps:.2f} s — the total is built from chunks and overlaps.")
    if imgs["mid1"] is not None or imgs["mid2"] is not None:
        notes.append("⚠ Промежуточные кадры (mid) в режиме «кусками» не используются — только первый и последний. "
                     "EN: middle frames are ignored in chunk mode.")
    guides_last = []
    if imgs["last"] is not None:
        guides_last.append({"name": "last", "img": imgs["last"], "idx": -1,
                            "strength": float(s["last_strength"]), "desc": "последний кадр"})
    frames_acc, audio_acc = None, None
    seed = int(s["seed"])
    step = chunk_n - over
    total_sec = (total_n - 1) / float(fps)
    for ci in range(k):
        prefix = f"Кусок {ci + 1}/{k} · "
        send(f"Кусок {ci + 1}/{k} / Chunk {ci + 1} of {k}", ci, k)
        if ci == 0:
            first_img, first_strength = imgs["first"], float(s["first_strength"])
            gen_n = chunk_n + HEAD_EXTRA
            if first_img is not None:
                report.append(f"Первый кадр: сила {first_strength:g}")
            else:
                report.append("Первого кадра нет — «текст → видео»")
            report.append(f"Кусок 1: «латентный удар» в начале отброшен — первые {HEAD_TRIM} кадров "
                          f"(входной кадр + первый сгенерированный латент) не попадут в ролик, старт с чистого латента")
        else:
            # «Латентный удар» LTX: первый сгенерированный латент (8 кадров) после закреплённого начала
            # бывает пересвечен/с хромой. Закрепляем pin = over − 8 кадров (8·n+1), но берём их НЕ с самого
            # конца прошлого куска, а за 8 кадров до него: тогда удар (8 кадров сразу после закреплённых)
            # приходится на последние 8 кадров прошлого куска (они уже есть и отбрасываются), а чистый
            # латент начинается РОВНО со следующего кадра после конца прошлого — без сдвига таймлайна.
            pin = over - 8
            lead = 8
            first_img = frames_acc[-(pin + lead):-lead].clone()
            first_strength = 1.0
            gen_n = chunk_n
            report.append(f"Кусок {ci + 1}: старт с хвоста прошлого куска ({pin} кадров, взяты за {lead} кадров "
                          f"до его конца; {over} кадров перекрытия отброшены — туда уходит «латентный удар»), "
                          f"стык без сдвига таймлайна, сила 1.0")
        t_a = (ci * step if ci > 0 else 0) / float(fps)
        t_b = min(total_sec, ((chunk_n + HEAD_EXTRA) if ci == 0 else chunk_n) / float(fps) + t_a)
        chunk_text, sliced = _chunk_prompt(text, t_a, t_b, total_sec, ci)
        if ci > 0 or sliced:
            report.append(f"Кусок {ci + 1}: промпт под окно {t_a:.1f}–{t_b:.1f} с "
                          f"({'срез таймлайна' if sliced else 'полный'}{', + фраза-продолжение' if ci > 0 else ''}) "
                          f"— {len(chunk_text)} симв. из {len(text)}")
        guides = guides_last if ci == k - 1 else []
        v, a, how, cr = _sample_chunk(chunk_text, first_img, first_strength, guides, s, models, user_loras,
                                      w, h, gen_n, fps, seed, quality, prefix=prefix)
        report.extend(cr)
        report.append(f"Кусок {ci + 1}: раскодировка — {how}")
        if ci == 0:
            if v.shape[0] < HEAD_TRIM + chunk_n:
                raise FriendlyError(f"{TAG} Кусок 1 вышел короче плана ({int(v.shape[0])} кадров вместо "
                                    f"{HEAD_TRIM + chunk_n}) — уменьши длительность или длину куска.\n\nEN: chunk 1 "
                                    f"is shorter than planned; shorten the clip or the chunk.")
            v = v[HEAD_TRIM:HEAD_TRIM + chunk_n]
            a = _audio_slice(a, HEAD_TRIM, fps, chunk_n)
        else:
            if v.shape[0] < over + 1:
                raise FriendlyError(f"{TAG} Кусок {ci + 1} вышел короче перекрытия ({int(v.shape[0])} кадров) — "
                                    f"не могу продолжить цепочку. Уменьши перекрытие или длину куска.\n\nEN: chunk "
                                    f"{ci + 1} is shorter than the overlap; reduce the overlap or chunk length.")
            if v.shape[0] > chunk_n:
                v = v[:chunk_n]
        if ci == 0:
            frames_acc, audio_acc = v, a
        else:
            v_clean = _seam_fix(frames_acc, v[over:], fps)
            frames_acc = torch.cat([frames_acc, v_clean], dim=0)
            audio_acc = _join_audio_trim(audio_acc, a, over, fps)
            report.append(f"Кусок {ci + 1}: стык выровнен по тону (поправка ~1 с) + мягкий вход "
                          f"{max(2, int(round(fps / 12.0)))} кадров")
        del v, a
    return frames_acc, audio_acc, report, notes


def generate(prompt, camera_prompt, frames, s, models, user_loras=()):
    """frames: {"first","mid1","mid2","last"} → IMAGE или None.
    s: настройки (dict). → (video, audio, кадры, fps, отчёт, итоговый промпт)."""
    t0 = time.time()
    report, notes = [], []
    quality = s["mode"] != MODES[1]
    fps = float(s["fps"])

    miss = missing_core_nodes()
    if miss:
        raise FriendlyError(f"{TAG} Твой ComfyUI слишком старый для LTX 2.5 — нет встроенных нод: {', '.join(miss)}. "
                            f"Обнови ComfyUI и перезапусти.\n\nEN: Your ComfyUI is too old for LTX 2.5 (missing: "
                            f"{', '.join(miss)}). Update ComfyUI and restart.")

    text = _text_with_camera(prompt, camera_prompt, report)
    _release_llm_vram(report)
    free("перед стартом")
    s = dict(s)
    base_free = _gpu_free_raw()
    if base_free is not None:
        s["vram_base_free"] = base_free
        report.append(f"Видеопамять: свободно на старте {base_free / 1024 ** 3:.1f} ГБ")
    id_raw = frames.get("id")
    id_img = first_frame(id_raw) if id_raw is not None else None
    imgs = {k: first_frame(v) for k, v in frames.items() if k != "id"}
    w, h, aspect = _resolve_size(imgs, s, report, notes)
    imgs = _prepare_inputs(imgs, s, report, notes)
    n_total = sizing.frames_for(s["seconds"], fps)

    # --- замок лица: проверяем ноды/LoRA и собираем настройки ---
    face_mode = s.get("face_lock") or FACE_MSR
    identity = {"ref": None, "mode": FACE_OFF}

    def _face_ready(m):
        if m == FACE_MSR:
            return (has_node("ComfyUILTX25MSRICLoRALoader") and has_node("ComfyUILTX25MSRMultiReferenceGuide")
                    and bool(find_file("loras", MSR_LORA)))
        if m == FACE_BEST:
            return has_node("LTXFaceIdentityReinforcer") and bool(find_file("loras", FACE_LORA))
        return False

    if id_img is not None and face_mode != FACE_OFF:
        mode = face_mode
        if not _face_ready(mode):
            other = FACE_BEST if mode == FACE_MSR else FACE_MSR
            if _face_ready(other):
                notes.append(f"⚠ «{FACE_LABELS.get(mode, mode)}» недоступен (нет нод или LoRA в models/loras) — "
                             f"взял «{FACE_LABELS.get(other, other)}».\nEN: {mode} unavailable, using {other}.")
                mode = other
            else:
                notes.append("⚠ Замок лица: нет нужных нод/LoRA (MSR: ComfyUI-LTX2.5-MSR + LoRA MSR V2; "
                             "Best-Face-ID: нода Reinforcer + LoRA Best_FaceID) — выключено.\nEN: face lock off.")
                mode = FACE_OFF
        if mode != FACE_OFF:
            lora_name = find_file("loras", MSR_LORA if mode == FACE_MSR else FACE_LORA)
            lora_strength = s.get("face_lock_lora")
            try:
                lora_strength = 1.0 if lora_strength is None else float(lora_strength)
            except (TypeError, ValueError):
                lora_strength = 1.0
            try:
                crop_zoom = float(s.get("face_crop_zoom") or 2.0)
            except (TypeError, ValueError):
                crop_zoom = 2.0
            try:
                f_strength = float(s.get("face_lock_strength")) if s.get("face_lock_strength") is not None else 1.0
            except (TypeError, ValueError):
                f_strength = 1.0
            identity = {"ref": id_img, "mode": mode, "strength": max(0.0, min(2.0, f_strength)),
                        "lora_name": lora_name, "lora_strength": max(-2.0, min(2.0, lora_strength)),
                        "crop_zoom": max(1.2, min(4.0, crop_zoom))}
            report.append("Лицо: привязка к референсу — " + FACE_LABELS.get(mode, str(mode)))
    elif id_img is None and face_mode != FACE_OFF:
        report.append("Лицо: вход identity_ref не подключён — замок лица выключен")
    s["identity"] = identity

    long_mode = s.get("long_mode") or CHAIN_CHUNKS
    plan = None
    if long_mode == CHAIN_CHUNKS:
        plan = sizing.plan_chunks(n_total, fps, s.get("chunk_seconds") or 5.0, s.get("overlap_frames") or 17)
        if plan["chunks"] < 2:
            report.append(f"Клип укладывается в один кусок (~{float(s.get('chunk_seconds') or 5.0):g} с) — обычный проход")
        else:
            plan["want_n"] = n_total

    if plan and plan["chunks"] >= 2:
        video, audio, report, notes = _run_chain(text, imgs, s, models, user_loras, w, h, plan, quality, fps,
                                                 report, notes)
    else:
        report.append(f"Размер {w}×{h}, {n_total} кадров ({(n_total - 1) / fps:.2f} с при {fps:g} к/с)")
        if imgs["first"] is not None:
            report.append(f"Первый кадр: сила {s['first_strength']:g}")
        else:
            report.append("Первого кадра нет — «текст → видео»")
        mids = sizing.guide_frames(n_total, fps, (s["mid1_sec"], s["mid2_sec"]),
                                   (imgs["mid1"] is not None, imgs["mid2"] is not None))
        guides = []
        gen_n = n_total + HEAD_EXTRA          # запас, чтобы отбросить «латентный удар» в начале
        for key, idx, strength in (("mid1", mids[0], s["mid_strength"]), ("mid2", mids[1], s["mid_strength"]),
                                   ("last", (n_total - 1) if imgs["last"] is not None else None,
                                    s["last_strength"])):
            if imgs[key] is None or idx is None:
                continue
            if key == "last":
                where = "последний кадр"
                local_idx = int(idx) + HEAD_TRIM          # последний кадр ролика = n_total−1 + сдвиг
            else:
                where = f"кадр {idx} (~{idx / fps:.1f} с)"
                local_idx = int(idx) + HEAD_TRIM
            guides.append({"name": key, "img": imgs[key], "idx": int(local_idx), "strength": float(strength),
                           "desc": where})
        report.append(f"Начало: первые {HEAD_TRIM} кадров (входной кадр + «латентный удар» LTX) отброшены — "
                      f"старт с чистого латента")
        video, audio, how, cr = _sample_chunk(text, imgs["first"], float(s["first_strength"]), guides, s, models,
                                              user_loras, w, h, gen_n, fps, int(s["seed"]), quality)
        report.extend(cr)
        report.append("Раскодировка: " + how)
        if video.shape[0] < HEAD_TRIM + n_total:
            raise FriendlyError(f"{TAG} Ролик вышел короче плана ({int(video.shape[0])} кадров вместо "
                                f"{HEAD_TRIM + n_total}) — уменьши длительность.\n\nEN: clip is shorter than "
                                f"planned; shorten the duration.")
        video = video[HEAD_TRIM:HEAD_TRIM + n_total]
        audio = _audio_slice(audio, HEAD_TRIM, fps, n_total)

    # Финальная дочистка деталей (Refine Details IC-LoRA) — до резкости/RIFE, звук не трогаем
    if s.get("refine_details", False):
        video = _refine_details(video, s, models, fps, report, notes)

    vid, audio, video, out_fps, rep = _finish(video, audio, s, models, fps, t0, report, notes)
    return vid, audio, video, out_fps, rep, text
