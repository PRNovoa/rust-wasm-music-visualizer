# Campo de trigo — Villalpando

**Alejandro Blanco Rodríguez** · Front End II · UDIT · Reto «Hacer visible el sonido»

**Pruébalo en el navegador:** <https://alexxblaro16.github.io/rust-wasm-music-visualizer/> (la misma versión de esta carpeta, publicada en GitHub Pages desde mi fork).

Un campo de trigo de Tierra de Campos, en la carretera de Villamayor de Campos a Villalpando (Zamora), que **es el instrumento**. Los graves son el viento que dobla el trigo, el volumen manda olas que cruzan el campo y los agudos encienden las espigas o, de noche, hacen titilar las estrellas. El campo también se toca con la mano, se llaman los cuatro vientos de la zona y los golpes fuertes lo cruzan como ráfagas. Mientras tanto pasa un día de julio con el sol real sobre Villalpando, hasta la noche con luna llena, estrellas y las luces de los pueblos.

Cadena obligatoria:

`audio local o micrófono → Web Audio (AnalyserNode) → mi núcleo Rust/Wasm → valores acotados → campo-de-trigo.js → Three.js/WebGL2`

Todo mi trabajo vive en `src/visualizers/villalpando/`. **No cambio ningún archivo fuera de esta carpeta.** Es la app X1 completa (como `motor-en-corte`), construida sobre la plantilla Tidal Orrery, que se conserva como referencia en `src/visualizers/tidal-orrery.js` con sus pruebas.

## Cómo ejecutarlo

Desde esta carpeta, con Node 22.12+ y Rust con los targets `wasm32-unknown-unknown` y `wasm32-wasip1`:

```sh
npm ci
npm run dev          # compila el núcleo Rust a Wasm y abre la página
npm run build        # versión de producción en dist/
```

Diagnóstico de solo lectura: añade `?test` a la URL y llama a `orreryTest()` en la consola (hora, madurez, presión de la mano, cielo, palomas, modo, llamadas de dibujo, relojes…).

## Cómo probarlo

```sh
npm run test:rust                            # 15 pruebas del núcleo, compiladas a WASI y ejecutadas en Node
npm run test:unit                            # 33 pruebas: campo, cielo, palomas, instrumento, modos y la orrery
npm run test:browser                         # frontera Wasm con el binario real
PLAYWRIGHT_CHANNEL=msedge npm run test:e2e   # 11 pruebas en el navegador con WebGL de verdad
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
```

Las pruebas de Rust van compiladas a WASI (`scripts/wasi-runner.mjs`) porque el Control de aplicaciones de Windows bloquea el ejecutable nativo. Las del navegador necesitan una gráfica real: con el navegador de pruebas sin GPU se agota el tiempo, con Edge (`PLAYWRIGHT_CHANNEL=msedge`) pasan todas.

| Exigencia del reto | Dónde se prueba |
| --- | --- |
| Mapeo en Rust (nativo y en la frontera Wasm) | `rust/src/lib.rs` (15 pruebas) y `test/wasm-boundary.mjs` |
| Silencio → reposo | Rust (el campo vuelve al reposo en menos de 3 s; `grow` no avanza; `gust` da 0), `test/campo-de-trigo.test.mjs` |
| Entradas inválidas | NaN, ±∞ y ±100 en Rust y en Wasm; toques y ráfagas con valores rotos en `test/instrumento.test.mjs` |
| Independiente de los FPS | El muelle da lo mismo a 30 que a 144 Hz; una pausa larga cuenta como 0,1 s |
| Transporte (play, pausa, seek, bucle, silencio, reinicio) y atajos | `test/e2e/instrument.spec.js`, primera prueba |
| Ficheros inválidos, fallo al decodificar, Wasm ausente, pérdida de WebGL | `test/e2e/instrument.spec.js`, pruebas 2, 4 y 7 |
| Movimiento reducido y móvil | Prueba 3 (cámara quieta, teclas nativas, 390 px sin desbordes) |
| El campo es un instrumento | Prueba 10 (mano, vientos, palomas, siembra que no crece en silencio, día y noche) y prueba 11 (modos, rosa de los vientos, un panel cada vez) |
| `dispose` libera todo una sola vez | `test/campo-de-trigo.test.mjs` |

## Archivos de la carpeta

| Archivo | Qué es |
| --- | --- |
| `src/visualizers/campo-de-trigo.js` | `createVisualizer`: trigo instanciado doblado en el sombreador (viento, olas, mano, ráfagas, madurez y siega), carretera, señales, carteles, palomares, pueblos con ventanas e iglesias iluminadas de noche y cigüeñas, tráfico en los dos sentidos que sigue la hora (horas punta y madrugada) con faros y la furgoneta de Reblán y `dispose()` |
| `src/visualizers/cielo.js` | Sol con su recorrido real de julio, cielo físico (Preetham) con noche y hora azul, luna, estrellas, Vía Láctea y luces de los pueblos |
| `src/visualizers/palomas.js` | Bandada que sale de un palomar, da vueltas sobre el campo y vuelve |
| `src/main.js` | Une audio, Rust y escena: transporte, paneles, modos, mano, vientos, estaciones, «What moves what», hora, micrófono, atajos y diagnóstico |
| `src/presets.js` | Los cuatro modos del campo (datos puros, probados en Node) |
| `src/field-sounds.js` | Susurro del trigo, ráfagas y alas con ruido filtrado, fuera del analizador |
| `src/microphone.js` | Micrófono opcional, solo al analizador, nunca a los altavoces |
| `src/audio.js`, `src/features.js`, `src/rhythm.js` | Transporte, lecturas y detector de golpes de la plantilla (con la pista propia añadida) |
| `src/style.css` | La interfaz encima del campo: cartel, rosa de los vientos, barra, paneles y versión móvil |
| `rust/src/lib.rs` | Mi núcleo, con 15 pruebas |
| `scripts/make-field-track.py` | Sintetiza la pista «Tierra de Campos» |
| `docs/CONCEPTO.md` | Concepto, tabla característica → propiedad → percepción, flujo de datos y predicciones comprobadas |
| `docs/DECISIONES.md` | Las 26 decisiones del proyecto, con su porqué |
| `AI-USE.md` · `CREDITS.md` | Uso de IA y créditos |

## Mi núcleo Rust en lenguaje llano

Mismo estilo que el núcleo del profesor: `extern "C"`, solo `f32`, sin estado global ni dependencias; quien llama pasa el estado anterior. NaN, ∞ o valores fuera de rango cuentan como silencio, y todas las salidas están acotadas.

| Función | Qué hace | Rango (diseñado) |
| --- | --- | --- |
| `smooth(prev, x, dt, tiempo)` | Suaviza una lectura por segundos, no por fotogramas | 0–1 |
| `wind(graves, fuerza)` | Curva suave de los graves multiplicados por la fuerza del viento | 0–0,75 rad |
| `lean_velocity` · `lean_step` | Muelle amortiguado (rigidez 22, amortiguación 7): el trigo se dobla, rebota un poco y se para | ±0,9 rad |
| `ripple(rms)` | Altura de las olas que cruzan el campo | 0–0,18 rad |
| `sunlight(agudos)` | Brillo de las espigas y de las estrellas | 0,25–1,6 |
| `assembly_twist(medios)` | Vibración de la placa del cartel en sus abrazaderas | como mucho unos 3° |
| `grow(madurez, energía, dt)` | El trigo sembrado madura con la música; en silencio no avanza | 0–1 |
| `hand_pressure(prev, velocidad, dt)` | La mano aparta el trigo deprisa (0,05 s) y lo suelta despacio (0,6 s) | 0–1 |
| `gust(graves)` | Fuerza de la ráfaga de un golpe; 0 si casi no hay graves | 0 o 0,25–0,9 |

## La interfaz

La página entera es el campo, y encima va el mobiliario de la carretera: el título es un **cartel de entrada a un pueblo**, arriba a la derecha una **rosa de los vientos** marca hacia dónde sopla la música junto a la hora y las lecturas, y abajo una **barra** abre un panel cada vez (*Music*, *The field*, *The sky*, *Info*) con *Play* en el centro. Debajo de todo, siempre a la vista, el estado, la posición y los créditos.

### Modos del campo

En *The field → Mood of the field*, en directo y con la misma canción. Cada modo solo cambia mandos que el oyente también puede mover; si toca uno, pasa a «tu propia mezcla».

| Modo | Qué se nota |
| --- | --- |
| **Brisa de tarde** (por defecto) | Los graves doblan el trigo y los golpes fuertes lo cruzan |
| **Tormenta de verano** | Cierzo del norte, respuesta rápida, cada golpe lanza una ráfaga |
| **Siembra** | El campo está recién sembrado: una canción entera lo hace madurar de verde a dorado |
| **Calma** | Casi sin viento: la música se nota en la luz y en un vaivén suave |

## Accesibilidad y estados

- Todo con teclado: Espacio, L, M, flechas, R, V, F, 1–4 (vientos), P (palomas), H (mano), [ ] (una hora), T (el tiempo pasa), ? (ayuda) y Esc (cierra el panel o la ficha; el foco vuelve a donde estaba).
- Estados visibles: cargando Rust/Wasm, Wasm ausente (Play desactivado con un mensaje que dice qué hacer), WebGL no disponible o perdido (se pausa el audio y se recupera sin un grafo nuevo), fichero que no es audio o que no se puede decodificar.
- **Movimiento reducido** (también desde el sistema): trigo, ráfagas, palomas y paso del tiempo quietos; la luz sigue a la música.
- En el móvil, la barra pasa a dos filas y los paneles se abren como hojas desde abajo; probado en 390x844 y 844x390 sin nada que se salga por los lados.

## Rendimiento

Medido en mi portátil (Intel i7-13620H, RTX 4060 Laptop) con Edge: de 70 a 160 FPS según la vista y unas 70 llamadas de dibujo (las pruebas exigen menos de 150). No es una cifra para cualquier equipo: la prueba de tiempos de fotograma solo la registra.

Créditos completos en `CREDITS.md`; uso de IA en `AI-USE.md`; decisiones en `docs/DECISIONES.md`.
