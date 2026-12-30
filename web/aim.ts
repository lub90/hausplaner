import * as THREE from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { isPassage, wallShapes, worldToHouse } from '../kern/house.ts'
import { floorPart } from '../kern/pins.ts'
import { contains, type Vec3 } from '../kern/plane.ts'
import type { World } from '../kern/walk.ts'
import type { Built } from './scene.ts'

// Finds the surface and the element of the house under the pointer, and what hides a place. All in the axes of the view.

export interface Hit {
  point: THREE.Vector3
  /** Id of the element, or null for the ground and everything that is not part of the house. */
  part: string | null
  distance: number
}

/** A place counts as seen when the surface it lies on is met this much before it. */
const TOLERANCE = 0.05
/** How far the ground is looked for, and in which steps. */
const [FAR, STEP] = [100, 0.25]

const toModel = ({ x, y, z }: THREE.Vector3): Vec3 => [x, -z, y]

/** The element something was drawn for. */
function partOf(shown: THREE.Object3D | null): { id: string; floor: boolean } | null {
  let found: { id: string; floor: boolean } | null = null
  for (let at = shown; at; at = at.parent) {
    // Neighbours have ids of their own.
    if (at.userData.foreign) return null
    if (!found && typeof at.userData.part === 'string') found = { id: at.userData.part, floor: at.userData.floor === true }
  }
  return found
}

export class Aim {
  readonly #world: World
  readonly #solid: MeshBVH | null
  /** Which mesh a triangle came from: the first triangle of each. */
  readonly #starts: number[] = []
  readonly #meshes: THREE.Mesh[] = []
  readonly #glass: THREE.Mesh[]
  /** Doors stand open; their openings are filled only for the pointer. */
  readonly #doors = new THREE.Group()
  readonly #caster = new THREE.Raycaster()

  constructor(world: World, built: Pick<Built, 'group' | 'grounds' | 'glass'>) {
    this.#world = world
    this.#glass = built.glass
    built.group.updateMatrixWorld(true)
    const positions: number[] = []
    const skipped = new Set<THREE.Object3D>([...built.grounds, ...built.glass])
    const p = new THREE.Vector3()
    built.group.traverse((part) => {
      if (!(part instanceof THREE.Mesh) || skipped.has(part) || part.userData.unlit) return
      // Images with gaps, such as wire fences, hide nothing.
      if ([part.material].flat().some((m: THREE.Material) => m.alphaTest > 0)) return
      this.#starts.push(positions.length / 9)
      this.#meshes.push(part)
      const geometry = part.geometry as THREE.BufferGeometry
      const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()]
      const count = index?.count ?? position.count
      for (let i = 0; i < count; i++) {
        p.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(part.matrixWorld)
        positions.push(p.x, p.y, p.z)
      }
    })
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    // `indirect`: the triangles keep their order, which tells their mesh.
    this.#solid = positions.length ? new MeshBVH(geometry, { indirect: true }) : null
    this.#fillDoors()
  }

  #fillDoors() {
    const { house } = this.#world
    if (!house) return
    const { lage } = house
    this.#doors.position.set(lage.bezugspunkt[0], lage.ok_eg_nn, -lage.bezugspunkt[1])
    this.#doors.rotation.y = (lage.drehung * Math.PI) / 180
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
    for (const { wall, storey, openings } of wallShapes(house)) {
      const line = new THREE.Group()
      line.position.set(wall.von[0], storey.hoehe_ok, -wall.von[1])
      line.rotation.y = Math.atan2(wall.bis[1] - wall.von[1], wall.bis[0] - wall.von[0])
      for (const o of openings) {
        if (!isPassage(o) && o.art === 'fenster') continue
        const door = new THREE.Mesh(new THREE.PlaneGeometry(o.breite, o.hoehe), material)
        door.position.set(o.abstand + o.breite / 2, o.bruestung + o.hoehe / 2, 0)
        door.userData.part = o.id
        line.add(door)
      }
      this.#doors.add(line)
    }
    this.#doors.updateMatrixWorld(true)
  }

  /** The first surface along the ray; glass and open doors count as one. */
  hit(ray: THREE.Ray): Hit | null {
    this.#caster.ray.copy(ray)
    const clear = this.#caster.intersectObjects([...this.#glass, ...this.#doors.children], true)[0]
    const solid = this.#solid?.raycastFirst(ray, THREE.DoubleSide) ?? null
    const first = Math.min(clear?.distance ?? Infinity, solid?.distance ?? Infinity)
    const ground = this.#ground(ray, Math.min(first, FAR))
    if (ground) return { ...ground, part: null }
    if (clear && clear.distance === first) return { point: clear.point, part: partOf(clear.object)?.id ?? null, distance: first }
    if (!solid) return null
    const { point, distance } = solid
    return { point, part: this.#partAt(solid.faceIndex!, point, solid.face!.normal), distance }
  }

  /** Whether nothing but glass lies between. The ground does not count. */
  sees(eye: THREE.Vector3, place: THREE.Vector3): boolean {
    const way = place.clone().sub(eye)
    const far = way.length() - TOLERANCE
    return far <= 0 || !this.#solid?.raycastFirst(new THREE.Ray(eye, way.normalize()), THREE.DoubleSide, 0, far)
  }

  #partAt(triangle: number, point: THREE.Vector3, normal: THREE.Vector3): string | null {
    const next = this.#starts.findIndex((start) => start > triangle)
    const part = partOf(this.#meshes.at(next < 0 ? -1 : next - 1)!)
    const { house } = this.#world
    if (!part || !house) return null
    if (!part.floor || normal.y < 0.5) return part.id
    const [x, y] = toModel(point)
    return floorPart(house, part.id, worldToHouse(house.lage, [x, y]))
  }

  /** The ground is cut out by the shader only, so it is calculated instead of met. */
  #ground(ray: THREE.Ray, far: number): { point: THREE.Vector3; distance: number } | null {
    const { terrain, pits } = this.#world
    const place = new THREE.Vector3()
    const above = (distance: number) => {
      const [x, y, z] = toModel(ray.at(distance, place))
      return z - terrain([x, y])
    }
    let before = above(0)
    for (let at = 0; at < far; ) {
      const next = Math.min(far, at + STEP)
      const now = above(next)
      if (before > 0 && now <= 0) {
        let [low, high] = [at, next]
        for (let i = 0; i < 20; i++) {
          const half = (low + high) / 2
          if (above(half) > 0) low = half
          else high = half
        }
        const point = ray.at(high, new THREE.Vector3())
        const [x, y, z] = toModel(point)
        // On a surface that lies on the ground, the surface is meant.
        if (high < far - 0.001 && !pits.some((pit) => z > pit.below && contains(pit.outline, [x, y]))) return { point, distance: high }
      }
      before = now
      at = next
    }
    return null
  }

  dispose() {
    this.#doors.traverse((part) => {
      if (part instanceof THREE.Mesh) part.geometry.dispose()
    })
  }
}
