# -*- coding: utf-8 -*-
"""🎭 Neron SCAIL — движок замены героя в видео на SCAIL-2 (ядро ComfyUI 0.49+).

Фото нового героя + видео-донор → герой с фото заменяет человека в ролике, фон и свет донора
сохраняются (replacement mode SCAIL-2). Маски строит SAM3.1 по тексту (кто в доноре и кто на фото),
цветные маски — SCAIL2ColoredMask; поза и персонаж подаются в WanSCAILToVideo без скелета.

Короткий ролик (до 81 кадра ≈ 3.4 с при 24 к/с) — одним проходом. Длиннее (до 30 с) — кусками
по 81 кадр с перекрытием 5 кадров (previous_frames), сдвигом позы на 76 кадров и ColorTransfer
хвоста к последнему кадру прошлого куска — ровно как в официальном шаблоне ComfyUI
«SCAIL-2: Character Replacement» (Base + Extend).

Внутри — те же нативные ноды ComfyUI, что в официальном шаблоне:
  CheckpointLoaderSimple(sam3.1) → CLIPTextEncode ×2 → SAM3_VideoTrack ×2 (донор и фото)
  → SCAIL2ColoredMask(replacement_mode) → WanSCAILToVideo → SamplerCustom (euler, simple)
  → VAEDecode → [ColorTransfer для кусков 2+] → CreateVideo
  UNETLoader → [DPO LoRA] → [Relight LoRA] → [lightx2v LoRA в турбо] → ModelSamplingSD3
  CLIPLoader(umt5, wan) → CLIPTextEncode (промпт, негатив); CLIPVisionLoader → CLIPVisionEncode(фото)
"""
import gc
import logging
import math
import time

import torch

from . import downloader

log = logging.getLogger("Neron.SCAIL")
TAG = "[Neron SCAIL]"

CHUNK_FRAMES = 81        # один кусок: 81 кадр (сетка 4n+1, ≈ 3.4 с при 24 к/с)
OVERLAP = 5              # перекрытие с прошлым куском (previous_frame_count в SCAIL-2)
STEP = CHUNK_FRAMES - OVERLAP  # 76 новых кадров за кусок
MIN_FRAMES = 5
DEFAULT_FPS = 24.0
MIN_SECONDS = 1.0
DEFAULT_SECONDS = 5.0
MAX_SECONDS = 30.0

# В официальном шаблоне SCAIL-2 негатив пустой; модель обучена на подробных английских описаниях
# итогового видео (кто в кадре, одежда, что делает, предметы вокруг). С пустым промптом SCAIL-2 часто
# тянет фон с фото героя вместо фона донора — поэтому пустой prompt в режиме замены движок заполняет
# сам (caption.py: фото героя + кадры донора → описание итогового видео, если есть vision-модель).
PROMPT_DEFAULT = ""
NEGATIVE_DEFAULT = ""

QUALITY_TURBO = "⚡ Турбо — 6 шагов + LoRA (int8) / ⚡ Turbo — 6 steps + LoRA (int8)"
QUALITY_MAX = "🎯 Максимум — 40 шагов, fp16 + DPO (без дистилла) / 🎯 Maximum — 40 steps, fp16 + DPO (no distill)"
QUALITY_CHOICES = [QUALITY_TURBO, QUALITY_MAX]

SIZE_AUTO = "🤖 авто по донору · 512p / 🤖 auto from donor · 512p"
SIZE_AUTO_704 = "🤖 авто по донору · 704p / 🤖 auto from donor · 704p"
SIZE_PORTRAIT = "📱 512×896 · портрет / 📱 512×896 · portrait"
SIZE_LANDSCAPE = "🖥 896×512 · альбом / 🖥 896×512 · landscape"
SIZE_PORTRAIT_704 = "📱 704×1280 · портрет 704p / 📱 704×1280 · portrait 704p"
SIZE_LANDSCAPE_704 = "🖥 1280×704 · альбом 704p / 🖥 1280×704 · landscape 704p"
SIZE_MANUAL = "🔧 свой размер / 🔧 custom size"
SIZE_PRESETS = {
    SIZE_PORTRAIT: (512, 896),
    SIZE_LANDSCAPE: (896, 512),
    SIZE_PORTRAIT_704: (704, 1280),
    SIZE_LANDSCAPE_704: (1280, 704),
}
SIZE_CHOICES = [SIZE_AUTO, SIZE_AUTO_704, SIZE_PORTRAIT, SIZE_LANDSCAPE, SIZE_PORTRAIT_704,
                SIZE_LANDSCAPE_704, SIZE_MANUAL]

SORT_CHOICES = ["left_to_right", "area", "none"]

# этапы для панели ноды (RU / EN — панель переводит по « / »)
ST_VIDEO = "Читаю видео донора / Reading driving video"
ST_TEXT = "Текст / Text"
ST_MODEL = "Загрузка модели / Loading model"
ST_MASKS = "Маски SAM3 / SAM3 masks"
ST_GEN = "Генерация / Generating"
ST_DECODE = "Раскодировка / Decoding"
ST_BUILD = "Сборка видео / Building video"
ST_DONE = "Готово / Done"


class FriendlyError(RuntimeError):
    """Ошибка, которую человек поймёт: что случилось и что сделать, на двух языках."""


# ---------------- служебное ----------------

def send(stage, i=0, total=0):
    try:
        from server import PromptServer
        PromptServer.instance.send_sync("neron_scail.progress", {"stage": stage, "i": int(i), "total": int(total)})
    except Exception:
        pass


def _chunk_stage(base, ci, n):
    """«Генерация / Generating» → «Кусок 2/3 · Генерация / Chunk 2/3 · Generating» (если кусков больше одного)."""
    if n <= 1:
        return base
    ru, _, en = str(base).partition(" / ")
    return f"Кусок {ci + 1}/{n} · {ru} / Chunk {ci + 1}/{n} · {en or ru}"


def free_memory(reason=""):
    """Выгружает модели и чистит VRAM/RAM (не трогает файлы — только память)."""
    if reason:
        log.info("%s память: %s", TAG, reason)
    try:
        import comfy.model_management as mm
        mm.unload_all_models()
        mm.cleanup_models()
    except Exception as e:
        log.warning("%s unload_all_models: %s", TAG, e)
    gc.collect()
    try:
        import comfy.model_management as mm
        mm.soft_empty_cache(force=True)
    except Exception as e:
        log.warning("%s soft_empty_cache: %s", TAG, e)
    if torch.cuda.is_available():
        try:
            torch.cuda.synchronize()
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
        except Exception as e:
            log.warning("%s cuda cleanup: %s", TAG, e)


def _is_oom(e):
    # явные типы (torch: CUDA/XPU OutOfMemoryError) + текст ошибки для нестандартных обёрток
    if isinstance(e, MemoryError):
        return True
    for cls in (getattr(torch, "OutOfMemoryError", None), getattr(getattr(torch, "cuda", None), "OutOfMemoryError", None)):
        if cls is not None and isinstance(e, cls):
            return True
    s = str(e).lower()
    return "out of memory" in s or ("alloc" in s and "memory" in s)


def _node(name, **kw):
    """Прямой вызов нативной ноды ComfyUI (и V1-, и V3-ноды). Возвращает кортеж выходов."""
    try:
        import nodes as comfy_nodes
    except Exception as e:
        raise FriendlyError(f"{TAG} ComfyUI не загружен: {e}")
    cls = comfy_nodes.NODE_CLASS_MAPPINGS.get(name)
    if cls is None:
        raise FriendlyError(f"{TAG} В ComfyUI нет ноды «{name}» — нужно свежее ядро ComfyUI с поддержкой SCAIL-2 "
                            f"(0.49+, PR #14373).\n\nEN: This ComfyUI kernel has no «{name}» node — update ComfyUI.")
    inst = cls()
    out = getattr(inst, "execute")(**kw) if hasattr(inst, "execute") else getattr(inst, cls.FUNCTION)(**kw)
    if hasattr(out, "args"):
        return tuple(out.args)
    return out if isinstance(out, tuple) else (out,)


# ---------------- размеры, кадры и куски ----------------

def _clamp(v, lo, hi):
    return max(lo, min(hi, int(v)))


def _round32(v):
    return max(32, int(round(float(v) / 32.0)) * 32)


def _auto_size(donor_hw, short_side):
    """Форма как у донора: короткая сторона short_side, обе стороны кратны 32, длинная ≤ 2×short."""
    dh, dw = int(donor_hw[0]), int(donor_hw[1])
    if dw <= 0 or dh <= 0 or dw == dh:
        return int(short_side), int(short_side)
    long_side = _round32(short_side * max(dw, dh) / float(min(dw, dh)))
    long_side = min(long_side, 1536 if short_side > 512 else 1024)
    long_side = max(long_side, short_side)
    return (int(short_side), int(long_side)) if dw > dh else (int(long_side), int(short_side))


def resolve_size(size, donor_hw, width=896, height=512):
    """Размер кадра: пресет, «авто по донору» (короткая сторона 512 / 704, кратно 32) или ручной."""
    preset = SIZE_PRESETS.get(str(size))
    if preset is not None:
        return int(preset[0]), int(preset[1])
    if str(size) == SIZE_AUTO_704:
        return _auto_size(donor_hw, 704)
    if str(size) == SIZE_AUTO:
        return _auto_size(donor_hw, 512)
    return _clamp(_round32(width), 128, 1536), _clamp(_round32(height), 128, 1536)


def frames_for(seconds, fps, avail=None):
    """Сколько кадров ролика нужно: секунды × fps, но не больше доступных кадров донора."""
    target = max(1, int(round(float(seconds) * float(fps))))
    if avail is not None:
        target = min(target, max(0, int(avail)))
    return max(0, int(target))


def _grid(n):
    """Длина куска по сетке модели 4n+1 (от 1 до 81 кадра), не меньше n."""
    return 4 * math.ceil((max(1, int(n)) - 1) / 4) + 1


def plan_chunks(total):
    """План кусков SCAIL-2: первый кусок до 81 кадра, следующие — по 81 кадру с перекрытием 5
    (сдвиг позы 76 кадров) и предыдущим куском как якорем; последний кусок укорачивается под
    остаток. Сумма новых кадров всегда ≥ total, хвост срезается.
    Возвращает список {"length": L, "offset": offset_в_доноре, "overlap": сколько кадров якоря}."""
    total = int(total)
    if total < MIN_FRAMES:
        return []
    plan = []
    filled = 0
    while filled < total:
        if filled == 0:
            length = CHUNK_FRAMES if total > CHUNK_FRAMES else _grid(total)
            offset, overlap = 0, 0
        else:
            need = total - filled
            length = min(CHUNK_FRAMES, _grid(OVERLAP + need))
            offset, overlap = filled - OVERLAP, OVERLAP
        plan.append({"length": int(length), "offset": int(offset), "overlap": int(overlap)})
        filled += length - overlap
    return plan


def _trim_audio(audio, n_samples):
    """Звук донора, подрезанный (или добитый тишиной) ровно под длину ролика."""
    if audio is None or n_samples <= 0:
        return None
    try:
        wf = audio["waveform"]
        sr = int(audio["sample_rate"])
        wf = wf[..., :n_samples]
        if wf.shape[-1] < n_samples:
            pad = torch.zeros(*wf.shape[:-1], n_samples - wf.shape[-1], dtype=wf.dtype, device=wf.device)
            wf = torch.cat([wf, pad], dim=-1)
        return {"waveform": wf.contiguous(), "sample_rate": sr}
    except Exception as e:
        log.warning("%s звук донора не приложился: %s", TAG, e)
        return None


# ---------------- основной проход ----------------

def generate(photo, video, prompt, seconds, size, quality, seed, width, height, steps, cfg, shift,
             pose_strength, pose_start, pose_end, dpo_lora, relight_lora, skip_sec, keep_audio, negative,
             sam3_video_object="human", sam3_image_object="human", object_indices="", sort_by="left_to_right",
             replacement=True, color_lock=1.0, auto_prompt=True, idea=""):
    """Возвращает (video, frames, fps, report_lines, audio) — audio = дорожка донора, приложенная к ролику."""
    t0 = time.time()
    if photo is None:
        raise FriendlyError(f"{TAG} Подключи вход photo — фото нового героя (LoadImage → photo).\n\n"
                            f"EN: Wire the new hero photo into the photo input (LoadImage → photo).")
    if video is None:
        raise FriendlyError(f"{TAG} Подключи вход video — видео-донор, где меняем героя (LoadVideo → video).\n\n"
                            f"EN: Wire the driving video into the video input (LoadVideo → video).")

    # ---- модели: только нужный пакет ----
    pack_id = "max" if str(quality or "").startswith("🎯") else "turbo"
    found, missing = downloader.resolve(pack_id)
    if missing:
        _, pack = downloader.get_pack(pack_id)
        raise FriendlyError(f"{TAG} Не хватает моделей SCAIL-2 ({pack['title']}):\n  • " + "\n  • ".join(missing) +
                            f"\n\nНажми «📥 Модели» в панели ноды ({pack.get('known_size_note', '')}) — она скачает только "
                            f"недостающее.\n\nEN: Missing SCAIL-2 models. Click «📥 Models» on the node — it "
                            f"downloads only what is missing.")

    seconds = max(MIN_SECONDS, min(MAX_SECONDS, float(seconds or DEFAULT_SECONDS)))
    skip = max(0.0, float(skip_sec or 0.0))
    if float(pose_start) > float(pose_end):
        raise FriendlyError(f"{TAG} pose_start ({pose_start}) больше pose_end ({pose_end}) — окно движения должно "
                            f"начинаться раньше, чем заканчиваться.\n\nEN: pose_start must not be greater than pose_end.")
    replacement = bool(replacement)

    # ---- 1. видео-донор: читаем только нужный кусок (skip_sec … skip_sec + seconds) ----
    send(ST_VIDEO)
    trimmed = False
    src = video
    if hasattr(video, "as_trimmed"):
        try:
            t = video.as_trimmed(skip, seconds + 0.75, strict_duration=False)
            if t is not None:
                src = t
                trimmed = True
        except Exception as e:
            log.warning("%s обрезка донора не вышла (%s) — читаю как есть", TAG, e)
    try:
        comp = src.get_components()
        frames = comp.images
        fps = float(comp.frame_rate) if comp.frame_rate else DEFAULT_FPS
        audio = comp.audio
        del comp, src
    except FriendlyError:
        raise
    except Exception as e:
        raise FriendlyError(f"{TAG} Не удалось прочитать видео-донор: {e}\n\nEN: Could not read the driving video: {e}")
    if not isinstance(frames, torch.Tensor) or frames.ndim != 4:
        raise FriendlyError(f"{TAG} Видео-донор не удалось прочитать как кадры (нужен обычный видеофайл).\n\n"
                            f"EN: The driving video could not be read as frames.")
    if skip > 0 and not trimmed:
        frames = frames[int(round(skip * fps)):]
        if keep_audio and audio is not None:
            start_sample = round(skip * audio["sample_rate"])
            audio = {**audio, "waveform": audio["waveform"][..., start_sample:]}
    n_src = int(frames.shape[0])
    wanted = frames_for(seconds, fps)
    total = min(wanted, n_src)
    if total < MIN_FRAMES:
        raise FriendlyError(f"{TAG} Видео-донор слишком короткий: после пропуска {skip:g} с осталось кадров: {n_src} "
                            f"при {fps:.2f} к/с, а нужно минимум {MIN_FRAMES}. Уменьши «начать с секунды» или возьми донор "
                            f"подлиннее.\n\nEN: The driving video is too short: {n_src} frames left after skipping {skip:g} s "
                            f"at {fps:.2f} fps, need at least {MIN_FRAMES}. Lower skip_sec or pick a longer video.")
    plan = plan_chunks(total)
    n_chunks = len(plan)
    if n_src < wanted:
        log.info("%s донор короче запрошенного — беру %d кадров (%.2f с)", TAG, total, total / fps)
    donor = frames[:total]
    donor_hw = (int(donor.shape[1]), int(donor.shape[2]))
    del frames
    w, h = resolve_size(size, donor_hw, width, height)
    size_warn = ""
    if donor_hw[1] != donor_hw[0] and w != h and (donor_hw[1] > donor_hw[0]) != (w > h):
        size_warn = (f"⚠ размер {w}×{h} не совпадает с ориентацией донора {donor_hw[1]}×{donor_hw[0]}: кадр донора "
                     f"обрезается по центру — голова может срезаться. Лучше «🤖 авто по донору».\n"
                     f"EN: frame {w}×{h} orientation differs from donor {donor_hw[1]}×{donor_hw[0]} — center crop may cut "
                     f"the head; pick auto from donor.")
        log.warning("%s %s", TAG, size_warn.replace("\n", " "))

    # ---- 2. модели и текст ----
    send(ST_TEXT)
    n_steps = int(steps or 0)
    if n_steps <= 0:
        n_steps = 40 if pack_id == "max" else 6
    cfg_v = float(cfg or 0.0)
    if cfg_v <= 0.0:
        cfg_v = 5.0 if pack_id == "max" else 1.0
    shift_v = float(shift if shift is not None else 5.0)

    photo_rgb = photo[..., :3].detach().float().cpu() if hasattr(photo, "detach") else photo[..., :3].float()
    if photo_rgb.ndim == 3:
        photo_rgb = photo_rgb.unsqueeze(0)
    if photo_rgb.shape[0] > 6:
        photo_rgb = photo_rgb[:6]
    photo_hw = (int(photo_rgb.shape[1]), int(photo_rgb.shape[2]))

    # Пустой prompt в режиме замены → описание итогового видео по фото героя и кадрам донора
    # (SCAIL-2 без описания сцены часто тянет фон с фото героя вместо фона видео-донора).
    prompt_txt = str(prompt or "").strip()      # «Сцена» — техническое описание фото + донора
    idea_txt = str(idea or "").strip()          # «Пожелание» пользователя (любой язык)
    prompt_final = prompt_txt
    prompt_auto = False
    idea_used = False
    prompt_note = ""
    if not prompt_txt and (replacement or idea_txt) and (auto_prompt or idea_txt):
        send(ST_TEXT)
        try:
            from . import caption as C
            cap = C.caption_tensors(photo_rgb, donor, fps=fps, skip=skip, seconds=seconds)
            prompt_txt = str(cap.get("prompt") or "").strip()
            prompt_final = prompt_txt
            prompt_auto = bool(prompt_txt)
            log.info("%s авто-сцена (%.1f с%s): %s", TAG, float(cap.get("seconds") or 0.0),
                     ", из кэша" if cap.get("cached") else "", prompt_txt)
        except Exception as e:
            prompt_note = ("⚠ авто-описание сцены не вышло (" + str(e).split("\n")[0] + ") — иду с пустым промптом.\n"
                           "EN: auto scene caption failed — running with an empty prompt.")
            log.warning("%s авто-описание сцены не вышло: %s", TAG, e)
    if idea_txt:
        send(ST_TEXT)
        try:
            from . import caption as C
            comp = C.compose_prompt(prompt_txt, idea_txt)
            merged = str(comp.get("prompt") or "").strip()
            if merged:
                prompt_final = merged
                idea_used = True
                log.info("%s пожелание «%s» → промпт (%.1f с%s): %s", TAG, idea_txt,
                         float(comp.get("seconds") or 0.0), ", из кэша" if comp.get("cached") else "", merged)
        except Exception as e:
            log.warning("%s пожелание не применено: %s", TAG, e)
            prompt_note = (prompt_note + "\n" if prompt_note else "") + (
                "⚠ пожелание не получилось применить (" + str(e).split("\n")[0] + ") — промпт без него.\n"
                "EN: could not apply the wish — running with the prompt without it.")
    if not prompt_final and idea_txt and all(ord(ch) < 128 for ch in idea_txt):
        prompt_final = idea_txt
    if not prompt_final and (replacement or idea_txt):
        prompt_note = prompt_note or (
            "⚠ промпт пустой: SCAIL-2 может подставить фон с фото героя вместо фона донора. Опиши итоговое видео "
            "по-английски, нажми «✨ Заполнить сцену» или напиши пожелание.\n"
            "EN: empty prompt — SCAIL-2 may copy the photo background instead of the donor's; describe the output "
            "video, press «✨ Fill scene» or write a wish.")

    ref_track = None
    try:
        import comfy.utils as cu
        clip = _node("CLIPLoader", clip_name=found["clip"], type="wan", device="default")[0]
        pos = _node("CLIPTextEncode", clip=clip, text=prompt_final)[0]
        neg = _node("CLIPTextEncode", clip=clip, text=str(negative or ""))[0]
        del clip

        send(ST_MODEL)
        model_base = _node("UNETLoader", unet_name=found["unet"], weight_dtype="default")[0]
        n_loras = []
        if found.get("lora_dpo") and float(dpo_lora or 0.0) > 0.0:
            model_base = _node("LoraLoaderModelOnly", model=model_base, lora_name=found["lora_dpo"],
                               strength_model=float(dpo_lora))[0]
            n_loras.append(f"DPO {float(dpo_lora):g}")
        if replacement and found.get("lora_relight") and float(relight_lora or 0.0) > 0.0:
            model_base = _node("LoraLoaderModelOnly", model=model_base, lora_name=found["lora_relight"],
                               strength_model=float(relight_lora))[0]
            n_loras.append(f"relight {float(relight_lora):g}")
        if pack_id == "turbo" and found.get("lora"):
            model_base = _node("LoraLoaderModelOnly", model=model_base, lora_name=found["lora"],
                               strength_model=0.8)[0]
            n_loras.append("lightx2v 0.8")
        model = _node("ModelSamplingSD3", model=model_base, shift=shift_v)[0]

        sigmas = _node("BasicScheduler", model=model_base, scheduler="simple", steps=int(n_steps), denoise=1.0)[0]
        sampler = _node("KSamplerSelect", sampler_name="euler")[0]
        vae = _node("VAELoader", vae_name=found["vae"])[0]
        clip_vision = _node("CLIPVisionLoader", clip_name=found["clip_vision"])[0]
        clip_vis = _node("CLIPVisionEncode", clip_vision=clip_vision, image=photo_rgb, crop="none")[0]
        del clip_vision

        # ---- 3. SAM3: маска нового героя на фото (один раз) и маски донора по кускам ----
        sam3_model, sam3_clip, _sam3_vae = _node("CheckpointLoaderSimple", ckpt_name=found["sam3"])
        cond_ref = _node("CLIPTextEncode", clip=sam3_clip,
                         text=str(sam3_image_object or "human").strip() or "human")[0]
        cond_drv = _node("CLIPTextEncode", clip=sam3_clip,
                         text=str(sam3_video_object or "human").strip() or "human")[0]
        del sam3_clip, _sam3_vae
        send(_chunk_stage(ST_MASKS, 0, n_chunks) if n_chunks > 1 else ST_MASKS)
        ref_track = _node("SAM3_VideoTrack", images=photo_rgb, model=sam3_model, conditioning=cond_ref,
                          detection_threshold=0.5, max_objects=4, detect_interval=1)[0]

        base_seed = int(seed) & 0xFFFFFFFFFFFFFFFF
        out_frames = None
        filled = 0
        prev_seg = None        # выход прошлого куска → previous_frames (якорь 5 кадров)
        for ci, ch in enumerate(plan):
            L, off, ov = int(ch["length"]), int(ch["offset"]), int(ch["overlap"])
            cstage = lambda base, _ci=ci: _chunk_stage(base, _ci, n_chunks)

            # поза куска: кадры донора [off, off+L), ресайз с центр-кропом под w×h (как ResizeImageMaskNode)
            piece = donor[off:off + L]
            if int(piece.shape[0]) < L:
                pad = piece[-1:].expand(L - int(piece.shape[0]), -1, -1, -1)
                piece = torch.cat([piece, pad], dim=0)
            pose = cu.common_upscale(piece[..., :3].float().movedim(-1, 1), w, h, "area", "center").movedim(1, -1).contiguous()
            del piece

            send(cstage(ST_MASKS))
            drv_track = _node("SAM3_VideoTrack", images=pose, model=sam3_model, conditioning=cond_drv,
                              detection_threshold=0.5, max_objects=4, detect_interval=1)[0]
            mask_video, ref_mask = _node("SCAIL2ColoredMask", driving_track_data=drv_track, ref_track_data=ref_track,
                                         object_indices=str(object_indices or "").strip(),
                                         sort_by=str(sort_by or "left_to_right"),
                                         replacement_mode=bool(replacement))
            del drv_track

            # ---- 4. conditioning SCAIL-2 + сэмплинг ----
            kw = dict(positive=pos, negative=neg, vae=vae, width=int(w), height=int(h), length=int(L),
                      batch_size=1, pose_video=pose, pose_video_mask=mask_video,
                      replacement_mode=bool(replacement), pose_strength=float(pose_strength),
                      pose_start=float(pose_start), pose_end=float(pose_end),
                      reference_image=photo_rgb, reference_image_mask=ref_mask,
                      clip_vision_output=clip_vis, video_frame_offset=0, previous_frame_count=OVERLAP)
            if prev_seg is not None:
                kw["previous_frames"] = prev_seg
            positive, negative_c, latent, _off_next = _node("WanSCAILToVideo", **kw)
            del kw, pose, mask_video, ref_mask

            send(cstage(ST_GEN), 0, n_steps)
            cseed = (base_seed + ci) & 0xFFFFFFFFFFFFFFFF
            samples = _node("SamplerCustom", model=model, add_noise=True, noise_seed=cseed, cfg=cfg_v,
                            positive=positive, negative=negative_c, sampler=sampler, sigmas=sigmas,
                            latent_image=latent)[0]
            del positive, negative_c, latent

            # ---- 5. декод и склейка (как Base + Extend в официальном шаблоне) ----
            send(cstage(ST_DECODE))
            dec = _node("VAEDecode", samples=samples, vae=vae)[0]
            del samples
            dec = dec[0].detach().to("cpu").float().contiguous() if dec.ndim == 5 else dec.detach().to("cpu").float().contiguous()
            if out_frames is None:
                out_frames = torch.empty((int(total), int(h), int(w), 3), dtype=dec.dtype, device="cpu")
            if ov == 0:
                take = min(int(dec.shape[0]), int(total) - filled)
                if take > 0:
                    out_frames[filled:filled + take].copy_(dec[:take])
                    filled += take
                prev_seg = dec
            else:
                seg = dec[ov:]
                if prev_seg is not None and float(color_lock or 0.0) > 0.0 and seg.shape[0] > 0:
                    try:
                        seg = _node("ColorTransfer", image_target=seg, image_ref=prev_seg[-1:],
                                    method="reinhard_lab", source_stats={"source_stats": "per_frame"},
                                    strength=float(color_lock))[0]
                    except Exception as e:
                        log.warning("%s ColorTransfer не сработал (%s) — беру кадры как есть", TAG, e)
                take = min(int(seg.shape[0]), int(total) - filled)
                if take > 0:
                    out_frames[filled:filled + take].copy_(seg[:take])
                    filled += take
                if ci + 1 < n_chunks:
                    prev_seg = seg
                del seg
            del dec
            if ci + 1 < n_chunks:
                try:
                    torch.cuda.empty_cache()
                except Exception:
                    pass

        del donor, sigmas, sampler, pos, neg, photo_rgb, ref_track, model, model_base, vae, clip_vis, cond_ref, cond_drv
        del sam3_model, prev_seg
        if out_frames is None or filled < int(total):
            raise FriendlyError(f"{TAG} Не удалось собрать ролик: получилось {filled} кадров из {total}.\n\n"
                                f"EN: Could not assemble the clip: got {filled} of {total} frames.")
        out_frames = out_frames[:filled]
    except FriendlyError:
        free_memory("после ошибки")
        raise
    except Exception as e:
        free_memory("после ошибки")
        if _is_oom(e):
            raise FriendlyError(f"{TAG} Не хватило памяти ({e}). Попробуй размер «🤖 авто по донору · 512p» или "
                                f"«📱 512×896», режим «⚡ Турбо», длительность поменьше или закрой тяжёлые программы.\n\n"
                                f"EN: Out of memory — try auto 512p / 512×896, Turbo mode, shorter length or close "
                                f"other apps.")
        raise

    # ---- 6. видео (+ звук донора на всю длину, если есть) ----
    send(ST_BUILD)
    out_audio = None
    if keep_audio and audio is not None:
        out_audio = _trim_audio(audio, int(round(total / fps * float(audio.get("sample_rate", 48000) or 48000))))
    video_out = _node("CreateVideo", images=out_frames, fps=float(fps), audio=out_audio)[0]

    mode_txt = "🎯 максимум / maximum (40 шагов, fp16)" if pack_id == "max" else "⚡ турбо / turbo (6 шагов, int8)"
    loras_txt = ", ".join(n_loras) if n_loras else "без LoRA"
    if n_chunks > 1:
        chunks_txt = f"кусков {n_chunks} (" + " + ".join(str(c["length"]) for c in plan) + ")"
        seed_txt = f"сид {int(seed)} (+0…+{n_chunks - 1} по кускам)"
    else:
        chunks_txt = "один проход"
        seed_txt = f"сид {int(seed)}"
    report = [
        f"SCAIL-2 · {'🎭 замена героя / replacement' if replacement else '🎞 анимация фото / animation'} · "
        f"цвет между кусками: {float(color_lock):.0%}",
        f"{mode_txt} · {w}×{h} · {total} кадров ({total / fps:.2f} с при {fps:.2f} к/с) · {n_steps} шагов, "
        f"cfg {cfg_v:g}, shift {shift_v:g} · LoRA: {loras_txt}",
        f"Донор: {n_src} кадров" + (f" (пропуск {skip:g} с)" if skip else "") + f", взято {total} · {chunks_txt}; фото: "
        f"{photo_hw[1]}×{photo_hw[0]}; {seed_txt}",
    ]
    if idea_txt:
        report.append(f"Пожелание: {idea_txt}" + ("" if idea_used else " (не применено)"))
    report.append(f"Промпт{'-авто' if prompt_auto else ''}{' + пожелание' if idea_used else ''}: "
                  f"{prompt_final or '(пустой)'}")
    report.append(f"Модели: {found['unet']}; SAM3: {found['sam3']} (донор «{sam3_video_object or 'human'}», "
                  f"фото «{sam3_image_object or 'human'}»)")
    if size_warn:
        report.append(size_warn)
    if prompt_note:
        report.append(prompt_note)
    report.append(f"Время: {time.time() - t0:.1f} с" + ("; звук донора приложен" if out_audio is not None else ""))
    send(ST_DONE)
    free_memory("после генерации")
    return video_out, out_frames, float(fps), report, out_audio
