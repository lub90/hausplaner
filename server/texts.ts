// German messages of the server and the check command.

import type { RuleResult } from '../kern/rules.ts'
import { texts as common } from '../kern/texts.ts'

export const texts = {
  usage: 'Aufruf: npm start -- --projekt <Projektordner> [--port 4173]',
  unknownArgument: (arg: string) => `Unbekannte Angabe „${arg}“.`,
  invalidPort: (port: string) => `Ungültiger Port „${port}“.`,
  noFolder: (dir: string) => `Projektordner nicht gefunden: ${dir}`,
  internal: (detail: string) => `Unerwarteter Fehler beim Laden: ${detail}`,
  missingFile: 'Die Datei fehlt.',
  unreadable: (detail: string) => `Die Datei ist nicht lesbar: ${detail}`,
  tooLarge: (max: number) => `Die Datei ist zu groß (mehr als ${max < 1024 * 1024 ? `${max / 1024} KB` : `${max / 1024 / 1024} MB`}).`,
  notUtf8: 'Die Datei ist nicht als UTF-8 gespeichert, Umlaute gingen verloren. Bitte im Editor mit der Kodierung UTF-8 speichern.',
  imageTooLarge: 'Das Bild ist zu groß (mehr als 10 MB).',
  tooManyPixels: (most: number) => `Das Bild hat zu viele Pixel (mehr als ${most} Pixel breit oder hoch).`,
  tooManyPixelsTogether: 'Die Bilder haben zusammen zu viele Pixel. Dieses wird nicht gezeigt, bitte Bilder verkleinern.',
  noImage: 'Die Datei ist kein Bild im Format JPEG, PNG oder WebP.',
  image: (id: string, message: string) => `Bild zu „${id}“: ${message}`,
  outside: 'Der Verweis führt aus dem Projektordner hinaus.',
  activeVariantMissing: (name: string) => `aktive_variante: Die Variante „${name}“ gibt es nicht.`,
  noPushLock:
    'Dieses Projekt ist vertraulich, hat aber keine Push-Sperre. Bitte im Projektordner einrichten: git config core.hooksPath .githooks',
  portInUse: (port: number) => `Port ${port} ist schon belegt. Mit --port einen anderen wählen.`,
  running: (name: string, url: string) => `${name}: ${url} (Beenden mit Strg+C)`,
  notBuilt: 'Die Oberfläche ist nicht gebaut. Bitte mit „npm start“ starten.',
  ok: (file: string) => `in Ordnung  ${file}`,
  bad: (file: string, message: string) => `FEHLER      ${file}: ${message}`,
  warning: (message: string) => `WARNUNG     ${message}`,
  notes: (points: number, talks: number) => `Gelesen     ${points} ${points === 1 ? 'Punkt' : 'Punkte'}, ${talks} ${talks === 1 ? 'Gespräch' : 'Gespräche'}`,
  summary: (variant: string, floor: string, low: string, high: string) =>
    `Variante ${variant}: Oberkante Erdgeschoss ${floor} m über NN, Gelände an den Hausecken ${low} bis ${high} m`,
  hint: (message: string) => `Hinweis     ${message}`,
  areas: (living: string, floor: string, footprint: string) =>
    `Wohnfläche ${living}, Fläche aller Räume ${floor}, Grundfläche des Hauses ${footprint}`,
  unclear: (reason: string) => `unklar      ${reason}`,
  stairFoot: (id: string, bottom: string, ground: string) =>
    `Außentreppe ${id}: hoehe_von ${bottom}, Gelände am Fuß ${ground} (über Oberkante Erdgeschoss)`,
  badRequest: 'Die Anfrage ist unvollständig oder falsch aufgebaut.',
  requestTooLarge: 'Die Anfrage ist zu groß.',
  unexpected: 'Unerwarteter Fehler. Einzelheiten stehen im Fenster, in dem das Programm läuft.',
  tooManyFiles: (max: number) => `Mehr als ${max} Dateien. Es werden nur die ersten ${max} gelesen.`,
  pointTwice: (id: string, file: string) => `id: Die Nummer „${id}“ gibt es schon in ${file}.`,
  pointTitle: 'Der Titel fehlt.',
  pointLink: 'Der Ordner punkte oder die Datei ist eine Verknüpfung. Dorthin schreibt das Programm nicht.',
  ruleTwice: (id: string, file: string) => `Die Regel „${id}“ gibt es schon in ${file}.`,
  ruleSet: (message: string) => `regelsatz: ${message}`,
  ruleSetName: (name: string) => `Regelsatz ${name}`,
  ruleSetUnknown: (land: string, all: string[]) => `Einen Regelsatz „${land}“ gibt es nicht. Zur Wahl stehen: ${all.join(', ')}.`,
  rule: ({ outcome, id, title, measured, valueText, requiredText, deviationText, reasons, text, source }: RuleResult) => {
    const value = measured && [`${measured} ${valueText ?? 'unbekannt'}`, requiredText, deviationText && `Abweichung ${deviationText}`].filter(Boolean).join(', ')
    const sentences = [value, text, ...reasons, `Quelle: ${source}`].filter((s) => s !== null).map((s) => s.replace(/\.$/, ''))
    return `${common.outcomes[outcome].padEnd(12)}${id} (${title}): ${sentences.join('. ')}`
  },
  pointUnknown: 'Dieser Punkt ist nicht bekannt. Wurde er gelöscht?',
  pointChanged: 'Der Punkt wurde inzwischen geändert. Es wurde nichts gespeichert. Bitte neu öffnen und die Änderung noch einmal eintragen.',
  pointWrite: (code: string) => `Der Punkt lässt sich nicht speichern (${code}). Ist die Datei gerade in einem anderen Programm geöffnet?`,
  gitCommand: (command: string) => `git ${command} ist nicht vorgesehen.`,
  noGit: 'git ist nicht installiert. Ohne git lassen sich keine Stände speichern.',
  gitFailed: (detail: string) => `git meldet: ${detail}`,
  noRepository:
    'Der Projektordner ist kein eigenes git-Repository, deshalb gibt es keine Stände. Einrichten im Projektordner mit: git init',
  noGitUser:
    'git kennt deinen Namen noch nicht. Bitte im Projektordner einrichten: git config user.name "Name" und git config user.email "Adresse"',
  unknownVariant: (id: string) => `Die Variante „${id}“ gibt es nicht.`,
  stateUnknown: (state: string) => `Der Stand „${state}“ ist nicht bekannt.`,
  stateWithoutVariant: (id: string) => `In diesem Stand gibt es die Variante „${id}“ nicht.`,
  stateInvalid: (detail: string) => `Dieser Stand ist nicht mehr gültig: ${detail}`,
  stateName: (max: number) =>
    `Der Name passt nicht. Erlaubt sind Buchstaben, Ziffern, Punkt, Unterstrich und Bindestrich, höchstens ${max} Zeichen, am Anfang ein Buchstabe oder eine Ziffer.`,
  stateExists: (name: string, variant: string | null) => `Den Namen „${name}“ gibt es schon${variant ? ` (Variante „${variant}“)` : ''}.`,
  savedWithoutName: (detail: string) => `Der Stand ist gespeichert, aber ohne Namen. ${detail}`,
  noBranch: 'Im Projekt ist gerade kein Branch ausgewählt. Ein neuer Stand ginge dort leicht verloren. Bitte zuerst zu einem Branch wechseln: git switch <Branch>',
  mergeOpen: 'Im Projekt ist eine Zusammenführung (merge) nicht abgeschlossen. Bitte erst beenden oder abbrechen.',
  nestedRepository: 'Im Ordner der Variante liegt ein eigenes git-Repository. Seine Dateien würden nicht mitgespeichert. Bitte den Ordner .git dort entfernen oder verschieben.',
  linkInside: 'Im Ordner der Variante liegt eine Verknüpfung. git speichert nur die Verknüpfung, nicht den Inhalt. Bitte durch die echte Datei ersetzen.',
  houseIgnored: 'git ignoriert haus.json dieser Variante, deshalb lässt sie sich nicht speichern. Bitte die Datei .gitignore im Projekt anpassen.',
  overlooked: (file: string, option: string) =>
    // A command to copy only with a name that no shell takes for more than a name.
    `git übersieht Änderungen an ${file}, weil es so eingestellt ist. Sie würden nicht gesichert. Bitte im Projektordner aufheben: ${/^[\p{L}\p{N} _./-]+$/u.test(file) ? `git update-index ${option} "${file}"` : `git update-index mit ${option} und dieser Datei`}`,
  otherSpelling: (file: string) => `git kennt diesen Ordner in anderer Schreibweise: ${file}. Bitte den Ordner wieder so benennen.`,
  changedMeanwhile: 'Die Variante hat sich gerade geändert. Es wurde nichts wiederhergestellt, bitte noch einmal versuchen.',
  restoreFailed: (detail: string, undone: boolean, commit: string) =>
    `Das Wiederherstellen ist fehlgeschlagen. ${undone ? 'Die Variante ist wie vorher.' : 'Die Dateien der Variante sind jetzt gemischt.'} Sicherung des vorherigen Zustands: ${commit}. ${detail}`,
  saveInvalid: (detail: string) => `haus.json ist gerade ungültig und wird deshalb nicht gespeichert: ${detail}`,
  saveMessage: (variant: string, name: string | null) => `Variante ${variant}: ${name ? `Stand „${name}“` : 'Stand gespeichert'}`,
  backupMessage: (variant: string) => `Variante ${variant}: Sicherung vor dem Wiederherstellen`,
  restoreMessage: (variant: string, state: string) => `Variante ${variant}: Stand „${state}“ wiederhergestellt`,
  ignoredInTheWay: (file: string) =>
    `Der alte Stand würde ${file} überschreiben. git ignoriert diese Datei, sie ist also nirgends gesichert. Bitte zuerst verschieben oder umbenennen.`,
  stateUsage: `Aufruf: npm run stand -- --projekt <Projektordner> [--variante <Ordner>] <Aufgabe>
  liste
  speichern [--name <Name>]
  wiederherstellen --stand <Name oder Kennung>`,
  stateList: (variant: string, count: number) => `Variante ${variant}: ${count} ${count === 1 ? 'Stand' : 'Stände'}`,
  stateLine: (commit: string, date: string, names: string[], message: string) =>
    `${commit}  ${date.slice(0, 16).replace('T', ' ')}  ${names.map((n) => `„${n}“ `).join('')}${message}`,
  unsaved: 'Es gibt Änderungen, die noch nicht gespeichert sind.',
  saved: (variant: string, commit: string, name: string | null, created: boolean) =>
    `Variante ${variant}: ${created ? `gespeichert als ${commit}` : `unverändert seit ${commit}`}${name ? `, Name „${name}“` : ''}`,
  backup: (commit: string) => `Sicherung der ungespeicherten Änderungen: ${commit}`,
  restored: (variant: string, state: string) => `Variante ${variant}: Stand „${state}“ ist wiederhergestellt.`,
  alreadyThere: 'Dieser Stand ist schon der aktuelle.',
  outcomes: common.outcomes,
  plan: {
    title: 'Grundriss',
    variant: 'Variante',
    opening: (width: string, height: string) => `${width} × ${height}`,
    sill: (height: string) => `BRH ${height}`,
    stair: (steps: number, rise: string, run: string) => `${steps} Stg. ${rise} / ${run} cm`,
    living: (area: string) => `Wohnfläche ${area} m²`,
    livingUnclear: 'Wohnfläche unklar',
    size: (x: string, y: string) => `${x} × ${y} m`,
    clearHeight: (height: number) => `lichte Höhe ${height} m`,
    north: 'N',
    scale: (scale: number) => `Maßstab 1:${scale}`,
    print: 'Maße in Metern. In Originalgröße drucken (100 %).',
    doors: 'Wände in 1 m Höhe geschnitten, niedrigere weiß. Türen ohne Anschlag (nicht im Modell).',
    areas: (floor: string, living: string) => `Raumfläche ${floor}, Wohnfläche ${living} (Terrassen nicht enthalten)`,
    state: (state: string) => `Stand: ${state}`,
    date: (date: string) => `Erstellt am ${date}`,
    draft: 'Entwurf, kein Plan für die Bauausführung',
    confidential: 'Vertraulich',
    tooLarge: (storey: string, scale: number, smaller: boolean) =>
      `${storey} passt im Maßstab 1:${scale} nicht auf A3. ${smaller ? 'Bitte 1:100 wählen.' : 'Ein kleinerer Maßstab ist noch nicht vorgesehen.'}`,
    outside: (storey: string) => `${storey}: Wände, Treppen oder Räume liegen weit außerhalb des Geschossumrisses und passen nicht auf das Blatt. Bitte die Koordinaten in haus.json prüfen.`,
    unsaved: 'nicht gespeicherter Arbeitsstand',
    saved: (names: string[], date: string, commit: string) => `${names.length ? `${names.join(', ')}, ` : ''}gespeichert am ${date} (${commit})`,
    scaleUnknown: 'Diesen Maßstab gibt es nicht. Möglich sind 1:100 und 1:50.',
    invalid: 'haus.json ist gerade ungültig. Einen Grundriss gibt es erst, wenn der Fehler behoben ist.',
  },
  adviceUsage: 'Aufruf: npm run beraten -- --projekt <Projektordner> [--variante <Ordner>]',
  adviceFor: (variant: string) => `Variante ${variant}`,
  advice: (kind: string, place: string, id: string | null, text: string) => `${kind.padEnd(12)}${place}${id === null ? '' : ` [${id}]`}: ${text}`,
  pictureUsage: `Aufruf: npm run bild -- --projekt <Projektordner> [--variante <Ordner>] [--ansicht "<Ansicht>"]... [--ordner <Zielordner>] [--warten <Sekunden>]
  Ansichten: aussen=sued, bauteil=<id>, "geschoss=<id>&punkt=3.5,2", punkt=12,8, dazu &blick=<0 bis 360, 0 ist Norden> und &neigung=<Grad>
  Ohne --ansicht: das Haus von allen vier Seiten`,
  pictureVariant: 'Die Variante bitte mit --variante angeben, nicht in der Ansicht.',
  pictureWait: '--warten braucht eine Zahl von 0 bis 600.',
  tooManyPictures: (most: number) => `Höchstens ${most} Ansichten auf einmal.`,
  pictureNoHouse: (variant: string) => `Die Variante „${variant}“ hat gerade kein gültiges Haus oder Grundstück.`,
  pictureNoPlace: (view: string) => `Ansicht „${view}“: Diese Stelle gibt es nicht, oder dort kann niemand stehen.`,
  pictureInProgram: 'Bilder zeigen Daten deines Projekts und dürfen nicht in den Ordner des Programms oder eine andere Kopie davon, denn das Programm ist öffentlich. Bitte einen anderen Ordner wählen.',
  noBrowser: 'Weder Edge noch Chrome gefunden. Den Pfad des Programms bitte in der Umgebungsvariable HAUSPLANER_BROWSER angeben.',
  pictureDelete: (folder: string) => `Die Bilder zeigen dein Projekt. Wenn sie nicht mehr gebraucht werden, bitte diesen Ordner löschen: ${folder}`,
  browserLeft: (folder: string) => `Das Profil des Browsers ließ sich nicht löschen, bitte selbst löschen: ${folder}`,
  browserNoStart: (detail: string) => `Der Browser ließ sich nicht starten: ${detail}`,
  browserEnded: 'Der Browser hat sich unerwartet beendet.',
  browserSlow: (what: string) => `Der Browser antwortet nicht (${what}).`,
  browserError: (detail: string) => `Der Browser meldet: ${detail}`,
  picturePage: (message: string) => `Die Seite meldet: ${message}`,
  picture: (file: string, view: string) => `${file}  (${view})`,
  pictureLight: (share: number) => (share >= 1 ? 'Licht fertig berechnet.' : share < 0 ? 'Das Licht ließ sich nicht berechnen, Helligkeit nicht beurteilen.' : `Licht erst zu ${Math.round(share * 100)} % berechnet, Helligkeit nur grob beurteilen. Mehr Zeit mit --warten.`),
  noVariants: 'Noch keine Variante vorhanden.',
}
