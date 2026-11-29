// Guss A im echten Browser: jede neue Karte/Variante von Start bis Ende, Telefon (390 px, de) und Desktop (1280, en).
// Jeder Bildschirm: keine Verdeckung, axe 0, kein waagerechter Ueberlauf, keine Konsolenfehler. Bilder mit MDI_SHOTS=<Ordner>.
import test from "node:test";
import assert from "node:assert/strict";
import { browser, open, act, screen, waitScreen, shotsDir } from "./lib/grund.mjs";
import { startGame, openCard, playTurn, roundTrip, check, ready } from "./lib/z2.mjs";
import { pickMode } from "./lib/scenarios.mjs";

const LINK = ["zug-rad", "zug-linie", "zug-drei-emojis", "zug-hoeher", "zug-versteck"];
const DUELL = ["duell-elemente", "duell-snacks", "rap-toaster", "auktion-schatten", "auktion-geduld"];
let b;
test.before(async () => { b = await browser(); });
test.after(async () => { await b.close(); });
let n = 0;
async function shot(p, name) { const d = shotsDir(); if (d) await p.screenshot({ path: d + "/guss-a-" + String(++n).padStart(3, "0") + "-" + name + ".png", fullPage: true }); }

// Widgets ohne Standard-Treiber: touch (Zufall ziehen), nim (Pommes zweimal tippen, Bot antwortet)
async function special(p) {
  const st = p.locator("#stage");
  const fry = st.locator("button.fry:enabled");
  if (await fry.count()) { const f = fry.first(); await f.click(); await p.waitForTimeout(100); await st.locator("button.fry:enabled").first().click(); await p.waitForTimeout(900); return true; }
  if (await st.locator(".touchpad").count()) {
    const pick = st.locator("button.chip:not([data-act])");
    if (await pick.count()) { await pick.first().click(); await p.waitForTimeout(200); return true; }
  }
  return false;
}

for (const [view, lang] of [["phone390", "de"], ["desk1280", "en"]]) {
  const o = { view, lang, scheme: "light" };
  for (const id of LINK) {
    test(`${view}/${lang} ${id}: Link-Rundreise bis zum Ergebnis`, async () => {
      const A = await open(b, o), B = await open(b, o), bad = [];
      await openCard(A.p, id, "link", lang); await shot(A.p, `${id}-${view}-start`); await startGame(A.p);
      let k = 0;
      const r = await roundTrip(A, B, { onScreen: async (p) => { await check(p, id + " Zug " + (++k), bad); await shot(p, `${id}-${view}-zug${k}`); } });
      await check(r.end.p, id + " Ergebnis", bad); await shot(r.end.p, `${id}-${view}-ende`);
      assert.ok((await r.end.p.locator("#stage").innerText()).trim().length > 0, "Ergebnis steht da");
      assert.deepEqual(bad, []); assert.deepEqual([...A.errs, ...B.errs], []);
      await A.ctx.close(); await B.ctx.close();
    });
  }
  for (const id of ["raum-finger", "raum-pommes"]) {
    test(`${view}/${lang} ${id}: ein Geraet bis zum Ergebnis`, async () => {
      const A = await open(b, o), bad = [];
      await openCard(A.p, id, "alone", lang); await shot(A.p, `${id}-${view}-start`); await startGame(A.p);
      let k = 0, s;
      for (let i = 0; i < 40; i++) {
        s = await playTurn(A.p, async (p) => { await check(p, id + " Schritt " + (++k), bad); await shot(p, `${id}-${view}-s${k}`); }, special);
        if (s === "card-play-over") break;
      }
      assert.equal(s, "card-play-over");
      await check(A.p, id + " Ergebnis", bad); await shot(A.p, `${id}-${view}-ende`);
      assert.deepEqual(bad, []); assert.deepEqual(A.errs, []);
      await A.ctx.close();
    });
  }
  test(`${view}/${lang} duell-liest: Kartenansicht ohne Chip ohne Befund`, async () => {
    const A = await open(b, o), bad = [];
    await openCard(A.p, "duell-liest", null, lang); await check(A.p, "duell-liest Karte", bad); await shot(A.p, `duell-liest-${view}-start`);
    assert.deepEqual(bad, []); assert.deepEqual(A.errs, []); await A.ctx.close();
  });
  for (const v of DUELL) {
    test(`${view}/${lang} duell-liest/${v}: Chip waehlen, per Link bis zum Ergebnis`, async () => {
      const A = await open(b, o), B = await open(b, o), bad = [];
      await openCard(A.p, "duell-liest", null, lang);
      await act(A.p, "lv-var-" + v); await ready(A.p);
      assert.equal(await A.p.locator(`[data-act="lv-var-${v}"]`).getAttribute("aria-pressed"), "true");
      await pickMode(A.p, lang, "link");
      await check(A.p, v + " Karte", bad); await shot(A.p, `${v}-${view}-start`);
      await startGame(A.p);
      let k = 0;
      const r = await roundTrip(A, B, { onScreen: async (p) => { await check(p, v + " Zug " + (++k), bad); await shot(p, `${v}-${view}-zug${k}`); } });
      await check(r.end.p, v + " Ergebnis", bad); await shot(r.end.p, `${v}-${view}-ende`);
      assert.deepEqual(bad, []); assert.deepEqual([...A.errs, ...B.errs], []);
      await A.ctx.close(); await B.ctx.close();
    });
  }
  test(`${view}/${lang} kanal-geheim/kanal-emoji: Chip waehlen, Karte ohne Befund`, async () => {
    const A = await open(b, o), bad = [];
    await openCard(A.p, "kanal-geheim", null, lang);
    await act(A.p, "lv-var-kanal-emoji"); await ready(A.p);
    assert.match(await A.p.locator("main").innerText(), /🍕/);
    await check(A.p, "kanal-emoji Karte", bad); await shot(A.p, `kanal-emoji-${view}-start`);
    assert.deepEqual(bad, []); assert.deepEqual(A.errs, []);
    await A.ctx.close();
  });
}
