import type { AbilitySlot } from '../core/abilities';
import type { Team } from '../core/map';

/**
 * Pont minimal entre le moteur de jeu (qui écrit) et React (qui lit).
 * Compatible `useSyncExternalStore` : `getState` renvoie la même référence tant que rien n'a changé,
 * ce qui évite de re-rendre l'interface à chaque image du jeu.
 */

export interface AbilityHud {
  slot: AbilitySlot;
  /** null = emplacement pas encore implémenté pour ce champion. */
  name: string | null;
  description: string | null;
  cooldownRemaining: number;
  cooldownTotal: number;
  manaCost: number;
}

/** Passive du champion : `stacks` coups déjà portés sur les `hits` d'un cycle. */
export interface PassiveHud {
  name: string;
  description: string;
  stacks: number;
  hits: number;
}

/** Cible affichée sous forme de cadre : celle qu'on attaque, ou à défaut celle que le curseur survole. */
export interface TargetHud {
  name: string;
  hp: number;
  maxHp: number;
  armor: number;
  magicResist: number;
}

/** Une ligne du tableau des scores. */
export interface ScoreRowHud {
  heroId: string;
  name: string;
  team: Team;
  kills: number;
  deaths: number;
  alive: boolean;
  isYou: boolean;
  isBot: boolean;
}

/** Issue d'une partie terminée. */
export interface MatchResultHud {
  winner: Team | 'draw';
  reason: 'score' | 'time';
  /** Durée de la partie, en secondes entières. */
  durationS: number;
}

/** État d'une partie à plusieurs (3v3, 5v5) ; null en entraînement. */
export interface MatchHud {
  /** « 3 contre 3 », « 5 contre 5 ». */
  label: string;
  yourTeam: Team | null;
  scoreBlue: number;
  scoreRed: number;
  scoreLimit: number;
  /** Secondes entières restantes avant la fin du temps imparti. */
  timeLeft: number;
  rows: ScoreRowHud[];
  result: MatchResultHud | null;
}

export interface HudState {
  /** Faux tant que la scène de jeu n'a pas publié son premier état. */
  ready: boolean;
  championName: string;
  championTitle: string;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  abilities: AbilityHud[];
  passive: PassiveHud | null;
  fps: number;
  cameraLocked: boolean;
  kills: number;
  deaths: number;
  /** Secondes (entières, arrondies au-dessus) avant la réapparition ; null tant que le héros est en vie. */
  respawnIn: number | null;
  target: TargetHud | null;
  match: MatchHud | null;
}

export const INITIAL_HUD: HudState = {
  ready: false,
  championName: '',
  championTitle: '',
  hp: 0,
  maxHp: 1,
  mana: 0,
  maxMana: 1,
  abilities: [],
  passive: null,
  fps: 0,
  cameraLocked: false,
  kills: 0,
  deaths: 0,
  respawnIn: null,
  target: null,
  match: null,
};

type Listener = () => void;

function sameAbilities(a: AbilityHud[], b: AbilityHud[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return (
      x.slot === y.slot &&
      x.name === y.name &&
      x.description === y.description &&
      x.cooldownRemaining === y.cooldownRemaining &&
      x.cooldownTotal === y.cooldownTotal &&
      x.manaCost === y.manaCost
    );
  });
}

function samePassive(a: PassiveHud | null, b: PassiveHud | null): boolean {
  if (a === null || b === null) return a === b;
  return a.name === b.name && a.description === b.description && a.stacks === b.stacks && a.hits === b.hits;
}

function sameTarget(a: TargetHud | null, b: TargetHud | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.name === b.name && a.hp === b.hp && a.maxHp === b.maxHp && a.armor === b.armor && a.magicResist === b.magicResist
  );
}

function sameRows(a: ScoreRowHud[], b: ScoreRowHud[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return (
      x.heroId === y.heroId &&
      x.name === y.name &&
      x.team === y.team &&
      x.kills === y.kills &&
      x.deaths === y.deaths &&
      x.alive === y.alive &&
      x.isYou === y.isYou &&
      x.isBot === y.isBot
    );
  });
}

function sameResult(a: MatchResultHud | null, b: MatchResultHud | null): boolean {
  if (a === null || b === null) return a === b;
  return a.winner === b.winner && a.reason === b.reason && a.durationS === b.durationS;
}

function sameMatch(a: MatchHud | null, b: MatchHud | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.label === b.label &&
    a.yourTeam === b.yourTeam &&
    a.scoreBlue === b.scoreBlue &&
    a.scoreRed === b.scoreRed &&
    a.scoreLimit === b.scoreLimit &&
    a.timeLeft === b.timeLeft &&
    sameResult(a.result, b.result) &&
    sameRows(a.rows, b.rows)
  );
}

function sameState(a: HudState, b: HudState): boolean {
  return (
    a.ready === b.ready &&
    a.championName === b.championName &&
    a.championTitle === b.championTitle &&
    a.hp === b.hp &&
    a.maxHp === b.maxHp &&
    a.mana === b.mana &&
    a.maxMana === b.maxMana &&
    a.fps === b.fps &&
    a.cameraLocked === b.cameraLocked &&
    a.kills === b.kills &&
    a.deaths === b.deaths &&
    a.respawnIn === b.respawnIn &&
    sameTarget(a.target, b.target) &&
    sameMatch(a.match, b.match) &&
    samePassive(a.passive, b.passive) &&
    sameAbilities(a.abilities, b.abilities)
  );
}

let state: HudState = INITIAL_HUD;
const listeners = new Set<Listener>();

export const hudStore = {
  getState: (): HudState => state,

  subscribe: (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Remplace l'état ; ne notifie personne s'il est identique au précédent. */
  publish: (next: HudState): void => {
    if (sameState(state, next)) return;
    state = next;
    listeners.forEach((l) => l());
  },

  reset: (): void => {
    if (state === INITIAL_HUD) return;
    state = INITIAL_HUD;
    listeners.forEach((l) => l());
  },
};
