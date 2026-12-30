import type { Vec3 } from './plane.ts'
import { directionOf, type SunPosition } from './sun.ts'

// Daylight outside. Illuminance in klx, luminance in kcd/m².
// Amounts: IES recommended practice for daylight (after Gillette and Pierpoint). Distribution: CIE overcast and CIE clear sky.

export const SKIES = ['sonnig', 'bewoelkt'] as const
export type SkyKind = (typeof SKIES)[number]

/** Overcast sky used where the sun's position is unknown: the usual reference for daylight factors. */
export const REFERENCE = 10

export interface Sky {
  kind: SkyKind
  /** On a surface that faces the sun. Null: no direct sun. */
  sun: { direction: Vec3; illuminance: number } | null
  /** On open level ground, from the sky alone. */
  horizontal: number
  /** Of the sky in a direction above the horizon, given as a unit vector. */
  luminance(direction: Vec3): number
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** CIE overcast sky; its light on level ground is 7π/9 of the luminance overhead. */
const overcast = (horizontal: number): Sky => {
  const overhead = (horizontal * 9) / (7 * Math.PI)
  return { kind: 'bewoelkt', sun: null, horizontal, luminance: ([, , z]) => (overhead * (1 + 2 * Math.max(0, z))) / 3 }
}

function clear(position: SunPosition): Sky {
  const direction = directionOf(position)
  const height = direction[2]
  const horizontal = 0.8 + 15.5 * Math.sqrt(height)
  /** CIE clear sky, not yet scaled. */
  const shape = (d: Vec3) => {
    const cos = Math.min(1, Math.max(-1, dot(d, direction)))
    return (1 - Math.exp(-0.32 / Math.max(1e-3, d[2]))) * (0.91 + 10 * Math.exp(-3 * Math.acos(cos)) + 0.45 * cos * cos)
  }
  let sum = 0
  const [rings, sectors] = [90, 120]
  for (let i = 0; i < rings; i++) {
    // Rings of equal light on level ground, so every step counts the same.
    const z = Math.sqrt((i + 0.5) / rings)
    const flat = Math.sqrt(1 - z * z)
    for (let k = 0; k < sectors; k++) {
      const angle = ((k + 0.5) / sectors) * 2 * Math.PI
      sum += shape([flat * Math.sin(angle), flat * Math.cos(angle), z])
    }
  }
  const scale = horizontal / ((sum * Math.PI) / (rings * sectors))
  return {
    kind: 'sonnig',
    sun: { direction, illuminance: 127.5 * Math.exp(-0.21 / height) },
    horizontal,
    luminance: (d) => scale * shape(d),
  }
}

/** `position` null: unknown. Then there is no sunshine, because nobody could say from where. */
export function skyLight(kind: SkyKind, position: SunPosition | null): Sky {
  if (!position) return overcast(REFERENCE)
  if (position.altitude <= 0) return { kind, sun: null, horizontal: 0, luminance: () => 0 }
  return kind === 'sonnig' ? clear(position) : overcast(0.3 + 21 * directionOf(position)[2])
}
