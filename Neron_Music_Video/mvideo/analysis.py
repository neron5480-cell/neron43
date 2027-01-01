# -*- coding: utf-8 -*-
"""Разбор песни Neron Music Video (веха M2) / song analysis (milestone M2).

RU: Логика этапа «🔎 Разбор песни», без привязки к HTTP (роуты — в routes.py):
      1) prepare  — звук песни → 44.1 кГц стерео;
      2) demucs   — htdemucs_ft: вокал (analysis/vocals.flac) и инструментал
                    (analysis/instrumental.flac);
      3) words    — слова с таймингами: MMS_FA forced alignment по тексту песни
                    (вокал → 16 кГц моно, кириллица романизируется; модель
                    обрабатывается окнами по 30 с), а для «своей песни» без
                    текста (или если MMS_FA не смог) — faster-whisper large-v3
                    по вокалу; инструментал — слов нет;
      4) beats    — beat_this (final0): биты, сильные доли, BPM, размер;
      5) envelope — librosa: огибающие громкости микса/вокала/инструментала,
                    onset-функция (50 кадров/с → analysis/envelope.npz), темп
                    и тональность по хроме.

    Файлы этапа: analysis/analysis.json (сводка), analysis/words.json,
    analysis/beats.json, analysis/envelope.npz, analysis/vocals.flac,
    analysis/instrumental.flac, analysis/job.json (снимок задачи).
    Паспорт: analysis{status, stale, source, ...}. Разбор запускается из панели
    (фоновая задача, POST /neron_mv/analyze/run + опрос /neron_mv/analyze/status)
    или синхронно нодой «Разбор песни» (run_sync).
    Если песня изменилась после разбора — analysis.stale = True, нужен новый
    разбор. Тяжёлые задачи (разбор и генерация песни) идут по одной за раз.

EN: Song-analysis stage logic, HTTP-agnostic. Demucs stems, MMS_FA / faster-whisper
    word timings, beat_this beats, librosa envelopes + key. One heavy task at a
    time; results in analysis/ subfolder and the passport; stale flag when the
    song changes.
"""

import gc
import hashlib
import importlib.util
import os
import re
import threading
import time
import traceback
import unicodedata
import uuid

import numpy as np

from . import APP
from . import media as M
from . import setup
from . import passport as P
from .i18n import MESSAGES, ApiError, bi

GateError = P.GateError

ANALYSIS_VERSION = 1
DEMUCS_MODEL = "htdemucs_ft"
WHISPER_MODEL = "large-v3"
BEAT_CKPT = "final0"

MIX_SR = 44100
FA_SR = 16000
ENV_SR = 22050
ENV_FPS = 50
ENV_HOP = ENV_SR // ENV_FPS            # 441 = 20 мс
MMS_FRAME_SEC = 0.02                   # wav2vec2 MMS_FA: 50 кадров/с

FA_WINDOW_SEC = 30.0                   # окно прямого прохода MMS_FA
FA_STEP_SEC = 22.0                     # ядро окна (без перекрытия)
FA_PAD_SEC = 4.0                       # контекст по краям окна

DEMUCS_REPO = "models--adefossez--HTDemucs-ft"
WHISPER_REPO = "models--Systran--faster-whisper-large-v3"

STAGES = ("prepare", "demucs", "words", "beats", "envelope")
STAGE_COUNT = len(STAGES)
_ALL_STEPS = ("demucs", "words", "beats", "envelope")
ENGINES_WORDS = ("auto", "mms_fa", "whisper")
_STAGE_WEIGHTS = {"prepare": 0.02, "demucs": 0.42, "words": 0.24, "beats": 0.14, "envelope": 0.18}

STEM_VOCALS = "analysis/vocals.flac"
STEM_INST = "analysis/instrumental.flac"
FILE_WORDS = "analysis/words.json"
FILE_BEATS = "analysis/beats.json"
FILE_ENVELOPE = "analysis/envelope.npz"
FILE_SUMMARY = "analysis/analysis.json"
FILE_JOB = "analysis/job.json"

_STATE_LOCK = threading.RLock()        # состояние задач и паспорта
_RUN_LOCK = threading.Lock()           # тяжёлые вычисления — по одному на сервер
_JOBS = {}                             # slug -> живая задача разбора


class _Cancelled(Exception):
    pass


# ---------------------------------------------------------------------------
#  Окружение, зависимости, устройство / environment, deps, device
# ---------------------------------------------------------------------------


def _mod_ok(name):
    try:
        return importlib.util.find_spec(name) is not None
    except Exception:
        return False


def _ver(dist):
    try:
        import importlib.metadata as md
        return md.version(dist)
    except Exception:
        return ""


def _hub_dir():
    root = os.environ.get("HF_HOME") or os.environ.get("HUGGINGFACE_HUB_CACHE") or ""
    if root:
        if os.path.basename(root.rstrip("\\/")).lower() == "hub":
            return root
        return os.path.join(root, "hub")
    return os.path.join(os.path.expanduser("~"), ".cache", "huggingface", "hub")


def _hub_model_cached(repo_dir):
    try:
        return setup.hub_ready("demucs" if repo_dir == DEMUCS_REPO else "whisper")
    except (ImportError, OSError):
        return False


def _torch_ckpt_dir():
    try:
        import torch
        return os.path.join(torch.hub.get_dir(), "checkpoints")
    except Exception:
        return os.path.join(os.path.expanduser("~"), ".cache", "torch", "hub", "checkpoints")


def _cuda_info():
    try:
        import torch
        if torch.cuda.is_available():
            try:
                gb = round(torch.cuda.get_device_properties(0).total_memory / float(1024 ** 3), 1)
            except Exception:
                gb = 0.0
            return "cuda", str(torch.cuda.get_device_name(0)), gb
    except Exception:
        pass
    return "cpu", "", 0.0


def _device():
    return _cuda_info()[0]


def _free_memory():
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


def info():
    """Готовность инструментов разбора (для панели и тестов). Без загрузки моделей."""
    dev, gpu, vram = _cuda_info()
    ck = _torch_ckpt_dir()
    has = {
        "demucs_mod": _mod_ok("demucs"),
        "demucs_w": _hub_model_cached(DEMUCS_REPO),
        "torchaudio_mod": _mod_ok("torchaudio"),
        "mms_w": os.path.isfile(os.path.join(ck, "model.pt")),
        "whisper_mod": _mod_ok("faster_whisper"),
        "whisper_w": _hub_model_cached(WHISPER_REPO),
        "beat_mod": _mod_ok("beat_this"),
        "beat_w": os.path.isfile(os.path.join(ck, "beat_this-final0.ckpt")),
        "librosa_mod": _mod_ok("librosa"),
        "soxr_mod": _mod_ok("soxr"),
    }
    engines = {
        "demucs": {
            "ready": bool(has["demucs_mod"] and has["demucs_w"]),
            "installed": bool(has["demucs_mod"]), "weights": bool(has["demucs_w"]),
            "version": _ver("demucs"), "model": DEMUCS_MODEL,
        },
        "mms_fa": {
            "ready": bool(has["torchaudio_mod"] and has["mms_w"]),
            "installed": bool(has["torchaudio_mod"]), "weights": bool(has["mms_w"]),
            "version": _ver("torchaudio"), "model": "MMS_FA",
        },
        "whisper": {
            "ready": bool(has["whisper_mod"] and has["whisper_w"]),
            "installed": bool(has["whisper_mod"]), "weights": bool(has["whisper_w"]),
            "version": _ver("faster-whisper"), "model": WHISPER_MODEL,
        },
        "beat_this": {
            "ready": bool(has["beat_mod"] and has["beat_w"]),
            "installed": bool(has["beat_mod"]), "weights": bool(has["beat_w"]),
            "version": _ver("beat-this"), "model": BEAT_CKPT,
        },
        "librosa": {
            "ready": bool(has["librosa_mod"]),
            "installed": bool(has["librosa_mod"]), "weights": True,
            "version": _ver("librosa"), "model": "",
        },
    }
    can_run = bool(engines["demucs"]["ready"] and engines["beat_this"]["ready"]
                   and engines["librosa"]["ready"]
                   and (engines["mms_fa"]["ready"] or engines["whisper"]["ready"]))
    return {
        "device": dev, "gpu": gpu, "vram_gb": vram,
        "engines": engines, "can_run": can_run,
        "stages": list(STAGES), "stages_total": STAGE_COUNT,
        "steps_all": list(_ALL_STEPS), "words_engines": list(ENGINES_WORDS),
        "analysis_version": ANALYSIS_VERSION,
        "mix_sr": MIX_SR, "fa_sr": FA_SR, "envelope_fps": ENV_FPS,
        "hub_dir": _hub_dir(), "torch_ckpt_dir": ck,
    }


def _deps_ok():
    """Что установлено и лежит на диске (без скачивания). → dict флагов."""
    ck = _torch_ckpt_dir()
    return {
        "demucs": bool(_mod_ok("demucs") and _hub_model_cached(DEMUCS_REPO)),
        "mms": bool(_mod_ok("torchaudio") and os.path.isfile(os.path.join(ck, "model.pt"))),
        "whisper": bool(_mod_ok("faster_whisper") and _hub_model_cached(WHISPER_REPO)),
        "beats": bool(_mod_ok("beat_this") and os.path.isfile(os.path.join(ck, "beat_this-final0.ckpt"))),
        "librosa": bool(_mod_ok("librosa")),
    }


def _missing_deps(pp, steps=None, engine="auto"):
    """Чего не хватает для запрошенных шагов разбора (список имён; пусто — всё есть)."""
    pp = pp or {}
    song = pp.get("song") or {}
    ok = _deps_ok()
    planned = list(steps) if steps else list(_ALL_STEPS)
    has_text = bool(_lyric_lines(song.get("lyrics") or ""))
    instrumental = bool(song.get("instrumental"))
    miss = []
    if "demucs" in planned and not ok["demucs"]:
        miss.append("demucs " + DEMUCS_MODEL)
    if "beats" in planned and not ok["beats"]:
        miss.append("beat_this " + BEAT_CKPT)
    if "envelope" in planned and not ok["librosa"]:
        miss.append("librosa")
    if "words" in planned and not instrumental:
        eng = engine if engine in ENGINES_WORDS else "auto"
        if eng == "mms_fa":
            if not has_text:
                miss.append("текст песни для MMS_FA / song lyrics for MMS_FA")
            if not ok["mms"]:
                miss.append("MMS_FA model.pt")
        elif eng == "whisper":
            if not ok["whisper"]:
                miss.append("faster-whisper " + WHISPER_MODEL)
        else:
            # авто: MMS_FA по тексту, иначе (или при сбое) — faster-whisper
            if has_text and ok["mms"]:
                pass
            elif ok["whisper"]:
                pass
            else:
                if has_text and not ok["mms"]:
                    miss.append("MMS_FA model.pt")
                if not ok["whisper"]:
                    miss.append("faster-whisper " + WHISPER_MODEL)
    return miss


# ---------------------------------------------------------------------------
#  Подготовка звука / audio helpers
# ---------------------------------------------------------------------------


def _resample(x, sr, target):
    """Ресемплинг (soxr, запасной — scipy.signal.resample_poly). 1D или [N, C]."""
    x = np.asarray(x, dtype=np.float32)
    if int(sr) == int(target):
        return np.ascontiguousarray(x)
    if x.ndim == 2:
        cols = [_resample(x[:, i], sr, target) for i in range(x.shape[1])]
        return np.ascontiguousarray(np.stack(cols, axis=1))
    try:
        import soxr
        return np.ascontiguousarray(soxr.resample(x, int(sr), int(target)), dtype=np.float32)
    except Exception:
        from math import gcd
        import scipy.signal as sg
        g = gcd(int(sr), int(target))
        return np.ascontiguousarray(sg.resample_poly(x, int(target) // g, int(sr) // g).astype(np.float32))


def _prep_mix(audio_path):
    """Файл песни → float32 [N, 2] на 44100 Гц."""
    data, sr = M.read_audio(audio_path)
    data = np.asarray(data, dtype=np.float32)
    if data.ndim == 1:
        data = data[:, None]
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    elif data.shape[1] > 2:
        data = data[:, :2]
    data = np.nan_to_num(data)
    if int(sr) != MIX_SR:
        data = _resample(data, sr, MIX_SR)
    return np.ascontiguousarray(data, dtype=np.float32), MIX_SR, int(sr)


def _atomic_replace(tmp, path, tries=12, delay=0.12):
    """os.replace с короткими повторами: на Windows файл может быть кратко занят
    читателем (плеер, антивирус, открытый npz) — ждём и пробуем снова."""
    for i in range(tries):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if i >= tries - 1:
                raise
            time.sleep(delay)


def _write_flac(path, data, sr=MIX_SR):
    """Записать стем в FLAC (PCM_16) атомарно: tmp → os.replace."""
    import soundfile as sf
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp.flac"
    try:
        sf.write(tmp, np.clip(np.asarray(data, dtype=np.float32), -1.0, 1.0), int(sr),
                 subtype="PCM_16", format="FLAC")
        _atomic_replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def _write_npz(path, **arrays):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = os.path.join(os.path.dirname(path), os.path.basename(path) + ".tmp.npz")
    try:
        np.savez_compressed(tmp, **arrays)
        _atomic_replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


# ---------------------------------------------------------------------------
#  Demucs: вокал и инструментал / vocals and instrumental
# ---------------------------------------------------------------------------


def _run_demucs(mix, device, cancel_cb=None):
    """mix float32 [N,2] 44100 → (vocals [N,2], instrumental [N,2]) float32."""
    import torch
    from demucs.hf import load_safetensors_model
    from demucs.apply import apply_model, BagOfModels
    import yaml

    root = setup.hub_path("demucs")
    bag = yaml.safe_load((root / (DEMUCS_MODEL + ".yaml")).read_text("utf8"))
    weights = [load_safetensors_model(root / (str(sig) + ".safetensors")) for sig in bag["models"]]
    model = BagOfModels(weights, bag.get("weights"), bag.get("segment"))
    del weights
    model.eval()
    sources = list(getattr(model, "sources", None) or ["drums", "bass", "other", "vocals"])
    dev = torch.device(device if device else "cpu")
    sr_model = int(getattr(model, "samplerate", MIX_SR) or MIX_SR)
    data = mix if sr_model == MIX_SR else _resample(mix, MIX_SR, sr_model)
    wav = torch.from_numpy(np.ascontiguousarray(data.T)).float()   # [2, N]
    ref = wav.mean(0)
    wav = (wav - ref.mean()) / (ref.std() + 1e-8)
    model.to(dev)
    wav = wav.to(dev)
    try:
        with torch.inference_mode():
            est = apply_model(model, wav[None], device=dev, shifts=1, split=True,
                              overlap=0.25, progress=False)
        est = est[0].detach().to("cpu")
        est = est * ref.std() + ref.mean()
        raw = est.numpy().astype(np.float32)                      # [S, 2, N]
    finally:
        del model, wav
        _free_memory()
    if cancel_cb and cancel_cb():
        raise _Cancelled()
    vi = sources.index("vocals") if "vocals" in sources else len(sources) - 1
    voc = np.ascontiguousarray(raw[vi].T, dtype=np.float32)
    acc = None
    for i in range(raw.shape[0]):
        if i == vi:
            continue
        acc = raw[i].copy() if acc is None else acc + raw[i]
    if acc is None:
        acc = np.zeros_like(raw[vi])
    inst = np.ascontiguousarray(acc.T, dtype=np.float32)
    del raw, acc
    return voc, inst


# ---------------------------------------------------------------------------
#  Текст песни → строки и слова / lyrics → lines and words
# ---------------------------------------------------------------------------

_TAG_RE = re.compile(r"\[[^\[\]]*\]|\([^\(\)]*\)|\{[^\{\}]*\}|<[^<>]*>")
_HAS_LETTER = re.compile(r"[^\W\d_]", re.UNICODE)

_RU_MAP = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "i", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    "і": "i", "ї": "yi", "є": "ye", "ґ": "g", "ў": "u",
}


def _romanize_word(word):
    """Слово → латиница для MMS_FA (кириллица — транслитом, прочее — NFKD)."""
    out = []
    for ch in str(word or "").lower():
        if ch in _RU_MAP:
            out.append(_RU_MAP[ch])
            continue
        if ch == "'" or ch == "’" or ch == "`":
            out.append("'")
            continue
        if ch.isascii():
            if ch.isalpha():
                out.append(ch)
            continue
        base = unicodedata.normalize("NFKD", ch)
        for c in base:
            if c.isascii() and c.isalpha():
                out.append(c.lower())
    return "".join(out)


def _lyric_lines(lyrics):
    """Текст песни → значимые строки [{text, words}] (теги [Verse] отброшены)."""
    text = str(lyrics or "").replace("\r\n", "\n").replace("\r", "\n")
    lines = []
    for raw in text.split("\n"):
        line = raw.strip()
        if not line:
            continue
        clean = _TAG_RE.sub(" ", line).strip()
        clean = re.sub(r"\s+", " ", clean)
        if not clean:
            continue
        words = [w.strip(" \t\"«»“”„,.;:!?…") for w in clean.split()]
        words = [w for w in words if w and _HAS_LETTER.search(w)]
        if not words:
            continue
        lines.append({"text": clean, "words": words})
    return lines


# ---------------------------------------------------------------------------
#  MMS_FA: выравнивание текста по вокалу / forced alignment
# ---------------------------------------------------------------------------


def _mms_align(voc16, lines_src, device, progress=None, cancel_cb=None):
    """Выровнять строки текста по вокалу (16 кГц моно).

    Возвращает (words, lines): words = [{word, start, end, score, line}],
    lines = [{text, start, end}]. Ошибки — исключением (вызывающий код
    переключится на faster-whisper).
    """
    import torch
    import torchaudio
    import torchaudio.functional as TF

    bundle = torchaudio.pipelines.MMS_FA
    dct = bundle.get_dict()

    meta_words = []          # [{word, line}]
    for li, ln in enumerate(lines_src):
        for w in ln["words"]:
            meta_words.append({"word": w, "line": li})
    word_ids = []
    targets = []
    spans = {}
    for wi, mw in enumerate(meta_words):
        rom = _romanize_word(mw["word"])
        ids = [dct[c] for c in rom if c in dct and c not in ("*", "-")]
        if not ids:
            continue
        spans[wi] = (len(targets), len(targets) + len(ids))
        targets.extend(ids)
        word_ids.append(wi)
    if len(targets) < 2:
        raise RuntimeError("в тексте нет пригодных для выравнивания слов")

    dev = torch.device(device if device else "cpu")
    model = bundle.get_model()
    model.eval()
    model.to(dev)
    wav = torch.from_numpy(np.ascontiguousarray(voc16, dtype=np.float32))
    total = int(wav.numel())
    win = int(FA_WINDOW_SEC * FA_SR)
    step = int(FA_STEP_SEC * FA_SR)
    pad = int(FA_PAD_SEC * FA_SR)
    fps = 1.0 / MMS_FRAME_SEC
    chunks = []
    try:
        with torch.inference_mode():
            pos = 0
            guard = 0
            while pos < total and guard < 200:
                guard += 1
                core_end = min(total, pos + step)
                s = max(0, pos - pad)
                e = min(total, min(core_end + pad, s + win + pad))
                piece = wav[s:e]
                if piece.numel() < 640:      # меньше 40 мс — нечего вычислять
                    break
                em, _ = model(piece[None, :].to(dev))
                em = em[0].detach().float().to("cpu")
                f0 = int(round((pos - s) / float(FA_SR) * fps))
                f1 = int(round((core_end - s) / float(FA_SR) * fps))
                f0 = max(0, min(int(em.shape[0]), f0))
                f1 = max(f0, min(int(em.shape[0]), f1))
                if f1 > f0:
                    chunks.append(em[f0:f1])
                if cancel_cb and cancel_cb():
                    raise _Cancelled()
                if progress:
                    progress(core_end / float(max(1, total)))
                pos = core_end
    finally:
        del model
        _free_memory()
    if not chunks:
        raise RuntimeError("MMS_FA: пустая эмиссия")
    emission = torch.cat(chunks, dim=0)          # [T, V] (log-probs)
    del chunks
    t_len = int(emission.shape[0])
    if t_len < len(targets):
        raise RuntimeError("MMS_FA: слишком мало кадров (%d) для %d символов" % (t_len, len(targets)))
    tgt = torch.tensor(targets, dtype=torch.int32)
    try:
        alignment, scores = TF.forced_align(
            emission.unsqueeze(0), tgt.unsqueeze(0),
            torch.tensor([t_len], dtype=torch.int32),
            torch.tensor([len(targets)], dtype=torch.int32),
            blank=0,
        )
    except Exception as e:
        raise RuntimeError("MMS_FA forced_align: %s" % e)
    path = alignment[0].tolist()
    fscores = scores[0].tolist() if scores is not None else [0.0] * t_len
    cur = 0
    tok = {}
    for wi in word_ids:
        t0, t1 = spans[wi]
        sf = None
        ef = None
        sc = []
        for ti in range(t0, t1):
            want = targets[ti]
            while cur < t_len and path[cur] != want:
                cur += 1
            if cur >= t_len:
                raise RuntimeError("MMS_FA: выравнивание оборвалось на слове %d" % wi)
            if sf is None:
                sf = cur
            while cur < t_len and path[cur] == want:
                sc.append(float(fscores[cur]))
                cur += 1
            ef = cur
        tok[wi] = (sf, ef, float(np.mean(sc)) if sc else 0.0)
    words = []
    prev_end = 0.0
    for wi in word_ids:
        a, b, sc = tok[wi]
        st = round(a * MMS_FRAME_SEC, 3)
        en = round(b * MMS_FRAME_SEC, 3)
        if st < prev_end - 0.02:
            st = round(prev_end, 3)
        if en <= st:
            en = round(st + 0.04, 3)
        prev_end = en
        # sc — среднее лог-вероятностей кадров слова; в вероятность: exp(среднее)
        prob = max(0.0, min(1.0, float(np.exp(sc)))) if sc else 0.0
        words.append({"word": meta_words[wi]["word"], "start": st, "end": en,
                      "score": round(prob, 3), "line": int(meta_words[wi]["line"])})
    lines = []
    for li, ln in enumerate(lines_src):
        ws = [w for w in words if w["line"] == li]
        if ws:
            lines.append({"text": ln["text"], "start": ws[0]["start"], "end": ws[-1]["end"]})
    return words, lines


# ---------------------------------------------------------------------------
#  faster-whisper: слова по вокалу / word timestamps
# ---------------------------------------------------------------------------


def _cublas_dll_dirs():
    """Где лежит cublas64_12.dll для CTranslate2 (faster-whisper на CUDA).

    CTranslate2 собран под CUDA 12, а torch в ComfyUI — под CUDA 13; пакет
    nvidia-cublas-cu12 кладёт нужную DLL в site-packages/nvidia/cublas/bin.
    Можно переопределить папку переменной окружения NERON_MV_CUBLAS_DIR.
    """
    dirs = []
    env = str(os.environ.get("NERON_MV_CUBLAS_DIR") or "").strip()
    if env and os.path.isdir(env):
        dirs.append(env)
    roots = []
    try:
        import site
        roots.extend(site.getsitepackages() or [])
        usp = site.getusersitepackages()
        if usp:
            roots.append(usp)
    except Exception:
        pass
    for mod in ("ctranslate2", "faster_whisper"):
        try:
            spec = importlib.util.find_spec(mod)
            if spec and spec.origin:
                roots.append(os.path.dirname(os.path.dirname(spec.origin)))
        except Exception:
            pass
    for root in roots:
        for sub in (os.path.join("nvidia", "cublas", "bin"),):
            p = os.path.join(root, sub)
            if os.path.isfile(os.path.join(p, "cublas64_12.dll")) and p not in dirs:
                dirs.append(p)
    return dirs


def _register_dll_dirs(dirs):
    """Добавить папки с DLL в пути поиска Windows (вернуть дескрипторы — держать живыми)."""
    handles = []
    for d in dirs or []:
        try:
            if hasattr(os, "add_dll_directory"):
                handles.append(os.add_dll_directory(d))
        except OSError:
            pass
        try:
            cur = os.environ.get("PATH", "")
            if d.lower() not in cur.lower():
                os.environ["PATH"] = d + os.pathsep + cur
        except Exception:
            pass
    return handles


def _whisper_words_segments(segments, duration, progress, cancel_cb):
    """Сегменты faster-whisper → (words, lines, last_seg_end)."""
    words = []
    lines = []
    last_end = 0.0
    for seg in segments:
        if cancel_cb and cancel_cb():
            raise _Cancelled()
        ws = []
        for w in (getattr(seg, "words", None) or []):
            txt = str(getattr(w, "word", "") or "").strip()
            if not txt:
                continue
            a = max(0.0, float(getattr(w, "start", 0.0) or 0.0))
            b = max(a, float(getattr(w, "end", a) or a))
            ws.append({"word": txt, "start": round(a, 3), "end": round(b, 3),
                       "score": round(float(getattr(w, "probability", 0.0) or 0.0), 3)})
        if ws:
            li = len(lines)
            for w in ws:
                w["line"] = li
            words.extend(ws)
            text = str(getattr(seg, "text", "") or "").strip() or " ".join(w["word"] for w in ws)
            lines.append({"text": text, "start": ws[0]["start"], "end": ws[-1]["end"]})
        try:
            last_end = max(last_end, float(getattr(seg, "end", 0.0) or 0.0))
        except Exception:
            pass
        if progress and duration > 0:
            try:
                progress(min(1.0, max(0.0, last_end / duration)))
            except Exception:
                pass
    return words, lines, last_end


def _run_whisper(voc16, language, device, duration=0.0, progress=None, cancel_cb=None):
    """faster-whisper large-v3 по вокалу (16 кГц моно) → (words, lines, meta).

    Сначала CUDA (float16); если CUDA/cuBLAS недоступны или падают — автоматически
    переходим на CPU (int8), чтобы «своя песня» без текста всё равно разобралась.
    """
    dev = "cuda" if str(device or "").startswith("cuda") else "cpu"
    handles = _register_dll_dirs(_cublas_dll_dirs()) if dev == "cuda" else []
    try:
        from faster_whisper import WhisperModel
    except Exception:
        for h in handles:
            try:
                h.close()
            except Exception:
                pass
        raise
    lang = language if language in ("ru", "en") else None
    audio = np.ascontiguousarray(voc16, dtype=np.float32)
    attempts = [(dev, "float16" if dev == "cuda" else "int8")]
    if dev == "cuda":
        attempts.append(("cpu", "int8"))
    errs = []
    try:
        for adev, ctype in attempts:
            model = None
            try:
                model = WhisperModel(str(setup.hub_path("whisper")), device=adev, compute_type=ctype,
                                     local_files_only=True)
                segments, winfo = model.transcribe(
                    audio, language=lang, task="transcribe", word_timestamps=True,
                    vad_filter=False, beam_size=5, condition_on_previous_text=True,
                )
                words, lines, _last = _whisper_words_segments(segments, duration, progress, cancel_cb)
                meta = {
                    "language": str(getattr(winfo, "language", "") or (lang or "")),
                    "language_probability": round(float(getattr(winfo, "language_probability", 0.0) or 0.0), 3),
                    "duration": round(float(getattr(winfo, "duration", 0.0) or 0.0), 2),
                    "device": adev, "compute_type": ctype,
                }
                if adev != dev or errs:
                    print("[Neron MV] faster-whisper: %s/%s%s" % (
                        adev, ctype, (" (fallback: " + "; ".join(errs)[:200] + ")") if errs else ""))
                return words, lines, meta
            except _Cancelled:
                raise
            except Exception as e:
                errs.append("%s/%s: %s" % (adev, ctype, str(e)[:180] or type(e).__name__))
                if adev == "cpu":
                    raise RuntimeError("; ".join(errs)[:500])
            finally:
                if model is not None:
                    del model
                _free_memory()
    finally:
        for h in handles:
            try:
                h.close()
            except Exception:
                pass
    raise RuntimeError("; ".join(errs)[:500] or "faster-whisper failed")


# ---------------------------------------------------------------------------
#  Биты / beats
# ---------------------------------------------------------------------------


def _run_beats(audio_path, device, cancel_cb=None):
    """beat_this final0 по файлу песни → (beats, downbeats, bpm, meter)."""
    from beat_this.inference import File2Beats
    dev = "cuda" if str(device or "").startswith("cuda") else "cpu"
    # локальный кэш важнее сети: если файл уже скачан, передаём абсолютный путь
    local_ckpt = os.path.join(_torch_ckpt_dir(), "beat_this-%s.ckpt" % BEAT_CKPT)
    ckpt = local_ckpt if os.path.isfile(local_ckpt) else BEAT_CKPT
    f2b = File2Beats(checkpoint_path=ckpt, device=dev, float16=False, dbn=False)
    try:
        beats, downbeats = f2b(str(audio_path))
    finally:
        del f2b
        _free_memory()
    if cancel_cb and cancel_cb():
        raise _Cancelled()
    beats = [round(float(x), 4) for x in np.asarray(beats, dtype=float).ravel()]
    downbeats = [round(float(x), 4) for x in np.asarray(downbeats, dtype=float).ravel()]
    bpm = 0.0
    if len(beats) >= 2:
        d = np.diff(np.asarray(beats, dtype=float))
        d = d[(d > 0.15) & (d < 2.5)]
        if d.size:
            bpm = 60.0 / float(np.median(d))
    meter = 4
    if beats and downbeats and len(beats) >= 4:
        ratio = float(len(beats)) / float(max(1, len(downbeats)))
        best = min((3, 4, 5, 6), key=lambda m: abs(ratio - m))
        if abs(ratio - best) < 0.35:
            meter = best
    return beats, downbeats, round(float(bpm), 2), int(meter)


# ---------------------------------------------------------------------------
#  librisa: огибающие, темп, тональность / envelopes, tempo, key
# ---------------------------------------------------------------------------

_KEYS_MAJ = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_KEYS_MIN = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
_NOTE_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")


def _norm_env(a):
    a = np.asarray(a, dtype=np.float32)
    if not a.size:
        return a
    ref = float(np.percentile(a, 99.5))
    if ref <= 1e-8:
        ref = float(np.max(a))
    if ref <= 1e-8:
        ref = 1.0
    return np.clip(a / ref, 0.0, 1.0).astype(np.float32)


def _run_envelope(mix, voc, inst, sr, duration, bpm_track, cancel_cb=None):
    """librosa: огибающие (50 кадров/с), темп, тональность. → (arrays, extra)."""
    import librosa
    y = _resample(mix.mean(axis=1), sr, ENV_SR)
    yv = _resample(voc.mean(axis=1), sr, ENV_SR)
    yi = _resample(inst.mean(axis=1), sr, ENV_SR)
    hop = ENV_HOP
    n_fft = 2048
    if cancel_cb and cancel_cb():
        raise _Cancelled()
    r_mix = librosa.feature.rms(y=y, frame_length=n_fft, hop_length=hop, center=True)[0]
    r_voc = librosa.feature.rms(y=yv, frame_length=n_fft, hop_length=hop, center=True)[0]
    r_inst = librosa.feature.rms(y=yi, frame_length=n_fft, hop_length=hop, center=True)[0]
    onset = librosa.onset.onset_strength(y=y, sr=ENV_SR, hop_length=hop)
    if cancel_cb and cancel_cb():
        raise _Cancelled()
    n = min(len(r_mix), len(r_voc), len(r_inst), len(onset))
    t = (np.arange(n, dtype=np.float32) * hop / float(ENV_SR)).astype(np.float32)
    arrays = {
        "t": t,
        "rms": _norm_env(r_mix[:n]),
        "vocal_rms": _norm_env(r_voc[:n]),
        "inst_rms": _norm_env(r_inst[:n]),
        "onset": _norm_env(onset[:n]),
        "fps": np.int32(ENV_FPS),
    }
    tempo = 0.0
    try:
        tarr = librosa.feature.tempo(y=y, sr=ENV_SR, hop_length=hop)
        tempo = float(np.asarray(tarr, dtype=float).ravel()[0])
    except Exception:
        try:
            tarr = librosa.beat.tempo(y=y, sr=ENV_SR, hop_length=hop)
            tempo = float(np.asarray(tarr, dtype=float).ravel()[0])
        except Exception:
            tempo = 0.0
    key_name, key_mode, key_conf = "", "", 0.0
    try:
        yh = librosa.effects.harmonic(y[: int(120 * ENV_SR)] if len(y) > int(120 * ENV_SR) else y, margin=3.0)
        chroma = librosa.feature.chroma_cqt(y=yh, sr=ENV_SR, hop_length=2048)
        c = np.asarray(chroma, dtype=float).mean(axis=1)
        best = (-2.0, "", "")
        for i in range(12):
            for mode, prof in (("major", _KEYS_MAJ), ("minor", _KEYS_MIN)):
                r = float(np.corrcoef(c, np.roll(prof, i))[0, 1])
                if r > best[0]:
                    best = (r, _NOTE_NAMES[i], mode)
        key_name, key_mode, key_conf = best[1], best[2], max(0.0, best[0])
    except Exception:
        pass
    bpm = float(bpm_track or tempo or 0.0)
    extra = {
        "tempo_librosa": round(float(tempo), 2),
        "bpm": round(bpm, 2),
        "key": ((key_name + " " + key_mode).strip() if key_name else ""),
        "key_note": key_name, "key_mode": key_mode,
        "key_confidence": round(float(key_conf), 3),
        "frames": int(n), "fps": ENV_FPS,
    }
    return arrays, extra


# ---------------------------------------------------------------------------
#  Вспомогательное для задачи / job helpers
# ---------------------------------------------------------------------------


class _StepError(Exception):
    """Ошибка шага разбора с ключом перевода."""

    def __init__(self, key, text=""):
        self.key = key
        self.text = text or ""
        super().__init__(text or key)


def _load(slug):
    slug = str(slug or "").strip().lower()
    if not slug:
        raise ApiError("bad_request", 400)
    pp = P.load_project(slug)
    if pp is None:
        raise ApiError("project_not_found", 404, bi("project_not_found") + ": " + slug)
    return pp


def _analysis_dir(slug):
    d = os.path.join(P.project_dir(slug), "analysis")
    os.makedirs(d, exist_ok=True)
    return d


def _read_stem(path):
    """Файл стема (FLAC 44.1 кГц stereo) → float32 [N, 2]."""
    data, sr = M.read_audio(path)
    data = np.asarray(data, dtype=np.float32)
    if data.ndim == 1:
        data = data[:, None]
    if data.shape[1] == 1:
        data = np.repeat(data, 2, axis=1)
    data = np.nan_to_num(data[:, :2])
    if int(sr) != MIX_SR:
        data = _resample(data, sr, MIX_SR)
    return np.ascontiguousarray(data, dtype=np.float32)


def _stems_exist(an_dir):
    return (os.path.isfile(os.path.join(an_dir, "vocals.flac"))
            and os.path.isfile(os.path.join(an_dir, "instrumental.flac")))


def _guess_lang(lines_src, language=""):
    lang = str(language or "").strip().lower()
    if lang in ("ru", "en"):
        return lang
    text = " ".join((ln.get("text") or "") for ln in (lines_src or []))
    cyr = sum(1 for ch in text if "\u0400" <= ch <= "\u04ff")
    lat = sum(1 for ch in text if ("a" <= ch.lower() <= "z"))
    if cyr > lat:
        return "ru"
    if lat > 0:
        return "en"
    return lang


def _words_file_payload(slug, source, words, lines, meta):
    return {
        "app": APP,
        "kind": "words",
        "slug": slug,
        "version": ANALYSIS_VERSION,
        "updated": time.time(),
        "source": source,
        "language": str((meta or {}).get("language") or ""),
        "language_probability": float((meta or {}).get("language_probability") or 0.0),
        "count": len(words),
        "lines_count": len(lines),
        "words": words,
        "lines": lines,
    }


def weak_alignment(words):
    """A forced path can exist even when the singer skipped most of the text."""
    scores = [w["score"] for w in words if isinstance(w.get("score"), (float, int))]
    return len(scores) >= 4 and float(np.median(scores)) < .02


def _words_stage(voc16, lines_src, engine, language, device, duration, tick, cancel):
    """Слова по вокалу: MMS_FA (по тексту) и/или faster-whisper. → (source, words, lines, meta)."""
    ok = _deps_ok()
    has_text = bool(lines_src)
    eng = engine if engine in ENGINES_WORDS else "auto"
    if eng == "mms_fa":
        order = ["mms_fa"]
    elif eng == "whisper":
        order = ["whisper"]
    else:
        order = ["mms_fa", "whisper"] if has_text else ["whisper"]

    def prog(frac):
        try:
            tick("words", 0.05 + 0.9 * max(0.0, min(1.0, float(frac))))
        except Exception:
            pass

    errs = []
    uncertain = None
    for kind in order:
        if kind == "mms_fa":
            if not has_text:
                errs.append("mms_fa: no lyrics text")
                continue
            if not ok.get("mms"):
                errs.append("mms_fa: not available")
                continue
            try:
                words, lines = _mms_align(voc16, lines_src, device, progress=prog, cancel_cb=cancel)
                if not words:
                    raise RuntimeError("empty result")
                meta = {"language": _guess_lang(lines_src, language), "language_probability": 1.0}
                if eng == "auto" and weak_alignment(words) and ok.get("whisper"):
                    uncertain = ("mms_fa", words, lines, meta)
                    print("[Neron MV] MMS_FA: низкая уверенность, сверяю вокал через Whisper")
                    continue
                return "mms_fa", words, lines, meta
            except _Cancelled:
                raise
            except Exception as e:
                errs.append("mms_fa: %s" % (str(e)[:200] or type(e).__name__))
                continue
        else:
            if not ok.get("whisper"):
                errs.append("whisper: not available")
                continue
            try:
                prog(0.02)
                words, lines, meta = _run_whisper(voc16, language, device, duration=duration,
                                                  progress=prog, cancel_cb=cancel)
                if not words:
                    raise RuntimeError("no words recognised")
                meta2 = {"language": meta.get("language") or language or "",
                         "language_probability": float(meta.get("language_probability") or 0.0)}
                return "whisper", words, lines, meta2
            except _Cancelled:
                raise
            except Exception as e:
                errs.append("whisper: %s" % (str(e)[:200] or type(e).__name__))
                continue
    if uncertain:
        print("[Neron MV] Whisper:", "; ".join(errs)[:300])
        return uncertain
    raise _StepError("analysis.words_failed", "; ".join(errs)[:500])


# ---------------------------------------------------------------------------
#  План шагов / step planning
# ---------------------------------------------------------------------------


def _parse_steps(steps):
    if steps is None or steps == "" or steps == []:
        return list(_ALL_STEPS)
    if isinstance(steps, str):
        steps = [s for s in re.split(r"[,\s]+", steps) if s]
    if not isinstance(steps, (list, tuple)):
        raise ApiError("analysis.bad_steps", 400)
    picked = set()
    for s in steps:
        s = str(s or "").strip().lower()
        if not s:
            continue
        if s in ("all", "prepare", "full"):
            return list(_ALL_STEPS)
        if s not in _ALL_STEPS:
            raise ApiError("analysis.bad_steps", 400)
        picked.add(s)
    if not picked:
        return list(_ALL_STEPS)
    return [s for s in _ALL_STEPS if s in picked]


def _plan_steps(pp, steps, an_dir, same_fp):
    planned = _parse_steps(steps)
    song = pp.get("song") or {}
    instrumental = bool(song.get("instrumental"))
    stems_ok = bool(same_fp and _stems_exist(an_dir))
    need_vocal = ("words" in planned) and not instrumental
    if ("envelope" in planned or need_vocal) and not stems_ok and "demucs" not in planned:
        picked = set(planned) | {"demucs"}
        planned = [s for s in _ALL_STEPS if s in picked]
    return planned


def _steps_files_ok(slug, planned, instrumental):
    an_dir = _analysis_dir(slug)
    if "demucs" in planned and not _stems_exist(an_dir):
        return False
    if "words" in planned and not instrumental and not os.path.isfile(os.path.join(an_dir, "words.json")):
        return False
    if "beats" in planned and not os.path.isfile(os.path.join(an_dir, "beats.json")):
        return False
    if "envelope" in planned and not os.path.isfile(os.path.join(an_dir, "envelope.npz")):
        return False
    return True


# ---------------------------------------------------------------------------
#  Снимок задачи и упаковка состояния / job snapshot and state pack
# ---------------------------------------------------------------------------

_SNAP_KEYS = ("id", "state", "stage", "stage_index", "progress", "stage_progress", "started",
              "finished", "error_key", "error", "steps", "force", "fingerprint", "engine",
              "device", "gpu", "source", "result")


def _snapshot_job(job):
    if not isinstance(job, dict):
        return None
    snap = {k: job.get(k) for k in _SNAP_KEYS}
    snap["steps"] = list(job.get("steps") or [])
    snap["stages"] = [dict(s) for s in (job.get("stages") or []) if isinstance(s, dict)]
    snap["cancel"] = bool(job.get("cancel"))
    return snap


def _job_path(slug):
    return os.path.join(_analysis_dir(slug), "job.json")


def _persist_job(slug, job, backup=False):
    try:
        P.write_json(_job_path(slug), _snapshot_job(job), backup=backup)
    except Exception as e:      # pragma: no cover
        print("[Neron MV] analysis job persist:", e)


def _word_preview(slug, an=None, max_lines=14, max_words=24):
    """Первые строки/слова с таймингами для панели (из analysis/words.json)."""
    out = {"count": 0, "lines_count": 0, "source": "", "language": "", "lines": [], "words": []}
    try:
        an_dir = _analysis_dir(slug)
        wp = os.path.join(an_dir, "words.json")
        if not os.path.isfile(wp):
            return out
        data = P.read_json(wp, {}) or {}
        words = data.get("words") or []
        lines = data.get("lines") or []
        out["count"] = int(data.get("count") or len(words))
        out["lines_count"] = int(data.get("lines_count") or len(lines))
        out["source"] = str(data.get("source") or "")
        out["language"] = str(data.get("language") or "")
        out["lines"] = [{"text": str(l.get("text") or ""), "start": float(l.get("start") or 0.0),
                         "end": float(l.get("end") or 0.0)}
                        for l in lines[:max_lines] if isinstance(l, dict)]
        out["words"] = [{"word": str(w.get("word") or ""), "start": float(w.get("start") or 0.0),
                         "end": float(w.get("end") or 0.0)}
                        for w in words[:max_words] if isinstance(w, dict)]
    except Exception:
        pass
    return out


def _beats_preview(slug, max_beats=16, max_down=8):
    out = {"count": 0, "downbeats_count": 0, "bpm": 0.0, "meter": 0, "time_signature": "",
           "beats": [], "downbeats": []}
    try:
        bp = os.path.join(_analysis_dir(slug), "beats.json")
        if not os.path.isfile(bp):
            return out
        data = P.read_json(bp, {}) or {}
        beats = data.get("beats") or []
        downs = data.get("downbeats") or []
        out["count"] = int(data.get("count") or len(beats))
        out["downbeats_count"] = len(downs)
        out["bpm"] = float(data.get("bpm") or 0.0)
        out["meter"] = int(data.get("meter") or 0)
        out["time_signature"] = str(data.get("time_signature") or "")
        out["beats"] = [float(x) for x in beats[:max_beats]]
        out["downbeats"] = [float(x) for x in downs[:max_down]]
    except Exception:
        pass
    return out


def state_pack(slug, pp=None, job=None):
    """Всё для панели/тестов: паспорт, анализ, задача, краткие превью слов и битов."""
    pp = pp or _load(slug)
    an = dict(pp.get("analysis") or {})
    an["stale"] = P.analysis_stale(pp)
    silent = pp["song"].get("engine") == "silent"
    if silent:
        job = {"state":"done", "stage":"silent", "progress":1.0}
    if job is None:
        with _STATE_LOCK:
            live = _JOBS.get(slug)
            if live is not None:
                job = _snapshot_job(live)
    if job is None:
        saved = P.read_json(_job_path(slug))
        job = saved if isinstance(saved, dict) else None
    summary = P.read_json(os.path.join(_analysis_dir(slug), "analysis.json"), {})
    return {
        "slug": slug,
        "project": pp,
        "song": pp.get("song") or {},
        "analysis": an,
        "song_approved": bool(P.song_approved(pp)),
        "analysis_stale": bool(an["stale"]),
        "job": job,
        "summary": summary if not silent and isinstance(summary, dict) else {},
        "words_preview": [] if silent else _word_preview(slug),
        "beats_preview": [] if silent else _beats_preview(slug),
    }


# ---------------------------------------------------------------------------
#  Выполнение разбора / analysis worker
# ---------------------------------------------------------------------------


def _stage_weights(steps):
    ids = ["prepare"] + [s for s in steps if s != "prepare"]
    raw = {s: _STAGE_WEIGHTS.get(s, 0.1) for s in ids}
    tot = sum(raw.values()) or 1.0
    return {s: raw[s] / tot for s in ids}


def _make_ticker(slug, job):
    """Обновлять прогресс задачи + снимок job.json (не чаще ~2 раз в секунду)."""
    weights = _stage_weights(job.get("steps") or [])
    order = ["prepare"] + [s for s in (job.get("steps") or []) if s != "prepare"]
    done = set()
    last = {"t": 0.0, "stage": None}

    def tick(stage=None, frac=0.0, force=False):
        if stage:
            frac = max(0.0, min(1.0, float(frac)))
            if stage != last["stage"]:
                last["stage"] = stage
                force = True
            job["stage"] = stage
            job["stage_progress"] = round(frac, 3)
            try:
                job["stage_index"] = order.index(stage) if stage in order else 0
            except ValueError:
                job["stage_index"] = 0
            for st in job.get("stages") or []:
                sid = st.get("id")
                if sid == stage:
                    st["state"] = "running"
                    st["progress"] = round(frac, 3)
                elif sid in done:
                    st["state"] = "done"
                    st["progress"] = 1.0
            total = 0.0
            for sid in order:
                w = weights.get(sid, 0.0)
                if sid in done:
                    total += w
                elif sid == stage:
                    total += w * frac
            job["progress"] = round(min(1.0, max(float(job.get("progress") or 0.0), total)), 4)
        now = time.time()
        if force or now - last["t"] >= 0.45:
            last["t"] = now
            _persist_job(slug, job)

    def finish(stage):
        done.add(stage)
        tick(stage, 1.0, force=True)
        for st in job.get("stages") or []:
            if st.get("id") == stage:
                st["state"] = "done"
                st["progress"] = 1.0
        _persist_job(slug, job)

    def fail_stage():
        cur = job.get("stage") or ""
        for st in job.get("stages") or []:
            if st.get("id") == cur and st.get("state") == "running":
                st["state"] = "error"

    return tick, finish, fail_stage


def _execute(slug, job, tick, finish, cancel):
    """Все шаги разбора. Возвращает {"passport": {...}, "summary": {...}, "result": {...}}."""
    planned = [s for s in (job.get("steps") or []) if s in _ALL_STEPS]
    an_dir = _analysis_dir(slug)
    audio_abs = P.existing_in_project(slug, job.get("audio_file") or "")
    if not audio_abs:
        raise _StepError("analysis.no_audio")

    pp = _load(slug)
    song = pp.get("song") or {}
    old_an = pp.get("analysis") or {}
    old_sum = P.read_json(os.path.join(an_dir, "analysis.json"), {})
    if not isinstance(old_sum, dict):
        old_sum = {}
    instrumental = bool(song.get("instrumental"))
    lyrics = str(song.get("lyrics") or "")
    language = str(song.get("language") or "").strip().lower()
    device = job.get("device") or _device()
    gpu = job.get("gpu") or ""
    engine = job.get("engine") or "auto"

    voc_path = os.path.join(an_dir, "vocals.flac")
    inst_path = os.path.join(an_dir, "instrumental.flac")
    words_path = os.path.join(an_dir, "words.json")
    beats_path = os.path.join(an_dir, "beats.json")
    env_path = os.path.join(an_dir, "envelope.npz")

    # ---------- 1. prepare ----------
    tick("prepare", 0.05, force=True)
    if cancel():
        raise _Cancelled()
    try:
        mix, _sr, src_sr = _prep_mix(audio_abs)
    except Exception as e:
        raise _StepError("analysis.prepare_failed", "%s: %s" % (type(e).__name__, str(e)[:300]))
    duration = float(len(mix)) / float(MIX_SR)
    if duration < 0.3 or not np.any(mix):
        raise _StepError("analysis.prepare_failed", "audio is empty or too short")
    finish("prepare")

    # ---------- 2. demucs ----------
    voc = inst = None
    stems_done = False
    if "demucs" in planned:
        tick("demucs", 0.03, force=True)
        if cancel():
            raise _Cancelled()
        try:
            voc, inst = _run_demucs(mix, device, cancel)
        except _Cancelled:
            raise
        except Exception as e:
            raise _StepError("analysis.demucs_failed", "%s: %s" % (type(e).__name__, str(e)[:300]))
        tick("demucs", 0.9)
        try:
            _write_flac(voc_path, voc, MIX_SR)
            _write_flac(inst_path, inst, MIX_SR)
        except Exception as e:
            raise _StepError("analysis.demucs_failed", "write: %s" % str(e)[:200])
        stems_done = True
        finish("demucs")
    else:
        # стемы с прошлого запуска (план гарантирует их наличие при необходимости)
        if "words" in planned and not instrumental or "envelope" in planned:
            if not _stems_exist(an_dir):
                raise _StepError("analysis.demucs_failed", "stems are missing; run the demucs step")
            try:
                voc = _read_stem(voc_path)
                inst = _read_stem(inst_path)
            except Exception as e:
                raise _StepError("analysis.demucs_failed", "read: %s" % str(e)[:200])

    if cancel():
        raise _Cancelled()

    # ---------- 3. words ----------
    words_info = None
    if "words" in planned:
        tick("words", 0.02, force=True)
        if instrumental:
            P.write_json(words_path, _words_file_payload(slug, "none", [], [], {"language": language}))
            words_info = {"source": "none", "count": 0, "lines": 0, "language": language,
                          "language_probability": 0.0}
            finish("words")
        else:
            if voc is None:
                try:
                    voc = _read_stem(voc_path)
                except Exception as e:
                    raise _StepError("analysis.words_failed", "vocals stem: %s" % str(e)[:200])
            try:
                voc16 = _resample(voc.mean(axis=1), MIX_SR, FA_SR)
            except Exception as e:
                raise _StepError("analysis.words_failed", "resample: %s" % str(e)[:200])
            lines_src = _lyric_lines(lyrics)
            try:
                src_kind, words, lines, meta = _words_stage(
                    voc16, lines_src, engine, language, device, duration, tick, cancel)
            finally:
                del voc16
            P.write_json(words_path, _words_file_payload(slug, src_kind, words, lines, meta))
            words_info = {"source": src_kind, "count": len(words), "lines": len(lines),
                          "language": str(meta.get("language") or ""),
                          "language_probability": float(meta.get("language_probability") or 0.0)}
            finish("words")
    if cancel():
        raise _Cancelled()

    # ---------- 4. beats ----------
    beats_info = None
    if "beats" in planned:
        tick("beats", 0.05, force=True)
        try:
            beats, downbeats, bpm_beat, meter = _run_beats(audio_abs, device, cancel)
        except _Cancelled:
            raise
        except Exception as e:
            raise _StepError("analysis.beats_failed", "%s: %s" % (type(e).__name__, str(e)[:300]))
        if cancel():
            raise _Cancelled()
        tick("beats", 0.9)
        tsign = ("%d/4" % int(meter)) if meter else ""
        bdata = {
            "app": APP, "kind": "beats", "slug": slug, "version": ANALYSIS_VERSION,
            "updated": time.time(), "source": "beat_this", "model": BEAT_CKPT,
            "bpm": float(bpm_beat), "meter": int(meter), "time_signature": tsign,
            "count": len(beats), "beats": beats, "downbeats": downbeats,
        }
        P.write_json(beats_path, bdata)
        beats_info = {"bpm": float(bpm_beat), "meter": int(meter), "time_signature": tsign,
                      "beats": len(beats), "downbeats": len(downbeats)}
        finish("beats")

    if cancel():
        raise _Cancelled()

    # ---------- 5. envelope ----------
    env_info = None
    if "envelope" in planned:
        tick("envelope", 0.05, force=True)
        if voc is None:
            try:
                voc = _read_stem(voc_path)
            except Exception as e:
                raise _StepError("analysis.envelope_failed", "vocals stem: %s" % str(e)[:200])
        if inst is None:
            try:
                inst = _read_stem(inst_path)
            except Exception as e:
                raise _StepError("analysis.envelope_failed", "instrumental stem: %s" % str(e)[:200])
        bpm_hint = 0.0
        if beats_info is not None:
            bpm_hint = float(beats_info.get("bpm") or 0.0)
        else:
            bpm_hint = float(old_sum.get("bpm") or old_an.get("bpm") or 0.0)
        try:
            arrays, extra = _run_envelope(mix, voc, inst, MIX_SR, duration, bpm_hint, cancel)
        except _Cancelled:
            raise
        except Exception as e:
            raise _StepError("analysis.envelope_failed", "%s: %s" % (type(e).__name__, str(e)[:300]))
        tick("envelope", 0.9)
        try:
            _write_npz(env_path, **arrays)
        except Exception as e:
            raise _StepError("analysis.envelope_failed", "write: %s" % str(e)[:200])
        env_info = extra
        finish("envelope")

    del mix, voc, inst

    # ---------- итоговая сводка / summary merge ----------
    files = {
        "vocals": STEM_VOCALS if os.path.isfile(voc_path) else "",
        "instrumental": STEM_INST if os.path.isfile(inst_path) else "",
        "words": FILE_WORDS if os.path.isfile(words_path) else "",
        "beats": FILE_BEATS if os.path.isfile(beats_path) else "",
        "envelope": FILE_ENVELOPE if os.path.isfile(env_path) else "",
    }
    summary = dict(old_sum)
    source = dict(summary.get("source") or {})
    counts = dict(summary.get("counts") or {})
    words_s = dict(summary.get("words") or {})
    summary.update({"app": APP, "kind": "analysis", "slug": slug, "version": ANALYSIS_VERSION})

    if files["vocals"] and files["instrumental"]:
        source["vocals"] = "demucs:" + DEMUCS_MODEL
    if words_info is not None:
        source["words"] = words_info["source"]
        words_s = {"source": words_info["source"], "language": words_info["language"],
                   "language_probability": round(float(words_info["language_probability"]), 3),
                   "count": int(words_info["count"]), "lines_count": int(words_info["lines"])}
        counts["words"] = int(words_info["count"])
        counts["lines"] = int(words_info["lines"])
    if beats_info is not None:
        source["beats"] = "beat_this:" + BEAT_CKPT
        counts["beats"] = int(beats_info["beats"])
        counts["downbeats"] = int(beats_info["downbeats"])
        summary["bpm"] = round(float(beats_info["bpm"]), 2)
        summary["meter"] = int(beats_info["meter"])
        summary["time_signature"] = beats_info["time_signature"]
    if env_info is not None:
        source["envelope"] = "librosa"
        counts["envelope_frames"] = int(env_info.get("frames") or 0)
        summary["tempo_librosa"] = round(float(env_info.get("tempo_librosa") or 0.0), 2)
        summary["bpm"] = round(float(env_info.get("bpm") or summary.get("bpm") or 0.0), 2)
        summary["key"] = env_info.get("key") or ""
        summary["key_note"] = env_info.get("key_note") or ""
        summary["key_mode"] = env_info.get("key_mode") or ""
        summary["key_confidence"] = float(env_info.get("key_confidence") or 0.0)
    summary["duration"] = round(duration, 3)
    summary["sample_rate"] = MIX_SR
    summary["source_sr"] = int(src_sr)
    summary["device"] = device
    summary["gpu"] = gpu
    summary["source"] = source
    summary["counts"] = counts
    summary["words"] = words_s
    summary["files"] = files
    summary["engines"] = {
        "demucs": _ver("demucs") if files["vocals"] else "",
        "torchaudio": _ver("torchaudio"),
        "faster_whisper": _ver("faster-whisper"),
        "beat_this": _ver("beat-this"),
        "librosa": _ver("librosa"),
    }
    summary["steps"] = list(planned)
    summary["error"] = ""
    summary["error_key"] = ""

    passport = {
        "duration": round(duration, 3),
        "sample_rate": MIX_SR,
        "source_sr": int(src_sr),
        "vocals_file": files["vocals"],
        "instrumental_file": files["instrumental"],
        "words_file": files["words"],
        "beats_file": files["beats"],
        "envelope_file": files["envelope"],
        "summary_file": FILE_SUMMARY,
        "bpm": float(summary.get("bpm") or 0.0),
        "tempo_librosa": float(summary.get("tempo_librosa") or 0.0),
        "meter": int(summary.get("meter") or 0),
        "time_signature": str(summary.get("time_signature") or ""),
        "key": str(summary.get("key") or ""),
        "key_note": str(summary.get("key_note") or ""),
        "key_mode": str(summary.get("key_mode") or ""),
        "key_confidence": float(summary.get("key_confidence") or 0.0),
        "words_source": str(words_s.get("source") or ""),
        "words_count": int(words_s.get("count") or 0),
        "lines_count": int(words_s.get("lines_count") or 0),
        "language": str(words_s.get("language") or ""),
        "language_probability": float(words_s.get("language_probability") or 0.0),
        "beats_count": int(counts.get("beats") or 0),
        "downbeats_count": int(counts.get("downbeats") or 0),
        "steps_requested": list(planned),
        "engine": {
            "demucs": DEMUCS_MODEL if files["vocals"] else "",
            "words": str(source.get("words") or ""),
            "beats": BEAT_CKPT if files["beats"] else "",
            "envelope": "librosa" if files["envelope"] else "",
            "device": device,
            "gpu": gpu,
        },
    }
    result = {
        "duration": round(duration, 3),
        "bpm": float(summary.get("bpm") or 0.0),
        "key": str(summary.get("key") or ""),
        "words_source": str((words_s or {}).get("source") or ""),
        "words_count": int((words_s or {}).get("count") or 0),
        "lines_count": int((words_s or {}).get("lines_count") or 0),
        "beats_count": int(counts.get("beats") or 0),
        "steps": list(planned),
    }
    return {"passport": passport, "summary": summary, "result": result}


def _finalize(slug, job, res, error_key, error_text):
    """Записать итог разбора в паспорт и analysis/analysis.json."""
    now = time.time()
    with _STATE_LOCK:
        pp = P.load_project(slug)
        if pp is None:
            return
        an = pp["analysis"]
        if error_key:
            an["status"] = "error"
            an["error_key"] = error_key
            an["error"] = error_text or ""
            an["updated"] = now
            an["finished"] = now
            an["stage"] = ""
            an["stage_progress"] = 0.0
            an["progress"] = 0.0
            try:
                P.save_project(pp)
            except Exception as e:      # pragma: no cover
                print("[Neron MV] analysis finalize (error):", e)
            return
        stale = (job.get("fingerprint") or "") != P.song_fingerprint(pp)
        an.update(res.get("passport") or {})
        an["status"] = "done"
        an["stale"] = bool(stale)
        an["stale_reason"] = "song changed" if stale else ""
        an["updated"] = now
        an["finished"] = now
        an["started"] = job.get("started") or an.get("started")
        an["fingerprint"] = job.get("fingerprint") or ""
        an["error"] = ""
        an["error_key"] = ""
        an["progress"] = 1.0
        an["stage"] = ""
        an["stage_progress"] = 0.0
        an["engine"] = dict(an.get("engine") or {})
        summary = dict(res.get("summary") or {})
        summary.update({
            "updated": now, "status": "done", "fingerprint": an["fingerprint"],
            "stale": bool(stale), "error": "", "error_key": "",
            "job": _snapshot_job(job),
        })
        try:
            P.write_json(os.path.join(_analysis_dir(slug), "analysis.json"), summary)
        except Exception as e:      # pragma: no cover
            print("[Neron MV] analysis summary write:", e)
        try:
            P.save_project(pp)
        except Exception as e:      # pragma: no cover
            print("[Neron MV] analysis finalize:", e)


def _run_job(slug, job):
    """Фоновая нить разбора: этапы → файлы → паспорт → снимок job."""
    tick, finish, fail_stage = _make_ticker(slug, job)
    error_key, error_text = "", ""
    res = None
    try:
        with _RUN_LOCK:
            res = _execute(slug, job, tick, finish, lambda: bool(job.get("cancel")))
        job["state"] = "done"
        job["finished"] = time.time()
        job["progress"] = 1.0
        job["stage"] = "done"
        job["stage_progress"] = 1.0
        job["source"] = (res.get("result") or {}).get("words_source") or ""
        job["result"] = res.get("result") or {}
    except _Cancelled:
        error_key, error_text = "analysis.cancelled", ""
    except _StepError as e:
        error_key, error_text = e.key, e.text
    except Exception as e:
        error_key, error_text = "analysis.failed", "%s: %s" % (type(e).__name__, str(e)[:400])
        print("[Neron MV] analysis job failed:\n" + traceback.format_exc())
    finally:
        if error_key:
            job["state"] = "error"
            job["error_key"] = error_key
            job["error"] = error_text or ""
            job["finished"] = time.time()
            try:
                fail_stage()
            except Exception:
                pass
            if error_key not in ("analysis.cancelled",):
                print("[Neron MV] разбор песни: %s %s" % (error_key, error_text))
        try:
            _finalize(slug, job, res, error_key, error_text)
        except Exception:       # pragma: no cover
            print("[Neron MV] analysis finalize failed:\n" + traceback.format_exc())
        try:
            _persist_job(slug, job)
        except Exception:
            pass
        with _STATE_LOCK:
            if _JOBS.get(slug) is job:
                del _JOBS[slug]
        _free_memory()


# ---------------------------------------------------------------------------
#  Запуск, ожидание, статус, отмена, сброс / start, wait, status, cancel, reset
# ---------------------------------------------------------------------------


def _norm_engine(engine):
    eng = str(engine or "auto").strip().lower()
    if eng in ("", "auto"):
        eng = "auto"
    if eng not in ENGINES_WORDS:
        raise ApiError("analysis.bad_engine", 400)
    return eng


def start_analyze(slug, force=False, steps=None, engine="auto"):
    """Запустить фоновый разбор. Возвращает state_pack (с job)."""
    pp = _load(slug)
    P.require_song_approved(pp)
    if pp["song"].get("engine") == "silent":
        return dict(state_pack(slug, pp), unchanged=True)
    eng = _norm_engine(engine)
    an_dir = _analysis_dir(slug)
    audio_rel = str((pp.get("song") or {}).get("audio_file") or "")
    if not P.existing_in_project(slug, audio_rel):
        raise GateError("gate.song_file")
    with _STATE_LOCK:
        if _JOBS:
            raise ApiError("analysis.busy", 409)
        try:
            from . import song as _song
            if getattr(_song, "_JOBS", None):
                raise ApiError("analysis.song_busy", 409)
        except ApiError:
            raise
        except Exception:
            pass
        try:
            from . import storyboard as _sb
            with _sb._STATE_LOCK:
                if _sb._JOBS:
                    raise ApiError("analysis.busy", 409)
        except ApiError:
            raise
        except Exception:
            pass
        pp = _load(slug)
        P.require_song_approved(pp)
        an = pp.get("analysis") or {}
        same_fp = bool(an.get("fingerprint")) and not P.analysis_stale(pp) and an.get("status") == "done"
        planned = _plan_steps(pp, steps, an_dir, same_fp)
        instrumental = bool((pp.get("song") or {}).get("instrumental"))
        fresh = bool(same_fp and _steps_files_ok(slug, planned, instrumental))
        if fresh and not force:
            pack = state_pack(slug, pp)
            pack["unchanged"] = True
            return pack
        groups = [k for k in ("demucs","beats") if k in planned]
        if "words" in planned and not instrumental:
            if eng != "whisper" and _lyric_lines(pp["song"].get("lyrics") or ""):
                groups.append("mms")
            if eng != "mms_fa":
                groups.append("whisper")
        setup.ensure(*groups)
        miss = _missing_deps(pp, planned, eng)
        if miss:
            raise ApiError("analysis.missing", 409, text=bi("analysis.missing") + ": " + ", ".join(miss), missing=miss)
        dev, gpu, _vram = _cuda_info()
        now = time.time()
        job = {
            "id": uuid.uuid4().hex[:12], "state": "running", "slug": slug,
            "started": now, "finished": None, "error_key": "", "error": "",
            "stage": "prepare", "stage_index": 0, "stage_progress": 0.0, "progress": 0.0,
            "steps": planned, "force": bool(force), "fingerprint": P.song_fingerprint(pp),
            "engine": eng, "device": dev, "gpu": gpu, "audio_file": audio_rel,
            "cancel": False, "source": "", "result": {},
            "stages": [{"id": s, "state": "pending", "progress": 0.0}
                       for s in (["prepare"] + planned)],
        }
        _JOBS[slug] = job
        _persist_job(slug, job, backup=True)
        with P._LOCK:
            an = pp["analysis"]
            an["status"] = "running"
            an["error"] = ""
            an["error_key"] = ""
            an["started"] = now
            an["finished"] = None
            an["job_id"] = job["id"]
            an["progress"] = 0.0
            an["stage"] = "prepare"
            an["stage_progress"] = 0.0
            an["steps_requested"] = list(planned)
            an["stale"] = False
            an["stale_reason"] = ""
            pp = P.save_project(pp)
    th = threading.Thread(target=_run_job, args=(slug, job), daemon=True, name="neron-mv-analysis")
    th.start()
    pack = state_pack(slug, pp)
    pack["job"] = _snapshot_job(job)
    pack["unchanged"] = False
    return pack


def _wait_own(slug, live):
    while True:
        with _STATE_LOCK:
            cur = _JOBS.get(slug)
        if cur is None:
            break
        if cur.get("state") != "running":
            break
        time.sleep(0.4)
    return job_status(slug)


def _wait_other_jobs(timeout=1800.0, poll=0.5):
    """Дождаться, пока не останется других тяжёлых задач (разбор/генерация песни)."""
    t0 = time.time()
    while True:
        busy = False
        with _STATE_LOCK:
            busy = any(True for _ in _JOBS.values())
        if not busy:
            try:
                from . import song as _song
                busy = bool(getattr(_song, "_JOBS", None))
            except Exception:
                busy = False
        if not busy:
            return True
        if time.time() - t0 > timeout:
            return False
        time.sleep(poll)


def run_sync(slug, force=False, steps=None, engine="auto"):
    """Синхронный разбор для ноды: запустить/дождаться и вернуть state_pack.

    Бросает GateError с ключом ошибки, если разбор не удался.
    """
    pp = _load(slug)
    P.require_song_approved(pp)
    if pp["song"].get("engine") == "silent":
        return state_pack(slug, pp)
    eng = _norm_engine(engine)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
    if live is not None:
        st = _wait_own(slug, live)
    else:
        an = pp.get("analysis") or {}
        an_dir = _analysis_dir(slug)
        same_fp = bool(an.get("fingerprint")) and not P.analysis_stale(pp) and an.get("status") == "done"
        planned = _plan_steps(pp, steps, an_dir, same_fp)
        instrumental = bool((pp.get("song") or {}).get("instrumental"))
        fresh = bool(same_fp and an.get("status") == "done" and _steps_files_ok(slug, planned, instrumental))
        if fresh and not force:
            st = state_pack(slug, pp)
        else:
            if not _wait_other_jobs():
                raise GateError("analysis.busy")
            try:
                pack = start_analyze(slug, force=force, steps=steps, engine=engine)
            except ApiError as e:
                key = e.key if e.key in MESSAGES else "analysis.failed"
                raise GateError(key, e.text)
            if pack.get("job") and pack.get("unchanged") is False:
                st = _wait_own(slug, _JOBS.get(slug) or {"state": "done"})
            else:
                st = pack
    job = st.get("job") or {}
    if job.get("state") == "error":
        key = job.get("error_key") or "analysis.failed"
        if key not in MESSAGES:
            key = "analysis.failed"
        detail = job.get("error") or ""
        msg = bi(key) + ((" — " + detail) if detail else "")
        raise GateError(key, msg)
    return st


def job_status(slug):
    """Живая задача, либо снимок job.json; «зависшую» после перезапуска — в error."""
    pp = _load(slug)
    job = None
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is not None:
            job = _snapshot_job(live)
    if job is None:
        saved = P.read_json(_job_path(slug))
        if isinstance(saved, dict):
            job = saved
            if job.get("state") in ("running", "queued"):
                job["state"] = "error"
                job["error_key"] = "analysis.interrupted"
                job["error"] = ""
                job["finished"] = job.get("finished") or time.time()
                try:
                    P.write_json(_job_path(slug), job, backup=False)
                except Exception:
                    pass
                with _STATE_LOCK:
                    cur = P.load_project(slug)
                    if cur is not None and (cur.get("analysis") or {}).get("status") == "running":
                        an = cur["analysis"]
                        an["status"] = "error"
                        an["error_key"] = "analysis.interrupted"
                        an["error"] = ""
                        an["updated"] = time.time()
                        an["finished"] = job["finished"]
                        an["stage"] = ""
                        an["stage_progress"] = 0.0
                        an["progress"] = 0.0
                        try:
                            pp = P.save_project(cur)
                        except Exception:
                            pass
                        for st in job.get("stages") or []:
                            if st.get("state") == "running":
                                st["state"] = "error"
    pack = state_pack(slug, pp, job=job)
    return pack


def cancel_analysis(slug):
    """Попросить идущий разбор остановиться (проверяется между шагами/окнами)."""
    _load(slug)
    with _STATE_LOCK:
        live = _JOBS.get(slug)
        if live is not None:
            live["cancel"] = True
            return state_pack(slug, job=_snapshot_job(live))
    return job_status(slug)


def reset_analysis(slug):
    """Сбросить разбор: удалить файлы analysis/ и вернуть паспорт к none.

    Запрещено, пока идёт разбор этого проекта.
    """
    with _STATE_LOCK:
        if _JOBS.get(slug) is not None:
            raise ApiError("analysis.busy", 409)
        pp = _load(slug)
        an_dir = os.path.join(P.project_dir(slug), "analysis")
        if os.path.isdir(an_dir):
            for name in os.listdir(an_dir):
                full = os.path.join(an_dir, name)
                if not os.path.isfile(full):
                    continue
                low = name.lower()
                if low in ("vocals.flac", "instrumental.flac", "words.json", "words.bak.json",
                           "beats.json", "beats.bak.json", "analysis.json", "analysis.bak.json",
                           "envelope.npz", "job.json", "job.bak.json"):
                    try:
                        os.remove(full)
                    except OSError:
                        pass
                elif low.endswith(".tmp") or low.endswith(".tmp.npz") or low.endswith(".tmp.flac"):
                    try:
                        os.remove(full)
                    except OSError:
                        pass
        with P._LOCK:
            pp["analysis"] = P.default_analysis_state()
            pp = P.save_project(pp)
    return state_pack(slug, pp)
