// ─────────────────────────────────────────────────────────────
//  Armes des héros en vue à la première personne (au premier plan)
//  et armes tenues en main (vue de dessus, silhouettes vues par les
//  autres joueurs). Pixel art détaillé, ombré par le peintre HD
//  (hdpaint.ts) dans le même style que les héros et les monstres.
// ─────────────────────────────────────────────────────────────
import type { HeroClass } from "../../shared/constants";
import { Painter, R, teamRamp, type Ramp } from "./hdpaint";
import type { PixImage } from "./pixelart";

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

/** Avant-bras qui part du bord de l'écran jusqu'au poignet, avec un revers de manche. */
function forearm(p: Painter, hx: number, hy: number, ex: number, ey: number, w: number, sleeve: Ramp, cuff?: Ramp) {
  p.limb(ex, ey, hx, hy, w, w * 0.78, sleeve, { pat: (x, y) => (((x - y) & 7) === 0 ? -1 : 0) });
  if (cuff) {
    const t = 0.78, cx = ex + (hx - ex) * t, cy = ey + (hy - ey) * t;
    p.limb(cx, cy, ex + (hx - ex) * 0.9, ey + (hy - ey) * 0.9, w * 0.9, w * 0.86, cuff);
  }
}

/** Poing serré autour d'une poignée orientée (ax, ay) : quatre doigts et le pouce. */
function fist(p: Painter, x: number, y: number, r: number, ax: number, ay: number, skin: Ramp = R.skin) {
  const n = Math.hypot(ax, ay), ux = ax / n, uy = ay / n, px = -uy, py = ux;
  p.ell(x + px * r * 0.35, y + py * r * 0.35, r, r * 0.95, skin);
  for (let i = 0; i < 4; i++) {
    const t = (i - 1.5) * r * 0.48;
    p.ell(x + ux * t - px * r * 0.45, y + uy * t - py * r * 0.45, r * 0.36, r * 0.32, skin);
  }
  p.limb(x + px * r * 0.6 - ux * r * 0.6, y + py * r * 0.6 - uy * r * 0.6, x - px * r * 0.2 - ux * r * 0.95, y - py * r * 0.2 - uy * r * 0.95, r * 0.4, r * 0.32, skin);
}

/** Lame droite de (x0,y0) (garde) à (x1,y1) (pointe) : deux pans biseautés, gorge centrale, fil brillant. */
function blade(p: Painter, x0: number, y0: number, x1: number, y1: number, hw: number, metal: Ramp = R.steel) {
  const len = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / len, uy = (y1 - y0) / len, nx = -uy, ny = ux;
  const tipK = 1 - (hw * 2.4) / len;
  const at = (t: number, o: number): [number, number] => [x0 + (x1 - x0) * t + nx * o, y0 + (y1 - y0) * t + ny * o];
  // pan clair (vers la lumière) et pan sombre
  const lightSide = nx * -0.5 + ny * -0.72 > 0 ? 1 : -1;
  for (const s of [1, -1]) {
    const pts: [number, number][] = [at(0, 0), at(0, s * hw), at(tipK, s * hw), at(1, 0)];
    const lit = s === lightSide;
    p.poly(pts, metal, { n: lit ? [-0.45, -0.55, 0.7] : [0.55, 0.45, 0.7], rim: false });
  }
  // gorge (rainure) sur les deux tiers
  for (let t = 0.04; t < 0.66; t += 0.5 / len) { const [x, y] = at(t, -lightSide * 0.6); p.px(x, y, metal[1]); }
  // fil de la lame, côté lumière
  for (let t = 0; t < tipK; t += 0.5 / len) { const [x, y] = at(t, lightSide * (hw - 0.4)); p.px(x, y, metal[4]); }
  const [tx, ty] = at(0.97, 0); p.px(tx, ty, metal[4]);
}

function fpSword(team: Ramp): FpWeapon {
  const p = new Painter(80, 130);
  // gantelet et brassard d'acier
  p.limb(86, 142, 63, 104, 11, 8.6, R.steel, { pat: (x, y) => ((x * 3 + y * 8) % 40 < 3 ? -2 : 0) });
  p.limb(76, 126, 72, 120, 11, 10.6, team);
  // lame
  blade(p, 53, 84, 22, 3, 4.4);
  // garde dorée à quillons recourbés, gemme
  p.limb(38, 78, 66, 92, 2.8, 2.8, R.gold);
  p.ell(37, 77, 2.6, 2.6, R.gold); p.ell(67, 93, 2.6, 2.6, R.gold);
  p.ell(52, 85, 3.2, 3.2, R.gold);
  p.ell(52, 85, 1.7, 1.7, R.red, { amb: 0.6 });
  // fusée gainée de cuir, pommeau
  p.limb(55, 89, 66, 111, 2.6, 2.6, R.leather, { pat: (x, y) => (((x + y * 2) % 5) === 0 ? -2 : 0) });
  p.ell(67, 114, 4, 4, R.gold);
  p.px(66, 112.5, "#fff2a8");
  // poing ganté d'acier sur la fusée
  fist(p, 60, 100, 7.6, 11, 22, R.steel);
  for (let i = 0; i < 4; i++) p.px(56 + i * 1.6, 93 + i * 3.4, "#262a36");
  return { main: p.image(), pivot: [62, 104], tip: [22, 4] };
}

function fpShield(team: Ramp): PixImage {
  const p = new Painter(70, 92);
  const cx = 35;
  const half = (y: number) => (y < 48 ? 32 : 32 * Math.sqrt(Math.max(0, 1 - ((y - 48) / 40) ** 2)));
  const inShield = (x: number, y: number, inset: number) => y >= 2 + inset && y <= 88 - inset && Math.abs(x - cx) <= half(y) - inset;
  // bord d'acier
  p.shape(0, 0, 70, 92, R.steel, (x, y) => (inShield(x, y, 0) ? [(x - cx) / 40, -0.2, 0.9] : null));
  // champ aux couleurs de l'équipe, bombé
  p.shape(0, 0, 70, 92, team, (x, y) => (inShield(x, y, 3.4) ? [(x - cx) / 36 * 0.9, (y - 40) / 160, Math.sqrt(1 - ((x - cx) / 36 * 0.9) ** 2)] : null), {
    pat: (x, y) => ((x * 7 + y * 13) % 53 === 0 ? -1 : 0),
  });
  // croix dorée et umbo
  p.limb(cx, 10, cx, 80, 2.4, 2.4, R.gold, { clip: (x, y) => inShield(x, y, 3.4) });
  p.limb(8, 34, 62, 34, 2.4, 2.4, R.gold, { clip: (x, y) => inShield(x, y, 3.4) });
  p.ell(cx, 34, 7, 7, R.steel);
  p.ell(cx, 34, 3.6, 3.6, R.gold);
  // rivets du bord
  for (let y = 8; y < 80; y += 9) for (const s of [-1, 1]) { const x = cx + s * (half(y) - 1.7); p.px(x, y, "#eef2fa").px(x + 0.6, y + 0.8, "#4c5466"); }
  // éraflures
  p.line(16, 54, 22, 60, team[1]).line(48, 18, 52, 24, team[1]);
  return p.image();
}

function fpBow(team: Ramp): FpWeapon {
  const p = new Painter(110, 140);
  // arc recourbé : bois verni, extrémités en corne, poignée de cuir
  const bx = (t: number) => 46 - 24 * Math.sin(Math.PI * t) + (t < 0.08 ? (0.08 - t) * 70 : t > 0.92 ? (t - 0.92) * 70 : 0);
  const by = (t: number) => 6 + 120 * t;
  for (let i = 0; i < 48; i++) {
    const t0 = i / 48, t1 = (i + 1) / 48;
    const grip = Math.abs(t0 - 0.5) < 0.07;
    const tipPart = t0 < 0.08 || t0 > 0.9;
    const w = grip ? 3.6 : 3.2 - Math.abs(t0 - 0.5) * 3.2;
    p.limb(bx(t0), by(t0), bx(t1), by(t1), w, w, grip ? R.leather : tipPart ? R.bone : R.wood, { rim: false, pat: grip ? (x, y) => (y % 3 === 0 ? -1 : 0) : undefined });
  }
  // corde tendue jusqu'à la main droite
  const nx = 92, ny = 82;
  for (const t of [0.005, 0.995]) p.line(bx(t), by(t), nx, ny, "#ece4d0");
  // flèche encochée : fût, pointe d'acier, empennage rouge
  p.limb(nx - 2, ny - 1, 16, 62, 1.1, 1.1, R.wood, { rim: false });
  p.poly([[16, 59.6], [16, 64.4], [6, 61]], R.steel, { n: [-0.3, -0.6, 0.75] });
  p.poly([[nx - 9, ny - 4.4], [nx - 1, ny - 3.6], [nx - 2, ny - 1.6], [nx - 10, ny - 2.2]], R.red, { n: [0, -0.6, 0.8] });
  p.poly([[nx - 9, ny + 0.4], [nx - 1, ny + 1.4], [nx - 2, ny + 2.6], [nx - 10, ny + 2]], R.red, { n: [0, 0.6, 0.8] });
  // main gauche sur la poignée (gant de cuir), main droite à la corde
  forearm(p, 25, 70, -12, 112, 8.6, team, R.leather);
  fist(p, 25, 66, 6.6, 0, 1, R.leather);
  forearm(p, nx + 3, ny + 5, 120, 152, 10, team, R.leather);
  fist(p, nx + 2, ny + 3, 6.8, 1, 0.3, R.skin);
  return { main: p.image(), pivot: [92, 84], tip: [8, 60] };
}

function fpStaff(team: Ramp): FpWeapon {
  const p = new Painter(80, 140);
  // hampe de bois noueux
  p.limb(58, 140, 30, 26, 3, 2.6, R.wood, { pat: (x, y) => (((x * 5 + y) % 9) === 0 ? -1 : ((y * 3) % 17 === 0 ? 1 : 0)) });
  for (const [x, y] of [[47, 98], [40, 70], [35, 48]]) p.ell(x, y, 3.2, 2.4, R.wood);
  // tête en griffes qui enserre l'orbe
  for (const [ex, ey, w] of [[19, 9, 1.8], [41, 9, 1.8], [31, 4, 1.5]] as const) {
    p.limb(30, 27, (30 + ex) / 2 + (ex - 30) * 0.4, (27 + ey) / 2, 2.2, w, R.wood);
    p.limb((30 + ex) / 2 + (ex - 30) * 0.4, (27 + ey) / 2, ex, ey, w, 0.7, R.wood);
  }
  p.ell(30, 15, 8, 8, R.molten, { amb: 0.55 });
  p.ell(28, 12.5, 2.6, 2.4, ["#fff2b0", "#fff6c8", "#fffae0", "#ffffff", "#ffffff"], { rim: false });
  // griffes avant par-dessus l'orbe
  p.limb(30, 26, 24, 18, 2, 1.2, R.wood);
  p.limb(30, 26, 36, 18, 2, 1.2, R.wood);
  // main et manche de robe aux couleurs de l'équipe, revers violet
  forearm(p, 53, 108, 80, 150, 12, team, R.purple);
  fist(p, 50, 104, 7.4, -0.5, -1, R.skin);
  return { main: p.image(), pivot: [50, 104], tip: [30, 14] };
}

function fpMace(team: Ramp): FpWeapon {
  const p = new Painter(80, 130);
  // manche de bois cerclé d'or, poignée de cuir
  p.limb(64, 122, 36, 40, 2.6, 2.6, R.wood);
  p.limb(62, 116, 52, 90, 2.9, 2.9, R.leather, { pat: (x, y) => (((x + y * 2) % 5) === 0 ? -2 : 0) });
  for (const t of [0.35, 0.62, 0.9]) p.limb(64 - 28 * t, 122 - 82 * t, 64 - 28 * (t + 0.03), 122 - 82 * (t + 0.03), 3.2, 3.2, R.gold);
  // tête à ailettes d'acier
  p.ell(32, 30, 10, 10, R.steel);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.2;
    p.poly([[32 + Math.cos(a - 0.22) * 8, 30 + Math.sin(a - 0.22) * 8], [32 + Math.cos(a) * 17, 30 + Math.sin(a) * 17], [32 + Math.cos(a + 0.22) * 8, 30 + Math.sin(a + 0.22) * 8]], R.steel, { n: [Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0.7] });
  }
  p.ell(32, 30, 4.4, 4.4, R.gold);
  p.px(31, 28.6, "#fff2a8");
  p.limb(38, 39, 43, 46, 3.4, 3.4, R.gold);
  // main et manche blanche à revers d'or
  forearm(p, 56, 108, 84, 140, 11.6, R.white, team);
  fist(p, 54, 104, 7.2, -0.32, -1, R.skin);
  return { main: p.image(), pivot: [54, 104], tip: [32, 30] };
}

/** Main gauche du prêtre : la lumière sacrée qu'il tient en paume ouverte. */
function fpHolyHand(team: Ramp): PixImage {
  const p = new Painter(52, 72);
  forearm(p, 26, 38, 8, 80, 11, R.white, team);
  // paume ouverte, doigts tendus vers le haut
  p.ell(26, 32, 8.4, 7.6, R.skin);
  const fingers: [number, number, number][] = [[-6.4, 20, 2], [-2.4, 15, 2.1], [1.8, 14.4, 2.1], [5.8, 17.4, 2]];
  for (const [dx, ty, w] of fingers) p.limb(26 + dx * 0.8, 28, 26 + dx, ty, w, w * 0.9, R.skin);
  p.limb(32, 34, 38, 27, 2.2, 1.8, R.skin);
  p.line(22, 33, 29, 31, "#d08a66");
  return p.image();
}

const fpCache = new Map<string, FpWeapon>();
/** Bordeaux « Nuit de Velours » des manches et du bouclier (la couleur d'équipe reste sur la carte et les noms). */
const VELVET = 0x8a3a5e;
/** Arme au premier plan d'une classe. */
export function fpWeapon(cls: HeroClass, _color: number): FpWeapon {
  const key = cls;
  let w = fpCache.get(key);
  if (w) return w;
  const team = teamRamp(VELVET);
  switch (cls) {
    case "warrior": w = fpSword(team); w.off = fpShield(team); break;
    case "ranger": w = fpBow(team); break;
    case "mage": w = fpStaff(team); break;
    default: w = fpMace(team); w.off = fpHolyHand(team); break;
  }
  fpCache.set(key, w);
  return w;
}

// ── Armes tenues en main (vue de dessus et silhouettes des autres héros) ──
/**
 * Arme d'une classe dessinée horizontalement, poignée à gauche, pointe à droite
 * (l'arc est vertical, corde à droite). Même taille que l'ancienne texture
 * agrandie ×2, mais avec deux fois plus de détail.
 */
export function heldWeaponHD(cls: string): PixImage | null {
  switch (cls) {
    case "warrior": {
      const p = new Painter(46, 14);
      blade(p, 15, 7, 44.6, 7, 2.6);
      p.limb(13.4, 2, 13.4, 12, 1.4, 1.4, R.gold);
      p.limb(3, 7, 12, 7, 1.9, 1.9, R.leather, { pat: (x) => (x % 2 ? -1 : 0) });
      p.ell(2.4, 7, 2, 2, R.gold);
      return p.image();
    }
    case "ranger": {
      const p = new Painter(26, 28);
      for (let i = 0; i < 24; i++) {
        const t0 = i / 24, t1 = (i + 1) / 24;
        const x = (t: number) => 5 + 8 * Math.sin(Math.PI * t), y = (t: number) => 2 + 24 * t;
        p.limb(x(t0), y(t0), x(t1), y(t1), 1.3, 1.3, Math.abs(t0 - 0.5) < 0.08 ? R.leather : R.wood, { rim: false });
      }
      p.line(5, 2, 5, 26, "#ece4d0");
      return p.image();
    }
    case "mage": {
      const p = new Painter(40, 12);
      p.limb(1.5, 6.4, 30, 6, 1.4, 1.5, R.wood, { pat: (x) => (x % 5 === 0 ? -1 : 0) });
      p.limb(29, 6, 33, 2, 0.8, 0.5, R.wood); p.limb(29, 6, 33, 10, 0.8, 0.5, R.wood);
      p.ell(34.6, 6, 3.6, 3.6, R.purple, { amb: 0.5 });
      p.px(33.6, 4.8, "#ffffff");
      return p.image();
    }
    case "priest": {
      const p = new Painter(38, 14);
      p.limb(1.5, 7, 26, 7, 1.5, 1.5, R.wood);
      p.limb(18, 7, 24, 7, 1.7, 1.7, R.gold);
      p.ell(30, 7, 4.6, 4.6, R.steel);
      for (const [dx, dy] of [[0, -5.6], [0, 5.6], [5.4, 0], [3.8, -3.8], [3.8, 3.8]]) p.ell(30 + dx, 7 + dy, 1.5, 1.5, R.steel);
      p.ell(30, 7, 1.8, 1.8, R.gold);
      return p.image();
    }
  }
  return null;
}
