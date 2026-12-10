# Phase A2: Playable composition

Part of the [general plan](../roadmap.md). Goal: the full garden, three species with real occlusion, two meaningful controls, deterministic transport behaviour, responsive layout and reduced motion.

Budget: one studio, 240 minutes. Branch: `feat/a2-garden`. Entry: [A1](phase-a1-signal-to-form.md) exit gate met and tagged.

## Status

Built on 2026-12-03 on branch `feat/a2-garden`, by the AI assistant at the student's request. Results and measurements are in [A2 evidence](../evidence/a2.md).

Differences from the steps below:

- Steps 3, 5 and 8: nothing was checked by hand or in the performance panel. Depth was checked with two screenshots from opposite sides, not a full orbit; allocation was checked by reading `update`, not by profiling.
- Step 9: the 0.6 s smoothing under reduced motion was already the host's behaviour and was kept, not rebuilt.
- Step 2: the layout also returns a per-stem tint, and the bed and stems were made smaller than first drawn so the garden fits the host's camera.
- The risk about the audio-driven camera was not assessed: it stays on by default, as in the host.
- Not planned: after the student saw the first version and called the stems ugly, the cylinders were replaced by modelled plants in `src/visualizers/plants.ts`.
- Not planned: without a GPU the modelled garden ran at about 5 frames a second, so the visualizer now draws less when frames stay slow (no shadows, then fewer plants).
- Not planned: one host browser test assumed its steps finish before the 14 s test file ends. Without a GPU the garden renders slowly enough to break that, so the test now presses Play again if the track has ended; its checks are unchanged.

## Steps

| # | Min | Step | Detail | Done when |
| --- | ---: | --- | --- | --- |
| 1 | 10 | Review A1 | Compare the A1 prediction with what was observed; write one corrected assumption in `docs/evidence/a2.md` | Written |
| 2 | 30 | `src/garden/layout.ts` | Seeded generator (a small PRNG such as mulberry32; no dependency). Returns, per stem: species, position inside its depth band, height, base frequency with a small spread, phase-free. Tests: same seed gives identical output, different seeds differ, every stem lies inside the ground radius, counts per species match the request | Unit tests green |
| 3 | 45 | Instancing | One `InstancedMesh` per species (three), plus one for the glowing tips. A single reused `Object3D` or `Matrix4` composes each instance matrix from position, wind direction and bend; set `instanceMatrix.needsUpdate` once per mesh per frame. No allocation inside `update` | About 150 stems render and bend; no per-frame garbage visible in the performance panel |
| 4 | 20 | Composition and light | Ground disc, key light with shadow map sized to the bed, ambient fill, default camera at a 3/4 angle so depth bands overlap. Materials: `MeshStandardMaterial`, tips emissive driven by `glow` | Front stalks visibly occlude reeds; shadows fall on the ground |
| 5 | 10 | Depth check | Orbit the camera through 360°; confirm near stems always hide far ones and nothing draws through. Screenshot from two opposite angles | Two screenshots in `docs/evidence/` |
| 6 | 30 | Control: Resilience | Labelled range input in `index.html`, value shown as text, wired through `src/main.js` to the damping ratio passed to `simulation.step`. Predict first: lower value means longer sway. Test: with the same input sequence, the lower setting has larger remaining displacement after one second | Unit test green; keyboard arrows change it |
| 7 | 25 | Control: Wind direction | Labelled range 0–360°, wired to the bend axis in the visualizer. Test: bend direction vector matches the angle | Unit test green; visible in the browser |
| 8 | 20 | Deterministic pause, seek, reset | Test: same seed and same sequence of features and deltas give identical instance matrices; after `reset()` state equals a fresh instance. Browser: after a pause the garden keeps swaying and settles on its own, seek and reset bring it to rest at once | Tests green; checked by hand |
| 9 | 20 | Reduced motion | When the flag is set, bends are ignored (stems upright), glow and daylight use a time constant of at least 0.6 s. Initial value follows the OS preference (host behaviour, re-verify) | Module test: transforms identical under reduced motion while features change |
| 10 | 15 | Responsive layout | Check 390 px wide and a laptop width; controls remain reachable and labelled; `resize` keeps the garden framed | Screenshot at both widths |
| 11 | 10 | Stack decision | Update [ADR 0002](../adr/0002-scalar-c-abi-kernel.md) with what was observed: stem count, kernel calls per frame, measured frame time. Mark it accepted or reopen it | ADR has observed numbers, labelled with the machine used |
| 12 | 5 | Close | Update architecture and `AI-USE.md`, pull request, tag `v0.2.0` | CI green |

Commits: `feat(garden): add seeded layout`, `feat(garden): render instanced species`, `feat(controls): add resilience and wind direction`, `feat(a11y): honor reduced motion in the garden`, `docs: record A2 evidence and stack decision`.

## Exit gate (brief's A2 evidence)

- [x] Original 3D composition: steps 3–5.
- [x] Two meaningful controls: steps 6–7.
- [x] Deterministic pause, seek, reset: step 8.
- [x] Responsive layout: step 10.
- [x] Reduced-motion behaviour: step 9.
- [x] Short stack decision comparing two approaches: step 11.

Ticked on automated evidence only; see "Not verified" in the A2 evidence.

## If time runs short

Cut in this order: glowing tips as a separate instanced mesh (tint the stalk instead), shadows, the wind-direction test (keep the control). Do not cut reduced motion, the determinism test or the stack decision.

## Risks

| Risk | Response |
| --- | --- |
| Instance matrix maths is wrong (stems detach from the ground) | Build it for one species first and compare against the A1 single stem |
| Frame time rises with stem count | Lower the count; it is a parameter. Record the number that holds 60 fps on this laptop |
| The host's camera drift fights the composition | Disable the audio-driven camera option by default and say why |
