// „Mein Guthaben“ und „Meine Auftraege“ im Profil (Kern, bewusst klein: Budget 700 KiB): beim Oeffnen des Profils fragt
// die App den Server (Wrapper lib/duell-plan.mjs: GET /api/duell/plan und /plan/auftraege) und zeigt nur, was zurueckkam –
// keine Policy im Client. Pruefen und Anzeigen liegt im Teil "frei-ui" (src/features/guthaben/view.js, texts.js;
// eigener Teil kostete den Kern ~170 Byte Register).
import { partOf } from "../../gen/fparts.js";

const P = "frei-ui", U = "/api/duell/plan";
const laden = (ctx, ev, emit) => { emit({ type: "gh.get" }); return ctx.gh ? ctx : { ...ctx, gh: {} }; };
export const guthaben = {
  id: "guthaben",
  entry: { "inhalt.stil.start": ["ghL"] },
  // REDEEMED: nach dem Einloesen eines Gutscheins neu lesen (nur wenn das Profil schon gelesen hat)
  on: { inhalt: { GH: { actions: ["ghN"] }, REDEEMED: { cond: "ghD", actions: ["ghL"] } } },
  guards: { ghD: (ctx) => !!ctx.gh },
  actions: { ghL: laden, ghN: (ctx, ev) => ({ ...ctx, gh: { ok: 1, plan: ev.plan, auftraege: ev.auftraege } }) },
  effects: { "gh.get": (fx, { dispatch, api }) => { Promise.all([api.raw("GET", U), api.raw("GET", U + "/auftraege")]).then(([plan, auftraege]) => dispatch({ type: "GH", plan, auftraege })); } },
  needParts: (ev) => (ev.type === "STIL" ? [P] : [])
};
/** Abschnitte fuer das Profil (angemeldet) oder [] solange Teil/Daten fehlen. deps: { h, fmt, date } aus der Kernansicht. */
export const guthabenView = (ctx, deps) => (partOf(P) && ctx.gh ? partOf(P).guthabenSections(ctx, deps) : []);
