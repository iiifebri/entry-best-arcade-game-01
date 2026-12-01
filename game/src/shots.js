// MAGNO — the screenshot scenes behind ?shot=start|play|action|end. Each one plays the
// real rules forward from a fresh world for a fixed number of steps, steered by a
// magnet-aware autopilot (look ahead each way MAGNO could move, keep clear of mines,
// pull orbs in only when no mine is close enough to get dragged along), so the frame is
// what a short game really looks like and the same seed always gives the same frame.
// The play and action scenes run twice: pass 1 finds the best step, pass 2 re-simulates
// from the same seed and stops there, so the frame is reproducible.
import { FIELD, MAGNET, PLAYER, STEP } from './config.js';
import { createRandom } from './random.js';
import { EVENT_OVER, KIND_MINE, KIND_ORB_COPPER, KIND_ORB_GOLD, KIND_ORB_SILVER, KIND_SWEEPER, createWorld } from './world.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_SECONDS = 26;
const PLAY_EXTENDED_SECONDS = 60;
const ACTION_SECONDS = 100;
const END_LIMIT_SECONDS = 600;
/**
 * How far ahead, in seconds, the autopilot checks each way it could move: the play and
 * action scenes' pilot looks well ahead and keeps its lives; the end scene's looks only
 * a moment ahead, so it is caught out once the mines speed up, as a hurried player is.
 */
const HORIZON_PLAY = 0.7;
const HORIZON_END = 0.25;
const SAMPLE = 1 / 30;
/** The 9 candidate moves: 8 directions plus staying put. */
const DIRECTIONS = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: 0.7071, y: 0.7071 },
  { x: -0.7071, y: 0.7071 },
  { x: 0.7071, y: -0.7071 },
  { x: -0.7071, y: -0.7071 },
];
/** How close, centre to centre, the autopilot lets MAGNO come to a mine or sweeper. */
const SAFE_DISTANCE = 45;

function isOrb(kind) {
  return kind === KIND_ORB_COPPER || kind === KIND_ORB_SILVER || kind === KIND_ORB_GOLD;
}

function nearestOrb(state) {
  const player = state.player;
  let best = null;
  let bestGap = Infinity;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active || !isOrb(entity.kind)) continue;
    const dx = entity.x - player.x;
    const dy = entity.y - player.y;
    const gap = dx * dx + dy * dy;
    if (gap < bestGap) {
      bestGap = gap;
      best = entity;
    }
  }
  return best;
}

function nearestMineGap(state) {
  const player = state.player;
  let best = Infinity;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active || (entity.kind !== KIND_MINE && entity.kind !== KIND_SWEEPER)) continue;
    const dx = entity.x - player.x;
    const dy = entity.y - player.y;
    const gap = Math.sqrt(dx * dx + dy * dy);
    if (gap < best) best = gap;
  }
  return best;
}

function nearestOrbGap(state) {
  const player = state.player;
  let best = Infinity;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active || !isOrb(entity.kind)) continue;
    const dx = entity.x - player.x;
    const dy = entity.y - player.y;
    const gap = Math.sqrt(dx * dx + dy * dy);
    if (gap < best) best = gap;
  }
  return best;
}

/**
 * Magnet decision: ON when at least one orb is inside the magnet radius, no mine is
 * inside the mine-check radius, and the heat is below 70. The mine-check radius sits
 * INSIDE the 150 px mine-drag radius, so mines between the check and 150 px still get
 * dragged in while the magnet is on: that drag is the visible risk the play shot shows.
 */
function decideMagnet(state, mineCheck, ignoreMineCheck) {
  if (state.overheating) return false;
  if (nearestOrbGap(state) > MAGNET.radius) return false;
  if (state.heat >= 70) return false;
  if (!ignoreMineCheck && nearestMineGap(state) < mineCheck) return false;
  return true;
}

/** Seconds until moving in `move` runs MAGNO into a mine or sweeper; Infinity when it never does. */
function timeToHit(state, move, magnetOn, horizon) {
  const player = state.player;
  const speed = state.overheating ? PLAYER.overheatSpeed : magnetOn ? PLAYER.magnetSpeed : PLAYER.speed;
  for (let t = SAMPLE; t <= horizon; t += SAMPLE) {
    const x = Math.min(FIELD.width - player.radius, Math.max(player.radius, player.x + move.x * speed * t));
    const y = Math.min(FIELD.height - player.radius, Math.max(player.radius, player.y + move.y * speed * t));
    for (let index = 0; index < state.entities.length; index += 1) {
      const entity = state.entities[index];
      if (!entity.active || (entity.kind !== KIND_MINE && entity.kind !== KIND_SWEEPER)) continue;
      let ex = entity.x + entity.vx * t;
      let ey = entity.y + entity.vy * t;
      if (magnetOn && entity.kind === KIND_MINE) {
        const dx = player.x - entity.x;
        const dy = player.y - entity.y;
        const gap = Math.sqrt(dx * dx + dy * dy);
        if (gap < MAGNET.mineDragRadius && gap > 1) {
          ex += (dx / gap) * MAGNET.mineDragSpeed * t;
          ey += (dy / gap) * MAGNET.mineDragSpeed * t;
        }
      }
      const dx = ex - x;
      const dy = ey - y;
      if (dx * dx + dy * dy < SAFE_DISTANCE * SAFE_DISTANCE) return t;
    }
  }
  return Infinity;
}

/**
 * Of the safe ways to move, the one toward the nearest orb (or the one that holds
 * position near the orb stream while the magnet is on); else the one that is hit last.
 */
function autopilot(state, horizon, mineCheck, ignoreMineCheck) {
  const player = state.player;
  const magnetOn = decideMagnet(state, mineCheck, ignoreMineCheck);
  const orb = nearestOrb(state);
  const targetX = magnetOn ? player.x : orb === null ? FIELD.width / 2 : orb.x;
  const targetY = magnetOn ? player.y : orb === null ? FIELD.height / 2 : orb.y;
  let bestMove = DIRECTIONS[0];
  let bestTime = -1;
  let bestTargetGap = Infinity;
  for (let index = 0; index < DIRECTIONS.length; index += 1) {
    const move = DIRECTIONS[index];
    const time = timeToHit(state, move, magnetOn, horizon);
    if (time === Infinity) {
      const speed = state.overheating ? PLAYER.overheatSpeed : magnetOn ? PLAYER.magnetSpeed : PLAYER.speed;
      const px = Math.min(FIELD.width - player.radius, Math.max(player.radius, player.x + move.x * speed * 0.5));
      const py = Math.min(FIELD.height - player.radius, Math.max(player.radius, player.y + move.y * speed * 0.5));
      const dx = px - targetX;
      const dy = py - targetY;
      const gap = dx * dx + dy * dy;
      if (gap < bestTargetGap) {
        bestTargetGap = gap;
        bestMove = move;
        bestTime = Infinity;
      }
    } else if (bestTime !== Infinity && time > bestTime) {
      bestTime = time;
      bestMove = move;
    }
  }
  return { move: bestMove, magnet: magnetOn };
}

/** Is a mine inside the magnet ring right now, while the magnet is on? */
function mineInRing(state) {
  const player = state.player;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active || entity.kind !== KIND_MINE) continue;
    const dx = entity.x - player.x;
    const dy = entity.y - player.y;
    if (dx * dx + dy * dy < MAGNET.radius * MAGNET.radius) return true;
  }
  return false;
}

/** Is MAGNO clear of the edges, so the magnet ring is not clipped by the frame? */
function playerInFrame(state) {
  const player = state.player;
  return player.x >= 200 && player.x <= 1080 && player.y >= 150 && player.y <= 600;
}

/** How many live orbs are inside the magnet ring right now (the streaming mass). */
function orbsInRing(state) {
  const player = state.player;
  let count = 0;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active || !isOrb(entity.kind)) continue;
    const dx = entity.x - player.x;
    const dy = entity.y - player.y;
    if (dx * dx + dy * dy < MAGNET.radius * MAGNET.radius) count += 1;
  }
  return count;
}

/** Is the top-centre SCORE band (x 450-830, y 0-90) clear of every entity centre, so the SCORE number is never covered by an orb, mine or sweeper? */
function hudBandClear(state) {
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (!entity.active) continue;
    if (!isOrb(entity.kind) && entity.kind !== KIND_MINE && entity.kind !== KIND_SWEEPER) continue;
    if (entity.x >= 450 && entity.x <= 830 && entity.y >= 0 && entity.y <= 90) return false;
  }
  return true;
}

/** Is a "GRAZE +25" floater visible right now (spawned by checkGraze in world.js)? */
function hasGrazeFloater(state) {
  for (let index = 0; index < state.floaters.length; index += 1) {
    const floater = state.floaters[index];
    if (floater.active && floater.text.indexOf('GRAZE') === 0) return true;
  }
  return false;
}

/**
 * Is a sweeper being telegraphed (state.warnTimer > 0, the orange warning stripe) or
 * already crossing the field (an active KIND_SWEEPER entity)?
 */
function hasSweeperSignal(state) {
  if (state.warnTimer > 0) return true;
  for (let index = 0; index < state.entities.length; index += 1) {
    const entity = state.entities[index];
    if (entity.active && entity.kind === KIND_SWEEPER) return true;
  }
  return false;
}

/**
 * Run `world` forward up to `limitSeconds` with the autopilot, calling `scoreStep` after
 * each step; return the step number of the best-scoring step (or the fallback step) and
 * its score. Stops early if the pilot dies. A step that must not win returns -Infinity
 * (not -1): -1 would beat the initial -Infinity and strand bestStep on the first step
 * instead of the documented fallback.
 */
function runForBestStep(world, limitSeconds, horizon, mineCheck, ignoreMineCheck, scoreStep, fallbackStep) {
  let bestStep = fallbackStep;
  let bestScore = -Infinity;
  const total = Math.floor(limitSeconds / STEP);
  for (let index = 0; index < total; index += 1) {
    const pilot = autopilot(world.state, horizon, mineCheck, ignoreMineCheck);
    const events = world.step(STEP, pilot.move, pilot.magnet, false);
    const score = scoreStep(world.state, pilot, index);
    if (score > bestScore) {
      bestScore = score;
      bestStep = index;
    }
    if (events & EVENT_OVER) break;
  }
  return { step: bestStep, score: bestScore };
}

/** Re-run the passed world from its fresh seed and stop at `stepNumber` (0-based); return whether the magnet was on at that step. */
function runToStep(world, stepNumber, horizon, mineCheck, ignoreMineCheck) {
  world.reset();
  let magnet = false;
  for (let index = 0; index <= stepNumber; index += 1) {
    const pilot = autopilot(world.state, horizon, mineCheck, ignoreMineCheck);
    magnet = pilot.magnet;
    world.step(STEP, pilot.move, pilot.magnet, false);
  }
  return magnet;
}

/**
 * Set `world` to the named scene (start, play, action or end; any other name is start)
 * and return the screen to draw over it and the best score to show. Pass 1 plays on a
 * throwaway world from the same seed to find the best step; pass 2 re-simulates the
 * passed world (whose random stream is still fresh) to that step.
 */
export function stageShot(name, world, seed) {
  world.reset();
  if (name !== 'play' && name !== 'action' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) world.step(STEP, { x: 0, y: 0 }, false, true);
    return { screen: SCREEN_TITLE, best: 0, magnet: false };
  }
  if (name === 'end') {
    const limit = END_LIMIT_SECONDS;
    for (let index = 0; index < limit / STEP; index += 1) {
      const pilot = autopilot(world.state, HORIZON_END, 120, true);
      if (world.step(STEP, pilot.move, pilot.magnet, false) & EVENT_OVER) break;
    }
    const over = world.state.lives === 0;
    return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score, magnet: false };
  }
  const probe = createWorld(createRandom(seed));
  if (name === 'play') {
    const fallbackStep = Math.floor(PLAY_SECONDS / STEP) - 1;
    // Play score, fix round 4: orbs in the ring are a RANKING, not a hard gate.
    // The autopilot sucks orbs in as fast as they arrive, so >=2-3 orbs in the
    // ring together with heat >= 30 almost never happens and the old conjunctive
    // gate passed no step at all in 60 s, stranding the fallback on a blind
    // magnet-OFF frame. Hard gate now: magnet on, a mine in the ring, no
    // wave-clear banner, MAGNO inside the frame, heat at least 30, and the
    // SCORE band clear of every entity centre. The score then ranks by how full
    // the ring is, a warm heat gauge and the combo, with the running score as a
    // small tie-breaker so a later frame wins a dead heat. A cumulative score
    // alone would crown a late, empty frame, so it is never the score by itself.
    const playScore = (state, pilot) => {
      if (!pilot.magnet || !mineInRing(state) || state.bannerTimer > 0) return -Infinity;
      if (!playerInFrame(state)) return -Infinity;
      if (state.heat < 30) return -Infinity;
      if (!hudBandClear(state)) return -Infinity;
      let score = 100 * orbsInRing(state);
      if (state.heat >= 40 && state.heat <= 80) score += 50;
      score += Math.min(10 * state.combo, 300);
      score += state.score * 0.01;
      return score;
    };
    let found = runForBestStep(
      probe,
      PLAY_EXTENDED_SECONDS,
      HORIZON_PLAY,
      120,
      false,
      playScore,
      fallbackStep,
    );
    if (found.score === -Infinity) {
      // No step met the hard gate in 60 s: fall back to the LAST step with the
      // magnet on, a mine in the ring, MAGNO inside the frame and the SCORE band
      // clear (score = step index, so the last such step wins) — never a blind
      // fixed-second frame. If even that is empty, the runForBestStep
      // fallbackStep (26 s) remains as the last safety net.
      const probe2 = createWorld(createRandom(seed));
      found = runForBestStep(
        probe2,
        PLAY_EXTENDED_SECONDS,
        HORIZON_PLAY,
        120,
        false,
        (state, pilot, index) => {
          if (!pilot.magnet || !mineInRing(state)) return -Infinity;
          if (!playerInFrame(state)) return -Infinity;
          if (!hudBandClear(state)) return -Infinity;
          return index;
        },
        fallbackStep,
      );
    }
    const magnet = runToStep(world, found.step, HORIZON_PLAY, 120, false);
    const over = world.state.lives === 0;
    return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score, magnet };
  }
  // action: the best wave-5 frame in 100 s, aggressive magnet (mine-check 100 px).
  // The window is 100 s (not 85 s) because the earliest sweeper warning lands at
  // ~87 s; the extra time is staging only, the game balance is untouched. Orbs in
  // the ring are a RANKING, not a hard gate (fix round 4, same cause as the play
  // shot: the autopilot collects orbs too fast for 3+ in-ring orbs to coincide
  // with the other conditions). Only a wave-5 step with the magnet on, MAGNO
  // inside the frame, combo 8 or higher and the SCORE band clear of every entity
  // centre can win; a live GRAZE floater outranks plain combo (+1000), a sweeper
  // warning / sweeper on screen is next (+500), then the ring fullness.
  const fallbackStep = Math.floor(ACTION_SECONDS / STEP) - 1;
  const found = runForBestStep(
    probe,
    ACTION_SECONDS,
    HORIZON_PLAY,
    100,
    false,
    (state, pilot) => {
      if (!pilot.magnet || state.wave < 5) return -Infinity;
      if (!playerInFrame(state)) return -Infinity;
      if (state.combo < 8) return -Infinity;
      if (!hudBandClear(state)) return -Infinity;
      let score = 100 * state.combo;
      if (hasGrazeFloater(state)) score += 1000;
      if (hasSweeperSignal(state)) score += 500;
      score += 100 * orbsInRing(state);
      if (state.heat >= 60 && state.heat <= 100) score += 50;
      return score;
    },
    fallbackStep,
  );
  let bestStep = found.step;
  if (found.score === -Infinity) {
    // No wave-5 frame qualified: fall back to the wave-5 step with the magnet
    // on, MAGNO inside the frame and the SCORE band clear that has the MOST
    // orbs in the ring (ties go to the later step: the window holds 6000 steps,
    // so one orb in the ring outweighs any step-index gap). If even that is
    // empty, the runForBestStep fallbackStep (100 s) remains as the last
    // safety net — never a blind frame is picked while a magnet-ON frame exists.
    const probe2 = createWorld(createRandom(seed));
    const lastWave5 = runForBestStep(
      probe2,
      ACTION_SECONDS,
      HORIZON_PLAY,
      100,
      false,
      (state, pilot, index) => {
        if (state.wave < 5 || !pilot.magnet || !playerInFrame(state)) return -Infinity;
        if (!hudBandClear(state)) return -Infinity;
        return orbsInRing(state) * 10000 + index;
      },
      fallbackStep,
    );
    bestStep = lastWave5.step;
  }
  const magnet = runToStep(world, bestStep, HORIZON_PLAY, 100, false);
  const over = world.state.lives === 0;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.score, magnet };
}
