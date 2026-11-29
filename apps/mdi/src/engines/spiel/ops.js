// Zeichenbefehle der Spiel-API (createDrawer, api.js) -> Ops der Canvas-Anzeigeliste (render/canvas.js), im Look von
// spiel/paint.js: harte Schatten 4 px, Rand 2 px in Tinte. Unbekannte Befehle sind ein Fehler (kein stilles Weglassen).
import { COLORS, W, H } from "../../spiel/api.js";

const SH = 4, INK = COLORS.ink;
export function toOps(list) {
  const out = [];
  for (const o of list) {
    switch (o[0]) {
      case "clear": out.push({ o: "rect", x: 0, y: 0, w: W, h: H, fill: COLORS[o[1]] }); break;
      case "rect": {
        const [, x, y, w, h, c, r, shadow, line] = o;
        if (shadow) out.push({ o: "rect", x: x + SH, y: y + SH, w, h, r, fill: INK });
        out.push(line ? { o: "rect", x, y, w, h, r, fill: COLORS[c], stroke: INK, lw: 2 } : { o: "rect", x, y, w, h, r, fill: COLORS[c] });
        break;
      }
      case "circle": {
        const [, x, y, r, c, shadow, line] = o;
        if (shadow) out.push({ o: "circle", x: x + SH, y: y + SH, r, fill: INK });
        out.push(line ? { o: "circle", x, y, r, fill: COLORS[c], stroke: INK, lw: 2 } : { o: "circle", x, y, r, fill: COLORS[c] });
        break;
      }
      case "emoji": out.push({ o: "text", x: o[2], y: o[3], text: o[1], size: o[4], font: "emoji", align: "center", base: "middle" }); break;
      case "text": out.push({ o: "text", x: o[2], y: o[3], text: o[1], size: o[4], bold: true, align: o[6], base: "middle", fill: COLORS[o[5]] }); break;
      case "line": out.push({ o: "line", x1: o[1], y1: o[2], x2: o[3], y2: o[4], stroke: COLORS[o[5]], lw: o[6], cap: "round" }); break;
      default: throw new RangeError("spiel/ops: unbekannter Befehl " + o[0]);
    }
  }
  return out;
}
