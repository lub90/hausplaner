# Hausplaner

Allgemeines Programm zum Entwerfen und Begehen von Häusern. Oberfläche und Antworten auf Deutsch.

## Zuerst lesen

1. `docs/anforderungen.md`: Funktionen und Reihenfolge
2. `docs/architektur.md`: Aufbau und Versionen
3. `docs/projektformat.md`: Dateien eines Projekts

## Dieses Repository ist öffentlich

- Niemals echte Projektdaten aufnehmen: keine Adressen, Pläne, Fotos, Namen, Flurstücke oder Koordinaten. Auch nicht in Tests, Screenshots, Commit-Texten oder Issues.
- Für Tests und Demo ein frei erfundenes Projekt unter `beispiele/musterhaus/` anlegen.
- Echte Projekte liegen in eigenen, privaten Ordnern neben diesem Repository.
- Kein Haus, kein Grundstück und kein Bebauungsplan fest im Code. Alles kommt aus dem Projekt.
- Vor der ersten Veröffentlichung mit Lukas eine Lizenz festlegen.

## Arbeitsweise

- Zuerst eine kleine Version, die läuft: Schritt 1 bis 3 aus den Anforderungen.
- Flächen, Höhen und Regeln mit festen, getesteten Formeln rechnen, nie schätzen.
- Prüfergebnis je Regel: eingehalten, verletzt oder unklar. Fehlt ein Wert oder ist ein Punkt offen, gilt unklar.
- Das Programm führt nie `git push` aus und richtet kein Remote ein.
