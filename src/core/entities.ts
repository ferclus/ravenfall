import type { AbilitySlot } from './abilities';
import type { Team } from './map';
import type { Vec2 } from './math';

/** Un héros contrôlé par un joueur (ou, plus tard, par un bot). */
export interface Hero {
  id: string;
  championId: string;
  team: Team;
  pos: Vec2;
  /** Position au tick précédent, pour interpoler l'affichage entre deux ticks. */
  prevPos: Vec2;
  /** Direction du regard, en radians dans l'espace monde. */
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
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
}

/** Mannequin d'entraînement : encaisse les dégâts et réapparaît. */
export interface Dummy {
  id: string;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Secondes avant réapparition (si mort). */
  respawnIn: number;
  /** Secondes depuis le dernier coup reçu (pour la régénération). */
  sinceDamage: number;
}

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
  range: number;
  traveled: number;
}
