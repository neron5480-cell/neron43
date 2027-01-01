# -*- coding: utf-8 -*-
"""Режиссёр длинного клипа (порт логики Neron H3 Story AutoPrompter для Music Video).

Сценарий (любой язык) + кадры «лестницы» → промпт каждого блока-сцены на английском:
два прохода локального LLM (vision): PLAN (что происходит в каждом блоке, конец блока,
камера, в каких блоках какие картинки A1/A2) и BLOCK (текст 150–300 слов по секундам).
Средние кадры — референсы <Picture N> (Ref2VA), первый кадр — <Picture 1> (внешность) в
каждом блоке, финальный кадр — жёсткий якорь последнего блока (frame_idx=-1).
"""
import base64
import io
import re
import time
from pathlib import Path

from PIL import Image, ImageOps

from . import llm, passport as P

_PROMPT_FILE = Path(__file__).resolve().parent / "prompts" / "H3_Story_Director_EN.txt"

APPEARANCE_LINE = (" <Picture 1> is only an identity reference for the people, creatures and objects: take from it "
                   "their faces, hair, bodies, clothing and colors, nothing else. Ignore the background, framing, "
                   "camera angle and poses of <Picture 1>.")
FIRST_LINE = "A single continuous shot with no cuts and no scene changes."
NEXT_LINE = ("A single continuous shot with no cuts and no scene changes: it continues directly from the opening "
             "frames, in the same place, with the same camera position and framing, and the action flows on from them.")
WINDOW_NAMES = ("the user may call these pictures by the window number on the Frames node: «image 1 / изображение 1» "
                "= the first frame (<Picture 1>), «image 2» = A1, «image 3» = A2, «image 4» = the end frame")
MAX_PICS_PER_BLOCK = 3


def _system_text():
    try:
        return _PROMPT_FILE.read_text(encoding="utf-8")
    except OSError:
        return ""


def _img_uri(slug, rel, max_size=768):
    path = P.existing_in_project(slug, rel)
    if not path:
        return None
    try:
        buf = io.BytesIO()
        with Image.open(path) as raw:
            im = ImageOps.exif_transpose(raw).convert("RGB")
            im.thumbnail((max_size, max_size), Image.LANCZOS)
            im.save(buf, "JPEG", quality=88)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        return None


def _scenario(pp):
    brief = pp.get("brief") or {}
    for key in ("motion", "what_clip", "raw"):
        txt = str(brief.get(key) or "").strip()
        if txt:
            return txt[:3000]
    return ""


def _parse_plan(text, blocks):
    res = [{"block": "", "end": "", "cam": ""} for _ in range(blocks)]
    for kind, num, val in re.findall(r"^\s*(BLOCK|END|CAM)\s*(\d+)\s*:\s*(.+)$", text, re.M | re.I):
        k = int(num) - 1
        if 0 <= k < blocks:
            res[k][kind.lower()] = val.strip()
    return res


def _assign_assets(plan_text, assets, blocks):
    """ASSET Ax: b0-b1 → образец во все блоки отрезка; иначе USE k; иначе блок по умолчанию."""
    by_id = {a["id"]: a for a in assets}
    spans = {}
    for aid, b0, b1, desc in re.findall(
            r"^\s*ASSET\s*(A\d+)\s*:\s*(\d+)\s*(?:-\s*(\d+))?\s*(?:\|\s*(.*))?$", plan_text, re.M | re.I):
        aid = aid.upper()
        if aid in by_id:
            k0 = max(0, int(b0) - 1)
            k1 = min(blocks - 1, max(k0, int(b1 or b0) - 1))
            spans[aid] = (k0, k1)
            if desc and desc.strip():
                by_id[aid]["desc"] = desc.strip()
    res = [[] for _ in range(blocks)]
    used = set()
    if spans:
        for a in assets:
            k0, k1 = spans.get(a["id"], (min(a["block"], blocks - 1), blocks - 1))
            for k in range(k0, k1 + 1):
                if len(res[k]) < MAX_PICS_PER_BLOCK:
                    res[k].append(a)
            used.add(a["id"])
    else:
        for num, val in re.findall(r"^\s*USE\s*(\d+)\s*:\s*(.*)$", plan_text, re.M | re.I):
            k = int(num) - 1
            if 0 <= k < blocks:
                for i in re.findall(r"\bA\d+\b", val, re.I):
                    i = i.upper()
                    if i in by_id and by_id[i] not in res[k] and len(res[k]) < MAX_PICS_PER_BLOCK:
                        res[k].append(by_id[i])
                        used.add(i)
    for a in assets:            # картинку, не взятую планом, не теряем
        if a["id"] not in used:
            k = min(a["block"], blocks - 1)
            if len(res[k]) < MAX_PICS_PER_BLOCK:
                res[k].append(a)
    return res


def _first_block_of(assign, slot):
    for k, items in enumerate(assign):
        for a in items:
            if a["slot"] == slot:
                return k
    return -1


def plan_blocks(slug, pp, slots, progress=None):
    """Сценарий + кадры → блоки-сцены.

    → ({"blocks": [{"prompt","cam","end","assets":[slot],"descs":{slot:str}}], "look": str}, "")
      или (None, warning) — тогда вызывающий откатывается на старую схему.
    """
    blocks = len(slots)
    if blocks <= 0 or not _system_text():
        return None, "режиссёр недоступен"
    scenario = _scenario(pp)
    hero = (pp.get("hero") or {})
    frames = pp.get("frames") if isinstance(pp.get("frames"), dict) else {}
    opening_rel = hero.get("image") or ""
    # средние кадры: A1 = mid1 (окно 2), A2 = mid2 (окно 3)
    assets = []
    for idx, slot in enumerate(("mid1", "mid2")):
        ent = frames.get(slot) or {}
        rel = ent.get("image") if isinstance(ent, dict) else ""
        if rel:
            default_block = min(blocks - 1, int(round((idx + 1) / 3.0 * blocks)))
            assets.append({"id": "A%d" % (idx + 1), "slot": slot, "image": rel, "name": ent.get("name") or "",
                           "role": "a middle picture (a place, creature or object that appears during the video)",
                           "block": default_block, "desc": ""})
    last_ent = frames.get("last") or {}
    last_rel = last_ent.get("image") if isinstance(last_ent, dict) else ""
    uris = {}
    if opening_rel:
        uris["first"] = _img_uri(slug, opening_rel)
    for a in assets:
        uris[a["id"]] = _img_uri(slug, a["image"])
    if last_rel:
        uris["last"] = _img_uri(slug, last_rel)
    if not any(uris.get(k) for k in ("first", "last")) and not any(uris.get(a["id"]) for a in assets):
        return None, "картинки недоступны"
    secs = [max(0.5, float(s["end"]) - float(s["start"])) for s in slots]
    times = ", ".join("block %d = %.2f–%.2f s" % (k + 1, float(slots[k]["start"]), float(slots[k]["end"]))
                      for k in range(blocks))
    look, steps, assign, prompts = "", None, None, []
    t0 = time.time()
    try:
        with llm.session(vision=True):
            def ask_text(items, text, what, max_tokens=2600, temperature=0.6):
                content = []
                for label, key in items:
                    u = uris.get(key)
                    if u:
                        content.append({"type": "text", "text": label})
                        content.append({"type": "image_url", "image_url": {"url": u}})
                content.append({"type": "text", "text": text})
                msgs = [{"role": "system", "content": _system_text()},
                        {"role": "user", "content": content}]
                return llm.ask_text(msgs, max_tokens=max_tokens, temperature=temperature, timeout=900).strip()

            # ---------- проход 1: план ----------
            plan_items = []
            if uris.get("first"):
                plan_items.append(("Picture 1 — the opening frame of the video and the identity reference <Picture 1>:", "first"))
            for a in assets:
                if uris.get(a["id"]):
                    plan_items.append(("Picture %s (%s):" % (a["id"], a["role"]), a["id"]))
            if uris.get("last"):
                plan_items.append(("End frame of the whole video (the last block must end exactly like this):", "last"))
            block_lines = ["%s — %s; if the scenario does not say when, about block %d." % (a["id"], a["role"], a["block"] + 1)
                           for a in assets]
            if uris.get("last"):
                block_lines.append("The END FRAME of the whole video is given (shown to you): the last block (block %d) "
                                   "must end exactly like it." % blocks)
            user = ["TASK \"PLAN\".",
                    "The video is %d block(s): %s. Blocks follow one another directly (no overlap)." % (blocks, times),
                    "Camera: decide it by the CAMERA POLICY — locked unless the scenario or a note explicitly asks for a "
                    "camera move."]
            user.append(("Scenario for the whole video (the backbone — spread ALL of it over the blocks, in its order): "
                         + scenario) if scenario else
                        "No overall scenario: build the story from the pictures, in block order.")
            if block_lines:
                user.append("Pictures from the user — show each one in the block where its subject is in the story "
                            "(write the ASSET and USE lines); %s:" % WINDOW_NAMES)
                user += block_lines
            plan_text = ask_text(plan_items, "\n".join(user), "план")
            steps = _parse_plan(plan_text, blocks)
            look = (re.search(r"^\s*LOOK\s*:\s*(.+)$", plan_text, re.M | re.I) or [None, ""])[1].strip()
            for k, st in enumerate(steps):
                if not st["block"]:
                    st["block"] = (scenario if k == 0 else "The story continues naturally.")
            assign = _assign_assets(plan_text, assets, blocks)
            descs = {a["slot"]: (a.get("desc") or "") for a in assets}

            # ---------- проход 2: промпт каждого блока ----------
            whole = "\n".join("Block %d: %s END: %s" % (i + 1, s["block"], s["end"]) +
                              ((" CAMERA: " + s["cam"]) if s["cam"] else "") for i, s in enumerate(steps))
            asset_lines = re.findall(r"^\s*ASSET\s*A\d+\s*:.*$", plan_text, re.M | re.I)
            if asset_lines:
                whole += "\n" + "\n".join(l.strip() for l in asset_lines)
            for k in range(blocks):
                if progress and not progress(k):
                    return None, "отменено"
                no = 2 if (hero.get("image") and uris.get("first")) else 1
                pics, tags, items = [], [], []
                if uris.get("first"):
                    items.append(("Picture 1 — the opening frame of the video and the identity reference <Picture 1>:", "first"))
                    tags.append("<Picture 1> = identity reference (faces, hair, bodies, clothing, colors only)")
                for a in assign[k]:
                    if not uris.get(a["id"]):
                        continue
                    extra = (" — exact look, keep it every time you mention it: " + a["desc"]) if a.get("desc") else ""
                    items.append(("<Picture %d> (%s, %s%s):" % (no, a["id"], a["role"], extra), a["id"]))
                    tags.append("<Picture %d> = picture %s, %s%s" % (no, a["id"], a["role"], extra))
                    pics.append(a["slot"])
                    no += 1
                last_here = bool(uris.get("last")) and k == blocks - 1
                if last_here:
                    items.append(("END FRAME of this block — it must end exactly like this:", "last"))
                u = ["TASK \"BLOCK\".", "Whole plan:\n" + whole, "",
                     "Write block %d of %d: %s" % (k + 1, blocks, steps[k]["block"]),
                     "It lasts %.2f seconds; time the actions from 0 to %.2f s and not beyond." % (secs[k], secs[k])]
                if look:
                    u.append("Exact look (keep it, never change it): " + look)
                u.append("Camera in this block: %s. Follow the CAMERA POLICY: locked — one sentence that the camera "
                         "stays fixed in the same position and framing; a move — exactly that move by seconds, "
                         "then hold." % (steps[k]["cam"] or "locked"))
                if k > 0:
                    u.append("It starts exactly from the end of block %d: %s. The new action starts right away."
                             % (k, steps[k - 1]["end"] or ("as block %d ended" % k)))
                if steps[k]["end"]:
                    u.append("It must end exactly in this state: " + steps[k]["end"])
                if tags:
                    u.append("Picture tags to use: " + "; ".join(tags))
                if scenario:
                    u.append("Overall scenario (write only this block's part of it): " + scenario)
                text = ask_text(items, "\n".join(u), "блок %d" % (k + 1))
                text = " ".join(str(text or "").split())
                if not text:
                    text = str(steps[k]["block"] or "").strip() or (scenario if k == 0 else "The story continues naturally.")
                prompts.append(text)
    except Exception as exc:  # noqa: BLE001
        return None, "режиссёр: %s" % str(exc)[:200]
    blocks_out = []
    for k in range(blocks):
        blocks_out.append({"prompt": prompts[k], "cam": steps[k]["cam"], "end": steps[k]["end"],
                           "assets": [a["slot"] for a in assign[k]],
                           "descs": {a["slot"]: (a.get("desc") or "") for a in assign[k]},
                           "last": bool(last_rel) and k == blocks - 1})
    meta = {"blocks": blocks_out, "look": look, "seconds": round(time.time() - t0, 1),
            "assets": {a["slot"]: {"desc": a.get("desc") or "", "first_block": _first_block_of(assign, a["slot"]),
                                   "default_block": a["block"]} for a in assets}}
    return meta, ""
