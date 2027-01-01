"""Geometry QA: counts, seating, and part-to-part collisions along every path.  blender -b <scene> -P check.py"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json, bpy
from mathutils import Vector
import config as C
S = bpy.context.scene; reg = json.load(open(os.path.join(C.HERE, "registry.json"))); hits = {}
def boxes(k):
    out = []
    for p in reg:
        if p["parent"] != k: continue
        o = bpy.data.objects[p["id"]]; b = [o.matrix_basis @ Vector(c) for c in o.bound_box]
        out.append((p["id"], [min(v[i] for v in b) + .06 for i in range(3)], [max(v[i] for v in b) - .06 for i in range(3)]))
    return out
for f in list(range(131, 191, 3)) + list(range(211, 291, 3)):
    S.frame_set(f)
    for k in ("b1", "b2", "b3", "tray"):
        B = [b for b in boxes(k) if b[0] not in ("antenna", "cpu-frame")]
        for i in range(len(B)):
            for j in range(i):
                if all(B[i][1][a] < B[j][2][a] and B[j][1][a] < B[i][2][a] for a in range(3)):
                    hits.setdefault((B[j][0], B[i][0]), []).append(f)
for f in (80, 130, 290, 315, 355, 450):
    S.frame_set(f); off = max(((bpy.data.objects[p["id"]].location - Vector((p["x"], p["y"], p["z"]))).length for p in reg))
    print("SEATED", f, "worst offset mm", round(off, 5))
n = {k: max(v) - min(v) for k, v in hits.items()}
print("COLLIDING PAIRS", len(hits)); [print(" ", k, v[:12]) for k, v in sorted(hits.items(), key=lambda x: -len(x[1]))[:40]]
