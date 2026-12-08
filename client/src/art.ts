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
import type Phaser from "phaser";
import type { Tex } from "./fps";

const SPRITES = [
  "warrior", "ranger", "mage", "priest",
  "grunt", "archer", "brute", "necro", "scout", "lich", "boss", "spider", "spiderling", "mimic",
];
const BIOMES = ["crypt", "sewers", "cavern", "furnace"];

interface Sheet {
  still: Tex[]; walk: Tex[][] | null;
  /** Attaque (une ligne par orientation), plus grande que l'image fixe : k = hauteur relative. */
  attack: Tex[][] | null; k: number;
}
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
  if (box[2] < box[0]) box = [0, 0, cell - 1, cell - 1];
  const still = Array.from({ length: 8 }, (_, i) => cut(g, i * cell, 0, box));
  let walk: Tex[][] | null = null;
  if (wg && walkIm) {
    const n = Math.floor(walkIm.width / cell);
    walk = Array.from({ length: 8 }, (_, r) => Array.from({ length: n }, (_, f) => cut(wg!, f * cell, r * cell, box)));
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
  sheets.set(k, { still, walk, attack, k: ka });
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
}

/**
 * Image vue sous un angle : rel = orientation du sujet moins la direction sujet → caméra (0 = de face).
 * walk = temps de marche en secondes (négatif ou absent = immobile).
 */
export function artDir(key: string, rel: number, walk = -1): Tex | null {
  const s = sheets.get(key);
  if (!s) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  if (walk >= 0 && s.walk) { const row = s.walk[i]; return row[Math.floor(walk * 9) % row.length] ?? s.still[i]; }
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

/** Tuiles d'un lieu (murs, sols, plafond), ou null si elles ne sont pas (encore) chargées. */
export function artTiles(biome: string): Tex[] | null { return tileSheets.get(biome) ?? null; }

/**
 * Même image, sous forme de texture Phaser (vue du Maître, vue de dessus) :
 * la clé est créée à la demande. Renvoie null tant que l'image n'est pas chargée.
 */
export function artTexKey(scene: Phaser.Scene, key: string, rel: number, walk = -1, atk = -1): string | null {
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
  const f = row ? Math.floor(walk * 9) % row.length : -1;
  const name = `art:${key}:${i}:${f}`;
  if (!scene.textures.exists(name)) {
    const t = row ? row[f] : s.still[i];
    scene.textures.addCanvas(name, texCanvas(t));
  }
  return name;
}

// ── Armes en vue FPS (images fp-<classe>.png et fp-<classe>-off.png) ──
const fpImages = new Map<string, HTMLImageElement>();
export function preloadFpArt() {
  for (const c of ["warrior", "ranger", "mage", "priest"]) for (const n of [`fp-${c}`, `fp-${c}-off`])
    loadImage(`art/${n}.png`).then((im) => fpImages.set(n, im)).catch(() => {});
}
/** Arme au premier plan (main droite) ou objet de la main gauche (« off »), ou null. */
export function artFp(cls: string, off = false): HTMLImageElement | null {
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
