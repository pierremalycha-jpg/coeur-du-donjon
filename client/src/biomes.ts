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

export const LOOKS: Record<Biome, BiomeLook> = {
  crypt: {
    floor: ["#3a3437", "#463f44", "#302a2e", "#221d20"],
    face: ["#5a4a44", "#6e5c54", "#463832", "#2a201c", "#7c6a60"],
    top: ["#241e22", "#2e272c", "#1a1518", "#3a3238"], edge: "#4a4048",
    floorPattern: "slab", wallPattern: "brick",
    torch: { pal: PAL, tint: 0xffb060, rate: 0.09 },
    water: ["#1c2c48", "#14203a", "#35507a", "#7ab8f0"],
    grade: { tint: [1.02, 0.99, 1.03], sat: 1.05, contrast: 1.04, heat: 0 },
    far: { bands: ["#060509", "#08070d", "#0b0912", "#0e0c18", "#120f1f"], vein: "#1c1830", veinCore: "#2c2648", veinW: 0.012, speck: "#8a80c0", speckN: 26 },
    mid: { fill: "#0e0c12", top: "#17141d", rim: "#3a3446", cut: 0.6 }, mist: 0.1,
    motes: { tint: [0xb8b0c8, 0x8a8298], n: 26, vy: -5, glow: false },
    heroLight: 0xffc890,
  },
  sewers: {
    floor: ["#33403a", "#3f4d45", "#28332e", "#18201c"],
    face: ["#4a5648", "#5c6a58", "#384236", "#1e261e", "#6c7a66"],
    top: ["#1c241f", "#262f29", "#141a16", "#323c35"], edge: "#46544a",
    floorPattern: "brick", wallPattern: "brick",
    torch: { pal: { ...PAL, a: "#a8e060", A: "#5fa838", Z: "#f0ffc8" }, tint: 0xa8f070, rate: 0.06 },
    water: ["#1d3a34", "#142a26", "#3c6a5c", "#8fd0a8"],
    grade: { tint: [0.95, 1.05, 0.98], sat: 1.0, contrast: 1.05, heat: 0 },
    far: { bands: ["#040807", "#050c0a", "#07110d", "#091611", "#0b1b15"], vein: "#11281f", veinCore: "#1d4634", veinW: 0.012, speck: "#70c090", speckN: 14 },
    mid: { fill: "#0a100d", top: "#111a15", rim: "#2c4436", cut: 0.58 }, mist: 0.11,
    motes: { tint: [0x8fd08a, 0x5aa070], n: 30, vy: -9, glow: true },
    heroLight: 0xe8ffb0,
  },
  cavern: {
    floor: ["#3b3440", "#48404d", "#2e2833", "#1d1922"],
    face: ["#4c4354", "#5e5468", "#3a3342", "#201b26", "#70657a"],
    top: ["#211d27", "#2a2531", "#17141c", "#39333f"], edge: "#4d4458",
    floorPattern: "rock", wallPattern: "rock",
    torch: { pal: PAL, tint: 0xffb060, rate: 0.02 },
    water: ["#1c3048", "#14223a", "#35587a", "#8ad0f0"],
    grade: { tint: [0.97, 1.0, 1.08], sat: 1.12, contrast: 1.05, heat: 0 },
    far: { bands: ["#05050a", "#070810", "#090b17", "#0c0e1e", "#0f1226"], vein: "#17324c", veinCore: "#3c8aa8", veinW: 0.008, speck: "#c0a0ff", speckN: 34 },
    mid: { fill: "#0c0b12", top: "#15131d", rim: "#3d3552", cut: 0.57 }, mist: 0.08,
    motes: { tint: [0x7ff0e0, 0xc0a0ff], n: 22, vy: -3, glow: true },
    heroLight: 0xd0e8ff,
  },
  furnace: {
    floor: ["#3a2c2a", "#493634", "#2b2020", "#170f0e"],
    face: ["#4e3430", "#633f38", "#3a2623", "#1c100e", "#7a4c40"],
    top: ["#221614", "#2c1c19", "#170e0c", "#3a2620"], edge: "#5a3a30",
    floorPattern: "basalt", wallPattern: "block",
    torch: { pal: PAL, tint: 0xff9040, rate: 0.11 },
    water: ["#a8320c", "#6a1808", "#3a0c06", "#ffb040"],   // la lave reprend ces quatre tons
    grade: { tint: [1.07, 0.98, 0.93], sat: 1.1, contrast: 1.07, heat: 1.1 },
    far: { bands: ["#090302", "#0e0504", "#140605", "#1a0806", "#200a07"], vein: "#3c140a", veinCore: "#8a3c14", veinW: 0.011, speck: "#ff7a30", speckN: 16 },
    mid: { fill: "#0f0807", top: "#190d0b", rim: "#4a1c0e", cut: 0.55 }, mist: 0.07,
    motes: { tint: [0xff8a30, 0xffc060, 0xe04818], n: 40, vy: -34, glow: true },
    heroLight: 0xffb880,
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
    const hot = R() < 0.16, core = parseHex("#ff9a3c"), rim = parseHex("#a8320c");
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
