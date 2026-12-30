# -*- coding: utf-8 -*-
"""Автодокачка моделей для 🎬 Neron H3 Cinema (самодостаточно, без соседних пакетов, без токенов).

Всё качается с публичных (не gated) репозиториев: Comfy-Org/MiniMax-H3, Comfy-Org/RelayVSR,
fal/MiniMax-H3-Realism-People-LoRA, Zakyrie/minimax-h3-beauty-clarity-enhancer, madebyollin/taehv.
.part + докачка с места обрыва (HTTP Range) + проверка размера. Чужие файлы не трогаются.
"""

import logging
import os
import shutil
import time
import urllib.error
import urllib.request

log = logging.getLogger("Neron.H3.Cinema.Install")
TAG = "[H3 Cinema]"

BASE_H3 = "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/"
LIGHTX2V = "https://huggingface.co/lightx2v/Minimax-h3-Turbo/resolve/main/"
RELAY = "https://huggingface.co/Comfy-Org/RelayVSR/resolve/main/"
REALISM = "https://huggingface.co/fal/MiniMax-H3-Realism-People-LoRA/resolve/main/"
ENHANCER = "https://huggingface.co/Zakyrie/minimax-h3-beauty-clarity-enhancer/resolve/main/"
TAEH3_URL = ("https://github.com/madebyollin/taehv/raw/"
             "62f7591f59dfbb4c3c02b7a621d180a9eeaba26c/safetensors/taeh3.safetensors")
RESERVE_BYTES = 2 * 1024 ** 3

# имя файла -> (папка моделей, размер в байтах, полный URL)
MANIFEST = {
    # --- H3 (база) ---
    "minimax_h3_fl2va_pruned_int8_convrot.safetensors": (
        "diffusion_models", 20970379616, BASE_H3 + "diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"),
    "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors": (
        "text_encoders", 15687142551, BASE_H3 + "text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"),
    "minimax_h3_video_vae_fp16.safetensors": (
        "vae", 5207808496, BASE_H3 + "vae/minimax_h3_video_vae_fp16.safetensors"),
    "minimax_h3_audio_vae_fp32.safetensors": (
        "vae", 605254808, BASE_H3 + "vae/minimax_h3_audio_vae_fp32.safetensors"),
    "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors": (
        "loras", 1956193000, LIGHTX2V + "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors"),
    # --- LoRA качества (маленькие, бесплатные, не gated) ---
    "h3-realism-people-t2v-i2v-r2v.safetensors": (
        "loras", 131229656, REALISM + "h3-realism-people-t2v-i2v-r2v.safetensors"),
    "MiniMaxH3_Enhancer_minimaxh3_3432130_epoch_5.safetensors": (
        "loras", 310170072, ENHANCER + "MiniMaxH3_Enhancer_minimaxh3_3432130_epoch_5.safetensors"),
    "MiniMaxH3_Enhancer_minimaxh3_3432130_epoch_10.safetensors": (
        "loras", 310170072, ENHANCER + "MiniMaxH3_Enhancer_minimaxh3_3432130_epoch_10.safetensors"),
    # --- Превью-декодер TAEH3 (22,7 МБ, MIT) ---
    "taeh3.safetensors": ("vae_approx", 22709752, TAEH3_URL),
    # --- RelayVSR x2 (апскейл 2K, Apache-2.0, родные ноды ComfyUI) ---
    "relayvsr_x2_lightx2v_int8_convrot.safetensors": (
        "diffusion_models", 5163295248, RELAY + "diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors"),
    "relayvsr_flash_vae_x2_fp32.safetensors": (
        "vae", 127759464, RELAY + "vae/relayvsr_flash_vae_x2_fp32.safetensors"),
    # --- Motion Fix: MiniMax H3 Temporal Upscaler V2 (De-Smear) + Sol-H3-VAE ---
    # Веса апскейлера: CC BY-NC 4.0 (некоммерческое использование / для сообщества), автор BobMcoy / HyRo34.
    "minimax_h3_temporal_upscaler_4x_desmear_v2_bf16.safetensors": (
        "h3_temporal_models", 691023816,
        "https://huggingface.co/BobMcoy/MinimaxH3_Temporal_Upscaler4x/resolve/main/minimax_h3_temporal_upscaler_4x_desmear_v2_bf16.safetensors"),
    "minimax_h3_sol_vae_int8_convrot.safetensors": (
        "vae", 1988306504, BASE_H3 + "vae/minimax_h3_sol_vae_int8_convrot.safetensors"),
    # --- Face Detail: SeedVR2 (Apache-2.0, Comfy-Org/SeedVR2, без токенов) ---
    "seedvr2_3b_int8_convrot.safetensors": (
        "diffusion_models", 3458259704,
        "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_3b_int8_convrot.safetensors"),
    "seedvr2_7b_sharp_int8_convrot.safetensors": (
        "diffusion_models", 8334897976,
        "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_7b_sharp_int8_convrot.safetensors"),
    "seedvr2_ema_vae_fp16.safetensors": (
        "vae", 501324814,
        "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/vae/seedvr2_ema_vae_fp16.safetensors"),
}

# группы для удобства
H3_FILES = [
    "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
    "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
    "minimax_h3_video_vae_fp16.safetensors",
    "minimax_h3_audio_vae_fp32.safetensors",
    "minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors",
]
REALISM_LORA = "h3-realism-people-t2v-i2v-r2v.safetensors"
ENHANCER_LORA = "MiniMaxH3_Enhancer_minimaxh3_3432130_epoch_5.safetensors"
TAEH3_FILE = "taeh3.safetensors"
RELAY_UNET = "relayvsr_x2_lightx2v_int8_convrot.safetensors"
RELAY_VAE = "relayvsr_flash_vae_x2_fp32.safetensors"
TEMPORAL_FILE = "minimax_h3_temporal_upscaler_4x_desmear_v2_bf16.safetensors"
SOL_VAE = "minimax_h3_sol_vae_int8_convrot.safetensors"
TEMPORAL_PACK = "Minimax-H3-Temporal-Latent-Upscaler"
SEEDVR_3B = "seedvr2_3b_int8_convrot.safetensors"
SEEDVR_7B = "seedvr2_7b_sharp_int8_convrot.safetensors"
SEEDVR_VAE = "seedvr2_ema_vae_fp16.safetensors"
YUNET_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
YUNET_SIZE = 232589


def base(name):
    return str(name or "").replace("\\", "/").split("/")[-1]


def names_for(kind):
    return [n for n, (k, _s, _u) in MANIFEST.items() if k == kind]


def _dest_dir(kind):
    import folder_paths
    paths = folder_paths.get_folder_paths(kind) or []
    d = paths[0] if paths else os.path.join(folder_paths.models_dir, kind)
    os.makedirs(d, exist_ok=True)
    return d


def locate(kind, name):
    import folder_paths
    try:
        return folder_paths.get_full_path(kind, name)
    except Exception:
        return None


def missing(names):
    out = []
    for n in names:
        entry = MANIFEST.get(base(n))
        if entry and not locate(entry[0], base(n)) and base(n) not in out:
            out.append(base(n))
    return out


def _download(name):
    kind, size, url = MANIFEST[name]
    dest_dir = _dest_dir(kind)
    final = os.path.join(dest_dir, name)
    part = final + ".part"
    last_err = None
    for attempt in range(8):
        pos = os.path.getsize(part) if os.path.exists(part) else 0
        if pos > size:
            os.remove(part)
            pos = 0
        if pos == size:
            break
        free = shutil.disk_usage(dest_dir).free
        if free < (size - pos) + RESERVE_BYTES:
            raise RuntimeError(
                f"Не хватает места на диске для {name}: нужно ещё ~{(size - pos + RESERVE_BYTES) / 1e9:.1f} ГБ, "
                f"свободно {free / 1e9:.1f} ГБ.")
        headers = {"User-Agent": "neron-h3-cinema-installer/1.0"}
        if pos:
            headers["Range"] = "bytes=%d-" % pos
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60) as resp:
                if pos and getattr(resp, "status", 200) != 206:
                    pos = 0
                with open(part, "ab" if pos else "wb") as out:
                    t0, b0 = time.time(), pos
                    last_log = t0
                    while True:
                        chunk = resp.read(1 << 20)
                        if not chunk:
                            break
                        out.write(chunk)
                        pos += len(chunk)
                        now = time.time()
                        if now - last_log >= 5.0:
                            sp = (pos - b0) / max(1e-6, now - t0)
                            eta = (size - pos) / sp if sp > 0 else 0
                            log.info("%s качаю %s: %.2f / %.2f ГБ (%.0f%%) · %.1f МБ/с · осталось ~%d с",
                                     TAG, name, pos / 1e9, size / 1e9, 100.0 * pos / size, sp / 1e6, int(eta))
                            last_log = now
        except urllib.error.HTTPError as e:
            if e.code == 416:
                try:
                    os.remove(part)
                except OSError:
                    pass
                last_err = e
                continue
            if 400 <= e.code < 500 and e.code not in (408, 429):
                raise RuntimeError(f"Сервер ответил {e.code} на запрос файла {name}.")
            last_err = e
        except Exception as e:
            last_err = e
        if os.path.exists(part) and os.path.getsize(part) == size:
            break
        log.warning("%s %s: попытка %d не дошла до конца (%s), продолжаю с места обрыва",
                    TAG, name, attempt + 1, last_err)
        time.sleep(min(30, 2 ** attempt))
    if not os.path.exists(part) or os.path.getsize(part) != size:
        raise RuntimeError(f"Не удалось докачать {name} ({last_err or 'обрыв связи'}). "
                           f"Начатое сохранено в .part — при следующем запуске докачаю с того же места.")
    os.replace(part, final)
    log.info("%s скачано: %s", TAG, final)


def ensure(names):
    """Докачивает недостающее из справочника и ждёт конца. Бросает RuntimeError с понятным текстом."""
    todo = missing(names)
    if not todo:
        return
    for n in todo:
        log.info("%s не хватает модели %s — докачиваю с Hugging Face…", TAG, n)
        _download(n)
