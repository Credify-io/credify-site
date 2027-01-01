"""Cycles materials. All mapping is planar, in millimetres, from object coordinates."""
import os
import bpy
import config as C


class Nodes:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name); self.t = self.mat.node_tree; self.t.nodes.clear()
        self.out = self.t.nodes.new("ShaderNodeOutputMaterial"); self.b = self.add("ShaderNodeBsdfPrincipled")
        self.t.links.new(self.b.outputs[0], self.out.inputs[0]); self._obj = None

    def add(self, kind, inputs=None, **props):
        n = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self.set(n.inputs[k], v)
        return n

    def set(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        else:
            sock.default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 and sock.type == "RGBA" else v

    def bsdf(self, **kw):
        for k, v in kw.items():
            self.set(self.b.inputs[k.replace("_", " ")], v)
        return self

    @property
    def obj(self):
        if not self._obj:
            self._obj = self.add("ShaderNodeTexCoord").outputs["Object"]
        return self._obj

    def noise(self, scale, detail=3, rough=.55):
        m = self.add("ShaderNodeMapping", {"Vector": self.obj, "Scale": scale})
        return self.add("ShaderNodeTexNoise", {"Vector": m.outputs[0], "Scale": 1.0, "Detail": detail, "Roughness": rough}).outputs[0]

    def rng(self, v, a, b, lo=0., hi=1.):
        return self.add("ShaderNodeMapRange", {"Value": v, "From Min": lo, "From Max": hi, "To Min": a, "To Max": b}).outputs[0]

    def math(self, op, a, b=0.):
        n = self.add("ShaderNodeMath", operation=op); self.set(n.inputs[0], a); self.set(n.inputs[1], b); return n.outputs[0]

    def mix(self, f, a, b):
        n = self.add("ShaderNodeMix", data_type="RGBA"); self.set(n.inputs[0], f); self.set(n.inputs[6], a); self.set(n.inputs[7], b); return n.outputs[2]

    def mixf(self, f, a, b):
        n = self.add("ShaderNodeMix", data_type="FLOAT"); self.set(n.inputs[0], f); self.set(n.inputs[2], a); self.set(n.inputs[3], b); return n.outputs[0]

    def image(self, file, w, h, flip=False):
        m = self.add("ShaderNodeMapping", {"Vector": self.obj, "Scale": ((-1 if flip else 1) / w, 1 / h, 1), "Location": (.5, .5, 0)})
        img = bpy.data.images.load(os.path.join(C.TEX, file), check_existing=True); img.colorspace_settings.name = "Non-Color"
        return self.add("ShaderNodeTexImage", {"Vector": m.outputs[0]}, image=img, interpolation="Cubic", extension="CLIP").outputs[0]

    def bump(self, h, dist, strength=1., normal=None):
        i = {"Height": h, "Distance": dist, "Strength": strength}
        if normal:
            i["Normal"] = normal
        return self.add("ShaderNodeBump", i).outputs[0]


BLACK_TI, CHAMPAGNE = (.017, .0175, .019), (.66, .57, .475)
GOLD, COPPER = (.80, .52, .22), (.72, .30, .18)


def titanium(name, mask=None, flip=False, stripe=False):
    n = Nodes(name)
    grain = n.noise((.5, 26, 26), 4, .7); fine = n.noise((1.4, 70, 70), 2); cloud = n.noise((.06, .08, .08), 2)
    rough = n.math("ADD", n.rng(grain, .23, .35, .3, .7), n.rng(cloud, -.03, .04, .3, .7))
    base = n.mix(n.rng(fine, 0, 1, .3, .7), (.012, .0125, .0135), (.024, .0245, .026))
    nrm = n.bump(n.math("ADD", grain, fine), .0016)
    if mask:
        k = n.image(f"{C.ARTWORK}-{mask}-mask.png", C.CARD_W, C.CARD_H, flip)
        h = n.image(f"{C.ARTWORK}-{mask}-height.png", C.CARD_W, C.CARD_H, flip)
        base = n.mix(k, base, n.mix(n.rng(grain, 0, 1, .3, .7), (.56, .485, .405), CHAMPAGNE) if mask == "front" else (.72, .70, .66))
        rough = n.mixf(k, rough, n.rng(grain, .24, .36, .3, .7)); nrm = n.bump(h, .07, 1., nrm)
    if stripe:                                               # magnetic stripe on the back
        y = n.add("ShaderNodeSeparateXYZ", {"Vector": n.obj}).outputs[1]
        s = n.math("MULTIPLY", n.math("GREATER_THAN", y, 12.55), n.math("LESS_THAN", y, 22.2))
        base = n.mix(s, base, (.006, .006, .0065)); rough = n.mixf(s, rough, .22)
    tan = n.add("ShaderNodeTangent", direction_type="RADIAL", axis="Y").outputs[0]
    return n.bsdf(Base_Color=base, Metallic=1., Roughness=rough, Normal=nrm, Anisotropic=.45, Tangent=tan).mat


def metal(name, col, rough, var=.08, grain=(9, 9, 9), bump=.002, aniso=0.):
    n = Nodes(name); g = n.noise(grain, 3)
    return n.bsdf(Base_Color=n.mix(n.rng(g, 0, 1, .3, .7), tuple(c * .86 for c in col), col), Metallic=1.,
                  Roughness=n.rng(g, rough - var / 2, rough + var / 2, .3, .7), Normal=n.bump(g, bump), Anisotropic=aniso).mat


def solid(name, col, rough, spec=.5, bump=.003, scale=14, coat=0.):
    n = Nodes(name); g = n.noise((scale,) * 3, 4)
    return n.bsdf(Base_Color=n.mix(n.rng(g, 0, 1, .3, .7), tuple(c * .8 for c in col), col), Roughness=n.rng(g, rough - .06, rough + .06, .3, .7),
                  Specular_IOR_Level=spec, Normal=n.bump(g, bump), Coat_Weight=coat, Coat_Roughness=.06).mat


def board(name, file, col):
    n = Nodes(name); k = n.image(file, C.BOARD_W, C.BOARD_H); g = n.noise((16, 16, 16), 3); big = n.noise((.09, .09, .09), 2)
    base = n.mix(n.rng(g, 0, 1, .3, .7), (.0075, .008, .009), (.014, .0145, .016))
    m = n.math("GREATER_THAN", k, .3)
    return n.bsdf(Base_Color=n.mix(k, base, n.mix(n.rng(big, 0, 1, .3, .7), tuple(c * .72 for c in col), col)), Metallic=m,
                  Roughness=n.mixf(k, n.rng(g, .42, .54, .3, .7), n.rng(g, .25, .36, .3, .7)), Normal=n.bump(k, .05, 1., n.bump(g, .002))).mat


def die():
    n = Nodes("die")
    v = n.add("ShaderNodeTexVoronoi", {"Vector": n.add("ShaderNodeMapping", {"Vector": n.obj, "Scale": (1.1, 1.3, 1)}).outputs[0], "Randomness": .55}, distance="CHEBYCHEV")
    br = n.add("ShaderNodeTexBrick", {"Vector": n.obj, "Color1": (.2, .2, .2), "Color2": (.9, .9, .9), "Mortar": (0, 0, 0), "Scale": 3.2, "Mortar Size": .03})
    hue = n.add("ShaderNodeSeparateColor", {"Color": v.outputs["Color"]}).outputs[0]
    film = n.math("ADD", n.rng(hue, 260, 520), n.math("MULTIPLY", br.outputs[1], 60.))
    return n.bsdf(Base_Color=n.mix(br.outputs[1], (.22, .21, .24), (.06, .06, .07)), Metallic=1., Roughness=.2, Thin_Film_Thickness=film, Thin_Film_IOR=1.7).mat


def chip():
    n = Nodes("chip"); k = n.image(f"{C.ARTWORK}-chip-mask.png", C.CARD_W, C.CARD_H); h = n.image(f"{C.ARTWORK}-chip-height.png", C.CARD_W, C.CARD_H)
    g = n.noise((.8, 22, 22), 3)
    return n.bsdf(Base_Color=n.mix(k, (.03, .028, .026), (.72, .62, .50)), Metallic=1., Roughness=n.rng(g, .22, .34, .3, .7), Normal=n.bump(h, .05, 1., n.bump(g, .0015)), Anisotropic=.3).mat


def floor():
    """dark satin surface that fades out, so the picture falls to pure black at its edges"""
    n = Nodes("floor"); n.bsdf(Base_Color=(.030, .033, .042), Roughness=.17, Specular_IOR_Level=.35)
    L = n.add("ShaderNodeVectorMath", {0: n.add("ShaderNodeMapping", {"Vector": n.obj, "Scale": (1 / 110, 1 / 150, 0)}).outputs[0]}, operation="LENGTH").outputs["Value"]
    a = n.add("ShaderNodeMapRange", {"Value": L, "From Min": .1, "From Max": .95, "To Min": 1., "To Max": 0.}, interpolation_type="SMOOTHERSTEP").outputs[0]
    n.set(n.b.inputs["Alpha"], a)
    return n.mat


def make_all():
    m = dict(front=titanium("Titanium_Front", "front"), back=titanium("Titanium_Back", "back", True, True), plain=titanium("Titanium_Plain"),
             edge=metal("Titanium_Edge", (.42, .425, .435), .2, .06, (.6, .6, 30), .001), inner=metal("Titanium_Inner", (.035, .036, .039), .42, .1),
             gold=metal("Gold", GOLD, .24), champagne=metal("Champagne", CHAMPAGNE, .2), copper=metal("Copper", COPPER, .3, .12, (2, 24, 9)),
             silver=metal("Silver_Terminal", (.72, .71, .69), .28, .12), tin=metal("Tin", (.62, .61, .60), .26, .1),
             steel=metal("Steel", (.46, .44, .41), .3, .08, (1, 30, 30), .0015), steel_dark=metal("Steel_Dark", (.24, .23, .215), .32, .08, (1, 30, 30), .0015),
             silver_brushed=metal("Spreader", (.74, .74, .75), .3, .08, (1, 26, 26), .0015),
             epoxy=solid("Epoxy", (.013, .013, .014), .5), epoxy2=solid("Epoxy_Satin", (.02, .02, .022), .42), graphite=solid("Graphite", (.034, .034, .036), .5, .6, .006, 10),
             ceramic_tan=solid("Ceramic_Tan", (.30, .19, .105), .4), ceramic_brown=solid("Ceramic_Brown", (.17, .092, .05), .4), alumina=solid("Alumina", (.5, .49, .46), .5),
             poly=solid("Polyimide", (.19, .085, .018), .3, .5, .001), substrate=solid("Substrate", (.012, .017, .015), .4), mark=solid("Laser_Mark", (.2, .2, .2), .6, .3, 0),
             silicon=metal("Silicon", (.10, .10, .115), .14, .04), obsidian=solid("Ceramic_Cover", (.004, .004, .005), .16, .7, .0004, 5, .6),
             die=die(), chip=chip())
    m["b1"], m["b2"], m["b3"] = board("Board_Gold", "b1-traces.png", GOLD), board("Board_Processor", "b2-traces.png", (.66, .46, .22)), board("Board_Copper", "b3-traces.png", COPPER)
    return m
