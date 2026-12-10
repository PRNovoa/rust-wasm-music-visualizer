# Phase 0: Setup

Part of the [general plan](../roadmap.md). Goal: the course host runs and passes its own tests in this repository, with our tooling around it, before any of our code exists.

Budget: about 90 minutes, before the first studio. Branch: `chore/import-x1-host`.

## Status

Done on 2026-12-03, branch `chore/import-x1-host`, merged into `main` after the professor gave permission to publish the host.

| Step | Result |
| --- | --- |
| 1–2 | Starter cloned at `8850af1` and copied to the repository root |
| 3 | Track, button, credit line, transport method, styles and its browser test removed |
| 4 | `pnpm import` kept the starter's resolved versions; esbuild's install script approved in `pnpm-workspace.yaml`, otherwise `pnpm install --frozen-lockfile` exits with an error |
| 5 | Untouched upstream first: 4 Rust, 7 unit, Wasm ABI, 8 Chromium tests passed. After the import: 4 Rust, 7 unit, Wasm ABI, 7 Chromium tests pass (one fewer because the track test was removed) |
| 6 | Not done by hand: covered by the browser suite only. Open `pnpm run dev` and listen once |
| 7–8 | Import committed as `d8315a7`; `CREDITS.md` written |
| 9–10 | TypeScript 7.0.2 with `@types/three` 0.180 and `@types/node`; `node --test` ran a `.ts` test importing `three` |
| 11 | `pnpm run check` runs rustfmt, clippy, oxlint (warnings denied) and `tsc --noEmit`; the host passes all four |
| 12 | `.github/workflows/ci.yml` written and validated with actionlint; first run on GitHub passed in about 3 minutes (2026-12-03) |
| 13–14 | Commands in README and `AGENTS.md`, docs-map rules added, sets active |

Also changed, not in the original steps: the Pages base path now uses this repository's name, and headless Chromium rendered the host at about 11 frames per second with software WebGL on this machine, so browser-test timings say nothing about real performance.

## Entry conditions

- Professor has confirmed the host may be copied into a public repository ([ADR 0001](../adr/0001-course-x1-host.md)). If the answer is pending, do the steps locally and do not push the host files.
- `wasm32-unknown-unknown` target installed (done 2026-12-01).

## Steps

| # | Step | Detail | Done when |
| --- | --- | --- | --- |
| 1 | Fetch the starter at the pinned commit | Clone `ruvebal/rust-wasm-music-visualizer` outside this repository and check out `8850af1` | `git log -1` shows `8850af1` |
| 2 | Copy the slice to the repository root | Everything under `web-foundations/private/x1-vertical-slice/` except `node_modules`, `public/audio/thais_theme_owls_v2.mp3` and the slice's own `README.md` (keep it as `docs/host-readme.md` for reference) | `index.html`, `src/`, `rust/`, `test/`, `scripts/`, `public/audio/fixture-tone.wav` present |
| 3 | Remove the bundled track | Delete the `#thais` button and credit line in `index.html`, the `thais` listener in `src/main.js`, `useThaisTheme` in `src/audio.js`, and the e2e test that clicks it (`test/e2e/instrument.spec.js`, around line 179) | `grep -ri thais .` finds nothing outside `docs/` |
| 4 | Switch to pnpm | `pnpm import` to derive `pnpm-lock.yaml` from the starter's `package-lock.json` (keeps the verified versions), delete `package-lock.json`, replace `npm run` with `pnpm run` inside `package.json` scripts | `pnpm install --frozen-lockfile` succeeds |
| 5 | Baseline | `pnpm exec playwright install chromium`, then `pnpm test` and `pnpm run build` | All host tests pass untouched; record the counts in the commit body. If any fail, stop and find out why before changing anything else |
| 6 | Run it | `pnpm run dev`, press Play on the test tone, try seek, loop, reset, reduce motion, the keyboard shortcuts | Sculpture reacts, console is clean |
| 7 | Commit | `chore: import course X1 host at 8850af1` | Clean tree |
| 8 | Credits | `CREDITS.md`: host source, author, commit, what was removed; the test tone's origin | File links to the starter repository |
| 9 | TypeScript | `pnpm add -D typescript @types/three` (types matching the installed `three` minor); `tsconfig.json` with `strict`, `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`; script `typecheck` | `pnpm run typecheck` passes on an empty `src/kernel.ts` |
| 10 | Test-runner spike | One throwaway `test/spike.test.ts` importing a `.ts` module, run with `node --test` | Passes: keep `node --test` and extend `test:unit` to `*.test.ts`. Fails: add Vitest and note it in [ADR 0003](../adr/0003-typescript-student-modules.md) |
| 11 | Lint and format | Keep `cargo fmt --check` and `cargo clippy -- -D warnings` from the starter; add scripts `lint:rust` and `format:rust`. Add `oxlint` for our TypeScript only | All pass |
| 12 | CI | `.github/workflows/ci.yml` on push and pull request: Node, Rust with the Wasm target, pnpm install, Playwright with deps, fmt, clippy, typecheck, `pnpm test`, build. Model it on the starter's `pages.yml` without the deploy job | Green run on the branch |
| 13 | Guidance | Real commands into `AGENTS.md` and `README.md`; `docs-map.txt` rules for `rust/`, `src/visualizers/`, `src/garden/`; correct [architecture](../architecture.md) file names | `tack setup --check` passes |
| 14 | tack sets | Already active (2026-12-01): `go-rust`, `typescript`, `testing`, `accessibility`, `performance`, `review`. On a new clone, run `tack set use NAME` for each | `tack set list` shows them active |

## Exit gate

- Host runs from a fresh clone with the documented commands.
- Host tests, type check and CI are green.
- No file from the starter is uncredited, and the music track is not in the repository or its history.

## Risks

| Risk | Response |
| --- | --- |
| Professor says not to publish the host | Make this repository private, or keep only our modules public and document how to drop them into the starter |
| Host tests fail on this machine before any change | Compare Node and Rust versions with the starter's README; report upstream rather than patching silently |
| The track was committed by mistake | Remove it before the first push; rewriting history later is costly |
