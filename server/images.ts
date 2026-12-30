import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { texts } from './texts.ts'

const MAX_BYTES = 10 * 1024 * 1024
/** A small file can hold a huge picture that would use up the memory of the browser. */
const MAX_PIXELS = 8192
/** Enough for the size of a JPEG behind the notes a camera puts in front. */
const HEAD = 256 * 1024

interface Picture {
  type: string
  width: number
  height: number
}

/** By content, because a name can claim anything. SVG is left out on purpose: it can carry scripts. */
function picture(data: Buffer): Picture | null {
  const starts = (text: string, at = 0) => data.toString('latin1', at, at + text.length) === text
  if (starts('\x89PNG\r\n\x1a\n') && data.length >= 24) {
    return { type: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
  }
  if (starts('\xff\xd8\xff')) return jpeg(data)
  if (starts('RIFF') && starts('WEBP', 8) && data.length >= 30) return webp(data, data.toString('latin1', 12, 16))
  return null
}

/** Walks over the blocks up to the one with the size. */
function jpeg(data: Buffer): Picture | null {
  let at = 2
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1]!
    if (marker === 0xff) {
      at++
      continue
    }
    // These have no length or come after the size: whoever reads one here would jump past the real size.
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xda)) return null
    // C4, C8 and CC are in the range of the size blocks, but hold tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { type: 'image/jpeg', width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) }
    }
    at += 2 + data.readUInt16BE(at + 2)
  }
  return null
}

function webp(data: Buffer, kind: string): Picture | null {
  const type = 'image/webp'
  if (kind === 'VP8 ') return { type, width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff }
  if (kind === 'VP8X') return { type, width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 }
  if (kind !== 'VP8L') return null
  const bits = data.readUInt32LE(21)
  return { type, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
}

export interface ImageFile {
  type: string
  size: number
  changed: number
  pixels: number
  data: Buffer
}

/** Checks and reads through one handle, so the file cannot change its nature in between. */
export async function readImage(path: string, part: 'head' | 'all'): Promise<ImageFile> {
  // Without waiting: a pipe in place of the file must not stop the program.
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await file.stat()
    if (!info.isFile()) throw new Error(texts.noImage)
    if (info.size > MAX_BYTES) throw new Error(texts.imageTooLarge)
    const buffer = Buffer.alloc(part === 'head' ? Math.min(HEAD, info.size) : info.size)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length)
      if (bytesRead === 0) break
      length += bytesRead
    }
    const data = buffer.subarray(0, length)
    const found = picture(data.subarray(0, HEAD))
    if (!found) throw new Error(texts.noImage)
    if (Math.max(found.width, found.height) > MAX_PIXELS) throw new Error(texts.tooManyPixels(MAX_PIXELS))
    return { type: found.type, size: info.size, changed: info.mtimeMs, pixels: found.width * found.height, data }
  } finally {
    await file.close()
  }
}
