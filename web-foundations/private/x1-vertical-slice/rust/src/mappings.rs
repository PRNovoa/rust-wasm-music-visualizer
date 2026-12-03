//! Designed visual mappings: bounded scene values from envelopes and tension.

use crate::util::unit;

/// Cloth billow from bass envelope, strike and tension (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn cloth(bass_env: f32, strike: f32, tension: f32) -> f32 {
    unit(0.55 * unit(bass_env) + 0.3 * unit(strike) + 0.25 * unit(tension))
}

pub const LIFT_MIN: f32 = 0.0;
pub const LIFT_MAX: f32 = 0.3;

/// Titania's extra lift in metres from the bass envelope (Designed). Output 0..0.3.
#[unsafe(no_mangle)]
pub extern "C" fn lift(bass_env: f32) -> f32 {
    LIFT_MIN + (LIFT_MAX - LIFT_MIN) * unit(bass_env)
}

pub const GLOW_MIN: f32 = 0.15;
pub const GLOW_MAX: f32 = 1.6;

/// Warm choir glow; `mid^0.7` lifts quiet passages so the choir reads early (Designed).
/// Output 0.15..1.6 light intensity.
#[unsafe(no_mangle)]
pub extern "C" fn glow(mid: f32) -> f32 {
    GLOW_MIN + (GLOW_MAX - GLOW_MIN) * unit(mid).powf(0.7)
}

/// Firefly brightness and spread from high-band energy (Designed). Output 0..1.
#[unsafe(no_mangle)]
pub extern "C" fn fireflies(high: f32) -> f32 {
    unit(high)
}

pub const FOG_MIN: f32 = 0.02;
pub const FOG_MAX: f32 = 0.065;

/// FogExp2 density from storm tension (Designed). Output 0.02..0.065.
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

pub const BOB_METRES: f32 = 0.04;
pub const BOB_SECONDS: f64 = 6.0;

/// Titania's height offset in metres: lift plus a slow 6 s bob; reduced motion (>= 0.5)
/// keeps only the lift. Media time is f64 so the bob phase stays exact in long songs.
/// Output -0.04..0.34.
#[unsafe(no_mangle)]
pub extern "C" fn hover(lift: f32, time: f64, reduced: f32) -> f32 {
    let lift = if lift.is_finite() {
        lift.clamp(LIFT_MIN, LIFT_MAX)
    } else {
        LIFT_MIN
    };
    if reduced >= 0.5 || !time.is_finite() {
        return lift;
    }
    lift + BOB_METRES * (std::f64::consts::TAU * time / BOB_SECONDS).sin() as f32
}

/// Warm light under Titania: glow plus a flash spike on strikes. Reduced motion (>= 0.5)
/// swaps the spike for the slow strike swell (photosensitivity). Output 0.3..9.2.
#[unsafe(no_mangle)]
pub extern "C" fn strike_light(glow: f32, flash: f32, strike: f32, reduced: f32) -> f32 {
    let accent = if reduced >= 0.5 {
        1.5 * unit(strike)
    } else {
        6.0 * unit(flash)
    };
    2.0 * glow_level(glow) + accent
}

/// Moonbeam brightness from the choir glow (Designed). Output 0.3875..0.75.
#[unsafe(no_mangle)]
pub extern "C" fn moonbeam(glow: f32) -> f32 {
    0.35 + 0.25 * glow_level(glow)
}

/// Titania's emissive intensity from the choir glow (Designed). Output 0.375..1.1.
#[unsafe(no_mangle)]
pub extern "C" fn emissive(glow: f32) -> f32 {
    0.3 + 0.5 * glow_level(glow)
}

/// Fog-card opacity from the fog density: thickest cards (0.35) at the densest fog (Designed).
/// Output 0.108..0.35.
#[unsafe(no_mangle)]
pub extern "C" fn fog_cards(fog_density: f32) -> f32 {
    let density = if fog_density.is_finite() {
        fog_density.clamp(FOG_MIN, FOG_MAX)
    } else {
        FOG_MIN
    };
    0.35 * density / FOG_MAX
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envelopes::intensity;
    #[test]
    fn mappings_hit_documented_ends() {
        assert_eq!(glow(0.0), GLOW_MIN);
        assert!((glow(1.0) - GLOW_MAX).abs() < 1e-6);
        assert!(glow(0.25) > 0.15 + 1.45 * 0.25, "mid^0.7 lifts quiet choir");
        assert_eq!(fog_density(0.0), FOG_MIN);
        assert!((fog_density(1.0) - FOG_MAX).abs() < 1e-6);
        assert!((lift(1.0) - LIFT_MAX).abs() < 1e-6);
        assert_eq!(cloth(1.0, 1.0, 1.0), 1.0);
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
        assert!((strike_light(0.8, 1.0, 1.0, 0.0) - (0.8 * 2.0 + 6.0)).abs() < 1e-6);
        assert!(
            (strike_light(0.8, 1.0, 1.0, 1.0) - (0.8 * 2.0 + 1.5)).abs() < 1e-6,
            "reduced: swell, no flash"
        );
        assert!(
            (strike_light(0.8, 0.0, 0.4, 0.0) - 1.6).abs() < 1e-6,
            "no flash, no spike"
        );
    }

    #[test]
    fn hover_bobs_six_seconds_and_stills_with_reduced_motion() {
        assert_eq!(hover(0.1, 0.0, 0.0), 0.1);
        assert!(
            (hover(0.1, 1.5, 0.0) - 0.14).abs() < 1e-6,
            "quarter period: top of the bob"
        );
        assert!(
            (hover(0.1, 7.5, 0.0) - hover(0.1, 1.5, 0.0)).abs() < 1e-6,
            "period 6 s"
        );
        assert_eq!(hover(0.1, 1.5, 1.0), 0.1);
        assert_eq!(hover(f32::NAN, f64::NAN, 0.0), LIFT_MIN);
    }
}
