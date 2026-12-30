# Floor build-up plan (#9)

**Goal:** layers, shell and finished height per room. **Spec:** ../specs/2026-12-30-floor-build-up-design.md

## Review Focus

- Sum of layers equals `deckenstaerke` (rounding of decimals); no layer marked; mark in the middle; same build-up in storeys of
  different thickness; same ids and names; house without rooms.

- [ ] Task 1: `kern/schema.ts` `rohbau`, `kern/floors.ts` `floorLevels(house)`, `thickFloors(house)`; `kern/floors.test.ts` first
- [ ] Task 2: `server/check.ts` hint, `kern/compare.ts` mark; tests first
- [ ] Task 3: `web/floors.ts` panel, example, docs; check in the browser
