// ERZEUGT von scripts/gen.js aus manifest.engine – nicht von Hand aendern.
// Karte karte-weisheit: Engine poster, Spiel card. Neue Karten: Kopf von scripts/gen.js.
import manifest from "./manifest.json" with { type: "json" };
import { makeTextCard } from "../../engines/poster/karten.js";

export default makeTextCard(manifest);
