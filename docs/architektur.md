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
- `web/`: 3D-Ansicht mit three.js, 2D-Plan, Tageslicht, Varianten, Vergleich, Regeln und offene Punkte.

## Umsetzung

- Node führt TypeScript direkt aus. Vite baut nur die Seite nach `dist/`, `npm start` erledigt das mit.
- Der Server hält je Datei den letzten gültigen Stand. Nach jeder Änderung schickt er dem Browser eine Nachricht (Server-Sent Events), der Browser holt das ganze Modell neu und behält seinen Standort.
- `kern/walk.ts` entscheidet, wo man stehen und gehen kann. Die Ansicht zeichnet nur.
- Unter Dachschrägen bückt man sich, unter 1 m lichter Höhe geht es nicht weiter. Linien zeigen, wo 1 m und 2 m erreicht sind.
- Man geht als Person von 1,70 m (Augen auf 1,58 m, 1,5 m/s). Der Blickwinkel richtet sich nach dem Fenster: 80 Grad in der Breite, in der Höhe 45 bis 75 Grad (`web/view.ts`).
- Gelände im Haus und unter Terrassen wird beim Zeichnen genau am Umriss weggelassen, unter dem untersten Geschoss entsteht ein Sockel bis zum Boden.
- Das Gelände besteht aus der Vermessung und den Stufen des Grundstücks. Eine Funktion (`createGround`) liefert die Höhe für Gehen, Hinweise und Zeichnung. Gezeichnet wird es in Schichten, die genau an den Umrissen enden, dazu die senkrechten Flächen.
- Genaue Nachbarhäuser nutzen Format, Prüfung und Zeichnung des eigenen Hauses.
- Das Programm kann Bilder zeigen, die Bilder selbst gehören zum Projekt. Der Browser fordert sie über ihre `id` an, nie über einen Pfad. Ein geändertes Bild bekommt eine neue Adresse, alle anderen bleiben geladen.
- Bedrohungen und Schutzregeln: `docs/threat-model/README.md`.

## Varianten und Stände

- **Variante:** eine Alternative, ein Ordner unter `varianten/`. Keine git-Branches, weil sonst immer nur eine sichtbar wäre.
- **Stand:** ein Commit im Projekt. Benannte Stände sind git-Tags `stand/<name>`.
- **Vergleich:** zwei beliebige Paare aus Variante und Stand. Alte Stände liest der Server mit `git show`, ohne den Arbeitsordner zu verändern.

Verglichen werden Lage, Maße, Räume, Flächen und Regelergebnisse. `kern/compare.ts` ordnet die Bauteile nach Art und `id` zu, die Seite rechnet selbst. Öffnungen zählen nach ihrem Ort im Haus, nicht nach dem Abstand auf der Wand. Ist die aktuelle Datei oder ein alter Stand ungültig, gibt es eine Meldung statt eines Vergleichs. In 3D schaltet man am selben Standort zwischen beiden um.

Beim Speichern nimmt das Programm nur die Dateien der betroffenen Variante in den Commit. Wiederherstellen erzeugt einen neuen Commit, die Geschichte wird nie umgeschrieben. Ungespeicherte Änderungen kommen vorher in einen eigenen Commit.

- Der Projektordner muss ein eigenes git-Repository sein. Liegt er nur in einem anderen, speichert das Programm nichts.
- Die Nachricht eines Tags nennt die Variante. Der Name erscheint nur bei ihr, von Hand gesetzte Tags bei allen.
- Nur Projektordner von Leuten öffnen, denen du vertraust: Filter aus den git-Einstellungen des Projekts laufen schon beim Auflisten der Stände mit, Hooks beim Speichern und Wiederherstellen.
- Ein alter Stand zeigt das alte Haus auf dem heutigen Grundstück.
- `server/git.ts` kennt eine feste Liste von git-Befehlen, `server/states.ts` baut darauf Speichern, Liste, Ansehen und Wiederherstellen. Seite und `npm run stand` nutzen dasselbe.

## Punkte und Gespräche

Die Dateien bleiben der einzige Speicher, Seite und Claude Code ändern dieselben. `kern/notes.ts` liest sie und ändert beim Speichern nur, was anders ist: Kommentare und fremde Felder bleiben (Paket `yaml`). `server/points.ts` schreibt nur bekannte oder neue Dateien in `punkte/` und vergleicht vorher einen Fingerabdruck, damit keine fremde Änderung verloren geht. `kern/visit.ts` sucht zu einem Ort einen freien Standplatz mit Blick darauf. Die Liste für den Termin ist eine Druckansicht des Browsers.

Zettel in 3D sind dieselben Punkte mit einem Ort:

- `kern/pins.ts` rechnet zwischen einer Stelle in der Welt und `stelle` am Bauteil um. Gespeichert werden Maße vom Bauteil aus, nie Weltkoordinaten, damit ein Zettel mitwandert.
- `web/scene.ts` merkt sich an jedem gezeichneten Teil die `id` des Bauteils (`userData.part`). `web/aim.ts` findet damit das Bauteil unter dem Mauszeiger und prüft, ob eine Fläche einen Zettel verdeckt. Offene Türen zählen beim Zeigen als Fläche, beim Verdecken nicht. Den Boden rechnet es, weil ihn erst der Shader ausschneidet; er verdeckt keine Zettel.
- `web/pins.ts` zeichnet die Icons außerhalb der Szene des Lichts, sie ändern also keine Helligkeit. Bilder von `npm run bild` zeigen sie nicht.
- `web/modes.ts` entscheidet, was ein Klick in der Ansicht tut: messen, anheften oder einen Zettel öffnen, immer nur eins davon.
- `web/pinning.ts` wählt die Stelle, `web/notecard.ts` ist die Karte zum Schreiben und Lesen. Gespeichert wird auf demselben Weg wie im Fenster „Punkte“.

## Regeln

Formeln stehen fest im Programm (`kern/measures.ts`), Grenzwerte nur in Dateien: im Projekt unter `regeln/` und je Bundesland unter `regelsaetze/`. `kern/rules.ts` prüft und vergleicht, die Seite rechnet für das gezeigte Haus, auch für alte Stände, mit den heutigen Regeln. Ein weiteres Bundesland ist eine weitere Datei, solange die Formel der Abstandsflächen passt. Flächen schneidet das Paket `clipper2-ts`.

## Flächen

`kern/living.ts` rechnet nach der Wohnflächenverordnung. Unter dem Dach schneidet es die Räume an den Linien mit 1 m und 2 m lichter Höhe, statt Punkte abzutasten. Seite, Vergleich und `npm run pruefen` nutzen dasselbe.

## Beratung

`kern/advice.ts` misst Aufteilung, Tageslicht, Stauraum und Kostentreiber und vergleicht mit festen Faustwerten. Seite und `npm run beraten` nutzen dasselbe, `npm run pruefen` und die Regeln wissen nichts davon. Das Urteil überlässt das Programm Claude Code nach `docs/bewerten-mit-claude.md`. Tageslicht heißt hier Fenstergröße und Entfernung, nicht die Lichtrechnung der Ansicht.

## Architektenberater und Bilder

Der Berater ist eine Anleitung für Claude Code (`docs/architekt-mit-claude.md`), kein Chat im Programm.

- `kern/viewpoint.ts` liest eine Ansicht als Text und findet den Standplatz. Die Seite nutzt ihn für den Teil der Adresse nach `#`.
- `npm run bild` startet den gewöhnlichen Server auf einem freien Port und einen installierten Edge oder Chrome ohne Fenster. `server/browser.ts` steuert ihn über eine Pipe (Chrome DevTools Protocol), nicht über einen offenen Port, mit eigenem Profil, das danach gelöscht wird. Kein zusätzliches Paket.
- `server/pictures.ts` nimmt die Bilder auf, `web/address.ts` folgt der Adresse. Beides ist ohne Browser getestet; mit echtem Browser prüft `server/browser.e2e.test.ts`, nur auf Wunsch.
- Ob Ort und Licht fertig sind, meldet die Seite in `data-ansicht`, `data-fehler` und `data-licht`.

## Fußböden

`kern/floors.ts` rechnet aus den Schichten die Höhe des Rohfußbodens. In `haus.json` steht nur die fertige Höhe, damit es keine zwei Werte gibt, die sich widersprechen.

## Grundrisse als PDF

`kern/plan.ts` bestimmt, was ein Grundriss zeigt, `server/pdf.ts` setzt es mit `pdfkit` auf A3. Der Maßstab stimmt genau: Passt ein Geschoss nicht aufs Blatt, gibt es eine Meldung statt eines kleineren Plans. Entspricht die Variante dem letzten Stand, kommt das Haus aus diesem Commit, damit Beschriftung und Zeichnung zusammengehören. Der Server schickt die Datei nur an die eigene Seite und legt sie nirgends ab. Die Tests messen das fertige PDF mit einem zweiten Paket (`pdfjs-dist`) nach.

## Leiste

`web/bar.ts` baut die Menüs der Leiste: eine Gruppe je Aufgabe, jeder Eintrag mit Icon und Text. Auf- und Zuklappen übernimmt der Browser (Popover). Welche Gruppen es gibt, steht in `web/main.ts`; ein neues Werkzeug mit Seitenfenster kommt mit `panels.add(fenster, menü, icon)` dazu. Die Icons stammen aus dem Paket `lucide` und werden fest in die Seite gebaut.

## 2D-Plan im Programm

- `kern/dimensions.ts` rechnet die Maße. Raummaße gehen von Wandoberfläche zu Wandoberfläche. Grundlage sind die Wände, nicht die gezeichneten Raumgrenzen: Räume ohne Wand dazwischen bekommen ein gemeinsames Maß. Flächen mit Ecken werden in Abschnitte geteilt.
- Der Abstand zur Höhenlinie beginnt an der niedrigen Seite des Dachs an der Wand. An den Wangen einer Gaube gibt es kein solches Maß.
- Möbelabstände werden entlang der eigenen Seiten gemessen, von der ganzen Breite einer Seite bis zum nächsten Hindernis. Rechts und links gelten für jemanden, der vor dem Möbel steht und es ansieht.
- `web/drawing.ts` macht daraus Formen in Pixeln, ohne Seite und deshalb prüfbar. `web/planview.ts` setzt sie als SVG ein. Texte überdecken sich nie: Findet ein Maß keinen Platz, bleibt die Linie stehen, und der Plan sagt, wie viele Zahlen fehlen.
- 3D, 2D-Plan und PDF nutzen dieselben Höhenlinien (`kern/heights.ts`), 2D-Plan und PDF denselben Grundriss (`kern/plan.ts`).

## Materialien und Möbel

- `kern/furniture.ts` macht aus jedem Möbel Quader innerhalb der genauen Maße und das Rechteck, das den Weg versperrt.
- `kern/pieces.ts` teilt Böden nach Räumen, `web/materials.ts` zeichnet Muster und nutzt für Bilder denselben Weg wie die Umgebung (`web/looks.ts`).

## Lampen

- `kern/lamps.ts` macht aus jeder Lampe einfache Körper mit ihrem Platz an Decke, Schräge, Wand oder Boden und ergänzt angenommene Lampen für Räume ohne eigene. Ansicht, Hinweise und Vergleich nutzen dieselbe Datei.
- `web/glow.ts` beschreibt den leuchtenden Körper: welche Flächen Licht abgeben, wie hell sie sind und welche Farbe es hat (schwarzer Körper, zur Hälfte ans Auge angepasst).
- `web/bake.ts` rechnet das direkte Licht mit Strahlen zu Punkten auf dem Körper, `web/rounds.ts` die Reflexionen wie beim Tageslicht. Die Tests vergleichen mit bekannten Werten, etwa Φ / (Fläche × (1 − Reflexionsgrad)) im geschlossenen Raum. Je Messpunkt zählen nur die 64 stärksten Lampen, die dort zu sehen sind.
- Lampenlicht und Tageslicht sind zwei Lichtkarten in Kilolux, die `web/daylight.ts` addiert. Schalten rechnet deshalb nichts neu, eine andere Uhrzeit nur das Tageslicht. Ausgeschaltet bleibt genau das Bild mit Tageslicht allein.
- Mit Lampen steigt die Belichtung für alle Räume gleich, sobald draußen weniger als 5 Kilolux auf ebenen Boden fallen. Tagsüber wirkt ein Raum ohne Fenster deshalb auch mit Lampe dunkel.

## Messen

- `kern/measuring.ts` rechnet Abstände und das Einrasten auf Ecken, Kanten und den rechten Winkel zur ersten Fläche.
- `web/surfaces.ts` sucht mit Strahlen (`three-mesh-bvh`), was unter dem Zeiger zu sehen ist. Gemessen wird an den gezeichneten Flächen, die genau aus dem Modell kommen. `userData.measure` nimmt Markierungen aus, weggelassenes Gelände zählt nicht, und Glas hält den Zeiger auf.
- `web/measuring.ts` merkt sich die Klicks und zeichnet. Nach jeder Änderung der Ansicht sind die Maße weg, damit keine veraltete Zahl stehen bleibt.

## Licht

- `kern/sun.ts` bestimmt den Sonnenstand aus Ort, Datum und Uhrzeit (Paket `suncalc`), `kern/sky.ts` die Helligkeit von Sonne und Himmel in Kilolux nach Formeln der IES und den Himmelsmodellen der CIE.
- `web/charts.ts` legt auf jede Fläche ein Raster aus Messpunkten. `web/bake.ts` verfolgt von dort Strahlen (Paket `three-mesh-bvh`), bis sie im Himmel enden oder an einer Fläche, die ihr Licht weitergibt. Außer Himmel, Sonne und Lampen gibt es keine Lichtquellen. Die Tests vergleichen mit bekannten Werten, etwa dem Formfaktor eines Fensters. `kern/pieces.ts` schneidet Böden, Decken und Wandflächen an den Wänden, damit jede Lichtfläche zu genau einem Raum gehört.
- `web/rounds.ts` verteilt die Rechnung auf mehrere Hintergrundprozesse und auf Runden mit immer mehr Strahlen. Jede Runde bringt eine weitere Reflexion.
- `web/corners.ts` legt ein zweites, feineres Raster (5 cm) auf das Haus und misst, wie eng Flächen im Umkreis von 1 m einen Punkt umschließen. Diese Eckschatten dunkeln das Licht von Himmel und Flächen ab, auch das der Lampen, nie die direkte Sonne. Sie hängen nur vom Haus ab und werden deshalb je Stand des Hauses einmal gerechnet, nach der ersten Runde. Das grobe Raster enthält schon einen Teil davon: Ecken sind bewusst etwas dunkler als in Wirklichkeit.
- Flecken glättet `web/bake.ts` nur innerhalb einer Fläche und nur zwischen ähnlich hellen Punkten, damit Lichtkanten scharf bleiben.
- `web/daylight.ts` zeigt das Ergebnis und ergänzt die direkte Sonne mit Schatten aus der Grafikkarte.
- Grenzen: keine Spiegelungen, Lichtkanten unter etwa 20 cm verschwimmen, auch die Schatten der Lampen. Dämmerung fehlt: Unter dem Horizont ist der Himmel schwarz. Sehr große Modelle bekommen ein gröberes Raster.

## Schutz der Projektdaten

- Der Server hört nur auf `127.0.0.1`. Er gibt nur die Oberfläche, das geprüfte Modell und die Bilder aus, die `umgebung.json` nennt, nie andere Dateien des Projekts. Schreiben kann nur die eigene Seite, fremde Webseiten werden abgewiesen.
- Es gibt keine Funktion zum Pushen.
- Findet git im vertraulichen Projekt keinen `pre-push`-Hook (Push-Sperre), zeigt das Programm eine Warnung.
