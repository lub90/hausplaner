# Dimensioned 2D floor plan in the program (#21)

Issue: Show each storey as a dimensioned 2D floor plan in the program. The owner approved this design in the chat on 2026-12-30.

## Goal

Every storey can be seen in 2D exactly as it is designed and shown in 3D, with clean dimensions, so that rooms can be judged by
their numbers and not only by the impression while walking.

## What one sees

- A button switches between 3D and 2D. The plan opens on the storey the viewer stands in; any storey can be chosen.
- The viewer's place and direction are marked. Back in 3D the viewer stands at the same place.
- The plan shows the chosen variant or saved state and follows changes of the project files at once.
- Zooming and panning with the mouse. Text keeps a readable size on screen.
- Two switches: "Alle Möbelmaße" (off at first) and "Höhenlinien" (on at first). The switch for the height lines in 3D is hidden
  while the plan is open.

## Dimensions

- Rooms: clear, from wall surface to wall surface, along both directions. Rooms with corners get dimensions for each section.
  What counts are the walls, not the borders of rooms: rooms without a wall between them share one dimension.
- Height lines of 1 m and 2 m clear height: horizontal distance from the inner surface of the wall, also under dormers.
  Only where the roof rises away from the wall, so not at the cheeks of a dormer.
- Furniture: drawn with name, width and depth. A click shows the distance on each of its four sides to the nearest obstacle, a
  wall or other furniture. "Alle Möbelmaße" shows them for all furniture at once.
  Right and left are as seen by someone standing in front of it. Furniture that touches an obstacle gets no line.
- Also shown, as in the PDF: outer dimensions, sizes of openings (those above the cut dashed), stairs, areas of rooms, north, scale.
- Numbers never cover each other. A dimension without room for its number keeps its line, and the plan says how many there are.
- Everything is calculated from the model by tested formulas and shown in metres to the centimetre.

## Constraints

- The formulas belong to `kern/` as pure functions; the page only draws. `kern/plan.ts` of #10 is the base.
- One source for the height lines: `kern/heights.ts` of #17, which knows dormers. The simpler one in `kern/plan.ts` gives way,
  so 3D, 2D and PDF cannot contradict each other.
- Names from project files are text, never markup.
- Needs #10, #12 and #17 together. Built on top of #22, which contains them.

## Not included

Editing in the plan, free measuring between two points, furniture and new dimensions in the PDF.

## Approaches considered

- Dimensions of all furniture always on: everything at a glance, but full rooms become unreadable.
- Chosen by the owner: furniture dimensions on a click, with a switch for all. Rooms and height lines always have theirs.
- Only extending the PDF: no change of view while designing, and it does not follow changes. Does not meet the goal.

## Built as

- `kern/dimensions.ts` measures, `web/drawing.ts` turns a storey into shapes in pixels, `web/planview.ts` puts them on the page.
- SVG: sharp at each zoom, and testable as plain data. Furniture turned at an angle is measured along its own sides.
