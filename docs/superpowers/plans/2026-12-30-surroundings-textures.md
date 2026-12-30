# Surroundings Textures Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native execution).

**Goal:** Show ground, fences, neighbours, trees and background as described by the project.
**Architecture:** Schema, checks and geometry in `kern/surroundings.ts`; loading and image route in `server/`; drawing in `web/surroundings.ts`.
**Tech Stack:** TypeScript, zod, three.js, vitest. No new dependency.
**Spec:** `docs/superpowers/specs/2026-12-30-surroundings-textures-design.md`

## Global Constraints

- German file keys and messages, English code. No real project data. Images: JPEG, PNG, WebP, at most 10 MB.

## Review Focus

- Image replaced by something else after loading (link, other type): request answers 404.
- Neighbour outline with more than four corners: gable still closed, walls end at the roof.
- Texture id with special characters: works in the address.
- `umgebung` removed from `projekt.json`: the view goes back to plain colours.
- Image file missing: only this image is reported, everything else is shown.

### Task 1: Format and checks
Files: `kern/schema.ts`, `kern/validate.ts`, `kern/texts.ts`, test `kern/surroundings.test.ts`.
Produces: `parseSurroundings(text): Result<Surroundings>`, `unknownNeighbours(s, plot): string[]`.
- [ ] Tests: minimal file valid; unknown key, duplicate id, unknown texture, area without extent, bad colour, edge out of range refused.
- [ ] Implement, run, commit.

### Task 2: Geometry
Files: `kern/surroundings.ts`, test `kern/surroundings.test.ts`.
Produces: `gable(outline, edge, eaves, ridge, overhang) -> { walls: { edge, length, top: [s, z][] }[], roof: Vec3[][] }`, `runAlong(line, step) -> { at: Vec2, s: number }[]`.
- [ ] Tests: 10 x 8 rectangle has two gable walls reaching the ridge and two at the eaves; six corners; line keeps its corners and total length.
- [ ] Implement, run, commit.

### Task 3: Loading and image route `[security-critical: untrusted input, trust boundary]` (point A)
Files: `server/load.ts`, `server/http.ts`, `server/images.ts`, `server/texts.ts`, `server/check.ts`, test `server/server.test.ts`.
Produces: state fields `surroundings: Surroundings | null`, `images: Record<string, string>` (id to address); `store.image(id): Promise<{ type, data } | null>`.
- [ ] Tests: serves a named image with its type; 404 for unknown id, path, link out, wrong content, too large, swapped after loading; no path in the state; missing image reported while the rest loads; new address after a change; last valid state kept.
- [ ] Implement, run, commit, review point A.

### Task 4: Drawing
Files: `web/surroundings.ts`, `web/scene.ts`, `web/main.ts`.
- [ ] Ground, areas, fences, neighbours, trees, background; type check; look at it by hand; commit.

### Task 5: Example and documents
Files: `beispiele/musterhaus/umgebung/`, `docs/`, `server/example.test.ts`.
- [ ] Generated images only; format, architecture, guide and threat model; commit.
