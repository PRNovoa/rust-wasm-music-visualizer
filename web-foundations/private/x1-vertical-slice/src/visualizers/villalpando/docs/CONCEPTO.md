# Campo de trigo — Villalpando

**Autor:** Alejandro Blanco Rodríguez · Front End II · UDIT · Reto "Hacer visible el sonido"

## Declaración conceptual

Quiero que quien escucha **vea la canción como el viento sobre un campo de trigo de Tierra de Campos**, el paisaje de mi pueblo, Villalpando (Zamora). Los graves empujan el trigo como una racha de aire; cuando la música para, las espigas vuelven solas a su sitio, con un pequeño rebote, como el trigo de verdad. El volumen manda olas que cruzan el campo y los agudos encienden las espigas con la luz de la tarde. La escena es la carretera de Villamayor de Campos a Villalpando, que existe de verdad: delante, al final de la recta, Villalpando; a la espalda, Villamayor de Campos. El campo no es solo trigo: hay parcelas de rastrojo con pacas, barbecho arado y alfalfa, palomares de adobe redondos y cuadrados, un camino de tierra que cruza la carretera con una fila de chopos y un tendido eléctrico de postes de madera. Aunque no suene nada, una brisa suave recorre el campo. Alrededor, el trigo llega hasta el horizonte en tres capas (cerca, lejos y horizonte), así que no se ve dónde se acaba; al fondo, muy lejos, se ve el pueblo con su iglesia, la Puerta de la Villa y el silo, y al otro lado de la carretera, muchísimo más lejos, otro pueblo casi borrado por la neblina. La carretera tiene asfalto gastado, arcenes de grava y los hitos blancos con reflectante de las carreteras de la zona; junto a la carretera está el cartel de Villalpando, y si le das la vuelta aparece tachado, como cuando sales del pueblo.

No es un ecualizador: hay **una sola metáfora** (el viento sobre el campo) y cada característica del sonido tiene un papel dentro de ella.

## El campo es el instrumento (09/12)

El campo no solo se mira: **se toca**. Lo que pide el reto («un pequeño instrumento audiovisual») se cumple haciendo que el propio paisaje sea el instrumento:

- **La mano:** al pasar el puntero sobre el trigo, las espigas se apartan y se cierran detrás, con un susurro. La presión la calcula Rust (`hand_pressure`, envolvente de ataque rápido y suelta lenta).
- **Los vientos:** las teclas 1–4 llaman a los cuatro vientos de Tierra de Campos (cierzo, solano, ábrego, gallego). El doble clic suelta una ráfaga en anillo desde ese punto. Con la música, cada golpe fuerte manda una ráfaga que cruza el campo (`gust`).
- **Las palomas:** un golpe muy fuerte (o la tecla P) saca a las palomas del palomar; dan vueltas sobre el campo y vuelven. De noche duermen.
- **El trigo crece:** con «Recién sembrado», la canción hace madurar el campo de verde a dorado (`grow`, estado en Rust). El silencio no lo hace crecer ni lo deshace. También se puede ver en mayo (verde) o tras la siega (rastrojo).
- **Qué mueve qué:** quien escucha decide qué banda sopla el viento, mueve las olas, enciende la luz o hace crecer el trigo.
- **El día pasa:** el sol sigue su recorrido real en Villalpando a principios de julio (latitud 41,87° N): sale por el este a las 07:03, pasa por el sur a 69,6° y se pone detrás del pueblo a las 21:49. El cielo es un modelo físico de la atmósfera (Preetham). De noche sale la luna llena frente al sol, las estrellas giran alrededor del polo, se ve la Vía Láctea y se encienden las luces de los pueblos. Por la noche los agudos hacen titilar las estrellas y los graves hacen respirar las luces del pueblo.

**Segunda predicción comprobada:** el amanecer y el anochecer del modelo deberían coincidir con los de Zamora a principios de julio (de 07:00 a 21:50 aproximadamente). La prueba `the sun follows its real July path over Villalpando` lo fija: amanece entre 06:48 y 07:18, anochece entre 21:36 y 22:06 y a mediodía solar está al sur.

## Característica → propiedad → percepción

| Característica de audio (Web Audio) | Transformación en Rust | Propiedad visual | Lo que percibe quien escucha |
|---|---|---|---|
| Graves (35–250 Hz, 0–1) | `wind(bass, strength)`: curva suave (smoothstep) tras multiplicar por la fuerza del viento | Ángulo objetivo de las espigas (0–0,75 rad) | "El bajo sopla": un bajo flojo apenas mueve el campo, uno fuerte lo dobla |
| (estado) | `lean_velocity` + `lean_step`: muelle amortiguado (rigidez 22, amortiguación 7, razón 0,75) | Inclinación real de las espigas, con inercia | El trigo no salta: se dobla con la racha y al parar rebota un poco y se queda quieto |
| Volumen (RMS, 0–1) | `ripple(rms)`: lineal a 0–0,18 rad | Altura de las olas que recorren el campo | Cuanto más fuerte, más se agita el campo entero |
| Agudos (2–10 kHz, 0–1) | `sunlight(high)`: lineal a 0,25–1,6 | Brillo dorado de las espigas y fuerza del sol | Los platillos y las voces agudas "encienden" el campo |
| Volumen (o la banda elegida) | `grow(madurez, energía, dt)`: estado que solo sube con música, más despacio cerca de maduro | Altura y color del trigo, de verde a dorado | Una canción entera hace madurar un campo recién sembrado |
| Golpe (subida brusca de graves) | `gust(graves)`: raíz cuadrada entre 0,25 y 0,9; 0 si los graves son casi nulos | Frente de ráfaga que cruza el campo | Se ve viajar el golpe, no solo parpadear |
| Velocidad del puntero sobre el trigo | `hand_pressure(prev, velocidad, dt)`: ataque 0,05 s, suelta 0,6 s | Las espigas se apartan alrededor de la mano | El campo responde al gesto, con un susurro |
| Hora del día | — (diseñado) | Sol real, luna, estrellas, luces | La misma música se siente distinta a mediodía y bajo las estrellas |
| Silencio | Todas las funciones devuelven su valor de reposo (0 o el mínimo); `grow` no avanza | Campo quieto, luz base | La calma del campo cuando no hay música |

Todos los rangos son **diseñados** para la escena, no medidas físicas del viento ni del trigo.

## Flujo de datos

```text
archivo de audio local / tono de prueba
        ↓
HTMLAudioElement → GainNode → AnalyserNode (FFT 2048)          [src/audio.js]
        ↓
RMS, graves, medios, agudos normalizados 0–1                     [src/features.js]
        ↓
smooth() en Rust (suavizado por segundos, no por fotogramas)     [rust/src/lib.rs]
        ↓
wind(graves, fuerza) → lean_velocity / lean_step (muelle)        [rust/src/lib.rs]
ripple(rms), sunlight(agudos)
        ↓
{ lean, ripple, glow } acotados                                  [src/main.js]
        ↓
createVisualizer → uniforms uLean / uRipple / uTime              [src/visualizers/campo-de-trigo.js]
        ↓
sombreador de vértices: cada espiga se dobla según su altura (h²) → Three.js / WebGL2
```

El estado del muelle (inclinación y velocidad) vive en `src/main.js` entre fotogramas; Rust solo calcula el siguiente paso con ese estado explícito, sin variables globales. Al reiniciar o saltar en la canción, el estado vuelve a cero.

## Predicción comprobada en el navegador (A1)

**Predicción:** con la curva suave `wind(graves)`, la parte de graves del tono de prueba inclinaría el trigo de forma bien visible.

**Lo que pasó:** midiendo en el navegador (`?test` y `window.orreryTest()`), los graves del tono de prueba leen **0,13**, y la música normal se mueve entre 0,1 y 0,3. Con la curva sola, `wind(0,13) = 0,035 rad`: el trigo casi no se movía. La predicción era **falsa**.

**Corrección:** añadí la **fuerza del viento** (multiplica los graves antes de la curva, por defecto ×3, regulable de ×0,5 a ×5 en la interfaz). Con ×3, `wind(0,13) = 0,25 rad` y el campo se dobla de forma visible. La prueba `wind_strength_makes_ordinary_bass_visible_and_is_clamped` deja fijado este caso.

## La interfaz

La página entera es el campo. Encima, como el mobiliario de la carretera:

- **Arriba a la izquierda**, el título es un cartel de entrada a un pueblo (S-500).
- **Arriba a la derecha**, una rosa de los vientos marca hacia dónde sopla el viento de la música, junto a la hora, la parte del día y las lecturas (energía, graves, medios y agudos) después de Rust.
- **Abajo**, la barra con tres paneles (*Music*, *The field*, *The sky*), *Play* en el centro, *Info* y las herramientas de la escena (mano, centrar, rodear el cartel y pantalla completa). Solo hay un panel abierto cada vez y acaba justo encima de la barra; Esc lo cierra.
- **Abajo del todo**, siempre a la vista, el estado, la posición de la pista y los créditos.

### Modos del campo

| Modo | Fuerza | Respuesta | Viento | Golpes | Palomas | Trigo |
|---|---|---|---|---|---|---|
| Brisa de tarde (por defecto) | ×3 | 0,22 s | Ábrego | Sí | Sí | Dorado |
| Tormenta de verano | ×4,6 | 0,12 s | Cierzo | Sí | Sí | Dorado |
| Siembra | ×2,2 | 0,30 s | Ábrego | Sí | No | Recién sembrado |
| Calma | ×1 | 0,60 s | Solano | No | No | Dorado |

Cada modo solo cambia mandos que el oyente también puede mover; si mueve uno, pasa a «tu propia mezcla».

## Controles

| Control | Qué hace |
|---|---|
| Fuerza del viento (Wind strength) | Sensibilidad de los graves, ×0,5–×5. Se restaura a ×3 con Reset |
| Tiempo de respuesta (Response time) | Suavizado en Rust, 0,08–0,80 s |
| Dar la vuelta al cartel (botón, tecla **V** o clic en el cartel) | El cartel se queda fijo y **la cámara vuela a su alrededor** por el lado de la carretera hasta leer la otra cara: Villalpando tachado. Otra vez V y vuelve al frente; "Reset view" vuelve a la vista general |
| Reducir movimiento | El trigo queda quieto; solo la luz sigue a la música. La cámara salta directamente a la cara del cartel, sin vuelo |

Más los controles de transporte de la plantilla (reproducir, pausa, avanzar, ganancia, bucle, silenciar y reiniciar, todos con teclado).

## Créditos

- Plantilla y arquitectura: "Tidal Orrery / X1", Rubén Vega Balbás (UDIT), repositorio `ruvebal/rust-wasm-music-visualizer`.
- Pista de demostración "Thais Theme · Owls" © 2024 Rubén Vega Balbás & Thais Vega Egido (derechos cedidos para la demo) y tono de prueba sintético de la plantilla.
- Cielo: `Sky` de los ejemplos de Three.js (modelo de Preetham), con la noche, la hora azul y la luz del pueblo añadidas.
- Three.js (MIT). Todo el campo, la carretera, el cartel y el pueblo están modelados con código; no hay modelos, texturas ni fotos externas. El cartel imita el diseño de las señales españolas de entrada y fin de población (S-500 / S-510), dibujado en un canvas.
