// Wenig Text (User 29.11.): jede Aktion der Aktionsleiste traegt ein Symbol (ACT_ICON in src/ui/view.js) und hoechstens
// 3 Woerter. Abdeckung: alle Aktions-ids, die die Ansichten anlegen (a("<id>", ...)), haben ein Symbol.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ACT_ICON, actIcon } from "../src/ui/view.js";
import { texts } from "../src/app/texts.js";
import { ICON_NAMES } from "../src/ui/icons.js";

const SRC = ["../src/ui/view.js", "../src/ui/stil-view.js", "../src/features/frei/view.js", "../src/features/frei/klaeren-view.js"];

test("jede Aktion hat ein Symbol (auch go-<modus>)", () => {
  const ids = new Set();
  for (const f of SRC) for (const m of fs.readFileSync(new URL(f, import.meta.url), "utf8").matchAll(/\ba\("([a-z0-9-]+)"/g)) ids.add(m[1]);
  assert.ok(ids.size > 40, "Aktionen gefunden: " + ids.size);
  assert.deepEqual([...ids].filter((id) => !actIcon(id)).sort(), []);
  assert.equal(actIcon("go-link"), ACT_ICON.go);
  assert.equal(actIcon("gibt-es-nicht"), null);
  assert.deepEqual(Object.values(ACT_ICON).filter((n) => !ICON_NAMES.includes(n)), [], "nur Namen aus src/ui/icons.js, keine Emoji");
});

test("Knopftexte der Kartenansicht, des Teilens und des Raums: hoechstens 3 Woerter", () => {
  const W = (s) => String(s).replace(/\{[a-z]+\}/g, "X").match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu) || [];
  for (const lang of ["de", "en"]) {
    const X = texts(lang, false);
    for (const k of ["go", "goSend", "customize", "shareLink", "copyLink", "done", "again", "again2", "inviteSend", "sendResult", "ghostSend", "ghostFor", "acceptGame", "acceptCard", "decline", "back", "retry", "toShelf", "sentAlready"])
      assert.ok(W(X[k]).length <= 3, lang + " " + k + ": " + X[k]);
  }
});

test("Nachbauen auf jeder Karte der Kartenansicht: mit Adapter die eigene freie Karte, sonst Anpassen", async () => {
  const { machine, initialContext } = await import("../src/app/machine.js");
  const { actionsOf } = await import("../src/ui/view.js");
  const { cardOf, ORDER } = await import("../src/cards/index.js");
  let n = 0;
  for (const id of ORDER) {
    const c = cardOf(id); if (!c) continue;
    const s = machine.send(machine.initial(initialContext("de")), { type: "OPEN", id, rand: [1, 2, 3, 4] });
    if (!s.config.includes("inhalt.card.view")) continue;
    const r = actionsOf(s).secondary.find((x) => x.label === "Nachbauen");
    assert.ok(r, id + ": Nachbauen fehlt");
    assert.equal(r.ev.type, typeof c.toFree === "function" ? "ROBOT" : "CUSTOMIZE", id);
    assert.equal(r.icon || actIcon(r.id), "remix", id);
    n++;
  }
  assert.ok(n >= 10, "Karten geprueft: " + n);
});
