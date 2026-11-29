// Kartenformat "nur Design + Spielprinzip + Regeln": manifest.engine ersetzt das kopierte card.js (scripts/gen.js ENGINES).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generate, engineSource, ENGINES, GEN_CARD_HEAD, GenError } from "../scripts/gen.js";
import { ORDER, cardOf } from "../src/cards/index.js";
import { rng } from "../src/contract/sdk.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CARDS = path.join(ROOT, "src/cards");
const readMan = (id) => JSON.parse(fs.readFileSync(path.join(CARDS, id, "manifest.json"), "utf8"));
const ENGINE_CARDS = ORDER.filter((id) => readMan(id).engine);

function tmpDir(files) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "mdi-engine-"));
  for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(base, f), s);
  return base;
}
const man = (engine) => ({ id: "aa", engine });

test("engine: mindestens drei zug-z2-Karten und die Poster-Karten kommen ohne eigenes card.js aus", () => {
  const z2 = ENGINE_CARDS.filter((id) => readMan(id).engine.startsWith("zug-z2:"));
  assert.ok(z2.length >= 3, "zug-z2-Karten mit engine: " + z2.join(", "));
  for (const id of ENGINE_CARDS) {
    const src = fs.readFileSync(path.join(CARDS, id, "card.js"), "utf8");
    assert.ok(src.startsWith(GEN_CARD_HEAD), id + ": card.js ist erzeugt");
    assert.equal(src, engineSource(id, readMan(id), path.join(CARDS, id)), id + ": card.js aktuell");
    assert.equal(generate()["cards/" + id + "/card.js"], src, id + ": generate() liefert das card.js");
  }
});

test("engine: erzeugte Karten laufen (init, observe, view in de und en)", () => {
  for (const id of ENGINE_CARDS) {
    const c = cardOf(id), m = c.manifest, params = {};
    for (const [k, p] of Object.entries(m.params.properties || {})) params[k] = p.default;
    if (m.mode === "realtime") {
      // Echtzeit: init/step/view, Varianten aendern nur Design und Regeln (jede Variante laeuft 600 Ticks)
      for (const v of [null, ...(m.variants || [])]) {
        let st = c.init({ params: { ...params, ...(v ? v.params : {}) }, seed: "engine|" + id, players: ["human"] });
        for (let t = 0; t < 600; t++) st = c.step(st, [{ b: (t >> 4) & 7 }], t).state;
        for (const lang of ["de", "en"]) { const n = c.view(st, { lang, seat: 0 }); assert.equal(n.t, "canvas", id); assert.ok(n.layers[0].ops.length > 0, id); }
        assert.match(c.hash(st), /\S/);
        assert.equal(typeof c.status(st).over, "boolean");
      }
      continue;
    }
    const st = c.init({ params, rng: rng("engine|" + id), players: m.players.max });
    for (const lang of ["de", "en"]) {
      const v = c.view(c.observe(st, 0), 0, { lang, nick: "", draft: {} });
      assert.ok(v && typeof v.t === "string", id + " " + lang);
    }
  }
});

test("engine spiel: Zeiger steuert fein (Ziel wird mit begrenztem Tempo erreicht, ohne Sprung)", () => {
  for (const id of ["spiel-steinwand", "spiel-spurwechsel"]) {
    const c = cardOf(id), padOf = (st) => { const s = st.snap.s, o = s.pad || s.car; return o.x + o.w / 2; };
    let st = c.init({ params: {}, seed: "z", players: ["human"] });
    const start = padOf(st), tx = start + 100, xs = [];
    for (let t = 0; t < 40; t++) { st = c.step(st, [{ b: 0, p: [[1, tx, 600, 1]] }], t).state; xs.push(padOf(st)); }
    assert.ok(Math.abs(xs[xs.length - 1] - tx) < 1, id + ": Ziel erreicht");
    for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1]) <= 14, id + ": kein Sprung");
    const before = padOf(st);
    st = c.step(st, [{ b: 0, p: [[1, 0, 600, 4]] }], 41).state; // losgelassen: kein Ziel mehr
    assert.equal(padOf(st), before, id + ": losgelassen bleibt stehen");
  }
  const r = cardOf("spiel-raupe");
  let st = r.init({ params: {}, seed: "z", players: ["human"] });
  for (let t = 0; t < 30; t++) st = r.step(st, [{ b: 0, p: [[1, 120, 100, 1]] }], t).state;
  assert.deepEqual(st.snap.s.dir, { x: 0, y: -1 }, "Raupe lenkt zum Finger nach oben");
});

test("engine spiel: gleicher Seed und gleiche Eingaben ergeben denselben Ablauf", () => {
  for (const id of ENGINE_CARDS.filter((x) => readMan(x).engine.startsWith("spiel:"))) {
    const c = cardOf(id), run = () => { let st = c.init({ params: {}, seed: "s1", players: ["human"] }); for (let t = 0; t < 900; t++) st = c.step(st, [{ b: (t * 7) % 5 }], t).state; return c.hash(st); };
    assert.equal(run(), run(), id);
  }
});

test("engine: lehnt unbekannte Engine, fehlendes Spiel und fehlende Regeldatei ab (kein stiller Rueckfall)", () => {
  const dir = tmpDir({});
  try {
    assert.throws(() => engineSource("aa", man("gibtsnicht:x1"), dir), (e) => e instanceof GenError && /unbekannt/.test(e.message));
    assert.throws(() => engineSource("aa", man("arcade"), dir), (e) => e instanceof GenError && /Spiel fehlt/.test(e.message));
    assert.throws(() => engineSource("aa", man("poster:meme"), dir), (e) => e instanceof GenError && /Spiel fehlt/.test(e.message));
    assert.throws(() => engineSource("aa", man("zug-z2:lob"), dir), (e) => e instanceof GenError && /braucht game\.js/.test(e.message));
    assert.equal(engineSource("aa", { id: "aa" }, dir), null, "ohne engine kein Erzeugnis");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("engine: handgeschriebenes card.js hat Vorrang, ein erzeugtes wird neu erzeugt", () => {
  const hand = tmpDir({ "card.js": "export default {};\n", "game.js": "export default {};\n" });
  const old = tmpDir({ "card.js": GEN_CARD_HEAD + "// alt\n", "game.js": "export default {};\n" });
  try {
    assert.equal(engineSource("aa", man("zug-z2:lob"), hand), null);
    const src = engineSource("aa", man("zug-z2:lob"), old);
    assert.ok(src.startsWith(GEN_CARD_HEAD) && src.includes('games: { "lob": game }'));
  } finally { for (const d of [hand, old]) fs.rmSync(d, { recursive: true, force: true }); }
});

test("engine: jede Engine der Tabelle erzeugt ein Modul mit export default", () => {
  const dir = tmpDir({ "game.js": "export default {};\n" });
  try {
    for (const [name, e] of Object.entries(ENGINES)) {
      const game = name === "poster" ? "photo" : "abc";
      assert.match(engineSource("aa", man(name + ":" + game), dir), /export default/);
      assert.ok(e.game.test(game));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
