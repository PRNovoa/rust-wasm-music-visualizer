# Declaración de uso de IA — The Eternal (fase A1)

**Herramienta:** Claude Code (modelo Claude Opus 5.5, Anthropic), en terminal, del 4 al 9 de diciembre de 2026.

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

## Modo nave (A2, solo decisiones)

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
