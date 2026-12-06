// Test de bout en bout : construit le jeu, l'ouvre dans un vrai navigateur (Chromium via Playwright)
// et le joue comme un joueur : accueil, entraînement, déplacement, collision, compétence, combat
// (survol, attaque au clic droit, poursuite, élimination, portée), le kit de Corvane (passive, Q, W, E, R,
// infobulles), vie, mort et réapparition, caméra, pause ; puis la recherche de partie (10 s, puis des bots),
// le 3v3 et le 5v5 avec leurs scores et leur fin de partie.
//
//   npm run test:e2e
//
// Les captures d'écran sont écrites dans test-results/ (ignoré par git).

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const shots = join(root, 'test-results');
mkdirSync(shots, { recursive: true });

// 1. Construction (version de développement : elle expose window.__ravenfall pour les tests).
const outDir = mkdtempSync(join(tmpdir(), 'ravenfall-e2e-'));
execFileSync(process.execPath, [join(root, 'scripts/build.mjs'), '--dev', `--out=${outDir}`], { cwd: root, stdio: 'pipe' });

// 2. Serveur de fichiers statiques.
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.json': 'application/json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const file = join(outDir, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!file.startsWith(outDir)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('introuvable');
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;

// 3. Petit cadre de vérification.
const failures = [];
let checks = 0;
function check(name, ok, detail = '') {
  checks++;
  console.log(`${ok ? '  ok ' : '  ÉCHEC'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(`console.error: ${m.text()}`);
  });

  const game = (fn, arg) => page.evaluate(fn, arg);
  // Nombre de points dont la somme de pixels a changé d'une sonde à l'autre (les points hors écran sont ignorés).
  const changed = (a, b) => a.reduce((n, v, i) => n + (v !== null && b[i] !== null && Math.abs(v - b[i]) > 150 ? 1 : 0), 0);

  // ------------------------------------------------------------------ accueil
  console.log('Accueil');
  await page.goto(baseUrl);
  await page.getByRole('heading', { name: 'Ravenfall' }).waitFor();
  const play = page.getByRole('button', { name: /Lancer l.entraînement/ });
  check('le bouton « Lancer l\'entraînement » est visible', await play.isVisible());
  check('le bouton « Jouer » (3v3 / 5v5) est visible', await page.getByRole('button', { name: /^Jouer/ }).isVisible());
  check('le mode « Conquête » est annoncé comme à venir', await page.getByText('Conquête', { exact: true }).isVisible());
  await page.waitForTimeout(1600); // laisse finir l'animation du mot-symbole

  // Le titre ne doit jamais recouvrir le menu ni dépasser de l'écran, quelle que soit la taille de la fenêtre.
  for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720], [1024, 768], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(100);
    const layout = await game(() => {
      const boxes = [...document.querySelectorAll('.wordmark-raven, .wordmark-fall span')].map((el) => el.getBoundingClientRect());
      const title = {
        left: Math.min(...boxes.map((b) => b.left)),
        right: Math.max(...boxes.map((b) => b.right)),
        top: Math.min(...boxes.map((b) => b.top)),
        bottom: Math.max(...boxes.map((b) => b.bottom)),
      };
      const menu = document.querySelector('.modes').getBoundingClientRect();
      const overlaps = title.left < menu.right && title.right > menu.left && title.top < menu.bottom && title.bottom > menu.top;
      const overflows = title.left < 0 || title.right > innerWidth || document.documentElement.scrollWidth > innerWidth;
      return { overlaps, overflows };
    });
    check(`accueil ${w}×${h} : le titre ne recouvre pas le menu et reste dans l'écran`, !layout.overlaps && !layout.overflows);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(100);
  await page.screenshot({ path: join(shots, '1-accueil.png') });

  // ------------------------------------------------------------- lancement
  console.log('Lancement de l\'entraînement');
  await play.click();
  await page.waitForFunction(() => window.__ravenfall !== undefined);
  const hpBar = page.getByRole('progressbar', { name: 'Points de vie' });
  await hpBar.waitFor();
  check('le canvas du jeu est affiché', await page.locator('canvas.game-canvas').isVisible());
  // 6 arbres + 6 rochers + 2 cœurs + héros + mannequin : le jeu n'affiche rien avant d'avoir ses sprites 3D.
  const rendered = await game(() => window.__ravenfall.renderedSprites);
  check('les 16 sprites 3D sont appliqués à l\'atlas', rendered === 16, `${rendered} remplacés`);
  const maxHp = await game(() => window.__ravenfall.hero.maxHp);
  check('la barre de vie affiche la vie pleine', (await hpBar.innerText()).replace(/\s+/g, ' ').includes(`${maxHp} / ${maxHp}`), await hpBar.innerText());
  check(
    'les quatre compétences et la passive sont disponibles',
    (await page.locator('.slot--passive').count()) === 1 && (await page.locator('.slot:not(.slot--passive)').count()) === 4 && (await page.locator('.slot.is-locked').count()) === 0,
  );
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, '2-depart.png') });

  // ---------------------------------------------------------------- caméra
  console.log('Caméra');
  const cam = () => game(() => ({ x: window.__ravenfall.camera.center.x, y: window.__ravenfall.camera.center.y, zoom: window.__ravenfall.camera.zoom, locked: window.__ravenfall.camera.locked }));
  await page.mouse.move(640, 360);
  const c0 = await cam();
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowRight');
  const c1 = await cam();
  check('la flèche droite déplace la caméra vers la droite', c1.x > c0.x + 100, `${c0.x.toFixed(0)} -> ${c1.x.toFixed(0)}`);

  await page.keyboard.down('Space');
  await page.waitForTimeout(150);
  await page.keyboard.up('Space');
  const heroIso = await game(() => {
    const h = window.__ravenfall.hero;
    return { x: (h.pos.x - h.pos.y) / 64 * 64, y: (h.pos.x + h.pos.y) / 64 * 32 };
  });
  const c2 = await cam();
  check('Espace recentre la caméra sur le héros', Math.hypot(c2.x - heroIso.x, c2.y - heroIso.y) < 5, `écart ${Math.hypot(c2.x - heroIso.x, c2.y - heroIso.y).toFixed(1)} px`);

  await page.mouse.move(1277, 360); // bord droit de la fenêtre
  await page.waitForTimeout(400);
  const c3 = await cam();
  await page.mouse.move(640, 360);
  check('le curseur au bord de la fenêtre déplace la caméra', c3.x > c2.x + 100, `${c2.x.toFixed(0)} -> ${c3.x.toFixed(0)}`);

  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(500);
  const cZoomIn = await cam();
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(700);
  const cZoomOut = await cam();
  check('la molette change le zoom dans les deux sens', cZoomIn.zoom > c3.zoom + 0.05 && cZoomOut.zoom < cZoomIn.zoom - 0.1, `${c3.zoom.toFixed(2)} -> ${cZoomIn.zoom.toFixed(2)} -> ${cZoomOut.zoom.toFixed(2)}`);
  await page.screenshot({ path: join(shots, '3-dezoom.png') });
  // On revient à un zoom proche de celui du départ, pour que les cibles des clics restent dans la fenêtre.
  await page.mouse.wheel(0, -480);
  await page.waitForTimeout(700);

  await page.keyboard.down('Space');
  await page.waitForTimeout(100);
  await page.keyboard.up('Space');

  // ------------------------------------------------------------- déplacement
  console.log('Déplacement et collisions');
  const target = { tx: 20, ty: 60 }; // sur la voie, entre la base et les mannequins
  const clickWorld = async (wx, wy, button = 'right') => {
    const p = await game(([x, y]) => window.__ravenfall.worldToCanvas(x, y), [wx, wy]);
    await page.mouse.click(p.x, p.y, { button });
    return p;
  };
  const heroPos = () => game(() => ({ x: window.__ravenfall.hero.pos.x, y: window.__ravenfall.hero.pos.y }));
  const start = await heroPos();
  await clickWorld((target.tx + 0.5) * 64, (target.ty + 0.5) * 64);
  await page.waitForFunction(([tx, ty]) => {
    const h = window.__ravenfall.hero;
    return Math.hypot(h.pos.x - (tx + 0.5) * 64, h.pos.y - (ty + 0.5) * 64) < 8;
  }, [target.tx, target.ty], { timeout: 8000 });
  const arrived = await heroPos();
  check('un clic droit déplace le héros jusqu\'au point visé', Math.hypot(arrived.x - start.x, arrived.y - start.y) > 300);
  // La caméra est libre : elle n'a pas suivi le héros. Comme un joueur, on la recentre avec Espace.
  await page.keyboard.down('Space');
  await page.waitForTimeout(150);
  await page.keyboard.up('Space');
  await page.screenshot({ path: join(shots, '4-deplacement.png') });

  // Collision : on vise une tuile d'obstacle visible à l'écran et on vérifie que le héros n'y entre jamais.
  const wall = await game(() => {
    const g = window.__ravenfall;
    const map = g.sim.map;
    const h = g.hero;
    let best = null;
    for (let ty = 0; ty < map.height; ty++) {
      for (let tx = 0; tx < map.width; tx++) {
        if (map.kindAt(tx, ty) !== 7) continue;
        const wx = (tx + 0.5) * 64;
        const wy = (ty + 0.5) * 64;
        const d = Math.hypot(wx - h.pos.x, wy - h.pos.y);
        const p = g.worldToCanvas(wx, wy);
        if (d < 64 * 5 || p.x < 420 || p.x > 1200 || p.y < 130 || p.y > 540) continue;
        if (!best || d < best.d) best = { d, wx, wy };
      }
    }
    return best;
  });
  check('un obstacle est visible à l\'écran pour le test de collision', wall !== null);
  if (wall) {
    await clickWorld(wall.wx, wall.wy);
    let blocked = 0;
    for (let i = 0; i < 40; i++) {
      const bad = await game(() => {
        const g = window.__ravenfall;
        return g.sim.map.isBlockedAt(g.hero.pos.x, g.hero.pos.y);
      });
      if (bad) blocked++;
      await page.waitForTimeout(50);
    }
    const end = await heroPos();
    check('le héros ne pénètre jamais dans un obstacle', blocked === 0, `${blocked} échantillons dans un mur`);
    check('le héros s\'arrête avant l\'obstacle', Math.hypot(end.x - wall.wx, end.y - wall.wy) >= 64 / 2 + 20, `distance ${Math.hypot(end.x - wall.wx, end.y - wall.wy).toFixed(0)} u`);
    await page.screenshot({ path: join(shots, '5-collision.png') });
  }

  // ------------------------------------------------------------- compétence Q
  console.log('Compétence Q');
  // On revient sur la voie pour avoir une ligne de tir dégagée.
  await clickWorld((target.tx + 0.5) * 64, (target.ty + 0.5) * 64);
  await page.waitForFunction(([tx, ty]) => {
    const h = window.__ravenfall.hero;
    return Math.hypot(h.pos.x - (tx + 0.5) * 64, h.pos.y - (ty + 0.5) * 64) < 8;
  }, [target.tx, target.ty], { timeout: 8000 });
  const before = await game(() => {
    const g = window.__ravenfall;
    const d = g.sim.dummies[0];
    return { dummyHp: d.hp, dummyMax: d.maxHp, mana: g.hero.mana, dummyId: d.id };
  });
  // Comme un joueur : on recentre la caméra sur le héros pour voir la cible, puis on vise.
  await page.keyboard.down('Space');
  await page.waitForTimeout(100);
  await page.keyboard.up('Space');
  const aim = await game(() => {
    const g = window.__ravenfall;
    const d = g.sim.dummies[0];
    return g.worldToCanvas(d.pos.x, d.pos.y);
  });
  check('le mannequin visé est visible à l\'écran', aim.x > 0 && aim.x < 1280 && aim.y > 0 && aim.y < 720, `(${aim.x.toFixed(0)}, ${aim.y.toFixed(0)})`);
  await page.mouse.move(aim.x, aim.y);
  await page.keyboard.press('q');
  await page.waitForTimeout(70);
  const flying = await game(() => window.__ravenfall.sim.projectiles.length);
  check('la touche Q lance un projectile', flying === 1, `${flying} projectile(s)`);
  await page.screenshot({ path: join(shots, '6-tir.png') });
  await page.waitForFunction((id) => {
    const d = window.__ravenfall.sim.dummies.find((x) => x.id === id);
    return d.hp < d.maxHp;
  }, before.dummyId, { timeout: 3000 });
  const after = await game(() => {
    const g = window.__ravenfall;
    const d = g.sim.dummies[0];
    return { dummyHp: d.hp, mana: g.hero.mana, cd: g.hero.cooldowns.Q };
  });
  check('le projectile blesse le mannequin', before.dummyMax - after.dummyHp === 85, `${before.dummyHp} -> ${after.dummyHp}`);
  check('la compétence coûte du mana et se recharge', after.mana < before.mana && after.cd > 0, `mana ${before.mana.toFixed(0)} -> ${after.mana.toFixed(0)}, recharge ${after.cd.toFixed(1)} s`);
  await page.waitForTimeout(120);
  await page.screenshot({ path: join(shots, '7-impact.png') });
  const slotOf = (slot) => page.locator('.slot:not(.slot--passive)').nth('QWER'.indexOf(slot));
  const qSlot = slotOf('Q');
  check('le HUD affiche la recharge de Q', /recharge/.test((await qSlot.getAttribute('aria-label')) ?? ''), (await qSlot.getAttribute('aria-label')) ?? '');
  await page.keyboard.press('q');
  await page.waitForTimeout(100);
  check('Q est refusée pendant la recharge', (await game(() => window.__ravenfall.sim.projectiles.length)) === 0);

  // --------------------------------------------------------- bond (W)
  console.log('Bond (W)');
  const feetOf = (id) => game((dummyId) => {
    const g = window.__ravenfall;
    const d = g.sim.dummies.find((x) => x.id === dummyId);
    const p = g.worldToCanvas(d.pos.x, d.pos.y);
    return { x: p.x, y: p.y, hp: d.hp, maxHp: d.maxHp, dist: Math.hypot(d.pos.x - g.hero.pos.x, d.pos.y - g.hero.pos.y) };
  }, id);
  const dummy0 = await game(() => window.__ravenfall.sim.dummies[0].id);
  // On cherche une direction dégagée sur 450 u (ni mur, ni mannequin) qui garde le mannequin à portée de l'ultime.
  const dashAim = await game(() => {
    const g = window.__ravenfall;
    const h = g.hero;
    const d0 = g.sim.dummies[0];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      let free = true;
      for (let d = 20; d <= 480 && free; d += 20) {
        const x = h.pos.x + Math.cos(a) * d;
        const y = h.pos.y + Math.sin(a) * d;
        if (g.sim.map.isBlockedAt(x, y) || g.sim.dummies.some((m) => Math.hypot(m.pos.x - x, m.pos.y - y) < 90)) free = false;
      }
      const end = { x: h.pos.x + Math.cos(a) * 450, y: h.pos.y + Math.sin(a) * 450 };
      if (free && Math.hypot(end.x - d0.pos.x, end.y - d0.pos.y) < 560) return { x: end.x, y: end.y, canvas: g.worldToCanvas(end.x, end.y) };
    }
    return null;
  });
  check('une direction de bond dégagée existe', dashAim !== null);
  if (dashAim) {
    const onScreen = dashAim.canvas.x > 360 && dashAim.canvas.x < 1260 && dashAim.canvas.y > 40 && dashAim.canvas.y < 600;
    check('le point visé par le bond est à l\'écran', onScreen, `(${dashAim.canvas.x.toFixed(0)}, ${dashAim.canvas.y.toFixed(0)})`);
    await page.mouse.move(dashAim.canvas.x, dashAim.canvas.y);
    const dashFrom = await game(() => ({ x: window.__ravenfall.hero.pos.x, y: window.__ravenfall.hero.pos.y, t: window.__ravenfall.sim.time, mana: window.__ravenfall.hero.mana }));
    await page.keyboard.press('w');
    await page.waitForTimeout(60);
    const flight = await game(() => {
      const h = window.__ravenfall.hero;
      return { dashing: h.dash !== null, x: h.pos.x, y: h.pos.y };
    });
    check('W lance un bond : en quelques instants le héros est déjà loin de son point de départ', flight.dashing && Math.hypot(flight.x - dashFrom.x, flight.y - dashFrom.y) > 40, `${Math.hypot(flight.x - dashFrom.x, flight.y - dashFrom.y).toFixed(0)} u`);
    await game(() => window.__ravenfall.setPaused(true)); // image figée en plein vol
    await page.screenshot({ path: join(shots, '16-bond.png') });
    await game(() => window.__ravenfall.setPaused(false));
    await page.waitForFunction(() => window.__ravenfall.hero.dash === null, null, { timeout: 2000 });
    const dashTo = await game(() => ({ x: window.__ravenfall.hero.pos.x, y: window.__ravenfall.hero.pos.y, t: window.__ravenfall.sim.time, cd: window.__ravenfall.hero.cooldowns.W, mana: window.__ravenfall.hero.mana }));
    const travelled = Math.hypot(dashTo.x - dashFrom.x, dashTo.y - dashFrom.y);
    const along = ((dashTo.x - dashFrom.x) * (dashAim.x - dashFrom.x) + (dashTo.y - dashFrom.y) * (dashAim.y - dashFrom.y)) / (travelled * 450);
    check('le bond couvre 450 unités, en ligne droite vers le curseur', Math.abs(travelled - 450) < 5 && along > 0.999, `${travelled.toFixed(1)} u, alignement ${along.toFixed(4)}`);
    check('le bond est bien plus rapide qu\'une marche (0,25 s au lieu de 1,4 s)', dashTo.t - dashFrom.t < 0.45, `${(dashTo.t - dashFrom.t).toFixed(2)} s`);
    check('W coûte 50 de mana et se recharge 9 s', dashFrom.mana - dashTo.mana > 44 && dashFrom.mana - dashTo.mana < 52 && dashTo.cd > 8.4, `mana -${(dashFrom.mana - dashTo.mana).toFixed(1)}, recharge ${dashTo.cd.toFixed(1)} s`);
    check('le HUD affiche la recharge de W', /recharge/.test((await slotOf('W').getAttribute('aria-label')) ?? ''));
    await page.keyboard.press('w');
    await page.waitForTimeout(100);
    check('W est refusée pendant la recharge', (await game(() => window.__ravenfall.hero.dash)) === null);
  }

  // ------------------------------------------- Nuée de cendres (E), zone retardée
  console.log('Nuée de cendres (E)');
  const e0 = await feetOf(dummy0);
  check('le mannequin est à portée de la zone (700 u + son rayon)', e0.dist < 700 + 170, `${e0.dist.toFixed(0)} u`);
  // Sonde de pixels sur le contour de la zone : il doit apparaître pendant l'annonce, puis disparaître après l'impact.
  const probeZone = () => game((id) => {
    const g = window.__ravenfall;
    const d = g.sim.dummies.find((x) => x.id === id);
    const c = document.querySelector('canvas.game-canvas');
    const ctx = c.getContext('2d');
    const k = c.width / c.clientWidth;
    const sums = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const p = g.worldToCanvas(d.pos.x + Math.cos(a) * 170, d.pos.y + Math.sin(a) * 170);
      if (p.x < 4 || p.y < 4 || p.x > c.clientWidth - 4 || p.y > c.clientHeight - 4) { sums.push(null); continue; }
      const data = ctx.getImageData(Math.round(p.x * k) - 2, Math.round(p.y * k) - 2, 5, 5).data;
      let sum = 0;
      for (let j = 0; j < data.length; j += 4) sum += data[j] + data[j + 1] + data[j + 2];
      sums.push(sum);
    }
    return sums;
  }, dummy0);
  await page.mouse.move(e0.x, e0.y);
  await page.waitForTimeout(150);
  const zoneBefore = await probeZone();
  const eMana = await game(() => window.__ravenfall.hero.mana);
  await page.keyboard.press('e');
  await page.waitForTimeout(150);
  const zoneInfo = await game(() => {
    const z = window.__ravenfall.sim.zones[0];
    return z ? { count: window.__ravenfall.sim.zones.length, radius: z.radius, remaining: z.remaining, delay: z.delay } : null;
  });
  const eAfter = await game(() => ({ mana: window.__ravenfall.hero.mana, cd: window.__ravenfall.hero.cooldowns.E }));
  check('E pose une zone au sol qui n\'a pas encore frappé', zoneInfo !== null && zoneInfo.count === 1 && zoneInfo.remaining > 0.3 && zoneInfo.remaining < zoneInfo.delay, JSON.stringify(zoneInfo));
  // On sonde plus tard dans l'annonce, quand l'onde de lancement est éteinte : seul le contour de la zone peut encore changer ces points.
  await page.waitForTimeout(250);
  const zoneDuring = await probeZone();
  const zoneVisible = zoneBefore.filter((v) => v !== null).length;
  const zoneShown = changed(zoneBefore, zoneDuring);
  check('le contour de la zone est dessiné pendant l\'annonce', zoneVisible >= 12 && zoneShown >= zoneVisible / 2, `${zoneShown} / ${zoneVisible} points modifiés`);
  await game(() => window.__ravenfall.setPaused(true));
  await page.screenshot({ path: join(shots, '17-zone.png') });
  await game(() => window.__ravenfall.setPaused(false));
  const e1 = await feetOf(dummy0);
  check('pendant l\'annonce, la zone n\'a encore blessé personne', e1.hp === e0.hp, `${e0.hp} -> ${e1.hp}`);
  await page.waitForFunction(() => window.__ravenfall.sim.zones.length === 0, null, { timeout: 2000 });
  await page.waitForTimeout(60);
  const e2 = await feetOf(dummy0);
  check('la zone éclate après 0,6 s : 70 dégâts magiques au mannequin', e0.hp - e2.hp === 70, `${e0.hp} -> ${e2.hp}`);
  check('E coûte 60 de mana et se recharge 8 s', eMana - eAfter.mana > 55 && eMana - eAfter.mana < 61 && eAfter.cd > 7.6 && eAfter.cd <= 8, `mana -${(eMana - eAfter.mana).toFixed(1)}, recharge ${eAfter.cd.toFixed(1)} s`);
  await page.waitForTimeout(1400); // laisse finir les effets d'impact avant de relire le contour
  const zoneGone = changed(zoneBefore, await probeZone());
  check('une fois la zone éclatée, son contour disparaît', zoneGone <= 3, `${zoneGone} points encore modifiés`);

  // ------------------------------------------------- Cortège funèbre (R), ultime ciblé
  console.log('Cortège funèbre (R)');
  const manaBeforeR = await game(() => window.__ravenfall.hero.mana);
  // Sans ennemi sous le curseur, R n'a pas de cible : refusée, sans coût ni recharge.
  await page.mouse.move(dashAim ? dashAim.canvas.x : 700, dashAim ? dashAim.canvas.y : 300);
  await page.waitForTimeout(150);
  await page.keyboard.press('r');
  await page.waitForTimeout(150);
  const noTarget = await game(() => ({ missiles: window.__ravenfall.sim.missiles.length, cd: window.__ravenfall.hero.cooldowns.R, mana: window.__ravenfall.hero.mana }));
  check('R sans cible est refusée : rien n\'est lancé, ni mana, ni recharge', noTarget.missiles === 0 && noTarget.cd === 0 && noTarget.mana >= manaBeforeR, JSON.stringify(noTarget));
  // Mannequin hors de portée (650 u) : « Trop loin », sans coût.
  const far = await game(() => {
    const g = window.__ravenfall;
    const m = g.sim.dummies.find((d) => Math.hypot(d.pos.x - g.hero.pos.x, d.pos.y - g.hero.pos.y) > 700);
    if (!m) return null;
    const p = g.worldToCanvas(m.pos.x, m.pos.y);
    return { id: m.id, x: p.x, y: p.y - 50 * g.camera.zoom };
  });
  if (far && far.x > 0 && far.x < 1280 && far.y > 0 && far.y < 600) {
    await page.mouse.move(far.x, far.y);
    await page.waitForTimeout(150);
    await page.keyboard.press('r');
    await page.waitForTimeout(150);
    const tooFar = await game(() => ({ missiles: window.__ravenfall.sim.missiles.length, cd: window.__ravenfall.hero.cooldowns.R }));
    check('R sur un ennemi hors de portée est refusée', tooFar.missiles === 0 && tooFar.cd === 0, JSON.stringify(tooFar));
  } else {
    console.log('  info  aucun mannequin hors de portée visible à l\'écran : refus « trop loin » couvert par les tests unitaires');
  }
  const r0 = await feetOf(dummy0);
  const bodyY = r0.y - 50 * (await game(() => window.__ravenfall.camera.zoom));
  await page.mouse.move(r0.x, bodyY);
  await page.waitForTimeout(150);
  const rBefore = await feetOf(dummy0);
  await page.keyboard.press('r');
  await page.waitForTimeout(110);
  const rFlight = await game(() => ({ missiles: window.__ravenfall.sim.missiles.length, ability: window.__ravenfall.sim.missiles[0]?.abilityId ?? null }));
  check('R lance un vol de corbeaux qui poursuit la cible', rFlight.missiles === 1 && rFlight.ability === 'corvane-r', JSON.stringify(rFlight));
  await game(() => window.__ravenfall.setPaused(true));
  await page.screenshot({ path: join(shots, '18-ultime.png') });
  await game(() => window.__ravenfall.setPaused(false));
  await page.waitForFunction(() => window.__ravenfall.sim.missiles.length === 0, null, { timeout: 3000 });
  await page.waitForTimeout(60);
  const rAfter = await feetOf(dummy0);
  const expectedR = 150 + 0.35 * (rBefore.maxHp - rBefore.hp);
  check('R inflige 150 dégâts magiques + 35 % de la vie manquante, sans jamais rater', Math.abs(rBefore.hp - rAfter.hp - expectedR) < 1, `${rBefore.hp.toFixed(1)} -> ${rAfter.hp.toFixed(1)} (attendu -${expectedR.toFixed(1)})`);
  const rCd = await game(() => window.__ravenfall.hero.cooldowns.R);
  check('R se recharge 40 s', rCd > 38, `${rCd.toFixed(1)} s`);
  await page.waitForTimeout(500);

  // ---------------------------------------------------------- infobulles
  console.log('Infobulles du HUD');
  const wraps = page.locator('.slot-wrap');
  await wraps.nth(3).hover(); // passive, Q, W, E, R : le quatrième est E
  const eTip = wraps.nth(3).locator('.slot-tip');
  await eTip.waitFor({ state: 'visible' });
  const eTipText = (await eTip.innerText()).replace(/\s+/g, ' ');
  check('l\'infobulle de E donne le nom, le coût, la recharge et les vrais chiffres', /Nuée de cendres/.test(eTipText) && /60 mana/.test(eTipText) && /8 s/.test(eTipText) && /70 dégâts/.test(eTipText) && /40 %/.test(eTipText), eTipText);
  await page.screenshot({ path: join(shots, '19-infobulle.png') });
  await wraps.nth(0).hover();
  const pTip = wraps.nth(0).locator('.slot-tip');
  await pTip.waitFor({ state: 'visible' });
  check('l\'infobulle de la passive explique son effet', /Plume de cendre/.test(await pTip.innerText()) && /45/.test(await pTip.innerText()));
  await page.mouse.move(640, 360);

  // ---------------------------------------------------------------- combat
  console.log('Combat');
  // Comme un joueur : on recentre sur le héros et on dézoome pour voir tous les mannequins.
  await page.keyboard.down('Space');
  await page.waitForTimeout(100);
  await page.keyboard.up('Space');
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(700);
  const dummyIds = await game(() => window.__ravenfall.sim.dummies.map((d) => d.id));
  // Point du « corps » d'un mannequin à l'écran : au-dessus de ses pieds, pas sur le disque au sol.
  const bodyOf = (id) => game((dummyId) => {
    const g = window.__ravenfall;
    const d = g.sim.dummies.find((x) => x.id === dummyId);
    const foot = g.worldToCanvas(d.pos.x, d.pos.y);
    return { x: foot.x, y: foot.y - 50 * g.camera.zoom };
  }, id);
  const targetFrame = page.locator('.target-frame');
  const canvasCursor = () => page.locator('canvas.game-canvas').evaluate((c) => c.style.cursor);

  const armored = await bodyOf(dummyIds[3]); // mannequin blindé de la jungle : 40 d'armure, 40 de résistance magique
  await page.mouse.move(armored.x, armored.y);
  await page.waitForTimeout(200);
  const hoverText = (await targetFrame.isVisible()) ? (await targetFrame.innerText()).replace(/\s+/g, ' ') : '';
  check('survoler un mannequin affiche son cadre de cible', /Mannequin/.test(hoverText) && /Armure 40/.test(hoverText) && /Résistance magique 40/.test(hoverText), hoverText);
  check('le curseur devient un viseur au-dessus d\'un ennemi', (await canvasCursor()) === 'crosshair');
  await page.mouse.move(500, 330);
  await page.waitForTimeout(200);
  check('hors d\'un ennemi, le cadre disparaît et le curseur redevient normal', !(await targetFrame.isVisible()) && (await canvasCursor()) === '');

  // Clic droit sur le corps d'un mannequin hors de portée : le héros s'approche puis frappe.
  const preAttack = await heroPos();
  const victim = await bodyOf(dummyIds[1]);
  // Enregistre chaque coup reçu par le mannequin (toutes les 10 ms, bien plus vite que l'attaque : 0,85 coup/s).
  await game((id) => {
    const d = window.__ravenfall.sim.dummies.find((x) => x.id === id);
    window.__hits = [];
    let last = d.hp;
    window.__hitTimer = setInterval(() => {
      if (d.hp < last) window.__hits.push(last - d.hp);
      last = d.hp;
    }, 10);
  }, dummyIds[1]);
  await page.mouse.click(victim.x, victim.y, { button: 'right' });
  // Le clic est traité à l'image suivante : on laisse jusqu'à une seconde plutôt que de lire à l'instant même.
  const targeted = await page
    .waitForFunction((id) => window.__ravenfall.hero.attackTarget === id, dummyIds[1], { timeout: 1000 })
    .then(() => dummyIds[1], () => game(() => window.__ravenfall.hero.attackTarget));
  check('un clic droit sur un ennemi lui ordonne l\'attaque (au lieu de se déplacer)', targeted === dummyIds[1], String(targeted));
  await page.waitForFunction((id) => {
    const d = window.__ravenfall.sim.dummies.find((x) => x.id === id);
    return d.hp < d.maxHp;
  }, dummyIds[1], { timeout: 10000 });
  const firstHit = await game((id) => {
    const g = window.__ravenfall;
    const d = g.sim.dummies.find((x) => x.id === id);
    const h = g.hero;
    return { damage: d.maxHp - d.hp, expected: h.attackDamage, dist: Math.hypot(d.pos.x - h.pos.x, d.pos.y - h.pos.y), reach: h.attackRange + d.radius };
  }, dummyIds[1]);
  const postHit = await heroPos();
  check('le héros s\'est rapproché avant de frapper', Math.hypot(postHit.x - preAttack.x, postHit.y - preAttack.y) > 100, `${Math.hypot(postHit.x - preAttack.x, postHit.y - preAttack.y).toFixed(0)} u parcourues`);
  check('le premier coup inflige les dégâts de l\'attaque de base', firstHit.damage === firstHit.expected, `${firstHit.damage} dégâts`);
  check('il frappe depuis sa portée d\'attaque', firstHit.dist <= firstHit.reach, `distance ${firstHit.dist.toFixed(0)} u pour ${firstHit.reach} u de portée`);
  await page.waitForTimeout(150);
  const pips = await game(() => ({ stacks: window.__ravenfall.hero.passiveStacks, on: document.querySelectorAll('.slot-pip.is-on').length, total: document.querySelectorAll('.slot-pip').length }));
  check('la passive compte le coup : une pastille allumée sur deux', pips.stacks === 1 && pips.on === 1 && pips.total === 2, JSON.stringify(pips));
  const duringText = (await targetFrame.isVisible()) ? (await targetFrame.innerText()).replace(/\s+/g, ' ') : '';
  check('le cadre de cible suit l\'ennemi attaqué', /Mannequin/.test(duringText) && /Armure 0/.test(duringText), duringText);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: join(shots, '8-attaque.png') });

  await page.waitForFunction((id) => !window.__ravenfall.sim.dummies.find((x) => x.id === id).alive, dummyIds[1], { timeout: 25000 });
  await page.waitForTimeout(150);
  const kill = await game(() => ({ kills: window.__ravenfall.hero.kills, target: window.__ravenfall.hero.attackTarget, pathLength: window.__ravenfall.hero.path.length }));
  const hits = await game(() => {
    clearInterval(window.__hitTimer);
    return window.__hits;
  });
  const basic = await game(() => window.__ravenfall.hero.attackDamage);
  check('Plume de cendre : les deux premiers coups sont normaux, le troisième inflige 45 dégâts magiques de plus', hits.length >= 6 && hits[0] === basic && hits[1] === basic && hits[2] === basic + 45, hits.slice(0, 7).join(', '));
  check('le cycle recommence : les coups 4 et 5 sont normaux, le sixième est renforcé', hits[3] === basic && hits[4] === basic && hits[5] === basic + 45, hits.slice(3, 7).join(', '));
  check('le mannequin tombe : une élimination, plus de cible, le héros s\'arrête', kill.kills === 1 && kill.target === null && kill.pathLength === 0, JSON.stringify(kill));
  check('le HUD affiche les éliminations', (await page.getByText('Éliminations 1 · Morts 0').count()) === 1);
  await page.screenshot({ path: join(shots, '9-elimination.png') });

  // Portée d'attaque : le cercle n'est dessiné que tant que C est enfoncée. On lit des pixels du canvas,
  // en 24 points répartis sur le cercle : un décor peut en cacher quelques-uns, jamais la majorité.
  const probeRange = () => game(() => {
    const g = window.__ravenfall;
    const h = g.hero;
    const c = document.querySelector('canvas.game-canvas');
    const ctx = c.getContext('2d');
    const k = c.width / c.clientWidth;
    const sums = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const p = g.worldToCanvas(h.pos.x + Math.cos(a) * h.attackRange, h.pos.y + Math.sin(a) * h.attackRange);
      if (p.x < 4 || p.y < 4 || p.x > c.clientWidth - 4 || p.y > c.clientHeight - 4) { sums.push(null); continue; }
      const data = ctx.getImageData(Math.round(p.x * k) - 2, Math.round(p.y * k) - 2, 5, 5).data;
      let sum = 0;
      for (let j = 0; j < data.length; j += 4) sum += data[j] + data[j + 1] + data[j + 2];
      sums.push(sum);
    }
    return sums;
  });
  const rangeOff = await probeRange();
  await page.keyboard.down('c');
  await page.waitForTimeout(200);
  const rangeOn = await probeRange();
  await page.screenshot({ path: join(shots, '10-portee.png') });
  await page.keyboard.up('c');
  await page.waitForTimeout(200);
  const rangeOffAgain = await probeRange();
  const visible = rangeOff.filter((v) => v !== null).length;
  check('assez de points du cercle de portée sont à l\'écran pour le mesurer', visible >= 12, `${visible} / 24`);
  const shown = changed(rangeOff, rangeOn);
  const gone = changed(rangeOff, rangeOffAgain);
  check('la touche C dessine le cercle de portée', shown >= visible / 2, `${shown} / ${visible} points modifiés`);
  check('le cercle de portée disparaît quand on relâche C', gone <= 1, `${gone} points encore modifiés`);

  // ---------------------------------------------------------------- vie
  console.log('Barre de vie');
  const hp0 = Number(await hpBar.getAttribute('aria-valuenow'));
  await page.keyboard.press('h');
  await page.waitForTimeout(150);
  const hp1 = Number(await hpBar.getAttribute('aria-valuenow'));
  check('« Se blesser » baisse la vie affichée de 120', hp0 - hp1 >= 118 && hp0 - hp1 <= 122, `${hp0} -> ${hp1}`);
  await page.screenshot({ path: join(shots, '11-vie-basse.png') });

  // ------------------------------------------------------- verrouillage caméra
  console.log('Verrouillage de la caméra');
  await page.keyboard.press('y');
  await page.waitForTimeout(100);
  check('Y verrouille la caméra (affiché dans l\'interface)', (await page.getByText('Caméra verrouillée').count()) === 1 && (await cam()).locked);
  const sp = await heroPos();
  await clickWorld(sp.x + 5 * 64, sp.y - 3 * 64);
  // Le héros doit être arrivé : une caméra qui suit retarde forcément de quelques pixels sur un héros en marche.
  // Le clic n'est traité qu'à l'image suivante : on attend d'abord que le héros parte, puis qu'il s'arrête.
  await page.waitForFunction(() => window.__ravenfall.hero.moving || window.__ravenfall.hero.path.length > 0, null, { timeout: 2000 });
  await page.waitForFunction(() => {
    const h = window.__ravenfall.hero;
    return !h.moving && h.path.length === 0;
  }, null, { timeout: 8000 });
  await page.waitForTimeout(500);
  const lockedCam = await cam();
  const heroIso2 = await game(() => {
    const h = window.__ravenfall.hero;
    return { x: h.pos.x - h.pos.y, y: (h.pos.x + h.pos.y) / 2 };
  });
  check('caméra verrouillée : elle suit le héros', Math.hypot(lockedCam.x - heroIso2.x, lockedCam.y - heroIso2.y) < 30, `écart ${Math.hypot(lockedCam.x - heroIso2.x, lockedCam.y - heroIso2.y).toFixed(1)} px`);
  await page.keyboard.press('y');

  // ------------------------------------------------------- mort et réapparition
  console.log('Mort et réapparition');
  for (let i = 0; i < 10 && (await game(() => window.__ravenfall.hero.alive)); i++) {
    await page.keyboard.press('h'); // 120 dégâts purs à chaque fois : la vie max de Corvane est 620
    await page.waitForTimeout(60);
  }
  await page.getByText('Vous êtes tombé').waitFor({ timeout: 3000 });
  const timerText = await page.locator('.death-timer').innerText();
  const secondsLeft = Number((timerText.match(/\d+/) ?? ['NaN'])[0]);
  check('à zéro de vie le héros tombe : l\'écran de mort affiche un compte à rebours', secondsLeft >= 1 && secondsLeft <= 5, timerText);
  await page.screenshot({ path: join(shots, '12-mort.png') });
  const deadAt = await heroPos();
  await clickWorld(deadAt.x + 3 * 64, deadAt.y);
  await page.keyboard.press('q');
  await page.waitForTimeout(500);
  const whileDead = await game(() => ({ x: window.__ravenfall.hero.pos.x, y: window.__ravenfall.hero.pos.y, projectiles: window.__ravenfall.sim.projectiles.length, deaths: window.__ravenfall.hero.deaths }));
  check('à terre, le héros ne bouge pas et ne lance rien', Math.hypot(whileDead.x - deadAt.x, whileDead.y - deadAt.y) < 1 && whileDead.projectiles === 0);
  check('le HUD compte la mort', whileDead.deaths === 1 && (await page.getByText(/Morts 1/).count()) === 1);

  await page.getByText('Vous êtes tombé').waitFor({ state: 'hidden', timeout: 8000 });
  await page.waitForTimeout(200);
  const back = await game(() => {
    const g = window.__ravenfall;
    const h = g.hero;
    const spawn = g.sim.map.spawns.blue;
    const camIso = { x: g.camera.center.x, y: g.camera.center.y };
    return { alive: h.alive, hp: h.hp, maxHp: h.maxHp, mana: h.mana, maxMana: h.maxMana, offSpawn: Math.hypot(h.pos.x - spawn.x, h.pos.y - spawn.y), camOff: Math.hypot(camIso.x - (h.pos.x - h.pos.y), camIso.y - (h.pos.x + h.pos.y) / 2) };
  });
  check('le héros réapparaît à sa base, vie et mana pleins', back.alive && back.hp >= back.maxHp - 1 && back.mana >= back.maxMana - 1 && back.offSpawn < 5, `à ${back.offSpawn.toFixed(0)} u de la base`);
  check('la caméra suit le héros à sa réapparition', back.camOff < 5, `écart ${back.camOff.toFixed(1)} px`);
  await page.screenshot({ path: join(shots, '13-reapparition.png') });

  // ------------------------------------------------------------------ pause
  console.log('Pause');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Partie en pause' }).waitFor();
  const t0 = await game(() => window.__ravenfall.sim.time);
  await page.waitForTimeout(500);
  const t1 = await game(() => window.__ravenfall.sim.time);
  check('la simulation est figée pendant la pause', t1 === t0, `${t0.toFixed(2)} -> ${t1.toFixed(2)}`);
  await page.screenshot({ path: join(shots, '14-pause.png') });
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.waitForTimeout(300);
  const t2 = await game(() => window.__ravenfall.sim.time);
  check('la simulation reprend après la pause', t2 > t1 + 0.1, `${t1.toFixed(2)} -> ${t2.toFixed(2)}`);

  // Fluidité (indicatif : Chromium sans carte graphique dessine en logiciel).
  const fps = await game(() => new Promise((ok) => {
    let n = 0;
    const t = performance.now();
    const tick = () => (++n < 120 ? requestAnimationFrame(tick) : ok((n * 1000) / (performance.now() - t)));
    requestAnimationFrame(tick);
  }));
  console.log(`  info  fréquence d'affichage mesurée : ${fps.toFixed(0)} images/s (rendu logiciel, indicatif)`);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quitter l\'entraînement' }).click();
  await page.getByRole('heading', { name: 'Ravenfall' }).waitFor();
  check('« Quitter » ramène à l\'accueil et libère la partie', (await game(() => window.__ravenfall === undefined)));

  check('aucune erreur dans la console du navigateur', pageErrors.length === 0, pageErrors.join(' | '));

  // ------------------------------------------------- recherche de partie et 3v3
  console.log('Recherche de partie');
  await page.getByRole('button', { name: /^Jouer/ }).click();
  await page.getByRole('heading', { name: 'Trouver une partie' }).waitFor();
  check('3 contre 3 et 5 contre 5 sont proposés', (await page.getByRole('radio', { name: /3 contre 3/ }).isVisible()) && (await page.getByRole('radio', { name: /5 contre 5/ }).isVisible()));
  await page.screenshot({ path: join(shots, '16-lobby.png') });

  await page.getByLabel('Votre pseudo').fill('Test');
  await page.getByRole('radio', { name: /3 contre 3/ }).click();
  await page.getByRole('button', { name: 'Chercher une partie' }).click();
  await page.getByRole('heading', { name: 'Recherche en cours…' }).waitFor();
  check('la recherche annonce « 1 / 6 » joueurs trouvés', (await page.locator('.search-count').innerText()).replace(/\s+/g, ' ').includes('1 / 6'));
  await page.waitForTimeout(2200);
  const countdown = await page.locator('.search-note').innerText();
  check('le compte à rebours avant les bots descend', /dans [5-8] s/.test(countdown), countdown);
  await page.screenshot({ path: join(shots, '17-recherche.png') });

  await page.getByRole('button', { name: 'Annuler la recherche' }).click();
  await page.getByRole('heading', { name: 'Trouver une partie' }).waitFor();
  check('annuler la recherche ramène au choix du mode', true);

  // Recherche complète : les bots arrivent au bout de 10 s.
  await page.getByRole('button', { name: 'Chercher une partie' }).click();
  const searchStart = Date.now();
  await page.getByRole('heading', { name: 'Partie trouvée' }).waitFor({ timeout: 20000 });
  const waited = (Date.now() - searchStart) / 1000;
  check('la partie est lancée avec des bots après environ 10 s', waited >= 9.5 && waited <= 12.5, `${waited.toFixed(1)} s`);
  check('le 3v3 compte 6 joueurs : vous + 5 bots', (await page.locator('.roster-list li').count()) === 6 && (await page.locator('.roster-list li', { hasText: 'bot' }).count()) === 5);
  check('votre pseudo est dans l\'équipe bleue', (await page.locator('.roster-team--blue li.is-you', { hasText: 'Test' }).count()) === 1);
  await page.screenshot({ path: join(shots, '18-partie-trouvee.png') });

  console.log('Partie 3v3');
  await page.waitForFunction(() => window.__ravenfall !== undefined, undefined, { timeout: 8000 });
  await page.getByRole('progressbar', { name: 'Points de vie' }).waitFor();
  check('la partie a 6 héros et un joueur humain côté bleu', await game(() => window.__ravenfall.sim.heroes.length === 6 && window.__ravenfall.hero.team === 'blue'));
  check('la barre de score est affichée (3 contre 3, premier à 15)', (await page.locator('.match-goal').innerText()).includes('3 contre 3') && (await page.locator('.match-goal').innerText()).includes('15'));
  check('le bouton « Se blesser » n\'existe pas en partie', (await page.getByRole('button', { name: /Se blesser/ }).count()) === 0);

  const startPos = await game(() => window.__ravenfall.sim.heroes.map((h) => ({ x: h.pos.x, y: h.pos.y, human: h === window.__ravenfall.hero })));
  await page.waitForTimeout(5000);
  const laterPos = await game(() => window.__ravenfall.sim.heroes.map((h) => ({ x: h.pos.x, y: h.pos.y })));
  const botsMoved = startPos.every((b, i) => b.human || Math.hypot(laterPos[i].x - b.x, laterPos[i].y - b.y) > 400);
  const humanStill = startPos.every((b, i) => !b.human || Math.hypot(laterPos[i].x - b.x, laterPos[i].y - b.y) < 1);
  check('en 5 s, les 5 bots avancent sur leur voie et le joueur reste où il est', botsMoved && humanStill);

  await page.keyboard.down('Tab');
  await page.waitForTimeout(150);
  check('Tab affiche le tableau des scores (6 lignes)', (await page.locator('.scoreboard-pop .score-row').count()) === 6);
  await page.screenshot({ path: join(shots, '19-partie-scores.png') });
  await page.keyboard.up('Tab');
  await page.waitForTimeout(150);
  check('relâcher Tab le referme', (await page.locator('.scoreboard-pop').count()) === 0);

  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Partie en pause' }).waitFor();
  check('en partie, la pause propose d\'abandonner', await page.getByRole('button', { name: 'Abandonner la partie' }).isVisible());
  await page.getByRole('button', { name: 'Reprendre' }).click();

  // Avance rapide : on fait jouer les bots jusqu'au bout (le joueur humain reste immobile).
  const outcome = await game(() => {
    const m = window.__ravenfall.match;
    let n = 0;
    while (m.status === 'running' && n++ < 60 * 1000) m.tick();
    return m.result ? { winner: m.result.winner, reason: m.result.reason, rows: m.result.rows.length, score: m.result.score } : null;
  });
  check('la partie se termine par une victoire, une défaite ou une égalité', outcome !== null && ['blue', 'red', 'draw'].includes(outcome.winner), JSON.stringify(outcome));
  const endDialog = page.getByRole('dialog', { name: /Victoire|Défaite|Égalité/ });
  await endDialog.waitFor();
  check('l\'écran de fin affiche le résultat et 6 lignes de scores', (await endDialog.locator('.score-row').count()) === 6);
  await page.screenshot({ path: join(shots, '20-fin-de-partie.png') });
  check('l\'écran de fin propose de rejouer et de rentrer', (await page.getByRole('button', { name: 'Rejouer en 3 contre 3' }).isVisible()) && (await page.getByRole('button', { name: 'Retour à l\'accueil' }).isVisible()));

  // Revanche : la recherche repart tout de suite, dans le même mode.
  await page.getByRole('button', { name: 'Rejouer en 3 contre 3' }).click();
  await page.getByRole('heading', { name: 'Recherche en cours…' }).waitFor();
  check('« Rejouer » relance aussitôt une recherche', (await game(() => window.__ravenfall === undefined)));
  await page.getByRole('button', { name: 'Annuler la recherche' }).click();
  await page.getByRole('button', { name: 'Retour' }).click();
  await page.getByRole('heading', { name: 'Ravenfall' }).waitFor();

  // ------------------------------------------------------------------- 5v5
  console.log('Partie 5v5');
  await page.getByRole('button', { name: /^Jouer/ }).click();
  await page.getByRole('radio', { name: /5 contre 5/ }).click();
  await page.getByRole('button', { name: 'Chercher une partie' }).click();
  check('en 5v5, la recherche annonce « 1 / 10 »', (await page.locator('.search-count').innerText()).replace(/\s+/g, ' ').includes('1 / 10'));
  await page.getByRole('heading', { name: 'Partie trouvée' }).waitFor({ timeout: 20000 });
  check('le 5v5 compte 10 joueurs : vous + 9 bots', (await page.locator('.roster-list li').count()) === 10 && (await page.locator('.roster-list li', { hasText: 'bot' }).count()) === 9);
  await page.getByRole('button', { name: 'Lancer maintenant' }).click();
  await page.getByRole('progressbar', { name: 'Points de vie' }).waitFor();
  check('la partie 5v5 a 10 héros, 5 par camp', await game(() => window.__ravenfall.sim.heroes.length === 10 && window.__ravenfall.sim.heroes.filter((h) => h.team === 'blue').length === 5));
  check('la barre de score annonce « premier à 30 »', (await page.locator('.match-goal').innerText()).includes('30'));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(shots, '21-partie-5v5.png') });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Abandonner la partie' }).click();
  await page.getByRole('heading', { name: 'Ravenfall' }).waitFor();
  check('abandonner ramène à l\'accueil et libère la partie', await game(() => window.__ravenfall === undefined));

  check('aucune erreur dans la console du navigateur pendant les parties à plusieurs', pageErrors.length === 0, pageErrors.join(' | '));

  // ------------------------------------------------------------- mouvement réduit
  console.log('Réglage « réduire les animations »');
  const shakeOf = (p) => p.evaluate(() => {
    const fx = window.__ravenfall.effects;
    fx.shake(1);
    return fx.shakeOffset(0.37);
  });
  const lively = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await lively.goto(baseUrl);
  await lively.getByRole('button', { name: /Lancer l.entraînement/ }).click();
  await lively.getByRole('progressbar', { name: 'Points de vie' }).waitFor();
  const livelyShake = await shakeOf(lively);
  await lively.close();
  const calm = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
  await calm.goto(baseUrl);
  await calm.getByRole('button', { name: /Lancer l.entraînement/ }).click();
  await calm.getByRole('progressbar', { name: 'Points de vie' }).waitFor();
  const calmShake = await shakeOf(calm);
  await calm.close();
  check('par défaut, un impact fait trembler l\'écran', Math.hypot(livelyShake.x, livelyShake.y) > 1, JSON.stringify(livelyShake));
  check('avec « réduire les animations », l\'écran ne tremble plus', calmShake.x === 0 && calmShake.y === 0, JSON.stringify(calmShake));

  // ------------------------------------------------------------- repli : sprites 3D introuvables
  console.log('Repli sans les sprites 3D');
  const bare = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const bareErrors = [];
  bare.on('pageerror', (e) => bareErrors.push(e.message));
  await bare.route('**/sprites/atlas.png', (route) => route.abort());
  await bare.goto(baseUrl);
  await bare.getByRole('button', { name: /Lancer l.entraînement/ }).click();
  await bare.getByRole('progressbar', { name: 'Points de vie' }).waitFor();
  const bareState = await bare.evaluate(() => ({ rendered: window.__ravenfall.renderedSprites, time: window.__ravenfall.sim.time }));
  await bare.waitForTimeout(400);
  const later = await bare.evaluate(() => window.__ravenfall.sim.time);
  check('sans l\'image des sprites 3D, le jeu démarre quand même avec l\'art procédural', bareState.rendered === 0 && later > bareState.time && bareErrors.length === 0, JSON.stringify({ ...bareState, later, bareErrors }));
  await bare.screenshot({ path: join(shots, '15-repli-procedural.png') });
  await bare.close();
} finally {
  await browser.close();
  server.close();
  rmSync(outDir, { recursive: true, force: true });
}

console.log(`\n${checks - failures.length}/${checks} vérifications réussies.`);
if (failures.length > 0) {
  console.log(`Échecs : ${failures.join(' ; ')}`);
  process.exit(1);
}
