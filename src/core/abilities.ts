/**
 * Définitions de données des champions et de leurs compétences.
 * Aucune logique ici : la simulation lit ces tables, ce qui permet d'ajouter un
 * champion sans toucher au moteur.
 */

import type { DamageType } from './combat';

export type AbilitySlot = 'Q' | 'W' | 'E' | 'R';
export const ABILITY_SLOTS: readonly AbilitySlot[] = ['Q', 'W', 'E', 'R'];

export type Role = 'tank' | 'fighter' | 'assassin' | 'mage' | 'marksman' | 'support';

/** Ce que partagent toutes les compétences actives. */
interface AbilityBase {
  id: string;
  slot: AbilitySlot;
  name: string;
  description: string;
  /** Temps de recharge, en secondes. */
  cooldown: number;
  manaCost: number;
}

/** Projectile qui part en ligne droite dans la direction visée. */
export interface SkillshotDef extends AbilityBase {
  kind: 'skillshot';
  /** Distance maximale parcourue, en unités. */
  range: number;
  /** Vitesse, en unités par seconde. */
  speed: number;
  /** Rayon de collision du projectile, en unités. */
  radius: number;
  damage: number;
  damageType: DamageType;
}

/** Bond vers le point visé : le héros est propulsé, arrêté par les obstacles. */
export interface DashDef extends AbilityBase {
  kind: 'dash';
  /** Distance maximale du bond, en unités. */
  distance: number;
  /** Vitesse pendant le bond, en unités par seconde. */
  speed: number;
}

/** Ralentissement : `amount` est la part de vitesse retirée (0,4 = 40 % plus lent). */
export interface SlowDef {
  amount: number;
  /** Durée, en secondes. */
  duration: number;
}

/** Zone posée au sol, qui éclate après un délai (visible de tous pendant ce temps). */
export interface ZoneDef extends AbilityBase {
  kind: 'zone';
  /** Distance maximale à laquelle on peut la poser, en unités. */
  range: number;
  radius: number;
  /** Secondes entre la pose et l'éclatement. */
  delay: number;
  damage: number;
  damageType: DamageType;
  slow?: SlowDef;
}

/** Projectile à tête chercheuse tiré sur une cible choisie : ne rate jamais. */
export interface TargetedDef extends AbilityBase {
  kind: 'targeted';
  /** Distance maximale à laquelle on peut choisir la cible, en unités. */
  range: number;
  /** Vitesse du projectile, en unités par seconde. */
  speed: number;
  damage: number;
  damageType: DamageType;
  /** Dégâts supplémentaires : cette part de la vie manquante de la cible au moment de l'impact. */
  missingHpRatio: number;
}

export type AbilityDef = SkillshotDef | DashDef | ZoneDef | TargetedDef;

/**
 * Passive « tous les N coups » : chaque attaque de base sur la même cible, à moins de `window`
 * secondes de la précédente, compte ; la dernière du cycle inflige des dégâts en plus.
 */
export interface PassiveDef {
  id: string;
  name: string;
  description: string;
  kind: 'every_nth_hit';
  /** Nombre d'attaques consécutives d'un cycle (la dernière déclenche le bonus). */
  hits: number;
  /** Secondes après lesquelles le cycle repart de zéro si on n'a pas frappé. */
  window: number;
  bonusDamage: number;
  damageType: DamageType;
}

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
  passive?: PassiveDef;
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
  passive: {
    id: 'corvane-passive',
    name: 'Plume de cendre',
    description: 'Sa troisième attaque de base consécutive sur la même cible inflige 45 dégâts magiques supplémentaires.',
    kind: 'every_nth_hit',
    hits: 3,
    window: 4,
    bonusDamage: 45,
    damageType: 'magic',
  },
  abilities: {
    Q: {
      id: 'corvane-q',
      slot: 'Q',
      kind: 'skillshot',
      name: 'Trait de corbeau',
      description: 'Lance un trait d’ombre en ligne droite : 85 dégâts magiques à la première cible touchée. Il s’arrête sur le premier obstacle.',
      cooldown: 3.5,
      manaCost: 40,
      range: 900,
      speed: 1500,
      radius: 22,
      damage: 85,
      damageType: 'magic',
    },
    W: {
      id: 'corvane-w',
      slot: 'W',
      kind: 'dash',
      name: 'Envol',
      description: 'Corvane se change en nuée de corbeaux et bondit de 450 unités vers le curseur. Les obstacles l’arrêtent.',
      cooldown: 9,
      manaCost: 50,
      distance: 450,
      speed: 1800,
    },
    E: {
      id: 'corvane-e',
      slot: 'E',
      kind: 'zone',
      name: 'Nuée de cendres',
      description: 'Une nuée s’abat sur la zone visée après 0,6 s : 70 dégâts magiques et 40 % de ralentissement pendant 2 s.',
      cooldown: 8,
      manaCost: 60,
      range: 700,
      radius: 170,
      delay: 0.6,
      damage: 70,
      damageType: 'magic',
      slow: { amount: 0.4, duration: 2 },
    },
    R: {
      id: 'corvane-r',
      slot: 'R',
      kind: 'targeted',
      name: 'Cortège funèbre',
      description: 'Un vol de corbeaux fond sur l’ennemi visé et ne le rate jamais : 150 dégâts magiques, plus 35 % de sa vie manquante.',
      cooldown: 40,
      manaCost: 100,
      range: 650,
      speed: 1400,
      damage: 150,
      damageType: 'magic',
      missingHpRatio: 0.35,
    },
  },
};

export const CHAMPIONS: Readonly<Record<string, ChampionDef>> = {
  [CORVANE.id]: CORVANE,
};
