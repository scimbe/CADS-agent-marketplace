#!/usr/bin/env node
// Geruest fuer eine neue Karte (Entwickler-Harness, harness/README.md):
//
//   node scripts/neue-karte.mjs <id> --engine <engine>[:<spiel>] [--von <bestehende-id>] [--familie <familie>] [--tags a,b,c]
//
// Legt src/cards/<id>/ aus harness/vorlagen/<engine>/ (oder als Kopie von --von) an, setzt id/engine/familie im Manifest,
// legt test/karte-<id>.test.js (Regeltest-Geruest) an, haengt Suchwoerter an ui/home/catalog-tags.json an und ruft
// scripts/gen.js. Bricht ab (Exit 1, nichts geaendert), wenn die ID vergeben, ungueltig oder auf der Sperrliste ist.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate, writeGenerated, ENGINES, GEN_CARD_HEAD, GenError } from "./gen.js";
import { ladeSperrliste, sperrTreffer } from "./karte-pruefen.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export class Abbruch extends Error {}
const no = (m) => { throw new Abbruch(m); };
const FAMILIEN = ["gruessen", "planen", "kennen", "bluff", "geschick", "tisch", "raetsel", "kreativ", "vorort"];

/** Plan + Ausfuehrung. opt.root erlaubt Tests in einer Kopie; opt.gen=false ueberspringt gen.js. */
export function neueKarte(id, { engine, von = null, familie = null, tags = null, root = ROOT, gen = true } = {}) {
  const cards = path.join(root, "src/cards"), dir = path.join(cards, id);
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(id || "")) no("ID ungueltig (a-z, 0-9, -, 2..32 Zeichen): " + id);
  if (fs.existsSync(dir)) no("ID vergeben: src/cards/" + id + " existiert schon (nichts geaendert)");
  const treffer = sperrTreffer(id.replace(/-/g, " "), ladeSperrliste(path.join(root, "scripts/sperrliste.json")));
  if (treffer.length) no("ID auf der Sperrliste: " + treffer.map((t) => t.art + " " + t.name).join(", "));
  if (familie && !FAMILIEN.includes(familie)) no("Familie unbekannt: " + familie + " (" + FAMILIEN.join(", ") + ")");
  const [ename, espiel] = String(engine || "").split(":");
  if (!engine && !von) no("--engine oder --von fehlt");
  if (engine && !Object.prototype.hasOwnProperty.call(ENGINES, ename)) no("Engine unbekannt: " + ename + " (" + Object.keys(ENGINES).join(", ") + "); andere Engines nur mit --von <karte>");
  const spiel = espiel || id.split("-").slice(-1)[0].replace(/[^a-z0-9]/g, "");
  if (engine && !ENGINES[ename].game.test(spiel)) no("Spielname " + spiel + " passt nicht zu Engine " + ename);

  // Quelle: Kopie einer bestehenden Karte oder Vorlage der Engine
  let src;
  if (von) { src = path.join(cards, von); if (!fs.existsSync(path.join(src, "manifest.json"))) no("--von: Karte " + von + " fehlt"); }
  else { src = path.join(root, "harness/vorlagen", ename); if (!fs.existsSync(path.join(src, "manifest.json"))) no("keine Vorlage fuer Engine " + ename + " – nimm --von <karte> (z. B. eine arcade-Karte)"); }
  const testFile = path.join(root, "test", "karte-" + id + ".test.js");
  if (fs.existsSync(testFile)) no("Regeltest existiert schon: test/karte-" + id + ".test.js");

  const man = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
  const fertig = [];
  try {
    fs.mkdirSync(dir);
    for (const f of fs.readdirSync(src)) {
      if (f === "manifest.json" || /^thumb/.test(f)) continue; // fremdes Vorschaubild nie uebernehmen
      const from = path.join(src, f);
      if (fs.statSync(from).isDirectory()) { fs.cpSync(from, path.join(dir, f), { recursive: true }); continue; }
      let s = fs.readFileSync(from);
      if (f === "card.js" && (engine || s.toString("utf8").startsWith(GEN_CARD_HEAD))) continue; // mit engine erzeugt gen.js card.js
      if (/\.(js|json)$/.test(f)) s = Buffer.from(s.toString("utf8").replace(/__ID__/g, id).replace(/__SPIEL__/g, spiel));
      fs.writeFileSync(path.join(dir, f), s);
    }
    man.id = id; man.version = "0.1.0";
    if (engine) man.engine = ename + ":" + spiel;
    for (const k of ["legacy", "on", "order", "thumb", "shelf"]) delete man[k];
    for (const v of man.variants || []) { delete v.legacy; delete v.thumb; delete v.on; }
    if (familie) man.family = familie; else if (man.family === "__FAMILIE__") delete man.family;
    for (const l of ["de", "en"]) if (man.title && /^__TITEL_/.test(man.title[l])) man.title[l] = id.split("-").slice(-1)[0].replace(/^./, (c) => c.toUpperCase());
    if (von && !engine && man.title) for (const l of ["de", "en"]) man.title[l] = man.title[l] + " 2"; // eigenen Titel setzen!
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(man, null, 2) + "\n");
    fertig.push("src/cards/" + id + "/");
    fs.writeFileSync(testFile, fs.readFileSync(path.join(root, "harness/vorlagen/regeltest.test.js"), "utf8").replace(/__ID__/g, id));
    fertig.push("test/karte-" + id + ".test.js");
    // Katalog: Suchwoerter anhaengen (nur anhaengen, gemeinsame Datei)
    const tf = path.join(root, "src/ui/home/catalog-tags.json"), cat = JSON.parse(fs.readFileSync(tf, "utf8"));
    if (!cat[id]) { cat[id] = tags && tags.length ? tags : id.split("-"); fs.writeFileSync(tf, JSON.stringify(cat) + (fs.readFileSync(tf, "utf8").endsWith("\n") ? "\n" : "")); fertig.push("src/ui/home/catalog-tags.json (+" + id + ")"); }
    if (gen) { writeGenerated(generate()); fertig.push("gen.js gelaufen"); }
  } catch (e) {
    // halbe Karte nie liegen lassen
    fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(testFile, { force: true });
    if (e instanceof GenError) no("gen.js lehnt ab: " + e.message + " (Ordner wieder entfernt; catalog-tags.json pruefen)");
    throw e;
  }
  return fertig;
}

function main(argv) {
  const a = argv.slice(2), val = (f) => (a.indexOf(f) >= 0 ? a[a.indexOf(f) + 1] : null);
  const id = a[0] && !a[0].startsWith("--") ? a[0] : null;
  if (!id) { console.error("Aufruf: node scripts/neue-karte.mjs <id> --engine <engine>[:<spiel>] [--von <id>] [--familie <f>] [--tags a,b]"); return 2; }
  try {
    const out = neueKarte(id, { engine: val("--engine"), von: val("--von"), familie: val("--familie"), tags: val("--tags") ? val("--tags").split(",").map((s) => s.trim()).filter(Boolean) : null });
    console.log("neue Karte " + id + ":\n  " + out.join("\n  ") + "\nWeiter: harness/README.md, dann node scripts/karte-pruefen.mjs " + id + " --browser");
    return 0;
  } catch (e) { if (e instanceof Abbruch) { console.error("Abbruch: " + e.message); return 1; } throw e; }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv));
