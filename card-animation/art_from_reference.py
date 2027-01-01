"""Rectify the supplied front/back pictures into flat, highlight-free mask textures.

mask  = where bright metal engraving is (0..1)     height = softened relief for bump
Swap the artwork by dropping <name>-front-mask.png etc. in the textures folder.
"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C

OUT_W, OUT_H = 5136, 3239          # 60 px per mm
# straight-edge samples on the front face, in source pixels: two points per side
K = 1.0435
FRONT = dict(size=2688, top=((760, 249), (1960, 299)), right=((2043, 360), (1953, 1170)),
             bottom=((640, 1114), (1850, 1217)), left=((661, 320), (550, 1050)))
BACK = dict(FRONT)


def meet(a, b):
    (x1, y1), (x2, y2) = a; (x3, y3), (x4, y4) = b
    d = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
    p, q = x1 * y2 - y1 * x2, x3 * y4 - y3 * x4
    return ((p * (x3 - x4) - (x1 - x2) * q) / d, (p * (y3 - y4) - (y1 - y2) * q) / d)


def rectify(path, e):
    im = Image.open(path).convert("RGB")
    k = im.width / 2576
    q = [meet(e["left"], e["top"]), meet(e["top"], e["right"]), meet(e["right"], e["bottom"]), meet(e["bottom"], e["left"])]
    dst = [(0, 0), (OUT_W, 0), (OUT_W, OUT_H), (0, OUT_H)]
    A, b = [], []
    for (u, v), (x, y) in zip(dst, q):
        x, y = x * k, y * k
        A += [[u, v, 1, 0, 0, 0, -x * u, -x * v], [0, 0, 0, u, v, 1, -y * u, -y * v]]; b += [x, y]
    c = np.linalg.solve(np.array(A), np.array(b))
    return im.transform((OUT_W, OUT_H), Image.PERSPECTIVE, c, Image.BICUBIC)


def masks(im, name, lo, hi, chip=None):
    g = np.asarray(im.convert("L")).astype(np.float32) / 255
    base = ndi.zoom(ndi.percentile_filter(ndi.zoom(g, 1 / 24, order=1), 20, size=25), 24, order=1)
    base = np.pad(base, ((0, max(0, g.shape[0] - base.shape[0])), (0, max(0, g.shape[1] - base.shape[1]))), "edge")[:g.shape[0], :g.shape[1]]
    if chip:                                    # the contact pad is bigger than the filter window
        x0, y0, x1, y1 = chip
        base[int(y0 * OUT_H):int(y1 * OUT_H), int(x0 * OUT_W):int(x1 * OUT_W)] = .12
    d = ndi.gaussian_filter(g - base, 1.6)
    m = np.clip((d - lo) / (hi - lo), 0, 1); m = m * m * (3 - 2 * m)
    px = OUT_W / C.CARD_W
    edge = int(0.6 * px); keep = np.zeros_like(m); keep[edge:-edge, edge:-edge] = 1
    m *= keep
    c0, c1 = int(6 * px), int(1.9 * px)                   # nothing is engraved right in the corners
    for ys, xs in ((c0, c1), (c1, c0)) if "front" in name else ():
        for sy in (slice(0, ys), slice(-ys, None)):
            for sx in (slice(0, xs), slice(-xs, None)):
                m[sy, sx] = 0
    if chip:                                    # the contact pad is its own part with its own mask
        box = (slice(int(y0 * OUT_H), int(y1 * OUT_H)), slice(int(x0 * OUT_W), int(x1 * OUT_W)))
        only = np.zeros_like(m); only[box] = m[box]; m[box] = 0; save(only, name.replace("front", "chip"))
    save(m, name)


def save(m, name):
    Image.fromarray((m * 255).astype(np.uint8)).save(f"{C.TEX}/{name}-mask.png")
    Image.fromarray((ndi.gaussian_filter(m, 2.2) * 65535).astype(np.uint16)).save(f"{C.TEX}/{name}-height.png")


if __name__ == "__main__":
    os.makedirs(C.TEX, exist_ok=True)
    f = rectify(f"{C.ASSETS}/CC Front.jpeg", FRONT); f.save(f"{C.TEX}/ref-front-flat.png")
    b = rectify(f"{C.ASSETS}/CC Back.jpeg", BACK); b.save(f"{C.TEX}/ref-back-flat.png")
    masks(f, "amex-front", .10, .30, chip=(.097, .310, .253, .538)); masks(b, "amex-back", .12, .34)
