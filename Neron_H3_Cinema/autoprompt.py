# -*- coding: utf-8 -*-
"""🧠 Neron AutoPrompt — автопромптер для 🎬 Neron H3 Cinema на локальной LLM.

Идея (RU/EN) + фото-первый кадр → готовый промт MiniMax H3 (6 блоков: alignment, summary,
subject_definitions, integrated_multimodal_description, overall_soundscape, non_diegetic_music).

Внутри:
  • чистый системник prompts/H3_Cinema_Director_EN.txt (без NSFW — для сообщества);
  • камера (движение/ракурс/крупность/объектив/скорость/доп. текст) + длительность ролика;
  • локальная LLM: Qwen3.5-9B GGUF + mmproj-F16 (зрение) через llama-server (llama.cpp);
  • всё качается само, без токенов: недостающие GGUF — с huggingface.co/unsloth/Qwen3.5-9B-GGUF
    (не gated), llama-server — из релизов llama.cpp (или берётся из соседнего пакета autoprompter);
  • после ответа LLM выгружается из видеопамяти (unload_after=True), чтобы H3 Cinema получил всю VRAM.

Выход: prompt (STRING) → 📝 Neron Prompt.text_in → NeronH3Cinema.prompt_in.
"""

import atexit
import base64
import io
import json
import logging
import os
import platform
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import zipfile
from collections import deque
from pathlib import Path

import folder_paths

from .cinema_engine import _status

log = logging.getLogger("Neron.H3.Cinema.AutoPrompt")
TAG = "[H3 AutoPrompt]"

_HERE = Path(__file__).resolve().parent
_PROMPTS_DIR = _HERE / "prompts"
_VENDOR_DIR = _HERE / "vendor"
_SERVER_PORT = 8766

# ---- LLM: чистый Qwen3.5-9B (unsloth, не gated) + mmproj-F16 (тот же файл, что у старого автопромтера) ----
HF_BASE = "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/main/"
LLM_MODELS = {
    "Qwen3.5-9B-Q4_K_M.gguf": 5680522464,
    "Qwen3.5-9B-Q6_K.gguf": 7458301152,
    "Qwen3.5-9B-Q8_0.gguf": 9527502048,
}
LLM_MMPROJS = {
    "mmproj-F16.gguf": 918166080,
}
LLM_FILES = {**LLM_MODELS, **LLM_MMPROJS}
RECOMMENDED_MODEL = "Qwen3.5-9B-Q4_K_M.gguf"
RECOMMENDED_MMPROJ = "mmproj-F16.gguf"
DEFAULT_PROMPT = "H3_Cinema_Director_EN.txt"

IMAGE_MAX_SIDE = 640
IMAGE_JPEG_QUALITY = 85

# ============================================================
#  КАМЕРА (тот же набор, что у старого AutoPrompter Studio)
# ============================================================
CAM_AUTO = "Авто / Auto"
_MOVE = {
    CAM_AUTO: "",
    "Статичная / Static": "Static locked-off camera, no camera movement.",
    "Наезд / Dolly in": "The camera slowly dollies in toward the subject.",
    "Отъезд / Dolly out": "The camera slowly dollies out, away from the subject.",
    "Панорама влево / Pan left": "The camera pans left.",
    "Панорама вправо / Pan right": "The camera pans right.",
    "Наклон вверх / Tilt up": "The camera tilts up.",
    "Наклон вниз / Tilt down": "The camera tilts down.",
    "Облёт / Orbit": "The camera orbits around the subject.",
    "Следование / Tracking": "The camera tracks the subject, following their movement.",
    "Кран вверх / Crane up": "The camera cranes up and rises over the scene.",
    "Кран вниз / Crane down": "The camera cranes down toward the scene.",
    "Зум вперёд / Zoom in": "The camera slowly zooms in.",
    "С рук / Handheld": "Handheld camera with subtle natural shake.",
}
_ANGLE = {
    CAM_AUTO: "",
    "На уровне глаз / Eye level": "Eye-level camera angle.",
    "Сверху / High angle": "High camera angle, looking down at the subject.",
    "Снизу / Low angle": "Low camera angle, looking up at the subject.",
    "Вид сверху / Top-down": "Top-down overhead camera angle.",
    "Наклонная / Dutch angle": "Dutch angle, the horizon is tilted.",
    "Из-за плеча / Over the shoulder": "Over-the-shoulder camera angle.",
    "От первого лица / POV": "First-person point-of-view camera.",
    "Сбоку / Side": "Camera from the side of the subject.",
    "Сзади / Behind": "Camera from behind the subject.",
}
_SIZE = {
    CAM_AUTO: "",
    "Общий / Wide shot": "Wide shot showing the whole scene.",
    "Полный рост / Full shot": "Full shot, the whole body is in frame.",
    "Средний / Medium shot": "Medium shot, framed from the waist up.",
    "Крупный / Close-up": "Close-up shot on the face.",
    "Очень крупный / Extreme close-up": "Extreme close-up on a detail.",
}
_LENS = {
    CAM_AUTO: "",
    "Широкий 24 мм / Wide 24mm": "Wide-angle 24mm lens.",
    "35 мм / 35mm": "35mm lens.",
    "Портретный 50 мм / 50mm": "50mm lens, natural perspective.",
    "Телевик 85 мм / 85mm": "85mm portrait lens, shallow depth of field.",
    "Телевик 135 мм / 135mm": "135mm telephoto lens, compressed background.",
}
_SPEED = {
    CAM_AUTO: "",
    "Медленно / Slow": "Camera movement is slow and smooth.",
    "Средне / Medium": "Camera movement is at a moderate speed.",
    "Быстро / Fast": "Camera movement is fast and dynamic.",
}


def _camera_directive(move, angle, size, lens, speed, extra):
    parts = [
        _MOVE.get(move, ""),
        _ANGLE.get(angle, ""),
        _SIZE.get(size, ""),
        _LENS.get(lens, ""),
        _SPEED.get(speed, "") if _MOVE.get(move, "") and "Static" not in _MOVE.get(move, "") else "",
    ]
    parts = [p for p in parts if p]
    extra = (extra or "").strip()
    if extra:
        parts.append(extra if extra.endswith((".", "!", "?")) else extra + ".")
    return " ".join(parts)


# ============================================================
#  ГДЕ ЛЕЖИТ LLM / ГДЕ ЛЕЖИТ LLAMA-SERVER
# ============================================================
def _llm_roots():
    roots = []
    for key in ("LLM", "llm"):
        try:
            for p in folder_paths.get_folder_paths(key):
                roots.append(Path(p))
        except Exception:
            pass
    try:
        roots.append(Path(folder_paths.models_dir) / "LLM")
    except Exception:
        roots.append(_HERE / ".." / ".." / "models" / "LLM")
    for key in ("diffusion_models", "checkpoints", "text_encoders", "vae", "loras"):
        try:
            for p in folder_paths.get_folder_paths(key):
                roots.append(Path(p).parent / "LLM")
        except Exception:
            pass
    out, seen = [], set()
    for r in roots:
        try:
            k = str(r.resolve()).lower()
        except Exception:
            k = str(r).lower()
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out


def _llm_list():
    names = []
    for root in _llm_roots():
        if not root.is_dir():
            continue
        for dirpath, _dirs, files in os.walk(root):
            rel = Path(dirpath).relative_to(root)
            if "prompts" in rel.parts:
                continue
            for f in files:
                if f.lower().endswith(".gguf"):
                    n = f if str(rel) == "." else (rel / f).as_posix()
                    if n not in names:
                        names.append(n)
    return sorted(names, key=str.lower)


def _llm_find(name):
    for root in _llm_roots():
        p = root / name
        if p.exists():
            return p
    for root in _llm_roots():
        if root.is_dir():
            return root / name
    return _llm_roots()[0] / name


def _llm_target_dir():
    for root in _llm_roots():
        if root.is_dir():
            return root
    try:
        d = Path(folder_paths.models_dir) / "LLM"
    except Exception:
        d = _llm_roots()[0]
    d.mkdir(parents=True, exist_ok=True)
    return d


def model_choices():
    have = [m for m in _llm_list() if "mmproj" not in m.lower()]
    have_names = {Path(m).name for m in have}
    extra = [n for n in LLM_MODELS if n not in have_names]
    return have + extra


def mmproj_choices():
    have = [m for m in _llm_list() if "mmproj" in m.lower()]
    have_names = {Path(m).name for m in have}
    extra = [n for n in LLM_MMPROJS if n not in have_names]
    return have + extra


def prompt_choices():
    try:
        return sorted(f for f in os.listdir(_PROMPTS_DIR) if f.lower().endswith(".txt"))
    except Exception:
        return []


def _find_llama_server():
    """llama-server.exe: своя vendor/ → vendor/ соседних автопромтеров Neron → скачать свежий llama.cpp."""
    exe_name = "llama-server.exe" if platform.system() == "Windows" else "llama-server"
    hits = [h for h in _VENDOR_DIR.rglob(exe_name) if h.is_file()] if _VENDOR_DIR.is_dir() else []
    if hits:
        _ensure_cuda_runtime(hits[0])
        return hits[0]
    candidates = []
    try:
        cn_roots = [Path(p) for p in folder_paths.get_folder_paths("custom_nodes")]
    except Exception:
        cn_roots = []
    cn_roots.append(_HERE.parent)
    for root in cn_roots:
        try:
            children = [d for d in root.iterdir() if d.is_dir()]
        except Exception:
            continue
        for d in children:
            if d.resolve() == _HERE.resolve():
                continue
            candidates.append(d / "vendor")
            candidates.append(d / "neron_autoprompter_studio" / "vendor")
            candidates.append(d / "neron_dialog_autoprompter" / "vendor")
            candidates.append(d / "NeronStudio-AutoPrompter" / "vendor")
    for vendor in candidates:
        try:
            if vendor.is_dir():
                found = [h for h in vendor.rglob(exe_name) if h.is_file()]
                if found:
                    log.info("%s llama-server найден у соседнего пакета: %s", TAG, found[0])
                    _ensure_cuda_runtime(found[0])
                    return found[0]
        except Exception:
            continue
    exe = _download_llama_server()
    if exe:
        _ensure_cuda_runtime(exe)
    return exe


# ---- скачивание llama-server из релизов llama.cpp (как в старом автопромтере) ----
_LLAMA_RELEASES_URL = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8"
_LLAMA_DL_TRIED = False


def _driver_cuda_version():
    try:
        out = subprocess.run(["nvidia-smi"], capture_output=True, text=True, timeout=10).stdout
        m = re.search(r"CUDA Version:\s*(\d+)\.(\d+)", out)
        if m:
            return int(m.group(1)), int(m.group(2))
    except Exception:
        pass
    return None


def _pick_llama_assets(assets):
    zips = {a.get("name", ""): a for a in assets if a.get("name", "").endswith(".zip")}
    system = platform.system()
    if system == "Windows":
        if platform.machine().lower() not in ("amd64", "x86_64"):
            return None
        if shutil.which("nvidia-smi"):
            cuda = []
            for n in zips:
                m = re.match(r"^llama-.*bin-win-cuda-?(\d+(?:\.\d+)*)-x64\.zip$", n)
                if m:
                    cuda.append((tuple(int(x) for x in m.group(1).split(".")), n))
            drv = _driver_cuda_version()
            if drv:
                fits = [c for c in cuda if c[0][0] <= drv[0]]
                cuda = fits or cuda
            if cuda:
                cuda.sort(reverse=True)
                ver = ".".join(str(x) for x in cuda[0][0])
                runtime = next((a for n, a in zips.items()
                                if n.startswith("cudart") and f"cuda-{ver}-x64" in n), None)
                return zips[cuda[0][1]], runtime, f"CUDA {ver}"
        for key, label in (("bin-win-vulkan-x64", "Vulkan"), ("bin-win-cpu-x64", "CPU"),
                           ("win-avx2-x64", "CPU AVX2")):
            for n, a in zips.items():
                if n.startswith("llama-") and key in n:
                    return a, None, label
        return None
    if system == "Linux":
        for key, label in (("bin-ubuntu-vulkan-x64", "Vulkan"), ("bin-ubuntu-x64", "CPU")):
            for n, a in zips.items():
                if n.startswith("llama-") and key in n:
                    return a, None, label
    return None


def _download_and_extract(asset, target_dir, flatten_into=None):
    size = asset.get("size", 0) or 0
    log.info("%s скачиваю %s (%.0f МБ)…", TAG, asset["name"], size / 1024 / 1024)
    fd, tmp_name = tempfile.mkstemp(suffix=".zip")
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        ok, last_err = False, None
        for attempt in range(1, 5):                 # обрыв/зависание GitHub — докачиваем (Range) до 4 попыток
            try:
                done = tmp_path.stat().st_size if tmp_path.exists() else 0
                if size and done >= size:
                    ok = True
                    break
                req = urllib.request.Request(asset["browser_download_url"], headers={"User-Agent": "neron-h3-cinema"})
                if done:
                    req.add_header("Range", f"bytes={done}-")
                last_pct = int(done * 100 / size) if (size and done) else -10
                with urllib.request.urlopen(req, timeout=60) as r:
                    resume = bool(done) and getattr(r, "status", 200) == 206
                    if not resume:
                        done, last_pct = 0, -10
                    with open(tmp_path, "ab" if resume else "wb") as f:
                        while True:
                            chunk = r.read(512 * 1024)
                            if not chunk:
                                break
                            f.write(chunk)
                            done += len(chunk)
                            if size:
                                pct = int(done * 100 / size)
                                if pct >= last_pct + 10:
                                    last_pct = pct
                                    log.info("%s   %s: %d%% (%.0f / %.0f МБ)", TAG, asset["name"], pct,
                                             done / 1024 / 1024, size / 1024 / 1024)
                if not size or done >= size:
                    ok = True
                    break
                last_err = f"получено {done} из {size} байт"
            except Exception as e:
                last_err = e
                log.warning("%s   %s: обрыв на попытке %d (%s) — пробую докачать…", TAG, asset["name"], attempt, e)
            time.sleep(2.0)
        if not ok:
            raise RuntimeError(f"не удалось скачать {asset['name']}: {last_err}")
        with zipfile.ZipFile(tmp_path) as zf:
            names = [n for n in zf.namelist() if not n.endswith("/")]
            if flatten_into is not None:
                flatten_into.mkdir(parents=True, exist_ok=True)
                for member in names:
                    with zf.open(member) as src, open(flatten_into / Path(member).name, "wb") as dst:
                        shutil.copyfileobj(src, dst)
                return
            top_dirs = set(n.split("/")[0] for n in names if "/" in n)
            if len(top_dirs) == 1 and all("/" in n for n in names):
                prefix = list(top_dirs)[0] + "/"
                for member in names:
                    target = target_dir / member[len(prefix):]
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with zf.open(member) as src, open(target, "wb") as dst:
                        shutil.copyfileobj(src, dst)
            else:
                zf.extractall(target_dir)
    finally:
        try:
            tmp_path.unlink()
        except Exception:
            pass


# ---- CUDA-библиотеки для ggml-cuda.dll ------------------------------------
# Сборка llama.cpp для Windows с CUDA идёт двумя архивами: сама сборка (llama-*-bin-win-cuda-*.zip,
# внутри ggml-cuda.dll) и отдельно CUDA-библиотеки (cudart-llama-bin-win-cuda-*.zip: cublas64_*.dll,
# cublasLt64_*.dll, nvcudart_hybrid64.dll — ~0,4 ГБ). Без второго архива ggml-cuda.dll не загружается,
# и llama-server МОЛЧА считает на процессоре (~10 ток/с вместо ~50–100): человек не понимает, почему долго.
_CUDA_RT_TRIED = set()


def _cuda_runtime_missing(exe):
    """(папка CUDA-сборки, список отсутствующих CUDA-DLL) или (None, []) — сборка без CUDA."""
    if platform.system() != "Windows":
        return None, []
    exe = Path(exe)
    cuda_hits = [h for h in exe.parent.rglob("ggml-cuda.dll") if h.is_file()]
    if not cuda_hits:
        return None, []
    cuda_dll = cuda_hits[0]
    try:
        data = cuda_dll.read_bytes()
    except Exception:
        return cuda_dll.parent, []
    names = set()
    for m in re.finditer(rb"[A-Za-z0-9_\-\.]{4,48}\.dll", data):
        n = m.group(0).decode("ascii", "ignore")
        # nvcudart_hybrid64.dll — необязательный «гибридный» рантайм (его нет в архиве cudart, CUDA работает и без него)
        if n.lower().startswith(("cublas", "cudart", "nvrtc", "curand", "cufft", "nvjitlink")):
            names.add(n)
    folder = cuda_dll.parent
    missing = sorted(n for n in names if not (folder / n).is_file() and not shutil.which(n))
    return folder, missing


def _llama_gpu_devices(exe):
    """Спросить у llama-server, какие устройства он видит: строка с CUDA… или None (только процессор)."""
    try:
        r = subprocess.run([str(exe), "--list-devices"], capture_output=True, text=True, timeout=60,
                           cwd=str(Path(exe).parent))
        out = (r.stdout or "") + "\n" + (r.stderr or "")
        for line in out.splitlines():
            if "CUDA" in line and "(none)" not in line:
                return line.strip()
    except Exception:
        pass
    return None


def _ensure_cuda_runtime(exe):
    """Если сборка с CUDA, а CUDA-библиотек рядом нет — докачать их из релизов llama.cpp.
    True — всё на месте (или CUDA-сборки нет). False — библиотек всё ещё нет, будет процессор."""
    folder, missing = _cuda_runtime_missing(Path(exe))
    if folder is None:
        return False
    if not missing:
        return True
    key = str(folder.resolve()).lower()
    if key in _CUDA_RT_TRIED:
        return False
    _CUDA_RT_TRIED.add(key)
    log.info("%s llama-server умеет CUDA, но рядом нет библиотек CUDA (%s) — без них он считает на процессоре. "
             "Докачиваю CUDA-библиотеки (~0,4 ГБ)…", TAG, ", ".join(missing))
    try:
        req = urllib.request.Request(_LLAMA_RELEASES_URL, headers={"User-Agent": "neron-h3-cinema"})
        with urllib.request.urlopen(req, timeout=30) as r:
            releases = json.loads(r.read())
    except Exception as e:
        log.warning("%s список релизов llama.cpp: %s. Останется процессор. Поставь вручную: "
                    "https://github.com/ggml-org/llama.cpp/releases → cudart-…-cuda-…-x64.zip в %s", TAG, e, folder)
        return False
    majors = []
    for n in missing:
        m = re.search(r"_(\d+)\.dll$", n)
        if m:
            majors.append(int(m.group(1)))
    major = max(set(majors), key=majors.count) if majors else None
    asset, rel_tag = None, ""
    for rel in releases if isinstance(releases, list) else [releases]:
        cand = []
        for a in rel.get("assets", []):
            m = re.match(r"^cudart-.*bin-win-cuda-?(\d+(?:\.\d+)*)-x64\.zip$", a.get("name", ""))
            if not m:
                continue
            ver = tuple(int(x) for x in m.group(1).split("."))
            if major is not None and ver[0] != major:
                continue
            cand.append((ver, a))
        if cand:
            cand.sort(key=lambda t: t[0], reverse=True)
            asset, rel_tag = cand[0][1], rel.get("tag_name", "")
            break
    if asset is None:
        log.warning("%s в релизах llama.cpp не нашёл cudart для CUDA %s — скачай вручную "
                    "cudart-…-cuda-…-x64.zip из https://github.com/ggml-org/llama.cpp/releases и распакуй в %s",
                    TAG, major, folder)
        return False
    log.info("%s CUDA-библиотеки: %s из релиза %s", TAG, asset["name"], rel_tag)
    try:
        _download_and_extract(asset, folder, flatten_into=folder)
    except Exception as e:
        log.warning("%s ошибка скачивания CUDA-библиотек: %s. Пока останется процессор.", TAG, e)
        return False
    _, still = _cuda_runtime_missing(Path(exe))
    dev = _llama_gpu_devices(Path(exe))
    if dev:
        log.info("%s ✅ CUDA-библиотеки установлены — llama-server видит видеокарту: %s", TAG, dev)
        return True
    log.warning("%s после распаковки llama-server всё ещё не видит CUDA — останется процессор%s. Проверь папку %s",
                TAG, ("; не хватает: " + ", ".join(still)) if still else "", folder)
    return False


def _download_llama_server():
    global _LLAMA_DL_TRIED
    if _LLAMA_DL_TRIED:
        return None
    _LLAMA_DL_TRIED = True
    _VENDOR_DIR.mkdir(parents=True, exist_ok=True)
    log.info("%s llama-server не найден рядом — качаю свежий релиз llama.cpp…", TAG)
    try:
        req = urllib.request.Request(_LLAMA_RELEASES_URL, headers={"User-Agent": "neron-h3-cinema"})
        with urllib.request.urlopen(req, timeout=30) as r:
            releases = json.loads(r.read())
    except Exception as e:
        log.warning("%s список релизов llama.cpp: %s", TAG, e)
        return None
    picked, tag = None, ""
    for rel in releases if isinstance(releases, list) else [releases]:
        picked = _pick_llama_assets(rel.get("assets", []))
        if picked:
            tag = rel.get("tag_name", "")
            break
    if not picked:
        log.warning("%s в релизах llama.cpp нет сборки для этой системы — скачай вручную: "
                    "https://github.com/ggml-org/llama.cpp/releases → %s", TAG, _VENDOR_DIR)
        return None
    main, runtime, label = picked
    log.info("%s сборка llama.cpp: %s (%s)", TAG, tag, label)
    try:
        _download_and_extract(main, _VENDOR_DIR)
        exe_name = "llama-server.exe" if platform.system() == "Windows" else "llama-server"
        hits = [h for h in _VENDOR_DIR.rglob(exe_name) if h.is_file()]
        if not hits:
            return None
        exe = hits[0]
        if runtime is not None:
            _download_and_extract(runtime, _VENDOR_DIR, flatten_into=exe.parent)
        if platform.system() != "Windows":
            try:
                exe.chmod(0o755)
            except Exception:
                pass
        return exe
    except Exception as e:
        log.warning("%s скачивание llama-server: %s", TAG, e)
        return None


# ============================================================
#  ЗАГРУЗКА МОДЕЛИ (models/LLM, .part + докачка, проверка размера)
# ============================================================
_DL_LOCK = threading.Lock()


def _download_hf(name, size, status_cb=None, p0=0.05, p1=0.5):
    target_dir = _llm_target_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    dest = target_dir / name
    part = target_dir / (name + ".part")
    url = HF_BASE + name + "?download=true"
    last_status = -1
    attempts = 0
    with _DL_LOCK:
        while True:
            have = part.stat().st_size if part.exists() else 0
            if have > size:
                part.unlink()
                have = 0
            if have >= size:
                break
            req = urllib.request.Request(url, headers={"User-Agent": "neron-h3-cinema", "Range": f"bytes={have}-"})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    mode = "ab"
                    if have and r.status != 206:
                        have, mode = 0, "wb"
                    with open(part, mode) as f:
                        while True:
                            chunk = r.read(1024 * 1024)
                            if not chunk:
                                break
                            f.write(chunk)
                            have += len(chunk)
                            pct = int(have * 100 / max(1, size))
                            if pct // 5 != last_status:
                                last_status = pct // 5
                                _emit(status_cb, f"Автопромптер: качаю {name} — {pct}% ({have / 1e9:.1f} / {size / 1e9:.1f} ГБ)…",
                                      p0 + (p1 - p0) * min(1.0, have / max(1, size)))
                attempts = 0
            except urllib.error.HTTPError as e:
                if e.code == 416:
                    break
                attempts += 1
                if attempts > 5:
                    raise RuntimeError(f"Не удалось скачать {name}: HTTP {e.code}")
                time.sleep(3)
            except Exception as e:
                attempts += 1
                if attempts > 5:
                    raise RuntimeError(f"Не удалось скачать {name}: {e}")
                log.warning("%s обрыв загрузки %s, докачиваю (%d/5): %s", TAG, name, attempts, e)
                time.sleep(3)
    got = part.stat().st_size if part.exists() else 0
    if got != size:
        raise RuntimeError(f"{name} скачался не полностью ({got} из {size} байт)")
    if dest.exists():
        dest.unlink()
    part.replace(dest)
    log.info("%s модель скачана: %s", TAG, dest)


def _emit(status_cb, text, progress=None):
    if status_cb is not None:
        try:
            status_cb(text, progress)
        except Exception:
            pass


def _ensure_model_files(model, mmproj, status_cb=None):
    need = []
    for rel, p0, p1 in ((str(model or "").replace("\\", "/"), 0.05, 0.45),
                        (str(mmproj or "").replace("\\", "/"), 0.45, 0.52)):
        if not rel:
            continue
        if _llm_find(rel).is_file():
            continue
        name = Path(rel).name
        if name not in LLM_FILES:
            raise RuntimeError(f"Файл «{rel}» не найден в models/LLM — положи его туда вручную "
                               f"(или выбери модель из списка, она скачается сама).")
        if _llm_find(name).is_file():
            continue
        need.append((name, p0, p1, LLM_FILES[name]))
    for name, p0, p1, size in need:
        _emit(status_cb, f"Автопромптер: качаю {name} ({size / 1e9:.1f} ГБ) — один раз…", p0)
        _download_hf(name, size, status_cb, p0, p1)


# ============================================================
#  LLAMA-SERVER: ЗАПУСК / ЗДОРОВЬЕ / ОСТАНОВКА
# ============================================================
_SERVER = {"proc": None, "model": "", "mmproj": "", "n_ctx": 0, "port": _SERVER_PORT,
           "log": deque(maxlen=80), "thread": None}
_SERVER_LOCK = threading.RLock()


def _free_port(start):
    for p in range(start, start + 20):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                if s.connect_ex(("127.0.0.1", p)) != 0:
                    return p
        except Exception:
            pass
    return start


def _reader(proc):
    try:
        for line in proc.stdout:
            line = line.rstrip()
            if line:
                _SERVER["log"].append(line)
    except Exception:
        pass


def _wait_health(port, proc, timeout=240):
    t0 = time.time()
    url = f"http://127.0.0.1:{port}/health"
    while time.time() - t0 < timeout:
        if proc.poll() is not None:
            tail = " | ".join(list(_SERVER["log"])[-6:])
            raise RuntimeError(f"llama-server завершился при загрузке (код {proc.returncode}): {tail[:600]}")
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    log.info("%s llama-server готов за %.1f с (порт %s)", TAG, time.time() - t0, port)
                    return
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError(f"llama-server не поднялся за {timeout} с — смотри консоль ComfyUI ([H3 AutoPrompt])")


def _stop_server_locked():
    proc = _SERVER.get("proc")
    if proc is None:
        return
    log.info("%s выгружаю LLM из видеопамяти…", TAG)
    try:
        if proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, timeout=20)
            else:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except Exception:
                    proc.kill()
        try:
            proc.wait(timeout=5)
        except Exception:
            pass
    except Exception as e:
        log.warning("%s остановка llama-server: %s", TAG, e)
    _SERVER.update(proc=None, model="", mmproj="", n_ctx=0)
    time.sleep(0.6)


def _stop_server():
    with _SERVER_LOCK:
        _stop_server_locked()


atexit.register(_stop_server)


def _ensure_server(server_exe, model_path, mmproj_path, n_ctx):
    model_path = str(model_path)
    mmproj_path = str(mmproj_path) if mmproj_path else ""
    n_ctx = int(n_ctx)
    with _SERVER_LOCK:
        proc = _SERVER.get("proc")
        if (proc is not None and proc.poll() is None and _SERVER["model"] == model_path
                and _SERVER["mmproj"] == mmproj_path and _SERVER["n_ctx"] == n_ctx):
            return
        _stop_server_locked()
        port = _free_port(_SERVER_PORT)
        cmd = [str(server_exe), "-m", model_path, "--host", "127.0.0.1", "--port", str(port),
               "-ngl", "999", "-c", str(n_ctx)]
        if mmproj_path:
            cmd += ["--mmproj", mmproj_path]
        log.info("%s запуск llama-server: %s", TAG, " ".join(cmd))
        env = os.environ.copy()
        try:
            import torch
            torch_lib = Path(torch.__file__).resolve().parent / "lib"
            if torch_lib.is_dir():
                env["PATH"] = str(torch_lib) + os.pathsep + env.get("PATH", "")
        except Exception:
            pass
        flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        _SERVER["log"].clear()
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=str(Path(server_exe).parent),
                                env=env, creationflags=flags, text=True, encoding="utf-8", errors="replace")
        _SERVER.update(proc=proc, model=model_path, mmproj=mmproj_path, n_ctx=n_ctx, port=port)
        th = threading.Thread(target=_reader, args=(proc,), daemon=True)
        th.start()
        _SERVER["thread"] = th
    try:
        _wait_health(port, proc, 240)
    except Exception:
        _stop_server()
        raise


def _chat(messages, max_tokens, temperature, port, think_off=True):
    url = f"http://127.0.0.1:{port}/v1/chat/completions"
    payload = {"messages": messages, "max_tokens": int(max_tokens), "temperature": float(temperature)}
    if think_off:
        payload["chat_template_kwargs"] = {"enable_thinking": False}

    def _post(body):
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"),
                                     headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=900) as r:
            return json.loads(r.read().decode("utf-8"))

    try:
        return _post(payload)
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")[:600]
        except Exception:
            pass
        if e.code == 400 and "chat_template_kwargs" in payload:
            log.warning("%s chat_template_kwargs не принят сервером (%s) — повторяю без него", TAG, body[:200])
            payload.pop("chat_template_kwargs", None)
            return _post(payload)
        raise RuntimeError(f"llama-server вернул HTTP {e.code}: {body}")


# ============================================================
#  КАРТИНКА → DATA URI
# ============================================================
def _tensor_to_data_uri(tensor, max_side=IMAGE_MAX_SIDE, quality=IMAGE_JPEG_QUALITY):
    from PIL import Image
    arr = tensor[0].detach().cpu().float().numpy()
    arr = (arr * 255.0).clip(0, 255).astype("uint8")
    if arr.ndim == 2:
        arr = arr[:, :, None].repeat(3, axis=2)
    if arr.shape[2] > 3:
        arr = arr[:, :, :3]
    pil = Image.fromarray(arr, mode="RGB")
    w, h = pil.size
    if max(w, h) > max_side:
        k = max_side / float(max(w, h))
        pil = pil.resize((max(1, int(w * k)), max(1, int(h * k))), Image.LANCZOS)
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=int(quality), optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("utf-8")


def _build_messages(system_text, user_text, image=None):
    messages = [{"role": "system", "content": system_text}]
    if image is not None:
        uri = _tensor_to_data_uri(image)
        messages.append({"role": "user", "content": [
            {"type": "text", "text": "<Picture 1>:"},
            {"type": "image_url", "image_url": {"url": uri}},
        ]})
        messages.append({"role": "assistant", "content": "I see <Picture 1>."})
    messages.append({"role": "user", "content": user_text})
    return messages


def _load_system_text(system_prompt):
    name = Path(str(system_prompt or DEFAULT_PROMPT)).name
    path = _PROMPTS_DIR / name
    if not path.is_file():
        raise RuntimeError(f"Системный промт «{name}» не найден в {_PROMPTS_DIR}")
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        raise RuntimeError(f"Системный промт «{name}» пуст")
    return text, name


_BLOCK_KEYS = ("summary:", "subject_definitions:", "integrated_multimodal_description:",
               "overall_soundscape:", "non_diegetic_music:")


def _clean_answer(text):
    t = str(text or "").strip()
    if t.startswith("```"):
        t = re.sub(r"^```[A-Za-z0-9_-]*\s*\n", "", t)
        t = re.sub(r"\n```\s*$", "", t).strip()
    m = re.search(r"How the reference [^\n]*align with the target video", t)
    if m and m.start() > 0:
        t = t[m.start():].strip()
    return t


# ============================================================
#  НОДА
# ============================================================
class NeronAutoPrompt:
    """🧠 Автопромптер: идея + фото → готовый промт MiniMax H3 (6 блоков, чистый/community).

    Локальная LLM Qwen3.5-9B (GGUF, зрение через mmproj) крутится в llama-server; системник —
    prompts/H3_Cinema_Director_EN.txt (без NSFW). Камера и длительность дописываются к запросу.
    Выходы: prompt → 📝 Neron Prompt.text_in (или сразу NeronH3Cinema.prompt_in);
    seconds → 🎬 NeronH3Cinema.seconds_in (синхронная длительность);
    image — фото насквозь (LoadImage → AutoPrompt.image → NeronH3Cinema.image), чтобы не тянуть
    второй провод мимо автопромптера. При Ctrl+B (bypass) фото тоже проходит насквозь."""

    CATEGORY = "Neron/H3"
    FUNCTION = "generate"
    RETURN_TYPES = ("STRING", "FLOAT", "IMAGE")
    RETURN_NAMES = ("prompt", "seconds", "image")

    @classmethod
    def INPUT_TYPES(cls):
        models = model_choices()
        mmprojs = mmproj_choices()
        prompts = prompt_choices() or [DEFAULT_PROMPT]
        return {
            "required": {
                "idea": ("STRING", {"default": "", "multiline": True,
                                    "tooltip": "Идея ролика (можно по-русски): кто в кадре, что делает, свет, настроение, звук…\n"
                                               "EN: Short brief of what happens in the video."}),
                "seconds": ("FLOAT", {"default": 15.0, "min": 1.0, "max": 15.0, "step": 0.5,
                                      "tooltip": "Длительность ролика, с — LLM впишет её в промт (S.SS), а выход seconds "
                                                 "синхронизирует её с 🎬 NeronH3Cinema.seconds_in. Если подключён "
                                                 "seconds_in — берётся оттуда."}),
                "camera_move": (list(_MOVE.keys()), {"default": CAM_AUTO, "tooltip": "Движение камеры. «Авто» = решает LLM (обычно статичная)."}),
                "camera_angle": (list(_ANGLE.keys()), {"default": CAM_AUTO, "tooltip": "Ракурс камеры."}),
                "shot_size": (list(_SIZE.keys()), {"default": CAM_AUTO, "tooltip": "Крупность плана."}),
                "lens": (list(_LENS.keys()), {"default": CAM_AUTO, "tooltip": "Объектив."}),
                "camera_speed": (list(_SPEED.keys()), {"default": CAM_AUTO, "tooltip": "Скорость движения камеры."}),
                "camera_extra": ("STRING", {"default": "", "multiline": True,
                                            "tooltip": "Доп. указания камере простыми словами (на любом языке)."}),
                "model": (models, {"default": models[0] if models else RECOMMENDED_MODEL,
                                   "tooltip": "GGUF-модель из models/LLM. Недостающие чистые Qwen3.5-9B качаются сами (без токенов)."}),
                "mmproj": (mmprojs, {"default": RECOMMENDED_MMPROJ if RECOMMENDED_MMPROJ in mmprojs else mmprojs[0],
                                     "tooltip": "Проектор зрения mmproj (чтобы LLM видела фото-первый кадр)."}),
                "system_prompt": (prompts, {"default": DEFAULT_PROMPT if DEFAULT_PROMPT in prompts else prompts[0],
                                            "tooltip": "Системный промт из папки prompts/ пакета. Свой .txt можно положить туда же."}),
                "max_tokens": ("INT", {"default": 4096, "min": 256, "max": 16384, "step": 64,
                                       "tooltip": "Лимит длины ответа LLM (промт H3 ~1000–1500 токенов)."}),
                "temperature": ("FLOAT", {"default": 0.7, "min": 0.0, "max": 2.0, "step": 0.05,
                                          "tooltip": "Температура: ниже — стабильнее, выше — разнообразнее."}),
                "n_ctx": ("INT", {"default": 20480, "min": 2048, "max": 131072, "step": 1024,
                                  "tooltip": "Контекст LLM (системник + фото + ответ)."}),
                "unload_after": ("BOOLEAN", {"default": True,
                                             "tooltip": "Выгружать LLM из VRAM после ответа (чтобы H3 Cinema получил всю память)."}),
            },
            "optional": {
                "idea_in": ("STRING", {"forceInput": True, "tooltip": "Текст идеи из другой ноды — заменяет поле idea."}),
                "image": ("IMAGE", {"tooltip": "Первый кадр (<Picture 1>) — обычно фото из Load Image."}),
                "seconds_in": ("FLOAT", {"forceInput": True,
                                         "tooltip": "Длительность из другой ноды — заменяет поле seconds (выход seconds "
                                                    "пойдёт дальше в 🎬 NeronH3Cinema.seconds_in)."}),
            },
            "hidden": {"unique_id": "UNIQUE_ID"},
        }

    def generate(self, idea="", seconds=15.0, camera_move=CAM_AUTO, camera_angle=CAM_AUTO, shot_size=CAM_AUTO,
                 lens=CAM_AUTO, camera_speed=CAM_AUTO, camera_extra="", model=RECOMMENDED_MODEL,
                 mmproj=RECOMMENDED_MMPROJ, system_prompt=DEFAULT_PROMPT, max_tokens=4096, temperature=0.7,
                 n_ctx=20480, unload_after=True, seconds_in=None, idea_in=None, image=None, unique_id=None):
        t0 = time.time()
        node_id = "" if unique_id is None else str(unique_id)

        def status(text, progress=None):
            _status(node_id, text, progress, "Автопромптер")

        try:
            brief = str(idea_in).strip() if (idea_in is not None and str(idea_in).strip()) else str(idea or "").strip()
            if not brief:
                raise RuntimeError("Пустая идея — напиши в поле «Идея ролика», что происходит в видео.")
            try:
                dur = max(1.0, min(15.0, float(seconds_in if seconds_in is not None else seconds)))
            except Exception:
                dur = 15.0
            directive = _camera_directive(camera_move, camera_angle, shot_size, lens, camera_speed, camera_extra)
            user_parts = [brief]
            if image is not None:
                user_parts.append(
                    "[REFERENCE SLOT - mandatory]\n<Picture 1> IS attached to this chat and is the leading first frame. "
                    "Use Mode B ONLY. The alignment sentence must be: \"How the reference pictures align with the "
                    "target video - <Picture 1> aligns with the 0.00-second mark of the target video and is the leading "
                    f"first frame. Target duration {dur:.2f} seconds.\" In subject_definitions, <Subject 1> must end "
                    "with: \"Their identity, opening pose, framing, and lighting follow <Picture 1>.\"")
            else:
                user_parts.append(
                    "[REFERENCE SLOT - mandatory]\nNO image is attached to this chat. Use Mode T ONLY. Do not mention "
                    "<Picture 1> or any picture. The alignment sentence must be: \"How the reference pictures align "
                    "with the target video - no reference pictures are attached; the 0.00-second mark opens directly "
                    f"from the written brief. Target duration {dur:.2f} seconds.\"")
            if directive:
                user_parts.append("[CAMERA DIRECTION - explicit request, apply it in the shot description]\n" + directive)
            user_parts.append(
                f"[VIDEO DURATION - mandatory]\nTarget duration: {dur:.2f} seconds. "
                f"Every timing mark in the prompt must stay within 0.00-{dur:.2f} seconds, "
                f"and the alignment sentence must state exactly {dur:.2f} seconds.")
            user_text = "\n\n".join(user_parts)

            system_text, sys_name = _load_system_text(system_prompt)
            log.info("%s системник: %s (%d символов) · модель: %s · mmproj: %s · %.2f с · фото: %s",
                     TAG, sys_name, len(system_text), Path(str(model)).name, Path(str(mmproj)).name,
                     dur, "да" if image is not None else "нет")

            status("Автопромптер: проверяю llama-server…", 0.02)
            server_exe = _find_llama_server()
            if server_exe is None:
                raise RuntimeError("llama-server не найден и не скачался — проверь интернет и консоль ComfyUI "
                                   "([H3 AutoPrompt]). Можно положить llama-server.exe вручную в vendor/ или "
                                   "держать рядом пакет neron-h3-full-pipeline (его vendor подхватится).")

            status("Автопромптер: проверяю модель и mmproj…", 0.04)
            model_rel = str(model or "").replace("\\", "/")
            mmproj_rel = str(mmproj or "").replace("\\", "/")
            _ensure_model_files(model_rel, mmproj_rel, status)
            model_path = _llm_find(model_rel)
            if not model_path.is_file():
                model_path = _llm_find(Path(model_rel).name)
            mmproj_path = _llm_find(mmproj_rel) if mmproj_rel else None
            if mmproj_path is not None and not mmproj_path.is_file():
                mmproj_path = _llm_find(Path(mmproj_rel).name)
            if mmproj_path is not None and not mmproj_path.is_file():
                mmproj_path = None
            if not model_path.is_file():
                raise RuntimeError(f"Модель «{model}» не найдена в models/LLM")
            if image is not None and mmproj_path is None:
                raise RuntimeError("Не найден mmproj (проектор зрения) — без него LLM не видит фото. "
                                   "Выбери mmproj-F16 в списке или отключи фото-вход.")

            status("Автопромптер: загружаю LLM в память…", 0.55)
            _ensure_server(server_exe, model_path, mmproj_path, n_ctx)

            status("Автопромптер: думаю над промтом (пишу сцену, механику, звук)…", 0.65)
            messages = _build_messages(system_text, user_text, image)
            log.info("%s запрос к LLM: %d сообщ. · max_tokens=%d · temp=%.2f · n_ctx=%d",
                     TAG, len(messages), int(max_tokens), float(temperature), int(n_ctx))
            t_llm = time.time()
            resp = _chat(messages, max_tokens, temperature, _SERVER["port"])
            dt_llm = time.time() - t_llm
            choice = (resp.get("choices") or [{}])[0]
            msg = choice.get("message") or {}
            raw = msg.get("content") or ""
            finish = str(choice.get("finish_reason") or "")
            usage = resp.get("usage") or {}
            answer = _clean_answer(raw)
            if not answer:
                raise RuntimeError("LLM вернула пустой ответ — увеличь max_tokens или проверь модель/mmproj "
                                   "(подробности в консоли ComfyUI).")
            missing = [k.rstrip(":") for k in _BLOCK_KEYS if k not in answer]
            words = len(answer.split())
            notes = []
            if "length" in finish.lower():
                notes.append("ответ упёрся в max_tokens")
            if missing:
                notes.append("в ответе нет блоков: " + ", ".join(missing))
            if (image is not None and ("no reference pictures are attached" in answer
                                       or "<Picture 1>" not in answer)) or (image is None and "<Picture 1>" in answer):
                notes.append("режим не совпал с наличием фото")
            if directive and "remains physically fixed" in answer:
                notes.append("камера: осталась строка LOCKED_MASTER при заданном движении")
            log.info("%s === ОТВЕТ LLM (%.1f с, %d слов, finish=%s, tokens=%s) ===\n%s\n%s === КОНЕЦ ===",
                     TAG, dt_llm, words, finish, usage.get("completion_tokens"), answer, TAG)

            if unload_after:
                status("Автопромптер: выгружаю LLM из видеопамяти…", 0.96)
                _stop_server()

            dt = time.time() - t0
            msg_done = f"✅ Автопромптер: готово за {dt:.1f} с (LLM {dt_llm:.1f} с) · {words} слов · {len(answer)} симв."
            if notes:
                msg_done += " · ⚠ " + "; ".join(notes)
            log.info("%s %s", TAG, msg_done)
            _status(node_id, msg_done, 1.0, "Автопромптер")
            return {"ui": {"text": [answer], "seconds": [float(dur)]}, "result": (answer, float(dur), image)}
        except Exception as e:
            try:
                if unload_after:
                    _stop_server()
            except Exception:
                pass
            msg_err = f"❌ Автопромптер: {e}"
            log.error("%s %s", TAG, msg_err)
            _status(node_id, msg_err, None, "Автопромптер")
            raise
