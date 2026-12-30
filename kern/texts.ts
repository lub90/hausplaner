// German messages of the project check. The interface language is German (CLAUDE.md).

export const texts = {
  invalidJson: (detail: string) => `Kein gültiges JSON: ${detail}`,
  jsonAt: (line: string, column: string) => `Fehler in Zeile ${line}, Spalte ${column}.`,
  jsonIncomplete: 'Die Datei ist unvollständig oder kein JSON.',
  emptyFile: 'Die Datei ist leer.',
  duplicateId: (id: string) => `Die id „${id}“ kommt mehrfach vor.`,
  wallWithoutLength: (id: string) => `Wand „${id}“ hat keine Länge.`,
  stairWithoutLength: (id: string) => `Treppe „${id}“ hat keine Länge.`,
  unknownTexture: (id: string) => `Textur „${id}“ gibt es nicht.`,
  fenceWithoutLength: (id: string) => `Zaun „${id}“ hat keine Länge.`,
  unknownNeighbour: (name: string) => `Nachbargebäude „${name}“ gibt es im Grundstück nicht.`,
  unknownEdge: (name: string, edge: number) => `Nachbargebäude „${name}“: Kante ${edge} gibt es nicht.`,
  edgeWithoutLength: (name: string, edge: number) => `Nachbargebäude „${name}“: Kante ${edge} hat keine Länge, daran lässt sich kein First ausrichten.`,
  fencesTooLong: (most: number) => `Alle Zäune zusammen sind länger als ${most} m.`,
  eavesTooHigh: (name: string) => `Nachbargebäude „${name}“: Die Traufe muss unter der Höhe des Gebäudes liegen.`,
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
  dormerRoof: 'Gauben gibt es derzeit nur beim Satteldach.',
  dormerTooWide: (id: string) => `Gaube „${id}“ ragt seitlich über das Dach hinaus.`,
  dormerTooNarrow: (id: string) => `Gaube „${id}“ ist zu schmal für ihre Wände.`,
  dormerTooHigh: (id: string, ridge: number) => `Gaube „${id}“ muss niedriger sein als der First (${format(ridge)} m).`,
  dormerTooLow: (id: string, height: number) => `Gaube „${id}“ liegt unter dem Dach. An ihrer Front ist es schon ${format(height)} m hoch.`,
  dormerTooFlat: (id: string) => `Gaube „${id}“ ist zu flach: Das Dach erreicht ihre Höhe schon in der Frontwand.`,
  dormersOverlap: (a: string, b: string) => `Die Gauben „${a}“ und „${b}“ überschneiden sich.`,
  gableOverhang: 'Einen eigenen Überstand am Giebel gibt es nur beim Satteldach.',
  rooftopRoof: 'Solarflächen, Dachfenster und Schornsteine gibt es derzeit nur beim Satteldach.',
  rooftopAside: (id: string) => `„${id}“ ragt seitlich über das Dach hinaus.`,
  rooftopEaves: (id: string) => `„${id}“ ragt über die Traufe hinaus.`,
  rooftopRidge: (id: string) => `„${id}“ ragt über den First hinaus.`,
  rooftopsOverlap: (a: string, b: string) => `„${a}“ und „${b}“ überschneiden sich auf dem Dach.`,
  duplicateBuilding: (name: string) => `Nachbargebäude „${name}“ kommt mehrfach vor.`,
  tooManyCorners: (most: number) => `Alle Geländestufen zusammen haben mehr als ${most} Ecken.`,
  edgesTooLong: (most: number) => `Alle senkrechten Kanten im Gelände zusammen sind länger als ${most} m.`,
  modelTooDetailed: (most: number) => `Das Modell des Nachbargebäudes ist zu fein: Wände, Öffnungen, Geschosse, Terrassen, Stützen und Treppenstufen sind zusammen mehr als ${most}.`,
  unknownStep: (id: string) => `Die Geländestufe „${id}“ gibt es im Grundstück nicht.`,
  tooManyModels: (most: number) => `Es sind höchstens ${most} Modelle von Nachbargebäuden möglich.`,
  misplacedModel: (name: string) => `Nachbargebäude „${name}“: Das Modell steht nicht auf dem Grundriss aus dem Grundstück.`,
  openingBelowWall: (opening: string, height: number) =>
    `Öffnung „${opening}“ beginnt unter der Gaubenwand. Diese beginnt ${format(height)} m über dem Boden.`,
  noArea: (what: string) => `Der Umriss von „${what}“ hat keine Fläche.`,
  outlineWithoutWall: (storey: string, a: number[], b: number[]) =>
    `${storey}: Die Außenkante von (${a.join('; ')}) bis (${b.join('; ')}) ist teilweise ohne Wand.`,
  wallInStair: (wall: string, stair: string) => `Wand „${wall}“ steht in der Treppe „${stair}“.`,
  slantedStair: (stair: string) =>
    `Treppe „${stair}“: Der letzte Lauf liegt schräg zum ersten, der Boden oben schließt dann nicht an.`,
  tightStair: (stair: string, end: 'unten' | 'oben', free: number) =>
    `Treppe „${stair}“ ${end}: nur ${format(free)} m bis zur Wand.`,
  roomInWall: (room: string, wall: string) => `Raum „${room}“ ragt in die Wand „${wall}“.`,
  doorStep: (door: string, difference: number) =>
    `Tür „${door}“: Draußen liegt der Boden ${format(Math.abs(difference))} m ${difference < 0 ? 'unter' : 'über'} dem Fußboden.`,
  windowInSoil: (window: string, depth: number) =>
    `Fenster „${window}“: Die Unterkante liegt ${format(depth)} m unter dem Gelände oder der Terrasse davor.`,
  stairFoot: (stair: string, gap: number) =>
    `Außentreppe „${stair}“ beginnt ${format(Math.abs(gap))} m ${gap < 0 ? 'unter' : 'über'} dem Gelände.`,
  terrainInLine: 'Die Höhenpunkte liegen auf einer Linie und ergeben kein Gelände.',
}

export const format = (value: number, digits = 2) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
