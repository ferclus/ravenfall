import type { Vec2 } from './math';

/**
 * Règles de combat pures : aucune donnée de partie ici, uniquement des formules.
 * La simulation les appelle ; les tests les vérifient sans lancer de partie.
 */

/**
 * - `physical` : réduit par l'armure ;
 * - `magic` : réduit par la résistance magique ;
 * - `true` : ignore toute résistance.
 */
export type DamageType = 'physical' | 'magic' | 'true';

/**
 * Multiplicateur de dégâts pour une résistance donnée : 100 / (100 + résistance).
 * 0 -> ×1, 100 -> ×0,5, 300 -> ×0,25. Une résistance négative amplifie les dégâts, sans jamais dépasser ×2.
 */
export function resistMultiplier(resist: number): number {
  return resist >= 0 ? 100 / (100 + resist) : 2 - 100 / (100 - resist);
}

/**
 * Dégâts réellement subis après résistances, en points entiers.
 * Tout coup qui devrait faire des dégâts en fait au moins 1 : une cible très blindée n'est jamais invulnérable.
 * Une valeur nulle, négative ou non finie ne fait aucun dégât.
 */
export function mitigate(amount: number, type: DamageType, armor: number, magicResist: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const resist = type === 'physical' ? armor : type === 'magic' ? magicResist : 0;
  return Math.max(1, Math.round(amount * resistMultiplier(resist)));
}

/**
 * Une cible est à portée d'attaque si la distance entre les centres ne dépasse pas la portée
 * augmentée du rayon de la cible : on peut frapper le bord d'une grosse cible, pas seulement son centre.
 */
export function inAttackRange(from: Vec2, range: number, target: { pos: Vec2; radius: number }): boolean {
  return Math.hypot(target.pos.x - from.x, target.pos.y - from.y) <= range + target.radius;
}

/** Plus fort ralentissement possible : un héros ralenti garde au moins 10 % de sa vitesse. */
const MAX_SLOW = 0.9;

/** Vitesse de déplacement réelle d'un héros, ralentissements compris (ils ne s'additionnent pas : le plus fort compte). */
export function effectiveMoveSpeed(hero: { moveSpeed: number; slows: readonly { amount: number }[] }): number {
  let strongest = 0;
  for (const slow of hero.slows) strongest = Math.max(strongest, slow.amount);
  return hero.moveSpeed * (1 - Math.min(MAX_SLOW, strongest));
}
