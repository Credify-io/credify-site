"""Component registry and board artwork. Pure Python, seeded, so every run is identical.

Writes registry.json (every loose part with its mounted and exploded state and its
timing windows) and one trace mask per circuit board.
"""
import json, math, os, random, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import config as C

rnd = random.Random(C.SEED)
HW, HH = C.BOARD_W / 2, C.BOARD_H / 2
parts, used, traces = [], {k: [] for k in ("b1", "b2", "b3", "tray", "front")}, {k: [] for k in ("b1", "b2", "b3")}

# mesh -> (length, width, height, category)
KIT = {
    "soic8": (5.2, 6.0, 1.25, "integrated_circuit"), "soic14": (8.4, 6.0, 1.25, "integrated_circuit"),
    "qfp": (6.4, 6.4, 1.05, "integrated_circuit"), "qfn": (4.6, 4.6, 0.75, "semiconductor_package"),
    "sot": (3.0, 2.6, 0.95, "semiconductor_package"), "bga_l": (11.5, 7.2, 1.0, "semiconductor_housing"),
    "capL": (3.0, 1.9, 1.5, "ceramic_capacitor"), "capM": (2.0, 1.25, 1.05, "ceramic_capacitor"),
    "capS": (1.3, 0.75, 0.65, "ceramic_capacitor"), "resM": (2.0, 1.2, 0.5, "resistor"),
    "resS": (1.3, 0.7, 0.4, "resistor"), "can": (3.6, 2.5, 0.85, "sensor_module"),
    "ind": (3.2, 3.2, 1.4, "inductor"), "pin": (0.55, 0.55, 2.3, "contact_pin"),
    "pad": (1.5, 0.95, 0.22, "connection_pad"), "strip": (2.6, 0.8, 0.28, "connector_strip"),
    "cuL": (9.5, 2.5, 0.32, "copper_strip"), "cuM": (6.0, 2.2, 0.32, "copper_strip"),
    "cuBlock": (6.2, 4.0, 1.5, "copper_heat_spreader"), "graphite": (11.0, 7.0, 0.8, "graphite_spreader"),
    "shield": (12.5, 5.0, 0.7, "shielding_plate"), "insul": (4.2, 1.5, 0.35, "insulator"),
    "spacer": (1.7, 1.7, 1.1, "spacer"), "term": (9.0, 3.0, 1.35, "terminal_block"),
}


def fp(mesh, rot):
    l, w = KIT[mesh][:2]
    return (w, l) if rot % 180 else (l, w)


def free(board, x, y, w, h, pad=0.35):
    if abs(x) + w / 2 > HW - 1.6 or abs(y) + h / 2 > HH - 1.6:
        return False
    return all(abs(x - a) * 2 >= w + c + 2 * pad or abs(y - b) * 2 >= h + d + 2 * pad for a, b, c, d in used[board])


def add(board, mesh, x, y, rot=0, tier=None, force=False, z=0.0, **kw):
    w, h = fp(mesh, rot)
    if not force and not free(board, x, y, w, h):
        return None
    used[board].append((x, y, w, h))
    l, wd, ht, cat = KIT[mesh]
    p = dict(id=f"{board}-{mesh}-{len(parts):03d}", category=cat, parent=board, mesh=mesh, x=round(x, 3), y=round(y, 3),
             z=z, rot=rot, dims=[l, wd, ht], tier=tier or ("small" if max(l, wd) < 2.8 else "medium" if max(l, wd) < 6.1 else "large"), **kw)
    parts.append(p)
    return p


def row(board, mesh, x, y, n, pitch, rot=0, along="x", **kw):
    for i in range(n):
        o = (i - (n - 1) / 2) * pitch
        add(board, mesh, x + (o if along == "x" else 0), y + (o if along == "y" else 0), rot, **kw)


def scatter(board, mesh, n, tries=900):
    while n and tries:
        tries -= 1
        x, y = rnd.uniform(-HW + 2.4, HW - 2.4), rnd.uniform(-HH + 2.4, HH - 2.4)
        if add(board, mesh, round(x * 2) / 2, round(y * 2) / 2, rnd.choice((0, 90))):
            n -= 1


def keep(board, x, y, w, h):
    used[board].append((x, y, w, h))


E = C.EMV
# ---------------------------------------------------------------- board 1: gold
keep("b1", 0, HH - 2.4, 90, 5.0); keep("b1", 0, -HH + 2.4, 90, 5.0)          # antenna coil
keep("b1", HW - 2.4, 0, 5.0, 60); keep("b1", -HW + 2.4, 0, 5.0, 60)
for i in range(8):                                                             # chip pins
    for s in (-1, 1):
        add("b1", "pin", E["x"] + (i - 3.5) * 1.45, E["y"] + s * 4.6, force=True, tier="small")
keep("b1", E["x"], E["y"], E["w"] + 1, E["h"] + 1)
keep("b1", 0, 0, 13, 9)
for a in (("soic8", -10, 15.5, 0), ("soic14", 4, 16, 0), ("qfn", 16, 15.5, 0), ("soic14", 27, 15.5, 0),
          ("soic8", 28, -12, 0), ("qfp", -26, -13.5, 0), ("soic8", -12, -14.5, 0), ("can", 31, 2, 90), ("qfn", 20, -14, 0)):
    add("b1", *a)
row("b1", "pad", -4, -11.0, 7, 2.2); row("b1", "pad", 13, -9.2, 5, 2.2); row("b1", "strip", 32.5, 9.4, 1, 3)
row("b1", "capM", 14.5, 7.0, 4, 2.7, 90); row("b1", "resM", -14.5, 7.5, 3, 2.6, 90); row("b1", "capL", 24.5, 5.5, 2, 3.6, 90)
row("b1", "strip", -16, -8, 3, 3.2); row("b1", "insul", 4, -16.5, 2, 5.4)
scatter("b1", "capM", 7); scatter("b1", "capS", 14); scatter("b1", "resS", 13); scatter("b1", "sot", 3)

# ----------------------------------------------------------- board 2: processor
keep("b2", 0, 0, 21.5, 20)
for x, y in ((-HW + 3, HH - 3), (HW - 3, HH - 3), (-HW + 3, -HH + 3), (HW - 3, -HH + 3)):
    keep("b2", x, y, 3.6, 3.6)
for a in (("soic14", -30, 13.5, 0), ("qfp", -19, 13.5, 0), ("soic8", -31.5, -13, 0), ("qfp", -20.5, -14.5, 0), ("soic14", 24, 15, 0),
          ("qfp", 33, 5, 0), ("soic14", 25, -13.5, 0), ("soic8", 34.5, -9, 0), ("bga_l", -27, 1.5, 0), ("bga_l", 21, 4.5, 90),
          ("qfn", -9.5, 18, 0), ("qfn", 8, 18, 0), ("can", -15, -19.5, 0), ("ind", 16.5, -8.5, 0), ("ind", 13.5, 17.5, 0)):
    add("b2", *a)
row("b2", "pin", -37.6, 5.0, 9, 1.5, along="y"); row("b2", "capL", -8, -15.5, 3, 2.7, 90); row("b2", "capL", 6, -15.5, 3, 2.7, 90)
row("b2", "strip", 36, 17.5, 1, 1); row("b2", "capM", -12.8, 6, 3, 2.1, along="y"); row("b2", "resM", 12.8, -2, 3, 2.0, along="y")
row("b2", "pad", -1, -21.5, 10, 2.2); row("b2", "capM", -36, -19.5, 0, 2)
scatter("b2", "capL", 4); scatter("b2", "capM", 12); scatter("b2", "capS", 18); scatter("b2", "resM", 6); scatter("b2", "resS", 16); scatter("b2", "sot", 5)

# -------------------------------------------------------------- board 3: copper
keep("b3", 0, 0, 14, 11)
for x, y in ((-HW + 3, HH - 3), (HW - 3, HH - 3), (-HW + 3, -HH + 3), (HW - 3, -HH + 3)):
    keep("b3", x, y, 3.6, 3.6)
for a in (("graphite", -17, 14.5, 0), ("graphite", 17, 15, 0), ("term", 0, 14, 0), ("cuBlock", 27.5, 13, 90), ("cuL", -33, 14, 90),
          ("cuL", 37, 6, 90), ("cuL", -31.5, -20.5, 0), ("cuM", -37.5, 1, 90), ("cuM", 31, -20.5, 0), ("cuL", 13, -20.5, 0), ("cuM", 32, 0.5, 90),
          ("cuM", -11.5, -20.5, 0), ("soic8", 20.5, 0, 0), ("qfp", -19, -10, 0), ("soic8", 28.5, -10.5, 0), ("cuBlock", -29, -9.5, 0),
          ("shield", 14, -12.5, 0), ("shield", -23, 2.5, 0)):
    add("b3", *a)
row("b3", "pad", 0, -10.5, 6, 2.2); row("b3", "capL", -9.5, 0, 2, 3.8, 90, along="y")
scatter("b3", "capM", 7); scatter("b3", "capS", 9); scatter("b3", "resM", 5); scatter("b3", "resS", 9); scatter("b3", "strip", 5); scatter("b3", "insul", 3)

# ---------------------------------------------------------------- one-off parts
def special(id, parent, category, mesh, x, y, z, dims, lift, win, rot=0, shift=(0, 0)):
    parts.append(dict(id=id, category=category, parent=parent, mesh=mesh, x=x, y=y, z=z, rot=rot, dims=dims, tier="special",
                      lift=lift, shift=shift, windows=win))

# windows = disassembly start/end, reassembly start/end
special("cpu-contacts", "b2", "contact_array", "cpu_contacts", 0, 0, 0.0, [17, 17, .3], 1.8, (174, 190, 236, 246))
special("cpu-substrate", "b2", "processor_substrate", "cpu_substrate", 0, 0, 0.3, [16, 16, .55], 3.6, (171, 189, 238, 248))
special("cpu-die", "b2", "silicon_die", "cpu_die", 0, 0, 0.85, [8, 7, .22], 6.2, (168, 187, 240, 251))
special("cpu-spreader", "b2", "processor_frame", "cpu_spreader", 0, 0, 1.07, [12.6, 11.8, .22], 9.2, (165, 185, 242, 254))
special("cpu-frame", "b2", "processor_frame", "cpu_frame", 0, 0, 1.29, [14.2, 13.4, .42], 12.0, (163, 183, 244, 257))
special("cpu-cover", "b2", "processor_cover", "cpu_cover", 0, 0, 1.31, [12.8, 12.0, .6], 15.2, (161, 182, 246, 260))
special("antenna", "b1", "antenna_structure", "antenna", 0, 0, 0.0, [79, 47, .3], 6.5, (150, 176, 258, 276))
special("emv", "front", "emv_module", "emv", 0, 0, 0.0, [13, 12, .3], 9.0, (168, 190, 270, 289))
for i, (x, y, r) in enumerate(((-34.5, 20.5, 0), (34.5, 20.5, 180), (-34.5, -20.5, 0), (34.5, -20.5, 180))):
    special(f"bracket-{i}", "tray", "support_frame", "bracket", x, y, 0, [9, 3, 1.4], 6.5, (166 + i, 188, 272 + i, 288), r, ((-6 if x < 0 else 6), 0))
special("rear-shield", "tray", "shielding_plate", "rear_shield", 20, -6, 0, [18, 8, .5], 7.5, (170, 190, 274, 290))
special("rear-module", "tray", "sensor_module", "bga_l", -20, 7, 0, [11.5, 7.2, 1.0], 6.0, (172, 190, 272, 288))
special("rear-rail", "tray", "support_frame", "rail", -3, -16, 0, [16, 2.2, .4], 6.0, (173, 190, 275, 290))

# --------------------------------------------------------------- exploded state
rnd = random.Random(C.MOTION_SEED)
GAP = {"b1": 17.5, "b2": 22.0, "b3": 17.0}
DEPTH = {"b1": (1, 1.6), "b2": (2, 1), "b3": (0, 0)}
loose = [p for p in parts if p["tier"] != "special"]
order = sorted(loose, key=lambda p: -max(abs(p["x"]) / HW, abs(p["y"]) / HH))
n = len(loose)
outer = set(id(p) for p in order[:int(n * .52)] if p["mesh"] != "pin" and not (p["mesh"] == "bga_l" and p["x"] < 0))
sides = [p for p in order if id(p) in outer and abs(p["x"]) / HW >= abs(p["y"]) / HH][:int(n * .25)]
depth = [p for p in order if id(p) in outer and p not in sides][:int(n * .15)]
placed = {"b1": [], "b2": [], "b3": []}


def settle(p, x, y, z):
    """nudge an exploded position until it clears everything already placed on this level"""
    r = math.hypot(p["dims"][0], p["dims"][1]) / 2
    for _ in range(400):
        hit = [(a, b, rr) for a, b, c, rr, h in placed[p["parent"]] if math.hypot(x - a, y - b) < r + rr + .3 and abs(z - c) < max(h, p["dims"][2]) + .8]
        if not hit:
            break
        a, b, rr = hit[0]
        d = math.hypot(x - a, y - b) or 1
        x += (x - a) / d * .4 + rnd.uniform(-.1, .1); y += (y - b) / d * .4 + rnd.uniform(-.1, .1)
    placed[p["parent"]].append((x, y, z, r, p["dims"][2]))
    return x, y


for p in parts:
    if p["tier"] == "special":
        p["exploded"] = [p["x"] + p["shift"][0], p["y"] + p["shift"][1], p["z"] + p["lift"]]; p["exploded_rot"] = [0, 0, p["rot"]]
        p["group"] = "stack"; continue
    top = GAP[p["parent"]] - p["dims"][2] - 2.5
    if p in sides:
        s = 1 if p["x"] > 0 else -1
        x, y, z = s * rnd.uniform(46.5, 54), p["y"] * 1.12, rnd.uniform(.05, .85) * top
        p["group"], tilt = "perimeter", 9
    elif p in depth:
        s = 1 if p["y"] > 0 else -1
        x, y, z = p["x"] * 1.06, s * rnd.uniform(30.5, 38), rnd.uniform(.1, .8) * top
        p["group"], tilt = "depth", 9
    else:
        base = {"small": .62, "medium": .42, "large": .26, }[p["tier"]]
        x, y, z = p["x"] * 1.03, p["y"] * 1.03, (base + rnd.uniform(-.2, .3)) * top
        if p["mesh"] == "pin":
            z = 7.5 if p["parent"] == "b1" else 5.0; x, y = p["x"], p["y"]
        p["group"], tilt = "between", 2.5
    if p["mesh"] != "pin":
        x, y = settle(p, x, y, z)
    p["exploded"] = [round(x, 3), round(y, 3), round(z, 3)]
    p["exploded_rot"] = [round(rnd.uniform(-tilt, tilt), 2), round(rnd.uniform(-tilt, tilt), 2), p["rot"] + round(rnd.uniform(-tilt, tilt), 2)]
    if p["mesh"] == "pin":
        p["exploded_rot"] = [0, 0, p["rot"]]

# ------------------------------------------------------------------ timing
OUT = {"small": (131, 143, 24, 30), "medium": (146, 156, 24, 30), "large": (160, 166, 22, 24)}
BACK = {"b3": (223, 240), "b2": (243, 262), "b1": (260, 279)}
for p in parts:
    if p["tier"] == "special":
        w = p["windows"]
    else:
        a, b, d0, d1 = OUT[p["tier"]]
        # disassembly sweeps outward from the processor
        k = min(1, math.hypot(p["x"] / HW, p["y"] / HH) / 1.3)
        s = round(a + k * (b - a) + rnd.uniform(-1, 1)); e = min(190, s + rnd.randint(d0, d1))
        lo, hi = BACK[p["parent"]]
        if p["group"] != "between" and p["tier"] == "small":
            r0 = rnd.randint(211, 217); r1 = r0 + rnd.randint(15, 20)
        else:
            t = {"small": .15, "medium": .5, "large": .8}[p["tier"]] + rnd.uniform(-.15, .2)
            if p["mesh"] == "pin":
                t = 1.15 + .02 * (len(p["id"]) % 3)
            r1 = round(lo + t * (hi - lo)); r0 = max(211, r1 - rnd.randint(14, 19))
        w = (max(131, s), e, r0, r1)
    p["disassembly"], p["reassembly"] = [w[0], w[1]], [w[2], w[3]]
    p["insertion_axis"], p["clearance"], p["trajectory"], p["priority"] = [0, 0, -1], 2.4, "lift, travel, align, insert", w[3]
    for k in ("windows", "shift", "lift"):
        p.pop(k, None)

# ------------------------------------------------------------------- traces
def line(b, pts, w=.2, via=None):
    traces[b].append(("line", pts, w))
    if via:
        traces[b].append(("via", pts[-1], via))


def fan(b, cx, cy, hw, hh, nx, ny, pitch, reach, w=.2):
    for s in (-1, 1):
        for i in range(ny):                                  # left / right
            o = (i - (ny - 1) / 2); y = cy + o * pitch; x = cx + s * hw
            run = 2.5 + (ny / 2 - abs(o)) * .75; jog = o * pitch * 1.05
            end = cx + s * (reach[0] - (abs(o) * 7919 % 5) * 1.6)
            line(b, [(x, y), (x + s * run, y), (x + s * (run + abs(jog)), y + jog), (end, y + jog)], w, .42)
        for i in range(nx):                                  # top / bottom
            o = (i - (nx - 1) / 2); x = cx + o * pitch; y = cy + s * hh
            run = 1 + (nx / 2 - abs(o)) * .45; jog = o * pitch * .95
            line(b, [(x, y), (x, y + s * run), (x + jog, y + s * (run + abs(jog))), (x + jog, cy + s * (reach[1] - (i % 3) * 1.0))], w, .42)


def coil(b, turns, pitch, w, inset):
    for i in range(turns):
        d = inset + i * pitch
        traces[b].append(("rect", (HW - d, HH - d, max(.6, 3.2 - i * pitch)), w))


coil("b1", 5, .8, .42, 1.5)
fan("b1", 0, 0, 6.3, 4.2, 14, 9, .8, (30, 17)); fan("b2", 0, 0, 9.4, 9.4, 20, 18, .82, (38, 22)); fan("b3", 0, 0, 6.6, 5.2, 14, 11, .85, (38, 21))
for b in traces:
    for p in [q for q in loose if q["parent"] == b]:         # pads and short escapes under every part
        w, h = fp(p["mesh"], p["rot"])
        horiz = w >= h
        ends = [(-1, 0), (1, 0)] if horiz else [(0, -1), (0, 1)]
        if p["mesh"] in ("soic8", "soic14", "qfp", "qfn", "bga_l", "term"):
            k = max(3, int(p["dims"][0] / 1.27))
            for i in range(k):
                o = (i - (k - 1) / 2) * 1.27
                for s in (-1, 1):
                    q = (p["x"] + o, p["y"] + s * (h / 2 - .1)) if p["rot"] % 180 == 0 else (p["x"] + s * (w / 2 - .1), p["y"] + o)
                    traces[b].append(("pad", q, (.62, .95) if p["rot"] % 180 == 0 else (.95, .62)))
                    d = (0, s) if p["rot"] % 180 == 0 else (s, 0)
                    L = 1.0 + (i % 3) * .6
                    q2 = (q[0] + d[0] * L, q[1] + d[1] * L)
                    line(b, [q, q2, (q2[0] + (d[0] or .7) * .9, q2[1] + (d[1] or .7) * .9)], .15, .26)
        elif p["mesh"] == "pin":
            traces[b].append(("via", (p["x"], p["y"]), .5))
        else:
            for ex, ey in ends:
                q = (p["x"] + ex * w * .36, p["y"] + ey * h * .36)
                traces[b].append(("pad", q, (w * .36, h * .95) if horiz else (w * .95, h * .36)))
                L = rnd.uniform(1.2, 3.2)
                q2 = (q[0] + ex * (w * .2 + L * .5), q[1] + ey * (h * .2 + L * .5)); t = rnd.choice((-1, 1)) * L * .6
                line(b, [q, q2, (q2[0] + (ex * abs(t) if ex else t), q2[1] + (ey * abs(t) if ey else t))], .15, .26)
for i in range(11):
    for j in range(9):
        traces["b3"].append(("via", ((i - 5) * .85, (j - 4) * .85), .27)); traces["b2"].append(("via", ((i - 5) * 1.3, (j - 4) * 1.5), .3))
        traces["b1"].append(("via", ((i - 5) * .8, (j - 4) * .7), .16)) if (i in (0, 10) or j in (0, 8)) else None
for i in range(14):
    for j in range(5):
        traces["b3"].append(("via", (36.8 + (j - 2) * .8, -8 + (i - 7) * .8), .2)); traces["b3"].append(("via", (22 + (i - 7) * .8, -17.4 + (j - 2) * .55), .16))


def svg(b, px=60):
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{round(C.BOARD_W * px)}" height="{round(C.BOARD_H * px)}" viewBox="{-HW} {-HH} {C.BOARD_W} {C.BOARD_H}">'
           f'<rect x="{-HW}" y="{-HH}" width="100%" height="100%" fill="#000"/><g transform="scale(1,-1)" stroke-linejoin="round" stroke-linecap="round" fill="none" stroke="#fff">']
    for kind, a, w in traces[b]:
        if kind == "line":
            out.append(f'<polyline stroke-width="{w}" stroke="#ccc" points="' + " ".join(f"{x:.3f},{y:.3f}" for x, y in a) + '"/>')
        elif kind == "via":
            out.append(f'<circle cx="{a[0]:.3f}" cy="{a[1]:.3f}" r="{w}" fill="#fff" stroke="none"/><circle cx="{a[0]:.3f}" cy="{a[1]:.3f}" r="{w * .42:.3f}" fill="#000" stroke="none"/>')
        elif kind == "pad":
            out.append(f'<rect x="{a[0] - w[0] / 2:.3f}" y="{a[1] - w[1] / 2:.3f}" width="{w[0]:.3f}" height="{w[1]:.3f}" rx=".08" fill="#fff" stroke="none"/>')
        else:
            out.append(f'<rect x="{-a[0]:.3f}" y="{-a[1]:.3f}" width="{2 * a[0]:.3f}" height="{2 * a[1]:.3f}" rx="{a[2]:.3f}" stroke-width="{w}"/>')
    return "".join(out) + "</g></svg>"


if __name__ == "__main__":
    os.makedirs(C.TEX, exist_ok=True)
    json.dump(parts, open(os.path.join(C.HERE, "registry.json"), "w"), indent=1)
    for b in traces:
        s = os.path.join(C.TEX, f"{b}.svg"); open(s, "w").write(svg(b))
        subprocess.run(["rsvg-convert", "--unlimited", s, "-o", os.path.join(C.TEX, f"{b}-traces.png")], check=True)
    g = [p.get("group") for p in parts]
    print(len(parts), "parts", {k: g.count(k) for k in set(g)}, {b: sum(p["parent"] == b for p in parts) for b in used})
