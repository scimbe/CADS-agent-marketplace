// Spielprinzip "Spurwechsel" (Spielprinzip aus den Referenzspielen der Spiel-API): eine Figur faehrt die Strasse hinauf, Hindernissen
// ausweichen, Muenzen sammeln. cfg: fig (Fahrer-Emoji), ding (Hindernis-Emoji), tempo 1..3, feld (Farbe am Rand).
const ROAD_X = 40, ROAD_W = 280;

export default function make(cfg) {
  return {
    title: "Spurwechsel",
    controls: ["left", "right"],
    lives: 3,
    init(g) { return { car: { x: g.W / 2 - 18, y: 540, w: 36, h: 44 }, things: [], dist: 0, safe: 0, gap: 40, ziel: null }; },
    update(s, input, g) {
      const car = s.car, speed = 2 + cfg.tempo + g.level;
      if (s.ziel) car.x += g.clamp(s.ziel.x - (car.x + car.w / 2), -9, 9);
      else { if (input.left) car.x -= 5; if (input.right) car.x += 5; }
      car.x = g.clamp(car.x, ROAD_X + 4, ROAD_X + ROAD_W - car.w - 4);
      if (s.safe > 0) s.safe -= 1;
      s.dist += speed;
      if (g.frame % 30 === 29) g.addScore(1);
      if (g.frame % 900 === 899) { g.nextLevel(); g.sound("level"); }
      s.gap -= 1;
      if (s.gap <= 0) {
        const coin = g.random() < 0.35, w = coin ? 26 : 44;
        s.things.push({ x: g.randInt(ROAD_X + 4, ROAD_X + ROAD_W - w - 4), y: g.TOP - 40, w, h: coin ? 26 : 34, coin });
        s.gap = Math.max(14, g.randInt(22, 50) - g.level * 2);
      }
      for (const t of s.things) t.y += speed;
      for (const t of s.things) {
        if (t.y > 9000 || !g.hit(t, car)) continue;
        if (t.coin) { g.addScore(5); g.sound("coin"); t.y = 9999; }
        else if (s.safe === 0) { s.safe = 60; t.y = 9999; g.sound("hurt"); g.loseLife(); }
      }
      s.things = s.things.filter((t) => t.y < g.H + 20);
    },
    draw(s, d, g) {
      d.clear(cfg.feld);
      d.rect(ROAD_X, g.TOP, ROAD_W, g.H - g.TOP, "ink");
      const off = s.dist % 60;
      for (let y = g.TOP - 60 + off; y < g.H; y += 60) d.rect(g.W / 2 - 3, y, 6, 30, "cream");
      for (const t of s.things) {
        if (t.coin) d.circle(t.x + t.w / 2, t.y + t.h / 2, t.w / 2, "yellow", { line: true });
        else d.emoji(cfg.ding, t.x + t.w / 2, t.y + t.h / 2, 36);
      }
      if (s.safe === 0 || (g.frame >> 2) % 2 === 0) d.emoji(cfg.fig, s.car.x + s.car.w / 2, s.car.y + s.car.h / 2, 40);
    }
  };
}
/** Ziel fuer den Vorschau-Bot (Zeiger). */
export function ziel(s) {
  const car = s.car, mid = car.x + car.w / 2;
  const block = s.things.find((t) => !t.coin && t.y < car.y + car.h && t.y > car.y - 220 && t.x < car.x + car.w + 12 && t.x + t.w > car.x - 12);
  if (block) return { x: block.x + block.w / 2 > ROAD_X + ROAD_W / 2 ? ROAD_X + 40 : ROAD_X + ROAD_W - 40, y: 560 };
  const c = s.things.find((t) => t.coin && t.y < car.y);
  return { x: c ? c.x + c.w / 2 : mid, y: 560 };
}
