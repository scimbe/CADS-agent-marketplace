// Vorlesen (src/ui/vorlesen.js): nur mit Sprachausgabe, nur nach dem Tippen, Sprache der App, kein Knopf ohne API.
import test from "node:test";
import assert from "node:assert/strict";
import { kannVorlesen, vorlesen, makeVorlesen } from "../src/ui/vorlesen.js";
import { h } from "../src/ui/dom.js";

const fakeWin = () => { const log = []; return { log, SpeechSynthesisUtterance: function (t) { this.text = t; }, speechSynthesis: { speak: (u) => log.push(["speak", u.text, u.lang]), cancel: () => log.push(["cancel"]) } }; };

test("kannVorlesen: nur mit speechSynthesis und SpeechSynthesisUtterance", () => {
  assert.equal(kannVorlesen(null), false);
  assert.equal(kannVorlesen({}), false);
  assert.equal(kannVorlesen({ speechSynthesis: { speak() {} } }), false);
  assert.equal(kannVorlesen(fakeWin()), true);
});

test("vorlesen: beendet Laufendes, spricht in de-DE bzw. en-GB, leerer Text spricht nicht", () => {
  const w = fakeWin();
  assert.equal(vorlesen(w, "  Wer   bist du? ", "de"), true);
  assert.equal(vorlesen(w, "Who are you?", "en"), true);
  assert.equal(vorlesen(w, "   ", "de"), false);
  assert.deepEqual(w.log, [["cancel"], ["speak", "Wer bist du?", "de-DE"], ["cancel"], ["speak", "Who are you?", "en-GB"]]);
});

test("knopf: Button mit Namen und data-vorlesen, spricht erst beim Klick; ohne API oder Text null", () => {
  const w = fakeWin(), { da, knopf } = makeVorlesen(h, w);
  assert.equal(da, true);
  const b = knopf({ text: "Ein Segelboot", lang: "de", fuer: "k-kachel-0" });
  assert.equal(b.tag, "button"); assert.equal(b.props.type, "button"); assert.equal(b.props["data-vorlesen"], "1"); assert.equal(b.props["data-fuer"], "k-kachel-0");
  assert.equal(b.props["aria-label"], "Vorlesen: Ein Segelboot");
  assert.deepEqual(w.log, [], "nichts von selbst");
  b.props.on.click({ stopPropagation() {} });
  assert.deepEqual(w.log.at(-1), ["speak", "Ein Segelboot", "de-DE"]);
  assert.equal(knopf({ text: "", lang: "de" }), null);
  assert.equal(makeVorlesen(h, null).knopf({ text: "x", lang: "de" }), null);
  assert.equal(makeVorlesen(h, {}).da, false);
});
