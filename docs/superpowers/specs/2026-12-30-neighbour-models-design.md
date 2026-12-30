# Detailed neighbours and steps in the terrain: design

Ordered by the owner on 2026-12-30, details decided by Claude. Issue #22, builds on #17.

## Intent

A design is judged beside its neighbours. Boxes with photos hide what matters: height offsets, dormers, exposed
basements, hard drops in the ground.

- Goals: neighbours as detailed as the own house, real drops in the ground, both described by the project.
- Non-goals: walking into neighbours, deriving models from photos, pitched dormer roofs.
- Anti-goals: a building in the code; an estimate that looks like a survey.

## Approaches

1. **Reuse `haus.json` for neighbours (picked).** One format, one drawing, one check. Every new detail also helps the own house.
2. Import 3D files (glTF): any shape, but large, unchecked, and Claude could not change them by measure.
3. More photos on boxes: wrong as soon as one looks from the side.

## Format

- `umgebung.json`, `gebaeude[]`: `modell` (path to a file in the format of `haus.json`), looks `sockel`, `gauben`, colours `rahmen`, `tueren`.
  Its own `lage` gives position, rotation and height. At most 20 models. Corners more than 1 m outside the footprint are reported.
- `haus.json`: `dach.ueberstand_giebel` (one number, or one for each end: at a shared boundary there is none); `dach.aufbauten[]` with `art` solar, dachfenster or schornstein;
  openings with `gelaender` and `fluegel`.
- `grundstueck.json`: `gelaende_stufen[]` with `id`, `umriss` as `[x, y, z]`, `boeschung` (0 = vertical edge). Inside, the
  corners give the height. Outside, a slope runs to the natural ground. Vertical ones win over sloped ones, later over earlier.
- `umgebung.json`, `stufen[]`: look of the vertical faces by `id`.

## Behaviour

- A model is closed: opaque dark glass, door leaves. Walking is stopped by the footprint, as before.
- A missing or wrong model is reported; the last valid one or the simple shape stays.
- One function gives the ground for walking, hints and drawing. The drawing consists of layers, each cut exactly along the
  outlines, plus faces for the drops. A common edge of two steps is drawn once.
- Limits in total: 20 steps with 200 corners and 2000 m of vertical edges, 1000 parts (walls, openings, storeys, terraces, posts, stair steps) for each model.
- Rooms and floor build-ups of a model never reach the browser.
- A drop higher than 0.6 m stops the walker from below, like every edge.

## Checked by hand, not by tests

Drawing itself. Geometry, checks and loading are tested.
