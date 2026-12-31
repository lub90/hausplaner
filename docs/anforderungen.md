# Anforderungen

## Funktionen

- **Begehen:** Ich-Perspektive mit W, A, S, D und Maus, innen, außen und auf dem Grundstück. Vor allem für den Computer.
- **Messen:** Beim Begehen Abstände zwischen zwei Punkten messen, einrastend an Ecken, Kanten und im rechten Winkel. Maße werden nicht gespeichert.
- **Haus:** Dachgauben, Treppen mit Podest, Garage und Carport zum Durchgehen, Untergeschoss. Unter dem Dach Linien für 1 m und 2 m lichte Höhe.
- **Umgebung:** Boden, Wege, Zäune, Nachbarhäuser, Bäume und Hintergrund mit Bildern und Farben aus dem Projekt.
- **Live ändern:** Ändert sich eine Projektdatei, aktualisiert sich die Ansicht sofort. Der Standort bleibt erhalten. Bei einer fehlerhaften Datei bleibt der letzte gültige Stand sichtbar, mit Fehlermeldung.
- **Sprache:** Änderungen diktieren, Claude passt die Dateien der Variante an und fragt bei Unklarheiten nach.
- **Ganzes Haus:** verschieben, drehen, in der Höhe versetzen, vergrößern, verkleinern. Wandstärken, Türen und Treppen werden nicht mitgestreckt.
- **Varianten und Stände:** benennen, speichern, wiederherstellen, vergleichen.
- **Regeln prüfen:** Entwurf gegen die Regeln des Projekts, mit Abweichung und Fundstelle.
- **Flächen:** Grundfläche und Wohnfläche. Unter Dachschrägen nach § 4 Wohnflächenverordnung: ab 2 m lichter Höhe voll, von 1 m bis unter 2 m zur Hälfte, darunter nicht.
- **Bodenaufbau:** Schichten je Raum. Rohbau- und Fertigmaße getrennt.
- **2D-Plan:** jedes Geschoss so, wie es geplant und in 3D zu sehen ist, mit Maßen von Wand zu Wand, von der Wand zur 1-m- und 2-m-Linie und rund um die Möbel.
- **Export:** Grundrisse als maßstäbliches PDF, später Schnitte und Ansichten.
- **Offene Punkte und Gespräche:** anlegen, filtern nach Architekt, Statiker und so weiter, mit Regeln, Varianten und Stellen im Modell verknüpfen, als Liste für den nächsten Termin ausgeben.
- **Zettel:** Punkte in 3D an jedes Bauteil oder in die Luft heften. Sie hängen dort als Icon, lassen sich öffnen, erledigen, umhängen, abnehmen und alle zusammen ausblenden. Keine Meldung beim Betreten eines Raums, keine Zettel im 2D-Plan.
- **Beratung:** Hinweise zu Aufteilung, Tageslicht, Stauraum und Kostentreibern auf Basis der echten Maße.
- **Architektenberater:** Ideen mit Claude besprechen. Er kennt Entwurf, Maße, Regeln und Aussehen, macht sich selbst Bilder und trennt Tatsachen von Geschmack.

## Licht

- Sonne nach Standort, Datum und Uhrzeit, sonnig und bewölkt
- Tageslicht nur durch Öffnungen, keine versteckten Zusatzlampen
- Lampen des Projekts leuchten mit ihrer Helligkeit und Farbe, zusammen ein- und ausschaltbar. Räume ohne Lampe bekommen eine sichtbare, die als Annahme genannt wird
- Gleiche Belichtung in allen Räumen, dunkle Räume bleiben dunkel. Abends gewöhnt sich das Auge an das Licht der Lampen, in allen Räumen gleich stark
- Nach einer Änderung sofort eine Vorschau, genaues Licht wird nachgerechnet

## Reihenfolge

1. Projekt laden, Grundstück mit Hang und Nachbargebäuden begehbar machen, dazu ein einfaches Haus
2. Live-Update bei Dateiänderungen
3. Änderungen mit Claude Code testen
4. Varianten und Stände: speichern, benennen, vergleichen
5. Offene Punkte und Gespräche anzeigen und bearbeiten
6. Regeln prüfen
7. Flächen, Bodenaufbau und Grundriss-PDF
8. Realistisches Licht, Materialien und Möbel
9. Beratung, danach eventuell Claude direkt in der Oberfläche
