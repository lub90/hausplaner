# Measuring while walking through the house (#25)

Issue: Measure distances while walking through the house. The owner approved this design in the chat on 2026-12-30.

## Goal

While walking through the house in 3D, measure freely between two points, to check quickly whether something fits or is too tight.

## What one sees

- The button "Messen" or the key M switches measuring on and off. The mouse pointer stays visible, dragging turns the view,
  walking still works.
- The first click sets the start, the second the end. In between the line follows the pointer with the current distance.
  Walking between the clicks is possible.
- Points snap to near corners and edges. The second point also snaps exactly at right angles to the first surface: the clear
  distance from wall to wall.
- Distances in metres to the centimetre. Slanted ones also show the horizontal distance and the difference in height.
- Several measurements stay until deleted: Esc cancels the current one, Delete removes the last, a button removes all.
- When what is shown changes, they disappear, so that no outdated number stays. They are not saved.
- Everything visible can be measured: house, furniture, terrain, neighbouring houses. Not the marks of the program itself
  (height lines, boundary).

## Constraints

- Formulas for distances and snapping are pure and tested in `kern/`; the page only finds surfaces and draws.
- Only what is seen counts: ground that is cut away when drawn cannot be hit, hidden corners do not attract the pointer.
- No change to the calculated light: the lines take no part in it.

## Not included

Measuring in the 2D plan of #21, saving measurements, areas and angles.

## Approaches considered

- Measure on the drawn surfaces (chosen): everything visible works alike, also slopes and neighbours. The surfaces come
  exactly from the model.
- Measure on the model: would need a second geometry of every part, which could contradict the drawing.
- Only automatic clear distances on a click: quick for walls, but no free measuring.

Design calls: glass stops the pointer like a wall, so a click on a window never measures to something far behind it. Terrain and
trees have no corners to snap to. While the 2D plan of #21 is open, measuring is off and its buttons are hidden; what was
measured is there again in 3D.

## Built as

- `kern/measuring.ts` calculates distances and places to snap to, `web/surfaces.ts` finds what the pointer meets,
  `web/measuring.ts` keeps the clicks and draws.
- A corner or edge attracts the pointer within 12 pixels. A corner or the right angle, whichever is nearer, goes before an edge.
  The mark under the pointer shows it: orange corner, yellow edge, green right angle, white a free place.
- Texts have the same size at any distance and are hidden while something stands in front of them.
