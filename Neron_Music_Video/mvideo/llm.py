# -*- coding: utf-8 -*-
"""Локальный LLM для текстов Neron Music Video / local LLM helper.

RU: Переиспользует llama-server и GGUF-модель из models/LLM (те же, что у
    Neron Audio Studio, но без импорта из соседних пакетов). Сервер поднимается
    на время одного запроса и сразу останавливается: VRAM нужна ACE и H3.
    Перед запуском ComfyUI выгружает модели (/free), поэтому LLM и генерация
    не борются за память.
EN: Reuses the llama-server binary (from Neron Audio Studio runtime if present)
    and a GGUF model from models/LLM. The server runs for a single request and
    is stopped right away; ComfyUI models are unloaded before it starts.
"""

import atexit
import json
import os
import re
import shutil
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from contextlib import contextmanager
from pathlib import Path

import folder_paths

from .i18n import bi
from . import setup

SERVER_NAME = "llama-server.exe" if os.name == "nt" else "llama-server"
LLAMA_TAG = "b13519"
LLM_CTX = 8192
PREFERRED_MODEL = "Qwen3.5-9B-Q4_K_M.gguf"

_LOCK = threading.Lock()
_PROC = None
_PORT = 0
_MODEL = ""
_LOG = deque(maxlen=80)


# ---------------------------------------------------------------------------
#  Где лежат сервер и модель / where the server and the model live
# ---------------------------------------------------------------------------


def _custom_nodes_dirs():
    dirs = []
    try:
        dirs += [Path(p) for p in folder_paths.get_folder_paths("custom_nodes")]
    except Exception:
        pass
    try:
        dirs.append(Path(folder_paths.base_path) / "custom_nodes")
    except Exception:
        pass
    return dirs


def find_llama_server():
    """Путь к llama-server или None. Ищем в своём runtime и у соседних пакетов Neron."""
    env = os.environ.get("NERON_MV_LLAMA_SERVER")
    if env and os.path.isfile(env):
        return Path(env)
    for build in ("-cuda", "-cpu"):
        own = setup.RUNTIME / (LLAMA_TAG + build) / SERVER_NAME
        if own.is_file():
            return own
    for base in _custom_nodes_dirs():
        for pkg, sub in (("Neron_Music_Video", "runtime"), ("Neron_Audio_Studio", "runtime"),
                         ("Neron_LTX_Engine", "autoprompter/vendor"), ("neron-h3-full-pipeline", "runtime")):
            root = base / pkg / Path(sub)
            if not root.is_dir():
                continue
            for direct in (root / SERVER_NAME, root / LLAMA_TAG / SERVER_NAME):
                if direct.is_file():
                    return direct
            try:
                hits = [h for h in root.rglob(SERVER_NAME) if h.is_file()]
                if hits:
                    hits.sort(key=lambda p: len(p.parts))
                    return hits[0]
            except OSError:
                pass
    which = shutil.which(SERVER_NAME)
    return Path(which) if which else None


def _llm_dirs():
    dirs = []
    for key in ("LLM", "llm"):
        try:
            dirs += [Path(p) for p in folder_paths.get_folder_paths(key)]
        except Exception:
            pass
    try:
        dirs.append(Path(folder_paths.models_dir) / "LLM")
    except Exception:
        pass
    for key in ("checkpoints", "diffusion_models", "text_encoders", "vae"):
        try:
            for p in folder_paths.get_folder_paths(key):
                dirs.append(Path(p).resolve().parent / "LLM")
        except Exception:
            pass
    out, seen = [], set()
    for d in dirs:
        try:
            k = str(d.resolve()).lower()
        except OSError:
            k = str(d).lower()
        if k not in seen:
            seen.add(k)
            out.append(d)
    return out


def llm_models():
    """Подходящие GGUF-модели (без mmproj, не меньше 1 ГБ). Нужная — первой."""
    found, seen = [], set()
    for d in _llm_dirs():
        if not d.is_dir():
            continue
        try:
            files = list(d.glob("*.gguf"))
        except OSError:
            continue
        for p in files:
            low = p.name.lower()
            if "mmproj" in low or low.endswith(".part"):
                continue
            try:
                if p.stat().st_size < 1_000_000_000:
                    continue
                key = str(p.resolve()).lower()
            except OSError:
                continue
            if key not in seen:
                seen.add(key)
                found.append(p)
    found.sort(key=lambda p: (0 if p.name == PREFERRED_MODEL else 1, "q4_k_m" not in p.name.lower(), p.stat().st_size))
    return found


def llm_info():
    exe = find_llama_server()
    models = llm_models()
    return {
        "ready": bool(exe) and bool(models),
        "exe": exe.name if exe else "",
        "exe_path": str(exe) if exe else "",
        "model": models[0].name if models else "",
        "models": [p.name for p in models[:6]],
    }


def ensure_ready():
    """Проверить наличие LLM; иначе — понятная ошибка song.no_llm."""
    setup.language()


def is_busy():
    """Идёт ли сейчас запрос к LLM (llama-server занят или запускается)."""
    if _LOCK.locked():
        return True
    proc = _PROC
    return proc is not None and proc.poll() is None


# ---------------------------------------------------------------------------
#  llama-server на один запрос / one-request llama-server session
# ---------------------------------------------------------------------------


def _free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]
    finally:
        s.close()


def _free_comfy_memory():
    """Выгрузить модели ComfyUI из VRAM перед запуском LLM (порт — у PromptServer)."""
    try:
        from server import PromptServer
        port = getattr(PromptServer.instance, "port", None) or 8188
        req = urllib.request.Request(
            "http://127.0.0.1:%d/free" % int(port),
            data=json.dumps({"unload_models": True, "free_memory": True}).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=20) as r:
            r.read()
        time.sleep(1.0)
    except Exception as e:
        print("[Neron MV] /free:", e)


def _reader(proc):
    try:
        for raw in iter(proc.stdout.readline, b""):
            line = raw.decode("utf-8", errors="replace").rstrip()
            if line:
                _LOG.append(line)
    except Exception:
        pass


def _stop():
    global _PROC, _PORT, _MODEL
    proc = _PROC
    _PROC, _PORT, _MODEL = None, 0, ""
    if proc is None:
        return
    try:
        if proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                               capture_output=True, timeout=20)
            else:
                proc.terminate()
                try:
                    proc.wait(timeout=10)
                except Exception:
                    proc.kill()
        try:
            proc.wait(timeout=10)
        except Exception:
            pass
    except Exception as e:
        print("[Neron MV] остановка llama-server:", e)
    time.sleep(1.0)      # VRAM освобождается не мгновенно


atexit.register(_stop)


def _start(exe, model, projector=None):
    global _PROC, _PORT, _MODEL
    _stop()
    _free_comfy_memory()
    port = _free_port()
    cmd = [str(exe), "-m", str(model), "--host", "127.0.0.1", "--port", str(port),
           "-ngl", "999", "-c", str(LLM_CTX), "--no-webui", "--reasoning-budget", "0"]
    if projector:
        cmd += ["--mmproj", str(projector)]
    env = os.environ.copy()
    try:
        import torch as _torch
        tl = Path(_torch.__file__).resolve().parent / "lib"
        if tl.is_dir():
            env["PATH"] = str(tl) + os.pathsep + env.get("PATH", "")
    except Exception:
        pass
    flags = 0
    if os.name == "nt":
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    _LOG.clear()
    print("[Neron MV] Запуск LLM: %s (порт %d)" % (Path(model).name, port))
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=str(Path(exe).parent),
                            env=env, creationflags=flags)
    _PROC, _PORT, _MODEL = proc, port, str(model)
    threading.Thread(target=_reader, args=(proc,), daemon=True).start()
    t0 = time.time()
    while time.time() - t0 < 180:
        if proc.poll() is not None:
            tail = " | ".join(list(_LOG)[-4:])
            raise RuntimeError("llama-server завершился (код %s): %s" % (proc.returncode, tail[:300]))
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/health" % port, timeout=2) as r:
                if r.status == 200:
                    print("[Neron MV] LLM готов за %.1f с" % (time.time() - t0))
                    return
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError("llama-server не ответил за 180 секунд")


def _parse_json_obj(text):
    """Достать JSON-объект из ответа LLM (снять think-теги, ```-обёртку, хвосты)."""
    s = re.sub(r"<think>.*?</think>", "", str(text or ""), flags=re.S).strip()
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", s, flags=re.S).strip()
    i, j = s.find("{"), s.rfind("}")
    if i >= 0 and j > i:
        s = s[i:j + 1]
    try:
        obj = json.loads(s)
    except ValueError:
        obj = json.loads(re.sub(r",\s*([}\]])", r"\1", s))
    if not isinstance(obj, dict):
        raise RuntimeError("LLM вернул не JSON-объект")
    return obj


@contextmanager
def session(vision=False):
    """Keep one local server for a batch, release VRAM before H3 starts."""
    exe = setup.language(vision)
    if exe is None:
        raise RuntimeError(bi("song.no_llm"))
    models = llm_models()
    if not models:
        raise RuntimeError(bi("song.no_llm"))
    projector = None
    if vision:
        projector = next((root / "mmproj-F16.gguf" for root in _llm_dirs()
                          if (root / "mmproj-F16.gguf").is_file()), None)
        if not projector or models[0].name.lower() != PREFERRED_MODEL.lower():
            raise RuntimeError("Для анализа фото нужны Qwen3.5-9B-Q4_K_M.gguf и mmproj-F16.gguf")
    with _LOCK:
        try:
            _start(exe, models[0], projector)
            yield _ask
        finally:
            _stop()


def chat_json(messages, max_tokens=1400, temperature=0.85, timeout=300):
    with session() as ask:
        return ask(messages, max_tokens, temperature, timeout)


def _ask(messages, max_tokens=1400, temperature=0.85, timeout=300, schema=None):
    payload = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature,
               "response_format": {"type": "json_object"},
               "chat_template_kwargs": {"enable_thinking": False}}
    if schema:
        payload["response_format"]["schema"] = schema
    req = urllib.request.Request(
        "http://127.0.0.1:%d/v1/chat/completions" % _PORT,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            resp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("llama-server HTTP %s: %s" % (e.code, e.read(400).decode("utf-8", "replace"))) from e
    choice = (resp.get("choices") or [{}])[0]
    return _parse_json_obj((choice.get("message") or {}).get("content") or "")


def ask_text(messages, max_tokens=1400, temperature=0.85, timeout=300):
    """Сырой текст ответа LLM (без JSON-режима) — для режиссёра длинного клипа."""
    payload = {"messages": messages, "max_tokens": max_tokens, "temperature": temperature,
               "chat_template_kwargs": {"enable_thinking": False}}
    req = urllib.request.Request(
        "http://127.0.0.1:%d/v1/chat/completions" % _PORT,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            resp = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("llama-server HTTP %s: %s" % (e.code, e.read(400).decode("utf-8", "replace"))) from e
    choice = (resp.get("choices") or [{}])[0]
    return str((choice.get("message") or {}).get("content") or "")
