// ERZEUGT von scripts/gen.js aus manifest.engine – nicht von Hand aendern.
// Karte foto-sticker: Engine poster, Spiel photo. Neue Karten: Kopf von scripts/gen.js.
import manifest from "./manifest.json" with { type: "json" };
import { makePhotoCard } from "../../engines/poster/karten.js";

export default makePhotoCard(manifest);
