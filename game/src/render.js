// MAGNO — drawing only: the world's state and the current screen in, pixels out. The
// 1280x720 playfield is scaled to fit the window and centred, the margin filled with the
// backdrop colour. Canvas primitives only (circles, arcs, triangles, rounded rects), no
// images, no external fonts, no emoji: hearts are drawn paths, the magnet arc is drawn.
// Text that holds a number is rebuilt only when the number changes, so a frame allocates
// almost nothing. Screen shake is driven by the world's clock, never by unseeded
// randomness, so the same staged scene paints byte-identical pixels every load.
import { FIELD, FONT, LIVES, MAGNET, PALETTE, SWEEPER, WAVE } from './config.js';
import { KIND_MINE, KIND_ORB_COPPER, KIND_ORB_GOLD, KIND_ORB_SILVER, KIND_SWEEPER } from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const GRID = 80;
const HEAT_BAR = { x: 480, y: 690, width: 320, height: 14 };

function cachedLabel(prefix) {
  let value = -1;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next.toLocaleString('en-US');
    }
    return text;
  };
}

function formatMultiplier(multiplier) {
  return `x${multiplier.toFixed(1)}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const scoreLabel = cachedLabel('SCORE ');
  const waveLabel = cachedLabel('WAVE ');
  const finalLabel = cachedLabel('SCORE ');
  const bestLabel = cachedLabel('BEST ');
  const fonts = new Map();

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  function font(size, weight) {
    const key = `${weight || 400}:${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    return fonts.get(key);
  }

  function text(value, x, y, size, color, align, weight) {
    context.font = font(size, weight);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function drawHeart(x, y, size, filled) {
    const w = size;
    const h = size * 0.9;
    context.beginPath();
    context.moveTo(x + w / 2, y + h * 0.92);
    context.bezierCurveTo(x - w * 0.15, y + h * 0.45, x + w * 0.08, y - h * 0.08, x + w / 2, y + h * 0.28);
    context.bezierCurveTo(x + w * 0.92, y - h * 0.08, x + w * 1.15, y + h * 0.45, x + w / 2, y + h * 0.92);
    context.closePath();
    if (filled) {
      context.fillStyle = PALETTE.mine;
      context.fill();
    } else {
      context.strokeStyle = PALETTE.lostLife;
      context.lineWidth = 2;
      context.stroke();
    }
  }

  function drawMagnetRing(state) {
    const player = state.player;
    const pulse = Math.sin(state.elapsed * Math.PI * 4) * 6;
    const radius = MAGNET.radius + pulse;
    context.beginPath();
    context.arc(player.x, player.y, radius, 0, Math.PI * 2);
    context.fillStyle = PALETTE.magnetRing;
    context.globalAlpha = 0.08;
    context.fill();
    context.globalAlpha = 0.35;
    context.strokeStyle = PALETTE.magnetRing;
    context.lineWidth = 3;
    context.stroke();
    context.globalAlpha = 1;
  }

  function drawPlayer(state, screen) {
    const player = state.player;
    const blink = player.invulnerable > 0 && Math.floor(player.invulnerable * 10) % 2 === 0;
    if (blink) return;
    if (screen === SCREEN_TITLE) {
      drawMagnetRing(state);
    }
    // Body: deep-blue disc with a 4 px outline.
    context.beginPath();
    context.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
    context.fillStyle = PALETTE.player;
    context.fill();
    context.lineWidth = 4;
    context.strokeStyle = PALETTE.magnetArc;
    context.stroke();
    // Silver horseshoe-magnet arc on top.
    context.beginPath();
    context.arc(player.x, player.y - 4, 12, Math.PI * 1.15, Math.PI * 1.85);
    context.strokeStyle = PALETTE.magnetArc;
    context.lineWidth = 6;
    context.stroke();
    context.beginPath();
    context.arc(player.x, player.y - 4, 12, Math.PI * 1.85, Math.PI * 0.15);
    context.strokeStyle = PALETTE.magnetArc;
    context.lineWidth = 6;
    context.stroke();
    // Two white eyes.
    context.fillStyle = PALETTE.eye;
    context.beginPath();
    context.arc(player.x - 8, player.y + 2, 4, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(player.x + 8, player.y + 2, 4, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.field;
    context.beginPath();
    context.arc(player.x - 8, player.y + 2, 2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(player.x + 8, player.y + 2, 2, 0, Math.PI * 2);
    context.fill();
  }

  function drawOrb(entity) {
    const color = entity.kind === KIND_ORB_GOLD ? PALETTE.gold : entity.kind === KIND_ORB_SILVER ? PALETTE.silver : PALETTE.copper;
    if (entity.kind === KIND_ORB_GOLD) {
      context.shadowColor = PALETTE.gold;
      context.shadowBlur = 12;
    }
    context.beginPath();
    context.arc(entity.x, entity.y, entity.radius, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
    context.shadowBlur = 0;
    context.beginPath();
    context.arc(entity.x, entity.y, entity.radius * 0.35, 0, Math.PI * 2);
    context.fillStyle = '#ffffff';
    context.fill();
  }

  function drawMine(entity, elapsed) {
    const pulse = 1 + 0.04 * Math.sin(elapsed * Math.PI * 6 + entity.phase);
    const radius = entity.radius * pulse;
    context.fillStyle = PALETTE.mineSpike;
    for (let spike = 0; spike < 8; spike += 1) {
      const angle = (spike / 8) * Math.PI * 2;
      const tipX = entity.x + Math.cos(angle) * (radius + 10);
      const tipY = entity.y + Math.sin(angle) * (radius + 10);
      const baseAngle = angle + Math.PI / 8;
      const baseX = entity.x + Math.cos(baseAngle) * radius * 0.8;
      const baseY = entity.y + Math.sin(baseAngle) * radius * 0.8;
      const baseAngle2 = angle - Math.PI / 8;
      const baseX2 = entity.x + Math.cos(baseAngle2) * radius * 0.8;
      const baseY2 = entity.y + Math.sin(baseAngle2) * radius * 0.8;
      context.beginPath();
      context.moveTo(tipX, tipY);
      context.lineTo(baseX, baseY);
      context.lineTo(baseX2, baseY2);
      context.closePath();
      context.fill();
    }
    context.beginPath();
    context.arc(entity.x, entity.y, radius, 0, Math.PI * 2);
    context.fillStyle = PALETTE.mine;
    context.fill();
    context.beginPath();
    context.arc(entity.x - radius * 0.3, entity.y - radius * 0.3, radius * 0.3, 0, Math.PI * 2);
    context.fillStyle = '#ffffff';
    context.globalAlpha = 0.35;
    context.fill();
    context.globalAlpha = 1;
  }

  function drawSweeper(entity) {
    const half = SWEEPER.size / 2;
    const dir = entity.dir >= 0 ? 1 : -1;
    context.beginPath();
    context.moveTo(entity.x + dir * half, entity.y);
    context.lineTo(entity.x - dir * half, entity.y - half);
    context.lineTo(entity.x - dir * half, entity.y + half);
    context.closePath();
    context.fillStyle = PALETTE.sweeper;
    context.fill();
    context.beginPath();
    context.arc(entity.x, entity.y, 5, 0, Math.PI * 2);
    context.fillStyle = PALETTE.backdrop;
    context.fill();
  }

  function drawField(state, screen, magnetOn) {
    const gradient = context.createLinearGradient(0, 0, 0, FIELD.height);
    gradient.addColorStop(0, PALETTE.field);
    gradient.addColorStop(1, PALETTE.fieldBottom);
    context.fillStyle = gradient;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.strokeStyle = PALETTE.grid;
    context.lineWidth = 1;
    context.beginPath();
    for (let x = 0; x <= FIELD.width; x += GRID) {
      context.moveTo(x, 0);
      context.lineTo(x, FIELD.height);
    }
    for (let y = 0; y <= FIELD.height; y += GRID) {
      context.moveTo(0, y);
      context.lineTo(FIELD.width, y);
    }
    context.stroke();

    if (state.warnTimer > 0 && state.warnY >= 0) {
      context.fillStyle = PALETTE.sweeper;
      context.globalAlpha = 0.5;
      context.fillRect(0, state.warnY - SWEEPER.size / 2, FIELD.width, SWEEPER.size);
      context.globalAlpha = 1;
    }

    const entities = state.entities;
    for (let index = 0; index < entities.length; index += 1) {
      const entity = entities[index];
      if (!entity.active) continue;
      if (entity.kind === KIND_ORB_COPPER || entity.kind === KIND_ORB_SILVER || entity.kind === KIND_ORB_GOLD) drawOrb(entity);
      else if (entity.kind === KIND_MINE) drawMine(entity, state.elapsed);
      else if (entity.kind === KIND_SWEEPER) drawSweeper(entity);
    }

    const particles = state.particles;
    for (let index = 0; index < particles.length; index += 1) {
      const particle = particles[index];
      if (!particle.active) continue;
      context.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      context.beginPath();
      context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fillStyle = particle.color;
      context.fill();
    }
    context.globalAlpha = 1;

    if (magnetOn) drawMagnetRing(state);
    drawPlayer(state, screen);

    const floaters = state.floaters;
    context.textBaseline = 'alphabetic';
    for (let index = 0; index < floaters.length; index += 1) {
      const floater = floaters[index];
      if (!floater.active) continue;
      context.globalAlpha = Math.max(0, floater.life / floater.maxLife);
      text(floater.text, floater.x, floater.y, floater.size, floater.color, 'center', 800);
    }
    context.globalAlpha = 1;

    if (state.bannerTimer > 0 && state.banner) {
      context.globalAlpha = Math.min(1, state.bannerTimer);
      text(state.banner, FIELD.width / 2, 300, 44, PALETTE.text, 'center', 800);
      text(state.bannerSub, FIELD.width / 2, 340, 28, PALETTE.gold, 'center', 800);
      context.globalAlpha = 1;
    }
  }

  function heatColor(heat) {
    if (heat < 50) return PALETTE.magnetRing;
    if (heat < 80) return PALETTE.heatAmber;
    return PALETTE.heatRed;
  }

  function drawHud(state, muted) {
    context.textBaseline = 'top';
    // SCORE top centre + gold multiplier badge right of the score text.
    const scoreText = scoreLabel(state.score);
    context.font = font(32, 800);
    const scoreWidth = context.measureText(scoreText).width;
    text(scoreText, FIELD.width / 2, 20, 32, PALETTE.text, 'center', 800);
    if (state.multiplier > 1) {
      text(formatMultiplier(state.multiplier), FIELD.width / 2 + scoreWidth / 2 + 16, 20, 32, PALETTE.gold, 'left', 800);
    }
    // COMBO under the score, with its 2.0 s decay bar.
    if (state.combo > 0) {
      text(`COMBO ${state.combo}`, FIELD.width / 2, 58, 20, PALETTE.gold, 'center', 800);
      const barWidth = 120;
      const barX = FIELD.width / 2 - barWidth / 2;
      context.fillStyle = PALETTE.panelBorder;
      context.fillRect(barX, 84, barWidth, 6);
      context.fillStyle = PALETTE.gold;
      context.fillRect(barX, 84, barWidth * Math.max(0, state.comboTimer / 2.0), 6);
    }
    // WAVE top left + progress bar.
    text(waveLabel(state.wave), 24, 20, 28, PALETTE.text, 'left', 800);
    context.fillStyle = PALETTE.panelBorder;
    context.fillRect(24, 56, 180, 8);
    context.fillStyle = PALETTE.magnetRing;
    context.fillRect(24, 56, 180 * Math.min(1, state.waveElapsed / WAVE.seconds), 8);
    // LIVES top right: label + 3 drawn hearts.
    const heartSize = 22;
    const heartGap = 8;
    const heartsWidth = LIVES * heartSize + (LIVES - 1) * heartGap;
    const heartsX = 1256 - heartsWidth;
    text('LIVES', heartsX - 12, 20, 20, PALETTE.muted, 'right');
    for (let life = 0; life < LIVES; life += 1) {
      drawHeart(heartsX + life * (heartSize + heartGap), 24, heartSize, life < state.lives);
    }
    // MAGNET HEAT gauge bottom centre.
    text('MAGNET HEAT', FIELD.width / 2, 668, 14, PALETTE.muted, 'center');
    context.fillStyle = PALETTE.panelBorder;
    context.fillRect(HEAT_BAR.x, HEAT_BAR.y, HEAT_BAR.width, HEAT_BAR.height);
    context.fillStyle = heatColor(state.heat);
    context.fillRect(HEAT_BAR.x, HEAT_BAR.y, HEAT_BAR.width * (state.heat / 100), HEAT_BAR.height);
    if (state.heat >= 100) {
      text('OVERHEAT!', FIELD.width / 2, 640, 18, PALETTE.heatRed, 'center', 800);
    }
    // Hint in wave 1 only, bottom left.
    if (state.wave === 1) {
      text('HOLD SPACE = MAGNET — IT PULLS MINES TOO', 24, 690, 16, PALETTE.muted, 'left');
    }
    // Sound state, bottom right.
    text(muted ? 'SOUND OFF' : 'SOUND ON', 1256, 690, 14, PALETTE.muted, 'right');
    context.textBaseline = 'alphabetic';
  }

  function drawPanelBox(x, y, width, height) {
    context.fillStyle = PALETTE.panel;
    context.beginPath();
    context.roundRect(x, y, width, height, 12);
    context.fill();
    context.strokeStyle = PALETTE.panelBorder;
    context.lineWidth = 2;
    context.stroke();
  }

  function drawTitlePanel(best) {
    const width = 640;
    const height = 380;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    drawPanelBox(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text('MAGNO', FIELD.width / 2, y + 105, 96, PALETTE.text, 'center', 800);
    context.save();
    context.letterSpacing = '6px';
    text('LODESTONE ARCADE', FIELD.width / 2, y + 148, 28, PALETTE.gold, 'center', 800);
    context.restore();
    text('HOLD SPACE — PULL THE ORBS. DON\'T PULL THE MINES.', FIELD.width / 2, y + 196, 22, PALETTE.muted, 'center');
    text('Move: ARROWS / WASD / MOUSE · Magnet: HOLD SPACE OR CLICK · Pause: P', FIELD.width / 2, y + 228, 20, PALETTE.muted, 'center');
    text(bestLabel(best), FIELD.width / 2, y + 262, 22, PALETTE.gold, 'center', 800);
    text('Press SPACE or click to start', FIELD.width / 2, y + 312, 24, PALETTE.gold, 'center');
    text('AN ORIGINAL GAME — BUILT FOR MAKE.FUN · M: MUTE', FIELD.width / 2, y + 348, 14, PALETTE.muted, 'center');
  }

  function drawPausedPanel() {
    const width = 520;
    const height = 220;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    drawPanelBox(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text('PAUSED', FIELD.width / 2, y + 78, 48, PALETTE.text, 'center', 800);
    text('The mines will wait for you.', FIELD.width / 2, y + 128, 22, PALETTE.muted, 'center');
    text('Press P to resume', FIELD.width / 2, y + height - 40, 24, PALETTE.gold, 'center');
  }

  function drawOverPanel(state, best) {
    const width = 640;
    const height = 420;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    drawPanelBox(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text('GAME OVER', FIELD.width / 2, y + 90, 56, PALETTE.heatRed, 'center', 800);
    text(finalLabel(state.score), FIELD.width / 2, y + 150, 28, PALETTE.text, 'center', 800);
    text(bestLabel(best), FIELD.width / 2, y + 186, 24, PALETTE.gold, 'center', 800);
    text(`WAVE REACHED ${state.wave}`, FIELD.width / 2, y + 222, 24, PALETTE.text, 'center');
    text(`LAST HIT: ${state.lastHit}`, FIELD.width / 2, y + 258, 24, PALETTE.heatRed, 'center', 800);
    text('Press SPACE or click to play again', FIELD.width / 2, y + height - 50, 24, PALETTE.gold, 'center');
  }

  /** Paint one frame: the field, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best, muted, magnetOn) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const shakeAmp = state.shake > 0 ? 6 * (state.shake / 0.25) : 0;
    const shakeX = shakeAmp > 0 ? Math.sin(state.elapsed * 90) * shakeAmp : 0;
    const shakeY = shakeAmp > 0 ? Math.cos(state.elapsed * 113) * shakeAmp : 0;
    context.setTransform(view.scale, 0, 0, view.scale, view.x + shakeX * view.scale, view.y + shakeY * view.scale);
    drawField(state, screen, magnetOn);
    if (screen === SCREEN_TITLE) {
      drawTitlePanel(best);
      return;
    }
    drawHud(state, muted);
    if (screen === SCREEN_PAUSED) drawPausedPanel();
    else if (screen === SCREEN_OVER) drawOverPanel(state, best);
  }

  /** Convert a pointer position in canvas pixels to field coordinates. */
  function fieldFromScreen(px, py) {
    return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, fieldFromScreen };
}
