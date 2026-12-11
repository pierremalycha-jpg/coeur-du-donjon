// ─────────────────────────────────────────────────────────────
//  Constantes de gameplay partagées client / serveur.
//  Tout l'équilibrage du prototype se règle ici.
// ─────────────────────────────────────────────────────────────

export const TILE = 32;
export const MAP_W = 128;   // carte 3,3 fois plus vaste qu'au début (72 × 52)
export const MAP_H = 96;

/** Pas fixe de simulation des entrées héros (client et serveur). */
export const INPUT_DT = 1 / 60;
/** Mémoire des touches du héros : un appui pendant la recharge reste valable ce temps-là (s). */
export const INPUT_BUFFER = 0.15;
/** Fréquence de simulation serveur (ms). */
export const SERVER_TICK_MS = 1000 / 60;
/** Fréquence d'envoi des patchs d'état (ms). */
export const PATCH_RATE_MS = 1000 / 30;

export const GAME = {
  maxHeroes: 4,
  prepTime: 90,           // s — phase de préparation du Maître du Donjon (45 avant la vision du 07/12 : plus de temps pour bâtir)
  goldToMana: 0.5,        // l'or non dépensé en préparation devient du mana à l'ouverture des portes (2 or = 1 mana)
  leverRefund: 60,        // or de reconstruction à chaque levier perdu, aussitôt converti en mana
  streakMalus: 50,        // un Maître qui a gagné ses 2 dernières parties démarre avec 50 d'or de moins
  runTime: 600,           // s — temps imparti aux héros par défaut (10 min, choisi au salon : voir DURATIONS)
  endTime: 30,            // s — écran de fin (et statistiques) avant retour au salon
  heartHp: 7000,             // PV du cœur pour 1 héros (8500 avant le 1er test réel du 06/12 : héros trop désavantagés)
  heartHpPerExtraHero: 0.8,  // +80 % par héros supplémentaire
  manaPerExtraHero: 0.35,    // +35 % de régénération de mana par héros supplémentaire
  heartRadius: 26,
  heartPulseEvery: 5,     // s — onde de choc défensive du cœur
  heartPulseRange: 4.5 * TILE,
  heartPulseDmg: 28,
  heartPulseKnock: 520,
  manaStart: 60,
  manaMax: 120,
  soulMana: 18,           // mana gagné par le Maître à chaque héros mis K.O.
  panicRegen: 1.4,        // régénération ×1,4 quand le cœur est sous 50 %
  manaRegenStart: 4,      // mana/s en début de partie
  manaRegenEnd: 6.5,      // mana/s en fin de partie (le MJ monte en puissance)
  prepGold: 350,
  heroVision: 7 * TILE,
  spawnMinDist: 7.5 * TILE, // le MJ ne peut pas faire apparaître dans la vision des héros
  trapMinDist: 4 * TILE,
  maxMonsters: 220,       // plafond, repaires et rejetons compris (110 avant le 06/12 au soir : Pierre veut 3 à 4 fois plus de repaires)
  potionDropChance: 0.2,
  orbChance: 0.05,        // orbe de vie lâché par un monstre posé (jamais par un rejeton de repaire)
  orbHeal: 0.15,          // … qui rend 15 % des PV max à qui le ramasse
};

// ── Durée des parties ─────────────────────────────────────────
// Le Maître choisit la durée au salon. Tout ce qui « monte » au fil de la partie (niveaux du Maître
// et rangs des repaires, niveaux des héros, rampe de mana, exploration des héros-bots) est étalé
// sur la durée choisie : le rythme reste le même, une partie longue est simplement plus ample.
export const DURATIONS = [5, 10, 15, 20];   // minutes proposées
export const DEFAULT_MINUTES = 10;
export const isDuration = (m: unknown): m is number => typeof m === "number" && DURATIONS.includes(m);
/** Durée de référence de l'équilibrage (les anciennes parties de 4 min). */
export const PACE_REF = 240;
/** Facteur de rythme : 1 pour 4 min, 2,5 pour 10 min, 5 pour 20 min. Les gains d'XP sont divisés par ce facteur. */
export const paceOf = (runTime: number) => Math.max(0.25, runTime / PACE_REF);
/** PV du cœur selon la durée : les héros ont plus de temps pour frapper (×1,2 à 5 min, ×2 à 10 min, ×3,3 à 20 min).
 *  Un peu moins que proportionnel : les héros jouaient trop désavantagés en vraie partie. */
export const heartPace = (runTime: number) => Math.pow(paceOf(runTime), 0.75);

/**
 * Habitants du donjon (08/12) : quelques meutes « natives » peuplent les salles dès l'ouverture,
 * pour que les héros montent de niveau même face à un Maître lent ou débutant.
 */
export const NATIVE = {
  packs: [3, 4, 5, 6],                       // meutes au départ, selon le nombre de héros (1 à 4)
  pack: ["grunt", "grunt", "archer"] as const,
  refill: 40,                                // s : une meute revient si l'effectif est sous celui du départ (jusqu'à l'ouverture des grilles)
  hide: 11 * TILE,                           // jamais à moins de 11 cases d'un héros
};
/**
 * Portes des leviers (08/12, revues le 09/12) : chaque salle de levier n'a qu'une entrée, fermée par une porte verrouillée.
 * Une clé l'ouvre : posée sur un socle (plus de coffre), gardée par des mini-boss natifs. Le levier, au centre, a ses gardes.
 */
export const KEYS = {
  guards: [1, 2, 2, 2],                      // champions gardiens par coffre, selon le nombre de héros (1 à 4)
  leverGuard: ["grunt", "archer"] as const,  // gardes postés autour de chaque levier, derrière sa porte (09/12 : ex-escorte des clés)
  champHp: 0.75,                             // × PV d'un champion posé par le Maître (même règle par héros en plus)
  door: 1.4 * TILE,                          // un héros qui touche la porte avec une clé en poche l'ouvre
  sealR: 10 * TILE,                          // un gardien parti à plus de 10 cases de sa clé ne la scelle plus (09/12 : bots bloqués)
};
/**
 * Salle du cœur (08/12, agrandie le 09/12) : une grande nef réservée dès le plan, dans un quart droit de la carte,
 * le cœur au centre sur un piédestal, entre deux rangées de piliers (colonnade), façon Dungeon Keeper.
 */
export const HEART_ROOM = {
  w: 21, h: 17,
  pillars: [[-7, -5], [-3, -5], [3, -5], [7, -5], [-7, 5], [-3, 5], [3, 5], [7, 5]] as [number, number][],
};

/** Salles spéciales placées par la génération du donjon. */
export type FeatureKind = "fountain" | "altar" | "treasure" | "lever";
export const ROOMS = {
  // Fontaine de soin : soigne les héros proches, puis se tarit (se remplit lentement)
  fountain: { radius: 1.7 * TILE, heal: 14, capacity: 260, refill: 2.5 },
  // Autel du pacte : rester 1 s dessus → +25 % de dégâts définitifs, mais maudit 12 s. Usage unique.
  altar: { radius: 1.1 * TILE, activate: 1.0, dmgMult: 1.25, curse: 12 },
  // Salle au trésor : 3 coffres, gardés par des monstres présents dès l'ouverture des portes
  treasure: { chests: 1, guards: ["brute", "archer", "grunt"] as const },
  // Bibliothèque : lire le grimoire (1 s) donne un sort à 3 charges (touche F). Une fois par héros.
  library: { radius: 1.2 * TILE, activate: 1.0, charges: 3 },
  // Forge : rester 1,5 s à l'enclume améliore l'arme (+1 niveau). Une fois par héros.
  forge: { radius: 1.2 * TILE, activate: 1.5 },
  // Prison : rester 2,5 s près de la cage libère un chevalier qui combat aux côtés des héros
  prison: { radius: 1.5 * TILE, activate: 2.5, guards: ["grunt", "archer", "grunt"] as const },
  // Leviers : la chambre du cœur reste fermée par des grilles tant que les héros ne les ont pas tous actionnés
  lever: { radius: 1.3 * TILE, activate: 1.5, count: 3 },
};
/** Chaînes (08/12) : rester 6 s près d'un levier actionné l'enchaîne ; le Maître ne peut plus le saboter. */
export const CHAINS = { time: 6, radius: 1.6 * TILE, decay: 0.15 };
/** Points de compétence des héros (08/12) : dépensés au camp (salle d'entrée, levier actionné) ou pendant la réapparition. */
export const CAMP = { leverRadius: 3 * TILE };
/**
 * Formes de salles du générateur (chacune sert une mécanique, cf. shared/dungeon.ts).
 * bridge : salles coupées par un gouffre, choisies parmi des salles dont halls grandes salles (hallW × hallH)
 *   posées au milieu de la carte (count par carte, sur la route d'un levier entre window
 *   du trajet, puis windowWide sur toute route d'objectif) ; côté long ≥ minLong, gouffre de width
 *   tuiles, chaque rive ≥ minHalf ; deux ponts si l'autre côté fait ≥ twoBridges, sinon un pont et un
 *   détour au plus detour fois plus long ; deux salles du pont à spread tuiles au moins l'une de l'autre.
 * cloister : îlot de roche central (anneau de ring tuiles), jamais sur la route d'un levier.
 * colonnade : deux rangées de piliers espacés de 2 tuiles, au plus share des salles.
 * doorShare : part des salles ordinaires dont les entrées deviennent des portes de 2 tuiles (doorDepth de goulet).
 * loopNeck : longueur des goulots posés sur les boucles (2 tuiles de large), à neckArenaGap tuiles des arènes au moins.
 * alcoveKept : part des culs-de-sac creusés (chacun garde un coffre) ; wingShare : salles en L ou en croix.
 */
export const LAYOUT = {
  bridge: { halls: 8, hallW: [13, 15] as [number, number], hallH: [11, 12] as [number, number], count: [2, 3] as [number, number], window: [0.35, 0.75] as [number, number], windowWide: [0.2, 0.9] as [number, number],
    minLong: 11, width: [2, 3] as [number, number], minHalf: 4, twoBridges: 10, detour: 1.4, spread: 22 },
  cloister: { count: [1, 2] as [number, number], min: [11, 9] as [number, number], ring: 3 },
  colonnade: { share: 0.15, min: [10, 8] as [number, number] },
  doorShare: 0.25, doorDepth: 3,
  loopNeck: [3, 5] as [number, number], neckArenaGap: 6,
  alcoveKept: 0.5, wingShare: 0.2,
};
/**
 * Chute dans un gouffre : un héros projeté au bord par un recul fort (Bourrasque, coup d'Ogre,
 * charge, caisse…) tombe : il perd une part de ses PV max et se relève sur la terre ferme la plus
 * proche, sonné (ralenti). Jamais en marchant ni en esquivant. minKnock en px/s.
 */
export const FALL = { minKnock: 300, dmg: 0.3, stun: 1.5 };
/**
 * Coup de pied des héros (08/12, à la Dark Messiah) : touche R ou clic molette. Peu de dégâts : il sert à gagner du temps.
 * Les petits monstres reculent et tombent à la renverse (down s), l'ogre et les pillards un peu moins longtemps ;
 * champions et boss ne font que reculer un peu. Poussé dans un gouffre, un petit monstre y tombe.
 * Sur la Main du Maître : elle recule et lâche le héros qu'elle tenait.
 */
export const KICK = {
  cd: 20, reach: 40, halfArc: 0.95, dmg: 4, knock: 600,
  down: 1.6, downBrute: 0.8, downScout: 1.1,
  bigKnock: 0.35, bossKnock: 0.12,   // part du recul pour les champions / les boss (jamais renversés)
  handKnock: 0.6, handStun: 0.5,
};
/**
 * Main du Maître (08/12) : touche U. Le Maître la fait descendre (son ombre prévient), puis la pilote en vue de dessus :
 * ZQSD, clic gauche = gifle (ou lancer le héros tenu), clic droit = saisir / reposer un héros.
 * Elle repart au bout de life s, quand le Maître la relâche (E) ou si les héros la détruisent (recharge plus longue).
 */
export const GIANT_HAND = {
  cost: 60, cd: 60, cdDead: 90,
  life: 22, descend: 1.0,
  land: { dmg: 12, radius: 48, knock: 420 },
  hpPerExtraHero: 0.5,
  radius: 16,
  slap: { cd: 0.9, windup: 0.3, reach: 58, halfArc: 1.0, dmg: 14, knock: 680, recover: 0.3 },
  grab: { cd: 5, windup: 0.4, reach: 44, hold: 3.5, struggle: 6, freeDmg: 0.12, heldSpeed: 0.75 },
  drop: { dmg: 6 },
  toss: { dmg: 10, knock: 820 },
  xp: 20,                     // XP du Maître par gifle ou lancer qui touche
};
/**
 * Arènes des leviers : grandes salles (une par quart de carte) où se dressent les leviers,
 * ceinturées de goulets. neck = profondeur du goulet (tuiles) devant chaque entrée,
 * margin = dégagement minimal entre une arène et les autres salles,
 * pillars = piliers autour du levier (décalage depuis le centre, en tuiles).
 */
/**
 * Vision C12 : forme du donjon. Taille selon le nombre de héros (1, 2, 3-4), anneaux d'après la marche depuis l'entrée,
 * boucles calculées, raccourcis ouverts par les leviers, niches secrètes, écluses des Égouts.
 */
export const SHAPE = {
  size: [[80, 60], [104, 78], [128, 96]] as [number, number][],
  rings: [0.33, 0.66] as [number, number],   // vestibule | carrefours et leviers | abords du cœur
  ringLairTier: 0,        // anneau du vestibule : repaires au rang I, quel que soit le niveau du Maître
  ringNearProd: 1.25,     // anneau des abords : +25 % de production
  loops: 6, loopReach: 34, // boucles : 6 au plus, entre salles à moins de 34 tuiles l'une de l'autre
  antechamber: 0.85,      // fontaine dans une salle proche du cœur (rang dans les salles triées par distance)
  shortcutWall: 7, shortcutGain: 14,   // raccourci : un tunnel de 7 tuiles au plus, qui fait gagner 14 tuiles de marche (vers l'entrée ou le cœur)
  secrets: 2, secretOpen: 1.0,   // s collé au mur pour l'ouvrir
  sluices: 3, sluiceR: 4, sluiceOn: 12, sluiceCd: 35,
};

/**
 * Parcours (refonte du 09/12) : camp isolé → couloir → carrefour → trois ailes (vestibule avec la porte du levier,
 * enfilade de salles, clé au bout) → antichambre (fontaine) → grilles → allée (salle du pont) → nef du cœur.
 * Tailles visées sur la grande carte (réduites sur les petites) : [largeur, hauteur] ou [[min, max], [min, max]].
 */
export const ROUTE = {
  camp: [10, 8] as [number, number],
  hub: [15, 13] as [number, number],
  ante: [13, 11] as [number, number],
  bridge: [15, 13] as [number, number],
  vest: [[9, 11], [8, 9]] as [[number, number], [number, number]],
  room: [[8, 12], [7, 10]] as [[number, number], [number, number]],
  vault: [12, 10] as [number, number],
  alcoves: 4,              // culs-de-sac à coffre sur la grande carte
};

export const ARENA = {
  w: [15, 17] as [number, number],
  h: [11, 13] as [number, number],
  margin: 6,
  neck: 4,
  pillars: [[-4, -3], [4, -3], [-4, 3], [4, 3]] as [number, number][],
};


/** Chevalier libéré de la prison (allié contrôlé par le serveur). */
export const ALLY = {
  name: "Chevalier captif", cls: "warrior" as const,
  hp: 190, speed: 175, dmg: 16, dmgPerLevel: 3, atkCd: 0.7, range: 52, halfArc: Math.PI / 3, knock: 240,
  aggro: 6 * TILE, follow: 2.2 * TILE,
};

/** Sorts de grimoire (bibliothèque), lancés avec F. Dégâts en multiples de l'attaque du héros. */
export type TomeKind = "meteor" | "chain" | "ward";
export const TOME_IDS: TomeKind[] = ["meteor", "chain", "ward"];
export const TOMES: Record<TomeKind, { name: string; desc: string }> = {
  meteor: { name: "Météore", desc: "Un rocher en feu s'écrase devant toi" },
  chain: { name: "Chaîne d'éclairs", desc: "La foudre rebondit d'ennemi en ennemi" },
  ward: { name: "Bénédiction", desc: "Rend l'équipe proche invulnérable 2,5 s et la soigne" },
};
export const TOME = {
  cd: 1.2,
  meteor: { dist: 150, delay: 0.6, radius: 85, mult: 3, knock: 420 },
  chain: { range: 260, jump: 150, n: 6, mult: 2 },
  ward: { radius: 200, invuln: 2.5, heal: 30 },
};

export const HERO = {
  radius: 12,               // rayon des coups reçus (inchangé : équilibrage des portées)
  // Corps contre les murs. 08/12 soir, après essai de Pierre : « encore une distance entre le joueur et le mur ». Corps ramené à 10 px
  // (0,31 tuile, proche de Doom : 16/64 = 0,25) et corps souple supprimé : on peut longer et toucher les murs.
  wallRadius: 10,
  // Accélération / freinage façon doom-like (taux par seconde, intégration implicite) : pleine vitesse en ~0,15 s,
  // arrêt en ~0,18 s. Assez court pour rester nerveux, assez long pour sentir l'élan (pas de « savonnette »).
  accel: 16,
  friction: 20,
  cornerSlide: 8,           // px : un coin de mur effleuré de moins de 8 px fait glisser au lieu d'arrêter net
  dashSpeed: 640,
  dashTime: 0.16,
  dashCd: 0.85,
  hurtInvuln: 0.45,
  comboWindow: 0.75,        // s — 3 coups enchaînés = coup final (guerrier)
  comboMult: 1.7,
  comboKnock: 520,
  respawn: 4,               // s (6 avant le 1er test réel)
  xpBase: 60,               // 170 avant la vision du 07/12 : un niveau toutes les 60-75 s (pilier « plus fort chaque minute »)
  xpPerLevel: 35,           // 100 avant
  leverPerk: 1,             // chaque levier actionné donne un point de compétence à tous les héros
  shareXp: 0.5,             // part d'XP donnée aux autres héros
};

// ── Classes de héros ──────────────────────────────────────────
export type HeroClass = "warrior" | "ranger" | "mage" | "priest";
export const CLASS_IDS: HeroClass[] = ["warrior", "ranger", "mage", "priest"];

export interface ClassDef {
  name: string;
  role: string;
  desc: string;
  attack: "melee" | "arrow" | "fire";
  hp: number; hpPerLevel: number;
  speed: number;          // px/s (réduit de 15 % le 06/12 : laisser au Maître le temps de voir venir)
  dmg: number; dmgPerLevel: number;
  atkCd: number;
  range: number;          // portée de mêlée (px)
  halfArc: number;        // demi-angle de l'arc de mêlée
  knock: number;
  skill: { name: string; desc: string; cd: number };
}

export const CLASSES: Record<HeroClass, ClassDef> = {
  warrior: {
    name: "Guerrier", role: "Tank · mêlée",
    desc: "Robuste. Le 3e coup enchaîné est un coup final dévastateur.",
    attack: "melee", hp: 125, hpPerLevel: 18, speed: 157, dmg: 14, dmgPerLevel: 4,
    atkCd: 0.3, range: 58, halfArc: Math.PI / 3, knock: 260,
    skill: { name: "Tourbillon", desc: "Frappe tout autour de lui et repousse", cd: 6 },
  },
  ranger: {
    name: "Archère", role: "Distance · mobile",
    desc: "Rapide et fragile. Tire des flèches à longue portée.",
    attack: "arrow", hp: 80, hpPerLevel: 12, speed: 179, dmg: 10, dmgPerLevel: 3,
    atkCd: 0.34, range: 0, halfArc: 0, knock: 120,
    skill: { name: "Volée", desc: "7 flèches en éventail", cd: 5 },
  },
  mage: {
    name: "Mage", role: "Zone · contrôle",
    desc: "Boules de feu qui explosent. Gèle les groupes de monstres.",
    attack: "fire", hp: 75, hpPerLevel: 11, speed: 157, dmg: 15, dmgPerLevel: 4,
    atkCd: 0.6, range: 0, halfArc: 0, knock: 180,
    skill: { name: "Nova de givre", desc: "Gèle et ralentit les monstres proches", cd: 8 },
  },
  priest: {
    name: "Prêtre", role: "Soutien · soins",
    desc: "Masse lourde. Ses alliés proches régénèrent leurs PV.",
    attack: "melee", hp: 100, hpPerLevel: 15, speed: 162, dmg: 12, dmgPerLevel: 3,
    atkCd: 0.4, range: 50, halfArc: Math.PI * 0.3, knock: 220,
    skill: { name: "Lumière sacrée", desc: "Soigne l'équipe proche et brûle les monstres", cd: 10 },
  },
};

/**
 * Tir chargé de l'archère (retour de test du 08/12) : un clic tire tout de suite ; garder le clic enfoncé
 * bande l'arc, relâcher tire une flèche lourde qui transperce tout. Même dégâts par seconde qu'en cadence
 * (≈ 3 flèches par seconde chargée), mais en une fois et à travers la file : on gagne en portée tactique, pas en puissance brute.
 */
export const CHARGE = {
  min: 0.35,        // s de maintien avant que le tir chargé compte
  full: 1.1,        // s pour une charge complète
  mult: 2.2,        // dégâts : × (1 + mult × charge) → ×3,2 à pleine charge
  knock: 2,         // recul × à pleine charge
  pierce: 99,       // à pleine charge : traverse tout ; sinon +3
};

/** Paramètres des compétences et projectiles des héros. */
export const SKILLS = {
  whirlwindRadius: 80, whirlwindMult: 1.6, whirlwindKnock: 480,
  volleyCount: 7, volleySpread: Math.PI / 6,
  novaRadius: 125, novaMult: 0.8, novaStun: 1.2, novaSlow: 3, slowFactor: 0.4,
  holyRadius: 170, holyHeal: 40, holyInvuln: 0.8,
  auraRadius: 130, auraRegen: 2.5,      // PV/s autour d'un prêtre vivant
};

export const HERO_PROJ = {
  h_arrow: { speed: 560, radius: 5, life: 0.85 },
  h_power: { speed: 780, radius: 7, life: 0.8 },     // tir chargé de l'archère
  fire: { speed: 380, radius: 8, life: 1.1, splash: 42 },
};

export type MonsterKind = "grunt" | "archer" | "brute" | "necro" | "boss" | "lich" | "spider" | "spiderling" | "mimic" | "scout" | "lair"
  | "warlord" | "bonelord" | "blackknight" | "hand" | "goblin" | "shade";
export interface MonsterDef {
  name: string; hp: number; speed: number; radius: number; dmg: number;
  range: number; windup: number; recover: number; xp: number;
  cost: number; prepCost: number; knock: number; aggro: number;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  grunt: { name: "Squelette", hp: 42, speed: 115, radius: 12, dmg: 12, range: 30, windup: 0.42, recover: 0.55, xp: 25, cost: 15, prepCost: 20, knock: 220, aggro: 9 * TILE },
  archer: { name: "Archer", hp: 30, speed: 100, radius: 11, dmg: 11, range: 7 * TILE, windup: 0.55, recover: 1.3, xp: 30, cost: 25, prepCost: 30, knock: 120, aggro: 10 * TILE },
  brute: { name: "Ogre", hp: 150, speed: 78, radius: 18, dmg: 28, range: 44, windup: 0.8, recover: 0.9, xp: 70, cost: 45, prepCost: 55, knock: 560, aggro: 8 * TILE },
  // Le nécromancien n'attaque pas : il garde ses distances et relève des squelettes.
  // Le frapper pendant son incantation (cercle violet) l'interrompt.
  // Boss : jamais posé par le Maître, il se réveille quand le cœur tombe à 50 %
  boss: { name: "Gardien du cœur", hp: 2200, speed: 70, radius: 24, dmg: 30, range: 58, windup: 0.85, recover: 0.8, xp: 300, cost: 0, prepCost: 0, knock: 620, aggro: 99 * TILE },
  lich: { name: "Liche", hp: 1000, speed: 62, radius: 18, dmg: 14, range: 8 * TILE, windup: 0.8, recover: 0.55, xp: 300, cost: 0, prepCost: 0, knock: 160, aggro: 99 * TILE },
  // L'Ombre (11/12) : boss traqueur qui voit dans le noir ; son ultime « Nuit noire » la fait surgir, pilotée par le Maître (voir NIGHT)
  shade: { name: "L'Ombre", hp: 1500, speed: 105, radius: 16, dmg: 22, range: 40, windup: 0.35, recover: 0.45, xp: 300, cost: 0, prepCost: 0, knock: 300, aggro: 99 * TILE },
  spider: { name: "Reine araignée", hp: 1600, speed: 96, radius: 22, dmg: 24, range: 40, windup: 0.5, recover: 0.6, xp: 300, cost: 0, prepCost: 0, knock: 420, aggro: 99 * TILE },
  // petite araignée pondue par la Reine (jamais posée par le Maître)
  spiderling: { name: "Araignée", hp: 16, speed: 150, radius: 8, dmg: 6, range: 18, windup: 0.3, recover: 0.5, xp: 8, cost: 0, prepCost: 0, knock: 80, aggro: 12 * TILE },
  // Mimique : coffre piégé par le Maître, qui mord le héros venu l'ouvrir puis se bat
  mimic: { name: "Mimique", hp: 110, speed: 128, radius: 13, dmg: 18, range: 30, windup: 0.35, recover: 0.6, xp: 60, cost: 0, prepCost: 0, knock: 300, aggro: 10 * TILE },
  // Pillard : lâché en meute par le Maître (« Invasion »), il n'attaque pas et court vers la sortie du donjon
  scout: { name: "Pillard", hp: 80, speed: 132, radius: 10, dmg: 0, range: 0, windup: 1, recover: 1, xp: 12, cost: 0, prepCost: 0, knock: 0, aggro: 0 },
  // Repaire : posé par le Maître, immobile, il produit des monstres d'une espèce (voir LAIR). Les héros peuvent le détruire.
  lair: { name: "Repaire", hp: 500, speed: 0, radius: 20, dmg: 0, range: 0, windup: 1, recover: 1, xp: 90, cost: 0, prepCost: 0, knock: 0, aggro: 0 },
  // Champions : mini-boss posés par le Maître dans le donjon (voir CHAMP)
  warlord: { name: "Seigneur ogre", hp: 560, speed: 74, radius: 19, dmg: 30, range: 46, windup: 0.8, recover: 0.9, xp: 200, cost: 0, prepCost: 0, knock: 560, aggro: 8 * TILE },
  bonelord: { name: "Roi des os", hp: 380, speed: 80, radius: 14, dmg: 13, range: 7 * TILE, windup: 0.8, recover: 0.7, xp: 200, cost: 0, prepCost: 0, knock: 150, aggro: 9 * TILE },
  blackknight: { name: "Chevalier noir", hp: 460, speed: 112, radius: 14, dmg: 22, range: 34, windup: 0.5, recover: 0.6, xp: 200, cost: 0, prepCost: 0, knock: 360, aggro: 9 * TILE },
  // Main du Maître (08/12) : le Maître la fait descendre dans le donjon et la pilote lui-même (voir GIANT_HAND)
  hand: { name: "Main du Maître", hp: 300, speed: 150, radius: 16, dmg: 14, range: 46, windup: 0.3, recover: 0.35, xp: 160, cost: 0, prepCost: 0, knock: 640, aggro: 0 },
  // Gobelin porteur (08/12) : va puiser au puits de mana et rapporte sa charge au cœur ; n'attaque pas (voir WELL)
  goblin: { name: "Gobelin porteur", hp: 55, speed: 96, radius: 10, dmg: 0, range: 0, windup: 1, recover: 1, xp: 18, cost: 0, prepCost: 0, knock: 0, aggro: 0 },
  necro: { name: "Nécromancien", hp: 60, speed: 82, radius: 12, dmg: 0, range: 7 * TILE, windup: 1.1, recover: 0.8, xp: 60, cost: 50, prepCost: 60, knock: 0, aggro: 10 * TILE },
};

export const BOSS = {
  wakeAt: 0.5,              // fraction des PV du cœur qui réveille le Gardien
  hpPerExtraHero: 1.0,
  enragedSpeed: 100,        // sous 50 % de PV : plus rapide, nova et invocations
  slamHalfArc: Math.PI * 0.45,
  charge: { windup: 0.75, speed: 540, time: 0.55, dmg: 26, knock: 680, minDist: 3 * TILE, maxDist: 9 * TILE },
  nova: { windup: 1.0, radius: 150, dmg: 24, knock: 520 },
  summonEvery: 11,          // s — squelettes invoqués en phase enragée
  atkCd: 1.1,
};
/**
 * Ordres du Maître au boss réveillé (3 par boss) : mana, recharge, nom.
 * 0 = attaque vers le point visé, 1 = mouvement/contrôle, 2 = invocation.
 */
export const BOSS_ORDERS: Record<"boss" | "lich" | "spider" | "shade", { name: string; desc: string; cost: number; cd: number }[]> = {
  boss: [
    { name: "Charge", desc: "Fonce vers le point visé", cost: 15, cd: 7 },
    { name: "Onde de choc", desc: "Repousse tout autour de lui", cost: 20, cd: 11 },
    { name: "Renforts", desc: "Invoque 3 squelettes", cost: 30, cd: 18 },
  ],
  lich: [
    { name: "Salve", desc: "Salve d'âmes vers le point visé", cost: 15, cd: 5 },
    { name: "Téléportation", desc: "Se téléporte au point visé", cost: 20, cd: 9 },
    { name: "Nécromancie", desc: "Relève 3 squelettes", cost: 30, cd: 18 },
  ],
  spider: [
    { name: "Bond", desc: "Bondit sur le point visé", cost: 15, cd: 7 },
    { name: "Toile", desc: "Crache une toile au point visé", cost: 15, cd: 6 },
    { name: "Couvée", desc: "Pond 4 araignées", cost: 30, cd: 16 },
  ],
  shade: [
    { name: "Bond", desc: "Bondit sur le point visé", cost: 15, cd: 6 },
    { name: "Hurlement", desc: "Repousse tout autour d'elle", cost: 20, cd: 11 },
    { name: "Ombres", desc: "Fait surgir 3 squelettes", cost: 30, cd: 18 },
  ],
};
export const BOSS_ORDER_RANGE = 10 * TILE;

/** Attaques du Gardien (champ Monster.atk pendant l'incantation). */
export const BATK = { SLAM: 0, CHARGE: 1, NOVA: 2, VOLLEY: 3, BLINK: 4, LEAP: 5, WEB: 6, QUAKE: 7, RAISE: 8 } as const;

/** Les boss que le Maître peut choisir (un seul se réveille par partie). */
export const BOSS_KINDS = ["boss", "lich", "spider", "shade"] as const;
export type BossKind = (typeof BOSS_KINDS)[number];
export const isBoss = (k: string): k is BossKind => (BOSS_KINDS as readonly string[]).includes(k);
/** Monstres que le Maître peut faire apparaître lui-même. */
export const DM_MONSTERS: MonsterKind[] = ["grunt", "archer", "brute", "necro"];
export const BOSS_INFO: Record<BossKind, { short: string; desc: string }> = {
  boss: { short: "Gardien", desc: "Colosse de mêlée : coup de masse, charge, onde de choc en rage." },
  lich: { short: "Liche", desc: "Mage à distance : salves d'âmes, se téléporte si on l'approche, relève des squelettes." },
  spider: { short: "Reine", desc: "Bondit sur les héros, crache des toiles qui ralentissent, pond des araignées." },
  shade: { short: "Ombre", desc: "Traqueuse qui voit dans le noir. Donne l'ultime Nuit noire (I) : le donjon s'éteint et tu la pilotes pour chasser les héros." },
};

/**
 * Nuit noire (11/12, demande de Pierre) : ultime du Maître qui a choisi L'Ombre comme boss.
 * Le donjon plonge dans un noir presque complet ; l'Ombre surgit au point visé et le Maître la pilote
 * (griffes au clic gauche, bond au clic droit). Elle voit dans le noir, les héros presque plus.
 * Contre-jeu : annonce avant la nuit, souffle et grognement audibles, yeux qui luisent, dégâts réduits
 * sur un héros entouré de ses alliés (le héros isolé est la proie), coup de pied qui l'étourdit, nuit
 * qui s'achève si on la blesse assez (elle fuit), coût et recharge élevés.
 */
export const NIGHT = {
  cost: 100, cd: 120, cdDead: 180,   // réglages de l'agent d'équilibrage (11/12)
  firstAt: 75,              // s après l'ouverture des portes avant la première nuit
  warn: 1.6,                // s d'annonce (les torches vacillent) avant le noir
  dur: 16,                  // s de nuit
  vision: 0.30,             // vision des héros × (≈ 2 cases : on voit tout juste l'Ombre armer sa griffe)
  lanternVision: 0.45,      // … avec la Lanterne
  minDist: 6 * TILE,        // l'Ombre surgit hors de portée immédiate des héros
  hp: 600, hpPerExtraHero: 0.5,   // un duo niveau 15 la repousse en ~11 s sur 16 : une nuit sur deux
  speed: 205,               // plus vive que tous les héros : on ne la distance pas, on lui fait face
  claw: { windup: 0.35, cd: 0.75, reach: 42, halfArc: 0.95, dmg: 14, knock: 260, recover: 0.25 },
  alone: { r: 3.5 * TILE, mult: 1.6, grouped: 0.6 },   // proie isolée ×1,8 ; héros épaulé ×0,7
  pounce: { windup: 0.4, cd: 4.5, dist: 4.5 * TILE, time: 0.3, dmg: 10, knock: 520 },
  kickStun: 1.2,            // un coup de pied l'étourdit (et annule son attaque)
  bossDmg: 1.25,            // le boss éveillé incarné de nuit frappe plus fort
  breath: 1.3,              // s entre deux souffles audibles
  xp: 18,                   // XP du Maître par coup qui porte
};

export const LICH = {
  volley: { n: 5, nRage: 8, spread: 0.55, speed: 250, life: 2.6, dmg: 14 },
  blink: { trigger: 2.8 * TILE, cd: 6, cdRage: 3.5, windup: 0.45, minDist: 5 * TILE, maxDist: 8 * TILE },
  atkCd: 1.4,
  keepAway: 4 * TILE,
  summonEvery: 9,
};
export const SPIDER = {
  biteHalfArc: Math.PI * 0.35,
  leap: { windup: 0.7, time: 0.45, radius: 70, dmg: 22, knock: 450, minDist: 2.5 * TILE, maxDist: 7 * TILE },
  web: { windup: 0.55, speed: 320, radius: 54, life: 9, cd: 5, range: 8 * TILE },
  enragedSpeed: 125,
  atkCd: 0.9,
  broodEvery: 8, broodN: 3,
  leapChance: 2.4,         // probabilité de bond par seconde quand un héros est à bonne distance
};
/** Ralentissement des héros pris dans une toile (même valeur côté client pour la prédiction). */
export const SLOW_MULT = 0.5;

export const NECRO = {
  castCd: 5.5,             // s entre deux incantations
  raiseRange: 6 * TILE,    // portée pour relever un squelette tombé
  raiseMax: 2,             // squelettes relevés par incantation
  corpseLife: 25,          // s pendant lesquelles un squelette tombé peut être relevé
};

export const ARROW = { speed: 340, radius: 5, life: 2.5 };

export type TrapKind = "spikes" | "flames" | "pit";
export interface TrapDef {
  name: string; cost: number; prepCost: number; dmg: number; trigger: number; radius: number;
  arm: number; active: number; cooldown: number;
}
export const TRAPS: Record<TrapKind, TrapDef> = {
  // Se déclenche quand un héros approche
  spikes: { name: "Pointes", cost: 12, prepCost: 15, dmg: 22, trigger: 16, radius: 20, arm: 0.45, active: 0.35, cooldown: 1.6 },
  // Mur de 3 cases en travers du couloir, qui crache du feu en rythme (dmg par tranche de FLAMES.tick)
  flames: { name: "Flammes", cost: 20, prepCost: 25, dmg: 9, trigger: 0, radius: 0, arm: 0.7, active: 1.6, cooldown: 2.2 },
  // Usage unique : le héros tombe et revient à l'entrée (l'esquive passe par-dessus)
  pit: { name: "Trappe", cost: 30, prepCost: 35, dmg: 12, trigger: 13, radius: 18, arm: 0.25, active: 0.8, cooldown: 0 },
};
export const FLAMES = { tick: 0.4, halfLen: 1.5 * TILE, halfWidth: 0.5 * TILE };

export type ItemKind =
  | "blade" | "trollheart" | "boots" | "potion"                 // communs
  | "flameblade" | "frostfang" | "thunder" | "bloodblade"       // armes rares (une seule à la fois)
  | "phoenix" | "aegis" | "hourglass" | "lantern"              // reliques légendaires (cumulables)
  | "colossus" | "bloodclaw";                                   // mains légendaires (09/12)
export type Rarity = "common" | "rare" | "epic";
export interface ItemDef { name: string; desc: string; rarity: Rarity; slot?: "weapon" | "relic" }
export const ITEMS: Record<ItemKind, ItemDef> = {
  blade: { name: "Lame affûtée", desc: "+5 dégâts", rarity: "common" },
  trollheart: { name: "Cœur de troll", desc: "+25 PV max", rarity: "common" },
  boots: { name: "Bottes ailées", desc: "+12 vitesse", rarity: "common" },
  potion: { name: "Potion", desc: "+50 PV", rarity: "common" },
  flameblade: { name: "Lame ardente", desc: "Les coups enflamment les ennemis", rarity: "rare", slot: "weapon" },
  frostfang: { name: "Croc de givre", desc: "Les coups ralentissent, parfois gèlent", rarity: "rare", slot: "weapon" },
  thunder: { name: "Marteau-tonnerre", desc: "Un coup sur 4 déclenche une chaîne d'éclairs", rarity: "rare", slot: "weapon" },
  bloodblade: { name: "Lame sanglante", desc: "Les coups rendent 10 % des dégâts en PV", rarity: "rare", slot: "weapon" },
  phoenix: { name: "Plume de phénix", desc: "Te relève une fois sur place à 50 % PV", rarity: "epic", slot: "relic" },
  aegis: { name: "Égide", desc: "Bloque un coup toutes les 10 s", rarity: "epic", slot: "relic" },
  hourglass: { name: "Sablier", desc: "Compétence : −25 % de recharge", rarity: "epic", slot: "relic" },
  lantern: { name: "Lanterne", desc: "Vision +30 %, résiste aux Ténèbres", rarity: "epic", slot: "relic" },
  colossus: { name: "Poings du colosse", desc: "Coup de pied : dégâts ×5, recharge divisée par 2", rarity: "epic", slot: "relic" },
  bloodclaw: { name: "Griffes sanglantes", desc: "Chaque ennemi abattu te rend 8 % de tes PV", rarity: "epic", slot: "relic" },
};
export const COMMON_ITEMS: ItemKind[] = ["blade", "trollheart", "boots", "potion"];
export const WEAPON_ITEMS: ItemKind[] = ["flameblade", "frostfang", "thunder", "bloodblade"];
export const RELIC_ITEMS: ItemKind[] = ["phoenix", "aegis", "hourglass", "lantern"];
/** Effets des armes rares ; « wl » (niveau de forge, 0–2) multiplie l'effet par 1 + 0,5 × wl. */
export const WEAPON = {
  flatDmg: 4,             // bonus de dégâts de toute arme rare
  forgeDmg: 5,            // bonus par niveau de forge
  maxForge: 2,
  burn: { dps: 7, time: 3 },
  frost: { slow: 1.4, freezeChance: 0.15, stun: 0.7 },
  thunder: { every: 4, n: 3, jump: 130, mult: 0.6 },
  blood: { leech: 0.1 },
};
export const RELIC = {
  phoenixHp: 0.5, phoenixInvuln: 2,
  aegisCd: 10,
  hourglass: 0.75,
  lanternVision: 1.3, lanternDark: 0.75,
  colossusDmg: 5, colossusCd: 0.5,   // Poings du colosse : coup de pied
  bloodclawHeal: 0.08,               // Griffes sanglantes : soin par ennemi abattu
};
/** Chances de trouver un objet rare : coffre ordinaire / coffre de la salle au trésor. */
export const LOOT = { chestRare: 0.25, treasureRelic: 0.5, bruteChest: 0.1 };
export const effMult = (wl: number) => 1 + 0.5 * wl;

export const HERO_COLORS = [0x4fc3f7, 0xffb74d, 0x81c784, 0xe57373];

export type Phase = "lobby" | "prep" | "run" | "end";
export type Role = "none" | "hero" | "dm";

/** États de monstre synchronisés (pour l'affichage des télégraphes). */
export const MST = { MOVE: 0, WINDUP: 1, RECOVER: 2, CHARGE: 3, LEAP: 4 } as const;
/** États de piège. */
export const TST = { IDLE: 0, ARMING: 1, ACTIVE: 2, COOLDOWN: 3 } as const;

export function xpForLevel(level: number) {
  return HERO.xpBase + HERO.xpPerLevel * (level - 1);
}
export function heroMaxHp(cls: string, level: number, bonus: number) {
  const c = CLASSES[cls as HeroClass] ?? CLASSES.warrior;
  return c.hp + c.hpPerLevel * (level - 1) + bonus;
}
export function heroDamage(cls: string, level: number, bonus: number) {
  const c = CLASSES[cls as HeroClass] ?? CLASSES.warrior;
  return c.dmg + c.dmgPerLevel * (level - 1) + bonus;
}
export function classOf(cls: string): ClassDef {
  return CLASSES[cls as HeroClass] ?? CLASSES.warrior;
}
export function manaRegenAt(elapsedRatio: number) {
  const r = Math.min(1, Math.max(0, elapsedRatio));
  return GAME.manaRegenStart + (GAME.manaRegenEnd - GAME.manaRegenStart) * r;
}

// ── Améliorations choisies à chaque niveau ────────────────────
export interface PerkDef { name: string; desc: string; max: number; cls?: HeroClass }

export const PERKS: Record<string, PerkDef> = {
  // communes
  vigor: { name: "Vigueur", desc: "+20 PV max", max: 5 },
  might: { name: "Puissance", desc: "+15 % de dégâts", max: 5 },
  swift: { name: "Célérité", desc: "+8 % de vitesse", max: 3 },
  haste: { name: "Frénésie", desc: "Attaques 15 % plus rapides", max: 3 },
  focus: { name: "Concentration", desc: "Compétence : −20 % de recharge", max: 3 },
  vampire: { name: "Vol de vie", desc: "Chaque coup porté soigne 2 PV", max: 3 },
  // guerrier
  cleave: { name: "Fendoir", desc: "Attaque plus large et plus longue", max: 2, cls: "warrior" },
  bulwark: { name: "Peau de fer", desc: "−15 % de dégâts subis", max: 3, cls: "warrior" },
  whirl: { name: "Cyclone", desc: "Tourbillon : +35 % de rayon et de dégâts", max: 2, cls: "warrior" },
  // archère
  pierce: { name: "Flèches perçantes", desc: "Les flèches traversent 2 ennemis de plus", max: 2, cls: "ranger" },
  multishot: { name: "Tir triple", desc: "Chaque tir lance 3 flèches", max: 1, cls: "ranger" },
  barrage: { name: "Barrage", desc: "Volée : +4 flèches", max: 2, cls: "ranger" },
  // mage
  inferno: { name: "Brasier", desc: "Explosions : +40 % de rayon", max: 2, cls: "mage" },
  frostbite: { name: "Morsure du givre", desc: "Nova : +40 % de rayon, gel plus long", max: 2, cls: "mage" },
  icefire: { name: "Feu glacé", desc: "Les explosions ralentissent les monstres", max: 1, cls: "mage" },
  // prêtre
  sanctuary: { name: "Sanctuaire", desc: "Aura : +40 % de rayon, régénération ×1,5", max: 2, cls: "priest" },
  radiance: { name: "Éclat divin", desc: "Lumière sacrée : +50 % de soins et de rayon", max: 2, cls: "priest" },
  resurrect: { name: "Résurrection", desc: "Lumière sacrée relève les alliés K.O. à portée", max: 1, cls: "priest" },
};

/** Nombre de cumuls d'une amélioration (fonctionne avec MapSchema côté client et serveur). */
export function perkCount(perks: { get(k: string): number | undefined } | undefined, id: string) {
  return perks?.get(id) ?? 0;
}
type Perks = Parameters<typeof perkCount>[0];

export const atkCdFor = (cls: string, p: Perks) => classOf(cls).atkCd * (1 - 0.15 * perkCount(p, "haste"));
export const skillCdFor = (cls: string, p: Perks) => classOf(cls).skill.cd * (1 - 0.2 * perkCount(p, "focus"));
export function meleeReach(cls: string, p: Perks) {
  const c = classOf(cls), k = perkCount(p, "cleave");
  return { range: c.range * (1 + 0.25 * k), halfArc: Math.min(Math.PI * 0.6, c.halfArc * (1 + 0.2 * k)) };
}
export const whirlRadius = (p: Perks) => SKILLS.whirlwindRadius * (1 + 0.35 * perkCount(p, "whirl"));
export const novaRadius = (p: Perks) => SKILLS.novaRadius * (1 + 0.4 * perkCount(p, "frostbite"));
export const holyRadius = (p: Perks) => SKILLS.holyRadius * (1 + 0.5 * perkCount(p, "radiance"));
export const auraRadius = (p: Perks) => SKILLS.auraRadius * (1 + 0.4 * perkCount(p, "sanctuary"));
export const splashRadius = (p: Perks) => HERO_PROJ.fire.splash * (1 + 0.4 * perkCount(p, "inferno"));

// ── Sorts du Maître du Donjon (phase d'exploration uniquement) ─
export type SpellKind = "dark" | "curse" | "freeze" | "gust" | "raise" | "warcry";
export const SPELL_IDS: SpellKind[] = ["freeze", "gust"];   // simplification du 07/12 : Ténèbres et Marquer retirés
export const SPELLS = {
  dark: {
    name: "Ténèbres", cost: 45, cd: 35, dur: 9,
    desc: "Toutes les torches du donjon s'éteignent 9 s : les héros n'y voient plus qu'à moitié aussi loin, seules la lave et la magie luisent encore",
    vision: 0.5,
  },
  // Marquer une proie (fusion de la Malédiction et de la Horde, vision du 07/12) : la cible subit plus de dégâts,
  // ne peut plus être soignée, et tous les monstres à portée la prennent en chasse.
  curse: {
    name: "Marquer une proie", cost: 30, cd: 20, dur: 8,
    desc: "Vise un héros : +50 % de dégâts subis, plus de soins, et tes monstres alentour le chassent",
    mult: 1.5, pick: 56, hunt: 14 * TILE,
  },
  rocks: {
    name: "Éboulement", cost: 25, cd: 8, delay: 1.2, radius: 70, dmg: 32, knock: 380,
    desc: "Des rochers tombent après un court avertissement (esquivables)",
  },
  // Gel : un cercle de givre se forme (annoncé), les héros restés dedans sont figés un court instant.
  // Contre-jeu : sortir du cercle ou l'esquiver ; un héros dégelé est immunisé quelques secondes.
  freeze: {
    name: "Gel", cost: 40, cd: 30, delay: 0.9, radius: 64, dur: 1.6, immune: 6,
    desc: "Un cercle de givre se forme puis fige les héros restés dedans 1,6 s (annoncé, esquivable)",
  },
  // Bourrasque : souffle qui repousse les héros loin du point visé (vers un piège, la lave, un repaire…)
  gust: {
    name: "Bourrasque", cost: 25, cd: 14, delay: 0.7, radius: 110, dmg: 6, knock: 900,
    desc: "Un souffle repousse les héros loin du point visé : vers un piège, la lave ou tes monstres",
  },
  // pouvoirs exclusifs des doctrines (vision C4)
  raise: { name: "Relever les morts", cost: 35, cd: 18, radius: 4 * TILE, n: 5, desc: "Nécromant : relève jusqu'à 5 squelettes tombés autour du point visé" },
  warcry: { name: "Cri de guerre", cost: 30, cd: 20, radius: 5 * TILE, dur: 8, desc: "Seigneur de guerre : tes monstres autour du point visé gagnent +40 % de vitesse et +30 % de dégâts pendant 8 s" },
  // Sabotage (08/12) : la main force un levier déjà actionné pendant 4 s, annoncé à tous les héros.
  // Contre-jeu : un héros qui revient au levier interrompt le sabotage ; un levier enchaîné est intouchable.
  sabotage: {
    name: "Sabotage", cost: 50, cd: 45, time: 4, guard: 3 * TILE,
    desc: "Vise un levier actionné : après 4 s annoncées, il retombe et les héros doivent le relancer. Un héros près du levier l'interrompt ; un levier enchaîné est intouchable",
  },
} as const;

// ── Grimoire du Maître (08/12) : 3 emplacements choisis au salon, améliorés en partie au marchand ──
// Le grimoire remplace les touches de sorts fixes : le Maître n'a toujours que 3 pouvoirs en main (pas de verbe en plus),
// mais il choisit lesquels. Le pouvoir de sa doctrine fait partie de la réserve (et seulement celui-là).
// 09/12 : les Ténèbres reviennent dans le grimoire (les torches s'éteignent pour de bon dans les deux vues)
export type PowerKind = "freeze" | "gust" | "curse" | "sabotage" | "dark" | "raise" | "warcry";
export const POWER_IDS: PowerKind[] = ["freeze", "gust", "curse", "sabotage", "dark", "raise", "warcry"];
export const isPower = (k: unknown): k is PowerKind => typeof k === "string" && (POWER_IDS as string[]).includes(k);
export const POWER_KEYS: Record<PowerKind, string> = { freeze: "g", gust: "f", curse: "k", sabotage: "l", dark: "o", raise: "j", warcry: "j" };
export const GRIMOIRE = {
  slots: 3,              // emplacements au départ
  maxSlots: 4,           // le 4e s'achète au marchand
  maxRank: 3,            // rangs I à III
  rankCd: 0.2,           // −20 % de recharge par rang au-delà du premier
  rankCost: 0.15,        // −15 % de mana par rang au-delà du premier
};
/** Pouvoirs que cette doctrine peut mettre dans son grimoire. */
export const powerPool = (doctrine: string): PowerKind[] =>
  POWER_IDS.filter((k) => (k !== "raise" && k !== "warcry") || (isDoctrine(doctrine) && DOCTRINES[doctrine].spells.includes(k)));
/** Grimoire par défaut : Gel, Bourrasque et le pouvoir de la doctrine (la partie se joue comme avant sans rien toucher). */
export const defaultBuild = (doctrine: string): PowerKind[] => ["freeze", "gust", isDoctrine(doctrine) ? (DOCTRINES[doctrine].spells[0] as PowerKind) : "raise"];
/** Grimoire valide : connu, dans la réserve de la doctrine, sans doublon, au plus n emplacements. */
export function buildValid(doctrine: string, list: unknown, n: number = GRIMOIRE.slots): PowerKind[] {
  const pool = powerPool(doctrine), out: PowerKind[] = [];
  if (Array.isArray(list)) for (const k of list) if (isPower(k) && pool.includes(k) && !out.includes(k) && out.length < n) out.push(k);
  return out;
}
export const powerCdMult = (rank: number) => 1 - GRIMOIRE.rankCd * Math.max(0, rank - 1);
export const powerCostMult = (rank: number) => 1 - GRIMOIRE.rankCost * Math.max(0, rank - 1);

// ── Marchand des ombres (08/12) : l'or gagné en partie achète talents, rangs de pouvoir et 4e emplacement ──
// Remplace le tirage de 3 talents au hasard à chaque niveau : même budget de puissance (≈ un achat par niveau), mais choisi.
export const MERCHANT = {
  goldPerLevel: 100,     // or à chaque niveau du Maître
  goldPerKo: 15,         // or à chaque héros mis K.O.
  talent: 100,           // prix d'un rang de talent
  rank: [0, 0, 110, 170],   // prix du rang II, puis III, d'un pouvoir
  slot: 150,             // 4e emplacement du grimoire
};

/** Rayon de vision des héros selon les Ténèbres (dark = temps restant) et la Lanterne. */
export const visionNow = (dark: number, lantern = false, night = 0) =>
  GAME.heroVision * (lantern ? RELIC.lanternVision : 1) * (night > 0 ? (lantern ? NIGHT.lanternVision : NIGHT.vision)
    : dark > 0 ? (lantern ? RELIC.lanternDark : SPELLS.dark.vision) : 1);
/** Distance minimale d'apparition : plus courte quand les héros sont dans le noir, plus longue avec la Lanterne. */
export const spawnMinDistNow = (dark: number, lantern = false) =>
  Math.max(4 * TILE, GAME.spawnMinDist * visionNow(dark, lantern) / GAME.heroVision);

// ── Progression du Maître : niveaux et talents (pendant la partie) ─
export const DM_PROG = {
  xpDmg: 1,          // XP par point de dégâts infligé aux héros
  xpKo: 25,          // XP par héros mis K.O.
  xpHeart: 0.05,     // XP par point de dégâts subi par le cœur (le Maître apprend de ses revers)
  xpPassive: 6,      // XP par seconde de partie (les repaires doivent atteindre le rang IV en fin de partie)
  maxLevel: 10,
};
/** XP pour passer du niveau l au suivant. */
export const dmXpForLevel = (l: number) => 120 + 120 * (l - 1);
export interface TalentDef { name: string; desc: string; max: number }
export const TALENTS: Record<string, TalentDef> = {
  reserves: { name: "Réserves abyssales", desc: "+30 mana max (et +30 mana tout de suite)", max: 2 },
  flux: { name: "Flux ténébreux", desc: "Régénération de mana +20 %", max: 2 },
  horde: { name: "Horde aguerrie", desc: "Tes nouveaux monstres ont +25 % de PV", max: 2 },
  fangs: { name: "Crocs empoisonnés", desc: "Tes monstres infligent +20 % de dégâts", max: 2 },
  thrift: { name: "Pacte d'avarice", desc: "Monstres et pièges coûtent 15 % moins cher", max: 2 },
  traps: { name: "Mécanismes cruels", desc: "Les pièges infligent +40 % de dégâts", max: 2 },
  arcane: { name: "Arcanes interdites", desc: "Recharge des sorts −25 %", max: 2 },
  souls: { name: "Moisson d'âmes", desc: "Un héros abattu rend +60 % de mana", max: 2 },
  colossus: { name: "Boss colossal", desc: "Ton boss a +20 % de PV max", max: 2 },
  elite: { name: "Élites", desc: "20 % de chances qu'un monstre invoqué soit une élite (PV ×2, dégâts +30 %)", max: 2 },
  dread: { name: "Regard de l'abîme", desc: "Tu peux faire surgir les monstres 15 % plus près des héros", max: 2 },
};
/** Secondes retirées par le Sablier noir (15 s pour une partie de 4 min). */
export const hourglassCut = (runTime: number) => Math.round(runTime * 0.0625);
export const TALENT_IDS = Object.keys(TALENTS);
type Talents = Parameters<typeof perkCount>[0];
const tk = (t: Talents, id: string) => perkCount(t, id);
export const DM_T = {
  manaMax: (t: Talents) => GAME.manaMax + 30 * tk(t, "reserves"),
  regen: (t: Talents) => 1 + 0.2 * tk(t, "flux"),
  monHp: (t: Talents) => 1 + 0.25 * tk(t, "horde"),
  monDmg: (t: Talents) => 1 + 0.2 * tk(t, "fangs"),
  cost: (t: Talents) => 1 - 0.15 * tk(t, "thrift"),
  trapDmg: (t: Talents) => 1 + 0.4 * tk(t, "traps"),
  spellCd: (t: Talents) => 1 - 0.25 * tk(t, "arcane"),
  soul: (t: Talents) => Math.round(GAME.soulMana * (1 + 0.6 * tk(t, "souls"))),
  bossHp: (t: Talents) => 1 + 0.2 * tk(t, "colossus"),
  elite: (t: Talents) => 0.2 * tk(t, "elite"),
  spawnDist: (t: Talents) => 1 - 0.15 * tk(t, "dread"),
};
export const ELITE = { hp: 2, dmg: 1.3, xp: 2 };

// ── Incarnation : le Maître prend le contrôle direct de son boss ─
export const POSSESS = {
  speed: 1.3,        // le boss incarné est plus vif que sous IA
  idle: 0.5,         // s sans entrée → le boss s'arrête
  minionSpeed: 1.25, // un monstre ordinaire incarné est un peu plus vif que sous IA
  windup: 0.8,       // … et frappe un peu plus vite
};

// ── Invasion : le Maître lâche des pillards vers la sortie du donjon ──
// Les héros perdent si trop de pillards s'échappent. Une meute grossit avec le nombre de héros :
// un héros seul à la porte ne peut pas tout arrêter, il en faut au moins deux (ou un sacrifice).
export const INVASION = {
  maxPacks: 3,          // jauge = 3 meutes entières (2 avant le 1er test réel) : le monde extérieur est envahi (victoire du Maître)
  packBase: 3,          // pillards par meute avec 1 héros…
  packPerHero: 2,       // … +2 par héros supplémentaire (4 héros : 9)
  costPer: 9,           // mana par pillard (4 héros : 81 mana la meute)
  cd: 30,               // s entre deux meutes
  firstAt: 12,          // s après l'ouverture des portes avant la première meute
  stagger: 0.3,         // s entre deux pillards qui sortent du terrier
  minPath: 30,          // tuiles de chemin minimum entre le terrier et la sortie (les héros ont le temps de réagir)
  escapeR: 20,          // px autour de la porte : le pillard est dehors
  knockResist: 0.15,    // les pillards encaissent le recul et ne s'arrêtent pas
  hpPerLevel: 0.15,     // PV des pillards +15 % par niveau moyen des héros au-delà du 1er
  dmXp: 15,             // XP du Maître par pillard évadé
  // Barricade de la porte : ralentit les pillards, s'use à chaque évasion, se répare en restant à côté
  barricadeR: 2.2 * TILE,
  barricadeSlow: 0.7,  // vitesse × des pillards dans la barricade (intacte)
  barricadeWear: 0.25,  // usure par pillard évadé (4 évasions la brisent)
  repairTime: 4,        // s pour la réparer entièrement (aucun pillard à côté)
  repairR: 1.6 * TILE,
};
/** Recharge entre deux meutes, étalée sur la durée de la partie (30 s pour 4 min, 75 s pour 10 min). */
export const invasionCd = (runTime: number) => Math.round(INVASION.cd * paceOf(runTime));
/** Délai avant la première meute (12 s pour 4 min, 30 s pour 10 min). */
export const invasionFirst = (runTime: number) => Math.round(INVASION.firstAt * paceOf(runTime));
export const packSize = (nHeroes: number) => INVASION.packBase + INVASION.packPerHero * Math.max(0, nHeroes - 1);
/** Pillards évadés qui font gagner le Maître (4 héros : 27, 1 héros : 9). */
export const invasionMax = (nHeroes: number) => INVASION.maxPacks * packSize(nHeroes);

// ── Repaires : le Maître ne pose plus ses monstres un par un ─────
// Un repaire produit en continu des monstres d'une espèce. Il grandit avec le niveau du Maître (rangs I à IV) :
// plus rapide, plus nombreux, des rejetons qui chassent les héros de plus en plus loin. Les héros peuvent le détruire.
export interface LairKindDef { every: number; cap: number; cost: number; prepCost: number }
// Intervalles de production +25 % après le 1er test réel (06/12) : trop de monstres pour les héros.
export const LAIR_KINDS: Record<"grunt" | "archer" | "brute" | "necro", LairKindDef> = {
  grunt: { every: 7.5, cap: 5, cost: 45, prepCost: 70 },
  archer: { every: 10, cap: 3, cost: 55, prepCost: 85 },
  brute: { every: 17.5, cap: 2, cost: 70, prepCost: 105 },
  necro: { every: 22.5, cap: 2, cost: 75, prepCost: 115 },
};
export const LAIR = {
  hpPerExtraHero: 0.5,   // PV +50 % par héros supplémentaire
  minGap: 3 * TILE,      // distance minimale entre deux repaires (5 avant)
  startDelay: 3,         // s après l'ouverture des portes avant les premiers rejetons
  // par rang (index 0 = rang I) :
  tierAt: [1, 4, 7, 10],             // niveau du Maître qui débloque le rang
  every: [1, 0.75, 0.55, 0.4],       // × intervalle de production
  cap: [1, 1.6, 2.4, 3.4],           // × rejetons vivants par repaire
  burst: [1, 2, 3, 4],               // rejetons par fournée
  hunt: [10, 16, 30, 999],           // tuiles (rang I : 0 avant le 11/12, les rejetons restaient chez eux) : distance (chemin) à laquelle les rejetons partent chasser les héros
  hp: [1, 1.25, 1.5, 1.9],           // × PV du repaire
  elite: [0, 0, 0.1, 0.2],           // chance d'élite en plus du talent
  max: [12, 16, 24, 32],             // repaires en même temps (3/4/6/8 avant le 06/12 au soir : Pierre en veut 3 à 4 fois plus)
  xpSpawn: 2,                        // XP du Maître par rejeton produit
  kidXp: 0.8,                        // un rejeton rapporte 80 % de l'XP normale aux héros (vision C2 : progression ressentie, sans exploser de niveau)
  kidPotion: 0.05,                   // … et lâche rarement une potion
};
export const LAIR_ROMAN = ["I", "II", "III", "IV"];
// ── Assaut final : les grilles du cœur sont levées ──────────────
// Retour de Pierre (06/12) : une fois les héros au cœur, le Maître n'avait plus rien à faire
// (invasion coupée, rejetons qui restent chez eux, impossible de poser quoi que ce soit près des héros).
export const ASSAULT = {
  every: 0.8,           // × intervalle de production des repaires
  placeDist: 4.5 * TILE, // distance minimale aux héros pour poser un repaire ou lâcher une horde (7,5 tuiles sinon)
  rushKind: "grunt" as const, // V : la meute devient une horde de squelettes qui charge les héros
};
/** Rang des repaires (0–3) selon le niveau du Maître. */
export const lairTier = (dmLevel: number) => { let t = 0; LAIR.tierAt.forEach((l, i) => { if (dmLevel >= l) t = i; }); return t; };
export const isLairKind = (k: unknown): k is keyof typeof LAIR_KINDS => typeof k === "string" && Object.hasOwn(LAIR_KINDS, k);
/** Rejetons vivants au plus pour un repaire de cette espèce et de ce rang. */
export const lairCap = (k: keyof typeof LAIR_KINDS, tier: number) => Math.round(LAIR_KINDS[k].cap * LAIR.cap[tier]);

// ── Main du Maître : saisir un piège, gifler un monstre ─────────
export const HAND = {
  slapHaste: 4,       // s de frénésie après une gifle
  slapSpeed: 1.5,     // vitesse × pendant la frénésie
  slapHp: 0.1,        // part des PV max perdue par le monstre giflé
  grabRadius: 18,     // px autour du curseur pour saisir un piège
  moveCost: 5,       // mana pour déplacer un piège une fois les portes ouvertes (gratuit en préparation)
  seenRange: 15 * TILE,  // les héros à cette distance devinent l'ombre de la main quand le Maître agit
};

// ── Mimique : le Maître piège un coffre fermé ────────────────────
export const MIMIC = {
  cost: 30, prepCost: 35,
  max: 2,             // coffres piégés en même temps
  bite: 28,           // dégâts de la morsure à l'ouverture (l'esquive passe au travers)
  biteKnock: 460,
  twitchMin: 4, twitchMax: 8,   // s entre deux tressaillements (l'indice pour les héros attentifs)
};

// ── Environnements : chaque donjon a son lieu, son terrain, son ambiance ──
export type Biome = "crypt" | "sewers" | "cavern" | "furnace";
export const BIOME_IDS: Biome[] = ["crypt", "sewers", "cavern", "furnace"];
export const BIOMES: Record<Biome, { name: string; desc: string }> = {
  crypt: { name: "Crypte", desc: "Dalles et piliers : des abris contre les tirs… pour tout le monde." },
  sewers: { name: "Égouts", desc: "Un canal au milieu des couloirs : l'eau ralentit les héros, les trottoirs restent secs." },
  cavern: { name: "Cavernes", desc: "Salles irrégulières, flaques et cristaux luisants." },
  furnace: { name: "Fournaise", desc: "Bassins de lave dans les salles : la lave brûle les héros (l'esquive la franchit)." },
};
export const isBiome = (k: unknown): k is Biome => typeof k === "string" && (BIOME_IDS as string[]).includes(k);
export const TERRAIN = {
  waterSlow: 0.7,     // vitesse × des héros dans l'eau (les monstres y sont habitués)
  lavaDmg: 6,         // dégâts par tranche dans la lave
  lavaTick: 0.4,      // s entre deux brûlures
};

// ── Renommée du Maître (d'une partie à l'autre) ─────────────────
// Gagnée à la fin de chaque partie jouée en Maître ; elle fait monter en
// rang (titre) et débloque des talents de départ. Le profil vit dans le
// navigateur du joueur : le serveur recalcule le rang et filtre les choix.
export interface DmRank { xp: number; title: string; slots: number; unlock: string[] }
export const DM_RANKS: DmRank[] = [
  { xp: 0, title: "Geôlier", slots: 0, unlock: [] },
  { xp: 80, title: "Gardien des cryptes", slots: 1, unlock: ["reserves", "flux"] },
  { xp: 220, title: "Seigneur des pièges", slots: 1, unlock: ["traps", "thrift"] },
  { xp: 450, title: "Maître des ombres", slots: 1, unlock: ["horde", "souls"] },
  { xp: 800, title: "Tyran des profondeurs", slots: 2, unlock: ["fangs", "arcane"] },
  { xp: 1300, title: "Fléau des héros", slots: 2, unlock: ["elite", "dread"] },
  { xp: 2000, title: "Souverain de l'abîme", slots: 2, unlock: ["colossus"] },
  // phase 2 de la roadmap : les rangs s'étalent sur une centaine de parties (≈ 110 de renommée par partie)
  { xp: 3000, title: "Architecte des oubliettes", slots: 2, unlock: [] },
  { xp: 4300, title: "Calamité couronnée", slots: 2, unlock: [] },
  { xp: 6000, title: "Cauchemar des tavernes", slots: 2, unlock: [] },
  { xp: 8200, title: "Empereur de sous la colline", slots: 2, unlock: [] },
  { xp: 11000, title: "Le Cœur incarné", slots: 2, unlock: [] },
];
/** Rang (indice dans DM_RANKS) atteint avec cette renommée. */
export function dmRankOf(xp: number) {
  let r = 0;
  for (let i = 0; i < DM_RANKS.length; i++) if (xp >= DM_RANKS[i].xp) r = i;
  return r;
}
/** Talents de départ débloqués jusqu'à ce rang. */
export const dmStartPool = (rank: number): string[] => DM_RANKS.slice(0, rank + 1).flatMap((r) => r.unlock);
/** Choix de talents de départ valides pour cette renommée (connus, débloqués, sans doublon, dans la limite des emplacements). */
export function dmStartValid(xp: number, start: unknown): string[] {
  const rank = dmRankOf(xp), pool = dmStartPool(rank), out: string[] = [];
  if (Array.isArray(start)) for (const id of start) {
    if (typeof id === "string" && pool.includes(id) && !out.includes(id) && out.length < DM_RANKS[rank].slots) out.push(id);
  }
  return out;
}
export const RENOWN = { base: 20, perLevel: 12, perKo: 6, win: 40 };
/**
 * Vision C11-B : Renommée des héros, de partie en partie. Elle ne donne aucune puissance brute :
 * des titres, et de nouveaux légendaires dans la réserve (2 de chaque au départ, tous au rang 2).
 */
export const HERO_RENOWN = {
  // phase 2 de la roadmap : 10 titres sur une centaine de parties (≈ 60 de renommée par partie)
  ranks: [0, 80, 220, 450, 800, 1300, 2000, 3000, 4300, 6000],
  titles: ["Vagabond", "Aventurier", "Pilleur de tombes", "Briseur de cœurs", "Légende du donjon",
    "Fléau des mimiques", "Héros de taverne", "Ami des leviers", "Terreur des Maîtres", "Celui dont on chante le nom"],
  colors: ["#c8c0b0", "#8fd0ff", "#ffd84a", "#ff8a2a", "#ff5a8a", "#9be39b", "#7fd0f0", "#d0a0ff", "#ff7070", "#fff0a0"],
  base: 15, perLever: 10, perKill: 0.25, perHeart: 1 / 150, win: 35, maxKills: 120,
  legBase: 2,
};
export const heroRankOf = (xp: number) => { let r = 0; HERO_RENOWN.ranks.forEach((v, i) => { if (xp >= v) r = i; }); return r; };
export const heroRenownFor = (h: { levers: number; kills: number; heart: number }, won: boolean) =>
  Math.round(HERO_RENOWN.base + HERO_RENOWN.perLever * h.levers + HERO_RENOWN.perKill * Math.min(h.kills, HERO_RENOWN.maxKills) + HERO_RENOWN.perHeart * h.heart + (won ? HERO_RENOWN.win : 0));
/** Légendaires disponibles dans la réserve selon le meilleur rang des héros présents. */
export const legendaryCount = (bestRank: number) => Math.min(4, HERO_RENOWN.legBase + bestRank);

/** Vision I9 : Épreuve (remplace l'autel du pacte) : un héros l'éveille, une meute d'élite surgit ; vaincue à temps, 2 objets rares, on en garde un. */
export const TRIAL = { activate: 1.0, time: 45, pack: 3, perHero: 1, ring: 3.5 * TILE, rarity: 1 };
/** Renommée gagnée par le Maître à la fin d'une partie. */
export const renownFor = (level: number, kos: number, won: boolean) =>
  RENOWN.base + RENOWN.perLevel * (level - 1) + RENOWN.perKo * Math.min(kos, 20) + (won ? RENOWN.win : 0);

// ── Champions : mini-boss que le Maître pose dans le donjon ─────
// Ils gardent l'endroit où on les pose (aux leviers, sur le chemin du cœur…) et se battent comme de petits boss,
// avec une attaque spéciale toujours annoncée au sol. Vaincu, un champion lâche un coffre.
export type ChampKind = "warlord" | "bonelord" | "blackknight";
export const CHAMP_IDS: ChampKind[] = ["warlord", "bonelord", "blackknight"];
export const isChamp = (k: unknown): k is ChampKind => typeof k === "string" && (CHAMP_IDS as string[]).includes(k);
export const CHAMP_INFO: Record<ChampKind, { short: string; desc: string; base: MonsterKind; scale: number; tint: number }> = {
  warlord: { short: "Ogre", desc: "Massue lourde et Séisme : un cercle rouge autour de lui, sortez-en.", base: "brute", scale: 1.3, tint: 0xff7050 },
  bonelord: { short: "Roi des os", desc: "Tire des éventails d'âmes à distance et relève des squelettes.", base: "necro", scale: 1.45, tint: 0x70f0c0 },
  blackknight: { short: "Chevalier", desc: "Rapide, il charge en ligne droite : écartez-vous du couloir rouge.", base: "grunt", scale: 1.55, tint: 0xb090ff },
};
export const CHAMP = {
  cost: 80, prepCost: 140,
  max: [1, 2, 2, 3],          // champions en même temps, selon le rang du Maître (niveaux 1 / 4 / 7 / 10)
  cd: 35,                     // s entre deux champions posés une fois les portes ouvertes
  hpPerExtraHero: 0.6,        // PV +60 % par héros supplémentaire
  hpPerDmLevel: 0.07,         // … et +7 % par niveau du Maître au moment de la pose
  dmg: 1,                     // × dégâts (les talents du Maître s'appliquent aussi)
  forget: 12 * TILE,          // au-delà, il cesse la poursuite et garde l'endroit où il se trouve
  chestRare: 0.6,             // vaincu : coffre (objet rare 60 %)
  quake: { cd: 7, windup: 1.1, radius: 96, dmg: 30, knock: 640 },
  volley: { cd: 2.6, n: 3, spread: 0.32, speed: 240, life: 2.2 },
  raise: { cd: 12, n: 2, max: 4 },
  charge: { cd: 5, windup: 0.8, speed: 470, time: 0.5, dmg: 26, knock: 600, minDist: 2.5 * TILE, maxDist: 8 * TILE },
  keepAway: 3.5 * TILE,       // le Roi des os garde ses distances
};
/** Champions en même temps au plus pour ce niveau du Maître. */
export const champMax = (dmLevel: number) => CHAMP.max[lairTier(dmLevel)];

// ── Caisses et tonneaux : la main du Maître les saisit et les lance ─────
/**
 * Objets cassables (retour de test du 08/12) : caisses, tonneaux, urnes et chandeliers se brisent sous les coups des héros.
 * Le butin reste modeste (un orbe de vie de temps en temps) pour ne pas déplacer l'équilibre ; le tonneau de poudre
 * brisé explose et blesse les monstres autour : une petite ruse pour les héros, et autant de projectiles en moins pour le Maître.
 */
export const BREAK = {
  hp: { crate: 2, barrel: 1, urn: 1, candle: 1 } as Record<string, number>,
  orb: { crate: 0.15, barrel: 0, urn: 0.3, candle: 0 } as Record<string, number>,
  radius: { crate: 13, barrel: 12, urn: 10, candle: 9 } as Record<string, number>,
  barrelMult: 1,          // explosion du tonneau brisé par un héros : dégâts aux monstres (× CRATE.barrel.dmg)
  perRoom: [1, 2],        // urnes et chandeliers en plus des caisses, par salle ordinaire
  candleChance: 0.4,      // part de chandeliers parmi eux
};
export const CRATE = {
  perRoom: [1, 3],            // caisses par salle ordinaire (au hasard dans cet intervalle)
  barrelChance: 0.3,          // part de tonneaux de poudre (explosion plus large, qui brûle)
  cost: 8,                    // mana par lancer
  cd: 1.2,                    // s entre deux lancers
  range: 9 * TILE,            // distance maximale du lancer depuis la caisse
  speed: 380,                 // px/s en vol (le temps de vol = l'avertissement au sol)
  minFlight: 0.55,            // s de vol au minimum
  hold: 8,                    // s : une caisse soulevée et pas lancée retombe toute seule
  crate: { radius: 42, dmg: 22, knock: 460 },
  barrel: { radius: 64, dmg: 30, knock: 560 },
  liftZ: 26,                  // px de hauteur quand la main la tient (les héros la voient flotter)
};

// ═════════════════════════════════════════════════════════════
//  Vision du 07/12, étape 2 : « le Maître règne jusqu'au bout »
// ═════════════════════════════════════════════════════════════

// ── C9 · Siège du cœur en 3 paliers ─────────────────────────────
// À l'ouverture des grilles puis à 66 % et 33 % des PV du cœur, le Maître choisit une défense parmi 3.
export type SiegeKind = "boss" | "collapse" | "horde";
export const SIEGE_IDS: SiegeKind[] = ["boss", "collapse", "horde"];
export const SIEGE = {
  at: [1, 0.66, 0.33],      // paliers (part des PV du cœur ; 1 = ouverture des grilles)
  choose: 12,               // s pour choisir, sinon la première défense est prise
  shield: 8,                // s de bouclier du cœur (« réveil » quand le boss est déjà levé)
  collapse: 15,             // s pendant lesquelles les grilles retombent
  hordeMult: 2,             // horde = 2 meutes de squelettes, gratuites
  info: {
    boss: { name: "Réveil du gardien", desc: "Ton boss se lève tout de suite (s'il est déjà levé : le cœur est invulnérable 8 s)." },
    collapse: { name: "Effondrement", desc: "Les grilles retombent 15 s : le cœur est hors d'atteinte, les héros sont coupés en deux." },
    horde: { name: "Renfort de la horde", desc: "Deux meutes de squelettes surgissent près des héros, et toutes tes marées sont lâchées." },
  } as Record<SiegeKind, { name: string; desc: string }>,
};

// ── C7 · Marées des repaires ────────────────────────────────────
// Les repaires ne produisent plus en continu : une marée toutes les 40 s, annoncée aux héros par un grondement.
// ── Puits de mana (08/12) : le Maître en exploite, des gobelins porteurs rapportent la mana au cœur ──
// Un clic sur un puits l'exploite (or en préparation, mana ensuite) : des gobelins sortent du cœur, vont puiser
// et reviennent verser leur charge. Ils n'attaquent pas ; les héros qui les abattent coupent la source.
export const WELL = {
  count: [2, 3, 3, 4],       // puits sur la carte selon le nombre de héros (1 à 4)
  prepCost: 60, cost: 50,    // pour exploiter un puits : or en préparation, mana ensuite
  goblins: 2,                // porteurs par puits exploité
  respawn: 20,               // s : un porteur abattu est remplacé au cœur
  fill: 2.5,                 // s à puiser
  load: 22,                  // mana par voyage
  reach: 1.2 * TILE,         // distance au puits ou au cœur pour puiser ou verser
  radius: 1.3 * TILE,        // rayon du puits (dessin, clic)
  minHeart: 14,              // tuiles de chemin au moins entre le cœur et un puits
  panic: 1.35,               // vitesse × d'un porteur qui voit un héros à moins de 4 cases
  potion: 0.25,              // un porteur chargé abattu lâche une potion
  xpDm: 4,                   // XP du Maître par charge versée
};

// ── Niveaux des unités (08/12) : le Maître dépense sa mana pour renforcer une espèce, du niveau 1 au niveau 5 ──
// Tous les monstres de l'espèce sont concernés, ceux déjà en jeu compris. Les meutes natives (habitants) n'en profitent pas.
export const UNIT_KINDS = ["grunt", "archer", "brute", "necro"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];
export const isUnitKind = (k: unknown): k is UnitKind => typeof k === "string" && (UNIT_KINDS as readonly string[]).includes(k);
export const UNIT_LV = {
  max: 5,
  cost: [0, 0, 50, 75, 100, 120],   // mana pour passer au niveau 2, 3, 4, 5
  hp: 0.25,                          // +25 % de PV par niveau au-delà du 1er (niveau 5 : ×2)
  dmg: 0.15,                         // +15 % de dégâts par niveau (niveau 5 : ×1,6)
  xp: 0.2,                           // +20 % d'XP pour les héros par niveau (un monstre plus fort rapporte plus)
};
export const unitHp = (lv: number) => 1 + UNIT_LV.hp * Math.max(0, lv - 1);
export const unitDmg = (lv: number) => 1 + UNIT_LV.dmg * Math.max(0, lv - 1);
export const unitXp = (lv: number) => 1 + UNIT_LV.xp * Math.max(0, lv - 1);
export const UNIT_ROMAN = ["", "I", "II", "III", "IV", "V"];
export const UNIT_NAMES: Record<UnitKind, string> = { grunt: "squelettes", archer: "archers", brute: "ogres", necro: "nécromanciens" };

// ── Menace (11/12, retours de Pierre et ses frères) : le Maître était vite débordé, les héros ne sentaient aucun danger.
// Journal des 4 vraies parties : héros vainqueurs 4/4, 0 à 3 K.O. par partie, héros niveau 11 à 24 contre Maître niveau 6 à 8,
// cœur fondu en 1 à 3 min une fois les grilles levées, mana du Maître pleine 42 % du temps (perdue faute de la dépenser).
export const THREAT = {
  // Les monstres suivent le niveau moyen des héros : les héros restent plus forts chaque minute, mais le donjon s'endurcit avec eux
  hpPerLv: 0.18,         // +18 % de PV par niveau moyen au-delà du 1er (niveau 11 : ×2,8 ; le héros, lui, frappe ×3,9 plus fort)
  dmgPerLv: 0.11,        // +11 % de dégâts (niveau 11 : ×2,1 ; PV du héros ×2,4), onde du cœur comprise
  maxLv: 20,             // au-delà, plus rien ne monte
  heartArmorPerLv: 0.08, // le cœur encaisse ÷(1 + 8 % par niveau moyen) : niveau 11 → ÷1,8
  // Mort d'un héros (choix de Pierre, 11/12) : l'attente grandit avec son niveau (4 s au niveau 1, 9 s au niveau 11, 12 s au plus)
  respawnPerLv: 0.5, respawnMax: 12,
  // Traque : la mana que le Maître laisse déborder (mana pleine) n'est plus perdue, le donjon s'en sert seul
  // pour lâcher une meute qui chasse les héros. Un Maître débordé met quand même la pression.
  hunt: { mana: 60, gap: 30, pack: ["grunt", "grunt", "archer"] as const, from: 12 * TILE, to: 26 * TILE },
};
/** Niveau moyen des héros ramené à la menace (1 = rien de plus). */
export const threatLv = (avg: number) => Math.max(0, Math.min(THREAT.maxLv, avg) - 1);
export const threatHp = (avg: number) => 1 + THREAT.hpPerLv * threatLv(avg);
export const threatDmg = (avg: number) => 1 + THREAT.dmgPerLv * threatLv(avg);
export const heartArmor = (avg: number) => 1 + THREAT.heartArmorPerLv * threatLv(avg);
export const respawnFor = (level: number) => Math.min(THREAT.respawnMax, HERO.respawn + THREAT.respawnPerLv * Math.max(0, level - 1));

// Le Maître peut retenir jusqu'à 2 marées (les repaires gonflent à vue) pour les lâcher au moment choisi (touche X).
export const TIDE = { every: 40, warn: 2, first: 6 };
/** Salon (08/12) : tout le monde se déclare prêt, puis compte à rebours avant le lancement. */
export const LOBBY = { countdown: 3 };

// ── C6 · Territoire : salles annexées, purifiables par les héros ─
// Simplification du 07/12 : une seule sorte de salle annexée (le Nid), plus de choix à faire défiler.
export type AnnexKind = "nest";
export const ANNEX_IDS: AnnexKind[] = ["nest"];
export const ANNEX = {
  max: 3,
  prepCost: 80, cost: 60,         // or en préparation, mana ensuite
  purify: 3,                      // s sur l'autel de la salle vidée de ses monstres
  radius: 1.4 * TILE,             // rayon de l'autel
  nest: 1.4,                      // × production des repaires de la salle
  altarMana: 1,                   // mana/s
  info: {
    nest: { name: "Nid", desc: "Les repaires de la salle produisent 40 % de monstres en plus, et tu gagnes +1 mana/s tant qu'elle n'est pas purifiée." },
  } as Record<AnnexKind, { name: string; desc: string }>,
};
export const isAnnexKind = (k: unknown): k is AnnexKind => typeof k === "string" && (ANNEX_IDS as string[]).includes(k);

// ── C13-B · Herses posées par le Maître ─────────────────────────
// En préparation, sur un goulet (2 à 4 cases de large) qui laisse toujours un autre chemin.
// En partie, un clic de la main l'abaisse 15 s (recharge 40 s), après 0,6 s d'annonce.
export const HERSE = { max: 4, prepCost: 40, maxLen: 4, down: 15, cd: 40, warn: 0.6 };

// ── C4 · Doctrines du Maître (choisies au salon, affichées aux héros) ──
export type DoctrineKind = "necro" | "warlord";
export const DOCTRINE_IDS: DoctrineKind[] = ["necro", "warlord"];
// Simplification du 07/12 : une doctrine = un passif + UN pouvoir (touche J) + une faiblesse.
export const DOCTRINES: Record<DoctrineKind, { name: string; passive: string; spells: string[]; weak: string }> = {
  necro: {
    name: "Nécromant",
    passive: "Un squelette sur trois se relève une fois après sa mort.",
    spells: ["raise"],
    weak: "Ses monstres ont 10 % de PV en moins.",
  },
  warlord: {
    name: "Seigneur de guerre",
    passive: "Champions : +1 en même temps et +25 % de PV.",
    spells: ["warcry"],
    weak: "Ses pièges coûtent 30 % de plus.",
  },
};
export const isDoctrine = (k: unknown): k is DoctrineKind => typeof k === "string" && (DOCTRINE_IDS as string[]).includes(k);
export const NECRO_RISE = 0.33;
export const WARCRY = { speed: 1.4, dmg: 1.3 };

// ── C10 · Némésis ───────────────────────────────────────────────
export const NEMESIS = { hp: 1.5, xp: 3 };
const NEM_A = ["Grokk", "Morvax", "Skarn", "Vilgor", "Thrask", "Uldra", "Brok", "Zéphyr", "Kragg", "Ossian"];
const NEM_B = ["Mangeur d'Archères", "Briseur de Boucliers", "Fléau des Mages", "Tueur de Prêtres", "Croque-Héros", "l'Implacable", "le Rancunier"];
export const nemesisName = (cls: string, seed: number) => {
  const a = NEM_A[seed % NEM_A.length];
  const b = cls === "ranger" ? NEM_B[0] : cls === "warrior" ? NEM_B[1] : cls === "mage" ? NEM_B[2] : cls === "priest" ? NEM_B[3] : NEM_B[4 + (seed % 3)];
  return `${a}, ${b}`;
};
