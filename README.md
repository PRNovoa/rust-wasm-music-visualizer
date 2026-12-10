# Night Sanctuary — Rust/Wasm Music Visualizer

Titania meditates above a rock in a night forest, and the forest listens: her float
lands on the beat, bass hits light her body and nudge the plants, the mids open the
forest, the highs wake the fireflies and the song's biggest moments breathe out from her.
The application lives in [`web-foundations/private/x1-vertical-slice`](web-foundations/private/x1-vertical-slice/);
its [README](web-foundations/private/x1-vertical-slice/README.md) explains how it works.

**Pipeline:** local file → HTMLAudioElement → Web Audio `AnalyserNode` (before the
volume) → Rust/Wasm kernel (features, strike detector, whole-song scan, beat clock,
envelopes, firefly swarm, camera) → bounded values → Three.js / WebGL2.

Built on Rubén Vega Balbás's X1 template (originally the Tidal Orrery) for the UDIT
multimedia studio. Concept, mapping and evidence: [`docs/CONCEPTO.md`](docs/CONCEPTO.md),
[`docs/JUSTIFICACION-TECNICA.md`](docs/JUSTIFICACION-TECNICA.md), [`docs/evidence/`](docs/evidence/);
AI use: [`AI-USE.md`](AI-USE.md).

## Run from a fresh checkout

Prerequisites: Node.js 22.12+ and a current Rust toolchain supporting edition 2024,
with the `wasm32-unknown-unknown` target. Viewing the scene needs a browser with
hardware-accelerated WebGL2: a software renderer gets setup help instead of the
scene (troubleshooting in the [X1 README](web-foundations/private/x1-vertical-slice/README.md#hardware-requirement-and-troubleshooting)). Commands below run from the repository root.

```sh
rustup target add wasm32-unknown-unknown
cd web-foundations/private/x1-vertical-slice
npm ci
npm run dev -- --host 127.0.0.1
```

`predev` builds Wasm automatically. Open Vite's printed URL. Press **Play** for the
default song (“Thais Theme · Owls”) or load a local audio file. Files never leave the browser.
Serve over HTTP; opening `index.html` with `file://` does not work.

## Verify and build

Run these commands inside the X1 directory:

```sh
npx playwright install chromium
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

`npm test` runs native Rust, JavaScript feature/lifecycle, compiled Wasm, and real
Chromium integration tests. The browser suite builds the production Pages subpath.
On Linux CI, use `npx playwright install --with-deps chromium`.

## Submission

- [Student guide and module contract](web-foundations/private/x1-vertical-slice/README.md)
- [Presentation slides](docs/presentation/diapositivas.pdf) and [defence notes](docs/DEFENSA.md)
- [Final evidence and requirement checklist](docs/evidence/final-audit.md)
- The running application's **See how it works** page explains the data flow and every Rust module.

Space plays/pauses; L loops; M mutes; left/right seek; up/down change gain; R resets;
B shows the live readings; Shift + arrows and + − move the camera; ? shows help.
Focused form controls retain native keys. Reduced motion follows the OS setting.

## GitHub Pages

The workflow builds, tests and uploads the static `dist/` artifact on pushes to
`main`. Enable **GitHub Actions** as the repository's Pages source. Vite uses
`/rust-wasm-music-visualizer/` during Actions builds; all audio/Wasm/document links
respect that base path. No backend, credentials, microphone or cross-origin
isolation is required. Deployment itself is an owner action; these changes do not
push or change repository settings.

The companion teaching plan remains in the sibling Web Atelier repository under
`frontend-pedagogy/DEV_PLAN/RUST-WASM-MUSIC-VISUALIZER/`.

Template author: Rubén Vega Balbás, PhD · ruvebal@crea-comm.net · UDIT
