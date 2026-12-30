# -*- coding: utf-8 -*-
"""Точные края для 🎭 Neron H3 Замена героя — маленькие специализированные сети на каждый этап:

  • BiRefNet-маттинг (родные ноды ComfyUI «Load Background Removal Model» + «Remove Background»):
    мягкая alpha 0..1 по волосам и краям — для фото-референса и для попиксельной вклейки
    (alpha нового героя на сгенерированном кадре, alpha старого — на кадре донора);
  • перенос силуэта причёски с фото на голову донора: YuNet (5 точек лица) → similarity-преобразование
    по кадрам → маска волос с фото в координатах кадра (чтобы модель рисовала длинные волосы, а не резала их).
"""
import logging
import math
import os

import numpy as np
import torch
import torch.nn.functional as F

log = logging.getLogger("Neron.H3.Swap")
TAG = "[H3 Swap]"
AUTO = "авто"
PREFERRED = ("BiRefNet-matting.safetensors", "birefnet.safetensors")


def _E():
    from . import engine as E
    return E


def available_models():
    try:
        import folder_paths
        return list(folder_paths.get_filename_list("background_removal"))
    except Exception:
        return []


def pick_model(requested=None):
    """Имя файла модели маттинга: выбранная вручную → BiRefNet-matting → birefnet → любая."""
    names = available_models()
    if not names:
        return None
    if requested and requested not in (AUTO, ""):
        for n in names:
            if n == requested or os.path.basename(n) == os.path.basename(requested):
                return n
    for cand in PREFERRED:
        if cand in names:
            return cand
    for n in names:
        if "matting" in n.lower():
            return n
    return names[0]


def alpha_frames(frames, model_name, resolution=1024, chunk=8, report=None, label="", free_after=True, indexes=None):
    """Soft alpha [N,H,W] (0..1, CPU float32) по кадрам [N,H,W,3] 0..1 через BiRefNet (ноды ComfyUI)."""
    E = _E()
    import time as _t
    if not model_name:
        raise RuntimeError("нет модели background_removal (BiRefNet)")
    t0 = _t.time()
    bg = E.node("LoadBackgroundRemovalModel", bg_removal_name=model_name)[0]
    n = len(indexes) if indexes is not None else int(frames.shape[0])
    out = []
    try:
        for i in range(0, n, int(chunk)):
            batch = slice(i, i + int(chunk)) if indexes is None else indexes[i:i + int(chunk)]
            part = frames[batch, ..., :3].float().contiguous()
            m = E.node("RemoveBackground", bg_removal_model=bg, image=part, resolution=int(resolution))[0]
            if m.dim() == 2:
                m = m[None]
            out.append(m.float().cpu().clamp(0, 1))
    finally:
        if free_after:
            E.free("BiRefNet выгружен")
    a = torch.cat(out, 0)[:n]
    if report is not None:
        report.append(f"Маттинг BiRefNet ({label}): {model_name} · {n} кадров за {_t.time() - t0:.0f} с")
    return a


def cutout_photo(photo, model_name, report=None):
    """Фото → (RGB на ровном сером с мягкой альфой, alpha [H,W]). BiRefNet вместо SAM3 + пера."""
    p = photo[:1, ..., :3].float().cpu()
    a = alpha_frames(p, model_name, resolution=1024, chunk=1, report=None, label="фото")[0]
    if tuple(a.shape) != tuple(p.shape[1:3]):
        a = F.interpolate(a[None, None], size=p.shape[1:3], mode="bilinear", align_corners=False)[0, 0].clamp(0, 1)
    e = _E()
    out = p * a[..., None] + float(e.PHOTO_BG) * (1 - a[..., None])
    if report is not None:
        report.append(f"Фото: BiRefNet · мягкая альфа ({float(a.mean()) * 100:.0f}% снимка), фон — ровный серый: "
                      f"модели неоткуда взять фон фото")
    return out, a


def moving_background(src, tight, old, new):
    """Кадры для совмещения камеры. Не используем точки на человеке и его контуре."""
    try:
        import cv2
    except ImportError:
        return None
    h, w = src.shape[1:3]
    scale = min(1., 540 / max(h, w))
    size = round(w * scale), round(h * scale)
    gray, clear, uncovered = [], [], []
    for rgb, mask, a, b in zip(src, tight, old, new):
        small = cv2.resize(rgb.numpy(), size, interpolation=cv2.INTER_AREA)
        gray.append((cv2.cvtColor(small, cv2.COLOR_RGB2GRAY) * 255).astype(np.uint8))
        occluded = ((mask.numpy() > .5) | (a.numpy() > .05)).astype(np.uint8)
        small_mask = cv2.resize(occluded * 255, size, interpolation=cv2.INTER_AREA)
        clear.append(255 - cv2.dilate(small_mask, np.ones((7, 7), np.uint8)))
        person = cv2.resize(b.numpy(), size, interpolation=cv2.INTER_AREA)
        uncovered.append(cv2.erode((person < .02).astype(np.uint8), np.ones((5, 5), np.uint8)))
    return cv2, gray, clear, uncovered


def align_background(camera, src, gen, index, repair, zone, alpha):
    """Для каждого участка выбираем один исходный кадр. Не усредняем текстуру по времени."""
    cv, gray, clear, uncovered = camera
    h, w = repair.shape[:2]
    sh, sw = gray[index].shape
    size = sw, sh
    p = cv.goodFeaturesToTrack(gray[index], 360, .004, 6, mask=clear[index])
    if p is None or len(p) < 12:
        return repair
    valid = cv.erode(clear[index], np.ones((9, 9), np.uint8))
    ref = cv.cvtColor(cv.resize(repair.numpy(), size, interpolation=cv.INTER_AREA), cv.COLOR_RGB2GRAY)
    best = np.zeros((sh, sw), np.float32)
    tone = np.zeros((sh, sw, 3), np.float32)
    mass = np.zeros((sh, sw), np.float32)
    owner = np.zeros((sh, sw), np.uint8)
    matches = []
    need = cv.resize((zone * (1 - alpha)).numpy(), size, interpolation=cv.INTER_AREA)
    # Фиксированные опорные кадры позволяют удерживать один источник при движении камеры.
    candidates = range(max(0, index//8-6)*8, min(len(src), index+49), 8)
    close = range(max(0, index-2), min(len(src), index+3))
    for j in sorted(set(candidates).union(close) - {index}):
        q, status, err = cv.calcOpticalFlowPyrLK(gray[index], gray[j], p, None, winSize=(19, 19), maxLevel=3)
        good = (status[:, 0] != 0) & (err[:, 0] < 18)
        if good.sum() < 10:
            continue
        transform, inliers = cv.estimateAffinePartial2D(q[good], p[good], ransacReprojThreshold=2)
        if transform is None or inliers.sum() < max(9, good.sum() * .4):
            continue
        visible = cv.warpAffine(clear[j], transform, size)
        common = (visible == 255) & (valid == 255)
        if common.sum() < .04 * sw * sh:
            continue
        projected = cv.warpAffine(gray[j], transform, size)
        delta = cv.absdiff(projected, gray[index])
        error = delta[common].mean()
        if error > 14:
            continue
        if j in close:
            clear_gen = cv.warpAffine(uncovered[j] * 255, transform, size)
            aligned = cv.warpAffine(cv.resize(gen[j].numpy(), size, interpolation=cv.INTER_AREA), transform, size)
            diff = np.abs(cv.cvtColor(aligned, cv.COLOR_RGB2GRAY) - ref)
            wt = (clear_gen == 255) * np.clip(1 - diff / .09, 0, 1)
            tone += aligned * wt[..., None]
            mass += wt
            if j not in candidates:
                continue
        safe = (visible == 255).astype(np.float32)
        if (safe * need).sum() < 8:
            continue
        # Отбрасываем локальные несовпадения (параллакс, прохожие, перекрытия).
        delta_ref = cv.blur(np.abs(projected.astype(np.float32)/255 - ref), (11, 11))
        support = cv.blur(common.astype(np.float32), (33, 33))
        local = cv.blur(delta * common.astype(np.float32), (33, 33)) / np.maximum(.12, support)
        score = safe * cv.blur(safe, (13, 13)) * np.clip(1.4 - delta_ref * 7, 0, 1)
        score *= np.clip(1.25 - local / 18, 0, 1) * (1 - error / 18) / (1 + abs(j-index) / 80)
        better = score > best
        best[better] = score[better]
        matches.append((j, transform))
        owner[better] = len(matches)
    base = repair.numpy()
    texture = np.zeros_like(base)
    # Лишь один проход интерполяции из исходного RGB. Сглаживаем границу маски, не изображение.
    ids = cv.resize(owner, (w, h), interpolation=cv.INTER_NEAREST)
    confidence = cv.resize(np.clip((best - .08) / .22, 0, 1), (w, h))
    for k, (j, transform) in enumerate(matches, 1):
        pick = (ids == k) & (zone.numpy() > 0) & (alpha.numpy() < 1)
        if not pick.any():
            continue
        transform[:, 2] *= (w/sw, h/sh)
        x, y, rw, rh = cv.boundingRect(pick.astype(np.uint8))
        # Выделяем фактуру до обрезки по маске, иначе граница самой маски
        # превращается в резкую линию, особенно на ровной мостовой.
        x0, y0 = max(0, x-6), max(0, y-6)
        rw, rh = min(w, x+rw+6)-x0, min(h, y+rh+6)-y0
        transform[:, 2] -= (x0, y0)
        warped = cv.warpAffine(src[j].numpy(), transform, (rw, rh), flags=cv.INTER_CUBIC)
        cut = np.s_[y0:y0+rh, x0:x0+rw]
        detail = warped - cv.GaussianBlur(warped, (9, 9), 1.65)
        # Плавный переход между источниками, не накладываем их друг на друга.
        strength = cv.GaussianBlur((ids[cut] == k).astype(np.float32), (9, 9), 1.8)
        confidence[cut][pick[cut]] *= strength[pick[cut]]**2
        texture[cut][pick[cut]] = detail[pick[cut]]
    # Меняем только плавную составляющую по времени. Контуры и фактура остаются в полном разрешении.
    sm = cv.resize(base, size, interpolation=cv.INTER_AREA)
    correction = (tone - mass[..., None] * sm) / (1 + mass[..., None])
    correction = cv.resize(cv.GaussianBlur(correction, (5, 5), 1.), (w, h))
    safe = cv.erode((alpha.numpy() < .05).astype(np.float32), np.ones((7, 7), np.uint8))
    safe = cv.GaussianBlur(safe, (5, 5), 1.)
    high = base - cv.GaussianBlur(base, (7, 7), 1.25)
    detail = np.clip(high * .75, -.025, .025)
    # Не переносим перепады яркости при смене опорного кадра.
    mix = confidence[..., None]
    enhancement = np.clip(texture * 1.15 - high * .8, -.036, .036) * mix + detail * (1 - mix)
    return torch.from_numpy(base + (correction + enhancement) * safe[..., None])


def match_background(gen_rgb, src, wz, a_gen, report=None, label=""):
    """Подогнать НИЗКИЕ ЧАСТОТЫ (яркость/цвет) сгенерированного фона под оригинал клипа у границы зоны:
    gen_adj = gen - blur(gen - src по фону вне зоны). Тогда на краю зоны нет ступеньки «светлее/темнее» —
    именно она в движении мерцала ореолом вокруг фигуры.
    gen_rgb, src: [N,H,W,3] 0..1; wz: [N,H,W] 0..1 (зона замены, с мягким краем); a_gen: [N,H,W] alpha нового героя."""
    n, h, w = int(gen_rgb.shape[0]), int(gen_rgb.shape[1]), int(gen_rgb.shape[2])
    s = 8
    hs, ws = max(8, h // s), max(8, w // s)
    # Сначала отсекаем оба силуэта, затем уменьшаем кадр. Иначе цвет одежды
    # попадает в смешанные ячейки на границе и окрашивает фон.
    valid = ((wz < 0.01) & (a_gen < 0.02))[:, None].float()
    num = F.interpolate((gen_rgb - src).movedim(-1, 1) * valid, size=(hs, ws), mode="area")
    den = F.interpolate(valid, size=(hs, ws), mode="area")
    rad = 6                                                              # 3 прохода box → сигма ≈ 50 px
    for _ in range(3):
        num = F.avg_pool2d(num, 2 * rad + 1, stride=1, padding=rad, count_include_pad=False)
        den = F.avg_pool2d(den, 2 * rad + 1, stride=1, padding=rad, count_include_pad=False)
    # Если видимого фона нет, коррекция плавно затухает до нуля.
    corr_small = num / den.clamp_min(0.025)
    corr = F.interpolate(corr_small, size=(h, w), mode="bilinear", align_corners=False).movedim(1, -1)
    corr = corr.clamp(-0.25, 0.25)
    # Вес зоны и альфа применяются один раз при композиции.
    gen_adj = (gen_rgb - corr).clamp(0, 1)
    if report is not None:
        report.append(f"Фон зоны подогнан под клип (низкие частоты, {label}): средняя поправка "
                      f"{float(corr.abs().mean()) * 255:.1f}/255")
    return gen_adj


# ---------------- лицо: YuNet (5 точек) ----------------

def _yunet_path():
    """YuNet лежит в models/neron_face/yunet.onnx; в ComfyUI Desktop папка моделей может быть
    ComfyUI-Shared/models (не folder_paths.models_dir) — ищем во всех известных местах."""
    cands = []

    def add(base, *rest):
        if base:
            cands.append(os.path.join(base, *rest))

    try:
        import folder_paths
        md = getattr(folder_paths, "models_dir", None)
        add(md, "neron_face", "yunet.onnx")
        add(md, "yunet.onnx")
        for kind in ("checkpoints", "loras", "background_removal", "diffusion_models", "vae"):
            try:
                for p in folder_paths.get_folder_paths(kind):
                    parent = os.path.dirname(p.rstrip("\\/"))
                    add(parent, "neron_face", "yunet.onnx")
            except Exception:
                pass
    except Exception:
        pass
    loc = os.environ.get("LOCALAPPDATA")
    if loc:
        add(os.path.join(loc, "Comfy-Desktop", "ComfyUI-Shared", "models"), "neron_face", "yunet.onnx")
    for c in cands:
        if c and os.path.isfile(c):
            return c
    return None


def _detector(w, h, score=0.5):
    import cv2
    path = _yunet_path()
    if not path or not hasattr(cv2, "FaceDetectorYN"):
        return None
    try:
        return cv2.FaceDetectorYN.create(path, "", (int(w), int(h)), float(score), 0.3, 50)
    except Exception as e:
        log.warning("%s YuNet: %s", TAG, e)
        return None


def _face_points(det, rgb_u8):
    """rgb_u8 [H,W,3] RGB uint8 → строка YuNet [x,y,w,h, 5×(x,y), score] или None (самое уверенное лицо)."""
    import cv2
    try:
        _, faces = det.detect(cv2.cvtColor(rgb_u8, cv2.COLOR_RGB2BGR))
    except Exception:
        return None
    if faces is None or len(faces) == 0:
        return None
    return faces[int(np.argmax(faces[:, -1]))]


def to_u8(img_t):
    return (img_t[..., :3].detach().float().cpu().clamp(0, 1).numpy() * 255.0 + 0.5).astype(np.uint8)


def project_hair_mask(src, photo_rgb, hair_photo, report=None):
    """Силуэт волос с фото (hair_photo [hp,wp], 0..1) → маска в кадрах src [N,h,w] (0/1 float)
    по 5 точкам лица (YuNet): similarity-преобразование фото → кадр, пропуски интерполируются,
    дрожание сглаживается. None, если лица не нашлись."""
    n, h, w = int(src.shape[0]), int(src.shape[1]), int(src.shape[2])
    hp, wp = int(hair_photo.shape[0]), int(hair_photo.shape[1])
    p_rgb = to_u8(photo_rgb[:1])[0]
    # большое фото — ищем лицо на уменьшенной копии, точки возвращаем в координаты фото
    ks = 1.0
    p_small = p_rgb
    if max(hp, wp) > 1600:
        import cv2
        ks = 1600.0 / max(hp, wp)
        p_small = cv2.resize(p_rgb, (max(1, int(round(wp * ks))), max(1, int(round(hp * ks)))),
                             interpolation=cv2.INTER_AREA)
    det_p = _detector(p_small.shape[1], p_small.shape[0], 0.5)
    fp = _face_points(det_p, p_small) if det_p is not None else None
    if fp is None:
        if report is not None:
            report.append("Причёска: лицо на фото не найдено — силуэт волос не переношу")
        return None
    pp = (fp[4:14].reshape(5, 2).astype(np.float32) / ks) if ks != 1.0 else fp[4:14].reshape(5, 2).astype(np.float32)

    det_v = _detector(w, h, 0.5)
    if det_v is None:
        if report is not None:
            report.append("Причёска: YuNet недоступен (models/neron_face/yunet.onnx) — без переноса")
        return None
    import cv2
    params = []
    for i in range(n):
        fv = _face_points(det_v, to_u8(src[i]))
        if fv is None:
            params.append(None)
            continue
        dp = fv[4:14].reshape(5, 2).astype(np.float32)
        Mx, _ = cv2.estimateAffinePartial2D(pp, dp, method=cv2.LMEDS)
        if Mx is None or not np.all(np.isfinite(Mx)):
            params.append(None)
            continue
        a, b, tx, ty = float(Mx[0, 0]), float(Mx[1, 0]), float(Mx[0, 2]), float(Mx[1, 2])
        sc = math.hypot(a, b)
        ang = abs(math.degrees(math.atan2(b, a)))
        if not (0.08 < sc < 6.0) or ang > 75.0:
            params.append(None)
            continue
        params.append((a, b, tx, ty))
    valid = [i for i, p in enumerate(params) if p is not None]
    if len(valid) < max(2, int(0.2 * n)):
        if report is not None:
            report.append(f"Причёска: лицо донора найдено только на {len(valid)}/{n} кадрах — перенос пропущен")
        return None
    arr = np.zeros((n, 4), np.float32)
    idx = np.arange(n)
    for k in range(4):
        vals = np.array([params[i][k] if params[i] is not None else np.nan for i in range(n)], np.float32)
        good = ~np.isnan(vals)
        vals = np.interp(idx, idx[good], vals[good]).astype(np.float32)   # пропуски — линейно между соседними
        win = 5 if n >= 5 else (3 if n >= 3 else 1)
        if win > 1:
            ker = np.ones(win, np.float32) / win
            vp = np.pad(vals, win // 2, mode="edge")
            vals = np.convolve(vp, ker, mode="valid")[:n]                  # сглаживание дрожания
        arr[:, k] = vals
    hair_np = hair_photo.detach().float().cpu().numpy().astype(np.float32)
    out = []
    for i in range(n):
        a, b, tx, ty = arr[i]
        M = np.array([[a, -b, tx], [b, a, ty]], np.float32)
        wm = cv2.warpAffine(hair_np, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        out.append(torch.from_numpy(wm))
    zone = torch.stack(out, 0).clamp(0, 1)
    if report is not None:
        sc_med = float(np.median([math.hypot(arr[i, 0], arr[i, 1]) for i in range(n)]))
        report.append(f"Причёска: силуэт волос с фото перенесён на голову донора (лицо по 5 точкам YuNet, "
                      f"кадров {len(valid)}/{n}, масштаб {sc_med:.2f}, зона волос {float((zone > 0.35).float().mean()) * 100:.0f}% кадра)")
    return zone
