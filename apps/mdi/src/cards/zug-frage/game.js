// zug-frage "Frag mich was" (Guss A, neu): Person 1 stellt eine Frage und antwortet selbst verdeckt, Person 2 antwortet
// auch. Am Ende stehen beide Antworten nebeneinander. Nur Text der beiden, kein Zufall.
import { fmt } from "../../engines/zug-z2/lib.js";
import { textsFor } from "../../engines/zug/alt.js";

export const TX = {
  de: { fr_q: "❓ Deine Frage an die andere Person:", fr_mine: "🙈 Deine eigene Antwort (verdeckt):", fr_their: "💬 Deine Antwort:", fr_h: "❓ {q}", fr_a: "🅰️ Frage-Person: {a}", fr_b: "🅱️ Antwort-Person: {b}" },
  en: { fr_q: "❓ Your question for the other person:", fr_mine: "🙈 Your own answer (hidden):", fr_their: "💬 Your answer:", fr_h: "❓ {q}", fr_a: "🅰️ Asker: {a}", fr_b: "🅱️ Answerer: {b}" }
};
const X = (lang) => textsFor(TX, lang);
export default {
  turns: [
    [{ w: "text", l: "fr_q", max: 60 }, { w: "text", l: "fr_mine", max: 60 }],
    [{ w: "text", l: "fr_their", max: 60, top: (doc, m) => m[0][0] }]
  ],
  result(doc, m, lang) {
    const L = X(lang);
    return { h: fmt(L.fr_h, { q: m[0][0] }), lines: [fmt(L.fr_a, { a: m[0][1] }), fmt(L.fr_b, { b: m[1][0] })] };
  }
};
