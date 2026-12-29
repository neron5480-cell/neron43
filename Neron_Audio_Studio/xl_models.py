"""ACE-Step 1.5 XL SFT, native ComfyUI split weights."""
from pathlib import Path
import re

ROOT = "https://huggingface.co/Comfy-Org/ACE-Step-1.5/resolve/371bb1680f8c88d8c1083f6ffb6330d3d55bff76/split_files/"
WEIGHTS = {
    "dit": ("diffusion_models", "acestep_v1.5_xl_sft_bf16.safetensors", 9974719930, "3c05ae268353b3540fb1fd7db4fd77ffbda9802ec641b624e15648e030ecf3ce"),
    "text": ("text_encoders", "qwen_0.6b_ace15.safetensors", 1191588248, "fd4590c82153b8ddb67e15a2e7aaa8afa8b83a858c8a9b82a4831063156aa7a7"),
    "lm": ("text_encoders", "qwen_1.7b_ace15.safetensors", 3708523360, "ed63e9247d1f55f3ace04fa11e95b085fc82d459c82c5626f0b2e37b91ebd710"),
    "vae": ("vae", "ace_1.5_vae.safetensors", 337431732, "6de92e3a862acd287e08b024ac90f0783a8635451b728721a33ff03565bcb2bb"),
}
FILES = {name: (ROOT + folder + "/" + name, size, digest)
         for folder, name, size, digest in WEIGHTS.values()}


def models():
    import folder_paths
    found = {}
    for role, (folder, name, size, _) in WEIGHTS.items():
        for entry in folder_paths.get_filename_list(folder):
            if Path(entry).name == name:
                path = folder_paths.get_full_path(folder, entry)
                if path and Path(path).stat().st_size == size:
                    found[role] = entry
                    break
    return found


def info():
    found = models()
    missing = [v for k, v in WEIGHTS.items() if k not in found]
    return {"ready": not missing, "model": found.get("dit", ""), "missing": [v[1] for v in missing],
            "size_gb": round(sum(v[2] for v in missing) / 1e9, 2)}


def loaders(found):
    if not WEIGHTS.keys() <= found.keys():
        raise ValueError("Выберите «Качество» → «Модели» в Генераторе песен / Select Quality → Models in Song Generator")
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": found["dit"], "weight_dtype": "default"}},
        "2": {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": found["text"], "clip_name2": found["lm"], "type": "ace", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": found["vae"]}},
    }


def song_graph(found, caption, lyrics, duration, seed, language, prefix):
    bpm = re.search(r"\b(\d{2,3})\s*bpm\b", caption, re.I)
    meter = re.search(r"\b([2346])/[48]\b", caption)
    key = re.search(r"\b([A-G][#b]?)\s+(minor|major)\b", caption, re.I)
    keyscale = key[1].capitalize() + " " + key[2].lower() if key else "C major"
    if keyscale.split()[0] in ("Cb", "B#", "E#", "Fb"):
        keyscale = "C major"
    return {**loaders(found),
        "4": {"class_type": "TextEncodeAceStepAudio1.5", "inputs": {
            "clip": ["2", 0], "tags": caption, "lyrics": lyrics or "[Instrumental]", "seed": seed,
            "bpm": min(300, max(10, int(bpm[1]))) if bpm else 100, "duration": duration,
            "timesignature": meter[1] if meter else "4", "language": language if lyrics else "unknown",
            "keyscale": keyscale, "generate_audio_codes": True, "cfg_scale": 2.0,
            "temperature": 0.85, "top_p": 0.9, "top_k": 0, "min_p": 0.0}},
        "5": {"class_type": "EmptyAceStep1.5LatentAudio", "inputs": {"seconds": duration, "batch_size": 1}},
        "6": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["4", 0]}},
        "7": {"class_type": "KSampler", "inputs": {
            "model": ["1", 0], "seed": seed, "steps": 50, "cfg": 7.0, "sampler_name": "euler",
            "scheduler": "simple", "positive": ["4", 0], "negative": ["6", 0],
            "latent_image": ["5", 0], "denoise": 1.0}},
        "9": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}},
        "10": {"class_type": "AudioAdjustVolume", "inputs": {"audio": ["9", 0], "volume": -6}},
        "8": {"class_type": "SaveAudioAdvanced", "inputs": {"audio": ["10", 0], "filename_prefix": prefix, "format": "flac"}},
    }
