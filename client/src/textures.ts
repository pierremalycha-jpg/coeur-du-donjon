// ─────────────────────────────────────────────────────────────
//  Textures du jeu : sprites pixel art (voir pixelart.ts) agrandis
//  ×2 sans lissage, plus quelques effets lumineux dessinés par code
//  (feu, étincelles, halo de vision).
// ─────────────────────────────────────────────────────────────
import { DECOS, artSpecial, artTiles, artWang, objArt } from "./art";
import type { Tex } from "./fps";
import Phaser from "phaser";
import { CHAMP_IDS, CHAMP_INFO, CLASS_IDS, GAME, HERO_COLORS, TILE, type Biome, type ChampKind, type HeroClass } from "../../shared/constants";
import { CHASM, FLOOR, Grid, LAVA, WATER, mulberry32, nearChasm, tileInRect, type Rect } from "../../shared/dungeon";
import { LOOKS, PARALLAX_SIZE, WALL_PIPE, biomeFloor, biomeTorch, biomeWallFace, biomeWallTop, parallaxTextures, pickProp, terrainFrames, terrainTile } from "./biomes";
import {
  HEART_PAL, HERO_DIRS, ITEMS, LAIR_GLOW, MON, PAL, TORCH, floorTile, lairGrid, rasterize, type HeroDir,
  type FloorStyle, type PixImage,
} from "./pixelart";
import { heroHD } from "./hdheroes";
import { monHD } from "./hdmonsters";
import { heldWeaponHD } from "./weapons";

type Ctx = CanvasRenderingContext2D;

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, draw: (c: Ctx) => void) {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const t = scene.textures.createCanvas(key, w, h)!;
  draw(t.getContext());
  t.refresh();
  return t;
}

function circle(c: Ctx, x: number, y: number, r: number, fill: string, stroke?: string, lw = 2) {
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill; c.fill();
  if (stroke) { c.lineWidth = lw; c.strokeStyle = stroke; c.stroke(); }
}

/** Image pixel art → petit canvas à l'échelle 1. */
function toCanvas(img: PixImage): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = img.w; cv.height = img.h;
  cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  return cv;
}

/** Dessine une image pixel art agrandie sans lissage. */
function blit(c: Ctx, img: PixImage | HTMLCanvasElement, x: number, y: number, k: number) {
  const cv = img instanceof HTMLCanvasElement ? img : toCanvas(img);
  c.imageSmoothingEnabled = false;
  c.drawImage(cv, x, y, cv.width * k, cv.height * k);
}

/** Texture Phaser à partir d'une image pixel art (×2, filtrage « plus proche voisin »). */
function pixTex(scene: Phaser.Scene, key: string, img: PixImage, k = 2) {
  canvasTex(scene, key, img.w * k, img.h * k, (c) => blit(c, img, 0, 0, k));
  scene.textures.get(key).setFilter(Phaser.Textures.FilterMode.NEAREST);
}

export const HERO_FRAMES = 3;
/** Clé de texture d'un héros : base (classe + couleur), orientation, image de marche. */
export const heroTexKey = (base: string, dir: HeroDir, f: number) => `${base}${dir === "down" ? "" : `_${dir}`}${f ? `_${f}` : ""}`;
export const MON_FRAMES = 2;

export function makeTextures(scene: Phaser.Scene) {
  // Héros : une texture par classe, couleur d'équipe et image de marche
  // (dessin détaillé à l'échelle 1 : même taille de texture que l'ancienne grille ×2, deux fois plus de détail)
  CLASS_IDS.forEach((cls) => HERO_COLORS.forEach((col, i) => {
    // une texture par orientation (face, dos, profil) et image de marche
    for (const d of HERO_DIRS) for (let f = 0; f < HERO_FRAMES; f++) {
      pixTex(scene, heroTexKey(`hero_${cls}_${i}`, d, f), heroHD(cls, f, d, col), 1);
    }
  }));
  // Monstres (2 images d'animation chacun), version détaillée quand elle existe
  for (const k of Object.keys(MON)) MON[k].forEach((g, f) => {
    const hd = monHD(k, f);
    pixTex(scene, `mon_${k}${f ? `_${f}` : ""}`, hd ?? rasterize(g, PAL, { shadow: 0.8 }), hd ? 1 : 2);
  });
  // L'Ombre (11/12) : repli tant que son pixel art n'est pas chargé, l'ogre noyé d'ombre violette
  for (let f = 0; f < MON_FRAMES; f++) {
    const src = monHD("brute", f);   // taille d'un ogre : l'Ombre est grande, voûtée
    if (!src) continue;
    const d = new Uint8ClampedArray(src.data);
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] + d[i + 1] + d[i + 2]) / 3; d[i] = 20 + l * 0.18; d[i + 1] = 12 + l * 0.1; d[i + 2] = 30 + l * 0.25; }
    pixTex(scene, `mon_shade${f ? `_${f}` : ""}`, { w: src.w, h: src.h, data: d }, 1);
  }
  // Champions (mini-boss du Maître) : le monstre d'origine, recoloré et couronné
  for (const k of CHAMP_IDS) for (let f = 0; f < MON_FRAMES; f++) {
    const img = champImage(k, f);
    if (img) pixTex(scene, `mon_${k}${f ? `_${f}` : ""}`, img, 1);
  }
  // Repaires du Maître : une texture par espèce produite (2 images : les yeux clignent)
  for (const [k, [hi, lo]] of Object.entries(LAIR_GLOW)) for (let f = 0; f < 2; f++) {
    pixTex(scene, `lair_${k}${f ? "_1" : ""}`, rasterize(lairGrid(f), { ...PAL, "@": hi, "%": lo }, { shadow: 0.95 }));
  }
  // Objets, pièges, armes, projectiles
  const flat = new Set(["spikes_idle", "spikes_on", "pit_closed", "pit_open", "flames_grate"]);
  for (const k of Object.keys(ITEMS)) {
    // armes tenues en main : version détaillée
    const hd = k.startsWith("w_") ? heldWeaponHD(k.slice(2)) : null;
    if (hd) { pixTex(scene, k, hd, 1); continue; }
    pixTex(scene, k, rasterize(ITEMS[k], k === "heart" ? HEART_PAL : PAL, { outline: !flat.has(k), shadow: k === "chest" ? 0.9 : 0 }));
  }
  pixTex(scene, "torch", rasterize(TORCH));
  for (const k of ["fountain", "fountain_dry", "altar", "altar_used"]) pixTex(scene, k, rasterize(ITEMS[k], PAL, { shadow: 0.95 }));

  // Toile d'araignée (zone qui ralentit) : rayons + spirale
  canvasTex(scene, "web", 112, 112, (c) => {
    c.strokeStyle = "rgba(238,244,255,.75)"; c.lineWidth = 1.5;
    const N = 10;
    for (let i = 0; i < N; i++) {
      const a = i / N * Math.PI * 2 + (i % 2) * 0.12;
      c.beginPath(); c.moveTo(56, 56); c.lineTo(56 + Math.cos(a) * 54, 56 + Math.sin(a) * 54); c.stroke();
    }
    c.lineWidth = 1;
    for (let r = 9; r < 54; r += 7) {
      c.beginPath();
      for (let i = 0; i <= N; i++) {
        const a = i / N * Math.PI * 2 + (i % 2) * 0.12, rr = r * (0.92 + 0.08 * ((i * 7) % 3));
        const x = 56 + Math.cos(a) * rr, y = 56 + Math.sin(a) * rr;
        if (i) c.lineTo(x, y); else c.moveTo(x, y);
      }
      c.stroke();
    }
  });

  // Effets lumineux (dégradés : restent dessinés par code)
  canvasTex(scene, "fire", 20, 20, (c) => {
    const g = c.createRadialGradient(10, 10, 1, 10, 10, 10);
    g.addColorStop(0, "#fff6c0"); g.addColorStop(0.35, "#ffb030"); g.addColorStop(0.75, "rgba(230,60,10,.8)"); g.addColorStop(1, "rgba(200,30,0,0)");
    c.fillStyle = g; c.fillRect(0, 0, 20, 20);
  });
  canvasTex(scene, "flame", 18, 24, (c) => {
    const g = c.createRadialGradient(9, 15, 1, 9, 13, 11);
    g.addColorStop(0, "#fff7c0"); g.addColorStop(0.3, "#ffc040"); g.addColorStop(0.7, "rgba(240,80,20,.8)"); g.addColorStop(1, "rgba(200,30,0,0)");
    c.fillStyle = g;
    c.beginPath(); c.moveTo(9, 0); c.quadraticCurveTo(18, 14, 9, 24); c.quadraticCurveTo(0, 14, 9, 0); c.fill();
  });
  canvasTex(scene, "glow", 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(255,190,90,.55)"); g.addColorStop(1, "rgba(255,120,30,0)");
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  // halo blanc à teinter (lumières colorées : cristaux, lave, héros) et halo en paliers (rendu cel shading)
  canvasTex(scene, "glow_w", 64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,.6)"); g.addColorStop(0.4, "rgba(255,255,255,.22)"); g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  });
  // particules en petits carrés : cohérent avec le pixel art
  canvasTex(scene, "spark", 6, 6, (c) => { c.fillStyle = "#ffffff"; c.fillRect(1, 1, 4, 4); });
  canvasTex(scene, "chunk", 6, 6, (c) => { c.fillStyle = "#ffffff"; c.fillRect(0, 0, 6, 6); });
  canvasTex(scene, "splat", 40, 40, (c) => {
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7, d = i === 0 ? 0 : 6 + (i % 3) * 4;
      circle(c, 20 + Math.cos(a) * d, 20 + Math.sin(a) * d, i === 0 ? 10 : 3 + (i % 2) * 2, "rgba(255,255,255,0.9)");
    }
  });

  // Pinceau de lumière (brouillard de guerre des héros)
  const R = GAME.heroVision;
  canvasTex(scene, "light", R * 2, R * 2, (c) => {
    const g = c.createRadialGradient(R, R, R * 0.45, R, R, R);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g; c.fillRect(0, 0, R * 2, R * 2);
  });
}

/** Icône de classe pour le salon (canvas DOM). */
export function classIcon(cls: HeroClass, color: number): HTMLCanvasElement {
  const img = heroHD(cls, 0, "down", color);
  const cv = document.createElement("canvas");
  cv.width = img.w * 2; cv.height = img.h * 2;
  blit(cv.getContext("2d")!, img, 0, 0, 2);
  cv.style.imageRendering = "pixelated";
  return cv;
}

/** Icônes de la palette du MJ (canvas DOM). */
export function paletteIcon(kind: string): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = 48; cv.height = 48;
  const c = cv.getContext("2d")!;
  cv.style.imageRendering = "pixelated";
  const pix = (img: PixImage) => {
    const k = Math.max(1, Math.floor(46 / Math.max(img.w, img.h)));
    blit(c, img, Math.floor((48 - img.w * k) / 2), Math.floor((48 - img.h * k) / 2), k);
  };
  if (kind.startsWith("lair_")) {
    // repaire : le tertre en fond, le monstre produit devant
    const k = kind.slice(5), g = LAIR_GLOW[k];
    if (g) blit(c, rasterize(lairGrid(0), { ...PAL, "@": g[0], "%": g[1] }), -2, 6, 2);
    if (MON[k]) { const m = monHD(k, 0); if (m) { c.imageSmoothingEnabled = false; c.drawImage(toCanvas(m), 20, 12, m.w * 0.8, m.h * 0.8); } else blit(c, rasterize(MON[k][0], PAL), 22, 14, 1.6); }
    return cv;
  }
  if (CHAMP_IDS.includes(kind as ChampKind)) {
    const m = champImage(kind as ChampKind, 0);
    if (m) {
      const k = Math.min(1.2, 46 / Math.max(m.w, m.h));
      c.imageSmoothingEnabled = false;
      c.drawImage(toCanvas(m), Math.floor((48 - m.w * k) / 2), Math.floor((48 - m.h * k) / 2), m.w * k, m.h * k);
    }
    return cv;
  }
  if (MON[kind]) {
    // version détaillée, réduite pour tenir dans l'icône si besoin
    const m = monHD(kind, 0);
    if (!m) return pix(rasterize(MON[kind][0], PAL)), cv;
    const k = Math.min(1, 46 / Math.max(m.w, m.h));
    c.imageSmoothingEnabled = k < 1;
    c.drawImage(toCanvas(m), Math.floor((48 - m.w * k) / 2), Math.floor((48 - m.h * k) / 2), m.w * k, m.h * k);
    return cv;
  }
  if (kind === "spikes") return pix(rasterize(ITEMS.spikes_on, PAL, { outline: false })), cv;
  if (kind === "pit") return pix(rasterize(ITEMS.pit_open, PAL, { outline: false })), cv;
  if (kind === "dark") {
    circle(c, 24, 24, 17, "#1a1430", "#6a5cff", 2);
    c.fillStyle = "#0a0812"; c.beginPath(); c.arc(30, 20, 14, 0, Math.PI * 2); c.fill();
    circle(c, 15, 30, 2, "#c9c0ff"); circle(c, 21, 14, 1.5, "#c9c0ff");
  } else if (kind === "curse") {
    circle(c, 24, 22, 15, "#3a1450", "#c070ff", 2);
    circle(c, 18, 20, 4, "#f0d0ff"); circle(c, 30, 20, 4, "#f0d0ff");
    c.fillStyle = "#f0d0ff"; c.fillRect(19, 31, 10, 6);
    c.fillStyle = "#3a1450"; c.fillRect(22, 31, 1.5, 6); c.fillRect(25, 31, 1.5, 6);
  } else if (kind === "freeze") {
    // flocon de givre
    circle(c, 24, 24, 17, "#12304a", "#9fdcff", 2);
    c.strokeStyle = "#e8f8ff"; c.lineWidth = 3; c.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3;
      c.beginPath(); c.moveTo(24 - Math.cos(a) * 12, 24 - Math.sin(a) * 12); c.lineTo(24 + Math.cos(a) * 12, 24 + Math.sin(a) * 12); c.stroke();
    }
    circle(c, 24, 24, 3, "#ffffff");
  } else if (kind === "gust") {
    // tourbillon de vent
    c.strokeStyle = "#e0e8f0"; c.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      c.lineWidth = 3 - i * 0.6;
      c.beginPath(); c.arc(24, 24, 7 + i * 6, i * 2.1, i * 2.1 + 3.6); c.stroke();
    }
    c.fillStyle = "#bfc8d0"; c.fillRect(6, 38, 6, 3); c.fillRect(36, 9, 6, 3);
  } else if (kind === "annex") {
    // bannière plantée : la salle annexée
    c.fillStyle = "#4a3828"; c.fillRect(13, 6, 3, 38);
    c.fillStyle = "#8a1830"; c.beginPath(); c.moveTo(16, 8); c.lineTo(40, 8); c.lineTo(40, 30); c.lineTo(28, 24); c.lineTo(16, 30); c.fill();
    c.strokeStyle = "#e0b050"; c.lineWidth = 2; c.strokeRect(19, 11, 18, 12);
    circle(c, 28, 17, 3, "#e0b050");
  } else if (kind === "herse") {
    // herse : barreaux et pointes
    c.fillStyle = "#3a3a44"; c.fillRect(6, 6, 36, 4);
    for (let i = 0; i < 5; i++) {
      const x = 8 + i * 8;
      c.fillStyle = "#8a8a98"; c.fillRect(x, 8, 3, 30);
      c.fillStyle = "#c8c8d8"; c.beginPath(); c.moveTo(x - 1, 38); c.lineTo(x + 4, 38); c.lineTo(x + 1.5, 44); c.fill();
    }
    c.fillStyle = "#6a6a78"; c.fillRect(6, 18, 36, 3); c.fillRect(6, 28, 36, 3);
  } else if (kind === "sabotage") {
    // levier forcé : socle, manette tordue, éclats rouges
    c.fillStyle = "#3a3440"; c.fillRect(12, 34, 24, 8);
    c.fillStyle = "#5a5260"; c.fillRect(14, 32, 20, 3);
    c.strokeStyle = "#b8b0c0"; c.lineWidth = 3; c.lineCap = "round";
    c.beginPath(); c.moveTo(24, 33); c.lineTo(20, 22); c.lineTo(30, 12); c.stroke();
    circle(c, 30, 11, 4, "#ff4030");
    c.strokeStyle = "#ff6040"; c.lineWidth = 2;
    for (const [x, y, dx, dy] of [[8, 14, 5, 3], [38, 24, -5, 2], [10, 26, 5, -1]]) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx, y + dy); c.stroke(); }
  } else if (kind === "raise") {
    // main squelettique qui sort de terre
    c.fillStyle = "#3a2c20"; c.fillRect(4, 36, 40, 8);
    c.fillStyle = "#e8e0c8";
    c.fillRect(21, 18, 7, 20);
    for (let i = 0; i < 4; i++) c.fillRect(17 + i * 4, 6 + (i === 0 || i === 3 ? 6 : 0), 2.5, 14);
    circle(c, 24, 40, 2, "#7cff9a");
    circle(c, 34, 30, 1.5, "#7cff9a"); circle(c, 12, 28, 1.5, "#7cff9a");
  } else if (kind === "warcry") {
    // cor de guerre et ondes
    c.strokeStyle = "#ff8040"; c.lineWidth = 2;
    for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(32, 22, 6 + i * 5, -0.9, 0.9); c.stroke(); }
    c.fillStyle = "#c09040"; c.beginPath(); c.moveTo(6, 30); c.quadraticCurveTo(16, 14, 30, 16); c.lineTo(30, 28); c.quadraticCurveTo(18, 28, 10, 36); c.fill();
    c.fillStyle = "#806020"; c.fillRect(28, 15, 3, 14);
  } else if (kind === "rocks") {
    const r = rasterize(ITEMS.rock, PAL);
    blit(c, r, 2, 18, 2); blit(c, r, 22, 22, 2); blit(c, r, 12, 4, 2);
  } else if (kind === "flames") {
    blit(c, rasterize(ITEMS.flames_grate.slice(0, 12).map((r) => r.slice(0, 21) + "."), PAL, { outline: false }), 0, 20, 2);
    for (let i = 0; i < 3; i++) {
      const x = 11 + i * 13;
      const g = c.createLinearGradient(x, 6, x, 32);
      g.addColorStop(0, "#fff2a0"); g.addColorStop(0.5, "#ff9a30"); g.addColorStop(1, "#c03010");
      c.fillStyle = g; c.beginPath(); c.moveTo(x, 6); c.quadraticCurveTo(x + 8, 22, x, 32); c.quadraticCurveTo(x - 8, 22, x, 6); c.fill();
    }
  }
  return cv;
}

/** Tuiles pré-rendues (quelques variantes de chaque sorte). */
function tileSet(biome: Biome) {
  const floors: Record<FloorStyle, HTMLCanvasElement[]> = { stone: [], entrance: [], heart: [], treasure: [], altar: [], fountain: [], library: [], forge: [], prison: [] };
  (Object.keys(floors) as FloorStyle[]).forEach((st) => {
    for (let i = 0; i < 8; i++) floors[st].push(toCanvas(st === "stone" ? biomeFloor(biome, i + 1) : floorTile(st, i + 1)));
  });
  const four = (f: (i: number) => PixImage) => Array.from({ length: 4 }, (_, i) => toCanvas(f(i + 1)));
  return {
    floors, faces: four((i) => biomeWallFace(biome, i)), tops: four((i) => biomeWallTop(biome, i)),
    water: four((i) => terrainTile(biome, false, i)), lava: four((i) => terrainTile(biome, true, i)),
    torch: toCanvas(biomeTorch(biome)),
  };
}

/** Ce que la carte demande à la scène en plus de son image : lumières, émetteurs, tuiles animées. */
export interface MapDecor {
  lights: { x: number; y: number; tint: number; scale: number; alpha: number; flicker: boolean }[];
  emitters: { x: number; y: number; kind: "drip" | "ember" | "spore" }[];
  terrain: { x: number; y: number; lava: boolean; dry?: number }[];
  /** Torches animées (PixelLab) posées sur les faces de mur : position du pied. */
  torches: { x: number; y: number }[];
  /** Décors debout (PixelLab) : clé de texture et position du pied. */
  props: { key: string; x: number; y: number }[];
}

/** Tuiles PixelLab (voir art.ts) : sols et faces de mur utilisés dans la vue du Maître. */
const ART_FLOORS = [6, 6, 6, 7, 11, 11, 10];
const ART_WALLS = [0, 0, 0, 1, 3, 5, 15];
const texCanvasCache = new WeakMap<Tex, HTMLCanvasElement>();
function texCv(t: Tex) {
  let cv = texCanvasCache.get(t);
  if (!cv) {
    cv = document.createElement("canvas"); cv.width = t.w; cv.height = t.h;
    cv.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(t.px.buffer.slice(0) as ArrayBuffer), t.w, t.h), 0, 0);
    texCanvasCache.set(t, cv);
  }
  return cv;
}
function drawTex(c: CanvasRenderingContext2D, t: Tex, x: number, y: number) {
  c.drawImage(texCv(t), x, y, TILE, TILE);
}
/** Hauteur ajoutée aux faces de mur (rendu 2.5D : les murs montent au-dessus de leur case). */
const WALL_RISE = 16;

/**
 * Dessine la carte complète du donjon dans une texture unique (tuiles
 * 16×16 agrandies ×2). Le vide reste transparent : on voit au travers les
 * fonds en parallaxe. Renvoie les lumières, émetteurs et tuiles animées.
 */
export function makeMapTexture(scene: Phaser.Scene, g: Grid, seed: number, entrance: Rect | null, heartTile: { tx: number; ty: number },
  special: { style: FloorStyle; rect: Rect }[] = [], biome: Biome = "crypt", blocked = new Set<number>()): MapDecor {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const W = g.w * TILE, H = g.h * TILE;
  const ts = tileSet(biome), L = LOOKS[biome];
  const art = artTiles(biome);
  const out: MapDecor = { lights: [], emitters: [], terrain: [], torches: [], props: [] };
  const animTorch = scene.textures.exists("torch_a0");
  const pillars: { x: number; y: number }[] = [];
  const torches: { x: number; y: number }[] = [];
  /** Mur dessiné : il touche le sol (les murs enfouis ne sont pas dessinés). */
  const nearWall = (tx: number, ty: number) => {
    if (g.isFloor(tx, ty)) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g.isFloor(tx + dx, ty + dy)) return true;
    return false;
  };
  const styleOf = (tx: number, ty: number): FloorStyle => {
    if (entrance && tileInRect(tx, ty, entrance)) return "entrance";
    const sp = special.find((r) => tileInRect(tx, ty, r.rect));
    return sp ? sp.style : Math.hypot(tx - heartTile.tx, ty - heartTile.ty) < 7.5 ? "heart" : "stone";
  };
  canvasTex(scene, "map", W, H, (c) => {
    c.imageSmoothingEnabled = false;
    const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const rim = L.water[2], crust = "#3a0c06";
    // Murs « Wang » (PixelLab) : sol et dessus des murs posés en grille décalée d'une demi-case,
    // chaque tuile prenant ses 4 coins dans les 4 cases qu'elle chevauche : raccords nets partout
    const wang = artWang(biome, "walls");
    const solidW = (ax: number, ay: number) => !g.isFloor(ax, ay) && g.tileAt(ax, ay) !== CHASM;
    const shown = (ax: number, ay: number) => g.isFloor(ax, ay) || g.tileAt(ax, ay) === CHASM || nearWall(ax, ay);
    if (wang) for (let ty = 0; ty <= g.h; ty++)
      for (let tx = 0; tx <= g.w; tx++) {
        const cs: [number, number][] = [[tx - 1, ty - 1], [tx, ty - 1], [tx - 1, ty], [tx, ty]];
        if (!cs.some(([a, b]) => shown(a, b))) continue;
        const t = wang.get(cs.map(([a, b]) => (solidW(a, b) ? "U" : "L")).join(""));
        if (t) drawTex(c, t, tx * TILE - TILE / 2, ty * TILE - TILE / 2);
      }
    // Gouffres « Wang » : falaise nette qui plonge dans le vide (le sol reste celui des murs Wang)
    const chasmW = artWang(biome, "chasm");
    if (chasmW) for (let ty = 0; ty <= g.h; ty++)
      for (let tx = 0; tx <= g.w; tx++) {
        const cs: [number, number][] = [[tx - 1, ty - 1], [tx, ty - 1], [tx - 1, ty], [tx, ty]];
        if (!cs.some(([a, b]) => g.tileAt(a, b) === CHASM)) continue;
        const t = chasmW.get(cs.map(([a, b]) => (g.tileAt(a, b) === CHASM ? "U" : "L")).join(""));
        if (t) drawTex(c, t, tx * TILE - TILE / 2, ty * TILE - TILE / 2);
      }
    // Eau et lave « Wang » : vraie berge (bordure de pierre, rive de basalte) entre le sol et le liquide
    const liqW = artWang(biome, "liquid");
    const liq = (ax: number, ay: number) => { const t = g.tileAt(ax, ay); return t === WATER || t === LAVA; };
    if (liqW) for (let ty = 0; ty <= g.h; ty++)
      for (let tx = 0; tx <= g.w; tx++) {
        const cs: [number, number][] = [[tx - 1, ty - 1], [tx, ty - 1], [tx - 1, ty], [tx, ty]];
        if (!cs.some(([a, b]) => liq(a, b)) || cs.some(([a, b]) => solidW(a, b) || g.tileAt(a, b) === CHASM)) continue;
        const t = liqW.get(cs.map(([a, b]) => (liq(a, b) ? "U" : "L")).join(""));
        if (t) drawTex(c, t, tx * TILE - TILE / 2, ty * TILE - TILE / 2);
      }
    for (let ty = 0; ty < g.h; ty++)
      for (let tx = 0; tx < g.w; tx++) {
        const x = tx * TILE, y = ty * TILE;
        if (liqW && liq(tx, ty)) {
          // reflets animés seulement sur le liquide : on rogne les côtés qui touchent la berge (bits h, b, g, d)
          const dry = (liq(tx, ty - 1) ? 0 : 1) | (liq(tx, ty + 1) ? 0 : 2) | (liq(tx - 1, ty) ? 0 : 4) | (liq(tx + 1, ty) ? 0 : 8);
          out.terrain.push({ x, y, lava: g.tileAt(tx, ty) === LAVA, dry });
          continue;
        }
        if (g.tileAt(tx, ty) === CHASM && chasmW) {
          if (biome === "furnace" && rnd() < 0.15) out.emitters.push({ x: x + TILE / 2, y: y + TILE / 2, kind: "ember" });
          continue;
        }
        if (g.tileAt(tx, ty) === CHASM) {
          // gouffre : un puits sombre (rougeoyant en Fournaise) ; sous un bord, la paroi plonge et s'efface
          // fond violacé (rougeoyant en Fournaise) : distinct du noir de la roche et des îlots
          const gr = c.createLinearGradient(x, y, x, y + TILE);
          gr.addColorStop(0, biome === "furnace" ? "#3a0c06" : "#241638"); gr.addColorStop(1, biome === "furnace" ? "#5a1608" : "#140c22");
          c.fillStyle = gr;
          c.fillRect(x, y, TILE, TILE);
          // quelques éclats de pierre tout au fond : on lit un puits, pas le vide hors de la carte
          c.fillStyle = biome === "furnace" ? "rgba(255,120,40,.35)" : "rgba(150,140,180,.18)";
          for (let k = 0; k < 3; k++) c.fillRect(x + 3 + Math.floor(rnd() * 25), y + 10 + Math.floor(rnd() * 19), 2, 2);
          if (g.isFloor(tx, ty - 1)) {
            const face = pick(ts.faces);
            [0.8, 0.5, 0.25, 0.1].forEach((a, i) => {
              c.globalAlpha = a; c.drawImage(face, 0, i * 4, 16, 4, x, y + i * 8, TILE, 8);
              c.globalAlpha = 1; c.fillStyle = `rgba(4,3,6,${0.5 * a + 0.15})`; c.fillRect(x, y + i * 8, TILE, 8);
            });
          }
          if (biome === "furnace") {
            c.fillStyle = "rgba(255,90,20,.18)"; c.fillRect(x + 4, y + 14, TILE - 8, TILE - 16);
            if (rnd() < 0.15) out.emitters.push({ x: x + TILE / 2, y: y + TILE / 2, kind: "ember" });
          }
          continue;
        }
        if (g.isFloor(tx, ty)) {
          const t = g.tileAt(tx, ty);
          if (t === WATER || t === LAVA) {
            c.drawImage(pick(t === LAVA ? ts.lava : ts.water), x, y, TILE, TILE);
            // rive : liseré là où le terrain touche le sol sec
            c.fillStyle = t === LAVA ? crust : rim;
            const dry = (ax: number, ay: number) => g.tileAt(ax, ay) === FLOOR;
            if (dry(tx, ty - 1)) c.fillRect(x, y, TILE, 4);
            if (dry(tx, ty + 1)) c.fillRect(x, y + TILE - 2, TILE, 2);
            if (dry(tx - 1, ty)) c.fillRect(x, y, 2, TILE);
            if (dry(tx + 1, ty)) c.fillRect(x + TILE - 2, y, 2, TILE);
            out.terrain.push({ x, y, lava: t === LAVA });
          } else {
            const st = styleOf(tx, ty);
            // sol ordinaire : tuiles « Nuit de Velours » de PixelLab quand elles sont chargées
            const sp = st === "stone" ? null : artSpecial(st);
            if (wang && st === "stone") { /* déjà posé par la grille Wang */ }
            else if (sp) drawTex(c, pick(sp), x, y);
            else if (art && st === "stone") drawTex(c, art[pick(ART_FLOORS)], x, y);
            else c.drawImage(pick(ts.floors[st]), x, y, TILE, TILE);
          }
          // ombre portée des murs (en haut et sur les côtés)
          const solid = (ax: number, ay: number) => !g.isFloor(ax, ay) && g.tileAt(ax, ay) !== CHASM;
          c.fillStyle = "rgba(0,0,0,.38)";
          if (solid(tx, ty - 1)) {
            // ombre portée plus longue (murs plus hauts en 2.5D)
            const sh = c.createLinearGradient(0, y, 0, y + 14);
            sh.addColorStop(0, "rgba(0,0,0,.5)"); sh.addColorStop(1, "rgba(0,0,0,0)");
            c.fillStyle = sh; c.fillRect(x, y, TILE, 14);
            c.fillStyle = "rgba(0,0,0,.38)";
          }
          if (solid(tx - 1, ty)) c.fillRect(x, y, 4, TILE);
          if (solid(tx + 1, ty)) c.fillRect(x + TILE - 4, y, 4, TILE);
          // bord d'un gouffre : arête claire, le sol s'arrête net
          const pit = (ax: number, ay: number) => !chasmW && g.tileAt(ax, ay) === CHASM;
          c.fillStyle = biome === "furnace" ? "rgba(255,150,70,.75)" : "rgba(232,218,184,.6)";
          if (pit(tx, ty - 1)) c.fillRect(x, y, TILE, 3);
          if (pit(tx, ty + 1)) c.fillRect(x, y + TILE - 4, TILE, 4);
          if (pit(tx - 1, ty)) c.fillRect(x, y, 3, TILE);
          if (pit(tx + 1, ty)) c.fillRect(x + TILE - 3, y, 3, TILE);
        } else if (nearWall(tx, ty)) {
          if (g.isFloor(tx, ty + 1)) {
            if (art) {
              const ft = art[pick(ART_WALLS)];
              drawTex(c, ft, x, y);
              // 2.5D : la face monte d'une demi-case sur le dessus du mur (s'il y a un mur derrière), arête éclairée
              if (!g.isFloor(tx, ty - 1)) {
                c.drawImage(texCv(ft), 0, 0, 32, WALL_RISE, x, y - WALL_RISE, TILE, WALL_RISE);
                c.fillStyle = "rgba(0,0,0,.35)"; c.fillRect(x, y - WALL_RISE, TILE, 3);
                c.fillStyle = L.edge; c.fillRect(x, y - WALL_RISE - 2, TILE, 2);
              }
              // pied du mur dans l'ombre
              const ao = c.createLinearGradient(0, y + TILE - 8, 0, y + TILE);
              ao.addColorStop(0, "rgba(0,0,0,0)"); ao.addColorStop(1, "rgba(0,0,0,.45)");
              c.fillStyle = ao; c.fillRect(x, y + TILE - 8, TILE, 8);
              // colonne isolée (colonnades) : un pilier PixelLab sera dressé par-dessus
              if (objArt("pillar") && g.isFloor(tx - 1, ty) && g.isFloor(tx + 1, ty)) pillars.push({ x, y });
            } else c.drawImage(pick(ts.faces), x, y, TILE, TILE);
            const r = rnd();
            // torche de temps en temps sur les faces de mur ; dans les égouts, des bouches qui gouttent
            if (r < L.torch.rate && !torches.some((t) => Math.abs(t.x - x) < TILE * 4 && Math.abs(t.y - y) < TILE * 2)) {
              if (animTorch) out.torches.push({ x: x + TILE / 2, y: y + 22 });
              else c.drawImage(ts.torch, x + 9, y + 6, ts.torch.width * 2, ts.torch.height * 2);
              torches.push({ x, y });
              out.lights.push({ x: x + TILE / 2, y: y + 12, tint: L.torch.tint, scale: 1.6, alpha: 1, flicker: true });
            } else if (biome === "sewers" && r > 0.9) {
              blit(c, WALL_PIPE, x + 6, y + 8, 2);
              out.emitters.push({ x: x + TILE / 2, y: y + TILE - 2, kind: "drip" });
            }
          } else if (!wang) {
            c.drawImage(pick(ts.tops), x, y, TILE, TILE);
            // liseré clair sur les arêtes qui bordent le sol
            c.fillStyle = L.edge;
            if (g.isFloor(tx, ty - 1)) c.fillRect(x, y, TILE, 2);
            if (g.isFloor(tx - 1, ty)) c.fillRect(x, y, 2, TILE);
            if (g.isFloor(tx + 1, ty)) c.fillRect(x + TILE - 2, y, 2, TILE);
          }
        } else if (nearWall(tx, ty - 1)) {
          // bord du vide : le flanc du mur plonge dans l'abîme et s'efface
          const face = pick(ts.faces);
          [0.85, 0.6, 0.36, 0.16].forEach((a, i) => {
            c.globalAlpha = a; c.drawImage(face, 0, i * 4, 16, 4, x, y + i * 8, TILE, 8);
            c.globalAlpha = 1; c.fillStyle = `rgba(4,3,6,${0.45 * a + 0.1})`; c.fillRect(x, y + i * 8, TILE, 8);
          });
        }
      }
    // Décors : seulement sur le sol ordinaire, jamais sous un coffre
    for (let ty = 0; ty < g.h; ty++)
      for (let tx = 0; tx < g.w; tx++) {
        if (g.tileAt(tx, ty) !== FLOOR || blocked.has(ty * g.w + tx) || styleOf(tx, ty) !== "stone") continue;
        if (nearChasm(g, tx, ty)) continue;   // pas de bric-à-brac au bord d'un gouffre
        const x = tx * TILE, y = ty * TILE;
        const up = !g.isFloor(tx, ty - 1), left = !g.isFloor(tx - 1, ty), right = !g.isFloor(tx + 1, ty);
        const r = rnd();
        // décors signature PixelLab du lieu (quand ils sont chargés) à la place des petits dessins
        const decos = DECOS[biome]?.filter((d) => objArt(d.key)) ?? [];
        if (decos.length) {
          const wallSide = up || left || right || !g.isFloor(tx, ty + 1);
          let acc = 0, pickD = null as (typeof decos)[number] | null;
          for (const d of decos) { if (d.wall && !wallSide) continue; acc += d.p; if (r < acc) { pickD = d; break; } }
          if (biome === "crypt" && !pickD && up && (left || right) && r > 0.85) {
            // quelques toiles d'araignée dans les angles (moins qu'avant : le sol reste lisible)
            c.strokeStyle = "rgba(230,236,250,.22)"; c.lineWidth = 1;
            const ox = left ? x : x + TILE, sgn = left ? 1 : -1;
            for (const [ax, ay] of [[22, 2], [16, 10], [8, 18], [2, 22]]) { c.beginPath(); c.moveTo(ox, y); c.lineTo(ox + sgn * ax, y + ay); c.stroke(); }
          }
          if (!pickD) continue;
          const im = objArt(pickD.key)!;
          const dh = pickD.h, dw = Math.round(dh * im.width / im.height);
          const fx = x + TILE / 2 + Math.round((rnd() - 0.5) * 6), fy = up ? y + TILE - 2 : y + TILE - 6;
          if (pickD.flat) c.drawImage(im, Math.round(fx - dw / 2), Math.round(y + (TILE - dh) / 2), dw, dh);
          else {
            c.fillStyle = "rgba(0,0,0,.35)";
            c.beginPath(); c.ellipse(fx, fy - 1, dw * 0.45, 4, 0, 0, Math.PI * 2); c.fill();
            out.props.push({ key: pickD.key, x: fx, y: fy });
          }
          if (pickD.light) out.lights.push({ x: fx, y: fy - dh / 2, ...pickD.light, flicker: false });
          if (pickD.fx) out.emitters.push({ x: fx, y: fy - dh / 2, kind: pickD.fx });
          continue;
        }
        if (biome === "crypt" && up && (left || right) && r < 0.45) {
          // toile d'araignée dans l'angle
          c.strokeStyle = "rgba(230,236,250,.32)"; c.lineWidth = 1;
          const ox = left ? x : x + TILE, sgn = left ? 1 : -1;
          for (const [ax, ay] of [[26, 2], [22, 12], [12, 22], [2, 26]]) { c.beginPath(); c.moveTo(ox, y); c.lineTo(ox + sgn * ax, y + ay); c.stroke(); }
          for (const d of [9, 17, 24]) { c.beginPath(); c.moveTo(ox + sgn * d, y + 1); c.quadraticCurveTo(ox + sgn * d * 0.55, y + d * 0.55, ox + sgn * 1, y + d); c.stroke(); }
          continue;
        }
        const prop = pickProp(biome, r, up || left || right || !g.isFloor(tx, ty + 1));
        if (!prop) continue;
        const pw = prop.img.w * 2, ph = prop.img.h * 2;
        const px = Math.round(x + (TILE - pw) / 2 + (prop.flat ? 0 : (rnd() - 0.5) * 8));
        const py = Math.round(prop.flat ? y + (TILE - ph) / 2 : y + TILE - 5 - ph + (up ? -6 : 0));
        blit(c, prop.img, px, py, 2);
        const cx = px + pw / 2, cy = py + ph / 2;
        if (prop.light) out.lights.push({ x: cx, y: cy, ...prop.light, flicker: false });
        if (prop.fx) out.emitters.push({ x: cx, y: cy, kind: prop.fx });
      }
    // Piliers PixelLab (2.5D) : dressés sur les colonnes isolées, ils montent au-dessus de leur case
    const pil = objArt("pillar");
    if (pil && art) for (const p of pillars) {
      drawTex(c, art[ART_FLOORS[0]], p.x, p.y);
      const pw = 30, ph = Math.round(pw * pil.height / pil.width);
      c.fillStyle = "rgba(0,0,0,.4)";
      c.beginPath(); c.ellipse(p.x + TILE / 2 + 4, p.y + TILE - 3, 16, 5, 0, 0, Math.PI * 2); c.fill();
      c.drawImage(pil, p.x + (TILE - pw) / 2, p.y + TILE - ph + 2, pw, ph);
    }
  });
  return out;
}

/** Reflets animés de l'eau et de la lave (une texture par image). Renvoie le nombre d'images. */
export function makeTerrainTextures(scene: Phaser.Scene, biome: Biome) {
  const N = 6;
  for (const lava of [false, true]) terrainFrames(biome, lava, N).forEach((img, f) => pixTex(scene, `${lava ? "lava" : "water"}_f${f}`, img));
  return N;
}

/** Fonds en parallaxe du lieu : `px_far`, `px_mid`, `px_mist` (textures qui se répètent). */
export function makeParallaxTextures(scene: Phaser.Scene, biome: Biome, seed: number) {
  const t = parallaxTextures(biome, seed & 0xffff);
  for (const k of ["far", "mid", "mist"] as const) {
    canvasTex(scene, `px_${k}`, PARALLAX_SIZE, PARALLAX_SIZE, (c) => blit(c, t[k], 0, 0, 1));
    scene.textures.get(`px_${k}`).setFilter(k === "mist" ? Phaser.Textures.FilterMode.LINEAR : Phaser.Textures.FilterMode.NEAREST);
  }
}

/** Couleurs d'un champion : même dessin que le monstre d'origine, autre teinte. */
function champColor(k: ChampKind, r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx - mn, v = (r + g + b) / 3;
  if (k === "warlord") return [Math.min(255, r * 1.05 + 10), g * 0.62, b * 0.62];          // ogre de guerre rougeâtre
  if (k === "bonelord") return sat < 40 ? [v * 0.85, v * 0.98, v * 0.9] : [r * 0.35, b * 0.95, Math.min(255, b * 0.7 + g * 0.3)];   // robe verte, os pâles
  // chevalier noir : os en fer sombre, éclats violets
  return sat < 46 ? [v * 0.34 + 8, v * 0.32 + 6, v * 0.46 + 14] : [Math.min(255, r * 0.8 + 40), g * 0.4, Math.min(255, b * 0.9 + 60)];
}

/** Sprite d'un champion : recoloration du monstre d'origine et couronne dorée au-dessus de la tête. */
function champImage(k: ChampKind, f: number): PixImage | null {
  const src = monHD(CHAMP_INFO[k].base, f);
  if (!src) return null;
  const PAD = 9, w = src.w, h = src.h + PAD, data = new Uint8ClampedArray(w * h * 4);
  let top = -1, x0 = w, x1 = -1;
  for (let y = 0; y < src.h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, o = ((y + PAD) * w + x) * 4;
    const a = src.data[i + 3];
    if (!a) continue;
    const [r, g, b] = champColor(k, src.data[i], src.data[i + 1], src.data[i + 2]);
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = a;
    // haut de la tête : pixel opaque le plus haut à gauche de l'arme (toujours tenue à droite)
    if (a > 200 && x < w * 0.6) {
      if (top < 0) top = y;
      if (y <= top + 1) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
    }
  }
  if (top >= 0) {
    // couronne : 9 × 7 px, contour sombre
    const crown = [
      "k.k.k.k.k",
      "kYkYkYkYk",
      "kYYYYYYYk",
      "kYrYYYrYk",
      "kYYYYYYYk",
      "kyyyyyyyk",
      "kkkkkkkkk",
    ];
    const cx = Math.round((x0 + x1) / 2) - 4, cy = top + PAD - 5;
    const col: Record<string, [number, number, number]> = { k: [26, 18, 24], Y: [245, 200, 76], y: [181, 131, 42], r: [216, 64, 58] };
    crown.forEach((row, yy) => [...row].forEach((ch, xx) => {
      const c = col[ch], X = cx + xx, Y = cy + yy;
      if (!c || X < 0 || X >= w || Y < 0 || Y >= h) return;
      const o = (Y * w + X) * 4;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }));
  }
  return { w, h, data };
}
