# Notes as icons in the 3D view: design

Issue #27. The owner's decisions are in the issue; design calls below were made in a diy run on 2026-12-30.

## Intent

While walking through the design, thoughts come up about one exact spot: this window, that corner of the ceiling. They should
be stuck there like a sticky note, and be seen again when walking past.

- Goals: pin a note to any 3D element or into the air, see it as an icon, open, edit, settle, move and detach it, hide all.
- Non-goals: reminders when entering a room, notes in the 2D plan, notes in the PDF, dragging icons.
- Anti-goals: a note gets lost because the design changes; icons shine through walls; notes change the light.

A note is a point (#6), nothing new: same files, same list, same print list for a meeting.

## Approaches

1. **Extend `ort` of points by an exact spot (picked).** One store, old files stay valid, Claude Code can write it too.
2. Own files for notes: a second list beside the points, and two places to look for open questions.
3. World coordinates only: simple, but a note would stay behind when a wall or the whole house moves.

Finding the element: the scene marks what it draws with the element's id (picked), instead of searching the model for the
element nearest to the place that was hit, which guesses wherever elements touch.

What a click means (measuring, pinning, opening a note, catching the mouse) is decided in one place, `web/modes.ts`.

## Data

`ort` gets optional fields:

- `{ bauteil: <id>, stelle: [x, y, z] }`: spot in metres, measured from the element, so it moves and turns with it.
  - Wall, window, door, stair, dormer: x along it from its start, y to the left, z up from the storey floor (window and door: from the sill;
    outside stair: from its lower end).
  - Furniture: from its middle, x along its width, y to its back, z above the storey floor.
  - Everything else: along the axes of the house from the first corner of its outline (post: its middle), z above its floor.
    Roof: above the floor of its storey. Parts on the roof: above the underside of the roof at that corner.
- `{ geschoss, punkt, hoehe }` and `{ punkt, hoehe }`: a spot in the air, `hoehe` above the storey floor or the ground.

A spot on the face of a wall stays on the face when the wall gets thicker or thinner. Ceilings belong to the storey above,
because its slab carries them. The underside of the roof belongs to the roof.

Points without an exact spot (all old ones) hang at a sensible default: windows and doors in their middle, walls on the
side of the house's inside at 1.5 m, furniture on top, rooms in the middle at 1.5 m, the roof above its ridge.

## Behaviour

- Entry "Zettel anheften" in the menu "Notizen" (key Z). It ends measuring, and measuring ends it. The mouse pointer stays free, dragging turns the view, W A S D walks. A preview icon follows
  the pointer, and a line names the element under it. A click pins. "In die Luft" (or holding Shift) hangs the note at a
  distance in front of the viewer, which the mouse wheel changes (0.5 to 5 m), but never behind a surface. Esc cancels.
- Doors stand open in the model, so the whole opening counts as the door, also for passages.
- After the click a card asks for the text. First line = title, the rest = text. Contact "ich", priority "mittel", status
  "offen", variant = the one shown.
- An icon hangs for every point with a place, status `offen` or `wartet`, that belongs to the variant shown or to none. Its
  colour shows the priority. Points at the same place stand side by side.
- Icons are 20 cm in size, on screen at least 26 and at most 48 pixels. They are hidden when a surface other than glass lies
  between; the ground is not considered. Pictures by `npm run bild` have no icons.
- Clicking an icon opens a card with the note: settle, edit (form of the panel "Punkte"), move, detach. With a captured mouse, a cross in the
  middle aims, and the click releases the mouse.
- Entry "Zettel in 3D zeigen" hides all icons and shows them again. Pinning switches them on.
- While an old state is shown nothing can be pinned: its elements may no longer exist. The same holds when the chosen design
  cannot be drawn, because the view then still shows the one before.
- A text that is being written is never replaced by another note. While a note is being saved, its card can be neither changed
  nor closed; when saving fails it shows why and keeps the text.
- The panel "Punkte" offers "Im 3D anheften" for every point. "Hingehen" goes to the exact spot and looks at it.
- An element that no longer exists: the point stays in the list, and says there that its place is missing in this variant.

## Safety

Nothing new is written or served: the same address, the same check of the fields, numbers within the known limits. Text
reaches the page only as text; the icons carry none.
