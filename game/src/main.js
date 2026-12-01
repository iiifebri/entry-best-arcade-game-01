// MAGNO — boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer paints what
// is there. The game moves between four screens: title, play, paused and game over. The
// magnet state applies in the same frame the key or pointer state changes: no buffering,
// no tween on the magnet ring.
//
// ?seed=N fixes the spawn pattern (a fixed default seed when none is given, so no run
// ever needs unseeded randomness). ?shot=start|play|action|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a
// screenshot. Audio is never initialised in ?shot= mode.
import { BEST_KEY, LIVES, MUTE_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { EVENT_GRAZE, EVENT_HIT, EVENT_ORB, EVENT_OVER, EVENT_OVERHEAT, EVENT_SWEEPER_WARN, EVENT_WAVE_CLEAR, KIND_ORB_GOLD, createWorld } from './world.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';
import { createAudio } from './audio.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

/** The seed when no ?seed= is given: fixed, so every run is reproducible from the URL alone. */
const DEFAULT_SEED = 20261202;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : DEFAULT_SEED;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function readStored(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveStored(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function readBest() {
  return Number.parseInt(readStored(BEST_KEY) ?? '0', 10) || 0;
}

function saveBest(value) {
  saveStored(BEST_KEY, String(value));
}

function readMuted() {
  return readStored(MUTE_KEY) === '1';
}

function runShot(name) {
  const scene = stageShot(name, world, seed);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, false, scene.magnet);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  const audio = createAudio();
  audio.setMuted(readMuted());
  let screen = SCREEN_TITLE;
  let best = readBest();
  let muted = readMuted();
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each hit.
  function announce(message) {
    status.textContent = message;
  }

  function magnetOn() {
    return screen === SCREEN_PLAY && input.magnetHeld() && !world.state.overheating;
  }

  function startGame() {
    audio.unlock();
    audio.click();
    world.reset();
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce(`Playing. ${LIVES} lives. Hold Space for the magnet.`);
  }

  function endGame() {
    audio.gameOver();
    screen = SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    announce(`Game over. Score ${world.state.score}. Best ${best}. Wave ${world.state.wave}.`);
  }

  function toggleMute() {
    muted = !muted;
    audio.setMuted(muted);
    saveStored(MUTE_KEY, muted ? '1' : '0');
    announce(muted ? 'Sound off.' : 'Sound on.');
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) toggleMute();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      audio.unlock();
      audio.click();
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function playEvents(events) {
    if (events & EVENT_ORB) audio.pickup(world.state.combo, world.state.lastOrbKind === KIND_ORB_GOLD);
    if (events & EVENT_GRAZE) audio.graze();
    if (events & EVENT_HIT) {
      audio.hit();
      announce(world.state.lives === 1 ? 'Hit. 1 life left.' : `Hit. ${world.state.lives} lives left.`);
    }
    if (events & EVENT_OVERHEAT) audio.overheat();
    if (events & EVENT_WAVE_CLEAR) audio.waveClear();
    if (events & EVENT_SWEEPER_WARN) audio.sweeperWarn();
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, { x: 0, y: 0 }, false, true);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const scale = rect.width > 0 ? canvas.width / rect.width : 1;
    const move = input.direction(world.state.player.x, world.state.player.y, (px, py) => renderer.fieldFromScreen(px * scale, py * scale));
    const events = world.step(STEP, move, input.magnetHeld(), false);
    playEvents(events);
    if (events & EVENT_OVER) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best, muted, magnetOn());
  }

  // Leaving the tab pauses a running game rather than letting mines drift unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('MAGNO Lodestone Arcade. Press Space or click to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
