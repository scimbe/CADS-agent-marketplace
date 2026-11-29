// zug-rad "Dein Schicksal von mir" – Altregel turns.js:290-294 (GAMES.rad, Tag pre-legacy-removal): Person 1 waehlt drei
// Vorhersagen, Person 2 waehlt eine Zahl; welche Zahl welche Vorhersage traegt, mischt allein der Seed (beide Geraete gleich).
import { D, T, fmt, pair, mix, listOf } from "../../engines/zug-z2/lib.js";

function numbers(doc, m, now, lang) { return [1, 2, 3].map((n) => fmt(T(lang).rad_n, { n })); }
/** Vorhersage hinter Zahl k (0-2): Rad-Reihenfolge aus dem Seed */
export function fateIndex(doc, m, k) { return m[0][0][mix(doc, "rad", 3)[k]]; }
export default {
  turns: [[{ w: "pick", n: 3, l: "rad_pick", from: listOf("fates2") }], [{ w: "pick", n: 1, auto: true, l: "rad_spin", from: numbers }]],
  result(doc, m, lang) { return { h: T(lang).rad_h, lines: [pair(D.fates2, fateIndex(doc, m, m[1][0][0]), lang)] }; }
};
