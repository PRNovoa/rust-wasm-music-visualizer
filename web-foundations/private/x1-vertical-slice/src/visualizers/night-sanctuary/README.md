# Night Sanctuary / X1

Standalone student submission from `PRNovoa/rust-wasm-music-visualizer`,
`night-sanctuary` at `deb6428`. This directory contains the player, kernel, assets,
tests and submission documents; run the commands below from this directory.

[Concept](docs/CONCEPTO.md) · [Technical explanation](docs/JUSTIFICACION-TECNICA.md) ·
[Final audit](docs/evidence/final-audit.md) · [Slides](docs/presentation/diapositivas.pdf) ·
[Defence notes](docs/DEFENSA.md) · [AI use](AI-USE.md)

Titania floats in meditation above a rock in a dense night forest, and the forest
answers the music: her float lands on the downbeat, bass attacks light her body
and send a ripple across the ground that kicks the nearby plants, and the song's
big bass moments breathe out from her in a front that sweeps plants, mist, cloth
and fireflies in distance order. The scene holds its breath just before them,
and afterwards a current of fireflies returns to her. The mids open the plants,
stream her cloth and release pollen; the highs wake the roaming fireflies, which
perch on the glowing plants when the music is calm. Sustained bass and storms bend
the trees and roll the mist, and the song's loud passages gather a storm, with a
visible lightning bolt on strong hits at its peaks; quiet passages stay calm. The volume control
changes only what you hear, never the scene.
One continuous camera moves in close for quiet passages and widens as the storm
builds; it never reacts to single beats. An artistic mapping, not an
acoustic simulation.

The rule of the project: anything Rust can own lives in Rust. The dependency-free
Rust/Wasm kernel (`rust/`) owns the features, the strike detector, every envelope,
the storm, the beat clock, Titania's float, the firefly swarm, the camera, the
authored render settings and the whole-song pre-scan. JavaScript only reaches browser
APIs: Web Audio, files, the worker, WebGL through Three.js.

It grows from Rubén Vega Balbás's X1 specimen (Tidal Orrery): the same Vite +
JavaScript + dependency-free Rust architecture and host/module contract.

## Run, test, build

From this directory, with Node 22.12+ and a Rust toolchain with edition 2024:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run dev -- --host 127.0.0.1
```

Wasm builds before the dev server starts. No sound starts before a user gesture.
The default song is “Thais Theme · Owls” (© 2024 Rubén Vega Balbás & Thais Vega
Egido; rights cleared for this demo). “We All Lift Together” is the design
reference and is not distributed: load your own copy, or for development point
`VITE_LOCAL_TRACK` in `.env.local` (never committed) at it. `?track=fixture`
starts with the 12-second synthetic test tone (`tools/fixture/generate-fixture.py`).

```sh
npx playwright install chromium
npm test            # Rust tests, JS unit tests, compiled Wasm ABI test, Chromium e2e
cargo fmt --manifest-path rust/Cargo.toml --check
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
npm run build       # GITHUB_ACTIONS=true builds for the Pages subpath
```

## How it works

1. **Before Play, Rust scans the whole song.** The page decodes the file and mixes
   it to mono (`src/prescan.js`); a Web Worker (`src/prescan-worker.js`) runs its
   own instance of the kernel over it (`rust/src/prescan.rs`): its own FFT, the
   same features and signal as playback. Out come the song's band levels (so a
   quiet song fills the scene like a loud one), a beat grid from the spectral flux
   with its downbeat, and a cue timeline (`rust/src/cues.rs`, about 1.1 MB for 15
   minutes): the song's overall intensity, its mid and high levels, its local
   rhythm and its loudness 60 times a second,
   and the time and strength of every bass attack. Its lightning threshold is its
   top 5 % of storm tension.
   Play waits for it; songs over 15 minutes are not scanned (memory budget); a
   failed scan, or one that takes over 90 s (a stalled download), falls back to the
   fixed defaults and live analysis.
2. **Each frame, Web Audio measures** (source → `AnalyserNode`, FFT 2048; the
   volume sits after the tap, on the way to the speakers) and the analyser writes its
   arrays straight into Rust's memory.
3. **Rust decides** (`signal_step`) at the position being heard: position = media time
   − max(0, outputLatency − frame interval): the audio still on its way, minus the
   frame the drawing itself takes to appear. With a
   timeline it reads the song there (intensity → storm, mid/high curves → glow and
   fireflies, attacks → accents, each consumed once; stale ones after a stall are
   dropped, a seek or loop never replays them); without one the live analyser
   drives the same responses. The beat clock follows the song's grid where the
   timeline's local rhythm says the song keeps it (not in a beatless intro or a
   break), refined by the scanned attacks at their own times; without a timeline the
   live strikes track and refine it.
   64 bounded values come back (`OUTPUT` in `rust/src/signal.rs`), many of them
   from `scene_effects.rs`: Titania's body light, four pulse slots, the breath
   front, the wind, the cloth clocks and the unfurl. The firefly swarm
   (`swarm.rs`) writes its instance matrices straight into Rust memory.
4. **Three.js draws** them (`src/visualizers/night-sanctuary.js`); the camera
   (`camera.rs`) and the render settings, letterbox and reveal (`quality.rs`)
   also come from Rust. Every screen and GPU draws the same full scene; a slower
   GPU shows it at a lower frame rate.

### What the music moves

| Music | Verb | What you see |
|---|---|---|
| Bass | push | Each releasable attack kicks the plants near the ground ripple; the song's selected gestures (Rust picks them from the scan) breathe a front out from Titania that sweeps plants, mist, cloth and fireflies in distance order. |
| Mids | open and rise | The phrase opens the plants' leaves, streams Titania's cloth and lifts pollen from the perches. |
| Highs | sparkle | Fireflies roam the clearing, perch on the glowing plants when it is calm and take off when it builds. |
| Section intensity | reach | How far the glow reaches into the forest follows the song's current section against its own range. |
| The next gesture | gather | For 1.5 s before a gesture the wind stills, the light dims and the fireflies draw in; afterwards a current of fireflies returns to her. |

With reduced motion the light still answers, but nothing mechanical starts: a gesture becomes a slow warmth on the ground and the plants' glow instead of a front, and no gather, current, wisp or pollen begins. What was already moving (wind, cloth wave, unfurl, the swarm, a front or current in flight) freezes where it is and continues from there when reduced motion is turned off. The cloth keeps its small static billow, as before 12f.

The in-app “See how it works” page (`public/architecture.html`) explains this
for students, module by module.

## Controls

| Control | Meaning |
| --- | --- |
| Play / Space | Start or pause (cancels a pending start) |
| Song menu | Thais Theme, We All Lift Together (your copy) or your own file |
| Loop / L, Mute / M, Volume / ↑ ↓ | Buttons and slider in the player; their state is shown |
| Position / ← → | Seek; the shortcut step is 5 s |
| Drag, wheel / Shift + arrows, + − | Look around and move closer; the view eases back |
| Readings / B | The live computed features as bars |
| i / ? | About, credits and shortcuts |
| R | Reset: pause, rewind, clear the signal's history |

The player fades after 2.5 s idle and returns on any input; keyboard focus keeps it.
Your system's reduce-motion setting stills the float, the camera's arc and
composition (dragging still works), the fireflies, the plants and the cloth wave;
flashes become slow swells and a breath becomes a slow warmth on the ground. Flashes never exceed three per second, in
media time and in real time (a short loop cannot reset the limit).

Invalid or empty files keep the current song and show a message. Missing Wasm or
WebGL2 shows recovery instructions instead of playing blind; a lost WebGL context
pauses audio until it is restored. Play waits for the forest, Titania and the
song scan; a model that fails to load disables Play and offers Reload.

### Hardware requirement and troubleshooting

The scene needs hardware-accelerated WebGL2. The page asks the browser for the
high-performance GPU and refuses a software renderer (SwiftShader, llvmpipe and
similar): instead of playing it shows setup help and a Reload button.

- Turn on "Use graphics acceleration when available" (Chrome/Edge: Settings →
  System; Firefox: Settings → Performance) and restart the browser.
- On a laptop with two GPUs, run the browser on the discrete one (Windows:
  Settings → Display → Graphics; Linux with NVIDIA PRIME:
  `__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia`).
- Check `chrome://gpu` (or `about:support`): WebGL2 should say "Hardware
  accelerated". Update the graphics driver if it does not.

Every accelerated GPU draws the same full scene; a slower one runs it at a lower
frame rate instead of a plainer scene. Reference: an RTX 2060 holds 60 fps at
1920 × 1080 (p95 16.7 ms; `docs/evidence/final-audit.md`, §3.2). An integrated Intel UHD
averages 24 fps there and stutters (a 0.4 s stall about every 0.7 s;
`docs/evidence/final-audit.md`, N2): the support target is the capable GPU. The browser chooses the
GPU: the page can only ask for the high-performance one.

## Evidence

`tools/offline/` replays audio through an offline `AnalyserNode` equivalent and the
compiled kernel: `benchmark.mjs` (strike detection on synthetic songs with known
strikes), `float-sync.mjs` (float lows against known beats), `prescan.mjs` (scan
time, the grid on known beats, and on Thais and WALT what the scan changes).
On a real GPU,
`tools/perf-baseline.mjs` times the full scene and `tools/browser/av-sync.mjs` the
audio-to-visual delay. Their
reports and the performance measurements live in the repository's `docs/evidence/`.

## References and provenance

- [Web Audio specification: AnalyserNode](https://www.w3.org/TR/webaudio/#AnalyserNode)
- [Three.js resource disposal](https://threejs.org/manual/pages/how-to-dispose-of-objects.html)
- D. Ellis, “Beat Tracking by Dynamic Programming”, 2007 (the tempo prior).
- Titania Prime model by Annabel Colom (CC BY 4.0), design © Digital Extremes.
  Forest credits in `public/models/CREDITS.md`.

Development-only packages: `vite`, `@playwright/test`. Runtime: `three`. No Rust crates.
