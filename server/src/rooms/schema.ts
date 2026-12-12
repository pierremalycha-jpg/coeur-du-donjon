// État synchronisé automatiquement vers tous les clients (delta binaire).
import { schema, t, type SchemaType } from "@colyseus/schema";

export const Player = schema({
  name: t.string().default(""),
  role: t.string().default("none"),       // none | hero | dm | ally (chevalier libéré, sans client)
  cls: t.string().default("warrior"),     // warrior | ranger | mage | priest
  color: t.uint8().default(0),
  connected: t.boolean().default(true),
  hRank: t.uint8().default(0),            // rang de Renommée du héros (vision C11-B), annoncé au salon
  bot: t.boolean().default(false),        // héros-bot du mode solo (piloté par le serveur)
  ready: t.boolean().default(false),      // salon : le joueur s'est déclaré prêt
  // mouvement (doit correspondre à HeroMotion)
  x: t.number().default(0),
  y: t.number().default(0),
  dashT: t.number().default(0),
  dashCd: t.number().default(0),
  dashDx: t.number().default(0),
  dashDy: t.number().default(0),
  kbx: t.number().default(0),
  kby: t.number().default(0),
  vx: t.number().default(0),              // vitesse de marche (accélération doom-like, shared/movement.ts)
  vy: t.number().default(0),
  speed: t.number().default(0),
  slow: t.float32().default(0),           // s de ralentissement (toile)
  frozen: t.float32().default(0),         // s restantes de Gel (sort du Maître) : ni déplacement ni attaque
  held: t.float32().default(0),           // s restantes dans la poigne de la Main du Maître
  lastSeq: t.uint32().default(0),
  // deathmatch (11/12) : saut, posture, glissade (doivent correspondre à HeroMotion)
  z: t.float32().default(0),
  vz: t.float32().default(0),
  pose: t.uint8().default(0),             // 0 debout, 1 accroupi, 2 glissade
  slideT: t.float32().default(0),
  slideCd: t.float32().default(0),
  frags: t.int16().default(0),            // éliminations (moins les chutes)
  deaths: t.uint16().default(0),
  armor: t.uint8().default(0),            // points d'armure
  shield: t.float32().default(0),         // points de la bulle du Bouclier
  buffs: t.map("float32"),                // buff temporaire → s restantes (DM_BUFFS)
  // combat / progression
  aim: t.float32().default(0),
  alive: t.boolean().default(true),
  respawn: t.float32().default(0),
  hp: t.number().default(0),
  maxHp: t.number().default(0),
  level: t.uint8().default(1),
  xp: t.number().default(0),
  xpNext: t.number().default(0),
  dmgBonus: t.number().default(0),
  hpBonus: t.number().default(0),
  invuln: t.float32().default(0),
  skillCd: t.float32().default(0),
  dmgMult: t.float32().default(1),
  perks: t.map("uint8"),                  // amélioration → nombre de cumuls
  choices: t.array("string"),             // 3 améliorations proposées
  picks: t.uint8().default(0),            // points de compétence à dépenser (au camp ou pendant la réapparition)
  kills: t.uint16().default(0),
  cursed: t.float32().default(0),       // s restantes de Malédiction
  // objets rares et salles
  weapon: t.string().default(""),          // arme rare équipée (ItemKind) ou ""
  wl: t.uint8().default(0),                // niveau de forge de l'arme (0–2)
  relics: t.array("string"),               // reliques (ItemKind) : effet du talisman légendaire équipé
  gear: t.array("string"),                 // butin équipé : arme, armure, talisman (Gear en JSON, "" si vide)
  gLeech: t.uint8().default(0),            // % de vol de vie apporté par l'équipement
  gCdr: t.uint8().default(0),              // % de réduction de recharge de compétence
  gArmor: t.uint8().default(0),            // % de dégâts subis en moins
  ward: t.float32().default(0),            // Égide : s avant que le bouclier revienne (0 = prêt)
  usedRooms: t.uint8().default(0),         // 1 = bibliothèque lue, 2 = arme forgée
  // renommée du Maître (profil envoyé par le client, revalidé par le serveur)
  dmRank: t.uint8().default(0),            // rang (indice dans DM_RANKS)
  mastery: t.uint8().default(1),           // maîtrise de la classe choisie (1 à 20, phase 2)
  dmStart: t.array("string"),              // talents de départ choisis
}, "Player");
export type Player = SchemaType<typeof Player>;

export const Monster = schema({
  kind: t.string().default("grunt"),
  nem: t.string().default(""),            // némésis : id du héros qu'il a abattu
  nemName: t.string().default(""),
  cry: t.float32().default(0),            // s de Cri de guerre
  x: t.number().default(0),
  y: t.number().default(0),
  hp: t.number().default(0),
  maxHp: t.number().default(0),
  dir: t.float32().default(0),
  st: t.uint8().default(0),
  stT: t.float32().default(0),
  frozen: t.float32().default(0),         // ralenti par la Nova de givre
  burn: t.float32().default(0),           // s restantes de brûlure (Lame ardente)
  atk: t.uint8().default(0),              // boss : attaque en préparation (BATK)
  ax: t.float32().default(0),             // boss : point visé (bond, toile, téléportation)
  ay: t.float32().default(0),
  elite: t.boolean().default(false),      // monstre d'élite (talent du Maître)
  haste: t.float32().default(0),          // s de frénésie (giflé par le Maître)
  sub: t.string().default(""),            // repaire : espèce produite (grunt | archer | brute | necro) ; Main du Maître : héros tenu
  down: t.float32().default(0),           // s à terre (renversé par un coup de pied)
  life: t.float32().default(0),           // Main du Maître : s avant qu'elle reparte
  lv: t.uint8().default(0),               // niveau d'unité (1–5) donné par le Maître, 0 = sans niveau (natifs, boss…)
  load: t.uint8().default(0),             // gobelin porteur : 1 = chargé de mana
}, "Monster");
export type Monster = SchemaType<typeof Monster>;

export const Trap = schema({
  kind: t.string().default("spikes"),
  x: t.number().default(0),
  y: t.number().default(0),
  st: t.uint8().default(0),
  dir: t.uint8().default(0),              // mur de flammes : 0 horizontal, 1 vertical
}, "Trap");
export type Trap = SchemaType<typeof Trap>;

export const Projectile = schema({
  kind: t.string().default("e_arrow"),    // e_arrow (monstre) | h_arrow | fire (héros)
  x: t.number().default(0),
  y: t.number().default(0),
  vx: t.number().default(0),
  vy: t.number().default(0),
}, "Projectile");
export type Projectile = SchemaType<typeof Projectile>;

/** Zone temporaire au sol (toile d'araignée…). */
export const Zone = schema({
  kind: t.string().default("web"),
  x: t.number().default(0),
  y: t.number().default(0),
  r: t.float32().default(0),
  t: t.float32().default(0),              // s restantes
}, "Zone");
export type Zone = SchemaType<typeof Zone>;

/** Salle spéciale : fontaine, autel, trésor (rect de la salle en tuiles). */
export const Feature = schema({
  kind: t.string().default("fountain"),
  x: t.number().default(0),
  y: t.number().default(0),
  v: t.float32().default(0),              // fontaine : eau restante ; autel : 1 = utilisé ; prison : progression 0–1, 2 = libéré
  rx: t.uint16().default(0), ry: t.uint16().default(0), rw: t.uint16().default(0), rh: t.uint16().default(0),
  chain: t.float32().default(0),          // levier : chaînes posées par les héros 0–1 (1 = enchaîné, insabotable)
  sab: t.float32().default(0),            // levier : sabotage du Maître en cours 0–1
  lock: t.uint8().default(0),             // levier : 1 = arène fermée par une porte scellée (il faut une clé)
  kx: t.float32().default(0), ky: t.float32().default(0),   // levier scellé : porte principale (px), pour la boussole
}, "Feature");
export type Feature = SchemaType<typeof Feature>;

export const Pickup = schema({
  kind: t.string().default("potion"),     // potion | orb | chest | chest_gold | item (objet au sol, data = Gear) | key (data = salle « x,y,w,h »)
  data: t.string().default(""),
  x: t.number().default(0),
  y: t.number().default(0),
}, "Pickup");
export type Pickup = SchemaType<typeof Pickup>;

/** Caisse ou tonneau du décor : la main du Maître peut le saisir et le lancer sur les héros. */
export const Prop = schema({
  kind: t.string().default("crate"),      // crate | barrel | urn | candle (ces deux-là ne se lancent pas)
  hp: t.uint8().default(1),               // coups avant de se briser
  x: t.number().default(0),
  y: t.number().default(0),
  z: t.float32().default(0),              // hauteur (px) : soulevée par la main ou en vol
  st: t.uint8().default(0),               // 0 au sol, 1 tenue par la main, 2 en vol
  tx: t.float32().default(0),             // en vol : point d'impact (l'ombre et l'avertissement au sol)
  ty: t.float32().default(0),
}, "Prop");
export type Prop = SchemaType<typeof Prop>;

export const Heart = schema({
  x: t.number().default(0),
  y: t.number().default(0),
  hp: t.number().default(0),
  maxHp: t.number().default(0),
  pulse: t.float32().default(0),          // temps avant la prochaine onde
  rx: t.uint16().default(0), ry: t.uint16().default(0), rw: t.uint16().default(0), rh: t.uint16().default(0),   // chambre du cœur (tuiles)
}, "Heart");
export type Heart = SchemaType<typeof Heart>;

/** Salle annexée par le Maître (vision C6) : rect en tuiles, autel au centre ; v = purification 0–1, 2 = purifiée. */
export const Annex = schema({
  kind: t.string().default("nest"),
  x: t.number().default(0), y: t.number().default(0),
  rx: t.uint16().default(0), ry: t.uint16().default(0), rw: t.uint16().default(0), rh: t.uint16().default(0),
  v: t.float32().default(0),
}, "Annex");
export type Annex = SchemaType<typeof Annex>;

/** Herse posée par le Maître (vision C13) : tuiles « a,b,c », abaissée (down > 0) ou en recharge. */
export const Herse = schema({
  x: t.number().default(0), y: t.number().default(0),
  tiles: t.string().default(""),
  vert: t.boolean().default(false),        // barreaux alignés verticalement (couloir est-ouest)
  warn: t.float32().default(0),
  down: t.float32().default(0),
  cd: t.float32().default(0),
}, "Herse");
export type Herse = SchemaType<typeof Herse>;

/** Règne du Maître (vision, étape 2) : siège du cœur, marées, recharges des sorts de doctrine. */
export const Reign = schema({
  siege: t.array("string"),                // défenses proposées au Maître (palier de siège en attente)
  siegeT: t.float32().default(0),          // s pour choisir
  siegeStep: t.uint8().default(0),         // paliers déjà franchis
  heartShield: t.float32().default(0),     // s de bouclier du cœur
  collapse: t.float32().default(0),        // s avant que les grilles effondrées se relèvent
  tideT: t.float32().default(0),           // s avant la prochaine marée
  cdRaise: t.float32().default(0),
  cdWarcry: t.float32().default(0),
  build: t.array("string"),                // grimoire du Maître : pouvoirs équipés (3, puis 4 avec le marchand)
  ranks: t.map("uint8"),                   // rang de chaque pouvoir (absent = I)
  cdSab: t.float32().default(0),           // recharge du Sabotage
  go: t.float32().default(0),              // salon : s avant le lancement (tout le monde est prêt), 0 = pas de compte à rebours
  keys: t.uint8().default(0),              // clés en poche des héros (une ouvre la porte scellée d'un levier)
  cdHand: t.float32().default(0),          // recharge de la Main du Maître
  night: t.float32().default(0),           // s de Nuit noire restantes (ultime de L'Ombre)
  nightW: t.float32().default(0),          // s d'annonce avant que la nuit tombe
  cdNight: t.float32().default(0),         // recharge de la Nuit noire
  units: t.map("uint8"),                   // niveau des unités du Maître par espèce (absent = 1)
  chokes: t.string().default(""),          // seuils à herse « tx,ty;… » (milieux, en tuiles), désignés par le générateur
}, "Reign");
export type Reign = SchemaType<typeof Reign>;

/** Deathmatch (11/12) : réglages et état d'une partie héros contre héros. */
export const Match = schema({
  on: t.boolean().default(false),          // la salle est une arène de deathmatch
  fragLimit: t.uint8().default(15),
  minutes: t.uint8().default(8),
  bots: t.uint8().default(0),              // bots demandés au salon
  botLevel: t.uint8().default(0),          // difficulté des bots : 0 Facile, 1 Normal, 2 Difficile
  leader: t.string().default(""),          // id du joueur en tête
}, "Match");
export type Match = SchemaType<typeof Match>;

export const GameState = schema({
  phase: t.string().default("lobby"),
  match: Match,
  timer: t.float32().default(0),
  winner: t.string().default(""),
  endWhy: t.string().default(""),          // heart | time | invasion
  mapW: t.uint16().default(0),
  mapH: t.uint16().default(0),
  tiles: t.string().default(""),
  seed: t.uint32().default(0),
  entranceX: t.number().default(0),
  entranceY: t.number().default(0),
  entranceRoom: t.array("number"),        // x, y, w, h (en tuiles)
  mana: t.float32().default(0),
  manaMax: t.float32().default(0),
  gold: t.number().default(0),
  dark: t.float32().default(0),            // s restantes de Ténèbres
  cdDark: t.float32().default(0),          // recharges des sorts du Maître
  cdCurse: t.float32().default(0),
  cdOrder0: t.float32().default(0),        // recharges des attaques du boss incarné (R, T, Y)
  cdOrder1: t.float32().default(0),
  cdOrder2: t.float32().default(0),
  cdFreeze: t.float32().default(0),
  cdGust: t.float32().default(0),
  cdChamp: t.float32().default(0),         // s avant de pouvoir poser un autre champion
  cdThrow: t.float32().default(0),         // s avant le prochain lancer de caisse
  bossKind: t.string().default("boss"),     // boss choisi par le Maître
  biomePick: t.string().default("random"), // lieu choisi par le Maître dans le salon (« random » = au hasard)
  biome: t.string().default("crypt"),      // lieu de la partie en cours
  minutes: t.uint8().default(10),          // durée choisie par le Maître dans le salon (5, 10, 15 ou 20 min)
  runTime: t.uint16().default(600),        // durée (s) de la partie en cours, fixée au lancement
  // invasion : pillards évadés par la porte du donjon (côté ouest de la salle d'entrée)
  exitX: t.number().default(0),
  exitY: t.number().default(0),
  invasion: t.uint8().default(0),
  invasionMax: t.uint8().default(0),
  cdWave: t.float32().default(0),          // s avant la prochaine meute
  barricade: t.float32().default(1),       // état de la barricade de la porte (0–1)
  possessed: t.boolean().default(false),   // le Maître incarne un monstre (son boss ou un autre)
  possessId: t.string().default(""),       // id du monstre incarné
  dmKos: t.uint16().default(0),            // héros mis K.O. pendant la partie
  dmRenown: t.uint16().default(0),         // renommée gagnée par le Maître à la fin de la partie
  // progression du Maître
  dmLevel: t.uint8().default(1),
  dmXp: t.float32().default(0),
  dmXpNext: t.float32().default(0),
  dmTalents: t.map("uint8"),              // talent → rangs
  dmChoices: t.array("string"),           // 3 talents proposés
  dmPicks: t.uint8().default(0),          // niveaux en attente de choix
  // vision, étape 2
  assault: t.boolean().default(false),     // grilles du cœur levées (assaut final)
  doctrine: t.string().default("necro"),   // doctrine du Maître (choisie au salon)
  rg: Reign,                               // siège, marées, sorts de doctrine (sous-état : GameState est limité à 64 champs)
  annexes: t.map(Annex),
  herses: t.map(Herse),
  sluices: t.map(Herse),                   // écluses des Égouts (vision C13-C) : down = s d'inondation restantes
  features: t.map(Feature),
  zones: t.map(Zone),
  players: t.map(Player),
  monsters: t.map(Monster),
  traps: t.map(Trap),
  projectiles: t.map(Projectile),
  pickups: t.map(Pickup),
  props: t.map(Prop),
  heart: Heart,
}, "GameState");
export type GameState = SchemaType<typeof GameState>;
