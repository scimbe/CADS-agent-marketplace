// Strang kanal: EINE Stelle, an der die Raum-Bedienung (Raum, Karte wechseln, Mitspielen, Zusammen bauen, Verlassen,
// Warten) ihre Bedien-Icons bekommt (src/ui/icons.js). Emoji bleiben Inhalt (Reaktionen, Sitz-Emoji).
// Knoepfe bekommen ihr Symbol ueber ACT_ICON (ui/view.js); hier nur die Status-Icons der Raum-Schicht.
import { icon } from "./icons.js";

const ICON = { room: "room", next: "next", play: "play", build: "build", leave: "close", wait: "clock", invite: "invite" };

/** Nur das Icon (z. B. im Kopf; der Name steht dann im aria-label des Knopfs). */
export function roomIcon(kind, opts) { return icon(ICON[kind], opts); }
