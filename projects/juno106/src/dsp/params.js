import { clamp } from './util.js';

/**
 * Every synth parameter, its range and its panel metadata.
 * Values are stored in musical units (Hz, seconds, semitones, 0..1).
 */
export const PARAM_META = {
  // ---- LFO ----------------------------------------------------------------
  lfoRate: { def: 0.35, min: 0.1, max: 30, curve: 'log', label: 'RATE', unit: 'Hz', group: 'LFO' },
  lfoDelay: { def: 0, min: 0, max: 3, curve: 'lin', label: 'DELAY', unit: 's', group: 'LFO' },
  lfoTrig: { def: 0, min: 0, max: 1, curve: 'lin', label: 'TRIG', unit: '%', group: 'LFO' },

  // ---- DCO ----------------------------------------------------------------
  dcoRange: { def: 1, min: 0, max: 2, curve: 'int', label: 'RANGE', group: 'DCO' },
  dcoLfo: { def: 0.12, min: 0, max: 1, curve: 'lin', label: 'LFO', unit: '%', group: 'DCO' },
  pwm: { def: 0.4, min: 0, max: 1, curve: 'lin', label: 'PWM', unit: '%', group: 'DCO' },
  pwmMode: { def: 'lfo', values: ['lfo', 'manual'], label: 'PWM MODE', group: 'DCO', type: 'enum' },
  waveSaw: { def: 1, min: 0, max: 1, curve: 'int', label: 'SAW', group: 'DCO' },
  wavePulse: { def: 0, min: 0, max: 1, curve: 'int', label: 'PULSE', group: 'DCO' },
  subLevel: { def: 0.25, min: 0, max: 1, curve: 'lin', label: 'SUB', unit: '%', group: 'DCO' },
  noiseLevel: { def: 0, min: 0, max: 1, curve: 'lin', label: 'NOISE', unit: '%', group: 'DCO' },

  // ---- HPF ----------------------------------------------------------------
  hpf: { def: 0, min: 0, max: 3, curve: 'int', label: 'HPF', group: 'HPF' },

  // ---- VCF ----------------------------------------------------------------
  cutoff: { def: 0.62, min: 0, max: 1, curve: 'lin', label: 'FREQ', unit: '%', group: 'VCF' },
  resonance: { def: 0.2, min: 0, max: 1, curve: 'lin', label: 'RES', unit: '%', group: 'VCF' },
  envAmount: { def: 0.45, min: 0, max: 1, curve: 'lin', label: 'ENV', unit: '%', group: 'VCF' },
  polarity: { def: 'normal', values: ['normal', 'inverse'], label: 'POLARITY', group: 'VCF', type: 'enum' },
  keyFollow: { def: 0.5, min: 0, max: 1, curve: 'lin', label: 'KYBD', unit: '%', group: 'VCF' },
  velSens: { def: 0, min: 0, max: 1, curve: 'lin', label: 'VEL', unit: '%', group: 'VCF' },
  lfoToVcf: { def: 0, min: 0, max: 1, curve: 'lin', label: 'LFO', unit: '%', group: 'VCF' },

  // ---- VCA ----------------------------------------------------------------
  vcaMode: { def: 'env', values: ['env', 'gate'], label: 'VCA MODE', group: 'VCA', type: 'enum' },

  // ---- ENV ----------------------------------------------------------------
  attack: { def: 0.005, min: 0.0015, max: 3, curve: 'log', label: 'A', unit: 's', group: 'ENV' },
  decay: { def: 0.6, min: 0.0015, max: 12, curve: 'log', label: 'D', unit: 's', group: 'ENV' },
  sustain: { def: 0.75, min: 0, max: 1, curve: 'lin', label: 'S', unit: '%', group: 'ENV' },
  release: { def: 0.35, min: 0.0015, max: 12, curve: 'log', label: 'R', unit: 's', group: 'ENV' },

  // ---- Chorus -------------------------------------------------------------
  chorus: { def: 'i', values: ['off', 'i', 'ii'], label: 'CHORUS', group: 'CHORUS', type: 'enum' },

  // ---- Global / performance ----------------------------------------------
  volume: { def: 0.8, min: 0, max: 1, curve: 'lin', label: 'VOLUME', unit: '%', group: 'PERFORM' },
  masterTune: { def: 0, min: -50, max: 50, curve: 'lin', label: 'TUNE', unit: 'ct', group: 'PERFORM' },
  transpose: { def: 0, min: -24, max: 24, curve: 'int', label: 'TRANSPOSE', unit: 'st', group: 'PERFORM' },
  porta: { def: 0, min: 0, max: 3, curve: 'lin', label: 'PORTA', unit: 's', group: 'PERFORM' },
  bendDco: { def: 0.2, min: 0, max: 1, curve: 'lin', label: 'BEND DCO', unit: '%', group: 'PERFORM' },
  bendVcf: { def: 0.2, min: 0, max: 1, curve: 'lin', label: 'BEND VCF', unit: '%', group: 'PERFORM' },
  modDepth: { def: 0.4, min: 0, max: 1, curve: 'lin', label: 'MOD', unit: '%', group: 'PERFORM' },
};

export const DEFAULT_PARAMS = Object.freeze(
  Object.fromEntries(Object.entries(PARAM_META).map(([k, m]) => [k, m.def])),
);

export function sanitizeParams(input = {}, base = DEFAULT_PARAMS) {
  const out = {};
  for (const [key, meta] of Object.entries(PARAM_META)) {
    const raw = input[key] !== undefined ? input[key] : base[key] !== undefined ? base[key] : meta.def;
    if (meta.type === 'enum') {
      out[key] = meta.values.includes(raw) ? raw : meta.def;
    } else if (meta.curve === 'int') {
      const n = Number(raw);
      out[key] = clamp(Number.isFinite(n) ? Math.round(n) : meta.def, meta.min, meta.max);
    } else {
      const n = Number(raw);
      out[key] = clamp(Number.isFinite(n) ? n : meta.def, meta.min, meta.max);
    }
  }
  return out;
}

export function cloneParams(p) {
  return { ...p };
}

// ---- UI <-> parameter conversion -----------------------------------------

export function paramToNorm(key, value) {
  const m = PARAM_META[key];
  if (!m || m.type === 'enum') return 0;
  const v = clamp(value, m.min, m.max);
  if (m.curve === 'log') return Math.log(v / m.min) / Math.log(m.max / m.min);
  return (v - m.min) / (m.max - m.min);
}

export function normToParam(key, norm) {
  const m = PARAM_META[key];
  if (!m || m.type === 'enum') return m ? m.def : 0;
  const n = clamp(norm, 0, 1);
  if (m.curve === 'log') return m.min * Math.pow(m.max / m.min, n);
  const v = m.min + n * (m.max - m.min);
  return m.curve === 'int' ? Math.round(v) : v;
}

export function rateFromKnob(k) {
  return 0.1 * Math.pow(300, clamp(k, 0, 1));
}

export function knobFromRate(hz) {
  return Math.log(clamp(hz, 0.1, 30) / 0.1) / Math.log(300);
}

export function cutoffHzFromKnob(k) {
  return 20 * Math.pow(2, clamp(k, 0, 1) * 10);
}

// ---- display helpers ------------------------------------------------------

export function formatTime(sec) {
  if (sec < 0.001) return `${(sec * 1000).toFixed(2)} ms`;
  if (sec < 1) return `${(sec * 1000).toFixed(0)} ms`;
  return `${sec.toFixed(2)} s`;
}

export function formatParam(key, value) {
  const m = PARAM_META[key];
  if (!m) return String(value);
  if (m.type === 'enum') {
    if (key === 'chorus') return value === 'off' ? 'OFF' : value.toUpperCase();
    return String(value).toUpperCase();
  }
  if (key === 'dcoRange') return ["16'", "8'", "4'"][clamp(Math.round(value), 0, 2)];
  if (key === 'hpf') return ['OFF', '1', '2', '3'][clamp(Math.round(value), 0, 3)];
  if (key === 'lfoRate') return `${value < 1 ? value.toFixed(2) : value.toFixed(1)} Hz`;
  if (key === 'attack' || key === 'decay' || key === 'release' || key === 'lfoDelay' || key === 'porta') {
    return formatTime(value);
  }
  if (key === 'cutoff') return `${cutoffHzFromKnob(value).toFixed(0)} Hz`;
  if (key === 'masterTune') return `${value > 0 ? '+' : ''}${value.toFixed(0)} ct`;
  if (key === 'transpose') return `${value > 0 ? '+' : ''}${value} st`;
  if (m.unit === '%') return `${Math.round(value * 100)}%`;
  if (m.unit) return `${value.toFixed(2)} ${m.unit}`;
  return String(value);
}
