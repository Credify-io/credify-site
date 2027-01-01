"""Resumable renderer.  blender -b <scene.blend> -P render.py -- <pass> [frames|test|between]

Finished frames are skipped, so stop and restart at will. PNG is 16 bit.
"""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import config as C

a = sys.argv[sys.argv.index("--") + 1:]; name = a[0]; P = C.PASSES[name]; S = bpy.context.scene
prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "METAL"; prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
S.cycles.device = "GPU"; S.render.resolution_x, S.render.resolution_y = P["res"]; S.render.resolution_percentage = int(os.environ.get("SCALE", 100))
S.cycles.samples, S.cycles.adaptive_threshold = P["samples"], P["noise"]
i = S.render.image_settings; i.file_format = "PNG"; i.color_mode = "RGB"; i.color_depth = "16"; i.compression = 30
if P.get("phone"):                                        # same take, reframed: only the camera keys change
    import math
    def rekey(o, path, index, f):
        for fc in bpy.data.objects[o].animation_data.action.layers[0].strips[0].channelbags[0].fcurves:
            if fc.data_path == path and fc.array_index == index:
                for k in fc.keyframe_points:
                    k.co.y = f(C.PHONE[round(k.co.x)])
                fc.update()
    rekey("Camera_Elevation", "rotation_euler", 0, lambda v: math.radians(90 - v[0]))
    rekey("Camera", "location", 2, lambda v: v[1] * C.LENS / 36); rekey("Orbit_Control", "location", 2, lambda v: v[2])
if len(a) > 1 and a[1] == "sweep":                      # the two live poses with the highlight moved to either side
    out = os.path.join(C.WORK, name); os.makedirs(out, exist_ok=True)
    for f, alts in C.SWEEP.items():
        S.frame_set(f); lamp = bpy.data.objects["Hero_Sweep" if f == 1 else "Final_Sweep"]
        for k, d in alts.items():
            lamp.delta_location = d; S.render.filepath = os.path.join(out, f"sweep-{f:04d}-{k}.png"); bpy.ops.render.render(write_still=True)
        lamp.delta_location = (0, 0, 0)
    sys.exit()
frames = C.TEST_FRAMES if len(a) > 1 and a[1] == "test" else C.between() if len(a) > 1 and a[1] == "between" else [float(x) for x in a[1].split(",")] if len(a) > 1 else sorted({*range(1, C.FRAMES + 1, P["step"]), C.FRAMES})
out = os.path.join(C.WORK, name); os.makedirs(out, exist_ok=True); t0 = time.time(); done = 0
for f in frames:
    path = os.path.join(out, f"frame-{int(f):04d}.png" if f == int(f) else f"frame-{f:07.2f}.png")
    if os.path.exists(path) and not os.environ.get("FORCE"):
        continue
    t = time.time(); S.frame_set(int(f), subframe=f - int(f)); S.render.filepath = path + ".part.png"; bpy.ops.render.render(write_still=True)
    os.replace(path + ".part.png", path); done += 1
    print(f"FRAME {f} {time.time() - t:.1f}s  avg {(time.time() - t0) / done:.1f}s", flush=True)
