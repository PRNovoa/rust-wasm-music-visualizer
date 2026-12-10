# Protocolo L5 de Intención en Red (Sin Relé en X1)

> **Propósito pedagógico (Lección L5 — Intención en red y eventos remotos):** `CHALLENGE.md` establece explícitamente que *"X1 no incluye deliberadamente un relé ni un cargador dinámico de plugins en tiempo de ejecución"*. Este documento diseña el **contrato de protocolo acotado** con el que *El Pulso de la Cancha* aceptaría un segundo cliente de control remoto (p. ej. un móvil o tableta de dirección de cámaras en el pabellón por WebSocket / BroadcastChannel) **sin acoplar jamás el reloj de audio local a la red** ni abrir superficie de ejecución arbitraria.

---

## 1. Principio arquitectónico: Intención remota ≠ Reloj de audio compartido

En un instrumento audiovisual Web Audio → Rust/Wasm → Three.js, existen tres dominios temporales distintos:

1. **Reloj de muestra de audio (`HTMLMediaElement.currentTime` / `AudioContext.currentTime`)**: avanza según el hardware de sonido local. Intentar transmitir fotogramas PCM o «sincronizar el beat por WebSocket» introduce *jitter* de red (`15–120 ms`), paquetes desordenados y deriva de cristal entre dispositivos.
2. **Reloj físico de simulación (`delta` acotado a `<= 0.1 s` con subpasos `<= 1/240 s` en `CourtPulseSim`)**: integra la fase del bote, la ola de la grada (`crowd_cheer`) y el *crossover* localmente a partir del audio local.
3. **Mensajes de intención discreta (L5)**: un controlador remoto **no envía valores visuales crudos ni muestras de audio**; envía **intenciones acotadas de alto nivel** (cambiar plano de cámara, ajustar `damping`/`cadence`, conmutar `onset_sync` o activar `reducedMotion`).

```mermaid
sequenceDiagram
    participant Dir as Cliente Remoto (Director / Móvil)
    participant Val as Validador L5 (Frontera JSON)
    participant Main as src/main.js (Transporte + HUD)
    participant Wasm as CourtPulseSim (Rust/Wasm)

    Dir->>Val: {"v":1,"epoch":3,"seq":42,"kind":"set_camera","preset":"court"}
    Val->>Val: Verifica tamaño <= 4 KiB, tasa <= 20 Hz, esquema, epoch y seq > lastSeq
    alt Mensaje válido y fresco
        Val->>Main: Aplica intención acotada (applyCameraPreset('court'))
        Main->>Wasm: sim_step_full(..., damping, cadence, onset_sync)
    else Mensaje obsoleto, malformado o ráfaga > 20 Hz
        Val-->>Dir: Descarte silencioso + contador de telemetría (sin romper audio ni WebGL2)
    end
```

---

## 2. Esquema JSON acotado y validación en frontera

Todo mensaje entrante se trata como **entrada hostil** (igual que los escalares `NaN`/`±∞` en `sanitize_unit` dentro de `rust/src/lib.rs`):

```json
{
  "v": 1,
  "epoch": 2,
  "seq": 108,
  "sentAtMs": 1733874120450,
  "kind": "set_tuning",
  "payload": {
    "damping": 0.30,
    "cadence": 0.65,
    "onsetSync": true
  }
}
```

### Catálogo cerrado de intenciones permitidas (`kind`)

| `kind` | Campos permitidos en `payload` | Dominio / Acotación estricta | Efecto en *El Pulso de la Cancha* |
| :--- | :--- | :--- | :--- |
| `set_tuning` | `damping`, `cadence`, `onsetSync` | `f32` finito recortado a `[0.0, 1.0]`; `onsetSync: boolean` | Actualiza parámetros del kernel `sim_step_full` sin reiniciar el audio. |
| `set_camera` | `preset`, `angleDeg`, `autoCut` | `preset ∈ {"wide","court","bleachers"}`; `angleDeg ∈ [-180, 180]`; `autoCut: boolean` | Cambia el encuadre de retransmisión (`General`, `Pie de pista`, `Grada`). |
| `set_accessibility` | `reducedMotion` | `boolean` (prioridad local: nunca anula un bloqueo explícito del oyente local) | Activa o desactiva la congelación geométrica de accesibilidad. |
| `transport_intent` | `action`, `seekSeconds`, `gain`, `loop` | `action ∈ {"play","pause","reset","seek"}`; `gain ∈ [0.0, 1.0]` | Solicita acción sobre `AudioTransport` (sujeta a gesto previo de autoplay del navegador). |

> **Prohibido por diseño:** No existe ningún `kind` que acepte URLs arbitrarias, código JS/GLSL, shaders dinámicos ni módulos Wasm remotos.

---

## 3. Límites operativos, ordenación (`epoch` / `seq`) y modo sin conexión

| Regla de ingeniería | Contrato exacto | Razón técnica |
| :--- | :--- | :--- |
| **Tamaño máximo de trama** | `<= 4096 bytes` (`4 KiB`) antes de `JSON.parse` | Evita bloqueos del hilo principal y ataques de agotamiento de memoria. |
| **Limitación de tasa (*rate limit*)** | Máximo `20 mensajes / s` (*token bucket* con ráfaga máxima de `5`) | Los deslizadores remotos a 60–120 Hz se diezman sin saturar el bucle `requestAnimationFrame`. |
| **Regla de obsolescencia (`epoch`, `seq`)** | Se acepta solo si `msg.epoch > state.epoch` o (`msg.epoch === state.epoch && msg.seq > state.lastSeq`) | Si un cliente remoto se reconecta (`epoch + 1`) o llegan paquetes desordenados, jamás un ajuste antiguo sobrescribe uno reciente. |
| **Autonomía 100% *offline* (Respaldo)** | Si el canal no existe, se cierra o falla, el HUD local conserva el 100% del control sin errores de consola | La red es estrictamente aditiva: `X1` funciona de forma autónoma con archivos locales y sin servidor relé. |
