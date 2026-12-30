# Walkable House Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Chosen: native, in one session.

**Goal:** Walk through a house on its sloping plot in the browser, with live update on file changes.

**Architecture:** `kern/` holds pure functions (schema, terrain, house geometry, walking). `server/` loads and
validates the project, watches it and serves the model. `web/` draws the model and moves the viewer.

**Tech Stack:** TypeScript on Node 24 (native type stripping), three.js, Zod, delaunator, Vite, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-30-walkable-house-design.md`

## Global Constraints

- No real project data; German UI texts only in `*/texts.ts`; metres and degrees; the server is read-only.
- Imports carry the `.ts` ending; only erasable TypeScript syntax.

## Review Focus

- File saved half-way or empty: last valid state stays, message appears (Task 3).
- `haus.json` deleted while shown: last valid state plus message (Task 3).
- House lower or higher than the terrain: no falling through, ground does not fill rooms (Task 2).
- Opening outside its wall or overlapping another: clear message, no broken wall (Task 1).
- Project path with spaces, or references leaving the folder: works / refused (Task 3).

### Task 1: Schema and house geometry

**Files:** `kern/schema.ts`, `kern/validate.ts`, `kern/texts.ts`, `kern/plane.ts`, `kern/roof.ts`, `kern/house.ts`; tests `kern/*.test.ts`

**Produces:** `parseProject|parsePlot|parseHouse(text): Result<T>`; `houseToWorld(lage, p)`, `worldToHouse(lage, p)`;
`roofUnderside(haus): (p) => number`; `roofFaces(haus): Vec3[][]`; `wallShapes(haus): WallShape[]`; `slabs(haus)`.

- [x] Tests: rotation round trip; 30° gable ridge height; hip roof; wall holes; corner extension; invalid openings, ids, stairs.
- [x] Implement, run, commit.

### Task 2: Terrain and walking

**Files:** `kern/terrain.ts`, `kern/walk.ts`; tests

**Produces:** `createTerrain(points): (p) => number`; `createWorld(plot, haus | null): World` with
`floorAt(p, feet)`, `move(position, delta)`; `startPose(world)`.

- [x] Tests: linear inside, constant outside hull; stairs up and down; blocked by wall and window; door passes;
  pit and plinth.
- [x] Implement, run, commit.

### Task 3: Loader, server, watcher, check command [security-critical: untrusted input] (point A)

**Files:** `server/load.ts`, `server/http.ts`, `server/watch.ts`, `server/args.ts`, `server/main.ts`, `server/check.ts`; tests

**Produces:** `class ProjectStore { reload(); state(): AppState }`, `createAppServer(store, distDir)`, `watchProject(dir, cb)`.

- [x] Tests: last valid state kept for broken, empty and deleted files; escape by `..` and by link refused; Host
  header check; static path traversal; change event reaches the browser stream.
- [x] Implement, run, commit.

### Task 4: View

**Files:** `web/index.html`, `web/main.ts`, `web/scene.ts`, `web/controls.ts`, `web/texts.ts`, `web/style.css`, `vite.config.ts`

- [x] Build, open in the browser, check walking, live update, error note.

### Task 5: Example project and guide, tested by a fresh Claude agent

**Files:** `beispiele/musterhaus/**`, `docs/aendern-mit-claude.md`, `docs/projektformat.md`, `docs/architektur.md`, `README.md`

- [x] The example passes `npm run pruefen`; a fresh agent makes real changes on a copy with only the guide.

### Task 6: Findings of review point B

- [x] Test review: step limit, terraces, overhang, openings under a slope, validation rules, variants, check command,
  `kept` flag set by the store, `placeName` moved to `kern/`, and the minor points. There is no test for a step in the
  ground: the terrain is continuous, so the limit applies at building parts only.
- [x] Security review: size limits, drawing errors told apart from connection errors, executable push hook, test for
  the recovery after an unexpected error, architecture text, stricter style policy.
- Hand checks: shader pit rule equals `ground()` in `kern/walk.ts`; labels and look of neighbours; position kept on update.
