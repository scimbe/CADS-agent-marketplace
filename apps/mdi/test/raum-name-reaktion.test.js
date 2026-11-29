// Sitzname (t:"nm") und Reaktionen (t:"re") im Raum (Strang kanal, Stufen 2 und 4): fuer alle Live-Karten gleich.
import test from "node:test";
import assert from "node:assert/strict";
import { liveMsg } from "../src/gen/validators.js";
import { REACTIONS, RE_MS } from "../src/app/machine.js";
import { testRuntime, counter, fakeLiveNet, until } from "./helpers.js";
import { actionsOf } from "../src/ui/view.js";

async function pair(meA, meB) {
  const net = fakeLiveNet(), A = testRuntime({ entropy: counter("a"), async: true, live: net.loader }), B = testRuntime({ entropy: counter("b"), async: true, live: net.loader });
  if (meA) A.dispatch({ type: "ME", me: meA });
  if (meB) B.dispatch({ type: "ME", me: meB });
  A.dispatch({ type: "OPEN", id: "bluff" }); A.dispatch({ type: "MODE", mode: "live" }); A.dispatch("GO");
  await until(() => A.state.ctx.raum && A.state.ctx.raum.inviteLink);
  B.link(A.state.ctx.raum.inviteLink); B.dispatch("ACCEPT");
  await until(() => A.matches("raum.verbunden") && B.matches("raum.verbunden"));
  return { net, A, B };
}

test("Sitzname: beide schicken beim Verbinden Name und Emoji aus dem lokalen Profil, als Daten gespeichert", async () => {
  const { net, A, B } = await pair();
  await until(() => A.state.ctx.raum.names && B.state.ctx.raum.names);
  const nm = net.wire.map((s) => JSON.parse(s)).filter((m) => m.t === "nm");
  assert.equal(nm.length, 2);
  for (const m of nm) assert.equal(liveMsg(m), true);
  assert.deepEqual(Object.keys(A.state.ctx.raum.names), ["0"]);
  assert.equal(typeof A.state.ctx.raum.names[0].e, "string");
});

test("Sitzname boesartig: Markup, Steuerzeichen, Ueberlaenge scheitern am Schema; fremdes Emoji wird ersetzt", async () => {
  for (const bad of [{ t: "nm", n: "<img src=x onerror=1>", e: "🐸" }, { t: "nm", n: "a\u0007b", e: "🐸" }, { t: "nm", n: "x".repeat(17), e: "🐸" }, { t: "nm", n: "ok", e: "🐸", x: 1 }, { t: "nm", n: "ok" }])
    assert.equal(liveMsg(bad), false, JSON.stringify(bad));
  const { A } = await pair();
  A.fromPeer({ t: "nm", n: "Mia", e: "💣" });
  assert.deepEqual(A.state.ctx.raum.names[0], { n: "Mia", e: "🐸" });
  // Kontaktdaten im Namen (Telefonnummer/Adresse) werden nicht angezeigt (konto.nickOk)
  A.fromPeer({ t: "nm", n: "mia@x.de", e: "🐸" });
  assert.equal(A.state.ctx.raum.names[0].n, "");
});

test("Reaktion: feste Liste, kommt beim Partner an, verschwindet nach RE_MS; fremde Reaktion scheitert am Schema", async () => {
  const { net, A, B } = await pair();
  assert.ok(actionsOf(A.state) !== null);
  assert.equal(A.dispatch({ type: "REACT", e: "💩" }), false, "nicht in der Liste");
  A.dispatch({ type: "REACT", e: REACTIONS[0] });
  assert.deepEqual(A.state.ctx.raum.re, { e: REACTIONS[0], mine: true });
  await until(() => B.state.ctx.raum.re && B.state.ctx.raum.re.e === REACTIONS[0]);
  await until(() => !B.state.ctx.raum.re, RE_MS + 2000);
  assert.ok(net.wire.some((s) => s === JSON.stringify({ t: "re", e: REACTIONS[0] })));
  for (const bad of [{ t: "re", e: "💩" }, { t: "re" }, { t: "re", e: REACTIONS[0], n: 1 }]) assert.equal(liveMsg(bad), false);
  const C = testRuntime({ entropy: counter("c") });
  assert.equal(C.dispatch({ type: "REACT", e: REACTIONS[0] }), false, "ohne Raum keine Reaktion");
});
