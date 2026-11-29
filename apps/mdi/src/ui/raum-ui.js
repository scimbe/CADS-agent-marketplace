// Strang kanal: EINE Stelle, an der die Raum-Bedienung (Raum, Karte wechseln, Mitspielen, Zusammen bauen, Verlassen,
// Warten) ihre Bedien-Icons bekommt (src/ui/icons.js). Emoji bleiben Inhalt (Reaktionen, Sitz-Emoji).
// Knopfbeschriftung: Icon + hoechstens 1–3 Woerter; der Text bleibt sichtbar und damit der zugaengliche Name.
import { h } from "./dom.js";
import { icon } from "./icons.js";

const ICON = { room: "room", next: "next", play: "play", build: "build", leave: "close", wait: "room", invite: "invite" };

/** Beschriftung fuer einen Knopf: Icon (aria-hidden) und kurzes Wort. */
export function roomLabel(kind, text) { return [icon(ICON[kind], { size: 20 }), h("span", { class: "btn-t", key: "t" }, text)]; }
/** Nur das Icon (z. B. im Kopf; der Name steht dann im aria-label des Knopfs). */
export function roomIcon(kind, opts) { return icon(ICON[kind], opts); }
