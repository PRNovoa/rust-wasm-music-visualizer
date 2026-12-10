//! Tempo from the strike onsets: beat period, a phase-locked beat clock and the downbeat.
//! A fixed ring of recent onsets (no allocation). Not a general beat tracker: it follows the
//! bass strikes the onset detector already finds (Designed).

use crate::util::{approach, frame, unit};

/// Onsets remembered; older than WINDOW seconds are ignored anyway.
pub const RING: usize = 48;
/// Seconds of onsets the histogram looks at.
pub const WINDOW: f64 = 8.0;
/// Beat period range in seconds (200..40 BPM).
pub const PERIOD_MIN: f32 = 0.3;
pub const PERIOD_MAX: f32 = 1.5;
/// Period assumed before any is known (120 BPM).
pub const DEFAULT_PERIOD: f32 = 0.5;
/// Histogram bins: 10 ms wide, covering inter-onset intervals up to 4.5 s (3 x PERIOD_MAX).
const BIN: f32 = 0.01;
const BINS: usize = 450;
/// Pairs at most this many onsets apart vote (neighbours and the next two).
const SPAN: usize = 3;
/// Older onsets vote less: weight exp(-age / RECENCY).
const RECENCY: f64 = 3.0;
/// The phase is nudged by this fraction of each onset's error...
const GAIN: f32 = 0.5;
/// ...only if the onset lies within this much of a beat (off-beats do not pull it).
const CAPTURE: f32 = 0.25;
/// Off-beat onsets in a row before the clock is wrong rather than the onsets (start-up).
const MISSES: u32 = 2;
/// The correction is spread out with this time constant...
const CORRECTION_TAU: f32 = 0.1;
/// ...and never moves the clock faster than this fraction of its own speed.
const CORRECTION_MAX: f32 = 0.5;
/// Confidence follows its target with this time constant; in silence it falls with SILENT_TAU.
const CONFIDENCE_TAU: f32 = 0.5;
const SILENT_TAU: f32 = 4.0;
/// Downbeat strength fades by this factor per beat (about four bars of memory, in musical
/// time so slow songs remember as many bars as fast ones), and the lead the strongest
/// position needs over the runner-up (fraction).
const ACCENT_FADE: f32 = 0.94;
pub(crate) const ACCENT_MARGIN: f32 = 0.15;
/// Seconds after an onset over which its accent (peak bass) is measured: the detector fires
/// on the first frame of a hit, before its loudest frame.
const ACCENT_WINDOW: f64 = 0.08;
/// Beats a new downbeat candidate must stay ahead before it is adopted (four bars).
const ADOPT_BEATS: u32 = 16;

/// A whole-song beat grid from the pre-scan (prescan.rs): beat k at `offset + k * period`
/// seconds of media time; beat 0 is a downbeat when `downbeat_confidence > 0`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Grid {
    pub period: f64,
    pub offset: f64,
    /// How far above chance the song's attacks fall on the grid's beats, 0..1 (prescan.rs).
    pub fit: f32,
    pub downbeat_confidence: f32,
}

/// An attack within this many seconds of a grid beat is on the beat.
pub const GRID_WINDOW: f64 = 0.04;
/// Strikes within this many seconds of a grid beat align the grid to the strike detector, in
/// the scan (median) and live (GRID_REFINE).
pub const GRID_ALIGN: f64 = 0.06;
/// Each live strike near a grid beat shifts the grid by this fraction of its error, so a steady
/// offset between the scan and the browser's media clock is corrected live.
const GRID_REFINE: f64 = 0.05;
/// Live tracking takes over from the grid when it is this confident of a tempo that is not
/// the grid's, half or twice it within GRID_AGREE (a tempo change the one grid does not cover).
/// Strikes off the grid's beats alone do not: many songs strike between their beats.
const TAKEOVER: f32 = 0.5;
const GRID_AGREE: f32 = 0.03;

/// Tempo state, kept inside `Signal`. With a grid (`set_grid`) the outputs come from the grid;
/// live tracking always runs underneath and takes over where it is sure of another tempo.
#[derive(Clone, Copy)]
pub struct Tempo {
    times: [f64; RING],
    strengths: [f32; RING],
    count: usize,
    next: usize,
    period: f32,
    known: bool,
    confidence: f32,
    phase: f32,
    beats: u32,
    downbeat: u32,
    downbeat_confidence: f32,
    /// Phase error still to apply, in cycles.
    pending: f32,
    /// Agreement of the last estimate: where the confidence heads while onsets keep coming.
    target: f32,
    /// Onsets in a row outside CAPTURE: after MISSES the clock follows them anyway.
    misses: u32,
    /// The last beat the downbeat streak counted.
    counted: u32,
    /// The onset whose accent is still being measured: beat position and until when.
    listening: Option<(u32, f64)>,
    /// Loudest bass heard since that onset.
    peak: f32,
    last_onset: f64,
    accents: [f32; 4],
    adopted: bool,
    candidate: u32,
    streak: u32,
    grid: Option<Grid>,
    /// Whether the song has attacks around the playing position (`support`).
    supported: bool,
    /// Live correction of the grid's offset, seconds.
    grid_shift: f64,
    grid_beats: u32,
    grid_phase: f32,
}

impl Default for Tempo {
    fn default() -> Self {
        Self::new()
    }
}

impl Tempo {
    pub fn new() -> Self {
        Tempo {
            times: [0.0; RING],
            strengths: [0.0; RING],
            count: 0,
            next: 0,
            period: DEFAULT_PERIOD,
            known: false,
            confidence: 0.0,
            phase: 0.0,
            beats: 0,
            downbeat: 0,
            downbeat_confidence: 0.0,
            pending: 0.0,
            target: 0.0,
            misses: 0,
            counted: 0,
            listening: None,
            peak: 0.0,
            last_onset: f64::NEG_INFINITY,
            accents: [0.0; 4],
            adopted: false,
            candidate: 0,
            streak: 0,
            grid: None,
            supported: true,
            grid_shift: 0.0,
            grid_beats: 0,
            grid_phase: 0.0,
        }
    }

    /// Use a pre-scanned grid (None: live tracking only). Setting the same grid again keeps
    /// its live correction.
    pub fn set_grid(&mut self, grid: Option<Grid>) {
        let valid = |g: &Grid| {
            g.offset.is_finite()
                && (f64::from(PERIOD_MIN)..=f64::from(PERIOD_MAX)).contains(&g.period)
        };
        let grid = grid.filter(valid);
        if grid != self.grid {
            self.grid = grid;
            self.grid_shift = 0.0;
        }
    }

    /// Where media time `time` falls on the grid, in beats since beat 0.
    fn grid_beat(&self, time: f64) -> Option<(Grid, f64)> {
        let g = self.grid?;
        time.is_finite()
            .then(|| (g, (time - g.offset - self.grid_shift) / g.period))
    }

    /// Whether the song has attacks around the playing position: in a beatless introduction
    /// or break the whole-song grid would invent beats, so it does not drive there.
    pub fn support(&mut self, supported: bool) {
        self.supported = supported;
    }

    /// The grid drives the outputs where the song has attacks, unless live tracking is sure
    /// of another tempo.
    fn on_grid(&self) -> Option<Grid> {
        let agrees = |g: &Grid| {
            [0.5, 1.0, 2.0]
                .iter()
                .any(|m| (self.period / (g.period as f32 * m) - 1.0).abs() < GRID_AGREE)
        };
        self.grid
            .filter(|g| self.supported && (self.confidence < TAKEOVER || agrees(g)))
    }

    /// Advance the beat clock by one frame (`delta` seconds, capped inside).
    pub fn advance(&mut self, delta: f32, time: f64) {
        let dt = frame(delta);
        let speed = dt / self.period;
        let correction = (self.pending * (1.0 - (-dt / CORRECTION_TAU).exp()))
            .clamp(-CORRECTION_MAX * speed, CORRECTION_MAX * speed);
        self.pending -= correction;
        self.phase += speed + correction;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
            self.beats = self.beats.wrapping_add(1);
            // A correction can step the clock back over a beat: count each beat once.
            if self.beats.wrapping_sub(self.counted) as i32 > 0 {
                self.counted = self.beats;
                self.count_downbeat_streak();
            }
        } else if self.phase < 0.0 {
            self.phase += 1.0;
            self.beats = self.beats.wrapping_sub(1);
        }
        self.phase = self.phase.clamp(0.0, 1.0 - f32::EPSILON);
        // Silent for two beats: the confidence decays; the period and the clock hold.
        let since = if time.is_finite() {
            time - self.last_onset
        } else {
            f64::INFINITY
        };
        let (target, tau) = if since <= 2.0 * f64::from(self.period) {
            (self.target, CONFIDENCE_TAU)
        } else {
            (0.0, SILENT_TAU)
        };
        self.confidence = approach(self.confidence, target, dt, tau);
        if let Some((_, beat)) = self.grid_beat(time) {
            let whole = beat.floor();
            // Negative beats wrap: 2^32 is a multiple of every cycle length.
            self.grid_beats = whole as i64 as u32;
            self.grid_phase = ((beat - whole) as f32).clamp(0.0, 1.0 - f32::EPSILON);
        }
    }

    /// One beat passed: a downbeat candidate that keeps its lead for ADOPT_BEATS is adopted.
    fn count_downbeat_streak(&mut self) {
        for a in &mut self.accents {
            *a *= ACCENT_FADE;
        }
        let (best, margin) = self.accent_leader();
        if margin < ACCENT_MARGIN {
            self.streak = 0;
        } else if best != self.candidate {
            (self.candidate, self.streak) = (best, 1);
        } else {
            self.streak += 1;
        }
        if self.streak >= ADOPT_BEATS {
            (self.downbeat, self.adopted) = (self.candidate, true);
        }
        self.downbeat_confidence = if self.adopted && best == self.downbeat {
            unit(margin)
        } else {
            0.0
        };
    }

    /// The strongest beat position and its lead over the runner-up, as a fraction of it.
    fn accent_leader(&self) -> (u32, f32) {
        let mut order = [0usize, 1, 2, 3];
        order.sort_by(|a, b| self.accents[*b].total_cmp(&self.accents[*a]));
        let (best, second) = (self.accents[order[0]], self.accents[order[1]]);
        let margin = if best > 0.0 {
            (best - second) / best
        } else {
            0.0
        };
        (order[0] as u32, margin)
    }

    /// An onset at media time `time` with bass `strength` (0..1), after `advance`.
    pub fn onset(&mut self, time: f64, strength: f32) {
        if !time.is_finite() {
            return;
        }
        if let Some((g, beat)) = self.grid_beat(time) {
            let error = beat - beat.round(); // beats; positive means the onset came late
            if (error * g.period).abs() <= GRID_ALIGN {
                self.grid_shift = (self.grid_shift + GRID_REFINE * error * g.period)
                    .clamp(-0.25 * g.period, 0.25 * g.period);
            }
        }
        // Media time ran back (a wrap the signal did not reset for): start the ring over.
        if self.count > 0 && time < self.times[(self.next + RING - 1) % RING] {
            self.count = 0;
        }
        self.times[self.next] = time;
        self.strengths[self.next] = unit(strength);
        self.next = (self.next + 1) % RING;
        self.count = (self.count + 1).min(RING);
        self.last_onset = time;
        if let Some((period, agreement)) = self.estimate(time) {
            self.period = period;
            self.known = true;
            self.target = unit(agreement);
        }
        if !self.known {
            return;
        }
        // Distance to the nearest beat, in cycles: positive means the onset came early.
        let error = if self.phase > 0.5 {
            1.0 - self.phase
        } else {
            -self.phase
        };
        if error.abs() < CAPTURE || self.misses >= MISSES {
            self.misses = 0;
            self.pending = GAIN * error;
            let position = self.beats.wrapping_add(u32::from(self.phase > 0.5)) % 4;
            self.commit_accent();
            self.listening = Some((position, time + ACCENT_WINDOW));
            self.peak = unit(strength);
        } else {
            self.misses += 1;
        }
    }

    /// The beat period from the onsets of the last WINDOW seconds: inter-onset intervals vote
    /// into a histogram; a candidate scores its own bin plus half its 2x and a third of its 3x
    /// bin; the best one is refined by the mean of the intervals near it. Also returns the
    /// share of the votes that agree with it (0..1, scaled down until six onsets are heard).
    fn estimate(&self, now: f64) -> Option<(f32, f32)> {
        let mut histogram = [0.0f32; BINS];
        let mut total = 0.0;
        let at = |i: usize| self.times[(self.next + RING - self.count + i) % RING];
        let first = (0..self.count).find(|&i| now - at(i) <= WINDOW)?;
        let heard = self.count - first;
        if heard < 3 {
            return None;
        }
        for i in first..self.count {
            for j in i + 1..(i + 1 + SPAN).min(self.count) {
                let bin = ((at(j) - at(i)) as f32 / BIN).round() as usize;
                if bin < BINS {
                    let weight = (-(now - at(j)) / RECENCY).exp() as f32;
                    histogram[bin] += weight;
                    total += weight;
                }
            }
        }
        // Frame timing blurs an interval by up to a frame: count ±(30 ms + 5 %) as the same.
        let reach = |bin: usize| 3 + bin / 20;
        let range =
            |bin: usize| bin.saturating_sub(reach(bin)).min(BINS)..(bin + reach(bin) + 1).min(BINS);
        let near = |bin: usize| histogram[range(bin)].iter().sum::<f32>();
        let lo = (PERIOD_MIN / BIN) as usize;
        let hi = (PERIOD_MAX / BIN) as usize;
        let score = |b: usize| near(b) + near(2 * b) / 2.0 + near(3 * b) / 3.0;
        let best = (lo..=hi).max_by(|a, b| score(*a).total_cmp(&score(*b)))?;
        if near(best) <= 0.0 {
            return None;
        }
        let mut sum = 0.0;
        let mut weight = 0.0;
        for b in range(best) {
            sum += histogram[b] * b as f32 * BIN;
            weight += histogram[b];
        }
        let period = (sum / weight).clamp(PERIOD_MIN, PERIOD_MAX);
        let agree = near(best) + near(2 * best) + near(3 * best);
        Some((period, agree / total * (heard as f32 / 6.0).min(1.0)))
    }

    /// The bass of every frame, so an onset's accent is its peak over ACCENT_WINDOW.
    pub fn hear(&mut self, bass: f32, time: f64) {
        if let Some((_, until)) = self.listening {
            if time.is_finite() && time <= until {
                self.peak = self.peak.max(unit(bass));
            } else {
                self.commit_accent();
            }
        }
    }

    /// Add the finished onset's peak to its beat position.
    fn commit_accent(&mut self) {
        if let Some((position, _)) = self.listening.take() {
            self.accents[position as usize] += self.peak;
        }
    }

    /// Seconds per beat, 0.3..1.5.
    pub fn period(&self) -> f32 {
        self.on_grid().map_or(self.period, |g| {
            (g.period as f32).clamp(PERIOD_MIN, PERIOD_MAX)
        })
    }
    /// 0..1; decays in silence (a grid's confidence is the scan's fit and holds in silence).
    pub fn confidence(&self) -> f32 {
        self.on_grid().map_or(self.confidence, |g| unit(g.fit))
    }
    /// 0..1 within the current beat; 0 is on the beat.
    pub fn phase(&self) -> f32 {
        self.on_grid().map_or(self.phase, |_| self.grid_phase)
    }
    /// Beats counted since the start (wraps; 2^32 is a multiple of every cycle length).
    pub fn beats(&self) -> u32 {
        self.on_grid().map_or(self.beats, |_| self.grid_beats)
    }
    /// Which beat of four is the downbeat: `beats % 4 == downbeat`.
    pub fn downbeat(&self) -> u32 {
        self.on_grid().map_or(self.downbeat, |_| 0)
    }
    /// 0..1; 0 until a downbeat is adopted.
    pub fn downbeat_confidence(&self) -> f32 {
        self.on_grid()
            .map_or(self.downbeat_confidence, |g| unit(g.downbeat_confidence))
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// A beat pattern: beats at `start + k·period`, the first of every four accented (1.0,
    /// others 0.6) when `accent`. Returns the strength of a beat inside (t - dt, t].
    pub fn beat_in(period: f64, start: f64, accent: bool, t: f64, dt: f64) -> Option<f32> {
        let k = ((t - start) / period + 1e-9).floor(); // a beat on a frame time is in that frame
        let beat = start + k * period;
        let strength = if !accent || (k as i64) % 4 == 0 {
            1.0
        } else {
            0.6
        };
        (k >= 0.0 && beat > t - dt).then_some(strength)
    }

    /// Run `seconds` at `hz` frames per second; `pattern(t, dt)` gives onsets. Calls `each`
    /// after every frame.
    pub fn drive(
        tempo: &mut Tempo,
        hz: f64,
        from: f64,
        seconds: f64,
        pattern: impl Fn(f64, f64) -> Option<f32>,
        mut each: impl FnMut(&Tempo, f64),
    ) {
        let dt = 1.0 / hz;
        for i in 1..=(seconds * hz).round() as u32 {
            let t = from + i as f64 * dt;
            tempo.advance(dt as f32, t);
            if let Some(strength) = pattern(t, dt) {
                tempo.onset(t, strength);
            }
            each(tempo, t);
        }
    }

    const BPMS: [f64; 5] = [70.0, 96.0, 120.0, 140.0, 174.0];

    #[test]
    fn tempo_locks_within_three_percent_after_four_seconds() {
        for bpm in BPMS {
            for accent in [false, true] {
                let period = 60.0 / bpm;
                let mut t = Tempo::new();
                drive(
                    &mut t,
                    60.0,
                    0.0,
                    4.0,
                    |t, dt| beat_in(period, 0.1, accent, t, dt),
                    |_, _| {},
                );
                let error = (f64::from(t.period()) / period - 1.0).abs();
                assert!(error < 0.03, "{bpm} BPM: {} s ({error:.3})", t.period());
                assert!(t.confidence() > 0.5, "{bpm}: confidence {}", t.confidence());
            }
        }
    }

    #[test]
    fn tempo_follows_a_tempo_change() {
        let mut t = Tempo::new();
        drive(
            &mut t,
            60.0,
            0.0,
            10.0,
            |t, dt| beat_in(0.5, 0.0, true, t, dt),
            |_, _| {},
        );
        let change = |t: f64, dt: f64| beat_in(0.625, 10.0, true, t, dt);
        drive(&mut t, 60.0, 10.0, 8.0, change, |_, _| {});
        assert!((t.period() / 0.625 - 1.0).abs() < 0.03, "{}", t.period());
    }

    #[test]
    fn phase_never_jumps_more_than_one_frame() {
        for bpm in BPMS {
            let period = 60.0 / bpm;
            let mut t = Tempo::new();
            let (mut last_phase, mut last_period) = (t.phase(), t.period());
            let dt = 1.0 / 60.0;
            drive(
                &mut t,
                60.0,
                0.0,
                20.0,
                |t, dt| beat_in(period, 0.27, true, t, dt),
                |s, time| {
                    let moved = (s.phase() - last_phase).rem_euclid(1.0);
                    let normal = dt / last_period;
                    assert!(
                        (moved - normal).abs() <= normal + 1e-5,
                        "{bpm} at {time}: {moved} vs {normal}"
                    );
                    (last_phase, last_period) = (s.phase(), s.period());
                },
            );
        }
    }

    #[test]
    fn phase_locks_to_the_beats() {
        for bpm in BPMS {
            let period = 60.0 / bpm;
            let mut t = Tempo::new();
            let mut worst = 0.0f64;
            drive(
                &mut t,
                60.0,
                0.0,
                20.0,
                |t, dt| beat_in(period, 0.27, true, t, dt),
                |s, time| {
                    if time > 8.0 && beat_in(period, 0.27, true, time, 1.0 / 60.0).is_some() {
                        let off = f64::from((s.phase() + 0.5).rem_euclid(1.0) - 0.5) * period;
                        worst = worst.max(off.abs());
                    }
                },
            );
            assert!(worst <= 0.04, "{bpm} BPM: beat {worst:.3} s off phase 0");
        }
    }

    #[test]
    fn silence_holds_the_period_and_decays_confidence() {
        let mut t = Tempo::new();
        drive(
            &mut t,
            60.0,
            0.0,
            8.0,
            |t, dt| beat_in(0.5, 0.0, false, t, dt),
            |_, _| {},
        );
        let (period, confidence) = (t.period(), t.confidence());
        let mut phases = 0.0;
        drive(
            &mut t,
            60.0,
            8.0,
            3.0,
            |_, _| None,
            |s, _| phases += s.phase(),
        );
        assert_eq!(t.period(), period);
        assert!(phases > 0.0, "the clock keeps running");
        assert!(
            t.confidence() < confidence,
            "{} !< {confidence}",
            t.confidence()
        );
        drive(&mut t, 60.0, 11.0, 20.0, |_, _| None, |_, _| {});
        assert!(t.confidence() < 0.1, "{}", t.confidence());
    }

    #[test]
    fn downbeat_found_on_accented_songs() {
        for bpm in BPMS {
            let period = 60.0 / bpm;
            let start = 0.31;
            let mut t = Tempo::new();
            let (mut hits, mut bars) = (0, 0);
            drive(
                &mut t,
                60.0,
                0.0,
                40.0,
                |t, dt| beat_in(period, start, true, t, dt),
                |s, time| {
                    let k = ((time - start) / period).floor() as i64;
                    let on_downbeat =
                        beat_in(period, start, true, time, 1.0 / 60.0).is_some() && k % 4 == 0;
                    // Once locked (8 s) and after the four bars a downbeat needs to be adopted.
                    if time > 8.0 + 16.0 * period && on_downbeat {
                        bars += 1;
                        // The beat the clock is on (or about to start) at the true downbeat.
                        let beat = s.beats().wrapping_add(u32::from(s.phase() > 0.5));
                        if beat % 4 == s.downbeat() && s.downbeat_confidence() > 0.0 {
                            hits += 1;
                        }
                    }
                },
            );
            assert!(hits * 10 >= bars * 8, "{bpm} BPM: {hits}/{bars} bars");
        }
    }

    #[test]
    fn the_accent_is_the_peak_after_the_onset_not_the_onset_frame() {
        // The detector fires on the first frame of a kick, where the bass depends on how the
        // frame caught the attack. The accent is the peak over the next ACCENT_WINDOW.
        let period = 0.625;
        let mut t = Tempo::new();
        let dt = 1.0 / 60.0;
        let mut onset_at = f64::NEG_INFINITY;
        let mut bars = (0, 0);
        for i in 1..=(40.0 * 60.0) as u32 {
            let time = i as f64 * dt;
            t.advance(dt as f32, time);
            let k = ((time - 0.3) / period + 1e-9).floor();
            if beat_in(period, 0.3, false, time, dt).is_some() {
                // Onset frames read backwards: downbeats look weak, the others strong.
                t.onset(time, if k as i64 % 4 == 0 { 0.15 } else { 0.25 });
                onset_at = time;
            } else if time - onset_at < 0.06 {
                // The peak a few frames later: the downbeat is the loudest.
                t.hear(if k as i64 % 4 == 0 { 0.9 } else { 0.5 }, time);
            } else {
                t.hear(0.0, time);
            }
            let on_downbeat = beat_in(period, 0.3, false, time, dt).is_some() && k as i64 % 4 == 0;
            if time > 30.0 && on_downbeat {
                bars.1 += 1;
                let beat = t.beats().wrapping_add(u32::from(t.phase() > 0.5));
                bars.0 += u32::from(beat % 4 == t.downbeat() && t.downbeat_confidence() > 0.0);
            }
        }
        assert!(bars.0 * 10 >= bars.1 * 8, "{bars:?}");
    }

    #[test]
    fn frame_rate_invariance() {
        let run = |hz: f64| {
            let mut t = Tempo::new();
            drive(
                &mut t,
                hz,
                0.0,
                12.0,
                |t, dt| beat_in(0.5, 0.2, true, t, dt),
                |_, _| {},
            );

            (t.period(), t.phase(), t.confidence())
        };
        let (a, b) = (run(30.0), run(144.0));
        assert!((a.0 - b.0).abs() < 0.01, "{a:?} {b:?}");
        let phase = ((a.1 - b.1 + 0.5).rem_euclid(1.0) - 0.5).abs();
        assert!(phase < 0.08, "{a:?} {b:?}");
        assert!((a.2 - b.2).abs() < 0.1, "{a:?} {b:?}");
    }

    fn grid(period: f64, offset: f64) -> Grid {
        Grid {
            period,
            offset,
            fit: 0.9,
            downbeat_confidence: 0.5,
        }
    }

    /// Distance of the clock from the nearest beat in seconds, and whether that beat is a
    /// downbeat by the clock's count.
    fn clock_error(t: &Tempo) -> f64 {
        f64::from((t.phase() + 0.5).rem_euclid(1.0) - 0.5) * f64::from(t.period())
    }

    #[test]
    fn a_grid_locks_the_clock_from_the_first_frame() {
        let (period, start) = (0.5, 0.2);
        let mut t = Tempo::new();
        t.set_grid(Some(grid(period, start)));
        let mut checked = 0;
        drive(
            &mut t,
            60.0,
            0.0,
            4.0,
            |t, dt| beat_in(period, start, true, t, dt),
            |s, time| {
                assert!(s.confidence() >= 0.4, "{time}: {}", s.confidence());
                assert_eq!(s.period(), 0.5);
                if let Some(strength) = beat_in(period, start, true, time, 1.0 / 60.0) {
                    assert!(clock_error(s).abs() <= 1.0 / 60.0, "{time}");
                    let beat = s.beats().wrapping_add(u32::from(s.phase() > 0.5));
                    assert_eq!(beat % 4 == s.downbeat(), strength == 1.0, "{time}");
                    assert!(s.downbeat_confidence() > 0.0);
                    checked += 1;
                }
            },
        );
        assert!(checked >= 7);
    }

    #[test]
    fn a_grid_holds_through_silence() {
        let mut t = Tempo::new();
        t.set_grid(Some(grid(0.5, 0.0)));
        drive(&mut t, 60.0, 0.0, 10.0, |_, _| None, |_, _| {});
        assert_eq!(t.confidence(), 0.9);
        assert!(clock_error(&t).abs() < 1e-4, "{}", clock_error(&t));
    }

    #[test]
    fn live_tracking_takes_over_where_the_grid_does_not_fit() {
        let mut t = Tempo::new();
        t.set_grid(Some(grid(0.5, 0.0)));
        drive(
            &mut t,
            60.0,
            0.0,
            10.0,
            |t, dt| beat_in(0.625, 0.1, true, t, dt),
            |_, _| {},
        );
        assert!((t.period() / 0.625 - 1.0).abs() < 0.03, "{}", t.period());
    }

    #[test]
    fn live_onsets_correct_a_grid_offset() {
        let (period, start) = (0.6, 0.3);
        let mut t = Tempo::new();
        t.set_grid(Some(grid(period, start + 0.025)));
        let mut late = 0.0;
        drive(
            &mut t,
            60.0,
            0.0,
            30.0,
            |t, dt| beat_in(period, start, false, t, dt),
            |s, time| {
                if time > 25.0 && beat_in(period, start, false, time, 1.0 / 60.0).is_some() {
                    // The frame clock lags the true beat by up to one frame.
                    let truth = (((time - start) / period + 0.5).rem_euclid(1.0) - 0.5) * period;
                    late = clock_error(s) - truth;
                }
            },
        );
        assert!(late.abs() < 0.006, "{late}");
    }

    #[test]
    fn invalid_grids_are_ignored() {
        for (period, offset) in [
            (f64::NAN, 0.0),
            (0.0, 0.0),
            (5.0, 0.0),
            (0.5, f64::INFINITY),
        ] {
            let mut t = Tempo::new();
            t.set_grid(Some(grid(period, offset)));
            t.advance(1.0 / 60.0, 1.0);
            assert_eq!(t.confidence(), 0.0);
            assert_eq!(t.period(), DEFAULT_PERIOD);
        }
    }

    #[test]
    fn hostile_input_stays_finite_and_in_range() {
        let mut t = Tempo::new();
        for (i, a) in crate::util::testing::HOSTILE.into_iter().enumerate() {
            for b in crate::util::testing::HOSTILE {
                t.advance(a, f64::from(b));
                t.onset(f64::from(b) + i as f64, a);
                assert!((PERIOD_MIN..=PERIOD_MAX).contains(&t.period()));
                assert!((0.0..1.0).contains(&t.phase()), "{}", t.phase());
                assert!((0.0..=1.0).contains(&t.confidence()));
                assert!((0.0..=1.0).contains(&t.downbeat_confidence()));
                assert!(t.downbeat() < 4);
            }
        }
    }
}
