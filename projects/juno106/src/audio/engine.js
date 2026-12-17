// Browser-side host for the AudioWorklet.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.node = null;
    this.ready = false;
    this.startPromise = null;
    this.pendingParams = {};
    this.meter = { peak: 0, rms: 0, voices: 0 };
    this.onMeter = null;
    this.onReady = null;
    this.onError = null;
    this.queued = [];
  }

  get sampleRate() {
    return this.ctx ? this.ctx.sampleRate : 0;
  }

  async start(params = {}) {
    if (this.startPromise) return this.startPromise;
    this.pendingParams = { ...this.pendingParams, ...params };

    this.startPromise = (async () => {
      // AudioWorklet (and Web MIDI) only run in a secure context: HTTPS or
      // localhost. Served over plain HTTP on a LAN address the worklet is
      // blocked and the synth would stay silent, so fail loudly instead.
      if (!window.isSecureContext) {
        throw new Error(
          `AudioWorklet requires a secure context (HTTPS or localhost); ` +
          `this page was served from ${window.location.origin}`,
        );
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('Web Audio is not supported in this browser');
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      if (!this.ctx.audioWorklet) {
        throw new Error('AudioWorklet is not supported in this browser');
      }

      const url = new URL('../../dist/juno-worklet.js', import.meta.url).href;
      await this.ctx.audioWorklet.addModule(url);

      this.node = new AudioWorkletNode(this.ctx, 'juno-106', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { params: this.pendingParams },
      });

      this.node.port.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;
        if (msg.type === 'meter') {
          this.meter = { peak: msg.peak, rms: msg.rms, voices: msg.voices };
          if (this.onMeter) this.onMeter(this.meter);
        } else if (msg.type === 'ready') {
          this.ready = true;
          if (this.onReady) this.onReady();
        }
      };

      this.node.connect(this.ctx.destination);
      if (this.ctx.state === 'suspended') await this.ctx.resume();

      this.ready = true;
      // Flush any notes that were played while the worklet was loading.
      for (const msg of this.queued.splice(0)) this.node.port.postMessage(msg);
      if (this.onReady) this.onReady();
    })();

    try {
      await this.startPromise;
    } catch (err) {
      this.startPromise = null;
      this.ready = false;
      if (this.onError) this.onError(err);
      throw err;
    }
    return this.startPromise;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  send(msg) {
    if (this.node) this.node.port.postMessage(msg);
    else if (msg.type === 'noteOn' || msg.type === 'noteOff') this.queued.push(msg);
  }

  setParams(params) {
    this.pendingParams = { ...this.pendingParams, ...params };
    this.send({ type: 'params', params });
  }

  noteOn(note, velocity = 0.8) {
    this.send({ type: 'noteOn', note, velocity });
  }

  noteOff(note) {
    this.send({ type: 'noteOff', note });
  }

  allNotesOff() {
    this.send({ type: 'allNotesOff' });
  }

  panic() {
    this.queued.length = 0;
    this.send({ type: 'panic' });
  }

  setBend(value) {
    this.send({ type: 'bend', value });
  }

  setModWheel(value) {
    this.send({ type: 'mod', value });
  }
}
