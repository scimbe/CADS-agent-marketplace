// Mein Guthaben / Meine Auftraege im Profil (Wrapper lib/duell-plan.mjs) gegen den falschen Wrapper: Icon + Zahl + Wort,
// Status als Icon + Wort, keine Kauf-/Abo-Oberflaeche, kein waagerechter Ueberlauf, axe, bei 390 px und am Desktop.
import nodeTest from "node:test";
import { fakeOnly } from "./lib/ziel.mjs";
const test = fakeOnly(nodeTest);
import assert from "node:assert/strict";
import { browser, VIEWS, act, axe, noOverflow, shotsDir } from "./lib/grund.mjs";
import { fakeWrapper, APP } from "./lib/fakewrapper.mjs";

let b;
test.before(async () => { b = await browser(); });
test.after(async () => { await b.close(); });

const AUFTRAEGE = [
  { auftrag: "A".repeat(22), titel: "Segelboot gegen Piraten mit einem recht langen Titel", at: "2026-11-28T10:00:00.000Z", status: "fertig", kosten: "gebucht", gemeldet: false, behalten: false },
  { auftrag: "B".repeat(22), titel: "Quiz", at: "2026-11-27T10:00:00.000Z", status: "gescheitert", kosten: "frei", gemeldet: false, behalten: false },
  { auftrag: "C".repeat(22), titel: "Wasserbomben", at: "2026-11-29T09:00:00.000Z", status: "laeuft", kosten: "vorgemerkt", gemeldet: false, behalten: false }];

for (const view of ["phone390", "desk1280"]) test("Profil " + view + ": Mein Guthaben und Meine Auftraege", async () => {
  const fw = fakeWrapper(), found = [];
  fw.state.auftraege = AUFTRAEGE;
  const ctx = await b.newContext({ ...VIEWS[view], locale: "de-DE" });
  ctx.setDefaultTimeout(15000);
  await fw.attach(ctx);
  const p = await ctx.newPage(), errs = [];
  p.on("pageerror", (e) => errs.push("pageerror " + e));
  await p.goto(APP + "/duell");
  await p.locator("header.bar").waitFor();
  await act(p, "stil");
  await p.locator("#k-age16").check();
  await act(p, "login");
  await p.locator('section.konto[data-konto="angemeldet"]').waitFor();
  await p.locator('section.guthaben [data-g="kontingent"]').waitFor();
  assert.match(await p.locator('section.guthaben [data-g="kontingent"]').innerText(), /3\/5\s*frei/);
  assert.equal(await p.locator("section.guthaben svg.ic").count() > 0, true, "Icons aus src/ui/icons.js");
  assert.match(await p.locator('section.auftraege [data-status="fertig"]').innerText(), /Fertig/);
  assert.equal(await p.getByText(/kaufen|Abo|Pläne/).count(), 0, "keine Kauf-/Abo-Oberflaeche");
  const num = await p.locator(".g-num").first().evaluate((e) => getComputedStyle(e).fontVariantNumeric);
  assert.match(num, /tabular-nums/);
  found.push(...(await axe(p, "guthaben-" + view)));
  if (!(await noOverflow(p))) found.push(view + ": waagerechter Ueberlauf");
  const d = shotsDir();
  await p.locator("section.guthaben").scrollIntoViewIfNeeded();
  if (d) await p.screenshot({ path: d + "/guthaben-" + view + ".png", fullPage: true });
  assert.deepEqual(found, []); assert.deepEqual(errs, []);
  await ctx.close();
});
