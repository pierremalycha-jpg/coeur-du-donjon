// ─────────────────────────────────────────────────────────────
//  Peintre pixel art « HD » : formes simples (ellipses, membres,
//  polygones) ombrées automatiquement par une lumière venue d'en
//  haut à gauche, avec des rampes de couleurs limitées (4-5 tons)
//  et un léger tramage. Sert aux sprites détaillés des héros, des
//  monstres et des armes vus de près en vue à la première personne.
//  Ne dépend pas de Phaser.
// ─────────────────────────────────────────────────────────────
import { OUTLINE, parseHex, type PixImage } from "./pixelart";

/** Rampe de couleurs, du plus sombre au plus clair. */
export type Ramp = readonly string[];

/** Options communes à toutes les formes. */
export interface ShapeOpts {
  /** Liseré sombre là où la forme recouvre une autre (sépare les volumes). Par défaut : oui. */
  rim?: boolean;
  /** Ne peint que là où ce prédicat est vrai. */
  clip?: (x: number, y: number) => boolean;
  /** Décalage de ton (+ = plus clair) selon le pixel : grain, mailles, plis. */
  pat?: (x: number, y: number) => number;
  /** Force un ton fixe de la rampe (forme plate). */
  level?: number;
  /** Ajout de lumière ambiante (0.2 par défaut). */
  amb?: number;
  /** Peint seulement sur des pixels déjà occupés (décor sur une forme). */
  onTop?: boolean;
}

const L = (() => { const v = [-0.5, -0.72, 0.62], n = Math.hypot(...v); return v.map((c) => c / n); })();
const BAYER = [0, 0.5, 0.75, 0.25];

export class Painter {
  readonly col: Int32Array;
  private own: Int32Array;
  private nid = 0;
  constructor(public w: number, public h: number) {
    this.col = new Int32Array(w * h).fill(-1);
    this.own = new Int32Array(w * h).fill(-1);
  }
  private hex = new Map<string, number>();
  rgb(c: string) {
    let v = this.hex.get(c);
    if (v === undefined) { const [r, g, b] = parseHex(c); v = (r << 16) | (g << 8) | b; this.hex.set(c, v); }
    return v;
  }
  filled(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h && this.col[y * this.w + x] >= 0; }

  /** Indice de ton pour une normale (nx, ny, nz) en (x, y). */
  private tone(ramp: Ramp, nx: number, ny: number, nz: number, x: number, y: number, o: ShapeOpts) {
    if (o.level !== undefined) return Math.max(0, Math.min(ramp.length - 1, o.level + (o.pat ? o.pat(x, y) : 0)));
    const amb = o.amb ?? 0.2;
    const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const v = amb + (1 - amb) * lam;
    const d = (BAYER[(y & 1) * 2 + (x & 1)] - 0.375) * 0.45;
    let i = Math.floor(v * (ramp.length - 1) + 0.5 + d) + (o.pat ? o.pat(x, y) : 0);
    return Math.max(0, Math.min(ramp.length - 1, i));
  }

  /** Peint une forme : inside(x, y) → normale [nx, ny, nz] ou null. */
  shape(x0: number, y0: number, x1: number, y1: number, ramp: Ramp, inside: (px: number, py: number) => [number, number, number] | null, o: ShapeOpts = {}) {
    const id = this.nid++;
    const px: number[] = [];
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.ceil(y1)); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(this.w - 1, Math.ceil(x1)); x++) {
        if (o.clip && !o.clip(x, y)) continue;
        if (o.onTop && this.col[y * this.w + x] < 0) continue;
        const n = inside(x + 0.5, y + 0.5);
        if (!n) continue;
        const i = y * this.w + x;
        this.col[i] = this.rgb(ramp[this.tone(ramp, n[0], n[1], n[2], x, y, o)]);
        this.own[i] = id;
        px.push(i);
      }
    if (o.rim !== false) {
      const dark = this.rgb(ramp[0]);
      const rim: number[] = [];
      for (const i of px) {
        const x = i % this.w, y = (i / this.w) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= this.w || yy >= this.h) continue;
          const j = yy * this.w + xx;
          if (this.own[j] !== id && this.col[j] >= 0) { rim.push(i); break; }
        }
      }
      for (const i of rim) this.col[i] = dark;
    }
    return this;
  }

  /** Ellipse bombée (sphère aplatie). */
  ell(cx: number, cy: number, rx: number, ry: number, ramp: Ramp, o: ShapeOpts = {}) {
    return this.shape(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, ramp, (x, y) => {
      const dx = (x - cx) / rx, dy = (y - cy) / ry, r2 = dx * dx + dy * dy;
      return r2 <= 1 ? [dx, dy, Math.sqrt(1 - r2)] : null;
    }, o);
  }

  /** Membre : capsule effilée de (x0,y0) rayon r0 à (x1,y1) rayon r1, ombrée comme un cylindre. */
  limb(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, ramp: Ramp, o: ShapeOpts = {}) {
    const ux = x1 - x0, uy = y1 - y0, len2 = ux * ux + uy * uy || 1e-6;
    const m = Math.max(r0, r1) + 1;
    return this.shape(Math.min(x0, x1) - m, Math.min(y0, y1) - m, Math.max(x0, x1) + m, Math.max(y0, y1) + m, ramp, (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x0) * ux + (y - y0) * uy) / len2));
      const ax = x0 + ux * t, ay = y0 + uy * t, r = r0 + (r1 - r0) * t;
      const dx = (x - ax) / r, dy = (y - ay) / r, d2 = dx * dx + dy * dy;
      return d2 <= 1 ? [dx, dy, Math.sqrt(1 - d2)] : null;
    }, o);
  }

  /** Polygone ; normale fixe (plat), ou bombé en travers si bulge est donné (largeur de référence). */
  poly(pts: [number, number][], ramp: Ramp, o: ShapeOpts & { n?: [number, number, number]; bulge?: { cx: number; hw: number } } = {}) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const n = o.n ?? [0, 0, 1];
    return this.shape(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), ramp, (x, y) => {
      let inn = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
      }
      if (!inn) return null;
      if (o.bulge) {
        const dx = Math.max(-0.98, Math.min(0.98, (x - o.bulge.cx) / o.bulge.hw));
        return [dx * 0.9, n[1], Math.sqrt(1 - dx * dx * 0.81)];
      }
      return n;
    }, o);
  }

  /** Pixel isolé (détail). */
  px(x: number, y: number, c: string) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    const i = y * this.w + x;
    this.col[i] = this.rgb(c); this.own[i] = -2;
    return this;
  }
  /** Trait d'un pixel. */
  line(x0: number, y0: number, x1: number, y1: number, c: string) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) this.px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
    return this;
  }
  /** Efface (rend transparent). */
  erase(x: number, y: number) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return this;
    this.col[y * this.w + x] = -1;
    return this;
  }

  /** Image finale : contour sombre et ombre au sol facultatifs. */
  image(opts: { outline?: boolean; shadow?: number } = {}): PixImage {
    const { w, h } = this;
    const data = new Uint8ClampedArray(w * h * 4);
    const set = (i: number, c: number, a = 255) => { data[i * 4] = c >> 16; data[i * 4 + 1] = (c >> 8) & 255; data[i * 4 + 2] = c & 255; data[i * 4 + 3] = a; };
    if (opts.shadow) {
      let bottom = 0, left = w, right = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (this.col[y * w + x] >= 0) { bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
      const cx = (left + right + 1) / 2, cy = Math.min(h - 1.5, bottom + 0.5), rx = ((right - left) / 2 + 1) * opts.shadow, ry = Math.max(2, rx * 0.28);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) set(y * w + x, 0, 90);
      }
    }
    for (let i = 0; i < w * h; i++) if (this.col[i] >= 0) set(i, this.col[i]);
    if (opts.outline !== false) {
      const [r, g, b] = parseHex(OUTLINE), oc = (r << 16) | (g << 8) | b;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (this.col[y * w + x] >= 0) continue;
        if (this.filled(x - 1, y) || this.filled(x + 1, y) || this.filled(x, y - 1) || this.filled(x, y + 1)) set(y * w + x, oc);
      }
    }
    return { w, h, data };
  }
}

// ── Rampes communes ──────────────────────────────────────────
export const R = {
  skin: ["#5a2e22", "#9a5640", "#d08a66", "#f2c79a", "#ffe4c4"],
  steel: ["#262a36", "#4c5466", "#7f889c", "#b8c0d0", "#eef2fa"],
  darksteel: ["#18161e", "#2e2c38", "#4a4856", "#6c6a7a", "#9a98a8"],
  gold: ["#3a2230", "#6e4a50", "#a8807a", "#e3c3a8", "#f8ecdc"],   // « or » Nuit de Velours : os et rose poudré, pas de doré vif
  leather: ["#22140c", "#432818", "#6e4428", "#9a663a", "#c08c54"],
  wood: ["#2a170c", "#4a2c16", "#74462a", "#9c6a3c", "#c4925a"],
  green: ["#14261a", "#244a2a", "#3a7438", "#5ea24a", "#94d070"],
  purple: ["#1e0e36", "#3a1c66", "#5c30a6", "#8a5ae0", "#c4a6ff"],
  white: ["#4e4838", "#8c8470", "#c6bea6", "#f0ebdc", "#ffffff"],
  bone: ["#3c3626", "#6e664e", "#a89e80", "#ddd4b8", "#fbf7ea"],
  goblin: ["#1a2c12", "#33582a", "#58883c", "#86b656", "#bce48c"],
  ogre: ["#252e14", "#43592a", "#67803a", "#91a858", "#c2d488"],
  demon: ["#180609", "#36121c", "#62222e", "#9c3438", "#d8584e"],
  molten: ["#6a1806", "#d04a0a", "#ff9a2a", "#ffd870", "#fff8d0"],
  iron: ["#141218", "#24202a", "#3c3644", "#5e5668", "#8a8094"],
  soul: ["#0a2a2a", "#1e7a74", "#48c8bc", "#9ff6ea", "#effffc"],
  spider: ["#08060c", "#16101c", "#281c32", "#3e2c4a", "#62487a"],
  red: ["#3a0808", "#7a1a1a", "#c0302c", "#e8584a", "#ff9a88"],
  cloth: ["#1a1418", "#2e2428", "#4a3a3c", "#6a5656", "#8e7a76"],
  robeDark: ["#0e0a18", "#1e1430", "#34224e", "#4c3470", "#6e5296"],
  tongue: ["#3a0a14", "#7a1a2a", "#c03a4c", "#ec6a78", "#ffa0a8"],
  chest: ["#2a170c", "#4f2f17", "#7c4c26", "#a46a36", "#c8904e"],
} satisfies Record<string, Ramp>;

/** Rampe tirée d'une couleur d'équipe. */
export function teamRamp(color: number): Ramp {
  const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
  const hx = (k: number, w = 0) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v * k + (255 - v * k) * w)))).map((v) => v.toString(16).padStart(2, "0")).join("");
  return [hx(0.3), hx(0.5), hx(0.74), hx(0.95), hx(1, 0.4)];
}
