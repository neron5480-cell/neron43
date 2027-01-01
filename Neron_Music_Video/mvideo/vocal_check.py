"""Optional isolated CPU check: measure sustained mouth opening during vocal rests."""
import json
from pathlib import Path
import sys


def check(path, model, pauses, frames):
    import cv2
    import mediapipe as mp
    import numpy as np

    vision = mp.tasks.vision
    options = vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model),
        num_faces=2, min_face_detection_confidence=.4, min_face_presence_confidence=.4)
    cap = cv2.VideoCapture(path)
    values = []
    try:
        with vision.FaceLandmarker.create_from_options(options) as face:
            for i in range(frames):
                ok, image = cap.read()
                if not ok:
                    break
                if i % 2:
                    continue
                if image.shape[1] > 800:
                    image = cv2.resize(image, (800, round(800 * image.shape[0] / image.shape[1])))
                result = face.detect(mp.Image(image_format=mp.ImageFormat.SRGB,
                                              data=cv2.cvtColor(image, cv2.COLOR_BGR2RGB)))
                if len(result.face_landmarks) != 1:
                    continue
                pts = result.face_landmarks[0]
                def distance(a, b):
                    return np.hypot((pts[a].x-pts[b].x)*image.shape[1],
                                    (pts[a].y-pts[b].y)*image.shape[0])
                width = distance(61, 291)
                if width < 24:
                    continue
                t = (i+.5)/24
                rest = any(a+.12 < t < b-.12 for a,b in pauses)
                values.append((rest, distance(13,14)/width))
    finally:
        cap.release()
    if len(values) < frames * .32:
        return {}
    quiet = [v for rest,v in values if rest]
    active = [v for rest,v in values if not rest]
    if len(quiet) < 6 or len(active) < 5:
        return {}
    opened = sum(v > .13 for v in quiet) / len(quiet)
    return {"rest_samples":len(quiet), "open_fraction":round(opened,3),
            "review":bool(opened > .2 and np.mean(quiet) > .09)}


if __name__ == "__main__":
    # Keep the optional dependency stack outside the ComfyUI interpreter.
    sys.path.insert(0, str(Path(sys.prefix) / "neron_mv_eval"))
    print(json.dumps(check(sys.argv[1], sys.argv[2], json.loads(sys.argv[3]), int(sys.argv[4]))))
