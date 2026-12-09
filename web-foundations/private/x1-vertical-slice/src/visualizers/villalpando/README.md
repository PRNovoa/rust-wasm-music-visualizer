# Campo de trigo — Villalpando / X1

**Alejandro Blanco Rodríguez** · Front End II · UDIT · Reto "Hacer visible el sonido"

Un campo de trigo de Tierra de Campos, en la carretera de Villamayor de Campos a Villalpando (Zamora), que **es el instrumento**. Los graves son el viento que dobla el trigo, el volumen manda olas que cruzan el campo y los agudos encienden las espigas o, de noche, hacen titilar las estrellas. El campo también se toca: la mano aparta el trigo, las teclas 1–4 llaman a los cuatro vientos de la zona (cierzo, solano, ábrego y gallego), el doble clic suelta una ráfaga, los golpes fuertes cruzan el campo y los muy fuertes sacan a las palomas de los palomares. Con «Just sown», la canción hace madurar el trigo de verde a dorado. Mientras tanto pasa un día de julio: el sol sigue su recorrido real sobre Villalpando, se pone detrás del pueblo y de noche salen la luna llena, las estrellas y las luces de los pueblos.

Construido sobre la plantilla X1 / Tidal Orrery (Vite + JavaScript + Rust sin dependencias compilado a Wasm + Three.js). La orrery se conserva como referencia en `src/visualizers/tidal-orrery.js`, con sus pruebas.

## Cómo ejecutarlo

Desde esta carpeta (`src/visualizers/villalpando`), con Node 22.12+ y Rust con los targets `wasm32-unknown-unknown` y `wasm32-wasip1`:

```bash
npm ci
npm run dev          # compila el núcleo Rust a Wasm y abre la página
npm test             # Rust + unitarias + frontera Wasm + navegador
```

Las pruebas de Rust se compilan a WASI y se ejecutan dentro de Node (`scripts/wasi-runner.mjs`), porque Windows bloquea el ejecutable de pruebas nativo. Las pruebas de navegador necesitan WebGL de verdad: `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e` usa el Edge instalado.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `src/visualizers/campo-de-trigo.js` | Módulo propio: trigo instanciado doblado en el sombreador (viento, olas, mano, ráfagas, madurez y siega), carretera, señales, carteles, palomares, pueblos, coche y `dispose()` |
| `src/visualizers/cielo.js` | Sol con su recorrido real de julio en Villalpando, cielo físico (Preetham) con noche y hora azul, luna, estrellas, Vía Láctea y luces de los pueblos |
| `src/visualizers/palomas.js` | Bandada que sale de un palomar, da vueltas sobre el campo y vuelve |
| `src/main.js` | Conecta audio, Rust y escena: transporte, teclado, mano, vientos, estaciones, «What moves what», hora del día, micrófono y diagnóstico (`?test`) |
| `src/field-sounds.js` | Susurro del trigo, ráfagas y alas, hechos con ruido filtrado y fuera del analizador |
| `src/microphone.js` | Entrada opcional del micrófono, solo al analizador, nunca a los altavoces |
| `rust/src/lib.rs` | `smooth`, `wind`, muelle de las espigas, `ripple`, `sunlight`, `assembly_twist`, `grow`, `hand_pressure` y `gust`, con 15 pruebas |
| `scripts/make-field-track.py` | Sintetiza la pista propia «Tierra de Campos» |
| `docs/CONCEPTO.md` | Concepto, tabla característica → propiedad → percepción, flujo de datos y predicciones comprobadas |
| `AI-USE.md` | Declaración de uso de IA |
| `CREDITS.md` | Créditos de la plantilla, el audio y el cielo |
