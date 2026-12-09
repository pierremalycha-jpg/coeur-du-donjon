// ─────────────────────────────────────────────────────────────
//  Pixel art « Nuit de Velours » généré avec PixelLab (déc. 2026).
//  Les images sont dans public/art :
//   - <clé>.png : 8 orientations sur une ligne
//     (sud, sud-est, est, nord-est, nord, nord-ouest, ouest, sud-ouest) ;
//   - <clé>-walk.png (facultatif) : la marche, une ligne par orientation
//     (même ordre), une colonne par image ;
//   - <lieu>-tiles.png : 16 tuiles de 32 px (murs, sols, plafonds).
//  Chargées au démarrage ; tant qu'une image manque, le jeu garde ses
//  dessins faits en code.
// ─────────────────────────────────────────────────────────────
import { bakeCanvas } from "./modelbake";
import type Phaser from "phaser";
import type { Tex } from "./fps";

const SPRITES = [
  "warrior", "ranger", "mage", "priest",
  "grunt", "archer", "brute", "necro", "scout", "lich", "boss", "spider", "spiderling", "mimic", "goblin",
];
const BIOMES = ["crypt", "sewers", "cavern", "furnace"];

interface Sheet {
  still: Tex[]; walk: Tex[][] | null;
  /** Attente (respiration), une ligne par orientation, ou null. */
  idle: Tex[][] | null;
  /** Attaque (une ligne par orientation), plus grande que l'image fixe : k = hauteur relative. */
  attack: Tex[][] | null; k: number;
  /** Chute mortelle (ligne 0 de face, ligne 1 de profil vers l'est) et coup encaissé (de face). */
  death: { rows: Tex[][]; k: number } | null;
  hurt: { row: Tex[]; k: number } | null;
  /** Coup encaissé de côté, vu de face : le corps part vers la droite de l'image (miroir pour la gauche). */
  hurtSide: { row: Tex[]; k: number; dx: number } | null;
  /** Coup de pied (héros, 8 orientations) et relevé après une chute (monstres, de face / de profil est). */
  kick: { rows: Tex[][]; k: number } | null;
  getup: { rows: Tex[][]; k: number } | null;
}
/** Personnages dont la chute de profil est ratée (couleurs) : on garde celle de face. */
const DEATH_FRONT_ONLY = new Set(["necro", "ranger"]);
const sheets = new Map<string, Sheet>();
const tileSheets = new Map<string, Tex[]>();

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, ko) => {
    const im = new Image();
    im.onload = () => ok(im); im.onerror = ko; im.src = src;
  });
}

function pixels(im: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = im.width; c.height = im.height;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  return g;
}

type Box = [number, number, number, number];
/** Boîte des pixels opaques, commune à toutes les cellules (les pieds restent alignés). */
function growBox(b: Box, g: CanvasRenderingContext2D, w: number, h: number, cell: number): Box {
  const d = g.getImageData(0, 0, w, h).data;
  const cols = Math.floor(w / cell), rows = Math.floor(h / cell);
  for (let i = 0; i < cols * rows; i++) {
    const ox = (i % cols) * cell, oy = Math.floor(i / cols) * cell;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++)
      if (d[((oy + y) * w + ox + x) * 4 + 3] > 0) { b[0] = Math.min(b[0], x); b[2] = Math.max(b[2], x); b[1] = Math.min(b[1], y); b[3] = Math.max(b[3], y); }
  }
  return b;
}

function cut(g: CanvasRenderingContext2D, ox: number, oy: number, [x0, y0, x1, y1]: Box): Tex {
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  return { w, h, px: new Uint32Array(g.getImageData(ox + x0, oy + y0, w, h).data.buffer.slice(0)) };
}

async function loadSprite(k: string) {
  const im = await loadImage(`art/${k}.png`);
  const walkIm = await loadImage(`art/${k}-walk.png`).catch(() => null);
  const cell = im.height, g = pixels(im);
  let box: Box = growBox([cell, cell, -1, -1], g, im.width, im.height, cell);
  let wg: CanvasRenderingContext2D | null = null;
  if (walkIm && walkIm.height === cell * 8) { wg = pixels(walkIm); box = growBox(box, wg, walkIm.width, walkIm.height, cell); }
  const idleIm = await loadImage(`art/${k}-idle.png`).catch(() => null);
  let ig: CanvasRenderingContext2D | null = null;
  if (idleIm && idleIm.height === cell * 8) { ig = pixels(idleIm); box = growBox(box, ig, idleIm.width, idleIm.height, cell); }
  if (box[2] < box[0]) box = [0, 0, cell - 1, cell - 1];
  const still = Array.from({ length: 8 }, (_, i) => cut(g, i * cell, 0, box));
  let walk: Tex[][] | null = null;
  if (wg && walkIm) {
    const n = Math.floor(walkIm.width / cell);
    walk = Array.from({ length: 8 }, (_, r) => Array.from({ length: n }, (_, f) => cut(wg!, f * cell, r * cell, box)));
  }
  let idle: Tex[][] | null = null;
  if (ig && idleIm) {
    const n = Math.floor(idleIm.width / cell);
    idle = Array.from({ length: 8 }, (_, r) => Array.from({ length: n }, (_, f) => cut(ig!, f * cell, r * cell, box)));
  }
  // attaque : toile plus grande (le geste déborde), personnage centré au même endroit ;
  // on garde les pieds alignés et le centre horizontal, la boîte grandit vers le haut et les côtés
  let attack: Tex[][] | null = null, ka = 1;
  const atkIm = await loadImage(`art/${k}-attack.png`).catch(() => null);
  if (atkIm && atkIm.height % 8 === 0 && atkIm.height / 8 >= cell) {
    const ca = atkIm.height / 8, off = (ca - cell) / 2, ag = pixels(atkIm);
    const A = growBox([ca, ca, -1, -1], ag, atkIm.width, atkIm.height, ca);
    const cx = (box[0] + box[2]) / 2 + off;
    const hw = Math.max(cx - A[0], A[2] - cx, (box[2] - box[0]) / 2);
    const ab: Box = [Math.max(0, Math.floor(cx - hw)), Math.max(0, Math.min(A[1], box[1] + off)), Math.min(ca - 1, Math.ceil(cx + hw)), box[3] + off];
    const n = Math.floor(atkIm.width / ca);
    attack = Array.from({ length: 8 }, (_, r) => Array.from({ length: n }, (_, f) => cut(ag, f * ca, r * ca, ab)));
    ka = (ab[3] - ab[1] + 1) / (box[3] - box[1] + 1);
  }
  // chute et coup encaissé : même cellule, boîte élargie (le corps couché déborde) ; pieds alignés
  const extra = async (name: string, rows: number) => {
    const xi = await loadImage(`art/${k}-${name}.png`).catch(() => null);
    if (!xi || xi.height !== cell * rows) return null;
    const xg = pixels(xi);
    const B = growBox([...box] as Box, xg, xi.width, xi.height, cell);
    const xb: Box = [B[0], B[1], B[2], box[3]];
    const n = Math.floor(xi.width / cell);
    return { rows: Array.from({ length: rows }, (_, r) => Array.from({ length: n }, (_, f) => cut(xg, f * cell, r * cell, xb))), k: (xb[3] - xb[1] + 1) / (box[3] - box[1] + 1) };
  };
  // coup encaissé de côté (PixelLab, toile plus grande que la cellule, personnage centré) : boîte élargie,
  // pieds alignés ; dx = décalage horizontal (en part de la largeur) pour garder le corps au même endroit
  let hurtSide: Sheet["hurtSide"] = null;
  const hsIm = await loadImage(`art/${k}-hurtside.png`).catch(() => null);
  if (hsIm && hsIm.height >= cell) {
    const ca = hsIm.height, off = (ca - cell) / 2, hg = pixels(hsIm);
    const A = growBox([ca, ca, -1, -1], hg, hsIm.width, hsIm.height, ca);
    const hb: Box = [A[0], Math.min(A[1], box[1] + off), A[2], box[3] + off];
    const n = Math.floor(hsIm.width / ca);
    const cx0 = (box[0] + box[2]) / 2 + off, w = hb[2] - hb[0] + 1;
    hurtSide = { row: Array.from({ length: n }, (_, f) => cut(hg, f * ca, 0, hb)), k: (hb[3] - hb[1] + 1) / (box[3] - box[1] + 1), dx: ((hb[0] + hb[2]) / 2 - cx0) / w };
  }
  const death = await extra("death", 2);
  const h = await extra("hurt", 1);
  const kick = await extra("kick", 8);
  const getup = await extra("getup", 2);
  sheets.set(k, { still, walk, idle, attack, k: ka, death, hurt: h ? { row: h.rows[0], k: h.k } : null, hurtSide, kick, getup });
}

/** Lance le chargement (sans bloquer le jeu). */
export function preloadArt() {
  preloadFpArt();
  preloadObjArt();
  for (const k of SPRITES) loadSprite(k).catch(() => {});
  for (const b of BIOMES) loadImage(`art/${b}-tiles.png`).then((im) => {
    const g = pixels(im), out: Tex[] = [];
    for (let i = 0; i < 16; i++) out.push(cut(g, (i % 8) * 32, Math.floor(i / 8) * 32, [0, 0, 31, 31]));
    tileSheets.set(b, out);
  }).catch(() => {});
  for (const b of BIOMES) for (const kind of ["walls", "chasm", "liquid"]) loadImage(`art/${b}-${kind}.png`).then((im) => wangSheets.set(`${b}-${kind}`, loadWang(pixels(im), kind === "liquid" ? LIQUID_ORDER : null))).catch(() => {});
}

// ── Jeux de tuiles « Wang » (PixelLab, raccords par les coins) ─────────
//  <lieu>-walls.png : sol (bas) → mur (haut) ; <lieu>-chasm.png : vide (bas) → sol (haut).
//  <lieu>-liquid.png : eau/lave (« haut » dans la clé) → sol, avec berge (ordre fixe LIQUID_ORDER).
//  16 tuiles de 32 px (4 × 4). Chaque coin est classé « haut »/« bas » par sa luminosité
//  (le mur et le vide sont bien plus sombres que le sol), d'où une clé « NW NE SW SE ».
const wangSheets = new Map<string, Map<string, Tex>>();
// Ordre fixe des jeux « pro » (U = terrain du bas, ici le liquide) : l'eau des égouts est trop
// proche du sol en couleur pour être classée à la luminosité.
const LIQUID_ORDER = ["LLUL", "LULU", "ULUU", "LLUU", "ULLU", "LUUU", "UUUU", "UUUL", "LULL", "UULL", "UULU", "ULUL", "LLLL", "LLLU", "LUUL", "ULLL"];
function loadWang(g: CanvasRenderingContext2D, order: string[] | null = null): Map<string, Tex> {
  const lum = (x0: number, y0: number) => {
    const d = g.getImageData(x0, y0, 5, 5).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / 75;
  };
  const tiles: { t: Tex; c: number[] }[] = [];
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) {
    const ox = (i % 4) * 32, oy = Math.floor(i / 4) * 32;
    const c = [lum(ox + 1, oy + 1), lum(ox + 26, oy + 1), lum(ox + 1, oy + 26), lum(ox + 26, oy + 26)];
    c.forEach((v) => { lo = Math.min(lo, v); hi = Math.max(hi, v); });
    tiles.push({ t: cut(g, ox, oy, [0, 0, 31, 31]), c });
  }
  const mid = (lo + hi) / 2, out = new Map<string, Tex>();
  tiles.forEach(({ t, c }, i) => out.set(order ? order[i] : c.map((v) => (v < mid ? "U" : "L")).join(""), t));
  return out;
}
// Sols des salles clés (special-tiles.png, 16 tuiles de 32 px sur 8 colonnes)
const SPECIAL: Record<string, number[]> = {
  heart: [0, 1, 2, 2, 2, 0], lever: [3, 4, 5, 5, 5, 5], fountain: [6, 7, 8, 8, 6, 8],
  altar: [9, 10, 11, 11, 11, 9], entrance: [12, 13, 14, 14, 14, 12], treasure: [15, 5, 5, 15, 5, 5],
};
const specialTiles: Tex[] = [];
loadImage("art/special-tiles.png").then((im) => {
  const g = pixels(im);
  for (let i = 0; i < 16; i++) specialTiles.push(cut(g, (i % 8) * 32, Math.floor(i / 8) * 32, [0, 0, 31, 31]));
}).catch(() => {});
/** Tuiles de sol d'une salle clé (tirage pondéré), ou null. */
export function artSpecial(style: string): Tex[] | null {
  const ix = SPECIAL[style];
  return ix && specialTiles.length ? ix.map((i) => specialTiles[i]) : null;
}
/** Tuile Wang du lieu pour des coins donnés (« U » = haut : mur ou sol au-dessus du vide), ou null. */
export function artWang(biome: string, kind: "walls" | "chasm" | "liquid") { return wangSheets.get(`${biome}-${kind}`) ?? null; }

/**
 * Image vue sous un angle : rel = orientation du sujet moins la direction sujet → caméra (0 = de face).
 * walk = temps de marche en secondes (négatif ou absent = immobile).
 */
/** Image d'attente à l'instant présent (≈ 5 images/s), décalée par sujet (seed) pour ne pas respirer en chœur. */
/** Image de marche : un cycle dure ~0,67 s quel que soit le nombre d'images (6 d'origine, 16 depuis le 09/12). */
function walkFrame(walk: number, n: number) { return Math.floor(walk * 1.5 * n) % n; }
function idleFrame(n: number, seed: number) { return Math.floor(performance.now() / 200 + seed * 7.3) % n; }
export function artDir(key: string, rel: number, walk = -1, seed = 0): Tex | null {
  const s = sheets.get(key);
  if (!s) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  if (walk >= 0 && s.walk) { const row = s.walk[i]; return row[walkFrame(walk, row.length)] ?? s.still[i]; }
  if (s.idle) { const row = s.idle[i]; return row[idleFrame(row.length, seed)] ?? s.still[i]; }
  return s.still[i] ?? null;
}

/**
 * Image d'attaque (prog = 0 → 1 pendant le geste), ou null s'il n'y en a pas.
 * k = hauteur de l'image rapportée à l'image fixe (pour garder la même échelle).
 */
export function artAttack(key: string, rel: number, prog: number): { tex: Tex; k: number; i: number; f: number } | null {
  const s = sheets.get(key);
  if (!s?.attack) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  const row = s.attack[i];
  const f = Math.min(row.length - 1, Math.max(0, Math.floor(prog * row.length)));
  return { tex: row[f], k: s.k, i, f };
}

/**
 * Chute mortelle (prog = 0 → 1, la dernière image reste) : de face, ou de profil (flip = vers l'ouest).
 * k = hauteur de l'image rapportée à l'image fixe.
 */
export function artDeath(key: string, rel: number, prog: number): { tex: Tex; k: number; flip: boolean } | null {
  const s = sheets.get(key);
  if (!s?.death) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  const side = !DEATH_FRONT_ONLY.has(key) && (i === 2 || i === 6);
  const row = s.death.rows[side ? 1 : 0];
  const f = Math.min(row.length - 1, Math.max(0, Math.floor(prog * row.length)));
  return { tex: row[f], k: s.death.k, flip: side && i === 6 };
}
/** Coup encaissé (prog = 0 → 1), seulement vu de face ou de trois quarts face. */
export function artHurt(key: string, rel: number, prog: number): { tex: Tex; k: number } | null {
  const s = sheets.get(key);
  if (!s?.hurt) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  if (i !== 0 && i !== 1 && i !== 7) return null;
  const row = s.hurt.row;
  return { tex: row[Math.min(row.length - 1, Math.max(0, Math.floor(prog * row.length)))], k: s.hurt.k };
}
/** Coup encaissé de côté (prog = 0 → 1), vu de face ou de trois quarts face ; dx : décalage du centre (part de la largeur). */
export function artHurtSide(key: string, rel: number, prog: number): { tex: Tex; k: number; dx: number } | null {
  const s = sheets.get(key);
  if (!s?.hurtSide) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  if (i !== 0 && i !== 1 && i !== 7) return null;
  const row = s.hurtSide.row;
  return { tex: row[Math.min(row.length - 1, Math.max(0, Math.floor(prog * row.length)))], k: s.hurtSide.k, dx: s.hurtSide.dx };
}
/** Coup de pied d'un héros (prog = 0 → 1), dans ses 8 orientations. */
export function artKick(key: string, rel: number, prog: number): { tex: Tex; k: number } | null {
  const s = sheets.get(key);
  if (!s?.kick) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  const row = s.kick.rows[i];
  return { tex: row[Math.min(row.length - 1, Math.max(0, Math.floor(prog * row.length)))], k: s.kick.k };
}
/** Durée du coup de pied affiché (s). */
export const KICK_ANIM_T = 0.42;
/** Durée du relevé (s) à la fin d'une chute par coup de pied. */
export const GETUP_T = 0.45;
/**
 * Monstre renversé par un coup de pied : chute (images de mort, sans la dernière), reste couché,
 * puis se relève (images de relevé PixelLab, sinon la chute à l'envers).
 * full = durée totale à terre, down = temps restant.
 */
export function artDown(key: string, rel: number, full: number, down: number): { tex: Tex; k: number; flip: boolean } | null {
  const s = sheets.get(key);
  if (!s?.death) return null;
  const fallP = Math.min(1, (full - down) / 0.3);
  if (s.getup && down < GETUP_T) {
    const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
    const side = i === 2 || i === 6;
    const row = s.getup.rows[side ? 1 : 0];
    const p = 1 - down / GETUP_T;
    return { tex: row[Math.min(row.length - 1, Math.max(0, Math.floor(p * row.length)))], k: s.getup.k, flip: side && i === 6 };
  }
  const riseP = s.getup ? 1 : Math.min(1, down / 0.35);
  return artDeath(key, rel, 0.82 * Math.min(fallP, riseP));
}
/** Texture Phaser d'une image de chute, de coup encaissé, de coup de pied ou de relevé (vue du Maître). */
export function artExtraKey(scene: Phaser.Scene, key: string, kind: "death" | "hurt" | "kick" | "down", rel: number, prog: number, down = 0): { name: string; k: number; flip: boolean } | null {
  const a = kind === "death" ? artDeath(key, rel, prog) : kind === "hurt" ? artHurt(key, rel, prog) : kind === "kick" ? artKick(key, rel, prog) : artDown(key, rel, prog, down);
  if (!a) return null;
  const id = `art:${key}:${kind}:${keyOfTex(a.tex)}`;
  if (!scene.textures.exists(id)) scene.textures.addCanvas(id, texCanvas(a.tex));
  return { name: id, k: a.k, flip: (a as any).flip ?? false };
}
const texIds = new WeakMap<Tex, number>(); let texSeq = 0;
function keyOfTex(t: Tex) { let n = texIds.get(t); if (n === undefined) { n = texSeq++; texIds.set(t, n); } return n; }

/** Tuiles d'un lieu (murs, sols, plafond), ou null si elles ne sont pas (encore) chargées. */
export function artTiles(biome: string): Tex[] | null { return tileSheets.get(biome) ?? null; }

/**
 * Même image, sous forme de texture Phaser (vue du Maître, vue de dessus) :
 * la clé est créée à la demande. Renvoie null tant que l'image n'est pas chargée.
 */
export function artTexKey(scene: Phaser.Scene, key: string, rel: number, walk = -1, atk = -1, seed = 0): string | null {
  const s = sheets.get(key);
  if (!s) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  if (atk >= 0 && s.attack) {
    const a = artAttack(key, rel, atk)!;
    const name = `art:${key}:${i}:a${a.f}`;
    if (!scene.textures.exists(name)) scene.textures.addCanvas(name, texCanvas(a.tex));
    return name;
  }
  const row = walk >= 0 && s.walk ? s.walk[i] : null;
  const f = row ? walkFrame(walk, row.length) : -1;
  const irow = !row && s.idle ? s.idle[i] : null;
  const fi = irow ? idleFrame(irow.length, seed) : -1;
  const name = irow ? `art:${key}:${i}:i${fi}` : `art:${key}:${i}:${f}`;
  if (!scene.textures.exists(name)) {
    const t = row ? row[f] : irow ? irow[fi] : s.still[i];
    scene.textures.addCanvas(name, texCanvas(t));
  }
  return name;
}

// ── Armes en vue FPS (images fp-<classe>.png et fp-<classe>-off.png) ──
const fpImages = new Map<string, HTMLCanvasElement>();
const fpAnims = new Map<string, HTMLCanvasElement[]>();
/** Image f (0-8) de l'animation de combat de la classe, ou null si elle n'est pas chargée. */
export function artFpFrame(cls: string, f: number): HTMLCanvasElement | null {
  const a = fpAnims.get(cls);
  return a ? a[Math.max(0, Math.min(a.length - 1, Math.round(f)))] : null;
}
export function preloadFpArt() {
  for (const c of ["warrior", "ranger", "mage", "priest"]) for (const n of [`fp-${c}`, `fp-${c}-off`])
    loadImage(`art/${n}.png`).then((im) => fpImages.set(n, fadeCutEdges(im))).catch(() => {});
  // 09/12 : animations de combat PixelLab, bandes de 9 images (0 = l'image de base)
  for (const c of ["warrior", "ranger", "mage", "priest"])
    loadImage(`art/fp-${c}-anim.png`).then((im) => {
      const w = Math.round(im.width / 9), out: HTMLCanvasElement[] = [];
      for (let i = 0; i < 9; i++) {
        const cv = document.createElement("canvas"); cv.width = w; cv.height = im.height;
        cv.getContext("2d")!.drawImage(im, i * w, 0, w, im.height, 0, 0, w, im.height);
        out.push(fadeCutEdges(cv as unknown as HTMLImageElement));
      }
      fpAnims.set(c, out);
    }).catch(() => {});
  // botte du coup de pied (08/12)
  loadImage("art/fp-kick.png").then((im) => fpImages.set("fp-kick", fadeCutEdges(im))).catch(() => {});
}
/**
 * Les bras sont coupés net au bord de l'image : sur chaque bord que le dessin touche,
 * on l'assombrit puis on le dissout en trame (pixel art, pas de flou) sur ~22 % de la taille.
 */
function fadeCutEdges(im: HTMLImageElement): HTMLCanvasElement {
  const g = pixels(im), W = im.width, H = im.height, img = g.getImageData(0, 0, W, H), d = img.data;
  const touches = (pts: [number, number][]) => pts.filter(([x, y]) => d[(y * W + x) * 4 + 3] > 0).length > 3;
  const edges = {
    l: touches(Array.from({ length: H }, (_, y) => [0, y])), r: touches(Array.from({ length: H }, (_, y) => [W - 1, y])),
    t: touches(Array.from({ length: W }, (_, x) => [x, 0])), b: touches(Array.from({ length: W }, (_, x) => [x, H - 1])),
  };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const fw = Math.max(6, Math.round(W * 0.22)), fh = Math.max(6, Math.round(H * 0.22));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let k = 1;
    if (edges.l) k = Math.min(k, x / fw);
    if (edges.r) k = Math.min(k, (W - 1 - x) / fw);
    if (edges.t) k = Math.min(k, y / fh);
    if (edges.b) k = Math.min(k, (H - 1 - y) / fh);
    if (k >= 1) continue;
    const o = (y * W + x) * 4, dark = 0.3 + 0.7 * k;
    d[o] *= dark; d[o + 1] *= dark; d[o + 2] *= dark;
    if (k * 2 * 16 <= BAYER[(y & 3) * 4 + (x & 3)]) d[o + 3] = 0;
  }
  g.putImageData(img, 0, 0);
  return g.canvas;
}
/** Arme au premier plan (main droite) ou objet de la main gauche (« off »), ou null. */
export function artFp(cls: string, off = false): HTMLCanvasElement | null {
  return fpImages.get(off ? `fp-${cls}-off` : `fp-${cls}`) ?? null;
}
/** Main (pivot) et pointe de chaque arme, en fraction de l'image. */
export const FP_ART: Record<string, { pivot: [number, number]; tip: [number, number] }> = {
  warrior: { pivot: [0.8, 0.86], tip: [0.12, 0.04] },
  ranger: { pivot: [0.7, 0.82], tip: [0.05, 0.43] },
  mage: { pivot: [0.66, 0.84], tip: [0.18, 0.08] },
  priest: { pivot: [0.74, 0.86], tip: [0.25, 0.15] },
};

function texCanvas(t: Tex) {
  const c = document.createElement("canvas");
  c.width = t.w; c.height = t.h;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(t.px.buffer.slice(0) as ArrayBuffer), t.w, t.h), 0, 0);
  return c;
}
/** Hauteur relative de l'image d'attaque d'un personnage (1 s'il n'en a pas). */
export function artAttackK(key: string) { return sheets.get(key)?.k ?? 1; }

// ── Objets de la carte (coffres, tonneaux, fontaine, cœur…) ───────────
//  art/obj/<clé>.png remplace la texture Phaser de même clé. L'image
//  PixelLab est plus fine que l'ancien dessin : elle garde sa pleine
//  définition, mais s'affiche à la taille de l'ancienne texture (cadre
//  « logique »), pour que les échelles du jeu restent justes.
//  OBJ_ART : clé → hauteur affichée relative à l'ancienne texture.
export const OBJ_ART: Record<string, number> = {
  chest: 1.25, crate: 1.2, barrel: 1.2, potion: 1.25, heart: 1.25,
  fountain: 1.25, fountain_dry: 1.25, altar: 1.3, altar_used: 1.3,
  torch: 1.6, gold: 1.3, lever_base: 1, spikes_idle: 1, spikes_on: 1,
  pit_closed: 1, pit_open: 1, flames_grate: 1, gate: 1,
};
const objImages = new Map<string, HTMLImageElement>();
export function preloadObjArt() {
  for (const k of Object.keys(OBJ_ART)) loadImage(`art/obj/${k}.png`).then((im) => objImages.set(k, im)).catch(() => {});
  for (const k of ["heart-anim", "torch-anim", "lever-anim", "lair", "pillar"]) loadImage(`art/obj/${k}.png`).then((im) => objImages.set(k, im)).catch(() => {});
}
export function objArt(k: string) { return objImages.get(k) ?? null; }
/** Objets PixelLab sans ancien dessin : hauteur affichée (px du monde) — urne et chandelier cassables, flèches vues de face. */
const EXTRA_ART: Record<string, number> = { well: 64, urn: 24, candle: 40, arrow_back: 12, arrow_head: 12 };
for (const k of Object.keys(EXTRA_ART)) loadImage(`art/obj/${k}.png`).then((im) => objImages.set(k, im)).catch(() => {});

/**
 * Objets rendus depuis leur modèle 3D FPS : hauteur affichée dans la vue du Maître (px du monde).
 * Même ordre de taille que chez les héros : caisse < tonneau < coffre (37 × 35), l'urne reste petite.
 */
const BAKED_H = { crate: 31, barrel: 33, urn: 26 } as const;
const baked = new Map<string, HTMLCanvasElement | null>();

/** Remplace une texture Phaser par une image fine affichée à la taille logique lw × lh. */
export function hiResTex(scene: Phaser.Scene, key: string, src: HTMLImageElement | HTMLCanvasElement, lw: number, lh: number) {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  c.getContext("2d")!.drawImage(src, 0, 0);
  const t = scene.textures.addCanvas(key, c)!;
  t.setFilter(1 /* NEAREST */);
  const fr: any = t.get();
  // UV : toute l'image ; quad : taille logique
  fr.cutWidth = fr.width = lw;
  fr.cutHeight = fr.height = lh;
  fr.halfWidth = lw / 2; fr.halfHeight = lh / 2;
  fr.centerX = Math.floor(lw / 2); fr.centerY = Math.floor(lh / 2);
  fr.data.sourceSize.w = fr.data.cut.w = lw;
  fr.data.sourceSize.h = fr.data.cut.h = lh;
  fr.customData.hi = { w: src.width, h: src.height };
}

// ── Décors signature des lieux (PixelLab) ──────────────────────────────
//  h : hauteur affichée (px du monde) ; wall : seulement contre un mur ; p : probabilité par case ;
//  flat : posé au sol (cuit dans la carte), sinon debout (image à part, visible aussi en FPS).
export interface Deco { key: string; h: number; p: number; wall?: boolean; flat?: boolean; light?: { tint: number; scale: number; alpha: number }; fx?: "drip" | "ember" | "spore" }
export const DECOS: Record<string, Deco[]> = {
  crypt: [
    { key: "deco-sarcophage", h: 30, p: 0.012, wall: true },
    { key: "deco-candelabre", h: 46, p: 0.01, wall: true, light: { tint: 0xffd0a0, scale: 1.4, alpha: 0.55 } },
    { key: "deco-ossements", h: 20, p: 0.015, flat: true },
  ],
  sewers: [
    { key: "deco-grille", h: 24, p: 0.012, flat: true },
    { key: "deco-tuyau", h: 24, p: 0.025, wall: true, flat: true, light: { tint: 0x70e070, scale: 0.8, alpha: 0.35 }, fx: "spore" },
  ],
  cavern: [
    { key: "deco-cristaux", h: 38, p: 0.03, wall: true, light: { tint: 0x60e8ff, scale: 1.5, alpha: 0.6 } },
    { key: "deco-stalagmite", h: 36, p: 0.03, wall: true },
    { key: "deco-champignons", h: 22, p: 0.012, light: { tint: 0xff9ad8, scale: 0.9, alpha: 0.45 }, fx: "spore" },
  ],
  furnace: [
    { key: "deco-brasero", h: 40, p: 0.015, wall: true, light: { tint: 0xff8040, scale: 1.6, alpha: 0.7 }, fx: "ember" },
    { key: "deco-enclume", h: 22, p: 0.012, wall: true },
    { key: "deco-wagonnet", h: 24, p: 0.012, wall: true, light: { tint: 0xff5020, scale: 0.8, alpha: 0.45 } },
  ],
};
for (const list of Object.values(DECOS)) for (const d of list) loadImage(`art/obj/${d.key}.png`).then((im) => objImages.set(d.key, im)).catch(() => {});

/** Textures créées plus tard par la scène (taille de l'ancien dessin). */
const LAZY: Record<string, { width: number; height: number }> = { lever_base: { width: 32, height: 32 }, gate: { width: 32, height: 32 } };

/** Après makeTextures : les objets PixelLab chargés remplacent les dessins en code. */
export function applyObjArt(scene: Phaser.Scene) {
  for (const [k, kh] of Object.entries(OBJ_ART)) {
    const im = objImages.get(k);
    if (!im) continue;
    const old = scene.textures.exists(k) ? scene.textures.get(k).get() : LAZY[k];
    if (!old) continue;
    const lh = Math.round(old.height * kh), lw = Math.round(lh * im.width / im.height);
    hiResTex(scene, k, im, lw, lh);
  }
  // animations en bandes (images côte à côte, carrées par la hauteur de la bande) : <clé>_a<n>
  for (const [k, n, base] of [["heart", 3, "heart"], ["torch", 7, "torch"], ["lever", 7, "lever_base"]] as const) {
    const im = objImages.get(`${k}-anim`);
    if (!im || !scene.textures.exists(base)) continue;
    const ref = scene.textures.get(base).get(), fw = im.width / n;
    const lh = ref.height, lw = Math.round(lh * fw / im.height);
    for (let i = 0; i < n; i++) {
      const c = document.createElement("canvas");
      c.width = fw; c.height = im.height;
      c.getContext("2d")!.drawImage(im, i * fw, 0, fw, im.height, 0, 0, fw, im.height);
      hiResTex(scene, `${k}_a${i}`, c, lw, lh);
    }
  }
  for (const [k, h] of Object.entries(EXTRA_ART)) {
    const im = objImages.get(k);
    if (im) hiResTex(scene, k, im, Math.round(h * im.width / im.height), h);
  }
  // caisses, tonneaux, urnes : les mêmes volumes 3D que chez les héros, vus de trois quarts (modelbake.ts)
  for (const [k, h] of Object.entries(BAKED_H) as [keyof typeof BAKED_H, number][]) {
    let b = baked.get(k);
    if (b === undefined) { b = bakeCanvas(k)?.canvas ?? null; baked.set(k, b); }
    if (b) hiResTex(scene, k, b, Math.round(h * b.width / b.height), h);
  }
  // décors debout : une texture par décor, à sa hauteur affichée
  for (const list of Object.values(DECOS)) for (const d of list) {
    const im = objImages.get(d.key);
    if (im) hiResTex(scene, d.key, im, Math.round(d.h * im.width / im.height), d.h);
  }
  // repaires : même antre pour toutes les espèces, teinté par la scène ; l'image « _1 » (clignement) est assombrie
  const lair = objImages.get("lair");
  if (lair) for (const key of scene.textures.getTextureKeys()) {
    if (!/^lair_[a-z]+(_1)?$/.test(key)) continue;
    const old = scene.textures.get(key).get();
    const lh = Math.round(old.height * 1.15), lw = Math.round(lh * lair.width / lair.height);
    let src: HTMLImageElement | HTMLCanvasElement = lair;
    if (key.endsWith("_1")) {
      const c = document.createElement("canvas"); c.width = lair.width; c.height = lair.height;
      const g = c.getContext("2d")!; g.drawImage(lair, 0, 0);
      g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(10,4,16,.45)"; g.fillRect(0, 0, c.width, c.height);
      src = c;
    }
    hiResTex(scene, key, src, lw, lh);
  }
}
/** Image de l'animation d'un objet (cœur, torche) à l'instant t (s), ou null. */
export function objAnimKey(scene: Phaser.Scene, k: "heart" | "torch" | "lever", t: number, seq: number[]) {
  const i = seq[Math.floor(t) % seq.length];
  const key = `${k}_a${i}`;
  return scene.textures.exists(key) ? key : null;
}
/** Petit nombre stable tiré d'un identifiant (décalage de l'animation d'attente). */
export function seedOf(id: string) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0; return (h >>> 0) % 97; }

// ── Portraits animés pour les menus (salon) ───────────────────
const portraitIms = new Map<string, HTMLImageElement>();
function portraitIm(src: string) {
  let im = portraitIms.get(src);
  if (!im) { im = new Image(); im.src = src; portraitIms.set(src, im); }
  return im;
}
const portraits = new Set<{ cv: HTMLCanvasElement; key: string; walk: () => boolean; seed: number; vis?: boolean; visAt?: number }>();
let portraitRaf = 0;
function drawPortraits(now: number) {
  portraitRaf = requestAnimationFrame(drawPortraits);
  for (const p of portraits) {
    if (!p.cv.isConnected) { if (!document.body.contains(p.cv)) continue; }
    // caché : on ne dessine pas (la question force une mise en page : on ne la repose que 3 fois par seconde)
    if (p.visAt === undefined || now - p.visAt > 300) { p.visAt = now; p.vis = !!p.cv.offsetParent; }
    if (!p.vis) continue;
    const walking = p.walk();
    const im = portraitIm(`/art/${p.key}-${walking ? "walk" : "idle"}.png`);
    const still = portraitIm(`/art/${p.key}.png`);
    const g = p.cv.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, p.cv.width, p.cv.height);
    let src = im, cell = im.naturalHeight / 8, n = cell ? Math.floor(im.naturalWidth / cell) : 0;
    if (!im.complete || !n) { src = still; cell = still.naturalHeight; n = 1; }
    if (!src.complete || !cell) continue;
    const f = n > 1 ? Math.floor(now / (walking ? 660 / n : 220) + p.seed) % n : 0;
    // ligne 0 = de face ; le personnage remplit la vignette, pieds en bas
    const k = Math.min(p.cv.width / cell, p.cv.height / cell);
    const dw = cell * k, dh = cell * k;
    g.drawImage(src, f * cell, 0, cell, cell, (p.cv.width - dw) / 2, p.cv.height - dh, dw, dh);
  }
}
/** Vignette animée d'un personnage (attente, ou marche si walk() est vrai), pour les menus. */
export function artPortrait(key: string, size: number, walk: () => boolean = () => false): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  cv.className = "portrait";
  portraits.add({ cv, key, walk, seed: Math.floor(Math.random() * 8) });
  if (!portraitRaf) portraitRaf = requestAnimationFrame(drawPortraits);
  return cv;
}
