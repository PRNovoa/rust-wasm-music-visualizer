# Flujo de Datos y Propiedad de Capas — *El Pulso de la Cancha* (A1)

## 1. Recorrido de un fotograma de principio a fin

```text
Archivo local (Blob URL) / Pista integrada (public/audio/*)
        │
        ▼  [Navegador: decodificación local sin red]
HTMLAudioElement (tiempo del medio: currentTime, seek, loop)
        │
        ▼  [src/audio.js :: AudioTransport — un único grafo Web Audio]
MediaElementAudioSourceNode ──► GainNode (0..1, rampa 20 ms) ──► AnalyserNode (FFT 2048, smoothing 0) ──► Altavoces
                                                                          │
                                                                          ▼
                                               [src/features.js :: extractFeatures — puro, sin estado]
                                            Compuerta de silencio: si rms < 0.002 ──► { 0, 0, 0, 0 }
                                            Lecturas Calculadas acotadas en [0.0, 1.0]:
                                              • rms = clamp(sqrt(mean(sample²)) * 2)
                                              • lowEnergy = potencia lineal 35–250 Hz (10^(dB/10))
                                              • midEnergy = potencia lineal 250–2000 Hz (10^(dB/10), voces/melodía)
                                              • highEnergy = potencia lineal 2–10 kHz (10^(dB/10))
                                                                          │
                                                                          ▼
                                      [rust/src/lib.rs :: CourtPulseSim::step_full — compilado a Wasm C-ABI]
                                   Entradas UI: damping ∈ [0, 1], cadence ∈ [0, 1], onset_sync ∈ {0, 1}, dt ≤ 0.1 s
                                   1. Sanitización estricta (NaN, ±Inf, negativos ──► 0.0; > 1.0 ──► 1.0)
                                   2. Subpasos deterministas h ≤ 1/240 s (invariancia entre 30 Hz y 144 Hz)
                                   3. Regla de onsets con histéresis de rearme (68 % del pico) + enfriamiento 0.22 s
                                   4. Parábola balística 4·p·(1-p), crowd_cheer por medios + crossover en ápice (p = 0.5)
                                                                          │
                                          9 salidas Diseñadas garantizadas en [0.0, 1.0]:
                  ballHeight · floorImpact · playerCrouch · armDrive · crossover · crowdCheer · rimGlow · courtGlow · onsetPulse
                                                                          │
                                                                          ▼
                                    [src/visualizers/pulso-cancha.js :: createVisualizer().update(...)]
                                   • Piernas en 2 eslabones con zapatillas plantadas en y = 0.0 m
                                   • IK analítica de 2 huesos (solveTwoBoneArmIK) uniendo palma y balón
                                   • Vertex shader GPU por espectador (UV.x = fase individual de los 31 hinchas)
                                   • Parqué DataTexture + onda radial GPU en Court_Floor y Court_Lines
                                   • En Movimiento reducido: geometría fija (uCrowdMotion = 0), solo varía luz
                                                                          │
                                                                          ▼
                                       [src/main.js :: THREE.WebGLRenderer — depthTest + PCFSoftShadowMap]
```

## 2. Tabla de propiedad por archivo (quién posee cada recurso)

| Capa / Recurso | Archivo propietario | Qué posee y qué NO invade |
| --- | --- | --- |
| **Transporte y grafo de audio** | `src/audio.js` (`AudioTransport`) | Posee el único `HTMLAudioElement`, `AudioContext`, `GainNode`, `AnalyserNode` y revocación de `Blob URL`. Nunca toca DOM ni WebGL. |
| **Extracción espectral pura** | `src/features.js` (`extractFeatures`) | Funciones puras sobre `Float32Array` para obtener `rms`, `lowEnergy` y `highEnergy` en `[0, 1]`. Sin estado ni efectos laterales. |
| **Física, *onsets* y estado temporal** | `rust/src/lib.rs` (`CourtPulseSim`) | Único dueño de las envolventes, fase del bote, histéresis de *onsets* y *crossover*. Sin `std::web`, sin alocaciones en el *heap* ni acceso al navegador. |
| **Planificador, UI y cámara** | `src/main.js` | Posee el DOM, atajos de teclado, `OrbitControls`, `WebGLRenderer`, recuperación de `webglcontextlost`, reloj `motionTime` y el único bucle `requestAnimationFrame`. |
| **Subárbol 3D y materiales** | `src/visualizers/pulso-cancha.js` | Posee exclusivamente un `THREE.Group` (`El Pulso de la Cancha`), carga `pulso_cancha.glb` (o su respaldo procedural), texturas `DataTexture`, luces de escena y `dispose()` idempotente. No modifica `scene.background`, cámara ni audio. |
