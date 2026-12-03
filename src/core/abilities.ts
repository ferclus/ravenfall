/**
 * Définitions de données des champions et de leurs compétences.
 * Aucune logique ici : la simulation lit ces tables, ce qui permet d'ajouter un
 * champion sans toucher au moteur.
 */

import type { DamageType } from './combat';

export type AbilitySlot = 'Q' | 'W' | 'E' | 'R';
export const ABILITY_SLOTS: readonly AbilitySlot[] = ['Q', 'W', 'E', 'R'];

export type Role = 'tank' | 'fighter' | 'assassin' | 'mage' | 'marksman' | 'support';

/** Projectile qui part en ligne droite dans la direction visée. */
export interface SkillshotDef {
  id: string;
  slot: AbilitySlot;
  kind: 'skillshot';
  name: string;
  description: string;
  /** Temps de recharge, en secondes. */
  cooldown: number;
  manaCost: number;
  /** Distance maximale parcourue, en unités. */
  range: number;
  /** Vitesse, en unités par seconde. */
  speed: number;
  /** Rayon de collision du projectile, en unités. */
  radius: number;
  damage: number;
  damageType: DamageType;
}

export type AbilityDef = SkillshotDef;

export interface ChampionDef {
  id: string;
  name: string;
  title: string;
  role: Role;
  stats: {
    maxHp: number;
    maxMana: number;
    /** Régénération par seconde. */
    hpRegen: number;
    manaRegen: number;
    /** Unités par seconde. */
    moveSpeed: number;
    /** Rayon de collision, en unités. */
    radius: number;
    armor: number;
    magicResist: number;
    /** Attaque de base : dégâts physiques, attaques par seconde, portée en unités. */
    attackDamage: number;
    attackSpeed: number;
    attackRange: number;
    /** Vitesse du missile en unités par seconde ; 0 pour un champion au corps à corps. */
    missileSpeed: number;
  };
  abilities: Partial<Record<AbilitySlot, AbilityDef>>;
}

export const CORVANE: ChampionDef = {
  id: 'corvane',
  name: 'Corvane',
  title: 'Faucheuse des Cendres',
  role: 'mage',
  stats: {
    maxHp: 620,
    maxMana: 320,
    hpRegen: 6,
    manaRegen: 8,
    moveSpeed: 330,
    radius: 22,
    armor: 26,
    magicResist: 30,
    attackDamage: 58,
    attackSpeed: 0.85,
    attackRange: 575,
    missileSpeed: 1900,
  },
  abilities: {
    Q: {
      id: 'corvane-q',
      slot: 'Q',
      kind: 'skillshot',
      name: 'Trait de corbeau',
      description: 'Lance un trait d’ombre en ligne droite. Il s’arrête sur le premier obstacle ou la première cible.',
      cooldown: 3.5,
      manaCost: 40,
      range: 900,
      speed: 1500,
      radius: 22,
      damage: 85,
      damageType: 'magic',
    },
  },
};

export const CHAMPIONS: Readonly<Record<string, ChampionDef>> = {
  [CORVANE.id]: CORVANE,
};
