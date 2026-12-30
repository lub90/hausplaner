import { splitBy, type LayeredPiece, type Piece } from './area.ts'
import { isPassage, wallFace, type WallShape } from './house.ts'
import { along, strip, type Vec2 } from './plane.ts'
import type { Storey } from './schema.ts'

// Cuts surfaces where walls stand on or against them. A surface that runs on through a wall would belong to two rooms,
// and the light of one would show in the other.

export type { Piece }

/** The wall as built, seen from above. */
export const footprint = ({ wall, length, before, after }: WallShape): Vec2[] =>
  strip(along(wall.von, wall.bis, -before / length), along(wall.von, wall.bis, 1 + after / length), wall.staerke)

/** A floor or ceiling, cut at the walls. Doorways become pieces of their own, and so does what lies in each of the zones. */
export function lidPieces(outline: Vec2[], holes: Vec2[][], walls: WallShape[], zones: Vec2[][] = []): LayeredPiece[] {
  const doors = walls.flatMap(({ wall, length, openings }) =>
    openings.filter(isPassage).map((o) => strip(along(wall.von, wall.bis, o.abstand / length), along(wall.von, wall.bis, (o.abstand + o.breite) / length), wall.staerke)),
  )
  return splitBy(outline, holes, doors, walls.map(footprint), ...zones.map((zone) => [zone]))
}

/** The floor of a storey, each piece with the id of its material: that of the room, else that of the storey. */
export function floorPieces(storey: Storey, outline: Vec2[], holes: Vec2[][], walls: WallShape[]): (Piece & { material: string | undefined })[] {
  const rooms = storey.raeume.filter((r) => r.boden !== undefined)
  return lidPieces(outline, holes, walls, rooms.map((r) => r.umriss)).map(({ layer, ...piece }) => ({ ...piece, material: rooms[layer - 3]?.boden ?? storey.boden }))
}

/** Distance from a face at which another wall counts as touching it. */
const TOUCH = 0.005

/** One face of a wall as [along, up], cut where others stand against it. `side` 1: on the right, seen from `von` to `bis`. */
export function facePieces(shape: WallShape, side: 1 | -1, walls: WallShape[]): Piece[] {
  const { wall, length } = shape
  const u: Vec2 = [(wall.bis[0] - wall.von[0]) / length, (wall.bis[1] - wall.von[1]) / length]
  const line = side * (wall.staerke / 2 + TOUCH)
  const cuts = walls.flatMap((other): Vec2[][] => {
    if (other === shape) return []
    const corners = footprint(other).map(([x, y]): Vec2 => {
      const [dx, dy] = [x - wall.von[0], y - wall.von[1]]
      return [dx * u[0] + dy * u[1], dx * u[1] - dy * u[0]]
    })
    const hits = corners.flatMap((a, i) => {
      const b = corners[(i + 1) % corners.length]!
      return a[1] < line === b[1] < line ? [] : [a[0] + ((b[0] - a[0]) * (line - a[1])) / (b[1] - a[1])]
    })
    if (!hits.length) return []
    const [from, to] = [Math.min(...hits), Math.max(...hits)]
    return [[[from, -1], [to, -1], [to, 1000], [from, 1000]]]
  })
  const { outline, holes } = wallFace(shape)
  return splitBy(outline, holes, cuts)
}
