"""Fixed, verified downloads for the local Song Generator."""
import hashlib
import os
import platform
import shutil
import tempfile
import threading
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
BUILD = "llama-b13519-bin-win-cpu-x64.zip"
FILES = {
    **xl_models.FILES,
    ACE: ("https://huggingface.co/Comfy-Org/ACE-Music-V1-Flash/resolve/1979a25ee34ef091fe5db38db08f4d6ad0649d0f/checkpoints/" + ACE,
          6916029163, "488199ccb20e60b094a89b4f0a1e3a1d490a474e82eafe81ccb7c8baaa7fa71f"),
    QWEN: ("https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/" + QWEN,
           Q_SIZE, "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8"),
    BUILD: ("https://github.com/ggml-org/llama.cpp/releases/download/b13519/" + BUILD,
            27719243, "e7c764a59c2f6d8200c88c5953a058deacef426212e5b850dd4e4fcefdf10506"),
}
lock = threading.Lock()
state = {"running": False, "win": WIN}


def server_path():
    for p in (RUNTIME / SERVER, RUNTIME / "b13519" / SERVER):
        if p.is_file():
            return p
    return None


def download(dest):
    url, size, expected = FILES[dest.name]
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.name != BUILD:
        raise RuntimeError("Файл уже есть, проверьте его / Check existing file: " + dest.name)
    part = dest.with_suffix(dest.suffix + ".part")
    offset = part.stat().st_size if part.exists() else 0
    if offset > size:
        part.unlink()
        offset = 0
    if shutil.disk_usage(dest.parent).free < size - offset + 512 * 1024**2:
        raise RuntimeError("Недостаточно места / Insufficient disk space")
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


def install_server():
    archive = RUNTIME / BUILD
    download(archive)
    with tempfile.TemporaryDirectory(dir=RUNTIME) as temp, zipfile.ZipFile(archive) as z:
        target = Path(temp) / "b13519"
        target.mkdir()
        for entry in z.namelist():
            if Path(entry).name == entry and (entry.endswith(".dll") or entry == SERVER or entry.startswith("LICENSE")):
                z.extract(entry, target)
        if not (target / SERVER).is_file():
            raise RuntimeError("Нет сервера / Server missing")
        target.rename(RUNTIME / "b13519")
    archive.unlink()


def install(full, xl=False):
    try:
        from . import song
        if xl:
            found = xl_models.models()
            for role, (folder, name, _, _) in xl_models.WEIGHTS.items():
                if role not in found:
                    paths = [Path(p) / name for p in folder_paths.get_folder_paths(folder)]
                    # ComfyUI may list legacy unet/clip before diffusion_models/text_encoders.
                    partials = [p for p in paths if p.with_suffix(p.suffix + ".part").is_file()]
                    preferred = next((p for p in paths if p.parent.name == folder), paths[0])
                    download(max(partials, key=lambda p: p.with_suffix(p.suffix + ".part").stat().st_size,
                                 default=preferred))
        elif not song._ace_models():
            root = Path(folder_paths.get_folder_paths("checkpoints")[0])
            download(root / ACE)
        if full and not server_path():
            install_server()
        if full and not song._llm_models():
            download(Path(folder_paths.models_dir) / "LLM" / QWEN)
    except Exception as e:
        state["error"] = str(e)[:250]
    finally:
        state["running"] = False
        lock.release()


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
