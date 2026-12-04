"""RAVENFALL - modèles 3D procéduraux (aucun fichier externe, aucun téléchargement).

Chaque fonction construit un décor dans la scène courante. L'origine (0, 0, 0) est le point
d'ancrage du sprite dans le jeu (pied de l'arbre, centre du dessus de la plate-forme du cœur...).
Une unité = une tuile (voir PPU dans rf_common.py).
"""
import math
import random

from rf_common import box, cone, hexc, ico, jitter, material, nudge, octa

S2 = math.sqrt(2.0)
D45 = (0.0, 0.0, math.radians(45.0))


# =============================================================== cœur de base

def _frame(half_out, half_in, z, mat):
    """Cadre carré plat (un anneau gravé lumineux sur la plate-forme)."""
    t = half_out - half_in
    mid = (half_out + half_in) / 2.0
    for s in (-1, 1):
        box(2 * half_out, t, 0.016, (0, s * mid, z), mat)
        box(t, 2 * half_in, 0.016, (s * mid, 0, z), mat)


def _pylon(x, y, stone, dark, flame):
    cone(4, 0.11 * S2, 0.085 * S2, 0.5, (x, y, 0), stone, rot=D45)
    cone(8, 0.13, 0.17, 0.07, (x, y, 0.5), dark)
    ico(1.0, (x, y, 0.66), flame, scale=(0.07, 0.07, 0.16), subdivisions=1)


def core(team):
    glow = hexc("#5aa9ff") if team == "blue" else hexc("#ff5a6e")
    pale = hexc("#d9ecff") if team == "blue" else hexc("#ffd5dc")
    stone_d = material("pierre_sombre", hexc("#323852"), rough=0.85)
    stone_m = material("pierre", hexc("#454d6c"), rough=0.8)
    stone_l = material("pierre_claire", hexc("#5b6586"), rough=0.7)
    line = material("gravure", glow, rough=0.4, emit=glow, strength=3.5)
    flame = material("flamme", pale, rough=0.3, emit=glow, strength=4.5)
    crystal = material("cristal", glow, rough=0.12, emit=glow, strength=1.1)

    # Plate-forme : flanc sombre, dessus clair. Le dessus de la dalle est à z = 0.
    box(2.75, 2.75, 0.21, (0, 0, -0.26), stone_d, bevel=0.02)
    box(2.75, 2.75, 0.05, (0, 0, -0.05), stone_m, bevel=0.015)
    _frame(1.12, 1.06, 0.0, line)
    _frame(0.82, 0.785, 0.0, line)

    # Deux gradins, puis l'obélisque.
    box(1.7, 1.7, 0.10, (0, 0, 0), stone_m, bevel=0.02)
    box(1.2, 1.2, 0.12, (0, 0, 0.10), stone_l, bevel=0.02)
    z0, h = 0.22, 1.75
    cone(4, 0.34 * S2, 0.26 * S2, h, (0, 0, z0), stone_m, rot=D45)
    for zb in (0.55, 0.95, 1.35, 1.72):
        half = 0.34 - 0.08 * ((zb - z0) / h) + 0.008
        box(2 * half, 2 * half, 0.03, (0, 0, zb), line)
    cone(4, 0.26 * S2, 0.0, 0.26, (0, 0, z0 + h), stone_l, rot=D45)

    # Cristal flottant et éclats en orbite.
    octa(0.27, 0.27, 0.46, (0, 0, 2.72), crystal, rot=(0, 0, math.radians(20)))
    for i in range(4):
        a = i * math.pi / 2 + 0.6
        r = 0.58 + (i % 2) * 0.1
        octa(0.05, 0.05, 0.1 + (i % 2) * 0.03, (math.cos(a) * r, math.sin(a) * r, 2.55 + (i % 3) * 0.18), crystal, rot=(0, 0, a))

    # Quatre pylônes à braise aux coins.
    for sx, sy in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        _pylon(sx * 1.1, sy * 1.1, stone_m, stone_d, flame)


# =============================================================== arbres

def _leaf_mats(rnd):
    cols = ("#17503b", "#1d5e43", "#246d4b", "#154433")
    return [material("feuille%d" % i, hexc(c), rough=0.85) for i, c in enumerate(cols)]


def _spruce(rnd, variant):
    bark = material("ecorce", hexc("#3a2b22"), rough=0.95)
    greens = [material("epicea%d" % i, hexc(c), rough=0.9) for i, c in enumerate(("#123a2b", "#174532", "#1c523b"))]
    spore = material("spore", hexc("#c9a0ff"), rough=0.3, emit=hexc("#b080ff"), strength=1.6)

    cone(7, 0.15, 0.08, 0.55, (0, 0, 0), bark)
    tiers = 5 + (variant % 3 == 2)
    top = 1.62 + 0.04 * (variant % 3)
    for i in range(tiers):
        t = i / (tiers - 1)
        r = 0.60 - 0.30 * t + rnd.uniform(-0.025, 0.025)
        z0 = 0.26 + t * (top - 0.26 - 0.46)
        h = 0.62 - 0.16 * t
        ob = cone(9, r, 0.03, h, (0, 0, z0), greens[i % len(greens)], rot=(0, 0, rnd.uniform(0, 6.28)))
        jitter(ob, rnd, 0.035)
    for _ in range(3):
        a = rnd.uniform(0, 6.28)
        r = rnd.uniform(0.3, 0.62)
        ico(0.022, (math.cos(a) * r, math.sin(a) * r, rnd.uniform(0.35, 1.4)), spore, subdivisions=1)


def _twisted(rnd, variant):
    bark = material("ecorce_noueuse", hexc("#3b2c24"), rough=0.95)
    leaves = _leaf_mats(rnd)
    crimson = material("feuille_cramoisie", hexc("#b8365a"), rough=0.8)
    lean = (0.05 + 0.02 * (variant % 3)) * (1 if variant % 2 else -1)

    # Racines, puis tronc coudé en tronçons qui se chevauchent.
    for a in (0.5, 2.6, 4.4):
        ico(0.1, (math.cos(a) * 0.17, math.sin(a) * 0.17, 0.03), bark, scale=(1.5, 0.55, 0.45), subdivisions=1, rot=(0, 0, a))
    n = 5
    for i in range(n):
        t = i / (n - 1)
        x = lean * t * t + 0.05 * math.sin(t * 5.0 + variant)
        y = 0.05 * math.cos(t * 4.0 + variant)
        ob = cone(7, 0.17 * (1 - 0.45 * t) + 0.02, 0.17 * (1 - 0.45 * (t + 0.25)) + 0.02, 0.30, (x, y, i * 0.19), bark, rot=(0, 0, rnd.uniform(0, 6.28)))
        jitter(ob, rnd, 0.012)

    # Houppier : quelques masses facettées de tons différents, quelques feuilles cramoisies.
    cx, cy = lean * 1.0, 0.0
    blobs = [(-0.25, 0.05, 1.0, 0.36), (0.26, -0.04, 1.03, 0.34), (0.0, 0.1, 1.25, 0.42), (0.03, -0.16, 0.98, 0.34)]
    for i, (dx, dy, dz, r) in enumerate(blobs):
        ob = ico(r, (cx + dx, cy + dy, dz), leaves[i % len(leaves)], scale=(0.92, 0.92, 0.78), subdivisions=2)
        jitter(ob, rnd, r * 0.12)
    for _ in range(3):
        a = rnd.uniform(0, 6.28)
        ico(0.04, (cx + math.cos(a) * 0.38, cy + math.sin(a) * 0.34, rnd.uniform(1.0, 1.4)), crimson, scale=(1.3, 1.0, 0.6), subdivisions=1)


def tree(variant):
    rnd = random.Random(8000 + variant * 31)
    if variant % 2 == 0:
        _spruce(rnd, variant)
    else:
        _twisted(rnd, variant)


# =============================================================== rochers

def _boulder(rnd, mats, x, y, rx, ry, rz, amp):
    """Bloc facetté ; la mousse recouvre les faces qui regardent vers le haut."""
    stone, moss = mats
    ob = ico(1.0, (x, y, rz * 0.25), stone, scale=(rx, ry, rz), subdivisions=2, rot=(0, 0, rnd.uniform(0, 6.28)))
    ob.data.materials.append(moss)
    jitter(ob, rnd, amp, floor=-rz * 0.25)
    for p in ob.data.polygons:
        p.material_index = 1 if p.normal.z > 0.62 else 0
    return ob


def _crystals(rnd, x, y, color):
    cry = material("cristal_rocher", color, rough=0.12, emit=color, strength=1.2)
    for i in range(3):
        h = 0.2 + rnd.uniform(0, 0.16) - abs(i - 1) * 0.04
        octa(0.045, 0.045, h, (x + (i - 1) * 0.1, y + rnd.uniform(-0.04, 0.04), h * 0.8), cry, rot=(rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), rnd.uniform(0, 6)))


def rock(variant):
    rnd = random.Random(9000 + variant * 47)
    tone = rnd.uniform(-0.03, 0.03)
    stone = material("roche", (0.06 + tone, 0.068 + tone, 0.094 + tone), rough=0.88)
    moss = material("mousse", hexc("#2f5c3d"), rough=0.95)
    mats = (stone, moss)
    k = variant % 3
    if k == 0:
        _boulder(rnd, mats, -0.46, 0.14, 0.22, 0.2, 0.18, 0.03)
    elif k == 2:
        _boulder(rnd, mats, 0.46, -0.05, 0.24, 0.22, 0.2, 0.03)
    _boulder(rnd, mats, 0.06 if k == 0 else (-0.06 if k == 2 else 0.0), 0.0, 0.52 + rnd.uniform(0, 0.08), 0.46 + rnd.uniform(0, 0.06), 0.40 + rnd.uniform(0, 0.12), 0.06)
    if variant % 2 == 1:
        _boulder(rnd, mats, -0.4, -0.26, 0.13, 0.12, 0.1, 0.02)
    if variant == 1:
        _crystals(rnd, 0.32, -0.22, hexc("#4fd8ff"))
    elif variant == 4:
        _crystals(rnd, -0.32, -0.22, hexc("#a56bff"))
    nudge(-0.12, 0.12)
