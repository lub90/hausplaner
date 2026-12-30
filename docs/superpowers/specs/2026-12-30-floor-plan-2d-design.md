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
- Two switches: "Alle Möbelmaße" (off at first) and "Höhenlinien" (on at first).

## Dimensions

- Rooms: clear, from wall surface to wall surface, along both directions. Rooms with corners get dimensions for each section.
- Height lines of 1 m and 2 m clear height: horizontal distance from the inner surface of the wall, also under dormers.
- Furniture: drawn with name, width and depth. A click shows the distance on each of its four sides to the nearest obstacle, a
  wall or other furniture. "Alle Möbelmaße" shows them for all furniture at once.
- Everything is calculated from the model by tested formulas and shown in metres to the centimetre.

## Constraints

- The formulas belong to `kern/` as pure functions; the page only draws. `kern/plan.ts` of #10 is the base.
- One source for the height lines: `kern/heights.ts` of #17, which knows dormers. The simpler one in `kern/plan.ts` gives way,
  so 3D, 2D and PDF cannot contradict each other.
- Names from project files are text, never markup.
- Needs #10, #12 and #17 together. #12 and #17 conflict and are brought together before this is built.

## Not included

Editing in the plan, free measuring between two points, furniture and new dimensions in the PDF.

## Approaches considered

- Dimensions of all furniture always on: everything at a glance, but full rooms become unreadable.
- Chosen by the owner: furniture dimensions on a click, with a switch for all. Rooms and height lines always have theirs.
- Only extending the PDF: no change of view while designing, and it does not follow changes. Does not meet the goal.

## Left to the builder

Drawing technique (proposal: SVG, sharp at each zoom and clickable without extra code), colours, placing of texts so that they
do not cover each other, and furniture turned at an angle (proposal: measure along its own sides).
