// Vorlesen: ein kleiner Knopf (Icon "speak"), der einen Text ueber die Sprachausgabe des Browsers (speechSynthesis) vorliest.
// Fuer Kinder, die noch nicht lesen: an Fragen, Kacheln, Startseite und Karten. Gesprochen wird nur nach einem Tippen
// (Nutzergeste), nie von selbst. Fehlt die Sprachausgabe, gibt es keinen Knopf (nichts anbieten, was nicht geht).
// Erkennbar fuer Tests und Messung (test/e2e/lib/ux-mass.mjs) an data-vorlesen; gehoert der Knopf zu einer Kachel,
// nennt data-fuer deren data-act (der Knopf steht dann neben der Kachel, nie in ihr: kein Knopf im Knopf).
import { icon } from "./icons.js";

const LANG = Object.freeze({ de: "de-DE", en: "en-GB" });
const LABEL = Object.freeze({ de: "Vorlesen", en: "Read aloud" });

/** win: das Fenster (oder null); true nur, wenn Sprachausgabe und Aeusserungen vorhanden sind */
export function kannVorlesen(win) {
  return !!win && !!win.speechSynthesis && typeof win.speechSynthesis.speak === "function" && typeof win.SpeechSynthesisUtterance === "function";
}

/** liest text in lang ("de" | "en") vor; ein laufendes Vorlesen wird vorher beendet. false, wenn es hier nicht geht */
export function vorlesen(win, text, lang) {
  const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!t || !kannVorlesen(win)) return false;
  const u = new win.SpeechSynthesisUtterance(t);
  u.lang = LANG[lang] || LANG.de;
  win.speechSynthesis.cancel();
  win.speechSynthesis.speak(u);
  return true;
}

/**
 * Knopf-Fabrik. h: der Renderer (src/ui/dom.js), win: Fenster (Standard: das aktuelle, in Node keins).
 * knopf({ text, lang, key, fuer, cls }) -> Button oder null (ohne Sprachausgabe oder ohne Text)
 */
export function makeVorlesen(h, win = typeof window !== "undefined" ? window : null) {
  const da = kannVorlesen(win);
  function knopf({ text, lang, key, fuer, cls }) {
    const t = String(text == null ? "" : text).trim();
    if (!da || !t) return null;
    const l = lang === "en" ? "en" : "de";
    return h("button", { type: "button", class: "say" + (cls ? " " + cls : ""), key: key || "say", "data-vorlesen": "1", "data-fuer": fuer || null,
      "aria-label": LABEL[l] + ": " + t,
      on: { click: (e) => { if (e && e.stopPropagation) e.stopPropagation(); vorlesen(win, t, l); } } },
    icon("speak", { size: 22 }));
  }
  return { da, knopf };
}
