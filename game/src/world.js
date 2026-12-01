// MAGNO — the game's rules and state, with no drawing and no browser in it: MAGNO the
// magnet-bot, the pool of scrap orbs, spike mines and sweepers, the magnet's pull and heat,
// collisions, combo and multiplier, graze detection, waves and lives. step() advances one
// fixed step and returns what happened as bit flags, so the caller can react without the
// world knowing about screens or sound. Nothing here allocates after createWorld returns.
import { CHAIN, COMBO, FIELD, GRAZE, LIVES, MAGNET, MINE, ORB, PARTICLE_POOL_SIZE, PLAYER, POOL_SIZE, SWEEPER, WAVE } from './config.js';

export const KIND_ORB_COPPER = 0;
export const KIND_ORB_SILVER = 1;
export const KIND_ORB_GOLD = 2;
export const KIND_MINE = 3;
export const KIND_SWEEPER = 4;

export const EVENT_ORB = 1;
export const EVENT_GRAZE = 2;
export const EVENT_HIT = 4;
export const EVENT_OVERHEAT = 8;
export const EVENT_WAVE_CLEAR = 16;
export const EVENT_OVER = 32;
export const EVENT_SWEEPER_WARN = 64;

const FLOATER_POOL = 12;
const GRAZE_MIN = PLAYER.radius + MINE.radius;
const HIT_DISTANCE = PLAYER.radius + MINE.radius;

function distance(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

export function createWorld(random) {
  const player = {
    x: FIELD.width / 2,
    y: FIELD.height / 2,
    radius: PLAYER.radius,
    invulnerable: 0,
  };
  const entities = [];
  for (let index = 0; index < POOL_SIZE; index += 1) {
    entities.push({ active: false, kind: KIND_ORB_COPPER, x: 0, y: 0, vx: 0, vy: 0, radius: 0, points: 0, grazeCooldown: 0, warn: false, warnTimer: 0, dir: 1, phase: 0 });
  }
  const particles = [];
  for (let index = 0; index < PARTICLE_POOL_SIZE; index += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: '#ffffff', radius: 2 });
  }
  const floaters = [];
  for (let index = 0; index < FLOATER_POOL; index += 1) {
    floaters.push({ active: false, x: 0, y: 0, text: '', life: 0, maxLife: 0.9, color: '#ffd166', size: 22 });
  }
  const state = {
    player,
    entities,
    particles,
    floaters,
    score: 0,
    lives: LIVES,
    wave: 1,
    elapsed: 0,
    waveElapsed: 0,
    breather: 0,
    orbTimer: 0,
    mineTimer: 0,
    sweeperTimer: 0,
    sweepersThisWave: 0,
    goldPending: 0,
    heat: 0,
    overheating: false,
    overheatTimer: 0,
    combo: 0,
    comboTimer: 0,
    chain: 0,
    multiplier: 1,
    lastOrbKind: -1,
    lastHit: '',
    shake: 0,
    banner: '',
    bannerSub: '',
    bannerTimer: 0,
    warnY: -1,
    warnTimer: 0,
    warnDir: 1,
  };

  function reset() {
    player.x = FIELD.width / 2;
    player.y = FIELD.height / 2;
    player.invulnerable = 0;
    for (const entity of entities) entity.active = false;
    for (const particle of particles) particle.active = false;
    for (const floater of floaters) floater.active = false;
    state.score = 0;
    state.lives = LIVES;
    state.wave = 1;
    state.elapsed = 0;
    state.waveElapsed = 0;
    state.breather = 0;
    state.orbTimer = ORB.spawnIntervalBase;
    state.mineTimer = MINE.spawnIntervalBase;
    state.sweeperTimer = 6;
    state.sweepersThisWave = 0;
    state.goldPending = 0;
    state.heat = 0;
    state.overheating = false;
    state.overheatTimer = 0;
    state.combo = 0;
    state.comboTimer = 0;
    state.chain = 0;
    state.multiplier = 1;
    state.lastOrbKind = -1;
    state.lastHit = '';
    state.shake = 0;
    state.banner = '';
    state.bannerSub = '';
    state.bannerTimer = 0;
    state.warnY = -1;
    state.warnTimer = 0;
    state.warnDir = 1;
  }

  function freeEntity() {
    for (let index = 0; index < entities.length; index += 1) {
      if (!entities[index].active) return entities[index];
    }
    return null;
  }

  function freeParticle() {
    for (let index = 0; index < particles.length; index += 1) {
      if (!particles[index].active) return particles[index];
    }
    return null;
  }

  function freeFloater() {
    for (let index = 0; index < floaters.length; index += 1) {
      if (!floaters[index].active) return floaters[index];
    }
    return floaters[0];
  }

  function spawnBurst(x, y, color, count) {
    for (let index = 0; index < count; index += 1) {
      const particle = freeParticle();
      if (particle === null) return;
      const angle = random() * Math.PI * 2;
      const speed = 60 + random() * 180;
      particle.active = true;
      particle.x = x;
      particle.y = y;
      particle.vx = Math.cos(angle) * speed;
      particle.vy = Math.sin(angle) * speed;
      particle.life = 0.4;
      particle.maxLife = 0.4;
      particle.color = color;
      particle.radius = 2 + random() * 2;
    }
  }

  function spawnFloater(x, y, text, color, size) {
    const floater = freeFloater();
    floater.active = true;
    floater.x = x;
    floater.y = y;
    floater.text = text;
    floater.life = 0.9;
    floater.maxLife = 0.9;
    floater.color = color;
    floater.size = size;
    // Stagger: orbs collected together stream into the same spot by the magnet, so
    // two "+N" floaters can spawn at (nearly) the same centre and print on top of
    // each other. Push a newcomer down in 26 px steps until no live floater's centre
    // is within 24 px of it. Floaters all rise at the same speed, so a gap made here
    // holds for their whole life. Points and chain values are untouched; only the
    // text position moves.
    let shifts = 0;
    let crowded = true;
    while (crowded && shifts < 8) {
      crowded = false;
      for (let index = 0; index < floaters.length; index += 1) {
        const other = floaters[index];
        if (!other.active || other === floater) continue;
        const dx = other.x - floater.x;
        const dy = other.y - floater.y;
        if (dx * dx + dy * dy < 24 * 24) {
          floater.y += 26;
          shifts += 1;
          crowded = true;
          break;
        }
      }
    }
  }

  function orbFallSpeed() {
    return ORB.fallSpeedBase + ORB.fallSpeedPerWave * (state.wave - 1);
  }

  function orbInterval() {
    return Math.max(ORB.spawnIntervalFloor, ORB.spawnIntervalBase - ORB.spawnIntervalPerWave * (state.wave - 1));
  }

  function mineInterval() {
    return Math.max(MINE.spawnIntervalFloor, MINE.spawnIntervalBase - MINE.spawnIntervalPerWave * (state.wave - 1));
  }

  function mineDriftSpeed() {
    return Math.min(MINE.driftSpeedCap, MINE.driftSpeedBase + MINE.driftSpeedPerWave * (state.wave - 1));
  }

  function activeMines() {
    const found = [];
    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index];
      if (entity.active && entity.kind === KIND_MINE) found.push(entity);
    }
    return found;
  }

  function spawnOrbOfKind(kind) {
    const entity = freeEntity();
    if (entity === null) return false;
    const spec = kind === KIND_ORB_GOLD ? ORB.gold : kind === KIND_ORB_SILVER ? ORB.silver : ORB.copper;
    entity.active = true;
    entity.kind = kind;
    entity.radius = spec.radius;
    entity.points = spec.points;
    entity.vx = 0;
    entity.vy = orbFallSpeed();
    entity.grazeCooldown = 0;
    entity.phase = random() * Math.PI * 2;
    if (kind === KIND_ORB_GOLD) {
      const mines = activeMines();
      if (mines.length > 0) {
        const mine = mines[Math.floor(random() * mines.length)];
        const angle = random() * Math.PI * 2;
        const gap = 40 + random() * (ORB.gold.nearMinePx - 40);
        entity.x = Math.min(FIELD.width - spec.radius, Math.max(spec.radius, mine.x + Math.cos(angle) * gap));
        entity.y = Math.min(FIELD.height - spec.radius, Math.max(spec.radius, mine.y + Math.sin(angle) * gap));
      } else {
        entity.x = spec.radius + random() * (FIELD.width - spec.radius * 2);
        entity.y = -spec.radius;
      }
    } else {
      entity.x = spec.radius + random() * (FIELD.width - spec.radius * 2);
      entity.y = -spec.radius;
    }
    return true;
  }

  function spawnOrb() {
    const roll = random();
    const goldAllowed = state.wave >= ORB.gold.waveMin;
    let kind = KIND_ORB_COPPER;
    if (roll < ORB.copper.weight) kind = KIND_ORB_COPPER;
    else if (roll < ORB.copper.weight + ORB.silver.weight) kind = KIND_ORB_SILVER;
    else kind = KIND_ORB_GOLD;
    if (kind === KIND_ORB_GOLD && !goldAllowed) kind = KIND_ORB_SILVER;
    if (kind === KIND_ORB_GOLD && activeMines().length === 0) {
      // A gold orb is only worth the risk next to a mine: wait up to 5 s for one to appear.
      state.goldPending = 5;
      return;
    }
    spawnOrbOfKind(kind);
  }

  function spawnMineAt(x, y) {
    const entity = freeEntity();
    if (entity === null) return;
    entity.active = true;
    entity.kind = KIND_MINE;
    entity.radius = MINE.radius;
    entity.points = 0;
    entity.x = Math.min(FIELD.width - MINE.radius, Math.max(MINE.radius, x));
    entity.y = y;
    entity.vx = (random() - 0.5) * 60;
    entity.vy = mineDriftSpeed();
    entity.grazeCooldown = 0;
    entity.phase = random() * Math.PI * 2;
  }

  function spawnMine() {
    const x = MINE.radius + random() * (FIELD.width - MINE.radius * 2);
    spawnMineAt(x, -MINE.radius);
    if (state.wave >= MINE.pairFromWave) {
      // Mine trains: two mines 70 px apart, same lane.
      spawnMineAt(x + MINE.pairGapPx, -MINE.radius);
    }
  }

  function sweepersOnScreen() {
    let count = 0;
    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index];
      if (entity.active && entity.kind === KIND_SWEEPER) count += 1;
    }
    return count;
  }

  function startSweeperWarning() {
    state.warnY = 80 + random() * (FIELD.height - 160);
    state.warnDir = random() < 0.5 ? 1 : -1;
    state.warnTimer = SWEEPER.warnSeconds;
    state.sweepersThisWave += 1;
    return EVENT_SWEEPER_WARN;
  }

  function spawnSweeper() {
    const entity = freeEntity();
    if (entity === null) return;
    entity.active = true;
    entity.kind = KIND_SWEEPER;
    entity.radius = SWEEPER.size / 2;
    entity.points = 0;
    entity.x = state.warnDir === 1 ? -SWEEPER.size : FIELD.width + SWEEPER.size;
    entity.y = state.warnY;
    entity.vx = SWEEPER.speed * state.warnDir;
    entity.vy = 0;
    entity.grazeCooldown = 0;
    entity.dir = state.warnDir;
    entity.phase = 0;
    state.warnY = -1;
  }

  function applyMagnetPull(dt, magnetOn) {
    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index];
      if (!entity.active) continue;
      if (entity.kind === KIND_ORB_COPPER || entity.kind === KIND_ORB_SILVER || entity.kind === KIND_ORB_GOLD) {
        const gap = distance(entity.x, entity.y, player.x, player.y);
        if (magnetOn && gap < MAGNET.radius && gap > 1) {
          const pull = MAGNET.orbPullAccel * dt;
          entity.vx += ((player.x - entity.x) / gap) * pull;
          entity.vy += ((player.y - entity.y) / gap) * pull;
          const speed = Math.sqrt(entity.vx * entity.vx + entity.vy * entity.vy);
          if (speed > MAGNET.orbPullMaxSpeed) {
            entity.vx = (entity.vx / speed) * MAGNET.orbPullMaxSpeed;
            entity.vy = (entity.vy / speed) * MAGNET.orbPullMaxSpeed;
          }
        } else {
          // Drift back to a plain fall when the magnet lets go.
          entity.vx *= 0.9;
          entity.vy += (orbFallSpeed() - entity.vy) * 0.2;
        }
      } else if (entity.kind === KIND_MINE && magnetOn) {
        const gap = distance(entity.x, entity.y, player.x, player.y);
        if (gap < MAGNET.mineDragRadius && gap > 1) {
          entity.x += ((player.x - entity.x) / gap) * MAGNET.mineDragSpeed * dt;
          entity.y += ((player.y - entity.y) / gap) * MAGNET.mineDragSpeed * dt;
        }
      }
    }
  }

  function collectOrb(entity, magnetOn, events) {
    state.combo += COMBO.perOrb;
    state.comboTimer = COMBO.windowSeconds;
    state.lastOrbKind = entity.kind;
    state.multiplier = Math.min(COMBO.multiplierCap, 1 + state.combo * COMBO.multiplierPerCombo);
    let chainBonus = 0;
    if (magnetOn) {
      state.chain += 1;
      chainBonus = CHAIN.perOrbWhileMagnetHeld * state.chain;
    } else {
      state.chain = 0;
    }
    const gained = Math.floor(entity.points * state.multiplier) + chainBonus;
    state.score += gained;
    const color = entity.kind === KIND_ORB_GOLD ? '#ffd166' : entity.kind === KIND_ORB_SILVER ? '#dfe6f2' : '#e07840';
    spawnBurst(entity.x, entity.y, color, 8);
    if (chainBonus > 0) {
      spawnFloater(entity.x, entity.y - 10, `+${gained}`, '#ffd166', 22);
    } else {
      spawnFloater(entity.x, entity.y - 10, `+${gained}`, '#f2f5f9', 22);
    }
    entity.active = false;
    return events | EVENT_ORB;
  }

  function checkGraze(entity) {
    if (entity.grazeCooldown > 0) return 0;
    const gap = distance(entity.x, entity.y, player.x, player.y);
    if (gap > HIT_DISTANCE && gap <= GRAZE.centreDistancePx) {
      entity.grazeCooldown = GRAZE.cooldownPerMineSeconds;
      state.combo += COMBO.grazeBonus;
      state.comboTimer = COMBO.windowSeconds;
      state.multiplier = Math.min(COMBO.multiplierCap, 1 + state.combo * COMBO.multiplierPerCombo);
      state.score += GRAZE.points;
      spawnFloater(player.x, player.y - 34, `GRAZE +${GRAZE.points}`, '#ffd166', 22);
      return EVENT_GRAZE;
    }
    return 0;
  }

  function takeHit(entity, cause) {
    entity.active = false;
    state.lives -= 1;
    player.invulnerable = PLAYER.invulnerable;
    state.combo = 0;
    state.comboTimer = 0;
    state.chain = 0;
    state.multiplier = 1;
    state.lastHit = cause;
    state.shake = 0.25;
    spawnBurst(player.x, player.y, '#ff5a5a', 12);
    spawnFloater(player.x, player.y - 40, '-1 LIFE', '#ff5a5a', 24);
    let events = EVENT_HIT;
    if (state.lives <= 0) events |= EVENT_OVER;
    return events;
  }

  function advanceWave() {
    const cleared = state.wave;
    state.score += WAVE.clearBonusPerWave * cleared;
    state.banner = `WAVE ${cleared} CLEAR`;
    state.bannerSub = `+${WAVE.clearBonusPerWave * cleared} BONUS`;
    state.bannerTimer = 1.0;
    state.wave = cleared + 1;
    state.waveElapsed = 0;
    state.breather = 1.0;
    state.sweepersThisWave = 0;
    state.sweeperTimer = 6;
    return EVENT_WAVE_CLEAR;
  }

  /**
   * One fixed step. `move` is a unit vector {x, y}. With `harmless` set (the title screen's
   * backdrop) orbs and mines drift but nothing scores, nothing hurts and no wave advances.
   */
  function step(dt, move, magnetHeld, harmless) {
    let events = 0;
    state.elapsed += dt;
    if (state.bannerTimer > 0) state.bannerTimer -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);
    if (state.breather > 0) state.breather -= dt;
    if (state.comboTimer > 0) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) {
        state.combo = 0;
        state.multiplier = 1;
      }
    }
    for (let index = 0; index < floaters.length; index += 1) {
      const floater = floaters[index];
      if (!floater.active) continue;
      floater.life -= dt;
      floater.y -= (40 / 0.9) * dt;
      if (floater.life <= 0) floater.active = false;
    }
    for (let index = 0; index < particles.length; index += 1) {
      const particle = particles[index];
      if (!particle.active) continue;
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.96;
      particle.vy *= 0.96;
      if (particle.life <= 0) particle.active = false;
    }

    const magnetOn = magnetHeld && !state.overheating && !harmless;
    if (!magnetOn) state.chain = 0;
    if (!harmless) {
      if (magnetOn) {
        state.heat += MAGNET.heatPerSecond * dt;
        if (state.heat >= 100) {
          state.heat = 100;
          state.overheating = true;
          state.overheatTimer = MAGNET.overheatSeconds;
          events |= EVENT_OVERHEAT;
        }
      } else {
        state.heat = Math.max(0, state.heat - MAGNET.coolPerSecond * dt);
      }
      if (state.overheating) {
        state.overheatTimer -= dt;
        if (state.overheatTimer <= 0) state.overheating = false;
      }
    }

    const speed = harmless ? 0 : magnetOn ? PLAYER.magnetSpeed : state.overheating ? PLAYER.overheatSpeed : PLAYER.speed;
    player.x = Math.min(FIELD.width - player.radius, Math.max(player.radius, player.x + move.x * speed * dt));
    player.y = Math.min(FIELD.height - player.radius, Math.max(player.radius, player.y + move.y * speed * dt));
    if (player.invulnerable > 0) player.invulnerable = Math.max(0, player.invulnerable - dt);

    if (!harmless) {
      state.waveElapsed += dt;
      if (state.waveElapsed >= WAVE.seconds) events |= advanceWave();
    }

    if (state.breather <= 0) {
      state.orbTimer -= dt;
      if (state.orbTimer <= 0) {
        spawnOrb();
        state.orbTimer += orbInterval();
      }
      state.mineTimer -= dt;
      if (state.mineTimer <= 0) {
        spawnMine();
        state.mineTimer += mineInterval();
      }
      if (state.goldPending > 0) {
        state.goldPending -= dt;
        if (activeMines().length > 0) {
          spawnOrbOfKind(KIND_ORB_GOLD);
          state.goldPending = 0;
        } else if (state.goldPending <= 0) {
          spawnOrbOfKind(KIND_ORB_GOLD);
        }
      }
      if (!harmless && state.wave >= SWEEPER.fromWave && state.sweepersThisWave < 1 && sweepersOnScreen() < SWEEPER.maxOnScreen) {
        state.sweeperTimer -= dt;
        if (state.sweeperTimer <= 0) events |= startSweeperWarning();
      }
    }
    if (state.warnTimer > 0) {
      state.warnTimer -= dt;
      if (state.warnTimer <= 0) spawnSweeper();
    }

    applyMagnetPull(dt, magnetOn);

    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index];
      if (!entity.active) continue;
      if (entity.grazeCooldown > 0) entity.grazeCooldown -= dt;
      if (entity.kind === KIND_ORB_COPPER || entity.kind === KIND_ORB_SILVER || entity.kind === KIND_ORB_GOLD) {
        entity.x += entity.vx * dt;
        entity.y += entity.vy * dt;
        if (entity.y > FIELD.height + 40 || entity.x < -60 || entity.x > FIELD.width + 60) {
          entity.active = false;
          continue;
        }
        if (harmless) continue;
        const gap = distance(entity.x, entity.y, player.x, player.y);
        if (gap < player.radius + entity.radius) events = collectOrb(entity, magnetOn, events);
      } else if (entity.kind === KIND_MINE) {
        entity.x += entity.vx * dt;
        entity.y += entity.vy * dt;
        if (entity.y > FIELD.height + 40 || entity.x < -60 || entity.x > FIELD.width + 60) {
          entity.active = false;
          continue;
        }
        if (harmless) continue;
        const gap = distance(entity.x, entity.y, player.x, player.y);
        if (gap < HIT_DISTANCE) {
          if (player.invulnerable === 0) {
            events |= takeHit(entity, 'SPIKE MINE');
            if (events & EVENT_OVER) break;
          }
        } else {
          events |= checkGraze(entity);
        }
      } else if (entity.kind === KIND_SWEEPER) {
        entity.x += entity.vx * dt;
        if (entity.x < -80 || entity.x > FIELD.width + 80) {
          entity.active = false;
          continue;
        }
        if (harmless) continue;
        const gap = distance(entity.x, entity.y, player.x, player.y);
        if (gap < player.radius + entity.radius) {
          if (player.invulnerable === 0) {
            events |= takeHit(entity, 'SWEEPER');
            if (events & EVENT_OVER) break;
          }
        } else {
          events |= checkGraze(entity);
        }
      }
    }
    return events;
  }

  reset();
  return { state, reset, step };
}
