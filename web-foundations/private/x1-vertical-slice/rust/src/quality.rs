//! Render quality: which tier draws (high or low) and every number of that tier. The host
//! copies the output into Three.js (src/render.js); the decision and the numbers live here.
//! High switches to low once, for good, when playback is too slow; the user can override.

/// Output array order; src/render.js mirrors it. `high`, `announce`, `bloom`, `smaa` are 0 or 1.
pub const QUALITY: [&str; 12] = [
    "high",
    "announce",
    "pixelRatio",
    "bloom",
    "bloomStrength",
    "bloomRadius",
    "bloomThreshold",
    "smaa",
    "shadowSize",
    "exposure",
    "fireflies",
    "fogCards",
];
pub const QUALITY_LEN: usize = QUALITY.len();
/// Frame intervals kept for the p95 (5 s at 60 Hz).
pub const RING: usize = 300;

/// Seconds of playback before the first decision.
const SETTLE: f64 = 5.0;
/// p95 frame interval above this means the high tier is too heavy. A steady 30 fps
/// (33.33 ms) counts as too slow on purpose: the scene is designed for 60.
const SLOW_P95: f32 = 0.0333;
/// Intervals outside 0 < interval <= this are not frames (a stall, a hidden tab, bad input).
const MAX_INTERVAL: f32 = 1.0;
/// A first known canvas width below this starts on low (phones).
const NARROW: f32 = 700.0;

/// One tier's numbers (Designed; the plan's High/Low tier lists).
struct Tier {
    pixel_ratio: f32,
    bloom: bool,
    bloom_strength: f32,
    bloom_radius: f32,
    bloom_threshold: f32,
    smaa: bool,
    shadow_size: f32,
    exposure: f32,
    fireflies: f32,
    fog_cards: f32,
}

const HIGH: Tier = Tier {
    pixel_ratio: 1.5,
    bloom: true,
    bloom_strength: 0.9,
    bloom_radius: 0.6,
    bloom_threshold: 0.82,
    smaa: true,
    shadow_size: 2048.0,
    exposure: 1.0,
    fireflies: crate::swarm::SWARM_MAX as f32,
    fog_cards: 24.0,
};
const LOW: Tier = Tier {
    pixel_ratio: 1.0,
    bloom: false,
    bloom_strength: 0.0,
    bloom_radius: 0.0,
    bloom_threshold: 1.0,
    smaa: false,
    shadow_size: 1024.0,
    exposure: 1.0,
    fireflies: 120.0,
    fog_cards: 10.0,
};

/// Frame timing and the tier decision. Allocated once by `quality_new`.
pub struct FrameStats {
    ring: [f32; RING],
    count: usize,
    next: usize,
    played: f64,
    /// Set by the first known width, which picks the starting tier.
    started: bool,
    auto_low: bool,
    output: [f32; QUALITY_LEN],
}

impl Default for FrameStats {
    fn default() -> Self {
        Self::new()
    }
}

impl FrameStats {
    pub fn new() -> Self {
        FrameStats {
            ring: [0.0; RING],
            count: 0,
            next: 0,
            played: 0.0,
            started: false,
            auto_low: false,
            output: [0.0; QUALITY_LEN],
        }
    }

    fn p95(&self) -> f32 {
        let mut sorted = self.ring;
        let sorted = &mut sorted[..self.count];
        sorted.sort_unstable_by(f32::total_cmp);
        sorted[(self.count * 95 / 100).min(self.count - 1)]
    }

    /// One frame: `interval` is the raw frame interval in seconds, counted only while
    /// `playing`. `width` is the canvas width in CSS pixels. `manual` is -1 (automatic),
    /// 0 (force high) or 1 (force low); anything else is automatic.
    pub fn step(
        &mut self,
        interval: f32,
        playing: bool,
        width: f32,
        device_pixel_ratio: f32,
        manual: f32,
    ) -> &[f32; QUALITY_LEN] {
        if !self.started && width.is_finite() && width > 0.0 {
            self.started = true;
            self.auto_low = width < NARROW;
        }
        if playing && interval > 0.0 && interval <= MAX_INTERVAL && !self.auto_low {
            self.ring[self.next] = interval;
            self.next = (self.next + 1) % RING;
            self.count = (self.count + 1).min(RING);
            self.played += f64::from(interval);
            if self.played >= SETTLE && self.p95() > SLOW_P95 {
                self.auto_low = true;
            }
        }
        let forced = if !manual.is_finite() || manual < -0.5 {
            None
        } else {
            Some(manual >= 0.5)
        };
        let low = forced.unwrap_or(self.auto_low);
        let tier = if low { &LOW } else { &HIGH };
        let ratio = if device_pixel_ratio.is_finite() && device_pixel_ratio > 0.0 {
            device_pixel_ratio.clamp(0.5, tier.pixel_ratio)
        } else {
            1.0
        };
        let bit = |b: bool| if b { 1.0 } else { 0.0 };
        self.output = [
            bit(!low),
            bit(forced.is_none() && self.auto_low),
            ratio,
            bit(tier.bloom),
            tier.bloom_strength,
            tier.bloom_radius,
            tier.bloom_threshold,
            bit(tier.smaa),
            tier.shadow_size,
            tier.exposure,
            tier.fireflies,
            tier.fog_cards,
        ];
        &self.output
    }
}

/// Create the frame statistics once. Free with `quality_free`.
#[unsafe(no_mangle)]
pub extern "C" fn quality_new() -> *mut FrameStats {
    Box::into_raw(Box::new(FrameStats::new()))
}

/// Release statistics from `quality_new`. Null is ignored.
///
/// # Safety
/// `stats` is null or came from `quality_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn quality_free(stats: *mut FrameStats) {
    if !stats.is_null() {
        drop(unsafe { Box::from_raw(stats) });
    }
}

/// One frame; returns the QUALITY array (null for a null pointer). `playing >= 0.5` means
/// the audio plays. Hostile numbers are ignored or fall back to safe values.
///
/// # Safety
/// `stats` is null or a live pointer from `quality_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn quality_step(
    stats: *mut FrameStats,
    interval: f32,
    playing: f32,
    width: f32,
    device_pixel_ratio: f32,
    manual: f32,
) -> *const f32 {
    unsafe { stats.as_mut() }.map_or(core::ptr::null(), |q| {
        q.step(interval, playing >= 0.5, width, device_pixel_ratio, manual)
            .as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    const WIDE: f32 = 1280.0;
    const FAST: f32 = 1.0 / 60.0;
    const SLOW: f32 = 0.05;

    fn at(o: &[f32; QUALITY_LEN], name: &str) -> f32 {
        o[QUALITY.iter().position(|n| *n == name).unwrap()]
    }

    /// Step `seconds` of frames of `interval`; returns the last output.
    fn run(q: &mut FrameStats, seconds: f32, interval: f32, playing: bool) -> [f32; QUALITY_LEN] {
        let mut out = *q.step(0.0, false, WIDE, 1.0, -1.0);
        for _ in 0..(seconds / interval).round() as u32 {
            out = *q.step(interval, playing, WIDE, 1.0, -1.0);
        }
        out
    }

    #[test]
    fn no_decision_before_five_seconds_of_playback() {
        let mut q = FrameStats::new();
        assert_eq!(at(&run(&mut q, 4.8, SLOW, true), "high"), 1.0);
        let o = run(&mut q, 0.4, SLOW, true);
        assert_eq!((at(&o, "high"), at(&o, "announce")), (0.0, 1.0));
    }

    #[test]
    fn fast_playback_stays_high() {
        let mut q = FrameStats::new();
        assert_eq!(at(&run(&mut q, 60.0, FAST, true), "high"), 1.0);
    }

    #[test]
    fn p95_over_33_ms_switches_even_if_most_frames_are_fast() {
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        // 1 frame in 10 takes 40 ms: the p95 is slow although the average is under 20 ms.
        for i in 0..600 {
            q.step(if i % 10 == 0 { 0.04 } else { FAST }, true, WIDE, 1.0, -1.0);
        }
        assert_eq!(at(q.step(FAST, true, WIDE, 1.0, -1.0), "high"), 0.0);
        // 1 in 25 slow stays under the 5% tail.
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        for i in 0..600 {
            q.step(if i % 25 == 0 { 0.04 } else { FAST }, true, WIDE, 1.0, -1.0);
        }
        assert_eq!(at(q.step(FAST, true, WIDE, 1.0, -1.0), "high"), 1.0);
    }

    #[test]
    fn never_switches_back() {
        let mut q = FrameStats::new();
        run(&mut q, 6.0, SLOW, true);
        let o = run(&mut q, 60.0, FAST, true);
        assert_eq!((at(&o, "high"), at(&o, "announce")), (0.0, 1.0));
    }

    #[test]
    fn paused_frames_do_not_count() {
        let mut q = FrameStats::new();
        run(&mut q, 20.0, SLOW, false);
        assert_eq!(at(&run(&mut q, 10.0, FAST, true), "high"), 1.0);
    }

    #[test]
    fn hostile_intervals_are_ignored() {
        let mut q = FrameStats::new();
        let not_frames = [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            -100.0,
            -0.05,
            0.0,
            1.5,
            30.0,
        ];
        for bad in not_frames {
            for _ in 0..400 {
                q.step(bad, true, WIDE, 1.0, -1.0);
            }
        }
        // None counted as playback, so 4.8 s of slow frames still decide nothing.
        assert_eq!(at(&run(&mut q, 4.8, SLOW, true), "high"), 1.0);
    }

    #[test]
    fn a_narrow_first_width_starts_low_and_later_widths_do_not_matter() {
        let mut q = FrameStats::new();
        // Unknown widths (layout not done) do not decide.
        q.step(0.0, false, 0.0, 1.0, -1.0);
        q.step(0.0, false, f32::NAN, 1.0, -1.0);
        let o = *q.step(0.0, false, 600.0, 2.0, -1.0);
        assert_eq!((at(&o, "high"), at(&o, "announce")), (0.0, 1.0));
        assert_eq!(at(q.step(FAST, true, WIDE, 2.0, -1.0), "high"), 0.0);
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        assert_eq!(at(q.step(0.0, false, 600.0, 1.0, -1.0), "high"), 1.0);
    }

    #[test]
    fn manual_overrides_both_ways() {
        let mut q = FrameStats::new();
        run(&mut q, 6.0, SLOW, true);
        let forced = *q.step(SLOW, true, WIDE, 1.0, 0.0);
        assert_eq!((at(&forced, "high"), at(&forced, "announce")), (1.0, 0.0));
        let mut q = FrameStats::new();
        let low = *q.step(FAST, true, WIDE, 1.0, 1.0);
        assert_eq!((at(&low, "high"), at(&low, "announce")), (0.0, 0.0));
        // Back to automatic: the automatic decision (still high) returns.
        assert_eq!(at(q.step(FAST, true, WIDE, 1.0, -1.0), "high"), 1.0);
    }

    #[test]
    fn tiers_carry_their_numbers() {
        let mut q = FrameStats::new();
        let high = *q.step(0.0, false, WIDE, 3.0, 0.0);
        let low = *q.step(0.0, false, WIDE, 3.0, 1.0);
        let pick = |o: &[f32; QUALITY_LEN]| {
            [
                "pixelRatio",
                "bloom",
                "bloomStrength",
                "bloomRadius",
                "bloomThreshold",
                "smaa",
                "shadowSize",
                "exposure",
                "fireflies",
                "fogCards",
            ]
            .map(|n| at(o, n))
        };
        assert_eq!(
            pick(&high),
            [1.5, 1.0, 0.9, 0.6, 0.82, 1.0, 2048.0, 1.0, 300.0, 24.0]
        );
        assert_eq!(pick(&low)[..3], [1.0, 0.0, 0.0]);
        assert_eq!(at(&low, "smaa"), 0.0);
        assert_eq!(at(&low, "shadowSize"), 1024.0);
        assert_eq!((at(&low, "fireflies"), at(&low, "fogCards")), (120.0, 10.0));
        // A low-density screen keeps its own ratio; hostile ratios fall back to 1.
        assert_eq!(at(q.step(0.0, false, WIDE, 0.75, 0.0), "pixelRatio"), 0.75);
        for bad in HOSTILE {
            let o = *q.step(bad, bad > 0.0, bad, bad, bad);
            assert!(o.iter().all(|v| v.is_finite()), "{bad}: {o:?}");
            assert!(within(at(&o, "pixelRatio"), 0.5, 1.5), "{bad}: {o:?}");
        }
    }
}
