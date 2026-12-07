# Project instructions

Resonant Garden: a student project for the UDIT "Make Sound Visible" challenge. Local audio drives a 3D garden through Web Audio → Rust/Wasm → Three.js. A1 and A2 are done: a seeded garden of three instanced species driven by our kernel on the course host, with Resilience and Wind direction controls. A3 hardened, measured and documented it for release and publishes it to GitHub Pages. After the release the garden was given a setting (meadow, flowers, a fantasy medieval country, sky) and a wind that crosses it and is drawn; then the country was filled and brought to life, and the page given a piece of music of its own and the host's newer clocks (`v1.2.0`). The student's verification answers are in `AI-USE.md`; what is left belongs to the student (one observation in `docs/evidence/a1.md` and the defence).

This is assessed individual work. The student must be able to explain every line submitted, and AI assistance is declared in `AI-USE.md`. Keep that file truthful: record what was actually generated, run and checked, and never fill in the student's verification or authorship answers for them.

## Commands
Verified on 2026-12-03 (Node 26.12, pnpm 12.15, rustc 1.100.1). Source: `package.json`.

| Command | Does |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm run dev` | Build the Wasm kernel, then start Vite |
| `pnpm run check` | `cargo fmt --check`, clippy with warnings denied, oxlint with warnings denied, `tsc --noEmit` |
| `pnpm test` | Rust tests, unit tests (`node --test`, `.mjs` and `.ts`; builds the Wasm first because they load it), Wasm ABI check, Playwright in Chromium (the host's suite in `instrument.spec.js`, our release checks with an axe accessibility scan in `release.spec.ts`) |
| `pnpm run test:rust`, `test:unit`, `test:browser`, `test:e2e` | One suite at a time; `test:browser` is the Node Wasm ABI check, `test:e2e` is the real browser |
| `pnpm run build` | Production build into `dist/` |

The browser suite takes about seven minutes (headless Chromium renders in software) and needs port 4173 free; run the narrower suites while iterating. Playwright needs `pnpm exec playwright install chromium` once.

## Documentation
- [Challenge brief](<docs/CHALLENGE.md>): requirements and rubric. Canonical; do not edit.
- [Concept](<docs/concept.md>): metaphor, mapping table, controls, predictions.
- [Architecture](<docs/architecture.md>): data path, ownership, contracts. Keep it current when components or flows change.
- [General plan](<docs/roadmap.md>) with one detailed plan per phase in `docs/plans/`. Follow the current phase's plan and its exit gate.
- [Decisions](<docs/adr/>): one ADR per stack decision, each with the rejected alternative.
- [References](<docs/references.md>): course repositories, library versions, tooling, tack sets.
- [Host README](<docs/host-readme.md>): the upstream starter's own documentation, unchanged. Its commands use npm; ours use pnpm.

## Conventions
- Documentation and code in English.
- Tabs for indentation in our TypeScript, JSON and Markdown. Host JavaScript, HTML and CSS keep their two spaces; Rust follows rustfmt; YAML uses two spaces.
- pnpm for JavaScript and TypeScript.
- Values chosen by design are labelled **Designed** until they are observed; observations go in `docs/evidence/` with machine and method.
- Files copied from the course host stay recognisable and credited; our own modules are listed in the architecture ownership table.

## Setup choices
Reviewed 2026-12-01.

- Accepted and created: `.editorconfig`, `.gitignore`, ADRs in `docs/adr/`, `AI-USE.md`, README.
- Added in phase 0 (2026-12-03): the course host and its tests, `CREDITS.md`, TypeScript, oxlint, CI in `.github/workflows/ci.yml`.
- Not selected: PR template, issue templates, security policy, release automation, Docker.
- Decisions: concept Resonant Garden; TypeScript for student-owned modules; course X1 host as the base (ADR 0001; the professor gave permission to publish it, reported by the owner on 2026-12-03).
- tack sets active in the owner's clone since 2026-12-01: `go-rust`, `typescript`, `testing`, `accessibility`, `performance`, `review`; `security` and `devops` since 2026-12-03. Activation is local to a clone, not stored in the repository.
- Added in A3 (2026-12-03): `@axe-core/playwright` for the accessibility scan, and a `deploy` job in CI that publishes `dist/` to GitHub Pages from `main` after the checks pass (the owner chose to publish on 2026-12-03). Actions that are not GitHub's own are pinned to a commit.
- Added after A3 (2026-12-06): the setting and the travelling wind, at the owner's direction. No new dependency: every shape is built in code. Evidence in `docs/evidence/setting.md`.
- Added the same day, after `v1.1.0`, at the owner's direction: a fuller country with things that live in it, a built-in piece of music written by `scripts/generate-music.py` (Python's standard library only; the generated file is committed), and `src/clocks.js` with its test from the course host at `b9a720c`. No new dependency.

## Project capabilities
Reuse existing local skills and agent definitions. Add and index project-local capabilities when authorized work demonstrates a reusable need; follow the lessons skill's project-capabilities policy. Do not create empty catalogs.
