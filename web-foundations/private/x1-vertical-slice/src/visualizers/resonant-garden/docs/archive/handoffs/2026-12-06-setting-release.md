# Handoff: the setting, from pull request to `v1.1.0`

- **Status:** done
- **Last updated:** 2026-12-06 14:50
- **Tool:** Claude Code
- **Branch:** `feat/immersive-field`, pull request [#5](https://github.com/nbfrodri/rust_wasm_music_visualizer/pull/5)
- **Plan / issue:** none; asked for by the owner after the A3 release. Described in [concept](../concept.md#the-setting) and [architecture](../architecture.md#wind-and-setting), measured in [evidence](../evidence/setting.md).

## Goal

Put the garden in a real place (meadow, flowers, a fantasy medieval country, sky) with a wind that crosses it and is drawn, and release it as `v1.1.0`.

## Done

- `v1.0.0` (A3) is tagged on `main` and published at <https://nbfrodri.github.io/rust_wasm_music_visualizer/>.
- The setting and the travelling wind are built, tested and documented on this branch.
- Checked on 2026-12-06: `pnpm run check`; 12 Rust tests; 104 unit tests; 21 browser tests, locally (7.0 min) and in CI on the pull request (job 8 min).
- The owner approved merging pull request #5 and tagging `v1.1.0` on 2026-12-06. Pull request #5 was merged as `66d67a5`, CI passed on `main`, the site was published and `v1.1.0` was tagged on that commit.

## Next

Nothing for a tool. What is left is the owner's, below.

## Left to the owner

- The Verification answers in `AI-USE.md`. They must not be written by a tool.
- The defence. There are ten new modules to be able to explain: `wind.ts`, `terrain.ts`, `build.ts`, `backdrop.ts`, `field.ts`, `flowers.ts`, `streaks.ts`, `pennants.ts`, `scenery.ts`, `surroundings.ts`.
- Two questions for the professor, in `docs/roadmap.md`: the common benchmark track, and whether a tagged starter commit is required.

## Open questions and known limits

- Without a GPU the setting lowers the frame rate from about 20 to about 13 a second. The quality steps already drop the trees; what is left is drawing ground and sky. Lowering the resolution on slow machines would help but belongs to the host, and was not done.
- Not looked at: narrow screens, a real weak device, real music, a screen reader, the A2 tail lengths with the travelling wind.
- On 2026-12-06 `pnpm` did not start in the assistant's shell ("mise ERROR No version is set for shim: pnpm"), so tack's fast check failed for that reason. Commands were run as `mise x pnpm@12.22.0 -- pnpm …`. `mise use -g pnpm@12.22.0` fixes it; it is the owner's global setting and was left alone.
- The merged branch `fix/pages-deploy` still exists on GitHub and can be deleted.

## How to verify

```sh
pnpm run check
pnpm test          # about seven minutes; needs port 4173 free
pnpm run dev       # then look: play the test tone, turn Wind direction, tick Reduce motion
```
