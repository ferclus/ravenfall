import type { Team } from './map';

/**
 * Recherche de partie : file d'attente et composition des équipes.
 *
 * Ce module est de la logique pure : il ne connaît ni le DOM, ni le réseau, ni l'heure réelle.
 * L'appelant fournit « maintenant » (en secondes) à chaque appel, ce qui rend les tests exacts
 * et permet de réutiliser tel quel le même code côté serveur.
 *
 * Règle d'attente : dès que la file contient assez de joueurs pour remplir les deux équipes,
 * la partie démarre. Sinon, quand le joueur qui attend depuis le plus longtemps atteint
 * QUEUE_TIMEOUT_S secondes, la partie démarre quand même et des bots complètent les équipes.
 * Hors ligne (aujourd'hui, personne d'autre n'est connecté), c'est donc toujours la seconde voie.
 */

/** Durée maximale de recherche avant de lancer la partie avec des bots, en secondes. */
export const QUEUE_TIMEOUT_S = 10;

export type MatchMode = '3v3' | '5v5';

export interface ModeDef {
  id: MatchMode;
  label: string;
  /** Joueurs par équipe. */
  teamSize: number;
  /** La partie s'arrête quand une équipe atteint ce nombre d'éliminations. */
  scoreLimit: number;
  /** Durée maximale d'une partie, en secondes de simulation. */
  timeLimitS: number;
}

export const MODES: Readonly<Record<MatchMode, ModeDef>> = {
  '3v3': { id: '3v3', label: '3 contre 3', teamSize: 3, scoreLimit: 15, timeLimitS: 600 },
  '5v5': { id: '5v5', label: '5 contre 5', teamSize: 5, scoreLimit: 30, timeLimitS: 900 },
};

export const MODE_IDS: ReadonlyArray<MatchMode> = ['3v3', '5v5'];

export const DEFAULT_CHAMPION = 'corvane';

export function isMatchMode(value: unknown): value is MatchMode {
  return value === '3v3' || value === '5v5';
}

/** Nombre total de places d'une partie (les deux équipes). */
export function capacity(mode: MatchMode): number {
  return MODES[mode].teamSize * 2;
}

// ------------------------------------------------------------------ composition

export interface RosterPlayer {
  playerId: string;
  name: string;
  championId: string;
}

/** Une place dans la partie. `playerId` vaut null pour un bot. */
export interface RosterSlot {
  /** Identifiant stable de la place (`blue-0`, `red-3`…). */
  slotId: string;
  team: Team;
  /** Rang dans l'équipe, de 0 à teamSize - 1 : sert au point d'apparition et à la voie. */
  index: number;
  name: string;
  championId: string;
  playerId: string | null;
}

export interface Roster {
  mode: MatchMode;
  teamSize: number;
  slots: RosterSlot[];
}

/** Noms donnés aux bots. Ils sont tirés sans répétition dans une même partie. */
export const BOT_NAMES: ReadonlyArray<string> = [
  'Cendre',
  'Orfraie',
  'Brume',
  'Fauve',
  'Sablier',
  'Veilleur',
  'Chardon',
  'Écume',
  'Rouille',
  'Nocturne',
  'Givre',
  'Pénombre',
];

const MAX_NAME_LENGTH = 20;

/** Nettoie un pseudonyme saisi par le joueur : espaces superflus, longueur, repli si vide. */
export function sanitizeName(raw: string, fallback = 'Joueur'): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
  return cleaned === '' ? fallback : cleaned;
}

/**
 * Compose les deux équipes : les humains sont répartis à tour de rôle (le premier côté bleu),
 * puis des bots complètent chaque équipe jusqu'à `teamSize`. Dans chaque équipe, les humains
 * passent avant les bots.
 */
export function buildRoster(mode: MatchMode, players: ReadonlyArray<RosterPlayer>, rng: () => number = Math.random): Roster {
  const def = MODES[mode];
  if (!def) throw new Error(`Mode inconnu : ${String(mode)}`);
  if (players.length > def.teamSize * 2) {
    throw new Error(`Trop de joueurs pour une partie ${def.label} : ${players.length}`);
  }

  const teams: Record<Team, Array<{ name: string; championId: string; playerId: string | null }>> = { blue: [], red: [] };
  players.forEach((p, i) => {
    const team: Team = i % 2 === 0 ? 'blue' : 'red';
    teams[team].push({ name: sanitizeName(p.name), championId: p.championId, playerId: p.playerId });
  });

  // Tirage des noms de bots : mélange de Fisher-Yates, sans répétition, en évitant les pseudos humains.
  const taken = new Set(players.map((p) => sanitizeName(p.name).toLowerCase()));
  const pool = BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let botNumber = 0;
  const nextBotName = (): string => {
    const name = pool[botNumber] ?? `Bot ${botNumber + 1}`;
    botNumber++;
    return name;
  };

  const slots: RosterSlot[] = [];
  for (const team of ['blue', 'red'] as const) {
    while (teams[team].length < def.teamSize) {
      teams[team].push({ name: nextBotName(), championId: DEFAULT_CHAMPION, playerId: null });
    }
    teams[team].forEach((entry, index) => {
      slots.push({ slotId: `${team}-${index}`, team, index, ...entry });
    });
  }
  return { mode, teamSize: def.teamSize, slots };
}

// ------------------------------------------------------------------ file d'attente

export interface QueueEntry {
  playerId: string;
  name: string;
  mode: MatchMode;
  championId: string;
  /** Moment de l'inscription, dans la même unité (secondes) que le `now` passé à `poll`. */
  joinedAt: number;
}

/** `full` : assez de joueurs, aucun bot. `timeout` : délai écoulé, des bots complètent. */
export type FoundReason = 'full' | 'timeout';

export interface QueueMatch {
  roster: Roster;
  reason: FoundReason;
  /** Attente du joueur arrivé le premier, en secondes. */
  waitedS: number;
}

export interface QueueOptions {
  /** Délai avant remplissage par des bots, en secondes. */
  timeoutS?: number;
  /** Source d'aléa (noms des bots). */
  rng?: () => number;
}

export class MatchmakingQueue {
  private entries: QueueEntry[] = [];
  private readonly timeoutS: number;
  private readonly rng: () => number;

  constructor(options: QueueOptions = {}) {
    this.timeoutS = options.timeoutS ?? QUEUE_TIMEOUT_S;
    this.rng = options.rng ?? Math.random;
  }

  /** Inscrit un joueur. Refuse un mode inconnu ou un joueur déjà en file. */
  join(entry: QueueEntry): void {
    if (!isMatchMode(entry.mode)) throw new Error(`Mode inconnu : ${String(entry.mode)}`);
    if (this.has(entry.playerId)) throw new Error(`Déjà en file : ${entry.playerId}`);
    this.entries.push({ ...entry, name: sanitizeName(entry.name) });
  }

  /** Retire un joueur de la file ; renvoie faux s'il n'y était pas. */
  leave(playerId: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.playerId !== playerId);
    return this.entries.length !== before;
  }

  has(playerId: string): boolean {
    return this.entries.some((e) => e.playerId === playerId);
  }

  /** Nombre de joueurs en attente (dans un mode, ou au total). */
  count(mode?: MatchMode): number {
    return mode === undefined ? this.entries.length : this.entries.filter((e) => e.mode === mode).length;
  }

  /** Temps déjà passé en file par ce joueur ; 0 s'il n'y est pas. */
  waited(playerId: string, now: number): number {
    const entry = this.entries.find((e) => e.playerId === playerId);
    return entry ? Math.max(0, now - entry.joinedAt) : 0;
  }

  /** Secondes restantes avant le remplissage par des bots, pour ce joueur ; jamais négatif. */
  remaining(playerId: string, now: number): number {
    const entry = this.entries.find((e) => e.playerId === playerId);
    if (!entry) return 0;
    return Math.max(0, this.timeoutS - (now - entry.joinedAt));
  }

  /**
   * Forme toutes les parties possibles à l'instant `now` et retire leurs joueurs de la file.
   * À appeler régulièrement (une fois par seconde suffit, une fois par image convient aussi).
   */
  poll(now: number): QueueMatch[] {
    const found: QueueMatch[] = [];
    for (const mode of MODE_IDS) {
      const seats = capacity(mode);
      // Plus ancien d'abord ; à égalité, l'ordre d'inscription est conservé (tri stable).
      const waiting = this.entries.filter((e) => e.mode === mode).sort((a, b) => a.joinedAt - b.joinedAt);

      while (waiting.length >= seats) {
        const group = waiting.splice(0, seats);
        found.push(this.form(mode, group, 'full', now));
      }
      if (waiting.length > 0 && now - waiting[0].joinedAt >= this.timeoutS) {
        found.push(this.form(mode, waiting.splice(0, waiting.length), 'timeout', now));
      }
    }
    return found;
  }

  private form(mode: MatchMode, group: QueueEntry[], reason: FoundReason, now: number): QueueMatch {
    const ids = new Set(group.map((e) => e.playerId));
    this.entries = this.entries.filter((e) => !ids.has(e.playerId));
    return {
      roster: buildRoster(mode, group, this.rng),
      reason,
      waitedS: Math.max(0, now - group[0].joinedAt),
    };
  }
}
