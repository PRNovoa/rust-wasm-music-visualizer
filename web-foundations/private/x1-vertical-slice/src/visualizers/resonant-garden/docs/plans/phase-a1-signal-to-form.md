# Phase A1: Signal to form

Part of the [general plan](../roadmap.md). Goal: one stem bends with the bass through our own Rust kernel, returns to rest in silence, and one prediction is checked in the browser.

Budget: one studio, 240 minutes. Branch: `feat/a1-kernel-and-stem`. Entry: [phase 0](phase-0-setup.md) exit gate met.

In class the individual check is done without generation tools: be able to write a bounded mapping and its silence test by hand, and to trace one feature value from JavaScript through Rust to a mesh property.

## Status

Built on 2026-12-03 on branch `feat/a1-kernel-and-stem`, by the AI assistant at the student's request. Merged as pull request #1 and tagged `v0.1.0`. Results and measurements are in [A1 evidence](../evidence/a1.md).

Differences from the steps below:

- Step 1 and the by-eye part of step 11 were not done: nobody listened or watched. The prediction was checked by measuring the bend in headless Chromium instead.
- Step 7: the simulation returns only the bends. Daylight is the host's smoothed `rms`, so no `glow` value exists yet.
- Step 8: the host's reference visualizer and its test were deleted, not kept alongside.
- A stem's position is bounded to −2..2, not −1..1, so it can overshoot its target.
- Not planned but needed: the "See how it works" page and the page titles were rewritten for the garden.

## Steps

Tests come first in every step that changes behaviour: write the failing test, see it fail, then implement.

| # | Min | Step | Detail | Done when |
| --- | ---: | --- | --- | --- |
| 1 | 15 | Listen and predict | Play the test tone and one own track on the host. Write the tail-length prediction from [concept](../concept.md#predictions-to-check-in-the-browser) into `docs/evidence/a1.md` before building | Prediction is written with numbers |
| 2 | 20 | `bend_target` | Tests: 0 maps to 0, 1 maps to 1, monotonic, NaN and ±∞ map to 0, output always in 0..1. Then implement a soft curve (for example `unit(energy).powf(0.6)`; the exponent is **Designed**) | `cargo test` green |
| 3 | 50 | Spring pair | Tests: zero state with zero target stays exactly zero; from a displaced state with zero target, position and velocity converge toward 0; one second at 30 Hz and at 144 Hz with a constant target agree within 1e-4; every hostile combination stays finite and inside bounds; `delta_seconds` of 0 returns the input state. Then implement `spring_position` and `spring_velocity` from [ADR 0004](../adr/0004-closed-form-spring.md), sharing one private helper | `cargo test`, `cargo clippy -- -D warnings`, `cargo fmt --check` green |
| 4 | 10 | Keep `smooth`, drop the orrery mappings | Remove `aperture`, `core_scale`, `radiance` and their tests; keep `unit` and `smooth` (credited to the host) | Tests green |
| 5 | 15 | Wasm boundary test | Update `test/wasm-boundary.mjs` to the new export names and bounds, including the 30 vs 144 Hz replay through the compiled module | `pnpm run test:browser` green |
| 6 | 20 | `src/kernel.ts` | Typed `Kernel` interface with the four exports; `loadKernel(url)` that fetches, instantiates and throws a named error if an export is missing. Replace the inline loader in `src/main.js` with it, keeping the host's error message path | Type check passes; deleting the `.wasm` file shows the host's recovery message |
| 7 | 25 | `src/garden/simulation.ts` | Owns two `Float32Array`s (position, velocity). `step(features, delta, params)` calls the kernel per stem and returns `{ bends, glow, daylight }`; `reset()` zeroes state. Test with the real compiled kernel in Node: silence keeps zeros, reset clears a displaced state | Unit test green |
| 8 | 35 | `src/visualizers/resonant-garden.ts`, one stem | Ground disc, one tapered cylinder whose geometry is translated so the pivot is at its base, one key light with shadows. `update` rotates the stem by `values.bends[0]` times a maximum angle. `dispose` frees everything once and is safe to call twice | Adapted copy of the host's module test passes: transforms repeat for the same values, reduced motion keeps the stem upright, each resource disposed once |
| 9 | 15 | Wire into the host | In `src/main.js`: import our module instead of the orrery, call `simulation.step` where the orrery values were computed, call `simulation.reset()` inside `clearHistory()`. Feed the springs the raw features (the spring is the smoothing) and keep `smooth` only for `rms` to daylight | Stem bends with the bass on the test tone |
| 10 | 15 | Silence, seek, reset in the browser | Fixture's silent section, then seek mid-swing, then reset | Stem rests in silence; no inherited sway after seek or reset; console clean |
| 11 | 10 | Check the prediction | Pause on a loud passage with frequency 0.8 Hz, then 3 Hz; time the visible sway | Observed result and any correction written in `docs/evidence/a1.md`, with a screenshot |
| 12 | 10 | Close | Update [architecture](../architecture.md) with real file names and kernel ranges, update `AI-USE.md`, commit, open the pull request, tag `v0.1.0` after merge | CI green |

Commits, one per verified milestone: `feat(kernel): add bend curve and closed-form spring`, `test(wasm): cover spring exports`, `feat(garden): add simulation state and single-stem visualizer`, `docs: record A1 evidence`.

## Exit gate (brief's A1 evidence)

- [ ] One working Wasm mapping: steps 2–5.
- [ ] One visible 3D response: step 9.
- [ ] Silence-safe output: steps 3, 7 and 10.
- [ ] Concept sketch: [concept](../concept.md), revised if the build changed it.
- [ ] Data-path diagram: [architecture](../architecture.md), corrected.
- [ ] One prediction checked in the browser: step 11.

## If time runs short

Cut in this order: daylight from `rms`, shadows, the `kernel.ts` extraction (keep the host's inline loader). Do not cut the spring tests or the silence check.

## Risks

| Risk | Response |
| --- | --- |
| Closed-form maths takes too long | Ship `bend_target` plus the host's `smooth` driving the stem, and move the spring to the start of A2. A1 only requires one mapping |
| Feature values are too small to see | Tune the curve exponent and maximum angle; record them as **Designed** |
| Per-stem state location turns out awkward | It is one file; revisit in A2 before instancing multiplies it |
