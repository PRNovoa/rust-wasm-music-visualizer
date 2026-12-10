# Tarea 12f: la respiración del bosque

Capturas y medidas de la escena completa en la NVIDIA RTX 2060 del portátil, con Chromium sin ventana a 1920 × 1080 px y escala 1. El renderizador informado es «ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2060/PCIe/SSE2, OpenGL ES 3.2)». Todas las tomas van a 60 FPS. Son pruebas de esta máquina. La aceptación final («la escena respira con la música») es ver y oír la reproducción real; estas capturas y números solo la apoyan.

## Qué cambió

Cada banda de la música tiene ahora un verbo propio. Todo lo decide Rust; JavaScript solo copia los valores.

| Música | Verbo | Qué se ve |
|---|---|---|
| Graves | empujar | Cada golpe que puede dar destello empuja las plantas cercanas al anillo del suelo. Los gestos grandes de la canción, que Rust elige en el análisis previo, lanzan desde Titania un frente que barre plantas, niebla, tela y luciérnagas en orden de distancia. |
| Medios | abrir y subir | La frase abre las hojas de las plantas, hace ondear la tela de Titania y suelta polen desde las plantas donde se posan las luciérnagas. |
| Agudos | chispear | Las luciérnagas recorren el claro, se posan en las plantas brillantes cuando la música está en calma y despegan cuando crece. |
| Intensidad de la sección | alcance | Hasta dónde llega el brillo en el bosque sigue a la sección actual, medida dentro del rango de la propia canción. |
| El próximo gesto | recoger | Durante 1,5 s antes de un gesto el viento se calma, la luz baja y las luciérnagas se acercan. Después, una corriente de luciérnagas vuelve hacia Titania y sube a las copas. |

- **Luz del cuerpo de Titania.** Sustituye a las capas que la rodeaban. Ya no hay una burbuja alrededor de ella.
- **Luciérnagas en Rust (`swarm.rs`).** Se mueven en pasos fijos de 1/120 s, solo cuando avanza la canción. Nunca se pierden: la que sale del claro se apaga y vuelve a nacer. Ninguna atraviesa el espacio de la cámara.
- **La corriente.** Entre 12 y 36 luciérnagas siguen una curva de Bézier durante 3,5 s y se apagan en 0,5 s más; una sola corriente por gesto. Cada recorrido se comprueba antes de salir: se subdivide la curva hasta que cada trozo es corto y casi recto, y ningún trozo puede acercarse a la cámara. Solo las que forman la corriente se estiran en la dirección en que vuelan, como mucho 4 ×.
- **Pausa, saltos y movimiento reducido.** Un salto o un bucle apagan lo que esté en vuelo sin repetirlo. Un gesto que se pierde por un atasco no se reproduce tarde. Con movimiento reducido la luz sigue respondiendo, pero no empieza nada mecánico: un gesto es un calor lento en el suelo y en el brillo de las plantas, en vez de un frente, y no empiezan recogida, corriente, estelas ni polen. Lo que ya se movía (viento, onda de la tela, apertura, luciérnagas, un frente o una corriente en vuelo) se congela donde está y sigue desde ahí al quitar el movimiento reducido. La tela conserva su pequeño abombado fijo, como antes de la 12f.
- **Contrato Rust → JS.** La salida pasa de 48 valores (12e) a 64: edades y fuerzas de los pulsos, el frente, el calor del movimiento reducido, el alcance, la apertura de las hojas y la recogida.

## Capturas

En Thais, en pausa en momentos exactos de la canción. El gesto grande está en 55,64 s: se lee de la edad del frente. Las tomas normales (no las de movimiento reducido ni las verticales, anteriores a esa función) guardan el recuento de Rust: luciérnagas por estado y polen vivo. Momentos: calma (9,9 s), construcción (53 s), recogida (0,05 s antes del gesto), frente a mitad (0,6 s después) y corriente (2,6 s después).

![Thais: calma, construcción, recogida, frente y corriente](capturas/12f-thais.jpg)

- **Calma:** 19 luciérnagas posadas y 14 bajando a posarse, según el recuento de Rust. En la foto fija se ven como puntos sobre las plantas brillantes, pero no se distinguen bien del brillo de las propias plantas.
- **Construcción:** las hojas abiertas (apertura 0,48) y el polen sobre las plantas.
- **Recogida:** la escena baja de luz, el viento cae de 0,35 a 0,08 y las luciérnagas se acercan; Titania sigue siendo lo más legible.
- **Frente:** el anillo cálido a mitad de camino; las plantas que ya ha alcanzado se encienden (el empuje se ve en movimiento, no en una foto fija).
- **Corriente:** trazos cortos que suben junto al hombro de Titania hacia las copas. No se lee como una cinta de salvapantallas, así que se mantiene (regla de corte del plan; la auditoría de Codex coincide).

Movimiento reducido (construcción y gesto), activado desde la carga: no empieza nada mecánico, así que el viento, la apertura y la edad del frente se quedan en 0.

![Movimiento reducido: construcción y gesto](capturas/12f-reducido.jpg)

Vertical, 1080 × 1920 px (construcción, frente y corriente): se leen igual que en horizontal.

![Vertical: construcción, frente y corriente](capturas/12f-vertical.jpg)

## Rendimiento

**Tiempo de GPU por fotograma.** Se usa `EXT_disjoint_timer_query_webgl2` alrededor de cada fotograma. «Antes» es la 12e confirmada (`cdb8273`), servida desde un árbol de trabajo temporal; «después» es `47b0652` (tareas 1–7). Las dos se miden con el mismo guion (`gpu-12f.mjs`) en los mismos momentos de Thais, con tres pasadas por ventana. La 12e no tiene gesto, polen ni corriente, así que se compara la misma música en los mismos instantes.

| Carga (Thais) | Ventana | 12e p50 / p95 (ms) | 12f p50 / p95 (ms) | Δ p50 / p95 | Llamadas 12e → 12f | Estado comprobado en la 12f (mín.–máx.) |
|---|---|---|---|---|---|---|
| Calma | 4–9 s | 4,30 / 8,75 | 4,26 / 8,68 | −0,04 / −0,07 | 60–62 → 60–61 | 2–19 posadas, 1–2 pulsos |
| Construcción (apertura y polen) | 51–54 s | 4,29 / 8,76 | 4,30 / 8,71 | +0,01 / −0,05 | 61–62 → 60–61 | polen 23–54, 1–2 pulsos |
| Gesto con el frente a mitad | 55,9–56,9 s | 4,31 / 8,68 | 4,25 / 8,59 | −0,06 / −0,09 | 61–62 → 60–61 | edad del frente 0,28–1,22 s, polen 60–62 |
| Corriente activa | 57,6–59,6 s | 4,26 / 8,86 | 4,27 / 8,79 | +0,01 / −0,07 | 61–63 → 60–62 | 36 en la corriente en todas las muestras, polen 63–65 |
| Pico de polen de la canción | 75–80 s | 4,31 / 8,71 | 4,26 / 8,69 | −0,05 / −0,02 | 61–62 → 60–61 | polen 62–75, 1–2 pulsos |

- **Presupuesto: Δ ≤ +2,0 ms en la mediana y en p95.** Se cumple en las cinco cargas: los cambios van de −0,09 a +0,01 ms.
- **Llamadas de dibujo: 12f ≤ 12e + 1 por carga.** Se cumple: en todas las cargas la 12f usa las mismas llamadas o menos. La luz del cuerpo sustituye a las capas del aura, y lo nuevo (luciérnagas que se posan, polen y corriente) no añade llamadas en ninguna carga.
- **Cada carga se comprobó en cada pasada** con el recuento de Rust (`swarm_count`, solo para diagnóstico con `?test`) y los valores de la señal. Los pulsos normales están en todas las cargas. En Thais el polen llega como mucho a unas 75 motas, de un máximo de 160: «polen al máximo» es el pico de esta canción, no el límite del sistema.
- El p95 de unos 8,7 ms aparece igual en las dos versiones, así que no viene de la 12f. No se investigó su causa.

**60 FPS sostenidos.** Compilación de producción (`GITHUB_ACTIONS=true npm run build`), 3 tandas de 60 s por pista tras 5 s de calentamiento (`tools/perf-baseline.mjs`):

| Pista | FPS medios | p50 / p95 / p99 / máx. (ms) | Fotogramas > 20 ms | Llamadas de dibujo |
|---|---|---|---|---|
| Prueba sintética | 60 | 16,7 / 16,7 / 16,8 / 16,8 | 0 | 59–62 |
| Thais | 60 | 16,7 / 16,7 / 16,8 / 16,8 | 0 | 59–62 |
| WALT (copia local, no se distribuye) | 60 | 16,7 / 16,7 / 16,8 / 16,8 | 0 | 59–62 |

Se cumple el objetivo de la 12d (media ≥ 55 FPS y p95 ≤ 20 ms). Las llamadas de dibujo bajan de 59–63 (12e) a 59–62. El navegador sin interfaz limita la animación a 60 Hz, así que «60 FPS» significa «aguanta 60», no el máximo de la GPU.

## Pruebas

- Rust: 220 pruebas. Cubren:
  - las ventanas exactas de los gestos;
  - los cruces del frente, barridos en cada subpaso;
  - las luciérnagas a 30/60/144 Hz;
  - la recogida;
  - una corriente por gesto, que desaparece en 4 s;
  - un recorrido de la corriente que solo entra en la zona de la cámara entre dos puntos de comprobación, y que se rechaza;
  - el estiramiento solo en las que forman la corriente;
  - un atasco que no reproduce la corriente tarde;
  - el movimiento reducido;
  - entradas hostiles.
- JS: el contrato de 64 valores (ABI) y las pruebas del visualizador.
- Navegador: 60 de 60 pruebas de extremo a extremo, con GPU y sin ella.
- Codex auditó cada tarea hasta aprobarla.
- No se comprobó: la latencia acústica, un móvil físico ni una pantalla de 144 Hz.

Datos: [`12f-breath.json`](12f-breath.json), con los hashes de las fuentes, las muestras de GPU de las dos versiones, las tandas de rendimiento y los instantes y valores de cada toma.
