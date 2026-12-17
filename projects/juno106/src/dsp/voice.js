import { clamp, midiToHz, OnePoleHP } from './util.js';
import { DCO } from './dco.js';
import { VCF, cutoffHzFrom } from './vcf.js';
import { Envelope, VCA } from './env.js';

export const HPF_FREQS = [0, 100, 250, 600];

/**
 * One Juno voice:
 *   DCO (saw/pulse/sub/noise) -> HPF -> VCF -> VCA
 *
 * The single ADSR feeds both the VCF and the VCA (as on the 106).
 */
export class Voice {
  constructor(sr = 48000) {
    this.sr = sr;
    this.dco = new DCO(sr);
    this.hpf = new OnePoleHP(sr);
    this.vcf = new VCF(sr);
    this.env = new Envelope(sr);
    this.vca = new VCA(sr);

    this.note = 60;
    this.pitch = 60;
    this.targetPitch = 60;
    this.vel = 0.8;
    this.gate = false;
    this.active = false;
    this.hasPlayed = false;
    this.age = 0;
    this.portaTime = 0;
  }

  reset() {
    this.dco.reset();
    this.hpf.reset();
    this.vcf.reset();
    this.env.reset();
    this.vca.reset();
    this.gate = false;
    this.active = false;
    this.pitch = this.targetPitch;
  }

  noteOn(note, velocity, age, porta, glideFrom = null) {
    this.targetPitch = note;
    if (glideFrom !== null && glideFrom !== undefined) {
      this.pitch = glideFrom;
    } else if (!this.hasPlayed || !this.active) {
      this.pitch = note;
    }
    // If the voice is already sounding, keep its current pitch so legato
    // portamento glides from where it is.

    this.portaTime = porta;
    this.note = note;
    this.vel = clamp(velocity, 0, 1);
    this.gate = true;
    this.age = age;
    this.active = true;
    this.hasPlayed = true;
    this.env.noteOn();
    if (this.pitch === note) this.dco.reset();
  }

  noteOff() {
    this.gate = false;
    this.env.noteOff();
  }

  /**
   * @param {object} p sanitized parameters
   * @param {object} g globals: transpose, masterTune, bend, modWheel
   * @param {number} lfoVal current LFO output (-1..1)
   * @param {number} cutoffBase smoothed cutoff knob value
   */
  process(p, g, lfoVal, cutoffBase) {
    const sr = this.sr;

    // Portamento: exponential glide (4.6 time constants = full travel).
    if (this.portaTime > 0.0005 && this.pitch !== this.targetPitch) {
      const coef = 1 - Math.exp(-4.6 / (this.portaTime * sr));
      this.pitch += (this.targetPitch - this.pitch) * coef;
      if (Math.abs(this.targetPitch - this.pitch) < 1e-4) this.pitch = this.targetPitch;
    } else {
      this.pitch = this.targetPitch;
    }

    const bendSemis = g.bend * p.bendDco * 12;
    const vibrato = lfoVal * (p.dcoLfo * 2 + g.modWheel * p.modDepth * 2);
    const range = (p.dcoRange - 1) * 12;

    const played = this.pitch + g.transpose;
    const dcoNote = played + range + g.masterTune / 100 + bendSemis + vibrato;
    this.dco.setFrequency(midiToHz(dcoNote));

    let pw;
    if (p.pwmMode === 'lfo') {
      pw = 0.5 + p.pwm * 0.45 * lfoVal;
    } else {
      pw = 0.5 - p.pwm * 0.45;
    }

    let sig = this.dco.process({
      saw: p.waveSaw >= 0.5,
      pulse: p.wavePulse >= 0.5,
      pw,
      sub: p.subLevel,
      noise: p.noiseLevel,
    });

    const hpfHz = HPF_FREQS[clamp(Math.round(p.hpf), 0, 3)];
    if (hpfHz > 0) sig = this.hpf.process(sig, hpfHz);

    const envValue = this.env.process(p);

    const bendOct = g.bend * p.bendVcf * 2;
    const fc = cutoffHzFrom(p, cutoffBase, played, envValue, lfoVal, bendOct, this.vel);

    let out = this.vcf.process(sig, fc, p.resonance);
    const amp = this.vca.process(envValue, this.gate, p.vcaMode);

    out *= amp * (0.35 + 0.65 * this.vel);

    if (!this.gate && !this.env.active && this.vca.gain < 1e-5) {
      this.active = false;
    }

    return out;
  }
}
