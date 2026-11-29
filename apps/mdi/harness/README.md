# Entwickler-Harness: neue Karte für My Daily Idea

Eine Seite für ein Modell (Opus/Sonnet in Claude Code) ohne Vorwissen. Eine Karte ist **Design + Spielprinzip + Regeln**;
Kommunikation, Teilen, Darstellung und Spielfluss kommen aus den Engines. Prüfungen sind hart: was `karte-pruefen` nicht
grün meldet, ist nicht fertig. Alle Befehle aus `apps/mdi/`.

```bash
node scripts/neue-karte.mjs <id> --engine zug-z2[:<spiel>] --familie <familie> --tags wort1,wort2   # Gerüst
node scripts/neue-karte.mjs <id> --engine arcade:<spiel> --von <arcade-karte>                       # Variante einer Engine
node scripts/karte-pruefen.mjs <id>              # statische Regeln (Sekunden)
node scripts/karte-pruefen.mjs <id> --browser    # + Durchspielen 390 px und Desktop, Screenshots in harness/berichte/<id>/
node --test test/karte-<id>.test.js              # dein Regeltest
npm test                                         # alles (≈ 6 min), muss grün sein
```

Claude-Code-Skill: `.claude/skills/mdi-karte/SKILL.md` (Ablauf). Unabhängige Bewertung: Agent `mdi-karten-pruefer`.

## 1. Welche Engine? (Entscheidungsbaum)

```
Ist das Spiel Zug um Zug (jeder antwortet, dann der andere / reihum)?
├─ ja ─ Antworten sind Auswahl, Reihenfolge, Zahl, kurzer Text, Zeichnen? ─────────► zug-z2      (ohne card.js, nur game.js)
│       Karten-/Stichspiel am Tisch mit verdeckten Karten? ────────────────────────► tisch       (handgeschrieben, Vorbild tisch-skat)
│       Quiz mit Fragenkatalog? ───────────────────────────────────────────────────► quiz        (Vorbild quiz-preis)
└─ nein ─ Geschick in Echtzeit (60/120 Hz), 1–2 Spieler, Tasten/Tippen? ────────────► arcade      (Spiel in src/engines/arcade, --von)
          Fliegen/Laufen mit Hindernissen, Werte aus Parametern? ───────────────────► flug / lauf (Vorbild flug, lauf)
          Spiel aus Bausteinen/Regeln als Daten? ──────────────────────────────────► baukasten   (Vorbild baukasten)
          Ein Gerät, alle im Raum, reihum ohne Link? ──────────────────────────────► zug-z2 mit seating "room" (Vorbild raum-streichen)
          Gruß/Zettel/Foto ohne Spiel? ────────────────────────────────────────────► poster      (sobald engines/poster/karten.js da ist)
```

Erst die einfachste Engine nehmen, die das Prinzip trägt. Nur `zug-z2` und `arcade` kommen ohne eigenes `card.js` aus
(`manifest.engine`, scripts/gen.js `ENGINES`); alles andere ist `--von <vorbild>` mit handgeschriebenem `card.js` und
braucht einen Grund. Neue Engine-Dateien sind gemeinsamer Code: nur mit Review des Integrators.

## 2. Kartenformat

Ordner `src/cards/<id>/`: `manifest.json` (Pflicht), Regeln (`game.js` bei zug-z2), optional `data.json`, `thumb.webp`.
`card.js` erzeugt `scripts/gen.js` aus `manifest.engine` (Kopfzeile `// ERZEUGT …`, nie von Hand ändern). Schema:
`src/schema/manifest.schema.json`. JSON kennt keine Kommentare – die `//` unten sind nur Erklärung.

### 2a. zug-z2 (Zugspiel) – Vorlage `harness/vorlagen/zug-z2/`, fertiges Beispiel `src/cards/zug-echo/`

```jsonc
{
  "id": "zug-echo",                 // = Ordnername, a-z0-9-, eigene Wortschöpfung (Sperrliste!)
  "version": "0.1.0", "sdk": "mdi-sdk/0.1",
  "kind": "turn", "mode": "turn",   // Zugspiel; Echtzeit wäre kind/mode "realtime"
  "engine": "zug-z2:echo",          // <engine>:<spiel>; gen.js erzeugt card.js
  "family": "kennen",               // Regal: gruessen planen kennen bluff geschick tisch raetsel kreativ vorort
  "title":  { "de": "Gleiches Gefühl?", "en": "Same feeling?" },
  "teaser": { "de": "😀 Tippen, 🔮 raten, 🪞 vergleichen.", "en": "😀 Tap, 🔮 guess, 🪞 compare." },
  "howto":  { "de": "😀 Dein Gefühl, 🔮 rate das andere.", "en": "😀 Your feeling, 🔮 guess theirs." }, // ≤ 8 Wörter
  "rule":   { … wie howto … },      // Kopfzeile im Spiel, ≤ 8 Wörter
  "seats":  { "de": ["Spieler 1", "Spieler 2"], "en": ["Player 1", "Player 2"] },
  "players": { "min": 2, "max": 2 },
  "modes": ["alone", "link"],       // Kommunikation: siehe Abschnitt 4
  "play": { "default": "link", "offer": ["link", "alone"] },
  "hidden": "none", "uses": [],
  "limits": { "stepBudget": 64, "stateBytes": 8192 },
  "inputs": { … aus der Vorlage übernehmen: { t:"ans", seat, a, d } … },
  "params": { … title, accent (Farbe), ki, fr aus der Vorlage; Labels ≤ 3 Wörter … },
  "parts":  [ { "id": "titel", "params": ["title"], "label": { "de": "Titel", "en": "Title" } }, … ]
}
```

```js
// game.js – nur Regeln, rein: kein DOM, keine Uhr, kein Math.random. Texte de+en HIER, Emoji zuerst.
import { mix } from "../../engines/zug-z2/lib.js";           // Reihenfolgen nur aus dem Seed
const GESICHTER = ["😀", "😴", "😡", "🤩", "😢", "🤪"];       // Auswahl = Bilder, nicht Wortlisten
const gesichter = (doc) => mix(doc, "echo", 6).map((i) => GESICHTER[i]);
const wahl = (k) => ({ w: "pick", n: 1,                        // Widget: pick|rank|slide|text|list|alloc|… (engines/zug/check.js)
  title: (doc, lang) => ({ de: { ich: "🫵 Wie geht's dir?" }, en: { ich: "🫵 How do you feel?" } })[lang][k],
  from: (doc) => gesichter(doc) });                            // Optionen; Antwort = [Index]
export default {
  turns: [[wahl("ich"), wahl("du")], [wahl("ich"), wahl("du")]], // je Zug eine Liste Prompts; Sitz wechselt je Zug
  result(doc, m, lang) {                                        // m[zug][prompt] = Antwort; Ergebnis als Symbole
    return { h: "🪞 …", lines: ["1️⃣ 😀 · 🔮 😀 ✅", "2️⃣ …"] };
  }
};
```
Optionale Felder je Spiel (siehe `engines/zug/zug.js`): `seating: "room"|"chain"`, `ends(doc, m)`, `example(p, …)`, `face`.

### 2b. arcade (Echtzeit-Geschick) – immer `--von arcade-<x>`

```jsonc
{
  "kind": "realtime", "mode": "realtime", "engine": "arcade:kick",   // Spiel-Modul src/engines/arcade/kick.js
  "modes": ["bot", "live"], "play": { "default": "bot", "offer": ["bot", "live"] },
  "rt": {
    "tick": 120, "view": { "w": 1000, "h": 1600, "fit": "contain" }, "numeric": "f64",
    "net": "split",                                   // live: jede Seite rechnet ihre Hälfte, Nachrichten gleichen ab
    "maxTicks": 216000,
    "controls": {                                     // Tastatur, Touch und Maus aus EINER Beschreibung
      "buttons": [ { "id": "kick", "kind": "pulse", "keys": ["Space", "ArrowUp"], "zone": "button",
                     "label": { "de": "Kicken", "en": "Kick" } } ],   // label = aria-label, ≤ 3 Wörter
      "axes": { "x": { "keys": ["ArrowLeft", "ArrowRight"] } }, "pointer": { "max": 1 } } }
}
```
Neues Arcade-Spielprinzip = neues Modul in `src/engines/arcade/` (Vorbild `kick.js`, Regeln/Bot/Anzeige, Ganzzahl-
oder f64-Physik ohne `Math.sin` – `harness.js` prüft das) plus Eintrag in `index.js` `GAMES`/`IDS` (nur anhängen).

### 2c. Handgeschrieben (tisch, quiz, flug, lauf, baukasten …) – `--von <vorbild>`

`card.js` exportiert den Kartenvertrag (`src/contract/sdk.js`): `manifest, init({rng, params, players}) → {pub, priv}`,
`step(state, input)`, `observe(state, seat)`, `status(state) → {over, turn, …}`, `accepts(obs, seat, input)`,
`moves(obs, seat)`, `view(obs, seat, ctx)`. Zufall nur aus `rng` (Seed der Partie). Importe nur `./…`,
`../../engines/…`, `../../contract/(sdk|tokens|text|trace).js` – gen.js lehnt alles andere ab.

## 3. Design-Regeln (prüfbar, nicht verhandelbar)

- **Ohne Lesen bedienbar**: jede Aktion hat ein Bild/Emoji; Text am Knopf ≤ 3 Wörter, `aria-label` vollständig.
  Auswahl über Bilder/Farben/Emoji. Anleitung (`howto`, `rule`) ≤ 8 Wörter + Symbol; Regeln durch Vormachen.
- **Kurz**: ≤ 12 Wörter je Bildschirmtext, kein Fließtext. Status = Symbol + kurzes Wort, nie nur Farbe.
- **Einheitlich**: kein eigenes CSS. Farben nur über Tokens (`src/ui/tokens.css`: `--bg --ink --gelb --fam-<familie>
  --on-<familie> --focus …`) und `params.accent` (yellow/red/ink/paper). Engines rendern; Karten liefern Daten.
- **Tippflächen ≥ 44 px**, Tastatur und Touch gleichwertig, reduzierte Bewegung respektieren.
- **Vorlesen**: Emoji haben Namen; Ergebnis als Zeilen (`lines`), keine Bilder mit Text.
- **Fair**: keine versteckte Schwierigkeitssteuerung, kein Dark Pattern, Zufall nur aus dem Seed.

## 3b. Design-Richtung und verbotene Generator-Muster („kein KI-Slop“)

Eine Richtung für alles: verspielt, aber ruhig und handwerklich, wie ein gut gemachter Abreißkalender oder Brettspiel-
Karton. Im ersten Bildschirm steht das Spielobjekt, nicht die Erklärung.

- **Verboten**: lila/blaue Verläufe, Glow/Schein, dekorative Blobs, Glas als Deko, Karten in Karten, übergroße
  Hero-Texte, Werbesprüche, Stock-Stimmungsbilder, eigener Stil je Karte, Funktionen in Sätzen beschrieben.
- **Emoji sind Inhalt** (Figuren, Auswahlkacheln, Reaktionen), **nie Bedien-Icon**. Aktionen (Teilen, Nochmal, Zurück,
  Start, Vorlesen …) bekommen Icons aus `src/ui/icons.js` (`icon(name)`, currentColor, eine Strichstärke) plus kurzes Wort.
- **Handwerk**: nur Tokens (Farbe, Abstand, Radius, Schrift, Dauer), keine festen Farbwerte; `transition` nur mit
  konkreten Eigenschaften, 150 ms ease-out, nie `all`; Druckzustand `scale(.96)`; reduzierte Bewegung respektieren;
  Zahlen `tabular-nums`; feste Maße, nichts springt; Zustände hover/active/focus-visible/disabled/lädt/leer/Fehler.
- **Prüfung**: Regel `design` in `karte-pruefen` (Kartendateien: `transition: all`, `will-change: all`, Verläufe, Glow,
  feste Farben, Emoji in Aktions-Labels). Den gemeinsamen UI-Code bewacht `test/design-waechter.test.js` (Agent design) –
  dort nicht doppelt bauen.

## 4. Kommunikationsschicht: Mehrspieler nur über das Manifest

Die Karte schreibt keinen Netzcode. Das Manifest wählt, der Host (Broker, Link, Live-Raum) liefert:

| `modes`-Wert | Bedeutung | Voraussetzung im Manifest |
|---|---|---|
| `alone` | ein Gerät; bei 2+ Sitzen Weitergeben mit Sichtschutz | – |
| `link`  | Zug spielen → Link teilen → anderer antwortet (asynchron) | `kind: "turn"`, Zustand ≤ `limits.stateBytes` |
| `live`  | gemeinsamer Raum in Echtzeit | `kind: "realtime"` + `rt.net` (`split` oder `lockstep`) bzw. Zugspiel |
| `bot`   | Gegner aus `moves()`/Engine-Bot | Engine mit Bot (arcade) |
| `ghost` | gegen eine aufgezeichnete Runde | `rt.ghost.bytes` |

`play.default` = Start-Spielweise, `play.offer` = bis zu 3 sichtbare Alternativen. Verdeckte Information: `hidden`
(`commit-reveal`, `mental-poker`, `server-dealer`) und `secretSeats` – nie eigene Kryptografie in der Karte.

## 5. Rechte (Klagen vermeiden)

- Keine fremden Marken, Spiel-/Film-/Figurennamen, Logos, Musik, Level, Zitate – auch keine fast gleichen Namen
  („Pac-Mann“). Nur allgemeine Mechaniken, eigene Namen und Gestaltung. `scripts/sperrliste.json` (dieselbe Liste wie der Bau-Worker, `scripts/marken.mjs`) wird geprüft
  (normalisiert: Groß/klein, Umlaute, Akzente, Leetspeak, Bindestriche; Fast-Treffer per Levenshtein) über Titel,
  Texte, ID und Zeichenketten im Code. Fehlalarm bei einem gewöhnlichen Wort → in `erlaubt` eintragen, mit Begründung im PR.
- Keine fremden Assets, Schriften, Klänge, URLs, keine neuen Abhängigkeiten. Bilder: System-Emoji, SVG/Code;
  Klang: WebAudio (`rt.sounds`). Jede Asset-Datei braucht `license` aus MIT/BSD/Apache-2.0/CC0/OFL/eigen.
- Keine echten Personen; Spaß-Texte (Horoskop o. ä.) als Spaß, ohne Gesundheits-/Finanz-/Rechtsaussagen.

## 6. Qualitäts-Gate `karte-pruefen` (Regeln)

| Regel | Prüft |
|---|---|
| kontrakt | gen.js auf einer isolierten Kopie: Schema, Importe, Harness (AST: kein Math.random/Date/DOM), Budgets |
| texte | `title` und `howto`/`rule` da; jedes `{de,en}` in beiden Sprachen gefüllt, Listen gleich lang |
| worte-anleitung | `howto`, `rule`, `variants[].rule` ≤ 8 Wörter (Emoji zählen nicht) |
| worte-knoepfe | Knopf-/Blasenlabels (`parts`, `rt.controls`, `receive`, `chip`, `x-label`) ≤ 3 Wörter |
| aktion-aria | jede Aktion aus dem Manifest hat eine Beschriftung de+en (Quelle des aria-label) |
| rechte | Sperrliste inkl. Fast-Treffer über Titel, Texte, ID, Zeichenketten im Code |
| fremd | nur .js/.json/.webp/.png/.svg; keine URL, keine Paket-Importe; Assets mit Lizenz |
| groesse | Kartenteil gebündelt < 300 KB, Beitrag zum Kern ≤ 4 KB und ≤ Luft bis `KERN_LIMIT` (800 KiB, gemessen an dist/index.html) |
| regeltest | ein `test/*.test.js` nennt die ID (Gerüst: `test/karte-<id>.test.js`) |
| determinismus | kein `Math.random`, `Date.now`, `new Date`, `performance.now`, `getRandomValues` in eigenen Dateien |
| design | kein `transition: all`/`will-change: all`, keine Verläufe, kein Glow, keine festen Farben, kein Emoji in Aktions-Labels (§3b) |
| durchspiel | `--browser`: Start → Spielen → Ende → Teilen bei 390 px und 1280 px; keine Konsolenfehler, keine Verdeckung, kein Überlauf, axe 0, Knöpfe mit Name + Symbol + ≥ 44 px |

Zug-Widgets spielt das Durchspielen über die sichtbare UI (wie `test/e2e/lib/z2.mjs`); Echtzeit-Karten bekommen
Skript-Eingaben aus einem festen Seed. Befund + Screenshots: `harness/berichte/<id>/` (gitignored).
`--alle --md` liefert die Tabelle über den Bestand (Sperrlisten-Treffer zuerst).

## 7. Definition of Done

1. `node scripts/karte-pruefen.mjs <id> --browser` → alles PASS, Exit 0.
2. Regeltest prüft DEINE Regeln (Gewinn, Ergebnis, Ablehnung), nicht nur das Gerüst; `npm test` grün.
3. Screenshots selbst angesehen (Checkliste im Skill) und vom Agenten `mdi-karten-pruefer` bewertet: Note ≤ 2.
4. Keine Änderung an gemeinsamen Dateien außer Anhängen (catalog-tags.json, families.js, Register per gen.js).
5. PR mit Screenshot-Beschreibung, Liste neuer Assets/Abhängigkeiten („keine fremden“), Ergebnis von karte-pruefen.
Was das nicht erreicht, kommt nicht in den Katalog.
