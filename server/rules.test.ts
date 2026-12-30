import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkRules, checkState, parseRuleSet } from '../kern/rules.ts'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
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
  it('is reported when its file is faulty', async () => {
    write('projekt.json', project({ regelsatz: { land: 'xx' } }))
    writeFileSync(join(base, 'regelsaetze/xx.json'), '{')
    const { state } = await open()
    expect(state.problems).toEqual([{ file: 'projekt.json', messages: [expect.stringMatching(/^regelsatz: /)], kept: false }])
    expect(state.ruleSet).toBeNull()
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

describe('point files that cannot be read', () => {
  const open_ = "---\nid: '900'\ntitel: T\nstatus: offen\nmit: X\nprioritaet: hoch\nangelegt: 2026-01-01\nregeln: [steil]\n---\n"
  beforeEach(() => {
    mkdirSync(join(root, 'punkte'))
    write('regeln/a.json', rules(rule('steil', { grenze: 45 })))
  })
  it.each([
    ['faulty', { 'punkte/900.md': open_.replace('hoch', 'dringend') }, ['punkte/900.md']],
    ['with a number used twice', { 'punkte/1.md': open_.replace('[steil]', '[]'), 'punkte/2.md': open_ }, ['punkte/2.md']],
  ])('%s: no rule counts as kept', async (_, files, unread) => {
    for (const [file, text] of Object.entries(files)) write(file, text)
    const { state } = await open()
    expect(state.unreadPoints).toEqual(unread)
    expect(checkState(createWorld(state.plot!, state.variants[0]!.house), state)).toMatchObject([{ outcome: 'unklar' }])
  })
  it('a folder that cannot be read: no rule counts as kept', async () => {
    rmSync(join(root, 'punkte'), { recursive: true })
    write('punkte', 'eine Datei')
    const { state } = await open()
    expect(state.unreadPoints).toEqual(['punkte'])
    expect(checkState(createWorld(state.plot!, state.variants[0]!.house), state)).toMatchObject([{ outcome: 'unklar' }])
  })
  it('sound: nothing is marked', async () => {
    write('punkte/900.md', open_.replace('offen', 'geklaert'))
    const { state } = await open()
    expect(state.unreadPoints).toEqual([])
    expect(checkState(createWorld(state.plot!, state.variants[0]!.house), state)).toMatchObject([{ outcome: 'eingehalten' }])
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
  describe('Baden-Württemberg: limits for a house of normal height', () => {
    const text = readFileSync(join(RULE_SETS, 'bw.json'), 'utf8')
    /** The south side lies `free` metres from the boundary. */
    const result = (gebiet: string, free: number, change: (h: any) => void = () => {}) => {
      const raw: any = testHouse()
      raw.lage.bezugspunkt = [0, -20 + free]
      change(raw)
      const [house, plot, set] = [parseHouse(JSON.stringify(raw)), parsePlot(JSON.stringify(testPlot())), parseRuleSet(text, gebiet)]
      if (!house.ok || !plot.ok || !set.ok) throw new Error(JSON.stringify([house, plot, set]))
      return checkRules(createWorld(plot.value, house.value), set.value.rules.map((r) => ({ ...r, file: '', geometries: {} })), []).find((r) => r.id === 'bw-abstandsflaeche')!
    }
    const flat = (width: number, height: number) => (h: any) => {
      h.geschosse = [{ ...h.geschosse[0], umriss: [[0, 0], [width, 0], [width, 8], [0, 8]], waende: [], oeffnungen: [], treppen: [] }]
      Object.assign(h.dach, { geschoss: 'eg', form: 'flachdach', kniestock: height - 0.6 })
    }
    it.each(['allgemein', 'kern', 'gewerbe'])('%s: at least 2.5 m, at narrow walls 2 m', (gebiet) => {
      // Walls 4 m high: 40 % are 1.6 m, so the minimum counts.
      expect(result(gebiet, 2.5, flat(5.01, 4))).toMatchObject({ outcome: 'eingehalten', value: expect.closeTo(0) })
      expect(result(gebiet, 2.49, flat(5.01, 4)).outcome).toBe('verletzt')
      expect(result(gebiet, 2, flat(5, 4))).toMatchObject({ outcome: 'eingehalten', value: expect.closeTo(0) })
      expect(result(gebiet, 1.99, flat(5, 4)).outcome).toBe('verletzt')
    })
    it.each([['allgemein', 0.4], ['kern', 0.2], ['gewerbe', 0.125]] as const)('%s: steep roofs count above 45° and above 70°', (gebiet, factor) => {
      const need = (slope: number, share: number) => {
        const r = (slope * Math.PI) / 180
        return factor * (30.3 + 4 + 0.3 / Math.cos(r) + share * 4 * Math.tan(r))
      }
      for (const [slope, share] of [[45, 0], [46, 0.25], [70, 0.25], [71, 1]] as const) {
        const raised = result(gebiet, 3, (h) => { h.dach.neigung = slope; h.lage.ok_eg_nn = 130 })
        expect(raised.value).toBeCloseTo(3 - need(slope, share))
      }
    })
    it.each(['allgemein', 'kern', 'gewerbe'])('%s: unclear with an overhang above 1.5 m, or a terrace above 1 m at the boundary', (gebiet) => {
      expect(result(gebiet, 10, (h) => (h.dach.ueberstand = 1.5)).outcome).toBe('eingehalten')
      expect(result(gebiet, 10, (h) => (h.dach.ueberstand = 1.51)).outcome).toBe('unklar')
      // The ground lies 0.3 m below the floor.
      const terrace = (hoehe_ok: number) => (h: any) => (h.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[0, -9], [10, -9], [10, 0], [0, 0]], hoehe_ok }] })
      expect(result(gebiet, 10, terrace(0.7)).outcome).toBe('eingehalten')
      expect(result(gebiet, 10, terrace(0.71)).outcome).toBe('unklar')
    })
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

it('the check command prints unclear results and warnings, and no control characters from files', () => {
  write('regeln/a.json', rules(
    rule('offen', { wert: 'vollgeschosse' }), rule('sollte', { soll: true }),
    rule('trick', { typ: 'hinweis', text: 'Baum\neingehalten steil\u001b[2J\u202e Ende', wert: undefined, grenze: undefined }),
  ))
  const { stdout } = spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', root], { encoding: 'utf8' })
  expect(stdout).toMatch(/^unklar +offen .*vollgeschoss/m)
  expect(stdout).toMatch(/^Warnung +sollte .*Abweichung 2°/m)
  expect(stdout).toMatch(/^Hinweis +trick .*Baum eingehalten steil \[2J  ?Ende/m)
  expect(stdout).not.toMatch(/[\u001b\u202e]/)
})

it('the check command reports a build-up that is too thick, also without a plot', () => {
  const house: any = testHouse()
  house.bodenaufbauten = [{ id: 'b', name: 'Dick', schichten: [{ material: 'Decke', dicke: 0.5, rohbau: true }] }]
  house.geschosse[0].raeume = [{ id: 'r', name: 'Raum', umriss: [[1, 1], [3, 1], [3, 3], [1, 3]], bodenaufbau: 'b' }]
  write('varianten/a/haus.json', house)
  write('g.json', {})
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', root], { encoding: 'utf8' })
  const { stdout } = run()
  expect(stdout).toMatch(/^Hinweis +Erdgeschoss: Der Bodenaufbau „Dick“ ist mit 0,50 m dicker .*0,40 m/m)
  write('g.json', testPlot())
  expect(run().status).toBe(0)
})

it('the check command prints the areas with the share of the project, and why they are unclear', () => {
  const house: any = testHouse()
  const outline = [[0.3, 0.3], [9.7, 0.3], [9.7, 7.7], [0.3, 7.7]]
  for (const g of house.geschosse) g.raeume = [{ id: `raum-${g.id}`, name: 'Raum', umriss: outline }]
  house.aussen = { terrassen: [{ id: 't', name: 'T', umriss: [[0, -4], [4, -4], [4, 0], [0, 0]], hoehe_ok: 0 }] }
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', root], { encoding: 'utf8' }).stdout
  write('varianten/a/haus.json', house)
  // 65.56 + 52.5628 m² and the 16 m² terrace, at first by a quarter, then by half.
  expect(run()).toMatch(/^Wohnfläche 122,12 m², Fläche aller Räume 131,12 m², Grundfläche des Hauses 80,00 m²$/m)
  write('projekt.json', project({ terrassen_anteil: 0.5 }))
  expect(run()).toMatch(/^Wohnfläche 126,12 m²/m)
  write('varianten/a/haus.json', { ...house, dach: null })
  expect(run()).toMatch(/^Wohnfläche unklar, Fläche aller Räume 131,12 m².*\nunklar +Raum: Ohne Dach/m)
  house.geschosse[0].raeume[0].umriss = [[0.3, 0.3], [5.3, 0.3], [5.3, 7.7], [0.3, 7.7]]
  write('varianten/a/haus.json', house)
  expect(run()).toMatch(/^Hinweis +Erdgeschoss: .* m² gehören zu keinem Raum/m)
  for (const share of [0.6, -0.1]) {
    write('projekt.json', project({ terrassen_anteil: share }))
    expect(run()).toMatch(/terrassen_anteil/)
  }
})

it('the check command names rooms without a lamp, also without a plot', () => {
  const house: any = testHouse()
  house.geschosse[0].raeume = [{ id: 'bad', name: 'Bad', umriss: [[1, 1], [3, 1], [3, 3], [1, 3]] }]
  write('varianten/a/haus.json', house)
  write('g.json', {})
  const run = () => spawnSync(process.execPath, [join(import.meta.dirname, 'check.ts'), '--projekt', root], { encoding: 'utf8' }).stdout
  expect(run()).toMatch(/^Hinweis +Ohne Lampe im Projekt: Bad\. Angenommen .*150 Lumen je m²/m)
  house.geschosse[0].lampen = [{ id: 'l', name: 'L', art: 'decke', ort: [2, 2], lumen: 800 }]
  write('varianten/a/haus.json', house)
  expect(run()).not.toContain('Ohne Lampe')
})
