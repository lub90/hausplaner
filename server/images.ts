import { open } from 'node:fs/promises'
import { texts } from './texts.ts'

const MAX_BYTES = 10 * 1024 * 1024
const HEAD = 12

/** By content, because a name can claim anything. SVG is left out on purpose: it can carry scripts. */
function imageType(head: Buffer): string | null {
  const text = head.toString('latin1')
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp'
  return null
}

export interface ImageFile {
  type: string
  size: number
  changed: number
  data: Buffer
}

/** Checks and reads through one handle, so the file cannot change its nature in between. */
export async function readImage(path: string, part: 'head' | 'all'): Promise<ImageFile> {
  const file = await open(path, 'r')
  try {
    const { size, mtimeMs } = await file.stat()
    if (size > MAX_BYTES) throw new Error(texts.imageTooLarge)
    const buffer = Buffer.alloc(part === 'head' ? HEAD : size)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length)
      if (bytesRead === 0) break
      length += bytesRead
    }
    const data = buffer.subarray(0, length)
    const type = imageType(data.subarray(0, HEAD))
    if (!type) throw new Error(texts.noImage)
    return { type, size, changed: mtimeMs, data }
  } finally {
    await file.close()
  }
}
