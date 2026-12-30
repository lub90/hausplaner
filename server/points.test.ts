import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { UserError } from './git.ts'
import { ProjectStore } from './load.ts'
import { pointInput, PointWriter, type PointInput } from './points.ts'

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

  it('keeps all points while their folder leads elsewhere, and writes nothing there', async () => {
    write('punkte/001.md', point('001'))
    const { store, writer } = await open()
    const [old] = store.state.points
    renameSync(join(root, 'punkte'), join(base, 'fremd'))
    symlinkSync(join(base, 'fremd'), join(root, 'punkte'), 'junction')
    await store.reload()
    expect(store.state.points).toMatchObject([{ id: '001', current: false }])
    expect(store.state.problems).toMatchObject([{ file: 'punkte', kept: true }])
    await expect(writer.save(old!.file, old!.revision, input())).rejects.toThrow(/aus dem Projektordner hinaus/)
    expect(readFileSync(join(base, 'fremd', '001.md'), 'utf8')).toBe(point('001'))
  })

  it('reports a file that is not UTF-8 instead of damaging it', async () => {
    const ansi = Buffer.from(point('001').replace('Text', 'Höhe'), 'latin1')
    writeFileSync(join(root, 'punkte/001.md'), ansi)
    const { store } = await open()
    expect(store.state.points).toEqual([])
    expect(store.state.problems).toEqual([{ file: 'punkte/001.md', messages: [expect.stringMatching(/UTF-8/)], kept: false }])
  })

  it('reads only the first 1000 files, and says so', async () => {
    for (let i = 1; i <= 1001; i++) write(`punkte/${String(i).padStart(4, '0')}.md`, point(String(i)))
    const { state } = (await open()).store
    expect(state.points).toHaveLength(1000)
    expect(state.problems).toMatchObject([{ file: 'punkte', messages: [expect.stringMatching(/Mehr als 1000/)] }])
  })

  it('refuses a point that is too long to be edited', async () => {
    write('punkte/001.md', point('001') + 'x'.repeat(256 * 1024))
    expect((await open()).store.state.problems[0]!.messages[0]).toMatch(/zu groß \(mehr als 256 KB\)/)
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
  it('keeps the exact spot of a note, and refuses one that is no place', async () => {
    const { store, writer } = await open()
    const { file } = await writer.save(null, null, input({ ort: { bauteil: 'eg-s', stelle: [2.5, 0.15, 1.4] } }))
    expect(read(file)).toContain('\nort: {bauteil: eg-s, stelle: [2.5, 0.15, 1.4]}\n')
    await store.reload()
    expect(store.state.points).toMatchObject([{ ort: { bauteil: 'eg-s', stelle: [2.5, 0.15, 1.4] } }])
    for (const ort of [{ bauteil: 'eg-s', stelle: [1, 2, 1e9] }, { bauteil: 'eg-s', stelle: [1, 2, null] }, { bauteil: 'eg-s', stelle: [1, 2, 3], pfad: '../x' }, { punkt: [1, 2], hoehe: '1e3' }]) {
      expect(pointInput.safeParse({ ...input(), ort }).success, JSON.stringify(ort)).toBe(false)
    }
  })
  it('creates a point with the next number and today as date', async () => {
    write('punkte/007-x.md', point('007'))
    const { store, writer } = await open()
    const today = () => new Date().toLocaleDateString('sv-SE')
    const days = [today()]
    const { file, id } = await writer.save(null, null, input({ titel: 'Höhe: Kniestock & Öffnung?' }))
    expect([file, id]).toEqual(['punkte/008-hoehe-kniestock-oeffnung.md', '008'])
    await store.reload()
    // The day may change in between.
    days.push(today())
    expect(store.state.points[1]).toMatchObject({ id: '008', titel: 'Höhe: Kniestock & Öffnung?', angelegt: expect.toBeOneOf(days), text: 'Frage', mit: ['statiker'] })
  })

  it('starts with 001 and creates the folder', async () => {
    rmSync(join(root, 'punkte'), { recursive: true })
    const { writer } = await open()
    expect((await writer.save(null, null, input({ titel: '???' }))).file).toBe('punkte/001-punkt.md')
  })

  it('counts numbers in file names and in heads', async () => {
    write('punkte/kniestock.md', point('012'))
    expect((await (await open()).writer.save(null, null, input())).id).toBe('013')
  })

  it('names the file after the title, also with split umlauts, and refuses an empty one', async () => {
    const { writer } = await open()
    expect((await writer.save(null, null, input({ titel: 'Ho\u0308he' }))).file).toBe('punkte/001-hoehe.md')
    await expect(writer.save(null, null, input({ titel: ' \n ' }))).rejects.toThrow(/Titel/)
    expect(readdirSync(join(root, 'punkte'))).toHaveLength(1)
  })

  it('does not write through a link to another folder of the project', async () => {
    write('punkte/001.md', point('001'))
    const { writer, store } = await open()
    renameSync(join(root, 'punkte'), join(root, 'varianten/a/p'))
    symlinkSync(join(root, 'varianten/a/p'), join(root, 'punkte'), 'junction')
    await expect(writer.save(null, null, input())).rejects.toThrow(/Verknüpfung/)
    await expect(writer.save('punkte/001.md', store.state.points[0]!.revision, input())).rejects.toThrow(/Verknüpfung/)
    expect(readdirSync(join(root, 'varianten/a/p'))).toEqual(['001.md'])
    expect(read('varianten/a/p/001.md')).toBe(point('001'))
  })

  it('does not write to a point file that is a link', async ({ skip }) => {
    write('varianten/a/fremd.md', point('001'))
    try {
      symlinkSync(join(root, 'varianten/a/fremd.md'), join(root, 'punkte/001.md'), 'file')
    } catch {
      skip('this system does not allow links to files')
    }
    const { writer, store } = await open()
    await expect(writer.save('punkte/001.md', store.state.points[0]!.revision, input())).rejects.toThrow(/Verknüpfung/)
    expect(read('varianten/a/fremd.md')).toBe(point('001'))
  })

  it('keeps the old file and leaves nothing behind when writing fails', async () => {
    write('punkte/001.md', point('001'))
    const { writer, store } = await open()
    // Windows refuses to replace a read-only file, other systems to write into a read-only folder.
    const target = join(root, process.platform === 'win32' ? 'punkte/001.md' : 'punkte')
    chmodSync(target, 0o555)
    try {
      await expect(writer.save('punkte/001.md', store.state.points[0]!.revision, input())).rejects.toThrow(/lässt sich nicht speichern/)
    } finally {
      chmodSync(target, 0o755)
    }
    expect(read('punkte/001.md')).toBe(point('001'))
    expect(readdirSync(join(root, 'punkte'))).toEqual(['001.md'])
  })

  it('refuses a text that would make the file too large', async () => {
    const { writer } = await open()
    await expect(writer.save(null, null, input({ text: 'ä'.repeat(130 * 1024) }))).rejects.toThrow(/zu groß/)
    expect(readdirSync(join(root, 'punkte'))).toEqual([])
  })

  it('refuses fields that would make the head unreadable, with a message', async () => {
    const { writer } = await open()
    const regeln = Array.from({ length: 100 }, (_, i) => `${i}`.padEnd(500, 'ä'))
    await expect(writer.save(null, null, input({ regeln, varianten: regeln }))).rejects.toThrow(UserError)
    expect(readdirSync(join(root, 'punkte'))).toEqual([])
  })

  it('lets only one of two edits at the same time win', async () => {
    write('punkte/001.md', point('001'))
    const { writer, store } = await open()
    const { file, revision } = store.state.points[0]!
    const results = await Promise.allSettled(['eins', 'zwei'].map((text) => writer.save(file, revision, input({ text }))))
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const winner = results[0]!.status === 'fulfilled' ? 'eins' : 'zwei'
    expect(read(file).endsWith(`---\n${winner}`)).toBe(true)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { message: expect.stringMatching(/inzwischen geändert/) } })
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
