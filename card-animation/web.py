"""Masters -> web files + manifest.  python web.py [pass]   (needs numpy + pillow, avifenc, magick)

Writes ../assets/card-film/{desktop,phone}/frame-0001.{avif,webp}, the highlight variants and manifest.json.
"""
import concurrent.futures as cf, json, os, re, shutil, subprocess, sys
import numpy as np
from PIL import Image
import config as C

OUT = os.environ.get("OUT", os.path.join(C.SITE, "assets", "card-film"))      # set OUT to try a new set before it goes on the site
AVIF_Q, WEBP_Q = os.environ.get("AVIF_Q", "58"), os.environ.get("WEBP_Q", "74")
PASS = sys.argv[1] if len(sys.argv) > 1 else "first"
# largest move in pixels between two pictures, with the card closed and with it open. The page moves
# whole layers exactly between pictures, so only parts that fly free of their layer need close steps.
SETS = dict(desktop=(PASS, 1920, (20, 9)), phone=(PASS, 1280, (30, 20)))
CLOSED = (80, 355)               # in one piece up to the first and from the second frame
SPREAD = 0.5                     # 0: scroll follows time, 1: scroll follows how much moves on screen
STEPS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "motion.json")))
MOVED = np.concatenate([[0], np.cumsum(STEPS)])          # pixels moved since frame 1


def number(name):
    return float(re.match(r"frame-([\d.]+)\.png", name).group(1))


def thin(files, limits):
    """Drop frames while the next picture stays within the limit and 3 frames of the last."""
    frames = [f for f in files if f.startswith("frame")]; at = [number(f) for f in frames]; moved = np.interp(at, range(1, C.FRAMES + 1), MOVED)
    keep = [0]
    for i in range(1, len(frames)):
        limit = limits[CLOSED[0] < at[i] < CLOSED[1]]
        if i == len(frames) - 1 or moved[i + 1] - moved[keep[-1]] > limit or at[i + 1] - at[keep[-1]] > 3:
            keep.append(i)
    return [frames[i] for i in keep] + [f for f in files if f.startswith("sweep")]


def encode(job):
    src, dst, width = job
    if not all(os.path.exists(dst + e) and os.path.getmtime(dst + e) > os.path.getmtime(src) for e in (".avif", ".webp")):
        compress(src, dst, width)
    g = np.asarray(Image.open(dst + ".webp").convert("L")); h, w = g.shape
    x = np.where((g > 46).sum(0) > 2)[0]; y = np.where((g > 46).sum(1) > 2)[0]
    return [round(max(w / 2 - x[0], x[-1] - w / 2) * 2 / w, 3), round(y[0] / h, 3), round(y[-1] / h, 3)], (w, h)


def compress(src, dst, width):
    tmp = dst + ".tmp.png"
    subprocess.run(["magick", src, "-resize", f"{width}x>", "-depth", "16", tmp], check=True)      # 10-bit AVIF keeps the dark gradients smooth
    subprocess.run(["avifenc", "-q", AVIF_Q, "-s", "5", "-d", "10", "-y", "420", "-j", "1", tmp, dst + ".avif"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["magick", tmp, "-depth", "8", "-quality", WEBP_Q, "-define", "webp:method=6", dst + ".webp"], check=True)
    os.remove(tmp)


def main():
    even = MOVED / MOVED[-1]; pace = (1 - SPREAD) * np.linspace(0, 1, C.FRAMES) + SPREAD * even
    manifest = dict(frames=C.FRAMES, pace=[round(float(p), 5) for p in pace], sets={})
    for name, (src, width, limit) in SETS.items():
        d = os.path.join(C.WORK, src); out = os.path.join(OUT, name)
        if os.environ.get("FRESH"):                          # after changing sizes or quality
            shutil.rmtree(out, ignore_errors=True)
        os.makedirs(out, exist_ok=True)
        files = sorted((f for f in os.listdir(d) if re.fullmatch(r"(frame-\d{4}(\.\d\d)?|sweep-\d{4}-[ab])\.png", f)), key=lambda f: (f[0] == "s", number(f) if f[0] == "f" else f))
        files = thin(files, limit)
        for old in {os.path.splitext(f)[0] for f in os.listdir(out)} - {f[:-4] for f in files}:
            for e in (".avif", ".webp"):
                os.path.exists(os.path.join(out, old + e)) and os.remove(os.path.join(out, old + e))
        with cf.ThreadPoolExecutor(12) as ex:
            res = list(ex.map(encode, [(os.path.join(d, f), os.path.join(out, f[:-4]), width) for f in files]))
        fr = [f for f in files if f.startswith("frame")]; box = [b for f, (b, _) in zip(files, res) if f.startswith("frame")]
        manifest["sets"][name] = dict(width=res[0][1][0], height=res[0][1][1], list=[int(n) if n == int(n) else n for n in map(number, fr)], content=max(b[0] for b in box),
                                      sweep=sorted(f[:-4] for f in files if f.startswith("sweep")))
        for e in ("avif", "webp"):
            s = [os.path.getsize(os.path.join(out, f)) for f in os.listdir(out) if f.endswith(e)]
            print(f"{name} {e}: {len(s)} files, {sum(s) / 1e6:.1f} MB, largest {max(s) / 1e3:.0f} KB")
        print("  content width", max(b[0] for b in box), "top", min(b[1] for b in box), "bottom", max(b[2] for b in box))
    compress(os.path.join(C.WORK, PASS, "frame-0199.png"), os.path.join(OUT, "still"), 1920)      # shown when motion is off
    shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), "track.json"), OUT)
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
