// Zusammen bauen (Strang kanal, Stufe 3): LWW je Feld nach (lamport, actor), Grabsteine, Idempotenz, boesartige Ops.
import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/app/collab.js";

const any = () => true;
function sync(a, b) {
  let A = a, B = b;
  for (const op of C.ops(A)) B = C.apply(B, op, any).st;
  for (const op of C.ops(B)) A = C.apply(A, op, any).st;
  return [A, B];
}

test("Beide aendern dasselbe Feld gleichzeitig: alle landen beim selben Wert, egal in welcher Reihenfolge", () => {
  let a = C.init("aaaa"), b = C.init("bbbb");
  const ra = C.local(a, "title", "Apfel"), rb = C.local(b, "title", "Birne");
  a = ra.st; b = rb.st;
  const a1 = C.apply(a, rb.op, any).st, b1 = C.apply(b, ra.op, any).st;
  assert.deepEqual(C.values(a1, {}), C.values(b1, {}));
  assert.equal(C.values(a1, {}).title, "Birne", "gleicher Stempel: groesserer actor gewinnt");
  // spaeteres Schreiben gewinnt immer
  const r2 = C.local(a1, "title", "Kirsche");
  assert.equal(C.values(C.apply(b1, r2.op, any).st, {}).title, "Kirsche");
});

test("Grabstein: Zuruecksetzen bleibt, bis ein spaeteres Schreiben kommt; aeltere Ops ueberholen ihn nicht", () => {
  let a = C.init("aaaa"), b = C.init("bbbb");
  const w = C.local(a, "farbe", "#ff0000"); a = w.st; b = C.apply(b, w.op, any).st;
  const d = C.local(b, "farbe", null); b = d.st;
  a = C.apply(a, d.op, any).st;
  assert.equal(C.values(a, { farbe: "#ff0000" }, { farbe: "#000000" }).farbe, "#000000");
  // altes Schreiben kommt verspaetet nochmal: Grabstein bleibt
  a = C.apply(a, w.op, any).st;
  assert.equal(C.values(a, {}, { farbe: "#000000" }).farbe, "#000000");
  const w2 = C.local(a, "farbe", "#00ff00"); b = C.apply(b, w2.op, any).st;
  assert.equal(C.values(b, {}).farbe, "#00ff00");
});

test("Idempotent und vertauschbar: doppelte und vertauschte Ops geben denselben Stand; voller Abgleich konvergiert", () => {
  let a = C.init("aaaa"), b = C.init("bbbb");
  const opsA = [], opsB = [];
  for (let i = 0; i < 20; i++) {
    const ra = C.local(a, "k" + (i % 4), i); a = ra.st; opsA.push(ra.op);
    const rb = C.local(b, "k" + ((i + 1) % 4), -i); b = rb.st; opsB.push(rb.op);
  }
  let x = a; for (const op of [...opsB].reverse().concat(opsB)) x = C.apply(x, op, any).st;
  let y = b; for (const op of opsA.concat([...opsA].reverse())) y = C.apply(y, op, any).st;
  assert.deepEqual(C.values(x, {}), C.values(y, {}));
  const [p, q] = sync(C.seed(C.init("cccc"), { a: 1, b: "x" }), C.init("dddd"));
  assert.deepEqual(C.values(p, {}), C.values(q, {}));
  assert.deepEqual(C.values(q, {}), { a: 1, b: "x" });
});

test("Boesartige Ops: falsche Form, Stempel, Schluessel und abgelehnte Werte aendern nichts und melden ok=false", () => {
  const st = C.local(C.init("aaaa"), "title", "A").st;
  const bad = [
    null, "f", [], ["x", "title", 1, 2, "bbbb"], ["f", "title", "B", 2], ["f", "title", "B", 0, "bbbb"], ["f", "title", "B", 1.5, "bbbb"],
    ["f", "title", "B", 2, "BB"], ["f", "title", "B", 2, "<script>"], ["f", "__proto__", 1, 2, "bbbb"], ["f", "a.b", 1, 2, "bbbb"],
    ["f", "title", "B", st.clock + C.MAX_JUMP + 1, "bbbb"], ["d", "title", 2], ["f", "title", "B", 2, "bbbb", 9]
  ];
  for (const op of bad) { const r = C.apply(st, op, any); assert.equal(r.ok, false, JSON.stringify(op)); assert.equal(r.st, st); }
  const veto = C.apply(st, ["f", "foto", "local:1", 5, "bbbb"], (k) => k !== "foto");
  assert.equal(veto.ok, false); assert.equal(C.values(veto.st, {}).foto, undefined, "abgelehnter Schluessel (z. B. Foto) bleibt draussen");
});

test("Stueckeln: jede Nachricht bleibt unter der Grenze, eine einzelne zu grosse Op ist ein Fehler", () => {
  const list = Array.from({ length: 100 }, (_, i) => ["f", "k" + i, "x".repeat(200), i + 1, "aaaa"]);
  const parts = C.chunk(list, 3500, 32);
  assert.equal(parts.flat().length, 100);
  for (const p of parts) { assert.ok(JSON.stringify(p).length <= 3500 + 2); assert.ok(p.length <= 32); }
  assert.throws(() => C.chunk([["f", "k", "x".repeat(5000), 1, "aaaa"]]), /zu gross/);
});

test("aufgeblasene Uhr: die eigene Aenderung gewinnt trotzdem", () => {
  let st = C.init("aaaa");
  const evil = (l) => ["f", "title", "fremd", l, "zzzzzzzzzzzz"];
  assert.equal(C.apply(st, evil(C.PEER_MAX + 1), () => true).ok, false, "ueber der Grenze abgelehnt");
  st = C.apply(st, evil(C.PEER_MAX), () => true).st;
  st = C.local(st, "title", "meins").st;
  assert.equal(C.apply(st, evil(C.PEER_MAX), () => true).changed, false);
  assert.equal(C.values(st, {}).title, "meins");
});
