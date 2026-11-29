// Design-Waechter ("kein Generator-Look", Guss 29.11.): prueft die Stile und das gemeinsame UI auf typische Muster.
// - nie `transition: all` / `will-change: all` (CSS und Inline-Stile im JS)
// - Verlaeufe nur an wenigen, benannten Stellen (Erlaubnisliste je Selektor); kein Glow (Schatten mit Weichzeichner)
// - fest verdrahtete Farben ausserhalb der Token-Bloecke: Bestand als Baseline, darf nicht steigen (neuer Code nutzt Tokens)
// - keine Emoji als Bedienzeichen in Knoepfen des gemeinsamen UI (Aktionen nutzen src/ui/icons.js; Emoji bleiben Inhalt)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as acorn from "acorn";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "gen") walk(p, ext, out); } else if (e.name.endsWith(ext)) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p);
const CSS = walk(SRC, ".css");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
/** Regeln als [selektor, deklarationen] (flach; @media-Kopf wird mitgefuehrt, verschachtelte Bloecke aufgeloest). */
function rules(css) {
  const out = []; const stack = []; let buf = "";
  for (const ch of stripComments(css)) {
    if (ch === "{") { stack.push(buf.trim()); buf = ""; }
    else if (ch === "}") { const sel = stack.pop(); if (buf.trim()) out.push([sel, buf.trim(), stack.slice()]); buf = ""; }
    else buf += ch;
  }
  return out;
}

test("nie transition: all oder will-change: all (CSS und JS)", () => {
  const bad = [];
  const re = /(transition(-property)?|will-change)\s*:\s*all\b|["'](transition|will-change)["']\s*[:,]\s*["']all\b/;
  for (const f of [...CSS, ...walk(SRC, ".js")]) {
    const s = fs.readFileSync(f, "utf8");
    s.split("\n").forEach((l, i) => { if (re.test(l)) bad.push(rel(f) + ":" + (i + 1)); });
  }
  assert.deepEqual(bad, []);
});

// Verlaeufe: nur Streifen (gestreifte Einstiege "Eigene Karte"), die Kartenrueckseite und die Strahlen hinter Familienbildern.
const GRADIENT_OK = new Set([".tile.back", ".h-rays", ".h-frei", ".frei-row", ".frei-row, .h-frei"]);
test("Verlaeufe nur an erlaubten Stellen, kein Glow (Schatten nur hart, ohne Weichzeichner)", () => {
  const bad = [];
  for (const f of CSS) {
    for (const [sel, decl] of rules(fs.readFileSync(f, "utf8"))) {
      if (/gradient\(/.test(decl) && !GRADIENT_OK.has(sel)) bad.push(rel(f) + " Verlauf in " + sel);
      for (const m of decl.matchAll(/(box-shadow|text-shadow)\s*:\s*([^;]+)/g)) {
        for (const part of m[2].split(/,(?![^(]*\))/)) {
          const len = part.replace(/(rgba?|hsla?|var)\([^)]*\)/g, "").match(/-?\d*\.?\d+(px|rem|em)?/g) || [];
          if (len.length >= 3 && parseFloat(len[2]) !== 0) bad.push(rel(f) + " weicher Schatten in " + sel + ": " + part.trim());
        }
      }
      if (/filter\s*:[^;]*drop-shadow\(\s*\S+\s+\S+\s+(?!0[\s)])/.test(decl)) bad.push(rel(f) + " weicher drop-shadow in " + sel);
    }
  }
  assert.deepEqual(bad, []);
});

// Bestand 29.11.: vor dem Feinschliff 74 in tokens.css, danach 40 (Markenfarben als Tokens). Feste Farbwerte ausserhalb der Token-Bloecke (:root, Dunkel-:root, Themen-Bloecke
// .main.rt-dark/.stage, die nur Variablen setzen). Neue Regeln nutzen Tokens; die Zahl darf nur sinken.
const COLOR_BASELINE = { "src/ui/tokens.css": 40, "src/render/widgets.css": 6 };
test("feste Farbwerte ausserhalb der Tokens steigen nicht (Baseline)", () => {
  const counts = {};
  for (const f of CSS) {
    let n = 0;
    for (const [sel, decl] of rules(fs.readFileSync(f, "utf8"))) {
      if (sel === ":root") continue;
      const own = decl.split(";").filter((d) => !/^\s*--/.test(d)).join(";"); // Variablen-Definitionen sind Tokens
      n += (own.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) || []).length;
    }
    counts[rel(f)] = n;
  }
  for (const [f, n] of Object.entries(counts)) {
    assert.ok(f in COLOR_BASELINE, "neue CSS-Datei ohne Baseline: " + f + " (nur Tokens verwenden, Baseline 0 eintragen)");
    assert.ok(n <= COLOR_BASELINE[f], f + ": " + n + " feste Farben > Baseline " + COLOR_BASELINE[f] + " – Token aus tokens.css :root nutzen");
  }
});

// Gemeinsames UI: Rahmen, Startseite, Renderer, Teilen/Raum/Konto (Karten und ihre Spielfelder duerfen Emoji als Inhalt zeigen).
const SHARED = [path.join(SRC, "ui"), path.join(SRC, "render"), path.join(SRC, "app")];
const PICTO = /\p{Extended_Pictographic}/u;
// Inhalt, kein Bedienzeichen: Spielsteine (Pommes nehmen, Kerzen auspusten) und Auswahl "ich bringe ein Geschenk / ich helfe"
const CONTENT_OK = { "src/render/widgets-more.js": ["🍟", "🕯️", "🎁", "🙋"] };
test("keine Emoji-Literale als Knopfinhalt im gemeinsamen UI (Aktionen per icons.js)", () => {
  const bad = [];
  for (const f of SHARED.flatMap((d) => walk(d, ".js"))) {
    const src = fs.readFileSync(f, "utf8");
    if (!PICTO.test(src)) continue;
    const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: "module", locations: true });
    (function visit(n, inButton) {
      if (!n || typeof n.type !== "string") return;
      if (n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "h" && n.arguments[0] && n.arguments[0].value === "button") {
        for (const c of n.arguments.slice(2)) visit(c, true);
        visit(n.arguments[1], false);
        return;
      }
      if (inButton && n.type === "Literal" && typeof n.value === "string" && PICTO.test(n.value) && !(CONTENT_OK[rel(f)] || []).includes(n.value)) bad.push(rel(f) + ":" + n.loc.start.line + " " + n.value);
      if (inButton && n.type === "TemplateElement" && PICTO.test(n.value.cooked)) bad.push(rel(f) + ":" + n.loc.start.line + " " + n.value.cooked);
      for (const k of Object.keys(n)) {
        if (k === "loc") continue;
        const v = n[k];
        if (Array.isArray(v)) v.forEach((c) => c && typeof c.type === "string" && visit(c, inButton));
        else if (v && typeof v.type === "string") visit(v, inButton);
      }
    })(ast, false);
  }
  assert.deepEqual(bad, []);
});

test("Aktionssymbole (ACT_ICON) sind Namen aus dem eigenen SVG-Satz, keine Emoji", async () => {
  const { ACT_ICON } = await import("../src/ui/view.js");
  const { ICON_NAMES } = await import("../src/ui/icons.js");
  const bad = Object.entries(ACT_ICON).filter(([, v]) => !ICON_NAMES.includes(v) || PICTO.test(v)).map(([k, v]) => k + "=" + v);
  assert.deepEqual(bad, []);
});
