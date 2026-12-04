"""RAVENFALL - outils communs des rendus Blender.

Tout ce qui est commun aux sprites : projection isométrique 2:1 du jeu, lumières, rendu,
et « masque de lueur » (une deuxième image où seules les matières émissives sont visibles,
que le script de montage floute pour fabriquer les halos de lumière).

Ce fichier ne contient aucun chemin vers le jeu : il ne fait que rendre des images.
"""
import math
import os

import bpy
from mathutils import Euler, Vector

# Le jeu affiche une tuile (1 x 1 unité Blender) comme un losange de 128 px de large (2:1).
# Une tuile de côté 1 unité a une diagonale de racine de 2 unités : 1 unité = 128 / racine(2) px.
PPU = 128.0 / math.sqrt(2.0)
# Suréchantillonnage : on rend en 2x puis on réduit (bords plus propres).
SS = 2

# Élévation de la caméra : 60 degrés par rapport à la verticale => le sol est écrasé de moitié (2:1).
CAM_TILT = 60.0
CAM_ROT_Z = 45.0

# Sens de propagation des rayons du soleil : lumière venant du haut-gauche de l'écran.
SUN_RAYS = Vector((0.45, 0.8, -1.0))
FILL_RAYS = Vector((-0.6, -0.5, -0.8))

_EMISSIVE = []
_SOLID = []


def reset():
    """Scène vide. À appeler avant de construire chaque sprite."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _EMISSIVE.clear()
    _SOLID.clear()
    return bpy.context.scene


def hexc(h):
    """Couleur '#rrggbb' (sRGB) vers couleur linéaire attendue par Blender."""
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92 for v in c)


def material(name, color, rough=0.75, metal=0.0, emit=None, strength=0.0):
    """Matière Principled ; `emit` + `strength` la rendent lumineuse (elle alimente alors la lueur)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (color[0], color[1], color[2], 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit is not None:
        bsdf.inputs["Emission Color"].default_value = (emit[0], emit[1], emit[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
        _EMISSIVE.append(m)
    else:
        _SOLID.append(m)
    return m


# ------------------------------------------------------------------ formes

def _finish(ob, mat, loc, rot=(0.0, 0.0, 0.0)):
    if mat is not None:
        ob.data.materials.append(mat)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def _shift_mesh(ob, dz):
    for v in ob.data.vertices:
        v.co.z += dz


def _scale_mesh(ob, sx, sy, sz):
    for v in ob.data.vertices:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz


def box(sx, sy, sz, loc, mat, bevel=0.0, rot=(0.0, 0.0, 0.0)):
    """Pavé dont `loc` est le centre de la face du bas."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0))
    ob = bpy.context.active_object
    _scale_mesh(ob, sx, sy, sz)
    _shift_mesh(ob, sz / 2.0)
    if bevel > 0:
        mod = ob.modifiers.new("biseau", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
    return _finish(ob, mat, loc, rot)


def cone(vertices, r1, r2, depth, loc, mat, rot=(0.0, 0.0, 0.0)):
    """Tronc de cône (r2 = 0 : cône pointu). `loc` est le centre de la face du bas."""
    bpy.ops.mesh.primitive_cone_add(vertices=vertices, radius1=r1, radius2=r2, depth=depth, end_fill_type="NGON", location=(0, 0, 0))
    ob = bpy.context.active_object
    _shift_mesh(ob, depth / 2.0)
    return _finish(ob, mat, loc, rot)


def ico(radius, loc, mat, scale=(1.0, 1.0, 1.0), subdivisions=2, rot=(0.0, 0.0, 0.0)):
    """Icosphère facettée, étirée selon `scale` (l'étirement est cuit dans le maillage)."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=radius, location=(0, 0, 0))
    ob = bpy.context.active_object
    _scale_mesh(ob, *scale)
    return _finish(ob, mat, loc, rot)


def octa(sx, sy, sz, loc, mat, rot=(0.0, 0.0, 0.0)):
    """Octaèdre (un cristal) : sphère à 4 méridiens et 2 anneaux, étirée."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=4, ring_count=2, radius=1.0, location=(0, 0, 0))
    ob = bpy.context.active_object
    _scale_mesh(ob, sx, sy, sz)
    return _finish(ob, mat, loc, rot)


def nudge(dx, dy, dz=0.0):
    """Décale tous les objets : sert à centrer un décor dans son cadre."""
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH":
            ob.location.x += dx
            ob.location.y += dy
            ob.location.z += dz


def jitter(ob, rnd, amp, floor=None):
    """Déforme chaque sommet au hasard ; `floor` : aucun sommet ne descend sous cette hauteur."""
    for v in ob.data.vertices:
        v.co.x += rnd.uniform(-amp, amp)
        v.co.y += rnd.uniform(-amp, amp)
        v.co.z += rnd.uniform(-amp, amp)
        if floor is not None and v.co.z < floor:
            v.co.z = floor
    ob.data.update()


# ------------------------------------------------------------------ scène

def camera(w, h, ox, oy):
    """Caméra orthographique 2:1. Le point (0, 0, 0) du monde tombe sur le pixel d'ancrage (ox, oy)."""
    scene = bpy.context.scene
    data = bpy.data.cameras.new("cam")
    data.type = "ORTHO"
    data.sensor_fit = "HORIZONTAL"
    data.ortho_scale = w / PPU
    data.shift_x = (w / 2.0 - ox) / w
    data.shift_y = (oy - h / 2.0) / w
    data.clip_start = 0.1
    data.clip_end = 200.0
    cam = bpy.data.objects.new("cam", data)
    scene.collection.objects.link(cam)
    cam.rotation_euler = Euler((math.radians(CAM_TILT), 0.0, math.radians(CAM_ROT_Z)), "XYZ")
    forward = cam.rotation_euler.to_matrix() @ Vector((0.0, 0.0, -1.0))
    cam.location = -forward * 60.0
    scene.camera = cam


def lights(sun_strength=3.0, fill_strength=0.8, ambient=0.5, rim=0.0):
    """Soleil du haut-gauche, remplissage bleuté sans ombre, ciel sombre bleuté."""
    scene = bpy.context.scene
    sun = bpy.data.lights.new("soleil", "SUN")
    sun.energy = sun_strength
    sun.angle = math.radians(6.0)
    sun.color = (1.0, 0.93, 0.82)
    sob = bpy.data.objects.new("soleil", sun)
    scene.collection.objects.link(sob)
    sob.rotation_euler = SUN_RAYS.to_track_quat("-Z", "Y").to_euler()

    fill = bpy.data.lights.new("remplissage", "SUN")
    fill.energy = fill_strength
    fill.color = (0.45, 0.55, 1.0)
    fill.use_shadow = False
    fob = bpy.data.objects.new("remplissage", fill)
    scene.collection.objects.link(fob)
    fob.rotation_euler = FILL_RAYS.to_track_quat("-Z", "Y").to_euler()

    if rim > 0:
        # Contre-jour bleuté, sans ombre : détache la silhouette d'un personnage du sol sombre.
        back = bpy.data.lights.new("contrejour", "SUN")
        back.energy = rim
        back.color = (0.55, 0.5, 1.0)
        back.use_shadow = False
        bob = bpy.data.objects.new("contrejour", back)
        scene.collection.objects.link(bob)
        bob.rotation_euler = Vector((0.55, -0.55, -0.35)).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("ciel")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.20, 0.26, 0.48, 1.0)
    bg.inputs["Strength"].default_value = ambient
    scene.world = world


def _setup_render(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.filter_width = 1.5
    scene.cycles.max_bounces = 4
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"


def _write(path, w, h, samples):
    scene = bpy.context.scene
    _setup_render(samples)
    scene.render.resolution_x = w * SS
    scene.render.resolution_y = h * SS
    scene.render.resolution_percentage = 100
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def render_color(path, w, h, samples=96):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    _write(path, w, h, samples)


def render_glow_mask(path, w, h, samples=24):
    """Deuxième image : tout est noir sauf les matières émissives (sert aux halos)."""
    scene = bpy.context.scene
    for ob in scene.objects:
        if ob.type == "LIGHT":
            ob.hide_render = True
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.0
    for m in _SOLID:
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (0.0, 0.0, 0.0, 1.0)
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    _write(path, w, h, samples)
