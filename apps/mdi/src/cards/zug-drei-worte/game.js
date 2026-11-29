// zug-drei-worte "Drei Wörter für dich" (Guss A, neu): Person 1 schreibt drei Wörter über Person 2, Person 2 waehlt das
// passendste und schickt ein Wort zurück. Nur Text der beiden, kein Zufall.
import { fmt } from "../../engines/zug-z2/lib.js";
import { textsFor } from "../../engines/zug/alt.js";

export const TX = {
  de: { dw_three: "💌 Drei Wörter, die zur anderen Person passen:", dw_pick: "✨ Welches Wort passt am besten?", dw_back: "↩️ Dein Wort zurück:", dw_h: "✨ „{w}“ passt am besten", dw_line: "↩️ Zurück: „{b}“", dw_all: "💌 {a}" },
  en: { dw_three: "💌 Three words that fit the other person:", dw_pick: "✨ Which word fits best?", dw_back: "↩️ Your word back:", dw_h: "✨ “{w}” fits best", dw_line: "↩️ Back: “{b}”", dw_all: "💌 {a}" }
};
const X = (lang) => textsFor(TX, lang);
export default {
  turns: [
    [{ w: "list", l: "dw_three", n: 3, max: 16 }],
    [{ w: "pick", n: 1, l: "dw_pick", from: (doc, m) => m[0][0] }, { w: "text", l: "dw_back", max: 16 }]
  ],
  result(doc, m, lang) {
    const L = X(lang), words = m[0][0], best = words[m[1][0][0]];
    return { h: fmt(L.dw_h, { w: best }), lines: [fmt(L.dw_all, { a: words.join(" · ") }), fmt(L.dw_line, { b: m[1][1] })] };
  }
};
