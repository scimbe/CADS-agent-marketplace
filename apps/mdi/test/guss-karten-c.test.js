// Guss-Karten C: Kinderkarten ohne Lesen, Live-Zugkarten mit 2-4 Sitzen, Strategiekarten mit Regel-Parametern und
// Varianten. Alle nur Manifest (engine zug-z2) + game.js. Je Karte: Register, Familie, Partie bis zum Ende, Ergebnis
// de/en, angebotene Modi; je game.js die Regeln.
import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../src/contract/sdk.js";
import { defaults } from "../src/contract/fields.js";
import { deriveModes, playOf } from "../src/contract/modes.js";
import { VARIANTS, cardOf } from "../src/cards/index.js";
import { extras } from "../src/ui/home/families.js";
import { HAND, score as kidScore } from "../src/engines/zug-z2/kind.js";
import { round as dazu, PAIRS } from "../src/cards/raum-dazu/game.js";
import { round as gross, SIZES } from "../src/cards/raum-groesser/game.js";
import { round as farbe, THINGS as FARB_DINGE, COLORS } from "../src/cards/raum-farben/game.js";
import { round as zahl, tile } from "../src/cards/raum-zaehlen/game.js";
import schwarm, { tally as swTally, median, FACTS } from "../src/cards/zug-schwarm/game.js";
import gleich, { tally as glTally } from "../src/cards/zug-gleich/game.js";
import kette, { story, choices } from "../src/cards/zug-kette/game.js";
import { roundScore, total, hills, docOf as huDoc } from "../src/cards/zug-huegel/game.js";
import { pay, score as veScore, docOf as veDoc } from "../src/cards/zug-vertrauen/game.js";

const KIDS = ["raum-dazu", "raum-groesser", "raum-farben", "raum-zaehlen"];
const LIVE = { "zug-schwarm": 3, "zug-gleich": 4, "zug-kette": 2 };
const DEEP = ["zug-huegel", "zug-vertrauen"];
const ALL = [...KIDS, ...Object.keys(LIVE), ...DEEP];
const docs = Array.from({ length: 40 }, (_, i) => ({ seed: (i * 2654435761) >>> 0 }));

async function load(id) { return (await import(`../src/cards/${id}/card.js`)).default; }
function play(card, params, seed, pickLast = true) {
  let st = card.init({ rng: rng("guss-c|" + seed), params, players: card.manifest.players.max });
  const views = [];
  for (let k = 0; k < 80 && !card.status(st).over; k++) {
    const s = card.status(st), mv = card.moves(card.observe(st, s.turn), s.turn);
    assert.ok(mv.length, "kein Zug");
    for (const lang of ["de", "en"]) views.push(card.view(card.observe(st, s.turn), s.turn, { lang }));
    const r = card.step(st, pickLast ? mv[mv.length - 1] : mv[k % mv.length], rng("s" + k));
    st = r.state || r;
  }
  assert.equal(card.status(st).over, true, "Partie endet");
  return { st, views };
}

for (const id of ALL) {
  test(`${id}: Register, Familie, Manifest-Engine, Partie bis zum Ende, Ergebnis de/en`, async () => {
    assert.ok(cardOf(id), "im Register");
    const card = await load(id);
    assert.match(card.manifest.engine, /^zug-z2:/);
    const ex = extras().find((x) => x.id === id);
    assert.ok(ex && ex.fam && ex.fam.id === card.manifest.family, "Familie aus dem Manifest");
    for (const pickLast of [true, false]) {
      const { st, views } = play(card, defaults(card.manifest.params), id, pickLast);
      for (const v of views) assert.ok(v.head && v.children.length >= 1, "Kopf und Inhalt");
      for (const lang of ["de", "en"]) {
        const r = card.result(st.pub, lang);
        assert.ok(r.h.length > 0 && r.lines.length > 0 && r.lines.every((l) => typeof l === "string" && l.length > 0), lang);
      }
    }
    for (const k of ["title", "teaser", "howto"]) assert.ok(card.manifest[k].de.split(/\s+/).length <= 12 && card.manifest[k].en, k + " kurz");
  });
}

test("Kinderkarten: allein auf einem Geraet, Runde 1 vorgemacht, nur Bilder zur Wahl, Antwort eindeutig", async () => {
  for (const id of KIDS) {
    const card = await load(id);
    assert.deepEqual(deriveModes(card), ["alone"]);
    const st = card.init({ rng: rng("kid" + id), params: defaults(card.manifest.params), players: 1 });
    const v = card.view(card.observe(st, 0), 0, { lang: "de" }), choice = v.children.at(-1).children.at(-1);
    assert.equal(choice.t, "choice"); assert.equal(choice.pics, true, "Bildkacheln");
    assert.ok(!JSON.stringify(v).includes("fängst"), "kein Lesetext vor dem Spiel");
    assert.equal(choice.options.filter((o) => o.label.startsWith(HAND)).length, 1, id + ": genau ein Finger in Runde 1");
    for (const o of choice.options) assert.doesNotMatch(o.label, /[A-Za-zÄÖÜäöüß]/, id + ": keine Wörter");
  }
  const rounds = { "raum-dazu": dazu, "raum-groesser": gross, "raum-farben": farbe, "raum-zaehlen": zahl };
  for (const [id, round] of Object.entries(rounds)) for (const doc of docs) for (let i = 0; i < 5; i++) {
    const r = round(doc, i);
    assert.ok(r.right >= 0 && r.right < r.opts.length, id);
    assert.equal(new Set(r.opts).size, r.opts.length, id + ": Kacheln verschieden");
  }
  for (const doc of docs) {
    const shown = [0, 1, 2, 3, 4].map((i) => dazu(doc, i).sum);
    assert.equal(new Set(shown).size, 5, "fuenf verschiedene Tiere");
    for (let i = 0; i < 5; i++) {
      const g = gross(doc, i), [a, b] = g.opts.map((s) => SIZES.indexOf(s));
      assert.ok(Math.abs(a - b) >= 2 && g.opts[g.right] === SIZES[Math.max(a, b)], "klar groesser");
      const f = farbe(doc, i), t = FARB_DINGE.find((x) => f.show.startsWith(x[0]));
      assert.equal(f.opts[f.right], COLORS[t[1]]);
      const z = zahl(doc, i);
      assert.equal(z.opts[z.right], tile([...z.show].length), "Punkte = Zahl der Bilder");
    }
  }
  assert.equal(new Set(PAIRS.map((p) => p[1])).size, PAIRS.length, "Antworten eindeutig");
  const doc = docs[0];
  assert.equal(kidScore(dazu, doc, [0, 1, 2, 3, 4].map((i) => [dazu(doc, i).right])), 5);
});

test("Live-Zugkarten: Live wird angeboten (Gruppen-Live ab 3 Sitzen), Sitz je Zug", async () => {
  for (const [id, n] of Object.entries(LIVE)) {
    const card = await load(id);
    assert.equal(card.manifest.players.max, n, id);
    assert.ok(deriveModes(card).includes("live"), id + ": live in deriveModes");
    assert.ok(playOf(card).offer.includes("live") && playOf(card).default === "live", id + ": Live-Knopf vorgewaehlt");
    const st = play(card, defaults(card.manifest.params), id).st;
    assert.equal(st.pub.m.length, id === "zug-kette" ? 6 : n);
  }
  for (const id of DEEP) assert.ok(playOf(await load(id)).offer.includes("live"), id);
});

test("zug-schwarm: Treffer und Median der Gruppe", () => {
  assert.equal(median([3, 1, 2]), 2);
  for (const f of FACTS) assert.ok(f[4].includes(f[3]) && f[4].length === 5, f[1]);
  const doc = docs[3];
  const right = schwarm.turns[0].map((p, q) => { const f = swTally(doc, [[[0], [0], [0]]])[q].f; return [f[4].indexOf(f[3])]; });
  const t = swTally(doc, [right, right, [[0], [0], [0]]]);
  for (const x of t) { assert.ok(x.hits >= 2); assert.equal(x.mid, true); }
});

test("zug-gleich: gleiche Paare je Thema", () => {
  const doc = docs[5], same = [[0], [1], [2]], t = glTally(doc, [same, same, same, [[3], [4], [5]]]);
  assert.deepEqual(t.map((x) => x.pairs), [3, 3, 3]);
  assert.equal(gleich.result(doc, [same, same, same, same], "de").lines[0], "🎉 Alle gleich!");
});

test("zug-kette: Geschichte aus den gewaehlten Bildern, sechs Bilder zur Wahl je Zug", () => {
  const doc = docs[7], m = [0, 1, 2, 3, 4, 5].map((t) => [[t % 6]]);
  assert.deepEqual(story(doc, m), m.map((x, t) => choices(doc, t)[x[0][0]]));
  for (let t = 0; t < 6; t++) assert.equal(new Set(choices(doc, t)).size, 6);
  assert.equal(kette.result(doc, m, "en").h.split(" ").length, 6);
});

test("zug-huegel: mehr Figuren holen den Huegel, Regeln wachsen und Wert", () => {
  const fest = huDoc({ spiel: "fest" }), wachsen = huDoc({ spiel: "wachsen" }), wert = huDoc({ spiel: "wert" });
  assert.deepEqual([0, 1, 2].map((r) => hills(fest, r)), [3, 3, 3]);
  assert.deepEqual([0, 1, 2].map((r) => hills(wachsen, r)), [3, 4, 5]);
  assert.deepEqual(roundScore(fest, 0, [5, 5, 0], [0, 4, 6]), [2, 1]);
  assert.deepEqual(roundScore(wert, 0, [5, 5, 0], [0, 4, 6]), [3, 3], "Huegel 3 zaehlt 3");
  assert.deepEqual(roundScore(fest, 0, [3, 3, 4], [3, 3, 4]), [0, 0], "Gleichstand holt keiner");
  const m = [[[6, 4, 0]], [[0, 5, 5]], [[4, 3, 3, 0]], [[0, 0, 0, 10]], [[2, 2, 2, 2, 2]], [[0, 0, 0, 0, 10]]];
  assert.deepEqual(total(wachsen, m).won, [2, 1]);
  assert.equal(huDoc({ spiel: "quatsch" }).regel, "fest");
  for (const v of ["huegel-wachsen", "huegel-wert"]) assert.equal(VARIANTS[v] && VARIANTS[v].card, "zug-huegel");
});

test("zug-vertrauen: Auszahlung je Regel, Nebel ohne Zwischenstand", async () => {
  const fair = veDoc({ spiel: "fair" }), gier = veDoc({ spiel: "gier" }), nebel = veDoc({ spiel: "nebel" });
  assert.deepEqual(pay(fair, 0, 0), [3, 3]); assert.deepEqual(pay(fair, 1, 1), [1, 1]);
  assert.deepEqual(pay(fair, 1, 0), [5, 0]); assert.deepEqual(pay(gier, 0, 1), [0, 8]);
  assert.deepEqual(veScore(fair, [[[0]], [[0]], [[1]], [[0]]]), [8, 3]);
  const card = await load("zug-vertrauen");
  for (const v of ["vertrauen-gier", "vertrauen-nebel"]) assert.equal(VARIANTS[v] && VARIANTS[v].card, "zug-vertrauen");
  const p = card.manifest.variants.find((v) => v.id === "vertrauen-nebel").params;
  let st = card.init({ rng: rng("nebel"), params: { ...defaults(card.manifest.params), ...p }, players: 2 });
  for (const s of [0, 1]) st = card.step(st, { t: "ans", seat: s, a: [s] });
  const v = JSON.stringify(card.view(card.observe(st, 0), 0, { lang: "de" }));
  assert.match(v, /🌫️/); assert.doesNotMatch(v, /Stand/);
  assert.equal(nebel.regel, "nebel");
});
