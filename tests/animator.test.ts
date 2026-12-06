import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Hero } from '../src/core/entities';
import { createTraining } from '../src/core/training';
import { Animator, CAST_LIFE, DASH_PEAK, HIT_LIFE, SPAWN_LIFE, facesLeft } from '../src/game/render/Animator';

function setup(): { animator: Animator; hero: Hero } {
  const { hero } = createTraining();
  return { animator: new Animator(), hero };
}

const rest = { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, rotation: 0, alpha: 1 };

describe('Animator : poses des héros', () => {
  it('un héros immobile respire à peine : pas de décalage, étirement presque nul', () => {
    const { animator, hero } = setup();
    for (const t of [0, 0.7, 1.9, 5]) {
      const p = animator.pose(hero, t);
      assert.equal(p.offsetX, 0);
      assert.equal(p.offsetY, 0);
      assert.equal(p.alpha, 1);
      assert.ok(Math.abs(p.scaleY - 1) <= 0.0121, `souffle trop fort : ${p.scaleY}`);
    }
  });

  it('un héros qui marche rebondit vers le haut, jamais vers le bas', () => {
    const { animator, hero } = setup();
    hero.moving = true;
    const ys = [0, 0.02, 0.05, 0.1, 0.17, 0.3].map((t) => animator.pose(hero, t).offsetY);
    assert.ok(ys.every((y) => y <= 0 && y >= -3));
    assert.ok(ys.some((y) => y < -0.5), 'le rebond doit se voir');
  });

  it('le coup de bâton se fend vers la cible, atteint son maximum à mi-course puis revient exactement au repos', () => {
    const { animator, hero } = setup();
    // Direction monde (1, 0) : vers la droite et le bas de l'écran.
    animator.cast(hero.id, { x: 1, y: 0 });
    const start = animator.pose(hero, 0);
    animator.update(CAST_LIFE / 2);
    const mid = animator.pose(hero, 0);
    assert.ok(mid.offsetX > 5, `fente trop faible : ${mid.offsetX}`);
    assert.ok(mid.scaleX > start.scaleX);
    animator.update(CAST_LIFE);
    const after = animator.pose(hero, 0);
    assert.equal(after.offsetX, 0);
    assert.equal(after.scaleX, 1);
  });

  it('un coup reçu secoue le héros puis le laisse en paix', () => {
    const { animator, hero } = setup();
    animator.hit(hero.id);
    animator.update(HIT_LIFE * 0.1);
    assert.ok(animator.pose(hero, 0).scaleX > 1);
    animator.update(HIT_LIFE);
    assert.equal(animator.pose(hero, 0).scaleX, 1);
    assert.equal(animator.pose(hero, 0).offsetX, 0);
  });

  it('le bond décolle, culmine à mi-distance et se pose : hauteur nulle au départ et à l’arrivée', () => {
    const { animator, hero } = setup();
    animator.dash(hero.id, 450);
    const at = (remaining: number): number => {
      hero.dash = { dir: { x: 1, y: 0 }, remaining, speed: 1800 };
      return animator.pose(hero, 0).offsetY;
    };
    assert.ok(Math.abs(at(450)) < 1e-9, 'au départ');
    assert.ok(Math.abs(at(0)) < 1e-9, 'à l’arrivée');
    const peak = at(225);
    assert.ok(Math.abs(peak + DASH_PEAK) < 1e-6, `sommet : ${peak}`);
    assert.ok(at(337) < 0 && at(113) < 0);
    // Pendant le bond le héros s'étire et penche vers l'avant.
    hero.dash = { dir: { x: 1, y: 0 }, remaining: 225, speed: 1800 };
    const p = animator.pose(hero, 0);
    assert.ok(p.scaleX > 1 && p.scaleY < 1);
    assert.ok(p.rotation > 0, 'vers la droite de l’écran : penche vers la droite');
    hero.dash = { dir: { x: -1, y: 0 }, remaining: 225, speed: 1800 };
    assert.ok(animator.pose(hero, 0).rotation < 0);
  });

  it('un bond sans événement de départ ne produit ni valeur absurde ni division par zéro', () => {
    const { animator, hero } = setup();
    hero.dash = { dir: { x: 0, y: 1 }, remaining: 0, speed: 1800 };
    const p = animator.pose(hero, 0);
    for (const v of Object.values(p)) assert.ok(Number.isFinite(v));
  });

  it('la réapparition se matérialise : transparent au début, opaque et à taille normale à la fin', () => {
    const { animator, hero } = setup();
    animator.spawned(hero.id);
    const first = animator.pose(hero, 0);
    assert.equal(first.alpha, 0);
    assert.ok(first.scaleY < 0.5);
    animator.update(SPAWN_LIFE / 2);
    const half = animator.pose(hero, 0);
    assert.ok(half.alpha > 0.5 && half.alpha < 1);
    animator.update(SPAWN_LIFE);
    assert.deepEqual({ ...animator.pose(hero, 0), scaleY: 1 }, { ...rest, scaleY: 1 });
  });

  it('deux héros ont chacun leur état : ce qui arrive à l’un ne bouge pas l’autre', () => {
    const { animator, hero } = setup();
    const other = { ...hero, id: 'hero-autre' } as Hero;
    animator.cast(hero.id, { x: 0, y: 1 });
    animator.update(CAST_LIFE / 2); // à mi-course, la fente est à son maximum
    assert.equal(animator.pose(other, 0).offsetX, 0);
    assert.equal(animator.pose(other, 0).offsetY, 0);
    assert.ok(animator.pose(hero, 0).offsetY > 1, 'le héros qui lance doit bouger');
  });

  it('facesLeft : le héros est retourné quand il regarde vers la gauche de l’écran, pas pour une direction presque verticale', () => {
    // Monde (-1, 0) -> écran (-1, -0,5) : gauche. Monde (1, 0) -> écran (1, 0,5) : droite.
    assert.equal(facesLeft(Math.PI), true);
    assert.equal(facesLeft(0), false);
    // Monde (1, 1) -> écran (0, 1) : droit vers le bas, pas de retournement.
    assert.equal(facesLeft(Math.PI / 4), false);
  });
});
