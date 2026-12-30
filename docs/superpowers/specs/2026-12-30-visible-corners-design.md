# Visible corners and edges (#18)

Issue: Make corners and edges in rooms easy to see.

## Goal

Walking through the house one can read the shape of a room at once: where walls, floor and ceiling meet, and where
furniture stands. The picture still shows how light falls into the house; it does not become a drawing with outlines.

## What is there

The light map of #11 has points 0.2 m apart. In the finished picture corners can be seen, but softly, and furniture seems to
float. Before the light is calculated an even light shows, in which two white walls look the same.

## Design

- **Corner shadows.** For every surface of the house a second map with finer points says how much nearby surfaces enclose a
  point. Rays go out over the hemisphere, as for the light. A ray that meets a surface within 1 m darkens the point, more the
  closer the surface is; beyond 1 m it counts as free. Glass does not count.
- **Use.** The map darkens the light from sky and surfaces. Direct sun and its sharp shadows stay as they are. More than 1 m
  away from every edge and piece of furniture nothing changes.
- **Independent of the light.** The map depends on the house alone. It is calculated in the background once for each state of
  the house, and stays when date, time or sky change. The lamps of #20 can use it too.
- **Order.** After a change of the house: the even preview, the first round of light, the shadows, the other rounds. So a
  picture with light from the windows comes first. While shadows are missing the picture looks as it did before. When only date,
  time or sky change, the shadows stay, also in the preview. A failure of the shadows leaves the light alone, and the page says so.
- **Distance of the points.** 5 cm. In the example house (1.3 million points) the shadows took about 15 s on the development
  laptop, below the limit of 30 s set for it; laying out the points holds up the page for less than a second. Above 2,000,000
  points the grid gets coarser.
- **Noise.** The blotches in dark rooms are smoothed over a wider area within each surface. Edges of light stay: points that
  differ by 30 % or more are not mixed, the light beside a strong step (1 to 3) changes by at most 3 % from the second point on, and nothing is mixed across surfaces.
- **Seams below the roof.** In the sun, bright dots showed along the joint of wall and roof slope. Every part of the house now
  casts its shadow from both sides, which closes the joint.

## Decided by the owner

- The shadows are laid over the light in full. The coarse light already holds a part of them, so edges get somewhat darker
  than they would really be, up to 1 m around corners and furniture.
- Rooms without enough daylight stay dark; that is up to the lamps (#19, #20).

## Not part of this

- Drawn outlines, hidden lamps, another exposure.
- Corners between two white walls stay hard to see in the preview until the first round of light replaces it.

## Approaches considered

Tried with throwaway pictures of the living room of the example house under an overcast sky.

- Corner shadows, with the part taken out that the light map already holds: physically cleaner, but hardly any difference in the
  finished picture.
- Corner shadows in full: furniture stands on the floor, edges are clearer. Chosen.
- All light calculated on fine points: hardly clearer corners, visible noise with 48 rays for each point, and more than
  3 minutes for one room on one processor core.
- Shading in screen space: costs time in every picture on integrated graphics, and shows rims around furniture.

## Tests

- Known values: a point on a free surface gets no shadow; along the edge of two large walls at a right angle the value agrees
  with one worked out by hand; it rises steadily with the distance and is free from 1 m on.
- Glass and things of unknown size cast no corner shadow; points behind a wall that stands on a floor leave no dark or bright seam.
- Smoothing keeps the average of an even surface and does not blur a sharp step of light.
- The shadows are not calculated again when only the light changes.
- The house stays light-tight (existing tests).
- By eye: before and after at fixed viewpoints in the example house (living room, hall, attic room), overcast and sunny, and the
  time for one picture while walking.
