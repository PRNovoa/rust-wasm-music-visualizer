//! Feature extraction: RMS and three band energies from the analyser's arrays
//! (was extractFeatures in JS before the port to Rust).

use crate::util::unit;

/// RMS below this is silence: it suppresses residual FFT history and near-zero noise.
const SILENCE_RMS: f64 = 0.002;

/// Energy of one band, 0..1. Bin i is i * sample_rate / fft_size Hz. Sums linear power, not
/// dB; the x2 normalization is Designed. Accumulates in f64, as the JS original did.
fn band_energy(spectrum: &[f32], bin_hz: f64, low_hz: f64, high_hz: f64) -> f32 {
    let first = ((low_hz / bin_hz).ceil() as usize).max(1);
    let last = ((high_hz / bin_hz).floor() as usize).min(spectrum.len().saturating_sub(1));
    let power: f64 = spectrum
        .get(first..=last)
        .unwrap_or(&[])
        .iter()
        .filter(|db| db.is_finite())
        .map(|&db| 10f64.powf(f64::from(db).min(0.0) / 10.0))
        .sum();
    unit((power.sqrt() * 2.0) as f32)
}

/// `[rms, bass, mid, high]`, each 0..1, from a time-domain waveform and a dB spectrum.
/// Bands: bass 35-250 Hz, mid 250-2000 Hz, high 2-10 kHz. Invalid input or RMS under the
/// silence gate gives all zeros.
pub fn features(waveform: &[f32], spectrum: &[f32], sample_rate: f32, fft_size: f32) -> [f32; 4] {
    let valid = |x: f32| x.is_finite() && x > 0.0;
    if waveform.is_empty() || spectrum.is_empty() || !valid(sample_rate) || !valid(fft_size) {
        return [0.0; 4];
    }
    let squares: f64 = waveform
        .iter()
        .map(|&x| {
            if x.is_finite() {
                f64::from(x.clamp(-1.0, 1.0)).powi(2)
            } else {
                0.0
            }
        })
        .sum();
    let rms = ((squares / waveform.len() as f64).sqrt() * 2.0).min(1.0);
    if rms < SILENCE_RMS {
        return [0.0; 4];
    }
    let bin_hz = f64::from(sample_rate) / f64::from(fft_size);
    [
        rms as f32,
        band_energy(spectrum, bin_hz, 35.0, 250.0),
        band_energy(spectrum, bin_hz, 250.0, 2000.0),
        band_energy(spectrum, bin_hz, 2000.0, 10000.0),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    #[test]
    fn features_are_silent_for_silence_empty_and_invalid_input() {
        let zero = [0.0; 4];
        assert_eq!(features(&[0.0; 2048], &[0.0; 1024], 48000.0, 2048.0), zero);
        assert_eq!(features(&[], &[], 48000.0, 2048.0), zero);
        assert_eq!(
            features(&[f32::NAN, f32::INFINITY], &[0.0, 0.0], 48000.0, 2048.0),
            zero
        );
        assert_eq!(features(&[1.0], &[1.0], f32::NAN, 2048.0), zero);
        assert_eq!(features(&[1.0], &[1.0], 48000.0, 0.0), zero);
    }

    #[test]
    fn features_separate_low_mid_and_high_at_several_rates() {
        for rate in [44100.0, 48000.0, 96000.0] {
            let [rms, bass, _, high] = features(
                &[0.25, -0.25],
                &spectrum_with(rate, 140.0, -12.0),
                rate,
                2048.0,
            );
            assert_eq!(rms, 0.5);
            assert!(bass > 0.4 && high == 0.0, "{rate}: low");
            let [_, bass, _, high] = features(
                &[0.25, -0.25],
                &spectrum_with(rate, 5000.0, -12.0),
                rate,
                2048.0,
            );
            assert!(high > 0.4 && bass == 0.0, "{rate}: high");
            let [_, bass, mid, high] = features(
                &[0.25, -0.25],
                &spectrum_with(rate, 800.0, -12.0),
                rate,
                2048.0,
            );
            assert!(mid > 0.4 && bass == 0.0 && high == 0.0, "{rate}: mid");
        }
    }

    #[test]
    fn hostile_samples_and_spectra_stay_bounded() {
        let out = features(
            &[f32::NAN, f32::INFINITY, -10.0, 100.0],
            &[f32::NAN, f32::INFINITY, 1e6, -1e6],
            48000.0,
            2048.0,
        );
        assert!(out.iter().all(|v| within(*v, 0.0, 1.0)), "{out:?}");
        for rate in HOSTILE {
            for size in HOSTILE {
                let out = features(&[0.5; 8], &[0.0; 4], rate, size);
                assert!(
                    out.iter().all(|v| within(*v, 0.0, 1.0)),
                    "{rate} {size}: {out:?}"
                );
            }
        }
    }
}
