# Declaración de uso de IA

**Autor:** Alejandro Blanco Rodríguez · Front End II · UDIT

## Herramienta

- **Claude Code** (Anthropic), modelo Claude Opus, en la terminal y con el navegador del propio ordenador.

## Qué aportó

| Parte | Qué hizo la IA | Qué decidí yo |
|---|---|---|
| Concepto | Propuso el campo de trigo de Tierra de Campos a partir de la lista del reto | Elegí el trigo y pedí el cartel de Villalpando junto a la carretera, el pueblo muy al fondo y que al darle la vuelta salga tachado |
| Núcleo en Rust | Escribió `wind`, `lean_velocity`, `lean_step`, `ripple` y `sunlight`, y sus pruebas, antes del código | (Por completar: qué parte entiendo y explico en la defensa) |
| Escena 3D | Escribió `campo-de-trigo.js`: campo instanciado doblado en el sombreador (cerca y lejos), brisa con rachas, carretera, cartel con canvas, pueblo fusionado en pocas mallas y cielo | Pedí que el terreno no tuviera fin, que las espigas se movieran siempre, mejorar el pueblo con el mismo estilo y que al girar el cartel girase la cámara y no el cartel | (Por completar) |
| Integración | Conectó el núcleo y el módulo en `src/main.js` e `index.html` (control de fuerza del viento, botón y tecla V, clic sobre el cartel) | (Por completar) |
| Fusión con el profesor (03/12) | Trajo `upstream/main` (relojes, `assembly_twist`, tabla de correspondencias), resolvió los conflictos quedándose con el campo y conectó `assembly_twist`: los medios hacen vibrar la placa del cartel en sus abrazaderas (como mucho unos 3°) | Pedí traer lo nuevo de Rubén y usarlo en el cartel | (Por completar) |
| Música propia (03/12) | Escribió `scripts/make-field-track.py`, que sintetiza «Tierra de Campos» (101 s, re dórico, dulzaina, guitarra, tamboril, pandereta, castañuelas, campana, viento, alondras, grillos, cigüeñas, rebaño, perro, tractor y coches; sin muestras) y el botón para ponerla | Pedí mejorar la música y los sonidos | (Por completar) |
| Carretera y señales (03/12) | Movió la carretera para que el cartel quede a la derecha según se va a Villalpando, como en España, recolocó las parcelas que quedaban encima y el tendido eléctrico, y dibujó en canvas las señales R-301 (90 antes del cartel, 50 después) y P-24 de ciervos, con pictograma propio (al principio también había una P-23 de ovejas; se quitó porque la señal de la zona es de ciervos) | Pedí el cartel a la derecha y señales de velocidad y de animales (de ciervos) | (Por completar) |
| Carretera real (03/12) | A partir de la vista de Street View que pasé (entrada de Villalpando desde Villamayor), adaptó la escena: carriles de 3,5 m, arcén estrecho de tierra con hierba y amapolas, tendido de postes de hormigón a la derecha, señales en el orden real (P-24, cartel, R-301 50 a ambos lados, R-305 y P-1b) y, de vuelta, las del otro sentido (90, ciervos y P-1c), y la entrada del pueblo (depósito de agua en forma de seta, torre de ladrillo en ruinas, naves, placas solares y cipreses) | Pedí adaptarlo a la foto, que la señal es de 50, señales a ambos lados, ensanchar la carretera y el depósito más lejos y más pequeño; no me gustó la primera hierba (parecían arbolitos) | (Por completar) |
| Árboles y sonido (03/12) | Rehizo las copas como muchas matas pequeñas de hojas (olmo, chopera, chopos lombardos y cipreses oscuros en punta) y amplió «Tierra de Campos»: dulzaina con soplo y ataque, castañuelas, reverberación estéreo y los sonidos del lugar (cigüeñas en la torre, rebaño con cencerros y balidos, perro, tractor lejano y coches que pasan con efecto Doppler) | Pedí mejorar el diseño de los árboles y el sonido de todo | (Por completar) |
| El campo como instrumento y el día (09/12) | Leyó el enunciado completo, señaló que la escena se miraba pero no se tocaba y propuso convertir el paisaje en el instrumento. Escribió en Rust `grow`, `hand_pressure` y `gust` con 5 pruebas; en el sombreador, la mano, las ráfagas, la madurez y la siega; `cielo.js` (sol con su recorrido real de julio, cielo de Preetham, noche, luna, estrellas, luces de los pueblos); `palomas.js`; `field-sounds.js` (susurro, ráfaga y alas con ruido filtrado); `microphone.js`; los mandos y teclas en `main.js` e `index.html`; la tabla con la columna de percepción; 5 pruebas unitarias y 1 de navegador | Pedí que el instrumento fuera el propio entorno y que se hiciera de día y de noche despacio, con un cielo realista | (Por completar) |
| Interfaz como la de Gonzalo (09/12) | Comparó con la entrega de un compañero (The Eternal) y rehízo la página: escena a pantalla completa, título como cartel de entrada, rosa de los vientos, barra con paneles, modos del campo (`src/presets.js`, con 3 pruebas), registro de decisiones (`docs/DECISIONES.md`) y pruebas de navegador adaptadas a los paneles | Pedí que estuviera tan bien como el de Gonzalo pero con mi idea | (Por completar) |
| Tráfico (09/12) | Cambió el coche suelto por tráfico en los dos sentidos: 8 vehículos (turismos, una furgoneta, un tractor lento y la furgoneta azul de Reblán con su rótulo dibujado en canvas), un goteo de coches aunque no suene nada y uno más con cada golpe fuerte, distancia de seguridad (todos frenan detrás del tractor), faros más fuertes de noche, y entrada y salida con fundido para que no aparezcan ni desaparezcan de golpe. Cada vehículo son 5 o 6 mallas fusionadas | Pedí más flujo de coches, la furgoneta de Reblán y que no desaparecieran de repente | (Por completar) |
| Herramientas | Cambió `build:wasm` a un script de Node para que funcione en Windows y montó las pruebas de Rust compiladas a WASI dentro de Node | — |

## Cómo se verificó

- **Rust:** 10 pruebas (`npm run test:rust`): valores extremos (NaN, infinitos, ±100), el campo vuelve al reposo en silencio en menos de 3 s, el muelle no depende de los FPS (30 frente a 144 Hz), una pausa larga cuenta como 0,1 s, y la fuerza del viento. `cargo fmt` y `cargo clippy -D warnings` sin avisos.
- **Comprobación de que las pruebas detectan fallos:** se quitó a propósito la amortiguación del muelle (`DAMPING = 0`) y la prueba de reposo falló, como debía. Después se restauró.
- **Frontera Wasm:** `npm run test:browser` comprueba el `.wasm` compilado tal como lo ve JavaScript.
- **Módulo 3D:** 6 pruebas (`test/campo-de-trigo.test.mjs`): están el campo, la carretera, el cartel y el pueblo; no crece trigo en la carretera; mismos valores dan el mismo campo; silencio = campo quieto; movimiento reducido = trigo quieto pero la luz sigue a la música; el cartel no gira nunca y le dice a la cámara dónde mirar; el suelo pasa de 100 de radio y el pueblo son pocas mallas; se liberan todos los recursos una sola vez.
- **Música propia:** medida por tramos en tres bandas (graves 30–150 Hz, medios 300–2.000 Hz, agudos 5–10 kHz): las ráfagas tienen los graves más fuertes (0,27), la parte A los medios y agudos (0,11 y 0,06), la pausa antes de la parte C casi silencio (0,02, para ver el trigo volver al reposo). Volumen final −15,9 LUFS y pico −2,2 dB (tras añadir los sonidos del lugar, la pausa sigue casi en silencio: 0,013 en graves).
- **Cartel con los medios:** prueba nueva: vibra con medios fuertes, nunca pasa de 0,055 rad, los postes no se mueven, se para en silencio y con movimiento reducido. Rust 10/10, unitarias 20/20.
- **Playwright:** con el navegador de pruebas sin gráfica fallaban 6 de 9 por tiempo. El 09/12, con Edge y la gráfica real (`PLAYWRIGHT_CHANNEL=msedge npx playwright test`), pasan las 10, también la nueva del instrumento (cielo de noche y de día, mano, viento con tecla, palomas, siembra que no crece en silencio y Reset).
- **Interfaz (09/12):** unitarias 32/32 (3 nuevas de los modos) y navegador 11/11 con Edge (una nueva: modos, rosa de los vientos y un panel cada vez). Capturas en 1536x730, 1280x650, 390x844 y 844x390 sin nada que se salga por los lados. En una pasada hecha a la vez que unas capturas falló una prueba; repetida, pasaron las 11.
- **El instrumento y el cielo (09/12):** Rust 15/15, unitarias 29/29, frontera Wasm bien, `clippy -D warnings` limpio. Capturas a las 07:12, 12:00, 14:24, 19:30, 21:42, 22:36, 23:30 y 01:00.
- **En el navegador:** con `?test`, el tono de prueba da graves 0,13 → inclinación 0,24 rad, y al acabar todo vuelve a 0. La tecla V lleva la cámara detrás del cartel (se lee Villalpando tachado) y otra vez V la devuelve al frente; 120-165 FPS y 21 llamadas de dibujo.

## Sugerencias modificadas o rechazadas

-1. **Hierba que parecía árboles.** La primera hierba del arcén eran conos verdes y parecían arbolitos; se rehízo como matas de siete hojas finas y los cipreses pasaron de conos a copas de hojas. **FPS:** en una medida salieron 14-22 FPS, pero la versión anterior daba lo mismo en ese momento (equipo cargado); después volvió a 131-147 FPS.
0. **El poste delante de la señal.** En la primera versión de las señales, el poste (3,5 cm de radio) quedaba a 3 cm de la placa y asomaba por delante como una raya negra. Se vio en la captura y se echó el poste hacia atrás.

1. **La curva del viento sin sensibilidad.** La primera versión de `wind(bass)` era solo una curva suave. Al medir en el navegador, los graves de la música real (0,1–0,3) apenas movían el trigo (0,035 rad). Se cambió por `wind(bass, strength)` con una fuerza del viento por defecto ×3 y un control en la interfaz. Lo dejó fijado una prueba nueva.
2. **El pueblo con luz.** Con materiales iluminados, el pueblo salía oscuro y demasiado nítido, porque el sol le da de espaldas. Se cambió a colores planos mezclados con el color de la neblina para que se lea como algo lejano.
3. **Una casa en mitad del campo.** El primer código del pueblo saltaba las casas que caían en la carretera con `continue`, lo que dejaba una instancia en el origen. Se detectó leyendo el código antes de ejecutarlo y se corrigió calculando primero las parcelas válidas.
4. **Ejecutar las pruebas de Rust en Windows.** El Control de aplicaciones de Windows bloquea el ejecutable de pruebas nativo. En vez de desactivar esa protección, las pruebas se compilan a `wasm32-wasip1` y se ejecutan con el WASI de Node (`scripts/wasi-runner.mjs`).

5. **Un aviso falso de "WebGL2 no disponible".** Al añadir el vuelo de la cámara, una variable se usaba antes de declararla y el `try` de la plantilla lo mostraba como si fallase WebGL. Se vio en el navegador y se corrigió declarando antes el estado del vuelo.
6. **El pueblo demasiado lavado.** Con mucha neblina se leía como manchas blancas; se bajó la mezcla con el color del horizonte para que se distingan tejados, torre y puerta.

7. **Un cielo de noche morado.** El modelo de Preetham deja un resto de luz de noche y la luz del pueblo subía demasiado: el cielo nocturno salía malva. Se comprobó apagando cada parte por separado en el navegador y se oscureció la base y se bajó el resplandor del pueblo.
8. **`flat` en el sombreador.** Una variable llamada `flat` (palabra reservada de GLSL) rompía el cielo. Se vio en la consola y se renombró.
9. **Las señales brillando de noche.** Las placas tienen brillo propio (simulan el reflectante); de noche, sin faros, parecían encendidas. Ahora ese brillo baja con el sol.

## Lo que no hice con IA

No se ha introducido en ningún modelo música con derechos, grabaciones privadas, credenciales ni código de otras personas aparte de la plantilla pública del profesor.
