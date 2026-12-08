// ─────────────────────────────────────────────────────────────
//  Monstres en pixel art détaillé (résolution double de l'ancienne
//  grille). Chaque image garde exactement la taille de texture de
//  l'ancienne version (grille + marge, ×2) : la vue de dessus du
//  Maître ne bouge pas, la vue à la première personne gagne le
//  double de détail. Deux images d'animation par monstre.
// ─────────────────────────────────────────────────────────────
import { Painter, R, type Ramp } from "./hdpaint";
import type { PixImage } from "./pixelart";

const RED_EYE = "#ff4030", RED_EYE_HI = "#ffd0a0";
const dim = (r: Ramp, k = 1): Ramp => r.map((_, i, a) => a[Math.max(0, i - k)]);

/** Taille de texture de chaque monstre (identique à l'ancienne : (grille + 2) × 2). */
export const MON_HD_SIZE: Record<string, [number, number]> = {
  mimic: [36, 36], grunt: [36, 36], archer: [36, 34], brute: [52, 50], necro: [36, 36],
  boss: [68, 62], lich: [56, 62], spider: [76, 58], spiderling: [38, 28], scout: [36, 36], goblin: [36, 36],
};

const DRAW: Record<string, (p: Painter, f: number) => void> = {
  // ── Squelette en armes ──
  grunt(p, f) {
    const cx = 17, bone = R.bone, dark = "#3c3626";
    const lift = f ? 1.5 : 0;
    // jambes osseuses
    for (const [sx, l] of [[-1, 0], [1, lift]] as const) {
      const kx = cx + sx * 3, fy = 31.5 - l;
      p.limb(cx + sx * 2, 22, kx, 26.5 - l * 0.5, 1.1, 1, bone);
      p.ell(kx, 26.5 - l * 0.5, 1.3, 1.2, bone);
      p.limb(kx, 26.5 - l * 0.5, kx + sx * 0.2, fy - 1, 1, 0.9, bone);
      p.ell(kx + sx * 0.8, fy - 0.4, 1.9, 1, bone);
    }
    // bassin, colonne
    p.ell(cx, 21.6, 3.6, 1.7, bone);
    p.px(cx - 1.4, 21.6, dark).px(cx + 1.4, 21.6, dark);
    p.limb(cx, 15, cx, 21, 0.9, 0.9, bone);
    // bras gauche (bouclier rond cabossé)
    p.limb(cx - 4.6, 13.6, cx - 6.4, 18.2, 0.9, 0.8, bone);
    p.limb(cx - 6.4, 18.2, cx - 5.6, 22.4, 0.8, 0.8, bone);
    // cage thoracique
    p.ell(cx, 16.4, 4.6, 3.8, bone);
    for (const y of [14.6, 16.3, 18]) { p.line(cx - 3.4, y, cx - 1, y, dark); p.line(cx + 1, y, cx + 3.4, y, dark); }
    p.line(cx, 13.4, cx, 19.6, "#a89e80");
    p.limb(cx - 5, 12.8, cx + 5, 12.8, 0.8, 0.8, bone);
    // vieux bouclier rond tenu à gauche
    p.ell(cx - 7.4, 21, 3.8, 4.2, R.wood, { pat: (x) => (x % 3 === 0 ? -1 : 0) });
    p.ell(cx - 7.4, 21, 1.3, 1.3, R.iron);
    p.line(cx - 11, 21, cx - 3.8, 21, "#3c3644");
    // bras droit qui brandit l'épée rouillée
    p.limb(cx + 4.6, 13.6, cx + 7.2, 17.2, 0.9, 0.8, bone);
    p.limb(cx + 7.2, 17.2, cx + 9.2, 14.6, 0.8, 0.8, bone);
    const rust = ["#2a1e16", "#5a4a40", "#8c8478", "#b8b0a2", "#e0dccf"];
    p.limb(cx + 9.8, 13.6, cx + 13, 3, 1.1, 0.6, rust, { pat: (x, y) => ((x * 7 + y * 3) % 11 === 0 ? -2 : 0) });
    p.limb(cx + 7.6, 13.2, cx + 12, 14.6, 0.7, 0.7, R.iron);
    p.ell(cx + 9.4, 14.6, 1.2, 1.2, bone);
    // crâne : orbites creuses, lueur rouge
    p.ell(cx, 7.8, 4.6, 4.4, bone);
    p.ell(cx, 11.4, 2.9, 1.5, bone);
    for (const sx of [-1, 1]) { p.ell(cx + sx * 1.8, 8.2, 1.3, 1.2, R.iron, { level: 0, rim: false }); p.px(cx + sx * 1.8, 8.2, RED_EYE); }
    p.px(cx, 10, dark).px(cx - 0.6, 10.4, dark);
    for (let x = -2; x <= 2; x++) p.px(cx + x, 11.6, x % 2 ? dark : "#fbf7ea");
    p.line(cx - 2.5, 4.6, cx - 1, 5.6, "#a89e80");
  },

  // ── Gobelin archer ──
  archer(p, f) {
    const cx = 16;
    const lift = f ? 1.5 : 0;
    for (const [sx, l] of [[-1, 0], [1, lift]] as const) {
      p.limb(cx + sx * 2.2, 22, cx + sx * 2.6, 27 - l, 1.6, 1.4, R.leather);
      p.ell(cx + sx * 2.9, 29.4 - l, 2, 1.4, R.wood);
    }
    // tunique de cuir, ceinture
    p.poly([[cx - 4.6, 14.5], [cx + 4.6, 14.5], [cx + 5.4, 23.5], [cx - 5.4, 23.5]], R.leather, { bulge: { cx, hw: 6 }, pat: (x, y) => (y > 21 && x % 3 === 0 ? -1 : 0) });
    p.limb(cx - 4.8, 20.2, cx + 4.8, 20.2, 0.9, 0.9, R.wood);
    p.ell(cx, 20.2, 1.2, 1, R.gold, { level: 3 });
    // bras gauche ballant, bras droit tenant l'arc
    p.limb(cx - 4.8, 15.2, cx - 6.4, 20.4, 1.4, 1.2, R.goblin);
    p.ell(cx - 6.4, 21, 1.4, 1.4, R.goblin);
    p.limb(cx + 4.8, 15.2, cx + 9.4, 17.6, 1.4, 1.2, R.goblin);
    // arc tendu verticalement + flèche
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, y = 3.5 + 24 * t, x = cx + 11.4 + 3.2 * Math.sin(Math.PI * t);
      p.ell(x, y, 0.9, 0.9, R.wood, { rim: false });
    }
    p.line(cx + 11.4, 3.5, cx + 11.4, 27.5, "#ece4d0");
    p.ell(cx + 10, 17.6, 1.5, 1.5, R.goblin);
    p.line(cx + 6, 13, cx + 15.5, 13, "#a89e86").px(cx + 15.6, 13, "#e2e6ee").px(cx + 6, 12.2, "#d8403a").px(cx + 6, 13.8, "#d8403a");
    // tête : oreilles pointues, capuche de cuir
    p.limb(cx - 4, 8.4, cx - 9, 6.6, 1.4, 0.4, R.goblin);
    p.limb(cx + 4, 8.4, cx + 9, 6.6, 1.4, 0.4, R.goblin);
    p.ell(cx, 8.6, 4.6, 4.4, R.goblin);
    p.poly([[cx - 5, 8], [cx - 4, 3.6], [cx, 2], [cx + 4, 3.6], [cx + 5, 8], [cx + 3, 6], [cx - 3, 6]], R.leather, { bulge: { cx, hw: 5 } });
    for (const sx of [-1, 1]) { p.px(cx + sx * 1.8, 8.4, RED_EYE); p.px(cx + sx * 1.8 + 0.6 * sx, 8.4, "#2a0808"); }
    p.px(cx, 10, "#33582a");
    p.line(cx - 1.6, 11.4, cx + 1.6, 11.4, "#1a2c12");
    p.px(cx - 1, 12, "#fbf7ea").px(cx + 1, 12, "#fbf7ea");
  },

  // ── Ogre à la massue ──
  brute(p, f) {
    const cx = 24;
    const lift = f ? 2 : 0;
    // jambes trapues
    for (const [sx, l] of [[-1, 0], [1, lift]] as const) {
      p.limb(cx + sx * 5.6, 36, cx + sx * 6.4, 42 - l, 3.8, 3.4, R.ogre);
      p.ell(cx + sx * 6.8, 44.6 - l, 4, 2.4, R.leather);
    }
    // bras gauche (derrière la panse)
    p.limb(cx - 11, 20, cx - 14.4, 30, 3.8, 3.4, R.ogre);
    p.limb(cx - 14.4, 30, cx - 13, 36, 3.2, 3, R.ogre);
    p.ell(cx - 13, 37.4, 3.4, 3, R.ogre);
    // corps massif, panse plus claire
    p.ell(cx, 27, 12, 11.4, R.ogre);
    p.ell(cx + 0.5, 31, 8, 6.6, ["#43592a", "#67803a", "#91a858", "#a8bc70", "#c8dc96"], { rim: false, pat: (x, y) => (y === 31 && Math.abs(x - cx) < 1 ? -2 : 0) });
    // pagne de cuir et ceinture
    p.poly([[cx - 10, 33.5], [cx + 10, 33.5], [cx + 9, 39], [cx + 3, 41], [cx - 3, 41], [cx - 9, 39]], R.leather, { bulge: { cx, hw: 11 }, pat: (x) => (x % 4 === 0 ? -1 : 0) });
    p.limb(cx - 10.5, 33.4, cx + 10.5, 33.4, 1.4, 1.4, R.wood);
    p.ell(cx, 33.4, 2.2, 1.8, R.iron);
    // cicatrices
    p.line(cx - 6, 22, cx - 3, 25, "#43592a").line(cx + 4, 20, cx + 6, 23, "#43592a");
    // épaules et bras droit qui tient la massue
    p.ell(cx - 9.6, 18.6, 4.6, 3.8, R.ogre);
    p.ell(cx + 9.6, 18.6, 4.6, 3.8, R.ogre);
    p.limb(cx + 11, 20, cx + 15.4, 28, 3.8, 3.4, R.ogre);
    p.limb(cx + 15.4, 28, cx + 18.6, 23, 3.2, 3, R.ogre);
    // massue noueuse cloutée posée sur l'épaule
    p.limb(cx + 18.6, 26, cx + 21.4, 5, 1.8, 4.2, R.wood, { pat: (x, y) => ((x + y * 2) % 7 === 0 ? -1 : 0) });
    for (const [x, y] of [[cx + 20.2, 8], [cx + 22.8, 12], [cx + 19.2, 14.4], [cx + 22.4, 6]]) { p.px(x, y, "#9a98a8"); p.px(x + 1, y + 1, "#2e2c38"); }
    p.ell(cx + 18.8, 24.6, 3, 2.8, R.ogre);
    // tête : petite, front bas, défenses
    p.ell(cx, 10.4, 6.6, 6, R.ogre);
    for (const sx of [-1, 1]) {
      p.line(cx + sx * 1.2, 8.4, cx + sx * 4.2, 7.2, "#43592a");
      p.px(cx + sx * 2.4, 9.4, RED_EYE).px(cx + sx * 2.4 + sx, 9.4, "#2a0808");
      p.limb(cx + sx * 3, 14.2, cx + sx * 3.8, 10.8, 1, 0.4, R.bone);
    }
    p.ell(cx, 11.6, 1.6, 1.2, R.ogre, { level: 1 });
    p.line(cx - 3, 14.6, cx + 3, 14.6, "#252e14");
    p.limb(cx - 6.6, 10, cx - 8.6, 8.6, 1.4, 0.8, R.ogre);
    p.limb(cx + 6.6, 10, cx + 8.6, 8.6, 1.4, 0.8, R.ogre);
  },

  // ── Nécromancien ──
  necro(p, f) {
    const cx = 15;
    const sway = f ? 1 : 0;
    // bâton à flamme d'or
    p.limb(cx + 10, 30, cx + 10.6, 8, 0.9, 0.9, R.wood);
    p.ell(cx + 10.6, 7, 2, 2.2, R.gold);
    p.limb(cx + 9, 6, cx + 8.6, 3.4, 0.6, 0.3, R.gold);
    p.limb(cx + 12.2, 6, cx + 12.6, 3.4, 0.6, 0.3, R.gold);
    p.ell(cx + 10.6, 4.6, 1.6, 2.4, R.molten, { amb: 0.7, rim: false });
    p.px(cx + 10.6, 3.4, "#fff8d0");
    // robe longue, ourlet en lambeaux
    p.poly([[cx - 4.6, 13.6], [cx + 4.6, 13.6], [cx + 8 + sway * 0.5, 29], [cx - 8 + sway * 0.5, 29]], R.robeDark, { bulge: { cx, hw: 8.5 }, pat: (x) => ((x + 40) % 4 === 0 ? -1 : 0) });
    for (let x = -7; x <= 7; x += 2) { const xx = cx + x + sway * 0.5; p.erase(xx, 28); p.erase(xx, 28.6); if ((x + 7) % 4 === 0) p.erase(xx + 1, 27.4); }
    // étole violette et ceinture d'os
    p.poly([[cx - 1.6, 14], [cx + 1.6, 14], [cx + 1.4, 26], [cx - 1.4, 26]], R.purple, { bulge: { cx, hw: 3 } });
    p.limb(cx - 5.2, 20, cx + 5.2, 20, 0.9, 0.9, R.bone, { pat: (x) => (x % 2 ? -1 : 0) });
    p.ell(cx, 20, 1.6, 1.4, R.bone);
    p.px(cx - 0.5, 20, "#3c3626").px(cx + 0.5, 20, "#3c3626");
    // manches et mains osseuses
    p.limb(cx - 5, 14.8, cx - 7, 21, 2.2, 2.6, R.robeDark);
    p.ell(cx - 7, 22.4, 1.3, 1.4, R.bone);
    p.limb(cx + 5, 14.8, cx + 9, 17.6, 2.2, 2.6, R.robeDark);
    p.ell(cx + 10, 17.6, 1.4, 1.4, R.bone);
    // capuche profonde : visage blafard dans l'ombre, yeux verts
    p.ell(cx, 9.2, 5.6, 5.8, R.robeDark);
    p.limb(cx, 4.4, cx + 1.6, 1.8, 2, 0.6, R.robeDark);
    p.ell(cx, 10.4, 3.4, 3.6, R.iron, { level: 0, rim: false });
    p.ell(cx, 10.8, 2.6, 2.8, R.bone, { amb: 0.05 });
    p.px(cx - 1.2, 10.4, "#7dff9a").px(cx + 1.2, 10.4, "#7dff9a");
    p.px(cx, 11.6, "#3c3626").line(cx - 1, 12.8, cx + 1, 12.8, "#3c3626");
  },

  // ── Mimique : coffre à dents ──
  mimic(p, f) {
    const cx = 17;
    const open = f === 0;
    const top = open ? 13 : 16;          // haut de la caisse (bord de la mâchoire du bas)
    const lid = open ? 3 : 8;            // haut du couvercle relevé
    // petites pattes griffues
    for (const sx of [-1, 1]) { p.limb(cx + sx * 7, 28, cx + sx * 8.4, 31, 1.4, 1.1, R.iron); p.ell(cx + sx * 9, 31.4, 2, 0.9, R.iron); }
    // gueule : intérieur sombre
    p.poly([[cx - 10, lid + 5], [cx + 10, lid + 5], [cx + 10, top + 3], [cx - 10, top + 3]], R.tongue, { level: 0 });
    // caisse
    p.poly([[cx - 11, top], [cx + 11, top], [cx + 11, 29], [cx - 11, 29]], R.chest, { bulge: { cx, hw: 12 }, pat: (x, y) => ((y - top) % 4 === 3 ? -1 : 0) });
    // dents du bas
    for (let x = -9; x <= 9; x += 2.6) p.poly([[cx + x - 1.2, top + 0.6], [cx + x + 1.2, top + 0.6], [cx + x, top - 2.6]], R.bone, { rim: false });
    // langue qui pend par-dessus le bord
    if (open) {
      p.limb(cx + 1, top - 2, cx + 2.4, top + 6, 2.6, 2.2, R.tongue);
      p.line(cx + 1.6, top - 1, cx + 2.2, top + 6, "#7a1a2a");
    } else {
      p.limb(cx + 2, top - 1, cx + 3.4, top + 3.6, 1.8, 1.4, R.tongue);
    }
    // couvercle relevé, vu de l'intérieur sur le haut
    p.poly([[cx - 11, lid + 6.4], [cx - 11, lid + 1.4], [cx - 8, lid - 1.4], [cx + 8, lid - 1.4], [cx + 11, lid + 1.4], [cx + 11, lid + 6.4]], R.chest, { n: [0, -0.6, 0.8], pat: (x, y) => (y % 3 === 0 ? -1 : 0) });
    // dents du haut
    for (let x = -8; x <= 8; x += 2.6) p.poly([[cx + x - 1.2, lid + 6], [cx + x + 1.2, lid + 6], [cx + x, lid + (open ? 10 : 8.6)]], R.bone, { rim: false });
    // ferrures dorées
    p.limb(cx - 11, lid + 4.4, cx + 11, lid + 4.4, 0.9, 0.9, R.gold);
    p.limb(cx - 11, 27, cx + 11, 27, 0.9, 0.9, R.gold);
    for (const sx of [-1, 1]) { p.limb(cx + sx * 10.4, top, cx + sx * 10.4, 28.6, 0.9, 0.9, R.gold); p.limb(cx + sx * 10.4, lid, cx + sx * 10.4, lid + 6, 0.9, 0.9, R.gold); }
    // serrure dorée
    p.ell(cx, top + 4.6, 1.8, 2, R.gold);
    p.px(cx, top + 5, "#2a0808");
    // yeux rouges sur le couvercle
    for (const sx of [-1, 1]) { p.ell(cx + sx * 5.2, lid + 1.8, 1.6, 1.3, R.iron, { level: 0 }); p.px(cx + sx * 5.2, lid + 1.8, RED_EYE); p.px(cx + sx * 5.2 - 0.6, lid + 1.2, RED_EYE_HI); }
  },

  // ── Gardien du cœur : démon cuirassé ──
  boss(p, f) {
    const cx = 32;
    const lift = f ? 2.4 : 0;
    // jambes cuirassées
    for (const [sx, l] of [[-1, 0], [1, lift]] as const) {
      p.limb(cx + sx * 6, 40, cx + sx * 7.4, 49 - l, 4, 3.4, R.demon);
      p.ell(cx + sx * 7.4, 47.4 - l, 3.6, 3, R.iron);
      p.limb(cx + sx * 7.4, 49 - l, cx + sx * 7.8, 55 - l, 3.4, 3, R.iron);
      p.ell(cx + sx * 8.4, 56.8 - l, 4.6, 2.2, R.iron);
    }
    // jupe de mailles
    p.poly([[cx - 10, 36], [cx + 10, 36], [cx + 12, 44], [cx - 12, 44]], R.darksteel, { bulge: { cx, hw: 12 }, pat: (x, y) => ((x + y) % 2 ? -1 : 0) });
    // bras (derrière les épaulières)
    for (const sx of [-1, 1]) {
      p.limb(cx + sx * 14, 24, cx + sx * 18, 34, 4, 3.6, R.demon);
      p.limb(cx + sx * 18, 34, cx + sx * 17, 41, 3.6, 3.4, R.iron);
      // poings griffus
      p.ell(cx + sx * 17, 43, 3.6, 3.2, R.demon);
      for (let i = -1; i <= 1; i++) p.limb(cx + sx * 17 + i * 2, 45, cx + sx * 17 + i * 2.4, 48, 0.8, 0.3, R.bone);
    }
    // torse : cœur de lave visible sous l'armure fendue
    p.ell(cx, 30, 11.6, 10.6, R.demon);
    p.ell(cx, 30.6, 6.4, 6.4, R.molten, { amb: 0.6, rim: false });
    p.ell(cx, 30.6, 3, 3, ["#ffd870", "#ffe890", "#fff2b0", "#fff8d0", "#ffffff"], { amb: 0.8, rim: false });
    for (const [x0, y0, x1, y1] of [[-8, 22, -3, 28], [8, 22, 3, 28], [-7, 38, -3, 34], [7, 38, 3, 34]]) p.line(cx + x0, y0, cx + x1, y1, "#36121c");
    p.limb(cx - 11, 37, cx + 11, 37, 1.6, 1.6, R.iron);
    p.ell(cx, 37, 2.4, 2, R.gold);
    // épaulières à pointes
    for (const sx of [-1, 1]) {
      p.ell(cx + sx * 13.4, 21.6, 6.6, 5, R.iron);
      for (let i = 0; i < 3; i++) p.limb(cx + sx * (10 + i * 3.2), 18.4 - i * 0.4, cx + sx * (10.6 + i * 3.8), 13.4 - i * 0.6, 1.2, 0.3, R.steel);
      p.line(cx + sx * 9, 24.6, cx + sx * 18, 24.6, "#5e5668");
    }
    // tête : cornes recourbées, gueule, yeux ardents
    for (const sx of [-1, 1]) {
      p.limb(cx + sx * 5.6, 9, cx + sx * 11.4, 4.8, 2.4, 1.6, R.bone);
      p.limb(cx + sx * 11.4, 4.8, cx + sx * 12.6, 0.8, 1.6, 0.4, R.bone);
    }
    p.ell(cx, 12, 7, 7.4, R.demon);
    p.limb(cx - 5.8, 10.4, cx + 5.8, 10.4, 1.3, 1.3, R.demon, { pat: () => -1 });
    for (const sx of [-1, 1]) { p.ell(cx + sx * 2.8, 12, 1.7, 1, R.molten, { amb: 0.9, rim: false }); }
    p.poly([[cx - 3.6, 15.6], [cx + 3.6, 15.6], [cx + 2.4, 18.4], [cx - 2.4, 18.4]], R.iron, { level: 0, rim: false });
    for (let x = -3; x <= 3; x += 2) p.poly([[cx + x - 0.7, 15.6], [cx + x + 0.7, 15.6], [cx + x, 17.4]], R.bone, { rim: false });
    p.ell(cx, 17.8, 1.6, 0.6, R.molten, { amb: 0.8, rim: false });
  },

  // ── Liche ──
  lich(p, f) {
    const cx = 25, up = f ? -2 : 0;
    // bâton à âme (à droite)
    p.limb(cx + 19, 58 + up, cx + 19, 12 + up, 1, 1, R.wood);
    p.ell(cx + 19, 7 + up, 3.6, 3.8, R.soul, { amb: 0.6 });
    p.px(cx + 18, 6 + up, "#ffffff");
    p.limb(cx + 16.4, 10.6 + up, cx + 16, 5 + up, 0.7, 0.3, R.gold);
    p.limb(cx + 21.6, 10.6 + up, cx + 22, 5 + up, 0.7, 0.3, R.gold);
    // robe flottante en lambeaux
    p.poly([[cx - 7, 24 + up], [cx + 7, 24 + up], [cx + 13, 56 + up], [cx - 13, 56 + up]], R.robeDark, { bulge: { cx, hw: 13 }, pat: (x) => ((x + 40) % 5 === 0 ? -1 : 0) });
    for (let x = -12; x <= 12; x += 3) { for (let k = 0; k < 3 + ((x + 12) % 2) * 2; k++) p.erase(cx + x + 1, 56 + up - k); }
    // pans dorés
    for (const sx of [-1, 1]) p.poly([[cx + sx * 2, 26 + up], [cx + sx * 4.4, 26 + up], [cx + sx * 6.4, 52 + up], [cx + sx * 3, 52 + up]], R.purple, { n: [sx * 0.3, 0, 0.95] });
    // cage thoracique et gemme d'âme
    p.ell(cx, 30 + up, 6.4, 5.6, R.bone);
    for (const y of [27.4, 29.6, 31.8]) { p.line(cx - 5, y + up, cx - 1, y + up, "#3c3626"); p.line(cx + 1, y + up, cx + 5, y + up, "#3c3626"); }
    p.ell(cx, 30.4 + up, 2.2, 2.4, R.soul, { amb: 0.7 });
    // col haut et épaulières
    p.poly([[cx - 11, 22 + up], [cx - 5, 17 + up], [cx + 5, 17 + up], [cx + 11, 22 + up], [cx + 9, 25 + up], [cx - 9, 25 + up]], R.purple, { n: [0, -0.4, 0.9] });
    for (const sx of [-1, 1]) p.ell(cx + sx * 9.6, 22.4 + up, 4.4, 3.2, R.gold);
    // bras squelettiques, un vers le bâton
    p.limb(cx - 10, 24 + up, cx - 13.4, 34 + up, 2.8, 3.2, R.robeDark);
    p.limb(cx - 13.4, 35 + up, cx - 14, 39 + up, 0.8, 0.8, R.bone);
    for (let i = -1; i <= 1; i++) p.line(cx - 14 + i, 39 + up, cx - 14 + i * 1.6, 41.4 + up, "#ddd4b8");
    p.limb(cx + 10, 24 + up, cx + 15, 30 + up, 2.8, 3.2, R.robeDark);
    p.limb(cx + 15.4, 30 + up, cx + 18.4, 28 + up, 0.8, 0.8, R.bone);
    p.ell(cx + 19, 28 + up, 1.6, 1.8, R.bone);
    // crâne couronné, yeux d'âme
    p.ell(cx, 13 + up, 6.2, 6.4, R.bone);
    p.ell(cx, 18.4 + up, 3.8, 2, R.bone);
    for (const sx of [-1, 1]) { p.ell(cx + sx * 2.5, 13.4 + up, 1.8, 1.7, R.iron, { level: 0, rim: false }); p.ell(cx + sx * 2.5, 13.4 + up, 0.9, 0.9, R.soul, { level: 3, rim: false }); }
    p.px(cx, 16 + up, "#3c3626");
    for (let x = -3; x <= 3; x++) p.px(cx + x, 18.6 + up, x % 2 ? "#3c3626" : "#fbf7ea");
    p.poly([[cx - 6.4, 9 + up], [cx + 6.4, 9 + up], [cx + 6.6, 5 + up], [cx + 4.2, 6.6 + up], [cx + 2.2, 3 + up], [cx, 6 + up], [cx - 2.2, 3 + up], [cx - 4.2, 6.6 + up], [cx - 6.6, 5 + up]], R.gold, { n: [0, -0.3, 0.95] });
    for (const x of [-4, 0, 4]) p.px(cx + x, 7.6 + up, x ? "#48c8bc" : "#e0384a");
  },

  // ── Pillard : gobelin voûté, sac de butin ──
  scout(p, f) {
    const cx = 18;
    const st = f ? 1 : -1;
    for (const [sx, k] of [[-1, st], [1, -st]] as const) {
      p.limb(cx + sx * 1.8, 22, cx + sx * 2.4 + k * 1.6, 27.4, 1.5, 1.3, R.leather);
      p.ell(cx + sx * 2.6 + k * 1.6, 29.8, 2, 1.2, R.wood);
    }
    // sac d'or sur le dos (à gauche)
    p.ell(cx - 8.4, 17.6, 6, 6, ["#3a2810", "#6a4a1a", "#9a7430", "#c09a48", "#e0c070"], { pat: (x, y) => ((x * 2 + y) % 7 === 0 ? -1 : 0) });
    p.limb(cx - 8.4, 11.6, cx - 8.4, 12.6, 1.6, 1.6, R.leather);
    for (const [x, y] of [[-9.6, 11], [-7.4, 10.6], [-8.6, 10]]) p.ell(cx + x, y, 1.2, 1.2, R.gold, { amb: 0.4 });
    // corps voûté
    p.ell(cx + 0.4, 18.4, 5, 4.6, R.leather, { pat: (x, y) => (y === 21 ? -1 : 0) });
    p.limb(cx - 4, 16, cx - 6, 14.6, 1, 1, R.wood);
    // bras qui court
    p.limb(cx + 4, 16, cx + 7.4, 19 + st, 1.3, 1.2, R.goblin);
    p.ell(cx + 7.8, 19.6 + st, 1.4, 1.4, R.goblin);
    // tête pointue, oreilles, sourire
    p.limb(cx - 3.6, 7.6, cx - 8.4, 5, 1.3, 0.4, R.goblin);
    p.limb(cx + 4.4, 7.6, cx + 9.2, 5, 1.3, 0.4, R.goblin);
    p.ell(cx + 0.4, 8.6, 4.6, 4.4, R.goblin);
    p.ell(cx + 0.6, 4.6, 3.4, 1.6, R.green);
    for (const sx of [-1, 1]) { p.px(cx + 0.4 + sx * 1.8, 8, "#ffd040"); p.px(cx + 0.4 + sx * 1.8, 8.6, "#2a0808"); }
    p.px(cx + 0.4, 9.6, "#33582a");
    p.line(cx - 1.6, 11, cx + 2.4, 11, "#1a2c12").px(cx - 0.6, 11.6, "#fbf7ea").px(cx + 1.4, 11.6, "#fbf7ea");
  },

  spider(p, f) { spider(p, f, false); },
  spiderling(p, f) { spider(p, f, true); },
  // gobelin porteur : silhouette du pillard (l'image PixelLab le remplace dès qu'elle est chargée)
  goblin(p, f) { DRAW.scout(p, f); },
};

/** Reine araignée (vue de face, plongeante) : pattes alternées selon l'image. */
function spider(p: Painter, frame: number, small: boolean) {
  const k = small ? 0.84 : 2;
  const W = small ? 38 : 76, cx = W / 2;
  const knees = [[10, 3], [12, 8], [12.5, 14], [10.5, 19.5]], feet = [[15.5, 7], [17, 11.5], [17, 17.5], [15, 24.5]];
  const leg = R.spider;
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const up = (i + frame + (s > 0 ? 1 : 0)) % 2 ? 1 : -1;
    const hx = cx + s * 4 * k, hy = (10 + i * 2.2) * k + 1;
    const kx = cx + s * knees[i][0] * k, ky = (knees[i][1] + up) * k + 1;
    const fx = cx + s * (feet[i][0] - (up > 0 ? 1 : 0)) * k, fy = (feet[i][1] + up * 0.5) * k + 1;
    p.limb(hx, hy, kx, ky, small ? 0.9 : 1.8, small ? 0.8 : 1.5, leg);
    p.limb(kx, ky, fx, fy, small ? 0.8 : 1.4, small ? 0.4 : 0.6, leg);
    if (!small) { p.ell(kx, ky, 1.8, 1.8, leg); p.px(kx - 0.5, ky - 0.6, "#6a4890"); }
  }
  if (small) {
    p.ell(cx, 7, 6.4, 5.6, leg);
    p.ell(cx - 2, 5, 2, 1.4, ["#3e2c4a", "#4e3a5c", "#62487a", "#7a5c94", "#9a7ab4"], { rim: false });
    p.line(cx, 4.4, cx, 8.4, "#c0302c");
    p.ell(cx, 14.4, 4, 3.2, leg);
    p.px(cx - 1.4, 14, "#ff4030").px(cx + 1.4, 14, "#ff4030").px(cx - 0.5, 13.2, "#ff4030").px(cx + 0.5, 13.2, "#ff4030");
    p.px(cx - 1, 17.4, "#ddd4b8").px(cx + 1, 17.4, "#ddd4b8");
    return;
  }
  // abdomen et sablier rouge
  p.ell(cx, 17, 15, 14, leg);
  p.ell(cx - 5, 11, 4.4, 3, ["#3e2c4a", "#4e3a5c", "#62487a", "#7a5c94", "#9a7ab4"], { rim: false });
  p.poly([[cx - 3, 12], [cx + 3, 12], [cx, 17], [cx + 3, 22], [cx - 3, 22], [cx, 17]], R.red, { n: [0, -0.3, 0.95] });
  // céphalothorax, yeux, crochets
  p.ell(cx, 36, 10.4, 8.4, leg);
  for (const [dx, dy] of [[-6, 33], [4, 33], [-3, 35], [1, 35], [-8, 37], [6, 37]]) p.ell(cx + dx + 1, dy, 1.3, 1.2, R.red, { amb: 0.6, rim: false });
  p.px(cx - 2.6, 34.4, "#ffffff").px(cx + 1.4, 34.4, "#ffffff");
  for (const sx of [-1, 1]) p.limb(cx + sx * 2.4, 41, cx + sx * 1.6, 47, 1.4, 0.4, R.bone);
}

/** Monstre détaillé ; null si l'espèce n'a pas de version détaillée. */
export function monHD(kind: string, frame: number): PixImage | null {
  const d = DRAW[kind], sz = MON_HD_SIZE[kind];
  if (!d || !sz) return null;
  const p = new Painter(sz[0], sz[1]);
  d(p, frame);
  return p.image({ shadow: 0.8 });
}
