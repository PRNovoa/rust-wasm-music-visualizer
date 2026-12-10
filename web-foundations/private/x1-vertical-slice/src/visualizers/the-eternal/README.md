# The Eternal — instrumento cinético (fases A1, A2 y A3)

Una criatura estilizada y articulada ("The Eternal") flota en un cosmos oscuro y **reacciona a la música
local**: late, da palmadas en los golpes de graves, estira los brazos con la energía y aletea los tentáculos
como si volara. La página entera es el espacio de la criatura; la interfaz es el HUD de una cabina.

**A2 — modo nave (tecla N):** te sientas en la cabina de una nave que vuela alrededor de la criatura (WASD,
Space/Shift) y **le dispara sola en cada golpe de graves**. Cada impacto la sacude, la enrojece y la hace crecer;
al perder toda la vida estalla en una **mega explosión** y entra en **furia** unos segundos, y después vuelve.

**A3 — contraataque:** durante la furia la nave deja de disparar y **la criatura te lanza sus propios planetas**,
uno en cada golpe de graves. Los esquivas volando; cada impacto quita medio corazón (tienes 3) y aturde la nave.
Sin corazones, **"Defeated"** (la música sigue) y "Try again". Además, la **calidad baja sola** si el equipo va lento.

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
cargo test --manifest-path src/visualizers/the-eternal/rust/Cargo.toml   # 25 tests del kernel
cargo clippy --manifest-path src/visualizers/the-eternal/rust/Cargo.toml --all-targets -- -D warnings
node src/visualizers/the-eternal/test/wasm-boundary.mjs                  # frontera Wasm (el binario real)
node --test 'src/visualizers/the-eternal/test/*.test.mjs'                # 162 tests: criatura, presets, nave, vuelo, disparos, combate, explosión, planetas, contraataque, calidad
npx playwright test --config src/visualizers/the-eternal/playwright.config.js  # 15 e2e en Chromium (puerto 4174)
npm test && npm run build                                                # suite y build del host (sin cambios)
```

| Exigencia del reto | Dónde se prueba |
| --- | --- |
| Mapeo (Rust nativo y frontera Wasm) | `rust/src/lib.rs` (tests) y `test/wasm-boundary.mjs` |
| Silencio → reposo | Rust (`*_silence_*`), `presets.test.mjs` y `the-eternal.test.mjs` ("silencio: los huesos…") |
| Entrada inválida o fallo | NaN/∞ en Rust y Wasm; GLB que devuelve 404 en `the-eternal.test.mjs` y en el e2e (mensaje legible, la música sigue) |
| Transporte (play, pausa, seek, reinicio) | `test/e2e/the-eternal.spec.js`: play (la criatura reacciona), pausa (vuelve al reposo), seek, R, atajos, presets, movimiento reducido |
| `dispose` doble y recursos liberados | `the-eternal.test.mjs`, `ship.test.mjs`, `weapons.test.mjs`, `explosion.test.mjs` (doble `dispose`, cargas tardías, recursos creados una sola vez) |
| Modo nave (A2) | `ship`, `flight`, `firing`, `weapons`, `combat`, `explosion` (`*.test.mjs`) y 6 e2e: entrar/salir, vuelo, mirar, disparos, combate, barra de vida |
| Contraataque y rendimiento (A3) | `planets`, `counterattack`, `quality` (`*.test.mjs`) y 2 e2e: derrota (foco, música sigue, reintentar) y calidad forzada |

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
| `ship.js` *(A2)* | La nave: cabina Wasp pegada a la nave, la cámara es la cabeza del piloto, mira en el cristal, palanca, cañones, luz y pantallas con vida/BPM |
| `flight.js` *(A2)* | Vuelo con inercia (muelle de Rust), límites, punto de mira = torso real, mirar con el ratón |
| `firing.js` *(A2)* | Cuándo y a qué se dispara: láser en cada onset, parte repetible, tope de 3 destellos/s, trazadoras |
| `weapons.js` *(A2)* | Rayos, trazadoras instanciadas y destello de impacto |
| `combat.js` *(A2)* | Vida (`health` de Rust), retroceso (`spring`), golpe de rojo, crecimiento ×2, furia y momento de la explosión |
| `explosion.js` *(A2)* | Mega explosión: chispas, onda, núcleo y sacudida, con límites de seguridad |
| `planets.js` *(A3)* | Separa los 7 planetas de la malla del cuerpo (sin moverlos) y los suelta o devuelve a su hueso |
| `counterattack.js` *(A3)* | Lanzamientos, choques, corazones, aturdimiento (tambaleo) y tiempo aguantado |
| `quality.js` *(A3)* | Respaldo de rendimiento: p95 del frame, niveles High/Medium/Low, Auto o forzado |
| `test/*.test.mjs`, `test/wasm-boundary.mjs` | Tests en Node (criatura, rig, presets) y frontera Wasm |
| `playwright.config.js`, `test/e2e/the-eternal.spec.js` | e2e de mi página (copia adaptada de la config del host; el spec sigue el patrón de `instrument.spec.js`) |
| `assets/modelo3d.glb` | El modelo (1k, 8,9 MB), ver `CREDITS.md` |
| `assets/spacefighter_cockpit_wasp_interdictor.glb` *(A2)* | La cabina (4,5 MB), ver `CREDITS.md` |
| `CLAUDE.md` | Reglas de trabajo y **decisiones tomadas** (1–69) |
| `AI-USE.md` | Declaración de uso de IA |

## Mi kernel Rust en lenguaje llano

Mismo estilo que el kernel del profesor: `extern "C"`, solo `f32`, sin estado global ni dependencias; quien
llama pasa el valor anterior. NaN, ∞ o fuera de rango cuentan como silencio; las salidas siempre están acotadas.

| Función | Qué hace | Rango (Designed) | En qué se diferencia de las del profesor |
| --- | --- | --- | --- |
| `envelope(previous, input, delta, attack_s, release_s)` | Sigue al sonido con dos velocidades: sube rápido, baja despacio, en segundos | 0–1 | `smooth` tiene una sola velocidad |
| `shape(x, knee, gamma)` | Umbral + curva de potencia: el sonido suave mueve poco y el fuerte mucho | 0–1 | `aperture`, `core_scale`… son rectas |
| `tentacle_wave(phase, distance, amplitude)` | Ola que viaja del cuerpo a la punta; la punta se mueve más (`distance^1,5`) | ±0,6 rad | Es la única espacial: mezcla tiempo (fase) y posición |
| `glow(energy, knee, gamma)` | Brillo de la criatura: nunca se apaga del todo | 0,2–2,5 | Como `radiance`, pero con curva y umbral |
| `spring_pos` / `spring_vel` *(A2)* | Muelle amortiguado con **solución exacta**: posición y velocidad tras `delta` s. Rebota (ζ < 1) o no (ζ ≥ 1) | finito, acotado | El profesor no tiene inercia; al ser exacto, 4 pasos de 0,25 s = 1 paso de 1 s y nunca gana energía |
| `health(previous, damage, delta, regen)` *(A2)* | Vida 0..1: el daño resta (uno negativo no cura) y se regenera en segundos | 0–1 | Estado explícito, igual que `smooth` |

Usos en A2: el muelle da la inercia de la nave, el regreso de la cabeza, el seguimiento del torso, el retroceso
de cada impacto (rebota) y las transiciones; `health` lleva la vida; `envelope` también el crecimiento ×2.

## Correspondencias (Measured → Designed)

| Fuente | Tipo | Pasa por | Resultado visible |
| --- | --- | --- | --- |
| RMS (energía) | Measured | `envelope` + `shape` / `glow` | Pulsos de tamaño y brillo; brazos que se estiran; brillo de estrellas |
| Onset de graves (`rhythm.js` del host) | Computed (regla del host) | `envelope` | Palmada de los brazos de arriba; el universo se encoge y vuelve |
| BPM (`rhythm.js` del host) | Computed | fase integrada en `presets.js` | 1 aleteo de los tentáculos cada 2 golpes (`tentacle_wave`) |
| Agudos | Measured | `shape` | Las estrellas titilan |
| Silencio | — | todas | Reposo: la criatura "duerme" con el clip del autor lento |
| Onset de graves *(A2, modo nave)* | Computed | — | Láser a una parte del cuerpo (repetible por el instante del onset) |
| Impactos *(A2)* | Designed (juego) | `health`, `spring_*`, `envelope` | Retroceso con rebote, rojo progresivo, crecimiento hasta ×2, explosión y furia a vida 0 |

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

## Modo nave (A2)

| Control | Qué hace |
| --- | --- |
| **N** o botón Ship | Entrar / salir de la nave (la cabina se descarga la primera vez) |
| **W/S**, **A/D**, **Space/Shift** | Acercarse/alejarse (5–14), rodear a la criatura, subir/bajar (−4…+6); inercia del muelle de Rust; la nave siempre apunta al torso |
| **Arrastrar** | Girar la cabeza dentro de la cabina (±70°/±40°); al soltar vuelve al frente |
| **P** | Play / pausa dentro de la nave (Space es "subir"; fuera de la nave Space vuelve a ser Play, como en el host) |

- Disparos solo con música y dentro de la nave: un láser por onset de graves (dos cañones con fogonazo) y trazadoras con la energía.
- Vida en el HUD (`<meter>` "Creature") y en las tres pantallas de la cabina (vida, BPM y estado del blanco).
- Vida 0 → mega explosión → 4 s de furia (roja, más grande y exagerada, el universo late el doble) → vida llena. Es eterna: nunca muere.
- Seek, R o salir de la nave reinician el combate.
- **Descartado tras probarlo:** la vista exterior de la nave (decisión 54).

### Seguridad (decisión 42)

- Como mucho **3 destellos por segundo**: por encima, el láser dispara sin destello. Nunca un destello a pantalla completa: el núcleo de la explosión y su onda tienen radio máximo y la cámara nunca queda dentro.
- **Movimiento reducido**: sin destellos ni sacudida de cámara, láser fino, balas lentas, el 25 % de las chispas, retroceso al 15 %.

## Contraataque de la furia (A3)

| Qué | Cómo (Designed) |
| --- | --- |
| Lanzamiento | En la furia, un planeta por **onset de graves**, hacia donde está la nave **en ese momento** (no persigue). Llega en 1,4 s (2,5 s con movimiento reducido) y crece ×3 para verlo venir |
| Trazadoras | Cada bala pequeña que llega roza a la criatura: −0,005 de vida (el láser, −0,06), sin retroceso |
| Defensa | Durante la furia la nave **no dispara**: solo te mueves para esquivar |
| Impacto | −½ corazón (3 en total). El planeta se deshace y reaparece en su órbita. 1,5 s sin más daño: el segundo de dos seguidos no afecta |
| Aturdimiento | 1,5 s: mandos al 40 %, la vista se tambalea (±0,12 rad, sin destello) y el borde de la pantalla se pone rojo. Con movimiento reducido, solo el borde |
| Derrota | `<dialog>` "Defeated" con el tiempo aguantado y las furias; la escena se congela y la **música sigue**. "Try again": 3 corazones y la criatura llena, sin mover la canción |

Los planetas son **del propio modelo**: 7 islas de triángulos dentro de la malla con skin `Object_168`, pegadas a
los huesos `Ring_1..5` y `Sun`. `planets.js` las convierte en mallas propias en el mismo sitio exacto (test con la
cabeza girada; en el navegador, desvío de 0,0016 y capturas antes/después idénticas).

## Accesibilidad, estados y modos

- Atajos del host intactos (Espacio, L, M, flechas, R, ?), más **Esc** (cierra panel), **U** (universo) y, en A2, **N**, **P**, **WASD**, **Space/Shift**. La única excepción es Space dentro de la nave (decisión 20).
- Estados visibles: cargando Rust/Wasm, cargando o error del modelo (la música sigue funcionando), WebGL no disponible o perdido.
- **Movimiento reducido**: canales al 15 %, clip casi parado y universo sin pulso ni titileo; la luz sigue al sonido.
- **Universe** (botón o U): estrellas quietas para fijarse solo en la criatura.
- HUD **Fighter** (por defecto), **Holographic** o **None**.
- **Corazones** accesibles (`role="img"`: "Hearts 2.5 of 3"). **Defeated** es un diálogo modal nativo: el foco va a Try again, Escape no lo cierra y las teclas del juego no actúan detrás. El borde rojo del aturdimiento es decorativo (`aria-hidden`).

## Rendimiento

**Respaldo automático y forzable (A3, `quality.js`):** se mide el **p95 del intervalo de frame** en ventanas de 3 s
(la primera es de calentamiento). En **Auto**, si pasa de 33,3 ms baja un nivel; nunca sube solo, para no oscilar.
**Settings → Quality** fuerza un nivel. El p95 se ve junto a los FPS. La escena no usa sombras.

| Nivel | Pixel ratio máx. | Estrellas y chispas | Trazadoras |
| --- | --- | --- | --- |
| High | 1,5 (como el host) | todas (1400 / 420) | sí |
| Medium | 1 | la mitad | sí |
| Low | 0,75 | un cuarto | no |

Las estrellas y las chispas se reducen con `InstancedMesh.count`: no se crea geometría nueva.

**Medido en Chromium headless sin GPU** (rasterizado por software, 1280×720): dentro de la nave, ~6 FPS y p95 de
50–67 ms; Auto baja de High a Low en ~10 s y allí sigue (p95 33–50 ms). Los e2e fijan High por eso.

**Medición con GPU real** (Quality en High, modo nave, 1 minuto con Thais, 1280×720):

| Equipo / navegador | GPU | FPS | p95 (ms) | ¿Auto bajó de nivel? |
| --- | --- | --- | --- | --- |
| *(pendiente de medir)* | | | | |

## Lo que encontré y corregí en A2 (para la defensa)

- **Materiales unlit:** los dos materiales de la criatura son `KHR_materials_unlit` (→ `MeshBasicMaterial`, sin emisivo ni luces). El brillo de A1 nunca se había visto con el modelo real; ahora actúa sobre su color.
- **Rig Rigify:** los pulgares cuelgan de la cadena ORG y no de la DEF; cada brazo gira junto a su gemelo con el mismo giro visto desde el padre.
- **Punto de mira:** el centro de la caja del modelo cae fuera del cuerpo visto desde la espalda; la nave apunta al torso (huesos).
- **Cabina:** mira a +Z (girada 180°), el metal sin mapa de entorno reflejaba negro, y la textura de los monitores está invertida en vertical.

## Lo que encontré y corregí en A3 (para la defensa)

- **Dónde están los planetas:** no son las 64 `Sphere.*` (polvo lejano) ni objetos sueltos, sino islas dentro de una malla con skin. Se separan con la misma cuenta del skin que usa three.js (`getVertexPosition`).
- **Planetas desplazados ~0,4:** se separaban con las matrices de la criatura sin recalcular (escalada pero sin actualizar). Un test lo reproduce; ahora se recalculan padres e hijos antes de medir.
- **El planeta tapaba la pantalla:** al acertar, atravesaba la cámara. Ahora se deshace al chocar.
- **Choques a 30 Hz:** se mira el tramo recorrido en el frame, no solo el punto; mismo resultado a 30 y a 144 Hz.

## Próximas fases

- **A3 hecha:** contraataque, corazones, aturdimiento, derrota y respaldo de rendimiento. **Falta:** la medición con GPU real (tabla de arriba).
- **No hecho (opcional de A3):** apuntar a partes del cuerpo.
- **Futuro, fuera de las fases:** traducción al español (decisión 16).

Créditos completos en `CREDITS.md`; uso de IA en `AI-USE.md`.
