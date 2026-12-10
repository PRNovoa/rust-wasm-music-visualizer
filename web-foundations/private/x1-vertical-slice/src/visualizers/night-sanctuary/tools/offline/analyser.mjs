// Offline stand-in for the browser's AnalyserNode, so sync can be measured without a
// browser: fftSize 2048, Blackman window, |X|/N in dB, smoothingTimeConstant 0, one
// frame per 1/60 s of media time. Frames carry the raw analyser arrays; Rust reads them.

export const FFT_SIZE = 2048;

/** Read a 16-bit PCM WAV buffer and mix it to mono floats in -1..1. */
export function readWav(buffer) {
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a RIFF/WAVE file');
  }
  let format;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > buffer.length) throw new Error('WAV fmt chunk is truncated');
      format = { code: buffer.readUInt16LE(body), channels: buffer.readUInt16LE(body + 2), sampleRate: buffer.readUInt32LE(body + 4), bits: buffer.readUInt16LE(body + 14) };
      // A zero rate makes the frame count infinite downstream; the scan's own limits apply.
      if (format.channels < 1) throw new Error('WAV has no channels');
      if (format.sampleRate < 8000 || format.sampleRate > 384000) throw new Error(`WAV sample rate ${format.sampleRate} Hz is outside 8-384 kHz`);
    } else if (id === 'data') {
      if (!format || format.code !== 1 || format.bits !== 16) throw new Error('Only 16-bit PCM WAV is supported');
      const frames = Math.floor(Math.min(size, buffer.length - body) / (2 * format.channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < format.channels; c++) sum += buffer.readInt16LE(body + (i * format.channels + c) * 2);
        samples[i] = sum / format.channels / 32768;
      }
      return { sampleRate: format.sampleRate, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

// In-place iterative radix-2 FFT.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = -2 * Math.PI / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const cos = Math.cos(step * k), sin = Math.sin(step * k);
        const a = start + k, b = a + size / 2;
        const tr = re[b] * cos - im[b] * sin, ti = re[b] * sin + im[b] * cos;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

/** One analysis frame per 1/fps s; each window ends at the frame's media time. */
export function analyse(samples, sampleRate, { fps = 60 } = {}) {
  const n = FFT_SIZE;
  const blackman = Float64Array.from({ length: n }, (_, i) =>
    0.42 - 0.5 * Math.cos(2 * Math.PI * i / n) + 0.08 * Math.cos(4 * Math.PI * i / n));
  const waveform = new Float32Array(n);
  const spectrum = new Float32Array(n / 2);
  const re = new Float64Array(n), im = new Float64Array(n);
  const frames = [];
  const count = Math.floor(samples.length / sampleRate * fps);
  for (let f = 1; f <= count; f++) {
    const time = f / fps;
    const end = Math.round(time * sampleRate);
    for (let i = 0; i < n; i++) {
      const index = end - n + i;
      waveform[i] = index >= 0 ? samples[index] : 0;
      re[i] = waveform[i] * blackman[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < n / 2; k++) spectrum[k] = 20 * Math.log10(Math.hypot(re[k], im[k]) / n);
    frames.push({ time, delta: 1 / fps, sampleRate, fftSize: n, waveform: waveform.slice(), spectrum: spectrum.slice() });
  }
  return frames;
}
