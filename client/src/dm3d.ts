// ─────────────────────────────────────────────────────────────
//  Vue 3D du Maître (11/12) : le donjon des héros, vu du ciel.
//  Même décor WebGL que la vue à la première personne (murs, sols,
//  gouffres, objets en volumes, monstres et héros en sprites cernés
//  de noir), en projection oblique : le sol garde exactement les
//  coordonnées de la vue 2D, si bien que la sélection, la pose des
//  pièges, la minimap et tout ce que Phaser dessine au sol restent
//  justes au pixel près. Le dessus des murs et ce qui est en hauteur
//  montent à l'écran.
//
//  La toile 3D est sous celle de Phaser (rendue transparente) : Phaser
//  ne dessine plus que l'interface du monde (cercles, barres de vie,
//  noms, aperçus de pose, effets). Une main géante en 3D suit le
//  curseur ; le Poing du ciel et la Claque l'animent.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import { TILE, FIST } from "../../shared/constants";
import { FpsView, setWallHeight, type Decal, type Sprite3D } from "./fps";
import type { GLModel } from "./fpsgl";
import { settings } from "./settings";
import type { GameScene } from "./GameScene";

/** Montée à l'écran par tuile de hauteur : murs (1,5 tuile → ~0,66 tuile à l'écran), objets en volume. */
const KZ = 0.44, KZ_OBJ = 0.62;
/** Hauteur de vol de la main (tuiles), sa taille. */
const HAND_Z = 2.3, HAND_SCALE = 2.1;

/** Geste en cours de la main. */
interface Gesture { k: "punch" | "smack"; x: number; y: number; dx: number; dy: number; t: number; dur: number; hit: number }

export class Dm3D {
  private view: FpsView | null = null;
  private failed = false;
  private levelKey = "";
  private gridRef: unknown = null;
  private size = "";
  private hidden = new Set<Phaser.GameObjects.GameObject>();
  private wasOn = false;
  // main : position lissée (px du jeu), hauteur, pose
  private hx = 0; private hy = 0; private hz = HAND_Z; private hYaw = 0; private hRoll = 0;
  private gestures: Gesture[] = [];
  private lastT = 0;

  constructor(private sc: GameScene) {}

  /** WebGL 2 disponible et vue choisie dans les Options. */
  wants() {
    const sc = this.sc;
    return settings.dm3d && !this.failed && sc.role === "dm" && !!sc.grid && !!sc.mapKey && !sc.arena;
  }
  get on() { return this.wasOn; }

  /** Annonce d'un geste de la main (Poing du ciel, Claque) ; hit : l'impact a eu lieu. */
  gesture(m: any, k: "punch" | "smack", hit: boolean) {
    const now = performance.now() / 1000;
    if (hit) {
      const g = this.gestures.find((q) => q.k === k && Math.abs(q.x - m.x) < 2 && Math.abs(q.y - m.y) < 2);
      if (g) g.hit = now;
      return;
    }
    const F = FIST[k];
    this.gestures.push({ k, x: m.x, y: m.y, dx: m.dx ?? 1, dy: m.dy ?? 0, t: now, dur: m.d ?? F.delay, hit: 0 });
  }

  frame(dt: number) {
    const sc = this.sc;
    const want = this.wants();
    if (want !== this.wasOn) this.toggle(want);
    if (!want) return;
    const game = document.getElementById("game")!;
    const cv = sc.game.canvas;
    const W = cv.width, H = cv.height;
    const sz = `${W}x${H}`;
    if (!this.view || sz !== this.size) {
      this.view?.destroy();
      try { this.view = new FpsView(game, W, H, true); } catch { this.view = null; }
      if (!this.view || !this.view.usesGL) { this.view?.destroy(); this.view = null; this.failed = true; this.toggle(false); return; }
      this.size = sz;
      this.levelKey = "";
      const c = this.view.canvas;
      c.className = "dm3d-view";
      game.insertBefore(c, game.firstChild);
    }
    const view = this.view, s = sc.state;
    view.setQualityRaw(1, settings.aa && (!settings.fxAuto || sc.fxLimit >= 1) ? 4 : 0, settings.glow && (!settings.fxAuto || sc.fxLimit >= 2));
    if (sc.mapKey !== this.levelKey) {
      this.levelKey = sc.mapKey;
      view.noBars = new Set(sc.leverDoors.flatMap((d) => d.tiles));
      setWallHeight(1.5);
      view.setLevel(sc.grid!, sc.biome, s.seed ?? 1, [], sc.fpsSpecial, sc.lighting());
      view.setExit(sc.fps.exitTile());
      this.gridRef = sc.grid;
    } else if (sc.grid !== this.gridRef) { view.setGrid(sc.grid!); this.gridRef = sc.grid; }

    // zone vue : celle de la caméra de Phaser, secousse comprise
    const cam = sc.cameras.main, wv = cam.worldView, sh = cam.shakeEffect as any;
    const rect = { x: wv.x - (sh?._offsetX ?? 0), y: wv.y - (sh?._offsetY ?? 0), w: wv.width, h: wv.height };
    const sprites: Sprite3D[] = [];
    const lights: { x: number; y: number; r: number; k: number; color?: number }[] = [];
    const decals: Decal[] = [];
    sc.fps.gatherTop(sprites, lights, decals, rect, dt);
    const models = this.handModels(dt, lights, decals);
    const amb = 1 - 0.28 * sc.darkK;
    view.renderTop(rect, sprites, {
      vision: 1e3, t: sc.time.now / 1000, lights, decals, dark: sc.darkK,
      exitPlanks: Math.ceil((s.barricade ?? 1) * 4 - 0.01), exitAlarm: false,
    }, { kz: KZ, kzObj: KZ_OBJ, ambient: [0.5 * amb, 0.47 * amb, 0.56 * amb], extraModels: models });
    this.hide();
  }

  /** La main géante : elle plane au-dessus du curseur (son ombre au sol marque le point visé) et frappe. */
  private handModels(_dt: number, lights: { x: number; y: number; r: number; k: number; color?: number }[], decals: Decal[]): GLModel[] {
    // temps réel (pas l'horloge lissée de la scène) : la main colle au curseur même quand les images ralentissent
    const sc = this.sc, now = performance.now() / 1000, dt = this.lastT ? Math.min(0.1, now - this.lastT) : 0;
    if (!settings.hand || sc.possessed) return [];
    const p = sc.input.activePointer;
    const wp = p.positionToCamera(sc.cameras.main) as Phaser.Math.Vector2;
    this.gestures = this.gestures.filter((g) => now - g.t < g.dur + 0.9);
    const g = this.gestures[0];
    let tx = wp.x, ty = wp.y, tz = HAND_Z, fist = !!sc.dragging || sc.tool?.k === "punch", yaw = 0, roll = 0, snap = false;
    const tool = sc.tool;
    if (tool?.k === "smack") { yaw = Math.atan2(sc.swipe.x, -sc.swipe.y) - Math.PI / 2; roll = 0.9; }
    if (g) {
      const u = (now - g.t) / g.dur;
      if (g.k === "punch") {
        fist = true; tx = g.x; ty = g.y; snap = true;
        // élan : la main monte, puis s'abat d'un coup ; elle reste un instant au sol après l'impact
        tz = u < 0.72 ? HAND_Z + 1.6 * Math.sin(Math.min(1, u / 0.72) * Math.PI / 2) : u < 1 ? Math.max(0.25, HAND_Z + 1.6 - (u - 0.72) / 0.28 * (HAND_Z + 1.35)) : 0.25 + Math.max(0, (u - 1.15) * g.dur) * 5;
        roll = 0;
      } else {
        // revers : la main arrive du côté d'où part le geste, au ras du sol, puis balaie
        fist = false; snap = true;
        yaw = Math.atan2(g.dx, -g.dy) - Math.PI / 2; roll = 1.2;
        const a = Math.min(1.3, u);
        const off = a < 0.6 ? -2.2 : -2.2 + (a - 0.6) / 0.7 * 5.2;
        tx = g.x + g.dx * off * TILE; ty = g.y + g.dy * off * TILE;
        tz = a < 0.6 ? 0.7 + (1 - a / 0.6) * 1.4 : 0.45;
        if (u > 1.3) tz = 0.45 + (u - 1.3) * 6;
      }
    }
    const k = snap ? Math.min(1, dt * 30) : Math.min(1, dt * 14);
    if (!this.lastT) { this.hx = tx; this.hy = ty; }
    this.lastT = now;
    this.hx += (tx - this.hx) * k; this.hy += (ty - this.hy) * k;
    this.hz += (tz - this.hz) * (snap ? 1 : Math.min(1, dt * 10));
    this.hYaw += (yaw - this.hYaw) * Math.min(1, dt * 12);
    this.hRoll += (roll - this.hRoll) * Math.min(1, dt * 12);
    // ombre de la main au sol (plus nette quand elle descend) et petite lueur violette
    const lowK = Math.max(0, 1 - this.hz / (HAND_Z + 2));
    decals.push({ x: this.hx, y: this.hy, r: (0.55 + 0.35 * (1 - lowK)) * TILE * 1.2, color: 0x000000, a: 0.3 + 0.35 * lowK });
    lights.push({ x: this.hx, y: this.hy, r: 2.2 * TILE, k: 0.25, color: 0xb090ff });
    // la main est dessinée au-dessus de son ombre : on recule son centre (le poignet est vers le sud)
    const sway = Math.sin(now * 2.1) * 0.06;
    return [{
      kind: fist ? "handFist" : "handOpen", cx: this.hx / TILE, cy: this.hy / TILE + 0.15, z: this.hz + sway * (snap ? 0 : 1),
      yaw: this.hYaw, scale: HAND_SCALE, open: 0, roll: this.hRoll,
      k: 0.85, tint: [1, 1, 1], glow: [1, 1, 1], flash: 0, outline: [0.05, 0.02, 0.08], ow: 1.6,
    }];
  }

  /** Ce que la 3D dessine n'est plus dessiné par Phaser (caméra principale seulement). */
  private hide() {
    const sc = this.sc, camId = sc.cameras.main.id;
    const now = new Set<Phaser.GameObjects.GameObject>(sc.fps.topSrc);
    for (const o of sc.children.list) {
      const d = (o as any).depth ?? 0, t = o.type;
      // carte, liquides, lueurs posées sur la carte, fonds en parallaxe, voile de lumière : la 3D les remplace
      if (o === sc.mapImg || o === sc.lightVeil || (d <= 1.3 && (t === "Image" || t === "Sprite" || t === "TileSprite")) || t === "TileSprite") now.add(o);
    }
    for (const g of sc.gateImgs.values()) now.add(g);
    for (const o of this.hidden) if (!now.has(o)) (o as any).cameraFilter &= ~camId;
    for (const o of now) (o as any).cameraFilter |= camId;
    this.hidden = now;
  }

  private toggle(on: boolean) {
    const sc = this.sc;
    this.wasOn = on;
    const cam = sc.cameras.main;
    if (on) {
      cam.setBackgroundColor("rgba(0,0,0,0)");
    } else {
      const camId = cam.id;
      for (const o of this.hidden) (o as any).cameraFilter &= ~camId;
      this.hidden.clear();
      this.view?.destroy(); this.view = null; this.size = "";
      cam.setBackgroundColor("#08070a");
      this.gestures = []; this.lastT = 0;
    }
    document.body.classList.toggle("dm3d", on);
    sc.applyFx();
  }
}
