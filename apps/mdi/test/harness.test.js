// Entwickler-Harness (harness/README.md): Gerust-Generator scripts/neue-karte.mjs und Qualitaets-Gate scripts/karte-pruefen.mjs.
// Die absichtlich schlechte Beispielkarte in harness/beispiele/ muss an JEDER Regel scheitern, die mit dem Harness
// angelegte Karte zug-echo an keiner (statisch; das Durchspielen im Browser laeuft mit --browser).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { REGELN, pruefeOrdner, sperrTreffer, ladeSperrliste, lev, woerter, wortzahl } from "../scripts/karte-pruefen.mjs";
import { neueKarte, Abbruch } from "../scripts/neue-karte.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BEISPIELE = path.join(ROOT, "harness/beispiele");
const liste = ladeSperrliste();

test("karte-pruefen: die schlechte Beispielkarte scheitert an jeder Regel, Exit-Code 1", () => {
  for (const name of fs.readdirSync(BEISPIELE)) {
    let out = "", code = 0;
    try { out = execFileSync(process.execPath, [path.join(ROOT, "scripts/karte-pruefen.mjs"), "--dir", path.join(BEISPIELE, name), "--browser", "--json"], { encoding: "utf8" }); }
    catch (e) { out = e.stdout; code = e.status; }
    assert.equal(code, 1, "Exit-Code");
    const r = JSON.parse(out), by = Object.fromEntries(r.ergebnisse.map((e) => [e.regel, e]));
    for (const regel of REGELN) assert.equal(by[regel] && by[regel].ok, false, name + ": Regel " + regel + " muss scheitern: " + JSON.stringify(by[regel]));
    assert.match(by.rechte.info, /FAST Pac-Man/);
    assert.match(by.fremd.info, /kram-aus-dem-netz|URL|musik\.mp3/);
    assert.match(by.determinismus.info, /Math\.random/);
  }
});

test("karte-pruefen: die mit dem Harness angelegte Karte zug-echo besteht alle statischen Regeln", () => {
  const r = pruefeOrdner(path.join(ROOT, "src/cards/zug-echo"), { liste });
  assert.deepEqual(r.ergebnisse.filter((e) => !e.ok), []);
  assert.deepEqual(r.ergebnisse.map((e) => e.regel), REGELN.filter((x) => x !== "durchspiel"));
});

test("Sperrliste: exakte Treffer, Schreibvarianten, Fast-Treffer; gewoehnliche Woerter bleiben frei", () => {
  const namen = (s, o) => sperrTreffer(s, liste, o).map((h) => h.art + " " + h.name);
  assert.deepEqual(namen("Tetris am Abend"), ["TREFFER Tetris"]);
  assert.deepEqual(namen("T3TR1S"), ["TREFFER Tetris"]);
  assert.deepEqual(namen("Pac-Mann jagt"), ["FAST Pac-Man"]);
  assert.deepEqual(namen("pacman"), ["TREFFER Pac-Man"]);
  assert.deepEqual(namen("Pokémon"), ["TREFFER Pokemon"]);
  assert.deepEqual(namen("Mickey"), ["TREFFER Mickey"]);
  assert.deepEqual(namen("Micky"), ["FAST Mickey"]);
  assert.deepEqual(namen("Mensch ärgere Dich nicht"), ["TREFFER Mensch aergere dich nicht"]);
  assert.deepEqual(namen("Superkräfte im Tetrisfieber"), ["TREFFER Tetris"]);
  for (const frei of ["Telefon und phone", "Doppel double", "Gleiches Gefühl?", "Sterne starten", "Wörterbuch dictionary", "blue Wolke"]) assert.deepEqual(namen(frei), [], frei);
  // gewoehnliche Woerter (gemein) nur, wenn ausdruecklich geprueft (Titel/ID)
  assert.deepEqual(namen("das ist tabu", { gemeinPruefen: false }), []);
  assert.deepEqual(namen("Tabu"), ["TREFFER Tabu"]);
  // Memory ist in Deutschland Wortmarke: immer gesperrt, auch im Fliesstext
  assert.deepEqual(namen("Memory-Spiel", { gemeinPruefen: false }), ["TREFFER Memory"]);
});

test("Hilfen: lev, woerter, wortzahl (Emoji zaehlen nicht)", () => {
  assert.equal(lev("pacmann", "pacman"), 1);
  assert.equal(lev("abc", "abcdefgh", 2), 3);
  assert.deepEqual(woerter("Über-Größe 4ever"), ["ueber", "groesse", "aever"]);
  assert.equal(wortzahl("😀 Dein Gefühl, 🔮 rate das andere."), 5);
});

// ---------------- neue-karte in einer Kopie (ohne gen.js) ----------------
function kopie() {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), "mdi-neue-karte-"));
  fs.cpSync(path.join(ROOT, "harness/vorlagen"), path.join(r, "harness/vorlagen"), { recursive: true });
  fs.mkdirSync(path.join(r, "scripts")); fs.copyFileSync(path.join(ROOT, "scripts/sperrliste.json"), path.join(r, "scripts/sperrliste.json"));
  fs.mkdirSync(path.join(r, "src/ui/home"), { recursive: true }); fs.mkdirSync(path.join(r, "test"));
  fs.copyFileSync(path.join(ROOT, "src/ui/home/catalog-tags.json"), path.join(r, "src/ui/home/catalog-tags.json"));
  fs.cpSync(path.join(ROOT, "src/cards/zug-lob"), path.join(r, "src/cards/zug-lob"), { recursive: true });
  return r;
}

test("neue-karte: legt Ordner, Manifest, Regeltest und Suchwoerter aus der Vorlage an", () => {
  const r = kopie();
  try {
    const out = neueKarte("zug-probe", { engine: "zug-z2:probe", familie: "kennen", tags: ["probe", "test"], root: r, gen: false });
    assert.ok(out.length >= 3);
    const m = JSON.parse(fs.readFileSync(path.join(r, "src/cards/zug-probe/manifest.json"), "utf8"));
    assert.equal(m.id, "zug-probe"); assert.equal(m.engine, "zug-z2:probe"); assert.equal(m.family, "kennen"); assert.equal(m.version, "0.1.0");
    assert.ok(!JSON.stringify(m).includes("__"), "keine Platzhalter mehr");
    assert.match(fs.readFileSync(path.join(r, "src/cards/zug-probe/game.js"), "utf8"), /zug-probe/);
    assert.match(fs.readFileSync(path.join(r, "test/karte-zug-probe.test.js"), "utf8"), /const ID = "zug-probe"/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(r, "src/ui/home/catalog-tags.json"), "utf8"))["zug-probe"], ["probe", "test"]);
    // idempotent: zweiter Aufruf bricht ab und aendert nichts
    const vorher = fs.readFileSync(path.join(r, "src/ui/home/catalog-tags.json"), "utf8");
    assert.throws(() => neueKarte("zug-probe", { engine: "zug-z2", root: r, gen: false }), (e) => e instanceof Abbruch && /vergeben/.test(e.message));
    assert.equal(fs.readFileSync(path.join(r, "src/ui/home/catalog-tags.json"), "utf8"), vorher);
  } finally { fs.rmSync(r, { recursive: true, force: true }); }
});

test("neue-karte: --von kopiert Regeln, nicht das erzeugte card.js und nie das fremde Vorschaubild", () => {
  const r = kopie();
  try {
    neueKarte("zug-lob-zwei", { engine: "zug-z2:lobzwei", von: "zug-lob", root: r, gen: false });
    const d = path.join(r, "src/cards/zug-lob-zwei");
    assert.ok(fs.existsSync(path.join(d, "game.js")));
    assert.ok(!fs.existsSync(path.join(d, "card.js")), "card.js erzeugt gen.js");
    const m = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8"));
    assert.equal(m.engine, "zug-z2:lobzwei"); assert.equal(m.on, undefined); assert.equal(m.thumb, undefined);
  } finally { fs.rmSync(r, { recursive: true, force: true }); }
});

test("neue-karte: lehnt ungueltige ID, Sperrlisten-ID, unbekannte Engine/Familie und Engine ohne Vorlage ab", () => {
  const r = kopie();
  try {
    const nein = (id, o, re) => assert.throws(() => neueKarte(id, { root: r, gen: false, ...o }), (e) => e instanceof Abbruch && re.test(e.message), id);
    nein("X", { engine: "zug-z2" }, /ungueltig/);
    nein("tetris-party", { engine: "zug-z2" }, /Sperrliste/);
    nein("pac-mann", { engine: "zug-z2" }, /Sperrliste/);
    nein("gut-name", { engine: "gibtsnicht" }, /unbekannt/);
    nein("gut-name", { engine: "zug-z2", familie: "zirkus" }, /Familie/);
    nein("gut-name", { engine: "arcade:kick" }, /keine Vorlage/);
    nein("gut-name", {}, /fehlt/);
    assert.ok(!fs.existsSync(path.join(r, "src/cards/gut-name")));
  } finally { fs.rmSync(r, { recursive: true, force: true }); }
});

test("Sperrliste: Fast-Suche trifft keine Woerterbuchwoerter, faengt aber echte Verschreiber", () => {
  const namen = (s) => sperrTreffer(s, liste).map((h) => h.art + " " + h.name);
  for (const frei of ["pictures", "Take pictures", "switch lanes", "Spurwechsel switch", "scramble", "double", "blue", "milky", "garlic", "strategy", "minion", "Linde", "Sonne", "googly"]) assert.deepEqual(namen(frei), [], frei);
  assert.deepEqual(namen("Tetriss"), ["TREFFER Tetris"]); // enthaelt den Namen
  assert.deepEqual(namen("Tettris"), ["FAST Tetris"]);
  assert.deepEqual(namen("twitchy"), []);
  assert.deepEqual(namen("Pac-Mann"), ["FAST Pac-Man"]);
  assert.deepEqual(namen("Pokemen"), ["FAST Pokemon"]);
  assert.deepEqual(namen("Minekraft"), ["FAST Minecraft"]);
  assert.deepEqual(namen("Twiitch"), ["FAST Twitch"]);
  assert.deepEqual(namen("Monopolly"), ["FAST Monopoly"]);
});
