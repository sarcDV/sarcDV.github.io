import { DEFAULT_PARAMS } from './params.js';

const P = (name, over) => ({ name, params: { ...DEFAULT_PARAMS, ...over } });

/** 16 factory patches, enough to fill banks A and B. */
export const FACTORY_PRESETS = [
  P('INIT PATCH', {}),
  P('JUNO BRASS', {
    waveSaw: 1, wavePulse: 0, subLevel: 0.3,
    attack: 0.035, decay: 0.7, sustain: 0.6, release: 0.35,
    cutoff: 0.52, resonance: 0.28, envAmount: 0.58, keyFollow: 0.35,
    chorus: 'i', volume: 0.75,
  }),
  P('STRING MACHINE', {
    waveSaw: 1, wavePulse: 1, pwm: 0.55, pwmMode: 'lfo', lfoRate: 0.55,
    subLevel: 0.2, attack: 0.45, decay: 1.2, sustain: 0.85, release: 1.4,
    cutoff: 0.58, resonance: 0.15, envAmount: 0.25, keyFollow: 0.5,
    chorus: 'ii', volume: 0.7,
  }),
  P('CHORUS PAD', {
    waveSaw: 1, wavePulse: 1, pwm: 0.6, lfoRate: 0.4, subLevel: 0.35,
    attack: 1.1, decay: 2.0, sustain: 0.9, release: 2.6,
    cutoff: 0.55, resonance: 0.2, envAmount: 0.2, keyFollow: 0.4,
    chorus: 'ii', volume: 0.7,
  }),
  P('FAT SUB BASS', {
    dcoRange: 0, waveSaw: 1, wavePulse: 0, subLevel: 0.85,
    attack: 0.004, decay: 0.5, sustain: 0.8, release: 0.12,
    cutoff: 0.33, resonance: 0.2, envAmount: 0.35, keyFollow: 0.3,
    chorus: 'off', volume: 0.85,
  }),
  P('ACID SQUELCH', {
    waveSaw: 0, wavePulse: 1, pwm: 0.3, pwmMode: 'manual',
    attack: 0.002, decay: 0.28, sustain: 0.08, release: 0.12,
    cutoff: 0.24, resonance: 0.82, envAmount: 0.85, keyFollow: 0.6,
    chorus: 'off', volume: 0.8,
  }),
  P('PWM LEAD', {
    waveSaw: 0, wavePulse: 1, pwm: 0.72, pwmMode: 'lfo', lfoRate: 0.65,
    attack: 0.01, decay: 0.4, sustain: 0.75, release: 0.25,
    cutoff: 0.66, resonance: 0.25, envAmount: 0.3, keyFollow: 0.5,
    chorus: 'i', volume: 0.75,
  }),
  P('SOFT KEYS', {
    waveSaw: 1, wavePulse: 0, subLevel: 0.2,
    attack: 0.008, decay: 0.8, sustain: 0.35, release: 0.5,
    cutoff: 0.7, resonance: 0.15, envAmount: 0.4, keyFollow: 0.45,
    chorus: 'i', volume: 0.75,
  }),
  P('GLASS BELL', {
    waveSaw: 0, wavePulse: 1, pwm: 0.15, pwmMode: 'manual', subLevel: 0.1,
    attack: 0.0015, decay: 0.9, sustain: 0, release: 0.8,
    cutoff: 0.84, resonance: 0.35, envAmount: 0.5, keyFollow: 0.8,
    chorus: 'ii', volume: 0.65,
  }),
  P('SPACE SWEEP', {
    waveSaw: 1, wavePulse: 1, pwm: 0.5, lfoRate: 0.22, lfoToVcf: 0.65,
    attack: 1.4, decay: 3.0, sustain: 0.8, release: 3.0,
    cutoff: 0.4, resonance: 0.45, envAmount: 0.3, keyFollow: 0.3,
    chorus: 'ii', volume: 0.65,
  }),
  P('FUNK PLUCK', {
    waveSaw: 1, wavePulse: 0, subLevel: 0.25,
    attack: 0.002, decay: 0.18, sustain: 0, release: 0.1,
    cutoff: 0.4, resonance: 0.55, envAmount: 0.75, keyFollow: 0.55,
    chorus: 'off', volume: 0.8,
  }),
  P('OCTAVE STAB', {
    dcoRange: 2, waveSaw: 1, wavePulse: 1, pwm: 0.25, subLevel: 0.5,
    attack: 0.003, decay: 0.35, sustain: 0.15, release: 0.2,
    cutoff: 0.6, resonance: 0.3, envAmount: 0.5, keyFollow: 0.5,
    chorus: 'i', volume: 0.7,
  }),
  P('WARM STRINGS', {
    waveSaw: 1, wavePulse: 1, pwm: 0.4, lfoRate: 0.35,
    attack: 0.3, decay: 1.5, sustain: 0.9, release: 1.8,
    cutoff: 0.5, resonance: 0.18, envAmount: 0.22, keyFollow: 0.5,
    chorus: 'ii', volume: 0.72,
  }),
  P('BASS PLUCK', {
    dcoRange: 0, waveSaw: 1, wavePulse: 0, subLevel: 0.6,
    attack: 0.002, decay: 0.3, sustain: 0.05, release: 0.15,
    cutoff: 0.3, resonance: 0.35, envAmount: 0.55, keyFollow: 0.4,
    chorus: 'off', volume: 0.85,
  }),
  P('FILTER DRONE', {
    waveSaw: 1, wavePulse: 0, subLevel: 0.4,
    attack: 2.0, decay: 4.0, sustain: 0.9, release: 6.0,
    cutoff: 0.38, resonance: 0.95, envAmount: 0.15, keyFollow: 0.2,
    lfoRate: 0.15, lfoToVcf: 0.5, chorus: 'ii', volume: 0.6,
  }),
  P('BRASS STAB', {
    waveSaw: 1, wavePulse: 1, pwm: 0.3, subLevel: 0.25,
    attack: 0.004, decay: 0.28, sustain: 0.25, release: 0.2,
    cutoff: 0.55, resonance: 0.3, envAmount: 0.85, keyFollow: 0.4,
    chorus: 'i', volume: 0.78,
  }),
];
