//! Designed visual mappings: bounded scene values from envelopes and tension.

use crate::util::unit;

/// Cloth weights: the slow bass envelope and the storm tension. No strike term: the cloth
/// billows gracefully instead of snapping on hits (Designed).
pub const CLOTH_BASS: f32 = 0.55;
pub const CLOTH_TENSION: f32 = 0.45;

/// Cloth billow from the slow bass envelope and tension (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn cloth(slow_bass: f32, tension: f32) -> f32 {
    unit(CLOTH_BASS * unit(slow_bass) + CLOTH_TENSION * unit(tension))
}

pub const GLOW_MIN: f32 = 0.15;
pub const GLOW_MAX: f32 = 2.4;

/// Warm choir glow; `mid^0.7` lifts quiet passages so the choir reads early (Designed).
/// Output 0.15..2.4 light intensity.
#[unsafe(no_mangle)]
pub extern "C" fn glow(mid: f32) -> f32 {
    GLOW_MIN + (GLOW_MAX - GLOW_MIN) * unit(mid).powf(0.7)
}

/// Firefly brightness and spread from high-band energy (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn fireflies(high: f32) -> f32 {
    unit(high)
}

pub const FOG_MIN: f32 = 0.035;
pub const FOG_MAX: f32 = 0.08;

/// FogExp2 density from storm tension (Designed). Output 0.035..0.08.
#[unsafe(no_mangle)]
pub extern "C" fn fog_density(tension: f32) -> f32 {
    FOG_MIN + (FOG_MAX - FOG_MIN) * unit(tension)
}

/// Glow as the light level the scene uses; non-finite counts as the dimmest glow.
fn glow_level(glow: f32) -> f32 {
    if glow.is_finite() {
        glow.clamp(GLOW_MIN, GLOW_MAX)
    } else {
        GLOW_MIN
    }
}

/// A bass accent adds at most this much to the warm light (its strength scales it), and the
/// reduced-motion swell at most SWELL_SPIKE. The base light is 2 x glow, 0.3..4.8: a strong
/// hit at most doubles a mid-level glow instead of the old fixed x30 flash (Designed, Task 12c).
pub const ACCENT_LIGHT: f32 = 2.5;
pub const SWELL_SPIKE: f32 = 2.5;
/// The accent pulse: rise and fade time constants in seconds, the same at every frame rate.
pub const ACCENT_RISE: f32 = 0.012;
pub const ACCENT_DECAY: f32 = 0.18;

/// Warm light under Titania: glow plus the bass accent (`accent` 0..1, the strength-scaled
/// pulse; with reduced motion, >= 0.5, the slow swell that replaces it). Output 0.3..7.3.
#[unsafe(no_mangle)]
pub extern "C" fn strike_light(glow: f32, accent: f32, reduced: f32) -> f32 {
    let scale = if reduced >= 0.5 {
        SWELL_SPIKE
    } else {
        ACCENT_LIGHT
    };
    2.0 * glow_level(glow) + scale * unit(accent)
}

/// Share of the storm tension in the warm glow: builds brighten the surroundings, the mids
/// still shape the phrase (Designed).
pub const GLOW_STORM: f32 = 0.35;
/// Seconds the fog, mist and cloth wind take to follow the storm (63 %): the light reacts to
/// a change of level promptly, the weather settles (Designed).
pub const ATMOSPHERE: f32 = 2.5;
/// Live fallback: seconds the RMS power is smoothed over before it becomes intensity.
pub const LIVE_LEVEL: f32 = 0.5;

/// Moonbeam brightness from the choir glow (Designed). Output 0.3875..0.95.
#[unsafe(no_mangle)]
pub extern "C" fn moonbeam(glow: f32) -> f32 {
    0.35 + 0.25 * glow_level(glow)
}

/// Titania's emissive intensity from the choir glow (Designed). Output 0.375..1.5.
#[unsafe(no_mangle)]
pub extern "C" fn emissive(glow: f32) -> f32 {
    0.3 + 0.5 * glow_level(glow)
}

/// Fog-card opacity from the fog density: thickest cards (0.35) at the densest fog (Designed).
/// Output 0.153..0.35.
#[unsafe(no_mangle)]
pub extern "C" fn fog_cards(fog_density: f32) -> f32 {
    let density = if fog_density.is_finite() {
        fog_density.clamp(FOG_MIN, FOG_MAX)
    } else {
        FOG_MIN
    };
    0.35 * density / FOG_MAX
}

/// Lightning: a strike at storm tension at least this high (Designed).
pub const LIGHTNING_TENSION: f32 = 0.85;
/// ... and only a strong accent (strength 0..1): dramatic light is earned (Designed).
pub const LIGHTNING_STRENGTH: f32 = 0.75;
/// Seconds between bolts, at least.
/// 3 s (was 1 s): with the song's timeline bolts are rare anyway (Thais 2.2 and WALT 1.6 a
/// minute, tools/offline/prescan.mjs); without one, a steadily loud song reached up to 57 a
/// minute at 1 s (Designed, Task 12c).
pub const LIGHTNING_GAP: f32 = 3.0;
/// One flash: rise and decay time constant (s). Reduced motion: a slow swell instead.
/// Decay 0.3 s (was 0.2): the strike behind the clearing is small in the frame, and a single
/// slightly longer fade makes each bolt readable without a second flash (Designed, Task 12e).
pub const LIGHTNING_RISE: f32 = 0.04;
pub const LIGHTNING_DECAY: f32 = 0.3;
pub const LIGHTNING_SWELL_RISE: f32 = 1.2;
pub const LIGHTNING_SWELL_DECAY: f32 = 1.0;

/// Lightning brightness `seconds` after a bolt; non-finite or negative means none. Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn lightning(seconds: f32, reduced: f32) -> f32 {
    if !seconds.is_finite() || seconds < 0.0 {
        return 0.0;
    }
    let (rise, decay) = if reduced >= 0.5 {
        (LIGHTNING_SWELL_RISE, LIGHTNING_SWELL_DECAY)
    } else {
        (LIGHTNING_RISE, LIGHTNING_DECAY)
    };
    if seconds < rise {
        let x = seconds / rise;
        x * x * (3.0 - 2.0 * x)
    } else {
        unit((-(seconds - rise) / decay).exp())
    }
}

/// Ground mist opacity from the storm tension (Designed). Output 0.12..0.32.
pub const MIST_MIN: f32 = 0.12;
pub const MIST_MAX: f32 = 0.32;
/// Mist drift speed in metres per second of media time when calm; the storm (atmosphere 1)
/// adds MIST_STORM times that, so builds visibly roll the mist (Designed, Task 12e).
pub const MIST_SPEED: f64 = 0.15;
pub const MIST_STORM: f64 = 2.0;

#[unsafe(no_mangle)]
pub extern "C" fn mist_opacity(tension: f32) -> f32 {
    MIST_MIN + (MIST_MAX - MIST_MIN) * unit(tension)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envelopes::intensity;
    #[test]
    fn mappings_hit_documented_ends() {
        assert_eq!(glow(0.0), GLOW_MIN);
        assert!((glow(1.0) - GLOW_MAX).abs() < 1e-6);
        assert!(
            glow(0.25) > GLOW_MIN + (GLOW_MAX - GLOW_MIN) * 0.25,
            "mid^0.7 lifts quiet choir"
        );
        assert_eq!(fog_density(0.0), FOG_MIN);
        assert!((fog_density(1.0) - FOG_MAX).abs() < 1e-6);
        assert_eq!(cloth(1.0, 1.0), 1.0);
        assert_eq!(cloth(0.0, 1.0), CLOTH_TENSION);
        assert_eq!(intensity(0.8, 0.1), intensity(0.8, 0.25));
        assert_eq!(intensity(0.5, f32::NAN), 0.5);
    }

    #[test]
    fn scene_mappings_hit_documented_ends() {
        assert!((moonbeam(GLOW_MIN) - (0.35 + 0.25 * GLOW_MIN)).abs() < 1e-6);
        assert!((moonbeam(GLOW_MAX) - (0.35 + 0.25 * GLOW_MAX)).abs() < 1e-6);
        assert!((emissive(GLOW_MAX) - (0.3 + 0.5 * GLOW_MAX)).abs() < 1e-6);
        assert!((fog_cards(FOG_MAX) - 0.35).abs() < 1e-6);
        assert!((fog_cards(FOG_MIN) - 0.35 * FOG_MIN / FOG_MAX).abs() < 1e-6);
        assert_eq!(moonbeam(f32::NAN), moonbeam(GLOW_MIN));
    }

    #[test]
    fn strike_light_scales_with_the_accent_and_stays_modest() {
        assert!((strike_light(0.8, 1.0, 0.0) - (0.8 * 2.0 + ACCENT_LIGHT)).abs() < 1e-6);
        assert!((strike_light(0.8, 0.2, 0.0) - (0.8 * 2.0 + 0.2 * ACCENT_LIGHT)).abs() < 1e-6);
        assert!(
            (strike_light(0.8, 1.0, 1.0) - (0.8 * 2.0 + SWELL_SPIKE)).abs() < 1e-6,
            "reduced: the swell"
        );
        assert!(
            (strike_light(0.8, 0.0, 0.0) - 1.6).abs() < 1e-6,
            "no accent"
        );
        // The strongest hit over the dimmest glow stays a modest pulse, not the old x34.
        assert!(strike_light(GLOW_MIN, 1.0, 0.0) / strike_light(GLOW_MIN, 0.0, 0.0) < 10.0);
    }

    #[test]
    fn lightning_rises_fast_and_fades_or_swells_slowly() {
        assert_eq!(lightning(0.0, 0.0), 0.0);
        assert_eq!(lightning(LIGHTNING_RISE, 0.0), 1.0);
        assert!(lightning(0.8, 0.0) < 0.1);
        assert!(lightning(0.5, 1.0) < 0.5 && lightning(LIGHTNING_SWELL_RISE, 1.0) == 1.0);
        assert_eq!(lightning(f32::INFINITY, 0.0), 0.0);
        assert_eq!(lightning(-1.0, 0.0), 0.0);
        assert_eq!(mist_opacity(f32::NAN), MIST_MIN);
    }
}
