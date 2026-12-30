import * as THREE from 'three'
import type { Vec3 } from '../kern/plane.ts'

// Splits a scene into flat surfaces with a grid of measuring points each, and gives them a place in one light map.
// Coordinates of three.js: x east, y up, z south.

export interface Chart {
  origin: Vec3
  /** Unit vectors along columns and rows. */
  u: Vec3
  v: Vec3
  normal: Vec3
  /** Size in metres; the outer points lie on the edges. */
  width: number
  height: number
  columns: number
  rows: number
  /** Number of the first point. */
  first: number
  /** Corner in the light map, without the rim. */
  x: number
  y: number
  /** Share of light reflected, red, green, blue. */
  albedo: Vec3
}

/** Only plain data, so that it can be sent to a worker. */
export interface Charts {
  charts: Chart[]
  texels: number
  /** Three corners for each triangle. */
  triangles: Float32Array
  /** Chart of each triangle, or one of the values below. */
  owner: Int32Array
  /** Share of light reflected by the things in the open, for the owners OPEN, OPEN - 1 and so on. */
  open: Vec3[]
  /** Corner of their common place in the light map, 2 × 2 points without the rim. */
  openAt: { x: number; y: number }
  /** Whether the last chart is the ground. */
  soil: boolean
  points: Float32Array
  normals: Float32Array
  /** Whether the point lies on the surface, not in a notch or beside it. */
  covered: Uint8Array
  /** Size of the light map. */
  width: number
  height: number
}
export const GLASS = -1
/** This and below: things in the open without points of their own, see `open`. */
export const OPEN = -2

/** Ground as heights on a grid, in model coordinates (y north). */
export interface Soil {
  minX: number
  minY: number
  step: number
  columns: number
  rows: number
  height(p: [number, number]): number
  /** Whether there is no ground at this place, because something is dug in. */
  dug?(p: [number, number], height: number): boolean
  albedo: Vec3
}

/** Distance of the measuring points from the surface, and of the outer ones from its edges. */
const OFF = 0.002
const INSET = 0.01

export interface MapKind {
  /** Attribute that gets the places in the map. */
  uv: 'uv1' | 'uv2'
  width: number
  /** Points at most; more lead to a coarser grid. */
  most: number
  /** Leaves out neighbours and things in the open: they share the place `openAt`. */
  ownOnly: boolean
}
/** Points in the house and its neighbours; an ordinary house has fewer than 100,000. */
const LIGHT: MapKind = { uv: 'uv1', width: 1024, most: 300_000, ownOnly: false }
/** How far the ground reaches down at its edge. */
const DEEP = 100
/** The ground lies this much lower here: exactly level with a point of a wall, rays would hit or miss it by chance. */
const LOWER = 0.001

const array = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z]

/** Whether a mesh takes part: things of unknown size and marks do not. */
const counts = (mesh: THREE.Mesh) => mesh.userData.unlit !== true

const reflected = (material: THREE.MeshStandardMaterial): Vec3 => {
  const { r, g, b } = (material.userData.reflects as THREE.Color | undefined) ?? material.color
  return [r, g, b]
}

/** `size`: distance of the points; a mesh may ask for another one with `userData.texel`. */
export function chartsOf(group: THREE.Object3D, size: number, soil?: Soil, { uv: attribute, width: mapWidth, most, ownOnly }: MapKind = LIGHT): Charts {
  const charts: Chart[] = []
  const triangles: number[] = []
  const owner: number[] = []
  const members: number[][] = []
  /** Distance of the points wanted for each chart. */
  const texels: number[] = []
  const uvs: { mesh: THREE.Mesh; chart: Int32Array; spots: Float32Array }[] = []

  const open: Vec3[] = []
  const inTheOpen: THREE.Mesh[] = []

  group.traverse((part) => {
    if (!(part instanceof THREE.Mesh) || !counts(part)) return
    if (ownOnly && (part.userData.open === true || part.userData.texel !== undefined)) return void inTheOpen.push(part)
    if (part.userData.open === true) {
      inTheOpen.push(part)
      const blocks = part.userData.blocks as THREE.BufferGeometry | false
      if (!blocks) return
      const colour = reflected(part.material as THREE.MeshStandardMaterial)
      const known = open.findIndex((c) => c.every((v, i) => v === colour[i]))
      const kind = known < 0 ? open.push(colour) - 1 : known
      const position = blocks.getAttribute('position')
      const index = blocks.getIndex()
      const count = index?.count ?? position.count
      const corner = new THREE.Vector3()
      for (let i = 0; i < count; i++) triangles.push(...corner.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(part.matrixWorld))
      for (let i = 0; i < count / 3; i++) owner.push(OPEN - kind)
      return
    }
    const geometry: THREE.BufferGeometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry
    const materials: THREE.MeshStandardMaterial[] = [part.material].flat()
    const position = geometry.getAttribute('position')
    const corners = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(part.matrixWorld))
    const ranges = geometry.groups.length && Array.isArray(part.material) ? geometry.groups : [{ start: 0, count: position.count, materialIndex: 0 }]
    const patches = new Map<string, { faces: number[]; normal: THREE.Vector3; material: THREE.MeshStandardMaterial }>()
    for (const { start, count, materialIndex } of ranges) {
      const material = materials[materialIndex ?? 0]!
      for (let i = start; i < start + count; i += 3) {
        const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!]
        const normal = b.clone().sub(a).cross(c.clone().sub(a))
        if (normal.length() < 1e-9) continue
        normal.normalize()
        if (material.transparent) {
          triangles.push(...a, ...b, ...c)
          owner.push(GLASS)
          continue
        }
        const key = [materialIndex, ...array(normal).map((v) => Math.round(v * 1000)), Math.round(normal.dot(a) * 1000)].join()
        const patch = patches.get(key) ?? { faces: [], normal, material }
        patch.faces.push(i)
        patches.set(key, patch)
      }
    }
    if (!patches.size) return
    const chartOf = new Int32Array(position.count).fill(-1)
    const spots = new Float32Array(position.count * 2)
    for (const { faces, normal, material } of patches.values()) {
      const first = corners[faces[0]!]!
      const side = Math.abs(normal.y) < 0.99 ? new THREE.Vector3(0, 1, 0).cross(normal) : longestSide(faces, corners)
      const u = side.addScaledVector(normal, -side.dot(normal)).normalize()
      const v = normal.clone().cross(u)
      const flat = faces.flatMap((i) => [i, i + 1, i + 2]).map((i) => {
        const p = corners[i]!.clone().sub(first)
        return { i, a: p.dot(u), b: p.dot(v) }
      })
      const [minA, minB] = [Math.min(...flat.map((p) => p.a)), Math.min(...flat.map((p) => p.b))]
      const [width, height] = [Math.max(...flat.map((p) => p.a)) - minA, Math.max(...flat.map((p) => p.b)) - minB]
      const texel = (part.userData.texel as number | undefined) ?? size
      const index = charts.push({
        origin: array(first.clone().addScaledVector(u, minA).addScaledVector(v, minB)), u: array(u), v: array(v), normal: array(normal), width, height,
        columns: 0, rows: 0, first: 0, x: 0, y: 0, albedo: reflected(material),
      }) - 1
      texels.push(texel)
      members.push(flat.flatMap((p) => [p.a - minA, p.b - minB]))
      for (const { i, a, b: across } of flat) {
        chartOf[i] = index
        spots.set([a - minA, across - minB], i * 2)
      }
      for (const i of faces) {
        triangles.push(...corners[i]!, ...corners[i + 1]!, ...corners[i + 2]!)
        owner.push(index)
      }
    }
    if (geometry !== part.geometry) {
      part.geometry.dispose()
      part.geometry = geometry
    }
    uvs.push({ mesh: part, chart: chartOf, spots })
  })

  const ground = soil ? groundChart(soil) : null
  if (ground) {
    const index = charts.push(ground.chart) - 1
    members.push([])
    for (const value of ground.triangles) triangles.push(value)
    for (let i = 0; i < ground.triangles.length / 9; i++) owner.push(index)
  }

  // Very large or very many surfaces get coarser grids, so that memory and time stay within bounds.
  for (let coarse = 1; ; coarse *= 1.5) {
    let count = 0
    texels.forEach((texel, i) => {
      const chart = charts[i]!
      const points = (length: number) => Math.min(mapWidth - 2, Math.max(2, Math.ceil(length / (texel * coarse) - 1e-3) + 1))
      Object.assign(chart, { columns: points(chart.width), rows: points(chart.height) })
      count += chart.columns * chart.rows
    })
    if (count <= Math.max(most, texels.length * 4)) break
  }
  let total = 0
  for (const chart of charts) {
    chart.first = total
    total += chart.columns * chart.rows
  }
  const openAt = { columns: 2, rows: 2, x: 0, y: 0 }
  const height = pack([...charts, openAt], mapWidth)
  const [points, normals, covered] = [new Float32Array(total * 3), new Float32Array(total * 3), new Uint8Array(total)]
  charts.forEach((chart, index) => {
    const soilChart = ground !== null && index === charts.length - 1
    for (let row = 0; row < chart.rows; row++) {
      for (let column = 0; column < chart.columns; column++) {
        const at = chart.first + row * chart.columns + column
        if (soilChart) {
          points.set(ground.point(column, row), at * 3)
          normals.set(ground.normal(column, row), at * 3)
          covered[at] = ground.there(column, row) ? 1 : 0
          continue
        }
        const [a, b] = [spot(column, chart.columns, chart.width), spot(row, chart.rows, chart.height)]
        points.set(chart.origin.map((o, i) => o + chart.u[i]! * a + chart.v[i]! * b + chart.normal[i]! * OFF), at * 3)
        normals.set(chart.normal, at * 3)
      }
    }
    if (!soilChart) cover(chart, members[index]!, covered)
  })
  for (const { mesh, chart, spots } of uvs) {
    const uv = new Float32Array(chart.length * 2)
    chart.forEach((index, i) => {
      if (index < 0) return
      const c = charts[index]!
      uv[i * 2] = (c.x + 0.5 + (spots[i * 2]! / c.width) * (c.columns - 1)) / mapWidth
      uv[i * 2 + 1] = (c.y + 0.5 + (spots[i * 2 + 1]! / c.height) * (c.rows - 1)) / height
    })
    mesh.geometry.setAttribute(attribute, new THREE.BufferAttribute(uv, 2))
  }
  for (const { geometry } of inTheOpen) {
    const place = [(openAt.x + 1) / mapWidth, (openAt.y + 1) / height]
    geometry.setAttribute(attribute, new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2).map((_, i) => place[i % 2]!), 2))
  }
  return { charts, open, openAt: { x: openAt.x, y: openAt.y }, texels: total, triangles: new Float32Array(triangles), owner: new Int32Array(owner), soil: ground !== null, points, normals, covered, width: mapWidth, height }
}

/** Places of a ground mesh in the light map, by position; the ground is the last chart. */
export function groundUv({ charts, width, height }: Charts, geometry: THREE.BufferGeometry) {
  const c = charts.at(-1)!
  const position = geometry.getAttribute('position')
  const uv = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    const share = (value: number, size: number) => Math.min(1, Math.max(0, value / size))
    uv[i * 2] = (c.x + 0.5 + share(position.getX(i) - c.origin[0], c.width) * (c.columns - 1)) / width
    uv[i * 2 + 1] = (c.y + 0.5 + share(c.origin[2] - position.getZ(i), c.height) * (c.rows - 1)) / height
  }
  geometry.setAttribute('uv1', new THREE.BufferAttribute(uv, 2))
}

const spot = (i: number, count: number, size: number) => {
  const inset = Math.min(INSET, size / 4)
  return Math.min(size - inset, Math.max(inset, (i / (count - 1)) * size))
}

/** Along the edge of the patch; the diagonals between its triangles would turn the grid. */
function longestSide(faces: number[], corners: THREE.Vector3[]) {
  const name = (p: THREE.Vector3) => array(p).map((v) => Math.round(v * 1000)).join()
  const sides = faces.flatMap((i) => ([[i, i + 1], [i + 1, i + 2], [i + 2, i]] as const).map(([p, q]) => [corners[p]!, corners[q]!] as const))
  const known = new Set(sides.map(([p, q]) => `${name(p)} ${name(q)}`))
  let best = new THREE.Vector3()
  for (const [p, q] of sides) {
    if (known.has(`${name(q)} ${name(p)}`)) continue
    const side = q.clone().sub(p)
    if (side.lengthSq() > best.lengthSq()) best = side
  }
  return best.lengthSq() > 0 ? best : new THREE.Vector3(1, 0, 0)
}

/** Marks the points of a chart that lie in one of its triangles. */
function cover({ first, columns, rows, width, height }: Chart, flat: number[], covered: Uint8Array) {
  const range = (values: number[], count: number, size: number) =>
    [Math.max(0, Math.floor((Math.min(...values) / size) * (count - 1)) - 1), Math.min(count - 1, Math.ceil((Math.max(...values) / size) * (count - 1)) + 1)] as const
  for (let i = 0; i < flat.length; i += 6) {
    const [ax, ay, bx, by, cx, cy] = flat.slice(i, i + 6) as [number, number, number, number, number, number]
    const [left, right] = range([ax, bx, cx], columns, width)
    const [low, high] = range([ay, by, cy], rows, height)
    for (let row = low; row <= high; row++) {
      for (let column = left; column <= right; column++) {
        const [a, b] = [spot(column, columns, width), spot(row, rows, height)]
        const x = (bx - ax) * (b - ay) - (by - ay) * (a - ax)
        const y = (cx - bx) * (b - by) - (cy - by) * (a - bx)
        const z = (ax - cx) * (b - cy) - (ay - cy) * (a - cx)
        if ((x >= -1e-6 && y >= -1e-6 && z >= -1e-6) || (x <= 1e-6 && y <= 1e-6 && z <= 1e-6)) covered[first + row * columns + column] = 1
      }
    }
  }
}

function groundChart({ minX, minY, step, columns, rows, height, dug, albedo }: Soil) {
  const at = (column: number, row: number): Vec3 => {
    const [x, y] = [minX + column * step, minY + row * step]
    return [x, height([x, y]) - LOWER, -y]
  }
  const triangles: number[] = []
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < columns - 1; column++) {
      const [a, b, c, d] = [at(column, row), at(column + 1, row), at(column + 1, row + 1), at(column, row + 1)]
      triangles.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  }
  // Sides that reach far down: from a cellar no light may come in under the edge of the ground.
  const rim = [
    ...Array.from({ length: columns - 1 }, (_, i) => [i, 0]), ...Array.from({ length: rows - 1 }, (_, i) => [columns - 1, i]),
    ...Array.from({ length: columns - 1 }, (_, i) => [columns - 1 - i, rows - 1]), ...Array.from({ length: rows }, (_, i) => [0, rows - 1 - i]),
  ].map(([column, row]) => at(column!, row!))
  // And a bottom, or steep rays would leave there and find the bright ground far away.
  const heights = rim.map((p) => p[1])
  const bottom = Math.min(...heights) - DEEP
  const [left, right, back, front] = [minX, minX + (columns - 1) * step, -(minY + (rows - 1) * step), -minY]
  for (let i = 1; i < rim.length; i++) {
    const [p, q] = [rim[i - 1]!, rim[i]!]
    const [low, next]: Vec3[] = [[p[0], bottom, p[2]], [q[0], bottom, q[2]]]
    triangles.push(...low!, ...next!, ...q, ...low!, ...q, ...p)
  }
  triangles.push(left, bottom, back, right, bottom, back, right, bottom, front, left, bottom, back, right, bottom, front, left, bottom, front)
  const clamp = (v: number, n: number) => Math.min(n - 1, Math.max(0, v))
  const normal = (column: number, row: number): Vec3 => {
    const [w, e] = [at(clamp(column - 1, columns), row), at(clamp(column + 1, columns), row)]
    const [s, n] = [at(column, clamp(row - 1, rows)), at(column, clamp(row + 1, rows))]
    const east = new THREE.Vector3(...e).sub(new THREE.Vector3(...w))
    return array(east.cross(new THREE.Vector3(...n).sub(new THREE.Vector3(...s))).normalize())
  }
  const chart: Chart = {
    origin: [minX, 0, -minY], u: [1, 0, 0], v: [0, 0, -1], normal: [0, 1, 0], width: (columns - 1) * step, height: (rows - 1) * step,
    columns, rows, first: 0, x: 0, y: 0, albedo,
  }
  const point = (column: number, row: number): Vec3 => {
    const [x, y, z] = at(column, row)
    return [x, y + OFF * 5, z]
  }
  const there = (column: number, row: number) => {
    const [x, y, z] = at(column, row)
    return !dug?.([x, -z], y)
  }
  return { chart, triangles, point, normal, there }
}

/** Rows of charts, highest first, each with a rim of one point all around. Returns the height needed. */
function pack(charts: Pick<Chart, 'columns' | 'rows' | 'x' | 'y'>[], width: number): number {
  let [x, y, line] = [0, 0, 0]
  for (const chart of [...charts].sort((a, b) => b.rows - a.rows)) {
    if (x + chart.columns + 2 > width) [x, y, line] = [0, y + line, 0]
    Object.assign(chart, { x: x + 1, y: y + 1 })
    x += chart.columns + 2
    line = Math.max(line, chart.rows + 2)
  }
  return Math.max(1, y + line)
}
