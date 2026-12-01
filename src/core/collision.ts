import { TILE_SIZE } from './iso';
import type { ArenaMap } from './map';
import type { Vec2 } from './math';

/**
 * Collisions cercle / grille.
 * Les entités sont des cercles ; les obstacles sont des tuiles carrées entières.
 * Tout ce qui sort de la grille est considéré comme infranchissable.
 */

/** Vrai si un cercle de centre `p` et de rayon `r` chevauche une tuile infranchissable. */
export function circleOverlapsBlocked(map: ArenaMap, p: Vec2, r: number): boolean {
  const x0 = Math.floor((p.x - r) / TILE_SIZE);
  const x1 = Math.floor((p.x + r) / TILE_SIZE);
  const y0 = Math.floor((p.y - r) / TILE_SIZE);
  const y1 = Math.floor((p.y + r) / TILE_SIZE);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!map.isBlockedTile(tx, ty)) continue;
      const nx = Math.max(tx * TILE_SIZE, Math.min(p.x, (tx + 1) * TILE_SIZE));
      const ny = Math.max(ty * TILE_SIZE, Math.min(p.y, (ty + 1) * TILE_SIZE));
      const dx = p.x - nx;
      const dy = p.y - ny;
      if (dx * dx + dy * dy < r * r) return true;
    }
  }
  return false;
}

/** Repousse un cercle hors des tuiles infranchissables (quelques passes suffisent). */
export function resolveCircle(map: ArenaMap, pos: Vec2, r: number): Vec2 {
  let x = pos.x;
  let y = pos.y;
  for (let pass = 0; pass < 4; pass++) {
    let pushed = false;
    const x0 = Math.floor((x - r) / TILE_SIZE);
    const x1 = Math.floor((x + r) / TILE_SIZE);
    const y0 = Math.floor((y - r) / TILE_SIZE);
    const y1 = Math.floor((y + r) / TILE_SIZE);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!map.isBlockedTile(tx, ty)) continue;
        const minX = tx * TILE_SIZE;
        const maxX = minX + TILE_SIZE;
        const minY = ty * TILE_SIZE;
        const maxY = minY + TILE_SIZE;
        const nx = Math.max(minX, Math.min(x, maxX));
        const ny = Math.max(minY, Math.min(y, maxY));
        const dx = x - nx;
        const dy = y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        pushed = true;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2);
          x += (dx / d) * (r - d);
          y += (dy / d) * (r - d);
        } else {
          // Le centre est à l'intérieur de la tuile : on sort par la face la plus proche.
          const left = x - minX;
          const right = maxX - x;
          const top = y - minY;
          const bottom = maxY - y;
          const m = Math.min(left, right, top, bottom);
          if (m === left) x = minX - r;
          else if (m === right) x = maxX + r;
          else if (m === top) y = minY - r;
          else y = maxY + r;
        }
      }
    }
    if (!pushed) break;
  }
  return { x, y };
}

/**
 * Déplace un cercle de `delta` en glissant le long des obstacles.
 * Le déplacement est découpé en pas inférieurs à r/2 pour ne jamais traverser une tuile.
 */
export function moveCircle(map: ArenaMap, pos: Vec2, delta: Vec2, r: number): Vec2 {
  const dist = Math.hypot(delta.x, delta.y);
  if (dist < 1e-9) return { x: pos.x, y: pos.y };
  const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
  const sx = delta.x / steps;
  const sy = delta.y / steps;
  let p: Vec2 = { x: pos.x, y: pos.y };
  for (let i = 0; i < steps; i++) {
    p = resolveCircle(map, { x: p.x + sx, y: p.y + sy }, r);
  }
  return p;
}

/** Vrai si un cercle de rayon `r` peut aller de `a` à `b` en ligne droite sans toucher d'obstacle. */
export function segmentClear(map: ArenaMap, a: Vec2, b: Vec2, r: number): boolean {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.max(1, Math.ceil(dist / (r * 0.5)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (circleOverlapsBlocked(map, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, r)) return false;
  }
  return true;
}
