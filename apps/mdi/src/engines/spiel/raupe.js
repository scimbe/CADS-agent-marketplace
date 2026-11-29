// Spielprinzip "Raupenlauf" (Spielprinzip aus den Referenzspielen der Spiel-API): eine Figur zieht eine Spur ueber das Raster, jedes
// gefressene Ding macht sie laenger. Wand oder eigene Spur kostet ein Leben. cfg: fig, ding (Emoji), tempo 1..3, feld.
// Grosses Raster (10 x 16 Felder zu 36 px): Figur und Spur sind auch auf 390 px gut zu erkennen
const CELL = 36, COLS = 10, ROWS = 16, Y0 = 56;

export default function make(cfg) {
  return {
    title: "Raupenlauf",
    controls: ["up", "down", "left", "right"],
    lives: 3,
    init(g) { const s = { body: [], dir: { x: 1, y: 0 }, next: { x: 1, y: 0 }, food: { x: 0, y: 0 }, wait: 0, eaten: 0, ziel: null }; reset(s, g); return s; },
    update(s, input, g) {
      const want = s.ziel ? toward(s) : input.up ? { x: 0, y: -1 } : input.down ? { x: 0, y: 1 } : input.left ? { x: -1, y: 0 } : input.right ? { x: 1, y: 0 } : null;
      if (want && !(want.x === -s.dir.x && want.y === -s.dir.y)) s.next = want;
      s.wait += 1;
      if (s.wait < Math.max(3, 11 - 2 * cfg.tempo - g.level)) return;
      s.wait = 0;
      s.dir = { x: s.next.x, y: s.next.y };
      const head = { x: s.body[0].x + s.dir.x, y: s.body[0].y + s.dir.y };
      const crash = head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= ROWS || s.body.some((p) => p.x === head.x && p.y === head.y);
      if (crash) { g.sound("hurt"); g.loseLife(); reset(s, g); return; }
      s.body.unshift(head);
      if (head.x === s.food.x && head.y === s.food.y) {
        g.addScore(10); g.sound("coin"); s.eaten += 1;
        if (s.eaten % 5 === 0) { g.nextLevel(); g.sound("level"); }
        place(s, g);
      } else s.body.pop();
    },
    draw(s, d) {
      d.clear("cream");
      d.rect(0, Y0, COLS * CELL, ROWS * CELL, cfg.feld, { round: 16, line: true });
      d.emoji(cfg.ding, s.food.x * CELL + CELL / 2, Y0 + s.food.y * CELL + CELL / 2, 30);
      for (let i = s.body.length - 1; i > 0; i--) { const p = s.body[i]; d.rect(p.x * CELL + 3, Y0 + p.y * CELL + 3, CELL - 6, CELL - 6, i % 2 ? "red" : "ink", { round: 10 }); }
      const h = s.body[0];
      d.circle(h.x * CELL + CELL / 2, Y0 + h.y * CELL + CELL / 2, CELL / 2 - 1, "cream", { line: true });
      d.emoji(cfg.fig, h.x * CELL + CELL / 2, Y0 + h.y * CELL + CELL / 2, 28);
    }
  };
}
// Zeiger: Richtung vom Kopf zum Finger (laengere Achse); zeigt er hinter die Raupe, die andere Achse (kein Umkehren)
function toward(s) {
  const h = s.body[0], dx = s.ziel.x - (h.x * CELL + CELL / 2), dy = s.ziel.y - (Y0 + h.y * CELL + CELL / 2);
  if (Math.abs(dx) < CELL / 2 && Math.abs(dy) < CELL / 2) return null;
  const ax = { x: Math.sign(dx), y: 0 }, ay = { x: 0, y: Math.sign(dy) };
  const first = Math.abs(dx) >= Math.abs(dy) ? ax : ay, second = first === ax ? ay : ax;
  const back = (w) => w.x === -s.dir.x && w.y === -s.dir.y;
  return !back(first) ? first : second.x || second.y ? second : null;
}
function reset(s, g) { s.body = [{ x: 4, y: 8 }, { x: 3, y: 8 }, { x: 2, y: 8 }]; s.dir = { x: 1, y: 0 }; s.next = { x: 1, y: 0 }; s.wait = 0; place(s, g); }
function place(s, g) {
  for (let i = 0; i < 200; i++) { const a = { x: g.randInt(0, COLS - 1), y: g.randInt(0, ROWS - 1) }; if (!s.body.some((p) => p.x === a.x && p.y === a.y)) { s.food = a; return; } }
}
/** Ziel fuer den Vorschau-Bot (Zeiger). */
export function ziel(s) { return { x: s.food.x * CELL + CELL / 2, y: Y0 + s.food.y * CELL + CELL / 2 }; }
