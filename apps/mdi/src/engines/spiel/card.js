// Spiel-Engine (manifest.engine "spiel:<spiel>", scripts/gen.js): macht ein Spiel der Spiel-API (src/spiel/api.js) zur
// Katalogkarte, Echtzeit allein (rt.net "none"). Das Spielprinzip liegt in ./<spiel>.js als make(cfg) -> Spielmodul; die
// Karte liefert nur Design und Regeln als Parameter (Figur, Ding, Tempo, Farbe), Varianten aendern nur diese.
// Der Zustand ist der Schnappschuss der Laufzeit (Spielzustand, RNG-Zustand, Stand): reine Daten, Zufall nur aus dem Seed.
// Knoepfe: manifest.rt.controls.buttons in fester Reihenfolge, id = Steuerung der Spiel-API (left, right, up, down, fire).
// Zeiger (rt.controls.pointer): Finger oder Maus direkt auf dem Feld. Der erste gedrueckte Zeiger steht als s.ziel {x, y}
// im Spielzustand (sonst null); das Spiel folgt ihm mit begrenztem Tempo je Frame (fein, ohne Spruenge).
import { createGame, W, H, TOP, COLORS } from "../../spiel/api.js";
import { toOps } from "./ops.js";
import raupe, { ziel as raupeZiel } from "./raupe.js";
import steinwand, { ziel as steinwandZiel } from "./steinwand.js";
import spurwechsel, { ziel as spurwechselZiel } from "./spurwechsel.js";

export const SPIELE = Object.freeze({ raupe, steinwand, spurwechsel });
// Bot nur fuer Vorschau und Thumbnail (players.max 1: kein Modus "bot"): zeigt mit dem Zeiger auf das Ziel des Spiels
const ZIELE = Object.freeze({ raupe: raupeZiel, steinwand: steinwandZiel, spurwechsel: spurwechselZiel });
const TX = {
  de: { score: "Punkte {n}", lives: "Leben {n}", level: "Level {n}", over: "Vorbei! {n} Punkte", won: "Geschafft! {n} Punkte" },
  en: { score: "Score {n}", lives: "Lives {n}", level: "Level {n}", over: "Over! {n} points", won: "Done! {n} points" }
};
const fmt = (s, n) => s.replace("{n}", String(n));

/** Design und Regeln aus den Parametern; nur bekannte Felder, sonst der Standard aus dem Manifest. */
function cfgOf(manifest, params) {
  const P = manifest.params.properties, out = {};
  for (const k of Object.keys(P)) out[k] = params && params[k] !== undefined ? params[k] : P[k].default;
  return out;
}

export function makeSpielCard(name, manifest) {
  if (!Object.prototype.hasOwnProperty.call(SPIELE, name)) throw new Error("spiel: unbekannt " + name);
  const ids = manifest.rt.controls.buttons.map((b) => b.id);
  const run = (st) => { const g = createGame(SPIELE[name](st.cfg), { seed: st.seed }); g.restore(st.snap); return g; };
  return {
    manifest,
    init({ params, seed }) {
      const cfg = cfgOf(manifest, params), s = String(seed);
      const g = createGame(SPIELE[name](cfg), { seed: s });
      return { seed: s, cfg, snap: g.snapshot(), fire: false, t: 0 };
    },
    step(state, inputs) {
      const x = (inputs && inputs[0]) || { b: 0 }, b = x.b | 0, input = {};
      ids.forEach((id, i) => { input[id] = (b & (1 << i)) !== 0; });
      const fire = !!input.fire;
      input.firePressed = fire && !state.fire;
      const ptr = x.p && x.p.length ? x.p[0] : null, down = !!ptr && (ptr[3] & 1) === 1;
      const ziel = down ? { x: Math.max(0, Math.min(W, ptr[1])), y: Math.max(0, Math.min(H, ptr[2])) } : null;
      const g = run({ ...state, snap: { ...state.snap, s: { ...state.snap.s, ziel } } });
      g.step(input);
      const ev = g.sounds().map((k) => ({ k, seat: 0 }));
      return { state: { seed: state.seed, cfg: state.cfg, snap: g.snapshot(), fire, t: state.t + 1 }, ev };
    },
    status(state) {
      const s = state.snap.st;
      return { over: s.over, score: [s.score], winner: s.over ? (s.won ? 0 : -1) : null, solo: true, say: { de: fmt(s.won ? TX.de.won : TX.de.over, s.score), en: fmt(s.won ? TX.en.won : TX.en.over, s.score) } };
    },
    view(state, ctx = {}) {
      const lang = ctx.lang === "en" ? "en" : "de", T = TX[lang], s = state.snap.st, g = run(state);
      const hud = [fmt(T.score, s.score), fmt(T.lives, s.lives), fmt(T.level, s.level)].join("  ·  ");
      const bar = [{ o: "rect", x: 0, y: 0, w: W, h: TOP, fill: COLORS.yellow }, { o: "text", x: W / 2, y: TOP / 2, text: hud, size: 18, bold: true, align: "center", base: "middle", fill: COLORS.ink }];
      return { t: "canvas", w: W, h: H, layers: [{ id: "spiel", ops: toOps(g.draw()) }, { id: "hud", ops: bar }], a11y: manifest.title[lang] + ". " + hud };
    },
    hash(state) { return run(state).hash(); },
    bot(state) { const z = ZIELE[name](state.snap.s); return z ? { b: 0, p: [[1, Math.round(z.x), Math.round(z.y), 1]] } : { b: 0 }; }
  };
}
