//! Night Sanctuary kernel: envelopes, a bass onset detector, a slow storm-tension
//! simulation and designed visual mappings. Not a model of acoustics or weather.
//! The scalar functions keep all state explicit: the caller supplies the previous value.
//! `Signal` (signal.rs) owns the whole path after the FFT: it reads the analyser's two
//! arrays from its own buffers in Wasm memory and keeps the per-frame state between calls.
//! No browser APIs, dependencies or mutable global variables. Memory is allocated only when an
//! object is created (`signal_new`, `swarm_new`, `quality_new`, `camera_new`, `prescan_new`),
//! once per song (the cue timeline, the scan's buffers) or on load (the swarm's perch
//! candidates); never per frame.
//!
//! Modules, in the order a frame flows through them:
//! - `features`: RMS and band energies from the analyser's arrays.
//! - `onset`: strike detection and the flash limit.
//! - `envelopes`: smoothing, envelopes, storm tension.
//! - `mappings`: bounded scene values.
//! - `signal`: the per-frame state and the Wasm exports JS calls each frame.
//! - `tempo`: beat period, beat clock and downbeat from the onsets.
//! - `float`: Titania's beat-locked float, tilt and sway.
//! - `camera`: the drifting composed shot and the eased nudge (own state, `camera_new`).
//! - `prescan`: the whole-song scan before Play: levels, lightning rule, beat grid, cues.
//! - `cues`: the song's timeline (intensity, band curves, bass attacks) read during playback.
//! - `scene_effects`: Titania's aura, its pulses, the forest's wind and the cloth and flutter
//!   clocks (inside `Signal`).
//! - `foliage`: the reference bend of a plant, mirrored by the foliage shader.
//! - `swarm`: the firefly swarm, its perches, pollen and the return current (own state,
//!   `swarm_new`).
//! - `quality`: the authored render numbers, letterbox and loading reveal (own state, `quality_new`).
//! - `util`: shared clamping and timing helpers.

pub mod camera;
pub mod cues;
pub mod envelopes;
pub mod features;
pub mod float;
pub mod foliage;
pub mod mappings;
pub mod onset;
pub mod prescan;
pub mod quality;
pub mod scene_effects;
pub mod signal;
pub mod swarm;
pub mod tempo;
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
            assert!(within(glow(a), GLOW_MIN, GLOW_MAX));
            assert!(within(fireflies(a), 0.0, 1.0));
            assert!(within(fog_density(a), FOG_MIN, FOG_MAX));
            assert!(within(moonbeam(a), 0.35, 0.35 + 0.25 * GLOW_MAX));
            assert!(within(emissive(a), 0.3, 0.3 + 0.5 * GLOW_MAX));
            assert!(within(mist_opacity(a), MIST_MIN, MIST_MAX));
            assert!(within(crate::float::float_curve(a), -1.0, 1.0));
            assert!(within(fog_cards(a), 0.0, 0.35));
            for b in HOSTILE {
                assert!(within(cloth(a, b), 0.0, 1.0));
                assert!(within(lightning(a, b), 0.0, 1.0));
                for c in HOSTILE {
                    assert!(within(
                        strike_light(a, b, c),
                        0.0,
                        2.0 * GLOW_MAX + ACCENT_LIGHT.max(SWELL_SPIKE)
                    ));
                }
            }
            assert!([0.0, 1.0].contains(&flash_allowed(a)));
            for b in HOSTILE {
                assert!(within(intensity(a, b), 0.0, 1.0));
                for c in HOSTILE {
                    assert!(within(onset_baseline(a, b, c), 0.0, 1.0));
                    assert!(within(bass_peak(a, b, c), 0.0, 1.0));
                    assert!(within(tension(a, b, c), 0.0, 1.0));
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
