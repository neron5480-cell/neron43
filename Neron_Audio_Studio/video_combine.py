import os
import re
import shutil
import tempfile
import subprocess
import numpy as np
from ._deps import sf
from .exports import publish_video
import folder_paths

from .drum_machine import SAMPLE_RATE, _num
from .mixer import _ffmpeg_exe, audio_to_stereo, _clip_len

# ----------------------------------------------------------------------------
#  Neron Video Combine - собирает и сохраняет готовое видео и показывает его
#  на самой ноде (с перемоткой).
#  Что можно подключить:
#    video  - готовое видео (например, выход video микшера, любой загрузчик видео)
#    images + fps - кадры (например, из генерации) - тогда видео собирается из них
#    audio  - звук: он ложится на видео (заменяет прежний)
#  Нужен ffmpeg (есть в ComfyUI вместе с VideoHelperSuite / imageio-ffmpeg).
# ----------------------------------------------------------------------------

FORMATS = [
    "mp4 (как есть, без перекодирования)",
    "mp4 (h264)",
    "webm (vp9)",
    "mov (h264)",
]


def _destination(prefix):
    out_root = folder_paths.get_output_directory()
    parts = [re.sub(r"[^\w\-. ]", "_", p).strip(" .") for p in str(prefix or "").replace("\\", "/").split("/")]
    parts = [p for p in parts if p and p != ".."]
    if not parts:
        parts = ["Neron_Video"]
    folder = os.path.join(out_root, "Neron_Videos", *parts[:-1])
    os.makedirs(folder, exist_ok=True)
    sub = os.path.relpath(folder, out_root).replace("\\", "/")
    return folder, parts[-1], sub


def _studio_source(prompt, unique_id):
    inputs = (prompt or {}).get(str(unique_id), {}).get("inputs", {})
    link = inputs.get("video")
    if not isinstance(link, list) or len(link) != 2:
        return False
    source = prompt.get(str(link[0]), {}).get("class_type")
    return (source, link[1]) in (("NeronMixer", 3), ("NeronArrange", 1)) and (
        "audio" not in inputs or inputs["audio"] == [link[0], 0])


def _result(path, sub):
    ui = {"neron_video": [{"filename": os.path.basename(path), "subfolder": sub, "type": "output"}]}
    return {"ui": ui, "result": (path,)}


def _to_numpy(t):
    return t.detach().cpu().numpy() if hasattr(t, "detach") else np.asarray(t)


def _video_source(video, tmp_dir):
    """Путь к файлу видео из того, что пришло по проводу (VIDEO-объект или путь)."""
    if isinstance(video, str):
        return video if os.path.isfile(video) else None
    fn = getattr(video, "get_stream_source", None)
    if callable(fn):
        try:
            src = fn()
            if isinstance(src, str) and os.path.isfile(src):
                return src
            if hasattr(src, "read"):
                p = os.path.join(tmp_dir, "in_video.mp4")
                try:
                    src.seek(0)
                except Exception:
                    pass
                with open(p, "wb") as f:
                    f.write(src.read())
                return p
        except Exception:
            pass
    for attr in ("_VideoFromFile__file", "file", "_file", "path"):
        val = getattr(video, attr, None)
        if isinstance(val, str) and os.path.isfile(val):
            return val
    save = getattr(video, "save_to", None)
    if callable(save):
        try:
            p = os.path.join(tmp_dir, "in_video.mp4")
            save(p)
            if os.path.isfile(p):
                return p
        except Exception:
            pass
    return None


def _codec_args(fmt, crf):
    if fmt.startswith("webm"):
        return "webm", ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", str(crf), "-pix_fmt", "yuv420p"], ["-c:a", "libopus", "-b:a", "160k"]
    ext = "mov" if fmt.startswith("mov") else "mp4"
    return ext, ["-c:v", "libx264", "-preset", "medium", "-crf", str(crf), "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "192k"]


PAD = "pad=ceil(iw/2)*2:ceil(ih/2)*2"


def _bus_resolve(bus, video, images, audio):
    """Универсальный вход bus: шина проекта Neron (dict, напр. NERON_CLIP из Neron Music Video).
    Явно подключённые video/images/audio важнее; шина добирает недостающее: готовый клип
    (media.final -> media.drafts), видео/кадр/звук из шины и fps."""
    fps = None
    if not isinstance(bus, dict):
        if isinstance(bus, str) and bus and os.path.isfile(bus) and video is None and images is None:
            video = bus
        return video, images, audio, fps
    try:
        if bus.get("fps") is not None and float(bus["fps"]) > 0:
            fps = float(bus["fps"])
    except (TypeError, ValueError):
        pass
    if video is None and images is None:
        media = bus.get("media") if isinstance(bus.get("media"), dict) else {}
        for key in ("final", "drafts"):
            d = media.get(key)
            if isinstance(d, dict):
                primary = str(bus.get("primary_format") or "16:9")
                order = [k for k in (primary, "16:9") if k in d] + [k for k in d if k not in (primary, "16:9")]
                for k in order:
                    p = d.get(k)
                    if isinstance(p, str) and os.path.isfile(p):
                        video = p
                        break
            if video is not None:
                break
        if video is None and bus.get("video") is not None:
            video = bus.get("video")
        if video is None and isinstance(bus.get("video_path"), str) and os.path.isfile(bus["video_path"]):
            video = bus["video_path"]
        if video is None and images is None and bus.get("image") is not None:
            images = bus.get("image")
    if audio is None and not (isinstance(video, str) and video):
        a = bus.get("audio")
        if isinstance(a, dict) and "waveform" in a:
            audio = a
    return video, images, audio, fps


class NeronAudioVideoCombine:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "filename_prefix": ("STRING", {"default": "Neron_Video"}),
                "format": (FORMATS, {"default": FORMATS[0]}),
                "quality_crf": ("INT", {"default": 18, "min": 0, "max": 51, "step": 1}),
                "fps": ("FLOAT", {"default": 24.0, "min": 1.0, "max": 120.0, "step": 0.01}),
            },
            "optional": {
                "video": ("*",),
                "images": ("IMAGE",),
                "audio": ("AUDIO",),
                "bus": ("*", {"tooltip": "Шина проекта Neron (например, NERON_CLIP из Neron Music Video): если подключена и не заданы video/images — плеер сам возьмёт готовый клип (final → draft), кадр и звук из шины. Делает плеер универсальным для всех проектов Neron. / Neron project bus: when wired and video/images are empty, the player takes the final clip (final -> draft), frame and audio from the bus."}),
            },
            "hidden": {"prompt": "PROMPT", "unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("saved_path",)
    FUNCTION = "combine"
    OUTPUT_NODE = True
    CATEGORY = "NeronAudio"

    def combine(self, filename_prefix, format, quality_crf, fps, video=None, images=None, audio=None,
                bus=None, prompt=None, unique_id=None):
        video, images, audio, bus_fps = _bus_resolve(bus, video, images, audio)
        if bus_fps and images is not None:
            fps = bus_fps
        studio = _studio_source(prompt, unique_id) and images is None
        if studio and (video is None or (isinstance(video, str) and not video)):
            return {"ui": {"neron_video": []}, "result": ("",)}
        exe = _ffmpeg_exe()
        if not exe:
            raise RuntimeError("[Neron] Video Combine: не найден ffmpeg. Установите VideoHelperSuite или imageio-ffmpeg (pip install imageio-ffmpeg) / Install VideoHelperSuite or imageio-ffmpeg to enable video export")
        crf = int(_num(quality_crf, 18, 0, 51))
        fps = float(_num(fps, 24.0, 1.0, 120.0))
        copy_mode = format.startswith("mp4 (как есть")
        ext, vargs, aargs = _codec_args("mp4 (h264)" if copy_mode else format, crf)
        folder, stem, out_sub = _destination(filename_prefix)
        with tempfile.TemporaryDirectory(prefix="neron_vc_", dir=folder) as tmp:
            out_path = os.path.join(tmp, "export." + ext)
            src = _video_source(video, tmp) if video is not None and images is None else None
            if studio and copy_mode and src and src.lower().endswith(".mp4"):
                video_dir = os.path.join(folder_paths.get_output_directory(), "Neron_Videos")
                if os.path.realpath(os.path.dirname(src)) == os.path.realpath(video_dir):
                    return _result(src, "Neron_Videos")
            wav = None
            if audio is not None:
                snd = audio_to_stereo(audio)
                if len(snd):  # пустой звук (например, пустой DJ Пульт) — видео без звука / empty audio — video without sound
                    wav = os.path.join(tmp, "audio.wav")
                    sf.write(wav, snd, SAMPLE_RATE, subtype="PCM_16")

            if images is not None and len(images) > 0:
                n = len(images)
                first = _to_numpy(images[0:1])[0]
                h, w = int(first.shape[0]), int(first.shape[1])
                cmd = [exe, "-nostdin", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", f"{fps}", "-i", "-"]
                if wav:
                    cmd += ["-i", wav]
                cmd += ["-map", "0:v:0"]
                if wav:
                    cmd += ["-map", "1:a:0"]
                cmd += ["-vf", PAD] + vargs
                if wav:
                    # длина явно = кадры / fps (apad + -shortest в ffmpeg 7 может зависнуть) / explicit length
                    cmd += aargs + ["-af", "apad", "-t", f"{n / fps:.3f}"]
                cmd += [out_path]
                proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
                try:
                    for i in range(0, n, 16):
                        chunk = _to_numpy(images[i:i + 16])[..., :3]
                        data = (np.clip(chunk, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
                        proc.stdin.write(np.ascontiguousarray(data).tobytes())
                    proc.stdin.close()
                    err = proc.stderr.read().decode("utf-8", "ignore")
                    code = proc.wait()
                finally:
                    if proc.poll() is None:
                        proc.kill()
                if code != 0 or not os.path.isfile(out_path):
                    raise RuntimeError("[Neron] Video Combine: ffmpeg не смог собрать видео / ffmpeg could not assemble the video: " + err[-400:])
            elif video is not None:
                if not src:
                    raise RuntimeError("[Neron] Video Combine: не удалось получить файл из входа video / Cannot read the video input")
                base = [exe, "-nostdin", "-y", "-v", "error", "-i", src]
                if wav:
                    base += ["-i", wav]
                base += ["-map", "0:v:0"]
                base += ["-map", "1:a:0"] if wav else ["-map", "0:a:0?"]
                # длина явно = длина видео (apad + -shortest в ffmpeg 7 зависает) / explicit length = video length
                vdur = _clip_len(src) if wav else 0.0
                a_len = ["-t", f"{vdur:.3f}"] if vdur > 0 else ["-shortest"]
                attempts = []
                if copy_mode:
                    attempts.append(["-c:v", "copy"])
                attempts.append(["-vf", PAD] + vargs)
                ok, err = False, ""
                for vc in attempts:
                    if copy_mode and vc[:2] == ["-c:v", "copy"] and not wav:
                        ta = ["-c:a", "copy"]
                    else:
                        ta = aargs + (["-af", "apad"] + a_len if wav else [])
                    r = subprocess.run(base + vc + ta + [out_path], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                    if r.returncode == 0 and os.path.isfile(out_path):
                        ok = True
                        break
                    err = r.stderr.decode("utf-8", "ignore")
                if not ok:
                    raise RuntimeError("[Neron] Video Combine: ffmpeg не смог обработать видео / ffmpeg could not process the video: " + err[-400:])
            else:
                raise RuntimeError("[Neron] Video Combine: подключите video (готовое видео) или images (кадры) / Connect video (a clip) or images (frames)")

            name = publish_video(out_path, folder, stem, "." + ext)
        return _result(os.path.join(folder, name), out_sub)


NODE_CLASS_MAPPINGS = {"NeronAudioVideoCombine": NeronAudioVideoCombine}
NODE_DISPLAY_NAME_MAPPINGS = {"NeronAudioVideoCombine": "Neron Video Combine"}
