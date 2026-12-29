"""Audio continuation: ACE's 5 Hz language model predicts codes after the actual mixer audio."""
import json
import math
import secrets

import numpy as np
import torch
from aiohttp import web
from server import PromptServer

from . import xl_models
from .drum_machine import SAMPLE_RATE
from .mixer import _render_from_request


def continue_graph(mix, bpm, bars, seed):
    return {**xl_models.loaders(xl_models.models()),
        "4": {"class_type": "NeronAudioContinue", "inputs": {
            "model": ["1", 0], "clip": ["2", 0], "vae": ["3", 0],
            "mix_json": json.dumps(mix, ensure_ascii=False), "bpm": bpm, "bars": bars, "seed": seed}},
        "8": {"class_type": "SaveAudioAdvanced", "inputs": {
            "audio": ["4", 0], "filename_prefix": "audio/Neron_Continue", "format": "flac"}}}


@PromptServer.instance.routes.post("/neron_audio/continue")
async def prepare(request):
    try:
        data = await request.json()
        mix = data["mix"]
        if not (mix.get("channels") or mix.get("videos")):
            raise ValueError("Добавьте звук на Пульт / Add audio to the mixer")
        bpm = max(40, min(300, int(data["bpm"])))
        bars = int(data.get("bars", 8))
        if bars not in (4, 8, 16):
            raise ValueError("4, 8 или 16 тактов / 4, 8 or 16 bars")
        from . import model_setup
        st = model_setup.ensure(xl=True)
        if st in ("started", "running"):
            return web.json_response({"ok": False, "code": "downloading", "pending": "xl",
                                      "job": dict(model_setup.state)}, status=202)
        if st == "failed":
            return web.json_response({"ok": False, "code": "download_error",
                                      "error": "Не удалось скачать модель XL: " + str(model_setup.state.get("error") or "?")}, status=503)
        graph = continue_graph(mix, bpm, bars, secrets.randbits(48))
        return web.json_response({"ok": True, "prompt": graph})
    except (KeyError, TypeError, ValueError) as exc:
        return web.json_response({"ok": False, "error": str(exc)}, status=400)


def prefix_codes(wave, model, vae):
    import comfy.audio
    import comfy.model_management as mm
    # Align the END to a token boundary, padding only the beginning.
    audio = wave[:, :, -24 * SAMPLE_RATE:]
    if audio.abs().max().item() < 1e-5:
        raise ValueError("В конце микса тишина. Проверьте M и S. / Silent mix. Check mute and solo.")
    rate = getattr(vae, "audio_sample_rate", 48000)
    audio = comfy.audio.resample(audio, SAMPLE_RATE, rate)
    block = rate // 5
    audio = torch.nn.functional.pad(audio, ((-audio.shape[-1]) % block, 0))
    latent = vae.encode(audio.movedim(1, -1))
    mm.load_models_gpu([model])
    tokenizer = model.get_model_object("diffusion_model").tokenizer
    x = latent.movedim(1, -1).to(device=model.load_device, dtype=model.model_dtype())
    # A bfloat16 sum loses low bits of the 0..63999 FSQ index. Perform only
    # the final scalar quantization in float32, keeping ACE projections native.
    pool = tokenizer.pool_window_size
    x = torch.nn.functional.pad(x, (0, 0, (-x.shape[1]) % pool, 0))
    grouped = x.reshape(1, -1, pool, x.shape[-1])
    pooled = tokenizer.attention_pooler(tokenizer.audio_acoustic_proj(grouped))
    q = tokenizer.quantizer
    projected = q.project_in(pooled).float()
    clamp = q.soft_clamp_input_value.to(projected)
    _, ids = q.layers[0](torch.tanh(projected / clamp) * clamp)
    codes = ids.reshape(-1).long().tolist()
    if not codes or min(codes) < 0 or max(codes) >= 64000:
        raise ValueError("Несовместимый аудиокодек / Incompatible audio tokenizer")
    return codes, x.movedim(1, -1).float().cpu()


def predict(clip, prefix, bpm, seconds, seed):
    # ComfyUI's ACE15 tokenizer exposes the two LM prompts as weighted token lists.
    # 151669 is the first audio token in the ACE15 Qwen vocabulary.
    count = math.ceil(seconds * 5) + 2
    tokens = clip.tokenize("A continuous performance, same instruments, tone, tempo and acoustic space, "
                           "the next phrase develops the preceding motif with subtle variations.",
                           lyrics="", seed=seed, language="unknown",
                           duration=(len(prefix) + count) / 5,
                           generate_audio_codes=True, cfg_scale=1.0, temperature=0.72, top_p=0.88,
                           **({"bpm":bpm} if bpm else {}))
    tokens["lm_prompt"][0].extend((151669 + code, 1.0) for code in prefix)
    tokens["lm_metadata"].update(min_tokens=count, max_tokens=count)
    cond = clip.encode_from_tokens_scheduled(tokens)
    for _, meta in cond:
        tail = meta["audio_codes"][0]
        if len(tail) != count:
            raise RuntimeError("Модель прервала продолжение / Incomplete audio codes")
        meta["audio_codes"] = [prefix + tail]
    return cond, (len(prefix) + count) * 5


def conditioned_model(model, reference):
    # ACE15's native reference_audio_timbre_latents path disables predicted
    # audio_codes (cover mode). Supply the reference alongside the LM codes.
    patched = model.clone()
    previous = patched.model_options.get("model_function_wrapper")

    def with_reference(fn, args):
        cond = args["c"]
        if "audio_codes" not in cond or "refer_audio" not in cond:
            raise RuntimeError("Обновите ComfyUI для ACE-Step 1.5 / Update ComfyUI for ACE-Step 1.5")
        ref = reference.to(cond["refer_audio"]).expand(args["input"].shape[0], -1, -1)
        params = {**cond, "refer_audio": ref}
        if previous:
            return previous(fn, {**args, "c": params})
        return fn(args["input"], args["timestep"], **params)

    patched.set_model_unet_function_wrapper(with_reference)
    return patched


def join(wave, tail):
    # Keep every source sample. Smooth only the new audio at the seam and at the end.
    length = min(SAMPLE_RATE * 2, wave.shape[-1], tail.shape[-1])
    level = wave[..., -length:].square().mean().sqrt()
    rms = tail[..., :length].square().mean().sqrt()
    if not torch.isfinite(tail).all() or rms < 1e-6:
        raise RuntimeError("Не удалось получить звук / Generated audio was silent")
    tail = tail * (level / rms).clamp(0.25, 3.0)
    tail /= (tail.abs().max() / 0.989).clamp(min=1.0)
    n = min(220, tail.shape[-1])
    tail[..., :n] = torch.lerp(wave[..., -1:], tail[..., :n], torch.linspace(0, 1, n))
    tail[..., -n:] *= torch.linspace(1, 0, n)
    return torch.cat((wave, tail), dim=-1)


class NeronAudioContinue:
    CATEGORY = "_for_testing"
    DESCRIPTION = "Служебная нода кнопки «Продолжить» на Пульте / Internal mixer continuation job"
    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "extend"

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"model": ("MODEL",), "clip": ("CLIP",), "vae": ("VAE",),
                "mix_json": ("STRING", {"default": "{}"}), "bpm": ("INT", {"min": 40, "max": 300}),
                "bars": ("INT", {"min": 4, "max": 16}), "seed": ("INT", {"min": 0, "max": 2**48-1})}}

    def extend(self, model, clip, vae, mix_json, bpm, bars, seed):
        import nodes
        import comfy.audio
        from comfy_extras.nodes_audio import vae_decode_audio
        request = json.loads(mix_json)
        mix = _render_from_request(request)
        wave = torch.from_numpy(np.ascontiguousarray(mix.T)).float().unsqueeze(0)
        seconds = bars * 240 / bpm
        prefix, reference = prefix_codes(wave, model, vae)
        channels = request.get("channels", [])
        solo = any(c.get("solo") for c in channels)
        tempos = {c["src"]["bpm"] for c in channels if not c.get("mute") and
                  (not solo or c.get("solo")) and c.get("src", {}).get("bpm")}
        tempo = next(iter(tempos)) if len(tempos) == 1 else None
        pos, frames = predict(clip, prefix, tempo, seconds, seed)
        neg = [[torch.zeros_like(x), dict(meta)] for x, meta in pos]
        # Keep the preceding performance in the denoising context at every step.
        # Start from a noisy acoustic sketch of the preceding phrase instead of
        # white noise. The LM still predicts new codes for the entire extension.
        context = reference.shape[-1]
        period = min(context, round(wave.shape[-1] * 25 / SAMPLE_RATE))
        if wave.shape[-1] > 24 * SAMPLE_RATE and tempo:
            period = min(context, round(4 * 240 * 25 / max(40, float(tempo))))
        period = max(1, period)
        positions = torch.arange(frames-context) % period
        sketch = reference[..., -period:].index_select(-1, positions)
        samples = torch.cat((reference, sketch), dim=-1)
        mask = torch.ones((1, 1, frames))
        mask[..., :reference.shape[-1]] = 0
        latent = {"samples": samples, "noise_mask": mask, "type": "audio"}
        sampled, = nodes.common_ksampler(conditioned_model(model, reference), seed, 30, 3.0, "euler", "simple", pos, neg, latent, denoise=0.32)
        decoded = vae_decode_audio(vae, sampled)
        out = comfy.audio.resample(decoded["waveform"].cpu().float(), decoded["sample_rate"], SAMPLE_RATE)
        start = len(prefix) * (SAMPLE_RATE // 5)
        tail = out[..., start:start + round(seconds * SAMPLE_RATE)]
        return ({"waveform": join(wave, tail), "sample_rate": SAMPLE_RATE},)
