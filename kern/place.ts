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

/** Storey and room or outbuilding where someone stands, or null outside. */
export function placeName(world: World, at: Position): string | null {
  const { house } = world
  if (!house) return null
  const local = worldToHouse(house.lage, [at.x, at.y])
  const storey = storeyAt(world, at)
  if (!storey) {
    const height = at.feet - house.lage.ok_eg_nn
    return house.aussen.nebengebaeude.find((b) => Math.abs(height - b.hoehe_ok) < 0.3 && contains(b.umriss, local))?.name ?? null
  }
  const room = storey.raeume.find((r) => contains(r.umriss, local))
  return room ? `${storey.name}, ${room.name}` : storey.name
}
