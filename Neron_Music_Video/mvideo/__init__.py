# -*- coding: utf-8 -*-
"""Ядро пакета Neron Music Video / Neron Music Video package core."""

APP = "NeronMusicVideo"
PKG_VERSION = "0.1.0"
BUS_TYPE = "NERON_CLIP"
FRAMES_TYPE = "NERON_MV_FRAMES"   # пучок кадров «лестницы»: NeronMusicFrames → NeronMusicSong.frames
STAGE_SONG = "song"
STAGE_ANALYZE = "analyze"
STAGE_STORYBOARD = "storyboard"
STAGE_SCENE = "scene"
STAGE_ASSEMBLE = "assemble"

__all__ = ["APP", "PKG_VERSION", "BUS_TYPE", "FRAMES_TYPE", "STAGE_SONG", "STAGE_ANALYZE",
           "STAGE_STORYBOARD", "STAGE_SCENE", "STAGE_ASSEMBLE"]
