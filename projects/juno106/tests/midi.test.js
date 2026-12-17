import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMidiMessage, channelMatches, ccToNorm, MIDI_CC,
} from '../src/midi.js';

test('note on / note off parsing (velocity 0 = note off)', () => {
  assert.deepEqual(parseMidiMessage([0x90, 60, 100]), {
    type: 'noteOn', note: 60, velocity: 100 / 127, velocity7: 100, channel: 1,
  });
  assert.deepEqual(parseMidiMessage([0x93, 64, 0]), {
    type: 'noteOff', note: 64, velocity: 0, channel: 4,
  });
  assert.deepEqual(parseMidiMessage([0x82, 55, 40]), {
    type: 'noteOff', note: 55, velocity: 40 / 127, channel: 3,
  });
});

test('pitch bend is 14-bit and centred at 0', () => {
  const mid = parseMidiMessage([0xe0, 0x00, 0x40]);
  assert.ok(Math.abs(mid.value) < 1e-9);
  const max = parseMidiMessage([0xe0, 0x7f, 0x7f]);
  assert.ok(Math.abs(max.value - (16383 / 8192 - 1)) < 1e-9);
  const min = parseMidiMessage([0xe0, 0x00, 0x00]);
  assert.ok(Math.abs(min.value + 1) < 1e-9);
});

test('CC, program change and channel pressure parse', () => {
  assert.deepEqual(parseMidiMessage([0xb5, MIDI_CC.CUTOFF, 64]), {
    type: 'cc', controller: 74, value: 64, channel: 6,
  });
  assert.deepEqual(parseMidiMessage([0xc2, 7]), { type: 'programChange', program: 7, channel: 3 });
  assert.deepEqual(parseMidiMessage([0xd0, 100]), { type: 'channelPressure', value: 100 / 127, channel: 1 });
});

test('system and clock messages are recognised', () => {
  assert.equal(parseMidiMessage([0xf8]).type, 'clock');
  assert.equal(parseMidiMessage([0xfe]).type, 'activeSensing');
  assert.equal(parseMidiMessage([0xf0, 1, 2, 3]).type, 'sysex');
  assert.equal(parseMidiMessage([0xfa]).type, 'start');
});

test('channel filtering with Omni', () => {
  assert.equal(channelMatches(1, 1), true);
  assert.equal(channelMatches(1, 2), false);
  assert.equal(channelMatches(16, 0), true);
  assert.equal(channelMatches(1, 0), true);
});

test('CC normalisation', () => {
  assert.equal(ccToNorm(0), 0);
  assert.equal(ccToNorm(127), 1);
  assert.ok(Math.abs(ccToNorm(64) - 64 / 127) < 1e-12);
  assert.equal(ccToNorm(999), 1);
});

test('malformed messages do not throw', () => {
  assert.equal(parseMidiMessage([]), null);
  assert.equal(parseMidiMessage(null), null);
  const m = parseMidiMessage([0x90]);
  assert.equal(m.type, 'noteOff');
});
