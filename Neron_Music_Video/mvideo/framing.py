"""Measure sustained changes relative to the source frame, not the preceding sample."""
import os

import numpy as np
from PIL import Image


def _background(cv2, ref):
    h, w = ref.shape[:2]
    mask = np.full((h, w), 255, np.uint8)
    mask[:, w//3:2*w//3] = 0
    sift = cv2.SIFT_create(1200)
    keys, descriptors = sift.detectAndCompute(cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY), mask)
    matcher = cv2.BFMatcher()

    def measure(frame):
        if len(keys) < 15:
            return None
        pts, desc = sift.detectAndCompute(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), mask)
        if len(pts) < 15:
            return None
        pairs = [a for a,b in matcher.knnMatch(descriptors, desc, k=2) if a.distance < .73*b.distance]
        if len(pairs) < 15:
            return None
        src = np.float32([keys[m.queryIdx].pt for m in pairs])
        dst = np.float32([pts[m.trainIdx].pt for m in pairs])
        transform, keep = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=2.5)
        if transform is None or keep.sum() < 15:
            return None
        # Reject a moving arm or a single patch of texture mistaken for the whole set.
        span = np.ptp(src[keep.ravel() > 0], axis=0)
        if span[0] < .46*w or span[1] < .24*h:
            return None
        scale = np.linalg.norm(transform[:,0])
        shift = transform @ [w/2, h/2, 1] - [w/2, h/2]
        return max(abs(scale-1)/.025, abs(shift[0])/(w*.015), abs(shift[1])/(h*.015),
                   abs(transform[1,0])/.025)
    return measure


def check(path, image, frames, portrait):
    try:
        import cv2
        import folder_paths
    except ImportError:
        return {}
    cap = cv2.VideoCapture(path)
    try:
        if not cap.isOpened() or not image:
            return {}
        with Image.open(image) as raw:
            raw.thumbnail((960, 960))
            ref = cv2.cvtColor(np.asarray(raw.convert("RGB")), cv2.COLOR_RGB2BGR)
        h, w = ref.shape[:2]
        background = _background(cv2, ref)
        detector = None
        if portrait:
            roots = [folder_paths.models_dir] + [os.path.dirname(os.path.normpath(d))
                                                 for d in folder_paths.get_folder_paths("checkpoints")]
            model = next((os.path.join(d, "neron_face", "yunet.onnx") for d in roots
                          if os.path.isfile(os.path.join(d, "neron_face", "yunet.onnx"))), None)
            if model:
                detector = cv2.FaceDetectorYN.create(model, "", (w,h), .8)
                faces = detector.detect(ref)[1]
                if faces is None or len(faces) != 1 or faces[0,3] < 40:
                    detector = None
                else:
                    _, top, fw, fh = faces[0,:4]
        runs = {"background": [], "scale": [], "headroom": []}
        worst = {}
        for i in range(frames):
            if not cap.grab():
                break
            if i % 6:
                continue
            ok, frame = cap.retrieve()
            if not ok:
                break
            frame = cv2.resize(frame, (w,h), interpolation=cv2.INTER_AREA)
            scores = {"background": background(frame)}
            if detector is not None:
                faces = detector.detect(frame)[1]
                if faces is not None and len(faces) == 1:
                    _, y, a, b = faces[0,:4]
                    scores["scale"] = abs(np.sqrt(a*b/(fw*fh))-1)/.12
                    scores["headroom"] = abs(y-top)/(.045*h)
            for key, run in runs.items():
                score = scores.get(key)
                if score is None or score <= 1:
                    run.clear()
                    continue
                run.append(float(score))
                if len(run) >= 3:
                    worst[key] = round(max(worst.get(key, 0), min(run[-3:])), 3)
        return worst
    except (OSError, cv2.error) as exc:
        print("[Neron MV] Проверка композиции недоступна:", str(exc)[:180])
        return {}
    finally:
        cap.release()
