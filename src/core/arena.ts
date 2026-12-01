import { Tile, ArenaMap, tileCenter, isBlockedKind } from './map';
import type { Landmark, TileKind } from './map';
import { mulberry32 } from './math';

/**
 * Arène d'entraînement de RAVENFALL (80 × 80 tuiles).
 *
 * Plan (en coordonnées de grille, x vers la droite, y vers le bas) :
 *  - base bleue en bas à gauche, base rouge en haut à droite ;
 *  - voie du haut : longe le bord gauche puis le bord haut ;
 *  - voie du bas : longe le bord bas puis le bord droit ;
 *  - voie du milieu : diagonale entre les deux bases ;
 *  - rivière : diagonale perpendiculaire, qui croise la voie du milieu au centre ;
 *  - jungle : les deux triangles entre les voies, avec camps neutres et obstacles.
 *
 * La carte est symétrique par rotation de 180° (tuile (x, y) <-> (79 - x, 79 - y)),
 * pour qu'aucune équipe ne soit avantagée.
 */

export const ARENA_SIZE = 80;
const MIRROR = ARENA_SIZE - 1;
/** Premier et dernier indices du terrain de jeu (le reste est du vide). */
const MIN = 5;
const MAX = 74;

const LANE_HALF_WIDTH = 2.5;
const BASE_RADIUS = 8.5;
const BLUE_BASE = { x: 12, y: 67 };
const RED_BASE = { x: MIRROR - 12, y: MIRROR - 67 };

/** Segments de voie (extrémités en indices de tuile). */
const LANE_SEGMENTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [7, 7, 7, 67], // haut : bord gauche
  [7, 7, 67, 7], // haut : bord supérieur
  [12, 72, 72, 72], // bas : bord inférieur
  [72, 12, 72, 72], // bas : bord droit
  [12, 67, 67, 12], // milieu : diagonale
];

/** Camps neutres, moitié « nord-ouest » (x + y < 79) ; l'autre moitié est le miroir. */
const CAMPS: ReadonlyArray<readonly [string, number, number]> = [
  ['camp-nw-1', 14, 50],
  ['camp-nw-2', 21, 41],
  ['camp-nw-3', 14, 30],
  ['camp-nw-4', 50, 14],
  ['camp-nw-5', 41, 21],
  ['camp-nw-6', 30, 14],
];
const OBJECTIVE = { id: 'objective-nw', x: 27, y: 27 };

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2));
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
}

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Bruit de valeur lissé, dans [0, 1). Sert à regrouper les obstacles en bosquets. */
function smoothNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return top + (bottom - top) * sy;
}

export function buildArena(seed = 0x5eed): ArenaMap {
  const tiles = new Uint8Array(ARENA_SIZE * ARENA_SIZE); // initialisé à Tile.Void
  const protectedTiles = new Uint8Array(ARENA_SIZE * ARENA_SIZE); // 1 = pas d'obstacle ici
  const at = (x: number, y: number): number => y * ARENA_SIZE + x;
  const get = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= ARENA_SIZE || y >= ARENA_SIZE ? Tile.Void : tiles[at(x, y)];
  const set = (x: number, y: number, kind: TileKind): void => {
    if (x >= 0 && y >= 0 && x < ARENA_SIZE && y < ARENA_SIZE) tiles[at(x, y)] = kind;
  };

  // 1. Jungle sur tout le terrain de jeu.
  for (let y = MIN; y <= MAX; y++) for (let x = MIN; x <= MAX; x++) set(x, y, Tile.Jungle);

  // 2. Rivière : bande de 3 tuiles le long de la diagonale x = y.
  for (let y = MIN; y <= MAX; y++) {
    for (let x = MIN; x <= MAX; x++) if (Math.abs(x - y) <= 1) set(x, y, Tile.River);
  }

  // 3. Clairières des camps et de l'objectif (et leurs miroirs).
  const landmarks: Landmark[] = [];
  const clear = (cx: number, cy: number, radius: number, overRiver: boolean): void => {
    for (let y = Math.floor(cy - radius - 2); y <= Math.ceil(cy + radius + 2); y++) {
      for (let x = Math.floor(cx - radius - 2); x <= Math.ceil(cx + radius + 2); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= radius + 1.5) protectedTiles[at(x, y)] = 1;
        const kind = get(x, y);
        if (d <= radius && (kind === Tile.Jungle || (overRiver && kind === Tile.River))) set(x, y, Tile.Camp);
      }
    }
  };
  for (const [id, x, y] of CAMPS) {
    clear(x, y, 2.5, false);
    clear(MIRROR - x, MIRROR - y, 2.5, false);
    landmarks.push({ kind: 'camp', id, tx: x, ty: y });
    landmarks.push({ kind: 'camp', id: id.replace('-nw-', '-se-'), tx: MIRROR - x, ty: MIRROR - y });
  }
  clear(OBJECTIVE.x, OBJECTIVE.y, 3.6, true);
  clear(MIRROR - OBJECTIVE.x, MIRROR - OBJECTIVE.y, 3.6, true);
  landmarks.push({ kind: 'objective', id: OBJECTIVE.id, tx: OBJECTIVE.x, ty: OBJECTIVE.y });
  landmarks.push({ kind: 'objective', id: 'objective-se', tx: MIRROR - OBJECTIVE.x, ty: MIRROR - OBJECTIVE.y });

  // 4. Voies (elles passent par-dessus la rivière : ce sont des gués).
  for (let y = MIN; y <= MAX; y++) {
    for (let x = MIN; x <= MAX; x++) {
      for (const [ax, ay, bx, by] of LANE_SEGMENTS) {
        if (distToSegment(x, y, ax, ay, bx, by) <= LANE_HALF_WIDTH) {
          set(x, y, Tile.Lane);
          break;
        }
      }
    }
  }

  // 5. Bases (au-dessus des voies).
  for (let y = MIN; y <= MAX; y++) {
    for (let x = MIN; x <= MAX; x++) {
      if (Math.hypot(x - BLUE_BASE.x, y - BLUE_BASE.y) <= BASE_RADIUS) set(x, y, Tile.BaseBlue);
      else if (Math.hypot(x - RED_BASE.x, y - RED_BASE.y) <= BASE_RADIUS) set(x, y, Tile.BaseRed);
    }
  }

  // 6. Cœurs de base : emprise 3×3, infranchissable.
  const CORE_SIZE = 3;
  const blueCore = { tx: 8, ty: 69 };
  const redCore = { tx: MIRROR - (blueCore.tx + CORE_SIZE - 1), ty: MIRROR - (blueCore.ty + CORE_SIZE - 1) };
  for (const c of [blueCore, redCore]) {
    for (let dy = 0; dy < CORE_SIZE; dy++) for (let dx = 0; dx < CORE_SIZE; dx++) set(c.tx + dx, c.ty + dy, Tile.Structure);
  }
  landmarks.push({ kind: 'core', team: 'blue', tx: blueCore.tx, ty: blueCore.ty, size: CORE_SIZE });
  landmarks.push({ kind: 'core', team: 'red', tx: redCore.tx, ty: redCore.ty, size: CORE_SIZE });

  // 7. Obstacles de jungle : bosquets générés sur une moitié puis recopiés en miroir.
  const rng = mulberry32(seed);
  const isOpenKind = (k: number): boolean => k === Tile.Jungle || k === Tile.Wall;
  for (let y = MIN; y <= MAX; y++) {
    for (let x = MIN; x <= MAX; x++) {
      if (x + y >= MIRROR) continue; // moitié nord-ouest uniquement
      if (get(x, y) !== Tile.Jungle || protectedTiles[at(x, y)]) continue;
      // On garde une tuile libre autour des voies, de la rivière, des camps et des bases.
      let free = true;
      for (let dy = -1; dy <= 1 && free; dy++) for (let dx = -1; dx <= 1; dx++) if (!isOpenKind(get(x + dx, y + dy))) { free = false; break; }
      if (!free) continue;
      const n = smoothNoise(x / 4.2, y / 4.2, seed) * 0.72 + smoothNoise(x / 1.6, y / 1.6, seed + 7) * 0.28;
      if (n + (rng() - 0.5) * 0.08 > 0.6) {
        set(x, y, Tile.Wall);
        set(MIRROR - x, MIRROR - y, Tile.Wall);
      }
    }
  }

  // 8. Garantie de connexité : toute tuile franchissable non reliée à la base bleue devient un obstacle.
  const spawnTile = { x: 14, y: 65 };
  const seen = new Uint8Array(ARENA_SIZE * ARENA_SIZE);
  const queue: number[] = [at(spawnTile.x, spawnTile.y)];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % ARENA_SIZE;
    const cy = (cur - cx) / ARENA_SIZE;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= ARENA_SIZE || ny >= ARENA_SIZE) continue;
      const ni = at(nx, ny);
      if (seen[ni] || isBlockedKind(tiles[ni])) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  for (let i = 0; i < tiles.length; i++) {
    if (!seen[i] && !isBlockedKind(tiles[i])) tiles[i] = Tile.Wall;
  }

  return new ArenaMap(ARENA_SIZE, ARENA_SIZE, tiles, landmarks, {
    blue: tileCenter(spawnTile.x, spawnTile.y),
    red: tileCenter(MIRROR - spawnTile.x, MIRROR - spawnTile.y),
  });
}
