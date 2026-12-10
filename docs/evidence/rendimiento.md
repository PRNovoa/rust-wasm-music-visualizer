# Rendimiento: tiempos de fotograma y carga

Medidas en un portátil con dos GPU (Intel UHD Graphics integrada y NVIDIA RTX 2060). Son medidas locales de esta máquina, no una promesa de rendimiento en cualquier equipo.

## Método

- Servidor de desarrollo (`npm run dev -- --host 127.0.0.1`), Chromium de Playwright con ventana visible (GPU real, no renderizado por software), ventana de 1400 × 860 px y audio silenciado con `--mute-audio` (el análisis de Web Audio sigue funcionando).
- Se carga «We All Lift Together» (copia local, no distribuida), se salta al minuto 1:00 y se registran durante 60 s los intervalos entre `requestAnimationFrame`.
- Se anotan la mediana (p50) y el percentil 95 (p95) del intervalo, los FPS medios, el tiempo hasta que los modelos están listos y los bytes de cada modelo (`encodedBodySize` de la Resource Timing API).
- La calidad la decide Rust (`rust/src/quality.rs`): tras 5 s de reproducción, si el p95 supera 40 ms pasa a calidad baja y no vuelve a subir sola. El umbral actual tolera un fotograma tardío en la pantalla de 144 Hz; las medidas originales de abajo usaban 33,3 ms.

## Resultados

| GPU | Calidad final | FPS medios | p50 | p95 | Máx. | Llamadas de dibujo | Carga hasta modelos listos |
|---|---|---|---|---|---|---|---|
| Intel UHD Graphics (CML GT2), antes de la tarea 12 | alta (bloom + SMAA) | 41,0 | 27,7 ms | 27,8 ms | 34,7 ms | 54 | 1,75 s |
| Intel UHD Graphics (CML GT2), tarea 12 (3 pasadas) | baja | 44,0–48,4 | 20,9 ms | 34,7 ms | 41,8–48,6 ms | 42 | 1,69 s |
| NVIDIA RTX 2060 | alta (bloom + SMAA) | 60,00 | 16,7 ms | 16,7 ms | 16,8 ms | 58–59 | 1,421 s |

Las filas Intel usan el método de arriba (ventana visible de 1400 × 860 px). La RTX se midió en Chromium sin ventana, con canvas de 1920 × 1080 px y las barras cinematográficas; Chromium sin ventana limita `requestAnimationFrame` a unos 60 Hz, así que la fila confirma 60 FPS sostenidos, no el máximo de la GPU. Son métodos distintos; no es una comparación directa entre GPU. Datos y huellas SHA-256 del código medido de la RTX: [`rtx2060.json`](rtx2060.json).

Modelos descargados: `forest.glb` 7 739 992 B (7,7 MB) y `titania-2k.glb` 2 701 684 B (2,7 MB); en total 10,4 MB, dentro del presupuesto de 22 MB.

## Decisión de diseño que salió de la medición

La primera versión hacía que todo el bosque recibiera la sombra de la luna. En la Intel UHD eso bajaba el p95 por encima de 33,3 ms y Rust pasaba a calidad baja (39 FPS incluso en baja). Sin sombras, la misma escena se mantenía en alta (44 FPS, p95 27,8 ms). Ahora solo reciben sombra el suelo, la roca y los árboles principales; los árboles instanciados (la mayoría de los triángulos) no. Con eso la Intel se queda en calidad alta.

## Tarea 12 (pase cinematográfico): qué cambió en el rendimiento

La pantalla del portátil va a 144 Hz, así que los intervalos de fotograma saltan en pasos de 6,94 ms (27,8 ms = 4 refrescos, 34,7 ms = 5, 41,6 ms = 6). Para separar el coste de dibujo de ese redondeo se midió también el tiempo GPU real de cada fotograma con `EXT_disjoint_timer_query_webgl2`.

- **La luz del rayo era el coste principal.** Una `PointLight` propia entra en el shader de cada material del bosque aunque esté a 0. Se quitó: el rayo ahora sube la luz hemisférica que ya había. Con eso el nivel alto cuesta 23,9 ms de GPU por fotograma, frente a 23,7 ms antes de la tarea 12. Ocultar la niebla, la bruma, el haz de luna o las luciérnagas cambia menos de 1 ms.
- **El nivel bajo era más lento que el alto** (28,2 frente a 24,3 ms de GPU): dibujaba en un canvas con MSAA 4×. El canvas ya no usa MSAA; el nivel alto conserva SMAA.
- **Umbral de calidad.** En la Intel el nivel alto va a unos 40 FPS, pero 1 de cada 10 fotogramas llega un refresco tarde (34,7 ms) y eso superaba el p95 de 33,3 ms. Rust ahora baja de calidad solo si el p95 supera 40 ms (por debajo de 25 FPS en el peor 5 %).
- **Pausa al bajar de calidad.** El nivel alto dibujaba en una textura con `OutputPass` y el bajo directamente en el canvas; Three.js recompilaba los shaders de la escena al cambiar de destino (30 → 46 programas, una pausa de 1169 ms). Ahora los dos niveles usan `RenderPass` + `OutputPass` (el bajo sin bloom ni SMAA) y reutilizan los programas ya compilados: el fotograma más largo tras el cambio bajó a 5,8 ms. Una prueba de navegador cuenta las llamadas a `linkProgram` durante una bajada automática.
- **Resultado en la Intel.** En las tres pasadas de 60 s Rust acabó en calidad baja, con 44–48 FPS y sin pausas (máximo 48,6 ms). Entre pasadas la GPU llegó a 100 °C; en otras pasadas seguidas aparecieron pausas periódicas de 170–630 ms cada ~0,7 s que no se reprodujeron siempre con el mismo código. Es compatible con limitación térmica, pero no está demostrado.
- **Qué limita los FPS.** El cómputo Rust/Wasm por fotograma es pequeño (unos 0,05 ms por llamada a `signal_step` y a `swarm_step`, medido en Node). El nivel alto envía unos 1,29 millones de triángulos; ocultar el bosque reduce el tiempo GPU mucho más que ocultar la niebla o las sombras. Se probó dividir las instancias en celdas de 12 m (0,93 millones de triángulos, pero 152 llamadas de dibujo en vez de 60, sin mejora de tiempo GPU) y ordenarlas por distancia (sin mejora repetible); se descartaron.

Capturas en la Intel (1400 × 860 px, calidad alta forzada): la escena sin interfaz ([`capturas/12-escena-sin-hud.png`](capturas/12-escena-sin-hud.png)), el panel de reproducción con las lecturas en tiempo real ([`capturas/12-hud-y-lecturas.png`](capturas/12-hud-y-lecturas.png)) y un rayo en una prueba sintética de tormenta ([`capturas/12-rayo.png`](capturas/12-rayo.png)).

## Tarea 12d: una sola escena a calidad completa

Desde la tarea 12d ya no hay niveles de calidad: el regulador automático, el nivel bajo y el control manual se eliminaron. Todo equipo con aceleración gráfica dibuja la escena completa (bloom, SMAA, bruma, luciérnagas, niebla y Titania 2k); un equipo más lento la dibuja más despacio, no más sencilla (en la Intel UHD, a tirones: véase N2 en [`final-audit.md`](final-audit.md)). Un renderizador por software identificado con certeza (SwiftShader, llvmpipe…) se rechaza con instrucciones para activar la aceleración. Las secciones anteriores sobre niveles quedan como historia de la tarea 12.

**Medición de referencia (RTX 2060, equipo capaz de referencia).** 1920 × 1080, DPR 1, escena completa con los modelos reales, compilación de producción. Tres tandas de 60 s, tras 5 s de calentamiento, en cada una de las tres pistas: la prueba sintética de las capturas de la 12c (de la construcción al pico), Thais y WALT (copia local, no se distribuye).

| Pista | FPS medios | p50 / p95 / p99 / máx. (ms) | Fotogramas > 20 ms |
|---|---|---|---|
| Prueba sintética | 60 | 16,7 / 16,7–16,8 / 16,8 / 16,8 | 0 |
| Thais | 60 | 16,7 / 16,7–16,8 / 16,8 / 16,8 | 0 |
| WALT (tensión 0,66) | 60 | 16,7 / 16,7 / 16,8 / 16,8 | 0 |

Unos 1,29 millones de triángulos y 57–60 llamadas de dibujo por fotograma. Se cumple el objetivo (media ≥ 55 FPS y p95 ≤ 20 ms) sin pausas por compilación de shaders. El navegador sin interfaz limita la animación a 60 Hz, así que «60 FPS» significa «aguanta 60», no el máximo de la GPU. No hizo falta ninguna optimización de la escena (paso 5): no se tocó el aspecto.

**Espera antes de reproducir** (misma medición): núcleo y renderizador 0,5–0,7 s, modelos listos a 0,8–1,2 s, revelado a 3,6–4,0 s; escaneo de la canción 0,6 s (prueba, 95 s), 1,2 s (WALT, 2:28) y 3,5 s (Thais, 6:54).

**Escaneo más rápido (pasos 5a y 5b).** Mismas muestras (Thais repetida o cortada), cinco repeticiones alternando los dos núcleos, mediana:

| Duración | Lectura de muestras antes → después | Cierre (niveles, tensión, rejilla) antes → después |
|---|---|---|
| 1 min | 467 → 341 ms | 65 → 15 ms |
| 7 min | 3185 → 2398 ms | 453 → 110 ms |
| 15 min | 6931 → 5221 ms | 987 → 238 ms |

Los valores de la canción coinciden (diferencia relativa ≤ 1,6 × 10⁻⁷). La versión «antes» es una reconstrucción sobre el código actual (el escaneo antiguo nunca se guardó en git), que reproduce bit a bit los resultados fijados de la rejilla. El perfil del compilador (`opt-level` s frente a 3) no se probó: se deja como estaba.

**Pausa.** Con la canción en pausa no se dibuja ningún fotograma durante 5 s (prueba de navegador); mover la cámara, cambiar el tamaño, cambiar el movimiento reducido, terminar de cargar un modelo o el revelado vuelven a dibujar.

Datos: [`12d-performance.json`](12d-performance.json). La Intel UHD no se volvió a medir: por decisión del usuario el criterio es el equipo capaz.

## Detección de ataques: ataques repartidos entre fotogramas

Con los modelos cargados en la Intel, la prueba de 8 ráfagas por segundo detectó 51 de 78 (mínimo exigido: 55). Algunos ataques subían poco en un fotograma y alcanzaban su pico FFT dos fotogramas después; la regla de hueco solo recordaba la muestra anterior y los descartaba. Rust conserva ahora ese hueco durante un máximo de 50 ms, solo mientras los graves suben y suponen al menos el 25 % del RMS (así una caja no hereda el hueco). Repitiendo dos trazas reales del navegador, la detección pasó de 60 a 68 y de 46 a 59 de 78, sin detecciones fuera de los ataques; la suite completa en la Intel detectó 76 de 78. El informe de los seis escenarios sintéticos ([`onset-benchmark.json`](onset-benchmark.json)) es idéntico byte a byte. Límite: si una pausa de dibujo de 200 ms deja un ataque sin ninguna muestra del analizador, no se puede recuperar.

## Otras correcciones con prueba

- Un archivo rechazado (vacío o que no es audio) ya no cambia el menú de pistas a «tu archivo» mientras sigue sonando la anterior.
- Los workers del decodificador Draco se liberan cuando terminan las dos cargas de modelos, con éxito o con error.

## Tarea 12f: tiempo de GPU en la RTX

Aunque Chromium sin ventana limita la animación a 60 Hz, `EXT_disjoint_timer_query_webgl2` sí funciona en la RTX sin interfaz y mide el tiempo de GPU de cada fotograma. En los mismos momentos de Thais (calma, construcción, gesto con el frente a mitad, corriente activa y pico de polen, cada uno comprobado con el recuento de Rust), la 12f cuesta lo mismo que la 12e confirmada (`cdb8273`): mediana entre 4,25 y 4,30 ms y Δ entre −0,09 y +0,01 ms en la mediana y en p95, con un presupuesto de +2 ms. Las llamadas de dibujo bajan (59–62 frente a 59–63), y las tres pistas aguantan 60 FPS sin fotogramas de más de 20 ms. Detalle: [`12f-breath.md`](12f-breath.md).

**No comprobado:** pantalla física a 144 Hz con la RTX, teléfono físico, lector de pantalla, latencia acústica real y despliegue remoto.
