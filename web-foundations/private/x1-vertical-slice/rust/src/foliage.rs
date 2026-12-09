//! The reference bend of a tree or plant (Task 12f). No state: the vertex shader in
//! src/visualizers/night/foliage.js (`VERTEX_BEND`) mirrors `bend` line by line, and the swarm
//! uses it to sit fireflies on moving plants. Offsets are world metres.

use crate::scene_effects::{BREATH_TRAVEL, PULSE_LIFE, RIPPLE_START};
use crate::util::unit;
use core::f32::consts::TAU;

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

/// Plants just past the breath's end still lean, fading to 0 over this many metres (R3-7).
pub const BREATH_BAND: f32 = 0.3;
/// An ordinary pulse kicks plants with this share of the breath's push, within KICK_REACH m
/// (fading from KICK_FADE), arriving at KICK_SPEED m/s from the rock's edge (Designed).
pub const KICK_SHARE: f32 = 0.25;
pub const KICK_FADE: f32 = 3.0;
pub const KICK_REACH: f32 = 3.5;
pub const KICK_SPEED: f32 = 6.0;
/// The kick fades out over the last KICK_END s of the pulse's life, so it ends at 0.
pub const KICK_END: f32 = 0.4;

/// How far a plant `tall` m high leans when pushed at full strength (m).
pub fn amplitude(tall: f32) -> f32 {
    tall * mix(0.25, 0.04, smoothstep(1.0, 10.0, tall))
}

/// The plant's damped swing `tau` s after the push reaches it: its period grows with its
/// height (0.5..2.5 s), tall trees are more damped. Scaled so its first lobe peaks at 1;
/// exactly 0 before it arrives.
pub fn spring(tau: f32, tall: f32) -> f32 {
    if tau <= 0.0 {
        return 0.0;
    }
    let omega = TAU / (0.5 * tall.max(0.0).sqrt()).clamp(0.5, 2.5);
    let zeta = mix(0.45, 0.7, smoothstep(1.0, 10.0, tall));
    let root = (1.0 - zeta * zeta).sqrt();
    let damped = omega * root;
    // The first lobe's peak: where tan(damped t) = damped / (zeta omega).
    let peak_t = root.atan2(zeta) / damped;
    let peak = (-zeta * omega * peak_t).exp() * root;
    (-zeta * omega * tau).exp() * (damped * tau).sin() / peak
}

/// The breath's age when its front reaches `d` m (or its end), from
/// scene_effects.rs `breath_radius` solved for the age.
pub fn arrival(d: f32, end: f32) -> f32 {
    if end <= RIPPLE_START {
        return 0.0;
    }
    let r = d.min(end).max(RIPPLE_START);
    let p = 1.0
        - (1.0 - (r - RIPPLE_START) / (end - RIPPLE_START))
            .max(0.0)
            .sqrt();
    BREATH_TRAVEL * p
}

fn outward(root: [f32; 2], magnitude: f32) -> [f32; 3] {
    let d = (root[0] * root[0] + root[1] * root[1]).sqrt();
    if d < 1e-3 || magnitude == 0.0 {
        return [0.0; 3];
    }
    [root[0] / d * magnitude, 0.0, root[1] / d * magnitude]
}

/// The breath's push on a point at relative height `h` of a plant rooted at `root`: outward
/// from the clearing, a spring from the moment the front reaches it. `end`, `age` and
/// `strength` are breathEnd, breathAge and breathStrength (already faded to 0 at its end).
pub fn push(root: [f32; 2], tall: f32, h: f32, end: f32, age: f32, strength: f32) -> [f32; 3] {
    let d = (root[0] * root[0] + root[1] * root[1]).sqrt();
    if strength <= 0.0 || d > end + BREATH_BAND {
        return [0.0; 3];
    }
    let band = if d > end {
        1.0 - (d - end) / BREATH_BAND
    } else {
        1.0
    };
    let tau = age - arrival(d, end);
    outward(
        root,
        amplitude(tall) * strength * h * h * spring(tau, tall) * band,
    )
}

/// An ordinary pulse's kick (pulseAge, pulseStrength) on the same point: a quarter of the
/// push, only near the rock, ending with the pulse.
pub fn kick(root: [f32; 2], tall: f32, h: f32, age: f32, strength: f32) -> [f32; 3] {
    let d = (root[0] * root[0] + root[1] * root[1]).sqrt();
    if strength <= 0.0 || d >= KICK_REACH {
        return [0.0; 3];
    }
    let fade = (1.0 - smoothstep(KICK_FADE, KICK_REACH, d))
        * (1.0 - smoothstep(PULSE_LIFE - KICK_END, PULSE_LIFE, age));
    let tau = age - (d - RIPPLE_START).max(0.0) / KICK_SPEED;
    let a = KICK_SHARE * amplitude(tall) * strength;
    outward(root, a * h * h * spring(tau, tall) * fade)
}

/// `push` for JS (the e2e GPU check and the bound test), one axis at a time.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn foliage_push(
    axis: u32,
    root_x: f32,
    root_z: f32,
    tall: f32,
    h: f32,
    end: f32,
    age: f32,
    strength: f32,
) -> f32 {
    let offset = push([root_x, root_z], tall, h, end, age, strength);
    // Hostile input (never from Signal) gives 0, not NaN.
    offset
        .get(axis as usize)
        .copied()
        .filter(|v| v.is_finite())
        .unwrap_or(0.0)
}

/// Unfurl (Task 12f Step 5): plants under UNFURL_TALL open with the mids, the point at relative
/// height `h` rising by UNFURL_RISE x unfurl x h of its height (h x tall) and spreading out
/// from the stem by UNFURL_SPLAY x unfurl x h of its offset `rel` (x, z in metres, from the
/// root). Its own function rather than a `bend` argument: it needs the point's offset, which
/// the wind does not (Designed).
pub const UNFURL_TALL: f32 = 1.5;
pub const UNFURL_RISE: f32 = 0.18;
pub const UNFURL_SPLAY: f32 = 0.12;

pub fn open(rel: [f32; 2], tall: f32, h: f32, unfurl: f32) -> [f32; 3] {
    // Tall plants (and NaN) stay closed.
    if tall.is_nan() || tall >= UNFURL_TALL {
        return [0.0; 3];
    }
    let u = unit(unfurl) * h;
    [
        UNFURL_SPLAY * u * rel[0],
        UNFURL_RISE * u * h * tall,
        UNFURL_SPLAY * u * rel[1],
    ]
}

/// `open` for JS, one axis at a time.
#[unsafe(no_mangle)]
pub extern "C" fn foliage_open(
    axis: u32,
    rel_x: f32,
    rel_z: f32,
    tall: f32,
    h: f32,
    unfurl: f32,
) -> f32 {
    open([rel_x, rel_z], tall, h, unfurl)
        .get(axis as usize)
        .copied()
        .filter(|v| v.is_finite())
        .unwrap_or(0.0)
}

/// `kick` for JS, one axis at a time.
#[unsafe(no_mangle)]
pub extern "C" fn foliage_kick(
    axis: u32,
    root_x: f32,
    root_z: f32,
    tall: f32,
    h: f32,
    age: f32,
    strength: f32,
) -> f32 {
    let offset = kick([root_x, root_z], tall, h, age, strength);
    offset
        .get(axis as usize)
        .copied()
        .filter(|v| v.is_finite())
        .unwrap_or(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene_effects::{
        BREATH_LIFE, FLUTTER_PHASE, SceneEffects, WIND_PHASE, WIND_STRENGTH, breath_strength,
    };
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

    fn len(v: [f32; 3]) -> f32 {
        (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
    }

    /// Signed outward displacement (a plant on the +x axis).
    fn lobes(f: impl Fn(f32) -> f32, seconds: f32) -> (f32, f32, Vec<f32>) {
        let samples: Vec<f32> = (0..(seconds * 1000.0) as usize)
            .map(|i| f(i as f32 / 1000.0))
            .collect();
        let first = samples.iter().fold(0.0f32, |m, &x| m.max(x));
        let back = samples.iter().fold(0.0f32, |m, &x| m.max(-x));
        (first, back, samples)
    }

    #[test]
    fn spring_peaks_at_one_and_overshoots_little() {
        for tall in [0.15, 0.5, 1.0, 3.0, 8.0, 19.0] {
            let (first, back, _) = lobes(|t| spring(t, tall), 6.0);
            assert!((first - 1.0).abs() < 1e-3, "{tall}: {first}");
            assert!(back <= 0.35 * first, "{tall}: overshoot {back}");
            assert_eq!(spring(0.0, tall), 0.0);
            assert_eq!(spring(-0.5, tall), 0.0);
        }
    }

    #[test]
    fn ordinary_kick_spring_and_recovery() {
        for tall in [0.2, 1.0, 4.0, 12.0] {
            let a = amplitude(tall) * 0.6;
            let (first, back, samples) = lobes(|t| kick([1.8, 0.0], tall, 1.0, t, 0.6)[0], 2.5);
            assert!(
                first > 0.0 && first <= 0.25 * a + 1e-6,
                "{tall}: {first} vs {a}"
            );
            assert!(back <= 0.35 * first + 1e-6, "{tall}: {back}");
            assert!(
                samples[2000..].iter().all(|x| x.abs() < 0.005),
                "{tall} settles by 2 s"
            );
            // It ends at 0 with the pulse, continuously.
            assert!(kick([1.8, 0.0], tall, 1.0, PULSE_LIFE - 1e-4, 0.6)[0].abs() < 1e-3);
            assert!(
                samples
                    .windows(2)
                    .all(|w| (w[1] - w[0]).abs() < 0.01 * a.max(0.01) + 1e-4)
            );
            assert_eq!(kick([3.6, 0.0], tall, 1.0, 0.3, 0.6), [0.0; 3]);
        }
    }

    #[test]
    fn breath_spring_bounds() {
        let (end, strength) = (6.0, 1.0);
        for tall in [0.2, 1.0, 5.0, 15.0] {
            let a = amplitude(tall);
            for d in [1.0, 2.5, 4.0, 5.9, 6.1, 6.29] {
                let at = |age: f32| {
                    push(
                        [d, 0.0],
                        tall,
                        1.0,
                        end,
                        age,
                        breath_strength(age, strength),
                    )[0]
                };
                // Causality: nothing before the front arrives.
                let arrive = arrival(d, end);
                assert_eq!(at(arrive - 0.01).abs(), 0.0, "{tall} at {d}");
                let (first, back, samples) = lobes(at, BREATH_LIFE + 0.2);
                assert!(
                    first <= a + 1e-5 && first > 0.0,
                    "{tall} at {d}: {first} vs {a}"
                );
                assert!(back <= 0.35 * a + 1e-5, "{tall} at {d}: {back}");
                // 0 at BREATH_LIFE, continuously.
                let last = &samples[(BREATH_LIFE * 1000.0) as usize - 20..];
                assert!(
                    last.iter().all(|x| x.abs() < 0.01 * a.max(0.05)),
                    "{tall} at {d}"
                );
                assert!(at(BREATH_LIFE).abs() < 1e-6);
            }
            // The outer band fades to 0; beyond it nothing.
            let peak = |d: f32| {
                lobes(
                    |age| push([d, 0.0], tall, 1.0, end, age, breath_strength(age, 1.0))[0],
                    3.0,
                )
                .0
            };
            assert!(
                peak(end + 0.15) < 0.6 * peak(end - 0.01)
                    && peak(end + 0.29) < 0.05 * peak(end - 0.01)
            );
            assert_eq!(push([end + 0.31, 0.0], tall, 1.0, end, 1.0, 1.0), [0.0; 3]);
        }
        // In distance order: a nearer plant starts first.
        assert!(arrival(2.0, 6.0) < arrival(4.0, 6.0) && arrival(4.0, 6.0) < arrival(6.0, 6.0));
        assert!(
            (arrival(6.0, 6.0) - BREATH_TRAVEL).abs() < 1e-6 && arrival(9.0, 6.0) == BREATH_TRAVEL
        );
        // Outward and only at height.
        let p = push([-3.0, 4.0], 1.0, 1.0, 6.0, arrival(5.0, 6.0) + 0.05, 1.0);
        assert!(p[0] < 0.0 && p[2] > 0.0 && p[1] == 0.0);
        assert!(len(push([-3.0, 4.0], 1.0, 0.0, 6.0, 1.2, 1.0)) == 0.0);
    }

    #[test]
    fn push_and_kick_match_reference_values() {
        // Pinned from this formula; case 1 checked independently in Python (Task 12f, 4).
        let cases = [
            (
                push([2.0, 1.0], 0.8, 1.0, 5.0, 0.6, 0.9),
                [-0.028_938_9, 0.0, -0.014_469_45],
            ),
            (
                push([-3.0, 4.0], 15.0, 0.9, 6.5, 1.9, 0.7),
                [-0.017_405_34, 0.0, 0.023_207_12],
            ),
            (
                kick([1.5, 1.0], 0.8, 1.0, 0.3, 0.6),
                [0.003_979_186, 0.0, 0.002_652_79],
            ),
            (
                kick([-2.0, 1.0], 6.0, 0.8, 0.5, 1.0),
                [-0.085_960_22, 0.0, 0.042_980_11],
            ),
        ];
        for (got, want) in cases {
            for i in 0..3 {
                assert!((got[i] - want[i]).abs() < 1e-6, "{got:?} vs {want:?}");
            }
        }
    }

    #[test]
    fn unfurl_opens_small_plants_only() {
        let head = open([0.3, -0.2], 0.8, 1.0, 1.0);
        assert!((head[1] - 0.18 * 0.8).abs() < 1e-6, "{head:?}");
        assert!((head[0] - 0.12 * 0.3).abs() < 1e-6 && (head[2] + 0.12 * 0.2).abs() < 1e-6);
        // Halfway up: h of the rise of the point's own height (h x tall), h of the splay.
        let mid = open([0.3, 0.0], 0.8, 0.5, 1.0);
        assert!(
            (mid[1] - 0.18 * 0.5 * 0.5 * 0.8).abs() < 1e-6 && (mid[0] - 0.06 * 0.3).abs() < 1e-6
        );
        assert_eq!(open([0.3, 0.2], 3.0, 1.0, 1.0), [0.0; 3]);
        assert_eq!(open([0.3, 0.2], 0.8, 1.0, 0.0), [0.0; 3]);
        assert_eq!(open([0.3, 0.2], 0.8, 0.0, 1.0), [0.0; 3]);
        assert_eq!(foliage_open(1, 0.3, 0.2, f32::NAN, 1.0, 1.0), 0.0);
        assert_eq!(foliage_open(9, 0.3, 0.2, 0.8, 1.0, 1.0), 0.0);
    }
}
