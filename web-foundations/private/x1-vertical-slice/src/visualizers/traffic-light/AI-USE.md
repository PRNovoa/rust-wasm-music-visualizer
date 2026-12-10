# AI-use declaration

## Tools and dates

- Tool/model: Claude Code (Anthropic), model Claude Opus 5.5.
- Dates or sessions: several Claude Code sessions in December 2026, up to 2026-12-10 (commits
  `38ec9f0` and `ec86117` on 2026-12-08).
- What I supplied as context: the X1 host (`x1-vertical-slice/`) as the baseline to copy
  without changing it, `docs/CHALLENGE.md`, the traffic-light concept, the decal images
  (`pan.svg`, `pan2.svg`, `pan3.svg`, then `stickers.svg`, my own work), and step-by-step feedback from looking at the
  running app in the browser.

## Contributions

- Explanation, planning or debugging assistance: the implementation plan (one Rust rule for the
  lamps, the host wiring, the module structure, the tests); the answer to SVG vs PNG for the
  decal; a code audit and a code review of the project, whose findings were then fixed; finding
  the cause of the camera getting stuck close up after a drag.
- Code or prose generated or transformed: almost all of the code and prose was written by
  Claude Code from my instructions:
  - Rust: `select_lamps` (with hysteresis), `follow_peak`, `relative_level` and their native
    tests; removal of the unused Orrery mappings.
  - The visualizer module: the four traffic lights, pedestrian signals, pigeon, street,
    buildings, windows, street lights, trees, potted plants, bench, decal and `dispose()`.
  - The audio-driven behaviour I asked for: trees swell with the red lamp's band, windows grow
    with amber, street lights bend with green, the crossing and street lights follow beats, the
    pigeon bobs in half time, the camera turns faster with loudness.
  - Host changes in `src/main.js` and the new `src/camera.js` (camera framing, sliders, drag and
    zoom limits).
  - Tests, `README.md`, `CREDITS.md`, `public/architecture.html` and this declaration.
- Files and sections affected: `rust/src/lib.rs`, `src/main.js`, `src/camera.js`,
  `src/visualizers/traffic-light.js`, `index.html`, `public/architecture.html`, everything in
  `test/`, `README.md`, `CREDITS.md`, `AI-USE.md`. The files copied unchanged from the host
  (`audio.js`, `features.js`, `rhythm.js`, `clocks.js`, `style.css`, their tests, configs) are
  the course's, not the AI's.

## Verification

- Tests and commands I ran: `cargo test` (9 Rust tests), `npm run test:unit` (23 tests),
  `npm run test:browser` (Wasm ABI check) and the Playwright end-to-end suite (8 tests), all
  passing. Claude Code ran them during the sessions and showed me the results; it also checked
  visual changes with headless-browser screenshots.
- Behaviours I checked in the browser: each change in `npm run dev` (lamps, trees, windows,
  street lights, plants, decal, colours, camera). In the browser I found that the camera moved by
  itself on load and stayed zoomed in after dragging it down to the street; both were then fixed.
- One suggestion I rejected and why: when I asked for the sticker on the light in the opposite
  corner, the AI put it on the side of light E, because the back of E is almost never visible
  from the camera orbit. I moved it to the back anyway. _(Add your own reason here.)_
  I also had it undo a change that shrank the pedestrian signal box when I meant the
  three-lamp housing, and I went back from autumn-orange trees to green.
- One limitation or uncertainty that remains: the street-light shadows do not bend with the
  posts (the shadow pass uses the stock depth material), and the camera's drag logic is only
  checked with browser scripts, not a unit test.

## Authorship statement

I can explain the architecture, the feature-to-visual mapping, the main interaction path,
and the failure behavior in my own words. I accept responsibility for the submitted work.
