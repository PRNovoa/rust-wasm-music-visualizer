# AI-use declaration

## Tools and dates
- Tool/model: Claude Code (Anthropic, Claude Opus) as the implementing agent; Codex CLI (OpenAI, `codex exec`) as the independent reviewer.
- Dates or sessions: 3, 4, 8, 9 and 10 December 2026 (the `night-sanctuary` branch).
- What I supplied as context: the course brief (CHALLENGE.md) and the professor's X1 template; the direction (a meditating Warframe figure in a living night forest); the 3D models and the music, with their credits; my feedback on the visual passes (for example "I don't see any foliage movement"); and decisions at each step (recorded in the plans as "user decision" with a date).

## Contributions
- Explanation, planning or debugging assistance: the plan for every task, written by Claude and audited by Codex until approved; analysis of synchronization, performance and accessibility; diagnosis of failures (for example a broken commit found and fixed, GPU timing on the RTX 2060).
- Code or prose generated or transformed: Claude wrote most of the code: the Rust/Wasm kernel (`rust/src/`), the JavaScript host and visualizer (`src/`), the tests (`test/`), the evidence tools (`tools/`) and the documents in `docs/`. Codex reviewed each task and requested changes that Claude then made.
- Files and sections affected: practically the whole `web-foundations/private/x1-vertical-slice/` application apart from the professor's original template, plus `docs/`. The commit history on `night-sanctuary` shows each change.

## Verification
- Tests and commands I ran: *(pending: which of these the author ran personally)*. The agents ran them at every task: `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` (223 native tests at the end), `node test/wasm-abi.mjs` (57 exports), `node --test test/*.test.mjs` (67 tests), the browser suite on a real GPU (`E2E_GPU=1 npx playwright test`) and the evidence tools in `tools/offline/` and `tools/perf-baseline.mjs`, whose output is in `docs/evidence/`.
- Behaviours I checked in the browser: *(pending: the author lists what they checked personally)*
- One suggestion I rejected and why: *(pending: the author's own words)*. Recorded fact: on 9 December 2026 the "reflecting clearing" proposal (a mirror pool under Titania, unanimous among the agents) was rejected; why, and how it was verified, is for the author to write.
- One limitation or uncertainty that remains: with a single bass band, a plucked bass note looks like a kick (31 false triggers in the full synthetic song, `docs/evidence/onset-benchmark.json`); and a song whose tempo changes gets a single grid for its main tempo, with live tracking taking over the rest.

## Authorship statement
I can explain the architecture, the feature-to-visual mapping, the main interaction path,
and the failure behavior in my own words. I accept responsibility for the submitted work.

<!-- The author must review and confirm this statement personally; the agent does not sign for them. The authorship decision in PLAN.md Task 13 remains open. -->
