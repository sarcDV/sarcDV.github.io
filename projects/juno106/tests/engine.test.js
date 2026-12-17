import test from 'node:test';
import assert from 'node:assert/strict';
import { JunoEngine, VOICE_COUNT } from '../src/dsp/engine.js';
import { DEFAULT_PARAMS } from '../src/dsp/params.js';
import { rms, peak, dominantFrequency, dutyCycle } from './helpers.js';

const SR = 48000;

const CLEAN = {
  ...DEFAULT_PARAMS,
  attack: 0.002,
  decay: 0.05,
  sustain: 1,
  release: 0.08,
  cutoff: 1,
  resonance: 0,
  envAmount: 0,
  keyFollow: 0,
  lfoToVcf: 0,
  chorus: 'off',
  volume: 1,
  subLevel: 0,
  noiseLevel: 0,
  waveSaw: 1,
  wavePulse: 0,
  pwm: 0,
  pwmMode: 'manual',
  dcoLfo: 0,
  porta: 0,
  bendDco: 0,
  bendVcf: 0,
  transpose: 0,
  masterTune: 0,
};

function makeEngine(overrides = {}) {
  const e = new JunoEngine(SR);
  e.setParams({ ...CLEAN, ...overrides });
  return e;
}

function renderEngine(engine, seconds) {
  const n = Math.round(seconds * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  engine.processBlock(L, R, n);
  return { L, R };
}

function lastWindowRms(buf, seconds = 0.1) {
  return rms(buf.subarray(Math.max(0, buf.length - Math.round(seconds * SR))));
}

test('note on produces audio and note off decays to silence', () => {
  const e = makeEngine();
  e.noteOn(69, 0.9);
  const { L, R } = renderEngine(e, 0.3);
  assert.ok(rms(L) > 0.02, `rms ${rms(L)}`);
  assert.ok(peak(L) < 1.0);
  e.noteOff(69);
  const tail = renderEngine(e, 0.6);
  assert.ok(lastWindowRms(tail.L) < 1e-4, 'voice should be silent after release');
  assert.equal(e.activeVoices(), 0);
});

test('six-note polyphony with oldest-note stealing', () => {
  const e = makeEngine();
  for (let i = 0; i < VOICE_COUNT; i++) e.noteOn(60 + i, 0.8);
  assert.equal(e.activeVoices(), 6);
  assert.equal(e.voices.filter((v) => v.gate).length, 6);

  e.noteOn(70, 0.8);
  assert.equal(e.activeVoices(), 6, 'never more than 6 voices');
  assert.ok(!e.voices.some((v) => v.active && v.note === 60), 'oldest voice was stolen');
  assert.ok(e.voices.some((v) => v.active && v.note === 70));
});

test('repeating the same note retriggers one voice instead of stacking', () => {
  const e = makeEngine();
  e.noteOn(60, 0.8);
  e.noteOn(60, 0.9);
  assert.equal(e.voices.filter((v) => v.gate).length, 1);
});

test('transpose shifts pitch in semitones', () => {
  const e = makeEngine({ transpose: 12 });
  e.noteOn(69, 1);
  const { L } = renderEngine(e, 1.0);
  const f = dominantFrequency(L.subarray(Math.round(0.2 * SR)), SR, 65536);
  assert.ok(Math.abs(f - 880) < 2, `A4 + 12 st = ${f.toFixed(2)} Hz`);
});

test('DCO range 16/8/4 is correct', () => {
  for (const [range, expected] of [[0, 220], [1, 440], [2, 880]]) {
    const e = makeEngine({ dcoRange: range });
    e.noteOn(69, 1);
    const { L } = renderEngine(e, 0.8);
    const f = dominantFrequency(L.subarray(Math.round(0.2 * SR)), SR, 65536);
    assert.ok(Math.abs(f - expected) < 2, `range ${range}: ${f.toFixed(1)} Hz (expected ${expected})`);
  }
});

test('bend lever applies DCO bend sensitivity', () => {
  const e = makeEngine({ bendDco: 1 });
  e.setBend(1);
  e.noteOn(69, 1);
  const { L } = renderEngine(e, 1.0);
  const f = dominantFrequency(L.subarray(Math.round(0.2 * SR)), SR, 65536);
  assert.ok(Math.abs(f - 880) < 3, `full bend = ${f.toFixed(1)} Hz (expected 880)`);

  e.setBend(-1);
  const { L: L2 } = renderEngine(e, 1.0);
  const f2 = dominantFrequency(L2.subarray(Math.round(0.2 * SR)), SR, 65536);
  assert.ok(Math.abs(f2 - 220) < 3, `full down-bend = ${f2.toFixed(1)} Hz (expected 220)`);
});

test('master tune works in cents', () => {
  const e = makeEngine({ masterTune: 50 });
  e.noteOn(69, 1);
  const { L } = renderEngine(e, 1.0);
  const f = dominantFrequency(L.subarray(Math.round(0.2 * SR)), SR, 65536);
  const expected = 440 * Math.pow(2, 50 / 1200);
  assert.ok(Math.abs(f - expected) < 1.5, `+50 ct = ${f.toFixed(2)} Hz (expected ${expected.toFixed(2)})`);
});

test('portamento glides between notes', () => {
  const e = makeEngine({ porta: 0.4 });
  e.noteOn(60, 0.9);
  renderEngine(e, 0.1);
  e.noteOn(72, 0.9);

  const v = e.voices.find((x) => x.gate && x.note === 72);
  assert.ok(v, 'new voice allocated');
  assert.ok(Math.abs(v.pitch - 60) < 1, `glide starts at ${v.pitch}`);

  renderEngine(e, 0.1);
  assert.ok(v.pitch > 60 && v.pitch < 72, `glide mid-way at ${v.pitch.toFixed(2)}`);

  renderEngine(e, 2.0);
  assert.ok(Math.abs(v.pitch - 72) < 0.01, `glide ends at ${v.pitch}`);
});

test('portamento 0 jumps immediately', () => {
  const e = makeEngine({ porta: 0 });
  e.noteOn(60, 0.9);
  renderEngine(e, 0.05);
  e.noteOn(72, 0.9);
  const v = e.voices.find((x) => x.gate && x.note === 72);
  assert.equal(v.pitch, 72);
});

test('VCA ENV mode decays to sustain, GATE mode holds', () => {
  const envE = makeEngine({ vcaMode: 'env', sustain: 0, decay: 0.05 });
  envE.noteOn(60, 1);
  const envOut = renderEngine(envE, 0.6);
  assert.ok(lastWindowRms(envOut.L) < 1e-3, 'ENV mode with sustain 0 must decay');

  const gateE = makeEngine({ vcaMode: 'gate', sustain: 0, decay: 0.05 });
  gateE.noteOn(60, 1);
  const gateOut = renderEngine(gateE, 0.6);
  assert.ok(lastWindowRms(gateOut.L) > 0.01, `GATE mode should hold (${lastWindowRms(gateOut.L)})`);

  gateE.noteOff(60);
  const released = renderEngine(gateE, 0.3);
  assert.ok(lastWindowRms(released.L) < 1e-3, 'GATE mode releases with the key');
});

test('release time controls how long the tail lasts', () => {
  const short = makeEngine({ release: 0.05 });
  short.noteOn(60, 1);
  renderEngine(short, 0.2);
  short.noteOff(60);
  const s = renderEngine(short, 0.4);

  const long = makeEngine({ release: 2.0 });
  long.noteOn(60, 1);
  renderEngine(long, 0.2);
  long.noteOff(60);
  const l = renderEngine(long, 0.4);

  assert.ok(lastWindowRms(s.L) < 1e-3);
  assert.ok(lastWindowRms(l.L) > 0.01, '2 s release is still audible after 0.4 s');
});

test('chorus OFF is mono, chorus I and II are stereo', () => {
  const off = makeEngine({ chorus: 'off' });
  off.noteOn(60, 1);
  const o = renderEngine(off, 0.5);
  let maxDiff = 0;
  for (let i = 0; i < o.L.length; i++) maxDiff = Math.max(maxDiff, Math.abs(o.L[i] - o.R[i]));
  assert.ok(maxDiff < 1e-12);

  for (const mode of ['i', 'ii']) {
    const e = makeEngine({ chorus: mode });
    e.noteOn(60, 1);
    const { L, R } = renderEngine(e, 0.5);
    let d = 0;
    for (let i = 0; i < L.length; i++) d += (L[i] - R[i]) ** 2;
    assert.ok(Math.sqrt(d / L.length) > 0.005, `chorus ${mode} must be stereo`);
  }
});

test('volume 0 mutes the output', () => {
  const e = makeEngine({ volume: 0 });
  e.noteOn(60, 1);
  const { L } = renderEngine(e, 0.5);
  assert.ok(lastWindowRms(L, 0.2) < 1e-3);
});

test('sub oscillator is audible in the mix', () => {
  const dry = makeEngine({ subLevel: 0 });
  dry.noteOn(60, 1);
  const a = renderEngine(dry, 0.5);

  const sub = makeEngine({ subLevel: 0.8 });
  sub.noteOn(60, 1);
  const b = renderEngine(sub, 0.5);

  assert.ok(rms(b.L) > rms(a.L) * 1.1, `sub adds level: ${rms(a.L)} -> ${rms(b.L)}`);
});

test('PWM mode switch: LFO modulates duty, manual holds it', () => {
  const measure = (pwmMode) => {
    const e = makeEngine({
      waveSaw: 0,
      wavePulse: 1,
      pwm: 0.8,
      pwmMode,
      lfoRate: 5,
      cutoff: 1,
      resonance: 0,
    });
    e.noteOn(57, 1); // A3, 220 Hz
    const { L } = renderEngine(e, 1.0);
    const win = Math.round(0.05 * SR);
    const duties = [];
    for (let i = 0; i + win < L.length; i += win) {
      duties.push(dutyCycle(L.subarray(i, i + win)));
    }
    return Math.max(...duties) - Math.min(...duties);
  };

  const lfoSpread = measure('lfo');
  const manualSpread = measure('manual');
  assert.ok(lfoSpread > 0.2, `LFO PWM duty spread ${lfoSpread.toFixed(3)}`);
  assert.ok(manualSpread < 0.03, `manual PWM duty spread ${manualSpread.toFixed(3)}`);
});

test('LFO pitch modulation produces vibrato', () => {
  const e = makeEngine({ dcoLfo: 1, lfoRate: 6 });
  e.noteOn(69, 1);
  const { L } = renderEngine(e, 1.0);

  // Instantaneous period between upward zero crossings.
  const crossings = [];
  let armed = false;
  for (let i = 0; i < L.length; i++) {
    if (!armed && L[i] < -1e-3) armed = true;
    else if (armed && L[i] > 1e-3) { armed = false; crossings.push(i); }
  }
  const periods = [];
  for (let i = 1; i < crossings.length; i++) periods.push(crossings[i] - crossings[i - 1]);
  const min = Math.min(...periods);
  const max = Math.max(...periods);
  assert.ok(max / min > 1.05, `vibrato period ratio ${(max / min).toFixed(3)}`);
});

test('full 6-note chord with maximum resonance and chorus stays bounded', () => {
  const e = makeEngine({ resonance: 1, cutoff: 0.75, chorus: 'ii', volume: 1, subLevel: 0.6 });
  for (const n of [48, 55, 60, 64, 67, 72]) e.noteOn(n, 1);
  const { L, R } = renderEngine(e, 1.0);
  for (let i = 0; i < L.length; i++) {
    assert.ok(Number.isFinite(L[i]) && Number.isFinite(R[i]));
    assert.ok(Math.abs(L[i]) <= 1.0001 && Math.abs(R[i]) <= 1.0001);
  }
});

test('allNotesOff and panic silence the engine', () => {
  const e = makeEngine();
  for (const n of [60, 64, 67]) e.noteOn(n, 1);
  e.allNotesOff();
  assert.equal(e.voices.filter((v) => v.gate).length, 0);
  const { L } = renderEngine(e, 0.5);
  assert.ok(lastWindowRms(L) < 1e-4);

  e.noteOn(60, 1);
  e.panic();
  assert.equal(e.activeVoices(), 0);
});
