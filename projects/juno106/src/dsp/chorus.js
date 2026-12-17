import { clamp, softClip } from './util.js';

const MAX_DELAY_SEC = 0.03;

/**
 * Juno-106 stereo chorus (BBD style).
 *
 * OFF : dry, bit-transparent.
 * I   : one 0.513 Hz triangle LFO, delay 6 ms +/- 2.2 ms, L/R modulation in
 *       opposite phase (the classic wide "Juno shimmer").
 * II  : faster 0.863 Hz / 0.513 Hz pair with deeper 3.2 ms modulation; a
 *       richer, more obviously detuned double-tracked sound.
 *
 * The delay lines are low-passed at 9 kHz and softly saturated to mimic the
 * bandwidth and headroom of the original bucket-brigade devices.
 */
export class Chorus {
  constructor(sr = 48000) {
    this.sr = sr;
    this.size = Math.ceil(MAX_DELAY_SEC * sr) + 8;
    this.bufL = new Float32Array(this.size);
    this.bufR = new Float32Array(this.size);
    this.w = 0;
    this.phase1 = 0;
    this.phase2 = 0.25;
    this.lpL = 0;
    this.lpR = 0;
    this.lpCoef = 1 - Math.exp((-2 * Math.PI * 9000) / sr);
    this.delayL = 0;
    this.delayR = 0;
  }

  reset() {
    this.bufL.fill(0);
    this.bufR.fill(0);
    this.w = 0;
    this.phase1 = 0;
    this.phase2 = 0.25;
    this.lpL = 0;
    this.lpR = 0;
    this.delayL = 0;
    this.delayR = 0;
  }

  read(buf, delaySamples) {
    const d = clamp(delaySamples, 1, this.size - 4);
    let rp = this.w - d;
    while (rp < 0) rp += this.size;
    const i0 = Math.floor(rp);
    const frac = rp - i0;
    const a = buf[i0 % this.size];
    const b = buf[(i0 + 1) % this.size];
    return a + (b - a) * frac;
  }

  /**
   * @param {number} x mono input
   * @param {'off'|'i'|'ii'} mode
   * @returns {[number, number]} stereo output
   */
  process(x, mode) {
    const on = mode === 'i' || mode === 'ii';

    this.bufL[this.w] = x;
    this.bufR[this.w] = x;

    if (!on) {
      this.w = (this.w + 1) % this.size;
      this.delayL = 0;
      this.delayR = 0;
      return [x, x];
    }

    const sr = this.sr;
    let base;
    let depth;
    let rate1;
    let rate2;

    if (mode === 'i') {
      base = 0.006;
      depth = 0.0022;
      rate1 = 0.513;
      rate2 = 0.513;
    } else {
      base = 0.0065;
      depth = 0.0032;
      rate1 = 0.863;
      rate2 = 0.513;
    }

    this.phase1 += rate1 / sr;
    if (this.phase1 >= 1) this.phase1 -= 1;
    this.phase2 += rate2 / sr;
    if (this.phase2 >= 1) this.phase2 -= 1;

    const lfo1 = 1 - 4 * Math.abs(this.phase1 - 0.5);
    const lfo2 = 1 - 4 * Math.abs(this.phase2 - 0.5);

    // Opposite-phase modulation gives the wide, swirling stereo image.
    const dL = (base + depth * lfo1) * sr;
    const dR = (base - depth * lfo2) * sr;
    this.delayL = dL;
    this.delayR = dR;

    let wetL = this.read(this.bufL, dL);
    let wetR = this.read(this.bufR, dR);

    // BBD bandwidth limit + gentle saturation.
    this.lpL += (wetL - this.lpL) * this.lpCoef;
    this.lpR += (wetR - this.lpR) * this.lpCoef;
    wetL = softClip(this.lpL * 1.1);
    wetR = softClip(this.lpR * 1.1);

    this.w = (this.w + 1) % this.size;

    return [0.55 * x + 0.55 * wetL, 0.55 * x + 0.55 * wetR];
  }
}
