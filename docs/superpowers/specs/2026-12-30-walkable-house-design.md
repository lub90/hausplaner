# Walkable house with live update: design

Approved by the owner in the chat on 2026-12-30. Issue #1.

## Intent

See and walk through house designs on the real sloping plot, and change them by talking to Claude Code, which
edits plain text files. This is the first small version that runs.

- Goals: steps 1 to 3 of `docs/anforderungen.md`.
- Non-goals: saving states, comparison, open points, rule checks, areas, PDF, realistic light, furniture.
- Checked by hand, not by tests: drawing, neighbour labels, ground left out inside the house, position kept on update.
- Anti-goals: real project data in this public repo; a house or plot fixed in the code; a view that hides that
  a value is missing or estimated.

## Approaches

1. **three.js without a UI framework, small Node server (picked).** Little code, matches `docs/architektur.md`.
2. React with react-three-fiber: worthwhile once there are many panels; too heavy for one view and a few notes.
3. A game engine (Babylon.js, Unity): brings physics, but a large dependency for simple walking.

## Behaviour

- `npm start -- --projekt <folder> [--port 4173]` builds the page and serves it on 127.0.0.1 only.
- The view shows terrain from the height points, plot boundary, neighbours, house. A list selects the variant.
- W, A, S, D walk, Shift runs, the mouse looks (pointer lock after a click; dragging also works).
- Walls, windows, neighbours and retaining edges block; doors are open passages; steps up to 0.6 m are climbed.
- After a file change the view is rebuilt; position and viewing direction stay.
- An invalid file: last valid state plus a German message naming file and field.
- A neighbour without height is drawn 3 m high, translucent, labelled "Höhe unbekannt"; an estimated one is
  labelled "geschätzt".
- A confidential project (`vertraulich` is not `false`) in which git finds no `pre-push` hook gives a warning.
- `npm run pruefen` also gives hints on likely forgotten follow-up changes (outer edge without wall, wall in a
  stair, room in a wall, doors and outside stairs that miss the ground). Hints never block a design.

## Geometry

- Terrain: Delaunay triangulation, linear inside each triangle; outside the hull the height of the closest hull point.
- `haus.json` uses house coordinates: metres from `lage.bezugspunkt`, rotated by `lage.drehung` counterclockwise,
  heights relative to the finished ground floor. Moving, turning or lifting the house changes only `lage`.
- Wall height follows from the next storey's slab or, in the roof storey, from the roof's underside.
- Roofs: gable, hip and flat over a rectangular outline.

## Safety

- Listens on 127.0.0.1, checks the Host header (DNS rebinding), read-only, no CORS.
- Project file references must stay inside the project folder, also through links.
- No raw project files are served, only the validated model. Nothing in the program can push.

## Left to the builder

File layout inside `kern/`, `server/`, `web/`; colours; look of the notes.
