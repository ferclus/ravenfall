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

const MAX_SPARKS = 300;
const MAX_TEXTS = 40;
const WOBBLE_LIFE = 0.32;

export class Effects {
  private texts: FloatingText[] = [];
  private sparks: Spark[] = [];
  private pulses: Pulse[] = [];
  private readonly wobbles = new Map<string, number>();
  private readonly sparkSprites = new Map<string, HTMLCanvasElement>();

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

    for (const [id, age] of this.wobbles) {
      const next = age + dt;
      if (next >= WOBBLE_LIFE) this.wobbles.delete(id);
      else this.wobbles.set(id, next);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const canvas = this.atlas.canvas;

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
