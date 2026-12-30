import * as THREE from 'three'
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh'
import { snaps, type Snap } from '../kern/measuring.ts'
import type { Vec2, Vec3 } from '../kern/plane.ts'

// Finds what the pointer meets, in the axes of the view (y up). The formulas are in kern/measuring.ts.

/** Edges between faces that meet at less than this angle belong to something round. */
const EDGE_ANGLE = 20
/** A place still counts as seen when the first surface lies this much before it. */
const TOLERANCE = 0.005
/** Places looked at before giving up; each costs a ray. */
const MOST = 12

export interface Hit {
  point: THREE.Vector3
  normal: THREE.Vector3
}
export interface Found extends Hit {
  kind: Snap['kind'] | 'free'
}
type Met = Hit & { mesh: THREE.Mesh; distance: number }

const array = (v: THREE.Vector3) => v.toArray() as Vec3

export class Surfaces {
  readonly #solid: THREE.Mesh[] = []
  readonly #glass: THREE.Mesh[] = []
  /** Without corners that attract the pointer. */
  readonly #free = new Set<THREE.Mesh>()
  readonly #edges = new Map<THREE.Mesh, [Vec3, Vec3][]>()
  readonly #caster = new THREE.Raycaster()

  constructor(group: THREE.Object3D, glass: readonly THREE.Mesh[] = []) {
    group.updateMatrixWorld(true)
    const collect = (part: THREE.Object3D, free: boolean) => {
      if (part.userData.measure === 'no') return
      free ||= part.userData.measure === 'freely'
      if (part instanceof THREE.Mesh) {
        ;(glass.includes(part) ? this.#glass : this.#solid).push(part)
        if (free) this.#free.add(part)
        // `indirect`: what is drawn and lit stays as it is.
        part.geometry.boundsTree ??= new MeshBVH(part.geometry, { indirect: true })
        part.raycast = acceleratedRaycast
      }
      for (const child of part.children) collect(child, free)
    }
    collect(group, false)
  }

  /** The first surface that is seen along the ray. Glass counts as one. */
  hit(ray: THREE.Ray): Hit | null {
    const met = this.#meet(ray, true)
    return met && { point: met.point, normal: met.normal }
  }

  /** Where a click sets a point. The first ray goes through the pointer, the others around it find things just beside it. */
  find([pointer, ...around]: THREE.Ray[], start: Hit | null, reach: number): Found | null {
    const hit = pointer && this.#meet(pointer, true)
    if (!hit) return null
    const meshes = new Set([hit.mesh, ...around.flatMap((ray) => this.#meet(ray, true)?.mesh ?? [])])
    const places = snaps(
      { from: array(pointer.origin), way: array(pointer.direction) },
      { point: array(hit.point), normal: array(hit.normal) },
      [...meshes].flatMap((mesh) => this.#edgesOf(mesh)),
      start && { point: array(start.point), normal: array(start.normal) },
      reach,
    )
    for (const { point, kind } of places.slice(0, MOST)) {
      const place = new THREE.Vector3(...point)
      const met = this.#meet(rayTo(pointer.origin, place), true)
      const far = pointer.origin.distanceTo(place)
      if (met && met.distance < far - TOLERANCE) continue
      // The plane of a surface goes on where the surface has ended.
      if (kind === 'square' && (!met || met.distance > far + TOLERANCE)) continue
      return { kind, point: place, normal: hit.normal }
    }
    return { kind: 'free', point: hit.point, normal: hit.normal }
  }

  /** Whether nothing but glass lies between. */
  sees(from: THREE.Vector3, place: THREE.Vector3): boolean {
    const met = this.#meet(rayTo(from, place), false)
    return !met || met.distance >= from.distanceTo(place) - TOLERANCE
  }

  #meet(ray: THREE.Ray, glass: boolean): Met | null {
    this.#caster.ray.copy(ray)
    for (const { object, point, distance, face } of this.#caster.intersectObjects(glass ? [...this.#solid, ...this.#glass] : this.#solid, false)) {
      const mesh = object as THREE.Mesh
      const leftOut = mesh.userData.leftOut as ((p: Vec2, height: number) => boolean) | undefined
      if (leftOut?.([point.x, -point.z], point.y)) continue
      const normal = face!.normal.clone().transformDirection(mesh.matrixWorld)
      if (normal.dot(ray.direction) > 0) normal.negate()
      return { mesh, point, normal, distance }
    }
    return null
  }

  #edgesOf(mesh: THREE.Mesh): [Vec3, Vec3][] {
    if (this.#free.has(mesh)) return []
    let edges = this.#edges.get(mesh)
    if (!edges) {
      const geometry = new THREE.EdgesGeometry(mesh.geometry, EDGE_ANGLE)
      const position = geometry.getAttribute('position')
      const at = (i: number) => array(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld))
      edges = Array.from({ length: position.count / 2 }, (_, i) => [at(2 * i), at(2 * i + 1)])
      geometry.dispose()
      this.#edges.set(mesh, edges)
    }
    return edges
  }
}

const rayTo = (from: THREE.Vector3, to: THREE.Vector3) => new THREE.Ray(from.clone(), to.clone().sub(from).normalize())
