"""Keep a single performer on the original photographic background."""
import logging
import os

import numpy as np
import torch

from . import pipeline

log = logging.getLogger(__name__)


def _align(cv, ref, frames, masks):
    """Fill the area hidden by the original silhouette from registered video frames."""
    h, w = ref.shape[:2]
    kernel = np.ones((11, 11), np.uint8)
    hidden = cv.dilate((masks[0] > 12).astype(np.uint8), kernel)
    plate = ref.copy()
    sift = cv.SIFT_create(2000)
    points, features = sift.detectAndCompute(cv.cvtColor(ref, cv.COLOR_RGB2GRAY), 1-hidden)
    matcher = cv.BFMatcher()
    if len(points) >= 16:
        for i in range(6, len(frames), 12):
            frame = frames[i]
            visible = cv.dilate(masks[i+1], kernel) < 8
            pts, desc = sift.detectAndCompute(cv.cvtColor(frame, cv.COLOR_RGB2GRAY), visible.astype(np.uint8))
            if len(pts) < 16:
                continue
            pairs = [a for a,b in matcher.knnMatch(desc, features, k=2) if a.distance < .73*b.distance]
            if len(pairs) < 16:
                continue
            src = np.float32([pts[m.queryIdx].pt for m in pairs])
            dst = np.float32([points[m.trainIdx].pt for m in pairs])
            matrix, keep = cv.estimateAffinePartial2D(src, dst, ransacReprojThreshold=2.5)
            if matrix is None or keep.sum() < 16 or np.ptp(dst[keep.ravel()>0, 0]) < .33*w:
                continue
            clear = cv.warpAffine(visible.astype(np.uint8), matrix, (w,h), flags=cv.INTER_NEAREST)
            take = (hidden & clear).astype(bool)
            plate[take] = cv.warpAffine(frame, matrix, (w,h))[take]
            hidden[take] = 0
    # A pan can leave holes even after registration. Use the clearest unobstructed
    # views for those pixels, rather than spreading edge colours over a whole arm.
    candidates = []
    for i in range(0, len(frames), 8):
        clear = (cv.dilate(masks[i+1], kernel) < 8) & (frames[i].max(axis=2) > 10)
        candidates.append((int((clear & hidden).sum()), i, clear))
    for _, i, clear in sorted(candidates, reverse=True):
        take = clear & (hidden > 0)
        plate[take] = frames[i][take]
        hidden[take] = 0
    return cv.inpaint(plate, hidden, 4, cv.INPAINT_NS)


def _track(cv, detector, frame):
    faces = detector.detect(cv.cvtColor(frame, cv.COLOR_RGB2BGR))[1]
    if faces is None or len(faces) != 1:
        return None
    x,y,w,h = faces[0,:4]
    return x+w/2, y, np.sqrt(w*h)


def composite(cv, ref, frames, masks, origin, track):
    plate = _align(cv, ref, frames, masks)
    h,w = ref.shape[:2]
    smooth = cv.GaussianBlur(np.asarray(track, np.float64), (1,19), 3, borderType=cv.BORDER_REPLICATE)
    for i, (x, y, size) in enumerate(smooth):
        scale = np.clip(origin[2]/size, .94, 1.06)
        matrix = cv.getRotationMatrix2D((x,y), 0, scale)
        matrix[0,2] += .85*(origin[0]-x)
        matrix[1,2] += .8*(origin[1]-y)
        # Keep the bottom crop attached when the head moves down.
        if matrix[1,1]*h+matrix[1,2] < h:
            matrix[1,1] = (h-y-.8*(origin[1]-y))/(h-y)
            matrix[1,2] = h-h*matrix[1,1]
        fg = cv.warpAffine(frames[i], matrix, (w,h))
        alpha = cv.warpAffine(masks[i+1], matrix, (w,h)).astype(np.float32)[:,:,None]/255
        frames[i] = fg*alpha + plate*(1-alpha)
    return frames


def apply(video, photo):
    try:
        import cv2
        import folder_paths
    except ImportError:
        log.warning("Portrait lock: OpenCV unavailable")
        return video
    roots = [folder_paths.models_dir] + [os.path.dirname(os.path.normpath(d))
                                         for d in folder_paths.get_folder_paths("checkpoints")]
    face = next((os.path.join(d, "neron_face", "yunet.onnx") for d in roots
                 if os.path.isfile(os.path.join(d, "neron_face", "yunet.onnx"))), None)
    names = folder_paths.get_filename_list("background_removal")
    model = next((name for name in ("BiRefNet-matting.safetensors", "birefnet.safetensors") if name in names), None)
    if not face or not model:
        log.warning("Portrait lock needs YuNet and BiRefNet; retaining generated frames")
        return video
    n,h,w = video.shape[:3]
    ref = cv2.resize((photo[0,:,:,:3].float().cpu().numpy()*255).clip(0,255).astype(np.uint8), (w,h))
    detector = cv2.FaceDetectorYN.create(face, "", (w,h), .7)
    origin = _track(cv2, detector, ref)
    if origin is None or origin[2] < 40:
        return video
    frames = np.empty((n,h,w,3), np.uint8)
    for i, frame in enumerate(video):
        frames[i] = (frame[:,:,:3].float().cpu().numpy()*255).clip(0,255)
    track = [_track(cv2, detector, frame) for frame in frames]
    valid = [i for i,v in enumerate(track) if v is not None]
    if len(valid) < .95*n:
        log.warning("Portrait lock: face tracking uncertain; retaining generated frames")
        return video
    track = np.column_stack([np.interp(np.arange(n), valid, [track[i][k] for i in valid]) for k in range(3)])
    if np.max(np.abs(track[:,0]-origin[0])) > w*.23 or np.any(track[:,2] > 1.45*origin[2]):
        return video
    bg = pipeline._call_node("LoadBackgroundRemovalModel", bg_removal_name=model)[0]
    masks = np.empty((n+1,h,w), np.uint8)
    from comfy.utils import ProgressBar
    progress = ProgressBar(n)
    for i in range(-1,n):
        image = torch.from_numpy(ref)[None].float()/255 if i < 0 else video[i:i+1,:,:,:3].float()
        mask = pipeline._call_node("RemoveBackground", bg_removal_model=bg, image=image, resolution=1024)[0]
        masks[i+1] = (mask[0].float().cpu().numpy()*255).clip(0,255)
        progress.update_absolute(i+1)
        area = masks[i+1].mean()/255
        if not .015 < area < .9 or not .5 < area/(masks[0].mean()/255) < 1.7:
            log.warning("Portrait lock: inconsistent foreground; retaining generated frames")
            return video
    result = composite(cv2, ref, frames, masks, origin, track)
    return torch.from_numpy(result).to(device=video.device,dtype=video.dtype).div_(255)
