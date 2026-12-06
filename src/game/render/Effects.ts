import type { Atlas } from '../art/atlas';

/**
 * Effets visuels éphémères (textes flottants, étincelles, ondes, tremblement des cibles).
 * Les coordonnées sont celles de l'espace écran-iso, comme le reste du rendu.
 * Les effets n'ont aucune incidence sur la simulation : ils ne font qu'illustrer ses événements.
 */

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  sprite: HTMLCanvasElement;
}

interface Pulse {
  x: number;
  y: number;
  age: number;
  life: number;
  from: number;
  to: number;
  frame: string;
  additive: boolean;
}

interface Feather {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  age: number;
  life: number;
  scale: number;
}

/** Silhouette d'un héros ou d'un mannequin laissée derrière lui : image rémanente d'un bond, ou corps qui s'effondre. */
interface Ghost {
  frame: string;
  x: number;
  y: number;
  flip: boolean;
  age: number;
  life: number;
  /** 'trail' : s'estompe sur place ; 'fall' : bascule et s'affaisse avant de s'estomper. */
  kind: 'trail' | 'fall';
  /** Sens de la chute : -1 ou 1. */
  side: number;
  alpha: number;
}

const MAX_SPARKS = 300;
const MAX_FEATHERS = 90;
const MAX_GHOSTS = 48;
/** Amplitude maximale du tremblement d'écran, en pixels écran-iso. */
const SHAKE_AMPLITUDE = 9;
const SHAKE_DECAY = 2.4;
const MAX_TEXTS = 40;
const WOBBLE_LIFE = 0.32;

export class Effects {
  private texts: FloatingText[] = [];
  private sparks: Spark[] = [];
  private pulses: Pulse[] = [];
  private feathersList: Feather[] = [];
  private ghosts: Ghost[] = [];
  /** « Traumatisme » du tremblement d'écran, entre 0 et 1 : l'amplitude varie comme son carré. */
  private trauma = 0;
  private readonly wobbles = new Map<string, number>();
  private readonly sparkSprites = new Map<string, HTMLCanvasElement>();

  /** Vrai si le joueur a demandé moins de mouvement (réglage du système) : plus de tremblement d'écran. */
  reducedMotion = false;

  constructor(private readonly atlas: Atlas) {}

  floatingText(x: number, y: number, text: string, color: string): void {
    if (this.texts.length >= MAX_TEXTS) this.texts.shift();
    this.texts.push({ x, y, text, color, age: 0, life: 0.9 });
  }

  /** Gerbe d'étincelles lumineuses. */
  burst(x: number, y: number, color: string, count = 10): void {
    const sprite = this.sparkSprite(color);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 150;
      if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        // Les étincelles se répandent au sol : l'écran est aplati par la perspective isométrique.
        vy: Math.sin(angle) * speed * 0.6 - 40,
        age: 0,
        life: 0.26 + Math.random() * 0.24,
        size: 16 + Math.random() * 20,
        sprite,
      });
    }
  }

  /** Onde elliptique posée au sol, qui grandit en s'estompant. `frame` : 'ring_fx', 'ring_blue'... */
  pulse(x: number, y: number, frame: string, from: number, to: number, life = 0.42, additive = true): void {
    this.pulses.push({ x, y, age: 0, life, from, to, frame, additive });
  }

  /** Braise qui s'élève lentement : traînée des projectiles, souffle d'un ralentissement. */
  ember(x: number, y: number, color: string, size = 12): void {
    if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
    this.sparks.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y + (Math.random() - 0.5) * 6,
      vx: (Math.random() - 0.5) * 36,
      vy: -20 - Math.random() * 30,
      age: 0,
      life: 0.3 + Math.random() * 0.25,
      size: size * (0.7 + Math.random() * 0.6),
      sprite: this.sparkSprite(color),
    });
  }

  /** Plumes de corbeau qui s'éparpillent puis retombent en tournoyant. */
  feathers(x: number, y: number, count: number, spread = 1): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (60 + Math.random() * 170) * spread;
      if (this.feathersList.length >= MAX_FEATHERS) this.feathersList.shift();
      this.feathersList.push({
        x: x + (Math.random() - 0.5) * 16 * spread,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.5 - 90 - Math.random() * 80,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 9,
        age: 0,
        life: 0.7 + Math.random() * 0.5,
        scale: 0.8 + Math.random() * 0.7,
      });
    }
  }

  /** Image rémanente d'une silhouette (bond). */
  afterimage(frame: string, x: number, y: number, flip: boolean, alpha = 0.45): void {
    this.addGhost({ frame, x, y, flip, age: 0, life: 0.3, kind: 'trail', side: 1, alpha });
  }

  /** Corps qui s'effondre à la mort d'un héros ou d'un mannequin. */
  fall(frame: string, x: number, y: number, flip: boolean): void {
    this.addGhost({ frame, x, y, flip, age: 0, life: 0.75, kind: 'fall', side: flip ? -1 : 1, alpha: 1 });
  }

  /** Secousse de l'écran ; `amount` entre 0 et 1 (cumulable jusqu'à 1). */
  shake(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Décalage de la caméra à appliquer à cet instant (pixels écran-iso). */
  shakeOffset(time: number): { x: number; y: number } {
    if (this.trauma <= 0) return { x: 0, y: 0 };
    const k = this.trauma * this.trauma * SHAKE_AMPLITUDE;
    return { x: Math.sin(time * 71) * k, y: Math.sin(time * 59 + 1.7) * k * 0.7 };
  }

  private addGhost(g: Ghost): void {
    if (this.ghosts.length >= MAX_GHOSTS) this.ghosts.shift();
    this.ghosts.push(g);
  }

  /** Fait trembler une cible qui vient d'être touchée. */
  hit(id: string): void {
    this.wobbles.set(id, 0);
  }

  /** Angle de rotation (radians) à appliquer au sprite d'une cible touchée. */
  wobbleAngle(id: string): number {
    const age = this.wobbles.get(id);
    if (age === undefined) return 0;
    const t = age / WOBBLE_LIFE;
    return Math.sin(t * Math.PI * 4) * 0.16 * (1 - t);
  }

  update(dt: number): void {
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < t.life);

    for (const s of this.sparks) {
      s.age += dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.exp(-dt * 4);
      s.vy *= Math.exp(-dt * 4);
    }
    this.sparks = this.sparks.filter((s) => s.age < s.life);

    for (const p of this.pulses) p.age += dt;
    this.pulses = this.pulses.filter((p) => p.age < p.life);

    for (const f of this.feathersList) {
      f.age += dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vx *= Math.exp(-dt * 2.5);
      // Une plume retombe doucement : la gravité est faible et l'air la freine.
      f.vy = f.vy * Math.exp(-dt * 2.5) + 260 * dt;
      f.rot += f.spin * dt;
    }
    this.feathersList = this.feathersList.filter((f) => f.age < f.life);

    for (const g of this.ghosts) g.age += dt;
    this.ghosts = this.ghosts.filter((g) => g.age < g.life);

    this.trauma = Math.max(0, this.trauma - SHAKE_DECAY * dt);

    for (const [id, age] of this.wobbles) {
      const next = age + dt;
      if (next >= WOBBLE_LIFE) this.wobbles.delete(id);
      else this.wobbles.set(id, next);
    }
  }

  /** Silhouettes rémanentes et corps qui tombent : dessinées sous les personnages vivants. */
  drawGhosts(ctx: CanvasRenderingContext2D): void {
    const canvas = this.atlas.canvas;
    for (const g of this.ghosts) {
      const f = this.atlas.frames[g.frame];
      if (!f) continue;
      const t = g.age / g.life;
      ctx.save();
      ctx.translate(g.x, g.y);
      if (g.kind === 'fall') {
        const ease = 1 - (1 - Math.min(1, t * 1.6)) * (1 - Math.min(1, t * 1.6));
        ctx.rotate(g.side * 1.25 * ease);
        ctx.scale(1, 1 - 0.3 * ease);
        ctx.globalAlpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
      } else {
        ctx.globalAlpha = g.alpha * (1 - t);
      }
      if (g.flip) ctx.scale(-1, 1);
      ctx.drawImage(canvas, f.x, f.y, f.w, f.h, -f.ox, -f.oy, f.w, f.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const canvas = this.atlas.canvas;

    const feather = this.atlas.frames.feather;
    if (feather) {
      for (const p of this.feathersList) {
        const t = p.age / p.life;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
        const w = feather.w * p.scale;
        const h = feather.h * p.scale;
        ctx.drawImage(canvas, feather.x, feather.y, feather.w, feather.h, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    for (const p of this.pulses) {
      const f = this.atlas.frames[p.frame];
      if (!f) continue;
      const t = p.age / p.life;
      const ease = 1 - (1 - t) * (1 - t) * (1 - t);
      const scale = p.from + (p.to - p.from) * ease;
      ctx.globalAlpha = 1 - t;
      ctx.globalCompositeOperation = p.additive ? 'lighter' : 'source-over';
      ctx.drawImage(canvas, f.x, f.y, f.w, f.h, p.x - f.ox * scale, p.y - f.oy * scale, f.w * scale, f.h * scale);
    }

    ctx.globalCompositeOperation = 'lighter';
    for (const s of this.sparks) {
      const t = s.age / s.life;
      const size = s.size * (1 - t * 0.7);
      ctx.globalAlpha = 1 - t;
      ctx.drawImage(s.sprite, s.x - size / 2, s.y - size / 2, size, size);
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.font = 'bold 26px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#12060c';
    for (const t of this.texts) {
      const k = t.age / t.life;
      const rise = 58 * (1 - (1 - k) * (1 - k) * (1 - k));
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      ctx.strokeText(t.text, t.x, t.y - rise);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y - rise);
    }
    ctx.globalAlpha = 1;
  }

  /** Étincelle blanche de l'atlas, teintée : mise en cache par couleur. */
  private sparkSprite(color: string): HTMLCanvasElement {
    const cached = this.sparkSprites.get(color);
    if (cached) return cached;
    const f = this.atlas.frames.spark;
    const sprite = document.createElement('canvas');
    sprite.width = f.w;
    sprite.height = f.h;
    const c = sprite.getContext('2d');
    if (!c) throw new Error('Canvas 2D indisponible.');
    c.drawImage(this.atlas.canvas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = color;
    c.fillRect(0, 0, f.w, f.h);
    this.sparkSprites.set(color, sprite);
    return sprite;
  }
}
