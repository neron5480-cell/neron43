"""ComfyUI runs this before discovering custom nodes. Never install model weights here."""
import importlib.util
from importlib import metadata
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
PACKAGES = {
    "neron-h3-full-pipeline": ("neron-h3-full-pipeline", "neron_h3_full_pipeline"),
    "neron-image": ("neron-image", "comfyui-neronimage"),
    "Neron_H3_Cinema": ("neron_h3_cinema", "neron-h3-cinema"),
    "Neron_H3_Fast": ("neron_h3_fast", "neron-h3-fast"),
}


def companions(root):
    bundle = root / "engines.zip"
    if not bundle.is_file():
        return
    installed = {p.name.lower().removesuffix(".disabled") for p in root.parent.iterdir()}
    with zipfile.ZipFile(bundle) as archive:
        for name, aliases in PACKAGES.items():
            if installed.intersection(aliases):
                continue
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                for entry in archive.infolist():
                    if not entry.filename.startswith(name+"/"):
                        continue
                    path = (Path(tmp)/entry.filename).resolve()
                    if not path.is_relative_to(Path(tmp).resolve()/name):
                        raise RuntimeError("Invalid component path")
                    archive.extract(entry, tmp)
                package = Path(tmp)/name
                if not (package/"__init__.py").is_file():
                    raise RuntimeError("Incomplete component: "+name)
                package.rename(root.parent/name)
                print("[Neron MV] +", name)


def pip_install(args):
    if os.environ.get("NERON_MV_OFFLINE") == "1":
        raise RuntimeError("Офлайн: отсутствуют зависимости " + str(args))
    if importlib.util.find_spec("pip"):
        cmd = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check"]
    elif importlib.util.find_spec("uv"):
        cmd = [sys.executable, "-m", "uv", "pip", "install", "--python", sys.executable]
    elif shutil.which("uv"):
        cmd = ["uv", "pip", "install", "--python", sys.executable]
    else:
        subprocess.run([sys.executable, "-m", "ensurepip"], check=True)
        cmd = [sys.executable, "-m", "pip", "install"]
    subprocess.run(cmd + args, check=True, timeout=1800)
    importlib.invalidate_caches()


def dependencies():
    from packaging.requirements import Requirement
    missing = []
    for line in (ROOT/"requirements.txt").read_text("utf8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        req = Requirement(line)
        try:
            if req.specifier.contains(metadata.version(req.name), prereleases=True):
                continue
        except metadata.PackageNotFoundError:
            pass
        missing.append(line)
    if not importlib.util.find_spec("cv2"):
        missing.append("opencv-python-headless>=4.8")
    if os.name == "nt":
        import torch
        if torch.version.cuda and torch.version.cuda.startswith("13."):
            try:
                metadata.version("nvidia-cublas-cu12")
            except metadata.PackageNotFoundError:
                if not (Path(torch.__file__).parent/"lib/cublas64_12.dll").is_file():
                    try:
                        pip_install(["nvidia-cublas-cu12"])
                    except Exception as exc:
                        print("[Neron MV] Whisper CPU:", exc)
    if not importlib.util.find_spec("torchaudio"):
        import torch
        backend = "cu" + torch.version.cuda.replace(".", "") if torch.version.cuda else "cpu"
        pip_install(["--no-deps", "--index-url", "https://download.pytorch.org/whl/"+backend,
                     "torchaudio=="+torch.__version__.split("+")[0]])
    if missing:
        # Preserve the existing ComfyUI numerical and GPU stack.
        with tempfile.TemporaryDirectory() as tmp:
            constraints = Path(tmp)/"constraints.txt"
            pins = []
            for name in ("torch","torchaudio","torchvision","numpy"):
                try:
                    pins.append(name+"=="+metadata.version(name))
                except metadata.PackageNotFoundError:
                    pass
            constraints.write_text("\n".join(pins), "utf8")
            pip_install(["-c", str(constraints), *missing])
    import imageio_ffmpeg
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-version"], check=True, capture_output=True, timeout=15)
    target = Path(sys.prefix)/"neron_mv_eval"
    if not (target/"mediapipe/__init__.py").exists() and not importlib.util.find_spec("mediapipe"):
        try:
            with tempfile.TemporaryDirectory(dir=sys.prefix) as tmp:
                dest = Path(tmp)/"eval"
                pip_install(["--target", str(dest), "--only-binary=:all:", "mediapipe==1.5.0"])
                if target.exists():
                    shutil.copytree(dest, target, dirs_exist_ok=True)
                else:
                    dest.rename(target)
        except Exception as exc:
            print("[Neron MV] Проверка пауз недоступна:", exc)


companions(ROOT)
dependencies()
