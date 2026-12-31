# Light of the lamps (#20)

Issue: Light rooms with their lamps. Needs the lamps of #19 and the light map of #11.

## Goal

Lamps light the rooms, so that one can judge the house in the evening and rooms without windows at any time.

## Design

- **Two light maps, added up.** Daylight and lamplight are calculated one after the other over the same measuring points and shown
  as their sum, both in klx. Lamplight depends only on the house: another date, time or sky reuses it, and the switch works at once.
- **Source.** The shining part of a lamp (cylinder or box of #19) gives off its lumens evenly over its open faces: ceiling lamps
  below and around, spots below, wall lamps everywhere but at the back, all others everywhere. Each point of a surface gives light
  by the cosine law.
- **Colour.** Black body of the given kelvin, half adapted: the eye takes part of the tint away. Brightness always stays that of
  the lumens.
- **Direct light** is calculated with rays to points spread over the lamp, more of them close to it. Everything in the way casts a
  shadow, glass lets 80 % pass, doors stand open. The lamp's shining body does not block its own light. For each measuring point
  only the 64 strongest lamps that show there count (found among the 512 strongest), and a lamp is taken for hidden when the first four rays to it are blocked.
- **Reflected light** uses the same rounds as daylight. Rays that meet a lamp do not count its light again.
- **The lamps themselves** shine in the picture with the luminance that belongs to their lumens and size.
- **Switch.** One check box "Lampen eingeschaltet" in the panel "Licht" for all lamps, on at the start, also without a location. It is not
  stored. Switched off, picture and exposure are exactly those of daylight alone, and lamplight is not calculated.
- **Exposure.** With lamps on, it rises for all rooms alike once level ground outside gets less than 5 klx, up to a fixed value at
  night (20 instead of 3, chosen with pictures of the example house). By day it stays as before, so a room without windows looks dim even with its lamp.
- **Order.** Daylight first, then lamplight; the percentage covers both. At night only lamplight. Until its first round an even
  light shows. Corner shadows darken lamplight as well.

## Approaches

- Two maps, added up (chosen by the owner): switching and changing the time need no new lamplight.
- One calculation for both: a little less code, but every switch calculates again.
- Lamps drawn live by the graphics card: sharper shadows, but too many lamps for it, and no reflected light.

## Limits

Edges of shadows blur over about 20 cm. No beam angles: a spot spreads its light like any flat lamp. No twilight: below the
horizon the sky is black. Lamps cannot be switched room by room (decision of the owner). Without a location the time of day is
unknown, so evening cannot be shown there.
