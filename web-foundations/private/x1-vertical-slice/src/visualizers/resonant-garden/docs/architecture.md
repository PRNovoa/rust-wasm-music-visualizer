# Architecture

Status: **A3 released**, then the setting and the travelling wind were added (2026-12-06). Every file below exists. The garden is 160 instanced stems in three species with two controls, in a meadow with a country around it. The host's reference visualizer and kernel have been replaced.

The design follows the course's X1 vertical slice ("Tidal Orrery"), which supplies the host. See [ADR 0001](adr/0001-course-x1-host.md) and [references](references.md#course-material).

## Data path

```mermaid
flowchart TD
	file[Local audio file or test tone] --> media[HTMLAudioElement<br/>decode, seek, loop]
	media --> gain[GainNode]
	gain --> analyser[AnalyserNode<br/>2048-sample FFT]
	analyser --> speakers[Speakers]
	analyser --> features[features.js<br/>rms, bass, mid, high in 0..1]
	features -- raw --> wind[wind.ts<br/>last seconds of features]
	wind -- sound from distance / 9 s ago --> sim[simulation.ts<br/>per-stem position and velocity]
	features -- smoothed rms and high --> values
	layout[layout.ts<br/>seeded stems] --> sim
	layout --> visualizer
	sim <--> kernel[Rust/Wasm kernel<br/>bend_target, spring step, smooth]
	sim --> values[Bounded values<br/>bend per stem, gust profile,<br/>daylight, glow, wind direction]
	values --> visualizer[createVisualizer<br/>Resonant Garden]
	visualizer --> gpu[Three.js / WebGL2<br/>depth-tested scene]
	controls[HTML controls and keyboard] --> media
	controls -- resilience --> sim
	controls -- wind direction --> values
	controls -- wind direction --> sim
```

One audio graph, one clock and one frame loop, all owned by the host. The visualizer never touches audio, the DOM or the kernel; the kernel never touches the browser.

## Ownership

| Part | File | Owner | Responsibility |
| --- | --- | --- | --- |
| Audio transport | `src/audio.js` | Course host, edited: a second built-in sound (`useMusic`), which is what the page starts with | One media element and audio graph, play/pause/seek/loop/gain, the labelled clocks, disposal |
| Clocks | `src/clocks.js` | Course host, unchanged | Track time, the audio context's time and the time that reaches the ear, kept apart and labelled |
| Feature extraction | `src/features.js` | Course host | Normalized `rms`, `bass`, `mid`, `high`; silence gate |
| Host shell | `src/main.js`, `index.html`, `src/style.css` | Course host, edited: imports, kernel loading, the simulation call, the Resilience and Wind direction controls, reset wiring, diagnostics, page text, a lower camera that sees as far as the sky, and a dark ground behind the notes drawn over the stage | DOM, keyboard, Wasm loading, renderer, camera, frame loop, status and errors |
| Kernel | `rust/src/lib.rs` | **Student** | Spring step, bend curve, smoothing; native tests |
| Kernel loader | `src/kernel.ts` | **Student** | Fetch and instantiate the Wasm file, typed exports, failure reporting |
| Simulation | `src/garden/simulation.ts` | **Student** | Per-stem position and velocity, calls the kernel each frame with the sound that has reached each stem, produces `values` and the gust profile, `reset()` |
| Wind | `src/garden/wind.ts` | **Student** | A fixed-rate record of the last seconds of features; how far downwind a point is; strength of the wind at a distance, read from a gust profile |
| Visualizer | `src/visualizers/resonant-garden.ts` | **Student** | Owned scene subtree drawn from `values`: one instanced mesh per species and one for the tips, the lights, and the surroundings; `update`/`resize`/`dispose`. No kernel or audio access |
| Surroundings | `src/visualizers/surroundings.ts` | **Student** | Puts together everything around the bed, borrows the scene's fog for the haze, and passes on wind, light and how much to draw |
| Land | `src/visualizers/terrain.ts` | **Student** | Height of the ground at any point: flat under the bed, rolling in the meadow, raised under the castle, the windmill and the ruin, hollowed for the pond; where the wheat plots are and where there is water |
| Backdrop | `src/visualizers/backdrop.ts` | **Student** | Sky dome, sun, meadow, hills and clouds; where the sun stands, which the key light uses |
| Field | `src/visualizers/field.ts`, `src/visualizers/flowers.ts` | **Student** | Grass, wheat in its plots and wild flowers around the bed, one mesh each, leaning with the gust that has reached them |
| Drawn wind | `src/visualizers/streaks.ts` | **Student** | Ribbons in the air that travel at the speed of the wind where they are and fade with it |
| Scenery | `src/visualizers/scenery.ts`, `src/visualizers/pennants.ts` | **Student** | Where everything in the country stands. Castle, windmill, cottages and the smaller things from `props.ts`, then trees, bushes, rocks and mushrooms, merged into one mesh in that order so that slow machines can drop the end of it; mountains and moon; the sails that turn and the pennants that stream with the wind |
| Smaller buildings and things | `src/visualizers/props.ts` | **Student** | Chapel, barn, ruined tower, well, haystack, fence, wall, sheep, mushrooms and pond, each as painted shapes standing on 0, 0 |
| Life | `src/visualizers/life.ts` | **Student** | Birds in flocks, butterflies and chimney smoke, one mesh each, moved by the wind where they are and at rest without it |
| Shape helpers | `src/visualizers/build.ts` | **Student** | Paint a shape one colour, merge many shapes into one geometry, make a ball uneven, give a shape flat faces, a ridged roof; the colours of stone, tile, thatch and timber |
| Plant shapes | `src/visualizers/plants.ts` | **Student** | One geometry per species and one for the bud, each one unit tall, built by sweeping a profile along a curve; colours on the vertices |
| Layout | `src/garden/layout.ts` | **Student** | Which stems exist, where, how tall, facing which way and how fast each swings, from a seed. Species frequencies, depth bands and counts |

## Contracts

### Features

Refreshed by the host before every `update`. All values are finite and in 0..1; silence is exactly zero.

| Field | Meaning |
| --- | --- |
| `rms` | Overall level of the current analyser window |
| `bass` | Relative energy, 35–250 Hz |
| `mid` | Relative energy, 250–2000 Hz |
| `high` | Relative energy, 2–10 kHz |

These are relative readings, not calibrated loudness, pitch or beats.

### Kernel contract

Scalar `f32` in, scalar `f32` out, through plain C ABI exports. The kernel keeps no state: the caller passes the previous position and velocity. See [ADR 0002](adr/0002-scalar-c-abi-kernel.md).

| Export | Inputs | Output and bound |
| --- | --- | --- |
| `bend_target(energy)` | Feature in 0..1 | Nonlinear curve, 0..1 |
| `spring_position(position, velocity, target, delta_seconds, frequency_hz, damping_ratio)` | Previous state and target | New position, −2..2: a target is 0..1 and the spring may overshoot it |
| `spring_velocity(position, velocity, target, delta_seconds, frequency_hz, damping_ratio)` | Same arguments | New velocity, −128..128 bend units per second |
| `smooth(previous, input, delta_seconds, tau_seconds)` | Previous value and input | Exponential smoothing, 0..1 |

Every export treats NaN and infinities as silence or a default, and clamps `delta_seconds` to 0..0.1. The spring clamps `frequency_hz` to 0.2..8 (default 1) and `damping_ratio` to 0.05..0.95 (default 0.25), so it is always under-damped. A step of zero seconds returns the state unchanged. The constants are at the top of `rust/src/lib.rs`.

### Visualizer lifecycle

The host's contract, unchanged:

```ts
createVisualizer({ scene, THREE, features, options }): {
	update({ values, time, delta, reducedMotion }): void; // values: { bends, gusts, daylight, glow, windRadians }
	resize({ width, height, pixelRatio }): void;
	dispose(): void; // idempotent
}
```

The module adds and removes only its own root group. It does not change the scene background, replace the camera, start a second animation loop or create an audio graph. It does replace `scene.fog` with its own haze, because fog belongs to the scene and not to an object in it, and `dispose()` puts back the fog it found. `dispose()` frees every geometry, material and texture it created, once.

`values.gusts` is optional: without it the air is calm and everything around the bed rests.

## Time and discontinuities

- Motion uses elapsed seconds (`delta`), never a frame count.
- Seek, reset, a new track and a return from a background tab are discontinuities: the host clears feature history and calls the simulation's `reset()`, which zeroes spring state.
- `requestAnimationFrame` schedules drawing, not audio. No sample-accurate audio-to-picture alignment is claimed.

## Failure paths

| Failure | Behaviour |
| --- | --- |
| Wasm file missing or fails to instantiate | Playback is not started disconnected from the visual; status region explains how to recover |
| WebGL2 unavailable or context lost | Audio pauses, status message shown, controls stay usable; restoring the context re-enables Play |
| A file that is not audio, or is empty | Refused before loading: the current track keeps playing and a message says what to choose |
| An audio file the browser cannot decode | It replaces the track, because only loading reveals it is broken. Playback stops, the message says to choose another file or use the test tone, and every control stays usable |
| Non-finite numbers at the kernel boundary | Clamped to silence inside Rust |
| No usable GPU, or frames that stay slow | The garden drops its shadows and half of the field and the trees, then draws half and a quarter of its plants with no grass or flowers around them and, in the end, no trees; sound, controls and motion keep working |

The first four are inherited from the host and were re-verified after our edits; each has a browser test, listed in [A3 evidence](evidence/a3.md).

Springs are fed the raw features, because the spring is itself the smoothing. The host still smooths every feature with `smooth` for the meters, and the smoothed `rms` becomes daylight. Pausing stops the sound, not the stems: features go to zero and the springs decay on their own.

A stem leans by `bend × 0.7` radians (`MAX_BEND_RADIANS`, Designed), so the largest bend the kernel can return keeps it above the ground.

## Garden

`createLayout(seed, counts)` plants the stems with a small seeded generator, so the same seed gives the same garden on every load; the page uses seed 2026. Stems come grouped by species, which lets each species be one contiguous range of the bend array and one `InstancedMesh`.

| Species | Band | Sway | Depth band (camera looks from +z) | Stems |
| --- | --- | --- | --- | ---: |
| Reeds: a cattail with three leaves | `bass` | 0.8 Hz ±10% | Back | 40 |
| Grasses: a tuft of six leaves | `mid` | 1.6 Hz ±10% | Middle | 60 |
| Stalks: a thin arching stem with a glowing bud | `high` | 3 Hz ±10% | Front | 60 |

All Designed. Each frame the visualizer writes one matrix per plant: its planted position, its own turn, a lean of the whole plant from its base by its bend toward the wind, and an even scale by its height. A bud is modelled in its stalk's space and takes the same matrix. The lean is rigid: the curves are in the shapes, and a plant does not flex along its length. `update` reuses the same scratch objects, so it allocates nothing. Instanced meshes are not frustum-culled because their instances move.

The visualizer also watches the frame time it is given. When frames stay slower than 20 a second for 1.5 s it draws one step less: without shadows and with half the grass, flowers, trees, bushes and rocks; then half the plants, no grass or flowers and a quarter of the trees; then a quarter of the plants and no trees (`QUALITY` in the visualizer, Designed). What is built (castle, windmill, cottages, stones) is always drawn. It never steps back up, and it changes only what is drawn: the simulation still moves every stem. The current step is in the root group's `userData.quality`.

A plant's turn comes from a second seeded stream used only for looks, so changing how plants look never moves a stem or changes its frequency.

| Control | Reaches | Effect |
| --- | --- | --- |
| Resilience | `simulation.step(..., dampingRatio)` | Damping ratio of every spring, 0.15–0.90 |
| Wind direction | `values.windRadians` and `simulation.step(..., windRadians)` | The way the wind blows in the ground plane: stems lean that way, and the sound reaches the stems upwind first |

Under reduced motion the visualizer draws every bend as zero and leaves everything around the bed at rest; daylight and glow still change, smoothed by the host with a time constant of at least 0.6 s. Measurements are in [A2 evidence](evidence/a2.md).

## Wind and setting

The wind is the sound, delayed. `wind.ts` keeps the features of the last few seconds in a ring, sampled 120 times a second whatever the frame rate. Each frame the simulation works out how far downwind each stem stands, measured from the upwind edge of the bed along the wind's direction, and feeds its spring the sound from `distance / 9` seconds ago (`WIND_SPEED`, Designed). A stem with no place gets the sound at once, as before. `reset()` clears the record with the springs.

The simulation also fills `gusts`: 32 strengths from the upwind edge of the bed to the far end of the field, each the delayed level through the kernel's `bend_target` and `smooth` (0.2 s). It is the only thing the surroundings know about the sound. `strengthAt(gusts, distance)` reads it; the grass, the wheat, the flowers, the streaks, the pennants, the sails, the clouds, the birds, the butterflies and the smoke all call it with where they stand. None of them has state that outlives the wind: in calm air they are at rest, and the only clocks are the shimmer and ripple phases, which stop under reduced motion.

Everything that stands still is built once from simple shapes and merged: the country is one mesh and one draw call (about 100,000 triangles), the grass and wheat one, the flowers one. Grass, flowers, streaks, pennants, birds, butterflies and smoke move by rewriting corner positions in a buffer that is allocated once; nothing is allocated per frame. The whole scene is 19 draw calls. The country's mesh is ordered: what is built, then the smaller things people put there, then trees and other wild things, so the quality steps can draw less of it by shortening the range drawn, and never cut a thing in two. The land is a function, `heightAt(x, z)`: the meadow mesh, every blade and flower and every building ask it for the height of the ground where they stand, so nothing floats or sinks.

## Checks and release

| Layer | Where | Runs |
| --- | --- | --- |
| Kernel maths | `rust/src/lib.rs` | `cargo test`, natively |
| Modules through the compiled kernel | `test/*.test.ts`, `test/*.test.mjs` | `node --test`; no browser |
| Wasm boundary | `test/wasm-boundary.mjs` | Node, against the built `.wasm` |
| The page | `test/e2e/instrument.spec.js` (host's suite, extended), `test/e2e/release.spec.ts` (release checks), `test/e2e/wind.spec.ts` (the wind crosses the garden), `test/e2e/music.spec.ts` (the built-in music and the clocks), helpers in `test/e2e/support.ts` | Playwright in Chromium, against the production build |

The page exposes its state to the browser tests through `window.orreryTest()`, only when opened with `?test`.

CI (`.github/workflows/ci.yml`) runs `pnpm run check` and `pnpm test` on every pull request and on every push to `main`. On `main` only, and only after those pass, the same job builds the site for the `/rust_wasm_music_visualizer/` path and uploads `dist/`, and a second job publishes that upload to GitHub Pages. The second job alone can publish; pull requests cannot reach it. They are two jobs because publishing in the same job as the upload failed: the upload was not listed yet when the publishing step looked for it.

## Decisions

- [ADR 0001: start from the course X1 host](adr/0001-course-x1-host.md)
- [ADR 0002: scalar C ABI kernel instead of wasm-bindgen](adr/0002-scalar-c-abi-kernel.md)
- [ADR 0003: TypeScript for student-owned modules](adr/0003-typescript-student-modules.md)
- [ADR 0004: closed-form spring instead of Euler steps](adr/0004-closed-form-spring.md)
