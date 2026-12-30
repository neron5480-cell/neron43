"""Per-run crash recovery for long Swap clips. No pickle or workflow-supplied paths."""
import hashlib
import json
import logging
import os
from pathlib import Path
import shutil

from safetensors.torch import load_file, save_file
from safetensors import SafetensorError

log = logging.getLogger("Neron.H3.Swap")


def fingerprint(*tensors):
    digest = hashlib.sha256()
    for tensor in tensors:
        if tensor is not None:
            blob = tensor.detach().cpu().contiguous().numpy()
            digest.update(str((blob.shape, blob.dtype)).encode())
            digest.update(blob)
    return digest.hexdigest()


def file_digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class SavedSegments:
    def __init__(self, folder, settings, photo, seed, fresh=False):
        key = json.dumps([1, settings, fingerprint(photo)], sort_keys=True).encode()
        self.path = Path(folder) / hashlib.sha256(key).hexdigest()
        self.path.mkdir(parents=True, exist_ok=True)
        self.manifest = self.path / "progress.json"
        self.seed = int(seed)
        self.entries = {}
        if not fresh and self.manifest.exists():
            try:
                info = json.loads(self.manifest.read_text(encoding="utf8"))
                if isinstance(info["parts"], dict) and info["parts"]:
                    self.seed = int(info["seed"])
                    self.entries = info["parts"]
            except (OSError, ValueError, TypeError, KeyError):
                log.warning("Swap: повреждён журнал блоков, начинаю заново")

    def read(self, index, source):
        entry = self.entries.get(str(index))
        if not isinstance(entry, dict) or entry.get("source") != source:
            return None
        path = self.path / f"{index}.safetensors"
        try:
            if file_digest(path) != entry["checksum"]:
                raise ValueError("checksum")
            data = load_file(str(path), device="cpu")
            audio = None
            if "waveform" in data:
                audio = {"waveform": data["waveform"], "sample_rate": int(entry["rate"])}
            return data["frames"], audio, data.get("mask"), [f"Блок {index+1} восстановлен, сид {self.seed}"]
        except (OSError, ValueError, KeyError, SafetensorError) as exc:
            log.warning("Swap: блок %d повреждён, пересчитываю: %s", index+1, exc)
            return None

    def write(self, index, source, frames, audio, mask):
        data = {"frames": frames.contiguous()}
        if not index:
            data["mask"] = mask.contiguous().clone()
        if audio is not None:
            data["waveform"] = audio["waveform"].contiguous()
        size = sum(t.numel()*t.element_size() for t in data.values())
        if shutil.disk_usage(self.path).free < size + 2 * 1024**3:
            raise OSError("мало места на диске для сохранения блока")
        tmp = self.path / "part.tmp"
        try:
            save_file(data, str(tmp))
            with tmp.open("rb+") as f:
                os.fsync(f.fileno())
            checksum = file_digest(tmp)
            os.replace(tmp, self.path / f"{index}.safetensors")
            self.entries[str(index)] = {"source": source, "checksum": checksum,
                                        "rate": int(audio["sample_rate"]) if audio else None}
            with tmp.open("w", encoding="utf8") as f:
                json.dump({"seed": self.seed, "parts": self.entries}, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.manifest)
        finally:
            tmp.unlink(missing_ok=True)

    def finish(self):
        # Do not remove a directory recursively: only our own numbered files.
        for path in self.path.glob("*.safetensors"):
            if path.stem.isdecimal():
                path.unlink(missing_ok=True)
        self.manifest.unlink(missing_ok=True)
        self.path.rmdir()
