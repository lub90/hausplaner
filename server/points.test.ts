import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { ProjectStore } from './load.ts'
import { PointWriter, type PointInput } from './points.ts'

let base: string
let root: string
const write = (file: string, content: string) => writeFileSync(join(root, file), content)
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const point = (id: string, more = '') =>
  `---\nid: ${id}\ntitel: Punkt ${id}\nstatus: offen\nmit: architekt\nprioritaet: hoch\nangelegt: 2026-01-31\n${more}---\nText`
const input = (change: Partial<PointInput> = {}): PointInput => ({
  titel: 'Neuer Punkt', status: 'offen', mit: ['statiker'], prioritaet: 'mittel', regeln: [], varianten: [], ort: null, text: 'Frage', ...change,
})
async function open() {
  const store = new ProjectStore(root)
  await store.reload()
  return { store, writer: new PointWriter(store) }
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'haus punkt ')))
  root = join(base, 'projekt')
  mkdirSync(join(root, 'varianten', 'a'), { recursive: true })
  mkdirSync(join(root, 'punkte'))
  write('projekt.json', JSON.stringify({ format: 1, name: 'Test', vertraulich: false, grundstueck: 'g.json' }))
  write('g.json', JSON.stringify(testPlot()))
  write('varianten/a/haus.json', JSON.stringify(testHouse()))
})
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

describe('loading', () => {
  it('loads points and conversations, sorted, and ignores other files', async () => {
    write('punkte/010-b.md', point('010'))
    write('punkte/002-a.md', point('002'))
    write('punkte/liste.txt', 'x')
    write('punkte/.versteckt.md', 'x')
    mkdirSync(join(root, 'gespraeche'))
    write('gespraeche/2026-01-01-a.md', '---\ndatum: 2026-01-01\nmit: architekt\npunkte: [002, 099]\n---\n')
    write('gespraeche/2026-02-01-a.md', '---\ndatum: 2026-02-01\nmit: architekt\n---\n')
    const { state } = (await open()).store
    expect(state.problems).toEqual([])
    expect(state.points.map((p) => [p.id, p.file, p.current])).toEqual([['002', 'punkte/002-a.md', true], ['010', 'punkte/010-b.md', true]])
    expect(state.talks.map((t) => t.datum)).toEqual(['2026-02-01', '2026-01-01'])
    expect(state.hints).toEqual([expect.stringMatching(/„099“/)])
  })

  it('counts missing folders as empty', async () => {
    rmSync(join(root, 'punkte'), { recursive: true })
    expect((await open()).store.state).toMatchObject({ points: [], talks: [], problems: [] })
  })

  it('keeps the last valid point and names file and field', async () => {
    write('punkte/001.md', point('001'))
    const { store } = await open()
    write('punkte/001.md', point('001').replace('offen', 'fertig'))
    await store.reload()
    expect(store.state.points).toMatchObject([{ id: '001', status: 'offen', current: false }])
    expect(store.state.problems).toEqual([{ file: 'punkte/001.md', messages: [expect.stringMatching(/^status: /)], kept: true }])
    rmSync(join(root, 'punkte/001.md'))
    await store.reload()
    expect(store.state).toMatchObject({ points: [], problems: [] })
  })

  it('reports a number that is used twice', async () => {
    write('punkte/001-a.md', point('001'))
    write('punkte/001-b.md', point('001'))
    const { state } = (await open()).store
    expect(state.points.map((p) => p.file)).toEqual(['punkte/001-a.md'])
    expect(state.problems).toMatchObject([{ file: 'punkte/001-b.md', messages: [expect.stringMatching(/„001“.*punkte\/001-a\.md/)] }])
  })

  it('does not follow a folder out of the project', async () => {
    rmSync(join(root, 'punkte'), { recursive: true })
    mkdirSync(join(base, 'fremd'))
    writeFileSync(join(base, 'fremd', '001.md'), point('001'))
    symlinkSync(join(base, 'fremd'), join(root, 'punkte'), 'junction')
    const { store, writer } = await open()
    expect(store.state.points).toEqual([])
    expect(store.state.problems[0]!.messages[0]).toMatch(/aus dem Projektordner hinaus/)
    await expect(writer.save(null, null, input())).rejects.toThrow(/aus dem Projektordner hinaus/)
    expect(readdirSync(join(base, 'fremd'))).toEqual(['001.md'])
  })
})

describe('saving', () => {
  it('creates a point with the next number and today as date', async () => {
    write('punkte/007-x.md', point('007'))
    const { store, writer } = await open()
    const { file, id } = await writer.save(null, null, input({ titel: 'Höhe: Kniestock & Öffnung?' }))
    expect([file, id]).toEqual(['punkte/008-hoehe-kniestock-oeffnung.md', '008'])
    await store.reload()
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    expect(store.state.points[1]).toMatchObject({ id: '008', titel: 'Höhe: Kniestock & Öffnung?', angelegt: today, text: 'Frage', mit: ['statiker'] })
  })

  it('starts with 001 and creates the folder', async () => {
    rmSync(join(root, 'punkte'), { recursive: true })
    const { writer } = await open()
    expect((await writer.save(null, null, input({ titel: '???' }))).file).toBe('punkte/001-punkt.md')
  })

  it('never reuses the number of a file that is faulty', async () => {
    write('punkte/004-kaputt.md', 'x')
    expect((await (await open()).writer.save(null, null, input())).id).toBe('005')
  })

  it('gives different numbers to points created at the same time', async () => {
    const { writer } = await open()
    const saved = await Promise.all(Array.from({ length: 5 }, () => writer.save(null, null, input())))
    expect(new Set(saved.map((s) => s.id)).size).toBe(5)
    expect(readdirSync(join(root, 'punkte'))).toHaveLength(5)
  })

  it('makes one line of a title and a short file name of a long one', async () => {
    const { store, writer } = await open()
    const { file } = await writer.save(null, null, input({ titel: `a\nid: 9 ${'lang '.repeat(60)}` }))
    expect(file.length).toBeLessThan(60)
    await store.reload()
    expect(store.state.points[0]!.titel).toMatch(/^a id: 9 lang/)
  })

  it('edits a point and keeps number, date, comments and unknown fields', async () => {
    write('punkte/001-x.md', point('001', 'intern: bleibt # so\n'))
    const { store, writer } = await open()
    const [old] = store.state.points
    await writer.save(old!.file, old!.revision, input({ titel: 'Anders', status: 'geklaert', text: 'neu' }))
    await store.reload()
    expect(store.state.points[0]).toMatchObject({ id: '001', angelegt: '2026-01-31', titel: 'Anders', status: 'geklaert', text: 'neu' })
    expect(read('punkte/001-x.md')).toContain('intern: bleibt # so')
    expect(readdirSync(join(root, 'punkte'))).toEqual(['001-x.md'])
  })

  it('does not overwrite a file that changed meanwhile, or that is gone', async () => {
    write('punkte/001.md', point('001'))
    const { store, writer } = await open()
    const [old] = store.state.points
    for (const other of [point('001').replace('Text', 'von Hand'), 'kaputt']) {
      write('punkte/001.md', other)
      await expect(writer.save(old!.file, old!.revision, input())).rejects.toThrow(/inzwischen geändert/)
      expect(read('punkte/001.md')).toBe(other)
      await store.reload()
      await expect(writer.save(old!.file, old!.revision, input())).rejects.toThrow(/inzwischen geändert/)
    }
    rmSync(join(root, 'punkte/001.md'))
    await expect(writer.save(old!.file, old!.revision, input())).rejects.toThrow(/fehlt/)
    expect(existsSync(join(root, 'punkte/001.md'))).toBe(false)
  })

  it.each(['projekt.json', 'punkte/../projekt.json', '../x.md', 'punkte/neu.md', 'punkte', ''])('writes only known points, not %j', async (file) => {
    write('punkte/001.md', point('001'))
    const { writer } = await open()
    const before = read('projekt.json')
    await expect(writer.save(file, 'x', input())).rejects.toThrow(/nicht bekannt/)
    expect(read('projekt.json')).toBe(before)
    expect(readdirSync(join(root, 'punkte'))).toEqual(['001.md'])
  })
})
