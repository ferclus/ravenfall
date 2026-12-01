import { ABILITY_SLOTS, CHAMPIONS } from './abilities';
import type { AbilitySlot } from './abilities';
import { moveCircle } from './collision';
import type { Dummy, Hero, Projectile } from './entities';
import type { ArenaMap, Team } from './map';
import { normalize } from './math';
import type { Vec2 } from './math';
import { findPath } from './pathfinding';

/**
 * Simulation de partie, indépendante de tout moteur de rendu.
 *
 * Principe d'autorité : l'état n'est modifié que par `apply(commande)` et `tick(dt)`.
 * En entraînement le client exécute cette simulation lui-même ; en multijoueur, c'est le
 * serveur qui l'exécutera et les clients n'enverront que des commandes.
 */

/** Pas de temps fixe de la simulation, en secondes (60 Hz). */
export const TICK_DT = 1 / 60;

const PROJECTILE_SUBSTEP = 16;
const STUCK_LIMIT = 0.3;
const DUMMY_RESPAWN = 3;
const DUMMY_REGEN_DELAY = 4;

export type Command =
  | { type: 'move'; heroId: string; target: Vec2 }
  | { type: 'stop'; heroId: string }
  | { type: 'cast'; heroId: string; slot: AbilitySlot; aim: Vec2 };

export type CommandFailure =
  | 'unknown_hero'
  | 'invalid'
  | 'no_ability'
  | 'cooldown'
  | 'no_mana'
  | 'no_path';

export type CommandResult = { ok: true } | { ok: false; reason: CommandFailure };

export type SimEvent =
  | { type: 'cast'; heroId: string; slot: AbilitySlot; dir: Vec2 }
  | { type: 'projectile_spawn'; id: string; abilityId: string }
  | { type: 'projectile_end'; id: string; pos: Vec2; reason: 'hit' | 'wall' | 'range' }
  | { type: 'damage'; targetId: string; amount: number; pos: Vec2; sourceId: string | null }
  | { type: 'death'; id: string }
  | { type: 'respawn'; id: string };

const finite = (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y);

export class Simulation {
  readonly heroes: Hero[] = [];
  readonly dummies: Dummy[] = [];
  readonly projectiles: Projectile[] = [];
  /** Temps de simulation écoulé, en secondes. */
  time = 0;

  private events: SimEvent[] = [];
  private nextId = 1;

  constructor(readonly map: ArenaMap) {}

  // ---------------------------------------------------------------- création

  spawnHero(championId: string, team: Team): Hero {
    const def = CHAMPIONS[championId];
    if (!def) throw new Error(`Champion inconnu : ${championId}`);
    const spawn = this.map.spawns[team];
    const hero: Hero = {
      id: `hero-${this.nextId++}`,
      championId,
      team,
      pos: { x: spawn.x, y: spawn.y },
      prevPos: { x: spawn.x, y: spawn.y },
      facing: team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4,
      radius: def.stats.radius,
      hp: def.stats.maxHp,
      maxHp: def.stats.maxHp,
      mana: def.stats.maxMana,
      maxMana: def.stats.maxMana,
      hpRegen: def.stats.hpRegen,
      manaRegen: def.stats.manaRegen,
      moveSpeed: def.stats.moveSpeed,
      path: [],
      moving: false,
      cooldowns: { Q: 0, W: 0, E: 0, R: 0 },
      stuckTime: 0,
    };
    this.heroes.push(hero);
    return hero;
  }

  addDummy(pos: Vec2, maxHp = 600): Dummy {
    const dummy: Dummy = {
      id: `dummy-${this.nextId++}`,
      pos: { x: pos.x, y: pos.y },
      radius: 28,
      hp: maxHp,
      maxHp,
      alive: true,
      respawnIn: 0,
      sinceDamage: 0,
    };
    this.dummies.push(dummy);
    return dummy;
  }

  getHero(id: string): Hero | undefined {
    return this.heroes.find((h) => h.id === id);
  }

  // --------------------------------------------------------------- commandes

  /** Applique une commande après validation. Les commandes invalides sont ignorées. */
  apply(cmd: Command): CommandResult {
    const hero = this.getHero(cmd.heroId);
    if (!hero) return { ok: false, reason: 'unknown_hero' };

    switch (cmd.type) {
      case 'move': {
        if (!finite(cmd.target)) return { ok: false, reason: 'invalid' };
        const path = findPath(this.map, hero.pos, cmd.target, hero.radius);
        if (!path) {
          hero.path = [];
          return { ok: false, reason: 'no_path' };
        }
        hero.path = path;
        hero.stuckTime = 0;
        return { ok: true };
      }
      case 'stop': {
        hero.path = [];
        return { ok: true };
      }
      case 'cast': {
        if (!finite(cmd.aim) || !ABILITY_SLOTS.includes(cmd.slot)) return { ok: false, reason: 'invalid' };
        return this.cast(hero, cmd.slot, cmd.aim);
      }
    }
  }

  private cast(hero: Hero, slot: AbilitySlot, aim: Vec2): CommandResult {
    const def = CHAMPIONS[hero.championId]?.abilities[slot];
    if (!def) return { ok: false, reason: 'no_ability' };
    if (hero.cooldowns[slot] > 0) return { ok: false, reason: 'cooldown' };
    if (hero.mana < def.manaCost) return { ok: false, reason: 'no_mana' };

    let dir = normalize({ x: aim.x - hero.pos.x, y: aim.y - hero.pos.y });
    if (dir.x === 0 && dir.y === 0) dir = { x: Math.cos(hero.facing), y: Math.sin(hero.facing) };

    hero.mana -= def.manaCost;
    hero.cooldowns[slot] = def.cooldown;
    hero.facing = Math.atan2(dir.y, dir.x);

    const origin = { x: hero.pos.x + dir.x * hero.radius, y: hero.pos.y + dir.y * hero.radius };
    const projectile: Projectile = {
      id: `proj-${this.nextId++}`,
      abilityId: def.id,
      ownerId: hero.id,
      team: hero.team,
      pos: origin,
      prevPos: { x: origin.x, y: origin.y },
      dir,
      speed: def.speed,
      radius: def.radius,
      damage: def.damage,
      range: def.range,
      traveled: 0,
    };
    this.projectiles.push(projectile);
    this.events.push({ type: 'cast', heroId: hero.id, slot, dir });
    this.events.push({ type: 'projectile_spawn', id: projectile.id, abilityId: def.id });
    return { ok: true };
  }

  /**
   * Outil d'entraînement : inflige des dégâts à un héros sans jamais le tuer (il reste à 1 PV).
   * Sert à tester l'affichage de la vie ; ce n'est pas une commande de jeu.
   */
  trainingHurt(heroId: string, amount: number): void {
    const hero = this.getHero(heroId);
    if (!hero || !Number.isFinite(amount) || amount <= 0) return;
    const dealt = Math.min(amount, hero.hp - 1);
    if (dealt <= 0) return;
    hero.hp -= dealt;
    this.events.push({ type: 'damage', targetId: hero.id, amount: dealt, pos: { x: hero.pos.x, y: hero.pos.y }, sourceId: null });
  }

  // -------------------------------------------------------------------- tick

  tick(dt: number = TICK_DT): void {
    for (const hero of this.heroes) this.updateHero(hero, dt);
    this.updateProjectiles(dt);
    for (const dummy of this.dummies) this.updateDummy(dummy, dt);
    this.time += dt;
  }

  /** Renvoie puis vide la liste des événements survenus depuis le dernier appel. */
  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private updateHero(hero: Hero, dt: number): void {
    hero.prevPos.x = hero.pos.x;
    hero.prevPos.y = hero.pos.y;

    for (const slot of ABILITY_SLOTS) {
      if (hero.cooldowns[slot] > 0) hero.cooldowns[slot] = Math.max(0, hero.cooldowns[slot] - dt);
    }
    hero.hp = Math.min(hero.maxHp, hero.hp + hero.hpRegen * dt);
    hero.mana = Math.min(hero.maxMana, hero.mana + hero.manaRegen * dt);

    hero.moving = false;
    if (hero.path.length === 0) {
      hero.stuckTime = 0;
      return;
    }

    const wp = hero.path[0];
    const dx = wp.x - hero.pos.x;
    const dy = wp.y - hero.pos.y;
    const d = Math.hypot(dx, dy);
    const step = hero.moveSpeed * dt;
    const reaches = d <= step;
    const mx = reaches ? dx : (dx / d) * step;
    const my = reaches ? dy : (dy / d) * step;
    if (d > 1e-6) hero.facing = Math.atan2(dy, dx);

    const next = moveCircle(this.map, hero.pos, { x: mx, y: my }, hero.radius);
    const moved = Math.hypot(next.x - hero.pos.x, next.y - hero.pos.y);
    hero.pos.x = next.x;
    hero.pos.y = next.y;
    hero.moving = moved > 1e-6;

    if (reaches) hero.path.shift();
    // Si un obstacle nous retient trop longtemps, on abandonne le déplacement.
    if (moved < step * 0.25) {
      hero.stuckTime += dt;
      if (hero.stuckTime > STUCK_LIMIT) {
        hero.path = [];
        hero.stuckTime = 0;
      }
    } else {
      hero.stuckTime = 0;
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.prevPos.x = p.pos.x;
      p.prevPos.y = p.pos.y;

      let remaining = Math.min(p.speed * dt, p.range - p.traveled);
      let ended: 'hit' | 'wall' | 'range' | null = null;
      while (remaining > 1e-6 && ended === null) {
        const s = Math.min(PROJECTILE_SUBSTEP, remaining);
        p.pos.x += p.dir.x * s;
        p.pos.y += p.dir.y * s;
        p.traveled += s;
        remaining -= s;

        if (this.map.isBlockedAt(p.pos.x, p.pos.y)) {
          ended = 'wall';
          break;
        }
        const target = this.dummies.find(
          (d) => d.alive && Math.hypot(d.pos.x - p.pos.x, d.pos.y - p.pos.y) <= d.radius + p.radius,
        );
        if (target) {
          this.damageDummy(target, p.damage, p.ownerId);
          ended = 'hit';
        }
      }
      if (ended === null && p.traveled >= p.range - 1e-6) ended = 'range';
      if (ended !== null) {
        this.events.push({ type: 'projectile_end', id: p.id, pos: { x: p.pos.x, y: p.pos.y }, reason: ended });
        this.projectiles.splice(i, 1);
      }
    }
  }

  private damageDummy(dummy: Dummy, amount: number, sourceId: string | null): void {
    const dealt = Math.min(amount, dummy.hp);
    dummy.hp -= dealt;
    dummy.sinceDamage = 0;
    this.events.push({ type: 'damage', targetId: dummy.id, amount: dealt, pos: { x: dummy.pos.x, y: dummy.pos.y }, sourceId });
    if (dummy.hp <= 0) {
      dummy.alive = false;
      dummy.respawnIn = DUMMY_RESPAWN;
      this.events.push({ type: 'death', id: dummy.id });
    }
  }

  private updateDummy(dummy: Dummy, dt: number): void {
    if (!dummy.alive) {
      dummy.respawnIn -= dt;
      if (dummy.respawnIn <= 0) {
        dummy.alive = true;
        dummy.hp = dummy.maxHp;
        dummy.sinceDamage = 0;
        this.events.push({ type: 'respawn', id: dummy.id });
      }
      return;
    }
    dummy.sinceDamage += dt;
    if (dummy.hp < dummy.maxHp && dummy.sinceDamage > DUMMY_REGEN_DELAY) dummy.hp = dummy.maxHp;
  }
}
