// ERZEUGT von scripts/gen.js aus manifest.engine – nicht von Hand aendern.
// Karte spiel-spurwechsel: Engine spiel, Spiel spurwechsel. Neue Karten: Kopf von scripts/gen.js.
import manifest from "./manifest.json" with { type: "json" };
import { makeSpielCard } from "../../engines/spiel/card.js";

export default makeSpielCard("spurwechsel", manifest);
