import { along, strip, type Vec2, type Vec3 } from './plane.ts'
import { FURNITURE, type Furniture } from './schema.ts'

export { FURNITURE }

const axis = ({ drehung }: Furniture): Vec2 => [Math.cos((drehung * Math.PI) / 180), Math.sin((drehung * Math.PI) / 180)]

/** The rectangle on the floor, larger by `more` on every side: front left, front right, back right, back left. */
export function furnitureOutline(f: Furniture, more = 0): Vec2[] {
  const [c, s] = axis(f)
  const half = Math.max(0.001, f.breite / 2 + more)
  const end = (side: 1 | -1): Vec2 => [f.ort[0] + side * half * c, f.ort[1] + side * half * s]
  return strip(end(-1), end(1), Math.max(0.002, f.tiefe + 2 * more))
}

export interface Box {
  /** x along the width, y towards the back, z above the floor; 0, 0 is the middle. */
  min: Vec3
  max: Vec3
}

/** Simple shapes inside the exact box of width, depth and height. */
export function furnitureBoxes({ art, breite, tiefe, hoehe, unterkante }: Furniture): Box[] {
  // In shares of the box, so that every size gives a sound shape.
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box => ({
    min: [(x0 - 0.5) * breite, (y0 - 0.5) * tiefe, unterkante + z0 * hoehe],
    max: [(x1 - 0.5) * breite, (y1 - 0.5) * tiefe, unterkante + z1 * hoehe],
  })
  /** A length in metres as share, at most `most`. */
  const share = (length: number, whole: number, most: number) => Math.min(most, length / whole)
  const legs = (thick: number, top: number) => {
    const [x, y] = [share(thick, breite, 0.25), share(thick, tiefe, 0.25)]
    return [[0, 0], [1 - x, 0], [1 - x, 1 - y], [0, 1 - y]].map(([a, b]) => box(a!, a! + x, b!, b! + y, 0, top))
  }
  switch (art) {
    case 'block':
      return [box(0, 1, 0, 1, 0, 1)]
    case 'tisch': {
      const top = 1 - share(0.04, hoehe, 0.3)
      return [box(0, 1, 0, 1, top, 1), ...legs(0.06, top)]
    }
    case 'stuhl': {
      const seat = share(0.46, hoehe, 0.55)
      const under = seat - share(0.04, hoehe, 0.1)
      return [box(0, 1, 0, 1, under, seat), ...legs(0.04, under), box(0, 1, 1 - share(0.04, tiefe, 0.2), 1, seat, 1)]
    }
    case 'sofa': {
      const [seat, arm, back] = [share(0.42, hoehe, 0.55), share(0.18, breite, 0.15), 1 - share(0.22, tiefe, 0.3)]
      return [box(arm, 1 - arm, 0, back, 0, seat), box(0, 1, back, 1, 0, 1), box(0, arm, 0, back, 0, 0.75), box(1 - arm, 1, 0, back, 0, 0.75)]
    }
    case 'bett': {
      const head = 1 - share(0.05, tiefe, 0.1)
      return [box(0, 1, 0, head, 0, share(0.5, hoehe, 0.6)), box(0, 1, head, 1, 0, 1)]
    }
    case 'regal': {
      const [side, back, board] = [share(0.02, breite, 0.1), 1 - share(0.01, tiefe, 0.1), share(0.02, hoehe, 0.05)]
      const gaps = Math.max(1, Math.min(12, Math.round(hoehe / 0.35)))
      const shelves = Array.from({ length: gaps + 1 }, (_, i) => (i * (1 - board)) / gaps)
      return [box(0, side, 0, 1, 0, 1), box(1 - side, 1, 0, 1, 0, 1), box(side, 1 - side, back, 1, 0, 1), ...shelves.map((z) => box(side, 1 - side, 0, back, z, z + board))]
    }
  }
}

/** Where someone needs room to walk through an opening: across the wall and `depth` on both sides. */
export const passageZone = (wall: { von: Vec2; bis: Vec2; staerke: number }, from: number, to: number, depth: number): Vec2[] => {
  const length = Math.hypot(wall.bis[0] - wall.von[0], wall.bis[1] - wall.von[1])
  return strip(along(wall.von, wall.bis, from / length), along(wall.von, wall.bis, to / length), wall.staerke + 2 * depth)
}
