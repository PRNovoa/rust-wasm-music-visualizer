# Auditoría final del proyecto (en curso)

Estado: **en curso**. Empezó el 10-12-2026 a la 01:00 sobre `f89c716`. Revisor de esta fase: Claude (autorrevisión; la revisión independiente de Codex y la conjunta quedan pendientes, programadas para las 02:32).

Registro de cobertura por archivo: [inventario de la auditoría en el archivo de desarrollo](https://github.com/PRNovoa/rust-wasm-music-visualizer/blob/0321a1e45add702c0457fe6fe5c41ddd3a4d2934/docs/evidence/final-audit-archivos.md).

## Hallazgos

| # | Gravedad | Archivo | Hallazgo | Resolución | Verificación |
|---|---|---|---|---|---|
| F1 | menor (documentación) | `rust/src/features.rs` | La banda de graves se documenta como 35–250 Hz; con bins de 21,5/23,4 Hz el primer bin leído es el 2 (43/47 Hz). Como el lóbulo principal de Blackman abarca ±3 bins, un fundamental de 35 Hz sigue entrando. | Documentado en `features.rs`; el comportamiento no cambia. La página de arquitectura se reescribe en Task 13 con el mismo dato. | hecho |
| F2 | menor (rendimiento) | `src/main.js` | La clave de redibujo en pausa se serializaba en cada fotograma también al reproducir (una cadena por fotograma sin uso). | Se construye solo en pausa; al reproducir se dibuja siempre y se vacía la clave. | pendiente (pruebas e2e de pausa sin dibujo) |
| F3 | menor (comentario) | `rust/src/signal.rs` | `signal_new` decía ser «la única asignación del núcleo»; el enjambre, el escaneo y la línea de tiempo también asignan (una vez, nunca por fotograma). | Comentario corregido. | hecho |
| F4 | menor (comentario) | `rust/src/onset.rs` | La justificación del margen decía que la ganancia está antes del analizador; desde 12c el analizador oye la grabación antes del volumen. | Comentarios corregidos (las constantes siguen siendo válidas). | hecho |
| F5 | menor (documentación) | `rust/src/lib.rs` | La lista de módulos omitía `swarm` y la de asignaciones omitía el escaneo y la línea de tiempo por canción. | Documentación corregida. | hecho |
| F6 | medido, sin cambio | `src/prescan.js` | El escaneo decodifica a 48 kHz; la reproducción usa la tasa del dispositivo (p. ej. 44,1 kHz). Las bandas se definen en Hz, pero la ventana de 2048 muestras dura 43 frente a 46 ms. | Medido en Thais completa, decodificada a 44,1 y 48 kHz, con el analizador fuera de línea (`tools/offline/rate-bands.mjs`, datos en [`final-audit-f6.json`](final-audit-f6.json)): los percentiles 10/50/98 de cada banda a 44,1 kHz quedan entre 0,986 y 1,028 veces los de 48 kHz (cocientes de los percentiles sin redondear). (La primera cifra de esta fila, 0,98–1,01 con graves p10 1,044, no se guardó y no se pudo reproducir; se sustituye por esta). Muy por debajo de la escala del mapeo: no hace falta escanear a la tasa del dispositivo. | hecho |
| F7 | corregido | `src/rhythm.js` | El rastreador JS de la plantilla parece parte de la app, pero solo lo usa la herramienta de evaluación. | Cabecera aclarada. | hecho |
| F8 | corregido | `index.html`, `README.md` | La nota del mapeo del diálogo y la frase de movimiento reducido no mencionaban el aliento, las plantas ni la corriente (12e/12f). | Texto actualizado al comportamiento medido. | hecho |
| F9 | corregido (Task 13) | `README.md` (raíz) | El README de la raíz describe la plantilla (Tidal Orrery): señal sintética por defecto, conmutador de movimiento reducido en la interfaz. Ninguna de las dos cosas existe ya. | Cabecera reescrita para Night Sanctuary, conservando el crédito de la plantilla y de su autor; corregidas la canción por defecto, los atajos y el movimiento reducido. | hecho |
| F10 | corregido | `public/models/titania-1k.glb` | Desde Task 12d no hay niveles: la app nunca carga el modelo de 1k, pero se publicaba (1 MB) y se seguía exportando. | Eliminado junto con su presupuesto en la prueba, su crédito y su exportación. | hecho |
| F11 | intencionado, documentado | `rust/src/signal.rs` (desde `9972a3d`) | Desde 12c los destellos por minuto bajan un 7–10 % (p. ej. 69 → 62 a 70 BPM), también sin escaneo. | Bisección entre `22e8e35` y `babea4e`: el cambio entra en `9972a3d` (gestos). Cada gesto libera un aliento en lugar de un destello: destellos + alientos = golpes detectados, exactamente (70/96/120 BPM: 62+7, 87+8, 111+8 = 69, 95, 119), con alientos separados al menos 8 s (`GESTURE_SPACING`). La detección no cambia (`onset-benchmark.json` idéntico). | hecho |
| F12 | defecto (herramienta de evidencia) | `tools/browser/av-sync.mjs` (desde `22e8e35`) | El guion no compilaba: un apóstrofo («kick's») dentro de una cadena entre comillas simples. La revisión del inventario lo marcó como revisado sin ejecutarlo; apareció al volver a medir. | Texto cambiado («the accent of the kick»). `node --check` sobre todos los `.js`/`.mjs` del repositorio: solo fallaba este. La medida de 12c se hizo antes de añadir esa línea; la nueva medida en la versión final está en `final-audit-avsync.json`. | hecho |
| F13 | defecto (herramientas de evidencia) | `tools/offline/{evaluate,audit-sync,float-sync}.mjs` | Encontrado por Codex. La ruta «en vivo» de las herramientas dejaba la relación de entrada en 1,0; la app sin escaneo llama a `useSong(null, null, 1)` y usa 0,7. | Las tres llaman ahora a `useSong` como `src/main.js`. Evidencia regenerada: detector 149/150 con 31 falsos (antes 150/150 con 33); falla un golpe flojo (N3). BeatTracker igual (149/150, 50). Coros: 0 en vivo (antes 1). Flotación, tempo, rejilla y compás sin cambios. Diapositivas, guía, `DEFENSA.md` y `JUSTIFICACION-TECNICA.md` actualizadas. El fallo queda como límite N3. | hecho |
| F14 | defecto (sincronía, anterior a la auditoría) | `rust/src/signal.rs` | Encontrado por Codex. Sin escaneo, un golpe en vivo se mostraba en el fotograma que lo detectaba, sin esperar a que se oyera: con 200 ms de latencia de salida, unos 160 ms antes que el sonido. Con la latencia habitual (unos 40 ms) la diferencia era de unos 2 ms. | Los golpes en vivo esperan en una cola fija (8 huecos, sin asignación) hasta la posición en que se oyen; un salto o un bucle la vacía, y una línea de tiempo nueva también. Prueba `a_live_strike_shows_when_it_is_heard_and_a_seek_drops_it`. | hecho |
| F15 | defecto (exportación) | `docs/presentation/exportar.mjs` | Encontrado por Codex. La reescritura de enlaces cambió también la hoja de estilo: el PDF de la guía salió sin estilo (5 páginas, fuentes de reserva, texto sobre el pie). | Solo se reescriben los enlaces `<a>`, y el guion se detiene si la hoja de estilo deja de ser local. PDF exportado de nuevo y revisado página a página. | hecho |
| F16 | defecto (sincronía, introducido por F14) | `rust/src/signal.rs` | Encontrado por Codex en la ronda 2. Tras una parada larga, un golpe en vivo retenido en la cola se mostraba tarde (latencia 0,5 s, sin fotogramas de 0,55 a 1,4 s: destello a 1,4 s); con escaneo ese golpe se descarta. | Antes de soltar, se descartan los golpes retenidos con más de LATE (0,1 s) de retraso, como los del escaneo. Prueba `a_held_live_strike_older_than_late_after_a_stall_is_dropped`. | hecho |
| F17 | defecto menor (Codex ronda 1, n.º 4) | `rust/src/signal.rs`, `cues.rs` | Un salto en pausa justo después de un ataque o de un gesto lo lanzaba en el único paso en pausa: quedaba congelado en su primer fotograma y gastaba el permiso de destello; contradecía «un salto los apaga». | Con línea de tiempo, el primer paso tras un reinicio solo coloca el cursor; el siguiente lanza lo que siga a menos de LATE. Una canción que empieza con un golpe lo muestra un fotograma después (16,7 ms). Prueba `a_paused_seek_just_after_an_attack_or_gesture_launches_nothing_until_it_plays`. | hecho |

## Revisión independiente de Codex, ronda 1 (2026-12-10, 02:32)

Codex revisó el commit `a8f7952` (todo lo hecho desde su última aprobación): veredicto **CHANGES REQUIRED**, con 3 hallazgos graves y 7 menores. Repitió compilación, fmt, clippy, las 220 pruebas de Rust, las 67 de JS, el ABI, `audit-sync`, `benchmark`, `float-sync` y `prescan`. No pudo abrir el navegador (su entorno no permite localhost), así que no repitió las pruebas de GPU ni la reproducción real.

| # | Gravedad (Codex) | Hallazgo | Comprobación de Claude | Resolución |
|---|---|---|---|---|
| 1 | grave | Las herramientas fuera de línea medían «en vivo» con otra calibración que la app | Confirmado: `useSong` no se llamaba; 149/150 con 31 falsos al corregirlo | F13: corregido y evidencia regenerada |
| 2 | grave | Sin escaneo, los golpes en vivo no esperan a la latencia de salida | Confirmado leyendo `signal.rs`: unos 160 ms antes con 200 ms de latencia | F14: cola de golpes, con prueba |
| 3 | grave | El PDF de la guía perdió su hoja de estilo | Confirmado: 5 páginas, fuentes de reserva | F15: corregido, con comprobación en el guion |
| 4 | menor | Un salto en pausa puede dejar congelado un acento recién lanzado | Discutido en la ronda 1; en la ronda 2 Codex midió que la foto no es la misma (aliento con edad 0 y radio 1,5 frente a 0,05 y 1,7 al pausar tocando) y que gasta el permiso de destello. Claude lo acepta | F17: corregido |
| 5 | menor | Registro de archivos incompleto (PDF, imágenes y fuentes agrupadas) y 14 recuentos de líneas viejos | Confirmado | Una fila por archivo, recuentos al día; comprobado contra `git ls-files` (ninguno falta) |
| 6 | menor | El control 12e de rendimiento guarda la procedencia de la versión final | Confirmado: `perf-baseline.mjs` firma su propia copia | Procedencia corregida a `cdb8273` con sus huellas; la herramienta lo declara |
| 7 | menor | N2 concluía más de lo que prueba la página WebGL2 vacía | De acuerdo | Texto de N2 y `DEFENSA.md` acotado; procedimiento del control guardado |
| 8 | menor | Filas que exageran lo revisado (`signal.js`, `wasm-abi.mjs`, guiones solo leídos por encima) | Confirmado | Guiones leídos enteros; ABI con nulos en todas las exportaciones; «sin reservas por fotograma» limitado al núcleo |
| 9 | menor | El control de ruido blanco empezaba de golpe | Confirmado (el resultado no cambia) | El ruido entra en 0,5 s |
| 10 | menor | F6 y las temperaturas sin datos guardados | Confirmado: la cifra de F6 no se pudo reproducir | F6 rehecho y guardado (`final-audit-f6.json`); temperaturas retiradas |

## Revisión conjunta, ronda 2 (Codex)

Codex revisó los arreglos de la ronda 1 y todo el proyecto: veredicto **CHANGES REQUIRED** por un hallazgo grave (F16) y cinco menores. Confirmó F13 al repetirlo, F14 en el caso normal (540 fotogramas idénticos con desfase ≤ 0 frente al núcleo anterior; 144 lanzamientos retrasados que respetan los dos relojes del tope) y F15 en el código; estuvo de acuerdo con F1–F12 y con N1–N3.

| Punto | Posición de Codex | Resolución |
|---|---|---|
| F14 retiene golpes viejos tras una parada | grave | F16 |
| Salto en pausa (ronda 1, n.º 4) | mantiene el defecto, con medida | Claude lo acepta: F17 |
| N3: ¿cambiar el detector? | mantenerlo: un fallo entre 150 no justifica relajar la guarda contra el temblor de la cola de un bombo (`onset.rs`) ni volver a validar todo | De acuerdo: se mantiene la regla y el permiso con nombre |
| PDF con cifras antiguas | menor | Exportados de nuevo tras los arreglos y revisados página a página |
| F6 redondeaba antes de dividir | menor | Se divide antes; el rango correcto es 0,986–1,028 |
| Texto del control WebGL2 y binario medido | menor | Texto acotado (un fotograma de 33,3 ms); las tandas de rendimiento se marcan como anteriores a F14 y se repiten con el núcleo final (sección 3.2) |
| Recuentos de líneas y de pruebas | detalle | Recuentos al día; 223 pruebas de Rust |

## Revisión de los arreglos, ronda 3 (Codex)

Veredicto **APPROVE**, sin hallazgos nuevos. Codex confirmó, repitiendo las pruebas:

- **F16:** su reproducción de la parada ya no destella, ni en vivo ni con escaneo. Si se quita el arreglo, la prueba falla.
- **F17:**
  - Un salto en pausa a 10,05 s deja el aliento, el destello y los golpes a 0.
  - El paso que solo coloca el cursor no toca el permiso de destello ni el reloj de gestos.
  - Una línea de tiempo nueva a mitad de canción lanza el ataque vigente en el paso siguiente.
- **En vivo no hay un defecto equivalente:** en pausa o durante un salto, `AudioTransport.read()` pone la onda a cero y la puerta de silencio ignora el espectro viejo. Se comprobó en 6 casos, con latencias de 0, 0,2 y 0,5 s.
- **F6:** al regenerarse da 0,986–1,028.
- **Recuentos:**
  - 223 pruebas de Rust.
  - Los dos PDF coinciden con sus fuentes en las 24 páginas.
  - Las tres herramientas offline dan, byte a byte, la evidencia regenerada.
  - El Wasm compilado de nuevo coincide con el servido: sha256 `03eabf86…`.

## Requisitos del enunciado (`.agent-context/TASK.md`)

Cada punto obligatorio, con dónde se cumple y cómo se comprueba. «Pendiente del autor» marca lo que solo puede aportar el estudiante; no se ha redactado en su nombre.

| Requisito | Dónde | Comprobación |
|---|---|---|
| 1. `createVisualizer({ scene, THREE, features, options })` con composición espacial y oclusión por profundidad | `src/visualizers/night-sanctuary.js:29` | `test/visualizer.test.mjs`; e2e `@gpu` de carga y lectura de píxeles |
| 2. Rust compilado a Wasm: transformación acotada, con estado; normal, silencio y saltos | `rust/src/signal.rs` (`Signal::advance`), `onset.rs`, `tempo.rs` | 223 pruebas de Rust; `test/wasm-abi.mjs` (57 exportaciones, NaN, repetición, invariancia de fotogramas); «silence decays everything to rest» |
| 3. Métricas normalizadas (RMS, graves, agudos); «beat» solo con regla de ataques validada | `src/audio.js` (`transport.read()`), `rust/src/features.rs`, `onset.rs` | `final-audit-sync.json` (tonos, niveles, controles negativos), `onset-benchmark.json` (149/150) |
| 4. Three.js/WebGL2: escena, cámara, materiales, profundidad | `src/render.js`, `src/camera.js`, `night-sanctuary.js` | e2e `@gpu` (60/60) |
| 5. Play/pausa, seek, ganancia, bucle, reinicio, teclado, movimiento reducido, estados y errores legibles | `src/controls.js`, `src/main.js` | e2e: «fresh load … volume, mute, seek, loop and all shortcuts», «file replacement, invalid files, decode failure … recover», «the camera can be moved from the keyboard», las de movimiento reducido |
| 6. Pruebas repetibles: mapeo, silencio, entrada inválida, interacción principal | `test/`, `rust/src/*` | JS 67, Rust 223, e2e 60 (ver 3.1 y 3.2) |
| 7. Declaración conceptual, tabla característica → propiedad → percepción, créditos, defensa de dos minutos, `AI-USE.md` | `docs/CONCEPTO.md`, `public/models/CREDITS.md`, `docs/DEFENSA.md`, `AI-USE.md` | Revisados contra el código en esta auditoría; DEFENSA P6 y las partes de autoría de `AI-USE.md`: **pendiente del autor** |
| A1: boceto conceptual | [Evolución del concepto](../CONCEPTO.md#evidencia-de-a1) | El boceto original evolucionó hasta el diagrama de flujo de datos. El archivo original ya no se conserva. |
| A1: predicción comprobada en el navegador | — | **Pendiente de documentar por el autor** |
| A1: diagrama de flujo de datos | `public/architecture.html` («See how it works») | Revisado contra el código |
| A2: dos controles significativos, determinismo en pausa/seek/reinicio, adaptable, movimiento reducido | `controls.js`, `signal.rs` | «the same inputs replay the same scene», «pause_seek_and_loop_never_replay_attacks», «every control stays reachable … narrow, landscape and large-text», F17 |
| A2: justificación comparando dos enfoques | `docs/JUSTIFICACION-TECNICA.md` (detector Rust frente a BeatTracker; niebla por capas frente a volumétrica) | Cifras repetidas en esta auditoría |
| A3: consola limpia | e2e (`page.on('console')` sin errores) | 60/60 |
| A3: liberación de recursos | `dispose()` en render, visualizador, enjambre, audio | «dispose twice frees each … once», «model decoding releases its workers» |
| A3: recuperación ante errores | `main.js` (`webglcontextlost`, fallo de modelo, escaneo fallido → seguimiento en vivo) | «a failed song scan falls back to live tracking», «model load failure rejects ready» |
| A3: capturas | `docs/evidence/capturas/` | Revisadas (12f) |
| A3: defensa individual | `docs/DEFENSA.md`, `docs/presentation/` | La defensa la hace el autor |

**Reproducción real.** La sincronía y el rendimiento se midieron reproduciendo de verdad en Chromium con GPU (`av-sync.mjs`, `perf-baseline.mjs`, e2e), y las capturas de la 12f son de la reproducción de Thais. Ninguno de los agentes puede escuchar: el juicio de que la escena sigue bien la música al oído queda para el autor en el ensayo (lista de la guía).

## 3.1 Frecuencia, tempo y sincronía (medido)

Núcleo compilado del árbol de trabajo actual, analizador fuera de línea equivalente al `AnalyserNode` (`tools/offline/analyser.mjs`: Blackman α 0,16, |X|/N en dB, suavizado 0, 60 fotogramas/s), ajustes de la app. Datos completos en [`final-audit-sync.json`](final-audit-sync.json) (`tools/offline/audit-sync.mjs`).

**Bandas.** Tonos puros a −12 dBFS, a 44,1 y 48 kHz: de 30 a 200 Hz caen en graves (30 Hz entra por el lóbulo de la ventana, véase F1); 240 Hz se reparte entre graves y medios; de 260 a 1900 Hz, medios; de 2100 a 9500 Hz, agudos; 10,5 y 15 kHz no mueven ninguna banda. Igual a las dos tasas.

**Golpes y nivel de grabación.** Bombos cada 0,5 s con charles a contratiempo (37 golpes), de 0 a −30 dB: 37/37 detectados, 0 falsos, en las dos rutas. Desfase mediano: en vivo +16,7 ms (un fotograma; +33,3 ms a −30 dB), con el escaneo 0 ms (+16,7 ms a −30 dB). El escaneo cancela el nivel de grabación, como se diseñó.

**Controles negativos.** Silencio, ruido blanco constante, seno de 55 Hz sostenido e hi-hats solos: 0 ataques y 0 destellos en las dos rutas. Pads de graves y coro: 0 en las dos rutas (con la calibración de la app, F13). El ruido blanco entra en 0,5 s, como el seno: un comienzo brusco sería un ataque.

**Regresión frente a la evidencia publicada.** Con la calibración de la app (F13), `benchmark.mjs` da 149 aciertos, 1 fallo y 31 falsos; `onset-benchmark.json` se regeneró con ella. `float-sync.mjs` y `prescan.mjs` reproducen tempo, rejilla, fase y compás de `float-sync.json` y `12c-timeline.json` (error de tempo 0–0,02 %, compás 1–7 ms en las canciones de tempo fijo). Solo cambian dos cosas: la línea de tiempo pesa más, porque 12f añadió la curva de sonoridad, y hay algo menos de destellos (véase F11).

**Sincronía en el renderizador real, versión final.** `av-sync.mjs` (corregido, F12) sobre la vista previa de producción de este árbol, Chromium sin ventana en la RTX 2060, 1920 × 1080: 24 de 24 golpes, el fotograma que decide el acento llega con mediana de 22,6 ms (mín. 2,3, máx. 37,7) tras el golpe; el analizador en vivo, 22,4 ms; intervalo de fotograma 16,7 ms; 0 paradas. Medido de nuevo tras F14, con el mismo resultado que antes de ese cambio (22,6 ms). En 12c fue 20,9 ms: la diferencia cabe en un fotograma. Latencia de salida estimada por el navegador: 32 ms en esta pasada (40 ms en la anterior) (no se mide la acústica). Datos: [`final-audit-avsync.json`](final-audit-avsync.json).

**N3: un bombo flojo sobre un bajo sostenido.** En la escena «sección fuerte y luego −20 dB», el bombo de 13,5 s se pierde en vivo y también con el escaneo. Bajo él suena un dron de nivel parecido (graves 0,0097) y su ataque se reparte en tres fotogramas (0,013 → 0,020 → 0,027): ninguno supera al anterior por 1,3 × + 0,004, que es lo que pide la regla para no disparar dos veces dentro de un mismo golpe. Los de 12,5 y 14,5 s caen de otra forma en la rejilla de fotogramas y sí se detectan. Antes no se veía porque las herramientas medían con otra calibración (F13). Se documenta como permiso con nombre en `synth.mjs`; cambiar la regla (por ejemplo, guardar la referencia anterior a la subida durante un ataque corto) se lleva a la revisión conjunta, porque toca un detector validado.

**Límites conocidos.** Una sola rejilla por canción: en el cambio de tempo 120→96 BPM la rejilla es la del tempo principal (compás desplazado 507 ms) y el seguimiento en vivo toma el control en el 35 % restante (`gridShare` 0,65), como documenta `prescan.rs`. Un bajo pulsado parece un bombo en una sola banda de graves (31 falsos en la canción completa, ya documentado).

## 3.2 Rendimiento de la versión final (medido)

`perf-baseline.mjs` sobre la vista previa de producción de este árbol, Chromium sin ventana, 1920 × 1080, 3 × 60 s por canción. Datos: [`final-audit-perf.json`](final-audit-perf.json). Tabla: tandas antes de F14 (núcleo `21a734…`).

| GPU | Canción | FPS medios | p50 / p95 (ms) | Fotogramas > 20 ms (por pasada) | Escena visible (s) |
|---|---|---|---|---|---|
| RTX 2060 | fixture | 60 | 16,7 / 16,7–16,8 | 0 | 4,1 |
| RTX 2060 | Thais | 60 | 16,7 / 16,7–16,8 | 0 | 3,8 (escaneo 3,6) |
| Intel UHD | fixture | 24,3–24,8 | 16,7 / 400–417 | 84–86 | 6,8 |
| Intel UHD | Thais | 24,1–24,7 | 16,7 / 400 | 85–86 | 6,0 |

**Repetido con el núcleo final** (`03eabf86…`, tras la ronda 3; `rtx2060Final` e `intelUhdFinal`): RTX 2060, 60 FPS, p95 16,7 ms y 0 fotogramas > 20 ms con las dos canciones; Intel UHD, 24,1–25,4 FPS, p95 383–417 ms y 84–87 fotogramas > 20 ms por pasada. Los mismos valores que antes: F14–F17 no cambian el rendimiento.

**N2: en la Intel UHD integrada la escena va a tirones.** No es una regresión: una compilación de producción de la 12e (`cdb8273`) da lo mismo en la misma prueba (22,9–23,7 FPS, 28 pausas en 20 s). Una página WebGL2 vacía con los mismos parámetros (1920 × 1080, borra el lienzo en cada fotograma, 15 s) va a 60 FPS sin pausas: las pausas dependen de la carga de esta escena, aunque eso no descarta que el navegador, ANGLE o el controlador las provoquen con esa carga. Lo medido: la mayoría de los fotogramas salen a tiempo y, más o menos cada 0,7 s, uno tarda 0,4–0,5 s. A 1400 × 860 (el tamaño de las filas Intel de la tarea 12) mejora a 38 FPS, pero siguen las pausas (hasta 283 ms). La política aprobada mide en el equipo capaz (RTX 2060), donde se cumple con margen; en la Intel no hay escena «baja» desde la 12d, por decisión de diseño. Corregirlo (por ejemplo, bajar la resolución de dibujo en GPU lentas) cambiaría esa decisión: queda para la revisión conjunta y para el usuario. Las diapositivas y `DEFENSA.md` lo dicen así, sin la cifra de 44–48 FPS de la tarea 12 (era la escena baja, ya eliminada).
