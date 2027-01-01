# -*- coding: utf-8 -*-
"""HTTP-роуты Neron Music Video / HTTP routes for Neron Music Video.

RU: Все роуты — под префиксом /neron_mv. Базовые (веха M0):
      GET  /neron_mv/health          — версия, корень проектов, форматы
      GET  /neron_mv/projects        — список проектов (свежие сверху)
      GET  /neron_mv/project         — паспорт: ?slug=… или ?name=…
      POST /neron_mv/project/new     — создать проект {name}
      POST /neron_mv/project/meta    — переименовать {slug, title?, artist?}
      POST /neron_mv/project/brief   — бриф {slug, raw?, what_song?, how_sounds?, what_clip?}
      GET  /neron_mv/file            — файл внутри папки проекта ?slug=…&rel=…
    Ответы: {"ok": true, ...} либо {"ok": false, "error": "RU / EN", "error_key": "…"}.
    Роуты этапов (песня, разбор, раскадровка, сцены, сборка) добавляются сюда же
    в вехах M1–M5 с тем же префиксом.

EN: All routes live under /neron_mv. M0 ships health, project list/get/new,
    meta/brief updates and a safe file server for files inside a project folder.
    Stage routes (song, analysis, storyboard, scenes, assembly) are added here
    in M1–M5 with the same prefix and response shape.
"""

import asyncio
import functools
import logging
import os
import traceback

from aiohttp import web
from server import PromptServer

from . import APP, BUS_TYPE, PKG_VERSION
from . import analysis as A
from . import assemble as AS
from . import monitor as MON
from . import passport as P
from . import scene as SC
from . import song as S
from . import storyboard as SB
from . import setup
from .formats import formats_public
from .i18n import MESSAGES, ApiError, bi

log = logging.getLogger("Neron.MusicVideo")

_registered = False


def _ok(**data):
    out = {"ok": True}
    out.update(data)
    return web.json_response(out)


def _fail(key, status=400, text=None, **extra):
    """Ошибка с ключом (для перевода в UI) и двуязычным текстом."""
    body = {"ok": False, "error": text or bi(key), "error_key": key}
    body.update(extra)
    return web.json_response(body, status=status)


async def _body(request):
    try:
        data = await request.json()
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


# ---------------------------------------------------------------------------
#  health / projects
# ---------------------------------------------------------------------------


async def mv_health(request):
    return _ok(
        app=APP,
        version=PKG_VERSION,
        bus_type=BUS_TYPE,
        root=P.output_root(),
        formats=formats_public(),
        error_keys=sorted(MESSAGES.keys()),
    )


async def mv_monitor(request):
    """Сводка для ноды «Монитор процессов»: проект, этапы, активные задачи."""
    slug = str(request.query.get("slug") or "").strip().lower()
    graph_only = str(request.query.get("graph_only") or "").strip().lower() in ("1", "true", "yes")
    try:
        data = await _run(MON.collect, slug or None, graph_only)
        data = {k: v for k, v in (data or {}).items() if k != "ok"}
        return _ok(**data)
    except Exception as e:  # pragma: no cover
        log.error("monitor failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)


async def mv_monitor_log(request):
    """Последние строки системного лога ComfyUI для кнопки «Прочитать лог» в мониторе."""
    lines = request.query.get("lines") or 300
    try:
        data = await _run(MON.log_tail, lines)
        return _ok(**(data or {}))
    except Exception as e:  # pragma: no cover
        log.error("monitor log failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)



async def mv_projects(request):
    try:
        return _ok(projects=P.list_projects(), root=P.output_root())
    except Exception as e:  # pragma: no cover
        log.error("projects list failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)


async def mv_project_get(request):
    q = request.query
    text = (q.get("slug") or q.get("name") or "").strip()
    if not text:
        return _fail("bad_request", 400)
    try:
        pp = P.find_project(text)
    except Exception as e:  # pragma: no cover
        log.error("project get failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)
    if pp is None:
        return _fail("project_not_found", 404, text=bi("project_not_found") + ": " + text)
    return _ok(slug=pp["slug"], project=pp, summary=P.project_summary(pp))


async def mv_project_new(request):
    body = await _body(request)
    name = str(body.get("name") or "").strip()
    title = body.get("title")
    if not name:
        return _fail("bad_name", 400)
    try:
        pp = P.create_project(name[:P.MAX_NAME], title=title)
    except ValueError as e:
        return _fail("bad_name", 400, text=str(e))
    except Exception as e:  # pragma: no cover
        log.error("project new failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)
    return _ok(slug=pp["slug"], project=pp, summary=P.project_summary(pp))


async def mv_project_meta(request):
    body = await _body(request)
    slug = str(body.get("slug") or "").strip()
    if not slug:
        return _fail("bad_request", 400)
    try:
        pp = P.update_meta(slug, title=body.get("title"), artist=body.get("artist"))
    except ValueError as e:
        return _fail("project_not_found", 404 if "не найден" in str(e) or "not found" in str(e).lower() else 400, text=str(e))
    except Exception as e:  # pragma: no cover
        log.error("project meta failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)
    return _ok(slug=pp["slug"], project=pp, summary=P.project_summary(pp))


async def mv_project_brief(request):
    body = await _body(request)
    slug = str(body.get("slug") or "").strip()
    if not slug:
        return _fail("bad_request", 400)
    try:
        pp = P.update_brief(
            slug,
            raw=body.get("raw"),
            what_song=body.get("what_song"),
            how_sounds=body.get("how_sounds"),
            what_clip=body.get("what_clip"),
            ref_desc=body.get("ref_desc"),
            motion_mode=body.get("motion_mode"),
            motion=body.get("motion"),
        )
    except ApiError as e:
        return _api_fail(e)
    except ValueError as e:
        return _fail("project_not_found", 404, text=str(e))
    except Exception as e:  # pragma: no cover
        log.error("project brief failed: %s\n%s", e, traceback.format_exc())
        return _fail("internal", 500)
    return _ok(slug=pp["slug"], project=pp, summary=P.project_summary(pp))


# ---------------------------------------------------------------------------
#  песня (M1) / song stage
# ---------------------------------------------------------------------------


async def mv_setup_status(request):
    return _ok(download=setup.status())


def _api_fail(e):
    """Исключение этапа → JSON-ошибка с ключом перевода."""
    if isinstance(e, ApiError):
        return _fail(e.key, e.status, text=e.text, **e.extra)
    if isinstance(e, P.GateError):
        return _fail(getattr(e, "key", "internal"), 409, text=str(e))
    if isinstance(e, FileNotFoundError):
        return _fail("file_not_found", 404, text=str(e) or None)
    if isinstance(e, ValueError):
        return _fail("bad_request", 400, text=str(e) or None)
    if isinstance(e, setup.SetupError):
        return _fail("setup.failed", 503, text=str(e))
    log.error("song route failed: %s\n%s", e, traceback.format_exc())
    return _fail("internal", 500)


async def _run(fn, *args, **kwargs):
    """Синхронную работу этапа (LLM, файлы) — в пул потоков, чтобы не держать сервер."""
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, functools.partial(fn, *args, **kwargs))


def _slug_of(body, request=None):
    if body is not None:
        return str(body.get("slug") or "").strip().lower()
    if request is not None:
        return str(request.query.get("slug") or "").strip().lower()
    return ""


async def mv_song_info(request):
    try:
        return _ok(**(await _run(S.info)))
    except Exception as e:  # pragma: no cover
        return _api_fail(e)


async def mv_song_state(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(S.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_split(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        pp, source, note = await _run(S.split_brief_sync, slug, bool(body.get("force", True)))
        pack = S.state_pack(slug, pp)
        pack.update({"source": source, "note": note})
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_song_text(request):
    body = await _body(request)
    slug = _slug_of(body)
    vl = body.get("vocal_language")
    vl = vl if vl in (None, "auto", "ru", "en") else None
    inst = body.get("instrumental")
    inst = None if inst is None else bool(inst)
    try:
        pack = await _run(S.write_lyrics_sync, slug, vocal_language=vl, instrumental=inst)
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_song_sound(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(S.write_sound_sync, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_draft(request):
    body = await _body(request)
    slug = _slug_of(body)
    kw = {}
    for key in ("title", "caption", "lyrics"):
        if body.get(key) is not None:
            kw[key] = body.get(key)
    if body.get("instrumental") is not None:
        kw["instrumental"] = bool(body.get("instrumental"))
    lang = body.get("language")
    if lang is not None:
        lang = str(lang).strip().lower()
        if lang not in ("", "ru", "en"):
            return _fail("bad_request", 400)
        kw["language"] = lang
    seed = body.get("seed")
    if seed not in (None, ""):
        try:
            kw["seed"] = max(0, min(P.MAX_SEED, int(seed)))
        except (TypeError, ValueError):
            return _fail("bad_request", 400)
    try:
        pp = await _run(P.update_song_draft, slug, **kw)
        return _ok(**S.state_pack(slug, pp))
    except Exception as e:
        return _api_fail(e)


async def mv_song_settings(request):
    body = await _body(request)
    slug = _slug_of(body)
    kw = {}
    for key in ("song_engine", "song_seconds", "vocal_language", "vocal_gender", "sound_mode", "clip_seconds", "camera"):
        if body.get(key) is not None:
            kw[key] = body.get(key)
    try:
        pp = await _run(P.update_settings, slug, **kw)
        return _ok(**S.state_pack(slug, pp))
    except Exception as e:
        return _api_fail(e)


async def mv_song_generate(request):
    body = await _body(request)
    slug = _slug_of(body)
    seed = body.get("seed")
    engine = body.get("engine")
    try:
        if engine == "silent":
            pack = await _run(S.silent_take, slug, body.get("clip_seconds"))
        else:
            pack = await _run(S.start_generate, slug, seed=seed, engine=engine, clip_seconds=body.get("clip_seconds"))
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_song_status(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(S.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_cancel(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(S.cancel_generate, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_take_select(request):
    body = await _body(request)
    slug = _slug_of(body)
    take_id = str(body.get("take_id") or "").strip()
    if not take_id:
        return _fail("bad_request", 400)
    try:
        return _ok(**(await _run(S.select_take_pack, slug, take_id)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_take_delete(request):
    body = await _body(request)
    slug = _slug_of(body)
    take_id = str(body.get("take_id") or "").strip()
    if not take_id:
        return _fail("bad_request", 400)
    try:
        return _ok(**(await _run(S.delete_take_pack, slug, take_id)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_approve(request):
    body = await _body(request)
    slug = _slug_of(body)
    take_id = str(body.get("take_id") or "").strip() or None
    try:
        return _ok(**(await _run(S.approve_pack, slug, take_id)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_audio_list(request):
    try:
        return _ok(**(await _run(S.output_audio_files)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_own(request):
    body = await _body(request)
    slug = _slug_of(body)
    rel = str(body.get("rel") or "").strip()
    if not rel:
        return _fail("bad_request", 400)
    try:
        return _ok(**(await _run(S.adopt_output_file, slug, rel)))
    except Exception as e:
        return _api_fail(e)


async def mv_song_upload(request):
    slug = _slug_of(None, request)
    name = os.path.basename(str(request.query.get("name") or "song").strip())[:200] or "song"
    dest = None
    try:
        dest = await _run(S.upload_dest, slug, name)
        written = 0
        with open(dest, "wb") as f:
            async for chunk in request.content.iter_chunked(1024 * 1024):
                written += len(chunk)
                if written > S.MAX_UPLOAD:
                    raise ApiError("song.too_big", 413)
                f.write(chunk)
        if written < 64:
            raise ApiError("song.empty_file", 400)
        pack = await _run(S.adopt_uploaded, slug, dest, name)
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)
    finally:
        if dest and os.path.exists(dest):
            try:
                os.remove(dest)
            except OSError:
                pass


# ---------------------------------------------------------------------------
#  разбор песни (M2) / song analysis stage
# ---------------------------------------------------------------------------


async def mv_analyze_info(request):
    try:
        return _ok(**(await _run(A.info)))
    except Exception as e:  # pragma: no cover
        return _api_fail(e)


async def mv_analyze_state(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(A.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_analyze_run(request):
    body = await _body(request)
    slug = _slug_of(body)
    force = bool(body.get("force"))
    steps = body.get("steps")
    engine = body.get("engine") or "auto"
    try:
        pack = await _run(A.start_analyze, slug, force=force, steps=steps, engine=engine)
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_analyze_cancel(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(A.cancel_analysis, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_analyze_reset(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(A.reset_analysis, slug)))
    except Exception as e:
        return _api_fail(e)


# ---------------------------------------------------------------------------
#  раскадровка и ключевые кадры (M3) / storyboard and key frames
# ---------------------------------------------------------------------------


async def mv_storyboard_info(request):
    try:
        return _ok(**(await _run(SB.info)))
    except Exception as e:  # pragma: no cover
        return _api_fail(e)


async def mv_storyboard_state(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(SB.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_input_photo(request):
    body = await _body(request)
    try:
        if not isinstance(body.get("image"), str):
            return _fail("bad_request", 400)
        pp = await _run(SB.sync_input_photo, _slug_of(body), body["image"])
        return _ok(project=pp)
    except Exception as e:
        return _api_fail(e)


async def mv_input_frames(request):
    """Кадры «лестницы» из графа: {first?, mid1?, mid2?, last?} — имена файлов в input или "" (убрать)."""
    body = await _body(request)
    try:
        images = body.get("images")
        if not isinstance(images, dict):
            return _fail("bad_request", 400)
        slug = _slug_of(body)
        pp = None
        if "first" in images:
            if not isinstance(images.get("first"), str):
                return _fail("bad_request", 400)
            pp = await _run(SB.sync_input_photo, slug, images["first"])
        mids = {k: images.get(k) for k in ("mid1", "mid2", "last") if k in images}
        if mids:
            if any(not (v is None or isinstance(v, str)) for v in mids.values()):
                return _fail("bad_request", 400)
            pp = await _run(SB.sync_input_frames, slug, mids)
        if pp is None:
            return _fail("bad_request", 400)
        return _ok(project=pp)
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_plan(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        pack = await _run(SB.start_plan, slug, force=bool(body.get("force")), visual_mode=body.get("visual_mode"))
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_scene(request):
    body = await _body(request)
    slug = _slug_of(body)
    scene_id = str(body.get("scene_id") or "").strip()
    patch = body.get("patch")
    if not isinstance(patch, dict):
        patch = {k: body[k] for k in ("type", "shot", "camera", "hero_in_frame", "title", "section", "text",
                                      "prompt", "motion_prompt", "focus", "start", "end") if k in body}
    try:
        return _ok(**(await _run(SB.update_scene, slug, scene_id, patch)))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_scene_split(request):
    body = await _body(request)
    slug = _slug_of(body)
    scene_id = str(body.get("scene_id") or "").strip()
    try:
        return _ok(**(await _run(SB.split_scene, slug, scene_id)))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_scene_delete(request):
    body = await _body(request)
    slug = _slug_of(body)
    scene_id = str(body.get("scene_id") or "").strip()
    try:
        return _ok(**(await _run(SB.delete_scene, slug, scene_id)))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_save(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SB.save_board, slug, board=body.get("board"), style=body.get("style"),
                                 seed=body.get("seed"), frame_quality=body.get("frame_quality"))))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_formats(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SB.set_formats, slug, body.get("formats"))))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_frames(request):
    body = await _body(request)
    slug = _slug_of(body)
    scene_ids = body.get("scene_ids")
    if isinstance(scene_ids, str):
        scene_ids = [scene_ids]
    formats = body.get("formats")
    if isinstance(formats, str):
        formats = [formats]
    try:
        pack = await _run(SB.start_frames, slug, scene_ids=scene_ids, force=bool(body.get("force")),
                          formats=formats)
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_cancel(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SB.cancel_job, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_approve(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SB.approve_pack, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_storyboard_reset(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SB.reset_storyboard, slug)))
    except Exception as e:
        return _api_fail(e)


# ---------------------------------------------------------------------------
#  сцена (M4) и сборка клипа (M5–M6) / scene rendering and clip assembly
# ---------------------------------------------------------------------------


async def mv_scene_info(request):
    try:
        return _ok(**(await _run(SC.info)))
    except Exception as e:  # pragma: no cover
        return _api_fail(e)


async def mv_scene_state(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(SC.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_scene_run(request):
    body = await _body(request)
    slug = _slug_of(body)
    scene_ids = body.get("scene_ids")
    if isinstance(scene_ids, str):
        scene_ids = [scene_ids]
    formats = body.get("formats")
    if isinstance(formats, str):
        formats = [formats]
    hd = body.get("hd")
    try:
        pack = await _run(SC.start_scenes, slug, scene_ids=scene_ids, force=bool(body.get("force")),
                          engine=body.get("engine"), hd=(None if hd is None else bool(hd)),
                          formats=formats, only_primary=bool(body.get("only_primary")), h3_mode=body.get("h3_mode"),
                          lock_background=body.get("lock_background"))
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_scene_cancel(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SC.cancel_scenes, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_scene_settings(request):
    body = await _body(request)
    slug = _slug_of(body)
    patch = {k: body[k] for k in ("engine", "hd", "h3_mode", "lock_background", "seed", "clarity", "audio_guide",
                                  "clarity_brightness", "clarity_contrast", "clarity_saturation",
                                   "clarity_sharpness", "clarity_gamma", "clarity_frames", "clarity_interpolate",
                                  "titles_enabled", "titles_mode",
                                  "titles_seconds", "titles_text", "titles_artist",
                                  "motion_lora", "motion_lora_strength",
                                  "style_lora", "style_lora_strength",
                                  "extra_lora", "extra_lora_strength", "lora_trigger") if k in body}
    try:
        return _ok(**(await _run(SC.update_settings, slug, patch)))
    except Exception as e:
        return _api_fail(e)


async def mv_scene_reset(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(SC.reset_scenes, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_assemble_info(request):
    try:
        return _ok(**(await _run(AS.info)))
    except Exception as e:  # pragma: no cover
        return _api_fail(e)


async def mv_assemble_state(request):
    slug = _slug_of(None, request)
    try:
        return _ok(**(await _run(AS.job_status, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_clarity_page(request):
    body = await _body(request)
    try:
        return _ok(**(await _run(AS.clarity_page, _slug_of(body), body)))
    except Exception as e:
        return _api_fail(e)


async def mv_assemble_run(request):
    body = await _body(request)
    slug = _slug_of(body)
    formats = body.get("formats")
    if isinstance(formats, str):
        formats = [formats]
    try:
        pack = await _run(AS.start_assemble, slug, formats=formats, quality=body.get("quality") or "final",
                          force=bool(body.get("force")))
        return _ok(**pack)
    except Exception as e:
        return _api_fail(e)


async def mv_assemble_cancel(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(AS.cancel_assemble, slug)))
    except Exception as e:
        return _api_fail(e)


async def mv_assemble_reset(request):
    body = await _body(request)
    slug = _slug_of(body)
    try:
        return _ok(**(await _run(AS.reset_assembly, slug)))
    except Exception as e:
        return _api_fail(e)


# ---------------------------------------------------------------------------
#  files inside a project folder
# ---------------------------------------------------------------------------


async def mv_file(request):
    q = request.query
    slug = str(q.get("slug") or "").strip().lower()
    rel = str(q.get("rel") or "").strip()
    if not slug or not rel:
        return _fail("bad_request", 400)
    try:
        path = P.abs_in_project(slug, rel, must_exist=True)
    except ValueError as e:
        return _fail("bad_path", 400, text=str(e))
    except FileNotFoundError:
        return _fail("file_not_found", 404)
    resp = web.FileResponse(path)
    resp.headers["Cache-Control"] = "no-store"
    return resp


# ---------------------------------------------------------------------------
#  registration
# ---------------------------------------------------------------------------


def route_table():
    """Список (метод, путь, обработчик) — используется и для тестов."""
    return [
        ("GET", "/neron_mv/health", mv_health),
        ("GET", "/neron_mv/setup/status", mv_setup_status),
        ("GET", "/neron_mv/monitor", mv_monitor),
        ("GET", "/neron_mv/monitor/log", mv_monitor_log),
        ("GET", "/neron_mv/projects", mv_projects),
        ("GET", "/neron_mv/project", mv_project_get),
        ("POST", "/neron_mv/project/new", mv_project_new),
        ("POST", "/neron_mv/project/meta", mv_project_meta),
        ("POST", "/neron_mv/project/brief", mv_project_brief),
        ("POST", "/neron_mv/project/input_photo", mv_input_photo),
        ("POST", "/neron_mv/project/input_frames", mv_input_frames),
        ("GET", "/neron_mv/file", mv_file),
        # --- песня (M1) ---
        ("GET", "/neron_mv/song/info", mv_song_info),
        ("GET", "/neron_mv/song/state", mv_song_state),
        ("GET", "/neron_mv/song/status", mv_song_status),
        ("GET", "/neron_mv/song/audio-list", mv_song_audio_list),
        ("POST", "/neron_mv/song/split", mv_song_split),
        ("POST", "/neron_mv/song/text", mv_song_text),
        ("POST", "/neron_mv/song/sound", mv_song_sound),
        ("POST", "/neron_mv/song/draft", mv_song_draft),
        ("POST", "/neron_mv/song/settings", mv_song_settings),
        ("POST", "/neron_mv/song/generate", mv_song_generate),
        ("POST", "/neron_mv/song/cancel", mv_song_cancel),
        ("POST", "/neron_mv/song/take/select", mv_song_take_select),
        ("POST", "/neron_mv/song/take/delete", mv_song_take_delete),
        ("POST", "/neron_mv/song/approve", mv_song_approve),
        ("POST", "/neron_mv/song/own", mv_song_own),
        ("POST", "/neron_mv/song/upload", mv_song_upload),
        # --- разбор песни (M2) ---
        ("GET", "/neron_mv/analyze/info", mv_analyze_info),
        ("GET", "/neron_mv/analyze/status", mv_analyze_state),
        ("GET", "/neron_mv/analyze/state", mv_analyze_state),
        ("POST", "/neron_mv/analyze/run", mv_analyze_run),
        ("POST", "/neron_mv/analyze/cancel", mv_analyze_cancel),
        ("POST", "/neron_mv/analyze/reset", mv_analyze_reset),
        # --- раскадровка и ключевые кадры (M3) ---
        ("GET", "/neron_mv/storyboard/info", mv_storyboard_info),
        ("GET", "/neron_mv/storyboard/state", mv_storyboard_state),
        ("GET", "/neron_mv/storyboard/status", mv_storyboard_state),
        ("POST", "/neron_mv/storyboard/plan", mv_storyboard_plan),
        ("POST", "/neron_mv/storyboard/scene", mv_storyboard_scene),
        ("POST", "/neron_mv/storyboard/scene/split", mv_storyboard_scene_split),
        ("POST", "/neron_mv/storyboard/scene/delete", mv_storyboard_scene_delete),
        ("POST", "/neron_mv/storyboard/save", mv_storyboard_save),
        ("POST", "/neron_mv/storyboard/formats", mv_storyboard_formats),
        ("POST", "/neron_mv/storyboard/frames", mv_storyboard_frames),
        ("POST", "/neron_mv/storyboard/cancel", mv_storyboard_cancel),
        ("POST", "/neron_mv/storyboard/approve", mv_storyboard_approve),
        ("POST", "/neron_mv/storyboard/reset", mv_storyboard_reset),
        # --- сцена (M4) ---
        ("GET", "/neron_mv/scene/info", mv_scene_info),
        ("GET", "/neron_mv/scene/state", mv_scene_state),
        ("GET", "/neron_mv/scene/status", mv_scene_state),
        ("POST", "/neron_mv/scene/run", mv_scene_run),
        ("POST", "/neron_mv/scene/cancel", mv_scene_cancel),
        ("POST", "/neron_mv/scene/settings", mv_scene_settings),
        ("POST", "/neron_mv/scene/reset", mv_scene_reset),
        # --- сборка клипа (M5–M6) ---
        ("GET", "/neron_mv/assemble/info", mv_assemble_info),
        ("GET", "/neron_mv/assemble/state", mv_assemble_state),
        ("POST", "/neron_mv/assemble/clarity", mv_clarity_page),
        ("GET", "/neron_mv/assemble/status", mv_assemble_state),
        ("POST", "/neron_mv/assemble/run", mv_assemble_run),
        ("POST", "/neron_mv/assemble/cancel", mv_assemble_cancel),
        ("POST", "/neron_mv/assemble/reset", mv_assemble_reset),
    ]


def register(routes=None):
    """Зарегистрировать роуты на PromptServer (один раз) или на переданном RouteTableDef."""
    global _registered
    if routes is not None:
        for method, path, handler in route_table():
            getattr(routes, method.lower())(path)(handler)
        return
    if _registered:
        return
    try:
        table = PromptServer.instance.routes
    except Exception as e:  # сервер ещё не поднят
        log.warning("PromptServer is not ready, routes not registered: %s", e)
        return
    for method, path, handler in route_table():
        getattr(table, method.lower())(path)(handler)
    _registered = True
