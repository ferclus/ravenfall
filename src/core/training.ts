import { buildArena } from './arena';
import { tileCenter } from './map';
import type { Hero } from './entities';
import { Simulation } from './sim';

/**
 * Mise en place du mode entraînement : l'arène complète, un héros et des mannequins.
 * Ce code ne touche ni au DOM ni au rendu, il peut donc être testé sans navigateur
 * et réutilisé tel quel côté serveur.
 */

/** Tuiles des mannequins : trois sur la voie du milieu, deux dans la jungle voisine. */
export const TRAINING_DUMMY_TILES: ReadonlyArray<readonly [number, number]> = [
  [23, 56],
  [28, 51],
  [33, 46],
  [20, 54],
  [25, 47],
];

export const TRAINING_CHAMPION = 'corvane';

export interface TrainingSetup {
  sim: Simulation;
  hero: Hero;
}

export function createTraining(): TrainingSetup {
  const sim = new Simulation(buildArena());
  const hero = sim.spawnHero(TRAINING_CHAMPION, 'blue');
  for (const [tx, ty] of TRAINING_DUMMY_TILES) sim.addDummy(tileCenter(tx, ty));
  return { sim, hero };
}
