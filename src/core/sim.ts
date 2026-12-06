import { ABILITY_SLOTS, CHAMPIONS } from './abilities';
import type { AbilitySlot, SlowDef } from './abilities';
import { moveCircle } from './collision';
import { effectiveMoveSpeed, inAttackRange, mitigate } from './combat';
import type { DamageType } from './combat';
import type { Combatant, Dummy, Hero, Missile, Projectile, Zone } from './entities';
import type { ArenaMap, Team } from './map';
import { normalize } from './math';
import type { Vec2 } from './math';
import { findPath } from './pathfinding';

/**
 * Simulation de partie, indépendante de tout moteur de rendu.
 *
 * Principe d'autorité : l'état n'est modifié que par `apply(commande)` et `tick(dt)`.
 * En entraînement le client exécute cette simulation lui-même ; en multijoueur, c'est le
 * serveur qui l'exécutera et les clients n'enverront que des commandes. Le client exprime
 * des intentions (« attaque cette cible ») ; c'est la simulation qui décide des portées,
 * des cadences, des dégâts et des morts.
 */

/** Pas de temps fixe de la simulation, en secondes (60 Hz). */
export const TICK_DT = 1 / 60;

/** Délai de réapparition d'un héros mort, en secondes (fixe pour l'instant, il dépendra du niveau). */
export const HERO_RESPAWN = 5;
export const DUMMY_RESPAWN = 3;

const PROJECTILE_SUBSTEP = 16;
const STUCK_LIMIT = 0.3;
const REPATH_INTERVAL = 0.25;
const DUMMY_REGEN_DELAY = 4;
const DUMMY_RADIUS = 28;
const DUMMY_MAX_HP = 500;
/** Un bond vers un point très proche reste un vrai bond : distance minimale parcourue. */
const MIN_DASH = 100;

export type Command =
  | { type: 'move'; heroId: string; target: Vec2 }
  | { type: 'stop'; heroId: string }
  | { type: 'attack'; heroId: string; targetId: string }
  /** `targetId` : la cible choisie, pour les compétences qui en demandent une. */
  | { type: 'cast'; heroId: string; slot: AbilitySlot; aim: Vec2; targetId?: string };

export type CommandFailure =
  | 'unknown_hero'
  | 'dead'
  | 'invalid'
  | 'invalid_target'
  | 'no_ability'
  | 'cooldown'
  | 'no_mana'
  | 'out_of_range'
  | 'no_path';

export type CommandResult = { ok: true } | { ok: false; reason: CommandFailure };

export type SimEvent =
  | { type: 'cast'; heroId: string; slot: AbilitySlot; dir: Vec2 }
  | { type: 'attack'; attackerId: string; targetId: string }
  | { type: 'projectile_spawn'; id: string; abilityId: string }
  | { type: 'projectile_end'; id: string; pos: Vec2; reason: 'hit' | 'wall' | 'range' }
  | { type: 'missile_spawn'; id: string; abilityId: string | null }
  | { type: 'missile_end'; id: string; pos: Vec2; reason: 'hit' | 'lost' }
  | { type: 'dash'; heroId: string; from: Vec2; to: Vec2 }
  | { type: 'dash_end'; heroId: string; pos: Vec2 }
  | { type: 'zone_spawn'; id: string; abilityId: string; pos: Vec2; radius: number; delay: number }
  | { type: 'zone_end'; id: string; abilityId: string; pos: Vec2; radius: number; hits: number }
  | { type: 'slow'; targetId: string; amount: number; duration: number }
  | { type: 'passive'; heroId: string; targetId: string }
  | { type: 'damage'; targetId: string; amount: number; damageType: DamageType; pos: Vec2; sourceId: string | null }
  | { type: 'death'; id: string; killerId: string | null }
  | { type: 'respawn'; id: string };

export interface DummyOptions {
  maxHp?: number;
  armor?: number;
  magicResist?: number;
}

const finite = (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y);

/** Direction du regard d'un héros qui apparaît : vers le centre de l'arène. */
const spawnFacing = (team: Team): number => (team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4);

export class Simulation {
  readonly heroes: Hero[] = [];
  readonly dummies: Dummy[] = [];
  readonly projectiles: Projectile[] = [];
  readonly missiles: Missile[] = [];
  readonly zones: Zone[] = [];
  /** Temps de simulation écoulé, en secondes. */
  time = 0;

  private events: SimEvent[] = [];
  private nextId = 1;

  constructor(readonly map: ArenaMap) {}

  // ---------------------------------------------------------------- création

  /**
   * Fait apparaître un héros. Sans `at`, il apparaît au point de base de son équipe ;
   * en partie à plusieurs, chaque coéquipier reçoit un point voisin pour ne pas se superposer.
   */
  spawnHero(championId: string, team: Team, at?: Vec2): Hero {
    const def = CHAMPIONS[championId];
    if (!def) throw new Error(`Champion inconnu : ${championId}`);
    const spawn = at ?? this.map.spawns[team];
    const s = def.stats;
    const hero: Hero = {
      id: `hero-${this.nextId++}`,
      kind: 'hero',
      championId,
      team,
      pos: { x: spawn.x, y: spawn.y },
      prevPos: { x: spawn.x, y: spawn.y },
      facing: spawnFacing(team),
      spawn: { x: spawn.x, y: spawn.y },
      radius: s.radius,
      hp: s.maxHp,
      maxHp: s.maxHp,
      armor: s.armor,
      magicResist: s.magicResist,
      alive: true,
      respawnIn: 0,
      mana: s.maxMana,
      maxMana: s.maxMana,
      hpRegen: s.hpRegen,
      manaRegen: s.manaRegen,
      moveSpeed: s.moveSpeed,
      path: [],
      moving: false,
      cooldowns: { Q: 0, W: 0, E: 0, R: 0 },
      stuckTime: 0,
      attackDamage: s.attackDamage,
      attackSpeed: s.attackSpeed,
      attackRange: s.attackRange,
      missileSpeed: s.missileSpeed,
      attackTimer: 0,
      attackTarget: null,
      repathIn: 0,
      kills: 0,
      deaths: 0,
      dash: null,
      slows: [],
      passiveStacks: 0,
      passiveTargetId: null,
      passiveTimer: 0,
    };
    this.heroes.push(hero);
    return hero;
  }

  /** Les mannequins appartiennent toujours à l'équipe rouge : ce sont les cibles du joueur bleu. */
  addDummy(pos: Vec2, options: DummyOptions = {}): Dummy {
    const maxHp = options.maxHp ?? DUMMY_MAX_HP;
    const dummy: Dummy = {
      id: `dummy-${this.nextId++}`,
      kind: 'dummy',
      team: 'red',
      pos: { x: pos.x, y: pos.y },
      radius: DUMMY_RADIUS,
      hp: maxHp,
      maxHp,
      armor: options.armor ?? 0,
      magicResist: options.magicResist ?? 0,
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

  /** Tout ce qui peut être attaqué : héros ou mannequin. */
  getCombatant(id: string): Combatant | undefined {
    return this.heroes.find((h) => h.id === id) ?? this.dummies.find((d) => d.id === id);
  }

  // --------------------------------------------------------------- commandes

  /** Applique une commande après validation. Les commandes invalides sont ignorées. */
  apply(cmd: Command): CommandResult {
    const hero = this.getHero(cmd.heroId);
    if (!hero) return { ok: false, reason: 'unknown_hero' };
    if (!hero.alive && cmd.type !== 'stop') return { ok: false, reason: 'dead' };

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
        // Un ordre de déplacement explicite annule la poursuite en cours.
        hero.attackTarget = null;
        return { ok: true };
      }
      case 'stop': {
        hero.path = [];
        hero.attackTarget = null;
        return { ok: true };
      }
      case 'attack': {
        const target = typeof cmd.targetId === 'string' ? this.getCombatant(cmd.targetId) : undefined;
        if (!target || !target.alive || target.team === hero.team) return { ok: false, reason: 'invalid_target' };
        hero.attackTarget = target.id;
        hero.path = [];
        hero.repathIn = 0;
        hero.stuckTime = 0;
        return { ok: true };
      }
      case 'cast': {
        if (!finite(cmd.aim) || !ABILITY_SLOTS.includes(cmd.slot)) return { ok: false, reason: 'invalid' };
        return this.cast(hero, cmd.slot, cmd.aim, cmd.targetId);
      }
    }
  }

  private cast(hero: Hero, slot: AbilitySlot, aim: Vec2, targetId: string | undefined): CommandResult {
    const def = CHAMPIONS[hero.championId]?.abilities[slot];
    if (!def) return { ok: false, reason: 'no_ability' };
    if (hero.cooldowns[slot] > 0) return { ok: false, reason: 'cooldown' };
    if (hero.mana < def.manaCost) return { ok: false, reason: 'no_mana' };

    let dir = normalize({ x: aim.x - hero.pos.x, y: aim.y - hero.pos.y });

    // Une compétence ciblée se vérifie avant tout paiement : un refus ne coûte ni mana ni recharge.
    let target: Combatant | undefined;
    if (def.kind === 'targeted') {
      target = typeof targetId === 'string' ? this.getCombatant(targetId) : undefined;
      if (!target || !target.alive || target.team === hero.team) return { ok: false, reason: 'invalid_target' };
      if (!inAttackRange(hero.pos, def.range, target)) return { ok: false, reason: 'out_of_range' };
      dir = normalize({ x: target.pos.x - hero.pos.x, y: target.pos.y - hero.pos.y });
    }
    if (dir.x === 0 && dir.y === 0) dir = { x: Math.cos(hero.facing), y: Math.sin(hero.facing) };

    hero.mana -= def.manaCost;
    hero.cooldowns[slot] = def.cooldown;
    hero.facing = Math.atan2(dir.y, dir.x);
    this.events.push({ type: 'cast', heroId: hero.id, slot, dir });

    switch (def.kind) {
      case 'skillshot': {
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
          damageType: def.damageType,
          range: def.range,
          traveled: 0,
        };
        this.projectiles.push(projectile);
        this.events.push({ type: 'projectile_spawn', id: projectile.id, abilityId: def.id });
        break;
      }
      case 'dash': {
        const wanted = Math.hypot(aim.x - hero.pos.x, aim.y - hero.pos.y);
        const distance = wanted < 1 ? def.distance : Math.min(def.distance, Math.max(MIN_DASH, wanted));
        hero.dash = { dir, remaining: distance, speed: def.speed };
        // Le trajet en cours part de l'ancienne position : on le laisse de côté ; la poursuite, elle, reprend après le bond.
        hero.path = [];
        hero.repathIn = 0;
        this.events.push({
          type: 'dash',
          heroId: hero.id,
          from: { x: hero.pos.x, y: hero.pos.y },
          to: { x: hero.pos.x + dir.x * distance, y: hero.pos.y + dir.y * distance },
        });
        break;
      }
      case 'zone': {
        const wanted = Math.hypot(aim.x - hero.pos.x, aim.y - hero.pos.y);
        const reach = Math.min(wanted, def.range);
        const zone: Zone = {
          id: `zone-${this.nextId++}`,
          abilityId: def.id,
          ownerId: hero.id,
          team: hero.team,
          pos: { x: hero.pos.x + dir.x * reach, y: hero.pos.y + dir.y * reach },
          radius: def.radius,
          delay: def.delay,
          remaining: def.delay,
          damage: def.damage,
          damageType: def.damageType,
          slow: def.slow ?? null,
        };
        this.zones.push(zone);
        this.events.push({
          type: 'zone_spawn',
          id: zone.id,
          abilityId: def.id,
          pos: { x: zone.pos.x, y: zone.pos.y },
          radius: zone.radius,
          delay: zone.delay,
        });
        break;
      }
      case 'targeted': {
        if (!target) break; // impossible : validé plus haut
        const origin = { x: hero.pos.x + dir.x * hero.radius, y: hero.pos.y + dir.y * hero.radius };
        const missile: Missile = {
          id: `missile-${this.nextId++}`,
          abilityId: def.id,
          ownerId: hero.id,
          team: hero.team,
          targetId: target.id,
          pos: origin,
          prevPos: { x: origin.x, y: origin.y },
          dir,
          speed: def.speed,
          damage: def.damage,
          damageType: def.damageType,
          missingHpRatio: def.missingHpRatio,
          bonus: null,
        };
        this.missiles.push(missile);
        this.events.push({ type: 'missile_spawn', id: missile.id, abilityId: def.id });
        break;
      }
    }
    return { ok: true };
  }

  /**
   * Outil d'entraînement : inflige des dégâts purs à un héros, sans source. Il peut le tuer.
   * Sert à tester l'affichage de la vie et la réapparition ; ce n'est pas une commande de jeu.
   */
  trainingHurt(heroId: string, amount: number): void {
    const hero = this.getHero(heroId);
    if (!hero) return;
    this.dealDamage(hero, amount, 'true', null);
  }

  // -------------------------------------------------------------------- tick

  tick(dt: number = TICK_DT): void {
    for (const hero of this.heroes) this.updateHero(hero, dt);
    this.updateProjectiles(dt);
    this.updateMissiles(dt);
    this.updateZones(dt);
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

    if (!hero.alive) {
      hero.moving = false;
      hero.respawnIn -= dt;
      if (hero.respawnIn <= 0) this.respawnHero(hero);
      return;
    }

    for (const slot of ABILITY_SLOTS) {
      if (hero.cooldowns[slot] > 0) hero.cooldowns[slot] = Math.max(0, hero.cooldowns[slot] - dt);
    }
    hero.attackTimer = Math.max(0, hero.attackTimer - dt);
    hero.hp = Math.min(hero.maxHp, hero.hp + hero.hpRegen * dt);
    hero.mana = Math.min(hero.maxMana, hero.mana + hero.manaRegen * dt);
    this.updateStatuses(hero, dt);

    hero.moving = false;
    // Pendant un bond, le héros ne contrôle plus ses déplacements ni ses attaques.
    if (hero.dash) {
      this.updateDash(hero, dt);
      return;
    }
    this.updateAttack(hero, dt);
    if (hero.path.length === 0) {
      hero.stuckTime = 0;
      return;
    }

    const wp = hero.path[0];
    const dx = wp.x - hero.pos.x;
    const dy = wp.y - hero.pos.y;
    const d = Math.hypot(dx, dy);
    const step = effectiveMoveSpeed(hero) * dt;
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
    // Si un obstacle nous retient trop longtemps, on abandonne le déplacement (et la poursuite).
    if (moved < step * 0.25) {
      hero.stuckTime += dt;
      if (hero.stuckTime > STUCK_LIMIT) {
        hero.path = [];
        hero.stuckTime = 0;
        hero.attackTarget = null;
      }
    } else {
      hero.stuckTime = 0;
    }
  }

  // ------------------------------------------------------------------ attaque

  /**
   * Poursuite et attaque automatique : tant que la cible est valide, le héros s'en approche
   * jusqu'à portée, s'arrête, puis frappe à chaque fois que sa cadence le permet.
   */
  private updateAttack(hero: Hero, dt: number): void {
    if (hero.attackTarget === null) return;
    const target = this.getCombatant(hero.attackTarget);
    if (!target || !target.alive || target.team === hero.team) {
      hero.attackTarget = null;
      hero.path = [];
      return;
    }

    if (inAttackRange(hero.pos, hero.attackRange, target)) {
      hero.path = [];
      hero.facing = Math.atan2(target.pos.y - hero.pos.y, target.pos.x - hero.pos.x);
      if (hero.attackTimer <= 0) this.performAttack(hero, target);
      return;
    }

    // Hors de portée : on se rapproche, en recalculant le chemin de temps en temps car la cible peut bouger.
    hero.repathIn -= dt;
    if (hero.repathIn <= 0 || hero.path.length === 0) {
      const path = findPath(this.map, hero.pos, target.pos, hero.radius);
      hero.repathIn = REPATH_INTERVAL;
      if (!path) {
        hero.attackTarget = null;
        hero.path = [];
        return;
      }
      hero.path = path;
    }
  }

  private performAttack(hero: Hero, target: Combatant): void {
    hero.attackTimer = 1 / hero.attackSpeed;
    this.events.push({ type: 'attack', attackerId: hero.id, targetId: target.id });

    const bonus = this.advancePassive(hero, target);

    // Corps à corps : le coup touche tout de suite.
    if (hero.missileSpeed <= 0) {
      this.dealDamage(target, hero.attackDamage, 'physical', hero.id);
      if (bonus && target.alive) this.dealDamage(target, bonus.damage, bonus.type, hero.id);
      return;
    }

    const dir = normalize({ x: target.pos.x - hero.pos.x, y: target.pos.y - hero.pos.y });
    const origin = { x: hero.pos.x + dir.x * hero.radius, y: hero.pos.y + dir.y * hero.radius };
    const missile: Missile = {
      id: `missile-${this.nextId++}`,
      abilityId: null,
      ownerId: hero.id,
      team: hero.team,
      targetId: target.id,
      pos: origin,
      prevPos: { x: origin.x, y: origin.y },
      dir,
      speed: hero.missileSpeed,
      damage: hero.attackDamage,
      damageType: 'physical',
      missingHpRatio: 0,
      bonus,
    };
    this.missiles.push(missile);
    this.events.push({ type: 'missile_spawn', id: missile.id, abilityId: null });
  }

  /**
   * Passive « tous les N coups » : compte les attaques consécutives sur la même cible.
   * Renvoie les dégâts supplémentaires de ce coup si le cycle vient de se terminer, sinon null.
   */
  private advancePassive(hero: Hero, target: Combatant): { damage: number; type: DamageType } | null {
    const passive = CHAMPIONS[hero.championId]?.passive;
    if (!passive) return null;
    const continuing = hero.passiveTargetId === target.id && hero.passiveTimer > 0;
    hero.passiveStacks = continuing ? hero.passiveStacks + 1 : 1;
    hero.passiveTargetId = target.id;
    hero.passiveTimer = passive.window;
    if (hero.passiveStacks < passive.hits) return null;
    this.resetPassive(hero);
    this.events.push({ type: 'passive', heroId: hero.id, targetId: target.id });
    return { damage: passive.bonusDamage, type: passive.damageType };
  }

  private resetPassive(hero: Hero): void {
    hero.passiveStacks = 0;
    hero.passiveTargetId = null;
    hero.passiveTimer = 0;
  }

  // ------------------------------------------------- bond, états et zones

  private updateDash(hero: Hero, dt: number): void {
    const dash = hero.dash;
    if (!dash) return;
    const step = Math.min(dash.speed * dt, dash.remaining);
    const next = moveCircle(this.map, hero.pos, { x: dash.dir.x * step, y: dash.dir.y * step }, hero.radius);
    const moved = Math.hypot(next.x - hero.pos.x, next.y - hero.pos.y);
    hero.pos.x = next.x;
    hero.pos.y = next.y;
    hero.moving = moved > 1e-6;
    dash.remaining -= step;
    // Le bond s'arrête quand la distance est parcourue, ou quand un obstacle retient le héros.
    if (dash.remaining <= 1e-6 || moved < step * 0.5) {
      hero.dash = null;
      hero.moving = false;
      this.events.push({ type: 'dash_end', heroId: hero.id, pos: { x: hero.pos.x, y: hero.pos.y } });
    }
  }

  /** Fait vieillir les ralentissements et le cycle de la passive. */
  private updateStatuses(hero: Hero, dt: number): void {
    if (hero.slows.length > 0) {
      for (const slow of hero.slows) slow.remaining -= dt;
      hero.slows = hero.slows.filter((slow) => slow.remaining > 0);
    }
    if (hero.passiveTimer > 0) {
      hero.passiveTimer -= dt;
      if (hero.passiveTimer <= 0) this.resetPassive(hero);
    }
  }

  /** Un ralentissement de la même compétence ne s'empile pas : il est rafraîchi. */
  private applySlow(target: Combatant, slow: SlowDef, abilityId: string): void {
    if (target.kind !== 'hero' || !target.alive) return;
    const existing = target.slows.find((s) => s.abilityId === abilityId);
    if (existing) {
      existing.amount = slow.amount;
      existing.remaining = slow.duration;
    } else {
      target.slows.push({ amount: slow.amount, remaining: slow.duration, abilityId });
    }
    this.events.push({ type: 'slow', targetId: target.id, amount: slow.amount, duration: slow.duration });
  }

  /** Les zones éclatent à la fin de leur délai et touchent tous les ennemis dedans, même si leur lanceur est tombé. */
  private updateZones(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const zone = this.zones[i];
      zone.remaining -= dt;
      if (zone.remaining > 0) continue;
      this.zones.splice(i, 1);

      const inside = [...this.heroes, ...this.dummies].filter(
        (c) => c.alive && c.team !== zone.team && Math.hypot(c.pos.x - zone.pos.x, c.pos.y - zone.pos.y) <= zone.radius + c.radius,
      );
      for (const c of inside) {
        this.dealDamage(c, zone.damage, zone.damageType, zone.ownerId);
        if (zone.slow) this.applySlow(c, zone.slow, zone.abilityId);
      }
      this.events.push({
        type: 'zone_end',
        id: zone.id,
        abilityId: zone.abilityId,
        pos: { x: zone.pos.x, y: zone.pos.y },
        radius: zone.radius,
        hits: inside.length,
      });
    }
  }

  /** Les missiles suivent leur cible, traversent les obstacles et ne ratent jamais ; si la cible meurt avant, ils disparaissent. */
  private updateMissiles(dt: number): void {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.prevPos.x = m.pos.x;
      m.prevPos.y = m.pos.y;

      const target = this.getCombatant(m.targetId);
      if (!target || !target.alive) {
        this.events.push({ type: 'missile_end', id: m.id, pos: { x: m.pos.x, y: m.pos.y }, reason: 'lost' });
        this.missiles.splice(i, 1);
        continue;
      }

      const dx = target.pos.x - m.pos.x;
      const dy = target.pos.y - m.pos.y;
      const d = Math.hypot(dx, dy);
      const step = m.speed * dt;
      if (d <= step + target.radius * 0.5) {
        m.pos.x = target.pos.x;
        m.pos.y = target.pos.y;
        this.events.push({ type: 'missile_end', id: m.id, pos: { x: m.pos.x, y: m.pos.y }, reason: 'hit' });
        this.missiles.splice(i, 1);
        const missing = target.maxHp - target.hp;
        this.dealDamage(target, m.damage + m.missingHpRatio * missing, m.damageType, m.ownerId);
        if (m.bonus && target.alive) this.dealDamage(target, m.bonus.damage, m.bonus.type, m.ownerId);
        continue;
      }
      m.dir.x = dx / d;
      m.dir.y = dy / d;
      m.pos.x += m.dir.x * step;
      m.pos.y += m.dir.y * step;
    }
  }

  // ------------------------------------------------------------------ dégâts

  /**
   * Seul point d'entrée des dégâts : applique les résistances, retire la vie, déclenche la mort.
   * Renvoie les points de vie réellement retirés (jamais plus que ce qu'il restait).
   */
  private dealDamage(target: Combatant, raw: number, type: DamageType, sourceId: string | null): number {
    if (!target.alive) return 0;
    const dealt = Math.min(mitigate(raw, type, target.armor, target.magicResist), target.hp);
    if (dealt <= 0) return 0;

    target.hp -= dealt;
    if (target.kind === 'dummy') target.sinceDamage = 0;
    this.events.push({
      type: 'damage',
      targetId: target.id,
      amount: dealt,
      damageType: type,
      pos: { x: target.pos.x, y: target.pos.y },
      sourceId,
    });
    if (target.hp <= 0) this.kill(target, sourceId);
    return dealt;
  }

  private kill(target: Combatant, killerId: string | null): void {
    target.hp = 0;
    target.alive = false;
    if (target.kind === 'hero') {
      target.respawnIn = HERO_RESPAWN;
      target.deaths++;
      target.path = [];
      target.attackTarget = null;
      target.moving = false;
      target.dash = null;
      target.slows = [];
      this.resetPassive(target);
    } else {
      target.respawnIn = DUMMY_RESPAWN;
    }
    const killer = killerId === null ? undefined : this.getHero(killerId);
    if (killer) killer.kills++;
    this.events.push({ type: 'death', id: target.id, killerId });
  }

  private respawnHero(hero: Hero): void {
    const spawn = hero.spawn;
    hero.pos.x = spawn.x;
    hero.pos.y = spawn.y;
    hero.prevPos.x = spawn.x;
    hero.prevPos.y = spawn.y;
    hero.facing = spawnFacing(hero.team);
    hero.hp = hero.maxHp;
    hero.mana = hero.maxMana;
    hero.alive = true;
    hero.respawnIn = 0;
    hero.path = [];
    hero.attackTarget = null;
    hero.attackTimer = 0;
    hero.dash = null;
    hero.slows = [];
    this.resetPassive(hero);
    this.events.push({ type: 'respawn', id: hero.id });
  }

  // ------------------------------------------------------------ projectiles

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
        const target = this.findProjectileTarget(p);
        if (target) {
          this.dealDamage(target, p.damage, p.damageType, p.ownerId);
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

  /** Première cible ennemie vivante touchée par le projectile (jamais un allié, ni son tireur). */
  private findProjectileTarget(p: Projectile): Combatant | undefined {
    const touches = (c: Combatant): boolean =>
      c.alive && c.team !== p.team && Math.hypot(c.pos.x - p.pos.x, c.pos.y - p.pos.y) <= c.radius + p.radius;
    return this.heroes.find(touches) ?? this.dummies.find(touches);
  }

  // ------------------------------------------------------------- mannequins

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
