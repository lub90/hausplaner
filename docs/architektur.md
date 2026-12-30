# Architektur

Vorschlag für den Start. Wer beim Bauen einen guten Grund für etwas anderes findet, hält ihn hier fest.

## Trennung

| | Programm | Projekt |
|---|---|---|
| Inhalt | alle Funktionen | ein konkretes Haus mit Umgebung, Regeln, offenen Fragen und Rohdateien |
| Repository | dieses, öffentlich | eigenes, privat |
| Änderungen | durch Entwicklung | durch Entwürfe und Gespräche |

Start mit einem Projektordner: `npm start -- --projekt ../mein-projekt`

## Bausteine (TypeScript)

- `kern/`: Hausmodell, Geometrie, Flächen, Regelprüfung, Vergleich. Reine Funktionen ohne Oberfläche und Dateizugriff, mit Tests.
- `server/`: läuft nur lokal. Liest und prüft Projektdateien, meldet Änderungen an den Browser, liest und schreibt git-Stände, erzeugt PDFs.
- `web/`: 3D-Ansicht mit three.js, Varianten, Vergleich, Regeln und offene Punkte.

## Varianten und Stände

- **Variante:** eine Alternative, ein Ordner unter `varianten/`. Keine git-Branches, weil sonst immer nur eine sichtbar wäre.
- **Stand:** ein Commit im Projekt. Benannte Stände sind git-Tags `stand/<name>`.
- **Vergleich:** zwei beliebige Paare aus Variante und Stand. Alte Stände liest der Server mit `git show`, ohne den Arbeitsordner zu verändern.

Verglichen werden Maße, Räume, Flächen und Regelergebnisse. In 3D schaltet man am selben Standort zwischen beiden um.

Beim Speichern nimmt das Programm nur die Dateien der betroffenen Variante in den Commit. Wiederherstellen erzeugt einen neuen Commit, die Geschichte wird nie umgeschrieben.

## Schutz der Projektdaten

- Der Server hört nur auf `127.0.0.1` und gibt nur Dateien aus dem Projektordner aus.
- Es gibt keine Funktion zum Pushen.
- Fehlt im Projekt die Push-Sperre (`core.hooksPath`), zeigt das Programm eine Warnung.
