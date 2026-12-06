import { ABILITY_SLOTS, CHAMPIONS } from './abilities';
import type { AbilityDef } from './abilities';
import { mitigate } from './combat';
import type { Hero } from './entities';
import { laneWaypoints } from './lanes';
import type { Lane } from './lanes';
import type { ArenaMap } from './map';
import type { Vec2 } from './math';
import { TICK_DT } from './sim';
import type { Simulation } from './sim';

/**
 * Bots : des joueurs pilotés par du code.
 *
 * Un bot n'a aucun privilège. Il lit l'état de la simulation comme un joueur lirait son écran,
 * puis il envoie les mêmes commandes (`move`, `attack`, `cast`) par `sim.apply`, qui les valide.
 * Il ne triche donc ni sur les portées, ni sur les recharges, ni sur le mana.
 *
 * Comportement : suivre sa voie vers la base adverse, engager l'ennemi le plus proche,
 * lancer ses compétences en visant devant la cible, se replier quand sa vie est basse.
 * Chaque type de compétence a son usage : le trait (skillshot) part dès que la ligne est libre,
 * la zone est posée devant la cible en tenant compte de son délai, l'ultime ciblé est gardé pour
 * achever un ennemi, et le bond sert à fuir.
 */

export type Difficulty = 'easy' | 'normal';

export interface BotSkill {
  /** Délai moyen entre deux décisions, en secondes (le temps de réaction). */
  reactionS: number;
  /** Erreur de visée maximale, en radians. */
  aimError: number;
  /** Le bot se replie sous cette fraction de vie quand un ennemi est proche. */
  retreatBelow: number;
  /** Il repart au combat à partir de cette fraction de vie. */
  resumeAbove: number;
  /** Chance, à chaque occasion, d'utiliser une compétence autre que la première (zone, ultime, bond). */
  kitUse: number;
}

export const SKILLS: Readonly<Record<Difficulty, BotSkill>> = {
  easy: { reactionS: 0.55, aimError: 0.22, retreatBelow: 0.2, resumeAbove: 0.5, kitUse: 0.45 },
  normal: { reactionS: 0.3, aimError: 0.09, retreatBelow: 0.28, resumeAbove: 0.6, kitUse: 1 },
};

/** Distance à laquelle un ennemi attire l'attention d'un bot. */
const AGGRO_RANGE = 900;
/** Un ennemi déjà engagé n'est lâché qu'au-delà de cette distance. */
const LEASH_RANGE = 1250;
/** Un ennemi plus proche que cela pousse un bot en difficulté à se replier. */
const DANGER_RANGE = 1000;
/** Un bot en repli bondit si l'ennemi est plus près que cela. */
const DASH_DANGER_RANGE = 700;
/** Distance à partir de laquelle un point de passage est considéré comme atteint. */
const ARRIVE = 260;
/** Pas d'échantillonnage pour vérifier qu'aucun mur ne coupe un tir. */
const LOS_STEP = 32;

interface BotState {
  heroId: string;
  lane: Lane;
  skill: BotSkill;
  waypoints: Vec2[];
  /** Index du prochain point de passage de la voie. */
  next: number;
  /** +1 vers la base adverse, -1 au retour (le bot patrouille sa voie d'un bout à l'autre). */
  dir: 1 | -1;
  thinkIn: number;
  retreating: boolean;
  wasAlive: boolean;
  /** Dernier point demandé par `move`, pour ne pas recalculer le chemin à chaque décision. */
  goal: Vec2 | null;
}

/** Vrai si aucun obstacle n'est entre `from` et `to` (un tir en ligne droite passerait). */
export function clearShot(map: ArenaMap, from: Vec2, to: Vec2): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const steps = Math.ceil(dist / LOS_STEP);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (map.isBlockedAt(from.x + dx * t, from.y + dy * t)) return false;
  }
  return true;
}

/** Vrai si `enemy` est à portée d'une compétence ciblée (même règle que la simulation : le rayon de la cible compte). */
function inRange(hero: Hero, enemy: Hero, range: number): boolean {
  return Math.hypot(enemy.pos.x - hero.pos.x, enemy.pos.y - hero.pos.y) <= range + enemy.radius;
}

export class BotController {
  private readonly bots: BotState[] = [];

  constructor(
    private readonly sim: Simulation,
    private readonly rng: () => number,
  ) {}

  get count(): number {
    return this.bots.length;
  }

  /** Confie un héros au contrôleur. Les décisions des bots sont décalées au hasard pour ne pas tous tomber sur le même tick. */
  add(heroId: string, lane: Lane, difficulty: Difficulty = 'normal'): void {
    const hero = this.sim.getHero(heroId);
    if (!hero) throw new Error(`Héros inconnu : ${heroId}`);
    const skill = SKILLS[difficulty];
    this.bots.push({
      heroId,
      lane,
      skill,
      waypoints: laneWaypoints(lane, hero.team),
      next: 0,
      dir: 1,
      thinkIn: this.rng() * skill.reactionS,
      retreating: false,
      wasAlive: true,
      goal: null,
    });
  }

  /** À appeler avant chaque `sim.tick` : fait réfléchir les bots dont le délai est écoulé. */
  update(dt: number): void {
    for (const bot of this.bots) {
      bot.thinkIn -= dt;
      if (bot.thinkIn > 0) continue;
      bot.thinkIn = bot.skill.reactionS * (0.75 + this.rng() * 0.5);
      this.think(bot);
    }
  }

  // ---------------------------------------------------------------- décision

  private think(bot: BotState): void {
    const hero = this.sim.getHero(bot.heroId);
    if (!hero) return;

    if (!hero.alive) {
      // Mort : on repartira du début de la voie à la réapparition.
      bot.wasAlive = false;
      return;
    }
    if (!bot.wasAlive) {
      bot.wasAlive = true;
      bot.next = 0;
      bot.dir = 1;
      bot.retreating = false;
      bot.goal = null;
    }

    const enemy = this.pickEnemy(hero);
    const hpRatio = hero.hp / hero.maxHp;

    if (!bot.retreating && hpRatio < bot.skill.retreatBelow && enemy !== null && this.distance(hero, enemy) < DANGER_RANGE) {
      bot.retreating = true;
    } else if (bot.retreating && hpRatio >= bot.skill.resumeAbove) {
      bot.retreating = false;
      bot.goal = null;
    }

    // Une compétence prête part si elle a une cible, même en repli.
    if (enemy !== null) this.castSkills(bot, hero, enemy);

    if (bot.retreating) {
      this.retreat(bot, hero);
      if (enemy !== null) this.escapeDash(bot, hero, enemy);
      return;
    }
    if (enemy !== null) {
      if (hero.attackTarget !== enemy.id) this.sim.apply({ type: 'attack', heroId: hero.id, targetId: enemy.id });
      bot.goal = null;
      return;
    }
    this.followLane(bot, hero);
  }

  /** Ennemi à engager : celui déjà poursuivi tant qu'il reste à portée de lâcher, sinon le plus proche. */
  private pickEnemy(hero: Hero): Hero | null {
    const current = hero.attackTarget === null ? undefined : this.sim.getHero(hero.attackTarget);
    if (current && current.alive && current.team !== hero.team && this.distance(hero, current) <= LEASH_RANGE) {
      return current;
    }
    let best: Hero | null = null;
    let bestDist = AGGRO_RANGE;
    for (const other of this.sim.heroes) {
      if (!other.alive || other.team === hero.team) continue;
      const d = this.distance(hero, other);
      if (d <= bestDist) {
        best = other;
        bestDist = d;
      }
    }
    return best;
  }

  private distance(a: Hero, b: Hero): number {
    return Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);
  }

  // -------------------------------------------------------------- compétences

  /** Une compétence est lançable si elle est rechargée et payable : un bot ne tente jamais un ordre qu'il sait refusé. */
  private ready(hero: Hero, ability: AbilityDef): boolean {
    return hero.cooldowns[ability.slot] <= 0 && hero.mana >= ability.manaCost;
  }

  private castSkills(bot: BotState, hero: Hero, enemy: Hero): void {
    const def = CHAMPIONS[hero.championId];
    if (!def) return;
    const dist = this.distance(hero, enemy);
    for (const slot of ABILITY_SLOTS) {
      const ability = def.abilities[slot];
      if (!ability || !this.ready(hero, ability)) continue;

      switch (ability.kind) {
        case 'skillshot': {
          // On tire un peu en deçà de la portée maximale : à la limite, la cible sort du trait avant qu'il n'arrive.
          if (dist > ability.range * 0.92) break;
          const aim = this.leadAim(hero, enemy, dist / ability.speed);
          if (aim === null) break;
          this.cast(bot, hero, slot, aim);
          break;
        }
        case 'zone': {
          // Zone : posée là où la cible sera à l'éclatement, et seulement si elle peut l'atteindre.
          if (dist > ability.range + ability.radius * 0.5 || this.rng() > bot.skill.kitUse) break;
          const aim = this.leadAim(hero, enemy, ability.delay);
          if (aim === null) break;
          // Hors de portée de pose, la simulation raccourcit : on vise alors au plus loin.
          this.cast(bot, hero, slot, aim);
          break;
        }
        case 'targeted': {
          // Ultime ciblé : gardé pour achever (ou, à défaut, pour un ennemi déjà bien entamé).
          if (!inRange(hero, enemy, ability.range)) break;
          const missing = enemy.maxHp - enemy.hp;
          const burst = mitigate(ability.damage + ability.missingHpRatio * missing, ability.damageType, enemy.armor, enemy.magicResist);
          const finishing = burst >= enemy.hp || enemy.hp / enemy.maxHp <= 0.45;
          if (!finishing || this.rng() > bot.skill.kitUse) break;
          this.sim.apply({ type: 'cast', heroId: hero.id, slot, aim: { x: enemy.pos.x, y: enemy.pos.y }, targetId: enemy.id });
          break;
        }
        case 'dash':
          // Le bond sert à fuir (voir escapeDash), pas à engager.
          break;
      }
    }
  }

  /** Point à viser pour toucher une cible qui continue sa course pendant `flight` secondes ; null si un mur coupe le tir. */
  private leadAim(hero: Hero, enemy: Hero, flight: number): Vec2 | null {
    const vx = (enemy.pos.x - enemy.prevPos.x) / TICK_DT;
    const vy = (enemy.pos.y - enemy.prevPos.y) / TICK_DT;
    let aim: Vec2 = { x: enemy.pos.x + vx * flight, y: enemy.pos.y + vy * flight };
    if (!clearShot(this.sim.map, hero.pos, aim)) aim = { x: enemy.pos.x, y: enemy.pos.y };
    return clearShot(this.sim.map, hero.pos, aim) ? aim : null;
  }

  /** Lance une compétence dirigée vers `aim`, avec l'erreur de visée propre à la difficulté du bot. */
  private cast(bot: BotState, hero: Hero, slot: (typeof ABILITY_SLOTS)[number], aim: Vec2): void {
    const angle = (this.rng() * 2 - 1) * bot.skill.aimError;
    const ax = aim.x - hero.pos.x;
    const ay = aim.y - hero.pos.y;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const noisy: Vec2 = { x: hero.pos.x + ax * cos - ay * sin, y: hero.pos.y + ax * sin + ay * cos };
    this.sim.apply({ type: 'cast', heroId: hero.id, slot, aim: noisy });
  }

  /** En repli, un bond vers sa base creuse l'écart avec l'ennemi qui le poursuit. */
  private escapeDash(bot: BotState, hero: Hero, enemy: Hero): void {
    if (hero.dash !== null || this.distance(hero, enemy) > DASH_DANGER_RANGE || this.rng() > bot.skill.kitUse) return;
    const def = CHAMPIONS[hero.championId];
    if (!def) return;
    for (const slot of ABILITY_SLOTS) {
      const ability = def.abilities[slot];
      if (!ability || ability.kind !== 'dash' || !this.ready(hero, ability)) continue;
      // Le chemin déjà calculé contourne les obstacles : on bondit vers son prochain point, sinon droit vers la base.
      const aim = hero.path[0] ?? hero.spawn;
      this.sim.apply({ type: 'cast', heroId: hero.id, slot, aim: { x: aim.x, y: aim.y } });
      return;
    }
  }

  // ----------------------------------------------------------------- mouvement

  private retreat(bot: BotState, hero: Hero): void {
    const home = hero.spawn;
    if (Math.hypot(hero.pos.x - home.x, hero.pos.y - home.y) < ARRIVE) {
      if (hero.path.length > 0 || hero.attackTarget !== null) this.sim.apply({ type: 'stop', heroId: hero.id });
      bot.goal = null;
      return;
    }
    if (bot.goal !== home || hero.path.length === 0 || hero.attackTarget !== null) {
      this.sim.apply({ type: 'move', heroId: hero.id, target: home });
      bot.goal = home;
    }
  }

  private followLane(bot: BotState, hero: Hero): void {
    const last = bot.waypoints.length - 1;
    // Les points déjà atteints sont sautés ; au bout de la voie, le bot fait demi-tour (et inversement).
    while (Math.hypot(bot.waypoints[bot.next].x - hero.pos.x, bot.waypoints[bot.next].y - hero.pos.y) < ARRIVE) {
      if (bot.dir === 1 && bot.next === last) bot.dir = -1;
      else if (bot.dir === -1 && bot.next === 0) bot.dir = 1;
      bot.next += bot.dir;
      // Garde-fou : une voie réduite à un point ne doit pas boucler.
      if (last === 0) break;
    }
    const goal = bot.waypoints[bot.next];
    const idle = hero.path.length === 0;
    if (bot.goal !== goal || idle || hero.attackTarget !== null) {
      const result = this.sim.apply({ type: 'move', heroId: hero.id, target: goal });
      bot.goal = goal;
      // Point inaccessible : on passe au suivant plutôt que de rester planté devant.
      if (!result.ok && result.reason === 'no_path') bot.next = Math.min(last, Math.max(0, bot.next + bot.dir));
    }
  }
}
