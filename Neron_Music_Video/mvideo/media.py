# -*- coding: utf-8 -*-
"""Звук и картинки проекта: чтение, запись, длительность / audio & image helpers.

RU: Аудио читается через soundfile (flac, wav, ogg, opus, mp3), а если формат
    не поддержан — через ffmpeg из imageio-ffmpeg. Тензоры — в формате ComfyUI:
    AUDIO = {"waveform": float32 [1, C, T], "sample_rate": int},
    IMAGE = float32 [1, H, W, 3] в диапазоне 0..1.
EN: Audio is read with soundfile (flac, wav, ogg, opus, mp3) and falls back to
    ffmpeg from imageio-ffmpeg. Tensors use ComfyUI conventions: AUDIO is
    {"waveform": float32 [1, C, T], "sample_rate": int}, IMAGE is [1, H, W, 3] 0..1.
"""

import os
import re
import subprocess

import numpy as np
import soundfile as sf
import torch
from PIL import Image

AUDIO_EXTS = (".flac", ".wav", ".mp3", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".aif", ".aiff", ".wma")

_CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def _ffmpeg_exe():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def _decode_ffmpeg(path, sr=44100, channels=2):
    cmd = [_ffmpeg_exe(), "-v", "error", "-i", str(path), "-f", "f32le", "-acodec", "pcm_f32le",
           "-ac", str(channels), "-ar", str(sr), "-"]
    out = subprocess.run(cmd, capture_output=True, timeout=900, creationflags=_CREATE_NO_WINDOW)
    if out.returncode != 0 or not out.stdout:
        tail = out.stderr.decode("utf-8", errors="replace").strip().splitlines()[-1:] or ["ffmpeg failed"]
        raise RuntimeError(tail[0])
    arr = np.frombuffer(out.stdout, dtype="<f4")
    arr = arr[: arr.size - arr.size % channels].reshape(-1, channels)
    return np.ascontiguousarray(arr, dtype=np.float32), int(sr)


def read_audio(path, max_seconds=None):
    """Любой звуковой файл → (float32 [N, C], sample_rate). Сначала soundfile, потом ffmpeg."""
    path = str(path)
    try:
        data, sr = sf.read(path, dtype="float32", always_2d=True)
        if data.size:
            if data.shape[1] > 2:
                data = data[:, :2]
            if max_seconds and len(data) > int(max_seconds * sr):
                data = data[: int(max_seconds * sr)]
            return np.ascontiguousarray(data, dtype=np.float32), int(sr)
    except Exception:
        pass
    data, sr = _decode_ffmpeg(path)
    if max_seconds and len(data) > int(max_seconds * sr):
        data = data[: int(max_seconds * sr)]
    return data, sr


def audio_duration(path):
    """Длительность звукового файла в секундах (0.0 — если не удалось узнать)."""
    path = str(path)
    try:
        info = sf.info(path)
        if info.samplerate:
            return float(info.frames) / float(info.samplerate)
    except Exception:
        pass
    try:
        out = subprocess.run([_ffmpeg_exe(), "-hide_banner", "-i", path], capture_output=True,
                             timeout=60, creationflags=_CREATE_NO_WINDOW)
        text = out.stderr.decode("utf-8", errors="replace")
        m = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
        if m:
            return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    except Exception:
        pass
    return 0.0


def load_audio_tensor(path, max_seconds=None):
    """Файл → AUDIO для ComfyUI: {"waveform": [1, C, T], "sample_rate": int}."""
    data, sr = read_audio(path, max_seconds=max_seconds)
    waveform = torch.from_numpy(np.ascontiguousarray(data.T)).float().unsqueeze(0)
    return {"waveform": waveform, "sample_rate": int(sr)}


def iter_audio_files(root, exclude_dirs=(), max_depth=4, limit=600):
    """Найти звуковые файлы под root (для выбора «своей песни»). Свежие — первыми."""
    root = os.path.realpath(str(root))
    excl = [os.path.realpath(str(x)).lower() for x in exclude_dirs if x]
    hits = []
    if not os.path.isdir(root):
        return hits
    base_depth = root.rstrip("\\/").count(os.sep)
    for cur, dirs, files in os.walk(root):
        cur_real = os.path.realpath(cur)
        if any(cur_real.lower() == e or cur_real.lower().startswith(e + os.sep) for e in excl):
            dirs[:] = []
            continue
        depth = cur.rstrip("\\/").count(os.sep) - base_depth
        if depth >= max_depth:
            dirs[:] = []
        for name in files:
            if not name.lower().endswith(AUDIO_EXTS):
                continue
            full = os.path.join(cur, name)
            try:
                st = os.stat(full)
            except OSError:
                continue
            if st.st_size < 1024:
                continue
            rel = os.path.relpath(full, root).replace("\\", "/")
            hits.append({"rel": rel, "name": name, "size": int(st.st_size), "mtime": float(st.st_mtime)})
    hits.sort(key=lambda x: x["mtime"], reverse=True)
    return hits[:limit]


def save_image_tensor(image, path):
    """IMAGE (torch [B,H,W,C] или numpy) → PNG на диск (атомарно)."""
    arr = image
    if hasattr(arr, "detach"):
        arr = arr.detach().cpu().numpy()
    arr = np.asarray(arr)
    if arr.ndim == 4:
        arr = arr[0]
    if arr.ndim == 3 and arr.shape[2] == 1:
        arr = arr[:, :, 0]
    if arr.dtype != np.uint8:
        if arr.size and float(arr.max()) <= 1.5:
            arr = np.clip(arr * 255.0, 0, 255).round()
        arr = np.clip(arr, 0, 255).astype(np.uint8)
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp = path + ".tmp.png"
    Image.fromarray(arr).save(tmp, format="PNG")
    os.replace(tmp, path)
    return path


def load_image_tensor(path):
    """PNG/JPG → IMAGE для ComfyUI: float32 [1, H, W, 3] в диапазоне 0..1."""
    with Image.open(path) as im:
        arr = np.asarray(im.convert("RGB"), dtype=np.float32) / 255.0
    return torch.from_numpy(np.ascontiguousarray(arr))[None, ...]
