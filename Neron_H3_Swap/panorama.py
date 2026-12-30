"""One background mosaic per continuous shot. CPU, no changes to the diffusion model."""
import numpy as np
import torch
import cv2 as cv
from scipy import sparse as sp
from scipy.sparse.linalg import splu


def _match(a, b, ma, mb):
    p = cv.goodFeaturesToTrack(a, 1400, .001, 6, mask=ma, blockSize=5)
    if p is None or len(p) < 18:
        return None
    opt = dict(winSize=(21, 21), maxLevel=4)
    q, s, err = cv.calcOpticalFlowPyrLK(a, b, p, None, **opt)
    back, rev, _ = cv.calcOpticalFlowPyrLK(b, a, q, None, **opt)
    ok = ((s * rev).ravel() > 0) & (err.ravel() < 20)
    ok &= np.linalg.norm((back-p)[:, 0], axis=1) < 1.
    ok &= cv.remap(mb, q, None, cv.INTER_LINEAR).ravel() == 255
    p, q = p[:, 0][ok], q[:, 0][ok]
    if len(p) < 18:
        return None
    # Reject cuts, repeated patterns and tracks confined to one small object.
    mat, inliers = cv.estimateAffine2D(p, q, ransacReprojThreshold=4.)
    if mat is None or inliers.sum() < max(14, len(p)*.35):
        return None
    if cv.contourArea(cv.convexHull(p[inliers.ravel() > 0])) < .035*a.size:
        return None
    return (p[::2], q[::2]) if len(p) > 900 else (p, q)


def _solve(h, w, n, links):
    # Each match constrains two bilinearly interpolated positions on separate
    # grids to coincide in a common coordinate system. Frame zero fixes the origin.
    nw, nh = (7, 11) if h >= w else (11, 7)
    nodes = nw*nh

    def basis(p, t):
        f = p * np.float32([(nw-1)/w, (nh-1)/h])
        ix, iy = np.clip(f.astype(int), 0, [nw-2, nh-2]).T
        x, y = f.T - [ix, iy]
        col = (t*nodes + ix + nw*iy)[:, None] + [0, 1, nw, nw+1]
        values = np.stack([(1-x)*(1-y), x*(1-y), (1-x)*y, x*y], axis=1)
        return sp.csr_matrix((values.ravel(), col.ravel(), np.arange(len(p)+1)*4),
                             shape=(len(p), n*nodes))

    blocks, target, priors = [], [], []
    for i, j, p, q in links:
        blocks.append(basis(p, i) - basis(q, j))
        target.append(q-p)
        ids = (p[:, 0]/w*12).astype(int) + 12*(p[:, 1]/h*20).astype(int)
        priors.append(np.minimum(1, 6/np.bincount(ids)[ids]) * (1 if abs(i-j) <= 5 else .3))
    A, Y, prior = sp.vstack(blocks, format='csr'), np.vstack(target), np.concatenate(priors)
    grid = np.arange(n*nodes).reshape(n, nh, nw)
    eye = sp.eye(n*nodes, format='csr')

    def curvature(axis):
        a, b, c = (np.moveaxis(grid, axis, 0)[k:k+grid.shape[axis]-2].ravel() for k in range(3))
        return eye[a] - 2*eye[b] + eye[c]

    cross = (eye[grid[:, 1:, 1:].ravel()] - eye[grid[:, 1:, :-1].ravel()]
             - eye[grid[:, :-1, 1:].ravel()] + eye[grid[:, :-1, :-1].ravel()])
    reg = sp.vstack([curvature(1)*.115, curvature(2)*.115, cross*.115, curvature(0)*.48,
                     eye[:nodes]*25, eye*.002], format='csr')
    penalty = reg.T @ reg
    weights = prior
    for tolerance in (4., 1.5, .8, .6):
        weighted = A.T @ sp.diags(weights)
        system = splu((weighted @ A + penalty).tocsc(), permc_spec='MMD_AT_PLUS_A')
        solution = system.solve(weighted @ Y)
        error = np.linalg.norm(A @ solution - Y, axis=1)
        weights = prior / (1 + (error/tolerance)**2)
    field = solution.reshape(n, nh, nw, 2).astype('f')
    if not np.isfinite(field).all() or np.median(error) > 1.8:
        return None
    return field


def _inverse(mesh, h, w, pad):
    # Invert the smooth grid on a coarse lattice. Sample RGB at full resolution.
    rows, cols = mesh.shape[:2]
    H, W = h + pad*2, w + pad*2
    sh, sw = (H+7)//8, (W+7)//8
    y, x = np.indices((sh, sw), dtype='f')
    world = np.stack([(x+.5)*(W/sw), (y+.5)*(H/sh)], 2) - pad - .5
    pos = world.copy()
    scale = np.float32([(cols-1)/w, (rows-1)/h])
    for _ in range(7):
        u, v = np.moveaxis((pos*scale).clip(0, [cols-1.001, rows-1.001]).astype('f'), 2, 0)
        a, b = u.astype(int), v.astype(int)
        dx, dy = (u-a)[..., None], (v-b)[..., None]
        offset = ((mesh[b, a]*(1-dx) + mesh[b, a+1]*dx)*(1-dy)
                  + (mesh[b+1, a]*(1-dx) + mesh[b+1, a+1]*dx)*dy)
        pos = world - offset.astype('f')
    return cv.resize(pos, (W, H))


def _mosaic(src, gen, old, new, mesh, pad):
    n, h, w = old.shape
    shape = h+pad*2, w+pad*2
    total = np.zeros((*shape, 3), 'f')
    mass, best = (np.zeros(shape, 'f') for _ in range(2))
    texture = np.zeros_like(total)
    # Low frequencies use all observations. Texture is picked once per scene
    # and extracted before combining, so source boundaries cannot become lines.
    for i in range(0, n, max(1, n//40)):
        uv = _inverse(mesh[i], h, w, pad)
        for frame, mask, priority in ((src[i], old[i], 1.), (gen[i], new[i], .035)):
            safe = cv.distanceTransform((mask < .035).astype('uint8'), cv.DIST_L2, 3)
            score = cv.remap(np.clip((safe-4)/26, 0, 1), uv, None, cv.INTER_LINEAR)**2
            score *= priority
            rgb = cv.remap(frame, uv, None, cv.INTER_CUBIC)
            total += rgb*score[..., None]
            mass += score
            score *= np.exp(-i/64)
            use = score > best
            detail = rgb - cv.GaussianBlur(rgb, (9, 9), 1.65)
            texture[use] = detail[use]
            best[use] = score[use]
    avg = total / np.maximum(mass[..., None], 1e-8)
    valid = cv.erode((mass > .0002).astype('f'), np.ones((7, 7), 'uint8'))
    return avg + np.clip(texture, -.025, .025), valid


def _join(frame, repair, mask):
    """Extend the measured RGB difference from the visible boundary into the hole.

    Solve only for a smooth correction at each scale. Never blur the video itself
    or replace background that was visible in the current frame.
    """
    zone = cv.dilate((mask > .045).astype('uint8'), np.ones((7, 7), 'uint8'))
    weight = 1. - zone.astype('f')
    delta = np.clip(frame-repair, -.12, .12) * weight[..., None]
    levels = []
    for _ in range(6):
        levels.append((weight, delta))
        delta, weight = cv.pyrDown(delta), cv.pyrDown(weight)
    correction = delta / np.maximum(.08, weight[..., None])
    for weight, delta in reversed(levels):
        correction = cv.resize(correction, weight.shape[::-1])
        inside = (1-weight)[..., None]
        for _ in range(3):
            correction = delta + cv.GaussianBlur(correction, (5, 5), 1)*inside
    return np.where(zone[..., None] != 0, repair+correction, frame)


def _register(frame, projected, mask, known, uv, grid):
    """Fit residual local translations using visible background gradients only."""
    h, w = mask.shape
    size = (w//2, h//2)
    def gray(img):
        return cv.resize(cv.cvtColor(img, cv.COLOR_RGB2GRAY), size, interpolation=cv.INTER_AREA)
    source, sample = gray(frame), gray(projected)
    clear = cv.resize(((mask < .035) & (known > .99)).astype('f'), size, interpolation=cv.INTER_AREA)
    y, x = np.indices(source.shape, 'f')
    xy = np.stack([x, y], axis=2)
    offset = np.zeros_like(xy)
    valid = cv.erode(clear, np.ones((5, 5), 'uint8'))
    for sigma, window in ((2., 39), (1., 25), (.65, 19), (.55, 15)):
        # Normalized filtering excludes even partial foreground pixels from the fit.
        weight = cv.GaussianBlur(valid, (0, 0), sigma)
        a = cv.GaussianBlur(source*valid, (0, 0), sigma)/np.maximum(.01, weight)
        b = cv.GaussianBlur(sample, (0, 0), sigma)
        b = cv.remap(b, xy+offset, None, cv.INTER_LINEAR, borderMode=cv.BORDER_REPLICATE)
        gx = cv.Sobel(b, cv.CV_32F, 1, 0, scale=.125)
        gy = cv.Sobel(b, cv.CV_32F, 0, 1, scale=.125)
        delta = (a-b).clip(-.25, .25)
        data = np.stack([gx*gx, gx*gy, gy*gy, gx*delta, gy*delta], axis=2)
        data *= (valid*weight)[..., None]
        xx, cross, yy, xt, yt = np.moveaxis(cv.blur(data, (window, window)), 2, 0)
        xx += .000018
        yy += .000018
        det = xx*yy-cross*cross
        flow = np.stack([yy*xt-cross*yt, xx*yt-cross*xt], 2)/det[..., None]
        flow = np.clip(flow, -sigma, sigma)
        support = np.minimum(1., cv.blur(valid, (window, window))*4)
        # Carry the measured translation inward without pulling the outline itself.
        num = cv.GaussianBlur(flow*support[..., None], (0, 0), 7)
        den = cv.GaussianBlur(support, (0, 0), 7)
        offset += num/np.sqrt(.0025+den[..., None]**2)
    shift = cv.resize(offset, (w, h))*2
    # Express the displacement in mosaic coordinates before resampling color.
    return cv.remap(uv, grid+shift, None, cv.INTER_LINEAR, borderMode=cv.BORDER_REPLICATE)


def _render(src, gen, old, new, mesh):
    n, h, w = old.shape
    pad = min(h, w)//4
    plate, valid = _mosaic(src, gen, old, new, mesh, pad)
    y, x = np.indices((h, w), dtype='f')
    grid = np.stack([x, y], 2)
    origin = grid + pad
    dy, dx = np.subtract(mesh.shape[1:3], 1)
    ox, oy = round(w/dx/2), round(h/dy/2)
    size = round(w*(1+1/dx)), round(h*(1+1/dy))
    for i in range(n):
        uv = origin + cv.resize(mesh[i], size)[oy:oy+h, ox:ox+w]
        rgb = cv.remap(plate, uv, None, cv.INTER_CUBIC)
        known = cv.remap(valid, uv, None, cv.INTER_LINEAR)
        uv = _register(src[i], rgb, old[i], known, uv, grid)
        rgb = cv.remap(plate, uv, None, cv.INTER_CUBIC)
        known = cv.remap(valid, uv, None, cv.INTER_LINEAR)
        known = cv.GaussianBlur(known, (7, 7), 1.4)
        repair = rgb*known[..., None] + gen[i]*(1-known[..., None])
        yield _join(src[i], repair, old[i])


def _scene(src, gen, old, new, mesh):
    """Project one scene for the entire take, with no per-frame donor-shaped seam."""
    from scipy.ndimage import gaussian_filter1d
    n, h, w = old.shape
    pad = min(h, w)//4
    plate, valid = _mosaic(src, gen, old, new, mesh, pad)
    # Preserve fast camera translations. Suppress local stretching due to noisy tracks.
    motion = np.median(mesh, axis=(1, 2), keepdims=True)
    stable = motion + gaussian_filter1d(mesh-motion, 2., axis=0, mode="nearest")
    # Preserve a fixed strip above the action (e.g. titles). Never follow the head.
    rows = np.flatnonzero(old.max(axis=(0, 2)) > .045)
    top = int(rows[0]) if len(rows) else 0
    ramp = max(8, round(h*.046))
    blend = np.clip((np.arange(h, dtype='f')-top+6+ramp)/ramp, 0, 1)
    blend = (blend*blend*(3-2*blend))[:, None, None]
    y, x = np.indices((h, w), dtype='f')
    grid = np.stack([x, y], 2) + pad
    dy, dx = np.subtract(mesh.shape[1:3], 1)
    ox, oy = round(w/dx/2), round(h/dy/2)
    size = round(w*(1+1/dx)), round(h*(1+1/dy))
    # Feather coverage in scene space once, including areas never visible in the clip.
    valid = cv.GaussianBlur(valid, (7, 7), 1.3)
    for i in range(n):
        uv = grid + cv.resize(stable[i], size)[oy:oy+h, ox:ox+w]
        rgb = cv.remap(plate, uv, None, cv.INTER_CUBIC)
        coverage = cv.remap(valid, uv, None, cv.INTER_LINEAR)[..., None]
        bg = rgb*coverage + gen[i]*(1-coverage)
        yield src[i]*(1-blend) + bg*blend


def compose(src, gen, old, new, tight, mask, report, scene=False):
    from .engine import feather, dilate
    n, h, w = old.shape
    if n < 5:
        return None
    scale = min(1., 864/max(h, w))
    sw, sh = round(w*scale), round(h*scale)
    # Only replace the selected subject. Exclude other people from all tracks.
    near = dilate(tight, max(6, round(min(w, h)*.015)), frames_r=0)
    cover = torch.maximum(old*near, tight).numpy()
    alpha = (new * ((new-.02)/.06).clamp(0, 1) * feather(mask, 1)).numpy()
    src, gen = src.numpy(), gen.numpy()
    grays, masks = [], []
    clahe = cv.createCLAHE(clipLimit=2, tileGridSize=(10, 16))
    for frame, a, t in zip(src, old.numpy(), tight.numpy()):
        sm = cv.resize(frame, (sw, sh), interpolation=cv.INTER_AREA)
        grays.append(clahe.apply(cv.cvtColor((sm*255).round().astype('uint8'), cv.COLOR_RGB2GRAY)))
        clear = ((a < .04) & (t < .5)).astype('uint8')*255
        masks.append(cv.erode(cv.resize(clear, (sw, sh), interpolation=cv.INTER_AREA), np.ones((27, 27), 'uint8')))
    links = []
    for i in range(1, n):
        for j in sorted({i-1, max(0, i-5)} | ({0} if i%10 == 0 else set())):
            pair = _match(grays[i], grays[j], masks[i], masks[j])
            if pair is None:
                if j == i-1:
                    return None
                continue
            links.append((i, j, *pair))
    mesh = _solve(sh, sw, n, links)
    if mesh is None:
        return None
    mesh *= (w/sw, h/sh)
    if (np.abs(np.diff(mesh, axis=1)).max() > .65*h/(mesh.shape[1]-1)
            or np.abs(np.diff(mesh, axis=2)).max() > .65*w/(mesh.shape[2]-1)):
        return None
    out = np.empty_like(gen)
    render = _scene if scene else _render
    for i, bg in enumerate(render(src, gen, cover, alpha, mesh)):
        out[i] = bg*(1-alpha[i, ..., None]) + gen[i]*alpha[i, ..., None]
        protected = (old[i].numpy() > .04) & (cover[i] < .04) & (alpha[i] == 0)
        out[i][protected] = src[i][protected]
    mode = "Фон одним слоем" if scene else "Единый фон"
    report.append(f"{mode}: {n} кадров, {len(links)} пар для совмещения")
    return torch.from_numpy(out).clamp_(0, 1)
