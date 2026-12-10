//! Feature extraction: RMS and three band energies from the analyser's arrays
//! (was extractFeatures in JS before the port to Rust).

use crate::util::unit;

/// RMS below this is silence: it suppresses residual FFT history and near-zero noise.
const SILENCE_RMS: f64 = 0.002;

/// Energy of one band, 0..1, from `power(bin)` (linear power, at most 1 per bin) over `bins`
/// bins. Bin i is i * sample_rate / fft_size Hz. The x2 normalization is Designed.
/// Accumulates in f64, as the JS original did.
fn band_energy(
    bins: usize,
    power: &impl Fn(usize) -> f64,
    bin_hz: f64,
    low_hz: f64,
    high_hz: f64,
) -> f32 {
    let first = ((low_hz / bin_hz).ceil() as usize).max(1);
    let last = ((high_hz / bin_hz).floor() as usize).min(bins.saturating_sub(1));
    let sum: f64 = (first..=last).map(power).sum();
    unit((sum.sqrt() * 2.0) as f32)
}

/// The top of the high band (Hz): bins above it are never read.
pub const TOP_HZ: f64 = 10000.0;

/// `[rms, bass, mid, high]`, each 0..1, from a time-domain waveform and a dB spectrum (the
/// analyser's `getFloatFrequencyData`). Bands: bass 35-250 Hz, mid 250-2000 Hz, high 2-10 kHz.
/// At 44.1-48 kHz the first bass bin read is bin 2 (43-47 Hz); the Blackman window's main lobe
/// (±3 bins) still brings a 35 Hz fundamental into it.
/// Invalid input or RMS under the silence gate gives all zeros.
pub fn features(waveform: &[f32], spectrum: &[f32], sample_rate: f32, fft_size: f32) -> [f32; 4] {
    features_from_power(waveform, spectrum.len(), sample_rate, fft_size, |k| {
        let db = spectrum[k];
        if db.is_finite() {
            10f64.powf(f64::from(db).min(0.0) / 10.0)
        } else {
            0.0
        }
    })
}

/// The same features from each bin's linear power (`power(k)`, capped at 1 by the caller, as
/// the dB path caps at 0 dB): the pre-scan has |X|/N already and skips the dB round trip.
pub fn features_from_power(
    waveform: &[f32],
    bins: usize,
    sample_rate: f32,
    fft_size: f32,
    power: impl Fn(usize) -> f64,
) -> [f32; 4] {
    let valid = |x: f32| x.is_finite() && x > 0.0;
    if waveform.is_empty() || bins == 0 || !valid(sample_rate) || !valid(fft_size) {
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
        band_energy(bins, &power, bin_hz, 35.0, 250.0),
        band_energy(bins, &power, bin_hz, 250.0, 2000.0),
        band_energy(bins, &power, bin_hz, 2000.0, TOP_HZ),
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

    #[test]
    fn magnitudes_give_the_same_features_as_their_db_spectrum() {
        // The scan's direct path (|X|/N per bin) against the playback path (the same bins as
        // f32 dB). Tolerance 1e-6: the f32 dB rounding moves a bin's power by ~1e-6 relative.
        let mut seed = 427u32;
        let mut next = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            f64::from(seed) / 4_294_967_296.0
        };
        for rate in [44100.0f32, 48000.0, 96000.0] {
            let bin_hz = f64::from(rate) / 2048.0;
            let edges: [usize; 4] =
                [35.0, 250.0, 2000.0, TOP_HZ].map(|hz: f64| (hz / bin_hz) as usize);
            for case in 0..6 {
                let wave: Vec<f32> = (0..2048)
                    .map(|i| match case {
                        0 => 0.0,                    // silence
                        4 => [f32::NAN, 0.3][i % 2], // hostile samples
                        _ => (next() - 0.5) as f32,
                    })
                    .collect();
                let magnitudes: Vec<f64> = (0..1024usize)
                    .map(|k| match case {
                        0 => 0.0,
                        3 => 2.0, // saturated: every bin over full scale
                        5 if edges.iter().any(|&e| k.abs_diff(e) <= 1) => 0.5, // edge bins only
                        5 => 0.0,
                        _ => next() * 0.05 * next(),
                    })
                    .collect();
                let db: Vec<f32> = magnitudes
                    .iter()
                    .map(|m| (20.0 * m.log10()) as f32)
                    .collect();
                let reference = features(&wave, &db, rate, 2048.0);
                let direct = features_from_power(&wave, magnitudes.len(), rate, 2048.0, |k| {
                    (magnitudes[k] * magnitudes[k]).min(1.0)
                });
                for (a, b) in reference.iter().zip(direct) {
                    assert!(
                        (a - b).abs() <= 1e-6,
                        "{rate} case {case}: {reference:?} vs {direct:?}"
                    );
                }
            }
        }
    }
}
