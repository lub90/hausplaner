# Floor plans as a PDF to scale (#10)

Issue: Export floor plans as a PDF to scale. Owner's decisions (A3, 1:100, switchable to 1:50) are in the issue; design calls
below were made in a diy run.

## Goal

A PDF with one A3 page per storey that can be measured with a ruler, made from the model without anything invented.

## Parts

- `kern/plan.ts`: what a plan shows, in metres in house coordinates. Pure and tested.
- `server/pdf.ts`: puts it on A3 pages with `pdfkit`. One metre is 1000 / scale millimetres, one millimetre 72 / 25.4 points.
- `GET /api/plan?variante=&stand=&massstab=`: the finished file. The page has a panel "Grundrisse" that downloads it.

## What a page shows

- Walls filled, cut 1 m above the floor. Openings that this cut meets interrupt the wall; higher ones (a window with its sill
  at 1 m or more) and lower ones are drawn dashed on the wall. An opening cuts its own wall only. Walls under a roof that end
  below the cut are white. Slanted corners are mitred, so walls end exactly at the outline.
- At each opening width × height, at windows also the sill (BRH). Doors are drawn without a swing: the model does not know it.
- Stairs with treads, arrow in the direction of ascent, number of risers, rise / run in cm. Above, the stairwell with the same; under
  another stair only its dashed outline.
- Under a roof the lines of 1 m and 2 m clear height, dashed.
- Rooms: name, floor area, living area where it differs, clear size of rectangular rooms. Placed where most room is
  (`polylabel`), smaller where it is tight.
- Dimensions on all four sides: a chain with corners and openings, and the overall length. Slanted sides get no opening chain.
- Texts of openings, dimensions, rooms and clear heights avoid each other; an opening's text then moves to the other side.
- Not drawn: terraces and outside stairs.
- Title block: project, variant, storey, state, date, scale, scale bar, north arrow, "Entwurf, kein Plan für die
  Bauausführung", "Vertraulich" unless the project says otherwise, and "print at 100 %".

## Rules

- Exactly to scale or not at all: if a storey does not fit on A3, there is a message that names the way out (1:100), never a
  smaller drawing. Page upright or lying, whichever fits.
- The PDF asks viewers not to fit it to the page when printing (`PrintScaling: None`).
- Everything of the storey is on the sheet or there is a message (walls, stairs or rooms far outside the outline).
- Names are cut to 200 letters before they are measured.
- State: name or date and commit of the saved state. When the working files equal the last saved state, the house is read from
  that commit, so label and drawing always belong together. Otherwise, also when git ignores `haus.json`, "nicht gespeicherter Arbeitsstand".
- If `haus.json` is invalid now, there is no plan instead of an old one.
- The PDF is confidential. The server never writes it to disk; `*.pdf` is in this repository's `.gitignore`.

## Approaches considered

Browser printing of SVG (no package, but margins and scaling are up to the browser), `jspdf` (made for browsers, no TrueType
subset), `pdf-lib` (not maintained since 2022), `pdfkit` (maintained, vector drawing, embeds fonts; chosen). Font: DejaVu Sans
from npm, because the built-in PDF fonts lack many letters of names.
