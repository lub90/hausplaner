# Lamps in rooms (#19)

Issue: Place lamps in rooms. Their light follows in #20.

## Goal

Lamps are part of the design like furniture: written in the project, visible in the view, checked and compared. Every room has
at least one, so that #20 can light it.

## Design

- **Format.** `lampen[]` of a storey, at most 200: `id`, `name`, `art`, `ort`, `lumen`, `kelvin` (3000 if left out), optional
  `drehung`, `unterkante`, `breite`, `hoehe`.
- **Kinds.** `decke`, `pendel`, `spot`, `wand`, `stehlampe`, `tischlampe`, each with usual sizes. `breite` and `hoehe` (1 cm to 20 m) are
  exact, without cord or rod; the shape inside them is simple.
- **Place.** `ort` is the middle seen from above; for `wand` it is the point on the wall, and at `drehung` 0 the back faces +y, as
  for furniture.
- **Height.** `unterkante` is the lowest point above the floor. Without it `decke`, `pendel` and `spot` hang at the ceiling or
  slope and follow it; the others have a usual height. Under a slope a rod reaches up to it.
- **Rooms without a lamp.** The program assumes one ceiling lamp where walls and stair openings, also the one in the ceiling, are
  farthest away. It gives 150 lumens for each square metre of the room's outline, at 3000 kelvin. `npm run pruefen` and the panel
  "Licht" name these rooms. Nothing is written into the project. A storey without rooms gets none.
- **A lamp belongs to a room** when its middle lies in the outline of the room.
- **Hints** when a lamp is not wholly in its storey, reaches into a wall, or through ceiling or roof, or hangs below a stair opening
  without a ceiling above. Up to 2 cm are allowed, because lamps are placed by eye.
- **Comparison** names added, removed, moved and changed lamps. Assumed lamps are not compared.
- **Lamps block no way.** They cast shadows and count for daylight like furniture.
- The example project has lamps in every room.

## Approaches

- A list of its own (chosen by the owner): fits brightness and colour of light, and lamps stay out of distances between furniture
  and hints about doors.
- Another kind of furniture: less code, but fields that only fit lamps, and lamps in all rules for furniture.

## Not part of this

Light of the lamps (#20), lamps in the 2D plan and PDF, in outbuildings (they have no rooms) and outside.
