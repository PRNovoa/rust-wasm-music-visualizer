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

/// Strike light spike on a flash, and the slow swell that replaces it with reduced motion.
pub const FLASH_SPIKE: f32 = 10.0;
pub const SWELL_SPIKE: f32 = 2.5;

/// Warm light under Titania: glow plus a flash spike on strikes. Reduced motion (>= 0.5)
/// swaps the spike for the slow strike swell (photosensitivity). Output 0.3..14.8.
#[unsafe(no_mangle)]
pub extern "C" fn strike_light(glow: f32, flash: f32, strike: f32, reduced: f32) -> f32 {
    let accent = if reduced >= 0.5 {
        SWELL_SPIKE * unit(strike)
    } else {
        FLASH_SPIKE * unit(flash)
    };
    2.0 * glow_level(glow) + accent
}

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
/// Seconds between bolts, at least.
pub const LIGHTNING_GAP: f32 = 1.0;
/// One flash: rise and decay time constant (s). Reduced motion: a slow swell instead.
pub const LIGHTNING_RISE: f32 = 0.04;
pub const LIGHTNING_DECAY: f32 = 0.2;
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
/// Mist drift speed in metres per second of media time.
pub const MIST_SPEED: f64 = 0.15;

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
    fn strike_light_flashes_unless_reduced_motion() {
        assert!((strike_light(0.8, 1.0, 1.0, 0.0) - (0.8 * 2.0 + FLASH_SPIKE)).abs() < 1e-6);
        assert!(
            (strike_light(0.8, 1.0, 1.0, 1.0) - (0.8 * 2.0 + SWELL_SPIKE)).abs() < 1e-6,
            "reduced: swell, no flash"
        );
        assert!(
            (strike_light(0.8, 0.0, 0.4, 0.0) - 1.6).abs() < 1e-6,
            "no flash, no spike"
        );
    }

    #[test]
    fn lightning_rises_fast_and_fades_or_swells_slowly() {
        assert_eq!(lightning(0.0, 0.0), 0.0);
        assert_eq!(lightning(LIGHTNING_RISE, 0.0), 1.0);
        assert!(lightning(0.64, 0.0) < 0.1);
        assert!(lightning(0.5, 1.0) < 0.5 && lightning(LIGHTNING_SWELL_RISE, 1.0) == 1.0);
        assert_eq!(lightning(f32::INFINITY, 0.0), 0.0);
        assert_eq!(lightning(-1.0, 0.0), 0.0);
        assert_eq!(mist_opacity(f32::NAN), MIST_MIN);
    }
}
