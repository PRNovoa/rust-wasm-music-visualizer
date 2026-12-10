//! Small helpers every module shares: clamping, frame time and exponential approach.

/// Keep a number in 0..=1. Treat NaN and infinity as silence instead of poisoning a scene.
pub(crate) fn unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Seconds of frame time, capped at 0.1 s so a background-tab gap is not replayed.
pub(crate) fn frame(delta_seconds: f32) -> f32 {
    if delta_seconds.is_finite() {
        delta_seconds.clamp(0.0, 0.1)
    } else {
        0.0
    }
}

/// Time since an event; negative (media time jumped back) or non-finite means "long ago".
pub(crate) fn elapsed(seconds: f32) -> f32 {
    if seconds.is_finite() && seconds >= 0.0 {
        seconds
    } else {
        f32::INFINITY
    }
}

/// Exponential approach in seconds; `tau` is the time to close about 63% of the gap.
pub(crate) fn approach(previous: f32, input: f32, delta_seconds: f32, tau: f32) -> f32 {
    let previous = unit(previous);
    let weight = 1.0 - (-frame(delta_seconds) / tau).exp();
    unit(previous + (unit(input) - previous) * weight)
}

pub(crate) fn seconds_or(value: f32, min: f32, max: f32, fallback: f32) -> f32 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}

/// Values every test module reuses.
#[cfg(test)]
pub(crate) mod testing {
    pub const HOSTILE: [f32; 8] = [
        f32::NAN,
        f32::INFINITY,
        f32::NEG_INFINITY,
        -100.0,
        0.0,
        0.5,
        1.0,
        100.0,
    ];

    pub fn within(value: f32, min: f32, max: f32) -> bool {
        value.is_finite() && (min..=max).contains(&value)
    }

    pub const DT: f32 = 1.0 / 60.0;

    pub fn spectrum_with(rate: f32, hz: f32, db: f32) -> Vec<f32> {
        let mut spectrum = vec![f32::NEG_INFINITY; crate::signal::SPECTRUM_LEN];
        spectrum[(hz / (rate / 2048.0)).round() as usize] = db;
        spectrum
    }
}
