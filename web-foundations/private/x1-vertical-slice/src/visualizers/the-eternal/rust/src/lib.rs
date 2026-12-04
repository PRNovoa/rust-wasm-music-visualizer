//! Kernel de The Eternal: mapeos Designed (diseñados), no simulación física.
//! Estilo del kernel del host: `extern "C"`, escalares `f32`, sin estado global
//! ni dependencias. Quien llama pasa el valor anterior (estado explícito).
//! NaN, infinito o fuera de rango se tratan como silencio; salidas finitas y acotadas.

/// Deja un número en 0..=1. NaN e infinito cuentan como silencio (0).
fn unit(value: f32) -> f32 {
    if value.is_finite() { value.clamp(0.0, 1.0) } else { 0.0 }
}

/// Envolvente de dos velocidades (Designed, salida 0..1).
/// Sube con constante `attack_s` cuando la entrada supera al valor anterior
/// y baja con `release_s` cuando queda por debajo. Tiempo en segundos, no en frames.
#[unsafe(no_mangle)]
pub extern "C" fn envelope(previous: f32, input: f32, delta_s: f32, attack_s: f32, release_s: f32) -> f32 {
    let previous = unit(previous);
    let input = unit(input);
    // Un hueco largo (pestaña en segundo plano) se recorta a 0,1 s: no se recupera el tiempo perdido.
    let delta = if delta_s.is_finite() { delta_s.clamp(0.0, 0.1) } else { 0.0 };
    let tau = if input > previous {
        time_constant(attack_s, 0.05)
    } else {
        time_constant(release_s, 0.5)
    };
    let weight = 1.0 - (-delta / tau).exp();
    unit(previous + (input - previous) * weight)
}

/// Constante de tiempo válida en 0,01..2 s (Designed); si no es finita, usa `fallback`.
fn time_constant(seconds: f32, fallback: f32) -> f32 {
    if seconds.is_finite() { seconds.clamp(0.01, 2.0) } else { fallback }
}

/// Curva de respuesta no lineal (Designed, salida 0..1).
/// Por debajo de `knee` (umbral, 0..0,9) no responde; por encima crece como potencia `gamma` (1..4).
/// Efecto: sonido suave mueve poco, sonido fuerte mueve mucho. Sin saltos en el umbral.
#[unsafe(no_mangle)]
pub extern "C" fn shape(x: f32, knee: f32, gamma: f32) -> f32 {
    let x = unit(x);
    let knee = if knee.is_finite() { knee.clamp(0.0, 0.9) } else { 0.1 };
    let gamma = if gamma.is_finite() { gamma.clamp(1.0, 4.0) } else { 2.0 };
    if x <= knee {
        return 0.0;
    }
    unit(((x - knee) / (1.0 - knee)).powf(gamma))
}

/// Ángulo máximo de un hueso del tentáculo: 0,6 rad (≈34°, Designed).
const WAVE_MAX_ANGLE: f32 = 0.6;
/// Número de onda: 0,75 de ola completa a lo largo del tentáculo (Designed).
const WAVE_NUMBER: f32 = 1.5 * std::f32::consts::PI;

/// Ola que viaja del cuerpo a la punta (Designed, salida −0,6..0,6 rad).
/// `phase` en radianes (la avanza quien llama con el tiempo), `distance` 0 = unión
/// con el cuerpo y 1 = punta, `amplitude` 0..1 (ya pasada por `envelope` y `shape`).
/// La amplitud crece hacia la punta (`distance^1,5`): la base casi no se mueve.
#[unsafe(no_mangle)]
pub extern "C" fn tentacle_wave(phase: f32, distance: f32, amplitude: f32) -> f32 {
    // Reducir la fase a 0..2π evita perder precisión con fases enormes.
    let phase = if phase.is_finite() { phase.rem_euclid(std::f32::consts::TAU) } else { 0.0 };
    let distance = unit(distance);
    let reach = WAVE_MAX_ANGLE * unit(amplitude) * distance.powf(1.5);
    (reach * (phase - WAVE_NUMBER * distance).sin()).clamp(-WAVE_MAX_ANGLE, WAVE_MAX_ANGLE)
}

/// Brillo mínimo en silencio: la criatura "duerme" pero no se apaga (Designed).
const GLOW_FLOOR: f32 = 0.2;
/// Brillo máximo con energía plena (Designed).
const GLOW_CEILING: f32 = 2.5;

/// Intensidad emisiva de ojos y `Sun` (Designed, salida 0,2..2,5).
/// `energy` 0..1 pasa por `shape(energy, knee, gamma)`: poco brillo extra con sonido suave,
/// mucho con sonido fuerte. Equivale a `radiance` del host, pero con curva y umbral.
#[unsafe(no_mangle)]
pub extern "C" fn glow(energy: f32, knee: f32, gamma: f32) -> f32 {
    (GLOW_FLOOR + (GLOW_CEILING - GLOW_FLOOR) * shape(energy, knee, gamma)).clamp(GLOW_FLOOR, GLOW_CEILING)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOSTILE: [f32; 8] = [f32::NAN, f32::INFINITY, f32::NEG_INFINITY, -100.0, 0.0, 0.5, 1.0, 100.0];

    fn run(start: f32, target: f32, hz: u32, seconds: f32) -> f32 {
        let frames = (hz as f32 * seconds).round() as u32;
        (0..frames).fold(start, |prev, _| envelope(prev, target, 1.0 / hz as f32, 0.05, 0.5))
    }

    #[test]
    fn envelope_hostile_inputs_stay_in_unit_range() {
        for a in HOSTILE { for b in HOSTILE { for d in HOSTILE { for t in HOSTILE {
            let v = envelope(a, b, d, t, t);
            assert!((0.0..=1.0).contains(&v), "envelope({a},{b},{d},{t}) = {v}");
        }}}}
    }

    #[test]
    fn envelope_silence_rests_and_zero_time_holds() {
        assert_eq!(envelope(0.0, 0.0, 0.016, 0.05, 0.5), 0.0);
        assert_eq!(envelope(0.4, 1.0, 0.0, 0.05, 0.5), 0.4);
        assert_eq!(envelope(0.4, 1.0, f32::NAN, 0.05, 0.5), 0.4);
    }

    #[test]
    fn envelope_attacks_fast_and_releases_slow() {
        let rise = run(0.0, 1.0, 60, 0.1);
        let fall = run(1.0, 0.0, 60, 0.1);
        assert!(rise > 0.8, "tras 0,1 s debe haber subido >80 %: {rise}");
        assert!(fall > 0.8, "tras 0,1 s debe seguir por encima del 80 %: {fall}");
    }

    #[test]
    fn envelope_same_duration_matches_across_refresh_rates() {
        // Valores exactos: subida 0,8·(1 − e^(−1/0,05)) ≈ 0,8; bajada 0,2 + 0,8·e^(−1/0,5) ≈ 0,3083.
        let rise = 0.8 * (1.0 - (-1.0f32 / 0.05).exp());
        let fall = 0.2 + 0.8 * (-1.0f32 / 0.5).exp();
        for hz in [30, 60, 144] {
            assert!((run(0.0, 0.8, hz, 1.0) - rise).abs() < 1e-4, "{hz} Hz subida");
            assert!((run(1.0, 0.2, hz, 1.0) - fall).abs() < 1e-4, "{hz} Hz bajada");
        }
    }

    #[test]
    fn envelope_never_overshoots_and_moves_monotonically() {
        let mut prev = 0.0;
        for _ in 0..200 {
            let next = envelope(prev, 0.7, 1.0 / 60.0, 0.05, 0.5);
            assert!(next >= prev && next <= 0.7);
            prev = next;
        }
        assert!(prev > 0.0);
        for _ in 0..200 {
            let next = envelope(prev, 0.1, 1.0 / 60.0, 0.05, 0.5);
            assert!(next <= prev && next >= 0.1);
            prev = next;
        }
    }

    #[test]
    fn shape_hostile_inputs_stay_in_unit_range() {
        for x in HOSTILE { for k in HOSTILE { for g in HOSTILE {
            let v = shape(x, k, g);
            assert!((0.0..=1.0).contains(&v), "shape({x},{k},{g}) = {v}");
        }}}
    }

    #[test]
    fn shape_is_silent_below_knee_and_full_at_top() {
        assert_eq!(shape(0.0, 0.1, 2.0), 0.0);
        assert_eq!(shape(0.1, 0.1, 2.0), 0.0);
        assert_eq!(shape(f32::NAN, 0.1, 2.0), 0.0);
        assert_eq!(shape(1.0, 0.1, 2.0), 1.0);
        assert!(shape(0.1001, 0.1, 2.0) < 1e-3, "sin salto en el umbral");
    }

    #[test]
    fn shape_reacts_little_to_soft_and_a_lot_to_loud() {
        let step = 0.1;
        let soft = shape(0.3, 0.1, 2.0) - shape(0.2, 0.1, 2.0);
        let loud = shape(1.0, 0.1, 2.0) - shape(0.9, 0.1, 2.0);
        assert!(soft < step && loud > step, "soft {soft} loud {loud}");
        assert!(loud > 3.0 * soft);
    }

    #[test]
    fn shape_is_monotonic() {
        let mut prev = 0.0;
        for i in 0..=100 {
            let v = shape(i as f32 / 100.0, 0.15, 2.5);
            assert!(v >= prev);
            prev = v;
        }
        assert_eq!(prev, 1.0, "debe recorrer todo el rango");
    }

    use std::f32::consts::TAU;

    /// Fase (en 0..2π, paso 0,001) donde el hueso a `distance` alcanza su máximo.
    fn peak_phase(distance: f32) -> f32 {
        (0..6283).map(|i| i as f32 / 1000.0)
            .max_by(|a, b| tentacle_wave(*a, distance, 1.0).total_cmp(&tentacle_wave(*b, distance, 1.0)))
            .unwrap()
    }

    #[test]
    fn wave_hostile_inputs_stay_bounded() {
        for p in HOSTILE.iter().chain(&[1e6, -1e6]) { for d in HOSTILE { for a in HOSTILE {
            let v = tentacle_wave(*p, d, a);
            assert!(v.is_finite() && v.abs() <= WAVE_MAX_ANGLE, "wave({p},{d},{a}) = {v}");
        }}}
    }

    #[test]
    fn wave_rests_in_silence_and_at_the_base() {
        for i in 0..64 {
            let phase = i as f32 * 0.1;
            assert_eq!(tentacle_wave(phase, 1.0, 0.0), 0.0);
            assert_eq!(tentacle_wave(phase, 0.0, 1.0), 0.0);
        }
    }

    #[test]
    fn wave_tip_moves_more_than_middle() {
        let tip = tentacle_wave(peak_phase(1.0), 1.0, 1.0);
        let mid = tentacle_wave(peak_phase(0.5), 0.5, 1.0);
        assert!(tip > 0.55 && mid < 0.5 * tip, "tip {tip} mid {mid}");
    }

    #[test]
    fn wave_travels_from_body_to_tip() {
        assert!(peak_phase(0.3) < peak_phase(0.8), "la cresta llega antes a la parte cercana");
    }

    #[test]
    fn wave_is_periodic_in_phase() {
        for i in 0..20 {
            let p = i as f32 * 0.3;
            assert!((tentacle_wave(p, 0.7, 0.8) - tentacle_wave(p + TAU, 0.7, 0.8)).abs() < 1e-4);
        }
    }

    #[test]
    fn glow_hostile_inputs_stay_in_designed_range() {
        for e in HOSTILE { for k in HOSTILE { for g in HOSTILE {
            let v = glow(e, k, g);
            assert!((GLOW_FLOOR..=GLOW_CEILING).contains(&v), "glow({e},{k},{g}) = {v}");
        }}}
    }

    #[test]
    fn glow_silence_keeps_the_floor_and_full_energy_hits_the_ceiling() {
        assert_eq!(glow(0.0, 0.1, 2.0), GLOW_FLOOR);
        assert_eq!(glow(f32::NAN, 0.1, 2.0), GLOW_FLOOR);
        assert_eq!(glow(1.0, 0.1, 2.0), GLOW_CEILING);
    }

    #[test]
    fn glow_stays_below_a_straight_line_for_soft_energy() {
        let linear = GLOW_FLOOR + (GLOW_CEILING - GLOW_FLOOR) * 0.3;
        let soft = glow(0.3, 0.1, 2.0);
        assert!(soft > GLOW_FLOOR && soft < linear, "soft {soft} linear {linear}");
    }
}
