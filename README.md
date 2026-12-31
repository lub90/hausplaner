# Hausplaner

Begehbares 3D-Modell für Hausentwürfe im Browser. Entwürfe liegen als Textdateien in einem eigenen Projektordner und lassen sich mit Claude per Sprache ändern.

Stand: erste lauffähige Version. Grundstück mit Hang, Nachbargebäude und Haus sind begehbar, die Umgebung bekommt Bilder aus dem Projekt, Änderungen an den Projektdateien erscheinen sofort. Stände einer Variante lassen sich speichern, benennen, ansehen, vergleichen und wiederherstellen; dafür muss der Projektordner ein eigenes git-Repository sein. Offene Punkte und Gespräche lassen sich filtern, bearbeiten, im Modell besuchen und als Liste für den nächsten Termin drucken. Als Zettel hängen sie in der 3D-Ansicht an Wänden, Fenstern, Möbeln und allen anderen Bauteilen oder in der Luft (Taste Z). Regeln aus Bebauungsplan und Landesrecht (bisher Baden-Württemberg) werden mit Wert, Abweichung und Fundstelle geprüft. Wohnfläche und Grundfläche werden nach der Wohnflächenverordnung berechnet, der Fußbodenaufbau je Raum mit fertiger und roher Höhe gezeigt. Jedes Geschoss gibt es auch als bemaßten 2D-Plan im Programm: Wand zu Wand, Wand zu 1-m- und 2-m-Linie, Abstände der Möbel. Hinweise zu Aufteilung, Tageslicht, Stauraum und Kostentreibern nennen den gemessenen Wert und die Stelle. Grundrisse gibt es als maßstäbliches PDF. Das Tageslicht wird aus Ort, Datum, Uhrzeit und Himmel berechnet und kommt nur durch die Öffnungen. Abends leuchten die Lampen, auch zum Ausschalten. Böden, Wände und Dach haben Materialien, Räume lassen sich mit Möbeln in echter Größe einrichten. Beim Begehen lassen sich Abstände frei messen. Geplantes steht in [docs/anforderungen.md](docs/anforderungen.md).

## Starten

Benötigt [Node.js](https://nodejs.org) ab Version 24.

```
npm install
npm start -- --projekt beispiele/musterhaus
```

Dann die angezeigte Adresse im Browser öffnen. Gehen mit W, A, S, D, umsehen mit der Maus, schneller mit Umschalt. Mit M misst du Abstände: Ein Klick setzt den Anfang, der nächste das Ende.

| Befehl | Zweck |
|---|---|
| `npm start -- --projekt <Ordner> [--port 4173]` | Ansicht starten |
| `npm run pruefen -- --projekt <Ordner>` | Projektdateien prüfen |
| `npm run beraten -- --projekt <Ordner>` | Aufteilung, Tageslicht, Stauraum und Kostentreiber einer Variante |
| `npm run bild -- --projekt <Ordner>` | Bilder der 3D-Ansicht machen (braucht Edge, Chrome oder Chromium) |
| `npm run stand -- --projekt <Ordner> liste` | Stände einer Variante auflisten, `speichern` oder `wiederherstellen` |
| `npm test`, `npm run typecheck` | Programm testen |

Ideen mit Claude Code besprechen, mit Blick auf Regeln, Maße und Aussehen: [docs/architekt-mit-claude.md](docs/architekt-mit-claude.md). Zum Beispiel Claude Code im Projektordner öffnen und schreiben: „Lies docs/architekt-mit-claude.md im Ordner des Hausplaners. Ich überlege, die Küche nach Osten zu legen.“

Claude Code schickt dabei gelesene Projektdateien und angesehene Bilder an seinen Anbieter, auch Umgebungsfotos, die in den Bildern zu sehen sind.

Entwürfe mit Claude Code ändern: [docs/aendern-mit-claude.md](docs/aendern-mit-claude.md), bewerten: [docs/bewerten-mit-claude.md](docs/bewerten-mit-claude.md).

## Mehr

Aufbau in [docs/architektur.md](docs/architektur.md), Datenformat in [docs/projektformat.md](docs/projektformat.md).

Das Programm ist nur zum Entwerfen und Ausprobieren gedacht. Es ersetzt weder Architekt noch Statiker noch eine Prüfung durch die Baubehörde.

Lizenz: [MIT](LICENSE)
