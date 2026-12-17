import { clamp, wrap01, midiToHz } from './util.js';

// PolyBLEP band-limiting residual for a discontinuity at phase t.
function polyBlep(t, dt) {
  if (dt <= 0) return 0;
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

/**
 * Juno-106 DCO voice source.
 *
 * The 106's DCO is a digitally-clocked saw core; the pulse is derived from the
 * same ramp and the sub oscillator is the core divided by two. We reproduce
 * that phase relationship exactly: the sub square is locked to the master
 * phase, one octave down, with a fixed 50% duty.
 *
 * Saw + pulse can be enabled simultaneously (as on the front panel). The pulse
 * width is expressed as a duty cycle in [0.02, 0.98].
 */
export class DCO {
  constructor(sr = 48000) {
    this.sr = sr;
    this.phase = 0;
    this.subPhase = 0;
    this.inc = 0;
    this.freq = 440;
    this.rngState = 0x9e3779b9;
  }

  setFrequency(hz) {
    this.freq = hz;
    this.inc = clamp(hz / this.sr, 0, 0.45);
  }

  setNote(note) {
    this.setFrequency(midiToHz(note));
  }

  reset(phase = 0) {
    this.phase = wrap01(phase);
    this.subPhase = wrap01(phase * 0.5);
  }

  nextNoise() {
    let x = this.rngState;
    x ^= x << 13; x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5; x >>>= 0;
    this.rngState = x;
    return (x / 0xffffffff) * 2 - 1;
  }

  /**
   * @param {object} o
   * @param {boolean} o.saw      sawtooth on
   * @param {boolean} o.pulse    pulse on
   * @param {number}  o.pw       pulse duty cycle 0..1 (clamped)
   * @param {number}  o.sub      sub oscillator level 0..1
   * @param {number}  o.noise    white noise level 0..1
   */
  process(o = {}) {
    const inc = this.inc;
    const p = this.phase;
    const sawOn = !!o.saw;
    const pulseOn = !!o.pulse;
    const sub = clamp(o.sub || 0, 0, 1);
    const noise = clamp(o.noise || 0, 0, 1);

    let out = 0;

    if (sawOn) {
      out += (2 * p - 1) - polyBlep(p, inc);
    }

    if (pulseOn) {
      const w = clamp(o.pw === undefined ? 0.5 : o.pw, 0.02, 0.98);
      let s = p < w ? 1 : -1;
      s += polyBlep(p, inc);
      s -= polyBlep(wrap01(p - w), inc);
      out += s;
    }

    // Simultaneous saw + pulse would be +6 dB hot; the real mixer sums them
    // with a little headroom loss.
    if (sawOn && pulseOn) out *= 0.5;

    if (sub > 0) {
      const sp = this.subPhase;
      const sinc = inc * 0.5;
      let s = sp < 0.5 ? 1 : -1;
      s += polyBlep(sp, sinc);
      s -= polyBlep(wrap01(sp - 0.5), sinc);
      out += s * sub * 0.7;
    }

    if (noise > 0) out += this.nextNoise() * noise * 0.5;

    this.phase += inc;
    if (this.phase >= 1) this.phase -= 1;
    this.subPhase += inc * 0.5;
    if (this.subPhase >= 1) this.subPhase -= 1;

    return out;
  }
}
