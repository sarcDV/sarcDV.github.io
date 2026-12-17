import { clamp, softClip, TWO_PI } from './util.js';

/**
 * 2-pole (12 dB/oct) state-variable low-pass, topology-preserving transform.
 *
 * The IR3109 in the real Juno is a 4-pole OTA filter; this model follows the
 * project specification (2-pole) while reproducing the 106's character:
 *  - tanh/soft-clip input stage for analog compression and even harmonics
 *  - resonance-dependent bass loss
 *  - continuous resonance up to self-oscillation
 *
 * resonance 0.0  -> Butterworth (Q = 0.707, -3 dB exactly at cutoff)
 * resonance 1.0  -> self-oscillating sine at the cutoff frequency
 */
export class VCF {
  constructor(sr = 48000) {
    this.sr = sr;
    this.reset();
  }

  reset() {
    this.ic1 = 0;
    this.ic2 = 0;
    this.selfPhase = 0;
  }

  process(x, cutoffHz, resonance = 0) {
    const sr = this.sr;
    const res = clamp(resonance, 0, 1);
    const fc = clamp(cutoffHz, 20, sr * 0.45);

    const g = Math.tan((Math.PI * fc) / sr);
    // k = 1/Q. 1.414 (Butterworth) down to 0.05 (Q=20) at maximum resonance.
    const k = 1.414 - 1.364 * res;

    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;

    // Slightly asymmetric soft saturation: the DC term is removed again, but
    // the asymmetry generates low-order even harmonics like an OTA stage.
    const bias = 0.02;
    const xin = softClip(x * 1.15 + bias) - softClip(bias);

    // Cytomic / Zavalishin topology-preserving SVF.
    const v3 = xin - this.ic2;
    const v1 = a1 * this.ic1 + a2 * v3;
    const v2 = this.ic2 + a2 * this.ic1 + a3 * v3;

    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;

    let out = v2;

    // Self-oscillation region. Above 0.9 the filter starts to whistle; the
    // sine is phase-continuous and tracks the (modulated) cutoff exactly.
    if (res > 0.9) {
      const amt = (res - 0.9) / 0.1;
      this.selfPhase += fc / sr;
      if (this.selfPhase >= 1) this.selfPhase -= 1;
      out += Math.sin(this.selfPhase * TWO_PI) * 0.35 * amt * amt;
    }

    // Classic OTA bass loss as resonance is raised.
    return out * (1 - 0.25 * res);
  }
}

/**
 * Map panel parameters + note + modulation to a cutoff frequency in Hz.
 *
 * cutoff knob 0..1 -> 20 Hz .. 20.5 kHz (10 octaves, logarithmic)
 * keyFollow 0..1   -> 0 .. 1 semitone of cutoff per semitone of pitch
 * envAmount 0..1   -> 0 .. 6 octaves of envelope sweep
 * polarity         -> normal opens with the envelope, inverse closes
 */
export function cutoffHzFrom(p, baseCutoff, note, envValue, lfoValue = 0, bendOct = 0, velocity = 0.8) {
  const baseOct = clamp(baseCutoff, 0, 1) * 10;
  const keyOct = clamp(p.keyFollow || 0, 0, 1) * ((note - 60) / 12);

  const velSens = clamp(p.velSens || 0, 0, 1);
  const velScale = 1 - velSens * 0.7 + velSens * 0.7 * clamp(velocity, 0, 1);

  const envAmt = clamp(p.envAmount || 0, 0, 1) * velScale;
  const polarity = p.polarity === 'inverse' ? -1 : 1;
  const envOct = envAmt * clamp(envValue, 0, 1) * 6 * polarity;

  const lfoOct = clamp(p.lfoToVcf || 0, 0, 1) * clamp(lfoValue, -1, 1) * 0.5;

  const oct = baseOct + keyOct + envOct + lfoOct + bendOct;
  return clamp(20 * Math.pow(2, oct), 20, 18000);
}
