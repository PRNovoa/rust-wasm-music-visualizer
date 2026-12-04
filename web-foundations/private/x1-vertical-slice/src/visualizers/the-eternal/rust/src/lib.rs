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
}
