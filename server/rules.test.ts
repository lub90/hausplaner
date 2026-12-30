import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkRules, parseRuleSet } from '../kern/rules.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { createWorld } from '../kern/walk.ts'
import { ProjectStore, RULE_SETS } from './load.ts'

let base: string
let root: string
const write = (file: string, content: unknown) => writeFileSync(join(root, file), typeof content === 'string' ? content : JSON.stringify(content))
const project = (change: object = {}) => ({ format: 1, name: 'Test', vertraulich: false, grundstueck: 'g.json', ...change })
const rule = (id: string, change: object = {}) => ({ id, titel: `Regel ${id}`, quelle: 'Plan', status: 'abgelesen', typ: 'max', wert: 'dachneigung', grenze: 28, ...change })
const rules = (...list: object[]) => ({ format: 1, regeln: list })
async function open(sets = join(base, 'regelsaetze')) {
  const store = new ProjectStore(root, sets)
  await store.reload()
  return store
}

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'haus regel ')))
  root = join(base, 'projekt')
  for (const folder of ['varianten/a', 'regeln']) mkdirSync(join(root, folder), { recursive: true })
  mkdirSync(join(base, 'regelsaetze'))
  const set = { format: 1, land: 'xx', name: 'Musterland', fassung: '2026', gebiete: { allgemein: 'Allgemein', kern: 'Kerngebiet' }, regeln: [rule('land-1', { gebiete: ['allgemein'] }), rule('land-2')] }
  writeFileSync(join(base, 'regelsaetze/xx.json'), JSON.stringify(set))
  write('projekt.json', project())
  write('g.json', { ...testPlot(), plan: { fenster: [[0, 0], [5, 0], [5, 5]], geheim: 'intern' } })
  write('varianten/a/haus.json', testHouse())
})
afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

describe('loading rules', () => {
  it('loads all files of the folder with the drawings they name', async () => {
    write('regeln/b.json', rules(rule('2', { typ: 'innerhalb_flaeche', flaeche: 'grundstueck:plan.fenster', wert: undefined, grenze: undefined })))
    write('regeln/a.json', rules(rule('1')))
    write('regeln/liesmich.txt', 'x')
    const { state } = await open()
    expect(state.problems).toEqual([])
    expect(state.rules).toMatchObject([
      { id: '1', file: 'regeln/a.json', geometries: {} },
      { id: '2', file: 'regeln/b.json', geometries: { 'grundstueck:plan.fenster': [[0, 0], [5, 0], [5, 5]] } },
    ])
    expect(state.ruleSet).toBeNull()
    expect(state.knownRuleSets).toEqual(['xx'])
    expect(JSON.stringify(state)).not.toContain('intern')
  })
  it('counts a missing folder as empty, and marks a missing drawing', async () => {
    rmSync(join(root, 'regeln'), { recursive: true })
    expect((await open()).state).toMatchObject({ rules: [], problems: [] })
    mkdirSync(join(root, 'regeln'))
    write('regeln/a.json', rules(rule('1', { typ: 'auf_linie', linie: 'grundstueck:plan.geheim', wert: undefined, grenze: undefined })))
    expect((await open()).state.rules[0]!.geometries).toEqual({ 'grundstueck:plan.geheim': null })
  })
  it('keeps the last valid rules of a faulty file, and names the field', async () => {
    write('regeln/a.json', rules(rule('1')))
    const store = await open()
    write('regeln/a.json', rules(rule('1', { grenze: 'x' })))
    await store.reload()
    expect(store.state.rules).toMatchObject([{ id: '1', grenze: 28 }])
    expect(store.state.problems).toEqual([{ file: 'regeln/a.json', messages: [expect.stringMatching(/^regeln\.0\.grenze: /)], kept: true }])
  })
  it('takes a new drawing from a changed plot', async () => {
    write('regeln/a.json', rules(rule('1', { typ: 'auf_linie', linie: 'grundstueck:plan.fenster', wert: undefined, grenze: undefined })))
    const store = await open()
    write('g.json', { ...testPlot(), plan: { fenster: [[1, 1], [2, 2]] } })
    await store.reload()
    expect(store.state.rules[0]!.geometries).toEqual({ 'grundstueck:plan.fenster': [[1, 1], [2, 2]] })
    // A faulty plot file: plot and drawings stay as they were.
    write('g.json', '{')
    await store.reload()
    expect(store.state.rules[0]!.geometries).toEqual({ 'grundstueck:plan.fenster': [[1, 1], [2, 2]] })
  })
  it('reports an id that two files use, and keeps the first', async () => {
    write('regeln/a.json', rules(rule('1')))
    write('regeln/b.json', rules(rule('1', { grenze: 99 }), rule('2')))
    const { state } = await open()
    expect(state.rules).toMatchObject([{ id: '1', grenze: 28 }, { id: '2' }])
    expect(state.problems).toMatchObject([{ file: 'regeln/b.json', messages: [expect.stringMatching(/„1“.*regeln\/a\.json/)] }])
  })
  it('mentions links between rules and points that lead nowhere', async () => {
    mkdirSync(join(root, 'punkte'))
    write('punkte/001.md', '---\nid: 001\ntitel: T\nstatus: offen\nmit: x\nprioritaet: hoch\nangelegt: 2026-01-01\nregeln: [1, weg]\n---\n')
    write('regeln/a.json', rules(rule('1', { offene_punkte: ['001', '404'] })))
    expect((await open()).state.hints).toEqual([expect.stringMatching(/Punkt 001.*„weg“/), expect.stringMatching(/Regel „1“.*404/)])
  })
})

describe('rule set of a state', () => {
  it('is used when the project names it, after its own rules', async () => {
    write('projekt.json', project({ regelsatz: { land: 'xx' } }))
    write('regeln/a.json', rules(rule('1')))
    const { state } = await open()
    expect(state.rules.map((r) => [r.id, r.file])).toEqual([['1', 'regeln/a.json'], ['land-1', 'Regelsatz Musterland'], ['land-2', 'Regelsatz Musterland']])
    expect(state.ruleSet).toEqual({ land: 'xx', name: 'Musterland', version: '2026', area: 'Allgemein' })
    write('projekt.json', project({ regelsatz: { land: 'xx', gebiet: 'kern' } }))
    expect((await open()).state.rules.map((r) => r.id)).toEqual(['1', 'land-2'])
  })
  it('gives way to a project rule of the same id', async () => {
    write('projekt.json', project({ regelsatz: { land: 'xx' } }))
    write('regeln/a.json', rules(rule('land-1', { grenze: 50 })))
    const { state } = await open()
    expect(state.problems).toEqual([])
    expect(state.rules).toMatchObject([{ id: 'land-1', grenze: 50 }, { id: 'land-2', grenze: 28 }])
  })
  it.each([[{ land: 'yy' }, /„yy“.*xx/], [{ land: '../projekt/g' }, /„\.\.\/projekt\/g“.*xx/], [{ land: 'xx', gebiet: 'dorf' }, /„dorf“.*allgemein, kern/]])('names the choices for %j', async (regelsatz, message) => {
    write('projekt.json', project({ regelsatz }))
    const { state } = await open()
    expect(state.problems).toEqual([{ file: 'projekt.json', messages: [expect.stringMatching(message)], kept: false }])
    expect(state).toMatchObject({ rules: [], ruleSet: null })
  })
})

describe('rule sets of the program', () => {
  const files = readdirSync(RULE_SETS)
  it('has Baden-Württemberg', () => expect(files).toContain('bw.json'))
  it.each(files)('%s is valid in every kind of area, and names its sources', (file) => {
    const text = readFileSync(join(RULE_SETS, file), 'utf8')
    const { land, gebiete } = JSON.parse(text)
    expect(file).toBe(`${land}.json`)
    expect(Object.keys(gebiete)).toContain('allgemein')
    for (const area of Object.keys(gebiete)) expect(parseRuleSet(text, area)).toMatchObject({ ok: true })
  })
  it('Baden-Württemberg: setback of 0.4, 0.2 and 0.125 of the wall height, at least 2.5 m', async () => {
    const eaves = 0.3 + 4 + 0.3 / Math.cos(Math.PI / 6)
    const gable = eaves + Math.tan(Math.PI / 6)
    for (const [gebiet, factor] of [['allgemein', 0.4], ['kern', 0.2], ['gewerbe', 0.125]] as const) {
      write('projekt.json', project({ regelsatz: { land: 'bw', gebiet } }))
      const house: any = testHouse()
      // High walls, so that the share counts and not the minimum.
      house.lage = { bezugspunkt: [0, 0], drehung: 0, ok_eg_nn: 130 }
      write('varianten/a/haus.json', house)
      const { state } = await open(RULE_SETS)
      expect(state.problems).toEqual([])
      const result = checkRules(createWorld(state.plot!, state.variants[0]!.house), state.rules, []).find((r) => r.id === 'bw-abstandsflaeche')!
      // 20 m free on all sides; the gable needs the most.
      expect(result.value).toBeCloseTo(20 - factor * (30 + gable))
      expect(result.outcome).toBe('eingehalten')
    }
  })
})

it('the check command prints the results without failing', () => {
  write('regeln/a.json', rules(rule('steil'), rule('ok', { grenze: 45 }), rule('merke', { typ: 'hinweis', text: 'Baum', wert: undefined, grenze: undefined })))
  const { status, stdout } = spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', root], { encoding: 'utf8' })
  expect(stdout).toMatch(/verletzt +steil \(Regel steil\): Dachneigung 30°, höchstens 28°, Abweichung 2°\. Quelle: Plan/)
  expect(stdout).toMatch(/eingehalten +ok \(Regel ok\): Dachneigung 30°, höchstens 45°\. Quelle: Plan/)
  expect(stdout).toMatch(/Hinweis +merke \(Regel merke\): Baum\. Quelle: Plan/)
  expect(status).toBe(0)
})
