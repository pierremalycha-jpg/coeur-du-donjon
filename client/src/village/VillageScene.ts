// ─────────────────────────────────────────────────────────────
//  Le village, vu du dessus : c'est le menu principal du jeu.
//  On s'y promène (ZQSD / flèches, ou clic), on parle aux PNJ (E),
//  on croise les autres joueurs du serveur, et l'on descend par le
//  puits dans l'antre du Maître.
//
//  Ambiance : heure réelle (aube, jour, crépuscule, nuit), lumières
//  des fenêtres et des lanternes la nuit, lucioles, fumée, pluie de
//  temps en temps. Le décor suit la progression : bannières des
//  maîtrises, statues des boss débloqués, braseros et or du Maître.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import type { Client, Room } from "@colyseus/sdk";
import { VILLAGE, EMOTES, isLook, type Emote, type Look, type OpenGame } from "../../../shared/village";
import { CLASS_IDS, DM_RANKS, HERO_RENOWN, dmRankOf, heroRankOf, type HeroClass } from "../../../shared/constants";
import { masteryOf, owns } from "../../../shared/progression";
import { currentAccount, prof, onProfileChange } from "../profile";
import { play } from "../sfx";
import { LAYERS, NPCS, SPOTS, T, type Layer, type Npc, type NpcId, type Obj, type Spot } from "./map";
import { BARKS, talkTo, useSpot, type VillageHooks } from "./talk";
import { closeDialog, dialogOpen, initDialog, onDialog, say } from "./dialog";

/** Ce que main.ts fournit au village (le reste, le village le gère seul). */
export type VillageOuter = Omit<VillageHooks, "look" | "setLook" | "descend" | "ascend" | "tipsy" | "portrait" | "games" | "online" | "connected" | "secret"> & {
  /** Une fenêtre du jeu (menu, options…) est-elle ouverte par-dessus ? */
  blocked(): boolean;
  /** Échap dans le village : ouvrir le menu. */
  menu(): void;
};

const DIRS = 8;
const WANG = ["UULU", "ULUL", "LULL", "UULL", "LUUL", "ULLL", "LLLL", "LLLU", "ULUU", "LLUU", "LLUL", "LULU", "UUUU", "UUUL", "ULLU", "LUUU"];
const BASE = "art/village/";
const NPC_ART: Record<NpcId, { key: string; cell: number }> = {
  innkeeper: { key: "npc-innkeeper", cell: 64 }, sergeant: { key: "npc-sergeant", cell: 64 }, armsmaster: { key: "npc-armsmaster", cell: 64 },
  crier: { key: "npc-crier", cell: 64 }, curator: { key: "npc-curator", cell: 64 }, scholar: { key: "npc-scholar", cell: 64 },
  grinche: { key: "npc-grinche", cell: 48 }, oldman: { key: "npc-oldman-walk", cell: 44 },
};
const IMAGES = ["tavern", "museum", "tent", "tower", "well", "board", "campfire", "oak", "pine", "dummy", "lamp", "darktree", "desk",
  "throne", "cottage", "forge", "fence", "sign", "bush", "barrels", "pedestal"];
const CLASS_HUE: Record<HeroClass, number> = { warrior: 0xc0392b, ranger: 0x3f9e4d, mage: 0x3b6fd8, priest: 0xe0c050 };
const EMOJI: Record<Emote, string> = { wave: "👋", laugh: "😂", heart: "❤️", angry: "😠", zzz: "💤" };

/** Direction 0..7 (sud, sud-est, est, …) d'un vecteur écran. */
const dirOf = (dx: number, dy: number) => ((Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) % 8) + 8) % 8;
/** atan2(dx, dy) : 0 = sud, π/2 = est… donc l'ordre des feuilles (S, SE, E, NE, N, NW, W, SW). */

interface Walker {
  spr: Phaser.GameObjects.Sprite;
  tag: Phaser.GameObjects.Text;
  look: string; dir: number; moving: boolean; layer: number;
  tx: number; ty: number;
  bubble?: Phaser.GameObjects.Text; bubbleT?: number;
  dots?: Phaser.GameObjects.Text;
}

interface NpcView {
  def: Npc; spr: Phaser.GameObjects.Sprite; shadow: Phaser.GameObjects.Ellipse;
  dir: number; barkT: number; bubble?: Phaser.GameObjects.Text; bubbleT: number;
  // promeneur (Gaston)
  wx?: number; wy?: number; wait?: number;
}

export class VillageScene extends Phaser.Scene {
  outer!: VillageOuter;
  net: Room<any, any> | null = null;
  client!: Client;
  netWanted = false;
  netBusy = false;
  netRetry = 0;
  switching = false;

  live = false;
  layer: 0 | 1 = 0;
  me!: Phaser.GameObjects.Sprite;
  meShadow!: Phaser.GameObjects.Ellipse;
  meTag!: Phaser.GameObjects.Text;
  myBubble?: Phaser.GameObjects.Text; myBubbleT = 0;
  look: Look = "warrior";
  dir = 0;
  moving = false;
  target: { x: number; y: number; then?: () => void } | null = null;
  keys = new Set<string>();
  ground: Phaser.GameObjects.Image[] = [];
  objs: { o: Obj; img: Phaser.GameObjects.GameObject & { setVisible(v: boolean): unknown }; layer: number }[] = [];
  glows: { img: Phaser.GameObjects.Image; layer: number; base: number; flick: number }[] = [];
  blocks: [Uint8Array, Uint8Array] = [new Uint8Array(0), new Uint8Array(0)];
  rects: { x0: number; y0: number; x1: number; y1: number }[][] = [[], []];
  npcs: NpcView[] = [];
  others = new Map<string, Walker>();
  prompt!: Phaser.GameObjects.Text;
  near: { kind: "npc"; v: NpcView } | { kind: "spot"; s: Spot } | null = null;
  shade!: Phaser.GameObjects.Rectangle;
  fx: { o: Phaser.GameObjects.Arc | Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle; vx: number; vy: number; life: number; max: number; kind: string; layer: number; ph: number }[] = [];
  rain = false;
  tipsyT = 0;
  sendT = 0; lastSent = "";
  forcedHour: number | null = null;
  moveFrom = 0;
  heartSpr: Phaser.GameObjects.Sprite | null = null;

  constructor() { super({ key: "village", active: true }); }

  /** main.ts : branche le réseau et les actions du menu. */
  setup(client: Client, outer: VillageOuter) {
    this.client = client;
    this.outer = outer;
  }

  get hooks(): VillageHooks {
    return {
      ...this.outer,
      look: () => this.look,
      setLook: (l) => this.setLook(l),
      descend: () => this.switchLayer(1),
      ascend: () => this.switchLayer(0),
      tipsy: () => { this.tipsyT = 25; },
      portrait: (id) => this.portrait(id),
      games: () => this.games(),
      online: () => this.net?.state?.players?.size ?? 1,
      connected: () => !!this.net || !this.netWanted,
      secret: (id) => { localStorage.setItem(`cdd-v-secret-${id}`, "1"); },
    };
  }

  preload() {
    this.load.setPath("");
    for (const k of IMAGES) this.load.image(`v:${k}`, `${BASE}${k}.png`);
    for (const t of ["path", "water"]) this.load.image(`v:tiles-${t}`, `${BASE}tiles-${t}.png`);
    this.load.image("v:tiles-crypt", "art/crypt-walls.png");
    for (const [id, a] of Object.entries(NPC_ART)) {
      this.load.spritesheet(`v:${a.key}`, `${BASE}${a.key}.png`, { frameWidth: a.cell, frameHeight: a.cell });
      if (id !== "oldman") this.load.spritesheet(`v:${a.key}-idle`, `${BASE}${a.key}-idle.png`, { frameWidth: a.cell, frameHeight: a.cell });
    }
    for (const c of ["warrior", "ranger", "mage", "priest", "necro"]) {
      this.load.spritesheet(`v:${c}-walk`, `art/${c}-walk.png`, { frameWidth: 64, frameHeight: 64 });
      this.load.spritesheet(`v:${c}-idle`, `art/${c}-idle.png`, { frameWidth: 64, frameHeight: 64 });
    }
    for (const [k, c] of [["lich", 72], ["spider", 85], ["boss", 88], ["brute", 84]] as const) this.load.spritesheet(`v:st-${k}`, `art/${k}.png`, { frameWidth: c, frameHeight: c });
    this.load.spritesheet("v:heart", "art/obj/heart-anim.png", { frameWidth: 72, frameHeight: 89 });
    this.load.image("v:gold", "art/obj/gold.png");
    this.load.image("v:brasero", "art/obj/deco-brasero.png");
  }

  create() {
    initDialog();
    onDialog((on) => { this.net?.send("busy", { on }); if (on) this.target = null; });
    const q = new URLSearchParams(location.search);
    if (q.get("hour")) this.forcedHour = Number(q.get("hour"));
    this.rain = q.get("rain") === "1" || (q.get("rain") !== "0" && Math.random() < 0.12);
    this.look = isLook(localStorage.getItem("cdd-look")) ? localStorage.getItem("cdd-look") as Look : "warrior";
    for (const t of this.textures.getTextureKeys()) if (t.startsWith("v:")) this.textures.get(t).setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.makeTextures();
    this.makeAnims();
    LAYERS.forEach((L, i) => this.buildLayer(L, i as 0 | 1));
    this.buildNpcs();

    const sp = LAYERS[0].spawn;
    this.meShadow = this.add.ellipse(sp.x, sp.y, 26, 10, 0x000000, 0.35);
    this.me = this.add.sprite(sp.x, sp.y, `v:${this.look}-idle`, 0).setOrigin(0.5, 0.86);
    this.meTag = this.label(sp.x, sp.y - 52, "", "#ffe9b0");
    this.prompt = this.add.text(0, 0, "", { fontFamily: "Alegreya Sans, sans-serif", fontSize: "11px", color: "#fff", backgroundColor: "#140c1ccc", padding: { x: 4, y: 2 } })
      .setOrigin(0.5, 1).setResolution(4).setDepth(1e6 + 3).setVisible(false);
    this.shade = this.add.rectangle(0, 0, 8000, 8000, 0xffffff, 1).setOrigin(0.5).setScrollFactor(0).setDepth(1e6).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.cameras.main.startFollow(this.me, true, 0.12, 0.12);
    this.cameras.main.setBackgroundColor("#0b0a10");
    this.fitCamera();
    this.scale.on("resize", () => this.fitCamera());
    this.refreshDecor();
    onProfileChange(() => this.refreshDecor());
    this.bindInput();
    this.setLive(this.live);
    this.refreshTag();
  }

  // ── Textures dessinées en code : lumière, bannières, statues ──
  makeTextures() {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.45)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    this.textures.addCanvas("v:light", c);
    // bannières de classe : mât, étoffe à la couleur de la classe, liseré doré au niveau 20
    for (const cls of CLASS_IDS) for (const gold of [false, true]) {
      const b = document.createElement("canvas");
      b.width = 28; b.height = 76;
      const x = b.getContext("2d")!;
      x.fillStyle = "#2a1a12"; x.fillRect(3, 2, 3, 74);
      x.fillStyle = "#c9a14a"; x.fillRect(2, 0, 5, 3);
      const col = "#" + CLASS_HUE[cls].toString(16).padStart(6, "0");
      x.fillStyle = "#120a10"; x.fillRect(6, 6, 20, 40);
      x.beginPath(); x.moveTo(6, 46); x.lineTo(16, 40); x.lineTo(26, 46); x.lineTo(26, 6); x.lineTo(6, 6); x.fill();
      x.fillStyle = col; x.fillRect(7, 7, 18, 37);
      x.beginPath(); x.moveTo(7, 44); x.lineTo(16, 38); x.lineTo(25, 44); x.lineTo(25, 30); x.lineTo(7, 30); x.fill();
      x.fillStyle = "rgba(0,0,0,.25)"; x.fillRect(19, 7, 6, 37);
      x.fillStyle = gold ? "#ffd75a" : "rgba(255,255,255,.55)";
      x.fillRect(13, 14, 6, 6); x.fillRect(15, 20, 2, 10);   // petite épée stylisée
      if (gold) { x.fillStyle = "#ffd75a"; x.fillRect(7, 7, 18, 2); x.fillRect(7, 7, 2, 36); x.fillRect(23, 7, 2, 36); }
      this.textures.addCanvas(`v:banner-${cls}${gold ? "-gold" : ""}`, b)!.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    // statues : le sprite du boss (de face), en pierre
    for (const k of ["lich", "spider", "boss", "brute"]) {
      const tex = this.textures.get(`v:st-${k}`);
      if (!tex || tex.key === "__MISSING") continue;
      const fr = tex.get(0), src = tex.getSourceImage() as HTMLImageElement;
      const s = document.createElement("canvas");
      s.width = fr.width; s.height = fr.height;
      const x = s.getContext("2d")!;
      x.drawImage(src, fr.cutX, fr.cutY, fr.width, fr.height, 0, 0, fr.width, fr.height);
      const d = x.getImageData(0, 0, s.width, s.height);
      for (let i = 0; i < d.data.length; i += 4) {
        const l = (d.data[i] * 0.3 + d.data[i + 1] * 0.59 + d.data[i + 2] * 0.11) * 0.75 + 30;
        d.data[i] = l * 0.95; d.data[i + 1] = l * 0.93; d.data[i + 2] = l;
      }
      x.putImageData(d, 0, 0);
      this.textures.addCanvas(`v:statue-${k}`, s)!.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
  }

  makeAnims() {
    const A = this.anims;
    for (const c of ["warrior", "ranger", "mage", "priest", "necro"]) for (let d = 0; d < DIRS; d++) {
      A.create({ key: `v:${c}-walk-${d}`, frames: A.generateFrameNumbers(`v:${c}-walk`, { start: d * 16, end: d * 16 + 15 }), frameRate: 18, repeat: -1 });
      A.create({ key: `v:${c}-idle-${d}`, frames: A.generateFrameNumbers(`v:${c}-idle`, { start: d * 4, end: d * 4 + 3 }), frameRate: 4, repeat: -1 });
    }
    for (const [id, a] of Object.entries(NPC_ART)) {
      if (id === "oldman") {
        for (let d = 0; d < DIRS; d++) A.create({ key: `v:oldman-walk-${d}`, frames: A.generateFrameNumbers(`v:${a.key}`, { start: d * 7, end: d * 7 + 6 }), frameRate: 9, repeat: -1 });
      } else A.create({ key: `v:${a.key}-idle`, frames: A.generateFrameNumbers(`v:${a.key}-idle`, { start: 0, end: 3 }), frameRate: 4, repeat: -1 });
    }
    A.create({ key: "v:heart-beat", frames: A.generateFrameNumbers("v:heart", { start: 0, end: 2 }), frameRate: 5, repeat: -1, yoyo: true });
  }

  // ── Sol, objets, collisions ──────────────────────────────────
  buildLayer(L: Layer, li: 0 | 1) {
    const c = document.createElement("canvas");
    c.width = L.w * T; c.height = L.h * T;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    const sheet = (k: string) => this.textures.get(`v:tiles-${k}`).getSourceImage() as HTMLImageElement;
    const block = new Uint8Array(L.w * L.h);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const cs = [L.ter[y][x], L.ter[y][x + 1], L.ter[y + 1][x], L.ter[y + 1][x + 1]];
      let set = "path", low = "P";
      if (li === 1) { set = "crypt"; low = "F"; }
      else if (cs.includes("W")) { set = "water"; low = "W"; }
      const key = cs.map((t) => (t === low ? "L" : "U")).join("");
      let i = WANG.indexOf(key);
      // herbe pleine : on alterne les deux tuiles d'herbe pour casser la répétition
      if (key === "UUUU" && li === 0 && ((x * 7 + y * 13) % 5 === 0)) { set = "water"; i = WANG.indexOf("UUUU"); }
      g.drawImage(sheet(set), (i % 4) * 32, Math.floor(i / 4) * 32, 32, 32, x * T, y * T, T, T);
      const bad = li === 1 ? cs.filter((t) => t === "X").length : cs.filter((t) => t === "W").length;
      if (bad >= 2) block[y * L.w + x] = 1;
    }
    // bord du monde
    for (let x = 0; x < L.w; x++) { block[x] = 1; block[(L.h - 1) * L.w + x] = 1; }
    for (let y = 0; y < L.h; y++) { block[y * L.w] = 1; block[y * L.w + L.w - 1] = 1; }
    this.blocks[li] = block;
    const key = `v:ground-${li}`;
    if (this.textures.exists(key)) this.textures.remove(key);
    this.textures.addCanvas(key, c)!.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.ground[li] = this.add.image(0, 0, key).setOrigin(0).setDepth(-10);

    for (const o of L.objs) {
      const x = o.x * T, y = o.y * T;
      let img: any;
      if (o.key === "heartobj") {
        img = this.add.sprite(x, y, "v:heart", 0).setOrigin(0.5, 1).setScale(0.75).play("v:heart-beat");
        this.heartSpr = img;
      } else if (o.key.startsWith("banner-")) img = this.add.image(x, y, `v:${o.key}`).setOrigin(0.5, 1);
      else if (o.key.startsWith("statue-")) img = this.add.image(x, y - 24, `v:${o.key}`)   // debout sur le socle.setOrigin(0.5, 1).setScale(o.key === "statue-spider" ? 0.62 : 0.72);
      else img = this.add.image(x, y, `v:${o.key}`).setOrigin(0.5, 1);
      if (o.flip) img.setFlipX(true);
      if (o.scale) img.setScale(o.scale);
      img.setDepth(o.key.startsWith("statue-") ? y + 1 : y);
      this.objs.push({ o, img, layer: li });
      if (o.bw && o.bh) this.rects[li].push({ x0: x - o.bw / 2, y0: y - o.bh, x1: x + o.bw / 2, y1: y });
      if (o.light) {
        const l = this.add.image(x + o.light.dx, y + o.light.dy, "v:light").setTint(o.light.color).setBlendMode(Phaser.BlendModes.ADD)
          .setDisplaySize(o.light.r * 2, o.light.r * 2).setDepth(1e6 + 1);
        this.glows.push({ img: l, layer: li, base: o.light.r, flick: o.key === "campfire" || o.key === "brasero" || o.key === "forge" ? 1 : 0.15 });
        (l as any).__obj = o;
      }
    }
  }

  buildNpcs() {
    for (const def of NPCS) {
      const a = NPC_ART[def.id];
      const x = def.x * T, y = def.y * T;
      const shadow = this.add.ellipse(x, y, a.cell * 0.4, 9, 0x000000, 0.35).setDepth(y - 1);
      const spr = this.add.sprite(x, y, `v:${a.key}`, def.id === "oldman" ? def.dir * 7 : def.dir).setOrigin(0.5, 0.86).setDepth(y);
      if (def.id !== "oldman" && def.dir === 0) spr.play(`v:${a.key}-idle`);
      const v: NpcView = { def, spr, shadow, dir: def.dir, barkT: 3 + Math.random() * 6, bubbleT: 0 };
      if (def.wander) { v.wx = x; v.wy = y; v.wait = 1; }
      spr.setInteractive({ useHandCursor: true, pixelPerfect: false });
      spr.on("pointerdown", (_p: any, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
        e.stopPropagation();
        if (!this.canAct()) return;
        this.walkTo(spr.x, spr.y + 18, () => this.talk(v));
      });
      this.npcs.push(v);
    }
  }

  label(x: number, y: number, text: string, color: string) {
    return this.add.text(x, y, text, { fontFamily: "Alegreya Sans, sans-serif", fontSize: "10px", color, stroke: "#000", strokeThickness: 3, align: "center" })
      .setOrigin(0.5, 1).setResolution(4).setDepth(1e6 + 2);
  }

  /** Portrait de dialogue : le haut du corps du PNJ, agrandi. */
  portrait(id: NpcId): HTMLCanvasElement | null {
    const a = NPC_ART[id];
    const tex = this.textures.get(`v:${a.key}`);
    if (!tex || tex.key === "__MISSING") return null;
    const src = tex.getSourceImage() as HTMLImageElement;
    const cell = a.cell;
    const c = document.createElement("canvas");
    c.width = cell; c.height = cell;
    const g = c.getContext("2d")!;
    g.drawImage(src, 0, 0, cell, cell, 0, 0, cell, cell);
    // boîte des pixels opaques, puis le haut (tête et épaules)
    const d = g.getImageData(0, 0, cell, cell).data;
    let x0 = cell, y0 = cell, x1 = 0, y1 = 0;
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) if (d[(y * cell + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const h = Math.max(8, Math.round((y1 - y0) * 0.62)), w = Math.max(h, x1 - x0 + 1);
    const cx = (x0 + x1) / 2;
    const out = document.createElement("canvas");
    const k = Math.max(2, Math.floor(96 / h));
    out.width = w * k; out.height = h * k;
    const o = out.getContext("2d")!;
    o.imageSmoothingEnabled = false;
    o.drawImage(c, Math.round(cx - w / 2), y0, w, h, 0, 0, w * k, h * k);
    out.className = "vd-face";
    return out;
  }

  // ── Activation (le village n'existe que sur l'écran « menu ») ──
  setLive(on: boolean) {
    this.live = on;
    if (!this.sys?.isActive?.() && !this.me) return;
    this.cameras?.main?.setVisible(on);
    if (this.input) this.input.enabled = on;
    if (on) { this.refreshDecor(); this.refreshTag(); this.welcome(); }
    else { closeDialog(); this.keys.clear(); this.target = null; }
    this.syncNet();
  }

  /** Première visite : où l'on est, comment on bouge. */
  welcome() {
    if (localStorage.getItem("cdd-v-intro") || dialogOpen()) return;
    localStorage.setItem("cdd-v-intro", "1");
    window.setTimeout(() => {
      if (!this.live || this.outer.blocked()) { localStorage.removeItem("cdd-v-intro"); return; }
      say({ name: "" }, [
        "Bienvenue à Bourg-sur-Cœur, paisible village d'aventuriers. Personne ici ne se demande pourquoi le puits fait « boum… boum… » la nuit.",
        "ZQSD (ou les flèches) pour marcher, ou un clic là où tu veux aller. E ou Espace pour parler aux villageois et toucher aux choses.",
        "Entrée pour dire quelque chose aux autres joueurs, 1 à 5 pour les gestes. Échap ouvre le menu. Pour lancer une partie, va voir la Sergente Brunehaut, près de la tente.",
      ]);
    }, 900);
  }

  /** Nom ou compte changé : le village repart avec la nouvelle identité. */
  renamed() {
    this.refreshTag();
    if (!this.net) return;
    const r = this.net; this.net = null;
    this.clearOthers();
    void r.leave(true).catch(() => {}).finally(() => this.syncNet());
  }

  /** Le village partagé : connecté tant qu'on y est. */
  syncNet() {
    this.netWanted = this.live;
    if (this.netWanted && !this.net && !this.netBusy) void this.joinNet();
    if (!this.netWanted && this.net) { const r = this.net; this.net = null; void r.leave(true).catch(() => {}); this.clearOthers(); }
  }

  async joinNet() {
    if (!this.client) return;
    this.netBusy = true;
    try {
      const r = await this.client.joinOrCreate("village", {
        name: currentAccount()?.name ?? (localStorage.getItem("cdd-name") || "Voyageur"),
        token: currentAccount()?.token, look: this.look, title: this.titleText(),
        x: this.me?.x, y: this.me?.y, l: this.layer,
      });
      if (!this.netWanted) { void r.leave(true); return; }
      this.net = r;
      r.onMessage("said", (m: any) => this.showSay(m.id, m.t));
      r.onMessage("emo", (m: any) => this.showSay(m.id, EMOJI[m.k as Emote] ?? "", true));
      r.onLeave(() => { if (this.net === r) { this.net = null; this.clearOthers(); this.netRetry = 8; } });
      this.lastSent = "";
    } catch {
      this.netRetry = 10;   // serveur injoignable : le village reste jouable seul, on réessaie plus tard
    } finally {
      this.netBusy = false;
    }
  }

  clearOthers() { for (const w of this.others.values()) this.dropWalker(w); this.others.clear(); }
  dropWalker(w: Walker) { w.spr.destroy(); w.tag.destroy(); w.bubble?.destroy(); w.dots?.destroy(); }

  games(): OpenGame[] {
    const out: OpenGame[] = [];
    this.net?.state?.games?.forEach((g: any) => out.push({ id: g.id, host: g.host, heroes: g.heroes, dm: g.dm, biome: g.biome }));
    return out;
  }

  // ── Entrées ──────────────────────────────────────────────────
  canAct() { return this.live && !dialogOpen() && !this.outer.blocked() && !document.body.classList.contains("v-chat"); }

  bindInput() {
    const MOVE = new Set(["z", "q", "s", "d", "w", "a", "arrowup", "arrowdown", "arrowleft", "arrowright"]);
    window.addEventListener("keydown", (e) => {
      if (!this.live || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      const typing = (e.target as HTMLElement)?.tagName === "INPUT";
      if (typing || dialogOpen() || this.outer.blocked()) return;
      if (MOVE.has(k)) { this.keys.add(k); this.target = null; e.preventDefault(); return; }
      if (k === "e" || k === " ") { e.preventDefault(); this.interact(); return; }
      if (k === "escape") { e.preventDefault(); this.outer.menu(); return; }
      if (k === "enter" || k === "t") { e.preventDefault(); this.openChat(); return; }
      if (/^[1-5]$/.test(k)) this.emote(EMOTES[Number(k) - 1]);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
    this.input.on("pointerdown", (p: Phaser.Input.Pointer, over: unknown[]) => {
      if (!this.canAct() || over.length) return;
      if (p.button !== 0) return;
      // clic près d'un point d'intérêt : on y va et on l'utilise
      const s = this.spotAt(p.worldX, p.worldY);
      if (s) return this.walkTo(s.x * T, s.y * T + 10, () => useSpot(s.id, this.hooks));
      this.walkTo(p.worldX, p.worldY);
    });
    const chat = document.getElementById("v-chat") as HTMLInputElement;
    chat.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { const t = chat.value.trim(); if (t) this.sendSay(t); this.closeChat(); }
      if (e.key === "Escape") this.closeChat();
    });
    chat.addEventListener("blur", () => this.closeChat());
    document.querySelectorAll<HTMLButtonElement>("#v-emotes button").forEach((b) => { b.onclick = () => this.emote(b.dataset.e as Emote); });
    document.getElementById("v-menu")!.onclick = () => this.outer.menu();
  }

  openChat() {
    const chat = document.getElementById("v-chat") as HTMLInputElement;
    document.body.classList.add("v-chat");
    chat.value = "";
    chat.maxLength = VILLAGE.sayMax;
    window.setTimeout(() => chat.focus(), 0);
    this.keys.clear();
  }
  closeChat() {
    document.body.classList.remove("v-chat");
    (document.getElementById("v-chat") as HTMLInputElement).blur();
  }
  sendSay(t: string) {
    if (this.net) this.net.send("say", { t });
    else this.bubbleOn(null, t);
  }
  emote(k: Emote) {
    if (!this.canAct()) return;
    if (this.net) this.net.send("emo", { k });
    else this.bubbleOn(null, EMOJI[k], true);
  }

  showSay(id: string, t: string, emo = false) {
    if (id === this.net?.sessionId) return this.bubbleOn(null, t, emo);
    const w = this.others.get(id);
    if (w) this.bubbleOn(w, t, emo);
  }
  bubbleOn(w: Walker | null, t: string, emo = false) {
    const style = emo
      ? { fontSize: "18px", padding: { x: 2, y: 0 } }
      : { fontFamily: "Alegreya Sans, sans-serif", fontSize: "10px", color: "#2a1a10", backgroundColor: "#f4ead2", padding: { x: 4, y: 2 }, wordWrap: { width: 140 }, align: "center" as const };
    const b = this.add.text(0, 0, t, style).setOrigin(0.5, 1).setResolution(4).setDepth(1e6 + 4);
    if (!emo) play("hover", undefined, 0.4);
    if (w) { w.bubble?.destroy(); w.bubble = b; w.bubbleT = emo ? 2.5 : 5; }
    else { this.myBubble?.destroy(); this.myBubble = b; this.myBubbleT = emo ? 2.5 : 5; }
  }

  walkTo(x: number, y: number, then?: () => void) { this.target = { x, y, then }; this.moveFrom = this.time.now; }

  spotAt(x: number, y: number) {
    return SPOTS.find((s) => s.layer === this.layer && (s.r ?? 0) > 0 && Math.hypot(s.x * T - x, s.y * T - y) < (s.r ?? 0));
  }

  interact() {
    const n = this.near;
    if (!n) return;
    if (n.kind === "npc") this.talk(n.v);
    else useSpot(n.s.id, this.hooks);
  }

  talk(v: NpcView) {
    v.dir = dirOf(this.me.x - v.spr.x, this.me.y - v.spr.y);
    this.faceNpc(v);
    this.dir = dirOf(v.spr.x - this.me.x, v.spr.y - this.me.y);
    v.bubble?.destroy(); v.bubble = undefined;
    talkTo(v.def.id, this.hooks);
  }

  faceNpc(v: NpcView) {
    const a = NPC_ART[v.def.id];
    if (v.def.id === "oldman") { v.spr.anims.stop(); v.spr.setFrame(v.dir * 7); return; }
    if (v.dir === 0) { if (!v.spr.anims.isPlaying) v.spr.play(`v:${a.key}-idle`); }
    else { v.spr.anims.stop(); v.spr.setFrame(v.dir); }
  }

  // ── Apparence et titre ───────────────────────────────────────
  setLook(l: Look) {
    this.look = l;
    localStorage.setItem("cdd-look", l);
    this.net?.send("look", { look: l, title: this.titleText() });
    this.me.anims.stop();
    this.refreshTag();
  }
  titleText() {
    const p = prof();
    return this.look === "necro" ? DM_RANKS[dmRankOf(p.dm.xp)].title : HERO_RENOWN.titles[heroRankOf(p.hero.xp)];
  }
  refreshTag() {
    if (!this.meTag) return;
    const name = currentAccount()?.name ?? (localStorage.getItem("cdd-name") || "Voyageur");
    this.meTag.setText(name);
    const ui = document.getElementById("v-who");
    if (ui) {
      const p = prof();
      ui.innerHTML = `<b></b><small></small><span class="v-shards"><i class="shard"></i> ${p.shards}</span>`;
      ui.querySelector("b")!.textContent = name;
      ui.querySelector("small")!.textContent = this.titleText();
    }
  }

  /** Décor lié à la progression : bannières, statues, braseros, or. */
  refreshDecor() {
    if (!this.objs.length) return;
    const p = prof(), rank = dmRankOf(p.dm.xp);
    for (const e of this.objs) {
      const w = e.o.when;
      let show = true;
      if (w?.startsWith("mastery:")) {
        const cls = w.slice(8) as HeroClass, lvl = masteryOf(p.classes[cls]?.xp ?? 0);
        show = lvl >= 5;
        (e.img as Phaser.GameObjects.Image).setTexture(`v:banner-${cls}${lvl >= 20 ? "-gold" : ""}`);
      } else if (w?.startsWith("rank:")) show = rank >= Number(w.slice(5));
      else if (w) { const [kind, ref] = w.split(":"); show = owns(p.unlocks, kind as any, ref); }
      (e as any).show = show;
      e.img.setVisible(show && e.layer === this.layer);
    }
    for (const l of this.glows) {
      const o = (l.img as any).__obj as Obj;
      (l as any).show = !o.when || this.objs.find((e) => e.o === o && (e as any).show) !== undefined;
    }
    this.refreshTag();
  }

  switchLayer(to: 0 | 1) {
    if (this.layer === to || this.switching) return;
    this.switching = true;
    const cam = this.cameras.main;
    play(to === 1 ? "open" : "back");
    cam.resetFX();
    cam.fadeOut(350, 0, 0, 0);
    // minuterie plutôt que l'événement du fondu : il ne vient pas si un autre effet l'a interrompu
    this.time.delayedCall(370, () => {
      this.switching = false;
      cam.resetFX();
      this.layer = to;
      const s = to === 1 ? LAYERS[1].spawn : { x: 23 * T, y: 19.4 * T };
      this.me.setPosition(s.x, s.y);
      this.target = null;
      this.applyLayer();
      cam.fadeIn(450, 0, 0, 0);
      this.lastSent = "";
      if (to === 1 && !localStorage.getItem("cdd-v-lair")) {
        localStorage.setItem("cdd-v-lair", "1");
        window.setTimeout(() => say({ name: "" }, "Le seau descend, descend… et se pose dans une salle qui n'a rien à faire sous un village. Quelque part, quelqu'un tourne des pages."), 500);
      }
    });
  }

  applyLayer() {
    const L = LAYERS[this.layer];
    this.ground.forEach((g, i) => g.setVisible(i === this.layer));
    for (const e of this.objs) e.img.setVisible(e.layer === this.layer && (e as any).show !== false);
    for (const v of this.npcs) { const on = v.def.layer === this.layer; v.spr.setVisible(on); v.shadow.setVisible(on); v.bubble?.setVisible(on); }
    for (const f of this.fx) f.o.setVisible(f.layer === this.layer);
    this.cameras.main.setBounds(0, 0, L.w * T, L.h * T);
  }

  fitCamera() {
    const cam = this.cameras.main;
    const z = Math.max(1.5, Math.min(3, Math.round((window.innerHeight / 400) * 2) / 2));
    cam.setZoom(z);
    this.applyLayer();
  }

  // ── Collisions ───────────────────────────────────────────────
  free(x: number, y: number) {
    const L = LAYERS[this.layer], b = this.blocks[this.layer];
    for (const [ox, oy] of [[-7, -3], [7, -3], [-7, 3], [7, 3]]) {
      const tx = Math.floor((x + ox) / T), ty = Math.floor((y + oy) / T);
      if (tx < 0 || ty < 0 || tx >= L.w || ty >= L.h || b[ty * L.w + tx]) return false;
    }
    for (const r of this.rects[this.layer]) if (x + 6 > r.x0 && x - 6 < r.x1 && y + 3 > r.y0 && y - 3 < r.y1) return false;
    for (const v of this.npcs) if (v.def.layer === this.layer && Math.abs(v.spr.x - x) < 12 && Math.abs(v.spr.y - y) < 7) return false;
    return true;
  }

  // ── Boucle ───────────────────────────────────────────────────
  update(_t: number, dtMs: number) {
    if (!this.live || !this.me) {
      if (this.netRetry > 0) this.netRetry -= dtMs / 1000;
      return;
    }
    const dt = Math.min(dtMs, 50) / 1000;
    if (this.netRetry > 0) { this.netRetry -= dt; if (this.netRetry <= 0) this.syncNet(); }
    this.move(dt);
    this.updateNpcs(dt);
    this.updateOthers(dt);
    this.updateNear();
    this.updateAmbience(dt);
    this.sendPos(dt);
    // étiquettes et bulles
    const meTop = this.me.y - 50;
    this.meShadow.setPosition(this.me.x, this.me.y).setDepth(this.me.y - 1);
    this.me.setDepth(this.me.y);
    this.meTag.setPosition(this.me.x, meTop).setVisible(!!this.net && this.others.size > 0);
    if (this.myBubble) { this.myBubble.setPosition(this.me.x, meTop - (this.meTag.visible ? 12 : 0)); if ((this.myBubbleT -= dt) <= 0) { this.myBubble.destroy(); this.myBubble = undefined; } }
    if (this.tipsyT > 0) {
      this.tipsyT -= dt;
      const cam = this.cameras.main;
      cam.setRotation(Math.sin(this.time.now / 700) * 0.03 * Math.min(1, this.tipsyT / 4));
      if (this.tipsyT <= 0) cam.setRotation(0);
    }
    this.updateHud();
  }

  move(dt: number) {
    let ix = 0, iy = 0;
    const k = this.keys;
    if (k.has("q") || k.has("a") || k.has("arrowleft")) ix -= 1;
    if (k.has("d") || k.has("arrowright")) ix += 1;
    if (k.has("z") || k.has("w") || k.has("arrowup")) iy -= 1;
    if (k.has("s") || k.has("arrowdown")) iy += 1;
    if (!this.canAct()) { ix = iy = 0; }
    if (!ix && !iy && this.target && this.canAct()) {
      const dx = this.target.x - this.me.x, dy = this.target.y - this.me.y, d = Math.hypot(dx, dy);
      const stuck = this.time.now - this.moveFrom > 6000;
      if (d < 4 || stuck) { const f = this.target.then; this.target = null; if (f && (!stuck || d < 60)) f(); }
      else if (this.target.then && d < 34) { const f = this.target.then; this.target = null; f(); }
      else { ix = dx / d; iy = dy / d; }
    }
    if (this.tipsyT > 0 && (ix || iy)) { ix += Math.sin(this.time.now / 300) * 0.4; }
    const len = Math.hypot(ix, iy);
    this.moving = len > 0.01;
    if (this.moving) {
      const sp = VILLAGE.speed * dt / len;
      const nx = this.me.x + ix * sp, ny = this.me.y + iy * sp;
      let moved = false;
      if (this.free(nx, ny)) { this.me.setPosition(nx, ny); moved = true; }
      else if (this.free(nx, this.me.y)) { this.me.x = nx; moved = true; }
      else if (this.free(this.me.x, ny)) { this.me.y = ny; moved = true; }
      if (!moved && this.target) this.target = null;
      this.dir = dirOf(ix, iy);
    }
    const anim = `v:${this.look}-${this.moving ? "walk" : "idle"}-${this.dir}`;
    if (this.me.anims.currentAnim?.key !== anim) this.me.play(anim, true);
  }

  updateNpcs(dt: number) {
    for (const v of this.npcs) {
      if (v.def.layer !== this.layer) continue;
      const d = Math.hypot(this.me.x - v.spr.x, this.me.y - v.spr.y);
      if (v.def.wander) {
        // Gaston se promène entre la place et le feu de camp, et s'arrête pour regarder les passants
        const [x0, y0, x1, y1] = v.def.wander;
        if (d < 60 || dialogOpen()) { v.spr.anims.stop(); v.dir = dirOf(this.me.x - v.spr.x, this.me.y - v.spr.y); v.spr.setFrame(v.dir * 7); }
        else if ((v.wait ?? 0) > 0) { v.wait! -= dt; v.spr.anims.stop(); v.spr.setFrame(v.dir * 7); if (v.wait! <= 0) { v.wx = (x0 + Math.random() * (x1 - x0)) * T; v.wy = (y0 + Math.random() * (y1 - y0)) * T; } }
        else {
          const dx = v.wx! - v.spr.x, dy = v.wy! - v.spr.y, dd = Math.hypot(dx, dy);
          if (dd < 3) v.wait = 2 + Math.random() * 5;
          else {
            const nx = v.spr.x + (dx / dd) * 40 * dt, ny = v.spr.y + (dy / dd) * 40 * dt;
            const blocked = this.rects[0].some((r) => nx > r.x0 && nx < r.x1 && ny > r.y0 && ny < r.y1);
            if (blocked) v.wait = 0.5;
            else { v.spr.setPosition(nx, ny); v.dir = dirOf(dx, dy); const a = `v:oldman-walk-${v.dir}`; if (v.spr.anims.currentAnim?.key !== a || !v.spr.anims.isPlaying) v.spr.play(a); }
          }
        }
        v.spr.setDepth(v.spr.y); v.shadow.setPosition(v.spr.x, v.spr.y).setDepth(v.spr.y - 1);
      } else {
        const want = d < 90 ? dirOf(this.me.x - v.spr.x, this.me.y - v.spr.y) : v.def.dir;
        if (want !== v.dir) { v.dir = want; this.faceNpc(v); }
      }
      // petite phrase quand on passe à côté
      v.barkT -= dt;
      if (d < 130 && v.barkT <= 0 && !dialogOpen()) {
        v.barkT = 25 + Math.random() * 25;
        v.bubble?.destroy();
        v.bubble = this.add.text(0, 0, BARKS[v.def.id][Math.floor(Math.random() * BARKS[v.def.id].length)], {
          fontFamily: "Alegreya Sans, sans-serif", fontSize: "9px", color: "#2a1a10", backgroundColor: "#f4ead2e8", padding: { x: 3, y: 1 },
        }).setOrigin(0.5, 1).setResolution(4).setDepth(1e6 + 4);
        v.bubbleT = 3.2;
      }
      if (v.bubble) {
        v.bubble.setPosition(v.spr.x, v.spr.y - (v.def.id === "grinche" ? 40 : 52));
        if ((v.bubbleT -= dt) <= 0) { v.bubble.destroy(); v.bubble = undefined; }
      }
    }
  }

  updateOthers(dt: number) {
    const st = this.net?.state;
    if (!st?.players) return;
    const seen = new Set<string>();
    st.players.forEach((p: any, id: string) => {
      if (id === this.net!.sessionId) return;
      seen.add(id);
      let w = this.others.get(id);
      if (!w) {
        const spr = this.add.sprite(p.x, p.y, `v:${p.look}-idle`, 0).setOrigin(0.5, 0.86);
        w = { spr, tag: this.label(p.x, p.y - 52, "", "#cfe6ff"), look: p.look, dir: 0, moving: false, layer: p.layer, tx: p.x, ty: p.y };
        this.others.set(id, w);
      }
      w.tx = p.x; w.ty = p.y; w.dir = p.dir; w.moving = p.moving; w.layer = p.layer;
      if (w.look !== p.look && isLook(p.look)) { w.look = p.look; w.spr.anims.stop(); }
      const tag = p.title ? `${p.name}\n${p.title}` : p.name;
      if (w.tag.text !== tag) w.tag.setText(tag);
      const on = w.layer === this.layer;
      const jump = Math.hypot(w.tx - w.spr.x, w.ty - w.spr.y) > 160;
      if (jump) w.spr.setPosition(w.tx, w.ty);
      else w.spr.setPosition(Phaser.Math.Linear(w.spr.x, w.tx, Math.min(1, dt * 10)), Phaser.Math.Linear(w.spr.y, w.ty, Math.min(1, dt * 10)));
      const a = `v:${w.look}-${w.moving ? "walk" : "idle"}-${w.dir}`;
      if (w.spr.anims.currentAnim?.key !== a) w.spr.play(a, true);
      w.spr.setVisible(on).setDepth(w.spr.y);
      w.tag.setPosition(w.spr.x, w.spr.y - 50).setVisible(on);
      if (p.busy && on) {
        if (!w.dots) w.dots = this.label(0, 0, "…", "#fff");
        w.dots.setPosition(w.spr.x + 16, w.spr.y - 44).setVisible(true);
      } else w.dots?.setVisible(false);
      if (w.bubble) { w.bubble.setPosition(w.spr.x, w.spr.y - 74).setVisible(on); if ((w.bubbleT! -= dt) <= 0) { w.bubble.destroy(); w.bubble = undefined; } }
    });
    for (const [id, w] of this.others) if (!seen.has(id)) { this.dropWalker(w); this.others.delete(id); }
  }

  updateNear() {
    let best: VillageScene["near"] = null, bd = 1e9;
    for (const v of this.npcs) {
      if (v.def.layer !== this.layer) continue;
      const d = Math.hypot(v.spr.x - this.me.x, v.spr.y - this.me.y);
      if (d < 56 && d < bd) { bd = d; best = { kind: "npc", v }; }
    }
    for (const s of SPOTS) {
      if (s.layer !== this.layer || !s.r) continue;
      const d = Math.hypot(s.x * T - this.me.x, s.y * T - this.me.y);
      if (d < s.r + 10 && d < bd) { bd = d; best = { kind: "spot", s }; }
    }
    this.near = best;
    if (best && !dialogOpen()) {
      const x = best.kind === "npc" ? best.v.spr.x : best.s.x * T;
      const y = best.kind === "npc" ? best.v.spr.y - (best.v.def.id === "grinche" ? 44 : 56) : best.s.y * T - 36;
      const txt = best.kind === "npc" ? `E · Parler à ${best.v.def.name}` : `E · ${best.s.label}`;
      if (this.prompt.text !== txt) this.prompt.setText(txt);
      this.prompt.setPosition(x, y).setVisible(true);
    } else this.prompt.setVisible(false);
  }

  sendPos(dt: number) {
    if (!this.net) return;
    this.sendT -= dt;
    const s = `${Math.round(this.me.x)},${Math.round(this.me.y)},${this.dir},${this.moving ? 1 : 0},${this.layer}`;
    if (s === this.lastSent || this.sendT > 0) return;
    this.sendT = 0.08;
    this.lastSent = s;
    this.net.send("mv", { x: Math.round(this.me.x), y: Math.round(this.me.y), d: this.dir, m: this.moving, l: this.layer });
  }

  // ── Ambiance : heure du jour, lumières, particules ───────────
  /** Teinte et force de la nuit (0 = plein jour, 1 = nuit noire), selon l'heure réelle. */
  daylight(): { color: number; dark: number } {
    const now = new Date();
    const h = this.forcedHour ?? now.getHours() + now.getMinutes() / 60;
    const keys: [number, number, number][] = [
      [0, 0x4a5490, 0.85], [5, 0x4a5490, 0.85], [6.5, 0xd8a0a0, 0.45], [8, 0xfff0dd, 0.08], [12, 0xffffff, 0], [17, 0xfff0dd, 0.08],
      [18.5, 0xf0a070, 0.35], [20, 0x7a68b0, 0.65], [21.5, 0x4a5490, 0.85], [24, 0x4a5490, 0.85],
    ];
    let i = 0;
    while (i < keys.length - 2 && h >= keys[i + 1][0]) i++;
    const [h0, c0, d0] = keys[i], [h1, c1, d1] = keys[i + 1];
    const t = Math.max(0, Math.min(1, (h - h0) / (h1 - h0 || 1)));
    const col = Phaser.Display.Color.Interpolate.ColorWithColor(Phaser.Display.Color.ValueToColor(c0), Phaser.Display.Color.ValueToColor(c1), 1, t);
    return { color: Phaser.Display.Color.GetColor(col.r, col.g, col.b), dark: d0 + (d1 - d0) * t };
  }

  updateAmbience(dt: number) {
    const cam = this.cameras.main;
    // voile plein écran (multiply) : centré sur l'écran, assez grand pour tous les zooms
    this.shade.setPosition(cam.width / 2, cam.height / 2);
    let { color, dark } = this.daylight();
    if (this.layer === 1) { color = 0x7a68a0; dark = 0.6; }
    else if (this.rain) { dark = Math.min(1, dark + 0.2); color = 0x6e7896; }
    const nc = Phaser.Display.Color.ValueToColor(color);
    const mix = (v: number) => Math.round(Math.max(0, 255 + (v * 0.9 - 255) * dark));
    this.shade.setFillStyle(Phaser.Display.Color.GetColor(mix(nc.red), mix(nc.green), mix(nc.blue)), 1);
    // lumières : visibles à la tombée du jour, toujours dans l'antre
    const glow = this.layer === 1 ? 1 : Math.max(0, Math.min(1, (dark - 0.15) / 0.5));
    const t = this.time.now / 1000;
    for (const l of this.glows) {
      const on = l.layer === this.layer && (l as any).show !== false && glow > 0.02;
      l.img.setVisible(on);
      if (!on) continue;
      const f = 1 + Math.sin(t * 9 + l.base) * 0.05 * l.flick + Math.sin(t * 23 + l.base * 3) * 0.03 * l.flick;
      l.img.setDisplaySize(l.base * 2 * f, l.base * 2 * f).setAlpha(0.55 * glow);
    }
    if (this.heartSpr) this.heartSpr.setScale(0.75 + Math.max(0, Math.sin(t * 3.2)) * 0.04);
    this.spawnFx(dt, dark);
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life += dt;
      if (f.life >= f.max) { f.o.destroy(); this.fx.splice(i, 1); continue; }
      const a = f.life / f.max;
      if (f.kind === "fly") { f.ph += dt; f.o.x += Math.sin(f.ph * 1.7) * 12 * dt + f.vx * dt; f.o.y += Math.cos(f.ph * 1.3) * 10 * dt + f.vy * dt; f.o.setAlpha(Math.sin(a * Math.PI) * (0.5 + 0.5 * Math.sin(f.ph * 6))); }
      else if (f.kind === "smoke") { f.o.x += f.vx * dt + Math.sin(f.ph + f.life) * 4 * dt; f.o.y += f.vy * dt; f.o.setAlpha(0.35 * (1 - a)).setScale(1 + a * 2); }
      else if (f.kind === "ember" || f.kind === "mote") { f.o.x += f.vx * dt + Math.sin(f.ph + f.life * 3) * 6 * dt; f.o.y += f.vy * dt; f.o.setAlpha(1 - a); }
      else if (f.kind === "rain") { f.o.x += f.vx * dt; f.o.y += f.vy * dt; }
      else if (f.kind === "leaf") { f.o.x += f.vx * dt + Math.sin(f.ph + f.life * 2) * 14 * dt; f.o.y += f.vy * dt; f.o.setAlpha(Math.min(1, (1 - a) * 3)); (f.o as any).rotation += dt * 2; }
    }
  }

  spawnFx(dt: number, dark: number) {
    const cam = this.cameras.main, v = cam.worldView;
    const add = (o: VillageScene["fx"][number]["o"], kind: string, vx: number, vy: number, max: number, depth = 1e6 + 1) => {
      o.setDepth(depth);
      this.fx.push({ o, vx, vy, life: 0, max, kind, layer: this.layer, ph: Math.random() * 10 });
    };
    if (this.fx.length > 220) return;
    const R = Math.random;
    if (this.layer === 0) {
      // lucioles (nuit), près de l'étang et de la place
      if (dark > 0.4 && R() < dt * 6) {
        const near = R() < 0.6 ? { x: 37 * T, y: 26 * T } : { x: 22 * T, y: 22 * T };
        add(this.add.circle(near.x + (R() - 0.5) * 360, near.y + (R() - 0.5) * 220, 1.4, 0xfff4a0).setBlendMode(Phaser.BlendModes.ADD), "fly", (R() - 0.5) * 6, (R() - 0.5) * 6, 5 + R() * 4);
      }
      // feuilles (jour)
      if (dark < 0.4 && !this.rain && R() < dt * 1.2) add(this.add.rectangle(v.x + R() * v.width, v.y - 8, 3, 2, R() < 0.5 ? 0x9a7a3a : 0x6a8a3a), "leaf", 14 + R() * 10, 22 + R() * 10, 9, 1e5);
      // fumée des cheminées (taverne, forge)
      if (R() < dt * 3) {
        const [x, y] = R() < 0.6 ? [23.9 * T, 4.2 * T] : [8.3 * T, 20.3 * T];
        add(this.add.circle(x, y, 4, 0xb8b0c0), "smoke", 6 + R() * 4, -16 - R() * 6, 4.5, 1e5 + 1);
      }
      // braises du feu de camp
      if (R() < dt * 7) add(this.add.circle(18.7 * T + (R() - 0.5) * 12, 20.7 * T, 1, 0xffa040).setBlendMode(Phaser.BlendModes.ADD), "ember", (R() - 0.5) * 8, -24 - R() * 14, 1.4);
      // pluie
      if (this.rain) for (let i = 0; i < 4; i++) if (R() < dt * 60) add(this.add.rectangle(v.x + R() * (v.width + 80) - 40, v.y - 10, 1, 7, 0xa8b8e0, 0.55), "rain", -40, 360, (v.height + 20) / 360, 1e6 + 1);
    } else {
      // l'antre : poussières violettes qui montent de l'Arbre et du Cœur
      if (R() < dt * 8) {
        const [x, y] = R() < 0.6 ? [15 * T + (R() - 0.5) * 160, 9 * T] : [15 * T + (R() - 0.5) * 50, 14.6 * T];
        add(this.add.circle(x, y, 1.2, R() < 0.7 ? 0xc080ff : 0xff6080).setBlendMode(Phaser.BlendModes.ADD), "mote", (R() - 0.5) * 6, -14 - R() * 12, 3 + R() * 2);
      }
      // lumière qui tombe du puits
      if (R() < dt * 3) add(this.add.circle(15 * T + (R() - 0.5) * 30, 18.5 * T, 1, 0xfff0c0).setBlendMode(Phaser.BlendModes.ADD), "mote", 0, 8 + R() * 4, 2.5);
    }
  }

  updateHud() {
    const el = document.getElementById("v-online");
    if (!el) return;
    const n = this.net ? this.net.state?.players?.size ?? 1 : 0;
    const txt = this.net ? `${n} au village` : this.netWanted ? "Hors ligne" : "";
    if (el.textContent !== txt) el.textContent = txt;
    const where = this.layer === 1 ? "L'antre du Maître" : "Le village";
    const w = document.getElementById("v-where");
    if (w && w.textContent !== where) w.textContent = where;
  }
}
