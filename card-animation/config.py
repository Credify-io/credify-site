"""All the knobs. Units are millimetres; the Blender scene scale is 0.001."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
ASSETS = os.path.dirname(SITE)                       # folder with the reference JPEGs
WORK = os.path.join(ASSETS, "card-animation-renders")  # masters and textures, never published
TEX = os.path.join(WORK, "textures")

# ---- artwork: swap this name to re-skin the card, then re-render --------------
ARTWORK = os.environ.get("CARD_ARTWORK", "amex")     # textures/<ARTWORK>-front-*.png, -back-*.png

# ---- render passes ------------------------------------------------------------
PASSES = {
    "test":  dict(res=(1920, 1080), samples=96,  noise=0.02,  step=1),
    "first": dict(res=(1920, 1080), samples=128, noise=0.015, step=1),
    "phone": dict(res=(1080, 1440), samples=128, noise=0.015, step=2, phone=True),
    "final": dict(res=(2560, 1440), samples=256, noise=0.008, step=1),
    "final-phone": dict(res=(1440, 1920), samples=256, noise=0.008, step=1, phone=True),
    "4k":    dict(res=(3840, 2160), samples=384, noise=0.006, step=1),
}
FRAMES = 450
MAX_STEP = 8                     # pixels at 1920 wide a part may move between two pictures; bigger steps get in-between frames


def between():
    """In-between frame numbers such as 396.25, from motion.json."""
    import json, math
    steps = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "motion.json")))
    out = []
    for i, d in enumerate(steps):
        n = math.ceil(d / MAX_STEP)
        out += [round(i + 1 + k / n, 2) for k in range(1, n)]
    return out


TEST_FRAMES = [1, 35, 80, 130, 160, 190, 200, 235, 250, 290, 315, 340, 355, 380, 394, 408, 422, 435, 450]
SEED = 26

# ---- card ---------------------------------------------------------------------
CARD_W, CARD_H, CARD_R = 85.60, 53.98, 3.18
T_FRONT, T_TRAY, T_FLOOR, T_BOARD = 0.45, 0.85, 0.25, 0.11
CARD_T = T_FRONT + T_TRAY                            # 1.30 assembled
INSET, BOARD_R = 1.15, 2.1                           # boards sit inside the tray rim
BOARD_W, BOARD_H = CARD_W - 2 * INSET, CARD_H - 2 * INSET
GAP_CLOSED = 0.07                                    # room left for parts when shut
EMV = dict(x=-27.82, y=4.1, w=13.0, h=12.0, r=2.5)

# assembled z of the bottom face of each layer (card centre = 0)
Z_TRAY = -CARD_T / 2
Z_FLOOR = Z_TRAY + T_FLOOR
Z_B3 = Z_FLOOR + 0.06
Z_B2 = Z_B3 + T_BOARD + GAP_CLOSED
Z_B1 = Z_B2 + T_BOARD + GAP_CLOSED
Z_FRONT = Z_TRAY + T_TRAY
LAYER_Z = dict(front=Z_FRONT, b1=Z_B1, b2=Z_B2, b3=Z_B3, tray=Z_TRAY)

# ---- timing: layer offsets from their assembled height, {frame: mm} -----------
LAYERS = {
    "front": {80: 0, 95: 1.5, 110: 11, 130: 25, 146: 25, 186: 46, 210: 46, 262: 44, 291: 25, 316: 25, 340: 9, 350: 1.0, 355: 0},
    "b1":    {80: 0, 97: 0.25, 112: 4, 130: 12.5, 146: 12.5, 186: 27.5, 210: 27.5, 262: 26, 291: 12.5, 316: 12.5, 328: 0},
    "b2":    {80: 0, 450: 0},
    "b3":    {80: 0, 97: -0.25, 112: -4, 130: -12.5, 146: -12.5, 186: -19, 210: -19, 262: -19, 291: -12.5, 316: -12.5, 328: 0},
    "tray":  {80: 0, 95: -1.5, 110: -11, 130: -25, 146: -25, 186: -37, 210: -37, 262: -37, 291: -25, 316: -25, 328: -17, 340: 0},
}
# rig: tilt 90 = upright, 0 = flat; yaw about world up; float = small three-axis lean (degrees)
TILT = {1: 90, 35: 82, 80: 0, 374: 0, 396: 58, 424: 90, 435: 90}
YAW = {1: 0, 35: -2, 80: -13, 355: -13, 381: -13, 428: 0}
LEAN = {1: (-8.6, -31.5, -5.7), 35: (-7, -20, -4), 80: (0, 0, 0), 435: (0, 0, 0), 450: (-1, -2, 0)}
SPIN = {381: 0, 394: 90, 408: 180, 422: 270, 435: 360}
# camera: frame -> (azimuth deg, elevation deg, framed width mm at the card, look-at height)
CAMERA = {
    1: (0, 3, 146, 0), 35: (0, 9, 140, 0), 80: (0, 31, 138, 0), 130: (0, 28, 162, -1),
    160: (-1, 26, 184, 2), 190: (-2, 24, 212, 7), 210: (2.5, 24.5, 206, 7), 250: (3, 25.5, 206, 7), 268: (2.4, 26.4, 192, 5),
    291: (1, 28, 164, -1), 315: (0, 29, 160, -1), 355: (0, 31, 142, 0), 380: (0, 31, 136, 0),
    394: (0, 22, 182, 1), 408: (0, 11, 152, 0), 435: (0, 2, 138, 0), 450: (0, 1, 132, 0),
}
# portrait phones get their own framing: frame -> (elevation, framed width, look-at height)
PHONE = {1: (3, 90, 0), 35: (9, 92, 0), 80: (36, 104, 0), 130: (34, 108, 0), 160: (32, 124, 3), 190: (30, 141, 6), 210: (30, 139, 6), 250: (31, 134, 6), 268: (32, 126, 4),
         291: (34, 109, 0), 315: (35, 108, 0), 355: (37, 104, 0), 380: (37, 101, 0), 394: (24, 112, 0), 408: (13, 99, 0), 435: (2, 96, 0), 450: (1, 95, 0)}
LENS = 100
FLOOR_Z = -56
# highlight positions for the live start and end: suffix -> how far the sweep light moves (mm)
SWEEP = {1: {"a": (0, -130, 0), "b": (0, 130, 0)}, 450: {"a": (-150, 0, 0), "b": (190, 0, 0)}}
MOTION_SEED = int(os.environ.get('MOTION_SEED', 8))   # paths and timing only; chosen with check.py for the fewest near misses
