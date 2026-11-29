// Rechte: keine bekannten Spiel-/Markennamen in sichtbaren Texten. Interne Schluessel (flappy, breakout, pong, snake,
// memory in baukasten BEISPIELE, Modus m:"flappy") bleiben fuer alte Links, duerfen aber nie als Text, aria-label oder
// Titel erscheinen. Geprueft: alle Textquellen der Oberflaeche, Kartenmanifeste, Katalog, Beispiele/Vorlagen und die
// gerenderte Vorschau jeder Karte in de und en.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ORDER, cardOf } from "../src/cards/index.js";
import * as G from "../src/app/game.js";
import { BEISPIELE } from "../src/engines/baukasten/beispiele.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
// Namen, die nie sichtbar sein duerfen (auch klein geschrieben); "memory" nur als Name, nicht als englisches Wort im Satz
const MARKEN = /\b(tetris|pac-?man|pac-?mann|flappy|space ?invaders?|invaders|asteroids|breakout|arkanoid|snake|pong|mario|frogger|zelda|pok[eé]mon|minecraft|wordle|monopoly|scrabble|jenga|twister)\b|\bMemory\b|-Memory\b/i;
const hits = (where, s) => (typeof s === "string" && MARKEN.test(s) ? [where + ": " + s.slice(0, 80)] : []);

function strings(v, where, out) {
  if (typeof v === "string") out.push(...hits(where, v));
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, where + "[" + i + "]", out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k !== "id" && k !== "legacy" && k !== "engine") strings(x, where + "." + k, out);
  return out;
}

test("Marken: keine bekannten Spielnamen in Manifesten, Katalog und Beispielen", () => {
  const out = [];
  for (const id of ORDER) strings(cardOf(id).manifest, id, out);
  strings(JSON.parse(fs.readFileSync(path.join(SRC, "ui/home/catalog.json"), "utf8")).ideas, "catalog", out);
  for (const [k, b] of Object.entries(BEISPIELE)) { out.push(...hits("baukasten." + k + ".title", b.title)); out.push(...hits("baukasten." + k + ".goal", b.goal)); }
  for (const f of fs.readdirSync(path.join(SRC, "spiel/beispiele"))) {
    out.push(...hits("beispiele/" + f, f));
    const t = /title:\s*"([^"]*)"/.exec(fs.readFileSync(path.join(SRC, "spiel/beispiele", f), "utf8"));
    if (t) out.push(...hits("beispiele/" + f + " title", t[1]));
  }
  assert.deepEqual(out, []);
});

test("Marken: keine bekannten Spielnamen in den Texten der Oberflaeche (Zeichenketten der Textdateien)", () => {
  const files = ["app/texts.js", "ui/home/texts.js", "features/frei/texts.js", "features/frei/texts-core.js", "features/frei/klaeren-texts.js", "features/guthaben/texts.js"];
  const out = [];
  for (const f of files) {
    const p = path.join(SRC, f);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
    for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out.push(...hits(f, m[1]));
  }
  assert.deepEqual(out, []);
});

test("Marken: gerenderte Vorschau jeder Karte (Text, aria-label, Titel) nennt keinen Spielnamen", () => {
  const out = [];
  const walk = (n, where) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach((x) => walk(x, where)); return; }
    for (const k of ["text", "a11y", "label", "title", "value", "sub", "hint", "confirm"]) {
      const v = n[k];
      if (typeof v === "string") out.push(...hits(where + "." + k, v));
      else if (v && typeof v === "object" && !Array.isArray(v)) for (const l of ["de", "en"]) if (typeof v[l] === "string") out.push(...hits(where + "." + k, v[l]));
    }
    for (const k of ["children", "options", "fields", "layers", "ops", "items"]) if (n[k]) walk(n[k], where);
  };
  for (const id of ORDER) {
    const c = cardOf(id), params = {};
    for (const [k, p] of Object.entries(c.manifest.params.properties || {})) params[k] = structuredClone(p.default);
    for (const lang of ["de", "en"]) walk(G.previewNode(c, params, lang), id + " " + lang);
  }
  assert.deepEqual(out, []);
});
