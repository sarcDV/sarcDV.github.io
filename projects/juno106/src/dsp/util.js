// Small shared DSP helpers. No dependencies, safe inside an AudioWorklet.

export const TWO_PI = Math.PI * 2;

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function wrap01(x) {
  return x - Math.floor(x);
}

export function midiToHz(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export function hzToMidi(hz) {
  return 69 + 12 * Math.log2(hz / 440);
}

export function dbToGain(db) {
  return Math.pow(10, db / 20);
}

// Cubic soft clipper: monotonic, bounded to +/-1, cheap approximation of tanh.
// The tiny asymmetry added by callers produces even harmonics ("warmth").
export function softClip(x) {
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

// Gentle master limiter that is transparent below the threshold.
export function limit(x) {
  const a = Math.abs(x);
  if (a <= 0.95) return x;
  return Math.sign(x) * (0.95 + 0.05 * Math.tanh((a - 0.95) / 0.05));
}

// One-pole high-pass (used for the Juno's 4-position HPF and DC blocking).
export class OnePoleHP {
  constructor(sr = 48000) {
    this.sr = sr;
    this.x1 = 0;
    this.y1 = 0;
    this.fc = -1;
    this.a = 1;
  }

  reset() {
    this.x1 = 0;
    this.y1 = 0;
  }

  process(x, fc) {
    if (fc !== this.fc) {
      this.fc = fc;
      const w = TWO_PI * clamp(fc, 1, this.sr * 0.45) / this.sr;
      this.a = 1 / (1 + w);
    }
    const y = this.a * (this.y1 + x - this.x1);
    this.x1 = x;
    this.y1 = y;
    return y;
  }
}

// Deterministic PRNG so renders and tests are reproducible.
export function makeRng(seed = 0x12345678) {
  let s = seed >>> 0;
  return function rng() {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

// Linear interpolation helper.
export function lerp(a, b, t) {
  return a + (b - a) * t;
}
