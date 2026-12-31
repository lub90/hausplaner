# Lamplight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Native execution in this session.

**Goal:** Lamps light the rooms, switchable, added to daylight.
**Architecture:** `web/glow.ts` describes a shining body and its colour; `Bake.lamps` gives its direct light; `calculate` adds the
rounds; `Daylight` runs daylight and lamplight one after the other and shows the sum.
**Tech Stack:** TypeScript, three.js, three-mesh-bvh, vitest.
**Spec:** docs/superpowers/specs/2026-12-31-lamplight-design.md

## Global Constraints

- klx, klm, kcd/m² throughout. Lamps off = picture and exposure as before. No real project data.

## Review Focus

- Lamp flush with the ceiling: its light must not be lost, nor the ceiling get dark spots.
- Switching during a running calculation; switching off and on; a new house (no light of the old one).
- Night with lamps off stays as today (`done` at once); failure of the lamplight keeps finished daylight.
- Houses without rooms and lamps: nothing to calculate, no endless "Vorschau".
- 10,000 K, 1,000 K, 100,000 lm, lamp of 1 cm: finite numbers only.

## Tasks

- [ ] **1 `web/glow.ts`**: `Glow` (plain data), `glowOf(placed: PlacedLamp): Glow | null` in house coordinates, `moved(glow, matrix)`,
  `lampColour(kelvin): Vec3` (brightness 1), `surface(glow)`, `luminance(glow)` = klm / (area · π), `spotOn(glow, s, t, point, normal)`.
- [ ] **2 `Bake.lamps(from, to)`**, job `lamps`, `Light.lamps?: Glow[]`. Tests: point source at a distance (Φ/4πd² for a sphere-like
  far lamp, Φ/πd² straight below a disc), closed white room Φ/(A(1−ρ)), wall blocks, door passes, pane 80 %, own body, tint.
- [ ] **3 Scene**: a material for each lamp, `userData.glow`; `glowsOf(group)` in world coordinates.
- [ ] **4 `Daylight`**: `show(…, lamps)`, `switchLamps(on)`, sum, cache for each `Built`, exposure, progress over both.
- [ ] **5 Panel**: check box, notes, texts; docs; example pictures; strength of the evening exposure.
