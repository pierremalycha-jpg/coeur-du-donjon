// ─────────────────────────────────────────────────────────────
//  Objets de la vue FPS en vrais volumes low-poly, façon PS1 :
//  coffres, leviers, chandeliers, tonneaux, caisses, urnes.
//  Chaque modèle est une liste de pièces (le couvercle d'un coffre,
//  la manette d'un levier bougent à part). Repère local en tuiles :
//  x à droite, y vers l'arrière (l'avant regarde vers -y), z vers le haut,
//  origine au sol au centre de l'objet.
// ─────────────────────────────────────────────────────────────

/** Matières : le shader leur ajoute un motif (planches, cerclages, briques…). */
export const MAT = { plain: 0, wood: 1, metal: 2, stone: 3, glow: 4, wax: 5, gold: 6, staves: 7, bricks: 8, ceramic: 9, crystal: 10, coins: 11 } as const;

export type ModelKind = "chest" | "barrel" | "crate" | "urn" | "candle" | "lever" | "altar" | "fountain" | "fountainDry" | "well" | "heart" | "pedestal"
  | "gold" | "sarcophagus" | "stalagmite" | "crystals" | "mushrooms" | "brazier" | "anvil" | "cart"
  | "key" | "keyStand" | "door" | "door1" | "obelisk" | "handOpen" | "handFist";

/** Une pièce : triangles (x, y, z, nx, ny, nz lissée, r, g, b, matière), pivot et axe de son animation. */
export interface PartMesh {
  data: Float32Array;
  count: number;
  anim?: "lid" | "handle" | "doorL" | "doorR";
  pivot?: [number, number, number];
}

type V3 = [number, number, number];
type Col = [number, number, number];
const hex = (c: number): Col => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];

/** Petit atelier de maillage : triangles orientés vers l'extérieur, normales lissées pour le contour. */
class Builder {
  private tris: { p: V3[]; c: Col; m: number }[] = [];
  constructor(private center: V3) {}
  tri(a: V3, b: V3, c: V3, col: Col, m: number, out?: V3) {
    // orientation : la normale du triangle doit pointer hors de la pièce
    const n = cross(sub(b, a), sub(c, a));
    const g: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const o = out ?? sub(g, this.center);
    if (dot(n, o) < 0) this.tris.push({ p: [a, c, b], c: col, m });
    else this.tris.push({ p: [a, b, c], c: col, m });
  }
  quad(a: V3, b: V3, c: V3, d: V3, col: Col, m: number, out?: V3) { this.tri(a, b, c, col, m, out); this.tri(a, c, d, col, m, out); }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: Col, m: number) {
    const P = (x: number, y: number, z: number): V3 => [x, y, z];
    const f = (a: V3, b: V3, c: V3, d: V3, o: V3) => this.quad(a, b, c, d, col, m, o);
    f(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), [0, -1, 0]);
    f(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [0, 1, 0]);
    f(P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), [-1, 0, 0]);
    f(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), [1, 0, 0]);
    f(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), [0, 0, 1]);
    f(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), [0, 0, -1]);
  }
  /** Volume de révolution autour de l'axe z (profil : [rayon, z] de bas en haut). */
  lathe(cx: number, cy: number, prof: [number, number][], seg: number, col: Col | ((i: number) => Col), m: number | ((i: number) => number), caps = true, rot = 0) {
    const ring = (r: number, z: number, k: number): V3 => {
      const a = rot + (k / seg) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    };
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, z0] = prof[i], [r1, z1] = prof[i + 1];
      const c = typeof col === "function" ? col(i) : col, mm = typeof m === "function" ? m(i) : m;
      for (let k = 0; k < seg; k++) {
        const a = ring(r0, z0, k), b = ring(r0, z0, k + 1), d = ring(r1, z1, k), e = ring(r1, z1, k + 1);
        const am = rot + ((k + 0.5) / seg) * Math.PI * 2;
        const o: V3 = [Math.cos(am), Math.sin(am), (r0 - r1) * 0.5];
        if (r0 > 1e-4) this.tri(a, b, e, c, mm, o);
        if (r1 > 1e-4) this.tri(a, e, d, c, mm, o);
      }
    }
    if (caps) {
      const c0 = typeof col === "function" ? col(0) : col, c1 = typeof col === "function" ? col(prof.length - 2) : col;
      const m0 = typeof m === "function" ? m(0) : m, m1 = typeof m === "function" ? m(prof.length - 2) : m;
      const [rb, zb] = prof[0], [rt, zt] = prof[prof.length - 1];
      for (let k = 0; k < seg; k++) {
        if (rb > 1e-4) this.tri([cx, cy, zb], ring(rb, zb, k), ring(rb, zb, k + 1), c0, m0, [0, 0, -1]);
        if (rt > 1e-4) this.tri([cx, cy, zt], ring(rt, zt, k), ring(rt, zt, k + 1), c1, m1, [0, 0, 1]);
      }
    }
  }
  /** Prisme quelconque : section polygonale (x, z) extrudée le long de y. */
  prismY(sec: [number, number][], y0: number, y1: number, col: Col, m: number) {
    const n = sec.length;
    let gx = 0, gz = 0;
    for (const [x, z] of sec) { gx += x / n; gz += z / n; }
    for (let i = 0; i < n; i++) {
      const [ax, az] = sec[i], [bx, bz] = sec[(i + 1) % n];
      this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, m, [(ax + bx) / 2 - gx, 0, (az + bz) / 2 - gz]);
    }
    for (let i = 1; i < n - 1; i++) {
      this.tri([sec[0][0], y0, sec[0][1]], [sec[i][0], y0, sec[i][1]], [sec[i + 1][0], y0, sec[i + 1][1]], col, m, [0, -1, 0]);
      this.tri([sec[0][0], y1, sec[0][1]], [sec[i][0], y1, sec[i][1]], [sec[i + 1][0], y1, sec[i + 1][1]], col, m, [0, 1, 0]);
    }
  }
  /** Nombre de triangles posés (pour transformer après coup une sous-partie : cristal penché, roue…). */
  get n() { return this.tris.length; }
  /** Applique f aux sommets des triangles posés depuis from (orientation conservée si f est une rotation). */
  xform(from: number, f: (p: V3) => V3) { for (let i = from; i < this.tris.length; i++) this.tris[i].p = this.tris[i].p.map(f) as V3[]; }
  build(anim?: PartMesh["anim"], pivot?: V3): PartMesh {
    // normales lissées : moyenne des faces qui se touchent en un même point (le contour reste fermé)
    const key = (p: V3) => `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)},${Math.round(p[2] * 2000)}`;
    const acc = new Map<string, V3>();
    for (const t of this.tris) {
      const n = cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]));
      for (const p of t.p) { const k = key(p), a = acc.get(k) ?? [0, 0, 0]; acc.set(k, [a[0] + n[0], a[1] + n[1], a[2] + n[2]]); }
    }
    const out = new Float32Array(this.tris.length * 3 * 10);
    let o = 0;
    for (const t of this.tris) for (const p of t.p) {
      const n = norm(acc.get(key(p))!);
      out[o++] = p[0]; out[o++] = p[1]; out[o++] = p[2];
      out[o++] = n[0]; out[o++] = n[1]; out[o++] = n[2];
      out[o++] = t.c[0]; out[o++] = t.c[1]; out[o++] = t.c[2];
      out[o++] = t.m;
    }
    return { data: out, count: this.tris.length * 3, anim, pivot };
  }
}
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// palette « Nuit de Velours » reprise des sprites PixelLab
const WOOD_R = hex(0x8a3a32), WOOD_D = hex(0x5c2c22), WOOD_B = hex(0x6e4026), IRON = hex(0x3a3848), IRON_L = hex(0x5a5870);
const GOLD = hex(0xe8b440), STONE = hex(0x9aa8b0), CLAY = hex(0x6e6070), WAX = hex(0xe8dcc8), FLAME = hex(0xffc060);

function chest(): PartMesh[] {
  const W = 0.31, D = 0.21, Hb = 0.27;
  const b = new Builder([0, 0, Hb / 2]);
  b.box(-W, -D, 0, W, D, Hb, WOOD_R, MAT.wood);
  // cerclages de fer, coins et plinthe
  for (const x of [-W * 0.62, W * 0.62]) b.box(x - 0.025, -D - 0.012, 0, x + 0.025, D + 0.012, Hb + 0.004, IRON, MAT.metal);
  b.box(-W - 0.012, -D - 0.012, 0, W + 0.012, D + 0.012, 0.035, IRON, MAT.metal);
  // serrure dorée sur la face avant
  b.box(-0.045, -D - 0.03, Hb - 0.11, 0.045, -D, Hb - 0.01, GOLD, MAT.gold);
  const body = b.build();
  // couvercle bombé (demi-octogone), pivot sur l'arête arrière
  const l = new Builder([0, 0, Hb + 0.06]);
  const sec: [number, number][] = [];
  const R = D, n = 5;
  for (let i = 0; i <= n; i++) { const a = Math.PI * (i / n); sec.push([Math.cos(a) * R, Hb + Math.sin(a) * 0.16]); }
  // la section du couvercle est dans le plan (y, z) : on l'extrude le long de x
  const lid = (x0: number, x1: number, grow: number, col: Col, m: number) => {
    const s = sec.map(([y, z]): [number, number] => [y * (1 + grow / R), Hb + (z - Hb) * (1 + grow / 0.16)]);
    for (let i = 0; i < s.length - 1; i++) {
      const [ay, az] = s[i], [by, bz] = s[i + 1];
      l.quad([x0, ay, az], [x0, by, bz], [x1, by, bz], [x1, ay, az], col, m, [0, (ay + by) / 2, (az + bz) / 2 - Hb + 0.02]);
    }
    // flancs
    for (let i = 0; i < s.length - 1; i++) {
      l.tri([x0, 0, Hb], [x0, s[i][0], s[i][1]], [x0, s[i + 1][0], s[i + 1][1]], col, m, [-1, 0, 0]);
      l.tri([x1, 0, Hb], [x1, s[i][0], s[i][1]], [x1, s[i + 1][0], s[i + 1][1]], col, m, [1, 0, 0]);
    }
  };
  lid(-W, W, 0, WOOD_R, MAT.wood);
  for (const x of [-W * 0.62, W * 0.62]) lid(x - 0.025, x + 0.025, 0.012, IRON, MAT.metal);
  l.box(-0.035, -D - 0.035, Hb - 0.005, 0.035, -D + 0.01, Hb + 0.05, GOLD, MAT.gold);
  return [body, l.build("lid", [0, D, Hb])];
}

function barrel(): PartMesh[] {
  const b = new Builder([0, 0, 0.21]);
  const prof: [number, number][] = [[0.14, 0], [0.165, 0.07], [0.18, 0.14], [0.185, 0.21], [0.18, 0.28], [0.165, 0.35], [0.14, 0.42]];
  b.lathe(0, 0, prof, 10, WOOD_B, MAT.staves);
  // cerclages
  for (const z of [0.05, 0.37]) b.lathe(0, 0, [[0.175, z - 0.022], [0.175, z + 0.022]], 10, IRON, MAT.metal, false);
  for (const z of [0.15, 0.27]) b.lathe(0, 0, [[0.195, z - 0.016], [0.195, z + 0.016]], 10, IRON, MAT.metal, false);
  return [b.build()];
}

function crate(): PartMesh[] {
  const W = 0.21, Hh = 0.38;
  const b = new Builder([0, 0, Hh / 2]);
  b.box(-W, -W, 0, W, W, Hh, WOOD_D, MAT.wood);
  // montants et traverses (bois plus clair), coins de fer
  const t = 0.035, c = hex(0x7a4e2c);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    b.box(sx > 0 ? W - t : -W - 0.008, sy > 0 ? W - t : -W - 0.008, 0, sx > 0 ? W + 0.008 : -W + t, sy > 0 ? W + 0.008 : -W + t, Hh, c, MAT.wood);
    b.box(sx > 0 ? W - 0.05 : -W - 0.014, sy > 0 ? W - 0.05 : -W - 0.014, Hh - 0.05, sx > 0 ? W + 0.014 : -W + 0.05, sy > 0 ? W + 0.014 : -W + 0.05, Hh + 0.012, IRON, MAT.metal);
  }
  for (const z of [0, Hh - t]) {
    b.box(-W - 0.008, -W - 0.008, z, W + 0.008, -W + t, z + t, c, MAT.wood);
    b.box(-W - 0.008, W - t, z, W + 0.008, W + 0.008, z + t, c, MAT.wood);
  }
  // diagonale sur la face avant
  b.quad([-W + t, -W - 0.006, t], [-W + t + 0.06, -W - 0.006, t], [W - t, -W - 0.006, Hh - t], [W - t - 0.06, -W - 0.006, Hh - t], c, MAT.wood, [0, -1, 0]);
  return [b.build()];
}

function urn(): PartMesh[] {
  const b = new Builder([0, 0, 0.2]);
  const prof: [number, number][] = [[0.08, 0], [0.13, 0.04], [0.19, 0.13], [0.2, 0.2], [0.17, 0.28], [0.1, 0.34], [0.08, 0.37], [0.11, 0.41], [0.1, 0.43]];
  b.lathe(0, 0, prof, 9, CLAY, MAT.ceramic);
  // anses
  for (const s of [-1, 1]) {
    b.box(s * 0.17, -0.025, 0.25, s * 0.235, 0.025, 0.285, CLAY, MAT.ceramic);
    b.box(s * 0.205, -0.025, 0.19, s * 0.235, 0.025, 0.285, CLAY, MAT.ceramic);
  }
  // bande décorative
  b.lathe(0, 0, [[0.203, 0.18], [0.203, 0.215]], 9, hex(0x4a3a58), MAT.ceramic, false);
  return [b.build()];
}

function candle(): PartMesh[] {
  const b = new Builder([0, 0, 0.4]);
  // pied, tige et bras de fer forgé
  b.lathe(0, 0, [[0.15, 0], [0.13, 0.03], [0.05, 0.06], [0.03, 0.1]], 8, IRON, MAT.metal);
  b.lathe(0, 0, [[0.024, 0.1], [0.024, 0.62], [0.04, 0.66], [0.024, 0.7], [0.024, 0.74]], 6, IRON, MAT.metal);
  b.box(-0.2, -0.018, 0.7, 0.2, 0.018, 0.735, IRON, MAT.metal);
  const cups: [number, number][] = [[-0.19, 0.735], [0, 0.74], [0.19, 0.735]];
  for (const [x, z] of cups) {
    b.lathe(x, 0, [[0.02, z], [0.055, z + 0.035], [0.055, z + 0.045]], 6, IRON_L, MAT.metal);
    const h = x === 0 ? 0.2 : 0.15;
    b.lathe(x, 0, [[0.03, z + 0.045], [0.03, z + 0.045 + h], [0.022, z + 0.06 + h]], 6, WAX, MAT.wax);
  }
  const body = b.build();
  // flammes : losanges lumineux qui vacillent
  const f = new Builder([0, 0, 1]);
  for (const [x, z] of cups) {
    const h = x === 0 ? 0.2 : 0.15, z0 = z + 0.06 + h;
    f.lathe(x, 0, [[0, z0], [0.026, z0 + 0.035], [0.014, z0 + 0.075], [0, z0 + 0.1]], 4, FLAME, MAT.glow, false, Math.PI / 4);
  }
  return [body, f.build()];
}

function lever(): PartMesh[] {
  const S = 0.21, Hp = 0.46;
  const b = new Builder([0, 0, Hp / 2]);
  b.box(-S, -S, 0, S, S, Hp, STONE, MAT.bricks);
  b.box(-S - 0.03, -S - 0.03, Hp - 0.04, S + 0.03, S + 0.03, Hp + 0.02, hex(0x8a96a0), MAT.stone);
  b.box(-S - 0.025, -S - 0.025, 0, S + 0.025, S + 0.025, 0.05, hex(0x76828c), MAT.stone);
  const body = b.build();
  // fente lumineuse sur le dessus (sa couleur suit l'état du levier)
  const g = new Builder([0, 0, Hp]);
  g.box(-0.16, -0.075, Hp + 0.02, 0.16, 0.075, Hp + 0.034, [1, 1, 1], MAT.glow);
  // rainures lumineuses sur les quatre faces du piédestal
  for (const s of [-1, 1]) {
    g.box(-0.022, s * (S + 0.004) - 0.004, 0.16, 0.022, s * (S + 0.004) + 0.004, Hp - 0.1, [0.8, 0.8, 0.8], MAT.glow);
    g.box(s * (S + 0.004) - 0.004, -0.022, 0.16, s * (S + 0.004) + 0.004, 0.022, Hp - 0.1, [0.8, 0.8, 0.8], MAT.glow);
  }
  const slot = g.build();
  // manette : tige de fer et pommeau, pivot au fond de la fente
  const h = new Builder([0, 0, Hp + 0.25]);
  h.lathe(0, 0, [[0.022, Hp], [0.022, Hp + 0.42]], 6, IRON_L, MAT.metal);
  h.lathe(0, 0, [[0.03, Hp + 0.4], [0.05, Hp + 0.43], [0.05, Hp + 0.49], [0.03, Hp + 0.52]], 6, hex(0x4a3020), MAT.wood);
  return [body, slot, h.build("handle", [0, 0, Hp + 0.02])];
}

const STONE_D = hex(0x7a7488), STONE_V = hex(0x8a7aa0), CLOTH = hex(0x9a2040), BONE = hex(0xd8ccb0);
const rotAround = (ax: "x" | "y" | "z", a: number, c: V3) => (p: V3): V3 => {
  const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2], co = Math.cos(a), si = Math.sin(a);
  if (ax === "x") return [c[0] + x, c[1] + y * co - z * si, c[2] + y * si + z * co];
  if (ax === "y") return [c[0] + x * co + z * si, c[1] + y, c[2] - x * si + z * co];
  return [c[0] + x * co - y * si, c[1] + x * si + y * co, c[2] + z];
};
/** Flamme : losange lumineux (sa couleur vient de la flamme du modèle, uGlow). */
function flame(b: Builder, x: number, y: number, z: number, r: number, h: number, col = hex(0xffc060)) {
  b.lathe(x, y, [[0, z], [r, z + h * 0.35], [r * 0.55, z + h * 0.75], [0, z + h]], 4, col, MAT.glow, false, Math.PI / 4);
}

// Autel de l'épreuve (et autels du Maître) : marches, retable de pierre, niche lumineuse, flèches et chandelles
function altar(): PartMesh[] {
  const b = new Builder([0, 0, 0.3]);
  b.box(-0.5, -0.34, 0, 0.5, 0.34, 0.07, STONE_D, MAT.stone);
  b.box(-0.42, -0.24, 0.07, 0.42, 0.28, 0.14, STONE, MAT.stone);
  // table drapée de rouge
  b.box(-0.28, -0.16, 0.14, 0.28, 0.06, 0.36, STONE, MAT.bricks);
  b.box(-0.12, -0.168, 0.12, 0.12, 0.068, 0.368, CLOTH, MAT.plain);
  // retable à pignon
  b.box(-0.26, 0.08, 0.14, 0.26, 0.24, 0.72, STONE_V, MAT.bricks);
  b.prismY([[-0.28, 0.72], [0.28, 0.72], [0, 0.9]], 0.07, 0.25, STONE_V, MAT.stone);
  b.box(-0.11, 0.072, 0.3, 0.11, 0.08, 0.62, hex(0xff60d0), MAT.glow);
  // flèches
  for (const s of [-1, 1]) {
    b.box(s * 0.4 - 0.05, 0.06, 0.14, s * 0.4 + 0.05, 0.18, 0.56, STONE_V, MAT.stone);
    b.lathe(s * 0.4, 0.12, [[0.06, 0.56], [0, 0.72]], 4, STONE_V, MAT.stone, false, Math.PI / 4);
    b.lathe(s * 0.25, -0.2, [[0.022, 0.14], [0.022, 0.26]], 5, WAX, MAT.wax);
    flame(b, s * 0.25, -0.2, 0.26, 0.02, 0.07);
  }
  return [b.build()];
}

function fountain(dry: boolean): PartMesh[] {
  const b = new Builder([0, 0, 0.3]);
  b.lathe(0, -0.05, [[0.46, 0], [0.47, 0.05], [0.44, 0.22], [0.38, 0.24], [0.36, 0.14]], 10, STONE, MAT.bricks, false);
  b.lathe(0, -0.05, [[0.365, 0.14], [0, 0.14]], 10, dry ? STONE_D : hex(0x40c8ff), dry ? MAT.stone : MAT.glow, false);
  // stèle à la croix, bec d'où coule l'eau
  b.box(-0.26, 0.3, 0, 0.26, 0.44, 0.78, STONE_V, MAT.bricks);
  b.prismY([[-0.28, 0.78], [0.28, 0.78], [0.18, 0.88], [-0.18, 0.88]], 0.28, 0.46, STONE_V, MAT.stone);
  b.box(-0.025, 0.29, 0.52, 0.025, 0.3, 0.72, STONE_D, MAT.stone);
  b.box(-0.08, 0.29, 0.62, 0.08, 0.3, 0.66, STONE_D, MAT.stone);
  b.box(-0.04, 0.2, 0.44, 0.04, 0.3, 0.48, STONE_D, MAT.stone);
  if (!dry) b.box(-0.025, 0.18, 0.14, 0.025, 0.22, 0.45, hex(0x90e8ff), MAT.glow);
  return [b.build()];
}

function well(): PartMesh[] {
  const b = new Builder([0, 0, 0.15]);
  b.lathe(0, 0, [[0.34, 0], [0.35, 0.03], [0.35, 0.26], [0.33, 0.29]], 10, STONE, MAT.bricks, false);
  b.lathe(0, 0, [[0.33, 0.29], [0.22, 0.29], [0.22, 0.12]], 10, STONE_D, MAT.stone, false);
  b.lathe(0, 0, [[0.221, 0.16], [0, 0.16]], 10, hex(0x80b0ff), MAT.glow, false);
  return [b.build()];
}

// Cœur du donjon : un cœur de cristal à facettes, enchaîné, qui tourne au-dessus du piédestal
function heart(): PartMesh[] {
  const b = new Builder([0, 0, 0]);
  const pts: [number, number][] = [];
  const N = 18;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3, z = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([x * 0.019, z * 0.019]);
  }
  const zc = -0.03, col = hex(0xff5a9a);
  for (let i = 0; i < N; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % N];
    for (const s of [-1, 1]) b.tri([0, s * 0.15, zc], [ax, s * 0.05, az], [bx, s * 0.05, bz], col, MAT.crystal, [0, s, 0]);
    b.quad([ax, -0.05, az], [bx, -0.05, bz], [bx, 0.05, bz], [ax, 0.05, az], col, MAT.crystal, [(ax + bx) / 2, 0, (az + bz) / 2 - zc]);
  }
  const heartM = b.build();
  // chaînes en travers
  const c = new Builder([0, 0, 0]);
  for (const s of [-1, 1]) {
    const k = c.n;
    for (let i = -3; i <= 3; i++) c.box(i * 0.07 - 0.025, -0.17, -0.02, i * 0.07 + 0.025, 0.17, 0.02, IRON_L, MAT.metal);
    c.xform(k, rotAround("y", s * 0.6, [0, 0, 0]));
  }
  return [heartM, c.build()];
}
function pedestal(): PartMesh[] {
  const b = new Builder([0, 0, 0.12]);
  b.lathe(0, 0, [[0.5, 0], [0.5, 0.06], [0.42, 0.08], [0.36, 0.1], [0.36, 0.22], [0.44, 0.24], [0.44, 0.28]], 10, STONE_V, MAT.bricks);
  b.lathe(0, 0, [[0.38, 0.285], [0, 0.285]], 10, hex(0xd02040), MAT.glow, false);
  return [b.build()];
}

function gold(): PartMesh[] {
  const b = new Builder([0, 0, 0.04]);
  b.lathe(0, 0, [[0.24, 0], [0.2, 0.04], [0.12, 0.08], [0, 0.1]], 7, GOLD, MAT.coins, false);
  for (const [x, y, a] of [[0.17, 0.08, 0.4], [-0.15, -0.1, -0.3], [0.05, -0.18, 1]]) {
    const k = b.n;
    b.lathe(x, y, [[0.045, 0], [0.045, 0.012]], 6, GOLD, MAT.gold);
    b.xform(k, rotAround("x", a * 0.4, [x, y, 0]));
  }
  return [b.build()];
}

function sarcophagus(): PartMesh[] {
  const b = new Builder([0, 0, 0.2]);
  b.box(-0.42, -0.2, 0, 0.42, 0.2, 0.3, STONE_D, MAT.bricks);
  b.box(-0.45, -0.23, 0.3, 0.45, 0.23, 0.35, STONE, MAT.stone);
  b.prismY([[-0.42, 0.35], [0.42, 0.35], [0.38, 0.4], [-0.38, 0.4]], -0.2, 0.2, STONE, MAT.stone);
  b.box(-0.03, -0.12, 0.4, 0.03, 0.12, 0.42, BONE, MAT.stone);
  b.box(-0.18, -0.03, 0.4, 0.22, 0.03, 0.42, BONE, MAT.stone);
  return [b.build()];
}

function stalagmite(): PartMesh[] {
  const b = new Builder([0, 0, 0.2]);
  b.lathe(0, 0, [[0.13, 0], [0.1, 0.15], [0.06, 0.34], [0, 0.56]], 6, STONE_V, MAT.stone);
  b.lathe(0.14, 0.06, [[0.07, 0], [0.04, 0.1], [0, 0.22]], 5, STONE_D, MAT.stone);
  return [b.build()];
}

function crystals(): PartMesh[] {
  const b = new Builder([0, 0, 0.15]);
  b.lathe(0, 0, [[0.22, 0], [0.16, 0.08], [0, 0.1]], 6, hex(0x5a4a78), MAT.stone);
  const C = hex(0x70e8ff);
  for (const [x, y, h, r, ax, ay] of [[0, 0, 0.5, 0.06, 0, 0], [0.1, 0.03, 0.34, 0.045, 0.45, 0.1], [-0.1, -0.02, 0.38, 0.05, -0.4, 0.2], [0.02, -0.1, 0.26, 0.04, 0.1, -0.5]]) {
    const k = b.n;
    b.lathe(x, y, [[r, 0.03], [r, 0.03 + h * 0.75], [0, 0.03 + h]], 6, C, MAT.crystal);
    b.xform(k, rotAround("y", ax, [x, y, 0.05]));
    b.xform(k, rotAround("x", ay, [x, y, 0.05]));
  }
  return [b.build()];
}

function mushrooms(): PartMesh[] {
  const b = new Builder([0, 0, 0.12]);
  for (const [x, y, h, r] of [[0, 0, 0.3, 0.13], [0.14, 0.06, 0.18, 0.08], [-0.12, 0.05, 0.14, 0.07]]) {
    b.lathe(x, y, [[r * 0.28, 0], [r * 0.22, h]], 6, BONE, MAT.stone);
    b.lathe(x, y, [[r * 0.3, h - 0.01], [r, h + r * 0.25], [r * 0.7, h + r * 0.6], [0, h + r * 0.75]], 7, hex(0xff8ad0), MAT.crystal);
  }
  return [b.build()];
}

function brazier(): PartMesh[] {
  const b = new Builder([0, 0, 0.25]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2, x = Math.cos(a) * 0.1, y = Math.sin(a) * 0.1;
    const k = b.n;
    b.box(x - 0.015, y - 0.015, 0, x + 0.015, y + 0.015, 0.34, IRON, MAT.metal);
    b.xform(k, (p) => [p[0] + Math.cos(a) * (0.34 - p[2]) * 0.25, p[1] + Math.sin(a) * (0.34 - p[2]) * 0.25, p[2]]);
  }
  b.lathe(0, 0, [[0.04, 0.3], [0.17, 0.38], [0.19, 0.44]], 8, IRON_L, MAT.metal);
  b.lathe(0, 0, [[0.17, 0.42], [0, 0.42]], 8, hex(0xff6020), MAT.glow, false);
  const body = b.build();
  const f = new Builder([0, 0, 0.6]);
  flame(f, 0, 0, 0.42, 0.12, 0.3, hex(0xffa040));
  flame(f, 0.06, 0.03, 0.42, 0.06, 0.18, hex(0xffd070));
  flame(f, -0.06, -0.02, 0.42, 0.06, 0.2, hex(0xff7030));
  return [body, f.build()];
}

function anvil(): PartMesh[] {
  const b = new Builder([0, 0, 0.2]);
  b.lathe(0, 0, [[0.15, 0], [0.14, 0.22]], 8, WOOD_B, MAT.staves);
  b.box(-0.07, -0.05, 0.22, 0.07, 0.05, 0.28, IRON, MAT.metal);
  b.box(-0.16, -0.07, 0.28, 0.11, 0.07, 0.36, IRON, MAT.metal);
  b.prismY([[0.11, 0.36], [0.11, 0.29], [0.26, 0.34], [0.26, 0.36]], -0.04, 0.04, IRON, MAT.metal);
  return [b.build()];
}

function cart(): PartMesh[] {
  const b = new Builder([0, 0, 0.25]);
  b.prismY([[-0.3, 0.42], [-0.22, 0.12], [0.22, 0.12], [0.3, 0.42]], -0.2, 0.2, hex(0x5a3a28), MAT.wood);
  for (const z of [0.2, 0.36]) b.box(-0.29, -0.215, z, 0.29, 0.215, z + 0.03, IRON, MAT.metal);
  for (const [x, y] of [[-0.16, -0.21], [0.16, -0.21], [-0.16, 0.21], [0.16, 0.21]]) {
    const k = b.n;
    b.lathe(x, 0, [[0.09, -0.025], [0.09, 0.025]], 8, IRON, MAT.metal);
    // roue : cylindre couché (rotation, l'orientation des faces est conservée), puis posée au bord du chariot
    b.xform(k, rotAround("x", Math.PI / 2, [x, 0, 0]));
    b.xform(k, (p) => [p[0], p[1] + y, p[2] + 0.09]);
  }
  // minerai rougeoyant
  for (const [x, y, s] of [[-0.1, 0, 0.08], [0.05, 0.06, 0.07], [0.12, -0.07, 0.06], [-0.02, -0.08, 0.06]]) b.box(x - s, y - s, 0.4, x + s, y + s, 0.4 + s * 1.2, hex(0xff6020), MAT.glow);
  return [b.build()];
}


// ── Clés, portes des leviers, obélisques de la chambre du cœur (09/12) ──

/** Clé dorée à gemme cyan, debout (anneau en haut), pour tourner au-dessus de son socle. */
function key(): PartMesh[] {
  const b = new Builder([0, 0, 0.25]);
  const T = 0.03;
  // anneau : huit segments autour de la gemme
  const R = 0.1, zc = 0.4;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const k = b.n;
    const L = 2 * R * Math.sin(Math.PI / 8) + 0.012;
    b.box(-L / 2, -T, -0.024, L / 2, T, 0.024, GOLD, MAT.gold);
    const am = (a0 + a1) / 2;
    b.xform(k, rotAround("y", -am + Math.PI / 2, [0, 0, 0]));
    b.xform(k, (p) => [p[0] + Math.cos(am) * R, p[1], p[2] + zc + Math.sin(am) * R]);
  }
  // gemme (losange lumineux)
  b.lathe(0, 0, [[0, zc - 0.06], [0.05, zc], [0, zc + 0.06]], 4, hex(0x60f0ff), MAT.glow, false, Math.PI / 4);
  // tige, bague, panneton
  b.box(-0.022, -0.022, 0.04, 0.022, 0.022, zc - R, GOLD, MAT.gold);
  b.box(-0.036, -0.03, 0.22, 0.036, 0.03, 0.25, GOLD, MAT.gold);
  b.box(0.02, -0.02, 0.04, 0.1, 0.02, 0.07, GOLD, MAT.gold);
  b.box(0.02, -0.02, 0.1, 0.08, 0.02, 0.13, GOLD, MAT.gold);
  b.box(0.06, -0.02, 0.04, 0.1, 0.02, 0.13, GOLD, MAT.gold);
  return [b.build()];
}

/** Socle de la clé : colonne basse de pierre, couronne lumineuse cyan. */
function keyStand(): PartMesh[] {
  const b = new Builder([0, 0, 0.2]);
  b.lathe(0, 0, [[0.26, 0], [0.26, 0.05], [0.18, 0.08], [0.14, 0.1], [0.14, 0.3], [0.2, 0.33], [0.2, 0.38]], 8, STONE_V, MAT.bricks);
  b.lathe(0, 0, [[0.16, 0.385], [0, 0.385]], 8, hex(0x50e8ff), MAT.glow, false);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.box(Math.cos(a) * 0.15 - 0.012, Math.sin(a) * 0.15 - 0.012, 0.12, Math.cos(a) * 0.15 + 0.012, Math.sin(a) * 0.15 + 0.012, 0.28, hex(0x50e8ff), MAT.glow);
  }
  return [b.build()];
}

/**
 * Porte d'une salle de levier : chambranle de pierre jusqu'au plafond, linteau frappé d'un levier lumineux,
 * deux battants de bois cerclés de fer, cadenas doré à serrure cyan. Largeur w tuiles (1 ou 2), face avant vers -y.
 */
function door(w: number): PartMesh[] {
  const H = 1.5, hw = w / 2, hd = 1.22;   // hauteur des battants
  const f = new Builder([0, 0, H / 2]);
  // chambranle : piédroits et linteau (débordent un peu sur les murs)
  for (const s of [-1, 1]) f.box(s * hw - 0.1, -0.16, 0, s * hw + 0.1, 0.16, H, STONE_D, MAT.bricks);
  f.box(-hw - 0.1, -0.16, hd, hw + 0.1, 0.16, H, STONE_D, MAT.bricks);
  f.box(-hw - 0.12, -0.19, hd - 0.04, hw + 0.12, 0.19, hd + 0.03, STONE, MAT.stone);
  // blason du levier : plaque sombre, manette et socle lumineux (couleur du levier)
  f.box(-0.2, -0.2, hd + 0.04, 0.2, -0.16, H - 0.03, hex(0x2a1c30), MAT.stone);
  const g = new Builder([0, 0, H]);
  const EM: Col = [1, 0.4, 0.88];   // magenta des leviers (× la lueur : verdit une fois le levier actionné)
  g.box(-0.1, -0.215, hd + 0.07, 0.1, -0.2, hd + 0.1, EM, MAT.glow);
  const k = g.n;
  g.box(-0.012, -0.215, hd + 0.1, 0.012, -0.2, hd + 0.22, EM, MAT.glow);
  g.box(-0.03, -0.215, hd + 0.2, 0.03, -0.2, hd + 0.24, EM, MAT.glow);
  g.xform(k, rotAround("y", 0.5, [0, 0, hd + 0.1]));
  const leaf = (x0: number, x1: number, lock: boolean) => {
    const b = new Builder([(x0 + x1) / 2, 0, hd / 2]);
    b.box(x0, -0.05, 0, x1, 0.05, hd, WOOD_R, MAT.wood);
    for (const z of [0.18, 0.6, 1.02]) b.box(x0, -0.065, z, x1, 0.065, z + 0.06, IRON, MAT.metal);
    // clous
    for (const z of [0.21, 0.63, 1.05]) for (const t of [0.15, 0.5, 0.85]) {
      const x = x0 + (x1 - x0) * t;
      b.box(x - 0.012, -0.075, z - 0.012, x + 0.012, -0.06, z + 0.012, IRON_L, MAT.metal);
    }
    if (lock) {
      // cadenas sur la jointure, serrure cyan
      const xs = x1 > 0 ? x0 : x1;
      b.box(xs - 0.09, -0.13, 0.5, xs + 0.09, -0.06, 0.7, GOLD, MAT.gold);
      b.box(xs - 0.065, -0.11, 0.7, xs - 0.04, -0.08, 0.8, IRON_L, MAT.metal);
      b.box(xs + 0.04, -0.11, 0.7, xs + 0.065, -0.08, 0.8, IRON_L, MAT.metal);
      b.box(xs - 0.065, -0.11, 0.78, xs + 0.065, -0.08, 0.81, IRON_L, MAT.metal);
      b.box(xs - 0.022, -0.135, 0.55, xs + 0.022, -0.128, 0.64, hex(0x60f0ff), MAT.glow);
    }
    return b;
  };
  const parts = [f.build(), g.build()];
  if (w >= 2) {
    parts.push(leaf(-hw + 0.02, -0.005, false).build("doorL", [-hw + 0.02, 0, 0]));
    parts.push(leaf(0.005, hw - 0.02, true).build("doorR", [hw - 0.02, 0, 0]));
  } else parts.push(leaf(-hw + 0.02, hw - 0.02, true).build("doorL", [-hw + 0.02, 0, 0]));
  return parts;
}

/** Obélisque de la chambre du cœur : fût de pierre sombre, runes et pointe rougeoyantes. */
function obelisk(): PartMesh[] {
  const b = new Builder([0, 0, 0.6]);
  b.box(-0.24, -0.24, 0, 0.24, 0.24, 0.1, STONE_D, MAT.stone);
  b.lathe(0, 0, [[0.16, 0.1], [0.12, 1.1]], 4, hex(0x4a3448), MAT.bricks, false, Math.PI / 4);
  b.lathe(0, 0, [[0.12, 1.1], [0, 1.32]], 4, hex(0xff3050), MAT.glow, false, Math.PI / 4);
  const R = hex(0xff4060);
  for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (const z of [0.3, 0.55, 0.8]) {
      const r = 0.155 - (z - 0.1) * 0.04 + 0.004;
      b.box(nx * r - (ny ? 0.03 : 0.004), ny * r - (nx ? 0.03 : 0.004), z, nx * r + (ny ? 0.03 : 0.004), ny * r + (nx ? 0.03 : 0.004), z + 0.1, R, MAT.glow);
    }
  }
  return [b.build()];
}

let cache: Record<ModelKind, PartMesh[]> | null = null;
/**
 * Main géante du Maître (11/12) : paume vers le bas, doigts vers l'avant (-y), poignet et manche vers l'arrière.
 * Peau pâle et violacée, ongles sombres, manche de velours à liseré d'or. open : main ouverte (claque) ; sinon poing.
 */
function hand(open: boolean): PartMesh[] {
  const b = new Builder([0, 0.15, 0.06]);
  const SKIN = hex(0xc8b0d8), SKIN_D = hex(0x9a80b0), NAIL = hex(0x40284a), SLEEVE = hex(0x3a1c4c), TRIM = GOLD;
  // paume (un peu plus large côté doigts) et poignet
  b.quad([-0.24, -0.1, 0.13], [0.24, -0.1, 0.13], [0.2, 0.26, 0.13], [-0.2, 0.26, 0.13], SKIN, MAT.plain, [0, 0, 1]);
  b.quad([-0.24, -0.1, 0], [0.24, -0.1, 0], [0.2, 0.26, 0], [-0.2, 0.26, 0], SKIN_D, MAT.plain, [0, 0, -1]);
  b.quad([-0.24, -0.1, 0], [0.24, -0.1, 0], [0.24, -0.1, 0.13], [-0.24, -0.1, 0.13], SKIN, MAT.plain, [0, -1, 0]);
  b.quad([-0.24, -0.1, 0], [-0.2, 0.26, 0], [-0.2, 0.26, 0.13], [-0.24, -0.1, 0.13], SKIN, MAT.plain, [-1, 0, 0]);
  b.quad([0.24, -0.1, 0], [0.2, 0.26, 0], [0.2, 0.26, 0.13], [0.24, -0.1, 0.13], SKIN, MAT.plain, [1, 0, 0]);
  b.box(-0.15, 0.24, 0.01, 0.15, 0.5, 0.12, SKIN_D, MAT.plain);
  // manche évasée et son liseré
  b.box(-0.2, 0.46, -0.03, 0.2, 0.52, 0.16, TRIM, MAT.gold);
  b.box(-0.22, 0.52, -0.05, 0.22, 0.95, 0.18, SLEEVE, MAT.plain);
  const fx = [-0.18, -0.06, 0.06, 0.18], fl = [0.26, 0.31, 0.29, 0.22];
  if (open) {
    // doigts tendus, légèrement écartés et recourbés au bout
    fx.forEach((x, i) => {
      const L = fl[i], sp = (x / 0.18) * 0.03;
      b.box(x - 0.048 + sp * 0.3, -0.1 - L * 0.55, 0.015, x + 0.048 + sp * 0.3, -0.1, 0.115, SKIN, MAT.plain);
      b.box(x - 0.044 + sp, -0.1 - L, -0.01, x + 0.044 + sp, -0.1 - L * 0.55, 0.09, SKIN, MAT.plain);
      b.box(x - 0.03 + sp, -0.1 - L - 0.02, -0.012, x + 0.03 + sp, -0.1 - L + 0.04, 0.03, NAIL, MAT.plain);
    });
    // pouce écarté sur le côté
    const n0 = b.n;
    b.box(-0.06, -0.05, 0.0, 0.06, 0.18, 0.1, SKIN, MAT.plain);
    b.xform(n0, (p) => { const c = Math.cos(-0.9), s = Math.sin(-0.9); const x = p[0], y = p[1] - 0.12; return [x * c - y * s - 0.3, x * s + y * c + 0.1, p[2]]; });
  } else {
    // poing : phalanges repliées sous la paume, jointures saillantes
    b.box(-0.235, -0.24, -0.1, 0.235, -0.08, 0.13, SKIN, MAT.plain);
    fx.forEach((x) => b.box(x - 0.05, -0.27, 0.0, x + 0.05, -0.2, 0.135, SKIN_D, MAT.plain));
    b.box(-0.235, -0.22, -0.16, 0.235, 0.02, -0.08, SKIN_D, MAT.plain);
    // pouce replié devant les doigts
    b.box(-0.24, -0.27, -0.14, 0.02, -0.18, -0.04, SKIN, MAT.plain);
    b.box(-0.03, -0.28, -0.13, 0.03, -0.22, -0.07, NAIL, MAT.plain);
  }
  return [b.build()];
}

export function modelMeshes(): Record<ModelKind, PartMesh[]> {
  if (!cache) cache = {
    chest: chest(), barrel: barrel(), crate: crate(), urn: urn(), candle: candle(), lever: lever(),
    altar: altar(), fountain: fountain(false), fountainDry: fountain(true), well: well(), heart: heart(), pedestal: pedestal(),
    gold: gold(), sarcophagus: sarcophagus(), stalagmite: stalagmite(), crystals: crystals(), mushrooms: mushrooms(),
    brazier: brazier(), anvil: anvil(), cart: cart(),
    key: key(), keyStand: keyStand(), door: door(2), door1: door(1), obelisk: obelisk(),
    handOpen: hand(true), handFist: hand(false),
  };
  return cache;
}
