import { describe, expect, it } from 'vitest'
import { testHouse, testPlot } from '../kern/testhouse.ts'
import { parseHouse, parsePlot } from '../kern/validate.ts'
import { createWorld } from '../kern/walk.ts'
import { firstChoice, lightNotes, positionFor } from './light.ts'

const place = { breite: 48, laenge: 9, zeitzone: 'Europe/Berlin' }
const noon = { date: '2026-06-21', time: '13:30', sky: 'sonnig' } as const
const world = (height: number | null) => {
  const plot = testPlot()
  plot.nachbargebaeude![0]!.hoehe_m = height
  const [p, h] = [parsePlot(JSON.stringify(plot)), parseHouse(JSON.stringify(testHouse()))]
  if (!p.ok || !h.ok) throw new Error('test data')
  return createWorld(p.value, h.value)
}

it('starts with noon today', () => {
  expect(firstChoice(new Date(2026, 0, 5, 23, 59))).toEqual({ date: '2026-01-05', time: '12:00', sky: 'sonnig' })
})

describe('notes', () => {
  it('say nothing while everything is known', () => {
    expect(lightNotes(place, noon, world(6))).toEqual([])
    expect(lightNotes(place, noon, null)).toEqual([])
  })
  it('name what is missing', () => {
    expect(positionFor(null, noon)).toBeNull()
    // Nothing is loaded yet, so nothing is missing either.
    expect(lightNotes(null, noon, null)).toEqual([])
    expect(lightNotes(null, noon, world(6))).toEqual([expect.stringContaining('standort')])
    expect(lightNotes(place, noon, world(null))).toEqual([expect.stringContaining('ohne Schatten: Nachbar')])
  })
  it('leave a low sun in peace', () => {
    const early = { ...noon, time: '06:00' }
    expect(positionFor(place, early)!.altitude).toBeLessThan(10)
    expect(lightNotes(place, early, world(6))).toEqual([])
  })
  it('tell at night why it is dark', () => {
    expect(lightNotes(place, { ...noon, time: '01:00' }, world(6))).toEqual([expect.stringContaining('unter dem Horizont')])
  })
})
