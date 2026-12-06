import * as art from './painters';
import type { Ctx } from './painters';

/** Nombre de variantes peintes pour chaque famille de sprites. */
export const VARIANTS = {
  lane: 8,
  jungle: 6,
  baseBlue: 6,
  baseRed: 6,
  river: 4,
  camp: 3,
  tree: 6,
  rock: 6,
} as const;

export interface AtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Point d'ancrage (en pixels, dans le sprite) : pieds d'un personnage, pied d'un arbre... */
  ox: number;
  oy: number;
}

export interface Atlas {
  canvas: HTMLCanvasElement;
  frames: Record<string, AtlasFrame>;
}

interface SpriteSpec {
  name: string;
  w: number;
  h: number;
  ox?: number;
  oy?: number;
  paint: (ctx: Ctx) => void;
}

const CLIFF_FRAME_W = 64 + 4;
const CLIFF_FRAME_H = 32 + art.CLIFF_H + 4;

function specs(): SpriteSpec[] {
  const list: SpriteSpec[] = [];
  const ground = (name: string, paint: (ctx: Ctx) => void): void => {
    list.push({ name, w: art.GROUND_W, h: art.GROUND_H, paint });
  };
  for (let i = 0; i < VARIANTS.lane; i++) ground(`lane_${i}`, (c) => art.paintLane(c, i));
  for (let i = 0; i < VARIANTS.jungle; i++) ground(`jungle_${i}`, (c) => art.paintJungle(c, i));
  for (let i = 0; i < VARIANTS.river; i++) ground(`river_${i}`, (c) => art.paintRiver(c, i));
  for (let i = 0; i < VARIANTS.camp; i++) ground(`camp_${i}`, (c) => art.paintCamp(c, i));
  for (let i = 0; i < VARIANTS.baseBlue; i++) ground(`baseBlue_${i}`, (c) => art.paintBase(c, 'blue', i));
  for (let i = 0; i < VARIANTS.baseRed; i++) ground(`baseRed_${i}`, (c) => art.paintBase(c, 'red', i));

  list.push({ name: 'cliffR', w: CLIFF_FRAME_W, h: CLIFF_FRAME_H, paint: (c) => art.paintCliff(c, 'right', CLIFF_FRAME_W, CLIFF_FRAME_H) });
  list.push({ name: 'cliffL', w: CLIFF_FRAME_W, h: CLIFF_FRAME_H, paint: (c) => art.paintCliff(c, 'left', CLIFF_FRAME_W, CLIFF_FRAME_H) });

  for (let i = 0; i < VARIANTS.tree; i++) {
    list.push({ name: `tree_${i}`, w: art.TREE_W, h: art.TREE_H, ox: art.TREE_ORIGIN.x, oy: art.TREE_ORIGIN.y, paint: (c) => art.paintTree(c, i) });
  }
  for (let i = 0; i < VARIANTS.rock; i++) {
    list.push({ name: `rock_${i}`, w: art.ROCK_W, h: art.ROCK_H, ox: art.ROCK_ORIGIN.x, oy: art.ROCK_ORIGIN.y, paint: (c) => art.paintRock(c, i) });
  }
  list.push({ name: 'core_blue', w: art.CORE_W, h: art.CORE_H, ox: art.CORE_ORIGIN.x, oy: art.CORE_ORIGIN.y, paint: (c) => art.paintCore(c, 'blue') });
  list.push({ name: 'core_red', w: art.CORE_W, h: art.CORE_H, ox: art.CORE_ORIGIN.x, oy: art.CORE_ORIGIN.y, paint: (c) => art.paintCore(c, 'red') });

  list.push({ name: 'shadow', w: art.SHADOW_W, h: art.SHADOW_H, ox: art.SHADOW_W / 2, oy: art.SHADOW_H / 2, paint: (c) => art.paintShadow(c) });
  list.push({ name: 'ring_blue', w: art.RING_W, h: art.RING_H, ox: art.RING_W / 2, oy: art.RING_H / 2, paint: (c) => art.paintRing(c, '#5aa9ff', 3, 8) });
  list.push({ name: 'ring_red', w: art.RING_W, h: art.RING_H, ox: art.RING_W / 2, oy: art.RING_H / 2, paint: (c) => art.paintRing(c, '#ff5a6e', 3, 8) });
  list.push({ name: 'ring_ash', w: art.RING_W, h: art.RING_H, ox: art.RING_W / 2, oy: art.RING_H / 2, paint: (c) => art.paintRing(c, '#b9a4d8', 3, 8) });
  list.push({ name: 'ring_fx', w: art.RING_W, h: art.RING_H, ox: art.RING_W / 2, oy: art.RING_H / 2, paint: (c) => art.paintRing(c, '#d6a8ff', 4, 12) });
  list.push({ name: 'hero_corvane', w: art.HERO_W, h: art.HERO_H, ox: art.HERO_ORIGIN.x, oy: art.HERO_ORIGIN.y, paint: (c) => art.paintHero(c) });
  list.push({ name: 'dummy', w: art.DUMMY_W, h: art.DUMMY_H, ox: art.DUMMY_ORIGIN.x, oy: art.DUMMY_ORIGIN.y, paint: (c) => art.paintDummy(c) });
  list.push({ name: 'bolt', w: art.BOLT_W, h: art.BOLT_H, ox: art.BOLT_ORIGIN.x, oy: art.BOLT_ORIGIN.y, paint: (c) => art.paintBolt(c) });
  for (const flap of [0, 1] as const) {
    list.push({ name: `crow_${flap}`, w: art.CROW_W, h: art.CROW_H, ox: art.CROW_ORIGIN.x, oy: art.CROW_ORIGIN.y, paint: (c) => art.paintCrow(c, flap) });
  }
  list.push({ name: 'glow', w: art.GLOW_SIZE, h: art.GLOW_SIZE, ox: art.GLOW_SIZE / 2, oy: art.GLOW_SIZE / 2, paint: (c) => art.paintGlow(c) });
  list.push({ name: 'feather', w: art.FEATHER_W, h: art.FEATHER_H, ox: art.FEATHER_W / 2, oy: art.FEATHER_H / 2, paint: (c) => art.paintFeather(c) });
  list.push({ name: 'spark', w: art.SPARK_SIZE, h: art.SPARK_SIZE, ox: art.SPARK_SIZE / 2, oy: art.SPARK_SIZE / 2, paint: (c) => art.paintSpark(c) });
  return list;
}

const ATLAS_WIDTH = 2048;
const PADDING = 2;

/**
 * Peint tous les sprites sur une seule texture (un seul chargement GPU, un seul lot de rendu).
 * Nécessite un navigateur (Canvas 2D) ; l'appel est fait une fois au démarrage de la scène.
 */
export function buildAtlas(doc: Document = document): Atlas {
  const list = specs();

  // Placement par « étagères » : on remplit une ligne, puis on passe à la suivante.
  const frames: Record<string, AtlasFrame> = {};
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const s of list) {
    if (x + s.w + PADDING > ATLAS_WIDTH) {
      x = 0;
      y += rowH + PADDING;
      rowH = 0;
    }
    frames[s.name] = { x, y, w: s.w, h: s.h, ox: s.ox ?? 0, oy: s.oy ?? 0 };
    x += s.w + PADDING;
    rowH = Math.max(rowH, s.h);
  }
  const height = Math.max(64, Math.pow(2, Math.ceil(Math.log2(y + rowH + PADDING))));

  const canvas = doc.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponible : impossible de peindre les sprites.');

  for (const s of list) {
    const f = frames[s.name];
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.w, f.h);
    ctx.clip();
    ctx.translate(f.x, f.y);
    s.paint(ctx);
    ctx.restore();
  }
  return { canvas, frames };
}
