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
}
