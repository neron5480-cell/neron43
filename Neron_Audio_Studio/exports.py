import os
import tempfile
from threading import Lock

from ._deps import sf


_publish_lock = Lock()


def same_file_data(first, second):
    if not os.path.isfile(second) or os.path.getsize(first) != os.path.getsize(second):
        return False
    with open(first, "rb") as a, open(second, "rb") as b:
        while chunk := a.read(1024 * 1024):
            if chunk != b.read(len(chunk)):
                return False
    return True


def write_wav(path, samples, rate):
    """Keep the existing file and timestamp when Queue repeats a manual save."""
    with tempfile.TemporaryDirectory(dir=os.path.dirname(path)) as tmp:
        staged = os.path.join(tmp, "mix.wav")
        sf.write(staged, samples, rate, subtype="PCM_16")
        with _publish_lock:
            if not same_file_data(staged, path):
                os.replace(staged, path)


def publish_video(staged, folder, stem, suffix):
    with _publish_lock:
        number = 1
        for name in os.listdir(folder):
            root, ext = os.path.splitext(name)
            prefix, _, digits = root.rpartition("_")
            if prefix != stem or not digits.isdecimal():
                continue
            number = max(number, int(digits) + 1)
            if ext == suffix and same_file_data(staged, os.path.join(folder, name)):
                return name
        name = f"{stem}_{number:05d}{suffix}"
        os.replace(staged, os.path.join(folder, name))
        return name
