use super::*;

const FALLBACK: [f32; 3] = [0.0, 1.55, 0.0];

/// The values a test feeds: song intensity, the fireflies level, wind and the frame's forward.
#[derive(Clone, Copy)]
struct Music {
    intensity: f32,
    fireflies: f32,
    wind: f32,
}
const CALM: Music = Music {
    intensity: 0.1,
    fireflies: 0.6,
    wind: 0.3,
};
const LOUD: Music = Music {
    intensity: 0.6,
    fireflies: 0.6,
    wind: 0.3,
};

fn swarm() -> Box<Swarm> {
    Box::new(Swarm::new(427, FALLBACK))
}

impl Swarm {
    fn set(&mut self, m: Music, forward: f32, t: f32) {
        self.values[INTENSITY] = m.intensity;
        self.values[FIREFLIES] = m.fireflies;
        self.values[WIND_STRENGTH] = m.wind;
        self.values[FORWARD] = forward;
        self.values[JUMPED] = 0.0;
        // The wind and flutter clocks move as Signal's would.
        self.values[WIND_PHASE] = (1.3 * t) % std::f32::consts::TAU;
        self.values[FLUTTER_PHASE] = (7.5 * t) % std::f32::consts::TAU;
    }

    fn pos(&self, i: usize) -> [f32; 3] {
        self.output[i * 16 + 12..i * 16 + 15].try_into().unwrap()
    }

    fn brightness(&self, i: usize) -> f32 {
        self.output[SWARM_MAX * 16 + i * 3] / 2.0
    }
}

/// Play `seconds` at `hz` from song time `t0`; returns the song time reached. `each` sees
/// every frame's output.
fn play(
    s: &mut Swarm,
    m: Music,
    t0: f32,
    seconds: f32,
    hz: f32,
    mut each: impl FnMut(&Swarm),
) -> f32 {
    let dt = 1.0 / hz;
    let frames = (seconds * hz).round() as usize;
    let mut t = t0;
    for _ in 0..frames {
        t += dt;
        s.set(m, dt, t);
        s.step(true, false, SWARM_MAX);
        each(s);
    }
    t
}

/// Eight perches in a ring 4 m out, behind Titania (clear of the lenses).
fn with_perches(s: &mut Swarm) {
    let rows: Vec<f32> = (0..8)
        .flat_map(|i| {
            let a = std::f32::consts::PI + (i as f32 - 3.5) * 0.25;
            let (x, z) = (4.0 * a.sin(), 4.0 * a.cos());
            [x, 0.6, z, x, z, 0.65, 1.0, 0.3]
        })
        .collect();
    s.perch_input = rows;
    assert_eq!(s.commit_perches(8), 8);
}

#[test]
fn fireflies_roam_beyond_their_old_orbit() {
    let mut s = swarm();
    play(&mut s, CALM, 0.0, 60.0, 60.0, |_| {});
    // From each firefly's own spawn point (its home; a respawn sets a new one).
    let far = (0..SWARM_MAX)
        .filter(|&i| length(sub(s.flies[i].pos, s.flies[i].home)) > 1.5)
        .count();
    assert!(far as f32 >= 0.7 * SWARM_MAX as f32, "{far}");
}

#[test]
fn a_firefly_leaving_the_area_respawns_inside_it() {
    let mut s = swarm();
    play(&mut s, CALM, 0.0, 1.0, 60.0, |_| {});
    s.flies[7].pos = [10.5, 1.5, -2.0];
    let mut dark_at = None;
    let mut t = 1.0;
    for frame in 0..90 {
        t = play(&mut s, CALM, t, 1.0 / 60.0, 60.0, |s| {
            let live = (0..SWARM_MAX)
                .filter(|&i| s.flies[i].pos.iter().all(|x| x.is_finite()))
                .count();
            assert_eq!(live, SWARM_MAX);
        });
        if dark_at.is_none() && s.brightness(7) == 0.0 {
            dark_at = Some(frame);
        }
    }
    assert!(
        dark_at.is_some_and(|f| f as f32 / 60.0 <= 0.6),
        "{dark_at:?}"
    );
    assert!(matches!(s.mode(7), Mode::Spawning | Mode::Flying));
    assert!(inside_area(s.pos(7), true), "{:?}", s.pos(7));
    assert!(s.brightness(7) > 0.0, "fading in");
}

#[test]
fn no_visible_firefly_enters_the_camera_clearance() {
    for perches in [false, true] {
        clearance_holds(perches);
    }
}

/// A grid of candidate perches over the whole clearing; Rust keeps the valid ones, many of
/// them just outside the camera band, so landings head close past it.
fn perch_grid(s: &mut Swarm) {
    let rows: Vec<f32> = (0..24)
        .flat_map(|a| (0..8).map(move |r| (a, r)))
        .flat_map(|(a, r)| {
            let (angle, radius) = (a as f32 * std::f32::consts::TAU / 24.0, 1.5 + r as f32);
            let (x, z) = (radius * angle.sin(), radius * angle.cos());
            [x, 0.5, z, x, z, 0.55, 1.0, 0.0]
        })
        .collect();
    s.perch_input = rows;
    assert!(s.commit_perches(192) > 8);
}

fn clearance_holds(perches: bool) {
    let mut s = swarm();
    if perches {
        perch_grid(&mut s);
    }
    // Breaths at full strength and reach first: their pushes head outward through the camera
    // side of the clearing.
    let mut t = 0.0;
    for _ in 0..4 {
        t = play_breath(&mut s, LOUD, t, 6.0, 60.0, 0.5, 1.0, 6.5, |s| {
            for i in 0..SWARM_MAX {
                if s.brightness(i) > 0.0 {
                    let d = clear(s.pos(i));
                    assert!(d >= CAMERA_CLEAR - 0.35, "breath: firefly {i} at {d}");
                }
            }
        });
    }
    for (m, seconds) in [
        (CALM, 40.0),
        (LOUD, 40.0),
        (
            Music {
                intensity: 1.0,
                ..LOUD
            },
            40.0,
        ),
        (CALM, 40.0),
    ] {
        t = play(&mut s, m, t, seconds, 60.0, |s| {
            for i in 0..SWARM_MAX {
                if s.brightness(i) > 0.0 {
                    let d = clear(s.pos(i));
                    assert!(d >= CAMERA_CLEAR - 0.35, "firefly {i} at {d}");
                }
            }
        });
    }
}

#[test]
fn perches_outside_the_area_or_in_the_camera_band_are_refused() {
    let mut s = swarm();
    #[rustfmt::skip]
    let rows = [
        [-3.0, 0.2, -3.0, -3.0, -3.0, 0.25, 1.0, 0.0], // under the floor
        [-3.0, 3.8, -3.0, -3.0, -3.0, 3.85, 1.0, 0.0], // over the ceiling
        [-11.0, 1.0, 0.0, -11.0, 0.0, 1.05, 1.0, 0.0], // beyond the edge
        [-3.0, 1.0, -3.0, -3.0, -3.0, 1.05, 1.0, 0.0], // kept
    ];
    s.perch_input = rows.concat();
    assert_eq!(s.commit_perches(4), 1);
    assert_eq!(s.perches[0].rest, [-3.0, 1.0, -3.0]);
    // In the camera band (from_cameras <= CAMERA_CLEAR + REPEL_MARGIN).
    let near = [-2.6, 1.0, 7.2];
    assert!(clear(near) <= CAMERA_CLEAR + REPEL_MARGIN);
    s.perch_input = [near[0], near[1], near[2], near[0], near[2], 1.05, 1.0, 0.0].to_vec();
    assert_eq!(s.commit_perches(1), 0);
}

#[test]
fn same_inputs_same_swarm() {
    let (mut a, mut b) = (swarm(), swarm());
    play(&mut a, CALM, 0.0, 10.0, 60.0, |_| {});
    play(&mut b, CALM, 0.0, 10.0, 60.0, |_| {});
    assert_eq!(a.output[..], b.output[..]);
}

#[test]
fn refresh_rate_does_not_change_flight() {
    let run = |hz: f32| {
        let mut s = swarm();
        play(&mut s, LOUD, 0.0, 5.0, hz, |_| {});
        s
    };
    let base = run(60.0);
    for hz in [30.0, 144.0] {
        let other = run(hz);
        for i in 0..SWARM_MAX {
            let d = length(sub(base.pos(i), other.pos(i)));
            assert!(d < 0.05, "{hz} Hz firefly {i}: {d}");
        }
    }
}

#[test]
fn unstepped_frames_freeze_everything() {
    let mut s = swarm();
    with_perches(&mut s);
    play(&mut s, CALM, 0.0, 20.0, 60.0, |_| {});
    let before = s.output;
    s.values[FORWARD] = 1.0 / 60.0; // a stale forward left in the buffer
    for _ in 0..60 {
        s.step(false, false, SWARM_MAX);
    }
    assert_eq!(before[..], s.output[..]);
}

/// A 3 s stall in each transient: flight advances by MAX_DEBT at most, nothing catches up,
/// lifetimes age by the whole stall.
#[test]
fn a_stall_replays_nothing() {
    let mut s = swarm();
    play(&mut s, LOUD, 0.0, 2.0, 60.0, |_| {});
    s.flies[3].pos = [12.0, 1.0, 0.0]; // leaving: Fading next frame
    for k in 0..4 {
        s.pollen[k] = Pollen {
            pos: [2.0, 0.5, -3.0],
            vel: [0.0; 3],
            life: 2.0,
            span: 2.0,
            crossed: false,
        };
    }
    s.wisps[0].life = 1.5;
    let t = play(&mut s, LOUD, 2.0, 1.0 / 60.0, 60.0, |_| {});
    assert_eq!(s.mode(3), Mode::Fading);
    let before: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].pos).collect();
    let homes: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].home).collect();
    let time = s.time;
    // Perches and full mids: the stall must not emit the pollen of its retained time either.
    with_perches(&mut s);
    s.values[UNFURL] = 1.0;
    s.set(LOUD, 3.0, t + 3.0);
    s.step(true, false, SWARM_MAX);
    assert!(
        s.time - time <= MAX_DEBT + 1e-4,
        "flight advanced {}",
        s.time - time
    );
    for i in 0..SWARM_MAX {
        // A firefly whose fade ended in the stall respawned elsewhere (asserted for 3 below).
        if s.flies[i].home == homes[i] {
            let moved = length(sub(s.flies[i].pos, before[i]));
            assert!(moved <= 2.0 * MAX_DEBT, "{i}: {moved}");
        }
    }
    // Fading 0.5 s then Spawning 0.5 s both end inside the 3 s stall.
    assert_eq!((s.mode(3), s.flies[3].timer), (Mode::Flying, 0.0));
    assert!(s.pollen.iter().all(|m| m.life == 0.0) && s.wisps[0].life == 0.0);
    let after = s.time;
    play(&mut s, LOUD, t + 3.0, 1.0 / 60.0, 60.0, |_| {});
    assert!(s.time - after <= 1.0 / 60.0 + DT, "no catch-up burst");
}

#[test]
fn seek_keeps_positions_reseed_moves_them() {
    let mut s = swarm();
    play(&mut s, CALM, 0.0, 5.0, 60.0, |_| {});
    let before: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.pos(i)).collect();
    s.flies[5].crossed = 1;
    s.wisps[1].life = 1.0;
    // A Rust-detected loop wrap: jumped, forward 0.
    s.values[JUMPED] = 1.0;
    s.values[FORWARD] = 0.0;
    s.step(true, false, SWARM_MAX);
    assert!((0..SWARM_MAX).all(|i| s.pos(i) == before[i]));
    assert_eq!((s.flies[5].crossed, s.wisps[1].life), (0, 0.0));
    s.reseed(427);
    s.values[JUMPED] = 0.0;
    s.step(true, false, SWARM_MAX);
    assert!((0..SWARM_MAX).any(|i| s.pos(i) != before[i]));
    assert_eq!(s.pos(0), s.flies[0].home, "back at the seeded start");
}

#[test]
fn calm_fireflies_perch_on_the_moving_plant_and_take_off() {
    let mut s = swarm();
    with_perches(&mut s);
    let mut most = 0;
    play(&mut s, CALM, 0.0, 20.0, 60.0, |s| {
        let mut perched = 0;
        for i in 0..SWARM_MAX {
            if s.mode(i) == Mode::Perched {
                perched += 1;
                let p = s.perches[s.flies[i].perch as usize];
                let b = bend(
                    p.root,
                    p.tall,
                    p.h,
                    p.k,
                    s.values[WIND_PHASE],
                    s.values[WIND_STRENGTH],
                    s.values[FLUTTER_PHASE],
                );
                let head = add(p.rest, b, 1.0);
                assert!(length(sub(s.pos(i), head)) <= PERCH_LIFT + 1e-4);
            }
        }
        most = most.max(perched);
    });
    let perched = (0..SWARM_MAX)
        .filter(|&i| s.mode(i) == Mode::Perched)
        .count();
    assert!(
        perched >= 3 && perched as f32 <= 0.3 * SWARM_MAX as f32,
        "{perched} (most {most})"
    );
    play(&mut s, LOUD, 20.0, 3.0, 60.0, |_| {});
    assert!((0..SWARM_MAX).all(|i| !matches!(s.mode(i), Mode::Perched | Mode::Landing)));
}

#[test]
fn landing_reaches_the_perch() {
    for hz in [30.0, 60.0, 144.0] {
        let mut s = swarm();
        with_perches(&mut s);
        // One firefly 4 m from perch 0, chosen at once; the flow at its strongest calm speed.
        let target = s.perches[0].rest;
        s.flies[0].pos = add(target, [0.0, 2.0, 3.46], 1.0);
        s.flies[0].mode = Mode::Landing;
        s.flies[0].perch = 0;
        s.perches[0].taken = true;
        let calm_max = Music {
            intensity: CALM_INTENSITY - 0.01,
            ..CALM
        };
        let mut landed = None;
        let mut t = 0.0;
        for frame in 0..(12.0 * hz) as usize {
            t = play(&mut s, calm_max, t, 1.0 / hz, hz, |_| {});
            if s.mode(0) == Mode::Perched {
                landed = Some(frame);
                break;
            }
        }
        assert!(landed.is_some(), "{hz} Hz: still {:?}", s.mode(0));
    }
}

#[test]
fn zero_perches_and_fallback_anchors_work() {
    let mut s = swarm();
    play(&mut s, CALM, 0.0, 20.0, 60.0, |_| {});
    assert!((0..SWARM_MAX).all(|i| !matches!(s.mode(i), Mode::Perched | Mode::Landing)));
    assert_eq!(s.anchors, [FALLBACK; 3]);
    assert_eq!(s.commit_perches(5), 0, "no input rows");
}

#[test]
fn non_finite_pose_keeps_fallback() {
    let mut s = swarm();
    s.anchor_input = [0.4, 0.0, 0.3, 0.1, -0.4, 0.0, 0.3, 0.1, -0.3, 0.6, 0.0, 0.1];
    s.set_pose([0.0, f32::NAN, 0.0], [0.0; 3]);
    s.step(false, false, SWARM_MAX);
    assert_eq!(s.anchors, [FALLBACK; 3]);
    s.anchor_input[4] = f32::INFINITY;
    s.set_pose([0.0, 2.0, 0.0], [0.0; 3]);
    s.step(false, false, SWARM_MAX);
    assert_eq!(s.anchors, [FALLBACK; 3]);
    s.anchor_input[4] = -0.4;
    s.set_pose([0.0, 2.0, 0.0], [0.0, std::f32::consts::FRAC_PI_2, 0.0]);
    s.values[HOVER] = 0.1;
    s.step(false, false, SWARM_MAX);
    // A quarter turn about y takes local +x to world -z; the float lifts it.
    let a = s.anchors[0];
    assert!(
        (a[0] - 0.3).abs() < 1e-5 && (a[1] - 2.1).abs() < 1e-5 && (a[2] + 0.4).abs() < 1e-5,
        "{a:?}"
    );
}

#[test]
fn reduced_motion_holds_positions() {
    let mut s = swarm();
    with_perches(&mut s);
    let t = play(&mut s, CALM, 0.0, 25.0, 60.0, |_| {});
    // One leaves early enough to be Spawning, one late enough to be Fading.
    s.flies[10].pos = [11.0, 1.0, 0.0];
    let t = play(&mut s, CALM, t, 0.6, 60.0, |_| {});
    s.flies[9].pos = [11.0, 1.0, 0.0];
    let t = play(&mut s, CALM, t, 0.1, 60.0, |_| {});
    s.pollen[0] = Pollen {
        pos: [1.0, 1.0, -3.0],
        vel: [0.0, 0.1, 0.0],
        life: 3.0,
        span: 3.0,
        crossed: false,
    };
    // One firefly mid-landing too, so every mode is held.
    let mut modes: Vec<Mode> = (0..SWARM_MAX).map(|i| s.mode(i)).collect();
    if !modes.contains(&Mode::Landing) {
        let sitter = (0..SWARM_MAX)
            .find(|&i| s.mode(i) == Mode::Perched)
            .unwrap();
        s.flies[sitter].mode = Mode::Landing;
        s.flies[sitter].timer = 0.2;
        s.flies[sitter].pos[1] += 0.5;
        s.step(false, false, SWARM_MAX); // show it
    }
    modes = (0..SWARM_MAX).map(|i| s.mode(i)).collect();
    for mode in [
        Mode::Flying,
        Mode::Landing,
        Mode::Perched,
        Mode::Fading,
        Mode::Spawning,
    ] {
        assert!(modes.contains(&mode), "{mode:?} is covered");
    }
    let held = s.output;
    let flies: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.pos(i)).collect();
    // Signal holds its clocks with reduced motion: only the forward keeps coming.
    let clocks = (s.values[WIND_PHASE], s.values[FLUTTER_PHASE]);
    for _ in 0..120 {
        s.values[FORWARD] = 1.0 / 60.0;
        (s.values[WIND_PHASE], s.values[FLUTTER_PHASE]) = clocks;
        s.step(true, true, SWARM_MAX);
        assert!((0..SWARM_MAX).all(|i| s.pos(i) == flies[i]));
        assert_eq!(s.output[MOTES_AT..], held[MOTES_AT..]);
    }
    // Off again: nothing jumps.
    play(&mut s, CALM, t + 2.0, 1.0 / 60.0, 60.0, |_| {});
    for (i, held) in flies.iter().enumerate() {
        assert!(length(sub(s.pos(i), *held)) < 0.1, "{i} jumped");
    }
}

#[test]
fn hostile_input_stays_finite() {
    let mut s = Box::new(Swarm::new(0, [f32::NAN; 3]));
    for v in [f32::NAN, f32::INFINITY, -1.0, 100.0] {
        s.values.fill(v);
        s.step(true, false, 100_000);
        s.step(true, true, 100_000);
        assert!(s.output.iter().all(|x| x.is_finite()), "{v}");
    }
}

#[test]
fn steady_music_gives_steady_fog_lights() {
    let mut s = swarm();
    let mut last: Option<[[f32; 4]; SWARM_LIGHTS]> = None;
    play(&mut s, CALM, 0.0, 10.0, 60.0, |s| {
        let now: [[f32; 4]; SWARM_LIGHTS] = core::array::from_fn(|n| {
            let at = SWARM_MAX * 19 + n * 4;
            s.output[at..at + 4].try_into().unwrap()
        });
        for n in 0..SWARM_LIGHTS {
            assert_eq!(&now[n][..3], &s.pos(n)[..], "light {n} is firefly {n}");
            if let Some(prev) = last {
                // A light moves smoothly, or jumps only while dark (a respawn).
                let moved = length(sub(
                    [now[n][0], now[n][1], now[n][2]],
                    [prev[n][0], prev[n][1], prev[n][2]],
                ));
                let dark = 0.02 * CALM.fireflies;
                assert!(
                    moved < 0.05 || now[n][3] < dark || prev[n][3] < dark,
                    "light {n} jumped"
                );
            }
        }
        last = Some(now);
    });
    s.step(false, false, 2);
    let at = SWARM_MAX * 19;
    assert_eq!(
        (s.output[at + 2 * 4 + 3], s.output[at + 3 * 4 + 3]),
        (0.0, 0.0),
        "only drawn fireflies light"
    );
}

/// A landing whose straight path to its perch runs through the camera's clearance: the
/// firefly gives the perch up and the repulsion takes it round.
#[test]
fn a_landing_never_cuts_through_the_camera_clearance() {
    // The clearance covers the camera's side of the clearing (x < 3, z > 1); these two sit
    // either side of it at z = 2, so the straight path runs through it.
    let (perch, start) = ([5.0f32, 1.2, 2.0], [-9.0f32, 1.2, 2.0]);
    let ok = |q: [f32; 3]| clear(q) > CAMERA_CLEAR + REPEL_MARGIN && inside_area(q, true);
    assert!(ok(perch) && ok(start), "{} {}", clear(perch), clear(start));
    let deepest = (0..=28)
        .map(|k| clear([-9.0 + k as f32 * 0.5, 1.2, 2.0]))
        .fold(f64::MAX, f64::min);
    assert!(
        deepest < CAMERA_CLEAR - 0.35,
        "the path crosses inside: {deepest}"
    );
    for hz in [30.0, 60.0, 144.0] {
        let mut s = swarm();
        s.perch_input = vec![
            perch[0],
            perch[1],
            perch[2],
            perch[0],
            perch[2],
            perch[1] + 0.05,
            1.0,
            0.0,
        ];
        assert_eq!(s.commit_perches(1), 1);
        s.flies[0].pos = start;
        (s.flies[0].mode, s.flies[0].perch) = (Mode::Landing, 0);
        s.perches[0].taken = true;
        let calm = Music { wind: 0.1, ..CALM };
        let mut gave_up = false;
        play(&mut s, calm, 0.0, 12.0, hz, |s| {
            gave_up |= s.mode(0) == Mode::Flying;
            if s.brightness(0) > 0.0 {
                let d = clear(s.pos(0));
                assert!(d >= CAMERA_CLEAR - 0.35, "{hz} Hz at {d}");
            }
        });
        assert!(gave_up, "{hz} Hz: the crossing was not detected");
    }
}

/// Play `seconds` at `hz` with a breath of `strength` reaching `end`, launched `at` s in
/// (song time from `t0`): the values Signal would give.
#[allow(clippy::too_many_arguments)]
fn play_breath(
    s: &mut Swarm,
    m: Music,
    t0: f32,
    seconds: f32,
    hz: f32,
    at: f32,
    strength: f32,
    end: f32,
    mut each: impl FnMut(&Swarm),
) -> f32 {
    use crate::scene_effects::{BREATH_LIFE, breath_radius, breath_strength};
    let dt = 1.0 / hz;
    let mut t = t0;
    for k in 0..(seconds * hz).round() as usize {
        t += dt;
        s.set(m, dt, t);
        let age = k as f32 * dt - at;
        let live = (0.0..BREATH_LIFE).contains(&age);
        s.values[BREATH_RADIUS] = if live { breath_radius(age, end) } else { 0.0 };
        s.values[BREATH_AGE] = if live { age } else { 0.0 };
        s.values[BREATH_STRENGTH] = if live {
            breath_strength(age, strength)
        } else {
            0.0
        };
        s.step(true, false, SWARM_MAX);
        each(s);
    }
    t
}

#[test]
fn one_impulse_per_crossing_then_return() {
    for hz in [30.0, 60.0, 144.0] {
        let mut s = swarm();
        s.flow_gain = 0.0;
        // One firefly at rest at its home, 5 m behind the rock; the rest out of the front's way.
        for i in 1..SWARM_MAX {
            s.flies[i].pos = [9.0, 2.0, 0.0];
            s.flies[i].home = s.flies[i].pos;
            s.flies[i].crossed = 1;
        }
        let start = [0.0, 1.5, -5.0];
        (s.flies[0].pos, s.flies[0].home, s.flies[0].vel) = (start, start, [0.0; 3]);
        let (mut pushes, mut peak, mut fastest) = (0, 0.0f32, 0.0f32);
        let mut at_3s = None;
        let mut last_back = 0.0f32;
        let mut frames = 0;
        // Dim (below CURRENT_LEVEL): no current takes it away after the push.
        let dim = Music {
            fireflies: 0.1,
            ..CALM
        };
        play_breath(&mut s, dim, 0.0, 4.0, hz, 0.1, 1.0, 6.5, |s| {
            frames += 1;
            let f = s.flies[0];
            if f.back_left > last_back {
                pushes += 1;
                assert_eq!(f.back, start, "pushed from where it was");
            }
            last_back = f.back_left;
            peak = peak.max(length(sub(f.pos, start)));
            fastest = fastest.max(length(f.vel));
            if frames as f32 / hz >= 3.1 && at_3s.is_none() {
                at_3s = Some(length(sub(f.pos, start)));
            }
        });
        assert_eq!(pushes, 1, "{hz} Hz");
        assert!(fastest <= IMPULSE_MAX + 1e-4, "{hz} Hz: {fastest}");
        assert!(peak >= 0.4, "{hz} Hz: peak {peak}");
        assert!(
            at_3s.unwrap() <= 0.3,
            "{hz} Hz: {at_3s:?} 3 s after the push"
        );
    }
}

#[test]
fn the_swarm_scatters_and_settles_with_the_flow_on() {
    // Two identical swarms, one breathed on: the gap between them is the breath alone.
    let mut s = swarm();
    let t = play(&mut s, LOUD, 0.0, 10.0, 60.0, |_| {});
    let mut calm = swarm();
    play(&mut calm, LOUD, 0.0, 10.0, 60.0, |_| {});
    let mean = |s: &Swarm| {
        (0..SWARM_MAX)
            .map(|i| s.flies[i].pos[0].hypot(s.flies[i].pos[2]))
            .sum::<f32>()
            / SWARM_MAX as f32
    };
    let before = mean(&s);
    let mut trace: Vec<Vec<[f32; 3]>> = vec![];
    let mut at = None;
    play_breath(&mut s, LOUD, t, 4.0, 60.0, 0.0, 1.0, 6.5, |s| {
        trace.push((0..SWARM_MAX).map(|i| s.flies[i].pos).collect());
        if trace.len() == 210 {
            at = Some(mean(s));
        }
    });
    let mut k = 0;
    let mut gap = vec![0.0f32; SWARM_MAX];
    play(&mut calm, LOUD, t, 4.0, 60.0, |c| {
        for i in 0..SWARM_MAX {
            gap[i] = gap[i].max(length(sub(trace[k][i], c.flies[i].pos)));
        }
        k += 1;
    });
    let pushed: Vec<usize> = (0..SWARM_MAX)
        .filter(|&i| s.flies[i].crossed == 1)
        .collect();
    assert!(pushed.len() > 50, "{}", pushed.len());
    let scatter = pushed.iter().map(|&i| gap[i]).sum::<f32>() / pushed.len() as f32;
    assert!(
        scatter >= 0.3,
        "they scatter: {scatter} m from where they would have been"
    );
    assert!(at.unwrap() <= 1.25 * before, "{before} -> {at:?} at 3.5 s");
}

#[test]
fn the_breath_lifts_perched_fireflies_and_sends_out_the_wisps() {
    let mut s = swarm();
    with_perches(&mut s);
    let t = play(&mut s, CALM, 0.0, 25.0, 60.0, |_| {});
    let perched: Vec<usize> = (0..SWARM_MAX)
        .filter(|&i| s.mode(i) == Mode::Perched)
        .collect();
    assert!(!perched.is_empty());
    let anchors = s.anchors;
    let mut first = None;
    let mut lit_until = 0;
    let mut frames = 0;
    play_breath(&mut s, CALM, t, 2.5, 60.0, 0.0, 0.8, 6.5, |s| {
        frames += 1;
        if first.is_none() {
            first = Some(s.wisps.map(|w| w.points[0]));
        }
        if s.wisps.iter().any(|w| w.life > 0.0) {
            lit_until = frames;
        }
    });
    assert!(
        perched.iter().all(|&i| s.mode(i) != Mode::Perched),
        "the front lifted them"
    );
    // The wisps start at the anchors, travel outward and are gone by WISP_LIFE.
    let first = first.unwrap();
    for w in 0..WISPS {
        assert!(length(sub(first[w], anchors[w])) < 0.05, "{w}");
    }
    assert!(
        (lit_until as f32 / 60.0 - WISP_LIFE).abs() < 0.05,
        "{lit_until}"
    );
    let mut s2 = swarm();
    play_breath(&mut s2, CALM, 0.0, 0.8, 60.0, 0.0, 0.8, 6.5, |_| {});
    for w in &s2.wisps {
        let (head, from) = (w.points[0], s2.anchors[0]);
        assert!(
            head[0].hypot(head[2]) > from[0].hypot(from[2]) + 0.4,
            "outward: {head:?}"
        );
    }
    // A seek clears them; reduced motion holds them.
    let mut s3 = swarm();
    play_breath(&mut s3, CALM, 0.0, 0.5, 60.0, 0.0, 0.8, 6.5, |_| {});
    let held = s3.output;
    s3.step(true, true, SWARM_MAX);
    assert_eq!(s3.output[MOTES_AT..], held[MOTES_AT..]);
    s3.clear_transients();
    s3.step(false, false, SWARM_MAX);
    assert_eq!(s3.output[SWARM_LEN - 1], 0.0, "no mote alive");
}

#[test]
fn a_breath_inside_a_stall_pushes_nobody() {
    let mut s = swarm();
    let t = play(&mut s, CALM, 0.0, 2.0, 60.0, |_| {});
    let before: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].vel).collect();
    // One 2 s frame: the breath launched and ran its front out inside it.
    s.set(CALM, 2.0, t + 2.0);
    s.values[BREATH_RADIUS] = 6.0;
    s.values[BREATH_AGE] = 1.9;
    s.values[BREATH_STRENGTH] = 0.9;
    s.step(true, false, SWARM_MAX);
    assert!((0..SWARM_MAX).all(|i| s.flies[i].back_left == 0.0));
    assert!(s.wisps.iter().all(|w| w.life == 0.0));
    let _ = before;
}

/// Every firefly the front passes is pushed: ahead of it at launch (radius >= 1.5) and behind
/// it when it reaches its end means it was crossed, whatever the flight did in between.
#[test]
fn the_front_misses_no_firefly_it_passes() {
    for hz in [30.0, 60.0, 144.0] {
        let mut s = swarm();
        let t = play(&mut s, LOUD, 0.0, 8.0, hz, |_| {});
        let ahead: Vec<bool> = (0..SWARM_MAX)
            .map(|i| s.flies[i].pos[0].hypot(s.flies[i].pos[2]) >= 1.5 && s.mode(i) == Mode::Flying)
            .collect();
        let homes: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].home).collect();
        // The flies when the front first reaches its end (it stops there).
        let mut arrived: Option<Vec<Fly>> = None;
        play_breath(&mut s, LOUD, t, 1.8, hz, 0.0, 1.0, 6.5, |s| {
            if arrived.is_none() && s.values[BREATH_AGE] >= crate::scene_effects::BREATH_TRAVEL {
                arrived = Some(s.flies.to_vec());
            }
        });
        let arrived = arrived.unwrap();
        let mut missed = vec![];
        for i in 0..SWARM_MAX {
            let f = arrived[i];
            let behind = f.pos[0].hypot(f.pos[2]) < 6.5;
            if ahead[i] && f.home == homes[i] && f.mode == Mode::Flying && behind && f.crossed == 0
            {
                missed.push(i);
            }
        }
        assert!(missed.is_empty(), "{hz} Hz: {missed:?}");
    }
}

#[test]
fn a_perched_firefly_rides_the_kick_and_the_breath() {
    let mut s = swarm();
    let rows = [0.0, 0.6, -2.5, 0.0, -2.5, 0.65, 1.0, 0.0].to_vec();
    s.perch_input = rows;
    assert_eq!(s.commit_perches(1), 1);
    (s.flies[0].mode, s.flies[0].perch) = (Mode::Perched, 0);
    s.perches[0].taken = true;
    let rest = |s: &Swarm| s.perch_head(0);
    s.set(CALM, 1.0 / 60.0, 1.0);
    let still = rest(&s);
    // An ordinary pulse 0.3 s old at full strength: the tip moves, the firefly with it.
    s.values[PULSE_AGE[0]] = 0.3;
    s.values[PULSE_STRENGTH[0]] = 1.0;
    s.step(true, false, SWARM_MAX);
    let p = s.perches[0];
    let k = kick(p.root, p.tall, p.h, 0.3, 1.0);
    assert!(length(k) > 0.01, "{k:?}");
    let want = add(still, k, 1.0);
    assert!(
        length(sub(s.pos(0), want)) < 1e-5,
        "{:?} vs {want:?}",
        s.pos(0)
    );
    // And the breath's push.
    s.values[PULSE_STRENGTH[0]] = 0.0;
    s.values[BREATH_END] = 6.0;
    s.values[BREATH_AGE] = crate::foliage::arrival(2.5, 6.0) + 0.1;
    s.values[BREATH_STRENGTH] = 0.8;
    s.values[BREATH_RADIUS] = 2.6;
    s.flies[0].crossed = 1; // already crossed: watch the perch only
    s.front_on = true;
    s.front_age = 0.0;
    let pushed = push(p.root, p.tall, p.h, 6.0, s.values[BREATH_AGE], 0.8);
    assert!(length(pushed) > 0.01);
    assert!(length(sub(s.perch_head(0), add(still, pushed, 1.0))) < 1e-5);
}

#[test]
fn a_stall_ends_the_return_steering() {
    let mut s = swarm();
    let t = play(&mut s, CALM, 0.0, 2.0, 60.0, |_| {});
    let t = play_breath(&mut s, CALM, t, 1.0, 60.0, 0.0, 1.0, 6.5, |_| {});
    let steering = (0..SWARM_MAX)
        .filter(|&i| s.flies[i].back_left > 0.0)
        .count();
    assert!(steering > 50, "{steering}");
    // A 4 s stall: the 3 s return is over inside it.
    s.set(CALM, 4.0, t + 4.0);
    s.step(true, false, SWARM_MAX);
    assert!((0..SWARM_MAX).all(|i| s.flies[i].back_left == 0.0));
}

#[test]
fn pollen_rises_with_mids_from_perches() {
    let live = |s: &Swarm| s.pollen.iter().filter(|m| m.life > 0.0).count();
    let mut s = swarm();
    with_perches(&mut s);
    s.values[UNFURL] = 0.0;
    let t = play(&mut s, CALM, 0.0, 5.0, 60.0, |_| {});
    assert!(live(&s) <= 3, "{}", live(&s));
    // Mids at 0.7: unfurl 0.7^0.8 settles near 0.75.
    s.values[UNFURL] = 0.75;
    let mut born: Vec<(usize, [f32; 3])> = vec![];
    let mut nearest = 0.0f32;
    let mut was = [0.0f32; POLLEN_MAX];
    let t = play(&mut s, CALM, t, 5.0, 60.0, |s| {
        for (k, m) in s.pollen.iter().enumerate() {
            if m.life > was[k] {
                born.push((k, m.pos));
                // Against the heads as the wind bends them this frame.
                let near = (0..s.perch_count)
                    .map(|i| length(sub(s.perch_head(i), m.pos)))
                    .fold(f32::MAX, f32::min);
                nearest = nearest.max(near);
            }
            was[k] = m.life;
        }
    });
    assert!(live(&s) >= 60, "{}", live(&s));
    // Each mote starts at a perch head (within 0.1 m, one frame of drift included).
    assert!(nearest < 0.1, "{nearest}");
    // And rises: each live mote is above where it was born.
    let mut risen = 0;
    for &(k, p) in born.iter().rev() {
        if s.pollen[k].life > 0.0 && s.pollen[k].life < POLLEN_LIFE - 0.5 {
            assert!(
                s.pollen[k].pos[1] > p[1],
                "{k}: {:?} from {p:?}",
                s.pollen[k].pos
            );
            risen += 1;
        }
        if risen > 40 {
            break;
        }
    }
    assert!(risen > 20);
    // No perches: no pollen.
    let mut bare = swarm();
    bare.values[UNFURL] = 1.0;
    play(&mut bare, CALM, t, 5.0, 60.0, |_| {});
    assert_eq!(live(&bare), 0);
}

#[test]
fn the_breath_pushes_the_pollen_once() {
    let mut s = swarm();
    with_perches(&mut s);
    s.values[UNFURL] = 1.0;
    let t = play(&mut s, CALM, 0.0, 3.0, 60.0, |_| {});
    s.values[UNFURL] = 0.0;
    let before: Vec<[f32; 3]> = s.pollen.iter().map(|m| m.pos).collect();
    play_breath(&mut s, CALM, t, 1.6, 60.0, 0.0, 1.0, 6.5, |_| {});
    // The perches are 4 m out: every live mote there was crossed and moved outward.
    let pushed: Vec<usize> = (0..POLLEN_MAX)
        .filter(|&k| s.pollen[k].life > 0.0 && s.pollen[k].crossed)
        .collect();
    assert!(pushed.len() > 20, "{}", pushed.len());
    for &k in &pushed {
        let (r0, r1) = (
            before[k][0].hypot(before[k][2]),
            s.pollen[k].pos[0].hypot(s.pollen[k].pos[2]),
        );
        assert!(r1 > r0 + 0.1, "{k}: {r0} -> {r1}");
    }
}

#[test]
fn a_perched_firefly_rides_the_unfurl() {
    let mut s = swarm();
    // A 0.65 m plant whose tip leans 0.2 m off its root.
    s.perch_input = [0.2, 0.6, -2.5, 0.0, -2.5, 0.65, 1.0, 0.0].to_vec();
    assert_eq!(s.commit_perches(1), 1);
    (s.flies[0].mode, s.flies[0].perch) = (Mode::Perched, 0);
    s.perches[0].taken = true;
    s.set(CALM, 1.0 / 60.0, 1.0);
    let still = s.perch_head(0);
    s.values[UNFURL] = 1.0;
    s.step(true, false, SWARM_MAX);
    let opened = open([0.2, 0.0], 0.65, 1.0, 1.0);
    assert!(opened[1] > 0.1 && opened[0] > 0.02, "{opened:?}");
    assert!(
        length(sub(s.pos(0), add(still, opened, 1.0))) < 1e-5,
        "{:?}",
        s.pos(0)
    );
}

#[test]
fn reseeding_after_pollen_replays_identically() {
    let run = |emit: bool| {
        let mut s = swarm();
        with_perches(&mut s);
        if emit {
            s.values[UNFURL] = 1.0;
            play(&mut s, CALM, 0.0, 0.31, 60.0, |_| {});
        }
        s.reseed(99);
        s.values[UNFURL] = 0.5;
        play(&mut s, CALM, 0.0, 3.0, 60.0, |_| {});
        s.pollen.iter().map(|m| m.pos).collect::<Vec<_>>()
    };
    assert_eq!(run(true), run(false));
}

#[test]
fn gather_draws_fireflies_in_outside_the_clearance() {
    let mean = |s: &Swarm| {
        let lit: Vec<f32> = (0..SWARM_MAX)
            .filter(|&i| s.flies[i].mode == Mode::Flying)
            .map(|i| length(sub(s.flies[i].pos, FALLBACK)))
            .collect();
        lit.iter().sum::<f32>() / lit.len() as f32
    };
    let run = |g: f32| {
        let mut s = swarm();
        let t = play(&mut s, LOUD, 0.0, 6.0, 60.0, |_| {});
        s.values[GATHER] = g;
        play(&mut s, LOUD, t, 1.5, 60.0, |s| {
            for i in 0..SWARM_MAX {
                if s.brightness(i) > 0.0 {
                    let d = clear(s.pos(i));
                    assert!(d >= CAMERA_CLEAR - 0.35, "gather: firefly {i} at {d}");
                }
            }
        });
        mean(&s)
    };
    let (control, gathered) = (run(0.0), run(1.0));
    assert!(gathered <= control - 0.2, "{gathered} vs {control}");
}

#[test]
fn gather_lifts_the_perched_and_lands_none() {
    let mut s = swarm();
    with_perches(&mut s);
    let t = play(&mut s, CALM, 0.0, 30.0, 60.0, |_| {});
    let perched = |s: &Swarm| {
        (0..SWARM_MAX)
            .filter(|&i| matches!(s.mode(i), Mode::Perched | Mode::Landing))
            .count()
    };
    assert!(perched(&s) > 0, "calm: some landed");
    s.values[GATHER] = 1.0;
    play(&mut s, CALM, t, 1.5, 60.0, |s| {
        // From the first frame nobody starts landing (and the perched leave).
        assert!((0..SWARM_MAX).all(|i| s.mode(i) != Mode::Landing));
    });
    assert_eq!(perched(&s), 0);
}

/// A settled loud swarm, then a full breath from `t`: per frame, the breath's age and the swarm.
fn current_run(s: &mut Swarm, seconds: f32, each: impl FnMut(&Swarm, f32)) -> f32 {
    let mut each = each;
    let t = play(s, LOUD, 0.0, 8.0, 60.0, |_| {});
    let mut k = 0;
    play_breath(s, LOUD, t, seconds, 60.0, 0.0, 1.0, 6.5, |s| {
        k += 1;
        each(s, k as f32 / 60.0);
    })
}

fn members(s: &Swarm) -> Vec<usize> {
    (0..SWARM_MAX)
        .filter(|&i| s.flies[i].mode == Mode::Current)
        .collect()
}

#[test]
fn one_current_per_gesture_and_gone_in_4s() {
    let mut s = swarm();
    let mut start: Option<(f32, Vec<usize>)> = None;
    let mut joined_later = false;
    let mut gone = None;
    current_run(&mut s, 7.0, |s, age| {
        let now = members(s);
        match &start {
            None if !now.is_empty() => start = Some((age, now)),
            Some((at, first)) => {
                // Nobody new joins: no second current in this breath.
                joined_later |= now.iter().any(|i| !first.contains(i));
                // On its path (until 3.5 s after the start).
                if age - at < CURRENT_TRAVEL - 0.02 {
                    for &i in first {
                        let f = s.flies[i];
                        assert_eq!(f.mode, Mode::Current, "{i} left its path at {age}");
                        let (want, _) =
                            bezier(f.from, s.current_via, CURRENT_END, f.timer / CURRENT_TRAVEL);
                        assert!(length(sub(f.pos, want)) < 1e-5);
                    }
                }
                if gone.is_none()
                    && first
                        .iter()
                        .all(|&i| !matches!(s.flies[i].mode, Mode::Current | Mode::Fading))
                {
                    gone = Some(age - at);
                }
            }
            None => {}
        }
    });
    let (at, first) = start.expect("a current");
    assert!((CURRENT_START..CURRENT_START + 0.05).contains(&at), "{at}");
    assert!(
        (CURRENT_MIN..=CURRENT_COUNT).contains(&first.len()),
        "{}",
        first.len()
    );
    assert!(!joined_later);
    // Arrived and faded out (respawned elsewhere) by 4.0 s.
    let gone = gone.expect("the current ended");
    assert!(gone <= CURRENT_TRAVEL + FADE + 0.02, "{gone}");
    // The P1 is the third anchor lifted.
    assert_eq!(s.current_via, add(s.anchors[2], [0.6, 0.4, 0.0], 1.0));
    // The next breath brings the next current.
    let mut again = false;
    let t = s.time;
    play_breath(&mut s, LOUD, t, 2.5, 60.0, 0.0, 1.0, 6.5, |s| {
        again |= !members(s).is_empty()
    });
    assert!(again);
}

#[test]
fn current_mode_owns_its_boundary() {
    let mut s = swarm();
    let mut first: Vec<usize> = vec![];
    let mut above = false;
    let mut seen: Vec<Vec<Mode>> = vec![vec![]; SWARM_MAX];
    current_run(&mut s, 7.0, |s, _| {
        if first.is_empty() {
            first = members(s);
        }
        for &i in &first {
            let m = s.flies[i].mode;
            if seen[i].last() != Some(&m) {
                seen[i].push(m);
            }
            above |= s.flies[i].mode == Mode::Current && s.flies[i].pos[1] > AREA_Y[1];
        }
    });
    assert!(!first.is_empty());
    // It leaves the area (into the canopy) while in the current: the AREA rule is not its.
    assert!(above);
    for &i in &first {
        assert_eq!(
            &seen[i][..3],
            &[Mode::Current, Mode::Fading, Mode::Spawning],
            "{i}: {:?}",
            seen[i]
        );
    }
}

#[test]
fn current_path_is_clear() {
    let mut s = swarm();
    let mut checked = 0;
    current_run(&mut s, 2.5, |s, _| {
        for i in members(s) {
            let f = s.flies[i];
            if f.timer > 0.02 {
                continue;
            }
            // Densely sampled, the path keeps the full margin less the sampling allowance.
            for k in 0..=2000 {
                let (p, _) = bezier(f.from, s.current_via, CURRENT_END, k as f32 / 2000.0);
                assert!(clear(p) >= CAMERA_CLEAR + 0.225, "{i}: {}", clear(p));
            }
            checked += 1;
        }
    });
    assert!(checked >= CURRENT_MIN);
    // Adversarial: a straight path tangent to the level set `clear = target` at a point q off
    // the sample grid. Its minimum is q (the reachable sector is convex).
    let tangent = |target: f64| {
        // Beside the camera sector's straight edge (along x at z = 4 the clearance grows from
        // 1.6 m at x = 3 to 4.7 m at x = 6), where the level sets are straight or convex.
        let (mut lo, mut hi) = (3.0f64, 6.0f64);
        for _ in 0..80 {
            let m = (lo + hi) / 2.0;
            if from_cameras(m, 4.0) < target {
                lo = m
            } else {
                hi = m
            }
        }
        let q = [hi as f32, 2.0, 4.0];
        let h = 1e-3;
        let g = [
            from_cameras(hi + h, 4.0) - from_cameras(hi - h, 4.0),
            from_cameras(hi, 4.0 + h) - from_cameras(hi, 4.0 - h),
        ];
        let n = g[0].hypot(g[1]);
        let out = [(g[0] / n) as f32, 0.0, (g[1] / n) as f32]; // the clearance grows this way
        let dir = [-out[2], 0.0, out[0]];
        // Ends 0.8 m and 1.2 m outside q's level, the control point pulled in so the curve just
        // touches it: its offset (1-t)^2 0.8 - 2t(1-t) k + t^2 1.2 has its minimum 0 at
        // t = 0.46 (not a halving point of the check).
        let offset =
            |k: f32, t: f32| (1.0 - t) * (1.0 - t) * 0.8 - 2.0 * t * (1.0 - t) * k + t * t * 1.2;
        let lowest_offset = |k: f32| {
            (0..=4000)
                .map(|i| offset(k, i as f32 / 4000.0))
                .fold(f32::MAX, f32::min)
        };
        let (mut lo, mut hi) = (0.0f32, 3.0f32);
        for _ in 0..60 {
            let k = (lo + hi) / 2.0;
            if lowest_offset(k) > 0.0 {
                lo = k
            } else {
                hi = k
            }
        }
        let a = add(add(q, out, 0.8), dir, -1.0);
        let b = add(q, out, -lo);
        let c = add(add(q, out, 1.2), dir, 1.0);
        // Its lowest clearance really is q's level (dense samples).
        let lowest = (0..=4000)
            .map(|k| clear(bezier(a, b, c, k as f32 / 4000.0).0))
            .fold(f64::MAX, f64::min);
        assert!((lowest - clear(q)).abs() < 0.01, "{lowest} vs {}", clear(q));
        (a, b, c, q)
    };
    let (a, b, c, q) = tangent(CAMERA_CLEAR + CURRENT_MARGIN - 0.1);
    assert!((clear(q) - (CAMERA_CLEAR + CURRENT_MARGIN - 0.1)).abs() < 1e-3);
    assert!(clear(a) > CAMERA_CLEAR + CURRENT_MARGIN && clear(c) > CAMERA_CLEAR + CURRENT_MARGIN);
    assert!(
        !path_clear(a, b, c),
        "a dip 0.1 m inside between samples is rejected"
    );
    let (a, b, c, _) = tangent(CAMERA_CLEAR + 0.26);
    assert!(path_clear(a, b, c), "a path passing at +0.26 m is accepted");
    // The bow: a short chord (0.04 m, both ends ~6 m out) whose control point is pulled 8 m
    // toward the cameras, so the curve's middle (z = 2) is inside. A chord test alone passes it.
    let a = [0.4f32, 2.0, -2.0];
    let c = [0.44f32, 2.0, -2.0];
    let b = [0.4f32, 2.0, 6.0];
    assert!(
        clear(a) > CAMERA_CLEAR + CURRENT_MARGIN + 0.3
            && clear(c) > CAMERA_CLEAR + CURRENT_MARGIN + 0.3
    );
    let (mid, _) = bezier(a, b, c, 0.5);
    assert!(clear(mid) < CAMERA_CLEAR + CURRENT_MARGIN, "{}", clear(mid));
    assert!(
        !path_clear(a, b, c),
        "a deep bow between close ends is rejected"
    );
}

#[test]
fn current_streaks_only_members() {
    let mut s = swarm();
    let mut longest = 0.0f32;
    current_run(&mut s, 3.5, |s, _| {
        for i in 0..SWARM_MAX {
            let m = &s.output[i * 16..i * 16 + 16];
            // The matrix as three.js reads it (column-major) applied to x.
            let apply =
                |x: [f32; 3]| [0, 1, 2].map(|r| (0..3).map(|c| m[c * 4 + r] * x[c]).sum::<f32>());
            let f = s.flies[i];
            let speed = length(f.vel);
            let along = if speed > 1e-3 {
                f.vel.map(|v| v / speed)
            } else {
                [1.0, 0.0, 0.0]
            };
            // Two directions across the velocity.
            let side = {
                let t = if along[1].abs() < 0.9 {
                    [0.0, 1.0, 0.0]
                } else {
                    [1.0, 0.0, 0.0]
                };
                let c = [
                    along[1] * t[2] - along[2] * t[1],
                    along[2] * t[0] - along[0] * t[2],
                    along[0] * t[1] - along[1] * t[0],
                ];
                c.map(|v| v / length(c))
            };
            let up = [
                along[1] * side[2] - along[2] * side[1],
                along[2] * side[0] - along[0] * side[2],
                along[0] * side[1] - along[1] * side[0],
            ];
            let size = length(apply(side));
            assert!(
                (length(apply(up)) - size).abs() < 1e-4 * size.max(1.0),
                "{i}: across the speed unchanged"
            );
            let stretched = apply(along);
            let ratio = length(stretched) / size;
            if f.mode == Mode::Current {
                // Along the velocity, by at most STREAK_MAX, and still pointing that way.
                assert!(ratio <= STREAK_MAX + 1e-3, "{i}: {ratio}");
                assert!((length(sub(stretched.map(|v| v / length(stretched)), along))) < 1e-3);
                longest = longest.max(ratio);
            } else {
                // Round: every direction scaled alike.
                for x in [
                    [1.0, 0.0, 0.0],
                    [0.0, 1.0, 0.0],
                    [0.0, 0.0, 1.0],
                    [0.6, 0.0, 0.8],
                ] {
                    let y = apply(x);
                    assert!(
                        length(sub(y, x.map(|v| v * size))) < 1e-4 * size.max(1.0),
                        "{i} ({:?}) streaked",
                        f.mode
                    );
                }
            }
        }
    });
    assert!(longest > 1.5, "{longest}");
}

#[test]
fn a_stall_over_the_start_drops_the_current() {
    let mut s = swarm();
    let t = play(&mut s, LOUD, 0.0, 8.0, 60.0, |_| {});
    let breath = |s: &mut Swarm, age: f32| {
        s.values[BREATH_RADIUS] = crate::scene_effects::breath_radius(age, 6.5);
        s.values[BREATH_AGE] = age;
        s.values[BREATH_STRENGTH] = crate::scene_effects::breath_strength(age, 1.0);
    };
    // Up to age 1.70, then a stall to 2.30, then regular frames to 3.0: never a current.
    let mut k = 0;
    while (k as f32) / 60.0 <= 1.7 {
        s.set(LOUD, 1.0 / 60.0, t + k as f32 / 60.0);
        breath(&mut s, k as f32 / 60.0);
        s.step(true, false, SWARM_MAX);
        k += 1;
    }
    s.set(LOUD, 0.6, t + 2.3);
    breath(&mut s, 2.3);
    s.step(true, false, SWARM_MAX);
    for j in 1..=42 {
        let age = 2.3 + j as f32 / 60.0;
        s.set(LOUD, 1.0 / 60.0, t + age);
        breath(&mut s, age);
        s.step(true, false, SWARM_MAX);
        assert!(members(&s).is_empty(), "replayed at {age}");
    }
}

#[test]
fn the_census_counts_every_mode_and_the_live_pollen() {
    let mut s = swarm();
    let all = |s: &Swarm| (0..6).map(|m| s.count(m)).sum::<u32>();
    assert_eq!(all(&s), SWARM_MAX as u32);
    assert_eq!((s.count(6), s.count(7), s.count(u32::MAX)), (0, 0, 0));
    let mut seen = 0;
    current_run(&mut s, 3.0, |s, _| {
        assert_eq!(all(s), SWARM_MAX as u32);
        assert_eq!(s.count(5) as usize, members(s).len());
        assert_eq!(
            s.count(6) as usize,
            s.pollen.iter().filter(|m| m.life > 0.0).count()
        );
        seen = seen.max(s.count(5));
    });
    assert!(seen >= CURRENT_MIN as u32, "{seen}");
}

#[test]
fn reduced_motion_jumps_and_stalls_end_or_start_no_current() {
    // Reduced: the breath values change, the swarm holds, no current.
    let mut s = swarm();
    let t = play(&mut s, LOUD, 0.0, 8.0, 60.0, |_| {});
    for k in 0..240 {
        let age = k as f32 / 60.0;
        s.set(LOUD, 1.0 / 60.0, t + age);
        s.values[BREATH_RADIUS] = crate::scene_effects::breath_radius(age.min(2.9), 6.5);
        s.values[BREATH_AGE] = age.min(2.9);
        s.values[BREATH_STRENGTH] = 1.0;
        s.step(true, true, SWARM_MAX);
        assert!(members(&s).is_empty());
    }
    // A jump during a current ends it where the fireflies are.
    let mut s = swarm();
    current_run(&mut s, 2.2, |_, _| {});
    let inside = members(&s);
    assert!(!inside.is_empty());
    let at: Vec<[f32; 3]> = inside.iter().map(|&i| s.flies[i].pos).collect();
    s.values[JUMPED] = 1.0;
    s.values[FORWARD] = 0.0;
    s.step(true, false, SWARM_MAX);
    assert!(members(&s).is_empty());
    for (k, &i) in inside.iter().enumerate() {
        assert_eq!(s.flies[i].pos, at[k]);
    }
    // A 5 s stall mid-current: it ages through (no replay) and every member has respawned.
    let mut s = swarm();
    current_run(&mut s, 2.2, |_, _| {});
    let inside = members(&s);
    let t = s.time;
    s.set(LOUD, 5.0, t + 5.0);
    s.step(true, false, SWARM_MAX);
    assert!(
        inside
            .iter()
            .all(|&i| matches!(s.flies[i].mode, Mode::Spawning | Mode::Flying))
    );
}
