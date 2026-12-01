import Phaser from 'phaser';
import { ATLAS_KEY } from '../art/registerAtlas';

export const DEPTH_UI = 10_000_000;

/** Effets visuels éphémères : textes flottants, étincelles, ondes. Tout est détruit à la fin de l'animation. */
export class Effects {
  constructor(private readonly scene: Phaser.Scene) {}

  floatingText(x: number, y: number, text: string, color: string): void {
    const t = this.scene.add
      .text(x, y, text, {
        fontFamily: 'Georgia, "Times New Roman", serif',
        fontSize: '24px',
        fontStyle: 'bold',
        color,
        stroke: '#12060c',
        strokeThickness: 5,
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH_UI);
    this.scene.tweens.add({
      targets: t,
      y: y - 58,
      alpha: 0,
      duration: 850,
      ease: 'Cubic.easeOut',
      onComplete: () => t.destroy(),
    });
  }

  /** Gerbe d'étincelles lumineuses. */
  burst(x: number, y: number, tint: number, count = 10): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 26 + Math.random() * 46;
      const spark = this.scene.add
        .image(x, y, ATLAS_KEY, 'spark')
        .setDepth(DEPTH_UI - 1)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(tint)
        .setScale(0.5 + Math.random() * 0.7);
      this.scene.tweens.add({
        targets: spark,
        x: x + Math.cos(angle) * dist,
        y: y + Math.sin(angle) * dist * 0.6,
        alpha: 0,
        scale: 0,
        duration: 260 + Math.random() * 220,
        ease: 'Quad.easeOut',
        onComplete: () => spark.destroy(),
      });
    }
  }

  /** Onde elliptique posée au sol, qui grandit en s'estompant. */
  pulse(x: number, y: number, fromScale: number, toScale: number, tint = 0xffffff, duration = 420): void {
    const ring = this.scene.add
      .image(x, y, ATLAS_KEY, 'ring_fx')
      .setDepth(DEPTH_UI - 2)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(tint)
      .setScale(fromScale);
    this.scene.tweens.add({
      targets: ring,
      scale: toScale,
      alpha: 0,
      duration,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }
}
