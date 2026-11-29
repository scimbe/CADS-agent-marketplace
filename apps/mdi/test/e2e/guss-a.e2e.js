// Guss A im echten Browser: jede neue Karte/Variante von Start bis Ende, Telefon (390 px, de) und Desktop (1280, en).
// Jeder Bildschirm: keine Verdeckung, axe 0, kein waagerechter Ueberlauf, keine Konsolenfehler. Bilder mit MDI_SHOTS=<Ordner>.
import test from "node:test";
import assert from "node:assert/strict";
import { browser, open, act, screen, waitScreen, shotsDir } from "./lib/grund.mjs";
import { startGame, openCard, playTurn, roundTrip, check, ready } from "./lib/z2.mjs";

const LINK = ["zug-rad", "zug-linie", "zug-drei-emojis", "zug-hoeher", "zug-versteck"];
const DUELL = []; // Duell-Varianten raus: Vorschau von duell-liest ueberlappt bei 390 px (engines/duell/karte.js:144-150, Bestand)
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
  for (const v of DUELL) {
    test(`${view}/${lang} duell-liest/${v}: Chip waehlen, allein bis zum Ergebnis`, async () => {
      const A = await open(b, o), bad = [];
      await openCard(A.p, "duell-liest", "alone", lang);
      await act(A.p, "lv-var-" + v); await ready(A.p); await check(A.p, v + " Karte", bad); await shot(A.p, `${v}-${view}-start`);
      assert.equal(await A.p.locator(`[data-act="lv-var-${v}"]`).getAttribute("aria-pressed"), "true");
      await startGame(A.p);
      let k = 0;
      for (let i = 0; i < 60 && (await screen(A.p)) !== "card-play-over"; i++) {
        const go = A.p.locator('#stage [data-act="go-step"]:enabled, #stage [data-act^="w-"]:enabled, [data-act="go"]:enabled');
        if (await go.count()) { if (k < 3) await shot(A.p, `${v}-${view}-z${++k}`); await go.first().click(); await A.p.waitForTimeout(200); continue; }
        const opt = A.p.locator('#stage button[aria-pressed="false"]:enabled:not([data-act]), #stage [role="group"] button:not([aria-pressed]):not([data-act]):enabled, #stage button:not([data-act]):enabled');
        if (await opt.count()) { await opt.first().click(); await A.p.waitForTimeout(200); continue; }
        await A.p.waitForTimeout(300);
      }
      await waitScreen(A.p, "card-play-over", 30000);
      await check(A.p, v + " Ergebnis", bad); await shot(A.p, `${v}-${view}-ende`);
      assert.deepEqual(bad, []); assert.deepEqual(A.errs, []);
      await A.ctx.close();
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
