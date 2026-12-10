//! Titania's float: one slow springy cycle spanning N beats (Designed). The low point lands on
//! the beat (the downbeat once known); the cycle lasts 4-8 s whatever the tempo.

use crate::tempo::Tempo;
use crate::util::{frame, unit};

/// Where the curve peaks, as a fraction of the cycle: 42 % rise, 58 % fall.
pub const RISE: f32 = 0.42;
/// The apex overshoots the level it settles to by this fraction of the swing.
pub const OVERSHOOT: f32 = 0.08;
/// The overshoot has settled by this phase.
pub const SETTLE: f32 = 0.55;

/// Float height shape over one cycle, -1..1: -1 at phase 0, peak 1 at RISE, settles to
/// `1 - OVERSHOOT·swing` by SETTLE, falls back to -1 by phase 1. Non-finite phase counts as 0.
#[unsafe(no_mangle)]
pub extern "C" fn float_curve(phase: f32) -> f32 {
    let p = if phase.is_finite() {
        phase.rem_euclid(1.0)
    } else {
        0.0
    };
    // Three eased segments with zero slope at every joint: C1, and flat on the low.
    let ease = |from: f32, to: f32, start: f32, end: f32| {
        let x = ((p - start) / (end - start)).clamp(0.0, 1.0);
        from + (to - from) * x * x * (3.0 - 2.0 * x)
    };
    if p < RISE {
        ease(-1.0, 1.0, 0.0, RISE)
    } else if p < SETTLE {
        ease(1.0, SETTLED, RISE, SETTLE)
    } else {
        ease(SETTLED, -1.0, SETTLE, 1.0)
    }
}

/// The level after the overshoot: (1 - s) / (s + 1) = OVERSHOOT.
const SETTLED: f32 = (1.0 - OVERSHOOT) / (1.0 + OVERSHOOT);

/// Shortest float cycle in seconds.
pub const MIN_CYCLE: f32 = 4.0;

/// Beats per float cycle: the smallest N in {2, 4, 8, 16} with N·period >= 4 s, or 16.
pub fn beats_per_cycle(beat_period: f32) -> f32 {
    [2.0, 4.0, 8.0]
        .into_iter()
        // 2 % slack: 120 BPM measured a hair fast still gets 8 beats (4 s), not 16 (8 s).
        .find(|n| n * beat_period >= 0.98 * MIN_CYCLE)
        .unwrap_or(16.0)
}

/// Cycle length while no tempo is known.
pub const DEFAULT_CYCLE: f32 = 5.0;
/// Float height in metres: AMP_MIN when calm, AMP_MAX at full storm tension.
pub const AMP_MIN: f32 = 0.06;
pub const AMP_MAX: f32 = 0.20;
/// Reduced motion keeps only a breath.
pub const AMP_REDUCED: f32 = 0.01;
/// Largest tilt (pitch) and sway (roll) in radians, at AMP_MAX.
pub const TILT: f32 = 0.05;
pub const SWAY: f32 = 0.035;
/// Tilt and sway trail the height by this fraction of a cycle.
pub const LAG: f32 = 0.08;

/// Tempo confidence above which the float follows the beat; below it holds its cycle.
pub const LOCK: f32 = 0.4;
/// A cycle length in use is kept while it stays inside these seconds (hysteresis around 4-8).
const HOLD_MIN: f32 = 3.6;
const HOLD_MAX: f32 = 8.8;
/// Seconds for the cycle length to glide most of the way to a new tempo.
pub const GLIDE: f32 = 2.0;
/// Seconds the phase takes to close most of its distance to the beat clock.
const STEER: f32 = 0.5;
/// Seconds for the height to follow the storm tension.
const SWELL: f32 = 3.0;

/// The float's own clock: it runs at its cycle length and is steered toward the tempo's
/// beat count, so a new tempo or downbeat glides in instead of jumping.
#[derive(Clone, Copy)]
pub struct Float {
    phase: f32,
    cycle: f32,
    amplitude: f32,
    /// Beats per cycle in use.
    beats: f32,
}

impl Default for Float {
    fn default() -> Self {
        Self::new()
    }
}

impl Float {
    pub fn new() -> Self {
        Float {
            phase: 0.0,
            cycle: DEFAULT_CYCLE,
            amplitude: AMP_MIN,
            beats: 0.0,
        }
    }

    /// One frame: returns `[hover, tilt, sway]` (metres, radians, radians).
    pub fn step(&mut self, delta: f32, tempo: &Tempo, tension: f32, reduced: bool) -> [f32; 3] {
        let dt = frame(delta);
        let speed = dt / self.cycle;
        let mut steer = 0.0;
        if tempo.confidence() >= LOCK {
            // Keep N while the cycle stays near 4-8 s: a tempo on a boundary must not flip it.
            let near = self.beats * tempo.period();
            if !(HOLD_MIN..=HOLD_MAX).contains(&near) {
                self.beats = beats_per_cycle(tempo.period());
            }
            let n = self.beats;
            let glide = 1.0 - (-dt / GLIDE).exp();
            self.cycle += (n * tempo.period() - self.cycle) * glide;
            // Where the beat clock says the cycle is: beats since a downbeat, modulo N.
            let beat = tempo.beats().wrapping_sub(tempo.downbeat()) % n as u32;
            let target = (beat as f32 + tempo.phase()) / n;
            let error = (target - self.phase + 0.5).rem_euclid(1.0) - 0.5;
            // Half a cycle of correction takes at least one cycle: a new downbeat glides in.
            steer = (error * (1.0 - (-dt / STEER).exp())).clamp(-0.5 * speed, 0.5 * speed);
        }
        self.phase = (self.phase + speed + steer).rem_euclid(1.0);
        if self.phase >= 1.0 {
            self.phase = 0.0; // rem_euclid can round up to exactly 1.0 in f32
        }
        let goal = if reduced {
            AMP_REDUCED
        } else {
            AMP_MIN + (AMP_MAX - AMP_MIN) * unit(tension)
        };
        // Reduced motion settles to the breath within seconds; tension changes it slowly.
        let swell = if reduced { 1.0 } else { SWELL };
        self.amplitude += (goal - self.amplitude) * (1.0 - (-dt / swell).exp());
        let hover = self.amplitude * float_curve(self.phase);
        if reduced {
            return [hover, 0.0, 0.0];
        }
        let weight = (self.amplitude / AMP_MAX).min(1.0);
        let lagged = self.phase - LAG;
        [
            hover,
            TILT * weight * float_curve(lagged),
            SWAY * weight * (std::f32::consts::TAU * lagged).sin(),
        ]
    }

    /// 0..1 within the cycle; 0 is the low point.
    pub fn phase(&self) -> f32 {
        self.phase
    }
    /// Seconds per cycle.
    pub fn cycle(&self) -> f32 {
        self.cycle
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tempo::tests::{beat_in, drive};
    use crate::util::testing::*;

    /// Tempo and float together at `hz`; `each(float, out, time)` after every frame.
    fn song(
        hz: f64,
        seconds: f64,
        tension: f32,
        reduced: bool,
        pattern: impl Fn(f64, f64) -> Option<f32>,
        mut each: impl FnMut(&Float, [f32; 3], f64),
    ) {
        let (mut tempo, mut float) = (Tempo::new(), Float::new());
        drive(&mut tempo, hz, 0.0, seconds, pattern, |t, time| {
            let out = float.step((1.0 / hz) as f32, t, tension, reduced);
            each(&float, out, time);
        });
    }

    #[test]
    fn float_lows_land_on_the_downbeats_once_locked() {
        for bpm in [70.0, 96.0, 120.0, 140.0, 174.0] {
            let period = 60.0 / bpm;
            let start = 0.13;
            let n = f64::from(beats_per_cycle(period as f32));
            let (mut last, mut lows, mut on_beat, mut on_downbeat) = (0.0, 0, 0, 0);
            song(
                60.0,
                60.0,
                0.5,
                false,
                |t, dt| beat_in(period, start, true, t, dt),
                |f, _, time| {
                    // A low is the phase wrapping from near 1 to near 0.
                    if f.phase() < last - 0.5 && time > 30.0 {
                        lows += 1;
                        let beats = (time - start) / period;
                        let off = (beats - beats.round()) * period;
                        if off.abs() <= 0.04 {
                            on_beat += 1;
                            if (beats.round() as i64).rem_euclid(4) == 0 {
                                on_downbeat += 1;
                            }
                        }
                        assert!(
                            (f.cycle() - (n * period) as f32).abs() < 0.1,
                            "{bpm}: cycle {}",
                            f.cycle()
                        );
                    }
                    last = f.phase();
                },
            );
            assert!(lows >= 3, "{bpm}: {lows} lows");
            assert_eq!(on_beat, lows, "{bpm} BPM: lows within 40 ms of a beat");
            assert!(
                on_downbeat * 10 >= lows * 8,
                "{bpm} BPM: {on_downbeat}/{lows} on the downbeat"
            );
        }
    }

    #[test]
    fn cycle_glides_to_a_new_tempo_without_jumping() {
        let pattern = |t: f64, dt: f64| {
            if t < 20.0 {
                beat_in(0.5, 0.0, true, t, dt)
            } else {
                beat_in(0.625, 20.0, true, t, dt)
            }
        };
        let (mut last, mut cycle) = (0.0, DEFAULT_CYCLE);
        song(60.0, 40.0, 0.5, false, pattern, |f, _, time| {
            let moved = (f.phase() - last).rem_euclid(1.0);
            let normal = DT / cycle;
            if time > 0.1 {
                assert!(
                    moved <= 1.5 * normal + 1e-5 && moved >= 0.5 * normal - 1e-5,
                    "{time}: {moved} vs {normal}, cycle {} last {cycle}",
                    f.cycle()
                );
            }
            (last, cycle) = (f.phase(), f.cycle());
        });
        assert!((cycle - 5.0).abs() < 0.1, "8 beats of 0.625 s: {cycle}");
    }

    #[test]
    fn without_a_tempo_the_cycle_is_five_seconds() {
        let mut lows = Vec::new();
        let mut last = 0.0;
        song(
            60.0,
            21.0,
            0.0,
            false,
            |_, _| None,
            |f, _, time| {
                if f.phase() < last - 0.5 {
                    lows.push(time);
                }
                last = f.phase();
            },
        );
        assert_eq!(lows.len(), 4, "{lows:?}");
        assert!((lows[1] - lows[0] - 5.0).abs() < 0.05);
    }

    #[test]
    fn amplitude_grows_with_tension_and_reduced_motion_only_breathes() {
        let range = |tension: f32, reduced: bool| {
            let (mut lo, mut hi, mut turn) = (0.0f32, 0.0f32, 0.0f32);
            song(
                60.0,
                30.0,
                tension,
                reduced,
                |t, dt| beat_in(0.5, 0.0, true, t, dt),
                |_, o, time| {
                    if time > 15.0 {
                        (lo, hi) = (lo.min(o[0]), hi.max(o[0]));
                        turn = turn.max(o[1].abs()).max(o[2].abs());
                    }
                },
            );
            (lo, hi, turn)
        };
        let calm = range(0.0, false);
        let storm = range(1.0, false);
        let still = range(1.0, true);
        assert!(
            (calm.1 - AMP_MIN).abs() < 0.005 && (calm.0 + AMP_MIN).abs() < 0.005,
            "{calm:?}"
        );
        assert!((storm.1 - AMP_MAX).abs() < 0.005, "{storm:?}");
        assert!(storm.2 > 0.8 * TILT && storm.2 <= TILT, "{storm:?}");
        let breath = AMP_REDUCED + 1e-6;
        assert!(
            still.0 >= -breath && still.1 <= breath && still.2 == 0.0,
            "{still:?}"
        );
    }

    #[test]
    fn float_frame_rate_invariance() {
        let at = |hz: f64| {
            let mut last = [0.0; 3];
            song(
                hz,
                30.0,
                0.6,
                false,
                |t, dt| beat_in(0.5, 0.2, true, t, dt),
                |_, o, _| last = o,
            );
            last
        };
        let (a, b) = (at(30.0), at(144.0));
        assert!((a[0] - b[0]).abs() < 0.01, "{a:?} {b:?}");
    }

    #[test]
    fn float_hostile_input_stays_bounded() {
        let mut f = Float::new();
        let t = Tempo::new();
        for a in HOSTILE {
            for b in HOSTILE {
                let [h, tilt, sway] = f.step(a, &t, b, false);
                assert!(
                    within(h, -AMP_MAX, AMP_MAX)
                        && within(tilt, -TILT, TILT)
                        && within(sway, -SWAY, SWAY)
                );
                assert!((0.0..1.0).contains(&f.phase()));
            }
        }
    }

    fn samples() -> impl Iterator<Item = (f32, f32)> {
        (0..=10_000).map(|i| {
            let p = i as f32 / 10_000.0;
            (p, float_curve(p))
        })
    }

    #[test]
    fn float_curve_lows_on_the_beat_and_peaks_at_the_rise() {
        assert_eq!(float_curve(0.0), -1.0);
        let (peak_at, peak) = samples().fold((0.0, -2.0), |a, s| if s.1 > a.1 { s } else { a });
        assert!((peak_at - RISE).abs() <= 0.02, "peak at {peak_at}");
        assert!((peak - 1.0).abs() < 1e-4);
        assert!(samples().all(|(_, v)| within(v, -1.0, 1.0)));
        assert!(samples().all(|(p, v)| p == 0.0 || p == 1.0 || v > -1.0));
    }

    #[test]
    fn float_curve_overshoots_eight_percent_and_settles() {
        let settled = float_curve(SETTLE);
        let overshoot = (1.0 - settled) / (settled + 1.0);
        assert!((overshoot - 0.08).abs() <= 0.02, "overshoot {overshoot}");
        // Between the peak and SETTLE it only comes down; then it falls to the next low.
        let mut last = 1.0;
        for (p, v) in samples().filter(|(p, _)| *p >= RISE) {
            assert!(v <= last + 1e-6, "rises again at {p}");
            last = v;
        }
    }

    #[test]
    fn float_curve_is_c1_continuous_including_the_wrap() {
        let h = 1e-4;
        let slope = |p: f32| (float_curve(p + h) - float_curve(p - h)) / (2.0 * h);
        let mut last = slope(h);
        for i in 1..2000 {
            let p = i as f32 / 2000.0;
            let s = slope(p);
            assert!((s - last).abs() < 0.2, "slope jumps at {p}: {last} -> {s}");
            last = s;
        }
        assert!((float_curve(1.0) - float_curve(0.0)).abs() < 1e-6);
        assert!(slope(h).abs() < 0.05 && slope(1.0 - h).abs() < 0.05);
        for a in HOSTILE {
            assert!(within(float_curve(a), -1.0, 1.0));
        }
    }

    #[test]
    fn cycle_lasts_four_to_eight_seconds_from_70_to_174_bpm() {
        for bpm in [70.0, 96.0, 120.0, 140.0, 174.0, 40.0, 200.0] {
            let period = 60.0 / bpm;
            let n = beats_per_cycle(period);
            assert!([2.0, 4.0, 8.0, 16.0].contains(&n), "{bpm}: {n}");
            if (70.0..=174.0).contains(&bpm) {
                let cycle = n * period;
                assert!(
                    (4.0..=8.0).contains(&cycle),
                    "{bpm} BPM: {n} beats = {cycle} s"
                );
            }
        }
        assert_eq!(beats_per_cycle(f32::NAN), 16.0);
    }
}
