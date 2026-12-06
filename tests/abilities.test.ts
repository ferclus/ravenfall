import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CHAMPIONS, CORVANE } from '../src/core/abilities';
import type { ChampionDef, DashDef } from '../src/core/abilities';
import { buildArena } from '../src/core/arena';
import { circleOverlapsBlocked } from '../src/core/collision';
import { effectiveMoveSpeed, mitigate } from '../src/core/combat';
import type { Hero } from '../src/core/entities';
import { tileCenter } from '../src/core/map';
import type { Vec2 } from '../src/core/math';
import { Simulation, TICK_DT } from '../src/core/sim';
import type { SimEvent } from '../src/core/sim';

const arena = buildArena();

/** Avance de `seconds` secondes et renvoie tous les événements survenus. */
function run(sim: Simulation, seconds: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    sim.tick(TICK_DT);
    out.push(...sim.drainEvents());
  }
  return out;
}

function place(hero: Hero, pos: Vec2): void {
  hero.pos = { ...pos };
  hero.prevPos = { ...pos };
}

/** Un héros bleu posé sur la voie du milieu. */
function setup() {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  place(hero, tileCenter(30, 49));
  return { sim, hero };
}

const at = (from: Vec2, angle: number, distance: number): Vec2 => ({
  x: from.x + Math.cos(angle) * distance,
  y: from.y + Math.sin(angle) * distance,
});

/** Distance (par pas de 4 unités) avant de rencontrer un obstacle dans une direction, plafonnée à `max`. */
function distanceToWall(from: Vec2, angle: number, max: number): number {
  for (let d = 0; d <= max; d += 4) {
    const p = at(from, angle, d);
    if (arena.isBlockedAt(p.x, p.y)) return d;
  }
  return max;
}

/** Une direction (en radians) dégagée sur au moins `length` unités autour de `from`. */
function openAngle(from: Vec2, length: number): number {
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    if (distanceToWall(from, angle, length + 60) >= length + 60) return angle;
  }
  throw new Error('Aucune direction dégagée autour du point de test.');
}

/** Une direction qui mène à un mur situé entre `min` et `max` unités. */
function wallAngle(from: Vec2, min: number, max: number): { angle: number; distance: number } {
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2;
    const distance = distanceToWall(from, angle, max + 1);
    if (distance >= min && distance <= max) return { angle, distance };
  }
  throw new Error('Aucun mur à la bonne distance autour du point de test.');
}

const damages = (events: SimEvent[], targetId: string) =>
  events.flatMap((e) => (e.type === 'damage' && e.targetId === targetId ? [e] : []));

// ------------------------------------------------------------------- passive

test('passive : la troisième attaque de base consécutive ajoute 45 dégâts magiques', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 400);
  const dummy = sim.addDummy(at(hero.pos, angle, 400), { maxHp: 5000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });

  const events = run(sim, 3.5); // attaques vers 0 s, 1,18 s et 2,35 s
  const hits = damages(events, dummy.id).map((e) => [e.amount, e.damageType]);
  assert.deepEqual(hits, [
    [58, 'physical'],
    [58, 'physical'],
    [58, 'physical'],
    [45, 'magic'],
  ]);
  assert.equal(events.filter((e) => e.type === 'passive').length, 1);
  assert.equal(hero.passiveStacks, 0, 'le cycle repart de zéro après le déclenchement');
});

test('passive : le bonus subit la résistance magique de la cible', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 400), { maxHp: 5000, magicResist: 100 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  const magic = damages(run(sim, 3.5), dummy.id).filter((e) => e.damageType === 'magic');
  assert.deepEqual(
    magic.map((e) => e.amount),
    [mitigate(45, 'magic', 0, 100)],
  );
});

test('passive : changer de cible remet le compte à zéro', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 400);
  const a = sim.addDummy(at(hero.pos, angle, 400), { maxHp: 5000 });
  const b = sim.addDummy(at(hero.pos, angle + 0.3, 400), { maxHp: 5000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: a.id });
  run(sim, 1.5); // deux coups sur A
  assert.equal(hero.passiveStacks, 2);

  sim.apply({ type: 'attack', heroId: hero.id, targetId: b.id });
  const events = run(sim, 1.1); // le troisième coup part sur B
  assert.equal(events.filter((e) => e.type === 'passive').length, 0, 'pas de bonus : ce n’est pas la même cible');
  assert.equal(hero.passiveStacks, 1);
  assert.equal(hero.passiveTargetId, b.id);
});

test('passive : le cycle s’éteint après 4 secondes sans frapper', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 400), { maxHp: 5000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  run(sim, 1.5);
  assert.equal(hero.passiveStacks, 2);

  sim.apply({ type: 'stop', heroId: hero.id });
  run(sim, 3.5);
  assert.equal(hero.passiveStacks, 2, 'encore dans le délai');
  run(sim, 1);
  assert.equal(hero.passiveStacks, 0);
  assert.equal(hero.passiveTargetId, null);
});

test('passive : la mort remet le compte à zéro', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 400), { maxHp: 5000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  run(sim, 1.5);
  assert.equal(hero.passiveStacks, 2);
  sim.trainingHurt(hero.id, 99999);
  assert.equal(hero.passiveStacks, 0);
});

test('passive : au corps à corps, le bonus part avec le coup', () => {
  const melee: ChampionDef = { ...CORVANE, id: 'test-melee', stats: { ...CORVANE.stats, missileSpeed: 0, attackRange: 150 } };
  (CHAMPIONS as Record<string, ChampionDef>)[melee.id] = melee;
  try {
    const sim = new Simulation(arena);
    const hero = sim.spawnHero(melee.id, 'blue');
    place(hero, tileCenter(30, 49));
    const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 200), 120), { maxHp: 5000 });
    sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
    const hits = damages(run(sim, 3), dummy.id).map((e) => [e.amount, e.damageType]);
    assert.deepEqual(hits, [
      [58, 'physical'],
      [58, 'physical'],
      [58, 'physical'],
      [45, 'magic'],
    ]);
  } finally {
    delete (CHAMPIONS as Record<string, ChampionDef>)[melee.id];
  }
});

// ------------------------------------------------------------- W : le bond

test('W : un bond de 450 unités vers le curseur, à vitesse finie (pas une téléportation)', () => {
  const { sim, hero } = setup();
  const start = { ...hero.pos };
  const angle = openAngle(start, 450);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, 900) }), { ok: true });

  sim.tick();
  const firstStep = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  const speed = (CORVANE.abilities.W as DashDef).speed;
  assert.ok(firstStep > 0 && firstStep <= speed * TICK_DT + 1e-6, `un tick : ${firstStep.toFixed(1)} unités`);
  assert.ok(hero.dash !== null, 'le bond est en cours');

  const events = run(sim, 0.5);
  const moved = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  assert.ok(Math.abs(moved - 450) < 1, `distance parcourue : ${moved.toFixed(1)}`);
  assert.equal(hero.dash, null);
  assert.equal(events.filter((e) => e.type === 'dash_end').length, 1);
  // Direction : le héros est bien parti vers le point visé.
  const dir = Math.atan2(hero.pos.y - start.y, hero.pos.x - start.x);
  assert.ok(Math.abs(Math.atan2(Math.sin(dir - angle), Math.cos(dir - angle))) < 1e-6);
});

test('W : le bond s’arrête au curseur s’il est proche, mais jamais à moins de 100 unités', () => {
  for (const [aimDistance, expected] of [
    [250, 250],
    [20, 100],
  ] as const) {
    const { sim, hero } = setup();
    const start = { ...hero.pos };
    const angle = openAngle(start, 450);
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, aimDistance) });
    run(sim, 0.5);
    const moved = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
    assert.ok(Math.abs(moved - expected) < 1, `visé à ${aimDistance} : ${moved.toFixed(1)}`);
  }
});

test('W : un mur arrête le bond, le héros ne le traverse pas', () => {
  const { sim, hero } = setup();
  const start = { ...hero.pos };
  const { angle, distance } = wallAngle(start, 160, 380);
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, 450) });
  const events = run(sim, 0.6);

  const moved = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  assert.ok(moved < distance, `arrêté avant le mur : ${moved.toFixed(0)} < ${distance}`);
  assert.ok(moved < 449, 'n’a pas parcouru toute la distance');
  assert.equal(circleOverlapsBlocked(arena, hero.pos, hero.radius), false);
  assert.equal(hero.dash, null, 'le bond est terminé, pas bloqué à jamais');
  assert.equal(events.filter((e) => e.type === 'dash_end').length, 1);
});

test('W : pendant le bond, le héros n’attaque pas ; la poursuite reprend ensuite', () => {
  const { sim, hero } = setup();
  const start = { ...hero.pos };
  const angle = openAngle(start, 450);
  const dummy = sim.addDummy(at(start, angle + Math.PI, 300), { maxHp: 5000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  run(sim, 1.1); // première attaque partie ; la suivante est due dans ~0,08 s, donc pendant le bond

  sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, 450) });
  assert.equal(hero.attackTarget, dummy.id, 'le bond ne fait pas oublier la cible');
  assert.ok(hero.attackTimer < 0.1, 'sans le bond, une attaque partirait tout de suite');

  const during = run(sim, 0.2);
  assert.equal(during.filter((e) => e.type === 'attack').length, 0, 'aucune attaque pendant le bond');
  assert.ok(hero.dash !== null, 'le bond dure encore');

  const after = run(sim, 4);
  assert.ok(after.filter((e) => e.type === 'attack').length >= 1, 'il a repris la poursuite et attaqué');
});

test('W : un ordre de déplacement donné pendant le bond attend la fin du bond', () => {
  const { sim, hero } = setup();
  const start = { ...hero.pos };
  const angle = openAngle(start, 450);
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, 450) });
  const order = sim.apply({ type: 'move', heroId: hero.id, target: at(start, angle + Math.PI, 300) });
  assert.deepEqual(order, { ok: true }, 'l’ordre est accepté');

  const events: SimEvent[] = [];
  while (hero.dash) {
    sim.tick();
    events.push(...sim.drainEvents());
  }
  const moved = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  assert.ok(Math.abs(moved - 450) < 1, `le bond n’a pas été dévié : ${moved.toFixed(1)}`);

  run(sim, 0.5);
  const back = Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y);
  assert.ok(back < 450 - 50, 'ensuite il obéit à l’ordre de déplacement');
});

test('W : contre un mur, le bond se termine aussitôt au lieu de peser jusqu’au bout', () => {
  const { sim, hero } = setup();
  const start = { ...hero.pos };
  const { angle } = wallAngle(start, 160, 300);
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(start, angle, 450) });
  let ticks = 0;
  while (hero.dash && ticks < 120) {
    sim.tick();
    ticks++;
  }
  const full = Math.ceil(450 / 1800 / TICK_DT); // durée d'un bond libre : 15 ticks
  assert.ok(ticks < full - 3, `terminé en ${ticks} ticks, un bond libre en dure ${full}`);
});

test('W : coûte 50 de mana et ne peut pas être relancé avant 9 secondes', () => {
  const { sim, hero } = setup();
  const aim = at(hero.pos, openAngle(hero.pos, 450), 450);
  const mana = hero.mana;
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim }), { ok: true });
  assert.equal(hero.mana, mana - 50);
  run(sim, 1);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim }), { ok: false, reason: 'cooldown' });
  run(sim, 8.1);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim }), { ok: true });
});

// ----------------------------------------------------- E : zone et ralentissement

test('E : la zone éclate après 0,6 s, pas avant, et touche ce qui est dedans', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 600);
  const dummy = sim.addDummy(at(hero.pos, angle, 500), { maxHp: 5000 });
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: dummy.pos }), { ok: true });
  assert.equal(sim.zones.length, 1);

  const before = run(sim, 0.5);
  assert.equal(damages(before, dummy.id).length, 0, 'rien avant le délai');
  assert.equal(dummy.hp, 5000);

  const after = run(sim, 0.2);
  assert.deepEqual(
    damages(after, dummy.id).map((e) => [e.amount, e.damageType]),
    [[70, 'magic']],
  );
  const end = after.find((e) => e.type === 'zone_end');
  assert.ok(end && end.type === 'zone_end' && end.hits === 1);
  assert.equal(sim.zones.length, 0);
});

test('E : la zone se pose au plus à 700 unités, dans la direction visée', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 700);
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: at(hero.pos, angle, 2000) });
  const zone = sim.zones[0];
  assert.ok(Math.abs(Math.hypot(zone.pos.x - hero.pos.x, zone.pos.y - hero.pos.y) - 700) < 1e-6);
  const dir = Math.atan2(zone.pos.y - hero.pos.y, zone.pos.x - hero.pos.x);
  assert.ok(Math.abs(Math.atan2(Math.sin(dir - angle), Math.cos(dir - angle))) < 1e-6);
});

test('E : le bord de la zone compte (rayon 170 + rayon de la cible), un pas de plus et c’est raté', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const center = at(hero.pos, angle, 500);
  const inside = sim.addDummy(at(center, angle + Math.PI / 2, 170 + 28 - 1), { maxHp: 5000 });
  const outside = sim.addDummy(at(center, angle - Math.PI / 2, 170 + 28 + 1), { maxHp: 5000 });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  const events = run(sim, 0.7);
  assert.equal(damages(events, inside.id).length, 1);
  assert.equal(damages(events, outside.id).length, 0);
});

test('E : touche tous les ennemis dedans, jamais les alliés', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const center = at(hero.pos, angle, 500);
  const d1 = sim.addDummy(at(center, 0, 60), { maxHp: 5000 });
  const d2 = sim.addDummy(at(center, 2, 90), { maxHp: 5000 });
  const ally = sim.spawnHero('corvane', 'blue');
  place(ally, at(center, 4, 50));
  const enemy = sim.spawnHero('corvane', 'red');
  place(enemy, at(center, 1, 40));

  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  const events = run(sim, 0.7);
  for (const hit of [d1, d2, enemy]) assert.equal(damages(events, hit.id).length, 1, hit.id);
  assert.equal(damages(events, ally.id).length, 0, 'un allié n’est jamais touché');
  assert.equal(ally.hp, ally.maxHp);
  const end = events.find((e) => e.type === 'zone_end');
  assert.ok(end && end.type === 'zone_end' && end.hits === 3);
});

test('E : ralentit un héros ennemi de 40 % pendant 2 s, sans s’empiler', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const center = at(hero.pos, angle, 500);
  const enemy = sim.spawnHero('corvane', 'red');
  place(enemy, center);

  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  const events = run(sim, 0.7);
  assert.equal(events.filter((e) => e.type === 'slow').length, 1);
  assert.equal(enemy.slows.length, 1);
  assert.ok(Math.abs(effectiveMoveSpeed(enemy) - enemy.moveSpeed * 0.6) < 1e-9);

  // Un second éclatement rafraîchit la durée au lieu d'ajouter un second ralentissement.
  hero.cooldowns.E = 0;
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  run(sim, 0.7);
  assert.equal(enemy.slows.length, 1);
  assert.ok(enemy.slows[0].remaining > 1.9, 'durée rafraîchie');

  run(sim, 2.1);
  assert.equal(enemy.slows.length, 0, 'le ralentissement prend fin');
  assert.equal(effectiveMoveSpeed(enemy), enemy.moveSpeed);
});

test('ralentissement : il agit vraiment sur la vitesse de marche', () => {
  const { hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const walk = (slowed: boolean): number => {
    const s = new Simulation(arena);
    const h = s.spawnHero('corvane', 'red');
    place(h, hero.pos);
    if (slowed) h.slows.push({ amount: 0.4, remaining: 10, abilityId: 'test' });
    s.apply({ type: 'move', heroId: h.id, target: at(hero.pos, angle, 700) });
    run(s, 1);
    return Math.hypot(h.pos.x - hero.pos.x, h.pos.y - hero.pos.y);
  };
  const normal = walk(false);
  const slowed = walk(true);
  assert.ok(Math.abs(normal - 330) < 2, `normal : ${normal.toFixed(1)}`);
  assert.ok(Math.abs(slowed - 198) < 2, `ralenti : ${slowed.toFixed(1)}`);
});

test('ralentissement : le plus fort compte, jamais de cumul, jamais à l’arrêt complet', () => {
  assert.equal(effectiveMoveSpeed({ moveSpeed: 330, slows: [] }), 330);
  assert.ok(Math.abs(effectiveMoveSpeed({ moveSpeed: 330, slows: [{ amount: 0.4 }, { amount: 0.2 }] }) - 198) < 1e-9);
  assert.ok(Math.abs(effectiveMoveSpeed({ moveSpeed: 330, slows: [{ amount: 5 }] }) - 33) < 1e-9, 'au moins 10 % de la vitesse');
});

test('E : un mannequin encaisse les dégâts sans être ralenti (il ne bouge pas)', () => {
  const { sim, hero } = setup();
  const center = at(hero.pos, openAngle(hero.pos, 800), 500);
  const dummy = sim.addDummy(center, { maxHp: 5000 });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  const events = run(sim, 0.7);
  assert.equal(damages(events, dummy.id).length, 1);
  assert.equal(events.filter((e) => e.type === 'slow').length, 0);
});

test('E : la zone éclate même si son lanceur est tombé entre-temps, et l’élimination lui est comptée', () => {
  const { sim, hero } = setup();
  const center = at(hero.pos, openAngle(hero.pos, 800), 500);
  const enemy = sim.spawnHero('corvane', 'red');
  place(enemy, center);
  enemy.hp = 20;

  sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim: center });
  sim.trainingHurt(hero.id, 99999);
  assert.equal(hero.alive, false);
  const events = run(sim, 0.7);
  assert.equal(enemy.alive, false, 'la zone a quand même éclaté');
  assert.ok(events.some((e) => e.type === 'death' && e.id === enemy.id && e.killerId === hero.id));
  assert.equal(hero.kills, 1);
});

// ------------------------------------------------------------- R : cible choisie

test('R : sans cible valide, refus net, sans coût ni recharge', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 300), { maxHp: 5000 });
  const ally = sim.spawnHero('corvane', 'blue');
  const mana = hero.mana;

  const refused = (targetId: string | undefined) =>
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: dummy.pos, targetId });
  assert.deepEqual(refused(undefined), { ok: false, reason: 'invalid_target' });
  assert.deepEqual(refused('inconnu'), { ok: false, reason: 'invalid_target' });
  assert.deepEqual(refused(ally.id), { ok: false, reason: 'invalid_target' }, 'jamais sur un allié');
  assert.equal(hero.mana, mana);
  assert.equal(hero.cooldowns.R, 0);
  assert.equal(sim.missiles.length, 0);
});

test('R : trop loin, refus sans coût ; à portée, c’est accepté', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const far = sim.addDummy(at(hero.pos, angle, 650 + 28 + 5), { maxHp: 5000 });
  const edge = sim.addDummy(at(hero.pos, angle + 0.4, 650 + 28 - 5), { maxHp: 5000 });
  const mana = hero.mana;
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: far.pos, targetId: far.id }), {
    ok: false,
    reason: 'out_of_range',
  });
  assert.equal(hero.mana, mana);
  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: edge.pos, targetId: edge.id }), { ok: true });
  assert.equal(hero.mana, mana - 100);
  assert.equal(hero.cooldowns.R, 40);
});

test('R : 150 dégâts magiques + 35 % de la vie manquante de la cible', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 400), { maxHp: 1000 });
  dummy.hp = 400; // il manque 600 PV : 150 + 0,35 × 600 = 360
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: dummy.pos, targetId: dummy.id });
  assert.equal(sim.missiles.length, 1);
  assert.equal(sim.missiles[0].abilityId, 'corvane-r');

  const hit = damages(run(sim, 1), dummy.id);
  assert.deepEqual(
    hit.map((e) => [e.amount, e.damageType]),
    [[360, 'magic']],
  );
  assert.equal(dummy.hp, 40);
});

test('R : la résistance magique de la cible s’applique au total', () => {
  const { sim, hero } = setup();
  const dummy = sim.addDummy(at(hero.pos, openAngle(hero.pos, 400), 400), { maxHp: 1000, magicResist: 100 });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: dummy.pos, targetId: dummy.id });
  const hit = damages(run(sim, 1), dummy.id);
  assert.equal(hit[0].amount, mitigate(150, 'magic', 0, 100), 'cible en pleine forme : aucune vie manquante');
});

test('R : ne rate jamais une cible qui s’enfuit', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const enemy = sim.spawnHero('corvane', 'red');
  place(enemy, at(hero.pos, angle, 500));
  sim.apply({ type: 'move', heroId: enemy.id, target: at(hero.pos, angle, 800) });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: enemy.pos, targetId: enemy.id });
  const events = run(sim, 1.5);
  assert.equal(damages(events, enemy.id).length, 1);
  assert.ok(events.some((e) => e.type === 'missile_end' && e.reason === 'hit'));
});

test('R : si la cible tombe avant l’impact, le vol de corbeaux disparaît sans rien infliger', () => {
  const { sim, hero } = setup();
  const enemy = sim.spawnHero('corvane', 'red');
  place(enemy, at(hero.pos, openAngle(hero.pos, 800), 600));
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim: enemy.pos, targetId: enemy.id });
  sim.trainingHurt(enemy.id, 99999);
  const events = run(sim, 1);
  assert.ok(events.some((e) => e.type === 'missile_end' && e.reason === 'lost'));
  assert.equal(sim.missiles.length, 0);
  assert.equal(hero.kills, 0, 'sans source : l’élimination ne lui revient pas');
});

// ---------------------------------------------------------------- l'ensemble

test('le kit : Q, W, E et R s’enchaînent avec le mana de départ', () => {
  const { sim, hero } = setup();
  const angle = openAngle(hero.pos, 800);
  const dummy = sim.addDummy(at(hero.pos, angle, 450), { maxHp: 5000 });
  const aim = dummy.pos;
  const results = [
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim }),
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'E', aim }),
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'R', aim, targetId: dummy.id }),
    sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(hero.pos, angle + Math.PI, 300) }),
  ];
  for (const r of results) assert.deepEqual(r, { ok: true });
  assert.ok(hero.mana >= 0);
  assert.equal(hero.mana, 320 - 40 - 60 - 100 - 50);
});

test('un héros à terre ne lance aucune compétence', () => {
  const { sim, hero } = setup();
  sim.trainingHurt(hero.id, 99999);
  for (const slot of ['Q', 'W', 'E', 'R'] as const) {
    assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot, aim: hero.pos }), { ok: false, reason: 'dead' });
  }
});

test('mourir en plein bond, ralenti ou en plein cycle de passive remet tout à zéro', () => {
  const { sim, hero } = setup();
  hero.slows.push({ amount: 0.4, remaining: 5, abilityId: 'x' });
  hero.passiveStacks = 2;
  hero.passiveTargetId = 'dummy-x';
  hero.passiveTimer = 3;
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'W', aim: at(hero.pos, openAngle(hero.pos, 450), 450) });
  assert.ok(hero.dash);
  sim.trainingHurt(hero.id, 99999);
  assert.equal(hero.dash, null);
  assert.deepEqual(hero.slows, []);
  assert.equal(hero.passiveStacks, 0);
  run(sim, 5.2); // réapparition
  assert.equal(hero.alive, true);
  assert.equal(hero.dash, null);
  assert.deepEqual(hero.slows, []);
});

test('les descriptions du kit citent les vrais chiffres (elles ne dérivent pas des données)', () => {
  const a = CORVANE.abilities;
  const text = (s: string) => s.replace(/ /g, ' ');
  const q = a.Q;
  const w = a.W;
  const e = a.E;
  const r = a.R;
  assert.ok(q && q.kind === 'skillshot' && text(q.description).includes(String(q.damage)));
  assert.ok(w && w.kind === 'dash' && text(w.description).includes(String(w.distance)));
  assert.ok(e && e.kind === 'zone' && text(e.description).includes(String(e.damage)) && text(e.description).includes(String((e.slow?.amount ?? 0) * 100)) && text(e.description).includes(String(e.slow?.duration)) && text(e.description).includes(String(e.delay).replace('.', ',')));
  assert.ok(r && r.kind === 'targeted' && text(r.description).includes(String(r.damage)) && text(r.description).includes(String(r.missingHpRatio * 100)));
  const p = CORVANE.passive;
  assert.ok(p && text(p.description).includes(String(p.bonusDamage)));
});
