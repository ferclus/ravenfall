import type { Atlas } from './atlas';

/**
 * Sprites rendus en 3D (Blender, voir art/blender) : cœurs, arbres, rochers, héros, mannequin.
 *
 * Le jeu peint toujours son atlas lui-même (art procédural, voir painters.ts) : cet atlas reste le
 * plan B si les images ne se chargent pas. Ici on superpose les rendus 3D aux sprites qui portent le
 * même nom, à la même taille et au même point d'ancrage. Le sol, les falaises et les effets restent
 * procéduraux.
 */

/** Chemins relatifs à la page (les fichiers viennent de public/sprites/). */
const SHEET_URL = './sprites/atlas.png';
const MANIFEST_URL = './sprites/atlas.json';

/** Au-delà de ce délai, on joue avec l'art procédural plutôt que d'attendre une image qui ne vient pas. */
const LOAD_TIMEOUT_MS = 5000;

interface SheetFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

function isSheetFrame(v: unknown): v is SheetFrame {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as Record<string, unknown>;
  return ['x', 'y', 'w', 'h'].every((k) => typeof f[k] === 'number' && Number.isFinite(f[k]));
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image introuvable : ${url}`));
    img.src = url;
  });
}

async function loadSheet(): Promise<{ image: HTMLImageElement; frames: Record<string, unknown> }> {
  const [image, response] = await Promise.all([loadImage(SHEET_URL), fetch(MANIFEST_URL)]);
  if (!response.ok) throw new Error(`manifeste introuvable : ${MANIFEST_URL} (${response.status})`);
  const frames: unknown = await response.json();
  if (typeof frames !== 'object' || frames === null) throw new Error('manifeste illisible');
  return { image, frames: frames as Record<string, unknown> };
}

/**
 * Remplace dans l'atlas les sprites procéduraux par leur version 3D. Ne lève jamais d'erreur : en cas
 * de problème (fichier absent, délai dépassé, taille différente), l'art procédural reste en place.
 * Renvoie le nombre de sprites remplacés.
 */
export async function applyRenderedSprites(atlas: Atlas, timeoutMs = LOAD_TIMEOUT_MS): Promise<number> {
  let abandoned = false;
  let timer = 0;
  const timeout = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => {
      abandoned = true;
      resolve(null);
    }, timeoutMs);
  });

  try {
    const sheet = await Promise.race([loadSheet(), timeout]);
    if (!sheet || abandoned) {
      console.warn('[RAVENFALL] Sprites 3D trop longs à charger : art procédural conservé.');
      return 0;
    }

    const ctx = atlas.canvas.getContext('2d');
    if (!ctx) return 0;
    let replaced = 0;
    for (const [name, src] of Object.entries(sheet.frames)) {
      const dest = atlas.frames[name];
      if (!dest || !isSheetFrame(src)) continue;
      if (src.w !== dest.w || src.h !== dest.h) {
        console.warn(`[RAVENFALL] Sprite 3D « ${name} » ignoré : ${src.w}×${src.h} au lieu de ${dest.w}×${dest.h}.`);
        continue;
      }
      ctx.clearRect(dest.x, dest.y, dest.w, dest.h);
      ctx.drawImage(sheet.image, src.x, src.y, src.w, src.h, dest.x, dest.y, dest.w, dest.h);
      replaced++;
    }
    return replaced;
  } catch (e) {
    console.warn('[RAVENFALL] Sprites 3D indisponibles : art procédural conservé.', e);
    return 0;
  } finally {
    window.clearTimeout(timer);
  }
}
