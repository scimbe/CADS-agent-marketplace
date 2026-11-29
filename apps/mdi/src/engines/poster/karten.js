// Fertige statische Poster-Karten fuer Manifest-Karten (manifest.engine "poster:photo" | "poster:card", scripts/gen.js):
// dieselbe Logik wie cards/foto-alien und cards/zettel, aber ohne eigenes card.js. Die Karte bringt nur Manifest
// (Design: Stil, Farbe, Texte, Sticker; Regeln: Parameter und Vorschlaege x-suggest).
// Eigenes Foto: Parameter photo (Feld media.local) als "local:<id>"; die Pixel bleiben auf dem Geraet, der Empfaenger
// sieht immer das Bot-Gesicht als Platzhalter, das Foto steht nie im Link (nur die id lokal im Entwurf).
import { docOf, canvasNode, photoId, imageName } from "./card.js";

const SHARE = { de: "Mit Foto als Bild teilen", en: "Share with photo as image" };

function staticCard(manifest, view) {
  return {
    manifest,
    init({ params }) { return { pub: { ...params }, priv: [null] }; },
    step() { throw new Error("statisch: keine Zuege"); },
    observe(state) { return { pub: state.pub, mine: null }; },
    status() { return { over: true, turn: -1, reveal: false, score: [], winner: -1 }; },
    moves() { return []; },
    view
  };
}

/** Fotokarte (Stile poster, sticker, meme, glitch aus doc.js STYLES.photo). */
export function makePhotoCard(manifest) {
  return staticCard(manifest, function view(obs, seat, ctx = {}) {
    const p = obs.pub, doc = docOf("photo", p), id = ctx.receive ? null : photoId(p.photo);
    const pic = canvasNode(doc, { format: "4:5", nick: ctx.nick, photo: id, bot: true, a11y: [doc.x, doc.y].filter(Boolean).join(" – ") || manifest.title[ctx.lang || "de"], part: "foto" });
    pic.id = "poster";
    const frame = { t: "frame", ratio: "4:5", fill: "paper", a11y: pic.a11y, children: [pic] };
    if (!id) return frame;
    return { t: "stack", children: [frame, { t: "action", act: "share-image", of: "poster", label: { ...SHARE }, name: imageName(manifest.title.de + " " + (doc.x || "")) }] };
  });
}

/** Zettel-/Spruchkarte (Stile aus doc.js STYLES.card); die Zeilen zur Wahl stehen im Manifest (x-suggest). */
export function makeTextCard(manifest) {
  return staticCard(manifest, function view(obs, seat, ctx = {}) {
    const doc = docOf("card", obs.pub);
    const pic = canvasNode(doc, { format: "4:5", nick: ctx.nick, a11y: doc.x || manifest.title[ctx.lang || "de"], part: "text" });
    return { t: "frame", ratio: "4:5", fill: "paper", a11y: pic.a11y, children: [pic] };
  });
}
