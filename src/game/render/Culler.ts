import type Phaser from 'phaser';

/** Rectangle en pixels « monde caméra » (espace isométrique projeté). */
export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Cullable {
  obj: Phaser.GameObjects.Image;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Masque les sprites statiques hors de l'écran.
 * L'arène compte plusieurs milliers de sprites : ne laisser Phaser traiter que ceux
 * qui sont visibles économise beaucoup de temps processeur sur les machines modestes.
 */
export class Culler {
  private readonly items: Cullable[] = [];

  add(obj: Phaser.GameObjects.Image, x0: number, y0: number, x1: number, y1: number): void {
    this.items.push({ obj, x0, y0, x1, y1 });
  }

  get count(): number {
    return this.items.length;
  }

  update(view: ViewRect): void {
    for (const it of this.items) {
      const visible = it.x1 >= view.x0 && it.x0 <= view.x1 && it.y1 >= view.y0 && it.y0 <= view.y1;
      if (it.obj.visible !== visible) it.obj.setVisible(visible);
    }
  }
}
