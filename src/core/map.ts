import { TILE_SIZE } from './iso';
import type { Vec2 } from './math';

/** Nature d'une tuile de l'arène. Les valeurs sont stockées dans un Uint8Array. */
export const Tile = {
  /** Abîme / falaise : infranchissable (tout ce qui est hors du terrain de jeu). */
  Void: 0,
  Lane: 1,
  Jungle: 2,
  BaseBlue: 3,
  BaseRed: 4,
  /** Rivière peu profonde : franchissable. */
  River: 5,
  /** Clairière d'un camp ou d'un objectif neutre. */
  Camp: 6,
  /** Obstacle naturel (arbre, rocher) : infranchissable. */
  Wall: 7,
  /** Emprise d'une structure (cœur de base) : infranchissable. */
  Structure: 8,
} as const;

export type TileKind = (typeof Tile)[keyof typeof Tile];

export type Team = 'blue' | 'red';

export function isBlockedKind(kind: number): boolean {
  return kind === Tile.Void || kind === Tile.Wall || kind === Tile.Structure;
}

/** Repères de la carte, utilisés pour l'affichage et, plus tard, pour la logique de partie. */
export type Landmark =
  /** Cœur de base : (tx, ty) est la tuile haut-gauche de l'emprise carrée de côté `size`. */
  | { kind: 'core'; team: Team; tx: number; ty: number; size: number }
  | { kind: 'camp'; id: string; tx: number; ty: number }
  | { kind: 'objective'; id: string; tx: number; ty: number };

export class ArenaMap {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly tiles: Uint8Array,
    readonly landmarks: readonly Landmark[],
    /** Points d'apparition des héros, en coordonnées monde. */
    readonly spawns: Readonly<Record<Team, Vec2>>,
  ) {}

  /** Largeur du monde en unités de jeu. */
  get worldWidth(): number {
    return this.width * TILE_SIZE;
  }

  get worldHeight(): number {
    return this.height * TILE_SIZE;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  /** Nature de la tuile ; tout ce qui sort de la grille est du vide. */
  kindAt(tx: number, ty: number): TileKind {
    if (!this.inBounds(tx, ty)) return Tile.Void;
    return this.tiles[ty * this.width + tx] as TileKind;
  }

  isBlockedTile(tx: number, ty: number): boolean {
    return isBlockedKind(this.kindAt(tx, ty));
  }

  /** Vrai si le point monde (wx, wy) se trouve dans une tuile infranchissable. */
  isBlockedAt(wx: number, wy: number): boolean {
    return this.isBlockedTile(Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE));
  }
}

/** Centre d'une tuile en coordonnées monde. */
export function tileCenter(tx: number, ty: number): Vec2 {
  return { x: (tx + 0.5) * TILE_SIZE, y: (ty + 0.5) * TILE_SIZE };
}
