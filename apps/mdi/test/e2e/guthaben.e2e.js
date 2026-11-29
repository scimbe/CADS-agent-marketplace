// Mein Guthaben / Meine Auftraege im Profil (Wrapper lib/duell-plan.mjs) gegen den falschen Wrapper, bei 390 px und 1280 px,
// in den Zustaenden voll, leer, laedt und Fehler: Icon + Zahl + Wort, Status als Icon + Wort (keine Emoji als Icons),
// tabular-nums, keine Kauf-/Abo-Oberflaeche, kein waagerechter Ueberlauf, axe. Bildschirmfotos mit MDI_SHOTS.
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
const LEER = { plan: { id: "frei", bis: null, abgelaufenAm: null }, kontingent: { art: "frei", gesamt: 5, verbraucht: 5, rest: 0, periode: "immer" }, guthaben: 0, karten: 0,
  gleichzeitig: { laufend: 0, max: 1 }, heute: { rest: 3, max: 3, voll: true }, plaene: [], kauf: "nicht-verfuegbar", gutschein: true };
const EMOJI = /💳|🎟️|⏸️|🔨|✅|❌|🧩|⏳|📝/u;

async function profil(view, set) {
  const fw = fakeWrapper(), found = [];
  set(fw.state);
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
  return { fw, ctx, p, errs, found };
}
async function fertig(r, view, name) {
  r.found.push(...(await axe(r.p, name + "-" + view)));
  if (!(await noOverflow(r.p))) r.found.push(view + ": waagerechter Ueberlauf");
  assert.doesNotMatch(await r.p.locator("section.konto").innerText(), EMOJI, "keine Emoji als Status- oder Bedien-Icons");
  assert.equal(await r.p.getByText(/kaufen|Abo|Pläne|kündbar/).count(), 0, "keine Kauf-/Abo-Oberflaeche");
  const d = shotsDir();
  if (d) { await r.p.locator("section.guthaben").scrollIntoViewIfNeeded(); await r.p.screenshot({ path: d + "/guthaben-" + name + "-" + view + ".png", fullPage: true }); }
  assert.deepEqual(r.found, []); assert.deepEqual(r.errs, []);
  await r.ctx.close();
}

for (const view of ["phone390", "desk1280"]) {
  test("Profil " + view + ": voll – Icon + Zahl + Wort, Auftraege mit Status als Icon + Wort", async () => {
    const r = await profil(view, (S) => { S.auftraege = AUFTRAEGE; });
    await r.p.locator('section.guthaben [data-g="kontingent"]').waitFor();
    assert.match(await r.p.locator('section.guthaben [data-g="kontingent"]').innerText(), /3\/5\s*frei/);
    assert.ok((await r.p.locator("section.guthaben svg.ic").count()) >= 3, "Icons ueber die eine Icon-Stelle");
    assert.match(await r.p.locator('section.auftraege [data-status="fertig"]').innerText(), /Fertig/);
    assert.match(await r.p.locator('section.auftraege [data-status="gescheitert"]').innerText(), /Nicht geklappt/);
    assert.match(await r.p.locator(".g-num").first().evaluate((e) => getComputedStyle(e).fontVariantNumeric), /tabular-nums/);
    await fertig(r, view, "voll");
  });
  test("Profil " + view + ": leer – 0/5, Heute voll, echter Weg Gutschein, keine Auftraege", async () => {
    const r = await profil(view, (S) => { S.plan = LEER; });
    await r.p.locator('section.guthaben [data-g="leer"]').waitFor();
    assert.match(await r.p.locator('section.guthaben [data-g="kontingent"]').innerText(), /0\/5/);
    assert.match(await r.p.locator('[data-g="heute-voll"]').innerText(), /Heute voll/);
    assert.match(await r.p.locator('[data-g="leer"]').innerText(), /Gutschein einlösen/);
    assert.match(await r.p.locator("section.auftraege").innerText(), /Noch keine/);
    await fertig(r, view, "leer");
  });
  test("Profil " + view + ": laedt, dann Fehler – ehrlicher Hinweis statt Zahlen", async () => {
    const r = await profil(view, (S) => { S.planWait = 1500; S.planStatus = 503; });
    await r.p.locator("section.guthaben [role=status]").filter({ hasText: "Lädt" }).waitFor();
    const d = shotsDir(); if (d) await r.p.screenshot({ path: d + "/guthaben-laedt-" + view + ".png", fullPage: true });
    await r.p.locator('section.guthaben [data-g="aus"]').waitFor();
    assert.match(await r.p.locator("section.auftraege").innerText(), /Gerade nicht abrufbar/);
    assert.equal(await r.p.locator(".g-num").count(), 0, "keine erfundenen Zahlen");
    await fertig(r, view, "fehler");
  });
}
