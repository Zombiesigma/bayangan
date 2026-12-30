import type { Role } from '../types/game';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let soundEnabledFlag = true;
let vibrationEnabledFlag = true;
let lastClickAt = 0;

export function configureFeedback(opts: { sound: boolean; vibration: boolean }) {
  soundEnabledFlag = opts.sound;
  vibrationEnabledFlag = opts.vibration;
}

export function isSoundEnabled(): boolean {
  return soundEnabledFlag;
}

function getCtx(): AudioContext | null {
  if (!soundEnabledFlag || typeof window === 'undefined') return null;
  try {
    if (!audioCtx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/** Pre-unlock AudioContext on the very first user gesture */
export function initAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};
  const unlock = () => {
    const ctx = getCtx();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.4);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function vibrate(pattern: number | number[]) {
  if (!vibrationEnabledFlag) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported devices
    }
  }
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
  delay = 0,
  freqEnd?: number,
) {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  } catch {
    // Ignore audio errors gracefully
  }
}

function playFilteredNoise(
  duration: number,
  startFreq: number,
  endFreq: number,
  gainPeak: number,
  q = 2.0,
  delay = 0,
) {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(startFreq, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, endFreq), start + duration);
    filter.Q.setValueAtTime(q, start);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + duration * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(start);
    src.stop(start + duration + 0.03);
  } catch {
    // Ignore audio errors
  }
}

/** Tactile button click with subtle harmonic pop + micro-transient */
export function playClick() {
  const now = performance.now();
  if (now - lastClickAt < 45) return; // Prevent double-firing from explicit + delegated handlers
  lastClickAt = now;

  playTone(540, 0.06, 'triangle', 0.065, 0, 310);
  playFilteredNoise(0.025, 2200, 1100, 0.035, 3.0);
  vibrate(10);
}

/** Smooth switch toggle feedback */
export function playToggle(on: boolean) {
  lastClickAt = performance.now();
  if (on) {
    playTone(420, 0.06, 'sine', 0.06, 0, 680);
  } else {
    playTone(560, 0.06, 'sine', 0.055, 0, 340);
  }
  vibrate(12);
}

/** Authentic 3D card flip whoosh + crisp snap */
export function playCardFlip() {
  lastClickAt = performance.now();
  // Paper/card air whoosh sweeping upward then settling
  playFilteredNoise(0.18, 520, 2600, 0.1, 1.4, 0);
  playFilteredNoise(0.14, 2400, 680, 0.075, 1.8, 0.12);
  // Subtle resonant snap at mid-flip
  playTone(300, 0.07, 'triangle', 0.05, 0.06, 560);
  playTone(720, 0.06, 'sine', 0.035, 0.16, 480);
  vibrate([12, 18, 16]);
}

/** Card hide / fold back sound */
export function playCardHide() {
  lastClickAt = performance.now();
  playFilteredNoise(0.14, 1900, 520, 0.075, 1.6, 0);
  playTone(420, 0.09, 'sine', 0.045, 0.02, 240);
  vibrate(14);
}

/** Distinctive role reveal chord tailored to identity */
export function playRoleReveal(role: Role) {
  if (role === 'CIVILIAN') {
    // Warm reassuring electric-blue chord
    playTone(392.0, 0.24, 'sine', 0.065, 0);
    playTone(493.88, 0.28, 'triangle', 0.05, 0.06);
    playTone(587.33, 0.34, 'sine', 0.045, 0.12);
  } else if (role === 'UNDERCOVER') {
    // Suspenseful violet minor interval
    playTone(293.66, 0.24, 'triangle', 0.065, 0);
    playTone(311.13, 0.32, 'sine', 0.06, 0.09);
    playTone(220.0, 0.36, 'sine', 0.04, 0.16);
  } else {
    // Mysterious hollow chime for Mr. White
    playTone(523.25, 0.24, 'sine', 0.055, 0);
    playTone(493.88, 0.26, 'sine', 0.055, 0.08);
    playTone(311.13, 0.42, 'triangle', 0.065, 0.16);
    playFilteredNoise(0.28, 3000, 1200, 0.035, 3.5, 0.04);
  }
  vibrate([18, 25, 28]);
}

/** Confirmed secret vote stamp */
export function playVote() {
  lastClickAt = performance.now();
  playTone(360, 0.08, 'triangle', 0.07, 0, 520);
  playTone(540, 0.12, 'sine', 0.055, 0.07, 680);
  playFilteredNoise(0.05, 1400, 800, 0.045, 2.2, 0.03);
  vibrate(22);
}

/** Dramatic elimination impact */
export function playElimination() {
  lastClickAt = performance.now();
  playTone(196, 0.34, 'sawtooth', 0.05, 0, 92);
  playTone(130.81, 0.5, 'triangle', 0.08, 0.08, 65.41);
  playFilteredNoise(0.28, 700, 180, 0.075, 1.2, 0);
  vibrate([45, 35, 85]);
}

/** Uplifting victory fanfare */
export function playVictory() {
  lastClickAt = performance.now();
  const notes = [392.0, 493.88, 587.33, 783.99];
  notes.forEach((f, idx) => {
    playTone(f, 0.32, 'triangle', 0.065, idx * 0.085);
    playTone(f * 0.5, 0.34, 'sine', 0.03, idx * 0.085);
  });
  vibrate([30, 30, 30, 40, 70]);
}

/** Error / invalid input buzz */
export function playError() {
  lastClickAt = performance.now();
  playTone(210, 0.11, 'square', 0.032, 0, 165);
  playTone(170, 0.14, 'square', 0.032, 0.09, 125);
  vibrate([30, 25, 30]);
}

/** Crisp clock tick for final countdown seconds */
export function playTick() {
  playTone(880, 0.035, 'sine', 0.03, 0, 660);
}
