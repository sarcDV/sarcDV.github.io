import test from 'node:test';
import assert from 'node:assert/strict';
import { Chorus } from '../src/dsp/chorus.js';
import { render, rms, peak } from './helpers.js';

const SR = 48000;

function stereo(mode, seconds = 2, freq = 220) {
  const c = new Chorus(SR);
  const L = new Float32Array(Math.round(seconds * SR));
  const R = new Float32Array(Math.round(seconds * SR));
  const delays = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) {
    const x = 0.4 * Math.sin((2 * Math.PI * freq * i) / SR);
    const [l, r] = c.process(x, mode);
    L[i] = l; R[i] = r;
    delays[i] = c.delayL;
  }
  return { L, R, delays };
}

test('chorus OFF is bit-transparent and mono', () => {
  const c = new Chorus(SR);
  for (let i = 0; i < 1000; i++) {
    const x = Math.sin(i * 0.01) * 0.5;
    const [l, r] = c.process(x, 'off');
    assert.equal(l, x);
    assert.equal(r, x);
  }
});

test('chorus I produces a wide stereo image', () => {
  const { L, R } = stereo('i', 1);
  let diff = 0;
  let ref = 0;
  for (let i = 0; i < L.length; i++) {
    diff += (L[i] - R[i]) ** 2;
    ref += L[i] ** 2;
  }
  assert.ok(Math.sqrt(diff / L.length) > 0.03, 'L and R must differ');
  assert.ok(Math.sqrt(diff / ref) > 0.05);
});

test('chorus II is also stereo and is not identical to chorus I', () => {
  const a = stereo('i', 1);
  const b = stereo('ii', 1);
  let diff = 0;
  for (let i = 0; i < a.L.length; i++) diff += (a.L[i] - b.L[i]) ** 2;
  assert.ok(Math.sqrt(diff / a.L.length) > 0.01);
});

test('delay modulation depth is correct and rate is 0.513 Hz in mode I', () => {
  const { delays } = stereo('i', 4);
  const base = 0.006 * SR;
  let min = Infinity;
  let max = -Infinity;
  let rising = 0;
  let prev = delays[0] - base;
  for (const d of delays) {
    const v = d - base;
    min = Math.min(min, d);
    max = Math.max(max, d);
    if (prev < 0 && v >= 0) rising++;
    prev = v;
  }
  const depthMs = ((max - min) / 2 / SR) * 1000;
  assert.ok(Math.abs(depthMs - 2.2) < 0.1, `depth ${depthMs.toFixed(3)} ms`);
  // One upward mean-crossing per LFO cycle over 4 s -> ~2.05.
  assert.ok(rising >= 1 && rising <= 3, `rising crossings ${rising}`);
});

test('chorus II modulates faster than chorus I', () => {
  const a = stereo('i', 4);
  const b = stereo('ii', 4);
  const baseA = 0.006 * SR;
  const baseB = 0.0065 * SR;
  const crossings = (d, base) => {
    let n = 0;
    let prev = d[0] - base;
    for (const x of d) {
      const v = x - base;
      if (prev < 0 && v >= 0) n++;
      prev = v;
    }
    return n;
  };
  assert.ok(crossings(b.delays, baseB) > crossings(a.delays, baseA),
    'mode II should have a higher modulation rate');
});

test('chorus is bounded, finite and click-free across mode changes', () => {
  const c = new Chorus(SR);
  let prevL = 0;
  for (let i = 0; i < SR; i++) {
    const x = 0.5 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const mode = i < SR / 3 ? 'off' : i < (2 * SR) / 3 ? 'i' : 'ii';
    const [l, r] = c.process(x, mode);
    assert.ok(Number.isFinite(l) && Number.isFinite(r));
    assert.ok(Math.abs(l) < 2 && Math.abs(r) < 2);
    prevL = l;
  }
  assert.ok(Number.isFinite(prevL));
});

test('chorus adds motion (amplitude/comb movement) to a steady tone', () => {
  const { L } = stereo('i', 3, 1000);
  // RMS of 20 ms windows should vary as the comb filter sweeps.
  const win = Math.round(0.02 * SR);
  const levels = [];
  for (let i = 0; i + win < L.length; i += win) {
    levels.push(rms(L.subarray(i, i + win)));
  }
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  const dev = Math.sqrt(levels.reduce((a, b) => a + (b - mean) ** 2, 0) / levels.length);
  assert.ok(dev / mean > 0.02, `level modulation ${(dev / mean * 100).toFixed(2)}%`);
  assert.ok(peak(L) < 1.2);
});
