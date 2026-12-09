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
    let mut t = 0.0;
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
        };
    }
    s.wisps[0].life = 1.5;
    let t = play(&mut s, LOUD, 2.0, 1.0 / 60.0, 60.0, |_| {});
    assert_eq!(s.mode(3), Mode::Fading);
    let before: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].pos).collect();
    let homes: Vec<[f32; 3]> = (0..SWARM_MAX).map(|i| s.flies[i].home).collect();
    let time = s.time;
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
