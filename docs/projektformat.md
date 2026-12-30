# Projektformat

Version 1. `projekt.json`, `grundstueck.json` und `haus.json` prüft das Programm (`kern/schema.ts`, `kern/validate.ts`), Regeln, Punkte und Gespräche folgen. Maße in Metern, Winkel in Grad.

```
mein-projekt/
  projekt.json
  varianten/<name>/haus.json, notiz.md
  grundstueck/grundstueck.json
  regeln/*.json
  punkte/001-kurzer-titel.md
  gespraeche/JJJJ-MM-TT-architekt.md
  umgebung/fotos/
  infos/
  rohdateien/, QUELLEN.md
```

## Koordinaten

Grundstück: örtliche Koordinaten bis 1000 m um den Ursprung, keine Kartenkoordinaten. x = Osten, y = Norden, z = Höhe über NN. Ursprung und Standort stehen in `grundstueck.json`.

## projekt.json

`format` (1), `name`, `vertraulich` (fehlt es, gilt ja), `grundstueck`, `varianten` (Ordner), `aktive_variante` (Ordnername oder null). Verweise dürfen den Projektordner nicht verlassen.

## grundstueck.json

- `grundstueck.grenze`: Eckpunkte `[x, y]`
- `gelaende_hoehenpunkte`: `[x, y, z]`. Dazwischen wird linear gerechnet (Dreiecke), außerhalb gilt die Höhe des nächsten Randpunkts.
- `nachbargebaeude[]`: `name`, `grundriss`, `hoehe_m` (höchster Punkt über dem höchsten Gelände an den Ecken, oder null), `hoehe_geschaetzt`. Ohne Höhe erscheint das Gebäude durchscheinend 3 m hoch mit dem Hinweis „Höhe unbekannt“.

Weitere Felder sind erlaubt, das Programm zeigt sie nicht an.

## haus.json

Alle Maße im Haus stehen in **Hauskoordinaten**: Meter ab `lage.bezugspunkt`, Höhen über Oberkante Fertigfußboden Erdgeschoss. Das ganze Haus verschiebt, dreht oder hebt man nur über `lage`. Negative Werte sind erlaubt. Unbekannte Felder sind Fehler, damit Tippfehler auffallen. Beispiel: `beispiele/musterhaus/varianten/musterentwurf/haus.json`.

- `format` (1), `name`, `beispiel` (true bei erfundenen Häusern)
- `lage`: `bezugspunkt` `[x, y]` auf dem Grundstück, `drehung` in Grad gegen den Uhrzeigersinn, `ok_eg_nn` (Oberkante Fertigfußboden Erdgeschoss über NN)
- `geschosse[]`, von unten nach oben:
  - `id`, `name`, `hoehe_ok` (Oberkante Fertigfußboden), `deckenstaerke` (gesamter Boden unter dieser Oberkante), `umriss` (Außenkante)
  - `waende[]`: `id`, `von`, `bis` (Wandachse; Innenwände enden an der Oberfläche der Außenwand oder in der Achse einer anderen Innenwand), `staerke`, `tragend` (ja, nein, unbekannt). Die Höhe ergibt sich aus der nächsten Decke oder dem Dach.
  - `oeffnungen[]`: `id`, `wand`, `art` (tuer, fenster, durchgang), `abstand` (vom Punkt `von` der Wand bis zum Anfang der Öffnung), `breite`, `hoehe`, `bruestung` (Unterkante über dem Boden, sonst 0)
  - `raeume[]`: `id`, `name`, `umriss` (entlang der Wandoberflächen), `bodenaufbau` (id, optional)
  - `treppen[]`: gerade Treppe mit `id`, `von` (unten) und `bis` (oben) auf der Mittellinie, `breite`, `steigungen`, `nach` (Geschoss). Die Deckenöffnung entsteht über der ganzen Treppe.
- `bodenaufbauten[]`: `id`, `name`, `schichten[]` mit `material` und `dicke`. Wird noch nicht angezeigt.
- `dach` (oder null): `id`, `form` (satteldach, walmdach, flachdach), `geschoss` (das oberste), `neigung` in Grad, `firstrichtung` (x oder y im Haus), `kniestock` (Fußboden bis Unterkante Sparren an der Außenseite der Wand), `ueberstand`, `dicke`, `deckung`. Das oberste Geschoss muss derzeit rechteckig sein.
- `aussen` (optional): `terrassen[]` mit `id`, `name`, `umriss`, `hoehe_ok`; `treppen[]` mit `id`, `von`, `bis`, `breite`, `steigungen`, `hoehe_von`, `hoehe_bis`. Garage, Carport, Zufahrt und Zäune folgen.

Jedes Bauteil hat eine feste, im Haus eindeutige `id`. Daran erkennt der Vergleich, was verschoben, geändert oder gelöscht wurde.

## Regeln

Felder: `id`, `titel`, `typ`, `quelle`, `status` (abgelesen oder bestaetigt), `offene_punkte`.
Typen: `max`, `min`, `genau`, `bereich`, `auswahl`, `innerhalb_flaeche`, `ausserhalb_flaeche`, `auf_linie`, `hinweis`.
`soll: true` ergibt bei Abweichung eine Warnung statt eines Verstoßes. `grundstueck:pfad` verweist auf eine Geometrie in `grundstueck.json`.

Das Ergebnis ist `unklar`, wenn ein Wert fehlt oder ein verknüpfter Punkt noch nicht geklärt ist. Der berechnete Wert wird trotzdem angezeigt. Typ `hinweis` wird nur angezeigt.

## Punkte und Gespräche

Markdown mit Kopfdaten (YAML). Punkt: `id`, `titel`, `status` (offen, wartet, geklaert, verworfen), `mit`, `prioritaet`, `regeln`, `varianten`, `ort`, `angelegt`.
Gespräch: `datum`, `mit`, `teilnehmer`, `variante`, `stand`, `punkte`.
