import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

// Reads a PDF back for tests, with another library than the one that writes it. Millimetres from the top left corner.

const MM = 25.4 / 72
type Matrix = [number, number, number, number, number, number]
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
]

export interface DrawnPath {
  kind: 'line' | 'area' | 'other'
  dashed: boolean
  /** Colour of the filling, such as #ffffff. */
  fill: string
  /** One list of points for each move. */
  rings: [number, number][][]
}

export interface ReadPage {
  width: number
  height: number
  texts: string[]
  /** Where each text starts. */
  places: { text: string; x: number; y: number; width: number }[]
  paths: DrawnPath[]
}

export async function readPdf(file: Buffer) {
  const task = getDocument({ data: new Uint8Array(file) })
  const pdf = await task.promise
  const pages: ReadPage[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const [, , width, height] = page.view as [number, number, number, number]
    const { items } = await page.getTextContent()
    const places = items.flatMap((t) => ('str' in t && t.str.trim() ? [{ text: t.str, x: t.transform[4] * MM, y: (height - t.transform[5]) * MM, width: t.width * MM }] : []))
    const { fnArray, argsArray } = await page.getOperatorList()
    const paths: DrawnPath[] = []
    let now: { at: Matrix; dashed: boolean; fill: string } = { at: [1, 0, 0, 1, 0, 0], dashed: false, fill: '#000000' }
    const saved: (typeof now)[] = []
    fnArray.forEach((name, k) => {
      const args = argsArray[k]
      if (name === OPS.save) saved.push({ ...now })
      else if (name === OPS.restore) now = saved.pop()!
      else if (name === OPS.transform) now.at = times(now.at, args as Matrix)
      else if (name === OPS.setDash) now.dashed = args[0].length > 0
      else if (name === OPS.setFillRGBColor) now.fill = String(args[0])
      else if (name === OPS.constructPath) {
        const data = Object.values(args[1][0] as Record<string, number>)
        const rings: [number, number][][] = []
        for (let p = 0; p < data.length; ) {
          // 0 move, 1 line, 4 close; curves are never drawn here.
          const step = data[p]!
          if (step === 4) p += 1
          else if (step === 0 || step === 1) {
            const [a, b, c, d, e, f] = now.at
            const [x, y] = [data[p + 1]!, data[p + 2]!]
            const point: [number, number] = [(a * x + c * y + e) * MM, (height - (b * x + d * y + f)) * MM]
            if (step === 0) rings.push([point])
            else rings.at(-1)!.push(point)
            p += 3
          } else throw new Error(`Unknown step ${step}`)
        }
        paths.push({ kind: args[0] === OPS.stroke ? 'line' : args[0] === OPS.eoFillStroke ? 'area' : 'other', dashed: now.dashed, fill: now.fill, rings })
      }
    })
    pages.push({ width: width * MM, height: height * MM, texts: places.map((p) => p.text), places, paths })
  }
  const [preferences, { info }] = await Promise.all([pdf.getViewerPreferences(), pdf.getMetadata()])
  await task.destroy()
  return { pages, printScaling: (preferences as Map<string, unknown> | null)?.get('PrintScaling'), info: info as Record<string, unknown> }
}
