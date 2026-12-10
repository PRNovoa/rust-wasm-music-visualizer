# Defensa: notas para las seis preguntas

Dos minutos en total: unos 20 segundos por pregunta. Cada respuesta remite a un archivo o a una medida.

## 1. ¿Qué experiencia querías crear?

Para quien escucha con atención: que vea la forma de la canción, no su volumen. Titania medita y el bosque que la rodea responde. Los graves la encienden y empujan las plantas, los medios abren el bosque y los agudos despiertan a las luciérnagas. En los grandes momentos, el bosque contiene el aliento y lo suelta. La metáfora espacial: el claro es el oído y la distancia a ella es el tiempo (el aliento llega antes a lo cercano). Detalle en [`CONCEPTO.md`](CONCEPTO.md).

## 2. ¿Qué aportó Rust?

Todo lo que no es una API del navegador. Ejemplo concreto: `Signal::advance` en `rust/src/signal.rs` recibe `[f32; 4]` (RMS, graves, medios, agudos), el tiempo de medio y el intervalo, y devuelve 64 valores acotados (`OUTPUT`). El contrato: entradas hostiles (NaN, infinitos) cuentan como silencio, nunca más de 3 destellos por segundo y ninguna reserva de memoria por fotograma en el núcleo. Pruebas: `never more than 3 flashes in any 1 s window` y `no per-frame allocation` (`test/signal.test.mjs`), más 223 pruebas nativas.

## 3. ¿Quién gestiona la interfaz, el tiempo de audio y el renderizado?

- Interfaz: `src/controls.js` (HUD, teclado, diálogo).
- Tiempo de audio: `src/audio.js`, con el `AnalyserNode` antes del volumen. Rust (`signal.rs`) decide la posición que se oye: tiempo de medio − (latencia de salida − un fotograma).
- Renderizado: `src/render.js` (WebGL2, bloom, SMAA, bandas) y `src/visualizers/night-sanctuary.js`, que solo copia valores.
- El bucle único está en `src/main.js`.

## 4. ¿Qué alternativa descartaste?

La niebla volumétrica. Daría luz real dentro de la niebla, pero cuesta en cada píxel, y la escena ya usaba unos 24 ms de GPU en la Intel UHD. Las capas aditivas cambian menos de 1 ms. Otra alternativa: el `BeatTracker` de la plantilla, sustituido por el detector en Rust (149/150 aciertos los dos, 31 frente a 50 falsos). Ver [`JUSTIFICACION-TECNICA.md`](JUSTIFICACION-TECNICA.md).

## 5. ¿Qué falla en un dispositivo más débil?

Medido en la Intel UHD integrada (versión final, 1920 × 1080): 24 FPS de media, con una pausa de 0,4–0,5 s cada ~0,7 s; a 1400 × 860, 38 FPS con pausas más cortas. No es una regresión (la 12e da lo mismo), y una página WebGL2 vacía va a 60 FPS: las pausas vienen con la carga de la escena completa (que el navegador o el controlador intervengan con esa carga no está descartado). El criterio de soporte es el equipo capaz, la RTX 2060, donde va a 60 FPS sin fotogramas lentos. Datos: [`evidence/final-audit-perf.json`](evidence/final-audit-perf.json). Mecanismo:
- Todo equipo con aceleración dibuja la misma escena; uno lento, a menos FPS y, en la Intel, a tirones.
- Un renderizador por software se rechaza con instrucciones y un botón de recarga (prueba `@software`).
- Un modelo que no llega en 120 s desactiva Play y ofrece reintentar.
- Si el escaneo falla, se sigue con el análisis en vivo.

Ver [las mediciones finales de rendimiento](evidence/final-audit.md#32-rendimiento-de-la-versión-final-medido).

## 6. ¿Qué sugerencia de IA modificaste o rechazaste?

**Pendiente del usuario.** Tiene que ser una decisión real tuya: la sugerencia, por qué la cambiaste o la rechazaste y cómo lo comprobaste. No se inventa. Se registra también en `AI-USE.md`.
