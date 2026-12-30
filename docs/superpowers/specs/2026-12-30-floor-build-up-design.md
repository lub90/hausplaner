# Floor build-up with shell and finished heights (#9)

Issue: Floor build-up per room with shell and finished dimensions. Design calls below were made in a diy run.

## Goal

For every room: the layers of its floor, and two heights that are never mixed up: the finished floor (what one walks on)
and the shell floor (top of the raw slab). What the model does not say is unclear, with the reason.

## Model

- All heights in `haus.json` refer to the finished floor. `deckenstaerke` is everything below it down to the underside of
  the slab.
- `schichten` go from top to bottom. A layer can be marked `rohbau: true` (slab, ground slab).

## Formulas (`kern/floors.ts`)

- Finished height = `hoehe_ok`.
- Shell height = finished height minus all layers above the first marked one.
- `deckenstaerke` is compared with the layers down to the last marked one; those below it (for example insulation under a
  ground slab) are extra.
- Unclear: no build-up; no marked layer (a slab may be listed without a mark, and guessing would show a wrong height);
  build-up thicker than `deckenstaerke`.
- Thicker means more than 0.5 mm, so that sums of decimals do not matter.

## Where it shows

- Panel "Fußböden": per storey and room the heights (relative to the finished ground floor and above sea level) and the
  layers with material and thickness.
- `npm run pruefen`: hints for build-ups that are thicker than the floor they are used in, have no marked layer, or
  list the slab first (order the wrong way round?). The panel shows the same.
- Comparison: layers were compared already, now with the mark.

A build-up that is too thick is reported but does not make the file invalid: it is a usual step while designing.

Not covered: clear heights of the shell, because `deckenstaerke` does not say how much of it is ceiling cladding.

## Approaches considered

Treating every layer as lying on the slab (simple, but wrong for build-ups that list the slab, as the example does),
recognising the slab by its name (a guess), or a mark (chosen).
