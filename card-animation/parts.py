"""Mesh library: every part is real geometry with small bevels. Origins sit at the mounting face."""
import math
import bpy, bmesh
from mathutils import Matrix, Vector
import config as C


class Builder:
    def __init__(self, name):
        self.name, self.bm, self.mats = name, bmesh.new(), []

    def _slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def _finish(self, geom, mat, matrix):
        i = self._slot(mat)
        verts = [v for v in geom if isinstance(v, bmesh.types.BMVert) and v.is_valid]
        bmesh.ops.transform(self.bm, matrix=matrix, verts=verts)
        for f in {f for v in verts for f in v.link_faces}:
            f.material_index = i; f.smooth = False

    def box(self, l, w, h, mat, at=(0, 0, 0), bevel=.05, seg=2, rx=0, top=1.0):
        before = set(self.bm.verts)
        bmesh.ops.create_cube(self.bm, size=1)
        new = [v for v in self.bm.verts if v not in before]
        for v in new:
            k = top if v.co.z > 0 else 1
            v.co = Vector((v.co.x * l * k, v.co.y * w * k, (v.co.z + .5) * h))
        if bevel:
            edges = list({e for v in new for e in v.link_edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=min(bevel, h * .35, w * .3), segments=seg, affect="EDGES", profile=.6)
        new = [v for v in self.bm.verts if v not in before]
        self._finish(new, mat, Matrix.Translation(at) @ Matrix.Rotation(rx, 4, "X"))
        return self

    def cyl(self, r1, r2, h, mat, at=(0, 0, 0), n=20):
        before = set(self.bm.verts)
        bmesh.ops.create_cone(self.bm, cap_ends=True, segments=n, radius1=r1, radius2=r2, depth=h)
        self._finish([v for v in self.bm.verts if v not in before], mat, Matrix.Translation((at[0], at[1], at[2] + h / 2)))
        return self

    def leads(self, n, pitch, y, h, mat, side=1, axis="x", wide=.42):
        """gull-wing legs: shoulder, drop, foot"""
        for i in range(n):
            o = (i - (n - 1) / 2) * pitch
            for (l, w, t, py, pz) in ((wide, .5, .13, y + .18, h * .5), (wide, .13, h * .5 + .06, y + .46, .0), (wide, .55, .13, y + .72, 0)):
                at = (o, side * py, pz); size = (l, w, t)
                if axis == "y":
                    at, size = (side * py, o, pz), (w, l, t)
                self.box(*size, mat, at, bevel=.03, seg=1)
        return self

    def mesh(self):
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me); self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        return me


def rounded(w, h, r, cx=0, cy=0, n=14):
    pts = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + sx * (w / 2 - r) + r * math.cos(a), cy + sy * (h / 2 - r) + r * math.sin(a)))
    return pts


def circle(x, y, r, n=24):
    return [(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def plate(name, loops, z0, z1, mats, bevel=.06, seg=3):
    """extruded outline with holes; mats = (top, bottom, edge)"""
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "2D"; cu.fill_mode = "BOTH"
    cu.extrude = max((z1 - z0) / 2 - bevel, 1e-4); cu.bevel_depth = bevel; cu.bevel_resolution = seg; cu.offset = -bevel
    for pts in loops:
        s = cu.splines.new("POLY"); s.points.add(len(pts) - 1); s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, pts):
            p.co = (x, y, 0, 1)
    ob = bpy.data.objects.new(name, cu)
    me = bpy.data.meshes.new_from_object(ob)
    bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    me.name = name; me.transform(Matrix.Translation((0, 0, (z0 + z1) / 2)))
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    for f in me.polygons:
        f.material_index = 0 if f.normal.z > .995 else 1 if f.normal.z < -.995 else 2
        f.use_smooth = abs(f.normal.z) < .995
    return me


def join(name, meshes):
    bm = bmesh.new(); mats = []
    for me in meshes:
        n0 = len(bm.faces); bm.from_mesh(me); bm.faces.ensure_lookup_table()
        remap = []
        for m in me.materials:
            if m not in mats:
                mats.append(m)
            remap.append(mats.index(m))
        for f in bm.faces[n0:]:
            f.material_index = remap[f.material_index]
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free()
    for m in mats:
        out.materials.append(m)
    return out


def tray_mesh(m):
    outer = plate("t", [rounded(C.CARD_W, C.CARD_H, C.CARD_R)], 0, C.T_TRAY, (m["edge"], m["back"], m["edge"]), .16, 4)
    rim = .95
    cav = plate("c", [rounded(C.CARD_W - 2 * rim, C.CARD_H - 2 * rim, C.CARD_R - rim + .1)], C.T_FLOOR, 3, (m["inner"],) * 3, .03, 1)
    a, b = bpy.data.objects.new("a", outer), bpy.data.objects.new("b", cav)
    for o in (a, b):
        bpy.context.scene.collection.objects.link(o)
    mod = a.modifiers.new("cut", "BOOLEAN"); mod.object = b; mod.operation = "DIFFERENCE"; mod.solver = "EXACT"; mod.material_mode = "TRANSFER"
    me = bpy.data.meshes.new_from_object(a.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for o in (a, b):
        bpy.data.objects.remove(o)
    z = C.T_FLOOR
    ribs = [plate("r", [rounded(w, h, .3, x, y, 4)], z - .01, z + t, (m["inner"],) * 3, .02, 1) for w, h, x, y, t in
            ((24, 14, -24, -12, .03), (15, 6, -20, 7, .025), (30, 20, 20, -5, .03), (9, 5, 32, 17, .03), (13, 4, -3, -16, .025), (22, 9, 8, 17, .03), (4, 10, -38, 2, .03))]
    return join("tray", [me] + ribs)


def library(m):
    L = {}
    def soic(name, n, l, marks=True):
        b = Builder(name); h = 1.12
        b.box(l, 3.9, h, m["epoxy"], (0, 0, .13), .07, 2, top=.97)
        for s in (-1, 1):
            b.leads(n // 2, 1.27, 1.95, h, m["tin"], s)
        b.cyl(.22, .22, .012, m["mark"], (-l / 2 + .7, -1.2, .13 + h - .002))
        for i, w in enumerate((l * .5, l * .36)):
            b.box(w, .22, .01, m["mark"], (.2, .45 - i * .6, .13 + h - .002), 0)
        return b.mesh()
    L["soic8"], L["soic14"] = soic("soic8", 8, 5.0), soic("soic14", 12, 8.2)
    b = Builder("qfp"); b.box(5, 5, .92, m["epoxy"], (0, 0, .12), .07, 2, top=.97)
    for s in (-1, 1):
        b.leads(9, .5, 2.4, .85, m["tin"], s, "x", .22); b.leads(9, .5, 2.4, .85, m["tin"], s, "y", .22)
    b.cyl(.2, .2, .012, m["mark"], (-1.8, -1.8, 1.038)); b.box(2.4, .2, .01, m["mark"], (0, .5, 1.038), 0); b.box(1.7, .2, .01, m["mark"], (0, -.1, 1.038), 0)
    L["qfp"] = b.mesh()
    b = Builder("qfn"); b.box(4.6, 4.6, .68, m["epoxy2"], (0, 0, .06), .05)
    for i in range(7):
        for s in (-1, 1):
            b.box(.28, .5, .22, m["gold"], ((i - 3) * .55, s * 2.1, 0), .02, 1); b.box(.5, .28, .22, m["gold"], (s * 2.1, (i - 3) * .55, 0), .02, 1)
    b.cyl(.2, .2, .012, m["mark"], (-1.6, -1.6, .738)); L["qfn"] = b.mesh()
    b = Builder("sot"); b.box(2.9, 1.5, .85, m["epoxy"], (0, 0, .1), .06)
    for x, s in ((-.95, -1), (.95, -1), (0, 1)):
        b.box(.45, .75, .14, m["tin"], (x, s * .98, 0), .03, 1)
    L["sot"] = b.mesh()
    b = Builder("bga_l"); b.box(11.5, 7.2, .3, m["substrate"], (0, 0, .15), .03); b.box(10.9, 6.6, .55, m["epoxy2"], (0, 0, .45), .08)
    for i in range(12):
        for j in (-3.1, -2.3, 2.3, 3.1):
            b.cyl(.2, .2, .16, m["tin"], ((i - 5.5) * .9, j, 0), 10)
    b.box(4.6, .3, .01, m["mark"], (-1.8, 1.2, .998), 0); b.box(3.2, .3, .01, m["mark"], (-2.5, .4, .998), 0); L["bga_l"] = b.mesh()
    def cap(name, l, w, h, body):
        b = Builder(name); e = l * .22
        b.box(l - 2 * e + .04, w * .97, h * .97, body, (0, 0, h * .01), .05)
        for s in (-1, 1):
            b.box(e, w, h, m["silver"], (s * (l - e) / 2, 0, 0), .09, 3)
        return b.mesh()
    L["capL"], L["capM"], L["capS"] = cap("capL", 3.0, 1.9, 1.5, m["ceramic_tan"]), cap("capM", 2.0, 1.25, 1.05, m["ceramic_brown"]), cap("capS", 1.3, .75, .65, m["ceramic_tan"])
    def res(name, l, w, h):
        b = Builder(name); e = l * .18
        b.box(l - .1, w * .98, h * .8, m["alumina"], (0, 0, .02), .03); b.box(l - 2 * e, w * .9, .06, m["epoxy"], (0, 0, h * .8), .02, 1)
        for s in (-1, 1):
            b.box(e, w, h, m["silver"], (s * (l - e) / 2, 0, 0), .05)
        return b.mesh()
    L["resM"], L["resS"] = res("resM", 2.0, 1.2, .5), res("resS", 1.3, .7, .4)
    L["can"] = join("can", [plate("a", [rounded(3.6, 2.5, .5)], .0, .16, (m["gold"],) * 3, .03, 1), plate("b", [rounded(3.3, 2.2, .45)], .16, .85, (m["steel"],) * 3, .1, 3)])
    L["ind"] = join("ind", [Builder("i").box(3.2, 3.2, 1.25, m["graphite"], (0, 0, .1), .18, 3).mesh(), Builder("j").box(.6, 3.0, .4, m["copper"], (-1.4, 0, 0), .04).box(.6, 3.0, .4, m["copper"], (1.4, 0, 0), .04).mesh()])
    L["pin"] = Builder("pin").cyl(.17, .17, 2.05, m["gold"]).cyl(.17, .06, .2, m["gold"], (0, 0, 2.05)).cyl(.3, .3, .22, m["gold"], (0, 0, .5)).cyl(.24, .24, .12, m["gold"], (0, 0, 0)).mesh()
    L["pad"] = Builder("pad").box(1.5, .95, .22, m["gold"], bevel=.05, seg=3).mesh()
    L["strip"] = Builder("strip").box(2.6, .8, .2, m["gold"], bevel=.05).box(.5, .8, .3, m["gold"], (-1.05, 0, 0), .05).box(.5, .8, .3, m["gold"], (1.05, 0, 0), .05).mesh()
    for n, l, w in (("cuL", 9.5, 2.5), ("cuM", 6.0, 2.2)):
        L[n] = Builder(n).box(l, w, .22, m["copper"], (0, 0, .05), .05).box(1.3, w * .72, .3, m["copper"], (-l / 2 + .65, 0, 0), .05).box(1.3, w * .72, .3, m["copper"], (l / 2 - .65, 0, 0), .05).mesh()
    L["cuBlock"] = Builder("cuBlock").box(6.2, 4, 1.5, m["copper"], bevel=.14, seg=3).mesh()
    L["graphite"] = Builder("graphite").box(11, 7, .8, m["graphite"], bevel=.09, seg=3).mesh()
    L["shield"] = join("shield", [plate("s", [rounded(12.5, 5, .5)], .1, .7, (m["steel"],) * 3, .12, 3)] + [Builder("f").box(1.2, .2, .3, m["steel"], (x, y, 0), .03, 1).mesh() for x in (-4, 0, 4) for y in (-2.35, 2.35)])
    L["insul"] = Builder("insul").box(4.2, 1.5, .35, m["poly"], bevel=.06).mesh()
    L["spacer"] = plate("spacer", [circle(0, 0, .85), circle(0, 0, .45)], 0, 1.1, (m["steel"],) * 3, .06, 2)
    b = Builder("term").box(9, 2.2, 1.1, m["epoxy"], (0, 0, .2), .08)
    for i in range(7):
        for s in (-1, 1):
            b.box(.75, .5, .95, m["copper"], ((i - 3) * 1.2, s * 1.22, 0), .05)
    L["term"] = b.mesh()
    # processor
    b = Builder("cpu_contacts").box(17, 17, .12, m["epoxy2"], (0, 0, 0), .03)
    for i in range(19):
        for s in (-1, 1):
            b.box(.45, 1.5, .16, m["gold"], ((i - 9) * .85, s * 8.75, 0), .04, 1); b.box(1.5, .45, .16, m["gold"], (s * 8.75, (i - 9) * .85, 0), .04, 1)
    for i in range(15):
        for j in range(15):
            b.cyl(.26, .2, .18, m["gold"], ((i - 7) * 1.05, (j - 7) * 1.05, .11), 10)
    L["cpu_contacts"] = b.mesh()
    b = Builder("cpu_substrate").box(16, 16, .5, m["substrate"], (0, 0, 0), .06)
    for i in range(18):
        for j in range(18):
            if max(abs(i - 8.5), abs(j - 8.5)) > 4.6:
                b.box(.42, .42, .05, m["gold"], ((i - 8.5) * .84, (j - 8.5) * .84, .5), .015, 1)
    L["cpu_substrate"] = b.mesh()
    L["cpu_die"] = join("cpu_die", [Builder("d").box(8, 7, .16, m["silicon"], (0, 0, 0), .02).mesh(), plate("d2", [rounded(7.7, 6.7, .1)], .16, .22, (m["die"], m["silicon"], m["silicon"]), .01, 1)])
    L["cpu_spreader"] = plate("cpu_spreader", [rounded(12.6, 11.8, .7)], 0, .22, (m["silver_brushed"],) * 3, .05, 2)
    L["cpu_frame"] = plate("cpu_frame", [rounded(14.2, 13.4, .9), rounded(12.5, 11.7, .5)], 0, .42, (m["gold"],) * 3, .08, 3)
    L["cpu_cover"] = join("cpu_cover", [plate("cc", [rounded(12.3, 11.5, .5)], 0, .55, (m["obsidian"],) * 3, .14, 4)])
    coils = []
    for i in range(4):
        w, h, r = 79.6 - i * 1.9, 48.0 - i * 1.9, 4.2 - i * .7
        coils.append(plate("co", [rounded(w, h, r), rounded(w - 1.0, h - 1.0, r - .5)], 0, .3, (m["gold"],) * 3, .07, 2))
    L["antenna"] = join("antenna", coils + [Builder("tail").box(3.4, .9, .3, m["gold"], (36.4, 1.6, 0), .06).box(3.4, .9, .3, m["gold"], (36.4, -1.6, 0), .06).mesh()])
    E = C.EMV
    L["emv"] = plate("emv", [rounded(E["w"] - .1, E["h"] - .1, E["r"], E["x"], E["y"])], C.T_FRONT - .3, C.T_FRONT + .012, (m["chip"], m["substrate"], m["champagne"]), .06, 3)
    L["bracket"] = join("bracket", [plate("k", [rounded(6, 2.6, .5, 1.5, 0), circle(3, 0, .55)], 0, .28, (m["steel"],) * 3, .06, 2), Builder("k2").box(.28, 2.4, 1.3, m["steel"], (-1.5, 0, 0), .05).mesh(),
                                    plate("k3", [rounded(3.4, 2.6, .5, -3.1, 0), circle(-3.4, 0, .5)], 1.1, 1.38, (m["steel"],) * 3, .06, 2)])
    L["rail"] = plate("rail", [rounded(16, 2.2, .5), circle(-6.6, 0, .5), circle(6.6, 0, .5)], 0, .4, (m["steel"],) * 3, .07, 2)
    L["rear_shield"] = join("rear_shield", [plate("rs", [rounded(18, 8, .6)], .12, .5, (m["steel_dark"],) * 3, .1, 3)] + [Builder("f").box(1.6, .3, .3, m["steel_dark"], (x, y, 0), .03, 1).mesh() for x in (-6, 6) for y in (-3.8, 3.8)])
    return L
