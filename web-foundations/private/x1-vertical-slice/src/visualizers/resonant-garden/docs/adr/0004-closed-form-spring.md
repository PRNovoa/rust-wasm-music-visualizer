# ADR 0004: Closed-form spring instead of Euler steps

Status: accepted (2026-12-03), implemented in `rust/src/lib.rs`.

## Context

Each stem is a damped spring pulled toward a target bend. The course kernel makes a point of using seconds rather than frames: the same second of input must give the same result at 30 Hz and 144 Hz.

## Decision

Step the spring with the exact solution of the underdamped oscillator over `delta_seconds`. With `y = position − target`, `ω0 = 2π · frequency_hz`, damping ratio `ζ` and `ωd = ω0 · sqrt(1 − ζ²)`:

```text
y(t) = e^(−ζ·ω0·t) · ( y0·cos(ωd·t) + ((v0 + ζ·ω0·y0) / ωd) · sin(ωd·t) )
```

Velocity is the derivative of the same expression. `ζ` is clamped below 1 so only the underdamped branch exists.

## Alternative rejected

**Semi-implicit Euler** (`v += a·dt; x += v·dt`). It is three lines and cheap, but its result depends on the step size, it gains or loses energy as frame rate changes, and it becomes unstable when `dt · ω0` is large, which happens after a stalled frame. It would need sub-stepping and a stability clamp to be safe.

## Consequences

- Frame-rate invariance is exact while the target is constant across a step. When the target changes every frame the result still depends slightly on when it was sampled; state that honestly.
- Two exports compute overlapping math, one returning position and one velocity, because a scalar C ABI returns one value ([ADR 0002](0002-scalar-c-abi-kernel.md)).
- Tests written first and now passing: silence converges to rest, zero state stays zero, 30 Hz and 144 Hz agree within 1e-4, hostile inputs stay finite and bounded.
- Observed in the browser: the sway's half period matched the formula within about 15 ms ([A1 evidence](../evidence/a1.md)).
- The formula was derived for this project and has not been compared against a published source yet; do that before the defence.
