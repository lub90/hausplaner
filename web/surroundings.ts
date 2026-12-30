import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { distance, signedArea, type Vec2, type Vec3 } from '../kern/plane.ts'
import type { Surroundings } from '../kern/schema.ts'
import { gable, runAlong } from '../kern/surroundings.ts'
import type { Neighbour, World } from '../kern/walk.ts'
import type { Dressed, Looks } from './looks.ts'

const toView = ([x, y, z]: Vec3) => new THREE.Vector3(x, z, -y)

function solid(geometry: THREE.BufferGeometry, material: THREE.Material) {
  const result = new THREE.Mesh(geometry, material)
  result.castShadow = result.receiveShadow = true
  return result
}

/** Quads from four corners each, with the place in the image in metres. */
function quads(parts: { corners: Vec3[]; uv: Vec2[] }[], size: [number, number]) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(parts.flatMap((p) => p.corners.flatMap((c) => toView(c).toArray())), 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(parts.flatMap((p) => p.uv.flatMap(([u, v]) => [u / size[0], v / size[1]])), 2))
  geometry.setIndex(parts.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)))
  geometry.computeVertexNormals()
  return geometry
}

/** Fences and simple walls that follow the ground. */
export function fences(world: World, surroundings: Surroundings, looks: Looks) {
  const group = new THREE.Group()
  for (const fence of surroundings.zaeune) {
    const { material, size } = looks.dress(fence, 0x8a8378)
    material.side = THREE.DoubleSide
    if (fence.staerke === 0) {
      // Gaps come from transparent places in the image.
      material.alphaTest = 0.3
      material.alphaToCoverage = true
    }
    const parts: { corners: Vec3[]; uv: Vec2[] }[] = []
    let way = 0
    fence.verlauf.slice(1).forEach((b, i) => {
      const a = fence.verlauf[i]!
      const length = distance(a, b)
      if (length === 0) return
      const side: Vec2 = [((a[1] - b[1]) / length) * (fence.staerke / 2), ((b[0] - a[0]) / length) * (fence.staerke / 2)]
      // Long fences get longer pieces.
      const run = runAlong([a, b], Math.max(0.5, length / 200))
      const place = ({ at }: (typeof run)[number], across: number, up: number): Vec3 => [
        at[0] + side[0] * across, at[1] + side[1] * across, world.terrain(at) + up,
      ]
      run.slice(1).forEach((to, k) => {
        const from = run[k]!
        const [s, t] = [way + from.s, way + to.s]
        for (const across of fence.staerke === 0 ? [0] : [1, -1]) {
          parts.push({
            corners: [place(from, across, 0), place(to, across, 0), place(to, across, fence.hoehe), place(from, across, fence.hoehe)],
            uv: [[s, 0], [t, 0], [t, fence.hoehe], [s, fence.hoehe]],
          })
        }
        if (fence.staerke === 0) return
        parts.push({
          corners: [place(from, -1, fence.hoehe), place(to, -1, fence.hoehe), place(to, 1, fence.hoehe), place(from, 1, fence.hoehe)],
          uv: [[s, 0], [t, 0], [t, fence.staerke], [s, fence.staerke]],
        })
      })
      if (fence.staerke > 0) {
        for (const end of [run[0]!, run.at(-1)!]) {
          parts.push({
            corners: [place(end, -1, 0), place(end, 1, 0), place(end, 1, fence.hoehe), place(end, -1, fence.hoehe)],
            uv: [[0, 0], [fence.staerke, 0], [fence.staerke, fence.hoehe], [0, fence.hoehe]],
          })
        }
      }
      way += length
    })
    group.add(solid(quads(parts, size), material))
  }
  return group
}

/** A neighbour with the look from the project. */
export function dressedNeighbour(n: Neighbour, look: Surroundings['gebaeude'][number], looks: Looks) {
  const group = new THREE.Group()
  const { outline, top, ground } = n
  const roof = look.dach
  const eaves = ground + (roof?.traufe ?? (top - ground) * 0.6)
  const ridgeEdge = (roof?.first_kante ?? 1) - 1
  // Mistakes in the description are reported; here they only cost the shape of the roof.
  const pitched = roof?.form === 'satteldach' && eaves < top && ridgeEdge < outline.length
  const shape = pitched ? gable(outline, ridgeEdge, eaves, top, roof.ueberstand) : null
  // Images read from left to right as seen from outside.
  const mirrored = signedArea(outline) < 0

  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]!
    const length = distance(a, b)
    if (length === 0) return
    const side = look.seiten.find((s) => s.kante === i + 1)
    const { material, size } = side
      ? looks.dress({ farbe: side.farbe ?? look.farbe, textur: side.textur }, 0xcfcac2, 'sideways')
      : looks.dress(look, 0xcfcac2)
    material.side = THREE.DoubleSide
    const upper = shape?.walls[i]!.top ?? [[0, top], [length, top]]
    const bottom = n.base - 0.3
    const face = new THREE.ShapeGeometry(
      new THREE.Shape([[0, bottom], [length, bottom], ...[...upper].reverse()].map(([s, z]) => new THREE.Vector2(s, z))),
    )
    const [position, uv] = [face.getAttribute('position'), face.getAttribute('uv')]
    for (let k = 0; k < position.count; k++) {
      const s = position.getX(k)
      uv.setXY(k, (mirrored ? length - s : s) / size[0], (position.getY(k) - ground) / size[1])
    }
    const wall = solid(face, material)
    wall.position.set(a[0], 0, -a[1])
    wall.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0])
    group.add(wall)
  })

  const cover = looks.dress(roof ?? {}, pitched ? 0x4a4644 : 0x8f8f8c)
  cover.material.side = THREE.DoubleSide
  if (shape) group.add(...shape.roof.map((face) => roofPlane(face, cover)))
  else {
    const lid = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(-Math.PI / 2)
    const place = solid(lid, cover.material)
    place.position.y = top
    group.add(place)
  }
  return group
}

function roofPlane(face: Vec3[], { material, size }: Dressed) {
  const THICK = 0.18
  const upper = face.map(([x, y, z]): Vec3 => [x, y, z + THICK])
  const [a, b, c] = face as [Vec3, Vec3, Vec3]
  const long = Math.hypot(b[0] - a[0], b[1] - a[1])
  const slope = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2])
  const group = new THREE.Group()
  group.add(solid(quads([{ corners: upper, uv: [[0, 0], [long, 0], [long, slope], [0, slope]] }], size), material))
  const none: Vec2[] = [[0, 0], [0, 0], [0, 0], [0, 0]]
  const edges = face.map((p, i) => {
    const next = (i + 1) % 4
    return { corners: [p, face[next]!, upper[next]!, upper[i]!], uv: none }
  })
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 1, side: THREE.DoubleSide })
  group.add(solid(quads([{ corners: face, uv: none }, ...edges], [1, 1]), dark))
  return group
}

/** Repeatable, so a tree keeps its shape over every redraw. */
function dice(seed: string) {
  let state = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261)
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x6d2b79f5
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32
  }
}

export function trees(world: World, surroundings: Surroundings) {
  const group = new THREE.Group()
  const colours = { laub: 0x5e7a3a, kahl: 0x5b5048, nadel: 0x2f4630, busch: 0x6b5a48 }
  for (const tree of surroundings.baeume) {
    const random = dice(tree.id)
    const { hoehe: height, breite: width } = tree
    const wood = new THREE.MeshStandardMaterial({ color: 0x5b5048, roughness: 1 })
    const leaves = new THREE.MeshStandardMaterial({ color: tree.farbe ?? colours[tree.art], roughness: 1, flatShading: true })
    const place = new THREE.Group()
    place.position.copy(toView([...tree.ort, world.terrain(tree.ort) - 0.05]))
    place.rotation.y = random() * Math.PI * 2

    if (tree.art === 'kahl') place.add(solid(branches(height, width, random), leaves))
    else if (tree.art === 'nadel') {
      place.add(solid(new THREE.CylinderGeometry(height * 0.012, height * 0.022, height * 0.3, 6).translate(0, height * 0.15, 0), wood))
      const LAYERS = 7
      const cones = Array.from({ length: LAYERS }, (_, i) => {
        const part = i / LAYERS
        const size = height * 0.26
        return new THREE.ConeGeometry((width / 2) * (1 - part * 0.85) * (0.9 + random() * 0.2), size, 9)
          .rotateY(random() * 3)
          .translate(0, height * (0.1 + part * 0.74) + size / 2, 0)
      })
      place.add(solid(mergeGeometries(cones), leaves))
    } else {
      const trunk = tree.art === 'laub' ? height * 0.3 : 0
      if (trunk) place.add(solid(new THREE.CylinderGeometry(height * 0.015, height * 0.025, trunk * 1.5, 6).translate(0, trunk * 0.75, 0), wood))
      const crown = height - trunk
      const blobs = Array.from({ length: 40 }, (_, i) => {
        const turn = i * 2.4
        const out = Math.sqrt((i + 0.5) / 40) * width * 0.38
        const size = 0.24 + random() * 0.14
        // Lower towards the rim, so the crown gets round.
        const room = 1 - out / (width * 0.62)
        return new THREE.IcosahedronGeometry(1, 1)
          .scale(width * 0.5 * size, crown * 0.5 * size, width * 0.5 * size)
          .translate(Math.cos(turn) * out, trunk + crown * (0.5 + (random() - 0.5) * 0.75 * room), Math.sin(turn) * out)
      })
      place.add(solid(mergeGeometries(blobs), leaves))
    }
    group.add(place)
  }
  return group
}

/** Bare branches: every branch splits until the twigs are thin. */
function branches(height: number, width: number, random: () => number) {
  const parts: THREE.BufferGeometry[] = []
  const up = new THREE.Vector3(0, 1, 0)
  const grow = (from: THREE.Vector3, way: THREE.Vector3, length: number, thick: number, level: number) => {
    const turn = new THREE.Quaternion().setFromUnitVectors(up, way)
    parts.push(
      new THREE.CylinderGeometry(thick * 0.65, thick, length, level < 2 ? 6 : 3, 1, true)
        .translate(0, length / 2, 0).applyQuaternion(turn).translate(from.x, from.y, from.z),
    )
    if (level === 5) return
    const end = from.clone().addScaledVector(way, length)
    const first = random() * 6.3
    const count = level === 0 ? 5 : 3
    for (let i = 0; i < count; i++) {
      const around = first + (i * 2 * Math.PI) / count
      const spread = 0.5 + random() * 0.6
      const out = new THREE.Vector3(Math.cos(around) * spread, 0, Math.sin(around) * spread)
      grow(end, way.clone().add(out).add(new THREE.Vector3(0, 0.15, 0)).normalize(), length * (0.62 + random() * 0.2), thick * 0.6, level + 1)
    }
  }
  grow(new THREE.Vector3(), up.clone(), 1, 0.07, 0)
  const all = mergeGeometries(parts)
  all.computeBoundingBox()
  const box = all.boundingBox!
  const wide = Math.max(box.max.x - box.min.x, box.max.z - box.min.z)
  return all.scale(width / wide, height / box.max.y, width / wide)
}

const FAR = 400

/** Sky and photos of the distance. Moves along with the viewer, so it never comes closer. */
export function sky(surroundings: Surroundings, looks: Looks): THREE.Group | null {
  const description = surroundings.himmel
  if (!description) return null
  const group = new THREE.Group()
  const dome = new THREE.SphereGeometry(FAR, 32, 24)
  const [high, low] = [new THREE.Color(description.oben), new THREE.Color(description.unten)]
  const position = dome.getAttribute('position')
  const colours: number[] = []
  for (let i = 0; i < position.count; i++) {
    const part = Math.max(0, position.getY(i) / FAR)
    colours.push(...low.clone().lerp(high, Math.min(1, part * 1.6)).toArray())
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
  const flat = { depthWrite: false, fog: false, toneMapped: false }
  group.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, ...flat })))

  description.bilder.forEach((picture, order) => {
    const image = looks.image(picture.id, 'none')
    image?.then(
      (map) => {
        const { width, height } = map.image as HTMLImageElement
        const radius = FAR * 0.95
        const tall = (radius * THREE.MathUtils.degToRad(picture.breite) * height) / width
        const STEPS = 48
        // Below the picture its last row goes on, so no gap shows where the ground ends.
        const rows = [[-1, 0], [0, 1]] as const
        const parts = rows.flatMap(([from, to]) => Array.from({ length: STEPS }, (_, i) => {
          const corner = (step: number, up: number): Vec3 => {
            const compass = THREE.MathUtils.degToRad(picture.richtung + (step / STEPS - 0.5) * picture.breite)
            return [Math.sin(compass) * radius, Math.cos(compass) * radius, (up - 1 + picture.horizont) * tall]
          }
          return {
            corners: [corner(i, from), corner(i + 1, from), corner(i + 1, to), corner(i, to)],
            uv: [[i / STEPS, 0], [(i + 1) / STEPS, 0], [(i + 1) / STEPS, to], [i / STEPS, to]] as Vec2[],
          }
        }))
        const material = new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, ...flat })
        const mesh = new THREE.Mesh(quads(parts, [1, 1]), material)
        mesh.renderOrder = order - description.bilder.length
        group.add(mesh)
      },
      (error: unknown) => console.error(error),
    )
  })
  return group
}
