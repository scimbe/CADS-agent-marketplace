// Build-, Budget- und Datenschutzpruefungen gegen den neuen Build (02-spec/09-plattform.md, neu geschrieben).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { build, PLAY_PARENTS, SPIEL_ORIGIN } from "../scripts/build.js";
import { generate } from "../scripts/gen.js";
import { findLegacyRefs } from "../scripts/legacy-check.js";
import os from "node:os";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src"), DIST = path.join(ROOT, "dist");
function files(dir, re) { const out = []; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (!["node_modules", "dist"].includes(e.name)) out.push(...files(p, re)); } else if (re.test(e.name)) out.push(p); } return out; }
const rel = (p) => path.relative(ROOT, p);

let report;
test.before(async () => { report = await build(); });

// Budgets (ADR 0001 Nachtrag 2): Karten und Thumbnails sind nachladbare Teile. Kern <= 800 KiB mit allen Karten (angehoben am 2026-11-29, Guss-Release; Folgeaufgabe: Karten-META aus dem Kern nachladen),
// je Kartenteil < 300 KB, je Thumbnail-Teil < 96 KB, erste Karte (Kern + groesster Kartenteil) < 1 MiB.
test("Budgets: Kern <= 800 KiB, je Kartenteil < 300 KB, je Thumbnail-Teil < 96 KB, Kern + groesster Kartenteil < 1 MiB", () => {
  const html = fs.statSync(path.join(DIST, "index.html")).size;
  assert.ok(html <= 819200, "Kern " + html);
  let maxCard = 0;
  for (const [f, n] of Object.entries(report.parts)) {
    if (f.startsWith("parts/thumbs-")) assert.ok(n < 98304, f + " " + n);
    else assert.ok(n < 300000, f + " " + n);
    if (f.startsWith("parts/card-")) maxCard = Math.max(maxCard, n);
  }
  assert.ok(html + maxCard < 1048576, "erste Karte " + (html + maxCard));
  const meta = JSON.parse(fs.readFileSync(path.join(DIST, "build.json"), "utf8"));
  assert.ok(Object.keys(meta.cards).length >= 2, "jede Karte ist ein Teil");
  for (const p of Object.values(meta.cards)) { assert.match(p.file, /^parts\/card-[a-z0-9-]+\.[0-9a-f]{12}\.js$/); assert.match(p.sri, /^sha384-/); assert.ok(fs.existsSync(path.join(DIST, p.file))); }
  console.log("# budget: Kern " + html + " B, groesster Kartenteil " + maxCard + " B, Teile " + Object.keys(report.parts).length);
});

test("Kern ist offline: keine externen Ressourcen im HTML ausser CSP-Hosts", () => {
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  assert.ok(!/<(script|link|img|iframe)[^>]+(src|href)=["']?https?:/i.test(html), "externe Ressource im Kern");
  assert.ok(!/@import|url\(https?:/i.test(html));
});

test("CSP: strikt, ohne unsafe-inline/unsafe-eval; Hashes passen zu Skript und Stil", () => {
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /default-src 'none'/);
  assert.ok(!/'unsafe-inline'/.test(csp) && !/'unsafe-eval'/.test(csp), csp);
  assert.match(csp, /base-uri 'none'/); assert.match(csp, /form-action 'none'/); assert.match(csp, /object-src 'none'/);
  const js = /<script>([\s\S]*)<\/script>/.exec(html)[1], css = /<style>([\s\S]*?)<\/style>/.exec(html)[1];
  const h = (s) => crypto.createHash("sha256").update(s).digest("base64");
  assert.ok(csp.includes("'sha256-" + h(js) + "'"), "Skript-Hash");
  assert.ok(csp.includes("'sha256-" + h(css) + "'"), "Stil-Hash");
  assert.equal((html.match(/<script/g) || []).length, 1, "genau ein Inline-Skript");
  assert.ok(!/ style="/.test(html) && !/ on[a-z]+="/.test(html), "keine Inline-Attribute");
});

const DANGEROUS = /\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\b|[^.\w]Function\s*\(|setTimeout\s*\(\s*["'`]/;
test("Realm-Trennung (Review M4): App nur zum eigenen Server und ohne Fremdskript; Live nur im abgeschotteten Rahmen mit eigener CSP", () => {
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8");
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  // P1 Konto: die eigene Herkunft (/api/duell, /auth/me); dazu genau der Spiel-Ursprung der Freien Karte 2 ("Probe spielen" holt
  // dort das gepruefte Modul, ohne Cookies, Hash gegen den Server-Stand) – kein weiterer Host, kein Schema, kein Wildcard
  assert.equal(/connect-src ([^;]+)/.exec(csp)[1].trim(), "'self' " + SPIEL_ORIGIN);
  for (const d of ["img-src data:", "font-src data:", "default-src 'none'"]) assert.ok(csp.includes(d), d);
  // Push "Karte fertig": genau der eigene Service Worker, sonst keine weiteren Quellen
  assert.equal(/worker-src ([^;]+)/.exec(csp)[1].trim(), "'self'");
  assert.ok(!/manifest-src|media-src/.test(csp), "keine weiteren Quellen: " + csp);
  const sw = fs.readFileSync(path.join(DIST, "mdi-push-sw.js"), "utf8");
  assert.ok(!/addEventListener\("fetch"|caches\.|importScripts/.test(sw), "Service Worker nur fuer Push: kein fetch-Handler, kein Cache");
  assert.match(csp, /frame-src 'self' https:\/\/webconference\.bunsenbrenner\.org\/play-frame\.html https:\/\/spiel-f29c55da\.bunsenbrenner\.org\/frame\.html(;|$)/, "nur genau der Live-Rahmen der Webkonferenz und der Spielrahmen");
  assert.ok(!/https?:|'self'/.test(/script-src ([^;]+)/.exec(csp)[1]), "script-src nur Hash: " + csp);
  const frames = fs.readdirSync(path.join(DIST, "parts")).filter((f) => /^live-frame\./.test(f));
  assert.equal(frames.length, 1);
  const fr = fs.readFileSync(path.join(DIST, "parts", frames[0]), "utf8");
  const fcsp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(fr)[1];
  assert.match(fcsp, /default-src 'none'/);
  assert.match(fcsp, /script-src 'sha256-[^']+' https:\/\/webconference\.bunsenbrenner\.org\/pkg\/ 'wasm-unsafe-eval'/);
  const host = fs.readFileSync(path.join(SRC, "broker/live-host.js"), "utf8");
  // allow-same-origin nur fuer den Rahmen vom FREMDEN Ursprung der Webkonferenz (eigener Ursprung, nicht der der App)
  assert.equal((host.replace(/\/\/.*$/gm, "").match(/allow-same-origin/g) || []).length, 1, "nur im Code-Zweig fuer den fremden Ursprung");
  assert.match(host, /if \(REMOTE && protocol === "https:"\) return \{ src: REMOTE\.src, origin: REMOTE\.origin, sandbox: "allow-scripts allow-same-origin" \}/);
  assert.match(host, /e\.source !== f\.contentWindow \|\| e\.origin !== cfg\.origin/, "Absender UND Ursprung geprueft");
  // Rahmen fuer die Webkonferenz: gleicher Ursprung wie /api/play, Eltern nur laut Allowlist
  const remote = fs.readFileSync(path.join(DIST, "remote/play-frame.html"), "utf8");
  const rcsp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(remote)[1];
  assert.match(rcsp, /connect-src 'self'(;|$)/); assert.match(rcsp, /script-src 'sha256-[^']+' 'self' 'wasm-unsafe-eval'/);
  const hd = JSON.parse(fs.readFileSync(path.join(DIST, "remote/play-frame.headers.json"), "utf8"));
  assert.equal(hd["Content-Security-Policy"], "frame-ancestors " + PLAY_PARENTS.join(" ") + "; base-uri 'none'");
  assert.ok(!/frame-ancestors[^;]*(\*|'self'|null)/.test(hd["Content-Security-Policy"]), "keine offene Einbettung");
  assert.ok(remote.includes(JSON.stringify(PLAY_PARENTS)), "Eltern-Allowlist im Rahmen");
  const js = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  assert.ok(!/ct_agent_wasm/.test(js), "App-Realm laedt das Webkonferenz-Modul nicht");
});

test("Kein innerHTML/eval/new Function – in Quellen und im Build", () => {
  for (const f of files(SRC, /\.js$/)) assert.ok(!DANGEROUS.test(fs.readFileSync(f, "utf8")), rel(f));
  for (const f of files(DIST, /\.(js|html)$/)) { const m = DANGEROUS.exec(fs.readFileSync(f, "utf8")); assert.equal(m, null, rel(f) + ": " + (m && m[0])); }
});

const NET = /\bfetch\s*\(|new\s+WebSocket\b|\bRTCPeerConnection\b|XMLHttpRequest|sendBeacon|\bEventSource\b|new\s+(Shared)?Worker\b|\bimport\s*\(|createElement\(\s*["']script|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/;
test("Netz und Geraetespeicher nur im Broker (src/broker/*)", () => {
  for (const f of files(SRC, /\.js$/)) {
    if (rel(f).startsWith(path.join("src", "broker"))) continue;
    const m = NET.exec(fs.readFileSync(f, "utf8"));
    assert.equal(m, null, rel(f) + ": " + (m && m[0]));
  }
});

test("Server-Aufrufe nur ueber EIN API-Modul (src/broker/api.js); kein fetch sonst, auch nicht im Broker", () => {
  const hits = files(SRC, /\.js$/).filter((f) => /\bfetch\s*\(/.test(fs.readFileSync(f, "utf8"))).map(rel).sort();
  // live.js spricht im abgeschotteten Rahmen mit /api/play der Webkonferenz (nicht mit diesem Server);
  // parts.js laedt nur die eigenen statischen Teile (Dateinamen aus dem Build, ohne Cookies), keine Server-Aufrufe
  // spiel-modul.js laedt fuer "Probe spielen" nur ein Modul vom Spiel-Ursprung (ohne Cookies, Hash geprueft), keine Server-Aufrufe
  assert.deepEqual(hits, [path.join("src", "broker", "api.js"), path.join("src", "broker", "live.js"), path.join("src", "broker", "parts.js"), path.join("src", "broker", "spiel-modul.js")].sort());
  const sm = fs.readFileSync(path.join(SRC, "broker/spiel-modul.js"), "utf8");
  assert.match(sm, /o\.win\.fetch\(u\.href, \{ mode: "cors", credentials: "omit"/);
  assert.match(sm, /if \(u\.origin !== origin \|\| u\.pathname !== "\/m\/" \+ sha256 \+ "\.js"\) return \{ how: "ursprung" \}/);
  const parts = fs.readFileSync(path.join(SRC, "broker/parts.js"), "utf8");
  assert.match(parts, /win\.fetch\(file, \{ cache: "no-cache", credentials: "omit" \}\)/, "Teile ohne Cookies, nur Dateinamen aus dem Build");
  const api = fs.readFileSync(path.join(SRC, "broker/api.js"), "utf8");
  assert.ok(!/https?:\/\//.test(api.replace(/\/\/.*$/gm, "")), "API nur relativ (gleiche Herkunft)");
  assert.match(api, /credentials: "same-origin"/);
  const html = fs.readFileSync(path.join(DIST, "index.html"), "utf8"), js = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  for (const p of ["/api/duell", "/auth/me", "/auth/login"]) assert.ok(js.includes(p), p + " im Kern");
});

test("Genau EIN WebSocket und EINE RTCPeerConnection je Live-Rahmen, keiner im Kern; keine stun:/turn:-Literale", () => {
  const all = files(DIST, /\.(js|html)$/).map((f) => [rel(f), fs.readFileSync(f, "utf8")]);
  const frames = all.filter(([f]) => /parts[\\/]live-frame\.[0-9a-f]+\.html$|remote[\\/]play-frame\.html$/.test(f));
  assert.equal(frames.length, 2, "lokaler Rueckfall + Rahmen fuer die Webkonferenz");
  for (const [f, s] of frames) { assert.equal((s.match(/new WebSocket\(/g) || []).length, 1, f); assert.equal((s.match(/new RTCPeerConnection\(/g) || []).length, 1, f); }
  for (const [f, s] of all) if (!frames.some(([g]) => g === f)) assert.ok(!/new (WebSocket|RTCPeerConnection)\(/.test(s), f + " (Kern ohne Netz)");
  for (const [f, s] of all) assert.ok(!/["'`](stun|turns?):/.test(s), f);
  const src = files(path.join(SRC), /\.js$/).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  assert.equal((src.match(/new WebSocket\(/g) || []).length, 1);
  assert.equal((src.match(/new RTCPeerConnection\(/g) || []).length, 1);
});

test("Keine Spielzustands-Zufaelle und keine globalen Singletons (A1)", () => {
  for (const f of files(SRC, /\.js$/)) {
    const s = fs.readFileSync(f, "utf8");
    assert.ok(!/Math\.random/.test(s), rel(f) + ": Math.random");
    assert.ok(!/\b(window|globalThis|self)\.[A-Za-z_$][\w$]*\s*=(?!=)/.test(s), rel(f) + ": globale Zuweisung");
  }
});

test("Kein Zustand in CSS (A2): keine :has()-Regeln, kein Ausblenden per Stil", () => {
  const css = fs.readFileSync(path.join(SRC, "ui/tokens.css"), "utf8");
  assert.ok(!/:has\(/.test(css));
  assert.ok(!/display\s*:\s*none|visibility\s*:\s*hidden/.test(css));
});

test("Keine Vermischung: kein Token des Altbaums im neuen Baum und im Workflow (CI no-legacy-refs)", () => {
  assert.deepEqual(findLegacyRefs(ROOT, path.join(ROOT, "../../.github/workflows/mdi.yml")), []);
});

test("Sperre erkennt alle Umgehungen aus dem Review (relativ, nackt, mehrzeilig, Template, readFileSync, Shell)", () => {
  const T = "duell" + "-web";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mdi-legacy-"));
  const samples = {
    "src/a.js": 'import "../../../' + T + '/src/engine.js";',
    "src/b.js": 'import x from\n  "../../../' + T + '/src/engine.js";',
    "src/c.js": 'import fs from "fs"; fs.readFileSync(new URL("../../' + T + '/src/turns.js", import.meta.url));',
    "src/d.js": 'export * from "../../' + T + '/src/x.js";',
    "src/e.js": "const m = await import(`../../" + T + "/${n}.js`);",
    "scripts/sync.sh": "cp ../" + T + "/src/turns.js src/",
    "test/fixtures/x.json": JSON.stringify({ herkunft: "Altbaum " + T, wert: "../" + T + "/a" })
  };
  try {
    for (const [f, s] of Object.entries(samples)) { fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true }); fs.writeFileSync(path.join(tmp, f), s); }
    const hits = findLegacyRefs(tmp).map((h) => path.relative(tmp, h).replace(/\\/g, "/").replace(/:\d+$/, ""));
    assert.deepEqual([...new Set(hits)].sort(), Object.keys(samples).sort(), "jede Umgehung wird gefunden, Herkunft allein nicht");
    // Gegenprobe: die alte Regel (Pfadmuster) haette diese Faelle verfehlt
    const old = new RegExp(["apps/" + T, T + "/dist", "copy-duell\\.sh", "vendor/" + T].join("|"));
    assert.ok(Object.values(samples).filter((s) => old.test(s)).length === 0, "alte Regel war blind");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("Kopierte Fixtures tragen einen Herkunftsvermerk", () => {
  // Testkarten (test/fixtures/cards/*) sind eigene Vertragsbeispiele, keine kopierten Erwartungen
  for (const f of files(path.join(ROOT, "test/fixtures"), /\.json$/).filter((f) => !/[\\/]fixtures[\\/]cards[\\/]/.test(f))) assert.ok(typeof JSON.parse(fs.readFileSync(f, "utf8")).herkunft === "string", rel(f));
});

test("Erzeugte Dateien (Validatoren, Code-Hashes) sind aktuell", () => {
  const g = generate();
  for (const [f, s] of Object.entries(g)) assert.equal(fs.readFileSync(path.join(SRC, f), "utf8"), s, "src/" + f + " veraltet: node scripts/gen.js");
});

test("Abhaengigkeiten gepinnt, nur FOSS-Lizenzen", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(!pkg.dependencies, "keine Laufzeit-Abhaengigkeiten");
  for (const [n, v] of Object.entries(pkg.devDependencies)) {
    assert.match(v, /^\d+\.\d+\.\d+$/, n + " nicht gepinnt");
    const lic = JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", n, "package.json"), "utf8")).license;
    assert.ok(["MIT", "Apache-2.0", "MPL-2.0", "OFL-1.1", "BSD-2-Clause", "BSD-3-Clause", "ISC"].includes(lic), n + " " + lic);
  }
});

// Security-Review L1: fast-uri (ueber ajv) hat offene High-Meldungen ohne behobene Version (3.x bis 3.1.2, 4.0.0 und 2.x
// betroffen). Ajv laeuft nur zur Build-Zeit ueber eigene Schemata; dieser Test haelt fest, dass weder ajv-Laufzeit-URI-Code
// noch fast-uri im ausgelieferten Kern oder in einem Teil landet, und die erzeugten Validatoren nichts davon importieren.
test("Kein fast-uri/ajv-URI-Code im Auslieferungsstand und in den Validatoren (L1)", () => {
  const SIG = /fast-uri|removeDotSegments|reescapeHostDelimiters|normalizeIPv6|ajv\/dist\/runtime\/uri/;
  const out = [path.join(DIST, "index.html"), ...files(path.join(DIST, "parts"), /\.js$/)];
  for (const f of out) assert.doesNotMatch(fs.readFileSync(f, "utf8"), SIG, path.relative(ROOT, f));
  for (const f of files(path.join(SRC, "gen"), /\.js$/)) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /from\s+["'](ajv|fast-uri)/, path.relative(ROOT, f));
});

// Vertrag mit dem Wrapper (CADS-DEMO-wrapper#138, Staging L3): er liefert unter /duell/parts/ nur Namen aus, die
// dist/build.json listet (report.parts mit "parts/…"-Schluesseln, parts.live.file) und die seinen Mustern folgen.
test("build.json listet jeden Teil unter parts/ nach dem Wrapper-Muster (Vertrag mit W)", () => {
  const bj = JSON.parse(fs.readFileSync(path.join(DIST, "build.json"), "utf8"));
  const listed = new Set(Object.keys(bj.report.parts).filter((k) => k.startsWith("parts/")).map((k) => k.slice(6)));
  const W = [/^card-[a-z0-9-]{1,40}\.[0-9a-f]{12}\.js$/, /^thumbs-[0-9]{1,4}\.[0-9a-f]{12}\.js$/, /^live-frame\.[0-9a-f]{10}\.html$/, /^feat-[a-z0-9-]{1,40}\.[0-9a-f]{12}\.js$/];
  for (const f of fs.readdirSync(path.join(DIST, "parts"))) {
    assert.ok(listed.has(f), "nicht in build.json: " + f);
    assert.ok(W.some((re) => re.test(f)), "passt zu keinem Wrapper-Muster: " + f);
  }
  assert.equal(bj.parts.live.file, "parts/" + [...listed].find((f) => f.startsWith("live-frame.")));
});
