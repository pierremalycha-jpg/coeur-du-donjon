// ─────────────────────────────────────────────────────────────
//  Lieux du donjon côté affichage : tuiles, décors, terrains animés
//  (eau, lave) et fonds en parallaxe. Tout est dessiné par code,
//  en pixel art, à partir de la graine de la partie.
// ─────────────────────────────────────────────────────────────
import type { Biome } from "../../shared/constants";
import { PAL, TORCH, floorTile, parseHex, rasterize, rng, wallFaceTile, wallTopTile, type Grid, type Palette, type PixImage } from "./pixelart";

type RGB = [number, number, number];
type Layer = { bands: string[]; vein: string; veinCore: string; veinW: number; speck: string; speckN: number };
type Mid = { fill: string; top: string; rim: string; cut: number };

export interface BiomeLook {
  floor: [string, string, string, string];           // base, clair, sombre, joint
  face: [string, string, string, string, string];    // briques : base, claire, sombre, joint, arête
  top: [string, string, string, string];
  edge: string;                                      // liseré des dessus de mur
  floorPattern: "slab" | "brick" | "rock" | "basalt";
  wallPattern: "brick" | "rock" | "block";
  torch: { pal: Palette; tint: number; rate: number };
  water: [string, string, string, string];           // fond, sombre, rive, reflet
  /** Étalonnage de l'image (post-traitement) : teinte, saturation, contraste, ondulation de chaleur. */
  grade: { tint: RGB; sat: number; contrast: number; heat: number };
  far: Layer; mid: Mid; mist: number;                // parallaxe : fond lointain, masses intermédiaires, brume
  motes: { tint: number[]; n: number; vy: number; glow: boolean };   // poussières d'ambiance
  /** Couleur des halos posés sous les héros (lumière qu'ils portent). */
  heroLight: number;
}

// Palette « Nuit de Velours » (identité visuelle choisie le 08/12) : fonds encre, bleu-nuit et bordeaux,
// jamais noirs ; lampes pastel (rose, cyan, lilas, corail) qui teintent la lumière en vue FPS.
export const LOOKS: Record<Biome, BiomeLook> = {
  crypt: {
    floor: ["#2e2548", "#3a2d58", "#241d3a", "#1a1530"],
    face: ["#3a2d58", "#4a3a6c", "#2a2142", "#1a1530", "#5a4a78"],
    top: ["#1a1530", "#241b3d", "#13102a", "#2a2142"], edge: "#4d3a5e",
    floorPattern: "slab", wallPattern: "brick",
    torch: { pal: { ...PAL, a: "#e3a3bd", A: "#a0506e", Z: "#fbe3ec" }, tint: 0xe3a3bd, rate: 0.09 },
    water: ["#1f2c40", "#141d2e", "#3f4a6e", "#9fd2d6"],
    grade: { tint: [1.0, 0.97, 1.06], sat: 0.95, contrast: 1.04, heat: 0 },
    far: { bands: ["#1c1838", "#1a1634", "#171430", "#141128", "#110e22"], vein: "#2a2142", veinCore: "#5a4a78", veinW: 0.012, speck: "#d996b4", speckN: 26 },
    mid: { fill: "#13102a", top: "#1a1530", rim: "#4d3a5e", cut: 0.6 }, mist: 0.12,
    motes: { tint: [0xd996b4, 0x8a6a9a], n: 26, vy: -5, glow: false },
    heroLight: 0xd8cff0,
  },
  sewers: {
    floor: ["#243048", "#2c3d58", "#1c2638", "#141d2e"],
    face: ["#2c3d58", "#3a4f70", "#1f2c40", "#141d2e", "#4f6a8a"],
    top: ["#141d2e", "#1c2638", "#0f1626", "#243048"], edge: "#3f4a6e",
    floorPattern: "brick", wallPattern: "brick",
    torch: { pal: { ...PAL, a: "#a6dce0", A: "#4f8fa6", Z: "#e8fbfc" }, tint: 0xa6dce0, rate: 0.06 },
    water: ["#1f3a50", "#142a3a", "#4f8fa6", "#9fd2d6"],
    grade: { tint: [0.96, 1.0, 1.06], sat: 0.95, contrast: 1.05, heat: 0 },
    far: { bands: ["#15233a", "#132034", "#111c2e", "#0f1828", "#0d1422"], vein: "#1f2c40", veinCore: "#4f8fa6", veinW: 0.012, speck: "#9fd2d6", speckN: 14 },
    mid: { fill: "#0f1626", top: "#141d2e", rim: "#3f4a6e", cut: 0.58 }, mist: 0.12,
    motes: { tint: [0x9fd2d6, 0x4f8fa6], n: 30, vy: -9, glow: true },
    heroLight: 0xd0e2f0,
  },
  cavern: {
    floor: ["#2d263a", "#3a3048", "#241e30", "#1b1626"],
    face: ["#3a3048", "#4a3e5c", "#2a2236", "#1b1626", "#5e5070"],
    top: ["#1b1626", "#241e30", "#120f1e", "#2a2236"], edge: "#4a3e5c",
    floorPattern: "rock", wallPattern: "rock",
    torch: { pal: { ...PAL, a: "#c9a6d4", A: "#7a5a96", Z: "#f0e4f6" }, tint: 0xc9a6d4, rate: 0.02 },
    water: ["#1c3040", "#142230", "#4f8a8a", "#7fc4b8"],
    grade: { tint: [0.98, 0.98, 1.06], sat: 1.0, contrast: 1.05, heat: 0 },
    far: { bands: ["#1d1a30", "#1a172c", "#171427", "#141122", "#110e1d"], vein: "#2a2236", veinCore: "#7fc4b8", veinW: 0.008, speck: "#b7a2dc", speckN: 34 },
    mid: { fill: "#120f1e", top: "#1b1626", rim: "#4a3e5c", cut: 0.57 }, mist: 0.1,
    motes: { tint: [0x7fc4b8, 0xb7a2dc], n: 22, vy: -3, glow: true },
    heroLight: 0xd8d0f0,
  },
  furnace: {
    floor: ["#3b1b30", "#4a2440", "#2e1424", "#1e0c18"],
    face: ["#522640", "#663050", "#3a1a2e", "#26121f", "#7a3c5c"],
    top: ["#26121f", "#2e1424", "#180c18", "#3a1a2e"], edge: "#5a2a44",
    floorPattern: "basalt", wallPattern: "block",
    torch: { pal: { ...PAL, a: "#f0b3a0", A: "#c0607a", Z: "#ffe6dc" }, tint: 0xf0b3a0, rate: 0.11 },
    water: ["#e68a9c", "#a0405e", "#4a1a2e", "#ffc8b0"],   // la lave reprend ces quatre tons
    grade: { tint: [1.04, 0.97, 1.0], sat: 1.0, contrast: 1.06, heat: 1.1 },
    far: { bands: ["#2a1228", "#261024", "#210e20", "#1c0c1b", "#170a16"], vein: "#4a1a30", veinCore: "#c0607a", veinW: 0.011, speck: "#ee9fae", speckN: 16 },
    mid: { fill: "#180c18", top: "#26121f", rim: "#5a2a44", cut: 0.55 }, mist: 0.08,
    motes: { tint: [0xf0b3a0, 0xee9fae, 0xc0607a], n: 40, vy: -34, glow: true },
    heroLight: 0xf6d0d0,
  },
};

// ── Outils pixel ───────────────────────────────────────────────
function blank(w = 16, h = 16): PixImage { return { w, h, data: new Uint8ClampedArray(w * h * 4) }; }
function setter(img: PixImage) {
  return (x: number, y: number, c: RGB, a = 255) => {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    const i = (y * img.w + x) * 4;
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = a;
  };
}

/** Sol du lieu (salles ordinaires et couloirs). */
export function biomeFloor(biome: Biome, seed: number): PixImage {
  const L = LOOKS[biome];
  if (L.floorPattern === "slab") return floorTile("stone", seed, L.floor);
  const R = rng(seed * 6151 + 29);
  const [base, light, dark, joint] = L.floor.map(parseHex);
  const img = blank(), set = setter(img);
  if (L.floorPattern === "brick") {
    // pavés humides en quinconce, avec un peu de mousse
    const shade = Array.from({ length: 12 }, () => R());
    for (let y = 0; y < 16; y++) {
      const row = y >> 2, off = row % 2 ? 4 : 0;
      for (let x = 0; x < 16; x++) {
        const xx = (x + off) % 8, yy = y % 4, id = row * 3 + (((x + off) >> 3) % 3);
        let c = shade[id] < 0.25 ? light : shade[id] > 0.8 ? dark : base;
        if (yy === 3 || xx === 7) c = joint;
        else if (yy === 0 && shade[id] < 0.6) c = light;
        set(x, y, c);
      }
    }
    if (R() < 0.3) {
      const moss: RGB[] = [parseHex("#3f6b3a"), parseHex("#55894a")];
      let x = 2 + Math.floor(R() * 11), y = 2 + Math.floor(R() * 11);
      for (let i = 0; i < 5; i++) { set(x, y, moss[R() < 0.5 ? 0 : 1]); x += R() < 0.5 ? 1 : -1; y += R() < 0.5 ? 1 : 0; }
    }
  } else if (L.floorPattern === "rock") {
    // roche brute : pas de joints, des taches et quelques cailloux
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, base);
    for (let k = 0; k < 6; k++) {
      const cx = Math.floor(R() * 16), cy = Math.floor(R() * 16), r = 1 + Math.floor(R() * 3), c = R() < 0.5 ? light : dark;
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r && R() < 0.8) set((cx + x + 16) % 16, (cy + y + 16) % 16, c);
    }
    if (R() < 0.3) { let x = 2 + Math.floor(R() * 10), y = 2 + Math.floor(R() * 6); for (let i = 0; i < 6; i++) { set(x, y, joint); x += R() < 0.6 ? 1 : 0; y += R() < 0.6 ? 1 : 0; } }
    if (R() < 0.3) { const x = 2 + Math.floor(R() * 11), y = 2 + Math.floor(R() * 11); set(x, y, light); set(x + 1, y, light); set(x, y + 1, joint); set(x + 1, y + 1, joint); }
  } else {
    // basalte : plaques fendues, parfois une fissure encore rouge
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      set(x, y, x === 15 || y === 15 ? joint : x === 0 || y === 0 ? light : R() < 0.08 ? dark : base);
    const hot = R() < 0.16, core = parseHex("#ffb8a0"), rim = parseHex("#c0607a");
    for (let k = 0; k < (hot ? 1 : 2); k++) {
      let x = 1 + Math.floor(R() * 13), y = 1;
      for (let i = 0; i < 13 && y < 15; i++) {
        if (hot) { set(x - 1, y, rim); set(x + 1, y, rim); set(x, y, core); } else set(x, y, joint);
        x = Math.max(1, Math.min(14, x + (R() < 0.45 ? (R() < 0.5 ? 1 : -1) : 0))); y += R() < 0.75 ? 1 : 0;
      }
    }
  }
  return img;
}

/** Face avant des murs du lieu. */
export function biomeWallFace(biome: Biome, seed: number): PixImage {
  const L = LOOKS[biome];
  const R = rng(seed * 9973 + 5);
  const C = L.face.map(parseHex);
  if (L.wallPattern === "brick") {
    const img = wallFaceTile(seed, L.face);
    if (biome === "sewers") {
      // mousse qui pend du haut du mur
      const set = setter(img), moss: RGB[] = [parseHex("#3f6b3a"), parseHex("#55894a")];
      for (let x = 0; x < 16; x++) {
        if (R() < 0.55) set(x, 0, moss[1]);
        if (R() < 0.3) { const n = 1 + Math.floor(R() * 4); for (let y = 1; y <= n; y++) set(x, y, moss[y === n ? 1 : 0]); }
      }
    }
    return img;
  }
  const img = blank(), set = setter(img);
  if (L.wallPattern === "rock") {
    // paroi rocheuse : strates verticales irrégulières
    let s = Math.floor(R() * 3);
    for (let x = 0; x < 16; x++) {
      if (R() < 0.35) s = Math.floor(R() * 3);
      for (let y = 0; y < 16; y++) {
        let c = [C[0], C[1], C[2]][s];
        if (y === 0) c = C[4]; else if (y > 12) c = y > 14 ? C[3] : C[2];
        else if (R() < 0.07) c = C[3];
        set(x, y, c);
      }
    }
  } else {
    // gros blocs de basalte, joints qui rougeoient
    const ember = parseHex("#c8401a");
    for (let y = 0; y < 16; y++) {
      const row = y >> 3, yy = y % 8, off = row ? 8 : 0;
      for (let x = 0; x < 16; x++) {
        const xx = (x + off) % 16;
        let c = C[0];
        if (yy === 7 || xx === 15) c = R() < 0.14 ? ember : C[3];
        else if (yy === 0) c = C[4];
        else if (R() < 0.1) c = R() < 0.5 ? C[1] : C[2];
        set(x, y, c);
      }
    }
    for (let x = 0; x < 16; x++) { set(x, 15, C[3]); }
  }
  return img;
}

export const biomeWallTop = (biome: Biome, seed: number) => wallTopTile(seed, LOOKS[biome].top);

/** Torche murale aux couleurs du lieu. */
export const biomeTorch = (biome: Biome) => rasterize(TORCH, LOOKS[biome].torch.pal);

/** Eau ou lave, fond de tuile (les reflets animés viennent par-dessus). */
export function terrainTile(biome: Biome, lava: boolean, seed: number): PixImage {
  const R = rng(seed * 4447 + 11);
  const W = (lava ? LOOKS.furnace.water : LOOKS[biome].water).map(parseHex);
  const img = blank(), set = setter(img);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(x, y, R() < (lava ? 0.22 : 0.14) ? W[1] : W[0]);
  if (lava) for (let k = 0; k < 3; k++) {
    const cx = Math.floor(R() * 16), cy = Math.floor(R() * 16);
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (R() < 0.7) set((cx + x + 16) % 16, (cy + y + 16) % 16, parseHex("#d8581a"));
  }
  return img;
}

/**
 * Reflets animés : N images transparentes qui se suivent (l'eau coule en
 * glissant, la lave bouillonne). Dessinées en petits pavés de 2 px.
 */
export function terrainFrames(biome: Biome, lava: boolean, frames = 6): PixImage[] {
  const R = rng(lava ? 771 : 337);
  const out: PixImage[] = [];
  if (!lava) {
    const hi = parseHex(LOOKS[biome].water[3]), mid = parseHex(LOOKS[biome].water[2]);
    const dashes = Array.from({ length: 7 }, () => ({ x: Math.floor(R() * 16), y: Math.floor(R() * 16), n: 2 + Math.floor(R() * 3), c: R() < 0.4 ? hi : mid }));
    for (let f = 0; f < frames; f++) {
      const img = blank(), set = setter(img);
      const sx = Math.round(f * 16 / frames);
      for (const d of dashes) for (let i = 0; i < d.n; i++) set((d.x + i + sx) % 16, (d.y + (f >> 1)) % 16, d.c, d.c === hi ? 200 : 150);
      out.push(img);
    }
  } else {
    const hot = parseHex("#ffb040"), white = parseHex("#fff0b0");
    const bub = Array.from({ length: 5 }, () => ({ x: 2 + Math.floor(R() * 12), y: 2 + Math.floor(R() * 12), ph: Math.floor(R() * frames) }));
    for (let f = 0; f < frames; f++) {
      const img = blank(), set = setter(img);
      for (const b of bub) {
        const t = (f + b.ph) % frames, r = t < 3 ? t : 0;      // la bulle gonfle puis éclate
        if (t >= 4) continue;
        for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++)
          if (Math.abs(x) + Math.abs(y) <= r) set(b.x + x, b.y + y, Math.abs(x) + Math.abs(y) === r && r > 0 ? hot : white, 230);
      }
      out.push(img);
    }
  }
  return out;
}

// ── Décors (sans collision) ────────────────────────────────────
export interface Prop { img: PixImage; flat?: boolean; light?: { tint: number; scale: number; alpha: number }; fx?: "drip" | "ember" | "spore" }
const P = (g: Grid, pal: Palette = PAL, outline = true): PixImage => rasterize(g, pal, { outline, shadow: outline ? 0.8 : 0 });
const VIOLET: Palette = { ...PAL, z: "#f4e6ff", H: "#c8a4ff", J: "#8a5ae0" };

const SKULL = P([".uuuu.", "uuuuuu", "ukuuku", "uuUUuu", ".uuuu.", ".UuUu."]);
const BONES = P(["u....u", ".u..u.", "..uU..", ".uU.u.", "u....u"]);
const GRATE = P(["mmmmmmmmmm", "mkmkmkmkmm", "mkmkmkmkmm", "mkmkmkmkmm", "mkmkmkmkmm", "mkmkmkmkmm", "mkmkmkmkmm", "mmmmmmmmmm"], PAL, false);
const SLIME = P(["..nnnn...", ".nNNNNnn.", "nNNoNNNNn", ".nNNNNNn.", "..nnnn..."], PAL, false);
const PIPE = P(["..mmmm..", ".mggggm.", "mgkkkkgm", "mgkkkkgm", "mgkkkkgm", ".mgNNgm.", "..mNNm..", "...NN..."], PAL, false);
const CRYSTAL: Grid = ["...z...", "..zHz..", "..HHJ..", ".zHHJ..", ".HHHJ.z", ".HHJJzH", "zHHJJHJ", "HHJJJHJ", "HJJJJJJ"];
const SHROOM = P([".ff....", "ffff.f.", ".u.ffff", ".u..u.."], PAL);
const STALAG = P(["..C..", "..C..", ".CCc.", ".Ccc.", ".Cccj", "CCccj", "Ccccj"]);
const VENT = P(["..A.....", ".AaA..A.", "..AZAAa.", "...AaA..", "....A..."], PAL, false);
const RUBBLE = P([".cC..", "cCCc.", "jccCc", ".jjcj"]);

/** Tire un décor pour une tuile de sol ordinaire (ou rien). `wall` : la tuile touche un mur. */
export function pickProp(biome: Biome, r: number, wall: boolean): Prop | null {
  if (biome === "crypt") {
    if (wall && r < 0.05) return { img: r < 0.025 ? SKULL : BONES };
    if (r > 0.988) return { img: BONES };
  } else if (biome === "sewers") {
    if (r < 0.028) return { img: GRATE, flat: true };
    if (wall && r < 0.09) return { img: SLIME, flat: true, light: { tint: 0x70e070, scale: 0.7, alpha: 0.3 }, fx: "spore" };
  } else if (biome === "cavern") {
    if (wall && r < 0.09) return { img: STALAG };
    if (wall && r < 0.15) return { img: P(CRYSTAL), light: { tint: 0x60e8ff, scale: 1.5, alpha: 0.6 } };
    if (wall && r < 0.19) return { img: P(CRYSTAL, VIOLET), light: { tint: 0xb080ff, scale: 1.5, alpha: 0.6 } };
    if (r > 0.965) return { img: SHROOM, light: { tint: 0x70ffa0, scale: 0.8, alpha: 0.4 }, fx: "spore" };
  } else {
    if (r < 0.035) return { img: VENT, flat: true, light: { tint: 0xff6020, scale: 0.9, alpha: 0.55 }, fx: "ember" };
    if (wall && r < 0.08) return { img: RUBBLE };
  }
  return null;
}
/** Bouche d'égout sur une face de mur (elle goutte). */
export const WALL_PIPE = PIPE;

// ── Fonds en parallaxe ─────────────────────────────────────────
/** Bruit de valeur périodique (se répète sans couture tous les `size` pixels). */
function tileNoise(seed: number, size: number, cells: number) {
  const R = rng(seed), lat = Float32Array.from({ length: cells * cells }, () => R());
  const cell = size / cells;
  return (x: number, y: number) => {
    const fx = x / cell, fy = y / cell, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const g = (ix: number, iy: number) => lat[((iy % cells + cells) % cells) * cells + ((ix % cells + cells) % cells)];
    return (g(x0, y0) * (1 - sx) + g(x0 + 1, y0) * sx) * (1 - sy) + (g(x0, y0 + 1) * (1 - sx) + g(x0 + 1, y0 + 1) * sx) * sy;
  };
}
function fbm(seed: number, size: number) {
  const a = tileNoise(seed, size, 4), b = tileNoise(seed + 1, size, 8), c = tileNoise(seed + 2, size, 16);
  return (x: number, y: number) => a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15;
}

export const PARALLAX_SIZE = 128;

/**
 * Trois textures qui se répètent : le fond lointain (aplats en paliers, veines
 * lumineuses), les masses rocheuses intermédiaires (silhouettes à liseré) et
 * la brume du premier plan.
 */
export function parallaxTextures(biome: Biome, seed: number): { far: PixImage; mid: PixImage; mist: PixImage } {
  const L = LOOKS[biome], N = PARALLAX_SIZE;
  const far = blank(N, N), mid = blank(N, N), mist = blank(N, N);
  const sf = setter(far), sm = setter(mid), ss = setter(mist);
  const n1 = fbm(seed + 11, N), n2 = fbm(seed + 37, N), n3 = fbm(seed + 71, N), n4 = fbm(seed + 97, N);
  const bands = L.far.bands.map(parseHex), vein = parseHex(L.far.vein), core = parseHex(L.far.veinCore);
  const fill = parseHex(L.mid.fill), top = parseHex(L.mid.top), rim = parseHex(L.mid.rim);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = n1(x, y), w = Math.abs(n2(x, y) - 0.5);
    sf(x, y, w < L.far.veinW / 3 ? core : w < L.far.veinW ? vein : bands[Math.max(0, Math.min(bands.length - 1, Math.floor((v - 0.25) * 2 * bands.length)))]);
    const m = n3(x, y);
    if (m > L.mid.cut) sm(x, y, m < L.mid.cut + 0.022 ? rim : m > L.mid.cut + 0.11 ? top : fill);
    const a = n4(x, y);
    if (a > 0.52) ss(x, y, [255, 255, 255], Math.min(255, Math.round((a - 0.52) * 4 * 255)));
  }
  const R = rng(seed + 5), speck = parseHex(L.far.speck);
  for (let i = 0; i < L.far.speckN; i++) sf(Math.floor(R() * N), Math.floor(R() * N), speck);
  return { far, mid, mist };
}

/** Couleurs des lumières d'un lieu pour le champ de lumière (torches, lave, fond rougeoyant des gouffres de la Fournaise). */
export const lightLook = (biome: Biome) => ({
  torch: LOOKS[biome].torch.tint,
  lava: biome === "furnace" ? 0xff7a30 : 0xff9040,
  chasm: biome === "furnace" ? 0xff5a20 : undefined,
});
