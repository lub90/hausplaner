import * as THREE from 'three'
import { heightLines } from '../kern/heights.ts'
import { houseToWorld, landings, platforms, railings, slabs, stairRuns, wallFace, wallShapes } from '../kern/house.ts'
import { along, bounds, contains, distance, middle, signedArea, type Vec2, type Vec3 } from '../kern/plane.ts'
import { dormers, mainUnderside, roofFaces, roofUnderside } from '../kern/roof.ts'
import type { House, Surroundings } from '../kern/schema.ts'
import type { World } from '../kern/walk.ts'
import { Looks, type Dressed } from './looks.ts'
import { dressedNeighbour, fences, sky, trees } from './surroundings.ts'
import { texts } from './texts.ts'

// Model: x east, y north, z up. three.js: x east, y up, z south.
export const toView = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)

const GRID = 0.5
const MAX_CELLS = 400
const MARGIN = 12
const EDGE_STEP = 0.5

const plain = (color: number, options: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...options })

const materials = {
  wall: plain(0xf1eee6),
  slab: plain(0xe4e1da),
  floor: plain(0xb48a5e, { roughness: 0.7 }),
  plinth: plain(0x9b9a96),
  roof: plain(0x3f4347, { flatShading: true }),
  frame: plain(0x4a4f55),
  glass: plain(0xa9c9dc, { transparent: true, opacity: 0.25, roughness: 0.1, depthWrite: false }),
  terrace: plain(0xb9b2a6),
  curb: plain(0x9b9a96, { side: THREE.DoubleSide }),
  stair: plain(0xa57c52),
  neighbour: plain(0xcfcac2),
  unknown: plain(0xcfcac2, { transparent: true, opacity: 0.45 }),
  post: plain(0xc62828),
}
const shared = new Set<THREE.Material>(Object.values(materials))

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], shadow = true) {
  const result = new THREE.Mesh(geometry, material)
  result.castShadow = shadow && ![material].flat().some((m) => m.transparent)
  result.receiveShadow = true
  return result
}

const shape = (outline: Vec2[], holes: Vec2[][] = []) => {
  const result = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
  result.holes.push(...holes.map((hole) => new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y)))))
  return result
}

/** Upright block over an outline. */
function block(outline: Vec2[], bottom: number, top: number, material: THREE.Material, holes: Vec2[][] = [], side = material) {
  const geometry = new THREE.ExtrudeGeometry(shape(outline, holes), { depth: top - bottom, bevelEnabled: false })
  const result = mesh(geometry.rotateX(-Math.PI / 2), side === material ? material : [material, side])
  result.position.y = bottom
  return result
}

const outlinePoints = (outline: Vec2[]): Vec2[] =>
  outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!
    const parts = Math.max(1, Math.ceil(distance(a, b) / EDGE_STEP))
    return Array.from({ length: parts }, (_, k) => along(a, b, k / parts))
  })

/** The grid the ground is drawn on. Areas use the same one, so they lie exactly on it. */
function terrainGrid(world: World) {
  const box = bounds([
    ...world.plot.gelaende_hoehenpunkte,
    ...world.plot.grundstueck.grenze,
    ...world.neighbours.flatMap((n) => n.outline),
  ])
  const [width, depth] = [box.maxX - box.minX + 2 * MARGIN, box.maxY - box.minY + 2 * MARGIN]
  // Large areas get a coarser grid.
  const cell = Math.max(GRID, width / MAX_CELLS, depth / MAX_CELLS)
  return { x: box.minX - MARGIN, y: box.minY - MARGIN, cell, columns: Math.ceil(width / cell), rows: Math.ceil(depth / cell) }
}

/** All ground, or only an area of it. */
function terrainMesh(world: World, { material, size }: Dressed, area?: { umriss: Vec2[]; drehung: number }) {
  const grid = terrainGrid(world)
  const part = area && bounds(area.umriss)
  const within = (value: number, most: number) => Math.min(most, Math.max(0, value))
  const { cell } = grid
  const left = part ? within(Math.floor((part.minX - grid.x) / cell), grid.columns) : 0
  const low = part ? within(Math.floor((part.minY - grid.y) / cell), grid.rows) : 0
  const columns = (part ? within(Math.ceil((part.maxX - grid.x) / cell), grid.columns) : grid.columns) - left
  const rows = (part ? within(Math.ceil((part.maxY - grid.y) / cell), grid.rows) : grid.rows) - low
  const turn = ((area?.drehung ?? 0) * Math.PI) / 180
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const uv: number[] = []
  const positions: number[] = []
  const index: number[] = []
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const x = grid.x + (left + column) * cell
      const y = grid.y + (low + row) * cell
      uv.push((x * c + y * s) / size[0], (y * c - x * s) / size[1])
      positions.push(x, world.terrain([x, y]), -y)
      if (row < rows && column < columns) {
        const a = row * (columns + 1) + column
        const b = a + columns + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return mesh(geometry, groundMaterial(material, world.pits, area?.umriss), false)
}

/** Two sizes of the same image, mixed in patches, hide that it repeats. */
const NO_REPEAT = `#ifdef USE_MAP
  vec2 cell = floor(vGround.xy * 0.4), within = fract(vGround.xy * 0.4);
  within = within * within * (3.0 - 2.0 * within);
  vec4 corner = fract(sin(vec4(dot(cell, vec2(12.99, 78.23)), dot(cell + vec2(1, 0), vec2(12.99, 78.23)),
    dot(cell + vec2(0, 1), vec2(12.99, 78.23)), dot(cell + vec2(1, 1), vec2(12.99, 78.23)))) * 4375.85);
  float patches = mix(mix(corner.x, corner.y, within.x), mix(corner.z, corner.w, within.x), within.y);
  diffuseColor *= mix(texture2D(map, vMapUv), texture2D(map, vMapUv.yx * 0.63 + 0.37), smoothstep(0.35, 0.65, patches));
  diffuseColor.rgb *= 0.9 + 0.2 * patches;
#endif`

/** Leaves out the ground inside the pits and outside the area, exactly along their outlines. */
function groundMaterial(material: THREE.MeshStandardMaterial, pits: World['pits'], area?: Vec2[]) {
  const number = (value: number) => {
    const text = value.toFixed(5)
    return value < 0 ? `(${text})` : text
  }
  const inside = (outline: Vec2[]) => {
    const edges = outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!
        if (Math.abs(a[1] - b[1]) < 1e-6) return ''
        const slope = (b[0] - a[0]) / (b[1] - a[1])
        return `if ((${number(a[1])} > p.y) != (${number(b[1])} > p.y) && p.x < ${number(slope)} * (p.y - ${number(a[1])}) + ${number(a[0])}) inside = !inside;`
      })
      return `bool inside = false; ${edges.join('\n')}`
  }
  const tests = [
    ...pits.map(({ outline, below }) => `{ ${inside(outline)} if (inside && p.z > ${number(below)}) discard; }`),
    ...(area ? [`{ ${inside(area)} if (!inside) discard; }`] : []),
  ].join('\n')
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec3(position.x, -position.z, position.y);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('void main() {', `void main() {\nvec3 p = vGround;\n${tests}`)
    if (!area) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', NO_REPEAT)
  }
  material.customProgramCacheKey = () => `${area ? 'area' : 'ground'} ${tests}`
  return material
}

function boundary(world: World) {
  const group = new THREE.Group()
  const border = world.plot.grundstueck.grenze
  const points = outlinePoints(border).map((p) => toView([...p, world.terrain(p) + 0.06]))
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xc62828 })))
  for (const corner of border) {
    const post = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8), materials.post)
    post.position.copy(toView([...corner, world.terrain(corner) + 0.4]))
    group.add(post)
  }
  return group
}

function label(text: string, height = 0.6): THREE.Sprite {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = '600 44px system-ui, sans-serif'
  context.font = font
  canvas.width = Math.ceil(context.measureText(text).width) + 40
  canvas.height = 72
  context.font = font
  context.fillStyle = 'rgb(20 24 28 / 0.8)'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#f4f4f1'
  context.textBaseline = 'middle'
  context.fillText(text, 20, canvas.height / 2)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map }))
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1)
  return sprite
}

function ground(world: World, surroundings: Surroundings | null, looks: Looks) {
  const group = new THREE.Group()
  group.add(terrainMesh(world, looks.dress(surroundings?.boden ?? {}, 0x7d9a58)))
  surroundings?.flaechen.forEach((area, i) => {
    const look = looks.dress(area, 0x9a958c)
    // Same height as the ground: later ones win.
    Object.assign(look.material, { polygonOffset: true, polygonOffsetFactor: -(i + 1), polygonOffsetUnits: -4 * (i + 1) })
    group.add(terrainMesh(world, look, area))
  })
  return group
}

function neighbours(world: World, surroundings: Surroundings | null, looks: Looks) {
  const group = new THREE.Group()
  for (const n of world.neighbours) {
    const unknown = n.certainty === 'unknown'
    const look = unknown ? undefined : surroundings?.gebaeude.find((b) => b.name === n.name)
    if (look) group.add(dressedNeighbour(n, look, looks))
    else group.add(block(n.outline, n.base - 0.3, n.top, unknown ? materials.unknown : materials.neighbour))
    const note = { known: '', estimated: ` (${texts.estimated})`, unknown: ` (${texts.unknown})` }[n.certainty]
    const sprite = label(n.name + note)
    // Above the front edge: over the middle the building itself would hide it.
    sprite.position.copy(toView([...n.front, n.top + 0.5]))
    group.add(sprite)
  }
  return group
}

/** Group whose x runs along the line, y up and z across it. */
function alongLine(from: Vec2, to: Vec2, height: number) {
  const group = new THREE.Group()
  group.position.copy(toView([...from, height]))
  group.rotation.y = Math.atan2(to[1] - from[1], to[0] - from[0])
  return group
}

function walls(house: House) {
  const group = new THREE.Group()
  for (const part of wallShapes(house)) {
    const { wall, storey, openings } = part
    const line = alongLine(wall.von, wall.bis, storey.hoehe_ok)
    const { outline, holes } = wallFace(part)
    const geometry = new THREE.ExtrudeGeometry(shape(outline, holes), { depth: wall.staerke, bevelEnabled: false })
    line.add(mesh(geometry.translate(0, 0, -wall.staerke / 2), materials.wall))

    for (const o of openings) {
      if (o.art === 'durchgang') continue
      const bar = 0.04
      const add = (x: number, y: number, width: number, height: number, depth: number, material: THREE.Material) => {
        const piece = mesh(new THREE.BoxGeometry(width, height, depth), material)
        piece.position.set(o.abstand + x, o.bruestung + y, 0)
        line.add(piece)
      }
      const depth = Math.min(0.08, wall.staerke)
      add(bar / 2, o.hoehe / 2, bar, o.hoehe, depth, materials.frame)
      add(o.breite - bar / 2, o.hoehe / 2, bar, o.hoehe, depth, materials.frame)
      add(o.breite / 2, o.hoehe - bar / 2, o.breite, bar, depth, materials.frame)
      if (o.art === 'fenster') {
        add(o.breite / 2, bar / 2, o.breite, bar, depth, materials.frame)
        add(o.breite / 2, o.hoehe / 2, o.breite - 2 * bar, o.hoehe - 2 * bar, 0.02, materials.glass)
      }
    }
    group.add(line)
  }
  return group
}

function stairs(house: House) {
  const group = new THREE.Group()
  for (const stair of stairRuns(house)) {
    const line = alongLine(stair.von, stair.bis, stair.bottom)
    const rise = (stair.top - stair.bottom) / stair.steps
    const tread = distance(stair.von, stair.bis) / stair.steps
    const material = stair.outside ? materials.terrace : materials.stair
    for (let i = 0; i < stair.steps; i++) {
      // Outside stairs are solid, inside ones are open underneath.
      const height = stair.outside ? rise * (i + 1) + 0.3 : Math.min(rise * (i + 1), rise + 0.12)
      const step = mesh(new THREE.BoxGeometry(tread, height, stair.width), material)
      step.position.set(tread * (i + 0.5), rise * (i + 1) - height / 2, 0)
      line.add(step)
    }
    group.add(line)
  }
  for (const { outline, height } of landings(house)) group.add(block(outline, height - 0.2, height, materials.stair))
  return group
}

/** Sloping plate over an outline, with straight sides along the edge and around holes. */
function plate(outline: Vec2[], holes: Vec2[][], under: (p: Vec2) => number, thickness: number) {
  const vector = ([x, y]: Vec2) => new THREE.Vector2(x, y)
  const rings = [outline, ...holes]
  const points = rings.flat()
  const lower = points.map((p) => toView([...p, under(p)]))
  const upper = points.map((p) => toView([...p, under(p) + thickness]))
  const bottom: THREE.Vector3[] = []
  const rest: THREE.Vector3[] = []
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outline.map(vector), holes.map((h) => h.map(vector))) as [number, number, number][]) {
    const turns = signedArea([points[i]!, points[j]!, points[k]!]) > 0
    const [q, r] = turns ? [j, k] : [k, j]
    rest.push(upper[i]!, upper[q]!, upper[r]!)
    bottom.push(lower[i]!, lower[r]!, lower[q]!)
  }
  let first = 0
  rings.forEach((ring, index) => {
    // Sides look away from the plate: outwards at the edge, inwards at holes.
    const forward = signedArea(ring) > 0 === (index === 0)
    ring.forEach((_, i) => {
      const next = (i + 1) % ring.length
      const [p, q] = (forward ? [i, next] : [next, i]).map((n) => first + n) as [number, number]
      rest.push(lower[p]!, lower[q]!, upper[q]!, lower[p]!, upper[q]!, upper[p]!)
    })
    first += ring.length
  })
  return [[bottom, materials.wall], [rest, materials.roof]].map(([triangles, material]) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(triangles as THREE.Vector3[])
    geometry.computeVertexNormals()
    return mesh(geometry, material as THREE.Material)
  })
}

function roof(house: House) {
  const group = new THREE.Group()
  const under = mainUnderside(house)
  if (!house.dach || !under) return group
  const { dicke, form, neigung } = house.dach
  const thickness = dicke / Math.cos((form === 'flachdach' ? 0 : neigung) * (Math.PI / 180))
  const raised = dormers(house)
  for (const face of roofFaces(house)) {
    const outline = face.map(([x, y]): Vec2 => [x, y])
    const holes = raised.map((d) => d.outline).filter((hole) => contains(outline, along(hole[0]!, hole[2]!, 0.5)))
    group.add(...plate(outline, holes, under, thickness))
  }
  for (const d of raised) {
    const eave = 0.15
    const cover = [d.at(d.from - eave, d.front - eave), d.at(d.to + eave, d.front - eave), d.at(d.to + eave, d.back), d.at(d.from - eave, d.back)]
    group.add(...plate(cover, [], () => d.ceiling, dicke))
  }
  return group
}

const LINES = [
  { height: 1, color: 0xe06c00 },
  { height: 2, color: 0x1565c0 },
]

/** Where the clear height under the roof reaches 1 m and 2 m: on the floor and on the slope. */
function heightMarks(house: House) {
  const group = new THREE.Group()
  const { hoehe_ok: floor, umriss } = house.geschosse.at(-1)!
  const centre = middle(umriss)
  const under = roofUnderside(house)
  for (const { height, color } of LINES) {
    const material = new THREE.MeshBasicMaterial({ color })
    for (const [a, b] of heightLines(house, height)) {
      const length = distance(a, b)
      const mark = (z: number) => {
        const line = alongLine(a, b, z)
        const strip = mesh(new THREE.BoxGeometry(length + 0.04, 0.012, 0.04), material, false)
        strip.position.x = length / 2
        line.add(strip)
        group.add(line)
      }
      mark(floor + 0.004 + 0.002 * height)
      const half = along(a, b, 0.5)
      if (Math.abs(under!(half) - floor - height) < 0.01) mark(floor + height)
      // One label for each longer piece.
      if (length < 1) continue
      const sprite = label(texts.clearHeight(height), 0.13)
      // A little towards the middle of the house, or a wall on the line hides it.
      const aside: Vec2 = [((a[1] - b[1]) / length) * 0.25, ((b[0] - a[0]) / length) * 0.25]
      const [p, q] = [1, -1].map((side): Vec2 => [half[0] + side * aside[0], half[1] + side * aside[1]]) as [Vec2, Vec2]
      sprite.position.copy(toView([...(distance(p, centre) < distance(q, centre) ? p : q), floor + 0.14]))
      group.add(sprite)
    }
  }
  return group
}

function guards(house: House) {
  const group = new THREE.Group()
  const [HEIGHT, BAR, GAP] = [0.9, 0.02, 0.12]
  for (const rail of railings(house)) {
    const line = alongLine(rail.from, rail.to, rail.height)
    const length = distance(rail.from, rail.to)
    const bars = Math.min(200, Math.max(1, Math.ceil(length / GAP)))
    const add = (x: number, y: number, width: number, height: number, depth: number, material: THREE.Material) => {
      const piece = mesh(new THREE.BoxGeometry(width, height, depth), material)
      piece.position.set(x, y, 0)
      line.add(piece)
    }
    add(length / 2, HEIGHT, length, 0.04, 0.05, materials.stair)
    for (let i = 0; i <= bars; i++) add((length * i) / bars, HEIGHT / 2, BAR, HEIGHT, BAR, materials.frame)
    group.add(line)
  }
  return group
}

function outbuildings(house: House) {
  const group = new THREE.Group()
  for (const { umriss, hoehe_ok, hoehe, dachstaerke, stuetzen } of house.aussen.nebengebaeude) {
    const under = hoehe_ok + hoehe
    group.add(block(umriss, under, under + dachstaerke, materials.slab))
    for (const { ort, breite } of stuetzen) {
      const post = mesh(new THREE.BoxGeometry(breite, hoehe, breite), materials.stair)
      post.position.copy(toView([...ort, hoehe_ok + hoehe / 2]))
      group.add(post)
    }
  }
  return group
}

/** Closes the sides where the ground around a paved place is higher than its floor. */
function curb(world: World, { lage }: House, outline: Vec2[], floor: number) {
  const points = outlinePoints(outline)
  const ground = points.map((p) => world.terrain(houseToWorld(lage, p)) - lage.ok_eg_nn)
  const triangles = points.flatMap((a, i) => {
    const next = (i + 1) % points.length
    const [high, nextHigh] = [ground[i]!, ground[next]!].map((z) => Math.max(z, floor)) as [number, number]
    if (high === floor && nextHigh === floor) return []
    const b = points[next]!
    const [p, q, r, s] = [toView([...a, floor]), toView([...b, floor]), toView([...b, nextHigh]), toView([...a, high])]
    return [p, q, r, p, r, s]
  })
  const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
  geometry.computeVertexNormals()
  return mesh(geometry, materials.curb, false)
}

function houseGroup(world: World, house: House) {
  const group = new THREE.Group()
  const { lage } = house
  group.position.copy(toView([...lage.bezugspunkt, lage.ok_eg_nn]))
  group.rotation.y = (lage.drehung * Math.PI) / 180

  /** Lowest ground along an outline in world coordinates, as height in the house. */
  const lowestGround = (outline: Vec2[]) => Math.min(...outlinePoints(outline).map(world.terrain)) - lage.ok_eg_nn - 0.3

  const floors = slabs(house)
  floors.forEach((slab, i) => {
    group.add(block(slab.outline, slab.bottom, slab.top - 0.01, materials.slab, slab.holes))
    group.add(block(slab.outline, slab.top - 0.01, slab.top, materials.floor, slab.holes, materials.slab))
    if (i > 0) return
    const ground = lowestGround(world.pits[0]!.outline)
    if (ground < slab.bottom) group.add(block(slab.outline, ground, slab.bottom, materials.plinth))
  })
  platforms(house).forEach((terrace, i) => {
    const bottom = Math.min(lowestGround(world.pits[floors.length + i]!.outline), terrace.hoehe_ok - 0.2)
    group.add(block(terrace.umriss, bottom, terrace.hoehe_ok, materials.terrace), curb(world, house, terrace.umriss, terrace.hoehe_ok))
  })
  const heights = heightMarks(house)
  group.add(walls(house), stairs(house), guards(house), roof(house), outbuildings(house), heights)
  return { group, heights }
}

/** `distance` has to follow the viewer. */
export interface Drawing {
  group: THREE.Group
  distance: THREE.Group | null
  /** Lines of clear height; can be hidden. */
  heights: THREE.Group | null
}

export function buildScene(world: World, surroundings: Surroundings | null, looks: Looks): Drawing {
  const group = new THREE.Group()
  group.add(ground(world, surroundings, looks), boundary(world), neighbours(world, surroundings, looks))
  const distance = surroundings && sky(surroundings, looks)
  if (surroundings) group.add(fences(world, surroundings, looks), trees(world, surroundings))
  if (distance) group.add(distance)
  const house = world.house && houseGroup(world, world.house)
  if (house) group.add(house.group)
  return { group, distance, heights: house?.heights ?? null }
}

/** Frees the graphics memory of a scene that is no longer shown. */
export function disposeScene(group: THREE.Group) {
  group.traverse((part) => {
    if (part instanceof THREE.Mesh || part instanceof THREE.Line || part instanceof THREE.Sprite) {
      part.geometry.dispose()
      for (const material of [part.material].flat() as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (shared.has(material)) continue
        if (!material.map?.userData.kept) material.map?.dispose()
        material.dispose()
      }
    }
  })
}
