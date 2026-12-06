import { tileCenter } from './map';
import type { Team } from './map';
import type { Vec2 } from './math';

/**
 * Itinéraires des trois voies, utilisés par les bots (et plus tard par les soldats).
 *
 * Les points sont donnés en tuiles, de la base bleue vers la base rouge. La carte est identique
 * vue des deux camps : l'équipe rouge emprunte le même itinéraire en sens inverse, et la voie
 * « haut » des rouges est donc bien celle où les bleus du « haut » les attendent.
 */

export type Lane = 'top' | 'mid' | 'bot';

export const LANES: ReadonlyArray<Lane> = ['top', 'mid', 'bot'];

/** Itinéraire de la base bleue (début) à la base rouge (fin), en indices de tuile. */
const ROUTES: Readonly<Record<Lane, ReadonlyArray<readonly [number, number]>>> = {
  // Longe le bord gauche puis le bord supérieur.
  top: [
    [8, 62],
    [7, 50],
    [7, 36],
    [7, 22],
    [8, 10],
    [12, 7],
    [26, 7],
    [40, 7],
    [54, 7],
    [62, 9],
    [64, 15],
  ],
  // Diagonale entre les deux bases.
  mid: [
    [17, 62],
    [24, 55],
    [31, 48],
    [37, 42],
    [42, 37],
    [48, 31],
    [55, 24],
    [62, 17],
    [64, 15],
  ],
  // Longe le bord inférieur puis le bord droit.
  bot: [
    [14, 70],
    [20, 72],
    [34, 72],
    [48, 72],
    [62, 72],
    [71, 70],
    [72, 58],
    [72, 44],
    [72, 30],
    [71, 18],
    [65, 14],
  ],
};

/** Itinéraire d'une voie pour une équipe, en coordonnées monde, de SA base vers la base adverse. */
export function laneWaypoints(lane: Lane, team: Team): Vec2[] {
  const points = ROUTES[lane].map(([tx, ty]) => tileCenter(tx, ty));
  return team === 'blue' ? points : points.reverse();
}

/**
 * Voie confiée à chaque place d'une équipe. Le rang 0 (la place du joueur humain) est au milieu ;
 * pour 3 joueurs on couvre les trois voies, pour 5 le milieu et le haut sont doublés.
 */
const LANE_BY_INDEX: ReadonlyArray<Lane> = ['mid', 'top', 'bot', 'mid', 'top'];

export function laneForSlot(index: number): Lane {
  return LANE_BY_INDEX[index % LANE_BY_INDEX.length];
}
