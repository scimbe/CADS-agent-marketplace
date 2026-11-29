// Guss-Karten C im echten Browser: jede neue Karte bei 390 px (de) und 1280 px (en) von der Kachel bis zum Ergebnis
// gespielt (allein, ein Geraet; bei mehreren Sitzen mit Sichtschutz). Kein Ueberlauf, keine Fehler, sauberes Ende.
// Mit MDI_SHOTS=<ordner> entstehen Bilder vom ersten Zug und vom Ergebnis.
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { browser, open, act, screen, waitScreen, noOverflow, shotsDir } from "./lib/grund.mjs";
import { pickMode } from "./lib/scenarios.mjs";

const KIDS = ["raum-dazu", "raum-groesser", "raum-farben", "raum-zaehlen"];
const CARDS = [...KIDS, "zug-schwarm", "zug-gleich", "zug-kette", "zug-huegel", "zug-vertrauen"];
let b;
test.before(async () => { b = await browser(); });
test.after(async () => { await b.close(); });

async function playThrough(p, id, view) {
  const dir = shotsDir(); let shot = false;
  for (let i = 0; i < 120; i++) {
    const s = await screen(p);
    if (s === "card-play-cover") { await act(p, "cover-ok"); continue; }
    if (s !== "card-play-turn") return s;
    assert.ok(await noOverflow(p), id + ": kein Ueberlauf im Zug");
    if (dir && !shot) { shot = true; await p.screenshot({ path: path.join(dir, id + "-" + view + "-zug.png"), fullPage: true }); }
    const go = p.locator('[data-act="go-step"]');
    // Verteilen (alloc): Plus reihum auf die Huegel, bis alle Figuren stehen, dann weiter
    if (await go.count()) {
      for (let k = 0; k < 12; k++) {
        const plus = p.locator(".choice .opt:not([disabled])", { hasText: /^\+$/ }), n = await plus.count();
        if (!n) break;
        await plus.nth((k + i) % n).click();
      }
      await go.click();
      continue;
    }
    await p.locator(".choice .opt").nth(i % 2).click();
  }
  return screen(p);
}

for (const [view, lang] of [["phone390", "de"], ["desk1280", "en"]]) {
  for (const id of CARDS) {
    test(view + "/" + lang + ": " + id + " von der Kachel bis zum Ergebnis", async () => {
      const A = await open(b, { view, lang });
      await act(A.p, "open-" + id);
      if (!KIDS.includes(id)) await pickMode(A.p, lang, "alone");
      await act(A.p, "go");
      assert.equal(await playThrough(A.p, id, view), "card-play-over");
      await waitScreen(A.p, "card-play-over");
      assert.ok((await A.p.locator(".t-big").first().textContent()).trim().length > 0, "Ergebnis steht da");
      assert.ok(await noOverflow(A.p), "kein Ueberlauf am Ende");
      const dir = shotsDir(); if (dir) await A.p.screenshot({ path: path.join(dir, id + "-" + view + "-ende.png"), fullPage: true });
      assert.deepEqual(A.errs, []);
      await A.ctx.close();
    });
  }
}
