# Phase A3: Exhibition release

Part of the [general plan](../roadmap.md). Goal: the A2 product hardened and evidenced. No new features unless every item below is done.

Budget: one studio, 240 minutes. Branch: `chore/a3-release`. Entry: [A2](phase-a2-playable-composition.md) exit gate met and tagged.

## Status

Steps 1 to 9 and 11 were done on 2026-12-03 on branch `chore/a3-release`, by the AI assistant at the student's request. Results are in [A3 evidence](../evidence/a3.md). Steps 10 and 12 are the student's and are open.

Differences from the steps below:

- Step 3 (clean console) and step 7 (accessibility) were done with browser tests instead of by hand, so there is no screenshot of a console. The tests run on every push.
- Step 4: the ten hot reloads by hand were not done. The browser test checks that the renderer holds the same number of geometries after a lost context and three track replacements.
- Step 6: no fallback had to be added. The one built in A2 (no shadows, then fewer plants) is what the measurement exercised.
- The optional GitHub Pages deployment was added, by the owner's decision on 2026-12-03, as a `deploy` job in the CI workflow rather than a second workflow, so that only a commit that passed the checks is published.

## Steps

| # | Min | Step | Detail | Done when |
| --- | ---: | --- | --- | --- |
| 1 | 30 | Test audit | Map each requirement to a test and fill the gaps. Mapping: kernel tests. Silence: kernel, simulation and browser. Failure path: browser test that blocks the `.wasm` request and expects the recovery message. Main interaction: browser test that moves Resilience and checks the reported decay differs | Table in `docs/evidence/a3.md` lists requirement, test file and result |
| 2 | 25 | Browser acceptance | Adapt the host's Playwright suite to our controls: play, pause, seek, gain, loop, reset, each keyboard shortcut, an invalid file, reduced motion, 390 px layout | `pnpm run test:e2e` green |
| 3 | 15 | Clean console | Full cycle by hand: load, play, seek, loop, reset, change both controls, toggle reduced motion, pick a bad file | No warnings or errors; screenshot of the console |
| 4 | 20 | Disposal | Module test: `dispose()` twice, every geometry, material and instanced buffer disposed exactly once, scene has no leftover children. By hand: reload with hot module replacement ten times and watch `renderer.info.memory` | Counts do not grow |
| 5 | 20 | Failure fallback | Verify each row of the failure table in [architecture](../architecture.md#failure-paths) after our edits: missing Wasm, lost WebGL context (use the `WEBGL_lose_context` extension), undecodable file. Controls must stay usable | Each row observed and screenshotted |
| 6 | 30 | Weaker device | Record frame intervals for 60 seconds of a common track at 1280×720 on this laptop, then with 4× CPU throttling in the browser's performance panel, or on a real phone. Note what degrades first and add the fallback (lower stem count or pixel ratio) | Median and 95th percentile written down with the machine and method; fallback implemented and re-measured |
| 7 | 20 | Accessibility pass | Keyboard only from page load to changing both controls; every control has a visible label and accessible name; status and error messages announced through the status region; focus visible; reduced motion from the OS preference | Checklist in `docs/evidence/a3.md`; anything failing is fixed or listed as a limitation |
| 8 | 20 | Evidence capture | Screenshots or short recordings: normal play, silence, reduced motion, one failure state, two camera angles showing occlusion | Files in `docs/evidence/`, linked from the README |
| 9 | 10 | Credits | `CREDITS.md`: host source and commit, test tone, any track used in recordings (must be one you may publish), fonts, textures | No uncredited asset |
| 10 | 20 | AI declaration | Complete every TODO in `AI-USE.md` from notes kept during the phases: commands run, behaviours checked, one suggestion rejected and why, one remaining limitation | No TODO left; every claim is something that was actually done |
| 11 | 10 | Reproducible run | From a fresh clone in a temporary directory, follow only the README | App runs and tests pass with no extra step |
| 12 | 20 | Defence rehearsal | Answer the six questions aloud in two minutes, without notes, using the sources listed in the [general plan](../roadmap.md#defence-preparation). Repeat until it fits | Timed twice under two minutes |

Commits: `test: cover failure path and main interaction`, `fix: …` for anything the audit finds, `docs: add A3 evidence and credits`, `docs: complete AI-use declaration`.

## Exit gate (brief's A3 evidence)

- [x] Tests: steps 1–2.
- [x] Clean console: step 3 (by test, not by hand).
- [x] Resource disposal: step 4 (without the hot-reload check).
- [x] Failure fallback: step 5.
- [x] Evidence screenshots or recordings: step 8.
- [x] Asset credits: step 9.
- [ ] AI declaration: step 10.
- [ ] Individual defence: step 12.

Tag `v1.0.0` after the pull request merges.

## Optional, only after the gate

- Deploy to GitHub Pages using the starter's workflow as a model. Publishing is the owner's decision.
- One stretch idea from the [concept](../concept.md#stretch-ideas-in-order).

## Risks

| Risk | Response |
| --- | --- |
| The audit finds a real bug late | Fix it with a test; drop optional items rather than the fix |
| No weaker device available | CPU throttling is acceptable if the method is stated; do not present it as a phone measurement |
| Recording contains copyrighted music | Record with the test tone or a track you have rights to publish |
