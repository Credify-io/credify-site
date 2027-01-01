"""Where the card's five layers are on screen, for every rendered frame.  blender -b <scene.blend> -P track.py

Writes track.json: per layer a box (min and max corner, in the layer's own space, including the
parts sitting on it), and per frame and layer the 4x4 matrix from that space to clip space (row
by row). js/card-film-warp.js uses it to move a rendered picture to any position between frames.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bpy
from mathutils import Vector
import config as C

S = bpy.context.scene
NAMES = ["Titanium_Front", "Circuit_Board_01", "Circuit_Board_02", "Circuit_Board_03", "Titanium_Back"]
layers = [bpy.data.objects[n] for n in NAMES]


def rides_on(o, name):
    while o:
        if o.name in (name, name + "_Parts"):
            return True
        o = o.parent
    return False


def matrices(frame):
    S.frame_set(int(frame), subframe=frame - int(frame))
    dg = bpy.context.evaluated_depsgraph_get(); cam = S.camera.evaluated_get(dg)
    view = cam.calc_matrix_camera(dg, x=1920, y=1080) @ cam.matrix_world.inverted()
    return [float(f"{v:.5g}") for o in layers for row in view @ o.evaluated_get(dg).matrix_world for v in row]


matrices(C.FRAMES)                                      # everything seated
boxes = []
for o in layers:
    back = o.matrix_world.inverted()
    pts = [back @ p.matrix_world @ Vector(c) for p in S.objects if p.type == "MESH" and rides_on(p, o.name) for c in p.bound_box]
    boxes.append([[round(f(p[i] for p in pts), 3) for i in range(3)] for f in (min, max)])
    print("LAYER", o.name, len(pts) // 8, boxes[-1])
frames = sorted([*range(1, C.FRAMES + 1), *C.between()])
json.dump(dict(boxes=boxes, frames={f"{f:g}": matrices(f) for f in frames}), open(os.path.join(HERE, "track.json"), "w"), separators=(",", ":"))
print("TRACK", len(frames))
