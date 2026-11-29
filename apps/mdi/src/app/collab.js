// „Zusammen bauen“ (Strang kanal, Logik aus Ansatz 1 uebernommen): Kartenparameter gemeinsam
// aendern, ohne DOM und ohne Transport. Reine Funktionen ueber reine Daten, damit der Zustand in der Statechart liegt.
// Konvergenz: je Feld gewinnt der letzte Schreiber nach (lamport, actor); Zuruecksetzen ist ein Grabstein mit Stempel,
// der nur von einem spaeteren Schreiben ueberholt wird. Jede Op ist idempotent, daher ist der volle Stand jederzeit sendbar.
// Alles von aussen ist unvertraut: Form und Stempel prueft dieses Modul, ob Schluessel und Wert zur Karte passen, prueft
// der Aufrufer (accept). Fotos und Geheimnisse gehoeren nicht hierher (Aufrufer laesst nur reisende Felder zu).

export const MAX_CLOCK = 2147483647;
export const MAX_JUMP = 1000000;     // ein Partner kann die Uhr nicht beliebig weit vorstellen
// Fremde Stempel enden hier, eigene duerfen weiter: so gewinnt die eigene Aenderung auch gegen eine aufgeblasene Uhr.
export const PEER_MAX = 1000000;
export const ACTOR = /^[a-z0-9]{4,12}$/;
export const KEY = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/** Leerer Stand fuer einen Teilnehmer. */
export function init(actor) {
  if (typeof actor !== "string" || !ACTOR.test(actor)) throw new Error("collab: actor");
  return { actor, clock: 0, fields: {} };
}
const wins = (l, a, cur) => !cur || l > cur.l || (l === cur.l && a > cur.a);
const tick = (st) => Math.min(MAX_CLOCK, st.clock + 1);

/** Eigene Aenderung: value undefined/null setzt zurueck (Grabstein). Liefert neuen Stand und die Op zum Senden. */
export function local(st, key, value) {
  const l = tick(st), a = st.actor;
  const del = value === undefined || value === null;
  const op = del ? ["d", key, l, a] : ["f", key, value, l, a];
  return { st: { ...st, clock: l, fields: { ...st.fields, [key]: del ? { d: true, l, a } : { v: value, l, a } } }, op };
}
/** Startpunkt aus vorhandenen Werten (Gastgeber): jedes Feld eine eigene Op. */
export function seed(st, values) {
  let s = st;
  for (const k of Object.keys(values).sort()) s = local(s, k, values[k]).st;
  return s;
}
function okStamp(st, l, a) { return Number.isInteger(l) && l >= 1 && l <= PEER_MAX && l <= st.clock + MAX_JUMP && typeof a === "string" && ACTOR.test(a); }

/**
 * Fremde Op anwenden. accept(key, value|undefined) prueft Schluessel und Wert fuer die Karte (undefined = Zuruecksetzen).
 * @returns {{st:object, ok:boolean, changed:boolean}} ok=false: Op ungueltig (Aufrufer meldet ehrlich, verschluckt nicht)
 */
export function apply(st, op, accept) {
  if (!Array.isArray(op)) return { st, ok: false, changed: false };
  const kind = op[0], key = op[1];
  if (typeof key !== "string" || !KEY.test(key)) return { st, ok: false, changed: false };
  let e;
  if (kind === "f" && op.length === 5) { if (!okStamp(st, op[3], op[4]) || !accept(key, op[2])) return { st, ok: false, changed: false }; e = { v: op[2], l: op[3], a: op[4] }; }
  else if (kind === "d" && op.length === 4) { if (!okStamp(st, op[2], op[3]) || !accept(key, undefined)) return { st, ok: false, changed: false }; e = { d: true, l: op[2], a: op[3] }; }
  else return { st, ok: false, changed: false };
  const clock = Math.max(st.clock, e.l);
  if (!wins(e.l, e.a, st.fields[key])) return { st: { ...st, clock }, ok: true, changed: false };
  return { st: { ...st, clock, fields: { ...st.fields, [key]: e } }, ok: true, changed: true };
}
/** Alle Ops des Stands (voller Abgleich, z. B. wenn der Partner dazukommt). */
export function ops(st) {
  return Object.keys(st.fields).sort().map((k) => { const e = st.fields[k]; return e.d ? ["d", k, e.l, e.a] : ["f", k, e.v, e.l, e.a]; });
}
/** Werte auf Basis base: geschriebene Felder ersetzen, Grabsteine setzen auf base0 (Standard) zurueck. */
export function values(st, base, base0 = {}) {
  const out = { ...base };
  for (const [k, e] of Object.entries(st.fields)) { if (e.d) { if (k in base0) out[k] = base0[k]; else delete out[k]; } else out[k] = e.v; }
  return out;
}
/** Ops in Nachrichten mit hoechstens maxBytes JSON (Live-Kanal: 4 KB je Nachricht). Eine zu grosse Op allein ist ein Fehler. */
export function chunk(list, maxBytes = 3500, maxOps = 32) {
  const out = []; let cur = [], size = 0;
  for (const op of list) {
    const n = JSON.stringify(op).length + 1;
    if (n > maxBytes) throw Object.assign(new Error("collab: op zu gross"), { code: "zu-lang" });
    if (cur.length && (size + n > maxBytes || cur.length >= maxOps)) { out.push(cur); cur = []; size = 0; }
    cur.push(op); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
