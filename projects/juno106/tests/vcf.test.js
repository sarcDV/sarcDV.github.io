import test from 'node:test';
import assert from 'node:assert/strict';
import { VCF, cutoffHzFrom } from '../src/dsp/vcf.js';
import { spectrum, measureCutoff, dominantFrequency, rms, render, fft } from './helpers.js';

const SR = 48000;

// Hann-windowed spectrum, so low-level harmonic measurements are not polluted
// by spectral leakage from the fundamental.
function windowedSpectrum(buf, n = 32768) {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const len = Math.min(buf.length, n);
  for (let i = 0; i < len; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (len - 1));
    re[i] = buf[i] * w;
  }
  fft(re, im);
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

function harmonicDistortion(buf, f0, n = 32768) {
  const mag = windowedSpectrum(buf, n);
  const bin = (f) => Math.round((f * n) / SR);
  const fund = mag[bin(f0)] + mag[bin(f0) - 1] + mag[bin(f0) + 1];
  let harm = 0;
  for (let h = 2; h <= 12; h++) {
    const b = bin(f0 * h);
    harm += (mag[b] + mag[b - 1] + mag[b + 1]) ** 2;
  }
  return Math.sqrt(harm) / fund;
}

test('resonance 0 is a Butterworth 2-pole: -3 dB at the cutoff', () => {
  for (const fc of [200, 1000, 5000]) {
    const f = new VCF(SR);
    const { hz } = measureCutoff(f, fc, 0, SR);
    const err = Math.abs(hz - fc) / fc;
    assert.ok(err < 0.04, `cutoff ${fc} Hz measured ${hz.toFixed(1)} Hz (${(err * 100).toFixed(1)}%)`);
  }
});

test('cutoff knob is logarithmic and monotonic', () => {
  const p = { keyFollow: 0, envAmount: 0, polarity: 'normal' };
  const hz = (k) => cutoffHzFrom(p, k, 60, 0);
  assert.ok(Math.abs(hz(0.5) - 640) < 1);
  assert.ok(Math.abs(hz(0) - 20) < 0.01);
  assert.ok(hz(1) >= 18000);
  for (let k = 0.05; k <= 1; k += 0.05) assert.ok(hz(k) > hz(k - 0.05));
});

test('key follow shifts cutoff by one octave per octave at 100%', () => {
  const p = { keyFollow: 1, envAmount: 0, polarity: 'normal' };
  const c60 = cutoffHzFrom(p, 0.5, 60, 0);
  const c72 = cutoffHzFrom(p, 0.5, 72, 0);
  const c48 = cutoffHzFrom(p, 0.5, 48, 0);
  assert.ok(Math.abs(c72 / c60 - 2) < 1e-6, `72 vs 60: ${c72 / c60}`);
  assert.ok(Math.abs(c60 / c48 - 2) < 1e-6, `60 vs 48: ${c60 / c48}`);
});

test('key follow 0% and 50% produce 0 and 0.5 octaves', () => {
  const base = { keyFollow: 0, envAmount: 0, polarity: 'normal' };
  assert.ok(Math.abs(cutoffHzFrom(base, 0.5, 84, 0) - 640) < 1e-6);
  const half = { ...base, keyFollow: 0.5 };
  const ratio = cutoffHzFrom(half, 0.5, 72, 0) / cutoffHzFrom(half, 0.5, 60, 0);
  assert.ok(Math.abs(ratio - Math.SQRT2) < 1e-6, `ratio ${ratio}`);
});

test('key follow is audible in the rendered filter response', () => {
  const p = { keyFollow: 1, envAmount: 0, polarity: 'normal' };
  const c60 = cutoffHzFrom(p, 0.35, 60, 0);
  const c72 = cutoffHzFrom(p, 0.35, 72, 0);
  const f1 = new VCF(SR);
  const f2 = new VCF(SR);
  const m1 = measureCutoff(f1, c60, 0, SR);
  const m2 = measureCutoff(f2, c72, 0, SR);
  assert.ok(m2.hz / m1.hz > 1.9 && m2.hz / m1.hz < 2.1,
    `measured octave shift ${(m2.hz / m1.hz).toFixed(3)}`);
});

test('envelope polarity: normal opens, inverse closes', () => {
  const base = { keyFollow: 0, envAmount: 0.5, polarity: 'normal' };
  const normal = cutoffHzFrom(base, 0.5, 60, 1);
  const inverse = cutoffHzFrom({ ...base, polarity: 'inverse' }, 0.5, 60, 1);
  const closed = cutoffHzFrom(base, 0.5, 60, 0);
  assert.ok(normal > closed * 4, 'normal envelope should open the filter');
  assert.ok(inverse < closed / 4, 'inverse envelope should close the filter');
  assert.ok(Math.abs(normal * inverse - closed * closed) / (closed * closed) < 1e-6,
    'normal and inverse sweeps are symmetric in octaves');
});

test('velocity sensitivity lowers cutoff for soft notes', () => {
  const p = { keyFollow: 0, envAmount: 1, polarity: 'normal', velSens: 1 };
  const soft = cutoffHzFrom(p, 0.5, 60, 1, 0, 0, 0.1);
  const hard = cutoffHzFrom(p, 0.5, 60, 1, 0, 0, 1.0);
  assert.ok(hard > soft * 1.5);
});

test('resonance produces a peak at the cutoff', () => {
  const f = new VCF(SR);
  const { mag } = measureCutoff(f, 1000, 0.9, SR);
  const n = 16384;
  const dc = mag[2];
  const peakBin = Math.round((1000 * n) / SR);
  let peak = 0;
  for (let i = peakBin - 6; i <= peakBin + 6; i++) peak = Math.max(peak, mag[i]);
  const db = 20 * Math.log10(peak / dc);
  assert.ok(db > 10, `resonance peak ${db.toFixed(1)} dB`);
});

test('filter self-oscillates at the cutoff frequency with no input', () => {
  const f = new VCF(SR);
  const out = render(() => f.process(0, 440, 1.0), 2, SR);
  const level = rms(out);
  assert.ok(level > 0.1, `self-osc RMS ${level}`);
  const freq = dominantFrequency(out, SR, 65536);
  assert.ok(Math.abs(freq - 440) / 440 < 0.02, `self-osc at ${freq.toFixed(2)} Hz`);
});

test('filter is warm: soft saturation at high level, clean at low level', () => {
  const f1 = new VCF(SR);
  const loud = render((i) => f1.process(0.8 * Math.sin(2 * Math.PI * 110 * i / SR), 8000, 0), 1, SR);
  const thdLoud = harmonicDistortion(loud, 110);
  assert.ok(thdLoud > 0.01 && thdLoud < 0.2, `THD at 0.8 input = ${(thdLoud * 100).toFixed(2)}%`);

  const f2 = new VCF(SR);
  const quiet = render((i) => f2.process(0.03 * Math.sin(2 * Math.PI * 110 * i / SR), 8000, 0), 1, SR);
  const thdQuiet = harmonicDistortion(quiet, 110);
  assert.ok(thdQuiet < 0.005, `THD at 0.03 input = ${(thdQuiet * 100).toFixed(3)}%`);
});

test('filter never produces NaN or blows up at extremes', () => {
  const f = new VCF(SR);
  for (let i = 0; i < SR; i++) {
    const x = (i % 100 === 0 ? 1 : 0) + 0.5 * Math.sin(i * 0.01);
    const y = f.process(x, 20 + (i % 1000) * 20, 1);
    assert.ok(Number.isFinite(y));
    assert.ok(Math.abs(y) < 20);
  }
});
