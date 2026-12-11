// ─────────────────────────────────────────────────────────────
//  Scène de jeu : rendu de l'état serveur, prédiction locale du
//  héros, contrôles du Maître du Donjon, brouillard, effets.
// ─────────────────────────────────────────────────────────────
import { GEAR_ICONS, LEG, RARITY_COLORS, RARITY_CSS, SLOT_NAMES, decodeGear, gearIcon, type GearSlot } from "../../shared/loot";
import Phaser from "phaser";
import type { Room } from "@colyseus/sdk";
import {
  ARROW, BATK, BOSS, CLASSES, GAME, HERO, HERO_COLORS, INPUT_DT, INPUT_BUFFER, LICH, MONSTERS, MST, ROOMS, SPIDER, TILE, TRAPS, TST, atkCdFor, auraRadius, classOf, isBoss,
  holyRadius, meleeReach, novaRadius, whirlRadius, SPELLS, spawnMinDistNow, FLAMES, type MonsterKind, type SpellKind, type TrapKind,
  ITEMS, RELIC, TOME, TOMES, BOSS_ORDERS, BOSS_ORDER_RANGE, DM_T, POSSESS, HAND, MIMIC, KICK, GIANT_HAND, isBiome, type Biome, type TomeKind,
  INVASION, ASSAULT, packSize, LAIR, LAIR_KINDS, LAIR_ROMAN, lairTier, WELL, UNIT_ROMAN,
  CHAMP, CHAMP_IDS, CHAMP_INFO, CRATE, champMax, isChamp, type ChampKind,
  ANNEX, ANNEX_IDS, type AnnexKind, HERSE, DOCTRINES, DOCTRINE_IDS, isDoctrine, SIEGE, type SiegeKind, TRIAL,
  CHAINS, CAMP, CHARGE, defaultBuild, powerCostMult, HEART_ROOM, FIST, type FistKind,
} from "../../shared/constants";
import { doorShut, keyRoom, leverDoorRuns, type DoorRun } from "./landmarks";
import { lastFeedAt } from "./feed";
import { PING_COLOR, PING_LABEL, PING_LIFE, pingAt, hex, type Ping } from "./ping";
import { CHASM, FLOOR, GATE, Grid, LAVA, WALL, WATER, bfs, flameDir, nearChasm, ringField, tileInRect, type Rect } from "../../shared/dungeon";
import { airGrid, copyMotion, stepHero, type HeroInput, type HeroMotion, type MoveOpts } from "../../shared/movement";
import { DM_ITEMS, DM_ITEM_IDS, DM_ITEM_COLOR, isDmItem, type DmItem } from "../../shared/deathmatch";
import { HERO_FRAMES, MON_FRAMES, heroTexKey, makeMapTexture, makeParallaxTextures, makeTerrainTextures, makeTextures, type MapDecor } from "./textures";
import type { HeroDir } from "./pixelart";
import { PIXEL_FONT } from "./fonts";
import { LOOKS, lightLook } from "./biomes";
import { LR, LIGHT_MAX, buildLightField, type LightField, type TorchLight } from "./lightmap";
import { DARK } from "./look";
import { installPostFx, type GlowPipeline, type ToonPipeline } from "./postfx";
import { duckSwish, footstep, play, playPan, setListener, setMusicLevel, startAmbience, startMusic, stopAmbience, stopMusic } from "./sfx";
import type { FloorStyle } from "./pixelart";
import { onSettings, setSetting, settings } from "./settings";
import { FpsMode } from "./fpsmode";
import { Dm3D } from "./dm3d";
import { applyObjArt, artAttackK, artSpecial, objAnimKey, artTexKey, seedOf, artExtraKey, KICK_ANIM_T } from "./art";
import { preloadFx, makeFxAnims, playFx, hasFx } from "./vfx";
/** Voile de lumière de la vue de dessus : clarté loin des feux, et part de la lumière des feux ajoutée. */
const VEIL = { ambient: 0.7, gain: 0.5 };
/** Durée du geste d'attaque des héros (pixel art). */
const HERO_ATK_T = 0.32;
/** Hauteur du pixel art dans la vue du Maître, rapportée à l'ancien dessin. */
const ART_DM_K = 1.35;
/** Le cœur trône sur son piédestal (08/12) : décalage vers le haut dans la vue de dessus (px). */
const HEART_LIFT = 26;

/** Outil du Maître. « move » = piège tenu par la main (id du piège saisi). */
export interface Tool { a: "lair" | "trap" | "spell" | "order" | "move" | "mimic" | "wave" | "champ" | "throw" | "annex" | "herse" | "hand" | "fist"; k: string; label: string; key: string; id?: string }
export const TOOLS: Tool[] = [
  { a: "lair", k: "grunt", label: "Ossuaire", key: "1" },
  { a: "lair", k: "archer", label: "Nid d'archers", key: "2" },
  { a: "lair", k: "brute", label: "Antre d'ogre", key: "3" },
  { a: "lair", k: "necro", label: "Crypte nécromantique", key: "4" },
  // Champion : une seule case ; B (ou un clic sur la case déjà choisie) passe au champion suivant
  { a: "champ", k: "warlord", label: "Champion", key: "b" },
  { a: "trap", k: "spikes", label: TRAPS.spikes.name, key: "5" },
  { a: "trap", k: "flames", label: TRAPS.flames.name, key: "6" },
  { a: "trap", k: "pit", label: TRAPS.pit.name, key: "7" },
  // la Mimique est le 4e piège (vision du 07/12 : moins de verbes)
  { a: "mimic", k: "mimic", label: "Mimique", key: "8" },
  // simplification du 07/12 : trois sorts (Gel, Bourrasque, pouvoir de la doctrine sur J)
  { a: "spell", k: "freeze", label: SPELLS.freeze.name, key: "g" },
  { a: "spell", k: "gust", label: SPELLS.gust.name, key: "f" },
  // grimoire du 08/12 : seuls les pouvoirs choisis au salon (3, puis 4 avec le marchand) apparaissent
  { a: "spell", k: "curse", label: SPELLS.curse.name, key: "k" },
  { a: "spell", k: "sabotage", label: SPELLS.sabotage.name, key: "l" },
  { a: "spell", k: "dark", label: SPELLS.dark.name, key: "o" },
  { a: "wave", k: "scout", label: "Meute de pillards", key: "v" },
  // territoire (une seule sorte de salle annexée), herses (préparation), pouvoir de doctrine
  { a: "annex", k: "nest", label: "Nid", key: "c" },
  { a: "herse", k: "herse", label: "Herse", key: "h" },
  { a: "spell", k: "raise", label: SPELLS.raise.name, key: "j" },
  { a: "spell", k: "warcry", label: SPELLS.warcry.name, key: "j" },
  // Main du Maître (08/12) : elle descend dans le donjon et le Maître la pilote (gifles, saisie des héros)
  { a: "hand", k: "hand", label: "Main du Maître", key: "u" },
  // gestes de la main (11/12) : Poing du ciel et Claque, toujours en main une fois la partie lancée
  { a: "fist", k: "punch", label: FIST.punch.name, key: "t" },
  { a: "fist", k: "smack", label: FIST.smack.name, key: "y" },
];
/** Pouvoirs du grimoire du Maître (les autres sont cachés). */
export const buildOf = (s: any): string[] => s?.rg?.build?.length ? [...s.rg.build] : defaultBuild(s?.doctrine ?? "necro");
export const toolAllowed = (t: Tool, s: any) => {
  if (t.a !== "spell") return true;
  const d = isDoctrine(s?.doctrine) ? DOCTRINES[s.doctrine as keyof typeof DOCTRINES] : null;
  const excl = DOCTRINE_IDS.flatMap((k) => DOCTRINES[k].spells);
  if (excl.includes(t.k) && !d?.spells.includes(t.k)) return false;
  return buildOf(s).includes(t.k);
};
/** Coût d'un pouvoir en mana, rang compris (marchand). */
export const spellCost = (s: any, k: string) => Math.round(SPELLS[k as SpellKind].cost * powerCostMult(s?.rg?.ranks?.get(k) ?? 1));
/** Couleur de lueur des repaires (même teinte que leur pixel art). */
export const LAIR_TINT: Record<string, number> = { grunt: 0xf4ecd0, archer: 0xb8f070, brute: 0xffb040, necro: 0xd090ff };
/** Repaires du Maître en jeu. */
export const lairCount = (s: any) => { let n = 0; s?.monsters?.forEach((m: any) => { if (m.kind === "lair") n++; }); return n; };
/** Héros dans la partie (la taille d'une meute de pillards en dépend). */
export const heroCount = (s: any) => { let n = 0; s?.players?.forEach((p: any) => { if (p.role === "hero") n++; }); return Math.max(1, n); };
/** Attaques du boss : seulement quand le Maître l'incarne (E), lancées vers la souris (simplification du 07/12). */
export const ORDER_TOOLS: Tool[] = [
  { a: "order", k: "0", label: "Attaque 1", key: "r" },
  { a: "order", k: "1", label: "Attaque 2", key: "t" },
  { a: "order", k: "2", label: "Attaque 3", key: "y" },
];
export const orderCd = (s: any, k: string): number => s[`cdOrder${k}`] ?? 0;
/** Boss réveillé (ou null). */
export function bossOf(s: any): any {
  let b: any = null;
  s?.monsters?.forEach((m: any) => { if (isBoss(m.kind)) b = m; });
  return b;
}
/** Champions du Maître en jeu. */
export const champCount = (s: any) => { let n = 0; s?.monsters?.forEach((m: any) => { if (isChamp(m.kind)) n++; }); return n; };
/** Main du Maître dans le donjon (ou null). */
export function handOf(s: any): any {
  let h: any = null;
  s?.monsters?.forEach((m: any) => { if (m.kind === "hand") h = m; });
  return h;
}
/** Monstre incarné par le Maître (ou null). */
export function possessedOf(s: any): any {
  return s?.possessed && s.possessId ? s.monsters?.get(s.possessId) ?? null : null;
}
/** Nom des objets rares → icône /ui/items/<id>.png */
export const ITEM_ICONS = ["blade", "trollheart", "boots", "potion", "flameblade", "frostfang", "thunder", "bloodblade",
  "phoenix", "aegis", "hourglass", "lantern", "library", "forge", "prison"];
const isTeam = (p: any) => p.role === "hero" || p.role === "ally";

/** Recharge restante d'un sort (lue dans l'état synchronisé). */
export function spellCd(s: any, k: string): number {
  return k === "dark" ? s.cdDark : k === "curse" ? s.cdCurse : k === "freeze" ? s.cdFreeze : k === "gust" ? s.cdGust : k === "raise" ? s.rg?.cdRaise : k === "warcry" ? s.rg?.cdWarcry : k === "sabotage" ? s.rg?.cdSab : 0;
}
export function toolCost(t: Tool, prep: boolean, bossKind = "boss", tal?: any, nHeroes = 4, doctrine = "") {
  if (t.a === "spell") return SPELLS[t.k as SpellKind].cost;
  if (t.a === "annex") return prep ? ANNEX.prepCost : ANNEX.cost;
  if (t.a === "herse") return prep ? Math.round(HERSE.prepCost * DM_T.cost(tal)) : 0;
  if (t.a === "wave") return Math.round(INVASION.costPer * packSize(nHeroes) * DM_T.cost(tal));
  if (t.a === "move") return prep ? 0 : HAND.moveCost;
  if (t.a === "champ") return Math.round((prep ? CHAMP.prepCost : CHAMP.cost) * DM_T.cost(tal));
  if (t.a === "throw") return CRATE.cost;
  if (t.a === "hand") return GIANT_HAND.cost;
  if (t.a === "fist") return FIST[t.k as FistKind].cost;
  if (t.a === "mimic") return Math.round((prep ? MIMIC.prepCost : MIMIC.cost) * DM_T.cost(tal));
  if (t.a === "order") return Math.round(BOSS_ORDERS[(isBoss(bossKind) ? bossKind : "boss")][Number(t.k)].cost);
  const def = t.a === "lair" ? LAIR_KINDS[t.k as keyof typeof LAIR_KINDS] : TRAPS[t.k as TrapKind];
  return Math.round((prep ? def.prepCost : def.cost) * DM_T.cost(tal));
}
/** Coût pour exploiter un puits de mana. */
export const toolCostWell = (prep: boolean, tal?: any) => `${Math.round((prep ? WELL.prepCost : WELL.cost) * DM_T.cost(tal))} ${prep ? "or" : "mana"}`;
/** Coût d'un ordre au boss, talents du Maître compris. */
export const orderCost = (s: any, kind: string, k: number) => Math.round(BOSS_ORDERS[kind as "boss"][k].cost);

interface HeroView {
  c: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  sword: Phaser.GameObjects.Image;
  aura: Phaser.GameObjects.Graphics;
  /** Anneau au sol à la couleur du joueur : on repère les héros d'un coup d'œil, surtout dans la vue du Maître. */
  ring: Phaser.GameObjects.Graphics;
  auraR: number;
  cls: string;
  label: Phaser.GameObjects.Text;
  bar: Phaser.GameObjects.Graphics;
  rx: number; ry: number;
  swingT: number; swingDir: number; swingAim: number; finisher: boolean;
  /** Geste d'attaque affiché (pixel art), en secondes restantes. */
  atkT?: number;
  /** Coup de pied affiché (pixel art), en secondes restantes. */
  kickT?: number;
  lastHp: number; flashUntil: number;
  key: string; px: number; py: number; walkT: number; front: boolean;
  hurtT: number; ghostT: number; stepT: number; dashing: boolean;
  /** Instant du K.O. (chute PixelLab dans la vue du Maître). */
  deadAt?: number;
  /** Orientation du corps : face / dos / profil, et côté du profil (1 = droite). */
  dir: HeroDir; faceX: number;
  /** Temps restant pendant lequel le héros regarde là où il frappe (et non là où il marche). */
  aimHold: number;
  /** Direction de marche lissée, angle de l'arme au repos, petit « pop » de demi-tour, réapparition. */
  mvx: number; mvy: number; wAng: number; turnT: number; spawnT: number; wasAlive: boolean;
}
interface MonView {
  img: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
  tele: Phaser.GameObjects.Graphics;
  rx: number; ry: number; lastHp: number; flashUntil: number;
  squash: number; born: number; walkT: number; face: number;
  kind: string; lastSt: number; lunge: number; lungeDir: number;
  /** Avancement du geste d'attaque (0 → 1), -1 hors attaque : choisit l'image d'attaque. */
  atkP?: number;
  /** Dernière orientation, PV vus et instant du dernier coup encaissé (image « coup encaissé »). */
  dir?: number; hpSeen?: number; hurtAt?: number;
  /** Renversé par un coup de pied : 0 debout → 1 à terre (lissé). */
  downK?: number;
}
interface FeatView { img: Phaser.GameObjects.Image; glow: Phaser.GameObjects.Image; g: Phaser.GameObjects.Graphics; label?: Phaser.GameObjects.Text; deco: Phaser.GameObjects.Image[] }

/** Cycle de marche : repos, pas gauche, repos, pas droit. */
const WALK = [0, 1, 0, 2];

const lerpK = (dt: number, k: number) => 1 - Math.exp(-k * dt);
const FOG_K = 4;

export class GameScene extends Phaser.Scene {
  room: Room<any, any> | null = null;
  me = "";
  grid: Grid | null = null;
  mapKey = "";
  entrance: Rect | null = null;
  fpsSpecial: { style: string; rect: Rect }[] = [];
  exitDist: Int32Array | null = null;     // distance (en tuiles) jusqu'à la porte du donjon
  exitG?: Phaser.GameObjects.Graphics;     // porte et barricade
  exitGlow?: Phaser.GameObjects.Image;
  exitLabel?: Phaser.GameObjects.Text;

  mapImg?: Phaser.GameObjects.Image;
  fog?: Phaser.GameObjects.RenderTexture;
  fogRim?: Phaser.GameObjects.Graphics;   // même pénombre autour de la carte, là où le brouillard ne va pas
  overlay!: Phaser.GameObjects.Graphics;
  heroes = new Map<string, HeroView>();
  /** Direction demandée au clavier par le joueur local (pour orienter son héros sans attendre le serveur). */
  localMove = { x: 0, y: 0 };
  localAimHold = 0;
  monsters = new Map<string, MonView>();
  /** Monstres en train de tomber (la vue FPS joue leur chute). */
  /** Monstres qui meurent (vue FPS) ; hx/hy : sens du dernier coup reçu (projette le corps), crit : coup fort. */
  recentHits: { x: number; y: number; dx: number; dy: number; crit: boolean; mine: boolean; at: number }[] = [];
  dying: { id: string; kind: string; x: number; y: number; dir: number; t0: number; hx?: number; hy?: number; crit?: boolean; mine?: boolean }[] = [];
  traps = new Map<string, Phaser.GameObjects.Image>();
  projs = new Map<string, Phaser.GameObjects.Image>();
  pickups = new Map<string, Phaser.GameObjects.Image>();
  zones = new Map<string, Phaser.GameObjects.Image>();
  feats = new Map<string, FeatView>();
  annexViews = new Map<string, FeatView>();
  baseTiles: number[] = [];                       // tuiles à la construction : murs effondrés, inondations
  shapeG?: Phaser.GameObjects.Graphics;           // anneaux, éboulis des raccourcis, eau des écluses
  herseG?: Phaser.GameObjects.Graphics;
  nemLabels = new Map<string, Phaser.GameObjects.Text>();
  /** Grilles de la chambre du cœur (une image par tuile fermée) et dernière carte reçue. */
  gateImgs = new Map<number, Phaser.GameObjects.Image>();
  lastTiles = "";
  cullT = 0;
  heartImg?: Phaser.GameObjects.Image;
  heartGlow?: Phaser.GameObjects.Image;
  torchGlows: Phaser.GameObjects.Image[] = [];
  torchImgs: Phaser.GameObjects.Image[] = [];
  decoImgs: Phaser.GameObjects.Image[] = [];
  // Lieu : fonds en parallaxe, terrains animés, poussières d'ambiance, post-traitement
  biome: Biome = "crypt";
  parallax: { ts: Phaser.GameObjects.TileSprite; f: number; zk: number; scale: number; vx: number; vy: number }[] = [];
  terrainFx: { img: Phaser.GameObjects.Image; glow?: Phaser.GameObjects.Image; lava: boolean }[] = [];
  terrainN = 6; terrainT = 0; terrainF = 0;
  decorFx: MapDecor["emitters"] = [];
  decorT = 0;
  motes?: Phaser.GameObjects.Particles.ParticleEmitter;
  /** Fonds assombris pour la vue du Maître (le niveau ressort mieux). */
  bgDimmed = false;
  mistAlpha = 1;
  heroLights = new Map<string, Phaser.GameObjects.Image>();
  fxp: { glow: GlowPipeline; toon: ToonPipeline } | null = null;
  hitFx = 0;              // aberration chromatique quand le héros local est touché
  /** Mesure de fluidité : si le jeu rame, on coupe les lueurs puis le cel shading (voir settings.fxAuto). */
  perf = { t: 0, frames: 0, strikes: 0 };
  fxLimit = 2;            // 2 = tout, 1 = sans lueurs, 0 = sans post-traitement
  onFxReduced: (level: number) => void = () => {};
  /** Coffres piégés (Mimiques) : seul le Maître en reçoit la liste. */
  mimicIds = new Set<string>();
  heartRing!: Phaser.GameObjects.Graphics;
  heartRoomG?: Phaser.GameObjects.Graphics;
  heartLastHp = 0;
  heartFlash = 0;
  lightImg!: Phaser.GameObjects.Image;
  visionK = 1;            // 1 = vision normale, 0.5 = Ténèbres du Maître
  hitStopUntil = 0;       // micro-pause des monstres quand on frappe
  beatT = 0;              // battements du cœur (son)
  lastSec = -1;
  heroCanSeeR = GAME.heroVision * 0.92;
  roomProg = new Map<string, number>();   // progression locale (estimée) sur grimoire / enclume

  // Prédiction du héros local
  pred: HeroMotion = { x: 0, y: 0, dashT: 0, dashCd: 0, dashDx: 0, dashDy: 0, kbx: 0, kby: 0, speed: CLASSES.warrior.speed, slow: 0, frozen: 0, vx: 0, vy: 0 };
  /** Position prédite avant le dernier pas fixe : l'image est interpolée entre les deux (pas de saccade à 75-144 Hz). */
  predPrevX = 0; predPrevY = 0;
  pending: HeroInput[] = [];
  seq = 0;
  acc = 0;
  dirty = false;
  smoothX = 0; smoothY = 0;
  localAtkCd = 0; localCombo = 0; localComboT = 0;
  wantDash = false; wantAtk = false; wantSkill = false; wantTome = false; wantKick = false;
  /** Mémoire des touches : un appui un peu trop tôt (pendant la recharge) part dès que c'est possible. */
  bufDash = 0; bufAtk = 0; bufSkill = 0;
  /** Recharge du coup de pied, prédite côté client (R ou clic molette). */
  localKickCd = 0;
  /** Archère : temps de maintien du clic (tir chargé), clic du pas précédent, charge relâchée à envoyer. */
  chargeT = 0; prevHeld = false; chargeOut = 0;

  keys!: Record<string, Phaser.Input.Keyboard.Key>;
  tool: Tool | null = null;
  onToolChange: (t: Tool | null) => void = () => {};
  onError: (m: string) => void = () => {};
  onHurtMe: () => void = () => {};
  dragging: { x: number; y: number; sx: number; sy: number } | null = null;
  role = "none";
  // Incarnation du boss
  possessed = false;
  savedZoom = 1;
  binAcc = 0;
  onPossess: (on: boolean) => void = () => {};
  // Main du Maître : ce qu'elle survole (piège à saisir, monstre à gifler) et ce qu'elle tient
  hover: { t: "trap" | "mon" | "prop"; id: string; x: number; y: number; r: number } | null = null;
  /** Caisses et tonneaux du décor (ombre au sol + caisse, soulevée ou en vol). */
  props = new Map<string, { img: Phaser.GameObjects.Image; shadow: Phaser.GameObjects.Ellipse; z: number; rx: number; ry: number }>();
  /** Champions : nom au-dessus de la tête. */
  champLabels = new Map<string, Phaser.GameObjects.Text>();
  onHand: (ev: "place" | "grab" | "slap" | "cancel") => void = () => {};
  /** Sens du geste de la souris (monde, normé), pour la Claque : il suit les derniers mouvements du curseur. */
  swipe = { x: 1, y: 0 };
  /** Vue 3D du Maître active (réglage, rôle, WebGL 2 disponible). */
  dm3dOn = () => this.dm3d.on;
  private swipeLast: { x: number; y: number } | null = null;
  private swipeV = { x: 0, y: 0 };
  private trackSwipe(dt: number) {
    const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    if (this.swipeLast && dt > 0) {
      const k = Math.min(1, dt * 10);
      this.swipeV.x += ((wp.x - this.swipeLast.x) / dt - this.swipeV.x) * k;
      this.swipeV.y += ((wp.y - this.swipeLast.y) / dt - this.swipeV.y) * k;
      const l = Math.hypot(this.swipeV.x, this.swipeV.y);
      if (l > 60) { this.swipe.x = this.swipeV.x / l; this.swipe.y = this.swipeV.y / l; }
    }
    this.swipeLast = { x: wp.x, y: wp.y };
  }
  ghost?: Phaser.GameObjects.Image;
  /** Sous le curseur du Maître : pourquoi la pose est refusée, avant même de cliquer (élément HTML, hors des effets d'image). */
  whyEl?: HTMLElement;
  /** Pings d'équipe en cours (voir ping.ts) ; lus aussi par la vue à la première personne. */
  pings: Ping[] = [];
  pingG?: Phaser.GameObjects.Graphics;
  pingTxt = new Map<Ping, Phaser.GameObjects.Text>();
  // Caméra : secousses (la plus forte l'emporte) et zooms animés
  shakeEnd = 0; shakeAmp = 0;
  zoomTween?: Phaser.Tweens.Tween | Phaser.Tweens.TweenChain;
  reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  /** Vue à la première personne du héros local (voir fpsmode.ts). */
  fps = new FpsMode(this);
  /** Vue 3D du Maître (donjon vu du ciel, main géante). */
  dm3d = new Dm3D(this);
  /** Objets éphémères à montrer aussi en vue à la première personne (position au sol, hauteur en tuiles). */
  fpsExtras: { img: Phaser.GameObjects.Image; gx: number; gy: number; z?: () => number; size?: number; shadow?: number; glow?: number }[] = [];
  /** Portes des salles de levier (09/12) : seuils, et leur dessin dans la vue du Maître. */
  leverDoors: DoorRun[] = [];
  doorG?: Phaser.GameObjects.Graphics;

  constructor() { super("game"); }

  preload() {
    preloadFx(this);
    for (const n of ITEM_ICONS) this.load.image(`it_${n}`, `/ui/items/${n}.png`);
    for (const p of GEAR_ICONS) this.load.image(`ui_${p}`, `/ui/${p}.png`);
    for (const n of ["open", "pinch", "slap", "cast", "fist"]) this.load.image(`hand_${n}`, `/ui/hand/${n}.png`);
    // deathmatch : objets de la carte (PixelLab, 11/12)
    for (const k of DM_ITEM_IDS) this.load.image(`dmi_${k}`, `/ui/dm/${k}.png`);
  }

  create() {
    makeTextures(this);
    makeFxAnims(this);
    applyObjArt(this);
    this.lightImg = this.make.image({ x: 0, y: 0, key: "light", add: false });
    this.cameras.main.setBackgroundColor("#08070a");   // la toile est transparente (vue 3D du Maître dessous)
    this.overlay = this.add.graphics().setDepth(60);
    this.heartRing = this.add.graphics().setDepth(9);
    this.input.mouse?.disableContextMenu();

    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = this.input.keyboard!.addKeys({
      w: K.W, z: K.Z, a: K.A, q: K.Q, s: K.S, d: K.D,
      up: K.UP, down: K.DOWN, left: K.LEFT, right: K.RIGHT,
      space: K.SPACE, shift: K.SHIFT, e: K.E, c: K.C, ctrl: K.CTRL,
    }, false) as Record<string, Phaser.Input.Keyboard.Key>;
    // Ne pas capturer les touches quand on écrit dans un champ du menu
    this.input.keyboard!.on("keydown", (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      // deathmatch : Espace saute, Maj esquive, C (ou Ctrl) s'accroupit / glisse
      if (this.role === "hero" && (this.arena ? e.key === "Shift" : (e.code === "Space" || e.key === "Shift"))) this.wantDash = true;
      if (this.arena && (e.code === "Space" || e.key === "Control")) e.preventDefault();
      if (this.role === "hero" && (e.key === "e" || e.key === "E")) this.wantSkill = true;
      if (this.role === "hero" && (e.key === "f" || e.key === "F") && !e.repeat) this.wantTome = true;
      if (this.role === "hero" && (e.key === "r" || e.key === "R") && !e.repeat) this.wantKick = true;
      if (this.role === "hero" && (e.key === "g" || e.key === "G") && !e.repeat) this.sendPing();
      if (this.role === "hero" && (e.key === "x" || e.key === "X")) this.fps.turnAround();
      if (this.role === "hero" && (e.key === "v" || e.key === "V")) this.fps.recenter();
      // C : passer de la vue à la première personne à la vue de dessus (regard à 360°) et inversement
      if (this.role === "hero" && !this.arena && (e.key === "c" || e.key === "C")) {
        const toFps = settings.heroView !== "fps";
        setSetting("heroView", toFps ? "fps" : "top");
        if (toFps) this.fps.requestLock();   // un appui de touche autorise la capture : pas de clic perdu
      }
      if (this.role === "dm") {
        const key = e.key.toLowerCase();
        if (key === "e") { this.togglePossess(); return; }
        if (this.possessed) {
          // Incarné : les ordres partent tout de suite vers la souris ; Échap relâche le boss
          const o = ORDER_TOOLS.find((t) => t.key === key);
          if (o && isBoss(possessedOf(this.state)?.kind)) this.orderAtPointer(o);
          if (e.key === "Escape") this.togglePossess();
          return;
        }
        // Espace : caméra sur le héros suivant (Maj+Espace : le précédent) ; X : au dernier événement du fil
        if (e.code === "Space") { e.preventDefault(); if (!e.repeat) this.jumpToHero(e.shiftKey ? -1 : 1); return; }
        if (key === "x" && !e.repeat) { const at = lastFeedAt(); if (at) this.dmGoTo(at.x, at.y); return; }
        const t = TOOLS.find((t) => t.key === key && toolAllowed(t, this.state));
        if (t) this.pickTool(t);
        if (e.key === "Escape") { if (this.tool) this.onHand("cancel"); this.setTool(null); }
      }
    });

    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      if (this.role === "hero" && p.leftButtonDown()) this.wantAtk = true;
      if (this.role === "hero" && p.rightButtonDown()) this.wantKick = true;
      if (this.role === "hero" && p.middleButtonDown()) this.sendPing();
      if (this.role === "dm" && this.possessed) return;   // clic = attaque du boss (voir updatePossess)
      if (this.role === "dm" || this.role === "none") {
        if (p.rightButtonDown()) { if (this.tool) this.onHand("cancel"); this.setTool(null); }
        if (p.leftButtonDown() && !this.tool && this.role === "dm" && this.handClick(p)) return;
        if (p.middleButtonDown() || (p.leftButtonDown() && !this.tool)) {
          const cam = this.cameras.main;
          this.dragging = { x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
        }
        if (p.leftButtonDown() && this.tool && this.role === "dm") this.placeTool(p);
      }
    });
    this.input.on("pointerup", () => { this.dragging = null; });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (!this.dragging) return;
      const cam = this.cameras.main;
      cam.scrollX = this.dragging.sx - (p.x - this.dragging.x) / cam.zoom;
      cam.scrollY = this.dragging.sy - (p.y - this.dragging.y) / cam.zoom;
    });
    this.input.on("wheel", (_p: any, _o: any, _dx: number, dy: number) => {
      if (this.role === "hero" || this.zoomTween?.isPlaying()) return;
      const cam = this.cameras.main;
      // Zoom proportionnel au défilement : doux au trackpad (Mac), franc à la molette
      const d = Phaser.Math.Clamp(dy, -120, 120);
      cam.setZoom(Phaser.Math.Clamp(cam.zoom * Math.exp(-d * 0.0012), 0.35, 2.2));
    });
    this.scale.on("resize", () => this.applyHeroZoom());
    this.fxp = installPostFx(this, this.cameras.main);
    this.applyFx();
    this.fps.install();
    // un changement des réglages d'effets remet la réduction automatique à zéro : le joueur vient de dire ce qu'il veut voir
    let fxKey = `${settings.glow}${settings.toon}${settings.fxAuto}${settings.aa}`;
    onSettings(() => {
      const k = `${settings.glow}${settings.toon}${settings.fxAuto}${settings.aa}`;
      if (k !== fxKey) { fxKey = k; this.fxLimit = 2; this.perf.strikes = 0; }
      this.applyFx();
    });
  }

  /** Post-traitement selon les réglages et le lieu (lueurs, cel shading, étalonnage). */
  applyFx() {
    if (!this.fxp) return;
    const { glow, toon } = this.fxp, g = LOOKS[this.biome].grade;
    const lim = settings.fxAuto ? this.fxLimit : 2;
    // vue 3D du Maître : la 3D a ses lueurs et son étalonnage ; Phaser (transparent) ne dessine plus que l'interface du monde
    const d3 = this.dm3d?.on ?? false;
    glow.active = !d3 && settings.glow && lim >= 2;
    toon.active = !d3 && (settings.glow || settings.toon || settings.aa) && lim >= 1;
    toon.toon = settings.toon; toon.aa = settings.aa;
    toon.tint = g.tint; toon.sat = g.sat; toon.contrast = g.contrast;
    toon.heat = this.reducedMotion ? 0 : g.heat;
    // dernier palier de la réduction automatique : on retire aussi la brume et les poussières, coûteuses à remplir
    this.parallax[2]?.ts.setVisible(lim > 0);
    this.motes?.setVisible(lim > 0);
  }

  // ── Liaison avec la room ─────────────────────────────────────
  attach(room: Room<any, any>) {
    this.room = room;
    this.me = room.sessionId;
    room.onStateChange(() => { this.dirty = true; });
    room.onMessage("fx", (m: any) => this.fx(m));
    room.onMessage("mimics", (ids: any) => { this.mimicIds = new Set(Array.isArray(ids) ? ids : []); });
  }

  detach() {
    this.room = null;
    this.clearPings();
    this.clearWorld();
  }

  setTool(t: Tool | null) {
    // la main lâche la caisse qu'elle tenait sans la lancer
    if (this.tool?.a === "throw" && t !== this.tool && this.room && this.state?.props?.get(this.tool.id)?.st === 1) this.room.send("dm", { a: "drop", id: this.tool.id, x: 0, y: 0 });
    this.tool = t;
    this.onToolChange(t);
  }

  /** Sélection d'un outil du Maître (l'invocation du boss part tout de suite, sans viser). */
  pickTool(t: Tool) {
    if (t.a === "order" && t.k === "2") {
      const b = bossOf(this.state);
      const prev = this.tool;
      this.tool = t;
      const err = b ? this.orderError(b.x, b.y) : "Le boss dort encore.";
      this.tool = prev;
      if (err) { this.onError(err); return; }
      this.room!.send("dm", { a: "order", k: "2", x: b.x, y: b.y });
      return;
    }
    // Champion : la case déjà choisie passe au champion suivant au lieu de se refermer
    if (t.a === "champ" && this.tool === t) {
      t.k = CHAMP_IDS[(CHAMP_IDS.indexOf(t.k as ChampKind) + 1) % CHAMP_IDS.length];
      this.setTool(t);
      return;
    }
    this.setTool(this.tool === t ? null : t);
  }

  get state(): any { return this.room?.state; }
  /** Deathmatch (11/12) : la salle est une arène (héros contre héros). */
  get arena(): boolean { return !!this.room?.state?.match?.on; }
  private arenaOpts: { key: string; o: MoveOpts } | null = null;
  /** Options de mouvement du deathmatch (tremplins, survol des gouffres, Célérité) ; undefined hors arène. */
  moveOpts(): MoveOpts | undefined {
    if (!this.arena || !this.grid) return undefined;
    const s = this.state, key = `${s.seed}:${s.tiles.length}:${s.features?.size ?? 0}`;
    if (this.arenaOpts?.key !== key) {
      const pads: MoveOpts["pads"] = [];
      s.features?.forEach((f: any) => { if (f.kind === "pad") pads.push({ x: f.x, y: f.y, tx: f.kx, ty: f.ky }); });
      this.arenaOpts = { key, o: { pads, air: airGrid(this.grid) } };
    }
    const me = s.players.get(this.me);
    return { ...this.arenaOpts.o, haste: (me?.buffs?.get?.("dm_haste") ?? 0) > 0 ? DM_ITEMS.dm_haste.v : 0 };
  }

  togglePossess() {
    const s = this.state;
    if (!this.room || this.role !== "dm") return;
    if (s.possessed) { this.room.send("possess", { on: false }); return; }
    if (s.phase !== "run") { this.onError("Tu pourras incarner ton boss une fois le donjon ouvert."); return; }
    // seul le boss s'incarne (vision du 07/12 : le Maître reste l'architecte de son donjon)
    if (!bossOf(s)) { this.onError("Ton boss dort encore : il se réveille quand le cœur tombe à moitié."); return; }
    this.room.send("possess", { on: true });
  }

  /** Monstre le plus proche du curseur (tolérance plus large quand la vue est dézoomée). */
  monsterUnderPointer(): string {
    const s = this.state, cam = this.cameras.main;
    const wp = this.input.activePointer.positionToCamera(cam) as Phaser.Math.Vector2;
    let best = "", bd = Infinity;
    s.monsters?.forEach((m: any, id: string) => {
      const v = this.monsters.get(id);
      const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
      const r = MONSTERS[m.kind as MonsterKind]?.radius ?? 12;
      const d = Math.hypot(wp.x - x, wp.y - y - 4);
      if (d < r + 10 / cam.zoom + 6 && d < bd) { bd = d; best = id; }
    });
    return best;
  }

  /** Ordre au boss incarné, vers le curseur. */
  orderAtPointer(t: Tool) {
    const b = bossOf(this.state);
    if (!b) return;
    const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const prev = this.tool;
    this.tool = t;
    let x = wp.x, y = wp.y;
    // hors de portée : on vise le point le plus loin possible dans la direction de la souris
    const d = Math.hypot(x - b.x, y - b.y), R = BOSS_ORDER_RANGE * 0.98;
    if (t.k !== "2" && d > R && !(b.kind === "lich" && t.k === "1")) { x = b.x + (x - b.x) * R / d; y = b.y + (y - b.y) * R / d; }
    if (t.k === "2") { x = b.x; y = b.y; }
    const err = this.orderError(x, y);
    this.tool = prev;
    if (err) { this.onError(err); return; }
    this.room!.send("dm", { a: "order", k: t.k, x, y });
  }

  /** Le Maître pilote son boss : ZQSD, clic gauche pour frapper, la caméra suit. */
  updatePossess(dt: number) {
    const s = this.state, cam = this.cameras.main;
    const b = possessedOf(s);
    const id = b ? s.possessId : undefined;
    const v = id ? this.monsters.get(id) : undefined;
    if (!b || !v) return;
    const k = this.keys;
    const mx = (k.d.isDown || k.right.isDown ? 1 : 0) - (k.a.isDown || k.q.isDown || k.left.isDown ? 1 : 0);
    const my = (k.s.isDown || k.down.isDown ? 1 : 0) - (k.w.isDown || k.z.isDown || k.up.isDown ? 1 : 0);
    const ptr = this.input.activePointer;
    const wp = ptr.positionToCamera(cam) as Phaser.Math.Vector2;
    const aim = Math.atan2(wp.y - v.ry, wp.x - v.rx);
    this.binAcc += dt;
    if (this.binAcc >= 1 / 30) {
      this.binAcc = 0;
      this.room!.send("bin", { mx, my, a: ptr.leftButtonDown() ? 1 : 0, g: ptr.rightButtonDown() ? 1 : 0, r: aim });
    }
    // caméra centrée sur le boss (légère avance vers la souris)
    // le panneau du Maître occupe le bas de l'écran : on remonte le boss d'autant
    if (this.time.now - this.hudHAt > 500) { this.hudHAt = this.time.now; this.hudH = document.getElementById("dm-hud")?.offsetHeight ?? 0; }
    const hud = this.hudH / 2 / cam.zoom;
    const tx = v.rx + Math.cos(aim) * 40 - cam.width / 2, ty = v.ry + hud + Math.sin(aim) * 40 - cam.height / 2;
    const kk = lerpK(dt, 8);
    cam.scrollX += (tx - cam.scrollX) * kk; cam.scrollY += (ty - cam.scrollY) * kk;
    // viseur : direction et portée de l'attaque de base
    const g = this.overlay;
    if (b.kind === "hand") {
      // Main : portée de la gifle (rouge) et de la saisie (violet), temps restant
      const H = GIANT_HAND, R = H.slap.reach + HERO.radius;
      g.lineStyle(2, b.sub ? 0xffd060 : 0xff5ad0, 0.6);
      g.beginPath(); g.arc(v.rx, v.ry, R, aim - H.slap.halfArc, aim + H.slap.halfArc); g.strokePath();
      g.lineStyle(1.5, 0xb070ff, 0.4).strokeCircle(v.rx, v.ry, H.grab.reach + HERO.radius);
      const k = Math.max(0, b.life / H.life);
      g.fillStyle(0x000000, 0.6).fillRect(v.rx - 32, v.ry + 22, 64, 4);
      g.fillStyle(0xffd060, 0.9).fillRect(v.rx - 32, v.ry + 22, 64 * k, 4);
      return;
    }
    const def = MONSTERS[b.kind as MonsterKind];
    const reach = b.kind === "lich" ? def.range * 0.6 : b.kind === "archer" || b.kind === "necro" ? def.range : def.range + def.radius + HERO.radius;
    g.lineStyle(2, 0xff5ad0, 0.55);
    g.beginPath(); g.arc(v.rx, v.ry, reach, aim - 0.6, aim + 0.6); g.strokePath();
    g.lineStyle(1.5, 0xff5ad0, 0.35).lineBetween(v.rx + Math.cos(aim) * 26, v.ry + Math.sin(aim) * 26, v.rx + Math.cos(aim) * reach, v.ry + Math.sin(aim) * reach);
  }

  // ── Construction / destruction de la carte ───────────────────
  buildWorld() {
    const s = this.state;
    this.clearWorld(true);
    this.grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
    this.baseTiles = [...this.grid.tiles];
    const er = s.entranceRoom;
    this.entrance = er && er.length === 4 ? { x: er[0], y: er[1], w: er[2], h: er[3] } : null;
    this.exitDist = s.exitX > 0 ? bfs(this.grid, [{ tx: Math.floor(s.exitX / TILE), ty: Math.floor(s.exitY / TILE) }]) : null;
    if (s.exitX > 0) {
      // Porte du donjon : la lumière du dehors filtre par le mur ouest de la salle d'entrée
      this.exitGlow = this.add.image(s.exitX - TILE * 0.6, s.exitY, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(0xfff0c0).setScale(2.4).setAlpha(0.55);
      this.exitG = this.add.graphics().setDepth(12);
      this.exitLabel = this.add.text(s.exitX - 4, s.exitY - 46, "Sortie du donjon", {
        fontFamily: PIXEL_FONT, fontSize: "11px", color: "#ffe8b0", stroke: "#000", strokeThickness: 3, resolution: 2,
      }).setOrigin(0.5).setDepth(61);
    }
    const special: { style: FloorStyle; rect: Rect }[] = [];
    // les arènes des leviers ont aussi leur sol (dalles à runes dorées) quand les tuiles PixelLab sont chargées
    s.features?.forEach((f: any) => { if (f.kind !== "well" && (f.kind !== "lever" || artSpecial("lever"))) special.push({ style: f.kind as FloorStyle, rect: { x: f.rx, y: f.ry, w: f.rw, h: f.rh } }); });
    this.biome = isBiome(s.biome) ? s.biome : "crypt";
    if (s.phase !== "end") startAmbience(this.biome);   // fond sonore du lieu dès l'arrivée (aussi en cours de partie)
    const look = LOOKS[this.biome];
    const blocked = new Set<number>();
    s.pickups?.forEach((p: any) => blocked.add(Math.floor(p.y / TILE) * s.mapW + Math.floor(p.x / TILE)));
    // la carte est dessinée grilles levées (sol dessous) ; les grilles sont des images posées par-dessus
    const openGrid = new Grid(this.grid.w, this.grid.h, this.grid.tiles.map((t) => (t === GATE ? FLOOR : t)));
    // mêmes sols de salles clés dans la vue FPS (entrée, sanctuaire du cœur, salles spéciales)
    this.fpsSpecial = [...special.map((p) => ({ style: p.style as string, rect: p.rect })),
      ...(this.entrance ? [{ style: "entrance", rect: this.entrance }] : []),
      { style: "heart", rect: { x: Math.floor(s.heart.x / TILE) - 7, y: Math.floor(s.heart.y / TILE) - 7, w: 15, h: 15 } },
      ...(s.heart.rw > 0 ? [{ style: "heartWalls", rect: { x: s.heart.rx, y: s.heart.ry, w: s.heart.rw, h: s.heart.rh } }] : [])];
    const decor = makeMapTexture(this, openGrid, s.seed, this.entrance,
      { tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) }, special, this.biome, blocked);
    // lumières du lieu : torches qui vacillent, cristaux et lave qui pulsent doucement
    for (const l of decor.lights) {
      const gl = this.add.image(l.x, l.y, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(l.tint).setScale(l.scale).setAlpha(l.alpha);
      this.tweens.add(l.flicker
        ? { targets: gl, alpha: { from: l.alpha * 0.65, to: l.alpha }, scale: { from: l.scale * 0.94, to: l.scale * 1.1 }, duration: 140 + Math.random() * 160, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: Math.random() * 300 }
        : { targets: gl, alpha: { from: l.alpha * 0.6, to: l.alpha }, duration: 1300 + Math.random() * 1400, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: Math.random() * 1500 });
      (gl as any).fire = l.flicker;
      this.torchGlows.push(gl);
    }
    // torches PixelLab animées sur les faces de mur (dans la vue FPS : posées juste devant le mur, à mi-hauteur)
    for (const t of decor.torches) {
      const img = this.add.image(t.x, t.y, "torch_a0").setOrigin(0.5, 1).setDepth(1.5);
      (img as any).animT = Math.random() * 7;
      this.torchImgs.push(img);
      this.fpsExtras.push({ img, gx: t.x, gy: Math.floor(t.y / TILE) * TILE + TILE + 3, z: () => 0.3, size: 0.42 });
    }
    // décors debout PixelLab : de vraies images (on passe derrière), visibles aussi en FPS
    for (const pr of decor.props) {
      const img = this.add.image(pr.x, pr.y, pr.key).setOrigin(0.5, 1).setDepth(3);
      this.decoImgs.push(img);
      this.fpsExtras.push({ img, gx: pr.x, gy: pr.y - 4, size: img.displayHeight / TILE * 0.76, shadow: Math.max(5, img.displayWidth * 0.26) });   // en FPS, un peu plus petits que les monstres (lisibilité, 09/12)
    }
    // Braseros des arènes à levier (vision du 07/12) : l'arène est éclairée, on en voit le fond en arrivant par le goulet
    s.features?.forEach((f: any) => {
      if (f.kind !== "lever") return;
      // braseros le long des murs de l'arène (tous les ~5 cases) : la lumière atteint le fond de la salle
      const pts: [number, number][] = [];
      const x0 = f.rx + 1, x1 = f.rx + f.rw - 2, y0 = f.ry + 1, y1 = f.ry + f.rh - 2;
      for (let tx = x0; tx <= x1; tx += Math.max(3, Math.floor((x1 - x0) / 3))) pts.push([tx, y0], [tx, y1]);
      for (let ty = y0 + 4; ty < y1 - 2; ty += 4) pts.push([x0, ty], [x1, ty]);
      for (const [tx, ty] of pts) {
        const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
        const gl = this.add.image(x, y, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffa040).setScale(2.2).setAlpha(0.55);
        this.tweens.add({ targets: gl, alpha: { from: 0.38, to: 0.55 }, scale: { from: 2, to: 2.4 }, duration: 160 + Math.random() * 160, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
        this.torchGlows.push(gl);
      }
    });
    // eau et lave : reflets animés tuile par tuile, halo au-dessus de la lave
    this.terrainN = makeTerrainTextures(this, this.biome);
    for (const t of decor.terrain) {
      const img = this.add.image(t.x, t.y, `${t.lava ? "lava" : "water"}_f0`).setOrigin(0).setDepth(0.5);
      const glow = t.lava ? this.add.image(t.x + TILE / 2, t.y + TILE / 2, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(0xff5a1a).setScale(1.5) : undefined;
      if (t.dry) {
        // berge Wang : le reflet reste sur le liquide (en coordonnées du cadre de la texture)
        const fw = img.frame.width, k = fw / 4, d = t.dry;
        const l = d & 4 ? k : 0, r = d & 8 ? k : 0, u = d & 1 ? k * 1.3 : 0, b = d & 2 ? k : 0;
        img.setCrop(l, u, fw - l - r, img.frame.height - u - b);
        glow?.setScale(1.1);
      }
      this.terrainFx.push({ img, glow, lava: t.lava });
    }
    this.decorFx = decor.emitters;
    // fonds en parallaxe : l'abîme sous le donjon (deux plans) et la brume du premier plan
    makeParallaxTextures(this, this.biome, s.seed);
    const layer = (key: string, depth: number, f: number, zk: number, scale: number, vx: number, vy: number) => {
      const ts = this.add.tileSprite(0, 0, 64, 64, key).setScrollFactor(0).setDepth(depth);
      this.parallax.push({ ts, f, zk, scale, vx, vy });
      return ts;
    };
    layer("px_far", -3, 0.2, 0.35, 3, this.biome === "crypt" ? 0 : 2.5, 1);
    layer("px_mid", -2, 0.48, 0.6, 3, 0, 0);
    this.mistAlpha = look.mist; this.bgDimmed = false;
    layer("px_mist", 45, 1.3, 1, 5, 9, 3).setAlpha(look.mist).setTint(Phaser.Display.Color.HexStringToColor(look.far.speck).color).setBlendMode(Phaser.BlendModes.ADD);
    // poussières d'ambiance autour de la caméra (braises, spores, lucioles…)
    const cam0 = this.cameras.main, mo = look.motes;
    this.motes = this.add.particles(0, 0, "spark", {
      x: { onEmit: () => cam0.midPoint.x + (Math.random() - 0.5) * cam0.displayWidth * 1.15 },
      y: { onEmit: () => cam0.midPoint.y + (Math.random() - 0.5) * cam0.displayHeight * 1.15 },
      lifespan: { min: 2600, max: 5200 },
      speedX: { min: -9, max: 9 }, speedY: { min: mo.vy * 1.5, max: mo.vy * 0.5 },
      scale: { min: 0.25, max: 0.65 },
      alpha: { onUpdate: (_p: any, _k: string, t: number) => Math.sin(t * Math.PI) * (mo.glow ? 0.75 : 0.35) },
      tint: mo.tint, frequency: Math.round(4000 / mo.n), quantity: 1,
      blendMode: mo.glow ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL,
    }).setDepth(44);
    this.applyFx();
    const W = s.mapW * TILE, H = s.mapH * TILE;
    this.textures.get("map").setFilter(Phaser.Textures.FilterMode.NEAREST); // tuiles nettes au zoom
    this.mapImg = this.add.image(0, 0, "map").setOrigin(0).setDepth(0);
    this.heartGlow = this.add.image(s.heart.x, s.heart.y - HEART_LIFT - 4, "glow").setDepth(9).setBlendMode(Phaser.BlendModes.ADD).setTint(0xff3050).setScale(2.4);
    this.heartImg = this.add.image(s.heart.x, s.heart.y - HEART_LIFT, "heart").setDepth(10);
    this.heartLastHp = s.heart.hp;
    this.buildHeartRoom(s);
    this.lastTiles = s.tiles;
    if (!this.textures.exists("gate")) {
      // herse : barreaux de fer sur fond sombre
      const g = this.make.graphics({ x: 0, y: 0 }, false);
      g.fillStyle(0x0c0a10, 0.55).fillRect(0, 0, TILE, TILE);
      g.fillStyle(0x3a3a46, 1); for (let i = 0; i < 4; i++) g.fillRect(3 + i * 8, 0, 3, TILE);
      g.fillStyle(0x6a6a7a, 1); for (let i = 0; i < 4; i++) g.fillRect(3 + i * 8, 0, 1, TILE);
      g.fillStyle(0x2a2a34, 1).fillRect(0, 9, TILE, 3).fillRect(0, 22, TILE, 3);
      g.fillStyle(0xff3a5a, 0.9); for (let i = 0; i < 4; i++) g.fillTriangle(2 + i * 8, TILE, 7 + i * 8, TILE, 4.5 + i * 8, TILE - 5);
      g.generateTexture("gate", TILE, TILE); g.destroy();
    }
    this.leverDoors = leverDoorRuns(this.grid, s.features);
    const doorTiles = new Set(this.leverDoors.flatMap((d) => d.tiles));
    this.grid.tiles.forEach((t, i) => {
      if (t !== GATE || doorTiles.has(i)) return;
      const x = (i % this.grid!.w) * TILE, y = Math.floor(i / this.grid!.w) * TILE;
      this.gateImgs.set(i, this.add.image(x, y, "gate").setOrigin(0).setDepth(8));
    });
    this.doorG = this.add.graphics().setDepth(8);
    this.drawLeverDoors();
    this.buildLandmarks(s);
    // brouillard au quart de la résolution : 16 fois moins de pixels à repeindre à chaque image, et des bords doux
    this.fog = this.add.renderTexture(0, 0, Math.ceil(W / FOG_K), Math.ceil(H / FOG_K)).setOrigin(0).setScale(FOG_K).setDepth(50);

    const rim = this.add.graphics().setDepth(50);
    rim.fillStyle(0x040306, 0.96);
    rim.fillRect(-600, -600, W + 1200, 600); rim.fillRect(-600, H, W + 1200, 600);
    rim.fillRect(-600, 0, 600, H); rim.fillRect(W, 0, 600, H);
    this.fogRim = rim;

    const cam = this.cameras.main;
    cam.setBounds(-200, -200, W + 400, H + 400);
    this.pending = [];
    this.smoothX = this.smoothY = 0;
    const p = s.players.get(this.me);
    if (p) copyMotion(p, this.pred);

    if (this.role === "hero") {
      this.applyHeroZoom();
    } else {
      cam.stopFollow();
      cam.setZoom(Phaser.Math.Clamp(Math.min(this.scale.width / W, this.scale.height / H) * 1.6, 0.4, 1));
      cam.centerOn(s.heart.x * 0.5 + s.entranceX * 0.5, s.heart.y * 0.5 + s.entranceY * 0.5);
    }
    cam.fadeIn(600, 0, 0, 0);
  }

  heroZoom() { return Phaser.Math.Clamp(this.scale.height / 600, 1, 2.2); }

  /** Parallaxe, reflets de l'eau et de la lave, petits effets des décors, lumières des héros. */
  updateAmbience(dt: number) {
    // carte vaste : on ne dessine que les lueurs et les reflets proches de l'écran
    this.cullT -= dt;
    if (this.cullT <= 0) {
      this.cullT = 0.25;
      const wv = this.cameras.main.worldView, m = 160;
      const inView = (x: number, y: number) => x > wv.x - m && x < wv.right + m && y > wv.y - m && y < wv.bottom + m;
      for (const g of this.torchGlows) g.setVisible(inView(g.x, g.y) && !(this.darkK > 0.5 && (g as any).fire !== false));
      for (const t of this.terrainFx) { const v = inView(t.img.x, t.img.y); t.img.setVisible(v); t.glow?.setVisible(v); }
    }
    const cam = this.cameras.main, w = cam.width, h = cam.height, z = cam.zoom, now = this.time.now;
    // Parallaxe : chaque plan couvre l'écran ; plus il est loin, moins il suit la caméra et le zoom
    const cx = cam.scrollX + w / 2, cy = cam.scrollY + h / 2;
    // Vue du Maître : fonds en parallaxe, brume et poussières assombris, le niveau ressort
    const dimBg = this.role === "dm";
    if (dimBg !== this.bgDimmed && this.parallax.length) {
      this.bgDimmed = dimBg;
      this.parallax[0]?.ts.setTint(dimBg ? 0x3a3a46 : 0xffffff);
      this.parallax[1]?.ts.setTint(dimBg ? 0x40404c : 0xffffff);
      const mist = this.parallax[2]?.ts;
      if (mist) mist.setAlpha(dimBg ? mist.alpha * 0.35 : this.mistAlpha);
      this.motes?.setAlpha(dimBg ? 0.35 : 1);
    }
    for (const L of this.parallax) {
      const S = L.scale * Math.pow(z, L.zk);            // taille à l'écran d'un pixel de la texture
      L.ts.setPosition(w / 2, h / 2).setSize(w / z + 2, h / z + 2);
      L.ts.tileScaleX = L.ts.tileScaleY = S / z;
      L.ts.tilePositionX = cx * L.f / L.scale - w / 2 / S + now / 1000 * L.vx;
      L.ts.tilePositionY = cy * L.f / L.scale - h / 2 / S + now / 1000 * L.vy;
    }
    // Eau qui coule, lave qui bouillonne
    this.terrainT -= dt;
    if (this.terrainT <= 0) {
      this.terrainT = 0.15;
      this.terrainF = (this.terrainF + 1) % (this.terrainN * 2);
      for (const t of this.terrainFx) t.img.setTexture(`${t.lava ? "lava" : "water"}_f${(t.lava ? this.terrainF >> 1 : this.terrainF) % this.terrainN}`);
    }
    for (const t of this.terrainFx) t.glow?.setAlpha(0.42 + 0.14 * Math.sin(now / 420 + t.img.x * 0.05 + t.img.y * 0.03));
    // Décors vivants : gouttes des bouches d'égout, braises des fissures, spores
    this.decorT -= dt;
    if (this.decorT <= 0 && this.decorFx.length) {
      this.decorT = 0.07;
      const e = this.decorFx[Math.floor(Math.random() * this.decorFx.length)], wv = cam.worldView;
      if (e.x > wv.x - 20 && e.x < wv.right + 20 && e.y > wv.y - 20 && e.y < wv.bottom + 20 && this.heroCanSee(e.x, e.y)) {
        if (e.kind === "drip") {
          const d = this.add.image(e.x, e.y - 8, "spark").setTint(0x8fe080).setDepth(6).setScale(0.5, 0.9);
          this.tweens.add({ targets: d, y: e.y + 12, duration: 380, ease: "Quad.easeIn", onComplete: () => { d.destroy(); this.ring(e.x, e.y + 13, 5, 0x8fe080, 260); } });
        } else if (e.kind === "ember") this.ember(e.x, e.y, Math.random() < 0.5 ? 0xff8a30 : 0xffc060, 10);
        else this.ember(e.x, e.y - 4, this.biome === "cavern" ? 0x8fffc0 : 0x9fe080, 12);
      }
    }
    // Chaque héros porte une petite lumière à la couleur du lieu
    const seen = new Set<string>();
    for (const [id, v] of this.heroes) {
      const p = this.state.players.get(id);
      if (!p?.alive) continue;
      seen.add(id);
      let l = this.heroLights.get(id);
      if (!l) { l = this.add.image(v.rx, v.ry, "glow_w").setDepth(1.2).setBlendMode(Phaser.BlendModes.ADD).setTint(LOOKS[this.biome].heroLight).setScale(2.6).setAlpha(0.3); this.heroLights.set(id, l); }
      l.setPosition(v.rx, v.ry + 6).setVisible(v.c.visible);
    }
    for (const [id, l] of this.heroLights) if (!seen.has(id)) { l.destroy(); this.heroLights.delete(id); }
    // Fluidité : trois mesures de 2 s sous 22 images/s de suite, et on allège d'un cran
    // (à l'horloge réelle : le pas de temps du moteur est lissé et plafonné, il ne dit rien d'une machine à la peine)
    const pf = this.perf, clock = performance.now();
    if (!pf.t) pf.t = clock;
    pf.frames++;
    if (clock - pf.t >= 2000) {
      const fps = pf.frames * 1000 / (clock - pf.t);
      pf.t = clock; pf.frames = 0;
      const heavy = settings.glow || settings.toon || settings.aa;
      pf.strikes = fps < 22 && !document.hidden && settings.fxAuto && heavy ? pf.strikes + 1 : 0;
      if (pf.strikes >= 3 && settings.fxAuto && this.fxp && this.fxLimit > 0 && heavy) {
        pf.strikes = 0;
        this.fxLimit = settings.glow && this.fxLimit === 2 ? 1 : 0;
        this.applyFx();
        this.onFxReduced(this.fxLimit);
      }
    }
    // Aberration chromatique du coup reçu
    this.hitFx = Math.max(0, this.hitFx - dt * 3.2);
    if (this.fxp) this.fxp.toon.hit = this.reducedMotion ? 0 : this.hitFx * Math.min(1, settings.shake);
  }

  /** Coffre sous le curseur du Maître (pour la Mimique). */
  chestAt(x: number, y: number): { id: string; x: number; y: number } | null {
    let best: { id: string; x: number; y: number } | null = null, bd = 26;
    this.state.pickups.forEach((p: any, id: string) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (p.kind !== "potion" && p.kind !== "orb" && p.kind !== "item" && d < bd) { bd = d; best = { id, x: p.x, y: p.y }; }
    });
    return best;
  }

  /** L'ombre géante de la main du Maître, telle que la devinent les héros proches. */
  handShadow(m: any) {
    if (this.role === "dm") return;
    if (this.role === "hero") {
      const me = this.heroes.get(this.me);
      if (!me || Math.hypot(me.rx - m.x, me.ry - m.y) > HAND.seenRange) return;
    }
    const pose = m.g === "slap" ? "slap" : m.g === "cast" ? "cast" : m.g === "grab" ? "pinch" : "open";
    const sx = m.ox ?? m.x, sy = m.oy ?? m.y, RISE = 170;
    // au-dessus du brouillard : on la devine même dans le noir
    const shadow = this.add.ellipse(sx, sy + 8, 170, 64, 0x000000, 0.5).setDepth(54).setAlpha(0).setScale(0.4);
    const aura = this.add.image(sx, sy - RISE, `hand_${pose}`).setOrigin(0.32, 0.3).setDepth(56).setTintFill(0x9a6cff).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setScale(2.7);
    const hand = this.add.image(sx, sy - RISE, `hand_${pose}`).setOrigin(0.32, 0.3).setDepth(57).setTintFill(0x140b20).setAlpha(0).setScale(2.5);
    const parts = [hand, aura];
    // vue à la première personne : la main descend du plafond au-dessus de son ombre
    const extra: { img: Phaser.GameObjects.Image; gx: number; gy: number; z: () => number; size: number } =
      { img: hand, gx: sx, gy: sy, z: () => Math.max(0, (extra.gy - hand.y - 14) / TILE * 0.9), size: 1.3 };
    this.fpsExtras.push(extra);
    if (m.ox !== undefined) this.tweens.add({ targets: extra, gx: m.x, gy: m.y, duration: 380, delay: 380, ease: "Sine.easeInOut" });
    const land = () => {
      if (this.role === "hero") this.shake(140, m.g === "slap" ? 0.007 : 0.004);
      this.ring(hand.x, hand.y, 34, 0x9a6cff, 420);
      play(m.g === "slap" ? "slap" : m.g === "grab" ? "grab" : "drop", m, 0.55);
    };
    const leave = () => {
      this.tweens.add({ targets: parts, y: `-=${RISE}`, alpha: 0, scale: 2.6, duration: 460, ease: "Quad.easeIn", onComplete: () => parts.forEach((o) => o.destroy()) });
      this.tweens.add({ targets: shadow, alpha: 0, scale: 0.4, duration: 460, onComplete: () => shadow.destroy() });
    };
    this.tweens.add({ targets: shadow, alpha: 1, scale: 1, duration: 260, ease: "Quad.easeIn" });
    this.tweens.add({ targets: hand, y: sy - 14, alpha: 0.82, scale: 1.75, duration: 260, ease: "Quad.easeIn" });
    this.tweens.add({
      targets: aura, y: sy - 14, alpha: 0.3, scale: 1.9, duration: 260, ease: "Quad.easeIn",
      onComplete: () => {
        land();
        if (m.ox === undefined) { this.time.delayedCall(240, leave); return; }
        // elle emporte le piège jusqu'à son nouvel emplacement
        this.tweens.add({ targets: parts, x: m.x, y: m.y - 14, duration: 380, ease: "Sine.easeInOut", delay: 120 });
        this.tweens.add({ targets: shadow, x: m.x, y: m.y + 8, duration: 380, ease: "Sine.easeInOut", delay: 120, onComplete: () => { hand.setTexture("hand_open"); aura.setTexture("hand_open"); land(); this.time.delayedCall(200, leave); } });
      },
    });
  }

  /** Vue 3D du Maître : elle anime sa propre main (annonce puis impact). */
  onFist = (m: any, k: "punch" | "smack", hit: boolean) => { if (this.role === "dm") this.dm3d.gesture(m, k, hit); };
  /**
   * Poing du ciel et Claque, en 2D : le poing descend du plafond pendant l'annonce (les héros le voient tomber dans
   * leur vue à la première personne), la main de la Claque arrive du côté d'où part le revers puis balaie le sol.
   */
  fistFx(m: any, k: "punch" | "smack") {
    this.onFist(m, k, false);
    if (this.role === "dm" && this.dm3dOn()) return;   // la vue 3D dessine sa propre main
    const dur = (m.d ?? 0.6) * 1000, RISE = 220;
    const dx = m.dx ?? 1, dy = m.dy ?? 0;
    const sx = k === "punch" ? m.x : m.x - dx * 90, sy = k === "punch" ? m.y : m.y - dy * 90;
    const shadow = this.add.ellipse(sx, sy + 6, 150, 60, 0x000000, 0.5).setDepth(54).setAlpha(0).setScale(0.3);
    const hand = this.add.image(sx, sy - RISE, k === "punch" ? "hand_fist" : "hand_slap").setOrigin(0.5, 0.6).setDepth(57)
      .setAlpha(0).setScale(2.8).setFlipX(k === "smack" && dx < 0);
    if (this.role !== "dm") hand.setTintFill(0x140b20);
    const extra = { img: hand, gx: sx, gy: sy, z: () => Math.max(0, (extra.gy - hand.y - 14) / TILE * 0.9), size: 1.5 };
    this.fpsExtras.push(extra);
    this.tweens.add({ targets: shadow, alpha: 1, scale: 1, duration: dur, ease: "Quad.easeIn" });
    const out = () => {
      this.tweens.add({ targets: hand, y: `-=${RISE}`, alpha: 0, duration: 420, delay: 260, ease: "Quad.easeIn", onComplete: () => hand.destroy() });
      this.tweens.add({ targets: shadow, alpha: 0, duration: 420, delay: 260, onComplete: () => shadow.destroy() });
    };
    if (k === "punch") {
      // monte un peu (élan), puis s'abat d'un coup à la fin de l'annonce
      this.tweens.chain({ targets: hand, tweens: [
        { y: sy - RISE - 30, alpha: 0.9, scale: 2.4, duration: dur * 0.75, ease: "Sine.easeOut" },
        { y: sy - 10, scale: 1.9, duration: dur * 0.25, ease: "Cubic.easeIn" },
      ], onComplete: out });
    } else {
      this.tweens.chain({ targets: [hand, shadow], tweens: [
        { y: (t: any) => t === hand ? sy - 18 : sy + 6, alpha: 0.9, duration: dur * 0.7, ease: "Quad.easeIn" },
        { x: `+=${dx * 180}`, y: `+=${dy * 180}`, duration: Math.max(120, dur * 0.3) + 120, ease: "Cubic.easeIn" },
      ] });
      this.tweens.add({ targets: extra, gx: sx + dx * 180, gy: sy + dy * 180, delay: dur * 0.7, duration: Math.max(120, dur * 0.3) + 120, ease: "Cubic.easeIn", onComplete: out });
    }
  }

  /** Secousse de caméra : une secousse plus faible ne coupe jamais une plus forte en cours. */
  shake(dur: number, amp: number) {
    const now = this.time.now;
    amp *= settings.shake * (this.reducedMotion ? 0.3 : 1);
    if (amp <= 0 || (now < this.shakeEnd && amp < this.shakeAmp)) return;
    this.shakeEnd = now + dur; this.shakeAmp = amp;
    this.cameras.main.shake(dur, amp, true);
  }

  /** Éclair plein écran (désactivable dans les réglages). */
  flash(dur: number, r: number, g: number, b: number) {
    if (settings.flash && !this.reducedMotion) this.cameras.main.flash(dur, r, g, b);
  }

  /** « Coup de poing » de caméra côté héros : le zoom saute puis revient. */
  punch(k: number, dur = 200) {
    if (this.role !== "hero" || this.reducedMotion || settings.shake <= 0) return;
    k = 1 + (k - 1) * Math.min(1, settings.shake);
    const cam = this.cameras.main, base = this.heroZoom();
    this.zoomTween?.stop();
    cam.setZoom(base * k);
    this.zoomTween = this.tweens.add({ targets: cam, zoom: base, duration: dur, ease: "Quad.easeOut" });
  }

  applyHeroZoom() {
    if (this.role !== "hero") return;
    this.zoomTween?.stop();
    this.cameras.main.setZoom(this.heroZoom());
  }

  /**
   * Chambre du cœur (08/12, « à la Dungeon Keeper ») : piédestal sous le cœur, cercle de runes au sol,
   * flammes rouges sur les quatre piliers. Visible dans les deux vues (les images passent aussi en FPS).
   */
  /** Clé et son socle (vue du Maître) : l'image PixelLab si elle est chargée, sinon une clé dessinée. */
  ensureKeyTextures() {
    if (!this.textures.exists("key")) {
      const c = document.createElement("canvas"); c.width = 26; c.height = 26;
      const g = c.getContext("2d")!;
      g.translate(13, 13); g.rotate(-Math.PI / 4);
      g.fillStyle = "#1a1008"; g.fillRect(-2, -3, 16, 6); g.beginPath(); g.arc(-6, 0, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#e8b440"; g.fillRect(-1, -1.5, 14, 3); g.fillRect(9, 1, 2, 4); g.fillRect(12, 1, 2, 3);
      g.beginPath(); g.arc(-6, 0, 5.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#60f0ff"; g.beginPath(); g.arc(-6, 0, 2.5, 0, Math.PI * 2); g.fill();
      this.textures.addCanvas("key", c);
    }
    if (!this.textures.exists("key_stand")) {
      const c = document.createElement("canvas"); c.width = 26; c.height = 18;
      const g = c.getContext("2d")!;
      g.fillStyle = "#120a12"; g.beginPath(); g.ellipse(13, 12, 12, 5.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#5a4a6a"; g.beginPath(); g.ellipse(13, 11, 10.5, 4.5, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#8a7aa0"; g.beginPath(); g.ellipse(13, 9, 9, 3.5, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#60e8ff"; g.lineWidth = 1.5; g.beginPath(); g.ellipse(13, 9, 6, 2.2, 0, 0, Math.PI * 2); g.stroke();
      this.textures.addCanvas("key_stand", c);
    }
  }

  /** Portes des salles de levier, vue du Maître : fermées (battants, cadenas cyan) ou ouvertes (battants rabattus). */
  drawLeverDoors() {
    const g = this.doorG, grid = this.grid;
    if (!g || !grid) return;
    g.clear();
    for (const d of this.leverDoors) {
      const shut = doorShut(grid, d), along = d.ny !== 0;   // porte dans un mur horizontal
      const cx = d.cx * TILE, cy = d.cy * TILE, hw = d.w * TILE / 2, th = 9;
      // piédroits de pierre
      g.fillStyle(0x140c14, 1);
      if (along) { g.fillRect(cx - hw - 5, cy - 8, 8, 16); g.fillRect(cx + hw - 3, cy - 8, 8, 16); }
      else { g.fillRect(cx - 8, cy - hw - 5, 16, 8); g.fillRect(cx - 8, cy + hw - 3, 16, 8); }
      g.fillStyle(0x6a5a78, 1);
      if (along) { g.fillRect(cx - hw - 4, cy - 7, 6, 14); g.fillRect(cx + hw - 2, cy - 7, 6, 14); }
      else { g.fillRect(cx - 7, cy - hw - 4, 14, 6); g.fillRect(cx - 7, cy + hw - 2, 14, 6); }
      if (shut) {
        // battants de bois cerclés de fer, cadenas doré à serrure cyan
        const x0 = along ? cx - hw + 2 : cx - th / 2, y0 = along ? cy - th / 2 : cy - hw + 2;
        const w = along ? hw * 2 - 4 : th, h = along ? th : hw * 2 - 4;
        g.fillStyle(0x0c0608, 1).fillRect(x0 - 1, y0 - 1, w + 2, h + 2);
        g.fillStyle(0x7a3028, 1).fillRect(x0, y0, w, h);
        g.fillStyle(0x9a4a38, 1);
        if (along) for (let x = x0 + 2; x < x0 + w; x += 6) g.fillRect(x, y0 + 1, 1, h - 2);
        else for (let y = y0 + 2; y < y0 + h; y += 6) g.fillRect(x0 + 1, y, w - 2, 1);
        g.fillStyle(0x3a3848, 1);
        if (along) for (const f of [0.2, 0.8]) g.fillRect(x0 + w * f - 1.5, y0, 3, h);
        else for (const f of [0.2, 0.8]) g.fillRect(x0, y0 + h * f - 1.5, w, 3);
        g.fillStyle(0x0c0608, 1).fillRect(cx - 6, cy - 6, 12, 12);
        g.fillStyle(0xe8b440, 1).fillRect(cx - 5, cy - 5, 10, 10);
        g.fillStyle(0x60f0ff, 1).fillRect(cx - 1.5, cy - 3, 3, 6);
      } else {
        // battants rabattus vers l'intérieur de la salle, contre les piédroits
        g.lineStyle(4, 0x0c0608, 1);
        const ix = -d.nx, iy = -d.ny, L = hw - 2;
        const hinge = (s: number) => along ? [cx + s * (hw - 2), cy] : [cx, cy + s * (hw - 2)];
        for (const sgn of d.w >= 2 ? [-1, 1] : [-1]) {
          const [hx, hy] = hinge(sgn);
          g.lineStyle(5, 0x0c0608, 1).lineBetween(hx, hy, hx + ix * L, hy + iy * L);
          g.lineStyle(3, 0x7a3028, 1).lineBetween(hx, hy, hx + ix * L, hy + iy * L);
        }
      }
      // blason du levier au-dessus de la porte, côté couloir : losange magenta (vert une fois le levier actionné)
      const f = this.state?.features?.get(d.fid), done = (f?.v ?? 0) >= 2;
      const ex = cx + d.nx * 14, ey = cy + d.ny * 14;
      g.fillStyle(0x0c0608, 1).fillTriangle(ex - 7, ey, ex, ey - 8, ex + 7, ey).fillTriangle(ex - 7, ey, ex, ey + 8, ex + 7, ey);
      g.fillStyle(done ? 0x70f090 : 0xff50d8, 1).fillTriangle(ex - 5, ey, ex, ey - 6, ex + 5, ey).fillTriangle(ex - 5, ey, ex, ey + 6, ex + 5, ey);
    }
  }

  /**
   * Mobilier des salles clés (09/12), aussi en volumes dans la vue FPS :
   * obélisques et braseros rouges de la chambre du cœur, braseros autour de chaque levier, chandeliers de l'autel.
   */
  buildLandmarks(s: any) {
    if (!this.textures.exists("heart_obelisk")) {
      const c = document.createElement("canvas"); c.width = 18; c.height = 48;
      const g = c.getContext("2d")!;
      const R = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
      R(1, 40, 16, 8, "#120a12"); R(2, 41, 14, 6, "#4a3448");
      R(4, 10, 10, 32, "#120a12"); R(5, 10, 8, 31, "#4a3448"); R(5, 10, 2, 31, "#6a5070");
      for (const y of [16, 24, 32]) { R(7, y, 4, 4, "#ff3050"); R(8, y + 1, 2, 2, "#ffb0c0"); }
      R(5, 3, 8, 8, "#120a12"); R(6, 4, 6, 6, "#ff3050"); R(8, 1, 2, 3, "#ff3050");
      this.textures.addCanvas("heart_obelisk", c);
    }
    const grid = this.grid!;
    const floorAt = (tx: number, ty: number) => grid.isFloor(tx, ty);
    const place = (tx: number, ty: number, key: string, size: number, glow?: number, tint?: number) => {
      if (!this.textures.exists(key) || !floorAt(tx, ty)) return;
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE + 10;
      const img = this.add.image(x, y, key).setOrigin(0.5, 1).setDepth(3);
      if (tint) img.setTint(tint);
      this.decoImgs.push(img);
      this.fpsExtras.push({ img, gx: x, gy: y - 4, size, shadow: 10, glow });
      if (glow !== undefined) {
        const gl = this.add.image(x, y - 14, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(glow).setScale(1.8).setAlpha(0.6);
        this.tweens.add({ targets: gl, alpha: { from: 0.4, to: 0.65 }, scale: { from: 1.6, to: 2 }, duration: 170 + Math.random() * 150, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
        this.torchGlows.push(gl);
      }
    };
    // chambre du cœur : un obélisque à chaque coin, des braseros rouges de part et d'autre du cœur
    const h = s.heart;
    if (h && h.rw > 0) {
      for (const [tx, ty] of [[h.rx + 2, h.ry + 2], [h.rx + h.rw - 3, h.ry + 2], [h.rx + 2, h.ry + h.rh - 3], [h.rx + h.rw - 3, h.ry + h.rh - 3]])
        place(tx, ty, "heart_obelisk", 1.25, 0xff3050);
      const hc = { tx: Math.floor(h.x / TILE), ty: Math.floor(h.y / TILE) };
      for (const [dx, dy] of [[-5, -2], [5, -2], [-5, 2], [5, 2]]) place(hc.tx + dx, hc.ty + dy, "deco-brasero", 0.9, 0xff4060);
      // allée du cœur (09/12) : la salle du pont, juste avant la nef ; des braseros rouges marquent l'entrée de chaque pont
      let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      for (let ty = h.ry - 3; ty <= h.ry + h.rh + 3; ty++) for (let tx = Math.max(1, h.rx - 32); tx < h.rx - 1; tx++)
        if (grid.tileAt(tx, ty) === CHASM) { x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty); }
      if (x1 >= 0) for (const ty of [y0, y1]) for (const tx of [x0 - 1, x1 + 1]) place(tx, ty, "deco-brasero", 0.9, 0xff4060);
    }
    s.features?.forEach((f: any) => {
      const ft = { tx: Math.floor(f.x / TILE), ty: Math.floor(f.y / TILE) };
      // levier au centre de sa salle, entre quatre braseros
      if (f.kind === "lever") for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) place(ft.tx + dx, ft.ty + dy, "deco-brasero", 0.9, 0xffa040);
      // autel de l'épreuve : chandeliers de part et d'autre
      if (f.kind === "altar") for (const [dx, dy] of [[-2, 0], [2, 0], [-2, 2], [2, 2]]) place(ft.tx + dx, ft.ty + dy, "deco-candelabre", 1.0, 0xffc070);
    });
  }

  buildHeartRoom(s: any) {
    if (!this.textures.exists("pedestal")) {
      const c = document.createElement("canvas"); c.width = 72; c.height = 52;
      const g = c.getContext("2d")!;
      const R = (x: number, y: number, w: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
      // marche basse
      R(2, 34, 68, 16, "#140c14"); R(4, 34, 64, 14, "#2c1c2c"); R(4, 30, 64, 6, "#4e3348"); R(4, 30, 64, 1, "#7a5470");
      R(4, 46, 64, 2, "#0a060a"); for (let x = 10; x < 66; x += 12) R(x, 37, 1, 10, "#1a101a");
      R(4, 36, 64, 1, "#b8864a");
      // fût
      R(14, 16, 44, 20, "#120a12"); R(16, 16, 40, 18, "#38223a"); R(16, 12, 40, 6, "#64405c"); R(16, 12, 40, 1, "#9a6a88");
      R(16, 22, 40, 2, "#8a1830"); R(16, 23, 40, 1, "#ff5070");
      for (const x of [22, 34, 46]) { R(x, 26, 4, 6, "#1c101c"); R(x + 1, 27, 2, 4, "#b02040"); }
      // coupe où repose le cœur
      R(22, 6, 28, 8, "#140c14"); R(24, 6, 24, 6, "#7a5470"); R(24, 6, 24, 1, "#c89ab8"); R(26, 10, 20, 2, "#3a2238");
      this.textures.addCanvas("pedestal", c);
    }
    const hx = s.heart.x, hy = s.heart.y, ct = { tx: Math.floor(hx / TILE), ty: Math.floor(hy / TILE) };
    // cercle de runes
    const g = this.add.graphics().setDepth(1.2);
    // chambre du cœur (09/12) : sol voilé de pourpre, tapis cramoisi à liseré d'or tout le long de la nef
    const H = s.heart;
    if (H.rw > 0) {
      g.fillStyle(0x50081c, 0.28).fillRect(H.rx * TILE, H.ry * TILE, H.rw * TILE, H.rh * TILE);
      g.lineStyle(3, 0x8a1030, 0.6).strokeRect(H.rx * TILE + 3, H.ry * TILE + 3, H.rw * TILE - 6, H.rh * TILE - 6);
      const cw = 1.4 * TILE;
      g.fillStyle(0x6a0c22, 0.7).fillRect(H.rx * TILE, hy - cw / 2, H.rw * TILE, cw);
      g.fillStyle(0xc89038, 0.8).fillRect(H.rx * TILE, hy - cw / 2, H.rw * TILE, 2).fillRect(H.rx * TILE, hy + cw / 2 - 2, H.rw * TILE, 2);
    }
    g.fillStyle(0x3a0812, 0.35).fillCircle(hx, hy, 3.3 * TILE);
    g.lineStyle(4, 0x5a0c1c, 0.95).strokeCircle(hx, hy, 3.3 * TILE);
    g.lineStyle(2, 0xff5070, 0.75).strokeCircle(hx, hy, 3.3 * TILE);
    g.lineStyle(1.5, 0xff5070, 0.5).strokeCircle(hx, hy, 2.7 * TILE);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, x = hx + Math.cos(a) * 3 * TILE, y = hy + Math.sin(a) * 3 * TILE;
      g.fillStyle(0xff6080, 0.85).fillTriangle(x - 5, y, x, y - 7, x + 5, y).fillTriangle(x - 5, y, x, y + 7, x + 5, y);
    }
    this.heartRoomG = g;
    // piédestal (aussi dans la vue FPS, le cœur flotte juste au-dessus)
    const ped = this.add.image(hx, hy + 16, "pedestal").setOrigin(0.5, 1).setDepth(9.5);
    this.decoImgs.push(ped);
    this.fpsExtras.push({ img: ped, gx: hx, gy: hy + 1, size: 0.55, shadow: 30 });
    // flammes rouges sur les piliers de la chambre
    for (const [dx, dy] of [[-4, -3], [4, -3], [-4, 3], [4, 3], ...HEART_ROOM.pillars]) {
      const tx = ct.tx + dx, ty = ct.ty + dy;
      if (this.grid!.tileAt(tx, ty) !== WALL || !this.grid!.isFloor(tx, ty + 1)) continue;
      const x = tx * TILE + TILE / 2, y = ty * TILE + 22;
      const gl = this.add.image(x, y - 10, "glow_w").setDepth(1).setBlendMode(Phaser.BlendModes.ADD).setTint(0xff3050).setScale(2.2).setAlpha(0.8);
      this.tweens.add({ targets: gl, alpha: { from: 0.55, to: 0.85 }, scale: { from: 2, to: 2.4 }, duration: 180 + Math.random() * 160, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      this.torchGlows.push(gl);
      if (this.textures.exists("torch_a0")) {
        const img = this.add.image(x, y, "torch_a0").setOrigin(0.5, 1).setDepth(1.5).setTint(0xff7090);
        (img as any).animT = Math.random() * 7;
        this.torchImgs.push(img);
        this.fpsExtras.push({ img, gx: x, gy: ty * TILE + TILE + 3, z: () => 0.3, size: 0.42 });
      }
    }
  }

  /** keepLock : reconstruction pour un nouveau niveau, la vue FPS garde la souris capturée. */
  clearWorld(keepLock = false) {
    this.heartRoomG?.destroy(); this.heartRoomG = undefined;
    this.fps.deactivate(keepLock);
    this.mapImg?.destroy(); this.mapImg = undefined;
    this.fog?.destroy(); this.fog = undefined;
    this.lightVeil?.destroy(); this.lightVeil = undefined; this.lightField = undefined; this.lightKey = "";
    this.fogRim?.destroy(); this.fogRim = undefined;
    this.heartImg?.destroy(); this.heartImg = undefined;
    this.heartGlow?.destroy(); this.heartGlow = undefined;
    this.exitG?.destroy(); this.exitG = undefined; this.exitGlow?.destroy(); this.exitGlow = undefined;
    this.exitLabel?.destroy(); this.exitLabel = undefined; this.exitDist = null;
    this.gateImgs.forEach((g) => g.destroy()); this.gateImgs.clear(); this.lastTiles = "";
    this.doorG?.destroy(); this.doorG = undefined; this.leverDoors = [];
    this.annexViews.forEach((v) => { v.img.destroy(); v.glow.destroy(); v.g.destroy(); v.label?.destroy(); }); this.annexViews.clear();
    this.herseG?.destroy(); this.herseG = undefined;
    this.shapeG?.destroy(); this.shapeG = undefined;
    this.nemLabels.forEach((t) => t.destroy()); this.nemLabels.clear();
    this.torchGlows.forEach((g) => g.destroy()); this.torchGlows = [];
    this.torchImgs.forEach((g) => g.destroy()); this.torchImgs = [];
    this.decoImgs.forEach((g) => g.destroy()); this.decoImgs = [];
    this.parallax.forEach((l) => l.ts.destroy()); this.parallax = [];
    this.terrainFx.forEach((t) => { t.img.destroy(); t.glow?.destroy(); }); this.terrainFx = [];
    this.decorFx = [];
    this.motes?.destroy(); this.motes = undefined;
    for (const l of this.heroLights.values()) l.destroy();
    this.heroLights.clear();
    this.mimicIds.clear();
    this.heartRing?.clear();
    this.overlay?.clear();
    this.ghost?.destroy(); this.ghost = undefined;
    this.hover = null;
    for (const v of this.heroes.values()) v.c.destroy();
    for (const v of this.monsters.values()) { v.img.destroy(); v.bar.destroy(); v.tele.destroy(); }
    for (const v of this.props.values()) { v.img.destroy(); v.shadow.destroy(); }
    this.props.clear();
    for (const l of this.champLabels.values()) l.destroy();
    this.champLabels.clear();
    for (const m of [this.traps, this.projs, this.pickups, this.zones]) for (const v of m.values()) v.destroy();
    for (const f of this.feats.values()) { f.img.destroy(); f.glow.destroy(); f.g.destroy(); f.label?.destroy(); f.deco.forEach((d) => d.destroy()); }
    this.heroes.clear(); this.monsters.clear(); this.traps.clear(); this.projs.clear(); this.pickups.clear(); this.zones.clear(); this.feats.clear();
    this.grid = null;
    this.mapKey = "";
    this.cameras.main.stopFollow();
  }

  // ── Boucle principale ────────────────────────────────────────
  update(_time: number, deltaMs: number) {
    const s = this.state;
    if (!s?.players || !s.heart) return;
    const dt = Math.min(deltaMs, 100) / 1000;
    const meP = s.players.get(this.me);
    const newRole = meP?.role ?? "none";
    if (newRole !== this.role) { this.role = newRole; this.setTool(null); }

    const key = s.tiles ? `${s.seed}:${s.tiles.length}:${s.features?.size ?? 0}` : "";
    if (key !== this.mapKey) {
      if (key) { this.buildWorld(); this.mapKey = key; }
      else this.clearWorld();
    }
    if (!this.grid) return;
    if (s.tiles && s.tiles !== this.lastTiles) {
      // les grilles se sont levées : nouvelle grille de collision, les herses remontent
      this.lastTiles = s.tiles;
      this.grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
      for (const [i, img] of [...this.gateImgs]) {
        if (this.grid.tiles[i] === GATE) continue;
        this.gateImgs.delete(i);
        this.tweens.add({ targets: img, y: img.y - TILE, alpha: 0, duration: 900, ease: "Quad.easeIn", onComplete: () => img.destroy() });
      }
      this.drawShape();
      this.drawLeverDoors();
      const doorTiles = new Set(this.leverDoors.flatMap((d) => d.tiles));
      // herse abaissée ou grilles retombées : les barreaux tombent du plafond
      this.grid.tiles.forEach((t, i) => {
        if (t !== GATE || this.gateImgs.has(i) || doorTiles.has(i)) return;
        const x = (i % this.grid!.w) * TILE, y = Math.floor(i / this.grid!.w) * TILE;
        const img = this.add.image(x, y - TILE, "gate").setOrigin(0).setDepth(8).setAlpha(0.3);
        this.gateImgs.set(i, img);
        this.tweens.add({ targets: img, y, alpha: 1, duration: 260, ease: "Bounce.easeOut" });
      });
    }

    const poss = this.role === "dm" && !!s.possessed;
    if (poss !== this.possessed) {
      this.possessed = poss;
      const cam = this.cameras.main;
      this.zoomTween?.stop();
      if (poss) {
        // plongée vers le boss : le zoom dépasse sa cible puis se pose
        this.savedZoom = cam.zoom; this.setTool(null);
        // toujours plus près que la vue du Maître, même s'il avait déjà zoomé
        const z = Phaser.Math.Clamp(Math.max(this.scale.height / 560, cam.zoom * 1.2), 1.1, 2.2);
        if (this.reducedMotion) cam.setZoom(z);
        else {
          this.zoomTween = this.tweens.chain({ targets: cam, tweens: [
            { zoom: z * 1.25, duration: 560, ease: "Cubic.easeIn" },
            { zoom: z, duration: 460, ease: "Back.easeOut" },
          ] });
          this.flash(320, 150, 50, 220);
        }
      } else if (this.reducedMotion) cam.setZoom(this.savedZoom);
      else this.zoomTween = this.tweens.add({ targets: cam, zoom: this.savedZoom, duration: 560, ease: "Cubic.easeOut" });
      this.onPossess(poss);
    }
    if (this.role === "hero" && meP) { this.updateLocalHero(dt, meP); this.stepSounds(meP); }
    else if (!this.possessed) this.updateFreeCamera(dt);
    if (this.role === "dm") this.trackSwipe(dt);

    const wv = this.cameras.main.worldView;
    if (this.fps.active) setListener(this.pred.x, this.pred.y, this.fps.yaw);
    else setListener(wv.centerX, wv.centerY);
    const lantern = !!meP?.relics?.includes?.("lantern");
    const targetK = (lantern ? RELIC.lanternVision : 1) * (s.dark > 0 ? (lantern ? RELIC.lanternDark : SPELLS.dark.vision) : 1);
    this.visionK += (targetK - this.visionK) * lerpK(dt, 3);
    this.heroCanSeeR = GAME.heroVision * this.visionK * 0.92;
    this.updateSounds(dt);

    this.syncHeroes(dt);
    this.syncMonsters(dt);
    this.syncSimple(dt);
    this.syncProps(dt);
    this.syncFeatures(dt);
    this.syncTerritory(dt);
    this.drawExit();
    this.updateHeart(dt);
    // flammes des torches (7 images, ~9 par seconde, chacune décalée)
    const snuffed = this.darkK > 0.5;
    for (const t of this.torchImgs) {
      const k = objAnimKey(this, "torch", this.time.now / 110 + (t as any).animT, [0, 1, 2, 3, 4, 5, 6]);
      if (k && t.texture.key !== k) t.setTexture(k);
      // Ténèbres : la flamme est soufflée (torche éteinte, sombre), elle reprend à la fin du sort
      const tt = t as any;
      if (tt.snuffed !== snuffed) {
        if (tt.baseTint === undefined) tt.baseTint = t.tintTopLeft;
        tt.snuffed = snuffed;
        if (snuffed) t.setTint(0x2c2638); else if (tt.baseTint !== 0xffffff) t.setTint(tt.baseTint); else t.clearTint();
      }
    }
    this.updateAmbience(dt);
    this.updateLighting(dt);
    this.updateFog();
    this.drawOverlay();
    this.drawPings();
    if (this.possessed) this.updatePossess(dt);
    this.fpsExtras = this.fpsExtras.filter((e) => e.img.active);
    this.fps.frame(dt);
    this.dm3d.frame(dt);
  }

  /** Sons d'ambiance : battements du cœur à proximité, tic-tac des dernières secondes. */
  updateSounds(dt: number) {
    const s = this.state;
    if (s.phase !== "run") { this.beatT = 0; stopMusic(); return; }
    // musique : s'intensifie au réveil du boss, puis quand il enrage
    let lvl = s.timer < 45 ? 1 : 0;
    s.monsters.forEach((m: any) => { if (isBoss(m.kind)) lvl = Math.max(lvl, m.hp < m.maxHp * 0.5 ? 2 : 1); });
    startMusic(lvl); setMusicLevel(lvl);
    const wv = this.cameras.main.worldView;
    const d = Math.hypot(s.heart.x - wv.centerX, s.heart.y - wv.centerY);
    this.beatT -= dt;
    if (this.beatT <= 0) {
      const urgent = s.timer < 30 || s.heart.hp < s.heart.maxHp * 0.3;
      this.beatT = urgent ? 0.6 : 1.1;
      const v = Math.max(0, 1 - d / 650);
      if (v > 0.05) play("heartbeat", undefined, v);
    }
    const sec = Math.ceil(s.timer);
    if (sec !== this.lastSec) {
      if (sec <= 10 && sec > 0) play("tick", undefined, 1.4);
      this.lastSec = sec;
    }
  }

  /** Bruits de pas du héros local : un pas tous les ~60 px parcourus (pas pendant une esquive). */
  private stepAcc = 0; private stepX = NaN; private stepY = 0;
  stepSounds(p: any) {
    const d = Math.hypot(this.pred.x - this.stepX, this.pred.y - this.stepY);
    this.stepX = this.pred.x; this.stepY = this.pred.y;
    if (!p.alive || !(d < 30) || this.pred.dashT > 0) { if (!(d < 30)) this.stepAcc = 0; return; }
    if (d < 0.2) { this.stepAcc = Math.min(this.stepAcc, 40); return; }
    this.stepAcc += d;
    if (this.stepAcc >= 60) { this.stepAcc = 0; footstep(this.biome, this.fps.active ? 1 : 0.7); }
  }

  canMove(p: any) {
    return this.state.phase === "run" && p.alive;
  }

  updateLocalHero(dt: number, meP: any) {
    // 1) Réconciliation avec le dernier état serveur
    if (this.dirty) {
      this.dirty = false;
      const ox = this.pred.x, oy = this.pred.y;
      copyMotion(meP, this.pred);
      this.pending = this.pending.filter((i) => i.s > meP.lastSeq);
      if (this.canMove(meP)) { const o = this.moveOpts(); for (const inp of this.pending) stepHero(this.pred, inp, this.grid!, undefined, o); }
      const ex = ox - this.pred.x, ey = oy - this.pred.y;
      this.predPrevX -= ex; this.predPrevY -= ey;   // l'interpolation suit la correction (le lissage s'en charge)
      if (Math.hypot(ex, ey) < 48) { this.smoothX += ex; this.smoothY += ey; }
      else { this.smoothX = 0; this.smoothY = 0; }
    }

    // 2) Échantillonnage des entrées à pas fixe + prédiction
    const k = this.keys;
    let mx = (k.d.isDown || k.right.isDown ? 1 : 0) - (k.a.isDown || k.q.isDown || k.left.isDown ? 1 : 0);
    let my = (k.s.isDown || k.down.isDown ? 1 : 0) - (k.w.isDown || k.z.isDown || k.up.isDown ? 1 : 0);
    const ptr = this.input.activePointer;
    const wp = ptr.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const view = this.heroes.get(this.me);
    const hx = view ? view.rx : this.pred.x, hy = view ? view.ry : this.pred.y;
    let aim = Math.atan2(wp.y - hy, wp.x - hx);
    let held = ptr.leftButtonDown();
    if (this.fps.active) ({ mx, my, aim, held } = this.fps.input(dt));
    this.localMove.x = mx; this.localMove.y = my;
    if (held || this.wantAtk || this.wantSkill) this.localAimHold = 0.35;
    // Archère (retour de test du 08/12) : un clic tire tout de suite ; maintenir bande l'arc ; relâcher lâche le tir chargé
    const ranger = meP.cls === "ranger";
    let press = false;
    if (ranger) {
      press = held && !this.prevHeld;
      if (held && this.canMove(meP)) this.chargeT += dt;
      else {
        if (this.chargeT >= CHARGE.min) this.chargeOut = Math.min(1, this.chargeT / CHARGE.full);
        this.chargeT = 0;
      }
      this.fps.charge = this.chargeT >= CHARGE.min ? Math.min(1, this.chargeT / CHARGE.full) : 0;
    } else { this.chargeT = 0; this.fps.charge = 0; }
    this.prevHeld = held;

    this.acc = Math.min(this.acc + dt, 0.25);
    while (this.acc >= INPUT_DT) {
      this.acc -= INPUT_DT;
      this.localAtkCd -= INPUT_DT;
      this.localComboT -= INPUT_DT;
      // mémoire des touches (INPUT_BUFFER s) : la demande est répétée à chaque pas jusqu'à ce qu'elle passe ;
      // le serveur ignore les répétitions grâce aux temps de recharge
      if (this.wantDash) this.bufDash = INPUT_BUFFER;
      if (this.wantSkill) this.bufSkill = INPUT_BUFFER;
      if (ranger ? (press || this.wantAtk) : this.wantAtk) this.bufAtk = INPUT_BUFFER;
      const attack = ((!ranger && held) || this.bufAtk > 0) ? 1 : 0;
      press = false;
      const inp: HeroInput = { s: ++this.seq, mx, my, d: this.bufDash > 0 ? 1 : 0, a: attack, k: this.bufSkill > 0 ? 1 : 0, q: this.wantTome ? 1 : 0, r: aim };
      if (this.arena) { inp.j = k.space.isDown ? 1 : 0; inp.cr = k.c.isDown || k.ctrl.isDown ? 1 : 0; }
      this.bufDash -= INPUT_DT; this.bufAtk -= INPUT_DT; this.bufSkill -= INPUT_DT;
      this.localKickCd = Math.max(0, this.localKickCd - INPUT_DT);
      if (this.wantKick && this.localKickCd <= 0 && this.canMove(meP) && this.pred.frozen <= 0 && !(meP.held > 0)) {
        // coup de pied : le geste part tout de suite, le serveur juge ce qu'il touche
        inp.b = 1;
        this.localKickCd = KICK.cd * (this.state.players.get(this.me)?.relics?.includes?.("colossus") ? RELIC.colossusCd : 1);
        this.fps.onKick();
        if (!this.fps.active) this.kickArc(this.me, aim);
        play("swing", undefined, 0.7);
      }
      this.wantKick = false;
      if (this.chargeOut > 0) {
        inp.c = this.chargeOut; this.chargeOut = 0;
        this.localAtkCd = atkCdFor(meP.cls, meP.perks);
        this.playSwing(this.me, aim, false);
        this.fps.onSwing(true, meP.cls);
        play("arrow", undefined, 1.2); play("whirl", undefined, 0.5);
      }
      this.wantTome = false;
      this.wantDash = false;
      this.wantAtk = false;
      this.wantSkill = false;
      this.predPrevX = this.pred.x; this.predPrevY = this.pred.y;
      if (this.canMove(meP)) {
        const ice = this.pred.frozen > 0, dashing = this.pred.dashT > 0;
        stepHero(this.pred, inp, this.grid!, undefined, this.moveOpts());
        if (!dashing && this.pred.dashT > 0) this.bufDash = 0;   // l'esquive est partie
        if (attack && this.localAtkCd <= 0 && !ice) { this.localSwing(aim, meP); this.bufAtk = 0; }
      }
      this.pending.push(inp);
      this.room!.send("in", inp);
    }
    const decay = Math.exp(-dt * 14);
    this.smoothX *= decay; this.smoothY *= decay;
  }

  /** Animation d'attaque jouée immédiatement (sans attendre le serveur). */
  localSwing(aim: number, meP: any) {
    const cls: string = meP.cls;
    this.localAtkCd = atkCdFor(cls, meP.perks);
    let fin = false;
    if (cls === "warrior") {
      this.localCombo = this.localComboT > 0 ? this.localCombo + 1 : 1;
      this.localComboT = HERO.comboWindow;
      fin = this.localCombo >= 3;
      if (fin) { this.localCombo = 0; this.localComboT = 0; }
    }
    this.playSwing(this.me, aim, fin);
    const atk = classOf(cls).attack;
    // mêlée : coups alternés (droite → gauche, puis revers gauche → droite), le coup final tombe d'en haut
    const side = atk !== "melee" ? -1 : fin ? 0 : (this.swingAlt = -this.swingAlt);
    this.fps.onSwing(fin, cls, side);
    if (atk === "melee" && this.fps.active) {
      // la lame siffle en traversant l'écran (stéréo dans le sens du geste), sous le froissement d'origine
      playPan(fin ? "bladeHeavy" : "blade", 1, side * 0.45, fin ? 70 : 25);
      play(fin ? "heavySwing" : "swing", undefined, 0.22);
    } else play(atk === "arrow" ? "arrow" : atk === "fire" ? "fire" : fin ? "heavySwing" : "swing");
  }
  /** Sens du prochain coup de mêlée (+1 / -1), alterné à chaque coup. */
  swingAlt = 1;

  updateFreeCamera(dt: number) {
    const k = this.keys, cam = this.cameras.main;
    const sp = 700 * dt / cam.zoom;
    if (k.d.isDown || k.right.isDown) cam.scrollX += sp;
    if (k.a.isDown || k.q.isDown || k.left.isDown) cam.scrollX -= sp;
    if (k.s.isDown || k.down.isDown) cam.scrollY += sp;
    if (k.w.isDown || k.z.isDown || k.up.isDown) cam.scrollY -= sp;
  }

  /** Vrai si un point est visible par l'équipe des héros (pour le joueur héros). */
  heroCanSee(x: number, y: number) {
    if (this.role !== "hero") return true;
    let ok = false;
    this.state.players.forEach((p: any, id: string) => {
      if (ok || !isTeam(p)) return;
      if (!p.alive && id !== this.me) return;
      const v = this.heroes.get(id);
      const hx = v ? v.rx : p.x, hy = v ? v.ry : p.y;
      if (Math.hypot(hx - x, hy - y) < this.heroCanSeeR) ok = true;
    });
    return ok;
  }

  // ── Héros ────────────────────────────────────────────────────
  syncHeroes(dt: number) {
    const s = this.state;
    const seen = new Set<string>();
    s.players.forEach((p: any, id: string) => {
      if (!isTeam(p)) return;
      const ally = p.role === "ally";
      seen.add(id);
      let v = this.heroes.get(id);
      if (!v) {
        const key = `hero_${p.cls}_${p.color % 4}`;
        const body = this.add.image(0, -2, key);
        const sword = this.add.image(0, 0, `w_${p.cls}`).setOrigin(p.cls === "ranger" ? 0.1 : 0.05, 0.5);
        const aura = this.add.graphics();
        const label = this.add.text(0, -31, p.name, { fontFamily: PIXEL_FONT, fontSize: "12px", color: "#fff", stroke: "#000", strokeThickness: 3, resolution: 2 }).setOrigin(0.5);
        if (ally) aura.fillStyle(0x70e090, 0.18).fillEllipse(0, 12, 30, 10).lineStyle(1.5, 0x80f0a0, 0.6).strokeEllipse(0, 12, 30, 10);
        const bar = this.add.graphics();
        const ring = this.add.graphics();
        const rc = ally ? 0x80f0a0 : HERO_COLORS[p.color % HERO_COLORS.length];
        ring.fillStyle(rc, 0.22).fillEllipse(0, 13, 34, 12).lineStyle(2.5, 0x000000, 0.7).strokeEllipse(0, 13, 37, 14).lineStyle(2, rc, 1).strokeEllipse(0, 13, 34, 12);
        const c = this.add.container(p.x, p.y, [ring, aura, sword, body, bar, label]).setDepth(20);
        v = { c, body, sword, aura, ring, auraR: 0, cls: p.cls, label, bar, rx: p.x, ry: p.y, swingT: 0, swingDir: 1, swingAim: 0, finisher: false, lastHp: p.hp, flashUntil: 0, key, px: p.x, py: p.y, walkT: 0, front: false, hurtT: 0, ghostT: 0, stepT: 0, dashing: false,
          dir: "down", faceX: 1, aimHold: 0, mvx: 0, mvy: 0, wAng: Math.PI / 2, turnT: 0, spawnT: 0, wasAlive: p.alive };
        this.heroes.set(id, v);
        if (id === this.me) this.cameras.main.startFollow(c, true, 0.18, 0.18);
      }
      // position : prédite pour soi, interpolée pour les autres
      if (id === this.me && this.role === "hero") {
        // entre deux pas fixes de 1/60 s : position interpolée (comme le « Fix your timestep » des moteurs)
        const al = Math.min(1, this.acc / INPUT_DT);
        const jump = Math.abs(this.pred.x - this.predPrevX) + Math.abs(this.pred.y - this.predPrevY) > 48;
        const ix = jump ? this.pred.x : this.predPrevX + (this.pred.x - this.predPrevX) * al;
        const iy = jump ? this.pred.y : this.predPrevY + (this.pred.y - this.predPrevY) * al;
        v.rx = ix + this.smoothX; v.ry = iy + this.smoothY;
      } else {
        const k = lerpK(dt, 18);
        if (Math.hypot(p.x - v.rx, p.y - v.ry) > 160) { v.rx = p.x; v.ry = p.y; }
        v.rx += (p.x - v.rx) * k; v.ry += (p.y - v.ry) * k;
      }
      v.c.setPosition(v.rx, v.ry - (p.held > 0 ? 14 : 0));   // tenu par la Main du Maître : soulevé

      // visée (souris pour soi, angle envoyé par le serveur pour les autres)
      let aim = p.aim;
      const local = id === this.me && this.role === "hero";
      if (local && this.fps.active) aim = this.fps.yaw;
      else if (local) {
        const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
        aim = Math.atan2(wp.y - v.ry, wp.x - v.rx);
      }
      // ── Orientation : le héros regarde là où il marche ; il ne se tourne vers
      //    la visée que pendant qu'il frappe (et un court instant après).
      const sp = dt > 0 ? Math.hypot(v.rx - v.px, v.ry - v.py) / dt : 0;
      let mx = 0, my = 0;
      if (local) {
        this.localAimHold = Math.max(0, this.localAimHold - dt);
        v.aimHold = Math.max(v.aimHold - dt, this.localAimHold);
        if (this.canMove(p)) { mx = this.localMove.x; my = this.localMove.y; }
      } else {
        v.aimHold = Math.max(0, v.aimHold - dt);
        if (dt > 0 && sp > 25) { mx = (v.rx - v.px) / dt; my = (v.ry - v.py) / dt; }
      }
      // direction de marche lissée (évite le scintillement entre deux paquets réseau)
      const kM = lerpK(dt, local ? 40 : 14);
      v.mvx += (mx - v.mvx) * kM; v.mvy += (my - v.mvy) * kM;
      let fx = 0, fy = 0;
      if (v.aimHold > 0 || v.swingT > 0) { fx = Math.cos(aim); fy = Math.sin(aim); }
      else if (Math.hypot(mx, my) > 0.01) { fx = v.mvx; fy = v.mvy; }
      // immobile : un héros regarde là où il vise (un joueur en vue à la première personne tourne la tête)
      else if (!local && p.alive) { fx = Math.cos(aim); fy = Math.sin(aim); }
      if ((fx || fy) && p.alive) {
        const ax = Math.abs(fx), ay = Math.abs(fy);
        let dir = v.dir, faceX = v.faceX;
        // hystérésis : en diagonale, on garde l'orientation actuelle si elle convient
        if (ay > ax * 1.25) dir = fy < 0 ? "up" : "down";
        else if (ax > ay * 1.25) dir = "side";
        else if (v.dir === "side" ? false : (v.dir === "up") !== (fy < 0)) dir = fy < 0 ? "up" : "down";
        if (ax > 0.05 * Math.hypot(fx, fy)) faceX = fx < 0 ? -1 : 1;
        if (dir !== v.dir || (dir === "side" && faceX !== v.faceX)) v.turnT = 1;
        v.dir = dir; v.faceX = faceX;
      }
      // angle « de garde » de l'orientation actuelle
      const faceAng = v.dir === "up" ? -Math.PI / 2 : v.dir === "down" ? Math.PI / 2 : v.faceX < 0 ? Math.PI : 0;
      const armed = v.aimHold > 0 || v.swingT > 0;
      const melee = classOf(v.cls).attack === "melee";
      // l'arme pivote vers sa cible (visée en combat, direction du regard sinon)
      const target = armed ? aim : faceAng;
      v.wAng += Phaser.Math.Angle.Wrap(target - v.wAng) * lerpK(dt, armed ? 40 : 16);
      v.wAng = Phaser.Math.Angle.Wrap(v.wAng);
      const wAng = v.wAng;
      let recoil = 0;
      if (v.swingT > 0.13 && !(v.atkT && v.atkT > 0.2)) v.atkT = HERO_ATK_T;
      v.atkT = Math.max(0, (v.atkT ?? 0) - dt);
      v.kickT = Math.max(0, (v.kickT ?? 0) - dt);
      if (v.swingT > 0) v.swingT -= dt;
      if (melee) {
        if (v.swingT > 0) {
          // coup : arc rapide, avec un léger ralenti en fin de geste
          const t = Phaser.Math.Easing.Cubic.Out(1 - v.swingT / 0.14);
          const span = v.finisher ? Math.PI * 1.6 : 2.0;
          v.sword.rotation = v.swingAim + v.swingDir * (-span / 2 + span * t);
        } else {
          // garde : lame inclinée vers le sol côté regard, qui se balance un peu en marchant
          const sway = sp > 25 ? Math.sin(v.walkT * 9 * Math.PI / 2) * 0.12 : Math.sin(this.time.now / 600) * 0.04;
          const tilt = v.dir === "side" ? 0.9 * v.faceX : Math.cos(wAng) >= 0 ? 0.9 : -0.9;
          v.sword.rotation = wAng + (armed ? 0.9 : tilt) + sway;
        }
      } else {
        // armes à distance : pointées vers la cible, léger recul au tir
        v.sword.rotation = wAng + (v.cls === "mage" ? 0.35 * (Math.cos(wAng) < 0 ? -1 : 1) : 0);
        recoil = v.swingT > 0 ? 5 * (v.swingT / 0.14) : 0;
      }
      // l'arc et le bâton se retournent à gauche plutôt que d'être tenus à l'envers
      v.sword.setFlipY(!melee && Math.cos(wAng) < 0);
      // fente vers l'avant pendant un coup d'arme de mêlée
      const lungeK = melee && v.swingT > 0 ? Math.sin((1 - v.swingT / 0.14) * Math.PI) * (v.finisher ? 5 : 3) : 0;
      const lx = Math.cos(v.swingAim) * lungeK, ly = Math.sin(v.swingAim) * lungeK;
      // marche : petit rebond à chaque pas ; repos : respiration lente
      const walking = sp > 25 && p.alive;
      if (walking) v.walkT += dt * Phaser.Math.Clamp(sp / 185, 0.7, 1.6); else v.walkT = 0;
      const bob = walking ? -Math.abs(Math.sin(v.walkT * 9 * Math.PI / 2)) * 1.6 : (Math.sin(this.time.now / 520 + v.rx * 0.01) > 0.55 ? -0.5 : 0);
      const handX = v.dir === "side" ? v.faceX * 2 : v.dir === "up" ? 0 : 0;
      v.sword.setPosition(Math.cos(wAng) * (4 - recoil) + lx + handX, Math.sin(wAng) * (4 - recoil) + 2 + ly + bob * 0.6);
      v.body.setPosition(lx, -2 + ly + bob);
      // coup encaissé : le corps s'écrase un instant ; demi-tour : petit pincement horizontal
      v.hurtT = Math.max(0, v.hurtT - dt * 6);
      v.turnT = Math.max(0, v.turnT - dt * 9);
      // réapparition après un K.O. : le héros « pop » en grandissant
      if (p.alive && !v.wasAlive) { v.spawnT = 1; if (id === this.me || this.heroCanSee(v.rx, v.ry)) this.ring(v.rx, v.ry + 10, 22, 0xfff0b0, 420); }
      v.wasAlive = p.alive;
      v.spawnT = Math.max(0, v.spawnT - dt * 4);
      const pop = Math.sin(v.spawnT * Math.PI) * 0.25;
      const stepSq = walking ? Math.abs(Math.sin(v.walkT * 9 * Math.PI / 2)) * 0.04 : 0;
      v.body.setScale((1 + 0.2 * v.hurtT - 0.22 * v.turnT * v.turnT + pop - stepSq) , 1 - 0.16 * v.hurtT + pop * 0.6 + stepSq);
      // K.O. : le héros tombe sur le côté, puis se relève ; en courant de profil, il se penche un peu
      const dashingNow = local ? this.pred.dashT > 0 : p.dashT > 0;
      const lean = !p.alive ? 0 : dashingNow ? v.faceX * (v.dir === "side" ? 14 : 0) : walking && v.dir === "side" ? v.faceX * 4 : 0;
      const fallTo = p.alive ? lean : v.faceX < 0 ? -90 : 90;
      v.body.setAngle(v.body.angle + (fallTo - v.body.angle) * lerpK(dt, p.alive ? 12 : 7));
      // sprite : orientation + image de marche
      v.body.setFlipX(v.dir === "side" && v.faceX < 0);
      v.px = v.rx; v.py = v.ry;
      const fr = walking ? WALK[Math.floor(v.walkT * 9) % 4] % HERO_FRAMES : 0;
      v.body.setTexture(heroTexKey(v.key, v.dir, fr));
      // vue du Maître : pixel art « Nuit de Velours » (le héros tient déjà son arme : l'arme dessinée n'apparaît qu'en frappant)
      const heroAtk = v.atkT ? 1 - v.atkT / HERO_ATK_T : -1;
      const heroArt = this.role === "dm" ? artTexKey(this, p.cls, v.wAng - Math.PI / 2, walking ? v.walkT : -1, heroAtk, seedOf(id)) : null;
      if (!p.alive) v.deadAt ??= this.time.now; else v.deadAt = undefined;
      const heroDeath = heroArt && !p.alive ? artExtraKey(this, p.cls, "death", v.wAng - Math.PI / 2, Math.min(0.999, (this.time.now - v.deadAt!) / 600))
        : heroArt && v.kickT ? artExtraKey(this, p.cls, "kick", v.wAng - Math.PI / 2, 1 - v.kickT / KICK_ANIM_T) : null;
      if (heroArt) {
        const h0 = v.body.height, ka = heroDeath ? heroDeath.k : heroAtk >= 0 ? artAttackK(p.cls) : 1;
        v.body.setTexture(heroDeath ? heroDeath.name : heroArt).setFlipX(heroDeath?.flip ?? false).setOrigin(0.5, 1 - 0.5 / ka);
        if (heroDeath) v.body.setAngle(0);
        const k = (h0 * ART_DM_K * ka) / v.body.height;
        v.body.setScale(v.body.scaleX * k, v.body.scaleY * k);
      }
      // l'arme passe derrière le corps quand le héros tourne le dos, devant quand elle pointe vers le bas
      const front = v.dir !== "up" && Math.sin(v.sword.rotation) > -0.35;
      if (front !== v.front) { v.front = front; if (front) v.c.moveAbove(v.sword, v.body); else v.c.moveBelow(v.sword, v.body); }
      // aura du prêtre (rayon agrandi par l'amélioration Sanctuaire)
      if (p.cls === "priest") {
        const R = auraRadius(p.perks);
        if (R !== v.auraR) {
          v.auraR = R;
          v.aura.clear();
          v.aura.fillStyle(0xffe08a, 0.06).fillCircle(0, 0, R);
          v.aura.lineStyle(1, 0xffe08a, 0.25).strokeCircle(0, 0, R);
        }
      }
      v.aura.setVisible(p.alive);
      v.ring.setVisible(p.alive);

      // états visuels
      const dashing = id === this.me && this.role === "hero" ? this.pred.dashT > 0 : p.dashT > 0;
      v.body.setAlpha(dashing ? 0.45 : 1);
      const seenH = id === this.me || this.heroCanSee(v.rx, v.ry);
      if (dashing && !v.dashing && seenH) {
        // départ d'esquive : nuage de poussière + souffle
        this.burst(v.rx, v.ry + 12, 0x9a8a7a, 7, 90);
        play("dash", { x: v.rx, y: v.ry }, id === this.me ? 0.8 : 0.4);
        if (id === this.me) { playPan("dashAir", 0.9); this.fps.onDash(); }
      }
      v.dashing = dashing;
      if (dashing && seenH) {
        // images rémanentes à la couleur du héros
        v.ghostT -= dt;
        if (v.ghostT <= 0) {
          v.ghostT = 0.03;
          const gh = this.add.image(v.rx + v.body.x, v.ry + v.body.y, v.body.texture.key).setFlipX(v.body.flipX)
            .setTintFill(ally ? 0x80f0a0 : HERO_COLORS[p.color % 4]).setAlpha(0.5).setDepth(19);
          this.tweens.add({ targets: gh, alpha: 0, scaleX: 0.85, scaleY: 0.85, duration: 240, onComplete: () => gh.destroy() });
        }
      } else if (sp > 70 && p.alive && seenH) {
        // petits nuages de poussière sous les pas
        v.stepT -= dt;
        if (v.stepT <= 0) {
          v.stepT = 0.26;
          const terr = this.grid!.terrainAt(v.rx, v.ry + 10);
          if (terr === WATER) this.ring(v.rx, v.ry + 12, 9, Phaser.Display.Color.HexStringToColor(LOOKS[this.biome].water[3]).color, 380);
          else if (terr === LAVA) this.ember(v.rx, v.ry + 10, 0xff8a30, 14);
          else {
            const d = this.add.image(v.rx - Math.sign(v.rx - v.px || 1) * 2, v.ry + 13, "spark").setTint(0x9a8a7a).setAlpha(0.45).setDepth(6).setScale(0.7);
            this.tweens.add({ targets: d, y: d.y - 5, alpha: 0, scale: 1.3, duration: 320, onComplete: () => d.destroy() });
          }
        }
      }
      if (!p.alive) {
        v.body.setTint(0x555555); v.sword.setVisible(false); v.c.setAlpha(0.5);
        v.label.setText(ally ? `${p.name} — tombé` : `${p.name} — K.O. ${Math.ceil(p.respawn)}s`);
      } else {
        v.sword.setVisible(!heroArt || v.swingT > 0); v.c.setAlpha(p.invuln > 0 && Math.floor(this.time.now / 70) % 2 ? 0.55 : 1);
        if (p.hp < v.lastHp) v.flashUntil = this.time.now + 80;
        const cursed = p.cursed > 0;
        if (this.time.now < v.flashUntil) v.body.setTintFill(0xffffff);
        else if (p.frozen > 0) v.body.setTint(0x9fdcff);
        else if (cursed) v.body.setTint(Math.floor(this.time.now / 160) % 2 ? 0xc080ff : 0xe0c0ff);
        else if (ally) v.body.setTint(0xb8e8c0);
        else v.body.clearTint();
        v.label.setText(ally ? `${p.name} (allié)` : `${p.name}  Niv.${p.level}${cursed ? "  ☠ maudit" : ""}`);
        v.label.setColor(cursed ? "#e0b0ff" : ally ? "#a8f0b8" : "#ffffff");
      }
      v.lastHp = p.hp;
      v.bar.clear();
      if (p.alive && p.frozen > 0) {
        // bloc de glace autour du héros figé, qui fond (se vide) jusqu'au dégel
        const k = Math.min(1, p.frozen / SPELLS.freeze.dur);
        v.bar.fillStyle(0xbfe8ff, 0.28).fillRoundedRect(-14, -20, 28, 34, 5);
        v.bar.lineStyle(2, 0xe8f8ff, 0.9).strokeRoundedRect(-14, -20, 28, 34, 5);
        v.bar.lineStyle(2, 0xffffff, 0.7).lineBetween(-9, -15, -4, -8);
        v.bar.fillStyle(0x9fdcff, 0.9).fillRect(-14, 17, 28 * k, 3);
      }
      if (p.alive && p.cursed > 0) {
        const a = this.time.now / 300;
        v.bar.lineStyle(2, 0xb060ff, 0.8);
        for (let i = 0; i < 3; i++) { v.bar.beginPath(); v.bar.arc(0, 0, 19, a + i * 2.09, a + i * 2.09 + 1.2); v.bar.strokePath(); }
      }
      if (p.alive) {
        v.bar.fillStyle(0x000000, 0.7).fillRect(-15, -22, 30, 4);
        v.bar.fillStyle(ally ? 0x7fe0a0 : 0x5fd35f, 1).fillRect(-15, -22, 30 * Math.max(0, p.hp / p.maxHp), 4);
        // Égide prête : petit bouclier doré qui tourne autour du héros
        if (p.relics?.includes?.("aegis") && p.ward <= 0) {
          const a = this.time.now / 500;
          v.bar.lineStyle(2, 0xffe08a, 0.7);
          v.bar.beginPath(); v.bar.arc(0, 0, 17, a, a + 1.0); v.bar.strokePath();
          v.bar.beginPath(); v.bar.arc(0, 0, 17, a + Math.PI, a + Math.PI + 1.0); v.bar.strokePath();
        }
      }
    });
    for (const [id, v] of this.heroes) if (!seen.has(id)) { v.c.destroy(); this.heroes.delete(id); }
  }

  playSwing(id: string, aim: number, fin: boolean) {
    const v = this.heroes.get(id);
    if (!v) return;
    v.swingT = 0.14;
    v.swingAim = aim;
    v.aimHold = Math.max(v.aimHold, 0.35);   // se tourne vers sa cible le temps de l'attaque
    v.swingDir = -v.swingDir;
    v.finisher = fin;
    const cls = classOf(v.cls);
    if (cls.attack !== "melee") return;   // le projectile suffit comme retour visuel
    const p = this.state.players.get(id);
    const col = fin ? 0xffa040 : v.cls === "priest" ? 0xffe08a : p?.role === "ally" ? 0x80f0a0 : HERO_COLORS[(p?.color ?? 0) % 4];
    const g = this.add.graphics().setDepth(21).setPosition(v.rx, v.ry);
    const reach = meleeReach(v.cls, p?.perks);
    const r = reach.range + (fin ? 8 : 0), arc = reach.halfArc;
    g.fillStyle(col, fin ? 0.5 : 0.32);
    g.slice(0, 0, r, aim - arc, aim + arc, false).fillPath();
    g.lineStyle(3, 0xffffff, 0.8);
    g.beginPath(); g.arc(0, 0, r, aim - arc, aim + arc); g.strokePath();
    this.tweens.add({ targets: g, alpha: 0, duration: fin ? 220 : 140, onComplete: () => g.destroy() });
    if (fin && id === this.me) this.shake(90, 0.004);
  }

  /** Coup de pied vu de dessus : un court cône de poussière devant le héros. */
  kickArc(id: string, aim: number) {
    const v = this.heroes.get(id);
    if (!v) return;
    v.aimHold = Math.max(v.aimHold, 0.35);
    v.swingAim = aim;
    v.kickT = KICK_ANIM_T; v.atkT = 0;
    const g = this.add.graphics().setDepth(21).setPosition(v.rx, v.ry);
    const r = KICK.reach + HERO.radius + 6, arc = KICK.halfArc * 0.8;
    g.fillStyle(0xe8d8b0, 0.32).slice(0, 0, r, aim - arc, aim + arc, false).fillPath();
    g.lineStyle(3, 0xfff4d8, 0.85); g.beginPath(); g.arc(0, 0, r, aim - arc, aim + arc); g.strokePath();
    this.tweens.add({ targets: g, alpha: 0, scale: 1.15, duration: 200, onComplete: () => g.destroy() });
    this.sparks(v.rx + Math.cos(aim) * 18, v.ry + Math.sin(aim) * 18 + 6, Math.cos(aim), Math.sin(aim), 0xc8b898, 6, 140);
  }

  /** La Main du Maître descend : son ombre grandit au sol pendant d s (les héros peuvent s'écarter). */
  handDescend(x: number, y: number, d: number) {
    const R = GIANT_HAND.land.radius;
    this.groundWarning(x, y, R, 0x9a6cff, d, "fill", "La Main du Maître descend : écartez-vous !");
    const RISE = 260;
    const shadow = this.add.ellipse(x, y + 8, 150, 56, 0x000000, 0.55).setDepth(54).setScale(0.3).setAlpha(0);
    const hand = this.add.image(x, y - RISE, "hand_open").setOrigin(0.4, 0.55).setDepth(57).setScale(2.6).setAlpha(0).setAngle(180);
    this.tweens.add({ targets: shadow, alpha: 1, scale: 1, duration: d * 1000, ease: "Quad.easeIn" });
    this.tweens.add({ targets: hand, y: y - 20, alpha: 1, scale: 1.1, duration: d * 1000, ease: "Quad.easeIn", onComplete: () => { hand.destroy(); shadow.destroy(); } });
    const extra = { img: hand, gx: x, gy: y, z: () => Math.max(0, (y - 20 - hand.y) / TILE * 0.6), size: 1.6 };
    this.fpsExtras.push(extra);
    play("rumble", { x, y }, 0.8);
    if (this.role === "dm") {
      const cam = this.cameras.main;
      this.tweens.add({ targets: cam, scrollX: x - cam.width / 2, scrollY: y - cam.height / 2, duration: 400, ease: "Sine.easeInOut" });
    }
  }

  // ── Monstres ─────────────────────────────────────────────────
  /** Durée totale de l'incantation en cours (selon l'attaque choisie par un boss). */
  windupOf(m: any, def: any): number {
    if (isChamp(m.kind)) return m.atk === BATK.QUAKE ? CHAMP.quake.windup : m.atk === BATK.CHARGE ? CHAMP.charge.windup : m.atk === BATK.RAISE ? 1.0 : def.windup;
    if (m.kind === "boss") return m.atk === BATK.NOVA ? BOSS.nova.windup : m.atk === BATK.CHARGE ? BOSS.charge.windup : def.windup;
    if (m.kind === "lich") return m.atk === BATK.BLINK ? LICH.blink.windup : def.windup;
    if (m.kind === "spider") return m.atk === BATK.LEAP ? SPIDER.leap.windup : m.atk === BATK.WEB ? SPIDER.web.windup : def.windup;
    return def.windup;
  }

  /** Main du Maître : elle plane au-dessus du sol, change de geste (gifle, saisie, poing serré) et montre sa vie. */
  syncHand(m: any, v: MonView, dt: number, id: string) {
    const k = lerpK(dt, 16);
    v.rx += (m.x - v.rx) * k; v.ry += (m.y - v.ry) * k;
    const wind = m.st === MST.WINDUP, H = GIANT_HAND;
    const pose = m.sub ? "fist" : wind && m.atk === 1 ? "slap" : m.st === MST.RECOVER ? "slap" : wind ? "open" : "open";
    v.img.setTexture(`hand_${pose}`);
    const cx = Math.cos(m.dir);
    if (cx > 0.2) v.face = 1; else if (cx < -0.2) v.face = -1;
    v.img.setFlipX(v.face > 0);   // les doigts pointent vers la gauche dans l'image
    const bob = Math.sin(this.time.now / 260) * 3;
    const lift = wind && m.atk === 1 ? 10 * (1 - Math.max(0, m.stT) / H.slap.windup) : 0;
    if (m.hp < v.lastHp) { v.flashUntil = this.time.now + 70; v.squash = 1; }
    v.squash = Math.max(0, v.squash - dt * 7);
    v.lastHp = m.hp;
    const grow = Math.min(1, (this.time.now - v.born) / 260);
    const sc = 0.62 * grow * (1 + 0.15 * v.squash);
    v.img.setOrigin(0.5, 0.62).setScale(sc).setPosition(v.rx, v.ry - (m.sub ? 46 : 22) - lift + bob).setDepth(40);   // poing serré : le héros pend dessous
    if (this.time.now < v.flashUntil) v.img.setTintFill(0xffffff);
    else if (m.frozen > 0) v.img.setTint(0x8fd0ff);
    else v.img.clearTint();
    const visible = this.heroCanSee(v.rx, v.ry);
    v.img.setVisible(visible); v.bar.setVisible(visible); v.tele.setVisible(visible);
    // ombre au sol et télégraphes (gifle : arc rouge ; saisie : cercle violet)
    const g = v.tele;
    g.clear();
    g.fillStyle(0x000000, 0.4).fillEllipse(v.rx, v.ry + 6, 50 - lift, 18 - lift * 0.3);
    if (wind) {
      const prog = Phaser.Math.Clamp(1 - Math.max(0, m.stT) / (m.atk === 1 ? H.slap.windup : H.grab.windup), 0, 1);
      if (m.atk === 1) {
        const R = H.slap.reach + HERO.radius;
        g.fillStyle(0xff3040, 0.14 + 0.25 * prog).slice(v.rx, v.ry, R, m.dir - H.slap.halfArc, m.dir + H.slap.halfArc, false).fillPath();
        g.lineStyle(2, 0xff5060, 0.8).beginPath(); g.arc(v.rx, v.ry, R, m.dir - H.slap.halfArc, m.dir + H.slap.halfArc); g.strokePath();
      } else {
        g.lineStyle(2, 0xb070ff, 0.9).strokeCircle(v.rx, v.ry, (H.grab.reach + HERO.radius) * (1.3 - 0.3 * prog));
        g.fillStyle(0xb070ff, 0.12 + 0.2 * prog).fillCircle(v.rx, v.ry, H.grab.reach + HERO.radius);
      }
    }
    // vie et nom, toujours affichés (c'est un duel)
    const w = 64, by = v.ry - 70;
    v.bar.clear();
    v.bar.fillStyle(0x000000, 0.75).fillRect(v.rx - w / 2 - 1, by - 1, w + 2, 6);
    v.bar.fillStyle(0xb070ff, 1).fillRect(v.rx - w / 2, by, w * Math.max(0, m.hp / m.maxHp), 4);
    let lb = this.champLabels.get(id);
    if (!lb) {
      lb = this.add.text(0, 0, MONSTERS.hand.name, { fontFamily: PIXEL_FONT, fontSize: "13px", fontStyle: "bold", color: "#d8b8ff", stroke: "#000", strokeThickness: 4, resolution: 2 }).setOrigin(0.5, 1).setDepth(41);
      this.champLabels.set(id, lb);
    }
    lb.setPosition(v.rx, by - 2).setVisible(visible);
    v.bar.setDepth(41);
    if (visible && Math.random() < dt * 8) this.ember(v.rx + (Math.random() - 0.5) * 40, v.ry - 20, 0x9a6cff, 30);
  }

  /** Repaire : immobile, il palpite, grossit avec le rang du Maître et crache des volutes de sa couleur. */
  syncLair(m: any, v: MonView, dt: number) {
    const tier = lairTier(this.state.dmLevel);
    const pulse = Math.sin(this.time.now / 260 + v.born);
    v.rx = m.x; v.ry = m.y;
    const blink = Math.floor(this.time.now / 700 + v.born) % 5 === 0;
    v.img.setTexture(`lair_${m.sub}${blink ? "_1" : ""}`).setPosition(m.x, m.y - 6).setDepth(12);
    if (m.hp < v.lastHp) { v.flashUntil = this.time.now + 70; v.squash = 1; }
    v.squash = Math.max(0, v.squash - dt * 7);
    v.lastHp = m.hp;
    const grow = Math.min(1, (this.time.now - v.born) / 500);
    const sc = (1 + 0.12 * tier) * grow;
    v.img.setScale(sc * (1 + 0.012 * pulse + 0.1 * v.squash), sc * (1 - 0.012 * pulse - 0.08 * v.squash));
    if (this.time.now < v.flashUntil) v.img.setTintFill(0xffffff);
    else if (m.burn > 0) v.img.setTint(0xffc090);
    else v.img.clearTint();
    const visible = this.heroCanSee(m.x, m.y);
    v.img.setVisible(visible); v.bar.setVisible(visible); v.tele.setVisible(visible);
    const glow = LAIR_TINT[m.sub] ?? 0xffffff;
    // barre de vie toujours affichée (c'est une cible) + pastilles de rang
    const w = 44, by = m.y - 34 - 4 * tier;
    v.bar.clear();
    v.bar.fillStyle(0x000000, 0.75).fillRect(m.x - w / 2 - 1, by - 1, w + 2, 5);
    v.bar.fillStyle(0xd04040, 1).fillRect(m.x - w / 2, by, w * Math.max(0, m.hp / m.maxHp), 3);
    for (let i = 0; i <= tier; i++) v.bar.fillStyle(glow, 0.95).fillRect(m.x - (tier + 1) * 4 + i * 8 + 1, by - 6, 5, 3);
    // halo au sol, plus large à chaque rang
    v.tele.clear();
    v.tele.fillStyle(glow, 0.1 + 0.04 * pulse).fillEllipse(m.x, m.y + 6, 70 + 16 * tier, 26 + 6 * tier);
    if (visible && Math.random() < dt * (3 + 3 * tier)) this.ember(m.x + (Math.random() - 0.5) * 20, m.y - 4, glow, 22 + 6 * tier);
  }

  syncMonsters(dt: number) {
    const s = this.state;
    const seen = new Set<string>();
    s.monsters.forEach((m: any, id: string) => {
      seen.add(id);
      const def = MONSTERS[m.kind as MonsterKind];
      let v = this.monsters.get(id);
      if (!v) {
        v = {
          img: this.add.image(m.x, m.y, m.kind === "lair" ? `lair_${m.sub || "grunt"}` : m.kind === "hand" ? "hand_open" : `mon_${m.kind}`).setDepth(15),
          bar: this.add.graphics().setDepth(16),
          tele: this.add.graphics().setDepth(5),
          rx: m.x, ry: m.y, lastHp: m.hp, flashUntil: 0, squash: 0, born: this.time.now, walkT: 0, face: 1,
          kind: m.kind, lastSt: m.st, lunge: 0, lungeDir: 0,
        };
        this.monsters.set(id, v);
      }
      if (m.kind === "lair") { this.syncLair(m, v, dt); return; }
      if (m.kind === "hand") { this.syncHand(m, v, dt, id); return; }
      const boss = isBoss(m.kind);
      // micro-pause à l'impact (« hit-stop ») : les monstres se figent un instant
      const k = this.time.now < this.hitStopUntil ? 0 : lerpK(dt, m.st === MST.LEAP ? 30 : 16);
      const ox = v.rx, oy = v.ry;
      v.rx += (m.x - v.rx) * k; v.ry += (m.y - v.ry) * k;
      // orientation (avec hystérésis pour éviter le clignotement) + pas de marche
      const cx = Math.cos(m.dir);
      if (cx > 0.15) v.face = 1; else if (cx < -0.15) v.face = -1;
      v.img.setFlipX(v.face < 0 && m.kind !== "spider" && m.kind !== "spiderling");
      const msp = dt > 0 ? Math.hypot(v.rx - ox, v.ry - oy) / dt : 0;
      const gait = m.kind === "spider" || m.kind === "spiderling" ? 2 : m.kind === "boss" ? 0.7 : 1;
      if (msp > 20 || m.kind === "lich") v.walkT += dt * gait * (m.kind === "lich" ? 0.35 : 1); else v.walkT = 0;
      const mf = Math.floor(v.walkT * 7) % MON_FRAMES;
      v.img.setTexture(mf ? `mon_${m.kind}_${mf}` : `mon_${m.kind}`);
      // vue du Maître : pixel art « Nuit de Velours » en 8 orientations, à la hauteur de l'ancien dessin
      let artK = 1;
      // geste d'attaque : armé pendant l'incantation (60 %), frappe juste après (40 %)
      {
        const w = this.windupOf(m, def), pr = m.st === MST.WINDUP ? Phaser.Math.Clamp(1 - Math.max(0, m.stT) / w, 0, 1) : -1;
        v.atkP = pr >= 0 ? pr * 0.6 : v.lunge > 0 ? 0.6 + (1 - v.lunge) * 0.4 : -1;
      }
      v.dir = m.dir;
      if (v.hpSeen !== undefined && m.hp < v.hpSeen) v.hurtAt = this.time.now;
      v.hpSeen = m.hp;
      const hurtP = v.hurtAt !== undefined && (v.atkP ?? -1) < 0 ? (this.time.now - v.hurtAt) / 320 : 2;
      // renversé par un coup de pied : chute, à terre, puis relevé (pixel art)
      const downFull = m.kind === "brute" ? KICK.downBrute : m.kind === "scout" ? KICK.downScout : KICK.down;
      const artDownK = this.role === "dm" && m.down > 0 && !isChamp(m.kind) && !isBoss(m.kind) && m.kind !== "hand" ? artExtraKey(this, m.kind, "down", m.dir - Math.PI / 2, downFull, m.down) : null;
      const artHurtK = artDownK ?? (this.role === "dm" && !isChamp(m.kind) && hurtP < 1 ? artExtraKey(this, m.kind, "hurt", m.dir - Math.PI / 2, hurtP) : null);
      const artKey = artHurtK ? artHurtK.name : this.role === "dm" && !isChamp(m.kind) ? artTexKey(this, m.kind, m.dir - Math.PI / 2, msp > 20 ? v.walkT : -1, v.atkP ?? -1, seedOf(id)) : null;
      if (artKey) {
        const h0 = v.img.height, ka = artHurtK ? artHurtK.k : (v.atkP ?? -1) >= 0 ? artAttackK(m.kind) : 1;
        v.img.setTexture(artKey).setFlipX(artDownK?.flip ?? false).setOrigin(0.5, 1 - 0.5 / ka);
        artK = (h0 * ART_DM_K * ka) / v.img.height;
      }

      // ── Animation d'attaque : recul pendant l'incantation, bond en avant à la frappe ──
      const wind = this.windupOf(m, def);
      const prog = m.st === MST.WINDUP ? Phaser.Math.Clamp(1 - Math.max(0, m.stT) / wind, 0, 1) : 0;
      if (v.lastSt === MST.WINDUP && m.st !== MST.WINDUP && m.st !== MST.MOVE) { v.lunge = 1; v.lungeDir = m.dir; }
      v.lastSt = m.st;
      v.lunge = Math.max(0, v.lunge - dt * 5);
      const back = (boss ? 5 : 3) * prog, shake = prog > 0.6 ? (Math.random() - 0.5) * 2.5 * prog : 0;
      const lg = Math.sin(v.lunge * Math.PI) * (boss ? 10 : 7);
      let dx = -Math.cos(m.dir) * back + Math.cos(v.lungeDir) * lg + shake;
      let dy = -Math.sin(m.dir) * back + Math.sin(v.lungeDir) * lg;
      if (m.kind === "lich") dy += -5 + Math.sin(this.time.now / 320) * 2.5;   // lévite
      else if (!m.kind.startsWith("spider")) {
        // petit rebond à chaque pas, respiration au repos (déphasée d'un monstre à l'autre)
        if (msp > 20) dy -= Math.abs(Math.sin(v.walkT * 7 * Math.PI)) * (boss ? 2.5 : 1.8);
        else if (Math.sin(this.time.now / 480 + v.born) > 0.5) dy -= 0.6;
      }
      let air = 0;
      if (m.kind === "spider" && m.st === MST.LEAP) {
        const lp = 1 - Math.max(0, m.stT) / SPIDER.leap.time;
        air = Math.sin(Phaser.Math.Clamp(lp, 0, 1) * Math.PI) * 52;
        dy -= air;
      }
      // renversé par un coup de pied : couché sur le flanc, puis se relève
      v.downK = (v.downK ?? 0) + ((m.down > 0.25 ? 1 : 0) - (v.downK ?? 0)) * lerpK(dt, m.down > 0.25 ? 22 : 9);
      if (v.downK > 0.02) {
        if (!artDownK) dy += 5 * v.downK;
        if (m.down > 0 && Math.random() < dt * 6 && this.heroCanSee(v.rx, v.ry)) this.ember(v.rx + (Math.random() - 0.5) * 14, v.ry - 10, 0xfff0a0, 14);
      }
      v.img.setAngle(artDownK ? 0 : (v.face < 0 ? -1 : 1) * 84 * v.downK);
      v.img.setPosition(v.rx + dx, v.ry + dy).setDepth(air > 4 ? 40 : 15);

      if (m.hp < v.lastHp) { v.flashUntil = this.time.now + 70; v.squash = 1; }
      v.squash = Math.max(0, v.squash - dt * 7);
      const grow = Math.min(1, (this.time.now - v.born) / 260);   // apparition
      const sq = v.squash * v.squash;
      const stretch = m.st === MST.WINDUP ? 0.06 * prog : 0;      // se ramasse avant de frapper
      const champ = isChamp(m.kind);
      const es = champ ? CHAMP_INFO[m.kind as ChampKind].scale : m.nem ? 1.3 : m.elite ? 1.22 : 1;
      // la couronne ajoute 9 px en haut de la texture : le corps garde son centre
      if (champ && v.img.originY === 0.5) v.img.setOrigin(0.5, (9 + (v.img.height - 9) / 2) / v.img.height);
      v.img.setScale(artK * es * grow * (1 + 0.28 * sq + stretch), artK * es * grow * (1 - 0.2 * sq - stretch));
      const enraged = boss && m.hp < m.maxHp * 0.5;
      if (this.time.now < v.flashUntil) v.img.setTintFill(0xffffff);
      else if (m.burn > 0) v.img.setTint(Math.floor(this.time.now / 110) % 2 ? 0xffa060 : 0xffd0a0);   // en feu (Lame ardente)
      else if (m.frozen > 0) v.img.setTint(0x8fd0ff);   // gelé par la Nova de givre
      else if (enraged) v.img.setTint(m.kind === "lich" ? 0xb0fff0 : m.kind === "spider" ? 0xff9090 : 0xffb0a0);
      else if (m.haste > 0) v.img.setTint(Math.floor(this.time.now / 90) % 2 ? 0xffb080 : 0xffe0c8);   // giflé : frénésie
      else if (m.cry > 0) v.img.setTint(Math.floor(this.time.now / 120) % 2 ? 0xff7050 : 0xffb090);   // Cri de guerre
      else if (m.nem) v.img.setTint(0xffa070);
      else if (m.elite) v.img.setTint(0xffe2a0);
      else v.img.clearTint();
      v.lastHp = m.hp;

      const visible = this.heroCanSee(v.rx, v.ry);
      v.img.setVisible(visible); v.bar.setVisible(visible); v.tele.setVisible(visible || (boss && m.st === MST.WINDUP));

      v.bar.clear();
      if (champ) {
        // champion : barre de vie toujours affichée et nom (lisible aussi pour les héros)
        const info = CHAMP_INFO[m.kind as ChampKind], w = 56, by = v.ry - def.radius * info.scale - 16;
        v.bar.fillStyle(0x000000, 0.75).fillRect(v.rx - w / 2 - 1, by - 1, w + 2, 6);
        v.bar.fillStyle(0xe04848, 1).fillRect(v.rx - w / 2, by, w * Math.max(0, m.hp / m.maxHp), 4);
        let lb = this.champLabels.get(id);
        if (!lb) {
          lb = this.add.text(0, 0, MONSTERS[m.kind as MonsterKind].name, { fontFamily: PIXEL_FONT, fontSize: "13px", fontStyle: "bold", color: "#" + info.tint.toString(16).padStart(6, "0"), stroke: "#000", strokeThickness: 4, resolution: 2 }).setOrigin(0.5, 1).setDepth(16);
          this.champLabels.set(id, lb);
        }
        lb.setPosition(v.rx, by - 2).setVisible(visible);
      } else if (m.hp < m.maxHp && !boss) {
        const w = def.radius * 2;
        v.bar.fillStyle(0x000000, 0.7).fillRect(v.rx - w / 2, v.ry - def.radius - 8, w, 3);
        v.bar.fillStyle(0xe04848, 1).fillRect(v.rx - w / 2, v.ry - def.radius - 8, w * Math.max(0, m.hp / m.maxHp), 3);
      }
      // niveau d'unité (08/12) : un chevron doré par niveau au-delà du 1er, lisible pour tous
      if ((m.lv ?? 0) >= 2) {
        const n = m.lv - 1, y0 = v.ry - def.radius * es - 13;
        for (let i = 0; i < n; i++) {
          const cx2 = v.rx + (i - (n - 1) / 2) * 6;
          v.bar.fillStyle(0x000000, 0.8).fillTriangle(cx2 - 3.5, y0 + 1, cx2 + 3.5, y0 + 1, cx2, y0 - 4);
          v.bar.fillStyle(m.lv >= 5 ? 0xff9a40 : 0xffd24a, 1).fillTriangle(cx2 - 2.5, y0, cx2 + 2.5, y0, cx2, y0 - 3);
        }
      }
      // gobelin porteur chargé : une bulle de mana au-dessus de la tête
      if (m.kind === "goblin" && m.load) {
        const y0 = v.ry - def.radius - 14 + Math.sin(this.time.now / 160) * 1.5;
        v.bar.fillStyle(0x10204a, 0.8).fillCircle(v.rx, y0, 5);
        v.bar.fillStyle(0x6fc0ff, 1).fillCircle(v.rx, y0, 3.5);
        v.bar.fillStyle(0xd8f0ff, 1).fillCircle(v.rx - 1, y0 - 1, 1.2);
      }
      // Télégraphe d'attaque : laisse le temps d'esquiver
      v.tele.clear();
      if (air > 0) {
        // ombre au sol pendant le bond de l'araignée + zone d'atterrissage
        v.tele.fillStyle(0x000000, 0.35).fillEllipse(v.rx, v.ry + 10, 46 - air * 0.3, 16 - air * 0.1);
        v.tele.lineStyle(2, 0xff3040, 0.8).strokeCircle(m.ax, m.ay, SPIDER.leap.radius);
        v.tele.fillStyle(0xff2030, 0.25).fillCircle(m.ax, m.ay, SPIDER.leap.radius);
      }
      if (m.st === MST.WINDUP) {
        if (boss) {
          this.bossTelegraph(v.tele, v.rx, v.ry, m, def, prog);
        } else if (champ) {
          this.champTelegraph(v.tele, v.rx, v.ry, m, def, prog);
        } else if (m.kind === "necro") {
          // incantation : cercle violet qui se referme — frappe-le pour l'interrompre !
          const a = this.time.now / 200;
          v.tele.lineStyle(2, 0xb060ff, 0.4 + 0.5 * prog);
          v.tele.strokeCircle(v.rx, v.ry, 34 - 14 * prog);
          for (let i = 0; i < 4; i++) {
            const ang = a + i * Math.PI / 2;
            v.tele.fillStyle(0xd0a0ff, 0.8).fillCircle(v.rx + Math.cos(ang) * (34 - 14 * prog), v.ry + Math.sin(ang) * (34 - 14 * prog), 2.5);
          }
        } else if (m.kind === "archer") {
          v.tele.lineStyle(2, 0xff3030, 0.25 + 0.6 * prog);
          v.tele.lineBetween(v.rx, v.ry, v.rx + Math.cos(m.dir) * def.range, v.ry + Math.sin(m.dir) * def.range);
        } else {
          const r = def.range + def.radius + HERO.radius;
          v.tele.fillStyle(0xff2020, 0.12 + 0.3 * prog);
          v.tele.slice(v.rx, v.ry, r, m.dir - Math.PI * 0.42, m.dir + Math.PI * 0.42, false).fillPath();
          v.tele.lineStyle(2, 0xff4040, 0.4 + 0.5 * prog);
          v.tele.beginPath(); v.tele.arc(v.rx, v.ry, r * prog, m.dir - Math.PI * 0.42, m.dir + Math.PI * 0.42); v.tele.strokePath();
        }
      }
      if (s.possessed && s.possessId === id) {
        // monstre incarné par le Maître : sceau violet pulsant sous ses pieds
        const pu = 0.5 + 0.5 * Math.sin(this.time.now / 180);
        v.tele.lineStyle(3, 0xff5ad0, 0.45 + 0.35 * pu).strokeEllipse(v.rx, v.ry + def.radius * 0.6, def.radius * 3.2, def.radius * 1.3);
        v.tele.fillStyle(0xb040ff, 0.12 + 0.1 * pu).fillEllipse(v.rx, v.ry + def.radius * 0.6, def.radius * 3.2, def.radius * 1.3);
      }
      if (champ && visible) {
        // cercle de commandement sous ses pieds, à sa couleur
        const col = CHAMP_INFO[m.kind as ChampKind].tint, pu = 0.5 + 0.5 * Math.sin(this.time.now / 260);
        v.tele.lineStyle(2, col, 0.45 + 0.3 * pu).strokeEllipse(v.rx, v.ry + def.radius * 0.8, def.radius * 3.4, def.radius * 1.3);
        if (m.st === MST.CHARGE && Math.random() < 0.9) this.burst(v.rx - Math.cos(m.dir) * 16, v.ry - Math.sin(m.dir) * 16 + 8, 0x6a5a7a, 2, 60);
      }
      // Némésis : son nom au-dessus de la tête, un cercle orange
      let nl = this.nemLabels.get(id);
      if (m.nem && !nl) {
        nl = this.add.text(v.rx, v.ry, m.nemName, { fontFamily: PIXEL_FONT, fontSize: "13px", color: "#ffb070", stroke: "#000", strokeThickness: 3, resolution: 2 }).setOrigin(0.5, 1).setDepth(61);
        this.nemLabels.set(id, nl);
      }
      if (nl) nl.setPosition(v.rx, v.ry - def.radius * 2.4).setVisible(visible);
      if (m.nem && visible) v.tele.lineStyle(2, 0xff8030, 0.7).strokeEllipse(v.rx, v.ry + def.radius * 0.7, def.radius * 3, def.radius * 1.1);
      if (m.cry > 0 && visible && Math.random() < dt * 10) this.ember(v.rx, v.ry, 0xff5030, def.radius * 1.6);
      if (m.elite && visible) {
        v.tele.lineStyle(2, 0xffd060, 0.55).strokeEllipse(v.rx, v.ry + def.radius * 0.7, def.radius * 2.6, def.radius);
      }
      if (!visible) return;
      if (s.possessed && s.possessId === id && Math.random() < dt * 14) this.ember(v.rx, v.ry - 8, 0xff5ad0, 44);
      if (m.elite && Math.random() < dt * 5) this.ember(v.rx, v.ry - 4, 0xffd060, def.radius * 2);
      if (m.burn > 0 && Math.random() < dt * 12) this.ember(v.rx, v.ry, 0xff7020, def.radius * 1.6);
      if (m.haste > 0 && msp > 20 && Math.random() < dt * 22) this.burst(v.rx - Math.cos(m.dir) * def.radius, v.ry + def.radius * 0.7, 0x9a8a7a, 1, 50);
      if (m.kind === "boss") {
        // traînée de poussière pendant la charge, braises quand il est enragé
        if (m.st === MST.CHARGE && Math.random() < 0.9) this.burst(v.rx - Math.cos(m.dir) * 20, v.ry - Math.sin(m.dir) * 20 + 10, 0x8a7a6a, 2, 60);
        if (enraged && Math.random() < dt * 14) this.ember(v.rx, v.ry, 0xff6020, 40);
      } else if (m.kind === "lich") {
        // âmes qui tournoient autour de la Liche (plus nombreuses quand elle enrage)
        if (Math.random() < dt * (enraged ? 16 : 7)) this.ember(v.rx, v.ry - 6, enraged ? 0xb0fff0 : 0x7ff0e0, 34);
      } else if (m.kind === "spider" && enraged && Math.random() < dt * 8) {
        this.ember(v.rx, v.ry, 0xff3040, 40);
      }
    });
    for (const [id, nl] of this.nemLabels) if (!seen.has(id)) { nl.destroy(); this.nemLabels.delete(id); }
    for (const [id, v] of this.monsters) if (!seen.has(id)) {
      // Mort : le corps bascule, s'aplatit et s'efface (les débris viennent de l'effet « die »)
      if (v.img.visible && v.kind === "lair") {
        // le tertre s'affaisse sur lui-même
        const img = v.img;
        img.clearTint().setTint(0x6a6070).setDepth(6);
        this.tweens.add({ targets: img, scaleY: 0.15, scaleX: img.scaleX * 1.25, y: img.y + 12, alpha: 0, duration: 700, ease: "Quad.easeIn", onComplete: () => img.destroy() });
      } else if (v.img.visible && this.role === "dm" && !isChamp(v.kind) && artExtraKey(this, v.kind, "death", (v.dir ?? 0) - Math.PI / 2, 0)) {
        // chute PixelLab : le corps tombe à la renverse, reste un instant puis s'efface
        const img = v.img, h0 = img.displayHeight, kind = v.kind, rel = (v.dir ?? 0) - Math.PI / 2;
        img.clearTint().setDepth(6);
        const o = { p: 0 };
        const step = () => {
          const a = artExtraKey(this, kind, "death", rel, o.p);
          if (!a || !img.active) return;
          img.setTexture(a.name).setFlipX(a.flip).setOrigin(0.5, 1 - 0.5 / a.k);
          const k = (h0 * a.k) / img.height;
          img.setScale(k);
        };
        step();
        this.tweens.add({ targets: o, p: 0.999, duration: isBoss(kind) ? 900 : 650, onUpdate: step });
        this.tweens.add({ targets: img, alpha: 0, delay: isBoss(kind) ? 1800 : 1400, duration: 700, onComplete: () => img.destroy() });
      } else if (v.img.visible) {
        const img = v.img;
        img.clearTint().setTint(0x8a7a7a).setDepth(6);
        const big = isBoss(v.kind);
        this.tweens.add({
          targets: img, angle: (v.face > 0 ? 1 : -1) * (v.kind.startsWith("spider") ? 180 : 90), scaleX: img.scaleX * 1.05, scaleY: img.scaleY * 0.55,
          y: img.y + 6, duration: big ? 700 : 320, ease: "Quad.easeIn",
        });
        this.tweens.add({ targets: img, alpha: 0, delay: big ? 900 : 380, duration: big ? 1200 : 500, onComplete: () => img.destroy() });
      } else v.img.destroy();
      if (!isChamp(v.kind) && v.kind !== "lair") {
        // dernier coup reçu près du monstre (le message du coup et la disparition peuvent arriver dans les deux ordres)
        let lh: GameScene["recentHits"][number] | null = null;
        for (const h of this.recentHits) if (this.time.now - h.at < 700 && Math.hypot(h.x - v.rx, h.y - v.ry) < 56 && (!lh || h.at >= lh.at)) lh = h;
        this.dying.push({ id, kind: v.kind, x: v.rx, y: v.ry, dir: v.dir ?? 0, t0: this.time.now, hx: lh?.dx, hy: lh?.dy, crit: lh?.crit, mine: lh?.mine });
      }
      v.bar.destroy(); v.tele.destroy(); this.monsters.delete(id);
      this.champLabels.get(id)?.destroy(); this.champLabels.delete(id);
    }
  }

  /** Petite particule qui monte et s'éteint (braises, âmes). */
  ember(x: number, y: number, color: number, spread: number) {
    const e = this.add.image(x + (Math.random() - 0.5) * spread, y + (Math.random() - 0.5) * spread * 0.75, "spark")
      .setTint(color).setDepth(26).setBlendMode(Phaser.BlendModes.ADD).setScale(0.6);
    this.tweens.add({ targets: e, y: e.y - 26, alpha: 0, duration: 600, onComplete: () => e.destroy() });
  }

  // ── Pièges, projectiles, objets ──────────────────────────────
  syncSimple(dt: number) {
    const s = this.state;
    const sync = <T>(coll: any, views: Map<string, Phaser.GameObjects.Image>,
      make: (e: T) => Phaser.GameObjects.Image, upd: (img: Phaser.GameObjects.Image, e: T, id: string) => void) => {
      const seen = new Set<string>();
      coll.forEach((e: T, id: string) => {
        seen.add(id);
        let img = views.get(id);
        if (!img) { img = make(e); views.set(id, img); }
        upd(img, e, id);
      });
      for (const [id, img] of views) if (!seen.has(id)) { img.destroy(); views.delete(id); }
    };

    sync<any>(s.traps, this.traps,
      (t) => {
        const key = t.kind === "flames" ? "flames_grate" : t.kind === "pit" ? "pit_closed" : "spikes_idle";
        const img = this.add.image(t.x, t.y, key).setDepth(3);
        if (t.kind === "flames" && t.dir === 1) img.setAngle(90);
        return img;
      },
      (img, t) => {
        if (t.kind === "flames") return this.updateFlameView(img, t, dt);
        if (t.kind === "pit") {
          img.setTexture(t.st === TST.ACTIVE ? "pit_open" : "pit_closed");
          let vis = true;
          if (this.role === "hero") {
            vis = t.st !== TST.IDLE;
            s.players.forEach((p: any) => {
              if (p.role === "hero" && p.alive && Math.hypot(p.x - t.x, p.y - t.y) < 1.7 * TILE) vis = true;
            });
            vis = vis && this.heroCanSee(t.x, t.y);
          }
          img.setVisible(vis);
          img.setTint(t.st === TST.ARMING ? 0xff9070 : 0xffffff);
          return;
        }
        img.setTexture(t.st === TST.ACTIVE ? "spikes_on" : "spikes_idle");
        img.setTint(t.st === TST.ARMING ? 0xff7070 : 0xffffff);
        // Les héros ne repèrent les pièges que de près (ou quand ils se déclenchent)
        let vis = true;
        if (this.role === "hero") {
          vis = t.st !== TST.IDLE;
          s.players.forEach((p: any) => {
            if (p.role === "hero" && p.alive && Math.hypot(p.x - t.x, p.y - t.y) < 2.6 * TILE) vis = true;
          });
          vis = vis && this.heroCanSee(t.x, t.y);
        }
        img.setVisible(vis);
        img.setAlpha(this.role === "hero" && t.st === TST.IDLE ? 0.6 : 1);
      });
    if (this.role === "dm") for (const [id, img] of this.traps) img.setAlpha(this.tool?.a === "move" && this.tool.id === id ? 0.3 : 1);

    sync<any>(s.projectiles, this.projs,
      (p) => {
        // boule de feu et âme de la Liche : orbes animés PixelLab
        const orb = p.kind === "fire" ? "fireball" : p.kind === "soul" ? "soul" : "";
        if (orb && hasFx(this, orb)) {
          const sp = this.add.sprite(p.x, p.y, `fx_${orb}`).setDepth(25).setScale(0.62).play(`fx_${orb}`);
          (sp as any).orb = true;
          sp.setBlendMode(Phaser.BlendModes.ADD);
          sp.once(Phaser.GameObjects.Events.DESTROY, () => { if (this.sys.isActive() && sp.visible && this.heroCanSee(sp.x, sp.y)) playFx(this, orb === "fireball" ? "explosion" : "impact", sp.x, sp.y, orb === "fireball" ? { size: 44 } : { size: 36 }); });
          return sp;
        }
        if (p.kind === "h_power") {
          const img = this.add.image(p.x, p.y, "h_arrow").setDepth(25).setScale(1.6).setTint(0xffb0e0);
          (img as any).power = true;
          return img;
        }
        return this.add.image(p.x, p.y, p.kind === "e_arrow" ? "arrow" : p.kind).setDepth(25)
          .setBlendMode(p.kind === "fire" || p.kind === "soul" ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
      },
      (img, p) => {
        img.x += p.vx * dt; img.y += p.vy * dt;
        img.x += (p.x - img.x) * 0.25; img.y += (p.y - img.y) * 0.25;
        if (!(img as any).orb) img.setRotation(p.kind === "webball" ? img.rotation + dt * 8 : Math.atan2(p.vy, p.vx));
        const vis = this.heroCanSee(img.x, img.y);
        img.setVisible(vis);
        // traînée du tir chargé (archère)
        if ((img as any).power && vis && Math.random() < dt * 40) {
          const t = this.add.image(img.x, img.y, "spark").setTint(0xff80c8).setDepth(24).setBlendMode(Phaser.BlendModes.ADD).setScale(0.6);
          this.tweens.add({ targets: t, alpha: 0, scale: 0.1, duration: 300, onComplete: () => t.destroy() });
        }
        // traînée d'âme (Liche)
        if (p.kind === "soul" && vis && Math.random() < dt * 30) {
          const t = this.add.image(img.x, img.y, "spark").setTint(0x7ff0e0).setDepth(24).setBlendMode(Phaser.BlendModes.ADD).setScale(0.5);
          this.tweens.add({ targets: t, alpha: 0, scale: 0.1, duration: 260, onComplete: () => t.destroy() });
        }
      });

    // Toiles d'araignée : ralentissent les héros qui les traversent
    sync<any>(s.zones, this.zones,
      (z) => {
        const img = this.add.image(z.x, z.y, "web").setDepth(4).setRotation(Math.random() * 6).setAlpha(0);
        this.tweens.add({ targets: img, alpha: 0.9, duration: 200 });
        return img;
      },
      (img, z) => {
        img.setScale(z.r / 54);
        if (z.t < 1.2) img.setAlpha(Math.max(0, z.t / 1.2) * 0.9);
        img.setVisible(this.heroCanSee(z.x, z.y));
      });

    sync<any>(s.pickups, this.pickups,
      (p) => {
        const orb = p.kind === "orb";
        if (p.kind === "item") {
          // objet au sol : l'icône de son modèle (09/12), halo à la couleur de sa rareté ;
          // un légendaire porte une aura dorée qui pulse et une colonne de lumière
          const g = decodeGear(p.data);
          const key = `ui_${g ? gearIcon(g) : "gear/sword"}`;
          const im = this.add.image(p.x, p.y, key).setDepth(4);
          im.setScale((key.startsWith("ui_items/") ? 30 : 30) / im.width * ((g?.r ?? 0) >= LEG ? 1.2 : 1));
          (im as any).rar = g?.r ?? 0;
          if ((g?.r ?? 0) >= 1) {
            const leg = g!.r >= LEG;
            const aura = this.add.image(p.x, p.y, "glow_w").setDepth(3.9).setBlendMode(Phaser.BlendModes.ADD)
              .setTint(RARITY_COLORS[g!.r]).setScale(leg ? 1.6 : 0.9).setAlpha(leg ? 0.8 : 0.45);
            (im as any).aura = aura;
            im.once("destroy", () => aura.destroy());
          }
          return im;
        }
        if (p.kind === "key") {
          // clé (09/12) : posée sur un socle, elle flotte et luit en cyan ; plus jamais un coffre
          this.ensureKeyTextures();
          const stand = this.add.image(p.x, p.y + 6, "key_stand").setDepth(3.9).setScale(1.3);
          const aura = this.add.image(p.x, p.y - 4, "glow_w").setDepth(3.8).setBlendMode(Phaser.BlendModes.ADD).setTint(0x60e8ff).setScale(1.4).setAlpha(0.7);
          const img = this.add.image(p.x, p.y - 8, "key").setDepth(4.1);
          img.setScale(34 / img.height);
          // cercle cyan au sol : la salle de la clé se repère aussi depuis la vue du Maître
          const ring = this.add.graphics().setDepth(1.3);
          ring.fillStyle(0x0a3040, 0.35).fillCircle(p.x, p.y, 1.4 * TILE);
          ring.lineStyle(2, 0x60e8ff, 0.8).strokeCircle(p.x, p.y, 1.4 * TILE).lineStyle(1, 0x60e8ff, 0.5).strokeCircle(p.x, p.y, 1.1 * TILE);
          (img as any).stand = stand; (img as any).keyAura = aura; (img as any).ring = ring;
          img.once("destroy", () => { stand.destroy(); aura.destroy(); ring.destroy(); });
          return img;
        }
        if (isDmItem(p.kind)) {
          // deathmatch : l'objet flotte au-dessus d'un halo de sa couleur
          const col = DM_ITEM_COLOR[p.kind as DmItem];
          const aura = this.add.image(p.x, p.y, "glow_w").setDepth(3.8).setBlendMode(Phaser.BlendModes.ADD).setTint(col).setScale(DM_ITEMS[p.kind as DmItem].big ? 1.4 : 0.9).setAlpha(0.6);
          const img = this.add.image(p.x, p.y - 6, `dmi_${p.kind}`).setDepth(4.1);
          img.setScale((DM_ITEMS[p.kind as DmItem].big ? 30 : 22) / img.height);
          (img as any).dmAura = aura;
          img.once("destroy", () => aura.destroy());
          return img;
        }
        const img = this.add.image(p.x, p.y, p.kind === "potion" || orb ? "potion" : "chest").setDepth(4);
        if (orb) img.setTint(0xff3048).setScale(0.75);   // orbe de vie : petite fiole rouge vif
        if (p.kind === "chest_gold") img.setTint(0xffe080).setScale(1.12);   // coffre de la salle au trésor : objet rare
        return img;
      },
      (img, p, id) => {
        if (p.kind === "key") {
          const st = (img as any).stand as Phaser.GameObjects.Image, au = (img as any).keyAura as Phaser.GameObjects.Image;
          const k = Math.sin(this.time.now / 300), vis = this.heroCanSee(p.x, p.y);
          img.y = p.y - 10 + k * 2.5; img.setVisible(vis); st.setVisible(vis); (img as any).ring?.setVisible(vis);
          au.setVisible(vis).setScale(1.3 + 0.2 * k).setAlpha(0.55 + 0.2 * k);
          if (vis && Math.random() < dt * 6) this.ember(p.x + (Math.random() - 0.5) * 10, p.y - 6, 0x8fe6ff, 30);
          return;
        }
        if (isDmItem(p.kind)) {
          const k = Math.sin(this.time.now / 260 + p.x);
          img.y = p.y - 6 + k * 2.5;
          (img as any).dmAura?.setScale((DM_ITEMS[p.kind as DmItem].big ? 1.4 : 0.9) + 0.12 * k);
          return;
        }
        if (p.kind === "potion" || p.kind === "orb" || p.kind === "item") img.y = p.y + Math.sin(this.time.now / 250) * 2;
        const aura = (img as any).aura as Phaser.GameObjects.Image | undefined;
        if (aura) {
          const leg = (img as any).rar >= LEG, k = Math.sin(this.time.now / (leg ? 180 : 300));
          aura.setVisible(this.heroCanSee(p.x, p.y) || this.role === "dm").setScale((leg ? 1.6 : 0.9) + k * (leg ? 0.35 : 0.1)).setAlpha((leg ? 0.7 : 0.4) + 0.2 * k);
        }
        else if (this.role === "dm") {
          // le Maître voit ses coffres piégés : dents visibles, teinte violette, respiration
          const mim = this.mimicIds.has(id);
          if (mim !== (img.texture.key === "mon_mimic_1")) img.setTexture(mim ? "mon_mimic_1" : "chest");
          if (mim) img.setTint(0xe0b0ff).setScale(1 + 0.05 * Math.sin(this.time.now / 300));
          else if (p.kind === "chest_gold") img.setTint(0xffe080).setScale(1.12);
          else img.clearTint().setScale(1);
        }
        const vis = this.heroCanSee(p.x, p.y);
        img.setVisible(vis);
        if (vis && p.kind === "item" && ((img as any).rar ?? 0) >= 1 && Math.random() < dt * ((img as any).rar >= LEG ? 9 : 1.5)) this.ember(p.x + (Math.random() - 0.5) * 14, p.y - 2, RARITY_COLORS[(img as any).rar], (img as any).rar >= LEG ? 44 : 22);
        if (vis && p.kind === "orb" && Math.random() < dt * 5) this.ember(p.x, p.y - 2, 0xff4060, 18);
        if (vis && p.kind === "chest_gold" && Math.random() < dt * 4) this.ember(p.x, p.y - 4, 0xffe080, 26);
      });
  }

  // ── Porte du donjon et barricade (invasion) ──────────────────
  drawExit() {
    const s = this.state, g = this.exitG;
    if (!g || !(s.exitX > 0)) return;
    const t = this.time.now / 1000;
    const x = s.exitX - TILE / 2, y = s.exitY;   // le seuil, contre le mur ouest
    g.clear();
    // embrasure : marches de pierre et jour qui entre
    g.fillStyle(0xfff4d0, 0.45 + 0.08 * Math.sin(t * 1.3)).fillRect(x - TILE, y - TILE * 0.9, TILE, TILE * 1.8);
    g.fillStyle(0xfffbe8, 0.35).fillRect(x - TILE * 0.7, y - TILE * 0.6, TILE * 0.5, TILE * 1.2);
    g.lineStyle(3, 0x2a2026, 1).strokeRect(x - TILE, y - TILE * 0.9, TILE, TILE * 1.8);
    g.fillStyle(0x6a5a4a, 1).fillRect(x - 4, y - TILE * 0.9, 6, TILE * 1.8);
    // barricade : planches clouées en travers (une par quart de solidité)
    const n = Math.ceil(s.barricade * 4 - 0.01);
    for (let i = 0; i < 4; i++) {
      const py = y - 22 + i * 14, ok = i < n;
      if (!ok) { g.fillStyle(0x3a2a1c, 0.6).fillRect(x + 2, py + 3, 10, 5); continue; }
      g.fillStyle(0x000000, 0.35).fillRect(x - 2, py + 3, 26, 8);
      g.fillStyle(i % 2 ? 0x8a5a30 : 0x9a6838, 1).fillRect(x - 4, py, 26, 8);
      g.fillStyle(0x5a3a1e, 1).fillRect(x - 4, py + 6, 26, 2);
      g.fillStyle(0xc0c0c8, 1).fillRect(x, py + 3, 2, 2).fillRect(x + 16, py + 3, 2, 2);
    }
    // héros : zone de réparation quand la barricade est abîmée
    if (s.barricade < 1 && s.phase === "run") {
      g.lineStyle(1.5, 0xffd080, 0.3 + 0.15 * Math.sin(t * 3)).strokeCircle(s.exitX, s.exitY, INVASION.repairR);
      g.lineStyle(5, 0x000000, 0.5).strokeCircle(x + 8, y, 32);
      g.lineStyle(4, 0xffb060, 0.9).beginPath();
      g.arc(x + 8, y, 32, -Math.PI / 2, -Math.PI / 2 + s.barricade * Math.PI * 2); g.strokePath();
    }
    // pillards en route : la porte clignote en rouge
    let scouts = 0;
    s.monsters?.forEach((m: any) => { if (m.kind === "scout") scouts++; });
    this.exitGlow?.setTint(scouts ? 0xff6040 : 0xfff0c0).setAlpha(scouts ? 0.5 + 0.3 * Math.sin(t * 8) : 0.55);
    this.exitLabel?.setText(scouts ? `Sortie du donjon · ${scouts} pillard${scouts > 1 ? "s" : ""} en route !` : "Sortie du donjon")
      .setColor(scouts ? "#ff9070" : "#ffe8b0");
  }

  /** Distance (en tuiles de chemin) entre un point et la porte, ou -1. */
  exitDistAt(x: number, y: number) {
    if (!this.exitDist || !this.grid) return -1;
    return this.exitDist[Math.floor(y / TILE) * this.grid.w + Math.floor(x / TILE)] ?? -1;
  }

  /** Vision C12 : teinte des anneaux (Maître), murs effondrés (raccourcis, niches), couloirs inondés (écluses). */
  drawShape() {
    const s = this.state, g = this.grid;
    if (!g) return;
    if (!this.shapeG) this.shapeG = this.add.graphics().setDepth(1.5);
    const sg = this.shapeG; sg.clear();
    // anneaux : vestibule bleuté, abords du cœur rougeoyants (le Maître lit où ses repaires valent le plus,
    // les héros sentent qu'ils approchent du cœur : teinte plus discrète pour eux)
    const ringA = this.role === "dm" ? 0.07 : 0.045;
    if (s.entranceX > 0 && s.heart) {
      const rf = ringField(g, { tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }, { tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) });
      for (let i = 0; i < rf.length; i++) {
        if (rf[i] !== 0 && rf[i] !== 2) continue;
        sg.fillStyle(rf[i] === 0 ? 0x60a0ff : 0xff4030, ringA).fillRect((i % g.w) * TILE, Math.floor(i / g.w) * TILE, TILE, TILE);
      }
    }
    for (let i = 0; i < g.tiles.length; i++) {
      const was = this.baseTiles[i], now = g.tiles[i];
      const x = (i % g.w) * TILE, y = Math.floor(i / g.w) * TILE;
      if (was === WALL && now === FLOOR) {
        // mur effondré : sol d'éboulis
        sg.fillStyle(0x2a2420, 1).fillRect(x, y, TILE, TILE);
        sg.fillStyle(0x4a4038, 1);
        for (let k = 0; k < 5; k++) sg.fillRect(x + ((i * 7 + k * 11) % 26) + 2, y + ((i * 13 + k * 5) % 26) + 2, 4, 3);
      } else if (was !== WATER && now === WATER) {
        sg.fillStyle(0x2a6a7a, 0.75).fillRect(x, y, TILE, TILE);
        sg.fillStyle(0x80d0e0, 0.35).fillRect(x + 4, y + ((i * 5) % 20) + 4, 14, 2);
      }
    }
  }

  // ── Territoire du Maître : salles annexées (autel purifiable) et herses ──
  syncTerritory(_dt: number) {
    const s = this.state, t = this.time.now / 1000;
    const COL: Record<string, number> = { nest: 0xff8040, ossuary: 0x9cffb0, altar: 0xb060ff };
    const seen = new Set<string>();
    s.annexes?.forEach((a: any, id: string) => {
      seen.add(id);
      let v = this.annexViews.get(id);
      const col = COL[a.kind] ?? 0xb060ff;
      if (!v) {
        const img = this.add.image(a.x, a.y - 6, "altar").setDepth(12).setTint(col).setScale(1.4);
        const glow = this.add.image(a.x, a.y - 10, "glow").setDepth(11).setBlendMode(Phaser.BlendModes.ADD).setTint(col).setScale(2.2);
        const g = this.add.graphics().setDepth(2);
        const label = this.add.text(a.x, a.y - 40, ANNEX.info[a.kind as AnnexKind]?.name ?? "", {
          fontFamily: PIXEL_FONT, fontSize: "11px", color: "#e8dcc0", stroke: "#000", strokeThickness: 3, resolution: 2,
        }).setOrigin(0.5).setDepth(61);
        v = { img, glow, g, label, deco: [] };
        this.annexViews.set(id, v);
        this.ring(a.x, a.y, 60, col, 700);
      }
      const pure = a.v >= 2;
      v.g.clear();
      v.img.setTexture(pure ? "altar_used" : "altar").setAlpha(pure ? 0.6 : 1);
      v.glow.setVisible(!pure).setAlpha(0.4 + 0.25 * Math.sin(t * 2.4));
      v.label?.setText(pure ? "Purifiée" : ANNEX.info[a.kind as AnnexKind]?.name ?? "").setVisible(true);
      if (pure) {
        // salle reprise par les héros : liseré doré, lisible pour tous
        v.g.lineStyle(3, 0xffd870, 0.55).strokeRect(a.rx * TILE + 3, a.ry * TILE + 3, a.rw * TILE - 6, a.rh * TILE - 6);
        v.g.fillStyle(0xffd870, 0.06).fillRect(a.rx * TILE, a.ry * TILE, a.rw * TILE, a.rh * TILE);
        return;
      }
      // la salle annexée : liseré à la couleur de sa fonction, et l'autel à purifier
      v.g.lineStyle(3, col, 0.5 + 0.15 * Math.sin(t * 2)).strokeRect(a.rx * TILE + 3, a.ry * TILE + 3, a.rw * TILE - 6, a.rh * TILE - 6);
      v.g.fillStyle(col, 0.08).fillRect(a.rx * TILE, a.ry * TILE, a.rw * TILE, a.rh * TILE);
      v.g.fillStyle(col, 0.12).fillCircle(a.x, a.y, ANNEX.radius);
      v.g.lineStyle(2, col, 0.7).strokeCircle(a.x, a.y, ANNEX.radius);
      if (a.v > 0) {
        v.g.lineStyle(4, 0xffffff, 0.9).beginPath();
        v.g.arc(a.x, a.y - 6, 30, -Math.PI / 2, -Math.PI / 2 + a.v * Math.PI * 2); v.g.strokePath();
      }
    });
    for (const [id, v] of this.annexViews) if (!seen.has(id)) { v.img.destroy(); v.glow.destroy(); v.g.destroy(); v.label?.destroy(); this.annexViews.delete(id); }
    // herses levées : un rail au plafond (le Maître le voit, les héros aussi : le piège est lisible) ; rouge à l'annonce
    if (!this.herseG) this.herseG = this.add.graphics().setDepth(9);
    const g = this.herseG; g.clear();
    if (!this.grid) return;
    // seuils à herse : marqués pour le Maître pendant la préparation (les seuls endroits où poser une herse)
    if (this.role === "dm" && s.phase === "prep" && s.rg?.chokes) {
      const hot = this.tool?.a === "herse";
      for (const c of this.chokeList()) {
        const x = (c.tx + 0.5) * TILE, y = (c.ty + 0.5) * TILE;
        g.lineStyle(2, 0xc0c0d8, hot ? 0.75 + 0.2 * Math.sin(t * 4) : 0.25).strokeRect(x - 9, y - 9, 18, 18);
        if (hot) g.lineStyle(2, 0xc0c0d8, 0.6).beginPath().moveTo(x - 5, y - 9).lineTo(x - 5, y + 9).moveTo(x + 5, y - 9).lineTo(x + 5, y + 9).strokePath();
      }
    }
    // écluses (Égouts) : une vanne au mur ; le Maître la voit prête ou en recharge
    s.sluices?.forEach((z: any) => {
      const ready = z.cd <= 0, on = z.down > 0;
      if (this.role !== "dm" && !on) return;
      const col = on ? 0x60d0ff : ready ? 0x9fe0c0 : 0x4a6a60;
      g.lineStyle(3, col, 0.9).strokeCircle(z.x, z.y, 10);
      g.lineStyle(2, col, 0.9).beginPath(); g.moveTo(z.x - 10, z.y); g.lineTo(z.x + 10, z.y); g.moveTo(z.x, z.y - 10); g.lineTo(z.x, z.y + 10); g.strokePath();
      if (on) g.lineStyle(2, 0x60d0ff, 0.5).strokeCircle(z.x, z.y, 18 + 4 * Math.sin(t * 4));
    });
    s.herses?.forEach((h: any) => {
      if (h.down > 0) return;
      const warn = h.warn > 0;
      const tiles = String(h.tiles).split(",").map(Number);
      const ready = h.cd <= 0;
      const col = warn ? (Math.floor(t * 12) % 2 ? 0xff3040 : 0xffd0d0) : ready ? 0xc8c8dc : 0x6a6a78;
      for (const i of tiles) {
        const x = (i % this.grid!.w) * TILE, y = Math.floor(i / this.grid!.w) * TILE;
        // rail sombre et dents de la herse relevée
        g.fillStyle(0x101018, 0.6);
        if (h.vert) g.fillRect(x + TILE / 2 - 4, y, 8, TILE); else g.fillRect(x, y + TILE / 2 - 4, TILE, 8);
        g.fillStyle(col, warn ? 0.95 : 0.8);
        if (h.vert) { g.fillRect(x + TILE / 2 - 2, y, 4, TILE); for (let k = 0; k < 4; k++) g.fillTriangle(x + TILE / 2 + 2, y + 2 + k * 8, x + TILE / 2 + 2, y + 8 + k * 8, x + TILE / 2 + 7, y + 5 + k * 8); }
        else { g.fillRect(x, y + TILE / 2 - 2, TILE, 4); for (let k = 0; k < 4; k++) g.fillTriangle(x + 2 + k * 8, y + TILE / 2 + 2, x + 8 + k * 8, y + TILE / 2 + 2, x + 5 + k * 8, y + TILE / 2 + 7); }
      }
    });
  }

  // ── Salles spéciales : fontaine, autel, trésor ───────────────
  syncFeatures(dt: number) {
    const s = this.state;
    s.features?.forEach((f: any, id: string) => {
      let v = this.feats.get(id);
      if (!v) {
        const treasure = f.kind === "treasure";
        const icon = f.kind === "library" || f.kind === "forge" || f.kind === "prison";
        if (f.kind === "lever" && !this.textures.exists("lever_base")) {
          // socle de pierre et fente ; la manette est dessinée à part (elle bascule)
          const g = this.make.graphics({ x: 0, y: 0 }, false);
          g.fillStyle(0x000000, 0.35).fillEllipse(16, 27, 28, 8);
          g.fillStyle(0x4a4450, 1).fillRect(6, 14, 20, 12);
          g.fillStyle(0x6c6474, 1).fillRect(6, 14, 20, 3);
          g.fillStyle(0x1a1620, 1).fillRect(14, 15, 4, 9);
          g.lineStyle(2, 0x1a1620, 1).strokeRect(6, 14, 20, 12);
          g.generateTexture("lever_base", 32, 32); g.destroy();
        }
        if (f.kind === "well" && !this.textures.exists("well")) {
          // puits de mana (dessin de secours si l'image PixelLab manque) : margelle de pierre, eau bleue
          const g = this.make.graphics({ x: 0, y: 0 }, false);
          g.fillStyle(0x000000, 0.35).fillEllipse(16, 22, 30, 12);
          g.fillStyle(0x5a5666, 1).fillEllipse(16, 18, 28, 18);
          g.fillStyle(0x2a5ab0, 1).fillEllipse(16, 17, 18, 10);
          g.fillStyle(0x7fd0ff, 1).fillEllipse(14, 16, 8, 4);
          g.generateTexture("well", 32, 32); g.destroy();
        }
        if (f.kind === "pad" && !this.textures.exists("pad")) {
          // tremplin (deathmatch) : plaque runique verte, chevrons vers sa cible
          const g = this.make.graphics({ x: 0, y: 0 }, false);
          g.fillStyle(0x000000, 0.4).fillEllipse(16, 18, 30, 16);
          g.fillStyle(0x3a4a44, 1).fillCircle(16, 16, 13);
          g.fillStyle(0x50ffb0, 1).fillCircle(16, 16, 9);
          g.fillStyle(0xd0fff0, 1).fillCircle(16, 16, 4);
          g.lineStyle(2, 0x1a2420, 1).strokeCircle(16, 16, 13);
          g.generateTexture("pad", 32, 32); g.destroy();
        }
        const img = this.add.image(f.x, f.y - (treasure || f.kind === "pad" ? 0 : 6), treasure ? "gold" : icon ? `it_${f.kind}` : f.kind === "lever" ? "lever_base" : f.kind).setDepth(treasure ? 3 : 12);
        if (f.kind === "lever") img.setScale(1.5);
        if (icon) img.setScale(f.kind === "prison" ? 0.56 : 0.48);
        if (f.kind === "pad") img.setDepth(2.5);
        const GLOW: Record<string, number> = { pad: 0x50ffb0, well: 0x4f9fff, fountain: 0x60c0ff, altar: 0xb060ff, library: 0xa070ff, forge: 0xff8030, prison: 0x9fb8d0, lever: 0xffd040 };
        const glow = this.add.image(f.x, f.y - 10, "glow").setDepth(11).setBlendMode(Phaser.BlendModes.ADD)
          .setTint(GLOW[f.kind] ?? 0xffd060).setScale(treasure ? 3.2 : 2.2);
        const g = this.add.graphics().setDepth(2);
        const deco: Phaser.GameObjects.Image[] = [];
        // Prison : le chevalier captif attend derrière les barreaux
        if (f.kind === "prison") deco.push(this.add.image(f.x + 6, f.y - 10, "hero_warrior_0").setTint(0x8a94a0).setDepth(11.5));
        if (treasure) {
          // tas d'or éparpillés dans la salle (décor)
          for (let i = 0; i < 7; i++) {
            const tx = f.rx + 1 + Math.random() * Math.max(1, f.rw - 2), ty = f.ry + 1 + Math.random() * Math.max(1, f.rh - 2);
            if (!this.grid!.isFloor(Math.floor(tx), Math.floor(ty))) continue;
            deco.push(this.add.image(tx * TILE, ty * TILE, "gold").setDepth(3).setScale(0.7 + Math.random() * 0.4).setFlipX(Math.random() < 0.5));
          }
        }
        const NAMES: Record<string, string> = { pad: "Tremplin", well: "Puits de mana", fountain: "Fontaine de soin", altar: "Épreuve", treasure: "Salle au trésor", library: "Bibliothèque", forge: "Forge", prison: "Prison", lever: "Levier" };
        const name = NAMES[f.kind] ?? f.kind;
        const label = this.add.text(f.x, f.y - 40, name, {
          fontFamily: PIXEL_FONT, fontSize: "11px", color: "#e8dcc0", stroke: "#000", strokeThickness: 3, resolution: 2,
        }).setOrigin(0.5).setDepth(61);
        v = { img, glow, g, label, deco };
        this.feats.set(id, v);
      }
      const t = this.time.now / 1000;
      v.label?.setVisible(this.role !== "hero");
      v.g.clear();
      if (f.kind === "well") {
        // puits de mana : terne tant que le Maître ne l'exploite pas ; exploité, il bouillonne de bleu
        const on = f.v >= 1;
        v.glow.setAlpha(on ? 0.55 + 0.25 * Math.sin(t * 3) : 0.18);
        v.img.setAlpha(on ? 1 : 0.85);
        if (this.role === "dm") {
          const lb = on ? "Puits exploité" : `Puits de mana · clic : ${toolCostWell(s.phase === "prep", s.dmTalents)}`;
          if (v.label && v.label.text !== lb) v.label.setText(lb).setColor(on ? "#8fd0ff" : "#e8dcc0");
        }
        v.g.lineStyle(1.5, 0x60b0ff, on ? 0.3 + 0.2 * Math.sin(t * 2) : 0.12).strokeCircle(f.x, f.y, WELL.radius);
        if (on && Math.random() < dt * 6 && this.heroCanSee(f.x, f.y)) this.ember(f.x + (Math.random() - 0.5) * 14, f.y - 12, 0x7fc8ff, 26);
      } else if (f.kind === "fountain") {
        const k = f.v / ROOMS.fountain.capacity;
        v.img.setTexture(f.v > 15 ? "fountain" : "fountain_dry");
        v.glow.setAlpha((0.25 + 0.5 * k) * (0.85 + 0.15 * Math.sin(t * 3)));
        if (f.v > 15) {
          v.g.lineStyle(1.5, 0x80d0ff, 0.25 + 0.15 * Math.sin(t * 2)).strokeCircle(f.x, f.y, ROOMS.fountain.radius);
          v.g.fillStyle(0x60b0ff, 0.05).fillCircle(f.x, f.y, ROOMS.fountain.radius);
          if (Math.random() < dt * 10 && this.heroCanSee(f.x, f.y)) {
            const d = this.add.image(f.x + (Math.random() - 0.5) * 10, f.y - 34, "spark").setTint(0x9fd8ff).setDepth(13).setScale(0.45);
            this.tweens.add({ targets: d, x: d.x + (Math.random() - 0.5) * 36, y: f.y - 8, alpha: 0.2, duration: 420, ease: "Quad.easeIn", onComplete: () => d.destroy() });
          }
        }
      } else if (f.kind === "altar" && f.v >= 1 && f.v < 2) {
        // Épreuve en cours : cercle rouge et temps restant
        const k = f.v - 1;
        v.img.setTexture("altar");
        v.glow.setVisible(true).setTint(0xff4040).setAlpha(0.6 + 0.3 * Math.sin(t * 8));
        v.g.lineStyle(3, 0xff4040, 0.8).beginPath();
        v.g.arc(f.x, f.y, TRIAL.ring, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); v.g.strokePath();
      } else if (f.kind === "altar") {
        const used = f.v >= 1;
        v.img.setTexture(used ? "altar_used" : "altar");
        v.glow.setVisible(!used).setAlpha(0.45 + 0.3 * Math.sin(t * 2.2));
        if (!used) {
          const R = ROOMS.altar.radius;
          v.g.lineStyle(1.5, 0xc070ff, 0.35 + 0.2 * Math.sin(t * 3));
          for (let i = 0; i < 8; i++) { v.g.beginPath(); v.g.arc(f.x, f.y + 8, R, t * 0.6 + i * Math.PI / 4, t * 0.6 + i * Math.PI / 4 + 0.45); v.g.strokePath(); }
          if (Math.random() < dt * 5 && this.heroCanSee(f.x, f.y)) this.ember(f.x, f.y - 20, 0xc070ff, 30);
        }
      } else if (f.kind === "library" || f.kind === "forge") {
        // Grimoire / enclume : utilisable une fois par héros (anneau de progression pour soi)
        const lib = f.kind === "library", RD = ROOMS[f.kind as "library" | "forge"], R = RD.radius;
        const meP = s.players.get(this.me);
        const done = this.role === "hero" && meP && (lib ? (meP.usedRooms & 1) : ((meP.usedRooms & 2) || meP.wl >= 2));
        const col = lib ? 0xb080ff : 0xff9040;
        v.img.setAlpha(done ? 0.55 : 1);
        v.glow.setAlpha(done ? 0.15 : 0.4 + 0.25 * Math.sin(t * (lib ? 2 : 5)));
        if (!done) {
          v.g.lineStyle(1.5, col, 0.35 + 0.15 * Math.sin(t * 3)).strokeCircle(f.x, f.y, R);
          v.g.fillStyle(col, 0.05).fillCircle(f.x, f.y, R);
          const near = this.role === "hero" && meP?.alive && Math.hypot(this.pred.x - f.x, this.pred.y - f.y) < R;
          const k = near ? Math.min(1, (this.roomProg.get(id) ?? 0) + dt / RD.activate) : 0;
          this.roomProg.set(id, k);
          if (k > 0) {
            v.g.lineStyle(4, 0xffffff, 0.85).beginPath();
            v.g.arc(f.x, f.y - 6, 30, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); v.g.strokePath();
          }
          if (this.heroCanSee(f.x, f.y) && Math.random() < dt * (lib ? 5 : 9)) {
            if (lib) this.ember(f.x, f.y - 24, 0xc090ff, 36);
            else this.sparks(f.x + 4, f.y - 12, 0, -1, 0xffb040, 2, 120);
          }
        }
      } else if (f.kind === "lever") {
        // Levier : manette qui bascule ; tant qu'il n'est pas actionné, une lueur dorée perce le brouillard
        const pulled = f.v >= 2, R = ROOMS.lever.radius, k = pulled ? 1 : Math.min(1, f.v);
        const a = -0.9 + 1.8 * k, hx = f.x, hy = f.y + 6;
        v.g.setDepth(12.5);
        // levier PixelLab : la manette bascule image par image (rune rose, puis cyan une fois actionné)
        const lk = objAnimKey(this, "lever", pulled ? 6 : k <= 0 ? 0 : 1 + Math.min(4, Math.round(k * 4)), [0, 1, 2, 3, 4, 5, 6]);
        if (lk) { if (v.img.texture.key !== lk) v.img.setTexture(lk); }
        else {
          v.g.lineStyle(4, 0x2a2430, 1).lineBetween(hx, hy, hx + Math.sin(a) * 26, hy - Math.cos(a) * 26);
          v.g.lineStyle(2, 0xb8b0c0, 1).lineBetween(hx, hy, hx + Math.sin(a) * 25, hy - Math.cos(a) * 25);
          v.g.fillStyle(pulled ? 0x60e080 : 0xe04040, 1).fillCircle(hx + Math.sin(a) * 26, hy - Math.cos(a) * 26, 5);
        }
        v.glow.setDepth(pulled ? 11 : 51).setTint(pulled ? 0x60e080 : 0xffd040)
          .setAlpha(pulled ? 0.25 : 0.35 + 0.25 * Math.sin(t * 3)).setScale(pulled ? 1.6 : 2.6 + 0.3 * Math.sin(t * 3));
        if (pulled) {
          // chaînes des héros (6 s près du levier) et sabotage du Maître (4 s, annoncé)
          const ch = f.chain ?? 0, sb = f.sab ?? 0;
          if (ch >= 1) {
            v.g.lineStyle(3, 0xc8d0dc, 0.95);
            for (let i = 0; i < 4; i++) { const ca = i * Math.PI / 2 + 0.4; v.g.strokeEllipse(f.x + Math.cos(ca) * 12, f.y - 2 + Math.sin(ca) * 8, 9, 6); }
            v.g.lineStyle(2, 0x9aa4b4, 0.8).strokeCircle(f.x, f.y - 2, 15);
          } else if (ch > 0) {
            v.g.lineStyle(4, 0x000000, 0.45).strokeCircle(f.x, f.y - 6, CHAINS.radius);
            v.g.lineStyle(3, 0xc8d0dc, 0.9).beginPath();
            v.g.arc(f.x, f.y - 6, CHAINS.radius, -Math.PI / 2, -Math.PI / 2 + ch * Math.PI * 2); v.g.strokePath();
          }
          if (sb > 0) {
            const fl = 0.6 + 0.4 * Math.sin(t * 14);
            v.g.lineStyle(2, 0xff4030, 0.5 * fl).strokeCircle(f.x, f.y, SPELLS.sabotage.guard);
            v.g.lineStyle(5, 0x000000, 0.5).strokeCircle(f.x, f.y - 6, 38);
            v.g.lineStyle(4, 0xff4030, 0.95).beginPath();
            v.g.arc(f.x, f.y - 6, 38, -Math.PI / 2, -Math.PI / 2 + Math.min(1, sb) * Math.PI * 2); v.g.strokePath();
            v.glow.setTint(0xff4030).setAlpha(0.4 + 0.3 * fl).setDepth(51).setScale(2.4);
          }
          // camp : on y dépense ses points de compétence
          if (this.role === "hero" && this.state?.players?.get(this.me)?.picks > 0) v.g.lineStyle(1.5, 0xc9a0ff, 0.25 + 0.1 * Math.sin(t * 2)).strokeCircle(f.x, f.y, CAMP.leverRadius);
        }
        if (!pulled) {
          v.g.lineStyle(1.5, 0xffd040, 0.3 + 0.15 * Math.sin(t * 2.5)).strokeCircle(f.x, f.y, R);
          if (f.v > 0) {
            v.g.lineStyle(5, 0x000000, 0.5).strokeCircle(f.x, f.y - 6, 34);
            v.g.lineStyle(4, 0xffd040, 0.9).beginPath();
            v.g.arc(f.x, f.y - 6, 34, -Math.PI / 2, -Math.PI / 2 + Math.min(1, f.v) * Math.PI * 2); v.g.strokePath();
          }
        }
      } else if (f.kind === "prison") {
        const freed = f.v >= 2, R = ROOMS.prison.radius;
        v.img.setAlpha(freed ? 0.5 : 1);
        v.deco[0]?.setVisible(!freed);
        v.glow.setVisible(!freed).setAlpha(0.3 + 0.1 * Math.sin(t * 2));
        if (!freed) {
          v.g.lineStyle(1.5, 0xc0d8f0, 0.3 + 0.15 * Math.sin(t * 2.5)).strokeCircle(f.x, f.y, R);
          if (f.v > 0) {
            v.g.lineStyle(5, 0x000000, 0.5).strokeCircle(f.x, f.y - 6, 34);
            v.g.lineStyle(4, 0x80f0a0, 0.9).beginPath();
            v.g.arc(f.x, f.y - 6, 34, -Math.PI / 2, -Math.PI / 2 + Math.min(1, f.v) * Math.PI * 2); v.g.strokePath();
          }
        }
      } else {
        v.glow.setAlpha(0.3 + 0.1 * Math.sin(t * 1.7));
        if (Math.random() < dt * 3 && this.heroCanSee(f.x, f.y)) {
          const sp = this.add.image(f.x + (Math.random() - 0.5) * 60, f.y + (Math.random() - 0.5) * 30, "spark").setTint(0xfff2b0).setDepth(13).setBlendMode(Phaser.BlendModes.ADD).setScale(0.2);
          this.tweens.add({ targets: sp, scale: 0.7, alpha: 0, duration: 500, onComplete: () => sp.destroy() });
        }
      }
    });
  }

  /** Mur de flammes : crépite (avertissement) puis crache des flammes sur ses 3 cases. */
  updateFlameView(img: Phaser.GameObjects.Image, t: any, dt: number) {
    const visible = this.heroCanSee(t.x, t.y);
    img.setVisible(visible);
    if (!visible) return;
    const arming = t.st === TST.ARMING, active = t.st === TST.ACTIVE;
    img.setTint(arming ? (Math.floor(this.time.now / 90) % 2 ? 0xff9050 : 0xffd0a0) : active ? 0xffc080 : 0xffffff);
    if (!arming && !active) return;
    const n = Math.max(1, Math.round(dt * (active ? 110 : 18)));
    for (let i = 0; i < n; i++) {
      const along = (Math.random() * 2 - 1) * FLAMES.halfLen * 0.95;
      const x = t.x + (t.dir === 0 ? along : (Math.random() - 0.5) * 10);
      const y = t.y + (t.dir === 0 ? (Math.random() - 0.5) * 10 : along);
      if (!this.grid!.isFloorAt(x, y)) continue;
      const f = this.add.image(x, y, active ? "flame" : "spark").setDepth(26).setBlendMode(Phaser.BlendModes.ADD)
        .setScale(active ? 0.8 + Math.random() * 0.8 : 0.5).setTint(active ? 0xffffff : 0xff8030);
      this.tweens.add({
        targets: f, y: y - (active ? 22 + Math.random() * 18 : 10), alpha: 0, scale: active ? 0.3 : 0.1,
        duration: active ? 300 + Math.random() * 200 : 400, onComplete: () => f.destroy(),
      });
    }
  }

  updateHeart(dt: number) {
    const h = this.state.heart;
    if (!this.heartImg || !h) return;
    const beat = 1.3 * (1 + Math.sin(this.time.now / 180) * 0.04);
    this.heartImg.setScale(beat);
    // cœur PixelLab : il bat (image animée calée sur la pulsation)
    const hk = objAnimKey(this, "heart", this.time.now / 1131 * 4, [0, 1, 2, 1]);
    if (hk && this.heartImg.texture.key !== hk) this.heartImg.setTexture(hk);
    if (h.hp < this.heartLastHp) this.heartFlash = this.time.now + 70;
    if (this.time.now < this.heartFlash) this.heartImg.setTintFill(0xffffff); else this.heartImg.clearTint();
    this.heartLastHp = h.hp;
    // le cœur se voit de toute sa chambre (09/12 : la nef fait 21 cases, plus que la lanterne)
    const pm = this.state.players.get(this.me), inHall = !!pm && h.rw > 0 && tileInRect(Math.floor(pm.x / TILE), Math.floor(pm.y / TILE), { x: h.rx, y: h.ry, w: h.rw, h: h.rh }, 1);
    this.heartImg.setVisible(this.heroCanSee(h.x, h.y) || this.role !== "hero" || inHall);
    if (this.heartGlow) {
      this.heartGlow.setVisible(this.heartImg.visible).setAlpha(0.55 + Math.sin(this.time.now / 180) * 0.25);
      let shielded = false;
      this.state.monsters?.forEach((m: any) => { if (isBoss(m.kind)) shielded = true; });
      this.heartGlow.setTint(shielded ? 0x60b0ff : 0xff3050);
    }
    // Onde de choc qui se charge (télégraphe)
    this.heartRing.clear();
    let bossUp = false;
    this.state.monsters?.forEach((m: any) => { if (isBoss(m.kind)) bossUp = true; });
    if (bossUp) {
      // bouclier du Gardien : bulle bleutée qui ondule
      const t = this.time.now / 1000;
      const r = GAME.heartRadius + 18 + Math.sin(t * 3) * 2;
      this.heartRing.fillStyle(0x60b8ff, 0.12).fillCircle(h.x, h.y, r);
      this.heartRing.lineStyle(2, 0x9fd8ff, 0.55 + Math.sin(t * 5) * 0.2).strokeCircle(h.x, h.y, r);
      for (let i = 0; i < 6; i++) {
        const a = t * 1.2 + i * Math.PI / 3;
        this.heartRing.lineStyle(2, 0xd0f0ff, 0.5).beginPath();
        this.heartRing.arc(h.x, h.y, r, a, a + 0.35); this.heartRing.strokePath();
      }
    }
    if (this.state.phase === "run" && h.pulse < GAME.heartPulseEvery - 0.05) {
      const prog = 1 - h.pulse / GAME.heartPulseEvery;
      this.heartRing.lineStyle(2, 0xff3050, 0.2 + 0.5 * prog);
      this.heartRing.strokeCircle(h.x, h.y, GAME.heartPulseRange);
      this.heartRing.fillStyle(0xff2040, 0.05 + 0.18 * prog * prog);
      this.heartRing.fillCircle(h.x, h.y, GAME.heartPulseRange * prog);
    }
    void dt;
  }

  // ── Éclairage du donjon (09/12) : le même champ de lumière que la vue des héros ─────────
  lightField?: LightField;
  private lightKey = "";
  lightVeil?: Phaser.GameObjects.Image;
  private lightSeen = "";
  /** Ténèbres du Maître, lissées (0 → 1) : les torches s'éteignent vite et se rallument plus doucement. */
  darkK = 0;
  private hudH = 0; private hudHAt = -1e9;
  /** Feux du lieu : torches et braseros (soufflés par les Ténèbres), cristaux et champignons (lueurs naturelles). */
  torchList(): TorchLight[] {
    return this.torchGlows.map((g) => {
      const fire = (g as any).fire !== false, big = g.scaleX >= 2;
      return { x: g.x, y: g.y, color: g.tintTopLeft, fire, r: fire ? (big ? 5 : 4.2) : 2.2 + g.scaleX * 0.5, k: fire ? (big ? 0.85 : 0.75) : 0.3 + 0.25 * g.alpha };
    });
  }
  /** Champ de lumière du niveau en cours (créé à la demande, partagé par les deux vues). */
  lighting(): LightField | undefined {
    if (!this.grid) return undefined;
    if (this.lightKey !== this.mapKey || !this.lightField) {
      this.lightKey = this.mapKey;
      this.lightField = buildLightField(this.grid, TILE, this.torchList(), lightLook(this.biome));
      this.lightSeen = "";
    }
    this.lightField.grid = this.grid;
    return this.lightField;
  }
  /**
   * Vue de dessus (Maître, héros hors FPS) : le champ de lumière devient un voile multiplié sur la carte.
   * Loin des feux le donjon reste lisible mais plus sombre ; près d'eux il prend leur couleur.
   * Sous les Ténèbres, les torches s'éteignent et le voile s'assombrit : le Maître voit son sort agir.
   */
  updateLighting(dt: number) {
    const to = (this.state?.dark ?? 0) > 0 ? 1 : 0;
    this.darkK += Math.max(-dt / DARK.fade, Math.min(dt / (DARK.fade * 0.5), to - this.darkK));
    if (this.fxp) this.fxp.toon.dark = this.darkK;
    const lf = this.mapKey ? this.lighting() : undefined;
    if (!lf || this.fps.active || this.dm3d.on) { this.lightVeil?.setVisible(false); return; }
    lf.beginFrame();
    lf.bake(1 - this.darkK * (1 - DARK.torchLeft));
    const amb = Math.round((1 - DARK.dmDim * this.darkK) * 50) / 50;
    const seen = `${lf.version}:${amb}`;
    const key = "lightveil";
    let tex = this.textures.exists(key) ? this.textures.get(key) as Phaser.Textures.CanvasTexture : null;
    if (tex && (tex.width !== lf.w || tex.height !== lf.h)) { this.lightVeil?.destroy(); this.lightVeil = undefined; this.textures.remove(key); tex = null; }
    if (!tex) { tex = this.textures.createCanvas(key, lf.w, lf.h)!; this.lightSeen = ""; }
    if (!this.lightVeil) this.lightVeil = this.add.image(0, 0, key).setOrigin(0).setScale(TILE / LR).setDepth(39).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.lightVeil.setVisible(true);
    if (seen === this.lightSeen) return;
    this.lightSeen = seen;
    const im = tex.context.createImageData(lf.w, lf.h), d = im.data, src = lf.out;
    const A = VEIL.ambient * amb * 255, G = VEIL.gain * LIGHT_MAX;
    for (let i = 0; i < d.length; i += 4) {
      const r = A + src[i] * G, g = A + src[i + 1] * G, b = A + src[i + 2] * G;
      d[i] = r > 255 ? 255 : r; d[i + 1] = g > 255 ? 255 : g; d[i + 2] = b > 255 ? 255 : b; d[i + 3] = 255;
    }
    tex.context.putImageData(im, 0, 0);
    tex.refresh();
  }

  // ── Brouillard de guerre (héros uniquement) ──────────────────
  updateFog() {
    if (!this.fog) return;
    this.fogRim?.setVisible(this.role === "hero");
    if (this.role !== "hero") { this.fog.setVisible(false); return; }
    this.fog.setVisible(true);
    this.fog.clear();
    this.fog.fill(0x040306, 0.96);
    this.lightImg.setScale(this.visionK / FOG_K);
    this.state.players.forEach((p: any, id: string) => {
      if (!isTeam(p)) return;
      if (!p.alive && id !== this.me) return;
      const v = this.heroes.get(id);
      if (!v) return;
      this.fog!.erase(this.lightImg, v.rx / FOG_K, v.ry / FOG_K);
    });
  }

  // ── Surcouche du Maître du Donjon ────────────────────────────
  drawOverlay() {
    const g = this.overlay;
    g.clear();
    this.ghost?.setVisible(false);
    this.whyEl?.classList.remove("on");
    this.hover = null;
    if (this.role !== "dm") return;
    const s = this.state;
    const run = s.phase === "run";
    // Zone de vision des héros = zone interdite pour les apparitions
    s.players.forEach((p: any, id: string) => {
      if (!isTeam(p) || !p.alive) return;
      const v = this.heroes.get(id);
      const x = v ? v.rx : p.x, y = v ? v.ry : p.y;
      if (run) {
        // la zone interdite suit l'outil tenu (piège : 4 cases ; monstre : leur vue) et ressort quand on tient quelque chose
        const R = this.heroMinDist(p), held = !!this.tool && this.tool.a !== "order" && this.tool.a !== "spell";
        g.fillStyle(0xff3030, held ? 0.13 : 0.07).fillCircle(x, y, R);
        g.lineStyle(held ? 2 : 1.5, 0xff5050, held ? 0.75 : 0.5).strokeCircle(x, y, R);
      }
    });
    if (this.entrance) {
      const e = this.entrance;
      g.fillStyle(0x3080ff, 0.1).fillRect((e.x - 1) * TILE, (e.y - 1) * TILE, (e.w + 2) * TILE, (e.h + 2) * TILE);
      g.lineStyle(2, 0x60a0ff, 0.5).strokeRect((e.x - 1) * TILE, (e.y - 1) * TILE, (e.w + 2) * TILE, (e.h + 2) * TILE);
    }
    // Pièges : zone de déclenchement
    s.traps.forEach((t: any) => {
      if (t.kind === "flames") {
        const hx = t.dir === 0 ? FLAMES.halfLen : FLAMES.halfWidth, hy = t.dir === 0 ? FLAMES.halfWidth : FLAMES.halfLen;
        g.lineStyle(1, 0xff8040, 0.45).strokeRect(t.x - hx, t.y - hy, hx * 2, hy * 2);
      } else g.lineStyle(1, 0xffd060, 0.35).strokeCircle(t.x, t.y, TRAPS[t.kind as TrapKind].radius + HERO.radius);
    });

    if (this.tool?.a === "order" && !bossOf(s)) this.setTool(null);
    if (this.tool?.a === "move" && !s.traps.has(this.tool.id)) this.setTool(null);   // le piège tenu a disparu
    if (this.tool?.a === "throw") {
      // caisse dans la main : portée du lancer, arc de la trajectoire et zone d'impact
      const pr = s.props?.get(this.tool.id);
      if (!pr) { this.setTool(null); return; }
      const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
      const why = this.placementError(wp.x, wp.y), col = why ? 0xff4040 : 0x50ff80;
      this.showWhy(wp.x, wp.y, why);
      const B = pr.kind === "barrel" ? CRATE.barrel : CRATE.crate;
      g.lineStyle(1.5, 0xc9a0ff, 0.4).strokeCircle(pr.x, pr.y, CRATE.range);
      const d = Math.hypot(wp.x - pr.x, wp.y - pr.y), n = Math.max(4, Math.floor(d / 16));
      for (let i = 1; i < n; i++) {
        const t = i / n, h = Math.sin(t * Math.PI) * Math.min(90, 30 + d * 0.25);
        g.fillStyle(col, 0.7).fillCircle(pr.x + (wp.x - pr.x) * t, pr.y + (wp.y - pr.y) * t - h, 2.2);
      }
      g.lineStyle(2, col, 0.9).strokeCircle(wp.x, wp.y, B.radius);
      g.fillStyle(col, 0.18).fillCircle(wp.x, wp.y, B.radius);
      return;
    }
    if (!this.tool) { this.updateHover(g); return; }
    const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const why = this.placementError(wp.x, wp.y);
    const col = why ? 0xff4040 : 0x50ff80;
    const trapTool = this.tool.a === "trap" || this.tool.a === "move";
    this.showWhy(wp.x, wp.y, why);
    if (!["order", "spell", "herse", "annex"].includes(this.tool.a)) {
      // le cœur : rien ne se pose tout contre lui
      const hr = GAME.heartRadius + 24;
      g.fillStyle(0xff3030, 0.1).fillCircle(s.heart.x, s.heart.y, hr);
      g.lineStyle(1.5, 0xff5050, 0.6).strokeCircle(s.heart.x, s.heart.y, hr);
    }
    if (this.tool.a === "move") {
      // fil entre l'ancien emplacement et la main
      const o = s.traps.get(this.tool.id);
      g.lineStyle(1.5, 0xc9a0ff, 0.45).lineBetween(o.x, o.y, wp.x, wp.y);
      g.lineStyle(1.5, 0xc9a0ff, 0.7).strokeRect(o.x - 15, o.y - 15, 30, 30);
    }
    if (this.tool.a === "order") {
      // Ordre au boss : portée autour de lui, trajectoire et point visé
      const b = bossOf(s), k = Number(this.tool.k);
      const R = BOSS_ORDER_RANGE * (b.kind === "lich" && k === 1 ? 1.2 : 1);
      g.lineStyle(2, 0xff5070, 0.5).strokeCircle(b.x, b.y, R);
      g.fillStyle(0xff3050, 0.05).fillCircle(b.x, b.y, R);
      g.lineStyle(2, col, 0.8).lineBetween(b.x, b.y, wp.x, wp.y);
      const rr = b.kind === "spider" ? (k === 0 ? SPIDER.leap.radius : SPIDER.web.radius) : b.kind === "lich" ? (k === 1 ? 22 : 30) : 34;
      g.lineStyle(2, col, 0.9).strokeCircle(wp.x, wp.y, rr);
      g.fillStyle(col, 0.18).fillCircle(wp.x, wp.y, rr);
      return;
    }
    let x = wp.x, y = wp.y, r = 14;
    if (this.tool.a === "mimic") {
      // tous les coffres piégeables sont entourés ; celui visé s'ouvre sur ses dents
      s.pickups.forEach((p: any, id: string) => {
        if (p.kind !== "potion" && p.kind !== "orb" && p.kind !== "item" && !this.mimicIds.has(id)) g.lineStyle(1.5, 0xc9a0ff, 0.5 + 0.2 * Math.sin(this.time.now / 200)).strokeCircle(p.x, p.y, 20);
      });
      const c = this.chestAt(x, y);
      if (c) { g.lineStyle(2, col, 0.9).strokeCircle(c.x, c.y, 22); g.fillStyle(col, 0.18).fillCircle(c.x, c.y, 22); this.showGhost("mon_mimic", c.x, c.y - 4, !!why); }
      return;
    }
    if (this.tool.a === "champ") {
      // champion : son rayon de garde (il se réveille quand un héros y entre à vue)
      x = (Math.floor(x / TILE) + 0.5) * TILE; y = (Math.floor(y / TILE) + 0.5) * TILE;
      const k = this.tool.k as ChampKind, info = CHAMP_INFO[k];
      g.lineStyle(1.5, info.tint, 0.5).strokeCircle(x, y, MONSTERS[k].aggro);
      g.fillStyle(info.tint, 0.05).fillCircle(x, y, MONSTERS[k].aggro);
      r = MONSTERS[k].radius + 6; g.lineStyle(2, col, 0.9).strokeCircle(x, y, r);
      this.showGhost(`mon_${k}`, x, y - 8, !!why);
      if (this.ghost) this.ghost.setScale(info.scale);
    } else if (this.tool.a === "fist") {
      if (this.tool.k === "punch") {
        r = FIST.punch.radius;
        g.lineStyle(2, why ? col : 0xd8a0ff, 0.9).strokeCircle(x, y, r);
        g.fillStyle(why ? col : 0x9a6cff, 0.12).fillCircle(x, y, r);
      } else {
        // Claque : le couloir balayé suit le geste de la souris
        const S = FIST.smack, dx = this.swipe.x, dy = this.swipe.y, w = S.radius * 0.7;
        const sx = x - dx * S.radius * 0.6, sy = y - dy * S.radius * 0.6, ex = sx + dx * S.len, ey = sy + dy * S.len;
        const c = why ? col : 0xffb0d0;
        g.fillStyle(c, 0.12).fillPoints([{ x: sx - dy * w, y: sy + dx * w }, { x: ex - dy * w, y: ey + dx * w }, { x: ex + dy * w, y: ey - dx * w }, { x: sx + dy * w, y: sy - dx * w }], true);
        g.lineStyle(2, c, 0.9).lineBetween(sx - dy * w, sy + dx * w, ex - dy * w, ey + dx * w).lineBetween(sx + dy * w, sy - dx * w, ex + dy * w, ey - dx * w);
        g.fillStyle(c, 0.9).fillTriangle(ex + dx * 16, ey + dy * 16, ex - dy * 12, ey + dx * 12, ex + dy * 12, ey - dx * 12);
        r = 10;
      }
    } else if (this.tool.a === "spell") {
      if (this.tool.k === "rocks" || this.tool.k === "freeze" || this.tool.k === "gust") {
        r = SPELLS[this.tool.k].radius;
        g.lineStyle(2, why ? col : this.tool.k === "freeze" ? 0x9fdcff : this.tool.k === "gust" ? 0xe0e8f0 : col, 0.9).strokeCircle(x, y, r);
        if (this.tool.k === "gust" && !why) for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          g.lineStyle(2, 0xe0e8f0, 0.6).lineBetween(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, x + Math.cos(a) * r * 1.25, y + Math.sin(a) * r * 1.25);
        }
      }
      else if (this.tool.k === "curse") {
        const h = this.curseTarget(x, y);
        if (h) { x = h.x; y = h.y; }
        r = 22; g.lineStyle(2, why ? col : 0xc070ff, 0.9).strokeCircle(x, y, r + 4);
      } else if (this.tool.k === "sabotage") {
        const lv = this.leverTarget(x, y);
        if (lv) { x = lv.x; y = lv.y; }
        r = SPELLS.sabotage.guard; g.lineStyle(2, why ? col : 0xff5040, 0.9).strokeCircle(x, y, r);
        g.fillStyle(why ? col : 0xff5040, 0.08).fillCircle(x, y, r);
      } else { r = 10; }
    } else if (trapTool && this.tool.k === "flames") {
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      x = (tx + 0.5) * TILE; y = (ty + 0.5) * TILE;
      const d = this.grid && this.grid.isFloor(tx, ty) ? flameDir(this.grid, tx, ty) : 0;
      const hx = d === 0 ? FLAMES.halfLen : FLAMES.halfWidth, hy = d === 0 ? FLAMES.halfWidth : FLAMES.halfLen;
      g.lineStyle(2, col, 0.9).strokeRect(x - hx, y - hy, hx * 2, hy * 2);
      g.fillStyle(col, 0.2).fillRect(x - hx, y - hy, hx * 2, hy * 2);
      this.showGhost("flames_grate", x, y, !!why, d === 1 ? 90 : 0);
      return;
    } else if (trapTool) {
      x = (Math.floor(x / TILE) + 0.5) * TILE; y = (Math.floor(y / TILE) + 0.5) * TILE;
      g.lineStyle(2, col, 0.9).strokeRect(x - 14, y - 14, 28, 28);
      this.showGhost(this.tool.k === "pit" ? "pit_closed" : "spikes_idle", x, y, !!why);
    } else if (this.tool.a === "wave" && s.phase === "run" && !!s.assault) {
      // assaut final : la meute devient une horde de squelettes qui charge les héros
      r = 22; g.lineStyle(2, col, 0.9).strokeCircle(x, y, r + 4);
      this.showGhost("mon_" + ASSAULT.rushKind, x, y, !!why);
    } else if (this.tool.a === "wave") {
      // meute : terrier, et zone interdite autour de la porte (trop près pour que les héros réagissent)
      r = 22; g.lineStyle(2, col, 0.9).strokeCircle(x, y, r + 4);
      g.lineStyle(2, 0xff9060, 0.5).strokeCircle(s.exitX, s.exitY, 3 * TILE);
      const d = this.exitDistAt(x, y);
      if (d >= 0) {
        // trajet des pillards jusqu'à la porte (en suivant le champ de distances)
        let tx = Math.floor(x / TILE), ty = Math.floor(y / TILE), n = 0;
        g.fillStyle(why ? 0xff6060 : 0xffb060, 0.55);
        while (this.exitDist && this.exitDist[ty * this.grid!.w + tx] > 0 && n++ < 200) {
          let best = this.exitDist[ty * this.grid!.w + tx], bx = tx, by = ty;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = this.exitDist[(ty + dy) * this.grid!.w + tx + dx]; if (v >= 0 && v < best) { best = v; bx = tx + dx; by = ty + dy; } }
          if (bx === tx && by === ty) break;
          tx = bx; ty = by;
          if (n % 2 === 0) g.fillCircle((tx + 0.5) * TILE, (ty + 0.5) * TILE, 3);
        }
      }
      this.showGhost("mon_scout", x, y, !!why);
    } else if (this.tool.a === "lair") {
      // repaire : posé au centre de la tuile ; écart minimal autour des autres repaires
      x = (Math.floor(x / TILE) + 0.5) * TILE; y = (Math.floor(y / TILE) + 0.5) * TILE;
      s.monsters.forEach((m: any) => { if (m.kind === "lair") g.lineStyle(1.5, LAIR_TINT[m.sub] ?? 0xffffff, 0.35).strokeCircle(m.x, m.y, LAIR.minGap); });
      r = 22; g.lineStyle(2, col, 0.9).strokeCircle(x, y, r + 2);
      this.showGhost(`lair_${this.tool.k}`, x, y - 4, !!why);
    }
    g.fillStyle(col, 0.2).fillCircle(x, y, r);
  }

  /** Aperçu translucide de ce que la main s'apprête à poser. */
  showGhost(key: string, x: number, y: number, bad: boolean, angle = 0) {
    if (!this.ghost) this.ghost = this.add.image(x, y, key).setDepth(58);
    const bob = Math.sin(this.time.now / 160) * 1.5;
    this.ghost.setTexture(key).setPosition(x, y - 3 + bob).setAngle(angle).setVisible(true).setScale(1)
      .setAlpha(bad ? 0.4 : 0.7).setTint(bad ? 0xff7070 : 0xffffff);
  }

  /** Main vide : ce qu'elle survole (monstre à gifler, piège à saisir), surligné. */
  updateHover(g: Phaser.GameObjects.Graphics) {
    const s = this.state;
    if (this.dragging || this.possessed || (s.phase !== "prep" && s.phase !== "run")) return;
    const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const best: { h: GameScene["hover"]; d: number } = { h: null, d: Infinity };
    if (s.phase === "run") s.monsters.forEach((m: any, id: string) => {
      const v = this.monsters.get(id);
      if (!v || isBoss(m.kind) || m.kind === "lair") return;
      const r = MONSTERS[m.kind as MonsterKind].radius + 10, d = Math.hypot(v.rx - wp.x, v.ry - wp.y);
      if (d < r && d < best.d) { best.d = d; best.h = { t: "mon", id, x: v.rx, y: v.ry, r }; }
    });
    // caisses et tonneaux au sol : la main peut les saisir (une fois les portes ouvertes)
    if (s.phase === "run") s.props?.forEach((pr: any, id: string) => {
      if (pr.st !== 0 || pr.kind === "urn" || pr.kind === "candle") return;   // urnes et chandeliers ne se lancent pas
      const d = Math.hypot(pr.x - wp.x, pr.y - wp.y);
      if (d < 16 && d < best.d) { best.d = d; best.h = { t: "prop", id, x: pr.x, y: pr.y, r: 16 }; }
    });
    if (!best.h) s.traps.forEach((t: any, id: string) => {
      const d = Math.max(Math.abs(t.x - wp.x), Math.abs(t.y - wp.y));
      if (d < HAND.grabRadius && d < best.d) { best.d = d; best.h = { t: "trap", id, x: t.x, y: t.y, r: 16 }; }
    });
    const h = this.hover = best.h;
    if (!h) return;
    const pu = 0.5 + 0.5 * Math.sin(this.time.now / 140);
    if (h.t === "trap" || h.t === "prop") {
      // coins de saisie autour du piège (ou de la caisse)
      const a = 15 + pu * 2.5, c = 7;
      g.lineStyle(2, 0xe0b0ff, 0.95);
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        g.beginPath();
        g.moveTo(h.x + sx * a, h.y + sy * (a - c)); g.lineTo(h.x + sx * a, h.y + sy * a); g.lineTo(h.x + sx * (a - c), h.y + sy * a);
        g.strokePath();
      }
    } else {
      const ready = (s.monsters.get(h.id)?.haste ?? 0) <= 0;
      g.lineStyle(2, ready ? 0xffb060 : 0x8a8a8a, 0.5 + 0.4 * pu).strokeCircle(h.x, h.y, h.r + pu * 2);
    }
  }

  /** Clic de la main vide : saisit le piège survolé ou gifle le monstre survolé. Vrai si le clic est consommé. */
  /** Herse la plus proche du point (1,5 case), ou null. */
  /** Puits de mana pas encore exploité sous le curseur (ou null). */
  wellNear(x: number, y: number): string | null {
    let best: string | null = null, bd: number = WELL.radius;
    this.state.features?.forEach((f: any, id: string) => { if (f.kind !== "well" || f.v >= 1) return; const d = Math.hypot(f.x - x, f.y - y); if (d < bd) { bd = d; best = id; } });
    return best;
  }
  sluiceNear(x: number, y: number): string | null {
    let best: string | null = null, bd = 1.5 * TILE;
    this.state.sluices?.forEach((z: any, id: string) => { const d = Math.hypot(z.x - x, z.y - y); if (d < bd) { bd = d; best = id; } });
    return best;
  }

  private chokeCache = { k: "", v: [] as { tx: number; ty: number }[] };
  chokeList() {
    const k = this.state.rg?.chokes ?? "";
    if (k !== this.chokeCache.k) this.chokeCache = { k, v: k ? k.split(";").map((p: string) => { const [tx, ty] = p.split(",").map(Number); return { tx, ty }; }) : [] };
    return this.chokeCache.v;
  }
  herseNear(x: number, y: number): string | null {
    let best: string | null = null, bd = 1.5 * TILE;
    this.state.herses?.forEach((hz: any, id: string) => { const d = Math.hypot(hz.x - x, hz.y - y); if (d < bd) { bd = d; best = id; } });
    return best;
  }

  handClick(p: Phaser.Input.Pointer): boolean {
    const s = this.state, h = this.hover;
    // main vide sur une herse (en partie) : on l'abaisse
    if (s.phase === "run" && this.room) {
      const wp0 = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
      const hz = this.herseNear(wp0.x, wp0.y);
      if (hz && (!h || h.t !== "prop")) { this.room.send("dm", { a: "hlower", id: hz, x: wp0.x, y: wp0.y }); this.onHand("place"); return true; }
      const sl = this.sluiceNear(wp0.x, wp0.y);
      const wl = this.wellNear(wp0.x, wp0.y);
      if (wl && (!h || h.t !== "prop")) { this.room.send("dm", { a: "well", id: wl, x: wp0.x, y: wp0.y }); this.onHand("place"); return true; }
      if (sl && (!h || h.t !== "prop")) { this.room.send("dm", { a: "sluice", id: sl, x: wp0.x, y: wp0.y }); this.onHand("place"); return true; }
    }
    if (s.phase === "prep" && this.room) {
      const wp0 = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
      const wl = this.wellNear(wp0.x, wp0.y);
      if (wl) { this.room.send("dm", { a: "well", id: wl, x: wp0.x, y: wp0.y }); this.onHand("place"); return true; }
    }
    if (!h || !this.room) return false;
    if (h.t === "trap") {
      const t = s.traps.get(h.id);
      if (!t) return false;
      if (t.st === TST.ARMING || t.st === TST.ACTIVE) { this.onError("Ce piège est en train de se déclencher."); return true; }
      this.setTool({ a: "move", k: t.kind, label: TRAPS[t.kind as TrapKind].name, key: "", id: h.id });
      this.onHand("grab");
      play("grab");
      return true;
    }
    if (h.t === "prop") {
      const pr = s.props?.get(h.id);
      if (!pr || pr.st !== 0) return false;
      this.room.send("dm", { a: "lift", id: h.id, x: pr.x, y: pr.y });
      this.setTool({ a: "throw", k: pr.kind, label: pr.kind === "barrel" ? "Tonneau" : "Caisse", key: "", id: h.id });
      this.onHand("grab");
      play("grab");
      return true;
    }
    const m = s.monsters.get(h.id);
    if (!m) return false;
    if (m.haste > 0) { this.onError("Il court déjà aussi vite qu'il peut !"); return true; }
    const wp = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    this.room.send("dm", { a: "slap", id: h.id, x: wp.x, y: wp.y });
    this.onHand("slap");
    return true;
  }

  /** Héros visé par la Malédiction (le plus proche du curseur). */
  curseTarget(x: number, y: number): { x: number; y: number } | null {
    let best: any = null, bd: number = SPELLS.curse.pick;
    this.state.players.forEach((p: any, id: string) => {
      if (p.role !== "hero" || !p.alive) return;
      const v = this.heroes.get(id);
      const hx = v ? v.rx : p.x, hy = v ? v.ry : p.y;
      const d = Math.hypot(hx - x, hy - y);
      if (d < bd) { bd = d; best = { x: hx, y: hy }; }
    });
    return best;
  }

  spellError(x: number, y: number): string | null {
    const s = this.state, t = this.tool!;
    if (s.phase !== "run") return "Les sorts ne servent qu'une fois les portes ouvertes.";
    if (spellCd(s, t.k) > 0) return `${t.label} : encore ${Math.ceil(spellCd(s, t.k))} s.`;
    if (t.k === "curse" && !this.curseTarget(x, y)) return "Vise un héros.";
    if (t.k === "sabotage") {
      if (s.assault) return "Les grilles sont levées : trop tard pour saboter.";
      const lv = this.leverTarget(x, y);
      if (!lv) return "Vise un levier.";
      if (lv.v < 2) return "Ce levier n'est pas actionné.";
      if (lv.chain >= 1) return "Ce levier est enchaîné : intouchable.";
      if (lv.sab > 0) return "Ce levier cède déjà.";
      let g = false;
      s.players?.forEach((p: any) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - lv.x, p.y - lv.y) < SPELLS.sabotage.guard) g = true; });
      if (g) return "Un héros garde ce levier.";
    }
    if (t.k === "rocks" || t.k === "freeze" || t.k === "gust") {
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (!this.grid!.isFloor(tx, ty)) return "Il faut viser le sol du donjon.";
      if (this.entrance && tileInRect(tx, ty, this.entrance, 1)) return "Interdit dans la salle d'entrée.";
    }
    if (s.mana < spellCost(s, t.k)) return "Pas assez de mana.";
    return null;
  }

  /** Levier visé par le Sabotage (le plus proche du curseur). */
  leverTarget(x: number, y: number): any {
    let best: any = null, bd = 2.5 * TILE;
    this.state?.features?.forEach((f: any) => { const d = Math.hypot(f.x - x, f.y - y); if (f.kind === "lever" && d < bd) { bd = d; best = f; } });
    return best;
  }

  orderError(x: number, y: number): string | null {
    const s = this.state, t = this.tool!;
    if (s.phase !== "run") return "Les ordres ne servent qu'une fois le boss réveillé.";
    const b = bossOf(s);
    if (!b) return "Le boss dort encore.";
    const k = Number(t.k), O = BOSS_ORDERS[b.kind as "boss"][k];
    const cd = orderCd(s, t.k);
    if (cd > 0) return `${O.name} : encore ${Math.ceil(cd)} s.`;
    if (b.st !== MST.MOVE) return "Le boss est déjà en pleine attaque.";
    if (k !== 2) {
      const d = Math.hypot(x - b.x, y - b.y);
      if (d > BOSS_ORDER_RANGE * (b.kind === "lich" && k === 1 ? 1.2 : 1)) return "Trop loin du boss.";
      if (b.kind === "lich" && k === 1 && (!this.grid!.isFloorAt(x, y) || this.grid!.circleHitsWall(x, y, MONSTERS.lich.radius))) return "Il faut viser un sol dégagé.";
    }
    if (s.mana < orderCost(s, b.kind, k)) return "Pas assez de mana.";
    return null;
  }

  /** Validation côté client (le serveur revérifie tout). */
  placementError(x: number, y: number): string | null {
    const s = this.state, g = this.grid;
    if (!g || !this.tool) return "—";
    if (this.tool.a === "spell") return this.spellError(x, y);
    if (this.tool.a === "order") return this.orderError(x, y);
    if (this.tool.a === "throw") {
      const pr = s.props?.get(this.tool.id);
      if (!pr) return "Cette caisse n'existe plus.";
      if (s.cdThrow > 0) return "La main reprend son souffle.";
      if (Math.hypot(x - pr.x, y - pr.y) > CRATE.range) return "Trop loin pour un lancer.";
      if (!g.isFloor(Math.floor(x / TILE), Math.floor(y / TILE))) return "Il faut viser le sol du donjon.";
      if (this.entrance && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.entrance, 1)) return "Interdit dans la salle d'entrée.";
      if (s.mana < CRATE.cost) return "Pas assez de mana.";
      return null;
    }
    if (this.tool.a === "herse") {
      if (s.phase === "run") return this.herseNear(x, y) ? null : "Vise une de tes herses pour l'abaisser.";
      if ((s.herses?.size ?? 0) >= HERSE.max) return `Pas plus de ${HERSE.max} herses.`;
      const tx = x / TILE - 0.5, ty = y / TILE - 0.5;
      return this.chokeList().some((c) => Math.hypot(c.tx - tx, c.ty - ty) < 2.2) ? null : "Vise un seuil marqué (passage étroit à l'entrée d'une salle).";
    }
    if (this.tool.a === "annex") return g.isFloor(Math.floor(x / TILE), Math.floor(y / TILE)) ? null : "Vise une salle.";
    if (this.tool.a === "fist") {
      const F = FIST[this.tool.k as FistKind];
      if (s.phase !== "run") return `${F.name} : attends l'ouverture des portes.`;
      const cd = this.tool.k === "punch" ? s.rg?.cdPunch : s.rg?.cdSmack;
      if (cd > 0) return `${F.name} : encore ${Math.ceil(cd)} s.`;
      if (!g.isFloor(Math.floor(x / TILE), Math.floor(y / TILE))) return "Il faut viser le sol du donjon.";
      if (this.entrance && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.entrance, 1)) return "Interdit dans la salle d'entrée.";
      return s.mana < F.cost ? "Pas assez de mana." : null;
    }
    if (this.tool.a === "hand") {
      if (s.phase !== "run") return "La Main attendra l'ouverture des portes.";
      if (s.rg?.cdHand > 0) return `La Main reprend des forces (${Math.ceil(s.rg.cdHand)} s).`;
      if (handOf(s)) return "Ta Main est déjà dans le donjon.";
      if (!g.isFloor(Math.floor(x / TILE), Math.floor(y / TILE))) return "Il faut viser le sol du donjon.";
      if (this.entrance && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.entrance, 1)) return "Interdit dans la salle d'entrée.";
      return s.mana < GIANT_HAND.cost ? "Pas assez de mana." : null;
    }
    if (this.tool.a === "champ") {
      const max = champMax(s.dmLevel) + (s.doctrine === "warlord" ? 1 : 0);
      if (champCount(s) >= max) return `Pas plus de ${max} champion${max > 1 ? "s" : ""} à la fois${max < 3 ? " (monte de niveau pour en avoir plus)" : ""}.`;
      if (s.phase === "run" && s.cdChamp > 0) return `Prochain champion dans ${Math.ceil(s.cdChamp)} s.`;
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (g.isFloor(tx, ty) && g.circleHitsWall((tx + 0.5) * TILE, (ty + 0.5) * TILE, MONSTERS[this.tool.k as MonsterKind].radius)) return "Trop étroit ici pour un champion.";
    }
    if (this.tool.a === "wave") {
      if (s.phase !== "run") return "Les pillards attendent l'ouverture des portes.";
      if (s.cdWave > 0) return `Prochaine meute dans ${Math.ceil(s.cdWave)} s.`;
      if (!s.assault) {
        const d = this.exitDistAt(x, y);
        if (g.isFloor(Math.floor(x / TILE), Math.floor(y / TILE)) && d < 0) return "Aucun chemin d'ici vers la sortie.";
        if (d >= 0 && d < INVASION.minPath) return "Trop près de la sortie : lâche-les plus loin.";
      }
    }
    if (this.tool.a === "mimic") {
      const c = this.chestAt(x, y);
      if (!c) return "Vise un coffre fermé.";
      if (this.mimicIds.has(c.id)) return "Ce coffre a déjà des dents.";
      if (this.mimicIds.size >= MIMIC.max) return `Pas plus de ${MIMIC.max} mimiques à la fois.`;
      x = c.x; y = c.y;
    }
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (!g.isFloor(tx, ty)) return "Il faut viser le sol du donjon.";
    if ((this.tool.a === "trap" || this.tool.a === "move") && g.tileAt(tx, ty) !== FLOOR) return "Pas de piège dans l'eau ni dans la lave.";
    if (this.tool.a === "lair") {
      if (g.tileAt(tx, ty) !== FLOOR) return "Un repaire se creuse dans la roche sèche.";
      if (nearChasm(g, tx, ty)) return "Trop près du gouffre : le repaire boucherait le passage.";
      const tier = lairTier(s.dmLevel);
      if (lairCount(s) >= LAIR.max[tier]) return `Pas plus de ${LAIR.max[tier]} repaires au rang ${LAIR_ROMAN[tier]}${tier < 3 ? " (monte de niveau pour en avoir plus)" : ""}.`;
      const cx = (tx + 0.5) * TILE, cy = (ty + 0.5) * TILE;
      let near = false;
      s.monsters.forEach((m: any) => { if (m.kind === "lair" && Math.hypot(m.x - cx, m.y - cy) < LAIR.minGap) near = true; });
      if (near) return "Trop près d'un autre repaire.";
    }
    if (this.entrance && tileInRect(tx, ty, this.entrance, 1)) return "Interdit dans la salle d'entrée.";
    if (Math.hypot(x - s.heart.x, y - s.heart.y) < GAME.heartRadius + 24) return "Trop près du cœur.";
    const prep = s.phase === "prep";
    if (this.tool.a === "move") {
      const o = s.traps.get(this.tool.id);
      if (!o) return "Ce piège n'existe plus.";
      if (o.st === TST.ARMING || o.st === TST.ACTIVE) return "Ce piège est en train de se déclencher.";
      let taken = false;
      const cx = (tx + 0.5) * TILE, cy = (ty + 0.5) * TILE;
      s.traps.forEach((t: any) => { if (t !== o && t.x === cx && t.y === cy) taken = true; });
      if (taken) return "Il y a déjà un piège ici.";
    }
    if (!prep) {
      let close = false;
      s.players.forEach((p: any) => {
        if (isTeam(p) && p.alive && Math.hypot(p.x - x, p.y - y) < this.heroMinDist(p)) close = true;
      });
      if (close) return "Trop près des héros : ils te verraient !";
    }
    const cost = toolCost(this.tool, prep, s.bossKind, s.dmTalents, heroCount(s));
    if ((prep ? s.gold : s.mana) < cost) return prep ? "Pas assez d'or." : "Pas assez de mana.";
    return null;
  }

  // ── Pings d'équipe ───────────────────────────────────────────
  /** G / clic molette : marque l'endroit visé (vue de dessus : la souris ; première personne : le centre de l'écran). */
  sendPing() {
    const s = this.state;
    if (!this.room || !s || (s.phase !== "prep" && s.phase !== "run")) return;
    let x: number, y: number;
    if (this.fps.active) ({ x, y } = this.fps.aimPoint());
    else { const wp = this.input.activePointer.positionToCamera(this.cameras.main) as Phaser.Math.Vector2; x = wp.x; y = wp.y; }
    const t = pingAt(s, x, y, this.fps.active ? TILE * 0.9 : TILE * 0.8);
    this.room.send("ping", t);
  }

  /** Ping reçu du serveur (le sien compris) : un seul ping par joueur à la fois. */
  addPing(m: { id: string; x: number; y: number; k: keyof typeof PING_LABEL }) {
    const p = this.state?.players?.get(m.id);
    for (const old of this.pings.filter((q) => q.id === m.id)) this.dropPing(old);
    const color = m.k === "here" ? (p?.role === "ally" ? 0x80f0a0 : HERO_COLORS[(p?.color ?? 0) % 4]) : PING_COLOR[m.k];
    this.pings.push({ id: m.id, x: m.x, y: m.y, k: m.k, name: m.id === this.me ? "" : p?.name ?? "", color, t0: this.time.now / 1000 });
    play(m.k === "danger" ? "spikes" : "tick", { x: m.x, y: m.y }, m.k === "danger" ? 0.5 : 0.9);
  }

  dropPing(q: Ping) {
    this.pings.splice(this.pings.indexOf(q), 1);
    this.pingTxt.get(q)?.destroy(); this.pingTxt.delete(q);
  }
  clearPings() { for (const q of [...this.pings]) this.dropPing(q); this.pingG?.clear(); }

  /** Vue de dessus : anneau qui pulse au sol, nom et genre ; flèche au bord de l'écran s'il est hors champ. */
  drawPings() {
    const now = this.time.now / 1000;
    for (const q of [...this.pings]) if (now - q.t0 > PING_LIFE) this.dropPing(q);
    if (!this.pingG) this.pingG = this.add.graphics().setDepth(61);
    const g = this.pingG;
    g.clear();
    const top = !this.fps.active;
    for (const q of this.pings) {
      const txt = this.pingTxt.get(q) ?? this.add.text(0, 0, "", { fontFamily: "Alegreya Sans, sans-serif", fontSize: "13px", fontStyle: "bold",
        color: hex(q.color), stroke: "#000", strokeThickness: 4 }).setOrigin(0.5, 1).setDepth(62).setResolution(2);
      this.pingTxt.set(q, txt);
      txt.setVisible(top);
      if (!top) continue;
      const age = now - q.t0, fade = Math.min(1, (PING_LIFE - age) / 0.8);
      const z = this.cameras.main.zoom || 1, v = this.cameras.main.worldView, m = 24 / z;
      const inside = q.x > v.x + m && q.x < v.right - m && q.y > v.y + m && q.y < v.bottom - m;
      if (inside) {
        // deux ondes qui s'élargissent, puis le repère fixe
        for (const k of [0, 0.5]) {
          const t = ((age + k) % 1);
          g.lineStyle(2.5 / z + 1, q.color, (1 - t) * 0.9 * fade).strokeCircle(q.x, q.y, 10 + t * 34);
        }
        g.fillStyle(q.color, 0.35 * fade).fillCircle(q.x, q.y, 9);
        g.lineStyle(2, q.color, fade).strokeCircle(q.x, q.y, 9);
        txt.setText(`${PING_LABEL[q.k]}${q.name ? ` · ${q.name}` : ""}`).setPosition(q.x, q.y - 14).setScale(1 / z).setAlpha(fade);
      } else {
        // hors champ : flèche plantée au bord de l'écran, vers le ping
        const cx = v.centerX, cy = v.centerY, a = Math.atan2(q.y - cy, q.x - cx);
        const hw = v.width / 2 - m, hh = v.height / 2 - m;
        const k = Math.min(hw / Math.max(1e-3, Math.abs(Math.cos(a))), hh / Math.max(1e-3, Math.abs(Math.sin(a))));
        const ax = cx + Math.cos(a) * k, ay = cy + Math.sin(a) * k, L = 14 / z;
        g.fillStyle(q.color, 0.95 * fade).fillTriangle(
          ax + Math.cos(a) * L, ay + Math.sin(a) * L,
          ax + Math.cos(a + 2.5) * L, ay + Math.sin(a + 2.5) * L,
          ax + Math.cos(a - 2.5) * L, ay + Math.sin(a - 2.5) * L);
        txt.setText(PING_LABEL[q.k]).setPosition(ax - Math.cos(a) * 16 / z, ay - Math.sin(a) * 16 / z + 6 / z).setScale(1 / z).setAlpha(fade);
      }
    }
  }

  /** Distance minimale à ce héros pour l'outil tenu (mêmes règles que le serveur). */
  heroMinDist(p: any) {
    const s = this.state, a = this.tool?.a;
    if (a === "trap" || a === "move" || a === "mimic") return GAME.trapMinDist;
    if (s.phase === "run" && !!s.assault && (a === "lair" || a === "wave")) return ASSAULT.placeDist;
    return spawnMinDistNow(s.dark, !!p.relics?.includes?.("lantern")) * DM_T.spawnDist(s.dmTalents);
  }

  /** La raison d'un refus, écrite sous la main. */
  showWhy(_x: number, _y: number, why: string | null) {
    if (!this.whyEl) { this.whyEl = document.createElement("div"); this.whyEl.id = "dm-why"; document.body.append(this.whyEl); }
    const el = this.whyEl;
    if (!why || this.dragging) { el.classList.remove("on"); return; }
    const p = this.input.activePointer, r = this.game.canvas.getBoundingClientRect();
    if (el.textContent !== why) el.textContent = why;
    el.style.transform = `translate(${Math.round(r.left + p.x)}px, ${Math.round(r.top + p.y + 46)}px) translateX(-50%)`;
    el.classList.add("on");
  }

  /** Maître : la caméra glisse jusqu'au point (x, y). */
  dmGoTo(x: number, y: number, ring = true) {
    if (this.role !== "dm" || this.possessed) return;
    const cam = this.cameras.main;
    cam.pan(x, y, 320, "Sine.easeInOut", true);
    if (ring) this.time.delayedCall(300, () => this.ring(x, y, 46, 0xd8a0ff, 450));
  }
  private heroJump = -1;
  /** Maître : caméra sur le héros suivant (dir = 1) ou précédent (dir = -1), dans l'ordre d'arrivée. */
  jumpToHero(dir: 1 | -1) {
    const list: { id: string; x: number; y: number; name: string }[] = [];
    this.state.players.forEach((p: any, id: string) => { if (p.role === "hero") list.push({ id, x: p.x, y: p.y, name: p.name }); });
    if (!list.length) return;
    this.heroJump = ((this.heroJump + dir) % list.length + list.length) % list.length;
    const h = list[this.heroJump], v = this.heroes.get(h.id);
    this.dmGoTo(v?.rx ?? h.x, v?.ry ?? h.y, false);
    this.time.delayedCall(300, () => { const w = this.heroes.get(h.id); this.ring(w?.rx ?? h.x, w?.ry ?? h.y, 34, 0xffe080, 450); });
    play("tick");
  }

  placeTool(p: Phaser.Input.Pointer) {
    const s = this.state;
    if (!this.tool || (s.phase !== "prep" && s.phase !== "run")) return;
    const wp = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const err = this.placementError(wp.x, wp.y);
    if (err) { this.onError(err); return; }
    const t = this.tool;
    const chest = t.a === "mimic" ? this.chestAt(wp.x, wp.y) : null;
    const hz = t.a === "herse" && s.phase === "run" ? this.herseNear(wp.x, wp.y) : null;
    this.room!.send("dm", chest ? { a: "mimic", id: chest.id, x: chest.x, y: chest.y }
      : hz ? { a: "hlower", id: hz, x: wp.x, y: wp.y }
      : t.a === "fist" ? { a: "fist", k: t.k, x: wp.x, y: wp.y, dx: this.swipe.x, dy: this.swipe.y }
      : { a: t.a, k: t.k, x: wp.x, y: wp.y, id: t.id });
    this.onHand(t.a === "fist" ? "slap" : "place");
    if (t.a === "throw") { this.tool = null; this.onToolChange(null); return; }   // la caisse est partie (pas de « drop »)
    // un sort = un clic ; un piège déplacé est reposé. Maj tenue : on garde en main ce qui se pose en série (mimique, meute, nid, herse…)
    const keep = (p.event as MouseEvent | undefined)?.shiftKey && (t.a === "mimic" || t.a === "wave" || t.a === "champ" || t.a === "annex" || t.a === "herse");
    if (!keep && (t.a === "spell" || t.a === "hand" || t.a === "fist" || t.a === "order" || t.a === "move" || t.a === "mimic" || t.a === "wave" || t.a === "champ" || t.a === "annex" || (t.a === "herse" && s.phase === "run"))) this.setTool(null);
  }

  // ── Effets (messages "fx" du serveur) ────────────────────────
  floatText(x: number, y: number, text: string, color: string, size = 14, dur = 700) {
    if (!this.heroCanSee(x, y)) return;
    this.fps.onFloat(x, y, text, color, size, dur);
    const t = this.add.text(x, y, text, {
      fontFamily: PIXEL_FONT, fontSize: `${size}px`, fontStyle: "bold", color, stroke: "#000", strokeThickness: 4, resolution: 2,
    }).setOrigin(0.5).setDepth(70).setScale(0.45);
    t.x += (Math.random() - 0.5) * 10;
    this.tweens.add({ targets: t, scale: 1, duration: 150, ease: "Back.easeOut" });
    this.tweens.add({ targets: t, y: y - 28 - size * 0.4, alpha: 0, duration: dur, ease: "Cubic.easeOut", onComplete: () => t.destroy() });
  }

  /** Étincelles orientées dans la direction du coup. */
  sparks(x: number, y: number, dx: number, dy: number, color: number, n: number, speed: number) {
    if (!this.heroCanSee(x, y)) return;
    const base = dx || dy ? Math.atan2(dy, dx) : Math.random() * Math.PI * 2;
    const spread = dx || dy ? 0.9 : Math.PI;
    for (let i = 0; i < n; i++) {
      const a = base + (Math.random() * 2 - 1) * spread, sp = speed * (0.5 + Math.random() * 0.7);
      const p = this.add.image(x, y, "spark").setTint(color).setDepth(30).setScale(0.5 + Math.random() * 0.5, 0.35);
      p.setRotation(a).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({
        targets: p, x: x + Math.cos(a) * sp * 0.35, y: y + Math.sin(a) * sp * 0.35, alpha: 0, scaleX: 0.1,
        duration: 180 + Math.random() * 160, ease: "Cubic.easeOut", onComplete: () => p.destroy(),
      });
    }
  }

  /** Débris qui volent puis retombent quand un monstre meurt, et trace au sol. */
  debris(x: number, y: number, kind: string) {
    if (!this.heroCanSee(x, y)) return;
    const bones = kind === "grunt" || kind === "lich";
    const n = kind === "brute" || kind === "spider" ? 10 : kind === "spiderling" ? 3 : 7;
    const col = kind === "archer" ? 0x6d8a55 : kind === "brute" ? 0x5f7a32 : kind === "necro" ? 0x6a3a90 : kind.startsWith("spider") ? 0x45304f : 0xece4d0;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, d = 14 + Math.random() * (kind === "brute" ? 40 : 26);
      const tx = x + Math.cos(a) * d, ty = y + Math.sin(a) * d * 0.7;
      const img = this.add.image(x, y, bones ? "bone" : "chunk").setDepth(6).setRotation(Math.random() * 6);
      if (!bones) img.setTint(col);
      // petit arc : monte puis retombe
      this.tweens.add({ targets: img, x: tx, duration: 380, ease: "Quad.easeOut" });
      this.tweens.add({ targets: img, y: ty - 18, duration: 170, ease: "Quad.easeOut", yoyo: false,
        onComplete: () => this.tweens.add({ targets: img, y: ty, duration: 210, ease: "Bounce.easeOut" }) });
      this.tweens.add({ targets: img, angle: img.angle + (Math.random() * 2 - 1) * 360, duration: 380 });
      this.tweens.add({ targets: img, alpha: 0, delay: 4000 + Math.random() * 1500, duration: 1200, onComplete: () => img.destroy() });
    }
    this.decal(x, y, kind === "grunt" || kind === "lich" ? 0x3a3630 : kind.startsWith("spider") ? 0x1e3a14 : 0x2a3a18, kind === "brute" || kind === "spider" ? 1.2 : kind === "spiderling" ? 0.45 : 0.8);
  }

  /** Gerbe de pierres projetées dans le cône du coup de masse du Gardien. */
  debrisCone(x: number, y: number, dir: number, r: number) {
    if (!this.heroCanSee(x, y)) return;
    for (let i = 0; i < 12; i++) {
      const a = dir + (Math.random() * 2 - 1) * BOSS.slamHalfArc, d = r * (0.4 + Math.random() * 0.7);
      const p = this.add.image(x + Math.cos(dir) * 20, y + Math.sin(dir) * 20, "chunk").setTint(0x8a7a6a).setDepth(30).setRotation(Math.random() * 6);
      this.tweens.add({ targets: p, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, angle: 360, alpha: 0, duration: 380 + Math.random() * 200, ease: "Quad.easeOut", onComplete: () => p.destroy() });
    }
    this.decal(x + Math.cos(dir) * r * 0.5, y + Math.sin(dir) * r * 0.5, 0x2a2018, 1.4);
  }

  /** Tache au sol qui s'efface lentement. */
  decal(x: number, y: number, color: number, scale = 1) {
    const d = this.add.image(x, y + 4, "splat").setDepth(2).setTint(color).setAlpha(0.55)
      .setScale(scale * (0.8 + Math.random() * 0.3), scale * 0.7).setRotation(Math.random() * 6);
    this.tweens.add({ targets: d, alpha: 0, delay: 7000, duration: 3000, onComplete: () => d.destroy() });
  }

  /** Éboulement : zone d'avertissement qui se remplit avant la chute (visible même dans le noir). */
  rockWarning(x: number, y: number, delay: number) {
    const R = SPELLS.rocks.radius;
    this.fps.onZone(x, y, R, 0xffa040, delay);
    const g = this.add.graphics().setDepth(55).setPosition(x, y);
    this.tweens.addCounter({
      from: 0, to: 1, duration: delay * 1000,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        g.clear();
        g.fillStyle(0x000000, 0.25 + 0.2 * k).fillCircle(0, 0, R);
        g.lineStyle(2, 0xffa040, 0.5 + 0.5 * k).strokeCircle(0, 0, R);
        g.fillStyle(0xff8030, 0.15 + 0.25 * k).fillCircle(0, 0, R * k);
      },
      onComplete: () => g.destroy(),
    });
    if (this.role === "hero") {
      const me = this.heroes.get(this.me);
      if (me && Math.hypot(me.rx - x, me.ry - y) < R + 60) this.shake(delay * 1000, 0.0015);
    }
  }

  /** Télégraphes des champions : Séisme (cercle), charge (couloir), âmes (éventail), relève (cercle violet), coup (arc). */
  champTelegraph(g: Phaser.GameObjects.Graphics, x: number, y: number, m: any, def: any, prog: number) {
    const flick = 0.75 + 0.25 * Math.sin(this.time.now / 45);
    if (m.atk === BATK.QUAKE) {
      const R = CHAMP.quake.radius + HERO.radius;
      g.fillStyle(0xff4020, (0.1 + 0.25 * prog) * flick).fillCircle(x, y, R);
      g.lineStyle(3, 0xff6030, 0.6 + 0.4 * prog).strokeCircle(x, y, R);
      g.lineStyle(2, 0xffc080, 0.9).strokeCircle(x, y, R * prog);
    } else if (m.atk === BATK.CHARGE) {
      const len = CHAMP.charge.speed * CHAMP.charge.time, w = def.radius + HERO.radius, c = Math.cos(m.dir), sn = Math.sin(m.dir);
      const pts = [[0, -w], [len, -w], [len, w], [0, w]].map(([a, b]) => new Phaser.Math.Vector2(x + c * a - sn * b, y + sn * a + c * b));
      g.fillStyle(0xff3020, (0.1 + 0.25 * prog) * flick).fillPoints(pts, true);
      g.lineStyle(2, 0xff5030, 0.5 + 0.5 * prog).strokePoints(pts, true);
      g.fillStyle(0xffa080, 0.6).fillCircle(x + c * len * prog, y + sn * len * prog, 4);
    } else if (m.atk === BATK.VOLLEY) {
      const V = CHAMP.volley, len = 220;
      for (let i = 0; i < V.n; i++) {
        const a = m.dir - V.spread + (2 * V.spread * i) / (V.n - 1);
        g.lineStyle(2, 0x7ff0c0, (0.2 + 0.55 * prog) * flick);
        g.lineBetween(x + Math.cos(a) * 18, y + Math.sin(a) * 18, x + Math.cos(a) * len, y + Math.sin(a) * len);
      }
    } else if (m.atk === BATK.RAISE) {
      g.lineStyle(2, 0x70f0c0, 0.4 + 0.5 * prog).strokeCircle(x, y, 44 - 16 * prog);
      g.fillStyle(0x70f0c0, 0.1 + 0.2 * prog).fillCircle(x, y, 44 - 16 * prog);
    } else {
      const r = def.range + def.radius + HERO.radius;
      g.fillStyle(0xff2020, 0.12 + 0.3 * prog);
      g.slice(x, y, r, m.dir - Math.PI * 0.42, m.dir + Math.PI * 0.42, false).fillPath();
      g.lineStyle(2, 0xff4040, 0.4 + 0.5 * prog);
      g.beginPath(); g.arc(x, y, r * prog, m.dir - Math.PI * 0.42, m.dir + Math.PI * 0.42); g.strokePath();
    }
  }

  /** Caisses et tonneaux : ombre au sol, caisse qui flotte dans la main du Maître ou vole vers sa cible. */
  syncProps(dt: number) {
    const s = this.state, seen = new Set<string>();
    s.props?.forEach((pr: any, id: string) => {
      seen.add(id);
      let v = this.props.get(id);
      if (!v) {
        v = {
          img: this.add.image(pr.x, pr.y, this.textures.exists(pr.kind) ? pr.kind : "crate").setOrigin(0.5, pr.kind === "candle" ? 0.85 : 0.5).setDepth(7).setFlipX(Math.random() < 0.5),
          shadow: this.add.ellipse(pr.x, pr.y + 9, 24, 9, 0x000000, 0.35).setDepth(3),
          z: pr.z, rx: pr.x, ry: pr.y,
        };
        this.props.set(id, v);
      }
      const k = lerpK(dt, pr.st === 2 ? 30 : 12);
      v.z += (pr.z - v.z) * k; v.rx += (pr.x - v.rx) * k; v.ry += (pr.y - v.ry) * k;
      const wob = pr.st === 1 ? Math.sin(this.time.now / 90) * 2 : 0;
      const ix = v.rx, iy = v.ry;
      v.img.setPosition(ix + wob, iy - v.z).setDepth(v.z > 4 ? 41 : 7);
      v.img.setRotation(pr.st === 2 ? v.img.rotation + dt * 9 : pr.st === 1 ? Math.sin(this.time.now / 160) * 0.15 : 0);
      // tenue par la main : lueur violette (les héros voient qu'elle va partir)
      if (pr.st === 1) v.img.setTint(Math.floor(this.time.now / 120) % 2 ? 0xd8b8ff : 0xffffff); else v.img.clearTint();
      if (this.role === "dm" && this.hover?.t === "prop" && this.hover.id === id) v.img.setTint(0xe0c8ff);
      v.shadow.setPosition(ix, iy + 9).setScale(Math.max(0.4, 1 - v.z / 160)).setAlpha(0.35 + Math.min(0.25, v.z / 300));
      const vis = this.heroCanSee(ix, iy);
      v.img.setVisible(vis); v.shadow.setVisible(vis);
    });
    for (const [id, v] of this.props) if (!seen.has(id)) { v.img.destroy(); v.shadow.destroy(); this.props.delete(id); }
    if (this.tool?.a === "throw" && !s.props?.has(this.tool.id)) this.setTool(null);
  }

  /** Avertissement au sol (Gel, Bourrasque, caisse lancée) : un cercle qui se remplit jusqu'à l'impact. */
  groundWarning(x: number, y: number, R: number, color: number, delay: number, style: "fill" | "swirl" = "fill", msg?: string) {
    this.fps.onZone(x, y, R, color, delay, msg);
    const g = this.add.graphics().setDepth(55).setPosition(x, y);
    this.tweens.addCounter({
      from: 0, to: 1, duration: delay * 1000,
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        g.clear();
        g.fillStyle(color, 0.12 + 0.18 * k).fillCircle(0, 0, R);
        g.lineStyle(2, color, 0.5 + 0.5 * k).strokeCircle(0, 0, R);
        if (style === "swirl") {
          const a = this.time.now / 120;
          for (let i = 0; i < 3; i++) { g.lineStyle(2, 0xffffff, 0.6 * k); g.beginPath(); g.arc(0, 0, R * (0.35 + 0.2 * i), a + i * 2.1, a + i * 2.1 + 1.6); g.strokePath(); }
        } else g.fillStyle(color, 0.15 + 0.3 * k).fillCircle(0, 0, R * k);
      },
      onComplete: () => g.destroy(),
    });
  }

  /** Télégraphes du Gardien : cône (masse), couloir (charge), cercle (onde de choc). */
  bossTelegraph(g: Phaser.GameObjects.Graphics, x: number, y: number, m: any, def: any, prog: number) {
    const flick = 0.75 + 0.25 * Math.sin(this.time.now / 45);
    if (m.kind === "lich") {
      if (m.atk === BATK.BLINK) {
        // la Liche se dissout ici et se reforme là-bas
        g.lineStyle(2, 0x7ff0e0, 0.4 + 0.5 * prog).strokeCircle(m.ax, m.ay, 26 - 10 * prog);
        g.fillStyle(0x7ff0e0, (0.1 + 0.3 * prog) * flick).fillCircle(m.ax, m.ay, 20 * prog);
        g.lineStyle(2, 0x7ff0e0, 0.7).strokeCircle(x, y, 34 * (1 - prog) + 8);
      } else {
        // salve d'âmes : un trait par projectile, en éventail
        const enr = m.hp < m.maxHp * 0.5, n = enr ? LICH.volley.nRage : LICH.volley.n, arc = enr ? 1.9 : 1.1;
        const len = 230;
        for (let i = 0; i < n; i++) {
          const a = m.dir - arc / 2 + (arc * i) / (n - 1);
          g.lineStyle(2, 0x7ff0e0, (0.2 + 0.55 * prog) * flick);
          g.lineBetween(x + Math.cos(a) * 20, y + Math.sin(a) * 20, x + Math.cos(a) * len, y + Math.sin(a) * len);
          g.fillStyle(0xd0fff8, 0.9).fillCircle(x + Math.cos(a) * (20 + (len - 20) * prog), y + Math.sin(a) * (20 + (len - 20) * prog), 2.5);
        }
        g.fillStyle(0x7ff0e0, 0.15 + 0.3 * prog).fillCircle(x, y - 6, 10 + 8 * prog);
      }
      return;
    }
    if (m.kind === "spider") {
      if (m.atk === BATK.LEAP || m.atk === BATK.WEB) {
        const leap = m.atk === BATK.LEAP;
        const R = leap ? SPIDER.leap.radius : SPIDER.web.radius, col = leap ? 0xff3040 : 0xeef4ff;
        g.fillStyle(col, (0.08 + 0.25 * prog) * flick).fillCircle(m.ax, m.ay, R);
        g.lineStyle(2, col, 0.5 + 0.4 * prog).strokeCircle(m.ax, m.ay, R);
        g.lineStyle(2, col, 0.8).strokeCircle(m.ax, m.ay, R * prog);
        // trajectoire en pointillés
        const d = Math.hypot(m.ax - x, m.ay - y), n = Math.floor(d / 14);
        for (let i = 1; i < n; i++) if (i % 2) g.fillStyle(col, 0.5 * prog).fillCircle(x + (m.ax - x) * i / n, y + (m.ay - y) * i / n, 2);
      } else {
        const r = def.range + def.radius + HERO.radius, a = SPIDER.biteHalfArc;
        g.fillStyle(0xff2020, (0.12 + 0.3 * prog) * flick);
        g.slice(x, y, r, m.dir - a, m.dir + a, false).fillPath();
        g.lineStyle(3, 0xff4040, 0.5 + 0.5 * prog);
        g.beginPath(); g.arc(x, y, r * prog, m.dir - a, m.dir + a); g.strokePath();
      }
      return;
    }
    if (m.atk === BATK.CHARGE) {
      const len = BOSS.charge.speed * BOSS.charge.time;
      const w = def.radius + HERO.radius;
      const c = Math.cos(m.dir), s = Math.sin(m.dir), nx = -s * w, ny = c * w;
      const ex = x + c * len, ey = y + s * len;
      g.fillStyle(0xff3020, (0.1 + 0.25 * prog) * flick);
      g.fillPoints([{ x: x + nx, y: y + ny }, { x: ex + nx, y: ey + ny }, { x: ex - nx, y: ey - ny }, { x: x - nx, y: y - ny }], true);
      g.lineStyle(2, 0xff6040, 0.5 + 0.4 * prog);
      g.lineBetween(x + nx, y + ny, ex + nx, ey + ny); g.lineBetween(x - nx, y - ny, ex - nx, ey - ny);
      // chevrons qui avancent
      for (let i = 0; i < 4; i++) {
        const d = ((this.time.now / 4 + i * len / 4) % len);
        const px = x + c * d, py = y + s * d;
        g.lineStyle(3, 0xffa060, 0.6 * prog);
        g.lineBetween(px + nx * 0.6 - c * 10, py + ny * 0.6 - s * 10, px, py);
        g.lineBetween(px - nx * 0.6 - c * 10, py - ny * 0.6 - s * 10, px, py);
      }
    } else if (m.atk === BATK.NOVA) {
      const R = BOSS.nova.radius + HERO.radius;
      g.fillStyle(0xff7a20, (0.08 + 0.22 * prog) * flick).fillCircle(x, y, R);
      g.lineStyle(3, 0xffb040, 0.5 + 0.5 * prog).strokeCircle(x, y, R);
      g.lineStyle(2, 0xffe0a0, 0.8).strokeCircle(x, y, R * prog);
    } else {
      const r = def.range + def.radius + HERO.radius, a = BOSS.slamHalfArc;
      g.fillStyle(0xff2020, (0.12 + 0.3 * prog) * flick);
      g.slice(x, y, r, m.dir - a, m.dir + a, false).fillPath();
      g.lineStyle(3, 0xff4040, 0.5 + 0.5 * prog);
      g.beginPath(); g.arc(x, y, r * prog, m.dir - a, m.dir + a); g.strokePath();
    }
  }

  /** Réveil du boss : il jaillit du cœur. */
  bossAwaken(x: number, y: number, k = "boss") {
    const h = this.state.heart;
    const col = k === "lich" ? 0x7ff0e0 : k === "spider" ? 0xb04060 : 0xff5030;
    this.ring(h.x, h.y, 140, col, 600);
    this.ring(x, y, 60, k === "boss" ? 0xffa040 : col, 700);
    this.burst(x, y, col, 30, 260);
    this.burst(h.x, h.y, 0x9fd8ff, 20, 200);
    this.decal(x, y, k === "lich" ? 0x0a1a1a : 0x1a0a06, 2.2);
    if (k === "spider") for (let i = 0; i < 3; i++) this.time.delayedCall(i * 120, () => this.burst(x + (Math.random() - 0.5) * 80, y + (Math.random() - 0.5) * 60, 0x2a1c30, 10, 160));
    this.shake(600, 0.012);
    if (k === "lich") this.flash(260, 20, 90, 90);
    else this.flash(200, 120, 20, 10);
    play(k === "lich" ? "lichCall" : k === "spider" ? "hiss" : "roar", { x, y }, 1.2);
    if (k === "spider") play("skitter", { x, y }, 1);
  }

  rockFall(x: number, y: number) {
    const R = SPELLS.rocks.radius;
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * R * 0.8;
      const tx = x + Math.cos(a) * d, ty = y + Math.sin(a) * d;
      const rock = this.add.image(tx, ty - 160, "rock").setDepth(56).setScale(0.8 + Math.random() * 0.7).setRotation(Math.random() * 6);
      this.tweens.add({
        targets: rock, y: ty, duration: 140 + i * 25, ease: "Quad.easeIn",
        onComplete: () => {
          this.burst(tx, ty, 0x8d8690, 5, 120);
          rock.setDepth(6);
          this.tweens.add({ targets: rock, alpha: 0, delay: 2500, duration: 800, onComplete: () => rock.destroy() });
        },
      });
    }
    this.ring(x, y, R, 0xb0a090, 300);
    this.decal(x, y, 0x2a2520, 1.8);
    const wv = this.cameras.main.worldView;
    if (Math.hypot(wv.centerX - x, wv.centerY - y) < 500) this.shake(220, 0.008);
  }

  burst(x: number, y: number, color: number, n = 10, speed = 120) {
    if (!this.heroCanSee(x, y)) return;
    this.fps.onFlash(x, y, color, Math.min(3 * TILE, n * 5 + speed * 0.1), 320, false);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = speed * (0.4 + Math.random() * 0.8);
      const p = this.add.image(x, y, "spark").setTint(color).setDepth(30).setScale(0.6 + Math.random() * 0.7);
      this.tweens.add({
        targets: p, x: x + Math.cos(a) * sp * 0.4, y: y + Math.sin(a) * sp * 0.4, alpha: 0, scale: 0.1,
        duration: 300 + Math.random() * 250, onComplete: () => p.destroy(),
      });
    }
  }

  /** Anneau qui se referme sur un point (incarnation). */
  implode(x: number, y: number, r: number, color: number, dur = 400) {
    if (!this.heroCanSee(x, y) && this.role === "hero") return;
    const g = this.add.graphics().setDepth(29).setPosition(x, y).setAlpha(0);
    g.lineStyle(3, color, 0.9).strokeCircle(0, 0, r);
    this.tweens.add({ targets: g, scale: 0.1, alpha: 1, duration: dur, ease: "Cubic.easeIn", onComplete: () => g.destroy() });
  }

  ring(x: number, y: number, r: number, color: number, dur = 350) {
    if (!this.heroCanSee(x, y) && this.role === "hero") return;
    this.fps.onFlash(x, y, color, r, dur, true);
    const g = this.add.graphics().setDepth(29).setPosition(x, y);
    g.lineStyle(4, color, 0.9).strokeCircle(0, 0, r);
    g.setScale(0.2);
    this.tweens.add({ targets: g, scale: 1, alpha: 0, duration: dur, onComplete: () => g.destroy() });
  }

  /** Effets visuels des compétences spéciales. */
  skillFx(m: any) {
    const v = this.heroes.get(m.id);
    const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
    const perks = this.state.players.get(m.id)?.perks;
    const vol = m.id === this.me ? 1 : 0.8;
    if (m.id === this.me) this.fps.onSkill(m.k);
    play({ warrior: "whirl", ranger: "volley", mage: "nova", priest: "holy" }[m.k as string] ?? "swing", { x, y }, vol);
    switch (m.k) {
      case "warrior": {
        const R = whirlRadius(perks);
        this.ring(x, y, R, 0xffc060, 320);
        if (v) { v.swingT = 0.14; v.swingAim = m.r; v.finisher = true; }
        const g = this.add.graphics().setDepth(21).setPosition(x, y);
        g.fillStyle(0xffb040, 0.35).fillCircle(0, 0, R);
        this.tweens.add({ targets: g, alpha: 0, angle: 180, duration: 260, onComplete: () => g.destroy() });
        if (m.id === this.me) this.shake(120, 0.005);
        break;
      }
      case "ranger":
        this.burst(x + Math.cos(m.r) * 16, y + Math.sin(m.r) * 16, 0x9fdcff, 8, 100);
        break;
      case "mage": {
        const R = novaRadius(perks);
        this.ring(x, y, R, 0x8fd0ff, 420);
        const g = this.add.graphics().setDepth(21).setPosition(x, y);
        g.fillStyle(0xbfe6ff, 0.3).fillCircle(0, 0, R);
        this.tweens.add({ targets: g, alpha: 0, duration: 450, onComplete: () => g.destroy() });
        this.burst(x, y, 0xdff4ff, 18, 260);
        break;
      }
      case "priest": {
        const R = holyRadius(perks);
        this.ring(x, y, R, 0xffe08a, 500);
        const g = this.add.graphics().setDepth(21).setPosition(x, y);
        g.fillStyle(0xfff2b0, 0.28).fillCircle(0, 0, R);
        this.tweens.add({ targets: g, alpha: 0, duration: 500, onComplete: () => g.destroy() });
        break;
      }
    }
  }

  fx(m: any) {
    if (!this.grid) return;
    const isHero = this.role === "hero";
    switch (m.t) {
      case "swing":
        if (m.id !== this.me) {
          this.playSwing(m.id, m.r, !!m.f);
          const v = this.heroes.get(m.id);
          const atk = v ? classOf(v.cls).attack : "melee";
          if (v) play(atk === "arrow" ? "arrow" : atk === "fire" ? "fire" : m.f ? "heavySwing" : "swing", { x: v.rx, y: v.ry }, 0.7);
        }
        break;
      case "hit": {
        const mine = m.o === this.me;
        const crit = !!m.c;
        this.floatText(m.x, m.y, String(m.v), crit ? "#ffb040" : mine ? "#ffffff" : "#d8d8d8", crit ? 22 : mine ? 15 : 13, crit ? 850 : 700);
        if (m.h) {
          this.burst(m.x, m.y + 8, 0xff4060, crit ? 12 : 6, crit ? 200 : 120);
          play("heartHit", m, mine ? 1 : 0.6);
        } else {
          // retient le sens du coup (à sa mort, le corps du monstre part dans ce sens)
          this.recentHits.push({ x: m.x, y: m.y, dx: m.dx ?? 0, dy: m.dy ?? 0, crit, mine, at: this.time.now });
          if (this.recentHits.length > 24) this.recentHits.shift();
          // coup arrivé après la disparition du monstre : son corps, encore tout frais, est relancé dans ce sens
          for (const d of this.dying as any[]) if (d.hx === undefined && this.time.now - d.t0 < 300 && Math.hypot(d.x - m.x, d.y - m.y) < 56) { d.hx = m.dx ?? 0; d.hy = m.dy ?? 0; d.crit = crit; d.mine = mine; d.vx = undefined; }
          // étincelles projetées dans le sens du coup, et l'éclat de l'impact
          this.sparks(m.x, m.y + 6, m.dx ?? 0, m.dy ?? 0, crit ? 0xffc060 : 0xfff2c0, crit ? 12 : 6, crit ? 260 : 170);
          if (this.heroCanSee(m.x, m.y)) playFx(this, "impact", m.x, m.y + 6, { size: crit ? 40 : 26, rot: Math.random() * 6.28, start: 1, alpha: 0.9 });
          // notre coup : la lame s'efface, l'impact passe devant (échantillon + basse + corps synthétisé, craquement sur un critique)
          if (mine) duckSwish();
          play(crit ? "crit" : "hit", m, mine ? 1 : 0.55);
          if (mine) { playPan("thud", crit ? 1 : 0.8); playPan("impactBody", crit ? 1 : 0.8); if (crit) playPan("crunch", 0.9, 0, 15); }
        }
        if (mine) {
          this.fps.onHitConfirm(crit, m.x, m.y, m.dx ?? 0, m.dy ?? 0);
          this.hitStopUntil = this.time.now + (crit ? 75 : 40);
          this.shake(crit ? 90 : 45, crit ? 0.0045 : 0.0016);
        }
        break;
      }
      case "hurt": {
        // plus le coup est gros (en part des PV max), plus l'impact se voit
        const hp = this.state.players.get(m.id), hv = this.heroes.get(m.id);
        const frac = hp ? Math.min(1, m.v / hp.maxHp) : 0.1;
        this.floatText(m.x, m.y, `-${m.v}`, "#ff5050", 15 + Math.round(frac * 16));
        this.burst(m.x, m.y + 12, 0xff3838, 4 + Math.round(frac * 16), 110);
        if (hv) hv.hurtT = 1;
        if (m.id !== this.me || this.role !== "hero") playFx(this, "slash", hv?.rx ?? m.x, (hv?.ry ?? m.y) - 4, { size: 28 + frac * 30, alpha: 0.85, rot: (m.kx || m.ky) ? Math.atan2(m.ky, m.kx) + 1.6 : Math.random() * 6.28, flip: Math.random() < 0.5 });
        if (m.id === this.me) {
          this.hitFx = Math.max(this.hitFx, 0.35 + frac * 2);
          this.shake(110 + frac * 280, 0.005 + frac * 0.035);
          this.punch(1.012 + frac * 0.09);
          play("hurtMe");
          this.onHurtMe();
          this.fps.onHurt(m.kx ?? 0, m.ky ?? 0, frac);
        } else play("hurt", m, 0.6);
        break;
      }
      case "die": {
        if (m.k === "lair") break;   // effondrement : voir « lairdown »
        // notre coup a achevé le monstre : marque de K.O. sur le réticule et son propre au coup final
        if (m.o && m.o === this.me && this.role === "hero") {
          const big = isBoss(m.k) || isChamp(m.k) || m.k === "brute";
          this.fps.onKillConfirm(big);
          playPan("killMe", big ? 1 : 0.8);
          if (settings.heroView !== "fps") this.ring(m.x, m.y, big ? 46 : 30, 0xff5040, 260);
        }
        if (isBoss(m.k)) {
          const c1 = m.k === "lich" ? 0x7ff0e0 : m.k === "spider" ? 0xc03050 : 0xff8040;
          const c2 = m.k === "lich" ? 0xe0fffa : m.k === "spider" ? 0x45304f : 0xfff0c0;
          for (let i = 0; i < 5; i++) this.time.delayedCall(i * 160, () => {
            this.burst(m.x + (Math.random() - 0.5) * 60, m.y + (Math.random() - 0.5) * 60, i % 2 ? c1 : c2, 18, 240);
            this.ring(m.x, m.y, 50 + i * 30, c1, 400);
          });
          if (m.k === "boss") { this.debris(m.x, m.y, "brute"); this.debris(m.x, m.y, "grunt"); }
          else { this.debris(m.x, m.y, m.k); this.debris(m.x, m.y, m.k); }
          if (m.k === "lich") play("wail", m, 1.2);
          this.decal(m.x, m.y, 0x200806, 2.5);
          for (let i = 0; i < 3; i++) this.time.delayedCall(250 + i * 280, () => playFx(this, "explosion", m.x + (Math.random() - 0.5) * 50, m.y + (Math.random() - 0.5) * 40, { size: 110 }));
          this.fps.onKill(m.x, m.y, c1, true); this.fps.onKill(m.x, m.y, c2, true);
          this.shake(700, 0.014);
          this.flash(300, 255, 220, 160);
          play("bossDie");
          break;
        }
        const col = m.k === "grunt" ? 0xe4dcc8 : m.k === "archer" ? 0x8fb070 : m.k === "necro" ? 0xb060ff : m.k === "spiderling" ? 0x6a4a78 : 0x6f8a3c;
        this.burst(m.x, m.y, col, m.k === "spiderling" ? 8 : 16, 180);
        if (this.heroCanSee(m.x, m.y)) this.time.delayedCall(m.k === "spiderling" ? 0 : 380, () => playFx(this, "smoke", m.x, m.y + 4, { size: m.k === "brute" ? 72 : 52, alpha: 0.85, depth: 7 }));
        this.fps.onKill(m.x, m.y, col, m.k === "brute" || isChamp(m.k));
        this.debris(m.x, m.y, m.k);
        play(m.k === "brute" ? "dieBig" : m.k === "necro" ? "wail" : m.k === "spiderling" ? "splat" : "dieBone", m);
        if (m.k === "brute" && isHero) this.shake(160, 0.006);
        break;
      }
      case "down":
        this.burst(m.x, m.y, 0xaa2020, 14, 140);
        this.decal(m.x, m.y, 0x6a1010, 1.1);
        if (m.id === this.me) { this.shake(320, 0.014); this.flash(260, 120, 0, 0); }
        play(m.id === this.me ? "down" : "hurt", m);
        break;
      case "lvl": {
        const v = this.heroes.get(m.id);
        if (v) { this.floatText(v.rx, v.ry - 34, `NIVEAU ${m.l} !`, "#ffd060", 18, 1200); this.ring(v.rx, v.ry, 40, 0xffd060, 500); }
        if (m.id === this.me) play("lvl");
        break;
      }
      case "open":
        // coffre ouvert : éclat à la couleur de la rareté
        this.burst(m.x, m.y, RARITY_COLORS[m.r] ?? 0xffd060, 10 + 6 * m.r, 140);
        if (m.r >= 1) this.ring(m.x, m.y, 40, RARITY_COLORS[m.r], 500);
        if (m.r >= LEG) { this.ring(m.x, m.y, 70, RARITY_COLORS[m.r], 900); this.burst(m.x, m.y, 0xfff0b0, 26, 220); }
        play("chest", m);
        play(m.r >= 1 ? "rare" : "coin", m, 0.7);
        break;
      case "drop":
        if (m.r >= 1 && this.heroCanSee(m.x, m.y)) this.ring(m.x, m.y, 26, RARITY_COLORS[m.r], 400);
        if (m.r >= LEG) {
          // légendaire : colonne de lumière, annonce et balise sur la carte (minimap)
          if (this.heroCanSee(m.x, m.y)) { this.ring(m.x, m.y, 60, RARITY_COLORS[m.r], 900); this.burst(m.x, m.y, 0xffd080, 30, 260); }
          this.fps.onLegend?.(m.x, m.y);
        }
        break;
      case "equip": {
        const v = this.heroes.get(m.id);
        if (v) this.floatText(v.rx, v.ry - 30, m.n, RARITY_CSS[m.r] ?? "#ffd060", m.r >= 1 ? 16 : 14, 1600);
        if (m.id === this.me) { play(m.r >= 1 ? "rare" : "coin"); this.fps.onItem({ id: m.id, k: m.k, tex: m.ic ? `ui_${m.ic}` : "", n: m.n, d: SLOT_NAMES[m.s as GearSlot] ?? "", color: RARITY_CSS[m.r], x: v?.rx ?? 0, y: v?.ry ?? 0 }); }
        break;
      }
      case "item": {
        this.fps.onItem(m);
        const rar = ITEMS[m.k as keyof typeof ITEMS]?.rarity ?? "common";
        const col = rar === "epic" ? "#ffb040" : rar === "rare" ? "#80b8ff" : "#ffd060";
        this.floatText(m.x, m.y - 10, m.n ? `${m.n} (${m.d})` : "+50 PV", m.n ? col : "#ff7090", rar === "common" ? 14 : 16, rar === "common" ? 1400 : 2200);
        this.burst(m.x, m.y, rar === "epic" ? 0xffb040 : rar === "rare" ? 0x80b8ff : 0xffd060, rar === "common" ? 10 : 22, 140);
        // l'icône de l'objet jaillit du coffre
        if (m.n && this.textures.exists(`it_${m.k}`) && this.heroCanSee(m.x, m.y)) {
          const ic = this.add.image(m.x, m.y - 6, `it_${m.k}`).setDepth(65).setScale(0.1);
          this.tweens.add({ targets: ic, y: m.y - 46, scale: 0.42, duration: 380, ease: "Back.easeOut" });
          this.tweens.add({ targets: ic, alpha: 0, delay: 1300, duration: 400, onComplete: () => ic.destroy() });
          if (rar !== "common") this.ring(m.x, m.y, 40, rar === "epic" ? 0xffb040 : 0x80b8ff, 500);
        }
        play(m.k === "potion" ? "potion" : rar === "common" ? "coin" : "rare", m);
        break;
      }
      case "pulse":
        this.ring(m.x, m.y, GAME.heartPulseRange, 0xff3050, 380);
        if (isHero) this.shake(150, 0.006);
        play("pulse", m);
        break;
      case "slam": {
        const def = MONSTERS[m.k as MonsterKind];
        const x = m.x + Math.cos(m.r) * def.range * 0.7, y = m.y + Math.sin(m.r) * def.range * 0.7;
        if (m.k === "boss") {
          const r = def.range + def.radius;
          this.ring(m.x + Math.cos(m.r) * r * 0.55, m.y + Math.sin(m.r) * r * 0.55, r * 0.7, 0xff7030, 300);
          playFx(this, "shockwave", m.x + Math.cos(m.r) * r * 0.55, m.y + Math.sin(m.r) * r * 0.55, { size: r * 1.4 * 64 / 112, depth: 5 });
          this.debrisCone(m.x, m.y, m.r, r);
          this.shake(220, 0.012);
          play("bossSlam", m);
          break;
        }
        if (m.k === "spider") {
          // morsure : crochets qui claquent
          const r = def.range + def.radius;
          this.ring(m.x + Math.cos(m.r) * r * 0.6, m.y + Math.sin(m.r) * r * 0.6, r * 0.5, 0xff4060, 220);
          this.sparks(m.x + Math.cos(m.r) * r * 0.7, m.y + Math.sin(m.r) * r * 0.7, Math.cos(m.r), Math.sin(m.r), 0xffffff, 8, 200);
          play("crit", m, 0.6); play("hiss", m, 0.4);
          break;
        }
        if (m.k !== "archer") {
          this.ring(x, y, def.range * 0.6, 0xff9050, 220);
          this.burst(x, y + 6, 0x8a7a6a, m.k === "brute" ? 8 : 4, 70);   // poussière soulevée par le coup
          // le sol tremble quand un coup s'abat tout près de son héros
          const meV = this.heroes.get(this.me);
          const d = meV ? Math.hypot(meV.rx - x, meV.ry - y) : Infinity;
          if (isHero && d < 170) this.shake(m.k === "brute" ? 140 : 70, (m.k === "brute" ? 0.007 : 0.003) * (1 - d / 240));
        }
        play(m.k === "brute" ? "slam" : m.k === "archer" ? "arrow" : "swing", m, 0.6);
        break;
      }
      case "spikes":
        this.burst(m.x, m.y, 0xdddddd, 6, 80);
        play("spikes", m);
        break;
      case "hand": this.handShadow(m); break;
      case "twitch": {
        // l'indice : un coffre piégé tressaille de temps en temps
        const img = this.pickups.get(m.id);
        if (img?.visible) {
          this.tweens.add({ targets: img, angle: { from: -7, to: 7 }, y: m.y - 2, duration: 70, yoyo: true, repeat: 2, onComplete: () => img.setAngle(0).setY(m.y) });
          if (isHero) play("click", m, 0.35);
        }
        break;
      }
      case "mimic": {
        this.ring(m.x, m.y, 30, 0xc040ff, 360);
        this.debris(m.x, m.y, "mimic");
        this.sparks(m.x, m.y - 6, 0, 0, 0xffffff, 10, 200);
        this.floatText(m.x, m.y - 26, "MIMIQUE !", "#e0a0ff", 17, 900);
        play("slap", m, 0.9); play("spawn", m, 0.6);
        if (m.id === this.me) this.shake(260, m.b ? 0.02 : 0.008);
        break;
      }
      case "burn":
        for (let i = 0; i < 4; i++) this.ember(m.x, m.y + 8, i % 2 ? 0xffc060 : 0xff6a20, 18);
        break;
      case "spawn":
        if (m.k === "mimic") break;
        this.ring(m.x, m.y, 26, 0x9a5cff, 400);
        this.burst(m.x, m.y, 0x9a5cff, 10, 90);
        if (this.heroCanSee(m.x, m.y)) {
          // colonne de lumière violette d'où sort le monstre
          const col = this.add.image(m.x, m.y + 10, "spark").setTint(0xb080ff).setOrigin(0.5, 1).setDepth(28).setBlendMode(Phaser.BlendModes.ADD).setScale(3, 0.2).setAlpha(0.8);
          this.tweens.add({ targets: col, scaleY: 9, scaleX: 0.6, alpha: 0, duration: 380, ease: "Quad.easeOut", onComplete: () => col.destroy() });
        }
        play("spawn", m, isHero ? 0.5 : 0.8);
        break;
      case "trap":
        if (!isHero) { this.ring(m.x, m.y, 18, 0xffd060, 300); this.burst(m.x, m.y + 6, 0x8a7a6a, 6, 60); play("trapSet", m); }
        break;
      case "trapMove":
        // la main du Maître a déplacé un piège : poussière à l'ancien endroit, sceau au nouveau
        if (!isHero) {
          this.burst(m.ox, m.oy, 0x8a7a6a, 8, 70);
          this.ring(m.x, m.y, 20, 0xe0b0ff, 320);
          this.burst(m.x, m.y + 6, 0xc9a0ff, 6, 60);
          play("drop", m);
        }
        break;
      case "slap": {
        // gifle du Maître : le monstre s'aplatit, puis file en trombe
        let hit: MonView | undefined, bd = 40;
        for (const v of this.monsters.values()) { const d = Math.hypot(v.rx - m.x, v.ry - m.y); if (d < bd) { bd = d; hit = v; } }
        if (hit) { hit.squash = 1.4; hit.flashUntil = this.time.now + 90; }
        this.sparks(m.x, m.y - 6, 0, 0, 0xffe0a0, 10, 220);
        this.ring(m.x, m.y, 22, 0xffb060, 240);
        this.floatText(m.x, m.y - 22, "CLAC !", "#ffcf80", 15, 600);
        play("slap", m, isHero ? 0.6 : 1);
        if (this.role === "dm") this.shake(70, 0.003);
        break;
      }
      case "skill": this.skillFx(m); break;
      case "heal":
        this.floatText(m.x, m.y, `+${m.v}`, m.src === "fountain" ? "#8fd8ff" : "#7dff8a", 15, 900);
        if (m.src === "orb") { this.burst(m.x, m.y + 16, 0xff4060, 8, 90); if (m.id === this.me) play("potion"); }
        if (m.src === "fountain") { this.burst(m.x, m.y + 16, 0x9fd8ff, 6, 80); if (m.id === this.me) play("fountain"); }
        else if (m.id === this.me) play("heal");
        if (m.src !== "orb" && m.src !== "fountain") { const hv = this.heroes.get(m.id); playFx(this, "heal", hv?.rx ?? m.x, (hv?.ry ?? m.y) + 14, { size: 76, alpha: 0.85, depth: 14 }); }
        break;
      case "boom":
        playFx(this, "explosion", m.x, m.y, { size: (m.r ?? 42) * 2.2 });
        this.ring(m.x, m.y, m.r ?? 42, 0xff8020, 260);
        this.burst(m.x, m.y, 0xffa040, 12, 160);
        this.decal(m.x, m.y, 0x201008, 0.9);
        play("boom", m, 0.7);
        break;
      case "respawn":
        this.ring(m.x, m.y, 30, 0x60c0ff, 500);
        play("respawn", m);
        break;
      case "revive":
        this.ring(m.x, m.y, 44, 0xfff2b0, 600);
        this.burst(m.x, m.y, 0xfff2b0, 16, 160);
        this.floatText(m.x, m.y - 20, "Relevé !", "#fff2b0", 16, 1200);
        play("revive", m);
        break;
      case "perk": {
        const v = this.heroes.get(m.id);
        if (v) this.floatText(v.rx, v.ry - 34, m.n, "#c9a0ff", 15, 1300);
        if (m.id === this.me) play("perk");
        break;
      }
      // ── Sorts du Maître ──
      case "dark":
        play("dark");
        if (isHero) this.flash(300, 0, 0, 0);
        break;
      case "curse": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.ring(x, y, 34, 0xb060ff, 600);
        this.burst(x, y, 0xb060ff, 14, 120);
        this.floatText(x, y - 30, "Maudit !", "#d090ff", 17, 1300);
        play("curse", { x, y });
        break;
      }
      case "cleanse": {
        this.ring(m.x, m.y, 30, 0xffffff, 500);
        this.floatText(m.x, m.y - 30, "Purifié", "#ffffff", 14, 1000);
        play("cleanse", m);
        break;
      }
      case "cast": play("cast", m, 0.8); break;
      case "raise": {
        // trait d'énergie du nécromancien vers le squelette qui se relève
        if (this.heroCanSee(m.x, m.y) || this.heroCanSee(m.fx, m.fy)) {
          const g = this.add.graphics().setDepth(27);
          g.lineStyle(3, 0xb060ff, 0.8).lineBetween(m.fx, m.fy, m.x, m.y);
          this.tweens.add({ targets: g, alpha: 0, duration: 400, onComplete: () => g.destroy() });
        }
        this.ring(m.x, m.y, 28, 0xb060ff, 450);
        this.burst(m.x, m.y, 0xece4d0, 10, 120);
        play("raise", m);
        break;
      }
      // ── Gardien du cœur ──
      case "boss": this.bossAwaken(m.x, m.y, m.k); break;
      case "bossRage": {
        const col = m.k === "lich" ? 0x7ff0e0 : m.k === "spider" ? 0xff3040 : 0xff3010;
        this.ring(m.x, m.y, 70, col, 500);
        this.burst(m.x, m.y, col, 24, 220);
        this.shake(300, 0.008);
        play(m.k === "lich" ? "lichCall" : m.k === "spider" ? "hiss" : "roar", m, 0.9);
        break;
      }
      // ── Liche ──
      case "blink":
        this.burst(m.x, m.y, 0x7ff0e0, 16, 180); this.ring(m.x, m.y, 40, 0x7ff0e0, 300);
        this.burst(m.tx, m.ty, 0xd0fff8, 16, 180); this.ring(m.tx, m.ty, 40, 0x7ff0e0, 400);
        play("blink", { x: m.tx, y: m.ty });
        break;
      case "volley":
        this.burst(m.x + Math.cos(m.r) * 16, m.y + Math.sin(m.r) * 16, 0x7ff0e0, 12, 160);
        play("soulVolley", m);
        break;
      // ── Reine araignée ──
      case "leap":
        this.burst(m.x, m.y + 10, 0x8a7a6a, 10, 120);
        play("leap", m);
        break;
      case "land": {
        playFx(this, "shockwave", m.x, m.y, { size: m.r * 2 * 64 / 112, depth: 5 });
        this.ring(m.x, m.y, m.r, 0xff4050, 320);
        this.burst(m.x, m.y + 6, 0x8a7a6a, 18, 220);
        this.decal(m.x, m.y, 0x201810, 1.6);
        const me = this.heroes.get(this.me);
        if (isHero && me && Math.hypot(me.rx - m.x, me.ry - m.y) < 320) this.shake(220, 0.01);
        play("land", m);
        break;
      }
      case "nest":
        // un repaire crache une fournée de monstres
        if (this.role === "dm" || this.heroCanSee(m.x, m.y)) {
          this.burst(m.x, m.y - 4, LAIR_TINT[m.k] ?? 0xffffff, 6 + 3 * m.n, 110);
          this.ring(m.x, m.y, 30, LAIR_TINT[m.k] ?? 0xffffff, 350);
          play("raise", m, 0.45);
        }
        break;
      case "lairdown": {
        // le repaire s'effondre : éboulis, poussière, lueur qui s'éteint
        const c = LAIR_TINT[m.k] ?? 0xffffff;
        this.burst(m.x, m.y, 0x6e6470, 26, 220);
        this.burst(m.x, m.y - 6, c, 18, 160);
        this.ring(m.x, m.y, 70, c, 500);
        this.decal(m.x, m.y, 0x15101a, 1.8);
        if (this.heroCanSee(m.x, m.y)) this.shake(220, 0.008);
        play("dieBig", m); play("wallHit", m, 0.8);
        break;
      }
      // ── Puits de mana (08/12) ──
      case "wellon":
        this.ring(m.x, m.y, 60, 0x60b0ff, 600);
        this.burst(m.x, m.y - 10, 0x7fc8ff, 16, 160);
        play("fountain", m, 0.8);
        break;
      case "gobfill":
        if (this.heroCanSee(m.x, m.y)) this.burst(m.x, m.y - 12, 0x7fc8ff, 6, 90);
        break;
      case "gobspill":
        if (this.heroCanSee(m.x, m.y)) { this.burst(m.x, m.y - 8, 0x7fc8ff, 14, 170); this.floatText(m.x, m.y - 30, "Mana renversée !", "#8fd0ff", 14, 1200); }
        break;
      case "welldrop":
        if (this.role === "dm") { this.floatText(m.x, m.y - 40, `+${m.v} mana`, "#8fd0ff", 15, 1100); this.ring(m.x, m.y, 40, 0x60b0ff, 400); }
        break;
      case "unitup":
        if (this.role === "dm") play("talent"); else play("roar", undefined, 0.35);
        break;
      case "lairtier":
        play("roar", undefined, this.role === "dm" ? 0.7 : 0.45);
        break;
      case "spit": play("spit", m); break;
      case "web":
        this.burst(m.x, m.y, 0xeef4ff, 14, 160);
        play("splat", m);
        break;
      case "brood":
        if (this.heroCanSee(m.x, m.y) || this.heroCanSee(m.fx, m.fy)) {
          const g = this.add.graphics().setDepth(27);
          g.lineStyle(2, 0xeef4ff, 0.6).lineBetween(m.fx, m.fy, m.x, m.y);
          this.tweens.add({ targets: g, alpha: 0, duration: 500, onComplete: () => g.destroy() });
        }
        this.burst(m.x, m.y, 0x6a4a78, 10, 120);
        play("skitter", m);
        break;
      // ── Salles spéciales ──
      case "pact": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.ring(m.x, m.y, 60, 0xb060ff, 700);
        this.ring(x, y, 34, 0xff4060, 600);
        this.burst(m.x, m.y - 10, 0xc070ff, 24, 200);
        this.floatText(x, y - 34, `Pacte : +${Math.round((ROOMS.altar.dmgMult - 1) * 100)} % dégâts, maudit`, "#e0a0ff", 15, 1800);
        if (m.id === this.me) this.flash(300, 90, 20, 120);
        play("pact", m);
        break;
      }
      // ── Objets rares, grimoire, forge, prison ──
      case "zap": {
        const p: number[] = m.p ?? [];
        const g = this.add.graphics().setDepth(31).setBlendMode(Phaser.BlendModes.ADD);
        for (const [w, col, a] of [[5, 0x6080ff, 0.5], [2, 0xf0f4ff, 1]] as const) {
          g.lineStyle(w, col, a).beginPath();
          for (let i = 0; i + 3 < p.length; i += 2) {
            const x0 = p[i], y0 = p[i + 1], x1 = p[i + 2], y1 = p[i + 3];
            g.moveTo(x0, y0);
            for (let k = 1; k < 4; k++) g.lineTo(x0 + (x1 - x0) * k / 4 + (Math.random() - 0.5) * 14, y0 + (y1 - y0) * k / 4 + (Math.random() - 0.5) * 14);
            g.lineTo(x1, y1);
          }
          g.strokePath();
        }
        this.tweens.add({ targets: g, alpha: 0, duration: 260, onComplete: () => g.destroy() });
        for (let i = 2; i + 1 < p.length; i += 2) this.burst(p[i], p[i + 1], 0xc0d0ff, 5, 90);
        play("zap", { x: p[0], y: p[1] });
        break;
      }
      case "freeze": this.burst(m.x, m.y, 0xbfe8ff, 10, 90); playFx(this, "ice", m.x, m.y + 12, { size: 40, depth: 16 }); play("freeze", m, 0.7); break;
      case "block": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.ring(x, y, 26, 0xffe08a, 300);
        this.burst(x, y - 6, 0xfff0b0, 10, 140);
        this.floatText(x, y - 30, "Bloqué !", "#ffe08a", 14);
        play("block", { x, y });
        break;
      }
      case "phoenix": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.ring(x, y, 70, 0xff9030, 600);
        this.burst(x, y, 0xffb040, 30, 260);
        for (let i = 0; i < 14; i++) this.time.delayedCall(i * 40, () => this.ember(x, y, i % 2 ? 0xffd060 : 0xff6020, 40));
        this.floatText(x, y - 36, "Renaissance !", "#ffb040", 18, 1400);
        if (m.id === this.me) this.flash(350, 255, 160, 60);
        play("phoenix", { x, y });
        break;
      }
      case "soul":
        this.burst(m.x, m.y, 0x9a60ff, 12, 120);
        if (this.role === "dm") { this.floatText(m.x, m.y - 30, `+${m.v} mana`, "#c0a0ff", 16, 1200); play("soul", m); }
        break;
      case "meteorWarn": {
        this.fps.onZone(m.x, m.y, m.r, 0xff7020, m.d);
        const g = this.add.graphics().setDepth(55).setPosition(m.x, m.y);
        this.tweens.addCounter({
          from: 0, to: 1, duration: m.d * 1000,
          onUpdate: (tw) => {
            const k = tw.getValue() ?? 0;
            g.clear();
            g.lineStyle(2, 0xffa040, 0.5 + 0.5 * k).strokeCircle(0, 0, m.r);
            g.fillStyle(0xff7020, 0.1 + 0.25 * k).fillCircle(0, 0, m.r * k);
          },
          onComplete: () => g.destroy(),
        });
        // le rocher enflammé tombe en diagonale
        const rock = this.add.image(m.x - 120, m.y - 220, "flame").setDepth(56).setScale(2.2).setBlendMode(Phaser.BlendModes.ADD);
        this.tweens.add({ targets: rock, x: m.x, y: m.y, duration: m.d * 1000, ease: "Quad.easeIn", onComplete: () => rock.destroy() });
        play("meteor", m);
        break;
      }
      case "meteor":
        playFx(this, "explosion", m.x, m.y, { size: m.r * 2.4 });
        this.ring(m.x, m.y, m.r, 0xff8020, 380);
        this.burst(m.x, m.y, 0xff9030, 28, 280);
        this.decal(m.x, m.y, 0x201008, 2.2);
        if (this.heroCanSee(m.x, m.y)) this.shake(220, 0.01);
        play("boom", m, 1); play("land", m, 0.6);
        break;
      case "ward":
        this.ring(m.x, m.y, m.r, 0xffe08a, 500);
        this.ring(m.x, m.y, m.r * 0.5, 0xffffff, 400);
        this.burst(m.x, m.y, 0xfff0b0, 18, 200);
        play("ward", m);
        break;
      case "tome": {
        const v = this.heroes.get(m.id);
        if (v) this.burst(v.rx, v.ry - 10, m.k === "meteor" ? 0xff9040 : m.k === "chain" ? 0x90b0ff : 0xffe08a, 8, 90);
        play("tome", m, 0.8);
        break;
      }
      case "fizzle":
        if (m.id === this.me) { this.floatText(m.x, m.y - 30, "Aucune cible", "#c0c0d0", 13); play("error"); }
        break;
      case "read": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.ring(m.x, m.y, 40, 0xb080ff, 500);
        for (let i = 0; i < 10; i++) this.time.delayedCall(i * 50, () => this.ember(m.x, m.y - 20, 0xc090ff, 40));
        this.floatText(x, y - 34, `Grimoire : ${m.n} [F]`, "#d0b0ff", 15, 1800);
        play("read", m);
        break;
      }
      case "forge": {
        const v = this.heroes.get(m.id);
        const x = v ? v.rx : m.x, y = v ? v.ry : m.y;
        this.sparks(m.x, m.y - 12, 0, -1, 0xffb040, 20, 260);
        this.ring(m.x, m.y, 36, 0xff9040, 400);
        this.floatText(x, y - 34, "Arme reforgée !", "#ffb060", 16, 1600);
        if (this.heroCanSee(m.x, m.y)) this.shake(120, 0.004);
        play("anvil", m);
        break;
      }
      // ── Étape 3 de la vision ──
      case "shortcut":
        this.ring(m.x, m.y, 90, 0xffd040, 900);
        this.burst(m.x, m.y, 0x8a7a6a, 30, 220);
        if (this.role === "dm" || this.heroCanSee(m.x, m.y)) this.shake(300, 0.008);
        play("rocks", m);
        break;
      case "secret":
        this.ring(m.x, m.y, 60, 0xffe080, 700);
        this.burst(m.x, m.y, 0x8a7a6a, 18, 160);
        play("rocks", m, 0.7); play("rare", m, 0.6);
        break;
      case "hollow": if (m.id === this.room?.sessionId) play("tick", m, 0.8); break;
      case "sluice":
        this.ring(m.x, m.y, 110, 0x60d0ff, 800);
        play("splat", m); play("rumble", m, 0.4);
        break;
      case "sluiceoff": break;
      case "trial":
        this.ring(m.x, m.y, TRIAL.ring, 0xff4040, 900);
        this.shake(260, 0.006);
        play("roar", m); play("elite", m);
        break;
      case "trialwin":
        this.ring(m.x, m.y, 100, 0xffd84a, 900);
        this.burst(m.x, m.y, 0xffd84a, 30, 240);
        play("rare", m);
        break;
      case "trialfail": play("wail", m, 0.6); break;
      case "vanish": this.burst(m.x, m.y, 0xb0a0ff, 14, 120); break;
      // ── Étape 2 de la vision ──
      case "siege": play("heartbeat", undefined, 0.8); this.shake(260, 0.005); break;
      case "siegepick": play("order"); break;
      case "collapse":
        this.ring(m.x, m.y, 140, 0xff4060, 900);
        this.shake(600, 0.012);
        play("rocks"); play("chains");
        break;
      case "rumble":
        if (this.role === "hero") { this.shake(m.big ? 700 : 420, m.big ? 0.008 : 0.004); play("rumble", undefined, m.big ? 0.9 : 0.55); }
        break;
      case "tide": if (this.role === "dm" && m.n > 0) play("spawn", undefined, 0.6); break;
      case "annex":
        this.ring(m.x, m.y, 80, 0xb060ff, 800);
        if (this.role === "dm" || this.heroCanSee(m.x, m.y)) play("pact", m, 0.6);
        break;
      case "purify":
        this.ring(m.x, m.y, 100, 0xa0e8ff, 900);
        this.burst(m.x, m.y, 0xd0f4ff, 26, 220);
        play("holy", m);
        break;
      case "herseset": this.ring(m.x, m.y, 30, 0x9a9ab0, 400); play("trapSet", m, 0.7); break;
      case "hersewarn": play("chains", m, 0.6); break;
      case "hersedown":
        this.burst(m.x, m.y, 0x8a8a98, 12, 140);
        if (this.role === "dm" || this.heroCanSee(m.x, m.y)) this.shake(160, 0.005);
        play("slam", m);
        break;
      case "herseup": play("chains", m, 0.4); break;
      case "nemesis":
        this.ring(m.x, m.y, 70, 0xff8030, 800);
        this.floatText(m.x, m.y - 46, `${m.n}, Némésis`, "#ffb070", 16, 2200);
        play("roar", m, 0.7);
        break;
      case "nemdown":
        this.ring(m.x, m.y, 90, 0xffd040, 900);
        this.burst(m.x, m.y, 0xffc060, 30, 240);
        play("rare", m);
        break;
      case "warcry":
        this.ring(m.x, m.y, m.r ?? 160, 0xff5030, 700);
        play("roar", m, 0.8);
        break;
      case "savings": break;
      case "wave":
        this.ring(m.x, m.y, 60, 0xff7040, 600);
        if (this.role === "dm" || this.heroCanSee(m.x, m.y)) this.burst(m.x, m.y, 0x8a6a40, 18, 160);
        play("roar", undefined, 0.55);
        break;
      case "escape":
        this.ring(m.x, m.y, 40, 0xff5040, 500);
        this.floatText(m.x, m.y - 30, `Un pillard s'échappe ! ${m.n}/${m.of}`, "#ff9070", 15, 1800);
        play("wallHit", m);
        if (this.heroCanSee(m.x, m.y)) this.shake(100, 0.003);
        break;
      case "barricade":
        this.ring(m.x, m.y, 40, 0xffc060, 500);
        this.floatText(m.x, m.y - 40, "Barricade réparée", "#ffd090", 14, 1500);
        play("anvil", m, 0.7);
        break;
      case "lever":
        this.ring(m.x, m.y, 50, 0xffd040, 500);
        this.sparks(m.x, m.y - 10, 0, -1, 0xffd040, 16, 220);
        this.floatText(m.x, m.y - 44, `Levier ${m.n}/${m.of}`, "#ffe080", 16, 1800);
        if (this.heroCanSee(m.x, m.y)) this.shake(140, 0.004);
        play("lever", m); play("rumble", m, 0.35);
        break;
      case "sabwarn":
        this.ring(m.x, m.y, SPELLS.sabotage.guard, 0xff4030, 700);
        this.fps.onZone(m.x, m.y, SPELLS.sabotage.guard, 0xff4030, m.d, "Le Maître sabote ce levier : approchez !");
        play("rumble", m, 0.8);
        break;
      case "sabstop":
        this.floatText(m.x, m.y - 44, "Sabotage déjoué !", "#a8f0b8", 15, 1600);
        this.ring(m.x, m.y, 50, 0x80f0a0, 500);
        play("anvil", m, 0.6);
        break;
      case "sabotage":
        this.ring(m.x, m.y, 70, 0xff4030, 700);
        this.burst(m.x, m.y - 10, 0xff6040, 18, 200);
        this.floatText(m.x, m.y - 44, `Levier saboté : ${m.n}/${m.of}`, "#ff9070", 16, 2000);
        if (this.heroCanSee(m.x, m.y)) this.shake(160, 0.005);
        play("chains", m);
        break;
      case "chain":
        this.ring(m.x, m.y, 40, 0xc8d0dc, 500);
        this.sparks(m.x, m.y - 8, 0, -1, 0xe0e8f0, 12, 180);
        this.floatText(m.x, m.y - 44, "Levier enchaîné", "#dfe6f0", 15, 1600);
        play("chains", m, 0.7);
        break;
      case "gates":
        this.ring(m.x, m.y, 120, 0xff4060, 900);
        this.shake(380, 0.008);
        play("gate", m); play("chains", m, 0.6);
        break;
      case "free":
        this.ring(m.x, m.y, 60, 0x80f0a0, 600);
        this.burst(m.x, m.y, 0xa0f0b0, 20, 200);
        this.floatText(m.x, m.y - 40, "Un chevalier rejoint les héros !", "#a8f0b8", 15, 2000);
        play("chains", m);
        break;
      case "dmlvl": play("dmlvl", undefined, this.role === "dm" ? 1 : 0.5); break;
      case "talent": if (this.role === "dm") play("talent"); break;
      // ── Coup de pied des héros, Main du Maître (08/12) ──
      case "kick": {
        if (m.id !== this.me) { this.kickArc(m.id, m.r); play("swing", m, 0.5); }
        if (m.n > 0) {
          play("crit", m, m.id === this.me ? 0.9 : 0.5);
          if (m.id === this.me) { this.shake(110, 0.004); this.fps.onKickHit(); }
        }
        break;
      }
      case "mchasm":
        this.burst(m.x, m.y, 0x3a2a1a, 14, 120);
        this.floatText(m.x, m.y - 20, "Dans le gouffre !", "#ffd890", 16, 1100);
        play("fall", m, 0.9);
        break;
      case "handdrop": this.handDescend(m.x, m.y, m.d); break;
      case "handland":
        playFx(this, "shockwave", m.x, m.y, { size: m.r * 2 * 64 / 112, alpha: 0.6, depth: 5 });
        this.ring(m.x, m.y, m.r, 0x9a6cff, 420);
        this.burst(m.x, m.y, 0x6a5a7a, 22, 220);
        this.decal(m.x, m.y, 0x1a1020, 1.6);
        play("bossSlam", m, 0.9);
        if (this.role === "hero") { const me = this.heroes.get(this.me); if (me && Math.hypot(me.rx - m.x, me.ry - m.y) < 10 * TILE) { this.shake(320, 0.012); this.punch(1.04); } }
        break;
      case "handup":
        this.implode(m.x, m.y, 90, 0x9a6cff, 420);
        this.burst(m.x, m.y, 0xb070ff, 14, 140);
        play("release", m);
        break;
      case "handdown":
        for (let i = 0; i < 3; i++) this.time.delayedCall(i * 140, () => this.burst(m.x + (Math.random() - 0.5) * 30, m.y + (Math.random() - 0.5) * 30, i % 2 ? 0x9a6cff : 0x2a1a3a, 16, 200));
        this.ring(m.x, m.y, 80, 0x9a6cff, 500);
        playFx(this, "explosion", m.x, m.y, { size: 90 });
        play("bossDie", m, 0.7);
        if (this.role === "hero") { this.shake(300, 0.01); this.floatText(m.x, m.y - 40, "La Main est repoussée !", "#d8b8ff", 18, 1500); }
        break;
      case "handwind": play(m.k === 1 ? "windup" : "grab", m, 0.9); break;
      case "handslap":
        playFx(this, "slash", m.x + Math.cos(m.r) * 30, m.y + Math.sin(m.r) * 30, { size: 70, alpha: 0.9, rot: m.r + 1.6 });
        this.sparks(m.x + Math.cos(m.r) * 30, m.y + Math.sin(m.r) * 30 + 6, Math.cos(m.r), Math.sin(m.r), 0xd8b8ff, 10, 260);
        play("slap", m, 1);
        if (m.n > 0 || m.toss) this.shake(140, 0.006);
        break;
      case "handgrab": {
        if (!m.id) { play("whirl", m, 0.4); break; }
        play("grab", m, 1);
        this.burst(m.x, m.y, 0x9a6cff, 10, 120);
        const v = this.heroes.get(m.id);
        if (v) this.floatText(v.rx, v.ry - 40, m.id === this.me ? "Saisi ! Martèle le clic !" : "Saisi !", "#d8b8ff", 17, 1300);
        if (m.id === this.me) { this.shake(260, 0.012); this.flash(200, 90, 40, 140); }
        break;
      }
      case "handlet":
        if (m.k === "free") { this.ring(m.x, m.y, 40, 0xfff0c0, 380); if (m.id === this.me) this.floatText(m.x, m.y - 40, "Libéré !", "#fff0c0", 17, 1000); }
        else play("drop", m, 0.8);
        break;
      case "possess":
        if (m.on) {
          // des anneaux se referment sur le boss, puis l'onde repart
          for (let i = 0; i < 3; i++) this.time.delayedCall(i * 130, () => this.implode(m.x, m.y, 150 - i * 30, 0xff5ad0, 420));
          this.time.delayedCall(480, () => { this.ring(m.x, m.y, 90, 0xff5ad0, 500); this.burst(m.x, m.y, 0xd070ff, 26, 240); });
          for (let i = 0; i < 12; i++) this.time.delayedCall(i * 45, () => this.ember(m.x, m.y - 6, i % 2 ? 0xff5ad0 : 0xb070ff, 60));
          if (isHero && this.heroCanSee(m.x, m.y)) { this.shake(260, 0.006); this.flash(220, 120, 40, 160); }
          play("possess", m);
        } else {
          this.ring(m.x, m.y, 60, 0xb070ff, 500);
          this.burst(m.x, m.y, 0xd070ff, 12, 140);
          play("release", m);
        }
        break;
      case "elite":
        this.ring(m.x, m.y, 34, 0xffd060, 450);
        play("elite", m);
        break;
      case "order":
        if (this.role === "dm") {
          this.ring(m.x, m.y, 30, 0xff5070, 400);
          play("order");
        }
        break;
      case "bossWind": play("bossWind", m, 0.8); break;
      case "charge":
        this.ring(m.x, m.y, 36, 0xffa060, 250);
        play("charge", m);
        break;
      case "bossWall":
        this.burst(m.x, m.y, 0x9a8a7a, 18, 200);
        this.ring(m.x, m.y, 50, 0xb0a090, 300);
        if (isHero) this.shake(250, 0.01);
        play("wallHit", m);
        break;
      case "bossNova":
        this.ring(m.x, m.y, m.r, 0xff8020, 380);
        this.ring(m.x, m.y, m.r * 0.6, 0xffd080, 300);
        this.burst(m.x, m.y, 0xff9030, 26, 300);
        this.decal(m.x, m.y, 0x201008, 2.6);
        this.shake(280, 0.012);
        play("boom", m, 1); play("bossSlam", m, 0.8);
        break;
      case "shield":
        this.ring(m.x, m.y, GAME.heartRadius + 18, 0x9fd8ff, 260);
        this.burst(m.x, m.y - 10, 0xbfe8ff, 6, 120);
        play("shield", m);
        break;
      case "flame": play("flame", m, 0.7); break;
      case "pitcreak": play("creak", m); break;
      case "fall":
      case "chasm":   // trappe, ou chute dans un gouffre
        this.burst(m.x, m.y, 0x3a2a1a, 12, 100);
        play("fall", m);
        if (m.id === this.me) this.flash(250, 0, 0, 0);
        break;
      case "rockwarn": this.rockWarning(m.x, m.y, m.d); play("rumble", m); break;
      // ── Pouvoirs du Maître : Gel, Bourrasque, caisses lancées ──
      case "freezewarn":
        this.groundWarning(m.x, m.y, m.r, 0x9fdcff, m.d, "fill", "Givre : sortez du cercle !");
        play("cast", m, 0.7);
        if (this.role === "hero") { const me = this.heroes.get(this.me); if (me && Math.hypot(me.rx - m.x, me.ry - m.y) < m.r + 40) this.floatText(me.rx, me.ry - 40, "Givre ! Sors du cercle", "#bfe8ff", 15, 900); }
        break;
      case "freeze": {
        playFx(this, "ice", m.x, m.y + m.r * 0.35, { size: m.r * 1.9, depth: 14 });
        this.ring(m.x, m.y, m.r, 0xbfe8ff, 450);
        this.burst(m.x, m.y, 0xd8f4ff, 18, 160);
        play("freeze", m, 1);
        for (const id of m.ids ?? []) {
          const v = this.heroes.get(id);
          if (!v) continue;
          this.floatText(v.rx, v.ry - 36, "Gelé !", "#bfe8ff", 16, 1200);
          playFx(this, "ice", v.rx, v.ry + 14, { size: 44, depth: 16, speed: 0.8 });
          if (id === this.me) { this.flash(220, 160, 220, 255); this.shake(160, 0.004); }
        }
        break;
      }
      // ── Gestes de la main du Maître (11/12) : Poing du ciel, Claque ──
      case "punchwarn":
        this.groundWarning(m.x, m.y, m.r, 0x9a6cff, m.d, "fill", "Un poing tombe du ciel : écartez-vous !");
        this.fistFx(m, "punch");
        play("rumble", m, 0.7);
        break;
      case "smackwarn":
        this.groundWarning(m.x, m.y, m.r, 0xff90c0, m.d, "fill", "Claque !");
        this.fistFx(m, "smack");
        play("grab", m, 0.6);
        break;
      case "punch": {
        playFx(this, "shockwave", m.x, m.y, { size: m.r * 2.4 * 64 / 112, alpha: 0.7, depth: 5 });
        this.ring(m.x, m.y, m.r, 0xd8a0ff, 420);
        this.ring(m.x, m.y, m.r * 1.6, 0x9a6cff, 600);
        this.burst(m.x, m.y, 0x8a7a6a, 26, 300);
        this.decal(m.x, m.y, 0x120a18, 2.2);
        play("boom", m, 0.9); play("slap", m, 1);
        const near = this.role === "dm" ? 1 : (() => { const me = this.heroes.get(this.me); return me ? Math.max(0, 1 - Math.hypot(me.rx - m.x, me.ry - m.y) / (m.r * 5)) : 0; })();
        if (near > 0) this.shake(320, 0.012 * near + 0.003);
        for (const id of m.ids ?? []) {
          const v = this.heroes.get(id);
          if (!v) continue;
          this.floatText(v.rx, v.ry - 36, "Assommé !", "#d8b8ff", 16, 1100);
          if (id === this.me) this.flash(200, 120, 60, 200);
        }
        this.onFist(m, "punch", true);
        break;
      }
      case "smack": {
        const dx = m.dx ?? 1, dy = m.dy ?? 0;
        for (let i = 0; i < 10; i++) {
          // traînée de poussière dans le sens du revers
          const o = (Math.random() - 0.5) * m.r * 1.2, sx = m.x - dx * m.r * 0.6 - dy * o, sy = m.y - dy * m.r * 0.6 + dx * o;
          const d = this.add.image(sx, sy, "spark").setTint(0xffd0e8).setDepth(26).setBlendMode(Phaser.BlendModes.ADD).setScale(0.5, 0.25).setRotation(Math.atan2(dy, dx));
          this.tweens.add({ targets: d, x: sx + dx * (80 + Math.random() * 60), y: sy + dy * (80 + Math.random() * 60), alpha: 0, duration: 380, onComplete: () => d.destroy() });
        }
        this.burst(m.x, m.y, 0xc8b0a0, 12, 220);
        play("slap", m, 1);
        for (const id of m.ids ?? []) {
          const v = this.heroes.get(id);
          if (!v) continue;
          this.floatText(v.rx, v.ry - 36, "Claque !", "#ffb0d0", 17, 1000);
          if (id === this.me) { this.shake(260, 0.011); this.flash(160, 255, 120, 180); }
        }
        if (this.role === "dm") this.shake(160, 0.004);
        this.onFist(m, "smack", true);
        break;
      }
      case "gustwarn": this.groundWarning(m.x, m.y, m.r, 0xe0e8f0, m.d, "swirl", "Bourrasque : écartez-vous !"); play("rumble", m, 0.6); break;
      case "gust":
        playFx(this, "shockwave", m.x, m.y, { size: m.r * 2 * 64 / 112, alpha: 0.55, depth: 5 });
        this.ring(m.x, m.y, m.r, 0xf0f4ff, 380);
        this.ring(m.x, m.y, m.r * 0.5, 0xffffff, 260);
        this.burst(m.x, m.y, 0xc8c0b0, 20, 320);
        play("whirl", m, 1);
        break;
      case "throw": this.groundWarning(m.x, m.y, m.r, m.k === "barrel" ? 0xff8030 : 0xffc060, m.d, "fill", m.k === "barrel" ? "Un tonneau arrive : écartez-vous !" : "Une caisse arrive : écartez-vous !"); play("grab", m, 0.8); break;
      case "smash":
        if (m.k === "barrel") {
          playFx(this, "explosion", m.x, m.y, { size: m.r * 2.2 });
          this.ring(m.x, m.y, m.r, 0xff8030, 400);
          this.burst(m.x, m.y, 0xff9030, 24, 280);
          this.decal(m.x, m.y, 0x201008, 1.8);
          play("boom", m, 1);
        } else {
          this.ring(m.x, m.y, m.r, 0xd0a060, 300);
          play("wallHit", m, 1);
        }
        this.burst(m.x, m.y, 0x8a5428, 16, 220);
        if (this.heroCanSee(m.x, m.y)) {
          for (let i = 0; i < 6; i++) {
            // planches qui volent
            const a = Math.random() * Math.PI * 2, d = 20 + Math.random() * 30;
            const pl = this.add.rectangle(m.x, m.y, 10, 3, 0x7a4e2c).setDepth(30).setRotation(a);
            this.tweens.add({ targets: pl, x: m.x + Math.cos(a) * d, y: m.y + Math.sin(a) * d, angle: 360, duration: 380, ease: "Quad.easeOut" });
            this.tweens.add({ targets: pl, alpha: 0, delay: 1200, duration: 600, onComplete: () => pl.destroy() });
          }
          const me = this.heroes.get(this.me);
          this.shake(m.k === "barrel" ? 260 : 160, me && Math.hypot(me.rx - m.x, me.ry - m.y) < 200 ? 0.009 : 0.004);
        }
        break;
      case "propdrop": this.burst(m.x, m.y, 0x8a7a6a, 6, 60); break;
      // objets du décor frappés / brisés par les héros (retour de test du 08/12)
      case "propHit": {
        this.burst(m.x, m.y, 0x8a5428, 6, 90);
        play("wallHit", m, 0.5);
        const v = [...this.props.values()].find((o) => Math.hypot(o.rx - m.x, o.ry - m.y) < 4);
        if (v) this.tweens.add({ targets: v.img, angle: { from: -8, to: 0 }, duration: 160, ease: "Back.easeOut" });
        break;
      }
      case "break": {
        const col = m.k === "urn" ? 0x5a4070 : m.k === "candle" ? 0xd8c8a0 : 0x8a5428;
        this.burst(m.x, m.y, col, 14, 160);
        if (m.k === "candle") this.burst(m.x, m.y - 14, 0xffc070, 8, 80);
        play(m.k === "barrel" ? "boom" : m.k === "urn" ? "splat" : "wallHit", m, 0.8);
        if (m.k === "barrel") { playFx(this, "explosion", m.x, m.y, { size: 90 }); this.decal(m.x, m.y, 0x201008, 1.4); }
        this.decal(m.x, m.y, col, 0.6);
        this.fps.onKill(m.x, m.y, col, m.k === "barrel", false);
        break;
      }
      // ── Champions ──
      case "champ": {
        const info = CHAMP_INFO[m.k as ChampKind];
        if (!info) break;
        this.ring(m.x, m.y, 40, info.tint, 500);
        this.burst(m.x, m.y, info.tint, 16, 150);
        if (this.role === "dm") this.floatText(m.x, m.y - 50, `${MONSTERS[m.k as MonsterKind].name} garde ces lieux`, "#" + info.tint.toString(16).padStart(6, "0"), 15, 1600);
        play("elite", m, 1);
        break;
      }
      case "champdown": {
        const info = CHAMP_INFO[m.k as ChampKind];
        if (!info) break;
        for (let i = 0; i < 3; i++) this.time.delayedCall(i * 150, () => { this.burst(m.x, m.y, i % 2 ? info.tint : 0xffe080, 14, 200); this.ring(m.x, m.y, 40 + i * 25, info.tint, 400); });
        this.debris(m.x, m.y, info.base);
        this.floatText(m.x, m.y - 46, `${MONSTERS[m.k as MonsterKind].name} vaincu !`, "#ffe080", 17, 1800);
        play("bossDie", m, 0.7);
        break;
      }
      case "rocks": this.rockFall(m.x, m.y); play("rocks", m); break;
      case "go":
        play("go"); startAmbience(this.biome); startMusic(0);
        this.punch(1.22, 900);   // les portes s'ouvrent : la caméra recule d'un coup
        this.flash(350, 255, 230, 180);
        break;
      case "end": {
        stopAmbience(); stopMusic();
        const won = (this.role === "dm") === (m.w === "dm");
        if (this.role !== "none") play(won ? "win" : "lose");
        break;
      }
    }
    void ARROW;
  }
}
