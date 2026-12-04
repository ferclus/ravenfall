import { clamp } from '../../core/math';
import type { Vec2 } from '../../core/math';
import type { Input } from './Input';

/**
 * Caméra libre, dans l'espace « écran isométrique » (pixels avant caméra).
 *
 *  - flèches, ou curseur au bord de la fenêtre : déplacement ;
 *  - molette : zoom ;
 *  - Espace (maintenu) : centre sur le héros ;
 *  - Y : verrouille / déverrouille le suivi du héros (les déplacements manuels sont alors ignorés).
 */

const EDGE_PX = 18;
/** Vitesse de déplacement en pixels d'écran par seconde, à zoom 1. */
const PAN_SPEED = 1100;
const ZOOM_MIN = 0.45;
const ZOOM_MAX = 1.25;
const ZOOM_START = 0.8;

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Taille de la zone d'affichage, en pixels CSS. */
export interface Viewport {
  width: number;
  height: number;
}

export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class CameraController {
  locked = false;
  /** Point de l'espace écran-iso placé au centre de la fenêtre. */
  readonly center: Vec2;
  zoom = ZOOM_START;

  private targetZoom = ZOOM_START;

  constructor(
    private readonly bounds: Bounds,
    start: Vec2,
  ) {
    this.center = { x: start.x, y: start.y };
    this.clampCenter();
  }

  toggleLock(): void {
    this.locked = !this.locked;
  }

  /** Place aussitôt la caméra sur un point de l'espace écran-iso (par exemple à la réapparition du héros). */
  snapTo(p: Vec2): void {
    this.center.x = p.x;
    this.center.y = p.y;
    this.clampCenter();
  }

  /** `hero` : position du héros suivi, dans l'espace écran-iso. */
  update(dt: number, input: Input, hero: Vec2, viewport: Viewport): void {
    this.targetZoom = clamp(this.targetZoom * Math.exp(-input.takeWheel() * 0.0012), ZOOM_MIN, ZOOM_MAX);

    if (input.isDown('Space')) {
      this.center.x = hero.x;
      this.center.y = hero.y;
    } else if (this.locked) {
      const k = 1 - Math.exp(-dt * 10);
      this.center.x += (hero.x - this.center.x) * k;
      this.center.y += (hero.y - this.center.y) * k;
    } else {
      let dx = 0;
      let dy = 0;
      if (input.isDown('ArrowLeft')) dx -= 1;
      if (input.isDown('ArrowRight')) dx += 1;
      if (input.isDown('ArrowUp')) dy -= 1;
      if (input.isDown('ArrowDown')) dy += 1;
      if (input.pointer.inside) {
        const { x, y } = input.pointer;
        if (x <= EDGE_PX) dx -= 1;
        else if (x >= viewport.width - EDGE_PX) dx += 1;
        if (y <= EDGE_PX) dy -= 1;
        else if (y >= viewport.height - EDGE_PX) dy += 1;
      }
      if (dx !== 0 || dy !== 0) {
        const n = Math.hypot(dx, dy);
        const step = (PAN_SPEED * dt) / this.zoom;
        this.center.x += (dx / n) * step;
        this.center.y += (dy / n) * step;
      }
    }

    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-dt * 12));
    this.clampCenter();
  }

  /** Zone visible dans l'espace écran-iso, agrandie de `margin` pixels de chaque côté. */
  getView(viewport: Viewport, margin: number): ViewRect {
    const hw = viewport.width / (2 * this.zoom) + margin;
    const hh = viewport.height / (2 * this.zoom) + margin;
    return { x0: this.center.x - hw, y0: this.center.y - hh, x1: this.center.x + hw, y1: this.center.y + hh };
  }

  /** Pixel du canvas (CSS) -> espace écran-iso. */
  canvasToIso(px: number, py: number, viewport: Viewport): Vec2 {
    return {
      x: this.center.x + (px - viewport.width / 2) / this.zoom,
      y: this.center.y + (py - viewport.height / 2) / this.zoom,
    };
  }

  /** Espace écran-iso -> pixel du canvas (CSS). */
  isoToCanvas(ix: number, iy: number, viewport: Viewport): Vec2 {
    return {
      x: (ix - this.center.x) * this.zoom + viewport.width / 2,
      y: (iy - this.center.y) * this.zoom + viewport.height / 2,
    };
  }

  private clampCenter(): void {
    this.center.x = clamp(this.center.x, this.bounds.minX, this.bounds.maxX);
    this.center.y = clamp(this.center.y, this.bounds.minY, this.bounds.maxY);
  }
}
