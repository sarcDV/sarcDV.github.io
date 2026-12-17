import { AudioEngine } from '../audio/engine.js';
import { MidiBridge } from './midi.js';
import { makeFader, makeKnob, makeSwitch, makeToggle, makeLever, h } from './controls.js';
import { createKeyboard } from './keyboard.js';
import {
  DEFAULT_PARAMS, PARAM_META, sanitizeParams,
  paramToNorm, normToParam, formatParam,
} from '../dsp/params.js';
import { PatchStore, PatchManager } from '../dsp/patchStore.js';
import { parseMidiMessage, channelMatches, ccToNorm, MIDI_CC } from '../midi.js';

const $ = (id) => document.getElementById(id);
const audio = new AudioEngine();

let params = { ...DEFAULT_PARAMS };
let dirty = false;
let viewBank = 0;
let midiChannel = 0;
let sustainOn = false;
const sustained = new Set();
const registry = new Map();

// ------------------------------------------------------------------ storage
let storage = null;
try { storage = window.localStorage; } catch { /* private mode */ }
const store = new PatchStore({ storage });
const manager = new PatchManager(store);

const COLOR = {
  LFO: '#58a6d8',
  DCO: '#ff8a3d',
  VCF: '#ffb648',
  ENV: '#7bd389',
  PERF: '#ded9c8',
};

// ------------------------------------------------------------------ helpers
function stack(parent) {
  const d = h('div', 'stack');
  parent.appendChild(d);
  return d;
}

function addFader(parent, key, color) {
  const meta = PARAM_META[key];
  const f = makeFader({
    label: meta.label,
    value: paramToNorm(key, params[key]),
    defaultNorm: paramToNorm(key, meta.def),
    color,
    format: (n) => formatParam(key, normToParam(key, n)),
    param: key,
  });
  f.setOnChange((n) => setParam(key, normToParam(key, n)));
  parent.appendChild(f.el);
  registry.set(key, { el: f.el, setValue: (v) => f.setNorm(paramToNorm(key, v), false) });
  return f;
}

function addKnob(parent, key, color) {
  const meta = PARAM_META[key];
  const k = makeKnob({
    label: meta.label,
    value: paramToNorm(key, params[key]),
    defaultNorm: paramToNorm(key, meta.def),
    color,
    format: (n) => formatParam(key, normToParam(key, n)),
    param: key,
  });
  k.setOnChange((n) => setParam(key, normToParam(key, n)));
  parent.appendChild(k.el);
  registry.set(key, { el: k.el, setValue: (v) => k.setNorm(paramToNorm(key, v), false) });
  return k;
}

function addSwitch(parent, key, options, opts = {}) {
  const sw = makeSwitch({
    label: opts.label !== undefined ? opts.label : PARAM_META[key].label,
    options,
    value: params[key],
    columns: opts.columns ?? options.length,
    param: key,
  });
  sw.setOnChange((v) => setParam(key, v));
  parent.appendChild(sw.el);
  registry.set(key, { el: sw.el, setValue: (v) => sw.set(v) });
  return sw;
}

function addToggle(parent, key) {
  const t = makeToggle({
    label: key === 'waveSaw' ? 'SAW' : 'PULSE',
    value: params[key],
    param: key,
  });
  t.setOnChange((v) => setParam(key, v));
  parent.appendChild(t.el);
  registry.set(key, { el: t.el, setValue: (v) => t.set(v) });
  return t;
}

// ------------------------------------------------------------------ sections
const lfoRow = $('lfo-controls');
addFader(lfoRow, 'lfoRate', COLOR.LFO);
addFader(lfoRow, 'lfoDelay', COLOR.LFO);
addFader(lfoRow, 'lfoTrig', COLOR.LFO);

const dcoRow = $('dco-controls');
const rangeStack = stack(dcoRow);
addSwitch(rangeStack, 'dcoRange', [
  { value: 0, label: "16'" },
  { value: 1, label: "8'" },
  { value: 2, label: "4'" },
], { label: 'RANGE', columns: 1 });

addFader(dcoRow, 'dcoLfo', COLOR.DCO);

const pwmStack = stack(dcoRow);
addFader(pwmStack, 'pwm', COLOR.DCO);
addSwitch(pwmStack, 'pwmMode', [
  { value: 'lfo', label: 'LFO' },
  { value: 'manual', label: 'MAN' },
], { label: 'PWM MODE', columns: 2 });

const waveStack = stack(dcoRow);
addToggle(waveStack, 'waveSaw');
addToggle(waveStack, 'wavePulse');

addFader(dcoRow, 'subLevel', COLOR.DCO);
addFader(dcoRow, 'noiseLevel', COLOR.DCO);

addSwitch($('hpf-controls'), 'hpf', [
  { value: 0, label: 'OFF' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
], { label: '', columns: 2 });

const vcfRow = $('vcf-controls');
addFader(vcfRow, 'cutoff', COLOR.VCF);
addFader(vcfRow, 'resonance', COLOR.VCF);
addFader(vcfRow, 'envAmount', COLOR.VCF);
addFader(vcfRow, 'keyFollow', COLOR.VCF);
addFader(vcfRow, 'lfoToVcf', COLOR.VCF);
addFader(vcfRow, 'velSens', COLOR.VCF);
const polStack = stack(vcfRow);
addSwitch(polStack, 'polarity', [
  { value: 'normal', label: 'NORM' },
  { value: 'inverse', label: 'INV' },
], { label: 'POLARITY', columns: 1 });

addSwitch($('vca-controls'), 'vcaMode', [
  { value: 'env', label: 'ENV' },
  { value: 'gate', label: 'GATE' },
], { label: 'MODE', columns: 1 });

const envRow = $('env-controls');
addFader(envRow, 'attack', COLOR.ENV);
addFader(envRow, 'decay', COLOR.ENV);
addFader(envRow, 'sustain', COLOR.ENV);
addFader(envRow, 'release', COLOR.ENV);

addSwitch($('chorus-controls'), 'chorus', [
  { value: 'off', label: 'OFF' },
  { value: 'i', label: 'I' },
  { value: 'ii', label: 'II' },
], { label: 'MODE', columns: 1 });

const perfRow = $('perform-controls');
addFader(perfRow, 'porta', COLOR.PERF);
addKnob(perfRow, 'bendDco', COLOR.PERF);
addKnob(perfRow, 'bendVcf', COLOR.PERF);
addKnob(perfRow, 'modDepth', COLOR.PERF);
addKnob(perfRow, 'masterTune', COLOR.PERF);
addFader(perfRow, 'volume', COLOR.PERF);
const transposeStack = stack(perfRow);
addSwitch(transposeStack, 'transpose', [
  { value: -12, label: '-12' },
  { value: 0, label: '0' },
  { value: 12, label: '+12' },
], { label: 'TRANSPOSE', columns: 1 });

// ------------------------------------------------------------------ levers
const bendLever = makeLever({
  label: 'BEND',
  spring: true,
  bipolar: true,
  onChange: (v) => audio.setBend(v),
});
const modLever = makeLever({
  label: 'MOD',
  spring: false,
  bipolar: false,
  onChange: (v) => audio.setModWheel(v),
});
$('levers').append(bendLever.el, modLever.el);

// ------------------------------------------------------------------ keyboard
const keyboard = createKeyboard($('keyboard'), {
  first: 36,
  last: 84,
  onNoteOn: (note, velocity) => {
    ensureAudio();
    sustained.delete(note);
    audio.noteOn(note, velocity);
    sendMidiNote(note, Math.round(velocity * 127), true);
  },
  onNoteOff: (note) => {
    if (sustainOn) sustained.add(note);
    else audio.noteOff(note);
    sendMidiNote(note, 0, false);
  },
});

// ------------------------------------------------------------------ params
function setParam(key, value, opts = {}) {
  params[key] = value;
  audio.setParams({ [key]: value });
  if (opts.sync) registry.get(key)?.setValue(value);
  if (opts.midi !== false) queueCC(key, value);
  if (!manager.manual) {
    dirty = true;
    refreshMemoryDisplay();
  }
}

function applyParams(p) {
  params = sanitizeParams(p);
  audio.setParams(params);
  for (const [key, ctrl] of registry) ctrl.setValue(params[key]);
  dirty = false;
}

// ------------------------------------------------------------------ audio
let audioPromise = null;

async function ensureAudio() {
  if (audio.ready) {
    audio.resume();
    return;
  }
  if (audioPromise) return audioPromise;

  audioPromise = audio.start(params)
    .then(() => {
      $('audio-led').classList.add('on');
      $('audio-status').textContent = `AUDIO: ${(audio.sampleRate / 1000).toFixed(1)} kHz`;
    })
    .catch((err) => {
      $('audio-status').textContent = window.isSecureContext
        ? 'AUDIO: ERROR'
        : 'AUDIO: NEEDS HTTPS / LOCALHOST';
      console.error('[juno-106] audio start failed', err);
    })
    .finally(() => { audioPromise = null; });

  return audioPromise;
}

audio.onMeter = (m) => {
  $('meter-bar').style.width = `${Math.min(100, m.rms * 260).toFixed(1)}%`;
};

document.addEventListener('pointerdown', () => ensureAudio(), { capture: true });
document.addEventListener('keydown', () => ensureAudio(), { capture: true });

$('panic-btn').addEventListener('click', () => {
  audio.panic();
  keyboard.releaseAll();
  sustained.clear();
  bendLever.setValue(0);
});

// ------------------------------------------------------------------ memory UI
function memoryStatus(text) {
  $('memory-status').textContent = text;
}

function refreshMemoryDisplay() {
  const entry = store.read(manager.bank, manager.patch);
  $('patch-id').textContent = manager.manual ? 'MAN' : manager.label;
  $('patch-name').textContent = manager.manual
    ? 'MANUAL PANEL'
    : entry ? entry.name : 'EMPTY';
  $('patch-mode').textContent = manager.manual
    ? 'MANUAL'
    : dirty ? 'EDITED' : entry ? 'PATCH' : 'EMPTY';
}

function renderMemory() {
  const banks = $('bank-row');
  banks.innerHTML = '';
  for (let b = 0; b < 8; b++) {
    const btn = h('button', 'bank-btn', String.fromCharCode(65 + b));
    btn.type = 'button';
    if (b === viewBank) btn.classList.add('on');
    btn.addEventListener('click', () => { viewBank = b; renderMemory(); });
    banks.appendChild(btn);
  }

  const patches = $('patch-row');
  patches.innerHTML = '';
  for (let p = 0; p < 8; p++) {
    const btn = h('button', 'patch-btn', String(p + 1));
    btn.type = 'button';
    if (store.read(viewBank, p)) btn.classList.add('populated');
    if (!manager.manual && manager.bank === viewBank && manager.patch === p) btn.classList.add('on');
    btn.addEventListener('click', () => selectSlot(viewBank, p));
    patches.appendChild(btn);
  }
  refreshMemoryDisplay();
}

function selectSlot(bank, patch) {
  viewBank = bank;
  const loaded = manager.select(bank, patch);
  if (loaded) {
    applyParams(loaded);
    memoryStatus(`LOADED ${manager.label}`);
  } else {
    dirty = false;
    memoryStatus(`SLOT ${store.label(bank, patch)} IS EMPTY — WRITE TO STORE`);
  }
  renderMemory();
}

$('btn-write').addEventListener('click', () => {
  const entry = store.read(manager.bank, manager.patch);
  const name = window.prompt('Patch name (max 16 characters)', entry ? entry.name : 'USER PATCH');
  if (name === null) return;
  manager.write(params, name);
  store.save();
  dirty = false;
  renderMemory();
  memoryStatus(`WRITTEN TO ${manager.label}`);
});

$('btn-verify').addEventListener('click', () => {
  const v = manager.verify(params);
  if (v.match) memoryStatus(`VERIFY ${manager.label}: MATCH`);
  else if (v.empty) memoryStatus(`VERIFY ${manager.label}: EMPTY`);
  else memoryStatus(`VERIFY ${manager.label}: DIFF (${v.diffs.slice(0, 4).join(', ')})`);
});

$('btn-save').addEventListener('click', () => {
  const ok = manager.save();
  memoryStatus(ok ? 'ALL 64 PATCHES SAVED TO LOCAL STORAGE' : 'NO STORAGE AVAILABLE');
});

$('btn-manual').addEventListener('click', () => {
  manager.enterManual();
  dirty = false;
  renderMemory();
  memoryStatus('MANUAL MODE');
});

// ------------------------------------------------------------------ MIDI
const midi = new MidiBridge({
  onMessage: handleMidiRaw,
  onStatus: (s) => { $('midi-status-text').textContent = s; },
  onDevices: (ins, outs) => fillDevices(ins, outs),
});

function fillDevices(ins, outs) {
  const inSel = $('midi-input');
  const outSel = $('midi-output');
  inSel.innerHTML = '';
  outSel.innerHTML = '';
  for (const i of ins) {
    const o = document.createElement('option');
    o.value = i.id;
    o.textContent = i.name || 'INPUT';
    inSel.appendChild(o);
  }
  for (const o of outs) {
    const opt = document.createElement('option');
    opt.value = o.id;
    opt.textContent = o.name || 'OUTPUT';
    outSel.appendChild(opt);
  }
  if (!ins.length) {
    const o = document.createElement('option');
    o.textContent = 'NO INPUT';
    inSel.appendChild(o);
  }
  if (!outs.length) {
    const o = document.createElement('option');
    o.textContent = 'NO OUTPUT';
    outSel.appendChild(o);
  }
  if (ins.length) midi.selectInput(inSel.value);
  if (outs.length) midi.selectOutput(outSel.value);
}

const channelSel = $('midi-channel');
for (let i = 0; i <= 16; i++) {
  const o = document.createElement('option');
  o.value = String(i);
  o.textContent = i === 0 ? 'OMNI' : String(i);
  channelSel.appendChild(o);
}
channelSel.value = '0';
channelSel.addEventListener('change', () => { midiChannel = Number(channelSel.value); });

$('midi-enable').addEventListener('click', async () => {
  const ok = await midi.enable();
  $('midi-led').classList.toggle('on', ok);
  $('midi-status').textContent = ok ? 'MIDI: READY' : 'MIDI: OFF';
  $('midi-status-text').textContent = ok ? 'MIDI READY' : 'MIDI NOT AVAILABLE';
  if (ok) fillDevices(midi.inputs, midi.outputs);
});

$('midi-input').addEventListener('change', (e) => midi.selectInput(e.target.value));
$('midi-output').addEventListener('change', (e) => midi.selectOutput(e.target.value));

function wireToggle(id, prop) {
  const btn = $(id);
  btn.addEventListener('click', () => {
    midi[prop] = !midi[prop];
    btn.classList.toggle('on', midi[prop]);
  });
}
wireToggle('midi-out', 'outEnabled');
wireToggle('midi-thru', 'thruEnabled');

function handleMidiRaw(raw) {
  const msg = parseMidiMessage(raw);
  if (!msg) return;
  midi.thru(raw);
  if (msg.channel !== undefined && !channelMatches(msg.channel, midiChannel)) return;

  switch (msg.type) {
    case 'noteOn':
      keyboard.setActive(msg.note, true);
      sustained.delete(msg.note);
      audio.noteOn(msg.note, msg.velocity);
      break;
    case 'noteOff':
      keyboard.setActive(msg.note, false);
      if (sustainOn) sustained.add(msg.note);
      else audio.noteOff(msg.note);
      break;
    case 'pitchBend':
      audio.setBend(msg.value);
      bendLever.setFromExternal(msg.value);
      break;
    case 'channelPressure':
      audio.setModWheel(msg.value);
      modLever.setFromExternal(msg.value);
      break;
    case 'cc':
      handleCC(msg.controller, msg.value);
      break;
    case 'programChange':
      selectSlot(Math.floor(msg.program / 8), msg.program % 8);
      break;
    default:
      break;
  }
}

function handleCC(cc, value) {
  const n = ccToNorm(value);
  switch (cc) {
    case MIDI_CC.MOD:
      audio.setModWheel(n);
      modLever.setFromExternal(n);
      break;
    case MIDI_CC.VOLUME:
      setParam('volume', n, { sync: true, midi: false });
      break;
    case MIDI_CC.CUTOFF:
      setParam('cutoff', n, { sync: true, midi: false });
      break;
    case MIDI_CC.RESONANCE:
      setParam('resonance', n, { sync: true, midi: false });
      break;
    case MIDI_CC.ATTACK:
      setParam('attack', normToParam('attack', n), { sync: true, midi: false });
      break;
    case MIDI_CC.DECAY:
      setParam('decay', normToParam('decay', n), { sync: true, midi: false });
      break;
    case MIDI_CC.RELEASE:
      setParam('release', normToParam('release', n), { sync: true, midi: false });
      break;
    case MIDI_CC.SUSTAIN:
      setSustain(value >= 64);
      break;
    case MIDI_CC.CHORUS:
      setParam('chorus', value < 43 ? 'off' : value < 86 ? 'i' : 'ii', { sync: true, midi: false });
      break;
    case 123:
      audio.allNotesOff();
      keyboard.releaseAll();
      sustained.clear();
      break;
    default:
      break;
  }
}

function setSustain(on) {
  if (on === sustainOn) return;
  sustainOn = on;
  if (!on) {
    for (const n of sustained) audio.noteOff(n);
    sustained.clear();
  }
}

function midiChannelByte() {
  return (midiChannel === 0 ? 1 : midiChannel) - 1;
}

function sendMidiNote(note, velocity, on) {
  const ch = midiChannelByte();
  midi.sendRaw([on ? 0x90 | ch : 0x80 | ch, note & 0x7f, velocity & 0x7f]);
}

const CC_OF = {
  cutoff: MIDI_CC.CUTOFF,
  resonance: MIDI_CC.RESONANCE,
  volume: MIDI_CC.VOLUME,
  attack: MIDI_CC.ATTACK,
  decay: MIDI_CC.DECAY,
  release: MIDI_CC.RELEASE,
};

let ccRaf = 0;
const ccPending = new Map();

function queueCC(key, value) {
  const cc = CC_OF[key];
  if (cc === undefined) return;
  const n = key === 'cutoff' || key === 'resonance' || key === 'volume'
    ? value
    : paramToNorm(key, value);
  ccPending.set(cc, Math.round(Math.max(0, Math.min(1, n)) * 127));
  if (!ccRaf) ccRaf = requestAnimationFrame(flushCC);
}

function flushCC() {
  ccRaf = 0;
  const ch = midiChannelByte();
  for (const [cc, v] of ccPending) midi.sendRaw([0xb0 | ch, cc, v]);
  ccPending.clear();
}

// ------------------------------------------------------------------ boot
applyParams(params);
manager.enterManual();
renderMemory();
memoryStatus('MANUAL MODE · 8 BANKS × 8 PATCHES');
$('audio-status').textContent = window.isSecureContext
  ? 'AUDIO: CLICK TO START'
  : 'AUDIO: NEEDS HTTPS / LOCALHOST';

// Optional end-to-end offline self-test (?selftest=1).
if (new URLSearchParams(location.search).has('selftest')) {
  const box = $('selftest');
  box.style.display = 'block';
  box.textContent = 'SELFTEST RUNNING…';
  import('./selftest.js')
    .then((m) => m.runSelfTest((stage) => { box.textContent = `SELFTEST: ${stage}…`; }))
    .then((result) => {
      box.textContent = `SELFTEST ${JSON.stringify(result, null, 2)}`;
      document.title = result.ok ? 'SELFTEST OK' : 'SELFTEST FAIL';
    })
    .catch((err) => {
      box.textContent = `SELFTEST ERROR ${err && err.message ? err.message : err}`;
      document.title = 'SELFTEST ERROR';
    });
}

// Expose a small debug handle for console users.
window.juno = {
  audio,
  get params() { return { ...params }; },
  setParam: (k, v) => setParam(k, v, { sync: true }),
  selectSlot,
  keyboard,
  store,
  manager,
};
