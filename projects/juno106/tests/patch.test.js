import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PatchStore, PatchManager, BANKS, PATCHES_PER_BANK, PATCH_COUNT,
} from '../src/dsp/patchStore.js';
import { DEFAULT_PARAMS, PARAM_META, sanitizeParams } from '../src/dsp/params.js';
import { FACTORY_PRESETS } from '../src/dsp/presets.js';

class FakeStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

test('memory layout is 8 banks x 8 patches', () => {
  assert.equal(BANKS, 8);
  assert.equal(PATCHES_PER_BANK, 8);
  assert.equal(PATCH_COUNT, 64);
  const s = new PatchStore({ withFactory: false });
  assert.equal(s.slots.length, 64);
});

test('factory presets fill banks A and B and are valid', () => {
  const s = new PatchStore();
  assert.ok(FACTORY_PRESETS.length >= 16);
  for (let i = 0; i < 16; i++) {
    const e = s.read(Math.floor(i / 8), i % 8);
    assert.ok(e, `slot ${i} should be populated`);
    assert.ok(e.name.length > 0);
    for (const [key, meta] of Object.entries(PARAM_META)) {
      const v = e.params[key];
      if (meta.type === 'enum') assert.ok(meta.values.includes(v), `${key}=${v}`);
      else {
        assert.ok(typeof v === 'number' && Number.isFinite(v), `${key} is numeric`);
        assert.ok(v >= meta.min - 1e-9 && v <= meta.max + 1e-9, `${key}=${v} out of range`);
      }
    }
  }
  assert.equal(s.read(7, 7), null);
});

test('write/read round-trip is deep and sanitized', () => {
  const s = new PatchStore({ withFactory: false });
  const p = { ...DEFAULT_PARAMS, cutoff: 0.42, chorus: 'ii', attack: 0.123 };
  s.write(3, 5, p, 'my patch');
  const e = s.read(3, 5);
  assert.equal(e.name, 'MY PATCH');
  assert.equal(e.params.cutoff, 0.42);
  assert.equal(e.params.chorus, 'ii');

  // Returned data must not alias the stored slot.
  e.params.cutoff = 0.99;
  assert.equal(s.read(3, 5).params.cutoff, 0.42);

  // Out-of-range values are clamped on write.
  s.write(3, 6, { ...DEFAULT_PARAMS, cutoff: 5, lfoRate: -10, transpose: 99 });
  const c = s.read(3, 6).params;
  assert.equal(c.cutoff, 1);
  assert.equal(c.lfoRate, 0.1);
  assert.equal(c.transpose, 24);

  // Invalid enum falls back to the default.
  s.write(3, 7, { ...DEFAULT_PARAMS, chorus: 'bogus' });
  assert.equal(s.read(3, 7).params.chorus, DEFAULT_PARAMS.chorus);
});

test('verify reports match and exact differences', () => {
  const s = new PatchStore();
  const p = s.read(0, 0).params;
  const ok = s.verify(0, 0, p);
  assert.equal(ok.match, true);
  assert.deepEqual(ok.diffs, []);

  const changed = { ...p, cutoff: p.cutoff + 0.2, chorus: 'ii' };
  const bad = s.verify(0, 0, changed);
  assert.equal(bad.match, false);
  assert.ok(bad.diffs.includes('cutoff'));
  assert.ok(bad.diffs.includes('chorus'));

  const empty = s.verify(7, 7, p);
  assert.equal(empty.match, false);
  assert.equal(empty.empty, true);
});

test('save/load persists all 64 slots', () => {
  const storage = new FakeStorage();
  const a = new PatchStore({ storage, withFactory: true });
  a.write(6, 3, { ...DEFAULT_PARAMS, cutoff: 0.77 }, 'PERSIST');
  assert.ok(a.save());

  const b = new PatchStore({ storage, withFactory: true });
  assert.equal(b.read(6, 3).name, 'PERSIST');
  assert.equal(b.read(6, 3).params.cutoff, 0.77);
  assert.equal(b.read(0, 1).name, FACTORY_PRESETS[1].name);
});

test('corrupt storage falls back to factory patches', () => {
  const storage = new FakeStorage();
  storage.setItem('juno106.patches.v1', '{not json');
  const s = new PatchStore({ storage });
  assert.equal(s.read(0, 0).name, FACTORY_PRESETS[0].name);
});

test('PatchManager: manual mode, select, write, verify', () => {
  const store = new PatchStore();
  const pm = new PatchManager(store);
  assert.equal(pm.manual, true);

  const loaded = pm.select(0, 1);
  assert.equal(pm.manual, false);
  assert.equal(pm.label, 'A2');
  assert.ok(loaded);

  const edited = { ...loaded, cutoff: 0.9 };
  const v1 = pm.verify(edited);
  assert.equal(v1.match, false);

  pm.write(edited, 'EDIT');
  assert.equal(pm.manual, false);
  assert.equal(pm.verify(edited).match, true);
  assert.equal(store.read(0, 1).name, 'EDIT');

  pm.enterManual();
  assert.equal(pm.manual, true);
  assert.equal(pm.loaded, null);
});

test('PatchManager.isDirty tracks panel changes', () => {
  const store = new PatchStore();
  const pm = new PatchManager(store);
  const p = pm.select(0, 2);
  assert.equal(pm.isDirty(p), false);
  assert.equal(pm.isDirty({ ...p, resonance: 0.99 }), true);
});

test('sanitizeParams fills missing fields and ignores unknown ones', () => {
  const p = sanitizeParams({ cutoff: 0.3, bogus: 1 });
  assert.equal(p.cutoff, 0.3);
  assert.equal(p.bogus, undefined);
  assert.equal(p.waveSaw, DEFAULT_PARAMS.waveSaw);
});
