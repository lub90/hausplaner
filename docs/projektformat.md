# Projektformat

Version 1. `projekt.json`, `grundstueck.json`, `haus.json` und `umgebung.json` prüft das Programm (`kern/schema.ts`, `kern/validate.ts`), ebenso Regeln (`kern/rules.ts`), Punkte und Gespräche (`kern/notes.ts`). Maße in Metern, Winkel in Grad. Alle Dateien sind in UTF-8 gespeichert. Die Seiten eines Umrisses in `grundstueck.json` und `haus.json` dürfen sich nicht überschneiden oder berühren.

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

Grundstück: örtliche Koordinaten bis 1000 m um den Ursprung, keine Kartenkoordinaten. x = Osten, y = Norden, z = Höhe über NN. Den Ursprung beschreibt `grundstueck.json`, den Standort für die Sonne `projekt.json`.

## projekt.json

`format` (1), `name`, `vertraulich` (fehlt es, gilt ja), `grundstueck`, `varianten` (Ordner), `aktive_variante` (Ordnername oder null), `umgebung` (Pfad zu `umgebung.json`, optional), optional `regelsatz` (siehe Regeln) und `terrassen_anteil` (Anteil der Terrassen an der Wohnfläche, 0 bis 0,5, sonst 0,25) und `standort`. Verweise dürfen den Projektordner nicht verlassen.

`standort` braucht die Sonne: `breite` und `laenge` in Grad (Norden und Osten positiv), optional `zeitzone` (sonst `Europe/Berlin`). Eine Nachkommastelle genügt, das sind höchstens einige Kilometer. Genauere Angaben rundet das Programm, bevor die Seite sie bekommt. Fehlt er, nimmt das Programm keinen Ort an, sondern sagt es und zeigt einen bewölkten Himmel mit 10.000 Lux. In `lage.drehung` und in den Koordinaten gilt y = Norden, deshalb müssen sie zur echten Himmelsrichtung passen.

## grundstueck.json

- `grundstueck.grenze`: Eckpunkte `[x, y]`
- `gelaende_hoehenpunkte`: `[x, y, z]`. Dazwischen wird linear gerechnet (Dreiecke), außerhalb gilt die Höhe des nächsten Randpunkts.
- `nachbargebaeude[]`: `name`, `grundriss`, `hoehe_m` (höchster Punkt über dem höchsten Gelände an den Ecken, oder null), `hoehe_geschaetzt`. Ohne Höhe erscheint das Gebäude durchscheinend 3 m hoch mit dem Hinweis „Höhe unbekannt“ und wirft keinen Schatten.

- `gelaende_stufen[]` (optional, höchstens 20 mit zusammen 200 Ecken, senkrechte Kanten zusammen höchstens 2000 m): Stellen, an denen der Boden anders liegt als vermessen, etwa abgegrabene Gärten, Terrassierungen und Stützwände.
  - `id`, `umriss` mit 3 bis 50 Ecken `[x, y, z]`. Innen ergibt sich die Höhe aus den Ecken. Am besten einfache, nach außen gewölbte Umrisse verwenden und einspringende Formen aus mehreren Stufen zusammensetzen.
  - `boeschung`: Breite der Schräge außen herum bis zum vermessenen Gelände. 0 (Vorgabe) ist eine senkrechte Kante. Senkrechte Stufen gelten vor geböschten, spätere vor früheren.
  - Steht ein Gebäude an der Kante, den Umriss etwas unter das Gebäude ziehen, damit dessen Wand bis zum tieferen Boden reicht.
  - Die Stufen gelten beim Gehen, für die Hinweise und für das höchste Gelände an den Ecken der Nachbargebäude.

Weitere Felder sind erlaubt, das Programm zeigt sie nicht an. Regeln können darauf verweisen.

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
  - `modell` (optional): Pfad ab Projektordner zu einer Datei im Format von `haus.json`. Das Gebäude erscheint dann mit allen Wänden, Fenstern, Gauben und Treppen statt in der einfachen Form. Lage und Höhe stehen in `lage` des Modells, so entsteht der Höhenversatz. Modelle sind geschlossen: dunkle Scheiben, Türblätter, keine Innenansicht. Räume und Innenwände braucht es nicht, Räume, Bodenaufbauten, Materialien und Möbel gibt das Programm auch nicht weiter. Beim Gehen hält weiter der `grundriss` auf. Höchstens 20 Modelle mit je 1000 Teilen (Wände, Öffnungen, Geschosse, Terrassen, Stützen, Treppenstufen). Jeder Name darf in `gebaeude` nur einmal stehen.
    - Das Aussehen des Gebäudes gilt für seine Wände, `dach` für das Dach. Dazu `sockel` (Wände unter dem Erdgeschoss) und `gauben` je mit Aussehen, `rahmen` und `tueren` als Farbe. `seiten` gilt nur für die einfache Form.
    - Steht eine Ecke mehr als 1 m neben dem `grundriss`, meldet das die Prüfung.
  - Gebäude ohne Modell und ohne bekannte Höhe bleiben durchscheinend, auch mit Aussehen.
- `stufen[]`: `id` einer Stufe aus `gelaende_stufen` und Aussehen ihrer senkrechten Kanten, sonst betongrau
- `baeume[]`: `id`, `ort`, `hoehe`, `breite`, `art` (laub, kahl, nadel, busch), `farbe`
- `himmel` (oder null): Farben `oben` und `unten`, `bilder[]` der Ferne mit `id`, `bild`, `richtung` der Bildmitte (0 Norden, 90 Osten), `breite` in Grad und `horizont` (Lage der Horizontlinie von oben, 0 bis 1). Die Farben gelten bei klarem Himmel, die Helligkeit rechnet das Programm aus Datum und Uhrzeit. Bei wenig Licht werden die Bilder dunkler.

Für das zurückgeworfene Licht zählt nur `farbe`, nicht das Bild. Zu einem Bild deshalb immer eine passende Farbe angeben.

Bilder: JPEG, PNG oder WebP, höchstens 10 MB und 8192 Pixel je Seite, alle zusammen höchstens 200 Millionen Pixel (etwa 16 Handyfotos). Alle Zäune zusammen sind höchstens 5000 m lang. Jede `id` gilt für `texturen` und Himmelsbilder zusammen nur einmal. Wandbilder zeigen die Wand von außen, ihre Unterkante liegt auf dem höchsten Gelände an den Ecken. Durchsichtige Stellen (PNG, WebP) bleiben durchsichtig, etwa bei Zäunen.

Vor dem Ablegen Personen und Kennzeichen entfernen und die Bilder ohne Aufnahmedaten (Ort, Zeit) speichern. Das Programm ändert die Bilder nicht.

## haus.json

Alle Maße im Haus stehen in **Hauskoordinaten**: Meter ab `lage.bezugspunkt`, Höhen über Oberkante Fertigfußboden Erdgeschoss. Das ganze Haus verschiebt, dreht oder hebt man nur über `lage`. Negative Werte sind erlaubt. Unbekannte Felder sind Fehler, damit Tippfehler auffallen. Beispiel: `beispiele/musterhaus/varianten/musterentwurf/haus.json`.

- `format` (1), `name`, `beispiel` (true bei erfundenen Häusern)
- `lage`: `bezugspunkt` `[x, y]` auf dem Grundstück, `drehung` in Grad gegen den Uhrzeigersinn, `ok_eg_nn` (Oberkante Fertigfußboden Erdgeschoss über NN)
- `materialien[]` (optional): siehe Materialien und Möbel
- `geschosse[]`, von unten nach oben:
  - `id`, `name`, `hoehe_ok` (Oberkante Fertigfußboden), `deckenstaerke` (gesamter Boden unter dieser Oberkante), `umriss` (Außenkante), optional `vollgeschoss` (true oder false, vom Architekten bestätigt), `boden` (Material)
  - `waende[]` (höchstens 200): `id`, `von`, `bis` (Wandachse; Innenwände enden an der Oberfläche der Außenwand oder in der Achse einer anderen Innenwand), `staerke`, `tragend` (ja, nein, unbekannt), optional `material`, `material_links`, `material_rechts`. Die Höhe ergibt sich aus der nächsten Decke oder dem Dach.
  - `oeffnungen[]`: `id`, `wand`, `art` (tuer, fenster, durchgang), `abstand` (vom Punkt `von` der Wand bis zum Anfang der Öffnung), `breite`, `hoehe`, `bruestung` (Unterkante über dem Boden, sonst 0), `fluegel` (Anzahl nebeneinander, sonst 1), `gelaender` (true: Stäbe außen davor, 0,9 m hoch; hält beim Gehen nicht auf)
  - `raeume[]` (höchstens 200): `id`, `name`, `umriss` (entlang der Wandoberflächen), `bodenaufbau` (id, optional), `wohnflaeche` (voll, halb oder keine, sonst voll; siehe Flächen), `boden` (Material, optional)
  - `treppen[]`: Treppe mit `id`, `von` (unten) und `bis` (oben) auf der Mittellinie, `breite`, `steigungen`, `nach` (Geschoss). Die Deckenöffnung entsteht über der ganzen Treppe, Geländer an ihrem Rand ergeben sich von selbst.
    - `podeste[]` (optional) machen daraus eine Treppe mit mehreren Läufen: je Podest `umriss` und der Lauf, der dort weitergeht, mit `von`, `bis`, `steigungen`. `von`, `bis` und `steigungen` der Treppe selbst gelten dann für den ersten Lauf. Alle Steigungen sind gleich hoch. Die Deckenöffnung ist das Rechteck um alle Läufe und Podeste, der Boden reicht aber bis an das Ende des letzten Laufs. Dafür muss dieser parallel oder rechtwinklig zum ersten liegen.
  - `moebel[]` (optional): siehe Materialien und Möbel
  - `lampen[]` (optional): siehe Lampen
  - Ein Untergeschoss ist ein Geschoss mit `hoehe_ok` unter 0. Lichtschächte gibt es noch nicht, Fenster unter dem Gelände meldet die Prüfung.
- `bodenaufbauten[]`: `id`, `name`, `schichten[]` von oben nach unten mit `material`, `dicke` und `rohbau` (true bei Decke oder Bodenplatte; siehe Fußböden)
- `dach` (oder null): `id`, `form` (satteldach, walmdach, flachdach), `geschoss` (das oberste), `neigung` in Grad, `firstrichtung` (x oder y im Haus), `kniestock` (Fußboden bis Unterkante Sparren an der Außenseite der Wand), `ueberstand`, `ueberstand_giebel` (nur Satteldach, sonst wie `ueberstand`: eine Zahl für beide Giebel oder `[klein, gross]`, zuerst der Giebel mit dem kleineren Wert in Firstrichtung; 0 bei Grenzbebauung), `dicke`, `deckung`, optional `material`. Das oberste Geschoss muss derzeit rechteckig sein.
  - `gauben[]` (nur Satteldach, mit flachem Dach): `id`, `seite` (`klein` oder `gross`: Traufe mit den kleineren oder größeren Werten quer zum First), `abstand` und `breite` in Firstrichtung ab der Außenkante mit dem kleineren Wert, `zurueck` (Außenseite der Front hinter der Außenseite der Wand), `hoehe` (lichte Höhe über dem Fußboden), `wandstaerke` (sonst 0,2), `bis_boden` (true: Die Front steht auf dem Fußboden, sonst auf dem Dach)
  - Fenster der Gaube stehen in `oeffnungen` des Geschosses mit der `id` der Gaube als `wand`. Ihr `abstand` zählt in Richtung wachsender Werte. Bei `zurueck` 0 steigt die Außenwand selbst höher, die Fenster gehören dann in diese Wand.
  - `aufbauten[]` (nur Satteldach): `id`, `art` (solar, dachfenster, schornstein), `seite`, `abstand` und `breite` wie bei Gauben, `zurueck` (untere Kante waagrecht hinter der Außenseite der Wand, negativ auf dem Überstand), `laenge` (entlang der Dachschräge, beim Schornstein waagrecht), `hoehe` (nur Schornstein: über dem Dach, sonst 0,8). Sie dürfen weder First noch Traufe überschreiten noch einander oder Gauben überdecken.
- `aussen` (optional): `terrassen[]` mit `id`, `name`, `umriss`, `hoehe_ok`, `wohnflaeche` (false: zählt nicht mit); `treppen[]` mit `id`, `von`, `bis`, `breite`, `steigungen`, `hoehe_von`, `hoehe_bis`. `nebengebaeude[]` für Garage, Carport oder Schuppen: `id`, `name`, `umriss` (auch des flachen Dachs), `hoehe_ok`, `hoehe` (licht), `dachstaerke` (sonst 0,2), `waende` und `oeffnungen` wie im Geschoss, `stuetzen[]` mit `id`, `ort`, `breite` (sonst 0,12). Eine offene Seite hat einfach keine Wand. Unter Nebengebäuden und Terrassen kann man nicht in einen Keller gehen.

Jedes Bauteil hat eine feste, im Haus eindeutige `id`. Daran erkennt der Vergleich, was verschoben, geändert oder gelöscht wurde.

## Materialien und Möbel

`materialien[]`, höchstens 200:

- `id`, `name`, `farbe` (`#rrggbb`). Die Farbe bestimmt auch, wie viel Licht die Fläche zurückwirft, also wie hell der Raum wird. Muster und Bilder zählen dafür nicht.
- `muster`: glatt (sonst), dielen, fliesen oder ziegel. Das Programm zeichnet es selbst.
- `masse`: Länge und Breite einer Diele, Fliese oder eines Ziegels, sonst übliche Maße
- `textur`: id aus `texturen` in `umgebung.json`, ersetzt das Muster. Fehlt sie dort, gibt es einen Hinweis und es gilt die Farbe.

Verwendet wird ein Material mit seiner `id`:

- Wand: `material` für alle Seiten. `material_links` und `material_rechts` gehen vor, gesehen von `von` nach `bis`.
- `boden` eines Geschosses und eines Raums, der Raum geht vor. Türdurchgänge haben den Boden des Geschosses. Überdecken sich Räume, gilt der erste mit eigenem `boden`.
- `material` von Dach (nur die Oberseite) und Möbeln. Möbel zeigen nur die Farbe. Die `deckung` des Dachs bleibt der Text für die Regeln.

`moebel[]` eines Geschosses, höchstens 500:

- `id`, `name`, `art` (block, tisch, stuhl, sofa, bett, regal), `ort` (Mitte), `breite`, `tiefe`, `hoehe`, optional `material`
- `drehung` in Grad gegen den Uhrzeigersinn: bei 0 zeigt die Rückseite nach +y, bei 90 nach −x, bei 180 nach −y, bei −90 nach +x
- `unterkante` über dem Boden, sonst 0

Breite, Tiefe und Höhe sind genau, die Form darin ist vereinfacht. Möbel versperren den Weg mit ihrem ganzen Rechteck, außer sie sind höchstens 0,6 m hoch oder hängen mindestens 1,7 m über dem Boden. Sie werfen Schatten und zählen beim Tageslicht mit. Hinweise gibt es, wenn sie in einer Wand oder näher als 0,6 m vor einer Tür stehen, über einem Treppenloch oder außerhalb des Geschosses liegen oder in Decke oder Dach ragen. Grundrisse als PDF zeigen keine Möbel.

## Lampen

`lampen[]` eines Geschosses, höchstens 200:

- `id`, `name`, `art` (decke, pendel, spot, wand, stehlampe, tischlampe), `lumen` (Helligkeit), `kelvin` (Lichtfarbe, sonst 3000: warmweiß; 4000 ist neutralweiß)
- `ort`: Mitte von oben gesehen, bei `wand` der Punkt auf der Wandoberfläche
- `drehung` wie bei Möbeln, für `wand` also: bei 0 hängt sie an einer Wand Richtung +y, bei 90 Richtung −x, bei 180 Richtung −y, bei −90 Richtung +x
- `unterkante` über dem Boden, `breite`, `hoehe` (ohne Schnur oder Stange): ohne Angabe übliche Maße. Ohne `unterkante` hängen Deckenlampe, Pendelleuchte und Einbaustrahler an Decke oder Dachschräge und wandern mit. Wandlampen sitzen dann bei 1,7 m, Stehlampen auf dem Boden, Tischlampen auf 0,75 m.

Hat ein Raum keine Lampe, nimmt das Programm eine Deckenlampe an: dort, wo der Abstand zu Wänden und Treppenöffnungen am größten ist, mit 150 Lumen je m² Raumumriss und 3000 Kelvin. Sie ist in der Ansicht zu sehen. Die Prüfung und das Fenster „Licht“ nennen diese Räume, ins Projekt wird nichts geschrieben. Eine Lampe gehört zu dem Raum, in dessen Umriss ihre Mitte liegt.

Lampen versperren keinen Weg, werfen aber Schatten und zählen beim Tageslicht mit. In der Ansicht leuchten sie mit `lumen` und `kelvin`, solange „Lampen eingeschaltet“ im Fenster „Licht“ an ist. Das Licht verteilt sich über den leuchtenden Körper: bei `decke` nach unten und zur Seite, bei `spot` nur nach unten, bei `wand` überallhin außer zur Wand, sonst rundum. Einen Ausstrahlwinkel gibt es nicht. Hinweise gibt es, wenn sie in einer Wand oder nicht ganz im Geschoss liegen, in Decke oder Dach ragen oder unter einer Treppenöffnung an der Decke hängen sollen. Der 2D-Plan und das PDF zeigen sie nicht.

## Flächen

Das Programm rechnet nach der Wohnflächenverordnung (`kern/living.ts`) und nennt drei Flächen getrennt:

- **Raumfläche** (§ 3): Umriss des Raums ohne Wände darin, ohne Treppen mit mehr als drei Steigungen und ohne Treppenlöcher. Eine Treppe über mehrere Geschosse hat in jedem davon ein Loch.
- **Wohnfläche** (§ 4): davon ab 2 m lichter Höhe alles, von 1 m bis unter 2 m die Hälfte, darunter nichts. Unter einer Gaube zählt deren lichte Höhe. Terrassen zählen mit `terrassen_anteil`.
- **Grundfläche des Hauses**: alle Geschosse von oben gesehen.

`wohnflaeche` eines Raums: `halb` für nicht beheizbare Wintergärten, Schwimmbäder und ähnliche geschlossene Räume; unter einer Schräge wird von dem, was dort zählt, noch einmal die Hälfte genommen (so gelesen, die Verordnung sagt es nicht ausdrücklich). `keine` zum Beispiel für Keller, Heizraum, Abstellraum außerhalb der Wohnung oder Garage. Die lichte Höhe reicht bis zur Decke oder zur Unterkante der Sparren. Balkone, Loggien und Dachgärten gehören in `terrassen`, nicht in `raeume`. Eine Verkleidung, Schornsteine, Pfeiler und Fensternischen kennt das Modell nicht.

Unklar ist die Wohnfläche, wenn das oberste Geschoss kein Dach hat, das Geschoss darüber einen Raum nicht ganz abdeckt, oder Terrassen sich überdecken oder im Haus liegen. Hat ein Geschoss keine Räume, überdecken sie sich oder ragen sie über den Umriss, ist auch die Raumfläche unklar. Überdeckungen bis 0,05 m² gelten als Zeichenungenauigkeit. Eine kurze Wand als Pfeiler wird immer abgezogen, auch wenn sie unter 0,1 m² bleibt. Gehört mehr als 0,5 m² eines Geschosses zu keinem Raum, gibt es einen Hinweis.

## Beratung

`npm run beraten` und die Seite messen am Modell (`kern/advice.ts`). Die Grenzen sind Faustwerte, keine Vorschriften:

- Türen, Durchgänge und Treppen mindestens 0,80 m breit. Schrittmaß (2 × Steigung + Auftritt) 59 bis 65 cm, Steigung höchstens 20 cm. Der Auftritt ist die Länge der Treppe geteilt durch die Steigungen, wie im Grundriss.
- Fensterfläche mindestens ein Achtel der Raumfläche, gerechnet mit `breite` × `hoehe` der Öffnung. Ein Fenster über zwei Räume zählt anteilig.
- Die Ecke, die am schlechtesten liegt, höchstens 2,5-mal so weit vom nächsten Fenster entfernt, wie dessen Oberkante hoch ist.
- Öffnungen nach draußen höchstens 2,50 m breit. Umriss höchstens 15 % länger als ein Quadrat gleicher Fläche. Gelände an den Hausecken höchstens 1 m Unterschied.
- Eine tragende Wand steht bis auf 0,30 m über tragenden Wänden. Öffnungen in der unteren Wand zählen dabei nicht.

Offen bleibt, was im Modell fehlt: Verglasung von Außentüren, Nutzung der Räume, `tragend: unbekannt`, Gelände außerhalb der Höhenpunkte. Räume mit `wohnflaeche: keine` bekommen keine Angaben zum Tageslicht.

## Fußböden

Alle Höhen in `haus.json` meinen den **fertigen** Fußboden. Die Höhe des **Rohfußbodens** (Oberkante Rohdecke) rechnet das Programm aus dem Bodenaufbau (`kern/floors.ts`) und zeigt beide getrennt:

- Rohfußboden = `hoehe_ok` minus alle Schichten über der ersten mit `rohbau: true`.
- Unbekannt ist er ohne Bodenaufbau, wenn keine Schicht als Rohbau gekennzeichnet ist, und bei einem Aufbau dicker als `deckenstaerke`.

`deckenstaerke` reicht bis zur Unterkante der Rohdecke. Schichten unter der letzten mit `rohbau: true`, etwa Dämmung unter der Bodenplatte, zählen dabei nicht mit. Hinweise gibt es bei einem zu dicken Aufbau, bei fehlender Kennzeichnung und wenn der Rohbau ganz oben steht. Die lichte Rohbauhöhe nennt das Programm nicht, weil `deckenstaerke` eine Deckenbekleidung nicht getrennt angibt.

## Grundrisse

Die Seite erzeugt je Geschoss ein Blatt A3 im Maßstab 1:100 oder 1:50. Wände und Öffnungen sind in 1 m Höhe geschnitten, Fenster mit Brüstung ab 1 m erscheinen gestrichelt, Wände unter der Schräge, die niedriger als 1 m sind, weiß. Türen haben keinen Anschlag, weil `haus.json` ihn nicht kennt. Nicht rechteckige Räume haben keine Maßangabe, Öffnungen in schrägen Außenwänden fehlen in der Maßkette. Liegt eine Treppe über einer anderen, zeigt das Blatt nur die des eigenen Geschosses ganz, die untere als gestrichelten Umriss. Podeste sind gezeichnet, Gauben mit Wänden und Fenstern im Schnitt. Terrassen, Außentreppen und Nebengebäude sind nicht gezeichnet. Liegen Wände, Treppen oder Räume so weit außerhalb, dass sie nicht auf das Blatt passen, gibt es eine Meldung statt eines unvollständigen Plans. Bei sehr schmalen Öffnungen und Pfeilern dicht nebeneinander (unter etwa 20 cm) können Maßzahlen übereinanderstehen. `vertraulich` in `projekt.json` steht als Vermerk auf dem Blatt.

## Regeln

Jede Datei `regeln/*.json` enthält `format` (1) und `regeln[]`. Beispiel: `beispiele/musterhaus/regeln/bebauungsplan.json`. Unbekannte Felder sind Fehler, freie Anmerkungen gehören in `notiz`.

Jede Regel hat `id` (im Projekt eindeutig), `titel`, `quelle`, `status` (abgelesen oder bestaetigt) und `typ`, optional `offene_punkte` (Liste von Punkt-ids). `soll: true` ergibt bei Abweichung eine Warnung statt eines Verstoßes.

| `typ` | Weitere Felder |
|---|---|
| `max`, `min` | `wert`, `grenze` |
| `genau` | `wert`, `ziel`, `toleranz` (sonst 0) |
| `bereich` | `wert`, `von`, `bis` |
| `auswahl` | `wert`, `erlaubt` (Liste) |
| `innerhalb_flaeche`, `ausserhalb_flaeche` | `flaeche`, `bauteile` (Liste aus haus, dach, terrassen, aussentreppen, nebengebaeude; sonst haus) |
| `auf_linie` | `linie`, `toleranz` (sonst 0,01): eine ganze Seite irgendeines Geschosses liegt so nah an der Linie. Das Ergebnis nennt Geschoss und Länge, bitte prüfen, ob es die gemeinte Seite ist |
| `hinweis` | `text`, wird nur angezeigt |

`flaeche` und `linie` verweisen mit `grundstueck:pfad.zum.feld` auf eine Liste von Punkten `[x, y]` in `grundstueck.json`.

Das Ergebnis ist eingehalten, verletzt, Warnung oder unklar. Unklar heißt: Ein Wert oder eine Zeichnung fehlt, oder ein verknüpfter Punkt ist weder geklärt noch verworfen. Kann das Programm eine Datei in `punkte/` nicht lesen, gilt keine Regel als eingehalten. Der berechnete Wert steht trotzdem da.

### Werte

Ein Bebauungsplan legt selbst fest, wie er misst. Die Regel nennt deshalb den passenden Wert.

| `wert` | Gemessen wird |
|---|---|
| `grundflaeche_haus` | Fläche aller Geschossumrisse von oben, Überdecktes einmal |
| `grundflaeche_mit_terrassen` | dasselbe mit Terrassen, Außentreppen und Nebengebäuden |
| `grz_haus`, `grz_mit_terrassen` | die Fläche geteilt durch die Fläche in `grundstueck.grenze` |
| `erdgeschoss_nn` | Oberkante Fertigfußboden Erdgeschoss über NN |
| `traufhoehe_…` | Schnitt der Außenwand mit der Dachhaut |
| `firsthoehe_…` | höchster Punkt der Dachhaut |
| `dachneigung`, `kniestock`, `dachueberstand`, `dachform`, `dachdeckung` | Angabe aus `dach`, beim Überstand der größte an Traufe und Giebeln |
| `geschosse` | Zahl der Geschosse |
| `vollgeschosse` | Zahl der Geschosse mit `vollgeschoss: true`. Fehlt die Angabe bei einem, ist der Wert unbekannt |
| `hauslaenge`, `hausbreite` | längere und kürzere Seite über alle Geschosse, entlang der Hausachsen |
| `grenzabstand` | kleinster Abstand der Geschossumrisse zur Grenze, ohne Nebengebäude und Terrassen. Negativ, wenn das Haus über die Grenze ragt: der Wert ist dann die tiefste Ecke oder Mitte eines Abschnitts jenseits der Grenze |
| `abstandsflaeche_reserve` | siehe unten |

Trauf- und Firsthöhe gibt es mit den Endungen `nn` (über NN), `ueber_eg` (über Fertigfußboden Erdgeschoss), `ueber_gelaende_tief`, `ueber_gelaende_mittel` und `ueber_gelaende_hoch` (Gelände an den Ecken des untersten Geschosses: tiefste Ecke, Mittel, höchste Ecke). Punkte mitten auf einer geraden Wand zählen nicht als Ecke. Liegt eine Ecke außerhalb der Höhenpunkte, ist der Wert unbekannt.

`abstandsflaeche_reserve` braucht das Feld `abstandsflaeche`: `faktor` (Anteil der Wandhöhe), `mindestens`, optional `schmale_wand` (`bis`, `mindestens`), `dach` (Liste aus `ueber` in Grad und `anteil` der Dachhöhe), `giebel_anteil`, `ueberstand_bis`, `aussen_bis` (siehe unten) und optional `bis` (Verweis auf eine Fläche, bis zu deren Rand die Abstandsfläche reichen darf, etwa bis zur Straßenmitte). Je Wand gilt: freie Tiefe davor minus nötige Tiefe. Die kleinste Reserve zählt, negativ heißt zu nah. Die Wandhöhe zählt ab dem Mittel des Geländes an beiden Enden der Wand. Ob das Baurechtsamt so misst oder das Mittel aller Hausecken nimmt, bitte erfragen. Wände ganz unter der Erde zählen nicht.

Ragt eine Terrasse, eine Außentreppe oder ein Nebengebäude mehr als `aussen_bis` Meter über das Gelände und reicht der Platz davor nicht, ist das Ergebnis unklar, ebenso bei einer Gaube, gerechnet wie eine Wand vom Boden bis zu ihrem Dach. Erleichterungen für Garagen an der Grenze oder kleine Gauben rechnet das Programm nicht. Unklar ist es auch, wenn eine Ecke von Haus, Terrasse, Außentreppe oder Nebengebäude außerhalb der Höhenpunkte oder das ganze Haus unter dem Gelände liegt.

Nicht berücksichtigt: andere Gebäude auf dem Grundstück, die nicht im Modell stehen, Vorbauten und Abstandsflächen der Nachbarn.

### Regelsatz eines Bundeslandes

`"regelsatz": { "land": "bw", "gebiet": "allgemein" }` in `projekt.json` nimmt die Regeln aus `regelsaetze/bw.json` des Programms dazu. Gebiete dort: `allgemein`, `kern`, `gewerbe`. Bisher gibt es nur Baden-Württemberg. Der Satz rechnet Abstandsflächen nach und nennt den Rest als Hinweis. Er ist aus dem Gesetz abgelesen und nicht amtlich bestätigt.

Eine Regel im Projekt mit derselben `id` ersetzt die des Regelsatzes, zum Beispiel wenn der Bebauungsplan andere Abstände festlegt.

## Punkte und Gespräche

Markdown mit Kopfdaten (YAML) zwischen zwei Zeilen `---`. Beispiele: `beispiele/musterhaus/punkte/`, `beispiele/musterhaus/gespraeche/`. Der Text darunter erscheint unverändert als Text. Alle Werte gelten als Text, `001` bleibt also `001`. Listen: `[a, b]`. Andere Felder sind erlaubt und bleiben beim Bearbeiten erhalten. Verweise (`&`, `*`) sind nicht erlaubt.

Punkt:

- Pflicht: `id` (im Projekt eindeutig), `titel`, `status` (offen, wartet, geklaert, verworfen), `mit` (Ansprechpartner, einer oder eine Liste), `prioritaet` (hoch, mittel, niedrig), `angelegt` (JJJJ-MM-TT)
- Optional: `regeln`, `varianten` (Listen von ids und Ordnernamen) und `ort`, eines davon:
  - `{ bauteil: tuer-wohnen }`: ein Bauteil, Möbel, eine Lampe, ein Raum oder Geschoss der gezeigten Variante
  - `{ bauteil: tuer-wohnen, stelle: [0.9, 0, 1.05] }`: eine genaue Stelle daran, siehe unten
  - `{ geschoss: eg, punkt: [3.5, 2] }`: ein Punkt in Hauskoordinaten, mit `hoehe: 1.8` in der Luft über dem Fertigfußboden des Geschosses
  - `{ punkt: [12, 8] }`: ein Punkt auf dem Grundstück, mit `hoehe` über dem Boden

`stelle` sind drei Maße vom Bauteil aus. So wandert und dreht sich ein Zettel mit, wenn sich das Bauteil ändert:

| Bauteil | `stelle` |
|---|---|
| Wand, Treppe | entlang von `von` nach `bis`, nach links, nach oben ab Fertigfußboden des Geschosses (Außentreppe: ab `hoehe_von`) |
| Fenster, Tür, Durchgang | ab seinem Anfang entlang der Wand, nach links ab der Wandachse, nach oben ab `bruestung` |
| Möbel | ab seiner Mitte: entlang der Breite, zur Rückseite, nach oben ab Fertigfußboden |
| Lampe | ab `ort`: entlang der Breite, zur Rückseite, nach oben ab Fertigfußboden |
| Gaube | ab ihrer vorderen Ecke: entlang der Front, nach links, nach oben ab Fertigfußboden |
| Geschoss, Raum, Terrasse, Nebengebäude, Stütze | in Richtung der Hausachsen ab der ersten Ecke von `umriss` (Stütze: ab `ort`), nach oben ab Fertigfußboden |
| Dach | in Richtung der Hausachsen ab der ersten Ecke von `umriss` seines Geschosses, nach oben ab dessen Fertigfußboden |
| Dachaufbau | in Richtung der Hausachsen ab seiner ersten Ecke, nach oben ab der Unterseite des Dachs dort |

Eine Zimmerdecke gehört zum Geschoss darüber, die Dachschräge innen zum Dach. Auf einer Wandfläche bleibt ein Zettel auch dann, wenn die Wand dicker oder dünner wird.

Gespräch: Pflicht sind `datum` (JJJJ-MM-TT) und `mit`, optional `teilnehmer` (Liste), `variante`, `stand` (Name eines Standes), `punkte` (Liste von ids).

Die Seite legt Punkte an und ändert sie. Gespräche schreibt Claude Code. Verweise auf Varianten, Punkte oder Orte, die es nicht gibt, meldet `npm run pruefen` als Hinweis. Eine Datei darf höchstens 256 KB groß sein, Kopfdaten höchstens 64 KB.
