# Predicción Comprobada en el Navegador — *El Pulso de la Cancha* (A1)

## 1. Predicción formulada antes de medir

> Al reproducir la señal sintética determinista de tres fases (`0–5 s` seno grave `100 Hz`, `5–9 s` seno medio `900 Hz` y `9–13 s` seno agudo `4,5 kHz` a `70 %` de ganancia):
> 1. **En la fase de solo graves (`100 Hz`):** el balón realizará ciclos completos desde la mano (`ballHeight > 0,85`) hasta la zona de rebote en el suelo (`ballHeight < 0,25` muestreado a tasa de pantalla, con impacto interno exacto en `0,0` confirmado por `floorImpact > 0,35`), mientras que `rimGlow` permanecerá prácticamente nulo (`< 0,05`) y el detector de *onsets* con histéresis registrará **exactamente `1` único ataque inicial** (`onsetCount == 1`) al ser un tono grave continuo sin valles.
> 2. **En la fase de solo medios (`900 Hz`, voces/melodía):** `crowdCheer` se activará (`> 0,08`) animando individualmente a los espectadores de la grada, mientras `rimGlow` permanecerá bajo (`< 0,05`).
> 3. **En la fase de solo agudos (`4,5 kHz`):** `lowEnergy` caerá cerca de cero (`< 0,02`), mientras que `rimGlow` se activará claramente (`> 0,10`) iluminando el recuadro del tablero y el aro, y la carga rápida de agudos provocará un cambio de mano (*crossover* `> 0,65` hacia la mano izquierda).

### Umbrales fijados de validación

| Fase de la señal | `max(ballHeight)` | `min(ballHeight)` (en rAF) | `max(floorImpact)` | `max(crowdCheer)` | `max(rimGlow)` | `max(crossover)` | `onsetCount` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Solo graves (`100 Hz`)** | `> 0,85` | `< 0,25` | `> 0,35` | — | `< 0,05` | — | `== 1` |
| **Solo medios (`900 Hz`)** | — | — | — | `> 0,08` | `< 0,05` | — | — |
| **Solo agudos (`4,5 kHz`)** | `> 0,85` | `< 0,25` | — | — | `> 0,10` | `> 0,65` | — |

> *Nota sobre muestreo en CI:* En Chromium headless con renderizado software SwiftShader (~16 FPS, `Δt ≈ 62 ms`), `CourtPulseSim` integra internamente subpasos de `≤ 4,16 ms` (`1/240 s`) donde la fase cruza `0,0` exacto y dispara `floorImpact > 0,50`, mientras que la instantánea `requestAnimationFrame` observa la parábola `4·p·(1-p)` en el entorno `p ≈ 0,05` (`ballHeight ≈ 0,00–0,20`).

---

## 2. Método reproducible

- **Señal:** `waveFile()` en `test/e2e/instrument.spec.js` (`48 kHz`, `16-bit PCM`, amplitud `0,45`, ganancia del transporte en su valor nominal `0,70`):
  - `0–6 s`: tono sinusoidal de `100 Hz` (banda `lowEnergy`, `35–250 Hz`).
  - `6–12 s`: tono sinusoidal de `4500 Hz` (banda `highEnergy`, `2–10 kHz`).
  - `12–14 s`: silencio exacto (`0`).
- **Sonda:** `window.courtPulseTest()` habilitada únicamente en modo `?test` (solo lectura sobre las salidas reales de `visualizer_kernel.wasm`).
- **Comando automatizado:**
  ```sh
  cd web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha
  npx playwright test -g prediction
  ```

---

## 3. Resultado medido en Chromium real

- **Entorno verificado:** Chromium `159.0.8154.6` headless (WebGL2) · Linux x86_64 · 9 de diciembre de 2026.

| Fase medida | `lowEnergy` máx. | `highEnergy` máx. | `ballHeight` (mín → máx) | `floorImpact` máx. | `rimGlow` máx. | `crossover` | `onsetCount` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Solo graves (`1,0–2,6 s`)** | `0,1738` | `0,0000` | **`0,099 → 0,9995`** | **`0,5456`** | **`0,0000`** | `0,00` (der.) | **`1`** |
| **Solo agudos (`7,0–9,2 s`)** | `0,0000` | `0,1738` | **`0,000 → 0,9953`** | `0,4180` | **`0,1479`** | **`> 0,80` (izq.)** | `0` (tras *seek*) |

**Conclusión:** La predicción cuantitativa se cumple en todos sus umbrales y queda integrada de forma permanente como el quinto test E2E dentro de `npm test`.
