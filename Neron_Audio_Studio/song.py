# -*- coding: utf-8 -*-
"""
Neron Song Generator / Генератор песен

RU: Пишем песню словами: идея + стиль + настроение + язык вокала. LLM-«музыкальный директор»
    (Qwen в llama-server, если он есть рядом) придумывает название, описание звука (caption)
    и текст с тегами [Verse]/[Chorus]; без LLM — офлайн-шаблоны. Затем панель сама отправляет
    граф ACE Music v1 Flash в ComfyUI (CheckpointLoader → Generate ABC → Generate Music →
    KSampler → VAEDecodeAudio → SaveAudioAdvanced). Нода отдаёт последнюю созданную песню
    в Студию / Пульт (sounds), звуком (audio) и путём к файлу (saved_path).
EN: Write a song with words: idea + style + mood + vocal language. An LLM "music director"
    (Qwen via a local llama-server when available) writes the title, the sound caption and
    tagged lyrics; without an LLM — offline templates. Then the panel submits the ACE Music
    v1 Flash graph to ComfyUI by itself. The node outputs the last created song to the Studio
    / Pult (sounds), as audio and as a file path.
"""

import os
import re
import json
import time
import atexit
import asyncio
import socket
import threading
import subprocess
import urllib.request
import urllib.error
from collections import deque
from pathlib import Path

import numpy as np
import torch
import folder_paths
from aiohttp import web
from server import PromptServer

from . import model_setup, xl_models
from .drum_machine import SAMPLE_RATE, _num
from .mixer import AUDIO_EXTS, media_path, load_audio_file

routes = PromptServer.instance.routes

ACE_MODEL_NAME = "ace_music_v1_flash_int8_convrot.safetensors"
ACE_MODEL_URL = ("https://huggingface.co/Comfy-Org/ACE-Music-V1-Flash/resolve/main/checkpoints/"
                 + ACE_MODEL_NAME)
ACE_NODES = ("AceMusicFlashGenerateABC", "TextEncodeAceMusicFlash", "EmptyAceMusicFlashLatentAudio",
             "SaveAudioAdvanced")
DUR_MIN = 10.0
DUR_MAX = 600.0
TEXT_MAX = 3900          # в шаблоне ACE: caption + lyrics <= 4096 символов
LLM_CTX = 8192

STYLE_EN = {
    "pop": "modern pop", "rock": "rock", "hiphop": "hip-hop", "electronic": "electronic dance",
    "rnb": "R&B / soul", "indie": "indie pop", "folk": "acoustic folk", "metal": "heavy metal",
    "jazz": "jazz", "lofi": "lo-fi chillhop", "disco": "disco / funk", "country": "country",
}
MOOD_EN = {
    "happy": "happy, bright", "sad": "sad, melancholic", "energetic": "energetic, driving",
    "calm": "calm, dreamy", "romantic": "romantic, warm", "epic": "epic, cinematic",
    "dark": "dark, moody", "funny": "playful, humorous",
}
MOOD_BPM = {"happy": 114, "sad": 76, "energetic": 128, "calm": 84, "romantic": 88, "epic": 100,
            "dark": 96, "funny": 118}


def _default_song_json():
    return json.dumps({"state": {}, "last_file": None, "last_title": "", "last_seed": None,
                       "last_duration": 0, "last_source": ""}, ensure_ascii=False)


def _parse_song(js):
    try:
        raw = json.loads(js) if isinstance(js, str) else js
    except Exception:
        raw = {}
    return raw if isinstance(raw, dict) else {}


# ----------------------------------------------------------------------------
#  Где лежат LLM и llama-server
# ----------------------------------------------------------------------------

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
        pass
    for key in ("diffusion_models", "checkpoints", "text_encoders", "vae"):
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


def _llm_models():
    return [p for root in _llm_roots() if root.is_dir()
            for p in root.rglob(model_setup.QWEN) if p.is_file() and p.stat().st_size == model_setup.Q_SIZE]


def _find_llama_server(use_cache=True):
    return model_setup.server_path()


# ----------------------------------------------------------------------------
#  llama-server: запуск на свободном порту, один запрос, остановка (VRAM нужна ACE)
# ----------------------------------------------------------------------------

_LLM_LOCK = threading.Lock()       # один «директор» за раз
_LLM_PROC = None
_LLM_PORT = 0
_LLM_MODEL = ""
_LLM_LOG = deque(maxlen=80)


def _free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]
    finally:
        s.close()


def _read_llm_log(proc):
    try:
        for raw in iter(proc.stdout.readline, b""):
            line = raw.decode("utf-8", errors="replace").rstrip()
            if line:
                _LLM_LOG.append(line)
    except Exception:
        pass


def _llm_stop():
    global _LLM_PROC, _LLM_PORT, _LLM_MODEL
    proc = _LLM_PROC
    _LLM_PROC, _LLM_PORT, _LLM_MODEL = None, 0, ""
    if proc is None:
        return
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
            proc.wait(timeout=10)
        except Exception:
            pass
    except Exception as e:
        print("[Neron Song] остановка llama-server:", e)
    time.sleep(1.0)      # VRAM освобождается не мгновенно


atexit.register(_llm_stop)


def _free_comfy_memory():
    """Выгрузить модели ComfyUI из VRAM перед запуском LLM (ACE ~10 ГБ + Qwen ~6 ГБ не влезут вместе)."""
    try:
        port = getattr(PromptServer.instance, "port", None)
        if not port:
            return
        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/free",
            data=json.dumps({"unload_models": True, "free_memory": True}).encode("utf-8"),
            headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=20) as r:
            r.read()
        time.sleep(1.0)
    except Exception as e:
        print("[Neron Song] /free:", e)


def _llm_start(exe, model):
    global _LLM_PROC, _LLM_PORT, _LLM_MODEL
    _llm_stop()
    _free_comfy_memory()
    port = _free_port()
    cmd = [str(exe), "-m", str(model), "--host", "127.0.0.1", "--port", str(port),
           "-ngl", "999", "-c", str(LLM_CTX), "--no-webui", "--reasoning-budget", "0"]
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
    _LLM_LOG.clear()
    print(f"[Neron Song] Запуск LLM: {Path(model).name} (порт {port})")
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, cwd=str(Path(exe).parent),
                            env=env, creationflags=flags)
    _LLM_PROC, _LLM_PORT, _LLM_MODEL = proc, port, str(model)
    threading.Thread(target=_read_llm_log, args=(proc,), daemon=True).start()
    t0 = time.time()
    while time.time() - t0 < 180:
        if proc.poll() is not None:
            tail = " | ".join(list(_LLM_LOG)[-4:])
            raise RuntimeError(f"llama-server завершился (код {proc.returncode}) / llama-server exited with code {proc.returncode}: {tail[:300]}")
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as r:
                if r.status == 200:
                    print(f"[Neron Song] LLM готов за {time.time() - t0:.1f} с")
                    return
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError("llama-server не ответил за 180 секунд / llama-server timed out after 180 seconds")


def _llm_chat(messages, max_tokens=1400, temperature=0.85, timeout=300):
    url = f"http://127.0.0.1:{_LLM_PORT}/v1/chat/completions"
    payload = {
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "chat_template_kwargs": {"enable_thinking": False},
    }
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = ""
        try:
            body = e.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            pass
        raise RuntimeError(f"llama-server HTTP {e.code}: {body}")


# ----------------------------------------------------------------------------
#  LLM-«музыкальный директор»: идея -> {title, caption, lyrics}
# ----------------------------------------------------------------------------

def _sys_prompt(lang, instrumental, duration):
    lang_name = "Russian" if lang == "ru" else "English"
    voc = ("The song is INSTRUMENTAL (no vocals): \"lyrics\" must be an empty string \"\", and "
           "\"caption\" must describe instrumental music with no singing."
           if instrumental else
           f"The song has VOCALS in {lang_name}. Write every lyric line in {lang_name} (Cyrillic for Russian, "
           f"natural and singable; no transliteration, never mix other languages or English words into the lines). "
           f"\"caption\" stays in English and must mention that the vocals are in {lang_name}.")
    if instrumental:
        shape = ("Give the lead instrument a short, identifiable motif. Describe how it returns with "
                 "a change in rhythm, register or harmony. Keep lyrics empty.")
    elif duration < 30:
        shape = "Start immediately with [Chorus], just 2-4 short lines. No long intro."
    elif duration < 75:
        shape = ("Target length is short (under 75 seconds): use [Intro], [Verse 1], [Chorus], [Final Chorus], [Outro] "
                 "and keep lyrics compact.")
    elif duration < 150:
        shape = "Structure: [Intro], [Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Chorus], [Bridge], [Final Chorus], [Outro]."
    else:
        shape = ("Structure: [Intro], [Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Pre-Chorus], [Chorus], [Bridge], "
                 "[Final Chorus], [Outro].")
    return (
        "You are a professional music producer and lyricist. You write a brief for an AI music generator "
        "that turns text into a song.\n"
        "Return ONLY one JSON object (no markdown, no comments) with exactly these keys:\n"
        "  \"title\": song title in the vocal language, 2-5 words, no quotes;\n"
        "  \"caption\": ENGLISH description of the MUSICAL SOUND only: genre, mood, tempo (BPM), key, time signature, "
        "instrumentation, drum style, production, type of voice. 2-4 sentences, 350-700 characters. Never quote the lyrics. "
        "Pick a specific groove and describe what the bass plays against it. Give the lead a distinctive "
        "melodic contour, rhythm and timbre. Describe a sparse opening, a contrasting hook and a clean ending "
        "that fit the requested length. Respect the user's instrumentation, tempo and genre. Avoid generic "
        "quality adjectives. For non-English vocals, name the language (for example \"Russian-language vocals\").\n"
        "  \"lyrics\": sung lyrics with structure tags on their own lines, always in English tags like [Intro], [Verse 1], "
        "[Pre-Chorus], [Chorus], [Verse 2], [Bridge], [Final Chorus], [Outro]. No explanations, no notes, no markdown.\n"
        f"{voc}\n"
        f"{shape}\n"
        "Caption and lyrics together must be at most 3600 characters. For vocals, repeat the same short hook, "
        "match line lengths and stresses, and leave space for instrumental answers. "
        "Never mention AI, prompts or JSON inside the lyrics."
    )


def _llm_generate(idea, style, mood, lang, instrumental, duration):
    exe = _find_llama_server(use_cache=False)
    if exe is None:
        raise RuntimeError("Установите сервер через «Модели» / Install the server via Models")
    models = _llm_models()
    if not models:
        raise RuntimeError("LLM-модель .gguf не найдена в models/LLM / No GGUF model found in models/LLM")
    _llm_start(exe, models[0])
    st = STYLE_EN.get(style.lower(), style or "Follow the idea. If unspecified, choose a fitting genre and instrumentation.")
    mo = MOOD_EN.get(mood.lower(), mood or "Infer the mood and dynamics from the idea.")
    user = (f"Idea of the song (may be in Russian or English): {idea or '(no idea given - surprise me with something catchy and universal)'}\n"
            f"Style: {st}\nMood: {mo}\nVocals: {'instrumental, no vocals' if instrumental else 'vocals in ' + ('Russian' if lang == 'ru' else 'English')}\n"
            f"Target length: about {int(duration)} seconds.\nWrite the JSON now.")
    resp = _llm_chat([{"role": "system", "content": _sys_prompt(lang, instrumental, duration)},
                      {"role": "user", "content": user}])
    text = ((resp.get("choices") or [{}])[0].get("message") or {}).get("content") or ""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S).strip()
    s = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.S).strip()
    i, j = s.find("{"), s.rfind("}")
    if i >= 0 and j > i:
        s = s[i:j + 1]
    try:
        obj = json.loads(s)
    except Exception:
        obj = json.loads(re.sub(r",\s*([}\]])", r"\1", s))
    if not isinstance(obj, dict):
        raise RuntimeError("LLM вернул не JSON-объект / Invalid JSON from the language model")
    return obj


# ----------------------------------------------------------------------------
#  Офлайн-шаблоны (LLM недоступен): всё равно понятная песня
# ----------------------------------------------------------------------------

def _hook_from_idea(idea, lang):
    s = re.sub(r"[\r\n\[\]{}]+", " ", str(idea or ""))
    s = re.sub(r"\s+", " ", s).strip(" .,!?-—")
    if not s or len(s) < 3:
        return ""
    words = s.split()
    if len(words) > 7:
        s = " ".join(words[:7])
    return s[:60]


def _fallback_lyrics(lang, hook):
    h = hook or ("this melody in my heart" if lang != "ru" else "эта мелодия в сердце")
    if lang == "ru":
        return (
            "[Intro]\n(лёгкие аккорды, бит набирает ход)\n\n"
            "[Verse 1]\nУтро красит город в золотой\nЯ иду по улице с мечтой\nКаждый шаг — как новая строка\nПесня начинается слегка\n\n"
            f"[Pre-Chorus]\nИ пусть весь мир замрёт на миг\nЯ слышу главный свой мотив\n\n"
            f"[Chorus]\n{h}\nМы поём с тобой вдвоём\n{h}\nСердце бьётся в унисон\nПусть летит над городами\nНаша песня вместе с нами\n\n"
            "[Verse 2]\nВечер прячет солнце за дома\nНо в душе по-прежнему весна\nЯ ловлю улыбки на лету\nИ рисую новую мечту\n\n"
            "[Chorus]\n" + h + "\nМы поём с тобой вдвоём\n" + h + "\nСердце бьётся в унисон\nПусть летит над городами\nНаша песня вместе с нами\n\n"
            "[Outro]\n(музыка тает, эхо последних слов)\n"
        )
    return (
        "[Intro]\n(warm chords, the beat rolls in)\n\n"
        "[Verse 1]\nMorning paints the city gold and new\nEvery little step is leading back to you\nEvery moment is a brand new line\nSomehow all the pieces fall in line\n\n"
        "[Pre-Chorus]\nAnd the whole wide world can wait a while\nI can hear the rhythm make me smile\n\n"
        f"[Chorus]\n{h}\nWe are singing side by side\n{h}\nEvery heartbeat, every night\nLet it fly across the sky\nOur song is never saying goodbye\n\n"
        "[Verse 2]\nEvening hides the sun behind the town\nBut the music never lets us down\nCatching every smile along the way\nTurning every moment into play\n\n"
        "[Chorus]\n" + h + "\nWe are singing side by side\n" + h + "\nEvery heartbeat, every night\nLet it fly across the sky\nOur song is never saying goodbye\n\n"
        "[Outro]\n(music fades, last echoes of the chorus)\n"
    )


def _fallback_direct(idea, style, mood, lang, instrumental, duration):
    st = STYLE_EN.get(style.lower(), style.strip() or "modern pop")
    mo = MOOD_EN.get(mood.lower(), mood.strip() or "uplifting, catchy")
    bpm = MOOD_BPM.get(mood.lower(), 104)
    hook = _hook_from_idea(idea, lang)
    lang_name = "Russian" if lang == "ru" else "English"
    if instrumental:
        caption = (f"{st.capitalize()} instrumental track, {mo} mood, about {bpm} BPM, 4/4, strong lead melody and a "
                   "memorable hook, rich arrangement that builds from a gentle intro to a full, bright finish, "
                   "clean radio-ready production. Instrumental, no vocals.")
        lyrics = ""
        title = hook[:48] or {"ru": "Инструментальная тема", "en": "Instrumental Theme"}[lang]
    else:
        caption = (f"{st.capitalize()} song with {lang_name}-language vocals, {mo} mood, about {bpm} BPM, 4/4, "
                   f"memorable sing-along chorus, expressive clear lead voice, warm guitars and synths, tight drums and "
                   f"bass locked together, bright modern radio-ready mix.")
        lyrics = _fallback_lyrics(lang, hook)
        title = hook[:48] or {"ru": "Новая песня", "en": "New Song"}[lang]
    return title, caption, lyrics


# ----------------------------------------------------------------------------
#  Текст: чистка и ограничения ACE Music Flash
# ----------------------------------------------------------------------------

def _one_line(s, limit=60):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    s = s.strip("\"'«»“”`").strip()
    return s[:limit].strip()


def _norm_lyrics(s):
    s = str(s or "").replace("\r\n", "\n").replace("\r", "\n")
    s = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", s.strip(), flags=re.S)
    s = re.sub(r"[ \t]+\n", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def _fit_text(caption, lyrics):
    caption = re.sub(r"[ \t]+", " ", str(caption or "")).strip()
    lyrics = _norm_lyrics(lyrics)
    if len(caption) > TEXT_MAX - 240:
        caption = caption[:TEXT_MAX - 240].rsplit(" ", 1)[0].rstrip(" ,.;:")
    room = TEXT_MAX - len(caption) - 2
    if len(lyrics) > room:
        cut = lyrics[:max(0, room)]
        k = cut.rfind("\n")
        lyrics = (cut[:k] if k > room * 0.6 else cut).rstrip()
    return caption, lyrics


def _ensure_vocal_note(caption, lang, instrumental):
    low = caption.lower()
    if instrumental:
        if "instrumental" not in low and "no vocal" not in low:
            caption = caption.rstrip(" .") + ". Instrumental, no vocals."
        return caption
    name = "Russian" if lang == "ru" else "English"
    if name.lower() not in low:
        caption = caption.rstrip(" .") + f". Lead vocals in {name}."
    return caption


def _direct_sync(data):
    lang = "ru" if str(data.get("vocal_lang") or data.get("lang") or "en").lower().startswith("ru") else "en"
    idea = str(data.get("idea") or "").strip()[:500]
    style = str(data.get("style") or "").strip()[:60]
    mood = str(data.get("mood") or "").strip()[:60]
    if style.lower() in ("auto", "any", "-"):
        style = ""
    if mood.lower() in ("auto", "any", "-"):
        mood = ""
    instrumental = bool(data.get("instrumental"))
    duration = _num(data.get("duration"), 90, DUR_MIN, DUR_MAX)
    note, source = "", "llm"
    title = caption = lyrics = ""
    with _LLM_LOCK:
        try:
            obj = _llm_generate(idea, style, mood, lang, instrumental, duration)
            title = _one_line(obj.get("title"), 60)
            caption = str(obj.get("caption") or "").strip()
            lyrics = "" if instrumental else _norm_lyrics(obj.get("lyrics"))
            if not caption:
                raise RuntimeError("LLM вернул пустой caption / The language model returned an empty sound description")
            if not instrumental and not lyrics:
                raise RuntimeError("Нет текста песни / The language model returned no lyrics")
        except Exception as e:
            source = "template"
            note = str(e)[:300]
            print("[Neron Song] LLM-директор недоступен, работаю по шаблону:", note)
        finally:
            _llm_stop()
    if source == "template":
        title, caption, lyrics = _fallback_direct(idea, style, mood, lang, instrumental, duration)
    else:
        if not title:
            title = _hook_from_idea(idea, lang)[:48] or {"ru": "Новая песня", "en": "New Song"}[lang]
        caption = _ensure_vocal_note(caption, lang, instrumental)
    caption, lyrics = _fit_text(caption, lyrics)
    return {"title": title or "Neron Song", "caption": caption, "lyrics": lyrics, "source": source,
            "note": note, "vocal_lang": lang, "instrumental": instrumental, "duration": int(duration)}


# ----------------------------------------------------------------------------
#  Граф ACE Music v1 Flash (как в официальном шаблоне Comfy-Org)
# ----------------------------------------------------------------------------

def _ace_models():
    try:
        names = list(folder_paths.get_filename_list("checkpoints"))
    except Exception:
        names = []
    flash = []
    for n in names:
        if "ace_music" not in n.lower() or "flash" not in n.lower():
            continue
        if Path(n).name == model_setup.ACE:
            path = folder_paths.get_full_path("checkpoints", n)
            if not path or Path(path).stat().st_size != model_setup.FILES[model_setup.ACE][1]:
                continue
        flash.append(n)
    flash.sort(key=lambda n: (0 if n == ACE_MODEL_NAME else 1, len(n)))
    return flash


def _missing_ace_nodes():
    try:
        import nodes as _nodes
        reg = _nodes.NODE_CLASS_MAPPINGS
    except Exception:
        return []
    return [n for n in ACE_NODES if n not in reg]


def _slug(title):
    s = re.sub(r"[^\w\-]+", "_", str(title or ""), flags=re.UNICODE).strip("_")
    return (s[:40].strip("_") or "NeronSong")


def build_song_graph(caption, lyrics, duration, seed, title, model_name):
    """API-граф: Checkpoint → GenerateABC → TextEncode → EmptyLatent → KSampler → VAEDecode → SaveAudio."""
    seed = int(seed) & 0xFFFFFFFFFFFF
    dur = round(float(_num(duration, 90, DUR_MIN, DUR_MAX)) * 25) / 25.0      # шаг duration у ACE — 0.04
    prefix = "audio/NeronSong_" + _slug(title)
    return {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": model_name}},
        "2": {"class_type": "AceMusicFlashGenerateABC", "inputs": {
            "clip": ["1", 1], "caption": caption, "lyrics": lyrics,
            "duration": dur, "seed": seed, "max_abc_tokens": 8192}},
        "3": {"class_type": "TextEncodeAceMusicFlash", "inputs": {
            "clip": ["1", 1], "caption": caption, "lyrics": lyrics, "duration": dur, "seed": seed,
            "use_abc": False, "plan_mode": "use supplied plan", "plan_mode.plan": ["2", 1], "abc": ["2", 0]}},
        "4": {"class_type": "EmptyAceMusicFlashLatentAudio", "inputs": {"seconds": ["3", 1], "batch_size": 1}},
        "5": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["3", 0]}},
        "6": {"class_type": "KSampler", "inputs": {
            "model": ["1", 0], "seed": seed, "steps": 15, "cfg": 1.0, "sampler_name": "ab3",
            "scheduler": "simple", "positive": ["3", 0], "negative": ["5", 0], "latent_image": ["4", 0],
            "denoise": 1.0}},
        "7": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["6", 0], "vae": ["1", 2]}},
        "8": {"class_type": "SaveAudioAdvanced", "inputs": {
            "audio": ["7", 0], "filename_prefix": prefix, "format": "flac"}},
    }


def _song_info():
    models = _ace_models()
    missing_nodes = _missing_ace_nodes()
    try:
        exe = _find_llama_server()
    except Exception:
        exe = None
    llm_models = _llm_models()
    return {
        "ok": True,
        "xl": xl_models.info(),
        "ace": {
            "ready": bool(models) and not missing_nodes,
            "model": models[0] if models else "",
            "models": models,
            "missing_nodes": missing_nodes,
            "filename": ACE_MODEL_NAME,
            "url": ACE_MODEL_URL,
            "size_gb": 6.92,
        },
        "llm": {
            "ready": bool(exe) and bool(llm_models),
            "exe": exe.name if exe else "",
            "exe_path": str(exe) if exe else "",
            "model": llm_models[0].name if llm_models else "",
            "models": [p.name for p in llm_models[:6]],
        },
        "limits": {"dur_min": DUR_MIN, "dur_max": DUR_MAX, "text_max": TEXT_MAX},
    }


# ----------------------------------------------------------------------------
#  API для панели
# ----------------------------------------------------------------------------

@routes.get("/neron_audio/song/info")
async def neron_song_info(request):
    loop = asyncio.get_running_loop()
    return web.json_response(await loop.run_in_executor(None, _song_info))


@routes.post("/neron_audio/song/direct")
async def neron_song_direct(request):
    try:
        data = await request.json()
    except Exception:
        data = {}
    data = data if isinstance(data, dict) else {}
    try:
        # LLM-директор: Qwen + llama-server (+ CUDA) — если чего-то нет, качаем сами
        st = model_setup.ensure(llm=True)
        if st in ("started", "running"):
            return web.json_response({"ok": False, "code": "downloading", "pending": "llm",
                                      "job": dict(model_setup.state)}, status=202)
        loop = asyncio.get_running_loop()
        res = await loop.run_in_executor(None, _direct_sync, data)
        return web.json_response({"ok": True, **res})
    except Exception as e:
        return web.json_response({"ok": False, "error": str(e)}, status=500)


@routes.post("/neron_audio/song/graph")
async def neron_song_graph(request):
    try:
        data = await request.json()
    except Exception:
        data = {}
    data = data if isinstance(data, dict) else {}
    caption, lyrics = _fit_text(data.get("caption"), "" if data.get("instrumental") else data.get("lyrics"))
    if not caption:
        return web.json_response({"ok": False, "code": "empty_caption",
                                  "error": "Пустое описание звука (caption). Опишите песню или нажмите «Придумать текст». / Describe the sound or press Write lyrics."}, status=400)
    if not data.get("instrumental") and not lyrics:
        return web.json_response({"ok": False, "code": "empty_lyrics",
                                  "error": "Нет текста песни: впишите слова или включите «Без вокала». / Enter lyrics or select Instrumental."}, status=400)
    xl = data.get("engine") == "xl"
    # Модель выбранного движка: если её нет — запускаем фоновую загрузку сами
    st = model_setup.ensure(flash=not xl, xl=xl)
    if st in ("started", "running"):
        return web.json_response({"ok": False, "code": "downloading", "pending": "xl" if xl else "flash",
                                  "job": dict(model_setup.state)}, status=202)
    if st == "failed":
        return web.json_response({"ok": False, "code": "download_error",
                                  "error": "Не удалось скачать модель: " + str(model_setup.state.get("error") or "?")}, status=503)
    models = _ace_models()
    if not xl and not models:
        return web.json_response({"ok": False, "code": "no_model", "model": ACE_MODEL_NAME, "url": ACE_MODEL_URL,
                                  "size_gb": 6.92,
                                  "error": "Модель ACE Music v1 Flash не найдена в models/checkpoints. / ACE Music v1 Flash not found in models/checkpoints."}, status=400)
    want = str(data.get("model") or "").strip()
    model = "ACE-Step XL SFT" if xl else (want if want in models else models[0])
    # _direct_sync stops its own server. Never interrupt a second node writing lyrics.
    seed = data.get("seed")
    try:
        seed = int(seed) if seed not in (None, "") else int.from_bytes(os.urandom(6), "big")
    except Exception:
        seed = int.from_bytes(os.urandom(6), "big")
    title = _one_line(data.get("title"), 60) or "Neron Song"
    if xl:
        try:
            prompt = xl_models.song_graph(xl_models.models(), caption, lyrics,
                float(_num(data.get("duration"), 90, DUR_MIN, DUR_MAX)), seed,
                "ru" if data.get("language") == "ru" else "en", "audio/NeronSong_XL_" + _slug(title))
        except ValueError as e:
            return web.json_response({"ok": False, "error": str(e)}, status=400)
    else:
        prompt = build_song_graph(caption, lyrics, data.get("duration"), seed, title, model)
    return web.json_response({"ok": True, "prompt": prompt, "seed": seed, "model": model, "title": title,
                              "prefix": prompt["8"]["inputs"]["filename_prefix"],
                              "caption": caption, "lyrics": lyrics})


# ----------------------------------------------------------------------------
#  Нода: последняя созданная песня -> Студия / Пульт / звук / путь
# ----------------------------------------------------------------------------

class NeronSongGenerator:
    @classmethod
    def INPUT_TYPES(s):
        return {"required": {"song_json": ("STRING", {"default": _default_song_json()})}}

    RETURN_TYPES = ("NERON_SOUNDS", "AUDIO", "STRING")
    RETURN_NAMES = ("sounds", "audio", "saved_path")
    OUTPUT_TOOLTIPS = (
        "В Студию или Пульт (вход audio_N): последняя созданная песня / To the Studio or Pult (audio_N): the last created song",
        "Песня одним звуком (44.1 кГц) / The song as one sound (44.1 kHz)",
        "Путь к исходной песне / Original song file path",
    )
    FUNCTION = "generate"
    CATEGORY = "NeronAudio"
    DESCRIPTION = ("Генератор песен: ACE Music v1 Flash + LLM-директор. Нода отдаёт последнюю созданную песню. "
                   "Song generator: ACE Music v1 Flash + LLM director; outputs the last created song.")

    def generate(self, song_json):
        st = _parse_song(song_json)
        # Запуск процесса (Queue): сканируем папки и в фоне докачиваем всё, чего не хватает
        try:
            ui = st.get("state") if isinstance(st.get("state"), dict) else {}
            xl = str(ui.get("engine") or "flash").lower() == "xl"
            model_setup.ensure(flash=not xl, xl=xl, llm=True)
        except Exception as e:
            print("[Neron Song] автозагрузка моделей:", e)
        lf = st.get("last_file") if isinstance(st.get("last_file"), dict) else {}
        if not lf.get("name"):
            # A prewired generator is an empty channel until the first take.
            return ({"neron": "sounds", "sounds": []},
                    {"waveform": torch.zeros((1, 2, 0)), "sample_rate": SAMPLE_RATE}, "")
        path = media_path({"name": lf.get("name", ""), "subfolder": lf.get("subfolder", ""),
                           "type": lf.get("type", "output")}, AUDIO_EXTS)
        if not path:
            raise RuntimeError("[Neron] Файл песни не найден. Верните файл или сбросьте генератор. / "
                               "Song file missing. Restore it or reset the generator: " + str(lf["name"]))
        data = load_audio_file(path)
        title = _one_line(st.get("last_title"), 60) or "Neron Song"
        sounds = {"neron": "sounds", "sounds": [{"name": title, "wave": data}]}
        waveform = torch.from_numpy(np.ascontiguousarray(data.T)).float().unsqueeze(0)
        return (sounds, {"waveform": waveform, "sample_rate": SAMPLE_RATE}, path)


NODE_CLASS_MAPPINGS = {"NeronSongGenerator": NeronSongGenerator}
NODE_DISPLAY_NAME_MAPPINGS = {"NeronSongGenerator": "Neron Song Generator / Генератор песен 🎵"}
