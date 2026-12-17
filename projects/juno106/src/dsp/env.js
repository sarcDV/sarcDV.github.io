import { clamp } from './util.js';

/**
 * Juno-style ADSR. The 106's envelope is digitally clocked: linear attack,
 * exponential decay/release. Decay and release reach 1% of their span in the
 * programmed time (4.6 time constants), which matches the panel calibration
 * (1.5 ms .. 12 s for decay/release, 1.5 ms .. 3 s for attack).
 */
export class Envelope {
  constructor(sr = 48000) {
    this.sr = sr;
    this.stage = 'idle';
    this.value = 0;
  }

  get active() {
    return this.stage !== 'idle';
  }

  noteOn() {
    // Retrigger from the current level: no click when re-striking.
    this.stage = 'attack';
  }

  noteOff() {
    if (this.stage !== 'idle') this.stage = 'release';
  }

  reset() {
    this.stage = 'idle';
    this.value = 0;
  }

  process(p) {
    const sr = this.sr;
    const attack = clamp(p.attack ?? 0.01, 0.0015, 3);
    const decay = clamp(p.decay ?? 0.5, 0.0015, 12);
    const sustain = clamp(p.sustain ?? 1, 0, 1);
    const release = clamp(p.release ?? 0.4, 0.0015, 12);

    switch (this.stage) {
      case 'attack':
        this.value += 1 / (attack * sr);
        if (this.value >= 1) {
          this.value = 1;
          this.stage = 'decay';
        }
        break;

      case 'decay': {
        const coef = 1 - Math.exp(-4.6 / (decay * sr));
        this.value += (sustain - this.value) * coef;
        if (Math.abs(this.value - sustain) < 1e-4) {
          this.value = sustain;
          this.stage = 'sustain';
        }
        break;
      }

      case 'sustain':
        // Track live sustain-knob changes.
        this.value = sustain;
        break;

      case 'release': {
        const coef = 1 - Math.exp(-4.6 / (release * sr));
        this.value -= this.value * coef;
        if (this.value < 1e-4) {
          this.value = 0;
          this.stage = 'idle';
        }
        break;
      }

      default:
        this.value = 0;
    }

    return this.value;
  }
}

/**
 * VCA mode switch: ENV follows the ADSR, GATE holds full level while a key is
 * down. A short 4 ms ramp on the gate avoids clicks.
 */
export class VCA {
  constructor(sr = 48000) {
    this.sr = sr;
    this.gain = 0;
    this.mode = 'env';
  }

  reset() {
    this.gain = 0;
  }

  process(envValue, gate, mode) {
    this.mode = mode;
    if (mode === 'gate') {
      const target = gate ? 1 : 0;
      const coef = 1 - Math.exp(-1 / (0.004 * this.sr));
      this.gain += (target - this.gain) * coef;
      if (target === 0 && this.gain < 1e-5) this.gain = 0;
    } else {
      this.gain = envValue;
    }
    return this.gain;
  }
}
