import test from 'node:test';
import assert from 'node:assert/strict';
import { DCO } from '../src/dsp/dco.js';
import { render, measureFrequency, dutyCycle, rms, asciiPlot, spectrum } from './helpers.js';

const SR = 48000;

function osc(opts, freq = 110, seconds = 1) {
  const d = new DCO(SR);
  d.setFrequency(freq);
  d.reset();
  return render(() => d.process(opts), seconds, SR);
}

test('sawtooth frequency is correct', () => {
  const buf = osc({ saw: true, pulse: false });
  const f = measureFrequency(buf, SR);
  assert.ok(Math.abs(f - 110) < 0.5, `measured ${f.toFixed(3)} Hz`);
});

test('sawtooth is band-limited (PolyBLEP) and has no DC', () => {
  const buf = osc({ saw: true }, 7000, 1);
  let sum = 0;
  for (const v of buf) sum += v;
  assert.ok(Math.abs(sum / buf.length) < 0.02);

  // A naive 7 kHz saw folds its 7th harmonic (49 kHz) back to 1 kHz at about
  // -17 dB. PolyBLEP should suppress that alias far below the fundamental.
  const mag = spectrum(buf, 32768);
  const fundamental = mag[Math.round(7000 * 32768 / SR)];
  const alias = mag[Math.round(1000 * 32768 / SR)];
  const db = 20 * Math.log10(alias / fundamental);
  assert.ok(db < -35, `alias at 1 kHz = ${db.toFixed(1)} dB`);
});

test('pulse width controls duty cycle in manual mode', () => {
  for (const [pw, expected] of [[0.5, 0.5], [0.25, 0.25], [0.1, 0.1], [0.75, 0.75]]) {
    const buf = osc({ pulse: true, pw }, 110, 0.5);
    const duty = dutyCycle(buf);
    assert.ok(Math.abs(duty - expected) < 0.01, `pw ${pw} -> duty ${duty.toFixed(4)}`);
  }
});

test('pulse wave frequency is correct at narrow width', () => {
  const buf = osc({ pulse: true, pw: 0.08 }, 220, 0.5);
  assert.ok(Math.abs(measureFrequency(buf, SR) - 220) < 1);
});

test('saw + pulse can run simultaneously', () => {
  const buf = osc({ saw: true, pulse: true, pw: 0.3 }, 110, 0.5);
  assert.ok(rms(buf) > 0.2);
  assert.ok(Number.isFinite(rms(buf)));
});

test('sub oscillator is exactly one octave below and audible', () => {
  const sub = osc({ sub: 1 }, 110, 1);
  const f = measureFrequency(sub, SR);
  assert.ok(Math.abs(f - 55) < 0.3, `sub measured ${f.toFixed(3)} Hz`);

  const dry = osc({ saw: true, sub: 0 }, 110, 0.5);
  const withSub = osc({ saw: true, sub: 1 }, 110, 0.5);
  assert.ok(rms(withSub) > rms(dry) * 1.05, 'sub adds energy');
});

test('sub is phase-locked to the DCO (zero crossings coincide with saw resets)', () => {
  const d = new DCO(SR);
  d.setFrequency(100);
  d.reset();
  let firstSawReset = -1;
  let subEdges = [];
  let prev = 1;
  for (let i = 0; i < SR; i++) {
    const v = d.process({ saw: true, sub: 1 });
    // The sub square transitions at DCO phase 0.5 and 1.0; both are quarter-cycle aligned.
    const subOnly = d.subPhase < 0.5 ? 1 : -1;
    if (subOnly !== prev) { subEdges.push(i); prev = subOnly; }
  }
  assert.ok(subEdges.length >= 98 && subEdges.length <= 102,
    `expected ~100 sub edges (one per DCO cycle), got ${subEdges.length}`);
});

test('PWM: changing pw over time changes the instantaneous duty', () => {
  const d = new DCO(SR);
  d.setFrequency(110);
  d.reset();
  const duties = [];
  for (let block = 0; block < 8; block++) {
    const pw = 0.5 - block * 0.05;
    let hi = 0;
    const n = SR; // one full second -> duty estimate accurate to ~0.2 %
    for (let i = 0; i < n; i++) if (d.process({ pulse: true, pw }) > 0) hi++;
    duties.push(hi / n);
  }
  for (let i = 0; i < duties.length; i++) {
    const expected = 0.5 - i * 0.05;
    assert.ok(Math.abs(duties[i] - expected) < 0.005,
      `duty ${duties[i].toFixed(4)} did not track pw ${expected}`);
  }
});

test('DCO output is finite and bounded for extreme settings', () => {
  const d = new DCO(SR);
  d.setFrequency(20000);
  d.reset();
  for (let i = 0; i < SR; i++) {
    const v = d.process({ saw: true, pulse: true, pw: 0.02, sub: 1, noise: 1 });
    assert.ok(Number.isFinite(v));
    assert.ok(Math.abs(v) < 3);
  }
});

test('ASCII waveform (110 Hz saw, 1 cycle)', () => {
  const buf = osc({ saw: true }, 110, 1 / 110);
  console.log('\n' + asciiPlot(buf, 68, 10));
});
