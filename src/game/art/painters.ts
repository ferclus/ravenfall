import { mulberry32 } from '../../core/math';

/**
 * Art procédural de RAVENFALL : chaque sprite est peint avec l'API Canvas 2D.
 * Aucun fichier image n'est nécessaire (pas de téléchargement, pas de licence à gérer).
 * Les fonctions ne dépendent que d'un contexte 2D : elles se testent donc dans un
 * navigateur sans Phaser, et pourront être remplacées par de vrais assets plus tard.
 *
 * Convention : chaque fonction peint dans son propre repère, le coin haut-gauche du sprite en (0, 0).
 */

export type Ctx = CanvasRenderingContext2D;

/** Losange de tuile avec 1 px de débord de chaque côté, pour éviter toute couture entre tuiles. */
export const GROUND_W = 130;
export const GROUND_H = 66;
/** Hauteur d'une falaise sous le bord du terrain. */
export const CLIFF_H = 56;

const HW = GROUND_W / 2;
const HH = GROUND_H / 2;

/** Point du losange en coordonnées de tuile (u, v) ∈ [0, 1]². */
const P = (u: number, v: number): [number, number] => [HW + (u - v) * HW, (u + v) * HH];

function diamondPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(...P(0, 0));
  ctx.lineTo(...P(1, 0));
  ctx.lineTo(...P(1, 1));
  ctx.lineTo(...P(0, 1));
  ctx.closePath();
}

function verticalGradient(ctx: Ctx, h: number, top: string, bottom: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

function speckle(ctx: Ctx, rnd: () => number, count: number, color: string, minR: number, maxR: number): void {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const [x, y] = P(rnd(), rnd());
    ctx.beginPath();
    ctx.arc(x, y, minR + rnd() * (maxR - minR), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Trace une ligne parallèle à un axe de la tuile (axe 0 : u constant, axe 1 : v constant). */
function seam(ctx: Ctx, axis: 0 | 1, t: number): void {
  ctx.beginPath();
  if (axis === 0) {
    ctx.moveTo(...P(t, 0));
    ctx.lineTo(...P(t, 1));
  } else {
    ctx.moveTo(...P(0, t));
    ctx.lineTo(...P(1, t));
  }
  ctx.stroke();
}

// ------------------------------------------------------------------ sol

export function paintLane(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(1000 + variant * 77);
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  ctx.fillStyle = verticalGradient(ctx, GROUND_H, '#4a5068', '#383d54');
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  // Dalles : joints sombres et liseré clair.
  for (let i = 0; i < 2; i++) {
    const a = 0.3 + rnd() * 0.4;
    ctx.strokeStyle = 'rgba(12,14,24,0.7)';
    ctx.lineWidth = 1.6;
    seam(ctx, 0, a);
    seam(ctx, 1, 0.3 + rnd() * 0.4);
    ctx.strokeStyle = 'rgba(150,160,190,0.12)';
    ctx.lineWidth = 1;
    seam(ctx, 0, a + 0.02);
  }
  speckle(ctx, rnd, 26, 'rgba(10,12,22,0.28)', 0.6, 1.5);
  speckle(ctx, rnd, 14, 'rgba(170,180,210,0.14)', 0.5, 1.2);
  // Fissure.
  ctx.strokeStyle = 'rgba(8,9,16,0.55)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  let u = 0.2 + rnd() * 0.5;
  let v = 0.2 + rnd() * 0.5;
  ctx.moveTo(...P(u, v));
  for (let i = 0; i < 4; i++) {
    u = Math.min(1, Math.max(0, u + (rnd() - 0.5) * 0.3));
    v = Math.min(1, Math.max(0, v + (rnd() - 0.5) * 0.3));
    ctx.lineTo(...P(u, v));
  }
  ctx.stroke();
  ctx.restore();
}

export function paintJungle(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(2000 + variant * 53);
  const tones = [
    ['#223a30', '#182b24'],
    ['#213629', '#172a21'],
    ['#1f3a33', '#16292a'],
    ['#25392a', '#1a2b21'],
  ];
  const [top, bottom] = tones[variant % tones.length];
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  ctx.fillStyle = verticalGradient(ctx, GROUND_H, top, bottom);
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  // Plaques de mousse.
  for (let i = 0; i < 3; i++) {
    const [x, y] = P(rnd(), rnd());
    ctx.fillStyle = 'rgba(60,110,80,0.16)';
    ctx.beginPath();
    ctx.ellipse(x, y, 10 + rnd() * 12, 4 + rnd() * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, rnd, 18, 'rgba(0,0,0,0.22)', 0.6, 1.6);
  // Brins d'herbe.
  ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    ctx.strokeStyle = rnd() > 0.7 ? 'rgba(120,170,120,0.45)' : 'rgba(70,120,85,0.5)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 3, y - 3 - rnd() * 4);
    ctx.stroke();
  }
  // Rares champignons lumineux : touche discrète d'identité sombre et féerique.
  if (variant === 1) {
    const [x, y] = P(0.35 + rnd() * 0.3, 0.35 + rnd() * 0.3);
    ctx.shadowColor = '#7a5bff';
    ctx.shadowBlur = 4;
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = '#9a86ff';
    ctx.beginPath();
    ctx.arc(x, y, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function paintRiver(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(3000 + variant * 41);
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  ctx.fillStyle = verticalGradient(ctx, GROUND_H, '#17506a', '#0f3347');
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    ctx.strokeStyle = `rgba(150,215,235,${0.16 + rnd() * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 7 + rnd() * 8, 2 + rnd() * 2, 0, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  }
  speckle(ctx, rnd, 6, 'rgba(210,245,255,0.35)', 0.5, 1.1);
  ctx.restore();
}

export function paintCamp(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(4000 + variant * 61);
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  ctx.fillStyle = verticalGradient(ctx, GROUND_H, '#4a382b', '#33261e');
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  speckle(ctx, rnd, 28, 'rgba(0,0,0,0.25)', 0.6, 1.8);
  speckle(ctx, rnd, 6, 'rgba(255,140,60,0.35)', 0.6, 1.4);
  // Cailloux.
  for (let i = 0; i < 3; i++) {
    const [x, y] = P(0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7);
    ctx.fillStyle = 'rgba(25,20,18,0.6)';
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 4 + rnd() * 3, 2 + rnd() * 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(120,100,86,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3.5 + rnd() * 2.5, 1.8 + rnd(), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function paintBase(ctx: Ctx, team: 'blue' | 'red', variant: number): void {
  const rnd = mulberry32((team === 'blue' ? 6000 : 7000) + variant * 29);
  const [top, bottom, glow] = team === 'blue' ? ['#2b3f66', '#1e2e4d', '#5aa9ff'] : ['#5e2b37', '#43202a', '#ff5a6e'];
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  ctx.fillStyle = verticalGradient(ctx, GROUND_H, top, bottom);
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  ctx.strokeStyle = 'rgba(10,10,20,0.55)';
  ctx.lineWidth = 1.4;
  seam(ctx, 0, 0.5);
  seam(ctx, 1, 0.5);
  speckle(ctx, rnd, 20, 'rgba(0,0,0,0.25)', 0.6, 1.5);
  // Gravure lumineuse en losange rentré.
  if (variant !== 2) {
    ctx.strokeStyle = glow;
    ctx.globalAlpha = variant === 0 ? 0.55 : 0.32;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.moveTo(...P(0.22, 0.22));
    ctx.lineTo(...P(0.78, 0.22));
    ctx.lineTo(...P(0.78, 0.78));
    ctx.lineTo(...P(0.22, 0.78));
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

/** Face de falaise sous le bord sud-est (`right`) ou sud-ouest (`left`) d'une tuile du bord du terrain. */
export function paintCliff(ctx: Ctx, side: 'right' | 'left', w: number, h: number): void {
  const o = 2;
  const pts: Array<[number, number]> =
    side === 'right'
      ? [[o, o + 32], [o + 64, o], [o + 64, o + CLIFF_H], [o, o + 32 + CLIFF_H]]
      : [[o, o], [o + 64, o + 32], [o + 64, o + 32 + CLIFF_H], [o, o + CLIFF_H]];
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (side === 'right') {
    g.addColorStop(0, '#262a3a');
    g.addColorStop(1, '#0b0c14');
  } else {
    g.addColorStop(0, '#1c1f2c');
    g.addColorStop(1, '#07080d');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Strates de roche.
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.2;
  for (let i = 1; i < 5; i++) {
    const dy = (CLIFF_H / 5) * i;
    ctx.beginPath();
    ctx.moveTo(0, pts[0][1] + dy);
    ctx.lineTo(w, pts[1][1] + dy);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------- décors

export const TREE_W = 120;
export const TREE_H = 170;
export const TREE_ORIGIN = { x: 60, y: 140 };

function groundShadow(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, alpha: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function paintTree(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(8000 + variant * 31);
  const cx = TREE_ORIGIN.x;
  const base = TREE_ORIGIN.y;
  groundShadow(ctx, cx, base, 42, 42 * 0.5, 0.5);

  if (variant % 2 === 0) {
    // Épicéa sombre : tronc + étages de branches.
    ctx.fillStyle = '#241a14';
    ctx.fillRect(cx - 5, base - 34, 10, 36);
    const tiers = 5;
    for (let t = 0; t < tiers; t++) {
      const w = 64 - t * 10 + rnd() * 4;
      const yBase = base - 26 - t * 22;
      const yTip = yBase - 36;
      ctx.fillStyle = '#10241c';
      ctx.beginPath();
      ctx.moveTo(cx, yTip);
      ctx.lineTo(cx + w / 2, yBase);
      ctx.lineTo(cx - w / 2, yBase);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(46,96,72,0.55)';
      ctx.beginPath();
      ctx.moveTo(cx, yTip);
      ctx.lineTo(cx - w / 2, yBase);
      ctx.lineTo(cx - w * 0.05, yBase);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    // Arbre tordu : tronc noueux + touffes de feuillage.
    const lean = (rnd() - 0.5) * 18;
    ctx.fillStyle = '#1d1512';
    ctx.beginPath();
    ctx.moveTo(cx - 9, base + 2);
    ctx.bezierCurveTo(cx - 6, base - 30, cx + lean - 8, base - 50, cx + lean - 4, base - 78);
    ctx.lineTo(cx + lean + 5, base - 78);
    ctx.bezierCurveTo(cx + lean + 6, base - 50, cx + 7, base - 30, cx + 10, base + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,100,90,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 5, base - 2);
    ctx.bezierCurveTo(cx - 3, base - 30, cx + lean - 6, base - 50, cx + lean - 3, base - 76);
    ctx.stroke();
    const blobs: Array<[number, number, number, number]> = [
      [cx + lean - 22, base - 88, 26, 20],
      [cx + lean + 20, base - 92, 24, 19],
      [cx + lean, base - 108, 30, 22],
      [cx + lean - 4, base - 80, 28, 18],
    ];
    for (const [bx, by, rx, ry] of blobs) {
      const g = ctx.createRadialGradient(bx - rx * 0.3, by - ry * 0.4, 2, bx, by, rx);
      g.addColorStop(0, '#2f6150');
      g.addColorStop(0.65, '#16342a');
      g.addColorStop(1, '#0c1d17');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Quelques feuilles cramoisies : clin d'œil à l'identité de RAVENFALL.
    ctx.fillStyle = 'rgba(170,50,78,0.75)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(cx + lean + (rnd() - 0.5) * 50, base - 92 - rnd() * 26, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export const ROCK_W = 120;
export const ROCK_H = 100;
export const ROCK_ORIGIN = { x: 60, y: 80 };

export function paintRock(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(9000 + variant * 47);
  const cx = ROCK_ORIGIN.x;
  const base = ROCK_ORIGIN.y;
  groundShadow(ctx, cx, base, 46, 23, 0.5);

  const count = 8;
  const height = 26 + rnd() * 14;
  const base_pts: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rnd() * 0.3;
    const r = 0.8 + rnd() * 0.3;
    base_pts.push([cx + Math.cos(a) * 40 * r, base + Math.sin(a) * 20 * r]);
  }
  const top_pts = base_pts.map(([x, y]) => [cx + (x - cx) * 0.78, y - height + (rnd() - 0.5) * 6] as [number, number]);

  // Flancs visibles (ceux qui font face au spectateur).
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const midY = (base_pts[i][1] + base_pts[j][1]) / 2;
    if (midY < base - 2) continue;
    const g = ctx.createLinearGradient(0, top_pts[i][1], 0, base_pts[i][1]);
    g.addColorStop(0, i % 2 ? '#3d4356' : '#474e63');
    g.addColorStop(1, '#171a25');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(...top_pts[i]);
    ctx.lineTo(...top_pts[j]);
    ctx.lineTo(...base_pts[j]);
    ctx.lineTo(...base_pts[i]);
    ctx.closePath();
    ctx.fill();
  }
  // Face supérieure.
  const g = ctx.createLinearGradient(cx - 30, base - height - 20, cx + 30, base - height + 20);
  g.addColorStop(0, '#7d86a0');
  g.addColorStop(1, '#4a5168');
  ctx.fillStyle = g;
  ctx.beginPath();
  top_pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,12,20,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Mousse.
  ctx.fillStyle = 'rgba(70,120,85,0.45)';
  ctx.beginPath();
  ctx.ellipse(cx - 6 + rnd() * 12, base - height + 2, 14, 5, 0, 0, Math.PI * 2);
  ctx.fill();
}

export const CORE_W = 400;
export const CORE_H = 410;
export const CORE_ORIGIN = { x: 200, y: 290 };

export function paintCore(ctx: Ctx, team: 'blue' | 'red'): void {
  const glow = team === 'blue' ? '#5aa9ff' : '#ff5a6e';
  const glowRgb = team === 'blue' ? '90,169,255' : '255,90,110';
  const cx = CORE_ORIGIN.x;
  const cy = CORE_ORIGIN.y;

  groundShadow(ctx, cx, cy, 190, 95, 0.45);
  // Plate-forme : deux losanges superposés pour l'épaisseur.
  const diamond = (y: number, rx: number, ry: number): void => {
    ctx.beginPath();
    ctx.moveTo(cx, y - ry);
    ctx.lineTo(cx + rx, y);
    ctx.lineTo(cx, y + ry);
    ctx.lineTo(cx - rx, y);
    ctx.closePath();
  };
  ctx.fillStyle = '#12141d';
  diamond(cy + 14, 176, 88);
  ctx.fill();
  const g = ctx.createLinearGradient(0, cy - 88, 0, cy + 88);
  g.addColorStop(0, '#454b62');
  g.addColorStop(1, '#2c3045');
  ctx.fillStyle = g;
  diamond(cy, 176, 88);
  ctx.fill();
  ctx.strokeStyle = glow;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 10;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 2;
  diamond(cy, 140, 70);
  ctx.stroke();
  ctx.globalAlpha = 0.45;
  diamond(cy, 100, 50);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // Obélisque.
  const faces: Array<[string, Array<[number, number]>]> = [
    ['#1a1c28', [[cx - 30, cy - 5], [cx, cy + 12], [cx, cy - 135], [cx - 24, cy - 145]]],
    ['#2a2d40', [[cx, cy + 12], [cx + 30, cy - 5], [cx + 24, cy - 145], [cx, cy - 135]]],
    ['#3a4056', [[cx - 24, cy - 145], [cx, cy - 158], [cx + 24, cy - 145], [cx, cy - 135]]],
  ];
  for (const [color, pts] of faces) {
    ctx.fillStyle = color;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = glow;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  ctx.lineWidth = 1.6;
  ctx.globalAlpha = 0.9;
  for (const yy of [-30, -62, -94, -122]) {
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + yy + 4);
    ctx.lineTo(cx, cy + yy + 14);
    ctx.lineTo(cx + 22, cy + yy + 4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // Cristal flottant et halo.
  const halo = ctx.createRadialGradient(cx, cy - 215, 4, cx, cy - 215, 80);
  halo.addColorStop(0, `rgba(${glowRgb},0.55)`);
  halo.addColorStop(1, `rgba(${glowRgb},0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy - 215, 80, 0, Math.PI * 2);
  ctx.fill();
  const cg = ctx.createLinearGradient(cx - 18, cy - 255, cx + 18, cy - 175);
  cg.addColorStop(0, '#ffffff');
  cg.addColorStop(0.35, glow);
  cg.addColorStop(1, team === 'blue' ? '#1c4a9a' : '#9a1c34');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 255);
  ctx.lineTo(cx + 19, cy - 213);
  ctx.lineTo(cx, cy - 172);
  ctx.lineTo(cx - 19, cy - 213);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------ entités

export const SHADOW_W = 80;
export const SHADOW_H = 40;

export function paintShadow(ctx: Ctx): void {
  groundShadow(ctx, SHADOW_W / 2, SHADOW_H / 2, 36, 18, 0.6);
}

export const RING_W = 140;
export const RING_H = 72;

export function paintRing(ctx: Ctx, color: string, width: number, blur: number): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  ctx.beginPath();
  ctx.ellipse(RING_W / 2, RING_H / 2, 60, 30, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export const HERO_W = 80;
export const HERO_H = 120;
export const HERO_ORIGIN = { x: 40, y: 108 };

export function paintHero(ctx: Ctx): void {
  const cx = 40;
  // Bâton, derrière la cape.
  ctx.strokeStyle = '#4a3a2c';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(62, 104);
  ctx.lineTo(66, 30);
  ctx.stroke();
  ctx.shadowColor = '#b050ff';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#c070ff';
  ctx.beginPath();
  ctx.moveTo(66, 16);
  ctx.lineTo(71, 27);
  ctx.lineTo(66, 38);
  ctx.lineTo(61, 27);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;

  // Cape.
  const cloak = ctx.createLinearGradient(0, 40, 0, 108);
  cloak.addColorStop(0, '#2d2442');
  cloak.addColorStop(1, '#100c1a');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(cx, 46);
  ctx.bezierCurveTo(27, 54, 19, 84, 13, 106);
  ctx.lineTo(21, 100);
  ctx.lineTo(29, 108);
  ctx.lineTo(37, 101);
  ctx.lineTo(45, 109);
  ctx.lineTo(53, 101);
  ctx.lineTo(61, 108);
  ctx.lineTo(67, 104);
  ctx.bezierCurveTo(61, 84, 53, 54, cx, 46);
  ctx.closePath();
  ctx.fill();
  // Doublure cramoisie sur le bord.
  ctx.strokeStyle = '#9a2440';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, 50);
  ctx.bezierCurveTo(51, 60, 58, 84, 64, 103);
  ctx.stroke();
  // Reflet de bord clair sur la gauche.
  ctx.strokeStyle = 'rgba(160,140,220,0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 2, 49);
  ctx.bezierCurveTo(29, 58, 21, 84, 16, 103);
  ctx.stroke();

  // Manteau de plumes sur les épaules.
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.translate(cx + side * (8 + i * 3.5), 50 + i * 4);
      ctx.rotate(side * (0.35 + i * 0.12));
      ctx.fillStyle = i % 2 ? '#0b0910' : '#15111f';
      ctx.beginPath();
      ctx.ellipse(0, 6, 3.6, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Capuche et visage d'ombre.
  ctx.fillStyle = '#17121f';
  ctx.beginPath();
  ctx.moveTo(27, 48);
  ctx.quadraticCurveTo(26, 22, cx, 14);
  ctx.quadraticCurveTo(54, 22, 53, 48);
  ctx.quadraticCurveTo(cx, 54, 27, 48);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#04030a';
  ctx.beginPath();
  ctx.ellipse(cx, 38, 9, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = '#ff3b5c';
  ctx.shadowBlur = 7;
  ctx.fillStyle = '#ff4d6d';
  ctx.beginPath();
  ctx.ellipse(36, 37, 2.2, 1.5, 0.2, 0, Math.PI * 2);
  ctx.ellipse(44, 37, 2.2, 1.5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

export const DUMMY_W = 70;
export const DUMMY_H = 110;
export const DUMMY_ORIGIN = { x: 35, y: 100 };

export function paintDummy(ctx: Ctx): void {
  const cx = 35;
  ctx.fillStyle = '#241b14';
  ctx.beginPath();
  ctx.ellipse(cx, 98, 22, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  // Poteau et traverse.
  const wood = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
  wood.addColorStop(0, '#6a4a30');
  wood.addColorStop(1, '#3c281a');
  ctx.fillStyle = wood;
  ctx.fillRect(cx - 4, 40, 8, 58);
  ctx.fillRect(10, 52, 50, 7);
  // Paille aux extrémités des bras.
  ctx.strokeStyle = '#c9a860';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(10, 55);
    ctx.lineTo(3 + i, 49 + i * 3);
    ctx.moveTo(60, 55);
    ctx.lineTo(67 - i, 49 + i * 3);
    ctx.stroke();
  }
  // Torse de toile avec cible.
  const burlap = ctx.createLinearGradient(cx - 18, 0, cx + 18, 0);
  burlap.addColorStop(0, '#b7966a');
  burlap.addColorStop(1, '#8a6e48');
  ctx.fillStyle = burlap;
  ctx.beginPath();
  ctx.ellipse(cx, 68, 17, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  const rings: Array<[number, string]> = [[13, '#8a1f2a'], [9, '#e8dcc0'], [5, '#8a1f2a'], [2, '#e8dcc0']];
  for (const [r, c] of rings) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(cx, 66, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Tête de toile.
  ctx.fillStyle = '#b79a68';
  ctx.beginPath();
  ctx.arc(cx, 34, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 5, 30);
  ctx.lineTo(cx - 1, 34);
  ctx.moveTo(cx - 1, 30);
  ctx.lineTo(cx - 5, 34);
  ctx.moveTo(cx + 1, 30);
  ctx.lineTo(cx + 5, 34);
  ctx.moveTo(cx + 5, 30);
  ctx.lineTo(cx + 1, 34);
  ctx.stroke();
}

export const BOLT_W = 160;
export const BOLT_H = 44;
export const BOLT_ORIGIN = { x: 126, y: 22 };

/** « Trait de corbeau » : comète d'ombre violette à traîne de plumes, pointe à droite. */
export function paintBolt(ctx: Ctx): void {
  const cy = BOLT_H / 2;
  const tail = ctx.createLinearGradient(8, 0, BOLT_ORIGIN.x, 0);
  tail.addColorStop(0, 'rgba(120,40,200,0)');
  tail.addColorStop(0.7, 'rgba(150,60,230,0.55)');
  tail.addColorStop(1, 'rgba(210,130,255,0.95)');
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.moveTo(BOLT_ORIGIN.x, cy);
  ctx.quadraticCurveTo(80, cy - 13, 8, cy - 2);
  ctx.lineTo(8, cy + 2);
  ctx.quadraticCurveTo(80, cy + 13, BOLT_ORIGIN.x, cy);
  ctx.closePath();
  ctx.fill();
  // Plumes de la traîne.
  ctx.strokeStyle = 'rgba(230,200,255,0.5)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    const x = 40 + i * 17;
    const spread = 4 + i * 1.2;
    ctx.beginPath();
    ctx.moveTo(x, cy);
    ctx.lineTo(x - 16, cy - spread);
    ctx.moveTo(x, cy);
    ctx.lineTo(x - 16, cy + spread);
    ctx.stroke();
  }
  const head = ctx.createRadialGradient(BOLT_ORIGIN.x, cy, 1, BOLT_ORIGIN.x, cy, 26);
  head.addColorStop(0, 'rgba(255,255,255,1)');
  head.addColorStop(0.25, 'rgba(230,160,255,0.95)');
  head.addColorStop(0.6, 'rgba(160,60,230,0.4)');
  head.addColorStop(1, 'rgba(120,30,200,0)');
  ctx.fillStyle = head;
  ctx.beginPath();
  ctx.arc(BOLT_ORIGIN.x, cy, 26, 0, Math.PI * 2);
  ctx.fill();
}

export const SPARK_SIZE = 32;

export function paintSpark(ctx: Ctx): void {
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SPARK_SIZE, SPARK_SIZE);
}
