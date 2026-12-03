import { buildArena } from './arena';
import { tileCenter } from './map';
import type { Hero } from './entities';
import { Simulation } from './sim';

/**
 * Mise en place du mode entraînement : l'arène complète, un héros et des mannequins.
 * Ce code ne touche ni au DOM ni au rendu, il peut donc être testé sans navigateur
 * et réutilisé tel quel côté serveur.
 */

export interface TrainingDummySpec {
  /** Tuile où se tient le mannequin. */
  tile: readonly [number, number];
  armor: number;
  magicResist: number;
}

/**
 * Trois mannequins sans résistance sur la voie du milieu (les dégâts affichés sont les dégâts bruts),
 * deux mannequins blindés dans la jungle voisine (on y voit l'effet de l'armure et de la résistance magique).
 */
export const TRAINING_DUMMIES: ReadonlyArray<TrainingDummySpec> = [
  { tile: [23, 56], armor: 0, magicResist: 0 },
  { tile: [28, 51], armor: 0, magicResist: 0 },
  { tile: [33, 46], armor: 0, magicResist: 0 },
  { tile: [20, 54], armor: 40, magicResist: 40 },
  { tile: [25, 47], armor: 40, magicResist: 40 },
];

export const TRAINING_CHAMPION = 'corvane';

export interface TrainingSetup {
  sim: Simulation;
  hero: Hero;
}

export function createTraining(): TrainingSetup {
  const sim = new Simulation(buildArena());
  const hero = sim.spawnHero(TRAINING_CHAMPION, 'blue');
  for (const { tile, armor, magicResist } of TRAINING_DUMMIES) {
    sim.addDummy(tileCenter(tile[0], tile[1]), { armor, magicResist });
  }
  return { sim, hero };
}
