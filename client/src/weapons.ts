// ─────────────────────────────────────────────────────────────
//  Armes des héros en vue à la première personne (au premier plan)
//  et silhouettes « héros + arme » vues par les autres joueurs.
//  Pixel art construit par programme puis rasterisé avec le même
//  contour que le reste du jeu.
// ─────────────────────────────────────────────────────────────
import type { HeroClass } from "../../shared/constants";
import { rasterize, teamPalette, type Palette, type PixImage } from "./pixelart";

/** Petite toile de caractères (1 caractère = 1 pixel, "." = vide). */
class Chars {
  a: string[][];
  constructor(public w: number, public h: number) { this.a = Array.from({ length: h }, () => Array(w).fill(".")); }
  set(x: number, y: number, c: string) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.a[y][x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: string) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  disc(cx: number, cy: number, r: number, c: string | ((dx: number, dy: number) => string)) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) this.set(x, y, typeof c === "string" ? c : c(dx / r, dy / r));
    }
  }
  /** Bande épaisse le long d'un segment ; col(t, o) choisit la couleur (t : 0→1 le long, o : -1→1 en travers). */
  band(x0: number, y0: number, x1: number, y1: number, half: (t: number) => number, col: (t: number, o: number) => string) {
    const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    const nx = -uy, ny = ux;
    for (let s = 0; s <= len; s += 0.4) {
      const t = s / len, hw = half(t);
      for (let o = -hw; o <= hw; o += 0.4) this.set(x0 + ux * s + nx * o, y0 + uy * s + ny * o, col(t, hw > 0 ? o / hw : 0));
    }
  }
  grid() { return this.a.map((r) => r.join("")); }
}

// ── Vue à la première personne ───────────────────────────────
/** Arme principale (main droite) et accessoire (main gauche) d'une classe. */
export interface FpWeapon {
  main: PixImage;
  /** Point de pivot de l'arme (la main), en pixels de l'image. */
  pivot: [number, number];
  off?: PixImage;
  /** Pointe de l'arme (lueur du bâton, tête de la masse…), en pixels de l'image. */
  tip: [number, number];
}

/** Avant-bras qui part du bord de l'écran jusqu'à la main (manche : clair, base, sombre). */
const forearm = (c: Chars, hx: number, hy: number, ex: number, ey: number, w: number, [lt, base, dk] = ["L", "T", "t"]) =>
  c.band(ex, ey, hx, hy, (t) => w * (1 - 0.25 * t), (t, o) => (t > 0.86 ? (o < 0 ? "s" : "S") : o < -0.55 ? lt : o > 0.55 ? dk : (t * 9 | 0) === 6 ? dk : base));
/** Poing serré autour d'une poignée. */
const fist = (c: Chars, x: number, y: number, r: number, glove = false) => {
  c.disc(x, y, r, (dx, dy) => (glove ? (dy < -0.3 ? "G" : dx > 0.3 ? "m" : "g") : dy < -0.35 ? "s" : dx > 0.4 || dy > 0.5 ? "S" : "s"));
  for (let i = -1; i <= 1; i++) c.set(x - r * 0.55, y + i * r * 0.45, glove ? "m" : "S");
};

function fpSword(pal: Palette): FpWeapon {
  const c = new Chars(80, 130);
  // lame : de la garde (en bas à droite) vers la pointe (en haut à gauche)
  c.band(52, 86, 22, 4, (t) => (t > 0.9 ? (1 - t) * 40 : 4), (_t, o) => (o < -0.6 ? "m" : o < -0.1 ? "g" : o < 0.25 ? "w" : o < 0.7 ? "G" : "g"));
  // garde, poignée, pommeau
  c.band(40, 80, 64, 94, () => 2.6, (_t, o) => (o < 0 ? "Y" : "y"));
  c.band(54, 89, 66, 112, () => 2.4, (t, o) => ((t * 10 | 0) % 2 ? "B" : o > 0 ? "b" : "h"));
  c.disc(67, 114, 3.6, (dx, dy) => (dx + dy < -0.4 ? "Z" : "Y"));
  // gantelet et manche
  forearm(c, 62, 102, 84, 140, 10, ["G", "g", "m"]);
  fist(c, 60, 100, 7.5, true);
  return { main: rasterize(c.grid(), pal), pivot: [62, 104], tip: [22, 4] };
}

function fpShield(pal: Palette): PixImage {
  const c = new Chars(70, 90);
  // écu : bord métallique, champ aux couleurs de l'équipe, umbo doré
  for (let y = 0; y < 86; y++) {
    const half = y < 50 ? 32 : 32 * Math.sqrt(Math.max(0, 1 - ((y - 50) / 36) ** 2));
    for (let x = -half; x <= half; x++) {
      const edge = half - Math.abs(x) < 3 || y < 3;
      c.set(35 + x, y + 2, edge ? (x < 0 ? "G" : "g") : y < 14 ? "L" : x > half * 0.4 ? "t" : "T");
    }
  }
  c.band(35, 10, 35, 78, () => 2, () => "Y");
  c.band(10, 34, 60, 34, () => 2, () => "Y");
  c.disc(35, 34, 6, (dx, dy) => (dx + dy < -0.5 ? "Z" : dx + dy > 0.6 ? "y" : "Y"));
  return rasterize(c.grid(), pal);
}

function fpBow(pal: Palette): FpWeapon {
  const c = new Chars(110, 140);
  // bois de l'arc : arc de cercle, poignée enveloppée de cuir
  const bx = (t: number) => 46 - 24 * Math.sin(Math.PI * t), by = (t: number) => 6 + 120 * t;
  for (let i = 0; i < 160; i++) {
    const t = i / 160, x = bx(t), y = by(t);
    const grip = Math.abs(t - 0.5) < 0.07;
    for (let o = -2.5; o <= 2.5; o += 0.5) c.set(x + o, y, grip ? (o < 0 ? "D" : "d") : o < -1 ? "B" : o < 1 ? "b" : "h");
  }
  // corde tendue jusqu'à la main droite, flèche encochée vers le centre
  const nx = 92, ny = 82;
  for (const [x0, y0] of [[bx(0), by(0)], [bx(1), by(1)]]) {
    const n = Math.hypot(nx - x0, ny - y0);
    for (let s = 0; s <= n; s += 0.5) c.set(x0 + (nx - x0) * s / n, y0 + (ny - y0) * s / n, "u");
  }
  c.band(nx - 2, ny - 1, 14, 62, () => 1, (_t, o) => (o < 0 ? "h" : "b"));
  c.band(18, 63, 8, 60, () => 2.2, (t) => (t > 0.6 ? "G" : "g"));
  c.band(nx - 6, ny + 1, nx + 4, ny - 3, () => 3, (_t, o) => (o < 0 ? "x" : "R"));
  // main gauche sur la poignée, main droite à la corde
  forearm(c, 24, 68, -10, 110, 8, ["o", "N", "n"]);
  fist(c, 24, 66, 6.5);
  forearm(c, nx + 2, ny + 4, 118, 150, 10, ["o", "N", "n"]);
  fist(c, nx + 2, ny + 3, 6.5);
  return { main: rasterize(c.grid(), pal), pivot: [92, 84], tip: [8, 60] };
}

function fpStaff(pal: Palette): FpWeapon {
  const c = new Chars(80, 140);
  // hampe de bois noueux, tête en griffe qui tient l'orbe
  c.band(58, 138, 30, 26, () => 2.6, (t, o) => ((t * 14 | 0) % 5 === 0 ? "B" : o < -0.2 ? "h" : o < 0.5 ? "b" : "B"));
  c.band(30, 26, 20, 10, () => 1.6, () => "b");
  c.band(30, 26, 40, 10, () => 1.6, () => "B");
  c.band(30, 26, 30, 6, () => 1.4, () => "h");
  c.disc(30, 14, 7.5, (dx, dy) => (dx * dx + dy * dy < 0.15 ? "Z" : dx + dy < -0.3 ? "a" : "A"));
  // main et manche violette
  forearm(c, 52, 106, 78, 146, 11, ["q", "P", "p"]);
  fist(c, 50, 104, 7);
  return { main: rasterize(c.grid(), pal), pivot: [50, 104], tip: [30, 14] };
}

function fpMace(pal: Palette): FpWeapon {
  const c = new Chars(80, 130);
  // manche, tête à ailettes avec anneau doré
  c.band(62, 120, 36, 40, () => 2.4, (t, o) => ((t * 12 | 0) % 3 === 0 ? "y" : o < 0 ? "b" : "B"));
  c.disc(32, 30, 13, (dx, dy) => (dx + dy < -0.6 ? "G" : dx + dy < 0.3 ? "g" : "m"));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + 0.3;
    c.band(32 + Math.cos(a) * 10, 30 + Math.sin(a) * 10, 32 + Math.cos(a) * 18, 30 + Math.sin(a) * 18, (t) => 2.6 * (1 - t), () => (i < 3 ? "G" : "g"));
  }
  c.band(38, 40, 44, 48, () => 2.6, (_t, o) => (o < 0 ? "Y" : "y"));
  forearm(c, 56, 106, 82, 136, 11, ["u", "W", "V"]);
  fist(c, 54, 104, 7);
  return { main: rasterize(c.grid(), pal), pivot: [54, 104], tip: [32, 30] };
}

/** Main gauche du prêtre : la lumière sacrée qu'il tient en paume. */
function fpHolyHand(pal: Palette): PixImage {
  const c = new Chars(50, 70);
  forearm(c, 26, 34, 10, 76, 11, ["u", "W", "V"]);
  c.disc(26, 30, 9, (dx, dy) => (dy > 0.3 ? "S" : "s"));
  for (let i = -2; i <= 2; i++) c.rect(26 + i * 4 - 1, 18 - (2 - Math.abs(i)) * 2, 3, 8, i === 2 ? "S" : "s");
  return rasterize(c.grid(), pal);
}

const fpCache = new Map<string, FpWeapon>();
/** Arme au premier plan d'une classe (couleur d'équipe pour les manches et le bouclier). */
export function fpWeapon(cls: HeroClass, color: number): FpWeapon {
  const key = `${cls}:${color}`;
  let w = fpCache.get(key);
  if (w) return w;
  const pal = teamPalette(color);
  switch (cls) {
    case "warrior": w = fpSword(pal); w.off = fpShield(pal); break;
    case "ranger": w = fpBow(pal); break;
    case "mage": w = fpStaff(pal); break;
    default: w = fpMace(pal); w.off = fpHolyHand(pal); break;
  }
  fpCache.set(key, w);
  return w;
}
