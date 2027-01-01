"""How far things move on screen between frames.  blender -b <scene.blend> -P motion.py

Writes motion.json: for each step n to n+1, the distance in pixels at 1920 wide (98th
percentile over the corners of every part). render.py uses it to add in-between frames
where a step is too big to look smooth; web.py uses it to spread the scroll evenly.
"""
import json, os
import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
S = bpy.context.scene
W, H = 1920, 1080
S.render.resolution_x, S.render.resolution_y = W, H
parts = [o for o in S.objects if o.type == "MESH" and not o.hide_render and max(o.dimensions) < 200]   # not the floor


def corners(frame):
    S.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get(); cam = S.camera.evaluated_get(dg)
    view = [world_to_camera_view(S, cam, o.evaluated_get(dg).matrix_world @ Vector(c)) for o in parts for c in o.bound_box]
    return np.array([(v.x * W, v.y * H) for v in view])


pts = np.array([corners(f) for f in range(1, S.frame_end + 1)])
step = np.percentile(np.linalg.norm(np.diff(pts, axis=0), axis=2), 98, axis=1)
json.dump([round(float(d), 2) for d in step], open(os.path.join(HERE, "motion.json"), "w"))
print("STEPS", len(step), "largest", step.max().round(1))
