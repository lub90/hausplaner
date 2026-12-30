# Plan: architecture advisor (#23)

Spec: `docs/superpowers/specs/2026-12-30-architecture-advisor-design.md`. Test-first, inline execution.

1. `kern/viewpoint.ts`: reading and finding a viewpoint. `[security-critical: untrusted input]`
2. `web/main.ts`: viewpoint from the address, state for the command, page without controls.
3. `server/browser.ts`, `server/picture-command.ts`, script `bild`. `[security-critical: starts a program, writes files]`
4. `docs/architekt-mit-claude.md`, links, architecture, threat model.
5. Try the guide on a copy of the example: an idea that violates a rule, one with a missing value.
