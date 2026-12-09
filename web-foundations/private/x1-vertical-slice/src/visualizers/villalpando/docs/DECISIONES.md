# Decisiones del proyecto

Registro de las decisiones de diseño, por orden, con el porqué. Las que tomó Alejandro van marcadas como **(A)**; las que propuso la IA y él aceptó, como **(IA→A)**.

| # | Fecha | Decisión | Por qué |
|---|---|---|---|
| 1 | 01/12 | El tema es un campo de trigo de Tierra de Campos, en la carretera de Villamayor de Campos a Villalpando **(A)** | Es el paisaje de su pueblo; una sola metáfora (el viento sobre el campo) en vez de un ecualizador |
| 2 | 01/12 | Graves → viento con un muelle amortiguado en Rust **(IA→A)** | El trigo no salta: se dobla, rebota y vuelve al reposo en silencio, igual a 30 que a 144 FPS |
| 3 | 01/12 | Fuerza del viento ×3 por defecto | La predicción de A1 falló: los graves reales (0,1–0,3) casi no movían el trigo |
| 4 | 03/12 | Todo modelado con código, sin modelos ni fotos externas **(IA→A)** | Sin problemas de licencia y con pocas llamadas de dibujo |
| 5 | 03/12 | El cartel no gira: gira la cámara a su alrededor **(A)** | Así se lee la otra cara (Villalpando tachado) como en la carretera de verdad |
| 6 | 03/12 | La escena copia la carretera real de Street View **(A)** | Carriles de 3,5 m, señales en su orden, depósito, torre y naves |
| 7 | 03/12 | Música propia sintetizada («Tierra de Campos») **(A)** | Con graves fuertes en las ráfagas y una pausa casi en silencio para ver el trigo volver al reposo |
| 8 | 09/12 | **El campo es el instrumento** **(A)** | El enunciado pide un instrumento: se toca con la mano, se llaman los vientos, el golpe cruza el campo y la canción lo hace crecer |
| 9 | 09/12 | `grow`, `hand_pressure` y `gust` en Rust, con estado explícito **(IA→A)** | Mismas reglas que el núcleo: acotado, seguro ante NaN y silencio, sin estado global |
| 10 | 09/12 | El día pasa despacio con el sol real de julio en Villalpando **(A)** | Cielo realista; la misma música se siente distinta de día y de noche |
| 11 | 09/12 | El día avanza con `motionTime`, nunca con el reloj del audio | Pausar la música no detiene el cielo; con movimiento reducido se para |
| 12 | 09/12 | Las palomas no salen de noche | Duermen en los palomares; evita un efecto falso |
| 13 | 09/12 | Escena a pantalla completa con paneles encima (HUD) **(A)** | Como en la entrega de Gonzalo: el campo no queda cortado por el panel de mandos |
| 14 | 09/12 | El título es un cartel de entrada a un pueblo y hay una rosa de los vientos | La interfaz habla el mismo idioma que la escena |
| 15 | 09/12 | Un panel abierto cada vez, que acaba justo encima de la barra | El campo nunca queda tapado del todo; Esc lo cierra y el foco vuelve a donde estaba |
| 16 | 09/12 | Cuatro «modos del campo» que solo mueven mandos que el oyente también puede mover | Un modo es un punto de partida, no un modo oculto; si tocas un mando pasa a «tu propia mezcla» |
| 17 | 09/12 | Entrega en `src/visualizers/villalpando/` con la app X1 completa **(A)** | Igual que la entrega de Iván, ya fusionada: no se toca nada fuera de la carpeta |
| 18 | 09/12 | Tráfico en los dos sentidos con la furgoneta de Reblán, que entra y sale con fundido **(A)** | Más vida en la carretera; que nada aparezca ni desaparezca de golpe |
| 19 | 09/12 | La furgoneta copia la de verdad a partir de una foto: cabina blanca, carrocería azul con curvas blancas y «REBLÁN» en los costados y en las puertas **(A)** | Que se reconozca; se dibuja con canvas, sin usar la foto en el proyecto |
| 20 | 09/12 | Noche realista: faros que alumbran la carretera y deslumbran, luces de las calles a su altura con halo ventanas que se encienden y apagan, iglesias iluminadas y muros con la luz tenue de las farolas **(A)** | La noche de un pueblo de verdad, no puntos sueltos sobre un horizonte negro |
| 21 | 09/12 | Los pueblos con el color, la sombra y la neblina guardados en los vértices **(IA→A)** | Profundidad (lo de atrás se pierde en la neblina) y variedad de casas con una sola llamada de dibujo por pueblo |
| 22 | 09/12 | Cigüeñas dando vueltas a la torre de San Nicolás de día | Vida en el pueblo; de noche no vuelan |
| 23 | 09/12 | El tráfico sigue la hora: horas punta (7:30–9, 14–15:15 y 18:30–19:45), día normal y casi nada de madrugada; con la música también se nota menos de noche **(A)** | La carretera de verdad se llena a la hora de ir y volver del trabajo |
| 24 | 09/12 | Torres de ladrillo mudéjar, aleros, tejados a cuatro aguas, balcones, silos de la cooperativa y huertas en las afueras | Los pueblos de Tierra de Campos se reconocen por sus torres de ladrillo y por cómo se deshacen en huertas y naves |
| 25 | 09/12 | Los coches nacen y acaban dentro de los pueblos, tapados por las casas, en vez de fundirse en la carretera **(A)** | Así se ven alejarse y perderse en la neblina, como de verdad |
| 26 | 09/12 | Sin farolas en la entrada **(A)** | No le gustaron a Alejandro |
