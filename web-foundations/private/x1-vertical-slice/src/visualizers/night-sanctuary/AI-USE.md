# AI-use declaration

## Tools and dates

**Tools.** I used Claude Code (Anthropic, Claude Opus) as the implementing agent and Codex CLI (OpenAI, `codex exec`) as the independent reviewer.

**Sessions.** 3, 4, 8, 9 and 10 December 2026 on the `night-sanctuary` branch.

**Context I supplied.** I provided the course brief (`CHALLENGE.md`), the professor’s X1 template, the creative direction (a meditating Warframe figure in a living night forest), and the 3D models and music with their credits. I also gave feedback on visual passes, such as “I don’t see any foliage movement,” and made decisions at each step. The plans record those decisions as dated “user decision” entries.

## Contributions

**Architecture and performance.** I made the architecture and performance optimization decisions. The agents helped analyze synchronization, performance and accessibility, diagnose a broken commit and measure GPU timings on the RTX 2060. Claude drafted the task plans, and Codex reviewed them and requested revisions before approval.

**My Rust contribution.** I wrote a basic first version of the signal-processing module ([`signal.rs`](web-foundations/private/x1-vertical-slice/rust/src/signal.rs)) and worked on the early versions of the whole-song pre-scan ([`prescan.rs`](web-foundations/private/x1-vertical-slice/rust/src/prescan.rs)) and the song cue timeline ([`cues.rs`](web-foundations/private/x1-vertical-slice/rust/src/cues.rs)). I used AI guidance and feedback while developing these pieces.

**AI-assisted implementation and documentation.** Claude wrote most of the final Rust/Wasm kernel (`rust/src/`), the JavaScript host and visualizer (`src/`), the tests (`test/`), the evidence tools (`tools/`) and the documentation (`docs/`). Codex reviewed the implementation and requested changes that Claude then made.

**Scope.** The changes cover most of the application in `web-foundations/private/x1-vertical-slice/`, built on the professor’s X1 template, as well as `docs/`. The `night-sanctuary` commit history records those changes.

## Verification

**Checks run by the agents.** The checks included `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` (223 native Rust tests in the final revision), `node test/wasm-abi.mjs` (57 Wasm exports), `node --test test/*.test.mjs` (67 tests), and the Playwright browser suite on a real GPU (`E2E_GPU=1 npx playwright test`). The agents also ran the tools in `tools/offline/` and `tools/perf-baseline.mjs`. The results are in [`docs/evidence/`](docs/evidence/).

**Commands I ran personally.** *Pending my list of commands.*

**Behaviors I checked in the browser.** *Pending my list of observations.*

**One suggestion I rejected.** On 9 December 2026, I rejected the “reflecting clearing,” a proposal to add a mirror pool beneath Titania. *Pending my reasons and how I evaluated the proposal.*

**Remaining limitations.** With a single bass band, a plucked bass note can look like a kick to the detector. This caused all 31 false triggers in the [synthetic benchmark](docs/evidence/onset-benchmark.json). The scan fits one grid to the song’s main tempo. Live tracking takes over in passages where that grid loses support.

## Authorship statement

I can explain the architecture, the feature-to-visual mapping, the main interaction path, and the failure behavior in my own words. I accept responsibility for the submitted work.

<!-- Pending personal review and confirmation by the author. -->
