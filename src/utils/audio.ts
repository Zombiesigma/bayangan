import type { Role } from '../types/game';

let audioCtx: AudioContext | null = null;
let soundEnabledFlag = true;
let vibrationEnabledFlag = true;

export function configureFeedback(opts: { sound: boolean; vibration: boolean }) {
  soundEnabledFlag = opts.sound;
  vibrationEnabledFlag = opts.vibration;
}

function getCtx(): AudioContext | null {
  if (!soundEnabledFlag) return null;
  if (typeof window === 'undefined') return null;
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

function tone(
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
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  } catch {
    // Never throw on audio error
  }
}

export function playClick() {
  tone(520, 0.055, 'triangle', 0.045, 0, 380);
  vibrate(12);
}

export function playCardFlip() {
  tone(280, 0.09, 'sine', 0.05, 0, 620);
  tone(640, 0.08, 'triangle', 0.03, 0.05, 420);
  vibrate(18);
}

export function playRoleReveal(role: Role) {
  if (role === 'CIVILIAN') {
    tone(392, 0.18, 'sine', 0.06, 0);
    tone(523.25, 0.24, 'triangle', 0.05, 0.09);
  } else if (role === 'UNDERCOVER') {
    tone(293.66, 0.2, 'triangle', 0.065, 0);
    tone(311.13, 0.28, 'sine', 0.06, 0.1);
  } else {
    tone(440, 0.16, 'sine', 0.06, 0);
    tone(415.3, 0.16, 'sine', 0.055, 0.09);
    tone(311.13, 0.32, 'triangle', 0.06, 0.18);
  }
  vibrate([20, 30, 35]);
}

export function playVote() {
  tone(420, 0.09, 'triangle', 0.055, 0, 560);
  vibrate(20);
}

export function playElimination() {
  tone(196, 0.32, 'sawtooth', 0.045, 0, 98);
  tone(146.83, 0.45, 'triangle', 0.065, 0.1, 73.42);
  vibrate([40, 40, 80]);
}

export function playVictory() {
  const notes = [392, 493.88, 587.33, 783.99];
  notes.forEach((f, idx) => {
    tone(f, 0.28, 'triangle', 0.06, idx * 0.09);
  });
  vibrate([30, 30, 30, 40, 70]);
}

export function playError() {
  tone(220, 0.12, 'square', 0.03, 0, 170);
  tone(180, 0.14, 'square', 0.03, 0.09, 130);
  vibrate([30, 30, 30]);
}

export function playTick() {
  tone(820, 0.035, 'sine', 0.025, 0);
}
