import { DEFAULT_PARAMS, PARAM_META, sanitizeParams } from './params.js';
import { FACTORY_PRESETS } from './presets.js';

export const BANKS = 8;
export const PATCHES_PER_BANK = 8;
export const PATCH_COUNT = BANKS * PATCHES_PER_BANK;
export const STORAGE_KEY = 'juno106.patches.v1';

function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

function inRange(bank, patch) {
  return Number.isInteger(bank) && Number.isInteger(patch)
    && bank >= 0 && bank < BANKS && patch >= 0 && patch < PATCHES_PER_BANK;
}

function slotName(bank, patch) {
  return `${String.fromCharCode(65 + bank)}${patch + 1}`;
}

/**
 * 8 banks x 8 patches, with Write / Read / Verify and localStorage persistence.
 * Every read and write is sanitized against the current parameter schema, so
 * patches stay compatible across versions.
 */
export class PatchStore {
  constructor({ storage = null, key = STORAGE_KEY, withFactory = true } = {}) {
    this.storage = storage;
    this.key = key;
    this.slots = new Array(PATCH_COUNT).fill(null);
    if (withFactory) this.loadFactory();
    if (storage) this.load();
  }

  loadFactory() {
    this.slots.fill(null);
    FACTORY_PRESETS.forEach((preset, i) => {
      if (i >= PATCH_COUNT) return;
      this.slots[i] = {
        name: preset.name,
        params: sanitizeParams(preset.params),
        updated: 0,
      };
    });
  }

  index(bank, patch) {
    return bank * PATCHES_PER_BANK + patch;
  }

  read(bank, patch) {
    if (!inRange(bank, patch)) return null;
    const e = this.slots[this.index(bank, patch)];
    if (!e) return null;
    return { name: e.name, params: sanitizeParams(e.params), updated: e.updated || 0 };
  }

  write(bank, patch, params, name = 'USER PATCH') {
    if (!inRange(bank, patch)) throw new RangeError(`Invalid patch location ${bank}/${patch}`);
    const entry = {
      name: String(name || 'USER PATCH').slice(0, 16).toUpperCase(),
      params: sanitizeParams(params),
      updated: Date.now(),
    };
    this.slots[this.index(bank, patch)] = entry;
    return clone(entry);
  }

  clear(bank, patch) {
    if (!inRange(bank, patch)) return false;
    this.slots[this.index(bank, patch)] = null;
    return true;
  }

  verify(bank, patch, params) {
    const e = this.read(bank, patch);
    if (!e) return { match: false, diffs: ['empty'], empty: true };
    const clean = sanitizeParams(params);
    const diffs = [];
    for (const key of Object.keys(PARAM_META)) {
      const a = e.params[key];
      const b = clean[key];
      if (typeof a === 'number' && typeof b === 'number') {
        if (Math.abs(a - b) > 1e-6 * Math.max(1, Math.abs(a))) diffs.push(key);
      } else if (a !== b) {
        diffs.push(key);
      }
    }
    return { match: diffs.length === 0, diffs };
  }

  label(bank, patch) {
    return slotName(bank, patch);
  }

  save() {
    if (!this.storage) return false;
    const payload = {
      version: 1,
      savedAt: Date.now(),
      slots: this.slots,
    };
    this.storage.setItem(this.key, JSON.stringify(payload));
    return true;
  }

  load() {
    if (!this.storage) return false;
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.slots)) return false;
      for (let i = 0; i < PATCH_COUNT; i++) {
        const e = data.slots[i];
        if (e && typeof e === 'object' && e.params) {
          this.slots[i] = {
            name: String(e.name || 'PATCH').slice(0, 16),
            params: sanitizeParams(e.params),
            updated: Number(e.updated) || 0,
          };
        } else {
          this.slots[i] = null;
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  toJSON() {
    return { version: 1, slots: clone(this.slots) };
  }

  fromJSON(data) {
    if (!data || !Array.isArray(data.slots)) return false;
    for (let i = 0; i < PATCH_COUNT; i++) {
      const e = data.slots[i];
      this.slots[i] = e && e.params
        ? { name: String(e.name || 'PATCH'), params: sanitizeParams(e.params), updated: 0 }
        : null;
    }
    return true;
  }
}

/**
 * High-level patch selection with Manual mode, Write and Verify.
 */
export class PatchManager {
  constructor(store) {
    this.store = store;
    this.bank = 0;
    this.patch = 0;
    this.manual = true;
    this.loaded = null;
  }

  get label() {
    return this.store.label(this.bank, this.patch);
  }

  select(bank, patch) {
    this.bank = bank;
    this.patch = patch;
    const e = this.store.read(bank, patch);
    if (!e) {
      this.manual = false;
      this.loaded = null;
      return null;
    }
    this.manual = false;
    this.loaded = clone(e.params);
    return clone(e.params);
  }

  enterManual() {
    this.manual = true;
    this.loaded = null;
  }

  write(params, name) {
    const e = this.store.write(this.bank, this.patch, params, name);
    this.manual = false;
    this.loaded = clone(e.params);
    return e;
  }

  verify(params) {
    return this.store.verify(this.bank, this.patch, params);
  }

  isDirty(params) {
    if (!this.loaded) return true;
    return !this.store.verify(this.bank, this.patch, params).match;
  }

  save() {
    return this.store.save();
  }

  load() {
    return this.store.load();
  }
}

export { DEFAULT_PARAMS };
