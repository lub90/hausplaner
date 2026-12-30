import { describe, expect, it } from 'vitest'
import { agenda, editPoint, filterPoints, noteHints, parsePoint, parseTalk, splitNote, type Point } from './notes.ts'
import { testHouse } from './testhouse.ts'
import { parseHouse } from './validate.ts'

const file = (head: string, body = 'Text') => `---\n${head}\n---\n${body}`
const HEAD = 'id: 001\ntitel: Kniestock\nstatus: offen\nmit: architekt\nprioritaet: hoch\nangelegt: 2026-01-31'
const point = (head = HEAD, body?: string): Point => {
  const result = parsePoint(file(head, body))
  if (!result.ok) throw new Error(result.errors.join())
  return result.value
}
const errors = (text: string, parse: typeof parsePoint | typeof parseTalk = parsePoint) => {
  const result = parse(text)
  return result.ok ? [] : result.errors
}

describe('reading a point', () => {
  it('keeps numbers and dates as they are written', () => {
    expect(point()).toEqual({
      id: '001', titel: 'Kniestock', status: 'offen', mit: ['architekt'], prioritaet: 'hoch', regeln: [], varianten: [],
      ort: null, angelegt: '2026-01-31', text: 'Text',
    })
  })
  it('reads several contacts, links and places', () => {
    const p = point(`${HEAD.replace('mit: architekt', 'mit: [architekt, statiker]')}\nregeln: [r1]\nvarianten: [a, b]\nort: { geschoss: eg, punkt: [1.5, -2] }`)
    expect(p).toMatchObject({ mit: ['architekt', 'statiker'], regeln: ['r1'], varianten: ['a', 'b'], ort: { geschoss: 'eg', punkt: [1.5, -2] } })
    expect(point(`${HEAD}\nort: { bauteil: tuer }`).ort).toEqual({ bauteil: 'tuer' })
    expect(point(`${HEAD}\nort: { punkt: [3, 4] }`).ort).toEqual({ punkt: [3, 4] })
  })
  it('reads an exact spot on an element and in the air', () => {
    expect(point(`${HEAD}\nort: { bauteil: tuer, stelle: [0.5, -0.15, 1.204] }`).ort).toEqual({ bauteil: 'tuer', stelle: [0.5, -0.15, 1.204] })
    expect(point(`${HEAD}\nort: { geschoss: eg, punkt: [1, 2], hoehe: 1.8 }`).ort).toEqual({ geschoss: 'eg', punkt: [1, 2], hoehe: 1.8 })
    expect(point(`${HEAD}\nort: { punkt: [1, 2], hoehe: -0.5 }`).ort).toEqual({ punkt: [1, 2], hoehe: -0.5 })
  })
  it('accepts Windows line ends, a byte order mark, empty lists and an empty text', () => {
    const text = '\uFEFF' + file(`${HEAD}\nregeln:\nort:`, '').replaceAll('\n', '\r\n')
    expect(parsePoint(text)).toMatchObject({ ok: true, value: { regeln: [], ort: null, text: '' } })
  })
  it('keeps a line of dashes in the text', () => {
    expect(point(HEAD, 'oben\n\n---\n\nunten').text).toBe('oben\n\n---\n\nunten')
  })
  it('drops fields it does not know', () => expect(point(`${HEAD}\nintern: geheim`)).not.toHaveProperty('intern'))

  it.each([
    ['status: offen', 'status: erledigt', /^status: /],
    ['prioritaet: hoch', 'prioritaet: 1', /^prioritaet: /],
    ['titel: Kniestock', 'titel: ""', /^titel: /],
    ['titel: Kniestock\n', '', /^titel: /],
    ['mit: architekt', 'mit: []', /^mit/],
    ['id: 001', 'id: ../x', /^id: /],
    ['angelegt: 2026-01-31', 'angelegt: 31.1.2026', /^angelegt: /],
    ['angelegt: 2026-01-31', 'angelegt: 2026-02-31', /^angelegt: /],
    ['angelegt: 2026-01-31', 'angelegt: 2026-01-31\nort: { punkt: [1, x] }', /^ort/],
    ['angelegt: 2026-01-31', 'angelegt: 2026-01-31\nort: { punkt: [1, ""] }', /^ort/],
    ['angelegt: 2026-01-31', 'angelegt: 2026-01-31\nort: { punkt: [1, 5000] }', /^ort/],
    ['angelegt: 2026-01-31', 'angelegt: 2026-01-31\nort: { bauteil: a, punkt: [1, 2] }', /^ort/],
    ...['bauteil: a, stelle: [1, 2]', 'bauteil: a, stelle: [1, 2, 3, 4]', 'bauteil: a, stelle: [1, 2, x]', 'bauteil: a, stelle: [1, 2, 5000]', 'bauteil: a, hoehe: 1', 'stelle: [1, 2, 3]', 'punkt: [1, 2], hoehe: x', 'punkt: [1, 2], hoehe: 5000'].map(
      (ort): [string, string, RegExp] => ['angelegt: 2026-01-31', `angelegt: 2026-01-31\nort: { ${ort} }`, /^ort/],
    ),
  ])('names the field when %j becomes %j', (from, to, message) => {
    expect(errors(file(HEAD.replace(from, to))).join('\n')).toMatch(message)
  })

  it('reads a head up to its limit', () => {
    expect(errors(file(`${HEAD}\nintern: ${'x'.repeat(63_000)}`))).toEqual([])
    expect(errors(file(`${HEAD}\nintern: ${'x'.repeat(64 * 1024)}`)).join()).toMatch(/Kopfdaten sind zu lang/)
  })
  it.each(['!!binary aGk=', '!!timestamp 2026-01-01', '!!set { a, b }', '!!omap [a: 1]', '!eigen x'])('refuses the type %s', (value) => {
    expect(errors(file(`${HEAD}\nintern: ${value}`))).toEqual(['Die Kopfdaten sind in Zeile 8 nicht lesbar.'])
  })

  it.each([
    ['', /leer/],
    ['nur Text', /Kopfdaten/],
    ['---\nid: 1\nohne Ende', /Kopfdaten/],
    [file('- a\n- b'), /Kopfdaten/],
    [file('id: "offen'), /Zeile 2/],
    [file(`${HEAD}\nid: 002`), /Zeile 8/],
    [file(`x: &a [1]\ntitel: *a\n${HEAD.replace('titel: Kniestock\n', '')}`), /Verweise/],
    [file(`x: !!js/function "f"\n${HEAD}`), /Zeile 2/],
  ])('refuses %j', (text, message) => expect(errors(text).join('\n')).toMatch(message))

  it('does not quote the content of a broken head', () => expect(errors(file('id: "geheim')).join()).not.toContain('geheim'))
})

describe('reading a conversation', () => {
  it('reads all fields', () => {
    const text = file('datum: 2026-03-01\nmit: architekt\nteilnehmer: [A, B]\nvariante: a\nstand: Erster\npunkte: [001, 002]', 'Notiz')
    expect(parseTalk(text)).toEqual({
      ok: true,
      value: { datum: '2026-03-01', mit: ['architekt'], teilnehmer: ['A', 'B'], variante: 'a', stand: 'Erster', punkte: ['001', '002'], text: 'Notiz' },
    })
    expect(parseTalk(file('datum: 2026-03-01\nmit: architekt'))).toMatchObject({ ok: true, value: { variante: null, stand: null, punkte: [] } })
  })
  it('names the field that is wrong', () => expect(errors(file('mit: architekt'), parseTalk).join()).toMatch(/^datum: /))
  it.each([['datum: 2026-02-30\nmit: x', /^datum: /], ['datum: 2026-03-01\nmit: ""', /^mit/], ['datum: 2026-03-01\nmit: x\npunkte: [../1]', /^punkte/]])(
    'refuses %j', (head, message) => expect(errors(file(head), parseTalk).join()).toMatch(message),
  )
})

describe('writing a point', () => {
  const old = `---\n# Notiz zum Kopf\n${HEAD}\nintern: bleibt # wichtig\nregeln: [r1]\n---\n\nAlter Text\n`
  const data = { ...point(`${HEAD}\nregeln: [r1]`), text: '\nAlter Text\n' }
  it('changes nothing when nothing changed', () => expect(editPoint(old, data)).toBe(old))
  it('changes only what differs, and keeps comments and unknown fields', () => {
    expect(editPoint(old, { ...data, status: 'geklaert', regeln: [] })).toBe(old.replace('status: offen', 'status: geklaert').replace('regeln: [r1]\n', ''))
  })
  it('keeps Windows line ends', () => {
    const windows = old.replaceAll('\n', '\r\n')
    expect(editPoint(windows, { ...data, text: 'a\nb' })).toBe(windows.replace('\r\nAlter Text\r\n', 'a\r\nb'))
  })
  it('keeps a byte order mark', () => expect(editPoint('\uFEFF' + old, { ...data, status: 'wartet' })).toBe('\uFEFF' + old.replace('offen', 'wartet')))
  it('leaves every other line alone, and the comment beside a changed value', () => {
    const own = `---\nid:   001\ntitel: >\n  Ein\n  Titel\nstatus: offen   # Rückruf am Montag\nmit: # beide\n    - architekt\n    - statiker\nort: { bauteil: dach }\nprioritaet: 'hoch'\nangelegt: 2026-01-31\nregeln: # später\n---\nText`
    const read = parsePoint(own)
    if (!read.ok) throw new Error(read.errors.join())
    const changed = editPoint(own, { ...read.value, status: 'wartet', mit: ['statiker', 'amt'], regeln: ['r1'] })
    expect(changed).toBe(own.replace('status: offen', 'status: wartet').replace('mit: # beide\n    - architekt\n    - statiker', 'mit: [statiker, amt] # beide').replace('regeln: # später', 'regeln: [r1] # später'))
    expect(editPoint(own, { ...read.value, titel: 'Neu', ort: null })).toBe(own.replace('titel: >\n  Ein\n  Titel', 'titel: Neu').replace('ort: { bauteil: dach }\n', ''))
    expect(editPoint(changed, { ...read.value, status: 'wartet', mit: ['amt'], regeln: [] })).toContain('regeln: # später\n')
  })
  it('makes mixed line ends the same, and drops comments inside a list that changes', () => {
    const mixed = old.replace('\n', '\r\n')
    expect(editPoint(mixed, { ...data, status: 'wartet' })).toBe(old.replace('offen', 'wartet').replaceAll('\n', '\r\n'))
    const list = old.replace('mit: architekt', 'mit:\n  - architekt # Büro A\n  - amt')
    const read = parsePoint(list)
    if (!read.ok) throw new Error(read.errors.join())
    expect(editPoint(list, { ...read.value, mit: ['amt'] })).toBe(old.replace('mit: architekt', 'mit: amt'))
    expect(editPoint(list, { ...read.value, status: 'wartet' })).toBe(list.replace('offen', 'wartet'))
  })
  it('changes a head written as one line of braces', () => {
    const own = `---\n{ ${HEAD.replaceAll('\n', ', ')} }\n---\nText`
    expect(parsePoint(editPoint(own, { ...point(), status: 'wartet', regeln: ['r1'] }))).toEqual({ ok: true, value: { ...point(), status: 'wartet', regeln: ['r1'] } })
  })
  it('writes a new file that reads back equal, whatever the text', () => {
    for (const nasty of ['---', 'a: b # c', '"', "'", '- x', '{', '001', 'ja', '2026-01-01', ' x ', 'null', '~', '&a', '*a', '!x', '<script>alert(1)</script>', 'ä\u2028b', 'a\nb: c']) {
      const p: Point = { ...point(), titel: nasty, mit: [nasty, 'b'], ort: { geschoss: 'eg', punkt: [1.25, -3] }, varianten: ['a'], text: `${nasty}\n---\nid: 9` }
      const result = parsePoint(editPoint(null, p))
      expect(result).toEqual({ ok: true, value: p })
    }
  })
  it('never writes a file that cannot be read again', () => {
    const regeln = Array.from({ length: 100 }, (_, i) => `${i}`.padEnd(500, 'ä'))
    const [long, varianten] = [regeln, regeln]
    expect(() => editPoint(null, { ...point(), regeln: long, varianten })).toThrow(/nicht wieder lesbar/)
    const odd = `---\n--- # Notiz\n{ ${HEAD.replaceAll('\n', ', ')} }\n---\nText`
    expect(() => editPoint(odd, { ...point(), regeln: ['r'], status: 'wartet' })).toThrow(/nicht wieder lesbar/)
  })
  it('limits the names of places', () => {
    expect(errors(file(`${HEAD}\nort: { bauteil: ${'x'.repeat(500)} }`))).toEqual([])
    expect(errors(file(`${HEAD}\nort: { bauteil: ${'x'.repeat(501)} }`)).join()).toMatch(/^ort/)
    expect(errors(file(`${HEAD}\nort: { geschoss: ${'x'.repeat(501)}, punkt: [1, 2] }`)).join()).toMatch(/^ort/)
  })
  it('replaces the place completely', () => {
    const text = editPoint(null, { ...point(), ort: { geschoss: 'eg', punkt: [1, 2] } })
    expect(parsePoint(editPoint(text, { ...point(), ort: { bauteil: 'tuer' } }))).toMatchObject({ value: { ort: { bauteil: 'tuer' } } })
    expect(editPoint(text, { ...point(), ort: null })).not.toContain('ort')
  })
})

describe('exact spots', () => {
  it.each<Point['ort']>([{ bauteil: 'w: 1', stelle: [0.001, -2.5, 0] }, { geschoss: 'eg', punkt: [1, 2], hoehe: 0 }, { punkt: [-1, 2], hoehe: 1.25 }])('writes %j so that it reads back equal', (ort) => {
    expect(parsePoint(editPoint(null, { ...point(), ort }))).toEqual({ ok: true, value: { ...point(), ort } })
  })
  it('changes only the line of the place when a note moves', () => {
    const old = file(`${HEAD}\nort: { bauteil: tuer, stelle: [1, 0, 2] } # Klinke`)
    expect(editPoint(old, { ...point(), ort: { bauteil: 'tuer', stelle: [1, 0, 1.5] } })).toBe(old.replace('{ bauteil: tuer, stelle: [1, 0, 2] }', '{bauteil: tuer, stelle: [1, 0, 1.5]}'))
  })
})

describe('text of a note', () => {
  it.each([
    ['Steckdose fehlt', 'Steckdose fehlt', ''],
    ['  Steckdose   fehlt \n\nZwei links,\neine rechts\n', 'Steckdose fehlt', 'Zwei links,\neine rechts'],
    ['\n\nErst hier', 'Erst hier', ''],
    ['a\r\nb', 'a', 'b'],
  ])('%j has a title and a text', (note, titel, text) => expect(splitNote(note)).toEqual({ titel, text }))
  it('shortens a long first line and keeps all of it in the text', () => {
    const long = `${'Wort '.repeat(30)}Ende`
    const note = splitNote(`${long}\nmehr`)!
    expect(note.titel).toBe(`${'Wort '.repeat(16).trim()} …`)
    expect(note.text).toBe(`${long}\nmehr`)
    expect(splitNote('x'.repeat(600))!.titel).toBe(`${'x'.repeat(80)} …`)
  })
  it('never cuts a character in half', () => {
    const { titel } = splitNote(`${'x'.repeat(79)}\u{1F600}${'y'.repeat(20)}`)!
    expect(titel.isWellFormed()).toBe(true)
  })
  it('is nothing without letters', () => expect([splitNote(''), splitNote(' \n ')]).toEqual([null, null]))
})

describe('lists', () => {
  const p = (id: string, change: Partial<Point>) => ({ ...point(), id, ...change })
  const all = [
    p('1', { prioritaet: 'niedrig' }), p('2', { mit: ['statiker', 'Architekt'], prioritaet: 'hoch', status: 'wartet' }),
    p('3', { status: 'geklaert' }), p('4', { mit: ['statiker'] }), p('10', { prioritaet: 'hoch' }), p('5', { status: 'verworfen' }),
  ]
  it('filters by contact, status and priority', () => {
    const ids = (f: Parameters<typeof filterPoints>[1]) => filterPoints(all, f).map((x) => x.id)
    expect(ids({})).toHaveLength(6)
    expect(ids({ mit: 'architekt' })).toEqual(['1', '2', '3', '10', '5'])
    expect(ids({ status: ['offen', 'wartet'] })).toEqual(['1', '2', '4', '10'])
    expect(ids({ mit: 'statiker', prioritaet: 'hoch', status: ['wartet'] })).toEqual(['2'])
  })
  it('lists open points of one contact, urgent ones first', () => {
    expect(agenda(all, 'architekt').map((x) => x.id)).toEqual(['2', '10', '1'])
  })
  it('hints at links that lead nowhere', () => {
    const talk = { datum: '2026-03-01', mit: ['x'], teilnehmer: [], variante: 'weg', stand: null, punkte: ['1', '99'], text: '' }
    const hints = noteHints([p('1', { varianten: ['a', 'fehlt'] })], [{ file: 'gespraeche/g.md', ...talk }], [{ id: 'a', house: null }])
    expect(hints).toEqual([
      expect.stringMatching(/Punkt 1.*„fehlt“/), expect.stringMatching(/g\.md.*„weg“/), expect.stringMatching(/g\.md.*„99“/),
    ])
  })
  it('hints at places that no linked variant has', () => {
    const parsed = parseHouse(JSON.stringify(testHouse()))
    if (!parsed.ok) throw new Error()
    const other = { ...parsed.value, geschosse: parsed.value.geschosse.slice(0, 1), dach: null }
    const variants = [{ id: 'a', house: parsed.value }, { id: 'b', house: other }, { id: 'kaputt', house: null }]
    const at = (ort: Point['ort'], varianten: string[] = []) => noteHints([p('1', { ort, varianten })], [], variants)
    expect(at({ bauteil: 'dach' })).toEqual([])
    expect(at({ bauteil: 'dach' }, ['a', 'b'])).toEqual([])
    expect(at({ bauteil: 'dach' }, ['b'])).toEqual([expect.stringMatching(/Punkt 1.*„dach“/)])
    expect(at({ bauteil: 'fehlt' })).toEqual([expect.stringMatching(/Punkt 1.*„fehlt“/)])
    expect(at({ geschoss: 'dg', punkt: [1, 1] })).toEqual([])
    expect(at({ geschoss: 'ug', punkt: [1, 1] })).toEqual([expect.stringMatching(/Punkt 1.*„ug“/)])
    expect(at({ punkt: [1, 1] })).toEqual([])
    // Nothing can be said while the house is not readable.
    expect(at({ bauteil: 'fehlt' }, ['kaputt'])).toEqual([])
  })
})
