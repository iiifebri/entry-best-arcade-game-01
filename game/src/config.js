// MAGNO — Lodestone Arcade: every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

export const LIVES = 3;

export const PLAYER = {
  radius: 22,
  speed: 420,
  magnetSpeed: 230,
  overheatSpeed: 295,
  invulnerable: 1.5,
};

export const MAGNET = {
  radius: 280,
  mineDragRadius: 150,
  mineDragSpeed: 60,
  orbPullAccel: 1400,
  orbPullMaxSpeed: 520,
  heatPerSecond: 100 / 3.5,
  coolPerSecond: 45,
  overheatSeconds: 1.5,
};

export const ORB = {
  copper: { radius: 14, points: 10, weight: 0.70 },
  silver: { radius: 16, points: 25, weight: 0.22 },
  gold: { radius: 18, points: 50, weight: 0.08, waveMin: 8, nearMinePx: 120 },
  fallSpeedBase: 70,
  fallSpeedPerWave: 6,
  spawnIntervalBase: 0.90,
  spawnIntervalPerWave: 0.05,
  spawnIntervalFloor: 0.35,
};

export const MINE = {
  radius: 20,
  driftSpeedBase: 55,
  driftSpeedPerWave: 12,
  driftSpeedCap: 220,
  spawnIntervalBase: 2.60,
  spawnIntervalPerWave: 0.22,
  spawnIntervalFloor: 0.90,
  pairFromWave: 3,
  pairGapPx: 70,
};

export const SWEEPER = {
  size: 34,
  speed: 260,
  warnSeconds: 0.8,
  fromWave: 5,
  maxOnScreen: 2,
};

export const WAVE = { seconds: 20, clearBonusPerWave: 100 };

export const COMBO = {
  windowSeconds: 2.0,
  perOrb: 1,
  grazeBonus: 2,
  multiplierPerCombo: 0.1,
  multiplierCap: 3.0,
};

export const GRAZE = {
  gapPx: 30,
  centreDistancePx: 72,
  points: 25,
  cooldownPerMineSeconds: 1.0,
};

export const CHAIN = { perOrbWhileMagnetHeld: 5 };

/** How many orbs, mines and sweepers can exist at once; the pool is allocated once, at boot. */
export const POOL_SIZE = 64;

/** Particles live in their own pool, allocated once, at boot. */
export const PARTICLE_POOL_SIZE = 96;

export const PALETTE = {
  backdrop: '#0b0e14',
  field: '#12172a',
  fieldBottom: '#0e1220',
  grid: '#1d2440',
  player: '#3b6fe0',
  magnetArc: '#c8d2e0',
  eye: '#ffffff',
  magnetRing: '#4fc3f7',
  copper: '#e07840',
  silver: '#dfe6f2',
  gold: '#ffd166',
  mine: '#ff5a5a',
  mineSpike: '#8f1d1d',
  sweeper: '#ff9f1c',
  heatAmber: '#ffb020',
  heatRed: '#ff5a5a',
  text: '#f2f5f9',
  muted: '#8b93a3',
  panel: '#1c2233',
  panelBorder: '#2e3752',
  lostLife: '#3a4152',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'magno.best';

/** Where the mute setting is kept between visits (this browser only). */
export const MUTE_KEY = 'magno.muted';
