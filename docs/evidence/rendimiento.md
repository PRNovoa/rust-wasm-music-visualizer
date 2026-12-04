# Rendimiento: tiempos de fotograma y carga

Medidas en un portátil con dos GPU (Intel UHD Graphics integrada y NVIDIA RTX 2060). Son medidas locales de esta máquina, no una promesa de rendimiento en cualquier equipo.

## Método

- Servidor de desarrollo (`npm run dev -- --host 127.0.0.1`), Chromium de Playwright con ventana visible (GPU real, no renderizado por software), ventana de 1400 × 860 px y audio silenciado con `--mute-audio` (el análisis de Web Audio sigue funcionando).
- Se carga «We All Lift Together» (copia local, no distribuida), se salta al minuto 1:00 y se registran durante 60 s los intervalos entre `requestAnimationFrame`.
- Se anotan la mediana (p50) y el percentil 95 (p95) del intervalo, los FPS medios, el tiempo hasta que los modelos están listos y los bytes de cada modelo (`encodedBodySize` de la Resource Timing API).
- La calidad la decide Rust (`rust/src/quality.rs`): tras 5 s de reproducción, si el p95 supera 33,3 ms pasa a calidad baja y no vuelve a subir sola.

## Resultados

| GPU | Calidad final | FPS medios | p50 | p95 | Máx. | Llamadas de dibujo | Carga hasta modelos listos |
|---|---|---|---|---|---|---|---|
| Intel UHD Graphics (CML GT2) | alta (bloom + SMAA) | 41,0 | 27,7 ms | 27,8 ms | 34,7 ms | 54 | 1,75 s |
| NVIDIA RTX 2060 | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente | pendiente |

Modelos descargados: `forest.glb` 7 739 992 B (7,7 MB) y `titania-2k.glb` 2 701 684 B (2,7 MB); en total 10,4 MB, dentro del presupuesto de 22 MB.

## Decisión de diseño que salió de la medición

La primera versión hacía que todo el bosque recibiera la sombra de la luna. En la Intel UHD eso bajaba el p95 por encima de 33,3 ms y Rust pasaba a calidad baja (39 FPS incluso en baja). Sin sombras, la misma escena se mantenía en alta (44 FPS, p95 27,8 ms). Ahora solo reciben sombra el suelo, la roca y los árboles principales; los árboles instanciados (la mayoría de los triángulos) no. Con eso la Intel se queda en calidad alta.
