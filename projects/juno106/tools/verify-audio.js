#!/usr/bin/env node
/**
 * Renders every DSP section in isolation, measures it, writes WAV files and a
 * JSON description of the plots used by tools/plot.py.
 *
 *   node tools/verify-audio.js
 *
 * Outputs:
 *   demo/audio/*.wav
 *   demo/verification.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DCO } from '../src/dsp/dco.js';
import { VCF } from '../src/dsp/vcf.js';
import { Envelope, VCA } from '../src/dsp/env.js';
import { LFO } from '../src/dsp/lfo.js';
import { Chorus } from '../src/dsp/chorus.js';
import { Voice } from '../src/dsp/voice.js';
import { JunoEngine } from '../src/dsp/engine.js';
import { DEFAULT_PARAMS, sanitizeParams } from '../src/dsp/params.js';
import {
  render, rms, peak, spectrum, measureFrequency, dutyCycle,
  measureCutoff, dominantFrequency, binToFreq,
} from '../tests/helpers.js';

const SR = 48000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'demo');
const audioDir = path.join(outDir, 'audio');
fs.mkdirSync(audioDir, { recursive: true });

const metrics = [];
const panels = [];
const wavs = [];

function metric(name, value, target, pass, unit = '') {
  metrics.push({
    name,
    value: Number.isFinite(value) ? Number(value.toPrecision(5)) : String(value),
    target,
    pass: !!pass,
    unit,
  });
}

// --------------------------------------------------------------------- wav
function writeWav(name, channels) {
  const ch = channels.length;
  const n = channels[0].length;
  const dataBytes = n * ch * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * ch * 2, 28);
  buf.writeUInt16LE(ch * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, channels[c][i]));
      buf.writeInt16LE(Math.round(v * 32767), off);
      off += 2;
    }
  }
  fs.writeFileSync(path.join(audioDir, name), buf);
  wavs.push(`demo/audio/${name}`);
}

function mono(file, data) { writeWav(file, [data]); }
function stereo(file, l, r) { writeWav(file, [l, r]); }

// ------------------------------------------------------------------ helpers
function dbSpectrum(buf, n = 16384, start = 0) {
  const slice = buf.subarray(start, start + n);
  const mag = spectrum(slice, n);
  return mag;
}

function magAt(mag, hz, n) {
  const bin = Math.round((hz * n) / SR);
  let best = 0;
  for (let i = Math.max(1, bin - 2); i <= Math.min(mag.length - 1, bin + 2); i++) {
    best = Math.max(best, mag[i]);
  }
  return best;
}

function db(x) { return 20 * Math.log10(Math.max(x, 1e-12)); }

function spectrumPoints(mag, maxHz, n, step = 1, ref = 1) {
  const last = Math.min(mag.length - 1, Math.round((maxHz * n) / SR));
  const pts = [];
  for (let i = 1; i <= last; i += step) {
    pts.push([Number(binToFreq(i, SR, n).toFixed(1)), Number(db(mag[i] / ref).toFixed(2))]);
  }
  return pts;
}

function logSpectrumPoints(mag, n, minHz = 20, maxHz = 12000, count = 520, ref = 1) {
  const pts = [];
  for (let i = 0; i < count; i++) {
    const hz = minHz * Math.pow(maxHz / minHz, i / (count - 1));
    pts.push([Number(hz.toFixed(1)), Number(db(magAt(mag, hz, n) / ref).toFixed(2))]);
  }
  return pts;
}

function downsample(buf, count) {
  const pts = [];
  const step = buf.length / count;
  for (let i = 0; i < count; i++) {
    const a = Math.floor(i * step);
    const b = Math.min(buf.length, Math.floor((i + 1) * step));
    let mn = 1e9;
    let mx = -1e9;
    for (let j = a; j < b; j++) { mn = Math.min(mn, buf[j]); mx = Math.max(mx, buf[j]); }
    pts.push([i / (SR / step), mn, mx]);
  }
  return pts;
}

// =============================================================== 1. DCO saw
const dcoSaw = new DCO(SR);
dcoSaw.setNote(48);
const saw = render(() => dcoSaw.process({ saw: true }), 0.6);
mono('dco-saw.wav', saw);

const sawWave = saw.subarray(4800, 4800 + 900);
panels.push({
  id: 'saw-wave',
  title: 'DCO saw — C3 (130.81 Hz)',
  xlabel: 'time (ms)',
  ylabel: 'amplitude',
  series: [{
    label: 'saw',
    color: '#ff8a3d',
    data: Array.from(sawWave, (v, i) => [Number(((i / SR) * 1000).toFixed(3)), Number(v.toFixed(4))]),
  }],
  ymin: -1.2,
  ymax: 1.2,
});

const sawMag = dbSpectrum(saw, 16384, 4800);
const f0 = measureFrequency(saw.subarray(4800), SR);
const h1 = magAt(sawMag, f0, 16384);
const h2 = magAt(sawMag, f0 * 2, 16384);
const h3 = magAt(sawMag, f0 * 3, 16384);
metric('DCO saw fundamental', f0, '130.8 Hz ±1%', Math.abs(f0 - 130.81) / 130.81 < 0.01, 'Hz');
metric('DCO saw 2nd harmonic', db(h2 / h1), '1/n ≈ -6.0 dB ±2 dB', Math.abs(db(h2 / h1) + 6.02) < 2, 'dB');
metric('DCO saw 3rd harmonic', db(h3 / h1), '1/n ≈ -9.5 dB ±2 dB', Math.abs(db(h3 / h1) + 9.54) < 2, 'dB');

panels.push({
  id: 'saw-spectrum',
  title: 'DCO saw spectrum — 1/n harmonic series',
  xlabel: 'frequency (Hz)',
  ylabel: 'level (dB)',
  series: [{
    label: 'saw',
    color: '#ff8a3d',
    data: spectrumPoints(sawMag, 4000, 16384, 1, h1),
  }],
  xmin: 0,
  xmax: 4000,
  ymin: -70,
  ymax: 10,
  marks: [
    { x: f0, y: 0, text: 'f₀' },
    { x: f0 * 2, y: -6, text: '2f' },
    { x: f0 * 3, y: -9.5, text: '3f' },
    { x: f0 * 4, y: -12, text: '4f' },
  ],
});

// ============================================================ 2. DCO pulse
function pulseRender(pw, seconds = 0.6) {
  const d = new DCO(SR);
  d.setNote(48);
  return render(() => d.process({ pulse: true, pw }), seconds);
}
const pulse25 = pulseRender(0.25);
const pulse50 = pulseRender(0.5);
mono('dco-pulse-25.wav', pulse25);
mono('dco-pulse-50.wav', pulse50);

const duty25 = dutyCycle(pulse25.subarray(4800));
const duty50 = dutyCycle(pulse50.subarray(4800));
metric('DCO pulse 25% duty', duty25, '0.25 ±0.02', Math.abs(duty25 - 0.25) < 0.02);
metric('DCO pulse 50% duty', duty50, '0.50 ±0.02', Math.abs(duty50 - 0.5) < 0.02);

panels.push({
  id: 'pulse-wave',
  title: 'DCO pulse — 25% and 50% duty',
  xlabel: 'time (ms)',
  ylabel: 'amplitude',
  series: [
    {
      label: '25%',
      color: '#ffd166',
      data: Array.from(pulse25.subarray(4800, 4800 + 900), (v, i) => [Number(((i / SR) * 1000).toFixed(3)), v]),
    },
    {
      label: '50%',
      color: '#58a6d8',
      data: Array.from(pulse50.subarray(4800, 4800 + 900), (v, i) => [Number(((i / SR) * 1000).toFixed(3)), v - 2.5]),
    },
  ],
  ymin: -4,
  ymax: 2,
});

// ============================================================== 3. PWM
const pwmManualPw = 0.5 - 0.5 * 0.45;
const pwmManual = pulseRender(pwmManualPw);
mono('dco-pwm-manual.wav', pwmManual);
const pwmManualDuty = dutyCycle(pwmManual.subarray(4800));

// LFO-modulated width at 5 Hz, depth knob 0.8.
const pwmDco = new DCO(SR);
pwmDco.setNote(48);
const pwmLfo = new LFO(SR);
pwmLfo.reset();
const pwmMod = render(() => {
  const lfo = pwmLfo.process(5, 0);
  return pwmDco.process({ pulse: true, pw: 0.5 + 0.8 * 0.45 * lfo });
}, 1.0);
mono('dco-pwm-lfo.wav', pwmMod);

const win = 480; // 10 ms
const dutyCurve = [];
for (let start = 0; start + win <= pwmMod.length; start += win) {
  const d = dutyCycle(pwmMod.subarray(start, start + win));
  dutyCurve.push([Number(((start + win / 2) / SR).toFixed(3)), Number(d.toFixed(3))]);
}
const modDuties = dutyCurve.map((p) => p[1]);
const modRange = Math.max(...modDuties) - Math.min(...modDuties);

metric('PWM manual duty', pwmManualDuty, '0.275 ±0.02', Math.abs(pwmManualDuty - pwmManualPw) < 0.02);
metric('PWM LFO duty range', modRange, '> 0.6', modRange > 0.6);

panels.push({
  id: 'pwm',
  title: 'PWM — manual width vs LFO modulation (5 Hz)',
  xlabel: 'time (s)',
  ylabel: 'duty cycle',
  series: [
    { label: 'manual (0.275)', color: '#9aa0a6', data: dutyCurve.map(([t]) => [t, pwmManualDuty]) },
    { label: 'LFO (0.5 ± 0.36)', color: '#ff8a3d', data: dutyCurve },
  ],
  xmin: 0,
  xmax: 1,
  ymin: 0,
  ymax: 1,
});

// =============================================================== 4. sub osc
function subRender(level) {
  const d = new DCO(SR);
  d.setNote(48);
  return render(() => d.process({ saw: true, sub: level }), 0.6);
}
const subOff = subRender(0);
const subOn = subRender(0.8);
mono('dco-sub-off.wav', subOff);
mono('dco-sub-on.wav', subOn);

const subMagOff = dbSpectrum(subOff, 16384, 4800);
const subMagOn = dbSpectrum(subOn, 16384, 4800);
const subRef = magAt(subMagOff, 130.81, 16384);
const subBinOff = magAt(subMagOff, 130.81 / 2, 16384);
const subBinOn = magAt(subMagOn, 130.81 / 2, 16384);
const subRatio = db(subBinOn / Math.max(subBinOff, 1e-12));
metric('Sub oscillator level at f₀/2', subRatio, '> +20 dB vs sub off', subRatio > 20, 'dB');

panels.push({
  id: 'sub',
  title: 'Sub oscillator — one octave below the DCO',
  xlabel: 'frequency (Hz)',
  ylabel: 'level (dB)',
  series: [
    { label: 'sub off', color: '#6d7178', data: spectrumPoints(subMagOff, 700, 16384, 1, subRef) },
    { label: 'sub 80%', color: '#7bd389', data: spectrumPoints(subMagOn, 700, 16384, 1, subRef) },
  ],
  xmin: 0,
  xmax: 700,
  ymin: -70,
  ymax: 10,
  marks: [{ x: 65.4, y: 0, text: 'f₀/2' }],
});

// ================================================================ 5. VCF
// Butterworth cases (res 0, k = sqrt2) put -3 dB exactly at the cutoff, so they
// are used to verify the tuning. Higher resonance deliberately shifts the -3 dB
// point upward (the peak grows), which is the classic SVF/OTA behaviour.
const filterCases = [
  { cutoff: 500, res: 0, color: '#58a6d8', label: '500 Hz / res 0%' },
  { cutoff: 2000, res: 0, color: '#ffb648', label: '2 kHz / res 0%' },
  { cutoff: 5000, res: 0.2, color: '#7bd389', label: '5 kHz / res 20%' },
  { cutoff: 1000, res: 0.9, color: '#e2503f', label: '1 kHz / res 90%' },
];

const filterSeries = [];
const cutoffResults = [];
for (const c of filterCases) {
  const f = new VCF(SR);
  const m = measureCutoff(f, c.cutoff, c.res, SR, 0.5);
  cutoffResults.push({ ...c, measured: m.hz, mag: m.mag });
  filterSeries.push({ label: c.label, color: c.color, data: logSpectrumPoints(m.mag, 16384, 20, 12000, 520, m.dc) });
}

const cut500 = cutoffResults[0].measured;
const cut2000 = cutoffResults[1].measured;
metric('VCF -3 dB point (500 Hz)', cut500, '500 Hz ±8%', Math.abs(cut500 - 500) / 500 < 0.08, 'Hz');
metric('VCF -3 dB point (2 kHz)', cut2000, '2000 Hz ±8%', Math.abs(cut2000 - 2000) / 2000 < 0.08, 'Hz');

// Resonance peak on the 1 kHz / 90% case.
const resMag = cutoffResults[3].mag;
let peakBin = 2;
for (let i = 2; i < resMag.length / 2; i++) {
  const hz = binToFreq(i, SR, 16384);
  if (hz < 200 || hz > 5000) continue;
  if (resMag[i] > resMag[peakBin]) peakBin = i;
}
const resPeakHz = binToFreq(peakBin, SR, 16384);
const resPeakDb = db(resMag[peakBin] / magAt(resMag, 200, 16384));
metric('VCF resonance peak frequency', resPeakHz, '≈ 1000 Hz ±8%', Math.abs(resPeakHz - 1000) / 1000 < 0.08, 'Hz');
metric('VCF resonance peak gain', resPeakDb, '> +8 dB vs 200 Hz', resPeakDb > 8, 'dB');

panels.push({
  id: 'vcf-response',
  title: 'VCF — 2-pole low-pass magnitude response',
  xlabel: 'frequency (Hz)',
  ylabel: 'level (dB)',
  logx: true,
  series: filterSeries,
  xmin: 20,
  xmax: 12000,
  ymin: -60,
  ymax: 20,
  vlines: [
    { x: 500 },
    { x: 2000 },
  ],
});

// ====================================================== 6. self oscillation
const selfOsc = new VCF(SR);
const selfOut = render(() => selfOsc.process(0, 440, 1.0), 0.7);
mono('vcf-self-osc.wav', selfOut);
const selfFreq = measureFrequency(selfOut.subarray(9600), SR);
const selfPeak = peak(selfOut.subarray(9600));
metric('VCF self-oscillation frequency', selfFreq, '440 Hz ±4%', Math.abs(selfFreq - 440) / 440 < 0.04, 'Hz');
metric('VCF self-oscillation level', selfPeak, '> 0.2', selfPeak > 0.2);

panels.push({
  id: 'self-osc',
  title: `VCF self-oscillation — res 100% (${selfFreq.toFixed(1)} Hz)`,
  xlabel: 'time (ms)',
  ylabel: 'amplitude',
  series: [{
    label: 'no input',
    color: '#e2503f',
    data: Array.from(selfOut.subarray(9600, 9600 + 480), (v, i) => [Number(((i / SR) * 1000).toFixed(3)), Number(v.toFixed(4))]),
  }],
  ymin: -0.5,
  ymax: 0.5,
});

// ================================================== 7. filter non-linearity
// 234.375 Hz is exactly bin 80 of a 16384-point FFT at 48 kHz, so harmonic
// measurements are free of rectangular-window leakage.
const DRIVE_HZ = 234.375;
function driveRender(amp) {
  const f = new VCF(SR);
  let phase = 0;
  return render(() => {
    const x = Math.sin(phase * Math.PI * 2) * amp;
    phase += DRIVE_HZ / SR;
    return f.process(x, 5000, 0.2);
  }, 0.6);
}
const clean = driveRender(0.01);
const driven = driveRender(0.9);
mono('vcf-clean.wav', clean);
mono('vcf-driven.wav', driven);

const cleanMag = dbSpectrum(clean, 16384, 4800);
const drivenMag = dbSpectrum(driven, 16384, 4800);
const cleanH1 = magAt(cleanMag, DRIVE_HZ, 16384);
const drivenH1 = magAt(drivenMag, DRIVE_HZ, 16384);
const cleanH2 = db(magAt(cleanMag, DRIVE_HZ * 2, 16384) / cleanH1);
const drivenH2 = db(magAt(drivenMag, DRIVE_HZ * 2, 16384) / drivenH1);
const drivenH3 = db(magAt(drivenMag, DRIVE_HZ * 3, 16384) / drivenH1);
metric('VCF 2nd harmonic, clean', cleanH2, '< -60 dB', cleanH2 < -60, 'dB');
metric('VCF 2nd harmonic, driven', drivenH2, '> -45 dB (even harmonics)', drivenH2 > -45, 'dB');
metric('VCF 3rd harmonic, driven', drivenH3, '> -45 dB (saturation)', drivenH3 > -45, 'dB');

panels.push({
  id: 'vcf-drive',
  title: 'VCF non-linearity — 234 Hz sine, soft saturation',
  xlabel: 'frequency (Hz)',
  ylabel: 'level (dB)',
  series: [
    { label: 'clean (-40 dBFS)', color: '#6d7178', data: spectrumPoints(cleanMag, 1600, 16384, 1, cleanH1) },
    { label: 'driven (-1 dBFS)', color: '#e2503f', data: spectrumPoints(drivenMag, 1600, 16384, 1, drivenH1) },
  ],
  xmin: 0,
  xmax: 1600,
  ymin: -95,
  ymax: 5,
  marks: [
    { x: DRIVE_HZ, y: 0, text: 'f₀' },
    { x: DRIVE_HZ * 2, y: -35, text: '2f' },
    { x: DRIVE_HZ * 3, y: -40, text: '3f' },
  ],
});

// =============================================================== 8. ADSR
const env = new Envelope(SR);
const envParams = { attack: 0.2, decay: 0.3, sustain: 0.5, release: 0.4 };
const envCurve = [];
const attackSamples = Math.round(0.2 * SR);
const decaySamples = Math.round(0.3 * SR);
const holdSamples = Math.round(0.2 * SR);
const releaseSamples = Math.round(0.45 * SR);
env.noteOn();
let attackTime = null;
let decayTime = null;
let releaseTime = null;
const noteOffIndex = attackSamples + decaySamples + holdSamples;
for (let i = 0; i < noteOffIndex + releaseSamples; i++) {
  if (i === noteOffIndex) env.noteOff();
  const v = env.process(envParams);
  if (attackTime === null && v >= 0.99) attackTime = i / SR;
  if (attackTime !== null && decayTime === null && i > attackSamples && Math.abs(v - 0.5) < 0.005) {
    decayTime = (i - attackSamples) / SR;
  }
  if (i > noteOffIndex && releaseTime === null && v < 0.005) releaseTime = (i - noteOffIndex) / SR;
  envCurve.push([Number((i / SR).toFixed(4)), Number(v.toFixed(4))]);
}
mono('env-adsr.wav', Float32Array.from(envCurve.map((p) => p[1])));

metric('ENV attack time', attackTime, '0.20 s ±5%', Math.abs(attackTime - 0.2) < 0.01, 's');
metric('ENV decay to sustain', decayTime, '0.30 s ±8%', Math.abs(decayTime - 0.3) < 0.024, 's');
metric('ENV release time', releaseTime, '0.40 s ±8%', Math.abs(releaseTime - 0.4) < 0.032, 's');

// VCA gate mode: fast, click-free 4 ms ramp.
const vca = new VCA(SR);
let gateRise = null;
for (let i = 0; i < 4800; i++) {
  const g = vca.process(0, i < 2400, 'gate');
  if (gateRise === null && g > 0.95) gateRise = i / SR;
}
metric('VCA gate rise time (95%)', gateRise * 1000, '< 15 ms', gateRise * 1000 < 15, 'ms');

panels.push({
  id: 'adsr',
  title: 'ENV — A 200 ms · D 300 ms · S 50% · R 400 ms',
  xlabel: 'time (s)',
  ylabel: 'level',
  series: [{ label: 'ADSR', color: '#7bd389', data: envCurve }],
  xmin: 0,
  xmax: 1.15,
  ymin: 0,
  ymax: 1.2,
  vlines: [
    { x: 0.2, label: 'A' },
    { x: 0.5, label: 'D' },
    { x: 0.7, label: 'off' },
  ],
});

// ================================================================ 9. LFO
const lfo = new LFO(SR);
lfo.reset();
lfo.trigger(1);
const lfoCurve = [];
for (let i = 0; i < 2 * SR; i++) {
  const v = lfo.process(5, 0.5);
  lfoCurve.push([Number((i / SR).toFixed(4)), Number(v.toFixed(4))]);
}
const lfoAudio = Float32Array.from(lfoCurve.map((p) => p[1] * 0.4));
mono('lfo-5hz-delay.wav', lfoAudio);
const lfoFreq = measureFrequency(lfoAudio.subarray(Math.round(1.4 * SR)), SR);
let earlyMax = 0;
let lateMax = 0;
for (let i = 0; i < lfoCurve.length; i++) {
  const [t, v] = lfoCurve[i];
  if (t < 0.24) earlyMax = Math.max(earlyMax, Math.abs(v));
  if (t > 1.6) lateMax = Math.max(lateMax, Math.abs(v));
}
metric('LFO rate', lfoFreq, '5 Hz ±5%', Math.abs(lfoFreq - 5) / 5 < 0.05, 'Hz');
metric('LFO delay hold', earlyMax, '< 0.05 before 0.25 s', earlyMax < 0.05);
metric('LFO fade-in level', lateMax, '> 0.9 after 1.6 s', lateMax > 0.9);

panels.push({
  id: 'lfo',
  title: 'LFO — 5 Hz triangle with 0.5 s delay',
  xlabel: 'time (s)',
  ylabel: 'level',
  series: [{ label: 'LFO out', color: '#58a6d8', data: lfoCurve }],
  xmin: 0,
  xmax: 2,
  ymin: -1.2,
  ymax: 1.2,
  vlines: [
    { x: 0.25, label: 'hold' },
    { x: 0.5, label: 'fade in' },
  ],
});

// ============================================================== 10. chorus
function chorusRun(mode) {
  const c = new Chorus(SR);
  const d = new DCO(SR);
  d.setNote(57);
  const n = Math.round(2.2 * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = d.process({ saw: true }) * 0.3;
    const [l, r] = c.process(x, mode);
    L[i] = l;
    R[i] = r;
  }
  return { L, R };
}

const chorusOff = chorusRun('off');
const chorusI = chorusRun('i');
const chorusII = chorusRun('ii');
stereo('chorus-off.wav', chorusOff.L, chorusOff.R);
stereo('chorus-i.wav', chorusI.L, chorusI.R);
stereo('chorus-ii.wav', chorusII.L, chorusII.R);

function widthCurve(c) {
  const win = Math.round(0.025 * SR);
  const pts = [];
  for (let s = Math.round(0.4 * SR); s + win < c.L.length; s += win) {
    let sum = 0;
    for (let i = s; i < s + win; i++) {
      const d = c.L[i] - c.R[i];
      sum += d * d;
    }
    pts.push([Number((s / SR).toFixed(3)), Number(Math.sqrt(sum / win).toFixed(4))]);
  }
  return pts;
}
const widthOff = widthCurve(chorusOff);
const widthI = widthCurve(chorusI);
const widthII = widthCurve(chorusII);
const meanWidth = (pts) => pts.reduce((a, p) => a + p[1], 0) / pts.length;
const wOff = meanWidth(widthOff);
const wI = meanWidth(widthI);
const wII = meanWidth(widthII);

// The audible depth of the chorus is the L/R delay swing. Mode I modulates the
// two lines in quadrature (max 2.2 ms apart); mode II runs the two LFOs at
// different rates so they periodically align for a much deeper ~6 ms swing.
function delaySwing(mode) {
  const c = new Chorus(SR);
  let mx = 0;
  for (let i = 0; i < 6 * SR; i++) {
    c.process(0, mode);
    mx = Math.max(mx, Math.abs(c.delayL - c.delayR) / (SR / 1000));
  }
  return mx;
}
const swingI = delaySwing('i');
const swingII = delaySwing('ii');

metric('Chorus OFF stereo width', wOff, '< 0.0001', wOff < 1e-4);
metric('Chorus I stereo width', wI, '> 0.05', wI > 0.05);
metric('Chorus II stereo width', wII, '> 0.05', wII > 0.05);
metric('Chorus I delay swing', swingI, '≈ 2.2 ms', Math.abs(swingI - 2.2) < 0.2, 'ms');
metric('Chorus II delay swing', swingII, '> 2× mode I', swingII > swingI * 2, 'ms');

panels.push({
  id: 'chorus',
  title: 'Chorus — stereo width (RMS of L−R)',
  xlabel: 'time (s)',
  ylabel: 'L−R RMS',
  series: [
    { label: 'OFF', color: '#8a8f98', data: widthOff, dash: true },
    { label: 'I', color: '#58a6d8', data: widthI },
    { label: 'II', color: '#e2503f', data: widthII },
  ],
  xmin: 0.4,
  xmax: 2.2,
  ymin: 0,
  ymax: 0.24,
});

// ============================================================ 11. portamento
function portaRun(porta) {
  const v = new Voice(SR);
  const p = sanitizeParams({
    ...DEFAULT_PARAMS,
    porta,
    cutoff: 0.85,
    resonance: 0.15,
    envAmount: 0,
    attack: 0.002,
    decay: 0.1,
    sustain: 1,
    release: 0.2,
    subLevel: 0,
    wavePulse: 0,
    chorus: 'off',
  });
  const g = { transpose: 0, masterTune: 0, bend: 0, modWheel: 0 };
  v.noteOn(48, 0.9, 1, 0, null);
  for (let i = 0; i < Math.round(0.15 * SR); i++) v.process(p, g, 0, p.cutoff);
  v.noteOn(72, 0.9, 2, porta, null);

  const n = Math.round(1.0 * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = v.process(p, g, 0, p.cutoff);

  // Instantaneous pitch from short FFT windows.
  const pts = [];
  const winN = 4096;
  for (let s = 0; s + winN < n; s += Math.round(0.02 * SR)) {
    const f = dominantFrequency(out.subarray(s, s + winN), SR, 8192);
    if (f > 20) {
      const midi = 69 + 12 * Math.log2(f / 440);
      pts.push([Number((s / SR).toFixed(3)), Number(midi.toFixed(3))]);
    }
  }
  return { out, pts };
}

const portaSlow = portaRun(0.6);
const portaOff = portaRun(0);
mono('portamento-0.6s.wav', portaSlow.out);
mono('portamento-off.wav', portaOff.out);

function timeTo95(pts, from = 48, to = 72) {
  const target = from + 0.95 * (to - from);
  for (const [t, v] of pts) if (v >= target) return t;
  return null;
}
const t95slow = timeTo95(portaSlow.pts);
const t95off = timeTo95(portaOff.pts);
metric('Portamento 0.6 s to 95%', t95slow, '0.30–0.55 s', t95slow > 0.3 && t95slow < 0.55, 's');
metric('Portamento OFF to 95%', t95off, '< 0.05 s', t95off < 0.05, 's');

panels.push({
  id: 'porta',
  title: 'Portamento — C3 → C5, 0.6 s glide',
  xlabel: 'time (s)',
  ylabel: 'pitch (MIDI note)',
  series: [
    { label: 'porta off', color: '#8a8f98', data: [[0, 48], [0.02, 72], [1, 72]], dash: true },
    { label: 'porta 0.6 s', color: '#ded9c8', data: portaSlow.pts },
  ],
  xmin: 0,
  xmax: 1,
  ymin: 46,
  ymax: 74,
});

// ======================================================== 12. full engine
const engine = new JunoEngine(SR);
const engineParams = sanitizeParams({
  ...DEFAULT_PARAMS,
  chorus: 'ii',
  attack: 0.004,
  decay: 0.35,
  sustain: 0.7,
  release: 0.25,
  cutoff: 0.55,
  resonance: 0.3,
  envAmount: 0.5,
  keyFollow: 0.6,
  subLevel: 0.3,
  volume: 0.85,
});
engine.setParams(engineParams);
for (const note of [48, 55, 60, 64, 67, 72]) engine.noteOn(note, 0.9);
const engN = Math.round(3 * SR);
const engL = new Float32Array(engN);
const engR = new Float32Array(engN);
engine.processBlock(engL, engR, engN);
stereo('engine-chord.wav', engL, engR);

const engPeak = Math.max(peak(engL), peak(engR));
const engRms = Math.sqrt((rms(engL) ** 2 + rms(engR) ** 2) / 2);
metric('Engine 6-voice peak', engPeak, '0.05 .. 0.99 (no clipping)', engPeak > 0.05 && engPeak < 0.995);
metric('Engine 6-voice RMS', engRms, '> 0.01', engRms > 0.01);

// ---------------------------------------------------------------- report
const passed = metrics.filter((m) => m.pass).length;
const failed = metrics.filter((m) => !m.pass);

const report = {
  generated: new Date().toISOString(),
  sampleRate: SR,
  passed,
  failed: failed.length,
  metrics,
  panels,
  wavs,
};
fs.writeFileSync(path.join(outDir, 'verification.json'), JSON.stringify(report, null, 2));

console.log('JUNO-106 AUDIO VERIFICATION');
console.log(`sample rate ${SR} Hz · ${metrics.length} measurements\n`);
for (const m of metrics) {
  const mark = m.pass ? 'PASS' : 'FAIL';
  console.log(`${mark}  ${m.name.padEnd(32)} ${String(m.value).padStart(10)}${m.unit ? ` ${m.unit}` : ''}   target: ${m.target}`);
}
console.log(`\n${passed}/${metrics.length} measurements passed`);
console.log(`wrote ${wavs.length} WAV files and demo/verification.json`);
if (failed.length) process.exitCode = 1;
