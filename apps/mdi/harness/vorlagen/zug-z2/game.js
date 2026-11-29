// __ID__: Regeln fuer die Engine zug-z2 (manifest.engine "zug-z2:__SPIEL__"). Vorlage aus harness/vorlagen/zug-z2.
// Ein Spiel = turns (je Zug eine Liste von Prompts, Sitz wechselt je Zug) + result. Rein: kein DOM, keine Uhr,
// kein Math.random – Reihenfolgen nur aus dem Seed (mix aus engines/zug-z2/lib.js). Texte de+en stehen HIER, kurz,
// Bild/Emoji zuerst; Auswahl ueber Bilder statt Wortlisten.
import { mix } from "../../engines/zug-z2/lib.js";

// Auswahl als Bilder: das Emoji ist die Beschriftung (und der Name fuer Vorleser)
const BILDER = ["🍎", "🐢", "🚀", "🌈", "🎈", "🧊"];
const TXT = {
  de: { ich: "🖼️ Dein Bild?", kopf: "🎉 Eure Bilder", eins: "1️⃣", zwei: "2️⃣" },
  en: { ich: "🖼️ Your picture?", kopf: "🎉 Your pictures", eins: "1️⃣", zwei: "2️⃣" }
};
const tx = (lang) => TXT[lang] || TXT.de;
/** Reihenfolge der Bilder je Partie aus dem Seed (auf beiden Geraeten gleich). */
const bilder = (doc) => mix(doc, "bilder", BILDER.length).map((i) => BILDER[i]);

const zug = () => [{ w: "pick", n: 1, title: (doc, lang) => tx(lang).ich, from: (doc) => bilder(doc) }];

export default {
  turns: [zug(), zug()],
  result(doc, m, lang) {
    const X = tx(lang), b = bilder(doc), a = b[m[0][0][0]], c = b[m[1][0][0]];
    return { h: X.kopf, lines: [X.eins + " " + a, X.zwei + " " + c, a === c ? "🤝" : "✨"] };
  }
};
