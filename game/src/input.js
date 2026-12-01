// MAGNO — keyboard and pointer input. Held keys give a 2-D steering direction; holding
// SPACE or the mouse button holds the magnet; one-shot presses (start or restart, pause,
// mute) are queued as bit flags and taken once by the loop, so a press between two frames
// is never lost and never counted twice.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const MAGNET_KEYS = new Set(['Space']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUTE = new Set(['KeyM']);

export function createInput(target) {
  let left = false;
  let right = false;
  let up = false;
  let down = false;
  let magnetKey = false;
  let magnetPointer = false;
  let pointerX = 0;
  let pointerY = 0;
  let pointerSeen = false;
  let keySteering = false;
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    if (LEFT.has(event.code)) {
      left = true;
      keySteering = true;
    } else if (RIGHT.has(event.code)) {
      right = true;
      keySteering = true;
    } else if (UP.has(event.code)) {
      up = true;
      keySteering = true;
    } else if (DOWN.has(event.code)) {
      down = true;
      keySteering = true;
    } else if (MAGNET_KEYS.has(event.code)) {
      magnetKey = true;
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (MAGNET_KEYS.has(event.code)) magnetKey = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    left = false;
    right = false;
    up = false;
    down = false;
    magnetKey = false;
    magnetPointer = false;
  });
  target.addEventListener('pointermove', (event) => {
    const rect = target.getBoundingClientRect();
    pointerX = event.clientX - rect.left;
    pointerY = event.clientY - rect.top;
    pointerSeen = true;
  });
  target.addEventListener('pointerdown', (event) => {
    if (event.button === 0) {
      magnetPointer = true;
      actions |= ACTION_CONFIRM;
    }
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) magnetPointer = false;
  });

  return {
    /** Whether the magnet is held right now, by key or by mouse button. */
    magnetHeld() {
      return magnetKey || magnetPointer;
    },
    /**
     * A unit vector {x, y} to steer by. Keyboard input overrides mouse steering on the
     * next keypress; otherwise MAGNO steers toward the cursor. The caller converts the
     * pointer position from screen pixels to field coordinates.
     */
    direction(playerX, playerY, toField) {
      const kx = (right ? 1 : 0) - (left ? 1 : 0);
      const ky = (down ? 1 : 0) - (up ? 1 : 0);
      if (kx !== 0 || ky !== 0) {
        keySteering = true;
        const length = Math.sqrt(kx * kx + ky * ky);
        return { x: kx / length, y: ky / length };
      }
      if (pointerSeen && !keySteering) {
        const field = toField(pointerX, pointerY);
        const dx = field.x - playerX;
        const dy = field.y - playerY;
        const gap = Math.sqrt(dx * dx + dy * dy);
        if (gap > 12) return { x: dx / gap, y: dy / gap };
      }
      return { x: 0, y: 0 };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
