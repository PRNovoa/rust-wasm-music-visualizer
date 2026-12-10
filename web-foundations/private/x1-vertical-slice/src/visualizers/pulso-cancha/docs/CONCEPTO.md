# Declaración Conceptual y Tabla de Mapeos — *El Pulso de la Cancha* (A1 / A2)

## 1. Intención y metáfora audiovisual

**El Pulso de la Cancha** transforma una grabación local en un pabellón inmersivo a pantalla completa (sin menús laterales que recorten la escena, con un HUD flotante tipo marcador deportivo) donde un jugador de baloncesto bota y cambia de mano sobre media cancha de parqué de arce frente a una canasta de cristal templado y **unas gradas envolventes con público que salta, hace la ola y alza los brazos al ritmo de la música**.

A diferencia de un ecualizador de barras genérico (donde columnas abstractas suben y bajan instantáneamente sin masa, gravedad ni articulación espacial), este instrumento traduce el sonido en **coordinación biomecánica, gravedad e impacto contra la madera**:
- El oyente percibe el **ciclo físico completo del bote**: el balón sale empujado desde la palma y los dedos del jugador (`y ≈ 0.80–0.95 m`), acelera hacia el suelo, se comprime contra el parqué (`y = 0.0 m`) propagando una onda sobre la madera barnizada, y rebota de vuelta hasta la mano.
- En pasajes suaves el jugador mantiene una postura más erguida y un bote pausado pero completo (de la mano al suelo); en pasajes intensos flexiona profundamente rodillas y cadera acercando el centro de gravedad a la pista, golpea con mayor fuerza y encadena cambios de mano (*crossovers*) en los acentos agudos.
- En el silencio, el balón pierde impulso de forma gradual según la amortiguación configurada y queda en reposo sobre la cancha sin temblor residual de FFT.

---

## 2. Boceto conceptual espacial (A1)

```text
                       [ Tablero de cristal templado + Recuadro blanco ]
                                     [ Aro de acero + Red ]  <── rimGlow (Agudos 2–10 kHz)
                                              │
                                              │  (Oclusión y sombras reales WebGL2, z = -3.50 m)
                                              │
                         [ Cabeza + Cinta ]   │
                        ┌─[ Camiseta #23 ]─┐  │  <── playerCrouch (RMS: flexión rodillas/cadera/torso)
      Mano der. (-X)    │                  │  │      sin deslizar zapatillas (y = 0.0 m)
      IK 2 huesos ─────►●                  ●◄─┼───── Mano izq. (+X) [guardia / recepción crossover]
                        │   ▲          ▲   │
     (Ápice h = 1.0:    │   │ Parábola │   │
      contacto palma)   │   │ 4p(1-p)  │   │
                        │   ▼          ▼   │
                     ┌──┴──────────────────┴──┐
                    ╱   ● ─── Crossover ───► ●  ╲   <── V-dribble diagonal (0.0 der ↔ 1.0 izq)
                   ╱  (h = 0.0: Impacto suelo)   ╲
                  ╱    (( Onda radial en GPU ))   ╲ <── floorImpact (Graves + Onsets validados)
                 └─────────────────────────────────┘
                   Parqué de arce + La Pintura (UV)
```

---

## 3. Tabla Característica → Transformación Rust → Propiedad visual → Percepción

> **Registro de afirmaciones:** Las lecturas espectrales (`rms`, `lowEnergy`, `midEnergy`, `highEnergy`) son magnitudes relativas **Calculadas** (*Computed*) en Web Audio API; no son sonoridad calibrada en LUFS. Los rangos cinemáticos y lumínicos en Rust y Three.js son decisiones expresivas **Diseñadas** (*Designed*). La energía de graves **no** se denomina detección de beat: la sincronía de impactos emplea una regla separada y validada de detección de ataques (*onsets*) documentada en [`ONSETS.md`](ONSETS.md) y verificable en vivo mediante el LED de *onsets* y el conmutador A/B `Sincr. onsets`.

| Entrada / Estado | Procesamiento en Rust (`CourtPulseSim`) | Propiedad visual 3D (`pulso-cancha.js`) | Percepción buscada en el oyente |
| --- | --- | --- | --- |
| **`lowEnergy`** *(Calculada: potencia espectral 35–250 Hz)* + **Regla de *onsets*** | Alimenta `drive_energy` y el detector de ataques con histéresis (`ONSETS.md`), ajustando la frecuencia y fase del ciclo `4·p·(1-p)`, el pico `floor_impact`, `onset_pulse` y `arm_drive` según `cadence`, `damping` y `onset_sync`. | Trayectoria vertical completa mano → parqué → mano, empuje IK de antebrazo/muñeca, compresión elástica *squash* del balón en `y = 0`, LED HUD de *onset* y anillo radial luminoso en fragment shader sobre el parqué. | Sensación física de peso, gravedad y golpe contra la madera sincronizado con los golpes reales de graves. |
| **`midEnergy`** *(Calculada: potencia espectral 250–2000 Hz, voces y melodía)* | Suaviza asimétricamente `mid_envelope` y genera `crowd_cheer` en `[0, 1]` con un sutil refuerzo comunitario en impactos de pista. | Uniforme `uCrowdCheer` del *vertex shader* individual de la grada (`UV.x` = fase propia de cada uno de los 31 espectadores; `UV.y` = alcance vertical), ola de brazos `Crowd_Arms_0..3` e iluminación cálida de gradas. | Presencia coral y humana: las voces, guitarras o sintetizadores melódicos levantan individualmente a la afición en las 3 gradas sin confundirse con el bombo ni con los platos. |
| **`rms`** *(Calculada: energía global con compuerta `< 0.002`)* | Envolvente `rms_envelope` integrada en `player_crouch` y `court_glow`, además de abrir la compuerta de ciclo completo `dribble_gate`. | Cinemática analítica de dos eslabones en piernas (`Player_Shins`, `Player_Thighs`) que baja la cadera manteniendo `Player_Shoes` fijas en el suelo, inclinación del torso e intensidad del foco cenital `overheadSpot`. | Presencia corporal y tensión atlética: el jugador «se sienta» en defensa/ataque cuando la música gana cuerpo. |
| **`highEnergy`** *(Calculada: potencia espectral 2–10 kHz)* | Carga `crossover_charge` (que invierte `crossover` `0.0 ↔ 1.0` exactamente en el ápice `phase = 0.5`) y excita la envolvente rápida `rim_glow`. | Cambio de mano en *V-dribble* pasando el balón por debajo de las rodillas de una mano a la otra, destello en `Hoop_BoardLines`, `Hoop_RimNet`, costuras y flashes de móviles en la grada (`Crowd_Flashlights`). | Agilidad y brillo: cajas, *hi-hats* o fraseos agudos provocan fintas de cambio de mano y acentos luminosos altos. |
| **Silencio** (`rms = low = mid = high = 0`) | `court_glow` y `crowd_cheer` decaen de forma estrictamente monótona; `dribble_gate` amortigua los últimos botes y limpia valores `< 1e-4` a `0.0` exacto. | El balón agota su rebote hasta posarse en `y = 0.122 m`, el jugador y los 31 espectadores vuelven al reposo y las luces regresan a su nivel basal nocturno. | Extinción natural y serena de la jugada, sin vibración residual ni cortes abruptos. |
| **Discontinuidad (`seek` / `reset` / nueva pista)** | `sim_reset()` anula deterministamente todas las variables internas, `sim_onset_bpm()` y el contador `sim_onset_count()` a `0`. | Limpieza inmediata de ondas e inercia previa; `Reiniciar` restaura además plano general de cámara, `Sincr. onsets`, ganancia y deslizadores. | Coherencia temporal inmediata: saltar a un pasaje suave no arrastra energía acumulada de un clímax anterior. |
