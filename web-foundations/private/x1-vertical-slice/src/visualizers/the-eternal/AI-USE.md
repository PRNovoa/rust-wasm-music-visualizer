# Declaración de uso de IA — The Eternal (fases A1, A2 y A3)

**Herramienta:** Claude Code (modelo Claude Opus 5.5, Anthropic), en terminal, del 4 al 9 de diciembre de 2026
(A1) y el 9 de diciembre de 2026 (A2 y A3).

**Cómo la usé:** la IA investigó el código del host y el GLB en solo lectura, me propuso opciones con su
coste y riesgo, y yo decidí. Después escribió el código paso a paso: primero el test (lo veía fallar), luego el
código mínimo. Cada paso se verificó antes del commit y quedó registrado en `CLAUDE.md` → "Decisiones tomadas".
No se incluyen credenciales, grabaciones privadas ni código de otras personas. Las cifras de rendimiento son
las medidas (Chromium headless sin GPU), no estimaciones.

Leyenda: **Aceptada** (tal cual), **Modificada** (la cambié yo), **Rechazada**.

## Infraestructura

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 1 | Compilar mi `.wasm` con un script propio y cargarlo con `?url`, sin tocar `package.json` ni `public/` | Aceptada | `test/wasm-boundary.mjs` falla sin el binario y pasa tras compilar; build de Vite incluye el `.wasm` |
| 2 | `vite.config.js` propio en mi carpeta para dev y build | Aceptada | `npx vite build --config …` genera `dist/` con mi página |
| 3 | Copiar solo `main.js` e `index.html` e importar el resto | **Modificada**: añadí un CSS propio, porque quiero una estética distinta | `git diff` muestra que ningún archivo del host cambia |
| 4 | Ramas encadenadas por fase (A1 → A2 → A3) | Aceptada | Rama `the-eternal-a1` |
| 5 | Instalar Rust (rustup + target wasm) y Chromium de Playwright | Aceptada (se lo pedí yo) | `npm test` del host en verde antes de empezar |
| 6 | Renombrar el GLB `mode3d.glb` → `modelo3d.glb` y versionarlo | Aceptada | Carga en el navegador |
| 7 | Corregir el autor de los commits a mi cuenta | Lo pedí yo (había usado otro correo) | `git log` muestra mi usuario; contenido idéntico (diff vacío) |

## Rust y mapeos

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 8 | Kernel A1: envolvente + mapeos acotados | **Modificada**: exigí curvas no lineales (no "estirar un valor a un rango" como el host) y una función de ola con fase y distancia | 17 tests nativos + frontera Wasm; explicación de cada función en `README.md` |
| 9 | Mapeo graves → respiración, agudos → tentáculos, RMS → brillo | Aceptada al principio, **modificada** después con los presets (ver 14–18) | Tablas de correspondencia en la página y en `README.md` |
| 10 | Ganancia de entrada (energía ×4, agudos ×12) al descubrir que con música real los ojos no brillaban | Aceptada (la IA detectó el fallo midiendo "Thais Theme") | Antes: brillo fijo en 0,20; después: 0,22–0,93 |
| 11 | Universo al ritmo: 4 opciones (pulso + brillo, warp, color, pulso + warp) | Elegí **pulso + brillo** | 5 tests; 8 onsets en 8 s con Thais |

## Interfaz

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 12 | Interfaz de planetas 3D fijos a la cámara, con 3 estilos de panel en prueba | **Rechazada** tras verla: prefiero el HUD de una cabina de nave (pensando ya en el modo nave de A2) | Commit `8355296` queda en el historial; los planetas se borraron |
| 13 | HUD de cabina con 2 estilos en prueba (holográfico y caza) | **Modificada**: me quedo con los **3** (Fighter por defecto, Holographic y None) | El selector cambia la clase del `<body>`; créditos siempre visibles |
| — | Cámara libre con el ratón | Decidí esperar al modo nave (A2) | La órbita con límites del host sigue igual |

## Presets de movimiento

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 14 | 4 presets en prueba (Breath, Ripple, Pulse, Sway), intercambiables en directo | Aceptada como prueba | 26 tests; medidas por preset con Thais |
| 15 | Amplitudes iniciales | **Modificada**: pedí más movimiento en todos (se duplicaron) | Pulse hasta 0,94, Sway 0,49 con Thais |
| 16 | — | **Idea mía**: un preset que mueva los brazos (palmada, estirarse). La IA lo implementó como **Arms** (palmada en los onsets, estiramiento con la energía) | Capturas con las manos juntándose |
| 17 | — | **Fallo que vi yo**: los pulgares no seguían a la mano. La IA encontró la causa (cadena ORG del rig) y lo arregló | Test que reproduce el fallo (2,3 unidades) y pasa tras el arreglo (< 1e-5) |
| 18 | Quedarse con un solo preset | **Modificada**: me quedo con **Pulse, Arms y Pulse + Arms** (por defecto), elegibles | 14 tests del driver |
| 19 | Dejar `tentacle_wave` sin usar o borrarla al quitar Ripple | **Rechazada**: la quiero, pero como **aleteo de vuelo a 2 tiempos** (1 aleteo cada 2 golpes del BPM) | Test de fase; 7 aleteos en 7,7 s a 110 BPM |

## Modo nave: diseño (decidido al final de A1)

| # | Propuesta de la IA | Mi decisión |
| --- | --- | --- |
| 20 | Disparar en los onsets del host (no llamarlo "beat") | Aceptada |
| 21 | Arma: láser instantáneo | **Modificada**: láser + balas decorativas |
| 22 | Cabina 3D: Wasp Interdictor (CC BY, 4,5 MB) mejor que el Jet (CC BY-NC, 19,5 MB, ~453k triángulos) | Aceptada; el Jet se descartó |
| 23 | Space sube y Shift baja solo en modo nave; Play pasa a P | Aceptada, anotada como excepción en `CLAUDE.md` |
| 24 | Impacto: sacudida + destello, sin barra de vida | **Modificada**: con barra de vida |

## Errores de la IA que se corrigieron

- La primera lectura de los pesos del GLB salió mal ("solo 2 huesos con peso"); la IA desconfió del resultado,
  revisó su script y obtuvo los 114 reales antes de seguir.
- Varios tests propios eran incorrectos (tolerancia de `angleTo` demasiado estricta, `-0` frente a `0`, un paso
  normal de un frame tomado como salto, 0,9 s que no son un número entero de frames a 144 Hz). Se corrigió el
  test, no el código, después de comprobar la causa.
- La IA no vio en el paso 5 que el brillo de los ojos no reaccionaba con música real (lo probó solo con el tono
  de prueba); se detectó en el paso del universo.

---

# Fase A2: modo nave

Mismo método: la IA investigaba en solo lectura (cabina GLB, ejes del rig, UV de los monitores), proponía
opciones con coste y riesgo, yo decidía, y escribía test primero. Cada fallo que vi yo en pantalla se reprodujo
con un test antes de arreglarlo.

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 25 | Rust: muelle exacto (`spring_pos/vel`) y vida (`health`) | Aceptada | 25 tests nativos (30 = 144 Hz, nunca explota); frontera Wasm con 7 exports |
| 26 | Cabina pegada a la cámara, ojo del piloto estimado | **Corregida por capturas**: se veía el respaldo y luego dentro del asiento; la cabina mira a +Z | Perfil del GLB por la línea central + capturas |
| 27 | Vuelo orbitando con límites e inercia | Aceptada | 9 tests (límites, nunca dentro, 30 = 144 Hz) y e2e con WASD |
| 28 | — | **Pedido mío**: mira más pequeña en el cristal, mirar dentro con el ratón, palanca que se mueve, más luz | Tests de cabeza/palanca/luz; capturas |
| 29 | — | **Fallo que vi yo**: desde la espalda la mira no apuntaba al cuerpo. La IA apuntó al torso real (huesos) | Test + captura desde detrás |
| 30 | Pestañas del HUD tapando la palanca: 3 opciones | Elegí pequeñas y semitransparentes | Comprobación de opacidad y foco |
| 31 | Disparos: láser en onsets + trazadoras, blanco repetible, tope de destellos | Aceptada | 7 tests de lógica, 6 de dibujo, e2e del tope de 3/s |
| 32 | — | **Fallos que vi yo**: el láser salía "de la nada" y los cañones flotaban. Cañones visibles con fogonazo, asentados en el casco medido | Tests (boca = origen del rayo, soporte hasta el casco) + capturas |
| 33 | Vista exterior de la nave (solo la cápsula, como prueba fácil de quitar) | **Rechazada tras probarla**: no me gustó; se quitó entera | Suite verde tras quitarla |
| 34 | Mapa de entorno solo para la nave (su metal reflejaba negro) | Aceptada; se quedó aunque se quitara la vista exterior | Capturas de la cabina más clara |
| 35 | Impactos, vida y furia con muelle y `health` | Aceptada | 8 tests de combate + e2e |
| 36 | — | **Idea mía**: mega explosión a vida 0 y más rojo con cada disparo. La IA añadió límites de seguridad (sin destello a pantalla completa) | 7 tests de explosión, capturas |
| 37 | — | **Idea mía**: que crezca hasta ×2 al perder la vida | Tests (×2 alrededor del centro), capturas a 100/50/0 % |
| 38 | Barra de vida en el HUD + pantallas de la cabina | Aceptada | 4 tests con canvas falso, e2e del `<meter>`, capturas de los monitores |
| 39 | Contraataque de la furia: diseño en 4 preguntas | **Modificada**: elegí sus propios planetas (más riesgo) y pantalla de derrota; va en A3 | Decisión 59 en `CLAUDE.md` |

## Errores de la IA en A2 que se corrigieron

- **El más importante:** los materiales de la criatura son *unlit*. El brillo de A1 nunca se había visto con el
  modelo real porque el código solo buscaba materiales con emisivo y los tests usaban uno falso que sí lo tenía.
  Se descubrió al no verse la furia en pantalla; ahora hay tests con un material unlit como el real.
- La "luz roja" de la furia no hacía nada (materiales unlit) y se quitó.
- La cabina mirando al revés; los cañones bajo el salpicadero (el rayo quedaba tapado); el rayo como franja ancha
  cerca de la cámara (ahora cono); los monitores primero boca abajo y luego en espejo.
- Tests propios mal planteados y corregidos tras comprobar la causa: una aserción que siempre era verdadera,
  `angleTo` y `-0`, pasos de tiempo mayores que el recorte de 0,1 s, ventanas de tiempo cortas, una vida > 1
  imposible y dos lecturas separadas que se comparaban como si fueran del mismo instante.
- Algunos tests se escribieron junto con el código y no se vieron fallar antes; está anotado en los commits.
- Rendimiento: dentro de la nave, en Chromium sin GPU, baja a ~6–13 FPS. No se ha medido con GPU real (A3).

# Fase A3: contraataque de la furia y rendimiento

Mismo método. La IA investigó el GLB en solo lectura para encontrar "sus propios planetas" y me preguntó en dos
grupos (lanzamiento, música en la derrota, reintentar, corazones, dificultad, rendimiento, estadísticas).

| # | Propuesta de la IA | Mi decisión | Cómo lo verifiqué |
| --- | --- | --- | --- |
| 40 | Los planetas son las `Sphere.*` (mi decisión 59) | **Corregida por la investigación**: son 7 islas dentro de la malla `Object_168` (Ring_1..5 y Sun); las `Sphere.*` son polvo lejano | Script de islas sobre el GLB; capturas antes/después |
| 41 | Un planeta por onset, hacia donde estás, sin perseguir | Aceptada | Tests: quieto te da, apartarte lo esquiva, 30 = 144 Hz |
| 42 | Dificultad: 1,2 s recomendado | **Elegí 0,8 s (difícil)**; después de probarlo **pedí más despacio** → 1,4 s | Test del tiempo de llegada |
| 43 | Crecer ×3 en vuelo para verlos venir | Aceptada | Test de escala; capturas del planeta llegando |
| 44 | — | **Pedido mío**: que dos seguidos no quiten dos veces (ya era así: 1,5 s sin daño) | Test nuevo con dos lanzamientos a 0,3 s |
| 45 | La nave seguía disparando en la furia | **Cambio mío**: la furia es un momento de defensa, no se dispara | Navegador: 0 láseres y 0 trazadoras durante la furia |
| 46 | Aturdimiento: mandos al 40 %, tambaleo ±0,12 rad, borde rojo; con movimiento reducido solo el borde | Aceptada | Tests de `slow` y del tambaleo acotado; captura |
| 47 | Derrota con la música sonando, "Try again" sin mover la canción, tiempo + furias, corazones en HUD y cabina | Aceptadas (recomendadas) | e2e de la derrota (foco, Escape, música, reintentar) |
| 48 | Rendimiento: Auto por p95 + selector | Aceptada | 8 tests de `quality.js`; e2e forzando Low; Auto bajando a Low en headless |
| 49 | Trazadoras solo decorativas (diseño de A2) | **Cambio mío**: que hagan un poco de daño. La IA propuso 0,005 por trazadora sin retroceso y avisó del coste (menos repetible) | Tests de `graze` y de llegadas; furia medida con Thais (~28 s) |

## Errores de la IA en A3 que se corrigieron

- **Planetas desplazados ~0,4** en el navegador aunque los tests pasaban: el test usaba matrices al día y la
  página no. Se midió el desvío con un diagnóstico (`planetDrift`), se reprodujo con un test y se corrigió.
- **El planeta que acertaba atravesaba la cámara** y tapaba toda la pantalla (visto en una captura).
- Un script de inspección del GLB fallaba con `byteOffset` ausente (vale 0 por defecto en glTF).
- Tests con tiempos de 0,8 s fijos que hubo que reescribir al pedir planetas más lentos; un `-0` en el tambaleo;
  coma flotante en la ventana de 3 s (60 × 0,05 = 2,9999…).
- En el e2e de la derrota, la vida tras reintentar no es exactamente 1: la nave vuelve a disparar enseguida.
- `quality.js` y `counterattack.js` se escribieron justo después de sus tests, sin ejecutarlos antes para verlos
  fallar por la aserción (solo fallaban por no existir el módulo); el resto de cambios sí se vieron fallar.
- **Rendimiento con GPU real: sin medir** todavía; la tabla del README está pendiente.
