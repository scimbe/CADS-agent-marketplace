// Die EINE Stelle fuer Icons in „Mein Guthaben“ / „Meine Auftraege“. Sobald src/ui/icons.js (Agent design) im Release-Branch
// liegt, wird diese Datei zu: export { icon as ic } from "../../ui/icons.js"; – die Pfade unten sind dieselben (gleicher
// Satz: 24er-Raster, Strich 2, runde Enden, currentColor). Unbekannter Name wirft (kein stiller Rueckfall).
import { h } from "../../ui/dom.js";

const P = {
  wallet: ["M4 7a2 2 0 0 1 2-2h11v4M4 7v11a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2z", "c 16 14.5 1"],
  orders: ["M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6"],
  build: ["M3 13h8v7H3zM13 13h8v7h-8zM8 5h8v8H8z"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  pause: ["M8 5v14M16 5v14"],
  alert: ["M12 4l9 16H3zM12 10v4M12 17v.01"],
  info: ["M12 11v6M12 7.5v.01", "c 12 12 9"]
};
export function ic(name) {
  if (!P[name]) throw new Error("ic: unbekannt " + name);
  return h("svg", { class: "ic", viewBox: "0 0 24 24", width: 24, height: 24, fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" },
    ...P[name].map((d) => (d.startsWith("c ") ? h("circle", { cx: d.split(" ")[1], cy: d.split(" ")[2], r: d.split(" ")[3] }) : h("path", { d }))));
}
