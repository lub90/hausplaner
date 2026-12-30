import { getPosition } from 'suncalc'
import type { Vec3 } from './plane.ts'
import type { Place } from './schema.ts'

export interface SunPosition {
  /** Degrees above the horizon, refraction included. */
  altitude: number
  /** Degrees from north over east. */
  azimuth: number
}

/** The moment at which clocks in a zone show this date (YYYY-MM-DD) and time (HH:MM). */
export function instant(date: string, time: string, zone: string): Date {
  const wanted = Date.parse(`${date}T${time}:00Z`)
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  })
  const ahead = (moment: number) => {
    const part = Object.fromEntries(format.formatToParts(moment).map((p) => [p.type, Number(p.value)])) as Record<string, number>
    return Date.UTC(part.year!, part.month! - 1, part.day, part.hour, part.minute, part.second) - moment
  }
  // The offset may differ between the guess and the result, around the change of the clocks.
  const guess = wanted - ahead(wanted)
  return new Date(wanted - ahead(guess))
}

export function sunPosition({ breite, laenge, zeitzone }: Place, date: string, time: string): SunPosition {
  const { altitude, azimuth } = getPosition(instant(date, time, zeitzone), breite, laenge)
  return { altitude, azimuth }
}

/** Unit vector with x east, y north, z up. */
export function directionOf({ altitude, azimuth }: SunPosition): Vec3 {
  const [h, a] = [(altitude * Math.PI) / 180, (azimuth * Math.PI) / 180]
  return [Math.cos(h) * Math.sin(a), Math.cos(h) * Math.cos(a), Math.sin(h)]
}
