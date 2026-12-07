# Handoff: deliver Resonant Garden into the professor's repository

- **Status:** paused, waiting for the owner to say "deliver" (everything this repository needed first is done: `v1.2.0`)
- **Last updated:** 2026-12-06 20:15
- **Tool:** Claude Code
- **Branch:** none yet. The delivery gets its own branch, `entrega/resonant-garden`, in a fork of the professor's repository
- **Plan / issue:** none. The owner said on 2026-12-06 that the project has to be integrated into <https://github.com/ruvebal/rust-wasm-music-visualizer>, and then: prepare it, but do nothing there until the owner has finished everything.

## Goal

Deliver this project into the professor's repository when the owner says so. Until then: no fork, no push and no pull request there.

## What that repository expects

Nothing in it states how to deliver. What was found on 2026-12-06 (its `main` at `b9a720c`):

- **One precedent.** Pull request #1, by another student, merged by the professor on 2026-12-03. It only adds files: the whole project in its own folder, `web-foundations/private/x1-vertical-slice/src/visualizers/motor-en-corte/`, from a fork, with its own `package.json`, tests, `AI-USE.md` and `CREDITS.md`. Its description is in Spanish and says how to run and verify it.
- **A migration note**, `web-foundations/private/x1-vertical-slice/STUDENT-INTEGRATIONS.md`, for students who built against `8850af1`, as we did. It calls its changes additive and optional, and recommends adopting them.
- **CI there** (`.github/workflows/pages.yml`) runs only on pushes to `main` and only builds and tests the professor's own application. A pull request runs nothing, and a folder under `src/visualizers/` is not built or tested by it.

This is inferred from the precedent. The owner should confirm with the professor that a folder by pull request is what is wanted.

## Done

A rehearsal, entirely local, in a temporary clone that is not kept:

- This repository's `main` at `fc84e43` was copied into `web-foundations/private/x1-vertical-slice/src/visualizers/resonant-garden/` on a local branch `entrega/resonant-garden`, without `.github/`.
- 99 files, 11 MB. Nothing outside that folder changed, and none of our files is ignored by the repository's own ignore rules.
- From inside the folder: `pnpm install --frozen-lockfile` and `pnpm run check` pass. Full suite: see "Rehearsal result" below.

How far the professor's host has moved since `8850af1` (508 lines added, 57 removed, in 14 files):

| Change there | Affects us |
| --- | --- |
| New `src/clocks.js` and `test/clocks.test.mjs`; a clock strip under the meters; `orreryTest().clocks` | Not in our host. Optional. |
| `src/audio.js`: gain set with `setTargetAtTime` | Not in our host (ours differs from theirs by 19 lines). Optional. |
| Kernel export `assembly_twist(mid)` and `values.assemblyTwist` | Their kernel, which we replaced with our own. Does not apply. |
| The reference Orrery's new look | Their module, which we do not use. |
| "Do not derive idle motion from paused `time`; use `motionTime` or `delta`" | Already true: `update` in `src/visualizers/resonant-garden.ts` reads only `values`, `delta` and `reducedMotion`. |

## Rehearsal result

The full `pnpm test` from inside the nested folder: 12 Rust tests, 104 unit tests and the Wasm ABI check passed; the browser suite gave 20 passed and 1 failed in 8.1 min. The failure was `lower resilience makes the garden sway longer after the sound stops` (`test/e2e/instrument.spec.js`). Run again alone, with nothing else using the machine, it passed in 24 s. During the full run other commands were running and the suite took a minute longer than usual. That test measures a tail in wall-clock time on the software renderer, so it is sensitive to load; it was not changed. It has nothing to do with the folder being nested.

## Next

When the owner says to deliver:

1. Ask which commit to deliver. `v1.2.0` (2026-12-06) has the host's clocks and the owner's `AI-USE.md` answers; `main` after the release notes that follow it differs only in documentation (status lines, the archived handoff) and is the cleaner copy.
2. Fork `ruvebal/rust-wasm-music-visualizer` to the owner's account and clone the fork outside this repository.
3. In the fork, from its current `main`, create `entrega/resonant-garden` and copy the tracked files:

	```sh
	D=web-foundations/private/x1-vertical-slice/src/visualizers/resonant-garden
	mkdir -p "$D"
	git -C /path/to/this/repository archive --format=tar <tag> | tar -x -C "$D"
	```

4. From inside that folder run `pnpm install --frozen-lockfile`, `pnpm run check` and `pnpm test` (about seven minutes, port 4173 free). Check that `git status` shows nothing outside the folder.
5. One commit, `feat: add Resonant Garden student visualizer in its own folder`, with the owner as author and no tool attribution. Push to the fork.
6. Show the owner the pull request text before opening it. It should say, as the precedent does: what it is, that it only adds files, where it lives, how to run it (`pnpm`, not `npm`), and what was verified. It should also say that the folder is a copy of the owner's repository at the delivered tag, that CI and the published site live there, and link both.

## Decided by the owner on 2026-12-06

- **Form:** the whole project in its own folder, by pull request from a fork, as in the precedent.
- **Host:** adopt the professor's newer host options (clocks, the clock strip, the gain automation) in this repository first, with tests, and deliver the version that has them.
- **Content:** copy everything, including the agent files (`AGENTS.md`, `CLAUDE.md`, `docs-map.txt`, `docs/archive/`) and `.github/`. So step 3 below copies the whole tree, without the exclusion used in the rehearsal.
- **Language of the pull request:** Spanish.
- **Folder name:** `resonant-garden`, unless the owner says otherwise.

## Before any pull request there: the owner's own parts

- `AI-USE.md`, Verification: done on 2026-12-06. The owner answered the tool's four questions and the tool wrote the answers down; the file says so.
- `docs/evidence/a1.md`, the student's part: done except one line, what a pause on a loud passage of a track the owner knows looks like. The trace of one bass value there was written by the tool and is labelled as such; the owner should be able to give it in their own words at the defence.
- The two questions for the professor in `docs/roadmap.md` (the class's benchmark track; a tagged starter commit): neither blocks the delivery. Put both in the pull request's text, so the professor answers them there.

## Not verified

- That the professor wants this form of delivery.
- The professor's own test suite with our folder present. It was reasoned, not run: their scripts only read their own `test/` and `index.html`, and the precedent's folder did not break their CI.

## How to verify

Repeat steps 2 to 4 above against a local clone instead of a fork; nothing leaves the machine.
