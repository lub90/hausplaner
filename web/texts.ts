import { format } from '../kern/texts.ts'

export const texts = {
  variant: 'Variante',
  noVariant: 'keine',
  entrance: 'Zum Eingang',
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
  close: 'Schließen',
  refused: (status: number) => `Das Programm hat die Anfrage abgelehnt (${status}).`,
  working: 'Einen Moment …',
  date: (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }),
  states: 'Stände',
  stateName: 'Name des Standes',
  stateNameHint: 'Name (optional)',
  save: 'Speichern',
  saved: (created: boolean, name: string | null) =>
    created ? `Gespeichert${name ? ` als „${name}“` : ''}.` : name ? `Der letzte Stand heißt jetzt „${name}“.` : 'Seit dem letzten Stand hat sich nichts geändert.',
  unsaved: 'Es gibt ungespeicherte Änderungen.',
  noStates: 'Noch kein Stand gespeichert.',
  unnamed: 'ohne Namen',
  view: 'Ansehen',
  restore: 'Wiederherstellen',
  restored: (changed: boolean, backup: boolean) =>
    `${changed ? 'Wiederhergestellt.' : 'Dieser Stand ist schon der aktuelle.'}${backup ? ' Deine ungespeicherten Änderungen liegen als eigener Stand in der Liste.' : ''}`,
  viewing: (state: string) => `Du siehst den alten Stand „${state}“ auf dem heutigen Grundstück.`,
  backToNow: 'Zurück zum aktuellen Entwurf',
}
