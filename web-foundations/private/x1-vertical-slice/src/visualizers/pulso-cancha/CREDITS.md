# Créditos de Assets y Herramientas — *El Pulso de la Cancha*

## 1. Modelo 3D (`pulso_cancha.glb` y `pulso_cancha.blend`)

- **Autoría:** Generación procedural propia creada específicamente para este proyecto mediante el script [`scripts/generate_court_pulse.py`](scripts/generate_court_pulse.py) en **Blender 4.2.3 LTS** (`bpy` + `bmesh`).
- **Dirección visual:** Escena inmersiva a pantalla completa de media cancha de baloncesto con parqué de madera de arce, pintura reglamentaria, canasta con tablero de cristal templado y red tejida blanca, gradas envolventes en tres sectores con tiras LED y 31 espectadores articulados reactivos a la música, balón de cuero granulado de 8 paneles y jugador detallado nº 23 (sin uso de modelos, marcas registradas ni texturas externas de terceros).
- **Presupuesto geométrico verificado (14.772 / 15.000 triángulos máx.):**
  - `Court_Floor` (192) + `Court_Lines` (466): 658 triángulos
  - `Arena_Bleachers` (216) + `Arena_BleacherLights` (216) + Público articulado (`Crowd_*`, 31 espectadores en 4 filas con brazos móviles): 4.784 triángulos
  - `Hoop_Structure` (260) + `Hoop_Glass` (12) + `Hoop_BoardLines` (96) + `Hoop_RimNet` (524) + `Hoop_Net` (1.152): 2.044 triángulos
  - `Basketball_Ball` (1.216, hendiduras de 8 paneles) + `Basketball_Seams` (1.312, caucho negro): 2.528 triángulos
  - Jugador articulado (`Player_*` — zapatillas, calcetines, gemelos, rodillas, pantalón, camiseta nº 23, hombros, brazos, muñequeras, manos, cabeza, pelo, cejas/ojos y cinta): 4.758 triángulos

## 2. Audio incluido

- **«Thais Theme · Owls»** (`public/audio/thais_theme_owls_v2.mp3`):
  - © 2024 **Rubén Vega Balbás & Thais Vega Egido**. Derechos cedidos expresamente para la demostración académica en UDIT.
- **Señal sintética de prueba** (`public/audio/fixture-tone.wav` y respaldo en memoria en `src/audio.js`):
  - Señal determinista generada algorítmicamente (graves, medios, agudos, mezcla y silencio) para verificación reproducible.

## 3. Software y bibliotecas

- **Three.js (`^0.180.0`)** — Licencia MIT (renderizado WebGL2, `DataTexture` procedurales de parqué y cuero, `OrbitControls`, `GLTFLoader`).
- **Rust (`edition 2024`, target `wasm32-unknown-unknown`)** — Licencia MIT / Apache-2.0 (simulación `CourtPulseSim` sincronizada al pulso sin crates externos).
- **Vite (`^7.1.7`)** — Licencia MIT (servidor de desarrollo y empaquetado estático).
- **Playwright (`@playwright/test ^1.65.1`)** — Licencia Apache-2.0 (pruebas de integración automatizadas en Chromium, solo desarrollo).
- **Blender (`4.2.3 LTS`)** — Licencia GNU GPL v3 (generación del archivo `.blend` y exportación glTF 2.0 `.glb`).
