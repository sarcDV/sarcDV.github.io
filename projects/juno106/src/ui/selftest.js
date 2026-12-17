// Offline end-to-end test of the real AudioWorklet, used by the headless
// browser verification (index.html?selftest=1). No audio device required.
export async function runSelfTest(onProgress = () => {}) {
  const sr = 48000;
  const seconds = 2.5;
  onProgress('creating OfflineAudioContext');
  const ctx = new OfflineAudioContext(2, Math.round(sr * seconds), sr);

  onProgress('loading dist/juno-worklet.js');
  await ctx.audioWorklet.addModule(new URL('../../dist/juno-worklet.js', import.meta.url).href);

  const params = {
    chorus: 'ii',
    attack: 0.003,
    decay: 0.5,
    sustain: 0.8,
    release: 0.3,
    cutoff: 0.6,
    resonance: 0.25,
    envAmount: 0.45,
    keyFollow: 0.5,
    subLevel: 0.4,
    volume: 0.9,
  };

  onProgress('building worklet node');
  const node = new AudioWorkletNode(ctx, 'juno-106', {
    numberOfInputs: 0,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    processorOptions: { params, notes: [48, 55, 60, 64, 67, 72] },
  });
  node.connect(ctx.destination);

  onProgress('rendering 2.5 s of 6-voice audio');
  const buffer = await ctx.startRendering();
  const L = buffer.getChannelData(0);
  const R = buffer.getChannelData(1);

  let peak = 0;
  let sum = 0;
  let diff = 0;
  for (let i = 0; i < L.length; i++) {
    const a = Math.abs(L[i]);
    const b = Math.abs(R[i]);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
    sum += L[i] * L[i] + R[i] * R[i];
    diff += (L[i] - R[i]) * (L[i] - R[i]);
  }

  const rms = Math.sqrt(sum / (L.length * 2));
  const stereo = Math.sqrt(diff / L.length);
  const controls = document.querySelectorAll('[data-param]').length;

  return {
    ok: Number.isFinite(peak) && peak > 0.02 && rms > 0.005 && stereo > 0.001,
    peak: Number(peak.toFixed(4)),
    rms: Number(rms.toFixed(4)),
    stereo: Number(stereo.toFixed(4)),
    sampleRate: ctx.sampleRate,
    controls,
    patches: 64,
  };
}
