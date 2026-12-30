# Floor area and living area (#8)

Issue: Calculate floor area and living area. Owner's decisions are in the issue; design calls below were made in a diy run.

## Goal

One page and one line of `npm run pruefen` that say how large rooms, storeys and house are, calculated the way the
Wohnflächenverordnung (WoFlV) does it. No estimate: what the model does not know is unclear, with the reason.

## Formulas (`kern/living.ts`)

- **Floor area of a room** (§ 3): its outline minus everything in it that is no floor: walls (with their door recesses),
  stairs with more than three risers, and stairwells coming up from below
  (in every storey a stair passes).
- **Living area of a room** (§ 4 no. 1 and 2): parts with a clear height of 2 m or more count fully, from 1 m to under 2 m
  half, below not. The limits under a roof are straight lines, so the parts are cut out exactly, not sampled.
- Clear height: up to the slab above, or in the top storey to the underside of the rafters. Top storey without a roof,
  or a room the storey above does not cover completely: unclear.
- `wohnflaeche` of a room: `voll` (default), `halb` (conservatory that cannot be heated, § 4 no. 3; multiplied with the
  share under a slope), `keine` (§ 2 (3), e.g. cellar,
  heating room, garage).
- **Terraces** (§ 4 no. 4): area × share; one quarter unless `terrassen_anteil` in `projekt.json` says otherwise, at most one
  half. `wohnflaeche: false` takes a terrace out. Counting terraces that overlap each other (less than 2 m apart in height)
  or lie in the house (a storey takes some of the 2 m above them): unclear.
- **Footprint of the house**: outlines of all storeys united, as in the rules. Never mixed with the area of the rooms.
- Storey and house: sums. One unclear part makes the sum unclear. Unclear too: storey without rooms, rooms that overlap or
  reach out of the storey.
- A note, not unclear: more than half a square metre of a storey belongs to no room.

Not in the model, so not considered and said so on the page: roof lining, chimneys, pillars, window niches reaching the floor.

## Where it shows

- Panel "Flächen": house, storeys, rooms, terraces, with notes; for the house on screen, also old states.
- Comparison: areas that differ. Both sides with today's share. A changed `wohnflaeche` is listed as a difference.
- `npm run pruefen`: one line per variant plus reasons.

## Approaches considered

Sampling a grid under the roof (simple, but an estimate), or cutting with straight lines (exact, needs clipping, which the
rules already brought with `clipper2-ts`). Chosen: cutting.
