import { clamp, limit, OnePoleHP } from './util.js';
import { LFO } from './lfo.js';
import { Chorus } from './chorus.js';
import { Voice } from './voice.js';
import { sanitizeParams, DEFAULT_PARAMS } from './params.js';

export const VOICE_COUNT = 6;

/**
 * The complete 6-voice Juno-106 signal path.
 *
 * Global LFO -> per-voice DCO/HPF/VCF/VCA -> mono bus -> stereo chorus ->
 * master volume -> DC block -> soft limiter.
 */
export class JunoEngine {
  constructor(sr = 48000) {
    this.sr = sr;
    this.params = sanitizeParams(DEFAULT_PARAMS);
    this.voices = [];
    for (let i = 0; i < VOICE_COUNT; i++) this.voices.push(new Voice(sr));

    this.lfo = new LFO(sr);
    this.chorus = new Chorus(sr);
    this.dcL = new OnePoleHP(sr);
    this.dcR = new OnePoleHP(sr);

    this.bend = 0;
    this.modWheel = 0;
    this.age = 0;
    this.held = [];
    this.lastPitch = 60;

    this.cutoffSmooth = this.params.cutoff;
    this.volumeSmooth = this.params.volume;
    this.lfoValue = 0;

    this.meterPeak = 0;
    this.meterSum = 0;
    this.meterN = 0;
  }

  setParams(partial) {
    this.params = sanitizeParams(partial, this.params);
  }

  getParams() {
    return { ...this.params };
  }

  setBend(value) {
    this.bend = clamp(value, -1, 1);
  }

  setModWheel(value) {
    this.modWheel = clamp(value, 0, 1);
  }

  allocate(note) {
    // Retrigger the voice already playing this note.
    const same = this.voices.find((v) => v.active && v.gate && v.note === note);
    if (same) return same;

    const idle = this.voices.find((v) => !v.active);
    if (idle) return idle;

    // Prefer released voices, then the oldest.
    const released = this.voices.filter((v) => !v.gate);
    const pool = released.length ? released : this.voices;
    return pool.reduce((a, b) => (a.age <= b.age ? a : b));
  }

  noteOn(note, velocity = 0.8) {
    const n = clamp(Math.round(note), 0, 127);
    const v = this.allocate(n);
    const wasIdle = !v.active;
    const glideFrom = this.params.porta > 0.0005 ? this.lastPitch : null;

    v.noteOn(n, velocity, ++this.age, this.params.porta, wasIdle ? glideFrom : null);

    this.lastPitch = n;
    if (!this.held.includes(n)) this.held.push(n);
    this.lfo.trigger(this.params.lfoTrig);
  }

  noteOff(note) {
    const n = clamp(Math.round(note), 0, 127);
    for (const v of this.voices) {
      if (v.gate && v.note === n) v.noteOff();
    }
    const i = this.held.lastIndexOf(n);
    if (i >= 0) this.held.splice(i, 1);
  }

  allNotesOff() {
    for (const v of this.voices) {
      if (v.gate) v.noteOff();
    }
    this.held.length = 0;
  }

  panic() {
    for (const v of this.voices) v.reset();
    this.held.length = 0;
    this.lfo.reset();
    this.chorus.reset();
    this.bend = 0;
    this.modWheel = 0;
  }

  activeVoices() {
    return this.voices.filter((v) => v.active).length;
  }

  processBlock(outL, outR, n) {
    const p = this.params;
    const lfoRate = clamp(p.lfoRate, 0.01, 40);
    const g = {
      transpose: p.transpose,
      masterTune: p.masterTune,
      bend: this.bend,
      modWheel: this.modWheel,
    };

    let peak = 0;
    let sum = 0;

    for (let i = 0; i < n; i++) {
      // Smooth the panel knobs that are most prone to zipper noise.
      this.cutoffSmooth += (p.cutoff - this.cutoffSmooth) * 0.0015;
      this.volumeSmooth += (p.volume - this.volumeSmooth) * 0.002;

      this.lfoValue = this.lfo.process(lfoRate, p.lfoDelay);

      let mono = 0;
      for (let vi = 0; vi < this.voices.length; vi++) {
        const v = this.voices[vi];
        if (v.active) mono += v.process(p, g, this.lfoValue, this.cutoffSmooth);
      }
      mono *= 0.12;

      const [wl, wr] = this.chorus.process(mono, p.chorus);
      const vol = this.volumeSmooth * this.volumeSmooth;

      let L = wl * vol;
      let R = wr * vol;

      // DC block (also removes the filter's asymmetric-stage offset).
      L = this.dcL.process(L, 8);
      R = this.dcR.process(R, 8);

      L = limit(L);
      R = limit(R);

      outL[i] = L;
      if (outR !== outL) outR[i] = R;

      const a = Math.max(Math.abs(L), Math.abs(R));
      if (a > peak) peak = a;
      sum += L * L + R * R;
    }

    this.meterPeak = peak;
    this.meterSum = sum;
    this.meterN = n;
  }

  getMeter() {
    return {
      peak: this.meterPeak,
      rms: Math.sqrt(this.meterSum / Math.max(1, this.meterN * 2)),
      voices: this.activeVoices(),
    };
  }
}
