import { along, bounds, contains, distance, type Vec2 } from './plane.ts'
import { slabs } from './house.ts'
import { dormers } from './roof.ts'
import type { House } from './schema.ts'

type Line = [Vec2, Vec2]

/** The parts of a line outside an outline. */
function outside([a, b]: Line, outline: Vec2[]): Line[] {
  const places = outline.flatMap((c, i) => {
    const d = outline[(i + 1) % outline.length]!
    const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]]
    const cross = rx * sy - ry * sx
    if (Math.abs(cross) < 1e-12) return []
    const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / cross
    const s = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / cross
    return t > 0 && t < 1 && s >= 0 && s <= 1 ? [t] : []
  })
  const all = [0, ...places.sort((x, y) => x - y), 1]
  return all.slice(1).flatMap((end, i): Line[] => {
    const start = all[i]!
    if (end - start < 1e-9 || contains(outline, along(a, b, (start + end) / 2))) return []
    return [[along(a, b, start), along(a, b, end)]]
  })
}

/** Where the clear height under the roof reaches `height`: lines on the floor of the top storey, also over stairs. */
export function heightLines(house: House, height: number): Line[] {
  const roof = house.dach
  const storey = roof && house.geschosse.find((g) => g.id === roof.geschoss)
  if (!roof || !storey || roof.form === 'flachdach') return []
  const box = bounds(storey.umriss)
  const inset = (height - roof.kniestock) / Math.tan((roof.neigung * Math.PI) / 180)
  const alongX = roof.firstrichtung === 'x'
  const [u0, u1, v0, v1] = alongX ? [box.minX, box.maxX, box.minY, box.maxY] : [box.minY, box.maxY, box.minX, box.maxX]
  if (inset <= 0 || inset >= (v1 - v0) / 2) return []
  const at = (u: number, v: number): Vec2 => (alongX ? [u, v] : [v, u])

  const lines: Line[] = []
  if (roof.form === 'walmdach') {
    const corners = [at(u0 + inset, v0 + inset), at(u1 - inset, v0 + inset), at(u1 - inset, v1 - inset), at(u0 + inset, v1 - inset)]
    corners.forEach((corner, i) => lines.push([corner, corners[(i + 1) % 4]!]))
  } else {
    for (const side of ['klein', 'gross'] as const) {
      const place = (u: number, v: number) => at(u, side === 'klein' ? v0 + v : v1 - v)
      const path = [place(u0, inset)]
      const raised = dormers(house)
        .filter((d) => roof.gauben.find((g) => g.id === d.id)!.seite === side)
        // Inside a dormer the line moves forward to its front wall.
        .filter((d) => d.ceiling - storey.hoehe_ok > height - 1e-6 && d.front + d.wall < inset)
        .sort((a, b) => a.from - b.from)
      for (const d of raised) {
        const [left, right, front] = [d.from + d.wall, d.to - d.wall, d.front + d.wall]
        path.push(place(left, inset), place(left, front), place(right, front), place(right, inset))
      }
      path.push(place(u1, inset))
      path.slice(1).forEach((end, i) => lines.push([path[i]!, end]))
    }
  }
  return lines.filter(([a, b]) => distance(a, b) > 1e-6)
}

/** The same lines where there is a floor. */
export function floorHeightLines(house: House, height: number): Line[] {
  const holes = slabs(house).find((s) => s.storey.id === house.dach?.geschoss)?.holes ?? []
  return holes.reduce((rest, hole) => rest.flatMap((line) => outside(line, hole)), heightLines(house, height)).filter(([a, b]) => distance(a, b) > 1e-6)
}
