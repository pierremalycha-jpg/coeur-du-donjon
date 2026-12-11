// ─────────────────────────────────────────────────────────────
//  Vue à la première personne des héros : raycasting « façon Doom ».
//  Rendu logiciel basse résolution dans une toile posée par-dessus
//  Phaser (gros pixels, dans l'esprit du reste du jeu). Indépendant
//  de Phaser : la scène lui passe la caméra et les sprites à dessiner.
//  Monde : 1 unité = 1 tuile (TILE px). Coordonnées du jeu (y vers le bas).
// ─────────────────────────────────────────────────────────────
import { artSpecial, artTiles, artWang } from "./art";
import { TILE, type Biome } from "../../shared/constants";
import { CHASM, GATE, LAVA, WALL, WATER, type Grid } from "../../shared/dungeon";
import { biomeFloor, biomeWallFace, biomeWallTop, terrainFrames, LOOKS } from "./biomes";
import { parseHex, type PixImage } from "./pixelart";
import { FpsGL, type GLDecal, type GLModel, type GLSprite } from "./fpsgl";
import type { ModelKind } from "./fpsmodels";
import { settings } from "./settings";
import { LightField, buildLightField, type TorchLight } from "./lightmap";
import { lightLook } from "./biomes";
import { DARK } from "./look";

/** Texture lisible pixel par pixel (ABGR 32 bits, petit-boutiste). */
export interface Tex { w: number; h: number; px: Uint32Array }

export function texFromPix(p: PixImage): Tex {
  return { w: p.w, h: p.h, px: new Uint32Array(p.data.buffer.slice(p.data.byteOffset, p.data.byteOffset + p.w * p.h * 4)) };
}

const canvasCache = new WeakMap<object, Tex>();
/** Texture à partir d'une toile ou d'une image (mise en cache). */
export function texFromCanvas(c: HTMLCanvasElement | HTMLImageElement | ImageBitmap): Tex {
  let t = canvasCache.get(c);
  if (t) return t;
  const w = c.width, h = c.height;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const g = cv.getContext("2d")!;
  g.drawImage(c as CanvasImageSource, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  t = { w, h, px: new Uint32Array(d.buffer.slice(0)) };
  canvasCache.set(c, t);
  return t;
}

/** Un objet du monde dessiné face à la caméra. */
export interface Sprite3D {
  /** Repère vu au-delà de la lanterne (le cœur au fond de sa nef). */
  farSee?: boolean;
  tex: Tex;
  x: number; y: number;        // position au sol (px du jeu)
  /** Hauteur affichée, en tuiles. Par défaut : hauteur de la texture × SPRITE_K. */
  size?: number;
  z?: number;                  // hauteur des pieds au-dessus du sol (tuiles)
  flip?: boolean;              // miroir horizontal
  alpha?: number;              // 0..1
  flash?: number;              // 0..1 : blanchit (coup reçu)
  tint?: number;               // 0xRRGGBB multiplicatif
  bright?: boolean;            // lumineux : ignore l'obscurité (feu, magie)
  fill?: number;               // 0xRRGGBB : silhouette unie (teinte pleine de Phaser)
  wk?: number;                 // facteur de largeur (écrasement)
  aura?: number;               // 0xRRGGBB : liseré lumineux (monstre incarné par le Maître)
  edge?: number;               // 0xRRGGBB : contour sombre (créatures : se détachent du décor)
  lit?: number;                // éclairage minimal (0..1) au bord de la lanterne (0,4 par défaut)
  /** Nom et barre de vie à afficher au-dessus (dessinés par l'interface). */
  label?: { name: string; hp: number; color: number; boss?: boolean; foe?: boolean };
  /**
   * Objet en volume (décor WebGL seulement) : le sprite ne sert alors qu'au repli du raycaster logiciel.
   * yaw : cap de la face avant (radians, repère des tuiles) ; open : couvercle 0..1 ou manette -1..1.
   */
  model?: { kind: ModelKind; yaw: number; scale?: number; open?: number; roll?: number; glow?: number; outline?: number; ow?: number };
  /** Retourné par render : position à l'écran (pour les étiquettes HTML). */
  out?: { sx: number; sy: number; scale: number; visible: boolean; depth: number };
}

/** Taille d'un pixel du monde de la vue de dessus, en tuiles (un héros de 34 px fait ~0,9 tuile). */
export const SPRITE_K = 0.9 / 34;

export interface FpsCamera {
  x: number; y: number;        // px du jeu
  a: number;                   // angle du regard (radians, repère du jeu)
  bob?: number;                // balancement vertical (px écran)
  pitch?: number;              // décalage d'horizon (px écran)
  eye?: number;                // hauteur des yeux (tuiles), EYE_H par défaut
}

/** Marque au sol : image (piège, toile) ou disque/anneau coloré (attaque annoncée, onde de choc). */
export interface Decal {
  x: number; y: number; r: number;   // px du jeu
  tex?: Tex; tint?: number;
  color?: number; ring?: boolean;
  a: number;
  /** Secteur (coup en arc) : direction et demi-angle ; couloir (charge) : direction, longueur et demi-largeur en px. */
  sector?: { dir: number; half: number };
  lane?: { dir: number; len: number; w: number };
  /** Remplissage qui progresse du centre vers le bord (0..1) : l'attaque arrive quand il est plein. */
  prog?: number;
}

export interface FpsFrame {
  /** Portée de vision en tuiles (au-delà : noir). */
  vision: number;
  t: number;                   // temps (s) pour les animations du sol
  /** Lumières ponctuelles du moment (feu, sorts, héros) : px du jeu. */
  lights?: { x: number; y: number; r: number; k: number; color?: number }[];
  /** Ténèbres du Maître (0..1) : les torches s'éteignent, l'image se refroidit. */
  dark?: number;
  decals?: Decal[];
  /** Porte du donjon : planches de barricade restantes (0-4), alerte (pillards en route). */
  exitPlanks?: number;
  exitAlarm?: boolean;
}

let WALL_H = 1.5;         // hauteur des murs (tuiles)
/** Deathmatch : murs plus hauts (on saute, les tremplins envoient en l'air). À appeler avant setLevel. */
export function setWallHeight(h: number) { WALL_H = h; }
export const wallHeight = () => WALL_H;
/** Hauteur des yeux du héros (tuiles) : au niveau de ceux des monstres (~0,9 tuile de haut), plus de contre-plongée. */
export const EYE_H = 0.74;
const PLANE = 0.8;        // demi-largeur du plan caméra par défaut (≈ 77° de champ horizontal)

/** Demi-largeur du plan caméra pour un champ de vision horizontal donné (degrés). */
export const planeForFov = (deg: number) => Math.tan(Math.max(40, Math.min(130, deg)) * Math.PI / 360);
/**
 * Part de projection « cylindrique » mêlée à la projection plane (type Panini, comme les FOV larges des jeux
 * récents) : 0 jusqu'à 85°, puis jusqu'à 0,65 à 110°. En plan pur, un grand champ étire les bords (murs latéraux
 * qui défilent trop vite, sprites écrasés au centre) : la vue semble glisser de biais. La part cylindrique garde
 * les verticales droites et l'horizon plat, grossit le centre (les ennemis restent lisibles) et tasse les bords.
 */
export const paniniForFov = (deg: number) => Math.max(0, Math.min(1, (deg - 85) / 25)) * 0.65;
/** En deçà (tuiles), un sprite est dessiné comme s'il était à cette distance : un monstre collé ne bouche plus tout l'écran. */
const SPRITE_NEAR = 1.0;

export class FpsView {
  /** Toile affichée : celle du rendu 3D (WebGL, sans copie), ou la toile 2D du raycaster logiciel. */
  readonly canvas: HTMLCanvasElement;
  readonly W: number; readonly H: number;
  /** Où dessiner l'arme du héros : en 3D, un calque transparent hors écran, composé par la passe finale. */
  readonly ctx: CanvasRenderingContext2D;
  private overlay?: HTMLCanvasElement;
  private ovUsed = false;
  private img: ImageData;
  private buf: Uint32Array;
  private depth: Float32Array;
  private colDepth: Float32Array;
  private proj: number;
  /** Demi-largeur du plan caméra (règle le champ de vision). */
  private plane = PLANE;
  /** Part cylindrique de la projection (0 : plane), et par colonne : tangente du rayon et échelle verticale. */
  private pan = 0;
  private colTan: Float32Array;
  private colV: Float32Array;
  private rdx: Float32Array;
  private rdy: Float32Array;

  private grid?: Grid;
  private walls: Tex[] = [];
  private floors: Tex[] = [];
  private ceil?: Tex;
  private water: Tex[] = [];
  private lava: Tex[] = [];
  /** Gouffres : couleur du fond (rougeoyant en Fournaise) et liseré clair des bords, pour ne pas buter sur du vide. */
  private hasChasm = false;
  private abyss = 0;
  private rim = 0;
  private hasLiquid = false;
  private bank = 0;
  private bars?: Tex;
  private fog = 0xff000000;
  /** Couleur des lumières (« Nuit de Velours ») : lanterne du héros et torches du lieu, en facteurs par canal. */
  private lantern: [number, number, number] = [1, 1, 1];
  private tR = 1; private tG = 1; private tB = 1;
  /** Champ de lumière du niveau (torches, lueurs, lumières mobiles), en couleur, arrêté par les murs. */
  field?: LightField;
  private grade: { tint: [number, number, number]; sat: number; contrast: number } = { tint: [1, 1, 1], sat: 1, contrast: 1 };
  private lrgb: [number, number, number] = [0, 0, 0];
  private fieldVer = -1;
  private exitTile = -1;
  private doors: Tex[] = [];
  private cam = { px: 0, py: 0, dx: 1, dy: 0, plx: 0, ply: PLANE, hor: 0, eye: EYE_H };
  /** Décor en vraie 3D (WebGL 2, façon PS1) ; absent : raycaster logiciel. */
  private gl?: FpsGL;
  /** Réglage demandé à la création (le décor 3D peut être indisponible : on garde alors le raycaster). */
  readonly wantGL: boolean;
  private glDirty = true;
  private hf = Math.atan(PLANE);

  constructor(parent: HTMLElement, W = 400, H = 225, forceGL = false) {
    this.W = W; this.H = H;
    this.proj = (W / 2) / this.plane;
    this.wantGL = forceGL || settings.fps3d;
    if (this.wantGL) {
      try { this.gl = new FpsGL(W, H); } catch (e) { console.warn("Décor 3D indisponible, raycaster logiciel :", e); }
    }
    if (this.gl) {
      this.canvas = this.gl.canvas;
      this.overlay = document.createElement("canvas");
      this.overlay.width = W; this.overlay.height = H;
      this.ctx = this.overlay.getContext("2d")!;
    } else {
      this.canvas = document.createElement("canvas");
      this.canvas.width = W; this.canvas.height = H;
      this.ctx = this.canvas.getContext("2d", { alpha: false })!;
    }
    this.canvas.className = "fps-view";
    parent.appendChild(this.canvas);
    this.img = this.ctx.createImageData(this.gl ? 1 : W, this.gl ? 1 : H);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.depth = new Float32Array(W * H);
    this.colDepth = new Float32Array(W);
    this.colTan = new Float32Array(W); this.colV = new Float32Array(W);
    this.rdx = new Float32Array(W); this.rdy = new Float32Array(W);
    this.setFov(2 * Math.atan(PLANE) * 180 / Math.PI);
  }

  destroy() { this.canvas.remove(); this.gl?.destroy(); }
  /** Vrai si le décor est rendu en 3D (WebGL). */
  get usesGL() { return !!this.gl; }
  /**
   * Qualité (décor 3D) : aa = image deux fois plus fine + arêtes lissées (MSAA 4×) + bords des sprites adoucis ;
   * bloom = lueurs autour des feux et des sorts. Sans aa : gros pixels nets, le rendu le plus léger.
   */
  setQuality(aa: boolean, bloom: boolean) {
    if (!this.gl) return;
    this.gl.setQuality(aa ? 2 : 1, aa ? 4 : 0, bloom);
    this.canvas.classList.toggle("smooth", aa);
  }
  /** Qualité réglée à la main (vue du Maître : pas de double résolution, l'image est déjà à la taille de l'écran). */
  setQualityRaw(ss: number, msaa: number, bloom: boolean) { this.gl?.setQuality(ss, msaa, bloom); }
  /** Triangles du décor dessinés à la dernière image / total du niveau (mesure du tri par blocs). */
  get stats() { return this.gl?.stats; }
  /** L'arme sera dessinée cette image (calque à envoyer à la carte graphique). */
  touchOverlay() { this.ovUsed = true; }
  /** Affiche l'image (décor 3D) : à appeler une fois l'arme dessinée sur ctx. */
  present() {
    if (!this.gl) return;
    this.gl.present(this.ovUsed || this.ovWas ? this.overlay! : null);
    this.ovWas = this.ovUsed; this.ovUsed = false;
  }
  private ovWas = false;

  /** Champ de vision horizontal (degrés). */
  setFov(deg: number) {
    const W = this.W, pl = planeForFov(deg), s = paniniForFov(deg);
    const hf = Math.max(40, Math.min(130, deg)) * Math.PI / 360;
    this.plane = pl; this.pan = s; this.hf = hf;
    // échelle au centre : pixels par unité de tangente (plan pur : W/2/plane)
    this.proj = (W / 2) / (pl + (hf - pl) * s);
    for (let x = 0; x < W; x++) {
      const cx = 2 * x / W - 1;
      if (s === 0) { this.colTan[x] = cx * pl; this.colV[x] = this.proj; continue; }
      const th = Math.atan(cx * pl) * (1 - s) + cx * hf * s;
      this.colTan[x] = Math.tan(th);
      this.colV[x] = this.proj * (1 + (Math.cos(th) - 1) * s);   // cylindrique : la hauteur suit 1 / distance réelle
    }
  }
  /** Colonne d'écran (fractionnaire) d'une direction de tangente t (latéral / profondeur). */
  private screenX(t: number) {
    const W = this.W;
    if (this.pan === 0) return W / 2 * (1 + t / this.plane);
    const c = this.colTan;
    if (t <= c[0]) return (t - c[0]) / (c[1] - c[0]);
    if (t >= c[W - 1]) return W - 1 + (t - c[W - 1]) / (c[W - 1] - c[W - 2]);
    let lo = 0, hi = W - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= t) lo = m; else hi = m; }
    return lo + (t - c[lo]) / (c[hi] - c[lo]);
  }
  /** Échelle verticale (px par unité à profondeur 1) dans la colonne sx. */
  private vAt(sx: number) {
    if (this.pan === 0) return this.proj;
    return this.colV[Math.max(0, Math.min(this.W - 1, Math.round(sx)))];
  }
  /** Pixels de projection par unité à distance 1 (pour convertir un angle de regard vertical en décalage d'horizon). */
  get focal() { return this.proj; }

  /** Nouvelle grille de collision (grilles du cœur levées) : mêmes textures. */
  setGrid(grid: Grid) { this.grid = grid; if (this.field) this.field.grid = grid; this.glDirty = true; }
  /** Tuile de mur qui porte la porte du donjon (-1 : aucune). */
  setExit(i: number) { this.exitTile = i; this.glDirty = true; }

  /** Position à l'écran d'un point du monde à une hauteur donnée (tuiles), ou null s'il est derrière. */
  project(x: number, y: number, z = 0): { sx: number; sy: number; scale: number; d: number } | null {
    const c = this.cam;
    const ox = x / TILE - c.px, oy = y / TILE - c.py;
    // latéral (vers la droite) et profondeur, en tuiles
    const lat = -c.dy * ox + c.dx * oy, d = c.dx * ox + c.dy * oy;
    if (d < 0.2) return null;
    const sx = this.screenX(lat / d), v = this.vAt(sx);
    return { sx, sy: c.hor + (c.eye - z) * v / d, scale: v / d, d };
  }

  /** Distance du premier mur dans la colonne d'écran sx (même au-delà de la lanterne) : pour cacher les repères derrière les murs. */
  wallDepth(sx: number) {
    const x = Math.max(0, Math.min(this.W - 1, Math.round(sx)));
    return this.colDepth[x];
  }

  /** Prépare les textures du lieu et la carte de lumière fixe. */
  /** Sol propre à certaines cases (salles clés, sol « Wang » du lieu), ou null. */
  private cellFloor: (Tex | null)[] | null = null;
  /** Murs propres à certaines cases (chambre du cœur : pierre teintée de pourpre), ou null. */
  private cellWall: (Tex | null)[] | null = null;
  /** Seuils des portes des leviers : pas de grille dessinée (la porte 3D la remplace). */
  noBars: Set<number> | null = null;
  /** Ambiance de la chambre du cœur : 0 → brouillard du lieu, 1 → brouillard cramoisi. */
  fogShift = 0;
  setLevel(grid: Grid, biome: Biome, seed: number, torches: TorchLight[] = [],
    special: { style: string; rect: { x: number; y: number; w: number; h: number } }[] = [], field?: LightField) {
    this.grid = grid;
    this.walls = [0, 1, 2, 3].map((i) => texFromPix(biomeWallFace(biome, seed + i * 17)));
    this.floors = [0, 1, 2, 3].map((i) => texFromPix(biomeFloor(biome, seed + i * 31)));
    this.ceil = texFromPix(biomeWallTop(biome, seed + 7));
    // tuiles « Nuit de Velours » (PixelLab) quand ce lieu en a
    const art = artTiles(biome);
    if (art && art.length >= 16) {
      this.walls = [0, 0, 1, 2, 3, 0, 4, 5, 15, 3].map((i) => art[i]);
      this.floors = [6, 6, 11, 11, 9, 7].map((i) => art[i]);
      this.ceil = art[13];
    }
    // même sol que la vue du Maître : dalle pleine du jeu Wang, et sols des salles clés
    const wang = artWang(biome, "walls")?.get("LLLL");
    if (wang) this.floors = [wang];
    this.cellFloor = null;
    this.cellWall = null;
    // chambre du cœur : les murs prennent une teinte pourpre (ambiance à part, façon Dungeon Keeper)
    const hw = special.find((sp) => sp.style === "heartWalls");
    if (hw) {
      const red = this.walls.map((t) => {
        const px = new Uint32Array(t.px.length);
        for (let i = 0; i < px.length; i++) {
          const c = t.px[i], a = c >>> 24, r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
          const l = (r * 0.3 + g * 0.55 + b * 0.15);
          px[i] = ((a << 24) | (Math.min(255, Math.round(l * 0.42)) << 16) | (Math.min(255, Math.round(l * 0.34)) << 8) | Math.min(255, Math.round(l * 1.18 + 14))) >>> 0;
        }
        return { w: t.w, h: t.h, px };
      });
      const cw: (Tex | null)[] = new Array(grid.w * grid.h).fill(null);
      const R = hw.rect;
      for (let y = R.y - 1; y <= R.y + R.h; y++) for (let x = R.x - 1; x <= R.x + R.w; x++)
        if (x >= 0 && y >= 0 && x < grid.w && y < grid.h) cw[y * grid.w + x] = red[((x * 3 + y * 5) & 0x7fffffff) % red.length];
      this.cellWall = cw;
    }
    if (special.length) {
      const cf: (Tex | null)[] = new Array(grid.w * grid.h).fill(null);
      let h = seed >>> 0;
      for (const sp of special) {
        const set = artSpecial(sp.style);
        if (!set) continue;
        for (let y = sp.rect.y; y < sp.rect.y + sp.rect.h; y++) for (let x = sp.rect.x; x < sp.rect.x + sp.rect.w; x++) {
          if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) continue;
          // le sanctuaire du cœur est un disque de 5,5 cases (comme dans la vue du Maître)
          if (sp.style === "heart" && Math.hypot(x - (sp.rect.x + sp.rect.w / 2 - 0.5), y - (sp.rect.y + sp.rect.h / 2 - 0.5)) >= sp.rect.w / 2) continue;
          h = (h * 1103515245 + 12345) >>> 0;
          cf[y * grid.w + x] = set[(h >>> 16) % set.length];
        }
      }
      this.cellFloor = cf;
    }
    // eau / lave : fond peint (tuile « tout liquide » du jeu Wang) + reflets animés par-dessus
    const liqBase = artWang(biome, "liquid")?.get("UUUU") ?? null;
    const over = (o: Tex): Tex => {
      if (!liqBase) return o;
      const out = new Uint32Array(liqBase.px);
      for (let y = 0; y < liqBase.h; y++) for (let x = 0; x < liqBase.w; x++) {
        const c = o.px[Math.floor(y * o.h / liqBase.h) * o.w + Math.floor(x * o.w / liqBase.w)], a = (c >>> 24) / 255;
        if (a <= 0) continue;
        const b = out[y * liqBase.w + x], k = a * 0.7;
        const ch = (sh: number) => Math.round(((b >>> sh) & 255) * (1 - k) + ((c >>> sh) & 255) * k);
        out[y * liqBase.w + x] = (255 << 24 | ch(16) << 16 | ch(8) << 8 | ch(0)) >>> 0;
      }
      return { w: liqBase.w, h: liqBase.h, px: out };
    };
    this.water = terrainFrames(biome, false).map(texFromPix).map(over);
    this.lava = terrainFrames(biome, true).map(texFromPix).map(over);
    this.bars = makeBars();
    this.doors = [];
    for (let alarm = 0; alarm < 2; alarm++) for (let n = 0; n <= 4; n++) this.doors.push(makeDoor(n, !!alarm));
    const norm = (c: number): [number, number, number] => {
      const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, m = Math.max(r, g, b, 1);
      return [r / m, g / m, b / m];
    };
    this.lantern = norm(LOOKS[biome].heroLight);
    const gr = LOOKS[biome].grade;
    this.grade = { tint: [gr.tint[0], gr.tint[1], gr.tint[2]], sat: gr.sat, contrast: gr.contrast };
    const far = parseHex(LOOKS[biome].far.bands[0]);
    this.fog = (255 << 24) | (far[2] << 16) | (far[1] << 8) | far[0];
    this.field = field ?? buildLightField(grid, TILE, torches, lightLook(biome));
    this.fieldVer = -1;
    this.hasChasm = grid.tiles.includes(CHASM);
    this.hasLiquid = grid.tiles.includes(WATER) || grid.tiles.includes(LAVA);
    // berge : bordure de pierre (eau) ou rive de basalte (lave), comme dans la vue du Maître
    this.bank = biome === "furnace" ? rgb(34, 22, 24) : biome === "sewers" ? rgb(92, 132, 128) : rgb(150, 140, 175);
    this.abyss = biome === "furnace" ? rgb(78, 18, 8) : rgb(26, 16, 40);   // plus clair que le brouillard : on devine le vide et la rive d'en face
    this.rim = biome === "furnace" ? rgb(255, 140, 60) : rgb(214, 198, 160);
    this.glDirty = true;
  }

  /** Dessine une image. Renseigne sprite.out pour chaque sprite. */
  render(cam: FpsCamera, sprites: Sprite3D[], f: FpsFrame) {
    const g = this.grid;
    if (!g) return;
    const { W, H, buf, depth, proj } = this;
    const px = cam.x / TILE, py = cam.y / TILE;
    const dx = Math.cos(cam.a), dy = Math.sin(cam.a);
    const plx = -dy * this.plane, ply = dx * this.plane;
    const hor = Math.round(H / 2 + (cam.pitch ?? 0) + (cam.bob ?? 0));
    const EYE = cam.eye ?? EYE_H;
    Object.assign(this.cam, { px, py, dx, dy, plx, ply, hor, eye: EYE });
    const vis = Math.max(1, f.vision);
    const gw = g.w, gh = g.h, tiles = g.tiles;
    // lumières du moment (sorts, objets, flammes) : mêmes règles que les torches, recalculées à chaque image
    const lf = this.field!;
    lf.beginFrame();
    if (f.lights) for (const L of f.lights) {
      const cx = L.x / TILE, cy = L.y / TILE;
      if (Math.abs(cx - px) + Math.abs(cy - py) > vis * 4 + 12) continue;
      lf.addDynamic(cx, cy, L.r / TILE, L.k, L.color);
    }
    const dark = Math.max(0, Math.min(1, f.dark ?? 0));
    lf.bake(1 - dark * (1 - DARK.torchLeft));
    const lr = this.lrgb;
    const lightAt = (tx: number, ty: number) => {
      if (tx < 0 || ty < 0 || tx >= gw || ty >= gh) return 0;
      lf.sample(tx + 0.5, ty + 0.5, lr);
      return Math.max(lr[0], lr[1], lr[2]);
    };
    // luminosité selon la distance (lanterne du héros) + lumière locale, teintée par ce qui éclaire
    const LA = this.lantern;
    const shadeP = (d: number, x: number, y: number) => {
      let k = 1 - d / vis;
      k = k > 0 ? Math.pow(k, 1.3) * 1.35 : 0;
      // lumières fixes (torches, braseros des arènes, lave) : elles portent loin, on voit une salle éclairée de l'autre bout
      lf.sample(x, y, lr);
      const far = Math.max(0, 1 - d / (vis * 3.6));
      const r = LA[0] * k + lr[0] * far, g2 = LA[1] * k + lr[1] * far, b = LA[2] * k + lr[2] * far;
      const m = Math.max(r, g2, b);
      if (m > 0.001) { this.tR = r / m; this.tG = g2 / m; this.tB = b / m; } else { this.tR = LA[0]; this.tG = LA[1]; this.tB = LA[2]; }
      return m > 1.25 ? 1.25 : m;
    };
    const shade = (d: number, tx: number, ty: number) => shadeP(d, tx + 0.5, ty + 0.5);
    const tinted = (c: number) => this.tint(c);

    if (this.gl) { this.renderGL(cam, sprites, f, vis, hor, EYE, shadeP, dark); return; }

    depth.fill(1e9);
    const fog = this.fog;
    const pan = this.pan !== 0, colV = this.colV, colTan = this.colTan, rdx = this.rdx, rdy = this.rdy;
    for (let x = 0; x < W; x++) { rdx[x] = dx - dy * colTan[x]; rdy[x] = dy + dx * colTan[x]; }
    let vMin = proj;
    if (pan) for (let x = 0; x < W; x++) if (colV[x] < vMin) vMin = colV[x];
    const visCut = vis * 1.05;

    // ── Sol et plafond (projection ligne par ligne) ──
    const lx0 = dx - plx, ly0 = dy - ply, lx1 = dx + plx, ly1 = dy + ply;
    const t = f.t;
    const wFrame = this.water.length ? this.water[Math.floor(t * 6) % this.water.length] : undefined;
    const lFrame = this.lava.length ? this.lava[Math.floor(t * 6) % this.lava.length] : undefined;
    const floors = this.floors, ceil = this.ceil!;
    // marques au sol proches (en tuiles)
    const decs = (f.decals ?? []).filter((d) => Math.hypot(d.x / TILE - px, d.y / TILE - py) < vis + (d.lane ? d.lane.len : d.r) / TILE)
      .map((d) => ({ ...d, cx: d.x / TILE, cy: d.y / TILE, rr: (d.lane ? d.lane.len : d.r) / TILE }));
    const nDec = decs.length;
    for (let y = 0; y < H; y++) {
      const below = y > hor;
      const p = below ? y - hor : hor - y;
      if (p === 0) { for (let x = 0; x < W; x++) buf[y * W + x] = fog; continue; }
      const hk = (below ? EYE : WALL_H - EYE) / p;
      const rowDist = hk * proj;
      if (hk * vMin > visCut) { for (let x = 0; x < W; x++) { buf[y * W + x] = fog; depth[y * W + x] = rowDist; } continue; }
      const sx = rowDist * (lx1 - lx0) / W, sy = rowDist * (ly1 - ly0) / W;
      let fx = px + rowDist * lx0, fy = py + rowDist * ly0;
      for (let x = 0; x < W; x++, fx += sx, fy += sy) {
        let rd = rowDist;
        const o = y * W + x;
        if (pan) {
          // projection mêlée : profondeur et point du sol propres à chaque colonne
          rd = hk * colV[x];
          if (rd > visCut) { buf[o] = fog; depth[o] = rd; continue; }
          fx = px + rd * rdx[x]; fy = py + rd * rdy[x];
        }
        const tx = Math.floor(fx), ty = Math.floor(fy);
        depth[o] = rd;
        let tex: Tex = ceil, bright = false;
        if (below) {
          const tt = tx >= 0 && ty >= 0 && tx < gw && ty < gh ? tiles[ty * gw + tx] : WALL;
          if (tt === CHASM) { buf[o] = mix(this.abyss, 1, fog); continue; }
          if (tt === WATER && wFrame) tex = wFrame;
          else if (tt === LAVA && lFrame) { tex = lFrame; bright = true; }
          else tex = this.cellFloor?.[ty * gw + tx] ?? floors[((tx * 7 + ty * 13) & 0x7fffffff) % floors.length];
          // berge : bordure sur le sol qui touche l'eau ou la lave
          if (this.hasLiquid && tt !== WATER && tt !== LAVA) {
            const ex = fx - tx, ey = fy - ty, E = Math.min(0.26, 0.14 + rd * 0.02);
            const lq = (i: number) => tiles[i] === WATER || tiles[i] === LAVA;
            if ((ex < E && tx > 0 && lq(ty * gw + tx - 1)) || (ex > 1 - E && tx < gw - 1 && lq(ty * gw + tx + 1))
              || (ey < E && ty > 0 && lq((ty - 1) * gw + tx)) || (ey > 1 - E && ty < gh - 1 && lq((ty + 1) * gw + tx))) {
              buf[o] = mix(this.bank, shade(rd, tx, ty), fog); continue;
            }
          }
          // bord d'un gouffre : liseré clair sur la dernière bande de sol
          if (this.hasChasm) {
            // le liseré s'élargit avec la distance : on lit le bord du gouffre de loin (vision du 07/12)
            const ex = fx - tx, ey = fy - ty, E = Math.min(0.3, 0.09 + rd * 0.03);
            if ((ex < E && tx > 0 && tiles[ty * gw + tx - 1] === CHASM) || (ex > 1 - E && tx < gw - 1 && tiles[ty * gw + tx + 1] === CHASM)
              || (ey < E && ty > 0 && tiles[(ty - 1) * gw + tx] === CHASM) || (ey > 1 - E && ty < gh - 1 && tiles[(ty + 1) * gw + tx] === CHASM)) {
              buf[o] = mix(this.rim, Math.max(0.5, shade(rd, tx, ty)), fog); continue;
            }
          }
        }
        const u = ((fx - tx) * tex.w) | 0, v = ((fy - ty) * tex.h) | 0;
        const c = tex.px[v * tex.w + u];
        let col = c;
        if (below && nDec) col = this.decalAt(decs, fx, fy, col, t);
        const k = bright ? 1 : shade(rd, tx, ty) * (below ? 1 : 0.55);
        buf[o] = mix(bright ? col : tinted(col), k, fog);
      }
    }

    // ── Murs (DDA par colonne) ; les grilles du cœur sont ajourées ──
    const walls = this.walls, bars = this.bars!;
    for (let x = 0; x < W; x++) {
      const rx = rdx[x], ry = rdy[x];
      let mapX = Math.floor(px), mapY = Math.floor(py);
      const ddx = rx === 0 ? 1e30 : Math.abs(1 / rx), ddy = ry === 0 ? 1e30 : Math.abs(1 / ry);
      const stepX = rx < 0 ? -1 : 1, stepY = ry < 0 ? -1 : 1;
      let sdx = rx < 0 ? (px - mapX) * ddx : (mapX + 1 - px) * ddx;
      let sdy = ry < 0 ? (py - mapY) * ddy : (mapY + 1 - py) * ddy;
      let side = 0, hit = 0, dist = 0, gateDone = false, far = 1e9;
      for (let n = 0; n < 64; n++) {
        if (sdx < sdy) { sdx += ddx; mapX += stepX; side = 0; } else { sdy += ddy; mapY += stepY; side = 1; }
        const tt = mapX < 0 || mapY < 0 || mapX >= gw || mapY >= gh ? WALL : tiles[mapY * gw + mapX];
        dist = side === 0 ? sdx - ddx : sdy - ddy;
        if (dist > vis * 1.05) {
          // au-delà de la lanterne : rien à dessiner, on note seulement où est le mur (repères d'objectif)…
          // sauf un mur éclairé (torche, brasero d'arène) : on devine de loin le fond d'une salle illuminée
          if (tt === WALL) { if (dist < vis * 3 && lightAt(mapX, mapY) > 0.12) { hit = 1; break; } far = dist; break; }
          continue;
        }
        if (tt === GATE && !gateDone) {
          // grille : barreaux dessinés, le rayon continue derrière
          gateDone = true;
          this.drawColumn(x, dist, side, rx, ry, px, py, bars, true, hor, shade(dist, mapX, mapY), fog, colV[x]);
          continue;
        }
        if (tt === WALL) { hit = 1; break; }
      }
      this.colDepth[x] = hit ? dist : far;
      if (!hit) continue;
      const isDoor = mapY * gw + mapX === this.exitTile && this.doors.length > 0;
      const tex = isDoor ? this.doors[(f.exitAlarm ? 5 : 0) + Math.max(0, Math.min(4, f.exitPlanks ?? 4))] : walls[((mapX * 3 + mapY * 5) & 0x7fffffff) % walls.length];
      // la tuile éclairée est celle devant le mur, côté caméra
      const lx = side === 0 ? mapX - stepX : mapX, ly = side === 1 ? mapY - stepY : mapY;
      const k = isDoor ? Math.max(0.85, shade(dist, lx, ly)) : shade(dist, lx, ly) * (side === 1 ? 0.78 : 1);
      this.drawColumn(x, dist, side, rx, ry, px, py, tex, false, hor, k, fog, colV[x]);
    }

    // ── Sprites, du plus lointain au plus proche ──
    const list: { s: Sprite3D; d: number; lat: number }[] = [];
    for (const s of sprites) {
      const ox = s.x / TILE - px, oy = s.y / TILE - py;
      // latéral (vers la droite) et profondeur, en tuiles. (Avant le 08/12, le latéral était encore divisé par
      // le plan caméra : les sprites glissaient sur le sol en tournant, d'autant plus que le FOV s'écartait de 90°.)
      const lat = -dy * ox + dx * oy;
      const d = dx * ox + dy * oy;
      s.out = s.out ?? { sx: 0, sy: 0, scale: 0, visible: false, depth: 0 };
      s.out.visible = false;
      if (d < 0.15 || d > vis * (s.farSee ? 3 : 1.05)) continue;
      list.push({ s, d, lat });
    }
    list.sort((a, b) => b.d - a.d);
    for (const { s, d, lat } of list) {
      const tex = s.tex;
      // rien ne dépasse du plafond (les boss sont grands, mais on doit voir leur tête)
      const size = Math.min(WALL_H * 0.92 - (s.z ?? 0), s.size ?? tex.h * SPRITE_K);
      const wdt = size * tex.w / tex.h * (s.wk ?? 1);
      // collé à nous, un monstre est dessiné comme s'il était à SPRITE_NEAR : même direction, taille plafonnée
      const dd = d < SPRITE_NEAR ? SPRITE_NEAR : d;
      const tc = lat / d;
      const scx = this.screenX(tc);
      const vs = this.vAt(scx);
      const left = this.screenX(tc - wdt / 2 / dd), right = this.screenX(tc + wdt / 2 / dd);
      const hPx = size * vs / dd, wPx = right - left;
      const footY = hor + (EYE - (s.z ?? 0)) * vs / dd;
      const top = footY - hPx;
      const o = s.out!;
      o.sx = scx; o.sy = top; o.scale = vs / dd; o.depth = d;
      const x0 = Math.max(0, Math.ceil(left)), x1 = Math.min(W - 1, Math.floor(right));
      const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(H - 1, Math.floor(footY));
      if (x0 > x1 || y0 > y1 || wPx <= 0) continue;
      const tx = Math.floor(s.x / TILE), ty = Math.floor(s.y / TILE);
      // une silhouette reste lisible au bord de la lanterne ; les créatures (lit) gardent un éclairage minimal plus
      // haut, comme les sprites de Doom qui ne plongent jamais dans le noir complet de leur secteur
      const k = s.bright ? 1.1 : Math.max(d < vis * 1.15 ? (s.lit ?? 0.4) : 0, shade(d, tx, ty));
      const a = s.alpha ?? 1, fl = s.flash ?? 0;
      // éclair blanc d'un coup reçu (teinte pleine blanche) : plein feu, même dans le noir
      const whiteFill = s.fill === 0xffffff;
      const kk = whiteFill ? 1.05 : fl > 0 ? Math.max(k, fl) : k;
      const tr = s.tint !== undefined ? ((s.tint >> 16) & 255) / 255 : 1;
      const tg = s.tint !== undefined ? ((s.tint >> 8) & 255) / 255 : 1;
      const tb = s.tint !== undefined ? (s.tint & 255) / 255 : 1;
      for (let x = x0; x <= x1; x++) {
        let u = Math.floor((x - left) / wPx * tex.w);
        if (u < 0 || u >= tex.w) continue;
        if (s.flip) u = tex.w - 1 - u;
        let any = false;
        for (let y = y0; y <= y1; y++) {
          const o2 = y * W + x;
          if (depth[o2] < d) continue;
          const v = Math.floor((y - top) / hPx * tex.h);
          if (v < 0 || v >= tex.h) continue;
          const c = tex.px[v * tex.w + u];
          const ca = c >>> 24;
          if (ca < 128) continue;
          let r = (c & 255) * tr, gg = ((c >> 8) & 255) * tg, b = ((c >> 16) & 255) * tb;
          if (s.fill !== undefined) { r = (s.fill >> 16) & 255; gg = (s.fill >> 8) & 255; b = s.fill & 255; }
          if (fl > 0) { r += (255 - r) * fl; gg += (255 - gg) * fl; b += (255 - b) * fl; }
          const col = mix(s.bright || whiteFill ? rgb(r, gg, b) : tinted(rgb(r, gg, b)), kk, fog);
          buf[o2] = a >= 1 ? col : blend(buf[o2], col, a);
          if (a >= 0.5) depth[o2] = d;
          any = true;
        }
        if (any) o.visible = true;
      }
      if (s.aura !== undefined && o.visible) this.auraOutline(x0, x1, y0, y1, d, s.aura, f.t);
      else if (s.edge !== undefined && o.visible && a >= 0.5) this.edgeOutline(x0, x1, y0, y1, d, s.edge);
    }

    this.ctx.putImageData(this.img, 0, 0);
  }

  /**
   * Vue de dessus du Maître (11/12) : le même décor 3D, vu du ciel en projection oblique. Le sol garde exactement
   * les coordonnées de la vue 2D (rect = zone vue, en px du jeu), donc sélection, pièges et minimap restent justes ;
   * ce qui est en hauteur monte à l'écran de kz par tuile (murs) ou kzObj (objets). Les sprites se dressent face à
   * la caméra en pleine hauteur, comme dans la vue 2D. ambient : lumière de fond (le Maître voit tout son donjon).
   */
  renderTop(rect: { x: number; y: number; w: number; h: number }, sprites: Sprite3D[], f: FpsFrame,
    opt: { kz: number; kzObj: number; ambient: [number, number, number]; extraModels?: GLModel[] }) {
    const gl = this.gl, g = this.grid;
    if (!gl || !g) return;
    const { W, H } = this;
    if (this.glDirty) {
      this.glDirty = false;
      gl.setLevel({
        grid: g, wallH: WALL_H, walls: this.walls, floors: this.floors, cellFloor: this.cellFloor, cellWall: this.cellWall, noBars: this.noBars, ceil: this.ceil!,
        water: this.water, lava: this.lava, bars: this.bars!, doors: this.doors, exitTile: this.exitTile,
        abyss: this.abyss, rim: this.rim, bank: this.bank,
      });
    }
    const x0 = rect.x / TILE, y0 = rect.y / TILE, x1 = (rect.x + rect.w) / TILE, y1 = (rect.y + rect.h) / TILE;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    // lumières du moment, puis la carte de lumière (torches soufflées par les Ténèbres)
    const lf = this.field!;
    lf.beginFrame();
    if (f.lights) for (const L of f.lights) {
      const lx = L.x / TILE, ly = L.y / TILE;
      if (lx < x0 - 8 || lx > x1 + 8 || ly < y0 - 8 || ly > y1 + 8) continue;
      lf.addDynamic(lx, ly, L.r / TILE, L.k, L.color);
    }
    const dark = Math.max(0, Math.min(1, f.dark ?? 0));
    lf.bake(1 - dark * (1 - DARK.torchLeft));
    const lr = this.lrgb, amb = opt.ambient;
    // matrices : sol identique à la vue 2D ; profondeur le long de la direction de projection (0, kz, 1)
    const sx = 2 / (x1 - x0), sy = 2 / (y1 - y0), dz = 1 / 400;
    const mk = (kz: number) => new Float32Array([sx, 0, 0, 0, 0, -sy, -opt.kz * dz, 0, 0, sy * kz, -dz, 0, -cx * sx, cy * sy, cy * opt.kz * dz, 1]);
    const vpWorld = mk(opt.kz);
    const pxw = (x1 - x0) / W;
    const c3 = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
    // sprites et objets dans la zone vue, triés du nord (loin) au sud (près)
    const zk = 1 / opt.kz;   // un sprite debout garde sa hauteur à l'écran
    const list = sprites.filter((s) => {
      s.out = s.out ?? { sx: 0, sy: 0, scale: 0, visible: false, depth: 0 };
      const x = s.x / TILE, y = s.y / TILE;
      s.out.visible = x > x0 - 2 && x < x1 + 2 && y > y0 - 1 && y < y1 + 4;
      return s.out.visible;
    }).sort((a, b) => (a.y + (a.z ?? 0) * TILE * 0.2) - (b.y + (b.z ?? 0) * TILE * 0.2));
    const out: GLSprite[] = [], models: GLModel[] = [...(opt.extraModels ?? [])];
    for (const s of list) {
      const tex = s.tex, z = s.z ?? 0;
      const size = s.size ?? tex.h * SPRITE_K;
      if (size <= 0) continue;
      const wdt = size * tex.w / tex.h * (s.wk ?? 1);
      const lx = s.x / TILE, ly = s.y / TILE;
      lf.sample(lx, ly, lr);
      const r = amb[0] + lr[0], g2 = amb[1] + lr[1], b = amb[2] + lr[2], m = Math.max(r, g2, b, 0.001);
      const k0 = Math.min(1.2, m);
      const k = s.bright ? 1.1 : Math.max(s.lit ?? 0.55, k0);
      const a = s.alpha ?? 1, fl = s.flash ?? 0;
      const whiteFill = s.fill === 0xffffff;
      const kk = whiteFill ? 1.05 : fl > 0 ? Math.max(k, fl) : k;
      let outline: [number, number, number] | null = null;
      if (s.aura !== undefined) {
        const p = 0.6 + 0.4 * Math.sin(f.t * 8), c = s.aura;
        outline = [Math.min(1, (((c >> 16) & 255) * p + 60 * (1 - p)) / 255), (((c >> 8) & 255) * p) / 255, Math.min(1, ((c & 255) * p + 40) / 255)];
      } else if (!s.bright && a >= 0.5) outline = c3(s.edge ?? 0x06040a);
      if (s.model) {
        const md = s.model;
        if (md.outline !== undefined && s.aura === undefined) outline = c3(md.outline);
        models.push({
          kind: md.kind, cx: lx, cy: ly, z, yaw: md.yaw, scale: md.scale ?? 1, open: md.open ?? 0, roll: md.roll ?? 0,
          k: Math.max(s.lit ?? 0.4, 0.55), tint: s.tint !== undefined ? c3(s.tint) : [1, 1, 1], glow: c3(md.glow ?? 0xffffff),
          flash: Math.max(fl, whiteFill ? 0.8 : 0), outline: a >= 0.5 ? outline ?? c3(0x06040a) : null, ow: Math.min(2, md.ow ?? 1.6),
        });
        continue;
      }
      const hPx = size / pxw, wPx = wdt / pxw;
      const pv = Math.max(1, Math.ceil(tex.h / Math.max(1, hPx))), pu = Math.max(1, Math.ceil(tex.w / Math.max(1, wPx)));
      const padV = pv * size / tex.h, padU = pu * wdt / tex.w;
      out.push({
        tex, cx: lx, cy: ly, zb: (z - padV) * zk, zt: (z + size + padV) * zk, hw: wdt / 2 + padU, s: 1, pu, pv,
        k: kk, lt: s.bright || whiteFill ? [1, 1, 1] : [r / m, g2 / m, b / m],
        tint: s.tint !== undefined ? c3(s.tint) : [1, 1, 1], fill: s.fill !== undefined ? c3(s.fill) : null,
        flash: fl, plain: !!s.bright || whiteFill, alpha: a, outline, flip: !!s.flip,
      });
    }
    const decals: GLDecal[] = [];
    for (const dc of f.decals ?? []) {
      const rr = (dc.lane ? dc.lane.len : dc.r) / TILE, dx = dc.x / TILE, dy = dc.y / TILE;
      if (dx + rr < x0 || dx - rr > x1 || dy + rr < y0 || dy - rr > y1) continue;
      decals.push({
        cx: dx, cy: dy, rr, tex: dc.tex, tint: c3(dc.tint ?? 0xffffff), color: c3(dc.color ?? 0xff3030), a: dc.a,
        ring: !!dc.ring, mode: dc.tex ? 3 : dc.lane ? 2 : dc.sector ? 1 : 0,
        dir: dc.lane?.dir ?? dc.sector?.dir ?? 0, half: dc.sector?.half ?? 0, lw: dc.lane ? dc.lane.w / TILE : 0, prog: dc.prog ?? -1,
      });
    }
    gl.render({
      // œil loin au sud et en hauteur : l'ombrage par facette éclaire les faces sud et le dessus des murs
      px: cx, py: y1 + 30, dx: 0, dy: -1, eye: 40, hor: H / 2, vis: 1e4, t: f.t, plane: 1, pan: 0, proj: W / 2, hf: 1, vmin: W / 2,
      fog: this.fog, lantern: amb, light: lf.out, lightW: lf.w, lightH: lf.h, lightDirty: lf.version !== this.fieldVer,
      dark, grade: this.grade,
      door: (f.exitAlarm ? 5 : 0) + Math.max(0, Math.min(4, f.exitPlanks ?? 4)), sprites: out, models, decals,
      top: { vp: vpWorld, vpObj: mk(opt.kzObj), vpSpr: vpWorld, x0, y0, x1, y1, pxw },
    });
    this.fieldVer = lf.version;
    this.gl!.present(null);
  }

  /** Rendu WebGL : décor 3D façon PS1, sprites cernés de noir. Mêmes sorties (sprite.out, wallDepth) que le raycaster. */
  private renderGL(cam: FpsCamera, sprites: Sprite3D[], f: FpsFrame, vis: number, hor: number, EYE: number,
    shadeP: (d: number, x: number, y: number) => number, dark: number) {
    const gl = this.gl!, g = this.grid!, { W, H } = this;
    const { px, py, dx, dy } = this.cam;
    const gw = g.w, gh = g.h, tiles = g.tiles;
    if (this.glDirty) {
      this.glDirty = false;
      gl.setLevel({
        grid: g, wallH: WALL_H, walls: this.walls, floors: this.floors, cellFloor: this.cellFloor, cellWall: this.cellWall, noBars: this.noBars, ceil: this.ceil!,
        water: this.water, lava: this.lava, bars: this.bars!, doors: this.doors, exitTile: this.exitTile,
        abyss: this.abyss, rim: this.rim, bank: this.bank,
      });
    }
    // distance du premier mur par colonne (repères cachés derrière les murs, sprites masqués)
    const rdx = this.rdx, rdy = this.rdy, colTan = this.colTan;
    for (let x = 0; x < W; x++) { rdx[x] = dx - dy * colTan[x]; rdy[x] = dy + dx * colTan[x]; }
    for (let x = 0; x < W; x++) {
      const rx = rdx[x], ry = rdy[x];
      let mapX = Math.floor(px), mapY = Math.floor(py);
      const ddx = rx === 0 ? 1e30 : Math.abs(1 / rx), ddy = ry === 0 ? 1e30 : Math.abs(1 / ry);
      const stepX = rx < 0 ? -1 : 1, stepY = ry < 0 ? -1 : 1;
      let sdx = rx < 0 ? (px - mapX) * ddx : (mapX + 1 - px) * ddx;
      let sdy = ry < 0 ? (py - mapY) * ddy : (mapY + 1 - py) * ddy;
      let dist = 1e9, res = 1e9;
      for (let n = 0; n < 64; n++) {
        let side: number;
        if (sdx < sdy) { sdx += ddx; mapX += stepX; side = 0; } else { sdy += ddy; mapY += stepY; side = 1; }
        const tt = mapX < 0 || mapY < 0 || mapX >= gw || mapY >= gh ? WALL : tiles[mapY * gw + mapX];
        dist = side === 0 ? sdx - ddx : sdy - ddy;
        if (tt === WALL) { res = dist; break; }
        if (dist > vis * 3) break;
      }
      this.colDepth[x] = res;
    }
    const lf = this.field!;

    // sprites
    const list: { s: Sprite3D; d: number; lat: number }[] = [];
    for (const s of sprites) {
      const ox = s.x / TILE - px, oy = s.y / TILE - py;
      const lat = -dy * ox + dx * oy, d = dx * ox + dy * oy;
      s.out = s.out ?? { sx: 0, sy: 0, scale: 0, visible: false, depth: 0 };
      s.out.visible = false;
      if (d < 0.15 || d > vis * (s.farSee ? 3 : 1.05)) continue;
      list.push({ s, d, lat });
    }
    list.sort((a, b) => b.d - a.d);
    const out: GLSprite[] = [];
    const models: GLModel[] = [];
    const c3 = (c: number): [number, number, number] => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
    for (const { s, d, lat } of list) {
      const tex = s.tex;
      const z = s.z ?? 0;
      const size = Math.min(WALL_H * 0.92 - z, s.size ?? tex.h * SPRITE_K);
      if (size <= 0) continue;
      const wdt = size * tex.w / tex.h * (s.wk ?? 1);
      const dd = d < SPRITE_NEAR ? SPRITE_NEAR : d;
      const tc = lat / d;
      const scx = this.screenX(tc), vs = this.vAt(scx);
      const left = this.screenX(tc - wdt / 2 / dd), right = this.screenX(tc + wdt / 2 / dd);
      const hPx = size * vs / dd, wPx = right - left;
      const footY = hor + (EYE - z) * vs / dd, top = footY - hPx;
      const o = s.out!;
      o.sx = scx; o.sy = top; o.scale = vs / dd; o.depth = d;
      const x0 = Math.max(0, Math.ceil(left)), x1 = Math.min(W - 1, Math.floor(right));
      if (x0 > x1 || Math.max(0, top) > Math.min(H - 1, footY) || wPx <= 0) continue;
      for (let x = x0, st = Math.max(1, (x1 - x0) >> 3); x <= x1; x += st) if (this.colDepth[x] > d) { o.visible = true; break; }
      if (!o.visible && this.colDepth[x1] > d) o.visible = true;
      const k = s.bright ? 1.1 : Math.max(d < vis * 1.15 ? (s.lit ?? 0.4) : 0, shadeP(d, s.x / TILE, s.y / TILE));
      const a = s.alpha ?? 1, fl = s.flash ?? 0;
      const whiteFill = s.fill === 0xffffff;
      const kk = whiteFill ? 1.05 : fl > 0 ? Math.max(k, fl) : k;
      // contour façon BD : noir pour les personnages et les objets, couleur pulsée pour le monstre incarné
      let outline: [number, number, number] | null = null;
      if (s.aura !== undefined) {
        const p = 0.6 + 0.4 * Math.sin(f.t * 8), c = s.aura;
        outline = [Math.min(1, (((c >> 16) & 255) * p + 60 * (1 - p)) / 255), (((c >> 8) & 255) * p) / 255, Math.min(1, ((c & 255) * p + 40) / 255)];
      } else if (!s.bright && a >= 0.5) outline = c3(s.edge ?? 0x06040a);
      if (s.model) {
        const md = s.model;
        if (md.outline !== undefined && s.aura === undefined) outline = c3(md.outline);
        models.push({
          kind: md.kind, cx: s.x / TILE, cy: s.y / TILE, z, yaw: md.yaw, scale: md.scale ?? 1, open: md.open ?? 0, roll: md.roll ?? 0,
          k: s.lit ?? 0.4, tint: s.tint !== undefined ? c3(s.tint) : [1, 1, 1], glow: c3(md.glow ?? 0xffffff),
          flash: Math.max(fl, whiteFill ? 0.8 : 0), outline: a >= 0.5 ? outline ?? c3(0x06040a) : null, ow: md.ow ?? 2.4,
        });
        continue;
      }
      const pv = Math.max(1, Math.ceil(tex.h / Math.max(1, hPx))), pu = Math.max(1, Math.ceil(tex.w / Math.max(1, wPx)));
      const padV = pv * size / tex.h, padU = pu * wdt / tex.w;
      out.push({
        tex, cx: s.x / TILE, cy: s.y / TILE, zb: z - padV, zt: z + size + padV, hw: wdt / 2 + padU, s: d / dd, pu, pv,
        k: kk, lt: s.bright || whiteFill ? [1, 1, 1] : [this.tR, this.tG, this.tB],
        tint: s.tint !== undefined ? c3(s.tint) : [1, 1, 1], fill: s.fill !== undefined ? c3(s.fill) : null,
        flash: fl, plain: !!s.bright || whiteFill, alpha: a, outline, flip: !!s.flip,
      });
    }
    // marques au sol
    const decals: GLDecal[] = [];
    for (const dc of f.decals ?? []) {
      const rr = (dc.lane ? dc.lane.len : dc.r) / TILE;
      if (Math.hypot(dc.x / TILE - px, dc.y / TILE - py) >= vis + rr) continue;
      decals.push({
        cx: dc.x / TILE, cy: dc.y / TILE, rr, tex: dc.tex, tint: c3(dc.tint ?? 0xffffff), color: c3(dc.color ?? 0xff3030), a: dc.a,
        ring: !!dc.ring, mode: dc.tex ? 3 : dc.lane ? 2 : dc.sector ? 1 : 0,
        dir: dc.lane?.dir ?? dc.sector?.dir ?? 0, half: dc.sector?.half ?? 0, lw: dc.lane ? dc.lane.w / TILE : 0, prog: dc.prog ?? -1,
      });
    }
    let vMin = this.proj;
    if (this.pan !== 0) for (let x = 0; x < W; x++) if (this.colV[x] < vMin) vMin = this.colV[x];
    gl.render({
      px, py, dx, dy, eye: EYE, hor, vis, t: f.t, plane: this.plane, pan: this.pan, proj: this.proj, hf: this.hf, vmin: vMin,
      fog: this.fogShift > 0.01 ? mixFog(this.fog, 0xff140630, this.fogShift) : this.fog, lantern: this.lantern, light: lf.out, lightW: lf.w, lightH: lf.h, lightDirty: lf.version !== this.fieldVer,
      dark, grade: this.grade,
      door: (f.exitAlarm ? 5 : 0) + Math.max(0, Math.min(4, f.exitPlanks ?? 4)), sprites: out, models, decals,
    });
    this.fieldVer = lf.version;
    // calque de l'arme : vidé pour l'image qui vient (l'arme se dessine après le décor, puis present() compose)
    if (this.ovWas || this.ovUsed) this.ctx.clearRect(0, 0, W, H);
  }

  /**
   * Contour sombre d'un pixel autour d'un sprite déjà dessiné (pixels de profondeur = d), seulement sur ce qui est
   * derrière lui : la silhouette se détache du décor chargé (sprites détourés de Doom / Barony).
   */
  private edgeOutline(x0: number, x1: number, y0: number, y1: number, d: number, col: number) {
    const { W, H, buf, depth } = this;
    const c = rgb((col >> 16) & 255, (col >> 8) & 255, col & 255);
    for (let y = Math.max(1, y0 - 1); y <= Math.min(H - 2, y1 + 1); y++) {
      const row = y * W;
      for (let x = Math.max(1, x0 - 1); x <= Math.min(W - 2, x1 + 1); x++) {
        const o = row + x;
        if (depth[o] <= d) continue;   // le sprite lui-même, ou plus proche que lui
        if (depth[o - 1] === d || depth[o + 1] === d || depth[o - W] === d || depth[o + W] === d) buf[o] = c;
      }
    }
  }

  /** Liseré qui pulse autour d'un sprite déjà dessiné (pixels de profondeur = d). */
  private auraOutline(x0: number, x1: number, y0: number, y1: number, d: number, color: number, t: number) {
    const { W, buf, depth } = this;
    const k = 0.6 + 0.4 * Math.sin(t * 8);
    const col = rgb(((color >> 16) & 255) * k + 60 * (1 - k), ((color >> 8) & 255) * k, (color & 255) * k + 40);
    const on = (x: number, y: number) => depth[y * W + x] === d;
    for (let y = Math.max(1, y0 - 1); y <= Math.min(this.H - 2, y1 + 1); y++)
      for (let x = Math.max(1, x0 - 1); x <= Math.min(W - 2, x1 + 1); x++) {
        if (on(x, y)) continue;
        if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) { buf[y * W + x] = col; }
      }
  }

  /** Couleur du sol sous une marque (piège, toile, cercle d'attaque). */
  private decalAt(decs: (Decal & { cx: number; cy: number; rr: number })[], fx: number, fy: number, col: number, t: number) {
    for (const d of decs) {
      const ox = fx - d.cx, oy = fy - d.cy;
      if (ox > d.rr || ox < -d.rr || oy > d.rr || oy < -d.rr) continue;
      if (d.tex) {
        const u = ((ox / d.rr * 0.5 + 0.5) * d.tex.w) | 0, v = ((oy / d.rr * 0.5 + 0.5) * d.tex.h) | 0;
        if (u < 0 || v < 0 || u >= d.tex.w || v >= d.tex.h) continue;
        let c = d.tex.px[v * d.tex.w + u];
        if ((c >>> 24) < 100) continue;
        if (d.tint !== undefined && d.tint !== 0xffffff) c = mulTint(c, d.tint);
        col = blend(col, c, d.a);
        continue;
      }
      const cc = d.color ?? 0xff3030;
      const c = rgb((cc >> 16) & 255, (cc >> 8) & 255, cc & 255);
      if (d.lane) {
        // couloir de charge : rectangle devant le monstre
        const ux = Math.cos(d.lane.dir), uy = Math.sin(d.lane.dir);
        const along = ox * ux + oy * uy, across = Math.abs(-ox * uy + oy * ux), w = d.lane.w / TILE;
        if (along < 0 || along > d.rr || across > w) continue;
        const edge = w - across < 0.1 || (d.prog !== undefined && Math.abs(along - d.rr * d.prog) < 0.12);
        col = blend(col, c, edge ? Math.min(1, d.a + 0.4) : d.a * (0.7 + 0.3 * Math.sin(t * 12)));
        continue;
      }
      const r = Math.hypot(ox, oy);
      if (r > d.rr) continue;
      if (d.sector) {
        let da = Math.atan2(oy, ox) - d.sector.dir;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        if (Math.abs(da) > d.sector.half) continue;
      }
      const edge = d.rr - r < 0.12 || (d.prog !== undefined && Math.abs(r - d.rr * d.prog) < 0.1);
      if (d.ring) { if (d.rr - r < 0.14) col = blend(col, c, d.a); }
      else col = blend(col, c, edge ? Math.min(1, d.a + 0.35) : d.a * (0.7 + 0.3 * Math.sin(t * 12)));
    }
    return col;
  }

  /** Couleur multipliée par la teinte de la dernière lumière calculée. */
  private tint(c: number) {
    return rgb(((c & 255) * this.tR) | 0, (((c >> 8) & 255) * this.tG) | 0, (((c >> 16) & 255) * this.tB) | 0);
  }

  /** Une colonne de mur (ou de grille ajourée) à la distance donnée. */
  private drawColumn(x: number, dist: number, side: number, rx: number, ry: number, px: number, py: number,
    tex: Tex, cut: boolean, hor: number, k: number, fog: number, proj: number) {
    const { W, H, buf, depth } = this;
    let wallX = side === 0 ? py + dist * ry : px + dist * rx;
    wallX -= Math.floor(wallX);
    let u = Math.floor(wallX * tex.w);
    if ((side === 0 && rx > 0) || (side === 1 && ry < 0)) u = tex.w - 1 - u;
    const top = hor - (WALL_H - this.cam.eye) * proj / dist, bot = hor + this.cam.eye * proj / dist;
    const span = bot - top;
    const y0 = Math.max(0, Math.ceil(top)), y1 = Math.min(H - 1, Math.floor(bot));
    // les murs sont des briques de TILE px de haut : on répète la texture sur WALL_H
    const reps = WALL_H;
    for (let y = y0; y <= y1; y++) {
      const o = y * W + x;
      if (depth[o] < dist) continue;
      const v = Math.floor(((y - top) / span * reps % 1) * tex.h);
      const c = tex.px[v * tex.w + u];
      if (cut && (c >>> 24) < 128) continue;
      buf[o] = mix(this.tint(c), k, fog);
      depth[o] = dist;
    }
  }
}

// ── Petites aides couleur (ABGR) ──
function rgb(r: number, g: number, b: number) {
  return (255 << 24) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
}
/** Assombrit une couleur vers le brouillard selon k (0 = brouillard, 1 = couleur, >1 = éclairci). */
/** Mélange de deux couleurs ABGR. */
function mixFog(a: number, b: number, k: number) {
  const ch = (sh: number) => Math.round(((a >>> sh) & 255) * (1 - k) + ((b >>> sh) & 255) * k);
  return ((255 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
}
function mix(c: number, k: number, fog: number) {
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  const fr = fog & 255, fg = (fog >> 8) & 255, fb = (fog >> 16) & 255;
  if (k >= 1) {
    const e = k - 1;
    return rgb(r + (255 - r) * e * 0.3 + r * e * 0.5, g + (255 - g) * e * 0.2 + g * e * 0.4, b + b * e * 0.2);
  }
  return rgb(fr + (r - fr) * k, fg + (g - fg) * k, fb + (b - fb) * k);
}
function mulTint(c: number, tint: number) {
  return rgb(((c & 255) * ((tint >> 16) & 255)) >> 8, (((c >> 8) & 255) * ((tint >> 8) & 255)) >> 8, (((c >> 16) & 255) * (tint & 255)) >> 8);
}
function blend(dst: number, src: number, a: number) {
  const r = (dst & 255) * (1 - a) + (src & 255) * a;
  const g = ((dst >> 8) & 255) * (1 - a) + ((src >> 8) & 255) * a;
  const b = ((dst >> 16) & 255) * (1 - a) + ((src >> 16) & 255) * a;
  return rgb(r | 0, g | 0, b | 0);
}

/** Barreaux de fer des grilles du cœur (transparents entre les barreaux). */
function makeBars(): Tex {
  const w = 32, h = 32, px = new Uint32Array(w * h);
  const iron = rgb(70, 66, 74), hi = rgb(120, 114, 126), dark = rgb(34, 30, 38);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const bx = x % 8;
    let c = 0;
    if (bx === 3 || bx === 4) c = bx === 3 ? hi : iron;
    else if (bx === 5) c = dark;
    if (y === 4 || y === 5 || y === 26 || y === 27) c = y % 2 ? iron : hi;
    px[y * w + x] = c;
  }
  return { w, h, px };
}

/** Porte du donjon : embrasure où entre le jour, planches de la barricade (0-4), lueur rouge en cas d'alerte. */
function makeDoor(planks: number, alarm: boolean): Tex {
  const w = 32, h = 32, px = new Uint32Array(w * h);
  const stone = rgb(90, 80, 74), stoneD = rgb(52, 44, 40);
  const day = alarm ? rgb(255, 150, 110) : rgb(255, 244, 208), dayHi = alarm ? rgb(255, 200, 170) : rgb(255, 252, 236);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inArch = x >= 6 && x <= 25 && (y >= 8 || Math.hypot(x - 15.5, y - 8) < 10);
    const edge = !inArch && x >= 4 && x <= 27 && (y >= 6 || Math.hypot(x - 15.5, y - 8) < 12);
    px[y * w + x] = inArch ? (x > 10 && x < 15 ? dayHi : day) : edge ? stoneD : ((x + y * 3) % 7 === 0 ? stoneD : stone);
  }
  for (let i = 0; i < planks; i++) {
    const y0 = 9 + i * 6;
    for (let y = y0; y < y0 + 4; y++) for (let x = 3; x < 29; x++)
      px[y * w + x] = y === y0 + 3 ? rgb(90, 58, 30) : (i % 2 ? rgb(138, 90, 48) : rgb(154, 104, 56));
    px[(y0 + 1) * w + 6] = px[(y0 + 1) * w + 25] = rgb(192, 192, 200);
  }
  return { w, h, px };
}
