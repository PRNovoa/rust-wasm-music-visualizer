//! Night Sanctuary kernel: envelopes, a bass onset detector, a slow storm-tension
//! simulation and designed visual mappings. Not a model of acoustics or weather.
//! The scalar functions keep all state explicit: the caller supplies the previous value.
//! `Signal` (signal.rs) owns the whole path after the FFT: it reads the analyser's two
//! arrays from its own buffers in Wasm memory and keeps the per-frame state between calls.
//! No browser APIs, dependencies or mutable global variables; the only allocation is
//! `signal_new`, once.
//!
//! Modules, in the order a frame flows through them:
//! - `features`: RMS and band energies from the analyser's arrays.
//! - `onset`: strike detection and the flash limit.
//! - `envelopes`: smoothing, envelopes, storm tension.
//! - `mappings`: bounded scene values.
//! - `signal`: the per-frame state and the Wasm exports JS calls each frame.
//! - `util`: shared clamping and timing helpers.

pub mod envelopes;
pub mod features;
pub mod mappings;
pub mod onset;
pub mod quality;
pub mod signal;
pub mod swarm;
mod util;

/// Every scalar export stays finite and inside its documented range for hostile input.
#[cfg(test)]
mod tests {
    use crate::envelopes::*;
    use crate::mappings::*;
    use crate::onset::*;
    use crate::util::testing::*;

    #[test]
    fn hostile_inputs_stay_finite_and_bounded() {
        for a in HOSTILE {
            assert!(within(lift(a), LIFT_MIN, LIFT_MAX));
            assert!(within(glow(a), GLOW_MIN, GLOW_MAX));
            assert!(within(fireflies(a), 0.0, 1.0));
            assert!(within(fog_density(a), FOG_MIN, FOG_MAX));
            assert!(within(moonbeam(a), 0.35, 0.75));
            assert!(within(emissive(a), 0.3, 1.1));
            assert!(within(fog_cards(a), 0.0, 0.35));
            for b in HOSTILE {
                assert!(within(
                    hover(a, f64::from(b), b),
                    -BOB_METRES,
                    LIFT_MAX + BOB_METRES
                ));
                for c in HOSTILE {
                    for d in HOSTILE {
                        assert!(within(strike_light(a, b, c, d), 0.0, 2.0 * GLOW_MAX + 6.0));
                    }
                }
            }
            assert!([0.0, 1.0].contains(&flash_allowed(a)));
            for b in HOSTILE {
                assert!(within(intensity(a, b), 0.0, 1.0));
                for c in HOSTILE {
                    assert!(within(onset_baseline(a, b, c), 0.0, 1.0));
                    assert!(within(bass_peak(a, b, c), 0.0, 1.0));
                    assert!(within(strike(a, b, c), 0.0, 1.0));
                    assert!(within(tension(a, b, c), 0.0, 1.0));
                    assert!(within(cloth(a, b, c), 0.0, 1.0));
                    for d in HOSTILE {
                        assert!(within(smooth(a, b, c, d), 0.0, 1.0));
                        for e in HOSTILE {
                            assert!(within(envelope(a, b, c, d, e), 0.0, 1.0));
                            assert!([0.0, 1.0].contains(&onset(a, b, c, d, e)));
                        }
                    }
                }
            }
        }
    }
}
