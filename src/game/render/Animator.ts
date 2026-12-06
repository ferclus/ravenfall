import { screenAngleOfWorldDir } from '../../core/iso';
import type { Hero } from '../../core/entities';

/**
 * Poses des héros : de petites déformations du sprite (décalage, étirement, inclinaison, opacité)
 * calculées à partir de l'état de la simulation et des événements récents.
 *
 * Un héros n'a qu'une seule image dessinée : plutôt que d'en peindre une par action, on la
 * « joue » comme une marionnette. Ce fichier ne touche ni au canvas ni au DOM, il se teste donc seul.
 * Il n'a aucune incidence sur la simulation.
 */

export interface Pose {
  /** Décalage en pixels écran-iso, pieds comme origine. */
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  /** Inclinaison autour des pieds, en radians. */
  rotation: number;
  alpha: number;
}

export const CAST_LIFE = 0.24;
export const HIT_LIFE = 0.22;
export const SPAWN_LIFE = 0.55;
/** Hauteur maximale atteinte au milieu d'un bond, en pixels. */
export const DASH_PEAK = 46;

interface State {
  castAge: number;
  /** Direction du lancer à l'écran (unitaire). */
  castX: number;
  castY: number;
  hitAge: number;
  /** Distance totale du bond en cours, pour savoir où l'on en est. */
  dashTotal: number;
  spawnAge: number;
}

const NONE = Number.POSITIVE_INFINITY;

/** Le sprite tient son bâton à droite : on le retourne quand le héros regarde vers la gauche de l'écran. */
export function facesLeft(facing: number): boolean {
  return Math.cos(screenAngleOfWorldDir(Math.cos(facing), Math.sin(facing))) < -0.15;
}

/** Décalage de phase propre à chaque héros, pour qu'ils ne respirent pas tous en même temps. */
function phaseOf(id: string): number {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return (sum % 628) / 100;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export class Animator {
  private readonly states = new Map<string, State>();

  /** Le héros lance une compétence dans la direction `dir` (espace monde). */
  cast(id: string, dir: { x: number; y: number }): void {
    const a = screenAngleOfWorldDir(dir.x, dir.y);
    const s = this.state(id);
    s.castAge = 0;
    s.castX = Math.cos(a);
    s.castY = Math.sin(a);
  }

  hit(id: string): void {
    this.state(id).hitAge = 0;
  }

  /** Début d'un bond de `distance` unités. */
  dash(id: string, distance: number): void {
    this.state(id).dashTotal = Math.max(1, distance);
  }

  /** Le héros vient de (ré)apparaître : il se matérialise. */
  spawned(id: string): void {
    this.state(id).spawnAge = 0;
  }

  /** Fin du bond (arrivée, obstacle ou mort). */
  dashEnd(id: string): void {
    this.state(id).dashTotal = NONE;
  }

  update(dt: number): void {
    // Un état par héros au plus : il n'y a rien à nettoyer.
    for (const s of this.states.values()) {
      s.castAge += dt;
      s.hitAge += dt;
      s.spawnAge += dt;
    }
  }

  /** Pose du héros à l'instant `time` (secondes, horloge d'animation). */
  pose(hero: Hero, time: number): Pose {
    const s = this.states.get(hero.id);
    const pose: Pose = { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1 };

    const dash = hero.dash;
    if (dash) {
      const total = s && s.dashTotal !== NONE ? Math.max(s.dashTotal, dash.remaining) : Math.max(1, dash.remaining);
      const progress = clamp01(1 - dash.remaining / total);
      const arc = Math.sin(Math.PI * progress);
      const lean = Math.cos(screenAngleOfWorldDir(dash.dir.x, dash.dir.y));
      pose.offsetY = -DASH_PEAK * arc;
      pose.scaleX = 1 + 0.14 * arc;
      pose.scaleY = 1 - 0.1 * arc;
      pose.rotation = lean * 0.28 * arc;
    } else {
      if (hero.moving) pose.offsetY = -Math.abs(Math.sin(time * 11)) * 3;
      else pose.scaleY = 1 + 0.012 * Math.sin(time * 2.4 + phaseOf(hero.id));
    }

    if (!s) return pose;

    if (s.castAge < CAST_LIFE) {
      // Coup de bâton : le héros se fend vers la cible puis revient.
      const k = Math.sin(Math.PI * (s.castAge / CAST_LIFE));
      pose.offsetX += s.castX * 9 * k;
      pose.offsetY += s.castY * 5 * k;
      pose.scaleX *= 1 + 0.06 * k;
      pose.scaleY *= 1 - 0.04 * k;
    }
    if (s.hitAge < HIT_LIFE) {
      const t = s.hitAge / HIT_LIFE;
      pose.offsetX += Math.sin(t * Math.PI * 5) * 3 * (1 - t);
      pose.scaleX *= 1 + 0.05 * (1 - t);
    }
    if (s.spawnAge < SPAWN_LIFE) {
      const t = s.spawnAge / SPAWN_LIFE;
      const ease = 1 - (1 - t) * (1 - t);
      pose.alpha *= ease;
      pose.scaleY *= 0.3 + 0.7 * ease;
      pose.scaleX *= 1.35 - 0.35 * ease;
    }
    return pose;
  }

  private state(id: string): State {
    let s = this.states.get(id);
    if (!s) {
      s = { castAge: NONE, castX: 0, castY: 0, hitAge: NONE, dashTotal: NONE, spawnAge: NONE };
      this.states.set(id, s);
    }
    return s;
  }
}
