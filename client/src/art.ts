// ─────────────────────────────────────────────────────────────
//  Pixel art « Nuit de Velours » généré avec PixelLab (déc. 2026).
//  Les images sont dans public/art : planches de 8 orientations
//  (sud, sud-est, est, nord-est, nord, nord-ouest, ouest, sud-ouest)
//  et planches de tuiles. Chargées au démarrage ; tant qu'une image
//  manque, le jeu garde ses dessins faits en code.
// ─────────────────────────────────────────────────────────────
import type { Tex } from "./fps";

const DIRS: Record<string, string> = Object.fromEntries(
  ["warrior", "ranger", "mage", "priest", "grunt", "archer", "brute", "necro", "scout", "lich", "boss"].map((k) => [k, `art/${k}.png`]),
);
const TILES: Record<string, string> = Object.fromEntries(
  ["crypt", "sewers", "cavern", "furnace"].map((k) => [k, `art/${k}-tiles.png`]),
);

const dirSheets = new Map<string, Tex[]>();
const tileSheets = new Map<string, Tex[]>();

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((ok, ko) => {
    const im = new Image();
    im.onload = () => ok(im); im.onerror = ko; im.src = src;
  });
}

/** Découpe une planche en cellules carrées ; crop = recadrer toutes les cellules sur leur boîte commune (pieds alignés). */
function slice(im: HTMLImageElement, cell: number, crop: boolean): Tex[] {
  const c = document.createElement("canvas");
  c.width = im.width; c.height = im.height;
  const g = c.getContext("2d")!;
  g.drawImage(im, 0, 0);
  const n = Math.floor(im.width / cell) * Math.floor(im.height / cell);
  const cols = Math.floor(im.width / cell);
  let x0 = 0, y0 = 0, x1 = cell - 1, y1 = cell - 1;
  if (crop) {
    x0 = cell; y0 = cell; x1 = -1; y1 = -1;
    const d = g.getImageData(0, 0, im.width, im.height).data;
    for (let i = 0; i < n; i++) {
      const ox = (i % cols) * cell, oy = Math.floor(i / cols) * cell;
      for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++)
        if (d[((oy + y) * im.width + ox + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    if (x1 < x0) { x0 = 0; y0 = 0; x1 = cell - 1; y1 = cell - 1; }
  }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out: Tex[] = [];
  for (let i = 0; i < n; i++) {
    const ox = (i % cols) * cell, oy = Math.floor(i / cols) * cell;
    out.push({ w, h, px: new Uint32Array(g.getImageData(ox + x0, oy + y0, w, h).data.buffer.slice(0)) });
  }
  return out;
}

/** Lance le chargement (sans bloquer le jeu). */
export function preloadArt() {
  for (const [k, src] of Object.entries(DIRS)) loadImage(src).then((im) => dirSheets.set(k, slice(im, im.height, true))).catch(() => {});
  for (const [k, src] of Object.entries(TILES)) loadImage(src).then((im) => tileSheets.set(k, slice(im, 32, false))).catch(() => {});
}

/** Image vue sous un angle : rel = orientation du sujet moins la direction sujet → caméra (0 = de face). */
export function artDir(key: string, rel: number): Tex | null {
  const s = dirSheets.get(key);
  if (!s) return null;
  const i = ((Math.round(-rel / (Math.PI / 4)) % 8) + 8) % 8;
  return s[i] ?? null;
}

/** Tuiles d'un lieu (murs, sols, plafond), ou null si elles ne sont pas (encore) chargées. */
export function artTiles(biome: string): Tex[] | null { return tileSheets.get(biome) ?? null; }
