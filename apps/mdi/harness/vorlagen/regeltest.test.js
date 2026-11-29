// Regeltest fuer die Karte __ID__ (Gerust von scripts/neue-karte.mjs). Ergaenze hier die Regeln DEINES Spiels:
// wer gewinnt, was das Ergebnis zeigt, was abgelehnt wird. Die drei Grundtests unten muessen gruen bleiben.
import test from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/cards/index.js";
import { rng } from "../src/contract/sdk.js";

const ID = "__ID__";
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
