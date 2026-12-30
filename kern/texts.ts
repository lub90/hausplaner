// German messages of the project check. The interface language is German (CLAUDE.md).

export const texts = {
  invalidJson: (detail: string) => `Kein gültiges JSON: ${detail}`,
  jsonAt: (line: string, column: string) => `Fehler in Zeile ${line}, Spalte ${column}.`,
  jsonIncomplete: 'Die Datei ist unvollständig oder kein JSON.',
  emptyFile: 'Die Datei ist leer.',
  duplicateId: (id: string) => `Die id „${id}“ kommt mehrfach vor.`,
  wallWithoutLength: (id: string) => `Wand „${id}“ hat keine Länge.`,
  stairWithoutLength: (id: string) => `Treppe „${id}“ hat keine Länge.`,
  unknownWall: (opening: string, wall: string) => `Öffnung „${opening}“: Wand „${wall}“ gibt es in diesem Geschoss nicht.`,
  openingTooLong: (opening: string, wall: string, length: number) =>
    `Öffnung „${opening}“ ragt über das Ende der Wand „${wall}“ hinaus (Wandlänge ${format(length)} m).`,
  openingTooHigh: (opening: string, height: number) =>
    `Öffnung „${opening}“ ist höher als die Wand an dieser Stelle (${format(height)} m).`,
  openingsOverlap: (a: string, b: string) => `Die Öffnungen „${a}“ und „${b}“ überschneiden sich.`,
  unknownStorey: (what: string, storey: string) => `„${what}“: Geschoss „${storey}“ gibt es nicht.`,
  stairNotUp: (stair: string) => `Treppe „${stair}“ muss in ein höheres Geschoss führen.`,
  storeysNotAscending: (storey: string) =>
    `Geschoss „${storey}“ muss höher liegen als das vorherige, und seine Decke muss dazwischen passen.`,
  unknownFloor: (room: string, floor: string) => `Raum „${room}“: Bodenaufbau „${floor}“ gibt es nicht.`,
  roofNotOnTop: 'Das Dach muss auf dem obersten Geschoss sitzen.',
  roofOutline: 'Das Dach braucht im obersten Geschoss derzeit einen rechteckigen Umriss mit vier Ecken parallel zu x und y.',
  roofSlope: 'Sattel- und Walmdach brauchen eine Neigung größer als 0.',
  hipRidge: 'Beim Walmdach muss der First entlang der längeren Seite laufen.',
  noArea: (what: string) => `Der Umriss von „${what}“ hat keine Fläche.`,
  terrainInLine: 'Die Höhenpunkte liegen auf einer Linie und ergeben kein Gelände.',
}

export const format = (value: number, digits = 2) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
