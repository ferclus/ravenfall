import { circleOverlapsBlocked, segmentClear } from './collision';
import { TILE_SIZE } from './iso';
import type { ArenaMap } from './map';
import { tileCenter } from './map';
import type { Vec2 } from './math';

/**
 * Recherche de chemin A* sur la grille (8 directions, sans couper les angles),
 * suivie d'un lissage par visibilité pour obtenir des trajectoires naturelles.
 */

const SQRT2 = Math.SQRT2;

/**
 * Tuile franchissable la plus proche de (tx, ty), par anneaux croissants.
 * Renvoie null si rien n'est trouvé dans `maxRadius` tuiles.
 */
export function nearestWalkableTile(
  map: ArenaMap,
  tx: number,
  ty: number,
  maxRadius = 10,
): { x: number; y: number } | null {
  if (!map.isBlockedTile(tx, ty)) return { x: tx, y: ty };
  for (let ring = 1; ring <= maxRadius; ring++) {
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        if (map.isBlockedTile(tx + dx, ty + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x: tx + dx, y: ty + dy };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Tas binaire minimal sur les clés numériques (priorité = f). */
class MinHeap {
  private keys: number[] = [];
  private prios: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, prio: number): void {
    this.keys.push(key);
    this.prios.push(prio);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.prios[parent] <= this.prios[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.keys[0];
    const lastKey = this.keys.pop() as number;
    const lastPrio = this.prios.pop() as number;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.prios[0] = lastPrio;
      let i = 0;
      const n = this.keys.length;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < n && this.prios[l] < this.prios[m]) m = l;
        if (r < n && this.prios[r] < this.prios[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.prios[a], this.prios[b]] = [this.prios[b], this.prios[a]];
  }
}

const NEIGHBORS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Chemin de `from` vers `to` pour un cercle de rayon `radius`.
 * Renvoie la liste des points de passage (sans le point de départ), ou null si la cible est inatteignable.
 * Si `to` est dans un obstacle, la cible devient la tuile libre la plus proche.
 */
export function findPath(map: ArenaMap, from: Vec2, to: Vec2, radius: number): Vec2[] | null {
  const startT = nearestWalkableTile(map, Math.floor(from.x / TILE_SIZE), Math.floor(from.y / TILE_SIZE));
  const clickT = { x: Math.floor(to.x / TILE_SIZE), y: Math.floor(to.y / TILE_SIZE) };
  const goalT = nearestWalkableTile(map, clickT.x, clickT.y);
  if (!startT || !goalT) return null;

  // Le point visé exact est conservé s'il est franchissable ; sinon on vise le centre de la tuile libre.
  const exact = !map.isBlockedTile(clickT.x, clickT.y) && !circleOverlapsBlocked(map, to, radius);
  const goalPoint: Vec2 = exact ? { x: to.x, y: to.y } : tileCenter(goalT.x, goalT.y);

  // Chemin direct : le cas le plus courant en terrain dégagé.
  if (segmentClear(map, from, goalPoint, radius)) return [goalPoint];

  const w = map.width;
  const startIdx = startT.y * w + startT.x;
  const goalIdx = goalT.y * w + goalT.x;
  const g = new Float32Array(map.width * map.height).fill(Infinity);
  const parent = new Int32Array(map.width * map.height).fill(-1);
  const closed = new Uint8Array(map.width * map.height);
  const heap = new MinHeap();

  const heuristic = (x: number, y: number): number => {
    const dx = Math.abs(x - goalT.x);
    const dy = Math.abs(y - goalT.y);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  };

  g[startIdx] = 0;
  heap.push(startIdx, heuristic(startT.x, startT.y));
  let found = false;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (const [dx, dy, cost] of NEIGHBORS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (map.isBlockedTile(nx, ny)) continue;
      // Pas de coupe d'angle : un déplacement diagonal exige les deux cases orthogonales libres.
      if (dx !== 0 && dy !== 0 && (map.isBlockedTile(cx + dx, cy) || map.isBlockedTile(cx, cy + dy))) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const ng = g[cur] + cost;
      if (ng < g[ni]) {
        g[ni] = ng;
        parent[ni] = cur;
        heap.push(ni, ng + heuristic(nx, ny));
      }
    }
  }
  if (!found) return null;

  // Reconstruction : centres de tuiles du départ à l'arrivée.
  const nodes: Vec2[] = [];
  for (let i = goalIdx; i !== -1; i = parent[i]) {
    const x = i % w;
    nodes.push(tileCenter(x, (i - x) / w));
  }
  nodes.reverse();
  nodes[0] = { x: from.x, y: from.y };
  nodes[nodes.length - 1] = goalPoint;

  // Lissage : on saute tous les points intermédiaires visibles depuis le point d'ancrage.
  const path: Vec2[] = [];
  let anchor = 0;
  while (anchor < nodes.length - 1) {
    let next = anchor + 1;
    for (let k = nodes.length - 1; k > anchor + 1; k--) {
      if (segmentClear(map, nodes[anchor], nodes[k], radius)) {
        next = k;
        break;
      }
    }
    path.push(nodes[next]);
    anchor = next;
  }
  return path;
}
