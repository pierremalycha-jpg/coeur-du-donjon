// ─────────────────────────────────────────────────────────────
//  Décor de la vue isométrique du Maître : le sol du donjon redessiné
//  en losanges (pixel art 2:1, sans flou) et les murs en blocs bas,
//  qui s'effacent quand ils cachent un héros ou le curseur.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import { TILE, type Biome } from "../../shared/constants";
import type { Grid } from "../../shared/dungeon";
import { LOOKS, biomeWallFace, biomeWallTop } from "./biomes";
import { S, isoMark, toIso } from "./iso";
import type { PixImage } from "./pixelart";

/** Pixels d'un losange de tuile dans les textures isométriques (16 px de tuile → 32 × 16). */
const DW = 32, DH = 16;
/** Hauteur des murs, en pixels de texture : bas exprès, pour ne pas cacher l'action. */
const WALL_H = 11;
/** Les textures iso sont dessinées à cette échelle par rapport au monde projeté. */
const K = (2 * TILE * S) / DW;   // = 2

const nearFloor = (g: Grid, tx: number, ty: number) => {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g.isFloor(tx + dx, ty + dy)) return true;
  return false;
};

/**
 * Projette la carte vue de dessus (texture « map_flat », 32 px par tuile) en une
 * texture isométrique « isomap » (losanges de 32 × 16), au plus proche voisin.
 * Renvoie la position (espace projeté) et l'échelle où poser l'image.
 */
export function makeIsoMap(scene: Phaser.Scene, g: Grid) {
  // le sol seul (les décors debout sont redressés à part)
  const src = scene.textures.get(scene.textures.exists("map_flat") ? "map_flat" : "map").getSourceImage() as HTMLCanvasElement;
  const sw = src.width, sh = src.height;
  const sd = src.getContext("2d")!.getImageData(0, 0, sw, sh).data;
  const W = (g.w + g.h) * (DW / 2), H = (g.w + g.h) * (DH / 2);
  if (scene.textures.exists("isomap")) scene.textures.remove("isomap");
  const tex = scene.textures.createCanvas("isomap", W, H)!;
  const ctx = tex.getContext();
  const out = ctx.createImageData(W, H), od = out.data;
  const ox = g.h * (DW / 2);
  const px = TILE / 16;   // pixels de la carte par pixel d'art
  for (let Y = 0; Y < H; Y++) {
    const b = (Y + 0.5) / (DH / 2);            // tx + ty, en tuiles
    for (let X = 0; X < W; X++) {
      const a = (X + 0.5 - ox) / (DW / 2);     // tx − ty
      const tx = (a + b) / 2, ty = (b - a) / 2;
      if (tx < 0 || ty < 0 || tx >= g.w || ty >= g.h) continue;
      // case de l'art (16 par tuile) puis centre de ce « gros pixel » dans la carte
      const sx = (Math.floor(tx * 16) * px + (px >> 1)), sy = (Math.floor(ty * 16) * px + (px >> 1));
      if (sx >= sw || sy >= sh) continue;
      const si = (sy * sw + sx) * 4, di = (Y * W + X) * 4;
      // le roc enfoui (hors carte dessinée) reste transparent : on voit l'abîme
      if (sd[si + 3] === 0) continue;
      od[di] = sd[si]; od[di + 1] = sd[si + 1]; od[di + 2] = sd[si + 2]; od[di + 3] = sd[si + 3];
    }
  }
  ctx.putImageData(out, 0, 0);
  tex.refresh();
  tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  return { x: -g.h * TILE * S, y: 0, scale: K };
}

/** Échantillonne une image pixel art 16×16 (coordonnées fractionnaires dans [0,1)). */
function sample(img: PixImage, u: number, v: number): [number, number, number, number] {
  const x = Math.min(img.w - 1, Math.max(0, Math.floor(u * img.w)));
  const y = Math.min(img.h - 1, Math.max(0, Math.floor(v * img.h)));
  const i = (y * img.w + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

/** Textures des blocs de mur du lieu : `isowall_<i>` (dessus en losange + deux faces ombrées). */
function makeWallTextures(scene: Phaser.Scene, biome: Biome) {
  const L = LOOKS[biome];
  const edge = Phaser.Display.Color.HexStringToColor(L.edge);
  const H = DH + WALL_H;
  for (let i = 0; i < 4; i++) {
    const top = biomeWallTop(biome, i + 1), face = biomeWallFace(biome, i + 1);
    const key = `isowall_${i}`;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const tex = scene.textures.createCanvas(key, DW, H)!;
    const c = tex.getContext(), im = c.createImageData(DW, H), d = im.data;
    const put = (X: number, Y: number, p: [number, number, number, number], k: number) => {
      if (X < 0 || Y < 0 || X >= DW || Y >= H || p[3] === 0) return;
      const j = (Y * DW + X) * 4;
      d[j] = p[0] * k; d[j + 1] = p[1] * k; d[j + 2] = p[2] * k; d[j + 3] = 255;
    };
    for (let Y = 0; Y < H; Y++)
      for (let X = 0; X < DW; X++) {
        // dessus : losange de la tuile
        const a = (X + 0.5 - DW / 2) / (DW / 2), b = (Y + 0.5) / (DH / 2);
        const u = (a + b) / 2, v = (b - a) / 2;
        if (u >= 0 && v >= 0 && u < 1 && v < 1) {
          const rim = u > 0.93 || v > 0.93;   // arêtes avant éclairées
          put(X, Y, rim ? [edge.red, edge.green, edge.blue, 255] : sample(top, u, v), rim ? 1.15 : 1);
          continue;
        }
        // face sud (à gauche) : de l'angle ouest au coin bas
        if (X < DW / 2) {
          const yTop = DH / 2 + X / 2;
          if (Y >= yTop && Y < yTop + WALL_H) put(X, Y, sample(face, X / (DW / 2), (Y - yTop) / WALL_H), Y - yTop < 1 ? 1.1 : 0.82);
        } else {
          // face est (à droite) : du coin bas à l'angle est, plus sombre
          const yTop = DH - (X - DW / 2) / 2;
          if (Y >= yTop && Y < yTop + WALL_H) put(X, Y, sample(face, (X - DW / 2) / (DW / 2), (Y - yTop) / WALL_H), Y - yTop < 1 ? 0.9 : 0.6);
        }
      }
    c.putImageData(im, 0, 0);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
}

interface WallBlock { img: Phaser.GameObjects.Image; tx: number; ty: number; k: number; sx: number; a: number }

/** Murs en relief de la vue isométrique. */
export class IsoWalls {
  blocks: WallBlock[] = [];
  private cullT = 0;
  private shown: WallBlock[] = [];

  constructor(private scene: Phaser.Scene, g: Grid, biome: Biome, seed: number) {
    makeWallTextures(scene, biome);
    let r = seed >>> 0;
    const rnd = () => ((r = (r * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let ty = 0; ty < g.h; ty++)
      for (let tx = 0; tx < g.w; tx++) {
        if (g.isFloor(tx, ty) || !nearFloor(g, tx, ty)) continue;
        const p = toIso((tx + 1) * TILE, (ty + 1) * TILE);   // coin bas du losange au sol
        const k = (tx + ty + 1) * TILE;                        // profondeur : centre de la tuile
        const img = scene.add.image(p.x, p.y, `isowall_${Math.floor(rnd() * 4)}`).setOrigin(0.5, 1).setScale(K).setDepth(20);
        isoMark(img, "pre", k);
        this.blocks.push({ img, tx, ty, k, sx: (tx - ty) * TILE * S, a: 1 });
      }
  }

  setVisible(on: boolean) { for (const b of this.blocks) b.img.setVisible(on); this.cullT = 0; }

  /**
   * N'affiche que les murs à l'écran, et rend translucides ceux qui passent
   * devant un point à surveiller (héros, curseur, monstre incarné).
   */
  update(dt: number, cam: Phaser.Cameras.Scene2D.Camera, watch: { x: number; y: number; r?: number }[]) {
    const wv = cam.worldView, m = 60;
    this.cullT -= dt;
    if (this.cullT <= 0) {
      // tri des murs à l'écran, quatre à cinq fois par seconde seulement : la carte en compte des milliers
      this.cullT = 0.2;
      this.shown = [];
      for (const b of this.blocks) {
        const img = b.img, on = img.x > wv.x - m && img.x < wv.right + m && img.y > wv.y - m && img.y < wv.bottom + m * 2;
        img.setVisible(on);
        if (on) this.shown.push(b);
      }
    }
    const kk = Math.min(1, dt * 10);
    const pts = watch.map((w) => ({ k: w.x + w.y, sx: (w.x - w.y) * S, r: w.r ?? 1 }));
    for (const b of this.shown) {
      let target = 1;
      for (const p of pts) {
        const dk = b.k - p.k;   // le mur est devant le point s'il est plus « bas » à l'écran
        if (dk > -TILE * 0.5 && dk < TILE * 3.2 * p.r && Math.abs(b.sx - p.sx) < TILE * 1.25 * p.r) { target = 0.28; break; }
      }
      if (Math.abs(b.a - target) > 0.01) { b.a += (target - b.a) * kk; b.img.setAlpha(b.a); }
    }
  }

  destroy() { for (const b of this.blocks) b.img.destroy(); this.blocks = []; }
}

/** Hauteur d'une herse en pixels de texture (plus haute que les murs : on la repère de loin). */
const GATE_H = 22;

/** Textures des herses debout : `isogate_x` (barrage d'est en ouest), `isogate_y` (du nord au sud). */
function makeGateTextures(scene: Phaser.Scene) {
  const H = GATE_H + DH;
  for (const axis of ["x", "y"] as const) {
    const key = `isogate_${axis}`;
    if (scene.textures.exists(key)) continue;
    const tex = scene.textures.createCanvas(key, DW, H)!;
    const c = tex.getContext();
    // ligne au sol : du coin gauche au coin droit du plan, en passant par le centre (16, GATE_H + 8)
    const sgn = axis === "x" ? 1 : -1;
    const base = (u: number) => ({ x: DW / 2 + (u - 0.5) * DW / 2, y: GATE_H + DH / 2 + sgn * (u - 0.5) * DH / 2 });
    c.fillStyle = "rgba(12,10,16,.45)";
    c.beginPath();
    const a = base(0), b = base(1);
    c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(b.x, b.y - GATE_H); c.lineTo(a.x, a.y - GATE_H); c.closePath(); c.fill();
    // traverses
    c.fillStyle = "#2a2a34";
    for (const h of [6, 14]) for (let u = 0; u <= 1; u += 1 / 32) { const p = base(u); c.fillRect(Math.round(p.x), Math.round(p.y - h), 1, 2); }
    // barreaux, pointes rouges en bas
    for (let i = 0; i < 5; i++) {
      const p = base(0.1 + i * 0.2), x = Math.round(p.x), y = Math.round(p.y);
      c.fillStyle = "#3a3a46"; c.fillRect(x, y - GATE_H, 2, GATE_H);
      c.fillStyle = "#7a7a8a"; c.fillRect(x, y - GATE_H, 1, GATE_H);
      c.fillStyle = "#ff3a5a"; c.fillRect(x, y - 2, 2, 2);
    }
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }
}

/** Herse debout sur la tuile (tx, ty), orientée en travers du couloir. */
export function isoGate(scene: Phaser.Scene, g: Grid, tx: number, ty: number) {
  makeGateTextures(scene);
  // couloir nord-sud (sol au nord ou au sud) : la herse barre d'est en ouest
  const ns = g.isFloor(tx, ty - 1) || g.isFloor(tx, ty + 1);
  const ew = g.isFloor(tx - 1, ty) || g.isFloor(tx + 1, ty);
  const axis = ns && !ew ? "x" : !ns && ew ? "y" : "x";
  const cx = (tx + 0.5) * TILE, cy = (ty + 0.5) * TILE, p = toIso(cx, cy);
  const img = scene.add.image(p.x, p.y, `isogate_${axis}`).setOrigin(0.5, (GATE_H + DH / 2) / (GATE_H + DH)).setScale(K).setDepth(20);
  return isoMark(img, "pre", cx + cy);
}
