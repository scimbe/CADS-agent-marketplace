// raum-finger "Alle Finger aufs Handy" – Altregel turns.js:833-836 (GAMES.finger, Tag pre-legacy-removal): ein Geraet,
// alle legen einen Finger auf, nach 3 s Ruhe leuchtet einer. Widget touch (src/render/widgets-more.js), nichts verlaesst das Geraet.
import { T } from "../../engines/zug-z2/lib.js";

export default {
  local: true,
  turns: [[{ w: "touch", l: "fin_pick", auto: true }]],
  result(doc, m, lang) { return { h: T(lang).fin_h, lines: [T(lang).fin_note] }; }
};
