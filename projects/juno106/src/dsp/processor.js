/**
 * AudioWorklet entry point. This file is concatenated with the DSP modules by
 * tools/build-worklet.js, so it can refer to JunoEngine directly.
 */
class Juno106Processor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.engine = new JunoEngine(sampleRate);
    const params = options && options.processorOptions && options.processorOptions.params;
    if (params) this.engine.setParams(params);

    // Optional initial notes, used by offline renders / the browser self-test.
    const notes = options && options.processorOptions && options.processorOptions.notes;
    if (Array.isArray(notes)) {
      for (const n of notes) {
        if (typeof n === 'number') this.engine.noteOn(n, 0.9);
        else if (n && typeof n.note === 'number') this.engine.noteOn(n.note, n.velocity ?? 0.9);
      }
    }

    this.meterCounter = 0;
    this.port.onmessage = (e) => this.handleMessage(e.data);
    this.port.postMessage({ type: 'ready', sampleRate });
  }

  handleMessage(msg) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'params':
        this.engine.setParams(msg.params || {});
        break;
      case 'noteOn':
        this.engine.noteOn(msg.note, msg.velocity ?? 0.8);
        break;
      case 'noteOff':
        this.engine.noteOff(msg.note);
        break;
      case 'allNotesOff':
        this.engine.allNotesOff();
        break;
      case 'panic':
        this.engine.panic();
        break;
      case 'bend':
        this.engine.setBend(msg.value);
        break;
      case 'mod':
        this.engine.setModWheel(msg.value);
        break;
      default:
        break;
    }
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const L = out[0];
    const R = out.length > 1 ? out[1] : out[0];

    this.engine.processBlock(L, R, L.length);

    if (++this.meterCounter >= 16) {
      this.meterCounter = 0;
      const m = this.engine.getMeter();
      this.port.postMessage({ type: 'meter', ...m });
    }
    return true;
  }
}

registerProcessor('juno-106', Juno106Processor);
