# Justificación Tecnológica / ADR — *El Pulso de la Cancha* (A2)

## Decisión comparada: Articulación jerárquica con IK analítica de 2 huesos + `DataTexture` procedural frente a *Skinning* esqueletal pesado y *Bloom* multipase

### Contexto
El instrumento necesita mostrar a un jugador de baloncesto realista-estilizado botando un balón de 8 paneles de la mano al suelo y cambiando de mano (*crossover*) sobre una cancha de parqué con tablero de cristal, manteniendo fluidez en GPUs integradas, menos de `15.000` triángulos, respaldo procedural si falla la red y congelación geométrica exacta en `Movimiento reducido`.

### Opción A (Elegida): Física con estado en Rust C-ABI + Jerarquía glTF por pivotes + IK analítica de 2 huesos en Three.js + `DataTexture` / Shader GPU
- **Arquitectura:** `CourtPulseSim` en Rust sin crates externos (`wasm32-unknown-unknown`) calcula en subpasos (`≤ 1/240 s`) la altura parabólica `4·p·(1-p)`, los *onsets* y el *crossover*. En Blender 4.2 (`12.384` triángulos) cada segmento anatómico se exporta con su origen en la articulación real y tapas interiores enrasadas. En Three.js, las piernas usan cinemática de 2 eslabones con zapatillas fijas en `y = 0`, ambos brazos usan **IK analítica por ley de cosenos** (`solveTwoBoneArmIK`) para unir la palma al balón, el parqué se genera en memoria con `THREE.DataTexture` (`512×512`) y la onda de impacto se evalúa en el *fragment shader*.
- **Ventajas:** Cero texturas externas que puedan fallar por red, `.wasm` diminuto y determinista, contacto geométrico exacto entre mano, balón y suelo, respaldo procedural con idéntica jerarquía de nodos y `dispose()` verificable recurso a recurso.
- **Compensación asumida (*trade-off*):** Las prendas y músculos rotan como segmentos articulados estilizados en lugar de deformar malla continua con pesos por vértice.

### Opción B (Descartada): Malla única con `SkinnedMesh` (`Armature` de cuerpo completo) + postprocesado `UnrealBloomPass`
- **Por qué se descartó:** Un `SkinnedMesh` continuo duplica la complejidad del `.glb`, impide construir un *fallback* procedural ligero con el mismo contrato de huesos si el archivo `.glb` devuelve `404` y añade coste de matrices de huesos por vértice sin mejorar la lectura musical del bote. A su vez, `UnrealBloomPass` añade múltiples pasadas a pantalla completa (*fill-rate* elevado en portátiles sin GPU dedicada) y empasta el contraste entre las líneas blancas de la cancha, el cristal del tablero y las costuras negras del balón.
