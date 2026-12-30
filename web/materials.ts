import * as THREE from 'three'
import type { Material } from '../kern/schema.ts'
import type { Dressed, Looks } from './looks.ts'

interface Laying {
  /** Length and height of one piece in metres, joint included. */
  piece: [number, number]
  /** How far each row is shifted, in shares of a piece. After the last row it starts again. */
  shifts: number[]
  joint: number
}
const LAYINGS: Record<Exclude<Material['muster'], 'glatt'>, Laying> = {
  dielen: { piece: [1.8, 0.14], shifts: [0, 1 / 3, 2 / 3], joint: 0.003 },
  fliesen: { piece: [0.6, 0.3], shifts: [0], joint: 0.004 },
  ziegel: { piece: [0.25, 0.07], shifts: [0, 0.5], joint: 0.01 },
}
/** Slightly different rows look less printed. */
const TONES = [1, 0.95, 0.98]
const JOINT_TONE = 0.65
const COLUMNS = 512
const ROW = 128

export interface PatternPicture {
  data: Uint8Array
  width: number
  height: number
  /** Metres that it covers before it repeats. */
  size: [number, number]
}

/** Grey picture that darkens the colour of the material at the joints. */
export function patternPicture(muster: Material['muster'], masse?: [number, number]): PatternPicture | null {
  if (muster === 'glatt') return null
  const { piece, shifts, joint } = LAYINGS[muster]
  const [length, rowHeight] = masse ?? piece
  // Always visible, but never more than a small part of the piece.
  const pixels = (count: number, metres: number) => Math.min(Math.round(count * 0.08), Math.max(1, Math.round((joint / metres) * count)))
  const [across, up] = [pixels(COLUMNS, length), pixels(ROW, rowHeight)]
  const height = ROW * shifts.length
  const data = new Uint8Array(COLUMNS * height * 4)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / ROW)
    const shift = Math.round(shifts[row]! * COLUMNS)
    for (let x = 0; x < COLUMNS; x++) {
      const inJoint = y % ROW < up || (x - shift + COLUMNS) % COLUMNS < across
      const value = Math.round(255 * (inJoint ? JOINT_TONE : TONES[row]!))
      data.set([value, value, value, 255], (y * COLUMNS + x) * 4)
    }
  }
  return { data, width: COLUMNS, height, size: [length, rowHeight * shifts.length] }
}

/** The material of the house as three.js needs it. Both forms are made when they are first used. */
export class Finish {
  readonly #from: Material
  readonly #looks: Looks
  #dressed: Dressed | null = null
  #plain: THREE.MeshStandardMaterial | null = null

  constructor(from: Material, looks: Looks) {
    this.#from = from
    this.#looks = looks
  }

  /** Only the colour, for edges and furniture. */
  get plain(): THREE.MeshStandardMaterial {
    return (this.#plain ??= this.#looks.dress({ farbe: this.#from.farbe }, this.#from.farbe).material)
  }
  get material(): THREE.MeshStandardMaterial {
    return this.#dress().material
  }
  /** Metres that the picture covers. */
  get size(): [number, number] {
    return this.#dress().size
  }

  #dress(): Dressed {
    if (this.#dressed) return this.#dressed
    const { muster, masse, textur, farbe } = this.#from
    this.#dressed = this.#looks.dress(this.#from, farbe)
    const picture = textur === undefined ? patternPicture(muster, masse) : null
    if (picture) {
      const map = new THREE.DataTexture(picture.data, picture.width, picture.height)
      map.wrapS = map.wrapT = THREE.RepeatWrapping
      map.magFilter = THREE.LinearFilter
      map.minFilter = THREE.LinearMipmapLinearFilter
      map.generateMipmaps = true
      map.anisotropy = 8
      map.needsUpdate = true
      this.#dressed.material.map = map
      this.#dressed.size = picture.size
    }
    return this.#dressed
  }
}

/** Materials of the house by id. */
export function finishes(list: Material[], looks: Looks): (id: string | undefined) => Finish | undefined {
  const made = new Map(list.map((m) => [m.id, new Finish(m, looks)]))
  return (id) => (id === undefined ? undefined : made.get(id))
}
