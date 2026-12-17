/**
 * MIDI 1.0 message parsing + the Juno's CC map.
 * Pure functions so they can be unit-tested without a browser.
 */

export const MIDI_CC = {
  MOD: 1,
  BREATH: 2,
  VOLUME: 7,
  PAN: 10,
  EXPRESSION: 11,
  SUSTAIN: 64,
  CUTOFF: 74,
  RESONANCE: 71,
  ATTACK: 73,
  DECAY: 75,
  RELEASE: 72,
  CHORUS: 93,
};

export const MIDI_CHANNELS = 16;

export function parseMidiMessage(data) {
  if (!data || data.length < 1) return null;
  const statusByte = data[0];
  if (statusByte >= 0xf0) {
    if (statusByte === 0xf8) return { type: 'clock' };
    if (statusByte === 0xfe) return { type: 'activeSensing' };
    if (statusByte === 0xfa) return { type: 'start' };
    if (statusByte === 0xfb) return { type: 'continue' };
    if (statusByte === 0xfc) return { type: 'stop' };
    if (statusByte === 0xf0 || statusByte === 0xf7) return { type: 'sysex' };
    return { type: 'system', status: statusByte };
  }

  const type = statusByte & 0xf0;
  const channel = (statusByte & 0x0f) + 1;

  switch (type) {
    case 0x90: {
      const note = data[1] & 0x7f;
      const velocity = (data[2] ?? 0) & 0x7f;
      if (velocity === 0) return { type: 'noteOff', note, velocity: 0, channel };
      return { type: 'noteOn', note, velocity: velocity / 127, velocity7: velocity, channel };
    }
    case 0x80: {
      return { type: 'noteOff', note: data[1] & 0x7f, velocity: (data[2] ?? 0) / 127, channel };
    }
    case 0xb0:
      return { type: 'cc', controller: data[1] & 0x7f, value: (data[2] ?? 0) & 0x7f, channel };
    case 0xe0: {
      const raw = ((data[2] ?? 0) & 0x7f) << 7 | ((data[1] ?? 0) & 0x7f);
      return { type: 'pitchBend', value: raw / 8192 - 1, raw, channel };
    }
    case 0xc0:
      return { type: 'programChange', program: data[1] & 0x7f, channel };
    case 0xd0:
      return { type: 'channelPressure', value: (data[1] ?? 0) / 127, channel };
    case 0xa0:
      return { type: 'polyPressure', note: data[1] & 0x7f, value: (data[2] ?? 0) / 127, channel };
    default:
      return { type: 'unknown', status: statusByte, channel };
  }
}

/** channel 0 = Omni. */
export function channelMatches(messageChannel, selectedChannel) {
  return selectedChannel === 0 || messageChannel === selectedChannel;
}

/** 14-bit pitch bend -> -1..1 (already normalised, helper for clarity). */
export function pitchBendToSemitones(value, rangeSemitones) {
  return value * rangeSemitones;
}

/** Convert a 0..127 CC to 0..1. */
export function ccToNorm(value) {
  return Math.max(0, Math.min(127, value)) / 127;
}
