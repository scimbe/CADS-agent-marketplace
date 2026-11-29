// Absichtlich schlechte Beispielkarte: scheitert an jeder Regel von scripts/karte-pruefen.mjs (Test: test/harness.test.js).
import manifest from "./manifest.json" with { type: "json" };
import kram from "kram-aus-dem-netz";

const BILD = "https://example.com/fremdes-bild.png";
export default {
  manifest,
  init() { return { pub: { wurf: Math.random(), seit: Date.now(), bild: BILD, kram }, priv: [] }; }
};
