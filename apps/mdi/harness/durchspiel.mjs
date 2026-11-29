// Durchspiel-Test im Browser fuer scripts/karte-pruefen.mjs --browser (Regel "durchspiel"):
// Start -> Spielen (Zug-Widgets ueber die sichtbare UI, sonst Skript-Eingaben aus einem festen Seed) -> Ende -> Teilen,
// bei 390 px (Telefon) und Desktop, ohne Konsolen-/Seitenfehler, ohne Verdeckung/Ueberlauf, axe ohne Befund, jeder
// Knopf auf der Buehne mit Namen und Symbol. Screenshots nach harness/berichte/<id>/ (gitignored).
// Nutzt die bestehenden e2e-Bausteine (test/e2e/lib/grund.mjs, z2.mjs); braucht dist/index.html (build).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ANSICHTEN = ["phone390", "desk1280"];
const SKRIPT_MS = Number(process.env.MDI_DURCHSPIEL_MS || 20000);
const ANSICHT_MS = Number(process.env.MDI_ANSICHT_MS || 90000);

/** Feste Skript-Eingaben (kein Math.random): mulberry32 aus der Karten-ID. */
function folge(id) {
  let a = 0x9e3779b9; for (const c of id) a = Math.imul(a ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Knoepfe auf der Buehne ohne Namen oder ohne Symbol (svg/img/canvas, Emoji im Text oder ::before-Inhalt). */
async function knopfBefunde(p) {
  return p.evaluate(() => {
    const out = [], stage = document.querySelector("#stage") || document.querySelector("main");
    for (const b of stage.querySelectorAll("button, [role=button]")) {
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || b.disabled) continue;
      const text = (b.innerText || "").trim(), name = (b.getAttribute("aria-label") || text || b.getAttribute("title") || "").trim();
      const before = getComputedStyle(b, "::before").content;
      const symbol = !!b.querySelector("svg, img, canvas") || /\p{Extended_Pictographic}/u.test(text) || (before && before !== "none" && before !== "normal" && before !== '""') || (text.length > 0 && text.length <= 2);
      if (!name) out.push("Knopf ohne Namen");
      else if (!symbol) out.push("Knopf ohne Symbol: " + name.slice(0, 30));
      if (Math.min(r.width, r.height) < 44) out.push("Tippflaeche < 44 px: " + name.slice(0, 30) + " (" + Math.round(r.width) + "x" + Math.round(r.height) + ")");
    }
    return [...new Set(out)];
  });
}

async function einLauf(b, id, view, dir, lib) {
  const { open, screen, act } = lib.grund, { openCard, startGame, playTurn, check } = lib.z2;
  const { cardOf } = lib.cards;
  const man = cardOf(id).manifest, bad = [], shot = async (p, n) => p.screenshot({ path: path.join(dir, view + "-" + n + ".png"), fullPage: false });
  const A = await open(b, { view, lang: "de" }), p = A.p;
  try {
    await openCard(p, id, (man.modes || []).includes("alone") ? "alone" : undefined);
    await shot(p, "1-start");
    await startGame(p);
    await shot(p, "2-spiel");
    const rnd = folge(id + view);
    let s = await screen(p), k = 0, knopf = new Set();
    // Zeitbudget je Ansicht fuer Skript-Eingaben (Echtzeit-Karten enden evtl. erst nach Minuten): danach "Ende nicht erreicht"
    const frist = Date.now() + SKRIPT_MS;
    for (let i = 0; i < 60 && s !== "card-play-over" && s !== "card-share"; i++) {
      if (s !== "card-play-turn" && s !== "card-play-cover" && Date.now() > frist) break;
      // Sichtschutz selbst bestaetigen: playTurn prueft nur den ersten Bildschirm, und der waere sonst der Sichtschutz
      if (s === "card-play-cover") { await act(p, "cover-ok"); await lib.z2.ready(p); s = await screen(p); continue; }
      if (s === "card-play-turn") {
        // jeden neuen Bildschirm (anderer Buehnentext) pruefen; playTurn spielt den Zug und bestaetigt Sichtschutze selbst
        let zuletzt = null;
        s = await playTurn(p, null, async (pg) => {
          const t = await pg.locator("#stage").innerText().catch(() => "");
          if (t !== zuletzt) { zuletzt = t; await check(pg, id + " Bildschirm " + (++k), bad); for (const x of await knopfBefunde(pg)) knopf.add(x); if (k <= 4) await shot(pg, "2-zug" + k); }
          return false;
        });
        continue;
      }
      // Echtzeit/sonst: Skript-Eingaben (Tippen auf die Buehne, Pfeile, Leertaste) aus der festen Folge
      const st = p.locator("#stage canvas, #stage").first(), box = await st.boundingBox();
      for (let j = 0; j < 20; j++) {
        const r = rnd();
        if (r < 0.5 && box) await p.mouse.click(box.x + box.width * rnd(), box.y + box.height * rnd());
        else await p.keyboard.press(["ArrowLeft", "ArrowRight", "ArrowUp", "Space"][Math.floor(rnd() * 4)]);
        await p.waitForTimeout(120);
      }
      s = await screen(p);
    }
    // Karten ohne Spiel (Gruss/Foto) enden direkt im Teilen-Bildschirm: das ist Ende + Teilen
    if (s === "card-share") { await check(p, id + " Teilen", bad); await shot(p, "4-teilen"); return { bad, errs: A.errs, knopf: [...knopf] }; }
    if (s !== "card-play-over") { bad.push("Ende nicht erreicht (zuletzt " + s + ")"); await shot(p, "3-kein-ende"); return { bad, errs: A.errs, knopf: [...knopf] }; }
    await check(p, id + " Ende", bad);
    await shot(p, "3-ende");
    if (!(await p.locator('[data-act="again"]').count())) bad.push("kein Nochmal-Knopf am Ende");
    // Teilen: am Ende (falls angeboten) bzw. als Link nach dem ersten Zug, wenn die Karte "link" kann
    const share = p.locator('[data-act="share"]');
    if (await share.count()) { await share.first().click(); await p.waitForTimeout(300); await shot(p, "4-teilen"); }
    else if ((man.modes || []).includes("link")) {
      await p.goto(p.url().split("#")[0]);
      await openCard(p, id, "link"); await startGame(p);
      const t = await playTurn(p);
      const link = (await p.locator("#linkfield").count()) ? await p.locator("#linkfield").inputValue() : "";
      if ((t !== "card-play-send" && t !== "card-play-over") || !link.includes("#")) bad.push("Teilen: kein Link nach dem ersten Zug (" + t + ")");
      await shot(p, "4-teilen");
    } else bad.push("Teilen: weder Teilen-Knopf am Ende noch Spielweise link");
    return { bad, errs: A.errs, knopf: [...knopf] };
  } catch (e) {
    await shot(p, "x-abbruch").catch(() => {});
    return { bad: [...bad, "Abbruch: " + String(e.message || e).split("\n")[0].slice(0, 160)], errs: A.errs, knopf: [] };
  } finally { await A.ctx.close(); }
}

/** Regel "durchspiel" fuer eine registrierte Karte. build: vorher dist/ neu bauen (die Karte muss im Build sein). */
export async function durchspiel(id, { build = true } = {}) {
  if (build) execFileSync(process.execPath, [path.join(ROOT, "scripts/build.js")], { cwd: ROOT, stdio: "ignore" });
  const dir = path.join(ROOT, "harness/berichte", id);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const lib = { grund: await import("../test/e2e/lib/grund.mjs"), z2: await import("../test/e2e/lib/z2.mjs"), cards: await import("../src/cards/index.js") };
  if (!process.env.PW_CHROME) {
    // Playwright-Version und geladener Browser passen nicht immer: dann ausdruecklich den neuesten Headless-Browser im Cache nennen
    const cache = path.join(process.env.HOME || "", "Library/Caches/ms-playwright");
    const shell = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().pop() : null;
    const bin = shell ? fs.readdirSync(path.join(cache, shell)).map((d) => path.join(cache, shell, d, "chrome-headless-shell")).find((f) => fs.existsSync(f)) : null;
    if (bin) { process.env.PW_CHROME = bin; console.error("durchspiel: PW_CHROME=" + bin); }
  }
  const b = await lib.grund.browser();
  const befund = [];
  try {
    for (const view of ANSICHTEN) {
      // hartes Zeitlimit je Ansicht (Widgets mit Mikrofon/Echtzeit koennen sonst endlos warten): Befund statt Haenger
      let uhr;
      const limit = new Promise((ok) => { uhr = setTimeout(() => ok({ bad: ["Zeitlimit " + ANSICHT_MS / 1000 + " s ueberschritten"], errs: [], knopf: [] }), ANSICHT_MS); });
      const r = await Promise.race([einLauf(b, id, view, dir, lib), limit]);
      clearTimeout(uhr);
      for (const x of [...r.bad, ...r.errs, ...r.knopf]) befund.push(view + ": " + x);
    }
  } finally { await b.close(); }
  fs.writeFileSync(path.join(dir, "befund.txt"), befund.length ? befund.join("\n") + "\n" : "ohne Befund\n");
  return { regel: "durchspiel", ok: !befund.length, info: (befund.length ? befund.slice(0, 4).join("; ") + (befund.length > 4 ? " (+" + (befund.length - 4) + ")" : "") + " – " : "") + "Screenshots: harness/berichte/" + id + "/" };
}
