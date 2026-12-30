import * as THREE from 'three'
import type { Surroundings } from '../kern/schema.ts'

export interface Look {
  textur?: string | undefined
  farbe?: string | undefined
}

/** An upright image repeats sideways only; above and below, its last row goes on. */
export type Repeat = 'all' | 'sideways' | 'none'

/** Images by address. They outlive a redraw, so only changed ones are loaded again. */
export class TextureStore {
  #loaded = new Map<string, Promise<THREE.Texture>>()

  get(url: string, repeat: Repeat): Promise<THREE.Texture> {
    const key = `${repeat} ${url}`
    let texture = this.#loaded.get(key)
    if (!texture) {
      texture = new THREE.TextureLoader().loadAsync(url).then((map) => {
        map.colorSpace = THREE.SRGBColorSpace
        map.wrapS = repeat === 'none' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
        map.wrapT = repeat === 'all' ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
        map.anisotropy = 8
        map.userData.kept = true
        return map
      })
      // Tried again on the next redraw.
      texture.catch(() => this.#loaded.delete(key))
      this.#loaded.set(key, texture)
    }
    return texture
  }

  /** Frees images the project no longer uses. */
  keepOnly(urls: string[]) {
    for (const [key, texture] of this.#loaded) {
      if (urls.includes(key.slice(key.indexOf(' ') + 1))) continue
      this.#loaded.delete(key)
      texture.then((map) => map.dispose()).catch(() => {})
    }
  }
}

export interface Dressed {
  material: THREE.MeshStandardMaterial
  /** Metres that one image covers. */
  size: [number, number]
}

/** Turns looks into materials. A material starts in its plain colour and gets the image when it is there. */
export class Looks {
  readonly #textures: Map<string, Surroundings['texturen'][number]>
  readonly #images: Record<string, string>
  readonly #store: TextureStore
  readonly #onImage: () => void

  constructor(surroundings: Surroundings | null, images: Record<string, string>, store: TextureStore, onImage = () => {}) {
    this.#onImage = onImage
    this.#images = images
    this.#store = store
    this.#textures = new Map(surroundings?.texturen.map((t) => [t.id, t]))
  }

  image(id: string, repeat: Repeat): Promise<THREE.Texture> | null {
    return Object.hasOwn(this.#images, id) ? this.#store.get(this.#images[id]!, repeat) : null
  }

  dress(look: Look, colour: THREE.ColorRepresentation, repeat: Repeat = 'all'): Dressed {
    const material = new THREE.MeshStandardMaterial({ color: look.farbe ?? colour, roughness: 0.95 })
    // The light is reflected in the plain colour, also under an image.
    material.userData.reflects = material.color.clone()
    const texture = look.textur === undefined ? undefined : this.#textures.get(look.textur)
    if (texture) {
      this.image(texture.id, repeat)?.then(
        (map) => {
          material.map = map
          material.color.set(0xffffff)
          material.needsUpdate = true
          // Not gone, only made anew: three.js keeps a copy for the shadow, which knows nothing of the image yet.
          material.dispose()
          this.#onImage()
        },
        // The plain colour stays.
        (error: unknown) => console.error(error),
      )
    }
    return { material, size: texture ? [texture.breite, texture.hoehe] : [1, 1] }
  }
}
