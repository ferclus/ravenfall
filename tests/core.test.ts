import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CHAMPIONS, CORVANE } from '../src/core/abilities';
import type { ChampionDef } from '../src/core/abilities';
import { buildArena, ARENA_SIZE } from '../src/core/arena';
import { circleOverlapsBlocked, moveCircle, segmentClear } from '../src/core/collision';
import { TILE_SIZE, screenToWorld, worldToScreen } from '../src/core/iso';
import { Tile, tileCenter } from '../src/core/map';
import { findPath, nearestWalkableTile } from '../src/core/pathfinding';
import { Simulation, TICK_DT } from '../src/core/sim';

const arena = buildArena();

function runTicks(sim: Simulation, seconds: number): void {
  const n = Math.round(seconds / TICK_DT);
  for (let i = 0; i < n; i++) sim.tick(TICK_DT);
}

/** Cherche une tuile libre dont la tuile voisine de droite est un obstacle. */
function findWallOnRight(): { x: number; y: number } {
  for (let y = 0; y < ARENA_SIZE; y++) {
    for (let x = 0; x < ARENA_SIZE - 1; x++) {
      if (!arena.isBlockedTile(x, y) && arena.kindAt(x + 1, y) === Tile.Wall) return { x, y };
    }
  }
  throw new Error('aucun obstacle trouvé');
}

test('projection iso : aller-retour monde -> écran -> monde', () => {
  for (const [x, y] of [[0, 0], [100, 250], [3000, 1200], [5119, 5119]]) {
    const s = worldToScreen(x, y);
    const w = screenToWorld(s.x, s.y);
    assert.ok(Math.abs(w.x - x) < 1e-6 && Math.abs(w.y - y) < 1e-6, `(${x}, ${y})`);
  }
});

test('arène : dimensions et symétrie à 180°', () => {
  assert.equal(arena.width, ARENA_SIZE);
  assert.equal(arena.height, ARENA_SIZE);
  const m = ARENA_SIZE - 1;
  let asymmetric = 0;
  for (let y = 0; y < ARENA_SIZE; y++) {
    for (let x = 0; x < ARENA_SIZE; x++) {
      const a = arena.kindAt(x, y);
      const b = arena.kindAt(m - x, m - y);
      // Les bases changent de couleur par symétrie : on ne compare que « base » avec « base ».
      const isBase = (k: number): boolean => k === Tile.BaseBlue || k === Tile.BaseRed;
      if (a !== b && !(isBase(a) && isBase(b))) asymmetric++;
    }
  }
  assert.equal(asymmetric, 0, 'la carte doit être symétrique');
});

test('arène : génération déterministe', () => {
  const again = buildArena();
  assert.deepEqual(Array.from(again.tiles), Array.from(arena.tiles));
});

test('arène : points d’apparition libres et reliés entre eux par chemin', () => {
  for (const team of ['blue', 'red'] as const) {
    const s = arena.spawns[team];
    assert.equal(arena.isBlockedAt(s.x, s.y), false, `spawn ${team} bloqué`);
  }
  const path = findPath(arena, arena.spawns.blue, arena.spawns.red, 22);
  assert.ok(path && path.length > 0, 'les deux bases doivent être reliées');
});

test('arène : chaque voie relie les deux bases', () => {
  // Points de contrôle sur chaque voie (indices de tuile), parcourus dans l'ordre.
  const lanes: Record<string, Array<[number, number]>> = {
    haut: [[7, 40], [7, 7], [40, 7]],
    milieu: [[30, 49], [39, 40], [49, 30]],
    bas: [[40, 72], [72, 72], [72, 40]],
  };
  for (const [name, points] of Object.entries(lanes)) {
    let from = arena.spawns.blue;
    for (const [tx, ty] of [...points, [65, 14] as [number, number]]) {
      const to = tileCenter(tx, ty);
      assert.equal(arena.isBlockedAt(to.x, to.y), false, `voie ${name} : (${tx}, ${ty}) bloqué`);
      assert.ok(findPath(arena, from, to, 22), `voie ${name} : pas de chemin vers (${tx}, ${ty})`);
      from = to;
    }
  }
});

test('arène : densité d’obstacles raisonnable en jungle', () => {
  let walls = 0;
  let walkable = 0;
  for (let i = 0; i < arena.tiles.length; i++) {
    const k = arena.tiles[i];
    if (k === Tile.Wall) walls++;
    if (k === Tile.Jungle || k === Tile.Wall) walkable++;
  }
  const ratio = walls / walkable;
  assert.ok(ratio > 0.08 && ratio < 0.45, `ratio d'obstacles inattendu : ${ratio.toFixed(2)}`);
});

test('collision : un cercle ne peut pas entrer dans un obstacle et glisse le long du mur', () => {
  const t = findWallOnRight();
  const r = 22;
  const start = { x: (t.x + 0.5) * TILE_SIZE, y: (t.y + 0.5) * TILE_SIZE };
  // On pousse fort vers le mur (à droite) tout en descendant : on doit glisser, pas traverser.
  let p = start;
  for (let i = 0; i < 120; i++) p = moveCircle(arena, p, { x: 6, y: 1 }, r);
  assert.equal(circleOverlapsBlocked(arena, p, r - 0.01), false, 'le cercle ne doit pas chevaucher un mur');
  assert.ok(p.x <= (t.x + 1) * TILE_SIZE - r + 0.01, 'le cercle ne doit pas dépasser la face du mur');
});

test('collision : pas de traversée d’un mur à grande vitesse', () => {
  const t = findWallOnRight();
  const start = { x: (t.x + 0.5) * TILE_SIZE, y: (t.y + 0.5) * TILE_SIZE };
  const p = moveCircle(arena, start, { x: 3 * TILE_SIZE, y: 0 }, 22);
  assert.ok(p.x < (t.x + 1) * TILE_SIZE, 'le déplacement doit s’arrêter au mur');
});

test('collision : segmentClear détecte un obstacle sur la trajectoire', () => {
  const t = findWallOnRight();
  const a = { x: (t.x + 0.5) * TILE_SIZE, y: (t.y + 0.5) * TILE_SIZE };
  const b = { x: (t.x + 1.5) * TILE_SIZE, y: a.y };
  assert.equal(segmentClear(arena, a, b, 10), false);
  assert.equal(segmentClear(arena, a, { x: a.x - 20, y: a.y }, 10), true);
});

test('chemin : contourne les obstacles sans les traverser', () => {
  const from = arena.spawns.blue;
  const to = tileCenter(30, 20);
  const path = findPath(arena, from, to, 22);
  assert.ok(path, 'un chemin doit exister');
  let prev = from;
  for (const wp of path) {
    assert.ok(segmentClear(arena, prev, wp, 22 - 0.5), 'chaque segment du chemin doit être dégagé');
    prev = wp;
  }
});

test('chemin : une cible dans un obstacle est ramenée à la tuile libre la plus proche', () => {
  const t = findWallOnRight();
  const wall = tileCenter(t.x + 1, t.y);
  const near = nearestWalkableTile(arena, t.x + 1, t.y);
  assert.ok(near && !arena.isBlockedTile(near.x, near.y));
  const path = findPath(arena, arena.spawns.blue, wall, 22);
  assert.ok(path, 'un chemin vers la tuile voisine doit exister');
  const last = path[path.length - 1];
  assert.equal(circleOverlapsBlocked(arena, last, 22 - 0.01), false);
});

test('chemin : cible hors de la carte -> aucun chemin ou position valide', () => {
  const path = findPath(arena, arena.spawns.blue, { x: -5000, y: -5000 }, 22);
  if (path) {
    const last = path[path.length - 1];
    assert.equal(arena.isBlockedAt(last.x, last.y), false);
  }
});

test('simulation : le héros rejoint sa destination', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const target = tileCenter(30, 49);
  assert.deepEqual(sim.apply({ type: 'move', heroId: hero.id, target }), { ok: true });
  runTicks(sim, 15);
  assert.ok(Math.hypot(hero.pos.x - target.x, hero.pos.y - target.y) < 2, 'le héros doit être arrivé');
  assert.equal(hero.path.length, 0);
});

test('simulation : la vitesse de déplacement est respectée', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const start = { ...hero.pos };
  sim.apply({ type: 'move', heroId: hero.id, target: { x: start.x + 1500, y: start.y - 1500 } });
  runTicks(sim, 1);
  const travelled = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  assert.ok(Math.abs(travelled - hero.moveSpeed) < hero.moveSpeed * 0.06, `distance en 1 s : ${travelled.toFixed(1)}`);
});

test('simulation : un héros ne traverse jamais un obstacle', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const targets = [tileCenter(30, 20), tileCenter(60, 60), tileCenter(14, 30), tileCenter(50, 14)];
  for (const target of targets) {
    sim.apply({ type: 'move', heroId: hero.id, target });
    for (let i = 0; i < 60 * 12; i++) {
      sim.tick(TICK_DT);
      assert.equal(circleOverlapsBlocked(arena, hero.pos, hero.radius - 0.01), false);
    }
  }
});

test('simulation : commandes invalides rejetées', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  assert.deepEqual(sim.apply({ type: 'move', heroId: 'inconnu', target: { x: 0, y: 0 } }), { ok: false, reason: 'unknown_hero' });
  assert.deepEqual(sim.apply({ type: 'move', heroId: hero.id, target: { x: NaN, y: 0 } }), { ok: false, reason: 'invalid' });
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: { x: Infinity, y: 0 } }), { ok: false, reason: 'invalid' });
});

test('simulation : un champion qui n’a pas la compétence demandée la voit refusée', () => {
  const partial: ChampionDef = { ...CORVANE, id: 'test-partiel', abilities: { Q: CORVANE.abilities.Q } };
  (CHAMPIONS as Record<string, ChampionDef>)[partial.id] = partial;
  try {
    const sim = new Simulation(arena);
    const hero = sim.spawnHero(partial.id, 'blue');
    for (const slot of ['W', 'E', 'R'] as const) {
      assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot, aim: { x: 0, y: 0 } }), { ok: false, reason: 'no_ability' });
    }
    assert.equal(hero.mana, hero.maxMana, 'un refus ne coûte rien');
  } finally {
    delete (CHAMPIONS as Record<string, ChampionDef>)[partial.id];
  }
});

test('compétence Q : coûte du mana, se recharge et refuse un second lancer immédiat', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const aim = { x: hero.pos.x + 500, y: hero.pos.y - 500 };
  const manaBefore = hero.mana;
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim }), { ok: true });
  assert.ok(hero.mana < manaBefore, 'le mana doit baisser');
  assert.ok(hero.cooldowns.Q > 0);
  assert.equal(sim.projectiles.length, 1);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim }), { ok: false, reason: 'cooldown' });
  runTicks(sim, 4);
  assert.equal(hero.cooldowns.Q, 0);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim }), { ok: true });
});

test('compétence Q : refus si mana insuffisant', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  hero.mana = 10;
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: { x: 0, y: 0 } }), { ok: false, reason: 'no_mana' });
  assert.equal(sim.projectiles.length, 0);
});

test('compétence Q : touche un mannequin, inflige les dégâts et disparaît', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const dummy = sim.addDummy({ x: hero.pos.x + 400, y: hero.pos.y });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: dummy.pos });
  runTicks(sim, 1);
  assert.ok(dummy.hp < dummy.maxHp, 'le mannequin doit avoir perdu des PV');
  assert.equal(sim.projectiles.length, 0, 'le projectile doit avoir disparu');
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.type === 'damage' && e.targetId === dummy.id));
  assert.ok(events.some((e) => e.type === 'projectile_end' && e.reason === 'hit'));
  assert.equal(sim.drainEvents().length, 0, 'drainEvents vide la file');
});

test('compétence Q : un projectile s’arrête sur un obstacle', () => {
  const sim = new Simulation(arena);
  const t = findWallOnRight();
  const hero = sim.spawnHero('corvane', 'blue');
  hero.pos.x = (t.x + 0.5) * TILE_SIZE;
  hero.pos.y = (t.y + 0.5) * TILE_SIZE;
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: { x: hero.pos.x + 500, y: hero.pos.y } });
  runTicks(sim, 1);
  const end = sim.drainEvents().find((e) => e.type === 'projectile_end');
  assert.ok(end && end.type === 'projectile_end' && end.reason === 'wall');
  assert.ok(end.pos.x < (t.x + 1) * TILE_SIZE + TILE_SIZE, 'le projectile ne traverse pas le mur');
});

test('compétence Q : portée maximale', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  // Direction dégagée : le long de la voie du milieu, vers la base rouge.
  hero.pos = tileCenter(30, 49);
  hero.prevPos = { ...hero.pos };
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: { x: hero.pos.x + 1000, y: hero.pos.y - 1000 } });
  runTicks(sim, 2);
  const end = sim.drainEvents().find((e) => e.type === 'projectile_end');
  assert.ok(end && end.type === 'projectile_end');
  assert.ok(end.reason === 'range' || end.reason === 'wall');
});

test('mannequin : mort puis réapparition', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  const dummy = sim.addDummy({ x: hero.pos.x + 300, y: hero.pos.y }, { maxHp: 80 });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: dummy.pos });
  runTicks(sim, 0.5);
  assert.equal(dummy.alive, false);
  runTicks(sim, 3.2);
  assert.equal(dummy.alive, true);
  assert.equal(dummy.hp, dummy.maxHp);
});

test('outil d’entraînement : trainingHurt retire de la vie, qui se régénère ensuite', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  sim.trainingHurt(hero.id, 120);
  assert.equal(hero.hp, hero.maxHp - 120, 'dégâts purs : aucune résistance ne s’applique');
  assert.equal(hero.alive, true);
  runTicks(sim, 2);
  assert.ok(hero.hp > hero.maxHp - 120);
});

test('outil d’entraînement : trainingHurt peut tuer le héros', () => {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  sim.trainingHurt(hero.id, 10_000);
  assert.equal(hero.alive, false);
  assert.equal(hero.hp, 0);
  assert.equal(hero.deaths, 1);
});
