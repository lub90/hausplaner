// German messages of the server and the check command.

export const texts = {
  usage: 'Aufruf: npm start -- --projekt <Projektordner> [--port 4173]',
  unknownArgument: (arg: string) => `Unbekannte Angabe „${arg}“.`,
  invalidPort: (port: string) => `Ungültiger Port „${port}“.`,
  noFolder: (dir: string) => `Projektordner nicht gefunden: ${dir}`,
  internal: (detail: string) => `Unerwarteter Fehler beim Laden: ${detail}`,
  missingFile: 'Die Datei fehlt.',
  unreadable: (detail: string) => `Die Datei ist nicht lesbar: ${detail}`,
  tooLarge: 'Die Datei ist zu groß (mehr als 5 MB).',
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
  summary: (variant: string, floor: string, low: string, high: string) =>
    `Variante ${variant}: Oberkante Erdgeschoss ${floor} m über NN, Gelände an den Hausecken ${low} bis ${high} m`,
  hint: (message: string) => `Hinweis     ${message}`,
  stairFoot: (id: string, bottom: string, ground: string) =>
    `Außentreppe ${id}: hoehe_von ${bottom}, Gelände am Fuß ${ground} (über Oberkante Erdgeschoss)`,
  noVariants: 'Noch keine Variante vorhanden.',
}
