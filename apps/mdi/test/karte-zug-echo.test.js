// Regeltest fuer die Karte zug-echo (Gerust von scripts/neue-karte.mjs). Ergaenze hier die Regeln DEINES Spiels:
// wer gewinnt, was das Ergebnis zeigt, was abgelehnt wird. Die drei Grundtests unten muessen gruen bleiben.
import test from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/cards/index.js";
import { rng } from "../src/contract/sdk.js";

const ID = "zug-echo";
function defaults(m) { const p = {}; for (const [k, f] of Object.entries(m.params.properties || {})) p[k] = f.default; return p; }
/** Eine Partie ueber den Kartenvertrag (init/status/moves/step), Zugwahl nur aus dem Seed. */
function partie(seed) {
  const c = cardOf(ID), m = c.manifest, r = rng("wahl|" + seed);
  let st = c.init({ params: defaults(m), rng: rng(seed), players: m.players.max }), n = 0;
  for (; n < 500 && !c.status(st).over; n++) {
    const seat = c.status(st).turn, mv = c.moves(c.observe(st, seat), seat);
    assert.ok(mv.length > 0, "Sitz " + seat + " hat einen Zug");
    st = c.step(st, mv[r.u32() % mv.length]);
  }
  return { c, st, n };
}

test(ID + ": jede Partie endet mit einem Ergebnis in de und en", () => {
  for (const seed of ["a", "b", "c", "d"]) {
    const { c, st } = partie(seed);
    assert.ok(c.status(st).over, "Partie " + seed + " endet");
    if (typeof c.result === "function") for (const lang of ["de", "en"]) assert.ok(c.result(st.pub, lang), "Ergebnis " + lang);
  }
});

test(ID + ": gleicher Seed, gleiche Partie (Zufall nur aus dem Seed)", () => {
  assert.deepEqual(partie("gleich").st, partie("gleich").st);
});

test(ID + ": fremder Sitz und Unsinn werden abgelehnt", () => {
  const c = cardOf(ID), m = c.manifest, st = c.init({ params: defaults(m), rng: rng("x"), players: m.players.max });
  const seat = c.status(st).turn, other = (seat + 1) % m.players.max;
  for (const mv of c.moves(c.observe(st, seat), seat)) if (other !== seat) assert.equal(c.accepts(c.observe(st, other), other, { ...mv, seat: other }), false);
  assert.equal(c.accepts(c.observe(st, seat), seat, { t: "unsinn", seat }), false);
});

// ---- Regeln von zug-echo ----
import { treffer, gesichter } from "../src/cards/zug-echo/game.js";
test("zug-echo: Treffer zaehlt nur, wenn der Tipp das Gefuehl des anderen ist", () => {
  // m[z] = [eigenes Gefuehl, Tipp fuer den anderen] als Indizes
  assert.deepEqual(treffer([[[0], [3]], [[3], [0]]]), [true, true]);
  assert.deepEqual(treffer([[[0], [2]], [[3], [1]]]), [false, false]);
  assert.deepEqual(treffer([[[5], [3]], [[3], [4]]]), [false, true]);
});
test("zug-echo: Ergebnis zeigt Gesichter mit Haken/Kreuz, ohne Lesen verstaendlich", () => {
  const c = cardOf("zug-echo"), st = c.init({ params: defaults(c.manifest), rng: rng("e"), players: 2 });
  let s = st;
  for (const a of [[0], [1], [1], [0]]) s = c.step(s, { t: "ans", seat: c.status(s).turn, a });
  const r = c.result(s.pub, "de"), g = gesichter({ seed: s.pub.seed });
  assert.ok(c.status(s).over);
  assert.equal(r.lines.length, 2);
  assert.ok(r.lines[0].includes(g[0]) && r.lines[0].includes("✅"), r.lines[0]);
  assert.ok(r.lines[1].includes(g[1]) && r.lines[1].includes("✅"), r.lines[1]);
  assert.match(r.h, /🎉/);
});
test("zug-echo: Reihenfolge der Gesichter haengt nur vom Seed ab", () => {
  assert.deepEqual(gesichter({ seed: 7 }), gesichter({ seed: 7 }));
  assert.equal(new Set(gesichter({ seed: 7 })).size, 6);
});
