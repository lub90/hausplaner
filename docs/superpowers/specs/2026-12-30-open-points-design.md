# Open points and conversations: design

Issue #6. Decided under the owner's diy mandate of 2026-12-30.

## Intent

Questions for architect, structural engineer and authority come up while walking through the design. They should be
noted on the spot, found again at the place they concern, and come out as a list for the next meeting.

- Goals: show, filter, create and edit points; link them to rules, variants and places; visit a place; show
  conversations with their points; print list for one contact.
- Non-goals: editing conversations in the page (Claude Code writes them), rendering Markdown, committing points.
- Anti-goals: text from a file runs as code; an edit in the page silently overwrites one made in a file.

## Approaches

1. **Files stay the only store, the page writes single points (picked).** Claude Code and page edit the same files.
2. A database or one JSON file: easier to write, but no longer readable and editable as text.
3. Rendering the Markdown as HTML: nicer, but needs a sanitiser for no gain here.

YAML is read and written with the npm package `yaml` (ISC licence, no dependencies): it keeps comments and unknown
fields when a single value changes. `js-yaml` would lose them.

## Behaviour

- Files `punkte/*.md` and `gespraeche/*.md`; missing folders count as empty. Like all project files: validated, last valid
  state kept, message with file and field. All values are read as text, so `001` or a date stay what they are.
- `ort`: `bauteil: <id>`, or `punkt: [x, y]` with `geschoss: <id>` in house coordinates, or without `geschoss` on the plot.
  Visiting puts the viewer in a free spot near it, looking at it: in the same room, on the same floor, and never behind a
  wall that hides it. Walls and openings are seen nearly straight on. A place missing in the variant shown gives a message.
- Links to variants or points that do not exist are hints in `npm run pruefen`, not errors. So is a place that none of the
  linked variants (without links: none at all) has.
- Editing replaces only the changed fields in the text of the file; every other character stays, except comments inside a
  field that changes and mixed line ends, which become the same. The result is read back before it is written.
- A new point gets the next number and today's date. Saving compares a fingerprint of the file: when it changed since it
  was loaded, nothing is written and there is a message.
- Print view: open and waiting points of one contact, by priority, then number.

## Safety

- The page can write only known files in `punkte/`, or a new one with a name made by the server. The folder must lie inside the
  project, also through links. Nothing is written through links. Files are written aside and then
  swapped, so none is ever half written.
- No YAML aliases, no special types, 64 KB per head, 256 KB per file, 1000 files per folder, UTF-8 only.
- Text reaches the page only as text.
