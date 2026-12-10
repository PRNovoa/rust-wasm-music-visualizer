# References, libraries and tooling

Checked 2026-12-01. Versions are what the registries and the local machine reported that day, not a tested lockfile.

## Course material

| What | Where | Use |
| --- | --- | --- |
| Teaching pack | <https://github.com/ruvebal/web-atelier-udit/tree/main/frontend-pedagogy/DEV_PLAN/RUST-WASM-MUSIC-VISUALIZER> (read at commit `c7d3951`, MIT) | Source of the brief. `ARCHITECTURE.md`, `CURRICULUM.md` and `TEACHER-GUIDE.md` explain what each studio expects |
| Runnable starter, X1 "Tidal Orrery" | <https://github.com/ruvebal/rust-wasm-music-visualizer> (commit `8850af1`, no license file; `src/clocks.js` and its test from the later `b9a720c`), app in `web-foundations/private/x1-vertical-slice/` | The host we plan to build on ([ADR 0001](adr/0001-course-x1-host.md)). Its README documents the module contract and every Rust function |
| Live demo | <https://ruvebal.github.io/rust-wasm-music-visualizer/> | Reference behaviour for transport, keyboard and reduced motion |
| Our copy of the brief | [CHALLENGE.md](CHALLENGE.md) | Requirements and rubric |

Author of all course material: Rubén Vega Balbás, UDIT.

## Libraries

The starter's choices are kept unless there is a reason to change them, because its tests were verified against those versions.

| Library | Starter uses | Latest seen | Plan |
| --- | --- | --- | --- |
| `three` | `^0.180.0` | 0.187.0 | Keep the starter's range for A1; upgrade only if a needed feature requires it |
| `vite` | `^7.1.7` | 8.4.0 | Keep the starter's range |
| `@playwright/test` | `^1.65.1` | 1.65.1 | Keep; browser acceptance tests |
| `typescript` | not used | 7.0.2 | Added in phase 0 for `tsc --noEmit` ([ADR 0003](adr/0003-typescript-student-modules.md)) |
| `@types/three` | not used | 0.187.0 | Added at 0.180.0, matching the installed `three`; `@types/node` added for test files |
| Rust crates | none | — | None. The kernel stays dependency-free ([ADR 0002](adr/0002-scalar-c-abi-kernel.md)) |

## Research: candidates evaluated

Researched 2026-12-01 through web search and the npm and crates.io registries. Pages could not be opened directly in that session, so verdicts rest on search summaries and registry metadata; read the linked source before relying on a detail.

### Worth adding

| Candidate | Version, license | Use | When |
| --- | --- | --- | --- |
| `lil-gui` | 0.21.0, MIT | Development-only panel to tune the **Designed** constants (frequencies, damping, bend curve) live. Not a substitute for the labelled, accessible controls | A1–A2, removed or hidden from the release build |
| `stats-gl` | 4.2.3, MIT | FPS, CPU and GPU timing overlay for the weaker-device measurement, alongside `renderer.info` | A3 |
| Spector.js | browser extension | Inspect draw calls and state when checking instancing and depth | A2–A3, no dependency |
| `@axe-core/playwright` | 4.14.1, MPL-2.0 | Automated DOM and ARIA checks on the controls. It does not judge what the canvas draws or whether motion is reduced | A3 |
| Playwright `reducedMotion: 'reduce'` | built in | Emulate the OS preference in a browser test; our render loop must still be checked, because CSS emulation cannot stop canvas drawing | A2–A3 |
| `oxlint` | 1.96.0, MIT | Lint for `src` and `test`, same tool as earlier coursework; added in phase 0 and the host passes it unchanged. No formatter over host files, to keep the diff against the starter small | Phase 0 |
| `proptest` | 1.12.0, dev-dependency only | Property tests for kernel bounds: any `f32` in, finite bounded value out. Does not ship in the Wasm file, so [ADR 0002](adr/0002-scalar-c-abi-kernel.md) still holds | Optional, A3 |

### Reference only, not adopted

| Candidate | Finding | Why not |
| --- | --- | --- |
| Meyda 5.6.3 (MIT) | Real-time Web Audio feature extraction; RMS, spectral features, spectral flux. Last npm publish April 2024; its v6 beta changes how flux is computed | The host already extracts the features and that boundary is shared. Useful as vocabulary, and as a reference if the onset stretch goal is attempted |
| Essentia.js 0.1.3 | Wasm port of Essentia with onset and tempo algorithms | AGPL-3.0 and last published in 2022; the license would bind this public repository |
| `damped-springs` crate 1.0.0 | Rust port of Ryan Juckett's closed-form damped spring, precomputing coefficients per spring | The kernel must be student-authored. Read the article instead and write our own |
| `wasm-bindgen` 0.2.130, `wasm-pack` 0.15.1 | Generated glue and types | [ADR 0002](adr/0002-scalar-c-abi-kernel.md) |
| `wasm-opt` (binaryen 132), `twiggy` 0.8.0 | Size optimizer and size profiler for Wasm | The kernel is a few pure functions already built with `opt-level = "s"` and LTO; measure the file before adding a build step |
| Three.js `WebGPURenderer` | Imported from `three/webgpu`, a different build | The brief's baseline is WebGL2; no feature we need requires it |
| `three` 0.187 upgrade | Release notes for r181–r187 were not confirmed | Stay on the starter's `^0.180.0`; read the official migration guide before any upgrade |
| `vitest` 5.1.2 | Test runner | Not needed: `node --test` ran a TypeScript test importing a `.ts` module on Node 26.12 (checked locally 2026-12-01) |
| `fast-check` 4.11.0, Biome 2.6.9, Tweakpane 4.0.5, `three-perf` 1.0.11 | Alternatives to the choices above | One tool per job is enough |
| React, React Three Fiber, `@rive-app/webgl2` | — | The host is framework-free; Rive is stretch work in the brief |

### Technique references

- **Damped spring, closed form:** Ryan Juckett, [Damped Springs](https://www.ryanjuckett.com/damped-springs/). Written for game developers; derives the under-, critically and over-damped cases. Check its formulas against [ADR 0004](adr/0004-closed-form-spring.md) before implementing; the article was not opened here.
- **Instanced vegetation:** [al-ro's grass](https://al-ro.github.io/projects/grass) (100,000 instanced quads; wind as sine waves rotating vertices around the blade base), Codrops [How to make the fluffiest grass with Three.js](https://tympanus.net/codrops/2025/02/04/how-to-make-the-fluffiest-grass-with-three-js/) (`onBeforeCompile` on a standard material and a custom depth material so shadows follow the bend), the forum's [simple instanced grass example](https://discourse.threejs.org/t/simple-instanced-grass-example/26694).
- **What we take from them:** bending in the vertex shader keeps the base fixed and curves the blade; when vertices are displaced, set `frustumCulled = false` or enlarge the bounds; shadows need the same displacement in the depth material. Their wind is a decorative sine wave; ours is spring state driven by audio, fed per instance. That is the stretch path after rigid rotation works.
- **Static scenery as one mesh:** keaukraine, [Stylized Castle WebGL demo](https://dev.to/keaukraine/stylized-castle-webgl-demo-1k29) (static objects merged into a few meshes, vertex colours instead of textures), and Josh Marinacci, [Procedural geometry: trees](https://medium.com/@joshmarinacci/procedural-geometry-trees-896cc06f54ce) (one material after merging, so colour goes on the vertices). Read for the approach; no code taken, and the second uses an API Three.js has removed. Our version is `merge` and `paint` in `src/visualizers/build.ts`.
- **Look of a fantasy medieval country:** marketplace listings of stylised asset packs, looked at as pictures only, nothing downloaded: [Low-Poly Medieval Environment Pack](https://www.artstation.com/marketplace/p/56b3W/low-poly-medieval-environment-pack-buildings-landscapes-props), [Low Poly Medieval Farm Windmill](https://forums.unrealengine.com/t/ronlagasca-low-poly-medieval-farm-windmill-stylized/2764919). For the field: [Morning mist in the marsh](https://michaelqpowell.com/2012/10/14/morning-mist-in-the-marsh), and the three.js forum threads [Simple instanced grass example](https://discourse.threejs.org/t/simple-instanced-grass-example/26694) and [Field of grass swaying in the wind](https://discourse.threejs.org/t/field-of-grass-swaying-in-the-wind/13965).
- **Project-local Three.js skills:** `threejs-fundamentals` and `threejs-performance` in `.claude/skills/`, written for Three.js r186 while this project uses 0.180. From them: the sky as a dome drawn from inside without fog, the fog colour equal to the horizon's, merged static geometry for one draw call, no allocations in the frame loop, and measuring before optimizing.
- **Analyser behaviour:** [`AnalyserNode.smoothingTimeConstant`](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/smoothingTimeConstant) defaults to 0.8 and smooths frequency data only, not time-domain data. The host sets it to 0 so all smoothing is ours and explainable.
- **Rust to Wasm without bindgen:** Surma, [Rust to WebAssembly the hard way](https://surma.dev/things/rust-to-webassembly/); size settings in the [Rust and WebAssembly book](https://rustwasm.github.io/book/reference/code-size.html).
- **Three.js profiling:** [stats-gl](https://github.com/RenaudRohlinger/stats-gl), and the forum thread on [profiling tools](https://discourse.threejs.org/t/performance-profiling-tools-cpu-gpu/17469).
- **Reduced motion in tests:** Microsoft Edge DevTools, [verify a page is usable with animation turned off](https://learn.microsoft.com/microsoft-edge/devtools-guide-chromium/accessibility/test-reduced-ui-motion).

## Tooling on this machine

| Tool | Found | Needed |
| --- | --- | --- |
| Rust | rustc and cargo 1.100.1 | Edition 2024 support: yes |
| Wasm target | `wasm32-unknown-unknown`, installed 2026-12-01 | Required to build the kernel |
| Node.js | 26.12.0 | Starter asks for 22.12 or later |
| Package manager | pnpm 12.15.0, npm 12.2.1 | pnpm; the starter ships an npm lockfile, so a pnpm lockfile is generated on import |
| Playwright browser | not checked | `pnpm exec playwright install chromium` before the browser tests |

## Technical references

- Web Audio: [AnalyserNode in the specification](https://www.w3.org/TR/webaudio/#AnalyserNode), [MDN visualizations guide](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Visualizations_with_Web_Audio_API), [`AudioContext.getOutputTimestamp`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp).
- Three.js: [InstancedMesh](https://threejs.org/docs/#api/en/objects/InstancedMesh), [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer), [how to dispose of objects](https://threejs.org/manual/pages/how-to-dispose-of-objects.html), [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html).
- Rust: [The Rust Programming Language](https://doc.rust-lang.org/book/) chapters 1, 4–6, 9 and 11 (the course reading path), [Rust and WebAssembly without a bundler: `wasm32-unknown-unknown` target notes](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html).
- Accessibility: [`prefers-reduced-motion`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion), [WCAG 2.2 success criterion 2.3.3, animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html), [ARIA live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions).
- Spring maths: the damped harmonic oscillator solution used in [ADR 0004](adr/0004-closed-form-spring.md) is standard; cite the textbook or page actually read when writing the defence.

The Three.js `InstancedMesh` and Rust platform-support links were written from memory and not opened today; check them before citing.

## tack sets

[tack](https://github.com/nbfrodri/agent-tack) is the project owner's own setup for AI coding assistants, used throughout development. Its role here is described in the [README](../README.md#development-process).

The first six sets below are active in the owner's clone since 2026-12-01; the owner added `security` and `devops` on 2026-12-03, when the deployment workflow was written. Activation is local to a clone. Sets load extra skills into every session, so drop one if it is not earning its place.

| Set | Why | Used most in |
| --- | --- | --- |
| `go-rust` | Rust review and memory-safety guidance, rust-analyzer | Phase 0, A1 |
| `typescript` | TypeScript patterns and language server | Phase 0 onward |
| `testing` | Behavioural and browser tests, Playwright, property-based testing for the kernel bounds | Every phase |
| `accessibility` | Keyboard path, labels, status region, reduced motion (15 rubric points) | A2 |
| `performance` | Measure before optimizing; weaker-device evidence | A3 |
| `review` | Optional: an independent code review before each tag | Before `a1`, `a2`, `v1.0.0` |
| `security` | Review of the GitHub Actions workflow once it could publish | A3 |
| `devops` | Deployment to GitHub Pages | A3 |

Not needed: `react`, `motion` (aimed at UI animation, not a 3D scene), `design` unless the control panel gets a visual redesign.

Activate with `tack set use NAME` and remove with `tack set drop NAME`.
