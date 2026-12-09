# Tarea 12e: bosque vivo, aura de Titania y rayo visible

Capturas de la escena completa en la NVIDIA RTX 2060 del portátil, en Chromium sin ventana a 1920 × 1080 px y escala 1, a 60 FPS en todas las tomas. El renderizador informado es «ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 2060/PCIe/SSE2, OpenGL ES 3.2)». Son pruebas de esta máquina. La aceptación final («la escena responde a la música») es ver y oír la reproducción real; estas capturas y números solo la apoyan.

## Método

Se usa la misma música de prueba sintética de 95 s de la tarea 12c (pad suave, entrada del bombo, pico, silencio), con tomas a los 18, 48, 78 y 93 s. «Antes» es el commit `22e8e35`, servido desde un árbol de trabajo temporal; «después» es el árbol actual sin commit. Las dos versiones se capturan con el mismo guion (`capture-12c.mjs`), en la misma máquina y en los mismos instantes. El rayo se captura aparte, en pausa en el pico del relámpago (lightning 0,93 a los 35 s).

## Qué cambió

- **Aura de Titania (Rust: `scene_effects.rs`).** Cada golpe de bajo que puede dar destello (el mismo límite de 3 por segundo de siempre) lanza un pulso en uno de cuatro huecos fijos. El pulso sale de Titania como una capa de luz cálida y a la vez recorre el suelo como un anillo, de 1,5 a 6,5 m, en 1,1 s. Su fuerza sigue la del golpe. Entre golpes, el bajo sostenido carga un aura suave que respira con ella.
- **Las plantas responden.** Cuando el anillo del suelo llega a las plantas brillantes, se encienden en dorado. Las frases (los medios lentos) suben y bajan su brillo de base, así que la escena no se queda quieta entre golpes.
- **Viento.** El bajo sostenido y la tormenta crean un viento en Rust: fuerza y fase. Ese viento dobla copas y plantas sin mover las raíces, con una sola altura de flexión por árbol.
- **Niebla.** La bruma rueda más rápido con la tormenta y recoge el color cálido del anillo.
- **Rayo visible.** Antes, el rayo era solo luz detrás de los árboles: desde ninguna pose de la cámara se ve el cielo. Ahora un rayo ramificado, de forma fija, cae al suelo del claro en (4, −4), detrás y a la derecha de Titania, con prueba de profundidad. Ese punto se eligió con una sonda de rayos sobre el bosque real: es el único punto del suelo que se ve sin troncos delante desde todas las poses de la cámara, tanto en 16:9 como en vertical. La luz lateral del rayo es la de antes, y su caída es algo más lenta (0,2 → 0,3), para que se pueda leer.
- **Tiempo de la canción.** Pulsos, viento y deriva de la niebla avanzan con el tiempo de la música. En pausa se quedan quietos y un salto los apaga sin reproducirlos. El límite de destellos sigue contando también en tiempo real.
- **Movimiento reducido.** No hay pulsos que viajen (ni capas ni anillos) y no se dibuja el rayo. Queda el aura suave que respira con el bajo. Viento y niebla quietos. Las plantas solo suben el brillo despacio con el golpe.
- **Sin tirón en el primer golpe.** Durante el revelado de carga (la niebla inicial, antes de reproducir), las capas, los anillos y el rayo se dibujan una vez totalmente transparentes. Así sus programas de GPU se compilan entonces y no en mitad de la canción.
- **Contrato Rust → JS.** La salida pasa de 32 a 48 valores. Los 16 nuevos son la escala y opacidad del aura, la fase y fuerza del viento, y escala, radio y opacidad de cada uno de los cuatro pulsos.

## Resultados

Antes (`22e8e35`), en calma, construcción, pico y silencio:

![Fixture antes](capturas/12e-fixture-antes.jpg)

Después:

![Fixture después](capturas/12e-fixture-despues.jpg)

- **Calma (18 s) y silencio (93 s):** iguales que antes. No hay pulsos y las plantas están en su brillo de base: la calma sigue siendo calma.
- **Construcción (48 s) y pico (78 s):** se ven las capas del aura alrededor de Titania, el anillo cálido en el suelo y las plantas cercanas encendidas en dorado. Titania sigue siendo lo más legible del plano.

Movimiento reducido (mismos instantes):

![Fixture con movimiento reducido](capturas/12e-fixture-reducido.jpg)

Rayo, antes y después (pausa en el pico del relámpago):

![Rayo antes y después](capturas/12e-rayo-antes-despues.jpg)

Antes no se veía ningún rayo; después, el rayo entero, con sus ramas, cae entre los troncos a la derecha de Titania, sin taparla a ella ni a su aura.

## Rendimiento

Compilación de producción (`GITHUB_ACTIONS=true npm run build`), 1920 × 1080, DPR 1, escena completa con los modelos reales. Tres tandas de 60 s por pista, tras 5 s de calentamiento (`tools/perf-baseline.mjs`).

| Pista | FPS medios | p50 / p95 / p99 / máx. (ms) | Fotogramas > 20 ms | Llamadas de dibujo |
|---|---|---|---|---|
| Prueba sintética | 60 | 16,7 / 16,7–16,8 / 16,8 / 16,8 | 0 | 59–63 |
| Thais | 60 | 16,7 / 16,7 / 16,8 / 16,8 | 0 | 59–63 |
| WALT (tensión 0,66) | 60 | 16,7 / 16,7–16,8 / 16,8 / 16,8 | 0 | 59–63 |

Se cumple el objetivo de la 12d (media ≥ 55 FPS y p95 ≤ 20 ms por muestra). Las llamadas de dibujo pasan de 57–60 (12d) a 59–63: +3 para las capas del aura, los pulsos instanciados y los anillos, y +1 para el rayo cuando se dibuja. Están dentro del presupuesto de ≤ 6. No hay posproceso nuevo ni geometría creada en cada fotograma. El navegador sin interfaz limita la animación a 60 Hz, así que «60 FPS» significa «aguanta 60», no el máximo de la GPU. Con todo a 60 FPS no se puede separar el coste de sobredibujado, CPU y GPU, y no se midió aparte.

## Pantalla vertical

1080 × 1920 px, misma prueba sintética y mismos instantes, y el rayo al final (60 FPS en todas las tomas):

![Vertical: calma, construcción, pico, silencio y rayo](capturas/12e-vertical.jpg)

- El aura, los anillos y las plantas se leen igual que en horizontal. En la construcción y el pico, las capas ocupan buena parte del ancho, pero Titania sigue visible dentro.
- **El rayo solo se ve en parte.** En vertical solo entran en el borde derecho sus ramas altas; el pie queda fuera del encuadre. Con el punto anterior, (8, −7), no se veía nada. Ningún punto del suelo se ve entero desde todas las poses verticales sin taparse con los árboles o con Titania, así que esto queda como límite conocido: el rayo no se lee del todo en vertical.

## Pruebas

- Rust: 146 pruebas. Hay pruebas de fuerza del pulso, huecos y reemplazo del más antiguo, pausa, salto, silencio, viento que sube y baja, movimiento reducido, 30/60/144 Hz, ráfagas iguales a 2 y 60 FPS, y entradas hostiles. La niebla avanza más rápido con tormenta.
- JS: el contrato de 48 valores (ABI), 10 000 fotogramas sin crecer la memoria y pruebas del visualizador (aura, plantas, límites, rayo en el suelo y oculto con movimiento reducido).
- Navegador: los golpes lanzan pulsos y viento, la pausa los congela, un salto los apaga y con movimiento reducido no se lanza ninguno.
- No se comprobó: la latencia acústica, un móvil físico ni una pantalla de 144 Hz.

Datos: [`12e-effects.json`](12e-effects.json), con los hashes de las fuentes, los instantes y valores de cada toma y las muestras de rendimiento.
