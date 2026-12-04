"""RAVENFALL - rend les décors 3D en sprites isométriques 2:1.

Lancement (sans interface) :
    blender -b -noaudio --python-exit-code 1 -P art/blender/render_all.py -- <dossier_sortie> [nom_de_sprite ...]

Sans nom de sprite, tout est rendu. Pour chaque sprite : <nom>.png (rendu 2x) et <nom>_glow.png
(masque de lueur 2x), plus manifest.json. Le montage (ombre, halos, réduction, atlas) est fait
ensuite par pack.py.

Les tailles et points d'ancrage reprennent exactement ceux des sprites dessinés du jeu
(src/game/art/painters.ts) : le moteur de rendu n'a donc rien à savoir de la 3D.
"""
import json
import os
import sys

try:
    HERE = os.path.dirname(os.path.abspath(__file__))
except NameError:
    HERE = os.path.abspath("art/blender")
sys.path.insert(0, HERE)

import rf_assets as A  # noqa: E402
import rf_common as C  # noqa: E402

# nom, largeur, hauteur, ancrage x, ancrage y, ombre au sol (dx, dy, rx, ry, alpha), constructeur, échantillons
SPRITES = [
    dict(name="core_blue", w=400, h=410, ox=200, oy=290, shadow=(0, 8, 196, 98, 0.5), glow=(8.0, 1.9), build=lambda: A.core("blue"), samples=128),
    dict(name="core_red", w=400, h=410, ox=200, oy=290, shadow=(0, 8, 196, 98, 0.5), glow=(8.0, 1.9), build=lambda: A.core("red"), samples=128),
]
SPRITES.append(dict(name="hero_corvane", w=80, h=120, ox=40, oy=108, shadow=(0, 0, 36, 18, 0.0), glow=(4.0, 1.5), build=lambda: A.hero(), samples=128, rim=3.5))
SPRITES.append(dict(name="dummy", w=70, h=110, ox=35, oy=100, shadow=(0, 0, 30, 15, 0.0), glow=(2.0, 1.0), build=lambda: A.dummy(), samples=128))
for _i in range(6):
    SPRITES.append(dict(name="tree_%d" % _i, w=120, h=170, ox=60, oy=140, shadow=(0, 0, 44, 22, 0.55), glow=(3.0, 1.2), build=(lambda i=_i: A.tree(i)), samples=96))
for _i in range(6):
    SPRITES.append(dict(name="rock_%d" % _i, w=120, h=100, ox=60, oy=80, shadow=(0, 2, 50, 25, 0.62), glow=(4.0, 1.3), build=(lambda i=_i: A.rock(i)), samples=96))


def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.abspath(args[0] if args else "out/raw")
    wanted = set(args[1:])
    os.makedirs(out, exist_ok=True)
    manifest = []
    for sp in SPRITES:
        if wanted and sp["name"] not in wanted:
            continue
        C.reset()
        sp["build"]()
        C.camera(sp["w"], sp["h"], sp["ox"], sp["oy"])
        C.lights(rim=sp.get("rim", 0.0))
        C.render_color(os.path.join(out, sp["name"] + ".png"), sp["w"], sp["h"], sp["samples"])
        C.render_glow_mask(os.path.join(out, sp["name"] + "_glow.png"), sp["w"], sp["h"])
        manifest.append({k: sp[k] for k in ("name", "w", "h", "ox", "oy", "shadow", "glow")})
        print("rendu :", sp["name"])
    with open(os.path.join(out, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    print("OK :", len(manifest), "sprites ->", out)


main()
