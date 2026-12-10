# Night Sanctuary: concepto

## Declaración

Titania medita flotando sobre una roca, en el claro de un bosque nocturno. Ella no se mueve con la música: respira con ella. Lo que se mueve es el mundo que la rodea. El bosque escucha la canción y la devuelve en luz, viento y vida: los graves la encienden desde dentro, los medios abren las plantas, los agudos despiertan a las luciérnagas y los pasajes intensos traen una tormenta lejana. En los grandes momentos de la canción el bosque contiene el aliento y después lo suelta desde ella hacia fuera.

Quien escucha percibe la forma de la canción, no solo su volumen: dónde está el pulso, cuándo una frase crece, qué golpes importan y cuándo la música descansa. Es un mapeo artístico, no una simulación acústica.

## Tabla característica → propiedad → percepción

Cada valor sale del núcleo Rust (`rust/src/signal.rs`, `OUTPUT`); Three.js solo lo copia. «Computed» es medido del audio; «Designed» es una decisión de diseño.

| Característica (Computed) | Transformación en Rust | Propiedad visual | Percepción buscada |
|---|---|---|---|
| Pulso: rejilla del escaneo previo o ataques en vivo (`tempo.rs`) | Reloj de pulso; ciclo de 2–16 pulsos de al menos 4 s (`float.rs`) | Altura de Titania | Flota con el compás y baja en el tiempo fuerte |
| Ataques de graves, 35–250 Hz (`onset.rs`, `cues.rs`) | Umbral adaptativo con bloqueo; como máximo 3 destellos por segundo | Luz en manos, hombro y puntas de la tela; onda en el suelo que empuja las plantas cercanas | Cada golpe se ve, nunca parpadea |
| Gestos: los golpes más fuertes en un pasaje sostenido, a 8 s o más entre sí (`cues.rs`) | 1,5 s de reunión antes; frente que viaja hasta el alcance de la sección (`scene_effects.rs`) | El viento se calma y la luz baja; luego un aliento recorre plantas, bruma, tela y luciérnagas por distancia; una corriente de luciérnagas vuelve a ella | El bosque contiene el aliento y lo suelta en los grandes momentos |
| Medios, 250–2000 Hz | Envolvente lenta, no lineal | Brillo cálido, plantas que se abren, tela que se alarga, polen | Las frases crecen; los golpes sueltos no |
| Agudos, 2–10 kHz | Suavizado y acotado | Luciérnagas que vuelan; en calma se posan en las plantas luminosas | El brillo fino de la música |
| Intensidad de la sección frente a la propia canción (`cues.rs`) | Seguidor de tormenta; alcance por percentiles de la canción | Niebla, viento en los árboles, cámara más abierta, rayo en los picos | Los pasajes intensos traen una tormenta; los tranquilos acercan la cámara |
| Silencio | Todo decae | Calma y penumbra; ella sigue respirando | El descanso también se ve |

Con movimiento reducido la luz sigue respondiendo, pero nada mecánico empieza: los destellos se vuelven subidas lentas y un gesto se convierte en una calidez en el suelo.

## Evidencia

- Bandas, golpes a varios niveles y controles negativos: [`evidence/final-audit-sync.json`](evidence/final-audit-sync.json) (sección 3.1 de [`evidence/final-audit.md`](evidence/final-audit.md)).
- Flotación sobre el pulso: [`evidence/float-sync.json`](evidence/float-sync.json). Rejilla y línea de tiempo: [`evidence/12c-timeline.json`](evidence/12c-timeline.json).
- El aliento, la corriente y su coste: [`evidence/12f-breath.md`](evidence/12f-breath.md).

### Evidencia de A1

El boceto conceptual inicial evolucionó hasta convertirse en el [diagrama de flujo de datos](../web-foundations/private/x1-vertical-slice/public/architecture.html) de la aplicación («See how it works»). El diagrama muestra cómo el audio se convierte en rasgos musicales y cómo esos rasgos controlan la escena. El boceto original ya no se conserva como archivo independiente.

La predicción de A1 y el resultado de su comprobación en el navegador están pendientes de documentar.
