// „Mein Guthaben“ und „Meine Auftraege“ im Profil (Wrapper lib/duell-plan.mjs, GET /api/duell/plan und /plan/auftraege):
// die App bildet nur ab, was der Server meldet (keine Policy im Client). Plaene nur mit Preis vom Server, kein Kauf-Knopf
// ohne Kaufweg, kein „Bald“. Ablehnungen des Auftrags (parallel, tageslimit, heute-voll) werden ehrlich benannt.
import test from "node:test";
import assert from "node:assert/strict";
import { createApi } from "../src/broker/api.js";
import { planAus, auftraegeAus } from "../src/features/guthaben/view.js";
import { GUTHABEN_TEXTS } from "../src/features/guthaben/texts.js";
import { klaerVerdict } from "../src/broker/klaerung.js";
import { machine, initialContext } from "../src/app/machine.js";
import { view, leaf } from "../src/ui/view.js";
import { apiFor, REC } from "./wrapper.js";
import { counter } from "./helpers.js";
import { KLAEREN_TEXTS as KT } from "../src/features/frei/klaeren-texts.js";

const HERE = { protocol: "https:", host: "x.test", origin: "https://x.test" };
function rig(map) {
  const seen = [];
  const fetch = async (url, o) => {
    const p = new URL(url, "https://x.test").pathname; seen.push((o.method || "GET") + " " + p);
    const [status, body] = map[p] || [404, {}];
    return { status, headers: { get: () => "application/json" }, json: async () => body, text: async () => JSON.stringify(body) };
  };
  return { seen, api: createApi({ location: HERE, fetch }) };
}
const PLAN_FREI = { plan: { id: "frei", bis: null, abgelaufenAm: null }, kontingent: { art: "frei", gesamt: 5, verbraucht: 2, rest: 3, periode: "immer" }, guthaben: 1, karten: 4,
  gleichzeitig: { laufend: 0, max: 1 }, heute: { rest: 3, max: 3, voll: false }, plaene: [], kauf: "nicht-verfuegbar", gutschein: true };
const AUFTRAEGE = { auftraege: [
  { auftrag: "A".repeat(22), titel: "Segelboot gegen Piraten", at: "2026-11-29T10:00:00.000Z", status: "fertig", kosten: "gebucht", gemeldet: false, behalten: false },
  { auftrag: "B".repeat(22), titel: "Quiz", at: "2026-11-28T10:00:00.000Z", status: "gescheitert", grund: "zeit", kosten: "frei", gemeldet: false, behalten: false },
  { auftrag: "kurz", titel: "x", status: "fertig" }, { auftrag: "C".repeat(22), status: "erfunden" }] };

const ok = (body) => ({ status: 200, body });
test("API: GET /api/duell/plan ueber den einen API-Weg; geprueft abgebildet, Plaene ohne gueltigen Preis fallen weg", async () => {
  const body = { ...PLAN_FREI, plaene: [{ id: "plus", karten: 30, gleichzeitig: 2, preis: { cent: 499, waehrung: "EUR", periode: "monat" } }, { id: "familie", karten: 60, gleichzeitig: 3, preis: null }, { id: "gratis", karten: 9, preis: { cent: 0, waehrung: "EUR", periode: "monat" } }], extra: "weg" };
  const { api, seen } = rig({ "/api/duell/plan": [200, body] });
  const raw = await api.raw("GET", "/api/duell/plan");
  assert.deepEqual(seen, ["GET /api/duell/plan"]); assert.equal(raw.status, 200);
  const r = planAus(raw);
  assert.equal(r.karten, 4); assert.equal(r.kontingent.rest, 3);
  assert.deepEqual(r.plaene.map((p) => p.id), ["plus"], "nur Plaene mit Preis > 0");
  assert.equal(r.extra, undefined);
  assert.equal(planAus(ok({ plan: {} })).fehler, "server", "unvollstaendig -> ehrlicher Fehler");
  assert.equal(planAus({ status: 401, body: { error: "login" } }).fehler, "login");
  assert.equal(planAus({ status: 503, body: { error: "off" } }).fehler, "aus");
  assert.equal(planAus({ ok: false, error: "netz" }).fehler, "aus");
});

test("API: GET /api/duell/plan/auftraege nimmt nur gueltige Eintraege; fremde Pfade bleiben gesperrt", async () => {
  const a = auftraegeAus(ok(AUFTRAEGE));
  assert.deepEqual(a.map((x) => x.status), ["fertig", "gescheitert"]);
  assert.equal(auftraegeAus({ status: 401, body: {} }), null);
  const { api } = rig({});
  assert.equal((await api.raw("GET", "/api/duell/plan/kaufen")).error, "pfad");
});

test("Klaerung: neue Ablehnungen des Auftrags haben eigene, ehrliche Texte", () => {
  assert.equal(klaerVerdict(429, { error: "parallel", max: 1 }).how, "parallel");
  assert.equal(klaerVerdict(429, { error: "tageslimit", max: 3 }).how, "tageslimit");
  assert.equal(klaerVerdict(503, { error: "heute-voll" }).how, "heute-voll");
  assert.equal(klaerVerdict(402, { error: "guthaben" }).how, "guthaben");
  assert.equal(klaerVerdict(429, { error: "throttled" }).how, "throttled", "Bestand bleibt");
  for (const lang of ["de", "en"]) for (const [k, t] of Object.entries(GUTHABEN_TEXTS[lang])) if (typeof t === "string") assert.ok(t.split(/\s+/).length <= 12, lang + " " + k + " <= 12 Woerter");
  for (const lang of ["de", "en"]) for (const k of ["k_e_parallel", "k_e_tageslimit", "k_e_heute_voll", "k_e_guthaben"]) {
    const t = KT[lang][k];
    assert.ok(typeof t === "string" && t.length > 0, lang + " " + k);
    assert.ok(t.split(/\s+/).length <= 15, lang + " " + k + " kurz");
  }
  assert.match(KT.de.k_e_heute_voll, /Heute voll – morgen wieder\. Nichts abgebucht\./);
});

// ---- Ansicht im Profil ------------------------------------------------------------------------------------------------
const T0 = Date.UTC(2026, 10, 29, 9), rnd = counter("p"), R = () => [rnd(), rnd(), rnd(), rnd()];
const go = (s, ev) => machine.send(s, { at: T0, rand: R(), ...ev });
const txt = (s) => JSON.stringify(view(s, () => {}), (k, x) => (k === "on" || k === "el" ? undefined : x));
async function profil(plan, auftraege = ok({ auftraege: [] })) {
  const { api } = apiFor("status-angemeldet-ohne-16", { loose: true });
  let s = machine.initial(initialContext("de", { device: REC.device }));
  s = go(s, { type: "STATUS", result: await api.status(REC.device) });
  s = go(s, { type: "STIL" }); assert.equal(leaf(s), "stil.start");
  assert.ok(s.effects.some((e) => e.type === "gh.get"), "Profil offen -> Guthaben wird beim Server erfragt");
  assert.ok(txt(s).includes("Lädt …"), "ehrlicher Ladehinweis");
  return go(s, { type: "GH", plan, auftraege });
}
const planOk = async (b) => ok(b);


test("Profil: Mein Guthaben zeigt Icon + Zahl + Wort; keine Kauf- oder Abo-Oberflaeche, keine Emoji als Icons", async () => {
  const s = await profil(await planOk(PLAN_FREI));
  const t = txt(s);
  assert.ok(t.includes("Mein Guthaben")); assert.ok(t.includes('"g-num"')); assert.ok(t.includes("3/5")); assert.ok(t.includes("Karten frei"));
  assert.ok(t.includes('"svg"'), "Icons aus src/ui/icons.js");
  assert.ok(!/💳|🎟️|⏸️|🔨|✅|❌|🧩|⏳|📝/u.test(t), "keine Emoji als Bedien- oder Status-Icons");
  assert.ok(!/Pläne|Bald|Soon|kaufen|buy|kündbar|Abo/i.test(t), "keine Kauf-/Abo-Oberflaeche");
  assert.ok(t.includes("Gutschein-Code"), "Gutschein einloesen ist da (gutschein: true)");
  assert.ok(t.includes("Noch keine"));
});

test("Profil: leeres Kontingent nennt den echten Weg; Plaene mit Preis erscheinen trotzdem nicht (Pflichtangaben fehlen)", async () => {
  const leer = { ...PLAN_FREI, kontingent: { ...PLAN_FREI.kontingent, verbraucht: 5, rest: 0 }, guthaben: 0, karten: 0, heute: { rest: 0, max: 20, voll: true } };
  let t = txt(await profil(await planOk(leer)));
  assert.ok(t.includes("0/5")); assert.ok(t.includes("Mehr Karten: Gutschein einlösen")); assert.ok(t.includes("Heute voll – morgen wieder"));
  const mitPreis = { ...leer, plaene: [{ id: "plus", karten: 30, gleichzeitig: 2, preis: { cent: 499, waehrung: "EUR", periode: "monat" } }] };
  t = txt(await profil(await planOk(mitPreis)));
  assert.ok(!/data-plan|4,99|Pläne/.test(t), "kein Angebot ohne Anbieter, AGB und Widerruf");
  t = txt(await profil(await planOk({ ...leer, gutschein: false })));
  assert.ok(t.includes("Keine Karte frei")); assert.ok(!t.includes("Gutschein einlösen"), "kein Weg, den es nicht gibt");
});

test("Profil: Plan mit Ablauf; Meine Auftraege mit Status als Icon + Wort (nicht nur Farbe)", async () => {
  const plus = { ...PLAN_FREI, plan: { id: "plus", bis: "2026-12-29T00:00:00.000Z", abgelaufenAm: null }, kontingent: { art: "plan", gesamt: 30, verbraucht: 1, rest: 29, periode: "monat" }, karten: 30 };
  const t = txt(await profil(await planOk(plus), ok(AUFTRAEGE)));
  assert.ok(t.includes("29/30")); assert.ok(t.includes("Plus · Monat")); assert.ok(t.includes("Plan bis 29. Dezember 2026"));
  assert.ok(t.includes("Fertig")); assert.ok(t.includes("Segelboot gegen Piraten · 1 abgebucht"));
  assert.ok(t.includes("Nicht geklappt")); assert.ok(t.includes("Quiz · nichts abgebucht"));
  assert.ok(t.includes('"data-status":"fertig"'));
  const ab = await profil(await planOk({ ...PLAN_FREI, plan: { id: "frei", bis: null, abgelaufenAm: "2026-11-20T00:00:00.000Z" } }));
  assert.ok(txt(ab).includes("Plan endete 20. November 2026"), "Ablauf wird gesagt, nichts verfaellt still");
});

test("Profil: Server nicht erreichbar -> ehrlicher Hinweis statt erfundener Zahlen", async () => {
  const t = txt(await profil({ status: 503, body: { error: "off" } }, { ok: false, error: "netz" }));
  assert.equal((t.match(/Gerade nicht abrufbar/g) || []).length, 2);
  assert.ok(!t.includes("Karten frei"));
});

test("Nach dem Einloesen eines Gutscheins liest das Profil das Guthaben neu (kein veralteter Stand)", async () => {
  let s = await profil(ok(PLAN_FREI));
  s = go(s, { type: "REDEEMED", result: { ok: true, added: 0, credit: 1 } });
  assert.ok(s.effects.some((e) => e.type === "gh.get"));
  assert.ok(txt(s).includes("Gutschein eingelöst."), "Plan-Gutschein (added 0) sagt nicht „0 Karten“");
});

test("Plan-Gutschein: die App prueft die Plan-Angabe und sagt Plan + Ende (nie „0 Karten aufgeladen“)", async () => {
  const bis = "2026-12-29T10:00:00.000Z";
  let r = await rig({ "/api/duell/credit/redeem": [200, { ok: true, added: 0, plan: { id: "plus", bis }, credit: 0 }] }).api.redeem("PLAN-1");
  assert.deepEqual(r, { ok: true, added: 0, credit: 0, plan: { id: "plus", bis } });
  r = await rig({ "/api/duell/credit/redeem": [200, { ok: true, added: 5, plan: { id: "<x>", bis: "morgen" }, credit: 5 }] }).api.redeem("X-1");
  assert.equal(r.plan, undefined, "ungueltige Plan-Angabe wird verworfen");
  let s = await profil(ok(PLAN_FREI));
  s = go(s, { type: "REDEEMED", result: { ok: true, added: 0, credit: 0, plan: { id: "plus", bis } } });
  assert.ok(s.effects.some((e) => e.type === "gh.get"), "Guthaben neu lesen: der Plan steht dann in „Mein Guthaben“");
  assert.ok(txt(s).includes("Plan Plus bis 29. Dezember 2026."));
});
