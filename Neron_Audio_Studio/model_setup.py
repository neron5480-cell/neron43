"""Fixed, verified downloads for the local Song Generator.

Everything here can work in two ways:
  * manually — the "Модели / Models" button (POST /neron_audio/setup);
  * automatically — when the workflow is run or a song/continuation is requested,
    every missing component (models, llama-server, CUDA libraries, pip packages)
    is downloaded in the background without any extra clicks.
"""
import hashlib
import importlib.util
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import zipfile
from pathlib import Path

import folder_paths
from aiohttp import web
from server import PromptServer
from . import xl_models

QWEN = "Qwen3.5-9B-Q4_K_M.gguf"
Q_SIZE = 5680522464
ACE = "ace_music_v1_flash_int8_convrot.safetensors"
RUNTIME = Path(__file__).resolve().parent / "runtime"
WIN = os.name == "nt" and platform.machine().lower() in ("amd64", "x86_64")
SERVER = "llama-server.exe" if os.name == "nt" else "llama-server"

# llama.cpp build b13519: CPU archive is always available; for NVIDIA cards the
# CUDA build + CUDA runtime libraries (cublas/cudart, ~0.4 GB) are taken too —
# without them llama-server silently falls back to the processor (~10 tok/s).
_LLAMA_TAG = "b13519"
_LLAMA_BASE = f"https://github.com/ggml-org/llama.cpp/releases/download/{_LLAMA_TAG}/"
BUILD_CPU = "llama-b13519-bin-win-cpu-x64.zip"
_CUDA15 = "llama-b13519-bin-win-cuda-13.5-x64.zip"
_CUDART15 = "cudart-llama-bin-win-cuda-13.5-x64.zip"
_CUDA12 = "llama-b13519-bin-win-cuda-12.4-x64.zip"
_CUDART12 = "cudart-llama-bin-win-cuda-12.4-x64.zip"

FILES = {
    **xl_models.FILES,
    ACE: ("https://huggingface.co/Comfy-Org/ACE-Music-V1-Flash/resolve/1979a25ee34ef091fe5db38db08f4d6ad0649d0f/checkpoints/" + ACE,
          6916029163, "488199ccb20e60b094a89b4f0a1e3a1d490a474e82eafe81ccb7c8baaa7fa71f"),
    QWEN: ("https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/" + QWEN,
           Q_SIZE, "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8"),
    BUILD_CPU: (_LLAMA_BASE + BUILD_CPU, 27719243, "e7c764a59c2f6d8200c88c5953a058deacef426212e5b850dd4e4fcefdf10506"),
    _CUDA15: (_LLAMA_BASE + _CUDA15, 240402388, "ee98a0da20e087969a935ef9967929078577719b98d74872705bfedb6ad68ce3"),
    _CUDART15: (_LLAMA_BASE + _CUDART15, 426314199, "c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba"),
    _CUDA12: (_LLAMA_BASE + _CUDA12, 407802363, "5eea392f4338394dffe79741aedc78f521764c3466912167f3f2e29a7c225514"),
    _CUDART12: (_LLAMA_BASE + _CUDART12, 391443627, "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6"),
}

lock = threading.Lock()
state = {"running": False, "win": WIN, "file": "", "percent": 0, "error": ""}
# pip packages used by the studio (the WAV writer works without soundfile, but FLAC/MP3 need it)
DEPS = (("soundfile", "soundfile"), ("imageio_ffmpeg", "imageio-ffmpeg"))


def server_path():
    if not RUNTIME.is_dir():
        return None
    for p in (RUNTIME / SERVER, RUNTIME / _LLAMA_TAG / SERVER):
        if p.is_file():
            return p
    try:
        hits = [h for h in RUNTIME.rglob(SERVER) if h.is_file()]
        if hits:
            hits.sort(key=lambda p: len(p.parts))
            return hits[0]
    except Exception:
        pass
    return None


def download(dest):
    url, size, expected = FILES[dest.name]
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    offset = part.stat().st_size if part.exists() else 0
    if offset > size:
        part.unlink()
        offset = 0
    if shutil.disk_usage(dest.parent).free < size - offset + 512 * 1024**2:
        raise RuntimeError("Недостаточно места / Insufficient disk space")
    print(f"[Neron Audio] скачиваю {dest.name} ({size / 1e9:.2f} ГБ)…", flush=True)
    state.update(file=dest.name, percent=0)
    if offset < size:
        req = urllib.request.Request(url, headers={"Range": f"bytes={offset}-"} if offset else {})
        with urllib.request.urlopen(req, timeout=90) as response:
            if response.status == 200:
                offset = 0
            elif response.status != 206 or not response.headers.get("Content-Range", "").startswith(f"bytes {offset}-"):
                raise RuntimeError("Ошибка докачки / Invalid download range")
            with part.open("ab" if offset else "wb") as stream:
                while chunk := response.read(4 * 1024**2):
                    offset += len(chunk)
                    if offset > size:
                        raise RuntimeError("Неверный размер / Unexpected size")
                    stream.write(chunk)
                    state["percent"] = int(99 * offset / size)
    if part.stat().st_size != size:
        raise RuntimeError("Загрузка прервана, повторите / Interrupted, retry")
    digest = hashlib.sha256()
    with part.open("rb") as stream:
        while chunk := stream.read(8 * 1024**2):
            digest.update(chunk)
    if digest.hexdigest() != expected:
        part.unlink()
        raise RuntimeError("Ошибка SHA-256, повторите / SHA-256 mismatch, retry")
    part.replace(dest)
    state["percent"] = 100
    print(f"[Neron Audio] готово: {dest.name}", flush=True)


def _extract(archive, target, flatten=False):
    """Unpack a llama.cpp zip: strip the single top folder (or flatten into target)."""
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as z:
        names = [n for n in z.namelist() if not n.endswith("/")]
        if flatten:
            for member in names:
                dst = target / Path(member).name
                with z.open(member) as src, open(dst, "wb") as out:
                    shutil.copyfileobj(src, out)
            return
        top = {n.split("/")[0] for n in names if "/" in n}
        strip = len(top) == 1 and all("/" in n for n in names)
        prefix = (next(iter(top)) + "/") if strip else ""
        for member in names:
            rel = member[len(prefix):] if strip else member
            parts = Path(rel).parts
            if not rel or ".." in parts or os.path.isabs(rel):
                continue
            dst = target / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            with z.open(member) as src, open(dst, "wb") as out:
                shutil.copyfileobj(src, out)


def _driver_cuda_version():
    """(major, minor) CUDA from nvidia-smi or None when there is no NVIDIA card."""
    exe = shutil.which("nvidia-smi")
    if not exe:
        return None
    try:
        kw = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}
        r = subprocess.run([exe], capture_output=True, text=True, timeout=15, **kw)
        out = (r.stdout or "") + "\n" + (r.stderr or "")
        m = re.search(r"CUDA(?:\s+UMD)?\s+Version:\s*(\d+)\.(\d+)", out, re.I)
        if m:
            return int(m.group(1)), int(m.group(2))
        return (0, 0)
    except Exception:
        return None


def _server_has_cuda(exe):
    try:
        return any(h.is_file() for h in Path(exe).parent.rglob("ggml-cuda.dll"))
    except Exception:
        return False


def _server_zips():
    """Which llama.cpp archives fit this computer: CUDA build + runtime for NVIDIA, else CPU."""
    drv = _driver_cuda_version()
    if drv is not None:
        if drv[0] >= 13:
            return [_CUDA15, _CUDART15]
        if drv[0] >= 12:
            return [_CUDA12, _CUDART12]
    return [BUILD_CPU]


def _cuda_missing(exe):
    """(папка CUDA-сборки, список отсутствующих CUDA-DLL) или (None, []) — сборка без CUDA."""
    if os.name != "nt":
        return None, []
    exe = Path(exe)
    cuda_hits = [h for h in exe.parent.rglob("ggml-cuda.dll") if h.is_file()]
    if not cuda_hits:
        return None, []
    cuda_dll = cuda_hits[0]
    folder = cuda_dll.parent
    try:
        data = cuda_dll.read_bytes()
    except Exception:
        return folder, []
    names = set()
    for m in re.finditer(rb"[A-Za-z0-9_\-\.]{4,48}\.dll", data):
        n = m.group(0).decode("ascii", "ignore")
        # nvcudart_hybrid64.dll — необязательный «гибридный» рантайм, он не нужен
        if n.lower().startswith(("cublas", "cudart", "nvrtc", "curand", "cufft", "nvjitlink")):
            names.add(n)
    missing = sorted(n for n in names if not (folder / n).is_file() and not shutil.which(n))
    return folder, missing


def _ensure_cuda_runtime(exe):
    """Если сборка с CUDA, а CUDA-библиотек рядом нет — докачать их (~0,4 ГБ)."""
    folder, missing = _cuda_missing(exe)
    if folder is None or not missing:
        return bool(folder is not None and not missing)
    majors = []
    for n in missing:
        m = re.search(r"_(\d+)\.dll$", n)
        if m:
            majors.append(int(m.group(1)))
    major = max(set(majors), key=majors.count) if majors else 13
    name = _CUDART12 if major == 12 else _CUDART15
    arc = RUNTIME / name
    try:
        print("[Neron Audio] llama-server умеет CUDA, но рядом нет библиотек CUDA — докачиваю…", flush=True)
        download(arc)
        _extract(arc, folder, flatten=True)
        try:
            arc.unlink()
        except Exception:
            pass
    except Exception as e:
        try:
            arc.unlink()
        except Exception:
            pass
        print("[Neron Audio] CUDA-библиотеки не установлены:", e, flush=True)
        return False
    _, still = _cuda_missing(exe)
    if still:
        print("[Neron Audio] после распаковки всё ещё нет: " + ", ".join(still), flush=True)
    return not still


def _ensure_server():
    """Install llama-server into runtime/b13519 (CUDA build + CUDA libs when NVIDIA is present)."""
    if not WIN:
        exe = server_path()
        if exe is None:
            raise RuntimeError("Установите runtime/llama-server / Install runtime/llama-server first")
        return exe
    RUNTIME.mkdir(parents=True, exist_ok=True)
    target = RUNTIME / _LLAMA_TAG
    zips = _server_zips()
    for i, name in enumerate(zips):
        arc = RUNTIME / name
        download(arc)
        if i == 0:
            _extract(arc, target)
        else:
            exe0 = server_path() or (target / SERVER)
            _extract(arc, Path(exe0).parent, flatten=True)
        try:
            arc.unlink()
        except Exception:
            pass
    exe = server_path()
    if exe is None:
        raise RuntimeError("Нет сервера / Server missing")
    _ensure_cuda_runtime(exe)
    return exe


# ----------------------------------------------------------------------------
#  What is missing + automatic download
# ----------------------------------------------------------------------------

def _llm_target_dir():
    """Куда положить Qwen GGUF: общая папка models/LLM (ComfyUI-Shared в Desktop)."""
    try:
        from . import song
        roots = song._llm_roots()
        for r in roots:
            if r.is_dir() and os.access(r, os.W_OK) and "comfyui-shared" in str(r).lower():
                return r
        for r in roots:
            if r.is_dir():
                return r
    except Exception:
        pass
    return Path(folder_paths.models_dir) / "LLM"


def _need_flash():
    from . import song
    return not song._ace_models()


def _need_xl():
    return len(xl_models.models()) < len(xl_models.WEIGHTS)


def _need_qwen():
    from . import song
    return not song._llm_models()


def _need_server():
    exe = server_path()
    if exe is None:
        return True
    if WIN and _driver_cuda_version() is not None and not _server_has_cuda(exe):
        return True      # старая CPU-сборка — обновим до CUDA, чтобы LLM считал на видеокарте
    return False


def _ensure_flash():
    if not _need_flash():
        return
    root = Path(folder_paths.get_folder_paths("checkpoints")[0])
    download(root / ACE)


def _ensure_xl():
    found = xl_models.models()
    for role, (folder, name, _, _) in xl_models.WEIGHTS.items():
        if role in found:
            continue
        paths = [Path(p) / name for p in folder_paths.get_folder_paths(folder)]
        # ComfyUI may list legacy unet/clip before diffusion_models/text_encoders.
        partials = [p for p in paths if p.with_suffix(p.suffix + ".part").is_file()]
        preferred = next((p for p in paths if p.parent.name == folder), paths[0])
        download(max(partials, key=lambda p: p.with_suffix(p.suffix + ".part").stat().st_size,
                     default=preferred))


def _ensure_qwen():
    if not _need_qwen():
        return
    download(_llm_target_dir() / QWEN)


def _ensure_llm():
    _ensure_qwen()
    if _need_server():
        _ensure_server()
    exe = server_path()
    if exe is not None:
        _ensure_cuda_runtime(exe)


def _auto_worker(flash_m, xl_m, llm_m):
    try:
        if flash_m:
            _ensure_flash()
        if xl_m:
            _ensure_xl()
        if llm_m:
            _ensure_llm()
        state["error"] = ""
    except Exception as e:
        state["error"] = str(e)[:250]
    finally:
        state["running"] = False
        state["finished"] = time.time()
        lock.release()


def ensure(flash=False, xl=False, llm=False):
    """Start a background download of everything missing for the requested parts.
    Returns: "ready" | "started" | "running" | "failed"."""
    flash_m = bool(flash) and _need_flash()
    xl_m = bool(xl) and _need_xl()
    llm_m = bool(llm) and (_need_qwen() or _need_server())
    if not (flash_m or xl_m or llm_m):
        return "ready"
    if state.get("running"):
        return "running"
    if state.get("error"):
        if time.time() - float(state.get("finished") or 0) < 15:
            return "failed"
        state["error"] = ""          # давняя ошибка — пробуем ещё раз (например, пропал интернет)
    if not lock.acquire(False):
        return "running"
    state.update(running=True, error="", file="", percent=0)
    threading.Thread(target=_auto_worker, args=(flash_m, xl_m, llm_m), daemon=True).start()
    return "started"


def install(full, xl=False):
    """Manual "Модели / Models" button: selected engine (+ LLM/runtime when full)."""
    try:
        if xl:
            _ensure_xl()
        else:
            _ensure_flash()
        if full:
            _ensure_llm()
        state["error"] = ""
    except Exception as e:
        state["error"] = str(e)[:250]
    finally:
        state["running"] = False
        state["finished"] = time.time()
        lock.release()


# ----------------------------------------------------------------------------
#  pip dependencies (soundfile, imageio-ffmpeg) — install automatically once
# ----------------------------------------------------------------------------

_DEPS_LOCK = threading.Lock()
_DEPS_TRIED = False


def missing_deps():
    out = []
    for mod, pkg in DEPS:
        try:
            found = importlib.util.find_spec(mod) is not None
        except Exception:
            found = False
        if not found:
            out.append(pkg)
    return out


def install_deps(verbose=True):
    """Install missing pip packages into the Python that runs ComfyUI (no restart needed)."""
    global _DEPS_TRIED
    pkgs = missing_deps()
    if not pkgs:
        _DEPS_TRIED = True
        return True
    with _DEPS_LOCK:
        pkgs = missing_deps()
        if not pkgs:
            _DEPS_TRIED = True
            return True
        if verbose:
            print("[Neron Audio] устанавливаю зависимости: " + ", ".join(pkgs), flush=True)
        try:
            cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check",
                   "--no-input", "--quiet", *pkgs]
            kw = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {}
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=900, **kw)
            if r.returncode != 0:
                tail = (r.stderr or r.stdout or "").strip().splitlines()[-3:]
                print("[Neron Audio] pip install не сработал: " + " | ".join(tail), flush=True)
                return False
        except Exception as e:
            print("[Neron Audio] pip install:", e, flush=True)
            return False
        still = missing_deps()
        _DEPS_TRIED = not still
        if still:
            print("[Neron Audio] всё ещё нет: " + ", ".join(still), flush=True)
            return False
        print("[Neron Audio] зависимости установлены: " + ", ".join(pkgs), flush=True)
        return True


def ensure_deps_async():
    """Call at package import: check and pip-install missing packages in the background."""
    global _DEPS_TRIED
    if _DEPS_TRIED or not missing_deps():
        _DEPS_TRIED = True
        return
    threading.Thread(target=install_deps, args=(True,), daemon=True).start()


@PromptServer.instance.routes.get("/neron_audio/setup")
async def status(request):
    return web.json_response(state, headers={"Cache-Control": "no-store"})


@PromptServer.instance.routes.post("/neron_audio/setup")
async def start(request):
    if request.remote not in ("127.0.0.1", "::1") or request.content_type != "application/json":
        raise web.HTTPForbidden()
    data = await request.json()
    full = data.get("full") is True
    xl = data.get("xl") is True
    if full and not WIN and not server_path():
        return web.json_response({"error": "Установите runtime/llama-server / Install runtime/llama-server first"})
    if lock.acquire(False):
        state.update(running=True, error="", file="", percent=0)
        threading.Thread(target=install, args=(full, xl), daemon=True).start()
    return web.json_response(state)
