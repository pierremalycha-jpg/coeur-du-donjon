// ─────────────────────────────────────────────────────────────
//  DungeonRoom — une partie : salon → préparation → run → fin.
//  Le serveur fait autorité sur toute la simulation.
// ─────────────────────────────────────────────────────────────
import { SHAPE, TRIAL, legendaryCount, CHAINS, CAMP, LOBBY, GRIMOIRE, MERCHANT, buildValid, defaultBuild, isPower, powerPool, powerCdMult, powerCostMult, type PowerKind } from "../../../shared/constants";
import { SIEGE, SIEGE_IDS, type SiegeKind, TIDE, ANNEX, type AnnexKind, isAnnexKind, HERSE, DOCTRINES, DOCTRINE_IDS, isDoctrine, NECRO_RISE, WARCRY, NEMESIS, nemesisName } from "../../../shared/constants";
import { type Gear, type AffixKind, AFFIXES, rollGear, rollRarity, DROP_WEIGHTS, CHEST_KEEP, GEAR_SLOTS, LEG, LEGENDARY, encodeGear, decodeGear, affixOf, slotIndex, gearName, gearIcon, AFFIX_CAP, canEquip, gearClass, CLASS_LABEL } from "../../../shared/loot";
import { Room, type Client } from "colyseus";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Annex, Feature, GameState, Heart, Herse, Monster, Pickup, Player, Projectile, Prop, Reign, Trap, Zone } from "./schema";
import {
  ARROW, CLASSES, GAME, HERO, HERO_PROJ, ITEMS, MAP_H, MAP_W, MONSTERS, MST, PATCH_RATE_MS, SERVER_TICK_MS, SKILLS, TILE, TRAPS, TST,
  PERKS, atkCdFor, auraRadius, classOf, heroDamage, heroMaxHp, holyRadius, manaRegenAt, meleeReach, novaRadius,
  perkCount, skillCdFor, splashRadius, whirlRadius, xpForLevel, SPELLS, spawnMinDistNow, NECRO, FLAMES, BOSS, BATK, LICH, SPIDER, ROOMS, DM_MONSTERS, isBoss,
  HAND, MIMIC, TERRAIN, INVASION, ASSAULT, LAIR, LAIR_KINDS, LAIR_ROMAN, lairTier, lairCap, isLairKind, packSize, invasionMax, isBiome, DM_PROG, dmXpForLevel, TALENTS, TALENT_IDS, DM_T, ELITE, POSSESS, dmRankOf, dmStartValid, renownFor,
  DEFAULT_MINUTES, isDuration, paceOf, hourglassCut, invasionCd, invasionFirst, heartPace,
  ALLY, TOME, TOME_IDS, TOMES, WEAPON, RELIC, LOOT, COMMON_ITEMS, WEAPON_ITEMS, RELIC_ITEMS, BOSS_ORDERS, BOSS_ORDER_RANGE, effMult,
  CHAMP, CHAMP_INFO, CRATE, BREAK, CHARGE, FALL, KICK, GIANT_HAND, champMax, isChamp, CHAMP_IDS, NATIVE, KEYS,
  NIGHT, WELL, UNIT_LV, UNIT_NAMES, isUnitKind, unitHp, unitDmg, unitXp, THREAT, threatHp, threatDmg, heartArmor, respawnFor,
  type ItemKind, type MonsterKind, type Role, type TomeKind,
} from "../../../shared/constants";
import { ringField, WATER } from "../../../shared/dungeon";
import { CHASM, FLOOR, GATE, WALL, Grid, LAVA, bfs, nearChasm, biomeOfSeed, flameDir, generateDungeon, lineOfSight, lineOfWalk, moveCircle, roomCenter, tileInRect, type Dungeon } from "../../../shared/dungeon";
import { stepHero, type HeroInput, type MoveOpts } from "../../../shared/movement";
import { HeroBots, botClasses, botName } from "./herobots";
import { accounts } from "../accounts";
import { heroRankOf, heroRenownFor, HERO_RENOWN } from "../../../shared/constants";
import { sanitizeProfile, type Profile } from "../../../shared/profile";
import { owns, masteryOf, dayOf, type GameResult } from "../../../shared/progression";

interface HeroScratch { queue: HeroInput[]; atkCd: number; combo: number; comboT: number; hitN: number; lavaT?: number; kickCd?: number; strug?: number; lastIn?: number }
interface AllyScratch { atkCd: number; burnless?: boolean }
interface Meteor { x: number; y: number; t: number; dmg: number; owner: string }
interface MonScratch {
  aggro: boolean; kbx: number; kby: number; stun: number; atkCd: number; lock: number;
  risen?: boolean;
  kickBy?: string;                       // renversé par ce héros (s'il tombe dans un gouffre, c'est sa victime)
  // Main du Maître
  grabCd?: number; heldDmg?: number; prevG?: number; prevA?: number;   // déjà relevé une fois (Ossuaire, Nécromant)
  // Gardien du cœur
  enraged?: boolean; summonT?: number; chargeT?: number; hits?: Set<string>; px?: number; py?: number;
  blinkCd?: number; webCd?: number;
  burnDps?: number; burnBy?: string; burnT?: number; burnAcc?: number;   // brûlure de la Lame ardente
  order?: boolean;                       // l'attaque en cours a été ordonnée par le Maître
  lair?: string;                         // rejeton : id du repaire qui l'a produit
  brood?: number;                        // repaire : s avant la prochaine fournée
  ox?: number; oy?: number;              // rejeton : dernière position hors de la salle d'entrée
  champ?: boolean;                       // champion (mini-boss posé par le Maître)
  native?: boolean;                      // habitant du donjon (meute native, gardien d'un coffre à clé) : pas au Maître
  spT?: number;                          // champion : s avant son attaque spéciale
  raiseT?: number;                       // Roi des os : s avant de relever des squelettes
  master?: string;                       // squelette relevé par un Roi des os : id de son maître
  well?: string;                         // gobelin porteur : id du puits qu'il exploite
  fillT?: number;                        // gobelin porteur : s passées à puiser
  shadeTmp?: boolean;                    // Ombre surgie pour une Nuit noire (repart à l'aube)
  pounceCd?: number;                     // Ombre : recharge du bond
}
interface TrapScratch { t: number; hit: Set<string>; tick: number }
interface ProjScratch {
  life: number; dmg: number; team: "m" | "h"; owner: string; knock: number;
  pierce: number; hits: Set<string>;
  web?: boolean;   // boule de toile : laisse une zone collante à l'impact
  z?: number;      // deathmatch : hauteur du tireur au départ (les sauteurs passent au-dessus)
}

const TAU = Math.PI * 2;
const angDiff = (a: number, b: number) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return Math.abs(d);
};
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

const mName = (m: Monster) => MONSTERS[m.kind as MonsterKind]?.name ?? "";
/** Sources de dégâts qui viennent des outils du Maître : elles remplissent son fil d'événements. */
/** Pings d'équipe : genres admis et délai minimal entre deux pings d'un même joueur (ms). */
const PING_KINDS = new Set(["here", "danger", "chest"]);
const PING_GAP = 700;
const DM_FEED_SRC = new Set(["Pointes", "Mur de flammes", "Mimique", "Main du Maître", "Caisse", "Explosion"]);

export class DungeonRoom extends Room<{ state: GameState }> {
  // ── Deathmatch (11/12) : crochets surchargés par ArenaRoom (rien ne change en Maître contre Héros) ──
  /** Les héros peuvent se blesser entre eux. */
  pvp = false;
  /** Adversaires d'un héros (vide hors deathmatch). */
  foes(_id: string): [string, Player][] { return []; }
  /** Un héros en touche un autre (deathmatch). */
  pvpHit(_by: string, _oid: string, _o: Player, _dmg: number, _kx: number, _ky: number, _knock: number, _heavy: boolean, _src = "") {}
  /** Options de mouvement (deathmatch : saut, glissade, tremplins). */
  moveOpts(_p: Player): MoveOpts | undefined { return undefined; }
  pingAt = new Map<string, number>();
  maxClients = GAME.maxHeroes + 1;

  grid: Grid | null = null;
  dungeon: Dungeon | null = null;
  journal = { curve: [] as number[], levers: [] as number[], downs: [] as number[], sample: 0, deathsBy: {} as Record<string, number>, at5: null as null | { lairs: number; levels: number[] }, equips: 0, walkBack: [] as number[], dmUsed: new Set<string>(), dmAssault: 0, downsAt: [] as [number, number, number, string][], manaFull: 0, hunts: 0 };
  deathAt = new Map<Player, { x: number; y: number }>();   // lieu de la dernière mort (temps de marche pour y revenir)
  walkBack = new Map<Player, { x: number; y: number; t: number }>();   // journal de partie (vision : mesurer les 45 %)
  story: { t: number; k: string; text: string }[] = [];   // récit de la partie (vision I17)
  risers: { x: number; y: number; t: number; lair?: string }[] = [];   // squelettes qui vont se relever
  herseTiles = new Set<number>();
  herseOrig = new Map<number, number>();
  curMid = "";             // monstre en train d'agir (pour savoir qui abat un héros : némésis)
  dmStreak = 0;            // victoires consécutives du Maître dans ce salon (handicap à partir de 2)
  lastLever: { x: number; y: number } | null = null;  // point de réapparition des héros (dernier levier actionné)
  gatesOpen = false;       // grilles de la chambre du cœur levées (tous les leviers actionnés)
  leverPaid = new Set<string>();   // leviers qui ont déjà donné leurs récompenses (un levier saboté puis relancé ne les redonne pas)
  flow = new Int32Array(MAP_W * MAP_H);
  flowTimer = 0;
  elapsed = 0;
  /** Facteur de rythme de la partie en cours (durée / 4 min) : divise les gains d'XP. */
  pace = 1;
  /** Tests : durée en secondes imposée à la prochaine partie (0 = celle du salon). */
  testRunTime = 0;
  manaMult = 1;
  blasts: { k: "freeze" | "gust"; x: number; y: number; t: number }[] = [];   // Gel et Bourrasque en attente
  frostImm = new Map<string, number>();                 // héros dégelé → instant (elapsed) jusqu'auquel il est immunisé
  propHold = new Map<string, number>();                 // caisse tenue par la main → s avant qu'elle retombe
  flights = new Map<string, { sx: number; sy: number; t: number; dur: number }>();   // caisses en vol
  corpses: { x: number; y: number; t: number }[] = []; // squelettes tombés (le nécromancien les relève)
  bossId = "";              // boss du Maître (vide tant qu'il dort)
  altarT = new Map<string, number>();
  // vision, étape 3 : anneaux, raccourcis, niches secrètes, Épreuve, paires d'objets, légendaires débloqués
  rings = new Int8Array(0);
  shortcuts: { room: number; tiles: number[] }[] = [];
  secrets: { door: number[]; tx: number; ty: number; t: number; open: boolean; hinted: Set<string> }[] = [];
  trial: { fid: string; mids: Set<string>; t: number } | null = null;
  legN = 4;
  siegeUsed = new Set<string>();      // défenses de siège déjà prises : jamais deux fois la même
  testSeed: number | undefined;   // temps passé par chaque héros sur l'autel
  healAcc = new Map<string, number>();  // soins de fontaine pas encore affichés
  bossWoken = false;
  shieldFx = 0;
  stats = newStats();       // statistiques de la partie (envoyées à tous à la fin)
  uid = 1;

  hs = new Map<string, HeroScratch>();
  acct = new Map<string, string>();               // sessionId → compte (roadmap 1.2) ; absent = invité
  guestProf = new Map<string, Profile>();         // profil annoncé par un invité (son navigateur le garde)
  /** Arbre des Ténèbres : le Maître ne peut choisir que ce qu'il a débloqué (coupé par défaut dans les tests). */
  locks = process.env.CDD_TEST !== "1";
  ms = new Map<string, MonScratch>();
  ts = new Map<string, TrapScratch>();
  ps = new Map<string, ProjScratch>();
  chestItems = new Map<string, Gear | "potion">();
  mimics = new Map<string, number>();     // coffre piégé → s avant son prochain tressaillement (jamais dans l'état partagé)
  // ── Portes scellées, coffres à clé, habitants du donjon (08/12) ──
  leverDoors = new Map<string, { i: number; t: number }[]>();   // levier → tuiles de sa porte scellée (terrain d'origine)
  vaultPlan: { pid: string; x: number; y: number; room: number }[] = [];
  vaults = new Map<string, Set<string>>();                      // coffre à clé → ses gardiens
  natives = new Set<string>();
  nativeT = 0;
  /** Menace (11/12) : × PV appliqué aux monstres en jeu, mana débordée en réserve pour la traque, temps depuis la dernière traque. */
  threatMult = 1;
  huntBank = 0;
  noHunt = false;
  huntGap = 0;
  nativeTarget = 0;
  testCalm = false;
  hintAt = new Map<string, number>();
  mimicLoot = new Map<string, { item: Gear | "potion" | null; gold: boolean }>();   // mimique réveillée → butin rendu à sa mort
  roomT = new Map<string, number>();    // temps passé par un héros sur une salle (clé « salle:héros »)
  as = new Map<string, AllyScratch>();  // chevaliers libérés
  pin = { mx: 0, my: 0, a: 0, g: 0, r: 0, age: 9 };   // entrées du Maître quand il incarne son boss (g : clic droit, Main du Maître)
  nightAt: { x: number; y: number } | null = null;   // Nuit noire annoncée : où l'Ombre surgira
  handDrops: { x: number; y: number; t: number }[] = [];   // Main du Maître en train de descendre
  bots = new HeroBots(this);                     // héros-bots du mode solo
  soloBots = 0;                                  // partie créée en solo : nombre de bots à ajouter au premier joueur
  // Invasion : champ de distances vers la porte du donjon, meutes de pillards en train de sortir du terrier
  exitFlow = new Int32Array(MAP_W * MAP_H);
  lairFlow = new Int32Array(MAP_W * MAP_H);   // distances vers le repaire le plus proche (retour des rejetons)
  lairFlowT = 0;
  // Puits de mana (08/12) : champ de distances vers le cœur et vers chaque puits, sur une grille où les grilles du cœur
  // laissent passer les porteurs (ils se faufilent entre les barreaux)
  gobGrid: Grid | null = null;
  heartFlow = new Int32Array(MAP_W * MAP_H);
  wellFlows = new Map<string, Int32Array<ArrayBuffer>>();
  wellFlowT = 0;
  wellT = new Map<string, number>();     // puits exploité → s avant le prochain porteur de remplacement
  burrows: { x: number; y: number; t: number; rush?: boolean }[] = [];
  escaped = 0;

  onCreate(options?: any) {
    const n = Math.floor(Number(options?.solo) || 0);
    if (n > 0) this.soloBots = Math.min(GAME.maxHeroes, n);
    this.state = new GameState();
    this.state.rg = new Reign();
    this.state.rg.build.push(...defaultBuild(this.state.doctrine));
    this.setPatchRate(PATCH_RATE_MS);
    // CDD_SPEED (tests seulement) : la simulation tourne k fois plus vite, pour mesurer l'équilibre sans attendre
    const k = process.env.CDD_TEST === "1" ? Math.max(1, Math.min(8, Math.floor(Number(process.env.CDD_SPEED) || 1))) : 1;
    this.setTimestep((dtMs) => { for (let i = 0; i < k; i++) this.tick(Math.min(dtMs, 100) / 1000); }, SERVER_TICK_MS);

    this.onMessage("role", (c, m: any) => this.setRole(c, m?.role));
    // Lancement : tout le monde se déclare prêt (« rdy »), puis compte à rebours. « start » reste pour un joueur seul et les tests.
    this.onMessage("start", (c) => {
      if (process.env.CDD_TEST === "1" || this.humans().length <= 1) return this.tryStart();
      c.send("err", { m: "Chacun doit se déclarer prêt." });
    });
    this.onMessage("rdy", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (!p || this.state.phase !== "lobby") return;
      p.ready = !!m?.on;
      this.checkReady();
    });
    // Grimoire du Maître (salon) et marchand (partie)
    this.onMessage("build", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role !== "dm" || this.state.phase !== "lobby") return;
      const b = buildValid(this.state.doctrine, m?.list);
      if (b.length !== GRIMOIRE.slots) return;
      const locked = b.find((k) => !this.dmOwns(c.sessionId, "power", k));
      if (locked) return c.send("err", { m: `${SPELLS[locked].name} se débloque dans l'Arbre des Ténèbres (Refuge).` });
      this.state.rg.build.clear(); this.state.rg.build.push(...b);
      this.unreadyAll();
    });
    this.onMessage("shop", (c, m: any) => this.shop(c, m));
    this.onMessage("pick", (c, m: any) => this.pickPerk(c.sessionId, m?.id));
    this.onMessage("cls", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p && this.state.phase === "lobby" && typeof m?.cls === "string" && m.cls in CLASSES && p.cls !== m.cls) { p.cls = m.cls; p.ready = false; this.refreshMeta(c.sessionId); this.checkReady(); }
    });
    this.onMessage("in", (c, m: any) => this.onInput(c, m));
    // Ping d'équipe : un héros marque un endroit, ses coéquipiers le voient (jamais le Maître)
    this.onMessage("ping", (c, m: any) => {
      const p = this.state.players.get(c.sessionId), now = Date.now();
      if (!p || (p.role !== "hero" && p.role !== "ally") || !this.grid || this.state.phase === "lobby") return;
      if (!isNum(m?.x) || !isNum(m?.y) || !PING_KINDS.has(m?.k)) return;
      if (now - (this.pingAt.get(c.sessionId) ?? 0) < PING_GAP) return;
      if (!this.grid.isFloor(Math.floor(m.x / TILE), Math.floor(m.y / TILE))) return;
      this.pingAt.set(c.sessionId, now);
      const msg = { id: c.sessionId, x: Math.round(m.x), y: Math.round(m.y), k: m.k };
      for (const cl of this.clients) {
        const r = this.state.players.get(cl.sessionId)?.role;
        if (r === "hero" || r === "ally") cl.send("ping", msg);
      }
    });
    this.onMessage("equip", (c, m: any) => this.onEquip(c, m));
    this.onMessage("siege", (c, m: any) => this.pickSiege(c, m?.k));
    this.onMessage("doctrine", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role === "dm" && this.state.phase === "lobby" && isDoctrine(m?.k) && !this.dmOwns(c.sessionId, "doctrine", m.k)) {
        c.send("err", { m: `La doctrine ${DOCTRINES[m.k as keyof typeof DOCTRINES].name} se débloque dans l'Arbre des Ténèbres (Refuge).` });
        return;
      }
      if (p?.role === "dm" && this.state.phase === "lobby" && isDoctrine(m?.k) && this.state.doctrine !== m.k) {
        this.state.doctrine = m.k;
        // le pouvoir de l'ancienne doctrine laisse sa place à celui de la nouvelle
        const own = DOCTRINES[m.k as keyof typeof DOCTRINES].spells[0];
        const b = [...this.state.rg.build].map((k) => (k === "raise" || k === "warcry") ? own : k);
        this.state.rg.build.clear(); this.state.rg.build.push(...b);
        this.unreadyAll();
      }
    });
    this.onMessage("dm", (c, m: any) => this.onDmAction(c, m));
    // Renommée du héros (vision C11-B) : annoncée au salon ; elle ne donne que des titres et des légendaires de plus
    this.onMessage("hprofile", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (!p || this.state.phase !== "lobby") return;
      // un compte : le serveur connaît la renommée, on ignore ce que le client annonce
      const u = this.accountOf(c.sessionId);
      p.hRank = u ? heroRankOf(u.profile.hero.xp) : Math.max(0, Math.min(HERO_RENOWN.ranks.length - 1, Math.floor(Number(m?.rank) || 0)));
    });
    // Profil complet d'un invité (phase 2) : déblocages, maîtrise. Comme le reste du profil invité, on le croit
    // sur parole (il vit dans son navigateur) ; un compte, lui, est lu sur le serveur.
    this.onMessage("prof", (c, m: any) => {
      if (!this.state.players.get(c.sessionId) || this.state.phase !== "lobby" || this.acct.has(c.sessionId)) return;
      this.guestProf.set(c.sessionId, sanitizeProfile(m));
      this.refreshMeta(c.sessionId);
    });
    this.onMessage("ready", (c) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role === "dm" && this.state.phase === "prep") this.startRun();
    });
    this.onMessage("dmpick", (c, m: any) => this.pickTalent(c.sessionId, m?.id));
    this.onMessage("possess", (c, m: any) => this.setPossess(c, !!m?.on, typeof m?.id === "string" ? m.id : ""));
    this.onMessage("dmprofile", (c, m: any) => this.setDmProfile(c, m));
    this.onMessage("bin", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role !== "dm" || !this.state.possessed || !m || !isNum(m.mx) || !isNum(m.my) || !isNum(m.r)) return;
      this.pin = { mx: clamp(m.mx, -1, 1), my: clamp(m.my, -1, 1), a: m.a ? 1 : 0, g: m.g ? 1 : 0, r: m.r, age: 0 };
    });
    this.onMessage("lobby", () => { if (this.state.phase === "end") this.toLobby(); });
    // Mode solo : le joueur devient Maître et affronte n héros-bots (0 = on retire les bots)
    this.onMessage("bots", (c, m: any) => this.setBots(c, Math.floor(Number(m?.n) || 0)));
    // Choix du boss par le Maître (salon ou préparation)
    this.onMessage("boss", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role !== "dm" || !isBoss(m?.k) || (this.state.phase !== "lobby" && this.state.phase !== "prep")) return;
      if (!this.dmOwns(c.sessionId, "boss", m.k)) return c.send("err", { m: `${MONSTERS[m.k as keyof typeof MONSTERS].name} se débloque dans l'Arbre des Ténèbres (Refuge).` });
      if (this.state.phase === "lobby" && this.state.bossKind !== m.k) this.unreadyAll();
      this.state.bossKind = m.k;
    });
    // Choix du lieu par le Maître (salon)
    this.onMessage("biome", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (p?.role !== "dm" || this.state.phase !== "lobby" || (m?.k !== "random" && !isBiome(m?.k))) return;
      if (this.state.biomePick !== m.k) this.unreadyAll();
      this.state.biomePick = m.k;
    });
    // Durée de la partie (par le Maître, au salon ; sans Maître, n'importe quel joueur)
    this.onMessage("minutes", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (!p || this.state.phase !== "lobby" || !isDuration(m?.m)) return;
      if (p.role !== "dm" && this.countRole("dm") > 0) return;
      if (this.state.minutes !== m.m) this.unreadyAll();
      this.state.minutes = m.m;
    });
    // Raccourci réservé aux tests automatiques (jamais actif en partie normale)
    if (process.env.CDD_TEST === "1") this.onMessage("test", (_c, m: any) => {
      if (m?.gates) this.openGates();
      // tests des anciens systèmes : donjon sans habitants ni portes scellées
      if (m?.calm) this.testCalm = true;
      if (typeof m?.locks === "boolean") { this.locks = m.locks; this.enforceDmChoices(); }
      if (m?.unseal) for (const fid of [...this.leverDoors.keys()]) this.unseal(fid);
      if (typeof m?.keys === "number") this.state.rg.keys = m.keys;
      if (this.state.phase === "run" && typeof m?.heart === "number") this.openGates(), this.damageHeart(Math.max(0, this.state.heart.hp - m.heart), false);
      if (typeof m?.time === "number") this.state.timer = m.time;
      if (isBoss(m?.bossKind)) this.state.bossKind = m.bossKind;
      if (isBiome(m?.biome) && this.state.phase === "lobby") this.state.biomePick = m.biome;
      if (typeof m?.runTime === "number" && m.runTime >= 30 && this.state.phase === "lobby") this.testRunTime = m.runTime;
      if (typeof m?.bossHp === "number" && this.bossAlive()) this.state.monsters.get(this.bossId)!.hp = m.bossHp;
      if (m?.tp) this.state.players.forEach((p) => { if (p.role === "hero") { p.x = m.tp.x; p.y = m.tp.y; p.vx = 0; p.vy = 0; } });
      if (typeof m?.heroHp === "number") this.state.players.forEach((p) => { if (p.role === "hero" && p.alive) p.hp = Math.min(p.maxHp, m.heroHp); });
      if (typeof m?.hunt === "boolean") this.noHunt = !m.hunt;   // tests : couper la traque (11/12)
      if (m?.kill) this.state.players.forEach((p, id) => { if (p.role === "hero" && p.alive) { p.invuln = 0; p.dashT = 0; this.damageHero(id, p, 99999, 0, 0, 0); } });
      if (m?.orb && isNum(m.orb.x) && isNum(m.orb.y)) { const pk = new Pickup(); pk.kind = "orb"; pk.x = m.orb.x; pk.y = m.orb.y; this.state.pickups.set(this.newId("p"), pk); }
      if (typeof m?.drop === "number" && isNum(m.x) && isNum(m.y)) this.dropGear(m.x, m.y, this.gear(Math.max(0, Math.min(LEG, m.drop)), 5, m.slot ?? "weapon", m.cls));
      // équipe un légendaire précis (09/12) : { equipLeg: "colossus" }
      if (typeof m?.equipLeg === "string") {
        const slot = (Object.keys(LEGENDARY) as Gear["s"][]).find((k) => (LEGENDARY[k] as string[]).includes(m.equipLeg));
        if (slot) this.state.players.forEach((p, id) => { if (p.role === "hero") { const g = this.gear(LEG, 3, slot); g.leg = m.equipLeg; this.equipGear(id, p, g, p.x, p.y); } });
      }
      if (typeof m?.gear === "number") this.state.players.forEach((p, id) => { if (p.role === "hero") this.equipGear(id, p, this.gear(Math.max(0, Math.min(LEG, m.gear)), 3, m.slot ?? "weapon"), p.x, p.y); });
      if (typeof m?.give === "string" && m.give in ITEMS) this.state.players.forEach((p) => { if (p.role === "hero") this.applyItem(p, m.give); });
      if (typeof m?.mana === "number") this.state.mana = m.mana;
      if (m?.wake && !this.bossWoken && this.state.phase === "run") this.wakeBoss();
      if (m?.clear) { this.state.monsters.clear(); this.ms.clear(); }
      if (typeof m?.hitMons === "number") [...this.state.monsters.entries()].forEach(([mid, mo]) => { if (!isBoss(mo.kind) && mo.kind !== "lair") this.damageMonster(mid, mo, m.hitMons, 0, 1, 0, "", false, false); });
      if (typeof m?.dmxp === "number") this.dmXp(m.dmxp * this.pace);
      if (typeof m?.talent === "string" && m.talent in TALENTS) this.applyTalent(m.talent);
      if (typeof m?.gold === "number") this.state.gold = m.gold;
      if (Array.isArray(m?.build)) { const b = buildValid(this.state.doctrine, m.build, GRIMOIRE.maxSlots); if (b.length) { this.state.rg.build.clear(); this.state.rg.build.push(...b); } }
      if (typeof m?.cdSab === "number") this.state.rg.cdSab = m.cdSab;
      if (typeof m?.cdHand === "number") this.state.rg.cdHand = m.cdHand;
      if (typeof m?.cdNight === "number") this.state.rg.cdNight = m.cdNight;
      if (typeof m?.night === "number" && this.state.rg.night > 0) this.state.rg.night = m.night;   // captures : prolonger la nuit
      if (m?.kickReady) this.hs.forEach((h) => { h.kickCd = 0; });
      if (typeof m?.handGrabCd === "number") this.state.monsters.forEach((mo, mid) => { const c = this.ms.get(mid); if (mo.kind === "hand" && c) c.grabCd = m.handGrabCd; });
      if (m?.wave && isNum(m.wave.x) && isNum(m.wave.y)) {
        const n = Number(m.wave.n) || 1;
        for (let i = 0; i < n; i++) this.burrows.push({ x: m.wave.x, y: m.wave.y, t: i * INVASION.stagger });
        this.broadcast("fx", { t: "wave", x: m.wave.x, y: m.wave.y, n });
      }
      if (typeof m?.invasion === "number") this.state.invasion = m.invasion;
      if (typeof m?.cdWave === "number") this.state.cdWave = m.cdWave;
      if (typeof m?.barricade === "number") this.state.barricade = m.barricade;
      if (typeof m?.heroXp === "number") this.state.players.forEach((p, id) => { if (p.role === "hero") this.giveXp(id, p, m.heroXp * this.pace); });
      if (typeof m?.lairHp === "number") this.state.monsters.forEach((mo) => { if (mo.kind === "lair") mo.hp = Math.min(mo.maxHp, m.lairHp); });
      if (typeof m?.champHp === "number") this.state.monsters.forEach((mo) => { if (isChamp(mo.kind)) mo.hp = Math.min(mo.maxHp, m.champHp); });
      if (typeof m?.cdFreeze === "number") this.state.cdFreeze = m.cdFreeze;
      if (typeof m?.cdChamp === "number") this.state.cdChamp = m.cdChamp;
      if (typeof m?.tideT === "number") this.state.rg.tideT = m.tideT;
      if (isDoctrine(m?.doctrine)) this.state.doctrine = m.doctrine;
      if (typeof m?.seed === "number") this.testSeed = m.seed >>> 0;
      if (m?.spawn && m.spawn.k in MONSTERS && isNum(m.spawn.x) && isNum(m.spawn.y)) this.spawnMonster(m.spawn.k, m.spawn.x, m.spawn.y, false);
    });
  }

  // ── Connexions ───────────────────────────────────────────────
  onJoin(client: Client, options: any) {
    const p = new Player();
    const used = new Set<number>();
    this.state.players.forEach((o) => used.add(o.color));
    let color = 0;
    while (used.has(color)) color++;
    p.color = color;
    const raw = typeof options?.name === "string" ? options.name : "";
    p.name = raw.replace(/[<>]/g, "").trim().slice(0, 16) || `Joueur ${color + 1}`;
    // Compte (roadmap 1.2) : on joue sous son nom de compte, et la renommée vient du serveur
    const u = accounts.byToken(options?.token);
    if (u && [...this.acct.values()].includes(u.id)) throw new Error("Ce compte est déjà dans la partie.");
    if (u) {
      this.acct.set(client.sessionId, u.id);
      p.name = u.name;
      p.hRank = heroRankOf(u.profile.hero.xp);
      p.dmRank = dmRankOf(u.profile.dm.xp);
      p.dmStart.push(...dmStartValid(u.profile.dm.xp, u.profile.dm.start));
      p.mastery = masteryOf(u.profile.classes[p.cls as keyof typeof u.profile.classes]?.xp ?? 0);
    }
    p.role = "none";
    this.state.players.set(client.sessionId, p);
    this.hs.set(client.sessionId, { queue: [], atkCd: 0, combo: 0, comboT: 0, hitN: 0 });
    this.checkReady();   // un nouveau venu n'est pas prêt : le compte à rebours s'arrête
    if (this.soloBots) { const n = this.soloBots; this.soloBots = 0; this.setBots(client, n); }
  }

  /** Mode solo : le demandeur devient Maître du Donjon, et l'équipe de héros est complétée par n bots. */
  setBots(c: Client, n: number) {
    const s = this.state;
    if (s.phase !== "lobby") return;
    const p = s.players.get(c.sessionId);
    if (!p) return;
    for (const id of [...this.bots.ids]) { s.players.delete(id); this.hs.delete(id); this.bots.remove(id); }
    if (n <= 0) return;
    if (p.role !== "dm") {
      if (this.countRole("dm") > 0) return c.send("err", { m: "Il y a déjà un Maître du Donjon." });
      p.role = "dm";
    }
    const used = new Set<number>();
    s.players.forEach((o) => used.add(o.color));
    for (const cls of botClasses(n)) {
      if (this.countRole("hero") >= GAME.maxHeroes) break;
      const b = new Player();
      let color = 0;
      while (used.has(color)) color++;
      used.add(color);
      b.color = color; b.cls = cls; b.role = "hero"; b.bot = true; b.name = botName(cls);
      const id = this.newId("bot");
      s.players.set(id, b);
      this.hs.set(id, { queue: [], atkCd: 0, combo: 0, comboT: 0, hitN: 0 });
      this.bots.add(id);
    }
  }

  // Coupure réseau : on garde la place du joueur 20 s, le client se reconnecte tout seul
  onDrop(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = false;
    this.allowReconnection(client, 20);
  }

  onReconnect(client: Client) {
    const p = this.state.players.get(client.sessionId);
    if (p) p.connected = true;
    const h = this.hs.get(client.sessionId);
    if (h) h.queue.length = 0;
  }

  onLeave(client: Client) {
    if (this.state.players.get(client.sessionId)?.role === "dm") this.release();
    this.state.players.delete(client.sessionId);
    this.hs.delete(client.sessionId);
    this.acct.delete(client.sessionId);
    this.guestProf.delete(client.sessionId);
    // il ne reste que des bots : plus personne pour jouer
    if (!this.clients.some((c) => c.sessionId !== client.sessionId)) { for (const id of this.bots.ids) this.state.players.delete(id); this.bots.clear(); }
    if (this.state.phase !== "lobby" && this.countRole("hero") === 0) this.toLobby();
    else this.checkReady();
  }

  /** Joueurs humains (les héros-bots sont toujours prêts). */
  humans() { return [...this.state.players.values()].filter((p) => !p.bot && p.role !== "ally"); }

  /** Salon : quand tous les humains sont prêts, compte à rebours ; sinon on l'arrête. */
  checkReady() {
    const s = this.state;
    if (s.phase !== "lobby") { s.rg.go = 0; return; }
    const hs = this.humans();
    const all = hs.length > 0 && hs.every((p) => p.ready);
    const heroes = [...s.players.values()].some((p) => p.role === "hero" || p.role === "none");
    if (!all || !heroes) { s.rg.go = 0; return; }
    if (s.rg.go <= 0) s.rg.go = hs.length <= 1 ? 0.01 : LOBBY.countdown;
  }

  /** Un réglage de la partie a changé : chacun doit le revoir et se redéclarer prêt. */
  unreadyAll() {
    this.state.players.forEach((p) => { if (!p.bot) p.ready = false; });
    this.state.rg.go = 0;
  }

  countRole(role: Role) {
    let n = 0;
    this.state.players.forEach((p) => { if (p.role === role) n++; });
    return n;
  }

  setRole(c: Client, role: unknown) {
    if (this.state.phase !== "lobby") return;
    const p = this.state.players.get(c.sessionId);
    if (!p || (role !== "hero" && role !== "dm" && role !== "none")) return;
    if (role === p.role) return;
    if (role === "dm" && this.countRole("dm") > 0) return c.send("err", { m: "Il y a déjà un Maître du Donjon." });
    if (role === "hero" && this.countRole("hero") >= GAME.maxHeroes) return c.send("err", { m: "L'équipe de héros est complète." });
    p.role = role;
    p.ready = false;
    if (role === "dm") this.enforceDmChoices();
    this.checkReady();
  }

  /** Profil du Maître (renommée + talents de départ) : annoncé par le client au salon, revalidé ici. */
  setDmProfile(c: Client, m: any) {
    const p = this.state.players.get(c.sessionId);
    if (!p || this.state.phase !== "lobby") return;
    const u = this.accountOf(c.sessionId);
    const xp = u ? u.profile.dm.xp : Math.max(0, Math.min(1e6, Math.floor(Number(m?.xp) || 0)));
    const start = dmStartValid(xp, m?.start);
    p.dmRank = dmRankOf(xp);
    p.dmStart.clear();
    p.dmStart.push(...start);
    if (u) accounts.setStart(u.id, start);
  }

  /** Profil du joueur : celui de son compte, sinon celui que son navigateur a annoncé (invité). */
  profileOf(sessionId: string): Profile | null {
    return this.accountOf(sessionId)?.profile ?? this.guestProf.get(sessionId) ?? null;
  }
  /** Le Maître possède-t-il ce boss, cette doctrine, ce pouvoir ? (Arbre des Ténèbres) */
  dmOwns(sessionId: string, kind: "boss" | "doctrine" | "power", ref: string) {
    return !this.locks || owns(this.profileOf(sessionId)?.unlocks ?? [], kind, ref);
  }
  /** Ce qui se lit du profil dans la liste des joueurs : rangs, talents de départ, maîtrise de la classe choisie. */
  refreshMeta(sessionId: string) {
    const p = this.state.players.get(sessionId), prof = this.profileOf(sessionId);
    if (!p || !prof) return;
    if (this.acct.has(sessionId)) {
      p.hRank = heroRankOf(prof.hero.xp);
      p.dmRank = dmRankOf(prof.dm.xp);
    }
    p.mastery = masteryOf(prof.classes[p.cls as keyof typeof prof.classes]?.xp ?? 0);
    if (p.role === "dm") this.enforceDmChoices();
  }
  /** Boss, doctrine et grimoire du Maître ramenés à ce qu'il a débloqué (nouveau Maître, profil arrivé…). */
  enforceDmChoices() {
    const s = this.state;
    let dmId = "";
    s.players.forEach((p, id) => { if (p.role === "dm" && !p.bot) dmId = id; });
    if (!dmId || !this.locks || (s.phase !== "lobby" && s.phase !== "prep")) return;
    if (!this.dmOwns(dmId, "boss", s.bossKind)) s.bossKind = "boss";
    if (!this.dmOwns(dmId, "doctrine", s.doctrine)) {
      s.doctrine = "necro";
      s.rg.build.clear(); s.rg.build.push(...defaultBuild("necro"));
    }
    const b = [...s.rg.build];
    if (b.some((k) => !this.dmOwns(dmId, "power", k))) { s.rg.build.clear(); s.rg.build.push(...defaultBuild(s.doctrine)); }
  }

  /** Compte du joueur, s'il s'est connecté avec un compte valide. */
  accountOf(sessionId: string) {
    const id = this.acct.get(sessionId);
    return id ? accounts.byId(id) : null;
  }

  // ── Cycle de partie ──────────────────────────────────────────
  tryStart() {
    if (this.state.phase !== "lobby") return;
    this.enforceDmChoices();
    // Les indécis deviennent héros s'il reste de la place
    this.state.players.forEach((p) => {
      if (p.role === "none" && this.countRole("hero") < GAME.maxHeroes) p.role = "hero";
    });
    if (this.countRole("hero") === 0) return;
    this.state.players.forEach((p) => { p.ready = false; });
    this.state.rg.go = 0;
    {
      // grimoire : 3 pouvoirs valides pour la doctrine, sinon celui par défaut
      const rg = this.state.rg, b = buildValid(this.state.doctrine, [...rg.build]);
      rg.build.clear(); rg.build.push(...(b.length === GRIMOIRE.slots ? b : defaultBuild(this.state.doctrine)));
      rg.ranks.clear(); rg.cdSab = 0;
    }
    this.leverPaid.clear();

    const seed = this.testSeed ?? (Math.random() * 0xffffffff) >>> 0;
    this.bots.reset();
    const s0 = this.state;
    // vision C12 : la carte grandit avec le nombre de héros (environ 100 s de marche par tournée)
    const d = generateDungeon(seed, isBiome(s0.biomePick) ? s0.biomePick : biomeOfSeed(seed), this.countRole("hero"));
    s0.biome = d.biome;
    this.dungeon = d;
    this.gatesOpen = d.gates.length === 0;
    this.lastLever = null;
    this.grid = new Grid(d.w, d.h, d.tiles);
    {
      const ec = roomCenter(d.rooms[d.entrance]), hc = roomCenter(d.rooms[d.heartRoom]);
      this.rings = ringField(this.grid, ec, hc);
      this.shortcuts = d.shortcuts.map((x) => ({ ...x }));
      this.secrets = d.secrets.map((x) => ({ ...x, t: 0, open: false, hinted: new Set<string>() }));
      this.state.rg.chokes = d.chokes.map((c) => `${c.tx},${c.ty}`).join(";");
      let best = 0;
      s0.players.forEach((p) => { if (p.role === "hero") best = Math.max(best, p.hRank); });
      this.legN = legendaryCount(best);
      this.trial = null;
      s0.sluices.clear();
      for (const sl of d.sluices) {
        const z = new Herse();
        z.x = (sl.tx + 0.5) * TILE; z.y = (sl.ty + 0.5) * TILE; z.tiles = sl.tiles.join(",");
        s0.sluices.set(this.newId("e"), z);
      }
    }
    const s = this.state;
    s.seed = seed;
    s.mapW = d.w; s.mapH = d.h;
    s.tiles = this.grid.toString();

    const er = d.rooms[d.entrance];
    const ec = roomCenter(er);
    s.entranceX = (ec.tx + 0.5) * TILE;
    s.entranceY = (ec.ty + 0.5) * TILE;
    s.entranceRoom.clear();
    s.entranceRoom.push(er.x, er.y, er.w, er.h);
    // Porte du donjon : au milieu du mur ouest de la salle d'entrée (la salle la plus à l'ouest)
    s.exitX = (er.x + 0.5) * TILE;
    s.exitY = (er.y + Math.floor(er.h / 2) + 0.5) * TILE;
    s.runTime = this.testRunTime || (isDuration(s.minutes) ? s.minutes : DEFAULT_MINUTES) * 60;
    this.pace = paceOf(s.runTime);
    s.invasion = 0; s.invasionMax = invasionMax(this.countRole("hero")); s.barricade = 1; s.cdWave = 0; s.endWhy = "";
    this.burrows = [];

    const hc = roomCenter(d.rooms[d.heartRoom]);
    const heart = new Heart();
    heart.x = (hc.tx + 0.5) * TILE; heart.y = (hc.ty + 0.5) * TILE;
    { const hr = d.rooms[d.heartRoom]; heart.rx = hr.x; heart.ry = hr.y; heart.rw = hr.w; heart.rh = hr.h; }
    const nHeroes = this.countRole("hero");
    heart.hp = heart.maxHp = Math.round(GAME.heartHp * (1 + GAME.heartHpPerExtraHero * (nHeroes - 1)) * heartPace(s.runTime));
    this.manaMult = 1 + GAME.manaPerExtraHero * (nHeroes - 1);
    heart.pulse = GAME.heartPulseEvery;
    s.heart = heart;

    this.clearEntities();
    // Butin (vision C1) : l'objet d'un coffre est tiré à l'ouverture ; la salle au trésor donne du rare ou du légendaire.
    const tr = d.special.find((sp) => sp.kind === "treasure");
    const trRoom = tr ? d.rooms[tr.room] : null;
    // 09/12 : un peu moins de coffres ordinaires (CHEST_KEEP), ceux de la salle au trésor restent tous
    const plain = d.chests.filter((c) => !(trRoom && tileInRect(c.tx, c.ty, trRoom)));
    const keepN = Math.round(plain.length * CHEST_KEEP);
    const drop = new Set([...plain].sort(() => Math.random() - 0.5).slice(keepN));
    for (const c of d.chests) if (!drop.has(c)) this.addChest((c.tx + 0.5) * TILE, (c.ty + 0.5) * TILE, null, !!trRoom && tileInRect(c.tx, c.ty, trRoom));

    this.placeCrates(d);

    // Salles spéciales
    s.features.clear();
    for (const sp of d.special) {
      const r = d.rooms[sp.room], c = roomCenter(r);
      const f = new Feature();
      f.kind = sp.kind; f.x = (c.tx + 0.5) * TILE; f.y = (c.ty + 0.5) * TILE;
      f.v = sp.kind === "fountain" ? ROOMS.fountain.capacity : 0;
      f.rx = r.x; f.ry = r.y; f.rw = r.w; f.rh = r.h;
      s.features.set(this.newId("f"), f);
    }
    this.altarT.clear(); this.healAcc.clear(); this.roomT.clear();
    this.setupKeys(d);
    this.setupWells(d);

    let i = 0;
    s.players.forEach((p, id) => {
      if (p.role !== "hero") return;
      this.resetHero(p, i++);
      const h = this.hs.get(id);
      if (h) { h.queue.length = 0; h.atkCd = 0; h.combo = 0; h.comboT = 0; h.hitN = 0; }
    });

    s.gold = GAME.prepGold - (this.dmStreak >= 2 ? GAME.streakMalus : 0);
    s.mana = GAME.manaStart;
    s.manaMax = GAME.manaMax;
    s.dmLevel = 1; s.dmXp = 0; s.dmXpNext = dmXpForLevel(1);
    s.dmTalents.clear(); s.dmChoices.clear(); s.dmPicks = 0; s.possessed = false; s.possessId = "";
    s.dmKos = 0; s.dmRenown = 0;
    this.stats = newStats();
    this.journal = { curve: [] as number[], levers: [] as number[], downs: [] as number[], sample: 0, deathsBy: {} as Record<string, number>, at5: null as null | { lairs: number; levels: number[] }, equips: 0, walkBack: [] as number[], dmUsed: new Set<string>(), dmAssault: 0, downsAt: [] as [number, number, number, string][], manaFull: 0, hunts: 0 }; this.deathAt.clear(); this.walkBack.clear();
    this.story = []; this.risers = []; this.herseTiles.clear(); this.herseOrig.clear();
    this.siegeUsed.clear();
    s.annexes.clear(); s.herses.clear(); s.rg.siege.clear(); s.rg.siegeT = 0; s.rg.siegeStep = 0; s.rg.heartShield = 0; s.rg.collapse = 0;
    s.rg.units.clear();
    s.rg.tideT = TIDE.first; s.assault = false; s.rg.cdRaise = 0; s.rg.cdWarcry = 0;
    // Talents de départ du Maître (débloqués par sa renommée, choisis au salon)
    s.players.forEach((p) => {
      if (p.role !== "dm") return;
      for (const id of p.dmStart) if (TALENTS[id]) s.dmTalents.set(id, 1);
    });
    s.manaMax = DM_T.manaMax(s.dmTalents);
    s.mana += s.manaMax - GAME.manaMax;
    s.winner = "";
    s.phase = "prep";
    // Sans Maître du Donjon (test en solo) : préparation écourtée
    s.timer = this.countRole("dm") > 0 ? GAME.prepTime : 3;
    this.flowTimer = 0;
    this.lock();
  }

  resetHero(p: Player, index: number) {
    const s = this.state;
    const offs = [[-1, -1], [1, -1], [-1, 1], [1, 1]][index % 4];
    p.x = s.entranceX + offs[0] * 20; p.y = s.entranceY + offs[1] * 20;
    p.level = 1; p.xp = 0; p.xpNext = xpForLevel(1);
    p.dmgBonus = 0; p.hpBonus = 0; p.kills = 0;
    p.maxHp = heroMaxHp(p.cls, 1, 0); p.hp = p.maxHp;
    p.speed = classOf(p.cls).speed;
    p.skillCd = 0;
    p.dmgMult = 1;
    p.perks.clear(); p.choices.clear(); p.picks = 0; p.cursed = 0;
    p.weapon = ""; p.wl = 0; p.relics.clear(); p.gear.clear(); for (const _ of GEAR_SLOTS) p.gear.push(""); p.gLeech = 0; p.gCdr = 0; p.gArmor = 0; p.ward = 0; p.usedRooms = 0;
    p.alive = true; p.respawn = 0; p.invuln = 0;
    p.dashT = 0; p.dashCd = 0; p.dashDx = 0; p.dashDy = 0; p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0; p.slow = 0; p.frozen = 0; p.held = 0;
  }

  startRun() {
    // L'or épargné en préparation devient du mana : épargner est un choix
    const st = this.state;
    if (st.gold > 0) { st.mana = Math.min(st.manaMax, st.mana + st.gold * GAME.goldToMana); this.broadcast("fx", { t: "savings", v: Math.round(st.gold * GAME.goldToMana) }); st.gold = 0; }
    this.state.phase = "run";
    this.state.timer = this.state.runTime;
    this.threatMult = 1; this.huntBank = 0; this.huntGap = THREAT.hunt.gap;
    this.elapsed = 0;
    const s = this.state;
    s.rg.night = 0; s.rg.nightW = 0; s.rg.cdNight = NIGHT.firstAt; this.nightAt = null;
    s.dark = 0; s.cdDark = 0; s.cdCurse = 0; s.cdFreeze = 0; s.cdGust = 0; s.cdChamp = 0; s.cdThrow = 0; s.cdOrder0 = 0; s.cdOrder1 = 0; s.cdOrder2 = 0;
    this.corpses = [];
    s.cdWave = invasionFirst(s.runTime); this.burrows = [];
    bfs(this.grid!, [{ tx: Math.floor(s.exitX / TILE), ty: Math.floor(s.exitY / TILE) }], this.exitFlow);
    this.bossId = ""; this.bossWoken = false;
    // Gardiens de la salle au trésor : ils attendent qu'on entre
    s.features.forEach((f) => {
      if (f.kind !== "treasure") return;
      const guards = ROOMS.treasure.guards;
      guards.forEach((k, i) => {
        const a = (i / guards.length) * Math.PI * 2;
        let x = f.x + Math.cos(a) * 40, y = f.y + 20 + Math.sin(a) * 24;
        if (this.grid!.circleHitsWall(x, y, MONSTERS[k].radius)) { x = f.x; y = f.y + 20; }
        this.spawnMonster(k, x, y, false, false, false);
      });
    });
    this.spawnVaultGuards();
    this.spawnNatives();
    this.wellFlowT = 0;
    this.state.features.forEach((f, fid) => { if (f.kind === "well" && f.v >= 1) this.wellT.set(fid, 0); });
    this.broadcast("fx", { t: "go" });
  }

  // ── Portes scellées des leviers et coffres à clé (08/12) ─────
  /** Ferme chaque arène de levier par une porte scellée (si cela ne coupe aucune autre salle), et pose autant de coffres à clé. */
  setupKeys(d: Dungeon) {
    const s = this.state, g = this.grid!, W = g.w;
    this.leverDoors.clear(); this.vaultPlan = []; this.vaults.clear(); this.hintAt.clear();
    s.rg.keys = 0;
    if (this.testCalm) return;
    const ec = roomCenter(d.rooms[d.entrance]);
    const openT = () => g.tiles.map((t) => (t === GATE ? FLOOR : t));
    const fromE = bfs(new Grid(W, g.h, openT()), [ec]);
    const levers: { fid: string; f: Feature; ri: number }[] = [];
    s.features.forEach((f, fid) => {
      if (f.kind !== "lever") return;
      const ri = d.rooms.findIndex((r) => r.x === f.rx && r.y === f.ry && r.w === f.rw && r.h === f.rh);
      if (ri >= 0) levers.push({ fid, f, ri });
    });
    const leverRoom = new Set(levers.map((l) => l.ri));
    // une salle compte comme accessible si une de ses cases l'est (son centre peut être un pilier ou un gouffre)
    const roomOk = (reach: Int32Array | number[], o: { x: number; y: number; w: number; h: number }) => {
      for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (reach[y * W + x] >= 0) return true;
      return false;
    };
    const base0 = bfs(new Grid(W, g.h, openT()), [ec]);
    const mustReach = d.rooms.map((o, i) => !leverRoom.has(i) && roomOk(base0, o));
    for (const L of levers) {
      const r = d.rooms[L.ri], ring: number[] = [];
      for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++)
        if (!tileInRect(x, y, r) && g.isFloor(x, y)) ring.push(y * W + x);
      // jamais au prix d'une autre salle coupée de l'entrée (grilles du cœur supposées levées)
      const cuts = (cells: number[]) => {
        const test = new Grid(W, g.h, openT());
        for (const i of cells) test.tiles[i] = WALL;
        for (const ds of this.leverDoors.values()) for (const x of ds) test.tiles[x.i] = WALL;
        const reach = bfs(test, [ec]);
        return !d.rooms.every((o, i) => !mustReach[i] || roomOk(reach, o));
      };
      if (!ring.length || cuts(ring)) {
        // salle de passage : on ne ferme pas la salle, on met le levier lui-même en cage (grilles tout autour)
        const lx = Math.floor(L.f.x / TILE), ly = Math.floor(L.f.y / TILE);
        ring.length = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
          if ((dx || dy) && g.tileAt(lx + dx, ly + dy) === FLOOR) ring.push((ly + dy) * W + lx + dx);
        if (!ring.length || cuts(ring)) continue;
      }
      this.leverDoors.set(L.fid, ring.map((i) => ({ i, t: g.tiles[i] })));
      let main = ring[0];
      for (const i of ring) if (fromE[i] >= 0 && (fromE[main] < 0 || fromE[i] < fromE[main])) main = i;
      for (const i of ring) g.tiles[i] = GATE;
      const shut = new Set(ring);
      for (const [pid, pk] of [...s.pickups.entries()]) if (shut.has(Math.floor(pk.y / TILE) * W + Math.floor(pk.x / TILE))) { s.pickups.delete(pid); this.chestItems.delete(pid); }
      L.f.lock = 1; L.f.kx = (main % W + 0.5) * TILE; L.f.ky = (Math.floor(main / W) + 0.5) * TILE;
    }
    s.tiles = g.toString();
    // coffres à clé : un par porte, dans des salles ordinaires de l'anneau des carrefours, bien réparties
    const reach = bfs(g, [ec]);
    const special = new Set(d.special.map((sp) => sp.room));
    const all = d.rooms.map((r, i) => ({ r, i, c: roomCenter(r) })).filter(({ r, i }) =>
      i !== d.entrance && i !== d.heartRoom && !special.has(i) && roomOk(reach, r));
    let cands = all.filter(({ r, c }) => r.w >= 5 && r.h >= 5 && Math.hypot(c.tx - ec.tx, c.ty - ec.ty) > 10);
    if (cands.length < this.leverDoors.size) cands = all;   // petite carte : on prend aussi les petites salles
    // parcours du 09/12 : une clé au bout de chaque aile, dans la salle prévue par le plan
    if (d.keyRooms?.length) { const kr = all.filter(({ i }) => d.keyRooms.includes(i)); if (kr.length >= this.leverDoors.size) cands = kr; }
    const ringOf = (c: { tx: number; ty: number }) => this.rings[c.ty * W + c.tx] ?? 1;
    const picked: { tx: number; ty: number }[] = [ec, ...levers.map((l) => roomCenter(d.rooms[l.ri]))];
    while (this.vaultPlan.length < this.leverDoors.size && cands.length) {
      let best = -1, bs = -Infinity;
      cands.forEach((o, j) => {
        const dmin = Math.min(...picked.map((q) => Math.hypot(o.c.tx - q.tx, o.c.ty - q.ty)));
        const sc = dmin + (ringOf(o.c) === 1 ? 30 : 0) + Math.min(o.r.w * o.r.h, 120) * 0.05;
        if (sc > bs) { bs = sc; best = j; }
      });
      if (best < 0) break;
      const o = cands.splice(best, 1)[0];
      picked.push(o.c);
      let tx = o.c.tx, ty = o.c.ty;
      if (g.tileAt(tx, ty) !== FLOOR || reach[ty * W + tx] < 0) {
        let found = false;
        for (let y = o.r.y; y < o.r.y + o.r.h; y++) for (let x = o.r.x; x < o.r.x + o.r.w; x++)
          if (g.tileAt(x, y) === FLOOR && reach[y * W + x] >= 0 && (!found || Math.hypot(x - o.c.tx, y - o.c.ty) < Math.hypot(tx - o.c.tx, ty - o.c.ty))) { tx = x; ty = y; found = true; }
        if (!found) continue;
      }
      // la salle de la clé ne garde aucun coffre : on ne confond plus la clé avec le butin (09/12)
      for (const [pid, pk] of [...s.pickups.entries()])
        if ((pk.kind === "chest" || pk.kind === "chest_gold") && tileInRect(Math.floor(pk.x / TILE), Math.floor(pk.y / TILE), o.r, 1)) { s.pickups.delete(pid); this.chestItems.delete(pid); }
      const id = this.newId("c");
      const pk = new Pickup();
      pk.kind = "key"; pk.x = (tx + 0.5) * TILE; pk.y = (ty + 0.5) * TILE; pk.data = `${o.r.x},${o.r.y},${o.r.w},${o.r.h}`;
      s.pickups.set(id, pk);
      this.vaultPlan.push({ pid: id, x: pk.x, y: pk.y, room: o.i });
    }
    // trop peu de coffres (petite carte) : les portes sans clé restent ouvertes
    while (this.leverDoors.size > this.vaultPlan.length) {
      const fid = [...this.leverDoors.keys()].pop()!;
      this.unseal(fid, false);
    }
  }

  /** Ouvre la porte scellée d'un levier. */
  unseal(fid: string, fx = true) {
    const s = this.state, g = this.grid!, f = s.features.get(fid), doors = this.leverDoors.get(fid);
    this.leverDoors.delete(fid);
    if (f) f.lock = 0;
    if (!doors) return;
    for (const x of doors) if (g.tiles[x.i] === GATE) g.tiles[x.i] = x.t;
    s.tiles = g.toString();
    this.flowTimer = 0;
    if (fx && f) this.broadcast("fx", { t: "unlock", x: f.kx, y: f.ky });
  }

  /** Les gardiens des clés : des champions natifs (pas au Maître) ; leur escorte garde les leviers. */
  spawnVaultGuards() {
    const s = this.state, nh = Math.max(1, this.countRole("hero"));
    this.vaultPlan.forEach((v, n) => {
      if (!s.pickups.has(v.pid)) return;
      const ids = new Set<string>();
      const nG = KEYS.guards[Math.min(KEYS.guards.length - 1, nh - 1)];
      const kinds: MonsterKind[] = [];
      for (let k = 0; k < nG; k++) kinds.push(CHAMP_IDS[(n + k) % CHAMP_IDS.length]);
      kinds.forEach((k, i) => {
        const a = (i / kinds.length) * Math.PI * 2 + n, rad = isChamp(k) ? 46 : 70;
        let x = v.x + Math.cos(a) * rad, y = v.y + Math.sin(a) * rad;
        if (this.grid!.circleHitsWall(x, y, MONSTERS[k].radius) || !this.grid!.isFloorAt(x, y)) { x = v.x + Math.cos(a) * 20; y = v.y + Math.sin(a) * 20; }
        const id = this.spawnMonster(k, x, y, false, true, false);
        const sc = this.ms.get(id)!;
        sc.native = true;
        if (isChamp(k)) {
          const mo = s.monsters.get(id)!;
          mo.hp = mo.maxHp = Math.round(MONSTERS[k].hp * KEYS.champHp * (1 + CHAMP.hpPerExtraHero * (nh - 1)) * this.threatHpOf(k));
          sc.champ = true; sc.spT = 2; sc.raiseT = 4; sc.hits = new Set();
        }
        ids.add(id);
      });
      this.vaults.set(v.pid, ids);
    });
    // Gardes des leviers (09/12) : l'escorte des clés monte la garde autour de chaque levier, derrière sa porte
    s.features.forEach((f, fid) => {
      if (f.kind !== "lever" || !this.leverDoors.has(fid)) return;
      KEYS.leverGuard.forEach((k, i) => {
        const a = (i / KEYS.leverGuard.length) * Math.PI * 2 + 0.6;
        let x = f.x + Math.cos(a) * 2.2 * TILE, y = f.y + Math.sin(a) * 1.6 * TILE;
        if (this.grid!.circleHitsWall(x, y, MONSTERS[k].radius) || !this.grid!.isFloorAt(x, y)) { x = f.x + Math.cos(a) * 40; y = f.y + Math.sin(a) * 40; }
        const id = this.spawnMonster(k, x, y, false, true, false);
        const sc = this.ms.get(id);
        if (sc) sc.native = true;
      });
    });
  }

  // ── Habitants du donjon (08/12) : les héros progressent même face à un Maître lent ──
  nativeRooms(minDist: number) {
    const d = this.dungeon!, s = this.state, g = this.grid!;
    const special = new Set(d.special.map((sp) => sp.room)), vaultRooms = new Set(this.vaultPlan.map((v) => v.room));
    return d.rooms.map((r, i) => ({ r, i, c: roomCenter(r) })).filter(({ r, i, c }) => {
      if (i === d.entrance || i === d.heartRoom || special.has(i) || vaultRooms.has(i) || r.w < 4 || r.h < 4) return false;
      if (!g.isFloor(c.tx, c.ty)) return false;
      const x = (c.tx + 0.5) * TILE, y = (c.ty + 0.5) * TILE;
      let ok = true;
      s.players.forEach((p) => { if ((p.role === "hero" || p.role === "ally") && Math.hypot(p.x - x, p.y - y) < minDist) ok = false; });
      if (Math.hypot(x - s.entranceX, y - s.entranceY) < 12 * TILE) ok = false;
      return ok;
    });
  }

  spawnPack(c: { tx: number; ty: number }) {
    const g = this.grid!;
    NATIVE.pack.forEach((k, i) => {
      const a = (i / NATIVE.pack.length) * Math.PI * 2 + Math.random();
      let x = (c.tx + 0.5) * TILE + Math.cos(a) * 30, y = (c.ty + 0.5) * TILE + Math.sin(a) * 30;
      if (g.circleHitsWall(x, y, MONSTERS[k].radius) || !g.isFloorAt(x, y)) { x = (c.tx + 0.5) * TILE; y = (c.ty + 0.5) * TILE; }
      const id = this.spawnMonster(k, x, y, false, true, false);
      this.ms.get(id)!.native = true;
      this.natives.add(id);
    });
  }

  spawnNatives() {
    this.natives.clear();
    if (this.testCalm) { this.nativeTarget = 0; return; }
    const nh = Math.max(1, this.countRole("hero"));
    const packs = NATIVE.packs[Math.min(NATIVE.packs.length - 1, nh - 1)];
    this.nativeTarget = packs * NATIVE.pack.length;
    this.nativeT = NATIVE.refill;
    const rooms = this.nativeRooms(NATIVE.hide);
    for (let k = 0; k < packs && rooms.length; k++) this.spawnPack(rooms.splice(Math.floor(Math.random() * rooms.length), 1)[0].c);
  }

  updateNatives(dt: number) {
    if (this.gatesOpen || this.testCalm) return;
    this.nativeT -= dt;
    if (this.nativeT > 0) return;
    this.nativeT = NATIVE.refill;
    for (const id of [...this.natives]) if (!this.state.monsters.has(id)) this.natives.delete(id);
    if (this.natives.size > this.nativeTarget - NATIVE.pack.length) return;
    if (this.state.monsters.size >= GAME.maxMonsters - 6) return;
    const rooms = this.nativeRooms(NATIVE.hide);
    if (rooms.length) this.spawnPack(rooms[Math.floor(Math.random() * rooms.length)].c);
  }

  /** Message à un seul héros, pas plus d'une fois toutes les quelques secondes. */
  hint(hid: string, k: string, m: string) {
    const key = `${hid}:${k}`, t = this.hintAt.get(key) ?? -99;
    if (this.elapsed - t < 5) return;
    this.hintAt.set(key, this.elapsed);
    this.clients.find((c) => c.sessionId === hid)?.send("err", { m });
  }

  endGame(winner: "heroes" | "dm", why: "heart" | "time" | "invasion" = winner === "heroes" ? "heart" : "time") {
    if (this.state.phase !== "run") return;
    this.state.endWhy = why;
    this.dmStreak = winner === "dm" ? this.dmStreak + 1 : 0;
    this.state.phase = "end";
    this.state.winner = winner;
    this.state.timer = GAME.endTime;
    this.state.possessed = false; this.state.possessId = "";
    // Renommée du Maître : son client l'ajoute à son profil
    const s = this.state;
    s.players.forEach((p, id) => {
      if (p.role !== "dm") return;
      s.dmRenown = renownFor(s.dmLevel, s.dmKos, winner === "dm");
      this.clients.find((c) => c.sessionId === id)?.send("renown", { v: s.dmRenown, lvl: s.dmLevel, kos: s.dmKos, won: winner === "dm" });
    });
    this.broadcast("fx", { t: "end", w: winner });
    this.journal.curve.push(Math.max(0, Math.round((100 * s.heart.hp) / Math.max(1, s.heart.maxHp))));
    this.tell(winner === "heroes" ? "Le cœur du donjon vole en éclats." : why === "invasion" ? "Les pillards du Maître envahissent le monde extérieur." : "Le temps est écoulé : le cœur bat encore.", "end");
    const st = this.endStats();
    this.broadcast("stats", st);
    this.creditAccounts(st, winner);
    this.writeJournal(st);
  }

  /**
   * Comptes (roadmap 1.2) : le serveur calcule lui-même ce que la partie rapporte et le crédite.
   * Chaque joueur connecté reçoit son profil d'avant et d'après pour l'écran de fin.
   */
  creditAccounts(st: ReturnType<DungeonRoom["endStats"]>, winner: "heroes" | "dm") {
    const s = this.state, day = dayOf();
    s.players.forEach((p, sid) => {
      if (p.bot) return;
      let r: GameResult | null = null;
      if (p.role === "dm" && st.dm) {
        const d = st.dm;
        r = { role: "dm", won: winner === "dm", renown: s.dmRenown,
          stats: { lvl: d.lvl, kos: d.kos, traps: d.traps, born: d.born, frozen: d.frozen ?? 0, thrown: d.thrown ?? 0, champs: d.champs ?? 0, lairs: d.lairs } };
      } else if (p.role === "hero") {
        const h = st.heroes.find((x: any) => x.id === sid);
        if (h) r = { role: "hero", won: winner === "heroes", renown: heroRenownFor(h, winner === "heroes"), cls: p.cls,
          stats: { kills: h.kills, levers: h.levers, chests: h.chests, heart: h.heart, downs: h.downs, lairs: h.lairs, champs: h.champs ?? 0 } };
      }
      if (!r) return;
      const client = this.clients.find((c) => c.sessionId === sid);
      const uid = this.acct.get(sid);
      // compte : le serveur applique lui-même ; invité : son navigateur applique le même calcul (shared/profile.ts)
      const out = uid ? accounts.credit(uid, r, day) : null;
      if (out) client?.send("profile", { ...out, result: r });
      else client?.send("result", { result: r, day });
    });
  }

  /** Journal des vraies parties : une ligne JSON par partie (dossier CoeurDuDonjon de l'utilisateur, ou CDD_LOG). */
  writeJournal(st: ReturnType<DungeonRoom["endStats"]>) {
    if (process.env.CDD_TEST === "1" && !process.env.CDD_LOG) return;
    try {
      const file = process.env.CDD_LOG || path.join(os.homedir(), "CoeurDuDonjon", "parties.jsonl");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const s = this.state;
      let bots = 0; s.players.forEach((p) => { if (p.bot) bots++; });
      const line = {
        date: new Date().toISOString(), minutes: Math.round(s.runTime / 60), biome: s.biome, heroes: st.heroes.length, bots,
        winner: st.winner, why: st.why, time: st.time, heart: st.heart, curve: this.journal.curve, levers: this.journal.levers,
        downs: this.journal.downs, dmLevel: s.dmLevel, lairs: this.stats.dm.lairs, streak: this.dmStreak,
        // mesures de la relecture : morts par source, état à 5 min, objets équipés par minute, marche après une mort,
        // touches du Maître utilisées, décisions du Maître pendant l'assaut
        deathsBy: this.journal.deathsBy, at5: this.journal.at5, equipsPerMin: Math.round((10 * this.journal.equips) / Math.max(1, this.elapsed / 60)) / 10,
        walkBack: this.journal.walkBack, dmUsed: [...this.journal.dmUsed].sort(), dmAssault: this.journal.dmAssault,
        // confort (10/12) : lieux des K.O., temps de recherche de chaque levier, mana pleine inutilisée
        downsAt: this.journal.downsAt, leverGaps: this.journal.levers.map((t, i, a) => t - (i ? a[i - 1] : 0)),
        hunts: this.journal.hunts, manaFull: Math.round(this.journal.manaFull), manaFullPct: Math.round((100 * this.journal.manaFull) / Math.max(1, this.elapsed)),
        heroLevels: st.heroes.map((h: any) => h.lvl), gear: [...s.players.values()].filter((p) => p.role === "hero").map((p) => [...p.gear].map((g) => decodeGear(g)?.r ?? -1)),
      };
      fs.appendFileSync(file, JSON.stringify(line) + "\n");
    } catch { /* journal facultatif */ }
  }

  /** Fiche de statistiques de fin de partie, calculée pour tous (héros et Maître). */
  endStats() {
    const s = this.state, st = this.stats;
    const heroes: any[] = [];
    s.players.forEach((p, id) => {
      if (p.role !== "hero") return;
      const h = heroStat(st, id);
      heroes.push({ id, name: p.name, cls: p.cls, lvl: p.level, bot: p.bot, kills: p.kills, ...h, dmg: Math.round(h.dmg), heart: Math.round(h.heart), heal: Math.round(h.heal) });
    });
    let dm: any = null;
    s.players.forEach((p) => {
      if (p.role !== "dm") return;
      dm = { name: p.name, lvl: s.dmLevel, kos: s.dmKos, dmg: Math.round(st.dm.dmg), born: st.dm.born, lairs: st.dm.lairs, traps: st.dm.traps,
        gold: Math.round(st.dm.gold), mana: Math.round(st.dm.mana), lost: st.dm.lost, escaped: s.invasion, escapedMax: s.invasionMax,
        champs: st.dm.champs, frozen: st.dm.frozen, thrown: st.dm.thrown, crateHits: st.dm.crateHits };
    });
    let levers = 0, leversOf = 0;
    s.features.forEach((f) => { if (f.kind === "lever") { leversOf++; if (f.v >= 2) levers++; } });
    return {
      time: Math.round(this.elapsed), biome: s.biome, winner: s.winner, why: s.endWhy,
      heart: s.heart.maxHp ? Math.max(0, Math.round((100 * s.heart.hp) / s.heart.maxHp)) : 0,
      levers, leversOf, heroes, dm, curve: this.journal.curve, story: this.story.slice(-8), doctrine: s.doctrine,
    };
  }

  toLobby() {
    const s = this.state;
    s.phase = "lobby";
    s.winner = "";
    s.tiles = "";
    s.players.forEach((p) => { p.ready = false; });
    s.rg.go = 0;
    // le grimoire revient à 3 emplacements (le 4e acheté au marchand ne dure qu'une partie)
    if (s.rg.build.length > GRIMOIRE.slots) { const b = [...s.rg.build].slice(0, GRIMOIRE.slots); s.rg.build.clear(); s.rg.build.push(...b); }
    s.timer = 0;
    s.features.clear();
    this.clearEntities();
    this.unlock();
  }

  clearEntities() {
    const s = this.state;
    s.monsters.clear(); s.traps.clear(); s.projectiles.clear(); s.pickups.clear(); s.zones.clear(); s.props.clear();
    this.propHold.clear(); this.flights.clear(); this.blasts = []; this.frostImm.clear();
    this.ms.clear(); this.ts.clear(); this.ps.clear(); this.chestItems.clear();
    this.mimics.clear(); this.mimicLoot.clear(); this.sendMimics();
    for (const id of this.as.keys()) s.players.delete(id);
    this.as.clear();
  }

  /** Pose un coffre. item = null : l'objet est tiré à l'ouverture (il suit l'avancée de la partie). */
  addChest(x: number, y: number, item: Gear | "potion" | null, gold: boolean) {
    const id = this.newId("c");
    const pk = new Pickup();
    pk.kind = gold ? "chest_gold" : "chest"; pk.x = x; pk.y = y;
    this.state.pickups.set(id, pk);
    if (item) this.chestItems.set(id, item);
    return id;
  }

  /** Niveau d'objet (1–10) : suit le niveau moyen des héros et l'avancée de la partie. */
  itemLevel() {
    let n = 0, lv = 0;
    this.state.players.forEach((p) => { if (p.role === "hero") { n++; lv += p.level; } });
    const prog = this.state.runTime > 0 ? this.elapsed / this.state.runTime : 0;
    return Math.max(1, Math.min(10, Math.max(n ? lv / n : 1, 1 + 9 * prog)));
  }

  /** Lâche un objet au sol : les héros voient sa carte flottante et l'équipent en maintenant F. */
  /** Tirage d'un objet, avec les légendaires débloqués par la Renommée des héros présents. */
  /** cls absent : arme pour la classe d'un héros présent tiré au hasard (butin des champions, brutes, épreuves). */
  gear(r: number, il: number, slot?: Gear["s"], cls?: string) {
    if (!cls) {
      const hs: string[] = [];
      this.state.players.forEach((p) => { if (p.role === "hero") hs.push(p.cls); });
      cls = hs.length ? hs[Math.floor(Math.random() * hs.length)] : undefined;
    }
    return rollGear(r, il, slot, this.legN, cls);
  }


  dropGear(x: number, y: number, g: Gear) {
    const pk = new Pickup();
    pk.kind = "item"; pk.x = x; pk.y = y; pk.data = encodeGear(g);
    const id = this.newId("i");
    this.state.pickups.set(id, pk);
    this.broadcast("fx", { t: "drop", x, y, r: g.r });
    if (g.r >= LEG) this.tell(`Un objet légendaire est apparu : ${gearName(g)} !`, "legend");
    return id;
  }

  /** Équipe un objet : retire les apports de l'ancien, applique le nouveau, et pose l'ancien au sol. */
  equipGear(id: string, h: Player, g: Gear, x: number, y: number) {
    const i = slotIndex(g.s);
    if (h.role === "hero" && this.state.phase === "run") this.journal.equips++;
    while (h.gear.length < GEAR_SLOTS.length) h.gear.push("");
    const old = decodeGear(h.gear[i]);
    h.gear[i] = "";
    if (old) this.gearStats(h, old, -1);
    h.gear[i] = encodeGear(g);
    this.gearStats(h, g, 1);
    if (old) this.dropGear(x + 14, y + 6, old);
    this.broadcast("fx", { t: "equip", id, r: g.r, n: gearName(g), o: old ? gearName(old) : "", s: g.s, k: g.leg ?? "", ic: gearIcon(g) });
  }

  gearStats(h: Player, g: Gear, sign: 1 | -1) {
    const hp = affixOf(g, "hp") * sign;
    h.dmgBonus += affixOf(g, "dmg") * sign;
    h.hpBonus += hp;
    h.maxHp = heroMaxHp(h.cls, h.level, h.hpBonus);
    h.hp = Math.max(1, Math.min(h.maxHp, h.hp + Math.max(0, hp)));
    h.speed += affixOf(g, "spd") * sign;
    // affixes en pourcentage : recalculés sur les 3 emplacements, plafonnés
    const all = [...h.gear].map((e) => decodeGear(e));
    const sum = (k: "leech" | "cdr" | "armor") => Math.min(AFFIX_CAP[k] ?? 99, all.reduce((a, e) => a + affixOf(e, k), 0));
    h.gLeech = sum("leech"); h.gCdr = sum("cdr"); h.gArmor = sum("armor");
    // effets légendaires : l'arme garde le moteur des anciennes armes rares, le talisman celui des reliques
    if (g.leg && g.s === "weapon") h.weapon = sign > 0 ? g.leg : "";
    // tête, torse, mains : l'effet légendaire s'ajoute aux reliques (le phénix déjà consommé ne revient pas)
    if (g.leg && g.s !== "weapon") {
      const i = h.relics.indexOf(g.leg);
      if (sign < 0 && i >= 0) h.relics.splice(i, 1);
      if (sign > 0 && i < 0 && !g.u) h.relics.push(g.leg);
    }
  }

  /** Message « equip » : le héros a maintenu F au-dessus d'un objet. */
  onEquip(c: Client, m: any) {
    const h = this.state.players.get(c.sessionId);
    const pid = typeof m?.id === "string" ? m.id : "";
    const pk = this.state.pickups.get(pid);
    if (!h || h.role !== "hero" || !h.alive || !pk || pk.kind !== "item" || this.state.phase !== "run") return;
    if (Math.hypot(h.x - pk.x, h.y - pk.y) > 40) return;
    const g = decodeGear(pk.data);
    if (g && !canEquip(g, h.cls)) { this.hint(c.sessionId, "cls", `Arme réservée : ${CLASS_LABEL[gearClass(g)!]}.`); return; }
    this.state.pickups.delete(pid);
    if (g) this.equipGear(c.sessionId, h, g, pk.x, pk.y);
  }

  newId(prefix: string) { return prefix + (this.uid++).toString(36); }

  // ── Entrées ──────────────────────────────────────────────────
  onInput(c: Client, m: any) {
    const h = this.hs.get(c.sessionId);
    if (!h || !m || !isNum(m.s) || !isNum(m.mx) || !isNum(m.my) || !isNum(m.r)) return;
    h.queue.push({
      s: m.s >>> 0,
      mx: clamp(m.mx, -1, 1), my: clamp(m.my, -1, 1),
      d: m.d ? 1 : 0, a: m.a ? 1 : 0, k: m.k ? 1 : 0, q: m.q ? 1 : 0, b: m.b ? 1 : 0, r: m.r,
      c: isNum(m.c) ? clamp(m.c, 0, 1) : 0, j: m.j ? 1 : 0, cr: m.cr ? 1 : 0,
    });
    if (h.queue.length > 30) h.queue.splice(0, h.queue.length - 30);
  }

  onDmAction(c: Client, m: any) {
    const s = this.state;
    const p = s.players.get(c.sessionId);
    if (!p || p.role !== "dm" || !this.grid || !this.dungeon) return;
    if (m?.a === "order") return this.bossOrder(m.k, m.x, m.y, (e: string) => c.send("err", { m: e }));
    if (typeof m?.a === "string") { this.journal.dmUsed.add(m.k ? `${m.a}:${m.k}` : m.a); if (s.assault) this.journal.dmAssault++; }
    if (s.phase !== "prep" && s.phase !== "run") return;
    if (!m || !isNum(m.x) || !isNum(m.y)) return;
    const err = (msg: string) => c.send("err", { m: msg });
    if (m.a === "spell") return this.castSpell(m.k, m.x, m.y, err);
    if (m.a === "slap") return this.slap(m.id, err);
    if (m.a === "hand") return this.summonHand(c, m.x, m.y, err);
    if (m.a === "night") return this.castNight(m.x, m.y, err);
    if (m.a === "hlower") return this.lowerHerse(m.id, err);
    if (m.a === "sluice") return this.openSluice(m.id, err);
    if (m.a === "well") return this.claimWell(m.id, err);
    if (m.a === "lift" || m.a === "drop" || m.a === "throw") return this.handProp(m.a, m.id, m.x, m.y, err);
    if (m.a === "wave" && s.phase !== "run") return err("Les pillards attendent l'ouverture des portes.");
    const assault = this.gatesOpen && s.phase === "run";
    // Mimique : on vise un coffre, et c'est sa position qui compte pour toutes les vérifications
    if (m.a === "mimic") {
      const pk = typeof m.id === "string" ? s.pickups.get(m.id) : undefined;
      if (!pk || pk.kind === "potion" || pk.kind === "key") return err(pk?.kind === "key" ? "Pas la clé : elle est déjà gardée." : "Vise un coffre fermé.");
      m = { a: "mimic", id: m.id, x: pk.x, y: pk.y };
    }

    const tx = Math.floor(m.x / TILE), ty = Math.floor(m.y / TILE);
    if (!this.grid.isFloor(tx, ty)) return err("Il faut viser le sol du donjon.");
    if (tileInRect(tx, ty, this.dungeon.rooms[this.dungeon.entrance], 1)) return err("Interdit dans la salle d'entrée.");
    if (Math.hypot(m.x - s.heart.x, m.y - s.heart.y) < GAME.heartRadius + 24) return err("Trop près du cœur.");

    const isPrep = s.phase === "prep";
    if (!isPrep) {
      let tooClose = false;
      s.players.forEach((h) => {
        const minDist = m.a === "trap" || m.a === "move" || m.a === "mimic" ? GAME.trapMinDist
          : assault && (m.a === "lair" || m.a === "wave") ? ASSAULT.placeDist
          : spawnMinDistNow(s.dark, h.relics.includes("lantern")) * DM_T.spawnDist(s.dmTalents);
        if ((h.role === "hero" || h.role === "ally") && h.alive && Math.hypot(h.x - m.x, h.y - m.y) < minDist) tooClose = true;
      });
      if (tooClose) return err("Trop près des héros : ils te verraient !");
    }

    if (m.a === "lair") return this.placeLair(m.k, m.x, m.y, tx, ty, isPrep, err);
    if (m.a === "annex") return this.placeAnnex(m.k, tx, ty, isPrep, err);
    if (m.a === "herse") return this.placeHerse(tx, ty, err);
    if (m.a === "champ") return this.placeChamp(m.k, tx, ty, isPrep, err);
    if (m.a === "spawn") {
      // Pose à l'unité : remplacée par les repaires, gardée pour les tests automatiques
      if (process.env.CDD_TEST !== "1") return err("Pose plutôt un repaire.");
      const kind = m.k as MonsterKind;
      const def = MONSTERS[kind];
      if (!def || !DM_MONSTERS.includes(kind)) return;
      if (s.monsters.size >= GAME.maxMonsters) return err("Trop de monstres en jeu.");
      if (!this.pay(this.dmCost(isPrep ? def.prepCost : def.cost), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
      let x = m.x, y = m.y;
      if (this.grid.circleHitsWall(x, y, def.radius)) { x = (tx + 0.5) * TILE; y = (ty + 0.5) * TILE; }
      const mid = this.spawnMonster(kind, x, y, !isPrep);
      this.stats.dm.born++;
      // Talent « Élites » : monstre plus coriace et plus dangereux
      if (Math.random() < DM_T.elite(s.dmTalents)) {
        const mo = s.monsters.get(mid)!;
        mo.elite = true; mo.hp = mo.maxHp = Math.round(mo.maxHp * ELITE.hp);
        this.broadcast("fx", { t: "elite", x, y });
      }
      this.handFx(x, y, "place");
    } else if (m.a === "trap") {
      const kind = m.k as keyof typeof TRAPS;
      const def = TRAPS[kind];
      if (!def || !Object.hasOwn(TRAPS, kind)) return;
      if (this.grid.tileAt(tx, ty) !== FLOOR) return err("Pas de piège dans l'eau ni dans la lave.");
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
      let occupied = false;
      s.traps.forEach((t) => { if (t.x === x && t.y === y) occupied = true; });
      if (occupied) return err("Il y a déjà un piège ici.");
      if (!this.pay(Math.round(this.dmCost(isPrep ? def.prepCost : def.cost) * (s.doctrine === "warlord" ? 1.3 : 1)), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
      const id = this.newId("t");
      const t = new Trap();
      t.kind = kind; t.x = x; t.y = y; t.st = TST.IDLE;
      if (kind === "flames") t.dir = flameDir(this.grid, tx, ty);
      s.traps.set(id, t);
      this.stats.dm.traps++;
      // les murs de flammes démarrent décalés pour ne pas tous cracher en même temps
      this.ts.set(id, { t: kind === "flames" ? Math.random() * def.cooldown : 0, hit: new Set(), tick: 0 });
      this.broadcast("fx", { t: "trap", x, y });
      this.handFx(x, y, "place");
    } else if (m.a === "wave") {
      // Invasion : une meute de pillards sort d'un terrier et court vers la porte du donjon
      if (s.cdWave > 0) return err(`Prochaine meute dans ${Math.ceil(s.cdWave)} s.`);
      if (assault) {
        // Assaut final : plus d'invasion, la meute devient une horde qui charge les héros
        const n = packSize(this.countRole("hero"));
        if (s.monsters.size + n > GAME.maxMonsters) return err("Trop de monstres en jeu.");
        if (!this.pay(this.dmCost(INVASION.costPer * n), false)) return err("Pas assez de mana.");
        s.cdWave = invasionCd(s.runTime);
        const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
        for (let i = 0; i < n; i++) this.burrows.push({ x, y, t: i * INVASION.stagger, rush: true });
        this.broadcast("fx", { t: "wave", x, y, n, r: 1 });
        this.handFx(x, y, "cast");
        return;
      }
      const d = this.exitFlow[ty * this.grid.w + tx];
      if (d < 0) return err("Aucun chemin d'ici vers la sortie.");
      if (d < INVASION.minPath) return err("Trop près de la sortie : lâche-les plus loin.");
      const n = packSize(this.countRole("hero"));
      if (s.monsters.size + n > GAME.maxMonsters) return err("Trop de monstres en jeu.");
      if (!this.pay(this.dmCost(INVASION.costPer * n), false)) return err("Pas assez de mana.");
      s.cdWave = invasionCd(s.runTime);
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
      for (let i = 0; i < n; i++) this.burrows.push({ x, y, t: i * INVASION.stagger });
      this.broadcast("fx", { t: "wave", x, y, n });
      this.handFx(x, y, "cast");
    } else if (m.a === "mimic") {
      if (this.mimics.has(m.id)) return err("Ce coffre a déjà des dents.");
      if (this.mimics.size >= MIMIC.max) return err(`Pas plus de ${MIMIC.max} mimiques à la fois.`);
      if (!this.pay(this.dmCost(isPrep ? MIMIC.prepCost : MIMIC.cost), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
      this.mimics.set(m.id, MIMIC.twitchMin + Math.random() * (MIMIC.twitchMax - MIMIC.twitchMin));
      this.sendMimics();
      this.handFx(m.x, m.y, "place");
    } else if (m.a === "move") {
      // La main du Maître saisit un piège au repos et le repose ailleurs (gratuit)
      const old = typeof m.id === "string" ? s.traps.get(m.id) : undefined;
      if (!old) return err("Ce piège n'existe plus.");
      if (old.st === TST.ACTIVE || old.st === TST.ARMING) return err("Ce piège est en train de se déclencher.");
      if (!isPrep) {
        let seen = false;
        s.players.forEach((h) => { if (h.role === "hero" && h.alive && Math.hypot(h.x - old.x, h.y - old.y) < GAME.trapMinDist) seen = true; });
        if (seen) return err("Un héros est trop près de ce piège.");
      }
      const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
      let occupied = false;
      s.traps.forEach((t) => { if (t !== old && t.x === x && t.y === y) occupied = true; });
      if (occupied) return err("Il y a déjà un piège ici.");
      if (this.grid.tileAt(tx, ty) !== FLOOR) return err("Pas de piège dans l'eau ni dans la lave.");
      if (!isPrep && !this.pay(HAND.moveCost, false)) return err("Pas assez de mana.");
      const kind = old.kind as keyof typeof TRAPS;
      const ox = old.x, oy = old.y;
      s.traps.delete(m.id); this.ts.delete(m.id);
      const id = this.newId("t");
      const t = new Trap();
      t.kind = kind; t.x = x; t.y = y; t.st = TST.IDLE;
      if (kind === "flames") t.dir = flameDir(this.grid, tx, ty);
      s.traps.set(id, t);
      this.ts.set(id, { t: kind === "flames" ? Math.random() * TRAPS.flames.cooldown : 0, hit: new Set(), tick: 0 });
      this.broadcast("fx", { t: "trapMove", x, y, ox, oy });
      this.handFx(x, y, "grab", ox, oy);
    }
  }

  /** Repaire : un nid immobile qui produit des monstres d'une espèce, de plus en plus vite avec le niveau du Maître. */
  placeLair(k: unknown, x: number, y: number, tx: number, ty: number, isPrep: boolean, err: (m: string) => void) {
    const s = this.state;
    if (!isLairKind(k)) return;
    const tier = lairTier(s.dmLevel);
    let n = 0, near = false;
    s.monsters.forEach((m) => { if (m.kind === "lair") { n++; if (Math.hypot(m.x - x, m.y - y) < LAIR.minGap) near = true; } });
    if (n >= LAIR.max[tier]) return err(`Pas plus de ${LAIR.max[tier]} repaires au rang ${LAIR_ROMAN[tier]}${tier < 3 ? " (monte de niveau pour en avoir plus)" : ""}.`);
    if (near) return err("Trop près d'un autre repaire.");
    if (this.grid!.tileAt(tx, ty) !== FLOOR) return err("Un repaire se creuse dans la roche sèche.");
    if (nearChasm(this.grid!, tx, ty)) return err("Trop près du gouffre : le repaire boucherait le passage.");
    if (s.monsters.size >= GAME.maxMonsters) return err("Trop de monstres en jeu.");
    const def = LAIR_KINDS[k];
    if (!this.pay(this.dmCost(isPrep ? def.prepCost : def.cost), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
    const cx = (tx + 0.5) * TILE, cy = (ty + 0.5) * TILE;
    const id = this.spawnMonster("lair", cx, cy, false);
    this.stats.dm.lairs++;
    const mo = s.monsters.get(id)!;
    mo.sub = k;
    mo.hp = mo.maxHp = this.lairHp(tier);
    const sc = this.ms.get(id)!;
    sc.brood = isPrep ? LAIR.startDelay : LAIR.startDelay + 1;   // premier rejeton peu après l'ouverture
    this.handFx(cx, cy, "place");
  }

  lairHp(tier: number) {
    return Math.round(MONSTERS.lair.hp * (1 + LAIR.hpPerExtraHero * Math.max(0, this.countRole("hero") - 1)) * LAIR.hp[tier]);
  }

  /** Production des repaires. */
  updateLairs(dt: number) {
    const s = this.state;
    const tier = lairTier(s.dmLevel);
    this.lairFlowT -= dt;
    if (this.lairFlowT <= 0) {
      this.lairFlowT = 1;
      const src: { tx: number; ty: number }[] = [];
      s.monsters.forEach((m) => { if (m.kind === "lair") src.push({ tx: Math.floor(m.x / TILE), ty: Math.floor(m.y / TILE) }); });
      bfs(this.grid!, src, this.lairFlow);
    }
    // la production se fait désormais par marées (vision C7, voir updateTides)
    void tier;
  }

  /** Le Maître monte de rang : ses repaires grossissent (PV relevés d'autant). */
  upgradeLairs(tier: number) {
    const hp = this.lairHp(tier);
    let n = 0;
    this.state.monsters.forEach((m) => {
      if (m.kind !== "lair") return;
      m.hp = Math.round(m.hp * hp / Math.max(1, m.maxHp)); m.maxHp = hp; n++;
    });
    this.broadcast("fx", { t: "lairtier", r: tier, n });
  }

  /** L'ombre de la main du Maître : les héros proches la devinent quand il agit (voir HAND.seenRange). */
  handFx(x: number, y: number, g: "place" | "grab" | "slap" | "cast", ox?: number, oy?: number) {
    if (this.state.phase !== "run") return;
    const r = Math.round;
    this.broadcast("fx", ox === undefined ? { t: "hand", x: r(x), y: r(y), g } : { t: "hand", x: r(x), y: r(y), g, ox: r(ox), oy: r(oy!) });
  }

  /** La liste des coffres piégés ne part qu'au Maître : les héros ne doivent pas pouvoir la lire. */
  sendMimics() {
    const ids = [...this.mimics.keys()];
    for (const c of this.clients) if (this.state.players.get(c.sessionId)?.role === "dm") c.send("mimics", ids);
  }

  /** Gifle du Maître : le monstre perd un peu de vie, se réveille et accélère quelques secondes. */
  slap(id: unknown, err: (m: string) => void) {
    const s = this.state;
    if (s.phase !== "run") return err("Les gifles attendront l'ouverture des portes.");
    const m = typeof id === "string" ? s.monsters.get(id) : undefined, sc = typeof id === "string" ? this.ms.get(id) : undefined;
    if (!m || !sc) return;
    if (isBoss(m.kind)) return err("On ne gifle pas son boss : incarne-le plutôt (E).");
    if (m.kind === "lair") return err("Un repaire ne se gifle pas.");
    if (m.haste > 0) return err("Il court déjà aussi vite qu'il peut !");
    m.haste = HAND.slapHaste;
    m.hp = Math.max(1, m.hp - Math.round(m.maxHp * HAND.slapHp));
    sc.aggro = true; sc.stun = 0;
    this.broadcast("fx", { t: "slap", x: m.x, y: m.y, k: m.kind });
    this.handFx(m.x, m.y, "slap");
  }

  // ── Sorts du Maître du Donjon ────────────────────────────────
  castSpell(kind: unknown, x: number, y: number, err: (m: string) => void) {
    const s = this.state;
    if (s.phase !== "run") return err("Les sorts ne servent qu'une fois les portes ouvertes.");
    if (typeof kind === "string" && !this.doctrineHas(kind)) return err("Ce pouvoir appartient à l'autre doctrine.");
    if (!isPower(kind) || !s.rg.build.includes(kind)) return err("Ce pouvoir n'est pas dans ton grimoire.");
    const rank = s.rg.ranks.get(kind) ?? 1;
    const cost = (c: number) => Math.round(c * powerCostMult(rank)), cdOf = (c: number) => c * DM_T.spellCd(s.dmTalents) * powerCdMult(rank);
    if (kind === "curse") {
      if (s.cdCurse > 0) return err("Marquer une proie : pas encore prêt.");
      let best: Player | null = null, bestId = "", bd: number = SPELLS.curse.pick;
      s.players.forEach((h, id) => {
        const d = Math.hypot(h.x - x, h.y - y);
        if (h.role === "hero" && h.alive && d < bd) { bd = d; best = h; bestId = id; }
      });
      const target = best as Player | null;
      if (!target) return err("Vise un héros.");
      if (!this.pay(cost(SPELLS.curse.cost), false)) return err("Pas assez de mana.");
      target.cursed = SPELLS.curse.dur; s.cdCurse = cdOf(SPELLS.curse.cd);
      this.journal.dmUsed.add("curse");
      this.broadcast("fx", { t: "curse", id: bestId, x: target.x, y: target.y });
      this.handFx(target.x, target.y, "cast");
      return;
    }
    if (kind === "sabotage") return this.castSabotage(x, y, cost(SPELLS.sabotage.cost), cdOf(SPELLS.sabotage.cd), err);
    // Ténèbres (retour du 09/12) : toutes les torches s'éteignent, la vision des héros tombe de moitié (visionNow)
    if (kind === "dark") {
      if (s.cdDark > 0) return err("Ténèbres : pas encore prêtes.");
      if (!this.pay(cost(SPELLS.dark.cost), false)) return err("Pas assez de mana.");
      s.dark = SPELLS.dark.dur; s.cdDark = cdOf(SPELLS.dark.cd);
      this.journal.dmUsed.add("dark");
      this.broadcast("fx", { t: "dark", d: SPELLS.dark.dur });
      this.tell("Le Maître souffle les torches : le donjon plonge dans le noir.", "dark");
      this.handFx(x, y, "cast");
      return;
    }
    if (kind === "raise" || kind === "warcry") {
      const S = SPELLS[kind], key = kind === "raise" ? "cdRaise" : "cdWarcry";
      if (s.rg[key] > 0) return err(`${S.name} : pas encore prêt.`);
      if (!this.pay(cost(S.cost), false)) return err("Pas assez de mana.");
      s.rg[key] = cdOf(S.cd);
      if (kind === "raise") {
        let n = 0;
        this.corpses.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
        for (const c of this.corpses) {
          if (n >= SPELLS.raise.n || Math.hypot(c.x - x, c.y - y) > SPELLS.raise.radius || s.monsters.size >= GAME.maxMonsters) break;
          c.t = 0; n++;
          this.spawnMonster("grunt", c.x, c.y, true);
          this.broadcast("fx", { t: "raise", x: c.x, y: c.y, fx: x, fy: y });
        }
        this.corpses = this.corpses.filter((c) => c.t > 0);
        // pas assez de corps : les ossements du sol suffisent (2 squelettes au moins)
        for (; n < 2 && s.monsters.size < GAME.maxMonsters; n++) {
          const a = Math.random() * Math.PI * 2, px = x + Math.cos(a) * 30, py = y + Math.sin(a) * 30;
          if (this.grid!.circleHitsWall(px, py, MONSTERS.grunt.radius)) continue;
          this.spawnMonster("grunt", px, py, true);
          this.broadcast("fx", { t: "raise", x: px, y: py, fx: x, fy: y });
        }
      } else {
        let n = 0;
        s.monsters.forEach((m) => { if (m.kind !== "lair" && !isBoss(m.kind) && Math.hypot(m.x - x, m.y - y) < SPELLS.warcry.radius) { m.cry = SPELLS.warcry.dur; n++; } });
        this.broadcast("fx", { t: "warcry", x, y, n, r: SPELLS.warcry.radius });
      }
      this.handFx(x, y, "cast");
      return;
    }
    // Simplification du 07/12 : trois sorts seulement (Gel, Bourrasque, pouvoir de la doctrine)
    if (kind === "freeze" || kind === "gust") {
      const S = SPELLS[kind], key = kind === "freeze" ? "cdFreeze" : "cdGust";
      if (s[key] > 0) return err(`${S.name} pas encore prêt${kind === "freeze" ? "" : "e"}.`);
      const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
      if (!this.grid?.isFloor(tx, ty)) return err("Il faut viser le sol du donjon.");
      if (this.dungeon && tileInRect(tx, ty, this.dungeon.rooms[this.dungeon.entrance], 1)) return err("Interdit dans la salle d'entrée.");
      if (!this.pay(cost(S.cost), false)) return err("Pas assez de mana.");
      s[key] = cdOf(S.cd);
      this.blasts.push({ k: kind, x, y, t: S.delay });
      this.broadcast("fx", { t: kind === "freeze" ? "freezewarn" : "gustwarn", x: Math.round(x), y: Math.round(y), r: S.radius, d: S.delay });
      this.handFx(x, y, "cast");
    }
  }

  /** Sabotage : la main force un levier actionné ; il retombe au bout de 4 s si aucun héros ne revient. */
  castSabotage(x: number, y: number, cost: number, cd: number, err: (m: string) => void) {
    const s = this.state, S = SPELLS.sabotage;
    if (this.gatesOpen) return err("Les grilles sont levées : trop tard pour saboter.");
    if (s.rg.cdSab > 0) return err("Sabotage : pas encore prêt.");
    let lv: Feature | null = null, bd = 2.5 * TILE;
    s.features.forEach((f) => { const d = Math.hypot(f.x - x, f.y - y); if (f.kind === "lever" && d < bd) { bd = d; lv = f; } });
    const f = lv as Feature | null;
    if (!f) return err("Vise un levier.");
    if (f.v < 2) return err("Ce levier n'est pas actionné.");
    if (f.chain >= 1) return err("Ce levier est enchaîné : intouchable.");
    if (f.sab > 0) return err("Ce levier est déjà en train de céder.");
    if (this.leverGuarded(f)) return err("Un héros garde ce levier.");
    if (!this.pay(cost, false)) return err("Pas assez de mana.");
    s.rg.cdSab = cd;
    f.sab = 0.001;
    this.journal.dmUsed.add("sabotage");
    this.broadcast("fx", { t: "sabwarn", x: f.x, y: f.y, d: S.time });
    this.tell("Le Maître sabote un levier : revenez-y vite !", "sabotage");
    this.handFx(f.x, f.y, "cast");
  }

  leverGuarded(f: Feature) {
    let g = false;
    this.state.players.forEach((p) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < SPELLS.sabotage.guard) g = true; });
    return g;
  }

  /** Levier actionné : les héros qui restent l'enchaînent ; un sabotage en cours progresse ou est interrompu. */
  leverAfter(f: Feature, fid: string, dt: number) {
    const s = this.state;
    if (f.chain < 1) {
      let n = 0;
      s.players.forEach((p) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < CHAINS.radius) n++; });
      if (n) {
        f.chain = Math.min(1, f.chain + (dt / CHAINS.time) * (1 + 0.5 * (n - 1)));
        if (f.chain >= 1) {
          f.sab = 0;
          this.broadcast("fx", { t: "chain", x: f.x, y: f.y });
          this.tell("Les héros enchaînent un levier : le Maître ne peut plus y toucher.", "chain");
        }
      } else f.chain = Math.max(0, f.chain - CHAINS.decay * dt);
    }
    if (f.sab <= 0) return;
    if (this.leverGuarded(f) || f.chain >= 1) {
      f.sab = 0;
      this.broadcast("fx", { t: "sabstop", x: f.x, y: f.y });
      return;
    }
    f.sab += dt / SPELLS.sabotage.time;
    if (f.sab < 1) return;
    f.sab = 0; f.v = 0; f.chain = 0;
    let done = 0, total = 0;
    s.features.forEach((o) => { if (o.kind === "lever") { total++; if (o.v >= 2) done++; } });
    // la réapparition recule jusqu'à un autre levier encore debout (sinon l'entrée)
    if (this.lastLever && this.lastLever.x === f.x && this.lastLever.y === f.y) {
      let other: { x: number; y: number } | null = null;
      s.features.forEach((o) => { if (o.kind === "lever" && o.v >= 2) other = { x: o.x, y: o.y }; });
      this.lastLever = other;
    }
    this.stats.dm.sabotaged++;
    this.broadcast("fx", { t: "sabotage", x: f.x, y: f.y, n: done, of: total });
    this.tell(`Le Maître sabote un levier : ${done}/${total}.`, "sabotage");
    this.dmXp(30);
    void fid;
  }

  // ── Puits de mana et gobelins porteurs (08/12) ─────────────
  /** Puits posés dans des salles ordinaires, assez loin du cœur et les uns des autres (sans tirage : la graine garde sa carte). */
  setupWells(d: Dungeon) {
    const s = this.state, g = this.grid!;
    this.wellFlows.clear(); this.wellT.clear(); this.gobGrid = null;
    if (this.testCalm) return;
    const nh = Math.max(1, this.countRole("hero"));
    const n = WELL.count[Math.min(WELL.count.length - 1, nh - 1)];
    const open = new Grid(g.w, g.h, g.tiles.map((t) => (t === GATE ? FLOOR : t)));
    const fromHeart = bfs(open, [{ tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) }]);
    // toute salle sauf l'entrée, le cœur et les arènes de levier ; à l'écart des objets déjà posés (fontaine, autel, coffre à clé…)
    const levers = new Set(d.special.filter((sp) => sp.kind === "lever").map((sp) => sp.room));
    const busy: { x: number; y: number }[] = [];
    s.features.forEach((f) => busy.push({ x: f.x, y: f.y }));
    for (const v of this.vaultPlan) busy.push({ x: v.x, y: v.y });
    const free = (tx: number, ty: number) => busy.every((b) => Math.hypot(b.x - (tx + 0.5) * TILE, b.y - (ty + 0.5) * TILE) >= 4 * TILE);
    const cands: { i: number; tx: number; ty: number; d: number }[] = [];
    d.rooms.forEach((r, i) => {
      if (i === d.entrance || i === d.heartRoom || levers.has(i) || r.w < 4 || r.h < 4) return;
      const c = roomCenter(r);
      let best: { tx: number; ty: number } | null = null, bd = Infinity;
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
        let ok = true;
        for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) if (!g.isFloor(x + dx, y + dy) || g.tileAt(x + dx, y + dy) !== FLOOR) { ok = false; break; }
        const dd = Math.hypot(x - c.tx, y - c.ty);
        if (ok && dd < bd && free(x, y)) { bd = dd; best = { tx: x, ty: y }; }
      }
      if (!best) return;
      const dh = fromHeart[best.ty * g.w + best.tx];
      if (dh < WELL.minHeart) return;
      if (Math.hypot((best.tx + 0.5) * TILE - s.entranceX, (best.ty + 0.5) * TILE - s.entranceY) < 10 * TILE) return;
      cands.push({ i, ...best, d: dh });
    });
    if (!cands.length) return;
    // pas trop loin du cœur non plus : les voyages doivent rester raisonnables
    cands.sort((a, b) => a.d - b.d);
    const pool = cands.slice(0, Math.max(n, Math.ceil(cands.length * 0.7)));
    const picked = [pool[Math.floor(pool.length / 2)]];
    while (picked.length < n && picked.length < pool.length) {
      let best = -1, bd = -1;
      pool.forEach((c, j) => {
        if (picked.includes(c)) return;
        const dm = Math.min(...picked.map((p) => Math.hypot(p.tx - c.tx, p.ty - c.ty)));
        if (dm > bd) { bd = dm; best = j; }
      });
      if (best < 0) break;
      picked.push(pool[best]);
    }
    for (const c of picked) {
      const r = d.rooms[c.i], f = new Feature();
      f.kind = "well"; f.x = (c.tx + 0.5) * TILE; f.y = (c.ty + 0.5) * TILE; f.v = 0;
      f.rx = r.x; f.ry = r.y; f.rw = r.w; f.rh = r.h;
      s.features.set(this.newId("f"), f);
    }
  }

  /** Le Maître exploite un puits : des porteurs sortent du cœur (dès l'ouverture des portes si c'est en préparation). */
  claimWell(id: unknown, err: (m: string) => void) {
    const s = this.state;
    const f = typeof id === "string" ? s.features.get(id) : undefined;
    if (!f || f.kind !== "well") return err("Vise un puits de mana.");
    if (f.v >= 1) return err("Ce puits est déjà exploité.");
    const isPrep = s.phase === "prep";
    if (!this.pay(Math.round((isPrep ? WELL.prepCost : WELL.cost) * DM_T.cost(s.dmTalents)), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
    f.v = 1;
    if (!isPrep) { this.wellT.set(id as string, 0); this.wellFlowT = 0; }
    this.broadcast("fx", { t: "wellon", x: Math.round(f.x), y: Math.round(f.y), prep: isPrep ? 1 : 0 });
    this.handFx(f.x, f.y, "place");
    if (!isPrep) this.tell("Le Maître exploite un puits de mana.", "well");
  }

  updateWells(dt: number) {
    const s = this.state, g = this.grid!;
    if (!this.wellT.size) return;
    this.wellFlowT -= dt;
    if (this.wellFlowT <= 0) {
      this.wellFlowT = 2;
      this.gobGrid = new Grid(g.w, g.h, g.tiles.map((t) => (t === GATE ? FLOOR : t)));
      bfs(this.gobGrid, [{ tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) }], this.heartFlow);
      for (const fid of this.wellT.keys()) {
        const f = s.features.get(fid);
        if (!f) continue;
        let fl = this.wellFlows.get(fid);
        if (!fl) { fl = new Int32Array(MAP_W * MAP_H); this.wellFlows.set(fid, fl); }
        bfs(this.gobGrid, [{ tx: Math.floor(f.x / TILE), ty: Math.floor(f.y / TILE) }], fl);
      }
    }
    const count = new Map<string, number>();
    this.ms.forEach((sc, mid) => { if (sc.well && s.monsters.has(mid)) count.set(sc.well, (count.get(sc.well) ?? 0) + 1); });
    for (const [fid, t] of this.wellT) {
      const n = count.get(fid) ?? 0;
      if (n >= WELL.goblins) { this.wellT.set(fid, WELL.respawn); continue; }
      const nt = t - dt;
      if (nt > 0) { this.wellT.set(fid, nt); continue; }
      this.spawnGoblin(fid);
      this.wellT.set(fid, n + 1 < WELL.goblins ? 1.5 : WELL.respawn);
    }
  }

  spawnGoblin(fid: string) {
    const s = this.state, gg = this.gobGrid ?? this.grid!;
    const r = MONSTERS.goblin.radius;
    let x = s.heart.x, y = s.heart.y + GAME.heartRadius + r + 4;
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, px = s.heart.x + Math.cos(a) * (GAME.heartRadius + r + 6), py = s.heart.y + Math.sin(a) * (GAME.heartRadius + r + 6);
      if (!gg.circleHitsWall(px, py, r)) { x = px; y = py; break; }
    }
    const id = this.spawnMonster("goblin", x, y, false, true, true);
    const sc = this.ms.get(id)!;
    sc.well = fid; sc.fillT = 0;
    this.broadcast("fx", { t: "gobout", x: Math.round(x), y: Math.round(y) });
  }

  /** Porteur : va puiser, revient verser sa charge au cœur ; il presse le pas quand un héros approche. */
  updateGoblin(_mid: string, m: Monster, sc: MonScratch, _def: { radius: number }, dt: number, speed: number, heroes: [string, Player][]) {
    const s = this.state, gg = this.gobGrid ?? this.grid!;
    const f = s.features.get(sc.well ?? "");
    let vx = 0, vy = 0;
    if (f && sc.stun <= 0 && m.down <= 0 && m.frozen <= 0) {
      let near = false;
      for (const [, h] of heroes) if (Math.hypot(h.x - m.x, h.y - m.y) < 4 * TILE) near = true;
      const sp = speed * (near ? WELL.panic : 1);
      const go = (flow: Int32Array<ArrayBuffer> | undefined, tx: number, ty: number) => {
        const dir = (flow ? this.flowDir(m.x, m.y, flow, gg) : null) ?? Math.atan2(ty - m.y, tx - m.x);
        m.dir = dir; vx = Math.cos(dir) * sp; vy = Math.sin(dir) * sp;
      };
      if (!m.load) {
        if (Math.hypot(f.x - m.x, f.y - m.y) < WELL.reach) {
          sc.fillT = (sc.fillT ?? 0) + dt;
          if (sc.fillT >= WELL.fill) { m.load = 1; sc.fillT = 0; this.broadcast("fx", { t: "gobfill", x: Math.round(m.x), y: Math.round(m.y) }); }
        } else go(this.wellFlows.get(sc.well!), f.x, f.y);
      } else if (Math.hypot(s.heart.x - m.x, s.heart.y - m.y) < GAME.heartRadius + WELL.reach) {
        m.load = 0;
        const v = Math.min(WELL.load, Math.max(0, s.manaMax - s.mana));
        s.mana = Math.min(s.manaMax, s.mana + WELL.load);
        this.stats.dm.well += v;
        this.dmXp(WELL.xpDm);
        this.broadcast("fx", { t: "welldrop", x: Math.round(s.heart.x), y: Math.round(s.heart.y), v: Math.round(v) });
      } else go(this.heartFlow, s.heart.x, s.heart.y);
    }
    vx += sc.kbx; vy += sc.kby;
    const damp = Math.max(0, 1 - 8 * dt);
    sc.kbx *= damp; sc.kby *= damp;
    const p = moveCircle(gg, m.x, m.y, vx * dt, vy * dt, MONSTERS.goblin.radius);
    m.x = p.x; m.y = p.y;
  }

  /** Niveau d'une espèce : les monstres déjà en jeu suivent (PV relevés d'autant). */
  upgradeUnit(k: keyof typeof UNIT_NAMES, lv: number) {
    const s = this.state;
    s.rg.units.set(k, lv);
    let n = 0;
    s.monsters.forEach((m) => {
      if (m.kind !== k || !m.lv || m.lv >= lv) return;
      const r = unitHp(lv) / unitHp(m.lv);
      m.maxHp = Math.round(m.maxHp * r); m.hp = Math.round(m.hp * r); m.lv = lv; n++;
    });
    this.broadcast("fx", { t: "unitup", k, lv, n });
    this.tell(`Le Maître élève ses ${UNIT_NAMES[k]} au niveau ${lv}.`, "unitup");
    this.journal.dmUsed.add(`unit:${k}`);
  }

  // ── Marchand des ombres : l'or gagné en partie ─────────────
  shop(c: Client, m: any) {
    const s = this.state, rg = s.rg;
    const err = (t: string) => c.send("err", { m: t });
    if (s.players.get(c.sessionId)?.role !== "dm" || s.phase !== "run") return;
    const buy = (price: number) => { if (s.gold < price) { err("Pas assez d'or."); return false; } s.gold -= price; return true; };
    if (m?.k === "talent") {
      const id = m.id;
      if (typeof id !== "string" || !TALENTS[id]) return;
      if (perkCount(s.dmTalents, id) >= TALENTS[id].max) return err("Talent au maximum.");
      if (!buy(MERCHANT.talent)) return;
      this.applyTalent(id);
    } else if (m?.k === "rank") {
      const id = m.id;
      if (!isPower(id) || !rg.build.includes(id)) return;
      const r = rg.ranks.get(id) ?? 1;
      if (r >= GRIMOIRE.maxRank) return err("Pouvoir au rang maximum.");
      if (!buy(MERCHANT.rank[r + 1])) return;
      rg.ranks.set(id, r + 1);
      this.broadcast("fx", { t: "talent", k: id, n: `${SPELLS[id].name} rang ${["I", "II", "III"][r]}` });
    } else if (m?.k === "unit") {
      // niveaux des unités : payés en mana (celle des puits), pas en or
      const id = m.id;
      if (!isUnitKind(id)) return;
      const lv = rg.units.get(id) ?? 1;
      if (lv >= UNIT_LV.max) return err("Cette unité est déjà au niveau maximum.");
      if (!this.pay(UNIT_LV.cost[lv + 1], false)) return err("Pas assez de mana.");
      this.upgradeUnit(id, lv + 1);
    } else if (m?.k === "slot") {
      const id = m.id;
      if (rg.build.length >= GRIMOIRE.maxSlots) return err("Ton grimoire est complet.");
      if (!isPower(id) || rg.build.includes(id) || !powerPool(s.doctrine).includes(id)) return;
      if (!buy(MERCHANT.slot)) return;
      rg.build.push(id);
      this.broadcast("fx", { t: "talent", k: id, n: `Grimoire : ${SPELLS[id].name}` });
    } else return;
    this.journal.dmUsed.add("shop");
  }

  /** Gel et Bourrasque : l'effet tombe à la fin de l'avertissement, sur les héros restés dans le cercle. */
  updateBlasts(dt: number) {
    const s = this.state;
    for (const b of this.blasts) {
      b.t -= dt;
      if (b.t > 0) continue;
      if (b.k === "freeze") {
        const F = SPELLS.freeze;
        const hit: string[] = [];
        s.players.forEach((h, id) => {
          if (h.role !== "hero" || !h.alive || h.dashT > 0 || h.invuln > 1) return;   // l'esquive passe au travers
          if (Math.hypot(h.x - b.x, h.y - b.y) > F.radius + HERO.radius * 0.5) return;
          if ((this.frostImm.get(id) ?? 0) > this.elapsed) return;
          h.frozen = F.dur; h.dashT = 0;
          this.frostImm.set(id, this.elapsed + F.dur + F.immune);
          hit.push(id);
        });
        this.stats.dm.frozen += hit.length;
        if (hit.length) this.dmXp(10 * hit.length);
        this.broadcast("fx", { t: "freeze", x: Math.round(b.x), y: Math.round(b.y), r: F.radius, ids: hit, d: F.dur });
      } else {
        const G = SPELLS.gust;
        this.broadcast("fx", { t: "gust", x: Math.round(b.x), y: Math.round(b.y), r: G.radius });
        s.players.forEach((h, id) => {
          if ((h.role !== "hero" && h.role !== "ally") || !h.alive) return;
          const d = Math.hypot(h.x - b.x, h.y - b.y);
          if (d > G.radius + HERO.radius) return;
          const a = d < 4 ? Math.random() * Math.PI * 2 : Math.atan2(h.y - b.y, h.x - b.x);
          // plus fort au centre ; le recul passe même pendant l'esquive (on ne traverse pas le vent)
          const k = G.knock * (1 - 0.45 * Math.min(1, d / G.radius));
          if (h.dashT > 0 || h.invuln > 0) { h.kbx += Math.cos(a) * k; h.kby += Math.sin(a) * k; return; }
          this.damageHero(id, h, G.dmg, Math.cos(a), Math.sin(a), k, "Explosion");
        });
        // les caisses au sol s'envolent un peu aussi : non, elles restent (lourdes) ; les monstres légers sont bousculés
        s.monsters.forEach((m, mid) => {
          if (m.kind === "lair" || isBoss(m.kind) || isChamp(m.kind)) return;
          const d = Math.hypot(m.x - b.x, m.y - b.y);
          if (d > G.radius) return;
          const sc = this.ms.get(mid); if (!sc) return;
          const a = Math.atan2(m.y - b.y, m.x - b.x);
          sc.kbx += Math.cos(a) * G.knock * 0.4; sc.kby += Math.sin(a) * G.knock * 0.4;
        });
      }
    }
    this.blasts = this.blasts.filter((b) => b.t > 0);
  }

  // ── Champions : mini-boss posés par le Maître ───────────────
  placeChamp(k: unknown, tx: number, ty: number, isPrep: boolean, err: (m: string) => void) {
    const s = this.state;
    if (!isChamp(k)) return;
    let n = 0;
    s.monsters.forEach((m, id) => { if (isChamp(m.kind) && !this.ms.get(id)?.native) n++; });
    const max = champMax(s.dmLevel) + (s.doctrine === "warlord" ? 1 : 0);
    if (n >= max) return err(`Pas plus de ${max} champion${max > 1 ? "s" : ""} à la fois${max < 3 ? " (monte de niveau pour en avoir plus)" : ""}.`);
    if (!isPrep && s.cdChamp > 0) return err(`Prochain champion dans ${Math.ceil(s.cdChamp)} s.`);
    if (s.monsters.size >= GAME.maxMonsters) return err("Trop de monstres en jeu.");
    const def = MONSTERS[k];
    const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
    if (this.grid!.circleHitsWall(x, y, def.radius)) return err("Trop étroit ici pour un champion.");
    if (!this.pay(this.dmCost(isPrep ? CHAMP.prepCost : CHAMP.cost), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
    if (!isPrep) s.cdChamp = CHAMP.cd;
    const id = this.spawnMonster(k, x, y, false, true);
    const mo = s.monsters.get(id)!;
    const heroes = Math.max(1, this.countRole("hero"));
    mo.hp = mo.maxHp = Math.round(def.hp * DM_T.monHp(s.dmTalents) * (1 + CHAMP.hpPerExtraHero * (heroes - 1)) * (1 + CHAMP.hpPerDmLevel * (s.dmLevel - 1)) * (s.doctrine === "warlord" ? 1.25 : 1) * this.threatHpOf(k));
    const sc = this.ms.get(id)!;
    sc.champ = true; sc.spT = 2; sc.raiseT = 4; sc.hits = new Set();
    this.stats.dm.champs++;
    this.broadcast("fx", { t: "champ", x, y, k, prep: isPrep ? 1 : 0 });
    this.handFx(x, y, "place");
  }

  /** IA des champions : une attaque ordinaire et une attaque spéciale annoncée au sol. Renvoie la vitesse voulue. */
  champAI(mid: string, m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, target: Player | null, td: number, speed: number, heroes: [string, Player][]): [number, number] {
    const g = this.grid!, C = CHAMP;
    sc.spT = (sc.spT ?? 0) - dt;
    sc.raiseT = (sc.raiseT ?? 0) - dt;
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) this.champStrike(mid, m, sc, def, heroes);
      return [0, 0];
    }
    if (m.st === MST.CHARGE) {
      sc.chargeT = (sc.chargeT ?? 0) - dt;
      const moved = sc.px !== undefined ? Math.hypot(m.x - sc.px, m.y - (sc.py ?? m.y)) : 999;
      sc.px = m.x; sc.py = m.y;
      if (sc.chargeT <= 0 || (sc.chargeT < C.charge.time - 0.05 && moved < C.charge.speed * dt * 0.3)) {
        if (sc.chargeT > 0) this.broadcast("fx", { t: "bossWall", x: m.x, y: m.y });
        m.st = MST.RECOVER; m.stT = def.recover + 0.3; sc.px = undefined;
        return [0, 0];
      }
      for (const [hid, h] of heroes) {
        if (sc.hits!.has(hid) || Math.hypot(h.x - m.x, h.y - m.y) > def.radius + HERO.radius + 4) continue;
        sc.hits!.add(hid);
        const side = Math.sign(Math.cos(sc.lock) * (h.y - m.y) - Math.sin(sc.lock) * (h.x - m.x)) || 1;
        const a = sc.lock + side * Math.PI / 2.5;
        this.damageHero(hid, h, this.monDmg(m, C.charge.dmg), Math.cos(a), Math.sin(a), C.charge.knock, mName(m));
      }
      return [Math.cos(sc.lock) * C.charge.speed, Math.sin(sc.lock) * C.charge.speed];
    }
    if (m.st === MST.RECOVER) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    if (!target || !sc.aggro || sc.stun > 0) return [0, 0];
    // trop loin : il cesse la poursuite et garde l'endroit où il se trouve
    if (td > C.forget) { sc.aggro = false; return [0, 0]; }
    const ang = Math.atan2(target.y - m.y, target.x - m.x);
    m.dir = ang;
    const los = lineOfSight(g, m.x, m.y, target.x, target.y);
    const melee = def.range + def.radius + HERO.radius * 0.5;
    const wind = (atk: number, t: number) => {
      m.st = MST.WINDUP; m.atk = atk; m.stT = t; sc.lock = ang;
      this.broadcast("fx", { t: "bossWind", k: atk, x: m.x, y: m.y });
      return [0, 0] as [number, number];
    };
    if (m.kind === "warlord") {
      if (sc.spT <= 0 && td < C.quake.radius * 0.8) { sc.spT = C.quake.cd; return wind(BATK.QUAKE, C.quake.windup); }
      if (sc.atkCd <= 0 && td < melee) return wind(BATK.SLAM, def.windup);
    } else if (m.kind === "blackknight") {
      if (sc.spT <= 0 && los && td > C.charge.minDist && lineOfWalk(g, m.x, m.y, target.x, target.y) && td < C.charge.maxDist) { sc.spT = C.charge.cd; return wind(BATK.CHARGE, C.charge.windup); }
      if (sc.atkCd <= 0 && td < melee) return wind(BATK.SLAM, def.windup);
    } else if (m.kind === "bonelord") {
      let mine = 0;
      this.ms.forEach((o) => { if (o.master === mid) mine++; });
      if (sc.raiseT <= 0 && mine < C.raise.max) { sc.raiseT = C.raise.cd; return wind(BATK.RAISE, 1.0); }
      if (sc.atkCd <= 0 && los && td < def.range) return wind(BATK.VOLLEY, def.windup);
      if (los && td < C.keepAway) { const mv = ang + Math.PI; return [Math.cos(mv) * speed, Math.sin(mv) * speed]; }
      if (los && td < def.range * 0.8) return [0, 0];
    }
    if (td < melee * 0.8) return [0, 0];
    const mv = this.pathDir(m, target, td, los);
    return [Math.cos(mv) * speed, Math.sin(mv) * speed];
  }

  champStrike(mid: string, m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], heroes: [string, Player][]) {
    const C = CHAMP;
    if (m.atk === BATK.CHARGE) {
      m.st = MST.CHARGE; sc.chargeT = C.charge.time; sc.hits = new Set(); sc.px = undefined;
      m.dir = sc.lock;
      this.broadcast("fx", { t: "charge", x: m.x, y: m.y, r: sc.lock });
      return;
    }
    m.st = MST.RECOVER; m.stT = def.recover;
    if (m.atk === BATK.QUAKE) {
      this.broadcast("fx", { t: "bossNova", x: m.x, y: m.y, r: C.quake.radius });
      for (const [hid, h] of heroes) {
        const d = Math.hypot(h.x - m.x, h.y - m.y);
        if (d > C.quake.radius + HERO.radius) continue;
        const a = Math.atan2(h.y - m.y, h.x - m.x);
        this.damageHero(hid, h, this.monDmg(m, C.quake.dmg), Math.cos(a), Math.sin(a), C.quake.knock, mName(m));
      }
      return;
    }
    if (m.atk === BATK.VOLLEY) {
      sc.atkCd = C.volley.cd;
      const V = C.volley;
      for (let i = 0; i < V.n; i++) {
        const a = sc.lock - V.spread + (2 * V.spread * i) / (V.n - 1);
        this.spawnMonsterProj("soul", m.x, m.y, a, V.speed, V.life, this.monDmg(m, def.dmg), def.knock);
      }
      this.broadcast("fx", { t: "volley", x: m.x, y: m.y, r: sc.lock });
      return;
    }
    if (m.atk === BATK.RAISE) {
      for (let i = 0; i < C.raise.n && this.state.monsters.size < GAME.maxMonsters; i++) {
        const a = Math.random() * Math.PI * 2, x = m.x + Math.cos(a) * 40, y = m.y + Math.sin(a) * 40;
        if (this.grid!.circleHitsWall(x, y, MONSTERS.grunt.radius)) continue;
        const kid = this.spawnMonster("grunt", x, y, true, true);
        const k = this.ms.get(kid)!;
        k.master = mid; k.stun = 0.6;
        this.broadcast("fx", { t: "raise", x, y, fx: m.x, fy: m.y });
      }
      sc.atkCd = Math.max(sc.atkCd, 0.6);
      return;
    }
    // coup ordinaire en arc
    sc.atkCd = m.kind === "warlord" ? 1.2 : 0.7;
    this.broadcast("fx", { t: "slam", x: m.x, y: m.y, r: sc.lock, k: m.kind === "warlord" ? "boss" : m.kind });
    const reach = def.range + def.radius + HERO.radius;
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > reach) continue;
      const a = Math.atan2(h.y - m.y, h.x - m.x);
      if (d > def.radius + HERO.radius + 4 && angDiff(a, sc.lock) > Math.PI * 0.42) continue;
      this.damageHero(hid, h, this.monDmg(m, def.dmg), Math.cos(a), Math.sin(a), def.knock, mName(m));
    }
  }

  // ── Caisses et tonneaux : la main du Maître les soulève et les lance ──
  placeCrates(d: Dungeon) {
    const s = this.state, g = this.grid!;
    const taken = new Set<number>();
    for (const c of d.chests) taken.add(c.ty * d.w + c.tx);
    const special = new Set(d.special.map((sp) => sp.room));
    d.rooms.forEach((r, i) => {
      if (i === d.entrance || i === d.heartRoom || special.has(i)) return;
      const n = CRATE.perRoom[0] + Math.floor(Math.random() * (CRATE.perRoom[1] - CRATE.perRoom[0] + 1));
      // de préférence contre un mur, comme du vrai bric-à-brac
      const spots: number[] = [];
      for (let ty = r.y; ty < r.y + r.h; ty++) for (let tx = r.x; tx < r.x + r.w; tx++) {
        if (g.tileAt(tx, ty) !== FLOOR || taken.has(ty * d.w + tx) || nearChasm(g, tx, ty)) continue;
        const wall = !g.isFloor(tx - 1, ty) || !g.isFloor(tx + 1, ty) || !g.isFloor(tx, ty - 1) || !g.isFloor(tx, ty + 1);
        if (wall) spots.push(ty * d.w + tx);
      }
      for (let k = 0; k < n && spots.length; k++) {
        const j = Math.floor(Math.random() * spots.length), at = spots.splice(j, 1)[0];
        taken.add(at);
        const pr = new Prop();
        pr.kind = Math.random() < CRATE.barrelChance ? "barrel" : "crate";
        pr.hp = BREAK.hp[pr.kind] ?? 1;
        pr.x = (at % d.w + 0.5) * TILE + (Math.random() - 0.5) * 8;
        pr.y = (Math.floor(at / d.w) + 0.5) * TILE + (Math.random() - 0.5) * 8;
        s.props.set(this.newId("o"), pr);
      }
      // urnes et chandeliers : du décor qui se brise (ils ne se lancent pas)
      const nb = BREAK.perRoom[0] + Math.floor(Math.random() * (BREAK.perRoom[1] - BREAK.perRoom[0] + 1));
      for (let k = 0; k < nb && spots.length; k++) {
        const j = Math.floor(Math.random() * spots.length), at = spots.splice(j, 1)[0];
        taken.add(at);
        const pr = new Prop();
        pr.kind = Math.random() < BREAK.candleChance ? "candle" : "urn";
        pr.hp = BREAK.hp[pr.kind] ?? 1;
        pr.x = (at % d.w + 0.5) * TILE + (Math.random() - 0.5) * 8;
        pr.y = (Math.floor(at / d.w) + 0.5) * TILE + (Math.random() - 0.5) * 8;
        s.props.set(this.newId("o"), pr);
      }
    });
  }

  /** Un héros frappe un objet du décor : il se brise au bout de ses PV (orbe de vie parfois, explosion pour le tonneau). */
  hitProp(id: string, pr: Prop, owner: string) {
    const s = this.state;
    if (pr.st !== 0 || s.phase !== "run") return;
    pr.hp = Math.max(0, pr.hp - 1);
    if (pr.hp > 0) { this.broadcast("fx", { t: "propHit", x: Math.round(pr.x), y: Math.round(pr.y), k: pr.kind }); return; }
    s.props.delete(id);
    this.propHold.delete(id);
    this.broadcast("fx", { t: "break", x: Math.round(pr.x), y: Math.round(pr.y), k: pr.kind });
    if (pr.kind === "barrel") {
      const B = CRATE.barrel;
      this.broadcast("fx", { t: "boom", x: pr.x, y: pr.y, r: B.radius });
      for (const [mid, m] of [...s.monsters.entries()]) {
        if (m.kind === "lair" || Math.hypot(m.x - pr.x, m.y - pr.y) > B.radius + MONSTERS[m.kind as MonsterKind].radius) continue;
        const a = Math.atan2(m.y - pr.y, m.x - pr.x);
        this.damageMonster(mid, m, B.dmg * BREAK.barrelMult, Math.cos(a), Math.sin(a), B.knock, owner, false);
      }
    }
    if (Math.random() < (BREAK.orb[pr.kind] ?? 0)) {
      const pk = new Pickup(); pk.kind = "orb"; pk.x = pr.x; pk.y = pr.y;
      s.pickups.set(this.newId("p"), pk);
    }
  }

  handProp(a: string, id: unknown, x: number, y: number, err: (m: string) => void) {
    const s = this.state;
    if (s.phase !== "run") return err("Les caisses attendront l'ouverture des portes.");
    const pr = typeof id === "string" ? s.props.get(id) : undefined;
    if (!pr || pr.st === 2 || pr.kind === "urn" || pr.kind === "candle") return;
    if (a === "lift") {
      if (pr.st === 1) return;
      s.props.forEach((o, oid) => { if (o.st === 1) { o.st = 0; o.z = 0; this.propHold.delete(oid); } });   // une seule à la fois
      pr.st = 1; pr.z = CRATE.liftZ;
      this.propHold.set(id as string, CRATE.hold);
      this.handFx(pr.x, pr.y, "grab");
      return;
    }
    if (a === "drop") { pr.st = 0; pr.z = 0; this.propHold.delete(id as string); return; }
    // lancer
    if (s.cdThrow > 0) return err("La main reprend son souffle.");
    const d = Math.hypot(x - pr.x, y - pr.y);
    if (d > CRATE.range) return err("Trop loin pour un lancer.");
    if (!this.grid!.isFloorAt(x, y)) return err("Il faut viser le sol du donjon.");
    if (this.dungeon && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.dungeon.rooms[this.dungeon.entrance], 1)) return err("Interdit dans la salle d'entrée.");
    if (!this.pay(CRATE.cost, false)) return err("Pas assez de mana.");
    s.cdThrow = CRATE.cd;
    this.propHold.delete(id as string);
    const dur = Math.max(CRATE.minFlight, d / CRATE.speed);
    pr.st = 2; pr.tx = x; pr.ty = y;
    this.flights.set(id as string, { sx: pr.x, sy: pr.y, t: 0, dur });
    this.stats.dm.thrown++;
    const B = pr.kind === "barrel" ? CRATE.barrel : CRATE.crate;
    this.broadcast("fx", { t: "throw", x: Math.round(x), y: Math.round(y), r: B.radius, d: dur, k: pr.kind, ox: Math.round(pr.x), oy: Math.round(pr.y) });
    this.handFx(pr.x, pr.y, "slap");
  }

  updateProps(dt: number) {
    const s = this.state;
    s.cdThrow = Math.max(0, s.cdThrow - dt);
    for (const [id, t] of this.propHold) {
      const left = t - dt;
      const pr = s.props.get(id);
      if (!pr || pr.st !== 1) { this.propHold.delete(id); continue; }
      if (left <= 0) { pr.st = 0; pr.z = 0; this.propHold.delete(id); this.broadcast("fx", { t: "propdrop", x: pr.x, y: pr.y }); }
      else this.propHold.set(id, left);
    }
    for (const [id, f] of this.flights) {
      const pr = s.props.get(id);
      if (!pr) { this.flights.delete(id); continue; }
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      pr.x = f.sx + (pr.tx - f.sx) * k; pr.y = f.sy + (pr.ty - f.sy) * k;
      pr.z = CRATE.liftZ * (1 - k) + Math.sin(k * Math.PI) * Math.min(120, 40 + f.dur * 90);
      if (k < 1) continue;
      // impact : la caisse vole en éclats (le tonneau explose)
      this.flights.delete(id);
      s.props.delete(id);
      const barrel = pr.kind === "barrel", B = barrel ? CRATE.barrel : CRATE.crate;
      this.broadcast("fx", { t: "smash", x: Math.round(pr.x), y: Math.round(pr.y), k: pr.kind, r: B.radius });
      let n = 0;
      s.players.forEach((h, hid) => {
        if ((h.role !== "hero" && h.role !== "ally") || !h.alive) return;
        const d = Math.hypot(h.x - pr.x, h.y - pr.y);
        if (d > B.radius + HERO.radius) return;
        const a = Math.atan2(h.y - pr.y, h.x - pr.x);
        if (this.damageHero(hid, h, B.dmg * DM_T.trapDmg(s.dmTalents), Math.cos(a), Math.sin(a), B.knock, "Caisse") && h.role === "hero") n++;
      });
      this.stats.dm.crateHits += n;
      if (n) this.dmXp(6 * n);
    }
  }

  updateSpells(dt: number) {
    const s = this.state;
    s.dark = Math.max(0, s.dark - dt);
    s.cdDark = Math.max(0, s.cdDark - dt);
    s.cdCurse = Math.max(0, s.cdCurse - dt);
    s.cdFreeze = Math.max(0, s.cdFreeze - dt);
    s.cdGust = Math.max(0, s.cdGust - dt);
    s.cdChamp = Math.max(0, s.cdChamp - dt);
    s.rg.cdRaise = Math.max(0, s.rg.cdRaise - dt);
    s.rg.cdSab = Math.max(0, s.rg.cdSab - dt);
    s.rg.cdWarcry = Math.max(0, s.rg.cdWarcry - dt);
    s.rg.cdHand = Math.max(0, s.rg.cdHand - dt);
    this.updateHandDrops(dt);
    this.updateNight(dt);
    s.monsters.forEach((m) => { if (m.cry > 0) m.cry = Math.max(0, m.cry - dt); });
    this.updateBlasts(dt);
    s.players.forEach((p) => { if (p.cursed > 0) p.cursed = Math.max(0, p.cursed - dt); });
    for (const c of this.corpses) c.t -= dt;
    s.cdOrder0 = Math.max(0, s.cdOrder0 - dt); s.cdOrder1 = Math.max(0, s.cdOrder1 - dt); s.cdOrder2 = Math.max(0, s.cdOrder2 - dt);
    if (this.corpses.length && this.corpses[0].t <= 0) this.corpses = this.corpses.filter((c) => c.t > 0);
  }


  pay(cost: number, prep: boolean) {
    const s = this.state;
    if (prep) { if (s.gold < cost) return false; s.gold -= cost; this.stats.dm.gold += cost; return true; }
    if (s.mana < cost) return false;
    s.mana -= cost;
    this.stats.dm.mana += cost;
    return true;
  }

  spawnMonster(kind: MonsterKind, x: number, y: number, aggro: boolean, quiet = false, owned = true) {
    const def = MONSTERS[kind];
    const id = this.newId("m");
    const mo = new Monster();
    mo.kind = kind; mo.x = x; mo.y = y; mo.st = MST.MOVE;
    // niveau d'unité (08/12) : les monstres du Maître suivent le niveau de leur espèce, pas les habitants du donjon
    mo.lv = owned && isUnitKind(kind) ? (this.state.rg.units.get(kind) ?? 1) : 0;
    mo.hp = mo.maxHp = isBoss(kind) ? def.hp : Math.round(def.hp * DM_T.monHp(this.state.dmTalents) * (this.state.doctrine === "necro" && kind !== "lair" ? 0.9 : 1) * (mo.lv ? unitHp(mo.lv) : 1) * this.threatHpOf(kind));
    this.state.monsters.set(id, mo);
    this.ms.set(id, { aggro, kbx: 0, kby: 0, stun: aggro ? 0.6 : 0, atkCd: 0.5, lock: 0 });
    if (!quiet) this.broadcast("fx", { t: "spawn", x, y, k: kind });
    return id;
  }

  // ── Boucle de simulation ─────────────────────────────────────
  tick(dt: number) {
    const s = this.state;
    this.bots.tick(dt);
    switch (s.phase) {
      case "lobby":
        if (s.rg.go > 0) { s.rg.go -= dt; if (s.rg.go <= 0) { s.rg.go = 0; this.tryStart(); } }
        break;
      case "prep":
        s.timer -= dt;
        this.updateHeroes(dt, false);
        if (s.timer <= 0) this.startRun();
        break;
      case "run": {
        s.timer -= dt;
        this.elapsed += dt;
        // journal : état à 5 min, temps de marche pour revenir là où l'on est tombé
        if (!this.journal.at5 && this.elapsed >= 300) {
          const levels: number[] = []; s.players.forEach((p) => { if (p.role === "hero") levels.push(p.level); });
          this.journal.at5 = { lairs: this.stats.dm.lairs, levels };
        }
        for (const [p, w] of this.walkBack) {
          if (!p.alive) { this.walkBack.delete(p); continue; }
          if (Math.hypot(p.x - w.x, p.y - w.y) < 4 * TILE || this.elapsed - w.t > 120) { this.journal.walkBack.push(Math.round(this.elapsed - w.t)); this.walkBack.delete(p); }
        }
        // Le Maître panique (et se renforce) quand le cœur passe sous la moitié
        const panic = s.heart.hp < s.heart.maxHp * 0.5 ? GAME.panicRegen : 1;
        {
          const m0 = s.mana + manaRegenAt(this.elapsed / s.runTime) * this.manaMult * panic * DM_T.regen(s.dmTalents) * dt;
          // menace (11/12) : ce qui déborde n'est plus perdu, le donjon le garde pour sa traque
          if (m0 > s.manaMax) this.huntBank += m0 - s.manaMax;
          s.mana = Math.min(s.manaMax, m0);
        }
        // journal : temps passé par le Maître à mana pleine (de la mana perdue faute de la dépenser)
        if (s.mana >= s.manaMax - 0.5) this.journal.manaFull += dt;
        this.dmXp(DM_PROG.xpPassive * dt);
        // courbe du cœur : un point toutes les 10 s (écran de fin et journal)
        this.journal.sample -= dt;
        if (this.journal.sample <= 0) { this.journal.sample = 10; this.journal.curve.push(Math.round((100 * s.heart.hp) / Math.max(1, s.heart.maxHp))); }
        this.pin.age += dt;
        if (s.possessed && !s.monsters.has(s.possessId)) this.release();
        this.updateHeroes(dt, true);
        this.updateFlow(dt);
        this.updateLairs(dt);
        this.updateWells(dt);
        this.updateMonsters(dt);
        this.updateProjectiles(dt);
        this.updateZones(dt);
        this.updateFeatures(dt);
        this.updateNatives(dt);
        this.updateTraps(dt);
        this.updateTerrain(dt);
        this.updateMimics(dt);
        this.updatePickups();
        this.updateHeart(dt);
        this.updateSpells(dt);
        this.updateProps(dt);
        this.updateInvasion(dt);
        this.updateSiege(dt);
        this.updateTides(dt);
        this.updateThreat(dt);
        this.updateAnnexes(dt);
        this.updateHerses(dt);
        this.updateSecrets(dt);
        this.updateSluices(dt);
        this.updateTrial(dt);
        if (s.phase === "run" && s.timer <= 0) { s.timer = 0; this.endGame("dm"); }
        break;
      }
      case "end":
        s.timer -= dt;
        this.updateHeroes(dt, false);
        if (s.timer <= 0) this.toLobby();
        break;
      default:
        this.updateHeroes(dt, false);
    }
  }

  updateHeroes(dt: number, active: boolean) {
    const g = this.grid;
    this.state.players.forEach((p, id) => {
      const h = this.hs.get(id);
      if (!h) return;
      if (p.role !== "hero" || !g) { // on vide la file pour garder lastSeq à jour
        const last = h.queue[h.queue.length - 1];
        if (last) p.lastSeq = last.s;
        h.queue.length = 0;
        return;
      }
      h.atkCd -= dt;
      h.comboT -= dt;
      if (h.kickCd) h.kickCd = Math.max(0, h.kickCd - dt);
      if (p.held > 0) p.held = Math.max(0, p.held - dt);   // la Main rafraîchit sa prise à chaque pas
      if (h.comboT <= 0) h.combo = 0;
      if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
      if (active && p.skillCd > 0) p.skillCd = Math.max(0, p.skillCd - dt);
      if (active && p.ward > 0) p.ward = Math.max(0, p.ward - dt);
      if (!p.alive && active) {
        p.respawn -= dt;
        if (p.respawn <= 0) this.respawnHero(p);
      }
      // Au plus 4 entrées par tick : rattrape la gigue sans permettre l'accélération
      for (let n = 0; n < 4 && h.queue.length; n++) {
        const inp = h.queue.shift()!;
        p.lastSeq = inp.s;
        if (!active || !p.alive) continue;
        const ice = p.frozen > 0;
        stepHero(p, inp, g, undefined, this.moveOpts(p));
        p.aim = inp.r;
        if (p.held > 0) {
          // dans la poigne de la Main : chaque nouvel appui (clic, E, pied, esquive) est un coup de rein pour s'arracher
          const inb = (inp.a || inp.k || inp.b || inp.d) ? 1 : 0;
          if (inb && !h.lastIn) h.strug = (h.strug ?? 0) + 1;
          h.lastIn = inb;
          continue;
        }
        h.lastIn = 0;
        if (this.fallCheck(id, p)) continue;
        if (ice) continue;   // gelé : ni attaque, ni compétence, ni grimoire
        if (inp.b && !(h.kickCd! > 0)) this.heroKick(id, p, h, inp.r);
        if (inp.k && p.skillCd <= 0) this.useSkill(id, p, inp.r);
        if (inp.a && h.atkCd <= 0) this.heroAttack(id, p, h, inp.r);
        if (inp.c && p.cls === "ranger" && h.atkCd <= 0.1) this.chargedShot(id, p, h, inp.r, inp.c);
      }
    });
    if (active) this.priestAura(dt);
  }

  /**
   * Chute : poussé au bord d'un gouffre par un recul fort, le héros tombe. Il perd FALL.dmg de ses PV max
   * et se relève, sonné, sur la terre ferme la plus proche (une tuile sans gouffre autour).
   */
  fallCheck(id: string, p: Player) {
    const g = this.grid!, kb = Math.hypot(p.kbx, p.kby);
    if (kb < FALL.minKnock || p.dashT > 0 || !p.alive) return false;
    const ux = p.kbx / kb, uy = p.kby / kb, r = HERO.radius + 6;
    const ahead = g.tileAt(Math.floor((p.x + ux * r) / TILE), Math.floor((p.y + uy * r) / TILE));
    if (ahead !== CHASM) return false;
    // la terre ferme la plus proche À PIED depuis la rive (jamais derrière un mur ou une grille)
    const tx0 = Math.floor(p.x / TILE), ty0 = Math.floor(p.y / TILE);
    const walk = bfs(g, [{ tx: tx0, ty: ty0 }]);
    let best: { tx: number; ty: number } | null = null, bd = Infinity;
    for (let ty = ty0 - 10; ty <= ty0 + 10; ty++) for (let tx = tx0 - 10; tx <= tx0 + 10; tx++) {
      if (g.tileAt(tx, ty) !== FLOOR || nearChasm(g, tx, ty)) continue;
      const d = walk[ty * g.w + tx];
      if (d >= 0 && d <= 10 && d < bd) { bd = d; best = { tx, ty }; }
    }
    if (!best) return false;
    const fx = p.x, fy = p.y, inv = p.invuln;
    p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0;
    this.broadcast("fx", { t: "chasm", id, x: Math.round(fx), y: Math.round(fy) });
    // la chute frappe même pendant le court répit d'après-coup ; une invulnérabilité plus longue (Phénix) tient bon
    if (inv <= HERO.hurtInvuln) p.invuln = 0;
    this.damageHero(id, p, p.maxHp * FALL.dmg, 0, 0, 0, "Chute");
    p.invuln = Math.max(p.invuln, inv);
    if (p.alive) {
      p.x = (best.tx + 0.5) * TILE; p.y = (best.ty + 0.5) * TILE;
      p.slow = Math.max(p.slow, FALL.stun);   // sonné : ralenti (le Gel a son propre rendu de givre)
    }
    return true;
  }

  /** Les alliés proches d'un prêtre vivant régénèrent leurs PV. */
  priestAura(dt: number) {
    const heroes = [...this.state.players.values()].filter((p) => p.role === "hero" && p.alive);
    for (const pr of heroes) {
      if (pr.cls !== "priest") continue;
      for (const h of heroes)
        if (h.hp < h.maxHp && h.cursed <= 0 && Math.hypot(h.x - pr.x, h.y - pr.y) < auraRadius(pr.perks))
          h.hp = Math.min(h.maxHp, h.hp + SKILLS.auraRegen * (1 + 0.5 * perkCount(pr.perks, "sanctuary")) * dt);
    }
  }

  respawnHero(p: Player) {
    const s = this.state;
    // Réapparition au dernier levier actionné (sinon à l'entrée) : mourir ne coûte plus une minute de marche
    const lv = this.lastLever;
    if (lv) { p.x = lv.x + (Math.random() - 0.5) * 30; p.y = lv.y + 30 + Math.random() * 10; if (this.grid?.circleHitsWall(p.x, p.y, HERO.wallRadius)) { p.x = lv.x; p.y = lv.y; } }
    else { p.x = s.entranceX; p.y = s.entranceY; }
    p.hp = p.maxHp; p.alive = true; p.invuln = 1.5; p.respawn = 0;
    p.dashT = 0; p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0;
    const da = this.deathAt.get(p);
    if (da && p.role === "hero") { this.walkBack.set(p, { ...da, t: this.elapsed }); this.deathAt.delete(p); }
    this.broadcast("fx", { t: "respawn", x: p.x, y: p.y });
  }

  /** Portée de mêlée (×) : 1 hors arène, plus large en deathmatch (voir ArenaRoom). */
  reachMult() { return 1; }

  heroAttack(id: string, p: Player, h: HeroScratch, aim: number) {
    const s = this.state;
    const cls = classOf(p.cls);
    h.atkCd = atkCdFor(p.cls, p.perks);
    const base = this.power(p);

    if (cls.attack === "arrow" || cls.attack === "fire") {
      this.broadcast("fx", { t: "swing", id, r: aim, f: 0 });
      const kind = cls.attack === "arrow" ? "h_arrow" : "fire";
      this.spawnHeroProj(id, p, kind, aim, base, cls.knock);
      if (kind === "h_arrow" && perkCount(p.perks, "multishot")) {
        this.spawnHeroProj(id, p, kind, aim - 0.14, base * 0.7, cls.knock);
        this.spawnHeroProj(id, p, kind, aim + 0.14, base * 0.7, cls.knock);
      }
      return;
    }

    // Mêlée — le guerrier enchaîne un combo dont le 3e coup est renforcé
    let finisher = false;
    if (p.cls === "warrior") {
      h.combo = h.comboT > 0 ? h.combo + 1 : 1;
      h.comboT = HERO.comboWindow;
      finisher = h.combo >= 3;
      if (finisher) { h.combo = 0; h.comboT = 0; }
    }
    const dmg = base * (finisher ? HERO.comboMult : 1);
    const knock = finisher ? HERO.comboKnock : cls.knock;
    this.broadcast("fx", { t: "swing", id, r: aim, f: finisher ? 1 : 0 });

    const reach = meleeReach(p.cls, p.perks);
    reach.range *= this.reachMult();
    const inArc = (tx: number, ty: number, tr: number) => {
      const d = Math.hypot(tx - p.x, ty - p.y);
      if (d > reach.range + tr) return false;
      return d < HERO.radius + tr + 6 || angDiff(Math.atan2(ty - p.y, tx - p.x), aim) <= reach.halfArc;
    };
    for (const [mid, m] of [...s.monsters.entries()]) {
      const def = MONSTERS[m.kind as MonsterKind];
      if (!inArc(m.x, m.y, def.radius)) continue;
      const a = Math.atan2(m.y - p.y, m.x - p.x);
      this.damageMonster(mid, m, dmg, Math.cos(a), Math.sin(a), knock, id, finisher);
    }
    for (const [oid, o] of this.foes(id)) {
      if (!inArc(o.x, o.y, HERO.radius)) continue;
      const a = Math.atan2(o.y - p.y, o.x - p.x);
      this.pvpHit(id, oid, o, dmg, Math.cos(a), Math.sin(a), knock, finisher);
    }
    if (inArc(s.heart.x, s.heart.y, GAME.heartRadius)) this.damageHeart(dmg, finisher, id);
    for (const [oid, o] of [...s.props.entries()]) if (o.st === 0 && inArc(o.x, o.y, BREAK.radius[o.kind] ?? 12)) this.hitProp(oid, o, id);
  }

  /** Tir chargé de l'archère : flèche lourde, rapide, qui transperce (voir CHARGE). */
  chargedShot(id: string, p: Player, h: HeroScratch, aim: number, c: number) {
    h.atkCd = atkCdFor(p.cls, p.perks);
    const cls = classOf(p.cls);
    this.broadcast("fx", { t: "swing", id, r: aim, f: 2 });
    const pid = this.spawnHeroProj(id, p, "h_power", aim, this.power(p) * (1 + CHARGE.mult * c), cls.knock * (1 + (CHARGE.knock - 1) * c));
    const last = this.ps.get(pid);
    if (last) last.pierce = c >= 1 ? CHARGE.pierce : 3 + 2 * perkCount(p.perks, "pierce");
  }

  damageHeart(dmg: number, crit: boolean, by = "") {
    const s = this.state;
    if (s.heart.hp <= 0 || s.phase !== "run") return;
    // Grilles baissées : rien n'atteint le cœur (sorts lancés à travers les barreaux compris)
    if (!this.gatesOpen) return;
    // Tant que le Gardien vit (ou pendant le bouclier du siège), le cœur est protégé
    if (this.bossAlive() || s.rg.heartShield > 0) {
      if (this.elapsed - this.shieldFx > 0.35) { this.shieldFx = this.elapsed; this.broadcast("fx", { t: "shield", x: s.heart.x, y: s.heart.y }); }
      return;
    }
    dmg /= heartArmor(this.avgHeroLv());   // menace (11/12) : le cœur s'endurcit avec le niveau des héros
    this.dmXp(Math.min(dmg, s.heart.hp) * DM_PROG.xpHeart);
    if (s.players.get(by)?.role === "hero") heroStat(this.stats, by).heart += Math.min(dmg, s.heart.hp);
    s.heart.hp = Math.max(0, s.heart.hp - dmg);
    this.broadcast("fx", { t: "hit", x: s.heart.x, y: s.heart.y - 20, v: Math.round(dmg), c: crit ? 1 : 0, h: 1 });
    if (s.heart.hp <= 0) this.endGame("heroes");
    else if (!this.bossWoken && s.heart.hp <= s.heart.maxHp * BOSS.wakeAt) this.wakeBoss();
  }

  bossAlive() { return !!this.bossId && this.state.monsters.has(this.bossId); }

  /** Le boss choisi par le Maître se réveille : il surgit du cœur et repousse les héros proches. */
  wakeBoss() {
    const s = this.state, h = s.heart;
    const kind = isBoss(s.bossKind) ? s.bossKind : "boss";
    this.bossWoken = true;
    let x = h.x, y = h.y + 60;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, cx = h.x + Math.cos(a) * 64, cy = h.y + Math.sin(a) * 64;
      if (!this.grid!.circleHitsWall(cx, cy, MONSTERS[kind].radius)) { x = cx; y = cy; break; }
    }
    const heroes = Math.max(1, this.countRole("hero"));
    const id = this.spawnMonster(kind, x, y, true);
    const b = s.monsters.get(id)!;
    b.hp = b.maxHp = Math.round(MONSTERS[kind].hp * (1 + BOSS.hpPerExtraHero * (heroes - 1)) * DM_T.bossHp(s.dmTalents) * threatHp(this.avgHeroLv()));
    const sc = this.ms.get(id)!;
    sc.stun = 0; sc.atkCd = 1.5; sc.hits = new Set(); sc.blinkCd = 2; sc.webCd = 2;
    sc.pounceCd = 2;
    sc.summonT = kind === "lich" ? LICH.summonEvery : kind === "spider" ? SPIDER.broodEvery : BOSS.summonEvery;
    this.bossId = id;
    this.broadcast("fx", { t: "boss", x, y, k: kind });
    this.tell(`${MONSTERS[kind].name} se réveille.`, "boss");
    s.players.forEach((p, pid) => {
      if (p.role !== "hero" || !p.alive) return;
      const d = Math.hypot(p.x - h.x, p.y - h.y);
      if (d < 140) { const a = Math.atan2(p.y - h.y, p.x - h.x); this.damageHero(pid, p, 0, Math.cos(a), Math.sin(a), 600); }
    });
  }

  /** IA des boss : phase de rage commune (renforts), puis comportement propre. Renvoie la vitesse voulue. */
  bossAI(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][], target: Player | null, td: number): [number, number] {
    const s = this.state, g = this.grid!;
    if (m.kind === "shade" && sc.shadeTmp) return this.shadeAI(m, sc, def, dt, heroes, target, td);
    const enraged = m.hp < m.maxHp * 0.5;
    if (enraged && !sc.enraged) {
      sc.enraged = true;
      this.broadcast("fx", { t: "bossRage", x: m.x, y: m.y, k: m.kind });
      // Rugissement : repousse les héros au corps à corps pour lui laisser de l'air
      for (const [hid, h] of heroes) {
        const d = Math.hypot(h.x - m.x, h.y - m.y);
        if (d < 130) { const a = Math.atan2(h.y - m.y, h.x - m.x); this.damageHero(hid, h, 0, Math.cos(a), Math.sin(a), 620); }
      }
    }
    if (enraged) {
      const spider = m.kind === "spider";
      const every = m.kind === "lich" ? LICH.summonEvery : spider ? SPIDER.broodEvery : BOSS.summonEvery;
      sc.summonT = (sc.summonT ?? every) - dt;
      if (sc.summonT <= 0) {
        sc.summonT = every;
        const kind: MonsterKind = spider ? "spiderling" : "grunt", n = spider ? SPIDER.broodN : 2;
        for (let i = 0; i < n && s.monsters.size < GAME.maxMonsters; i++) {
          const a = Math.random() * Math.PI * 2, x = m.x + Math.cos(a) * 46, y = m.y + Math.sin(a) * 46;
          if (g.circleHitsWall(x, y, MONSTERS[kind].radius)) continue;
          this.spawnMonster(kind, x, y, true);
          this.broadcast("fx", spider ? { t: "brood", x, y, fx: m.x, fy: m.y } : { t: "raise", x, y, fx: m.x, fy: m.y });
        }
      }
    }
    if (m.kind === "lich") return this.lichAI(m, sc, def, dt, heroes, target, td, enraged);
    if (m.kind === "spider") return this.spiderAI(m, sc, def, dt, heroes, target, td, enraged);
    if (m.kind === "shade") return this.shadeAI(m, sc, def, dt, heroes, target, td);
    return this.guardianAI(m, sc, def, dt, heroes, target, td, enraged);
  }

  /** Gardien du cœur : masse, charge, onde de choc. */
  guardianAI(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][], target: Player | null, td: number, enraged: boolean): [number, number] {
    const g = this.grid!;
    const speed = (enraged ? BOSS.enragedSpeed : def.speed) * (m.frozen > 0 ? 0.6 : 1);

    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) this.bossStrike(m, sc, def, heroes);
      return [0, 0];
    }
    if (m.st === MST.CHARGE) {
      sc.chargeT = (sc.chargeT ?? 0) - dt;
      // fin de charge : temps écoulé ou mur percuté
      const moved = sc.px !== undefined ? Math.hypot(m.x - sc.px, m.y - (sc.py ?? m.y)) : 999;
      sc.px = m.x; sc.py = m.y;
      if (sc.chargeT <= 0 || (sc.chargeT < BOSS.charge.time - 0.05 && moved < BOSS.charge.speed * dt * 0.3)) {
        if (sc.chargeT > 0) this.broadcast("fx", { t: "bossWall", x: m.x, y: m.y });
        m.st = MST.RECOVER; m.stT = def.recover; sc.px = undefined;
        return [0, 0];
      }
      for (const [hid, h] of heroes) {
        if (sc.hits!.has(hid) || Math.hypot(h.x - m.x, h.y - m.y) > def.radius + HERO.radius + 4) continue;
        sc.hits!.add(hid);
        // projeté sur le côté de la trajectoire
        const side = Math.sign(Math.cos(sc.lock) * (h.y - m.y) - Math.sin(sc.lock) * (h.x - m.x)) || 1;
        const a = sc.lock + side * Math.PI / 2.5;
        this.damageHero(hid, h, BOSS.charge.dmg, Math.cos(a), Math.sin(a), BOSS.charge.knock, mName(m));
      }
      return [Math.cos(sc.lock) * BOSS.charge.speed, Math.sin(sc.lock) * BOSS.charge.speed];
    }
    if (m.st === MST.RECOVER) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    if (this.state.possessed && this.state.possessId === this.bossId) return this.pilot(m, sc, def, enraged);
    if (!target) return [0, 0];
    const ang = Math.atan2(target.y - m.y, target.x - m.x);
    m.dir = ang;
    const los = lineOfSight(g, m.x, m.y, target.x, target.y);
    const melee = def.range + def.radius + HERO.radius * 0.5;
    if (sc.atkCd <= 0) {
      let atk = -1;
      if (enraged && td < BOSS.nova.radius * 0.85 && Math.random() < 0.5) atk = BATK.NOVA;
      else if (td < melee) atk = BATK.SLAM;
      else if (los && td > BOSS.charge.minDist && td < BOSS.charge.maxDist && lineOfWalk(g, m.x, m.y, target.x, target.y)) atk = BATK.CHARGE;
      if (atk >= 0) {
        m.st = MST.WINDUP; m.atk = atk; sc.lock = ang;
        m.stT = atk === BATK.NOVA ? BOSS.nova.windup : atk === BATK.CHARGE ? BOSS.charge.windup : def.windup;
        this.broadcast("fx", { t: "bossWind", k: atk, x: m.x, y: m.y });
        return [0, 0];
      }
    }
    if (td < melee * 0.8) return [0, 0];
    const mv = this.pathDir(m, target, td, los);
    return [Math.cos(mv) * speed, Math.sin(mv) * speed];
  }

  /** Liche : salves d'âmes à distance, se téléporte quand on l'approche. */
  lichAI(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][], target: Player | null, td: number, enraged: boolean): [number, number] {
    const g = this.grid!;
    sc.blinkCd = (sc.blinkCd ?? 0) - dt;
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) this.lichStrike(m, sc, def, enraged);
      return [0, 0];
    }
    if (m.st === MST.RECOVER) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    if (this.state.possessed && this.state.possessId === this.bossId) return this.pilot(m, sc, def, enraged);
    if (!target) return [0, 0];
    const ang = Math.atan2(target.y - m.y, target.x - m.x);
    m.dir = ang;
    const los = lineOfSight(g, m.x, m.y, target.x, target.y);
    const speed = def.speed * (m.frozen > 0 ? 0.6 : 1) * (enraged ? 1.25 : 1);
    if (td < LICH.blink.trigger && sc.blinkCd <= 0) {
      const dest = this.blinkSpot(m, heroes);
      if (dest) {
        m.st = MST.WINDUP; m.atk = BATK.BLINK; m.stT = LICH.blink.windup; m.ax = dest.x; m.ay = dest.y;
        sc.blinkCd = enraged ? LICH.blink.cdRage : LICH.blink.cd;
        this.broadcast("fx", { t: "bossWind", k: BATK.BLINK, x: m.x, y: m.y });
        return [0, 0];
      }
    }
    if (los && td < def.range && sc.atkCd <= 0) {
      m.st = MST.WINDUP; m.atk = BATK.VOLLEY; m.stT = def.windup; sc.lock = ang;
      this.broadcast("fx", { t: "bossWind", k: BATK.VOLLEY, x: m.x, y: m.y });
      return [0, 0];
    }
    if (los && td < LICH.keepAway) return [Math.cos(ang + Math.PI) * speed, Math.sin(ang + Math.PI) * speed];
    if (los && td < def.range * 0.75) return [0, 0];
    const mv = this.pathDir(m, target, td, los);
    return [Math.cos(mv) * speed, Math.sin(mv) * speed];
  }

  /** Case libre loin de tous les héros, à quelques cases de la Liche. */
  blinkSpot(m: Monster, heroes: [string, Player][]) {
    const g = this.grid!, B = LICH.blink;
    let best: { x: number; y: number } | null = null, bestD = 4 * TILE;
    for (let k = 0; k < 28; k++) {
      const a = Math.random() * Math.PI * 2, d = B.minDist + Math.random() * (B.maxDist - B.minDist);
      const x = m.x + Math.cos(a) * d, y = m.y + Math.sin(a) * d;
      if (!g.isFloorAt(x, y) || g.circleHitsWall(x, y, MONSTERS.lich.radius)) continue;
      const near = Math.min(...heroes.map(([, h]) => Math.hypot(h.x - x, h.y - y)));
      if (near > bestD) { bestD = near; best = { x, y }; }
    }
    return best;
  }

  lichStrike(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], enraged: boolean) {
    m.st = MST.RECOVER; m.stT = def.recover;
    if (m.atk === BATK.BLINK) {
      this.broadcast("fx", { t: "blink", x: m.x, y: m.y, tx: m.ax, ty: m.ay });
      m.x = m.ax; m.y = m.ay;
      sc.atkCd = Math.min(sc.atkCd, 0.4);    // riposte rapide après le saut
      return;
    }
    sc.atkCd = LICH.atkCd;
    const V = LICH.volley, n = enraged ? V.nRage : V.n;
    const arc = enraged ? 1.9 : 1.1;
    for (let i = 0; i < n; i++) {
      const a = sc.lock - arc / 2 + (arc * i) / (n - 1);
      this.spawnMonsterProj("soul", m.x, m.y, a, V.speed, V.life, V.dmg, 160);
    }
    this.broadcast("fx", { t: "volley", x: m.x, y: m.y, r: sc.lock });
  }

  /** Reine araignée : morsure, bond sur un héros, crachat de toile. */
  spiderAI(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][], target: Player | null, td: number, enraged: boolean): [number, number] {
    const g = this.grid!;
    sc.webCd = (sc.webCd ?? 0) - dt;
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) this.spiderStrike(m, sc, def, heroes);
      return [0, 0];
    }
    if (m.st === MST.LEAP) {
      sc.chargeT = (sc.chargeT ?? 0) - dt;
      m.stT = Math.max(0, sc.chargeT);
      if (sc.chargeT <= 0) {
        const L = SPIDER.leap;
        this.broadcast("fx", { t: "land", x: m.x, y: m.y, r: L.radius });
        for (const [hid, h] of heroes) {
          const d = Math.hypot(h.x - m.x, h.y - m.y);
          if (d > L.radius + HERO.radius) continue;
          const a = Math.atan2(h.y - m.y, h.x - m.x);
          this.damageHero(hid, h, L.dmg, Math.cos(a), Math.sin(a), L.knock, mName(m));
        }
        m.st = MST.RECOVER; m.stT = def.recover;
        return [0, 0];
      }
      const k = 1 / Math.max(sc.chargeT, dt);
      return [(m.ax - m.x) * k, (m.ay - m.y) * k];
    }
    if (m.st === MST.RECOVER) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    if (this.state.possessed && this.state.possessId === this.bossId) return this.pilot(m, sc, def, enraged);
    if (!target) return [0, 0];
    const ang = Math.atan2(target.y - m.y, target.x - m.x);
    m.dir = ang;
    const los = lineOfSight(g, m.x, m.y, target.x, target.y);
    const reach = def.range + def.radius + HERO.radius * 0.5;
    if (sc.atkCd <= 0) {
      let atk = -1;
      const L = SPIDER.leap, W = SPIDER.web;
      if (td < reach) atk = BATK.SLAM;
      else if (los && td > L.minDist && td < L.maxDist && Math.random() < SPIDER.leapChance * dt) atk = BATK.LEAP;
      else if (los && td < W.range && td > reach * 1.5 && sc.webCd <= 0) atk = BATK.WEB;
      if (atk >= 0) {
        m.st = MST.WINDUP; m.atk = atk; sc.lock = ang; m.ax = target.x; m.ay = target.y;
        m.stT = atk === BATK.LEAP ? L.windup : atk === BATK.WEB ? W.windup : def.windup;
        this.broadcast("fx", { t: "bossWind", k: atk, x: m.x, y: m.y });
        return [0, 0];
      }
    }
    if (td < reach * 0.8) return [0, 0];
    const speed = (enraged ? SPIDER.enragedSpeed : def.speed) * (m.frozen > 0 ? 0.6 : 1);
    const mv = this.pathDir(m, target, td, los);
    return [Math.cos(mv) * speed, Math.sin(mv) * speed];
  }

  spiderStrike(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], heroes: [string, Player][]) {
    sc.atkCd = SPIDER.atkCd;
    if (m.atk === BATK.LEAP) {
      m.st = MST.LEAP; sc.chargeT = SPIDER.leap.time; m.stT = SPIDER.leap.time;
      this.broadcast("fx", { t: "leap", x: m.x, y: m.y, tx: m.ax, ty: m.ay });
      return;
    }
    m.st = MST.RECOVER; m.stT = def.recover;
    if (m.atk === BATK.WEB) {
      const W = SPIDER.web, d = Math.hypot(m.ax - m.x, m.ay - m.y);
      this.spawnMonsterProj("webball", m.x, m.y, sc.lock, W.speed, Math.max(0.15, (d - 16) / W.speed), 6, 60, true);
      sc.webCd = W.cd;
      this.broadcast("fx", { t: "spit", x: m.x, y: m.y });
      return;
    }
    // morsure en cône
    this.broadcast("fx", { t: "slam", x: m.x, y: m.y, r: sc.lock, k: "spider" });
    const reach = def.range + def.radius + HERO.radius;
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > reach) continue;
      if (d > def.radius + HERO.radius && angDiff(Math.atan2(h.y - m.y, h.x - m.x), sc.lock) > SPIDER.biteHalfArc) continue;
      const a = Math.atan2(h.y - m.y, h.x - m.x);
      this.damageHero(hid, h, def.dmg, Math.cos(a), Math.sin(a), def.knock, mName(m));
    }
  }

  bossStrike(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], heroes: [string, Player][]) {
    sc.atkCd = BOSS.atkCd;
    if (m.atk === BATK.CHARGE) {
      m.st = MST.CHARGE; sc.chargeT = BOSS.charge.time; sc.hits = new Set(); sc.px = undefined;
      m.dir = sc.lock;
      this.broadcast("fx", { t: "charge", x: m.x, y: m.y, r: sc.lock });
      return;
    }
    m.st = MST.RECOVER; m.stT = def.recover;
    if (m.atk === BATK.NOVA) {
      this.broadcast("fx", { t: "bossNova", x: m.x, y: m.y, r: BOSS.nova.radius });
      for (const [hid, h] of heroes) {
        const d = Math.hypot(h.x - m.x, h.y - m.y);
        if (d > BOSS.nova.radius + HERO.radius) continue;
        const a = Math.atan2(h.y - m.y, h.x - m.x);
        this.damageHero(hid, h, BOSS.nova.dmg, Math.cos(a), Math.sin(a), BOSS.nova.knock, mName(m));
      }
      return;
    }
    // Coup de masse en cône
    this.broadcast("fx", { t: "slam", x: m.x, y: m.y, r: sc.lock, k: "boss" });
    const reach = def.range + def.radius + HERO.radius;
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > reach) continue;
      if (d > def.radius + HERO.radius && angDiff(Math.atan2(h.y - m.y, h.x - m.x), sc.lock) > BOSS.slamHalfArc) continue;
      const a = Math.atan2(h.y - m.y, h.x - m.x);
      this.damageHero(hid, h, def.dmg, Math.cos(a), Math.sin(a), def.knock, mName(m));
    }
  }

  /** Dégâts de base d'un héros (niveau, objets, améliorations). */
  power(p: Player) {
    const weapon = (p.weapon ? WEAPON.flatDmg : 0) + WEAPON.forgeDmg * p.wl;
    return heroDamage(p.cls, p.level, p.dmgBonus + weapon) * p.dmgMult;
  }

  spawnHeroProj(owner: string, p: Player, kind: "h_arrow" | "h_power" | "fire", aim: number, dmg: number, knock: number) {
    const def = HERO_PROJ[kind];
    const x = p.x, y = p.y;
    const id = this.newId("h");
    const pr = new Projectile();
    pr.kind = kind;
    pr.x = x + Math.cos(aim) * 14; pr.y = y + Math.sin(aim) * 14;
    pr.vx = Math.cos(aim) * def.speed; pr.vy = Math.sin(aim) * def.speed;
    this.state.projectiles.set(id, pr);
    const pierce = kind === "h_arrow" ? 2 * perkCount(p.perks, "pierce") : 0;
    this.ps.set(id, { life: def.life, dmg, team: "h", owner, knock, pierce, hits: new Set(), z: p.z });
    return id;
  }

  /** Compétence spéciale de la classe (clic droit / E). */
  useSkill(id: string, p: Player, aim: number) {
    const s = this.state;
    const cls = classOf(p.cls);
    p.skillCd = skillCdFor(p.cls, p.perks) * (p.relics.includes("hourglass") ? RELIC.hourglass : 1) * (1 - p.gCdr / 100);
    const base = this.power(p);
    this.broadcast("fx", { t: "skill", id, k: p.cls, x: p.x, y: p.y, r: aim });
    const monstersIn = (r: number) => [...s.monsters.entries()].filter(([, m]) =>
      Math.hypot(m.x - p.x, m.y - p.y) < r + MONSTERS[m.kind as MonsterKind].radius);

    switch (p.cls) {
      case "warrior": {
        const R = whirlRadius(p.perks);
        const dmg = base * SKILLS.whirlwindMult * (1 + 0.35 * perkCount(p.perks, "whirl"));
        for (const [mid, m] of monstersIn(R)) {
          const a = Math.atan2(m.y - p.y, m.x - p.x);
          this.damageMonster(mid, m, dmg, Math.cos(a), Math.sin(a), SKILLS.whirlwindKnock, id, true);
        }
        for (const [oid, o] of this.foes(id)) {
          if (Math.hypot(o.x - p.x, o.y - p.y) >= R + HERO.radius) continue;
          const a = Math.atan2(o.y - p.y, o.x - p.x);
          this.pvpHit(id, oid, o, dmg, Math.cos(a), Math.sin(a), SKILLS.whirlwindKnock, true, "Tourbillon");
        }
        if (Math.hypot(s.heart.x - p.x, s.heart.y - p.y) < R + GAME.heartRadius) this.damageHeart(dmg, true, id);
        break;
      }
      case "ranger": {
        const n = SKILLS.volleyCount + 4 * perkCount(p.perks, "barrage");
        for (let i = 0; i < n; i++) {
          const a = aim - SKILLS.volleySpread + (2 * SKILLS.volleySpread * i) / (n - 1);
          this.spawnHeroProj(id, p, "h_arrow", a, base, cls.knock);
        }
        break;
      }
      case "mage": {
        const frost = perkCount(p.perks, "frostbite");
        for (const [mid, m] of monstersIn(novaRadius(p.perks))) {
          const sc = this.ms.get(mid);
          if (!sc) continue;
          this.damageMonster(mid, m, base * SKILLS.novaMult, 0, 0, 0, id, false);
          if (!s.monsters.has(mid)) continue;
          sc.stun = Math.max(sc.stun, SKILLS.novaStun + 0.6 * frost);
          m.frozen = SKILLS.novaSlow + frost;
          if (m.st === MST.WINDUP) { m.st = MST.MOVE; m.stT = 0; }
        }
        for (const [oid, o] of this.foes(id)) {
          if (Math.hypot(o.x - p.x, o.y - p.y) >= novaRadius(p.perks) + HERO.radius) continue;
          this.pvpHit(id, oid, o, base * SKILLS.novaMult, 0, 0, 0, false, "Nova de givre");
          if (o.alive) o.slow = Math.max(o.slow, SKILLS.novaStun + 0.6 * frost);
        }
        break;
      }
      case "priest": {
        const R = holyRadius(p.perks);
        const heal = SKILLS.holyHeal * (1 + 0.5 * perkCount(p.perks, "radiance"));
        const canRevive = perkCount(p.perks, "resurrect") > 0;
        s.players.forEach((h, hid) => {
          if (h.role !== "hero" || Math.hypot(h.x - p.x, h.y - p.y) > R) return;
          if (this.pvp && hid !== id) return;   // deathmatch : la Lumière ne soigne que le prêtre
          if (!h.alive) {
            if (!canRevive) return;
            // Résurrection : l'allié se relève sur place avec la moitié de ses PV
            h.alive = true; h.respawn = 0; h.hp = h.maxHp * 0.5; h.invuln = 1.5;
            h.dashT = 0; h.kbx = 0; h.kby = 0; h.vx = 0; h.vy = 0;
            this.broadcast("fx", { t: "revive", id: hid, x: h.x, y: h.y });
            return;
          }
          // La Lumière sacrée purifie la Malédiction du Maître
          if (h.cursed > 0) { h.cursed = 0; this.broadcast("fx", { t: "cleanse", id: hid, x: h.x, y: h.y }); }
          const healed = Math.min(h.maxHp - h.hp, heal);
          h.hp += healed;
          if (hid !== id) heroStat(this.stats, id).heal += healed;
          h.invuln = Math.max(h.invuln, SKILLS.holyInvuln);
          this.broadcast("fx", { t: "heal", id: hid, x: h.x, y: h.y - 18, v: Math.round(healed) });
        });
        for (const [mid, m] of monstersIn(R)) this.damageMonster(mid, m, base, 0, 0, 0, id, false);
        for (const [oid, o] of this.foes(id)) {
          if (Math.hypot(o.x - p.x, o.y - p.y) >= R + HERO.radius) continue;
          const a = Math.atan2(o.y - p.y, o.x - p.x);
          this.pvpHit(id, oid, o, base, Math.cos(a), Math.sin(a), 160, false, "Lumière sacrée");
        }
        break;
      }
    }
  }

  /** proc = false pour les dégâts secondaires (brûlure, éclairs) qui ne déclenchent pas les effets d'arme. */
  damageMonster(mid: string, m: Monster, dmg: number, kx: number, ky: number, knock: number, killer: string, heavy: boolean, proc = true) {
    const sc = this.ms.get(mid);
    if (!sc) return;
    const def = MONSTERS[m.kind as MonsterKind];
    const attacker = killer ? this.state.players.get(killer) : undefined;
    if (attacker?.role === "hero" && this.state.phase === "run") heroStat(this.stats, killer).dmg += Math.max(0, Math.min(dmg, m.hp));
    m.hp -= dmg;
    sc.aggro = true;
    if (proc && attacker?.weapon) this.weaponProc(killer, attacker, mid, m, sc, dmg);
    const vamp = attacker ? perkCount(attacker.perks, "vampire") : 0;
    if (attacker && vamp && attacker.alive && attacker.cursed <= 0) attacker.hp = Math.min(attacker.maxHp, attacker.hp + 2 * vamp);
    if (attacker?.role === "hero" && attacker.gLeech && attacker.alive && attacker.cursed <= 0) attacker.hp = Math.min(attacker.maxHp, attacker.hp + dmg * attacker.gLeech / 100);
    const resist = m.kind === "lair" ? 0 : isBoss(m.kind) ? 0.08 : sc.champ ? 0.2 : m.kind === "brute" || m.kind === "hand" ? 0.35 : m.kind === "scout" ? INVASION.knockResist : 1;
    sc.kbx += kx * knock * resist;
    sc.kby += ky * knock * resist;
    // Les petits monstres sont interrompus, l'ogre seulement par un coup final
    // Un champion n'est interrompu que dans son coup ordinaire, jamais dans son attaque spéciale (toujours annoncée)
    if (sc.champ) {
      if (heavy && m.st === MST.WINDUP && m.atk === BATK.SLAM) { m.st = MST.MOVE; m.stT = 0; sc.stun = 0.3; }
    } else if (m.kind === "hand") {
      // la Main ne lâche sa proie que si les alliés frappent fort (ou d'un coup de pied)
      if (m.sub && dmg > 0) {
        sc.heldDmg = (sc.heldDmg ?? 0) + dmg;
        if (sc.heldDmg >= m.maxHp * GIANT_HAND.grab.freeDmg) this.handRelease(m, sc, "free");
      }
    } else if (!isBoss(m.kind) && (m.kind !== "brute" || heavy)) {
      sc.stun = heavy ? 0.4 : 0.2;
      if (m.st === MST.WINDUP) { m.st = MST.MOVE; m.stT = 0; }
    }
    this.broadcast("fx", {
      t: "hit", x: m.x, y: m.y - def.radius, v: Math.round(dmg), c: heavy ? 1 : 0, o: killer,
      dx: Math.round(kx * 100) / 100, dy: Math.round(ky * 100) / 100,
    });
    if (m.hp > 0) return;
    // Griffes sanglantes : chaque ennemi abattu soigne
    if (attacker?.role === "hero" && attacker.alive && attacker.cursed <= 0 && attacker.relics.includes("bloodclaw")) {
      const v = Math.round(attacker.maxHp * RELIC.bloodclawHeal);
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + v);
      this.broadcast("fx", { t: "heal", id: killer, x: attacker.x, y: attacker.y - 20, v, src: "orb" });
    }

    if (m.kind === "hand") {
      // Main détruite : elle lâche sa proie et remonte, blessée (recharge plus longue)
      if (m.sub) this.handRelease(m, sc, "free");
      this.state.rg.cdHand = Math.max(this.state.rg.cdHand, GIANT_HAND.cdDead);
      this.broadcast("fx", { t: "handdown", x: m.x, y: m.y, by: killer });
      this.tell(`La Main du Maître est repoussée${this.state.players.get(killer)?.name ? ` par ${this.state.players.get(killer)!.name}` : ""} !`, "handdown");
    }
    if (m.kind === "shade" && sc.shadeTmp) {
      // l'Ombre terrassée fuit : l'aube revient aussitôt, et la prochaine nuit se fait attendre
      this.state.rg.cdNight = Math.max(this.state.rg.cdNight, NIGHT.cdDead);
      this.endNight(false);
      const kn = this.state.players.get(killer)?.name;
      this.tell(`L'Ombre est repoussée${kn ? ` par ${kn}` : ""} : la lumière revient.`, "shadedown");
    }
    this.state.monsters.delete(mid);
    this.ms.delete(mid);
    if (mid === this.state.possessId) this.release();
    this.broadcast("fx", { t: "die", x: m.x, y: m.y, k: m.kind, o: killer, tmp: sc.shadeTmp ? 1 : 0 });
    if (m.kind === "grunt") this.corpses.push({ x: m.x, y: m.y, t: NECRO.corpseLife });
    // Passif du Nécromant : le squelette se relève une fois, 3 s plus tard
    if (m.kind === "grunt" && !sc.risen && this.state.phase === "run"
      && this.state.doctrine === "necro" && Math.random() < NECRO_RISE)
      this.risers.push({ x: m.x, y: m.y, t: 3, lair: sc.lair });
    // Némésis vaincue : le héros récupère son dû
    if (m.nem) {
      const victim = this.state.players.get(m.nem);
      this.dropGear(m.x, m.y, this.gear(rollRarity(DROP_WEIGHTS.nemesis), this.itemLevel()));
      this.broadcast("fx", { t: "nemdown", x: m.x, y: m.y, n: m.nemName, id: m.nem, by: killer });
      const kn = this.state.players.get(killer)?.name;
      this.tell(`${m.nemName} tombe${kn ? ` sous les coups de ${kn}` : ""}${victim && kn !== victim.name ? `, qui venge ${victim.name}` : " : vengeance"} !`, "nemdown");
    }
    const killerP = this.state.players.get(killer);
    if (m.kind === "lair") this.broadcast("fx", { t: "lairdown", x: m.x, y: m.y, k: m.sub });
    if (this.state.phase === "run") this.stats.dm.lost += m.kind === "lair" || m.kind === "hand" || isBoss(m.kind) || sc.native ? 0 : 1;
    if (m.kind === "goblin") this.stats.dm.gobLost++;
    if (killerP?.role === "hero" && m.kind === "lair") heroStat(this.stats, killer).lairs++;
    if (sc.champ) {
      this.broadcast("fx", { t: "champdown", x: m.x, y: m.y, k: m.kind });
      if (killerP?.role === "hero") heroStat(this.stats, killer).champs++;
    }
    if (killerP) {
      killerP.kills++;
      this.state.players.forEach((p, id) => {
        const xp = def.xp * (m.elite ? ELITE.xp : 1) * (sc.lair ? LAIR.kidXp : 1) * (m.nem ? NEMESIS.xp : 1) * (m.lv ? unitXp(m.lv) : 1);
        if (p.role === "hero") this.giveXp(id, p, id === killer ? xp : Math.round(xp * HERO.shareXp));
      });
    }
    // La mimique vaincue rend le butin du coffre qu'elle occupait
    const loot = this.mimicLoot.get(mid);
    if (loot) {
      this.mimicLoot.delete(mid);
      this.addChest(m.x, m.y, loot.item, loot.gold);
      return;
    }
    // Un champion vaincu garde toujours un coffre
    if (sc.champ) {
      // gerbe du champion (09/12 : moins d'objets) : 1 rare ou légendaire et 1 commun
      this.dropGear(m.x, m.y, this.gear(rollRarity(DROP_WEIGHTS.nemesis), this.itemLevel()));
      for (let i = 0; i < 1; i++) this.dropGear(m.x + Math.cos(i * 2.1) * 22, m.y + Math.sin(i * 2.1) * 22, this.gear(0, this.itemLevel()));
      return;
    }
    // Les ogres gardent parfois un coffre (le Maître arme aussi les héros en les posant…)
    if (m.kind === "brute" && !sc.lair && Math.random() < LOOT.bruteChest) {
      this.dropGear(m.x, m.y, this.gear(rollRarity(DROP_WEIGHTS.brute), this.itemLevel()));
      return;
    }
    // Orbe de vie : petite récompense immédiate du combat (pas sur les rejetons : la marée en sèmerait partout)
    if (!sc.lair && m.kind !== "lair" && m.kind !== "scout" && m.kind !== "goblin" && Math.random() < GAME.orbChance) {
      const pk = new Pickup();
      pk.kind = "orb"; pk.x = m.x + 8; pk.y = m.y;
      this.state.pickups.set(this.newId("p"), pk);
    }
    if (m.kind === "goblin" && m.load) this.broadcast("fx", { t: "gobspill", x: Math.round(m.x), y: Math.round(m.y) });
    if (m.kind === "lair" || Math.random() < (sc.lair ? LAIR.kidPotion : m.kind === "goblin" ? (m.load ? WELL.potion : 0) : GAME.potionDropChance)) {   // un repaire détruit lâche toujours une potion
      const pk = new Pickup();
      pk.kind = "potion"; pk.x = m.x; pk.y = m.y;
      this.state.pickups.set(this.newId("p"), pk);
    }
  }

  /** Effets des armes rares (puissance × 1 + 0,5 par niveau de forge). */
  weaponProc(hid: string, p: Player, mid: string, m: Monster, sc: MonScratch, dmg: number) {
    const k = effMult(p.wl);
    switch (p.weapon) {
      case "flameblade":
        sc.burnDps = Math.max(sc.burnDps ?? 0, WEAPON.burn.dps * k);
        sc.burnBy = hid;
        m.burn = WEAPON.burn.time;
        break;
      case "frostfang":
        m.frozen = Math.max(m.frozen, WEAPON.frost.slow * k);
        if (!isBoss(m.kind) && m.hp > 0 && Math.random() < WEAPON.frost.freezeChance * k) {
          sc.stun = Math.max(sc.stun, WEAPON.frost.stun);
          if (m.st === MST.WINDUP) { m.st = MST.MOVE; m.stT = 0; }
          this.broadcast("fx", { t: "freeze", x: m.x, y: m.y });
        }
        break;
      case "thunder": {
        const h = this.hs.get(hid);
        if (!h) break;
        if (++h.hitN < WEAPON.thunder.every) break;
        h.hitN = 0;
        this.chainLightning(hid, m.x, m.y, mid, WEAPON.thunder.n, WEAPON.thunder.jump, dmg * WEAPON.thunder.mult * k);
        break;
      }
      case "bloodblade":
        if (p.alive && p.cursed <= 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + dmg * WEAPON.blood.leech * k);
        break;
    }
  }

  /** Éclair qui rebondit de monstre en monstre (le premier exclu). Renvoie le nombre de cibles touchées. */
  chainLightning(owner: string, x: number, y: number, exclude: string, n: number, jump: number, dmg: number, first = jump) {
    const s = this.state;
    const hit = new Set<string>(exclude ? [exclude] : []);
    const pts: number[] = [Math.round(x), Math.round(y)];
    let cx = x, cy = y;
    for (let i = 0; i < n; i++) {
      let best: [string, Monster] | null = null, bd = i === 0 ? first : jump;
      for (const e of s.monsters.entries()) {
        if (hit.has(e[0])) continue;
        const d = Math.hypot(e[1].x - cx, e[1].y - cy);
        if (d < bd && lineOfSight(this.grid!, cx, cy, e[1].x, e[1].y)) { bd = d; best = e; }
      }
      if (!best) break;
      const [mid, m] = best;
      hit.add(mid);
      cx = m.x; cy = m.y;
      pts.push(Math.round(cx), Math.round(cy));
      this.damageMonster(mid, m, dmg, 0, 0, 0, owner, false, false);
    }
    if (pts.length > 2) this.broadcast("fx", { t: "zap", p: pts });
    return pts.length / 2 - 1;
  }

  giveXp(id: string, p: Player, amount: number) {
    p.xp += amount / this.pace;   // progression étalée sur la durée choisie
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext;
      p.level++;
      p.xpNext = xpForLevel(p.level);
      p.maxHp = heroMaxHp(p.cls, p.level, p.hpBonus);
      if (p.alive && p.cursed <= 0) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3);
      p.picks++;   // un point de compétence, dépensé au camp (salle d'entrée, levier actionné) ou pendant la réapparition
      this.broadcast("fx", { t: "lvl", id, l: p.level });
    }
  }

  /** Tire 3 améliorations disponibles (au moins une propre à la classe si possible). */
  rollChoices(p: Player) {
    p.choices.clear();
    const avail = Object.entries(PERKS)
      .filter(([id, d]) => (!d.cls || d.cls === p.cls) && perkCount(p.perks, id) < d.max)
      .map(([id, d]) => ({ id, own: !!d.cls, r: Math.random() }));
    avail.sort((a, b) => a.r - b.r);
    const picked: string[] = [];
    const own = avail.find((a) => a.own);
    if (own) picked.push(own.id);
    for (const a of avail) { if (picked.length >= 3) break; if (!picked.includes(a.id)) picked.push(a.id); }
    p.choices.push(...picked);
  }

  pickPerk(sessionId: string, id: unknown) {
    const p = this.state.players.get(sessionId);
    if (!p || p.role !== "hero" || p.picks <= 0 || typeof id !== "string") return;
    if (this.state.phase !== "run" && this.state.phase !== "prep") return;
    const d = PERKS[id];
    if (!d || (d.cls && d.cls !== p.cls) || perkCount(p.perks, id) >= d.max) return;
    if (!this.inCamp(p)) return;
    p.perks.set(id, perkCount(p.perks, id) + 1);
    switch (id) {
      case "vigor": p.hpBonus += 20; p.maxHp = heroMaxHp(p.cls, p.level, p.hpBonus); if (p.alive) p.hp += 20; break;
      case "might": p.dmgMult += 0.15; break;
      case "swift": p.speed += Math.round(classOf(p.cls).speed * 0.08); break;
    }
    p.picks--;
    this.broadcast("fx", { t: "perk", id: sessionId, n: PERKS[id].name });
  }

  /** Camp (à la LoL) : salle d'entrée, abords d'un levier actionné, réapparition en cours, ou préparation. */
  inCamp(p: Player) {
    const s = this.state;
    if (s.phase === "prep" || !p.alive) return true;
    const er = s.entranceRoom;
    if (er.length === 4 && tileInRect(Math.floor(p.x / TILE), Math.floor(p.y / TILE), { x: er[0], y: er[1], w: er[2], h: er[3] } as any, 1)) return true;
    let ok = false;
    s.features.forEach((f) => { if (f.kind === "lever" && f.v >= 2 && Math.hypot(p.x - f.x, p.y - f.y) < CAMP.leverRadius) ok = true; });
    return ok;
  }

  /** Héros-bot : dépense un point au hasard parmi les compétences permises (au camp seulement). */
  botPerk(id: string) {
    const p = this.state.players.get(id);
    if (!p || p.picks <= 0 || !this.inCamp(p)) return;
    const avail = Object.entries(PERKS).filter(([k, d]) => (!d.cls || d.cls === p.cls) && perkCount(p.perks, k) < d.max).map(([k]) => k);
    if (avail.length) this.pickPerk(id, pick(avail));
  }

  /** Inflige des dégâts à un héros. L'esquive (dash) et l'invulnérabilité les annulent. */
  /** Messages du fil d'événements réservés au Maître (ce que ses pièges et sa main ont fait). */
  dmSend(type: string, msg: unknown) {
    for (const c of this.clients) if (this.state.players.get(c.sessionId)?.role === "dm") c.send(type, msg);
  }

  /** src : ce qui frappe (nom du monstre, du piège…), pour le fil d'événements. */
  damageHero(id: string, p: Player, dmg: number, kx: number, ky: number, knock: number, src = "") {
    if (!p.alive || p.invuln > 0 || p.dashT > 0) return false;
    // Égide : le coup est entièrement bloqué, puis le bouclier se recharge
    if (dmg > 0 && p.ward <= 0 && p.relics.includes("aegis")) {
      p.ward = RELIC.aegisCd;
      p.invuln = HERO.hurtInvuln;
      this.broadcast("fx", { t: "block", id, x: p.x, y: p.y });
      return false;
    }
    dmg *= 1 - 0.15 * perkCount(p.perks, "bulwark");
    dmg *= 1 - (p.gArmor ?? 0) / 100;
    if (p.cursed > 0) dmg *= SPELLS.curse.mult;
    if (p.role === "hero") { this.dmXp(Math.min(dmg, p.hp) * DM_PROG.xpDmg); this.stats.dm.dmg += Math.max(0, Math.min(dmg, p.hp)); }
    p.hp -= dmg;
    p.invuln = HERO.hurtInvuln;
    p.kbx += kx * knock;
    p.kby += ky * knock;
    this.broadcast("fx", { t: "hurt", id, x: p.x, y: p.y - 16, v: Math.round(dmg), kx: Math.round(kx * 100) / 100, ky: Math.round(ky * 100) / 100 });
    if (p.role === "hero" && dmg >= 1 && DM_FEED_SRC.has(src)) this.dmSend("feed", { k: "hit", s: src, n: p.name, v: Math.round(dmg), x: Math.round(p.x), y: Math.round(p.y) });
    if (p.hp <= 0) {
      // Plume de phénix : se relève sur place, une seule fois
      const ph = p.relics.indexOf("phoenix");
      if (ph >= 0) {
        p.relics.splice(ph, 1);
        // le plastron reste porté, mais son effet est consommé (il ne revient pas en le rééquipant)
        p.gear.forEach((e, gi) => { const g = decodeGear(e); if (g?.leg === "phoenix") { g.u = 1; p.gear[gi] = encodeGear(g); } });
        p.hp = p.maxHp * RELIC.phoenixHp; p.invuln = RELIC.phoenixInvuln; p.cursed = 0;
        this.broadcast("fx", { t: "phoenix", id, x: p.x, y: p.y });
        return true;
      }
      p.hp = 0; p.alive = false; p.respawn = p.role === "ally" ? 2.5 : respawnFor(p.level);
      p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0; p.dashT = 0; p.cursed = 0; p.frozen = 0; p.held = 0;
      this.broadcast("fx", { t: "down", id, x: p.x, y: p.y });
      if (p.role === "hero") this.broadcast("feed", { k: "ko", n: p.name, s: src, x: Math.round(p.x), y: Math.round(p.y) });
      // Chaque héros abattu nourrit le Maître
      if (p.role === "hero") {
        const s = this.state, v = DM_T.soul(s.dmTalents);
        s.mana = Math.min(s.manaMax, s.mana + v);
        s.gold += MERCHANT.goldPerKo;   // le marchand des ombres paie chaque héros abattu
        this.dmXp(DM_PROG.xpKo);
        s.dmKos++;
        heroStat(this.stats, id).downs++; this.journal.downs.push(Math.round(this.elapsed));
        { const src = (this.curMid && s.monsters.get(this.curMid)?.kind) || "piège/sort"; this.journal.deathsBy[src] = (this.journal.deathsBy[src] ?? 0) + 1; }
        // où et de quoi : [s, tuile x, tuile y, source nommée] (carte des morts pour l'équilibrage)
        this.journal.downsAt.push([Math.round(this.elapsed), Math.floor(p.x / TILE), Math.floor(p.y / TILE), src || "?"]);
        this.deathAt.set(p, { x: p.x, y: p.y }); this.walkBack.delete(p);
        if (this.curMid) this.makeNemesis(id, p, this.curMid);
        this.broadcast("fx", { t: "soul", x: p.x, y: p.y, v });
      }
    }
    return true;
  }

  updateFlow(dt: number) {
    this.flowTimer -= dt;
    if (this.flowTimer > 0 || !this.grid) return;
    this.flowTimer = 0.2;
    const src: { tx: number; ty: number }[] = [];
    const entr = this.dungeon?.rooms[this.dungeon.entrance];
    this.state.players.forEach((p) => {
      const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
      // un héros réfugié dans la salle d'entrée ne laisse pas de piste aux monstres
      if ((p.role === "hero" || p.role === "ally") && p.alive && !(entr && tileInRect(tx, ty, entr))) src.push({ tx, ty });
    });
    bfs(this.grid, src, this.flow);
  }

  /** Direction à suivre depuis (x, y) en descendant le champ de distances. */
  flowDir(x: number, y: number, flow = this.flow, g = this.grid!): number | null {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    let best = flow[ty * g.w + tx];
    if (best < 0) return null;
    let bx = -1, by = -1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = tx + dx, ny = ty + dy;
        if (!g.isFloor(nx, ny)) continue;
        if (dx && dy && (!g.isFloor(tx + dx, ty) || !g.isFloor(tx, ty + dy))) continue;
        const v = flow[ny * g.w + nx];
        if (v >= 0 && v < best) { best = v; bx = nx; by = ny; }
      }
    if (bx < 0) return null;
    return Math.atan2((by + 0.5) * TILE - y, (bx + 0.5) * TILE - x);
  }

  updateMonsters(dt: number) {
    const s = this.state, g = this.grid!;
    // Cibles des monstres : héros et chevaliers libérés
    const heroes: [string, Player][] = [];
    s.players.forEach((p, id) => { if ((p.role === "hero" || p.role === "ally") && p.alive) heroes.push([id, p]); });
    const list = [...s.monsters.entries()];
    const huntR = this.gatesOpen ? 999 : LAIR.hunt[lairTier(s.dmLevel)];   // assaut final : toute la horde converge
    const entr = this.dungeon?.rooms[this.dungeon.entrance];
    let prey: Player | null = null;
    for (const [, h] of heroes) if (h.role === "hero" && h.cursed > 0) prey = h;
    const refuge = new Set<Player>();
    if (entr) for (const [, h] of heroes) if (tileInRect(Math.floor(h.x / TILE), Math.floor(h.y / TILE), entr)) refuge.add(h);

    for (const [mid, m] of list) {
      this.curMid = mid;
      const sc = this.ms.get(mid);
      if (!sc) continue;
      const def = MONSTERS[m.kind as MonsterKind];
      // Brûlure : dégâts regroupés toutes les 0,5 s
      if (m.burn > 0) {
        m.burn = Math.max(0, m.burn - dt);
        sc.burnAcc = (sc.burnAcc ?? 0) + (sc.burnDps ?? 0) * dt;
        sc.burnT = (sc.burnT ?? 0.5) - dt;
        if (sc.burnT <= 0 || m.burn <= 0) {
          sc.burnT = 0.5;
          const d = sc.burnAcc; sc.burnAcc = 0;
          if (m.burn <= 0) sc.burnDps = 0;
          if (d > 0) this.damageMonster(mid, m, d, 0, 0, 0, sc.burnBy ?? "", false, false);
          if (!s.monsters.has(mid)) continue;
        }
      }
      sc.stun -= dt;
      sc.atkCd -= dt;
      if (m.down > 0) m.down = Math.max(0, m.down - dt);
      if (m.frozen > 0) m.frozen = Math.max(0, m.frozen - dt);
      if (m.haste > 0) m.haste = Math.max(0, m.haste - dt);
      const speed = def.speed * (m.frozen > 0 ? SKILLS.slowFactor : 1) * (m.haste > 0 ? HAND.slapSpeed : 1) * (m.cry > 0 ? WARCRY.speed : 1)
        * (!isBoss(m.kind) && g.terrainAt(m.x, m.y) === WATER ? TERRAIN.waterSlow : 1);   // vision C13 : l'eau ralentit aussi les monstres

      if (m.kind === "lair") { sc.kbx = sc.kby = 0; continue; }   // immobile : ni IA ni recul
      if (m.kind === "hand") { this.updateHand(mid, m, sc, dt, heroes); continue; }
      if (m.kind === "goblin") { this.updateGoblin(mid, m, sc, def, dt, speed, heroes); continue; }
      let target: Player | null = null, td = Infinity;
      for (const [, h] of heroes) {
        if (sc.lair && refuge.has(h)) continue;   // les rejetons perdent la trace des héros réfugiés dans la salle d'entrée
        const d = Math.hypot(h.x - m.x, h.y - m.y);
        if (d < td) { td = d; target = h; }
      }
      // Proie marquée par le Maître : les monstres alentour la prennent en chasse (Malédiction et Horde réunies)
      if (prey && !isBoss(m.kind) && m.kind !== "scout" && !(sc.lair && refuge.has(prey))) {
        const d = Math.hypot(prey.x - m.x, prey.y - m.y);
        if (d < SPELLS.curse.hunt) { target = prey; td = d; sc.aggro = true; }
      }
      if (!sc.aggro && target && td < def.aggro && lineOfSight(g, m.x, m.y, target.x, target.y)) sc.aggro = true;
      // Rejeton d'un repaire : part chasser les héros quand ils sont à portée de chemin (plus loin à chaque rang)
      if (!sc.aggro && sc.lair && huntR > 0) {
        const f = this.flow[Math.floor(m.y / TILE) * g.w + Math.floor(m.x / TILE)];
        if (f >= 0 && f <= huntR) sc.aggro = true;
      }

      let vx = 0, vy = 0;
      if (m.kind === "scout") {
        // Pillard : file vers la porte, sans se battre ; la barricade le ralentit
        if (Math.hypot(m.x - s.exitX, m.y - s.exitY) < INVASION.escapeR) { this.escape(mid, m); continue; }
        const slow = Math.hypot(m.x - s.exitX, m.y - s.exitY) < INVASION.barricadeR ? 1 - (1 - INVASION.barricadeSlow) * s.barricade : 1;
        if (s.possessed && s.possessId === mid) [vx, vy] = this.pilotMinion(m, sc, def, dt, speed * slow, heroes);
        else {
          const dir = this.flowDir(m.x, m.y, this.exitFlow) ?? Math.atan2(s.exitY - m.y, s.exitX - m.x);
          const sp = speed * slow;   // un coup ne l'arrête pas : seuls le recul, le gel et la barricade le freinent
          m.dir = dir; vx = Math.cos(dir) * sp; vy = Math.sin(dir) * sp;
        }
      } else if (s.possessed && s.possessId === mid && !isBoss(m.kind)) [vx, vy] = this.pilotMinion(m, sc, def, dt, speed, heroes);
      else if (isBoss(m.kind)) [vx, vy] = this.bossAI(m, sc, def, dt, heroes, target, td);
      else if (sc.champ) [vx, vy] = this.champAI(mid, m, sc, def, dt, target, td, speed, heroes);
      else if (sc.lair && !target && sc.aggro && sc.stun <= 0) {
        // plus personne à chasser (tous au refuge) : le rejeton rentre vers les repaires
        if (m.st !== MST.MOVE) { m.st = MST.MOVE; m.stT = 0; }
        const f = this.lairFlow[Math.floor(m.y / TILE) * g.w + Math.floor(m.x / TILE)];
        const dir = f > 2 ? this.flowDir(m.x, m.y, this.lairFlow) : null;
        if (dir !== null) { m.dir = dir; vx = Math.cos(dir) * speed * 0.7; vy = Math.sin(dir) * speed * 0.7; }
      }
      else if (target && sc.aggro && sc.stun <= 0) {
        const ang = Math.atan2(target.y - m.y, target.x - m.x);
        if (m.st === MST.WINDUP) {
          m.stT -= dt;
          if (m.stT <= 0) this.monsterStrike(m, sc, def, heroes);
        } else if (m.st === MST.RECOVER) {
          m.stT -= dt;
          if (m.stT <= 0) m.st = MST.MOVE;
        } else {
          m.dir = ang;
          const los = lineOfSight(g, m.x, m.y, target.x, target.y);
          let move: number | null = null;
          if (m.kind === "necro") {
            if (los && td < 3.5 * TILE) move = ang + Math.PI;            // fuit les héros
            else if (td < def.range) {
              if (sc.atkCd <= 0) { m.st = MST.WINDUP; m.stT = def.windup; this.broadcast("fx", { t: "cast", x: m.x, y: m.y }); }
            } else move = this.pathDir(m, target, td, los);
          } else if (m.kind === "archer") {
            if (los && td < 3 * TILE) move = ang + Math.PI;              // garde ses distances
            else if (los && td < def.range) {
              if (sc.atkCd <= 0) { m.st = MST.WINDUP; m.stT = def.windup; sc.lock = ang; }
            } else move = this.pathDir(m, target, td, los);
          } else {
            const reach = def.range + def.radius + HERO.radius * 0.5;
            if (td < reach) {
              if (sc.atkCd <= 0) { m.st = MST.WINDUP; m.stT = def.windup; sc.lock = ang; }
            } else move = this.pathDir(m, target, td, los);
          }
          if (move !== null) { vx = Math.cos(move) * speed; vy = Math.sin(move) * speed; }
        }
      }

      vx += sc.kbx; vy += sc.kby;
      // renversé par un coup de pied et poussé au bord d'un gouffre : il y tombe (jamais un champion ni un boss)
      if (m.down > 0 && sc.kickBy && Math.hypot(sc.kbx, sc.kby) > 120) {
        const kb = Math.hypot(sc.kbx, sc.kby), ux = sc.kbx / kb, uy = sc.kby / kb, r = def.radius + 4;
        if (g.tileAt(Math.floor((m.x + ux * r) / TILE), Math.floor((m.y + uy * r) / TILE)) === CHASM) {
          const fx = m.x + ux * (r + 6), fy = m.y + uy * (r + 6);
          this.broadcast("fx", { t: "mchasm", x: Math.round(fx), y: Math.round(fy), k: m.kind, d: Math.round(m.dir * 100) / 100 });
          const by = sc.kickBy;
          this.damageMonster(mid, m, m.hp + 1, ux, uy, 0, by, true);
          continue;
        }
      }
      if (m.down <= 0) sc.kickBy = undefined;
      const damp = Math.max(0, 1 - 8 * dt);
      sc.kbx *= damp; sc.kby *= damp;
      const p = moveCircle(g, m.x, m.y, vx * dt, vy * dt, def.radius);
      m.x = p.x; m.y = p.y;
    }

    // Séparation monstres / monstres et monstres / héros
    for (let i = 0; i < list.length; i++) {
      const [, a] = list[i];
      if (!s.monsters.has(list[i][0]) || a.kind === "lair" || a.kind === "goblin") continue;
      const ra = MONSTERS[a.kind as MonsterKind].radius;
      for (let j = i + 1; j < list.length; j++) {
        const [, b] = list[j];
        if (b.kind === "lair" || b.kind === "goblin") continue;
        const rb = MONSTERS[b.kind as MonsterKind].radius;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const overlap = ra + rb - d;
        if (overlap > 0) {
          const ux = dx / d, uy = dy / d, push = overlap / 2;
          let pa = moveCircle(g, a.x, a.y, -ux * push, -uy * push, ra); a.x = pa.x; a.y = pa.y;
          let pb = moveCircle(g, b.x, b.y, ux * push, uy * push, rb); b.x = pb.x; b.y = pb.y;
        }
      }
      if (a.kind === "scout") continue;   // les pillards se faufilent entre les jambes des héros
      for (const [, h] of heroes) {
        const dx = a.x - h.x, dy = a.y - h.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const overlap = ra + HERO.radius - d;
        if (overlap > 0) {
          const pa = moveCircle(g, a.x, a.y, (dx / d) * overlap, (dy / d) * overlap, ra);
          a.x = pa.x; a.y = pa.y;
        }
      }
    }
    // La salle d'entrée est un refuge pour les héros qui se relèvent : la marée des repaires s'arrête à son seuil
    if (entr) for (const [mid, m] of list) {
      const sc = this.ms.get(mid);
      if (!sc?.lair || !s.monsters.has(mid)) continue;
      if (tileInRect(Math.floor(m.x / TILE), Math.floor(m.y / TILE), entr)) {
        if (sc.ox !== undefined) { m.x = sc.ox; m.y = sc.oy!; }
        sc.kbx = sc.kby = 0;
      } else { sc.ox = m.x; sc.oy = m.y; }
    }
    this.curMid = "";
  }

  /** Le nécromancien relève les squelettes tombés à portée, sinon en invoque un. */
  necroRaise(m: Monster, lair?: string) {
    const s = this.state;
    const tag = (id: string) => { const k = this.ms.get(id); if (k && lair) k.lair = lair; };   // un squelette relevé par un rejeton reste un rejeton
    let raised = 0;
    this.corpses.sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
    for (const c of this.corpses) {
      if (raised >= NECRO.raiseMax || s.monsters.size >= GAME.maxMonsters) break;
      if (Math.hypot(c.x - m.x, c.y - m.y) > NECRO.raiseRange) break;
      c.t = 0;
      tag(this.spawnMonster("grunt", c.x, c.y, true));
      this.broadcast("fx", { t: "raise", x: c.x, y: c.y, fx: m.x, fy: m.y });
      raised++;
    }
    this.corpses = this.corpses.filter((c) => c.t > 0);
    if (raised === 0 && s.monsters.size < GAME.maxMonsters) {
      // pas de corps : invoque un squelette à côté de lui
      for (let k = 0; k < 8; k++) {
        const a = Math.random() * Math.PI * 2;
        const x = m.x + Math.cos(a) * 30, y = m.y + Math.sin(a) * 30;
        if (this.grid!.circleHitsWall(x, y, MONSTERS.grunt.radius)) continue;
        tag(this.spawnMonster("grunt", x, y, true));
        this.broadcast("fx", { t: "raise", x, y, fx: m.x, fy: m.y });
        break;
      }
    }
  }

  pathDir(m: Monster, target: Player, td: number, los: boolean) {
    if (los && td < 4 * TILE && lineOfWalk(this.grid!, m.x, m.y, target.x, target.y)) return Math.atan2(target.y - m.y, target.x - m.x);
    return this.flowDir(m.x, m.y) ?? Math.atan2(target.y - m.y, target.x - m.x);
  }

  monsterStrike(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], heroes: [string, Player][]) {
    m.st = MST.RECOVER;
    m.stT = def.recover;
    if (m.kind === "necro") { this.necroRaise(m, sc.lair); sc.atkCd = NECRO.castCd; return; }
    if (m.kind === "archer") {
      this.spawnMonsterProj("e_arrow", m.x, m.y, sc.lock, ARROW.speed, ARROW.life, this.monDmg(m, def.dmg), 140);
      sc.atkCd = 0.4;
      return;
    }
    sc.atkCd = 0.25;
    this.broadcast("fx", { t: "slam", x: m.x, y: m.y, r: sc.lock, k: m.kind });
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > def.range + def.radius + HERO.radius) continue;
      const a = Math.atan2(h.y - m.y, h.x - m.x);
      if (angDiff(a, sc.lock) > Math.PI * 0.42 && d > def.radius + HERO.radius + 4) continue;
      this.damageHero(hid, h, this.monDmg(m, def.dmg), Math.cos(a), Math.sin(a), def.knock, mName(m));
    }
  }

  updateProjectiles(dt: number) {
    const s = this.state, g = this.grid!;
    for (const [id, pr] of [...s.projectiles.entries()]) {
      const sc = this.ps.get(id);
      if (!sc) continue;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt;
      sc.life -= dt;
      const l = Math.hypot(pr.vx, pr.vy) || 1;
      const ux = pr.vx / l, uy = pr.vy / l;
      let dead = sc.life <= 0;
      const hitWall = !g.isClearAt(pr.x, pr.y);   // les projectiles passent au-dessus des gouffres

      if (sc.team === "m") {
        dead ||= hitWall;
        if (!dead) s.players.forEach((h, hid) => {
          if (dead || (h.role !== "hero" && h.role !== "ally") || !h.alive || h.dashT > 0) return;
          if (Math.hypot(h.x - pr.x, h.y - pr.y) < HERO.radius + ARROW.radius) {
            this.damageHero(hid, h, sc.dmg, ux, uy, sc.knock, "Tir ennemi");
            dead = true;
          }
        });
      } else {
        const r = (HERO_PROJ as Record<string, { radius: number }>)[pr.kind]?.radius ?? HERO_PROJ.h_arrow.radius;
        let impact = hitWall || dead;
        if (!impact) {
          for (const [mid, m] of [...s.monsters.entries()]) {
            if (sc.hits.has(mid) || Math.hypot(m.x - pr.x, m.y - pr.y) >= MONSTERS[m.kind as MonsterKind].radius + r) continue;
            sc.hits.add(mid);
            if (pr.kind !== "fire") this.damageMonster(mid, m, sc.dmg, ux, uy, sc.knock, sc.owner, false);
            if (sc.pierce > 0) { sc.pierce--; continue; }   // flèche perçante : continue sa course
            impact = true;
            break;
          }
        }
        if (!impact) for (const [oid, o] of this.foes(sc.owner)) {
          if (sc.hits.has(oid) || Math.abs((o.z ?? 0) - (sc.z ?? 0)) > 40) continue;
          const hr = o.pose ? 9 : HERO.radius;
          if (Math.hypot(o.x - pr.x, o.y - pr.y) >= hr + r) continue;
          sc.hits.add(oid);
          if (pr.kind !== "fire") this.pvpHit(sc.owner, oid, o, sc.dmg, ux, uy, sc.knock, pr.kind === "h_power");
          if (sc.pierce > 0) { sc.pierce--; continue; }
          impact = true;
          break;
        }
        if (!impact && Math.hypot(s.heart.x - pr.x, s.heart.y - pr.y) < GAME.heartRadius + r) {
          if (pr.kind !== "fire") this.damageHeart(sc.dmg, false, sc.owner);
          impact = true;
        }
        // objets du décor : la flèche (ou la boule de feu) les brise
        if (!impact) for (const [oid, o] of [...s.props.entries()]) {
          if (o.st !== 0 || Math.hypot(o.x - pr.x, o.y - pr.y) >= (BREAK.radius[o.kind] ?? 12) + r) continue;
          if (pr.kind !== "fire") this.hitProp(oid, o, sc.owner);
          impact = sc.pierce <= 0;
          break;
        }
        if (impact && pr.kind === "fire") this.explodeFire(pr.x - ux * 6, pr.y - uy * 6, sc.dmg, sc.knock, sc.owner);
        dead = impact;
      }
      if (dead) {
        if (sc.web) this.addWeb(pr.x - ux * 8, pr.y - uy * 8);
        s.projectiles.delete(id); this.ps.delete(id);
      }
    }
  }

  /** Projectile ennemi (flèche, âme de la Liche, boule de toile). */
  spawnMonsterProj(kind: string, x: number, y: number, ang: number, speed: number, life: number, dmg: number, knock: number, web = false) {
    const id = this.newId("a");
    const pr = new Projectile();
    pr.kind = kind;
    pr.x = x + Math.cos(ang) * 16; pr.y = y + Math.sin(ang) * 16;
    pr.vx = Math.cos(ang) * speed; pr.vy = Math.sin(ang) * speed;
    this.state.projectiles.set(id, pr);
    this.ps.set(id, { life, dmg, team: "m", owner: "", knock, pierce: 0, hits: new Set(), web });
  }

  addWeb(x: number, y: number) {
    if (!this.grid!.isFloorAt(x, y)) return;
    const z = new Zone();
    z.kind = "web"; z.x = x; z.y = y; z.r = SPIDER.web.radius; z.t = SPIDER.web.life;
    this.state.zones.set(this.newId("z"), z);
    this.broadcast("fx", { t: "web", x, y });
  }

  /** Toiles : ralentissent les héros qui les traversent (l'esquive passe au travers). */
  updateZones(dt: number) {
    const s = this.state;
    for (const [id, z] of [...s.zones.entries()]) {
      z.t -= dt;
      if (z.t <= 0) { s.zones.delete(id); continue; }
      s.players.forEach((p) => {
        if (p.role === "hero" && p.alive && p.dashT <= 0 && Math.hypot(p.x - z.x, p.y - z.y) < z.r) p.slow = Math.max(p.slow, 0.3);
      });
    }
  }

  /** Tous les leviers sont actionnés : les grilles de la chambre du cœur se lèvent. */
  openGates() {
    if (!this.grid || !this.dungeon || this.gatesOpen) return;
    this.gatesOpen = true;
    this.state.assault = true;
    this.tell("Les trois leviers sont actionnés : les grilles du cœur se lèvent.", "gates");
    for (const g of this.dungeon.gates) this.grid.tiles[g.i] = g.t;
    this.state.tiles = this.grid.toString();
    this.flowTimer = 0;
    const hc = roomCenter(this.dungeon.rooms[this.dungeon.heartRoom]);
    this.broadcast("fx", { t: "gates", x: (hc.tx + 0.5) * TILE, y: (hc.ty + 0.5) * TILE });
  }

  /** Fontaine de soin et autel du pacte. */
  updateFeatures(dt: number) {
    const s = this.state;
    s.features.forEach((f, fid) => {
      if (f.kind === "lever" && f.lock) {
        // porte scellée : un héros qui la touche l'ouvre avec une clé, sinon on lui dit où en trouver
        const doors = this.leverDoors.get(fid);
        if (!doors) { f.lock = 0; return; }
        const W = this.grid!.w;
        s.players.forEach((p, hid) => {
          if (!f.lock || p.role !== "hero" || !p.alive) return;
          const near = doors.some((x) => Math.hypot(p.x - (x.i % W + 0.5) * TILE, p.y - (Math.floor(x.i / W) + 0.5) * TILE) < KEYS.door);
          if (!near) return;
          if (s.rg.keys <= 0) { this.hint(hid, "door", "Porte du levier verrouillée : il faut une clé. Les clés brillent en cyan, gardées par des champions."); return; }
          s.rg.keys--;
          this.unseal(fid);
          this.tell(`${p.name} ouvre la porte scellée d'un levier.`, "unlock");
        });
        return;
      }
      if (f.kind === "lever" && f.v >= 2) this.leverAfter(f, fid, dt);
      else if (f.kind === "lever" && f.v < 2) {
        // Levier : un héros (ou plusieurs, plus vite) reste à côté ; la progression retombe s'il s'en va
        const L = ROOMS.lever;
        let n = 0;
        s.players.forEach((p) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < L.radius) n++; });
        f.v = n ? Math.min(1, f.v + (dt / L.activate) * (1 + 0.5 * (n - 1))) : Math.max(0, f.v - dt * 0.3);
        if (f.v >= 1 && this.leverPaid.has(fid)) {
          // levier saboté puis relancé : pas de nouvelle récompense, mais la réapparition y revient
          f.v = 2; f.chain = 0;
          let done = 0, total = 0;
          s.features.forEach((o) => { if (o.kind === "lever") { total++; if (o.v >= 2) done++; } });
          this.broadcast("fx", { t: "lever", x: f.x, y: f.y, n: done, of: total });
          this.lastLever = { x: f.x, y: f.y };
          this.tell(`Les héros relancent le levier saboté : ${done}/${total}.`, "lever");
          if (done === total) this.openGates();
        } else if (f.v >= 1) {
          f.v = 2;
          this.leverPaid.add(fid);
          s.players.forEach((p, id) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < L.radius) heroStat(this.stats, id).levers++; });
          let done = 0, total = 0;
          s.features.forEach((o) => { if (o.kind === "lever") { total++; if (o.v >= 2) done++; } });
          this.broadcast("fx", { t: "lever", x: f.x, y: f.y, n: done, of: total });
          this.lastLever = { x: f.x, y: f.y };
          this.journal.levers.push(Math.round(this.elapsed));
          { const names: string[] = []; s.players.forEach((p) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < L.radius) names.push(p.name); });
            this.tell(`${names.join(" et ") || "Les héros"} actionne${names.length > 1 ? "nt" : ""} le levier ${done}/${total}.`, "lever"); }
          // Reconstruction : le Maître touche de quoi riposter
          s.mana = Math.min(s.manaMax, s.mana + GAME.leverRefund * GAME.goldToMana);
          // Chaque levier est un palier : un point de compétence pour tous les héros (le levier est un camp où le dépenser)
          s.players.forEach((p) => { if (p.role === "hero") p.picks += HERO.leverPerk; });
          // vision C3-B : le levier ouvre son raccourci (un mur qui s'effondre vers l'entrée ou le cœur)
          const sc = this.shortcuts.find((x) => this.dungeon!.rooms[x.room].x === f.rx && this.dungeon!.rooms[x.room].y === f.ry);
          if (sc) {
            for (const i of sc.tiles) this.grid!.tiles[i] = FLOOR;
            s.tiles = this.grid!.toString(); this.flowTimer = 0;
            const mid = sc.tiles[sc.tiles.length >> 1], gw = this.grid!.w;
            this.broadcast("fx", { t: "shortcut", x: (mid % gw + 0.5) * TILE, y: (Math.floor(mid / gw) + 0.5) * TILE, n: sc.tiles.length });
            this.shortcuts = this.shortcuts.filter((x) => x !== sc);
          }
          if (done === total) this.openGates();
        }
      } else if (f.kind === "fountain") {
        const F = ROOMS.fountain;
        f.v = Math.min(F.capacity, f.v + F.refill * dt);
        s.players.forEach((p, id) => {
          if (p.role !== "hero" || !p.alive || p.cursed > 0 || p.hp >= p.maxHp || f.v <= 0) return;
          if (Math.hypot(p.x - f.x, p.y - f.y) > F.radius) return;
          const heal = Math.min(F.heal * dt, f.v, p.maxHp - p.hp);
          p.hp += heal; f.v -= heal;
          const acc = (this.healAcc.get(id) ?? 0) + heal;
          if (acc >= 8) { this.broadcast("fx", { t: "heal", id, x: p.x, y: p.y - 20, v: Math.round(acc), src: "fountain" }); this.healAcc.set(id, 0); }
          else this.healAcc.set(id, acc);
        });
      } else if (f.kind === "altar" && f.v === 0) {
        // Épreuve (vision I9) : un héros reste 1 s sur l'autel, une meute d'élite surgit autour
        s.players.forEach((p, id) => {
          if (f.v !== 0) return;
          const on = p.role === "hero" && p.alive && Math.hypot(p.x - f.x, p.y - f.y) < ROOMS.altar.radius;
          const t = on ? (this.altarT.get(id) ?? 0) + dt : 0;
          this.altarT.set(id, t);
          if (t >= TRIAL.activate) this.startTrial(fid, f, p.name);
        });
      }
    });
  }

  explodeFire(x: number, y: number, dmg: number, knock: number, owner: string) {
    const s = this.state;
    const caster = s.players.get(owner);
    const R = splashRadius(caster?.perks);
    const chill = caster ? perkCount(caster.perks, "icefire") > 0 : false;
    this.broadcast("fx", { t: "boom", x, y, r: R });
    for (const [mid, m] of [...s.monsters.entries()]) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d > R + MONSTERS[m.kind as MonsterKind].radius) continue;
      const a = Math.atan2(m.y - y, m.x - x);
      this.damageMonster(mid, m, dmg, Math.cos(a), Math.sin(a), knock, owner, false);
      if (chill && s.monsters.has(mid)) m.frozen = Math.max(m.frozen, 1.5);
    }
    for (const [oid, o] of this.foes(owner)) {
      const d = Math.hypot(o.x - x, o.y - y);
      if (d > R + HERO.radius) continue;
      const a = Math.atan2(o.y - y, o.x - x);
      // dégâts pleins au centre, moitié au bord de l'explosion
      this.pvpHit(owner, oid, o, dmg * (1 - 0.5 * Math.min(1, d / (R + HERO.radius))), Math.cos(a), Math.sin(a), knock, false, "Boule de feu");
      if (chill && o.alive) o.slow = Math.max(o.slow, 1.5);
    }
    if (Math.hypot(s.heart.x - x, s.heart.y - y) < R + GAME.heartRadius) this.damageHeart(dmg, false, owner);
    for (const [oid, o] of [...s.props.entries()]) if (o.st === 0 && Math.hypot(o.x - x, o.y - y) < R + (BREAK.radius[o.kind] ?? 12)) this.hitProp(oid, o, owner);
  }

  updateTraps(dt: number) {
    const s = this.state;
    s.traps.forEach((t, id) => {
      const sc = this.ts.get(id)!;
      const def = TRAPS[t.kind as keyof typeof TRAPS];
      if (t.kind === "flames") return this.updateFlames(t, sc, dt);
      if (t.kind === "pit") return this.updatePit(id, t, sc, dt);
      if (t.st === TST.IDLE) {
        let triggered = false;
        s.players.forEach((h) => {
          if (h.role === "hero" && h.alive && Math.hypot(h.x - t.x, h.y - t.y) < def.trigger + HERO.radius) triggered = true;
        });
        if (triggered) { t.st = TST.ARMING; sc.t = def.arm; }
        return;
      }
      sc.t -= dt;
      if (t.st === TST.ARMING && sc.t <= 0) {
        t.st = TST.ACTIVE; sc.t = def.active; sc.hit.clear();
        this.broadcast("fx", { t: "spikes", x: t.x, y: t.y });
      } else if (t.st === TST.ACTIVE) {
        s.players.forEach((h, hid) => {
          if (h.role !== "hero" || sc.hit.has(hid)) return;
          if (Math.hypot(h.x - t.x, h.y - t.y) < def.radius + HERO.radius) {
            if (this.damageHero(hid, h, def.dmg * DM_T.trapDmg(s.dmTalents), 0, 0, 0, "Pointes")) sc.hit.add(hid);
          }
        });
        for (const [mid, m] of [...s.monsters.entries()]) {
          if (sc.hit.has(mid)) continue;
          if (Math.hypot(m.x - t.x, m.y - t.y) < def.radius + MONSTERS[m.kind as MonsterKind].radius) {
            sc.hit.add(mid);
            this.damageMonster(mid, m, def.dmg, 0, 0, 0, "", false);
          }
        }
        if (sc.t <= 0) { t.st = TST.COOLDOWN; sc.t = def.cooldown; }
      } else if (t.st === TST.COOLDOWN && sc.t <= 0) {
        t.st = TST.IDLE;
      }
    });
  }

  /** Mur de flammes : repos → crépitement (avertissement) → flammes → repos… en boucle. */
  updateFlames(t: Trap, sc: TrapScratch, dt: number) {
    const def = TRAPS.flames;
    sc.t -= dt;
    if (t.st === TST.IDLE || t.st === TST.COOLDOWN) {
      if (sc.t <= 0) { t.st = TST.ARMING; sc.t = def.arm; }
    } else if (t.st === TST.ARMING) {
      if (sc.t <= 0) { t.st = TST.ACTIVE; sc.t = def.active; sc.tick = 0; this.broadcast("fx", { t: "flame", x: t.x, y: t.y }); }
    } else if (t.st === TST.ACTIVE) {
      sc.tick -= dt;
      if (sc.tick <= 0) {
        sc.tick = FLAMES.tick;
        const hx = t.dir === 0 ? FLAMES.halfLen : FLAMES.halfWidth;
        const hy = t.dir === 0 ? FLAMES.halfWidth : FLAMES.halfLen;
        this.state.players.forEach((h, hid) => {
          if (h.role !== "hero" || !h.alive) return;
          if (Math.abs(h.x - t.x) < hx + HERO.radius * 0.6 && Math.abs(h.y - t.y) < hy + HERO.radius * 0.6)
            this.damageHero(hid, h, def.dmg * DM_T.trapDmg(this.state.dmTalents), 0, 0, 0, "Mur de flammes");
        });
      }
      if (sc.t <= 0) { t.st = TST.COOLDOWN; sc.t = def.cooldown; }
    }
  }

  /** Trappe : à usage unique, renvoie le héros à l'entrée. L'esquive passe au-dessus. */
  updatePit(id: string, t: Trap, sc: TrapScratch, dt: number) {
    const s = this.state, def = TRAPS.pit;
    const over = (h: Player, r: number) => h.role === "hero" && h.alive && h.dashT <= 0 && Math.hypot(h.x - t.x, h.y - t.y) < r;
    if (t.st === TST.IDLE) {
      let trig = false;
      s.players.forEach((h) => { if (over(h, def.trigger + HERO.radius * 0.5)) trig = true; });
      if (trig) { t.st = TST.ARMING; sc.t = def.arm; this.broadcast("fx", { t: "pitcreak", x: t.x, y: t.y }); }
      return;
    }
    sc.t -= dt;
    if (t.st === TST.ARMING && sc.t <= 0) {
      t.st = TST.ACTIVE; sc.t = def.active;
      s.players.forEach((h, hid) => {
        if (!over(h, def.radius + HERO.radius * 0.5)) return;
        this.broadcast("fx", { t: "fall", id: hid, x: h.x, y: h.y });
        this.dmSend("feed", { k: "pit", n: h.name, x: Math.round(h.x), y: Math.round(h.y) });
        const fallDmg = Math.min(def.dmg * DM_T.trapDmg(s.dmTalents), h.hp - 1);
        h.hp -= fallDmg;
        this.dmXp(Math.max(0, fallDmg) * DM_PROG.xpDmg);
        if (h.hp <= 1) h.hp = 1;                          // la chute seule ne met pas K.O.
        h.x = s.entranceX; h.y = s.entranceY;
        h.kbx = 0; h.kby = 0; h.vx = 0; h.vy = 0; h.dashT = 0; h.invuln = 1;
        this.broadcast("fx", { t: "respawn", x: h.x, y: h.y });
      });
    } else if (t.st === TST.ACTIVE && sc.t <= 0) {
      s.traps.delete(id);
      this.ts.delete(id);
    }
  }

  updatePickups() {
    const s = this.state;
    s.players.forEach((h, hid) => {
      if (h.role !== "hero" || !h.alive) return;
      for (const [pid, pk] of [...s.pickups.entries()]) {
        if (Math.hypot(h.x - pk.x, h.y - pk.y) > 24) continue;
        if (pk.kind === "potion") {
          if (h.hp >= h.maxHp || h.cursed > 0) continue;
          h.hp = Math.min(h.maxHp, h.hp + 50);
          this.broadcast("fx", { t: "item", id: hid, k: "potion", x: pk.x, y: pk.y });
        } else if (pk.kind === "orb") {
          if (h.hp >= h.maxHp || h.cursed > 0) continue;
          const v = Math.round(h.maxHp * GAME.orbHeal);
          h.hp = Math.min(h.maxHp, h.hp + v);
          this.broadcast("fx", { t: "heal", id: hid, x: h.x, y: h.y - 20, v, src: "orb" });
        } else if (this.mimics.has(pid)) {
          this.wakeMimic(pid, pk, hid, h);
          continue;
        } else if (pk.kind === "key") {
          // clé (09/12, plus de coffre) : retenue sur son socle par un sceau tant que ses gardiens sont debout
          const guards = this.vaults.get(pid);
          if (guards && [...guards].some((id) => { const m = s.monsters.get(id); return !!m && Math.hypot(m.x - pk.x, m.y - pk.y) < KEYS.sealR; })) { this.hint(hid, "vault", "Clé scellée : abattez d'abord ses gardiens."); continue; }
          s.pickups.delete(pid); this.vaults.delete(pid);
          s.rg.keys++;
          heroStat(this.stats, hid).chests++;
          this.broadcast("fx", { t: "key", id: hid, x: pk.x, y: pk.y, n: s.rg.keys });
          this.tell(`${h.name} prend une clé : elle ouvre la porte d'un levier.`, "key");
          continue;
        } else {
          if (pk.kind === "item") {
            // objet au sol : équipé d'office si l'emplacement est vide, sinon il attend un appui long sur F
            const g = decodeGear(pk.data);
            if (!g || !canEquip(g, h.cls) || decodeGear(h.gear[slotIndex(g.s)])) continue;
            s.pickups.delete(pid);
                    this.equipGear(hid, h, g, pk.x, pk.y);
            continue;
          }
          // coffre : il s'ouvre et lâche son objet (tiré maintenant, à la mesure de l'avancée de la partie)
          let item = this.chestItems.get(pid) ?? this.gear(rollRarity(pk.kind === "chest_gold" ? DROP_WEIGHTS.gold : DROP_WEIGHTS.chest), this.itemLevel(), undefined, h.cls);
          // une arme posée d'avance va à la classe de celui qui ouvre
          if (item !== "potion" && item.s === "weapon" && !canEquip(item, h.cls)) item = this.gear(item.r, item.il, "weapon", h.cls);
          heroStat(this.stats, hid).chests++;
          this.chestItems.delete(pid);
          s.pickups.delete(pid);
          if (item === "potion") { h.hp = Math.min(h.maxHp, h.hp + 50); this.broadcast("fx", { t: "item", id: hid, k: "potion", x: pk.x, y: pk.y }); continue; }
          this.broadcast("fx", { t: "open", id: hid, x: pk.x, y: pk.y, r: item.r });
          this.dropGear(pk.x, pk.y, item);
          continue;
        }
        s.pickups.delete(pid);
      }
    });
  }

  /** Lave : brûle les héros qui y posent le pied (l'esquive la franchit sans dommage). */
  updateTerrain(dt: number) {
    if (!this.grid || this.dungeon?.biome !== "furnace") return;
    this.state.players.forEach((h, id) => {
      const sc = this.hs.get(id);
      if (h.role !== "hero" || !sc) return;
      if (!h.alive || h.dashT > 0 || this.grid!.terrainAt(h.x, h.y) !== LAVA) { sc.lavaT = 0; return; }
      sc.lavaT = (sc.lavaT ?? 0) - dt;
      if (sc.lavaT > 0) return;
      sc.lavaT = TERRAIN.lavaTick;
      // la brûlure passe même pendant l'invulnérabilité d'un coup reçu, et n'en accorde pas
      const inv = h.invuln;
      h.invuln = 0;
      this.damageHero(id, h, TERRAIN.lavaDmg, 0, 0, 0, "Lave");
      if (h.alive) h.invuln = inv;
      this.broadcast("fx", { t: "burn", id, x: h.x, y: h.y });
    });
  }

  /** Les coffres piégés tressaillent de temps en temps : c'est l'indice laissé aux héros attentifs. */
  updateMimics(dt: number) {
    for (const [pid, t] of this.mimics) {
      const pk = this.state.pickups.get(pid);
      if (!pk) { this.mimics.delete(pid); this.sendMimics(); continue; }
      if (t - dt > 0) { this.mimics.set(pid, t - dt); continue; }
      this.mimics.set(pid, MIMIC.twitchMin + Math.random() * (MIMIC.twitchMax - MIMIC.twitchMin));
      this.broadcast("fx", { t: "twitch", id: pid, x: pk.x, y: pk.y });
    }
  }

  /** Un héros ouvre un coffre piégé : la mimique mord, puis se bat ; elle rendra le butin à sa mort. */
  wakeMimic(pid: string, pk: Pickup, hid: string, h: Player) {
    const s = this.state;
    const item = this.chestItems.get(pid) ?? null;
    const gold = pk.kind === "chest_gold";
    const x = pk.x, y = pk.y;
    this.chestItems.delete(pid); this.mimics.delete(pid); s.pickups.delete(pid);
    const mid = this.spawnMonster("mimic", x, y, true);
    const sc = this.ms.get(mid);
    if (sc) sc.stun = 0.35;
    this.mimicLoot.set(mid, { item, gold });
    const d = Math.hypot(h.x - x, h.y - y) || 1, hp0 = h.hp;
    this.damageHero(hid, h, MIMIC.bite, (h.x - x) / d, (h.y - y) / d, MIMIC.biteKnock, "Mimique");
    this.broadcast("fx", { t: "mimic", x, y, id: hid, b: h.hp < hp0 ? 1 : 0 });
    this.sendMimics();
  }

  applyItem(h: Player, item: ItemKind) {
    switch (item) {
      case "blade": h.dmgBonus += 5; break;
      case "trollheart": h.hpBonus += 25; h.maxHp = heroMaxHp(h.cls, h.level, h.hpBonus); h.hp += 25; break;
      case "boots": h.speed += 12; break;
      case "potion": h.hp = Math.min(h.maxHp, h.hp + 50); break;
      default: {
        const def = ITEMS[item];
        if (def.slot === "weapon") h.weapon = item;     // remplace l'arme précédente (le niveau de forge reste)
        else if (def.slot === "relic") {
          if (!h.relics.includes(item)) h.relics.push(item);
          else h.hp = Math.min(h.maxHp, h.hp + 50);     // doublon : se change en potion
        }
      }
    }
  }

  // ── Attaques du boss incarné (R, T, Y) ───────────────────────
  bossOrder(k: unknown, x: number, y: number, err: (m: string) => void) {
    const s = this.state, g = this.grid!;
    if (s.phase !== "run") return;
    if (!this.bossAlive()) return err("Le boss dort encore.");
    // simplification du 07/12 : les attaques du boss ne se commandent qu'en l'incarnant (E)
    if (!s.possessed || s.possessId !== this.bossId) return err("Incarne ton boss (E) pour lancer ses attaques.");
    const i = Number(k);
    if (i !== 0 && i !== 1 && i !== 2) return;
    const m = s.monsters.get(this.bossId)!, sc = this.ms.get(this.bossId)!;
    const kind = m.kind as "boss" | "lich" | "spider" | "shade";
    const O = BOSS_ORDERS[kind][i];
    const key = `cdOrder${i}` as "cdOrder0" | "cdOrder1" | "cdOrder2";
    if (s[key] > 0) return err(`${O.name} : pas encore prêt.`);
    if (m.st !== MST.MOVE) return err("Le boss est déjà en pleine attaque.");
    const d = Math.hypot(x - m.x, y - m.y);
    if (i !== 2 && kind !== "lich" && d > BOSS_ORDER_RANGE) return err("Trop loin du boss.");
    if (kind === "lich" && i === 1) {
      if (d > BOSS_ORDER_RANGE * 1.2) return err("Trop loin du boss.");
      if (!g.isFloorAt(x, y) || g.circleHitsWall(x, y, MONSTERS.lich.radius)) return err("Il faut viser un sol dégagé.");
    }
    if (!this.pay(O.cost, false)) return err("Pas assez de mana.");
    s[key] = O.cd;
    const ang = Math.atan2(y - m.y, x - m.x);
    const def = MONSTERS[kind];
    const windup = (atk: number, t: number) => {
      m.st = MST.WINDUP; m.atk = atk; m.stT = t; sc.lock = ang; m.dir = ang; sc.order = true;
      this.broadcast("fx", { t: "bossWind", k: atk, x: m.x, y: m.y });
    };
    if (i === 2) {
      const sk: MonsterKind = kind === "spider" ? "spiderling" : "grunt";
      this.summonAround(m, sk, kind === "spider" ? 4 : 3, kind === "spider" ? "brood" : "raise");
    } else if (kind === "shade") {
      if (i === 0) { windup(BATK.LEAP, NIGHT.pounce.windup); sc.pounceCd = NIGHT.pounce.cd; this.broadcast("fx", { t: "shadewind", x: Math.round(m.x), y: Math.round(m.y), k: 1 }); }
      else windup(BATK.NOVA, BOSS.nova.windup);
    } else if (kind === "boss") {
      if (i === 0) windup(BATK.CHARGE, BOSS.charge.windup);
      else windup(BATK.NOVA, BOSS.nova.windup);
    } else if (kind === "lich") {
      if (i === 0) windup(BATK.VOLLEY, def.windup);
      else { m.ax = x; m.ay = y; windup(BATK.BLINK, LICH.blink.windup); }
    } else {
      if (i === 0) {
        const L = SPIDER.leap, dd = Math.min(d, L.maxDist);
        m.ax = m.x + Math.cos(ang) * dd; m.ay = m.y + Math.sin(ang) * dd;
        windup(BATK.LEAP, L.windup);
      } else { m.ax = x; m.ay = y; windup(BATK.WEB, SPIDER.web.windup); }
    }
    this.broadcast("fx", { t: "order", k: i, bk: kind, x, y, n: O.name });
  }

  // ── Invocations autour d'un monstre ─────────────────────────

  summonAround(m: Monster, kind: MonsterKind, n: number, fx: "raise" | "brood") {
    const s = this.state, g = this.grid!;
    for (let i = 0, tries = 0; i < n && tries < 20 && s.monsters.size < GAME.maxMonsters; tries++) {
      const a = Math.random() * Math.PI * 2, x = m.x + Math.cos(a) * 48, y = m.y + Math.sin(a) * 48;
      if (g.circleHitsWall(x, y, MONSTERS[kind].radius)) continue;
      this.spawnMonster(kind, x, y, true);
      this.broadcast("fx", { t: fx, x, y, fx: m.x, fy: m.y });
      i++;
    }
  }

  // ── Progression du Maître ────────────────────────────────────
  // ═══════════════════ Vision, étape 2 : « le Maître règne jusqu'au bout » ═══════════════════

  /** Récit de la partie : moments marquants (écran de fin). */
  tell(text: string, k = "") {
    this.story.push({ t: Math.round(this.elapsed), k, text });
    if (this.story.length > 40) this.story.shift();
  }

  // ── C9 · Siège du cœur ──────────────────────────────────────
  updateSiege(dt: number) {
    const s = this.state, h = s.heart;
    s.rg.heartShield = Math.max(0, s.rg.heartShield - dt);
    if (s.rg.collapse > 0) {
      s.rg.collapse = Math.max(0, s.rg.collapse - dt);
      if (s.rg.collapse <= 0) this.reopenGates();
    }
    if (!this.gatesOpen && s.rg.collapse <= 0) return;
    // nouveau palier franchi ?
    const step = s.rg.siegeStep;
    if (step < SIEGE.at.length && s.rg.siege.length === 0 && h.hp <= h.maxHp * SIEGE.at[step] + 0.5) {
      s.rg.siegeStep++;
      s.rg.siege.clear();
      // une défense ne sert qu'une fois : le cœur ne reste pas intouchable de palier en palier (tendu jusqu'au bout)
      const ids = SIEGE_IDS.filter((k) => !this.siegeUsed.has(k));
      if (!ids.length) return;
      s.rg.siege.push(...ids);
      s.rg.siegeT = SIEGE.choose;
      this.broadcast("fx", { t: "siege", n: s.rg.siegeStep });
    }
    if (s.rg.siege.length) {
      s.rg.siegeT -= dt;
      if (s.rg.siegeT <= 0) this.applySiege(s.rg.siege[0] as SiegeKind);
    }
  }

  pickSiege(c: Client, k: unknown) {
    const s = this.state;
    if (s.players.get(c.sessionId)?.role !== "dm" || s.phase !== "run") return;
    if (typeof k !== "string" || !s.rg.siege.includes(k)) return;
    this.applySiege(k as SiegeKind);
  }

  applySiege(k: SiegeKind) {
    const s = this.state;
    s.rg.siege.clear(); s.rg.siegeT = 0;
    this.siegeUsed.add(k);
    const heroes: [string, Player][] = [];
    s.players.forEach((p, id) => { if (p.role === "hero" && p.alive) heroes.push([id, p]); });
    if (k === "boss") {
      if (!this.bossWoken) this.wakeBoss();
      else s.rg.heartShield = SIEGE.shield;
    } else if (k === "collapse") {
      this.closeGates();
      s.rg.collapse = SIEGE.collapse;
    } else if (k === "horde") {
      // deux meutes de squelettes surgissent près des héros (à distance d'assaut), et toutes les marées sont lâchées
      const n = packSize(this.countRole("hero")) * SIEGE.hordeMult;
      const pts = this.hordeSpots(heroes, n);
      pts.forEach((pt, i) => this.burrows.push({ x: pt.x, y: pt.y, t: i * INVASION.stagger, rush: true }));
      if (pts.length) this.broadcast("fx", { t: "wave", x: pts[0].x, y: pts[0].y, n: pts.length, r: 1 });
      this.releaseTide();
    }
    this.broadcast("fx", { t: "siegepick", k, n: SIEGE.info[k].name });
    this.tell(`Siège, palier ${s.rg.siegeStep} : le Maître choisit « ${SIEGE.info[k].name} ».`, "siege");
  }

  /** Points de sortie d'une horde : du sol à distance d'assaut des héros, hors de leur vue directe si possible. */
  hordeSpots(heroes: [string, Player][], n: number) {
    const out: { x: number; y: number }[] = [];
    const g = this.grid!;
    if (!heroes.length) return out;
    for (let k = 0; k < 200 && out.length < Math.ceil(n / 3); k++) {
      const [, h] = heroes[k % heroes.length];
      const a = Math.random() * Math.PI * 2, r = ASSAULT.placeDist + Math.random() * 3 * TILE;
      const x = h.x + Math.cos(a) * r, y = h.y + Math.sin(a) * r;
      if (!g.isFloorAt(x, y) || g.circleHitsWall(x, y, 14)) continue;
      if (heroes.some(([, o]) => Math.hypot(o.x - x, o.y - y) < ASSAULT.placeDist)) continue;
      out.push({ x, y });
    }
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < n && out.length; i++) pts.push(out[i % out.length]);
    return pts;
  }

  /** Effondrement : les grilles du cœur retombent (sauf sous un héros ou un monstre). */
  closeGates() {
    if (!this.grid || !this.dungeon) return;
    const s = this.state, g = this.grid;
    const busy = (i: number) => {
      const x = ((i % g.w) + 0.5) * TILE, y = (Math.floor(i / g.w) + 0.5) * TILE;
      let b = false;
      s.players.forEach((p) => { if (p.alive && Math.abs(p.x - x) < TILE * 0.5 + HERO.radius && Math.abs(p.y - y) < TILE * 0.5 + HERO.radius) b = true; });
      s.monsters.forEach((m) => { if (Math.abs(m.x - x) < TILE && Math.abs(m.y - y) < TILE) b = true; });
      return b;
    };
    for (const gt of this.dungeon.gates) if (!busy(gt.i)) g.tiles[gt.i] = GATE;
    this.gatesOpen = false;
    s.assault = false;
    s.tiles = g.toString();
    this.flowTimer = 0;
    const hc = roomCenter(this.dungeon.rooms[this.dungeon.heartRoom]);
    this.broadcast("fx", { t: "collapse", x: (hc.tx + 0.5) * TILE, y: (hc.ty + 0.5) * TILE, d: SIEGE.collapse });
  }

  reopenGates() {
    if (!this.grid || !this.dungeon) return;
    for (const gt of this.dungeon.gates) this.grid.tiles[gt.i] = gt.t;
    this.gatesOpen = true;
    this.state.assault = true;
    this.state.tiles = this.grid.toString();
    this.flowTimer = 0;
    const hc = roomCenter(this.dungeon.rooms[this.dungeon.heartRoom]);
    this.broadcast("fx", { t: "gates", x: (hc.tx + 0.5) * TILE, y: (hc.ty + 0.5) * TILE });
  }

  // ── C7 · Marées ─────────────────────────────────────────────
  updateTides(dt: number) {
    const s = this.state;
    const prev = s.rg.tideT;
    s.rg.tideT -= dt * (this.gatesOpen ? 1 / ASSAULT.every : 1);
    // grondement 2 s avant chaque marée : les héros l'entendent venir (marées automatiques, rien à gérer pour le Maître)
    if (prev > TIDE.warn && s.rg.tideT <= TIDE.warn) this.broadcast("fx", { t: "rumble" });
    if (s.rg.tideT > 0) return;
    s.rg.tideT = TIDE.every;
    this.releaseTide();
  }

  /** Une marée : chaque repaire produit d'un coup ce qu'il aurait produit en 40 s (plus si des marées étaient retenues). */
  releaseTide() {
    const s = this.state;
    const tier = lairTier(s.dmLevel);
    const kids = new Map<string, number>();
    this.ms.forEach((sc) => { if (sc.lair) kids.set(sc.lair, (kids.get(sc.lair) ?? 0) + 1); });
    let total = 0;
    s.monsters.forEach((m, id) => {
      if (m.kind !== "lair" || !isLairKind(m.sub)) return;
      const def = LAIR_KINDS[m.sub];
      // vision C12 : au vestibule, un repaire reste au rang I ; aux abords du cœur, il produit 25 % de plus
      const ring = this.ringAt(m.x, m.y), lt = ring === 0 ? Math.min(tier, SHAPE.ringLairTier) : tier;
      const nest = (this.annexAt(m.x, m.y)?.kind === "nest" ? ANNEX.nest : 1) * (ring === 2 ? SHAPE.ringNearProd : 1);
      const per = Math.max(1, Math.round((TIDE.every / (def.every * LAIR.every[lt])) * LAIR.burst[lt] / 2 * nest));
      const cap = Math.round(lairCap(m.sub, lt) * nest);
      let alive = kids.get(id) ?? 0, made = 0;
      for (let i = 0; i < per && alive < cap && s.monsters.size < GAME.maxMonsters; i++) {
        this.spawnKid(m, id, lt);
        alive++; made++;
      }
      if (made) { this.broadcast("fx", { t: "nest", x: m.x, y: m.y, n: made, k: m.sub }); this.dmXp(LAIR.xpSpawn * made); total += made; }
    });
    this.broadcast("fx", { t: "tide", n: total });
  }

  spawnKid(m: Monster, lairId: string, tier: number) {
    const s = this.state, k = m.sub as keyof typeof LAIR_KINDS;
    let x = m.x, y = m.y;
    for (let j = 0; j < 8; j++) {
      const a = Math.random() * Math.PI * 2, r = 18 + Math.random() * 20;
      const nx = m.x + Math.cos(a) * r, ny = m.y + Math.sin(a) * r;
      if (!this.grid!.circleHitsWall(nx, ny, MONSTERS[k].radius)) { x = nx; y = ny; break; }
    }
    const mid = this.spawnMonster(k, x, y, false, true);
    this.stats.dm.born++;
    const ksc = this.ms.get(mid)!;
    ksc.lair = lairId; ksc.stun = 0.5;
    const mo = s.monsters.get(mid)!;
    if (Math.random() < DM_T.elite(s.dmTalents) + LAIR.elite[tier]) { mo.elite = true; mo.hp = mo.maxHp = Math.round(mo.maxHp * ELITE.hp); }
    return mid;
  }

  // ═══════════════════ Vision, étape 3 : « le donjon a une forme » ═══════════════════

  /** Anneau d'une position : 0 vestibule, 1 carrefours, 2 abords du cœur. */
  ringAt(x: number, y: number) {
    const g = this.grid;
    if (!g || !this.rings.length) return 1;
    return Math.max(0, this.rings[Math.floor(y / TILE) * g.w + Math.floor(x / TILE)] ?? 1);
  }

  /** Niches secrètes : un héros collé au mur qui sonne creux l'ouvre ; on l'entend d'un peu plus loin. */
  updateSecrets(dt: number) {
    const s = this.state, g = this.grid!;
    for (const sc of this.secrets) {
      if (sc.open) continue;
      const di = sc.door[0], dx = ((di % g.w) + 0.5) * TILE, dy = (Math.floor(di / g.w) + 0.5) * TILE;
      let near = false;
      s.players.forEach((p, id) => {
        if (p.role !== "hero" || !p.alive) return;
        const d = Math.hypot(p.x - dx, p.y - dy);
        if (d < 3 * TILE && !sc.hinted.has(id)) { sc.hinted.add(id); this.broadcast("fx", { t: "hollow", id, x: dx, y: dy }); }
        if (d < TILE * 0.5 + HERO.radius + 6) near = true;
      });
      sc.t = near ? sc.t + dt : Math.max(0, sc.t - dt);
      if (sc.t < SHAPE.secretOpen) continue;
      sc.open = true;
      for (const i of sc.door) g.tiles[i] = FLOOR;
      s.tiles = g.toString(); this.flowTimer = 0;
      this.addChest((sc.tx + 0.5) * TILE, (sc.ty + 0.5) * TILE, this.gear(rollRarity(DROP_WEIGHTS.gold), this.itemLevel()), true);
      this.broadcast("fx", { t: "secret", x: dx, y: dy });
      this.tell("Un mur s'effondre : une niche secrète !", "secret");
    }
  }

  /** Écluses (Égouts) : un clic de la main du Maître inonde le tronçon de couloir quelques secondes. */
  openSluice(id: unknown, err: (m: string) => void) {
    const s = this.state;
    const z = typeof id === "string" ? s.sluices.get(id) : undefined;
    if (!z) return err("Vise une écluse.");
    if (s.phase !== "run") return err("Les écluses s'ouvrent une fois les portes ouvertes.");
    if (z.down > 0) return;
    if (z.cd > 0) return err(`Écluse prête dans ${Math.ceil(z.cd)} s.`);
    const g = this.grid!;
    for (const i of z.tiles.split(",").map(Number)) if (g.tiles[i] === FLOOR) g.tiles[i] = WATER;
    s.tiles = g.toString();
    z.down = SHAPE.sluiceOn; z.cd = SHAPE.sluiceCd;
    this.broadcast("fx", { t: "sluice", x: z.x, y: z.y });
    this.handFx(z.x, z.y, "cast");
  }

  updateSluices(dt: number) {
    const s = this.state, g = this.grid!, d = this.dungeon!;
    s.sluices.forEach((z) => {
      if (z.cd > 0) z.cd = Math.max(0, z.cd - dt);
      if (z.down <= 0) return;
      z.down -= dt;
      if (z.down > 0) return;
      z.down = 0;
      // l'eau se retire : le sol d'origine revient (les canaux du lieu restent de l'eau)
      const plan = d.tiles;
      for (const i of z.tiles.split(",").map(Number)) if (g.tiles[i] === WATER && plan[i] === FLOOR) g.tiles[i] = FLOOR;
      s.tiles = g.toString();
      this.broadcast("fx", { t: "sluiceoff", x: z.x, y: z.y });
    });
  }

  /** Épreuve : la meute d'élite surgit en cercle autour de l'autel. */
  startTrial(fid: string, f: Feature, who: string) {
    const s = this.state;
    f.v = 1;
    const n = TRIAL.pack + TRIAL.perHero * this.countRole("hero");
    const kinds: MonsterKind[] = ["brute", "archer", "grunt", "grunt", "archer", "necro"];
    const mids = new Set<string>();
    for (let i = 0, tries = 0; i < n && tries < 80; tries++) {
      const rr = TRIAL.ring * (tries < 20 ? 1 : tries < 50 ? 0.7 : 0.45);
      const a = (i / n) * Math.PI * 2 + tries * 0.37, x = f.x + Math.cos(a) * rr, y = f.y + Math.sin(a) * rr;
      const k = kinds[i % kinds.length];
      if (!this.grid!.isFloorAt(x, y) || this.grid!.circleHitsWall(x, y, MONSTERS[k].radius)) continue;
      const mid = this.spawnMonster(k, x, y, true, true);
      const mo = s.monsters.get(mid)!;
      mo.elite = true; mo.hp = mo.maxHp = Math.round(mo.maxHp * ELITE.hp);
      const sc = this.ms.get(mid); if (sc) sc.aggro = true;
      mids.add(mid); i++;
    }
    this.trial = { fid, mids, t: TRIAL.time };
    this.broadcast("fx", { t: "trial", x: f.x, y: f.y, n: mids.size, d: TRIAL.time });
    this.tell(`${who} éveille l'Épreuve : ${mids.size} monstres d'élite surgissent.`, "trial");
  }

  updateTrial(dt: number) {
    const tr = this.trial;
    if (!tr) return;
    const s = this.state, f = s.features.get(tr.fid);
    if (!f) { this.trial = null; return; }
    for (const id of [...tr.mids]) if (!s.monsters.has(id)) tr.mids.delete(id);
    tr.t -= dt;
    f.v = 1 + Math.max(0, tr.t) / TRIAL.time * 0.99;   // 1 → 2 : temps restant (affichage)
    if (tr.mids.size === 0) {
      // réussie : un objet rare (simplification du 07/12 : plus de choix « un sur deux » à expliquer)
      f.v = 2; this.trial = null;
      this.dropGear(f.x, f.y + 40, this.gear(TRIAL.rarity, this.itemLevel() + 1));
      this.broadcast("fx", { t: "trialwin", x: f.x, y: f.y });
      this.tell("Épreuve remportée : un objet rare.", "trial");
    } else if (tr.t <= 0) {
      f.v = 2; this.trial = null;
      this.broadcast("fx", { t: "trialfail", x: f.x, y: f.y });
      this.tell("Épreuve manquée : la meute est toujours là.", "trial");
    }
  }

  // ── C6 · Territoire ─────────────────────────────────────────
  annexAt(x: number, y: number) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    let found: Annex | null = null;
    this.state.annexes.forEach((a) => { if (a.v < 2 && tx >= a.rx && tx < a.rx + a.rw && ty >= a.ry && ty < a.ry + a.rh) found = a; });
    return found as Annex | null;
  }

  annexCost(_k: AnnexKind, prep: boolean) {
    return prep ? ANNEX.prepCost : ANNEX.cost;
  }

  placeAnnex(_k: unknown, tx: number, ty: number, isPrep: boolean, err: (m: string) => void) {
    const s = this.state, d = this.dungeon!;
    const k: AnnexKind = "nest";   // une seule sorte de salle annexée
    const ri = d.rooms.findIndex((r) => tileInRect(tx, ty, r));
    if (ri < 0) return err("Vise une salle (pas un couloir).");
    if (ri === d.entrance || ri === d.heartRoom) return err("Ni la salle d'entrée ni la chambre du cœur.");
    if (d.special.some((sp) => sp.room === ri)) return err("Cette salle a déjà une fonction (levier, fontaine, trésor…).");
    const r = d.rooms[ri];
    let taken = false, n = 0;
    s.annexes.forEach((a) => { if (a.v < 2) n++; if (a.rx === r.x && a.ry === r.y) taken = true; });
    if (taken) return err("Salle déjà annexée.");
    if (n >= ANNEX.max) return err(`Pas plus de ${ANNEX.max} salles annexées.`);
    if (!this.pay(this.annexCost(k, isPrep), isPrep)) return err(isPrep ? "Pas assez d'or." : "Pas assez de mana.");
    const c = roomCenter(r);
    const a = new Annex();
    a.kind = k; a.x = (c.tx + 0.5) * TILE; a.y = (c.ty + 0.5) * TILE; a.rx = r.x; a.ry = r.y; a.rw = r.w; a.rh = r.h;
    s.annexes.set(this.newId("x"), a);
    this.broadcast("fx", { t: "annex", x: a.x, y: a.y, k });
    this.handFx(a.x, a.y, "place");
    if (!isPrep) this.tell(`Le Maître annexe une salle : ${ANNEX.info[k].name}.`, "annex");
  }

  updateAnnexes(dt: number) {
    const s = this.state;
    s.annexes.forEach((a, id) => {
      if (a.v >= 2) return;
      if (a.v < 2) s.mana = Math.min(s.manaMax, s.mana + ANNEX.altarMana * dt);
      // purification : salle vidée de ses monstres (les repaires comptent), un héros sur l'autel
      let foes = 0;
      s.monsters.forEach((m) => {
        const tx = Math.floor(m.x / TILE), ty = Math.floor(m.y / TILE);
        if (!isBoss(m.kind) && tx >= a.rx && tx < a.rx + a.rw && ty >= a.ry && ty < a.ry + a.rh) foes++;
      });
      let on = 0, who = "";
      s.players.forEach((p, pid) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - a.x, p.y - a.y) < ANNEX.radius) { on++; who = pid; } });
      a.v = foes === 0 && on ? Math.min(1, a.v + (dt / ANNEX.purify) * (1 + 0.5 * (on - 1))) : Math.max(0, a.v - dt * 0.3);
      if (a.v >= 1) {
        a.v = 2;
        this.addChest(a.x, a.y + 20, this.gear(rollRarity(DROP_WEIGHTS.gold), this.itemLevel()), true);
        this.broadcast("fx", { t: "purify", x: a.x, y: a.y, k: a.kind });
        const hn = s.players.get(who)?.name ?? "Les héros";
        this.tell(`${hn} purifie le ${ANNEX.info[a.kind as AnnexKind].name.toLowerCase()} du Maître.`, "purify");
      }
    });
    // relèvements (Ossuaire, passif du Nécromant)
    for (const r of this.risers) r.t -= dt;
    const due = this.risers.filter((r) => r.t <= 0);
    if (due.length) {
      this.risers = this.risers.filter((r) => r.t > 0);
      for (const r of due) {
        if (s.monsters.size >= GAME.maxMonsters) break;
        const mid = this.spawnMonster("grunt", r.x, r.y, true, true);
        const sc = this.ms.get(mid); if (sc) { sc.risen = true; if (r.lair) sc.lair = r.lair; }
        this.broadcast("fx", { t: "raise", x: r.x, y: r.y, fx: r.x, fy: r.y - 20 });
      }
    }
  }

  // ── C13-B · Herses ──────────────────────────────────────────
  placeHerse(tx: number, ty: number, err: (m: string) => void) {
    const s = this.state, g = this.grid!, d = this.dungeon!;
    if (s.phase !== "prep") return err("Les herses se posent pendant la préparation.");
    if (s.herses.size >= HERSE.max) return err(`Pas plus de ${HERSE.max} herses.`);
    // seulement sur un seuil désigné par le générateur (passage étroit au débouché d'une salle)
    let pick: { t: number[] } | null = null, bd = 2.2;
    for (const c of d.chokes) { const dd = Math.hypot(c.tx + 0.5 - (tx + 0.5), c.ty + 0.5 - (ty + 0.5)); if (dd < bd) { bd = dd; pick = { t: c.tiles }; } }
    if (!pick) return err("Vise un seuil marqué (passage étroit à l'entrée d'une salle).");
    if (pick.t.some((i) => this.herseTiles.has(i))) return err("Il y a déjà une herse ici.");
    if (pick.t.some((i) => d.gates.some((gt) => gt.i === i))) return err("Pas sur les grilles du cœur.");
    // jamais sans détour : toutes les cases encore atteignables depuis l'entrée
    const test = new Grid(g.w, g.h, g.tiles.slice());
    for (const i of [...this.herseTiles, ...pick.t]) test.tiles[i] = WALL;
    for (const gt of d.gates) test.tiles[gt.i] = gt.t;
    for (const sc of this.secrets) for (const i of sc.door) test.tiles[i] = FLOOR;   // niches secrètes : comptées comme ouvertes
    const flow = new Int32Array(g.w * g.h);
    const ec = roomCenter(d.rooms[d.entrance]);
    bfs(test, [ec], flow);
    for (let i = 0; i < g.tiles.length; i++) if (test.isFloor(i % g.w, Math.floor(i / g.w)) && flow[i] < 0) return err("Cette herse couperait le donjon en deux : il faut laisser un détour.");
    if (!this.pay(this.dmCost(HERSE.prepCost), true)) return err("Pas assez d'or.");
    const hz = new Herse();
    const xs = pick.t.map((i) => i % g.w), ys = pick.t.map((i) => Math.floor(i / g.w));
    hz.x = ((Math.min(...xs) + Math.max(...xs)) / 2 + 0.5) * TILE; hz.y = ((Math.min(...ys) + Math.max(...ys)) / 2 + 0.5) * TILE;
    const one = pick.t.length === 1 && g.tileAt(xs[0], ys[0] - 1) === WALL && g.tileAt(xs[0], ys[0] + 1) === WALL;
    hz.tiles = pick.t.join(","); hz.vert = pick.t.length > 1 ? xs.every((x) => x === xs[0]) : one;
    for (const i of pick.t) { this.herseTiles.add(i); this.herseOrig.set(i, g.tiles[i]); }
    s.herses.set(this.newId("h"), hz);
    this.broadcast("fx", { t: "herseset", x: hz.x, y: hz.y });
    this.handFx(hz.x, hz.y, "place");
  }

  lowerHerse(id: unknown, err: (m: string) => void) {
    const s = this.state;
    const hz = typeof id === "string" ? s.herses.get(id) : undefined;
    if (!hz) return err("Vise une de tes herses.");
    if (s.phase !== "run") return err("Les herses s'abaissent une fois les portes ouvertes.");
    if (hz.down > 0 || hz.warn > 0) return;
    if (hz.cd > 0) return err(`Herse prête dans ${Math.ceil(hz.cd)} s.`);
    hz.warn = HERSE.warn;
    this.broadcast("fx", { t: "hersewarn", x: hz.x, y: hz.y, d: HERSE.warn });
    this.handFx(hz.x, hz.y, "cast");
  }

  updateHerses(dt: number) {
    const s = this.state, g = this.grid!;
    let changed = false;
    s.herses.forEach((hz) => {
      const tiles = hz.tiles.split(",").map(Number);
      if (hz.warn > 0) {
        hz.warn -= dt;
        if (hz.warn <= 0) {
          hz.warn = 0; hz.down = HERSE.down; changed = true;
          for (const i of tiles) g.tiles[i] = GATE;
          // ce qui se trouve sous la herse est repoussé du côté où il se tenait
          const push = (o: { x: number; y: number }, r: number) => {
            if (!g.circleHitsWall(o.x, o.y, r)) return;
            const ax = hz.vert ? 1 : 0, ay = hz.vert ? 0 : 1;
            const side = (ax ? o.x - hz.x : o.y - hz.y) >= 0 ? 1 : -1;
            for (let k = 1; k <= 3; k++) {
              const nx = o.x + ax * side * k * TILE * 0.5, ny = o.y + ay * side * k * TILE * 0.5;
              if (!g.circleHitsWall(nx, ny, r)) { o.x = nx; o.y = ny; return; }
            }
          };
          s.players.forEach((p) => { if (p.alive) push(p, HERO.wallRadius); });
          s.monsters.forEach((m) => push(m, MONSTERS[m.kind as MonsterKind]?.radius ?? 12));
          this.broadcast("fx", { t: "hersedown", x: hz.x, y: hz.y });
          this.stats.dm.herses = (this.stats.dm.herses ?? 0) + 1;
        }
      } else if (hz.down > 0) {
        hz.down -= dt;
        if (hz.down <= 0) {
          hz.down = 0; hz.cd = HERSE.cd; changed = true;
          for (const i of tiles) g.tiles[i] = this.herseOrig.get(i) ?? FLOOR;
          this.broadcast("fx", { t: "herseup", x: hz.x, y: hz.y });
        }
      } else if (hz.cd > 0) hz.cd = Math.max(0, hz.cd - dt);
    });
    if (changed) { s.tiles = g.toString(); this.flowTimer = 0; }
  }

  // ── C4 · Doctrines ──────────────────────────────────────────
  doctrineHas(spell: string) {
    const d = isDoctrine(this.state.doctrine) ? DOCTRINES[this.state.doctrine] : null;
    const exclusive = DOCTRINE_IDS.flatMap((k) => DOCTRINES[k].spells);
    return !exclusive.includes(spell) || !!d?.spells.includes(spell);
  }

  // ── C10 · Némésis ───────────────────────────────────────────
  makeNemesis(heroId: string, hero: Player, mid: string) {
    const m = this.state.monsters.get(mid);
    if (!m || isBoss(m.kind) || m.kind === "lair" || m.kind === "scout" || m.kind === "goblin" || m.nem) return;
    let has = false;
    this.state.monsters.forEach((o) => { if (o.nem === heroId) has = true; });
    if (has) return;
    m.nem = heroId;
    m.nemName = nemesisName(hero.cls, (this.uid * 7 + Math.floor(this.elapsed)) >>> 0);
    m.maxHp = Math.round(m.maxHp * NEMESIS.hp); m.hp = m.maxHp;
    const sc = this.ms.get(mid); if (sc) sc.lair = undefined;   // une némésis ne rentre plus au repaire
    this.broadcast("fx", { t: "nemesis", id: heroId, x: m.x, y: m.y, n: m.nemName });
    this.tell(`${m.nemName} abat ${hero.name} : une némésis est née.`, "nemesis");
  }

  dmCost(c: number) { return Math.round(c * DM_T.cost(this.state.dmTalents)); }

  monDmg(m: Monster, base: number) { return base * DM_T.monDmg(this.state.dmTalents) * (m.elite ? ELITE.dmg : 1) * (m.cry > 0 ? WARCRY.dmg : 1) * (m.lv ? unitDmg(m.lv) : 1) * threatDmg(this.avgHeroLv()); }
  /** Menace (11/12) : les monstres en jeu suivent le niveau moyen des héros ; la mana débordée lâche une traque. */
  updateThreat(dt: number) {
    const s = this.state, t = threatHp(this.avgHeroLv());
    if (Math.abs(t - this.threatMult) > 0.005) {
      const r = t / this.threatMult;
      this.threatMult = t;
      s.monsters.forEach((m) => {
        if (this.threatHpOf(m.kind as MonsterKind) === 1) return;
        m.maxHp = Math.round(m.maxHp * r); m.hp = Math.min(m.maxHp, m.hp * r);
      });
    }
    this.huntGap -= dt;
    if (this.testCalm || this.noHunt || this.huntBank < THREAT.hunt.mana || this.huntGap > 0) return;
    if (s.monsters.size >= GAME.maxMonsters - 8) return;
    if (this.releaseHunt()) { this.huntBank -= THREAT.hunt.mana; this.huntGap = THREAT.hunt.gap; }
    else this.huntGap = 3;   // pas de salle libre : on réessaie bientôt
  }

  /** Traque : une meute surgit dans une salle hors de vue, assez près d'un héros, et le prend en chasse. */
  releaseHunt() {
    const s = this.state, d = this.dungeon!, g = this.grid!;
    const heroes: Player[] = [];
    s.players.forEach((p) => { if (p.role === "hero" && p.alive) heroes.push(p); });
    if (!heroes.length) return false;
    const prey = heroes[Math.floor(Math.random() * heroes.length)];
    const H = THREAT.hunt;
    const rooms = d.rooms.map((r, i) => ({ r, i, c: roomCenter(r) })).filter(({ i, c }) => {
      if (i === d.entrance || (!this.gatesOpen && i === d.heartRoom)) return false;
      if (!g.isFloor(c.tx, c.ty)) return false;
      const x = (c.tx + 0.5) * TILE, y = (c.ty + 0.5) * TILE;
      for (const h of heroes) if (Math.hypot(h.x - x, h.y - y) < H.from) return false;
      const dp = Math.hypot(prey.x - x, prey.y - y);
      return dp <= H.to && !lineOfSight(g, prey.x, prey.y, x, y);
    });
    if (!rooms.length) return false;
    const c = rooms[Math.floor(Math.random() * rooms.length)].c;
    const kinds: MonsterKind[] = [...H.pack];
    for (let i = 1; i < heroes.length; i++) kinds.push(i % 2 ? "grunt" : "brute");
    kinds.forEach((k, i) => {
      const a = (i / kinds.length) * Math.PI * 2 + Math.random();
      let x = (c.tx + 0.5) * TILE + Math.cos(a) * 30, y = (c.ty + 0.5) * TILE + Math.sin(a) * 30;
      if (g.circleHitsWall(x, y, MONSTERS[k].radius) || !g.isFloorAt(x, y)) { x = (c.tx + 0.5) * TILE; y = (c.ty + 0.5) * TILE; }
      this.spawnMonster(k, x, y, true, true, true);
    });
    const at = { x: Math.round((c.tx + 0.5) * TILE), y: Math.round((c.ty + 0.5) * TILE) };
    this.broadcast("feed", { k: "hunt", n: prey.name, v: kinds.length, ...at });
    this.broadcast("fx", { t: "rumble" });
    this.journal.hunts++;
    return true;
  }

  /** Niveau moyen des héros (menace du 11/12 : les monstres suivent). */
  avgHeroLv() {
    let n = 0, t = 0;
    this.state.players.forEach((p) => { if (p.role === "hero") { n++; t += p.level; } });
    return n ? t / n : 1;
  }
  /** PV × selon la menace, pour un monstre qui vient d'apparaître (ni repaire, ni pillard, ni porteur, ni Main). */
  threatHpOf(kind: MonsterKind) {
    if (kind === "lair" || kind === "scout" || kind === "goblin" || kind === "hand" || isBoss(kind)) return 1;
    return threatHp(this.avgHeroLv());
  }

  dmXp(v: number) {
    const s = this.state;
    if (s.phase !== "run" || s.dmLevel >= DM_PROG.maxLevel || !(v > 0)) return;
    s.dmXp += v / this.pace;   // progression étalée sur la durée choisie
    while (s.dmXp >= s.dmXpNext && s.dmLevel < DM_PROG.maxLevel) {
      s.dmXp -= s.dmXpNext;
      s.dmLevel++;
      s.dmXpNext = dmXpForLevel(s.dmLevel);
      s.gold += MERCHANT.goldPerLevel;   // 08/12 : l'or du niveau se dépense au marchand (remplace le tirage de talents)
      this.broadcast("fx", { t: "dmlvl", l: s.dmLevel, g: MERCHANT.goldPerLevel });
      if (lairTier(s.dmLevel) !== lairTier(s.dmLevel - 1)) this.upgradeLairs(lairTier(s.dmLevel));
    }
    if (s.dmLevel >= DM_PROG.maxLevel) s.dmXp = s.dmXpNext;
  }

  rollTalents() {
    const s = this.state;
    s.dmChoices.clear();
    const avail = TALENT_IDS.filter((id) => perkCount(s.dmTalents, id) < TALENTS[id].max)
      .map((id) => ({ id, r: Math.random() })).sort((a, b) => a.r - b.r);
    s.dmChoices.push(...avail.slice(0, 3).map((a) => a.id));
  }

  pickTalent(sessionId: string, id: unknown) {
    const s = this.state;
    const p = s.players.get(sessionId);
    if (!p || p.role !== "dm" || s.dmPicks <= 0 || typeof id !== "string" || !s.dmChoices.includes(id)) return;
    if (s.phase !== "run") return;
    s.dmPicks--;
    s.dmChoices.clear();
    if (s.dmPicks > 0) this.rollTalents();
    this.applyTalent(id);
  }

  /** Effet d'un rang de talent (acheté au marchand). */
  applyTalent(id: string) {
    const s = this.state;
    const n = perkCount(s.dmTalents, id);
    s.dmTalents.set(id, n + 1);
    if (id === "reserves") { s.manaMax = DM_T.manaMax(s.dmTalents); s.mana = Math.min(s.manaMax, s.mana + 30); }
    if (id === "colossus" && this.bossAlive()) {
      const b = s.monsters.get(this.bossId)!;
      const k = (1 + 0.2 * (n + 1)) / (1 + 0.2 * n), add = Math.round(b.maxHp * (k - 1));
      b.maxHp += add; b.hp += add;
    }
    if (id === "hourglass") s.timer = Math.max(10, s.timer - hourglassCut(s.runTime));
    this.broadcast("fx", { t: "talent", k: id, n: TALENTS[id].name, s: id === "hourglass" ? hourglassCut(s.runTime) : undefined });
  }

  // ── Incarnation du boss ──────────────────────────────────────
  setPossess(c: Client, on: boolean, id = "") {
    const s = this.state;
    if (s.players.get(c.sessionId)?.role !== "dm") return;
    if (!on) return this.release();
    if (s.phase !== "run") return c.send("err", { m: "Tu pourras incarner tes monstres une fois le donjon ouvert." });
    const mid = id || this.bossId;
    const m = mid ? s.monsters.get(mid) : undefined;
    if (!m) return c.send("err", { m: id ? "Ce monstre n'existe plus." : "Ton boss dort encore : il se réveille quand le cœur tombe à moitié." });
    if (!isBoss(m.kind)) return c.send("err", { m: "Seul ton boss peut être incarné : le Maître reste l'architecte de son donjon." });
    if (s.possessed && s.possessId === mid) return;
    if (s.possessed) this.release();
    s.possessed = true; s.possessId = mid;
    this.pin = { mx: 0, my: 0, a: 0, g: 0, r: 0, age: 9 };
    const sc = this.ms.get(mid);
    if (sc) sc.aggro = true;
    this.broadcast("fx", { t: "possess", on: 1, k: m.kind, x: m.x, y: m.y });
  }

  /** Le Maître relâche le monstre incarné (qui reprend son IA). */
  release() {
    const s = this.state;
    if (!s.possessed) return;
    const mid = s.possessId, m = s.monsters.get(mid);
    s.possessed = false; s.possessId = "";
    this.broadcast("fx", { t: "possess", on: 0, k: m?.kind ?? "", x: m?.x ?? 0, y: m?.y ?? 0 });
    if (m?.kind === "hand") this.handLeave(mid, m);
    if (m?.kind === "shade" && this.ms.get(mid)?.shadeTmp) this.shadeLeave(mid, m);
  }

  /** Monstre ordinaire piloté par le Maître : déplacement libre, attaque vers la souris. */
  possessId() { return this.state.possessId; }

  pilotMinion(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, speed: number, heroes: [string, Player][]): [number, number] {
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) { if (sc.champ) this.champStrike(this.possessId(), m, sc, def, heroes); else this.monsterStrike(m, sc, def, heroes); }
      return [0, 0];
    }
    if (m.st === MST.RECOVER || m.st === MST.CHARGE) {
      if (m.st === MST.CHARGE) { m.st = MST.RECOVER; m.stT = 0.3; }
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    if (sc.stun > 0) return [0, 0];
    const P = this.pin;
    if (P.age > POSSESS.idle) return [0, 0];
    m.dir = P.r;
    if (P.a && sc.atkCd <= 0 && m.kind !== "scout") {
      m.st = MST.WINDUP; m.stT = def.windup * POSSESS.windup; sc.lock = P.r;
      if (sc.champ) m.atk = m.kind === "bonelord" ? BATK.VOLLEY : BATK.SLAM;
      if (m.kind === "necro") this.broadcast("fx", { t: "cast", x: m.x, y: m.y });
      return [0, 0];
    }
    const L = Math.hypot(P.mx, P.my);
    if (L < 0.01) return [0, 0];
    const sp = speed * POSSESS.minionSpeed;
    return [(P.mx / L) * sp, (P.my / L) * sp];
  }

  /** Boss piloté par le Maître : déplacement libre et attaque de base vers la souris. */
  pilot(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], enraged: boolean): [number, number] {
    const P = this.pin;
    if (P.age > POSSESS.idle) return [0, 0];
    m.dir = P.r;
    if (P.a && sc.atkCd <= 0) {
      const atk = m.kind === "lich" ? BATK.VOLLEY : BATK.SLAM;
      m.st = MST.WINDUP; m.atk = atk; m.stT = def.windup; sc.lock = P.r;
      this.broadcast("fx", { t: "bossWind", k: atk, x: m.x, y: m.y });
      return [0, 0];
    }
    const L = Math.hypot(P.mx, P.my);
    if (L < 0.01) return [0, 0];
    const base = m.kind === "boss" ? (enraged ? BOSS.enragedSpeed : def.speed)
      : m.kind === "spider" ? (enraged ? SPIDER.enragedSpeed : def.speed) : def.speed * (enraged ? 1.25 : 1);
    const sp = base * POSSESS.speed * (m.frozen > 0 ? 0.6 : 1);
    return [(P.mx / L) * sp, (P.my / L) * sp];
  }

  // ── Coup de pied des héros (08/12) ───────────────────────────
  /** Coup de pied (R) : repousse et renverse les monstres devant le héros, presque sans dégâts (voir KICK). */
  heroKick(id: string, p: Player, h: HeroScratch, aim: number) {
    const s = this.state;
    const colossus = p.relics.includes("colossus");
    h.kickCd = KICK.cd * (colossus ? RELIC.colossusCd : 1);
    h.atkCd = Math.max(h.atkCd, 0.25);
    let n = 0;
    for (const [mid, m] of [...s.monsters.entries()]) {
      if (m.kind === "lair") continue;
      const def = MONSTERS[m.kind as MonsterKind], sc = this.ms.get(mid);
      if (!sc) continue;
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d > KICK.reach + def.radius + HERO.radius) continue;
      if (d > HERO.radius + def.radius + 4 && angDiff(Math.atan2(m.y - p.y, m.x - p.x), aim) > KICK.halfArc) continue;
      const a = d > 1 ? Math.atan2(m.y - p.y, m.x - p.x) : aim, kx = Math.cos(a), ky = Math.sin(a);
      n++;
      // les dégâts d'abord (un coup ordinaire n'étourdit que 0,2 s : le coup de pied prend le dessus ensuite)
      this.damageMonster(mid, m, KICK.dmg * (colossus ? RELIC.colossusDmg : 1), 0, 0, 0, id, false, false);
      if (!s.monsters.has(mid)) continue;
      if (m.kind === "hand") {
        // la Main recule, sonnée, et lâche sa proie
        sc.kbx += kx * KICK.knock * KICK.handKnock; sc.kby += ky * KICK.knock * KICK.handKnock;
        sc.stun = Math.max(sc.stun, KICK.handStun);
        if (m.st === MST.WINDUP) { m.st = MST.MOVE; m.stT = 0; }
        if (m.sub) this.handRelease(m, sc, "free");
        continue;
      }
      if (m.kind === "shade") {
        // l'Ombre encaisse mal le coup de pied : étourdie, son attaque est annulée (contre-jeu de la Nuit noire)
        sc.stun = Math.max(sc.stun, NIGHT.kickStun);
        if (m.st === MST.WINDUP || m.st === MST.LEAP) { m.st = MST.RECOVER; m.stT = 0.2; }
        this.broadcast("fx", { t: "shadedaze", x: Math.round(m.x), y: Math.round(m.y) });
      }
      const big = isBoss(m.kind) || !!sc.champ;
      const k = isBoss(m.kind) ? KICK.bossKnock : sc.champ ? KICK.bigKnock : 1;
      sc.kbx += kx * KICK.knock * k; sc.kby += ky * KICK.knock * k;
      if (!big) {
        const down = m.kind === "brute" ? KICK.downBrute : m.kind === "scout" ? KICK.downScout : KICK.down;
        m.down = Math.max(m.down, down);
        sc.stun = Math.max(sc.stun, down);
        sc.kickBy = id;
        sc.aggro = true;
        if (m.st === MST.WINDUP || m.st === MST.CHARGE || m.st === MST.LEAP) { m.st = MST.MOVE; m.stT = 0; }
      }
    }
    for (const [oid, o] of this.foes(id)) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d > KICK.reach + HERO.radius * 2) continue;
      if (d > HERO.radius * 2 + 4 && angDiff(Math.atan2(o.y - p.y, o.x - p.x), aim) > KICK.halfArc) continue;
      const a = d > 1 ? Math.atan2(o.y - p.y, o.x - p.x) : aim;
      n++;
      this.pvpHit(id, oid, o, KICK.dmg * 3, Math.cos(a), Math.sin(a), KICK.knock, true, "Coup de pied");
    }
    // les caisses volent aussi (et se brisent)
    for (const [oid, o] of [...s.props.entries()]) {
      if (o.st !== 0) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < KICK.reach + HERO.radius + 10 && angDiff(Math.atan2(o.y - p.y, o.x - p.x), aim) <= KICK.halfArc) this.hitProp(oid, o, id);
    }
    this.broadcast("fx", { t: "kick", id, x: Math.round(p.x), y: Math.round(p.y), r: Math.round(aim * 100) / 100, n });
  }

  // ── Nuit noire : ultime de L'Ombre (11/12) ────────────────────
  /** Ombre surgie pour la nuit (ou null). */
  shadeTmpOf(): [string, Monster] | null {
    for (const [id, m] of this.state.monsters) if (m.kind === "shade" && this.ms.get(id)?.shadeTmp) return [id, m];
    return null;
  }

  /** Le Maître lance la Nuit noire (I) en visant le point où l'Ombre surgira. */
  castNight(x: number, y: number, err: (m: string) => void) {
    const s = this.state, g = this.grid!;
    if (s.bossKind !== "shade") return err("La Nuit noire n'appartient qu'à L'Ombre (choisis-la comme boss au salon).");
    if (s.phase !== "run") return err("La nuit attendra l'ouverture des portes.");
    if (s.rg.night > 0 || s.rg.nightW > 0) return err("La nuit est déjà tombée.");
    if (s.rg.cdNight > 0) return err(`L'Ombre reprend des forces (${Math.ceil(s.rg.cdNight)} s).`);
    const boss = this.bossAlive() && s.monsters.get(this.bossId)?.kind === "shade";
    if (!boss) {
      if (!g.isFloorAt(x, y) || g.circleHitsWall(x, y, MONSTERS.shade.radius)) return err("Il faut viser un sol dégagé.");
      if (this.dungeon && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.dungeon.rooms[this.dungeon.entrance], 1)) return err("Interdit dans la salle d'entrée.");
      let near = Infinity;
      s.players.forEach((p) => { if ((p.role === "hero" || p.role === "ally") && p.alive) near = Math.min(near, Math.hypot(p.x - x, p.y - y)); });
      if (near < NIGHT.minDist) return err("Trop près des héros : l'Ombre surgit à l'écart, puis traque.");
    }
    if (!this.pay(NIGHT.cost, false)) return err("Pas assez de mana.");
    s.rg.nightW = NIGHT.warn;
    this.nightAt = boss ? null : { x, y };
    this.journal.dmUsed.add("night");
    this.broadcast("fx", { t: "nightwarn", d: NIGHT.warn, x: Math.round(x), y: Math.round(y) });
    this.tell("Les torches vacillent… La Nuit noire va tomber.", "night");
  }

  updateNight(dt: number) {
    const s = this.state, R = s.rg;
    R.cdNight = Math.max(0, R.cdNight - dt);
    if (s.phase !== "run") { if (R.night > 0 || R.nightW > 0) this.endNight(true); return; }
    if (R.nightW > 0) {
      R.nightW = Math.max(0, R.nightW - dt);
      if (R.nightW <= 0) this.fallNight();
      return;
    }
    if (R.night <= 0) return;
    R.night = Math.max(0, R.night - dt);
    s.dark = Math.max(s.dark, R.night);   // torches soufflées dans les deux vues (comme les Ténèbres)
    const tmp = this.shadeTmpOf();
    if (tmp) tmp[1].life = R.night;
    if (R.night <= 0) this.endNight(true);
  }

  /** La nuit tombe : l'Ombre surgit (ou le boss éveillé est incarné) et le Maître la pilote. */
  fallNight() {
    const s = this.state, R = s.rg;
    R.night = NIGHT.dur;
    s.dark = Math.max(s.dark, NIGHT.dur);
    R.cdNight = Math.max(R.cdNight, NIGHT.cd);
    let id = "";
    const boss = this.bossAlive() && s.monsters.get(this.bossId)?.kind === "shade";
    if (boss) id = this.bossId;
    else if (this.nightAt) {
      const { x, y } = this.nightAt;
      id = this.spawnMonster("shade", x, y, true, true);
      const m = s.monsters.get(id)!, sc = this.ms.get(id)!;
      const n = Math.max(1, this.countRole("hero"));
      m.hp = m.maxHp = Math.round(NIGHT.hp * (1 + NIGHT.hpPerExtraHero * (n - 1)) * DM_T.bossHp(s.dmTalents) * threatHp(this.avgHeroLv()));
      m.life = NIGHT.dur;
      sc.shadeTmp = true; sc.stun = 0; sc.atkCd = 0.3; sc.pounceCd = 1; sc.aggro = true;
    }
    this.nightAt = null;
    this.broadcast("fx", { t: "night", on: 1, d: NIGHT.dur });
    if (!id) return;
    const m = s.monsters.get(id)!;
    if (s.possessed && s.possessId !== id) this.release();
    s.possessed = true; s.possessId = id;
    this.pin = { mx: 0, my: 0, a: 0, g: 0, r: 0, age: 0 };
    this.broadcast("fx", { t: "possess", on: 1, k: "shade", x: m.x, y: m.y, night: 1 });
  }

  /** Fin de la nuit (aube, ou Ombre terrassée) : l'Ombre surgie se dissipe, le boss éveillé reprend son IA. */
  endNight(dawn: boolean) {
    const s = this.state, R = s.rg;
    if (s.dark <= R.night + 0.05) s.dark = 0;
    R.night = 0; R.nightW = 0; this.nightAt = null;
    const tmp = this.shadeTmpOf();
    if (tmp && dawn) {
      if (s.possessId === tmp[0]) this.release(); else this.shadeLeave(tmp[0], tmp[1]);
    } else if (s.possessed && s.possessId === this.bossId && s.monsters.get(this.bossId)?.kind === "shade") this.release();
    this.broadcast("fx", { t: "night", on: 0, dawn: dawn ? 1 : 0 });
  }

  /** L'Ombre surgie se fond dans le noir et disparaît. */
  shadeLeave(mid: string, m: Monster) {
    if (!this.state.monsters.has(mid)) return;
    this.state.monsters.delete(mid);
    this.ms.delete(mid);
    this.broadcast("fx", { t: "shadeout", x: Math.round(m.x), y: Math.round(m.y) });
  }

  /** Héros isolé (aucun allié vivant à portée) : la proie que l'Ombre préfère. */
  shadePreyMult(hid: string, h: Player) {
    let near = false;
    this.state.players.forEach((p, id) => {
      if (id !== hid && (p.role === "hero" || p.role === "ally") && p.alive && Math.hypot(p.x - h.x, p.y - h.y) < NIGHT.alone.r) near = true;
    });
    return near ? NIGHT.alone.grouped : NIGHT.alone.mult;
  }

  shadeDmg(m: Monster, sc: MonScratch, base: number, hid: string, h: Player) {
    return base * threatDmg(this.avgHeroLv()) * DM_T.monDmg(this.state.dmTalents) * this.shadePreyMult(hid, h)
      * (!sc.shadeTmp && this.state.rg.night > 0 ? NIGHT.bossDmg : 1);
  }

  /** Griffes : la proie la plus proche dans l'arc devant l'Ombre (une seule : se grouper ne doit pas coûter double). */
  shadeClaw(m: Monster, sc: MonScratch, heroes: [string, Player][]) {
    const C = NIGHT.claw;
    let n = 0, best: [string, Player] | null = null, bd = Infinity;
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > C.reach + MONSTERS.shade.radius + HERO.radius) continue;
      if (d > MONSTERS.shade.radius + HERO.radius && angDiff(Math.atan2(h.y - m.y, h.x - m.x), sc.lock) > C.halfArc) continue;
      if (d < bd) { bd = d; best = [hid, h]; }
    }
    if (best) {
      const [hid, h] = best, a = bd > 1 ? Math.atan2(h.y - m.y, h.x - m.x) : sc.lock;
      if (this.damageHero(hid, h, this.shadeDmg(m, sc, C.dmg, hid, h), Math.cos(a), Math.sin(a), C.knock, "L'Ombre") && h.role === "hero") n++;
    }
    if (n) this.dmXp(NIGHT.xp * n);
    this.broadcast("fx", { t: "shadeclaw", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(sc.lock * 100) / 100, n });
  }

  /** Attaques en cours (griffes, bond, hurlement) : communes à l'Ombre pilotée et à son IA. */
  shadeStates(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][]): [number, number] | null {
    const N = NIGHT;
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) {
        if (m.atk === BATK.LEAP) { m.st = MST.LEAP; m.stT = N.pounce.time; sc.hits = new Set(); m.dir = sc.lock; this.broadcast("fx", { t: "shadeleap", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(sc.lock * 100) / 100 }); }
        else if (m.atk === BATK.NOVA) this.bossStrike(m, sc, def, heroes);
        else { this.shadeClaw(m, sc, heroes); m.st = MST.RECOVER; m.stT = N.claw.recover; }
      }
      return [0, 0];
    }
    if (m.st === MST.LEAP) {
      m.stT -= dt;
      let n = 0;
      for (const [hid, h] of heroes) {
        if (sc.hits!.has(hid) || Math.hypot(h.x - m.x, h.y - m.y) > def.radius + HERO.radius + 6) continue;
        sc.hits!.add(hid);
        if (this.damageHero(hid, h, this.shadeDmg(m, sc, N.pounce.dmg, hid, h), Math.cos(sc.lock), Math.sin(sc.lock), N.pounce.knock, "L'Ombre") && h.role === "hero") n++;
      }
      if (n) this.dmXp(N.xp * n);
      if (m.stT <= 0) { m.st = MST.RECOVER; m.stT = 0.3; return [0, 0]; }
      const sp = N.pounce.dist / N.pounce.time;
      return [Math.cos(sc.lock) * sp, Math.sin(sc.lock) * sp];
    }
    if (m.st === MST.RECOVER || m.st === MST.CHARGE) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
      return [0, 0];
    }
    return null;
  }

  /** L'Ombre pilotée par le Maître : ZQSD, griffes (clic gauche), bond (clic droit). */
  pilotShade(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][]): [number, number] {
    const N = NIGHT, P = this.pin;
    const pressG = P.g && !sc.prevG;
    sc.prevG = P.g;
    const st = this.shadeStates(m, sc, def, dt, heroes);
    if (st) return st;
    if (sc.stun > 0 || P.age > POSSESS.idle) return [0, 0];
    m.dir = P.r;
    if (P.a && sc.atkCd <= 0) {
      m.st = MST.WINDUP; m.atk = BATK.SLAM; m.stT = N.claw.windup; sc.atkCd = N.claw.cd; sc.lock = P.r;
      this.broadcast("fx", { t: "shadewind", x: Math.round(m.x), y: Math.round(m.y), k: 0 });
      return [0, 0];
    }
    if (pressG && (sc.pounceCd ?? 0) <= 0) {
      m.st = MST.WINDUP; m.atk = BATK.LEAP; m.stT = N.pounce.windup; sc.pounceCd = N.pounce.cd; sc.lock = P.r;
      this.broadcast("fx", { t: "shadewind", x: Math.round(m.x), y: Math.round(m.y), k: 1 });
      return [0, 0];
    }
    const L = Math.hypot(P.mx, P.my);
    if (L < 0.01) return [0, 0];
    const sp = (sc.shadeTmp || this.state.rg.night > 0 ? N.speed : def.speed * POSSESS.speed) * (m.frozen > 0 ? 0.6 : 1);
    return [(P.mx / L) * sp, (P.my / L) * sp];
  }

  /** IA de L'Ombre éveillée (boss du cœur) : traque, bondit sur sa proie, griffe. */
  shadeAI(m: Monster, sc: MonScratch, def: (typeof MONSTERS)[MonsterKind], dt: number, heroes: [string, Player][], target: Player | null, td: number): [number, number] {
    const s = this.state, mid = this.curMid;
    sc.pounceCd = Math.max(0, (sc.pounceCd ?? 0) - dt);
    if (s.possessed && s.possessId === mid) return this.pilotShade(m, sc, def, dt, heroes);
    if (sc.shadeTmp) return [0, 0];   // l'Ombre surgie n'a pas d'IA : relâchée, elle se dissipe
    const st = this.shadeStates(m, sc, def, dt, heroes);
    if (st) return st;
    if (!target || sc.stun > 0) return [0, 0];
    const ang = Math.atan2(target.y - m.y, target.x - m.x);
    const los = lineOfSight(this.grid!, m.x, m.y, target.x, target.y);
    m.dir = ang;
    if (td < def.range + def.radius + HERO.radius && sc.atkCd <= 0) {
      m.st = MST.WINDUP; m.atk = BATK.SLAM; m.stT = def.windup; sc.atkCd = NIGHT.claw.cd * 1.4; sc.lock = ang;
      this.broadcast("fx", { t: "shadewind", x: Math.round(m.x), y: Math.round(m.y), k: 0 });
      return [0, 0];
    }
    if (los && td > 2 * TILE && td < NIGHT.pounce.dist && (sc.pounceCd ?? 0) <= 0) {
      m.st = MST.WINDUP; m.atk = BATK.LEAP; m.stT = NIGHT.pounce.windup * 1.3; sc.pounceCd = NIGHT.pounce.cd * 1.5; sc.lock = ang;
      this.broadcast("fx", { t: "shadewind", x: Math.round(m.x), y: Math.round(m.y), k: 1 });
      return [0, 0];
    }
    const sp = def.speed * (m.hp < m.maxHp * 0.5 ? 1.3 : 1) * (m.frozen > 0 ? 0.6 : 1);
    const mv = this.pathDir(m, target, td, los);
    return [Math.cos(mv) * sp, Math.sin(mv) * sp];
  }

  // ── Main du Maître (08/12) ───────────────────────────────────
  handOf(): [string, Monster] | null {
    for (const [id, m] of this.state.monsters) if (m.kind === "hand") return [id, m];
    return null;
  }

  /** Le Maître fait descendre sa Main (U) : son ombre prévient pendant GIANT_HAND.descend s. */
  summonHand(c: Client, x: number, y: number, err: (m: string) => void) {
    const s = this.state, g = this.grid!;
    if (s.phase !== "run") return err("La Main attendra l'ouverture des portes.");
    if (this.handOf() || this.handDrops.length) return err("Ta Main est déjà dans le donjon.");
    if (s.rg.cdHand > 0) return err(`La Main reprend des forces (${Math.ceil(s.rg.cdHand)} s).`);
    if (!g.isFloorAt(x, y)) return err("Il faut viser le sol du donjon.");
    if (this.dungeon && tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), this.dungeon.rooms[this.dungeon.entrance], 1)) return err("Interdit dans la salle d'entrée.");
    if (!this.pay(GIANT_HAND.cost, false)) return err("Pas assez de mana.");
    if (s.possessed) this.release();
    this.handDrops.push({ x, y, t: GIANT_HAND.descend });
    this.broadcast("fx", { t: "handdrop", x: Math.round(x), y: Math.round(y), d: GIANT_HAND.descend });
  }

  updateHandDrops(dt: number) {
    if (!this.handDrops.length) return;
    const s = this.state;
    for (const hd of this.handDrops) hd.t -= dt;
    const ready = this.handDrops.filter((d) => d.t <= 0);
    this.handDrops = this.handDrops.filter((d) => d.t > 0);
    for (const hd of ready) {
      if (s.phase !== "run") continue;
      const id = this.spawnMonster("hand", hd.x, hd.y, true, true);
      const m = s.monsters.get(id)!, sc = this.ms.get(id)!;
      let n = 0;
      s.players.forEach((p) => { if (p.role === "hero") n++; });
      m.hp = m.maxHp = Math.round(MONSTERS.hand.hp * (1 + GIANT_HAND.hpPerExtraHero * Math.max(0, n - 1)));
      m.life = GIANT_HAND.life;
      sc.stun = 0; sc.atkCd = 0.4; sc.grabCd = 1;
      // l'impact : les héros dessous encaissent et sont repoussés
      const L = GIANT_HAND.land;
      let hit = 0;
      s.players.forEach((h, hid) => {
        if ((h.role !== "hero" && h.role !== "ally") || !h.alive) return;
        const d = Math.hypot(h.x - hd.x, h.y - hd.y);
        if (d > L.radius + HERO.radius) return;
        const a = d > 1 ? Math.atan2(h.y - hd.y, h.x - hd.x) : Math.random() * Math.PI * 2;
        if (this.damageHero(hid, h, L.dmg * DM_T.trapDmg(s.dmTalents), Math.cos(a), Math.sin(a), L.knock, "Main du Maître")) hit++;
      });
      if (hit) this.dmXp(GIANT_HAND.xp * hit);
      this.broadcast("fx", { t: "handland", x: Math.round(hd.x), y: Math.round(hd.y), r: L.radius });
      // le Maître la pilote aussitôt
      s.possessed = true; s.possessId = id;
      this.pin = { mx: 0, my: 0, a: 0, g: 0, r: 0, age: 0 };
      this.broadcast("fx", { t: "possess", on: 1, k: "hand", x: m.x, y: m.y });
    }
  }

  /** La Main repart (temps écoulé, relâchée par le Maître) : elle lâche sa proie et remonte. */
  handLeave(mid: string, m: Monster) {
    const sc = this.ms.get(mid);
    if (sc && m.sub) this.handRelease(m, sc, "drop");
    this.state.monsters.delete(mid);
    this.ms.delete(mid);
    this.state.rg.cdHand = Math.max(this.state.rg.cdHand, GIANT_HAND.cd);
    this.broadcast("fx", { t: "handup", x: Math.round(m.x), y: Math.round(m.y) });
  }

  /**
   * La Main lâche le héros qu'elle tient : « drop » le repose (petits dégâts), « toss » le lance vers la souris,
   * « free » : il s'est arraché (ou ses alliés l'ont libéré).
   */
  handRelease(m: Monster, sc: MonScratch, how: "drop" | "toss" | "free", aim = 0) {
    const s = this.state, hid = m.sub;
    m.sub = ""; sc.heldDmg = 0; sc.grabCd = GIANT_HAND.grab.cd;
    const p = s.players.get(hid);
    const h = this.hs.get(hid);
    if (h) { h.strug = 0; h.lastIn = 0; }
    if (!p) return;
    p.held = 0;
    if (!p.alive) return;
    p.invuln = 0;
    if (how === "toss") {
      const T = GIANT_HAND.toss;
      const ok = this.damageHero(hid, p, T.dmg * DM_T.trapDmg(s.dmTalents), Math.cos(aim), Math.sin(aim), T.knock, "Main du Maître");
      if (ok) this.dmXp(GIANT_HAND.xp);
    } else if (how === "drop") {
      this.damageHero(hid, p, GIANT_HAND.drop.dmg * DM_T.trapDmg(s.dmTalents), 0, 0, 0, "Main du Maître");
    } else p.invuln = Math.max(p.invuln, 0.6);
    // lâché au-dessus du vide : il tombe et se relève sur la rive la plus proche
    if (p.alive && this.grid!.tileAt(Math.floor(p.x / TILE), Math.floor(p.y / TILE)) === CHASM) this.dropInChasm(hid, p);
    this.broadcast("fx", { t: "handlet", id: hid, k: how, x: Math.round(p.x), y: Math.round(p.y) });
  }

  /** Héros lâché au-dessus d'un gouffre : même peine qu'une chute, relevé sur la terre ferme la plus proche. */
  dropInChasm(id: string, p: Player) {
    const g = this.grid!;
    const tx0 = Math.floor(p.x / TILE), ty0 = Math.floor(p.y / TILE);
    let best: { tx: number; ty: number } | null = null, bd = Infinity;
    for (let ty = ty0 - 10; ty <= ty0 + 10; ty++) for (let tx = tx0 - 10; tx <= tx0 + 10; tx++) {
      if (g.tileAt(tx, ty) !== FLOOR || nearChasm(g, tx, ty)) continue;
      const d = Math.hypot(tx - tx0, ty - ty0);
      if (d < bd) { bd = d; best = { tx, ty }; }
    }
    this.broadcast("fx", { t: "chasm", id, x: Math.round(p.x), y: Math.round(p.y) });
    p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0; p.invuln = 0;
    this.damageHero(id, p, p.maxHp * FALL.dmg, 0, 0, 0, "Chute");
    if (p.alive && best) { p.x = (best.tx + 0.5) * TILE; p.y = (best.ty + 0.5) * TILE; p.slow = Math.max(p.slow, FALL.stun); }
  }

  /** Main du Maître pilotée : vol libre (au-dessus des gouffres), gifle (clic gauche), saisie (clic droit). */
  updateHand(mid: string, m: Monster, sc: MonScratch, dt: number, heroes: [string, Player][]) {
    const s = this.state, g = this.grid!, H = GIANT_HAND;
    m.life -= dt;
    if (m.life <= 0 || s.phase !== "run") {
      if (s.possessId === mid) this.release(); else this.handLeave(mid, m);
      return;
    }
    if (s.possessId !== mid) { this.handLeave(mid, m); return; }
    sc.grabCd = Math.max(0, (sc.grabCd ?? 0) - dt);
    const P = this.pin, idle = P.age > POSSESS.idle;
    const pressA = P.a && !sc.prevA, pressG = P.g && !sc.prevG;
    sc.prevA = P.a; sc.prevG = P.g;
    const holding = m.sub ? s.players.get(m.sub) : undefined;
    if (m.sub && (!holding || !holding.alive)) { m.sub = ""; sc.heldDmg = 0; }
    let vx = 0, vy = 0;
    if (holding) {
      // la proie s'arrache si elle se débat assez, sinon la Main la lâche au bout de hold s
      const hh = this.hs.get(m.sub);
      sc.lock -= dt;   // lock = s de prise restantes
      if ((hh?.strug ?? 0) >= H.grab.struggle) this.handRelease(m, sc, "free");
      else if (sc.lock <= 0) this.handRelease(m, sc, "drop");
      else if (pressA && !idle) { this.handRelease(m, sc, "toss", P.r); m.st = MST.RECOVER; m.stT = H.slap.recover; this.broadcast("fx", { t: "handslap", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(P.r * 100) / 100, toss: 1 }); }
      else if (pressG && !idle) this.handRelease(m, sc, "drop");
    }
    if (!idle) m.dir = P.r;
    if (m.st === MST.WINDUP) {
      m.stT -= dt;
      if (m.stT <= 0) {
        if (m.atk === 1) this.handSlap(m, sc, heroes);
        else this.handGrab(m, sc, heroes);
        m.st = MST.RECOVER; m.stT = H.slap.recover;
      }
    } else if (m.st === MST.RECOVER) {
      m.stT -= dt;
      if (m.stT <= 0) m.st = MST.MOVE;
    } else if (sc.stun <= 0 && !idle) {
      if (!m.sub && P.a && sc.atkCd <= 0) {
        m.st = MST.WINDUP; m.atk = 1; m.stT = H.slap.windup; sc.atkCd = H.slap.cd; sc.lock = P.r;
        this.broadcast("fx", { t: "handwind", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(P.r * 100) / 100, k: 1 });
      } else if (!m.sub && pressG && (sc.grabCd ?? 0) <= 0) {
        m.st = MST.WINDUP; m.atk = 2; m.stT = H.grab.windup; sc.lock = P.r;
        this.broadcast("fx", { t: "handwind", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(P.r * 100) / 100, k: 2 });
      } else {
        const L = Math.hypot(P.mx, P.my);
        if (L > 0.01) {
          const sp = MONSTERS.hand.speed * (m.sub ? H.grab.heldSpeed : 1) * (m.frozen > 0 ? 0.6 : 1);
          vx = (P.mx / L) * sp; vy = (P.my / L) * sp;
        }
      }
    }
    vx += sc.kbx; vy += sc.kby;
    const damp = Math.max(0, 1 - 8 * dt);
    sc.kbx *= damp; sc.kby *= damp;
    // vol : passe au-dessus des gouffres, de l'eau et de la lave, jamais à travers un mur ni dans la salle d'entrée
    const entr = this.dungeon?.rooms[this.dungeon.entrance];
    const okAt = (x: number, y: number) => {
      const r = 10;
      if (!g.isClearAt(x - r, y - r) || !g.isClearAt(x + r, y - r) || !g.isClearAt(x - r, y + r) || !g.isClearAt(x + r, y + r)) return false;
      return !entr || !tileInRect(Math.floor(x / TILE), Math.floor(y / TILE), entr);
    };
    const nx = m.x + vx * dt, ny = m.y + vy * dt;
    if (okAt(nx, m.y)) m.x = nx;
    if (okAt(m.x, ny)) m.y = ny;
    // la proie suit la Main
    if (m.sub) {
      const p = s.players.get(m.sub);
      if (p && p.alive) { p.x = m.x; p.y = m.y; p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0; p.dashT = 0; p.held = 0.25; p.invuln = Math.max(p.invuln, 0.1); }
    }
  }

  /** Gifle : un arc devant la Main, gros recul (dans un gouffre, c'est la chute). */
  handSlap(m: Monster, sc: MonScratch, heroes: [string, Player][]) {
    const S = GIANT_HAND.slap, s = this.state;
    let n = 0;
    for (const [hid, h] of heroes) {
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > S.reach + HERO.radius) continue;
      if (d > GIANT_HAND.radius + HERO.radius && angDiff(Math.atan2(h.y - m.y, h.x - m.x), sc.lock) > S.halfArc) continue;
      const a = d > 1 ? Math.atan2(h.y - m.y, h.x - m.x) : sc.lock;
      if (this.damageHero(hid, h, S.dmg * DM_T.trapDmg(s.dmTalents), Math.cos(a), Math.sin(a), S.knock, "Main du Maître") && h.role === "hero") n++;
    }
    if (n) this.dmXp(GIANT_HAND.xp * n);
    this.broadcast("fx", { t: "handslap", x: Math.round(m.x), y: Math.round(m.y), r: Math.round(sc.lock * 100) / 100, n });
  }

  /** Saisie : le héros le plus proche devant la Main (l'esquive y échappe). */
  handGrab(m: Monster, sc: MonScratch, heroes: [string, Player][]) {
    const G = GIANT_HAND.grab;
    let best = "", bd = Infinity;
    for (const [hid, h] of heroes) {
      if (h.role !== "hero" || h.dashT > 0 || h.invuln > HERO.hurtInvuln) continue;
      const d = Math.hypot(h.x - m.x, h.y - m.y);
      if (d > G.reach + HERO.radius) continue;
      if (d > GIANT_HAND.radius + HERO.radius && angDiff(Math.atan2(h.y - m.y, h.x - m.x), sc.lock) > 1.1) continue;
      if (d < bd) { bd = d; best = hid; }
    }
    if (!best) { sc.grabCd = 1.2; this.broadcast("fx", { t: "handgrab", x: Math.round(m.x), y: Math.round(m.y), id: "" }); return; }
    const p = this.state.players.get(best)!;
    m.sub = best; sc.lock = G.hold; sc.heldDmg = 0;
    const h = this.hs.get(best);
    if (h) { h.strug = 0; h.lastIn = 1; }
    p.held = 0.25; p.frozen = 0;
    m.x = p.x; m.y = p.y;
    this.dmXp(GIANT_HAND.xp);
    this.broadcast("fx", { t: "handgrab", x: Math.round(m.x), y: Math.round(m.y), id: best });
  }

  /** Invasion : recharge des meutes, pillards qui sortent du terrier, réparation de la barricade. */
  updateInvasion(dt: number) {
    const s = this.state;
    s.cdWave = Math.max(0, s.cdWave - dt);
    if (this.burrows.length) {
      for (const b of this.burrows) b.t -= dt;
      const out = this.burrows.filter((b) => b.t <= 0);
      this.burrows = this.burrows.filter((b) => b.t > 0);
      for (const b of out) {
        if (s.monsters.size >= GAME.maxMonsters) continue;
        const kind = b.rush ? ASSAULT.rushKind : "scout";
        let x = b.x + (Math.random() - 0.5) * 14, y = b.y + (Math.random() - 0.5) * 14;
        if (this.grid!.circleHitsWall(x, y, MONSTERS[kind].radius)) { x = b.x; y = b.y; }
        const id = this.spawnMonster(kind, x, y, true);
        if (b.rush) { const rs = this.ms.get(id); if (rs) rs.lair = "horde"; }   // XP et butin réduits comme les rejetons
        this.stats.dm.born++;
        const sc = this.ms.get(id), mo = s.monsters.get(id);
        if (sc) sc.stun = 0;
        // les pillards suivent la progression des héros : un garde qui monte de niveau ne doit pas tout arrêter seul
        let lv = 0, n = 0;
        s.players.forEach((p) => { if (p.role === "hero") { lv += p.level; n++; } });
        if (mo && n) mo.hp = mo.maxHp = Math.round(mo.maxHp * (1 + INVASION.hpPerLevel * (lv / n - 1)));
      }
    }
    // Barricade : un héros à côté la répare, tant qu'aucun pillard n'est là
    if (s.barricade < 1) {
      let busy = false;
      s.monsters.forEach((m) => { if (m.kind === "scout" && Math.hypot(m.x - s.exitX, m.y - s.exitY) < 6 * TILE) busy = true; });
      let n = 0;
      if (!busy) s.players.forEach((p) => { if (p.role === "hero" && p.alive && Math.hypot(p.x - s.exitX, p.y - s.exitY) < INVASION.repairR) n++; });
      if (n) {
        const before = s.barricade;
        s.barricade = Math.min(1, s.barricade + (dt / INVASION.repairTime) * (1 + 0.5 * (n - 1)));
        if (before < 1 && s.barricade >= 1) this.broadcast("fx", { t: "barricade", x: s.exitX, y: s.exitY, v: 1 });
      }
    }
  }

  /** Un pillard passe la porte : la jauge d'invasion monte, la barricade s'use. */
  escape(mid: string, m: Monster) {
    const s = this.state;
    s.monsters.delete(mid);
    this.ms.delete(mid);
    if (mid === s.possessId) this.release();
    s.invasion = Math.min(255, s.invasion + 1);
    s.barricade = Math.max(0, s.barricade - INVASION.barricadeWear);
    this.dmXp(INVASION.dmXp);
    this.broadcast("fx", { t: "escape", x: m.x, y: m.y, n: s.invasion, of: s.invasionMax });
    if (s.invasion >= s.invasionMax) this.endGame("dm", "invasion");
  }

  updateHeart(dt: number) {
    const s = this.state, heart = s.heart;
    const near: [string, Player][] = [];
    s.players.forEach((p, id) => {
      if (p.role === "hero" && p.alive && Math.hypot(p.x - heart.x, p.y - heart.y) < GAME.heartPulseRange) near.push([id, p]);
    });
    if (!near.length) { heart.pulse = GAME.heartPulseEvery; return; }
    heart.pulse -= dt;
    if (heart.pulse > 0) return;
    heart.pulse = GAME.heartPulseEvery;
    this.broadcast("fx", { t: "pulse", x: heart.x, y: heart.y });
    for (const [id, p] of near) {
      const a = Math.atan2(p.y - heart.y, p.x - heart.x);
      this.damageHero(id, p, GAME.heartPulseDmg * threatDmg(this.avgHeroLv()), Math.cos(a), Math.sin(a), GAME.heartPulseKnock, "Onde du cœur");
    }
  }
}

// ── Statistiques de fin de partie ────────────────────────────
type HeroStat = { dmg: number; heart: number; downs: number; heal: number; lairs: number; levers: number; chests: number; champs: number };
function newStats() {
  return { heroes: new Map<string, HeroStat>(), dm: { dmg: 0, born: 0, lairs: 0, traps: 0, gold: 0, mana: 0, lost: 0, champs: 0, frozen: 0, thrown: 0, crateHits: 0, herses: 0, sabotaged: 0, well: 0, gobLost: 0 } };
}
function heroStat(st: ReturnType<typeof newStats>, id: string): HeroStat {
  let h = st.heroes.get(id);
  if (!h) st.heroes.set(id, h = { dmg: 0, heart: 0, downs: 0, heal: 0, lairs: 0, levers: 0, chests: 0, champs: 0 });
  return h;
}
