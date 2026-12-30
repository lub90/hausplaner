# Measure Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Measure freely between two points while walking in 3D (#25).

**Architecture:** `kern/measuring.ts` holds the formulas. `web/surfaces.ts` finds what the pointer meets (raycast with
`three-mesh-bvh`), `web/measuring.ts` holds the clicks and draws. `web/main.ts` only connects them.

**Tech Stack:** TypeScript, three.js, three-mesh-bvh, vitest. No new packages.

**Spec:** docs/superpowers/specs/2026-12-30-measure-tool-design.md

## Global Constraints

- UI texts German, in `web/texts.ts`; metres to the centimetre. No innerHTML.
- Built test-first. No change to the light calculation.

## Review Focus

- A click on ground cut away for the cellar: must reach what is seen behind it (Task 2).
- A corner hidden behind a wall: must not attract the pointer (Task 2).
- Typing M, Delete or Esc in a text field: must not measure (Task 3).
- Dragging to turn the view: must not set a point (Task 3).
- Both clicks on the same place: no measurement of 0.00 m (Task 3).

### Task 1: Formulas

**Files:** Create `kern/measuring.ts`, `kern/measuring.test.ts`

**Produces:** `span(a, b): { length, across, rise }`, `snaps(ray: Ray, hit: Surface, edges: [Vec3, Vec3][], start: Surface | null, reach: number): Snap[]`
(best first; `Snap = { point: Vec3, kind: 'corner' | 'edge' | 'square' }`; `reach` is the tangent of the angle off the ray)

- [ ] Failing tests: distances, slanted ones, corner before edge, square on parallel and slanted planes, nothing behind the viewer or out of reach
- [ ] Implement, tests green, commit

### Task 2: Surfaces

**Files:** Create `web/surfaces.ts`, `web/surfaces.test.ts`; modify `web/scene.ts` (`userData.measure`: `'no'` for marks, `'freely'` without snapping; `userData.cut` tells where the ground is not drawn)

**Produces:** `class Surfaces { constructor(group); hit(ray); find(rays, start, reach); sees(from, point) }`

- [ ] Failing tests with the test house: clear distance between walls, cut ground, hidden corners, marks
- [ ] Implement, tests green, commit

### Task 3: Clicks, keys and drawing

**Files:** Create `web/measuring.ts`, `web/measuring.test.ts`; modify `web/controls.ts`, `web/main.ts`, `web/texts.ts`, `web/style.css`, `web/index.html`, `web/scene.ts` (export `label`)

- [ ] Failing tests: order of clicks, Esc, Delete, delete all, change of the scene, keys, text fields, drag, texts
- [ ] Implement, tests green, commit

### Task 4: Documents and check

- [ ] `README.md`, `docs/anforderungen.md`, `docs/architektur.md`
- [ ] All tests, type check, build; review gates (point B)

No task touches a trust boundary, so there is no point A.
