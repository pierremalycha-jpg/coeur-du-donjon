// ─────────────────────────────────────────────────────────────
//  Champ de lumière du donjon (09/12) : les torches, les braseros, la lave, les cristaux
//  et les sorts éclairent « pour de vrai » — en couleur, avec leur portée, et les murs
//  arrêtent leur lumière (plus de halo qui traverse une cloison).
//  Deux texels par tuile ; trois couches :
//   • torches : les feux allumés par des mains (torches, braseros, chandeliers) —
//     les Ténèbres du Maître les soufflent ;
//   • lueurs  : lave, cristaux, champignons — elles restent dans le noir ;
//   • mobiles : sorts, projectiles, objets — recalculées à chaque image.
//  La même carte sert à la vue des héros (texture du décor 3D) et à celle du Maître
//  (voile multiplié sur la carte) : les deux vues montrent le même éclairage.
// ─────────────────────────────────────────────────────────────
import { CHASM, LAVA, WALL, type Grid } from "../../shared/dungeon";

/** Texels de lumière par tuile. */
export const LR = 2;
/** Valeur maximale codée dans la texture (octet 255). */
export const LIGHT_MAX = 4;

const rgbOf = (c: number): [number, number, number] => {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, m = Math.max(r, g, b, 1);
  return [r / m, g / m, b / m];
};

/** Un feu du lieu (px du jeu) : fire = allumé par des mains (les Ténèbres le soufflent), sinon lueur naturelle. */
export interface TorchLight { x: number; y: number; color?: number; r?: number; k?: number; fire?: boolean }

/**
 * Champ de lumière d'un niveau : chaque feu éclaire de sa couleur jusqu'aux murs, la lave et les cristaux luisent.
 * Le même pour la vue des héros et pour celle du Maître.
 */
export function buildLightField(grid: Grid, tile: number, torches: TorchLight[], look: { torch: number; lava: number; chasm?: number }): LightField {
  const lf = new LightField(grid);
  for (let ty = 0; ty < grid.h; ty++) for (let tx = 0; tx < grid.w; tx++) {
    const tt = grid.tiles[ty * grid.w + tx];
    if (tt === LAVA) lf.addGlow(tx + 0.5, ty + 0.5, 2.4, 0.3, look.lava, false);
    else if (tt === CHASM && look.chasm !== undefined) lf.addGlow(tx + 0.5, ty + 0.5, 1.6, 0.1, look.chasm, false);
  }
  for (const t of torches) {
    if (t.fire === false) lf.addGlow(t.x / tile, t.y / tile, t.r ?? 2.6, t.k ?? 0.4, t.color ?? look.torch);
    else lf.addTorch(t.x / tile, t.y / tile, t.r ?? 4.2, t.k ?? 0.75, t.color ?? look.torch);
  }
  return lf;
}

export class LightField {
  readonly w: number; readonly h: number;
  /** Torches (éteintes par les Ténèbres), lueurs naturelles, lumières mobiles : RGBA flottant (A inutilisé). */
  readonly torch: Float32Array; readonly glow: Float32Array; readonly dyn: Float32Array;
  /** Carte prête pour la texture (RGBA 8 bits, 255 = LIGHT_MAX). */
  readonly out: Uint8Array;
  private dynDirty = false; private lastK = -1; private bakedOnce = false;
  /** Augmente à chaque fois que la carte change : qui l'affiche compare avec la version qu'il a déjà envoyée. */
  version = 0;

  constructor(public grid: Grid) {
    this.w = grid.w * LR; this.h = grid.h * LR;
    const n = this.w * this.h * 4;
    this.torch = new Float32Array(n); this.glow = new Float32Array(n); this.dyn = new Float32Array(n);
    this.out = new Uint8Array(n);
  }

  /** Vrai si rien n'arrête la lumière entre (x0,y0) et la tuile de (x1,y1) (tuiles). Le mur d'arrivée est éclairé. */
  private los(x0: number, y0: number, x1: number, y1: number) {
    const g = this.grid, gw = g.w, gh = g.h, T = g.tiles;
    let mx = Math.floor(x0), my = Math.floor(y0);
    const ex = Math.floor(x1), ey = Math.floor(y1);
    if (mx === ex && my === ey) return true;
    const dx = x1 - x0, dy = y1 - y0;
    const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
    const ddx = dx === 0 ? 1e30 : Math.abs(1 / dx), ddy = dy === 0 ? 1e30 : Math.abs(1 / dy);
    let tx = dx < 0 ? (x0 - mx) * ddx : (mx + 1 - x0) * ddx;
    let ty = dy < 0 ? (y0 - my) * ddy : (my + 1 - y0) * ddy;
    for (let n = 0; n < 64; n++) {
      if (tx < ty) { tx += ddx; mx += sx; } else { ty += ddy; my += sy; }
      if (mx === ex && my === ey) return true;
      if (mx < 0 || my < 0 || mx >= gw || my >= gh || T[my * gw + mx] === WALL) return false;
    }
    return true;
  }

  private splat(buf: Float32Array, cx: number, cy: number, r: number, k: number, color: number, occlude: boolean) {
    const { w, h } = this, [cr, cg, cb] = rgbOf(color);
    // source dans un mur (torche murale) : la flamme est devant la paroi, côté salle (au sud d'abord : les torches
    // sont accrochées aux faces visibles d'en haut), sinon la lumière resterait enfermée dans la pierre
    const g = this.grid, free = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < g.w && ty < g.h && g.tiles[ty * g.w + tx] !== WALL;
    if (occlude && !free(Math.floor(cx), Math.floor(cy))) {
      const tx = Math.floor(cx), ty = Math.floor(cy);
      if (free(tx, ty + 1)) cy = ty + 1.3;
      else if (free(tx, ty - 1)) cy = ty - 0.3;
      else if (free(tx + 1, ty)) cx = tx + 1.3;
      else if (free(tx - 1, ty)) cx = tx - 0.3;
    }
    const x0 = Math.max(0, Math.floor((cx - r) * LR)), x1 = Math.min(w - 1, Math.ceil((cx + r) * LR));
    const y0 = Math.max(0, Math.floor((cy - r) * LR)), y1 = Math.min(h - 1, Math.ceil((cy + r) * LR));
    const sx = cx, sy = cy;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = (x + 0.5) / LR, py = (y + 0.5) / LR;
      const d = Math.hypot(px - cx, py - cy);
      if (d >= r) continue;
      if (occlude && !this.los(sx, sy, px, py)) continue;
      const f = 1 - d / r, v = k * f * (0.55 + 0.45 * f);
      const o = (y * w + x) * 4;
      buf[o] += cr * v; buf[o + 1] += cg * v; buf[o + 2] += cb * v;
    }
  }

  /** Feu allumé (torche, brasero, chandelier) : position et portée en tuiles. */
  addTorch(x: number, y: number, r: number, k: number, color: number) { this.splat(this.torch, x, y, r, k, color, true); this.lastK = -1; }
  /** Lueur naturelle (lave, cristal) ; occlude = false pour les très petites portées (nombreuses cases de lave). */
  addGlow(x: number, y: number, r: number, k: number, color: number, occlude = true) { this.splat(this.glow, x, y, r, k, color, occlude); this.lastK = -1; }

  /** À chaque image : efface les lumières mobiles de l'image précédente. */
  beginFrame() { if (this.dynDirty) { this.dyn.fill(0); this.dynDirty = false; this.lastK = -1; } }
  /** Lumière mobile du moment (tuiles). */
  addDynamic(x: number, y: number, r: number, k: number, color = 0xffffff) {
    if (r <= 0 || k <= 0) return;
    this.splat(this.dyn, x, y, Math.min(r, 8), k, color, true);
    this.dynDirty = true; this.lastK = -1;
  }

  /** Assemble la carte. torchK : part des torches encore allumées (1 normal, ~0 sous les Ténèbres). */
  bake(torchK: number) {
    const tk = Math.round(torchK * 100) / 100;
    if (tk === this.lastK && this.bakedOnce) return;
    this.lastK = this.dynDirty ? -1 : tk; this.bakedOnce = true; this.version++;
    const { torch, glow, dyn, out } = this, S = 255 / LIGHT_MAX;
    for (let i = 0; i < out.length; i += 4) {
      const r = (torch[i] * tk + glow[i] + dyn[i]) * S, g = (torch[i + 1] * tk + glow[i + 1] + dyn[i + 1]) * S, b = (torch[i + 2] * tk + glow[i + 2] + dyn[i + 2]) * S;
      out[i] = r > 255 ? 255 : r; out[i + 1] = g > 255 ? 255 : g; out[i + 2] = b > 255 ? 255 : b; out[i + 3] = 255;
    }
  }

  /** Lumière assemblée en un point (tuiles), après bake, lissée entre les texels : composantes 0..LIGHT_MAX dans rgb. */
  sample(x: number, y: number, rgb: [number, number, number]) {
    const { w, h } = this, d = this.out, S = LIGHT_MAX / 255;
    let fx = x * LR - 0.5, fy = y * LR - 0.5;
    fx = fx < 0 ? 0 : fx > w - 1.001 ? w - 1.001 : fx; fy = fy < 0 ? 0 : fy > h - 1.001 ? h - 1.001 : fy;
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
    const o = (y0 * w + x0) * 4, o2 = o + w * 4;
    const a = (1 - ax) * (1 - ay), b = ax * (1 - ay), c = (1 - ax) * ay, e = ax * ay;
    rgb[0] = (d[o] * a + d[o + 4] * b + d[o2] * c + d[o2 + 4] * e) * S;
    rgb[1] = (d[o + 1] * a + d[o + 5] * b + d[o2 + 1] * c + d[o2 + 5] * e) * S;
    rgb[2] = (d[o + 2] * a + d[o + 6] * b + d[o2 + 2] * c + d[o2 + 6] * e) * S;
    return rgb;
  }
}
