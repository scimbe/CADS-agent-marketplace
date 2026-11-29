// Guss-Karten A: neue Karten und Varianten nur als Daten/Regeln auf bestehenden Engines. Je Karte: laeuft ueber moves()
// bis zum Ende (Kartenvertrag), jede Ansicht hat ein Bedienelement, Ergebnis de/en; dazu je game.js eine Regelpruefung.
import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../src/contract/sdk.js";
import { defaults } from "../src/contract/fields.js";
import { VARIANTS, cardOf } from "../src/cards/index.js";
import { extras } from "../src/ui/home/families.js";
import rad, { fateIndex, FATES } from "../src/cards/zug-rad/game.js";
import { nimMove, botFor, HEAPS } from "../src/cards/raum-pommes/game.js";
import { mix } from "../src/engines/zug-z2/lib.js";
import linie, { target, poles, score } from "../src/cards/zug-linie/game.js";
import emojis, { EMOJIS } from "../src/cards/zug-drei-emojis/game.js";
import hoeher, { row, hits } from "../src/cards/zug-hoeher/game.js";
import versteck, { found } from "../src/cards/zug-versteck/game.js";

const NEW_CARDS = ["raum-finger", "zug-rad", "raum-pommes", "zug-linie", "zug-drei-emojis", "zug-hoeher", "zug-versteck"];
const NEW_VARIANTS = { "duell-elemente": "duell-liest", "duell-snacks": "duell-liest", "rap-toaster": "duell-liest", "auktion-schatten": "duell-liest", "auktion-geduld": "duell-liest", "kanal-emoji": "kanal-geheim" };

async function load(id) { return (await import(`../src/cards/${id}/card.js`)).default; }
function play(card, params, seed) {
  let st = card.init({ rng: rng("guss-a|" + seed), params, players: card.manifest.players.max });
  const views = [];
  for (let k = 0; k < 60 && !card.status(st).over; k++) {
    const s = card.status(st), mv = card.moves(card.observe(st, s.turn), s.turn);
    assert.ok(mv.length, "kein Zug");
    for (const lang of ["de", "en"]) views.push(card.view(card.observe(st, s.turn), s.turn, { lang }));
    const r = card.step(st, mv[mv.length - 1], rng("s" + k));
    st = r.state || r;
  }
  assert.equal(card.status(st).over, true, "Partie endet");
  return { st, views };
}

for (const id of NEW_CARDS) {
  test(`${id}: im Register, eigene Familie im Regal, Partie ueber moves() bis zum Ende, Ergebnis de/en`, async () => {
    assert.ok(cardOf(id), "im Register");
    const ex = extras().find((x) => x.id === id);
    assert.ok(ex && ex.fam && ex.fam.id === cardOf(id).manifest.family, "Familie aus dem Manifest");
    const card = await load(id);
    const { st, views } = play(card, defaults(card.manifest.params), id);
    for (const v of views) assert.ok(v.head && v.children.length >= 1, "Kopf und Inhalt");
    for (const lang of ["de", "en"]) {
      const r = card.result(st.pub, lang);
      assert.ok(typeof r.h === "string" && r.h.length > 0 && r.lines.every((l) => typeof l === "string" && l.length > 0), lang);
    }
  });
}

for (const [v, carrier] of Object.entries(NEW_VARIANTS)) {
  test(`Variante ${v}: auf ${carrier}, als Chip waehlbar, de/en betitelt, Partie bis zum Ende`, async () => {
    assert.equal(VARIANTS[v] && VARIANTS[v].card, carrier);
    const card = await load(carrier), man = card.manifest.variants.find((x) => x.id === v);
    assert.ok(man.chip && man.chip.de && man.chip.en, "Chip");
    for (const k of ["title", "teaser"]) assert.ok(man[k].de && man[k].en, k);
    if (man.rule) for (const l of ["de", "en"]) assert.ok(man.rule[l].split(" ").length <= 8, "Regel <= 8 Woerter");
    if (carrier === "duell-liest") play(card, { ...defaults(card.manifest.params), ...man.params }, v);
  });
}

test("zug-rad: die gewaehlte Zahl zeigt eine der drei Vorhersagen; jede Zahl eine andere, Zuordnung nur aus dem Seed", () => {
  const picks = [2, 5, 7];
  for (const seed of [1, 99, 123456]) {
    const doc = { seed }, m = [[picks]];
    const got = [0, 1, 2].map((k) => fateIndex(doc, m, k));
    assert.deepEqual([...got].sort((a, b) => a - b), picks, "jede Vorhersage genau einmal hinter einer Zahl");
    assert.deepEqual(got, mix(doc, "rad", 3).map((i) => picks[i]), "Rad-Reihenfolge aus dem Seed");
    assert.ok(picks.includes(fateIndex(doc, m, 1)));
  }
  assert.equal(rad.turns[0][0].n, 3, "drei Schicksale");
  assert.ok(FATES.every((f) => /\p{Extended_Pictographic}/u.test(f[0]) && f[1].split(" ").length <= 3), "Emoji zuerst, kurz");
});

function xorAll(h) { return h.reduce((a, b) => a ^ b, 0); }
test("raum-pommes: guter Bot spielt Misere-Nim richtig, leichter Bot zieht gueltig; Bot-Zug nur aus Seed und Spielstand", () => {
  const r = () => 0.5;
  // gueltig: genau ein Haufen wird kleiner
  for (const h of [[3, 4, 5], [1, 0, 2], [0, 0, 1], [2, 2, 0], [1, 1, 1]]) for (const good of [false, true]) {
    const [i, to] = nimMove(h, good, r);
    assert.ok(h[i] > to && to >= 0, JSON.stringify(h) + " " + good);
  }
  // gut: ein grosser Haufen und gerade Zahl Einser -> einen stehen lassen (ungerade Einser bleiben)
  assert.deepEqual(nimMove([0, 4, 0], true, r), [1, 1]);
  assert.deepEqual(nimMove([1, 4, 0], true, r), [1, 0]);
  // gut: mehrere grosse Haufen -> Nim-Summe 0 hinterlassen
  const h = [3, 4, 5], [i, to] = nimMove(h, true, r), after = h.slice(); after[i] = to;
  assert.equal(xorAll(after), 0);
  // gleicher Seed, gleicher Stand -> gleicher Zug auf beiden Geraeten
  assert.deepEqual(botFor({ seed: 7 }, [3, 2, 5], false), botFor({ seed: 7 }, [3, 2, 5], false));
  assert.deepEqual(HEAPS, [3, 4, 5]);
});

test("raum-pommes: Ansicht gibt dem Widget den Bot-Zug nur, wenn der Bot dran ist", async () => {
  const card = await load("raum-pommes");
  let st = card.init({ rng: rng("p"), params: defaults(card.manifest.params), players: 1 });
  const r = card.step(st, { t: "ans", seat: 0, a: [1] }, rng("x"));
  st = r.state || r;
  const nim = (draft) => card.view(card.observe(st, 0), 0, { lang: "de", draft }).children.find((c) => c.t === "nim");
  assert.equal(nim(undefined).botMove, undefined, "Anfang: du bist dran");
  const n = nim({ "w:w1": { heaps: [3, 4, 2], mark: null, turn: 1 } });
  assert.ok(Array.isArray(n.botMove) && n.botMove.length === 2, "Bot dran -> Zug als Daten");
  assert.deepEqual(n.heaps, [3, 4, 5]);
});

test("raum-finger: ein Geraet, ein Schritt mit dem Widget touch", async () => {
  const card = await load("raum-finger");
  const st = card.init({ rng: rng("f"), params: defaults(card.manifest.params), players: 1 });
  const v = card.view(card.observe(st, 0), 0, { lang: "de" });
  assert.ok(v.children.some((c) => c.t === "touch"));
  assert.equal(card.manifest.players.max, 1);
});

test("zug-linie: Ziel 1-10 und Pole nur aus dem Seed; Abstand zaehlt, Volltreffer bei 0", () => {
  for (const seed of [1, 2, 3, 4, 5, 77, 9999]) { const t = target({ seed }); assert.ok(t >= 1 && t <= 10); assert.equal(target({ seed }), t); }
  assert.equal(poles({ seed: 5 }).length, 2);
  assert.equal(score(7, 7), 0); assert.equal(score(3, 8), 5);
  const doc = { seed: 5 }, t = target(doc);
  assert.match(linie.result(doc, [["warm"], [t]], "de").h, /Volltreffer/);
  assert.match(linie.result(doc, [["warm"], [t === 10 ? 9 : t + 1]], "en").h, /Close/);
  assert.equal(linie.turns[1][0].peek(doc, [["warm"]], [], "de").includes("warm"), true, "Hinweiswort kommt an");
});

test("zug-drei-emojis: gewaehltes Emoji ist eins der drei, Antwort-Emoji steht im Ergebnis", () => {
  const r = emojis.result({ seed: 1 }, [[[0, 4, 7]], [[1], [2]]], "de");
  assert.ok(r.h.includes(EMOJIS[4])); assert.ok(r.lines.some((l) => l.includes(EMOJIS[2])));
  assert.deepEqual(emojis.turns[1][0].from({}, [[[0, 4, 7]]]), [EMOJIS[0], EMOJIS[4], EMOJIS[7]]);
  assert.ok(EMOJIS.every((e) => /\p{Extended_Pictographic}/u.test(e)), "nur Emojis, keine Wortliste");
});

test("zug-hoeher: Reihe aus dem Seed ohne Wiederholung; Treffer richtig gezaehlt; mehr Treffer gewinnt", () => {
  const doc = { seed: 42 }, r = row(doc);
  assert.equal(r.length, 6); assert.equal(new Set(r).size, 6); assert.ok(r.every((x) => x >= 1 && x <= 20));
  const right = r.slice(1).map((x, i) => [x > r[i] ? 0 : 1]), wrong = right.map((a) => [1 - a[0]]);
  assert.equal(hits(doc, right), 5); assert.equal(hits(doc, wrong), 0);
  assert.match(hoeher.result(doc, [right, wrong], "de").h, /Spieler 1 gewinnt 5 zu 0/);
  assert.match(hoeher.result(doc, [wrong, right], "en").h, /Player 2 wins 5 to 0/);
});


test("zug-versteck: drei Sterne verstecken, fuenf Tipps; gefundene Sterne werden gezaehlt", () => {
  assert.equal(versteck.turns[0][0].n, 3); assert.equal(versteck.turns[1][0].n, 5);
  assert.equal(found([1, 2, 3], [3, 4, 5, 6, 1]), 2);
  assert.match(versteck.result({}, [[[1, 2, 3]], [[1, 2, 3, 4, 5]]], "de").lines[0], /Alle/);
  assert.match(versteck.result({}, [[[1, 2, 3]], [[9, 10, 11, 12, 13]]], "en").h, /0 of 3/);
});

test("duell-liest: Vorschau knapp – Gegner nur Bild und Name, alle Regeln <= 8 Woerter, kein Agenten-Reglertext", async () => {
  const card = await load("duell-liest");
  for (const v of [{ id: "", params: {} }, ...card.manifest.variants]) {
    const st = card.init({ rng: rng("pv"), params: { ...defaults(card.manifest.params), ...v.params }, players: 2 });
    const n = card.view(card.observe(st, 0), 0, { lang: "de", preview: true });
    const texts = n.children.filter((c) => c.t === "text").map((c) => c.text);
    assert.ok(texts.length <= 4, v.id + ": hoechstens Titel, Arena, Gegner, Regel");
    assert.ok(texts.every((t) => !/\d+ · |Lernt so schnell|Mut \d/.test(t)), v.id + ": keine Reglerwerte in der Vorschau");
    assert.ok((v.rule || card.manifest.rule).de.split(" ").length <= 8, v.id);
  }
});
