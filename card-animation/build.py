"""Builds the whole scene:  blender -b --factory-startup -P build.py"""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import config as C, materials, parts as P

bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.unit_settings.system = "METRIC"; S.unit_settings.scale_length = .001; S.unit_settings.length_unit = "MILLIMETERS"
S.frame_start, S.frame_end = 1, C.FRAMES; S.render.fps = 30


def coll(name, parent=None):
    c = bpy.data.collections.new(name); (parent or S.collection).children.link(c); return c


MASTER = coll("CREDIFY_MASTER")
CAM, PROD, LIGHT, ENV = (coll(n, MASTER) for n in ("CAMERA_RIG", "PRODUCT_MASTER", "STUDIO_LIGHTING", "ENVIRONMENT"))


def obj(name, data=None, parent=None, loc=(0, 0, 0), col=PROD):
    o = bpy.data.objects.new(name, data); col.objects.link(o); o.parent = parent; o.location = loc; return o


def curves(o):
    return o.animation_data.action.layers[0].strips[0].channelbags[0].fcurves


def key(o, path, keys, index=-1, smooth=True):
    for f, v in keys.items():
        if index >= 0:
            getattr(o, path)[index] = v
        else:
            setattr(o, path, v)
        o.keyframe_insert(path, index=index, frame=f)
    for fc in curves(o):
        if fc.data_path == path:
            for k in fc.keyframe_points:
                k.interpolation = "BEZIER"; k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED" if smooth else "AUTO"
            fc.update()


deg = math.radians
m = materials.make_all(); L = P.library(m)
# ---------------------------------------------------------------- product rig
yaw = obj("Presentation_Yaw"); tilt = obj("Presentation_Rig", None, yaw); lean = obj("Presentation_Lean", None, tilt); spin = obj("Rotation_360_Rig", None, lean)
lean.rotation_mode = "ZYX"
key(yaw, "rotation_euler", {f: deg(v) for f, v in C.YAW.items()}, 2); key(tilt, "rotation_euler", {f: deg(v) for f, v in C.TILT.items()}, 0)
key(lean, "rotation_euler", {f: tuple(map(deg, v)) for f, v in C.LEAN.items()}); key(spin, "rotation_euler", {f: deg(v) for f, v in C.SPIN.items()}, 1, False)
for fc in curves(spin):                                       # ease in and out, steady through the middle
    for k in (fc.keyframe_points[0], fc.keyframe_points[-1]):
        k.handle_left_type = k.handle_right_type = "AUTO_CLAMPED"

corners = [(x, y) for x in (-C.BOARD_W / 2 + 3, C.BOARD_W / 2 - 3) for y in (-C.BOARD_H / 2 + 3, C.BOARD_H / 2 - 3)]
holes = [P.circle(x, y, 1.05) for x, y in corners]
outline, E = P.rounded(C.BOARD_W, C.BOARD_H, C.BOARD_R), C.EMV
layers = {
    "front": ("Titanium_Front", P.plate("Titanium_Front", [P.rounded(C.CARD_W, C.CARD_H, C.CARD_R), P.rounded(E["w"], E["h"], E["r"], E["x"], E["y"])], 0, C.T_FRONT, (m["front"], m["inner"], m["edge"]), .12, 4)),
    "b1": ("Circuit_Board_01", P.plate("Circuit_Board_01", [outline], 0, C.T_BOARD, (m["b1"], m["epoxy2"], m["epoxy2"]), .02, 1)),
    "b2": ("Circuit_Board_02", P.plate("Circuit_Board_02", [outline] + holes, 0, C.T_BOARD, (m["b2"], m["epoxy2"], m["gold"]), .02, 1)),
    "b3": ("Circuit_Board_03", P.plate("Circuit_Board_03", [outline] + holes, 0, C.T_BOARD, (m["b3"], m["epoxy2"], m["epoxy2"]), .02, 1)),
    "tray": ("Titanium_Back", P.tray_mesh(m)),
}
node, mount = {}, {}
for k, (name, me) in layers.items():
    c = coll(name, PROD); o = obj(name, me, spin, (0, 0, C.LAYER_Z[k]), c); node[k] = o
    key(o, "location", {f: C.LAYER_Z[k] + v for f, v in C.LAYERS[k].items()}, 2)
    top = 0 if k == "front" else C.T_FLOOR + .03 if k == "tray" else C.T_BOARD
    mount[k] = obj(name + "_Parts", None, o, (0, 0, top), c)

# --------------------------------------------------------------- loose parts
reg = json.load(open(os.path.join(C.HERE, "registry.json")))
tall = {k: 0 for k in node}
for p in reg:
    k = p["parent"]; o = obj(p["id"], L[p["mesh"]], mount[k], (p["x"], p["y"], p["z"]), bpy.data.collections[layers[k][0]])
    for a, v in (("component_id", p["id"]), ("category", p["category"]), ("priority", p["priority"])):
        o[a] = v
    if k != "front":
        tall[k] = max(tall[k], p["z"] + p["dims"][2])
    M, X = (p["x"], p["y"], p["z"]), p["exploded"]; r0, r1 = (0, 0, deg(p["rot"])), tuple(map(deg, p["exploded_rot"]))
    (d0, d1), (a0, a1) = p["disassembly"], p["reassembly"]
    lift = min(p["clearance"], max(.3, (X[2] - M[2]) * .5)); up = (M[0], M[1], M[2] + lift)
    dl, al = round(d0 + (d1 - d0) * .28), round(a0 + (a1 - a0) * .74)
    key(o, "location", {d0: M, dl: up, d1: X, a0: X, al: up, a1: M}); key(o, "rotation_euler", {dl: r0, d1: r1, a0: r1, al: r0})

# When the stack is shut the parts have only GAP_CLOSED of room, so their height follows the
# space above them during the last ~2 mm of travel, where the layer above already hides them.
above = {"tray": "b3", "b3": "b2", "b2": "b1", "b1": "front"}
bottom = lambda k, f: next(fc for fc in curves(node[k]) if fc.data_path == "location").evaluate(f)
for k, up in above.items():
    base = mount[k].location.z; prev = None
    for f in list(range(79, 135)) + list(range(314, 358)):
        room = bottom(up, f) - bottom(k, f) - base - .012
        s = max(.004, min(1, room / tall[k]))
        mount[k].scale.z = s; mount[k].keyframe_insert("scale", index=2, frame=f)
    for kp in next(fc for fc in curves(mount[k]) if fc.data_path == "scale").keyframe_points:
        kp.interpolation = "LINEAR"

# -------------------------------------------------------------------- camera
orbit = obj("Orbit_Control", col=CAM); elev = obj("Camera_Elevation", None, orbit, col=CAM)
cd = bpy.data.cameras.new("Camera"); cd.lens = C.LENS; cd.clip_start, cd.clip_end = 10, 5000; cam = obj("Camera", cd, elev, col=CAM); S.camera = cam
key(orbit, "rotation_euler", {f: deg(v[0]) for f, v in C.CAMERA.items()}, 2); key(elev, "rotation_euler", {f: deg(90 - v[1]) for f, v in C.CAMERA.items()}, 0)
key(cam, "location", {f: v[2] * C.LENS / 36 for f, v in C.CAMERA.items()}, 2); key(orbit, "location", {f: v[3] for f, v in C.CAMERA.items()}, 2)

# -------------------------------------------------------------------- lights
def area(name, at, size, power, look=(0, 0, 0), color=(1, 1, 1), spread=180):
    from mathutils import Vector
    d = bpy.data.lights.new(name, "AREA"); d.shape = "RECTANGLE"; d.size, d.size_y = size; d.energy = power * 1e5; d.color = color; d.spread = deg(spread)
    o = obj(name, d, None, at, LIGHT); o.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler(); o.visible_camera = False
    return o


area("Primary_Softbox", (-210, -260, 330), (260, 200), 7.0, color=(1, .985, .96))
area("Secondary_Fill", (260, -380, 120), (200, 200), 1.6, color=(.93, .96, 1))
area("Left_Strip", (-330, 60, 40), (24, 420), 6.0); area("Right_Strip", (330, 20, 60), (24, 420), 8.0)
top = area("Top_Strip", (-60, 330, 250), (34, 260), 5.0)
area("Rear_Softbox", (-140, 420, 300), (200, 120), .9, color=(.95, .97, 1))
area("Rear_Rim", (40, 380, -10), (300, 40), 5.0)
elec = area("Electronic_Fill", (0, -330, 20), (320, 110), 7.0, color=(1, .95, .88))
hero = area("Hero_Sweep", (-335, -190, 95), (40, 260), 4.0)
under = area("Lower_Rim", (0, -150, -300), (320, 40), 5.0)
last = area("Final_Sweep", (-90, -480, 110), (26, 320), 4.5)
key(top, "location", {1: -60, 36: -230, 80: -70, 130: -30, 190: -70, 210: 60, 291: 20, 316: -20, 355: -200, 381: 160, 450: -40}, 0)
key(top, "location", {130: 250, 186: 400, 262: 400, 291: 250}, 2)
for f, e in {84: 0, 132: 7e5, 184: 14e5, 262: 14e5, 291: 7e5, 316: 7e5, 350: 0, 382: 0, 393: 9e5, 402: 0, 413: 0, 421: 6e5, 429: 0}.items():         # only on while the card is open
    elec.data.energy = e; elec.data.keyframe_insert("energy", frame=f)
for f, e in {380: 0, 400: 5e5}.items():
    under.data.energy = e; under.data.keyframe_insert("energy", frame=f)
key(hero, "location", {1: -190, 60: -60}, 1); key(last, "location", {400: -260, 435: -110, 450: -60}, 0)
for o in LIGHT.objects:                                       # only the main softbox touches the floor, so it stays dark and mirrors the product
    if o.name != "Primary_Softbox":
        o.light_linking.receiver_collection = PROD

# --------------------------------------------------------------- environment
fl = P.plate("Ground_Surface", [P.circle(0, 0, 160, 96)], -.5, 0, (materials.floor(),) * 3, .01, 1); obj("Ground_Surface", fl, None, (0, 0, C.FLOOR_Z), ENV)
w = bpy.data.worlds.new("Reflection_Environment"); S.world = w; t = w.node_tree; t.nodes.clear()
N = lambda k, **kw: [setattr(n := t.nodes.new(k), a, b) for a, b in kw.items()] and n if kw else t.nodes.new(k)
win = N("ShaderNodeTexCoord"); mp = N("ShaderNodeMapping"); mp.inputs["Location"].default_value = (-.5 / .62, -.55 / .62, 0); mp.inputs["Scale"].default_value = (1 / .62, 1 / .62, 0)
ln = N("ShaderNodeVectorMath", operation="LENGTH"); mr = N("ShaderNodeMapRange", interpolation_type="SMOOTHERSTEP"); mr.inputs["From Max"].default_value = .72; mr.inputs["To Min"].default_value = 1; mr.inputs["To Max"].default_value = 0
glow = N("ShaderNodeBackground"); amb = N("ShaderNodeBackground"); mx = N("ShaderNodeMixShader"); lp = N("ShaderNodeLightPath"); mul = N("ShaderNodeMath", operation="MULTIPLY"); out = N("ShaderNodeOutputWorld")
glow.inputs[0].default_value = (.70, .80, 1, 1); mul.inputs[1].default_value = .05; amb.inputs[0].default_value = (.8, .88, 1, 1); amb.inputs[1].default_value = .035
for a, b in ((win.outputs["Window"], mp.inputs[0]), (mp.outputs[0], ln.inputs[0]), (ln.outputs["Value"], mr.inputs["Value"]), (mr.outputs[0], mul.inputs[0]), (mul.outputs[0], glow.inputs[1]),
             (lp.outputs["Is Camera Ray"], mx.inputs[0]), (amb.outputs[0], mx.inputs[1]), (glow.outputs[0], mx.inputs[2]), (mx.outputs[0], out.inputs[0])):
    t.links.new(a, b)

S.render.engine = "CYCLES"; c = S.cycles
c.max_bounces, c.glossy_bounces, c.diffuse_bounces, c.transmission_bounces, c.transparent_max_bounces = 10, 6, 3, 2, 8
c.sample_clamp_indirect = 6; c.blur_glossy = .5; c.use_adaptive_sampling = True; c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.denoising_use_gpu = True; c.seed = C.SEED
S.render.use_motion_blur = False; S.render.use_persistent_data = True
S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"
bpy.ops.outliner.orphans_purge(do_recursive=True)
out = os.path.join(C.WORK, "credify-card.blend"); os.makedirs(C.WORK, exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
print("BUILT", len(reg), "parts,", len(bpy.data.objects), "objects, faces", sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH"), "tallest", tall)
