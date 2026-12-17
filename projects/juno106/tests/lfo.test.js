import test from 'node:test';
import assert from 'node:assert/strict';
import { LFO } from '../src/dsp/lfo.js';
import { render, measureFrequency } from './helpers.js';

const SR = 48000;

function runLfo(rate, seconds, delay = 0, sens = 0) {
  const lfo = new LFO(SR);
  if (sens > 0) lfo.trigger(sens);
  return render(() => lfo.process(rate, delay), seconds, SR);
}

test('LFO rate spans the full 0.1 Hz .. 30 Hz range', () => {
  const cases = [
    [0.1, 20, 0.1],
    [1, 2, 1],
    [5, 2, 5],
    [10, 1, 10],
    [30, 1, 30],
  ];
  for (const [rate, secs, expected] of cases) {
    const buf = runLfo(rate, secs);
    const measured = measureFrequency(buf, SR);
    assert.ok(
      Math.abs(measured - expected) <= Math.max(0.05, expected * 0.02),
      `LFO ${rate} Hz measured ${measured.toFixed(3)} Hz`,
    );
  }
});

test('LFO output stays within -1..1 and is a triangle', () => {
  const buf = runLfo(2, 1);
  let max = -2, min = 2;
  for (const v of buf) { max = Math.max(max, v); min = Math.min(min, v); }
  assert.ok(max <= 1.0001 && min >= -1.0001);
  assert.ok(max > 0.99 && min < -0.99);
  // Triangle: mean of |x| is ~0.5 for a full number of cycles.
  const meanAbs = buf.reduce((a, v) => a + Math.abs(v), 0) / buf.length;
  assert.ok(Math.abs(meanAbs - 0.5) < 0.03, `mean |LFO| = ${meanAbs}`);
});

test('LFO delay silences modulation, then fades in', () => {
  const lfo = new LFO(SR);
  lfo.trigger(1);
  const delay = 1.0;
  const rate = 5;
  const advance = (t) => {
    const n = Math.round(t * SR);
    for (let i = 0; i < n; i++) lfo.process(rate, delay);
  };

  assert.ok(lfo.env < 0.01, 'no modulation immediately after trigger');
  advance(0.25);
  assert.ok(lfo.env < 0.01, `no modulation at 0.25 s (env ${lfo.env})`);
  advance(0.25);
  assert.ok(lfo.env < 0.01, `no modulation at 0.5 s (env ${lfo.env})`);
  advance(0.25);
  assert.ok(Math.abs(lfo.env - 0.5) < 0.02, `half-way fade at 0.75 s (env ${lfo.env})`);
  advance(0.25);
  assert.ok(lfo.env > 0.99, `full modulation at 1.0 s (env ${lfo.env})`);

  // The audible output must actually be muted during the hold phase.
  const lfo2 = new LFO(SR);
  lfo2.trigger(1);
  let m = 0;
  for (let i = 0; i < SR * 0.45; i++) m = Math.max(m, Math.abs(lfo2.process(rate, delay)));
  assert.ok(m < 0.01, `output during hold = ${m}`);
});

test('LFO delay=0 gives immediate full modulation', () => {
  const lfo = new LFO(SR);
  lfo.trigger(1);
  let m = 0;
  for (let i = 0; i < 480; i++) m = Math.max(m, Math.abs(lfo.process(5, 0)));
  assert.ok(m > 0.2);
});

test('trigger sensitivity: 1 resets phase, 0 keeps free-running phase', () => {
  const lfo = new LFO(SR);
  for (let i = 0; i < 1234; i++) lfo.process(3, 0);
  const before = lfo.phase;
  lfo.trigger(0);
  assert.ok(Math.abs(lfo.phase - before) < 1e-12);
  lfo.trigger(1);
  assert.ok(lfo.phase < 1e-9);
});

test('LFO is stable and bounded at 30 Hz with delay', () => {
  const lfo = new LFO(SR);
  lfo.trigger(1);
  for (let i = 0; i < SR * 3; i++) {
    const v = lfo.process(30, 3);
    assert.ok(Number.isFinite(v));
    assert.ok(Math.abs(v) <= 1.0001);
  }
});
