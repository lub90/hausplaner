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
  noArea: (what: string) => `Der Umriss von „${what}“ hat keine Fläche.`,
  outlineWithoutWall: (storey: string, a: number[], b: number[]) =>
    `${storey}: Die Außenkante von (${a.join('; ')}) bis (${b.join('; ')}) ist teilweise ohne Wand.`,
  wallInStair: (wall: string, stair: string) => `Wand „${wall}“ steht in der Treppe „${stair}“.`,
  tightStair: (stair: string, end: 'unten' | 'oben', free: number) =>
    `Treppe „${stair}“ ${end}: nur ${format(free)} m bis zur Wand.`,
  roomInWall: (room: string, wall: string) => `Raum „${room}“ ragt in die Wand „${wall}“.`,
  doorStep: (door: string, difference: number) =>
    `Tür „${door}“: Draußen liegt der Boden ${format(Math.abs(difference))} m ${difference < 0 ? 'unter' : 'über'} dem Fußboden.`,
  stairFoot: (stair: string, gap: number) =>
    `Außentreppe „${stair}“ beginnt ${format(Math.abs(gap))} m ${gap < 0 ? 'unter' : 'über'} dem Gelände.`,
  compare: {
    house: 'Haus', storey: 'Geschoss', wall: 'Wand', room: 'Raum', stair: 'Treppe', floor: 'Bodenaufbau', roof: 'Dach',
    terrace: 'Terrasse', outsideStair: 'Außentreppe',
    openings: { tuer: 'Tür', fenster: 'Fenster', durchgang: 'Durchgang' },
    forms: { satteldach: 'Satteldach', walmdach: 'Walmdach', flachdach: 'Flachdach' },
    opening: 'Öffnung', type: 'Art', rearranged: (text: string) => `${text}, anders angeordnet`,
    none: 'ohne', name: 'Name', origin: 'Bezugspunkt', turn: 'Drehung', seaLevel: 'Fußboden Erdgeschoss über NN',
    level: 'Höhe über Erdgeschoss', slab: 'Deckenstärke', area: 'Fläche des Umrisses', size: 'Außenmaße x × y', shape: 'Form',
    corner: 'Kleinste Ecke', corners: (count: number) => `${count} Ecken`,
    length: 'Länge', thickness: 'Stärke', width: 'Breite', height: 'Höhe', sill: 'Brüstung', bearing: 'Tragend',
    start: 'Anfang', end: 'Ende', middle: 'Mitte', steps: 'Steigungen', leadsTo: 'Führt nach', foot: 'Unten', head: 'Oben',
    layers: 'Schichten', form: 'Form', slope: 'Neigung', ridge: 'Firstrichtung', kneeWall: 'Kniestock', overhang: 'Überstand',
    covering: 'Deckung', from: 'Höhe unten', to: 'Höhe oben',
  },
  noHead: 'Die Kopfdaten fehlen oder sind unvollständig. Sie stehen am Anfang der Datei zwischen zwei Zeilen „---“.',
  headAt: (line: number) => `Die Kopfdaten sind in Zeile ${line} nicht lesbar.`,
  headTooLong: 'Die Kopfdaten sind zu lang (mehr als 64 KB).',
  notReadable: 'So wäre der Punkt nicht wieder lesbar. Es wurde nichts gespeichert. Sind Felder sehr lang?',
  headAlias: 'Verweise (& und *) sind in den Kopfdaten nicht erlaubt.',
  noteId: 'Erlaubt sind Buchstaben, Ziffern, Unterstrich und Bindestrich.',
  pointVariant: (id: string, variant: string) => `Punkt ${id}: Die Variante „${variant}“ gibt es nicht.`,
  pointPlace: (id: string, place: string) => `Punkt ${id}: Den Ort „${place}“ gibt es in keiner der Varianten.`,
  talkVariant: (file: string, variant: string) => `${file}: Die Variante „${variant}“ gibt es nicht.`,
  talkPoint: (file: string, id: string) => `${file}: Den Punkt „${id}“ gibt es nicht.`,
  terrainInLine: 'Die Höhenpunkte liegen auf einer Linie und ergeben kein Gelände.',
}

export const format = (value: number, digits = 2) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
