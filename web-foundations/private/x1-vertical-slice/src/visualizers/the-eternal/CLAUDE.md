# CLAUDE.md — The Eternal (instrumento cinético)

Este archivo vive en `src/visualizers/the-eternal/` y describe mi proyecto y las reglas de trabajo. Léelo entero antes de actuar.

## Qué es esto

Reto universitario "Hacer Visible el Sonido" (UDIT): un instrumento audiovisual en el que el audio local controla una escena 3D con prueba de profundidad. Cadena obligatoria:

`audio local → Web Audio (analyser) → Rust/Wasm (mi kernel) → valores acotados → mi visualizador → Three.js/WebGL2`

Trabajo en un **fork** del repo del profesor (`ruvebal/rust-wasm-music-visualizer`), en la carpeta `web-foundations/private/x1-vertical-slice`. El remoto `origin` es mi fork y `upstream` es el del profesor. Al final entrego por pull request.

## Paso 0: instalar las skills (solo si faltan)

Antes de nada, comprueba si existen `~/.claude/skills/ub-mode/SKILL.md` y `~/.claude/skills/i-have-adhd/SKILL.md`. Instala **solo las que falten**, a nivel de usuario (nunca dentro del repo, para que no se cuelen en `git status` ni en mi PR). Versiones fijadas a los commits que revisé:

```sh
mkdir -p ~/.claude/skills/ub-mode ~/.claude/skills/i-have-adhd
curl -fsSL https://raw.githubusercontent.com/unclebob/ub-mode/3da62bf3fcfd2034de41f30d920d2739e566171f/SKILL.md \
  -o ~/.claude/skills/ub-mode/SKILL.md
curl -fsSL https://raw.githubusercontent.com/ayghri/i-have-adhd/08ef2113990e2578f5f3097763211f0d53dc0f87/skills/i-have-adhd/SKILL.md \
  -o ~/.claude/skills/i-have-adhd/SKILL.md
```

Después, comprueba que cada archivo empieza por el bloque `---` con `name: ub-mode` / `name: i-have-adhd`. Si algo falla, dímelo y no insistas ni uses otra fuente.

Las skills se cargan al **iniciar** la sesión, así que tras instalarlas dime: "Reinicia Claude Code y ejecuta `/ub-mode` y `/i-have-adhd`". No intentes ejecutarlas en la sesión en la que las instalas.

Si una skill contradice este archivo, **manda este archivo**. En concreto:
- `ub-mode` dice "push a la rama principal al final": **no**. Nunca hagas push ni abras PR sin que yo lo pida, y nunca trabajes en `main`.
- `ub-mode` menciona herramientas externas (crapper, dryer, mutator): no las instales sin preguntarme. Aplica el principio con `cargo test`, `cargo clippy` y `npm test`.
- `i-have-adhd` pide respuestas breves: cuando te pida que me expliques algo del Rust, explícalo completo (tengo que defenderlo oralmente).

## Primer encargo: plan con preguntas, antes de escribir código

La primera vez que trabajemos (y siempre que empiece una fase nueva, A1, A2 o A3) **no escribas ni crees nada todavía**. Haz esto en orden:

1. **Investiga en solo lectura:** lee el host y mi carpeta (lista de archivos en el prompt de arranque), ejecuta `npm test` e inspecciona el GLB (huesos, animaciones, materiales, nº de mallas). Resúmelo en una tabla corta.
2. **Pregúntame las decisiones de proyecto**, en grupos de hasta 4 preguntas, con 2-4 opciones cada una, tu recomendación primero y una línea de coste/riesgo por opción. Como mínimo, estas:
   - Cómo se sirve y se construye mi `.wasm` sin tocar `package.json` ni `public/`.
   - Cómo se elige mi punto de entrada en dev y en el build.
   - Qué copiar del host y qué importar (por defecto: importar, copiar solo lo que cambie).
   - Qué huesos o partes del modelo reaccionan a qué característica (graves, agudos, RMS), a la vista de lo que haya en el GLB.
   - Qué funciones Rust escribir primero (envolvente, mapeos, muelle opcional).
   - Cómo manejar la animación del modelo (mixer como base modulado por audio, o huesos directos).
   - Cómo organizar commits y ramas (una por fase A1, A2, A3).
   - Si algo del proyecto es ambiguo, pregúntalo en vez de elegir tú.
3. **Presenta un plan por pasos** (pequeños y verificables) y espera mi OK explícito. No avances sin él.
4. **Explica cada archivo antes de crearlo**, en tres líneas: **qué es**, **por qué hace falta** (qué requisito del reto cubre o qué problema evita) y **de dónde sale** (copia del host, o nuevo). Tabla sugerida:

   | Archivo | Qué es | Por qué hace falta | Origen |
   | --- | --- | --- | --- |

   No crees un archivo cuyo porqué no sepas explicar. Cada archivo se crea solo después de que yo lo apruebe.
5. **Después de crear cada archivo o módulo,** dime en dos frases qué hace y cómo se comprueba, para que pueda defenderlo oralmente.

Cuando yo conteste las preguntas, **anota mis decisiones en la sección "Decisiones tomadas"** de este archivo (créala si no existe) y actualiza "Decisiones pendientes". Así quedan registradas para las siguientes sesiones y para mi `AI-USE.md`.

## Concepto

Una criatura estilizada y articulada ("The Eternal") que **respira, se balancea y ondula** con el sonido, flotando en un cosmos oscuro con estrellas.

- Oyente: quien escucha música y quiere percibir su energía como un cuerpo vivo, no como un ecualizador.
- Metáfora espacial: un ser que reposa en silencio y despierta con la música.

### Tabla característica → propiedad → percepción (borrador, ajustar tras inspeccionar el GLB)

| Característica (medida) | Propiedad visual (diseñada) | Percepción buscada |
| --- | --- | --- |
| Graves (bass) | Balanceo y respiración del cuerpo | Peso, presencia |
| Agudos (high) | Ondulación de los tentáculos | Ligereza, vibración |
| RMS | Intensidad: brillo o escala | Volumen, energía |
| Silencio | Pose de reposo suave | Calma, el ser "duerme" |

No llamar "beat" a la energía de una banda. Solo hay beat/onset si se implementa y valida una regla de detección.

## Modelo 3D

- "The Eternal - Stylized Animated model" de Meleagors, Sketchfab, licencia **CC Attribution** (hay que acreditar).
- Usar el **GLB con textura de 1k (~8 MB)**. No añadir el de 4k. 37.3k triángulos, 16.6k vértices.
- Ruta: `src/visualizers/the-eternal/assets/modelo3d.glb` (dentro de `assets/`, nombre `modelo3d`). Se importa con `import modelUrl from './assets/modelo3d.glb?url'`. Si el archivo real se llama distinto, confírmalo mirando la carpeta `assets/`.
- Créditos visibles en la interfaz y en `CREDITS.md`: autor, enlace, licencia.
- El clip animado del modelo NO se reproduce por su cuenta: el audio gobierna la criatura (ver reglas).

## Estructura de esta carpeta

```
src/visualizers/the-eternal/
├── CLAUDE.md            este archivo
├── main.js              mi punto de entrada (copia adaptada del main.js del host)
├── index.html           copia adaptada (main.js usa los ids de sus controles)
├── the-eternal.js       mi createVisualizer (carga el GLB, escena, mapeos visuales)
├── rust/                MI crate Rust (Cargo.toml + src/lib.rs, con tests)
├── assets/              modelo3d.glb (el GLB de 1k)
├── CREDITS.md
├── AI-USE.md
└── README.md            qué copié del host, por qué, cómo ejecutar y probar
```

## Regla principal: no tocar el host

- **Todo mi código va en esta carpeta.** No edites archivos base del proyecto (`src/main.js`, `src/audio.js`, `src/features.js`, `src/rhythm.js`, `src/clocks.js`, `src/style.css`, `src/visualizers/tidal-orrery.js`, `rust/`, `index.html`, `package.json`, `vite.config.js`, `public/`, `test/`, `.github/`).
- Si necesito cambiar algo del host: **cópialo aquí** y modifica la copia, ajustando las rutas de import.
- Lo que no cambio se **importa** con rutas relativas (`../../audio.js`, `../../features.js`, `../../rhythm.js`, `../../clocks.js`, `../../style.css`), sin copiarlo.
- Si algo parece exigir tocar un archivo fuera de esta carpeta, **para y pregúntame** antes.
- Cada archivo copiado se anota en `README.md` con el motivo (es una pregunta posible en la defensa).

## Contrato del visualizador (confirmado en la documentación del repo)

```js
export function createVisualizer({ scene, THREE, features, options }) {
  // crea UN solo grupo raíz y lo añade a scene
  return {
    update({ values, time, motionTime, delta, reducedMotion }) {},
    resize({ width, height, pixelRatio }) {},
    dispose() {}, // idempotente: seguro llamarlo dos veces
  };
}
```

- `features`: rms, bass, mid, high en 0..1, más bpm y beatPulse. No mutarlo.
- `time`: segundos de pista. `motionTime`: reloj de movimiento autoral. **Usar `motionTime` para el movimiento de reposo**, no `time` (que se para en pausa). `delta`: segundos por frame, acotado.
- El host es dueño de: audio, `AudioContext`, bucle `requestAnimationFrame`, cámara, fondo, renderer, controles y transporte. **No** crear otro rAF, otro AudioContext, ni cambiar fondo o cámara.
- `scene` es compartida: solo crear y retirar mi propio subárbol.
- `dispose` libera geometrías, materiales, texturas, mixers y listeners propios una sola vez.

## Reglas del Rust (mi kernel)

El kernel del profesor usa funciones `extern "C"` con escalares `f32`, sin estado global y sin dependencias. Mantener ese estilo:

- `#[unsafe(no_mangle)] pub extern "C" fn nombre(...) -> f32`.
- Estado explícito: quien llama pasa el valor anterior.
- Entradas NaN, infinito o fuera de rango se tratan como silencio. Salidas siempre finitas y acotadas.
- Tiempo en **segundos**, no en frames: el mismo resultado a 30 y a 144 Hz.
- Piezas previstas: `envelope(previous, input, delta, attack_s, release_s)` (sube rápido, baja despacio), mapeos acotados de la criatura y, opcionalmente, un muelle amortiguado para los tentáculos.
- Silencio → reposo definido, sin saltos. Seek o reinicio → mi `main.js` reinicia también mis estados (como hace `clearHistory()` en el host).
- Cada rango "Designed" se documenta en un comentario junto a la función.
- Tests nativos obligatorios en el propio `lib.rs`: entradas hostiles, silencio, invariancia de frecuencia de refresco, sin sobreimpulso. Más un script de frontera Wasm propio (patrón de `test/wasm-boundary.mjs`).
- Mi `main.js` carga **mi** `.wasm` y comprueba **mis** exports por nombre. Cómo se sirve y se construye mi `.wasm` es una decisión pendiente (ver abajo).

## Reglas del 3D y la animación

- Oclusión real por depth test; composición espacial propia: campo de estrellas instanciado con profundidad, niebla, iluminación.
- El audio gobierna la criatura: usar el `AnimationMixer` solo como base y modular peso, velocidad o tiempo, o mover huesos directamente. Pausa, seek y reinicio deben dejar la pose reproducible.
- El GLB se carga **de forma asíncrona**: `createVisualizer` devuelve el objeto enseguida y añade el modelo al cargar. Estado visible de "cargando" y de error. `dispose()` debe ser seguro aunque la carga no haya terminado.
- Movimiento reducido: criatura casi quieta, luz y color responden al sonido, sin deriva de cámara ni ondulación fuerte.
- Rendimiento: pixel ratio máximo 1.5 (ya lo impone el host). Presupuesto orientativo: p95 del intervalo de frame ≤33.3 ms a 1280×720. Fallback de rendimiento (menos estrellas, sin sombras, menor pixel ratio), automático y forzable. Crear geometría y materiales una sola vez, nunca por frame.

## Accesibilidad y estados

- Teclado, etiquetas, estado visible y errores legibles. Los controles y atajos del host (Espacio, L, M, flechas, R, ?) deben seguir funcionando en mi copia.
- Si falla WebGL, Wasm, el audio o la carga del GLB, mostrar un mensaje claro. No dejar la consola con errores.

## Pruebas (mínimo exigido)

- Mapeo (Rust nativo y frontera Wasm).
- Silencio.
- Entrada inválida o caso de fallo (NaN, GLB que no carga).
- La interacción más importante (transporte: play, pausa, seek, reinicio).
- `dispose` doble y recursos liberados.

Antes de dar algo por terminado: `npm test` y `npm run build` desde `web-foundations/private/x1-vertical-slice`.

## Decisiones tomadas (2026-12-04, fase A1)

1. **Wasm:** script propio en mi carpeta que compila mi crate y copia el `.wasm` dentro de `the-eternal/`; `main.js` lo importa con `?url` de Vite. No se toca `package.json` ni `public/`.
2. **Punto de entrada:** `vite.config.js` propio en mi carpeta (root = mi carpeta) para dev y build (`npx vite --config src/visualizers/the-eternal/vite.config.js`).
3. **Copiar/importar:** copio `main.js` e `index.html`, y añado un CSS propio (estética alienígena, distinta del host) que se carga después de `../../style.css`. `audio.js`, `features.js`, `rhythm.js` y `clocks.js` se importan.
4. **Ramas:** una por fase, encadenadas: `the-eternal-a1` → `the-eternal-a2` (desde a1) → `the-eternal-a3` (desde a2). Commits pequeños, uno por paso verificado.
5. **Mapeo base:** graves → respiración y balanceo (Head_1..3 y raíz); agudos → ola en las cadenas `Tentacle.*`; RMS → brillo emisivo de ojos y `Sun`.
6. **Animación:** antes de elegir, implementar 3-4 **presets** intercambiables en directo con un `<select>` nativo etiquetado y sin saltos al cambiar. Todos comparten la base (clip del autor lento + offsets de huesos) y son deterministas en pausa, seek y reinicio. Silencio → reposo; movimiento reducido → amplitud mínima. La tabla de presets va en pantalla o en el README. **Cuando elija uno, se borran los demás del código y se anota aquí cuál y por qué descarté el resto.**
7. **Rust A1:** envolvente más mapeos, que **no** pueden ser simples estiramientos lineales como `aperture` o `core_scale`. Llevarán curvas no lineales (poca reacción con sonido suave y mucha con sonido fuerte) y una función de ola para los tentáculos con fase y distancia al cuerpo. El muelle se deja para A2. Antes de escribirlas, explicarme cada función en lenguaje sencillo y en qué se diferencia de las del profesor.
8. **GLB:** renombrar `assets/mode3d.glb` → `assets/modelo3d.glb` (hecho) y versionarlo (8,9 MB).
9. **PR:** destino `main` (del repo del profesor, desde mi fork). Sin push ni PR hasta que yo lo pida.
10. **Presets:** aprobada la lista de 4 (Respiración, Ondulación, Pulso, Balanceo). Ninguno elegido todavía.
11. **Rust A1:** aprobadas `envelope`, `shape`, `tentacle_wave` y `glow`. El plan de 8 pasos está aprobado.
12. **Entorno:** Rust 1.100.1 instalado con rustup (más `wasm32-unknown-unknown` y clippy) y Chromium de Playwright. `npm test` del host en verde (Rust 4, unit 13, Wasm ABI, e2e 8).
13. **Skills (Paso 0):** `ub-mode` e `i-have-adhd` instaladas el 2026-12-04 en `~/.claude/skills/`, en los commits fijados. Las cabeceras están verificadas y las he leído enteras. Choques con este archivo, donde **manda este archivo**: `ub-mode` pide "push to the main line" (no: no hay push sin que yo lo pida), crapper/dryer/mutator (no se instalan sin preguntar; se usan `cargo test`/`cargo clippy`/`npm test`) y "Worktree Cleanup… reclaim the disk" (no se borra nada sin preguntarme). En `i-have-adhd`, cuando pida una explicación del Rust, va completa.
14. **Interfaz (2026-12-04):** se diseña **después** de ver la criatura (paso 5b, entre el 5 y el 6). Sin "ventanita" ni panel lateral: el canvas ocupa toda la pantalla y el espacio del modelo es la interfaz. Los controles son **planetas 3D fijos a la cámara (HUD)**, a una profundidad fija, con un **botón 2D real encima** de cada uno (accesible con teclado y lector de pantalla). **Todas** las funciones actuales se conservan (transporte, pista, ajustes, info/ayuda/medidores/correspondencias/créditos) y llaman a lo mismo: solo cambia la forma. Seek: barra 2D fina abajo. El CSS del paso 4 es provisional.
15. **Criatura (paso 5):** aprobada tal cual (tamaño, luz, estrellas). Recordatorio firme: **nada de ventana**; la página entera es el espacio del modelo (ver 14).
16. **Idioma:** la interfaz se queda en **inglés** (como `audio.js` del host). **Futuro, fuera de A1/A2/A3:** traducción al español si da tiempo; no se planifica dentro de ninguna fase.
17. **Planetas (paso 5b):** 4 planetas por grupo. **Play/pausa** es el grande y no tiene panel. **Pista**: archivo, tono de prueba y Thais. **Ajustes**: volumen, mute, loop, caída, movimiento reducido, cámara y reset. **Info**: ayuda, medidores, correspondencias y créditos. Reacción: solo un brillo suave con `glow` y giro lento, sin moverse de sitio. Móvil: fila abajo, sobre la barra de seek. **Paneles: prueba con un estilo distinto en cada planeta** (cristal, holograma y panel inferior) y, tras mi feedback, me preguntas y elegimos uno.
18. **Modo nave (2026-12-04, fase A2):** el usuario está dentro de una nave. Cuando suena la música, la nave dispara sola a la criatura; cada impacto la sacude "como si le doliera", así que se mueve con el ritmo. El modo se puede **desactivar** para ver solo a la criatura reaccionando a la música. El HUD de la cabina muestra los parámetros del host (energía, graves, medios, agudos, BPM, relojes). **Futuro (A3, si da tiempo):** apuntar a una parte del cuerpo para que esos disparos afecten más.
19. **Disparo:** en cada **onset de graves** del `BeatTracker` del host (`rhythm.js`: subida brusca de graves, ≥ 0,2 s entre onsets). Se llama "onset", nunca "beat", y se valida con un test. **Arma: ambos**: láser instantáneo que impacta en el mismo frame del onset, más balas decorativas con la energía (RMS). El daño se aplica siempre en el onset.
20. **Movimiento:** WASD orbita apuntando (A/D rodean, W/S acercan y alejan, la nave siempre mira a la criatura). **Space sube y Shift baja, solo en modo nave**; en ese modo Play/Pausa pasa a **P** (y al botón). Sin modo nave, Space vuelve a ser Play como en el host. **Excepción justificada** a la regla de conservar los atajos del host: solo aplica con el modo nave activo.
21. **Cabina:** HUD holográfico (imagen 1) y HUD de caza minimalista (imagen 3), los dos de momento (prueba, se elige uno después), más la cabina 3D **"Spacefighter Cockpit (Wasp Interdictor)"** de Comrade1280, CC BY 4.0, 4,5 MB, ~28k triángulos (`assets/spacefighter_cockpit_wasp_interdictor.glb`). Descartada la "New Futuristic Combat Jet Cockpit (Wip-1)" de 3DHaupt: CC BY-NC, 19,5 MB, ~453k triángulos y vidrio con transmisión (riesgo de rendimiento); se movió a la Papelera y no se versiona.
22. **Impacto:** sacudida del cuerpo, latigazo de los tentáculos y destello en el punto del impacto; se recupera en ~0,4 s con la envolvente de Rust. **Con barra de vida**, que baja con los impactos y se regenera en silencio.
23. **Fases:** **A1** = base (lo que ya hay) + presets de movimiento: la criatura reacciona sola a la música. **A2** = modo nave completo (cabina, WASD, disparos en onsets, impactos y vida). **A3** = pulido, rendimiento y, si da tiempo, apuntar a partes del cuerpo.
24. **Interfaz de A1 = HUD de cabina sin nave.** Se **descartan los planetas** (commit local `8355296`, nunca subido; motivo: el concepto pasa a ser una cabina). A1 usa el HUD a pantalla completa (holográfico y de caza, en prueba) con todos los controles y medidores del host, sin cabina 3D, WASD ni disparos. En A2 la nave se monta sobre el mismo HUD. Se reutiliza del paso 5b lo que sirva (pantalla completa, lógica de paneles, barra de posición).
25. **Estilos de HUD (2026-12-09):** se quedan **los tres**, intercambiables en directo desde Settings → HUD style: **Fighter** (caza monocromo verde, **por defecto**), **Holographic** (cian) y **None** (sin HUD: solo pestañas, Play, posición, estado y créditos CC BY). Reset (R) no cambia el estilo. Sustituye a la "prueba" de la decisión 21.
26. **Universo al ritmo (2026-12-09): pulso y brillo.** En cada onset de graves (`beatPulse` del host, pasado por mi `envelope`: 0,02 s / 0,3 s) el campo de estrellas se encoge hasta un 6 % y vuelve. La energía hace brillar las estrellas (0,55 → 1,4) y los agudos las hacen titilar (±45 %, con fase propia por estrella y repetible). Con movimiento reducido no hay pulso ni titileo, solo brillo. Es **independiente** de la criatura: objeto y código propios.
27. **Cámara (2026-12-09):** se queda la órbita con límites del host hasta A2; el movimiento libre llega con el modo nave.
28. **Calibración (2026-12-09):** la música real llega baja (Thais al 70 %: energía máx. ≈0,17, agudos máx. ≈0,05), así que hay una **ganancia de entrada Designed** antes de las curvas de Rust: energía ×4, agudos ×12. Sin ella, `glow` (ojos) se quedaba fijo en 0,2 y las estrellas no reaccionaban. El analizador del host lee después del volumen: bajar el volumen apaga las reacciones.
29. **Botón Universe (2026-12-09):** botón en la barra del HUD (`aria-pressed`, atajo **U**) que apaga el movimiento del universo para fijarse solo en la criatura: estrellas sin giro, sin pulso, sin titileo y con brillo de reposo. El giro se congela donde esté, sin saltos. Reset (R) lo vuelve a encender.
30. **Presets más exagerados (2026-12-09):** el usuario pidió más movimiento en todos. Se duplicaron las amplitudes: respiración +12 %, inclinación 0,25 rad, Sun ×2, brillo ×2,5, balanceo ±0,4 rad, anillos ±0,9 rad, giro de cabeza ±0,6 rad, ola a 4 rad/s. También se bajaron los umbrales y las curvas de los presets (knee 0,03–0,05, gamma 1,1–1,3), para que la música real los active más. La ola por hueso sigue topada en ±0,6 rad por Rust.
31. **Preset Arms (2026-12-09):** el favorito del usuario hasta ahora es **Pulse**, y pidió un preset que moviera más los brazos. Nuevo **Arms**: en cada **onset de graves** (beatPulse del host) los dos brazos de arriba dan una **palmada** (1 rad hacia dentro; izquierdo +Z, derecho −Z, medido en el GLB). Con la **energía**, los **cuatro brazos se estiran** a la vez: los de arriba se abren 0,6 rad y los de abajo se levantan 0,6 rad (+X). Huesos: `DEF-upper_arm.L/.R` (arriba) y `DEF-upper_arm.L.002/.R.002` (abajo), que deforman la malla.
32. **Pulgares de Arms (2026-12-09):** el usuario vio los pulgares quietos al dar la palmada. Causa: en el rig Rigify los pulgares cuelgan de la cadena **ORG** (`ORG-upper_arm > ORG-forearm > ORG-hand`), no de la **DEF** que se giraba. Arreglo: cada brazo DEF gira junto a su ORG gemelo (mismo padre y misma articulación, pero otros ejes) aplicando **el mismo giro visto desde el padre** (P = q_def · giro · q_def⁻¹; q_org ← P · q_org). Así la mano entera se mueve como una pieza. Test: el pulgar queda a < 1e-5 de la mano con palmada, con estiramiento y con los dos a la vez.
33. **Presets definitivos (paso 7, 2026-12-09):** quedan **tres** elegibles en Settings → Movement preset: **Pulse**, **Arms** y **Pulse + Arms** (**por defecto**). Los tres llevan el **aleteo de vuelo** de los tentáculos con `tentacle_wave`: **1 aleteo completo cada 2 golpes** del BPM del host (fase integrada en `presets.js`: π·BPM/60 rad/s; sin BPM válido, 0,4 vueltas/s) y fuerza de la energía con caída lenta (1,5 s), para que cada aleteo se termine. **Descartados y borrados:** Breath (respiración: poco visible), Ripple (ola por agudos: el usuario prefería el aleteo a 2 tiempos, que reutiliza su `tentacle_wave`) y Sway (balanceo y giro de cabeza). Con ellos se quitaron los canales breathe, sway y turn, los anillos y la inclinación de cabeza.
34. **Entrega A1 (2026-12-09):** PR **#3** a `main` del profesor, desde la rama `the-eternal-a1` de mi fork: https://github.com/ruvebal/rust-wasm-music-visualizer/pull/3 . Lo abrí yo desde el navegador (no hay `gh` instalado). A2 sale de `the-eternal-a1` en una rama nueva, `the-eternal-a2` (decisión 4).
35. **Ramas (2026-12-09):** `the-eternal-a1` se fusionó en mi `main` local con fast-forward, y **`the-eternal-a2` sale de `main`** (no de a1 como decía la decisión 4; el contenido es el mismo). Nada de esto está subido.

### Fase A2: modo nave (decisiones del 2026-12-09)

36. **Vida a 0 → se enfurece:** unos segundos de furia (brilla en rojo, movimientos exagerados, el universo late más fuerte) y después la vida se recupera del todo. Es eterna: nunca "muere" ni se para la música.
37. **Entrar y salir:** botón **Ship** en la barra del HUD y atajo **N**. Al abrir la página el modo nave está **apagado** (se ve la criatura como en A1).
38. **Blanco de los disparos:** en cada onset, una parte **al azar pero repetible** (secuencia con semilla): cabeza, cuerpo, uno de los 4 brazos o un tentáculo. La misma canción da los mismos impactos y reacciona la parte golpeada. Prepara el "apuntar a una parte" de A3.
39. **Rust A2:** `spring(pos, vel, target, delta, stiffness, damping)`, un muelle amortiguado para el retroceso y la inercia de la nave, estable a 30 y 144 Hz. Y `health(prev, damage, delta, regen)`, acotada a 0..1. Las dos con tests nativos y de frontera Wasm.
40. **Vuelo:** distancia 5–14, altura de −4 a +6 respecto a la criatura, giro completo. Inercia suave con el muelle de Rust; nunca se atraviesa la criatura.
41. **Balas:** trazadoras de neón desde los dos cañones (más con la energía, máx. ~10/s, una geometría instanciada), además del láser instantáneo en los onsets.
42. **Seguridad:** máximo **3 destellos por segundo** y nunca destellos a pantalla completa. Con movimiento reducido: sin sacudidas de cámara ni destellos, láser fino sin parpadeo y balas lentas. Se documenta en el README.
43. **HUD en modo nave: ambos.** El HUD 2D (Fighter/Holographic/None) sigue por encima de la cabina 3D, con la **barra de vida** arriba en el centro (accesible). Además, las **pantallas de la cabina** muestran un resumen (vida y BPM) con una textura de canvas.
44. **Mira (2026-12-09):** más pequeña. En modo nave va **proyectada en el cristal de la cabina** (objeto 3D sobre el vidrio, del color del estilo de HUD) en lugar del dibujo plano; fuera de la nave sigue la 2D, más pequeña.
45. **Mirar dentro de la cabina:** con el ratón, **arrastrar gira la cabeza** (±70° a los lados, ±40° arriba/abajo) y **al soltar vuelve sola al frente** con el muelle de Rust. La nave sigue apuntando a la criatura: el ratón solo mueve la cabeza. Para esto, la cabina va pegada a **la nave** y no a la cámara: la cámara es la cabeza dentro de la nave.
46. **Palanca:** se inclina según la velocidad real de la nave (A/D a los lados, W/S adelante/atrás, con la inercia del vuelo).
47. **Luz de la cabina:** el interior se veía muy oscuro. Se añade una luz interior suave, de corto alcance, que no ilumina a la criatura.
48. **Pestañas en modo nave:** tapaban la palanca. En la nave se ven más pequeñas (82 %) y semitransparentes (35 %), y se encienden al pasar el ratón o al enfocarlas con el teclado.
49. **Punto de mira = torso real:** la nave apuntaba al centro de la caja del modelo, que desde la espalda cae fuera del cuerpo (lo vio el usuario). Ahora apunta al punto medio entre los huesos del cuerpo y de la cabeza, seguido con el muelle de Rust.
50. **Cañones visibles (2026-12-09):** el usuario veía que el láser "salía de la nada". Ahora hay dos cañones finos a los lados del cristal, con un anillo cian en la punta, y la boca de cada uno es exactamente donde nace el rayo. Al disparar hay un fogonazo en la boca (0,25 s) y una luz cian de 3 m que ilumina la cabina, pero **solo si el disparo lleva destello** (como mucho 3 por segundo). Con movimiento reducido hay brillo, sin luz.
51. **Cañones unidos al casco:** flotaban separados de la nave. Ahora están asentados sobre el borde del casco: medido en el GLB, el casco llega a |x| ≈ 0,5 con el borde a y ≈ −0,2. Los cañones van en x = ±0,58, y = −0,18, con un soporte hasta x = ±0,42.
52. **Vista exterior (prueba):** tecla **V** y botón **View** alternan entre cabina y vista **detrás y arriba** de la nave (arrastrar la rodea y al soltar vuelve detrás). El exterior es **solo la cápsula** (cabina, cañones y brillo de motor). Va en un módulo aparte (`exterior.js`) **fácil de quitar** si al usuario no le convence.
53. **Nave iluminada (2026-12-09):** desde fuera la cápsula se veía oscura. Había dos causas: sus materiales son metálicos y sin mapa de entorno reflejaban negro, y las luces exteriores eran débiles (decay 2). Ahora tiene un **mapa de entorno (RoomEnvironment → PMREM) solo para la nave** (cabina y cañones; la criatura no cambia), que además aclara el interior de la cabina, y dos luces exteriores fuertes (160 y 90) de 7 m de alcance, encendidas solo en la vista exterior. La criatura queda a ≥ 9 m de ellas.
54. **Vista exterior descartada (2026-12-09):** al usuario no le gustó cómo se veía la cápsula desde fuera. Se quitó entera (`exterior.js`, su test, el botón View, la tecla V y las luces exteriores). Se queda el **mapa de entorno de la nave** (decisión 53), porque aclara la cabina por dentro. Motivo para el AI-USE: propuesta de la IA probada y rechazada por el usuario tras verla.
55. **Impactos, vida y furia (paso 5 de A2):** cada láser quita 0,06 de vida (`health` de Rust) y empuja la parte golpeada con un muelle que rebota (`spring`, 3 Hz, amortiguación 0,3). La vida se regenera a 0,02/s con música y a 0,12/s en silencio. A 0 empieza la **furia** (4 s, sin daño, se apaga en el último segundo): la criatura se tiñe de rojo, brilla más, exagera sus movimientos ×1,6 y el universo late el doble. Después la vida vuelve llena. Hay un destello en el punto del impacto, que respeta el tope de 3 por segundo. Seek, R o salir de la nave reinician el combate.
56. **Fallo encontrado: los materiales de la criatura son UNLIT** (`KHR_materials_unlit` → `MeshBasicMaterial`, sin emisivo ni luces). El brillo de ojos y Sun (`glow`, desde A1) **nunca se había visto** con el modelo real: se buscaban materiales con emisivo y la lista quedaba vacía. Los tests usaban un material falso con emisivo y las mediciones miraban los valores, no la pantalla. Ahora, en materiales unlit, el brillo y la furia actúan sobre su **color** (que multiplica la textura), y hay tests con un material unlit como el real. Se quitó la luz roja de la furia, que con materiales unlit no hacía nada.
57. **Mega explosión y rojo progresivo (2026-12-09, pedido del usuario):** al perder toda la vida hay una **mega explosión** desde el torso: 420 chispas de colores que salen y frenan, una onda expansiva en anillo (radio máx. 4,5 < 5, la cámara nunca queda dentro), un núcleo de luz (radio máx. 2,2, nunca a pantalla completa) y una sacudida de cámara corta (≤ 0,18, 0,7 s). Justo después, la furia. Con movimiento reducido: el 25 % de las chispas, sin sacudida y núcleo suave. **Más roja con cada disparo:** rojo = 0,9 × vida perdida + 0,6 × golpe de rojo (dura 0,3 s por impacto); en furia, rojo completo.
58. **Crece al perder vida (2026-12-09, pedido del usuario):** de ×1 con la vida llena a **×2 en la explosión**; en la furia se queda ×2 y al recuperar la vida encoge suave (`envelope` de Rust: crece en ~0,25 s, encoge en ~1 s). Escala alrededor del centro de su modelo, así no se desplaza (de paso se corrigió un pequeño desplazamiento que ya producía el pulso). A la distancia mínima de 5, con ×2 llena casi la vista, pero la nave sigue fuera.
58b. **Entrega A2 (2026-12-09):** PR **#4** a `main` del profesor desde `the-eternal-a2` (lo abrí desde el navegador): https://github.com/ruvebal/rust-wasm-music-visualizer/pull/4 . Mientras el #3 (A1) no se integre, el #4 muestra también los commits de A1. A3 sale de `the-eternal-a2`.

### Fase A3: contraataque de la furia (decisiones del 2026-12-09 y 10)

59. **Contraataque (A3):** durante la furia, la criatura **lanza sus propios planetas** contra la nave. Son los del modelo: los planetas `Sphere.*`, mallas rígidas que cuelgan del rig, se desprenden, vuelan y vuelven a su órbita. El jugador los **esquiva** volando (WASD, Space/Shift). **3 corazones:** cada impacto quita **medio corazón** y deja la nave **aturdida** ~1,5 s: la vista se tambalea con un giro suave (sin destello), los mandos van más lentos y el borde de la pantalla se tiñe de rojo. Con movimiento reducido, solo el borde rojo. **Sin corazones → pantalla de derrota** ("Defeated", con el tiempo aguantado y un botón para volver a empezar). Riesgo anotado: sacar mallas del rig y devolverlas sin saltos (resuelto en la 60). La música sigue sonando en la derrota (decisión 62). A3 mantiene además el rendimiento (respaldo automático y medición con GPU) y, si da tiempo, apuntar a partes del cuerpo.
60. **Planetas lanzables (investigación A3):** los planetas que orbitan la cabeza son **7 islas separadas de 153 vértices dentro de la malla `Object_168`**, cada una pegada al 100 % a un hueso animado: `Ring_1..5` (6 planetas) y `Sun` (1). Las 64 `Sphere.*` son polvo de galaxia lejano. **Paso 1 hecho:** `planets.js` las separa al cargar en mallas propias, hijas de su hueso y en su sitio exacto (desvío medido en el navegador: 0,0016 frente al skin; capturas antes/después idénticas). Fallo encontrado: con las matrices del grupo de la criatura sin recalcular, se desplazaban ~0,4; se arregla recalculando padres e hijos antes de medir (test que lo reproduce).
61. **Lanzamiento:** durante la furia, **un planeta por cada onset de graves**, apuntado a donde está la nave **en ese momento** (no persigue). Tarda **~0,8 s** en llegar (difícil; con movimiento reducido, ~2 s). Al acabar la furia los planetas vuelven a su sitio.
62. **Derrota:** sin corazones aparece "Defeated" **encima, con la escena congelada y oscurecida, y la música sigue sonando**. Muestra el **tiempo aguantado en la nave y las furias provocadas**, y el botón **"Try again"** (con foco): 3 corazones, criatura con la vida llena y la canción sigue donde iba.
63. **Corazones:** en el HUD, junto a la vida de la criatura (accesible: "Hearts 2.5 of 3"), y en el monitor de arriba de la cabina.
64. **Rendimiento:** **automático + selector**. Mide el p95 del intervalo de frame durante unos segundos; si pasa de 33 ms baja un nivel: Alta → Media (menos estrellas y chispas, pixel ratio 1) → Baja (todavía menos, pixel ratio 0,75, sin trazadoras). En Settings, "Quality": Auto / High / Medium / Low, para forzarlo.
65. **Contraataque hecho (paso 2 de A3):** `counterattack.js` (solo lógica) más `planets.js` (soltar y devolver las mallas). Detalles: en vuelo los planetas **crecen ×3** para verlos venir (aprobado por el usuario; radios reales 0,03–0,08). Si fallan, siguen de largo hasta 1,6 veces el viaje y vuelven a casa en 1 s, sin esperar al final de la furia. **Al chocar se deshacen** (invisibles) y reaparecen en su órbita: en la primera prueba, el planeta atravesaba la cámara y tapaba toda la pantalla. Tras un impacto, la nave no recibe más daño durante los 1,5 s de aturdimiento. El choque mira el tramo recorrido en cada frame, así que el resultado es el mismo a 30 y a 144 Hz. Probado en el navegador con Thais: furia → planetas → 2,5 y 2 corazones.
66. **Aturdimiento hecho (paso 3 de A3):** durante 1,5 s tras un impacto, los mandos van al 40 % (`slow` en `flight.js`), la vista se tambalea con un giro de ±0,12 rad a 1,2 Hz que se apaga con el aturdimiento (`stunWobble`, 0 con movimiento reducido) y aparece un borde rojo con degradado cuya opacidad baja de 1 a 0 sin parpadear (decorativo, `aria-hidden`).
67. **Cambios del usuario tras el paso 3 (2026-12-09):** los planetas van **más despacio**: llegan en **1,4 s** (antes 0,8; con movimiento reducido, 2,5 s). **Dos seguidos:** el segundo no afecta, gracias a los 1,5 s sin daño tras un impacto (ya funcionaba así; ahora hay un test). **La furia es un momento de defensa:** la nave **no dispara** (ni láser ni trazadoras), solo se mueve para esquivar. Sustituye al "~0,8 s" de la decisión 61.
68. **Corazones y derrota hechos (paso 4 de A3):** en el HUD, bajo la vida de la criatura, "Ship ♥♥♥" con relleno lleno, medio o vacío, del color del estilo (rojo con 1 o menos) y accesible (`role="img"`, "Hearts 2.5 of 3"). En el monitor de arriba de la cabina: corazones dibujados y "2.5/3". "Defeated" es un `<dialog>` modal nativo: el foco va a Try again, Escape no la cierra (y si el navegador la cerrara, cuenta como Try again) y las teclas del juego no actúan detrás. Muestra el tiempo aguantado (lo cuenta `counterattack.js`) y las furias de esta partida. La escena se congela (se sigue dibujando, pero nada se mueve) y la música sigue. Atajo `window.eternalDefeat()` solo con `?test=1`, para el e2e.
69. **Rendimiento hecho (paso 5 de A3):** `quality.js` (solo lógica) mide el p95 del intervalo de frame en ventanas de 3 s. La primera ventana es de calentamiento y no cuenta. En Auto, por encima de 33,3 ms baja un nivel y nunca sube solo. **High:** pixel ratio 1,5 y todo. **Medium:** 1, la mitad de estrellas y chispas. **Low:** 0,75, un cuarto, sin trazadoras. Las estrellas y las chispas se reducen con `InstancedMesh.count`, sin geometría nueva. No hay sombras que quitar: la escena no usa ninguna. Settings → Quality (Auto / High / Medium / Low) con estado "Medium (auto)" o "(forced)"; el p95 se ve junto a los FPS. Los e2e fijan High, porque Chromium sin GPU va a unos 6 FPS (allí Auto baja a Low en ~10 s, comprobado). **Pendiente:** que el usuario mida con su GPU real (tabla en el README, paso 6).
70. **Las trazadoras hacen un poco de daño (2026-12-09, pedido del usuario):** antes eran solo decoración (decisiones 19 y 41). Ahora cada trazadora que **llega** al cuerpo quita **0,005** de vida (el láser quita 0,06), sin retroceso ni golpe de rojo, y nada durante la furia. Coste aceptado: el daño total ya no es exactamente repetible (depende de la energía y de los frames). Medido con Thais: la furia llega a los ~28 s de pista, casi igual que antes (canción suave: 39 trazadoras ≈ 0,2 de vida).
71. **Entrega A3 (2026-12-10):** PR **#6** a `main` del profesor desde `the-eternal-a3` (lo abrí desde el navegador, con el mismo formato que #3 y #4, en español): https://github.com/ruvebal/rust-wasm-music-visualizer/pull/6 . Mientras #3 y #4 no se integren, el #6 muestra también sus commits. Queda pendiente la medición con GPU real.

## Decisiones pendientes (no asumir, preguntarme)

Ninguna por ahora (la barra de vida a 0 quedó resuelta en la decisión 36).

## Cómo trabajar conmigo

- Idioma: comentarios y documentación en español; nombres técnicos en inglés.
- Cambios pequeños y verificables. Tras cada paso, ejecuta los tests y cuéntame qué has comprobado.
- **No hagas `git push` ni abras PR sin que yo lo pida.** Commits pequeños en mi rama de trabajo, nunca en `main`.
- No inventes APIs del host: confírmalas leyendo el código.
- Explícame el Rust (tipos, contrato acotado, test asociado) para que lo pueda defender oralmente en dos minutos.
- Los números de línea de la guía del profesor pueden estar desfasados: confía en el código.

## Declaración de uso de IA (AI-USE.md)

Cada sugerencia tuya que yo **acepte, modifique o rechace** se registra en `AI-USE.md` con: herramienta, qué propusiste, qué decidí y cómo lo verifiqué. No vale "usé IA" a secas. No incluir credenciales, grabaciones privadas ni código de otras personas. No dar por buenas estadísticas de rendimiento ni citas sin verificarlas.

## Defensa individual (dos minutos): lo que debo poder contar

1. Qué experiencia quería crear (oyente, característica musical, metáfora espacial).
2. Qué aportó Rust (función, tipos, contrato acotado, prueba).
3. Quién gestiona interfaz, tiempo de audio y renderizado (archivos e interfaces concretos).
4. Qué alternativa descarté (coste o riesgo): por ejemplo, textura 4k frente a 1k, o reproducir el clip del modelo frente a que lo gobierne el audio.
5. Qué falla en un dispositivo débil y cuál es el respaldo.
6. Qué sugerencia de IA modifiqué o rechacé, y cómo lo verifiqué.
