# Realistic daylight (#11)

Issue: Realistic daylight. Design calls below were made in a diy run.

## Goal

One can judge how bright a room really gets: light comes from sun and sky only, through openings only.

## Sun and sky (`kern/sun.ts`, `kern/sky.ts`)

- `standort` in `projekt.json`: `breite`, `laenge` in degrees, `zeitzone` (IANA name, default `Europe/Berlin`).
- Sun position from `suncalc` (npm), date and local time from the page. Tested against the published example of NREL's solar
  position algorithm.
- Illuminance in klx by the formulas of the IES (Gillette, Pierpoint): sun 127.5 e^(-0.21 / sin h); clear sky 0.8 + 15.5 √sin h;
  overcast sky 0.3 + 21 sin h. Distribution over the sky: CIE clear sky and CIE overcast sky, scaled to these values.
- Sun below the horizon: no daylight; the page says so. Twilight, moon and lamps are not modelled.
- Without `standort` there is no sun position and none is assumed: the page says what is missing and shows an overcast sky of
  10 klx, the usual reference for daylight factors, which needs no place.

## Light in the model

- At first the page shows today, 12:00, sunny. The panel "Licht" changes date, time and sky.
- Every flat surface gets a grid of measuring points (0.2 m in the house, coarser outside). For each point rays are sent over
  the hemisphere: they end in the sky, or at a surface that passes on the light it got in the round before. Rounds with more and more rays follow each other,
  so bounced light builds up. Calculated with `three-mesh-bvh` in background workers.
- The result is a light map. The page adds direct sun with shadows from the graphics card, so its edges are sharp.
- Glass lets 80 % through, for sun and sky alike. Doors have no leaf in the model, so they stand open for light as well.
- Terrain, neighbours and the house cast shadows. Neighbours of unknown height cast none, and the page names them.
- Points inside other solids and below the ground get their value from the points beside them.
- Floors, ceilings, wall faces and the underside of the roof end where a wall stands on or against them. So every surface
  belongs to one room, and light never spreads under a thin wall into the next one.
- More than 300,000 points besides the ground lead to a coarser grid; at least four points stay for each surface.
- The ground is closed at its sides and 100 m below, so no light enters a cellar from there. Pits are open.
- The place reaches the page rounded to one decimal.

## Surroundings (#16)

- Neighbours with a look of their own take part like the others. Fences and trees keep light from others, trees as a simple
  round or pointed shape; bare trees and thin fences with an image let it pass. Direct sun casts the shadow of their real shape.
- Fences and trees have too many small faces for measuring points: all get the light of an upright surface in the open.
- Images do not count for reflected light, only the plain colour (`farbe`). Areas on the ground reflect like the ground.
- The project's sky colours give a clear sky its colour; its brightness always comes from the calculation. A cloudy sky stays grey.
- Photos of the distance keep their brightness by day and get darker below 10 klx on level ground.
- No other light exists in the finished picture.

## Preview

After a change the new geometry and the sun are visible at once, with an even light in place of the calculated one; the page
says "Vorschau". The first round replaces it after one or two seconds, later rounds make it more exact; the example is finished
after about 20 seconds on a laptop. A change of points or rules does not start it again.

## Exposure

Fixed for all rooms and storeys, whatever the weather, so dark rooms stay dark. Outside, the eye adapts to the light there. The tone curve (AgX) has a
wide range, so a sunny patch and a dim corner are both visible in one picture.

## Approaches considered

- `three-gpu-pathtracer`: tried. The current version needs WebGPU, calls that part not yet stable, and reached about one ray per pixel in 28 s in a first try on
  integrated graphics; every step would start over.
- Shadow maps with a constant ambient light: fast, but the ambient light is a hidden lamp.
- Light map calculated on the processor: works everywhere, can be tested with known values, and one can walk in the finished
  light. Chosen. Its limits: mirrors and glossy reflections are missing, and details below 0.2 m are blurred.
