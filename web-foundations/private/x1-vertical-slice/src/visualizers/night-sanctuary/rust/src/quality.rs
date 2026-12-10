//! Render quality and the view: the one authored scene's numbers (every screen and every GPU
//! draws the same scene; a slower GPU runs it at a lower frame rate, Task 12d), the pixel
//! ratio, the 2.39:1 letterbox and the loading reveal. The host copies the output into
//! Three.js (src/render.js); the numbers live here.

/// Output array order; src/render.js mirrors it. `letterbox` is each bar's share of the canvas
/// height (0..0.5), `reveal` the loading reveal (0..1), `fogScale` the fog density multiplier
/// (REVEAL_FOG..1) and `sceneExposure` the tone-mapping exposure to draw with
/// (exposure x reveal).
pub const QUALITY: [&str; 12] = [
    "pixelRatio",
    "bloomStrength",
    "bloomRadius",
    "bloomThreshold",
    "shadowSize",
    "exposure",
    "fireflies",
    "fogCards",
    "letterbox",
    "reveal",
    "fogScale",
    "sceneExposure",
];
pub const QUALITY_LEN: usize = QUALITY.len();

/// Letterbox aspect ratio: bars above and below on screens wider than tall.
pub const LETTERBOX: f32 = 2.39;
/// Loading reveal length in seconds; reduced motion is a short crossfade.
pub const REVEAL_SECONDS: f32 = 3.0;
pub const REVEAL_REDUCED_SECONDS: f32 = 1.0;
/// Fog density multiplier before the reveal: the scene starts inside a thick fog.
pub const REVEAL_FOG: f32 = 5.0;

/// The authored scene (Designed). Pixel ratio is capped at 1.5 (plan global constraint).
pub const PIXEL_RATIO_MAX: f32 = 1.5;
const BLOOM_STRENGTH: f32 = 0.9;
const BLOOM_RADIUS: f32 = 0.6;
const BLOOM_THRESHOLD: f32 = 0.82;
const SHADOW_SIZE: f32 = 2048.0;
const EXPOSURE: f32 = 1.0;
const FOG_CARDS: f32 = 36.0;

/// The view state. Allocated once by `quality_new`.
pub struct FrameStats {
    /// Seconds into the reveal (wall clock, only once the scene is ready).
    revealed: f32,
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
            output: [0.0; QUALITY_LEN],
        }
    }

    /// One frame: `interval` is wall-clock frame time (the reveal runs before the music
    /// starts), the canvas size in CSS pixels sets the letterbox, `ready` (the scene's models
    /// settled) starts the reveal, `reduced` shortens it.
    pub fn step(
        &mut self,
        interval: f32,
        width: f32,
        height: f32,
        device_pixel_ratio: f32,
        ready: bool,
        reduced: bool,
    ) -> &[f32; QUALITY_LEN] {
        if ready {
            self.revealed = (self.revealed + crate::util::frame(interval)).min(REVEAL_SECONDS);
        }
        let length = if reduced {
            REVEAL_REDUCED_SECONDS
        } else {
            REVEAL_SECONDS
        };
        let x = (self.revealed / length).clamp(0.0, 1.0);
        let reveal = x * x * (3.0 - 2.0 * x);
        let aspect = width / height;
        let letterbox = if aspect.is_finite() && aspect >= 1.0 {
            ((1.0 - aspect / LETTERBOX) / 2.0).clamp(0.0, 0.5)
        } else {
            0.0
        };
        let ratio = if device_pixel_ratio.is_finite() && device_pixel_ratio > 0.0 {
            device_pixel_ratio.clamp(0.5, PIXEL_RATIO_MAX)
        } else {
            1.0
        };
        self.output = [
            ratio,
            BLOOM_STRENGTH,
            BLOOM_RADIUS,
            BLOOM_THRESHOLD,
            SHADOW_SIZE,
            EXPOSURE,
            crate::swarm::SWARM_MAX as f32,
            FOG_CARDS,
            letterbox,
            reveal,
            REVEAL_FOG + (1.0 - REVEAL_FOG) * reveal,
            EXPOSURE * reveal,
        ];
        &self.output
    }
}

/// Create the view state once. Free with `quality_free`.
#[unsafe(no_mangle)]
pub extern "C" fn quality_new() -> *mut FrameStats {
    Box::into_raw(Box::new(FrameStats::new()))
}

/// Release state from `quality_new`. Null is ignored.
///
/// # Safety
/// `stats` is null or came from `quality_new` and has not been freed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn quality_free(stats: *mut FrameStats) {
    if !stats.is_null() {
        drop(unsafe { Box::from_raw(stats) });
    }
}

/// One frame; returns the QUALITY array (null for a null pointer). `ready` and `reduced` are
/// flags (>= 0.5 means yes). Hostile numbers fall back to safe values.
///
/// # Safety
/// `stats` is null or a live pointer from `quality_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn quality_step(
    stats: *mut FrameStats,
    interval: f32,
    width: f32,
    height: f32,
    device_pixel_ratio: f32,
    ready: f32,
    reduced: f32,
) -> *const f32 {
    unsafe { stats.as_mut() }.map_or(core::ptr::null(), |q| {
        q.step(
            interval,
            width,
            height,
            device_pixel_ratio,
            ready >= 0.5,
            reduced >= 0.5,
        )
        .as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::testing::*;

    const WIDE: f32 = 1280.0;

    fn at(o: &[f32; QUALITY_LEN], name: &str) -> f32 {
        o[QUALITY.iter().position(|n| *n == name).unwrap()]
    }

    /// The authored part of the output (everything but the view).
    fn authored(o: &[f32; QUALITY_LEN]) -> Vec<f32> {
        QUALITY
            .iter()
            .zip(o)
            .filter(|(n, _)| !["letterbox", "reveal", "fogScale", "sceneExposure"].contains(n))
            .map(|(_, v)| *v)
            .collect()
    }

    #[test]
    fn narrow_and_slow_playback_preserve_full_quality() {
        // The authored scene at 1920 and at 320 px, before and after 6 s of 50 ms frames.
        let mut wide = FrameStats::new();
        let first = authored(wide.step(0.0, 1920.0, 1080.0, 1.0, true, false));
        let mut narrow = FrameStats::new();
        let mut last = Vec::new();
        for _ in 0..120 {
            last = authored(narrow.step(0.05, 320.0, 568.0, 1.0, true, false));
        }
        assert_eq!(
            first, last,
            "the narrow, slow screen keeps the authored scene"
        );
        // The view still responds: no bars on portrait, bars at 16:9, the reveal finished.
        let o = *narrow.step(0.05, 320.0, 568.0, 1.0, true, false);
        assert_eq!((at(&o, "letterbox"), at(&o, "reveal")), (0.0, 1.0));
        assert!(
            at(
                wide.step(0.05, 1920.0, 1080.0, 1.0, true, false),
                "letterbox"
            ) > 0.0
        );
    }

    #[test]
    fn the_scene_carries_its_authored_numbers() {
        let o = *FrameStats::new().step(0.0, WIDE, 900.0, 3.0, false, false);
        assert_eq!(
            authored(&o),
            [1.5, 0.9, 0.6, 0.82, 2048.0, 1.0, 300.0, 36.0]
        );
        // A low-density screen keeps its own ratio; hostile ratios fall back to 1.
        let mut q = FrameStats::new();
        assert_eq!(
            at(q.step(0.0, WIDE, 900.0, 0.75, false, false), "pixelRatio"),
            0.75
        );
        for bad in HOSTILE {
            let o = *q.step(bad, bad, bad, bad, bad > 0.0, bad > 0.0);
            assert!(o.iter().all(|v| v.is_finite()), "{bad}: {o:?}");
            assert!(within(at(&o, "pixelRatio"), 0.5, 1.5), "{bad}: {o:?}");
        }
    }

    #[test]
    fn letterbox_is_two_point_three_nine_and_absent_on_portrait() {
        let bar = |w: f32, h: f32| {
            at(
                FrameStats::new().step(DT, w, h, 1.0, false, false),
                "letterbox",
            )
        };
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
                let o = *q.step(DT, WIDE, 900.0, 1.0, false, reduced);
                assert_eq!((at(&o, "reveal"), at(&o, "sceneExposure")), (0.0, 0.0));
                assert_eq!(at(&o, "fogScale"), REVEAL_FOG);
            }
            let mut last = 0.0;
            let mut done = None;
            for i in 1..=(4.0 * 60.0) as u32 {
                let o = *q.step(DT, WIDE, 900.0, 1.0, true, reduced);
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
            let o = *q.step(a, a, a, a, a >= 0.5, a >= 0.5);
            assert!(o.iter().all(|v| v.is_finite()), "{a}: {o:?}");
            assert!(within(at(&o, "reveal"), 0.0, 1.0));
        }
    }

    #[test]
    fn scene_exposure_is_the_exposure_times_the_reveal() {
        let mut q = FrameStats::new();
        let mut o = [0.0; QUALITY_LEN];
        for _ in 0..90 {
            o = *q.step(DT, WIDE, 900.0, 1.0, true, false);
        }
        assert!((at(&o, "sceneExposure") - at(&o, "exposure") * at(&o, "reveal")).abs() < 1e-6);
        assert!(at(&o, "reveal") > 0.0 && at(&o, "reveal") < 1.0);
    }
}
