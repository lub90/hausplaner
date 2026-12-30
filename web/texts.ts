import { format } from '../kern/texts.ts'

export const texts = {
  variant: 'Variante',
  noVariant: 'keine',
  entrance: 'Zum Eingang',
  heights: 'Höhenlinien 1 m und 2 m',
  clearHeight: (height: number) => `${format(height)} m`,
  help: 'W A S D gehen · Umschalt schneller · Maus umsehen (Klick fängt die Maus, Esc gibt sie frei)',
  loading: 'Projekt wird geladen …',
  place: (floor: string, feet: number) => `${floor} · Boden ${format(feet)} m über NN`,
  outside: 'Draußen',
  problem: (file: string, kept: boolean) =>
    kept ? `Fehler in ${file}. Du siehst den letzten gültigen Stand.` : `Fehler in ${file}.`,
  warning: 'Warnung',
  drawing: 'Der neue Stand lässt sich nicht zeichnen.',
  disconnected: 'Verbindung zum Programm unterbrochen. Läuft „npm start“ noch?',
  nothingToShow: 'Es gibt noch kein gültiges Grundstück zum Anzeigen.',
  noWebgl: 'Der Browser kann keine 3D-Ansicht öffnen (WebGL fehlt).',
  estimated: 'Höhe geschätzt',
  unknown: 'Höhe unbekannt',
}
