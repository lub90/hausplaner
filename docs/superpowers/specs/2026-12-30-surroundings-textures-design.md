# Surroundings with textures: design

Ordered by the owner on 2026-12-30, details decided by Claude while the owner was away. Issue #16.

## Intent

Walking around the house should feel like the real place. The program can show textures; which images belong
where is described in the private project.

- Goals: ground, fences, neighbours, trees and background from the project, with sensible plain colours without images.
- Non-goals: materials of the house and furniture (#12), real sun positions (#11), 3D reconstruction from photos.
- Anti-goals: project images in this repository; a server that hands out arbitrary project files; a view that
  breaks because an image is missing.

## Approaches

1. **Own file `umgebung.json` in the project (picked).** Surveyed data and looks stay apart.
2. Everything in `grundstueck.json`: one file less, but mixes measurements with decoration.
3. 3D scan from photos: most realistic, needs many more photos and other tools.

## Behaviour

- `projekt.json` may name the file in `umgebung`. Without it the view looks as before.
- `texturen[]`: `id`, `bild` (path in the project), `breite` and `hoehe` in metres that one image covers.
- `boden`: look of all ground; `flaechen[]`: outlines on the ground, later ones on top.
- `zaeune[]`: line, height, optional thickness; follow the terrain. They do not stop the walker, like the boundary.
- `gebaeude[]`: look of a neighbour by its name, single sides, and a gable or flat roof. The ridge is the known
  or estimated height of the neighbour; labels for estimated heights stay.
- `baeume[]`: simple trees and bushes.
- `himmel`: two colours and background images with compass direction, width in degrees and horizon line.
- Look = `textur` and/or `farbe`. A missing or broken image: plain colour and a message that names the image.
- A changed image has a new address, so the view loads only that one again. The position stays.
- Broken `umgebung.json`: last valid state, as for the other files.
- An unknown neighbour name, a missing edge or eaves above the ridge are reported, the rest is shown.
- Neighbours without a known height stay translucent, even with a look.
- The last row of a background image goes on downwards, so no gap shows where the ground ends.
- All fences together are at most 5000 m long.
- The example project uses colours only; images in this repository need the owner's approval.

## Server

- `GET /api/bild?id=<id>` serves only images that the last valid `umgebung.json` names, by id, never by path.
- JPEG, PNG and WebP, recognised by content, not by name; at most 10 MB and
  8192 pixels wide or high, 200 million pixels altogether; no SVG.
- The path is checked against the project folder on loading and again on every request.
- The browser gets ids and addresses, never paths.

## Checked by hand, not by tests

Drawing itself. Geometry (gable walls, roof planes, fences) is pure and tested in `kern/`, loading and keeping images
in `web/looks.test.ts`.
