import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mulberry32 } from '../src/core/math';
import {
  BOT_NAMES,
  MODES,
  MatchmakingQueue,
  QUEUE_TIMEOUT_S,
  buildRoster,
  capacity,
  sanitizeName,
} from '../src/core/matchmaking';
import type { MatchMode, QueueEntry } from '../src/core/matchmaking';

const entry = (playerId: string, mode: MatchMode, joinedAt: number, name = playerId): QueueEntry => ({
  playerId,
  name,
  mode,
  championId: 'corvane',
  joinedAt,
});

test('le délai de recherche avant les bots est de 10 secondes', () => {
  assert.equal(QUEUE_TIMEOUT_S, 10);
});

test('modes : 3v3 et 5v5, capacité = deux équipes', () => {
  assert.equal(capacity('3v3'), 6);
  assert.equal(capacity('5v5'), 10);
  assert.equal(MODES['3v3'].teamSize, 3);
  assert.equal(MODES['5v5'].teamSize, 5);
});

test('un joueur seul : rien avant 10 s, puis une partie avec des bots', () => {
  const queue = new MatchmakingQueue({ rng: mulberry32(1) });
  queue.join(entry('p1', '3v3', 100));

  assert.deepEqual(queue.poll(100), []);
  assert.deepEqual(queue.poll(105.5), []);
  assert.deepEqual(queue.poll(109.99), []);
  assert.equal(queue.has('p1'), true);

  const found = queue.poll(110);
  assert.equal(found.length, 1);
  assert.equal(found[0].reason, 'timeout');
  assert.equal(found[0].waitedS, 10);
  assert.equal(queue.has('p1'), false);
  assert.equal(queue.count(), 0);

  const humans = found[0].roster.slots.filter((s) => s.playerId !== null);
  const bots = found[0].roster.slots.filter((s) => s.playerId === null);
  assert.equal(humans.length, 1);
  assert.equal(bots.length, 5);
});

test('5v5 en solo : 1 humain + 9 bots, 5 par équipe, le joueur côté bleu', () => {
  const queue = new MatchmakingQueue({ rng: mulberry32(2) });
  queue.join(entry('p1', '5v5', 0, 'Lena'));
  const [match] = queue.poll(QUEUE_TIMEOUT_S);
  assert.equal(match.roster.slots.length, 10);
  assert.equal(match.roster.slots.filter((s) => s.team === 'blue').length, 5);
  assert.equal(match.roster.slots.filter((s) => s.team === 'red').length, 5);
  const you = match.roster.slots.find((s) => s.playerId === 'p1');
  assert.ok(you);
  assert.equal(you.team, 'blue');
  assert.equal(you.index, 0);
  assert.equal(you.name, 'Lena');
});

test('assez de joueurs : la partie démarre tout de suite, sans bot', () => {
  const queue = new MatchmakingQueue();
  for (let i = 0; i < 6; i++) queue.join(entry(`p${i}`, '3v3', 50 + i * 0.1));
  const found = queue.poll(51);
  assert.equal(found.length, 1);
  assert.equal(found[0].reason, 'full');
  assert.equal(found[0].roster.slots.every((s) => s.playerId !== null), true);
  assert.equal(queue.count(), 0);
});

test('les humains sont répartis à tour de rôle entre les équipes', () => {
  const roster = buildRoster(
    '5v5',
    [
      { playerId: 'a', name: 'A', championId: 'corvane' },
      { playerId: 'b', name: 'B', championId: 'corvane' },
      { playerId: 'c', name: 'C', championId: 'corvane' },
    ],
    mulberry32(3),
  );
  const team = (id: string) => roster.slots.find((s) => s.playerId === id)?.team;
  assert.equal(team('a'), 'blue');
  assert.equal(team('b'), 'red');
  assert.equal(team('c'), 'blue');
  // Les humains passent avant les bots dans leur équipe.
  assert.equal(roster.slots.find((s) => s.playerId === 'c')?.index, 1);
});

test('un joueur qui arrive plus tard est inclus dans la partie du premier', () => {
  const queue = new MatchmakingQueue({ rng: mulberry32(4) });
  queue.join(entry('first', '3v3', 0));
  queue.join(entry('second', '3v3', 7));
  assert.deepEqual(queue.poll(9), []);
  const [match] = queue.poll(10);
  assert.equal(match.reason, 'timeout');
  assert.equal(match.roster.slots.filter((s) => s.playerId !== null).length, 2);
  assert.equal(queue.count(), 0);
});

test('les files 3v3 et 5v5 sont indépendantes', () => {
  const queue = new MatchmakingQueue({ rng: mulberry32(5) });
  queue.join(entry('a', '3v3', 0));
  queue.join(entry('b', '5v5', 8));
  const first = queue.poll(10);
  assert.equal(first.length, 1);
  assert.equal(first[0].roster.mode, '3v3');
  assert.equal(queue.has('b'), true);
  const second = queue.poll(18);
  assert.equal(second.length, 1);
  assert.equal(second[0].roster.mode, '5v5');
});

test('annuler la recherche retire le joueur et aucune partie ne se forme', () => {
  const queue = new MatchmakingQueue();
  queue.join(entry('p1', '3v3', 0));
  assert.equal(queue.leave('p1'), true);
  assert.equal(queue.leave('p1'), false);
  assert.deepEqual(queue.poll(60), []);
});

test('inscription : refus d\'un doublon et d\'un mode inconnu', () => {
  const queue = new MatchmakingQueue();
  queue.join(entry('p1', '3v3', 0));
  assert.throws(() => queue.join(entry('p1', '5v5', 1)), /Déjà en file/);
  assert.throws(() => queue.join(entry('p2', '4v4' as MatchMode, 1)), /Mode inconnu/);
});

test('compte à rebours : remaining et waited suivent l\'horloge injectée', () => {
  const queue = new MatchmakingQueue();
  queue.join(entry('p1', '3v3', 20));
  assert.equal(queue.waited('p1', 24), 4);
  assert.equal(queue.remaining('p1', 24), 6);
  assert.equal(queue.remaining('p1', 99), 0);
  assert.equal(queue.remaining('inconnu', 24), 0);
  assert.equal(queue.waited('p1', 10), 0);
});

test('délai configurable (utile pour les tests et pour un futur réglage serveur)', () => {
  const queue = new MatchmakingQueue({ timeoutS: 2, rng: mulberry32(6) });
  queue.join(entry('p1', '3v3', 0));
  assert.deepEqual(queue.poll(1.9), []);
  assert.equal(queue.poll(2).length, 1);
});

test('les noms de bots sont uniques, ne reprennent pas un pseudo humain, et sont reproductibles', () => {
  const a = buildRoster('5v5', [{ playerId: 'p', name: BOT_NAMES[0], championId: 'corvane' }], mulberry32(7));
  const names = a.slots.map((s) => s.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);

  const b = buildRoster('5v5', [{ playerId: 'p', name: BOT_NAMES[0], championId: 'corvane' }], mulberry32(7));
  assert.deepEqual(
    a.slots.map((s) => s.name),
    b.slots.map((s) => s.name),
  );
});

test('trop de joueurs pour le mode : erreur claire', () => {
  const players = Array.from({ length: 7 }, (_, i) => ({ playerId: `p${i}`, name: `P${i}`, championId: 'corvane' }));
  assert.throws(() => buildRoster('3v3', players), /Trop de joueurs/);
});

test('pseudos : nettoyage, longueur maximale, repli si vide', () => {
  assert.equal(sanitizeName('  Lena   la   Rouge  '), 'Lena la Rouge');
  assert.equal(sanitizeName(''), 'Joueur');
  assert.equal(sanitizeName('   '), 'Joueur');
  assert.equal(sanitizeName('x'.repeat(50)).length, 20);
});
