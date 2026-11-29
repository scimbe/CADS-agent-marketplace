// Absichtlich schlechte Beispielkarte: scheitert an jeder Regel von scripts/karte-pruefen.mjs (Test: test/harness.test.js).
import manifest from "./manifest.json" with { type: "json" };
import kram from "kram-aus-dem-netz";

const BILD = "https://example.com/fremdes-bild.png";
export default {
  manifest,
  init() { return { pub: { wurf: Math.random(), seit: Date.now(), bild: BILD, kram }, priv: [] }; }
};
export const STIL = "transition: all 1s; background: linear-gradient(#8a2be2, #1e90ff); box-shadow: 0 0 24px #8a2be2;";
