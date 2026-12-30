import { worldToHouse } from './house.ts'
import { contains } from './plane.ts'
import type { Position, World } from './walk.ts'

/** Storey and room or outbuilding where someone stands, or null outside. */
export function placeName({ house }: World, at: Position): string | null {
  if (!house) return null
  const local = worldToHouse(house.lage, [at.x, at.y])
  const height = at.feet - house.lage.ok_eg_nn
  const storey = house.geschosse.findLast((g) => height > g.hoehe_ok - 0.3 && contains(g.umriss, local))
  if (!storey) return house.aussen.nebengebaeude.find((b) => Math.abs(height - b.hoehe_ok) < 0.3 && contains(b.umriss, local))?.name ?? null
  const room = storey.raeume.find((r) => contains(r.umriss, local))
  return room ? `${storey.name}, ${room.name}` : storey.name
}
