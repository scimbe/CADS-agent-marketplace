// Strang kanal: zwei Tabs ueber den echten Broker (falsches Netz, lib/fakelive.mjs): einladen -> Partie -> Karte
// wechseln ohne neue Einladung -> gemeinsam aendern (Zusammen bauen) -> Partie mit dem gemeinsamen Stand.
import test from "node:test";
import assert from "node:assert/strict";
import { NEEDS_FAKE } from "./lib/ziel.mjs";
import { browser, act, waitScreen } from "./lib/grund.mjs";
import { turnLive } from "./lib/scenarios.mjs";

let b;
test.before(async () => { b = await browser(); });
test.after(async () => { await b.close(); });

const o = { view: "phone390", lang: "de", scheme: "light" };
const checked = (p) => p.locator('#dialog [role=radiogroup] >> nth=0').locator('[aria-checked="true"]').getAttribute("data-v");

test("zwei Tabs: einladen -> Karte wechseln -> gemeinsam aendern -> neue Partie im selben Raum", { skip: NEEDS_FAKE }, async () => {
  const { A, B, net } = await turnLive(b, o);
  const opens = () => net.wire.http.filter((x) => x.startsWith("POST /api/play/open")).length;
  const before = opens();
  // Gast wartet, Gastgeber geht zur naechsten Karte (hier wieder Bluff) und laedt zum Mitbauen ein
  await act(B.p, "again"); await waitScreen(B.p, "receive-hold");
  await act(A.p, "next-card"); await waitScreen(A.p, "shelf");
  await act(A.p, "open-bluff"); await waitScreen(A.p, "card-view");
  await act(A.p, "build"); await waitScreen(A.p, "card-customize-bubbles");
  await waitScreen(B.p, "receive-next"); await act(B.p, "accept"); await waitScreen(B.p, "card-customize-bubbles");
  await A.p.waitForTimeout(300);
  // Gastgeber aendert die Farbe, der Gast sieht dieselbe Wahl
  await A.p.locator('.bubble[data-for="farbe"]').click(); await A.p.locator('#dialog[data-part="farbe"]').waitFor();
  const cur = await checked(A.p);
  const vals = await A.p.locator('#dialog [role=radiogroup] >> nth=0').locator("[data-v]").evaluateAll((xs) => xs.map((x) => x.dataset.v));
  const pick = vals.find((v) => v !== cur);
  await A.p.locator('#dialog [role=radiogroup] >> nth=0').locator('[data-v="' + pick + '"]').click();
  await A.p.keyboard.press("Escape"); await A.p.locator("#dialog").waitFor({ state: "detached" });
  await B.p.waitForTimeout(500);
  await B.p.locator('.bubble[data-for="farbe"]').click(); await B.p.locator('#dialog[data-part="farbe"]').waitFor();
  assert.equal(await checked(B.p), pick, "Gast sieht die Aenderung des Gastgebers");
  await B.p.keyboard.press("Escape"); await B.p.locator("#dialog").waitFor({ state: "detached" });
  // Fertig: Gast wartet, Gastgeber startet; Gast sagt zu
  await act(B.p, "done"); await waitScreen(B.p, "receive-hold");
  await act(A.p, "done"); await waitScreen(A.p, "card-view");
  await act(A.p, "go");
  await waitScreen(B.p, "receive-next"); await act(B.p, "accept");
  await A.p.locator("main.s-card-play-turn, main.s-card-play-wait").waitFor(); await B.p.locator("main.s-card-play-turn, main.s-card-play-wait").waitFor();
  assert.equal(opens(), before, "keine neue Einladung");
  assert.ok(net.wire.dc.some((x) => String(x.s).includes('"t":"op"')), "Aenderung lief als t:op ueber den Datenkanal");
  assert.deepEqual([...A.errs, ...B.errs], []);
});
