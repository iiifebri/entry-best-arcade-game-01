// MAGNO — sound, one job: synthesized WebAudio effects, zero audio files. The audio
// context is created lazily on the first user gesture (autoplay policy); every method is
// a no-op until then, and the game never initialises audio in ?shot= mode, so screenshots
// are silent. Master gain 0.25. Mute is persisted by the caller under the MUTE_KEY.

const MASTER_GAIN = 0.25;

export function createAudio() {
  let context = null;
  let master = null;
  let muted = false;

  function ensure() {
    if (context !== null) return true;
    if (typeof window === 'undefined' || !window.AudioContext) return false;
    try {
      context = new window.AudioContext();
      master = context.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;
      master.connect(context.destination);
      return true;
    } catch {
      context = null;
      return false;
    }
  }

  function tone(freq, seconds, type, when, slideTo) {
    if (!ensure()) return;
    const start = context.currentTime + (when || 0);
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), start + seconds);
    gain.gain.setValueAtTime(0.5, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + seconds + 0.02);
  }

  function noise(seconds, filterFrom, filterTo, when) {
    if (!ensure()) return;
    const start = context.currentTime + (when || 0);
    const length = Math.max(1, Math.floor(context.sampleRate * seconds));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    // White noise from a tiny fixed-seed LCG: no unseeded randomness anywhere in game/.
    let noiseSeed = 123456789;
    for (let index = 0; index < length; index += 1) {
      noiseSeed = (Math.imul(noiseSeed, 1103515245) + 12345) | 0;
      data[index] = noiseSeed / 2147483648;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFrom, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(1, filterTo), start + seconds);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.4, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(start);
    source.stop(start + seconds + 0.02);
  }

  return {
    /** Call once from the first user gesture; also unlocks the context. */
    unlock() {
      if (ensure() && context.state === 'suspended') {
        context.resume().catch(() => {});
      }
    },
    setMuted(value) {
      muted = Boolean(value);
      if (master !== null) master.gain.value = muted ? 0 : MASTER_GAIN;
    },
    isMuted() {
      return muted;
    },
    /** Orb collected: sine blip, pitch ladder climbs with the combo. Gold adds a 2x overtone. */
    pickup(combo, gold) {
      if (!ensure()) return;
      const base = 520 + 30 * Math.min(combo || 0, 20);
      tone(base, 0.09, 'sine', 0);
      if (gold) tone(base * 2, 0.14, 'sine', 0);
    },
    /** Near-miss: filtered noise whoosh, bandpass sweeping up. */
    graze() {
      noise(0.18, 900, 2400, 0);
    },
    /** Mine or sweeper hit: square pitch drop plus a noise burst. */
    hit() {
      tone(110, 0.25, 'square', 0, 55);
      noise(0.12, 400, 200, 0);
    },
    /** Heat hits 100: two-tone alarm, 880 Hz / 660 Hz alternating. */
    overheat() {
      tone(880, 0.12, 'square', 0);
      tone(660, 0.12, 'square', 0.12);
    },
    /** Wave cleared: 3-note arpeggio, staggered. */
    waveClear() {
      tone(523, 0.10, 'sine', 0);
      tone(659, 0.10, 'sine', 0.07);
      tone(784, 0.10, 'sine', 0.14);
    },
    /** Lives reach 0: descending line, four notes. */
    gameOver() {
      tone(392, 0.18, 'sine', 0);
      tone(311, 0.18, 'sine', 0.18);
      tone(262, 0.18, 'sine', 0.36);
      tone(196, 0.18, 'sine', 0.54);
    },
    /** Start / restart / resume: short square click. */
    click() {
      tone(700, 0.05, 'square', 0);
    },
    /** Sweeper telegraphed: low square beep, twice. */
    sweeperWarn() {
      tone(220, 0.15, 'square', 0);
      tone(220, 0.15, 'square', 0.18);
    },
  };
}
