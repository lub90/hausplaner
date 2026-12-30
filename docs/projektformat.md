# Projektformat

Version 1, Entwurf. Beim Bauen wird daraus ein geprüftes Schema (JSON Schema oder Zod). Maße in Metern, Winkel in Grad.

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

x = Osten, y = Norden, z = Höhe über NN. Ursprung und Standort stehen in `grundstueck.json`.

## haus.json

- `format`, `name`, `beispiel` (true bei erfundenen Häusern)
- `lage`: Bezugspunkt, Drehung, Höhe Oberkante Fertigfußboden Erdgeschoss über NN
- `geschosse[]`: Höhe, Wände (Achse, Stärke, tragend ja, nein oder unbekannt), Öffnungen, Räume, Treppen
- `bodenaufbauten`: benannte Schichtfolgen, von Räumen verwendet
- `dach`: Form, Neigung, Firstrichtung, Kniestock, Überstand, Deckung
- `aussen`: Terrasse, Garage, Carport, Zufahrt, Zäune

Jedes Bauteil hat eine feste `id`. Daran erkennt der Vergleich, was verschoben, geändert oder gelöscht wurde.

## Regeln

Felder: `id`, `titel`, `typ`, `quelle`, `status` (abgelesen oder bestaetigt), `offene_punkte`.
Typen: `max`, `min`, `genau`, `bereich`, `auswahl`, `innerhalb_flaeche`, `ausserhalb_flaeche`, `auf_linie`, `hinweis`.
`soll: true` ergibt bei Abweichung eine Warnung statt eines Verstoßes. `grundstueck:pfad` verweist auf eine Geometrie in `grundstueck.json`.

Das Ergebnis ist `unklar`, wenn ein Wert fehlt oder ein verknüpfter Punkt noch nicht geklärt ist. Der berechnete Wert wird trotzdem angezeigt. Typ `hinweis` wird nur angezeigt.

## Punkte und Gespräche

Markdown mit Kopfdaten (YAML). Punkt: `id`, `titel`, `status` (offen, wartet, geklaert, verworfen), `mit`, `prioritaet`, `regeln`, `varianten`, `ort`, `angelegt`.
Gespräch: `datum`, `mit`, `teilnehmer`, `variante`, `stand`, `punkte`.
