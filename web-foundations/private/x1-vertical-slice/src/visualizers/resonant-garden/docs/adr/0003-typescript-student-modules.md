# ADR 0003: TypeScript for student-owned modules

Status: accepted (2026-12-01); tooling verified in phase 0 (2026-12-03).

## Context

We chose TypeScript for the web side so the feature, kernel and visualizer contracts are checked at compile time. The course host is plain JavaScript.

## Decision

Write the modules we own in TypeScript: the kernel loader, the visualizer and the layout. Leave the host files as JavaScript so the diff against the course starter stays small and reviewable. Vite compiles both. `tsc --noEmit` runs as a separate type check with `strict` enabled.

## Alternative rejected

**Convert the whole host to TypeScript.** It would give one language, but it rewrites files we did not author, makes upstream fixes hard to compare, and spends time on code that is not assessed as ours.

## Consequences

- The host's exports that we consume get a small declaration or JSDoc types, only where we call them.
- Unit tests for our modules run under `node --test`, which strips types natively. Checked on Node 26.12 with a throwaway test importing `three` (2026-12-03). Test files need `@types/node` for the type check.
