// Web MIDI access, device selection and MIDI Out / Thru.
export class MidiBridge {
  constructor({ onMessage, onStatus, onDevices } = {}) {
    this.access = null;
    this.inputs = [];
    this.outputs = [];
    this.input = null;
    this.output = null;
    this.outEnabled = false;
    this.thruEnabled = false;
    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onDevices = onDevices || (() => {});
  }

  get supported() {
    return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
  }

  async enable() {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      this.onStatus('MIDI NEEDS HTTPS / LOCALHOST');
      return false;
    }
    if (!this.supported) {
      this.onStatus('MIDI NOT SUPPORTED');
      return false;
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.refresh();
      this.refresh();
      this.onStatus('MIDI READY');
      return true;
    } catch (err) {
      this.onStatus(`MIDI DENIED`);
      return false;
    }
  }

  refresh() {
    if (!this.access) return;
    this.inputs = [...this.access.inputs.values()];
    this.outputs = [...this.access.outputs.values()];
    if (!this.input && this.inputs.length) this.selectInput(this.inputs[0].id);
    if (!this.output && this.outputs.length) this.selectOutput(this.outputs[0].id);
    this.onDevices(this.inputs, this.outputs);
  }

  selectInput(id) {
    if (this.input) this.input.onmidimessage = null;
    this.input = this.inputs.find((i) => i.id === id) || null;
    if (this.input) {
      this.input.onmidimessage = (e) => {
        const raw = Array.from(e.data);
        this.onMessage(raw);
      };
    }
  }

  selectOutput(id) {
    this.output = this.outputs.find((o) => o.id === id) || null;
  }

  sendRaw(data) {
    if (this.output && this.outEnabled && data) {
      try { this.output.send(data); } catch { /* device unplugged */ }
    }
  }

  thru(data) {
    if (this.output && this.thruEnabled && data) {
      try { this.output.send(data); } catch { /* device unplugged */ }
    }
  }
}
