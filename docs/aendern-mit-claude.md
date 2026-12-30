# Entwürfe mit Claude Code ändern

Anleitung für Claude. Der Nutzer beschreibt eine Änderung in eigenen Worten, du änderst die Dateien der Variante. Läuft das Programm, erscheint die Änderung sofort in der Ansicht.

## Ablauf

1. Variante klären: die genannte, sonst `aktive_variante` aus `projekt.json`. Ist keine gesetzt und gibt es mehrere, nachfragen.
2. `haus.json` und `notiz.md` der Variante lesen. Das Format steht in [projektformat.md](projektformat.md).
3. Bei Unklarheiten zuerst fragen, zum Beispiel welches Fenster gemeint ist oder welche Seite fest bleibt. Kleine Lücken mit einer Annahme füllen und sie nennen.
4. Nur ändern, was verlangt ist. Vorhandene `id` behalten, neue Bauteile bekommen eine neue, sprechende `id`.
5. Prüfen, im Ordner des Programms: `npm run pruefen -- --projekt <Projektordner>`. Fehler beheben, bevor du antwortest.
6. Annahmen in `notiz.md` eintragen. Kurz antworten: was sich geändert hat, mit alten und neuen Maßen, und was dadurch auffällt.

Committen nur, wenn der Nutzer es will oder die CLAUDE.md des Projekts es vorsieht. Nie pushen.

## Richtungen

In `haus.json` gelten Hauskoordinaten. „Osten“ oder „zur Straße“ meint das Grundstück: `lage.drehung` beachten. Bei Drehung 0 zeigt x nach Osten und y nach Norden, bei 90 zeigt x nach Norden.

## Was zusammen geändert werden muss

| Wunsch | Ändern |
|---|---|
| Haus verschieben, drehen, anheben | nur `lage`. Die Drehung geht um `bezugspunkt`: soll die Hausmitte bleiben, den Bezugspunkt mitrechnen. Beim Anheben `hoehe_von` der Außentreppen anpassen, damit sie am Gelände beginnen |
| Haus vergrößern oder verkleinern | `umriss` aller Geschosse, Außenwände, anstoßende Innenwände, Räume, Terrassen und Außentreppen. Wandstärken, Türen und Treppen behalten ihre Maße |
| Innenwand versetzen | `von` und `bis` der Wand, Enden anstoßender Wände, `umriss` der Räume auf beiden Seiten. Beginnt eine Wand an anderer Stelle, verschiebt sich auch der `abstand` ihrer Öffnungen |
| Öffnung versetzen | `abstand`, gemessen ab `von` der Wand |
| Geschosshöhe ändern | `hoehe_ok` des Geschosses darüber und aller weiteren. Steigungshöhe der Treppen prüfen, etwa 17 bis 19 cm |
| Treppe versetzen | `von`, `bis`. Oben und unten Platz zum Austreten lassen, in beiden Geschossen auf Wände achten |
| Neue Variante | Ordner der alten kopieren, `name` und `notiz.md` anpassen |

Außenwände liegen mit ihrer Achse eine halbe Wandstärke innerhalb des Umrisses.

## Nicht tun

- Keine Maße aus `grundstueck/`, `regeln/` oder `rohdateien/` ändern, um einen Entwurf passend zu machen.
- Nicht behaupten, etwas sei zulässig oder standsicher. Die Regelprüfung gibt es noch nicht. Bei `tragend: ja` oder `unbekannt` auf den Statiker hinweisen.
