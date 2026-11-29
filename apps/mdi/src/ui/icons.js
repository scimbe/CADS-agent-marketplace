// Eigener Bedien-Icon-Satz (selbst gezeichnet): 24er-Raster, Strich 2, runde Enden, currentColor.
// Emoji bleiben Inhalt (Figuren, Auswahl, Reaktionen); Aktionen bekommen diese Icons.
// icon(name, {size, label}) liefert einen vnode (h()); ohne label aria-hidden, mit label role="img".
import { h } from "./dom.js";

// Je Name: Pfad-Daten; "c x y r" am Ende einer Liste zeichnet einen Kreis (Punkt/Kopf).
const P = {
  share: ["M12 3v12M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"],
  remix: ["M6 7v10M18 7v1a5 5 0 0 1-5 5H6", "c 6 5 2", "c 6 19 2", "c 18 5 2"], // abwandeln: Original verzweigt
  speak: ["M3 9.5h3.5L11 5.5v13l-4.5-4H3zM15 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"],
  mute: ["M3 9.5h3.5L11 5.5v13l-4.5-4H3zM15 10l4 4M19 10l-4 4"],
  back: ["M15 5l-7 7 7 7"],
  next: ["M9 5l7 7-7 7"],
  up: ["M5 15l7-7 7 7"],
  down: ["M5 9l7 7 7-7"],
  fire: ["M12 2v4M12 18v4M2 12h4M18 12h4", "c 12 12 3"],
  mic: ["M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3"],
  invite: ["M3 20a6 6 0 0 1 12 0M18 8v6M15 11h6", "c 9 8 3.5"],
  play: ["M8.5 5.5v13l10.5-6.5z"], // Schwerpunkt bei x=12: optisch zentriert
  pause: ["M8 5v14M16 5v14"],
  again: ["M19 12a7 7 0 1 1-2.05-4.95L19 9M19 4v5h-5"],
  more: ["c 5 12 1", "c 12 12 1", "c 19 12 1"],
  edit: ["M4 20h4L19 9l-4-4L4 16zM13 7l4 4"],
  close: ["M6 6l12 12M18 6L6 18"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  plus: ["M12 5v14M5 12h14"],
  minus: ["M5 12h14"],
  room: ["M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18", "c 14.5 12 1"],
  build: ["M3 13h8v7H3zM13 13h8v7h-8zM8 5h8v8H8z"],
  send: ["M21 3L10 14M21 3l-6.5 18-4.5-7-7-4.5z"],
  wallet: ["M4 7a2 2 0 0 1 2-2h11v4M4 7v11a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2z", "c 16 14.5 1"],
  orders: ["M7 3h10a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1zM9 8h6M9 12h6"],
  home: ["M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5"],
  user: ["M5 20a7 7 0 0 1 14 0", "c 12 8 4"],
  camera: ["M4 8h3l2-3h6l2 3h3v11H4z", "c 12 13 3.5"],
  link: ["M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"],
  qr: ["M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M20 14v2M14 18v2h2M18 18h2v2"],
  copy: ["M9 9h10v10H9zM5 15V5h10"],
  download: ["M12 4v11M8 11l4 4 4-4M5 20h14"],
  info: ["M12 11v6M12 7.5v.01", "c 12 12 9"],
  alert: ["M12 4l9 16H3zM12 10v4M12 17v.01"],
  dice: ["M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "c 8.5 8.5 1", "c 12 12 1", "c 15.5 15.5 1"],
  flag: ["M5 21V4h11l-2 4 2 4H5"],
  palette: ["M12 3a9 9 0 0 0 0 18 2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.7H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z", "c 7.5 11.5 1", "c 9.5 7.5 1", "c 14.5 7.5 1"],
  bulb: ["M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"],
  trash: ["M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"],
  clock: ["M12 7v5l3 2", "c 12 12 9"],
  stop: ["M7 7h10v10H7z"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z", "c 12 12 3"],
  image: ["M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5", "c 15.5 9.5 1.5"],
  cards: ["M9 3h9a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM5 7v12a2 2 0 0 0 2 2h8"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  settings: ["M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1", "c 15 6 2", "c 9 12 2", "c 17 18 2"],
  sparkle: ["M12 3c.7 5 3 7.3 8 8-5 .7-7.3 3-8 8-.7-5-3-7.3-8-8 5-.7 7.3-3 8-8z"],
  login: ["M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M4 12h10M10 8l4 4-4 4"],
  logout: ["M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M10 12h10M16 8l4 4-4 4"],
};

export const ICON_NAMES = Object.freeze(Object.keys(P));
/** Rohdaten eines Icons fuer Stellen ohne vnode-Renderer (Spielrahmen): Liste aus Pfaden und "c x y r"-Kreisen. */
export function iconParts(name) { if (!P[name]) throw new Error("icon: unbekannt " + name); return P[name].slice(); }

function parts(name) {
  return P[name].map((d) => {
    if (d.startsWith("c ")) { const [x, y, r] = d.slice(2).split(" "); return h("circle", { cx: x, cy: y, r }); }
    return h("path", { d });
  });
}

/** Bedien-Icon als vnode. Unbekannter Name ist ein Programmierfehler (wirft, kein stiller Rückfall). */
export function icon(name, opts = {}) {
  if (!P[name]) throw new Error("icon: unbekannt " + name);
  const size = opts.size || 24;
  const a11y = opts.label ? { role: "img", "aria-label": opts.label } : { "aria-hidden": "true", focusable: "false" };
  return h("svg", {
    class: "ic" + (opts.class ? " " + opts.class : ""), viewBox: "0 0 24 24", width: size, height: size,
    fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", ...a11y,
  }, ...parts(name));
}
