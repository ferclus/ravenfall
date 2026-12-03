import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildArena } from '../src/core/arena';
import { inAttackRange, mitigate, resistMultiplier } from '../src/core/combat';
import { tileCenter } from '../src/core/map';
import { DUMMY_RESPAWN, HERO_RESPAWN, Simulation, TICK_DT } from '../src/core/sim';
import type { SimEvent } from '../src/core/sim';
import { createTraining } from '../src/core/training';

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

/** Un héros bleu posé sur la voie du milieu, avec de la place autour de lui. */
function duelSetup() {
  const sim = new Simulation(arena);
  const hero = sim.spawnHero('corvane', 'blue');
  hero.pos = tileCenter(30, 49);
  hero.prevPos = { ...hero.pos };
  return { sim, hero };
}

const near = (hero: { pos: { x: number; y: number } }, dx: number, dy = 0) => ({ x: hero.pos.x + dx, y: hero.pos.y + dy });

// ------------------------------------------------------------------ formules

test('résistances : 100 / (100 + résistance), jamais plus de ×2 en négatif', () => {
  assert.equal(resistMultiplier(0), 1);
  assert.equal(resistMultiplier(100), 0.5);
  assert.equal(resistMultiplier(300), 0.25);
  assert.equal(resistMultiplier(-100), 1.5);
  assert.ok(resistMultiplier(-1_000_000) < 2);
});

test('dégâts : l’armure réduit le physique, la résistance magique réduit le magique, le pur ignore tout', () => {
  assert.equal(mitigate(100, 'physical', 100, 0), 50);
  assert.equal(mitigate(100, 'physical', 0, 100), 100, 'la résistance magique ne protège pas du physique');
  assert.equal(mitigate(100, 'magic', 0, 100), 50);
  assert.equal(mitigate(100, 'magic', 100, 0), 100, 'l’armure ne protège pas du magique');
  assert.equal(mitigate(100, 'true', 500, 500), 100);
  assert.equal(mitigate(85, 'magic', 0, 40), 61, 'arrondi à l’entier : 85 × 100/140 = 60,7');
});

test('dégâts : au moins 1 quand un coup devrait toucher, rien pour une valeur nulle ou invalide', () => {
  assert.equal(mitigate(1, 'physical', 10_000, 0), 1);
  for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(mitigate(bad, 'physical', 0, 0), 0, String(bad));
});

test('portée : on peut frapper le bord d’une cible, pas seulement son centre', () => {
  const from = { x: 0, y: 0 };
  assert.equal(inAttackRange(from, 100, { pos: { x: 128, y: 0 }, radius: 28 }), true);
  assert.equal(inAttackRange(from, 100, { pos: { x: 129, y: 0 }, radius: 28 }), false);
});

// ----------------------------------------------------------------- commandes

test('attaque : refus d’une cible inconnue, alliée, morte ou invalide', () => {
  const { sim, hero } = duelSetup();
  const ally = sim.spawnHero('corvane', 'blue');
  const enemy = sim.spawnHero('corvane', 'red');
  const reason = (targetId: string) => sim.apply({ type: 'attack', heroId: hero.id, targetId });

  assert.deepEqual(reason('nimporte-quoi'), { ok: false, reason: 'invalid_target' });
  assert.deepEqual(reason(ally.id), { ok: false, reason: 'invalid_target' }, 'pas de tir allié');
  assert.deepEqual(reason(hero.id), { ok: false, reason: 'invalid_target' }, 'pas de coup sur soi-même');
  assert.deepEqual(sim.apply({ type: 'attack', heroId: hero.id, targetId: 42 as unknown as string }), { ok: false, reason: 'invalid_target' });

  sim.trainingHurt(enemy.id, 10_000);
  assert.deepEqual(reason(enemy.id), { ok: false, reason: 'invalid_target' }, 'cible déjà morte');
  assert.equal(hero.attackTarget, null, 'un refus ne laisse aucune cible');
});

test('attaque : un ordre de déplacement ou d’arrêt annule la poursuite', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400));

  assert.deepEqual(sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id }), { ok: true });
  assert.equal(hero.attackTarget, dummy.id);
  assert.deepEqual(sim.apply({ type: 'move', heroId: hero.id, target: tileCenter(30, 50) }), { ok: true });
  assert.equal(hero.attackTarget, null);

  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  sim.apply({ type: 'stop', heroId: hero.id });
  assert.equal(hero.attackTarget, null);
  assert.equal(hero.path.length, 0);
});

// ------------------------------------------------------------- attaque de base

test('attaque de base : à portée, le héros tire un missile qui inflige ses dégâts physiques', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400));
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });

  const events = run(sim, 1);
  assert.ok(events.some((e) => e.type === 'attack' && e.attackerId === hero.id && e.targetId === dummy.id));
  assert.ok(events.some((e) => e.type === 'missile_spawn'));
  assert.ok(events.some((e) => e.type === 'missile_end' && e.reason === 'hit'));

  assert.equal(dummy.maxHp - dummy.hp, hero.attackDamage, 'dégâts bruts : le mannequin n’a aucune résistance');
  const damage = events.find((e) => e.type === 'damage');
  assert.ok(damage && damage.type === 'damage');
  assert.equal(damage.damageType, 'physical');
  assert.equal(damage.sourceId, hero.id);
  assert.equal(sim.missiles.length, 0, 'le missile a disparu après l’impact');
  assert.equal(hero.moving, false, 'à portée, le héros ne bouge pas');
});

test('attaque de base : l’armure réduit les dégâts', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400), { armor: 100 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  run(sim, 1);
  assert.equal(dummy.maxHp - dummy.hp, hero.attackDamage / 2);
});

test('attaque de base : la cadence suit les attaques par seconde', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400), { maxHp: 1_000_000 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });

  const times: number[] = [];
  for (let i = 0; i < Math.round(10 / TICK_DT); i++) {
    sim.tick(TICK_DT);
    for (const e of sim.drainEvents()) if (e.type === 'attack') times.push(sim.time);
  }
  assert.ok(times.length >= 8 && times.length <= 9, `${times.length} attaques en 10 s à ${hero.attackSpeed}/s`);
  for (let i = 1; i < times.length; i++) {
    assert.ok(times[i] - times[i - 1] >= 1 / hero.attackSpeed - TICK_DT, `intervalle ${i} trop court`);
  }
});

test('attaque de base : au corps à corps (vitesse de missile nulle), le coup touche instantanément', () => {
  const { sim, hero } = duelSetup();
  hero.missileSpeed = 0;
  const dummy = sim.addDummy(near(hero, 100));
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });
  sim.tick(TICK_DT);
  assert.equal(dummy.maxHp - dummy.hp, hero.attackDamage);
  assert.equal(sim.missiles.length, 0, 'aucun missile : le coup est immédiat');
});

test('attaque de base : un héros lointain s’approche jusqu’à portée, puis frappe', () => {
  const { sim, hero } = createTraining();
  const dummy = sim.dummies[0];
  const start = { ...hero.pos };
  assert.deepEqual(sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id }), { ok: true });
  assert.ok(!inAttackRange(hero.pos, hero.attackRange, dummy), 'au départ, la cible est trop loin');

  let firstAttackAt = -1;
  for (let i = 0; i < Math.round(20 / TICK_DT) && firstAttackAt < 0; i++) {
    sim.tick(TICK_DT);
    if (sim.drainEvents().some((e) => e.type === 'attack')) firstAttackAt = sim.time;
  }
  assert.ok(firstAttackAt > 0, 'le héros a fini par attaquer');
  assert.ok(Math.hypot(hero.pos.x - start.x, hero.pos.y - start.y) > 200, 'il a marché vers la cible');
  assert.ok(inAttackRange(hero.pos, hero.attackRange, dummy), 'il attaque depuis la portée, pas de plus loin');
  assert.equal(hero.path.length, 0, 'il s’est arrêté pour frapper');
});

// ------------------------------------------------------------------ mort

test('mort d’un mannequin : éliminations créditées, poursuite arrêtée, réapparition', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400), { maxHp: 100 });
  sim.apply({ type: 'attack', heroId: hero.id, targetId: dummy.id });

  const events = run(sim, 4);
  const death = events.find((e) => e.type === 'death');
  assert.ok(death && death.type === 'death');
  assert.equal(death.id, dummy.id);
  assert.equal(death.killerId, hero.id);
  assert.equal(dummy.alive, false);
  assert.equal(hero.kills, 1);
  assert.equal(hero.attackTarget, null, 'plus de cible : le héros s’arrête');
  assert.equal(events.filter((e) => e.type === 'attack').length, 2, 'deux coups de 58 pour 100 PV');

  run(sim, DUMMY_RESPAWN + 0.2);
  assert.equal(dummy.alive, true);
  assert.equal(dummy.hp, dummy.maxHp);
});

test('mort d’un héros : réapparition à la base, vie et mana pleins, ordres refusés entre-temps', () => {
  const { sim, hero } = duelSetup();
  const enemy = sim.spawnHero('corvane', 'red');
  enemy.pos = near(hero, 400);
  enemy.prevPos = { ...enemy.pos };
  enemy.hp = 40;
  enemy.mana = 50;
  sim.apply({ type: 'attack', heroId: hero.id, targetId: enemy.id });

  const events = run(sim, 1);
  assert.equal(enemy.alive, false);
  assert.equal(enemy.deaths, 1);
  assert.equal(hero.kills, 1);
  assert.ok(events.some((e) => e.type === 'death' && e.id === enemy.id && e.killerId === hero.id));

  // Un héros à terre ne peut ni bouger, ni attaquer, ni lancer de compétence, et on ne peut plus le cibler.
  assert.deepEqual(sim.apply({ type: 'move', heroId: enemy.id, target: tileCenter(30, 50) }), { ok: false, reason: 'dead' });
  assert.deepEqual(sim.apply({ type: 'attack', heroId: enemy.id, targetId: hero.id }), { ok: false, reason: 'dead' });
  assert.deepEqual(sim.apply({ type: 'cast', heroId: enemy.id, slot: 'Q', aim: hero.pos }), { ok: false, reason: 'dead' });
  assert.deepEqual(sim.apply({ type: 'attack', heroId: hero.id, targetId: enemy.id }), { ok: false, reason: 'invalid_target' });

  const events2 = run(sim, HERO_RESPAWN + 0.2);
  assert.ok(events2.some((e) => e.type === 'respawn' && e.id === enemy.id));
  assert.equal(enemy.alive, true);
  assert.equal(enemy.hp, enemy.maxHp);
  assert.equal(enemy.mana, enemy.maxMana);
  assert.deepEqual(enemy.pos, arena.spawns.red, 'réapparition sur le point de départ de l’équipe');
  assert.deepEqual(enemy.prevPos, enemy.pos, 'pas d’interpolation à travers la carte');
  assert.deepEqual(sim.apply({ type: 'move', heroId: enemy.id, target: tileCenter(30, 50) }).ok, true);
});

test('mort d’un héros : sa poursuite, son chemin et son immobilité sont remis à zéro', () => {
  const { sim, hero } = createTraining();
  sim.apply({ type: 'attack', heroId: hero.id, targetId: sim.dummies[0].id });
  run(sim, 0.5);
  assert.ok(hero.path.length > 0, 'le héros est en route');

  sim.trainingHurt(hero.id, 10_000);
  assert.equal(hero.alive, false);
  assert.equal(hero.attackTarget, null);
  assert.equal(hero.path.length, 0);
  const frozenAt = { ...hero.pos };
  run(sim, 1);
  assert.deepEqual(hero.pos, frozenAt, 'un héros à terre ne bouge pas');
  assert.equal(hero.hp, 0, 'et ne régénère pas');
});

test('missile : disparaît sans dégât si la cible meurt avant l’impact', () => {
  const { sim, hero } = duelSetup();
  const enemy = sim.spawnHero('corvane', 'red');
  enemy.pos = near(hero, 500);
  enemy.prevPos = { ...enemy.pos };
  sim.apply({ type: 'attack', heroId: hero.id, targetId: enemy.id });
  sim.tick(TICK_DT);
  assert.equal(sim.missiles.length, 1, 'le missile est parti');
  sim.drainEvents();

  sim.trainingHurt(enemy.id, 10_000);
  const events = run(sim, 0.5);
  assert.ok(events.some((e) => e.type === 'missile_end' && e.reason === 'lost'));
  assert.equal(sim.missiles.length, 0);
  assert.equal(events.filter((e) => e.type === 'damage' && e.sourceId === hero.id).length, 0, 'aucun dégât sur un mort');
});

// ------------------------------------------------------------------ compétences

test('compétence Q : touche un héros ennemi (dégâts magiques réduits), épargne alliés et tireur', () => {
  const { sim, hero } = duelSetup();
  const ally = sim.spawnHero('corvane', 'blue');
  ally.pos = near(hero, 150);
  ally.prevPos = { ...ally.pos };
  const enemy = sim.spawnHero('corvane', 'red');
  enemy.pos = near(hero, 400);
  enemy.prevPos = { ...enemy.pos };

  assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: enemy.pos }), { ok: true });
  const events = run(sim, 1);

  const expected = mitigate(85, 'magic', enemy.armor, enemy.magicResist);
  assert.equal(expected, 65, 'Corvane ennemie : 30 de résistance magique');
  // On lit le montant de l'événement : la vie du héros ennemi a déjà un peu régénéré depuis l'impact.
  const hits = events.filter((e) => e.type === 'damage');
  assert.equal(hits.length, 1, 'un seul coup : ni l’allié ni le tireur ne sont touchés');
  const hit = hits[0];
  assert.ok(hit.type === 'damage' && hit.damageType === 'magic' && hit.targetId === enemy.id && hit.amount === expected);
  assert.ok(enemy.hp < enemy.maxHp);
  assert.equal(ally.hp, ally.maxHp, 'le projectile traverse l’allié sans le blesser');
  assert.equal(hero.hp, hero.maxHp, 'et ne blesse pas son tireur');
});

test('compétence Q : la résistance magique d’un mannequin réduit les dégâts', () => {
  const { sim, hero } = duelSetup();
  const dummy = sim.addDummy(near(hero, 400), { magicResist: 300 });
  sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: dummy.pos });
  run(sim, 1);
  assert.equal(dummy.maxHp - dummy.hp, 21, '85 × 100/400 = 21,25 -> 21');
});

// --------------------------------------------------------------- entraînement

test('entraînement : les mannequins blindés réduisent les dégâts, ceux de la voie les subissent bruts', () => {
  const { sim } = createTraining();
  const [lane, , , armored] = sim.dummies;
  assert.equal(lane.armor + lane.magicResist, 0);
  assert.equal(mitigate(85, 'magic', armored.armor, armored.magicResist), 61);
  assert.ok(armored.armor > 0 && armored.magicResist > 0);
  assert.equal(lane.team, 'red', 'les mannequins sont des ennemis du héros bleu');
});
