// ─────────────────────────────────────────────────────────────
//  Mode « première personne » du héros local : relie la scène
//  Phaser (qui reste l'unique source de vérité : réseau, prédiction,
//  objets du jeu) à la vue en raycasting (fps.ts).
//  - commandes : souris (regard, pointeur capturé), ZQSD/WASD relatifs
//    au regard, flèches gauche/droite pour tourner ;
//  - sprites : héros (avec leur arme), monstres, projectiles, coffres,
//    leviers, cœur, main du Maître… lus dans les vues de la scène ;
//  - premier plan : arme de la classe, réticule, repères de coups,
//    chiffres de dégâts, noms des alliés.
// ─────────────────────────────────────────────────────────────
import { tip } from "./tips";
import Phaser from "phaser";
import { NIGHT, KEYS, KICK, BATK, BOSS, CLASSES, meleeReach, GAME, HERO, HERO_COLORS, INVASION, ITEMS, LICH, MST, MONSTERS, ROOMS, SPIDER, TILE, isBoss, CHAMP, CHAMP_INFO, isChamp, ANNEX, TRIAL, WELL, type ChampKind, type HeroClass, type MonsterKind } from "../../shared/constants";
import { WALL, lineOfSight, tileInRect } from "../../shared/dungeon";
import { DMATCH, DM_ITEMS, DM_ITEM_COLOR, DM_MOVE, isDmItem, type DmItem } from "../../shared/deathmatch";
import { doorShut, keyRoom } from "./landmarks";
import { FpsView, SPRITE_K, EYE_H, setWallHeight, wallHeight, type Decal, type Sprite3D, type Tex } from "./fps";
import { fpWeapon } from "./weapons";
import { objArt, FP_ART, artAttack, artDir, seedOf, artFp, artFpFrame, artDeath, artHurt, artHurtSide, artKick, artDown, KICK_ANIM_T } from "./art";
import { fxZ } from "./vfx";
import { LEG, RARITY_COLORS } from "../../shared/loot";
import { FpsGuide, type GuideInfo } from "./fpsguide";
import type { ModelKind } from "./fpsmodels";
import { PIXEL_FONT } from "./fonts";
import { PING_LABEL, PING_LIFE, hex } from "./ping";
import { settings } from "./settings";
import { play } from "./sfx";
import { heroTexKey } from "./textures";
import type { HeroDir } from "./pixelart";
import type { GameScene } from "./GameScene";

const wrap = (a: number) => Phaser.Math.Angle.Wrap(a);
const LOW_H = 225;                 // hauteur de la vue basse résolution (pixels)
const SENS = 0.0026;               // radians par pixel de souris (× réglage)
const TURN = 3.4;                  // radians/s aux flèches
const KILL_MARK = 0.32;          // durée de la marque de coup final sur le réticule (s)
/** Décors debout (images PixelLab) rendus en volumes dans la vue 3D. */
const EXTRA_MODELS: Record<string, ModelKind> = {
  pedestal: "pedestal", "deco-sarcophage": "sarcophagus", "deco-candelabre": "candle", "deco-cristaux": "crystals", "deco-stalagmite": "stalagmite",
  "deco-champignons": "mushrooms", "deco-brasero": "brazier", "deco-enclume": "anvil", "deco-wagonnet": "cart",
  heart_obelisk: "obelisk",
};
/** Simple décor (on n'interagit pas avec) : contour plus fin et violet sombre ; le noir épais reste aux objets à actionner. */
const DECOR_EDGE = { outline: 0x1c1228, ow: 1.3 };
/** Portée du regard au-delà de la lanterne (multiple de la vision) et pénombre à bout portant (retours du 11/12). */
const SIGHT = { dungeon: { far: 2.4, amb: 0.42 }, arena: { far: 3.4, amb: 0.6 } };
const HIT_REACT = 0.34;             // durée de la réaction d'un adversaire touché en deathmatch (s)
const PITCH_MAX = 0.6;             // regard vertical maximal (radians, ≈ 34° vers le haut ou le bas)

/** Éclat (étincelle, os, sang) projeté dans le monde : petit sprite soumis à la gravité. */
interface Shard { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; dur: number; tex: Tex; size: number; bright: boolean; rest: boolean }
const shardTex = new Map<number, Tex>();
/** Texture unie de 2×2 pixels (couleur ABGR mise en cache). */
function solidTex(rgb: number): Tex {
  let t = shardTex.get(rgb);
  if (!t) {
    const c = (255 << 24) | ((rgb & 255) << 16) | (((rgb >> 8) & 255) << 8) | ((rgb >> 16) & 255);
    t = { w: 2, h: 2, px: new Uint32Array([c, c, c, c]) };
    shardTex.set(rgb, t);
  }
  return t;
}

interface Float { x: number; y: number; text: string; color: string; size: number; t: number; dur: number; dx: number }
interface Flash { x: number; y: number; color: number; r: number; t: number; dur: number; ring: boolean }

/** Couleur d'une lumière à partir d'une teinte : même ton, jamais sombre ni trop saturé (une lumière reste claire). */
function lightTint(c: number) {
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, m = Math.max(r, g, b, 1);
  const f = (v: number) => Math.round(255 * (0.3 + 0.7 * v / m));
  return (f(r) << 16) | (f(g) << 8) | f(b);
}

const texTints = new WeakMap<Tex, number>();
/** Couleur moyenne des pixels opaques d'une image (calculée une fois) : la teinte de la lumière qu'elle émet. */
function texTint(t: Tex) {
  let c = texTints.get(t);
  if (c !== undefined) return c;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < t.px.length; i += 3) { const p = t.px[i]; if ((p >>> 24) < 128) continue; r += p & 255; g += (p >> 8) & 255; b += (p >> 16) & 255; n++; }
  c = n ? (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n) : 0xffffff;
  texTints.set(t, c);
  return c;
}

/** Yeux de l'Ombre (deux points pâles), visibles dans le noir. */
let EYES: Tex | null = null;
function eyesTex(): Tex {
  if (EYES) return EYES;
  const w = 9, h = 2, px = new Uint32Array(w * h);
  const on = (x: number, y: number, c: number) => { px[y * w + x] = c; };
  const hot = 0xfffff4d8, mid = 0xffffd890;   // ABGR : blanc bleuté, cyan pâle
  for (const x0 of [0, 6]) { on(x0, 0, mid); on(x0 + 1, 0, hot); on(x0 + 2, 0, mid); on(x0 + 1, 1, mid); }
  EYES = { w, h, px };
  return EYES;
}

export class FpsMode {
  view?: FpsView;
  hud?: HTMLCanvasElement;
  hctx?: CanvasRenderingContext2D;
  active = false;
  locked = false;
  /** Angle du regard (radians, repère du jeu). */
  yaw = 0;
  /** Regard vertical (radians, positif = vers le haut). */
  pitch = 0;
  private lookY = 0;
  /** Impact : gel de l'arme pendant le hitstop, recul de l'arme, à-coups de la caméra. */
  private freezeT = 0; private lastFreeze = 0;
  private recoil = 0; private recoilCrit = false;
  private kickP = 0; private kickY = 0; private kickVP = 0; private kickVY = 0;
  /** Tremblement d'impact (« trauma ») : monte à chaque coup porté, retombe vite ; l'écran tremble selon trauma². */
  private trauma = 0;
  private hurtFlash = 0;
  private shards: Shard[] = [];
  /** Éclats d'impact dessinés à l'écran au point touché (étoile blanche, traits dans le sens du coup). */
  private impacts: { x: number; y: number; t: number; crit: boolean; side: number }[] = [];
  private fovSet = -1;
  private levelKey = "";
  private gridRef: unknown = null;
  private expectUnlock = false;
  private bobT = 0; private bobK = 0;
  /** Mouvement de l'arme : respiration à l'arrêt, balancement en 8 à la marche, inertie quand on tourne. */
  private idleT = 0; private lastYaw = 0; private lastPitch = 0;
  private swayX = 0; private swayY = 0; private lean = 0;
  private swingT = 0; private swingDur = 0.25; private fin = false;
  /** Sens du coup de mêlée en cours : -1 = de droite à gauche, +1 = revers de gauche à droite, 0 = coup d'en haut. */
  private swingSide = -1; private swingAt = 0; private swingMelee = false;
  /** Esquive : lignes de vitesse au bord de l'écran et léger élargissement du champ (1 → 0). */
  private dashFx = 0;
  /** Archère : arc bandé (0..1) pendant que le clic est maintenu (tir chargé). */
  charge = 0;
  private skillT = 0; private skillCls = "";
  /** Coup de pied en cours (s restantes) : la botte part du bas de l'écran. */
  private kickT = 0;
  private static KICK_DUR = 0.36;
  private hurts: { a: number; t: number }[] = [];
  private floats: Float[] = [];
  private flashes: Flash[] = [];
  private texCache = new Map<string, Tex>();
  private deadT = 0;
  /** Jauges et noms des salles spéciales à dessiner cette image (repère du monde). */
  private widgets: { x: number; y: number; z: number; name: string; prog: number; color: number; done: boolean }[] = [];
  /** Zones annoncées au sol pour un temps donné (rochers, météores). */
  private zones: { x: number; y: number; r: number; color: number; t: number; dur: number; msg?: string }[] = [];
  /** Avertissement en gros au centre de l'écran (cette image). */
  private warn = "";
  /** Direction pour sortir de l'onde du cœur (angle monde), NaN sinon. */
  private warnAway = NaN;
  /** Jauge de la salle où l'on se tient (levier, prison…) : affichée autour du réticule. */
  private crossGauge: { prog: number; color: number; name: string } | null = null;
  /** Monstres qui préparent un coup tout près : « ! » au-dessus d'eux. */
  private bangs: Sprite3D[] = [];
  /** Cible sous le réticule (nom + vie) et mêlée à portée. */
  private target: { name: string; hp: number } | null = null;
  private inReach = false;
  private windSeen = new Set<string>();
  /** Butin qu'on vient de ramasser : carte affichée en bas de l'écran. */
  private loot: { k: string; tex?: string; name: string; desc: string; color: string; t: number } | null = null;
  /** Objets légendaires au sol (09/12) : colonne de lumière orange visible à travers le noir. */
  private legendPts: { x: number; y: number }[] = [];
  /** Un légendaire vient d'apparaître : annonce à l'écran. */
  onLegend(x: number, y: number) {
    if (!this.active) return;
    const d = Math.hypot(x - this.sc.pred.x, y - this.sc.pred.y) / TILE;
    this.legendFlash = { t0: performance.now() / 1000, d: Math.round(d) };
  }
  private legendFlash: { t0: number; d: number } | null = null;
  private lookX = 0;
  private mouseX = -1;
  private turnHeld = 0;
  private quickTurn = 0;
  private btnDown = false;
  private hitT = 0; private hitCrit = false; private killT = 0; private killBig = false;
  private resizeTimer = 0;
  /** Cap vers l'objectif (leviers, puis cœur) et coffres visibles (reflets). */
  private guide = new FpsGuide();
  private gi: GuideInfo | null = null;
  private chestPts: { x: number; y: number; gold: boolean }[] = [];
  /** Coffres vus à la frame précédente (pour jouer l'ouverture du couvercle quand l'un d'eux disparaît). */
  private chestSeen = new Map<string, { x: number; y: number; yaw: number; scale: number; tint?: number; tex: Tex }>();
  private chestOpen: { x: number; y: number; yaw: number; scale: number; tint?: number; tex: Tex; t: number }[] = [];
  /** Leviers à actionner : colonne de lumière (dessinée par l'interface, visible de loin). */
  private beams: { x: number; y: number; cyan?: boolean }[] = [];
  /** Ouverture animée des portes des leviers (0 fermée → 1 grande ouverte), par seuil. */
  private doorAnim = new Map<string, number>();
  /** Menaces hors du champ (chevrons au bord de l'écran) : angle relatif, gravité, préparation d'attaque. */
  private threats: { a: number; k: number; wind: boolean; aim?: boolean }[] = [];
  private aimSeen = new Set<string>();
  /** La capture de la souris a échoué : on tourne en approchant la souris des bords de l'écran. */
  lockFailed = false;
  /** Appelé quand le joueur libère la souris (Échap) en pleine partie : la scène ouvre la pause. */
  onLockLost: () => void = () => {};
  /** Vrai quand un menu ou un choix d'amélioration demande la souris. */
  isBlocked: () => boolean = () => false;

  constructor(private sc: GameScene) {}

  /** Écouteurs d'entrée (appelé à la fin de GameScene.create). */
  install() {
    const sc = this.sc, canvas = sc.game.canvas;
    // mouvements de souris lus directement dans le navigateur (et pas via Phaser) : le regard tourne sans butée
    document.addEventListener("mousemove", (e) => {
      if (!this.active) return;
      if (this.locked) { this.lookX += e.movementX; this.lookY += e.movementY; }
      else this.mouseX = e.clientX;
    });
    canvas.addEventListener("mousedown", () => {
      if (!this.active || this.locked || this.isBlocked()) return;
      // ce clic sert à reprendre la souris : il ne frappe pas
      if (!this.lockFailed) { sc.wantAtk = false; sc.wantSkill = false; sc.wantKick = false; }
      this.requestLock();
    });
    // bouton gauche suivi à part : Phaser ne voit pas toujours le relâchement quand la souris est capturée
    document.addEventListener("mousedown", (e) => { if (e.button === 0) this.btnDown = true; if (e.button === 2) this.btnRight = true; });
    document.addEventListener("mouseup", (e) => { if (e.button === 0) this.btnDown = false; if (e.button === 2) this.btnRight = false; });
    window.addEventListener("blur", () => { this.btnDown = false; this.btnRight = false; });
    // « Reprendre » dans la pause : on recapture la souris tout de suite (sans second clic)
    document.addEventListener("click", (e) => {
      const t = e.target as HTMLElement | null;
      if (this.active && t?.closest?.("#pause-resume")) setTimeout(() => { if (!this.isBlocked()) this.requestLock(); }, 0);
    });
    document.addEventListener("pointerlockchange", () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) this.lockFailed = false;
      this.mouseX = -1; this.btnDown = false;
      if (was && !this.locked && this.active && !this.expectUnlock) this.onLockLost();
      this.expectUnlock = false;
    });
    document.addEventListener("pointerlockerror", () => { this.lockFailed = true; });
    window.addEventListener("resize", () => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = window.setTimeout(() => { if (this.active) this.rebuildView(); }, 150);
    });
  }
  /** Capture la souris (le navigateur refuse parfois juste après un Échap : on le signale et on garde un plan B). */
  requestLock() {
    const canvas = this.sc.game.canvas as HTMLCanvasElement & { requestPointerLock(o?: object): Promise<void> | void };
    try {
      const r = canvas.requestPointerLock();
      if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => { this.lockFailed = true; });
    } catch { this.lockFailed = true; }
  }

  get wanted() {
    const sc = this.sc;
    return (sc.role === "hero" && settings.heroView === "fps" || this.stalkWanted) && !!sc.grid;
  }
  /** Bouton droit maintenu (bond de l'Ombre). */
  btnRight = false;
  /**
   * Nuit noire (11/12, choix de Pierre) : le Maître voit par les yeux de l'Ombre qu'il pilote, à la première personne,
   * en vision nocturne (verdâtre, héros en silhouettes blanches « chaudes »).
   */
  get stalkWanted() {
    const sc = this.sc, s = sc.state;
    if (sc.role !== "dm" || !s?.possessed || (s.rg?.night ?? 0) <= 0) return false;
    return s.monsters?.get(s.possessId)?.kind === "shade";
  }
  /** La vue active est celle de l'Ombre (Maître). */
  stalk = false;
  private stalkPrev: { x: number; y: number } | null = null;

  // ── Activation ─────────────────────────────────────────────
  private activate() {
    this.active = true;
    this.stalk = this.sc.role === "dm";
    this.rebuildView();
    this.sc.cameras.main.setVisible(false);
    document.body.classList.add("fps");
    if (this.stalk) {
      document.body.classList.add("stalk");
      const s = this.sc.state, m = s.monsters.get(s.possessId);
      this.yaw = m ? m.dir : 0; this.pitch = 0; this.stalkPrev = null;
      this.requestLock();
      return;
    }
    // on garde la direction de la vue de dessus (dernière visée, sinon l'orientation du héros)
    const sc = this.sc, last = sc.pending[sc.pending.length - 1] as any;
    const v = sc.heroes.get(sc.me);
    const a = typeof last?.r === "number" ? last.r : v ? v.wAng : NaN;
    this.yaw = Number.isFinite(a) && sc.mapKey === this.seenMap ? wrap(a) : this.bestYaw();
    if (sc.mapKey !== this.seenMap) this.pitch = 0;
    this.seenMap = sc.mapKey;
  }
  /** Dernier niveau vu en FPS (pas remis à zéro) : un nouveau niveau oriente la vue vers le passage le plus dégagé. */
  private seenMap = "";
  deactivate(keepLock = false) {
    if (!this.active) return;
    this.active = false;
    // la vue de dessus reprend là où le héros regardait
    const v = this.sc.heroes.get(this.sc.me);
    if (v) {
      v.wAng = this.yaw;
      const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
      if (Math.abs(sn) > Math.abs(c)) v.dir = sn < 0 ? "up" : "down"; else { v.dir = "side"; v.faceX = c < 0 ? -1 : 1; }
    }
    this.view?.destroy(); this.view = undefined; this.rollSet = 0;
    this.hud?.remove(); this.hud = undefined;
    this.levelKey = "";
    this.sc.cameras.main.setVisible(true);
    document.body.classList.remove("fps", "stalk");
    this.stalk = false;
    if (this.locked && !keepLock) { this.expectUnlock = true; document.exitPointerLock(); }
  }
  private rebuildView() {
    const parent = document.getElementById("game")!;
    this.view?.destroy();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.view = new FpsView(parent, Math.round(LOW_H * Math.min(2.4, Math.max(1, aspect))), LOW_H);
    // vision nocturne de l'Ombre : image verdâtre, les silhouettes « chaudes » (héros, en blanc plein) ressortent
    if (this.stalk) this.view.canvas.style.filter = "grayscale(1) sepia(1) hue-rotate(55deg) saturate(2.6) brightness(1.18) contrast(1.15)";
    this.levelKey = ""; this.gridRef = null;
    if (!this.hud) {
      this.hud = document.createElement("canvas");
      this.hud.className = "fps-hud";
      parent.appendChild(this.hud);
      this.hctx = this.hud.getContext("2d")!;
    }
    this.hud.width = window.innerWidth; this.hud.height = window.innerHeight;
  }

  /** Direction la plus dégagée autour du héros (à l'arrivée et après une réapparition). */
  private bestYaw() {
    const sc = this.sc, g = sc.grid!;
    let best = 0, bestD = -1;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      let d = 0;
      while (d < 20 && g.isFloorAt(sc.pred.x + Math.cos(a) * d * TILE, sc.pred.y + Math.sin(a) * d * TILE)) d += 0.25;
      if (d > bestD) { bestD = d; best = a; }
    }
    return best;
  }

  // ── Entrées : appelé par updateLocalHero ─────────────────────
  /** Déplacement (repère du monde) et visée à partir du clavier et de la souris. */
  input(dt: number): { mx: number; my: number; aim: number; held: boolean } {
    const k = this.sc.keys;
    this.yaw = wrap(this.yaw + this.lookX * SENS * settings.mouseSens);
    // regard vertical : souris vers le haut = lever la tête (sauf réglage inversé)
    this.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, this.pitch - this.lookY * SENS * settings.mouseSens * (settings.invertY ? -1 : 1)));
    this.lookX = 0; this.lookY = 0;
    // plan B sans capture : la souris près d'un bord fait tourner en continu
    if (!this.locked && this.lockFailed && this.mouseX >= 0 && !this.isBlocked()) {
      const W = window.innerWidth, e = W * 0.12;
      if (this.mouseX < e) this.yaw = wrap(this.yaw - TURN * dt * (1 - this.mouseX / e));
      else if (this.mouseX > W - e) this.yaw = wrap(this.yaw + TURN * dt * (1 - (W - this.mouseX) / e));
    }
    // flèches : rotation qui accélère si on la maintient
    const turn = (k.right.isDown ? 1 : 0) - (k.left.isDown ? 1 : 0);
    this.turnHeld = turn ? this.turnHeld + dt : 0;
    if (turn) this.yaw = wrap(this.yaw + turn * TURN * dt * (this.turnHeld > 0.25 ? 1.6 : 1));
    // demi-tour rapide (touche X)
    if (this.quickTurn > 0) { const st = Math.min(this.quickTurn, Math.PI * dt / 0.18); this.yaw = wrap(this.yaw + st); this.quickTurn -= st; this.pitch *= Math.max(0, 1 - dt * 12); }
    const fwd = (k.w.isDown || k.z.isDown || k.up.isDown ? 1 : 0) - (k.s.isDown || k.down.isDown ? 1 : 0);
    const str = (k.d.isDown ? 1 : 0) - (k.a.isDown || k.q.isDown ? 1 : 0);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let mx = c * fwd - s * str, my = s * fwd + c * str;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    const held = (this.locked || this.lockFailed) && !this.isBlocked() && (this.btnDown || this.sc.input.activePointer.leftButtonDown());
    return { mx, my, aim: this.yaw, held };
  }

  // ── Évènements de la scène ───────────────────────────────────
  onSwing(fin: boolean, cls: string, side = -1) {
    this.swingDur = classOf(cls).attack === "melee" ? (fin ? 0.36 : 0.24) : 0.2;
    this.swingT = this.swingDur; this.fin = fin; this.swingSide = side;
    this.swingAt = performance.now(); this.swingMelee = classOf(cls).attack === "melee";
  }
  /** Départ d'esquive : la vue s'élance (lignes de vitesse, champ qui s'ouvre, petit à-coup vers l'avant). */
  onDash() { if (!this.active) return; this.dashFx = 1; this.kick(-0.006, 0); }
  /** Demi-tour rapide (touche X). */
  turnAround() { if (this.active && this.quickTurn <= 0) this.quickTurn = Math.PI; }
  /** Touche V : regard remis à l'horizontale. */
  recenter() { if (this.active) this.pitch = 0; }
  /**
   * Portée du regard (retours du 11/12 : « on n'arrive pas à voir les ennemis au loin ») : la lanterne éclaire
   * toujours ~7 cases, mais au-delà le décor et les silhouettes restent visibles dans une pénombre qui s'éteint
   * vers 17 cases (22 dans l'arène du deathmatch, plus éclairée). Les Ténèbres du Maître la réduisent.
   */
  private sightRange() {
    const sc = this.sc, vis = (sc.heroCanSeeR / 0.92) / TILE, dk = Math.max(0, Math.min(1, sc.darkK ?? 0));
    const k = sc.arena ? SIGHT.arena : SIGHT.dungeon;
    // Nuit noire : la pénombre disparaît presque, seule la lanterne (réduite) perce le noir
    const nk = Math.max(0, Math.min(1, sc.nightK ?? 0));
    return { far: vis * k.far * (1 - 0.55 * nk), amb: k.amb * (1 - 0.8 * dk) * (1 - 0.9 * nk) };
  }
  /** Notre coup a touché : croix sur le réticule, arme qui marque un temps d'arrêt puis recule, éclats sur la cible. */
  onHitConfirm(crit: boolean, x?: number, y?: number, dx = 0, dy = 0, foe = false) {
    if (!this.active) return;
    this.hitT = 0.16; this.hitCrit = crit;
    const now = performance.now();
    // hitstop de l'arme et de la caméra, au plus un toutes les 100 ms (sinon les coups en zone saccadent) ;
    // contre un autre héros (deathmatch), l'arrêt est plus long : chaque coup compte et doit se sentir (11/12)
    if (now - this.lastFreeze >= 100) { this.freezeT = foe ? (crit ? 0.11 : 0.07) : crit ? 0.075 : 0.045; this.lastFreeze = now; }
    this.recoil = 1; this.recoilCrit = crit;
    // la caméra suit le sens du coup (à-coup latéral du côté où part la lame), plus fort sur le coup final
    // (le serveur confirme le coup un peu après le geste : on regarde le dernier coup de mêlée récent)
    const melee = this.swingMelee && performance.now() - this.swingAt < 600;
    const lat = melee ? this.swingSide * (this.fin ? 0 : 0.012) : (Math.random() - 0.5) * 0.006;
    const kf = foe && melee ? 1.5 : 1;
    this.kick((crit || (melee && this.fin) ? 0.026 : 0.012) * kf, (lat + (Math.random() - 0.5) * (crit ? 0.01 : 0.004)) * kf);
    // tremblement de l'écran au contact : léger sur un coup simple, franc sur un critique ou le coup final
    this.trauma = Math.min(1, this.trauma + (crit ? 0.55 : melee && this.fin ? 0.45 : 0.3) + (foe && melee ? 0.15 : 0));
    if (x === undefined || y === undefined) return;
    if (foe) {
      // un héros touché : giclée sombre (le sang reste sobre, façon Doom/Quake) et éclats dans le sens du coup
      this.impacts.push({ x, y, t: 0, crit, side: melee ? this.swingSide : 0 });
      let ux = dx, uy = dy;
      if (Math.hypot(ux, uy) < 0.1) { ux = x - this.sc.pred.x; uy = y - this.sc.pred.y; }
      const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
      const n = crit ? 18 : 10;
      for (let i = 0; i < n; i++) {
        const sp = (crit ? 4.5 : 3.2) * (0.4 + Math.random());
        const a = Math.atan2(uy, ux) + (Math.random() - 0.5) * 1.3;
        const blood = i % 3 !== 0;
        this.shard(x, y, 0.5 + Math.random() * 0.3, Math.cos(a) * sp, Math.sin(a) * sp, 1.2 + Math.random() * 2.5,
          0.3 + Math.random() * 0.25, blood ? (crit ? 0xc01818 : 0x9a1010) : 0xfff0c0, blood ? 0.07 : 0.045, !blood);
      }
      return;
    }
    // le monstre touché réagit du côté du coup (image de côté PixelLab, recul latéral, éclair blanc)
    let best = "", bd = 1.6 * TILE;
    this.sc.monsters.forEach((v: any, id: string) => { const d = Math.hypot(v.img.x - x, v.img.y - y); if (d < bd) { bd = d; best = id; } });
    if (best) { const v: any = this.sc.monsters.get(best); v.hitSide = melee ? this.swingSide : 0; v.hitAt = this.sc.time.now; v.hitCrit = crit; }
    this.impacts.push({ x, y, t: 0, crit, side: melee ? this.swingSide : 0 });
    // étincelles projetées dans le sens du coup (vers l'arrière de la cible)
    const sc = this.sc;
    let ux = dx, uy = dy;
    if (Math.hypot(ux, uy) < 0.1) { ux = x - sc.pred.x; uy = y - sc.pred.y; }
    const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
    const n = crit ? 14 : 7;
    for (let i = 0; i < n; i++) {
      const sp = (crit ? 4.5 : 3) * (0.4 + Math.random());
      const a = Math.atan2(uy, ux) + (Math.random() - 0.5) * 1.6;
      this.shard(x, y, 0.45 + Math.random() * 0.25, Math.cos(a) * sp, Math.sin(a) * sp, 1 + Math.random() * 2.5,
        0.22 + Math.random() * 0.2, i % 3 === 0 ? 0xffffff : crit ? 0xffb040 : 0xfff0b0, crit ? 0.06 : 0.045, true);
    }
  }
  /** Notre coup a achevé la cible : croix rouge plus grande et anneau qui s'ouvre sur le réticule. */
  onKillConfirm(big = false) {
    if (!this.active) return;
    this.killT = KILL_MARK; this.killBig = big;
    this.trauma = Math.min(1, this.trauma + (big ? 0.5 : 0.25));
  }
  /** Mort d'un monstre : vitesse de départ du corps, selon le dernier coup reçu, le poids et la force du coup. */
  private launchBody(d: any, cx: number, cy: number) {
    const mass: Record<string, number> = { brute: 0.5, scout: 0.9, goblin: 1.25, spiderling: 1.3, spider: 0.8 };
    const k = isBoss(d.kind) ? 0.2 : mass[d.kind] ?? 1;
    let ux = d.hx ?? 0, uy = d.hy ?? 0;
    const hit = Math.hypot(ux, uy) > 0.05;
    if (!hit) { ux = d.x - cx; uy = d.y - cy; }
    const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
    // un peu de hasard dans la trajectoire, comme un vrai corps qui part de travers
    const jit = (Math.random() - 0.5) * 0.35, c = Math.cos(jit), s = Math.sin(jit);
    [ux, uy] = [ux * c - uy * s, ux * s + uy * c];
    const sp = (hit ? (d.crit ? 8.5 : 6) : 1.8) * TILE * k;
    d.vx = d.vx0 = ux * sp; d.vy = d.vy0 = uy * sp;
    d.z = 0; d.vz = hit ? (d.crit ? 3.4 : 2.5) * Math.sqrt(k) : 0.6;
    d.air = d.vz > 1; d.squash = 0; d.bounces = 0;
  }
  /** Un pas de la fausse physique du corps (gravité, rebond, frottement au sol, murs). */
  private stepBody(d: any, dt: number) {
    const g = this.sc.grid;
    if (dt <= 0) return;
    d.squash = Math.max(0, d.squash - dt * 6);
    // vol : gravité ; au sol : frottement fort (le corps glisse puis s'arrête)
    if (d.z > 0 || d.vz > 0) {
      d.vz -= 14 * dt; d.z += d.vz * dt;
      if (d.z <= 0) {
        d.z = 0;
        if (d.vz < -1.6 && d.bounces < 2) {
          // impact au sol : rebond amorti, poussière, bruit sourd
          d.bounces++; d.vz = -d.vz * 0.32; d.squash = 0.35;
          d.vx *= 0.7; d.vy *= 0.7;
          this.dust(d.x, d.y, 6);
          if (this.active) play("thud", { x: d.x, y: d.y }, d.bounces === 1 ? 0.55 : 0.3);
        } else { d.vz = 0; if (d.air && d.bounces === 0) { d.squash = 0.25; this.dust(d.x, d.y, 4); } d.air = false; }
      }
    } else { const f = Math.exp(-7 * dt); d.vx *= f; d.vy *= f; }
    if (Math.hypot(d.vx, d.vy) < 4) { d.vx = 0; d.vy = 0; return; }
    // murs : le corps s'y écrase et rebondit un peu
    const nx = d.x + d.vx * dt, ny = d.y + d.vy * dt, r = 8;
    const free = (x: number, y: number) => !g || (g.isClearAt(x + r, y) && g.isClearAt(x - r, y) && g.isClearAt(x, y + r) && g.isClearAt(x, y - r));
    let hitWall = false;
    if (free(nx, d.y)) d.x = nx; else { hitWall = Math.abs(d.vx) > 2 * TILE; d.vx = -d.vx * 0.3; }
    if (free(d.x, ny)) d.y = ny; else { hitWall = hitWall || Math.abs(d.vy) > 2 * TILE; d.vy = -d.vy * 0.3; }
    if (hitWall) { d.squash = 0.3; this.dust(d.x, d.y, 5, d.z + 0.3); if (this.active) play("thud", { x: d.x, y: d.y }, 0.5); }
  }
  /** Petit nuage de poussière et d'éclats (atterrissage, choc contre un mur). */
  private dust(x: number, y: number, n: number, z = 0.05) {
    if (!this.active) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 0.9;
      this.shard(x, y, z, Math.cos(a) * sp, Math.sin(a) * sp, 0.6 + Math.random() * 0.8, 0.5 + Math.random() * 0.4, i % 2 ? 0x6a5a70 : 0x8a7a80, 0.04 + Math.random() * 0.03, false);
    }
  }
  /** Monstre abattu : éclats d'os ou de chair qui retombent et restent un instant au sol. */
  onKill(x: number, y: number, color: number, big = false, blood = true) {
    if (!this.active || Math.hypot(x - this.sc.pred.x, y - this.sc.pred.y) > 12 * TILE) return;
    const n = big ? 34 : 16;
    const dark = ((((color >> 16) & 255) * 0.55) << 16) | ((((color >> 8) & 255) * 0.55) << 8) | ((color & 255) * 0.55);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (big ? 1.8 : 1.1) * (0.3 + Math.random());
      this.shard(x, y, 0.2 + Math.random() * 0.5, Math.cos(a) * sp, Math.sin(a) * sp, 1 + Math.random() * 1.8,
        1.6 + Math.random() * 1.2, i % 4 === 0 ? dark : blood && i % 5 === 0 ? 0x8a1010 : color, (big ? 0.075 : 0.055) * (0.7 + Math.random() * 0.6), false);
    }
  }
  private shard(x: number, y: number, z: number, vx: number, vy: number, vz: number, dur: number, color: number, size: number, bright: boolean) {
    this.shards.push({ x, y, z, vx: vx * TILE, vy: vy * TILE, vz, t: 0, dur, tex: solidTex(color), size, bright, rest: false });
    if (this.shards.length > 160) this.shards.shift();
  }
  /** À-coup de la caméra (radians) : ressort amorti qui revient au centre. */
  private kick(p: number, y: number) {
    if (settings.shake <= 0) return;
    this.kickVP += p * 60 * settings.shake; this.kickVY += y * 60 * settings.shake;
  }
  onSkill(cls: string) { this.skillT = 0.6; this.skillCls = cls; }
  /** Coup de pied (R) : la botte jaillit du bas de l'écran, la vue plonge un peu. */
  onKick() { if (!this.active) return; this.kickT = FpsMode.KICK_DUR; this.kick(-0.012, 0); }
  /** Le pied a touché : à-coup franc et croix sur le réticule. */
  onKickHit() { if (!this.active) return; this.hitT = 0.16; this.hitCrit = false; this.kick(0.03, (Math.random() - 0.5) * 0.01); this.freezeT = 0.06; this.trauma = Math.min(1, this.trauma + 0.45); }
  private walks = new Map<string, { x: number; y: number; t: number; at: number; moved: number }>();
  /** Temps de marche d'un personnage (s), ou -1 s'il est immobile depuis un instant : choisit l'image de marche. */
  private walkTime(id: string, x: number, y: number) {
    const now = performance.now() / 1000;
    let w = this.walks.get(id);
    if (!w) { w = { x, y, t: 0, at: now, moved: -9 }; this.walks.set(id, w); }
    const dt = Math.min(0.1, now - w.at);
    if (Math.hypot(x - w.x, y - w.y) > 0.2) { w.t += dt; w.moved = now; }
    w.x = x; w.y = y; w.at = now;
    if (this.walks.size > 400) this.walks.clear();
    return now - w.moved < 0.15 ? w.t : -1;
  }

  onFloat(x: number, y: number, text: string, color: string, size: number, dur: number) {
    if (!this.active) return;
    this.floats.push({ x, y, text, color, size, t: 0, dur: dur / 1000, dx: (Math.random() - 0.5) * 0.3 });
    if (this.floats.length > 40) this.floats.shift();
  }
  onFlash(x: number, y: number, color: number, r: number, dur: number, ring: boolean) {
    if (!this.active) return;
    this.flashes.push({ x, y, color, r, t: 0, dur: dur / 1000, ring });
    if (this.flashes.length > 30) this.flashes.shift();
  }
  /** Zone qui va être frappée (rochers du Maître, météore du Phénix…). */
  onZone(x: number, y: number, r: number, color: number, dur: number, msg?: string) {
    if (!this.active) return;
    this.zones.push({ x, y, r, color, t: 0, dur, msg });
  }
  /** Objet trouvé dans un coffre : carte « butin » si c'est nous (ou tout près). */
  onItem(m: any) {
    if (!this.active || !m.n) return;
    const sc = this.sc;
    if (m.id !== sc.me && Math.hypot(m.x - sc.pred.x, m.y - sc.pred.y) > 3 * TILE) return;
    const rar = (ITEMS as any)[m.k]?.rarity ?? "common";
    const color = m.color ?? (rar === "epic" ? "#ffb040" : rar === "rare" ? "#80b8ff" : "#ffd060");
    const who = m.id === sc.me ? "" : `${sc.state.players.get(m.id)?.name ?? "Un allié"} : `;
    this.loot = { k: m.k, tex: m.tex, name: who + m.n, desc: m.d ?? "", color, t: 0 };
  }
  /** Coup reçu : repère rouge du côté d'où il vient (ennemi ou projectile le plus proche). */
  onHurt(kx = 0, ky = 0, frac = 0.1) {
    if (!this.active) return;
    // la tête part en arrière et de côté, le bord de l'écran rougit (plus fort pour un gros coup)
    this.hurtFlash = Math.min(1, Math.max(this.hurtFlash, 0.45 + frac * 2));
    const side = Math.hypot(kx, ky) > 0.2 ? Math.sin(Math.atan2(ky, kx) - this.yaw) : (Math.random() - 0.5);
    this.kick(0.025 + frac * 0.08, side * (0.02 + frac * 0.06));
    // le coup nous repousse : il vient du côté opposé
    if (Math.hypot(kx, ky) > 0.2) { this.hurts.push({ a: Math.atan2(-ky, -kx), t: 0 }); return; }
    const sc = this.sc, s = sc.state, x = sc.pred.x, y = sc.pred.y;
    let best = Infinity, bx = 0, by = 0;
    const look = (ex: number, ey: number) => {
      const d = Math.hypot(ex - x, ey - y);
      if (d < best) { best = d; bx = ex; by = ey; }
    };
    s.monsters?.forEach((m: any) => { if (m.kind !== "lair" && m.hp > 0) look(m.x, m.y); });
    s.projectiles?.forEach((p: any) => { if (!String(p.kind).startsWith("h_") && p.kind !== "fire") look(p.x, p.y); });
    if (best < 2.5 * TILE) this.hurts.push({ a: Math.atan2(by - y, bx - x), t: 0 });
  }

  // ── Image ────────────────────────────────────────────────────
  /** Appelé à la fin de GameScene.update. */
  frame(dt: number) {
    if (this.wanted !== this.active) { if (this.wanted) this.activate(); else this.deactivate(); }
    if (!this.active || !this.view) return;
    if (this.stalk) { this.stalkFrame(dt); return; }
    const sc = this.sc, s = sc.state, view = this.view;
    // libère la souris pour les menus et les choix d'amélioration
    if (this.locked && this.isBlocked()) { this.expectUnlock = true; document.exitPointerLock(); }

    if (sc.mapKey !== this.seenMap) { this.seenMap = sc.mapKey; this.yaw = this.bestYaw(); }   // nouveau niveau, nouvelle partie
    if (sc.mapKey !== this.levelKey) {
      this.levelKey = sc.mapKey;
      // chaque feu du lieu éclaire de sa couleur : torches et braseros (soufflés par les Ténèbres), cristaux et champignons (lueurs)
      view.noBars = new Set(sc.leverDoors.flatMap((d) => d.tiles));
      this.doorAnim.clear();
      setWallHeight(sc.arena ? 2.6 : 1.5);
      view.setLevel(sc.grid!, sc.biome, s.seed ?? 1, [], sc.fpsSpecial, sc.lighting());
      view.setExit(this.exitTile());
      this.gridRef = sc.grid;
    } else if (sc.grid !== this.gridRef) { view.setGrid(sc.grid!); this.gridRef = sc.grid; }

    const meP = s.players.get(sc.me);
    const me = sc.heroes.get(sc.me);
    const alive = !!meP?.alive;
    if (alive && this.deadT > 0) { this.yaw = this.bestYaw(); this.pitch = 0; }
    this.deadT = alive ? 0 : this.deadT + dt;
    const cx = me ? me.rx : sc.pred.x, cy = me ? me.ry : sc.pred.y;
    // balancement de la marche, réglé sur la vitesse réelle (accélération comprise), comme Doom
    const vel = Math.hypot(sc.pred.vx ?? 0, sc.pred.vy ?? 0) / Math.max(1, meP?.speed ?? 160);
    const moving = Math.hypot(sc.localMove.x, sc.localMove.y) > 0.1 && alive;
    this.bobK += ((alive ? Math.min(1, vel) : 0) - this.bobK) * Math.min(1, dt * 10);
    this.bobT += dt * 9.5 * (meP?.speed ?? 160) / 160;
    const bob = Math.abs(Math.sin(this.bobT)) * 2.2 * this.bobK;   // arme seulement
    // Tête : l'œil s'abaisse à chaque appui (hauteur des yeux, pas l'horizon : le sol proche bouge plus que le
    // fond, comme le viewz de Doom), amplitude modérée (≈ 1/40 de tuile, Doom en fait ~1/8 : trop pour la nausée)
    const eyeBob = -(1 - Math.abs(Math.sin(this.bobT))) * 0.024 * this.bobK * Math.min(1, settings.shake + 0.35);
    // inertie de l'arme : elle traîne derrière le regard puis revient (ressort amorti)
    this.idleT += dt;
    const dYaw = wrap(this.yaw - this.lastYaw), dPitch = this.pitch - this.lastPitch;
    this.lastYaw = this.yaw; this.lastPitch = this.pitch;
    const kS = Math.min(1, dt * 10);
    this.swayX += (Phaser.Math.Clamp(-dYaw / Math.max(dt, 1e-3) * 9, -26, 26) - this.swayX) * kS;
    this.swayY += (Phaser.Math.Clamp(dPitch / Math.max(dt, 1e-3) * 7, -18, 18) - this.swayY) * kS;
    // pas chassé : l'arme penche du côté où l'on glisse
    const lat = moving ? (-(sc.pred.vx ?? 0) * Math.sin(this.yaw) + (sc.pred.vy ?? 0) * Math.cos(this.yaw)) / Math.max(1, meP?.speed ?? 160) : 0;
    this.lean += (lat - this.lean) * Math.min(1, dt * 6);
    // secousses de la scène (coups, explosions)
    let shx = 0, shy = 0;
    if (sc.time.now < sc.shakeEnd && settings.shake > 0) {
      const a = sc.shakeAmp * settings.shake * 900;
      shx = (Math.random() - 0.5) * a; shy = (Math.random() - 0.5) * a;
    }
    // tremblement d'impact : bruit doux (sinus décalés) d'amplitude trauma², en lacet, tangage et hauteur
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    let tqY = 0, tqP = 0;
    if (this.trauma > 0 && settings.shake > 0) {
      const q = this.trauma * this.trauma * Math.min(1.5, settings.shake), n = sc.time.now / 1000 * 38;
      tqY = q * 0.022 * (Math.sin(n * 1.7) + Math.sin(n * 2.9 + 1.3) * 0.6);
      tqP = q * 0.03 * (Math.sin(n * 2.3 + 0.7) + Math.sin(n * 3.7 + 2.1) * 0.6);
      shy += q * 4 * Math.sin(n * 3.1 + 0.4);
    }
    const t = sc.time.now / 1000;

    const sprites: Sprite3D[] = [];
    const lights: { x: number; y: number; r: number; k: number; color?: number }[] = [];
    const decals: Decal[] = [];
    this.gather(sprites, lights, decals, cx, cy, dt);
    this.stepShards(sprites, dt, cx, cy);

    // champ de vision réglable dans les Options
    // esquive : le champ s'ouvre d'un coup puis revient (sensation de vitesse), au plus 8°
    this.dashFx = Math.max(0, this.dashFx - dt * 3.2);
    const fovNow = Math.round((settings.fov + 8 * Math.sin(Math.min(1, this.dashFx) * Math.PI * 0.5) * Math.min(1, settings.shake + 0.3)) * 4) / 4;
    if (fovNow !== this.fovSet) { view.setFov(fovNow); this.fovSet = fovNow; }
    // décor 3D activé ou coupé dans les Options : la vue est recréée à l'image suivante
    if (view.wantGL !== settings.fps3d) { this.rebuildView(); this.fovSet = NaN; return; }
    // à-coups de caméra : ressort amorti (coups portés et reçus)
    const kd = Math.min(dt, 0.05);
    this.kickVP += (-this.kickP * 260 - this.kickVP * 26) * kd; this.kickP += this.kickVP * kd;
    this.kickVY += (-this.kickY * 260 - this.kickVY * 26) * kd; this.kickY += this.kickVY * kd;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.2);

    const dead = this.deadT > 0;
    if (dead) this.pitch *= Math.max(0, 1 - dt * 4);
    // regard vertical : décalage de l'horizon (y-shearing), comme Doom et Daggerfall
    const pitchPx = Math.tan(Math.max(-PITCH_MAX - 0.1, Math.min(PITCH_MAX + 0.1, this.pitch + this.kickP + tqP))) * view.focal;
    // L'œil est au centre du corps (comme Doom et Barony) : plus de caméra écartée des murs, qui décalait la vue
    // de côté le long des parois (impression de marcher de biais et de « garder ses distances »). Le corps,
    // contre les murs, fait 10 px (HERO.wallRadius) : l'œil peut s'approcher à 0,31 tuile d'une paroi, comme dans Doom.
    // inclinaison légère au pas chassé (Quake : cl_rollangle), purement visuelle
    const roll = alive ? -this.lean * 0.9 * Math.min(1, settings.shake) : 0;
    if (Math.abs(roll - this.rollSet) > 0.01) {
      this.rollSet = roll;
      view.canvas.style.transform = Math.abs(roll) < 0.01 ? "" : `rotate(${roll.toFixed(2)}deg) scale(${(1 + Math.abs(roll) * 0.032).toFixed(4)})`;
    }
    // Ténèbres du Maître : les torches s'éteignent en un instant et se rallument à la fin du sort
    view.setQuality(settings.aa && (!settings.fxAuto || sc.fxLimit >= 1), settings.glow && (!settings.fxAuto || sc.fxLimit >= 2));
    view.render(
      { x: cx, y: cy, a: this.yaw + shx * 0.004 + this.kickY + tqY, bob: -shy, pitch: pitchPx, eye: dead ? Math.max(0.12, EYE_H - this.deadT * 1.6) : this.arenaEye(EYE_H + eyeBob, dt) },
      sprites,
      { vision: (sc.heroCanSeeR / 0.92) / TILE, ...this.sightRange(), t, lights, decals, dark: sc.darkK, exitPlanks: Math.ceil((s.barricade ?? 1) * 4 - 0.01), exitAlarm: this.scoutCount() > 0 },
    );
    this.drawWeapon(dt, meP, bob);
    view.present();
    this.drawHud(dt, sprites, dead);
  }

  // ── Nuit noire : vue de l'Ombre pilotée par le Maître ─────────
  private stalkFrame(dt: number) {
    const sc = this.sc, s = sc.state, view = this.view!;
    if (this.locked && this.isBlocked()) { this.expectUnlock = true; document.exitPointerLock(); }
    if (sc.mapKey !== this.levelKey) {
      this.levelKey = sc.mapKey;
      view.noBars = new Set(sc.leverDoors.flatMap((d) => d.tiles));
      this.doorAnim.clear();
      setWallHeight(sc.arena ? 2.6 : 1.5);
      view.setLevel(sc.grid!, sc.biome, s.seed ?? 1, [], sc.fpsSpecial, sc.lighting());
      view.setExit(this.exitTile());
      this.gridRef = sc.grid;
    } else if (sc.grid !== this.gridRef) { view.setGrid(sc.grid!); this.gridRef = sc.grid; }
    const m = s.monsters.get(s.possessId), v = sc.monsters.get(s.possessId);
    if (!m) return;
    const cx = v ? v.rx : m.x, cy = v ? v.ry : m.y;
    // balancement de la course (plus marqué que celui des héros : une bête qui chasse)
    const pv = this.stalkPrev, sp = pv && dt > 0 ? Math.hypot(cx - pv.x, cy - pv.y) / dt : 0;
    this.stalkPrev = { x: cx, y: cy };
    this.bobK += (Math.min(1, sp / NIGHT.speed) - this.bobK) * Math.min(1, dt * 10);
    this.bobT += dt * 11;
    const eyeBob = -(1 - Math.abs(Math.sin(this.bobT))) * 0.035 * this.bobK * Math.min(1, settings.shake + 0.35);
    // bond : la vue plonge vers l'avant
    const leap = m.st === MST.LEAP ? 1 : 0;
    this.dashFx = Math.max(this.dashFx - dt * 3.2, leap);
    this.trauma = Math.max(0, this.trauma - dt * 2.6);
    let tqY = 0, tqP = 0;
    if (this.trauma > 0 && settings.shake > 0) {
      const q = this.trauma * this.trauma * Math.min(1.5, settings.shake), n = sc.time.now / 1000 * 38;
      tqY = q * 0.022 * (Math.sin(n * 1.7) + Math.sin(n * 2.9 + 1.3) * 0.6);
      tqP = q * 0.03 * (Math.sin(n * 2.3 + 0.7) + Math.sin(n * 3.7 + 2.1) * 0.6);
    }
    const t = sc.time.now / 1000;
    const sprites: Sprite3D[] = [];
    const lights: { x: number; y: number; r: number; k: number; color?: number }[] = [];
    const decals: Decal[] = [];
    this.gather(sprites, lights, decals, cx, cy, dt);
    this.stepShards(sprites, dt, cx, cy);
    const fovNow = Math.round((settings.fov + 10 * Math.sin(Math.min(1, this.dashFx) * Math.PI * 0.5)) * 4) / 4;
    if (fovNow !== this.fovSet) { view.setFov(fovNow); this.fovSet = fovNow; }
    if (view.wantGL !== settings.fps3d) { this.rebuildView(); this.fovSet = NaN; return; }
    const kd = Math.min(dt, 0.05);
    this.kickVP += (-this.kickP * 260 - this.kickVP * 26) * kd; this.kickP += this.kickVP * kd;
    this.kickVY += (-this.kickY * 260 - this.kickVY * 26) * kd; this.kickY += this.kickVY * kd;
    const pitchPx = Math.tan(Math.max(-PITCH_MAX, Math.min(PITCH_MAX, this.pitch + this.kickP + tqP))) * view.focal;
    if (this.rollSet !== 0) { this.rollSet = 0; view.canvas.style.transform = ""; }
    view.setQuality(settings.aa && (!settings.fxAuto || sc.fxLimit >= 1), settings.glow && (!settings.fxAuto || sc.fxLimit >= 2));
    // elle voit dans le noir : tout le décor reste lisible (pénombre forte et lointaine), torches éteintes comprises
    view.render(
      { x: cx, y: cy, a: this.yaw + this.kickY + tqY, bob: 0, pitch: pitchPx, eye: EYE_H * 0.92 + eyeBob },
      sprites,
      { vision: 6, far: 20, amb: 0.95, t, lights, decals, dark: sc.darkK },
    );
    view.present();
    this.drawStalkHud(dt, m, sprites);
  }

  /** Une griffe à l'écran (os pâle), dessinée en coordonnées d'écran. */
  private claw(g: CanvasRenderingContext2D, x: number, y: number, s: number, side: number, rot: number) {
    g.save();
    g.translate(x, y); g.rotate(rot); g.scale(side * s, s);
    g.fillStyle = "#08060c"; g.strokeStyle = "#000"; g.lineWidth = 3 / s;
    // bras d'ombre
    g.beginPath(); g.moveTo(-40, 140); g.quadraticCurveTo(-10, 40, 20, 0); g.lineTo(55, 10); g.quadraticCurveTo(30, 60, 40, 140); g.closePath(); g.fill();
    // trois longues griffes
    for (let i = 0; i < 3; i++) {
      const a = -0.5 + i * 0.32;
      g.fillStyle = i === 1 ? "#e8e2d4" : "#c9c1b0";
      g.beginPath();
      g.moveTo(22 + i * 12, 6);
      g.quadraticCurveTo(30 + i * 12 + Math.sin(a) * 30, -60, 14 + i * 16 + Math.sin(a) * 60, -120 - i * 10);
      g.lineTo(32 + i * 12, 4);
      g.closePath(); g.fill(); g.stroke();
    }
    g.restore();
  }

  private drawStalkHud(dt: number, m: any, sprites: Sprite3D[]) {
    const hud = this.hud!, g = this.hctx!, sc = this.sc, s = sc.state;
    const W = hud.width, H = hud.height;
    g.clearRect(0, 0, W, H);
    // lunette : coins noirs et grain léger
    const gr = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
    gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(0.8, "rgba(0,10,3,.7)"); gr.addColorStop(1, "rgba(0,6,2,1)");
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(160,255,170,.035)";
    for (let i = 0; i < 90; i++) g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    // griffes : armées pendant la préparation, balayage à la frappe
    const u = Math.min(W, H) / 720;
    const wind = m.st === MST.WINDUP && m.atk === BATK.SLAM, rec = m.st === MST.RECOVER;
    const lift = wind ? 1 : 0;
    this.clawK = (this.clawK ?? 0) + ((rec ? 2 : lift) - (this.clawK ?? 0)) * Math.min(1, dt * (rec ? 22 : 10));
    const ck = this.clawK, by = H + 60 * u - this.bobK * Math.abs(Math.sin(this.bobT)) * 14 * u;
    this.claw(g, W * 0.18 + ck * W * 0.12, by - Math.min(1, ck) * 120 * u, 2.4 * u, 1, -0.2 + ck * 0.5);
    this.claw(g, W * 0.82 - ck * W * 0.12, by - Math.min(1, ck) * 120 * u, 2.4 * u, -1, 0.2 - ck * 0.5);
    // proies isolées : losange rouge au-dessus (l'Ombre sent la peur ; seules, ses griffes font bien plus mal)
    const kx = W / this.view!.W, ky = H / this.view!.H;
    for (const sp of sprites) {
      const id = (sp as any).hid as string | undefined, o = sp.out;
      if (!id || !o?.visible) continue;
      const h = s.players.get(id);
      if (!h?.alive) continue;
      let alone = true;
      s.players.forEach((q: any, qid: string) => { if (qid !== id && (q.role === "hero" || q.role === "ally") && q.alive && Math.hypot(q.x - h.x, q.y - h.y) < NIGHT.alone.r) alone = false; });
      if (alone) this.diamond(g, o.sx * kx, Math.max(60, o.sy * ky - 18), 7 + Math.sin(performance.now() / 120) * 1.5, "#ff3040");
    }
    // réticule
    g.strokeStyle = "rgba(200,255,200,.8)"; g.lineWidth = 2;
    g.beginPath(); g.arc(W / 2, H / 2, 9, 0, Math.PI * 2); g.stroke();
    // jauge de nuit et recharges
    const N = NIGHT, left = s.rg?.night ?? 0;
    const bw = Math.min(420, W * 0.4), bx = (W - bw) / 2, byy = 28;
    g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(bx - 2, byy - 2, bw + 4, 12);
    g.fillStyle = "#7dff9a"; g.fillRect(bx, byy, bw * Math.max(0, left / N.dur), 8);
    g.font = `${Math.round(15 * Math.max(1, u))}px ${PIXEL_FONT}`; g.textAlign = "center"; g.fillStyle = "#d8ffe0";
    g.fillText(`NUIT NOIRE · ${Math.ceil(left)} s`, W / 2, byy + 30);
    g.fillStyle = "rgba(216,255,224,.8)";
    g.fillText(`Clic gauche : griffes   ·   Clic droit : bond   ·   E : relâcher`, W / 2, H - 22);
    // vie de l'Ombre
    const hp = Math.max(0, m.hp / Math.max(1, m.maxHp));
    g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(24, H - 46, 220, 14);
    g.fillStyle = hp > 0.35 ? "#b070ff" : "#ff5070"; g.fillRect(26, H - 44, 216 * hp, 10);
    g.textAlign = "left"; g.fillStyle = "#e8dcff"; g.fillText("L'Ombre", 26, H - 54);
  }
  private clawK = 0;

  /** Deathmatch : l'œil suit le saut (hauteur prédite) et descend quand on s'accroupit ou glisse. */
  private crouchK = 0;
  private arenaEye(eye: number, dt: number) {
    const sc = this.sc;
    if (!sc.arena) return eye;
    const pose = sc.pred.pose ?? 0;
    this.crouchK += ((pose ? 1 : 0) - this.crouchK) * Math.min(1, dt * 14);
    return Math.min(wallHeight() - 0.18, eye + (sc.pred.z ?? 0) / TILE - this.crouchK * 0.3);
  }

  private compassY = 0;
  private compassAt = 0;
  private rollSet = 0;

  /** Éclats : gravité, rebond au sol, puis ils restent posés et s'effacent. */
  private stepShards(out: Sprite3D[], dt: number, cx: number, cy: number) {
    const g = this.sc.grid!;
    for (const p of this.shards) {
      p.t += dt;
      if (!p.rest) {
        const nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
        if (g.isFloorAt(nx, p.y)) p.x = nx; else p.vx *= -0.3;
        if (g.isFloorAt(p.x, ny)) p.y = ny; else p.vy *= -0.3;
        p.vz -= 9 * dt; p.z += p.vz * dt;
        if (p.z <= 0) {
          p.z = 0;
          if (p.vz < -1.2) { p.vz *= -0.35; p.vx *= 0.5; p.vy *= 0.5; } else { p.rest = true; }
        }
      }
      const fade = Math.min(1, (p.dur - p.t) / 0.3);
      // trop près de l'œil, un éclat deviendrait un gros carré : on ne le dessine pas
      if (fade <= 0 || Math.hypot(p.x - cx, p.y - cy) < 0.7 * TILE) continue;
      out.push({ tex: p.tex, x: p.x, y: p.y, z: p.z, size: p.size, alpha: p.bright ? 1 : Math.max(0.51, fade), bright: p.bright, ...(p.bright && fade < 1 ? { size: p.size * fade } : {}) });
    }
    this.shards = this.shards.filter((p) => p.t < p.dur);
  }

  /** Tuile de mur qui porte la porte du donjon (le seuil est contre le mur ouest). */
  private exitTile() {
    const s = this.sc.state, g = this.sc.grid!;
    if (!(s.exitX > 0)) return -1;
    const ty = Math.floor(s.exitY / TILE);
    for (let tx = Math.floor(s.exitX / TILE); tx >= 0; tx--) if (g.tileAt(tx, ty) === WALL) return ty * g.w + tx;
    return -1;
  }
  private scoutCount() {
    let n = 0;
    this.sc.state.monsters?.forEach((m: any) => { if (m.kind === "scout") n++; });
    return n;
  }

  // ── Sprites et lumières lus dans la scène ───────────────────
  private gather(out: Sprite3D[], lights: { x: number; y: number; r: number; k: number; color?: number }[], decals: Decal[], cx: number, cy: number, dt: number) {
    const sc = this.sc, s = sc.state;
    this.widgets = []; this.warn = ""; this.warnAway = NaN; this.crossGauge = null;
    if (this.windSeen.size > 64) this.windSeen.clear();
    if (this.aimSeen.size > 64) this.aimSeen.clear();
    this.bangs = []; this.threats = []; this.target = null; this.inReach = false; this.chestPts = []; this.beams = []; this.legendPts = [];
    // objectif du moment et chemin lumineux au sol (les petites lueurs filent vers l'objectif)
    this.gi = s.phase === "run" && !sc.arena && !this.stalk ? this.guide.update(sc.grid!, s, cx, cy) : null;
    const gm = this.gi?.main;
    if (gm && settings.heroTrail && gm.trail.length) {
      const tt = sc.time.now / 1000;
      gm.trail.forEach((p, i) => {
        if (i < 2) return;
        const wave = 0.5 + 0.5 * Math.sin(tt * 5 - i * 0.9);
        const fade = Math.min(1, i / 2) * Math.max(0, 1 - i / gm.trail.length * 0.6);
        decals.push({ x: p.x, y: p.y, r: 3.5, color: gm.kind === "heart" ? 0xff7060 : gm.kind === "key" || gm.kind === "door" ? 0x8fe6ff : 0xffd860, a: (0.3 + 0.5 * wave) * fade });
      });
    }
    const meP0 = s.players.get(sc.me);
    const reach = meleeReach(meP0?.cls ?? "warrior", meP0?.perks);
    if (sc.arena) reach.range *= DMATCH.meleeReach;   // même portée que le serveur en arène
    const melee = classOf(meP0?.cls ?? "warrior").attack === "melee";
    let bestAim = 0.09;
    // portée du regard : on rassemble les sprites jusqu'au bout de la pénombre
    const farT = this.sightRange().far, R0 = Math.max(14, Math.ceil(farT) + 1);
    const near = (x: number, y: number, r = R0) => Math.abs(x - cx) < r * TILE && Math.abs(y - cy) < r * TILE;
    // seeFar : un monstre caché par le brouillard de la vue de dessus (hors lanterne) reste visible en FPS dans la pénombre
    const add = (img: Phaser.GameObjects.Image, x = img.x, y = img.y, extra: Partial<Sprite3D> = {}, seeFar = false) => {
      const shown = img.visible || (seeFar && Math.hypot(x - cx, y - cy) < farT * TILE);
      if (!shown || img.alpha < 0.04 || !near(x, y)) return null;
      const tex = this.texOf(img);
      if (!tex) return null;
      const tintFill = (img as any).tintFill as boolean;
      const tint = (img as any).tintTopLeft as number;
      const lying = Math.abs(Math.sin(img.rotation)) > 0.7 && !(img.blendMode === Phaser.BlendModes.ADD);
      const sp: Sprite3D = {
        tex, x, y,
        size: Math.abs(img.displayHeight) * SPRITE_K * (lying ? 0.45 : 1),
        wk: lying ? 2 : Math.abs(img.scaleX / (img.scaleY || 1)),
        flip: img.flipX, alpha: img.alpha,
        bright: img.blendMode === Phaser.BlendModes.ADD,
        ...(tintFill ? { fill: tint } : tint !== 0xffffff ? { tint } : {}),
        ...extra,
      };
      out.push(sp);
      return sp;
    };

    // Héros (les autres) : silhouette + arme, orientée selon leur regard
    sc.heroes.forEach((v, id) => {
      if (id === sc.me || !near(v.rx, v.ry)) return;
      const p = s.players.get(id);
      if (!p) return;
      const toMe = Math.atan2(cy - v.ry, cx - v.rx);
      const d = wrap(v.wAng - toMe);
      let dir: HeroDir = "side";
      if (Math.abs(d) < 0.9) dir = "down"; else if (Math.abs(d) > 2.25) dir = "up";
      const flip = dir === "side" && Math.sin(v.wAng - this.yaw) < 0;
      const m = /_(\d)$/.exec(v.body.texture.key);
      const f = m ? Number(m[1]) : 0;
      const base = `hero_${p.cls}_${p.color % 4}`;
      const atk = v.swingT > 0;
      const ha = v.kickT ? artKick(p.cls, d, 1 - v.kickT / KICK_ANIM_T) : v.atkT ? artAttack(p.cls, d, 1 - v.atkT / 0.32) : null;
      const hdd = !p.alive ? artDeath(p.cls, d, Math.min(0.999, (sc.time.now - (v.deadAt ?? sc.time.now)) / 600)) : null;
      const hd = hdd?.tex ?? ha?.tex ?? artDir(p.cls, d, this.walkTime("h" + id, v.rx, v.ry), seedOf(id));
      const tex = hd ?? this.heroTex(base, p.cls, dir, f, atk);
      if (!tex) return;
      // un allié collé à la caméra devient translucide (il ne bouche pas la vue)
      const close = Math.hypot(v.rx - cx, v.ry - cy) / TILE;
      // deathmatch : un adversaire n'est pas un allié (jamais translucide de près), il saute, s'accroupit, peut être une Ombre
      const foe = sc.arena;
      const ghost = foe && (p.buffs?.get?.("dm_ghost") ?? 0) > 0 && !((p.buffs?.get?.("dm_reveal") ?? 0) > 0);
      const sz0 = hd ? (hdd ? hdd.k : ha ? ha.k : 1.0) : tex.h * SPRITE_K;
      const sp: Sprite3D = {
        tex, x: v.rx, y: v.ry, flip: hdd ? hdd.flip : hd ? false : flip, foe: foe || undefined,
        alpha: ghost ? 0.1 : foe ? v.c.alpha : v.c.alpha * (close < 0.9 ? 0 : close < 1.8 ? 0.2 + 0.8 * (close - 0.9) / 0.9 : 1),
        size: foe && p.pose ? sz0 * 0.72 : sz0,
        ...(foe && (p.z ?? 0) > 0 ? { z: (p.z ?? 0) / TILE } : {}),
        ...(foe && (p.buffs?.get?.("dm_rage") ?? 0) > 0 ? { edge: 0xff3030 } : foe && (p.buffs?.get?.("dm_shield") ?? 0) > 0 ? { edge: 0x60e0ff } : {}),
        ...(p.alive ? {} : { tint: 0x707070 }),
        ...(v.hurtT > 0.6 ? { flash: (v.hurtT - 0.6) * 2 } : {}),
        label: ghost ? undefined : { name: p.alive ? p.name : `${p.name} — K.O.`, hp: p.alive ? Math.min(1, p.hp / Math.max(1, p.maxHp)) : -1, color: foe ? 0xff6a5a : HERO_COLORS[p.color % 4] },
      };
      // deathmatch : l'adversaire touché encaisse (image de coup reçu, éclair blanc, tressaut, recul dans le sens du coup)
      const vh: any = v, hk = foe && vh.hitAt !== undefined ? (sc.time.now - vh.hitAt) / 1000 : 9;
      if (hk < HIT_REACT && p.alive) {
        const pr = hk / HIT_REACT;
        if (!ha) { const hr = artHurt(p.cls, d, Math.min(0.999, pr)); if (hr) { sp.tex = hr.tex; sp.flip = false; sp.size = (sp.size ?? 1) * hr.k; } }
        if (hk < 0.08) sp.flash = vh.hitCrit ? 1 : 0.85;
        const jit = (vh.hitCrit ? 0.08 : 0.05) * TILE * Math.max(0, 1 - hk / 0.22) * Math.sin(hk * 150);
        const push = (vh.hitCrit ? 0.3 : 0.2) * TILE * Math.pow(1 - pr, 2);
        sp.x += -Math.sin(this.yaw) * jit + (vh.hitKx ?? 0) * push; sp.y += Math.cos(this.yaw) * jit + (vh.hitKy ?? 0) * push;
        // le corps plie sous le coup puis se redresse
        sp.size = (sp.size ?? 1) * (1 - 0.1 * Math.sin(Math.min(1, pr * 2.2) * Math.PI));
      }
      // vue de l'Ombre : les héros sont des silhouettes chaudes, blanches, visibles de loin dans le noir
      if (this.stalk && p.alive) { sp.fill = 0xfff2d8; sp.bright = true; sp.alpha = 1; sp.flash = undefined; sp.label = undefined; sp.edge = 0x000000; (sp as any).hid = id; }
      out.push(sp);
      // deathmatch, arme de mêlée : l'adversaire à portée de coup est marqué (cercle au sol + crochets du réticule),
      // et un cercle pâle quand il est presque à portée — de quoi juger la distance en vue FPS
      if (foe && melee && p.alive && !ghost && meP0?.alive) {
        const dist = Math.hypot(v.rx - cx, v.ry - cy), rel = wrap(Math.atan2(v.ry - cy, v.rx - cx) - this.yaw);
        const lim = reach.range + HERO.radius, high = Math.abs((p.z ?? 0) - (meP0.z ?? 0)) > DM_MOVE.hitH;
        const facing = Math.abs(rel) < reach.halfArc || dist < 2 * HERO.radius + 6;
        if (dist < lim && facing && !high) {
          this.inReach = true;
          decals.push({ x: v.rx, y: v.ry, r: 0.75 * TILE, color: 0xff3a2a, a: 0.55 });
        } else if (dist < lim * 1.6 && Math.abs(rel) < 1.2) decals.push({ x: v.rx, y: v.ry, r: 0.75 * TILE, color: 0xffe0b0, a: 0.18 });
      }
      const l = sc.heroLights.get(id);
      lights.push({ x: v.rx, y: v.ry, r: (l ? l.displayWidth / 2 : 3 * TILE), k: 0.45 });
    });

    // Monstres (et repaires), le monstre incarné par le Maître brille
    const possessed = s.possessed && s.possessId ? s.possessId : "";
    sc.monsters.forEach((v, id) => {
      const m = s.monsters.get(id);
      if (this.stalk && id === possessed) return;   // on voit par ses yeux
      // l'Ombre dans le noir : deux yeux pâles qui luisent de loin (contre-jeu de la Nuit noire), le corps reste invisible
      if (m?.kind === "shade" && !this.stalk) {
        const d = Math.hypot(v.rx - cx, v.ry - cy);
        const facing = Math.cos(wrap(m.dir - Math.atan2(cy - v.ry, cx - v.rx))) > -0.2;
        if (facing && d < 9 * TILE && lineOfSight(sc.grid!, cx, cy, v.rx, v.ry)) {
          const pulse = 0.75 + 0.25 * Math.sin(sc.time.now / 140 + seedOf(id));
          out.push({ tex: eyesTex(), x: v.rx, y: v.ry, z: 0.78, size: 0.08, bright: true, farSee: true, alpha: pulse * Math.min(1, 1.4 - d / (9 * TILE)) });
        }
      }
      const sp = add(v.img, v.img.x, v.img.y + (m ? 0 : 0), {}, !!m);
      if (!sp) return;
      if (m) {
        // lisibilité (Doom, Barony) : contour sombre « Nuit de Velours » et éclairage minimal plus haut
        sp.edge = 0x140a1c; sp.lit = 0.62; sp.foe = true;
        // regarde à gauche ou à droite de l'écran selon sa direction
        if (m.kind !== "spider" && m.kind !== "spiderling" && m.kind !== "lair") sp.flip = Math.sin(m.dir - this.yaw) < 0;
        // pixel art en 8 orientations : l'image dépend de l'angle sous lequel on voit le monstre
        const mrel = wrap(m.dir - Math.atan2(cy - m.y, cx - m.x));
        const ma = (v.atkP ?? -1) >= 0 ? artAttack(m.kind, mrel, v.atkP!) : null;
        const hp = !ma && v.hurtAt !== undefined ? (sc.time.now - v.hurtAt) / 320 : 2;
        const mh = hp < 1 && !isChamp(m.kind) ? artHurt(m.kind, mrel, hp) : null;
        // coup reçu de côté (notre lame) : le corps part du côté où va la lame, puis se reprend
        const vv: any = v, hsP = !ma && vv.hitAt !== undefined && vv.hitSide ? (sc.time.now - vv.hitAt) / 380 : 2;
        const hs = hsP < 1 && !isChamp(m.kind) ? artHurtSide(m.kind, mrel, hsP) : null;
        const hd = ma?.tex ?? hs?.tex ?? mh?.tex ?? artDir(m.kind, mrel, this.walkTime("m" + id, m.x, m.y), seedOf(id));
        if (hd) {
          sp.tex = hd; sp.flip = false; this.monSize.set(id, sp.size ?? hd.h * SPRITE_K);
          const k = ma?.k ?? hs?.k ?? mh?.k; if (k) sp.size = (sp.size ?? hd.h * SPRITE_K) * k;
          if (hs) {
            // l'animation part vers la droite de l'image : miroir pour un coup qui pousse vers la gauche de l'écran
            sp.flip = vv.hitSide < 0;
            const w = (sp.size ?? 1) * hd.w / hd.h * TILE * hs.dx * (sp.flip ? -1 : 1);
            sp.x += -Math.sin(this.yaw) * w; sp.y += Math.cos(this.yaw) * w;
          }
        }
        // recul et éclair blanc au contact (tous les coups, toutes les vues)
        const hp2 = vv.hitAt !== undefined ? (sc.time.now - vv.hitAt) / 1000 : 9;
        if (hp2 < 0.25 && m.hp > 0) {
          if (hp2 < 0.07) sp.flash = vv.hitCrit ? 1 : 0.8;
          // l'ennemi touché tremble sur place quelques instants (vibration latérale qui s'éteint)
          if (hp2 < 0.2) {
            const jit = (vv.hitCrit ? 0.07 : 0.045) * TILE * (1 - hp2 / 0.2) * Math.sin(hp2 * 140);
            sp.x += -Math.sin(this.yaw) * jit; sp.y += Math.cos(this.yaw) * jit;
          }
          const push = (vv.hitSide || 0) * 0.16 * TILE * Math.pow(1 - hp2 / 0.25, 2);
          sp.x += -Math.sin(this.yaw) * push; sp.y += Math.cos(this.yaw) * push;
          if (!vv.hitSide) { const back = 0.1 * TILE * Math.pow(1 - hp2 / 0.25, 2); sp.x += Math.cos(this.yaw) * back; sp.y += Math.sin(this.yaw) * back; }
        }
        // renversé par un coup de pied : il tombe (images de chute), reste à terre, puis se relève
        if (m.down > 0 && !isBoss(m.kind) && !isChamp(m.kind)) {
          const full = m.kind === "brute" ? KICK.downBrute : m.kind === "scout" ? KICK.downScout : KICK.down;
          const fallP = Math.min(1, (full - m.down) / 0.3), riseP = Math.min(1, m.down / 0.35);
          const a = artDown(m.kind, mrel, full, m.down);
          if (a) { const base = this.monSize.get(id) ?? sp.size ?? 0.9; sp.tex = a.tex; sp.flip = a.flip; sp.size = base * a.k; }
          else sp.size = (sp.size ?? 0.9) * (1 - 0.45 * Math.min(fallP, riseP));
        }
        // Main du Maître : elle plane, son nom et sa vie restent affichés ; invisible pour le héros qu'elle tient
        if (m.kind === "hand") {
          if (m.sub === sc.me) { sp.alpha = 0; return; }
          sp.z = 0.35 + Math.sin(sc.time.now / 260) * 0.03;
          sp.size = 1.25;
          sp.flip = Math.sin(m.dir - this.yaw) > 0;
          sp.label = { name: MONSTERS.hand.name, hp: m.hp / Math.max(1, m.maxHp), color: 0xd8b8ff, foe: true };
          lights.push({ x: m.x, y: m.y, r: 2.5 * TILE, k: 0.4, color: 0xc8a0ff });
        }
        if (m.hp > 0 && m.hp < m.maxHp && m.kind !== "lair" && m.kind !== "hand") sp.label = { name: "", hp: m.hp / m.maxHp, color: 0xd83030 };
        if (isBoss(m.kind)) sp.label = { name: "", hp: m.hp / m.maxHp, color: 0xd83030, boss: true };
        const champ = isChamp(m.kind);
        if (champ) {
          // champion : nom à sa couleur et vie toujours affichés, liseré de sa couleur
          const info = CHAMP_INFO[m.kind as ChampKind];
          sp.label = { name: MONSTERS[m.kind as MonsterKind].name, hp: m.hp / Math.max(1, m.maxHp), color: info.tint, foe: true };
          sp.aura = info.tint;
          if (m.kind === "warlord") sp.size = Math.max(sp.size ?? 0, 1.6);
        }
        const dist = Math.hypot(m.x - cx, m.y - cy);
        const rel = wrap(Math.atan2(m.y - cy, m.x - cx) - this.yaw);
        const alive = m.hp > 0 && m.kind !== "lair";
        const wind = m.st === MST.WINDUP && alive;
        // l'ogre reste nettement plus gros que les squelettes et les archers
        if (m.kind === "brute") sp.size = Math.max(sp.size ?? 0, 1.25);
        // Un monstre collé à nous reste opaque (un fantôme translucide se lit mal au milieu d'une mêlée) : c'est
        // le rendu qui plafonne sa taille (SPRITE_NEAR, fps.ts). Seul un monstre qui nous chevauche s'efface.
        if (!isBoss(m.kind) && dist < 0.45 * TILE) sp.alpha = (sp.alpha ?? 1) * Math.max(0.35, dist / (0.45 * TILE));
        if (wind && dist < 4 * TILE) { sp.aura = 0xff3030; this.bangs.push(sp); }
        if (wind && !isBoss(m.kind) && dist < 6 * TILE && !this.windSeen.has(id)) { this.windSeen.add(id); play("windup", m, 0.9); }
        if (!wind) this.windSeen.delete(id);
        // tireur qui nous met en joue (archer, roi des os, liche…) : il vise dans notre direction, à sa portée
        const def = MONSTERS[m.kind as MonsterKind];
        const aimed = wind && def && def.range > 2 * TILE && dist < def.range + TILE
          && Math.abs(wrap(m.dir - Math.atan2(cy - m.y, cx - m.x))) < 0.3 && lineOfSight(sc.grid!, cx, cy, m.x, m.y);
        // hors du champ : son d'alerte placé (gauche, droite, dos), une fois par visée
        if (aimed && Math.abs(rel) > 0.6 && !this.aimSeen.has(id)) { this.aimSeen.add(id); play("aimWarn", m, 1.4); tip("h_aim"); }
        if (!aimed) this.aimSeen.delete(id);
        // menaces hors du champ : chevrons au bord de l'écran (un tireur qui vise compte de plus loin)
        if (aimed && Math.abs(rel) > 0.6) this.threats.push({ a: rel, k: Math.max(0.65, 1 - dist / def.range), wind: true, aim: true });
        else if (alive && dist < 5 * TILE && Math.abs(rel) > 0.6 && lineOfSight(sc.grid!, cx, cy, m.x, m.y)) this.threats.push({ a: rel, k: 1 - dist / (5 * TILE), wind });
        // cible sous le réticule
        if (alive && dist < 9 * TILE && Math.abs(rel) < bestAim && lineOfSight(sc.grid!, cx, cy, m.x, m.y)) {
          bestAim = Math.abs(rel);
          const base = m.nem ? `${m.nemName}, Némésis` : MONSTERS[m.kind as MonsterKind]?.name ?? "";
          this.target = { name: m.kind === "goblin" ? (m.load ? `${base} · chargé de mana` : base) : (m.lv ?? 0) >= 2 ? `${base} · niveau ${m.lv}` : base, hp: m.hp / Math.max(1, m.maxHp) };
        }
        // à portée de mêlée
        if (melee && alive && dist < reach.range + (def?.radius ?? 12) && (Math.abs(rel) < reach.halfArc || dist < (def?.radius ?? 12) + HERO.radius + 4)) this.inReach = true;
        if (m.nem) sp.aura = 0xff8030;
        if (m.cry > 0) sp.aura = 0xff4020;
        // incarnée, l'Ombre reste sans halo ni lueur : les héros ne la trahissent qu'à ses yeux
        if (id === possessed && m.kind !== "shade") {
          sp.aura = 0x9a6cff;
          lights.push({ x: m.x, y: m.y, r: 3 * TILE, k: 0.5, color: 0xb090ff });
        }
        // attaque en préparation : un cercle rouge au sol (de quoi esquiver sans la vue de dessus)
        if (m.st === MST.WINDUP && m.kind !== "lair") this.telegraph(m, decals, v.rx, v.ry);
      }
    });

    // Monstres qui tombent : leur chute PixelLab, puis le corps s'efface
    sc.dying = sc.dying.filter((d) => sc.time.now - d.t0 < 2700);
    const rx = -Math.sin(this.yaw), ry = Math.cos(this.yaw);   // droite de l'écran, au sol
    for (const d of sc.dying as any[]) {
      // fausse physique : le corps est emporté dans le sens du coup, décolle, retombe, rebondit, glisse et heurte les murs
      if (d.vx === undefined) this.launchBody(d, cx, cy);
      this.stepBody(d, Math.min(dt, 0.05));
      if (!near(d.x, d.y)) continue;
      const t = (sc.time.now - d.t0) / 1000, big = isBoss(d.kind);
      // de profil s'il file sur le côté de l'écran, sinon de face (il tombe à la renverse)
      const sp2 = Math.hypot(d.vx0, d.vy0), lat = (d.vx0 * rx + d.vy0 * ry) / (sp2 || 1);
      const side = sp2 > 1.5 * TILE && Math.abs(lat) > 0.55;
      const prog = Math.min(0.999, t / (big ? 0.9 : d.air ? 0.75 : 0.6));
      const a = side ? artDeath(d.kind, -Math.PI / 2, prog) : artDeath(d.kind, wrap(d.dir - Math.atan2(cy - d.y, cx - d.x)), prog);
      if (!a) continue;
      const fade = Math.min(1, Math.max(0, (big ? 2.7 : 2.1) - t) / 0.7);
      const base = Math.max(d.kind === "brute" ? 1.25 : 0, this.monSize.get(d.id) ?? 0.9);
      // écrasement à l'atterrissage, étirement en vol
      const wk = d.squash > 0 ? 1 + d.squash * 1.6 : d.z > 0.05 ? 0.92 : 1;
      out.push({ tex: a.tex, x: d.x, y: d.y, z: d.z, size: base * a.k * (d.squash > 0 ? 1 - d.squash * 0.9 : 1), wk, flip: side ? lat > 0 : a.flip, alpha: fade, tint: 0xb8a8b0, edge: 0x140a1c });
    }
    // Effets PixelLab (impacts, explosions, soins, gel…) : sprites lumineux
    ((sc as any).fxLive as Set<Phaser.GameObjects.Sprite> | undefined)?.forEach((img) => {
      const sp = add(img);
      if (!sp) return;
      sp.z = fxZ(img) ?? 0;
      // la fumée reste éclairée par la scène (sinon un disque gris plein), le reste brille
      if (img.texture.key === "fx_smoke") { sp.size = (sp.size ?? 0.5) * 0.6; sp.alpha = (sp.alpha ?? 1) * 0.7; } else sp.bright = true;
    });
    // Projectiles : le feu et les âmes éclairent
    sc.projs.forEach((img, id) => {
      const sp = add(img);
      if (!sp) return;
      sp.z = 0.35;
      const pk = String(s.projectiles?.get(id)?.kind ?? "h_");
      const d = Math.hypot(img.x - cx, img.y - cy);
      const rel = wrap(Math.atan2(img.y - cy, img.x - cx) - this.yaw);
      if (!pk.startsWith("h_") && pk !== "fire" && d < 4 * TILE && Math.abs(rel) > 0.6 && lineOfSight(sc.grid!, cx, cy, img.x, img.y)) this.threats.push({ a: rel, k: 1 - d / (4 * TILE), wind: true });
      if ((img as any).orb) sp.size = 0.32;
      // flèches : vues de dos quand elles s'éloignent, de face quand elles arrivent, de profil sinon (retour de test du 08/12)
      const pr = s.projectiles?.get(id);
      if (pr && (pk === "h_arrow" || pk === "h_power" || pk === "e_arrow")) {
        const vl = Math.hypot(pr.vx, pr.vy) || 1, dl = d || 1;
        const along = (pr.vx * (img.x - cx) + pr.vy * (img.y - cy)) / (vl * dl);
        const power = pk === "h_power";
        const key = along > 0.72 ? "arrow_back" : along < -0.72 ? "arrow_head" : "";
        const tex = key ? this.texByKey(key) : null;
        sp.wk = 1;
        if (tex) { sp.tex = tex; sp.size = power ? 0.24 : 0.16; sp.flip = false; }
        else {
          // de profil : la pointe du côté où va la flèche à l'écran
          sp.flip = (pr.vx * -Math.sin(this.yaw) + pr.vy * Math.cos(this.yaw)) < 0;
          sp.size = Math.max(sp.size ?? 0, power ? 0.16 : 0.1);
        }
        sp.z = 0.5;
        if (power) { sp.tint = 0xffb0e0; sp.bright = true; sp.aura = 0xff70c0; lights.push({ x: img.x, y: img.y, r: 2 * TILE, k: 0.5, color: 0xff80c8 }); }
      }
      // un projectile lumineux éclaire de sa couleur (boule de feu orangée, givre bleu, éclair violet…)
      if (sp.bright) { sp.size = Math.max(sp.size ?? 0, 0.3); lights.push({ x: img.x, y: img.y, r: 2.6 * TILE, k: 0.7, color: lightTint(sp.tint ?? texTint(sp.tex)) }); }
    });
    // Coffres, potions
    // coffres (comme sur la carte, on sait où ils sont) : reflets dessinés par l'interface, même dans le noir
    s.pickups?.forEach((p: any) => { if (p.kind !== "potion" && p.kind !== "orb" && p.kind !== "item" && p.kind !== "key" && near(p.x, p.y, 11)) this.chestPts.push({ x: p.x, y: p.y, gold: p.kind === "chest_gold" }); });
    const chestNow = new Map<string, { x: number; y: number; yaw: number; scale: number; tint?: number; tex: Tex }>();
    sc.pickups.forEach((img, pid) => {
      if (!img.name) img.name = pid;
      const pkS = s.pickups?.get(pid);
      if (pkS && isDmItem(pkS.kind)) {
        // deathmatch : objet qui tourne et flotte, halo et lumière de sa couleur (se repère de loin)
        const tex = this.texOf(img);
        if (!tex || !near(pkS.x, pkS.y)) return;
        const tt = sc.time.now / 1000, big = !!DM_ITEMS[pkS.kind as DmItem].big, col = DM_ITEM_COLOR[pkS.kind as DmItem];
        out.push({ tex, x: pkS.x, y: pkS.y, z: 0.22 + 0.06 * Math.sin(tt * 2.6 + pkS.x), size: big ? 0.5 : 0.36, lit: 1, bright: true, aura: col, flip: Math.sin(tt * 1.5 + pkS.y) < 0, wk: Math.max(0.15, Math.abs(Math.cos(tt * 1.5 + pkS.y))) });
        lights.push({ x: pkS.x, y: pkS.y, r: (big ? 3.2 : 1.8) * TILE, k: big ? 0.7 : 0.45, color: lightTint(col) });
        decals.push({ x: pkS.x, y: pkS.y, r: (big ? 0.7 : 0.45) * TILE, color: col, a: 0.25 });
        if (big && near(pkS.x, pkS.y, 26)) this.beams.push({ x: pkS.x, y: pkS.y, cyan: pkS.kind === "dm_shield" });
        return;
      }
      if (pkS?.kind === "key") {
        // clé (09/12) : une vraie clé dorée qui tourne au-dessus d'un socle à couronne cyan, colonne de lumière cyan
        if (near(pkS.x, pkS.y, 26)) this.beams.push({ x: pkS.x, y: pkS.y, cyan: true });
        const tex = this.texOf(img);
        if (!tex || !near(pkS.x, pkS.y)) return;
        const tt = sc.time.now / 1000;
        out.push({ tex, x: pkS.x, y: pkS.y, z: 0, size: 0.5, lit: 0.6, flip: false, model: { kind: "keyStand", yaw: 0, scale: 1.1, glow: 0xffffff, ...DECOR_EDGE } });
        out.push({ tex, x: pkS.x, y: pkS.y, z: 0.5 + 0.05 * Math.sin(tt * 2.2), size: 0.4, lit: 0.9, flip: false, bright: true,
          model: { kind: "key", yaw: tt * 1.6, scale: 1.5, glow: 0xffffff, outline: this.reachOutline(pkS.x, pkS.y, cx, cy) } });
        lights.push({ x: pkS.x, y: pkS.y, r: 3.5 * TILE, k: 0.75 + 0.1 * Math.sin(tt * 3), color: 0x70e8ff });
        decals.push({ x: pkS.x, y: pkS.y, r: 0.9 * TILE, color: 0x60e8ff, a: 0.22 });
        return;
      }
      const sp = add(img);
      // objet au sol : colonne de lumière à la couleur de sa rareté (se voit de loin, comme un butin d'ARPG)
      const rar = (img as any).rar;
      // ombre de contact sous les coffres, potions et objets au sol
      if (sp && img.texture.key !== "potion") { sp.z = Math.min(sp.z ?? 0, -0.02); decals.push({ x: img.x, y: img.y - 3, r: rar !== undefined ? 6 : 10, color: 0x000000, a: 0.6 }); }
      if (sp && rar !== undefined) {
        const col = RARITY_COLORS[rar] ?? 0xe8e2d4;
        // légendaire (09/12) : plus gros, aura pulsée, grande lueur qui se voit de loin
        sp.size = rar >= LEG ? 0.4 : 0.32; sp.z = 0.12; sp.bright = rar >= 1; if (rar >= 1) sp.aura = col;
        lights.push({ x: img.x, y: img.y, r: (1.2 + (rar >= LEG ? 2.4 : 0.8 * rar)) * TILE, k: 0.35 + (rar >= LEG ? 0.35 : 0.1 * rar), color: lightTint(col) });
        if (rar >= LEG) this.legendPts.push({ x: img.x, y: img.y });
      }
      // orbe de vie : lueur rouge, se voit dans le noir
      if (sp && img.texture.key === "potion" && (img as any).tintTopLeft === 0xff3048) { sp.bright = true; sp.aura = 0xff3048; lights.push({ x: img.x, y: img.y, r: 1.6 * TILE, k: 0.5 }); }
      // un coffre se repère de loin : petite lueur autour et reflets (dessinés par l'interface)
      if (sp && img.texture.key === "chest") {
        // un peu plus petit qu'un monstre : on ne confond pas un coffre avec un ennemi
        // nettement plus petit qu'un monstre (09/12) : on ne confond pas un coffre avec un ennemi
        sp.size = Math.min(0.44, Math.max(0.3, (sp.size ?? 0.5) * 0.56));
        lights.push({ x: img.x, y: img.y, r: 2 * TILE, k: 0.45 });
        // en 3D : un vrai coffre posé au sol, dos au mur, cerné de noir (doré à portée de main)
        const yaw = this.faceYaw(img.x, img.y), scale = 0.66 * (1 + (Math.abs(img.scaleY) - 1) * 0.5);
        sp.z = 0; sp.lit = 0.5;
        sp.model = { kind: "chest", yaw, scale, outline: this.reachOutline(img.x, img.y, cx, cy) };
        chestNow.set(img.name || `${img.x},${img.y}`, { x: img.x, y: img.y, yaw, scale, tint: sp.tint, tex: sp.tex });
      }
      // coffre doré de la salle au trésor : il brille
      if (sp && img.texture.key === "chest" && (img as any).tintTopLeft === 0xffe080) {
        sp.aura = 0xffd040; sp.bright = true;
        lights.push({ x: img.x, y: img.y, r: 2.5 * TILE, k: 0.5, color: 0xffd880 });
      }
    });
    // coffre ouvert (il vient de disparaître près de nous) : le couvercle bascule, puis le coffre s'enfonce
    for (const [id, c] of this.chestSeen) if (!chestNow.has(id) && !sc.pickups.has(id) && Math.hypot(c.x - cx, c.y - cy) < 5 * TILE) this.chestOpen.push({ ...c, t: 0 });
    this.chestSeen = chestNow;
    this.chestOpen = this.chestOpen.filter((c) => (c.t += dt) < 3);
    for (const c of this.chestOpen) {
      const o = Math.min(1, c.t / 0.35);
      out.push({
        tex: c.tex, x: c.x, y: c.y, z: c.t > 2.5 ? -(c.t - 2.5) * 1.2 : 0, size: 0.5, lit: 0.5, ...(c.tint !== undefined ? { tint: c.tint } : {}),
        model: { kind: "chest", yaw: c.yaw, scale: c.scale, open: 1 - (1 - o) * (1 - o) * (1 + 2.2 * o) },
      });
      if (c.t < 0.8) lights.push({ x: c.x, y: c.y, r: 2.5 * TILE, k: 0.8 * (1 - c.t / 0.8), color: 0xffe0a0 });
    }
    // Caisses et tonneaux : soulevés par la main du Maître (lueur violette) ou en vol, avec leur ombre au sol
    sc.props.forEach((v) => {
      const sp = add(v.img, v.rx, v.ry, { z: v.z / TILE });
      if (!sp) return;
      const key = v.img.texture.key;
      // caisses, tonneaux, urnes : plus petits que les monstres (lisibilité)
      sp.size = key === "barrel" ? 0.4 : key === "candle" ? 1.05 : key === "urn" ? 0.44 : 0.36;
      sp.flip = false;
      // posé au sol : ombre de contact et léger enfoncement (sinon l'objet semble flotter)
      if (v.z <= 3) { sp.z = -0.02; decals.push({ x: v.rx, y: v.ry - 2, r: key === "candle" ? 7 : 10, color: 0x000000, a: 0.6 }); }
      const flick = 0.55 + 0.08 * Math.sin(sc.time.now / 90 + v.rx);
      if (key === "candle" && sc.darkK < 0.5) lights.push({ x: v.rx, y: v.ry, r: 3 * TILE, k: flick, color: 0xffc070 });
      // en 3D : un vrai volume posé au sol (basculé par les coups, en vrille quand il vole)
      if (key === "barrel" || key === "crate" || key === "urn" || key === "candle") {
        const h = seedOf(`${Math.round(v.rx / 8)},${Math.round(v.ry / 8)}`);
        if (v.z <= 3) sp.z = 0;
        sp.model = {
          kind: key, yaw: key === "crate" ? (h % 4) * Math.PI / 2 + ((h >> 3) % 7 - 3) * 0.05 : (h / 97) * Math.PI * 2,
          roll: v.img.rotation, glow: key === "candle" ? (flick > 0.6 ? 0xffe0a0 : 0xffc070) : undefined,
        };
      }
      if (v.z > 3) {
        sp.aura = 0x9a6cff;
        lights.push({ x: v.rx, y: v.ry, r: 2 * TILE, k: 0.45 });
        decals.push({ x: v.rx, y: v.ry, r: 12, color: 0x000000, a: 0.45 });
      }
    });
    // Pièges et toiles : posés au sol
    sc.traps.forEach((img) => {
      if (!img.visible || !near(img.x, img.y, 10)) return;
      const tex = this.texOf(img);
      if (tex) decals.push({ x: img.x, y: img.y, r: Math.max(img.displayWidth, img.displayHeight) / 2, tex, a: img.alpha, tint: (img as any).tintTopLeft });
      if (img.texture.key === "flames_grate") { /* les flammes sont des sprites lumineux à part */ }
    });
    sc.zones.forEach((img) => {
      if (!img.visible || !near(img.x, img.y, 10)) return;
      const tex = this.texOf(img);
      if (tex) decals.push({ x: img.x, y: img.y, r: img.displayWidth / 2, tex, a: img.alpha * 0.9 });
    });
    // Salles spéciales : fontaine, autel, leviers…
    sc.feats.forEach((v, id) => {
      const f = s.features?.get(id);
      if (f?.kind === "pad") {
        // tremplin : une plaque lumineuse au sol, qui pulse, et des chevrons vers sa cible
        if (!near(f.x, f.y)) return;
        const tt = sc.time.now / 1000, k = 0.5 + 0.5 * Math.sin(tt * 5);
        decals.push({ x: f.x, y: f.y, r: 0.55 * TILE, color: 0x50ffb0, a: 0.35 + 0.25 * k });
        decals.push({ x: f.x, y: f.y, r: 0.3 * TILE, color: 0xd0fff0, a: 0.4 + 0.3 * k });
        const ang = Math.atan2(f.ky - f.y, f.kx - f.x);
        for (let i = 1; i <= 3; i++) { const d = (i + ((tt * 2) % 1)) * 0.45 * TILE; decals.push({ x: f.x + Math.cos(ang) * d, y: f.y + Math.sin(ang) * d, r: 5, color: 0x50ffb0, a: 0.5 * (1 - i / 4) }); }
        lights.push({ x: f.x, y: f.y, r: 2.4 * TILE, k: 0.5 + 0.2 * k, color: 0x60ffc0 });
        return;
      }
      const sp = add(v.img);
      if (sp && f?.kind === "lever") {
        // le socle de la vue de dessus (grande ombre) est remplacé par un levier dressé sur un piédestal
        out.splice(out.indexOf(sp), 1);
        // manette : penchée à gauche (rouge) tant que le levier n'est pas actionné, à droite (verte) ensuite
        const pulled = f.v >= 2;
        const k = pulled ? 1 : Math.min(1, f.v);
        // levier PixelLab (même image que la vue du Maître) ; sinon, le levier dessiné en code
        const art = v.img.texture.key.startsWith("lever_a") ? this.texOf(v.img) : null;
        const tex = art ?? this.leverTex(Math.round(k * 4), pulled);
        // en 3D : piédestal de pierre, fente lumineuse (magenta, cyan pendant qu'on l'actionne, verte ensuite), manette qui bascule
        out.push({
          tex, x: f.x, y: f.y, size: art ? 0.8 : 0.95, flip: false, lit: 0.55,
          model: {
            // piédestal carré tourné d'un quart de tour vers nous : la manette bascule toujours de gauche à droite à l'écran
            kind: "lever", yaw: Math.round(Math.atan2(cx - f.x, -(cy - f.y)) / (Math.PI / 2)) * (Math.PI / 2), open: pulled ? 1 : -1 + 2 * k,
            glow: pulled ? 0x70ff90 : k > 0 ? 0x50f0ff : 0xff50d8, outline: pulled ? undefined : this.reachOutline(f.x, f.y, cx, cy, ROOMS.lever.radius),
          },
        });
        // éclairé par sa propre lueur, et une colonne de lumière tant qu'il reste à actionner
        lights.push({ x: f.x, y: f.y, r: (pulled ? 2.5 : 4) * TILE, k: pulled ? 0.35 : 0.8, color: pulled ? 0x80ffb0 : 0xff70e0 });
        if (!pulled) {
          const tt = sc.time.now / 1000;
          decals.push({ x: f.x, y: f.y, r: ROOMS.lever.radius, color: 0xffd040, a: 0.1 + 0.05 * Math.sin(tt * 3) });
        }
      }
      if (sp && v.img.texture.key === "gold") sp.size = 0.35;
      // salles spéciales en volumes : autel, fontaine, puits, tas d'or
      if (sp && f) {
        const key = v.img.texture.key;
        const kind = key === "altar" || key === "altar_used" ? "altar" : key === "fountain" ? "fountain" : key === "fountain_dry" ? "fountainDry"
          : key === "well" ? "well" : key === "gold" ? "gold" : null;
        if (kind) {
          sp.x = f.x; sp.y = f.y; sp.z = 0;
          sp.model = {
            kind, yaw: kind === "well" || kind === "gold" ? this.hashYaw(f.x, f.y) : this.faceYaw(f.x, f.y, true),
            glow: kind === "altar" ? (key === "altar_used" ? 0x403040 : 0xffffff) : kind === "well" ? (f.v >= 1 ? 0xffffff : 0x506080) : undefined,
          };
        }
      }
      if (sp && f?.kind === "well") { lights.push({ x: f.x, y: f.y, r: (f.v >= 1 ? 3.5 : 2) * TILE, k: f.v >= 1 ? 0.6 : 0.3, color: 0x70b0ff }); }
      if (f?.kind === "lever" && f.v < 2 && near(f.x, f.y, 24)) this.beams.push({ x: f.x, y: f.y });
      // mobilier des salles (tombeaux, braseros, étagères…) : un peu plus petit que les monstres
      for (const d of v.deco) {
        const ds = add(d);
        if (ds?.size) ds.size *= 0.8;
        if (ds && d.texture.key === "gold") { ds.z = 0; ds.model = { kind: "gold", yaw: this.hashYaw(d.x, d.y), scale: Math.abs(d.scaleX), ...DECOR_EDGE }; }
      }
      if (v.glow.visible && near(v.glow.x, v.glow.y)) lights.push({ x: v.glow.x, y: v.glow.y, r: v.glow.displayWidth / 2, k: 0.5 * v.glow.alpha, color: lightTint((v.glow as any).tintTopLeft ?? 0xffffff) });
    });
    // Portes des salles de levier (09/12) : battants de bois et cadenas cyan ; ils s'ouvrent vers la salle quand la clé a servi
    for (const d of sc.leverDoors) {
      const x = d.cx * TILE, y = d.cy * TILE;
      if (!near(x, y, 16)) continue;
      const k = `${d.tiles[0]}`, shut = doorShut(sc.grid!, d);
      const o0 = this.doorAnim.get(k) ?? (shut ? 0 : 1);
      const o = shut ? 0 : Math.min(1, o0 + dt * 1.2);
      this.doorAnim.set(k, o);
      const f = s.features?.get(d.fid), pulled = (f?.v ?? 0) >= 2;
      const ease = 1 - (1 - o) * (1 - o);
      out.push({
        tex: this.doorTex(), x, y, z: 0, size: 1.4, lit: 0.6, flip: false,
        model: {
          kind: d.w >= 2 ? "door" : "door1", yaw: Math.atan2(d.nx, -d.ny), open: ease, glow: pulled ? 0x60ffa0 : 0xffffff,
          outline: shut && (s.rg?.keys ?? 0) > 0 ? this.reachOutline(x, y, cx, cy, KEYS.door + TILE) : undefined,
        },
      });
      // lanterne cyan au-dessus d'une porte encore fermée : on la repère de loin dans le couloir
      if (shut) lights.push({ x: x + d.nx * TILE * 0.6, y: y + d.ny * TILE * 0.6, r: 3 * TILE, k: 0.6, color: 0x80d8ff });
    }
    // Chambre du cœur : tapis cramoisi le long de la nef, lumière rouge, brouillard pourpre quand on y entre
    {
      const H = s.heart;
      let inHeart = false;
      if (H && H.rw > 0) {
        const R = { x: H.rx, y: H.ry, w: H.rw, h: H.rh };
        inHeart = tileInRect(Math.floor(cx / TILE), Math.floor(cy / TILE), R, 1);
        if (near(H.x, H.y, 20)) {
          decals.push({ x: R.x * TILE, y: H.y, r: TILE, color: 0x7a0c26, a: 0.75, lane: { dir: 0, len: R.w * TILE, w: 0.7 * TILE } });
          for (const [fx, fy] of [[0.2, 0.25], [0.8, 0.25], [0.2, 0.75], [0.8, 0.75]])
            lights.push({ x: (R.x + R.w * fx) * TILE, y: (R.y + R.h * fy) * TILE, r: 5 * TILE, k: 0.55, color: 0xff3060 });
        }
      }
      this.view!.fogShift += ((inHeart ? 0.75 : 0) - this.view!.fogShift) * Math.min(1, dt * 1.5);
    }
    // Salles des clés (lueur cyan) et salle au trésor (lueur d'or) : lisibles dès le seuil
    s.features?.forEach((f: any) => {
      if (f.kind === "treasure" && near(f.x, f.y, 16)) lights.push({ x: f.x, y: f.y, r: 5 * TILE, k: 0.6, color: 0xffd070 });
    });
    s.pickups?.forEach((p: any) => {
      const R = p.kind === "key" ? keyRoom(p) : null;
      if (!R || !near(p.x, p.y, 16)) return;
      for (const [fx, fy] of [[0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]])
        lights.push({ x: (R.x + R.w * fx) * TILE, y: (R.y + R.h * fy) * TILE, r: 2.5 * TILE, k: 0.4, color: 0x60c8ff });
    });
    // Salles annexées : l'autel du Maître luit à la couleur de sa fonction ; cercle de purification au sol
    sc.annexViews.forEach((v, id) => {
      const a = s.annexes?.get(id);
      if (!a) return;
      const sp = add(v.img);
      if (sp) {
        sp.size = 0.8;
        sp.x = a.x; sp.y = a.y; sp.z = 0; delete sp.tint;
        sp.model = { kind: "altar", yaw: this.faceYaw(a.x, a.y, true), glow: (v.img as any).tintTopLeft ?? 0xb060ff };
      }
      if (a.v >= 2) {
        // salle purifiée : braseros dorés aux quatre coins et cercle sacré au sol, lisibles de loin
        lights.push({ x: a.x, y: a.y, r: 3.5 * TILE, k: 0.7, color: 0xffe090 });
        decals.push({ x: a.x, y: a.y, r: ANNEX.radius, color: 0xffd870, a: 0.18 });
        decals.push({ x: a.x, y: a.y, r: ANNEX.radius, color: 0xffe8a0, a: 0.7, ring: true });
        for (const [cx, cy] of [[a.rx + 1, a.ry + 1], [a.rx + a.rw - 2, a.ry + 1], [a.rx + 1, a.ry + a.rh - 2], [a.rx + a.rw - 2, a.ry + a.rh - 2]])
          lights.push({ x: (cx + 0.5) * TILE, y: (cy + 0.5) * TILE, r: 2 * TILE, k: 0.55 + 0.1 * Math.sin(performance.now() / 160 + cx), color: 0xffc060 });
        return;
      }
      const col = (v.img as any).tintTopLeft ?? 0xb060ff;
      lights.push({ x: a.x, y: a.y, r: 3 * TILE, k: 0.6, color: lightTint(col) });
      decals.push({ x: a.x, y: a.y, r: ANNEX.radius, color: col, a: 0.12 + 0.25 * a.v, prog: a.v > 0 ? a.v : undefined });
      decals.push({ x: a.x, y: a.y, r: ANNEX.radius, color: col, a: 0.6, ring: true });
    });
    // Cœur du donjon
    if (sc.heartImg) {
      // le cœur flotte au-dessus de son piédestal (chambre du cœur, 08/12)
      const hx = s.heart?.x ?? sc.heartImg.x, hy = s.heart?.y ?? sc.heartImg.y;
      const sp = add(sc.heartImg, hx, hy, { z: 0.4 });
      if (sp) {
        sp.size = 1.0; sp.bright = true; sp.farSee = true;
        // cœur de cristal à facettes qui tourne lentement et bat au-dessus du piédestal
        const tt = sc.time.now / 1000, beat = Math.max(0, Math.sin(tt * 5)) ** 6;
        sp.z = 0.84 + 0.04 * Math.sin(tt * 1.6); sp.lit = 0.9;
        // tourné vers nous, il oscille (de profil il ne se lirait plus)
        sp.model = { kind: "heart", yaw: Math.atan2(cx - hx, -(cy - hy)) + 0.5 * Math.sin(tt * 0.9), scale: 1.5 * (1 + 0.08 * beat) };
      }
      if (sc.heartImg.visible) lights.push({ x: hx, y: hy, r: 6 * TILE, k: 0.9, color: 0xff6080 });
      // cercle de runes au sol
      if (near(hx, hy, 14)) {
        decals.push({ x: hx, y: hy, r: 3.3 * TILE, color: 0xff5070, a: 0.75, ring: true });
        decals.push({ x: hx, y: hy, r: 2.7 * TILE, color: 0xff5070, a: 0.45, ring: true });
        decals.push({ x: hx, y: hy, r: 3.3 * TILE, color: 0x5a0c1c, a: 0.3 });
      }
    }
    // Objets suivis à part par la scène (main du Maître, flammes des pièges…)
    for (const e of sc.fpsExtras) {
      if (!e.img.active) continue;
      const sp = add(e.img, e.gx, e.gy, { z: e.z?.() ?? 0 });
      if (sp && e.size) sp.size = e.size;
      // torche allumée : la flamme rayonne (lueur) ; soufflée par les Ténèbres, elle n'est plus qu'une silhouette
      if (sp && e.img.texture.key.startsWith("torch_a") && !(e.img as any).snuffed) sp.bright = true;
      // piédestal du cœur et décors debout des lieux : en volumes
      const mk = sp ? EXTRA_MODELS[e.img.texture.key] : undefined;
      if (sp && mk) {
        sp.z = 0;
        const flick = 0.5 + 0.5 * Math.sin(sc.time.now / 70 + e.gx);
        sp.model = {
          kind: mk, yaw: mk === "pedestal" || mk === "stalagmite" || mk === "crystals" || mk === "mushrooms" ? this.hashYaw(e.gx, e.gy) : this.faceYaw(e.gx, e.gy),
          glow: e.glow !== undefined && mk === "obelisk" ? 0xffffff : e.glow !== undefined && mk === "brazier" && e.glow !== 0xffa040 ? (flick > 0.5 ? 0xffc0d0 : 0xff6080)
            : mk === "brazier" || mk === "candle" ? (flick > 0.5 ? 0xffe0a0 : 0xffb060) : undefined,
          ...(mk === "pedestal" ? {} : DECOR_EDGE),
        };
        // la nef du cœur se lit de bout en bout : piédestal, obélisques et braseros rouges
        if (mk === "pedestal" || mk === "obelisk" || (mk === "brazier" && e.glow !== undefined && e.glow !== 0xffa040)) sp.farSee = true;
      }
      // ombre de contact : le décor pose au sol au lieu de flotter (retour de test du 08/12)
      if (sp && e.shadow) decals.push({ x: e.gx, y: e.gy, r: e.shadow, color: 0x000000, a: 0.55 });
      // feu des braseros et runes des obélisques : ils éclairent leur salle
      if (sp && e.glow !== undefined && sc.darkK < 0.5) lights.push({ x: e.gx, y: e.gy, r: 2.6 * TILE, k: 0.5, color: e.glow });
    }
    // Éclairs des effets (explosions, sorts, coups) : lumière + boule ou anneau
    for (const f of this.flashes) {
      f.t += dt;
      const k = Math.max(0, 1 - f.t / f.dur);
      if (f.ring) decals.push({ x: f.x, y: f.y, r: f.r * (0.2 + 0.8 * (f.t / f.dur)), color: f.color, a: 0.8 * k, ring: true });
      lights.push({ x: f.x, y: f.y, r: Math.max(2 * TILE, f.r * 1.5), k: 0.9 * k, color: lightTint(f.color) });
    }
    this.flashes = this.flashes.filter((f) => f.t < f.dur);
    // Cœur : onde de choc qui se charge, bouclier du Gardien
    const h = s.heart;
    if (h && near(h.x, h.y, 16)) {
      if (s.phase === "run" && h.pulse < GAME.heartPulseEvery - 0.05) {
        const prog = 1 - h.pulse / GAME.heartPulseEvery;
        decals.push({ x: h.x, y: h.y, r: GAME.heartPulseRange, color: 0xffb020, a: 0.12 + 0.4 * prog * prog, prog });
        decals.push({ x: h.x, y: h.y, r: GAME.heartPulseRange, color: 0xfff0a0, a: 0.5 + 0.4 * prog, ring: true });
        if (prog > 0.55 && Math.hypot(h.x - cx, h.y - cy) < GAME.heartPulseRange + TILE) {
          this.warn = "Onde de choc du cœur : sortez du cercle !";
          this.warnAway = Math.atan2(cy - h.y, cx - h.x);
        }
      }
      let bossUp = false;
      s.monsters?.forEach((m: any) => { if (isBoss(m.kind)) bossUp = true; });
      if (bossUp) decals.push({ x: h.x, y: h.y, r: GAME.heartRadius + 18, color: 0x9fd8ff, a: 0.7, ring: true });
    }
    // Salles spéciales : zone d'activation au sol et jauge au-dessus
    s.features?.forEach((f: any, id: string) => {
      if (!near(f.x, f.y, 12)) return;
      const meP = s.players.get(sc.me);
      let r = 0, col = 0xffd040, prog = -1, done = false, name = "";
      switch (f.kind) {
        case "lever": r = ROOMS.lever.radius; done = f.v >= 2; prog = Math.min(1, f.v); name = done ? "Levier actionné" : "Levier"; break;
        case "prison": r = ROOMS.prison.radius; col = 0x80f0a0; done = f.v >= 2; prog = Math.min(1, f.v); name = done ? "Chevalier libéré" : "Prison : libérez le chevalier"; break;
        case "library": case "forge": {
          const lib = f.kind === "library";
          r = ROOMS[f.kind as "library" | "forge"].radius; col = lib ? 0xb080ff : 0xff9040;
          done = !!meP && (lib ? !!(meP.usedRooms & 1) : (!!(meP.usedRooms & 2) || meP.wl >= 2));
          prog = sc.roomProg.get(id) ?? 0; name = lib ? "Bibliothèque : un sort de grimoire" : "Forge : améliorer l'arme"; break;
        }
        case "fountain": r = ROOMS.fountain.radius; col = 0x60b0ff; done = f.v <= 15; prog = f.v / ROOMS.fountain.capacity; name = "Fontaine de soin"; break;
        case "altar":
          // Épreuve (vision I9) : en attente, en cours (cercle rouge et temps restant), finie
          if (f.v >= 1 && f.v < 2) { decals.push({ x: f.x, y: f.y, r: TRIAL.ring, color: 0xff4040, a: 0.7, ring: true }); name = "Épreuve : abattez la meute !"; prog = f.v - 1; col = 0xff4040; r = 0; }
          else { r = ROOMS.altar.radius; col = 0xff7050; done = f.v >= 2; name = done ? "" : "Épreuve : une meute d'élite, deux objets rares"; }
          break;
        case "treasure": name = "Salle au trésor"; break;
        // puits de mana (08/12) : exploité, il nourrit le Maître ; on le coupe en abattant ses gobelins porteurs
        case "well": r = WELL.radius; col = 0x60b0ff; name = f.v >= 1 ? "Puits du Maître : abattez ses porteurs" : "Puits de mana"; break;
      }
      if (r && !done) decals.push({ x: f.x, y: f.y, r, color: col, a: 0.55, ring: true });
      if (r && !done && prog >= 0 && Math.hypot(f.x - cx, f.y - cy) < r) this.crossGauge = { prog, color: col, name };
      if (name && Math.hypot(f.x - cx, f.y - cy) < (f.kind === "lever" ? 12 : 8) * TILE && lineOfSight(sc.grid!, cx, cy, f.x, f.y))
        this.widgets.push({ x: f.x, y: f.y, z: f.kind === "lever" ? 1.1 : 0.95, name, prog: done ? -1 : prog, color: col, done });
      // porte scellée (08/12) : un écriteau cyan devant la grille
      if (f.kind === "lever" && f.lock && f.kx > 0 && Math.hypot(f.kx - cx, f.ky - cy) < 10 * TILE)
        this.widgets.push({ x: f.kx, y: f.ky, z: 1.6, name: (s.rg?.keys ?? 0) > 0 ? `Porte du levier : avancez, la clé l'ouvre (${s.rg.keys} clé${s.rg.keys > 1 ? "s" : ""})` : "Porte du levier verrouillée : trouvez une clé (lueur cyan)", prog: -1, color: 0x8fe6ff, done: false });
    });
    // clés : cercle cyan au sol et écriteau
    s.pickups?.forEach((p: any) => {
      if (p.kind !== "key" || !near(p.x, p.y, 12)) return;
      decals.push({ x: p.x, y: p.y, r: 1.4 * TILE, color: 0x8fe6ff, a: 0.6, ring: true });
      if (lineOfSight(sc.grid!, cx, cy, p.x, p.y)) this.widgets.push({ x: p.x, y: p.y, z: 1.05, name: "Clé d'un levier : abattez ses gardiens, puis prenez-la", prog: -1, color: 0x8fe6ff, done: false });
    });
    // Alertes temporaires au sol (chute de rochers, météores…)
    for (const z of this.zones) {
      z.t += dt;
      const prog = Math.min(1, z.t / z.dur);
      decals.push({ x: z.x, y: z.y, r: z.r, color: z.color, a: 0.2 + 0.35 * prog, prog });
      if (Math.hypot(z.x - cx, z.y - cy) < z.r + TILE * 0.5) { this.warn = z.msg ?? "Attention : ça tombe ici !"; this.warnAway = Math.atan2(cy - z.y, cx - z.x); }
    }
    this.zones = this.zones.filter((z) => z.t < z.dur);
    // invasion : zone où les héros réparent la barricade
    if (s.exitX > 0 && s.barricade < 1 && s.phase === "run") decals.push({ x: s.exitX, y: s.exitY, r: INVASION.repairR, color: 0xffd080, a: 0.55, ring: true });
    // les flammes des pièges éclairent
    sc.traps.forEach((img) => { if (img.texture.key === "flames_grate" && img.visible && (img as any).tintTopLeft !== 0xffffff) lights.push({ x: img.x, y: img.y, r: 2.5 * TILE, k: 0.4, color: 0xff9040 }); });
  }

  /** Attaque en préparation : forme au sol (cercle, arc, couloir) qui se remplit jusqu'au coup. */
  private telegraph(m: any, decals: Decal[], x: number, y: number) {
    const def = MONSTERS[m.kind as MonsterKind];
    if (!def) return;
    const wind = this.sc.windupOf(m, def);
    const prog = Math.max(0, Math.min(1, 1 - Math.max(0, m.stT) / wind));
    const a = 0.15 + 0.3 * prog;
    if (m.kind === "lich") {
      if (m.atk === BATK.BLINK) decals.push({ x: m.ax, y: m.ay, r: 26, color: 0x7ff0e0, a: 0.6, prog });
      else {
        const enr = m.hp < m.maxHp * 0.5, n = enr ? LICH.volley.nRage : LICH.volley.n, arc = enr ? 1.9 : 1.1;
        for (let i = 0; i < n; i++) decals.push({ x, y, r: 0, color: 0x7ff0e0, a, lane: { dir: m.dir - arc / 2 + (arc * i) / (n - 1), len: 230, w: 5 }, prog });
      }
      return;
    }
    if (m.kind === "spider" && (m.atk === BATK.LEAP || m.atk === BATK.WEB)) {
      const leap = m.atk === BATK.LEAP;
      decals.push({ x: m.ax, y: m.ay, r: leap ? SPIDER.leap.radius : SPIDER.web.radius, color: leap ? 0xff3040 : 0xeef4ff, a, prog });
      return;
    }
    if (m.kind === "spider") {
      decals.push({ x, y, r: def.range + def.radius + HERO.radius, color: 0xff2020, a, sector: { dir: m.dir, half: SPIDER.biteHalfArc }, prog });
      return;
    }
    if (isBoss(m.kind)) {
      if (m.atk === BATK.CHARGE) decals.push({ x, y, r: 0, color: 0xff3020, a, lane: { dir: m.dir, len: BOSS.charge.speed * BOSS.charge.time, w: def.radius + HERO.radius }, prog });
      else if (m.atk === BATK.NOVA) decals.push({ x, y, r: BOSS.nova.radius + HERO.radius, color: 0xff7a20, a, prog });
      else decals.push({ x, y, r: def.range + def.radius + HERO.radius, color: 0xff2020, a, sector: { dir: m.dir, half: BOSS.slamHalfArc }, prog });
      return;
    }
    if (isChamp(m.kind)) {
      if (m.atk === BATK.QUAKE) decals.push({ x, y, r: CHAMP.quake.radius + HERO.radius, color: 0xff4020, a: a + 0.1, prog });
      else if (m.atk === BATK.CHARGE) decals.push({ x, y, r: 0, color: 0xff3020, a, lane: { dir: m.dir, len: CHAMP.charge.speed * CHAMP.charge.time, w: def.radius + HERO.radius }, prog });
      else if (m.atk === BATK.VOLLEY) for (let i = 0; i < CHAMP.volley.n; i++) decals.push({ x, y, r: 0, color: 0x7ff0c0, a, lane: { dir: m.dir - CHAMP.volley.spread + (2 * CHAMP.volley.spread * i) / (CHAMP.volley.n - 1), len: 220, w: 5 }, prog });
      else if (m.atk === BATK.RAISE) decals.push({ x, y, r: 44, color: 0x70f0c0, a: 0.5, prog });
      else decals.push({ x, y, r: def.range + def.radius + HERO.radius, color: 0xff2020, a, sector: { dir: m.dir, half: Math.PI * 0.42 }, prog });
      return;
    }
    if (m.kind === "necro") { decals.push({ x, y, r: 40, color: 0xb070ff, a: 0.5, prog }); return; }
    if (def.range < 3 * TILE) decals.push({ x, y, r: def.range + def.radius + HERO.radius, color: 0xff3030, a, sector: { dir: m.dir, half: 1.1 }, prog });
    else decals.push({ x, y, r: 0, color: 0xff3030, a: a * 0.8, lane: { dir: m.dir, len: def.range, w: 4 }, prog });
  }

  /** Levier sur son piédestal (5 positions de la manette) : pommeau rouge avant, vert une fois actionné. */
  /** Cap d'un objet posé : dos au mur voisin s'il y en a un, sinon une orientation fixe tirée de sa position. */
  private faceYaw(x: number, y: number, south = false) {
    const g = this.sc.grid!, tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    let fx = 0, fy = 0;
    for (const [nx, ny] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (g.tileAt(tx + nx, ty + ny) === WALL) { fx -= nx; fy -= ny; }
    if (fx === 0 && fy === 0) { const k = south ? 0 : (tx * 7 + ty * 13) & 3; fx = [0, 1, 0, -1][k]; fy = [1, 0, -1, 0][k]; }
    if (fx !== 0 && fy !== 0) fy = 0;
    return Math.atan2(fx, -fy);
  }
  /** Orientation fixe tirée de la position (objets posés au milieu d'une salle). */
  private hashYaw(x: number, y: number) { return (seedOf(`${Math.round(x / 4)},${Math.round(y / 4)}`) / 97) * Math.PI * 2; }
  /** Contour d'un objet à actionner : noir, doré qui pulse quand on est à portée. */
  private reachOutline(x: number, y: number, cx: number, cy: number, r = 1.4 * TILE): number | undefined {
    if (Math.hypot(x - cx, y - cy) > r) return undefined;
    const p = 0.5 + 0.5 * Math.sin(this.sc.time.now / 140);
    return ((0xb0 + Math.round(0x4f * p)) << 16) | ((0x80 + Math.round(0x58 * p)) << 8) | 0x30;
  }

  /** Image de secours d'une porte (le rendu logiciel, sans WebGL). */
  private doorTex(): Tex {
    let t = this.texCache.get("leverDoor");
    if (t) return t;
    const W = 32, H = 40, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    g.fillStyle = "#2a1c30"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#7a3028"; g.fillRect(3, 6, W - 6, H - 6);
    g.fillStyle = "#3a3848"; g.fillRect(3, 14, W - 6, 3); g.fillRect(3, 30, W - 6, 3);
    g.fillStyle = "#e8b440"; g.fillRect(13, 20, 6, 6);
    g.fillStyle = "#60f0ff"; g.fillRect(15, 21, 2, 4);
    t = { w: W, h: H, px: new Uint32Array(g.getImageData(0, 0, W, H).data.buffer) };
    this.texCache.set("leverDoor", t);
    return t;
  }

  private leverTex(step: number, pulled: boolean): Tex {
    const key = `lever2:${step}:${pulled ? 1 : 0}`;
    let t = this.texCache.get(key);
    if (t) return t;
    const W = 28, H = 40, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    // piédestal de pierre cerclé de laiton, rune dorée (ou verte une fois actionné)
    g.fillStyle = "#1a1418"; g.fillRect(4, 22, 20, 18);
    g.fillStyle = "#6e6670"; g.fillRect(5, 23, 18, 16);
    g.fillStyle = "#8a828c"; g.fillRect(5, 23, 18, 3);
    g.fillStyle = "#4a444e"; g.fillRect(5, 36, 18, 3);
    g.fillStyle = "#b8862e"; g.fillRect(5, 26, 18, 2); g.fillRect(5, 34, 18, 2);
    g.fillStyle = pulled ? "#70f090" : "#ffd040";
    g.fillRect(12, 29, 4, 4); g.fillRect(13, 28, 2, 6); g.fillRect(11, 30, 6, 2);
    // fente et manette
    g.fillStyle = "#140e12"; g.fillRect(9, 21, 10, 3);
    const a = -0.85 + 1.7 * (step / 4), hx = 14, hy = 22;
    const ex = hx + Math.sin(a) * 18, ey = hy - Math.cos(a) * 18;
    g.lineCap = "square";
    g.strokeStyle = "#1a1418"; g.lineWidth = 5; g.beginPath(); g.moveTo(hx, hy); g.lineTo(ex, ey); g.stroke();
    g.strokeStyle = "#c8c0d0"; g.lineWidth = 3; g.beginPath(); g.moveTo(hx, hy); g.lineTo(ex, ey); g.stroke();
    g.fillStyle = "#140e12"; g.fillRect(Math.round(ex) - 5, Math.round(ey) - 5, 10, 10);
    g.fillStyle = pulled ? "#50d070" : "#e03838"; g.fillRect(Math.round(ex) - 4, Math.round(ey) - 4, 8, 8);
    g.fillStyle = pulled ? "#b0ffc0" : "#ff9a8a"; g.fillRect(Math.round(ex) - 3, Math.round(ey) - 3, 3, 3);
    t = { w: W, h: H, px: new Uint32Array(g.getImageData(0, 0, W, H).data.buffer) };
    this.texCache.set(key, t);
    return t;
  }

  /** Texture lisible d'une image Phaser (image de l'atlas découpée, en cache). */
  /** Taille FPS de chaque monstre à la dernière image (pour sa chute). */
  private monSize = new Map<string, number>();
  /** Texture lisible d'une clé Phaser (sans image affichée). */
  texByKey(key: string): Tex | null {
    if (!this.sc.textures.exists(key)) return null;
    return this.texOf({ frame: this.sc.textures.getFrame(key), texture: { key } } as unknown as Phaser.GameObjects.Image);
  }
  texOf(img: Phaser.GameObjects.Image): Tex | null {
    const fr = img.frame;
    if (!fr) return null;
    const key = `${img.texture.key}#${fr.name}`;
    let t = this.texCache.get(key);
    if (t) return t;
    const src = fr.source.image as HTMLCanvasElement | HTMLImageElement | undefined;
    if (!src || !(src as any).width) return null;
    // image fine (objets PixelLab) : le cadre a une taille logique, l'image entière est lue
    const hi = (fr.customData as any)?.hi as { w: number; h: number } | undefined;
    const w = hi ? hi.w : Math.max(1, fr.cutWidth), h = hi ? hi.h : Math.max(1, fr.cutHeight);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    try { g.drawImage(src, hi ? 0 : fr.cutX, hi ? 0 : fr.cutY, w, h, 0, 0, w, h); } catch { return null; }
    t = { w, h, px: new Uint32Array(g.getImageData(0, 0, w, h).data.buffer) };
    this.texCache.set(key, t);
    return t;
  }

  /** Héros vu par un autre joueur : corps + arme en main (au repos ou en train de frapper). */
  private heroTex(base: string, cls: string, dir: HeroDir, f: number, atk: boolean): Tex | null {
    const key = `H:${base}:${dir}:${f}:${atk ? 1 : 0}`;
    let t = this.texCache.get(key);
    if (t) return t;
    const tm = this.sc.textures;
    const bk = heroTexKey(base, dir, f);
    if (!tm.exists(bk) || !tm.exists(`w_${cls}`)) return null;
    const body = tm.get(bk).getSourceImage() as HTMLCanvasElement;
    const wpn = tm.get(`w_${cls}`).getSourceImage() as HTMLCanvasElement;
    const PAD = 14;
    const W = body.width + PAD * 2, H = body.height + PAD;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    const bx = PAD, by = PAD;
    const bow = cls === "ranger";
    // main qui tient l'arme : à gauche de l'image vu de face, à droite vu de dos, devant de profil
    const hx = dir === "down" ? bx + 4 : dir === "up" ? bx + body.width - 5 : bx + body.width * 0.6;
    const hy = by + body.height * 0.58;
    // angle : arme dressée au repos ; abaissée vers l'avant pendant un coup
    let ang = bow ? 0 : -Math.PI / 2 + (dir === "side" ? 0.5 : dir === "down" ? -0.25 : 0.25);
    if (atk) ang = bow ? 0 : dir === "side" ? 0.35 : dir === "down" ? -1.2 : 1.2;
    const drawW = () => {
      g.save();
      g.translate(Math.round(hx), Math.round(hy));
      if (bow) {
        // arc tenu à la verticale, corde vers le corps
        if (dir === "up") g.scale(-1, 1);
        g.drawImage(wpn, -3, -wpn.height / 2);
      } else {
        g.rotate(ang);
        g.drawImage(wpn, -Math.round(wpn.width * 0.08), -Math.round(wpn.height / 2));
      }
      g.restore();
    };
    if (dir === "up") drawW();
    g.drawImage(body, bx, by);
    if (dir !== "up") drawW();
    // on retire les lignes vides du haut (l'étiquette du nom se pose juste au-dessus de la tête ou de l'arme)
    const full = new Uint32Array(g.getImageData(0, 0, W, H).data.buffer);
    let top = 0;
    while (top < H - 1 && !full.subarray(top * W, top * W + W).some((c) => (c >>> 24) > 100)) top++;
    t = { w: W, h: H - top, px: full.slice(top * W) };
    this.texCache.set(key, t);
    return t;
  }

  // ── Arme au premier plan ─────────────────────────────────────
  private drawWeapon(dt: number, meP: any, bob: number) {
    // armes un peu plus basses : la coupe du dessin reste hors de l'écran
    const DROP = 12;
    const view = this.view!, g = view.ctx;
    if (!meP) return;
    view.touchOverlay();
    const cls = (meP.cls ?? "warrior") as HeroClass;
    const wp = fpWeapon(cls, HERO_COLORS[meP.color % 4]);
    const W = view.W, H = view.H;
    // hitstop : l'arme marque un temps d'arrêt au contact, puis repart
    const frozen = this.freezeT > 0;
    this.freezeT = Math.max(0, this.freezeT - dt);
    if (!frozen) this.swingT = Math.max(0, this.swingT - dt);
    this.skillT = Math.max(0, this.skillT - dt);
    this.recoil = Math.max(0, this.recoil - dt * 7);
    const sw = this.swingT > 0 ? 1 - this.swingT / this.swingDur : 0;   // 0 → 1 pendant le coup
    const alive = !!meP.alive;
    const drop = alive ? 0 : Math.min(1, this.deadT * 2) * 160;
    // marche : l'arme décrit un 8 (un creux à chaque pas, un aller-retour latéral tous les deux pas) ;
    // à l'arrêt : lente respiration. Les deux se fondent selon bobK.
    const still = 1 - this.bobK, breath = Math.sin(this.idleT * 1.9);
    const stepY = Math.abs(Math.sin(this.bobT)), stepX = Math.cos(this.bobT);
    const bx = stepX * 9 * this.bobK + Math.sin(this.idleT * 0.95) * 1.5 * still + this.swayX + this.lean * 10;
    const by = (stepY * 8 - 3) * this.bobK + breath * 3 * still + this.swayY + drop;
    const bobRot = stepX * 0.04 * this.bobK + breath * 0.012 * still + this.lean * 0.07 + this.swayX * 0.002;
    const t = this.sc.time.now / 1000;
    g.save();
    g.imageSmoothingEnabled = false;

    // pixel art « Nuit de Velours » s'il est chargé, à la hauteur de l'ancien dessin
    const artMain = artFp(cls), artOff = artFp(cls, true);
    let img: CanvasImageSource = artMain ?? this.pixCanvas(`fp:${cls}:${meP.color}`, wp.main);
    // 09/12 : animation de combat PixelLab de la classe (même cadre que l'image de base)
    const af = artMain ? this.fightFrame(cls, sw) : 0;
    if (af > 0) img = artFpFrame(cls, af) ?? img;
    const off: CanvasImageSource | null = artOff ?? (wp.off ? this.pixCanvas(`fpo:${cls}:${meP.color}`, wp.off) : null);
    const mainK = artMain ? wp.main.h / artMain.height : 1;
    const offK = artOff && wp.off ? wp.off.h / artOff.height : 1;
    const fa = FP_ART[cls];
    const pivot: [number, number] = artMain ? [fa.pivot[0] * artMain.width * mainK, fa.pivot[1] * artMain.height * mainK] : wp.pivot;
    const tip: [number, number] = artMain ? [fa.tip[0] * artMain.width * mainK, fa.tip[1] * artMain.height * mainK] : wp.tip;
    // la pointe de la flèche recule avec la corde
    if (cls === "ranger" && artMain && af > 0 && af <= 6) { tip[0] += [0, 4, 8, 11, 14, 17, 20][af] * mainK; tip[1] += [0, 2, 4, 5, 7, 8, 9][af] * mainK; }
    const melee = CLASSES[cls].attack === "melee";
    let px = W / 2 + 88 + bx, py = H - 24 + DROP + by, rot = bobRot, sc = 1;
    if (melee) {
      // coup : l'arme part de l'épaule et balaie vers la gauche
      if (sw > 0) {
        const ease = (u: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, u)), 3);
        if (this.swingSide === 0) {
          // coup final : l'arme monte au-dessus de la tête, puis s'abat au centre
          const up = sw < 0.35 ? ease(sw / 0.35) : 1 - ease((sw - 0.35) / 0.3);
          const down = ease((sw - 0.35) / 0.3);
          rot = -0.9 * up + 1.1 * down * (1 - Math.max(0, sw - 0.75) * 2);
          px -= 70 * up + 40 * down; py -= 70 * up - 30 * down;
        } else if (this.swingSide > 0) {
          // revers : l'arme part en travers vers la gauche (armé), puis balaie vers la droite
          const wind = ease(sw / 0.22), cut = ease((sw - 0.22) / 0.45), back = ease((sw - 0.7) / 0.3);
          rot = -1.3 * wind + 2.2 * cut - 0.9 * back;
          px += -150 * wind + 190 * cut - 40 * back; py += -26 * wind + 10 * cut + 16 * back;
        } else {
          const e = sw < 0.25 ? -sw / 0.25 * 0.4 : -0.4 + (sw - 0.25) / 0.75 * 1.7;
          rot = -e; px -= Math.sin(Math.min(1, sw * 1.4) * Math.PI) * 80; py -= Math.sin(sw * Math.PI) * 18;
        }
      }
      if (this.skillT > 0 && cls === "warrior") { const k = 1 - this.skillT / 0.6; rot = -k * Math.PI * 2.2; px -= Math.sin(k * Math.PI) * 120; }
      if (this.skillT > 0 && cls === "priest") { py += Math.sin((1 - this.skillT / 0.6) * Math.PI) * 30; }
    } else if (cls === "ranger") {
      px = W / 2 + 112 + bx; py = H / 2 + 92 + DROP + by;
      if (sw > 0) { px += Math.sin(sw * Math.PI) * 6; py += Math.sin(sw * Math.PI) * 5; }
      // arc bandé : il remonte vers le centre et tremble à pleine charge
      if (this.charge > 0) {
        const k = Math.min(1, this.charge);
        px -= k * 36; py -= k * 28; rot -= k * 0.08;
        if (k >= 1) { px += (Math.random() - 0.5) * 2.5; py += (Math.random() - 0.5) * 2; }
      }
    } else {
      // bâton : poussée vers l'avant au lancer
      if (sw > 0) { const k = Math.sin(sw * Math.PI); px -= k * 26; py -= k * 22; sc = 1 + k * 0.08; rot = -k * 0.15; }
      if (this.skillT > 0) { const k = Math.sin((1 - this.skillT / 0.6) * Math.PI); py -= k * 30; }
    }

    // recul au contact : l'arme est renvoyée vers le bas et l'extérieur, avec un léger tremblement pendant le gel
    if (this.recoil > 0) {
      const k = this.recoil * this.recoil * (this.recoilCrit ? 1.6 : 1);
      px += k * 14; py += k * 12; rot += k * 0.12 * (melee ? 1 : 0.4);
      if (frozen) { px += (Math.random() - 0.5) * 4; py += (Math.random() - 0.5) * 3; }
    }
    // main gauche : bouclier du guerrier, lumière du prêtre
    if (off) {
      // main gauche en contretemps : elle descend quand la droite monte
      const oStep = (Math.abs(Math.cos(this.bobT)) * 8 - 3) * this.bobK + Math.sin(this.idleT * 1.9 + 0.8) * 2.5 * (1 - this.bobK);
      const ox = W / 2 - 150 - stepX * 6 * this.bobK + this.swayX * 0.8 + this.lean * 8;
      const oy = H - (cls === "warrior" ? 70 : 64) + DROP + 4 + oStep + this.swayY * 0.8 + drop;
      if (artOff) g.drawImage(off, Math.round(ox), Math.round(oy), Math.round(artOff.width * offK), Math.round(artOff.height * offK));
      else g.drawImage(off, Math.round(ox), Math.round(oy));
      if (cls === "priest") {
        const k = 0.75 + 0.25 * Math.sin(t * 5) + (this.skillT > 0 ? 1.2 * this.skillT : 0);
        const lx = artOff ? ox + 0.66 * artOff.width * offK : ox + 26, ly = artOff ? oy + 0.7 * artOff.height * offK : oy + 14;
        this.glow(g, lx, ly, 16 + 8 * k, `rgba(255,170,205,${0.55 * Math.min(1, k)})`);
        this.glow(g, lx, ly, 6 + 3 * k, "rgba(255,240,245,0.95)");
      }
    }
    // traînée de la lame : un arc de lumière qui balaie l'écran dans le sens du coup
    if (melee && sw > 0.18 && sw < 0.8) this.drawTrail(g, W, H, (sw - 0.18) / 0.62);
    // coup de pied : l'arme s'abaisse pendant que la botte part
    const kickE = this.kickT > 0 ? Math.sin((1 - this.kickT / FpsMode.KICK_DUR) * Math.PI) : 0;
    py += kickE * 46; px += kickE * 16;
    g.translate(Math.round(px), Math.round(py));
    g.rotate(rot);
    g.scale(sc, sc);
    if (artMain) g.drawImage(img, -pivot[0], -pivot[1], artMain.width * mainK, artMain.height * mainK);
    else g.drawImage(img, -pivot[0], -pivot[1]);
    // pointe du bâton : flamme vivante qui s'embrase au lancer
    if (cls === "mage") {
      const tx = tip[0] - pivot[0], ty = tip[1] - pivot[1];
      const k = 0.8 + 0.2 * Math.sin(t * 13) + (sw > 0 ? Math.sin(sw * Math.PI) * 1.2 : 0) + (this.skillT > 0 ? this.skillT * 2 : 0);
      const cold = this.skillT > 0;
      this.glow(g, tx, ty, 12 + 9 * k, cold ? `rgba(160,220,255,${0.5})` : `rgba(140,225,235,${0.45})`);
      this.glow(g, tx, ty - 2, 5 + 3 * k, cold ? "rgba(240,250,255,0.95)" : "rgba(225,250,255,0.95)");
    }
    // pointe de la flèche qui s'illumine pendant la charge
    if (cls === "ranger" && this.charge > 0) {
      const k = Math.min(1, this.charge), full = this.charge >= 1;
      const tx = tip[0] - pivot[0], ty = tip[1] - pivot[1];
      this.glow(g, tx, ty, 10 + 22 * k + (full ? 4 * Math.sin(t * 20) : 0), `rgba(255,120,200,${0.25 + 0.45 * k})`);
      this.glow(g, tx, ty, 4 + 6 * k, `rgba(255,235,250,${0.4 + 0.5 * k})`);
    }
    g.restore();
    if (this.kickT > 0) this.drawKick(dt);
  }
  /**
   * Image de l'animation de combat (0 = image de base) :
   * archère : la corde se tend avec la charge (1-6), puis la flèche part (7-8) ;
   * mage : l'orbe s'embrase au lancer ; prêtre : la masse éclate de lumière au coup ;
   * guerrier : un éclat court le long de la lame au coup final et au tourbillon.
   */
  private fightFrame(cls: string, sw: number): number {
    if (cls === "ranger") {
      if (sw > 0) return sw < 0.5 ? 7 : 8;
      if (this.charge > 0) return 1 + Math.round(Math.min(1, this.charge) * 5);
      return 0;
    }
    if (cls === "mage") {
      const u = sw > 0 ? sw : this.skillT > 0 ? 1 - this.skillT / 0.6 : 0;
      return u > 0 ? [1, 2, 3, 3, 2, 1][Math.min(5, Math.floor(u * 6))] : 0;
    }
    if (cls === "priest") {
      const u = sw > 0 ? sw : this.skillT > 0 ? 1 - this.skillT / 0.6 : 0;
      return u > 0.2 ? 1 + Math.min(7, Math.floor((u - 0.2) / 0.8 * 8)) : 0;
    }
    if (cls === "warrior") {
      const u = sw > 0 && this.swingSide === 0 ? sw : this.skillT > 0 ? 1 - this.skillT / 0.6 : 0;
      return u > 0.15 ? 3 + Math.min(5, Math.floor((u - 0.15) / 0.85 * 6)) : 0;
    }
    return 0;
  }
  /** Arc de la lame (u = 0 → 1) : ruban clair, effilé, qui suit le sens du coup et s'efface. */
  private drawTrail(g: CanvasRenderingContext2D, W: number, H: number, u: number) {
    const side = this.swingSide, fin = side === 0;
    const head = Math.min(1, u * 1.6), tail = Math.max(0, u * 1.6 - 0.55);
    if (head <= tail) return;
    const cx = W / 2, cy = H * (fin ? 0.5 : 0.56), R = W * (fin ? 0.34 : 0.42);
    // angles : de droite à gauche (dessus de l'arc), revers de gauche à droite, coup final de haut en bas
    const a0 = fin ? -Math.PI * 0.62 : side > 0 ? -Math.PI * 0.92 : -Math.PI * 0.08;
    const a1 = fin ? -Math.PI * 0.38 + Math.PI * 0.9 : side > 0 ? -Math.PI * 0.08 : -Math.PI * 0.92;
    const N = 14, alpha = Math.min(1, (1 - u) * 2.2) * 0.85;
    g.save();
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < N; i++) {
      const t0 = tail + (head - tail) * (i / N), t1 = tail + (head - tail) * ((i + 1) / N);
      const w = 3 + 14 * (i / N) * (fin ? 1.4 : 1);
      const p = (t: number) => {
        const a = a0 + (a1 - a0) * t;
        return fin ? [cx + Math.cos(a) * R * 0.25, cy - R * 0.9 + t * R * 1.7] : [cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.55];
      };
      const [x0, y0] = p(t0), [x1, y1] = p(t1);
      g.lineCap = "round";
      // halo rose large puis cœur blanc fin
      g.strokeStyle = `rgba(255,120,200,${alpha * 0.45 * (0.2 + 0.8 * i / N)})`; g.lineWidth = w * 1.8;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = `rgba(255,${215 + Math.round(40 * i / N)},245,${alpha * (0.3 + 0.7 * i / N)})`; g.lineWidth = w * 0.55;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.restore();
  }
  /** La botte du héros, du bas de l'écran vers l'avant (rapide à l'aller, plus lente au retour). */
  private drawKick(dt: number) {
    const view = this.view!, g = view.ctx, W = view.W, H = view.H;
    const p = 1 - this.kickT / FpsMode.KICK_DUR;
    this.kickT = Math.max(0, this.kickT - dt);
    const e = p < 0.35 ? Math.sin((p / 0.35) * Math.PI / 2) : Math.cos(((p - 0.35) / 0.65) * Math.PI / 2);
    const img = artFp("kick");
    g.save();
    g.imageSmoothingEnabled = false;
    const h = H * 0.62, x = W / 2 - 46 + (1 - e) * 12, y = H - e * h + 4;
    if (img) {
      const k = (h / img.height) * (1 - 0.18 * e);
      g.drawImage(img, Math.round(x - img.width * k / 2), Math.round(y), Math.round(img.width * k), Math.round(img.height * k));
    } else {
      // repli : une botte de cuir en aplats
      g.fillStyle = "#2a1a22"; g.fillRect(Math.round(x - 18), Math.round(y), 36, Math.round(h));
      g.fillStyle = "#4a2c24"; g.fillRect(Math.round(x - 22), Math.round(y - 10), 44, 24);
    }
    g.restore();
  }
  private glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
  }
  private pixCache = new Map<string, HTMLCanvasElement>();
  private pixCanvas(key: string, p: { w: number; h: number; data: Uint8ClampedArray }) {
    let c = this.pixCache.get(key);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = p.w; c.height = p.h;
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0);
    this.pixCache.set(key, c);
    return c;
  }

  // ── Cap vers l'objectif : boussole en haut, repère dans le monde, reflets des coffres ──
  /** Point visé au centre de l'écran : le premier monstre dans l'axe, sinon le sol juste avant le mur (12 cases au plus). */
  aimPoint(): { x: number; y: number } {
    const sc = this.sc, g = sc.grid!, a = this.yaw, cx = Math.cos(a), cy = Math.sin(a);
    let d = 0;
    while (d < 12 && g.isFloorAt(sc.pred.x + cx * (d + 0.25) * TILE, sc.pred.y + cy * (d + 0.25) * TILE)) d += 0.25;
    let best: { x: number; y: number } | null = null, bd = d;
    sc.state.monsters?.forEach((m: any) => {
      if (m.kind === "lair") return;
      const ox = (m.x - sc.pred.x) / TILE, oy = (m.y - sc.pred.y) / TILE;
      const along = ox * cx + oy * cy, side = Math.abs(-cy * ox + cx * oy);
      if (along > 0.3 && along < bd && side < 0.45 + along * 0.06) { bd = along; best = { x: m.x, y: m.y }; }
    });
    if (best) return best;
    const k = Math.max(0.5, d - 0.4) * TILE;
    return { x: sc.pred.x + cx * k, y: sc.pred.y + cy * k };
  }

  /** Pings d'équipe : losange et distance sur le monde (même à travers les murs) ; flèche au bord quand ils sont hors champ. */
  private drawPings(g: CanvasRenderingContext2D, W: number, H: number, kx: number, ky: number) {
    const view = this.view!, sc = this.sc, now = sc.time.now / 1000;
    for (const q of sc.pings) {
      const age = now - q.t0, fade = Math.max(0, Math.min(1, (PING_LIFE - age) / 0.8));
      const col = hex(q.color), dist = Math.round(Math.hypot(q.x - sc.pred.x, q.y - sc.pred.y) / TILE);
      const p = view.project(q.x, q.y, 0.55);
      const label = `${PING_LABEL[q.k]}${q.name ? ` · ${q.name}` : ""}`;
      g.globalAlpha = fade;
      g.textAlign = "center";
      if (p && p.sx > 0 && p.sx < view.W) {
        const x = p.sx * kx, y = Math.max(150, Math.min(H - 170, p.sy * ky));
        const r = 9 + 3 * Math.sin(age * 8), r2 = 12 + (age % 1) * 26;
        g.lineWidth = 3; g.strokeStyle = col;
        g.globalAlpha = fade * (1 - (age % 1)); g.beginPath(); g.arc(x, y, r2, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = fade;
        g.fillStyle = "rgba(0,0,0,.55)"; g.strokeStyle = col;
        g.beginPath(); g.moveTo(x, y - r - 4); g.lineTo(x + r, y); g.lineTo(x, y + r + 4); g.lineTo(x - r, y); g.closePath(); g.fill(); g.stroke();
        g.font = `bold 15px ${PIXEL_FONT}`;
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(label, x, y - r - 12); g.fillStyle = col; g.fillText(label, x, y - r - 12);
        g.font = `bold 12px ${PIXEL_FONT}`;
        g.strokeText(`${dist} m`, x, y + r + 20); g.fillStyle = "#f0e8f0"; g.fillText(`${dist} m`, x, y + r + 20);
      } else {
        // hors champ : flèche sur le bord gauche ou droit, à mi-hauteur
        const rel = wrap(Math.atan2(q.y - sc.pred.y, q.x - sc.pred.x) - this.yaw), right = rel > 0;
        const x = right ? W - 34 : 34, y = H / 2, L = 16;
        g.fillStyle = col; g.strokeStyle = "#000"; g.lineWidth = 3;
        g.beginPath();
        if (right) { g.moveTo(x + L, y); g.lineTo(x - L * 0.6, y - L); g.lineTo(x - L * 0.6, y + L); }
        else { g.moveTo(x - L, y); g.lineTo(x + L * 0.6, y - L); g.lineTo(x + L * 0.6, y + L); }
        g.closePath(); g.stroke(); g.fill();
        g.font = `bold 13px ${PIXEL_FONT}`; g.lineWidth = 4;
        g.strokeText(`${PING_LABEL[q.k]} ${dist} m`, x, y + L + 16); g.fillText(`${PING_LABEL[q.k]} ${dist} m`, x, y + L + 16);
      }
    }
    g.globalAlpha = 1;
  }

  private drawGuide(g: CanvasRenderingContext2D, W: number, H: number, kx: number, ky: number, dead: boolean) {
    const view = this.view!, sc = this.sc;
    const now = performance.now() / 1000;
    const vis = (sc.heroCanSeeR / 0.92) / TILE;
    // colonnes de lumière des leviers à actionner : visibles de loin, même au-delà de la lanterne (pas à travers les murs)
    g.save(); g.globalCompositeOperation = "lighter";
    for (const b of this.beams) {
      const p0 = view.project(b.x, b.y, 0.9), p1 = view.project(b.x, b.y, 1.48);
      if (!p0 || !p1 || p0.sx < -20 || p0.sx > view.W + 20 || view.wallDepth(p0.sx) < p0.d - 0.4) continue;
      const fade = Math.max(0, Math.min(1, (p0.d - 2) / 3));   // de près, le levier lui-même suffit
      if (fade <= 0) continue;
      const k = (0.55 + 0.15 * Math.sin(now * 3)) * fade;
      const x = p0.sx * kx, yb = p0.sy * ky, yt = Math.max(0, p1.sy * ky), w = Math.max(5, p0.scale * kx * 0.16);
      const gr = g.createLinearGradient(0, yb, 0, yt);
      if (b.cyan) { gr.addColorStop(0, `rgba(110,236,255,${0.6 * k})`); gr.addColorStop(0.6, `rgba(80,210,255,${0.32 * k})`); gr.addColorStop(1, "rgba(60,190,255,0)"); }
      else { gr.addColorStop(0, `rgba(255,214,90,${0.6 * k})`); gr.addColorStop(0.6, `rgba(255,190,60,${0.32 * k})`); gr.addColorStop(1, "rgba(255,170,40,0)"); }
      g.fillStyle = gr; g.fillRect(x - w, yt, w * 2, yb - yt);
      g.fillStyle = b.cyan ? `rgba(210,250,255,${0.55 * k})` : `rgba(255,244,200,${0.55 * k})`; g.fillRect(x - w * 0.3, yt + (yb - yt) * 0.25, w * 0.6, (yb - yt) * 0.75);
    }
    g.restore();
    // reflets des coffres : une étincelle qui scintille (chacun à son rythme), jusque dans le noir
    for (const c of this.chestPts) {
      const p = view.project(c.x, c.y, 0.3);
      if (!p || p.sx < 0 || p.sx > view.W || view.wallDepth(p.sx) < p.d - 0.3) continue;
      const ph = (c.x * 0.37 + c.y * 0.61) % 6.28;
      const tw = 0.3 + 0.7 * Math.max(0, Math.sin(now * 2.6 + ph));
      const r = (6 + 8 * tw) * Math.min(1.5, Math.max(1, p.scale / 50)) * (c.gold ? 1.3 : 1);
      const x = p.sx * kx + Math.sin(ph * 3) * p.scale * kx * 0.1, y = p.sy * ky;
      // halo doré (surtout utile dans le noir), puis l'étincelle
      if (p.d > vis * 0.8) this.glow(g, x, y, r * 1.6, `rgba(255,200,90,${0.35 * tw})`);
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.45 + 0.55 * tw;
      g.fillStyle = c.gold ? "#ffe080" : "#fff4c0";
      g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.2, y - r * 0.2); g.lineTo(x + r, y); g.lineTo(x + r * 0.2, y + r * 0.2);
      g.lineTo(x, y + r); g.lineTo(x - r * 0.2, y + r * 0.2); g.lineTo(x - r, y); g.lineTo(x - r * 0.2, y - r * 0.2); g.closePath(); g.fill();
      g.restore();
    }
    // légendaires : colonne de lumière orange, jusque dans le noir et à travers la distance (pas à travers les murs)
    for (const c of this.legendPts) {
      const p0 = view.project(c.x, c.y, 0), p1 = view.project(c.x, c.y, 2.6);
      if (!p0 || !p1 || p0.sx < -40 || p0.sx > view.W + 40 || view.wallDepth(p0.sx) < p0.d - 0.3) continue;
      const k = 0.75 + 0.25 * Math.sin(now * 4);
      const x = p0.sx * kx, yb = p0.sy * ky, yt = p1.sy * ky, w = Math.max(8, p0.scale * kx * 0.5);
      g.save(); g.globalCompositeOperation = "lighter"; g.globalAlpha = k;
      g.drawImage(legendBeam(), x - w, yt, w * 2, yb - yt + w * 0.3);
      g.globalAlpha = k * 0.5; g.drawImage(legendBeam(), x - w * 0.5, yt, w, yb - yt + w * 0.3);
      g.restore();
    }
    if (this.legendFlash) {
      const L = this.legendFlash, lt = now - L.t0;
      const a = Math.min(1, lt * 4, Math.max(0, (3 - lt) * 1.5));
      g.save(); g.globalAlpha = a; g.textAlign = "center";
      g.font = `bold ${Math.round(26 * Math.min(1.4, W / 1280 + 0.4))}px ${PIXEL_FONT}`;
      g.fillStyle = "#000"; g.fillText("✦ Objet légendaire ! ✦", W / 2 + 2, H * 0.2 + 2);
      g.fillStyle = "#ff9a2a"; g.fillText("✦ Objet légendaire ! ✦", W / 2, H * 0.2);
      g.font = `16px ${PIXEL_FONT}`; g.fillStyle = "#ffe0b0"; g.fillText(`à ${L.d} m · il brille sur la carte (Tab)`, W / 2, H * 0.2 + 26);
      g.restore();
      if (lt > 3) this.legendFlash = null;
    }
    const gi = this.gi, m = gi?.main;
    if (!gi || dead) return;
    const heart = m?.kind === "heart", keyish = m?.kind === "key" || m?.kind === "door";
    const col = heart ? "#ff5a50" : keyish ? "#8fe6ff" : "#ffd040";
    const dist = m ? Math.round(Number.isFinite(m.walk) ? m.walk : Math.hypot(m.x - sc.pred.x, m.y - sc.pred.y) / TILE) : 0;
    let lvDone = 0, lvAll = 0;
    sc.state.features?.forEach((f: any) => { if (f.kind === "lever") { lvAll++; if (f.v >= 2) lvDone++; } });
    // l'objectif tient dans la boussole (plus de ligne « Leviers ◇◇◇ » en FPS)
    const label = !m ? "" : heart ? `Cœur · ${dist} m`
      : m.kind === "key" ? `Clé d'un levier (gardée) · ${dist} m`
      : m.kind === "door" ? `Porte du levier ${Math.min(lvAll, lvDone + 1)}/${lvAll} · clé ×${sc.state.rg?.keys ?? 0} · ${dist} m`
      : `Levier ${Math.min(lvAll, lvDone + 1)}/${lvAll} · ${dist} m`;

    // repère dans le monde, visible à travers les murs et le noir (plus discret quand il est caché)
    if (m) {
      const p = view.project(m.x, m.y, heart ? 1.2 : 1.25);
      const near = Math.hypot(m.x - sc.pred.x, m.y - sc.pred.y) / TILE;
      const seen = lineOfSight(sc.grid!, sc.pred.x, sc.pred.y, m.x, m.y);
      const labelled = seen && (heart ? near < 9 : near < 12);   // le nom de la salle est déjà affiché au-dessus
      if (p && p.sx > 8 && p.sx < view.W - 8 && near > 2.2 && !labelled) {
        const x = p.sx * kx, y = Math.max(160, Math.min(H - 190, p.sy * ky - 10));
        const r = 9 + 3 * Math.sin(now * 4);
        g.globalAlpha = seen ? 1 : 0.7;
        this.diamond(g, x, y, r, col);
        g.font = `bold 14px ${PIXEL_FONT}`; g.textAlign = "center";
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(`${dist} m`, x, y + r + 16);
        g.fillStyle = "#f6ead0"; g.fillText(`${dist} m`, x, y + r + 16);
        g.globalAlpha = 1;
      }
    }

    // boussole : bande sous l'objectif, points cardinaux (carte nord en haut), cap du chemin
    const tEl = document.getElementById("timer");
    if (tEl && (now - this.compassAt > 0.5 || !this.compassY)) { this.compassAt = now; this.compassY = Math.round(tEl.getBoundingClientRect().bottom * (H / window.innerHeight)) + 16; }
    const BW = Math.min(520, W * 0.4), cx = W / 2, cy = this.compassY || 76, SPAN = Math.PI * 0.62;   // ±112°
    const xOf = (a: number) => cx + wrap(a - this.yaw) / SPAN * BW / 2;
    const inBand = (a: number) => Math.abs(wrap(a - this.yaw)) <= SPAN;
    const grad = g.createLinearGradient(cx - BW / 2, 0, cx + BW / 2, 0);
    grad.addColorStop(0, "rgba(10,6,10,0)"); grad.addColorStop(0.12, "rgba(10,6,10,.62)");
    grad.addColorStop(0.88, "rgba(10,6,10,.62)"); grad.addColorStop(1, "rgba(10,6,10,0)");
    g.fillStyle = grad; g.fillRect(cx - BW / 2, cy - 11, BW, 22);
    g.fillStyle = "rgba(255,226,160,.25)"; g.fillRect(cx - BW / 2 + BW * 0.1, cy + 11, BW * 0.8, 1);
    g.save();
    g.beginPath(); g.rect(cx - BW / 2, cy - 30, BW, 70); g.clip();
    g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 0; i < 24; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 12;
      if (!inBand(a)) continue;
      const x = xOf(a), edge = 1 - Math.abs(x - cx) / (BW / 2);
      g.globalAlpha = Math.min(1, edge * 2.2);
      if (i % 6 === 0) {
        g.font = `bold 15px ${PIXEL_FONT}`;
        g.fillStyle = i === 0 ? "#ffb4a0" : "#e8d8b8";
        g.fillText(["N", "E", "S", "O"][i / 6], x, cy + 1);
      } else {
        g.fillStyle = "rgba(232,216,184,.55)";
        g.fillRect(Math.round(x) - 1, cy - (i % 3 === 0 ? 5 : 3), 2, i % 3 === 0 ? 10 : 6);
      }
    }
    g.globalAlpha = 1;
    // autres leviers : petits losanges ternes (direction à vol d'oiseau)
    for (const o of gi.others) if (inBand(o.bearing)) this.diamond(g, xOf(o.bearing), cy, 5, "rgba(255,208,64,.45)");
    // Némésis : le monstre qui m'a tué me traque, son cap est sur la boussole (pilier « duel lisible »)
    sc.state.monsters?.forEach((mo: any) => {
      if (mo.nem !== sc.me || mo.hp <= 0) return;
      const a = Math.atan2(mo.y - sc.pred.y, mo.x - sc.pred.x);
      const x = inBand(a) ? xOf(a) : (wrap(a - this.yaw) > 0 ? cx + BW / 2 - 8 : cx - BW / 2 + 8);
      this.diamond(g, x, cy, 7 + 1.5 * Math.sin(now * 6), "#ff6030");
      g.font = `bold 11px ${PIXEL_FONT}`; g.lineWidth = 3; g.strokeStyle = "#000";
      g.strokeText("Némésis", x, cy - 18); g.fillStyle = "#ff9070"; g.fillText("Némésis", x, cy - 18);
    });
    g.restore();
    // cap de l'objectif : losange sur la bande, ou flèche au bord s'il est derrière
    if (m) {
      const rel = wrap(m.bearing - this.yaw);
      const behind = Math.abs(rel) > SPAN;
      const x = behind ? cx + Math.sign(rel) * (BW / 2 - 6) : xOf(m.bearing);
      const pulse = 0.75 + 0.25 * Math.sin(now * 5);
      if (behind) {
        const s = Math.sign(rel);
        g.beginPath(); g.moveTo(x + s * 12, cy); g.lineTo(x - s * 4, cy - 11); g.lineTo(x - s * 4, cy + 11); g.closePath();
        g.lineWidth = 3; g.strokeStyle = "#000"; g.stroke(); g.globalAlpha = pulse; g.fillStyle = col; g.fill(); g.globalAlpha = 1;
      } else this.diamond(g, x, cy, 8, col);
      // bien en face : le repère s'allume
      if (Math.abs(rel) < 0.12) { g.globalAlpha = 0.5 * pulse; this.diamond(g, x, cy, 13, "rgba(255,255,255,0)", col); g.globalAlpha = 1; }
      g.font = `bold 14px ${PIXEL_FONT}`; g.textAlign = "center"; g.textBaseline = "alphabetic";
      const lx = Math.max(cx - BW / 2 + 40, Math.min(cx + BW / 2 - 40, x));
      g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(label, lx, cy + 30);
      g.fillStyle = col; g.fillText(label, lx, cy + 30);
    }
    // clés en poche (09/12) : petite clé et compteur au bout de la boussole, tant qu'une porte de levier reste fermée
    {
      let locked = 0;
      sc.state.features?.forEach((f: any) => { if (f.kind === "lever" && f.lock) locked++; });
      const nk = sc.state.rg?.keys ?? 0;
      if (locked || nk) {
        const im = objArt("key"), kx0 = cx + BW / 2 + 14, kh = 26;
        g.globalAlpha = nk ? 1 : 0.55;
        if (im) g.drawImage(im, kx0, cy - kh / 2, kh * im.width / im.height, kh);
        g.font = `bold 15px ${PIXEL_FONT}`; g.textAlign = "left"; g.textBaseline = "middle";
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(`×${nk}`, kx0 + kh + 2, cy + 1);
        g.fillStyle = nk ? "#8fe6ff" : "#b8c8d0"; g.fillText(`×${nk}`, kx0 + kh + 2, cy + 1);
        g.globalAlpha = 1; g.textBaseline = "alphabetic";
      }
    }
    // repère « devant moi »
    g.fillStyle = "#fff0d0"; g.beginPath(); g.moveTo(cx - 5, cy - 16); g.lineTo(cx + 5, cy - 16); g.lineTo(cx, cy - 10); g.closePath(); g.fill();
    g.textBaseline = "alphabetic";
  }
  private diamond(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke = "#000") {
    g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.8, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.8, y); g.closePath();
    g.fillStyle = fill; g.fill();
    g.lineWidth = stroke === "#000" ? 3 : 2.5; g.strokeStyle = stroke; g.stroke();
    if (stroke === "#000") { g.fillStyle = "rgba(255,255,255,.55)"; g.fillRect(Math.round(x - r * 0.2), Math.round(y - r * 0.55), Math.max(2, Math.round(r * 0.3)), Math.max(2, Math.round(r * 0.3))); }
  }

  // ── Interface par-dessus la vue (pleine résolution) ──────────
  private drawHud(dt: number, sprites: Sprite3D[], dead: boolean) {
    const hud = this.hud!, g = this.hctx!, view = this.view!;
    const W = hud.width, H = hud.height;
    const kx = W / view.W, ky = H / view.H;
    g.clearRect(0, 0, W, H);
    // les repères posés sur le monde suivent l'inclinaison de la vue au pas chassé (même transformation CSS)
    g.save();
    if (this.rollSet !== 0) {
      g.translate(W / 2, H / 2); g.rotate(this.rollSet * Math.PI / 180);
      const k = 1 + Math.abs(this.rollSet) * 0.032; g.scale(k, k); g.translate(-W / 2, -H / 2);
    }
    // noms et vie des alliés, vie des monstres blessés
    g.textAlign = "center";
    for (const s of sprites) {
      const o = s.out, L = s.label;
      if (!L || !o?.visible || o.depth > 9 || (L.name && o.depth < 0.9)) continue;
      // sous les bandeaux du haut, au-dessus de la barre de sorts
      const x = o.sx * kx, y = Math.max(212, Math.min(H - 160, o.sy * ky - 6));
      const bw = L.boss ? 0 : Math.max(26, Math.min(70, 0.9 * o.scale * kx));
      if (L.hp >= 0 && bw) {
        g.fillStyle = "rgba(0,0,0,.7)"; g.fillRect(x - bw / 2 - 1, y - 5, bw + 2, 6);
        g.fillStyle = L.name && !L.foe ? "#58d068" : "#d83838"; g.fillRect(x - bw / 2, y - 4, bw * L.hp, 4);
      }
      if (L.name) {
        g.font = `bold 14px ${PIXEL_FONT}`;
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(L.name, x, y - 10);
        g.fillStyle = "#" + L.color.toString(16).padStart(6, "0"); g.fillText(L.name, x, y - 10);
      }
    }
    // « ! » au-dessus des monstres qui vont frapper tout près
    for (const sp of this.bangs) {
      const o = sp.out;
      if (!o?.visible) continue;
      const x = o.sx * kx, y = Math.max(170, o.sy * ky - 26);
      const k = 0.7 + 0.3 * Math.sin(performance.now() / 60);
      g.font = `bold 34px ${PIXEL_FONT}`;
      g.lineWidth = 6; g.strokeStyle = "#000"; g.strokeText("!", x, y);
      g.fillStyle = `rgba(255,60,40,${k})`; g.fillText("!", x, y);
    }
    // chiffres de dégâts et messages flottants
    for (const f of this.floats) {
      f.t += dt;
      const p = view.project(f.x, f.y, 0.7 + f.t * 0.8);
      if (!p) continue;
      const a = Math.max(0, 1 - f.t / f.dur);
      g.globalAlpha = a;
      g.font = `bold ${Math.round(f.size * Math.min(2, Math.max(0.8, p.scale / 40)))}px ${PIXEL_FONT}`;
      g.lineWidth = 4; g.strokeStyle = "#000";
      const x = p.sx * kx + f.dx * 40, y = p.sy * ky;
      g.strokeText(f.text, x, y); g.fillStyle = f.color; g.fillText(f.text, x, y);
    }
    g.globalAlpha = 1;
    this.floats = this.floats.filter((f) => f.t < f.dur);
    // salles spéciales : nom et jauge (levier, prison, grimoire, forge, fontaine)
    for (const w of this.widgets) {
      const p = view.project(w.x, w.y, w.z);
      if (!p || p.sx < -40 || p.sx > view.W + 40) continue;
      const R = Math.max(14, Math.min(34, p.scale * 0.35));
      if (p.sy * ky < 140) continue;   // en haut de l'écran (regard baissé) : sous les bandeaux, on ne l'affiche pas
      const x = p.sx * kx, y = Math.max(180 + R, p.sy * ky);
      const col = "#" + w.color.toString(16).padStart(6, "0");
      if (w.prog >= 0) {
        g.lineWidth = 7; g.strokeStyle = "rgba(0,0,0,.65)";
        g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 5; g.strokeStyle = col;
        g.beginPath(); g.arc(x, y, R, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, w.prog) * Math.PI * 2); g.stroke();
      }
      g.font = `bold 15px ${PIXEL_FONT}`;
      g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(w.name, x, y - R - 8);
      g.fillStyle = w.done ? "#a0e8a0" : "#f0e2c0"; g.fillText(w.name, x, y - R - 8);
    }
    this.drawGuide(g, W, H, kx, ky, dead);
    this.drawPings(g, W, H, kx, ky);
    g.restore();
    // alerte : onde du cœur, chute de rochers
    if (this.warn && !dead) {
      const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 90);
      g.font = `bold 24px ${PIXEL_FONT}`;
      g.lineWidth = 6; g.strokeStyle = "#000"; g.strokeText(this.warn, W / 2, H * 0.3);
      g.fillStyle = "#ff6a50"; g.fillText(this.warn, W / 2, H * 0.3);
      // flèche : par où sortir
      if (Number.isFinite(this.warnAway)) {
        const rel = wrap(this.warnAway - this.yaw) - Math.PI / 2;
        const ax = W / 2, ay = H * 0.3 + 52;
        g.save(); g.translate(ax, ay); g.rotate(rel + Math.PI / 2);
        g.beginPath(); g.moveTo(0, -24); g.lineTo(16, 4); g.lineTo(6, 4); g.lineTo(6, 22); g.lineTo(-6, 22); g.lineTo(-6, 4); g.lineTo(-16, 4); g.closePath();
        g.lineWidth = 4; g.strokeStyle = "#000"; g.stroke();
        g.fillStyle = `rgba(255,220,120,${pulse})`; g.fill(); g.restore();
      }
    }
    // butin : carte en bas de l'écran (icône, nom, effet)
    if (this.loot) {
      const L = this.loot;
      L.t += dt;
      const a = Math.min(1, L.t * 5, Math.max(0, (3.2 - L.t) * 2));
      g.globalAlpha = a;
      // à gauche, à mi-hauteur : ni le centre de la vue ni les barres du bas
      const bw = Math.min(440, W * 0.4), bh = 74, bx = 16 - (1 - Math.min(1, L.t * 5)) * 30, by = Math.round(H * 0.42);
      g.fillStyle = "rgba(12,8,14,.88)"; g.fillRect(bx, by, bw, bh);
      g.strokeStyle = L.color; g.lineWidth = 2; g.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
      const tk = L.tex && this.sc.textures.exists(L.tex) ? L.tex : `it_${L.k}`;
      const ic = this.sc.textures.exists(tk) ? this.sc.textures.get(tk).getSourceImage() as HTMLImageElement : null;
      if (ic) { g.imageSmoothingEnabled = false; g.drawImage(ic, bx + 10, by + 9, 56, 56); }
      g.textAlign = "left";
      g.font = `bold 20px ${PIXEL_FONT}`; g.fillStyle = L.color; g.fillText(L.name, bx + 76, by + 30);
      g.font = `15px ${PIXEL_FONT}`; g.fillStyle = "#e8dcc0"; g.fillText(L.desc, bx + 76, by + 55, bw - 86);
      g.textAlign = "center";
      g.globalAlpha = 1;
      if (L.t > 3.2) this.loot = null;
    }
    // gelé : bords de l'écran givrés et compte à rebours
    const frz = this.sc.state.players.get(this.sc.me)?.frozen ?? 0;
    if (frz > 0 && !dead) {
      const k = Math.min(1, frz / 0.4);
      const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.7);
      grad.addColorStop(0, "rgba(190,232,255,0)"); grad.addColorStop(1, `rgba(200,236,255,${0.75 * k})`);
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.font = `bold 28px ${PIXEL_FONT}`;
      const txt = `Gelé ! ${frz.toFixed(1).replace(".", ",")} s`;
      g.lineWidth = 6; g.strokeStyle = "#0a2030"; g.strokeText(txt, W / 2, H * 0.36);
      g.fillStyle = "#e8f8ff"; g.fillText(txt, W / 2, H * 0.36);
    }
    // dans la poigne de la Main du Maître : doigts noirs sur les bords, il faut se débattre
    const held = this.sc.state.players.get(this.sc.me)?.held ?? 0;
    if (held > 0 && !dead) {
      const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.65);
      grad.addColorStop(0, "rgba(20,8,32,0)"); grad.addColorStop(1, "rgba(30,10,50,0.92)");
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.font = `bold 28px ${PIXEL_FONT}`;
      const txt = "Saisi par la Main ! Martèle le clic", jit = (Math.random() - 0.5) * 3;
      g.lineWidth = 6; g.strokeStyle = "#12061e"; g.strokeText(txt, W / 2 + jit, H * 0.36);
      g.fillStyle = "#e8d8ff"; g.fillText(txt, W / 2 + jit, H * 0.36);
    }
    // réticule
    if (!dead) {
      const cx = W / 2, cy = H / 2;
      g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(cx - 3, cy - 3, 6, 6);
      g.fillStyle = this.inReach ? "rgba(255,80,60,.95)" : "rgba(255,240,210,.9)"; g.fillRect(cx - 2, cy - 2, 4, 4);
      // ennemi à portée de mêlée : crochets rouges
      if (this.inReach) {
        g.strokeStyle = "rgba(255,80,60,.9)"; g.lineWidth = 2;
        for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(cx + sx * 9, cy - 7); g.lineTo(cx + sx * 12, cy - 7); g.lineTo(cx + sx * 12, cy + 7); g.lineTo(cx + sx * 9, cy + 7); g.stroke(); }
      }
      // tir chargé : un cercle se remplit autour du réticule (blanc quand la charge est complète)
      if (this.charge > 0) {
        const k = Math.min(1, this.charge);
        g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,.5)";
        g.beginPath(); g.arc(cx, cy, 16, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2; g.strokeStyle = k >= 1 ? "#fff4fa" : "rgba(255,120,200,.95)";
        g.beginPath(); g.arc(cx, cy, 16, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); g.stroke();
      }
      // coup porté : petite croix
      if (this.hitT > 0) {
        this.hitT -= dt;
        const r0 = 6, r1 = this.hitCrit ? 15 : 12;
        g.strokeStyle = this.hitCrit ? "#ffb040" : "#ffffff"; g.lineWidth = 2.5;
        g.beginPath();
        for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(cx + ax * r0, cy + ay * r0); g.lineTo(cx + ax * r1, cy + ay * r1); }
        g.stroke();
      }
      // coup final : croix rouge qui grossit puis s'efface, anneau qui s'ouvre
      if (this.killT > 0) {
        this.killT -= dt;
        const k = 1 - Math.max(0, this.killT) / KILL_MARK, fade = Math.min(1, this.killT / 0.15 + 0.05);
        const r0 = 7 + k * 3, r1 = (this.killBig ? 20 : 16) + k * 4;
        g.lineCap = "round";
        g.lineWidth = 6; g.strokeStyle = `rgba(0,0,0,${0.55 * fade})`;
        g.beginPath();
        for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.moveTo(cx + ax * r0, cy + ay * r0); g.lineTo(cx + ax * r1, cy + ay * r1); }
        g.stroke();
        g.lineWidth = 3.5; g.strokeStyle = `rgba(255,${this.killBig ? 70 : 60},50,${fade})`; g.stroke();
        g.lineWidth = 2; g.strokeStyle = `rgba(255,120,90,${0.8 * (1 - k)})`;
        g.beginPath(); g.arc(cx, cy, 12 + k * (this.killBig ? 34 : 24), 0, Math.PI * 2); g.stroke();
        g.lineCap = "butt";
      }
      // jauge de la salle où l'on se tient (levier qui se remplit…)
      if (this.crossGauge) {
        const G = this.crossGauge, col = "#" + G.color.toString(16).padStart(6, "0");
        g.lineWidth = 8; g.strokeStyle = "rgba(0,0,0,.6)";
        g.beginPath(); g.arc(cx, cy, 30, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 5; g.strokeStyle = col;
        g.beginPath(); g.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + Math.max(0.001, G.prog) * Math.PI * 2); g.stroke();
        g.font = `bold 16px ${PIXEL_FONT}`;
        const txt = `${G.name} — ${Math.round(G.prog * 100)} %`;
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(txt, cx, cy + 56);
        g.fillStyle = col; g.fillText(txt, cx, cy + 56);
      }
      // cible visée : nom et vie sous le réticule
      else if (this.target) {
        const T = this.target, bw = 90, y = cy + 30;
        g.fillStyle = "rgba(0,0,0,.7)"; g.fillRect(cx - bw / 2 - 1, y - 1, bw + 2, 7);
        g.fillStyle = "#d83838"; g.fillRect(cx - bw / 2, y, bw * T.hp, 5);
        if (T.name) {
          g.font = `bold 13px ${PIXEL_FONT}`;
          g.lineWidth = 3; g.strokeStyle = "#000"; g.strokeText(T.name, cx, y + 20);
          g.fillStyle = "#f0d0c0"; g.fillText(T.name, cx, y + 20);
        }
      }
      // menaces hors du champ : chevrons rouges au bord d'un cercle
      const RC = Math.min(W, H) * 0.38;
      const blink = 0.55 + 0.45 * Math.sin(performance.now() / 70);
      for (const th of this.threats) {
        const a = th.a - Math.PI / 2;
        // ellipse aplatie : une menace dans le dos reste au-dessus de la barre de sorts
        const x = cx + Math.cos(a) * RC * 1.25, y = Math.min(H - 170, cy + Math.sin(a) * RC * 0.62);
        g.save(); g.translate(x, y); g.rotate(a + Math.PI / 2);
        const sz = 10 + 8 * th.k;
        g.beginPath(); g.moveTo(0, -sz); g.lineTo(sz * 0.9, sz * 0.4); g.lineTo(0, 0); g.lineTo(-sz * 0.9, sz * 0.4); g.closePath();
        g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,.7)"; g.stroke();
        g.fillStyle = `rgba(255,${th.wind ? 40 : 90},40,${(0.45 + 0.5 * th.k) * (th.wind ? blink : 1)})`; g.fill();
        g.restore();
        // tireur qui nous vise : petite mire sous le chevron
        if (th.aim) {
          const ax = cx + Math.cos(a) * RC * 1.25 * 0.86, ay = Math.min(H - 150, cy + Math.sin(a) * RC * 0.62 * 0.86 + 4);
          g.lineWidth = 2; g.strokeStyle = `rgba(255,70,50,${0.6 + 0.4 * blink})`;
          g.beginPath(); g.arc(ax, ay, 7, 0, Math.PI * 2);
          g.moveTo(ax - 11, ay); g.lineTo(ax - 3, ay); g.moveTo(ax + 3, ay); g.lineTo(ax + 11, ay);
          g.moveTo(ax, ay - 11); g.lineTo(ax, ay - 3); g.moveTo(ax, ay + 3); g.lineTo(ax, ay + 11);
          g.stroke();
        }
      }
    }
    // héros à terre : compte à rebours avant de se relever
    if (dead) {
      const meP = this.sc.state.players.get(this.sc.me);
      const r = Math.ceil(meP?.respawn ?? 0);
      if (r > 0) {
        g.font = `bold 30px ${PIXEL_FONT}`;
        const txt = `Vous vous relevez dans ${r} s`;
        g.lineWidth = 6; g.strokeStyle = "#000"; g.strokeText(txt, W / 2, H * 0.42);
        g.fillStyle = "#f0e2c0"; g.fillText(txt, W / 2, H * 0.42);
      }
    }
    // éclats d'impact au point touché : cœur blanc et traits projetés dans le sens de la lame
    for (const im of this.impacts) {
      im.t += dt;
      const life = im.crit ? 0.2 : 0.14, u = im.t / life;
      if (u >= 1) continue;
      const p = view.project(im.x, im.y, 0.5);
      if (!p) continue;
      const sx = p.sx * kx, sy = p.sy * ky, R = Math.min(140, (im.crit ? 70 : 46) * Math.min(2.2, p.scale * 1.4 + 0.4)) * (0.6 + 0.6 * u);
      g.save(); g.globalCompositeOperation = "lighter";
      const core = g.createRadialGradient(sx, sy, 0, sx, sy, R * 0.55);
      core.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - u)})`); core.addColorStop(1, "rgba(255,190,230,0)");
      g.fillStyle = core; g.beginPath(); g.arc(sx, sy, R * 0.55, 0, Math.PI * 2); g.fill();
      const n = im.crit ? 10 : 7, base = im.side ? (im.side < 0 ? Math.PI : 0) : -Math.PI / 2;
      g.strokeStyle = `rgba(255,${im.crit ? 210 : 240},${im.crit ? 140 : 250},${1 - u})`; g.lineCap = "round";
      for (let i = 0; i < n; i++) {
        const a = (im.side || i % 2 ? base : base + Math.PI) + ((i * 2.399) % 1.6 - 0.8) * (im.side ? 1 : 1.9);
        const r0 = R * (0.25 + 0.3 * u), r1 = R * (0.75 + 0.5 * ((i * 0.618) % 1));
        g.lineWidth = (im.crit ? 4 : 3) * (1 - u) + 1;
        g.beginPath(); g.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0); g.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1); g.stroke();
      }
      g.restore();
    }
    this.impacts = this.impacts.filter((im) => im.t < 0.25);
    // esquive : lignes de vitesse qui filent vers les bords (renouvelées à chaque image)
    if (this.dashFx > 0.05) {
      const k = Math.min(1, this.dashFx * 1.3);
      g.save(); g.globalCompositeOperation = "lighter"; g.lineCap = "round";
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, r0 = Math.max(W, H) * (0.2 + Math.random() * 0.14), len = Math.max(W, H) * (0.14 + Math.random() * 0.26) * k;
        const ex = Math.cos(a), ey = Math.sin(a) * 0.75;
        g.strokeStyle = `rgba(240,230,255,${(0.35 + Math.random() * 0.4) * k})`; g.lineWidth = 2 + Math.random() * 4;
        g.beginPath(); g.moveTo(W / 2 + ex * r0, H / 2 + ey * r0); g.lineTo(W / 2 + ex * (r0 + len), H / 2 + ey * (r0 + len)); g.stroke();
      }
      const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.7);
      vg.addColorStop(0, "rgba(20,10,40,0)"); vg.addColorStop(1, `rgba(30,15,55,${0.35 * k})`);
      g.globalCompositeOperation = "source-over"; g.fillStyle = vg; g.fillRect(0, 0, W, H);
      g.restore();
    }
    // coup reçu : bords de l'écran rouges (la vue de dessus a son aberration chromatique, invisible ici)
    if (this.hurtFlash > 0 && settings.flash) {
      const k = this.hurtFlash;
      // limité aux bords : sous une pluie de coups, le centre de l'écran (les ennemis) doit rester lisible
      const grad = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.42, W / 2, H / 2, Math.max(W, H) * 0.72);
      grad.addColorStop(0, "rgba(200,0,0,0)"); grad.addColorStop(1, `rgba(170,0,0,${0.5 * k})`);
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
    }
    // repères de coups reçus : arc rouge du côté de l'attaque
    for (const h of this.hurts) {
      h.t += dt;
      const rel = wrap(h.a - this.yaw) - Math.PI / 2;   // 0 = devant (haut de l'écran)
      const a = Math.max(0, 1 - h.t / 1.1);
      const R = Math.min(W, H) * 0.22;
      g.strokeStyle = `rgba(255,40,30,${0.85 * a})`; g.lineWidth = 10;
      g.beginPath(); g.arc(W / 2, H / 2, R, rel - 0.35, rel + 0.35); g.stroke();
    }
    this.hurts = this.hurts.filter((h) => h.t < 1.1);
    // invite à reprendre la souris
    if (!this.locked && !this.isBlocked() && !dead) {
      g.font = `bold 22px ${PIXEL_FONT}`;
      g.lineWidth = 5; g.strokeStyle = "#000";
      const txt = this.lockFailed ? "Cliquez dans le jeu pour capturer la souris (ou approchez-la d'un bord pour tourner)" : "Cliquez pour reprendre le contrôle";
      g.strokeText(txt, W / 2, H / 2 + 60); g.fillStyle = "#ffe8b0"; g.fillText(txt, W / 2, H / 2 + 60);
    }
  }
}

const classOf = (cls: string) => CLASSES[cls as HeroClass] ?? CLASSES.warrior;

/** Colonne de lumière d'un légendaire : dégradé doux sur les deux axes, dessiné une fois. */
let beamCv: HTMLCanvasElement | null = null;
function legendBeam() {
  if (beamCv) return beamCv;
  const c = document.createElement("canvas"); c.width = 64; c.height = 256;
  const x = c.getContext("2d")!;
  for (let i = 0; i < 64; i++) {
    const d = Math.abs(i - 31.5) / 32, a = Math.pow(1 - d, 2.2);
    const gr = x.createLinearGradient(0, 256, 0, 0);
    gr.addColorStop(0, `rgba(255,${150 + 90 * a},${50 + 150 * a},${0.85 * a})`);
    gr.addColorStop(0.45, `rgba(255,170,60,${0.4 * a})`);
    gr.addColorStop(1, "rgba(255,160,40,0)");
    x.fillStyle = gr; x.fillRect(i, 0, 1, 256);
  }
  return (beamCv = c);
}
