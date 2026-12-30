# Hausplaner

Begehbares 3D-Modell für Hausentwürfe im Browser. Entwürfe liegen als Textdateien in einem eigenen Projektordner und lassen sich mit Claude per Sprache ändern.

Stand: erste lauffähige Version. Grundstück mit Hang, Nachbargebäude und Haus sind begehbar, die Umgebung bekommt Bilder aus dem Projekt, Änderungen an den Projektdateien erscheinen sofort. Als Nächstes kommen Varianten und Stände, siehe [docs/anforderungen.md](docs/anforderungen.md).

## Starten

Benötigt [Node.js](https://nodejs.org) ab Version 24.

```
npm install
npm start -- --projekt beispiele/musterhaus
```

Dann die angezeigte Adresse im Browser öffnen. Gehen mit W, A, S, D, umsehen mit der Maus, schneller mit Umschalt.

| Befehl | Zweck |
|---|---|
| `npm start -- --projekt <Ordner> [--port 4173]` | Ansicht starten |
| `npm run pruefen -- --projekt <Ordner>` | Projektdateien prüfen |
| `npm test`, `npm run typecheck` | Programm testen |

Entwürfe mit Claude Code ändern: [docs/aendern-mit-claude.md](docs/aendern-mit-claude.md).

## Mehr

Aufbau in [docs/architektur.md](docs/architektur.md), Datenformat in [docs/projektformat.md](docs/projektformat.md).

Das Programm ist nur zum Entwerfen und Ausprobieren gedacht. Es ersetzt weder Architekt noch Statiker noch eine Prüfung durch die Baubehörde.

Lizenz: [MIT](LICENSE)
