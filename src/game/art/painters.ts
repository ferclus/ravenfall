import { mulberry32 } from '../../core/math';

/**
 * Art procédural de RAVENFALL : chaque sprite est peint avec l'API Canvas 2D.
 * Aucun fichier image n'est nécessaire (pas de téléchargement, pas de licence à gérer).
 * Les fonctions ne dépendent que d'un contexte 2D : elles se testent donc dans un
 * navigateur sans Phaser, et pourront être remplacées par de vrais assets plus tard.
 *
 * Convention : chaque fonction peint dans son propre repère, le coin haut-gauche du sprite en (0, 0).
 *
 * Éclairage commun à tous les sprites : la lumière vient du haut-gauche de l'écran. Les surfaces
 * tournées vers elles sont plus claires, celles tournées vers le bas-droite plus sombres, et une
 * fine lumière de bord souligne les silhouettes sombres pour qu'elles restent lisibles.
 */

export type Ctx = CanvasRenderingContext2D;

/** Losange de tuile avec 1 px de débord de chaque côté, pour éviter toute couture entre tuiles. */
export const GROUND_W = 130;
export const GROUND_H = 66;
/** Hauteur d'une falaise sous le bord du terrain. */
export const CLIFF_H = 56;

const HW = GROUND_W / 2;
const HH = GROUND_H / 2;

type Pt = [number, number];

/** Point du losange en coordonnées de tuile (u, v) ∈ [0, 1]². */
const P = (u: number, v: number): Pt => [HW + (u - v) * HW, (u + v) * HH];

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Couleur HSL avec transparence : pratique pour faire varier légèrement le ton d'un sprite à l'autre. */
const hsl = (h: number, s: number, l: number, a = 1): string => `hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a})`;

function diamondPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(...P(0, 0));
  ctx.lineTo(...P(1, 0));
  ctx.lineTo(...P(1, 1));
  ctx.lineTo(...P(0, 1));
  ctx.closePath();
}

function line(ctx: Ctx, a: Pt, b: Pt): void {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.stroke();
}

function speckle(ctx: Ctx, rnd: () => number, count: number, color: string, minR: number, maxR: number): void {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const [x, y] = P(0.04 + rnd() * 0.92, 0.04 + rnd() * 0.92);
    ctx.beginPath();
    ctx.arc(x, y, minR + rnd() * (maxR - minR), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Taches douces et aplaties (perspective iso) : donnent du relief au sol sans motif répétitif. */
function blotches(ctx: Ctx, rnd: () => number, count: number, rgb: string, alpha: number, rMin: number, rMax: number): void {
  for (let i = 0; i < count; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    const r = rMin + rnd() * (rMax - rMin);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.55);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(${rgb},${alpha})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Joint entre deux pierres : trait sombre et liseré clair juste à côté (axe 0 : u constant, axe 1 : v constant). */
function joint(ctx: Ctx, axis: 0 | 1, t: number): void {
  const seg = (s: number): [Pt, Pt] => (axis === 0 ? [P(s, 0), P(s, 1)] : [P(0, s), P(1, s)]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(6,8,16,0.62)';
  line(ctx, ...seg(t));
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(190,200,235,0.1)';
  line(ctx, ...seg(t + 0.025));
}

/** Contour de la tuile : la moitié intérieure du trait reste visible (clip), l'autre moitié est celle du voisin. */
function edgeJoints(ctx: Ctx, color: string): void {
  diamondPath(ctx);
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** Biseau : arêtes tournées vers la lumière plus claires, arêtes opposées plus sombres. */
function bevel(ctx: Ctx, light: string, mid: string, dark: string): void {
  const d = 0.04;
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = light;
  line(ctx, P(d, 0), P(d, 1));
  ctx.strokeStyle = mid;
  line(ctx, P(0, d), P(1, d));
  ctx.strokeStyle = dark;
  line(ctx, P(1 - d, 0), P(1 - d, 1));
  line(ctx, P(0, 1 - d), P(1, 1 - d));
}

/** Fissure dans la pierre, avec un reflet clair décalé. */
function crack(ctx: Ctx, rnd: () => number, alpha: number): void {
  let u = 0.2 + rnd() * 0.6;
  let v = 0.2 + rnd() * 0.6;
  const pts: Pt[] = [P(u, v)];
  for (let i = 0; i < 4; i++) {
    u = clamp01(u + (rnd() - 0.5) * 0.34);
    v = clamp01(v + (rnd() - 0.5) * 0.34);
    pts.push(P(u, v));
  }
  const trace = (dx: number, dy: number): void => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x + dx, y + dy) : ctx.lineTo(x + dx, y + dy)));
    ctx.stroke();
  };
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = `rgba(160,170,200,${alpha * 0.3})`;
  trace(0.8, 1);
  ctx.strokeStyle = `rgba(6,8,14,${alpha})`;
  trace(0, 0);
}

/** Petite touffe d'herbe : quelques brins courbés, de verts légèrement différents. */
function tuft(ctx: Ctx, x: number, y: number, rnd: () => number, hue: number): void {
  const blades = 3 + Math.floor(rnd() * 3);
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  for (let i = 0; i < blades; i++) {
    const dx = (i - (blades - 1) / 2) * 1.8;
    const h = 4 + rnd() * 5;
    const bend = (rnd() - 0.5) * 4;
    ctx.strokeStyle = hsl(hue + rnd() * 20 - 10, 42, 30 + rnd() * 22, 0.75);
    ctx.beginPath();
    ctx.moveTo(x + dx, y);
    ctx.quadraticCurveTo(x + dx + bend * 0.4, y - h * 0.6, x + dx + bend, y - h);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

/** Champignon lumineux : touche d'identité féerique et sombre, discrète. */
function glowShroom(ctx: Ctx, x: number, y: number, s: number, color: string): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 6 * s;
  ctx.strokeStyle = 'rgba(205,195,235,0.8)';
  ctx.lineWidth = 0.9 * s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 3 * s);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y - 3.4 * s, 2.5 * s, 1.6 * s, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ sol

/** Voie : dallage de pierre usé, dalle pleine ou coupée en deux ou quatre selon la variante. */
export function paintLane(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(1000 + variant * 77);
  const hue = 224 + rnd() * 10;
  const lum = 28 + ((variant * 5) % 7) * 0.9 + rnd() * 1.5;
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  // Dalle légèrement bombée : plus claire côté lumière.
  const g = ctx.createLinearGradient(HW * 0.3, HH * 0.15, HW * 1.7, HH * 1.85);
  g.addColorStop(0, hsl(hue, 15, lum + 4));
  g.addColorStop(1, hsl(hue, 17, lum - 4));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  blotches(ctx, rnd, 3, '130,140,180', 0.08, 14, 26);
  blotches(ctx, rnd, 3, '5,6,14', 0.14, 12, 24);

  const pattern = variant % 3;
  if (pattern === 1) joint(ctx, rnd() > 0.5 ? 0 : 1, 0.35 + rnd() * 0.3);
  else if (pattern === 2) {
    joint(ctx, 0, 0.38 + rnd() * 0.24);
    joint(ctx, 1, 0.38 + rnd() * 0.24);
  }

  speckle(ctx, rnd, 34, 'rgba(8,10,20,0.3)', 0.5, 1.4);
  speckle(ctx, rnd, 18, 'rgba(190,200,230,0.16)', 0.4, 1.1);
  if (variant % 2 === 1) crack(ctx, rnd, 0.6);
  if (variant >= 5) {
    // Mousse qui gagne les pierres les plus anciennes.
    blotches(ctx, rnd, 2, '70,125,88', 0.22, 9, 16);
    for (let i = 0; i < 3; i++) {
      const [x, y] = P(0.12 + rnd() * 0.76, 0.12 + rnd() * 0.76);
      tuft(ctx, x, y, rnd, 140);
    }
  }
  edgeJoints(ctx, 'rgba(6,8,16,0.5)');
  bevel(ctx, 'rgba(205,215,245,0.2)', 'rgba(170,180,215,0.08)', 'rgba(4,5,12,0.35)');
  ctx.restore();
}

/** Jungle : sol de sous-bois, mousse, feuilles mortes et touffes d'herbe. Aucun motif géométrique. */
export function paintJungle(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(2000 + variant * 53);
  const tones: Array<[number, number, number]> = [
    [152, 27, 17],
    [146, 26, 15.5],
    [165, 24, 15],
    [138, 22, 16.5],
    [158, 30, 14],
    [128, 20, 15.5],
  ];
  const [hue, sat, lum] = tones[variant % tones.length];
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  const g = ctx.createLinearGradient(HW * 0.3, HH * 0.1, HW * 1.7, HH * 1.9);
  g.addColorStop(0, hsl(hue, sat, lum + 2.5));
  g.addColorStop(1, hsl(hue, sat, lum - 2.5));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  blotches(ctx, rnd, 4, '70,125,90', 0.13, 12, 24);
  blotches(ctx, rnd, 3, '0,0,0', 0.24, 12, 22);
  blotches(ctx, rnd, 1, '110,80,50', 0.1, 10, 18);
  speckle(ctx, rnd, 20, 'rgba(0,0,0,0.22)', 0.6, 1.6);

  // Feuilles mortes : ocre, cramoisi et vert-de-gris.
  const litter = ['rgba(150,95,62,0.5)', 'rgba(125,60,72,0.45)', 'rgba(70,125,105,0.45)'];
  for (let i = 0; i < 10; i++) {
    const [x, y] = P(0.08 + rnd() * 0.84, 0.08 + rnd() * 0.84);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rnd() * Math.PI);
    ctx.fillStyle = litter[i % litter.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, 2.2 + rnd() * 1.6, 0.9 + rnd() * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < 7; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    tuft(ctx, x, y, rnd, 142);
  }
  // Cailloux moussus.
  for (let i = 0; i < 2; i++) {
    const [x, y] = P(0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7);
    ctx.fillStyle = 'rgba(8,12,12,0.45)';
    ctx.beginPath();
    ctx.ellipse(x + 0.8, y + 1.2, 3.4, 1.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(115,130,125,0.55)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Champignons lumineux : une tuile sur trois environ.
  if (variant === 1 || variant === 4) {
    const [x, y] = P(0.3 + rnd() * 0.35, 0.3 + rnd() * 0.35);
    glowShroom(ctx, x, y, 1.2, '#a58bff');
    glowShroom(ctx, x + 4.5, y + 1.5, 0.8, '#7fd6ff');
    glowShroom(ctx, x - 3.5, y + 1, 0.7, '#a58bff');
  }
  // Lucioles : petites lueurs chaudes.
  if (variant === 3) {
    ctx.shadowColor = '#ffe9a0';
    ctx.shadowBlur = 5;
    ctx.fillStyle = 'rgba(255,240,180,0.85)';
    for (let i = 0; i < 2; i++) {
      const [x, y] = P(0.25 + rnd() * 0.5, 0.25 + rnd() * 0.5);
      ctx.beginPath();
      ctx.arc(x, y - 6, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Rivière : eau profonde, caustiques lumineuses et scintillements. */
export function paintRiver(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(3000 + variant * 41);
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  const g = ctx.createLinearGradient(HW * 0.3, HH * 0.1, HW * 1.7, HH * 1.9);
  g.addColorStop(0, hsl(197 + rnd() * 6, 66, 24));
  g.addColorStop(1, hsl(203 + rnd() * 6, 70, 15));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  blotches(ctx, rnd, 4, '90,190,215', 0.12, 12, 24);
  blotches(ctx, rnd, 3, '3,24,38', 0.22, 12, 24);

  // Caustiques : fines ondulations claires.
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    const w = 7 + rnd() * 10;
    ctx.strokeStyle = `rgba(150,230,245,${0.1 + rnd() * 0.18})`;
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.bezierCurveTo(x - w / 2, y - 2.5, x + w / 2, y + 2.5, x + w, y);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  // Reflets du ciel et éclats.
  speckle(ctx, rnd, 7, 'rgba(215,248,255,0.4)', 0.4, 1.1);
  ctx.strokeStyle = 'rgba(220,250,255,0.35)';
  for (let i = 0; i < 2; i++) {
    const [x, y] = P(0.2 + rnd() * 0.6, 0.2 + rnd() * 0.6);
    line(ctx, [x - 2, y], [x + 2, y]);
    line(ctx, [x, y - 1.2], [x, y + 1.2]);
  }
  ctx.restore();
}

/** Camp de monstres de la jungle : terre battue, braises et ossements. */
export function paintCamp(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(4000 + variant * 61);
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  const g = ctx.createLinearGradient(HW * 0.3, HH * 0.1, HW * 1.7, HH * 1.9);
  g.addColorStop(0, hsl(27, 30, 25));
  g.addColorStop(1, hsl(22, 30, 17));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  blotches(ctx, rnd, 4, '120,85,55', 0.14, 12, 24);
  blotches(ctx, rnd, 4, '0,0,0', 0.2, 10, 20);
  speckle(ctx, rnd, 30, 'rgba(0,0,0,0.25)', 0.6, 1.8);

  if (variant === 0) {
    // Cercle rituel à demi effacé, dessiné au sol en perspective.
    ctx.shadowColor = 'rgba(255,120,50,0.9)';
    ctx.shadowBlur = 4;
    ctx.strokeStyle = 'rgba(255,130,60,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(HW, HH, 24, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(HW, HH, 13, 6.5, 0, 0.4, Math.PI * 1.7);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // Braises.
  ctx.shadowColor = '#ff8a3c';
  ctx.shadowBlur = 4;
  speckle(ctx, rnd, 7, 'rgba(255,150,70,0.55)', 0.5, 1.2);
  ctx.shadowBlur = 0;
  // Cailloux.
  for (let i = 0; i < 3; i++) {
    const [x, y] = P(0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7);
    ctx.fillStyle = 'rgba(20,15,13,0.55)';
    ctx.beginPath();
    ctx.ellipse(x + 0.8, y + 1.5, 4 + rnd() * 3, 2 + rnd() * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(130,108,92,0.6)';
    ctx.beginPath();
    ctx.ellipse(x, y, 3.5 + rnd() * 2.5, 1.8 + rnd(), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(200,180,160,0.25)';
    ctx.beginPath();
    ctx.ellipse(x - 1, y - 0.6, 1.8, 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Herbe sèche et ossements.
  for (let i = 0; i < 5; i++) {
    const [x, y] = P(0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
    tuft(ctx, x, y, rnd, 45);
  }
  if (variant !== 1) {
    ctx.strokeStyle = 'rgba(225,215,190,0.55)';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    const [x, y] = P(0.3 + rnd() * 0.4, 0.3 + rnd() * 0.4);
    line(ctx, [x - 4, y], [x + 3, y - 1.5]);
    line(ctx, [x - 1, y + 2], [x + 4, y + 1]);
    ctx.lineCap = 'butt';
  }
  ctx.restore();
}

/**
 * Sol de base. Seule une tuile sur six porte une gravure lumineuse forte et une sur six un filet
 * discret : le reste est de la pierre teintée aux couleurs de l'équipe, ce qui évite l'effet de quadrillage.
 */
export function paintBase(ctx: Ctx, team: 'blue' | 'red', variant: number): void {
  const rnd = mulberry32((team === 'blue' ? 6000 : 7000) + variant * 29);
  const hue = team === 'blue' ? 220 : 348;
  const sat = team === 'blue' ? 32 : 28;
  const lum = (team === 'blue' ? 26 : 25) + ((variant * 3) % 5) * 0.8;
  const glow = team === 'blue' ? '#5aa9ff' : '#ff5a6e';
  const glowRgb = team === 'blue' ? '90,169,255' : '255,90,110';
  ctx.save();
  diamondPath(ctx);
  ctx.clip();
  const g = ctx.createLinearGradient(HW * 0.3, HH * 0.15, HW * 1.7, HH * 1.85);
  g.addColorStop(0, hsl(hue, sat, lum + 4));
  g.addColorStop(1, hsl(hue, sat + 3, lum - 4));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GROUND_W, GROUND_H);
  blotches(ctx, rnd, 3, glowRgb, 0.06, 14, 26);
  blotches(ctx, rnd, 3, '4,5,12', 0.15, 12, 24);

  const pattern = variant % 3;
  if (pattern === 1) joint(ctx, rnd() > 0.5 ? 0 : 1, 0.4 + rnd() * 0.2);
  else if (pattern === 2) {
    joint(ctx, 0, 0.42 + rnd() * 0.16);
    joint(ctx, 1, 0.42 + rnd() * 0.16);
  }
  speckle(ctx, rnd, 30, 'rgba(0,0,0,0.26)', 0.5, 1.4);
  speckle(ctx, rnd, 14, `rgba(${glowRgb},0.14)`, 0.4, 1);
  if (variant === 3) crack(ctx, rnd, 0.55);

  if (variant === 0) {
    // Gravure lumineuse : losange rentré et petit losange central.
    ctx.strokeStyle = glow;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(...P(0.2, 0.2));
    ctx.lineTo(...P(0.8, 0.2));
    ctx.lineTo(...P(0.8, 0.8));
    ctx.lineTo(...P(0.2, 0.8));
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = 1.1;
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.moveTo(...P(0.5, 0.36));
    ctx.lineTo(...P(0.64, 0.5));
    ctx.lineTo(...P(0.5, 0.64));
    ctx.lineTo(...P(0.36, 0.5));
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  } else if (variant === 1) {
    // Filet d'énergie qui traverse la dalle.
    ctx.strokeStyle = glow;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 4;
    line(ctx, P(0.5, 0.06), P(0.5, 0.94));
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }
  edgeJoints(ctx, 'rgba(4,5,12,0.5)');
  bevel(ctx, `rgba(${glowRgb},0.22)`, `rgba(${glowRgb},0.1)`, 'rgba(3,4,10,0.38)');
  ctx.restore();
}

/** Face de falaise sous le bord sud-est (`right`) ou sud-ouest (`left`) d'une tuile du bord du terrain. */
export function paintCliff(ctx: Ctx, side: 'right' | 'left', w: number, h: number): void {
  const rnd = mulberry32(side === 'right' ? 5151 : 5252);
  const o = 2;
  const pts: Pt[] =
    side === 'right'
      ? [[o, o + 32], [o + 64, o], [o + 64, o + CLIFF_H], [o, o + 32 + CLIFF_H]]
      : [[o, o], [o + 64, o + 32], [o + 64, o + 32 + CLIFF_H], [o, o + CLIFF_H]];
  const yAt = (t: number): number => pts[0][1] + (pts[1][1] - pts[0][1]) * t;
  ctx.save();
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.clip();
  const g = ctx.createLinearGradient(0, 0, 0, h);
  if (side === 'right') {
    g.addColorStop(0, '#2c3144');
    g.addColorStop(0.6, '#161926');
    g.addColorStop(1, '#07080e');
  } else {
    g.addColorStop(0, '#20243a');
    g.addColorStop(0.6, '#101320');
    g.addColorStop(1, '#05060b');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Strates de roche irrégulières.
  for (let i = 1; i < 6; i++) {
    const dy = (CLIFF_H / 6) * i;
    ctx.strokeStyle = `rgba(0,0,0,${0.3 + rnd() * 0.2})`;
    ctx.lineWidth = 1 + rnd() * 0.8;
    ctx.beginPath();
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const x = o + 64 * t;
      const y = yAt(t) + dy + (rnd() - 0.5) * 3;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(170,180,215,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(o, yAt(0) + dy + 1.5);
    ctx.lineTo(o + 64, yAt(1) + dy + 1.5);
    ctx.stroke();
  }
  // Fissures verticales.
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const t = 0.15 + rnd() * 0.7;
    const x = o + 64 * t;
    const y0 = yAt(t) + rnd() * 10;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + (rnd() - 0.5) * 4, y0 + 10 + rnd() * 16);
    ctx.stroke();
  }
  // Lèvre claire en haut de la falaise et mousse qui retombe.
  ctx.strokeStyle = side === 'right' ? 'rgba(190,200,235,0.2)' : 'rgba(190,200,235,0.13)';
  ctx.lineWidth = 1.5;
  line(ctx, [pts[0][0], pts[0][1] + 1], [pts[1][0], pts[1][1] + 1]);
  ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const t = rnd();
    const x = o + 64 * t;
    const y = yAt(t) + 1;
    ctx.strokeStyle = `rgba(70,125,88,${0.3 + rnd() * 0.25})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rnd() - 0.5) * 2, y + 3 + rnd() * 8);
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

/** Étage de branches d'épicéa : les extrémités des branches pendent en festons. */
function spruceTier(ctx: Ctx, cx: number, yTip: number, yBase: number, w: number, rnd: () => number): void {
  const bites = 5;
  ctx.beginPath();
  ctx.moveTo(cx, yTip);
  ctx.lineTo(cx + w / 2, yBase - 3);
  for (let k = 1; k < bites; k++) {
    const x = cx + w / 2 - (w * k) / bites;
    const y = yBase + (k % 2 === 1 ? 3 + rnd() * 2 : -1 - rnd() * 1.5);
    ctx.lineTo(x, y);
  }
  ctx.lineTo(cx - w / 2, yBase - 3);
  ctx.closePath();
}

function paintSpruce(ctx: Ctx, rnd: () => number): void {
  const cx = TREE_ORIGIN.x;
  const base = TREE_ORIGIN.y;
  // Tronc écorcé, évasé à la base.
  const trunk = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
  trunk.addColorStop(0, '#4a382b');
  trunk.addColorStop(0.5, '#2a1e17');
  trunk.addColorStop(1, '#120c09');
  ctx.fillStyle = trunk;
  ctx.beginPath();
  ctx.moveTo(cx - 11, base + 3);
  ctx.quadraticCurveTo(cx - 6, base - 6, cx - 4.5, base - 36);
  ctx.lineTo(cx + 4.5, base - 36);
  ctx.quadraticCurveTo(cx + 6, base - 6, cx + 11, base + 3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const x = cx - 3 + i * 2;
    ctx.beginPath();
    ctx.moveTo(x, base + 1);
    ctx.lineTo(x + (rnd() - 0.5) * 2, base - 30 - rnd() * 4);
    ctx.stroke();
  }

  const tiers = 6;
  for (let t = 0; t < tiers; t++) {
    const w = 68 - t * 9.5 + rnd() * 4;
    const yBase = base - 20 - t * 17;
    const yTip = yBase - 32;
    // L'étage du dessus fait de l'ombre à celui du dessous.
    groundShadow(ctx, cx, yBase + 4, w * 0.5, 5, 0.4);
    const g = ctx.createLinearGradient(0, yTip, 0, yBase + 5);
    g.addColorStop(0, '#183d30');
    g.addColorStop(1, '#0a1a13');
    ctx.fillStyle = g;
    spruceTier(ctx, cx, yTip, yBase, w, rnd);
    ctx.fill();
    // Flanc gauche éclairé.
    const lit = ctx.createLinearGradient(cx - w / 2, 0, cx + w * 0.1, 0);
    lit.addColorStop(0, 'rgba(100,180,140,0.5)');
    lit.addColorStop(1, 'rgba(100,180,140,0)');
    ctx.fillStyle = lit;
    ctx.beginPath();
    ctx.moveTo(cx, yTip);
    ctx.lineTo(cx - w / 2, yBase - 3);
    ctx.lineTo(cx - w * 0.05, yBase);
    ctx.closePath();
    ctx.fill();
    // Flanc droit dans l'ombre.
    const shade = ctx.createLinearGradient(cx, 0, cx + w / 2, 0);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.moveTo(cx, yTip);
    ctx.lineTo(cx + w / 2, yBase - 3);
    ctx.lineTo(cx, yBase + 2);
    ctx.closePath();
    ctx.fill();
    // Aiguilles : petits traits clairs côté lumière.
    ctx.strokeStyle = 'rgba(155,220,180,0.32)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      const f = 0.15 + rnd() * 0.75;
      const x = cx - (w / 2) * f;
      const y = yTip + (yBase - 3 - yTip) * f;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 5 + rnd() * 5, y + 2 + rnd() * 2);
      ctx.stroke();
    }
  }
  // Spores lumineuses qui flottent entre les branches.
  ctx.shadowColor = '#b080ff';
  ctx.shadowBlur = 5;
  ctx.fillStyle = 'rgba(195,155,255,0.85)';
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(cx + (rnd() - 0.5) * 52, base - 30 - rnd() * 70, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
}

/** Masse de feuillage : base sombre, puis feuilles éclairées par le haut-gauche. */
function leafCluster(ctx: Ctx, rnd: () => number, bx: number, by: number, rx: number, ry: number, count: number): void {
  const g = ctx.createRadialGradient(bx - rx * 0.3, by - ry * 0.4, 2, bx, by, rx);
  g.addColorStop(0, '#254f40');
  g.addColorStop(0.7, '#122c23');
  g.addColorStop(1, '#0a1913');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd());
    const x = bx + Math.cos(a) * rx * 0.9 * d;
    const y = by + Math.sin(a) * ry * 0.9 * d;
    const lit = clamp01(0.5 - ((x - bx) / rx) * 0.45 - ((y - by) / ry) * 0.45 + (rnd() - 0.5) * 0.3);
    ctx.fillStyle = hsl(150 + lit * 12, 38 + lit * 10, 14 + lit * 26, 0.9);
    ctx.beginPath();
    ctx.ellipse(x, y, 3.2 + rnd() * 3, 2.4 + rnd() * 2.2, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintTwisted(ctx: Ctx, rnd: () => number): void {
  const cx = TREE_ORIGIN.x;
  const base = TREE_ORIGIN.y;
  const lean = (rnd() - 0.5) * 18;

  // Racines qui s'étalent sur le sol.
  ctx.fillStyle = '#1d1512';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + s * 6, base - 6);
    ctx.quadraticCurveTo(cx + s * 16, base - 2, cx + s * 26, base + 5);
    ctx.quadraticCurveTo(cx + s * 14, base + 3, cx + s * 4, base + 1);
    ctx.closePath();
    ctx.fill();
  }
  // Tronc noueux, plus clair côté lumière.
  const trunk = ctx.createLinearGradient(cx - 10, 0, cx + 12, 0);
  trunk.addColorStop(0, '#46362c');
  trunk.addColorStop(0.5, '#211713');
  trunk.addColorStop(1, '#0e0908');
  ctx.fillStyle = trunk;
  ctx.beginPath();
  ctx.moveTo(cx - 9, base + 2);
  ctx.bezierCurveTo(cx - 6, base - 30, cx + lean - 8, base - 50, cx + lean - 4, base - 78);
  ctx.lineTo(cx + lean + 5, base - 78);
  ctx.bezierCurveTo(cx + lean + 6, base - 50, cx + 7, base - 30, cx + 10, base + 2);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    const o = -4 + i * 4;
    ctx.strokeStyle = i === 0 ? 'rgba(150,125,110,0.3)' : 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.moveTo(cx + o * 0.8, base - 2);
    ctx.bezierCurveTo(cx + o * 0.6, base - 30, cx + lean + o * 0.5 - 4, base - 50, cx + lean + o * 0.4, base - 76);
    ctx.stroke();
  }
  // Branches qui portent le feuillage.
  ctx.strokeStyle = '#1d1512';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (const [dx, dy] of [[-22, -88], [20, -90]]) {
    ctx.beginPath();
    ctx.moveTo(cx + lean, base - 72);
    ctx.quadraticCurveTo(cx + lean + dx * 0.3, base - 84, cx + lean + dx, base + dy);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  // Feuillage, de l'arrière vers l'avant.
  const clumps: Array<[number, number, number, number, number]> = [
    [cx + lean - 22, base - 88, 26, 20, 16],
    [cx + lean + 20, base - 92, 24, 19, 15],
    [cx + lean, base - 108, 30, 22, 20],
    [cx + lean - 4, base - 80, 28, 18, 16],
  ];
  for (const [bx, by, rx, ry, n] of clumps) leafCluster(ctx, rnd, bx, by, rx, ry, n);

  // Quelques feuilles cramoisies : clin d'œil à l'identité de RAVENFALL.
  ctx.fillStyle = 'rgba(180,55,85,0.8)';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.ellipse(cx + lean + (rnd() - 0.5) * 54, base - 90 - rnd() * 26, 2.2, 1.5, rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Mousse qui pend sous le feuillage.
  ctx.lineWidth = 1;
  for (let i = 0; i < 9; i++) {
    const x = cx + lean + (rnd() - 0.5) * 60;
    const y = base - 72 - rnd() * 8;
    ctx.strokeStyle = `rgba(150,190,150,${0.25 + rnd() * 0.25})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rnd() - 0.5) * 3, y + 5, x + (rnd() - 0.5) * 4, y + 8 + rnd() * 8);
    ctx.stroke();
  }
}

export function paintTree(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(8000 + variant * 31);
  groundShadow(ctx, TREE_ORIGIN.x, TREE_ORIGIN.y, 44, 22, 0.55);
  if (variant % 2 === 0) paintSpruce(ctx, rnd);
  else paintTwisted(ctx, rnd);
}

export const ROCK_W = 120;
export const ROCK_H = 100;
export const ROCK_ORIGIN = { x: 60, y: 80 };

/** Grappe de cristaux qui poussent au pied d'un rocher. */
function crystalCluster(ctx: Ctx, x: number, y: number, color: string, rnd: () => number): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  for (let i = 0; i < 3; i++) {
    const cx = x + (i - 1) * 6 + (rnd() - 0.5) * 3;
    const h = 12 + rnd() * 12 - Math.abs(i - 1) * 3;
    const w = 3.2 + rnd() * 1.6;
    const g = ctx.createLinearGradient(cx - w, y - h, cx + w, y);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.4, color);
    g.addColorStop(1, 'rgba(20,20,60,0.9)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, y - h);
    ctx.lineTo(cx + w, y - h * 0.55);
    ctx.lineTo(cx + w * 0.8, y);
    ctx.lineTo(cx - w * 0.8, y);
    ctx.lineTo(cx - w, y - h * 0.55);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

interface Boulder {
  cx: number;
  base: number;
  /** Échelle du bloc (1 = bloc principal). */
  s: number;
  sides: number;
  moss: boolean;
}

/** Un bloc rocheux à facettes : flancs éclairés par le haut-gauche, dessus irrégulier, mousse et fissures. */
function boulder(ctx: Ctx, rnd: () => number, o: Boulder): void {
  const { cx, base, s, sides: count } = o;
  const height = (22 + rnd() * 18) * s;
  const basePts: Pt[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rnd() * 0.35;
    const r = 0.78 + rnd() * 0.34;
    basePts.push([cx + Math.cos(a) * 40 * s * r, base + Math.sin(a) * 20 * s * r]);
  }
  // Le dessus rétrécit de façon irrégulière : un bloc penché, pas un cylindre.
  const topPts = basePts.map(([x, y]): Pt => {
    const taper = 0.5 + rnd() * 0.32;
    return [cx + (x - cx) * taper, base + (y - base) * taper - height * (0.8 + rnd() * 0.4)];
  });

  // Lumière du haut-gauche : 1 = pleinement éclairé, 0 = dans l'ombre.
  const lightAt = (nx: number, ny: number): number => clamp01(0.55 + 0.55 * ((nx * -0.78 + ny * -0.62) / (Math.hypot(nx, ny) || 1)));

  // Flancs visibles (ceux qui font face au spectateur), éclairés selon leur orientation.
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const midX = (basePts[i][0] + basePts[j][0]) / 2;
    const midY = (basePts[i][1] + basePts[j][1]) / 2;
    if (midY < base - 2 * s) continue;
    const lum = 12 + lightAt(midX - cx, (midY - base) * 2) * 30 + (rnd() - 0.5) * 5;
    const g = ctx.createLinearGradient(0, Math.min(topPts[i][1], topPts[j][1]), 0, Math.max(basePts[i][1], basePts[j][1]));
    g.addColorStop(0, hsl(228, 15, lum + 9));
    g.addColorStop(1, hsl(232, 22, lum - 8));
    ctx.fillStyle = g;
    ctx.strokeStyle = g;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(...topPts[i]);
    ctx.lineTo(...topPts[j]);
    ctx.lineTo(...basePts[j]);
    ctx.lineTo(...basePts[i]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fissure en zigzag sur certains flancs.
    if (rnd() > 0.45) {
      const t = 0.25 + rnd() * 0.5;
      const x0 = topPts[i][0] + (topPts[j][0] - topPts[i][0]) * t;
      const y0 = topPts[i][1] + (topPts[j][1] - topPts[i][1]) * t;
      const x1 = basePts[i][0] + (basePts[j][0] - basePts[i][0]) * t;
      const y1 = basePts[i][1] + (basePts[j][1] - basePts[i][1]) * t;
      ctx.strokeStyle = 'rgba(5,6,12,0.5)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + 2);
      ctx.lineTo((x0 + x1) / 2 + (rnd() - 0.5) * 6, (y0 + y1) / 2 - 4);
      ctx.lineTo((x0 + x1) / 2 + (rnd() - 0.5) * 6, (y0 + y1) / 2 + 3);
      ctx.lineTo(x1, y1 - 3 * rnd());
      ctx.stroke();
    }
  }
  // Arêtes verticales sombres entre les flancs.
  ctx.strokeStyle = 'rgba(5,6,12,0.38)';
  ctx.lineWidth = 1;
  for (let i = 0; i < count; i++) {
    if (basePts[i][1] >= base - 2 * s) line(ctx, topPts[i], basePts[i]);
  }

  // Face supérieure en facettes : éventail depuis un point décentré, sans traits de séparation.
  const tcx = topPts.reduce((sum, p) => sum + p[0], 0) / count + (rnd() - 0.5) * 6 * s;
  const tcy = topPts.reduce((sum, p) => sum + p[1], 0) / count + (rnd() - 0.5) * 3 * s - 2 * s;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const mx = (topPts[i][0] + topPts[j][0]) / 2 - tcx;
    const my = ((topPts[i][1] + topPts[j][1]) / 2 - tcy) * 2;
    const c = hsl(228, 13, 31 + lightAt(mx, my) * 26 + (rnd() - 0.5) * 9);
    ctx.fillStyle = c;
    ctx.strokeStyle = c;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(tcx, tcy);
    ctx.lineTo(...topPts[i]);
    ctx.lineTo(...topPts[j]);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Lumière de bord sur les arêtes du dessus tournées vers la lumière, ombre sur les autres.
  ctx.lineWidth = 1.3;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    const mx = (topPts[i][0] + topPts[j][0]) / 2 - tcx;
    const my = ((topPts[i][1] + topPts[j][1]) / 2 - tcy) * 2;
    const l = lightAt(mx, my);
    if (l > 0.8) {
      ctx.strokeStyle = 'rgba(228,233,252,0.45)';
      line(ctx, topPts[i], topPts[j]);
    } else if (l < 0.3) {
      ctx.strokeStyle = 'rgba(5,6,12,0.4)';
      line(ctx, topPts[i], topPts[j]);
    }
  }

  if (o.moss) {
    // Mousse sur le dessus, qui retombe en quelques mèches.
    const mossX = tcx + (rnd() - 0.5) * 10 * s;
    ctx.fillStyle = 'rgba(70,125,88,0.5)';
    ctx.beginPath();
    ctx.ellipse(mossX, tcy + 1, 13 * s, 4.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(125,180,125,0.3)';
    ctx.beginPath();
    ctx.ellipse(mossX - 3 * s, tcy - 0.5, 7 * s, 2.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.2;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      if ((basePts[i][1] + basePts[j][1]) / 2 < base - 2 * s || rnd() > 0.5) continue;
      const t = 0.2 + rnd() * 0.6;
      const x = topPts[i][0] + (topPts[j][0] - topPts[i][0]) * t;
      const y = topPts[i][1] + (topPts[j][1] - topPts[i][1]) * t;
      ctx.strokeStyle = `rgba(80,140,95,${0.45 + rnd() * 0.3})`;
      line(ctx, [x, y], [x + (rnd() - 0.5) * 2, y + 4 + rnd() * 7]);
    }
  }
}

export function paintRock(ctx: Ctx, variant: number): void {
  const rnd = mulberry32(9000 + variant * 47);
  const cx = ROCK_ORIGIN.x;
  const base = ROCK_ORIGIN.y;
  groundShadow(ctx, cx, base, 48, 24, 0.5);

  // Blocs compagnons posés derrière : ils cassent la silhouette de « borne ».
  if (variant % 3 === 0) boulder(ctx, rnd, { cx: cx - 30, base: base - 6, s: 0.46, sides: 6, moss: false });
  else if (variant % 3 === 2) boulder(ctx, rnd, { cx: cx + 31, base: base - 5, s: 0.5, sides: 6, moss: false });
  boulder(ctx, rnd, { cx: variant % 3 === 0 ? cx + 6 : variant % 3 === 2 ? cx - 6 : cx, base, s: 1, sides: 7 + (variant % 3), moss: true });
  // Un petit caillou devant, côté lumière.
  if (variant % 2 === 1) boulder(ctx, rnd, { cx: cx - 30, base: base + 9, s: 0.3, sides: 6, moss: false });

  if (variant === 1) crystalCluster(ctx, cx + 28, base + 7, '#7fe8ff', rnd);
  else if (variant === 4) crystalCluster(ctx, cx - 27, base + 7, '#c08bff', rnd);
}

export const CORE_W = 400;
export const CORE_H = 410;
export const CORE_ORIGIN = { x: 200, y: 290 };

export function paintCore(ctx: Ctx, team: 'blue' | 'red'): void {
  const blue = team === 'blue';
  const glow = blue ? '#5aa9ff' : '#ff5a6e';
  const glowRgb = blue ? '90,169,255' : '255,90,110';
  const deep = blue ? '#1c4a9a' : '#9a1c34';
  const mid = blue ? '#2f6fd0' : '#d03a52';
  const pale = blue ? '#d9ecff' : '#ffd5dc';
  const cx = CORE_ORIGIN.x;
  const cy = CORE_ORIGIN.y;
  const rnd = mulberry32(blue ? 12000 : 13000);
  const RX = 176;
  const RY = 88;
  const T = 18;

  groundShadow(ctx, cx, cy + 8, 196, 98, 0.5);

  // Flancs de la plate-forme : blocs de pierre, avec un filet lumineux à mi-hauteur.
  const sideL = ctx.createLinearGradient(0, cy, 0, cy + RY + T);
  sideL.addColorStop(0, '#2d3248');
  sideL.addColorStop(1, '#0d0f18');
  ctx.fillStyle = sideL;
  ctx.beginPath();
  ctx.moveTo(cx - RX, cy);
  ctx.lineTo(cx, cy + RY);
  ctx.lineTo(cx, cy + RY + T);
  ctx.lineTo(cx - RX, cy + T);
  ctx.closePath();
  ctx.fill();
  const sideR = ctx.createLinearGradient(0, cy, 0, cy + RY + T);
  sideR.addColorStop(0, '#1d2030');
  sideR.addColorStop(1, '#08090f');
  ctx.fillStyle = sideR;
  ctx.beginPath();
  ctx.moveTo(cx, cy + RY);
  ctx.lineTo(cx + RX, cy);
  ctx.lineTo(cx + RX, cy + T);
  ctx.lineTo(cx, cy + RY + T);
  ctx.closePath();
  ctx.fill();
  const yLeft = (x: number): number => cy + (x - (cx - RX)) * (RY / RX);
  const yRight = (x: number): number => cy + RY - (x - cx) * (RY / RX);
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  for (let k = 1; k < 6; k++) {
    const xl = cx - RX + (RX * k) / 6;
    line(ctx, [xl, yLeft(xl)], [xl, yLeft(xl) + T]);
    const xr = cx + (RX * k) / 6;
    line(ctx, [xr, yRight(xr)], [xr, yRight(xr) + T]);
  }
  ctx.strokeStyle = glow;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 6;
  ctx.globalAlpha = 0.4;
  ctx.lineWidth = 1.4;
  line(ctx, [cx - RX, cy + T * 0.55], [cx, cy + RY + T * 0.55]);
  line(ctx, [cx, cy + RY + T * 0.55], [cx + RX, cy + T * 0.55]);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // Dessus de la plate-forme : dalles, usure et biseau.
  const iso = (u: number, v: number): Pt => [cx + (u - v) * RX, cy - RY + (u + v) * RY];
  const top = ctx.createLinearGradient(cx - RX * 0.5, cy - RY * 0.6, cx + RX * 0.5, cy + RY * 0.6);
  top.addColorStop(0, '#525972');
  top.addColorStop(1, '#2b3045');
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...iso(0, 0));
  ctx.lineTo(...iso(1, 0));
  ctx.lineTo(...iso(1, 1));
  ctx.lineTo(...iso(0, 1));
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = top;
  ctx.fillRect(cx - RX, cy - RY, RX * 2, RY * 2);
  for (let i = 0; i < 9; i++) {
    const [x, y] = iso(0.08 + rnd() * 0.84, 0.08 + rnd() * 0.84);
    const r = 22 + rnd() * 30;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.5);
    const bg = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    const dark = i % 2 === 0;
    bg.addColorStop(0, dark ? 'rgba(4,5,12,0.2)' : 'rgba(170,180,220,0.1)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let k = 1; k < 8; k++) {
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    line(ctx, iso(k / 8, 0), iso(k / 8, 1));
    line(ctx, iso(0, k / 8), iso(1, k / 8));
    ctx.strokeStyle = 'rgba(200,210,240,0.06)';
    line(ctx, [iso(k / 8, 0)[0] + 1, iso(k / 8, 0)[1]], [iso(k / 8, 1)[0] + 1, iso(k / 8, 1)[1]]);
  }
  ctx.strokeStyle = 'rgba(215,225,250,0.32)';
  ctx.lineWidth = 2.4;
  line(ctx, iso(0, 0), iso(0, 1));
  ctx.strokeStyle = 'rgba(200,210,240,0.16)';
  line(ctx, iso(0, 0), iso(1, 0));
  ctx.restore();

  // Chenal d'énergie entre les deux anneaux, puis anneaux gravés lumineux.
  const diamond = (y: number, rx: number, ry: number): void => {
    ctx.moveTo(cx, y - ry);
    ctx.lineTo(cx + rx, y);
    ctx.lineTo(cx, y + ry);
    ctx.lineTo(cx - rx, y);
    ctx.closePath();
  };
  ctx.fillStyle = `rgba(${glowRgb},0.1)`;
  ctx.beginPath();
  diamond(cy, 140, 70);
  diamond(cy, 100, 50);
  ctx.fill('evenodd');
  ctx.strokeStyle = glow;
  ctx.shadowColor = glow;
  ctx.shadowBlur = 10;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2;
  ctx.beginPath();
  diamond(cy, 140, 70);
  ctx.stroke();
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  diamond(cy, 100, 50);
  ctx.stroke();
  // Glyphes gravés sur l'anneau intérieur.
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const ex = Math.cos(a);
    const ey = Math.sin(a);
    const k = 1 / (Math.abs(ex) / 120 + Math.abs(ey) / 60);
    const x = cx + ex * k;
    const y = cy + ey * k;
    line(ctx, [x, y], [x - ex * 8, y - ey * 4]);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  // Lueur au pied de l'obélisque.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, 0.5);
  const floor = ctx.createRadialGradient(0, 0, 4, 0, 0, 90);
  floor.addColorStop(0, `rgba(${glowRgb},0.4)`);
  floor.addColorStop(1, `rgba(${glowRgb},0)`);
  ctx.fillStyle = floor;
  ctx.beginPath();
  ctx.arc(0, 0, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Petite dalle à étages : gradin large puis socle.
  const slab = (x: number, y: number, rx: number, ry: number, t: number, topC: string, leftC: string, rightC: string): void => {
    ctx.fillStyle = leftC;
    ctx.beginPath();
    ctx.moveTo(x - rx, y);
    ctx.lineTo(x, y + ry);
    ctx.lineTo(x, y + ry + t);
    ctx.lineTo(x - rx, y + t);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rightC;
    ctx.beginPath();
    ctx.moveTo(x, y + ry);
    ctx.lineTo(x + rx, y);
    ctx.lineTo(x + rx, y + t);
    ctx.lineTo(x, y + ry + t);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = topC;
    ctx.beginPath();
    diamond(y, rx, ry);
    ctx.fill();
    ctx.strokeStyle = 'rgba(215,225,250,0.28)';
    ctx.lineWidth = 1.2;
    line(ctx, [x - rx, y], [x, y - ry]);
  };
  // `diamond` centre le losange sur cx : ces deux dalles sont donc centrées sur l'obélisque.
  slab(cx, cy + 2, 78, 39, 7, '#3f4560', '#262a3c', '#161926');
  slab(cx, cy - 6, 54, 27, 9, '#4a5270', '#2d3248', '#1b1e2d');

  // Pylônes à braise sur l'anneau : un à gauche et un à droite (derrière l'obélisque).
  const pylon = (x: number, y: number): void => {
    groundShadow(ctx, x, y + 2, 15, 7, 0.45);
    const pg = ctx.createLinearGradient(x - 7, 0, x + 7, 0);
    pg.addColorStop(0, '#454b64');
    pg.addColorStop(1, '#161926');
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.moveTo(x - 7, y);
    ctx.lineTo(x - 5, y - 30);
    ctx.lineTo(x + 5, y - 30);
    ctx.lineTo(x + 7, y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#242941';
    ctx.beginPath();
    ctx.ellipse(x, y - 31, 8.5, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const lamp = ctx.createRadialGradient(x, y - 40, 1, x, y - 38, 18);
    lamp.addColorStop(0, `rgba(${glowRgb},0.55)`);
    lamp.addColorStop(1, `rgba(${glowRgb},0)`);
    ctx.fillStyle = lamp;
    ctx.beginPath();
    ctx.arc(x, y - 38, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = glow;
    ctx.shadowBlur = 12;
    ctx.fillStyle = pale;
    ctx.beginPath();
    ctx.moveTo(x, y - 50);
    ctx.quadraticCurveTo(x + 6, y - 39, x, y - 32);
    ctx.quadraticCurveTo(x - 6, y - 39, x, y - 50);
    ctx.fill();
    ctx.shadowBlur = 0;
  };
  pylon(cx - 140, cy + 6);
  pylon(cx + 140, cy + 6);

  // Obélisque : faces éclairées par la gauche, arêtes vives, bandes de runes.
  const left = ctx.createLinearGradient(0, cy - 150, 0, cy + 12);
  left.addColorStop(0, '#363c58');
  left.addColorStop(1, '#141729');
  const right = ctx.createLinearGradient(0, cy - 150, 0, cy + 12);
  right.addColorStop(0, '#222638');
  right.addColorStop(1, '#0a0c16');
  const faces: Array<[string | CanvasGradient, Pt[]]> = [
    [left, [[cx - 30, cy - 5], [cx, cy + 12], [cx, cy - 135], [cx - 24, cy - 145]]],
    [right, [[cx, cy + 12], [cx + 30, cy - 5], [cx + 24, cy - 145], [cx, cy - 135]]],
    ['#4b5370', [[cx - 24, cy - 145], [cx, cy - 158], [cx + 24, cy - 145], [cx, cy - 135]]],
  ];
  for (const [fill, pts] of faces) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = 'rgba(225,232,255,0.34)';
  line(ctx, [cx, cy + 12], [cx, cy - 135]);
  ctx.strokeStyle = 'rgba(210,222,255,0.3)';
  line(ctx, [cx - 30, cy - 5], [cx - 24, cy - 145]);
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  line(ctx, [cx + 30, cy - 5], [cx + 24, cy - 145]);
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
  // Petits glyphes losanges gravés entre les bandes.
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1.1;
  for (const yy of [-46, -78, -108]) {
    for (const sx of [-1, 1]) {
      const gx = cx + sx * 12;
      const gy = cy + yy + 9;
      ctx.beginPath();
      ctx.moveTo(gx, gy - 4);
      ctx.lineTo(gx + 3, gy);
      ctx.lineTo(gx, gy + 4);
      ctx.lineTo(gx - 3, gy);
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // Cristal flottant : halo, quatre facettes, éclats en orbite et reflet en croix.
  const hy = cy - 213;
  const halo = ctx.createRadialGradient(cx, hy, 4, cx, hy, 70);
  halo.addColorStop(0, `rgba(${glowRgb},0.6)`);
  halo.addColorStop(1, `rgba(${glowRgb},0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, hy, 70, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(${glowRgb},0.5)`;
  ctx.fillRect(cx - 1.5, cy - 170, 3, 14);
  const [t0, r0, b0, l0, c0]: Pt[] = [[cx, cy - 255], [cx + 19, hy], [cx, cy - 172], [cx - 19, hy], [cx + 2, hy + 2]];
  ctx.shadowColor = glow;
  ctx.shadowBlur = 16;
  const facets: Array<[string, Pt, Pt]> = [
    [pale, t0, l0],
    [glow, t0, r0],
    [deep, r0, b0],
    [mid, l0, b0],
  ];
  for (const [color, a, b] of facets) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(...c0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(...t0);
  ctx.lineTo(...r0);
  ctx.lineTo(...b0);
  ctx.lineTo(...l0);
  ctx.closePath();
  ctx.stroke();
  const flare = ctx.createLinearGradient(cx - 46, 0, cx + 46, 0);
  flare.addColorStop(0, 'rgba(255,255,255,0)');
  flare.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  flare.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = flare;
  ctx.fillRect(cx - 46, hy - 0.6, 92, 1.2);
  ctx.shadowColor = glow;
  ctx.shadowBlur = 8;
  ctx.fillStyle = pale;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.6;
    const ox = cx + Math.cos(a) * (42 + (i % 2) * 8);
    const oy = hy + Math.sin(a) * (18 + (i % 2) * 5);
    const s = 3.2 + (i % 2) * 1.4;
    ctx.beginPath();
    ctx.moveTo(ox, oy - s * 1.5);
    ctx.lineTo(ox + s, oy);
    ctx.lineTo(ox, oy + s * 1.5);
    ctx.lineTo(ox - s, oy);
    ctx.closePath();
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // Pylône de devant, par-dessus l'obélisque dans l'ordre de profondeur.
  pylon(cx, cy + 74);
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
  // Bâton, derrière la cape : fût de bois, deux anneaux, plumes de corbeau accrochées.
  const staffX = (y: number): number => 62 + (104 - y) * (4 / 74);
  const shaft = ctx.createLinearGradient(61, 0, 68, 0);
  shaft.addColorStop(0, '#76603f');
  shaft.addColorStop(1, '#2e2218');
  ctx.strokeStyle = shaft;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  line(ctx, [62, 104], [66, 30]);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = '#9d8fb0';
  ctx.lineWidth = 1.2;
  for (const y of [46, 64]) line(ctx, [staffX(y) - 2.6, y], [staffX(y) + 2.6, y]);
  ctx.fillStyle = '#0d0a14';
  for (const [dx, y, rot] of [[-1.5, 48, 0.25], [2.5, 50, -0.2]]) {
    ctx.save();
    ctx.translate(staffX(y) + dx, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.ellipse(0, 4, 1.4, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  // Cristal du bâton : quatre facettes et lueur violette.
  ctx.shadowColor = '#b050ff';
  ctx.shadowBlur = 12;
  const staffFacets: Array<[string, Pt, Pt]> = [
    ['#f0d4ff', [66, 16], [61, 27]],
    ['#c878ff', [66, 16], [71, 27]],
    ['#7a2fc0', [71, 27], [66, 38]],
    ['#9a4ee6', [61, 27], [66, 38]],
  ];
  for (const [color, a, b] of staffFacets) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(66.5, 27);
    ctx.closePath();
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  // Cape : dégradé vertical, puis lumière à gauche et ombre à droite, plis et ourlet.
  const cloakPath = (): void => {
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
  };
  ctx.save();
  cloakPath();
  ctx.clip();
  const cloak = ctx.createLinearGradient(0, 40, 0, 108);
  cloak.addColorStop(0, '#32284a');
  cloak.addColorStop(1, '#100c1a');
  ctx.fillStyle = cloak;
  ctx.fillRect(0, 40, HERO_W, 72);
  const lightSide = ctx.createLinearGradient(14, 0, 52, 0);
  lightSide.addColorStop(0, 'rgba(135,110,205,0.34)');
  lightSide.addColorStop(0.55, 'rgba(135,110,205,0)');
  ctx.fillStyle = lightSide;
  ctx.fillRect(0, 40, HERO_W, 72);
  const shadeSide = ctx.createLinearGradient(40, 0, 66, 0);
  shadeSide.addColorStop(0, 'rgba(0,0,0,0)');
  shadeSide.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = shadeSide;
  ctx.fillRect(0, 40, HERO_W, 72);
  const folds: Array<[number, number, number]> = [[31, 25, 22], [38, 36, 34], [47, 52, 56], [54, 61, 66]];
  for (const [x0, x1, x2] of folds) {
    ctx.strokeStyle = 'rgba(0,0,0,0.38)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x0, 58);
    ctx.quadraticCurveTo(x1, 82, x2, 104);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(160,140,225,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 - 1.5, 58);
    ctx.quadraticCurveTo(x1 - 1.5, 82, x2 - 1.5, 104);
    ctx.stroke();
  }
  ctx.restore();
  // Ourlet cramoisi.
  ctx.strokeStyle = 'rgba(154,36,64,0.85)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(21, 100);
  ctx.lineTo(29, 108);
  ctx.lineTo(37, 101);
  ctx.lineTo(45, 109);
  ctx.lineTo(53, 101);
  ctx.lineTo(61, 108);
  ctx.lineTo(67, 104);
  ctx.stroke();
  // Doublure cramoisie sur le bord.
  ctx.strokeStyle = '#9a2440';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, 50);
  ctx.bezierCurveTo(51, 60, 58, 84, 64, 103);
  ctx.stroke();
  // Reflet de bord clair sur la gauche.
  ctx.strokeStyle = 'rgba(165,145,230,0.45)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - 2, 49);
  ctx.bezierCurveTo(29, 58, 21, 84, 16, 103);
  ctx.stroke();

  // Manteau de plumes sur les épaules : reflets irisés, plus clairs à gauche.
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.translate(cx + side * (8 + i * 3.5), 50 + i * 4);
      ctx.rotate(side * (0.35 + i * 0.12));
      const dark = side < 0 ? (i % 2 ? '#14101f' : '#201a30') : i % 2 ? '#08060d' : '#100c18';
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(0, 6, 3.6, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = side < 0 ? 'rgba(165,135,235,0.4)' : 'rgba(120,100,190,0.2)';
      ctx.lineWidth = 0.9;
      line(ctx, [0, -3], [0, 15]);
      ctx.restore();
    }
  }

  // Manche droite, main qui tient le bâton.
  ctx.fillStyle = '#1b1529';
  ctx.beginPath();
  ctx.moveTo(53, 51);
  ctx.quadraticCurveTo(65, 56, 65, 75);
  ctx.lineTo(60, 77);
  ctx.quadraticCurveTo(59, 63, 50, 57);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,140,225,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(54, 52);
  ctx.quadraticCurveTo(64, 57, 64, 74);
  ctx.stroke();
  ctx.fillStyle = '#0e0b16';
  ctx.beginPath();
  ctx.ellipse(62.5, 77, 4.4, 2.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#9a2440';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(62.5, 76, 4, 2, 0, 0, Math.PI);
  ctx.stroke();
  ctx.fillStyle = '#34283f';
  ctx.beginPath();
  ctx.arc(63.5, 79, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Capuche : tissu profond, bord éclairé à gauche, visage d'ombre et yeux braise.
  const hood = ctx.createRadialGradient(33, 26, 2, cx, 36, 24);
  hood.addColorStop(0, '#2c2342');
  hood.addColorStop(1, '#120d1b');
  ctx.fillStyle = hood;
  ctx.beginPath();
  ctx.moveTo(27, 48);
  ctx.quadraticCurveTo(26, 22, cx, 14);
  ctx.quadraticCurveTo(54, 22, 53, 48);
  ctx.quadraticCurveTo(cx, 54, 27, 48);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(175,155,240,0.5)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(27.5, 47);
  ctx.quadraticCurveTo(26.5, 23, cx - 1, 15);
  ctx.stroke();
  ctx.fillStyle = '#04030a';
  ctx.beginPath();
  ctx.ellipse(cx, 38, 9, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = '#ff3b5c';
  ctx.shadowBlur = 9;
  ctx.fillStyle = 'rgba(255,77,109,0.28)';
  ctx.beginPath();
  ctx.ellipse(36, 37, 4.6, 3.2, 0.2, 0, Math.PI * 2);
  ctx.ellipse(44, 37, 4.6, 3.2, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ff4d6d';
  ctx.beginPath();
  ctx.ellipse(36, 37, 2.2, 1.5, 0.2, 0, Math.PI * 2);
  ctx.ellipse(44, 37, 2.2, 1.5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  // Fermoir : petite gemme cramoisie au col.
  ctx.shadowColor = '#ff3b5c';
  ctx.shadowBlur = 5;
  ctx.fillStyle = '#ff5d7a';
  ctx.beginPath();
  ctx.arc(cx, 52, 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

export const DUMMY_W = 70;
export const DUMMY_H = 110;
export const DUMMY_ORIGIN = { x: 35, y: 100 };

export function paintDummy(ctx: Ctx): void {
  const cx = 35;
  // Monticule de terre tassée et cailloux.
  ctx.fillStyle = '#241b14';
  ctx.beginPath();
  ctx.ellipse(cx, 98, 24, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3b2c20';
  ctx.beginPath();
  ctx.ellipse(cx - 2, 96.5, 19, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(130,112,96,0.7)';
  for (const [x, y, r] of [[cx - 16, 99, 2.6], [cx + 14, 100, 2.2], [cx + 20, 96, 1.6]]) {
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Poteau et traverse : veines du bois, cordes aux jonctions.
  const wood = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
  wood.addColorStop(0, '#7c5a3c');
  wood.addColorStop(1, '#3a261a');
  ctx.fillStyle = wood;
  ctx.fillRect(cx - 4, 40, 8, 58);
  ctx.strokeStyle = 'rgba(20,10,5,0.45)';
  ctx.lineWidth = 1;
  for (const dx of [-2, 0.5, 2.5]) line(ctx, [cx + dx, 66], [cx + dx + 0.5, 97]);
  const beam = ctx.createLinearGradient(0, 52, 0, 59);
  beam.addColorStop(0, '#7c5a3c');
  beam.addColorStop(1, '#46301f');
  ctx.fillStyle = beam;
  ctx.fillRect(10, 52, 50, 7);
  ctx.strokeStyle = 'rgba(20,10,5,0.4)';
  line(ctx, [12, 55], [58, 55]);
  ctx.strokeStyle = '#d6c08a';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i++) line(ctx, [cx - 5, 51 + i * 2.6], [cx + 5, 54 + i * 2.6]);
  // Paille aux extrémités des bras.
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    ctx.strokeStyle = i % 2 ? '#b9964f' : '#d6b867';
    ctx.beginPath();
    ctx.moveTo(10, 55);
    ctx.lineTo(3 + i * 0.8, 48 + i * 2.6);
    ctx.moveTo(60, 55);
    ctx.lineTo(67 - i * 0.8, 48 + i * 2.6);
    ctx.stroke();
  }
  // Torse de toile : lumière à gauche, coutures, pièce rapportée.
  const burlap = ctx.createLinearGradient(cx - 18, 0, cx + 18, 0);
  burlap.addColorStop(0, '#c4a275');
  burlap.addColorStop(1, '#7f6342');
  ctx.fillStyle = burlap;
  ctx.beginPath();
  ctx.ellipse(cx, 68, 17, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(70,48,28,0.55)';
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.ellipse(cx, 68, 15, 22, 0, -0.9, 0.9);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#9b7d55';
  ctx.fillRect(cx + 7, 76, 8, 7);
  ctx.setLineDash([1.5, 1.5]);
  ctx.strokeRect(cx + 7.5, 76.5, 7, 6);
  ctx.setLineDash([]);
  const rings: Array<[number, string]> = [[13, '#8a1f2a'], [9, '#e8dcc0'], [5, '#8a1f2a'], [2, '#e8dcc0']];
  for (const [r, c] of rings) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(cx, 66, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(40,10,14,0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, 66, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.ellipse(cx - 5, 60, 6, 3, -0.5, 0, Math.PI * 2);
  ctx.fill();
  // Flèche plantée dans la cible : un détail de vie.
  ctx.strokeStyle = '#5b4330';
  ctx.lineWidth = 1.6;
  line(ctx, [cx + 3, 64], [cx + 17, 53]);
  ctx.fillStyle = '#c8c4d4';
  ctx.beginPath();
  ctx.moveTo(cx + 17, 53);
  ctx.lineTo(cx + 22, 49);
  ctx.lineTo(cx + 20, 55);
  ctx.closePath();
  ctx.fill();
  // Tête de toile : cou noué, yeux cousus.
  const head = ctx.createRadialGradient(cx - 4, 30, 1, cx, 34, 12);
  head.addColorStop(0, '#d1b684');
  head.addColorStop(1, '#8f7248');
  ctx.fillStyle = head;
  ctx.beginPath();
  ctx.arc(cx, 34, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6a5136';
  ctx.lineWidth = 1.6;
  line(ctx, [cx - 6, 44.5], [cx + 6, 44.5]);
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
  ctx.lineWidth = 1;
  ctx.setLineDash([1.5, 1.5]);
  ctx.beginPath();
  ctx.moveTo(cx - 5, 39);
  ctx.quadraticCurveTo(cx, 41, cx + 5, 39);
  ctx.stroke();
  ctx.setLineDash([]);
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

export const CROW_W = 48;
export const CROW_H = 36;
export const CROW_ORIGIN = { x: 24, y: 18 };

/**
 * Corbeau en vol, vu de profil, bec à droite. Deux poses (`flap` 0 : ailes levées, 1 : ailes baissées)
 * suffisent à animer un battement quand on alterne les deux images.
 */
export function paintCrow(ctx: Ctx, flap: 0 | 1): void {
  const rim = 'rgba(176,120,255,0.8)';
  const wing = (sx: number, sy: number, tipX: number, tipY: number, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(tipX + 6, tipY + (flap === 0 ? 10 : -10), tipX, tipY);
    ctx.quadraticCurveTo(tipX + 14, tipY + (flap === 0 ? 14 : -14), sx + 8, sy + 2);
    ctx.closePath();
    ctx.fill();
  };
  const tipY = flap === 0 ? 3 : 33;
  // Aile lointaine, plus sombre.
  wing(22, 18, 11, tipY + (flap === 0 ? 3 : -3), '#0c0814');
  // Queue.
  ctx.fillStyle = '#120c1d';
  ctx.beginPath();
  ctx.moveTo(17, 19);
  ctx.lineTo(4, 15.5);
  ctx.lineTo(5, 22.5);
  ctx.closePath();
  ctx.fill();
  // Corps et tête.
  const body = ctx.createLinearGradient(0, 14, 0, 24);
  body.addColorStop(0, '#2b1d44');
  body.addColorStop(1, '#0f0a18');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(24, 19, 10, 5, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(33.5, 16.5, 4.2, 0, Math.PI * 2);
  ctx.fill();
  // Bec.
  ctx.fillStyle = '#3b2b57';
  ctx.beginPath();
  ctx.moveTo(36.5, 14.8);
  ctx.lineTo(45, 17.2);
  ctx.lineTo(36.5, 18.6);
  ctx.closePath();
  ctx.fill();
  // Aile proche, avec un liseré de lumière violette.
  wing(24, 17.5, 14, tipY, '#1b1230');
  ctx.strokeStyle = rim;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, 17.5);
  ctx.quadraticCurveTo(20, tipY + (flap === 0 ? 10 : -10), 14, tipY);
  ctx.stroke();
  // Œil.
  ctx.fillStyle = '#f0dcff';
  ctx.beginPath();
  ctx.arc(34.6, 15.7, 1, 0, Math.PI * 2);
  ctx.fill();
}

export const FEATHER_W = 24;
export const FEATHER_H = 12;

/** Plume de corbeau qui tombe en tournoyant : sombre, avec un reflet violet sur la tranche. */
export function paintFeather(ctx: Ctx): void {
  const cy = FEATHER_H / 2;
  const g = ctx.createLinearGradient(0, 0, FEATHER_W, 0);
  g.addColorStop(0, '#0d0916');
  g.addColorStop(0.7, '#2a1c42');
  g.addColorStop(1, '#6a44aa');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(1, cy);
  ctx.quadraticCurveTo(8, 0.5, 22, cy - 1);
  ctx.quadraticCurveTo(14, FEATHER_H - 0.5, 1, cy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,170,255,0.7)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(1, cy);
  ctx.lineTo(21, cy - 0.8);
  ctx.stroke();
}

export const GLOW_SIZE = 64;

/** Halo violet doux, à superposer en addition sous les éléments sombres (corbeaux) pour les détacher du décor. */
export function paintGlow(ctx: Ctx): void {
  const c = GLOW_SIZE / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(190,120,255,0.55)');
  g.addColorStop(0.45, 'rgba(140,70,230,0.22)');
  g.addColorStop(1, 'rgba(110,40,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
}
