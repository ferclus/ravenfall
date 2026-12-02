import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tileCenter } from '../src/core/map';
import { TICK_DT } from '../src/core/sim';
import { TRAINING_DUMMY_TILES, createTraining } from '../src/core/training';

function run(sim: { tick(dt: number): void }, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) sim.tick(TICK_DT);
}

test('entraînement : un héros bleu et un mannequin par tuile prévue', () => {
  const { sim, hero } = createTraining();
  assert.equal(sim.heroes.length, 1);
  assert.equal(hero.team, 'blue');
  assert.equal(sim.dummies.length, TRAINING_DUMMY_TILES.length);
});

test('entraînement : les mannequins sont sur des tuiles libres et ne se chevauchent pas', () => {
  const { sim } = createTraining();
  for (const d of sim.dummies) {
    assert.equal(sim.map.isBlockedAt(d.pos.x - d.radius, d.pos.y - d.radius), false);
    assert.equal(sim.map.isBlockedAt(d.pos.x + d.radius, d.pos.y + d.radius), false);
  }
  for (let i = 0; i < sim.dummies.length; i++) {
    for (let j = i + 1; j < sim.dummies.length; j++) {
      const a = sim.dummies[i];
      const b = sim.dummies[j];
      assert.ok(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) > a.radius + b.radius, `${a.id} / ${b.id}`);
    }
  }
});

test('entraînement : chaque mannequin est atteignable à pied depuis le point d’apparition', () => {
  for (const [tx, ty] of TRAINING_DUMMY_TILES) {
    const { sim, hero } = createTraining();
    // Les mannequins ne bloquent pas les déplacements : on vise directement leur tuile.
    const result = sim.apply({ type: 'move', heroId: hero.id, target: tileCenter(tx, ty) });
    assert.equal(result.ok, true, `tuile (${tx}, ${ty})`);
  }
});

test('entraînement : un trait de corbeau tiré depuis la voie touche et blesse un mannequin', () => {
  const { sim, hero } = createTraining();
  const target = sim.dummies[0];
  const manaBefore = hero.mana;

  // Le héros rejoint la voie, puis tire en direction du premier mannequin.
  assert.equal(sim.apply({ type: 'move', heroId: hero.id, target: tileCenter(20, 60) }).ok, true);
  run(sim, 3);
  assert.equal(hero.path.length, 0, 'le héros est arrivé');

  assert.equal(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: target.pos }).ok, true);
  run(sim, 1);

  assert.ok(target.hp < target.maxHp, 'le mannequin a perdu de la vie');
  assert.equal(target.maxHp - target.hp, 85);
  assert.ok(hero.mana < manaBefore, 'la compétence a coûté du mana');
  assert.ok(hero.cooldowns.Q > 0, 'la compétence est en recharge');
});

test('entraînement : une compétence en recharge est refusée', () => {
  const { sim, hero } = createTraining();
  assert.equal(sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: sim.dummies[0].pos }).ok, true);
  const second = sim.apply({ type: 'cast', heroId: hero.id, slot: 'Q', aim: sim.dummies[0].pos });
  assert.deepEqual(second, { ok: false, reason: 'cooldown' });
});

test('entraînement : les compétences W, E et R n’existent pas encore et sont refusées proprement', () => {
  const { sim, hero } = createTraining();
  for (const slot of ['W', 'E', 'R'] as const) {
    assert.deepEqual(sim.apply({ type: 'cast', heroId: hero.id, slot, aim: sim.dummies[0].pos }), {
      ok: false,
      reason: 'no_ability',
    });
  }
});
