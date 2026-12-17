// Test/render helpers shared by the unit tests and the audio verification tool.

export function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, buf.length));
}

export function peak(buf) {
  let p = 0;
  for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i]));
  return p;
}

/** Count upward zero crossings (with a small hysteresis) and return Hz. */
export function measureFrequency(buf, sr, start = 0) {
  const eps = 1e-3;
  let armed = (buf[start] || 0) < -eps;
  let count = 0;
  let first = -1;
  let lastCross = -1;
  for (let i = start + 1; i < buf.length; i++) {
    const x = buf[i];
    if (!armed) {
      if (x < -eps) armed = true;
    } else if (x > eps) {
      armed = false;
      if (first < 0) first = i;
      else lastCross = i;
      count++;
    }
  }
  if (count < 2 || lastCross <= first) return 0;
  const cycles = count - 1;
  const seconds = (lastCross - first) / sr;
  return cycles / seconds;
}

/** Fraction of samples above zero (duty cycle of a unipolar-ish pulse). */
export function dutyCycle(buf) {
  let hi = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] > 0) hi++;
  return hi / buf.length;
}

export function render(fn, seconds, sr = 48000) {
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i);
  return out;
}

/** In-place iterative radix-2 FFT. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < half; j++) {
        const ur = re[i + j];
        const ui = im[i + j];
        const xr = re[i + j + half];
        const xi = im[i + j + half];
        const vr = xr * cr - xi * ci;
        const vi = xr * ci + xi * cr;
        re[i + j] = ur + vr;
        im[i + j] = ui + vi;
        re[i + j + half] = ur - vr;
        im[i + j + half] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/** Magnitude spectrum (linear) of a real buffer, zero-padded to `n`. */
export function spectrum(buf, n = 8192) {
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const len = Math.min(buf.length, n);
  for (let i = 0; i < len; i++) re[i] = buf[i];
  fft(re, im);
  const mag = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

export function freqToBin(f, sr, n) {
  return Math.round((f * n) / sr);
}

export function binToFreq(bin, sr, n) {
  return (bin * sr) / n;
}

/**
 * Impulse response of a filter, then -3 dB point by interpolating the magnitude
 * spectrum. Returns { hz, mag, dc }.
 */
export function measureCutoff(filter, cutoff, res, sr = 48000, seconds = 0.5) {
  const n = 16384;
  const imp = new Float32Array(n);
  imp[0] = 0.01;
  const out = new Float32Array(n);
  filter.reset();
  for (let i = 0; i < n; i++) out[i] = filter.process(imp[i], cutoff, res);
  const mag = spectrum(out, n);
  const dc = mag[2] || 1e-12;
  const target = dc * Math.SQRT1_2;
  let bin = -1;
  for (let i = 2; i < mag.length; i++) {
    if (mag[i] <= target) { bin = i; break; }
  }
  if (bin < 0) return { hz: sr / 2, mag, dc };
  // Parabolic interpolation around the -3 dB crossing for a smoother estimate.
  let frac = 0;
  if (bin > 1 && bin < mag.length - 1) {
    const a = Math.log(mag[bin - 1] + 1e-15);
    const b = Math.log(mag[bin] + 1e-15);
    const c = Math.log(mag[bin + 1] + 1e-15);
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-15) frac = (0.5 * (a - c)) / denom;
    frac = Math.max(-0.5, Math.min(0.5, frac));
  }
  return { hz: binToFreq(bin + frac, sr, n), mag, dc };
}

/** Dominant frequency of a buffer via parabolic peak interpolation. */
export function dominantFrequency(buf, sr = 48000, n = 32768) {
  const mag = spectrum(buf, n);
  let best = 1;
  for (let i = 2; i < mag.length - 1; i++) if (mag[i] > mag[best]) best = i;
  const a = Math.log(mag[best - 1] + 1e-15);
  const b = Math.log(mag[best] + 1e-15);
  const c = Math.log(mag[best + 1] + 1e-15);
  const denom = a - 2 * b + c;
  const frac = Math.abs(denom) > 1e-15 ? (0.5 * (a - c)) / denom : 0;
  return binToFreq(best + frac, sr, n);
}

/** ASCII waveform plot for terminal test output. */
export function asciiPlot(buf, cols = 72, rows = 12) {
  const step = Math.max(1, Math.floor(buf.length / cols));
  const vals = [];
  for (let c = 0; c < cols; c++) {
    let min = 1e9, max = -1e9;
    for (let i = c * step; i < Math.min((c + 1) * step, buf.length); i++) {
      min = Math.min(min, buf[i]);
      max = Math.max(max, buf[i]);
    }
    vals.push([min, max]);
  }
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const level = 1 - (2 * r) / (rows - 1);
    let line = '';
    for (const [min, max] of vals) {
      line += min <= level && level <= max ? '#' : (Math.abs(level) < 1 / rows ? '-' : ' ');
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
