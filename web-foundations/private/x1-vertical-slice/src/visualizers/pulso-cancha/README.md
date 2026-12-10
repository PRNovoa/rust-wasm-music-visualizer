# El Pulso de la Cancha — Hacer Visible el Sonido (X1)

Instrumento audiovisual interactivo de baloncesto construido sobre el pipeline **Web Audio API → Rust/WebAssembly → Three.js WebGL2** para el reto *Hacer Visible el Sonido* (UDIT).

> **Aislamiento sin conflictos de *merge*:** Todo este proyecto vive íntegramente dentro de `web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha/` y **no modifica ni elimina ningún archivo del repositorio original** (`Tidal Orrery` permanece intacto en la carpeta superior).

## Idea audiovisual

Un jugador articulado de baloncesto bota y cambia de mano a pantalla completa (con interfaz HUD flotante tipo marcador deportivo y sin menú lateral que recorte la escena) sobre media cancha de parqué de arce frente a una canasta de cristal templado y **unas gradas envolventes en tres sectores con 31 espectadores que saltan y alzan los brazos al ritmo de la música**:
- **Bote completo mano → suelo → mano:** el motor en Rust (`CourtPulseSim`) modela un ciclo balístico newtoniano (`h(p) = 4·p·(1 - p)`) acoplado a cinemática inversa analítica de dos huesos (`solveTwoBoneArmIK`) en Three.js para que el balón salga físicamente de los dedos del jugador, golpee el parqué y regrese a la palma en cada ciclo.
- **Energía espectral de 4 bandas vs. regla validada de *onsets*:** las barras miden potencia espectral continua (**Calculada**: `rms`, `lowEnergy` 35–250 Hz, `midEnergy` 250–2000 Hz y `highEnergy` 2–10 kHz). Por separado, Rust implementa y valida con tests una regla explícita de detección de ataques (*onsets*) con histéresis de rearme (`docs/ONSETS.md`), mostrada en vivo mediante un LED + estimador de BPM y un conmutador A/B (`Sincr. onsets`) para comparar el bote sincronizado a ataques reales frente a la cadencia libre.
- **Medios (250–2000 Hz) y grada individualizada en GPU:** las frecuencias medias (voces y melodía) gobiernan `crowd_cheer` en Rust y animan de forma independiente a cada uno de los 31 espectadores de las 3 gradas mediante fases individuales codificadas en `UV.x` dentro de un *vertex shader* en GPU (1 *draw call* por malla, `0` movimiento geométrico en `Movimiento reducido`).
- **Agudos, *crossover* y planos de cámara de retransmisión:** las frecuencias altas cargan cambios de mano en *V-dribble* (derecha ↔ izquierda), iluminan el tablero y activan flashes en la grada. El HUD incluye además **3 planos de cámara** (`General`, `Pie de pista`, `Grada`, teclas `1`–`3`), corte opcional en *onset* y lectura explícita de relojes separados L4 (`Audio` vs `Visual`).

## Ejecución rápida

Requisitos: Node.js 22.12+ y Rust estable (`edition 2024`) con el target `wasm32-unknown-unknown`.

```sh
rustup target add wasm32-unknown-unknown
cd web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha
npm ci
npm run dev -- --host 127.0.0.1
```

`predev` compila automáticamente el kernel Rust a `public/wasm/visualizer_kernel.wasm`. Abre la URL mostrada por Vite (servir siempre por HTTP, nunca `file://`), elige un archivo de audio local o una pista integrada y pulsa **Reproducir**.

## Verificación y build de producción

Desde `web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha`:

```sh
npx playwright install chromium
cargo fmt --manifest-path rust/Cargo.toml --check
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

`npm test` ejecuta:
1. **7 tests nativos en Rust** (`cargo test`: bote completo incluso en música suave, aislamiento de banda de medios `crowd_cheer` + conmutador A/B `onset_sync`, validación de *onsets* frente a graves sostenidos a 30/60/144 FPS, invariancia 30 vs 144 Hz, silencio monótono a `0.0`, entradas hostiles `NaN`/`±Inf` y determinismo tras `sim_reset`).
2. **6 tests unitarios JS** (`node:test`: extracción FFT de 4 bandas, contacto geométrico mano-balón y balón-suelo, *crossover*, `reducedMotion`, `dispose()` exacto una vez y *fallback* procedural).
3. **Contrato ABI Wasm** (`test/wasm-boundary.mjs` contra el `.wasm` real compilado con las 15 exportaciones C-ABI).
4. **5 tests E2E en Chromium con Playwright** (`test/e2e/instrument.spec.js`, incluidos planos de cámara, conmutador `Sincr. onsets`, banda de medios y comprobación automática de `docs/PREDICCION.md`).

## Índice de evidencias (A1 · A2 · A3)

- [Declaración conceptual, boceto y tabla Característica → Propiedad → Percepción (`docs/CONCEPTO.md`)](docs/CONCEPTO.md)
- [Diagrama de flujo de datos y propiedad de capas (`docs/FLUJO-DATOS.md`)](docs/FLUJO-DATOS.md)
- [Regla explícita y validación de *onsets* en Rust (`docs/ONSETS.md`)](docs/ONSETS.md)
- [Predicción cuantitativa comprobada en el navegador (`docs/PREDICCION.md`)](docs/PREDICCION.md)
- [Justificación tecnológica / ADR comparando alternativas (`docs/JUSTIFICACION-TECNICA.md`)](docs/JUSTIFICACION-TECNICA.md)
- [Protocolo L5 de intención en red sin relé en X1 (`docs/PROTOCOLO-L5.md`)](docs/PROTOCOLO-L5.md)
- [Guía para la defensa tecnológica de 2 minutos (`docs/DEFENSA.md`)](docs/DEFENSA.md)
- [Capturas de evidencia en escritorio, móvil, ayuda y fallo GLB (`docs/evidencia/`)](docs/evidencia/)
- [Créditos del modelo 3D procedural, audio y software (`CREDITS.md`)](CREDITS.md)
- [Declaración obligatoria de uso de IA (`AI-USE.md`)](AI-USE.md)

## Funciones exportadas por Rust/Wasm (`rust/src/lib.rs`)

| Función C-ABI | Responsabilidad | Rango (**Designed**) |
| --- | --- | --- |
| `sim_reset()` | Limpia de forma determinista fase, envolventes, histéresis de *onsets* y *crossover* en *seek* o *reset*. | Estado exacto `0` |
| `sim_step_full(rms, low, mid, high, dt, damping, cadence, onset_sync)` | Sanitiza las 4 bandas, integra en subpasos (`≤ 1/240 s`) la física con o sin sincronía a *onsets* (`onset_sync`) y devuelve `court_glow`. | `[0.0, 1.0]` |
| `sim_step(rms, low, high, dt, damping, cadence)` | Envoltorio compatible de 6 argumentos (estima medios y activa `onset_sync = true`). | `[0.0, 1.0]` |
| `sim_ball_height()` | Altura normalizada del balón (`0.0` contacto con el parqué → `1.0` contacto con la palma de la mano). | `[0.0, 1.0]` |
| `sim_floor_impact()` | Pico de impacto elástico al tocar el suelo y decaimiento de la onda radial sobre la cancha. | `[0.0, 1.0]` |
| `sim_player_crouch()` | Flexión atlética acoplada de tobillos, rodillas, cadera e inclinación del torso. | `[0.0, 1.0]` |
| `sim_arm_drive()` | Impulso descendente de antebrazo/muñeca al empujar y soltar el balón hacia el suelo. | `[0.0, 1.0]` |
| `sim_crossover()` | Posición lateral del balón y cambio de mano activa (`0.0` mano derecha ↔ `1.0` mano izquierda). | `[0.0, 1.0]` |
| `sim_crowd_cheer()` | Euforia de la grada gobernada por la banda de medios (`250–2000 Hz`, voces y melodía). | `[0.0, 1.0]` |
| `sim_rim_glow()` | Respuesta rápida a agudos para iluminar tablero, aro y costuras. | `[0.0, 1.0]` |
| `sim_court_glow()` | Energía lumínica global del foco cenital de pista (decaimiento estrictamente monótono en silencio). | `[0.0, 1.0]` |
| `sim_onset_pulse()` | Destello exponencial rápido que ilumina el LED de *onset* cuando se valida un ataque real. | `[0.0, 1.0]` |
| `sim_onset_bpm()` | Estimación acotada de cadencia (`[45, 210]` BPM o `0.0` en silencio) derivada de intervalos entre *onsets*. | `0.0` o `[45.0, 210.0]` |
| `sim_onset_count()` | Contador acumulado de ataques (*onsets*) de graves validados con histéresis. | `u32` (`≥ 0`) |

## Controles y atajos de teclado

| Control / Tecla | Comportamiento |
| --- | --- |
| Archivo local / Pistas | Carga vía Blob URL local (liberando el anterior) o selección de `Señal prueba` / `Thais Theme` |
| `Reproducir` / `Espacio` | Inicia, pausa o cancela el arranque asíncrono del `AudioContext` |
| `Posición` / `←` `→` | Desplazamiento temporal (±5 s por teclado); invalida el estado previo en Rust |
| `Ganancia` / `↑` `↓` | Atenuación audible previa al `AnalyserNode` (`0–100%`, por defecto `70%`, paso `5%`) |
| `Silenciar` / `M` | Rampa suave de `20 ms` a ganancia cero conservando el nivel elegido |
| `Bucle` / `L` | Activa o desactiva `HTMLAudioElement.loop` |
| `Amortiguación de pista` | Parámetro Rust `damping`: regula la rapidez de extinción de energía y ondas de impacto |
| `Cadencia de bote` | Parámetro Rust `cadence`: escala la frecuencia base del ciclo de bote y velocidad del *crossover* |
| `Sincr. onsets` | Conmutador A/B que activa o desactiva el bloqueo de fase del bote a ataques (*onsets*) validados |
| `General` / `Pie de pista` / `Grada` (`1` `2` `3`) | Tres planos de cámara de retransmisión + opción `Corte en onset` en ataques fuertes |
| `Movimiento reducido` | Inicializado desde `prefers-reduced-motion`; fija al jugador y a los 31 espectadores manteniendo solo la respuesta de luz |
| `Reiniciar` / `R` | Pausa, rebobina a `0:00`, ejecuta `sim_reset()` y restaura controles y cámara |
| `Ajustes` / `H` | Pliega o despliega la tira flotante de deslizadores físicos para modo exhibición limpio |
| `Controles` / `?` | Abre o cierra la ayuda moviendo y devolviendo el foco de teclado de forma accesible |
