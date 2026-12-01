import { tileToScreen } from '../../core/iso';
import type { ArenaMap, TileKind } from '../../core/map';
import { Tile } from '../../core/map';
import { VARIANTS } from './atlas';
import { CLIFF_H, GROUND_H, GROUND_W } from './painters';

/**
 * Transforme la carte logique en liste de sprites à dessiner.
 * Ce fichier ne touche ni Phaser ni le DOM : la scène Phaser et l'aperçu de développement
 * consomment exactement la même liste, ce qui garantit que ce qu'on vérifie est ce qu'on joue.
 */

export interface DrawItem {
  /** Nom de la frame dans l'atlas. */
  frame: string;
  /** Sol : coin haut-gauche du sprite. Décors : position de l'ancrage (pied) du sprite. */
  x: number;
  y: number;
  /** Tri en profondeur : plus grand = plus proche du spectateur. */
  depth: number;
  flipX?: boolean;
  scale?: number;
  /** Tuile d'origine (sol et falaises uniquement) : sert à découper le sol en blocs. */
  tile?: { tx: number; ty: number };
}

export interface ArenaLayout {
  /** Sol et falaises, déjà ordonnés de l'arrière vers l'avant. */
  ground: DrawItem[];
  /** Arbres, rochers, cœurs : à trier en profondeur avec les entités. */
  props: DrawItem[];
  /** Emprise de la carte à l'écran. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Hachage entier déterministe vers [0, 1). */
function hash01(x: number, y: number, salt: number): number {
  let h = (Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 7, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function groundFrame(kind: TileKind, tx: number, ty: number): string | null {
  const pick = (n: number, salt: number): number => Math.floor(hash01(tx, ty, salt) * n);
  switch (kind) {
    case Tile.Lane:
      return `lane_${pick(VARIANTS.lane, 1)}`;
    case Tile.Jungle:
    case Tile.Wall: // les obstacles se dressent sur un sol de jungle
      return `jungle_${pick(VARIANTS.jungle, 2)}`;
    case Tile.River:
      return `river_${pick(VARIANTS.river, 3)}`;
    case Tile.Camp:
      return `camp_${pick(VARIANTS.camp, 4)}`;
    case Tile.BaseBlue:
    case Tile.Structure: // le cœur est posé sur le sol de sa base (voir ci-dessous)
      return `baseBlue_${pick(VARIANTS.baseBlue, 5)}`;
    case Tile.BaseRed:
      return `baseRed_${pick(VARIANTS.baseRed, 6)}`;
    default:
      return null;
  }
}

export function layoutArena(map: ArenaMap): ArenaLayout {
  const ground: DrawItem[] = [];
  const props: DrawItem[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };

  // Équipe propriétaire d'une tuile de structure : celle des cœurs de la carte.
  const coreTeam = (tx: number, ty: number): 'blue' | 'red' | null => {
    for (const l of map.landmarks) {
      if (l.kind === 'core' && tx >= l.tx && tx < l.tx + l.size && ty >= l.ty && ty < l.ty + l.size) return l.team;
    }
    return null;
  };

  // Ordre du peintre : par diagonales (tx + ty croissant). Les falaises d'une tuile sont posées juste après elle.
  for (let sum = 0; sum <= map.width + map.height - 2; sum++) {
    for (let tx = Math.max(0, sum - (map.height - 1)); tx <= Math.min(map.width - 1, sum); tx++) {
      const ty = sum - tx;
      const kind = map.kindAt(tx, ty);
      let frame = groundFrame(kind, tx, ty);
      if (!frame) continue;
      if (kind === Tile.Structure && coreTeam(tx, ty) === 'red') frame = frame.replace('baseBlue', 'baseRed');

      const o = tileToScreen(tx, ty);
      const tile = { tx, ty };
      ground.push({ frame, x: o.x - GROUND_W / 2, y: o.y - 1, depth: 0, tile });
      grow(o.x - 64, o.y);
      grow(o.x + 64, o.y + 64);

      // Falaises : visibles sous les bords sud-est et sud-ouest, quand le voisin est du vide.
      if (map.kindAt(tx + 1, ty) === Tile.Void) {
        ground.push({ frame: 'cliffR', x: o.x - 2, y: o.y + 32 - 2, depth: 0, tile });
        grow(o.x + 64, o.y + 64 + CLIFF_H);
      }
      if (map.kindAt(tx, ty + 1) === Tile.Void) {
        ground.push({ frame: 'cliffL', x: o.x - 64 - 2, y: o.y + 32 - 2, depth: 0, tile });
        grow(o.x - 64, o.y + 64 + CLIFF_H);
      }

      if (kind === Tile.Wall) {
        const isTree = hash01(tx, ty, 10) < 0.68;
        const variant = Math.floor(hash01(tx, ty, 11) * (isTree ? VARIANTS.tree : VARIANTS.rock));
        const cy = o.y + 32; // centre de la tuile
        props.push({
          frame: `${isTree ? 'tree' : 'rock'}_${variant}`,
          x: o.x,
          y: cy,
          depth: cy,
          flipX: hash01(tx, ty, 12) > 0.5,
          scale: 0.9 + hash01(tx, ty, 13) * 0.25,
        });
        grow(o.x - 60, cy - 150);
      }
    }
  }

  // Cœurs de base : le sprite couvre l'emprise 3 × 3 et se range avec les autres décors.
  for (const l of map.landmarks) {
    if (l.kind !== 'core') continue;
    const c = tileToScreen(l.tx + l.size / 2, l.ty + l.size / 2);
    props.push({ frame: `core_${l.team}`, x: c.x, y: c.y, depth: c.y });
    grow(c.x - 200, c.y - 290);
  }

  return { ground, props, bounds: { minX, minY, maxX, maxY } };
}
