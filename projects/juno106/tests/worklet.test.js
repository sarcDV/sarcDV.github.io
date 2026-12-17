import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadBundle() {
  execFileSync(process.execPath, [path.join(root, 'tools', 'build-worklet.js')], { cwd: root });
  const code = fs.readFileSync(path.join(root, 'dist', 'juno-worklet.js'), 'utf8');
  const posted = [];
  let registered = null;

  class FakeProcessor {
    constructor() {
      this.port = {
        postMessage: (m) => posted.push(m),
        onmessage: null,
      };
    }
  }

  const sandbox = {
    sampleRate: 48000,
    AudioWorkletProcessor: FakeProcessor,
    registerProcessor: (name, cls) => { registered = { name, cls }; },
    Float32Array,
    Float64Array,
    Math,
    Date,
    JSON,
    console,
    isFinite,
    isNaN,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return { registered, posted, code };
}

test('bundle registers the juno-106 processor', () => {
  const { registered } = loadBundle();
  assert.ok(registered, 'registerProcessor was called');
  assert.equal(registered.name, 'juno-106');
  assert.equal(typeof registered.cls, 'function');
});

test('bundled worklet renders audio from a MIDI note', () => {
  const { registered, posted } = loadBundle();
  const proc = new registered.cls({
    processorOptions: {
      params: { chorus: 'off', attack: 0.002, sustain: 1, cutoff: 0.9, volume: 0.8 },
    },
  });
  assert.ok(posted.some((m) => m.type === 'ready'));

  proc.port.onmessage({ data: { type: 'noteOn', note: 60, velocity: 1 } });

  const L = new Float32Array(128);
  const R = new Float32Array(128);
  let energy = 0;
  for (let i = 0; i < 40; i++) {
    proc.process([], [[L, R]]);
    for (let j = 0; j < 128; j++) energy += L[j] * L[j] + R[j] * R[j];
  }
  assert.ok(energy > 0, 'worklet produced audio');
  assert.ok(L.every(Number.isFinite) && R.every(Number.isFinite));

  proc.port.onmessage({ data: { type: 'noteOff', note: 60 } });
  proc.port.onmessage({ data: { type: 'panic' } });
  assert.ok(posted.some((m) => m.type === 'meter'), 'meter messages are posted');
});

test('worklet handles params and mono output without throwing', () => {
  const { registered } = loadBundle();
  const proc = new registered.cls({});
  proc.port.onmessage({ data: { type: 'params', params: { chorus: 'ii', cutoff: 0.3, resonance: 0.9 } } });
  proc.port.onmessage({ data: { type: 'noteOn', note: 72 } });
  const mono = new Float32Array(256);
  for (let i = 0; i < 10; i++) proc.process([], [[mono]]);
  assert.ok(mono.every(Number.isFinite));
  assert.ok(mono.some((v) => v !== 0));
});

test('bundle contains no module syntax', () => {
  const { code } = loadBundle();
  assert.ok(!/^\s*import\s/m.test(code), 'no import statements');
  assert.ok(!/^\s*export\s/m.test(code), 'no export statements');
});
