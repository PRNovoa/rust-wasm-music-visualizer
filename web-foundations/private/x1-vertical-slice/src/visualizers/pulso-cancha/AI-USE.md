# AI-use declaration

## Tools and dates
- Tool/model: Antigravity (asistente agéntico de ingeniería de software y modelado procedural 3D).
- Dates or sessions: 3 de diciembre de 2026, 9 de diciembre de 2026 y 10 de diciembre de 2026.
- What I supplied as context: Enunciado oficial `CHALLENGE.md` (*Hacer Visible el Sonido*), arquitectura base X1 del repositorio de la asignatura (`Tidal Orrery`), dirección conceptual propia de cambiar la idea inicial de un árbol luminoso a un jugador de baloncesto realista-estilizado botando al ritmo de la música a pantalla completa (sin barra lateral) con gradas y espectadores reactivos, separación de 4 bandas con medios dedicados a la grada, comparación visible de *onsets* y requisito estricto de aislamiento en `src/visualizers/pulso-cancha/` para evitar conflictos de *merge*.

## Contributions
- Explanation, planning or debugging assistance:
  - Revisión del contrato de módulos del repositorio del curso para aislar toda la entrega dentro de `web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha/` sin alterar archivos del *host*.
  - Formulación matemática de la curva esférica ortogonal de 8 paneles de un balón de baloncesto reglamentario, conversión de coordenadas Three.js Y-up a Blender Z-up (`gl(x, y, z) -> (x, -z, y)`), codificación de fases individuales por espectador en `UV.x`/`UV.y` y diseño de la regla de detección de *onsets* con histéresis al 68 % del pico + protocolo acotado L5 (`docs/PROTOCOLO-L5.md`).
- Code or prose generated or transformed:
  - Script procedural `bpy` (`scripts/generate_court_pulse.py`) ejecutado en Blender 4.2.3 LTS para exportar `public/models/pulso_cancha.glb` (`14.772 / 15.000` triángulos: cancha de parqué, canasta de cristal, balón de 8 paneles, jugador nº 23 y gradas en tres sectores con 31 espectadores con fases UV individuales).
  - Simulación con estado en Rust (`rust/src/lib.rs`: `CourtPulseSim`, 4 bandas `rms`/`low`/`mid`/`high`, subpasos `≤ 1/240 s`, detector de *onsets* con histéresis, conmutador A/B `onset_sync`, `crowd_cheer`, parábola `4·p·(1-p)` y *crossover*) y sus 7 tests nativos.
  - Visualizador Three.js (`src/visualizers/pulso-cancha.js`) con cinemática inversa analítica de 2 huesos (`solveTwoBoneArmIK`), *vertex shader* individual en GPU para los 31 espectadores (`attachCrowdIndividualShader`), texturas `DataTexture` procedurales en memoria para el parqué de arce y el cuero granulado, onda radial en *fragment shader* y respaldo procedural completo.
  - Interfaz inmersiva a pantalla completa sin menú lateral (`index.html`, `src/main.js`, `src/style.css`, `public/architecture.html`) con HUD flotante tipo marcador deportivo, LED de *onsets* + BPM, relojes separados L4 (`Audio` vs `Visual`), 3 planos de cámara (`General`, `Pie de pista`, `Grada`), suite de pruebas (`test/visualizer.test.mjs`, `test/wasm-boundary.mjs`, `test/e2e/instrument.spec.js`) y documentación técnica (`README.md`, `CREDITS.md`, `docs/*`, `docs/PROTOCOLO-L5.md`).
- Files and sections affected:
  - Todos los archivos añadidos exclusivamente bajo `web-foundations/private/x1-vertical-slice/src/visualizers/pulso-cancha/` (`rust/src/lib.rs`, `scripts/generate_court_pulse.py`, `public/models/pulso_cancha.glb`, `src/*`, `test/*`, `docs/*`, `README.md`, `CREDITS.md`, `AI-USE.md`). Ningún archivo fuera de esta carpeta ha sido modificado.

## Verification
- Tests and commands I ran:
  - `/home/gabrielclv/.local/bin/blender --background --python scripts/generate_court_pulse.py` (verificado presupuesto de `14.772 / 15.000` triángulos y jerarquía glTF con fases `UV.x` por espectador).
  - `cargo fmt --manifest-path rust/Cargo.toml --check`
  - `cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings`
  - `npm test` (`cargo test` 7/7, `node --test` 6/6, `node test/wasm-boundary.mjs` OK y `playwright test` 5/5 en Chromium real).
  - `npm run build`
  - Verificación de `git status` y `git diff HEAD` para confirmar cero archivos rastreados modificados y cero conflictos de *merge*.
- Behaviours I checked in the browser:
  - Reproducción de «Thais Theme · Owls» y de la señal sintética verificando que el balón recorre todo el trayecto desde la palma de la mano hasta tocar el parqué (`y = 0`) y regresar a los dedos, cambiando de mano (*crossover*) en la sección de agudos.
  - Respuesta a `Amortiguación de pista`, `Cadencia de bote`, ganancia, silencio (`M`), bucle (`L`), *seek* (`←`/`→`), reinicio determinista (`R`) y ayuda accesible (`?`) con retorno de foco.
  - Modo `Movimiento reducido` (jugador fijo en triple amenaza con transición suave solo en iluminación), vista móvil `390×844` sin desbordamiento horizontal y recuperación ante archivos inválidos (`.txt`), WAV corrupto y fallo `404` del `.glb`.
- One suggestion I rejected and why:
  - Rechacé dos propuestas iniciales generadas por la IA: (1) escalar la altura máxima del bote proporcionalmente a `lowEnergy` con ángulos de brazo fijos —lo que provocaba que en pasajes suaves el balón botara a pocos centímetros del suelo lejos de la mano—, y (2) un primer modelo con jugador azul de esferas articulares robóticas, pista circular plana y costuras amarillas cruzadas en estrella de 6 puntas. Ordené sustituirlo por un ciclo completo mano-suelo-mano con IK analítica de dos huesos, curva esférica real de 8 paneles con caucho negro hundido, parqué de madera de arce con tablero de cristal y jugador con piel, rostro y equipación nº 23, verificándolo visualmente en Chromium y con aserciones geométricas (`distancia palma-balón < 3 cm` en `ballHeight = 1` y `base balón ≈ 0 m` en `ballHeight = 0`).
- One limitation or uncertainty that remains:
  - El `AnalyserNode` mezcla la entrada estéreo a mono y se muestrea a tasa de refresco de pantalla (`requestAnimationFrame`), no con bloqueo exacto a nivel de muestra de audio. Además, el detector de *onsets* en Rust identifica ataques transitorios de graves para acompasar la fase del bote, pero no estima el compás musical ni anticipa golpes antes de que ocurran en la señal.

## Authorship statement
I can explain the architecture, the feature-to-visual mapping, the main interaction path,
and the failure behavior in my own words. I accept responsibility for the submitted work.
