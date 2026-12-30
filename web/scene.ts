import * as THREE from 'three'
import { slabs, stairRuns, wallFace, wallShapes } from '../kern/house.ts'
import { along, bounds, distance, type Vec2, type Vec3 } from '../kern/plane.ts'
import { roofFaces } from '../kern/roof.ts'
import type { House } from '../kern/schema.ts'
import type { World } from '../kern/walk.ts'
import { PANE } from './bake.ts'
import type { Soil } from './charts.ts'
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
  // Holds back as much light as the calculation assumes.
  glass: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 1 - PANE, depthWrite: false }),
  terrace: plain(0xb9b2a6),
  stair: plain(0xa57c52),
  neighbour: plain(0xcfcac2),
  // Marks and things of unknown size: no light falls on them, and they cast no shadow.
  unknown: new THREE.MeshBasicMaterial({ color: 0xcfcac2, transparent: true, opacity: 0.45, toneMapped: false }),
  post: new THREE.MeshBasicMaterial({ color: 0xc62828, toneMapped: false }),
}
const shared = new Set<THREE.Material>(Object.values(materials))

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) {
  const result = new THREE.Mesh(geometry, material)
  const mark = material === materials.unknown || material === materials.post
  result.userData.unlit = mark
  // Glass is switched as needed, see daylight.ts.
  result.castShadow = !mark && material !== materials.glass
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

function groundBox(world: World) {
  const box = bounds([
    ...world.plot.gelaende_hoehenpunkte,
    ...world.plot.grundstueck.grenze,
    ...world.neighbours.flatMap((n) => n.outline),
  ])
  return { box, width: box.maxX - box.minX + 2 * MARGIN, depth: box.maxY - box.minY + 2 * MARGIN }
}

const GROUND = 0x7d9a58

/** The ground as the light calculation takes it: coarser than drawn. */
export function soilOf(world: World): Soil {
  const { box, width, depth } = groundBox(world)
  const step = Math.max(1, width / SOIL_CELLS, depth / SOIL_CELLS)
  const { r, g, b } = new THREE.Color(GROUND)
  return {
    minX: box.minX - MARGIN, minY: box.minY - MARGIN, step, columns: Math.ceil(width / step) + 1, rows: Math.ceil(depth / step) + 1,
    height: world.terrain, albedo: [r, g, b],
  }
}

function terrainMesh(world: World) {
  const { box, width, depth } = groundBox(world)
  // Large areas get a coarser grid.
  const cell = Math.max(GRID, width / MAX_CELLS, depth / MAX_CELLS)
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(depth / cell)
  const positions: number[] = []
  const index: number[] = []
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const x = box.minX - MARGIN + column * cell
      const y = box.minY - MARGIN + row * cell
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
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const result = mesh(geometry, terrainMaterial(world.pits))
  // Takes part in the light through `soilOf`.
  result.userData.unlit = true
  return result
}

/** Leaves out the ground inside the pits, exactly along their outlines. */
function terrainMaterial(pits: World['pits']) {
  const number = (value: number) => {
    const text = value.toFixed(5)
    return value < 0 ? `(${text})` : text
  }
  const tests = pits
    .map(({ outline, below }) => {
      const edges = outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length]!
        if (Math.abs(a[1] - b[1]) < 1e-6) return ''
        const slope = (b[0] - a[0]) / (b[1] - a[1])
        return `if ((${number(a[1])} > p.y) != (${number(b[1])} > p.y) && p.x < ${number(slope)} * (p.y - ${number(a[1])}) + ${number(a[0])}) inside = !inside;`
      })
      return `{ bool inside = false; ${edges.join('\n')} if (inside && p.z > ${number(below)}) discard; }`
    })
    .join('\n')
  const material = plain(GROUND)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec3(position.x, -position.z, position.y);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('void main() {', `void main() {\nvec3 p = vGround;\n${tests}`)
  }
  material.customProgramCacheKey = () => tests
  return material
}

function boundary(world: World) {
  const group = new THREE.Group()
  const border = world.plot.grundstueck.grenze
  const points = outlinePoints(border).map((p) => toView([...p, world.terrain(p) + 0.06]))
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xc62828, toneMapped: false })))
  for (const corner of border) {
    const post = mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.8), materials.post)
    post.position.copy(toView([...corner, world.terrain(corner) + 0.4]))
    group.add(post)
  }
  return group
}

function label(text: string): THREE.Sprite {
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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false }))
  sprite.scale.set((canvas.width / canvas.height) * 0.6, 0.6, 1)
  return sprite
}

function neighbours(world: World) {
  const group = new THREE.Group()
  for (const n of world.neighbours) {
    const unknown = n.certainty === 'unknown'
    const body = block(n.outline, n.base - 0.3, n.top, unknown ? materials.unknown : materials.neighbour)
    body.userData.texel = 1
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
      const bar = 0.06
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
  return group
}

function roof(house: House) {
  const group = new THREE.Group()
  if (!house.dach) return group
  const thickness = house.dach.dicke / Math.cos((house.dach.form === 'flachdach' ? 0 : house.dach.neigung) * (Math.PI / 180))
  for (const face of roofFaces(house)) {
    const lower = face.map(toView)
    const upper = face.map(([x, y, z]) => toView([x, y, z + thickness]))
    const triangles: THREE.Vector3[] = []
    for (let i = 1; i < face.length - 1; i++) {
      triangles.push(upper[0]!, upper[i]!, upper[i + 1]!, lower[0]!, lower[i + 1]!, lower[i]!)
    }
    lower.forEach((a, i) => {
      const next = (i + 1) % lower.length
      triangles.push(a, lower[next]!, upper[next]!, a, upper[next]!, upper[i]!)
    })
    const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
    geometry.computeVertexNormals()
    group.add(mesh(geometry, materials.roof))
  }
  return group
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
  house.aussen.terrassen.forEach((terrace, i) => {
    const bottom = Math.min(lowestGround(world.pits[floors.length + i]!.outline), terrace.hoehe_ok - 0.2)
    group.add(block(terrace.umriss, bottom, terrace.hoehe_ok, materials.terrace))
  })
  group.add(walls(house), stairs(house), roof(house))
  return group
}

export interface Built {
  group: THREE.Group
  ground: THREE.Mesh
  glass: THREE.Mesh[]
}

export function buildScene(world: World): Built {
  const group = new THREE.Group()
  const ground = terrainMesh(world)
  group.add(ground, boundary(world), neighbours(world))
  if (world.house) group.add(houseGroup(world, world.house))
  const glass: THREE.Mesh[] = []
  group.traverse((part) => {
    if (part instanceof THREE.Mesh && part.material === materials.glass) glass.push(part)
  })
  return { group, ground, glass }
}

/** Frees the graphics memory of a scene that is no longer shown. */
export function disposeScene(group: THREE.Group) {
  group.traverse((part) => {
    if (part instanceof THREE.Mesh || part instanceof THREE.Line || part instanceof THREE.Sprite) {
      part.geometry.dispose()
      for (const material of [part.material].flat() as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (shared.has(material)) continue
        material.map?.dispose()
        material.dispose()
      }
    }
  })
}
