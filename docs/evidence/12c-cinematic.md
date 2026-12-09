# Tarea 12c: cámara musical y jerarquía de luz

Capturas de la escena completa (bosque, Titania, niebla, luciérnagas, bloom y SMAA) en la NVIDIA RTX 2060 del portátil, en Chromium sin ventana a 1920 × 1080 px y escala 1, a 60 FPS en todas las tomas. El renderizador informado en cada toma es «ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2060/PCIe/SSE2, OpenGL ES 3.2)». Son pruebas de esta máquina, no una promesa de cómo se verá en cualquier equipo. La aceptación final («se siente cinematográfico») es ver la reproducción real; estas capturas y números solo la apoyan.

## Música de prueba

Un archivo sintético determinista de 95 s, siempre igual:

| Tramo | Qué suena | Qué debe verse |
|---|---|---|
| 0–20 s | pad suave sin pulso | cámara cerca de Titania, sin rayos ni acentos |
| 20–50 s | entra el bombo y sube poco a poco | la vista se abre a medida que crece la tensión |
| 50–80 s | pico: bombo fuerte, platillos, pad alto | vista más abierta y algo más alta; rayos en el pico propio de la canción |
| 80–95 s | silencio | la cámara vuelve despacio a la vista cercana |

Las tomas se hacen a los 18, 48, 78 y 93 s. También se capturó la copia local de «We All Lift Together» (no se distribuye).

## Qué cambió

- **La cámara sigue la tensión sostenida, no los golpes.** Rust (`camera.rs`) lleva un nivel de composición con amortiguamiento crítico (sin rebote), que avanza con el tiempo de la música: en pausa se queda quieta y un salto en la canción no la teletransporta. Distancia 6,0 m en calma, 7,2 m con tensión 0,25 y 8,5 m desde 0,5, con una ligera subida en la tormenta. Los puntos 0,25 y 0,5 salen de los picos de tensión medidos fuera de línea (Thais llega a 0,39 y WALT a 0,56), para que las dos canciones lleguen a la vista de crescendo y WALT a la de tormenta.
- **Un solo arco lento** de ±0,16 rad cada 90 s, con un 20 % de quietud en cada extremo, en vez de la deriva continua.
- **Movimiento reducido:** vista fija (7,2 m), sin arco ni cambios de composición; arrastrar sigue funcionando.
- **Medios lentos:** los medios tienen su propia envolvente (0,45 s de subida, 1,4 s de bajada): el brillo sigue las frases y los graves siguen marcando los acentos.
- **Luz:** el rayo tiene una luz direccional propia desde el lado del relámpago (antes subía la luz hemisférica de toda la escena por igual, que ahora sube mucho menos); la bruma del suelo se ilumina hacia el rayo. Las plantas emisivas del suelo brillan la mitad, para que Titania sea lo más brillante del plano.
- **Nada tapa a Titania:** las tarjetas de niebla y las luciérnagas se apartan de la línea de visión desde cualquier posición que la cámara puede alcanzar (arco, ajuste manual y la vista más alejada de las pantallas verticales).

## Resultados

![Fixture: antes, después y con movimiento reducido](capturas/12c-fixture-antes-despues-reducido.jpg)

Filas: antes del cambio, después y con movimiento reducido. Columnas: calma, crescendo, pico, silencio.

| Toma | Tiempo | Tensión | Cámara después (x, y, z) | Movimiento reducido |
|---|---|---|---|---|
| Calma | 18,0 s | 0,035 | −2,44, 2,34, 5,65 | −2,43, 2,66, 6,74 |
| Crescendo | 48,1 s | 0,323 | −1,36, 2,71, 7,19 | igual |
| Pico | 78,1 s | 0,468 | −3,79, 3,08, 7,38 | igual |
| Silencio | 93,1 s | 0,058 | −3,19, 2,46, 5,76 | igual |

Antes del cambio la cámara estaba a unos 7,7 m durante toda la pieza; ahora va de 5,6 m en calma a 7,4 m en el pico y vuelve a 5,8 m en el silencio. Con movimiento reducido la posición no cambia en ninguna toma.

![We All Lift Together (copia local)](capturas/12c-walt.jpg)

«We All Lift Together» (25, 70, 110 y 140 s): tensión 0,25, 0,25, 0,48 y 0,44; la cámara pasa de 6,8 m a 7,6 m en el pico y a 8,1 m al final.

![Rayo con su luz lateral](capturas/12c-rayo.jpg)

Un rayo: la luz llega desde el lado del relámpago y el suelo se ilumina hacia él, en vez de iluminarse todo el bosque por igual.

## Pruebas automáticas

- Rust: la cámara sigue la tensión sostenida sin bombear con los golpes; posición acotada y continua en saltos y bucles (menos de 0,02 m por fotograma); el mismo recorrido a 30 y 144 Hz difiere menos de 0,02 m; movimiento reducido; el arco descansa en sus extremos.
- Rust: un pad tranquilo nunca crea tormenta; música sin pulso no da acentos ni rayos; un crescendo vuelve a la calma; repetir saltos no reabre el límite de tres destellos por segundo.
- Visualizador (Node): ninguna tarjeta de niebla ni luciérnaga cercana tapa a Titania desde ninguna posición que la cámara de Rust alcance; el rayo tiene su luz direccional.
- Navegador: todos los controles se ven y se pueden usar a 320 × 568, 390 × 844 y 667 × 375 px, con un nombre de archivo largo y con el texto al 200 %.
- Los informes fuera de línea `onset-benchmark.json` y `float-sync.json` no cambiaron (idénticos byte a byte).

**No comprobado:** pantalla física a 144 Hz, teléfono físico y la valoración visual de una persona viendo la reproducción completa.

## Revisión del 2026-12-08: línea de tiempo musical y sincronía

Pedido (`.agent-context/MUSIC-LIGHT-PRIORITY.md`): la luz se veía caótica, el pulso del bajo era demasiado fuerte, la tormenta debía seguir las partes fuertes y suaves de la grabación y el volumen solo debía cambiar lo que se oye.

Qué cambió:

- **Una línea de tiempo por canción** (`rust/src/cues.rs`), calculada en el escaneo previo: la intensidad global (potencia media en 1 s comparada con las partes suave y fuerte de la propia canción, más un 30 % de nivel absoluto para que un pad plano no llegue a tormenta), las curvas de medios y agudos a 60 Hz y el instante y la fuerza de cada ataque de bajo. Las marcas de tiempo son el centro de la ventana de análisis; con golpes fuera de la rejilla de 60 Hz el ataque cae a −1 ms de mediana (−10 a +7 ms).
- **La tormenta sigue la intensidad**, no el bajo y los medios: sube en ~0,35 s y se calma en ~0,8 s; la niebla, la bruma y el viento la siguen más despacio (2,5 s). La cámara conserva su suavizado propio.
- **Acento del bajo proporcional a la fuerza del golpe**: como máximo +2,5 sobre la luz base (antes +10 fijo y de un solo fotograma) y con la misma duración en segundos a 30, 60 y 144 Hz. Cada ataque se muestra una sola vez; uno que llega con más de 0,1 s de retraso (un fotograma atascado) se descarta en vez de destellar tarde; ni un salto ni un bucle lo repiten. El límite de tres destellos por segundo y el movimiento reducido se mantienen.
- **Luciérnagas estables**: su propio parpadeo solo quita hasta un 20 % de brillo (antes oscilaban de 0,21 a 0,60 con la entrada fija en 0,6), y las cuatro que iluminan la niebla son siempre las mismas (antes cambiaban en 598 de 600 fotogramas).
- **Rayos reservados**: hace falta un golpe fuerte (fuerza ≥ 0,75) en el pico de la propia canción, y entre dos rayos pasan al menos 3 s. Con la línea de tiempo, Thais da 1,3 rayos/min y WALT 1,2; sin ella (si el escaneo falla) se mantienen por debajo de 20/min.
- **El volumen ya no cambia la escena**: el analizador escucha antes del control de volumen.
- **Sincronía**: la escena muestra la posición que se está oyendo: posición = tiempo del audio − máx(0, `outputLatency` − intervalo de fotograma): se descuenta la latencia de salida que estima el navegador, salvo el fotograma que el dibujo tarda en aparecer (40 ms a 60 Hz → 23 ms). Ambos valores son los de cada equipo, sin constantes de una GPU concreta. El retardo se suaviza para que la posición mostrada nunca retroceda aunque los fotogramas lleguen a intervalos irregulares, y el reloj de pulsos usa los tiempos propios de los golpes escaneados, así que la corrección no desplaza la rejilla.

Medición del retardo (`tools/browser/av-sync.mjs`, 24 golpes con tiempos conocidos, Chromium sin interfaz con `--mute-audio`, RTX 2060 como referencia de equipo capaz, 1920 × 1080):

| | Sin corrección | Con corrección |
|---|---|---|
| Fotograma que decide el acento, tras el golpe (tiempo del audio, antes de dibujar) | 11 ms de mediana (1 a 19) | 21 ms (−2 a 48) |
| El analizador en vivo ve el golpe | 22 ms | 18 ms |
| Latencia de salida estimada por el navegador | `outputLatency` 32 ms; `getOutputTimestamp` 35 ms | 32 ms; 34 ms |

La herramienta registra el fotograma en el que la escena decide el acento, antes de `render()`: mide ese momento, no la imagen en pantalla. Sin corrección, la decisión llegaba unos 20 ms antes del momento en que el navegador estima que suena el golpe; con la corrección, unos 6 ms antes. El dibujo y la sincronización vertical añaden, en principio, aproximadamente un fotograma (unos 17 ms a 60 Hz; no medido), que es justo lo que la corrección descuenta. Alrededor de la mediana, el desfase visible estimado queda entre unos 6 ms de adelanto y unos 11 ms de retraso. La dispersión de la decisión (−2 a 48 ms, por los saltos del reloj del audio) es mayor, así que el desfase visible real de cada golpe no está acotado por esta medición. El reloj del audio avanza a saltos de unos 10 ms, lo que explica la dispersión. **No medido:** la latencia acústica real (controlador, altavoz, Bluetooth). Si el navegador no la reporta, no se corrige. En la Intel UHD el mismo script mostró paradas de ~0,5 s por límite de GPU, solo a título informativo: el criterio es que vaya bien en equipos capaces.

Datos: `12c-timeline.json`. Los informes `onset-benchmark.json` y `float-sync.json` vuelven a ser idénticos byte a byte. **Pendiente:** la valoración musical de una persona escuchando Thais y WALT.
