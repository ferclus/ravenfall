"""RAVENFALL - montage des rendus Blender en sprites finis et en atlas.

    python3 art/blender/pack.py <dossier_rendus_bruts> <dossier_sortie>

Pour chaque sprite : ombre douce au sol (la même que celle des sprites dessinés du jeu),
halo des matières lumineuses (flou du masque de lueur), rendu 3D par-dessus, puis réduction 2x.
Sortie : sprites/<nom>.png, atlas.png et atlas.json ({nom: {x, y, w, h}}).
Nécessite Pillow et numpy.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ATLAS_W = 2048
PAD = 2


def premult(im):
    a = np.asarray(im.convert("RGBA"), dtype=np.float32) / 255.0
    a[..., :3] *= a[..., 3:4]
    return a


def blur(arr, sigma):
    im = Image.fromarray(np.clip(arr * 255.0 + 0.5, 0, 255).astype(np.uint8), "RGBA")
    return np.asarray(im.filter(ImageFilter.GaussianBlur(sigma)), dtype=np.float32) / 255.0


def blob_shadow(w, h, ox, oy, spec):
    """Ombre elliptique douce, identique à groundShadow() des sprites dessinés (dégradé radial)."""
    dx, dy, rx, ry, alpha = spec
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx + 0.5 - (ox + dx)) / rx) ** 2 + ((yy + 0.5 - (oy + dy)) / ry) ** 2)
    a = np.clip(1.0 - d, 0.0, 1.0) * alpha
    out = np.zeros((h, w, 4), dtype=np.float32)
    out[..., 3] = a  # noir, donc rgb prémultiplié = 0
    return out


def over(top, bottom):
    """Composition « top par-dessus bottom » en alpha prémultiplié."""
    return top + bottom * (1.0 - top[..., 3:4])


def to_image(arr):
    a = np.clip(arr[..., 3:4], 0.0, 1.0)
    rgb = np.where(a > 1e-4, arr[..., :3] / np.maximum(a, 1e-4), 0.0)
    out = np.concatenate([np.clip(rgb, 0, 1), a], axis=2)
    return Image.fromarray((out * 255.0 + 0.5).astype(np.uint8), "RGBA")


def finish(raw_dir, sp):
    w, h = sp["w"], sp["h"]
    color = Image.open(os.path.join(raw_dir, sp["name"] + ".png")).convert("RGBA").resize((w, h), Image.LANCZOS)
    mask = Image.open(os.path.join(raw_dir, sp["name"] + "_glow.png")).convert("RGBA").resize((w, h), Image.LANCZOS)
    spr = premult(color)

    # Lueur : intensité émissive floutée, ajoutée sous le sprite.
    m = premult(mask)
    lum = m[..., :3].max(axis=2, keepdims=True)
    em = np.concatenate([m[..., :3], lum], axis=2)
    sigma, gain = sp["glow"]
    g = blur(em, sigma) * gain
    g[..., 3] = np.clip(g[..., 3] * 0.85, 0.0, 1.0)
    g[..., :3] = np.minimum(g[..., :3], g[..., 3:4])

    out = over(g, blob_shadow(w, h, sp["ox"], sp["oy"], sp["shadow"]))
    out = over(spr, out)
    return to_image(out)


def main():
    raw_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(os.path.join(out_dir, "sprites"), exist_ok=True)
    manifest = json.load(open(os.path.join(raw_dir, "manifest.json")))
    sprites = []
    for sp in manifest:
        im = finish(raw_dir, sp)
        im.save(os.path.join(out_dir, "sprites", sp["name"] + ".png"), optimize=True)
        sprites.append((sp["name"], im))

    # Atlas : placement par étagères, comme celui du jeu.
    frames = {}
    x = y = row_h = 0
    for name, im in sorted(sprites, key=lambda s: -s[1].height):
        if x + im.width + PAD > ATLAS_W:
            x, y, row_h = 0, y + row_h + PAD, 0
        frames[name] = {"x": x, "y": y, "w": im.width, "h": im.height}
        x += im.width + PAD
        row_h = max(row_h, im.height)
    atlas = Image.new("RGBA", (ATLAS_W, y + row_h + PAD), (0, 0, 0, 0))
    for name, im in sprites:
        f = frames[name]
        atlas.paste(im, (f["x"], f["y"]))
    atlas.save(os.path.join(out_dir, "atlas.png"), optimize=True)
    with open(os.path.join(out_dir, "atlas.json"), "w") as fh:
        json.dump(frames, fh, indent=1, sort_keys=True)
    print("atlas :", atlas.size, "-", len(frames), "sprites,", os.path.getsize(os.path.join(out_dir, "atlas.png")), "octets")


main()
