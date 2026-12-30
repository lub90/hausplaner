# Projektformat

Version 1. `projekt.json`, `grundstueck.json`, `haus.json` und `umgebung.json` prüft das Programm (`kern/schema.ts`, `kern/validate.ts`), Regeln, Punkte und Gespräche folgen. Maße in Metern, Winkel in Grad.

```
mein-projekt/
  projekt.json
  varianten/<name>/haus.json, notiz.md
  grundstueck/grundstueck.json
  regeln/*.json
  punkte/001-kurzer-titel.md
  gespraeche/JJJJ-MM-TT-architekt.md
  umgebung/umgebung.json, texturen/, fotos/
  infos/
  rohdateien/, QUELLEN.md
```

## Koordinaten

Grundstück: örtliche Koordinaten bis 1000 m um den Ursprung, keine Kartenkoordinaten. x = Osten, y = Norden, z = Höhe über NN. Ursprung und Standort stehen in `grundstueck.json`.

## projekt.json

`format` (1), `name`, `vertraulich` (fehlt es, gilt ja), `grundstueck`, `varianten` (Ordner), `aktive_variante` (Ordnername oder null), `umgebung` (Pfad zu `umgebung.json`, optional). Verweise dürfen den Projektordner nicht verlassen.

## grundstueck.json

- `grundstueck.grenze`: Eckpunkte `[x, y]`
- `gelaende_hoehenpunkte`: `[x, y, z]`. Dazwischen wird linear gerechnet (Dreiecke), außerhalb gilt die Höhe des nächsten Randpunkts.
- `nachbargebaeude[]`: `name`, `grundriss`, `hoehe_m` (höchster Punkt über dem höchsten Gelände an den Ecken, oder null), `hoehe_geschaetzt`. Ohne Höhe erscheint das Gebäude durchscheinend 3 m hoch mit dem Hinweis „Höhe unbekannt“.

- `gelaende_stufen[]` (optional, höchstens 20 mit zusammen 200 Ecken, senkrechte Kanten zusammen höchstens 2000 m): Stellen, an denen der Boden anders liegt als vermessen, etwa abgegrabene Gärten, Terrassierungen und Stützwände.
  - `id`, `umriss` mit 3 bis 50 Ecken `[x, y, z]`. Innen ergibt sich die Höhe aus den Ecken. Am besten einfache, nach außen gewölbte Umrisse verwenden und einspringende Formen aus mehreren Stufen zusammensetzen.
  - `boeschung`: Breite der Schräge außen herum bis zum vermessenen Gelände. 0 (Vorgabe) ist eine senkrechte Kante. Senkrechte Stufen gelten vor geböschten, spätere vor früheren.
  - Steht ein Gebäude an der Kante, den Umriss etwas unter das Gebäude ziehen, damit dessen Wand bis zum tieferen Boden reicht.
  - Die Stufen gelten beim Gehen, für die Hinweise und für das höchste Gelände an den Ecken der Nachbargebäude.

Weitere Felder sind erlaubt, das Programm zeigt sie nicht an.

## umgebung.json

Aussehen der Umgebung: Bilder und Farben, keine Vermessung. Ohne diese Datei erscheint alles in einfachen Farben. Unbekannte Felder sind Fehler, nur `hinweis` (Text für Menschen) ist überall erlaubt. Beispiel: `beispiele/musterhaus/umgebung/umgebung.json`.

Fast alles hat ein Aussehen aus `textur` (id aus `texturen`) und `farbe` (`#rrggbb`), beides optional. Die Farbe gilt, solange ein Bild fehlt oder lädt.

- `format` (1)
- `texturen[]`: `id`, `bild` (Pfad ab Projektordner), `breite` und `hoehe` in Metern, die ein Bild abdeckt. Danach wiederholt es sich.
- `boden`: Aussehen des ganzen Geländes
- `flaechen[]`: `id`, `umriss`, `drehung` des Musters in Grad, Aussehen. Zum Beispiel Straße oder Weg. Spätere liegen über früheren.
- `zaeune[]`: `id`, `verlauf` (Linie), `hoehe`, `staerke` (0 = dünn wie ein Drahtzaun), Aussehen. Zäune folgen dem Gelände und halten beim Gehen nicht auf.
- `gebaeude[]`: `name` wie in `nachbargebaeude`, Aussehen der Wände, dazu
  - `seiten[]`: `kante`, Aussehen einer einzelnen Wand. Kante 1 geht von der ersten zur zweiten Ecke des Grundrisses.
  - `dach`: `form` (satteldach, flachdach), `traufe` (Höhe der Traufe, gemessen wie `hoehe_m`), `first_kante` (der First läuft parallel zu dieser Kante), `ueberstand`, Aussehen. Der First liegt auf `hoehe_m`.
  - `modell` (optional): Pfad ab Projektordner zu einer Datei im Format von `haus.json`. Das Gebäude erscheint dann mit allen Wänden, Fenstern, Gauben und Treppen statt in der einfachen Form. Lage und Höhe stehen in `lage` des Modells, so entsteht der Höhenversatz. Modelle sind geschlossen: dunkle Scheiben, Türblätter, keine Innenansicht. Räume und Innenwände braucht es nicht, Räume und Bodenaufbauten gibt das Programm auch nicht weiter. Beim Gehen hält weiter der `grundriss` auf. Höchstens 20 Modelle mit je 1000 Teilen (Wände, Öffnungen, Geschosse, Terrassen, Stützen, Treppenstufen). Jeder Name darf in `gebaeude` nur einmal stehen.
    - Das Aussehen des Gebäudes gilt für seine Wände, `dach` für das Dach. Dazu `sockel` (Wände unter dem Erdgeschoss) und `gauben` je mit Aussehen, `rahmen` und `tueren` als Farbe. `seiten` gilt nur für die einfache Form.
    - Steht eine Ecke mehr als 1 m neben dem `grundriss`, meldet das die Prüfung.
  - Gebäude ohne Modell und ohne bekannte Höhe bleiben durchscheinend, auch mit Aussehen.
- `stufen[]`: `id` einer Stufe aus `gelaende_stufen` und Aussehen ihrer senkrechten Kanten, sonst betongrau
- `baeume[]`: `id`, `ort`, `hoehe`, `breite`, `art` (laub, kahl, nadel, busch), `farbe`
- `himmel` (oder null): Farben `oben` und `unten`, `bilder[]` der Ferne mit `id`, `bild`, `richtung` der Bildmitte (0 Norden, 90 Osten), `breite` in Grad und `horizont` (Lage der Horizontlinie von oben, 0 bis 1)

Bilder: JPEG, PNG oder WebP, höchstens 10 MB und 8192 Pixel je Seite, alle zusammen höchstens 200 Millionen Pixel (etwa 16 Handyfotos). Alle Zäune zusammen sind höchstens 5000 m lang. Jede `id` gilt für `texturen` und Himmelsbilder zusammen nur einmal. Wandbilder zeigen die Wand von außen, ihre Unterkante liegt auf dem höchsten Gelände an den Ecken. Durchsichtige Stellen (PNG, WebP) bleiben durchsichtig, etwa bei Zäunen.

Vor dem Ablegen Personen und Kennzeichen entfernen und die Bilder ohne Aufnahmedaten (Ort, Zeit) speichern. Das Programm ändert die Bilder nicht.

## haus.json

Alle Maße im Haus stehen in **Hauskoordinaten**: Meter ab `lage.bezugspunkt`, Höhen über Oberkante Fertigfußboden Erdgeschoss. Das ganze Haus verschiebt, dreht oder hebt man nur über `lage`. Negative Werte sind erlaubt. Unbekannte Felder sind Fehler, damit Tippfehler auffallen. Beispiel: `beispiele/musterhaus/varianten/musterentwurf/haus.json`.

- `format` (1), `name`, `beispiel` (true bei erfundenen Häusern)
- `lage`: `bezugspunkt` `[x, y]` auf dem Grundstück, `drehung` in Grad gegen den Uhrzeigersinn, `ok_eg_nn` (Oberkante Fertigfußboden Erdgeschoss über NN)
- `geschosse[]`, von unten nach oben:
  - `id`, `name`, `hoehe_ok` (Oberkante Fertigfußboden), `deckenstaerke` (gesamter Boden unter dieser Oberkante), `umriss` (Außenkante)
  - `waende[]`: `id`, `von`, `bis` (Wandachse; Innenwände enden an der Oberfläche der Außenwand oder in der Achse einer anderen Innenwand), `staerke`, `tragend` (ja, nein, unbekannt). Die Höhe ergibt sich aus der nächsten Decke oder dem Dach.
  - `oeffnungen[]`: `id`, `wand`, `art` (tuer, fenster, durchgang), `abstand` (vom Punkt `von` der Wand bis zum Anfang der Öffnung), `breite`, `hoehe`, `bruestung` (Unterkante über dem Boden, sonst 0), `fluegel` (Anzahl nebeneinander, sonst 1), `gelaender` (true: Stäbe außen davor, 0,9 m hoch; hält beim Gehen nicht auf)
  - `raeume[]`: `id`, `name`, `umriss` (entlang der Wandoberflächen), `bodenaufbau` (id, optional)
  - `treppen[]`: Treppe mit `id`, `von` (unten) und `bis` (oben) auf der Mittellinie, `breite`, `steigungen`, `nach` (Geschoss). Die Deckenöffnung entsteht über der ganzen Treppe, Geländer an ihrem Rand ergeben sich von selbst.
    - `podeste[]` (optional) machen daraus eine Treppe mit mehreren Läufen: je Podest `umriss` und der Lauf, der dort weitergeht, mit `von`, `bis`, `steigungen`. `von`, `bis` und `steigungen` der Treppe selbst gelten dann für den ersten Lauf. Alle Steigungen sind gleich hoch. Die Deckenöffnung ist das Rechteck um alle Läufe und Podeste, der Boden reicht aber bis an das Ende des letzten Laufs. Dafür muss dieser parallel oder rechtwinklig zum ersten liegen.
  - Ein Untergeschoss ist ein Geschoss mit `hoehe_ok` unter 0. Lichtschächte gibt es noch nicht, Fenster unter dem Gelände meldet die Prüfung.
- `bodenaufbauten[]`: `id`, `name`, `schichten[]` mit `material` und `dicke`. Wird noch nicht angezeigt.
- `dach` (oder null): `id`, `form` (satteldach, walmdach, flachdach), `geschoss` (das oberste), `neigung` in Grad, `firstrichtung` (x oder y im Haus), `kniestock` (Fußboden bis Unterkante Sparren an der Außenseite der Wand), `ueberstand`, `ueberstand_giebel` (nur Satteldach, sonst wie `ueberstand`: eine Zahl für beide Giebel oder `[klein, gross]`, zuerst der Giebel mit dem kleineren Wert in Firstrichtung; 0 bei Grenzbebauung), `dicke`, `deckung`. Das oberste Geschoss muss derzeit rechteckig sein.
  - `gauben[]` (nur Satteldach, mit flachem Dach): `id`, `seite` (`klein` oder `gross`: Traufe mit den kleineren oder größeren Werten quer zum First), `abstand` und `breite` in Firstrichtung ab der Außenkante mit dem kleineren Wert, `zurueck` (Außenseite der Front hinter der Außenseite der Wand), `hoehe` (lichte Höhe über dem Fußboden), `wandstaerke` (sonst 0,2), `bis_boden` (true: Die Front steht auf dem Fußboden, sonst auf dem Dach)
  - Fenster der Gaube stehen in `oeffnungen` des Geschosses mit der `id` der Gaube als `wand`. Ihr `abstand` zählt in Richtung wachsender Werte. Bei `zurueck` 0 steigt die Außenwand selbst höher, die Fenster gehören dann in diese Wand.
  - `aufbauten[]` (nur Satteldach): `id`, `art` (solar, dachfenster, schornstein), `seite`, `abstand` und `breite` wie bei Gauben, `zurueck` (untere Kante waagrecht hinter der Außenseite der Wand, negativ auf dem Überstand), `laenge` (entlang der Dachschräge, beim Schornstein waagrecht), `hoehe` (nur Schornstein: über dem Dach, sonst 0,8). Sie dürfen weder First noch Traufe überschreiten noch einander oder Gauben überdecken.
- `aussen` (optional): `terrassen[]` mit `id`, `name`, `umriss`, `hoehe_ok`; `treppen[]` mit `id`, `von`, `bis`, `breite`, `steigungen`, `hoehe_von`, `hoehe_bis`. `nebengebaeude[]` für Garage, Carport oder Schuppen: `id`, `name`, `umriss` (auch des flachen Dachs), `hoehe_ok`, `hoehe` (licht), `dachstaerke` (sonst 0,2), `waende` und `oeffnungen` wie im Geschoss, `stuetzen[]` mit `id`, `ort`, `breite` (sonst 0,12). Eine offene Seite hat einfach keine Wand. Unter Nebengebäuden und Terrassen kann man nicht in einen Keller gehen.

Jedes Bauteil hat eine feste, im Haus eindeutige `id`. Daran erkennt der Vergleich, was verschoben, geändert oder gelöscht wurde.

## Regeln

Felder: `id`, `titel`, `typ`, `quelle`, `status` (abgelesen oder bestaetigt), `offene_punkte`.
Typen: `max`, `min`, `genau`, `bereich`, `auswahl`, `innerhalb_flaeche`, `ausserhalb_flaeche`, `auf_linie`, `hinweis`.
`soll: true` ergibt bei Abweichung eine Warnung statt eines Verstoßes. `grundstueck:pfad` verweist auf eine Geometrie in `grundstueck.json`.

Das Ergebnis ist `unklar`, wenn ein Wert fehlt oder ein verknüpfter Punkt noch nicht geklärt ist. Der berechnete Wert wird trotzdem angezeigt. Typ `hinweis` wird nur angezeigt.

## Punkte und Gespräche

Markdown mit Kopfdaten (YAML). Punkt: `id`, `titel`, `status` (offen, wartet, geklaert, verworfen), `mit`, `prioritaet`, `regeln`, `varianten`, `ort`, `angelegt`.
Gespräch: `datum`, `mit`, `teilnehmer`, `variante`, `stand`, `punkte`.
