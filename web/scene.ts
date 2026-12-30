import * as THREE from 'three'
import { heightLines } from '../kern/heights.ts'
import { houseToWorld, landings, platforms, railings, slabs, stairRuns, wallFace, wallShapes } from '../kern/house.ts'
import { along, bounds, contains, distance, middle, signedArea, type Vec2, type Vec3 } from '../kern/plane.ts'
import { dormers, mainUnderside, ridgeHeight, roofFaces, roofParts, roofUnderside } from '../kern/roof.ts'
import type { House, Surroundings } from '../kern/schema.ts'
import { stepFaces, type Layer } from '../kern/terrain.ts'
import type { World } from '../kern/walk.ts'
import { Looks, type Dressed } from './looks.ts'
import { dressedNeighbour, fences, quads, sky, trees } from './surroundings.ts'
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
  solar: plain(0x18202e, { roughness: 0.25, metalness: 0.3 }),
  pane: plain(0x2b343b, { roughness: 0.15, metalness: 0.2 }),
}
const shared = new Set<THREE.Material>(Object.values(materials))

/** What a house is made of. */
interface Style {
  wall: Dressed
  /** Walls below the ground floor. */
  basement: Dressed
  plinth: Dressed
  roof: Dressed
  dormer: Dressed
  /** Edges of the roofs: an image of tiles would be smeared there. */
  edge: THREE.Material
  frame: THREE.Material
  glass: THREE.Material
  /** Null: doors stay open. */
  door: THREE.Material | null
}

const undressed = (material: THREE.MeshStandardMaterial): Dressed => ({ material, size: [1, 1] })

const ownStyle: Style = {
  wall: undressed(materials.wall), basement: undressed(materials.wall), plinth: undressed(materials.plinth), roof: undressed(materials.roof),
  dormer: undressed(materials.roof), edge: materials.roof, frame: materials.frame, glass: materials.glass, door: null,
}

/** Neighbours are closed: nobody knows their rooms. */
function neighbourStyle(look: Surroundings['gebaeude'][number], looks: Looks): Style {
  const wall = looks.dress(look, 0xcfcac2)
  const basement = look.sockel ? looks.dress(look.sockel, 0x9b9a96) : wall
  const roof = looks.dress(look.dach ?? {}, 0x4a4644)
  return {
    wall, basement, plinth: basement, roof,
    edge: plain(new THREE.Color(look.dach?.farbe ?? '#4a4644').getHex()),
    dormer: look.gauben ? looks.dress(look.gauben, 0x4a4644) : roof,
    frame: plain(new THREE.Color(look.rahmen ?? '#e9e9e6').getHex(), { roughness: 0.6 }),
    glass: materials.pane,
    door: plain(new THREE.Color(look.tueren ?? '#5a5f63').getHex(), { roughness: 0.6 }),
  }
}

/** Geometry measured in metres takes images of the given size. */
function fitImage<T extends THREE.BufferGeometry>(geometry: T, [width, height]: [number, number]): T {
  const uv = geometry.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / width, uv.getY(i) / height)
  return geometry
}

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
function block(
  outline: Vec2[], bottom: number, top: number, material: THREE.Material, holes: Vec2[][] = [], side = material, size: [number, number] = [1, 1],
) {
  const geometry = fitImage(new THREE.ExtrudeGeometry(shape(outline, holes), { depth: top - bottom, bevelEnabled: false }), size)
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

/** One layer of the ground, or only an area of it. Null when they do not meet. */
function terrainMesh(world: World, layer: Layer, { material, size }: Dressed, area?: { umriss: Vec2[]; drehung: number }) {
  const grid = terrainGrid(world)
  const inside = [...(layer.inside ? [layer.inside] : []), ...(area ? [area.umriss] : [])]
  const boxes = inside.map(bounds)
  const part = boxes.length > 0 && {
    minX: Math.max(...boxes.map((b) => b.minX)), maxX: Math.min(...boxes.map((b) => b.maxX)),
    minY: Math.max(...boxes.map((b) => b.minY)), maxY: Math.min(...boxes.map((b) => b.maxY)),
  }
  if (part && (part.minX >= part.maxX || part.minY >= part.maxY)) return null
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
      positions.push(x, layer.height([x, y]), -y)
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
  return mesh(geometry, groundMaterial(material, world.pits, inside, layer.outside, !area), false)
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

/** Leaves out the ground inside the pits, outside `within` and inside `without`, exactly along their outlines. */
function groundMaterial(material: THREE.MeshStandardMaterial, pits: World['pits'], within: Vec2[][], without: Vec2[][], mixed: boolean) {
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
    ...within.map((outline) => `{ ${inside(outline)} if (!inside) discard; }`),
    ...without.map((outline) => `{ ${inside(outline)} if (inside) discard; }`),
  ].join('\n')
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec3(position.x, -position.z, position.y);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;')
      .replace('void main() {', `void main() {\nvec3 p = vGround;\n${tests}`)
    if (mixed) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', NO_REPEAT)
  }
  material.customProgramCacheKey = () => `${mixed ? 'ground' : 'area'} ${tests}`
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
  const { layers } = world.soil
  const add = (part: THREE.Mesh | null) => part && group.add(part)
  // Each layer is cut differently, so each needs a material of its own.
  for (const layer of layers) add(terrainMesh(world, layer, looks.dress(surroundings?.boden ?? {}, 0x7d9a58)))
  surroundings?.flaechen.forEach((area, i) => {
    for (const layer of layers) {
      const look = looks.dress(area, 0x9a958c)
      // Same height as the ground: later ones win.
      Object.assign(look.material, { polygonOffset: true, polygonOffsetFactor: -(i + 1), polygonOffsetUnits: -4 * (i + 1) })
      add(terrainMesh(world, layer, look, area))
    }
  })
  for (const { id, faces } of stepFaces(world.soil)) {
    if (!faces.length) continue
    const { material, size } = looks.dress(surroundings?.stufen.find((s) => s.id === id) ?? {}, 0x9b9a96)
    material.side = THREE.DoubleSide
    group.add(mesh(quads(faces, size), material))
  }
  return group
}

function neighbours(world: World, surroundings: Surroundings | null, models: Record<string, House>, looks: Looks) {
  const group = new THREE.Group()
  const drawn = new Set<string>()
  for (const n of world.neighbours) {
    const unknown = n.certainty === 'unknown'
    const described = surroundings?.gebaeude.find((b) => b.name === n.name)
    const look = unknown ? undefined : described
    // A model has one place, even if several neighbours share its name.
    const model = Object.hasOwn(models, n.name) && !drawn.has(n.name) ? models[n.name] : undefined
    if (model) drawn.add(n.name)
    if (model && described) group.add(houseGroup(world, model, neighbourStyle(described, looks)))
    else if (look) group.add(dressedNeighbour(n, look, looks))
    else group.add(block(n.outline, n.base - 0.3, n.top, unknown ? materials.unknown : materials.neighbour))
    const note = { known: '', estimated: ` (${texts.estimated})`, unknown: ` (${texts.unknown})` }[n.certainty]
    const sprite = label(n.name + note)
    // Above the front edge: over the middle the building itself would hide it.
    const top = model ? Math.max(n.top, model.lage.ok_eg_nn + (ridgeHeight(model) ?? 0)) : n.top
    sprite.position.copy(toView([...n.front, top + 0.5]))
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

function walls(house: House, style: Style) {
  const group = new THREE.Group()
  for (const part of wallShapes(house)) {
    const { wall, storey, openings } = part
    const line = alongLine(wall.von, wall.bis, storey.hoehe_ok)
    const { outline, holes } = wallFace(part)
    const geometry = new THREE.ExtrudeGeometry(shape(outline, holes), { depth: wall.staerke, bevelEnabled: false })
    const { material: face, size } = storey.hoehe_ok < 0 && house.geschosse.some((g) => g === storey) ? style.basement : style.wall
    line.add(mesh(fitImage(geometry.translate(0, 0, -wall.staerke / 2), size), face))

    for (const o of openings) {
      if (o.art === 'durchgang') continue
      const bar = 0.04
      const add = (x: number, y: number, width: number, height: number, depth: number, material: THREE.Material, z = 0) => {
        const piece = mesh(new THREE.BoxGeometry(width, height, depth), material)
        piece.position.set(o.abstand + x, o.bruestung + y, z)
        line.add(piece)
      }
      const depth = Math.min(0.08, wall.staerke)
      add(bar / 2, o.hoehe / 2, bar, o.hoehe, depth, style.frame)
      add(o.breite - bar / 2, o.hoehe / 2, bar, o.hoehe, depth, style.frame)
      add(o.breite / 2, o.hoehe - bar / 2, o.breite, bar, depth, style.frame)
      if (o.art === 'fenster') {
        add(o.breite / 2, bar / 2, o.breite, bar, depth, style.frame)
        for (let i = 1; i < o.fluegel; i++) add((o.breite * i) / o.fluegel, o.hoehe / 2, 2 * bar, o.hoehe - 2 * bar, depth, style.frame)
      }
      const filling = o.art === 'fenster' ? style.glass : style.door
      if (filling) add(o.breite / 2, o.hoehe / 2, o.breite - 2 * bar, o.hoehe - 2 * bar, o.art === 'fenster' ? 0.02 : 0.05, filling)
      if (o.gelaender) {
        const reach = wall.staerke / 2 + 0.04
        const [ux, uy] = [(wall.bis[0] - wall.von[0]) / part.length, (wall.bis[1] - wall.von[1]) / part.length]
        const centre = along(wall.von, wall.bis, (o.abstand + o.breite / 2) / part.length)
        // Positive z of the line is on the right of the wall.
        const right = contains(storey.umriss, [centre[0] + uy * (reach + 0.1), centre[1] - ux * (reach + 0.1)])
        const z = right ? -reach : reach
        const bars = Math.min(100, Math.ceil(o.breite / 0.12))
        for (const y of [0.08, 0.9]) add(o.breite / 2, y, o.breite, 0.03, 0.03, style.frame, z)
        const rods = new THREE.InstancedMesh(new THREE.BoxGeometry(0.015, 0.82, 0.015), style.frame, bars + 1)
        for (let i = 0; i <= bars; i++) {
          rods.setMatrixAt(i, new THREE.Matrix4().makeTranslation(o.abstand + (o.breite * i) / bars, o.bruestung + 0.49, z))
        }
        rods.castShadow = rods.receiveShadow = true
        line.add(rods)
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

/** Sloping plate over an outline, with straight sides along the edge and around holes. `place` is where a point lies in the image. */
function plate(
  outline: Vec2[], holes: Vec2[][], under: (p: Vec2) => number, thickness: number, cover: Dressed, edge: THREE.Material, soffit: THREE.Material, place = (p: Vec2) => p,
) {
  const vector = ([x, y]: Vec2) => new THREE.Vector2(x, y)
  const rings = [outline, ...holes]
  const points = rings.flat()
  const lower = points.map((p) => toView([...p, under(p)]))
  const upper = points.map((p) => toView([...p, under(p) + thickness]))
  const bottom: THREE.Vector3[] = []
  const top: THREE.Vector3[] = []
  const sides: THREE.Vector3[] = []
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outline.map(vector), holes.map((h) => h.map(vector))) as [number, number, number][]) {
    const turns = signedArea([points[i]!, points[j]!, points[k]!]) > 0
    const [q, r] = turns ? [j, k] : [k, j]
    top.push(upper[i]!, upper[q]!, upper[r]!)
    bottom.push(lower[i]!, lower[r]!, lower[q]!)
  }
  let first = 0
  rings.forEach((ring, index) => {
    // Sides look away from the plate: outwards at the edge, inwards at holes.
    const forward = signedArea(ring) > 0 === (index === 0)
    ring.forEach((_, i) => {
      const next = (i + 1) % ring.length
      const [p, q] = (forward ? [i, next] : [next, i]).map((n) => first + n) as [number, number]
      sides.push(lower[p]!, lower[q]!, upper[q]!, lower[p]!, upper[q]!, upper[p]!)
    })
    first += ring.length
  })
  return ([[bottom, soffit], [top, cover.material], [sides, edge]] as const).map(([triangles, material]) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(triangles)
    const uv = triangles.flatMap((p) => place([p.x, -p.z]))
    fitImage(geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)), cover.size)
    geometry.computeVertexNormals()
    return mesh(geometry, material)
  })
}

/** Group on the slope over a part of the roof: x along the eaves, y up the slope, z away from it. */
function onSlope(outline: Vec2[], height: (p: Vec2) => number) {
  const [a, b, c, d] = outline.map((p) => toView([...p, height(p)])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
  // Seen from outside the first corner has to be on the left.
  const mirrored = signedArea(outline) < 0
  const [start, end, up] = mirrored ? [b, a, c] : [a, b, d]
  const x = end.clone().sub(start).normalize()
  const y = up.clone().sub(start).normalize()
  const group = new THREE.Group()
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)))
  group.position.copy(start)
  return group
}

function rooftop(part: ReturnType<typeof roofParts>[number], cover: (p: Vec2) => number, style: Style) {
  const { outline, width, length } = part
  if (part.kind === 'schornstein') {
    const heights = outline.map(cover)
    return block(outline, Math.min(...heights) - 0.3, Math.max(...heights) + part.height, materials.plinth)
  }
  const group = onSlope(outline, cover)
  if (part.kind === 'solar') {
    const [GAP, THICK] = [0.02, 0.04]
    // Usual size of a module, upright or lying, whichever fits the field better.
    const fit = (size: number, module: number) => Math.max(1, Math.round(size / module))
    const misfit = ([w, l]: Vec2) => Math.abs(Math.log(width / fit(width, w) / w)) + Math.abs(Math.log(length / fit(length, l) / l))
    const [wide, long] = misfit([1.13, 1.75]) < misfit([1.75, 1.13]) ? [1.13, 1.75] : [1.75, 1.13]
    const [columns, rows] = [fit(width, wide), fit(length, long)]
    const [w, l] = [width / columns, length / rows]
    const panels = new THREE.InstancedMesh(new THREE.BoxGeometry(w - Math.min(GAP, w / 2), l - Math.min(GAP, l / 2), THICK), materials.solar, columns * rows)
    for (let i = 0; i < columns * rows; i++) {
      panels.setMatrixAt(i, new THREE.Matrix4().makeTranslation(((i % columns) + 0.5) * w, (Math.floor(i / columns) + 0.5) * l, 0.1))
    }
    panels.castShadow = panels.receiveShadow = true
    group.add(panels)
    return group
  }
  const bar = Math.min(0.07, width / 4, length / 4)
  const add = (x: number, y: number, w: number, l: number, thick: number, material: THREE.Material) => {
    const piece = mesh(new THREE.BoxGeometry(w, l, thick), material)
    piece.position.set(x, y, 0)
    group.add(piece)
  }
  for (const x of [bar / 2, width - bar / 2]) add(x, length / 2, bar, length, 0.1, materials.frame)
  for (const y of [bar / 2, length - bar / 2]) add(width / 2, y, width, bar, 0.1, materials.frame)
  add(width / 2, length / 2, width - 2 * bar, length - 2 * bar, 0.02, style.glass)
  return group
}

function roof(house: House, style: Style) {
  const group = new THREE.Group()
  const under = mainUnderside(house)
  if (!house.dach || !under) return group
  const { dicke, form, neigung, firstrichtung } = house.dach
  const thickness = dicke / Math.cos((form === 'flachdach' ? 0 : neigung) * (Math.PI / 180))
  const raised = dormers(house)
  const parts = roofParts(house)
  const openings = [...raised, ...parts.filter((p) => p.kind === 'dachfenster')].map((p) => p.outline)
  const soffit = style.wall.material
  // Images of the covering run along the eaves and up the slope.
  const stretch = thickness / dicke
  const place = ([x, y]: Vec2): Vec2 => (firstrichtung === 'x' ? [x, y * stretch] : [y, x * stretch])
  for (const face of roofFaces(house)) {
    const outline = face.map(([x, y]): Vec2 => [x, y])
    const holes = openings.filter((hole) => contains(outline, along(hole[0]!, hole[2]!, 0.5)))
    group.add(...plate(outline, holes, under, thickness, style.roof, style.edge, soffit, place))
  }
  for (const d of raised) {
    const eave = 0.15
    const cover = [d.at(d.from - eave, d.front - eave), d.at(d.to + eave, d.front - eave), d.at(d.to + eave, d.back), d.at(d.from - eave, d.back)]
    group.add(...plate(cover, [], () => d.ceiling, dicke, style.dormer, style.dormer.material, soffit))
  }
  for (const part of parts) group.add(rooftop(part, (p) => under(p) + thickness, style))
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

function houseGroup(world: World, house: House, style = ownStyle) {
  const group = new THREE.Group()
  const { lage } = house
  group.position.copy(toView([...lage.bezugspunkt, lage.ok_eg_nn]))
  group.rotation.y = (lage.drehung * Math.PI) / 180

  /** Lowest ground along an outline, as height in the house. */
  const lowestGround = (outline: Vec2[]) =>
    Math.min(...outlinePoints(outline).map((p) => world.terrain(houseToWorld(lage, p)))) - lage.ok_eg_nn - 0.3
  const own = style === ownStyle

  const floors = slabs(house)
  floors.forEach((slab, i) => {
    if (own) {
      group.add(block(slab.outline, slab.bottom, slab.top - 0.01, materials.slab, slab.holes))
      group.add(block(slab.outline, slab.top - 0.01, slab.top, materials.floor, slab.holes, materials.slab))
    } else {
      // From outside its edge belongs to the wall.
      const { material, size } = slab.top < 0 ? style.basement : style.wall
      group.add(block(slab.outline, slab.bottom, slab.top, material, [], material, size))
    }
    if (i > 0) return
    const ground = lowestGround(slab.outline)
    const { material, size } = style.plinth
    if (ground < slab.bottom) group.add(block(slab.outline, ground, slab.bottom, material, [], material, size))
  })
  platforms(house).forEach((terrace) => {
    const bottom = Math.min(lowestGround(terrace.umriss), terrace.hoehe_ok - 0.2)
    group.add(block(terrace.umriss, bottom, terrace.hoehe_ok, materials.terrace), curb(world, house, terrace.umriss, terrace.hoehe_ok))
  })
  group.add(walls(house, style), stairs(house), roof(house, style), outbuildings(house))
  if (own) group.add(guards(house))
  return group
}

/** `distance` has to follow the viewer. */
export interface Drawing {
  group: THREE.Group
  distance: THREE.Group | null
  /** Lines of clear height; can be hidden. */
  heights: THREE.Group | null
}

export function buildScene(world: World, surroundings: Surroundings | null, models: Record<string, House>, looks: Looks): Drawing {
  const group = new THREE.Group()
  group.add(ground(world, surroundings, looks), boundary(world), neighbours(world, surroundings, models, looks))
  const distance = surroundings && sky(surroundings, looks)
  if (surroundings) group.add(fences(world, surroundings, looks), trees(world, surroundings))
  if (distance) group.add(distance)
  const heights = world.house && heightMarks(world.house)
  if (world.house) {
    const house = houseGroup(world, world.house)
    if (heights) house.add(heights)
    group.add(house)
  }
  return { group, distance, heights }
}

/** Frees the graphics memory of a scene that is no longer shown. */
export function disposeScene(group: THREE.Group) {
  group.traverse((part) => {
    if (part instanceof THREE.Mesh || part instanceof THREE.Line || part instanceof THREE.Sprite) {
      part.geometry.dispose()
      if (part instanceof THREE.InstancedMesh) part.dispose()
      for (const material of [part.material].flat() as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (shared.has(material)) continue
        if (!material.map?.userData.kept) material.map?.dispose()
        material.dispose()
      }
    }
  })
}
