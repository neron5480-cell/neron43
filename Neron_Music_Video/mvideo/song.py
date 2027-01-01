# -*- coding: utf-8 -*-
"""Песня Neron Music Video: бриф → текст и звук → дубли ACE → выбор и утверждение.

RU: Логика этапа «🎵 Песня» (веха M1), без привязки к HTTP — роуты в routes.py:
      * разбор брифа на what_song / how_sounds / what_clip (LLM, запасной вариант — шаблон);
      * «Придумать текст»: поэт видит только what_song (язык вокала, длина, инструментал);
      * «Придумать звук»: продюсер видит what_song + how_sounds, пишет английский caption;
      * «Создать песню» / «Ещё дубль»: граф ACE Music v1 Flash (по умолчанию) или
        ACE-Step 1.5 XL (эксперимент) уходит в /prompt, фоновая нить следит за /history,
        готовый файл переносится в song/takes/take_NN.flac и становится дублем;
      * «Своя песня»: готовая запись из output или загруженный файл — тоже дубль;
      * дубли хранятся в song/song.json, выбранный — в паспорте (song.audio_file и др.);
        новый дубль / правка текста, звука или вокала сбрасывает утверждение песни.

EN: Song-stage logic (milestone M1), HTTP-agnostic: brief split, lyrics/sound writing
    with the local LLM (template fallback), ACE Music Flash / ACE-Step XL generation
    through /prompt with a background watcher, own recordings, takes and approval.
"""

import json
import os
import re
import shutil
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import uuid

from pathlib import Path

import folder_paths

from . import llm
from . import media as M
from . import passport as P
from .i18n import ApiError, bi

# ---------------------------------------------------------------------------
#  Константы ACE / ACE constants
# ---------------------------------------------------------------------------

ACE_FLASH_MODEL = "ace_music_v1_flash_int8_convrot.safetensors"
ACE_FLASH_SIZE = 6916029163
ACE_FLASH_NODES = (
    "AceMusicFlashGenerateABC",
    "TextEncodeAceMusicFlash",
    "EmptyAceMusicFlashLatentAudio",
    "SaveAudioAdvanced",
)

XL_WEIGHTS = {
    "dit": ("diffusion_models", "acestep_v1.5_xl_sft_bf16.safetensors", 9974719930),
    "text": ("text_encoders", "qwen_0.6b_ace15.safetensors", 1191588248),
    "lm": ("text_encoders", "qwen_1.7b_ace15.safetensors", 3708523360),
    "vae": ("vae", "ace_1.5_vae.safetensors", 337431732),
}
XL_NODES = (
    "UNETLoader",
    "ModelSamplingAuraFlow",
    "DualCLIPLoader",
    "VAELoader",
    "TextEncodeAceStepAudio1.5",
    "EmptyAceStep1.5LatentAudio",
    "AudioAdjustVolume",
    "SaveAudioAdvanced",
)

DUR_MIN = 1.0
DUR_MAX = 600.0
TEXT_MAX = 3900          # caption + lyrics вместе по шаблону ACE: не больше 4096
CAPTION_MAX = 1500
LYRICS_MAX = 2800
MAX_UPLOAD = 400 * 1024 * 1024
POLL_SECONDS = 1.2

_JOB_LOCK = threading.RLock()
_JOBS = {}               # slug -> живая задача генерации (только пока идёт)


class _JobError(Exception):
    def __init__(self, key, text=""):
        self.key = key
        self.text = text or ""
        super().__init__(text or key)


# ---------------------------------------------------------------------------
#  Модели и ноды / models and nodes
# ---------------------------------------------------------------------------


def _missing_nodes(names):
    try:
        import nodes as _nodes
        reg = _nodes.NODE_CLASS_MAPPINGS
    except Exception:
        return []
    return [n for n in names if n not in reg]


def flash_models():
    try:
        names = list(folder_paths.get_filename_list("checkpoints"))
    except Exception:
        names = []
    hits = []
    for n in names:
        low = n.lower()
        if "ace_music" not in low or "flash" not in low:
            continue
        if Path(n).name == ACE_FLASH_MODEL:
            try:
                path = folder_paths.get_full_path("checkpoints", n)
                if not path or Path(path).stat().st_size != ACE_FLASH_SIZE:
                    continue
            except OSError:
                continue
        hits.append(n)
    hits.sort(key=lambda n: (0 if n == ACE_FLASH_MODEL else 1, len(n)))
    return hits


def xl_models():
    found = {}
    for role, (folder, name, size) in XL_WEIGHTS.items():
        try:
            entries = folder_paths.get_filename_list(folder)
        except Exception:
            entries = []
        for entry in entries:
            if Path(entry).name != name:
                continue
            try:
                path = folder_paths.get_full_path(folder, entry)
                if path and Path(path).stat().st_size == size:
                    found[role] = entry
                    break
            except OSError:
                pass
    return found


def _engine_status(engine):
    if engine == "ace_xl":
        found = xl_models()
        missing = [v[1] for k, v in XL_WEIGHTS.items() if k not in found]
        miss_nodes = _missing_nodes(XL_NODES)
        return {
            "ready": not missing and not miss_nodes,
            "missing_models": missing,
            "missing_nodes": miss_nodes,
        }
    models = flash_models()
    miss_nodes = _missing_nodes(ACE_FLASH_NODES)
    return {
        "ready": bool(models) and not miss_nodes,
        "model": models[0] if models else "",
        "models": models,
        "missing_nodes": miss_nodes,
        "filename": ACE_FLASH_MODEL,
    }


def info():
    """Готовность движков, LLM и пределы — для панели."""
    with _JOB_LOCK:
        busy = next(iter(_JOBS.keys()), "")
    return {
        "ok": True,
        "engines": {"ace_flash": _engine_status("ace_flash"), "ace_xl": _engine_status("ace_xl")},
        "llm": llm.llm_info(),
        "llm_busy": llm.is_busy(),
        "job_slug": busy,
        "limits": {"dur_min": DUR_MIN, "dur_max": DUR_MAX, "text_max": TEXT_MAX,
                   "caption_max": CAPTION_MAX, "lyrics_max": LYRICS_MAX, "max_upload": MAX_UPLOAD},
    }


# ---------------------------------------------------------------------------
#  Вспомогательное / helpers
# ---------------------------------------------------------------------------


def _load(slug):
    slug = str(slug or "").strip().lower()
    if not slug:
        raise ApiError("bad_request", 400)
    pp = P.load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + slug)
    return pp


def state_pack(slug, pp=None):
    pp = pp or _load(slug)
    sf = P.load_song_file(slug)
    return {
        "slug": slug,
        "project": pp,
        "takes": sf.get("takes") or [],
        "current": sf.get("current") or "",
    }


def _clean_str(v, limit):
    return str(v if v is not None else "").strip()[:limit]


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
    """Уложить caption + lyrics в лимит шаблона ACE (4096 символов)."""
    caption = re.sub(r"[ \t]+", " ", str(caption or "")).strip()
    lyrics = _norm_lyrics(lyrics)
    room = TEXT_MAX - len(lyrics) - 2
    if room < 1:
        raise ApiError("bad_request", 400, text="Текст превышает размер входа ACE. Сократи его перед генерацией.")
    if len(caption) > room:
        caption = caption[:room].rsplit(" ", 1)[0].rstrip(" ,.;:")
    return caption, lyrics


def _ensure_vocal_note(caption, lang, instrumental):
    low = caption.lower()
    if instrumental:
        if "instrumental" not in low and "no vocal" not in low:
            caption = caption.rstrip(" .") + ". Instrumental, no vocals."
        return caption
    name = "Russian" if lang == "ru" else "English"
    caption = re.sub(r"\b(?:Russian|English)(?=(?:[- ]language)?\s+(?:(?:female|male|lead|solo|backing)\s+)*(?:vocals?|singing|lyrics|voice)\b)|"
                     r"(?<=vocals in )(?:Russian|English)\b|(?<=sung in )(?:Russian|English)\b|"
                     r"(?<=sings in )(?:Russian|English)\b", name, caption, flags=re.I)
    if not re.search(r"\b" + name + r"(?:[- ]language)?\s+(?:vocals?|singing|lyrics)\b|"
                     r"\b(?:vocals?|sung|sings) in " + name + r"\b", caption, re.I):
        caption = caption.rstrip(" .") + ". Lead vocals in %s." % name
    return caption


def _voice_caption(caption, pp, inst):
    gender = pp["settings"].get("vocal_gender", "auto")
    if inst:
        return _ensure_vocal_note(caption, _resolve_lang(pp), True)
    if gender not in ("male","female"):
        return caption
    opposite = "male" if gender == "female" else "female"
    caption = re.sub(r"\b" + opposite + r"\b", gender, caption, flags=re.I)
    cue = f"Solo {gender} lead vocals."
    return caption if cue.lower() in caption.lower() else cue + " " + caption


def _vocal_request(pp, lang, inst):
    if inst:
        return "instrumental, no vocals"
    gender = pp["settings"].get("vocal_gender", "auto")
    lead = f"solo {gender} lead " if gender in ("male","female") else ""
    return lead + "vocals in " + ("Russian" if lang == "ru" else "English")


def _resolve_lang(pp):
    """Язык вокала: явная настройка, иначе по письму брифа (кириллица → ru)."""
    val = str((pp.get("settings") or {}).get("vocal_language") or "auto").lower()
    if val in ("ru", "en"):
        return val
    brief = pp.get("brief") or {}
    song = pp.get("song") or {}
    txt = " ".join(str(brief.get(k) or "") for k in ("raw", "what_song", "how_sounds")) + " " + str(song.get("title") or "")
    cyr = sum(1 for ch in txt if "\u0400" <= ch <= "\u04ff")
    lat = sum(1 for ch in txt if "a" <= ch.lower() <= "z")
    return "ru" if cyr >= 8 and cyr >= lat * 0.6 else "en"


def _slug_part(text):
    s = re.sub(r"[^\w\-]+", "_", str(text or ""), flags=re.UNICODE).strip("_")
    return s[:40].strip("_") or "NeronSong"


# ---------------------------------------------------------------------------
#  LLM: разбор брифа / brief split
# ---------------------------------------------------------------------------

_SPLIT_SYS = (
    "You split a music video brief into three parts for a production pipeline. "
    "Return ONLY one JSON object (no markdown, no comments) with exactly these keys, all strings:\n"
    "  \"what_song\" — what the song is about: theme, story, mood, feelings, message, the singer's persona; "
    "any wishes about the voice or the language of the vocals;\n"
    "  \"how_sounds\" — how the music should sound: genre, tempo, instruments, voice type, production, era, references;\n"
    "  \"what_clip\" — what happens in the music video: the hero and their look, places, actions, time of day, "
    "visual style, mood of the picture, camera or staging wishes.\n"
    "Rules: keep the author's language in each part (usually Russian); do not translate; reuse the author's own words; "
    "move each thought to the part it belongs to; do not invent facts that are not in the brief; if a part is not "
    "mentioned, return an empty string for it. Visual details belong to what_clip even if they are mixed into the text."
)


def _fallback_split(pp):
    raw = str((pp.get("brief") or {}).get("raw") or "").strip()
    return {"what_song": raw[:P.MAX_BRIEF], "how_sounds": "", "what_clip": ""}


def split_brief_sync(slug, force=False):
    """Разобрать brief.raw на what_song / how_sounds / what_clip. Возвращает (project, source, note)."""
    pp = _load(slug)
    brief = pp.get("brief") or {}
    raw = str(brief.get("raw") or "").strip()
    if not raw:
        raise ApiError("song.empty_brief", 400)
    if not force and brief.get("split_raw") == brief.get("raw") and any(
            str(brief.get(k) or "").strip() for k in ("what_song", "how_sounds", "what_clip")):
        return pp, "cached", ""
    source, note = "llm", ""
    parts = None
    llm.ensure_ready()
    if llm.llm_info().get("ready"):
        try:
            obj = llm.chat_json(
                [{"role": "system", "content": _SPLIT_SYS},
                 {"role": "user", "content": "Music video brief (may mix everything):\n" + raw[:6000]}],
                max_tokens=1400, temperature=0.3)
            got = {k: _clean_str(obj.get(k), 6000) for k in ("what_song", "how_sounds", "what_clip")}
            if any(got.values()):
                parts = got
            else:
                raise RuntimeError("LLM returned empty parts")
        except Exception as e:
            source, note = "template", str(e)[:300]
            print("[Neron MV] разбор брифа по шаблону:", note)
    else:
        source, note = "template", "LLM not available"
    if parts is None:
        parts = _fallback_split(pp)
    current = _load(slug)["brief"]
    if current.get("manual_clip") or (current.get("what_clip") and not parts["what_clip"].strip()):
        parts["what_clip"] = current["what_clip"]
    pp = P.update_brief(slug, what_song=parts["what_song"], how_sounds=parts["how_sounds"],
                        what_clip=parts["what_clip"], split_raw=raw)
    return pp, source, note


def _ensure_split(slug):
    """Если бриф менялся после разбора — разобрать заново (LLM или шаблон)."""
    pp = _load(slug)
    brief = pp.get("brief") or {}
    raw = str(brief.get("raw") or "").strip()
    if not raw:
        raise ApiError("song.empty_brief", 400)
    if brief.get("split_raw") != brief.get("raw"):
        pp, _src, _note = split_brief_sync(slug, force=True)
    return pp


# ---------------------------------------------------------------------------
#  LLM: текст песни (поэт) / lyrics writer
# ---------------------------------------------------------------------------

def _target_duration(pp):
    """Generation requires an explicit clip duration. Zero is for imported audio only."""
    st = (pp or {}).get("settings") or {}
    try:
        clip = float(st.get("clip_seconds") or 0)
    except (TypeError, ValueError):
        clip = 0
    if not DUR_MIN <= clip <= DUR_MAX or not clip.is_integer():
        raise ApiError("song.duration_required", 400, text="Укажите длительность песни от 1 до 600 секунд. / Set the song length to 1–600 seconds.")
    return clip


def _lyrics_shape(inst, duration):
    """Подсказка LLM по длительности — НЕ жёсткие рамки, а объяснение, сколько это секунд.
    Модель сама решает, сколько строк/слогов и сколько проигрышей нужно на эту длину."""
    try:
        d = float(duration or 0.0)
    except (TypeError, ValueError):
        d = 0.0
    s = int(round(d))
    if inst:
        return ("Instrumental piece lasting exactly %d seconds: lyrics empty. Let the music develop naturally "
                "through the whole %d seconds — intro, main theme/hook, development and outro." % (s, s))
    if d < 12:
        return ("This is a VERY short clip — exactly %d seconds. You know the exact length: plan the song around it. "
                "A real person can sing only a tiny hook in %d seconds, and the music also needs room for intro/outro "
                "or a short instrumental break. Write one short catchy hook line (or two tiny lines) and let the "
                "instrumental carry the rest; no full verse." % (s, s))
    if d < 45:
        return ("This song lasts exactly %d seconds — a short clip, not a 3-minute song. Think about how a real singer "
                "performs %d seconds: short, catchy lines at a natural human pace, with space left for the instrumental "
                "intro, breaks and outro. Choose the structure and the number of lines yourself based on %d seconds "
                "(for example a 2-4 line chorus repeated once with a break between; no need for a long verse list)." % (s, s, s))
    if d < 75:
        return ("This song lasts exactly %d seconds. Plan the lyrics and structure naturally for one minute: a compact "
                "song with chorus/hook and optional short verse(s), leaving room for instrumental intro/breaks/outro. "
                "Decide the number of lines based on how much a real singer can comfortably sing in %d seconds." % (s, s))
    if d < 150:
        return ("This song lasts exactly %d seconds (%.1f minutes). Plan a complete song naturally for this length: "
                "intro, verses, pre-chorus/chorus, bridge and outro with room for instrumental breaks; pace the words "
                "like a real singer, not a robot." % (s, d / 60.0))
    return ("This song lasts exactly %d seconds (%.1f minutes). Plan a full-length song naturally: intro, verse 1, "
            "pre-chorus, chorus, verse 2, chorus, bridge, final chorus/outro, with instrumental breaks; "
            "human singing pace and space for the music, not a wall of words." % (s, d / 60.0))


def _lyrics_sys(lang, inst, duration):
    lang_name = "Russian" if lang == "ru" else "English"
    if inst:
        voc = ("The song is INSTRUMENTAL (no vocals): \"lyrics\" must be an empty string \"\". "
               "Choose a short title that fits the idea.")
    else:
        voc = (f"Write the title and every sung line exclusively in {lang_name}, regardless of the language "
               "of the brief. Use natural, singable phrasing. No transliteration. " +
               ("Write English in Latin script. Do not copy Cyrillic text from the brief." if lang == "en"
                else "Write Russian in Cyrillic. Keep English only in section tags."))
    return (
        "You are a professional lyricist. You write a song for an AI music generator that turns text into a song.\n"
        "Return ONLY one JSON object. Plan the arrangement first. Keys in order:\n"
        "  \"bpm\": tempo matching the musical style;\n"
        "  \"title\": song title in the vocal language, 2-5 words, no quotes;\n"
        "  \"sections\": ordered array of {\"tag\": English section name, \"seconds\": number, "
        "\"lyrics\": string with sung lines separated by newlines}. Use names like Intro, Verse 1, "
        "Chorus, Instrumental, Bridge, Outro. Empty lyrics for all instrumental time. "
        "The seconds of ALL sections must add up to exactly the target duration. "
        "Include rests, phrasing, sustained vowels and breathing in the timing. Count syllables against beats "
        "before returning the JSON. For extended tracks use instrumental developments and reprise themes. "
        "The ACE input has space for 2800 characters including tags. No stage directions in lyrics.\n"
        "%s\n%s\n"
        "EXACT DURATION: this song will last exactly %d seconds (the music generator receives this exact length). "
        "THINK ABOUT TIME LIKE A HUMAN SONGWRITER: a real singer cannot cram a whole long song's text into a short clip; "
        "plan how many lines, syllables and words a person can naturally sing in %d seconds, and leave room for "
        "instrumental intro, breaks and outro. Do not write a wall of words; the shorter the clip, the shorter "
        "and catchier the lyric. Never mention AI, prompts or JSON inside the lyrics."
    ) % (voc, _lyrics_shape(inst, duration), int(round(duration)), int(round(duration)))


def _check_arrangement(obj, duration, sound):
    """Check the generated plan only. Never cut or rewrite the user's lyrics."""
    sections = obj.get("sections")
    if not isinstance(sections, list) or not sections:
        raise ValueError("Return sections with seconds and lyrics.")
    tempo = re.search(r"\b(\d{2,3})\s*bpm\b", sound, re.I)
    bpm = max(40., min(240., float(tempo[1] if tempo else obj.get("bpm") or 100)))
    rapid = re.search(r"\b(?:rap|hip[ -]?hop|рэп|реп|речитатив)\b", sound, re.I)
    # A sanity check for the draft, not a word quota. Fast delivery allows subdivisions.
    rate = min(9. if rapid else 6., bpm / 60 * (4 if rapid else 2.5))
    total = sum(float(s.get("seconds") or 0) for s in sections if isinstance(s, dict))
    if not duration * .65 <= total <= duration * 1.35:
        raise ValueError(f"Section lengths sum to {total:g}s; need {duration:g}s.")
    # LLM arithmetic is approximate. Scale the arrangement, then check actual singing time.
    elapsed = 0.
    plan = []
    parts = []
    sung = False
    for s in sections:
        if not isinstance(s, dict):
            raise ValueError("Every section needs tag, seconds and lyrics.")
        sec = float(s.get("seconds") or 0) * duration / total
        if not 0 < sec <= duration:
            raise ValueError("Section duration outside song.")
        tag = _one_line(s.get("tag") or "Verse", 40).strip("[]")
        words = _norm_lyrics(s.get("lyrics") or "")
        if re.fullmatch(r"intro|outro|instrumental|break|solo", tag, re.I) and re.fullmatch(r"\([^()]*\)", words):
            words = ""
        if words:
            sung = True
            syllables = len(re.findall(r"[аеёиоуыэюя]|[aeiouy]+", words, re.I))
            if syllables > sec * rate + 1:
                raise ValueError(f"{tag}: {syllables} syllables in {sec:g}s is rushed at {bpm:g} BPM. Rewrite more concisely.")
        parts.append(f"[{tag}]" + ("\n" + words if words else ""))
        elapsed += sec
        plan.append({"tag": tag, "end": round(elapsed, 3), "vocal": bool(words)})
    text = "\n\n".join(parts)
    if not sung or len(text) > LYRICS_MAX:
        raise ValueError("Include sung lines and keep complete lyrics within ACE character capacity.")
    return text, {"duration": duration, "bpm": round(bpm), "sections": plan, "lyrics": text}


def _fallback_lyrics(lang, hook, duration=None):
    h = hook or ("эта мелодия в сердце" if lang == "ru" else "this melody in my heart")
    try:
        d = float(duration) if duration is not None else 180.0
    except (TypeError, ValueError):
        d = 180.0
    if d < 5:
        return "[Chorus]\n" + ("Сияй!" if lang == "ru" else "Shine!")
    if d < 15:
        return "[Chorus]\n" + h
    if d < 28:
        if lang == "ru":
            return "[Chorus]\n" + h + "\nМы поём с тобой вдвоём\n" + h + "\nСердце бьётся в унисон\n"
        return "[Chorus]\n" + h + "\nWe are singing side by side\n" + h + "\nEvery heartbeat, every night\n"
    _short = d < 75
    if _short:
        if lang == "ru":
            return (
                "[Chorus]\n" + h + "\nМы поём с тобой вдвоём\n" + h + "\nСердце бьётся в унисон\n\n"
                "[Final Chorus]\n" + h + "\nМы поём с тобой вдвоём\n" + h + "\nСердце бьётся в унисон\n"
            )
        return (
            "[Chorus]\n" + h + "\nWe are singing side by side\n" + h + "\nEvery heartbeat, every night\n\n"
            "[Final Chorus]\n" + h + "\nWe are singing side by side\n" + h + "\nEvery heartbeat, every night\n"
        )
    if lang == "ru":
        return (
            "[Intro]\n(лёгкие аккорды, бит набирает ход)\n\n"
            "[Verse 1]\nУтро красит город в золотой\nЯ иду по улице с мечтой\nКаждый шаг — как новая строка\nПесня начинается слегка\n\n"
            "[Pre-Chorus]\nИ пусть весь мир замрёт на миг\nЯ слышу главный свой мотив\n\n"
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


def _fallback_title(idea, lang, inst):
    words = re.sub(r"\s+", " ", re.sub(r"[\r\n\[\]{}]+", " ", str(idea or ""))).strip(" .,!?-—").split()
    hook = " ".join(words[:4])[:48].strip(" .,!?-—")
    if hook and not re.search(r"[а-яё]" if lang == "en" else r"[a-z]", hook, re.I):
        return hook
    if inst:
        return "Инструментальная тема" if lang == "ru" else "Instrumental Theme"
    return "Новая песня" if lang == "ru" else "New Song"


def write_lyrics_sync(slug, vocal_language=None, instrumental=None):
    """«Придумать текст»: музыкальная форма и проверка исполнимости внутри ноды."""
    pp = _load(slug)
    _target_duration(pp)
    if vocal_language is not None:
        pp = P.update_settings(slug, vocal_language=vocal_language)
    if instrumental is not None:
        pp = P.update_song_draft(slug, instrumental=bool(instrumental))
    pp = _ensure_split(slug)
    brief = pp["brief"]
    song = pp["song"]
    idea = (brief.get("what_song") or brief.get("raw") or "").strip()
    if not idea:
        raise ApiError("song.empty_brief", 400)
    inst = bool(song.get("instrumental"))
    lang = _resolve_lang(pp)
    dur = _target_duration(pp)
    source, note = "llm", ""
    title, lyrics = "", ""
    plan = {}
    llm.ensure_ready()
    if llm.llm_info().get("ready"):
        voc_line = _vocal_request(pp, lang, inst)
        user = ("Idea of the song (may be in Russian or English):\n%s\n\nVocals: %s\n"
                "Target length: EXACTLY %d seconds (%.1f seconds). The generated song will last exactly this long.\n"
                "Plan the lyric, line count, word density and instrumental breaks for this exact length: "
                "a real person must be able to sing it naturally in %d seconds, with time left for the music.\n"
                "Write the JSON now.") % (idea[:5000], voc_line, int(round(dur)), dur, int(round(dur)))
        sound = str(brief.get("how_sounds") or song.get("caption") or idea)[:1200]
        user += "\nMusical style and tempo: %s\nTime on the clock: %d:%02d." % (sound, dur // 60, dur % 60)
        try:
            feedback = ""
            for attempt in range(2):
                obj = llm.chat_json(
                    [{"role": "system", "content": _lyrics_sys(lang, inst, dur)},
                     {"role": "user", "content": user + feedback}],
                    max_tokens=min(3600, 600 + int(dur * 14)), temperature=.75 if not attempt else .45)
                title = _one_line(obj.get("title"), 60)
                try:
                    if not inst:
                        lyrics, plan = _check_arrangement(obj, dur, sound)
                        if lang == "en" and re.search(r"[а-яё]", title + lyrics, re.I):
                            raise ValueError("Use English only for the title and lyrics. No Cyrillic.")
                    break
                except (ValueError, TypeError) as err:
                    if attempt:
                        raise
                    feedback = "\nRevise the plan: " + str(err) + " Return the complete corrected JSON."
        except Exception as e:
            source, note = "template", str(e)[:300]
            print("[Neron MV] стихи по шаблону:", note)
    else:
        source, note = "template", "LLM not available"
    if source == "template":
        plan = {}
        title = _fallback_title(idea, lang, inst)
        lyrics = "" if inst else _fallback_lyrics(lang, title, dur)
    if not title:
        title = _fallback_title(idea, lang, inst)
    pp = P.update_song_draft(slug, title=title, lyrics=lyrics, language=lang, instrumental=inst,
                             arrangement=plan)
    pack = state_pack(slug, pp)
    pack.update({"source": source, "note": note, "language": lang})
    return pack


# ---------------------------------------------------------------------------
#  LLM: звук песни (продюсер) / sound writer
# ---------------------------------------------------------------------------

def _sound_sys(lang, inst):
    if inst:
        voc = ("The song is INSTRUMENTAL: no vocals; describe only instruments and the arrangement; "
               "do not mention voices or singing.")
    else:
        lang_name = "Russian" if lang == "ru" else "English"
        voc = ("The song has VOCALS in %s. The caption stays in English and must mention that the vocals are in %s "
               "(for example \"%s-language vocals\")." % (lang_name, lang_name, lang_name))
    return (
        "You are a professional music producer. You write a brief for an AI music generator that turns text into a song.\n"
        "Return ONLY one JSON object (no markdown, no comments) with exactly this key:\n"
        "  \"caption\": ENGLISH description of the MUSICAL SOUND only: genre, mood, tempo (BPM), key, time signature, "
        "instrumentation, drum style, bass groove, production, type of voice. 2-4 sentences, 350-700 characters. "
        "Never quote or retell the lyrics. Pick a specific groove and describe what the bass plays against it. "
        "Give the lead a distinctive melodic contour, rhythm and timbre. Describe a sparse opening, a contrasting hook "
        "and a clean ending that fit the requested length. Respect the user's instrumentation, tempo and genre, "
        "and translate the user's wishes into English musical terms. Avoid generic quality adjectives. "
        "Never mention AI, prompts or JSON.\n"
        "%s"
    ) % voc


def _strip_sound(raw):
    return re.sub(r"[\r\n]+", " ", str(raw or "")).strip()


def _fallback_caption(lang, inst, idea="", how=""):
    lang_name = "Russian" if lang == "ru" else "English"
    core = _strip_sound(how)
    if core and all(ord(ch) < 128 for ch in core):
        style = core[:240].rstrip(" .,;")
    else:
        style = "Modern pop"
    if inst:
        return (("%s instrumental track, %s, about 104 BPM, 4/4, memorable lead melody with a distinctive motif, "
                 "rich arrangement that builds from a sparse opening to a full bright finish, tight bass and drums, "
                 "clean radio-ready production. Instrumental, no vocals.")
                % (style[:1].upper() + style[1:], "uplifting and catchy"))
    return (("%s song with %s-language vocals, uplifting and catchy mood, about 104 BPM, 4/4, expressive clear lead "
             "voice, memorable sing-along chorus, warm guitars and synths, tight bass and drums locked together, "
             "clean modern radio-ready mix. Lead vocals in %s.")
            % (style[:1].upper() + style[1:], lang_name, lang_name))


def write_sound_sync(slug):
    """«Придумать звук»: продюсер видит what_song + how_sounds, пишет английский caption."""
    pp = _load(slug)
    _target_duration(pp)
    pp = _ensure_split(slug)
    brief = pp["brief"]
    song = pp["song"]
    idea = (brief.get("what_song") or brief.get("raw") or "").strip()
    if not idea:
        raise ApiError("song.empty_brief", 400)
    how = (brief.get("how_sounds") or "").strip()
    inst = bool(song.get("instrumental"))
    lang = _resolve_lang(pp)
    dur = _target_duration(pp)
    source, note = "llm", ""
    caption = ""
    llm.ensure_ready()
    if llm.llm_info().get("ready"):
        voc_line = _vocal_request(pp, lang, inst)
        user = ("Song idea (any language):\n%s\n\nWishes about the sound (any language):\n%s\n\nWorking title: %s\n"
                "Vocals: %s\nExact duration: %d seconds including instrumental parts.\nWrite the JSON now.") % (
            idea[:4000], (how or "(none)")[:2000], song.get("title") or "(none)", voc_line, int(dur))
        user += "\nFollow this arrangement: " + ", ".join(re.findall(r"\[([^\]\n]+)\]", song.get("lyrics") or ""))
        plan = song.get("arrangement") or {}
        if plan.get("duration") == dur and plan.get("lyrics") == song.get("lyrics") and not inst:
            user += "\nTempo: %s BPM. Section ending times in seconds: %s" % (plan["bpm"], plan["sections"])
        try:
            obj = llm.chat_json(
                [{"role": "system", "content": _sound_sys(lang, inst)}, {"role": "user", "content": user}],
                max_tokens=700, temperature=0.8)
            caption = _strip_sound(obj.get("caption"))
            if len(caption) < 30:
                raise RuntimeError("LLM returned an empty caption")
        except Exception as e:
            source, note = "template", str(e)[:300]
            print("[Neron MV] звук по шаблону:", note)
    else:
        source, note = "template", "LLM not available"
    if source == "template":
        caption = _fallback_caption(lang, inst, idea, how)
    caption = _voice_caption(_ensure_vocal_note(caption, lang, inst), pp, inst)[:CAPTION_MAX]
    pp = P.update_song_draft(slug, caption=caption)
    pack = state_pack(slug, pp)
    pack.update({"source": source, "note": note})
    return pack


# ---------------------------------------------------------------------------
#  Графы ACE / ACE API graphs
# ---------------------------------------------------------------------------

def build_flash_graph(caption, lyrics, duration, seed, model_name, prefix):
    """ACE Music v1 Flash: Checkpoint → GenerateABC → TextEncode → Latent → KSampler → VAE → SaveAudio."""
    seed = int(seed) & 0xFFFFFFFF
    dur = round(max(DUR_MIN, min(DUR_MAX, float(duration))) * 25) / 25.0      # шаг duration у ACE — 0.04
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


def build_xl_graph(found, caption, lyrics, duration, seed, language, prefix):
    """ACE-Step 1.5 XL SFT: UNET + DualCLIP + VAE → TextEncode → Latent → KSampler → VAE → Volume → SaveAudio."""
    seed = int(seed) & 0xFFFFFFFF
    dur = round(max(DUR_MIN, min(DUR_MAX, float(duration))) * 25) / 25.0
    bpm = re.search(r"\b(\d{2,3})\s*bpm\b", caption, re.I)
    meter = re.search(r"\b([2346])/[48]\b", caption)
    key = re.search(r"\b([A-G][#b]?)\s+(minor|major)\b", caption, re.I)
    keyscale = key[1].capitalize() + " " + key[2].lower() if key else "C major"
    if keyscale.split()[0] in ("Cb", "B#", "E#", "Fb"):
        keyscale = "C major"
    return {
        "11": {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["1", 0], "shift": 3.0}},
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": found["dit"], "weight_dtype": "default"}},
        "2": {"class_type": "DualCLIPLoader", "inputs": {
            "clip_name1": found["text"], "clip_name2": found["lm"], "type": "ace", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": found["vae"]}},
        "4": {"class_type": "TextEncodeAceStepAudio1.5", "inputs": {
            "clip": ["2", 0], "tags": caption, "lyrics": lyrics or "[Instrumental]", "seed": seed,
            "bpm": min(300, max(10, int(bpm[1]))) if bpm else 100, "duration": dur,
            "timesignature": meter[1] if meter else "4", "language": language if lyrics else "unknown",
            "keyscale": keyscale, "generate_audio_codes": True, "cfg_scale": 2.0,
            "temperature": 0.85, "top_p": 0.9, "top_k": 0, "min_p": 0.0}},
        "5": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": dur, "batch_size": 1}},
        "6": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["4", 0]}},
        "7": {"class_type": "KSampler", "inputs": {
            "model": ["11", 0], "seed": seed, "steps": 50, "cfg": 3.0, "sampler_name": "euler",
            "scheduler": "simple", "positive": ["4", 0], "negative": ["6", 0],
            "latent_image": ["5", 0], "denoise": 1.0}},
        "9": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}},
        "10": {"class_type": "AudioAdjustVolume", "inputs": {"audio": ["9", 0], "volume": -6}},
        "8": {"class_type": "SaveAudioAdvanced", "inputs": {
            "audio": ["10", 0], "filename_prefix": prefix, "format": "flac"}},
    }


def make_graph(pp, engine, seed, prefix):
    """Собрать граф для паспорта проекта; понятные ошибки — ApiError."""
    song = pp.get("song") or {}
    caption = str(song.get("caption") or "").strip()
    if caption:
        caption = _voice_caption(caption, pp, song.get("instrumental"))
    caption, lyrics = _fit_text(caption, "" if song.get("instrumental") else song.get("lyrics"))
    if not caption:
        raise ApiError("song.no_caption", 400)
    if not song.get("instrumental") and not lyrics:
        raise ApiError("song.no_lyrics", 400)
    dur = _target_duration(pp)
    explicit = (pp.get("settings") or {}).get("vocal_language")
    lang = explicit if explicit in ("ru","en") else str(song.get("language") or _resolve_lang(pp))
    if lyrics and explicit in ("ru","en"):
        body = re.sub(r"\[[^\]]*\]", "", lyrics)
        if (re.search(r"[а-яё]" if lang == "en" else r"[a-z]", body, re.I)
                and not re.search(r"[a-z]" if lang == "en" else r"[а-яё]", body, re.I)):
            raise ApiError("song.language_mismatch", 400, text=(
                "Текст на другом языке. Нажмите «Придумать текст» или впишите слова на выбранном языке. "
                "Для сохранения исходного языка выберите «Авто». / Lyrics language differs from the selected language."))
        caption = _ensure_vocal_note(caption, lang, False)
        if len(caption) + len(lyrics) + 2 > TEXT_MAX:
            cue = "Lead vocals in " + ("English" if lang == "en" else "Russian") + "."
            if len(cue) + len(lyrics) + 2 > TEXT_MAX:
                raise ApiError("bad_request", 400, text="Для указания языка вокала не хватает места во входе ACE.")
            caption, lyrics = _fit_text(cue + " " + caption, lyrics)
    from . import setup
    if engine == "ace_xl":
        setup.ensure("ace_xl", skip={Path(v).name for v in xl_models().values()})
        found = xl_models()
        if len(found) < len(XL_WEIGHTS):
            raise ApiError("song.no_xl", 400)
        miss = _missing_nodes(XL_NODES)
        if miss:
            raise ApiError("song.no_nodes", 400, text=bi("song.no_nodes") + " (" + ", ".join(miss) + ")")
        graph = build_xl_graph(found, caption, lyrics, dur, seed, "ru" if lang == "ru" else "en", prefix)
        model = "ACE-Step 1.5 XL SFT"
    else:
        if not flash_models():
            setup.ensure("ace_flash")
        models = flash_models()
        miss = _missing_nodes(ACE_FLASH_NODES)
        if miss:
            raise ApiError("song.no_nodes", 400, text=bi("song.no_nodes") + " (" + ", ".join(miss) + ")")
        if not models:
            raise ApiError("song.no_model", 400)
        model = models[0]
        graph = build_flash_graph(caption, lyrics, dur, seed, model, prefix)
    return graph, model, caption, lyrics, dur, lang


# ---------------------------------------------------------------------------
#  Локальные HTTP-вызовы к ComfyUI / local calls to ComfyUI
# ---------------------------------------------------------------------------


def _port():
    try:
        from server import PromptServer
        return int(getattr(PromptServer.instance, "port", None) or 8188)
    except Exception:
        return 8188


def _local(method, path, payload=None, timeout=30):
    url = "http://127.0.0.1:%d%s" % (_port(), path)
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            obj = json.loads(raw.decode("utf-8"))
            if not isinstance(obj, dict):
                obj = {}
        except Exception:
            obj = {}
        obj["_status"] = e.code
        return obj
    try:
        obj = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception:
        obj = {}
    return obj if isinstance(obj, dict) else {}


def _describe_prompt_reject(resp):
    if not isinstance(resp, dict):
        return ""
    parts = []
    err = resp.get("error")
    if isinstance(err, dict):
        msg = str(err.get("message") or err.get("type") or "").strip()
        det = str(err.get("details") or "").strip()
        if msg:
            parts.append(msg + ((" — " + det) if det else ""))
    elif err:
        parts.append(str(err))
    ne = resp.get("node_errors")
    if isinstance(ne, dict):
        for ctype, inf in list(ne.items())[:2]:
            if not isinstance(inf, dict):
                continue
            errs = inf.get("errors") or []
            if errs and isinstance(errs[0], dict):
                e0 = errs[0]
                parts.append("%s: %s%s" % (
                    inf.get("class_type") or ctype, e0.get("message") or "",
                    (" — " + str(e0.get("details"))) if e0.get("details") else ""))
    return "; ".join(p for p in parts if p)[:600]


def _describe_history_error(entry):
    status = (entry or {}).get("status") or {}
    for m in status.get("messages") or []:
        if isinstance(m, (list, tuple)) and len(m) >= 2 and m[0] == "execution_error":
            d = m[1] or {}
            nt = str(d.get("node_type") or "").strip()
            em = str(d.get("exception_message") or "").strip().splitlines()
            em = em[-1] if em else str(d.get("exception_type") or "")
            return (nt + ": " if nt else "") + em[:400]
        if isinstance(m, (list, tuple)) and len(m) >= 2 and m[0] == "execution_interrupted":
            return "interrupted"
    return str(status.get("status_str") or "")[:200]


def _audio_from_outputs(entry):
    outs = (entry or {}).get("outputs") or {}
    for key in ["8"] + [k for k in outs.keys() if k != "8"]:
        v = outs.get(key)
        if isinstance(v, dict) and isinstance(v.get("audio"), list) and v["audio"]:
            a = v["audio"][0]
            if isinstance(a, dict) and a.get("filename"):
                return a
    return None


# ---------------------------------------------------------------------------
#  Задачи генерации / generation jobs
# ---------------------------------------------------------------------------


def _snapshot_job(job):
    keys = ("id", "state", "kind", "number", "seed", "engine", "model", "title", "started", "finished",
            "error_key", "error", "prompt_id", "requested_duration")
    return {k: job.get(k) for k in keys}


def _persist_job(slug, job):
    try:
        with P._LOCK:
            sf = P.load_song_file(slug)
            sf["job"] = _snapshot_job(job) if job else None
            P.save_song_file(slug, sf)
    except Exception as e:      # pragma: no cover
        print("[Neron MV] job persist:", e)


def _cleanup_raw(raw_dir, number, keep_name=None):
    prefix = "take_%02d_" % int(number)
    try:
        for name in os.listdir(raw_dir):
            if name.startswith(prefix) and name != keep_name:
                try:
                    os.remove(os.path.join(raw_dir, name))
                except OSError:
                    pass
    except OSError:
        pass


def _verify_take(path, seconds):
    """ACE may emit EOS early. Correct codec grid rounding only, never fake a long outro."""
    import soundfile as sf
    import numpy as np
    info = sf.info(path)
    target = round(float(seconds) * info.samplerate)
    delta = target - info.frames
    if abs(delta) > round(.12 * info.samplerate):
        raise _JobError("song.gen_failed", "ACE: %.3f с вместо %.3f с. Повтори с другим seed." %
                        (info.frames / info.samplerate, seconds))
    if delta:
        tmp = str(path) + ".aligned.flac"
        try:
            with sf.SoundFile(path) as src, sf.SoundFile(tmp, "w", info.samplerate, info.channels,
                                                        subtype=info.subtype) as dst:
                for block in src.blocks(blocksize=65536, frames=min(target, info.frames), dtype="float32"):
                    dst.write(block)
                if delta > 0:
                    dst.write(np.zeros((delta, info.channels), np.float32))
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
    return target / info.samplerate


def _run_job(slug, job, graph):
    """Фоновая нить: /prompt → следить за /history → файл в проект → дубль в song.json."""
    pid = ""
    raw_dir = os.path.join(P.project_dir(slug), "song", "raw")
    moved = False
    error_key, error_text = "", ""
    try:
        resp = _local("POST", "/prompt", {"prompt": graph, "client_id": "neron_mv_song_" + str(job["id"])}, timeout=60)
        pid = str((resp or {}).get("prompt_id") or "")
        job["prompt_id"] = pid
        if not pid:
            raise _JobError("song.gen_failed", _describe_prompt_reject(resp) or ("HTTP %s" % resp.get("_status", "?")))
        t0 = time.time()
        limit = max(900.0, float(job.get("requested_duration") or 180.0) * 15.0)
        entry, missing = None, 0
        while True:
            if job.get("cancel"):
                raise _JobError("song.cancelled", "")
            if time.time() - t0 > limit:
                raise _JobError("song.gen_failed", "timeout after %d s" % int(limit))
            h = _local("GET", "/history/" + urllib.parse.quote(pid), timeout=20)
            cand = h.get(pid) if isinstance(h, dict) else None
            if isinstance(cand, dict):
                st = cand.get("status") or {}
                sstr = str(st.get("status_str") or "")
                if sstr == "error":
                    if job.get("cancel"):
                        raise _JobError("song.cancelled", "")
                    raise _JobError("song.gen_failed", _describe_history_error(cand))
                if sstr == "success" or (st.get("completed") is True and cand.get("outputs")):
                    entry = cand
                    break
                if cand.get("outputs") and not sstr:
                    entry = cand            # старые сборки ComfyUI: история без status
                    break
            elif time.time() - t0 > 2.0:
                q = _local("GET", "/queue", timeout=20)
                ids = []
                for key in ("queue_running", "queue_pending"):
                    for it in (q.get(key) or []):
                        try:
                            ids.append(str(it[1]))
                        except Exception:
                            pass
                if pid not in ids:
                    # история могла появиться с задержкой; иначе задача пропала (стоп/перезапуск)
                    h2 = _local("GET", "/history/" + urllib.parse.quote(pid), timeout=20)
                    if isinstance(h2, dict) and isinstance(h2.get(pid), dict):
                        continue
                    missing += 1
                    if missing >= 3:
                        raise _JobError("song.cancelled" if job.get("cancel") else "song.interrupted", "")
                else:
                    missing = 0
            time.sleep(POLL_SECONDS)

        out = _audio_from_outputs(entry)
        if not out:
            raise _JobError("song.gen_failed", "no audio in outputs")
        src = os.path.join(folder_paths.get_output_directory(), out.get("subfolder") or "", out["filename"])
        if not os.path.isfile(src):
            raise _JobError("song.gen_failed", "saved audio file not found: " + str(out.get("filename")))
        dur = _verify_take(src, job["requested_duration"])
        number = int(job["number"])
        rel = "song/takes/take_%02d.flac" % number
        dest = os.path.join(P.project_dir(slug), *rel.split("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        try:
            os.replace(src, dest)
        except OSError:
            shutil.move(src, dest)
        moved = True
        _cleanup_raw(raw_dir, number)
        take = {
            "id": "t%02d" % number, "number": number, "own": False,
            "engine": job.get("engine") or "ace_flash", "model": job.get("model") or "",
            "seed": job.get("seed"), "duration": round(float(dur), 2),
            "title": job.get("title") or "", "caption": job.get("caption") or "",
            "lyrics": job.get("lyrics") or "", "language": job.get("language") or "",
            "arrangement": job.get("arrangement") or {},
            "instrumental": bool(job.get("instrumental")), "file": rel, "created": time.time(),
            "prompt_id": pid,
        }
        P.register_take(slug, take)
        job["state"] = "done"
        job["finished"] = time.time()
    except _JobError as e:
        error_key, error_text = e.key, e.text
        if job.get("cancel"):
            error_key = "song.cancelled"
    except Exception as e:
        error_key, error_text = "song.gen_failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print("[Neron MV] song job failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            try:
                _cleanup_raw(raw_dir, int(job.get("number") or 0))
            except Exception:
                pass
            if error_key not in ("song.cancelled", "song.interrupted"):
                print("[Neron MV] генерация песни: %s %s" % (error_key, error_text))
        _persist_job(slug, job)
        with _JOB_LOCK:
            if _JOBS.get(slug) is job:
                del _JOBS[slug]


def silent_take(slug, seconds):
    """A local time base for the existing BUS; the MP4 has no audio stream."""
    import numpy as np
    import soundfile as sf
    from . import monitor
    with _JOB_LOCK:
        pp = _load(slug)
        if slug in monitor._live_info():
            raise ApiError("song.busy", 409)
        if type(seconds) is not int or seconds != _target_duration(pp) or not 1 <= seconds <= 600:
            raise ApiError("song.duration_changed", 409)
        song = pp["song"]
        if (song.get("engine") == "silent" and song.get("duration") == seconds
                and P.song_approved(pp) and P.existing_in_project(slug, song["audio_file"])):
            return state_pack(slug, pp)
        number = P.next_take_number(slug)
        rel = f"song/takes/silent_{number:02d}_{uuid.uuid4().hex[:8]}.flac"
        dest = Path(P.project_dir(slug))/rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        with sf.SoundFile(str(dest), "w", samplerate=44100, channels=1, format="FLAC") as out:
            blank = np.zeros(44100, dtype="float32")
            for _ in range(seconds):
                out.write(blank)
        take = {key:song.get(key) for key in ("title","lyrics","caption","arrangement","language")}
        take.update(number=number, file=rel, engine="silent", duration=seconds,
                    instrumental=True, created=time.time(), own=False)
        P.register_take(slug, take)
        pp = P.approve_song(slug)
        pp["analysis"] = P.default_analysis_state()
        pp["analysis"].update(status="done", duration=seconds, fingerprint=P.song_fingerprint(pp))
        return state_pack(slug, P.save_project(pp))


def start_generate(slug, seed=None, engine=None, clip_seconds=None):
    """Запустить генерацию дубля. Возвращает упаковку состояния с job."""
    with _JOB_LOCK:
        pp = _load(slug)
        duration = _target_duration(pp)
        if clip_seconds is not None and (type(clip_seconds) is not int or clip_seconds != duration):
            raise ApiError("song.duration_changed", 409, text="Длительность изменилась. Проверьте её перед запуском. / Duration changed. Check it before starting.")
        if _JOBS:
            raise ApiError("song.busy", 409)
        if llm.is_busy():
            raise ApiError("song.busy", 409)
        # движок и длина: параметр важнее настроек
        eng = str(engine or (pp.get("settings") or {}).get("song_engine") or "ace_flash").lower()
        if eng not in P.ENGINES:
            raise ApiError("bad_request", 400)
        if eng != (pp.get("settings") or {}).get("song_engine"):
            pp = P.update_settings(slug, song_engine=eng)
        try:
            seed_val = int(seed) if seed not in (None, "") else int.from_bytes(os.urandom(4), "big")
        except (TypeError, ValueError):
            seed_val = int.from_bytes(os.urandom(4), "big")
        seed_val = max(0, min(P.MAX_SEED, seed_val))
        number = P.next_take_number(slug)
        prefix = "Neron_Music_Video/%s/song/raw/take_%02d" % (slug, number)
        graph, model, caption, lyrics, dur, lang = make_graph(pp, eng, seed_val, prefix)
        if dur != duration:
            raise ApiError("song.duration_changed", 409, text="Длительность изменилась. / Duration changed.")
        pp = P.update_song_draft(slug, seed=seed_val)
        song = pp["song"]
        job = {
            "id": uuid.uuid4().hex[:12], "state": "running", "kind": "generate", "slug": slug,
            "number": number, "seed": seed_val, "engine": eng, "model": model,
            "title": song.get("title") or "", "caption": caption, "lyrics": lyrics,
            "arrangement": song.get("arrangement") or {},
            "language": lang, "instrumental": bool(song.get("instrumental")),
            "started": time.time(), "finished": None, "error_key": "", "error": "",
            "prompt_id": "", "requested_duration": dur, "cancel": False,
        }
        _JOBS[slug] = job
        _persist_job(slug, job)
    th = threading.Thread(target=_run_job, args=(slug, job, graph), daemon=True, name="neron-mv-song")
    th.start()
    pack = state_pack(slug)
    pack.update({"job": _snapshot_job(job)})
    return pack


def job_status(slug):
    """Состояние текущего/последнего дубля: живая задача или сохранённый снимок."""
    pp = _load(slug)
    with _JOB_LOCK:
        live = _JOBS.get(slug)
        job = _snapshot_job(live) if live is not None else None
    sf = P.load_song_file(slug)
    if job is None:
        saved = sf.get("job")
        if isinstance(saved, dict):
            job = dict(saved)
            if job.get("state") in ("running", "queued"):
                # живой нити нет — сервер перезапускался
                job["state"] = "error"
                job["error_key"] = "song.interrupted"
                job["error"] = ""
                job["finished"] = job.get("finished") or time.time()
                sf["job"] = job
                try:
                    P.save_song_file(slug, sf)
                except Exception:
                    pass
    pack = {
        "slug": slug,
        "project": pp,
        "takes": sf.get("takes") or [],
        "current": sf.get("current") or "",
        "job": job,
    }
    return pack


def cancel_generate(slug):
    """Остановить идущую генерацию дубля (удалить из очереди и прервать выполнение)."""
    _load(slug)
    with _JOB_LOCK:
        live = _JOBS.get(slug)
        if live is None:
            return job_status(slug)
        live["cancel"] = True
        pid = str(live.get("prompt_id") or "")
    if pid:
        try:
            _local("POST", "/queue", {"delete": [pid]}, timeout=15)
        except Exception as e:
            print("[Neron MV] cancel /queue:", e)
        try:
            _local("POST", "/interrupt", {"prompt_id": pid}, timeout=15)
        except Exception as e:
            print("[Neron MV] cancel /interrupt:", e)
    pack = state_pack(slug)
    pack["job"] = _snapshot_job(live)
    return pack


# ---------------------------------------------------------------------------
#  Дубли и «Своя песня» / takes and own recordings
# ---------------------------------------------------------------------------


def select_take_pack(slug, take_id):
    pp, _sf = P.select_take(slug, take_id)
    return state_pack(slug, pp)


def delete_take_pack(slug, take_id):
    take_id = str(take_id or "").strip()
    if not take_id:
        raise ApiError("bad_request", 400)
    pp, _sf = P.delete_take(slug, take_id)
    pack = state_pack(slug, pp)
    pack["deleted"] = take_id
    return pack


def approve_pack(slug, take_id=None):
    pp = P.approve_song(slug, take_id=take_id)
    return state_pack(slug, pp)


def output_audio_files(limit=200):
    """Аудиофайлы в output (вне проектов Neron_Music_Video) — для «Своя песня»."""
    root = folder_paths.get_output_directory()
    files = M.iter_audio_files(root, exclude_dirs=[P.output_root()], max_depth=4, limit=limit)
    for f in files:
        f["size_mb"] = round(f["size"] / 1048576.0, 1)
        f["size"] = int(f["size"])
    return {"files": files, "root": root}


def _adopt_path(slug, src_path, display_name):
    """Скопировать звуковой файл в проект как дубль «своя запись»."""
    pp = _load(slug)
    if not os.path.isfile(src_path):
        raise ApiError("song.bad_file", 400)
    ext = os.path.splitext(str(display_name or src_path))[1].lower()
    if ext not in M.AUDIO_EXTS:
        raise ApiError("bad_audio", 400)
    if ext == ".oga":
        ext = ".ogg"
    number = P.next_take_number(slug)
    rel = "song/takes/take_%02d_own%s" % (number, ext)
    dest = os.path.join(P.project_dir(slug), *rel.split("/"))
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    tmp = dest + ".part"
    try:
        shutil.copyfile(src_path, tmp)
        dur = M.audio_duration(tmp)
        if dur <= 0.05:
            raise ApiError("song.bad_file", 400)
        os.replace(tmp, dest)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass
    song = pp["song"]
    take = {
        "id": "t%02d" % number, "number": number, "own": True, "engine": "own", "model": "",
        "seed": None, "duration": round(float(dur), 2), "title": "",
        "caption": song.get("caption") or "", "lyrics": song.get("lyrics") or "",
        "language": song.get("language") or _resolve_lang(pp),
        "instrumental": bool(song.get("instrumental")),
        "file": rel, "created": time.time(),
        "source_name": os.path.basename(str(display_name or src_path))[:160],
    }
    pp, _sf = P.register_take(slug, take)
    pack = state_pack(slug, pp)
    pack["take_id"] = take["id"]
    return pack


def adopt_output_file(slug, rel):
    """Взять готовый звук из output (путь относительно output-папки)."""
    _load(slug)
    root = folder_paths.get_output_directory()
    try:
        src = P.safe_under(root, rel, must_exist=True)
    except FileNotFoundError:
        raise ApiError("song.bad_file", 404)
    except ValueError:
        raise ApiError("bad_path", 400)
    return _adopt_path(slug, src, os.path.basename(src))


def adopt_uploaded(slug, tmp_path, filename):
    """Принять загруженный файл (уже лежит во временном месте) как дубль."""
    return _adopt_path(slug, tmp_path, filename)


def upload_dest(slug, filename):
    """Куда временно сохранять загрузку: song/upload/<uuid>.<ext>."""
    _load(slug)
    ext = os.path.splitext(str(filename or ""))[1].lower()
    if ext not in M.AUDIO_EXTS:
        raise ApiError("bad_audio", 400)
    d = os.path.join(P.project_dir(slug), "song", "upload")
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, uuid.uuid4().hex + ext)
