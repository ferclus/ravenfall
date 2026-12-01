import Phaser from 'phaser';
import { clamp } from '../../core/math';
import type { Vec2 } from '../../core/math';

/**
 * Caméra libre.
 *  - Flèches ou bords de la fenêtre : déplacement.
 *  - Molette : zoom.
 *  - Espace (maintenu) : recentre sur le héros.
 *  - Y : verrouille / déverrouille le suivi du héros (en mode verrouillé, les déplacements manuels sont ignorés).
 */

const EDGE_PX = 18;
const PAN_SPEED = 1100; // pixels d'écran par seconde, à zoom 1
const ZOOM_MIN = 0.45;
const ZOOM_MAX = 1.25;
const ZOOM_START = 0.8;

export interface CameraBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export class CameraController {
  locked = false;

  private center: Vec2;
  private zoom = ZOOM_START;
  private targetZoom = ZOOM_START;
  private pointerInside = false;
  private readonly cursors: Phaser.Types.Input.Keyboard.CursorKeys;
  private readonly space: Phaser.Input.Keyboard.Key;
  private readonly yKey: Phaser.Input.Keyboard.Key;
  private readonly canvas: HTMLCanvasElement;

  private readonly onLeave = (): void => {
    this.pointerInside = false;
  };
  private readonly onMove = (): void => {
    this.pointerInside = true;
  };
  private readonly onWheel = (_p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number): void => {
    this.targetZoom = clamp(this.targetZoom * Math.exp(-dy * 0.0012), ZOOM_MIN, ZOOM_MAX);
  };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly bounds: CameraBounds,
    start: Vec2,
  ) {
    const keyboard = scene.input.keyboard;
    if (!keyboard) throw new Error('Clavier indisponible.');
    this.cursors = keyboard.createCursorKeys();
    this.space = keyboard.addKey('SPACE');
    this.yKey = keyboard.addKey('Y');
    this.center = { x: start.x, y: start.y };

    scene.input.on('wheel', this.onWheel);
    scene.input.on('pointermove', this.onMove);
    this.canvas = scene.game.canvas;
    this.canvas.addEventListener('mouseleave', this.onLeave);
    this.apply();
  }

  /** `hero` : position écran du héros suivi. */
  update(dtSec: number, hero: Vec2): void {
    if (Phaser.Input.Keyboard.JustDown(this.yKey)) this.locked = !this.locked;

    if (this.space.isDown) {
      this.center.x = hero.x;
      this.center.y = hero.y;
    } else if (this.locked) {
      const k = 1 - Math.exp(-dtSec * 10);
      this.center.x += (hero.x - this.center.x) * k;
      this.center.y += (hero.y - this.center.y) * k;
    } else {
      let dx = 0;
      let dy = 0;
      if (this.cursors.left.isDown) dx -= 1;
      if (this.cursors.right.isDown) dx += 1;
      if (this.cursors.up.isDown) dy -= 1;
      if (this.cursors.down.isDown) dy += 1;
      if (this.pointerInside) {
        const p = this.scene.input.activePointer;
        const { width, height } = this.scene.scale;
        if (p.x <= EDGE_PX) dx -= 1;
        else if (p.x >= width - EDGE_PX) dx += 1;
        if (p.y <= EDGE_PX) dy -= 1;
        else if (p.y >= height - EDGE_PX) dy += 1;
      }
      if (dx !== 0 || dy !== 0) {
        const n = Math.hypot(dx, dy);
        const step = (PAN_SPEED * dtSec) / this.zoom;
        this.center.x += (dx / n) * step;
        this.center.y += (dy / n) * step;
      }
    }

    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-dtSec * 12));
    this.center.x = clamp(this.center.x, this.bounds.minX, this.bounds.maxX);
    this.center.y = clamp(this.center.y, this.bounds.minY, this.bounds.maxY);
    this.apply();
  }

  /** Zone visible en pixels « monde caméra », agrandie de `margin` pixels de chaque côté. */
  getView(margin: number): { x0: number; y0: number; x1: number; y1: number } {
    const { width, height } = this.scene.scale;
    const hw = width / (2 * this.zoom) + margin;
    const hh = height / (2 * this.zoom) + margin;
    return { x0: this.center.x - hw, y0: this.center.y - hh, x1: this.center.x + hw, y1: this.center.y + hh };
  }

  destroy(): void {
    this.scene.input.off('wheel', this.onWheel);
    this.scene.input.off('pointermove', this.onMove);
    this.canvas.removeEventListener('mouseleave', this.onLeave);
  }

  private apply(): void {
    const cam = this.scene.cameras.main;
    cam.setZoom(this.zoom);
    cam.centerOn(this.center.x, this.center.y);
  }
}
