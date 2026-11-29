// ERZEUGT von scripts/gen.js aus manifest.engine – nicht von Hand aendern.
// Karte spiel-steinwand: Engine spiel, Spiel steinwand. Neue Karten: Kopf von scripts/gen.js.
import manifest from "./manifest.json" with { type: "json" };
import { makeSpielCard } from "../../engines/spiel/card.js";

export default makeSpielCard("steinwand", manifest);
