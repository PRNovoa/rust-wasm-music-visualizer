//! The song's cue timeline: what the scan heard, indexed by media time, so playback reads the
//! part of the song it is at instead of rebuilding it from the live analyser.
//!
//! - Five curves, one value per scan frame (60 Hz): overall intensity (how loud this part is
//!   for this song, 0..1), the song-scaled mid and high levels, the local rhythm (how well
//!   this part of the song keeps the beat grid, 0..1; prescan.rs `local_rhythm`), and the
//!   frame's loudness on a fixed dB scale (`loud`, what the song-scale reach is read from).
//! - Bass attacks: the time and strength (0..1) of every strike the scan detected.
//!
//! Timestamps are the centre of each frame's analysis window: frame i's 2048-sample window
//! ends at (i + 1) / 60 s, so its centre is 1024 samples earlier. A curve sample k sits at
//! `origin + k * hop`. Attacks use the same convention (see `ATTACK_LAG`).
//!
//! Flat layout (what the scan returns and the playing `Signal` copies once per song):
//! `[origin, hop, frames, attacks, intensity * frames, mid * frames, high * frames,
//!   rhythm * frames, loud * frames, attack time * attacks, attack strength * attacks]`.

use crate::onset::FLASH_COOLDOWN;
use crate::util::unit;

pub const HEADER: usize = 4;
pub const CURVES: usize = 5;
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

/// Gestures (One Breath, Task 12f): the attacks strong enough, in a sustained rise, and at
/// least GESTURE_SPACING apart, chosen strongest-first at `commit()` (Designed).
pub const GESTURE_MIN: f32 = 0.55;
/// A gesture is at least the song's attack strength at this percentile.
pub const GESTURE_PERCENTILE: f32 = 0.8;
pub const GESTURE_SPACING: f64 = 8.0;
/// Sustained: the intensity stays at least SUSTAIN_FLOOR over [t - 3, t + 1] s, or it rose by
/// RISE (the mean over [t - 4, t] against [t - 12, t - 8]) and holds (the mean over [t, t + 4]
/// within HOLD_SLACK of it), so an isolated thump in a quiet song is never a gesture.
pub const SUSTAIN_FLOOR: f32 = 0.4;
pub const RISE: f32 = 0.12;
pub const HOLD_SLACK: f32 = 0.05;

/// Reach (how far a breath travels, Task 12f Step 5): `loud` = (dBFS + 80) / 80, the frame's
/// physical level (power / 4 is its mean square). A frame is voiced from VOICED (-60 dBFS).
/// m(t) is the voiced mean over [t - REACH_WINDOW, t + REACH_WINDOW]; reach maps m from the
/// song's 20th to 80th percentile (of voiced frames) to 0..1, or, when those are closer than
/// REACH_SPAN (6 dB), around the median over REACH_FLAT (12 dB). A gain change shifts every
/// voiced `loud` equally, so the mapping cancels it.
pub const VOICED: f32 = 0.25;
pub const REACH_WINDOW: f64 = 10.0;
const REACH_SPAN: f32 = 0.075;
const REACH_FLAT: f32 = 0.15;

/// `loud` of one frame from its scan power (4 x mean square, uncapped); 0 for none.
pub fn loud(power: f32) -> f32 {
    if !(power.is_finite() && power > 0.0) {
        return 0.0;
    }
    unit((10.0 * (power / 4.0).log10() + 80.0) / 80.0)
}

/// The reach of each frame from the `loud` curve (see VOICED).
pub fn reach_curve(loud: &[f32], hop: f64) -> Vec<f32> {
    let n = loud.len();
    let mut sum = Vec::with_capacity(n + 1);
    let mut count = Vec::with_capacity(n + 1);
    sum.push(0.0f64);
    count.push(0u32);
    for &l in loud {
        let voiced = l >= VOICED;
        sum.push(sum[sum.len() - 1] + if voiced { f64::from(l) } else { 0.0 });
        count.push(count[count.len() - 1] + u32::from(voiced));
    }
    let half = (REACH_WINDOW / hop).round() as usize;
    let m: Vec<Option<f32>> = (0..n)
        .map(|k| {
            let (a, b) = (k.saturating_sub(half), (k + half + 1).min(n));
            let c = count[b] - count[a];
            (c > 0).then(|| ((sum[b] - sum[a]) / f64::from(c)) as f32)
        })
        .collect();
    let mut voiced: Vec<f32> = (0..n)
        .filter(|&k| loud[k] >= VOICED)
        .filter_map(|k| m[k])
        .collect();
    if voiced.is_empty() {
        return vec![0.0; n];
    }
    voiced.sort_by(f32::total_cmp);
    let at = |p: f32| voiced[((voiced.len() - 1) as f32 * p).round() as usize];
    let (q20, q50, q80) = (at(0.2), at(0.5), at(0.8));
    m.iter()
        .map(|m| match *m {
            None => 0.0,
            Some(m) if q80 - q20 >= REACH_SPAN => unit((m - q20) / (q80 - q20)),
            Some(m) => unit(0.5 + (m - q50) / REACH_FLAT),
        })
        .collect()
}

/// What an attack is to playback, decided once at `commit()`.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Kind {
    #[default]
    Ordinary,
    /// Inside the cooldown before a gesture: it moves (a plant kick) but releases no light, so
    /// the gesture keeps its flash permission.
    Reserved,
    /// A gesture: `take_gesture` delivers it, `take` skips it.
    Gesture,
}

/// An attack as `take` delivers it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Attack {
    pub time: f64,
    pub strength: f32,
    pub reserved: bool,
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
    /// Each attack's kind, and the gestures (time, strength) in time order.
    kinds: Vec<Kind>,
    gestures: Vec<(f64, f32)>,
    /// Next gesture not yet consumed or dropped (its own cursor, F5).
    gesture_cursor: usize,
    /// The song-scale reach of each frame (from the `loud` curve at `commit()`).
    reach: Vec<f32>,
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
            self.select();
            let loud = &self.data[HEADER + 4 * self.frames..HEADER + 5 * self.frames];
            self.reach = reach_curve(loud, self.hop);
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

    /// Curve `which` (0 intensity, 1 mid, 2 high, 3 rhythm, 4 loud) at media time `t`,
    /// linearly interpolated; before the first or after the last sample it holds that sample.
    /// 0 without a timeline.
    fn curve(&self, which: usize, t: f64) -> f32 {
        if self.frames == 0 {
            return 0.0;
        }
        self.sample(
            &self.data[HEADER + which * self.frames..HEADER + (which + 1) * self.frames],
            t,
        )
    }

    fn sample(&self, v: &[f32], t: f64) -> f32 {
        if v.is_empty() || !t.is_finite() {
            return 0.0;
        }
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
    /// The song-scale reach at `t` (a pure function of t: seek-safe). 0 without a timeline.
    pub fn reach(&self, t: f64) -> f32 {
        self.sample(&self.reach, t)
    }

    fn time(&self, k: usize) -> f64 {
        f64::from(self.data[HEADER + CURVES * self.frames + k])
    }

    fn strength(&self, k: usize) -> f32 {
        self.data[HEADER + CURVES * self.frames + self.attacks + k]
    }

    /// The gestures and the reserved attacks before them (the one allocation is here, per song).
    fn select(&mut self) {
        let (n, m) = (self.frames, self.attacks);
        let intensity = &self.data[HEADER..HEADER + n];
        // The intensity curve as `curve` reads it (linear between samples, held at the ends):
        // its exact mean and minimum over [a, b], from cumulative trapezoids.
        let mut area = Vec::with_capacity(n);
        area.push(0.0f64);
        for k in 1..n {
            let half = (f64::from(intensity[k - 1]) + f64::from(intensity[k])) / 2.0;
            area.push(area[k - 1] + half);
        }
        let (first, last) = (f64::from(intensity[0]), f64::from(intensity[n - 1]));
        let integral = |t: f64| {
            let x = (t - self.origin) / self.hop;
            let top = (n - 1) as f64;
            let samples = if x <= 0.0 {
                first * x
            } else if x >= top {
                area[n - 1] + last * (x - top)
            } else {
                let i = x as usize;
                let f = x - i as f64;
                let v = f64::from(self.curve(0, self.origin + x * self.hop));
                area[i] + (f64::from(intensity[i]) + v) / 2.0 * f
            };
            samples * self.hop
        };
        let mean = |a: f64, b: f64| ((integral(b) - integral(a)) / (b - a)) as f32;
        let lowest = |a: f64, b: f64| {
            let at = |t: f64| (t - self.origin) / self.hop;
            let (i, j) = (at(a).ceil().max(0.0), at(b).floor().min((n - 1) as f64));
            let inside = if i <= j {
                intensity[i as usize..=j as usize]
                    .iter()
                    .fold(f32::MAX, |m, &v| m.min(v))
            } else {
                f32::MAX
            };
            inside.min(self.curve(0, a)).min(self.curve(0, b))
        };
        let mut sorted: Vec<f32> = (0..m).map(|k| self.strength(k)).collect();
        sorted.sort_by(f32::total_cmp);
        let floor = sorted
            .get(((m.max(1) - 1) as f32 * GESTURE_PERCENTILE).round() as usize)
            .map_or(GESTURE_MIN, |&p| p.max(GESTURE_MIN));
        let mut candidates: Vec<usize> = (0..m)
            .filter(|&k| {
                let t = self.time(k);
                let rise = mean(t - 4.0, t) - mean(t - 12.0, t - 8.0);
                self.strength(k) >= floor
                    && (lowest(t - 3.0, t + 1.0) >= SUSTAIN_FLOOR
                        || rise >= RISE && mean(t, t + 4.0) >= mean(t - 4.0, t) - HOLD_SLACK)
            })
            .collect();
        candidates.sort_by(|&a, &b| {
            self.strength(b)
                .total_cmp(&self.strength(a))
                .then(a.cmp(&b))
        });
        let mut kinds = vec![Kind::Ordinary; m];
        let mut chosen: Vec<usize> = Vec::new();
        for k in candidates {
            if chosen
                .iter()
                .all(|&c| (self.time(c) - self.time(k)).abs() >= GESTURE_SPACING)
            {
                chosen.push(k);
                kinds[k] = Kind::Gesture;
            }
        }
        chosen.sort_unstable();
        // Ordinary attacks inside the cooldown (and delivery lateness) before a gesture.
        for &g in &chosen {
            let tg = self.time(g);
            let from = tg - f64::from(FLASH_COOLDOWN) - LATE;
            for (k, kind) in kinds.iter_mut().enumerate() {
                let t = self.time(k);
                if *kind == Kind::Ordinary && t >= from && t < tg {
                    *kind = Kind::Reserved;
                }
            }
        }
        self.gestures = chosen
            .iter()
            .map(|&k| (self.time(k), self.strength(k)))
            .collect();
        self.kinds = kinds;
        self.gesture_cursor = 0;
    }

    /// The selected gestures (time, strength), in time order.
    pub fn gestures(&self) -> &[(f64, f32)] {
        &self.gestures
    }

    /// Put both cursors at the first attack after `t - LATE`: after a seek, loop wrap or reset
    /// an attack at most LATE before the new position still shows (a song that starts on a
    /// hit), nothing earlier is replayed.
    pub fn seek(&mut self, t: f64) {
        let t = t - LATE;
        let at = HEADER + CURVES * self.frames;
        self.cursor = self.data[at..at + self.attacks].partition_point(|&x| f64::from(x) <= t);
        self.gesture_cursor = self.gestures.partition_point(|g| g.0 <= t);
    }

    /// Consume every attack up to `t` but the gestures. Returns the strongest one that is at
    /// most LATE seconds old (several between two frames make one accent); older ones are
    /// dropped.
    pub fn take(&mut self, t: f64) -> Option<Attack> {
        let mut best: Option<Attack> = None;
        while self.cursor < self.attacks && self.time(self.cursor) <= t {
            let (time, kind) = (self.time(self.cursor), self.kinds[self.cursor]);
            if time >= t - LATE && kind != Kind::Gesture {
                let strength = self.strength(self.cursor);
                if best.is_none_or(|b| strength > b.strength) {
                    let reserved = kind == Kind::Reserved;
                    best = Some(Attack {
                        time,
                        strength,
                        reserved,
                    });
                }
            }
            self.cursor += 1;
        }
        best
    }

    /// Consume every gesture up to `t` (its own cursor, so an ordinary attack taken in the same
    /// frame never hides it). Returns the strongest at most LATE seconds old.
    pub fn take_gesture(&mut self, t: f64) -> Option<(f64, f32)> {
        let mut best: Option<(f64, f32)> = None;
        while let Some(&(time, strength)) = self.gestures.get(self.gesture_cursor) {
            if time > t {
                break;
            }
            if time >= t - LATE && best.is_none_or(|b| strength > b.1) {
                best = Some((time, strength));
            }
            self.gesture_cursor += 1;
        }
        best
    }

    /// The first gesture after `t`, consuming nothing.
    pub fn next_gesture_after(&self, t: f64) -> Option<(f64, f32)> {
        let k = self.gestures.partition_point(|g| g.0 <= t);
        self.gestures.get(k).copied()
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
    let frame_power = power;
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
    // The physical level as heard (reach applies its own VOICED threshold).
    out.extend((0..n).map(|i| frame_power.get(i).copied().map_or(0.0, loud)));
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
        d.extend(std::iter::repeat_n(0.5, n)); // loud: voiced, flat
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
        let mut take = |t| c.take(t).map(|a| a.strength);
        assert_eq!(take(0.99), None);
        assert_eq!(take(1.02), Some(0.9));
        assert_eq!(take(1.02), None, "consumed once");
        // A stalled frame: 1.5 is more than LATE old at 1.7, so it is dropped, not flashed.
        assert_eq!(take(1.7), None);
        // A seek back does not replay; the cursor is LATE before the new position.
        c.seek(1.62);
        assert_eq!(c.take(1.95), None);
        let Attack { time, strength, .. } = c.take(2.01).unwrap();
        assert_eq!(strength, 0.7);
        assert!((time - 2.0).abs() < 1e-6, "the attack's own time: {time}");
        c.seek(0.0);
        assert_eq!(c.take(1.005).map(|a| a.strength), Some(0.2));
        c.seek(2.5);
        assert_eq!(c.take(3.05).map(|a| a.strength), Some(0.4));
        // An attack just before the new position (a song starting on a hit) still shows.
        c.seek(3.05);
        assert_eq!(c.take(3.06).map(|a| a.strength), Some(0.4));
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

    /// A timeline with an intensity curve from a function of time (mid, high 0, rhythm 1).
    pub fn shaped(
        seconds: f64,
        intensity: impl Fn(f64) -> f32,
        attacks: &[(f64, f32)],
    ) -> Vec<f32> {
        let mut d = timeline(seconds, [0.0; 3], attacks);
        let n = (seconds * 60.0) as usize;
        for k in 0..n {
            d[HEADER + k] = intensity(k as f64 / 60.0);
        }
        d
    }

    /// A flat timeline whose `loud` curve is `loud(t)`.
    fn loudness(seconds: f64, loud: impl Fn(f64) -> f32) -> Cues {
        let mut d = timeline(seconds, [0.5, 0.2, 0.1], &[]);
        let n = (seconds * 60.0) as usize;
        for k in 0..n {
            d[HEADER + 4 * n + k] = loud(k as f64 / 60.0);
        }
        load(&d)
    }

    #[test]
    fn reach_quantile_mapping() {
        // Majority quiet: 140 s of verse (-40 dBFS) then 60 s of chorus (-24 dBFS).
        let c = loudness(200.0, |t| if t < 140.0 { 0.5 } else { 0.7 });
        for t in [5.0, 60.0, 129.0] {
            assert!(c.reach(t) < 0.15, "verse {t}: {}", c.reach(t));
        }
        for t in [151.0, 170.0, 189.0] {
            assert!(c.reach(t) > 0.85, "chorus {t}: {}", c.reach(t));
        }
        // Flat (a constant level +- 1 dB): near the middle.
        let c = loudness(120.0, |t| 0.6 + 0.0125 * (t * 0.7).sin() as f32);
        for k in 0..240 {
            let r = c.reach(k as f64 * 0.5);
            assert!((0.4..=0.6).contains(&r), "flat {r}");
        }
        // All silence, and a silent stretch longer than the window: 0.
        let c = loudness(60.0, |_| 0.0);
        assert!((0..120).all(|k| c.reach(k as f64 * 0.5) == 0.0));
        let c = loudness(120.0, |t| if (40.0..80.0).contains(&t) { 0.1 } else { 0.6 });
        assert_eq!(c.reach(60.0), 0.0);
        assert!(c.reach(10.0) > 0.0);
        // A gain change (+6 dB = +0.075 on every voiced frame) changes nothing.
        let song = |t: f64| 0.45 + 0.2 * ((t / 20.0).sin() as f32).max(0.0);
        let (a, b) = (loudness(120.0, song), loudness(120.0, |t| song(t) + 0.075));
        for k in 0..240 {
            let t = k as f64 * 0.5;
            assert!(
                (a.reach(t) - b.reach(t)).abs() < 0.02,
                "{t}: {} vs {}",
                a.reach(t),
                b.reach(t)
            );
        }
    }

    #[test]
    fn reach_is_seek_safe() {
        let mut c = loudness(200.0, |t| if t < 140.0 { 0.5 } else { 0.7 });
        let before: Vec<f32> = (0..400).map(|k| c.reach(k as f64 * 0.5)).collect();
        c.seek(170.0);
        c.take(171.0);
        c.seek(3.0);
        let after: Vec<f32> = (0..400).map(|k| c.reach(k as f64 * 0.5)).collect();
        assert_eq!(before, after);
        assert_eq!(c.reach(f64::NAN), 0.0);
        assert_eq!(Cues::default().reach(5.0), 0.0);
    }

    #[test]
    fn loud_is_physical_dbfs() {
        // power = 4 x mean square: a full-scale square wave (ms 1) is 0 dBFS = 1, -80 dBFS = 0.
        assert_eq!(loud(4.0), 1.0);
        assert!((loud(4.0 * 1e-4) - 0.5).abs() < 1e-6); // -40 dBFS
        assert_eq!(loud(4.0 * 1e-9), 0.0);
        assert_eq!(loud(0.0), 0.0);
        assert_eq!(loud(f32::NAN), 0.0);
        assert_eq!(loud(16.0), 1.0); // uncapped power above full scale stays in range
        assert!((loud(0.000_003_24) - 0.238_56).abs() < 1e-4); // quiet, not silent: kept
    }

    fn times(c: &Cues) -> Vec<f64> {
        c.gestures()
            .iter()
            .map(|g| (g.0 * 1000.0).round() / 1000.0)
            .collect()
    }

    #[test]
    fn gestures_need_a_sustained_rise() {
        // Loud throughout (min over [t-3, t+1] >= 0.4). The floor is the song's 80th
        // percentile (0.9 here); of 10 s and 14 s, 4 s apart, the stronger wins.
        let attacks = [
            (10.0, 0.9),
            (14.0, 0.95),
            (20.0, 0.6),
            (22.0, 0.5),
            (30.0, 0.7),
        ];
        let c = load(&shaped(40.0, |_| 0.6, &attacks));
        assert_eq!(times(&c), [14.0]);
        // Under GESTURE_MIN nothing is a gesture, even the song's strongest.
        let c = load(&shaped(40.0, |_| 0.6, &[(10.0, 0.5), (20.0, 0.54)]));
        assert!(c.gestures().is_empty());
        // Strong attacks 8 s apart are all gestures.
        let c = load(&shaped(
            40.0,
            |_| 0.6,
            &[(10.0, 0.9), (18.0, 0.9), (26.0, 0.9)],
        ));
        assert_eq!(times(&c), [10.0, 18.0, 26.0]);
        // A rise that holds: quiet 0.2 then 0.38 from 17 s (never 0.4, but the mean over the
        // last 4 s rose by 0.135 and holds).
        let c = load(&shaped(
            40.0,
            |t| if t < 17.0 { 0.2 } else { 0.38 },
            &[(20.0, 0.9)],
        ));
        assert_eq!(times(&c), [20.0]);
        // A rise that collapses right after is not sustained.
        let c = load(&shaped(
            40.0,
            |t| if (17.0..20.5).contains(&t) { 0.5 } else { 0.2 },
            &[(20.0, 0.9)],
        ));
        assert!(c.gestures().is_empty());
        // The song's own percentile: where most attacks are strong, only the strongest 20 %
        // qualify.
        let many: Vec<(f64, f32)> = (0..20)
            .map(|i| (5.0 + 9.0 * i as f64, 0.6 + 0.01 * i as f32))
            .collect();
        let c = load(&shaped(200.0, |_| 0.6, &many));
        assert!(
            c.gestures().iter().all(|g| g.1 >= 0.75),
            "{:?}",
            c.gestures()
        );
        assert_eq!(c.gestures().len(), 5);
    }

    #[test]
    fn an_isolated_loud_thump_is_rejected() {
        let c = load(&shaped(
            30.0,
            |t| if (15.0..15.5).contains(&t) { 0.8 } else { 0.15 },
            &[(15.1, 0.95)],
        ));
        assert!(c.gestures().is_empty());
    }

    #[test]
    fn coalesced_attacks_keep_the_gesture() {
        // A stronger attack 20 ms before the selected one fails the sustain test (its window
        // still sees the 0.39 floor); both land between two frames.
        let level = |t: f64| if t < 17.01 { 0.39 } else { 0.45 };
        // Weaker attacks earlier keep the song's percentile floor at 0.9.
        let attacks = [
            (5.0, 0.3),
            (6.0, 0.3),
            (7.0, 0.3),
            (8.0, 0.3),
            (20.0, 0.95),
            (20.02, 0.9),
        ];
        let mut c = load(&shaped(30.0, level, &attacks));
        assert_eq!(times(&c), [20.02]);
        c.seek(19.9);
        let ordinary = c.take(20.025).unwrap();
        assert!(
            ordinary.reserved && ordinary.strength == 0.95,
            "{ordinary:?}"
        );
        assert_eq!(c.take_gesture(20.025).map(|g| g.1), Some(0.9));
    }

    #[test]
    fn the_windows_read_the_curve_between_samples_and_past_the_ends() {
        // 0.39 up to the 17 s sample, 0.45 from the next: an attack at 20.001 s still sees the
        // interpolated 0.3936 at 17.001 s, so it is not sustained (nor a 0.12 rise).
        let level = |t: f64| if t < 17.01 { 0.39 } else { 0.45 };
        let weak = [(5.0, 0.3), (6.0, 0.3), (7.0, 0.3), (8.0, 0.3)];
        let c = load(&shaped(
            30.0,
            level,
            &[weak.as_slice(), &[(20.001, 0.95)]].concat(),
        ));
        assert!(c.gestures().is_empty(), "{:?}", c.gestures());
        // Past the song's end the curve holds its last value: a loud ending is sustained.
        let c = load(&shaped(
            20.0,
            |_| 0.6,
            &[weak.as_slice(), &[(19.9, 0.95)]].concat(),
        ));
        assert_eq!(times(&c), [19.9]);
        // Before the start it holds the first: a song that opens loud on a hit.
        let c = load(&shaped(
            20.0,
            |_| 0.6,
            &[(0.5, 0.95), (9.0, 0.3), (10.0, 0.3)],
        ));
        assert_eq!(times(&c), [0.5]);
    }

    #[test]
    fn late_gesture_dropped_and_seek_repositions() {
        let mut c = load(&shaped(40.0, |_| 0.6, &[(10.0, 0.9), (25.0, 0.9)]));
        assert_eq!(times(&c), [10.0, 25.0]);
        c.seek(9.0);
        assert_eq!(c.take_gesture(10.0 + LATE + 0.01), None, "late: dropped");
        assert_eq!(c.take_gesture(11.0), None, "never fires afterwards");
        // A seek past a gesture never replays it; one before it fires it once.
        c.seek(26.0);
        assert_eq!(c.take_gesture(27.0), None);
        c.seek(24.0);
        assert_eq!(c.take_gesture(25.01).map(|g| g.1), Some(0.9));
        assert_eq!(c.take_gesture(25.05), None);
        assert_eq!(c.next_gesture_after(5.0), Some((10.0, 0.9)));
        assert_eq!(c.next_gesture_after(10.0), Some((25.0, 0.9)));
        assert_eq!(c.next_gesture_after(25.0), None);
    }

    #[test]
    fn the_cooldown_before_a_gesture_is_reserved_and_take_skips_the_gesture() {
        let attacks = [(9.5, 0.3), (9.7, 0.4), (9.9, 0.3), (10.0, 0.9), (10.2, 0.3)];
        let mut c = load(&shaped(20.0, |_| 0.6, &attacks));
        assert_eq!(times(&c), [10.0]);
        let mut got = vec![];
        for k in 0..=24 {
            if let Some(a) = c.take(9.4 + k as f64 * 0.05) {
                got.push(((a.time * 10.0).round() / 10.0, a.reserved));
            }
        }
        // 9.5 is outside [10 - 1/3 - LATE, 10); the gesture is not an ordinary accent.
        assert_eq!(got, [(9.5, false), (9.7, true), (9.9, true), (10.2, false)]);
    }
}
