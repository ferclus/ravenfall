import { screenAngleOfWorldDir, worldToScreen } from '../../core/iso';
import { lerp } from '../../core/math';
import type { Dummy, Hero, Projectile } from '../../core/entities';
import type { Simulation } from '../../core/sim';
import type { Atlas, AtlasFrame } from '../art/atlas';
import type { ArenaLayout, DrawItem } from '../art/layout';
import type { CameraController, Viewport, ViewRect } from '../input/CameraController';
import type { Effects } from './Effects';

/**
 * Rendu Canvas 2D de l'arène isométrique.
 *
 * Ordre de dessin : fond, sol (déjà trié de l'arrière vers l'avant), puis décors et entités
 * mélangés par profondeur (les héros passent derrière un arbre situé devant eux), puis barres
 * de vie et effets. Seul ce qui est visible à l'écran est dessiné.
 */

/** Résolution maximale du canvas par rapport aux pixels CSS : au-delà, le coût n'améliore plus l'image. */
const MAX_PIXEL_RATIO = 1.5;
const BACKGROUND = '#07080d';
/** Marge de sécurité autour de l'écran pour le tri des sprites (arbres hauts, ombres...). */
const CULL_MARGIN = 160;

const HERO_BAR = { w: 78, h: 9, lift: 128 };
const DUMMY_BAR = { w: 58, h: 7, lift: 112 };
const BOLT_LIFT = 38;

/** Sprite statique avec sa boîte englobante (espace écran-iso), prêt à être testé contre l'écran. */
interface StaticSprite {
  frame: AtlasFrame;
  /** Position du coin haut-gauche du sprite dessiné. */
  x: number;
  y: number;
  /** Position de l'ancrage, utilisée pour les sprites inversés. */
  ax: number;
  ay: number;
  scale: number;
  flip: boolean;
  depth: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Entity =
  | { kind: 'hero'; depth: number; hero: Hero }
  | { kind: 'dummy'; depth: number; dummy: Dummy }
  | { kind: 'projectile'; depth: number; projectile: Projectile };

export interface FrameInput {
  sim: Simulation;
  /** Part du pas de simulation en cours, entre 0 et 1 : sert à interpoler les positions. */
  alpha: number;
  camera: CameraController;
  effects: Effects;
  /** Horloge d'animation, en secondes. */
  time: number;
}

export class Renderer {
  viewport: Viewport = { width: 1, height: 1 };

  private readonly ctx: CanvasRenderingContext2D;
  private readonly ground: StaticSprite[] = [];
  private readonly props: StaticSprite[] = [];
  private readonly entities: Entity[] = [];
  /** Pixels du canvas par pixel CSS. */
  private scale = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly atlas: Atlas,
    layout: ArenaLayout,
  ) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D indisponible : ce navigateur ne peut pas afficher le jeu.');
    this.ctx = ctx;

    for (const item of layout.ground) {
      const s = this.toStatic(item, false);
      if (s) this.ground.push(s);
    }
    for (const item of layout.props) {
      const s = this.toStatic(item, true);
      if (s) this.props.push(s);
    }
    this.props.sort((a, b) => a.depth - b.depth);
    this.resize();
  }

  /** À appeler quand la taille du canvas à l'écran change. */
  resize(): void {
    const cssW = Math.max(1, this.canvas.clientWidth);
    const cssH = Math.max(1, this.canvas.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    this.canvas.width = Math.max(1, Math.round(cssW * ratio));
    this.canvas.height = Math.max(1, Math.round(cssH * ratio));
    this.scale = this.canvas.width / cssW;
    this.viewport = { width: cssW, height: cssH };
  }

  draw(f: FrameInput): void {
    const { ctx, canvas } = this;
    const { camera } = f;
    const s = this.scale * camera.zoom;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, s, canvas.width / 2 - camera.center.x * s, canvas.height / 2 - camera.center.y * s);

    const view = camera.getView(this.viewport, CULL_MARGIN);
    this.drawGround(view);
    this.drawWorld(f, view);
    this.drawBars(f);
    f.effects.draw(ctx);
  }

  // ------------------------------------------------------------------ sol

  private drawGround(view: ViewRect): void {
    const { ctx } = this;
    const img = this.atlas.canvas;
    for (const s of this.ground) {
      if (s.x1 < view.x0 || s.x0 > view.x1 || s.y1 < view.y0 || s.y0 > view.y1) continue;
      const fr = s.frame;
      ctx.drawImage(img, fr.x, fr.y, fr.w, fr.h, s.x, s.y, fr.w, fr.h);
    }
  }

  // ------------------------------------------------- décors et entités

  private drawWorld(f: FrameInput, view: ViewRect): void {
    const { sim, alpha } = f;
    const list = this.entities;
    list.length = 0;

    const visible = (x: number, y: number): boolean =>
      x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1 + 120;

    for (const hero of sim.heroes) {
      const p = this.interp(hero.prevPos.x, hero.prevPos.y, hero.pos.x, hero.pos.y, alpha);
      if (visible(p.x, p.y)) list.push({ kind: 'hero', depth: p.y, hero });
    }
    for (const dummy of sim.dummies) {
      if (!dummy.alive) continue;
      const p = worldToScreen(dummy.pos.x, dummy.pos.y);
      if (visible(p.x, p.y)) list.push({ kind: 'dummy', depth: p.y, dummy });
    }
    for (const projectile of sim.projectiles) {
      const p = this.interp(projectile.prevPos.x, projectile.prevPos.y, projectile.pos.x, projectile.pos.y, alpha);
      if (visible(p.x, p.y)) list.push({ kind: 'projectile', depth: p.y + 1, projectile });
    }
    list.sort((a, b) => a.depth - b.depth);

    // Fusion de deux listes triées : décors (déjà triés) et entités (triées ci-dessus).
    let next = 0;
    for (const prop of this.props) {
      if (prop.x1 < view.x0 || prop.x0 > view.x1 || prop.y1 < view.y0 || prop.y0 > view.y1) continue;
      while (next < list.length && list[next].depth <= prop.depth) this.drawEntity(list[next++], f);
      this.drawStatic(prop);
    }
    while (next < list.length) this.drawEntity(list[next++], f);
  }

  private drawStatic(s: StaticSprite): void {
    const { ctx } = this;
    const fr = s.frame;
    const w = fr.w * s.scale;
    const h = fr.h * s.scale;
    if (!s.flip) {
      ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, s.x, s.y, w, h);
      return;
    }
    ctx.save();
    ctx.translate(s.ax, s.ay);
    ctx.scale(-1, 1);
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox * s.scale, -fr.oy * s.scale, w, h);
    ctx.restore();
  }

  private drawEntity(e: Entity, f: FrameInput): void {
    switch (e.kind) {
      case 'hero':
        this.drawHero(e.hero, f);
        break;
      case 'dummy':
        this.drawDummy(e.dummy, f);
        break;
      case 'projectile':
        this.drawProjectile(e.projectile, f.alpha);
        break;
    }
  }

  private drawHero(h: Hero, f: FrameInput): void {
    const p = this.interp(h.prevPos.x, h.prevPos.y, h.pos.x, h.pos.y, f.alpha);
    const footprint = h.radius * Math.SQRT2;
    this.sprite('shadow', p.x, p.y, (footprint * 1.15) / 36);
    this.sprite(h.team === 'blue' ? 'ring_blue' : 'ring_red', p.x, p.y, (footprint * 1.2) / 60);

    const bob = h.moving ? -Math.abs(Math.sin(f.time * 11)) * 3 : 0;
    // Le sprite tient son bâton à droite : on le retourne quand le héros regarde vers la gauche de l'écran.
    const screenAngle = screenAngleOfWorldDir(Math.cos(h.facing), Math.sin(h.facing));
    this.sprite(`hero_${h.championId}`, p.x, p.y + bob, 1, Math.cos(screenAngle) < -0.15);
  }

  private drawDummy(d: Dummy, f: FrameInput): void {
    const p = worldToScreen(d.pos.x, d.pos.y);
    this.sprite('shadow', p.x, p.y, (d.radius * Math.SQRT2 * 1.1) / 36);
    const angle = f.effects.wobbleAngle(d.id);
    this.sprite('dummy', p.x, p.y, 1, false, angle);
  }

  private drawProjectile(pr: Projectile, alpha: number): void {
    const { ctx } = this;
    const fr = this.atlas.frames.bolt;
    if (!fr) return;
    const p = this.interp(pr.prevPos.x, pr.prevPos.y, pr.pos.x, pr.pos.y, alpha);
    ctx.save();
    ctx.translate(p.x, p.y - BOLT_LIFT);
    ctx.rotate(screenAngleOfWorldDir(pr.dir.x, pr.dir.y));
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox, -fr.oy, fr.w, fr.h);
    ctx.restore();
  }

  /** Dessine une frame de l'atlas ancrée en (x, y), éventuellement retournée ou penchée. */
  private sprite(name: string, x: number, y: number, scale = 1, flip = false, rotation = 0): void {
    const fr = this.atlas.frames[name];
    if (!fr) return;
    const { ctx } = this;
    const w = fr.w * scale;
    const h = fr.h * scale;
    if (!flip && rotation === 0) {
      ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, x - fr.ox * scale, y - fr.oy * scale, w, h);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    if (rotation !== 0) ctx.rotate(rotation);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox * scale, -fr.oy * scale, w, h);
    ctx.restore();
  }

  // ---------------------------------------------------------- barres de vie

  private drawBars(f: FrameInput): void {
    for (const hero of f.sim.heroes) {
      const p = this.interp(hero.prevPos.x, hero.prevPos.y, hero.pos.x, hero.pos.y, f.alpha);
      const x = p.x - HERO_BAR.w / 2;
      const y = p.y - HERO_BAR.lift;
      const color = hero.team === 'blue' ? '#4fb4ff' : '#ff6a7a';
      this.bar(x, y, HERO_BAR.w, HERO_BAR.h, hero.hp / hero.maxHp, '#4fcf8e', color);
      this.bar(x, y + HERO_BAR.h + 2, HERO_BAR.w, 4, hero.mana / hero.maxMana, '#5b8cff', null);
    }
    for (const d of f.sim.dummies) {
      if (!d.alive) continue;
      const p = worldToScreen(d.pos.x, d.pos.y);
      this.bar(p.x - DUMMY_BAR.w / 2, p.y - DUMMY_BAR.lift, DUMMY_BAR.w, DUMMY_BAR.h, d.hp / d.maxHp, '#d8a24a', null);
    }
  }

  private bar(x: number, y: number, w: number, h: number, ratio: number, fill: string, edge: string | null): void {
    const { ctx } = this;
    const r = Math.max(0, Math.min(1, ratio));
    ctx.fillStyle = 'rgba(8, 6, 12, 0.85)';
    ctx.fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w * r, h);
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
    }
  }

  // ------------------------------------------------------------- utilitaires

  /** Position écran-iso interpolée entre deux ticks de simulation. */
  private interp(px: number, py: number, x: number, y: number, alpha: number): { x: number; y: number } {
    return worldToScreen(lerp(px, x, alpha), lerp(py, y, alpha));
  }

  private toStatic(item: DrawItem, anchored: boolean): StaticSprite | null {
    const fr = this.atlas.frames[item.frame];
    if (!fr) return null;
    const scale = item.scale ?? 1;
    const w = fr.w * scale;
    const h = fr.h * scale;
    // Les sols sont positionnés par leur coin haut-gauche, les décors par leur point d'ancrage.
    const x = anchored ? item.x - fr.ox * scale : item.x;
    const y = anchored ? item.y - fr.oy * scale : item.y;
    const flip = Boolean(item.flipX);
    // Un sprite retourné occupe le côté opposé de son ancre : on prend la boîte la plus large.
    const reach = Math.max(fr.ox, fr.w - fr.ox) * scale;
    return {
      frame: fr,
      x,
      y,
      ax: item.x,
      ay: item.y,
      scale,
      flip,
      depth: item.depth,
      x0: flip ? item.x - reach : x,
      y0: y,
      x1: flip ? item.x + reach : x + w,
      y1: y + h,
    };
  }
}
