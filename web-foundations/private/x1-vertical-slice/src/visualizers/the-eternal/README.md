# The Eternal — instrumento cinético (fase A1)

Una criatura estilizada y articulada ("The Eternal") flota en un cosmos oscuro y **reacciona a la música
local**: late, da palmadas en los golpes de graves, estira los brazos con la energía y aletea los tentáculos
como si volara. La página entera es el espacio de la criatura; la interfaz es el HUD de una cabina.

Reto "Hacer Visible el Sonido" (UDIT). Cadena obligatoria:

`audio local → Web Audio (analyser del host) → MI kernel Rust/Wasm → valores acotados → the-eternal.js → Three.js/WebGL2`

Todo mi código vive en `src/visualizers/the-eternal/`. **No modifico ningún archivo del host.**

## Cómo ejecutar

Desde `web-foundations/private/x1-vertical-slice` (necesita Rust con el target `wasm32-unknown-unknown`):

```sh
node src/visualizers/the-eternal/scripts/build-wasm.mjs           # compila mi kernel → the-eternal/wasm/
npx vite --config src/visualizers/the-eternal/vite.config.js       # desarrollo
npx vite build --config src/visualizers/the-eternal/vite.config.js # build → the-eternal/dist/
```

Sin el `.wasm`, Vite para con un mensaje que dice qué comando ejecutar. Diagnóstico de solo lectura: añade
`?test=1` a la URL y llama a `eternalTest()` en la consola.

## Cómo probar

```sh
cargo test --manifest-path src/visualizers/the-eternal/rust/Cargo.toml   # 17 tests del kernel
cargo clippy --manifest-path src/visualizers/the-eternal/rust/Cargo.toml --all-targets -- -D warnings
node src/visualizers/the-eternal/test/wasm-boundary.mjs                  # frontera Wasm (el binario real)
node --test 'src/visualizers/the-eternal/test/*.test.mjs'                # 36 tests: criatura, rig, presets
npx playwright test --config src/visualizers/the-eternal/playwright.config.js  # 5 e2e en Chromium (puerto 4174)
npm test && npm run build                                                # suite y build del host (sin cambios)
```

| Exigencia del reto | Dónde se prueba |
| --- | --- |
| Mapeo (Rust nativo y frontera Wasm) | `rust/src/lib.rs` (tests) y `test/wasm-boundary.mjs` |
| Silencio → reposo | Rust (`*_silence_*`), `presets.test.mjs` y `the-eternal.test.mjs` ("silencio: los huesos…") |
| Entrada inválida o fallo | NaN/∞ en Rust y Wasm; GLB que devuelve 404 en `the-eternal.test.mjs` y en el e2e (mensaje legible, la música sigue) |
| Transporte (play, pausa, seek, reinicio) | `test/e2e/the-eternal.spec.js`: play (la criatura reacciona), pausa (vuelve al reposo), seek, R, atajos, presets, movimiento reducido |
| `dispose` doble y recursos liberados | `the-eternal.test.mjs` (doble `dispose` y GLB que llega tarde) |

## Qué copié del host, qué importo y por qué

| Archivo del host | Qué hago | Por qué |
| --- | --- | --- |
| `index.html` | **Copia adaptada** → `index.html` | Mismos ids de controles (los atajos dependen de ellos), pero HUD de cabina a pantalla completa, selector de presets, tabla de correspondencias propia y créditos CC BY visibles |
| `src/main.js` | **Copia adaptada** → `main.js` | Carga **mi** `.wasm` (con `?url`) y comprueba **mis** exports por nombre; `envelope` en vez de `smooth`; presets, universo, HUD y botón Universe; audios del host con `?url` (no toco `public/`) |
| `rust/Cargo.toml` | **Copia adaptada** → `rust/Cargo.toml` | Mismo perfil (`cdylib` + `rlib`, release pequeño, sin dependencias); solo cambia el nombre del crate |
| `test/wasm-boundary.mjs` | **Patrón copiado** → `test/wasm-boundary.mjs` | Mismas garantías, pero sobre mis 4 exports |
| `src/audio.js`, `src/features.js`, `src/rhythm.js`, `src/style.css` | **Importados** sin cambios (`../../…`) | No necesito cambiarlos: transporte, análisis, detector de onsets y estilos base |
| `package.json`, `vite.config.js`, `public/` | **Sin tocar** | Mi `vite.config.js` y `scripts/build-wasm.mjs` los sustituyen solo para mi página |

## Archivos de mi carpeta

| Archivo | Qué es |
| --- | --- |
| `rust/src/lib.rs` | Mi kernel: `envelope`, `shape`, `tentacle_wave`, `glow`, con 17 tests |
| `scripts/build-wasm.mjs` | Compila el crate y copia el `.wasm` a `wasm/` (generado, no versionado) |
| `vite.config.js` | Proyecto Vite propio (root = esta carpeta) para dev y build |
| `main.js` | Punto de entrada: transporte, kernel, presets, universo, HUD, atajos |
| `the-eternal.js` | `createVisualizer`: GLB asíncrono, estrellas, luces, clip del autor, huesos, `dispose` |
| `presets.js` | Tabla de los 3 presets y driver música → canales (con mi kernel) |
| `the-eternal.css` | HUD de cabina con 3 estilos (Fighter, Holographic, None) y versión móvil |
| `test/*.test.mjs`, `test/wasm-boundary.mjs` | Tests en Node (criatura, rig, presets) y frontera Wasm |
| `playwright.config.js`, `test/e2e/the-eternal.spec.js` | e2e de mi página (copia adaptada de la config del host; el spec sigue el patrón de `instrument.spec.js`) |
| `assets/modelo3d.glb` | El modelo (1k, 8,9 MB), ver `CREDITS.md` |
| `CLAUDE.md` | Reglas de trabajo y **decisiones tomadas** (1–33) |
| `AI-USE.md` | Declaración de uso de IA |

## Mi kernel Rust en lenguaje llano

Mismo estilo que el kernel del profesor: `extern "C"`, solo `f32`, sin estado global ni dependencias; quien
llama pasa el valor anterior. NaN, ∞ o fuera de rango cuentan como silencio; las salidas siempre están acotadas.

| Función | Qué hace | Rango (Designed) | En qué se diferencia de las del profesor |
| --- | --- | --- | --- |
| `envelope(previous, input, delta, attack_s, release_s)` | Sigue al sonido con dos velocidades: sube rápido, baja despacio, en segundos | 0–1 | `smooth` tiene una sola velocidad |
| `shape(x, knee, gamma)` | Umbral + curva de potencia: el sonido suave mueve poco y el fuerte mucho | 0–1 | `aperture`, `core_scale`… son rectas |
| `tentacle_wave(phase, distance, amplitude)` | Ola que viaja del cuerpo a la punta; la punta se mueve más (`distance^1,5`) | ±0,6 rad | Es la única espacial: mezcla tiempo (fase) y posición |
| `glow(energy, knee, gamma)` | Brillo de ojos y Sun: nunca se apaga del todo | 0,2–2,5 | Como `radiance`, pero con curva y umbral |

## Correspondencias (Measured → Designed)

| Fuente | Tipo | Pasa por | Resultado visible |
| --- | --- | --- | --- |
| RMS (energía) | Measured | `envelope` + `shape` / `glow` | Pulsos de tamaño y brillo; brazos que se estiran; brillo de estrellas |
| Onset de graves (`rhythm.js` del host) | Computed (regla del host) | `envelope` | Palmada de los brazos de arriba; el universo se encoge y vuelve |
| BPM (`rhythm.js` del host) | Computed | fase integrada en `presets.js` | 1 aleteo de los tentáculos cada 2 golpes (`tentacle_wave`) |
| Agudos | Measured | `shape` | Las estrellas titilan |
| Silencio | — | todas | Reposo: la criatura "duerme" con el clip del autor lento |

Ningún "beat" se deduce de la energía de una banda: los golpes son los **onsets** que detecta la regla del host.
La música real llega baja, así que hay una **ganancia de entrada Designed** (energía ×4, agudos ×12) calibrada
con "Thais Theme" al 70 % de volumen; el analizador del host lee después del volumen.

## Presets de movimiento

Settings → Movement preset, en directo y con fundido (~0,4 s). Todos comparten el clip del autor lento, los
offsets de huesos y el aleteo de vuelo.

| Preset | Qué mueve |
| --- | --- |
| **Pulse** | Tamaño del cuerpo y del Sun y brillo de ojos con la energía |
| **Arms** | Palmada de los brazos de arriba en cada onset; los cuatro brazos se estiran con la energía |
| **Pulse + Arms** (por defecto) | Las dos cosas a la vez |

Cada frame el orden es fijo: **reposo → clip del autor → canales**, así que nada se acumula y la pose es
repetible tras pausa, seek o reinicio (que además reinician envolventes y fase).

## Accesibilidad, estados y modos

- Atajos del host intactos (Espacio, L, M, flechas, R, ?), más **Esc** (cierra panel) y **U** (universo).
- Estados visibles: cargando Rust/Wasm, cargando o error del modelo (la música sigue funcionando), WebGL no disponible o perdido.
- **Movimiento reducido**: canales al 15 %, clip casi parado y universo sin pulso ni titileo; la luz sigue al sonido.
- **Universe** (botón o U): estrellas quietas para fijarse solo en la criatura.
- HUD **Fighter** (por defecto), **Holographic** o **None**.

## Rendimiento

Medido con Chromium headless **sin GPU** (rasterizado por software): 25–28 FPS a 1280×720, 77–82 draw calls.
**No he medido con GPU real** ni el p95 del intervalo de frame. El **respaldo automático y forzable** (menos
estrellas, sin sombras, menor pixel ratio) **está pendiente** para la fase A3 (decisión 23); ya existe la opción
`starCount` en `createVisualizer`.

## Próximas fases

- **A2**: modo nave (cabina Wasp Interdictor, WASD + Space/Shift, disparos en los onsets, impactos y barra de vida).
- **A3**: rendimiento y respaldo, pulido; si da tiempo, apuntar a partes del cuerpo.

Créditos completos en `CREDITS.md`; uso de IA en `AI-USE.md`.
