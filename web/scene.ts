import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { splitBy } from '../kern/area.ts'
import { furnitureBoxes } from '../kern/furniture.ts'
import { heightLines } from '../kern/heights.ts'
import { houseToWorld, landings, platforms, railings, slabs, stairRuns, wallFace, wallShapes, type Slab, type WallShape } from '../kern/house.ts'
import { facePieces, floorPieces, footprint, lidPieces, type Piece } from '../kern/pieces.ts'
import { along, bounds, contains, distance, middle, signedArea, type Vec2, type Vec3 } from '../kern/plane.ts'
import { dormers, roofFaces, roofUnderside } from '../kern/roof.ts'
import type { House, Surroundings } from '../kern/schema.ts'
import type { World } from '../kern/walk.ts'
import type { Soil } from './charts.ts'
import { Looks, type Dressed } from './looks.ts'
import { finishes, type Finish } from './materials.ts'
import { dressedNeighbour, fences, pictures, trees } from './surroundings.ts'
import { texts } from './texts.ts'

// Model: x east, y north, z up. three.js: x east, y up, z south.
export const toView = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)

const GRID = 0.5
const MAX_CELLS = 400
const MARGIN = 12
const EDGE_STEP = 0.5
const SOIL_CELLS = 99

const plain = (color: number, options: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...options })

const materials = {
  wall: plain(0xf1eee6),
  slab: plain(0xe4e1da),
  floor: plain(0xb48a5e, { roughness: 0.7 }),
  plinth: plain(0x9b9a96),
  roof: plain(0x3f4347, { flatShading: true }),
  frame: plain(0x4a4f55),
  // Only a trace of it: how much light it holds back is part of the calculation.
  glass: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08, depthWrite: false }),
  terrace: plain(0xb9b2a6),
  stair: plain(0xa57c52),
  neighbour: plain(0xcfcac2),
  furniture: plain(0xa08a6c),
  // Marks and things of unknown size: no light falls on them, and they cast no shadow.
  unknown: new THREE.MeshBasicMaterial({ color: 0xcfcac2, transparent: true, opacity: 0.45, toneMapped: false, fog: false }),
  post: new THREE.MeshBasicMaterial({ color: 0xc62828, toneMapped: false, fog: false }),
}
const shared = new Set<THREE.Material>(Object.values(materials))

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], shadow = true) {
  const result = new THREE.Mesh(geometry, material)
  const mark = material === materials.unknown || material === materials.post
  result.userData.unlit = mark
  // Glass is switched as needed, see daylight.ts.
  result.castShadow = shadow && !mark && material !== materials.glass
  result.receiveShadow = true
  return result
}

const shape = (outline: Vec2[], holes: Vec2[][] = []) => {
  const result = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))
  result.holes.push(...holes.map((hole) => new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y)))))
  return result
}

type FinishOf = ReturnType<typeof finishes>

/** Surface whose uv is in metres, in its material or else the usual one. */
function finished(geometry: THREE.BufferGeometry, finish: Finish | undefined, otherwise: THREE.Material) {
  if (finish) {
    const uv = geometry.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / finish.size[0], uv.getY(i) / finish.size[1])
  }
  return mesh(geometry, finish?.material ?? otherwise)
}

/** Upright block over an outline. */
function block(outline: Vec2[], bottom: number, top: number, material: THREE.Material) {
  const geometry = new THREE.ExtrudeGeometry(shape(outline), { depth: top - bottom, bevelEnabled: false })
  const result = mesh(geometry.rotateX(-Math.PI / 2), material)
  result.position.y = bottom
  return result
}

/** Only the sides of a block, without the faces at both ends; x and y of the outline stay, z goes up. */
function sides(outline: Vec2[], holes: Vec2[][], depth: number) {
  const geometry = new THREE.ExtrudeGeometry(shape(outline, holes), { depth, bevelEnabled: false })
  const { start, count } = geometry.groups[1]!
  for (const [name, attribute] of Object.entries(geometry.attributes) as [string, THREE.BufferAttribute][]) {
    geometry.setAttribute(name, new THREE.BufferAttribute(attribute.array.slice(start * attribute.itemSize, (start + count) * attribute.itemSize), attribute.itemSize))
  }
  geometry.clearGroups()
  return geometry
}

/** The edges of a wall: top, ends and reveals, with the picture upright. Ends that lie in the face of another wall are left out:
 *  there would be two surfaces in one place. */
function wallEdges(part: WallShape, others: WallShape[]) {
  const { wall, length, before, after } = part
  const { outline, holes } = wallFace(part)
  const direction = ({ von, bis }: WallShape['wall'], long: number): Vec2 => [(bis[0] - von[0]) / long, (bis[1] - von[1]) / long]
  const [x, y] = direction(wall, length)
  const hidden = ([[wall.von, before, -before], [wall.bis, after, length + after]] as const).flatMap(([end, longer, place]) =>
    others.some((o) => {
      const [ox, oy] = direction(o.wall, o.length)
      const atStart = distance(o.wall.von, end) < 1e-3
      if (!atStart && distance(o.wall.bis, end) >= 1e-3) return false
      // Only a closed face covers the end: the other wall has to be long enough and without an opening here.
      const covers = o.length >= wall.staerke / 2 && !o.openings.some((opening) => (atStart ? opening.abstand : o.length - opening.abstand - opening.breite) < wall.staerke / 2)
      return covers && o !== part && longer > 0 && Math.abs(o.wall.staerke / 2 - longer) < 1e-6 && Math.abs(x * ox + y * oy) < 1e-3
    }) ? [place] : [],
  )
  const geometry = sides(outline, holes, wall.staerke)
  const [position, normal, uv] = ['position', 'normal', 'uv'].map((name) => geometry.getAttribute(name)) as [THREE.BufferAttribute, THREE.BufferAttribute, THREE.BufferAttribute]
  const index: number[] = []
  for (let i = 0; i < position.count; i += 3) {
    const corners = [i, i + 1, i + 2]
    if (!hidden.some((place) => corners.every((c) => Math.abs(position.getX(c) - place) < 1e-6))) index.push(...corners)
  }
  for (let i = 0; i < position.count; i++) if (Math.abs(normal.getX(i)) > Math.abs(normal.getY(i))) uv.setXY(i, position.getZ(i), position.getY(i))
  geometry.setIndex(index)
  return geometry.translate(0, 0, -wall.staerke / 2)
}

/** A flat piece; it faces up (+z), or down when turned over. */
function flat({ outline, holes }: Piece, over = false) {
  const geometry = new THREE.ShapeGeometry(shape(outline, holes))
  if (over) turnOver(geometry)
  return geometry
}
function turnOver(geometry: THREE.BufferGeometry) {
  geometry.setIndex([...geometry.getIndex()!.array].reverse())
  geometry.computeVertexNormals()
}

/** The slab of a storey. Floor and ceiling are cut at the walls on and below it, so that every room has its own light. */
function slabParts(slab: Slab, walls: WallShape[], below: WallShape[], finish: FinishOf) {
  const group = new THREE.Group()
  const { outline, holes, top, bottom } = slab
  const add = (geometry: THREE.BufferGeometry, height: number, otherwise: THREE.Material, material?: string) => {
    const part = finished(geometry.rotateX(-Math.PI / 2), finish(material), otherwise)
    part.position.y = height
    group.add(part)
  }
  add(sides(outline, holes, top - bottom), bottom, materials.slab)
  // Parts that stand on the roof do not touch the floor.
  for (const piece of floorPieces(slab.storey, outline, holes, walls.filter((w) => !w.bottom))) add(flat(piece), top, materials.floor, piece.material)
  for (const piece of lidPieces(outline, holes, below)) add(flat(piece, true), bottom, materials.slab)
  return group
}

const outlinePoints = (outline: Vec2[]): Vec2[] =>
  outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]!
    const parts = Math.max(1, Math.ceil(distance(a, b) / EDGE_STEP))
    return Array.from({ length: parts }, (_, k) => along(a, b, k / parts))
  })

function groundBox(world: World) {
  const box = bounds([
    ...world.plot.gelaende_hoehenpunkte,
    ...world.plot.grundstueck.grenze,
    ...world.neighbours.flatMap((n) => n.outline),
  ])
  return { box, width: box.maxX - box.minX + 2 * MARGIN, depth: box.maxY - box.minY + 2 * MARGIN }
}

const GROUND = 0x7d9a58

const dug = (world: World, p: Vec2, height: number) => world.pits.some((pit) => height > pit.below && contains(pit.outline, p))

/** The ground as the light calculation takes it: coarser than drawn. */
export function soilOf(world: World, surroundings: Surroundings | null): Soil {
  const { box, width, depth } = groundBox(world)
  const step = Math.max(1, width / SOIL_CELLS, depth / SOIL_CELLS)
  const { r, g, b } = new THREE.Color(surroundings?.boden?.farbe ?? GROUND)
  return {
    minX: box.minX - MARGIN, minY: box.minY - MARGIN, step, columns: Math.ceil(width / step) + 1, rows: Math.ceil(depth / step) + 1,
    height: world.terrain, dug: (p, height) => dug(world, p, height), albedo: [r, g, b],
  }
}

/** The grid the ground is drawn on. Areas use the same one, so they lie exactly on it. */
function terrainGrid(world: World) {
  const { box, width, depth } = groundBox(world)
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
  const tests = leaveOut(world.pits, area?.umriss)
  const result = mesh(geometry, groundMaterial(material, tests, !area), !area)
  if (!area) {
    // Seen from below the ground is a back, yet it keeps the sun from cellar windows; the pits stay open.
    material.shadowSide = THREE.DoubleSide
    result.customDepthMaterial = discarding(new THREE.MeshDepthMaterial(), tests)
  }
  return result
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
function leaveOut(pits: World['pits'], area?: Vec2[]): string {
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
  return [
    ...pits.map(({ outline, below }) => `{ ${inside(outline)} if (inside && p.z > ${number(below)}) discard; }`),
    ...(area ? [`{ ${inside(area)} if (!inside) discard; }`] : []),
  ].join('\n')
}

/** Makes a material leave out what the tests say. `more` changes its shader further. */
function discarding<T extends THREE.Material>(material: T, tests: string, more: (fragment: string) => string = (f) => f): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec3(position.x, -position.z, position.y);')
    shader.fragmentShader = more(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('void main() {', `void main() {\nvec3 p = vGround;\n${tests}`)
  }
  material.customProgramCacheKey = () => `${material.type} ${more('#include <map_fragment>').length} ${tests}`
  return material
}

const groundMaterial = (material: THREE.MeshStandardMaterial, tests: string, whole: boolean) =>
  discarding(material, tests, whole ? (fragment) => fragment.replace('#include <map_fragment>', NO_REPEAT) : undefined)

function boundary(world: World) {
  const group = new THREE.Group()
  const border = world.plot.grundstueck.grenze
  const points = outlinePoints(border).map((p) => toView([...p, world.terrain(p) + 0.06]))
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xc62828, toneMapped: false, fog: false })))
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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false, fog: false }))
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1)
  return sprite
}

function groundMeshes(world: World, surroundings: Surroundings | null, looks: Looks) {
  const meshes = [terrainMesh(world, looks.dress(surroundings?.boden ?? {}, GROUND))]
  surroundings?.flaechen.forEach((area, i) => {
    const look = looks.dress(area, 0x9a958c)
    // Same height as the ground: later ones win.
    Object.assign(look.material, { polygonOffset: true, polygonOffsetFactor: -(i + 1), polygonOffsetUnits: -4 * (i + 1) })
    meshes.push(terrainMesh(world, look, area))
  })
  // They take part in the light through `soilOf`.
  for (const part of meshes) part.userData.unlit = true
  return meshes
}

function neighbours(world: World, surroundings: Surroundings | null, looks: Looks) {
  const group = new THREE.Group()
  for (const n of world.neighbours) {
    const unknown = n.certainty === 'unknown'
    const look = unknown ? undefined : surroundings?.gebaeude.find((b) => b.name === n.name)
    const body = look ? dressedNeighbour(n, look, looks) : block(n.outline, n.base - 0.3, n.top, unknown ? materials.unknown : materials.neighbour)
    // Coarser light than in the house.
    body.traverse((part) => (part.userData.texel = 1))
    group.add(body)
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

function walls(house: House, finish: FinishOf) {
  const group = new THREE.Group()
  const shapes = wallShapes(house)
  for (const part of shapes) {
    const { wall, storey, openings } = part
    const line = alongLine(wall.von, wall.bis, storey.hoehe_ok)
    const beside = shapes.filter((s) => s.storey === storey)
    line.add(finished(wallEdges(part, beside), finish(wall.material), materials.wall))
    for (const side of [1, -1] as const) {
      const material = finish((side > 0 ? wall.material_rechts : wall.material_links) ?? wall.material)
      for (const piece of facePieces(part, side, beside)) {
        const face = flat(piece, side < 0).translate(0, 0, (side * wall.staerke) / 2)
        // From behind, a picture would be mirrored.
        const uv = face.getAttribute('uv')
        for (let i = 0; i < uv.count; i++) uv.setX(i, side * uv.getX(i))
        line.add(finished(face, material, materials.wall))
      }
    }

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

/** Unit normal of a face, pointing up. */
function normalOf(face: Vec3[]) {
  const points = face.map(([x, y, z]) => new THREE.Vector3(x, y, z))
  // Newell's sum, which does not mind corners in line.
  const n = new THREE.Vector3()
  points.forEach((p, i) => n.add(p.clone().cross(points[(i + 1) % points.length]!)))
  return n.multiplyScalar(Math.sign(n.z)).normalize()
}

/** Height at any place of the plane that a face lies in. */
function planeThrough(face: Vec3[]): (p: Vec2) => number {
  const n = normalOf(face)
  const [a] = face
  return ([x, y]) => a![2] - (n.x * (x - a![0]) + n.y * (y - a![1])) / n.z
}

/** Gives a flat piece its height at every place; uv says where on the slope that is, in metres along the eaves and up. */
function raised(geometry: THREE.BufferGeometry, height: (p: Vec2) => number, places?: (p: Vec3) => Vec2) {
  const [position, uv] = [geometry.getAttribute('position'), geometry.getAttribute('uv')]
  for (let i = 0; i < position.count; i++) {
    const [x, y] = [position.getX(i), position.getY(i)]
    const z = height([x, y])
    position.setXYZ(i, x, z, -y)
    if (places) uv.setXY(i, ...places([x, y, z]))
  }
  geometry.computeVertexNormals()
  return geometry
}

function slopePlaces(face: Vec3[]): (p: Vec3) => Vec2 {
  const n = normalOf(face)
  const eaves = Math.hypot(n.x, n.y) < 1e-6 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(-n.y, n.x, 0).normalize()
  const up = n.clone().cross(eaves)
  return (p) => [eaves.dot(new THREE.Vector3(...p)), up.dot(new THREE.Vector3(...p))]
}

/** The upright sides of a plate along its edge and around its holes. */
function rims(outline: Vec2[], holes: Vec2[][], under: (p: Vec2) => number, thickness: number) {
  const triangles = [outline, ...holes].flatMap((ring, index) => {
    // They look away from the plate: outwards at the edge, inwards at holes.
    const forward = signedArea(ring) > 0 === (index === 0)
    const points = forward ? ring : ring.toReversed()
    return points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length]!
      const [a, b] = [toView([...p, under(p)]), toView([...q, under(q)])]
      const [c, d] = [toView([...q, under(q) + thickness]), toView([...p, under(p) + thickness])]
      return [a, b, c, a, c, d]
    })
  })
  const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
  geometry.computeVertexNormals()
  return geometry
}

function roof(house: House, finish: FinishOf) {
  const group = new THREE.Group()
  if (!house.dach) return group
  const { dicke, form, neigung } = house.dach
  const material = finish(house.dach.material)
  const plainRoof = material?.plain ?? materials.roof
  const walls = wallShapes(house).filter(({ storey }) => storey.id === house.dach!.geschoss).map(footprint)
  // The underside is cut at the walls below it, like floors and ceilings.
  const underside = (outline: Vec2[], holes: Vec2[][], height: (p: Vec2) => number) =>
    splitBy(outline, holes, walls).map((piece) => mesh(raised(flat(piece, true), height), materials.wall))
  const raisedParts = dormers(house)
  for (const face of roofFaces(house)) {
    const outline = face.map(([x, y]): Vec2 => [x, y])
    const holes = raisedParts.map((d) => d.outline).filter((hole) => contains(outline, along(hole[0]!, hole[2]!, 0.5)))
    const height = planeThrough(face)
    const thickness = dicke / Math.cos((form === 'flachdach' ? 0 : neigung) * (Math.PI / 180))
    const top = raised(flat({ outline, holes }), (p) => height(p) + thickness, slopePlaces(face))
    group.add(finished(top, material, materials.roof), mesh(rims(outline, holes, height, thickness), plainRoof), ...underside(outline, holes, height))
  }
  for (const d of raisedParts) {
    const eave = 0.15
    const cover = [d.at(d.from - eave, d.front - eave), d.at(d.to + eave, d.front - eave), d.at(d.to + eave, d.back), d.at(d.from - eave, d.back)]
    const height = () => d.ceiling
    group.add(mesh(raised(flat({ outline: cover, holes: [] }), () => d.ceiling + dicke), plainRoof), mesh(rims(cover, [], height, dicke), plainRoof), ...underside(cover, [], height))
  }
  return group
}

const LINES = [
  { height: 1, color: 0xe06c00 },
  { height: 2, color: 0x1565c0 },
]

/** Group that takes places in house coordinates. */
function inHouse({ lage }: House) {
  const group = new THREE.Group()
  group.position.copy(toView([...lage.bezugspunkt, lage.ok_eg_nn]))
  group.rotation.y = (lage.drehung * Math.PI) / 180
  return group
}

/** Where the clear height under the roof reaches 1 m and 2 m: on the floor and on the slope. */
function heightMarks(house: House) {
  const group = inHouse(house)
  const { hoehe_ok: floor, umriss } = house.geschosse.at(-1)!
  const centre = middle(umriss)
  const under = roofUnderside(house)
  for (const { height, color } of LINES) {
    const material = new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false })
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

/** A level plate whose faces are cut at the walls on or below it. */
function deck(outline: Vec2[], bottom: number, top: number, material: THREE.Material, on: WallShape[], below: WallShape[]) {
  const group = new THREE.Group()
  const add = (geometry: THREE.BufferGeometry, height: number) => {
    const part = mesh(geometry.rotateX(-Math.PI / 2), material)
    part.position.y = height
    group.add(part)
  }
  add(sides(outline, [], top - bottom), bottom)
  for (const piece of lidPieces(outline, [], on)) add(flat(piece), top)
  for (const piece of lidPieces(outline, [], below)) add(flat(piece, true), bottom)
  return group
}

function outbuildings(house: House, walls: WallShape[]) {
  const group = new THREE.Group()
  for (const building of house.aussen.nebengebaeude) {
    const { umriss, hoehe_ok, hoehe, dachstaerke, stuetzen } = building
    const under = hoehe_ok + hoehe
    group.add(deck(umriss, under, under + dachstaerke, materials.slab, [], walls.filter((w) => w.storey === building)))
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
  // Clockwise, so that the faces look inwards, where someone stands.
  const points = outlinePoints(signedArea(outline) > 0 ? outline.toReversed() : outline)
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
  return mesh(geometry, materials.plinth, false)
}

function furniture(house: House, finish: FinishOf) {
  const group = new THREE.Group()
  for (const storey of house.geschosse) {
    for (const item of storey.moebel) {
      const boxes = furnitureBoxes(item).map(({ min, max }) => {
        const [width, depth, height] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
        return new THREE.BoxGeometry(width, height, depth).translate(min[0] + width / 2, min[2] + height / 2, -min[1] - depth / 2)
      })
      const piece = mesh(mergeGeometries(boxes)!, finish(item.material)?.plain ?? materials.furniture)
      piece.position.copy(toView([...item.ort, storey.hoehe_ok]))
      piece.rotation.y = (item.drehung * Math.PI) / 180
      group.add(piece)
    }
  }
  return group
}

function houseGroup(world: World, house: House, looks: Looks) {
  const group = inHouse(house)
  const finish = finishes(house.materialien, looks)
  const { lage } = house

  /** Lowest ground along an outline in world coordinates, as height in the house. */
  const lowestGround = (outline: Vec2[]) => Math.min(...outlinePoints(outline).map(world.terrain)) - lage.ok_eg_nn - 0.3

  const floors = slabs(house)
  const all = wallShapes(house)
  const wallsOf = (slab?: Slab) => all.filter((w) => w.storey === slab?.storey)
  floors.forEach((slab, i) => {
    group.add(slabParts(slab, wallsOf(slab), wallsOf(floors[i - 1]), finish))
    if (i > 0) return
    const ground = lowestGround(world.pits[0]!.outline)
    if (ground < slab.bottom) group.add(block(slab.outline, ground, slab.bottom, materials.plinth))
  })
  platforms(house).forEach((terrace, i) => {
    const bottom = Math.min(lowestGround(world.pits[floors.length + i]!.outline), terrace.hoehe_ok - 0.2)
    group.add(deck(terrace.umriss, bottom, terrace.hoehe_ok, materials.terrace, all.filter((w) => w.storey === terrace), []), curb(world, house, terrace.umriss, terrace.hoehe_ok))
  })
  group.add(walls(house, finish), stairs(house), guards(house), roof(house, finish), outbuildings(house, all), furniture(house, finish))
  return group
}

export interface Built {
  group: THREE.Group
  /** The ground and the areas on it. */
  grounds: THREE.Mesh[]
  glass: THREE.Mesh[]
  /** Photos of the distance; they have to follow the viewer and take no part in the light. */
  distance: THREE.Group | null
  surroundings: Surroundings | null
  /** Lines of clear height; can be hidden and take no part in the light. */
  heights: THREE.Group | null
}

export function buildScene(world: World, surroundings: Surroundings | null, looks: Looks): Built {
  const group = new THREE.Group()
  const grounds = groundMeshes(world, surroundings, looks)
  group.add(...grounds, boundary(world), neighbours(world, surroundings, looks))
  if (surroundings) group.add(fences(world, surroundings, looks), trees(world, surroundings))
  if (world.house) group.add(houseGroup(world, world.house, looks))
  const glass: THREE.Mesh[] = []
  group.traverse((part) => {
    if (part instanceof THREE.Mesh && part.material === materials.glass) glass.push(part)
  })
  return { group, grounds, glass, distance: surroundings && pictures(surroundings, looks), surroundings, heights: world.house && heightMarks(world.house) }
}

/** Frees the graphics memory of a scene that is no longer shown. */
export function disposeScene({ group, distance, heights }: Built) {
  for (const root of [group, distance, heights]) root?.traverse((part) => {
    if (part instanceof THREE.Mesh || part instanceof THREE.Line || part instanceof THREE.Sprite) {
      part.geometry.dispose()
      part.customDepthMaterial?.dispose()
      for (const material of [part.material].flat() as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (shared.has(material)) continue
        if (!material.map?.userData.kept) material.map?.dispose()
        material.dispose()
      }
    }
  })
}
