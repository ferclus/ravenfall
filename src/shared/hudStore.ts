import type { AbilitySlot } from '../core/abilities';

/**
 * Pont minimal entre le moteur de jeu (qui écrit) et React (qui lit).
 * Compatible `useSyncExternalStore` : `getState` renvoie la même référence tant que rien n'a changé,
 * ce qui évite de re-rendre l'interface à chaque image du jeu.
 */

export interface AbilityHud {
  slot: AbilitySlot;
  /** null = emplacement pas encore implémenté pour ce champion. */
  name: string | null;
  cooldownRemaining: number;
  cooldownTotal: number;
  manaCost: number;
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
  fps: number;
  cameraLocked: boolean;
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
  fps: 0,
  cameraLocked: false,
};

type Listener = () => void;

function sameAbilities(a: AbilityHud[], b: AbilityHud[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((x, i) => {
    const y = b[i];
    return (
      x.slot === y.slot &&
      x.name === y.name &&
      x.cooldownRemaining === y.cooldownRemaining &&
      x.cooldownTotal === y.cooldownTotal &&
      x.manaCost === y.manaCost
    );
  });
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
