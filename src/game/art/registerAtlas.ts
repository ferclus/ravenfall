import type Phaser from 'phaser';
import type { Atlas } from './atlas';

/** Clé de la texture unique qui contient tous les sprites. */
export const ATLAS_KEY = 'ravenfall-atlas';

/** Enregistre l'atlas peint en Canvas 2D comme texture Phaser, avec une frame par sprite. */
export function registerAtlas(textures: Phaser.Textures.TextureManager, atlas: Atlas): void {
  if (textures.exists(ATLAS_KEY)) textures.remove(ATLAS_KEY);
  const texture = textures.addCanvas(ATLAS_KEY, atlas.canvas);
  if (!texture) throw new Error('Impossible de créer la texture des sprites.');
  for (const [name, f] of Object.entries(atlas.frames)) texture.add(name, 0, f.x, f.y, f.w, f.h);
}
