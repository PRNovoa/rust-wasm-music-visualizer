//! The song's cue timeline: what the scan heard, indexed by media time, so playback reads the
//! part of the song it is at instead of rebuilding it from the live analyser.
//!
//! - Four curves, one value per scan frame (60 Hz): overall intensity (how loud this part is
//!   for this song, 0..1), the song-scaled mid and high levels, and the local rhythm (how well
//!   this part of the song keeps the beat grid, 0..1; prescan.rs `local_rhythm`).
//! - Bass attacks: the time and strength (0..1) of every strike the scan detected.
//!
//! Timestamps are the centre of each frame's analysis window: frame i's 2048-sample window
//! ends at (i + 1) / 60 s, so its centre is 1024 samples earlier. A curve sample k sits at
//! `origin + k * hop`. Attacks use the same convention (see `ATTACK_LAG`).
//!
//! Flat layout (what the scan returns and the playing `Signal` copies once per song):
//! `[origin, hop, frames, attacks, intensity * frames, mid * frames, high * frames,
//!   rhythm * frames, attack time * attacks, attack strength * attacks]`.

use crate::util::unit;

pub const HEADER: usize = 4;
pub const CURVES: usize = 4;
/// The scan accepts up to an hour (prescan.rs) at 60 frames a second.
pub const MAX_FRAMES: usize = 3600 * 60 + 2;
/// The strike lockout (0.1 s) allows at most one attack every 6 frames.
pub const MAX_ATTACKS: usize = MAX_FRAMES / 6 + 1;
pub const MAX_LEN: usize = HEADER + CURVES * MAX_FRAMES + 2 * MAX_ATTACKS;
/// An attack shown more than this late (a stalled frame, a slow device) is dropped instead of
/// flashing out of time; at 30 fps a frame is 33 ms, so normal playback never drops one.
pub const LATE: f64 = 0.1;
/// Intensity: the power mean over this many seconds around each frame. Long enough that
/// single kicks do not pump it, short enough to follow a passage (Designed).
pub const INTENSITY_WINDOW: f64 = 1.0;
/// Relative part: the song's quiet (10th percentile) to loud (98th) level in dB, over at
/// least MIN_SPAN dB, so a flat recording (a steady pad, noise) stays near its floor instead
/// of stretching to a storm.
const QUIET: f32 = 0.10;
const LOUD: f32 = 0.98;
const MIN_SPAN_DB: f64 = 12.0;
/// Absolute part, in dB of the RMS feature at the tuned 70 % gain: 0.05 (-26 dB) is a quiet
/// passage and 0.25 (-12 dB) a loud mix (TYPICAL_MUSIC in signal.rs is 0.2). Designed.
pub const ABS_QUIET_DB: f64 = -26.0;
pub const ABS_LOUD_DB: f64 = -12.0;
/// Weight of the song-relative level against the absolute one (Designed).
const RELATIVE: f64 = 0.7;
/// RMS feature power below the silence gate (features.rs, 0.002).
const SILENT_POWER: f64 = 4e-6;

/// Intensity from a power level alone (no song statistics): the live fallback.
pub fn absolute_intensity(power: f64) -> f32 {
    if !(power.is_finite() && power > SILENT_POWER) {
        return 0.0;
    }
    let db = 10.0 * power.log10();
    unit(((db - ABS_QUIET_DB) / (ABS_LOUD_DB - ABS_QUIET_DB)) as f32)
}

/// The timeline a playing `Signal` owns: validated once, then read with no allocation.
#[derive(Default)]
pub struct Cues {
    data: Vec<f32>,
    frames: usize,
    attacks: usize,
    origin: f64,
    hop: f64,
    /// Next attack not yet consumed or dropped.
    cursor: usize,
}

impl Cues {
    pub fn is_active(&self) -> bool {
        self.frames > 0
    }

    /// Drop the timeline and make room for a new one of `len` floats (the one allocation per
    /// song). None for a length no scan produces; the timeline stays empty until `commit`.
    pub fn input(&mut self, len: usize) -> Option<&mut [f32]> {
        *self = Cues::default();
        if !(HEADER..=MAX_LEN).contains(&len) {
            return None;
        }
        self.data = vec![0.0; len];
        Some(&mut self.data[..])
    }

    /// Check the input and use it. False (and empty) for anything a scan cannot produce.
    pub fn commit(&mut self) -> bool {
        let valid = self.check();
        if valid {
            let d = &self.data;
            (self.origin, self.hop) = (f64::from(d[0]), f64::from(d[1]));
            (self.frames, self.attacks) = (d[2] as usize, d[3] as usize);
            self.cursor = 0;
        } else {
            *self = Cues::default();
        }
        valid
    }

    fn check(&self) -> bool {
        let d = &self.data;
        if d.len() < HEADER || !d.iter().all(|x| x.is_finite()) {
            return false;
        }
        let count = |x: f32| x >= 0.0 && x.fract() == 0.0;
        let (origin, hop, frames, attacks) = (d[0], d[1], d[2], d[3]);
        if !((-1.0..=1.0).contains(&origin)
            && (0.001..=0.1).contains(&hop)
            && count(frames)
            && count(attacks))
        {
            return false;
        }
        let (n, m) = (frames as usize, attacks as usize);
        if !(1..=MAX_FRAMES).contains(&n)
            || m > MAX_ATTACKS
            || d.len() != HEADER + CURVES * n + 2 * m
        {
            return false;
        }
        let (curves, events) = d[HEADER..].split_at(CURVES * n);
        let (times, strengths) = events.split_at(m);
        let end = f64::from(origin) + n as f64 * f64::from(hop) + 1.0;
        curves
            .iter()
            .chain(strengths)
            .all(|x| (0.0..=1.0).contains(x))
            && times.windows(2).all(|w| w[0] <= w[1])
            && times
                .iter()
                .all(|&t| (f64::from(origin) - 1.0..=end).contains(&f64::from(t)))
    }

    /// Curve `which` (0 intensity, 1 mid, 2 high, 3 rhythm) at media time `t`, linearly interpolated;
    /// before the first or after the last sample it holds that sample. 0 without a timeline.
    fn curve(&self, which: usize, t: f64) -> f32 {
        if self.frames == 0 || !t.is_finite() {
            return 0.0;
        }
        let v = &self.data[HEADER + which * self.frames..HEADER + (which + 1) * self.frames];
        let x = ((t - self.origin) / self.hop).clamp(0.0, (self.frames - 1) as f64);
        let i = x as usize;
        let j = (i + 1).min(self.frames - 1);
        let f = (x - i as f64) as f32;
        v[i] + (v[j] - v[i]) * f
    }

    pub fn intensity(&self, t: f64) -> f32 {
        self.curve(0, t)
    }
    pub fn mid(&self, t: f64) -> f32 {
        self.curve(1, t)
    }
    pub fn high(&self, t: f64) -> f32 {
        self.curve(2, t)
    }
    pub fn rhythm(&self, t: f64) -> f32 {
        self.curve(3, t)
    }

    fn time(&self, k: usize) -> f64 {
        f64::from(self.data[HEADER + CURVES * self.frames + k])
    }

    /// Put the cursor at the first attack after `t - LATE`: after a seek, loop wrap or reset an
    /// attack at most LATE before the new position still shows (a song that starts on a hit),
    /// nothing earlier is replayed.
    pub fn seek(&mut self, t: f64) {
        let t = t - LATE;
        let (mut lo, mut hi) = (0, self.attacks);
        while lo < hi {
            let mid = (lo + hi) / 2;
            if self.time(mid) <= t {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        self.cursor = lo;
    }

    /// Consume every attack up to `t`. Returns the time and strength of the strongest one that
    /// is at most LATE seconds old (several between two frames make one accent); older ones
    /// are dropped.
    pub fn take(&mut self, t: f64) -> Option<(f64, f32)> {
        let mut best: Option<(f64, f32)> = None;
        while self.cursor < self.attacks && self.time(self.cursor) <= t {
            let time = self.time(self.cursor);
            if time >= t - LATE {
                let s = self.data[HEADER + CURVES * self.frames + self.attacks + self.cursor];
                if best.is_none_or(|(_, b)| s > b) {
                    best = Some((time, s));
                }
            }
            self.cursor += 1;
        }
        best
    }

    /// Bytes the timeline holds.
    pub fn bytes(&self) -> usize {
        self.data.len() * 4
    }
}

/// Build the flat timeline from the scan's frames (`[rms, bass, mid, high]` at the scan gain,
/// already on the scan's scale), each frame's uncapped power (`power`, the RMS feature's
/// square before its cap at 1: loud passages keep their contrast), the song's band mapping
/// `level(band, x)` (0 bass, 1 mid, 2 high), the strike frame indices, the window centre
/// offset `centre` (seconds before each frame's end) and the frame interval `hop`. `tuned`
/// rescales the level to the tuned 70 % gain for the absolute part. `rhythm` is the local
/// rhythm of each frame (missing frames: none).
#[allow(clippy::too_many_arguments)]
pub fn build(
    frames: &[[f32; 4]],
    power: &[f32],
    rhythm: &[f32],
    level: impl Fn(usize, f32) -> f32,
    strikes: &[usize],
    centre: f64,
    hop: f64,
    tuned: f64,
) -> Vec<f32> {
    let n = frames.len();
    let mut out = Vec::with_capacity(HEADER + CURVES * n + 2 * strikes.len());
    out.extend([
        (hop - centre) as f32,
        hop as f32,
        n as f32,
        strikes.len() as f32,
    ]);
    // Centred power mean over INTENSITY_WINDOW from prefix sums.
    let mut prefix = Vec::with_capacity(n + 1);
    prefix.push(0.0f64);
    for (f, &p) in frames.iter().zip(power) {
        // The silence gate of the features applies; the cap does not.
        let p = if f[0] > 0.0 && p.is_finite() {
            f64::from(p)
        } else {
            0.0
        };
        prefix.push(prefix.last().unwrap_or(&0.0) + p * tuned * tuned);
    }
    let half = ((INTENSITY_WINDOW / hop) / 2.0).round() as usize;
    let power: Vec<f64> = (0..n)
        .map(|i| {
            let (a, b) = (i.saturating_sub(half), (i + half + 1).min(n));
            (prefix[b] - prefix[a]) / (b - a) as f64
        })
        .collect();
    let db = |p: f64| 10.0 * p.max(SILENT_POWER).log10();
    let mut voiced: Vec<f64> = power
        .iter()
        .filter(|&&p| p > SILENT_POWER)
        .map(|&p| db(p))
        .collect();
    voiced.sort_by(f64::total_cmp);
    let at = |p: f32| voiced[((voiced.len() - 1) as f32 * p).round() as usize];
    let range = (voiced.len() >= (1.0 / hop) as usize).then(|| {
        let floor = at(QUIET);
        (floor, (at(LOUD) - floor).max(MIN_SPAN_DB))
    });
    out.extend(power.iter().map(|&p| {
        if p <= SILENT_POWER {
            return 0.0;
        }
        let relative = range.map_or(0.0, |(floor, span)| (db(p) - floor) / span);
        let absolute = f64::from(absolute_intensity(p));
        unit((RELATIVE * relative.clamp(0.0, 1.0) + (1.0 - RELATIVE) * absolute) as f32)
    }));
    for band in [1, 2] {
        out.extend(frames.iter().map(|f| level(band, f[band + 1])));
    }
    out.extend((0..n).map(|i| rhythm.get(i).copied().map_or(0.0, unit)));
    out.extend(
        strikes
            .iter()
            .map(|&i| ((i + 1) as f64 * hop - centre - ATTACK_LAG) as f32),
    );
    out.extend(strikes.iter().map(|&i| {
        let peak = frames[i..(i + ACCENT_FRAMES + 1).min(n)]
            .iter()
            .fold(0.0f32, |m, f| m.max(f[1]));
        level(0, peak)
    }));
    out
}

/// How long before the firing frame's window centre the attack began. Measured on kicks off
/// the frame grid at 48 kHz (prescan.rs `timeline_attacks_land_on_the_kicks`): the centre is
/// already on time (median error -1 ms, range -10..+7 ms, within one frame), so 0.
pub const ATTACK_LAG: f64 = 0.0;
/// An attack's strength is its song-scaled bass peak over this many frames after the strike
/// (the FFT peaks a frame or two after it fires).
const ACCENT_FRAMES: usize = 5;

#[cfg(test)]
pub mod tests {
    use super::*;

    /// A timeline of `seconds` at 60 Hz: constant curves and attacks at `times` (strength
    /// from the pair).
    /// A timeline with constant curves, rhythm 1 throughout, and `attacks`.
    pub fn timeline(seconds: f64, curves: [f32; 3], attacks: &[(f64, f32)]) -> Vec<f32> {
        timeline_rhythm(seconds, curves, |_| 1.0, attacks)
    }

    /// The same with the local rhythm a function of time.
    pub fn timeline_rhythm(
        seconds: f64,
        curves: [f32; 3],
        rhythm: impl Fn(f64) -> f32,
        attacks: &[(f64, f32)],
    ) -> Vec<f32> {
        let n = (seconds * 60.0) as usize;
        let mut d = vec![0.0, 1.0 / 60.0, n as f32, attacks.len() as f32];
        for c in curves {
            d.extend(std::iter::repeat_n(c, n));
        }
        d.extend((0..n).map(|k| rhythm(k as f64 / 60.0)));
        d.extend(attacks.iter().map(|a| a.0 as f32));
        d.extend(attacks.iter().map(|a| a.1));
        d
    }

    fn load(data: &[f32]) -> Cues {
        let mut c = Cues::default();
        if let Some(input) = c.input(data.len()) {
            input.copy_from_slice(data);
            c.commit();
        }
        c
    }

    #[test]
    fn only_a_timeline_a_scan_can_produce_is_used() {
        let good = timeline(2.0, [0.5, 0.2, 0.1], &[(0.5, 0.8), (1.0, 0.3)]);
        assert!(load(&good).is_active());
        let broken = |f: &dyn Fn(&mut Vec<f32>)| {
            let mut d = good.clone();
            f(&mut d);
            load(&d).is_active()
        };
        assert!(!broken(&|d| d.truncate(d.len() - 1)), "length");
        assert!(!broken(&|d| d[2] = 1.5), "fractional count");
        assert!(!broken(&|d| d[1] = 0.0), "hop");
        assert!(!broken(&|d| d[0] = f32::NAN), "origin");
        assert!(!broken(&|d| d[HEADER + 3] = 1.5), "curve above 1");
        assert!(
            !broken(&|d| d[HEADER + 7] = f32::INFINITY),
            "curve not finite"
        );
        let t = HEADER + CURVES * 120;
        assert!(!broken(&|d| d.swap(t, t + 1)), "attacks out of order");
        assert!(!broken(&|d| d[t + 1] = 99.0), "attack after the song");
        assert!(!broken(&|d| d[t + 2] = -0.1), "strength below 0");
        assert!(Cues::default().input(MAX_LEN + 1).is_none());
        assert!(Cues::default().input(2).is_none());
        // A failed load leaves no timeline, and reading it is safe.
        let mut c = load(&good);
        c.input(3);
        assert!(!c.is_active() && c.intensity(1.0) == 0.0 && c.take(5.0).is_none());
    }

    #[test]
    fn curves_interpolate_and_hold_at_the_ends() {
        let mut d = timeline(1.0, [0.0, 0.0, 0.0], &[]);
        d[HEADER + 10] = 1.0; // intensity at 10/60 s
        let c = load(&d);
        assert!((c.intensity(10.0 / 60.0) - 1.0).abs() < 1e-4); // hop is stored as f32
        assert!((c.intensity(10.5 / 60.0) - 0.5).abs() < 1e-5);
        assert_eq!(c.intensity(-5.0), 0.0);
        assert_eq!(c.intensity(99.0), 0.0);
        assert_eq!(c.intensity(f64::NAN), 0.0);
    }

    #[test]
    fn attacks_are_taken_once_late_ones_dropped_and_seeks_never_replay() {
        let attacks = [(1.0, 0.2), (1.01, 0.9), (1.5, 0.5), (2.0, 0.7), (3.0, 0.4)];
        let mut c = load(&timeline(4.0, [0.0; 3], &attacks));
        // Two attacks between frames make one accent, the stronger.
        let mut take = |t| c.take(t).map(|(_, s)| s);
        assert_eq!(take(0.99), None);
        assert_eq!(take(1.02), Some(0.9));
        assert_eq!(take(1.02), None, "consumed once");
        // A stalled frame: 1.5 is more than LATE old at 1.7, so it is dropped, not flashed.
        assert_eq!(take(1.7), None);
        // A seek back does not replay; the cursor is LATE before the new position.
        c.seek(1.62);
        assert_eq!(c.take(1.95), None);
        let (time, strength) = c.take(2.01).unwrap();
        assert_eq!(strength, 0.7);
        assert!((time - 2.0).abs() < 1e-6, "the attack's own time: {time}");
        c.seek(0.0);
        assert_eq!(c.take(1.005).map(|a| a.1), Some(0.2));
        c.seek(2.5);
        assert_eq!(c.take(3.05).map(|a| a.1), Some(0.4));
        // An attack just before the new position (a song starting on a hit) still shows.
        c.seek(3.05);
        assert_eq!(c.take(3.06).map(|a| a.1), Some(0.4));
        // Local support for the beat grid.
        assert_eq!(c.bytes(), 4 * (HEADER + CURVES * 240 + 10));
    }

    #[test]
    fn intensity_ignores_the_level_a_scan_heard_it_at() {
        // The same frames at another scan gain, with `tuned` undoing it: the same curve.
        let frames: Vec<[f32; 4]> = (0..600)
            .map(|i| {
                let loud = (200..400).contains(&i);
                [if loud { 0.3 } else { 0.03 }, 0.1, 0.1, 0.1]
            })
            .collect();
        let half: Vec<[f32; 4]> = frames.iter().map(|f| f.map(|x| x * 0.5)).collect();
        let level = |_: usize, x: f32| unit(x);
        let power = |f: &[[f32; 4]]| f.iter().map(|f| f[0] * f[0]).collect::<Vec<_>>();
        let a = build(
            &frames,
            &power(&frames),
            &[],
            level,
            &[],
            0.02,
            1.0 / 60.0,
            1.0,
        );
        let b = build(&half, &power(&half), &[], level, &[], 0.02, 1.0 / 60.0, 2.0);
        let curve = |d: &[f32]| d[HEADER..HEADER + 600].to_vec();
        assert!(
            curve(&a)
                .iter()
                .zip(curve(&b))
                .all(|(x, y)| (x - y).abs() < 1e-5)
        );
        assert!(a[HEADER + 100] < 0.1 && a[HEADER + 300] > 0.9, "{a:?}");
    }
}
