# Auditoría final del proyecto (en curso)

Estado: **en curso**. Empezó el 10-12-2026 a la 01:00 sobre `f89c716`. Revisor de esta fase: Claude (autorrevisión; la revisión independiente de Codex y la conjunta quedan pendientes, programadas para las 02:32).

Registro de cobertura por archivo: [`final-audit-archivos.md`](final-audit-archivos.md).

## Hallazgos

| # | Gravedad | Archivo | Hallazgo | Resolución | Verificación |
|---|---|---|---|---|---|
| F1 | menor (documentación) | `rust/src/features.rs` | La banda de graves se documenta como 35–250 Hz; con bins de 21,5/23,4 Hz el primer bin leído es el 2 (43/47 Hz). Como el lóbulo principal de Blackman abarca ±3 bins, un fundamental de 35 Hz sigue entrando. | Documentado en `features.rs`; el comportamiento no cambia. La página de arquitectura se reescribe en Task 13 con el mismo dato. | hecho |
| F2 | menor (rendimiento) | `src/main.js` | La clave de redibujo en pausa se serializaba en cada fotograma también al reproducir (una cadena por fotograma sin uso). | Se construye solo en pausa; al reproducir se dibuja siempre y se vacía la clave. | pendiente (pruebas e2e de pausa sin dibujo) |
| F3 | menor (comentario) | `rust/src/signal.rs` | `signal_new` decía ser «la única asignación del núcleo»; el enjambre, el escaneo y la línea de tiempo también asignan (una vez, nunca por fotograma). | Comentario corregido. | hecho |
| F4 | menor (comentario) | `rust/src/onset.rs` | La justificación del margen decía que la ganancia está antes del analizador; desde 12c el analizador oye la grabación antes del volumen. | Comentarios corregidos (las constantes siguen siendo válidas). | hecho |
| F5 | menor (documentación) | `rust/src/lib.rs` | La lista de módulos omitía `swarm` y la de asignaciones omitía el escaneo y la línea de tiempo por canción. | Documentación corregida. | hecho |
| F6 | medido, sin cambio | `src/prescan.js` | El escaneo decodifica a 48 kHz; la reproducción usa la tasa del dispositivo (p. ej. 44,1 kHz). Las bandas se definen en Hz, pero la ventana de 2048 muestras dura 43 frente a 46 ms. | Medido en los primeros 120 s de Thais decodificados a 44,1 y 48 kHz, con el analizador fuera de línea: los percentiles 10/50/98 de cada banda a 44,1 kHz quedan entre 0,98 y 1,01 veces los de 48 kHz (graves p10: 1,044). Muy por debajo de la escala del mapeo: no hace falta escanear a la tasa del dispositivo. | hecho |
| F7 | corregido | `src/rhythm.js` | El rastreador JS de la plantilla parece parte de la app, pero solo lo usa la herramienta de evaluación. | Cabecera aclarada. | hecho |
| F8 | corregido | `index.html`, `README.md` | La nota del mapeo del diálogo y la frase de movimiento reducido no mencionaban el aliento, las plantas ni la corriente (12e/12f). | Texto actualizado al comportamiento medido. | hecho |
| F9 | corregido (Task 13) | `README.md` (raíz) | El README de la raíz describe la plantilla (Tidal Orrery): señal sintética por defecto, conmutador de movimiento reducido en la interfaz. Ninguna de las dos cosas existe ya. | Cabecera reescrita para Night Sanctuary, conservando el crédito de la plantilla y de su autor; corregidas la canción por defecto, los atajos y el movimiento reducido. | hecho |
| F10 | corregido | `public/models/titania-1k.glb` | Desde Task 12d no hay niveles: la app nunca carga el modelo de 1k, pero se publicaba (1 MB) y se seguía exportando. | Eliminado junto con su presupuesto en la prueba, su crédito y su exportación. | hecho |
| F11 | intencionado, documentado | `rust/src/signal.rs` (desde `9972a3d`) | Desde 12c los destellos por minuto bajan un 7–10 % (p. ej. 69 → 62 a 70 BPM), también sin escaneo. | Bisección entre `22e8e35` y `babea4e`: el cambio entra en `9972a3d` (gestos). Cada gesto libera un aliento en lugar de un destello: destellos + alientos = golpes detectados, exactamente (70/96/120 BPM: 62+7, 87+8, 111+8 = 69, 95, 119), con alientos separados al menos 8 s (`GESTURE_SPACING`). La detección no cambia (`onset-benchmark.json` idéntico). | hecho |
| F12 | defecto (herramienta de evidencia) | `tools/browser/av-sync.mjs` (desde `22e8e35`) | El guion no compilaba: un apóstrofo («kick's») dentro de una cadena entre comillas simples. La revisión del inventario lo marcó como revisado sin ejecutarlo; apareció al volver a medir. | Texto cambiado («the accent of the kick»). `node --check` sobre todos los `.js`/`.mjs` del repositorio: solo fallaba este. La medida de 12c se hizo antes de añadir esa línea; la nueva medida en la versión final está en `final-audit-avsync.json`. | hecho |

## 3.1 Frecuencia, tempo y sincronía (medido)

Núcleo compilado del árbol de trabajo actual, analizador fuera de línea equivalente al `AnalyserNode` (`tools/offline/analyser.mjs`: Blackman α 0,16, |X|/N en dB, suavizado 0, 60 fotogramas/s), ajustes de la app. Datos completos en [`final-audit-sync.json`](final-audit-sync.json) (`tools/offline/audit-sync.mjs`).

**Bandas.** Tonos puros a −12 dBFS, a 44,1 y 48 kHz: de 30 a 200 Hz caen en graves (30 Hz entra por el lóbulo de la ventana, véase F1); 240 Hz se reparte entre graves y medios; de 260 a 1900 Hz, medios; de 2100 a 9500 Hz, agudos; 10,5 y 15 kHz no mueven ninguna banda. Igual a las dos tasas.

**Golpes y nivel de grabación.** Bombos cada 0,5 s con charles a contratiempo (37 golpes), de 0 a −30 dB: 37/37 detectados, 0 falsos, en las dos rutas. Desfase mediano: en vivo +16,7 ms (un fotograma; +33,3 ms a −30 dB), con el escaneo 0 ms (+16,7 ms a −30 dB). El escaneo cancela el nivel de grabación, como se diseñó.

**Controles negativos.** Silencio, ruido blanco constante, seno de 55 Hz sostenido e hi-hats solos: 0 ataques y 0 destellos en las dos rutas. Pads de graves y coro: 1 ataque en vivo cuando el pad entra desde el silencio total (el caso conocido y permitido de `onset-benchmark.json`) y 0 con el escaneo.

**Regresión frente a la evidencia publicada.** `benchmark.mjs` reproduce `onset-benchmark.json` sin una sola diferencia (detector: 150 aciertos, 0 fallos). `float-sync.mjs` y `prescan.mjs` reproducen tempo, rejilla, fase y compás de `float-sync.json` y `12c-timeline.json` (error de tempo 0–0,02 %, compás 1–7 ms en las canciones de tempo fijo). Solo cambian dos cosas: la línea de tiempo pesa más, porque 12f añadió la curva de sonoridad, y hay algo menos de destellos (véase F11).

**Sincronía en el renderizador real, versión final.** `av-sync.mjs` (corregido, F12) sobre la vista previa de producción de este árbol, Chromium sin ventana en la RTX 2060, 1920 × 1080: 24 de 24 golpes, el fotograma que decide el acento llega con mediana de 22,6 ms (mín. 2,3, máx. 38,6) tras el golpe; el analizador en vivo, 19,6 ms; intervalo de fotograma 16,7 ms; 0 paradas. En 12c fue 20,9 ms: la diferencia cabe en un fotograma. Latencia de salida estimada por el navegador: 40 ms (no se mide la acústica). Datos: [`final-audit-avsync.json`](final-audit-avsync.json).

**Límites conocidos.** Una sola rejilla por canción: en el cambio de tempo 120→96 BPM la rejilla es la del tempo principal (compás desplazado 507 ms) y el seguimiento en vivo toma el control en el 35 % restante (`gridShare` 0,65), como documenta `prescan.rs`. Un bajo pulsado parece un bombo en una sola banda de graves (31 falsos en la canción completa, ya documentado).

## 3.2 Rendimiento de la versión final (medido)

`perf-baseline.mjs` sobre la vista previa de producción de este árbol, Chromium sin ventana, 1920 × 1080, 3 × 60 s por canción. Datos: [`final-audit-perf.json`](final-audit-perf.json).

| GPU | Canción | FPS medios | p50 / p95 (ms) | Fotogramas > 20 ms (por pasada) | Escena visible (s) |
|---|---|---|---|---|---|
| RTX 2060 | fixture | 60 | 16,7 / 16,7–16,8 | 0 | 4,1 |
| RTX 2060 | Thais | 60 | 16,7 / 16,7–16,8 | 0 | 3,8 (escaneo 3,6) |
| Intel UHD | fixture | 24,3–24,8 | 16,7 / 400–417 | 84–86 | 6,8 |
| Intel UHD | Thais | 24,1–24,7 | 16,7 / 400 | 85–86 | 6,0 |

**N2: en la Intel UHD integrada la escena va a tirones.** No es una regresión: la 12e (`cdb8273`) da lo mismo en la misma prueba (22,9–23,7 FPS, 28 pausas en 20 s), y una página WebGL2 vacía con los mismos parámetros va a 60 FPS sin pausas, así que no es el navegador ni el controlador. Es la carga de la escena: la mayoría de los fotogramas salen a tiempo y, más o menos cada 0,7 s, uno tarda 0,4–0,5 s. A 1400 × 860 (el tamaño de las filas Intel de la tarea 12) mejora a 38 FPS, pero siguen las pausas (hasta 283 ms). A 72–91 °C, sin relación clara con la temperatura. La política aprobada mide en el equipo capaz (RTX 2060), donde se cumple con margen; en la Intel no hay escena «baja» desde la 12d, por decisión de diseño. Corregirlo (por ejemplo, bajar la resolución de dibujo en GPU lentas) cambiaría esa decisión: queda para la revisión conjunta y para el usuario. Las diapositivas y `DEFENSA.md` lo dicen así, sin la cifra de 44–48 FPS de la tarea 12 (era la escena baja, ya eliminada).
