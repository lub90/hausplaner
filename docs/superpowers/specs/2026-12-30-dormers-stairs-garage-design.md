# Dormers, stairs with landing, garage and natural view: design

Ordered by the owner on 2026-12-30, details decided by Claude. Issue #17.

## Intent

Many houses have dormers, stairs with two flights, a garage and a basement. Walking through it should
feel like a person 1.70 m tall, with believable proportions.

- Goals: draw these parts, walk through them, see where the clear height reaches 1 m and 2 m.
- Non-goals: gates and door leaves that move, window wells, sloped driveways, pitched dormer roofs.
- Anti-goals: a house or its measures in the code; lines or heights that are drawn but not calculated.

## Approaches

1. **Small additions to the existing format (picked).** Old files stay valid, dormers behave like openings: a place
   along the eaves and a width.
2. Free 3D bodies: would show anything, but nothing could be checked or walked reliably.
3. A second roof per dormer: more general, but needs intersections of arbitrary roofs.

## Format

- `dach.gauben[]` (gable roof only): `id`, `seite` (`klein` or `gross`: the eaves at the small or large coordinate),
  `abstand` and `breite` along the ridge direction, `zurueck` (front behind the outer face of the wall), `hoehe` (clear
  height above the floor), `wandstaerke`, `bis_boden` (front wall reaches the floor). Flat roof. With `zurueck` 0 the
  outer wall itself rises. Otherwise windows go into the front with `wand` = id of the dormer.
- `treppen[].podeste[]`: each landing has an `umriss` and the flight that leads on (`von`, `bis`, `steigungen`). The
  rise is the same everywhere. The hole in the slab is the rectangle around all flights and landings, but the floor reaches in to the end of the last flight.
- `aussen.nebengebaeude[]`: `id`, `name`, `umriss`, `hoehe_ok`, `hoehe` (clear), `dachstaerke`, `waende`, `oeffnungen`,
  `stuetzen`. Garage and carport differ only in having walls or posts.
- A basement is a storey below 0, as before. New hint: a window that lies in the soil.

## Heights and walking

- The underside of the roof is flat inside a dormer until the main roof reaches the same height. Walls follow it,
  including the jump at the cheeks.
- Height lines are the border of the area with at least 1 m or 2 m, calculated from slope, knee wall and dormers, cut out at stairs.
- Under the main roof nobody walks on below 1 m clear height; between that and standing height the eyes go down.
- The edge of a stairwell gets a railing, except at walls and where the stair arrives. Nobody falls more than 0.6 m into
  a stairwell or from one flight to the other.
- Outbuildings have flat roofs: below 1.70 m they stop the walker. There is no cellar below outbuildings and terraces.

## View

- Eyes at 1.58 m (person of 1.70 m), walking 1.5 m/s, fast 4 m/s.
- 80 degrees horizontally, but vertically at least 45 and at most 75 degrees. Before: always 70 degrees vertically, which is
  102 horizontally on a wide screen (stretched) and under 50 on a narrow one (cramped).
- Door frames are 4 cm wide instead of 6, so a door of 0.885 m leaves about 0.80 m.

## Together with #4 to #12

- Living area: inside a dormer the clear height reaches its ceiling, between its walls. A front that stands on the floor
  takes floor area, one on the roof does not. All flights and landings of a stair are left out.
- Floor plan: one drawing for each flight, landings as outlines. Fronts and cheeks of dormers are drawn as walls where the
  roof below them is lower than the cut at 1 m, else dashed. Lines of clear height follow the dormers. Outbuildings are not drawn.
- Comparison and visits know dormers, landings, outbuildings, their walls, openings and posts.
- Rules: outbuildings count in `grundflaeche_mit_terrassen` and `grz_mit_terrassen` and are a part of their own
  (`nebengebaeude`). Outbuildings and dormers that rise far above the ground are named when they may need a free area of their
  own; the result is then unclear if the space there is too small. `grenzabstand` and `grz_haus` stay values of the house alone.
- Light: undersides of roofs and floors of outbuildings are cut at walls like those of the house. The lines of clear height
  are marks and take no part in the light.
- A dormer with `zurueck` 0 has cheeks too; they were missing before.

## Checked by hand, not by tests

Drawing itself. Geometry, walking and the angle of view are pure and tested.
