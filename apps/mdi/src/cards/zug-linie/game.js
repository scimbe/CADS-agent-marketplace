// zug-linie "Auf einer Linie" (Guss A, neu): zwei Pole aus der Entweder-oder-Liste und ein Ziel 1-10, beides aus dem Seed.
// Person 1 sieht das Ziel und gibt ein Hinweiswort, Person 2 schiebt den Regler. Je naeher, desto besser.
import { D, fmt, pair, mix } from "../../engines/zug-z2/lib.js";
import { textsFor } from "../../engines/zug/alt.js";

export const TX = {
  de: { lin_hint: "🎯 Ziel {t} von 10. Dein Hinweiswort:", lin_guess: "💬 „{w}“: Wo liegt das?", lin_top: "🎯 Volltreffer!", lin_near: "👌 Fast! Nur {d} daneben.", lin_far: "🙈 {d} daneben.", lin_line: "Ziel {t}, getippt {g}" },
  en: { lin_hint: "🎯 Target {t} of 10. Your hint word:", lin_guess: "💬 “{w}”: where is it?", lin_top: "🎯 Bullseye!", lin_near: "👌 Close! Only {d} off.", lin_far: "🙈 {d} off.", lin_line: "Target {t}, guessed {g}" }
};
const X = (lang) => textsFor(TX, lang);
export function target(doc) { return mix(doc, "ziel", 10)[0] + 1; }
export function poles(doc, lang) { return pair(D.either, mix(doc, "pol", D.either.length)[0], lang).split(lang === "en" ? " or " : " oder "); }
const line = (doc, lang) => { const p = poles(doc, lang); return p[0] + " ⟷ " + p[1]; };
export function score(t, g) { return Math.abs(t - g); }
export default {
  turns: [
    [{ w: "text", l: "lin_hint", max: 20, title: (doc, lang) => fmt(X(lang).lin_hint, { t: target(doc) }), top: (doc, m, lang) => line(doc, lang) }],
    [{ w: "slide", l: "lin_guess", min: 1, max: 10, def: 5, title: (doc, lang) => line(doc, lang), peek: (doc, m, now, lang) => fmt(X(lang).lin_guess, { w: m[0][0] }) }]
  ],
  result(doc, m, lang) {
    const L = X(lang), t = target(doc), g = m[1][0], d = score(t, g);
    return { h: d === 0 ? L.lin_top : fmt(d <= 1 ? L.lin_near : L.lin_far, { d }), lines: [line(doc, lang), fmt(L.lin_line, { t, g })] };
  }
};
