// Ansicht „Mein Guthaben“ und „Meine Auftraege“ (Teil konto-guthaben). Prueft die Antworten des Servers (Wrapper
// lib/duell-plan.mjs) und zeigt nur sie: ob gebaut werden darf, entscheidet der Server. Plaene erscheinen nur mit
// gueltigem Preis vom Server, als ruhige Liste; einen Kauf-Knopf gibt es nicht (kein Kaufweg, kein „Bald“, kein toter
// Knopf). Status als Text mit Bild, nie nur als Farbe. h, fmt, date kommen aus der Kernansicht (deps).
import { GUTHABEN_TEXTS } from "./texts.js";

const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const int = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : null);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const isoOr = (x) => (typeof x === "string" && ISO.test(x) ? x : null);
const PLAN_ID = /^[a-z][a-z0-9-]{1,23}$/;
const AUFTRAG_ST = ["bestaetigt", "wartet", "laeuft", "fertig", "gescheitert"];

/** {status, body} von GET /api/duell/plan -> geprueftes Bild | { fehler } */
export function planAus(r) {
  if (!r || r.status !== 200) return { fehler: r && r.status === 401 ? "login" : "aus" };
  const b = isObj(r.body) ? r.body : {}, k = isObj(b.kontingent) ? b.kontingent : null, g = isObj(b.gleichzeitig) ? b.gleichzeitig : {}, t = isObj(b.heute) ? b.heute : {};
  const p = isObj(b.plan) && PLAN_ID.test(String(b.plan.id)) ? { id: b.plan.id, bis: isoOr(b.plan.bis), abgelaufenAm: isoOr(b.plan.abgelaufenAm) } : null;
  if (!p || !k || !["frei", "plan"].includes(k.art) || int(k.gesamt) === null || int(k.rest) === null || int(b.guthaben) === null || int(b.karten) === null) return { fehler: "server" };
  const plaene = (Array.isArray(b.plaene) ? b.plaene : []).filter((x) => isObj(x) && PLAN_ID.test(String(x.id)) && int(x.karten) !== null && isObj(x.preis) && int(x.preis.cent) > 0 && /^[A-Z]{3}$/.test(String(x.preis.waehrung)) && x.preis.periode === "monat")
    .slice(0, 6).map((x) => ({ id: x.id, karten: x.karten, preis: { cent: x.preis.cent, waehrung: x.preis.waehrung } }));
  return { plan: p, kontingent: { art: k.art, gesamt: k.gesamt, rest: k.rest }, guthaben: b.guthaben, karten: b.karten,
    laufend: int(g.laufend) || 0, max: int(g.max) || 1, heuteVoll: t.voll === true, plaene, gutschein: b.gutschein === true };
}
/** {status, body} von GET /api/duell/plan/auftraege -> [auftrag] | null */
export function auftraegeAus(r) {
  const list = r && r.status === 200 && isObj(r.body) && Array.isArray(r.body.auftraege) ? r.body.auftraege : null;
  if (!list) return null;
  return list.filter((a) => isObj(a) && /^[A-Za-z0-9_-]{22}$/.test(String(a.auftrag)) && AUFTRAG_ST.includes(a.status)).slice(0, 50).map((a) => ({
    auftrag: a.auftrag, titel: typeof a.titel === "string" ? a.titel.slice(0, 80) : "", at: isoOr(a.at), status: a.status,
    kosten: ["vorgemerkt", "gebucht", "frei"].includes(a.kosten) ? a.kosten : null, gemeldet: a.gemeldet === true, behalten: a.behalten === true }));
}
function preis(p, lang) {
  try { return new Intl.NumberFormat(lang === "en" ? "en-GB" : "de-DE", { style: "currency", currency: p.waehrung }).format(p.cent / 100); } catch (e) { return (p.cent / 100).toFixed(2) + " " + p.waehrung; }
}
/** -> [section, section]; ctx.gh: {} (laedt) | { ok: 1, plan: {status, body}, auftraege: {status, body} } */
export function guthabenSections(ctx, { h, fmt, date }) {
  const lang = ctx.lang === "en" ? "en" : "de", G = GUTHABEN_TEXTS[lang], st = ctx.gh || {};
  const name = (id) => G.plan[id] || id, d = (iso) => date(iso, lang);
  const out = [h("h3", { class: "t-label", id: "g-h", key: "gh" }, G.h)];
  const busy = !st.ok, g = busy ? null : planAus(st.plan);
  if (busy) out.push(h("p", { role: "status", key: "gl" }, G.laden));
  else if (g.fehler) out.push(h("p", { class: "warn", role: "status", key: "gf", "data-g": g.fehler }, G.fehler));
  else {
    const k = g.kontingent;
    out.push(h("p", { class: "meter strong", key: "gk", "data-g": "karten" }, g.karten === 0 ? G.karten0 : g.karten === 1 ? G.karten1 : fmt(G.karten, { n: g.karten })));
    out.push(h("p", { class: "meter", key: "gq", "data-g": "kontingent" }, k.art === "plan" ? fmt(G.planMonat, { p: name(g.plan.id), r: k.rest, m: k.gesamt }) : fmt(G.frei, { r: k.rest, m: k.gesamt })));
    if (g.guthaben > 0) out.push(h("p", { class: "meter", key: "gg" }, fmt(G.guthaben, { n: g.guthaben })));
    if (g.plan.bis) out.push(h("p", { class: "hint", key: "gb" }, fmt(G.bis, { d: d(g.plan.bis) })));
    else if (g.plan.abgelaufenAm) out.push(h("p", { class: "hint", key: "ga" }, fmt(G.abgelaufen, { d: d(g.plan.abgelaufenAm) })));
    if (g.laufend > 0) out.push(h("p", { class: "hint", key: "glf" }, fmt(G.laufend, { n: g.laufend, m: g.max })));
    if (g.heuteVoll) out.push(h("p", { class: "hint strong", key: "gv", "data-g": "heute-voll" }, G.heuteVoll));
    if (g.karten === 0) out.push(h("p", { class: "hint strong", key: "gle", "data-g": "leer" }, g.plaene.length ? G.leerPlan : G.leer));
    if (g.plaene.length) {
      out.push(h("h4", { class: "t-label", key: "gph" }, G.plaeneH));
      out.push(h("ul", { class: "why", key: "gp" }, g.plaene.map((p) => h("li", { key: p.id, "data-plan": p.id }, fmt(G.planZeile, { p: name(p.id), k: p.karten, preis: preis(p.preis, lang) })))));
      out.push(h("p", { class: "hint", key: "gpw" }, G.planWeg));
    }
  }
  const list = busy ? null : auftraegeAus(st.auftraege), aus = [h("h3", { class: "t-label", id: "a-h", key: "ah" }, G.aH)];
  if (busy) aus.push(h("p", { role: "status", key: "al" }, G.laden));
  else if (!list) aus.push(h("p", { class: "warn", role: "status", key: "af" }, G.aFehler));
  else if (!list.length) aus.push(h("p", { class: "hint", key: "an" }, G.aNone));
  else aus.push(h("ul", { class: "why auftraege", key: "aul" }, list.map((a) => h("li", { key: a.auftrag, "data-status": a.status },
    [a.titel || G.aOhne, G.st[a.status], a.kosten ? G.kosten[a.kosten] : "", a.gemeldet ? G.gemeldet : "", a.behalten ? G.behalten : "", a.at ? d(a.at) : ""].filter(Boolean).join(" · ")))));
  return [h("section", { class: "guthaben", key: "guthaben", "aria-labelledby": "g-h" }, out), h("section", { class: "auftraege", key: "auftraege", "aria-labelledby": "a-h" }, aus)];
}
