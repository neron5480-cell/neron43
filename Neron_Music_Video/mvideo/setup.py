"""On-demand assets for the current stage. No URLs or paths from HTTP clients."""
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request
import zipfile

import folder_paths

ASSETS = json.loads(Path(__file__).with_name("assets.json").read_text("utf8"))
RUNTIME = Path(__file__).resolve().parents[1] / "runtime"
_lock = threading.RLock()
_status = {}


class SetupError(RuntimeError):
    pass


def status():
    return dict(_status)


def _report(name="", done=0, size=0):
    global _status
    _status = dict(file=name, done=done, size=size) if name else {}


def _download(dest, item):
    _, name, url, size, expected = item
    if dest.is_file() and dest.stat().st_size == size and not name.endswith(".zip"):
        return
    if os.environ.get("NERON_MV_OFFLINE") == "1" or os.environ.get("HF_HUB_OFFLINE") == "1":
        raise SetupError("Офлайн: отсутствует " + name)
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(name + ".part")
    if name.endswith(".zip") and dest.exists():
        dest.replace(part)
    for attempt in range(3):
        try:
            offset = part.stat().st_size if part.exists() else 0
            if offset > size:
                part.unlink()
                offset = 0
            _report(name, offset, size)
            if shutil.disk_usage(dest.parent).free < size-offset+1024**3:
                raise SetupError(f"Недостаточно места: {dest.parent}, нужно {(size-offset)/1e9:.2f} ГБ + резерв 1 ГБ")
            print(f"[Neron MV] {name}: {offset/1e6:.1f}/{size/1e6:.1f} MB", flush=True)
            if offset < size:
                headers = {"Accept-Encoding": "identity", "User-Agent": "NeronMusicVideo/1"}
                if offset:
                    headers["Range"] = f"bytes={offset}-"
                with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=75) as res:
                    if res.status == 200:
                        offset = 0
                    elif res.status != 206 or not res.headers.get("Content-Range","").startswith(f"bytes {offset}-"):
                        raise OSError("Неверный диапазон HTTP")
                    with part.open("ab" if offset else "wb") as out:
                        while block := res.read(2**20):
                            offset += len(block)
                            if offset > size:
                                raise SetupError("Размер ответа превышает ожидаемый: " + name)
                            out.write(block)
                            _report(name, offset, size)
            if part.stat().st_size != size:
                raise OSError("Неполный файл")
            digest = hashlib.sha256()
            with part.open("rb") as f:
                for block in iter(lambda: f.read(4*1024**2), b""):
                    digest.update(block)
            if digest.hexdigest() != expected:
                part.unlink()
                raise OSError("Не совпала SHA-256")
            if dest.exists():
                dest.rename(dest.with_name(name + f".bad-{time.time_ns()}"))
            part.replace(dest)
            return
        except OSError as exc:
            if attempt == 2:
                raise SetupError(f"Загрузка {name}: {exc}. Повторите запуск для докачки.") from exc
            time.sleep(1+attempt)


def _dirs(kind):
    if kind == "torch":
        import torch
        return [Path(torch.hub.get_dir()) / "checkpoints"]
    if kind in ("LLM", "neron_face"):
        roots = [Path(d).parent / kind for d in folder_paths.get_folder_paths("checkpoints")]
        roots.append(Path(folder_paths.models_dir) / kind)
        if kind == "LLM":
            from .llm import _llm_dirs
            roots.extend(_llm_dirs())
        return roots
    return [Path(d) for d in folder_paths.get_folder_paths(kind)] or [Path(folder_paths.models_dir)/kind]


def hub_path(group):
    from huggingface_hub.constants import HF_HUB_CACHE
    _, _, _, org, repo, _, rev, *_ = ASSETS[group][0][2].split("/")
    return Path(HF_HUB_CACHE) / f"models--{org}--{repo}" / "snapshots" / rev


def hub_ready(group):
    root = hub_path(group)
    return all((root/name).is_file() and (root/name).stat().st_size == size
               for _,name,_,size,_ in ASSETS[group])


def ensure(*groups, skip=()):
    with _lock:
        try:
            for group in groups:
                for item in ASSETS[group]:
                    kind,name,_,size,_ = item
                    if name in skip:
                        continue
                    dirs = [hub_path(group)] if kind == "hub" else _dirs(kind)
                    if any((d/name).is_file() and (d/name).stat().st_size == size for d in dirs):
                        continue
                    if group == "matte" and any((d/"BiRefNet-matting.safetensors").is_file() for d in dirs):
                        continue
                    _download(dirs[0]/name, item)
        finally:
            _report()


def _install_server(cuda):
    tag = "b13519"
    target = RUNTIME / (tag + ("-cuda" if cuda else "-cpu"))
    RUNTIME.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=RUNTIME) as temp:
        tmp = Path(temp)
        for item in ASSETS["runtime"]:
            name = item[1]
            if ("cuda-12.4" if cuda else "cpu") not in name:
                continue
            archive = RUNTIME/name
            _download(archive, item)
            with zipfile.ZipFile(archive) as z:
                for member in z.infolist():
                    dest = tmp / Path(member.filename).name
                    if dest.suffix.lower() in (".dll", ".exe"):
                        with z.open(member) as src, dest.open("wb") as out:
                            shutil.copyfileobj(src, out)
            archive.unlink()
        subprocess.run([str(tmp/"llama-server.exe"), "--version"], cwd=temp,
                       check=True, capture_output=True, timeout=45, creationflags=subprocess.CREATE_NO_WINDOW)
        if target.exists():
            target.rename(target.with_name(target.name+f".bad-{time.time_ns()}"))
        tmp.rename(target)
    return target/"llama-server.exe"


def language(vision=False):
    from . import llm
    with _lock:
        try:
            exe = llm.find_llama_server()
            if not exe:
                if os.name != "nt" or platform.machine().lower() not in ("amd64","x86_64"):
                    raise SetupError("Для этой платформы нужен llama-server в PATH или NERON_MV_LLAMA_SERVER")
                import torch
                if torch.cuda.is_available() and torch.version.cuda:
                    try:
                        exe = _install_server(True)
                    except (OSError, RuntimeError, subprocess.SubprocessError, zipfile.BadZipFile) as exc:
                        print("[Neron MV] CUDA → CPU:", exc)
                if not exe:
                    exe = _install_server(False)
            if vision or not llm.llm_models():
                ensure("llm")
            if vision:
                ensure("vision")
            return exe
        finally:
            _report()
