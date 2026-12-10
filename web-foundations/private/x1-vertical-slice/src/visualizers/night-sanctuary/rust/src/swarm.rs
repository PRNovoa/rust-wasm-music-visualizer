//! Firefly swarm (Task 12f): a stateful simulation on song time. Fireflies roam a smooth
//! divergence-free flow, keep clear of every lens, fade out when they leave the clearing and
//! fade back in elsewhere (never lost), land on the glowing plants in calm passages and take
//! off when the music rises. A small pool of motes (pollen and wisps) shares the update.
//!
//! JS copies Signal's output into `values` (by OUTPUT order) and calls `step` once a frame
//! with `stepped` (the host stepped Signal this frame). Flight runs in fixed DT substeps, so
//! the refresh rate does not change it; a long stall advances flight by at most MAX_DEBT while
//! lifetimes age by the whole stall. Three.js copies the output into InstancedMeshes.

use crate::foliage::{bend, harmonic, kick, open, push};
use crate::signal::{OUTPUT_LEN, slot};
use crate::util::unit;
use std::f64::consts::TAU;

pub const SWARM_MAX: usize = 300;
pub const SWARM_LIGHTS: usize = 4;
/// Motes: pollen, then WISPS trails of WISP_POINTS each (emitted by Tasks 4 and 5).
pub const POLLEN_MAX: usize = 160;
pub const WISPS: usize = 3;
pub const WISP_POINTS: usize = 12;
pub const MOTE_MAX: usize = POLLEN_MAX + WISPS * WISP_POINTS;
/// Output: SWARM_MAX matrices (16 floats, column-major), SWARM_MAX RGB colours, SWARM_LIGHTS
/// lights as x, y, z, level, then MOTE_MAX matrices, MOTE_MAX colours and the live mote count.
pub const MOTES_AT: usize = SWARM_MAX * 19 + SWARM_LIGHTS * 4;
pub const SWARM_LEN: usize = MOTES_AT + MOTE_MAX * 19 + 1;
/// Glowing plants the fireflies may land on, at most; each candidate row has PERCH_ROW floats:
/// rest x, y, z (the luminous tip, world), root x, z, height m, tip's relative height, yaw
/// (unused: the unfurl splays from rest - root).
pub const PERCH_MAX: usize = 64;
pub const PERCH_ROW: usize = 8;
/// Candidate rows accepted per commit (one per flora instance; the shipped forest has far
/// fewer).
pub const PERCH_CANDIDATES: usize = 4096;
/// A firefly at the lens fills the screen: fireflies keep this far (metres, horizontally)
/// from every camera position rust/src/camera.rs can reach; 1.5 m plus the largest drift.
pub const CAMERA_CLEAR: f64 = 2.35;
/// Share of a firefly's brightness its own slow blink may take away.
const BLINK: f64 = 0.2;
/// Flight substep and the most flight one frame may catch up (seconds).
pub const DT: f32 = 1.0 / 120.0;
pub const MAX_DEBT: f32 = 0.2;
/// The clearing: radius from its centre and height above the ground (metres).
pub const AREA_R: [f32; 2] = [1.2, 10.0];
pub const AREA_Y: [f32; 2] = [0.3, 3.5];
/// Soft walls: within WALL m of the clearing's edge, floor or ceiling a firefly is pushed back
/// in with WALL_GAIN m/s^2 per metre, so leaving (and respawning) is an occasional event,
/// not a constant churn (Designed: 37 of 300 leave in a calm minute; without walls 213 did).
const WALL: f32 = 1.5;
const WALL_GAIN: f32 = 2.5;
/// Seconds to fade out (leaving) and in (respawned).
pub const FADE: f32 = 0.5;
/// Velocity relaxes toward the flow with this time constant (s); the tether pulls home.
const RELAX: f32 = 0.6;
const TETHER: f32 = 0.15;
/// Flow speed at rest and the most the song's intensity adds (m/s); its two octaves.
pub const FLOW_REST: f32 = 0.35;
pub const FLOW_LOUD: f32 = 0.5;
const FLOW_F: [f32; 2] = [0.35, 0.7];
const FLOW_A: [f32; 2] = [1.0, 0.5];
const FLOW_W: f32 = 0.15;
/// Vertical share of the flow: fireflies drift more across than up and down (Designed).
const FLOW_UP: f32 = 0.35;
/// Camera repulsion starts this far outside CAMERA_CLEAR (m) with this gain (m/s^2 per m);
/// a firefly that still gets this far inside fades out.
const REPEL_MARGIN: f64 = 0.5;
const REPEL_GAIN: f32 = 4.0;
const REPEL_LIMIT: f64 = 0.2;
/// Fading fireflies coast to a stop with this time constant (s).
const COAST: f32 = 0.15;
/// Landing: a calm passage (intensity, wind), the chance a second, the share cap, the reach.
pub const CALM_INTENSITY: f32 = 0.25;
pub const CALM_WIND: f32 = 0.5;
pub const LAND_RATE: f32 = 0.02;
pub const LAND_SHARE: f32 = 0.3;
pub const LAND_REACH: f32 = 4.0;
/// Arrive steering: the flow fades out over LAND_TAPER s; at most ARRIVE m/s, slowing inside
/// ARRIVE_SLOW m; velocity relaxes with ARRIVE_TAU; it lands within SNAP m.
const LAND_TAPER: f32 = 1.0;
const ARRIVE: f32 = 0.6;
const ARRIVE_SLOW: f32 = 0.5;
const ARRIVE_TAU: f32 = 0.25;
const SNAP: f32 = 0.05;
/// Take-off: above this intensity, straight up at TAKEOFF m/s; for TAKEOFF_GRACE s the floor
/// of the clearing does not apply (the plants are below it).
pub const TAKEOFF_INTENSITY: f32 = 0.35;
const TAKEOFF: f32 = 0.6;
const TAKEOFF_GRACE: f32 = 1.0;
/// A perched firefly sits this far above the plant's luminous tip (m).
pub const PERCH_LIFT: f32 = 0.03;
/// Pollen rises this fast (m/s), carried by this share of the flow.
const POLLEN_RISE: f32 = 0.15;
const POLLEN_FLOW: f32 = 0.3;
/// Pollen (Task 12f Step 5): POLLEN_RATE a second x unfurl from random perch heads, within
/// POLLEN_SPREAD of the tip, living POLLEN_LIFE s (Designed).
pub const POLLEN_RATE: f32 = 40.0;
const POLLEN_SPREAD: f32 = 0.045;
const POLLEN_LIFE: f32 = 3.0;
/// Mote colours (linear RGB): pollen #fff1d6 x 0.6, wisps gold #ffb347.
const POLLEN_RGB: [f32; 3] = [0.6, 0.567, 0.503];
const WISP_RGB: [f32; 3] = [1.0, 0.702, 0.278];
const NO_PERCH: u8 = u8::MAX;
/// The breath (Task 12f, 4): a firefly the front crosses gets one outward push of
/// IMPULSE x strength m/s (its speed capped at IMPULSE_MAX), then for RETURN s it also steers
/// back toward where it was pushed from at (offset / RETURN_PULL) m/s, at most RETURN_SPEED,
/// so the swarm scatters and settles instead of drifting off (Designed).
const IMPULSE: f32 = 1.2;
const IMPULSE_MAX: f32 = 1.6;
const RETURN: f32 = 3.0;
const RETURN_PULL: f32 = 1.5;
const RETURN_SPEED: f32 = 0.8;
/// Wisps leave Titania's anchors at WISP_SPEED m/s outward plus the flow and fade out over
/// WISP_LIFE s; their trail keeps a point every WISP_STEP s.
const WISP_SPEED: f32 = 0.9;
pub const WISP_LIFE: f32 = 1.5;
const WISP_STEP: f32 = 0.04;
/// Where the breath's front starts (scene_effects.rs RIPPLE_START).
const FRONT_START: f32 = crate::scene_effects::RIPPLE_START;

/// The Signal outputs the swarm reads.
const FORWARD: usize = slot("forward");
const JUMPED: usize = slot("jumped");
const FIREFLIES: usize = slot("fireflies");
const INTENSITY: usize = slot("intensity");
const WIND_PHASE: usize = slot("windPhase");
const WIND_STRENGTH: usize = slot("windStrength");
const FLUTTER_PHASE: usize = slot("flutterPhase");
const HOVER: usize = slot("hover");
const TILT: usize = slot("tilt");
const SWAY: usize = slot("sway");
const BREATH_RADIUS: usize = slot("breathRadius");
const BREATH_AGE: usize = slot("breathAge");
const BREATH_STRENGTH: usize = slot("breathStrength");
const BREATH_END: usize = slot("breathEnd");
const UNFURL: usize = slot("unfurl");
const GATHER: usize = slot("gather");
/// Return current (Task 12f Step 7): once per breath, at CURRENT_START s of its age and with
/// the fireflies at least CURRENT_LEVEL, up to CURRENT_COUNT flying fireflies whose whole path
/// is clear (`path_clear`) follow a quadratic Bezier from where they are, by Titania's third
/// anchor + CURRENT_LIFT, to CURRENT_END in the canopy over CURRENT_TRAVEL s, streaked along
/// their speed (at most STREAK_MAX), then fade (FADE) and respawn. Fewer than CURRENT_MIN
/// clear paths: no current (Designed).
pub const CURRENT_COUNT: usize = 36;
pub const CURRENT_MIN: usize = 12;
pub const CURRENT_START: f32 = 1.8;
pub const CURRENT_LEVEL: f32 = 0.2;
pub const CURRENT_TRAVEL: f32 = 3.5;
const CURRENT_LIFT: [f32; 3] = [0.6, 0.4, 0.0];
pub const CURRENT_END: [f32; 3] = [-1.5, 4.5, -2.0];
/// Every point of a path, with its rendered extent, stays this far outside the camera
/// clearance: segments of chord <= CURRENT_CHORD (half-chord 0.025 m) that bow <= CURRENT_BOW
/// from it, plus a streaked firefly (0.025 m x 1.5 size x 4 = 0.15 m) = 0.225 m (R4-5).
pub const CURRENT_MARGIN: f64 = 0.25;
const CURRENT_CHORD: f32 = 0.05;
const CURRENT_BOW: f32 = 0.05;
pub const STREAK_MAX: f32 = 4.0;

/// The point at `u` (0..1) of the quadratic Bezier a -> b -> c, and its derivative.
pub fn bezier(a: [f32; 3], b: [f32; 3], c: [f32; 3], u: f32) -> ([f32; 3], [f32; 3]) {
    let v = 1.0 - u;
    let point = [0, 1, 2].map(|k| v * v * a[k] + 2.0 * u * v * b[k] + u * u * c[k]);
    let slope = [0, 1, 2].map(|k| 2.0 * v * (b[k] - a[k]) + 2.0 * u * (c[k] - b[k]));
    (point, slope)
}

/// The whole quadratic Bezier a -> b -> c, everywhere between its samples included, is at
/// least CAMERA_CLEAR + CURRENT_MARGIN from the cameras: de Casteljau halves until each piece's
/// chord is <= CURRENT_CHORD and it bows <= CURRENT_BOW from it (the bound is half the control
/// point's distance from the chord's midpoint), testing every piece's ends.
pub fn path_clear(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> bool {
    fn piece(a: [f32; 3], b: [f32; 3], c: [f32; 3], depth: u32) -> bool {
        let safe = |p: [f32; 3]| clear(p) >= CAMERA_CLEAR + CURRENT_MARGIN;
        if !(safe(a) && safe(c)) {
            return false;
        }
        let mid = |p: [f32; 3], q: [f32; 3]| [0, 1, 2].map(|k| (p[k] + q[k]) / 2.0);
        let bow = length(sub(b, mid(a, c))) / 2.0;
        if length(sub(c, a)) <= CURRENT_CHORD && bow <= CURRENT_BOW {
            return true;
        }
        if depth >= 24 {
            return false;
        }
        let (ab, bc) = (mid(a, b), mid(b, c));
        let m = mid(ab, bc);
        piece(a, ab, m, depth + 1) && piece(m, bc, c, depth + 1)
    }
    [a, b, c].iter().flatten().all(|v| v.is_finite()) && piece(a, b, c, 0)
}

/// Held Breath: flying fireflies are drawn toward Titania at GATHER_PULL x gather m/s^2
/// (Designed; the camera clearance still repels them).
const GATHER_PULL: f32 = 0.8;
const PULSE_AGE: [usize; 4] = [
    slot("pulseAge0"),
    slot("pulseAge1"),
    slot("pulseAge2"),
    slot("pulseAge3"),
];
const PULSE_STRENGTH: [usize; 4] = [
    slot("pulseStrength0"),
    slot("pulseStrength1"),
    slot("pulseStrength2"),
    slot("pulseStrength3"),
];

/// Horizontal distance from (x, z) to the sector the camera can reach around Titania: the
/// composed azimuth +- (arc + nudge), from the closest nudged lens to the portrait pull-back.
pub fn from_cameras(x: f64, z: f64) -> f64 {
    use crate::camera::{
        ARC, DISTANCE_MAX, DISTANCE_MIN, NUDGE_AZIMUTH, NUDGE_POLAR_UP, PULL_BACK, SHOT,
        STORM_LIFT, TARGET,
    };
    let d = [
        SHOT[0] - TARGET[0],
        SHOT[1] - TARGET[1],
        SHOT[2] - TARGET[2],
    ];
    let r0 = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let highest = f64::from((d[1] / r0).acos() - STORM_LIFT - NUDGE_POLAR_UP);
    let (inner, outer) = (
        f64::from(DISTANCE_MIN) * highest.sin(),
        f64::from(DISTANCE_MAX * PULL_BACK),
    );
    let composed = f64::from(d[0]).atan2(f64::from(d[2]));
    let (radius, angle) = (x.hypot(z), x.atan2(z));
    let apart =
        ((angle - composed + 3.0 * std::f64::consts::PI) % TAU - std::f64::consts::PI).abs();
    let beyond = (apart - f64::from(ARC + NUDGE_AZIMUTH)).max(0.0);
    let nearest = radius.clamp(inner, outer);
    // Law of cosines between the home and the nearest reachable lens.
    (radius * radius + nearest * nearest - 2.0 * radius * nearest * beyond.cos())
        .max(0.0)
        .sqrt()
}

#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub enum Mode {
    #[default]
    Flying,
    Landing,
    Perched,
    Fading,
    Spawning,
    /// In the return current: on its path to the canopy (ignores the AREA rule; the path was
    /// cleared before it enrolled), then Fading and a respawn.
    Current,
}

#[derive(Clone, Copy)]
struct Fly {
    pos: [f32; 3],
    vel: [f32; 3],
    home: [f32; 3],
    mode: Mode,
    /// Fading or Spawning: seconds left; Landing: seconds since it chose its perch.
    timer: f32,
    /// Seconds left in which the clearing's floor does not apply (after a take-off).
    grace: f32,
    perch: u8,
    /// Set once the breath's front has crossed it; cleared by a new breath or the transients.
    crossed: u8,
    /// Where the breath pushed it from, and the seconds left steering back there.
    back: [f32; 3],
    back_left: f32,
    phase: f32,
    blink: f32,
    /// Current: where its path starts (P0).
    from: [f32; 3],
}

impl Default for Fly {
    fn default() -> Self {
        Fly {
            pos: [0.0; 3],
            vel: [0.0; 3],
            home: [0.0; 3],
            mode: Mode::Flying,
            timer: 0.0,
            grace: 0.0,
            perch: NO_PERCH,
            crossed: 0,
            from: [0.0; 3],
            back: [0.0; 3],
            back_left: 0.0,
            phase: 0.0,
            blink: 1.0,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Perch {
    rest: [f32; 3],
    root: [f32; 2],
    tall: f32,
    h: f32,
    k: u8,
    taken: bool,
}

#[derive(Clone, Copy, Default)]
struct Pollen {
    pos: [f32; 3],
    vel: [f32; 3],
    life: f32,
    span: f32,
    /// Pushed by the current breath already.
    crossed: bool,
}

#[derive(Clone, Copy, Default)]
struct Wisp {
    /// The trail, newest first.
    points: [[f32; 3]; WISP_POINTS],
    life: f32,
    /// Outward direction (x, z unit) and seconds until the trail's next point.
    dir: [f32; 2],
    tick: f32,
}

pub struct Swarm {
    flies: [Fly; SWARM_MAX],
    rng: u32,
    /// Pollen owed to the emission rate (fractions carry to the next substep).
    pollen_due: f32,
    /// The current: armed by a new breath until it is tried (once), and its middle point.
    current_due: bool,
    current_via: [f32; 3],
    /// Song time owed to flight (s).
    debt: f64,
    /// Song time the flow has advanced (s).
    time: f32,
    values: [f32; OUTPUT_LEN],
    perch_input: Vec<f32>,
    perches: [Perch; PERCH_MAX],
    perch_count: usize,
    anchor_input: [f32; 12],
    local: [[f32; 3]; 3],
    base: [f32; 3],
    pose: [f32; 3],
    posed: bool,
    fallback: [f32; 3],
    anchors: [[f32; 3]; 3],
    pollen: [Pollen; POLLEN_MAX],
    wisps: [Wisp; WISPS],
    /// The breath as last seen: where its front has been swept to, where it is this frame,
    /// its age, and whether one was live.
    front: f32,
    front_to: f32,
    front_age: f32,
    front_on: bool,
    /// The flow's strength (1; the tests turn it off to watch one push).
    flow_gain: f32,
    output: [f32; SWARM_LEN],
}

/// Next value in 0..1 of the LCG used across the scene (state * 1664525 + 1013904223).
fn next(state: &mut u32) -> f64 {
    *state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    f64::from(*state) / 4_294_967_296.0
}

fn add(a: [f32; 3], b: [f32; 3], k: f32) -> [f32; 3] {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn length(a: [f32; 3]) -> f32 {
    (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt()
}

fn clear(p: [f32; 3]) -> f64 {
    from_cameras(f64::from(p[0]), f64::from(p[2]))
}

/// The flow at `p` and song time `t`: the curl of A = sum a (sin(f y + w t), sin(f z + w t +
/// 1.3), sin(f x + w t + 2.6)), analytic, so it neither gathers nor scatters fireflies. Each
/// component depends only on the other axes, so scaling the vertical one keeps it so. Its
/// RMS speed over space and time is `speed` (FLOW_UP of each horizontal axis vertically).
pub fn flow(p: [f32; 3], t: f32, speed: f32) -> [f32; 3] {
    let mut v = [0.0f32; 3];
    // Each axis is a sum of cosines: its mean square is half the sum of the squared amplitudes.
    let axis: f32 = FLOW_A
        .iter()
        .zip(FLOW_F)
        .map(|(a, f)| (a * f).powi(2) / 2.0)
        .sum();
    let norm = (axis * (2.0 + FLOW_UP * FLOW_UP)).sqrt();
    for (a, f) in FLOW_A.iter().zip(FLOW_F) {
        let c = a * f;
        let w = FLOW_W * t;
        v[0] -= c * (f * p[2] + w + 1.3).cos();
        v[1] -= c * (f * p[0] + w + 2.6).cos();
        v[2] -= c * (f * p[1] + w).cos();
    }
    let k = speed / norm;
    [v[0] * k, v[1] * k * FLOW_UP, v[2] * k]
}

fn inside_area(p: [f32; 3], floor: bool) -> bool {
    let r = p[0].hypot(p[2]);
    (AREA_R[0]..=AREA_R[1]).contains(&r) && p[1] <= AREA_Y[1] && (!floor || p[1] >= AREA_Y[0])
}

/// Rotate `v` by three.js Euler XYZ angles (the matrix Rx Ry Rz).
fn rotate(v: [f32; 3], e: [f32; 3]) -> [f32; 3] {
    let (sz, cz) = e[2].sin_cos();
    let v = [v[0] * cz - v[1] * sz, v[0] * sz + v[1] * cz, v[2]];
    let (sy, cy) = e[1].sin_cos();
    let v = [v[0] * cy + v[2] * sy, v[1], -v[0] * sy + v[2] * cy];
    let (sx, cx) = e[0].sin_cos();
    [v[0], v[1] * cx - v[2] * sx, v[1] * sx + v[2] * cx]
}

impl Swarm {
    /// A swarm from `seed`; until `set_pose`, the anchors sit at `fallback` (the clearing
    /// centre above the rock).
    pub fn new(seed: u32, fallback: [f32; 3]) -> Self {
        let fallback = if fallback.iter().all(|x| x.is_finite()) {
            fallback
        } else {
            [0.0, 1.55, 0.0]
        };
        let mut swarm = Swarm {
            flies: [Fly::default(); SWARM_MAX],
            rng: seed,
            pollen_due: 0.0,
            current_due: false,
            current_via: [0.0; 3],
            debt: 0.0,
            time: 0.0,
            values: [0.0; OUTPUT_LEN],
            perch_input: Vec::new(),
            perches: [Perch::default(); PERCH_MAX],
            perch_count: 0,
            anchor_input: [0.0; 12],
            local: [[0.0; 3]; 3],
            base: [0.0; 3],
            pose: [0.0; 3],
            posed: false,
            fallback,
            anchors: [fallback; 3],
            pollen: [Pollen::default(); POLLEN_MAX],
            wisps: [Wisp::default(); WISPS],
            front: 0.0,
            front_to: 0.0,
            front_age: 0.0,
            front_on: false,
            flow_gain: 1.0,
            output: [0.0; SWARM_LEN],
        };
        swarm.reseed(seed);
        swarm
    }

    /// A seeded point in the clearing, clear of the lenses.
    fn spawn_point(&mut self) -> [f32; 3] {
        loop {
            let (angle, radius) = (
                next(&mut self.rng) * TAU,
                f64::from(AREA_R[0])
                    + 0.3
                    + next(&mut self.rng) * f64::from(AREA_R[1] - AREA_R[0] - 0.3 - WALL),
            );
            let p = [
                (angle.cos() * radius) as f32,
                (0.6 + next(&mut self.rng) * 2.3) as f32,
                (angle.sin() * radius) as f32,
            ];
            if clear(p) > CAMERA_CLEAR + 0.25 {
                return p;
            }
        }
    }

    /// Reset positions, modes and motes from `seed` (Reset or a new song); perches and the
    /// pose stay.
    pub fn reseed(&mut self, seed: u32) {
        self.rng = seed;
        self.pollen_due = 0.0;
        self.debt = 0.0;
        self.time = 0.0;
        for i in 0..SWARM_MAX {
            let home = self.spawn_point();
            self.flies[i] = Fly {
                pos: home,
                home,
                phase: (next(&mut self.rng) * TAU) as f32,
                blink: (0.6 + next(&mut self.rng) * 1.4) as f32,
                ..Fly::default()
            };
        }
        for p in self.perches.iter_mut() {
            p.taken = false;
        }
        self.pollen = [Pollen::default(); POLLEN_MAX];
        self.clear_transients();
    }

    /// Diagnostics for the evidence scripts: fireflies in mode `what` (0 Flying, 1 Landing,
    /// 2 Perched, 3 Fading, 4 Spawning, 5 Current), or with 6 the live pollen; else 0.
    pub fn count(&self, what: u32) -> u32 {
        const MODES: [Mode; 6] = [
            Mode::Flying,
            Mode::Landing,
            Mode::Perched,
            Mode::Fading,
            Mode::Spawning,
            Mode::Current,
        ];
        match what {
            0..=5 => self
                .flies
                .iter()
                .filter(|f| f.mode == MODES[what as usize])
                .count() as u32,
            6 => self.pollen.iter().filter(|m| m.life > 0.0).count() as u32,
            _ => 0,
        }
    }

    /// A seek or loop: forget what a gesture started (crossings, wisps; the current in Task
    /// 7). Positions stay.
    pub fn clear_transients(&mut self) {
        for f in self.flies.iter_mut() {
            (f.crossed, f.back_left) = (0, 0.0);
            // Out of the current where it is (the walls bring it back into the area).
            if f.mode == Mode::Current {
                (f.mode, f.timer, f.vel) = (Mode::Flying, 0.0, [0.0; 3]);
            }
        }
        self.current_due = false;
        self.wisps = [Wisp::default(); WISPS];
        self.front_on = false;
    }

    /// The breath this frame: a new one clears the crossings and sends the wisps out; its
    /// front is swept from where it was to `front_to` during the flight substeps (`cross`). In a
    /// stall (`stall`) whatever it crossed is marked without a push and no wisp is born.
    fn breathe(&mut self, stall: bool) {
        let (radius, age, strength) = (
            self.value(BREATH_RADIUS),
            self.value(BREATH_AGE),
            unit(self.value(BREATH_STRENGTH)),
        );
        let live = strength > 0.0 && radius.is_finite() && age.is_finite();
        if live && (!self.front_on || age < self.front_age) {
            self.front = FRONT_START;
            self.current_due = !stall;
            for f in self.flies.iter_mut() {
                f.crossed = 0;
            }
            for m in self.pollen.iter_mut() {
                m.crossed = false;
            }
            if !stall {
                for w in 0..WISPS {
                    let a = self.anchors[w];
                    let d = a[0].hypot(a[2]);
                    let dir = if d > 0.05 {
                        [a[0] / d, a[2] / d]
                    } else {
                        let angle = w as f32 * std::f32::consts::TAU / WISPS as f32;
                        [angle.cos(), angle.sin()]
                    };
                    self.wisps[w] = Wisp {
                        points: [a; WISP_POINTS],
                        life: WISP_LIFE,
                        dir,
                        tick: WISP_STEP,
                    };
                }
            }
        }
        self.front_to = if live {
            radius.max(self.front)
        } else {
            self.front
        };
        if live && stall {
            let (from, to) = (self.front, self.front_to);
            for f in self.flies.iter_mut() {
                let d = f.pos[0].hypot(f.pos[2]);
                if d >= from && d < to {
                    f.crossed = 1;
                }
            }
            self.front = to;
        }
        self.front_on = live;
        self.front_age = age;
    }

    /// The front moved from `from` to `to` during the substep that took each firefly from
    /// radius `before[i]` to where it is: one that was ahead of the front and is now behind
    /// it was crossed (once).
    fn cross(&mut self, before: &[f32; SWARM_MAX], dust: &[f32; POLLEN_MAX], from: f32, to: f32) {
        let strength = unit(self.value(BREATH_STRENGTH));
        for (i, &r0) in before.iter().enumerate() {
            let f = self.flies[i];
            if f.crossed == 0 && r0 >= from && f.pos[0].hypot(f.pos[2]) < to {
                self.flies[i].crossed = 1;
                self.push(i, strength);
            }
        }
        // The pollen joins the push (and drifts back on the flow, no return).
        for (m, &r0) in self.pollen.iter_mut().zip(dust) {
            let r = m.pos[0].hypot(m.pos[2]);
            if m.life > 0.0 && !m.crossed && r0 >= from && r < to {
                m.crossed = true;
                let d = r.max(1e-3);
                m.vel[0] += IMPULSE * strength * m.pos[0] / d;
                m.vel[2] += IMPULSE * strength * m.pos[2] / d;
                let speed = length(m.vel);
                if speed > IMPULSE_MAX {
                    m.vel = m.vel.map(|v| v * IMPULSE_MAX / speed);
                }
            }
        }
    }

    /// The current: the visible flying fireflies whose path is clear, up to CURRENT_COUNT (none
    /// if fewer than CURRENT_MIN). No allocation: the members are marked as they are found and
    /// let go again if too few.
    fn enrol(&mut self, count: usize) {
        let via = add(self.anchors[2], CURRENT_LIFT, 1.0);
        let mut members = [0u16; CURRENT_COUNT];
        let mut n = 0;
        for i in 0..count {
            if n == CURRENT_COUNT {
                break;
            }
            let f = self.flies[i];
            if f.mode == Mode::Flying && path_clear(f.pos, via, CURRENT_END) {
                members[n] = i as u16;
                n += 1;
            }
        }
        if n < CURRENT_MIN {
            return;
        }
        self.current_via = via;
        for &i in &members[..n] {
            let f = &mut self.flies[usize::from(i)];
            (f.mode, f.timer, f.from, f.back_left) = (Mode::Current, 0.0, f.pos, 0.0);
        }
    }

    /// Pollen from the perch heads at POLLEN_RATE x unfurl (none without perches).
    fn emit(&mut self) {
        if self.perch_count == 0 {
            self.pollen_due = 0.0;
            return;
        }
        self.pollen_due += POLLEN_RATE * unit(self.value(UNFURL)) * DT;
        while self.pollen_due >= 1.0 {
            self.pollen_due -= 1.0;
            let perch = ((next(&mut self.rng) * self.perch_count as f64) as usize)
                .min(self.perch_count - 1);
            let head = self.perch_head(perch);
            let mut jitter = || ((next(&mut self.rng) * 2.0 - 1.0) as f32) * POLLEN_SPREAD;
            let pos = [head[0] + jitter(), head[1] + jitter(), head[2] + jitter()];
            if let Some(m) = self.pollen.iter_mut().find(|m| m.life <= 0.0) {
                *m = Pollen {
                    pos,
                    vel: [0.0, POLLEN_RISE, 0.0],
                    life: POLLEN_LIFE,
                    span: POLLEN_LIFE,
                    crossed: false,
                };
            }
        }
    }

    /// One outward push of the breath; a perched or landing firefly takes off with it.
    fn push(&mut self, i: usize, strength: f32) {
        match self.flies[i].mode {
            Mode::Fading | Mode::Current => return,
            Mode::Perched | Mode::Landing => self.take_off(i),
            Mode::Flying | Mode::Spawning => {}
        }
        let f = &mut self.flies[i];
        let d = f.pos[0].hypot(f.pos[2]).max(1e-3);
        let kick = IMPULSE * strength;
        f.vel[0] += kick * f.pos[0] / d;
        f.vel[2] += kick * f.pos[2] / d;
        let speed = length(f.vel);
        if speed > IMPULSE_MAX {
            f.vel = f.vel.map(|v| v * IMPULSE_MAX / speed);
        }
        (f.back, f.back_left) = (f.pos, RETURN);
    }

    fn value(&self, at: usize) -> f32 {
        let v = self.values[at];
        if v.is_finite() { v } else { 0.0 }
    }

    /// The luminous tip of perch `i` as the wind bends it now, plus PERCH_LIFT.
    fn perch_head(&self, i: usize) -> [f32; 3] {
        let p = &self.perches[i];
        let b = bend(
            p.root,
            p.tall,
            p.h,
            p.k,
            self.value(WIND_PHASE),
            unit(self.value(WIND_STRENGTH)),
            self.value(FLUTTER_PHASE),
        );
        // The breath's push and the pulses' kicks, as the plant's shader moves it (foliage.js).
        let mut b = add(
            b,
            push(
                p.root,
                p.tall,
                p.h,
                self.value(BREATH_END),
                self.value(BREATH_AGE),
                unit(self.value(BREATH_STRENGTH)),
            ),
            1.0,
        );
        let rel = [p.rest[0] - p.root[0], p.rest[2] - p.root[1]];
        b = add(b, open(rel, p.tall, p.h, unit(self.value(UNFURL))), 1.0);
        for (age, strength) in PULSE_AGE.iter().zip(PULSE_STRENGTH) {
            let k = kick(
                p.root,
                p.tall,
                p.h,
                self.value(*age),
                unit(self.value(strength)),
            );
            b = add(b, k, 1.0);
        }
        [
            p.rest[0] + b[0],
            p.rest[1] + b[1] + PERCH_LIFT,
            p.rest[2] + b[2],
        ]
    }

    fn release(&mut self, fly: usize) {
        let p = self.flies[fly].perch;
        if (p as usize) < self.perch_count {
            self.perches[p as usize].taken = false;
        }
        self.flies[fly].perch = NO_PERCH;
    }

    fn take_off(&mut self, fly: usize) {
        self.release(fly);
        let f = &mut self.flies[fly];
        f.mode = Mode::Flying;
        f.vel = [0.0, TAKEOFF, 0.0];
        f.grace = TAKEOFF_GRACE;
    }

    fn fade_out(&mut self, fly: usize) {
        self.release(fly);
        let f = &mut self.flies[fly];
        f.mode = Mode::Fading;
        f.timer = FADE;
    }

    fn respawn(&mut self, fly: usize) {
        let home = self.spawn_point();
        let f = &mut self.flies[fly];
        *f = Fly {
            pos: home,
            home,
            mode: Mode::Spawning,
            timer: FADE,
            phase: f.phase,
            blink: f.blink,
            ..Fly::default()
        };
    }

    /// The nearest free perch within LAND_REACH of `p`.
    fn nearest_perch(&self, p: [f32; 3]) -> Option<usize> {
        (0..self.perch_count)
            .filter(|&i| !self.perches[i].taken)
            .map(|i| (i, length(sub(self.perches[i].rest, p))))
            .filter(|&(_, d)| d <= LAND_REACH)
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(i, _)| i)
    }

    /// One DT of flight for every firefly and mote.
    fn substep(&mut self, calm: bool, rise: bool, speed: f32, share: usize) {
        let gather = unit(self.value(GATHER));
        let centre = add(
            add(self.anchors[0], self.anchors[1], 1.0),
            self.anchors[2],
            1.0,
        )
        .map(|v| v / 3.0);
        let mut landed = self
            .flies
            .iter()
            .filter(|f| matches!(f.mode, Mode::Landing | Mode::Perched))
            .count();
        for i in 0..SWARM_MAX {
            let f = self.flies[i];
            match f.mode {
                Mode::Flying | Mode::Spawning => {
                    let mut want = flow(f.pos, self.time, speed * self.flow_gain);
                    if f.back_left > 0.0 {
                        let home = sub(f.back, f.pos).map(|x| x / RETURN_PULL);
                        let pace = length(home);
                        let k = if pace > RETURN_SPEED {
                            RETURN_SPEED / pace
                        } else {
                            1.0
                        };
                        want = add(want, home, k);
                    }
                    let mut acc = [
                        (want[0] - f.vel[0]) / RELAX + TETHER * (f.home[0] - f.pos[0]),
                        (want[1] - f.vel[1]) / RELAX + TETHER * (f.home[1] - f.pos[1]),
                        (want[2] - f.vel[2]) / RELAX + TETHER * (f.home[2] - f.pos[2]),
                    ];
                    if gather > 0.0 {
                        let to = sub(centre, f.pos);
                        let d = length(to).max(1e-3);
                        acc = add(acc, to, GATHER_PULL * gather / d);
                    }
                    let r = f.pos[0].hypot(f.pos[2]).max(1e-3);
                    let out = (r - (AREA_R[1] - WALL)).max(0.0) - (AREA_R[0] + 0.5 - r).max(0.0);
                    acc[0] -= WALL_GAIN * out * f.pos[0] / r;
                    acc[2] -= WALL_GAIN * out * f.pos[2] / r;
                    acc[1] += WALL_GAIN
                        * ((AREA_Y[0] + 0.4 - f.pos[1]).max(0.0)
                            - (f.pos[1] - (AREA_Y[1] - 0.5)).max(0.0));
                    let d = clear(f.pos);
                    if d < CAMERA_CLEAR + REPEL_MARGIN {
                        let h = 0.05;
                        let (x, z) = (f64::from(f.pos[0]), f64::from(f.pos[2]));
                        let g = [
                            from_cameras(x + h, z) - from_cameras(x - h, z),
                            from_cameras(x, z + h) - from_cameras(x, z - h),
                        ];
                        let n = g[0].hypot(g[1]);
                        if n > 1e-9 {
                            let push = REPEL_GAIN * (CAMERA_CLEAR + REPEL_MARGIN - d) as f32;
                            acc[0] += push * (g[0] / n) as f32;
                            acc[2] += push * (g[1] / n) as f32;
                        }
                    }
                    let fly = &mut self.flies[i];
                    fly.vel = add(fly.vel, acc, DT);
                    fly.pos = add(fly.pos, fly.vel, DT);
                    fly.grace = (fly.grace - DT).max(0.0);
                    fly.back_left = (fly.back_left - DT).max(0.0);
                    if fly.mode == Mode::Spawning {
                        fly.timer -= DT;
                        if fly.timer <= 0.0 {
                            fly.mode = Mode::Flying;
                            fly.timer = 0.0;
                        }
                    }
                    let (pos, grace) = (fly.pos, fly.grace);
                    if !inside_area(pos, grace <= 0.0) || clear(pos) < CAMERA_CLEAR - REPEL_LIMIT {
                        self.fade_out(i);
                    } else if f.mode == Mode::Flying
                        && calm
                        && landed < share
                        && (next(&mut self.rng) as f32) < LAND_RATE * DT
                        && let Some(p) = self.nearest_perch(pos)
                    {
                        self.perches[p].taken = true;
                        let fly = &mut self.flies[i];
                        fly.mode = Mode::Landing;
                        fly.perch = p as u8;
                        fly.timer = 0.0;
                        landed += 1;
                    }
                }
                Mode::Landing => {
                    if rise {
                        self.take_off(i);
                        continue;
                    }
                    let target = self.perch_head(f.perch as usize);
                    let to = sub(target, f.pos);
                    let dist = length(to);
                    let taper = (1.0 - f.timer / LAND_TAPER).max(0.0);
                    let drift = flow(f.pos, self.time, speed);
                    let pace = ARRIVE.min(dist / ARRIVE_SLOW) / dist.max(1e-6);
                    let fly = &mut self.flies[i];
                    for k in 0..3 {
                        let want = to[k] * pace + taper * drift[k];
                        fly.vel[k] += (want - fly.vel[k]) * DT / ARRIVE_TAU;
                    }
                    fly.pos = add(fly.pos, fly.vel, DT);
                    fly.timer += DT;
                    if clear(fly.pos) < CAMERA_CLEAR {
                        // Its path crossed the clearance: fly on (the repulsion takes it out).
                        fly.mode = Mode::Flying;
                        self.release(i);
                    } else if length(sub(target, fly.pos)) <= SNAP {
                        fly.mode = Mode::Perched;
                        fly.pos = target;
                        fly.vel = [0.0; 3];
                    }
                }
                Mode::Perched => {
                    if rise {
                        self.take_off(i);
                    } else {
                        self.flies[i].pos = self.perch_head(f.perch as usize);
                    }
                }
                Mode::Current => {
                    let via = self.current_via;
                    let fly = &mut self.flies[i];
                    fly.timer += DT;
                    let u = (fly.timer / CURRENT_TRAVEL).min(1.0);
                    let (pos, slope) = bezier(fly.from, via, CURRENT_END, u);
                    fly.pos = pos;
                    fly.vel = slope.map(|v| v / CURRENT_TRAVEL);
                    if fly.timer >= CURRENT_TRAVEL {
                        // Arrived: it rises on into the canopy as it fades.
                        (fly.mode, fly.timer) = (Mode::Fading, FADE);
                    }
                }
                Mode::Fading => {
                    let fly = &mut self.flies[i];
                    let coast = (-DT / COAST).exp();
                    fly.vel = fly.vel.map(|v| v * coast);
                    fly.pos = add(fly.pos, fly.vel, DT);
                    fly.timer -= DT;
                    if fly.timer <= 0.0 {
                        self.respawn(i);
                    }
                }
            }
        }
        for m in self.pollen.iter_mut().filter(|m| m.life > 0.0) {
            let drift = flow(m.pos, self.time, speed);
            for (k, d) in drift.iter().enumerate() {
                let want = POLLEN_FLOW * d + if k == 1 { POLLEN_RISE } else { 0.0 };
                m.vel[k] += (want - m.vel[k]) * DT / RELAX;
            }
            m.pos = add(m.pos, m.vel, DT);
            m.life -= DT;
        }
        for w in self.wisps.iter_mut().filter(|w| w.life > 0.0) {
            let head = w.points[0];
            let drift = flow(head, self.time, speed * self.flow_gain);
            let vel = [
                WISP_SPEED * w.dir[0] + drift[0],
                drift[1],
                WISP_SPEED * w.dir[1] + drift[2],
            ];
            let head = add(head, vel, DT);
            w.tick -= DT;
            if w.tick <= 0.0 {
                w.points.copy_within(0..WISP_POINTS - 1, 1);
                w.tick += WISP_STEP;
            }
            w.points[0] = head;
            w.life = (w.life - DT).max(0.0);
        }
        self.time += DT;
    }

    /// Lifetimes age by the part of a stall flight skipped: anything that would have ended in
    /// it is gone, nothing new starts in it.
    fn age(&mut self, seconds: f32) {
        let via = self.current_via;
        for i in 0..SWARM_MAX {
            let f = &mut self.flies[i];
            f.back_left = (f.back_left - seconds).max(0.0);
            let mut seconds = seconds;
            if f.mode == Mode::Current {
                f.timer += seconds;
                let u = (f.timer / CURRENT_TRAVEL).min(1.0);
                (f.pos, f.vel) = bezier(f.from, via, CURRENT_END, u);
                f.vel = f.vel.map(|v| v / CURRENT_TRAVEL);
                if f.timer < CURRENT_TRAVEL {
                    continue;
                }
                // What is left of the stall goes on into the fade.
                seconds = f.timer - CURRENT_TRAVEL;
                (f.mode, f.timer) = (Mode::Fading, FADE);
            }
            match f.mode {
                Mode::Fading | Mode::Spawning => {
                    f.timer -= seconds;
                    // What is left of the stall carries on into the fade in.
                    if f.mode == Mode::Fading && f.timer <= 0.0 {
                        let over = -f.timer;
                        self.respawn(i);
                        self.flies[i].timer -= over;
                    }
                    let f = &mut self.flies[i];
                    if f.mode == Mode::Spawning && f.timer <= 0.0 {
                        f.mode = Mode::Flying;
                        f.timer = 0.0;
                    }
                }
                _ => {}
            }
        }
        for m in self.pollen.iter_mut() {
            m.life = (m.life - seconds).max(0.0);
        }
        for w in self.wisps.iter_mut() {
            w.life = (w.life - seconds).max(0.0);
        }
    }

    fn update_anchors(&mut self) {
        if !self.posed {
            self.anchors = [self.fallback; 3];
            return;
        }
        let lift = [0.0, self.value(HOVER), 0.0];
        let e = [
            self.pose[0] + self.value(TILT),
            self.pose[1],
            self.pose[2] + self.value(SWAY),
        ];
        for i in 0..3 {
            self.anchors[i] = add(add(self.base, lift, 1.0), rotate(self.local[i], e), 1.0);
        }
    }

    /// One frame. `stepped`: the host stepped Signal this frame (else nothing moves, whatever
    /// `forward` the copied values hold); `reduced` holds every firefly, mote and timer.
    pub fn step(&mut self, stepped: bool, reduced: bool, count: usize) -> &[f32; SWARM_LEN] {
        let count = count.min(SWARM_MAX);
        if stepped && self.value(JUMPED) > 0.5 {
            self.clear_transients();
        }
        self.update_anchors();
        let forward = if stepped && !reduced {
            self.value(FORWARD).max(0.0)
        } else {
            0.0
        };
        if forward > 0.0 {
            let intensity = unit(self.value(INTENSITY));
            // A gathering forest lifts the perched fireflies and lands none.
            let gathering = self.value(GATHER) > 0.0;
            let calm = intensity < CALM_INTENSITY
                && unit(self.value(WIND_STRENGTH)) < CALM_WIND
                && self.perch_count > 0
                && !gathering;
            let rise = intensity > TAKEOFF_INTENSITY || gathering;
            let speed = FLOW_REST + FLOW_LOUD * intensity;
            let share = (LAND_SHARE * count as f32) as usize;
            self.debt += f64::from(forward);
            let skipped = (self.debt - f64::from(MAX_DEBT)).max(0.0);
            self.debt -= skipped;
            self.breathe(skipped > 0.0);
            // A stall past the start drops the current (missed, never replayed late).
            if !self.front_on || (skipped > 0.0 && self.front_age >= CURRENT_START) {
                self.current_due = false;
            } else if self.current_due
                && skipped == 0.0
                && self.front_age >= CURRENT_START
                && unit(self.value(FIREFLIES)) >= CURRENT_LEVEL
            {
                self.current_due = false;
                self.enrol(count);
            }
            let dt = f64::from(DT);
            // DT and forward are f32: 600 substeps carry ~3e-7 s of rounding.
            let n = ((self.debt + 1e-6) / dt).floor() as usize;
            // The front sweeps evenly over this frame's substeps (none: it waits for the next).
            let (from, to) = (self.front, self.front_to);
            let sweep = self.front_on && skipped == 0.0 && to > from;
            let mut before = [0.0f32; SWARM_MAX];
            let mut dust = [0.0f32; POLLEN_MAX];
            for k in 1..=n {
                if sweep {
                    for (r, f) in before.iter_mut().zip(&self.flies) {
                        *r = f.pos[0].hypot(f.pos[2]);
                    }
                    for (r, m) in dust.iter_mut().zip(&self.pollen) {
                        *r = m.pos[0].hypot(m.pos[2]);
                    }
                }
                self.substep(calm, rise, speed, share);
                // A stall drops births (the pollen of the skipped time is never replayed).
                if skipped == 0.0 {
                    self.emit();
                }
                if sweep {
                    let at = |k: usize| from + (to - from) * k as f32 / n as f32;
                    self.cross(&before, &dust, at(k - 1), at(k));
                }
            }
            if n > 0 {
                self.front = to;
            }
            self.debt = (self.debt - n as f64 * dt).max(0.0);
            if skipped > 0.0 {
                self.age(skipped as f32);
            }
        }
        self.write(count);
        &self.output
    }

    fn write(&mut self, count: usize) {
        let level = f64::from(unit(self.value(FIREFLIES)));
        let colours = SWARM_MAX * 16;
        for i in 0..SWARM_MAX {
            let f = &self.flies[i];
            let blink = 0.5 + 0.5 * f64::from(self.time * f.blink + f.phase).sin();
            let fade = match f.mode {
                Mode::Fading => (f.timer / FADE).clamp(0.0, 1.0),
                Mode::Spawning => (1.0 - f.timer / FADE).clamp(0.0, 1.0),
                _ => 1.0,
            };
            let b = if i < count {
                (level * (1.0 - BLINK + BLINK * blink)) as f32 * fade
            } else {
                0.0
            };
            let size = 0.5 + b;
            // A current's member streaks along its speed (at most STREAK_MAX), the rest stay round.
            let speed = length(f.vel);
            let streak = if f.mode == Mode::Current && speed > 1e-4 {
                (1.0 + speed).min(STREAK_MAX)
            } else {
                1.0
            };
            let n = if streak > 1.0 {
                f.vel.map(|v| v / speed)
            } else {
                [0.0; 3]
            };
            let m = &mut self.output[i * 16..i * 16 + 16];
            m.fill(0.0);
            // size x (I + (streak - 1) n n^T): symmetric, so column- and row-major agree.
            for row in 0..3 {
                for col in 0..3 {
                    let id = if row == col { 1.0 } else { 0.0 };
                    m[col * 4 + row] = size * (id + (streak - 1.0) * n[row] * n[col]);
                }
            }
            m[15] = 1.0;
            m[12..15].copy_from_slice(&f.pos);
            // Above 1 so bloom catches it; a warm yellow-green.
            self.output[colours + i * 3..colours + i * 3 + 3].copy_from_slice(&[
                2.0 * b,
                2.0 * b,
                1.4 * b,
            ]);
        }
        // The first four fireflies light the fog cards: always the same ones.
        let lights = SWARM_MAX * 19;
        for i in 0..SWARM_LIGHTS {
            let at = lights + i * 4;
            self.output.copy_within(i * 16 + 12..i * 16 + 15, at);
            self.output[at + 3] = self.output[colours + i * 3] / 2.0;
        }
        let mut alive = 0;
        let colours = MOTES_AT + MOTE_MAX * 16;
        let mut put =
            |output: &mut [f32; SWARM_LEN], i: usize, pos: [f32; 3], rgb: [f32; 3], k: f32| {
                let m = &mut output[MOTES_AT + i * 16..MOTES_AT + i * 16 + 16];
                m.fill(0.0);
                if k > 0.0 {
                    (m[0], m[5], m[10], m[15]) = (1.0, 1.0, 1.0, 1.0);
                    m[12..15].copy_from_slice(&pos);
                    alive += 1;
                }
                output[colours + i * 3..colours + i * 3 + 3].copy_from_slice(&rgb.map(|c| c * k));
            };
        for (i, m) in self.pollen.iter().enumerate() {
            let k = if m.life > 0.0 {
                (m.life / m.span.max(1e-6)).clamp(0.0, 1.0).sqrt()
            } else {
                0.0
            };
            put(&mut self.output, i, m.pos, POLLEN_RGB, k);
        }
        for (w, wisp) in self.wisps.iter().enumerate() {
            for (j, p) in wisp.points.iter().enumerate() {
                let k =
                    (wisp.life / WISP_LIFE).clamp(0.0, 1.0) * (1.0 - j as f32 / WISP_POINTS as f32);
                put(
                    &mut self.output,
                    POLLEN_MAX + w * WISP_POINTS + j,
                    *p,
                    WISP_RGB,
                    k,
                );
            }
        }
        self.output[SWARM_LEN - 1] = alive as f32;
    }

    /// Choose at most PERCH_MAX of the first `n` candidate rows (seeded, inside the clearing,
    /// clear of the lenses). Flies on or landing on old perches take off. Returns the count.
    pub fn commit_perches(&mut self, n: usize) -> usize {
        for i in 0..SWARM_MAX {
            if matches!(self.flies[i].mode, Mode::Landing | Mode::Perched) {
                self.take_off(i);
            }
        }
        let n = n.min(self.perch_input.len() / PERCH_ROW);
        let mut state = 0x9e37_79b9u32 ^ n as u32;
        self.perch_count = 0;
        let mut seen = 0usize;
        for row in 0..n {
            let r = &self.perch_input[row * PERCH_ROW..row * PERCH_ROW + PERCH_ROW];
            if !r.iter().all(|x| x.is_finite()) || r[5] <= 0.0 || !(0.0..=1.0).contains(&r[6]) {
                continue;
            }
            let rest = [r[0], r[1], r[2]];
            let radius = rest[0].hypot(rest[2]);
            // Inside AREA and outside the repulsion band, so a perched firefly is never pushed.
            if !(AREA_R[0]..=AREA_R[1]).contains(&radius)
                || !(AREA_Y[0]..=AREA_Y[1]).contains(&rest[1])
                || clear(rest) <= CAMERA_CLEAR + REPEL_MARGIN
            {
                continue;
            }
            let perch = Perch {
                rest,
                root: [r[3], r[4]],
                tall: r[5],
                h: r[6],
                k: harmonic([r[3], r[4]]),
                taken: false,
            };
            // Reservoir sampling: every valid row is equally likely to be kept.
            if self.perch_count < PERCH_MAX {
                self.perches[self.perch_count] = perch;
                self.perch_count += 1;
            } else {
                let j = (next(&mut state) * (seen + 1) as f64) as usize;
                if j < PERCH_MAX {
                    self.perches[j] = perch;
                }
            }
            seen += 1;
        }
        self.perch_count
    }

    /// Titania's base position and rotation, read with the anchors in `anchor_input` (local
    /// x, y, z, r for each). Anything non-finite keeps the fallback anchors.
    pub fn set_pose(&mut self, base: [f32; 3], pose: [f32; 3]) {
        let a = self.anchor_input;
        if !base
            .iter()
            .chain(pose.iter())
            .chain(a.iter())
            .all(|x| x.is_finite())
        {
            return;
        }
        self.local = [[a[0], a[1], a[2]], [a[4], a[5], a[6]], [a[8], a[9], a[10]]];
        (self.base, self.pose, self.posed) = (base, pose, true);
    }

    #[cfg(test)]
    pub(crate) fn mode(&self, i: usize) -> Mode {
        self.flies[i].mode
    }
}

/// Create a swarm from `seed`, its anchors at (x, y, z) until `swarm_set_pose`; free it with
/// `swarm_free`.
#[unsafe(no_mangle)]
pub extern "C" fn swarm_new(seed: u32, x: f32, y: f32, z: f32) -> *mut Swarm {
    Box::into_raw(Box::new(Swarm::new(seed, [x, y, z])))
}

/// Release a swarm from `swarm_new`. Null is ignored.
///
/// # Safety
/// `swarm` is null or came from `swarm_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_free(swarm: *mut Swarm) {
    if !swarm.is_null() {
        drop(unsafe { Box::from_raw(swarm) });
    }
}

/// The swarm's copy of Signal's output (OUTPUT_LEN floats), which JS fills each frame.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_values(swarm: *mut Swarm) -> *mut f32 {
    unsafe { swarm.as_mut() }.map_or(core::ptr::null_mut(), |s| s.values.as_mut_ptr())
}

/// Advance the swarm; returns the output array (SWARM_LEN floats), null for a null swarm.
/// `stepped >= 0.5`: the host stepped Signal this frame; `reduced >= 0.5`: reduced motion;
/// `count` is clamped to SWARM_MAX.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_step(
    swarm: *mut Swarm,
    stepped: f32,
    reduced: f32,
    count: u32,
) -> *const f32 {
    unsafe { swarm.as_mut() }.map_or(core::ptr::null(), |s| {
        s.step(stepped >= 0.5, reduced >= 0.5, count as usize)
            .as_ptr()
    })
}

/// Reset or a new song: fireflies start over from `seed`; perches and pose stay.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_reseed(swarm: *mut Swarm, seed: u32) {
    if let Some(s) = unsafe { swarm.as_mut() } {
        s.reseed(seed);
    }
}

/// A transport seek: clear what a gesture started; positions stay.
///
/// See `Swarm::count`; 0 for a null swarm.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_count(swarm: *const Swarm, what: u32) -> u32 {
    unsafe { swarm.as_ref() }.map_or(0, |s| s.count(what))
}

/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_clear_transients(swarm: *mut Swarm) {
    if let Some(s) = unsafe { swarm.as_mut() } {
        s.clear_transients();
    }
}

/// Room for `n` perch candidate rows (PERCH_ROW floats each); null for a null swarm, n = 0 or
/// more than PERCH_CANDIDATES. Allocates once per call (on load, never per frame).
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_perch_input(swarm: *mut Swarm, n: u32) -> *mut f32 {
    let n = n as usize;
    match unsafe { swarm.as_mut() } {
        Some(s) if (1..=PERCH_CANDIDATES).contains(&n) => {
            s.perch_input.clear();
            s.perch_input.resize(n * PERCH_ROW, 0.0);
            s.perch_input.as_mut_ptr()
        }
        _ => core::ptr::null_mut(),
    }
}

/// Use the first `n` rows of the perch input; returns how many perches were kept.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_perch_commit(swarm: *mut Swarm, n: u32) -> u32 {
    unsafe { swarm.as_mut() }.map_or(0, |s| s.commit_perches(n as usize) as u32)
}

/// Twelve floats JS fills with the three anchors (local x, y, z, r) before `swarm_set_pose`.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_anchor_input(swarm: *mut Swarm) -> *mut f32 {
    unsafe { swarm.as_mut() }.map_or(core::ptr::null_mut(), |s| s.anchor_input.as_mut_ptr())
}

/// Titania's base position (x, y, z) and rotation (three.js Euler XYZ), once she loads.
///
/// # Safety
/// `swarm` is null or a live pointer from `swarm_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn swarm_set_pose(
    swarm: *mut Swarm,
    base_x: f32,
    base_y: f32,
    base_z: f32,
    pose_x: f32,
    pose_y: f32,
    pose_z: f32,
) {
    if let Some(s) = unsafe { swarm.as_mut() } {
        s.set_pose([base_x, base_y, base_z], [pose_x, pose_y, pose_z]);
    }
}

#[cfg(test)]
mod tests;
