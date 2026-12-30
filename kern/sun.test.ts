import { describe, expect, it } from 'vitest'
import { directionOf, instant, sunPosition } from './sun.ts'

const at = (breite: number, laenge: number, zeitzone: string) => ({ breite, laenge, zeitzone })

describe('time', () => {
  it('follows summer and winter time of the zone', () => {
    expect(instant('2026-01-15', '12:00', 'Europe/Berlin').toISOString()).toBe('2026-01-15T11:00:00.000Z')
    expect(instant('2026-07-15', '12:00', 'Europe/Berlin').toISOString()).toBe('2026-07-15T10:00:00.000Z')
    expect(instant('2026-07-15', '00:30', 'Europe/Berlin').toISOString()).toBe('2026-07-14T22:30:00.000Z')
    expect(instant('2026-07-15', '12:00', 'Asia/Kolkata').toISOString()).toBe('2026-07-15T06:30:00.000Z')
    // Just before and after the clocks change on 29 March 2026.
    expect(instant('2026-03-29', '01:30', 'Europe/Berlin').toISOString()).toBe('2026-03-29T00:30:00.000Z')
    expect(instant('2026-03-29', '03:30', 'Europe/Berlin').toISOString()).toBe('2026-03-29T01:30:00.000Z')
    // 02:30 does not exist that day, and exists twice on 25 October: within the hour around it.
    expect(['2026-03-29T00:30:00.000Z', '2026-03-29T01:30:00.000Z']).toContain(instant('2026-03-29', '02:30', 'Europe/Berlin').toISOString())
    expect(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']).toContain(instant('2026-10-25', '02:30', 'Europe/Berlin').toISOString())
  })
})

describe('sun', () => {
  it('stands where the published example of the NREL algorithm says', () => {
    // Reda, Andreas: Solar Position Algorithm for Solar Radiation Applications, NREL/TP-560-34302, 12:30:30 there.
    const sun = sunPosition(at(39.742476, -105.1786, 'America/Denver'), '2003-10-17', '13:30')
    // Mountain Daylight Time; the example gives zenith 50.11162° and azimuth 194.34024° half a minute later.
    expect(sun.altitude).toBeCloseTo(39.89, 1)
    expect(sun.azimuth).toBeCloseTo(194.2, 1)
  })
  it('culminates at 90° - latitude ± 23.44° on the solstices, in the south', () => {
    const highest = (date: string) => {
      const all = Array.from({ length: 24 * 60 }, (_, i) => sunPosition(at(48, 9, 'Europe/Berlin'), date, `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`))
      return all.reduce((a, b) => (b.altitude > a.altitude ? b : a))
    }
    const [june, december] = [highest('2026-06-21'), highest('2026-12-21')]
    expect(june.altitude).toBeCloseTo(90 - 48 + 23.44, 1)
    expect(december.altitude).toBeCloseTo(90 - 48 - 23.44, 0)
    for (const { azimuth } of [june, december]) expect(Math.abs(azimuth - 180)).toBeLessThan(1)
  })
  it('stands north at noon in the south, and stays below the horizon in the polar night', () => {
    expect(Math.cos((sunPosition(at(-34, 18.4, 'Africa/Johannesburg'), '2026-12-21', '12:45').azimuth * Math.PI) / 180)).toBeGreaterThan(0.9)
    expect(sunPosition(at(78, 15, 'Europe/Oslo'), '2026-12-21', '12:00').altitude).toBeLessThan(0)
    expect(sunPosition(at(78, 15, 'Europe/Oslo'), '2026-06-21', '00:00').altitude).toBeGreaterThan(10)
  })
  it('gives directions with x east, y north, z up', () => {
    const rounded = (azimuth: number, altitude: number) => directionOf({ azimuth, altitude }).map((v) => Math.round(v * 1000) / 1000 + 0)
    expect(rounded(0, 0)).toEqual([0, 1, 0])
    expect(rounded(90, 0)).toEqual([1, 0, 0])
    expect(rounded(180, 30)).toEqual([0, -0.866, 0.5])
  })
})
