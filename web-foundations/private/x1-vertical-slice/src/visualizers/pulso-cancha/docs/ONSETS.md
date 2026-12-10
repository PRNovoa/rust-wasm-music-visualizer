# Regla Explícita de Detección de Ataques (*Onsets*) en Rust

En cumplimiento del requisito obligatorio de `CHALLENGE.md` (*«No llames a la energía "detección de beat" sin implementar y validar una regla de detección de ataques (onsets)»*), este proyecto separa estrictamente:
1. **Lecturas espectrales continuas (`src/features.js`):** `rms`, `lowEnergy` (35–250 Hz) y `highEnergy` (2–10 kHz), presentadas en la interfaz como **energía por banda**, nunca como detector de *beats*.
2. **Detector explícito de ataques (*onsets*) con histéresis en Rust (`rust/src/lib.rs`):** utilizado para ajustar la frecuencia y fase descendente del bote a golpes percusivos reales sin confundir un bajo sostenido con múltiples golpes.

---

## 1. Definición formal de la regla en `CourtPulseSim::step`

En cada subpaso `h ≤ 1/240 s`:

| Parámetro (**Designed**) | Constante en Rust | Valor | Función |
| --- | --- | --- | --- |
| Media móvil rápida | `low_avg`, `rms_avg` | `rate = 4.2 s⁻¹` | Línea base adaptativa reciente de graves y RMS. |
| Flujo espectral positivo | `onset` | `clamp01((low - low_avg)⁺ · 3.6 + (rms - rms_avg)⁺ · 2.2)` | Mide únicamente subidas rápidas sobre la media reciente. |
| Nivel mínimo de graves | `ONSET_MIN_LEVEL` | `0.08` | Ignora fluctuaciones débiles cercanas al ruido de fondo. |
| Umbral de ataque | `ONSET_FLUX_THRESHOLD` | `0.14` | Flujo mínimo exigido para declarar un ataque. |
| Ventana refractaria | `ONSET_COOLDOWN_SECONDS` | `0.22 s` | Impide dobles disparos dentro de los 220 ms posteriores a un golpe. |
| Histéresis de rearme | `ONSET_REARM_RATIO` | `0.68` (`68 %` del pico) | Tras disparar un *onset*, el detector queda desarmado (`onset_armed = false`), registra el máximo alcanzado `onset_peak` y **solo se rearma cuando `low_energy` cae por debajo de `max(0.04, 0.68 · onset_peak)`**. |

### Por qué es imprescindible la histéresis de rearme
Si solo se usara `low - low_avg > umbral` con un enfriamiento fijo de `0.22 s`, un tono grave constante (por ejemplo un bajo sintetizado mantenido a `low_energy = 0.85`) volvería a disparar un segundo *onset* falso a los `0.22 s` antes de que `low_avg` terminara de alcanzar `0.85`. Con la histéresis al `68 %` del pico, una nota constante dispara **exactamente 1 ataque inicial** y permanece desarmada hasta que exista un valle real entre golpes.

---

## 2. Cómo sincroniza el bote sin teletransportar el balón

Cuando se valida un *onset*:
1. Si el intervalo desde el ataque anterior cae en `[0.26 s, 1.15 s]` (`≈ 52–230 ataques/min`), actualiza suavemente `beat_hz` para acercar la frecuencia del bote a la cadencia medida (modulada por el deslizador `Cadencia de bote`).
2. Si el balón ya se encuentra en su carrera descendente desde la mano hacia el parqué (`phase ∈ (0.52, 0.96)`), aplica un factor de atracción suave `phase_pull = 1.55` que acelera la bajada sin discontinuidades posicionales para que el contacto con el suelo (`phase = 1.0 → 0.0`) coincida con el golpe grave.

> **Límite declarado:** Esta regla estima ataques transitorios de baja frecuencia; no infiere compás musical (4/4 vs 3/4) ni predice síncopas futuras antes de que suenen.

---

## 3. Validación automatizada

Probado en `rust/src/lib.rs` (`onset_detector_distinguishes_periodic_kicks_from_sustained_bass_and_silence`), en `test/wasm-boundary.mjs` (`sim_onset_count()`) y en `test/e2e/instrument.spec.js`:

- **Silencio (`3 s` a `0.0`):** `0` *onsets* detectados.
- **Tono grave constante sostenido (`4 s` a `low_energy = 0.85`, y fase `0–6 s` de `100 Hz` en Chromium):** exactamente **`1` único *onset*** en el ataque inicial, sin falsos rebotes de *onset*.
- **Tren periódico de 6 bombos sintéticos a `120 BPM` (`cada 0.50 s` durante `3.0 s`) probado a `30 FPS`, `60 FPS` y `144 FPS`:** exactamente **`6` *onsets*** en las tres tasas de refresco.
- **Discontinuidad (`sim_reset()` en *seek* / *reset*):** restablece `onset_count = 0` y rearma el detector de forma determinista.
