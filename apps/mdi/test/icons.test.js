// Bedien-Icon-Satz (src/ui/icons.js): jeder Name rendert, gleiches 24er-Raster, eine Strichstaerke,
// keine fest verdrahtete Farbe, Pfade nur im Raster, a11y: aria-hidden ohne Label, role=img mit Label.
import test from "node:test";
import assert from "node:assert/strict";
import { icon, ICON_NAMES } from "../src/ui/icons.js";

const PFLICHT = ["share", "remix", "speak", "back", "invite", "play", "again", "more", "edit", "close", "check", "room", "build", "send", "wallet", "orders"];

test("alle Pflichtnamen vorhanden", () => { for (const n of PFLICHT) assert.ok(ICON_NAMES.includes(n), n); });

test("jedes Icon: viewBox 0 0 24 24, Strich 2, currentColor, keine Fuellfarbe", () => {
  for (const n of ICON_NAMES) {
    const v = icon(n);
    assert.equal(v.tag, "svg");
    assert.equal(v.props.viewBox, "0 0 24 24", n);
    assert.equal(v.props.stroke, "currentColor", n);
    assert.equal(v.props["stroke-width"], "2", n);
    assert.equal(v.props.fill, "none", n);
    assert.equal(v.props["stroke-linecap"], "round", n);
    assert.ok(v.children.length > 0, n);
    for (const c of v.children) {
      assert.ok(["path", "circle"].includes(c.tag), n);
      for (const k of ["fill", "stroke", "style", "stroke-width"]) assert.equal(c.props[k], undefined, n + " " + k);
      if (c.tag === "path") {
        const nums = c.props.d.match(/-?\d*\.?\d+/g).map(Number);
        assert.ok(nums.every((x) => Math.abs(x) <= 24), n + " ausserhalb des Rasters");
      }
    }
  }
});

test("a11y: ohne Label versteckt, mit Label benannt; Groesse einstellbar", () => {
  const a = icon("share");
  assert.equal(a.props["aria-hidden"], "true");
  const b = icon("share", { label: "Teilen", size: 20 });
  assert.equal(b.props.role, "img");
  assert.equal(b.props["aria-label"], "Teilen");
  assert.equal(b.props.width, 20);
  assert.equal(b.props["aria-hidden"], undefined);
});

test("unbekannter Name wirft (kein stiller Rueckfall)", () => { assert.throws(() => icon("gibtsnicht")); });

test("Play-Dreieck optisch zentriert (Schwerpunkt x = 12)", () => {
  const d = icon("play").children[0].props.d;
  const [x0, y0, dy, dx2, dy2] = d.match(/-?\d*\.?\d+/g).map(Number);
  const xs = [x0, x0, x0 + dx2];
  assert.ok(Math.abs(xs.reduce((s, x) => s + x, 0) / 3 - 12) < 0.25);
});

test("klein: Quelle unter 6 KiB", async () => {
  const { readFileSync } = await import("node:fs");
  assert.ok(readFileSync(new URL("../src/ui/icons.js", import.meta.url)).length < 6144);
});
