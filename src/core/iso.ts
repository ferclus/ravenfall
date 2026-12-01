import type { Vec2 } from './math';

/**
 * Projection isométrique 2:1.
 *
 * Le monde est une grille de tuiles carrées de TILE_SIZE unités (vue de dessus).
 * Toute la logique (déplacements, collisions, portées) vit dans cet espace « monde ».
 * L'espace « écran » n'existe que pour l'affichage : on projette avant de dessiner,
 * et on déprojette le curseur pour retrouver le point visé au sol.
 */

/** Côté d'une tuile dans l'espace monde (unités de jeu). */
export const TILE_SIZE = 64;
/** Largeur d'un losange de tuile à l'écran, en pixels. */
export const ISO_TILE_W = 128;
/** Hauteur d'un losange de tuile à l'écran, en pixels (rapport 2:1). */
export const ISO_TILE_H = 64;

const HALF_W = ISO_TILE_W / 2;
const HALF_H = ISO_TILE_H / 2;

/** Monde (unités) -> écran (pixels, avant caméra). */
export function worldToScreen(wx: number, wy: number): Vec2 {
  const tx = wx / TILE_SIZE;
  const ty = wy / TILE_SIZE;
  return { x: (tx - ty) * HALF_W, y: (tx + ty) * HALF_H };
}

/** Écran (pixels, après déprojection de la caméra) -> monde (unités). */
export function screenToWorld(sx: number, sy: number): Vec2 {
  const a = sx / HALF_W; // tx - ty
  const b = sy / HALF_H; // tx + ty
  return { x: ((a + b) / 2) * TILE_SIZE, y: ((b - a) / 2) * TILE_SIZE };
}

/** Tuile (indices) -> écran : sommet haut du losange de la tuile. */
export function tileToScreen(tx: number, ty: number): Vec2 {
  return { x: (tx - ty) * HALF_W, y: (tx + ty) * HALF_H };
}

/**
 * Angle écran (radians) d'une direction exprimée dans l'espace monde.
 * Sert à orienter les sprites de projectiles.
 */
export function screenAngleOfWorldDir(dx: number, dy: number): number {
  const a = worldToScreen(dx, dy);
  const o = worldToScreen(0, 0);
  return Math.atan2(a.y - o.y, a.x - o.x);
}
