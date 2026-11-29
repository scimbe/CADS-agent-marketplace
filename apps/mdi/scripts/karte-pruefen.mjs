#!/usr/bin/env node
// Qualitaets-Gate fuer EINE Karte (Entwickler-Harness, harness/README.md): PASS/FAIL je Regel, Exit-Code 1 bei FAIL.
//
//   node scripts/karte-pruefen.mjs <id>                 Karte aus src/cards/<id>/ pruefen (statisch)
//   node scripts/karte-pruefen.mjs <id> --browser       zusaetzlich Durchspielen im Browser (390 px + Desktop, Screenshots)
//   node scripts/karte-pruefen.mjs --dir <ordner>       Kartenordner ausserhalb von src/cards pruefen (z. B. harness/beispiele)
//   node scripts/karte-pruefen.mjs --alle [--md]        alle Karten, Tabelle (Markdown mit --md), Sperrlisten-Treffer zuerst
//   --json                                              Ergebnis als JSON
//
// Regeln (Kennung = Spalte der Tabelle): kontrakt, texte, worte-anleitung, worte-knoepfe, aktion-aria, rechte, fremd,
// groesse, regeltest, determinismus, durchspiel. Nichts wird repariert; das Gate lehnt ab statt zu raten.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { generate, engineSource, metaOf, GenError } from "./gen.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const CARDS = path.join(SRC, "cards");
export const REGELN = ["kontrakt", "texte", "worte-anleitung", "worte-knoepfe", "aktion-aria", "rechte", "fremd", "groesse", "regeltest", "determinismus", "durchspiel"];
export const GRENZEN = Object.freeze({ anleitung: 8, knopf: 3, teil: 300000, kern: 4096 });
const LIZENZEN = /^(MIT|BSD(-[23]-Clause)?|Apache-2\.0|CC0(-1\.0)?|OFL(-1\.1)?|eigen)$/;
const DATEIEN_OK = /\.(js|json|webp|png|svg)$/;

// ---------------- Normalisierung und Sperrliste ----------------
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
/** Text -> Woerter in Kleinbuchstaben ohne Akzente (ae/oe/ue/ss), Leetspeak in gemischten Woertern aufgeloest. */
export function woerter(s) {
  const t = String(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/\p{M}/gu, "");
  return t.split(/[^a-z0-9@$]+/).filter(Boolean)
    .map((w) => (/[a-z]/.test(w) && /[0-9@$]/.test(w) ? w.replace(/[013457@$]/g, (c) => LEET[c]) : w.replace(/[@$]/g, "")))
    .filter(Boolean);
}
/** Levenshtein mit Abbruch, sobald die Grenze ueberschritten ist. */
export function lev(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let lo = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); lo = Math.min(lo, cur[j]); }
    if (lo > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
export function ladeSperrliste(file = path.join(ROOT, "harness/sperrliste.json")) {
  const j = JSON.parse(fs.readFileSync(file, "utf8")), erlaubt = new Set((j.erlaubt || []).map((w) => woerter(w).join("")));
  const liste = j.namen.map((e) => { const w = woerter(e.n); return { n: e.n, w, s: w.join(""), gemein: !!e.gemein }; });
  liste.erlaubt = erlaubt;
  return liste;
}
/** Treffer eines Textes gegen die Sperrliste: [{name, art: "TREFFER"|"FAST", wort}]. nurExakt: gemeine Woerter erlaubt. */
export function sperrTreffer(text, liste, { gemeinPruefen = true } = {}) {
  const ws = woerter(text), out = [];
  for (const e of liste) {
    if (e.gemein && !gemeinPruefen) continue;
    const k = e.w.length;
    let best = null;
    for (let n = Math.max(1, k - 1); n <= k + 1 && !best; n++) {
      for (let i = 0; i + n <= ws.length; i++) {
        const c = ws.slice(i, i + n).join("");
        if (c === e.s) { best = { name: e.n, art: "TREFFER", wort: ws.slice(i, i + n).join(" ") }; break; }
        if (e.gemein) continue;
        if (n === 1 && e.s.length >= 6 && c.length > e.s.length && c.includes(e.s)) { best = { name: e.n, art: "TREFFER", wort: c }; break; }
        if (e.s.length >= 5 && n <= k && !(liste.erlaubt && liste.erlaubt.has(c))) {
          const d = lev(c, e.s, 2);
          if (d <= (e.s.length >= 8 && n === 1 && k === 1 ? 2 : 1)) { best = best || { name: e.n, art: "FAST", wort: ws.slice(i, i + n).join(" ") }; }
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}

// ---------------- Hilfen ----------------
const isI18n = (o) => o && typeof o === "object" && !Array.isArray(o) && "de" in o && "en" in o;
/** Alle Strings eines Manifests mit Pfad (fuer Rechte und Texte). */
function strings(o, p = "", out = []) {
  if (typeof o === "string") out.push([p, o]);
  else if (Array.isArray(o)) o.forEach((x, i) => strings(x, p + "[" + i + "]", out));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "pattern" || k === "prompt") continue; strings(v, p ? p + "." + k : k, out); }
  return out;
}
function i18ns(o, p = "", out = []) {
  if (isI18n(o)) out.push([p, o]);
  if (Array.isArray(o)) o.forEach((x, i) => i18ns(x, p + "[" + i + "]", out));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) { if (k === "de" || k === "en") continue; i18ns(v, p ? p + "." + k : k, out); }
  return out;
}
/** Woerter eines Bildschirmtexts; Emoji und Satzzeichen zaehlen nicht. */
export function wortzahl(s) { return String(s).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; }
const ohneKommentare = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
function eigeneDateien(dir) {
  const out = [];
  for (const f of fs.readdirSync(dir, { recursive: true })) { const p = path.join(dir, String(f)); if (fs.statSync(p).isFile()) out.push(String(f).replace(/\\/g, "/")); }
  return out.sort();
}
const ergebnis = (regel, ok, info = "") => ({ regel, ok, info });

// ---------------- Regeln ----------------
function rKontrakt(dir, id) {
  // gen.js auf einer isolierten Kopie: src/.pruef-x/cards/<id> mit Verweisen engines/contract -> src (gleiche relativen
  // Importe ../../engines wie im Bestand), danach aufraeumen
  const tmp = fs.mkdtempSync(path.join(SRC, ".pruef-"));
  try {
    for (const d of ["engines", "contract"]) fs.symlinkSync(path.join(SRC, d), path.join(tmp, d), "dir");
    fs.cpSync(dir, path.join(tmp, "cards", id), { recursive: true });
    generate({ cardsDir: path.join(tmp, "cards") });
    return ergebnis("kontrakt", true, "Schema, Harness, Budgets (gen.js)");
  } catch (e) {
    return ergebnis("kontrakt", false, e instanceof GenError ? e.message.replace(/^gen: /, "") : String(e.message || e).split("\n")[0]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
function rTexte(man) {
  const bad = [];
  if (!isI18n(man.title)) bad.push("title fehlt");
  if (!isI18n(man.howto) && !isI18n(man.rule)) bad.push("howto oder rule fehlt");
  for (const [p, o] of i18ns(man)) {
    for (const l of ["de", "en"]) {
      const v = o[l];
      if (Array.isArray(v)) { if (!v.length || v.some((x) => !String(x).trim())) bad.push(p + "." + l + " leer"); }
      else if (v && typeof v === "object") { if (!Object.keys(v).length) bad.push(p + "." + l + " leer"); } // Wertetabelle (x-names)
      else if (typeof v !== "string" || !v.trim()) bad.push(p + "." + l + " leer");
    }
    if (Array.isArray(o.de) && Array.isArray(o.en) && o.de.length !== o.en.length) bad.push(p + ": de/en ungleich lang");
    if (o.de && o.en && typeof o.de === "object" && !Array.isArray(o.de) && Object.keys(o.de).sort().join() !== Object.keys(o.en || {}).sort().join()) bad.push(p + ": de/en ungleiche Schluessel");
  }
  return ergebnis("texte", !bad.length, bad.slice(0, 4).join("; ") + (bad.length > 4 ? " (+" + (bad.length - 4) + ")" : ""));
}
function rWorteAnleitung(man) {
  const bad = [];
  const pruef = (p, o) => { if (isI18n(o)) for (const l of ["de", "en"]) { const n = wortzahl(o[l]); if (n > GRENZEN.anleitung) bad.push(p + "." + l + " " + n + " Woerter"); } };
  pruef("howto", man.howto); pruef("rule", man.rule);
  (man.variants || []).forEach((v) => pruef("variants." + v.id + ".rule", v.rule));
  return ergebnis("worte-anleitung", !bad.length, bad.length ? bad.slice(0, 3).join("; ") + " (> " + GRENZEN.anleitung + ")" : "");
}
function knoepfe(man) {
  const out = [];
  (man.parts || []).forEach((p) => out.push(["parts." + p.id, p.label]));
  const c = man.rt && man.rt.controls;
  if (c) { (c.buttons || []).forEach((b) => out.push(["rt.buttons." + b.id, b.label])); if (c.screenKey) out.push(["rt.screenKey", c.screenKey.label]); }
  if (man.receive) { out.push(["receive.accept", man.receive.accept]); out.push(["receive.decline", man.receive.decline]); }
  (man.variants || []).forEach((v) => out.push(["variants." + v.id + ".chip", v.chip]));
  for (const [k, f] of Object.entries((man.params && man.params.properties) || {})) if (!f["x-hidden"]) out.push(["params." + k, f["x-label"]]);
  return out;
}
function rWorteKnoepfe(man) {
  const bad = [];
  for (const [p, o] of knoepfe(man)) if (o && typeof o === "object") for (const l of ["de", "en"]) { if (typeof o[l] !== "string") continue; const n = wortzahl(o[l]); if (n > GRENZEN.knopf) bad.push(p + "." + l + " " + n); }
  return ergebnis("worte-knoepfe", !bad.length, bad.length ? bad.slice(0, 3).join("; ") + " (> " + GRENZEN.knopf + ")" : "");
}
function rAktionAria(man) {
  // Statisch: jede Aktion, die das Manifest selbst erzeugt, hat eine vollstaendige Beschriftung de+en (Quelle des
  // aria-label). Das Symbol je Knopf prueft das Durchspielen am gerenderten Knopf (Regel durchspiel).
  const bad = [];
  for (const [p, o] of knoepfe(man)) if (o !== undefined && !(isI18n(o) && String(o.de).trim() && String(o.en).trim())) bad.push(p);
  const c = man.rt && man.rt.controls;
  if (c) for (const b of c.buttons || []) if (b.zone !== "none" && b.zone !== "any" && !b.label) bad.push("rt.buttons." + b.id + " ohne label");
  return ergebnis("aktion-aria", !bad.length, bad.slice(0, 4).join("; "));
}
function rRechte(dir, id, man, liste) {
  const hits = [];
  const add = (wo, text, gemein) => { for (const h of sperrTreffer(text, liste, { gemeinPruefen: gemein })) hits.push(h.art + " " + h.name + " (" + wo + ": " + h.wort + ")"); };
  add("id", id.replace(/-/g, " "), true);
  for (const [p, s] of strings(man)) add(p, s, p.startsWith("title"));
  for (const f of eigeneDateien(dir)) {
    if (!/\.(js|json)$/.test(f) || f === "manifest.json") continue;
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    // Quelltext: nur Zeichenketten (Bezeichner wie "startet" oder "mineDraft" sind kein Bildschirmtext)
    if (f.endsWith(".json")) add(f, src, false);
    else for (const m of ohneKommentare(src).matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) add(f, m[2], false);
  }
  const uniq = [...new Set(hits)];
  return ergebnis("rechte", !uniq.length, uniq.slice(0, 5).join("; ") + (uniq.length > 5 ? " (+" + (uniq.length - 5) + ")" : ""));
}
function rFremd(dir, man) {
  const bad = [], files = eigeneDateien(dir);
  const assets = new Map((man.assets || []).map((a) => [a.file, a]));
  const thumbs = new Set([man.thumb, ...(man.variants || []).map((v) => v.thumb)].filter(Boolean).map((t) => t.file));
  for (const f of files) {
    if (!DATEIEN_OK.test(f)) { bad.push("Dateityp " + f); continue; }
    if (/\.(js|json)$/.test(f)) {
      const src = fs.readFileSync(path.join(dir, f), "utf8"), code = f.endsWith(".js") ? ohneKommentare(src) : src;
      const url = code.match(/\b(https?:|wss?:)\/\/[^\s"'`)]+/);
      if (url) bad.push("URL in " + f + ": " + url[0].slice(0, 40));
      if (f.endsWith(".js")) for (const m of code.matchAll(/\b(?:import|export)\b[^"'`;]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/g)) {
        const spec = m[1] || m[2];
        if (!spec.startsWith(".")) bad.push("Abhaengigkeit " + spec + " in " + f);
      }
    } else if (!thumbs.has(f)) {
      const a = assets.get(f);
      if (!a) bad.push("Datei " + f + " weder Asset noch Thumbnail");
      else if (!a.license || !LIZENZEN.test(a.license)) bad.push("Asset " + f + " ohne kommerziell nutzbare Lizenz");
    }
  }
  for (const a of man.assets || []) if (a.file.startsWith("../") && (!a.license || !LIZENZEN.test(a.license))) bad.push("Engine-Asset " + a.file + " ohne Lizenzangabe");
  return ergebnis("fremd", !bad.length, bad.slice(0, 4).join("; ") + (bad.length > 4 ? " (+" + (bad.length - 4) + ")" : ""));
}
function rGroesse(dir, id, man) {
  try {
    const gen = engineSource(id, man, dir);
    const o = { bundle: true, write: false, minify: true, format: "esm", platform: "neutral", logLevel: "silent", absWorkingDir: ROOT, loader: { ".json": "json" } };
    if (gen !== null) o.stdin = { contents: gen, resolveDir: dir, sourcefile: "card.js", loader: "js" }; else o.entryPoints = [path.join(dir, "card.js")];
    const teil = esbuild.buildSync(o).outputFiles[0].contents.length;
    const kern = JSON.stringify(metaOf(man)).length;
    const ok = teil < GRENZEN.teil && kern <= GRENZEN.kern;
    return ergebnis("groesse", ok, "Teil " + Math.round(teil / 1024) + " KB (< " + GRENZEN.teil / 1000 + " KB), Kern +" + kern + " B (<= " + GRENZEN.kern + " B)");
  } catch (e) { return ergebnis("groesse", false, "Buendeln scheitert: " + String(e.message || e).split("\n")[0]); }
}
function rRegeltest(id) {
  const dir = path.join(ROOT, "test"), re = new RegExp("[\"'`]" + id.replace(/[-]/g, "\\-") + "[\"'`]");
  const hit = fs.readdirSync(dir).filter((f) => f.endsWith(".test.js")).find((f) => re.test(fs.readFileSync(path.join(dir, f), "utf8")));
  return ergebnis("regeltest", !!hit, hit ? "test/" + hit : "kein test/*.test.js nennt \"" + id + "\"");
}
const UNRUHE = /\bMath\s*\.\s*random\b|\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bperformance\s*\.\s*now\b|\bgetRandomValues\b|\brandomUUID\b/;
function rDeterminismus(dir) {
  const bad = [];
  for (const f of eigeneDateien(dir)) if (f.endsWith(".js")) { const m = ohneKommentare(fs.readFileSync(path.join(dir, f), "utf8")).match(UNRUHE); if (m) bad.push(f + ": " + m[0]); }
  return ergebnis("determinismus", !bad.length, bad.length ? bad.join("; ") + " (Zufall nur aus dem Seed: init({rng}))" : "kein Math.random/Date.now/new Date");
}

/** Alle statischen Regeln fuer einen Kartenordner. */
export function pruefeOrdner(dir, { liste = ladeSperrliste() } = {}) {
  dir = path.resolve(dir);
  const id = path.basename(dir), mf = path.join(dir, "manifest.json");
  if (!fs.existsSync(mf)) return { id, ergebnisse: [ergebnis("kontrakt", false, "manifest.json fehlt")] };
  let man;
  try { man = JSON.parse(fs.readFileSync(mf, "utf8")); } catch (e) { return { id, ergebnisse: [ergebnis("kontrakt", false, "manifest.json kein JSON")] }; }
  const run = (f) => { try { return f(); } catch (e) { return ergebnis("?", false, String(e.message || e)); } };
  return {
    id,
    ergebnisse: [
      run(() => rKontrakt(dir, id)), run(() => rTexte(man)), run(() => rWorteAnleitung(man)), run(() => rWorteKnoepfe(man)),
      run(() => rAktionAria(man)), run(() => rRechte(dir, id, man, liste)), run(() => rFremd(dir, man)), run(() => rGroesse(dir, id, man)),
      run(() => rRegeltest(id)), run(() => rDeterminismus(dir))
    ]
  };
}

function druck(r) {
  const fails = r.ergebnisse.filter((e) => e.ok === false).length;
  console.log("Karte " + r.id + ": " + (fails ? "FAIL (" + fails + " Regel" + (fails > 1 ? "n" : "") + ")" : "PASS"));
  for (const e of r.ergebnisse) console.log("  " + (e.ok === true ? "PASS" : e.ok === false ? "FAIL" : "SKIP") + "  " + e.regel.padEnd(16) + (e.info ? " " + e.info : ""));
}
function tabelle(alle, md) {
  // Sperrlisten-Treffer zuerst (Rechte-Durchsicht), dann nach Zahl der Verstoesse
  const fehl = (r) => r.ergebnisse.filter((e) => e.ok === false).length, rechte = (r) => r.ergebnisse.some((e) => e.regel === "rechte" && e.ok === false);
  const sorted = alle.slice().sort((a, b) => Number(rechte(b)) - Number(rechte(a)) || fehl(b) - fehl(a) || a.id.localeCompare(b.id));
  const cols = REGELN.filter((r) => r !== "durchspiel");
  const zelle = (r, c) => { const e = r.ergebnisse.find((x) => x.regel === c); return !e ? "–" : e.ok ? "ok" : "**FAIL**"; };
  if (md) {
    console.log("| Karte | " + cols.join(" | ") + " |");
    console.log("|" + "---|".repeat(cols.length + 1));
    for (const r of sorted) console.log("| " + r.id + " | " + cols.map((c) => zelle(r, c)).join(" | ") + " |");
    const tr = sorted.filter(rechte);
    if (tr.length) { console.log("\nSperrlisten-Treffer (zuerst pruefen):\n"); for (const r of tr) console.log("- " + r.id + ": " + r.ergebnisse.find((e) => e.regel === "rechte").info); }
    console.log("\nSumme je Regel (FAIL): " + cols.map((c) => c + " " + sorted.filter((r) => zelle(r, c) !== "ok").length).join(", ") + " von " + sorted.length + " Karten");
  } else for (const r of sorted) druck(r);
}

async function main(argv) {
  const a = argv.slice(2), flag = (f) => a.includes(f), val = (f) => (a.indexOf(f) >= 0 ? a[a.indexOf(f) + 1] : null);
  const liste = ladeSperrliste();
  if (flag("--alle")) {
    const ids = fs.readdirSync(CARDS).filter((d) => fs.existsSync(path.join(CARDS, d, "manifest.json"))).sort();
    const alle = ids.map((id) => pruefeOrdner(path.join(CARDS, id), { liste }));
    if (flag("--json")) console.log(JSON.stringify(alle, null, 1)); else tabelle(alle, flag("--md"));
    return alle.some((r) => r.ergebnisse.some((e) => e.ok === false)) ? 1 : 0;
  }
  const dir = val("--dir") ? path.resolve(val("--dir")) : a[0] && !a[0].startsWith("--") ? path.join(CARDS, a[0]) : null;
  if (!dir) { console.error("Aufruf: node scripts/karte-pruefen.mjs <id> [--browser] | --dir <ordner> | --alle [--md]"); return 2; }
  if (!fs.existsSync(dir)) { console.error("Kartenordner fehlt: " + dir); return 2; }
  const r = pruefeOrdner(dir, { liste });
  if (flag("--browser")) {
    if (path.dirname(dir) !== CARDS) r.ergebnisse.push(ergebnis("durchspiel", false, "nur fuer Karten unter src/cards"));
    else { const { durchspiel } = await import("../harness/durchspiel.mjs"); r.ergebnisse.push(await durchspiel(r.id, { build: !flag("--kein-build") })); }
  } else r.ergebnisse.push(ergebnis("durchspiel", null, "ohne --browser nicht gelaufen"));
  if (flag("--json")) console.log(JSON.stringify(r, null, 1)); else druck(r);
  return r.ergebnisse.some((e) => e.ok === false) ? 1 : 0;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv).then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
