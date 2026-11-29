// Marken-Sperrliste: EINE Liste (scripts/sperrliste.json) und EINE Pruefung fuer das Harness-Gate (scripts/karte-pruefen.mjs,
// Regel "rechte") und den Bau-Worker der Freien Karte (bau/policy.mjs: Spieltexte, Notizen; bau/pipeline.mjs: Titel).
// Normalisiert Gross/klein, Umlaute (ae/oe/ue/ss), Akzente, Leetspeak in gemischten Woertern, Bindestriche/Leerzeichen;
// Fast-Treffer per Levenshtein. Rein bis auf das einmalige Lesen der Liste. Laeuft im Bau-Container (Dockerfile: COPY scripts).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LISTE = path.join(path.dirname(fileURLToPath(import.meta.url)), "sperrliste.json");
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s" };
/** Text -> Woerter in Kleinbuchstaben ohne Akzente (ae/oe/ue/ss), Leetspeak in gemischten Woertern aufgeloest. */
export function woerter(s) {
  const t = String(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/\p{M}/gu, "");
  return t.split(/[^a-z0-9@$]+/).filter(Boolean)
    .map((w) => (/[a-z]/.test(w) && /[0-9@$]/.test(w) ? w.replace(/[013457@$]/g, (c) => LEET[c]) : w.replace(/[@$]/g, "")))
    .filter(Boolean);
}
/** Levenshtein mit Abbruch, sobald die Grenze ueberschritten ist. */
export function lev(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let lo = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); lo = Math.min(lo, cur[j]); }
    if (lo > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
export function ladeSperrliste(file = LISTE) {
  const j = JSON.parse(fs.readFileSync(file, "utf8")), erlaubt = new Set((j.erlaubt || []).map((w) => woerter(w).join("")));
  const liste = j.namen.map((e) => { const w = woerter(e.n); return { n: e.n, w, s: w.join(""), gemein: !!e.gemein }; });
  liste.erlaubt = erlaubt;
  return liste;
}
/** Treffer eines Textes gegen die Sperrliste: [{name, art: "TREFFER"|"FAST", wort}]. nurExakt: gemeine Woerter erlaubt. */
export function sperrTreffer(text, liste, { gemeinPruefen = true } = {}) {
  const ws = woerter(text), out = [];
  for (const e of liste) {
    if (e.gemein && !gemeinPruefen) continue;
    const k = e.w.length;
    let best = null;
    for (let n = Math.max(1, k - 1); n <= k + 1 && !best; n++) {
      for (let i = 0; i + n <= ws.length; i++) {
        const c = ws.slice(i, i + n).join("");
        if (c === e.s) { best = { name: e.n, art: "TREFFER", wort: ws.slice(i, i + n).join(" ") }; break; }
        if (e.gemein) continue;
        if (n === 1 && e.s.length >= 6 && c.length > e.s.length && c.includes(e.s) && !(liste.erlaubt && liste.erlaubt.has(c))) { best = { name: e.n, art: "TREFFER", wort: c }; break; }
        // Fast-Treffer: gleicher Anfangsbuchstabe (Verschreiber aendern selten den ersten), Laenge +-1, Abstand 1 (Abstand 2 nur
        // fuer lange Namen ab 10 Zeichen), nie ein gewoehnliches Wort aus "erlaubt" (de/en, z. B. switch ~ Twitch, pictures ~ Pictureka)
        if (e.s.length >= 5 && n <= k && c[0] === e.s[0] && Math.abs(c.length - e.s.length) <= 1 && !(liste.erlaubt && (liste.erlaubt.has(c) || ws.slice(i, i + n).some((w) => liste.erlaubt.has(w))))) {
          const d = lev(c, e.s, 2);
          if (d <= (e.s.length >= 10 ? 2 : 1)) { best = best || { name: e.n, art: "FAST", wort: ws.slice(i, i + n).join(" ") }; }
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}


let standard = null;
/** Namen der Sperrliste, die in einem der Texte vorkommen (exakt oder fast), ohne den Text selbst (fuer Logs). */
export function markenIn(texte, { liste = (standard = standard || ladeSperrliste()), gemeinPruefen = true } = {}) {
  const namen = new Set();
  for (const t of texte) for (const h of sperrTreffer(String(t || ""), liste, { gemeinPruefen })) namen.add(h.name);
  return [...namen];
}
