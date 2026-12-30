import { hints, stairFeet } from '../kern/hints.ts'
import { houseToWorld } from '../kern/house.ts'
import { areaText, livingAreas } from '../kern/living.ts'
import { lampNotes } from '../kern/lamps.ts'
import { floorHints } from '../kern/floors.ts'
import { checkState } from '../kern/rules.ts'
import { format } from '../kern/texts.ts'
import { createWorld } from '../kern/walk.ts'
import { readArgs } from './args.ts'
import { ProjectStore } from './load.ts'
import { print, printError } from './print.ts'
import { texts } from './texts.ts'

try {
  const store = new ProjectStore(readArgs(process.argv.slice(2)).project)
  await store.reload()
  const { plot, variants, points, talks, problems, warnings, hints: links } = store.state

  for (const { file, messages } of problems) for (const m of messages) print(texts.bad(file, m))
  for (const warning of warnings) print(texts.warning(warning))
  if (points.length || talks.length) print(texts.notes(points.length, talks.length))
  for (const link of links) print(texts.hint(link))
  if (!variants.length) print(texts.noVariants)
  for (const { id, house } of variants) {
    if (!house) continue
    print(texts.ok(id))
    const areas = livingAreas(house, store.state.terraceShare)
    print(texts.areas(areaText(areas.living), areaText(areas.floor), areaText(areas.footprint)))
    for (const reason of areas.reasons) print(texts.unclear(reason))
    for (const note of areas.storeys.flatMap((s) => s.notes)) print(texts.hint(note))
    for (const message of floorHints(house)) print(texts.hint(message))
    for (const note of lampNotes(house)) print(texts.hint(note))
    if (!plot) continue
    const world = createWorld(plot, house)
    const ground = house.geschosse[0]!.umriss.map((p) => world.terrain(houseToWorld(house.lage, p)))
    print(
      texts.summary(id, format(house.lage.ok_eg_nn), format(Math.min(...ground)), format(Math.max(...ground))),
    )
    for (const s of stairFeet(world)) print(texts.stairFoot(s.id, format(s.bottom), format(s.ground)))
    for (const result of checkState(world, store.state)) print(texts.rule(result))
    for (const hint of hints(world)) print(texts.hint(hint))
  }
  process.exitCode = problems.length ? 1 : 0
} catch (error) {
  printError((error as Error).message)
  process.exitCode = 1
}
