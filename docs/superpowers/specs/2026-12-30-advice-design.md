# Advice on layout, daylight, storage and cost drivers (#13)

Issue: Advice on layout, daylight, storage and cost drivers. Design calls below were made in a diy run.

## Goal

Say what stands out in a design, with the measured value and the place it was measured at, so that Claude Code or the owner
can judge it. The program measures, it does not judge taste.

## Parts

- `kern/advice.ts`: pure function `advise(house, world)`. Every entry has a topic (`aufteilung`, `tageslicht`, `stauraum`,
  `kosten`), a kind, a place (name and id of a part, or the whole house) and a sentence with the measured values.
- Kinds: `hinweis` (a rule of thumb is missed), `wert` (a fact without judgement), `fehlt` (cannot be said, and why).
- Panel "Beratung" for the house on screen, with a button that leads to the place.
- `npm run beraten -- --projekt <folder> [--variante <folder>]`. Not part of `npm run pruefen`, so advice and rule results never mix.
- `docs/bewerten-mit-claude.md`: how Claude Code reads and weighs the entries.

## Checks

| Topic | Fact | Rule of thumb, else a hint |
|---|---|---|
| Layout | each room: floor area, size if rectangular, where its doors lead | a room has a door, a passage or a stair |
| Layout | | doors and passages are at least 0.80 m wide as drawn |
| Layout | each stair: riser, tread, width | 2 × riser + tread = 59 to 65 cm, riser at most 20 cm, width at least 0.80 m |
| Daylight | each room: window area and its share of the floor area | at least one eighth |
| Daylight | distance from the farthest corner to the nearest window | at most 2.5 × the height of that window's upper edge |
| Storage | shelves per storey; floor under 2 m clear height; floor under a stair | |
| Costs | openings to the outside: area, number, different window sizes | none wider than 2.50 m |
| Costs | outline of each storey: length compared with a square of the same area | at most 15 % longer |
| Costs | | no storey reaches out over the one below |
| Costs | | load-bearing walls stand on load-bearing walls |
| Costs | height difference of the ground at the house | at most 1 m |

- Rooms that do not count as living area (`wohnflaeche: keine`) get no daylight entries.
- The model does not say whether an outside door is glazed. If the result depends on it, the entry is `fehlt`.
- What a room is used for is not in the model. The program does not guess it from the name; judging that is up to Claude Code.
- Unknown `tragend`, ground outside the height points, no plot: `fehlt`.
- Limits are rules of thumb and say so. No entry says that something is permitted or structurally sound.

## Not included

Prices, headroom above stairs, and a daylight factor from the light calculation (#11).

## Approaches considered

- Daylight from window sizes (chosen): exact, instant, the same in page and command. It ignores neighbours and roof slopes,
  which the 3D view with calculated light shows.
- Daylight factor from the light map: closer to reality, but takes about 20 seconds, runs in the page only and changes with
  the grid. Can follow as its own issue.
- A field for the use of a room: better advice, but a new entry in the project format that the owner has not asked for.

## Dormers, roof windows and landings (#17, #22)

Added when `develop` was merged in. A window in the front of a dormer leads outside, although storey and room reach on to the eaves.
Roof windows count by width times length along the slope, in each room by the part that lies over it; their light starts at the upper
edge. Less than one hundredth of a window is a slip of the drawing. The rule of thumb for wide openings leaves them out, because it is about lintels. Garages and other outbuildings are not looked at:
a door into one counts as leading outside, a window onto one as daylight. Every flight of a stair is measured; equal flights are named once.
