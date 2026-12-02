"""RAVENFALL - test de rendu Blender.

Rend un cube bleu sur fond transparent, en vue isométrique, sans interface.
Ne touche à aucun fichier du jeu : écrit seulement l'image demandée.

Lancement :
    blender -b -noaudio -P art/blender/smoke_test.py -- out/test.png
"""
import math
import os
import sys
import time

import bpy
from mathutils import Euler, Vector

t0 = time.time()
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_path = os.path.abspath(args[0] if args else "out/test.png")
os.makedirs(os.path.dirname(out_path), exist_ok=True)

# Scène vide
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Objet de test : un cube posé sur le sol
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0, 0.5))
cube = bpy.context.active_object
mat = bpy.data.materials.new("test_bleu")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.15, 0.35, 0.8, 1.0)
cube.data.materials.append(mat)

# Caméra orthographique, isométrie vraie (54,736 degrés, 45 degrés)
cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = 2.4
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
cam.rotation_euler = Euler((math.radians(54.736), 0.0, math.radians(45.0)), "XYZ")
forward = cam.rotation_euler.to_matrix() @ Vector((0.0, 0.0, -1.0))
cam.location = Vector((0.0, 0.0, 0.5)) - forward * 10.0
scene.camera = cam

# Lumière : un soleil
sun_data = bpy.data.lights.new("soleil", "SUN")
sun_data.energy = 3.0
sun = bpy.data.objects.new("soleil", sun_data)
scene.collection.objects.link(sun)
sun.rotation_euler = Euler((math.radians(50), math.radians(10), math.radians(-30)), "XYZ")

# Lumière ambiante douce (le fond reste transparent grâce à film_transparent)
world = bpy.data.worlds.new("monde")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = (0.8, 0.85, 1.0, 1.0)
bg.inputs["Strength"].default_value = 0.5
scene.world = world

# Rendu : Cycles sur processeur, petit, débruité
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 256
scene.render.resolution_y = 256
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"
scene.render.filepath = out_path

bpy.ops.render.render(write_still=True)

print("Blender", bpy.app.version_string)
print(f"OK : {out_path} ({os.path.getsize(out_path)} octets) en {time.time() - t0:.1f} s")
