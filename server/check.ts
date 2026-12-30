import { hints, stairFeet } from '../kern/hints.ts'
import { houseToWorld } from '../kern/house.ts'
import { checkRules } from '../kern/rules.ts'
import { format } from '../kern/texts.ts'
import { createWorld } from '../kern/walk.ts'
import { readArgs } from './args.ts'
import { ProjectStore } from './load.ts'
import { texts } from './texts.ts'

try {
  const store = new ProjectStore(readArgs(process.argv.slice(2)).project)
  await store.reload()
  const { plot, variants, points, talks, rules, problems, warnings, hints: links } = store.state

  for (const { file, messages } of problems) for (const m of messages) console.log(texts.bad(file, m))
  for (const warning of warnings) console.log(texts.warning(warning))
  if (points.length || talks.length) console.log(texts.notes(points.length, talks.length))
  for (const link of links) console.log(texts.hint(link))
  if (!variants.length) console.log(texts.noVariants)
  for (const { id, house } of variants) {
    if (!house) continue
    console.log(texts.ok(id))
    if (!plot) continue
    const world = createWorld(plot, house)
    const ground = house.geschosse[0]!.umriss.map((p) => world.terrain(houseToWorld(house.lage, p)))
    console.log(
      texts.summary(id, format(house.lage.ok_eg_nn), format(Math.min(...ground)), format(Math.max(...ground))),
    )
    for (const s of stairFeet(world)) console.log(texts.stairFoot(s.id, format(s.bottom), format(s.ground)))
    for (const result of checkRules(world, rules, points)) console.log(texts.rule(result))
    for (const hint of hints(world)) console.log(texts.hint(hint))
  }
  process.exitCode = problems.length ? 1 : 0
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
