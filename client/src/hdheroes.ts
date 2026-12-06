// ─────────────────────────────────────────────────────────────
//  Héros en pixel art détaillé (résolution double de l'ancienne
//  grille 16×16) : même taille de texture (36×36), donc rien ne
//  change dans la vue de dessus, mais deux fois plus de détail
//  quand on les voit de près en vue à la première personne.
//  Trois orientations : face (down), dos (up), profil (side,
//  tourné vers la droite) ; trois images de marche.
// ─────────────────────────────────────────────────────────────
import { Painter, R, teamRamp, type Ramp } from "./hdpaint";
import type { PixImage } from "./pixelart";

type Dir = "down" | "up" | "side";
const EYE = "#1a1218", EYE_HI = "#ffffff";

interface Look {
  team: Ramp;
  /** Haut du corps (torse). */
  torso: Ramp;
  /** Manches / bras. */
  arm: Ramp;
  /** Pantalon (jambes) et bottes. */
  leg: Ramp;
  boot: Ramp;
  /** Robe jusqu'aux pieds (mage, prêtre). */
  robe?: Ramp;
}

function look(cls: string, team: Ramp): Look {
  switch (cls) {
    case "ranger": return { team, torso: team, arm: team, leg: R.leather, boot: R.wood };
    case "mage": return { team, torso: team, arm: team, leg: R.cloth, boot: R.leather, robe: team };
    case "priest": return { team, torso: R.white, arm: R.white, leg: R.cloth, boot: R.leather, robe: R.white };
    default: return { team, torso: R.steel, arm: R.darksteel, leg: R.cloth, boot: R.steel };
  }
}

/** Héros : classe, image de marche (0 repos, 1-2 pas), orientation, couleur d'équipe. */
export function heroHD(cls: string, frame: number, dir: Dir, color: number): PixImage {
  const p = new Painter(36, 36);
  const lk = look(cls, teamRamp(color));
  if (dir === "side") side(p, cls, lk, frame % 3);
  else front(p, cls, lk, frame % 3, dir === "up");
  return p.image({ shadow: 0.9 });
}

// ── Face et dos ──────────────────────────────────────────────
function front(p: Painter, cls: string, lk: Look, f: number, back: boolean) {
  const cx = 18;
  const liftL = f === 1 ? 2 : 0, liftR = f === 2 ? 2 : 0;
  const swing = f === 0 ? 0 : f === 1 ? 1 : -1;
  const robe = !!lk.robe;
  const ranger = cls === "ranger", warrior = cls === "warrior", mage = cls === "mage", priest = cls === "priest";

  // Carquois dans le dos (vu de face : il dépasse à peine de l'épaule)
  if (ranger && !back) {
    p.limb(24, 13, 21, 24, 1.8, 1.8, R.leather);
    for (const [x, y, c] of [[24, 11, "#e8e0d0"], [25, 10, "#d8403a"], [23, 10, "#e8e0d0"]] as const) p.px(x, y, c);
  }

  // Jambes
  if (!robe) {
    for (const [lx, lift] of [[cx - 3, liftL], [cx + 3, liftR]] as const) {
      const by = 31 - lift;
      p.limb(lx, 23, lx + (lx < cx ? -0.3 : 0.3), by - 3, 2.6, 2.2, lk.leg);
      p.limb(lx + (lx < cx ? -0.3 : 0.3), by - 4, lx + (lx < cx ? -0.5 : 0.5), by, 2.5, 2.4, lk.boot);
      if (warrior) p.px(lx, by - 4, "#eef2fa");
    }
  } else {
    // robe longue jusqu'aux pieds, plis verticaux, pieds qui dépassent au pas
    const rb = lk.robe!;
    for (const [lx, lift] of [[cx - 3, liftL], [cx + 3, liftR]] as const) p.ell(lx, 31.2 - lift * 0.5, 2.6, 1.6, lk.boot);
    p.poly([[cx - 6, 20], [cx + 6, 20], [cx + 8.5, 31], [cx - 8.5, 31]], rb, {
      bulge: { cx, hw: 9 },
      pat: (x) => ((x - cx + 40 + swing) % 4 === 0 ? -1 : 0),
    });
    // ourlet
    p.poly([[cx - 8.6, 29.6], [cx + 8.6, 29.6], [cx + 8.6, 31.2], [cx - 8.6, 31.2]], priest ? R.gold : rb, { bulge: { cx, hw: 9 }, amb: priest ? 0.3 : 0.05 });
    if (priest) {
      // scapulaire aux couleurs de l'équipe, bordé d'or
      p.poly([[cx - 3.4, 20], [cx + 3.4, 20], [cx + 3.8, 28.4], [cx - 3.8, 28.4]], lk.team, { bulge: { cx, hw: 6 } });
      p.line(cx - 3.8, 28.4, cx + 3.8, 28.4, "#c8922c");
    }
  }

  // Bras arrière (derrière le torse) : rien, les bras sont sur les côtés
  // Torse
  if (warrior) {
    p.ell(cx, 19.2, 6.6, 5.6, lk.torso);
    if (!back) {
      // tabard aux couleurs de l'équipe et ceinture
      p.poly([[cx - 3.6, 16.5], [cx + 3.6, 16.5], [cx + 3.2, 27.5], [cx, 28.5], [cx - 3.2, 27.5]], lk.team, { bulge: { cx, hw: 5 } });
      p.line(cx - 1, 18, cx + 1, 18, "#f5c84c").line(cx, 17, cx, 20.5, "#f5c84c");
    } else {
      p.poly([[cx - 4.5, 15.5], [cx + 4.5, 15.5], [cx + 3.6, 27.5], [cx - 3.6, 27.5]], lk.team, { bulge: { cx, hw: 5.5 }, pat: (x, y) => (y > 25 && (x + y) % 3 === 0 ? -1 : 0) });
    }
    p.limb(cx - 6, 23, cx + 6, 23, 1.2, 1.2, R.leather);
    if (!back) p.ell(cx, 23, 1.6, 1.3, R.gold, { level: 3 });
  } else if (ranger) {
    p.ell(cx, 19.4, 6, 5.4, lk.torso, { pat: (x, y) => (y === 24 ? -1 : 0) });
    // cape verte sur les épaules
    p.poly(back ? [[cx - 7, 15], [cx + 7, 15], [cx + 8, 28], [cx, 29], [cx - 8, 28]] : [[cx - 7, 15], [cx - 3, 15], [cx - 5, 21], [cx - 7.5, 22]], R.green, { bulge: { cx, hw: 9 }, pat: (x) => (back && (x - cx + 40) % 4 === 1 ? -1 : 0) });
    if (!back) p.poly([[cx + 3, 15], [cx + 7, 15], [cx + 7.5, 22], [cx + 5, 21]], R.green, { bulge: { cx, hw: 9 } });
    if (back) {
      // carquois et flèches dans le dos
      p.limb(cx + 4.5, 10.5, cx - 2.5, 22, 2, 2, R.leather);
      for (const [x, y] of [[cx + 5, 9], [cx + 6.5, 9.5], [cx + 3.6, 9.2]]) { p.px(x, y, "#e8e0d0"); p.px(x, y - 1, "#d8403a"); }
    } else {
      // baudrier en travers
      p.line(cx - 4, 15.5, cx + 4.5, 23, "#4a2e1a").line(cx - 3, 15.5, cx + 5, 22.5, "#7a4e2c");
    }
    p.limb(cx - 5.6, 23, cx + 5.6, 23, 1.1, 1.1, R.leather);
    if (!back) p.ell(cx, 23, 1.3, 1.1, R.gold, { level: 3 });
  } else {
    // mage et prêtre : haut de robe
    p.ell(cx, 19, 5.8, 5.2, lk.torso);
    if (mage && !back) {
      p.poly([[cx - 1.5, 14], [cx + 1.5, 14], [cx + 1, 22], [cx - 1, 22]], R.gold, { level: 2 });
      p.limb(cx - 5.2, 21.5, cx + 5.2, 21.5, 1.1, 1.1, R.purple);
      p.ell(cx, 21.5, 1.4, 1.2, R.gold, { level: 3 });
    }
    if (priest) {
      p.poly([[cx - 3.4, 14.5], [cx + 3.4, 14.5], [cx + 3.4, 22], [cx - 3.4, 22]], lk.team, { bulge: { cx, hw: 5 } });
      p.limb(cx - 5.2, 21.5, cx + 5.2, 21.5, 1.1, 1.1, R.gold);
      if (!back) { p.line(cx, 15.5, cx, 20, "#f5c84c"); p.line(cx - 1.5, 16.8, cx + 1.5, 16.8, "#f5c84c"); }
    }
  }

  // Bras
  for (const side of [-1, 1]) {
    const sw = side * swing * (back ? -1 : 1);
    const sx = cx + side * 6.4, sy = 15.6;
    const hx = cx + side * 7.6, hy = 22.5 + sw;
    const wide = mage || priest;
    p.limb(sx, sy, hx, hy - 0.8, wide ? 2.4 : 2.1, wide ? 2.6 : 1.8, lk.arm);
    if (warrior) p.ell(sx, sy - 0.4, 3, 2.6, R.steel);
    if (ranger) p.limb(hx, hy - 3.2, hx, hy - 1.4, 1.9, 1.9, R.leather);
    p.ell(hx, hy + 0.2, 1.7, 1.7, warrior ? R.steel : R.skin);
  }

  // Tête
  const hy = 9;
  if (warrior) {
    // heaume fermé, fente de visière, cimier rouge
    p.ell(cx, hy, 5.8, 6.1, R.steel);
    if (!back) {
      p.line(cx - 4, hy + 0.5, cx + 4, hy + 0.5, "#140e12");
      p.line(cx - 3, hy + 1.3, cx + 3, hy + 1.3, "#4c5466");
      p.line(cx, hy + 2, cx, hy + 5, "#4c5466");
      for (const dx of [-2, 2]) for (const dy of [3, 4.5]) p.px(cx + dx, hy + dy, "#262a36");
    } else {
      p.line(cx, hy - 5, cx, hy + 5, "#7f889c");
    }
    p.limb(cx, hy - 6, cx, hy - 2.5, 1.6, 1.4, R.red, { rim: false });
    p.ell(cx, hy - 6.4, 2.2, 1.5, R.red);
  } else if (ranger) {
    p.ell(cx, hy - 0.2, 6, 6.2, R.green);
    if (!back) {
      p.ell(cx, hy + 1.3, 3.9, 3.9, R.skin);
      // ombre de la capuche sur le front
      p.poly([[cx - 4, hy - 2.8], [cx + 4, hy - 2.8], [cx + 3.4, hy - 1], [cx - 3.4, hy - 1]], R.green, { level: 0, rim: false, onTop: true });
      p.px(cx - 1.6, hy + 0.8, EYE).px(cx + 1.6, hy + 0.8, EYE);
      p.px(cx, hy + 2.2, "#c98d64").px(cx - 0.6, hy + 3.4, "#9a5640").px(cx + 0.6, hy + 3.4, "#9a5640");
    } else {
      p.line(cx, hy - 5, cx, hy + 5, "#244a2a");
      p.poly([[cx - 1.5, hy + 4], [cx + 1.5, hy + 4], [cx, hy + 7.5]], R.green, { rim: true });
    }
  } else if (mage) {
    p.ell(cx, hy + 1, 4.4, 4.6, back ? R.white : R.skin, back ? { pat: (x, y) => ((x * 2 + y) % 5 === 0 ? -1 : 0) } : {});
    if (!back) {
      // barbe blanche, yeux sous le bord du chapeau
      p.poly([[cx - 4, hy + 1.6], [cx + 4, hy + 1.6], [cx + 3, hy + 6], [cx, hy + 9], [cx - 3, hy + 6]], R.white, { bulge: { cx, hw: 5 }, pat: (x, y) => ((x + y) % 3 === 0 ? -1 : 0) });
      p.line(cx - 2, hy + 2.6, cx + 2, hy + 2.6, "#c6bea6");
      p.px(cx - 1.6, hy + 0.7, EYE).px(cx + 1.6, hy + 0.7, EYE).px(cx, hy + 1.6, "#d08a66");
    } else {
      p.poly([[cx - 4.2, hy + 2], [cx + 4.2, hy + 2], [cx + 3, hy + 7], [cx - 3, hy + 7]], R.white, { bulge: { cx, hw: 5 }, pat: (x) => (x % 2 ? -1 : 0) });
    }
    // chapeau pointu à large bord
    p.ell(cx, hy - 1.6, 8.6, 2, R.purple);
    p.poly([[cx - 4.6, hy - 2], [cx + 4.6, hy - 2], [cx + 2, hy - 7], [cx + 3.5, hy - 9.5], [cx, hy - 8.2], [cx - 2.4, hy - 6.5]], R.purple, { bulge: { cx, hw: 5 } });
    p.poly([[cx - 4.6, hy - 3.6], [cx + 4.6, hy - 3.6], [cx + 4.2, hy - 2.2], [cx - 4.2, hy - 2.2]], R.gold, { bulge: { cx, hw: 5 } });
    if (!back) p.px(cx, hy - 2.9, "#fff2a8");
  } else {
    // prêtre : capuche blanche et mitre frappée d'une croix d'or
    p.ell(cx, hy + 0.3, 5.4, 5.8, R.white);
    if (!back) {
      p.ell(cx, hy + 1.8, 3.6, 3.6, R.skin);
      p.px(cx - 1.5, hy + 1.3, EYE).px(cx + 1.5, hy + 1.3, EYE).px(cx, hy + 2.4, "#d08a66");
      p.line(cx - 0.8, hy + 3.8, cx + 0.8, hy + 3.8, "#9a5640");
    }
    p.poly([[cx - 4, hy - 2], [cx + 4, hy - 2], [cx + 3.4, hy - 6.5], [cx, hy - 9], [cx - 3.4, hy - 6.5]], R.white, { bulge: { cx, hw: 4.5 } });
    p.line(cx - 4, hy - 2.2, cx + 4, hy - 2.2, "#c8922c");
    if (!back) { p.line(cx, hy - 7.2, cx, hy - 3.2, "#f5c84c"); p.line(cx - 1.4, hy - 5.8, cx + 1.4, hy - 5.8, "#f5c84c"); }
    else p.line(cx, hy - 8, cx, hy - 2.6, "#c6bea6");
  }
}

// ── Profil (tourné vers la droite) ────────────────────────────
function side(p: Painter, cls: string, lk: Look, f: number) {
  const cx = 18;
  const robe = !!lk.robe;
  const ranger = cls === "ranger", warrior = cls === "warrior", mage = cls === "mage", priest = cls === "priest";
  // pas : jambe avant / arrière (f=0 : au repos)
  const stride = f === 0 ? 0 : f === 1 ? 1 : -1;
  const farLeg = { fx: cx - 0.5 - stride * 3.5, lift: stride < 0 ? 1.5 : 0 };
  const nearLeg = { fx: cx + 0.5 + stride * 3.5, lift: stride > 0 ? 1.5 : 0 };
  const dimLeg = lk.leg.map((_, i, a) => a[Math.max(0, i - 1)]);
  const dimBoot = lk.boot.map((_, i, a) => a[Math.max(0, i - 1)]);
  const dimArm = lk.arm.map((_, i, a) => a[Math.max(0, i - 1)]);

  // bras arrière
  const armSw = stride * 2.4;
  p.limb(cx - 0.5, 15.8, cx - 0.5 - armSw, 22, 2, 1.8, dimArm);
  p.ell(cx - 0.5 - armSw, 22.6, 1.6, 1.6, warrior ? R.darksteel : R.skin.map((_, i, a) => a[Math.max(0, i - 1)]));

  if (ranger) {
    // carquois dans le dos
    p.limb(cx - 4.5, 12, cx - 3.5, 23, 2, 2, R.leather);
    for (const [x, y] of [[cx - 5.5, 10.5], [cx - 4, 10], [cx - 2.8, 10.6]]) { p.px(x, y, "#e8e0d0"); p.px(x, y - 1, "#d8403a"); }
  }

  if (!robe) {
    for (const [leg, dim] of [[farLeg, true], [nearLeg, false]] as const) {
      const by = 31 - leg.lift;
      p.limb(cx, 23, (cx + leg.fx) / 2, 27.5 - leg.lift * 0.5, 2.5, 2.2, dim ? dimLeg : lk.leg);
      p.limb((cx + leg.fx) / 2, 27 - leg.lift * 0.5, leg.fx, by - 1, 2.3, 2.2, dim ? dimBoot : lk.boot);
      p.ell(leg.fx + 1.2, by - 0.6, 2.4, 1.3, dim ? dimBoot : lk.boot);
    }
  } else {
    for (const leg of [farLeg, nearLeg]) p.ell(leg.fx + 1, 31 - leg.lift * 0.5, 2.4, 1.5, lk.boot);
    const rb = lk.robe!;
    p.poly([[cx - 4.5, 19], [cx + 4, 19], [cx + 5.5 + stride, 30.5], [cx - 6 + stride * 0.5, 30.5]], rb, {
      bulge: { cx, hw: 6.5 }, pat: (x) => ((x + 40) % 4 === 0 ? -1 : 0),
    });
    p.poly([[cx - 6.2 + stride * 0.5, 29.2], [cx + 5.7 + stride, 29.2], [cx + 5.7 + stride, 30.8], [cx - 6.2 + stride * 0.5, 30.8]], priest ? R.gold : rb, { amb: priest ? 0.3 : 0.05 });
  }

  // torse
  if (warrior) {
    p.ell(cx, 19, 4.6, 5.6, lk.torso);
    p.poly([[cx + 0.5, 16], [cx + 4, 17], [cx + 3.4, 27.5], [cx + 0.5, 27.5]], lk.team, { bulge: { cx: cx + 1, hw: 4 } });
    p.limb(cx - 4, 23, cx + 4.2, 23, 1.2, 1.2, R.leather);
  } else if (ranger) {
    p.ell(cx, 19.3, 4.4, 5.4, lk.torso);
    p.poly([[cx - 4.6, 14.8], [cx - 0.5, 14.8], [cx - 2, 26], [cx - 6, 25]], R.green, { bulge: { cx: cx - 3, hw: 4 } });
    p.limb(cx - 4, 23, cx + 4.2, 23, 1.1, 1.1, R.leather);
  } else {
    p.ell(cx, 19, 4.4, 5.2, lk.torso);
    p.limb(cx - 4, 21.5, cx + 4, 21.5, 1.1, 1.1, priest ? lk.team : R.purple);
    if (priest) p.poly([[cx + 0.6, 14.6], [cx + 4.2, 15.4], [cx + 5.2, 28.4], [cx + 1.6, 28.4]], lk.team, { bulge: { cx: cx + 3, hw: 3 } });
  }

  // tête (profil droit)
  const hy = 9;
  if (warrior) {
    p.ell(cx + 0.3, hy, 5.6, 6, R.steel);
    p.line(cx + 1, hy + 0.5, cx + 6, hy + 0.5, "#140e12");
    p.poly([[cx + 3, hy + 1.5], [cx + 6.2, hy + 1.2], [cx + 5.4, hy + 5], [cx + 3, hy + 5.5]], R.steel, { n: [0.6, 0.2, 0.7] });
    for (const dy of [2.6, 4]) p.px(cx + 4.6, hy + dy, "#262a36");
    p.limb(cx - 3.5, hy - 5.5, cx + 1.5, hy - 6.5, 1.6, 1.3, R.red);
    p.limb(cx - 4, hy - 5, cx - 6.5, hy - 1.5, 1.5, 0.8, R.red);
  } else if (ranger) {
    p.ell(cx, hy - 0.2, 5.8, 6, R.green);
    p.poly([[cx + 1, hy - 2], [cx + 5.6, hy - 2.6], [cx + 5.4, hy + 3], [cx + 3.6, hy + 5.4], [cx + 1, hy + 5]], R.skin, { n: [0.5, 0, 0.85] });
    p.poly([[cx + 1, hy - 3], [cx + 6.2, hy - 3.6], [cx + 6, hy - 1.4], [cx + 1, hy - 1]], R.green, { level: 1 });
    p.px(cx + 4, hy + 0.6, EYE).px(cx + 5.9, hy + 1.6, "#d08a66");
    p.limb(cx - 4, hy + 3, cx - 6.5, hy + 7, 1.6, 0.6, R.green);
  } else if (mage) {
    p.ell(cx + 0.5, hy + 1, 4.4, 4.6, R.skin);
    p.poly([[cx + 1, hy + 1.6], [cx + 5, hy + 1.6], [cx + 4.2, hy + 7], [cx + 2, hy + 8.6], [cx, hy + 5]], R.white, { pat: (x, y) => ((x + y) % 3 === 0 ? -1 : 0) });
    p.ell(cx - 2.5, hy + 2.4, 2.2, 3, R.white);
    p.px(cx + 3.2, hy + 0.6, EYE).px(cx + 5.2, hy + 1.2, "#d08a66");
    p.ell(cx + 0.5, hy - 1.6, 8.4, 2, R.purple);
    p.poly([[cx - 4, hy - 2], [cx + 4.8, hy - 2], [cx + 1, hy - 7], [cx - 3, hy - 9.5], [cx - 2.4, hy - 6.5]], R.purple, { bulge: { cx, hw: 5 } });
    p.poly([[cx - 4, hy - 3.6], [cx + 4.8, hy - 3.6], [cx + 4.6, hy - 2.2], [cx - 4, hy - 2.2]], R.gold, {});
  } else {
    p.ell(cx, hy + 0.3, 5.4, 5.8, R.white);
    p.poly([[cx + 1.4, hy - 1.4], [cx + 5, hy - 1.6], [cx + 5.4, hy + 3.4], [cx + 3.4, hy + 5.2], [cx + 1.4, hy + 4.6]], R.skin, { n: [0.5, 0, 0.85] });
    p.px(cx + 3.6, hy + 1.2, EYE).px(cx + 5.6, hy + 2, "#d08a66");
    p.poly([[cx - 3.6, hy - 2], [cx + 3.4, hy - 2], [cx + 2.6, hy - 6.5], [cx - 0.4, hy - 9], [cx - 3, hy - 6.5]], R.white, { bulge: { cx, hw: 4.5 } });
    p.line(cx - 3.6, hy - 2.2, cx + 3.4, hy - 2.2, "#c8922c");
    p.line(cx - 0.2, hy - 7.2, cx - 0.2, hy - 3.2, "#f5c84c");
  }

  // bras avant (par-dessus le torse)
  const ax = cx + 0.6 + armSw, ay = 22.4;
  p.limb(cx + 0.4, 15.8, ax, ay - 0.6, mage || priest ? 2.4 : 2.1, mage || priest ? 2.5 : 1.8, lk.arm);
  if (warrior) p.ell(cx + 0.2, 15.6, 2.8, 2.6, R.steel);
  if (ranger) p.limb(ax, ay - 3, ax, ay - 1.2, 1.9, 1.9, R.leather);
  p.ell(ax + 0.4, ay + 0.3, 1.7, 1.7, warrior ? R.steel : R.skin);
}
