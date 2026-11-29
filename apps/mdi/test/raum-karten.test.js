// Raum ueber Karten (Strang kanal, Stufe 1): solange der Kanal steht, wechselt der Gastgeber die Karte ohne neue Einladung.
// Zwei echte Laufzeiten ueber den falschen Live-Kanal (helpers.fakeLiveNet), dazu Schema- und Statechart-Pruefungen.
import test from "node:test";
import assert from "node:assert/strict";
import { ORDER, cardOf, modesOf } from "../src/cards/index.js";
import { liveMsg } from "../src/gen/validators.js";
import { testRuntime, counter, fakeLiveNet, until, tick } from "./helpers.js";
import { leaf, actionsOf } from "../src/ui/view.js";

const L = (rt) => leaf(rt.state);
const inRoom = (rt) => rt.matches("raum.verbunden");
function playTurns(rt) {
  if (rt.matches("inhalt.card.play.cover")) rt.dispatch("COVER_OK");
  for (let i = 0; i < 2000 && rt.matches("inhalt.card.play.turn"); i++) {
    const c = cardOf(rt.state.ctx.cardId), v = rt.state.ctx.viewer, mv = c.moves(c.observe(rt.state.ctx.session.state, v), v);
    rt.dispatch({ type: "INPUT", input: mv[mv.length - 1] });
  }
}
async function playToEnd(a, b) {
  for (let i = 0; i < 400 && !(L(a) === "card.play.over" && L(b) === "card.play.over"); i++) { await tick(); playTurns(a); playTurns(b); }
  await until(() => L(a) === "card.play.over" && L(b) === "card.play.over");
}
// zweite Zugkarte zu zweit mit Live (kartenunabhaengig gewaehlt), endet mit dem Treiber oben
const SECOND = ORDER.find((id) => id !== "bluff" && cardOf(id).manifest.mode === "turn" && cardOf(id).manifest.players.max <= 2 && modesOf(cardOf(id)).includes("live") && !cardOf(id).manifest.inputDay && !(cardOf(id).manifest.secretSeats || []).length);

async function room() {
  const net = fakeLiveNet(), A = testRuntime({ entropy: counter("a"), async: true, live: net.loader }), B = testRuntime({ entropy: counter("b"), async: true, live: net.loader });
  A.dispatch({ type: "OPEN", id: "bluff" }); A.dispatch({ type: "MODE", mode: "live" }); A.dispatch("GO");
  await until(() => A.state.ctx.raum && A.state.ctx.raum.inviteLink);
  B.link(A.state.ctx.raum.inviteLink); B.dispatch("ACCEPT");
  await playToEnd(A, B);
  return { net, A, B };
}

test("Partie-Ende trennt den Raum nicht; Gastgeber wechselt die Karte, Gast sagt zu, zweite Partie ohne neue Einladung", async () => {
  assert.ok(SECOND, "zweite Karte gefunden");
  const { net, A, B } = await room();
  assert.ok(inRoom(A) && inRoom(B), "nach dem Ende noch verbunden");
  assert.deepEqual(actionsOf(A.state).secondary.map((x) => x.id), ["next-card"]);
  assert.deepEqual(actionsOf(B.state).secondary, [], "Gast waehlt keine Karte");
  B.dispatch("AGAIN"); assert.equal(L(B), "receive.hold");
  A.dispatch("NEXT"); assert.equal(L(A), "shelf"); assert.ok(inRoom(A));
  A.dispatch({ type: "OPEN", id: SECOND });
  assert.equal(A.state.ctx.mode, "live", "im Raum ist live voreingestellt");
  const invites = net.wire.length;
  A.dispatch("GO");
  assert.equal(L(A), "card.lobby"); assert.equal(A.state.ctx.raum.step, "card");
  await until(() => L(B) === "receive.next");
  assert.equal(B.state.ctx.incoming.cardId, SECOND);
  assert.ok(net.wire.slice(invites).some((s) => JSON.parse(s).t === "card"), "Ankuendigung ueber den Kanal");
  B.dispatch("ACCEPT");
  await until(() => A.state.ctx.session && B.state.ctx.session);
  assert.equal(A.state.ctx.cardId, SECOND); assert.equal(B.state.ctx.cardId, SECOND);
  await playToEnd(A, B);
  assert.equal(JSON.stringify(A.state.ctx.session.state.pub), JSON.stringify(B.state.ctx.session.state.pub));
  assert.equal(A.state.ctx.error, null); assert.equal(B.state.ctx.error, null);
  assert.ok(inRoom(A) && inRoom(B));
});

test("Dieselbe Karte nochmal im Raum: AGAIN beim Gastgeber, GO kuendigt an, Gast sagt zu", async () => {
  const { A, B } = await room();
  A.dispatch("AGAIN"); assert.equal(L(A), "card.view"); assert.ok(inRoom(A));
  A.dispatch("GO");
  await until(() => L(B) === "receive.next");
  B.dispatch("ACCEPT");
  await until(() => A.state.ctx.session && B.state.ctx.session && A.state.ctx.cardId === "bluff");
  await playToEnd(A, B);
});

test("Gast lehnt die neue Karte ab (verlaesst den Raum): Gastgeber sieht es ehrlich und kann neu einladen", async () => {
  const { A, B } = await room();
  A.dispatch("NEXT"); A.dispatch({ type: "OPEN", id: SECOND }); A.dispatch("GO");
  await until(() => L(B) === "receive.next");
  assert.deepEqual(actionsOf(B.state).secondary.map((x) => x.ev.type), ["BACK"]);
  B.dispatch("BACK");
  assert.equal(L(B), "shelf"); assert.ok(B.matches("raum.allein"));
  await until(() => A.state.ctx.raum && A.state.ctx.raum.error === "partner-weg");
  assert.equal(L(A), "card.lobby"); assert.ok(A.matches("raum.getrennt"));
  assert.equal(actionsOf(A.state).primary.ev.type, "AGAIN");
  A.dispatch("AGAIN");
  await until(() => A.state.ctx.raum && A.state.ctx.raum.inviteLink);
  assert.ok(A.matches("raum.einladen"));
});

test("Gastgeber verlaesst den Raum, waehrend der Gast wartet: Gast bekommt eine ehrliche Meldung", async () => {
  const { A, B } = await room();
  B.dispatch("AGAIN"); A.dispatch("NEXT");
  A.dispatch("LEAVE"); assert.ok(A.matches("raum.allein"));
  await until(() => L(B) === "receive.reject");
  assert.equal(B.state.ctx.reason, "partner-weg");
});

test("Gast: kaputte oder unbekannte Karte im Raum wird abgelehnt (Raum schliesst), ausserhalb des Raums nicht verbraucht", async () => {
  const { A, B } = await room();
  B.fromPeer({ t: "card", c: "gibt-es-nicht", v: "1.0.0", p: {} });
  assert.equal(L(B), "receive.reject"); assert.ok(B.matches("raum.allein"));
  await until(() => A.matches("raum.getrennt"));
  const C = testRuntime({ entropy: counter("c") });
  assert.equal(C.dispatch({ type: "PEER_CARD", msg: { t: "card", c: "bluff", v: cardOf("bluff").manifest.version, p: {} } }), false, "ohne Raum nicht verbraucht");
  assert.equal(L(C), "shelf");
  assert.equal(C.dispatch({ type: "PEER_READY", msg: { t: "ready" } }), false);
});

test("Gastgeber: PEER_READY ohne Ankuendigung startet nichts; NEXT ohne Raum wird nicht verbraucht", async () => {
  const { A } = await room();
  A.dispatch("AGAIN"); assert.equal(L(A), "card.view");
  assert.equal(A.dispatch({ type: "PEER_READY", msg: { t: "ready" } }), false);
  const C = testRuntime({ entropy: counter("d") });
  C.dispatch({ type: "OPEN", id: "bluff" }); C.dispatch({ type: "MODE", mode: "bot" }); C.dispatch("GO");
  assert.equal(C.dispatch("NEXT"), false);
});

test("Schema t:card / t:ready: gueltig nur in genauer Form, boesartige Eingaben scheitern", () => {
  const v = cardOf("bluff").manifest.version;
  assert.equal(liveMsg({ t: "card", c: "bluff", v, p: {} }), true);
  assert.equal(liveMsg({ t: "ready" }), true);
  for (const bad of [
    { t: "card", c: "bluff", v, p: {}, x: 1 },
    { t: "card", c: "<img src=x>", v, p: {} },
    { t: "card", c: "bluff", v: "1", p: {} },
    { t: "card", c: "bluff", v },
    { t: "card", c: "bluff", v, p: [] },
    { t: "card", c: "bluff", v, p: Object.fromEntries(Array.from({ length: 60 }, (_, i) => ["k" + i, i])) },
    { t: "ready", ok: true },
    { t: "card", c: 7, v, p: {} }
  ]) assert.equal(liveMsg(bad), false, JSON.stringify(bad).slice(0, 80));
});

test("fromPeer: zu tiefe Kartenparameter scheitern vor dem Validator (Tiefengrenze wie alle Live-Nachrichten)", async () => {
  const { B } = await room();
  let deep = {}; for (let i = 0; i < 12; i++) deep = { a: deep };
  B.fromPeer({ t: "card", c: "bluff", v: cardOf("bluff").manifest.version, p: { title: deep } });
  assert.notEqual(L(B), "receive.next");
});
