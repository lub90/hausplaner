# Visible corners Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Soft shadows in corners and under furniture, calculated once for each state of the house, and fewer blotches in dark rooms.

**Architecture:** `chartsOf` lays out a second, finer map (`uv2`) of the house. The light workers measure how much surfaces within 1 m enclose its points, in chunks kept for each built scene. The result is an 8-bit `aoMap`, which three.js multiplies with sky light and reflected light only.

**Tech Stack:** TypeScript, three.js 0.188, three-mesh-bvh, vitest. No new packages.

**Spec:** docs/superpowers/specs/2026-12-30-visible-corners-design.md

## Global Constraints

- Reach 1 m; a hit at distance d darkens by 1 - d. Glass does not count. Shadows laid over the light in full.
- 5 cm between points only if the example house takes at most 30 s on this laptop, else 10 cm. Upper limit for points.
- Direct sun unchanged. Nothing calculated again when only date, time or sky change.
- A failure of the shadows leaves the light alone, and the page says so.

## Review Focus

- Sky changed while the shadows are being calculated: finished chunks stay (task 3).
- House changed meanwhile: old shadows never reach the new house (task 3).
- Night: no worker starts, known shadows stay (task 3).
- Fences, neighbours and ground share materials with the house: they read "free" (task 1).
- Very large house: coarser grid within the limits (task 1).

## Tasks

- [ ] 1. `web/charts.ts`: `chartsOf(group, size, soil?, map?: MapKind)`, `MapKind { uv, width, most, ownOnly }`. Tests `web/charts.test.ts`: own places, first map untouched, common place, limits.
- [ ] 2. `web/bake.ts`: `Bake.free(points, normals, rays)`, 0 to 1, -1 inside a solid; job kind `corners`; `web/corners.ts`: `cornerCharts(group)`, `cornerPicture(charts, free)`. Tests: open plate 1; floor beside a wall against the integral at 0.05, 0.3, 0.7 m; 1 from 1 m on; glass and ground no shade; no seam where a box stands on the floor.
- [ ] 3. `Corners.finish(run, stopped)` keeps chunks; `calculate` option `afterFirst`; a worker answers `{ id, error }`; `Progress.corners`. Tests: only missing chunks after a stop, none once done, a failure leaves the light alone, text.
- [ ] 4. `finish` smooths noise within a surface, weight 0 from 30 % difference on. Tests: ±10 % noise less than half, average within 1 %, a step of 1 to 3 stays.
- [ ] 5. Measure 5 and 10 cm, pictures before and after (living room, hall, attic; overcast, sunny), time for one picture; docs, threat model, spec; all tests.
