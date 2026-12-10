# Night Sanctuary: guía para presentar

Guía de la defensa del proyecto, con las diapositivas en [`diapositivas.pdf`](diapositivas.pdf). Describe la versión auditada final de la rama `night-sanctuary`. Cada cifra técnica remite a su archivo en `docs/evidence/`.

## Contenido

1. [Antes de empezar: preparación](#antes-de-empezar-preparación)
2. [El recorrido en dos minutos](#el-recorrido-en-dos-minutos)
3. [Notas por diapositiva](#notas-por-diapositiva)
4. [La demostración, paso a paso](#la-demostración-paso-a-paso)
5. [Cómo funciona, explicado sin jerga](#cómo-funciona-explicado-sin-jerga)
6. [Frecuencia, pulso y sincronía](#frecuencia-pulso-y-sincronía)
7. [Pruebas y su alcance](#pruebas-y-su-alcance)
8. [Preguntas probables y respuestas](#preguntas-probables-y-respuestas)
9. [Créditos y uso de IA](#créditos-y-uso-de-ia)
10. [Lista de comprobación del ensayo](#lista-de-comprobación-del-ensayo)

## Antes de empezar: preparación

**Arrancar la aplicación.** Desde `web-foundations/private/x1-vertical-slice`:

```sh
npm ci
npm run dev -- --host 127.0.0.1
```

Abre la dirección que imprime Vite en Chrome o Edge. La escena necesita WebGL2 con aceleración gráfica. En un portátil con dos GPU, abre el navegador en la dedicada; en Linux con NVIDIA: `__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia`.

**Comprobar antes de salir a presentar.**

- El sonido sale por los altavoces de la sala, no por los auriculares.
- La canción por defecto, «Thais Theme · Owls», ya viene con la aplicación. «We All Lift Together» no se distribuye: si la vas a usar, carga tu propia copia con «Load your own…».
- Pulsa Play una vez antes de empezar: espera a los modelos y al escaneo de la canción (unos 4 s en total en el equipo de pruebas).
- Ten abierto el PDF de las diapositivas y, como respaldo, la grabación de la demo y las capturas de `docs/evidence/capturas/`.

## El recorrido en dos minutos

| Tiempo | Qué decir | Diapositiva |
|---|---|---|
| 0:00–0:20 | La idea: un bosque que escucha; ella no baila, el mundo responde. | 1–2 |
| 0:20–0:50 | Demo: calma, construcción, el aliento, la corriente de luciérnagas. | 3 |
| 0:50–1:10 | Cómo: Web Audio mide, Rust decide, Three.js solo copia. | 4–6 |
| 1:10–1:35 | Pruebas: bandas, golpes, pulso y sincronía medidos. | 7–9 |
| 1:35–2:00 | Una alternativa descartada, un límite, el uso de IA. | 10–12 |

## Notas por diapositiva

### 1. Un bosque que escucha

**Qué decir.** «Titania medita sobre una roca en un bosque de noche. Ella apenas se mueve: lo que responde a la música es el mundo que la rodea.»

### 2. El concepto

**Qué decir.** Cada rasgo de la música mueve una cosa distinta: el pulso, su altura; los golpes de graves, su luz y las plantas cercanas; las frases, el bosque; los agudos, las luciérnagas. En los grandes momentos, el bosque contiene el aliento y lo suelta.

**Qué es.** «Mapeo artístico» quiere decir que las reglas son de diseño. Lo medido (los rasgos) está separado de lo diseñado (qué hacen).

### 3. Demo en directo

**Qué decir.** Señala los instantes de la tabla mientras suenan. Después, sube y baja el volumen: la escena no cambia, porque el análisis escucha antes del control de volumen.

### 4. Sonido → escena

**Qué decir.** Recorre dos filas, no todas: los golpes de graves y los gestos. «Un gesto es uno de los golpes más fuertes de un pasaje que crece, al menos 8 segundos después del anterior. Rust los elige antes de reproducir.»

### 5. Arquitectura

**Qué decir.** «Antes de Play, un worker escanea la canción entera en Rust. Después, en cada fotograma, el navegador mide el sonido, Rust lo convierte en 64 valores acotados y Three.js solo los copia a la escena.»

**Qué es.** Un *worker* es un hilo aparte del navegador: el escaneo no congela la animación. *Wasm* (WebAssembly) es el formato en que Rust corre dentro del navegador.

### 6. Lo que aporta Rust

**Qué decir.** Lee la firma de `Signal::advance`: entra un fotograma de rasgos y sale un conjunto fijo de valores acotados. Nombra una prueba: «nunca más de 3 destellos en cualquier segundo».

### 7. Frecuencia y pulso

**Qué decir.** «Se comprobó con señales cuyo resultado se conoce: tonos puros en cada banda, golpes a horas conocidas y controles que no deben disparar nada.»

**Medido, no objetivo.** Todas las cifras de esta diapositiva salen de `final-audit-sync.json`, `onset-benchmark.json` y `12c-timeline.json`.

### 8. Sincronía

**Qué decir.** «Se muestra la parte de la canción que se está oyendo, no la que se está analizando: Rust resta la latencia de salida que da el navegador.» Aclara que la precisión es de un fotograma (unos 17 ms) y que la latencia del altavoz no se mide.

### 9. Rendimiento

**Qué decir.** «Todos los equipos dibujan la misma escena.» En la RTX 2060 va a 60 FPS sin fotogramas lentos. En la Intel UHD integrada va a tirones (24 FPS de media, con pausas de medio segundo): dilo tal cual, es la consecuencia de no tener una escena «baja».

### 10. Alternativas descartadas

**Qué decir.** Escoge una: la niebla volumétrica, con su coste frente al presupuesto medido.

### 11. Accesibilidad

**Qué decir.** Teclado completo, foco visible, tope de destellos y movimiento reducido: la luz sigue respondiendo, pero nada mecánico empieza.

### 12. Límites y créditos

**Qué decir.** Un límite honesto: el bajo pulsado. Cierra con los créditos y el uso de IA.

## La demostración, paso a paso

1. Con la escena cargada, pulsa **Play** (o Espacio). Canción: Thais.
2. **0:10.** Calma: las luciérnagas se posan en las plantas brillantes.
3. **0:53.** Construcción: las hojas se abren y sube el polen.
4. **0:54–0:55,6.** Recogida: durante 1,5 s el viento se calma, la luz baja y las luciérnagas se acercan.
5. **0:55,6.** El gesto: el aliento sale de ella y recorre plantas, bruma, tela y luciérnagas por distancia.
6. **0:56–0:59.** El frente se aleja y una corriente de luciérnagas vuelve hacia Titania.
7. Baja el volumen o pulsa **M**: la escena sigue igual.
8. **←** para retroceder 5 s: nada se repite de golpe; **L** activa el bucle; **R** reinicia.
9. **B** abre las lecturas en tiempo real: RMS, graves, medios, agudos, tormenta, golpes y tempo.
10. Para el movimiento reducido, actívalo en el sistema operativo antes de empezar y repite el paso 5: aparece una calidez en el suelo en lugar del aliento.

## Cómo funciona, explicado sin jerga

**Antes de reproducir.** La página decodifica el archivo (no sale de tu equipo) y un worker ejecuta el escaneo en Rust (`rust/src/prescan.rs`). El escaneo:
- aprende los niveles propios de la canción, así que una canción grabada bajo llena la escena igual que una alta;
- encuentra la rejilla de pulso y el tiempo fuerte;
- guarda una línea de tiempo (`rust/src/cues.rs`) con la intensidad, los medios, los agudos, el ritmo local y cada golpe de graves.

**En cada fotograma** (`animate()` en `src/main.js`):
1. el `AnalyserNode` de Web Audio escribe la forma de onda y el espectro en la memoria de Rust (`transport.read()` en `src/audio.js`);
2. Rust calcula los rasgos y decide la escena (`signal_step`);
3. Rust mueve también las luciérnagas, la cámara y los ajustes de dibujo;
4. Three.js copia esos valores (`src/visualizers/night-sanctuary.js`).

**El tiempo.** Todo lo que sigue a la música usa el tiempo de la canción: en pausa la escena se congela, y tras un salto el historial se reinicia sin repetir nada.

## Frecuencia, pulso y sincronía

**Bandas** (`rust/src/features.rs`):
- graves de 35 a 250 Hz (a 44,1–48 kHz, el primer bin leído es el de 43–47 Hz, pero una nota de 35 Hz entra igual por el lóbulo de la ventana);
- medios de 250 a 2000 Hz;
- agudos de 2 a 10 kHz.

**Golpes** (`rust/src/onset.rs`). Umbral que se adapta a la canción, bloqueo de 0,1 s y, como mucho, 3 destellos por segundo. Con el escaneo, cada golpe se muestra a su hora y se consume una sola vez; si llega más de 0,1 s tarde, se descarta.

**Pulso** (`rust/src/tempo.rs`, `rust/src/float.rs`). La rejilla del escaneo manda donde la canción mantiene el pulso; en una introducción sin ritmo o en un corte, manda el seguimiento en vivo. Titania hace una subida y bajada cada 2, 4, 8 o 16 pulsos (al menos 4 s) y baja en el tiempo fuerte.

**Sincronía** (`rust/src/signal.rs`). Posición que se oye = tiempo de la canción − máx(0, latencia de salida − un fotograma).

## Pruebas y su alcance

| Qué | Resultado | Archivo |
|---|---|---|
| Tonos de 30 Hz a 15 kHz, a 44,1 y 48 kHz | Cada uno en su banda; ninguno por encima de 10 kHz | `final-audit-sync.json` |
| Golpes de 0 a −30 dB | 37/37, 0 falsos; con escaneo a 0 ms hasta −20 dB | `final-audit-sync.json` |
| Controles negativos | 0 golpes y 0 destellos (silencio, ruido, nota grave, coros, hi-hats) | `final-audit-sync.json` |
| Seis canciones sintéticas, en vivo | 149/150 golpes (falla un bombo flojo sobre un bajo sostenido); 31 falsos, todos del bajo pulsado | `onset-benchmark.json` |
| Tempo de 70 a 174 BPM | Error de la rejilla ≤ 0,02 %; tiempo fuerte a 1–7 ms | `12c-timeline.json` |
| Golpe → fotograma que lo decide | 24/24; mediana de 22,6 ms (versión final, RTX 2060) | `final-audit-avsync.json` |
| Rendimiento | RTX 2060: 60 FPS, p95 de 16,7–16,8 ms. Intel UHD: 24 FPS a tirones (1920 × 1080) | `final-audit-perf.json` |

**Qué no se ha comprobado.** La latencia acústica del altavoz o del Bluetooth. La precisión del tiempo fuerte en canciones reales sin anotar: en ellas se informa del tempo, no de un tiempo fuerte verificado.

## Preguntas probables y respuestas

Las seis preguntas de la defensa, con notas en [`../DEFENSA.md`](../DEFENSA.md):

1. **¿Qué experiencia querías crear?** Que se vea la forma de la canción: un bosque que escucha alrededor de una figura quieta.
2. **¿Qué aportó Rust?** `Signal::advance`: entra un fotograma de rasgos y salen 64 valores acotados; entradas hostiles como silencio; tope de 3 destellos; el núcleo sin reservas de memoria por fotograma.
3. **¿Quién gestiona interfaz, tiempo y dibujo?** `controls.js`, `audio.js` con `signal.rs`, y `render.js` con `night-sanctuary.js`; el bucle único, en `main.js`.
4. **¿Qué alternativa descartaste?** La niebla volumétrica, por su coste frente al presupuesto medido.
5. **¿Qué falla en un equipo más débil?** Dibuja la misma escena, pero a tirones (la Intel UHD: 24 FPS, pausas de medio segundo); un renderizador por software recibe instrucciones; un modelo que no llega ofrece reintentar.
6. **¿Qué sugerencia de IA modificaste o rechazaste?** Responde con tu propio caso (véase `AI-USE.md`).

Otras preguntas que pueden salir:

- **¿Por qué no reacciona la escena al volumen?** Porque el análisis escucha antes del control de volumen; el volumen es para quien escucha.
- **¿Es detección de beat de verdad?** Sí, con una regla validada: golpes conocidos, controles negativos y medidas de error.
- **¿Qué pasa con una canción sin ritmo?** El escaneo no encuentra rejilla y el seguimiento en vivo toma el control; las luces siguen respondiendo a las bandas.

## Créditos y uso de IA

- «Thais Theme · Owls» © 2024 Rubén Vega Balbás y Thais Vega Egido, derechos cedidos para la demo.
- Titania Prime: Annabel Colom (CC BY 4.0); diseño © Digital Extremes.
- Bosque: `public/models/CREDITS.md`. Decodificador Draco de three.js (Apache 2.0). Tipografía Archivo (SIL OFL).
- Plantilla X1: Rubén Vega Balbás (UDIT).
- Uso de IA: Claude Code y Codex, declarado en [`../../AI-USE.md`](../../AI-USE.md).

## Lista de comprobación del ensayo

- [ ] Ensayo completo en el equipo de la presentación, con el sonido de la sala.
- [ ] Consola del navegador sin errores durante la demo.
- [ ] PDF de las diapositivas abierto y enlaces comprobados.
- [ ] Grabación de respaldo de la demo, con Thais (no con WALT).
- [ ] Respuesta propia a la pregunta 6 y declaración de autoría en `AI-USE.md`.
