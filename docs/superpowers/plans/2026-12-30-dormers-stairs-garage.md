# Dormers, Stairs, Garage Implementation Plan

**Goal:** Build issue #17. **Spec:** docs/superpowers/specs/2026-12-30-dormers-stairs-garage-design.md
**Execution:** native, test-first. Every task ends with green tests and a commit.

## Review Focus

- Dormer higher than the ridge, outside the roof, overlapping another one: refused with a message
- Landing without area, flight without length: refused
- Interior wall under a dormer: jumps at the cheek, openings are checked at the lowest place
- Walker near the eaves: does not leave through a low outer wall
- Outbuilding against the house: door leads in, other side leads out

## Tasks

- [ ] 1 Dormers: `dormers(house)`, `roofUnderside`, `roofProfile(house, a, b)` in `kern/roof.ts`; `wallShapes` with fronts and cheeks; validation
- [ ] 2 Height lines: `heightLines(house, height)` in `kern/heights.ts`
- [ ] 3 Stairs with landings: `stairRuns` per flight, `landings(house)`, `slabs` holes, hints, validation
- [ ] 4 Outbuildings: `levels(house)`, walls, openings, walking, place name, validation
- [ ] 5 Walking: head room, `ceiling(at)`; hint for windows in the soil
- [ ] 6 View: `web/view.ts` `verticalAngle(aspect)`, eyes, speed, frames
- [ ] 7 Drawing and switch for the lines
- [ ] 8 Example project and documents
