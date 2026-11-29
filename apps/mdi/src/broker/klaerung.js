// Klaerungsdienst des Clients (Freie Karte 2, P1): EIN Ort, der POST /api/duell/klaerung/* spricht. Der Server entscheidet
// alles (Moderation, Grenzen, Kosten, Nachbessern-Zaehler); hier wird nur ehrlich abgebildet, was zurueckkam.
// Server: CADS-DEMO-wrapper lib/duell-klaerung.mjs.
//
//   -> { how: "ok", body } | { how, reason?, help?, vorschlaege?, frage?, grund?, vorschlag? }
//   422 refused/blocked (Wrapper #152, additiv): grund (Code) und vorschlag { text, satz } – nur als Text, nie als HTML
//   how: login | age16 | paused | throttled | daily | crisis | refused | blocked | bad | bad-request | gone | limit |
//        conflict | unknown | guthaben | parallel | tageslimit | heute-voll (Plan-Policy, Wrapper lib/duell-plan.mjs) | off | llm-off | store-off | auth-off | server (any other status, with status) | netz | nicht-hier

export const OPS = ["an", "fragen", "antwort", "liste", "auftrag", "optin", "status", "nachbessern", "melden", "behalten"];

const zeile = (v, n) => (typeof v === "string" ? [...v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()].slice(0, n).join("") : "");
/** vorschlag { text, satz } des Servers: ohne Text keiner; satz darf leer sein (dann nur der Text) */
function vorschlagOf(v) {
  if (!v || typeof v !== "object") return {};
  const text = zeile(v.text, 300), satz = zeile(v.satz, 200);
  return text ? { vorschlag: { text, satz } } : {};
}
/** hinweis { art, text, vorbild } bei 200 von fragen/liste (Wrapper #152): nur der Text zaehlt, ohne Text keiner */
export function hinweisOf(v) {
  if (!v || typeof v !== "object" || typeof v.art !== "string") return null;
  const text = zeile(v.text, 300);
  return text ? { art: zeile(v.art, 20), text } : null;
}

/** Bedeutung einer Serverantwort */
export function klaerVerdict(status, body) {
  const b = body && typeof body === "object" ? body : {};
  if (status === 200 || status === 202) return { how: "ok", body: b };
  if (status === 401) return { how: "login" };
  if (status === 403) return { how: b.error === "age16" ? "age16" : "paused" };
  if (status === 429) return { how: b.error === "daily-cap" ? "daily" : ["parallel", "tageslimit"].includes(b.error) ? b.error : "throttled" };
  if (status === 422 && b.why === "crisis") return { how: "crisis", help: typeof b.help === "string" ? b.help.slice(0, 300) : "" };
  if (status === 422) {
    return { how: b.error === "blocked" ? "blocked" : "refused", reason: typeof b.reason === "string" && /^[a-z_]{1,20}$/.test(b.reason) ? b.reason : "other",
      vorschlaege: Array.isArray(b.vorschlaege) ? b.vorschlaege.filter(Number.isInteger).slice(0, 2) : [], ...(Number.isInteger(b.frage) ? { frage: b.frage } : {}),
      ...(typeof b.grund === "string" && /^[a-z0-9_-]{1,30}$/.test(b.grund) ? { grund: b.grund } : {}), ...vorschlagOf(b.vorschlag) };
  }
  if (status === 400) return { how: "bad-request" };
  if (status === 402) return { how: "guthaben" };
  if (status === 502) return { how: "bad" };
  if (status === 410) return { how: "gone" };
  if (status === 409) return b.error === "limit" ? { how: "limit" } : { how: "conflict", reason: typeof b.error === "string" ? b.error.slice(0, 30) : "" };
  if (status === 404) return { how: "unknown" };
  if (status === 503) {
    const e = b.error;
    return { how: e === "heute-voll" ? "heute-voll" : e === "off" ? "off" : e === "llm-off" || e === "check-off" ? "llm-off" : e === "store-off" ? "store-off" : e === "auth-unavailable" || e === "age-check-off" ? "auth-off" : "server", status };
  }
  return { how: "server", status: Number.isInteger(status) ? status : 0 };
}

/** @param {{raw(method:string, path:string, body?:object):Promise<object>}} deps.api  src/broker/api.js */
export function createKlaerung({ api }) {
  const out = {};
  for (const op of OPS) out[op] = async (body) => {
    const r = await api.raw("POST", "/api/duell/klaerung/" + op, body);
    if (!r.status) return { how: r.error === "nicht-hier" ? "nicht-hier" : "netz" };
    return klaerVerdict(r.status, r.body);
  };
  return out;
}
