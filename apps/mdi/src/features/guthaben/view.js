// Ansicht „Mein Guthaben“ und „Meine Auftraege“ (Teil konto-guthaben). Prueft die Antworten des Servers (Wrapper
// lib/duell-plan.mjs) und zeigt nur sie: ob gebaut werden darf, entscheidet der Server. Plaene erscheinen nur mit
// gueltigem Preis vom Server (planAus) und werden heute nicht gezeigt: keine Kauf-/Abo-Oberflaeche ohne Preis, Anbieter,
// AGB und Widerruf. Status als Icon + kurzes Wort, nie nur als Farbe. h, date kommen aus der Kernansicht (deps).
import { GUTHABEN_TEXTS } from "./texts.js";
import { ic as icon } from "./ic.js";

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
// Bedien-/Status-Icons nur ueber die eine Stelle ./ic.js (spaeter src/ui/icons.js); Emoji bleiben Inhalt
const ST_ICON = { bestaetigt: "orders", wartet: "pause", laeuft: "build", fertig: "check", gescheitert: "alert" };
const row = (h, key, name, num, word, extra = {}) => h("li", { key, class: "g-row", ...extra }, [icon(name), h("span", { class: "g-num" }, num === null ? "" : num), h("span", { class: "g-word" }, word)]);
/** -> [section, section]; ctx.gh: {} (laedt) | { ok: 1, plan: {status, body}, auftraege: {status, body} }.
 *  Wenig Text: Symbol + Zahl + 1-3 Woerter je Zeile. Keine Kauf- oder Abo-Oberflaeche (Preis, Anbieter, AGB und Widerruf
 *  fehlen); ein Plan, der per Gutschein gilt, wird nur genannt. */
export function guthabenSections(ctx, { h, date }) {
  const lang = ctx.lang === "en" ? "en" : "de", G = GUTHABEN_TEXTS[lang], st = ctx.gh || {};
  const d = (iso) => date(iso, lang);
  const kurz = (iso) => { try { return new Date(iso).toLocaleDateString(lang === "en" ? "en-GB" : "de-DE", { day: "numeric", month: "short" }); } catch (e) { return d(iso); } };
  const out = [h("h3", { class: "t-label g-h", id: "g-h", key: "gh" }, [icon("wallet"), G.h])];
  const busy = !st.ok, g = busy ? null : planAus(st.plan);
  if (busy) out.push(h("p", { role: "status", key: "gl" }, G.laden));
  else if (g.fehler) out.push(h("p", { class: "warn", role: "status", key: "gf", "data-g": g.fehler }, [icon("alert"), G.fehler]));
  else {
    const k = g.kontingent, rows = [];
    rows.push(row(h, "gk", "build", String(g.karten), G.karten, { "data-g": "karten", "aria-label": g.karten + " " + G.karten }));
    rows.push(row(h, "gq", "orders", k.rest + "/" + k.gesamt, k.art === "plan" ? (G.plan[g.plan.id] || g.plan.id) + " · " + G.monat : G.frei, { "data-g": "kontingent" }));
    if (g.guthaben > 0) rows.push(row(h, "gg", "wallet", String(g.guthaben), G.guthaben, { "data-g": "guthaben" }));
    if (g.plan.bis) rows.push(row(h, "gb", "check", null, G.bis + " " + d(g.plan.bis), { "data-g": "bis" }));
    else if (g.plan.abgelaufenAm) rows.push(row(h, "ga", "info", null, G.abgelaufen + " " + d(g.plan.abgelaufenAm), { "data-g": "abgelaufen" }));
    if (g.laufend > 0) rows.push(row(h, "glf", "build", g.laufend + "/" + g.max, G.laufend, { "data-g": "laufend" }));
    if (g.heuteVoll) rows.push(row(h, "gv", "pause", null, G.heuteVoll, { "data-g": "heute-voll" }));
    out.push(h("ul", { class: "g-rows", key: "gr" }, rows));
    if (g.karten === 0) out.push(h("p", { class: "hint strong", key: "gle", "data-g": "leer" }, g.gutschein ? G.leer : G.leer0));
  }
  const list = busy ? null : auftraegeAus(st.auftraege), aus = [h("h3", { class: "t-label g-h", id: "a-h", key: "ah" }, [icon("orders"), G.aH])];
  if (busy) aus.push(h("p", { role: "status", key: "al" }, G.laden));
  else if (!list) aus.push(h("p", { class: "warn", role: "status", key: "af" }, [icon("alert"), G.aFehler]));
  else if (!list.length) aus.push(h("p", { class: "hint", key: "an" }, G.aNone));
  else aus.push(h("ul", { class: "g-rows auftraege", key: "aul" }, list.map((a) => h("li", { key: a.auftrag, class: "g-row", "data-status": a.status }, [
    icon(ST_ICON[a.status]), h("span", { class: "g-word g-st" }, G.st[a.status]),
    h("span", { class: "g-titel" }, [a.titel || G.aOhne, a.kosten ? G.kosten[a.kosten] : "", a.gemeldet ? G.gemeldet : "", a.behalten ? G.behalten : "", a.at ? kurz(a.at) : ""].filter(Boolean).join(" · "))]))));
  return [h("section", { class: "guthaben", key: "guthaben", "aria-labelledby": "g-h" }, out), h("section", { class: "auftraege", key: "auftraege", "aria-labelledby": "a-h" }, aus)];
}
