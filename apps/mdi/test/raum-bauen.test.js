// Zusammen bauen im Raum (Strang kanal, Stufe 3): zwei Laufzeiten ueber den falschen Live-Kanal, beide im Editor
// derselben Karte, Aenderungen als t:"op" (LWW), danach startet der Gastgeber die Partie mit dem gemeinsamen Stand.
import test from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/cards/index.js";
import { liveMsg } from "../src/gen/validators.js";
import { testRuntime, counter, fakeLiveNet, until, tick } from "./helpers.js";
import { leaf, actionsOf } from "../src/ui/view.js";

const L = (rt) => leaf(rt.state);
const P = (rt) => rt.state.ctx.params.bluff;
function playTurns(rt) {
  for (let i = 0; i < 2000 && rt.matches("inhalt.card.play.turn"); i++) {
    const c = cardOf(rt.state.ctx.cardId), v = rt.state.ctx.viewer, mv = c.moves(c.observe(rt.state.ctx.session.state, v), v);
    rt.dispatch({ type: "INPUT", input: mv[mv.length - 1] });
  }
}
async function playToEnd(a, b) {
  for (let i = 0; i < 400 && !(L(a) === "card.play.over" && L(b) === "card.play.over"); i++) { await tick(); playTurns(a); playTurns(b); }
  await until(() => L(a) === "card.play.over" && L(b) === "card.play.over");
}
async function buildRoom() {
  const net = fakeLiveNet(), A = testRuntime({ entropy: counter("a"), async: true, live: net.loader }), B = testRuntime({ entropy: counter("b"), async: true, live: net.loader });
  A.dispatch({ type: "OPEN", id: "bluff" }); A.dispatch({ type: "MODE", mode: "live" }); A.dispatch("GO");
  await until(() => A.state.ctx.raum && A.state.ctx.raum.inviteLink);
  B.link(A.state.ctx.raum.inviteLink); B.dispatch("ACCEPT");
  await playToEnd(A, B);
  A.dispatch("AGAIN"); B.dispatch("AGAIN");
  // Gastgeber stellt vorher etwas ein, das der Gast beim Beitritt bekommen muss
  A.dispatch("CUSTOMIZE"); A.dispatch({ type: "BUBBLE", part: "farbe" }); A.dispatch({ type: "PARAM", key: "accent", value: "ink" }); A.dispatch("CLOSE"); A.dispatch("DONE");
  assert.ok(actionsOf(A.state).secondary.some((x) => x.ev.type === "BUILD"), "Knopf Zusammen bauen im Raum");
  A.dispatch("BUILD"); assert.equal(L(A), "card.customize.bubbles");
  await until(() => L(B) === "receive.next");
  assert.equal(B.state.ctx.incoming.build, true);
  B.dispatch("ACCEPT"); assert.equal(L(B), "card.customize.bubbles");
  // voller Abgleich angekommen (Lamport-Uhr des Gastes hat die des Gastgebers eingeholt)
  await until(() => P(B).accent === "ink" && A.state.ctx.raum.step === null && B.state.ctx.collab.st.clock >= A.state.ctx.collab.st.clock);
  return { net, A, B };
}

test("Zusammen bauen: beide aendern Parameter, beide sehen denselben Stand, danach Partie mit genau diesen Parametern", async () => {
  const { net, A, B } = await buildRoom();
  A.dispatch({ type: "BUBBLE", part: "regeln" }); A.dispatch({ type: "PARAM", key: "cards", value: 3 }); A.dispatch("CLOSE");
  B.dispatch({ type: "BUBBLE", part: "regeln" }); B.dispatch({ type: "PARAM", key: "bonus", value: 1 }); B.dispatch("CLOSE");
  await until(() => P(A).bonus === 1 && P(B).cards === 3).catch((e) => { throw new Error(e.message + JSON.stringify([P(A), P(B), A.state.ctx.note, B.state.ctx.note, L(A), L(B), A.state.ctx.collab, B.state.ctx.collab])); });
  // gleichzeitig dasselbe Feld: beide landen beim selben Wert
  A.dispatch({ type: "BUBBLE", part: "farbe" }); B.dispatch({ type: "BUBBLE", part: "farbe" });
  A.dispatch({ type: "PARAM", key: "accent", value: "yellow" }); B.dispatch({ type: "PARAM", key: "accent", value: "paper" });
  await until(() => P(A).accent === P(B).accent && net.wire.filter((s) => JSON.parse(s).t === "op").length >= 4);
  await tick(); await tick();
  assert.deepEqual(P(A), P(B));
  for (const s of net.wire.filter((x) => JSON.parse(x).t === "op")) assert.equal(liveMsg(JSON.parse(s)), true);
  B.dispatch("CLOSE"); B.dispatch("DONE"); assert.equal(L(B), "receive.hold"); assert.equal(B.state.ctx.collab, null);
  A.dispatch("CLOSE"); A.dispatch("DONE"); assert.equal(L(A), "card.view");
  A.dispatch("GO");
  await until(() => L(B) === "receive.next");
  assert.equal(B.state.ctx.incoming.build, false);
  B.dispatch("ACCEPT");
  await until(() => A.state.ctx.session && B.state.ctx.session);
  const hello = net.wire.map((s) => JSON.parse(s)).filter((m) => m.t === "hello").pop();
  assert.equal(hello.p.cards, 3); assert.equal(hello.p.bonus, 1); assert.equal(hello.p.accent, P(A).accent, "Partie mit dem gemeinsamen Stand");
  await playToEnd(A, B);
  assert.equal(JSON.stringify(A.state.ctx.session.state.pub), JSON.stringify(B.state.ctx.session.state.pub));
  assert.equal(A.state.ctx.error, null); assert.equal(B.state.ctx.error, null);
});

test("Boesartige Ops vom Partner: falscher Schluessel, ungueltiger Wert, kaputte Form – nichts aendert sich, Hinweis statt Stille", async () => {
  const { A, B } = await buildRoom();
  const before = JSON.stringify(P(A));
  // schema-gueltig, aber fuer die Karte falsch: Statechart lehnt je Op ab und sagt es
  A.fromPeer({ t: "op", o: [["f", "cards", 99, 50, "zzzz"], ["f", "gibtsnicht", 1, 51, "zzzz"], ["f", "accent", "lila", 52, "zzzz"]] });
  assert.equal(JSON.stringify(P(A)), before); assert.equal(A.state.ctx.note, "op-abgelehnt");
  // Markup scheitert schon am Schema (Text ohne < >)
  assert.equal(liveMsg({ t: "op", o: [["f", "accent", "<b>x</b>", 52, "zzzz"]] }), false);
  // Schema faengt Form und Groesse ab, bevor die Statechart sie sieht
  for (const bad of [{ t: "op", o: [] }, { t: "op", o: [["f"]] }, { t: "op", o: Array.from({ length: 33 }, () => ["d", "cards", 1, "zzzz"]) }, { t: "op", o: [["f", "cards", 3, 1, "zzzz"]], x: 1 }]) assert.equal(liveMsg(bad), false, JSON.stringify(bad).slice(0, 60));
  // ausserhalb des Editors: Op wird nicht verbraucht (keine Aenderung im Hintergrund)
  B.dispatch("DONE");
  assert.equal(B.dispatch({ type: "PEER_OP", msg: { t: "op", o: [["f", "cards", 4, 90, "zzzz"]] } }), false);
});

test("Fotos und Geheimnisse gehen nicht ueber den Kanal: nur Felder, die im Link reisen, sind gemeinsam aenderbar", async () => {
  const { net } = await buildRoom();
  for (const s of net.wire) { const m = JSON.parse(s); if (m.t === "op") for (const op of m.o) assert.ok(["cards", "bonus", "accent"].includes(op[1]), op[1]); }
  assert.ok(!net.wire.some((s) => s.includes("local:")), "keine lokale Foto-Referenz auf dem Draht");
});

test("Gast lehnt das Mitbauen ab: Gastgeber bleibt im Editor, gemeinsames Bauen endet ehrlich", async () => {
  const net = fakeLiveNet(), A = testRuntime({ entropy: counter("a"), async: true, live: net.loader }), B = testRuntime({ entropy: counter("b"), async: true, live: net.loader });
  A.dispatch({ type: "OPEN", id: "bluff" }); A.dispatch({ type: "MODE", mode: "live" }); A.dispatch("GO");
  await until(() => A.state.ctx.raum && A.state.ctx.raum.inviteLink);
  B.link(A.state.ctx.raum.inviteLink); B.dispatch("ACCEPT");
  await playToEnd(A, B);
  A.dispatch("AGAIN"); A.dispatch("BUILD");
  await until(() => L(B) === "receive.next");
  B.dispatch("BACK");
  await until(() => A.state.ctx.collab === null);
  assert.equal(L(A), "card.customize.bubbles"); assert.equal(A.state.ctx.raum.error, "partner-weg");
  A.dispatch("DONE"); A.dispatch("BACK"); assert.equal(L(A), "shelf"); assert.ok(A.matches("raum.allein"));
});
