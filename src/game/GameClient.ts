import { ABILITY_SLOTS, CHAMPIONS } from '../core/abilities';
import type { AbilitySlot } from '../core/abilities';
import type { Combatant, Hero } from '../core/entities';
import { screenToWorld, worldToScreen } from '../core/iso';
import type { Match } from '../core/match';
import type { Vec2 } from '../core/math';
import { TICK_DT } from '../core/sim';
import type { CommandFailure, SimEvent, Simulation } from '../core/sim';
import { createTraining } from '../core/training';
import { hudStore } from '../shared/hudStore';
import type { MatchHud, TargetHud } from '../shared/hudStore';
import { buildAtlas } from './art/atlas';
import { applyRenderedSprites } from './art/rendered';
import { layoutArena } from './art/layout';
import { CameraController } from './input/CameraController';
import { Input } from './input/Input';
import { Effects } from './render/Effects';
import { Renderer } from './render/Renderer';
import type { HeroLabel } from './render/Renderer';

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

/** Zone cliquable d'un ennemi, en pixels d'écran à zoom 1, autour du point où il pose le pied. */
const PICK = { minHalfWidth: 34, up: 112, down: 18 };

const COLORS = {
  physical: '#ffd9a0',
  magic: '#cfa0ff',
  trueDamage: '#ffffff',
  heroDamage: '#ff7b7b',
  kill: '#ffe08a',
  notice: '#d9d4e6',
  spell: '#d6a8ff',
  dummyDown: '#ffffff',
};

/** Message affiché au joueur quand une commande est refusée ; null = refus silencieux. */
function explainFailure(reason: CommandFailure): string | null {
  switch (reason) {
    case 'dead':
      return 'Vous êtes à terre';
    case 'invalid_target':
      return 'Cible invalide';
    case 'no_path':
      return 'Trajet impossible';
    case 'no_ability':
      return 'Pas encore disponible';
    case 'cooldown':
      return 'En recharge';
    case 'no_mana':
      return 'Mana insuffisant';
    default:
      return null;
  }
}

export interface GameClientOptions {
  /** Appelé une seule fois si une erreur interrompt la partie. */
  onError?: (error: unknown) => void;
  /**
   * Partie à plusieurs (3v3, 5v5) à jouer, avec son joueur local. Sans elle, c'est l'entraînement.
   * Le client fait avancer la partie (bots compris) et affiche ses scores.
   */
  match?: Match;
}

export class GameClient {
  readonly sim: Simulation;
  readonly hero: Hero;
  readonly camera: CameraController;
  /** Nombre de sprites remplacés par leur rendu 3D (0 tant que le chargement n'a pas abouti, ou s'il a échoué). */
  renderedSprites = 0;

  private readonly spritesLoaded: Promise<void>;
  /** Partie en cours, ou null en entraînement. Publique pour les tests de bout en bout (avance rapide). */
  readonly match: Match | null;
  /** Noms affichés au-dessus des héros (parties à plusieurs uniquement). */
  private readonly labels: ReadonlyMap<string, HeroLabel> | undefined;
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
  /** Ennemi sous le curseur, mis à jour à chaque image. */
  private hoverId: string | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: GameClientOptions = {},
  ) {
    const match = options.match ?? null;
    if (match) {
      if (!match.human) throw new Error('La partie n’a pas de joueur local à afficher.');
      this.sim = match.sim;
      this.hero = match.human;
    } else {
      const training = createTraining();
      this.sim = training.sim;
      this.hero = training.hero;
    }
    this.match = match;
    const { sim, hero } = this;
    this.labels = match
      ? new Map(sim.heroes.map((h) => [h.id, { text: match.nameOf(h.id), you: h === hero }] as const))
      : undefined;

    const atlas = buildAtlas();
    // Le chargement des rendus 3D démarre tout de suite ; la première image attend son résultat (voir start).
    this.spritesLoaded = applyRenderedSprites(atlas).then((n) => {
      this.renderedSprites = n;
    });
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
    // On n'affiche rien avant d'avoir les sprites définitifs : pas de décor qui change de style en cours de route.
    void this.spritesLoaded.then(() => {
      if (!this.running) return; // destroy() appelé pendant le chargement
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.frame);
    });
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
    if (this.match) return; // l'outil d'entraînement n'existe pas en partie
    this.sim.trainingHurt(this.hero.id, TRAINING_HURT);
  }

  destroy(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    this.input.destroy();
    this.resizeObserver.disconnect();
    this.canvas.style.cursor = '';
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

  /**
   * Ennemi vivant situé sous un pixel du canvas, ou null. On teste le « corps » à l'écran
   * (le sprite est dressé au-dessus du sol) et non le disque au sol, sinon il faudrait cliquer
   * sur les pieds. Si deux ennemis se recouvrent, celui qui est devant (le plus bas à l'écran) gagne.
   */
  pickEnemy(px: number, py: number): string | null {
    const zoom = this.camera.zoom;
    let best: { id: string; footY: number } | null = null;
    for (const c of this.enemies()) {
      const foot = this.worldToCanvas(c.pos.x, c.pos.y);
      const halfWidth = Math.max(PICK.minHalfWidth, c.radius * 1.6) * zoom;
      const inside =
        Math.abs(px - foot.x) <= halfWidth && py >= foot.y - PICK.up * zoom && py <= foot.y + PICK.down * zoom;
      if (inside && (best === null || foot.y > best.footY)) best = { id: c.id, footY: foot.y };
    }
    return best ? best.id : null;
  }

  /** Les êtres vivants que le héros du joueur peut attaquer. */
  private enemies(): Combatant[] {
    const team = this.hero.team;
    return [...this.sim.heroes, ...this.sim.dummies].filter((c) => c.alive && c.team !== team);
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
        // En partie, c'est la partie qui fait avancer la simulation : les bots décident juste avant chaque pas.
        if (this.match) this.match.tick(TICK_DT);
        else this.sim.tick(TICK_DT);
        this.handleEvents(this.sim.drainEvents());
        this.accumulator -= TICK_DT;
      }
      this.effects.update(dt);
      this.camera.update(dt, this.input, this.followPoint(), this.renderer.viewport);
    }

    this.renderer.draw({
      sim: this.sim,
      labels: this.labels,
      hoverId: this.hoverId,
      targetId: this.hero.attackTarget,
      rangeHero: this.hero.alive && this.input.isDown('c') ? this.hero : null,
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

    // Partie terminée : les ordres ne servent plus à rien, on laisse l'écran de fin travailler.
    if (this.match?.result) {
      input.clear();
      return;
    }

    for (const click of input.takeClicks()) {
      if (click.button !== 2) continue; // clic droit : attaquer l'ennemi visé, sinon se déplacer
      const targetId = this.pickEnemy(click.x, click.y);
      if (targetId !== null) {
        const result = this.sim.apply({ type: 'attack', heroId: hero.id, targetId });
        if (!result.ok) this.warn(result.reason);
        continue;
      }
      const target = this.canvasToWorld(click.x, click.y);
      const result = this.sim.apply({ type: 'move', heroId: hero.id, target });
      const iso = worldToScreen(target.x, target.y);
      if (result.ok) this.effects.pulse(iso.x, iso.y, 'ring_blue', 0.5, 0.15, 0.45, false);
      else this.warn(result.reason);
    }

    // Survol : l'ennemi sous le curseur est mis en évidence et le curseur change de forme.
    this.hoverId = hero.alive && input.pointer.inside ? this.pickEnemy(input.pointer.x, input.pointer.y) : null;
    this.canvas.style.cursor = this.hoverId === null ? '' : 'crosshair';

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
    if (!result.ok) this.warn(result.reason);
  }

  /** Dit au joueur pourquoi un ordre a été refusé. */
  private warn(reason: CommandFailure): void {
    const text = explainFailure(reason);
    if (text !== null) this.notice(text);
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
        case 'attack': {
          // Petit éclat à la main de l'attaquant au départ du missile.
          const attacker = this.sim.getHero(e.attackerId);
          if (!attacker) break;
          const p = worldToScreen(attacker.pos.x, attacker.pos.y);
          this.effects.burst(p.x, p.y - 74, COLORS.spell, 3);
          break;
        }
        case 'damage': {
          const p = worldToScreen(e.pos.x, e.pos.y);
          // Les coups reçus par le joueur sont rouges ; ceux qu'il inflige prennent la couleur de leur type.
          const onPlayer = e.targetId === this.hero.id;
          const color = onPlayer ? COLORS.heroDamage : e.damageType === 'magic' ? COLORS.magic : e.damageType === 'true' ? COLORS.trueDamage : COLORS.physical;
          this.effects.floatingText(p.x, p.y - 120, String(Math.round(e.amount)), color);
          this.effects.hit(e.targetId);
          this.effects.burst(p.x, p.y - 60, onPlayer ? COLORS.heroDamage : e.damageType === 'physical' ? COLORS.physical : COLORS.spell, 10);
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
          const dead = this.sim.getCombatant(e.id);
          if (!dead) break;
          const p = worldToScreen(dead.pos.x, dead.pos.y);
          this.effects.burst(p.x, p.y - 50, COLORS.dummyDown, 22);
          this.effects.pulse(p.x, p.y, 'ring_fx', 0.4, 1.6, 0.5);
          if (e.killerId === this.hero.id) this.effects.floatingText(p.x, p.y - 170, 'Éliminé', COLORS.kill);
          break;
        }
        case 'respawn': {
          const back = this.sim.getCombatant(e.id);
          if (!back) break;
          const p = worldToScreen(back.pos.x, back.pos.y);
          this.effects.pulse(p.x, p.y, back.team === 'red' ? 'ring_red' : 'ring_blue', 1.2, 0.4, 0.4);
          // Le joueur réapparaît à la base : la caméra l'y suit aussitôt, même si elle était restée sur le lieu de sa mort.
          if (e.id === this.hero.id) this.camera.snapTo(p);
          break;
        }
        case 'projectile_spawn':
        case 'missile_spawn':
        case 'missile_end':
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

  /** Cadre de cible : la cible attaquée, ou à défaut l'ennemi survolé. */
  private targetHud(): TargetHud | null {
    const id = this.hero.attackTarget ?? this.hoverId;
    const c = id === null ? undefined : this.sim.getCombatant(id);
    if (!c || !c.alive) return null;
    return {
      name:
        c.kind === 'hero'
          ? this.match
            ? `${this.match.nameOf(c.id)} · ${CHAMPIONS[c.championId].name}`
            : CHAMPIONS[c.championId].name
          : 'Mannequin d’entraînement',
      hp: Math.ceil(c.hp),
      maxHp: c.maxHp,
      armor: c.armor,
      magicResist: c.magicResist,
    };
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
      kills: hero.kills,
      deaths: hero.deaths,
      respawnIn: hero.alive ? null : Math.max(1, Math.ceil(hero.respawnIn)),
      target: this.targetHud(),
      match: this.matchHud(),
    });
  }

  /** Score, chrono, tableau des scores et résultat éventuel ; null en entraînement. */
  private matchHud(): MatchHud | null {
    const m = this.match;
    if (!m) return null;
    const score = m.score();
    return {
      label: m.mode.label,
      yourTeam: this.hero.team,
      scoreBlue: score.blue,
      scoreRed: score.red,
      scoreLimit: m.scoreLimit,
      timeLeft: Math.ceil(m.timeLeft()),
      rows: m.rows().map((r) => ({
        heroId: r.heroId,
        name: r.name,
        team: r.team,
        kills: r.kills,
        deaths: r.deaths,
        alive: r.alive,
        isYou: r.isYou,
        isBot: r.isBot,
      })),
      result: m.result ? { winner: m.result.winner, reason: m.result.reason, durationS: Math.round(m.result.durationS) } : null,
    };
  }
}
