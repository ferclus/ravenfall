import { ABILITY_SLOTS, CHAMPIONS } from '../core/abilities';
import type { AbilitySlot } from '../core/abilities';
import type { Hero } from '../core/entities';
import { screenToWorld, worldToScreen } from '../core/iso';
import type { Vec2 } from '../core/math';
import { TICK_DT } from '../core/sim';
import type { SimEvent, Simulation } from '../core/sim';
import { createTraining } from '../core/training';
import { hudStore } from '../shared/hudStore';
import { buildAtlas } from './art/atlas';
import { loadRenderedSprites } from './art/renders';
import { layoutArena } from './art/layout';
import { CameraController } from './input/CameraController';
import { Input } from './input/Input';
import { Effects } from './render/Effects';
import { Renderer } from './render/Renderer';

/**
 * Une partie d'entraînement dans le navigateur.
 *
 * Le GameClient relie les morceaux : il lit les entrées, les traduit en commandes pour la
 * simulation, fait avancer celle-ci à pas fixe (60 Hz, indépendamment de la fréquence
 * d'affichage), puis dessine l'état interpolé. En multijoueur, la simulation vivra sur le
 * serveur et ce fichier se contentera d'envoyer les commandes et d'afficher les états reçus.
 */

/** Plus long intervalle pris en compte entre deux images : évite la « spirale de rattrapage » après une pause. */
const MAX_FRAME_TIME = 0.1;
/** Dégâts infligés par la touche d'entraînement « se blesser ». */
const TRAINING_HURT = 120;
/** Délai minimal entre deux messages identiques au-dessus du héros. */
const NOTICE_COOLDOWN_MS = 700;

const COLORS = {
  damage: '#ffd36b',
  heroDamage: '#ff7b7b',
  notice: '#d9d4e6',
  spell: '#d6a8ff',
  dummyDown: '#ffffff',
};

export interface GameClientOptions {
  /** Appelé une seule fois si une erreur interrompt la partie. */
  onError?: (error: unknown) => void;
}

export class GameClient {
  readonly sim: Simulation;
  readonly hero: Hero;
  readonly camera: CameraController;

  private readonly renderer: Renderer;
  private readonly effects: Effects;
  private readonly input: Input;
  private readonly resizeObserver: ResizeObserver;

  private rafId = 0;
  private running = false;
  private paused = false;
  private lastTime = 0;
  private accumulator = 0;
  private clock = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private fps = 0;
  private readonly noticeAt = new Map<string, number>();

  constructor(
    canvas: HTMLCanvasElement,
    private readonly options: GameClientOptions = {},
  ) {
    const { sim, hero } = createTraining();
    this.sim = sim;
    this.hero = hero;

    const atlas = buildAtlas();
    void loadRenderedSprites(atlas); // rendus 3D précalculés, s'ils existent : sinon les sprites dessinés restent
    const layout = layoutArena(sim.map);
    this.renderer = new Renderer(canvas, atlas, layout);
    this.effects = new Effects(atlas);
    this.input = new Input(canvas);

    const start = worldToScreen(hero.pos.x, hero.pos.y);
    this.camera = new CameraController(layout.bounds, start);

    this.resizeObserver = new ResizeObserver(() => this.renderer.resize());
    this.resizeObserver.observe(canvas);

    if (__DEV__) (window as unknown as { __ravenfall?: GameClient }).__ravenfall = this;
  }

  // --------------------------------------------------------------- cycle de vie

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    // Reprise : on ne rejoue ni les touches ni les clics survenus pendant la pause.
    this.input.clear();
    this.lastTime = performance.now();
  }

  /** Outil d'entraînement : inflige des dégâts au héros (sans le tuer) pour voir la barre de vie réagir. */
  hurt(): void {
    this.sim.trainingHurt(this.hero.id, TRAINING_HURT);
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.input.destroy();
    this.resizeObserver.disconnect();
    hudStore.reset();
    if (__DEV__) {
      const w = window as unknown as { __ravenfall?: GameClient };
      if (w.__ravenfall === this) delete w.__ravenfall;
    }
  }

  // ------------------------------------------------------- conversions utiles

  /** Point du monde -> pixel du canvas (pixels CSS). Sert surtout aux tests. */
  worldToCanvas(wx: number, wy: number): Vec2 {
    const iso = worldToScreen(wx, wy);
    return this.camera.isoToCanvas(iso.x, iso.y, this.renderer.viewport);
  }

  /** Pixel du canvas (CSS) -> point du monde. */
  canvasToWorld(px: number, py: number): Vec2 {
    const iso = this.camera.canvasToIso(px, py, this.renderer.viewport);
    return screenToWorld(iso.x, iso.y);
  }

  // --------------------------------------------------------------------- boucle

  private readonly frame = (now: number): void => {
    if (!this.running) return;
    try {
      const dt = Math.min(MAX_FRAME_TIME, Math.max(0, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.step(dt);
      this.rafId = requestAnimationFrame(this.frame);
    } catch (error) {
      this.running = false;
      console.error('[RAVENFALL] La partie a été interrompue :', error);
      this.options.onError?.(error);
    }
  };

  private step(dt: number): void {
    // En pause, la simulation, la caméra et les effets sont figés : on redessine seulement l'image courante.
    if (!this.paused) {
      this.clock += dt;
      this.handleInput();

      this.accumulator += dt;
      while (this.accumulator >= TICK_DT) {
        this.sim.tick(TICK_DT);
        this.handleEvents(this.sim.drainEvents());
        this.accumulator -= TICK_DT;
      }
      this.effects.update(dt);
      this.camera.update(dt, this.input, this.followPoint(), this.renderer.viewport);
    }

    this.renderer.draw({
      sim: this.sim,
      alpha: this.accumulator / TICK_DT,
      camera: this.camera,
      effects: this.effects,
      time: this.clock,
    });

    this.measureFps(dt);
    this.publishHud();
  }

  /** Position écran-iso du héros, interpolée comme à l'affichage (la caméra ne doit pas saccader). */
  private followPoint(): Vec2 {
    const h = this.hero;
    const a = this.accumulator / TICK_DT;
    return worldToScreen(h.prevPos.x + (h.pos.x - h.prevPos.x) * a, h.prevPos.y + (h.pos.y - h.prevPos.y) * a);
  }

  // --------------------------------------------------------------------- entrées

  private handleInput(): void {
    const { input, hero } = this;

    for (const click of input.takeClicks()) {
      if (click.button !== 2) continue; // clic droit : se déplacer
      const target = this.canvasToWorld(click.x, click.y);
      const result = this.sim.apply({ type: 'move', heroId: hero.id, target });
      const iso = worldToScreen(target.x, target.y);
      if (result.ok) this.effects.pulse(iso.x, iso.y, 'ring_blue', 0.5, 0.15, 0.45, false);
      else this.notice('Trajet impossible');
    }

    for (const key of input.takePressed()) {
      switch (key) {
        case 'q':
        case 'w':
        case 'e':
        case 'r':
          this.cast(key.toUpperCase() as AbilitySlot);
          break;
        case 'y':
          this.camera.toggleLock();
          break;
        case 'h':
          this.hurt();
          break;
      }
    }
  }

  private cast(slot: AbilitySlot): void {
    const { hero, input } = this;
    // Visée : le curseur s'il est sur le jeu, sinon la direction du regard.
    const aim = input.pointer.inside
      ? this.canvasToWorld(input.pointer.x, input.pointer.y)
      : { x: hero.pos.x + Math.cos(hero.facing) * 100, y: hero.pos.y + Math.sin(hero.facing) * 100 };
    const result = this.sim.apply({ type: 'cast', heroId: hero.id, slot, aim });
    if (result.ok) return;
    switch (result.reason) {
      case 'no_ability':
        this.notice('Pas encore disponible');
        break;
      case 'cooldown':
        this.notice('En recharge');
        break;
      case 'no_mana':
        this.notice('Mana insuffisant');
        break;
    }
  }

  /** Petit message gris au-dessus du héros, sans le répéter en boucle si le joueur martèle la touche. */
  private notice(text: string): void {
    const now = performance.now();
    if (now - (this.noticeAt.get(text) ?? -Infinity) < NOTICE_COOLDOWN_MS) return;
    this.noticeAt.set(text, now);
    const p = worldToScreen(this.hero.pos.x, this.hero.pos.y);
    this.effects.floatingText(p.x, p.y - 150, text, COLORS.notice);
  }

  // ------------------------------------------------------ événements de simulation

  private handleEvents(events: SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'cast': {
          const hero = this.sim.getHero(e.heroId);
          if (!hero) break;
          const p = worldToScreen(hero.pos.x, hero.pos.y);
          this.effects.pulse(p.x, p.y, 'ring_fx', 0.5, 1.1, 0.35);
          break;
        }
        case 'damage': {
          const p = worldToScreen(e.pos.x, e.pos.y);
          const onHero = this.sim.getHero(e.targetId) !== undefined;
          this.effects.floatingText(p.x, p.y - 120, String(Math.round(e.amount)), onHero ? COLORS.heroDamage : COLORS.damage);
          this.effects.hit(e.targetId);
          this.effects.burst(p.x, p.y - 60, onHero ? '#ff7b7b' : COLORS.spell, 10);
          break;
        }
        case 'projectile_end': {
          if (e.reason === 'range') break;
          const p = worldToScreen(e.pos.x, e.pos.y);
          this.effects.burst(p.x, p.y - 36, COLORS.spell, e.reason === 'wall' ? 8 : 4);
          this.effects.pulse(p.x, p.y, 'ring_fx', 0.2, 0.55, 0.28);
          break;
        }
        case 'death': {
          const dummy = this.sim.dummies.find((d) => d.id === e.id);
          if (!dummy) break;
          const p = worldToScreen(dummy.pos.x, dummy.pos.y);
          this.effects.burst(p.x, p.y - 50, COLORS.dummyDown, 22);
          this.effects.pulse(p.x, p.y, 'ring_fx', 0.4, 1.6, 0.5);
          break;
        }
        case 'respawn': {
          const dummy = this.sim.dummies.find((d) => d.id === e.id);
          if (!dummy) break;
          const p = worldToScreen(dummy.pos.x, dummy.pos.y);
          this.effects.pulse(p.x, p.y, 'ring_blue', 1.2, 0.4, 0.4);
          break;
        }
        case 'projectile_spawn':
          break;
      }
    }
  }

  // ------------------------------------------------------------------------ HUD

  private measureFps(dt: number): void {
    this.fpsFrames++;
    this.fpsElapsed += dt;
    if (this.fpsElapsed >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsElapsed);
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }
  }

  private publishHud(): void {
    const { hero } = this;
    const def = CHAMPIONS[hero.championId];
    hudStore.publish({
      ready: true,
      championName: def.name,
      championTitle: def.title,
      // Valeurs arrondies : la régénération change la vie à chaque tick, inutile de redessiner l'interface pour autant.
      hp: Math.ceil(hero.hp),
      maxHp: hero.maxHp,
      mana: Math.floor(hero.mana),
      maxMana: hero.maxMana,
      abilities: ABILITY_SLOTS.map((slot) => {
        const ability = def.abilities[slot];
        return {
          slot,
          name: ability?.name ?? null,
          cooldownRemaining: ability ? Math.ceil(hero.cooldowns[slot] * 10) / 10 : 0,
          cooldownTotal: ability?.cooldown ?? 0,
          manaCost: ability?.manaCost ?? 0,
        };
      }),
      fps: this.fps,
      cameraLocked: this.camera.locked,
    });
  }
}
