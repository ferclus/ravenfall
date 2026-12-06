import type { AbilitySlot } from './abilities';
import type { DamageType } from './combat';
import type { Team } from './map';
import type { Vec2 } from './math';

/** Ce que partagent tous les êtres attaquables. */
interface CombatantBase {
  id: string;
  team: Team;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  /** Réduit les dégâts physiques. */
  armor: number;
  /** Réduit les dégâts magiques. */
  magicResist: number;
  alive: boolean;
  /** Secondes avant réapparition (si mort). */
  respawnIn: number;
}

/** Un héros contrôlé par un joueur (ou, plus tard, par un bot). */
export interface Hero extends CombatantBase {
  kind: 'hero';
  championId: string;
  /** Position au tick précédent, pour interpoler l'affichage entre deux ticks. */
  prevPos: Vec2;
  /** Direction du regard, en radians dans l'espace monde. */
  facing: number;
  /** Point où le héros apparaît (et réapparaît) : propre à chaque héros, car une équipe en compte plusieurs. */
  spawn: Vec2;
  mana: number;
  maxMana: number;
  hpRegen: number;
  manaRegen: number;
  moveSpeed: number;
  /** Points de passage restants, le premier est le prochain à atteindre. */
  path: Vec2[];
  /** Vrai si le héros a réellement avancé pendant le dernier tick. */
  moving: boolean;
  /** Temps de recharge restant par compétence, en secondes. */
  cooldowns: Record<AbilitySlot, number>;
  /** Durée pendant laquelle le héros n'avance pas alors qu'il a un chemin (détection de blocage). */
  stuckTime: number;

  attackDamage: number;
  /** Attaques par seconde. */
  attackSpeed: number;
  attackRange: number;
  /** Vitesse du missile de l'attaque de base ; 0 = corps à corps, le coup touche instantanément. */
  missileSpeed: number;
  /** Secondes avant la prochaine attaque possible. */
  attackTimer: number;
  /** Cible poursuivie et attaquée automatiquement, ou null. */
  attackTarget: string | null;
  /** Secondes avant de recalculer le chemin vers la cible (qui peut bouger). */
  repathIn: number;
  /** Éliminations et morts depuis le début de la partie. */
  kills: number;
  deaths: number;
}

/** Mannequin d'entraînement : encaisse les dégâts et réapparaît. */
export interface Dummy extends CombatantBase {
  kind: 'dummy';
  /** Secondes depuis le dernier coup reçu (pour la régénération). */
  sinceDamage: number;
}

/**
 * Tout ce qui peut être attaqué et tué : héros et mannequins aujourd'hui, soldats et tours demain.
 * Union discriminée par `kind` : les règles de combat de la simulation ne manipulent que ce type.
 */
export type Combatant = Hero | Dummy;

/** Projectile en ligne droite (compétence tirée dans une direction). */
export interface Projectile {
  id: string;
  abilityId: string;
  ownerId: string;
  team: Team;
  pos: Vec2;
  prevPos: Vec2;
  /** Direction unitaire. */
  dir: Vec2;
  speed: number;
  radius: number;
  damage: number;
  damageType: DamageType;
  range: number;
  traveled: number;
}

/** Missile à tête chercheuse (attaque de base à distance) : suit sa cible et ne rate jamais. */
export interface Missile {
  id: string;
  ownerId: string;
  team: Team;
  targetId: string;
  pos: Vec2;
  prevPos: Vec2;
  /** Direction unitaire courante, pour orienter l'affichage. */
  dir: Vec2;
  speed: number;
  damage: number;
  damageType: DamageType;
}
