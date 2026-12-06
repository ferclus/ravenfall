import { screenAngleOfWorldDir, worldToScreen } from '../../core/iso';
import { lerp } from '../../core/math';
import type { Dummy, Hero, Missile, Projectile, Zone } from '../../core/entities';
import type { Team } from '../../core/map';
import type { Simulation } from '../../core/sim';
import type { Atlas, AtlasFrame } from '../art/atlas';
import type { ArenaLayout, DrawItem } from '../art/layout';
import type { CameraController, Viewport, ViewRect } from '../input/CameraController';
import { facesLeft } from './Animator';
import type { Animator, Pose } from './Animator';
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
/** Le missile d'attaque de base part de la main et vise le torse : plus haut, plus petit qu'un trait de corbeau. */
const MISSILE_LIFT = 66;
const MISSILE_SCALE = 0.55;
/** Nombre de segments du cercle de portée (assez pour paraître rond une fois aplati par la perspective). */
const RANGE_SEGMENTS = 72;
/** Missiles de compétence dessinés comme un vol de corbeaux plutôt que comme un éclat de lumière. */
const FLOCK_MISSILES: ReadonlySet<string> = new Set(['corvane-r']);
const FLOCK_SIZE = 5;
/** Corbeaux qui tournent au-dessus d'une zone en préparation. */
const ZONE_CROWS = 7;
const ZONE_SEGMENTS = 48;
const ZONE_RUNES = 12;
const OWN_ZONE = '190, 140, 255';
const ENEMY_ZONE = '255, 100, 120';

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
  | { kind: 'projectile'; depth: number; projectile: Projectile }
  | { kind: 'missile'; depth: number; missile: Missile };

/** Nom affiché au-dessus d'un héros (parties à plusieurs). `you` met en avant le héros du joueur. */
export interface HeroLabel {
  text: string;
  you: boolean;
}

export interface FrameInput {
  sim: Simulation;
  /** Noms à afficher au-dessus des héros, par identifiant de héros ; absent = aucun nom (entraînement). */
  labels?: ReadonlyMap<string, HeroLabel>;
  /** Cible survolée par le curseur, ou null. */
  hoverId: string | null;
  /** Cible d'attaque du héros du joueur, ou null. */
  targetId: string | null;
  /** Héros dont on dessine la portée d'attaque (touche C maintenue), ou null. */
  rangeHero: Hero | null;
  /** Part du pas de simulation en cours, entre 0 et 1 : sert à interpoler les positions. */
  alpha: number;
  camera: CameraController;
  effects: Effects;
  /** Horloge d'animation, en secondes. */
  time: number;
  /** Équipe du joueur : colore les zones alliées et ennemies différemment. */
  viewerTeam: Team;
  animator: Animator;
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
    // Le tremblement d'écran déplace la vue seulement pour le dessin : la caméra elle-même ne bouge pas.
    const shake = f.effects.shakeOffset(f.time);
    ctx.setTransform(s, 0, 0, s, canvas.width / 2 - (camera.center.x + shake.x) * s, canvas.height / 2 - (camera.center.y + shake.y) * s);

    const view = camera.getView(this.viewport, CULL_MARGIN + Math.abs(shake.x) + Math.abs(shake.y));
    this.drawGround(view);
    if (f.rangeHero) this.drawRange(f.rangeHero, f.alpha);
    this.drawZones(f);
    f.effects.drawGhosts(ctx);
    this.drawWorld(f, view);
    this.drawZoneFlocks(f);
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
      if (!hero.alive) continue;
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
    for (const missile of sim.missiles) {
      const p = this.interp(missile.prevPos.x, missile.prevPos.y, missile.pos.x, missile.pos.y, alpha);
      if (visible(p.x, p.y)) list.push({ kind: 'missile', depth: p.y + 1, missile });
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
      case 'missile':
        this.drawMissile(e.missile, f);
        break;
    }
  }

  private drawHero(h: Hero, f: FrameInput): void {
    const p = this.interp(h.prevPos.x, h.prevPos.y, h.pos.x, h.pos.y, f.alpha);
    const pose = f.animator.pose(h, f.time);
    const footprint = h.radius * Math.SQRT2;
    // Pendant un bond le héros s'élève : son ombre reste au sol, plus petite et plus pâle.
    const height = Math.max(0, -pose.offsetY);
    const shadowShrink = 1 - Math.min(0.4, height / 120);
    this.ctx.globalAlpha = shadowShrink;
    this.sprite('shadow', p.x, p.y, ((footprint * 1.15) / 36) * shadowShrink);
    this.ctx.globalAlpha = 1;
    this.sprite(h.team === 'blue' ? 'ring_blue' : 'ring_red', p.x, p.y, (footprint * 1.2) / 60);
    if (h.slows.length > 0) {
      // Ralenti : un anneau de cendre qui respire sous les pieds.
      const pulse = Math.sin(f.time * 5);
      this.ctx.globalAlpha = 0.75 + 0.25 * pulse;
      this.sprite('ring_ash', p.x, p.y, ((footprint * 1.6) / 60) * (1 + 0.05 * pulse));
      this.ctx.globalAlpha = 1;
    }
    this.drawTargetRing(p.x, p.y, h.radius, h.id, f);

    // Le sprite tient son bâton à droite : on le retourne quand le héros regarde vers la gauche de l'écran.
    this.posedSprite(`hero_${h.championId}`, p.x, p.y, facesLeft(h.facing), pose);
  }

  private drawDummy(d: Dummy, f: FrameInput): void {
    const p = worldToScreen(d.pos.x, d.pos.y);
    this.sprite('shadow', p.x, p.y, (d.radius * Math.SQRT2 * 1.1) / 36);
    this.drawTargetRing(p.x, p.y, d.radius, d.id, f);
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

  /** Missile d'attaque de base : le même éclat violet que le trait de corbeau, en plus petit. */
  private drawMissile(m: Missile, f: FrameInput): void {
    const { ctx } = this;
    const fr = this.atlas.frames.bolt;
    if (!fr) return;
    const p = this.interp(m.prevPos.x, m.prevPos.y, m.pos.x, m.pos.y, f.alpha);
    if (m.abilityId !== null && FLOCK_MISSILES.has(m.abilityId)) {
      this.drawFlock(m, p, f.time);
      return;
    }
    ctx.save();
    ctx.translate(p.x, p.y - MISSILE_LIFT);
    ctx.rotate(screenAngleOfWorldDir(m.dir.x, m.dir.y));
    ctx.scale(MISSILE_SCALE, MISSILE_SCALE);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox, -fr.oy, fr.w, fr.h);
    ctx.restore();
  }

  /** Vol de corbeaux lancé par l'ultime : un chef de file et quatre suiveurs qui ondulent derrière lui. */
  private drawFlock(m: Missile, p: { x: number; y: number }, time: number): void {
    const { ctx } = this;
    const fr = this.atlas.frames.bolt;
    const angle = screenAngleOfWorldDir(m.dir.x, m.dir.y);
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    // Une lueur violette sous la nuée, pour qu'on la repère de loin.
    if (fr) {
      ctx.save();
      ctx.translate(p.x, p.y - MISSILE_LIFT);
      ctx.rotate(angle);
      ctx.scale(0.8, 0.8);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7;
      ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox, -fr.oy, fr.w, fr.h);
      ctx.restore();
    }
    for (let i = 0; i < FLOCK_SIZE; i++) {
      const along = -i * 17;
      const side = i === 0 ? 0 : Math.sin(time * 7 + i * 1.9) * (6 + i * 3);
      const lift = MISSILE_LIFT + Math.sin(time * 9 + i * 1.3) * 5 + (i === 0 ? 0 : (i % 2 === 0 ? 8 : -8));
      const x = p.x + ax * along - ay * side;
      const y = p.y + ay * along + ax * side - lift;
      this.drawCrow(x, y, angle, i === 0 ? 1.15 : 0.95 - i * 0.04, Math.floor(time * 10 + i) & 1);
    }
  }

  /** Un corbeau en vol dont le bec suit `angle` (écran) ; l'image est retournée quand il va vers la gauche. */
  private drawCrow(x: number, y: number, angle: number, scale: number, flap: number): void {
    const fr = this.atlas.frames[flap === 0 ? 'crow_0' : 'crow_1'];
    if (!fr) return;
    const { ctx } = this;
    const left = Math.cos(angle) < 0;
    ctx.save();
    ctx.translate(x, y);
    // Halo violet : un corbeau noir se perdrait dans le feuillage sombre.
    const glow = this.atlas.frames.glow;
    if (glow) {
      const g = scale * 1.5;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.atlas.canvas, glow.x, glow.y, glow.w, glow.h, -glow.ox * g, -glow.oy * g, glow.w * g, glow.h * g);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.rotate(left ? angle - Math.PI : angle);
    if (left) ctx.scale(-1, 1);
    ctx.scale(scale, scale);
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox, -fr.oy, fr.w, fr.h);
    ctx.restore();
  }

  /** Dessine le cercle d'un disque du monde (aplati par la projection isométrique) comme tracé courant. */
  private traceWorldCircle(cx: number, cy: number, radius: number, segments: number): void {
    const { ctx } = this;
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const s = worldToScreen(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
  }

  /**
   * Zones au sol en préparation : le contour annonce où ça va tomber, le disque intérieur grandit
   * jusqu'à l'impact, et des runes tournent. Rouge pour l'ennemi, violet pour les siennes.
   */
  private drawZones(f: FrameInput): void {
    const { ctx } = this;
    for (const z of f.sim.zones) {
      const rgb = z.team === f.viewerTeam ? OWN_ZONE : ENEMY_ZONE;
      const k = Math.max(0, Math.min(1, 1 - z.remaining / z.delay));
      const flicker = 0.5 + 0.5 * Math.sin(f.time * (8 + 18 * k));

      this.traceWorldCircle(z.pos.x, z.pos.y, z.radius, ZONE_SEGMENTS);
      ctx.fillStyle = `rgba(${rgb}, ${0.06 + 0.07 * k})`;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = `rgba(${rgb}, ${0.5 + 0.35 * flicker})`;
      ctx.stroke();

      if (k > 0.01) {
        this.traceWorldCircle(z.pos.x, z.pos.y, z.radius * k, ZONE_SEGMENTS);
        ctx.fillStyle = `rgba(${rgb}, ${0.14 + 0.18 * k})`;
        ctx.fill();
      }

      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(${rgb}, 0.55)`;
      ctx.beginPath();
      for (let i = 0; i < ZONE_RUNES; i++) {
        const a = f.time * 0.7 + (i / ZONE_RUNES) * Math.PI * 2;
        const c = Math.cos(a);
        const sn = Math.sin(a);
        const inner = worldToScreen(z.pos.x + c * z.radius * 0.84, z.pos.y + sn * z.radius * 0.84);
        const outer = worldToScreen(z.pos.x + c * z.radius * 0.97, z.pos.y + sn * z.radius * 0.97);
        ctx.moveTo(inner.x, inner.y);
        ctx.lineTo(outer.x, outer.y);
      }
      ctx.stroke();
    }
  }

  /** Les corbeaux de la nuée tournent haut au-dessus de la zone et descendent à mesure que l'impact approche. */
  private drawZoneFlocks(f: FrameInput): void {
    for (const z of f.sim.zones) this.drawZoneFlock(z, f.time);
  }

  private drawZoneFlock(z: Zone, time: number): void {
    const k = Math.max(0, Math.min(1, 1 - z.remaining / z.delay));
    for (let i = 0; i < ZONE_CROWS; i++) {
      const a = time * 2.2 + (i / ZONE_CROWS) * Math.PI * 2;
      const orbit = z.radius * (0.75 - 0.35 * k);
      const world = { x: z.pos.x + Math.cos(a) * orbit, y: z.pos.y + Math.sin(a) * orbit };
      const s = worldToScreen(world.x, world.y);
      const lift = 190 * (1 - k) * (1 - k) + 24 + Math.sin(time * 6 + i) * 5;
      // Tangente du cercle : le corbeau regarde dans le sens de son vol.
      const angle = screenAngleOfWorldDir(-Math.sin(a), Math.cos(a));
      this.drawCrow(s.x, s.y - lift, angle, 1.05 + 0.3 * k, Math.floor(time * 9 + i) & 1);
    }
  }

  /** Anneau rouge sous la cible attaquée (qui pulse) ou sous la cible survolée (plus discret). */
  private drawTargetRing(x: number, y: number, radius: number, id: string, f: FrameInput): void {
    const isTarget = id === f.targetId;
    if (!isTarget && id !== f.hoverId) return;
    this.ctx.globalAlpha = isTarget ? 0.8 + 0.2 * Math.sin(f.time * 7) : 0.5;
    this.sprite('ring_red', x, y, (radius * Math.SQRT2 * 1.35) / 60);
    this.ctx.globalAlpha = 1;
  }

  /** Cercle de portée d'attaque posé au sol : un cercle du monde, aplati par la projection isométrique. */
  private drawRange(hero: Hero, alpha: number): void {
    const { ctx } = this;
    const cx = lerp(hero.prevPos.x, hero.pos.x, alpha);
    const cy = lerp(hero.prevPos.y, hero.pos.y, alpha);
    ctx.beginPath();
    for (let i = 0; i <= RANGE_SEGMENTS; i++) {
      const a = (i / RANGE_SEGMENTS) * Math.PI * 2;
      const s = worldToScreen(cx + Math.cos(a) * hero.attackRange, cy + Math.sin(a) * hero.attackRange);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(235, 227, 208, 0.05)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(235, 227, 208, 0.6)';
    ctx.stroke();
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

  /** Comme `sprite`, avec la pose d'un héros : décalage, étirement, inclinaison autour des pieds et opacité. */
  private posedSprite(name: string, x: number, y: number, flip: boolean, pose: Pose): void {
    const fr = this.atlas.frames[name];
    if (!fr) return;
    const { ctx } = this;
    ctx.save();
    ctx.translate(x + pose.offsetX, y + pose.offsetY);
    if (pose.rotation !== 0) ctx.rotate(pose.rotation);
    ctx.scale(flip ? -pose.scaleX : pose.scaleX, pose.scaleY);
    ctx.globalAlpha = pose.alpha;
    ctx.drawImage(this.atlas.canvas, fr.x, fr.y, fr.w, fr.h, -fr.ox, -fr.oy, fr.w, fr.h);
    ctx.restore();
  }

  // ---------------------------------------------------------- barres de vie

  private drawBars(f: FrameInput): void {
    for (const hero of f.sim.heroes) {
      if (!hero.alive) continue;
      const p = this.interp(hero.prevPos.x, hero.prevPos.y, hero.pos.x, hero.pos.y, f.alpha);
      const x = p.x - HERO_BAR.w / 2;
      const y = p.y - HERO_BAR.lift;
      const color = hero.team === 'blue' ? '#4fb4ff' : '#ff6a7a';
      this.bar(x, y, HERO_BAR.w, HERO_BAR.h, hero.hp / hero.maxHp, '#4fcf8e', color);
      this.bar(x, y + HERO_BAR.h + 2, HERO_BAR.w, 4, hero.mana / hero.maxMana, '#5b8cff', null);
      const label = f.labels?.get(hero.id);
      if (label) this.label(p.x, y - 6, label, color);
    }
    for (const d of f.sim.dummies) {
      if (!d.alive) continue;
      const p = worldToScreen(d.pos.x, d.pos.y);
      this.bar(p.x - DUMMY_BAR.w / 2, p.y - DUMMY_BAR.lift, DUMMY_BAR.w, DUMMY_BAR.h, d.hp / d.maxHp, '#d8a24a', null);
    }
  }

  /** Nom d'un héros, centré au-dessus de sa barre de vie, avec un contour sombre pour rester lisible sur tous les décors. */
  private label(cx: number, baseY: number, label: HeroLabel, teamColor: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.font = `${label.you ? 'bold ' : ''}14px "Trebuchet MS", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8, 6, 12, 0.9)';
    ctx.strokeText(label.text, cx, baseY);
    ctx.fillStyle = label.you ? '#ffffff' : teamColor;
    ctx.fillText(label.text, cx, baseY);
    ctx.restore();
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
