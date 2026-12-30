# Materials and furniture (#12)

Issue: Materials and furniture. Design calls below were made in a diy run.

## Goal

Rooms can be judged with their real colours and with furniture of real size. Claude enters both in `haus.json`.

## Materials

- `materialien[]` in the house: `id`, `name`, `farbe` (`#rrggbb`), `muster` (glatt, dielen, fliesen, ziegel), `masse` (length and
  width of one board, tile or brick in metres; each pattern has a default).
- `textur` (optional) names a texture of `umgebung.json` (#16) and takes the place of the pattern. Missing there: a message, and the
  plain colour is shown. Pictures use the one way of loading that #16 has.
- Used by id: `material` of a wall (both sides), `material_links` and `material_rechts` (seen from `von` to `bis`, they win),
  `boden` of a storey and of a room (the room wins, doorways have that of the storey), `material` of the roof (upper side) and of furniture (colour only). Without one everything looks as before.
- The colour decides how much light a surface reflects, so it changes the brightness of the room (#11). The joints of a pattern
  do not count for the light.
- Patterns are drawn by the program. The program itself brings no picture files, so there is no licence to clear.
- `deckung` of the roof stays the text that rules compare; `material` is only for the picture.

## Furniture

- `moebel[]` of a storey: `id`, `name`, `art` (block, tisch, stuhl, sofa, bett, regal), `ort` (middle), `breite`, `tiefe`, `hoehe`,
  `drehung` (counterclockwise, 0: the back faces +y), `unterkante` above the floor (default 0), `material`.
- The box of width, depth and height is exact; what is inside it is a simple shape.
- Furniture blocks walking like a wall, with its whole rectangle. Lower than one can step over, or hung above one's head, it does not.
- It casts shadows and takes part in the light calculation.

## Hints of `npm run pruefen`

Furniture that overlaps a wall (more than 2 cm), stands within 0.6 m before or behind a door or passage, over a stairwell, outside
the storey, or reaches into ceiling or roof. A lamp hung above one's head over a stair and things that another wall hides from the
door give none. Hints never block a design.

## Elsewhere

- The comparison shows added, removed, moved and changed furniture and materials.
- Floor plans as PDF do not show furniture yet.

## Approaches considered

- Free 3D models with textures: every file needs a licence check, and most models do not have the wanted size. Later, if at all.
- Material per room for walls: a wall belongs to several rooms, so its sides carry the material.
- Chosen: own colours, drawn patterns, shapes made of boxes.
