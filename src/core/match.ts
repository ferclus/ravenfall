import { buildArena } from './arena';
import { BotController } from './bot';
import type { Difficulty } from './bot';
import type { Hero } from './entities';
import { laneForSlot } from './lanes';
import type { ArenaMap, Team } from './map';
import { mulberry32 } from './math';
import type { Vec2 } from './math';
import { MODES } from './matchmaking';
import type { MatchMode, ModeDef, Roster, RosterSlot } from './matchmaking';
import { Simulation, TICK_DT } from './sim';

/**
 * Une partie 3v3 ou 5v5 : l'arène, les héros de chaque place du roster, les bots, le score et la fin.
 *
 * Condition de victoire provisoire (il n'y a pas encore de tours ni de cœur à détruire) :
 * la première équipe à atteindre le nombre d'éliminations du mode, ou, à la fin du temps imparti,
 * celle qui en a le plus. À égalité, la partie est nulle.
 *
 * Comme le reste du cœur, ce fichier ne touche ni au DOM ni au rendu : il tourne tel quel
 * dans un test, dans le navigateur ou, plus tard, sur un serveur.
 */

/** Écart entre deux coéquipiers à l'apparition, en unités (un peu plus d'une tuile). */
const SPAWN_SPACING = 96;

/**
 * Point d'apparition de la place `index` d'une équipe de `teamSize` joueurs : une ligne perpendiculaire
 * à l'axe des deux bases, centrée sur le point de base de l'équipe. Les deux camps sont symétriques.
 */
export function spawnPoint(map: ArenaMap, team: Team, index: number, teamSize: number): Vec2 {
  const base = map.spawns[team];
  const sign = team === 'blue' ? 1 : -1;
  const offset = (index - (teamSize - 1) / 2) * SPAWN_SPACING;
  const k = (sign * offset) / Math.SQRT2;
  return { x: base.x + k, y: base.y + k };
}

export type MatchStatus = 'running' | 'ended';
export type EndReason = 'score' | 'time';

export interface PlayerRow {
  heroId: string;
  slotId: string;
  name: string;
  team: Team;
  championId: string;
  /** Vrai pour tout héros que le joueur local ne dirige pas. */
  isBot: boolean;
  isYou: boolean;
  kills: number;
  deaths: number;
  alive: boolean;
}

export interface MatchResult {
  winner: Team | 'draw';
  reason: EndReason;
  score: Record<Team, number>;
  /** Durée de la partie, en secondes de simulation. */
  durationS: number;
  rows: PlayerRow[];
}

export interface MatchOptions {
  roster: Roster;
  /** Place pilotée par le joueur local ; les autres places sont confiées aux bots. Absent = que des bots. */
  localPlayerId?: string;
  /** Graine de l'aléa des bots : même graine, même partie. */
  seed?: number;
  difficulty?: Difficulty;
  /** Réglages du mode, remplaçables (tests, parties personnalisées). */
  scoreLimit?: number;
  timeLimitS?: number;
  /** Arène à utiliser ; par défaut l'arène standard. */
  map?: ArenaMap;
}

export class Match {
  readonly sim: Simulation;
  readonly roster: Roster;
  readonly mode: ModeDef;
  readonly scoreLimit: number;
  readonly timeLimitS: number;
  /** Héros du joueur local, ou null dans une partie de bots seuls. */
  readonly human: Hero | null;
  /** Résultat une fois la partie terminée, sinon null. */
  result: MatchResult | null = null;

  private readonly bots: BotController;
  private readonly slotOf = new Map<string, RosterSlot>();

  constructor(options: MatchOptions) {
    this.roster = options.roster;
    this.mode = MODES[options.roster.mode];
    this.scoreLimit = options.scoreLimit ?? this.mode.scoreLimit;
    this.timeLimitS = options.timeLimitS ?? this.mode.timeLimitS;
    this.sim = new Simulation(options.map ?? buildArena());
    this.bots = new BotController(this.sim, mulberry32(options.seed ?? 1));

    let human: Hero | null = null;
    for (const slot of this.roster.slots) {
      const at = spawnPoint(this.sim.map, slot.team, slot.index, this.roster.teamSize);
      const hero = this.sim.spawnHero(slot.championId, slot.team, at);
      this.slotOf.set(hero.id, slot);
      const local = options.localPlayerId !== undefined && slot.playerId === options.localPlayerId;
      if (local && human === null) human = hero;
      else this.bots.add(hero.id, laneForSlot(slot.index), options.difficulty ?? 'normal');
    }
    this.human = human;
  }

  get status(): MatchStatus {
    return this.result === null ? 'running' : 'ended';
  }

  /** Avance la partie d'un pas : les bots décident, la simulation avance, puis on vérifie la fin. Sans effet une fois la partie finie. */
  tick(dt: number = TICK_DT): void {
    if (this.result !== null) return;
    this.bots.update(dt);
    this.sim.tick(dt);
    this.checkEnd();
  }

  /** Éliminations par équipe : la somme de celles de ses héros. */
  score(): Record<Team, number> {
    const score: Record<Team, number> = { blue: 0, red: 0 };
    for (const hero of this.sim.heroes) score[hero.team] += hero.kills;
    return score;
  }

  /** Secondes restantes avant la fin du temps imparti (jamais négatif). */
  timeLeft(): number {
    return Math.max(0, this.timeLimitS - this.sim.time);
  }

  slot(heroId: string): RosterSlot | undefined {
    return this.slotOf.get(heroId);
  }

  nameOf(heroId: string): string {
    return this.slotOf.get(heroId)?.name ?? heroId;
  }

  /** Tableau des scores : une ligne par héros, bleus d'abord, dans l'ordre des places. */
  rows(): PlayerRow[] {
    return this.sim.heroes.map((hero) => {
      const slot = this.slotOf.get(hero.id) as RosterSlot;
      return {
        heroId: hero.id,
        slotId: slot.slotId,
        name: slot.name,
        team: hero.team,
        championId: hero.championId,
        isBot: hero !== this.human,
        isYou: hero === this.human,
        kills: hero.kills,
        deaths: hero.deaths,
        alive: hero.alive,
      };
    });
  }

  private checkEnd(): void {
    const score = this.score();
    let reason: EndReason | null = null;
    if (score.blue >= this.scoreLimit || score.red >= this.scoreLimit) reason = 'score';
    else if (this.sim.time >= this.timeLimitS) reason = 'time';
    if (reason === null) return;

    const winner: Team | 'draw' = score.blue === score.red ? 'draw' : score.blue > score.red ? 'blue' : 'red';
    this.result = {
      winner,
      reason,
      score,
      durationS: this.sim.time,
      rows: this.rows(),
    };
  }
}

/** Crée une partie à partir d'un roster : raccourci utilisé par l'interface et par les tests. */
export function createMatch(mode: MatchMode, roster: Roster, localPlayerId?: string, seed?: number): Match {
  if (roster.mode !== mode) throw new Error(`Le roster est en ${roster.mode}, pas en ${mode}`);
  return new Match({ roster, localPlayerId, seed });
}
