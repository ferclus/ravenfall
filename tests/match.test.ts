import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CHAMPIONS } from '../src/core/abilities';
import { buildArena } from '../src/core/arena';
import { clearShot } from '../src/core/bot';
import { LANES, laneForSlot, laneWaypoints } from '../src/core/lanes';
import { Match, createMatch, spawnPoint } from '../src/core/match';
import type { MatchOptions } from '../src/core/match';
import { buildRoster } from '../src/core/matchmaking';
import type { MatchMode } from '../src/core/matchmaking';
import { mulberry32 } from '../src/core/math';
import { findPath } from '../src/core/pathfinding';
import { HERO_RESPAWN, TICK_DT } from '../src/core/sim';

const YOU = { playerId: 'me', name: 'Moi', championId: 'corvane' };

function solo(mode: MatchMode, extra: Partial<MatchOptions> = {}): Match {
  return new Match({ roster: buildRoster(mode, [YOU], mulberry32(1)), localPlayerId: 'me', seed: 1, ...extra });
}

function run(match: Match, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) match.tick();
}

// ------------------------------------------------------------------- voies

test('voies : chaque point de passage est libre et relié au suivant, pour les deux camps', () => {
  const map = buildArena();
  for (const lane of LANES) {
    for (const team of ['blue', 'red'] as const) {
      const points = laneWaypoints(lane, team);
      points.forEach((p, i) => assert.equal(map.isBlockedAt(p.x, p.y), false, `${lane}/${team} point ${i}`));
      for (let i = 1; i < points.length; i++) {
        assert.ok(findPath(map, points[i - 1], points[i], 22), `${lane}/${team} ${i - 1} -> ${i}`);
      }
    }
  }
});

test('voies : on part de sa base et on arrive à celle de l\'adversaire', () => {
  const map = buildArena();
  for (const lane of LANES) {
    const blue = laneWaypoints(lane, 'blue');
    const red = laneWaypoints(lane, 'red');
    const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(near(blue[0], map.spawns.blue) < near(blue[0], map.spawns.red), `${lane}: départ bleu`);
    assert.ok(near(blue[blue.length - 1], map.spawns.red) < 500, `${lane}: arrivée bleue chez les rouges`);
    assert.ok(near(red[0], map.spawns.red) < 500, `${lane}: départ rouge`);
    assert.ok(near(red[red.length - 1], map.spawns.blue) < near(red[red.length - 1], map.spawns.red), `${lane}: arrivée rouge`);
  }
});

test('voies : 3 joueurs couvrent les 3 voies, 5 joueurs aussi', () => {
  for (const size of [3, 5]) {
    const lanes = new Set(Array.from({ length: size }, (_, i) => laneForSlot(i)));
    assert.equal(lanes.size, 3);
  }
});

// ------------------------------------------------------------ apparition

test('apparition : points libres, distincts, espacés, et symétriques entre les camps', () => {
  const map = buildArena();
  for (const size of [3, 5]) {
    for (const team of ['blue', 'red'] as const) {
      const pts = Array.from({ length: size }, (_, i) => spawnPoint(map, team, i, size));
      for (const p of pts) assert.equal(map.isBlockedAt(p.x, p.y), false);
      for (let i = 0; i < size; i++) {
        for (let j = i + 1; j < size; j++) {
          assert.ok(Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) >= 44, `${team} ${i}/${j} se chevauchent`);
        }
      }
    }
    for (let i = 0; i < size; i++) {
      const b = spawnPoint(map, 'blue', i, size);
      const r = spawnPoint(map, 'red', i, size);
      // Rotation de 180° autour du centre de l'arène.
      assert.ok(Math.abs(b.x + r.x - map.worldWidth) < 1e-6 && Math.abs(b.y + r.y - map.worldHeight) < 1e-6);
    }
  }
});

test('apparition : un seul joueur est exactement au point de base', () => {
  const map = buildArena();
  assert.deepEqual(spawnPoint(map, 'blue', 0, 1), map.spawns.blue);
});

// ------------------------------------------------------------ composition

test('3v3 : 6 héros, un humain bleu, le reste en bots', () => {
  const m = solo('3v3');
  assert.equal(m.sim.heroes.length, 6);
  assert.ok(m.human);
  assert.equal(m.human.team, 'blue');
  assert.equal(m.mode.teamSize, 3);
  const rows = m.rows();
  assert.equal(rows.filter((r) => r.isYou).length, 1);
  assert.equal(rows.filter((r) => r.isBot).length, 5);
  assert.equal(rows.filter((r) => r.team === 'blue').length, 3);
  assert.equal(rows.filter((r) => r.team === 'red').length, 3);
});

test('5v5 : 10 héros, chacun à son point d\'apparition', () => {
  const m = solo('5v5');
  assert.equal(m.sim.heroes.length, 10);
  for (const hero of m.sim.heroes) {
    const slot = m.slot(hero.id);
    assert.ok(slot);
    const expected = spawnPoint(m.sim.map, slot.team, slot.index, 5);
    assert.deepEqual(hero.pos, expected);
    assert.deepEqual(hero.spawn, expected);
  }
});

test('un roster sans humain donne une partie de bots seuls', () => {
  const m = new Match({ roster: buildRoster('3v3', [], mulberry32(2)), seed: 2 });
  assert.equal(m.human, null);
  assert.equal(m.rows().every((r) => r.isBot), true);
});

test('createMatch refuse un roster d\'un autre mode', () => {
  const roster = buildRoster('3v3', [YOU], mulberry32(1));
  assert.throws(() => createMatch('5v5', roster, 'me'), /pas en 5v5/);
});

// ------------------------------------------------------------------- bots

test('les bots avancent, le joueur humain ne bouge que sur ses propres ordres', () => {
  const m = solo('3v3');
  const start = new Map(m.sim.heroes.map((h) => [h.id, { x: h.pos.x, y: h.pos.y }]));
  run(m, 10);
  for (const hero of m.sim.heroes) {
    const from = start.get(hero.id)!;
    const moved = Math.hypot(hero.pos.x - from.x, hero.pos.y - from.y);
    if (hero === m.human) assert.equal(moved, 0, 'le joueur humain ne doit pas être déplacé par un bot');
    else assert.ok(moved > 500, `${m.nameOf(hero.id)} n'a presque pas bougé (${moved.toFixed(0)})`);
  }
});

test('les bots se battent : compétences lancées, dégâts infligés, éliminations', () => {
  const m = new Match({ roster: buildRoster('3v3', [], mulberry32(3)), seed: 3 });
  let casts = 0;
  let damage = 0;
  for (let i = 0; i < 60 * 120; i++) {
    m.tick();
    for (const e of m.sim.drainEvents()) {
      if (e.type === 'cast') casts++;
      if (e.type === 'damage') damage += e.amount;
    }
  }
  assert.ok(casts > 5, `trop peu de compétences lancées : ${casts}`);
  assert.ok(damage > 500, `trop peu de dégâts : ${damage}`);
  const score = m.score();
  assert.ok(score.blue + score.red > 0, 'aucune élimination en 2 minutes');
});

test('un bot ne triche pas : jamais de mana négatif ni de compétence avant la fin de sa recharge', () => {
  const m = new Match({ roster: buildRoster('5v5', [], mulberry32(4)), seed: 4 });
  const lastCast = new Map<string, number>();
  for (let i = 0; i < 60 * 90; i++) {
    m.tick();
    for (const e of m.sim.drainEvents()) {
      if (e.type !== 'cast') continue;
      const key = `${e.heroId}/${e.slot}`;
      const cooldown = CHAMPIONS[m.sim.getHero(e.heroId)!.championId].abilities[e.slot]!.cooldown;
      const prev = lastCast.get(key);
      if (prev !== undefined) assert.ok(m.sim.time - prev >= cooldown - 2 * TICK_DT, `${key} relancée trop tôt`);
      lastCast.set(key, m.sim.time);
    }
    for (const h of m.sim.heroes) assert.ok(h.mana >= 0, `${h.id} mana négatif`);
  }
});

test('un bot blessé avec un ennemi sur le dos se replie vers sa base', () => {
  const m = new Match({ roster: buildRoster('3v3', [], mulberry32(5)), seed: 5 });
  const blue = m.sim.heroes.find((h) => h.team === 'blue')!;
  const red = m.sim.heroes.find((h) => h.team === 'red')!;
  // Mise en scène : le bleu est loin de chez lui, à 20 % de vie, l'ennemi à 500 unités.
  const far = { x: 38 * 64, y: 38 * 64 };
  for (const h of [blue]) {
    h.pos.x = h.prevPos.x = far.x;
    h.pos.y = h.prevPos.y = far.y;
    h.hp = h.maxHp * 0.2;
  }
  red.pos.x = red.prevPos.x = far.x + 400;
  red.pos.y = red.prevPos.y = far.y - 300;

  const before = Math.hypot(blue.pos.x - blue.spawn.x, blue.pos.y - blue.spawn.y);
  run(m, 3);
  const after = Math.hypot(blue.pos.x - blue.spawn.x, blue.pos.y - blue.spawn.y);
  assert.ok(after < before - 300, `le bot blessé ne rentre pas (${before.toFixed(0)} -> ${after.toFixed(0)})`);
});

test('un bot mort repart du début de sa voie après sa réapparition', () => {
  const m = new Match({ roster: buildRoster('3v3', [], mulberry32(6)), seed: 6 });
  const hero = m.sim.heroes[1];
  run(m, 20);
  m.sim.trainingHurt(hero.id, 9999);
  assert.equal(hero.alive, false);
  run(m, HERO_RESPAWN + 0.5);
  assert.equal(hero.alive, true);
  // Réapparu exactement à SON point, pas au point commun de l'équipe.
  assert.ok(Math.hypot(hero.pos.x - hero.spawn.x, hero.pos.y - hero.spawn.y) < 200);
  run(m, 5);
  assert.ok(Math.hypot(hero.pos.x - hero.spawn.x, hero.pos.y - hero.spawn.y) > 300, 'le bot est resté planté à la base');
});

// ------------------------------------------------------- kit complet des bots

/** Deux héros face à face au centre de la carte, tous les autres écartés : on observe un seul duel. */
function duel(seed: number, gap = { x: 400, y: -300 }) {
  const m = new Match({ roster: buildRoster('3v3', [], mulberry32(seed)), seed });
  const blue = m.sim.heroes.find((h) => h.team === 'blue')!;
  const red = m.sim.heroes.find((h) => h.team === 'red')!;
  for (const h of m.sim.heroes) {
    if (h === blue || h === red) continue;
    h.alive = false;
    h.hp = 0;
    h.respawnIn = 1e9;
  }
  const far = { x: 38 * 64, y: 38 * 64 };
  blue.pos.x = blue.prevPos.x = far.x;
  blue.pos.y = blue.prevPos.y = far.y;
  red.pos.x = red.prevPos.x = far.x + gap.x;
  red.pos.y = red.prevPos.y = far.y + gap.y;
  return { m, blue, red };
}

function collect(m: Match, seconds: number) {
  const events: ReturnType<Match['sim']['drainEvents']> = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    m.tick();
    events.push(...m.sim.drainEvents());
  }
  return events;
}

test('kit des bots : la zone (E) est posée sur un ennemi à portée', () => {
  const { m, red } = duel(11);
  red.cooldowns.E = 99; // seule la zone du bleu nous intéresse
  const events = collect(m, 3);
  assert.ok(events.some((e) => e.type === 'zone_spawn'), 'aucune zone posée');
});

test('kit des bots : l\'ultime ciblé (R) achève un ennemi presque mort', () => {
  const { m, red } = duel(12);
  red.cooldowns.R = 99;
  red.hp = 100;
  const events = collect(m, 2);
  const ultimates = events.filter((e) => e.type === 'missile_spawn' && e.abilityId === 'corvane-r');
  assert.equal(ultimates.length, 1);
});

test('kit des bots : l\'ultime est gardé tant que l\'ennemi est en pleine forme', () => {
  const { m, red } = duel(13);
  red.cooldowns.R = 99;
  const events = collect(m, 1.5);
  assert.equal(events.filter((e) => e.type === 'missile_spawn' && e.abilityId === 'corvane-r').length, 0);
});

test('kit des bots : un bot en repli bondit pour fuir', () => {
  const { m, blue, red } = duel(14, { x: 350, y: -250 });
  blue.hp = blue.maxHp * 0.15;
  red.cooldowns.W = 99;
  const events = collect(m, 2);
  assert.ok(events.some((e) => e.type === 'dash' && e.heroId === blue.id), 'pas de bond');
});

test('kit des bots : en 90 s de combat, aucun ordre de compétence n\'est refusé', () => {
  const m = new Match({ roster: buildRoster('5v5', [], mulberry32(15)), seed: 15 });
  const refused = new Map<string, number>();
  const apply = m.sim.apply.bind(m.sim);
  m.sim.apply = (cmd) => {
    const result = apply(cmd);
    if (cmd.type === 'cast' && !result.ok) refused.set(result.reason, (refused.get(result.reason) ?? 0) + 1);
    return result;
  };
  const slots = new Set<string>();
  for (let i = 0; i < 60 * 90; i++) {
    m.tick();
    for (const e of m.sim.drainEvents()) if (e.type === 'cast') slots.add(e.slot);
  }
  assert.deepEqual([...refused], [], `ordres refusés : ${JSON.stringify([...refused])}`);
  assert.ok(slots.has('Q') && slots.has('E'), `compétences utilisées : ${[...slots].join(',')}`);
});

test('tir : un mur coupe la ligne de visée', () => {
  const map = buildArena();
  const open = { x: 14.5 * 64, y: 65.5 * 64 };
  assert.equal(clearShot(map, open, { x: open.x + 200, y: open.y - 200 }), true);
  assert.equal(clearShot(map, open, { x: -500, y: open.y }), false);
});

// ------------------------------------------------------------ fin de partie

test('la partie se termine quand une équipe atteint la limite d\'éliminations', () => {
  const m = solo('3v3', { scoreLimit: 3 });
  const blue = m.sim.heroes.filter((h) => h.team === 'blue');
  assert.equal(m.status, 'running');
  blue[0].kills = 2;
  m.tick();
  assert.equal(m.status, 'running');
  blue[1].kills = 1; // 3 au total pour les bleus
  m.tick();
  assert.equal(m.status, 'ended');
  assert.ok(m.result);
  assert.equal(m.result.winner, 'blue');
  assert.equal(m.result.reason, 'score');
  assert.deepEqual(m.result.score, { blue: 3, red: 0 });
  assert.equal(m.result.rows.length, 6);
});

test('à la fin du temps, le plus d\'éliminations gagne ; à égalité, partie nulle', () => {
  const winner = solo('3v3', { timeLimitS: 2 });
  winner.sim.heroes.find((h) => h.team === 'red')!.kills = 1;
  run(winner, 2.1);
  assert.equal(winner.result?.winner, 'red');
  assert.equal(winner.result?.reason, 'time');

  const draw = solo('3v3', { timeLimitS: 1 });
  run(draw, 1.1);
  assert.equal(draw.result?.winner, 'draw');
  assert.equal(draw.result?.reason, 'time');
});

test('une fois la partie finie, plus rien n\'avance', () => {
  const m = solo('3v3', { timeLimitS: 1 });
  run(m, 1.5);
  assert.equal(m.status, 'ended');
  const time = m.sim.time;
  const result = m.result;
  run(m, 2);
  assert.equal(m.sim.time, time);
  assert.equal(m.result, result);
  assert.equal(m.timeLeft(), 0);
});

test('une partie complète de bots se termine, dans les limites du mode', () => {
  for (const mode of ['3v3', '5v5'] as const) {
    const m = new Match({ roster: buildRoster(mode, [], mulberry32(9)), seed: 9 });
    for (let i = 0; i < 60 * m.timeLimitS + 120 && m.status === 'running'; i++) m.tick();
    assert.equal(m.status, 'ended', `${mode} ne se termine pas`);
    assert.ok(m.result!.durationS <= m.timeLimitS + 0.1);
  }
});

test('déterminisme : même graine, même partie, à l\'unité près', () => {
  const play = (seed: number) => {
    const m = new Match({ roster: buildRoster('3v3', [], mulberry32(seed)), seed });
    for (let i = 0; i < 60 * 600 && m.status === 'running'; i++) m.tick();
    return JSON.stringify(m.result);
  };
  assert.equal(play(11), play(11));
  assert.notEqual(play(11), play(12));
});
