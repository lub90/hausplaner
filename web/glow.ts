import * as THREE from 'three'
import type { PlacedLamp } from '../kern/lamps.ts'
import type { Vec3 } from '../kern/plane.ts'
import type { Lamp } from '../kern/schema.ts'

// The shining bodies of lamps as sources of light. Coordinates of three.js, light in klm.

type Face = 'below' | 'above' | 'around' | 'front' | 'sides'

/** Only plain data, so that it can be sent to a worker. */
export interface Glow {
  /** Middle of the shining body. */
  at: Vec3
  /** Unit vectors along its width and towards its front; it always stands upright. */
  side: Vec3
  front: Vec3
  width: number
  depth: number
  height: number
  /** A cylinder; otherwise a box. */
  round: boolean
  /** Faces that give off light. */
  faces: Face[]
  klm: number
  colour: Vec3
}

/** What sits at a ceiling or wall gives no light there: all of it goes into the room. */
const FACES: Record<Lamp['art'], Face[]> = {
  decke: ['below', 'around'],
  pendel: ['below', 'above', 'around'],
  spot: ['below'],
  wand: ['below', 'above', 'front', 'sides'],
  stehlampe: ['below', 'above', 'around'],
  tischlampe: ['below', 'above', 'around'],
}

/** How much of a tint the eye takes away. */
const ADAPTED = 0.5

/** Colour of a black body, half adapted, with a brightness of 1. Planckian locus after Kim et al.; below 1667 K it stays the same. */
export function lampColour(kelvin: number): Vec3 {
  const t = 1000 / Math.max(1667, kelvin)
  const x = t >= 0.25
    ? ((-0.2661239 * t - 0.2343589) * t + 0.8776956) * t + 0.17991
    : ((-3.0258469 * t + 2.1070379) * t + 0.2226347) * t + 0.24039
  const y = t >= 1 / 2.222
    ? ((-1.1063814 * x - 1.3481102) * x + 2.18555832) * x - 0.20219683
    : t >= 0.25
      ? ((-0.9549476 * x - 1.37418593) * x + 2.09137015) * x - 0.16748867
      : ((3.081758 * x - 5.8733867) * x + 3.75112997) * x - 0.37001483
  const [X, Z] = [x / y, (1 - x - y) / y]
  const colour = [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z].map((v) => Math.max(0, v) ** (1 - ADAPTED))
  const brightness = 0.2126 * colour[0]! + 0.7152 * colour[1]! + 0.0722 * colour[2]!
  return colour.map((v) => v / brightness) as Vec3
}

/** In coordinates of the house. */
export function glowOf({ lamp, storey, at, parts }: PlacedLamp): Glow {
  const { width, depth, bottom, top, round } = parts.find((p) => p.shines)!
  const turn = (lamp.drehung * Math.PI) / 180
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return {
    at: [at[0], storey.hoehe_ok + (bottom + top) / 2, -at[1]], side: [c, 0, -s], front: [s, 0, c],
    width, depth, height: top - bottom, round, faces: FACES[lamp.art], klm: lamp.lumen / 1000, colour: lampColour(lamp.kelvin),
  }
}

/** Taken to where `matrix` puts it; it may turn around the upright only. */
export function moved(glow: Glow, matrix: THREE.Matrix4): Glow {
  const turned = (v: Vec3) => new THREE.Vector3(...v).transformDirection(matrix).toArray() as Vec3
  return { ...glow, at: new THREE.Vector3(...glow.at).applyMatrix4(matrix).toArray() as Vec3, side: turned(glow.side), front: turned(glow.front) }
}

/** All shining bodies of a scene, where they stand; its matrices have to be up to date. */
export function glowsOf(group: THREE.Object3D): Glow[] {
  const glows: Glow[] = []
  group.traverse((part) => {
    const glow = part.userData.lamp?.glow as Glow | undefined
    // The lamp itself is turned as well; its glow only needs the way from the house.
    if (glow) glows.push(moved(glow, part.parent!.matrixWorld))
  })
  return glows
}

const area = ({ width, depth, height, round }: Glow, face: Face) => {
  if (face === 'around') return Math.PI * width * height
  if (face === 'front') return width * height
  if (face === 'sides') return 2 * depth * height
  return round ? (Math.PI * width * depth) / 4 : width * depth
}

/** Surface that gives off light, in m². */
export const surface = (glow: Glow) => glow.faces.reduce((sum, face) => sum + area(glow, face), 0)

/** In kcd/m², the same from everywhere. */
export const luminance = (glow: Glow) => glow.klm / surface(glow) / Math.PI

/** Point on the shining surface and direction it faces; `s` and `t` from 0 to 1 cover the surface evenly. */
export function spotOn(glow: Glow, s: number, t: number, point: THREE.Vector3, normal: THREE.Vector3) {
  let left = s * surface(glow)
  const last = glow.faces.at(-1)!
  const face = glow.faces.find((f) => f === last || left < area(glow, f) || ((left -= area(glow, f)), false))!
  const a = Math.min(1, left / area(glow, face))
  const { width, depth, height, round } = glow
  // Across, up and to the front.
  if (face === 'around') {
    const angle = 2 * Math.PI * a
    normal.set(Math.cos(angle), 0, Math.sin(angle))
    point.set((normal.x * width) / 2, (t - 0.5) * height, (normal.z * depth) / 2)
  } else if (face === 'front') {
    normal.set(0, 0, 1)
    point.set((a - 0.5) * width, (t - 0.5) * height, depth / 2)
  } else if (face === 'sides') {
    const right = a >= 0.5
    normal.set(right ? 1 : -1, 0, 0)
    point.set((normal.x * width) / 2, (t - 0.5) * height, ((a * 2) % 1 - 0.5) * depth)
  } else {
    normal.set(0, face === 'above' ? 1 : -1, 0)
    const [r, angle] = [Math.sqrt(a) / 2, 2 * Math.PI * t]
    if (round) point.set(r * Math.cos(angle) * width, (normal.y * height) / 2, r * Math.sin(angle) * depth)
    else point.set((a - 0.5) * width, (normal.y * height) / 2, (t - 0.5) * depth)
  }
  for (const v of [point, normal]) {
    const [x, y, z] = [v.x, v.y, v.z]
    v.set(x * glow.side[0] + z * glow.front[0], y, x * glow.side[2] + z * glow.front[2])
  }
  point.set(point.x + glow.at[0], point.y + glow.at[1], point.z + glow.at[2])
}
