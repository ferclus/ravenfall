import type { Atlas } from './atlas';

/**
 * Rendus 3D précalculés (Blender, voir art/blender/) : ils remplacent, image par image, les sprites
 * dessinés de l'atlas quand le fichier existe. Les tailles et les points d'ancrage sont ceux des
 * sprites dessinés : le moteur de rendu n'a donc rien à savoir de la 3D.
 *
 * Sans fichier, ou à la moindre erreur, le jeu garde ses sprites dessinés : rien ne dépend de ces images.
 */

interface RenderFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Dossier des rendus, relatif à index.html (copié depuis public/art/ à la construction). */
const BASE_URL = './art/';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image introuvable : ${url}`));
    img.src = url;
  });
}

/** Renvoie le nombre de sprites remplacés (0 si les rendus sont absents). Ne lève jamais d'erreur. */
export async function loadRenderedSprites(atlas: Atlas): Promise<number> {
  try {
    const res = await fetch(`${BASE_URL}renders.json`);
    if (!res.ok) return 0;
    const frames = (await res.json()) as Record<string, RenderFrame>;
    const img = await loadImage(`${BASE_URL}renders.png`);
    const ctx = atlas.canvas.getContext('2d');
    if (!ctx) return 0;

    let replaced = 0;
    for (const [name, src] of Object.entries(frames)) {
      const dst = atlas.frames[name];
      if (!dst || dst.w !== src.w || dst.h !== src.h) continue; // un cadre qui ne correspond pas est ignoré
      ctx.clearRect(dst.x, dst.y, dst.w, dst.h);
      ctx.drawImage(img, src.x, src.y, src.w, src.h, dst.x, dst.y, dst.w, dst.h);
      replaced++;
    }
    return replaced;
  } catch {
    return 0;
  }
}
