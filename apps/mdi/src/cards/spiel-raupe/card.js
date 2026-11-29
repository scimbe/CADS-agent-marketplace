// ERZEUGT von scripts/gen.js aus manifest.engine – nicht von Hand aendern.
// Karte spiel-raupe: Engine spiel, Spiel raupe. Neue Karten: Kopf von scripts/gen.js.
import manifest from "./manifest.json" with { type: "json" };
import { makeSpielCard } from "../../engines/spiel/card.js";

export default makeSpielCard("raupe", manifest);
