import { clamp, wrap01 } from './util.js';

/**
 * Global Juno-style LFO.
 *
 * - Triangle wave, 0.1 Hz .. 30 Hz.
 * - Delay: modulation holds for half the delay time, then fades in over the
 *   remaining half (0 .. 3 s). This is the audible behaviour of the 106's
 *   "DELAY" slider.
 * - Trigger sensitivity: 0 = free running, 1 = hard phase reset on key down.
 *   Intermediate values blend the phase toward zero ("soft retrigger").
 */
export class LFO {
  constructor(sr = 48000) {
    this.sr = sr;
    this.phase = 0;
    this.delayTime = 1e6;
    this.env = 1;
  }

  reset(phase = 0) {
    this.phase = wrap01(phase);
    this.delayTime = 1e6;
    this.env = 1;
  }

  trigger(sensitivity = 1) {
    const s = clamp(sensitivity, 0, 1);
    this.phase = wrap01(this.phase * (1 - s));
    this.delayTime = 0;
    this.env = 0;
  }

  process(rateHz, delaySec = 0) {
    this.phase += clamp(rateHz, 0.01, 40) / this.sr;
    this.phase = wrap01(this.phase);

    // Triangle: -1 at phase 0, +1 at 0.5, -1 at 1.
    const tri = 1 - 4 * Math.abs(this.phase - 0.5);

    this.delayTime += 1 / this.sr;
    if (delaySec <= 0.001) {
      this.env = 1;
    } else {
      const hold = delaySec * 0.5;
      this.env = clamp((this.delayTime - hold) / (delaySec - hold + 1e-9), 0, 1);
    }
    return tri * this.env;
  }
}
