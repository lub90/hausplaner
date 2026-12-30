import { worldToHouse } from './house.ts'
import { contains } from './plane.ts'
import type { Storey } from './schema.ts'
import type { Position, World } from './walk.ts'

/** Storey where someone stands, or null outside the house. */
export function storeyAt({ house }: World, at: Position): Storey | null {
  if (!house) return null
  const local = worldToHouse(house.lage, [at.x, at.y])
  const height = at.feet - house.lage.ok_eg_nn
  return house.geschosse.findLast((g) => height > g.hoehe_ok - 0.3 && contains(g.umriss, local)) ?? null
}

/** Storey and room where someone stands, or null outside the house. */
export function placeName(world: World, at: Position): string | null {
  const storey = storeyAt(world, at)
  if (!storey) return null
  const local = worldToHouse(world.house!.lage, [at.x, at.y])
  const room = storey.raeume.find((r) => contains(r.umriss, local))
  return room ? `${storey.name}, ${room.name}` : storey.name
}
