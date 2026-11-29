---
name: mdi-karte
description: Neue Karte oder neues Spiel für My Daily Idea (apps/mdi) in hoher Qualität anlegen – Idee, Engine wählen, Gerüst, bauen, Qualitäts-Gate bis grün, Screenshots kritisch prüfen, unabhängige Bewertung, PR. Verwenden, wenn eine Karte, ein Spiel oder eine Spielvariante für MDI entstehen oder überarbeitet werden soll.
---

# MDI-Karte bauen

Referenz (zuerst ganz lesen): `apps/mdi/harness/README.md` – Engines, Kartenformat, Design-, Kommunikations- und
Rechte-Regeln, Definition of Done. Alle Befehle aus `apps/mdi/`. Ohne `node_modules`: `npm ci`.

## Ablauf (nicht abkürzen)

1. **Idee in einem Satz**: Wer spielt (1, 2, Raum), was tut man (Bild tippen, raten, zielen), wann ist es vorbei, was
   zeigt das Ende. Muss ohne Lesen funktionieren (Bilder/Emoji). Eigener Name – kein bekanntes Spiel nachbauen,
   keine Marke, keine Figur, kein „fast gleicher“ Name.
2. **Engine wählen** mit dem Entscheidungsbaum (README §1). Die einfachste, die das Prinzip trägt; meist `zug-z2`.
3. **Gerüst**: `node scripts/neue-karte.mjs <id> --engine <engine>[:<spiel>] --familie <familie> --tags a,b,c`
   (Variante einer bestehenden Karte: `--von <id>`). Bricht ab, wenn die ID vergeben oder gesperrt ist – dann neue ID.
4. **Bauen**: nur `src/cards/<id>/` (manifest.json, game.js bzw. Regeln) und `test/karte-<id>.test.js`. Texte de+en,
   Anleitung ≤ 8 Wörter mit Symbol, Knöpfe ≤ 3 Wörter, Auswahl als Emoji/Bilder, Ergebnis als Symbole. Zufall nur aus
   dem Seed. Kein CSS, keine Assets aus dem Netz, keine Pakete. Gemeinsame Dateien nur anhängen; danach `node scripts/gen.js`.
5. **Regeltest schreiben**: die Regeln DEINES Spiels (Gewinn/Treffer, Ergebnis, Ablehnung ungültiger Züge), nicht nur das Gerüst.
6. **Gate bis grün**: `node scripts/karte-pruefen.mjs <id> --browser`. Jede FAIL-Zeile beheben, erneut laufen lassen.
   Nie eine Regel, Grenze oder die Sperrliste lockern, um grün zu werden. Echter Fehlalarm der Sperrliste → `erlaubt`
   ergänzen und im PR begründen.
7. **Screenshots selbst ansehen** (`harness/berichte/<id>/*.png`, mit dem Read-Werkzeug) und ehrlich beantworten:
   - Wirkt es fertig (kein Platzhalter, kein `__…__`, nichts abgeschnitten, Ende mit klarem Ergebnis)?
   - Versteht ein 5-jähriges Kind ohne Lesen, was zu tun ist (Symbol vor Text, eine Aufgabe je Bildschirm)?
   - Ist die Steuerung fein und direkt (große Ziele ≥ 44 px, Rückmeldung bei jedem Tipp, Tastatur geht)?
   - Gleiches Design wie der Bestand (Tokens, Schrift, Abstände), auf 390 px und Desktop?
   - Kein KI-Slop (README §3b): keine Verläufe/Glow/Blobs, Emoji nur als Inhalt, Aktionen mit Icons aus src/ui/icons.js?
   - Macht eine zweite Runde Spaß (Seed ändert etwas, kein Einheitsergebnis)?
   Ein „nein“ → zurück zu Schritt 4.
8. **Unabhängige Bewertung**: Agent `mdi-karten-pruefer` mit nur der Karten-ID starten (er hat nicht mitgebaut). Note
   schlechter als 2 → Befunde beheben, ab Schritt 6 wiederholen.
9. **`npm test` grün**, dann Branch, Commit, PR. Im PR: Idee in einem Satz, Ausgabe von `karte-pruefen`, Note des
   Prüfers, Liste neuer Assets/Abhängigkeiten („keine fremden“). Kein Merge, kein Deploy durch dich.

Was die Qualität nicht erreicht, kommt nicht in den Katalog: lieber eine fertige Karte als drei halbe.
