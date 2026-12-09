// ─────────────────────────────────────────────────────────────
//  Objets 3D de la vue FPS « photographiés » pour la vue du Maître.
//  Les caisses, tonneaux et urnes sont des volumes low-poly chez les
//  héros (fpsmodels.ts) ; le Maître les voyait en dessins PixelLab
//  d'une autre forme (la caisse ressemblait à un coffre). Ici on rend
//  les mêmes maillages, vus de trois quarts plongeants comme le reste
//  de sa vue, avec les mêmes motifs (planches, douelles, cerclages) et
//  le même contour noir : chaque objet est reconnaissable d'une vue à
//  l'autre. Rendu logiciel (tampon de profondeur), une fois au chargement.
// ─────────────────────────────────────────────────────────────
import { MAT, modelMeshes, type ModelKind } from "./fpsmodels";

export interface BakeOpts {
  /** Pixels par tuile du monde (taille de rendu avant contour). */
  ppt: number;
  /** Cap du modèle (radians) : tourné un peu pour montrer deux faces. */
  yaw: number;
  /** Plongée de la vue (radians, 0 = de face, π/2 = de dessus). */
  elev: number;
  /** Contour sombre (RGB) de 1 px, comme les objets à actionner chez les héros. */
  outline?: number;
}

const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number, z: number) => fract(Math.sin(Math.floor(x) * 12.9898 + Math.floor(y) * 78.233 + Math.floor(z) * 37.719) * 43758.5453);

/** Couleur d'un point selon sa matière (mêmes motifs que le shader des modèles FPS, repère local de l'objet). */
function pattern(m: number, c: [number, number, number], x: number, y: number, z: number): number {
  if (m === MAT.wood) {
    const pl = fract(z * 14);
    return (pl < 0.12 ? 0.55 : 1) * (0.82 + 0.3 * hash(x * 36, y * 36, z * 14));
  }
  if (m === MAT.staves) {
    const a = Math.atan2(y, x) / 6.2831853 * 10;
    return (fract(a) < 0.1 ? 0.55 : 1) * (0.82 + 0.3 * hash(a, z * 26, 0));
  }
  if (m === MAT.stone || m === MAT.ceramic) return 0.86 + 0.22 * hash(x * 40, y * 40, z * 40);
  if (m === MAT.metal || m === MAT.gold) return 0.9 + 0.18 * hash(x * 50, y * 50, z * 50);
  void c;
  return 1;
}

/**
 * Rend un modèle en image RGBA (fond transparent), objet posé en bas au centre.
 * Renvoie aussi la hauteur du sol dans l'image (pour caler l'origine du sprite).
 */
export function bakeModel(kind: ModelKind, o: BakeOpts): { w: number; h: number; px: Uint8ClampedArray; footY: number } {
  const parts = modelMeshes()[kind];
  const SS = 3;                                       // sur-échantillonnage (bords adoucis puis seuillés)
  const k = o.ppt * SS;
  const cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), ce = Math.cos(o.elev), se = Math.sin(o.elev);
  // repère vue : X à droite, Y vers le bas de l'image, D = profondeur (plus grand = plus près)
  const view = (x: number, y: number, z: number) => {
    const xr = x * cy - y * sy, yr = x * sy + y * cy;   // l'avant du modèle regarde vers -y (vers la caméra)
    return [xr * k, -(z * ce + yr * se) * k, -yr * ce + z * se] as const;
  };
  // boîte englobante
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of parts) for (let i = 0; i < p.count; i++) {
    const d = p.data, j = i * 10, v = view(d[j], d[j + 1], d[j + 2]);
    x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]);
  }
  const pad = 2 * SS;
  const W = Math.ceil(x1 - x0) + pad * 2, H = Math.ceil(y1 - y0) + pad * 2;
  const ox = pad - x0, oy = pad - y0;
  const col = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(-Infinity);
  // lumière : d'en haut, un peu de face et de gauche (comme les sprites PixelLab de la vue du Maître)
  const L = [-0.45, -0.55, 0.7], ll = Math.hypot(L[0], L[1], L[2]);
  for (const p of parts) {
    const d = p.data;
    for (let t = 0; t < p.count; t += 3) {
      const a = t * 10, b = a + 10, c = b + 10;
      const P = [view(d[a], d[a + 1], d[a + 2]), view(d[b], d[b + 1], d[b + 2]), view(d[c], d[c + 1], d[c + 2])];
      // normale de la facette (repère objet), ombrage plat façon PS1
      const ux = d[b] - d[a], uy = d[b + 1] - d[a + 1], uz = d[b + 2] - d[a + 2];
      const vx = d[c] - d[a], vy = d[c + 1] - d[a + 1], vz = d[c + 2] - d[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      // normale tournée vers la caméra (les maillages ne sont pas tous orientés pareil)
      const nvx = nx * cy - ny * sy, nvy = nx * sy + ny * cy;
      const toCam = -nvy * ce + nz * se;
      if (toCam < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const lwx = (L[0] * cy + L[1] * sy), lwy = (-L[0] * sy + L[1] * cy);   // lumière ramenée dans le repère objet
      const lam = Math.max(0, (nx * lwx + ny * lwy + nz * L[2]) / ll);
      const m = d[a + 9];
      // un peu plus clair que chez les héros : la vue du Maître pose déjà son voile de lumière par-dessus
      let shade = 0.55 + 0.55 * lam + 0.3 * Math.max(0, nz);
      if (m === MAT.glow) shade = 1.15;
      if (m === MAT.wax || m === MAT.crystal) shade = Math.max(shade, 0.85);
      const spec = (m === MAT.metal || m === MAT.gold) ? Math.pow(lam, 10) * 1.2 : 0;
      const base: [number, number, number] = [d[a + 6], d[a + 7], d[a + 8]];
      // rasterisation (coordonnées barycentriques)
      const X = P.map((q) => q[0] + ox), Y = P.map((q) => q[1] + oy);
      const area = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0]);
      if (Math.abs(area) < 1e-6) continue;
      const bx0 = Math.max(0, Math.floor(Math.min(X[0], X[1], X[2]))), bx1 = Math.min(W - 1, Math.ceil(Math.max(X[0], X[1], X[2])));
      const by0 = Math.max(0, Math.floor(Math.min(Y[0], Y[1], Y[2]))), by1 = Math.min(H - 1, Math.ceil(Math.max(Y[0], Y[1], Y[2])));
      for (let py = by0; py <= by1; py++) for (let px = bx0; px <= bx1; px++) {
        const sx = px + 0.5, sy2 = py + 0.5;
        const w0 = ((X[1] - sx) * (Y[2] - sy2) - (X[2] - sx) * (Y[1] - sy2)) / area;
        const w1 = ((X[2] - sx) * (Y[0] - sy2) - (X[0] - sx) * (Y[2] - sy2)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const z = w0 * P[0][2] + w1 * P[1][2] + w2 * P[2][2];
        const i = py * W + px;
        if (z <= zb[i]) continue;
        zb[i] = z;
        const lx = w0 * d[a] + w1 * d[b] + w2 * d[c], ly = w0 * d[a + 1] + w1 * d[b + 1] + w2 * d[c + 1], lz = w0 * d[a + 2] + w1 * d[b + 2] + w2 * d[c + 2];
        const pt = pattern(m, base, lx, ly, lz) * shade;
        col[i * 3] = base[0] * pt + base[0] * spec; col[i * 3 + 1] = base[1] * pt + base[1] * spec; col[i * 3 + 2] = base[2] * pt + base[2] * spec;
      }
    }
  }
  // réduction SS×SS → 1 : moyenne des couleurs couvertes, pixel plein si plus de la moitié est couverte
  const w = Math.ceil(W / SS), h = Math.ceil(H / SS);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const X = x * SS + i, Y = y * SS + j;
      if (X >= W || Y >= H) continue;
      const q = Y * W + X;
      if (zb[q] === -Infinity) continue;
      r += col[q * 3]; g += col[q * 3 + 1]; b += col[q * 3 + 2]; n++;
    }
    if (n * 2 < SS * SS) continue;
    const q = (y * w + x) * 4;
    out[q] = Math.min(255, r / n * 255); out[q + 1] = Math.min(255, g / n * 255); out[q + 2] = Math.min(255, b / n * 255); out[q + 3] = 255;
  }
  // contour de 1 px (huit voisins), couleur des objets à actionner chez les héros
  const oc = o.outline ?? 0x06040a;
  const edge = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (out[(y * w + x) * 4 + 3]) continue;
    let hit = false;
    for (let j = -1; j <= 1 && !hit; j++) for (let i = -1; i <= 1; i++) {
      const X = x + i, Y = y + j;
      if (X >= 0 && Y >= 0 && X < w && Y < h && out[(Y * w + X) * 4 + 3] === 255) { hit = true; break; }
    }
    if (hit) edge[y * w + x] = 1;
  }
  for (let i = 0; i < w * h; i++) if (edge[i]) { out[i * 4] = (oc >> 16) & 255; out[i * 4 + 1] = (oc >> 8) & 255; out[i * 4 + 2] = oc & 255; out[i * 4 + 3] = 255; }
  // sol (z = 0 sous le centre de l'objet) dans l'image finale
  const foot = view(0, 0, 0);
  return { w, h, px: out, footY: (foot[1] + oy) / SS };
}

/** Réglages de prise de vue par objet : cap, plongée de la vue du Maître (≈ trois quarts) et taille. */
export const BAKE: Partial<Record<ModelKind, BakeOpts>> = {
  crate: { ppt: 64, yaw: 0.5, elev: 0.62 },
  barrel: { ppt: 64, yaw: 0.3, elev: 0.62 },
  urn: { ppt: 64, yaw: 0.2, elev: 0.62 },
};

/** Image (canevas) d'un objet pour la vue du Maître. */
export function bakeCanvas(kind: ModelKind): { canvas: HTMLCanvasElement; footY: number } | null {
  const o = BAKE[kind];
  if (!o) return null;
  const r = bakeModel(kind, o);
  const c = document.createElement("canvas");
  c.width = r.w; c.height = r.h;
  c.getContext("2d")!.putImageData(new ImageData(r.px as any, r.w, r.h), 0, 0);
  return { canvas: c, footY: r.footY };
}
