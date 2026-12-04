//! Render quality: which tier draws (high or low) and every number of that tier. The host
//! copies the output into Three.js (src/render.js); the decision and the numbers live here.
//! High switches to low once, for good, when playback is too slow; the user can override.

/// Output array order; src/render.js mirrors it. `high`, `announce`, `bloom`, `smaa`, `mist`
/// are 0 or 1. `letterbox` is each bar's share of the canvas height (0..0.5), `reveal` the
/// loading reveal (0..1), `fogScale` the fog density multiplier (REVEAL_FOG..1) and
/// `sceneExposure` the tone-mapping exposure to draw with (exposure x reveal).
pub const QUALITY: [&str; 17] = [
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
    "mist",
    "letterbox",
    "reveal",
    "fogScale",
    "sceneExposure",
];
pub const QUALITY_LEN: usize = QUALITY.len();
/// Frame intervals kept for the p95 (5 s at 60 Hz).
pub const RING: usize = 300;

/// Seconds of playback before the first decision.
const SETTLE: f64 = 5.0;
/// p95 frame interval above this means the high tier is too heavy (under 25 fps in the worst
/// 5 %). It tolerates one late vsync over 30 fps: on the Intel UHD the high tier runs ~40 fps
/// with 1 frame in 10 at 34.7 ms, and the low tier is plainer (user decision, Task 12).
const SLOW_P95: f32 = 0.040;
/// Intervals outside 0 < interval <= this are not frames (a stall, a hidden tab, bad input).
const MAX_INTERVAL: f32 = 1.0;
/// A first known canvas width below this starts on low (phones).
const NARROW: f32 = 700.0;

/// Letterbox aspect ratio: bars above and below on screens wider than tall.
pub const LETTERBOX: f32 = 2.39;
/// Loading reveal length in seconds; reduced motion is a short crossfade.
pub const REVEAL_SECONDS: f32 = 3.0;
pub const REVEAL_REDUCED_SECONDS: f32 = 1.0;
/// Fog density multiplier before the reveal: the scene starts inside a thick fog.
pub const REVEAL_FOG: f32 = 5.0;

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
    /// The drifting ground mist layer; the low tier drops it before thinning the cards.
    mist: bool,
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
    fog_cards: 36.0,
    mist: true,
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
    fog_cards: 14.0,
    mist: false,
};

/// Frame timing and the tier decision. Allocated once by `quality_new`.
pub struct FrameStats {
    /// Seconds into the reveal (wall clock, only once the scene is ready).
    revealed: f32,
    letterbox: f32,
    reduced: bool,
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
            revealed: 0.0,
            letterbox: 0.0,
            reduced: false,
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
            bit(tier.mist),
            0.0,
            0.0,
            0.0,
            0.0,
        ];
        self.write_view();
        &self.output
    }

    /// The reveal eased 0..1 (smoothstep over its length).
    fn reveal(&self) -> f32 {
        let length = if self.reduced {
            REVEAL_REDUCED_SECONDS
        } else {
            REVEAL_SECONDS
        };
        let x = (self.revealed / length).clamp(0.0, 1.0);
        x * x * (3.0 - 2.0 * x)
    }

    /// The view, every frame before `step`: canvas size in CSS pixels for the letterbox, and
    /// whether the scene is ready (models loaded or failed) to start the reveal. `interval`
    /// is wall-clock frame time: the reveal runs before the music starts.
    pub fn view(
        &mut self,
        interval: f32,
        width: f32,
        height: f32,
        ready: bool,
        reduced: bool,
    ) -> &[f32; QUALITY_LEN] {
        self.reduced = reduced;
        if ready {
            self.revealed = (self.revealed + crate::util::frame(interval)).min(REVEAL_SECONDS);
        }
        let aspect = width / height;
        self.letterbox = if aspect.is_finite() && aspect >= 1.0 {
            ((1.0 - aspect / LETTERBOX) / 2.0).clamp(0.0, 0.5)
        } else {
            0.0
        };
        self.write_view();
        &self.output
    }

    /// Fill the last four outputs (letterbox to sceneExposure) from the view state.
    fn write_view(&mut self) {
        let reveal = self.reveal();
        let exposure = self.output[QUALITY_LEN - 8];
        self.output[QUALITY_LEN - 4..].copy_from_slice(&[
            self.letterbox,
            reveal,
            REVEAL_FOG + (1.0 - REVEAL_FOG) * reveal,
            exposure * reveal,
        ]);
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

/// One frame (`view`, then `step`); returns the QUALITY array (null for a null pointer).
/// `playing`, `ready` and `reduced` are flags (>= 0.5 means yes). Hostile numbers are ignored or fall back to safe values.
///
/// # Safety
/// `stats` is null or a live pointer from `quality_new`.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn quality_step(
    stats: *mut FrameStats,
    interval: f32,
    playing: f32,
    width: f32,
    device_pixel_ratio: f32,
    manual: f32,
    height: f32,
    ready: f32,
    reduced: f32,
) -> *const f32 {
    unsafe { stats.as_mut() }.map_or(core::ptr::null(), |q| {
        q.view(interval, width, height, ready >= 0.5, reduced >= 0.5);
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
    fn p95_over_40_ms_switches_even_if_most_frames_are_fast() {
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        // 1 frame in 10 takes 45 ms: the p95 is slow although the average is under 20 ms.
        for i in 0..600 {
            q.step(
                if i % 10 == 0 { 0.045 } else { FAST },
                true,
                WIDE,
                1.0,
                -1.0,
            );
        }
        assert_eq!(at(q.step(FAST, true, WIDE, 1.0, -1.0), "high"), 0.0);
        // Intel UHD at 144 Hz: 4 vsyncs (27.8 ms) with 1 in 10 a vsync late (34.7 ms) stays high.
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        for i in 0..600 {
            q.step(
                if i % 10 == 0 { 0.0347 } else { 0.0278 },
                true,
                WIDE,
                1.0,
                -1.0,
            );
        }
        assert_eq!(at(q.step(0.0278, true, WIDE, 1.0, -1.0), "high"), 1.0);
        // 1 in 25 slow stays under the 5% tail.
        let mut q = FrameStats::new();
        q.step(0.0, false, WIDE, 1.0, -1.0);
        for i in 0..600 {
            q.step(
                if i % 25 == 0 { 0.045 } else { FAST },
                true,
                WIDE,
                1.0,
                -1.0,
            );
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
            [1.5, 1.0, 0.9, 0.6, 0.82, 1.0, 2048.0, 1.0, 300.0, 36.0]
        );
        assert_eq!(
            (at(&high, "mist"), at(&low, "mist")),
            (1.0, 0.0),
            "low drops the mist first"
        );
        assert_eq!(pick(&low)[..3], [1.0, 0.0, 0.0]);
        assert_eq!(at(&low, "smaa"), 0.0);
        assert_eq!(at(&low, "shadowSize"), 1024.0);
        assert_eq!((at(&low, "fireflies"), at(&low, "fogCards")), (120.0, 14.0));
        // A low-density screen keeps its own ratio; hostile ratios fall back to 1.
        assert_eq!(at(q.step(0.0, false, WIDE, 0.75, 0.0), "pixelRatio"), 0.75);
        for bad in HOSTILE {
            let o = *q.step(bad, bad > 0.0, bad, bad, bad);
            assert!(o.iter().all(|v| v.is_finite()), "{bad}: {o:?}");
            assert!(within(at(&o, "pixelRatio"), 0.5, 1.5), "{bad}: {o:?}");
        }
    }

    #[test]
    fn letterbox_is_two_point_three_nine_and_absent_on_portrait() {
        let bar = |w: f32, h: f32| at(FrameStats::new().view(DT, w, h, false, false), "letterbox");
        assert!((bar(1600.0, 900.0) - (1.0 - 16.0 / 9.0 / LETTERBOX) / 2.0).abs() < 1e-6);
        assert_eq!(bar(2390.0, 1000.0), 0.0);
        assert_eq!(bar(3000.0, 1000.0), 0.0, "wider than 2.39: no bars");
        assert_eq!(bar(900.0, 1600.0), 0.0, "portrait: no bars");
        assert_eq!(bar(999.0, 1000.0), 0.0);
        for a in HOSTILE {
            assert!(within(bar(a, 900.0), 0.0, 0.5) && within(bar(1600.0, a), 0.0, 0.5));
        }
    }

    #[test]
    fn reveal_waits_for_ready_then_eases_in_monotonically() {
        for (reduced, seconds) in [(false, REVEAL_SECONDS), (true, REVEAL_REDUCED_SECONDS)] {
            let mut q = FrameStats::new();
            for _ in 0..120 {
                let o = *q.view(DT, WIDE, 900.0, false, reduced);
                assert_eq!((at(&o, "reveal"), at(&o, "sceneExposure")), (0.0, 0.0));
                assert_eq!(at(&o, "fogScale"), REVEAL_FOG);
            }
            let mut last = 0.0;
            let mut done = None;
            for i in 1..=(4.0 * 60.0) as u32 {
                let o = *q.view(DT, WIDE, 900.0, true, reduced);
                let reveal = at(&o, "reveal");
                assert!(reveal >= last, "monotonic");
                assert!(within(at(&o, "fogScale"), 1.0, REVEAL_FOG));
                if reveal == 1.0 && done.is_none() {
                    done = Some(i as f32 * DT);
                    assert_eq!(at(&o, "fogScale"), 1.0);
                }
                last = reveal;
            }
            let done = done.expect("reveal finishes");
            assert!((done - seconds).abs() < 0.05, "{reduced}: {done}");
        }
        let mut q = FrameStats::new();
        for a in HOSTILE {
            let o = *q.view(a, a, a, a >= 0.5, a >= 0.5);
            assert!(o.iter().all(|v| v.is_finite()), "{a}: {o:?}");
            assert!(within(at(&o, "reveal"), 0.0, 1.0));
        }
    }

    #[test]
    fn scene_exposure_is_the_tier_exposure_times_the_reveal() {
        let mut q = FrameStats::new();
        for _ in 0..90 {
            q.view(DT, WIDE, 900.0, true, false);
        }
        let o = *q.step(DT, false, WIDE, 1.0, -1.0);
        assert!((at(&o, "sceneExposure") - at(&o, "exposure") * at(&o, "reveal")).abs() < 1e-6);
        assert!(at(&o, "reveal") > 0.0 && at(&o, "reveal") < 1.0);
    }
}
