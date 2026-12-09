//! The reference bend of a tree or plant (Task 12f). No state: the vertex shader in
//! src/visualizers/night/foliage.js (`VERTEX_BEND`) mirrors `bend` line by line, and the swarm
//! uses it to sit fireflies on moving plants. Offsets are world metres.

/// One coherent wind direction across the clearing (x, z), normalised; foliage.js `WIND`.
pub const WIND_DIR: [f32; 2] = [0.864_507_2, 0.502_620_5];

fn smoothstep(lo: f32, hi: f32, x: f32) -> f32 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// The plant's per-root phase offset (the shader's `spot`).
pub fn spot(root: [f32; 2]) -> f32 {
    root[0] * 0.21 + root[1] * 0.13
}

/// The plant's flutter harmonic 1, 2 or 3 (the shader's `k`).
pub fn harmonic(root: [f32; 2]) -> u8 {
    let x = spot(root) * 7.13;
    1 + ((x - x.floor()) * 3.0).min(2.0) as u8
}

/// World offset of a point at relative height `h` (0 root .. 1 top) of a plant `tall` metres
/// high rooted at `root` (x, z). `k` is its flutter harmonic. The phases come from Signal
/// (`windPhase`, `flutterPhase`) and `wind_strength` is `windStrength`.
pub fn bend(
    root: [f32; 2],
    tall: f32,
    h: f32,
    k: u8,
    wind_phase: f32,
    wind_strength: f32,
    flutter_phase: f32,
) -> [f32; 3] {
    // Large crowns move ~4 % of their height, small plants ~22 %.
    let reach = tall * mix(0.22, 0.04, smoothstep(1.0, 10.0, tall));
    let spot = spot(root);
    let lean = 0.55 + 0.45 * (wind_phase + spot).sin();
    let gust = 0.18 * (2.0 * wind_phase + spot * 1.7 + h * 2.0).sin()
        + 0.1 * (3.0 * wind_phase + spot * 2.3).sin();
    let sway = reach * h * h * wind_strength * (lean + gust);
    // Leaves never fully rest while the song plays: a floor of 0.25 wind.
    let flutter = 0.06
        * tall.min(1.5)
        * h
        * h
        * h
        * wind_strength.max(0.25)
        * (f32::from(k) * flutter_phase + spot * 5.0).sin();
    let d = sway + flutter;
    [WIND_DIR[0] * d, 0.0, WIND_DIR[1] * d]
}

/// `bend` for JS (the e2e GPU check and the bound test): one `axis` (0 x, 1 y, 2 z) at a time,
/// so it needs no output buffer. The harmonic comes from the root, as in the shader.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn foliage_bend(
    axis: u32,
    root_x: f32,
    root_z: f32,
    tall: f32,
    h: f32,
    wind_phase: f32,
    wind_strength: f32,
    flutter_phase: f32,
) -> f32 {
    let root = [root_x, root_z];
    let offset = bend(
        root,
        tall,
        h,
        harmonic(root),
        wind_phase,
        wind_strength,
        flutter_phase,
    );
    offset.get(axis as usize).copied().unwrap_or(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene_effects::{FLUTTER_PHASE, SceneEffects, WIND_PHASE, WIND_STRENGTH};
    use crate::util::testing::DT;

    #[test]
    fn wind_dir_is_foliage_js_wind_normalised() {
        let len = (0.86f32 * 0.86 + 0.5 * 0.5).sqrt();
        assert!((WIND_DIR[0] - 0.86 / len).abs() < 1e-5 && (WIND_DIR[1] - 0.5 / len).abs() < 1e-5);
    }

    #[test]
    fn bend_matches_reference_values() {
        // Small plant and crown, calm and strong wind (pinned from this formula).
        let cases = [
            (
                bend([1.0, 2.0], 0.8, 1.0, 2, 0.4, 0.1, 1.0),
                [0.003_845_6, 0.0, 0.002_235_8],
            ),
            (
                bend([1.0, 2.0], 0.8, 1.0, 2, 2.5, 0.9, 4.0),
                [0.090_850_1, 0.0, 0.052_819_8],
            ),
            (
                bend([-4.0, 6.0], 15.0, 0.9, 3, 0.4, 0.1, 1.0),
                [0.043_681_2, 0.0, 0.025_396_1],
            ),
            (
                bend([-4.0, 6.0], 15.0, 0.9, 3, 2.5, 0.9, 4.0),
                [0.339_664_5, 0.0, 0.197_479_4],
            ),
        ];
        for (got, want) in cases {
            for i in 0..3 {
                assert!((got[i] - want[i]).abs() < 1e-6, "{got:?} vs {want:?}");
            }
        }
    }

    #[test]
    fn harmonic_is_one_two_or_three() {
        for x in -40..40 {
            for z in -40..40 {
                let k = harmonic([x as f32 * 0.37, z as f32 * 0.29]);
                assert!((1..=3).contains(&k));
            }
        }
    }

    /// F20: fixture-level music (Step 1 p50: wind 0.42, mid 0.27, atmosphere 0.43) moves three
    /// plants by at least 5 cm in 2 s. Holding is `clocks_hold_on_pause_jump_and_reduced_motion`.
    #[test]
    fn foliage_visibly_moves_with_fixture_level_music() {
        let plants = [([1.5, 2.0], 0.5), ([-3.0, 4.0], 1.2), ([6.0, -5.0], 12.0)];
        let mut fx = SceneEffects::new();
        let mut o = fx.step(0.3, 0.27, 0.43, DT, DT, None, 0.0, false);
        let at = |o: &[f32], root: [f32; 2], tall: f32| {
            let (wp, ws, fp) = (o[WIND_PHASE], o[WIND_STRENGTH], o[FLUTTER_PHASE]);
            bend(root, tall, 1.0, harmonic(root), wp, ws, fp)
        };
        // Settle the wind, then watch 2 s.
        for _ in 0..300 {
            o = fx.step(0.3, 0.27, 0.43, DT, DT, None, 0.0, false);
        }
        let start: Vec<[f32; 3]> = plants.iter().map(|&(r, t)| at(&o, r, t)).collect();
        let mut moved = [0.0f32; 3];
        for _ in 0..120 {
            o = fx.step(0.3, 0.27, 0.43, DT, DT, None, 0.0, false);
            for (i, &(r, t)) in plants.iter().enumerate() {
                let p = at(&o, r, t);
                let d = ((p[0] - start[i][0]).powi(2) + (p[2] - start[i][2]).powi(2)).sqrt();
                moved[i] = moved[i].max(d);
            }
        }
        assert!(moved.iter().all(|&m| m >= 0.05), "{moved:?}");
    }
}
