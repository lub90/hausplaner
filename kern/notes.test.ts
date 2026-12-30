import { describe, expect, it } from 'vitest'
import { agenda, editPoint, filterPoints, noteHints, parsePoint, parseTalk, type Point } from './notes.ts'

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
  ])('names the field when %j becomes %j', (from, to, message) => {
    expect(errors(file(HEAD.replace(from, to))).join('\n')).toMatch(message)
  })

  it.each([
    ['', /leer/],
    ['nur Text', /Kopfdaten/],
    ['---\nid: 1\nohne Ende', /Kopfdaten/],
    [file('- a\n- b'), /Kopfdaten/],
    [file('id: "offen'), /Zeile \d/],
    [file(`${HEAD}\nid: 002`), /Zeile \d/],
    [file(`x: &a [1]\ntitel: *a\n${HEAD.replace('titel: Kniestock\n', '')}`), /Verweise/],
    [file(`x: !!js/function "f"\n${HEAD}`), /Zeile \d/],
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
  it('writes a new file that reads back equal, whatever the text', () => {
    for (const nasty of ['---', 'a: b # c', '"', "'", '- x', '{', '001', 'ja', '2026-01-01', ' x ', 'null', '~', '&a', '*a', '!x', '<script>alert(1)</script>', 'ä\u2028b', 'a\nb: c']) {
      const p: Point = { ...point(), titel: nasty, mit: [nasty, 'b'], ort: { geschoss: 'eg', punkt: [1.25, -3] }, varianten: ['a'], text: `${nasty}\n---\nid: 9` }
      const result = parsePoint(editPoint(null, p))
      expect(result).toEqual({ ok: true, value: p })
    }
  })
  it('replaces the place completely', () => {
    const text = editPoint(null, { ...point(), ort: { geschoss: 'eg', punkt: [1, 2] } })
    expect(parsePoint(editPoint(text, { ...point(), ort: { bauteil: 'tuer' } }))).toMatchObject({ value: { ort: { bauteil: 'tuer' } } })
    expect(editPoint(text, { ...point(), ort: null })).not.toContain('ort')
  })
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
    const hints = noteHints([p('1', { varianten: ['a', 'fehlt'] })], [{ file: 'gespraeche/g.md', ...talk }], ['a'])
    expect(hints).toEqual([
      expect.stringMatching(/Punkt 1.*„fehlt“/), expect.stringMatching(/g\.md.*„weg“/), expect.stringMatching(/g\.md.*„99“/),
    ])
  })
})
