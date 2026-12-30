# -*- coding: utf-8 -*-
"""✨ Авто-промпт для Neron SCAIL: фото героя + кадры донора → описание ИТОГОВОГО видео (английский).

Почему это важно: SCAIL-2 обучен на подробных английских описаниях итогового ролика (кто теперь в
кадре, во что одет, что делает, что вокруг). С пустым промптом модель часто «приклеивает» фон с фото
героя вместо фона видео-донора. Поэтому пустой prompt в режиме замены движок заполняет сам (если есть
vision-модель), а в панели ноды есть кнопка «✨ Заполнить сцену». Мини-поле «Пожелание» («кот танцует вместо
девушки») склеивается с описанием сцены функцией compose_prompt.

Модель — Qwen3.5-9B (vision, GGUF + mmproj в models/LLM), сервер llama-server запускается только на GPU
(-ngl 999). Файлы те же, что у Neron Animate / AutoPrompter Studio; путь к llama-server можно задать
переменной окружения NERON_SCAIL_LLAMA_SERVER.
"""
import atexit
import base64
import collections
import hashlib
import io
import json
import logging
import os
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

log = logging.getLogger("Neron.SCAIL")
TAG = "[Neron SCAIL]"

CACHE_VERSION = "scail-scene-v2"
CACHE_VERSION_IDEA = "scail-idea-v1"
CACHE_MAX = 64
MAX_SIDE_PHOTO = 768
MAX_SIDE_FRAME = 640
JPEG_QUALITY = 90
CTX_SIZE = 8192
MAX_TOKENS = 520         # с --reasoning-budget 0 модель отвечает сразу (~150–250 токенов)
MAX_TOKENS_THINK = 1800  # без флага (старый llama-server): запас на размышления Qwen3.5 + ответ
TEMPERATURE = 0.2
START_TIMEOUT = 240
GEN_TIMEOUT = 300

SYSTEM_PROMPT = (
    "You write the text prompt for SCAIL-2, a video character-replacement model.\n"
    "Inputs: image 1 = reference photo of the NEW HERO; images 2..N = frames from the driving video, where the "
    "person shown there is REPLACED and must NOT be described.\n"
    "Write ONE English paragraph (55–110 words) describing the FINAL video after the replacement, as a plain "
    "visual description (no explanations, no notes):\n"
    "- WHO: the person from image 1 — apparent gender and age if clear, hair, face, clothing and accessories with "
    "colours, exactly as in image 1; ignore what the person in images 2..N wears;\n"
    "- WHAT THEY DO: the pose, gesture and action seen in images 2..N;\n"
    "- WHERE: ONLY the environment of images 2..N — place, walls, floor, furniture, objects, lighting, mood, shot "
    "framing and camera. Never use the background of image 1.\n"
    "Rules:\n"
    "- The outfit, hair and accessories of the new hero must come from image 1, NEVER from the person in "
    "images 2..N.\n"
    "- The background must come from images 2..N, NEVER from image 1.\n"
    "- Describe ONLY what is clearly visible; never guess and never invent hidden body parts, shoes, accessories, "
    "text, logos or surroundings.\n"
    "- Do NOT mention the words photo, reference, video, frame, image, replacement, prompt.\n"
    "- Reply with the paragraph only: no markdown, no bullets, no headings, no quotes, no intro."
)

USER_PROMPT = (
    "Image 1: reference photo of the new hero (take the person's look and clothes from here). "
    "Images 2+: driving video frames (take the action and the environment from here, NOT the clothes of the person "
    "there). Write the final-video prompt as one English paragraph."
)

# Пожелание пользователя («кот танцует вместо девушки») + факты сцены (фото + донор) → итоговый промпт.
COMPOSE_SYSTEM_PROMPT = (
    "You write the final text prompt for SCAIL-2, a video character-replacement model.\n"
    "You get a factual scene description (the new hero from the photo acting in the driving video's environment) "
    "and the user's wish in any language (often Russian), for example «кот танцует вместо девушки» = a cat "
    "dances instead of the girl.\n"
    "Write ONE English paragraph (55–110 words) describing the FINAL video, as a plain visual description "
    "(no explanations, no notes):\n"
    "- WHAT HAPPENS: keep the action, pose and motion from the scene description;\n"
    "- WHERE: keep the environment, background, walls, furniture, lighting, shot framing and camera from the scene "
    "description;\n"
    "- WHO: apply the user's wish. If the wish says who or what is in the frame instead of the hero (an animal, a "
    "robot, another character, another outfit), describe THAT subject performing the SAME action in the SAME "
    "environment, with concrete visible details (kind of animal, colour, fur/clothes); drop the parts of the scene "
    "description about the old hero that conflict with the wish. If the wish changes only an outfit, a detail or an "
    "action, change just that and keep the rest.\n"
    "Rules:\n"
    "- Only describe what can be seen in a video; never mention the photo, reference, video, frame, image, wish, "
    "prompt or replacement.\n"
    "- Do NOT explain, do NOT add notes; reply with the paragraph only: no markdown, no bullets, no headings, no "
    "quotes, no intro."
)

_RUN_LOCK = threading.Lock()
_CACHE_LOCK = threading.Lock()
_CACHE = collections.OrderedDict()
_CACHE_FILE = os.path.join(tempfile.gettempdir(), "neron_scail_captions.json")
_SERVER = {"proc": None}


class CaptionError(RuntimeError):
    """Понятная ошибка описания сцены (RU + EN)."""


# ---------------- кэш ----------------

def _load_cache():
    try:
        if os.path.isfile(_CACHE_FILE):
            with open(_CACHE_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                for k, v in data.items():
                    if isinstance(v, str) and v.strip():
                        _CACHE[k] = v
            while len(_CACHE) > CACHE_MAX:
                _CACHE.popitem(last=False)
    except Exception as e:
        log.warning("%s кэш описаний не прочитан: %s", TAG, e)


def _save_cache():
    try:
        tmp = _CACHE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(dict(_CACHE), f, ensure_ascii=False)
        os.replace(tmp, _CACHE_FILE)
    except Exception as e:
        log.warning("%s кэш описаний не сохранён: %s", TAG, e)


_load_cache()


# ---------------- поиск файлов ----------------

def _llm_roots():
    """Папки с LLM-моделями (models/LLM и соседние), как в AutoPrompter Studio."""
    roots = []
    try:
        import folder_paths
    except Exception:
        folder_paths = None
    if folder_paths is not None:
        for key in ("LLM", "llm"):
            try:
                for p in folder_paths.get_folder_paths(key):
                    roots.append(Path(p))
            except Exception:
                pass
        try:
            roots.append(Path(folder_paths.models_dir) / "LLM")
        except Exception:
            pass
        for key in ("diffusion_models", "checkpoints", "text_encoders", "vae", "loras"):
            try:
                for p in folder_paths.get_folder_paths(key):
                    roots.append(Path(p).parent / "LLM")
            except Exception:
                pass
    here = Path(__file__).resolve().parent
    for up in (here.parent.parent, here.parent.parent.parent.parent):
        roots.append(up / "models" / "LLM")
        roots.append(up / "ComfyUI-Shared" / "models" / "LLM")
    out, seen = [], set()
    for r in roots:
        try:
            key = str(r.resolve()).lower()
        except Exception:
            key = str(r).lower()
        if key not in seen and r.is_dir():
            seen.add(key)
            out.append(r)
    return out


def _all_gguf():
    out = []
    for root in _llm_roots():
        try:
            for dirpath, _dirs, files in os.walk(root):
                rel = Path(dirpath).relative_to(root)
                if "prompts" in rel.parts:
                    continue
                for fn in files:
                    if fn.lower().endswith(".gguf"):
                        name = fn if str(rel) == "." else (rel / fn).as_posix()
                        out.append((name, Path(dirpath) / fn))
        except Exception:
            continue
    return out


def _model_score(name):
    low = name.lower()
    if "mmproj" in low:
        return -1000
    s = 0
    if "qwen3.5-9b" in low:
        s += 100
    elif "qwen3.5" in low:
        s += 60
    elif "qwen" in low:
        s += 40
    elif any(k in low for k in ("vision", "vl", "llava", "gemma", "minicpm", "moondream", "idefics")):
        s += 20
    if "q8_0" in low:
        s += 15
    elif "q4_k_m" in low:
        s += 5
    if any(k in low for k in ("heretic", "defiant", "unsloth")):
        s += 2
    return s


def _mmproj_score(name):
    low = name.lower()
    if "mmproj" not in low:
        return -1000
    s = 10
    if "f16" in low or "bf16" in low:
        s += 5
    if "qwen" in low:
        s += 3
    return s


def _pick_model():
    """Возвращает (путь к vision-модели, путь к mmproj)."""
    files = _all_gguf()
    models = [(n, p) for n, p in files if "mmproj" not in n.lower()]
    mmprojs = [(n, p) for n, p in files if "mmproj" in n.lower()]
    if not models:
        roots = ", ".join(str(r) for r in _llm_roots()) or "не найдены / not found"
        raise CaptionError(
            "Не нашёл vision-модель для описания сцены: нужен GGUF Qwen3.5-9B и mmproj-F16.gguf в models/LLM. "
            "Эти файлы уже есть, если установлен пакет Neron H3 Full Pipeline (AutoPrompter Studio). "
            "Можно и просто описать итоговое видео вручную в поле prompt.\n\n"
            f"EN: No vision model found (need Qwen3.5-9B GGUF + mmproj in models/LLM). Folders checked: {roots}.")
    if not mmprojs:
        raise CaptionError(
            "Нашёл GGUF-модель, но нет mmproj (зрение) в models/LLM — без него картинки не прочитать. "
            "Положи mmproj-F16.gguf (из того же репозитория, что модель) в models/LLM.\n\n"
            "EN: No mmproj file found in models/LLM — the vision projector is required.")
    model = sorted(models, key=lambda x: (-_model_score(x[0]), x[0]))[0]
    mmproj = sorted(mmprojs, key=lambda x: (-_mmproj_score(x[0]), x[0]))[0]
    return model[1], mmproj[1]


def _find_llama_server():
    env = os.environ.get("NERON_SCAIL_LLAMA_SERVER")
    if env and os.path.isfile(env):
        return Path(env)
    w = shutil.which("llama-server") or (shutil.which("llama-server.exe") if os.name == "nt" else None)
    if w:
        return Path(w)
    exe_name = "llama-server.exe" if os.name == "nt" else "llama-server"
    dirs = []
    try:
        import folder_paths
        for cn in folder_paths.get_folder_paths("custom_nodes"):
            dirs.append(Path(cn))
    except Exception:
        pass
    dirs.append(Path(__file__).resolve().parent.parent)
    hits = []
    seen = set()
    for cn in dirs:
        try:
            key = str(cn.resolve()).lower()
        except Exception:
            key = str(cn).lower()
        if key in seen or not cn.is_dir():
            continue
        seen.add(key)
        for pat in (f"*/neron_autoprompter_studio/vendor/{exe_name}", f"*/vendor/{exe_name}",
                    f"*/*/vendor/{exe_name}", f"*/*/*/vendor/{exe_name}"):
            try:
                hits.extend(h for h in cn.glob(pat) if h.is_file())
            except Exception:
                pass
    if not hits:
        return None
    hits.sort(key=lambda p: (0 if "autoprompter" in str(p).lower() else 1, len(str(p))))
    return hits[0]


def resolve_input_file(name):
    """Имя файла из LoadImage / LoadVideo → полный путь в папке input ComfyUI (с защитой от выхода из неё)."""
    name = str(name or "").strip().strip('"')
    if not name:
        return None
    try:
        import folder_paths
    except Exception:
        return None
    try:
        p = folder_paths.get_annotated_filepath(name)
        if p and os.path.isfile(p):
            return p
    except Exception:
        pass
    try:
        base = os.path.realpath(folder_paths.get_input_directory())
        p = os.path.realpath(os.path.join(base, name))
        if os.path.commonpath([base, p]) == base and os.path.isfile(p):
            return p
    except Exception:
        pass
    return None


# ---------------- llama-server (только GPU) ----------------

def _free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])
    finally:
        s.close()


def _kill_server(proc=None):
    proc = proc or _SERVER.get("proc")
    _SERVER["proc"] = None
    if proc is None:
        return
    try:
        if proc.poll() is None:
            if os.name == "nt":
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, timeout=15)
            else:
                proc.terminate()
                try:
                    proc.wait(timeout=8)
                except Exception:
                    proc.kill()
            try:
                proc.wait(timeout=8)
            except Exception:
                pass
            if proc.poll() is None:
                log.warning("%s llama-server не завершился после остановки (pid %s) — может держать VRAM/RAM", TAG, proc.pid)
    except Exception as e:
        log.warning("%s остановка llama-server: %s", TAG, e)


atexit.register(_kill_server)


def _start_server(exe, model, mmproj, ngl=999, reasoning_off=True):
    port = _free_port()
    cmd = [str(exe), "-m", str(model), "--host", "127.0.0.1", "--port", str(port),
           "-ngl", str(ngl), "-c", str(CTX_SIZE)]
    if mmproj:
        cmd += ["--mmproj", str(mmproj)]
    if reasoning_off:
        cmd += ["--reasoning-budget", "0"]
    env = os.environ.copy()
    path = []
    try:
        import torch
        tl = Path(torch.__file__).resolve().parent / "lib"
        if tl.is_dir():
            path.append(str(tl))
    except Exception:
        pass
    path.append(str(Path(exe).resolve().parent))
    if env.get("PATH"):
        path.append(env["PATH"])
    env["PATH"] = os.pathsep.join(path)
    logq = collections.deque(maxlen=100)
    kw = {}
    if os.name == "nt":
        kw["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=str(Path(exe).resolve().parent),
                            env=env, **kw)
    _SERVER["proc"] = proc

    def _reader():
        try:
            for raw in proc.stdout:
                try:
                    logq.append(raw.decode("utf-8", "replace").rstrip())
                except Exception:
                    pass
        except Exception:
            pass
    threading.Thread(target=_reader, daemon=True, name="neron-scail-llama-log").start()

    t0 = time.time()
    url = f"http://127.0.0.1:{port}/health"
    while time.time() - t0 < START_TIMEOUT:
        if proc.poll() is not None:
            _SERVER["proc"] = None
            tail = "\n".join(list(logq)[-10:])
            raise CaptionError(
                f"llama-server завершился при загрузке модели (код {proc.returncode}).\n"
                f"Часто это нехватка VRAM, неподходящий mmproj или старый llama-server без нужного флага. Последние строки лога:\n{tail}\n\n"
                f"EN: llama-server exited while loading (code {proc.returncode}); see the log tail above.")
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    log.info("%s llama-server готов за %.1f с (порт %d, -ngl %d, ctx %d)", TAG, time.time() - t0,
                             port, ngl, CTX_SIZE)
                    return proc, port, logq
        except Exception:
            pass
        time.sleep(0.5)
    _kill_server(proc)
    tail = "\n".join(list(logq)[-10:])
    raise CaptionError(
        f"llama-server не поднялся за {START_TIMEOUT} с.\nПоследние строки лога:\n{tail}\n\n"
        f"EN: llama-server did not start within {START_TIMEOUT} s.")


def _start_server_auto(exe, model, mmproj):
    """→ (proc, port, logq, reasoning_off). Только GPU (-ngl 999): на CPU не запускаем."""
    try:
        proc, port, logq = _start_server(exe, model, mmproj, ngl=999, reasoning_off=True)
        return proc, port, logq, True
    except CaptionError as e:
        low = str(e).lower()
        if "reasoning-budget" in low or ("invalid argument" in low and "exited while loading" in low):
            log.warning("%s llama-server не знает --reasoning-budget — запускаю без него", TAG)
            proc, port, logq = _start_server(exe, model, mmproj, ngl=999, reasoning_off=False)
            return proc, port, logq, False
        raise


# ---------------- картинки → data-uri ----------------

def _pil_to_data_uri(im, max_side):
    try:
        from PIL import Image, ImageOps
    except Exception as e:
        raise CaptionError(f"PIL недоступен: {e}\n\nEN: PIL is not available: {e}")
    try:
        im = ImageOps.exif_transpose(im)
    except Exception:
        pass
    im = im.convert("RGB")
    mx = max(im.size)
    if mx > max_side:
        k = max_side / float(mx)
        im = im.resize((max(1, int(round(im.width * k))), max(1, int(round(im.height * k)))), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=JPEG_QUALITY)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _bytes_to_data_uri(raw, max_side):
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception as e:
        raise CaptionError(f"Не удалось открыть фото как картинку: {e}\n\nEN: Could not read the photo as an image: {e}")
    return _pil_to_data_uri(im, max_side)


def _tensor_to_data_uri(t, max_side):
    import numpy as np
    from PIL import Image
    a = t
    if hasattr(a, "detach"):
        a = a.detach().float().cpu().numpy()
    if getattr(a, "ndim", 0) == 4:
        a = a[0]
    a = np.clip(a * 255.0 + 0.5, 0, 255).astype(np.uint8)[..., :3]
    return _pil_to_data_uri(Image.fromarray(a, "RGB"), max_side)


# ---------------- запрос к модели ----------------

def _request_chat(port, system, user_content, max_tokens=MAX_TOKENS):
    """→ (content, reasoning_content, finish_reason). user_content: строка или список частей chat-completions."""
    url = f"http://127.0.0.1:{port}/v1/chat/completions"
    payload = {
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user_content},
        ],
        "max_tokens": int(max_tokens),
        "temperature": TEMPERATURE,
        "top_p": 0.9,
    }
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=GEN_TIMEOUT) as r:
            data = json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", "replace")[:400]
        except Exception:
            pass
        raise CaptionError(f"llama-server вернул HTTP {e.code}: {err_body}\n\nEN: llama-server returned HTTP {e.code}.")
    except Exception as e:
        raise CaptionError(f"Не дождался ответа модели: {e}\n\nEN: LLM request failed: {e}")
    choice = (data.get("choices") or [{}])[0] or {}
    msg = choice.get("message") or {}
    text = msg.get("content")
    if isinstance(text, list):
        text = "\n".join(str(p.get("text", "")) for p in text if isinstance(p, dict))
    if not text:
        text = choice.get("text") or ""
    reasoning = msg.get("reasoning_content") or msg.get("reasoning") or ""
    if isinstance(reasoning, list):
        reasoning = "\n".join(str(p.get("text", "")) for p in reasoning if isinstance(p, dict))
    return str(text or ""), str(reasoning or ""), str(choice.get("finish_reason") or "")


def _request_caption(port, data_uris, max_tokens=MAX_TOKENS):
    """→ (content, reasoning_content, finish_reason)."""
    content = [{"type": "text", "text": USER_PROMPT}]
    for u in data_uris:
        content.append({"type": "image_url", "image_url": {"url": u}})
    return _request_chat(port, SYSTEM_PROMPT, content, max_tokens)


_LABEL_RE = re.compile(r"^(?:final\s+)?(?:video\s+)?(?:prompt|description|caption|paragraph)\s*[:\-–—]\s*", re.I)


def _clean_prompt(raw):
    text = str(raw or "")
    text = re.sub(r"<think>.*?</think>", " ", text, flags=re.S | re.I)
    text = re.sub(r"</?think>", " ", text, flags=re.I)
    text = text.replace("```", " ").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[*_`#>]+", "", text).strip()
    if not text:
        return ""
    # берём первый непустой абзац, метки «Prompt:» срезаем
    parts = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    para = parts[0] if parts else ""
    while True:
        m = _LABEL_RE.match(para)
        if not m:
            break
        para = para[m.end():].strip()
    para = para.strip().strip('"').strip("'").strip()
    para = re.sub(r"\s+", " ", para)
    return para[:1600].strip()


def _extract_from_reasoning(reasoning):
    """Запасной путь, если сервер без --reasoning-budget 0 и модель не успела выдать ответ."""
    if not reasoning:
        return ""
    text = str(reasoning).replace("\r", "\n")
    text = re.sub(r"[*_`#]+", "", text)
    cands = re.findall(r"\"([^\"\n]{80,1600})\"", text)
    if not cands:
        return ""
    best = max(cands, key=lambda s: len(s.split()))
    return _clean_prompt(best)


def _run_llm(key, system, user_content, what="сцена"):
    """Один запрос к Qwen через llama-server (только GPU) с кэшем по key → dict как у caption_images."""
    with _CACHE_LOCK:
        if key in _CACHE:
            _CACHE.move_to_end(key)
            return {"prompt": _CACHE[key], "cached": True, "seconds": 0.0, "model": "", "mmproj": ""}
    with _RUN_LOCK:
        with _CACHE_LOCK:
            if key in _CACHE:
                _CACHE.move_to_end(key)
                return {"prompt": _CACHE[key], "cached": True, "seconds": 0.0, "model": "", "mmproj": ""}
        t0 = time.time()
        exe = _find_llama_server()
        if exe is None:
            raise CaptionError(
                "Не нашёл llama-server.exe — он лежит в пакете Neron H3 Full Pipeline "
                "(neron_autoprompter_studio/vendor) или ComfyUI-LLM-text-processor. Поставь один из них "
                "(или укажи путь в NERON_SCAIL_LLAMA_SERVER). Можно и просто описать итоговое видео вручную в prompt.\n\n"
                "EN: llama-server.exe not found — install Neron H3 Full Pipeline (AutoPrompter Studio) or "
                "ComfyUI-LLM-text-processor, or set NERON_SCAIL_LLAMA_SERVER. You can also describe the output video by hand.")
        model, mmproj = _pick_model()
        # освободить VRAM от моделей ComfyUI (Wan и т.п.)
        try:
            from . import scail_engine as E
            E.free_memory("перед LLM (" + what + ")")
        except Exception as e:
            log.warning("%s free_memory: %s", TAG, e)
        proc = None
        try:
            proc, port, _logq, reasoning_off = _start_server_auto(exe, model, mmproj)
            raw_text, reasoning_txt, finish = _request_chat(
                port, system, user_content, MAX_TOKENS if reasoning_off else MAX_TOKENS_THINK)
        finally:
            _kill_server(proc)
            try:
                from . import scail_engine as E
                E.free_memory("после LLM (" + what + ")")
            except Exception:
                pass
        prompt = _clean_prompt(raw_text)
        if len(prompt) < 25:
            prompt = _extract_from_reasoning(reasoning_txt)
        if len(prompt) < 25:
            tail = f" (finish_reason={finish})" if finish else ""
            raise CaptionError("Модель вернула пустой ответ" + tail + ". Попробуй ещё раз.\n\n"
                               "EN: The model returned an empty answer. Try again.")
        with _CACHE_LOCK:
            _CACHE[key] = prompt
            _CACHE.move_to_end(key)
            while len(_CACHE) > CACHE_MAX:
                _CACHE.popitem(last=False)
            _save_cache()
        return {"prompt": prompt, "cached": False, "seconds": round(time.time() - t0, 1),
                "model": Path(model).name, "mmproj": Path(mmproj).name}


def caption_images(data_uris, what="сцены"):
    """Список data-uri (первое — фото героя, дальше кадры донора) → {'prompt', 'cached', 'seconds', 'model', 'mmproj'}."""
    if not data_uris:
        raise CaptionError("Нет картинок для описания.\n\nEN: No images to describe.")
    h = hashlib.sha1((CACHE_VERSION + ":").encode("utf-8"))
    for u in data_uris:
        h.update(u.encode("ascii", "ignore"))
        h.update(b"\n")
    key = h.hexdigest()
    content = [{"type": "text", "text": USER_PROMPT}]
    for u in data_uris:
        content.append({"type": "image_url", "image_url": {"url": u}})
    return _run_llm(key, SYSTEM_PROMPT, content, "сцена")


def compose_prompt(scene, idea):
    """Факты сцены (фото + донор) + пожелание пользователя («кот танцует вместо девушки») → итоговый англ. промпт.

    Если пожелание пустое — возвращает сцену как есть. Кэш по паре (сцена, пожелание).
    """
    scene = str(scene or "").strip()
    idea = str(idea or "").strip()
    if not idea:
        return {"prompt": scene, "cached": True, "seconds": 0.0, "model": "", "mmproj": ""}
    key = hashlib.sha1((CACHE_VERSION_IDEA + ":" + scene + "\n" + idea).encode("utf-8")).hexdigest()
    user_text = (
        "Scene description (from the hero photo and the driving video frames):\n"
        + (scene or "(no scene description provided — keep the subject simple and do not invent a background)")
        + "\n\nUser's wish:\n" + idea
        + "\n\nWrite the final-video prompt as one English paragraph."
    )
    return _run_llm(key, COMPOSE_SYSTEM_PROMPT, user_text, "пожелание")


# ---------------- входы движка и кнопки ----------------

def _video_frame_uris(path, skip=0.0, seconds=5.0):
    """2 кадра донора (начало взятого куска и его середина) → data-uri."""
    import cv2
    from PIL import Image
    cap = cv2.VideoCapture(path)
    out = []
    try:
        if not cap.isOpened():
            raise CaptionError("Не удалось открыть видео-донор как файл.\n\nEN: Could not open the driving video file.")
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        start = max(0, int(round(float(skip) * fps)))
        take = int(round(min(float(seconds or 5.0), 30.0) * fps))
        if n > 0:
            end = min(n, start + max(1, take))
        else:
            end = start + max(1, take)
        span = max(1, end - start)
        idxs = [start + int(span * 0.2), start + int(span * 0.6)]
        for idx in dict.fromkeys(idxs):
            if n > 0:
                idx = min(max(0, idx), n - 1)
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(idx))
            ok, fr = cap.read()
            if not ok or fr is None:
                continue
            fr = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB)
            out.append(_pil_to_data_uri(Image.fromarray(fr, "RGB"), MAX_SIDE_FRAME))
    finally:
        cap.release()
    return out


def caption_tensors(photo, frames, fps=30.0, skip=0.0, seconds=5.0):
    """Фото героя и кадры донора тензорами (как в движке) → caption_images(...)."""
    uris = [_tensor_to_data_uri(photo, MAX_SIDE_PHOTO)]
    try:
        n = int(frames.shape[0])
    except Exception:
        n = 0
    if n > 0:
        if n == 1:
            idxs = [0]
        else:
            a = min(n - 1, int(n * 0.2))
            b = min(n - 1, int(n * 0.6))
            idxs = list(dict.fromkeys([a, max(a, b)]))
        for i in idxs:
            uris.append(_tensor_to_data_uri(frames[i], MAX_SIDE_FRAME))
    return caption_images(uris)


def caption_inputs(image_name, video_name="", skip=0.0, seconds=5.0):
    """Файлы из папки input ComfyUI (LoadImage → photo, LoadVideo → video) → caption_images(...)."""
    p_img = resolve_input_file(image_name)
    if not p_img:
        raise CaptionError(
            f"Не нашёл фото «{image_name}» в папке input ComfyUI. Подключи к входу photo ноду LoadImage с существующим "
            f"файлом.\n\nEN: Photo «{image_name}» was not found in ComfyUI's input folder.")
    try:
        with open(p_img, "rb") as f:
            raw = f.read()
    except Exception as e:
        raise CaptionError(f"Не удалось прочитать фото «{image_name}»: {e}\n\nEN: Could not read photo «{image_name}»: {e}")
    uris = [_bytes_to_data_uri(raw, MAX_SIDE_PHOTO)]
    if video_name:
        p_vid = resolve_input_file(video_name)
        if not p_vid:
            raise CaptionError(
                f"Не нашёл видео-донор «{video_name}» в папке input ComfyUI. Подключи к входу video ноду LoadVideo с "
                f"существующим файлом.\n\nEN: Driving video «{video_name}» was not found in ComfyUI's input folder.")
        uris.extend(_video_frame_uris(p_vid, skip, seconds))
    return caption_images(uris)


# ---------------- маршрут для кнопки в панели ----------------

def register_routes():
    try:
        import asyncio
        from aiohttp import web
        from server import PromptServer
    except Exception:
        return
    routes = PromptServer.instance.routes
    if getattr(PromptServer.instance, "_neron_scail_caption_routes", False):
        return
    PromptServer.instance._neron_scail_caption_routes = True

    @routes.post("/neron_scail/caption")
    async def _caption(request):
        try:
            data = await request.json()
        except Exception:
            data = {}
        name = str((data or {}).get("image") or "").strip()
        video = str((data or {}).get("video") or "").strip()
        try:
            skip = max(0.0, float((data or {}).get("skip") or 0.0))
        except Exception:
            skip = 0.0
        try:
            seconds = float((data or {}).get("seconds") or 5.0)
        except Exception:
            seconds = 5.0
        if not name:
            return web.json_response({"ok": False, "error": "Не передано имя фото.\n\nEN: No photo name given."}, status=400)
        busy = False
        try:
            running, queued = PromptServer.instance.prompt_queue.get_current_queue_volatile()
            busy = bool(running) or bool(queued)
        except Exception:
            pass
        if busy:
            return web.json_response({"ok": False, "error": (
                "Подожди: ComfyUI занят генерацией (очередь не пуста). Кнопка «✨ Заполнить сцену» работает, когда очередь свободна.\n\n"
                "EN: ComfyUI is busy (queue is not empty). «✨ Fill scene» works when the queue is idle.")}, status=409)
        try:
            res = await asyncio.get_running_loop().run_in_executor(None, caption_inputs, name, video, skip, seconds)
            res["ok"] = True
            return web.json_response(res)
        except CaptionError as e:
            return web.json_response({"ok": False, "error": str(e)}, status=500)
        except Exception as e:
            log.exception("%s описание сцены упало", TAG)
            return web.json_response({"ok": False, "error": (
                f"Ошибка описания сцены: {e}\n\nEN: Scene caption failed: {e}")}, status=500)
