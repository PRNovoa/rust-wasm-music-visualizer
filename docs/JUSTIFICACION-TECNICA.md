# Justificación técnica

## Detector de ataques en Rust frente a `BeatTracker`

La plantilla traía `BeatTracker` (`src/rhythm.js`): marca un golpe cuando la energía de graves supera 1,25 veces su media reciente. Se sustituyó por un detector en Rust (`rust/src/onset.rs`) con umbral adaptativo, bloqueo de 0,1 s y el tope de 3 destellos por segundo, y además por un escaneo de la canción entera antes de reproducir (`prescan.rs`, `cues.rs`).

Medido sobre seis canciones sintéticas con 150 golpes conocidos ([`evidence/onset-benchmark.json`](evidence/onset-benchmark.json)): el detector acierta 149/150 con 31 falsos; `BeatTracker`, 149/150 con 50. El límite es el mismo para los dos: con una sola banda de graves, un bajo pulsado se parece a un bombo (todos sus 31 falsos frente a 40).

El escaneo añade lo que el análisis en vivo no puede saber: la rejilla de pulso, los niveles propios de la canción y cada ataque a su hora. Con él, los golpes caen a 0 ms de su tiempo, no un fotograma tarde, de 0 a −20 dB de nivel de grabación ([`evidence/final-audit-sync.json`](evidence/final-audit-sync.json)), y la rejilla acierta el tempo de las canciones de prueba con un error del 0–0,02 % ([`evidence/12c-timeline.json`](evidence/12c-timeline.json)).

## Niebla por capas frente a niebla volumétrica

La niebla volumétrica da luz real dentro del volumen, pero cuesta en cada píxel. No se midió: se descartó por el presupuesto medido. En la Intel UHD, la escena ya costaba unos 24 ms de GPU por fotograma, y en la RTX 2060 se mantiene en 60 FPS con un p95 de 16,7 ms ([mediciones finales de rendimiento](evidence/final-audit.md#32-rendimiento-de-la-versión-final-medido)). Ocultar la niebla, la bruma, el haz o las luciérnagas cambia menos de 1 ms. Por eso se usan capas aditivas baratas (`atmosphere.js`, `mist.js`) que las luces cercanas tiñen. Se pierde la luz volumétrica real; a cambio, la escena completa sigue dibujándose en un equipo modesto.
