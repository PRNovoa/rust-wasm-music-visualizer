// Pure Web Audio feature extraction helpers.
// Normalized relative readings in [0.0, 1.0]:
//   rms, lowEnergy (35-250 Hz), midEnergy (250-2000 Hz), highEnergy (2-10 kHz).
// Note: band energies measure continuous spectral power; onset detection is a separate rule in Rust.

export const clamp = (value, min = 0, max = 1) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;

export const silence = () => ({ rms: 0, lowEnergy: 0, midEnergy: 0, highEnergy: 0 });

// FFT bin i represents i * sampleRate / fftSize Hz. Sum linear power (10^(dB/10)), never raw dB.
function bandEnergy(spectrum, sampleRate, fftSize, lowHz, highHz) {
  const binHz = sampleRate / fftSize;
  const first = Math.max(1, Math.ceil(lowHz / binHz));
  const last = Math.min(spectrum.length - 1, Math.floor(highHz / binHz));
  if (last < first) return 0;
  let power = 0;
  for (let i = first; i <= last; i++) {
    if (Number.isFinite(spectrum[i])) {
      power += 10 ** (Math.min(0, spectrum[i]) / 10);
    }
  }
  return clamp(Math.sqrt(power) * 2);
}

export function extractFeatures(waveform, spectrum, sampleRate, fftSize) {
  if (
    !waveform?.length ||
    !spectrum?.length ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(fftSize) ||
    fftSize <= 0
  ) {
    return silence();
  }

  let squares = 0;
  for (const sample of waveform) {
    const clean = Number.isFinite(sample) ? clamp(sample, -1, 1) : 0;
    squares += clean * clean;
  }
  const rms = clamp(Math.sqrt(squares / waveform.length) * 2);

  // Silence gate suppresses residual FFT window history and near-zero floor noise.
  if (rms < 0.002) return silence();

  return {
    rms,
    lowEnergy: bandEnergy(spectrum, sampleRate, fftSize, 35, 250),
    midEnergy: bandEnergy(spectrum, sampleRate, fftSize, 250, 2000),
    highEnergy: bandEnergy(spectrum, sampleRate, fftSize, 2000, 10000),
  };
}

export function formatTime(seconds) {
  const value = Math.floor(clamp(seconds, 0, Number.MAX_SAFE_INTEGER));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}
