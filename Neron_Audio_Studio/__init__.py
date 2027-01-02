# Neron ComfyUI Nodes — Copyright (c) 2026 Roman (neron43 / neron5480-cell)
# Licensed under the Neron ComfyUI Nodes — Non-Commercial License (see LICENSE).
# Original repository: https://github.com/neron5480-cell/neron43/tree/main/Neron_Audio_Studio
from .drum_machine import NODE_CLASS_MAPPINGS as DM_CLASS, NODE_DISPLAY_NAME_MAPPINGS as DM_NAMES
from .piano_roll import NODE_CLASS_MAPPINGS as PR_CLASS, NODE_DISPLAY_NAME_MAPPINGS as PR_NAMES
from .mixer import NODE_CLASS_MAPPINGS as MX_CLASS, NODE_DISPLAY_NAME_MAPPINGS as MX_NAMES
from .audio_loader import NODE_CLASS_MAPPINGS as AL_CLASS, NODE_DISPLAY_NAME_MAPPINGS as AL_NAMES
from .video_combine import NODE_CLASS_MAPPINGS as VC_CLASS, NODE_DISPLAY_NAME_MAPPINGS as VC_NAMES
from .dancer_clip import NODE_CLASS_MAPPINGS as DC_CLASS, NODE_DISPLAY_NAME_MAPPINGS as DC_NAMES
from .arrange import NODE_CLASS_MAPPINGS as AR_CLASS, NODE_DISPLAY_NAME_MAPPINGS as AR_NAMES
from .cubes import NODE_CLASS_MAPPINGS as CU_CLASS, NODE_DISPLAY_NAME_MAPPINGS as CU_NAMES
from .sampler import NODE_CLASS_MAPPINGS as SA_CLASS, NODE_DISPLAY_NAME_MAPPINGS as SA_NAMES
from .music import NODE_CLASS_MAPPINGS as MU_CLASS, NODE_DISPLAY_NAME_MAPPINGS as MU_NAMES
from .vsampler import NODE_CLASS_MAPPINGS as VS_CLASS, NODE_DISPLAY_NAME_MAPPINGS as VS_NAMES
from .studio import NODE_CLASS_MAPPINGS as ST_CLASS, NODE_DISPLAY_NAME_MAPPINGS as ST_NAMES
from .theme import NODE_CLASS_MAPPINGS as TH_CLASS, NODE_DISPLAY_NAME_MAPPINGS as TH_NAMES
from .theme_studio import NODE_CLASS_MAPPINGS as TS_CLASS, NODE_DISPLAY_NAME_MAPPINGS as TS_NAMES
from .dj_pult import NODE_CLASS_MAPPINGS as DJ_CLASS, NODE_DISPLAY_NAME_MAPPINGS as DJ_NAMES
from .song import NODE_CLASS_MAPPINGS as SG_CLASS, NODE_DISPLAY_NAME_MAPPINGS as SG_NAMES
from .continue_mix import NeronAudioContinue
from . import projects  # noqa: F401  (регистрирует сохранение и открытие проектов)
from . import model_setup
model_setup.ensure_deps_async()  # soundfile / imageio-ffmpeg: поставить самим, если их нет

NODE_CLASS_MAPPINGS = {**DM_CLASS, **PR_CLASS, **MX_CLASS, **AL_CLASS, **VC_CLASS, **DC_CLASS, **AR_CLASS, **CU_CLASS, **SA_CLASS, **MU_CLASS, **VS_CLASS, **ST_CLASS, **TH_CLASS, **TS_CLASS, **DJ_CLASS, **SG_CLASS}
NODE_DISPLAY_NAME_MAPPINGS = {**DM_NAMES, **PR_NAMES, **MX_NAMES, **AL_NAMES, **VC_NAMES, **DC_NAMES, **AR_NAMES, **CU_NAMES, **SA_NAMES, **MU_NAMES, **VS_NAMES, **ST_NAMES, **TH_NAMES, **TS_NAMES, **DJ_NAMES, **SG_NAMES}

NODE_CLASS_MAPPINGS["NeronAudioContinue"] = NeronAudioContinue
NODE_DISPLAY_NAME_MAPPINGS["NeronAudioContinue"] = "Neron Audio · Продолжение / Continuation (API)"
WEB_DIRECTORY = "./web"
__all__ = ['NODE_CLASS_MAPPINGS', 'NODE_DISPLAY_NAME_MAPPINGS', 'WEB_DIRECTORY']
