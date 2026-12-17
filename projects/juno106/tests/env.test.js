import test from 'node:test';
import assert from 'node:assert/strict';
import { Envelope, VCA } from '../src/dsp/env.js';

const SR = 48000;
const P = (o = {}) => ({ attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.3, ...o });

function advance(env, p, seconds) {
  const n = Math.round(seconds * SR);
  let last = 0;
  for (let i = 0; i < n; i++) last = env.process(p);
  return last;
}

test('attack time matches the programmed value', () => {
  for (const attack of [0.0015, 0.01, 0.25, 1.0, 3.0]) {
    const env = new Envelope(SR);
    env.noteOn();
    const p = P({ attack, decay: 12, sustain: 1 });
    let n = 0;
    while (env.value < 1 && n < SR * 4) { env.process(p); n++; }
    const measured = n / SR;
    assert.ok(Math.abs(measured - attack) <= Math.max(0.002, attack * 0.02),
      `attack ${attack}s measured ${measured.toFixed(4)}s`);
  }
});

test('decay reaches the sustain level in the programmed time', () => {
  for (const decay of [0.01, 0.1, 0.5, 2]) {
    const env = new Envelope(SR);
    env.noteOn();
    const p = P({ attack: 0.0015, decay, sustain: 0.25 });
    advance(env, p, 0.0015 + decay);
    assert.ok(Math.abs(env.value - 0.25) < 0.01, `decay ${decay}s -> ${env.value}`);
  }
});

test('sustain is held indefinitely and tracks live changes', () => {
  const env = new Envelope(SR);
  env.noteOn();
  advance(env, P({ sustain: 0.4 }), 1);
  assert.ok(Math.abs(env.value - 0.4) < 1e-3);
  advance(env, P({ sustain: 0.9 }), 0.1);
  assert.ok(Math.abs(env.value - 0.9) < 1e-3);
});

test('release falls to 1% in the programmed time, and to 10% at half time', () => {
  for (const release of [0.0015, 0.05, 0.5, 2, 12]) {
    const env = new Envelope(SR);
    env.noteOn();
    advance(env, P({ attack: 0.0015, decay: 0.0015, sustain: 1 }), 0.01);
    assert.ok(env.value > 0.99);
    env.noteOff();
    advance(env, P({ release }), release * 0.5);
    const half = env.value;
    assert.ok(half > 0.07 && half < 0.14, `release ${release}s at 50%: ${half}`);

    const env2 = new Envelope(SR);
    env2.noteOn();
    advance(env2, P({ attack: 0.0015, decay: 0.0015, sustain: 1 }), 0.01);
    env2.noteOff();
    advance(env2, P({ release }), release);
    assert.ok(env2.value > 0.005 && env2.value < 0.02,
      `release ${release}s at 100%: ${env2.value}`);
  }
});

test('release starts from the current level (no discontinuity)', () => {
  const env = new Envelope(SR);
  env.noteOn();
  advance(env, P({ attack: 0.0015, decay: 0.0015, sustain: 0.5 }), 0.02);
  const before = env.value;
  env.noteOff();
  const after = env.process(P({ release: 0.5 }));
  assert.ok(Math.abs(before - after) < 0.01, `jump ${before} -> ${after}`);
});

test('envelope always stays within 0..1 and is finite', () => {
  const env = new Envelope(SR);
  env.noteOn();
  for (let i = 0; i < SR * 4; i++) {
    const v = env.process(P({ attack: 0.3, decay: 0.2, sustain: 0.6, release: 0.4 }));
    assert.ok(Number.isFinite(v));
    assert.ok(v >= 0 && v <= 1);
    if (i === SR * 2) env.noteOff();
  }
});

test('VCA ENV mode follows the envelope', () => {
  const vca = new VCA(SR);
  const env = new Envelope(SR);
  env.noteOn();
  const p = P({ attack: 0.0015, decay: 0.1, sustain: 0.3 });
  advance(env, p, 0.5);
  const g = vca.process(env.value, true, 'env');
  assert.ok(Math.abs(g - 0.3) < 0.01);
});

test('VCA GATE mode holds full level while held and ramps down on release', () => {
  const vca = new VCA(SR);
  for (let i = 0; i < SR * 0.05; i++) vca.process(0, true, 'gate');
  assert.ok(vca.gain > 0.99, `gate gain ${vca.gain}`);
  // Even with a decayed envelope, gate mode stays at unity.
  for (let i = 0; i < SR; i++) vca.process(0.1, true, 'gate');
  assert.ok(vca.gain > 0.99);
  for (let i = 0; i < SR * 0.03; i++) vca.process(0, false, 'gate');
  assert.ok(vca.gain < 0.01, `released gate gain ${vca.gain}`);
});
