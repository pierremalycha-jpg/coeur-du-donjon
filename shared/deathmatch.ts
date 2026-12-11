// ─────────────────────────────────────────────────────────────
//  Mode Deathmatch (11/12) : héros contre héros, chacun pour soi.
//  Réglages, objets de la carte et générateur d'arène.
//  Tout l'équilibrage du mode se règle ici (voir aussi tools/test-deathmatch.ts).
// ─────────────────────────────────────────────────────────────
import { TILE, type Biome, type HeroClass } from "./constants";
import { CHASM, FLOOR, LAVA, WALL, WATER, mulberry32 } from "./dungeon";

/** Règles d'une partie. */
export const DMATCH = {
  maxPlayers: 8,
  fragLimits: [10, 15, 25] as const,     // proposés au salon
  fragDefault: 15,
  minutes: [5, 8, 12] as const,
  minutesDefault: 8,
  /** Difficulté des bots (11/12, Pierre : « trop durs ») : 0 Facile (défaut), 1 Normal, 2 Difficile (réglage de l'agent d'équilibrage).
   *  aimErr : erreur de visée ; react : retard de lecture du mouvement (s) ; dodge : chance d'esquiver un projectile ;
   *  zig/close : zigzag et envie de combler la distance ; wait : temps (s) à garder la cible en vue avant de frapper ;
   *  dmg : dégâts des bots sur un joueur humain. */
  botLevels: [
    { name: "Facile", aimErr: 0.24, react: 0.6, dodge: 0.06, zig: 0.25, close: 0.01, wait: 0.45, dmg: 0.7 },
    { name: "Normal", aimErr: 0.15, react: 0.4, dodge: 0.16, zig: 0.4, close: 0.022, wait: 0.22, dmg: 0.85 },
    { name: "Difficile", aimErr: 0.09, react: 0.25, dodge: 0.3, zig: 0.55, close: 0.04, wait: 0, dmg: 1 },
  ],
  botLevelDefault: 0,
  /** Portée de mêlée en arène (×) : on frappe un adversaire qui bouge vite, vu avec un léger retard réseau. */
  meleeReach: 1.25,
  level: 4,                // niveau fixe des héros (pas d'XP en deathmatch) : les dégâts de base de la classe à ce niveau
  respawn: 2.5,            // s avant de réapparaître
  spawnInvuln: 1.2,        // s d'invulnérabilité à la réapparition (coupée dès qu'on attaque)
  endTime: 12,             // s d'écran de fin avant le retour au salon
  suicide: 1,              // frag perdu en tombant ou en brûlant tout seul
  /** Multiplicateurs de dégâts héros → héros (les dégâts de base sont faits pour des monstres). */
  pvp: { warrior: 0.7, ranger: 0.9, mage: 1.15, priest: 1.2 } as Record<HeroClass, number>,
  /** PV max en deathmatch (remplacent ceux de la classe). */
  hp: { warrior: 165, ranger: 110, mage: 105, priest: 145 } as Record<HeroClass, number>,
  /** Vitesse de course en deathmatch (px/s, remplace celle de la classe) : écarts resserrés pour que la mêlée puisse rattraper un tireur qui recule. */
  speed: { warrior: 172, ranger: 166, mage: 164, priest: 172 } as Record<HeroClass, number>,
  /** Soin du prêtre en deathmatch : sa Lumière ne soigne que lui. */
  selfHealMult: 1.5,
  /** Régénération propre du prêtre (PV/s, il n'a pas d'aura pour les autres en deathmatch). */
  priestRegen: 3,
  lavaDps: 30,
  /** Séries d'éliminations annoncées à tous. */
  streaks: [[3, "Série de 3"], [5, "Carnage"], [8, "Inarrêtable"], [12, "Divin"]] as const,
  /** Recul entre héros (× celui de l'arme) : les flèches et boules de feu ne doivent pas tenir la mêlée à distance ;
   *  le coup de pied garde tout son recul (c'est son rôle : pousser dans le vide). */
  knock: { melee: 0.7, ranged: 0.4, kick: 1 },
  /** Coup plongeant : frapper en retombant d'un saut ajoute des dégâts. */
  plungeMult: 1.3,
};

/** Mouvement façon Quake (seulement en deathmatch, voir shared/movement.ts). */
export const DM_MOVE = {
  gravity: 980,            // px/s²
  jumpV: 300,              // px/s : ~46 px de haut, 0,61 s en l'air
  airAccel: 2.2,           // part de la vitesse gagnée par seconde dans la direction voulue (contrôle en l'air)
  hopBoost: 1.07,          // saut enchaîné à la réception (touche gardée) : +7 % de vitesse…
  hopMax: 1.7,             // …jusqu'à 1,7 × la vitesse de course
  crouchMult: 0.5,         // vitesse accroupi
  slideSpeed: 1.75,        // glissade : élan à 1,75 × la vitesse de course
  slideTime: 0.75,         // s
  slideFriction: 1.4,      // freinage pendant la glissade (taux par seconde)
  slideCd: 0.9,            // s avant la glissade suivante
  slideMin: 0.7,           // il faut courir à 70 % de sa vitesse au moins pour glisser
  clearH: 6,               // px : au-dessus de cette hauteur, on survole gouffres et lave
  padV: 520,               // tremplin : vitesse verticale
  padR: 16,                // px : rayon du tremplin
  hitH: 34,                // px : écart de hauteur au-delà duquel un coup de mêlée passe sous les pieds
  projH: 40,               // px : au-delà, les projectiles passent sous le sauteur
  crouchHitR: 9,           // rayon touché accroupi ou en glissade (12 debout)
};

export type DmItem = "dm_hp" | "dm_mega" | "dm_armor" | "dm_shard" | "dm_shield" | "dm_rage" | "dm_haste" | "dm_regen" | "dm_ghost" | "dm_arcane";

/** Objets posés sur la carte : effet, réapparition, nom et texte affichés. */
export const DM_ITEMS: Record<DmItem, { name: string; desc: string; respawn: number; v: number; t?: number; big?: boolean }> = {
  dm_hp: { name: "Potion", desc: "+25 PV", respawn: 15, v: 25 },
  dm_mega: { name: "Cœur de vie", desc: "+75 PV, jusqu'à 150 % du maximum", respawn: 35, v: 75, big: true },
  dm_armor: { name: "Armure", desc: "+50 d'armure : elle encaisse 60 % des coups", respawn: 25, v: 50 },
  dm_shard: { name: "Éclat d'armure", desc: "+10 d'armure", respawn: 12, v: 10 },
  dm_shield: { name: "Bouclier", desc: "Bulle qui encaisse 60 dégâts (12 s)", respawn: 40, v: 60, t: 12, big: true },
  dm_rage: { name: "Rage", desc: "Dégâts × 1,75 pendant 12 s", respawn: 60, v: 1.75, t: 12, big: true },
  dm_haste: { name: "Célérité", desc: "+35 % de vitesse, attaques +30 % (12 s)", respawn: 45, v: 0.35, t: 12 },
  dm_regen: { name: "Régénération", desc: "+6 PV par seconde (15 s)", respawn: 45, v: 6, t: 15 },
  dm_ghost: { name: "Ombre", desc: "Presque invisible pendant 15 s (une attaque te dévoile 1 s)", respawn: 50, v: 0, t: 15 },
  dm_arcane: { name: "Fiole d'arcane", desc: "Compétence, esquive et coup de pied rechargés", respawn: 30, v: 0 },
};
export const DM_ITEM_IDS = Object.keys(DM_ITEMS) as DmItem[];
/** Couleur de chaque objet (halo, lumière, fil d'événements). */
export const DM_ITEM_COLOR: Record<DmItem, number> = {
  dm_hp: 0xff5060, dm_mega: 0xff4fb0, dm_armor: 0xc8d0ff, dm_shard: 0x8fb0ff, dm_shield: 0x50e8ff,
  dm_rage: 0xff3020, dm_haste: 0xffd040, dm_regen: 0x70ff80, dm_ghost: 0xa070ff, dm_arcane: 0x5090ff,
};
export const isDmItem = (k: unknown): k is DmItem => typeof k === "string" && k in DM_ITEMS;
/** Buffs temporaires (map Player.buffs : genre → s restantes). */
export const DM_BUFFS = ["dm_rage", "dm_haste", "dm_regen", "dm_ghost", "dm_shield"] as const;

/** Armure : part des dégâts encaissée par l'armure, plafond ; surplus de PV (Cœur de vie) qui s'écoule. */
export const DM_ARMOR = { absorb: 0.6, max: 100, overMax: 1.5, overDecay: 2 };

// ── Arène ─────────────────────────────────────────────────────

export interface ArenaPad { x: number; y: number; tx: number; ty: number }
export interface Arena {
  w: number; h: number;
  tiles: Uint8Array;
  spawns: { x: number; y: number }[];
  items: { kind: DmItem; x: number; y: number }[];
  pads: ArenaPad[];
  /** Salle centrale (tuiles) : sert de « salle d'entrée » au rendu. */
  center: { x: number; y: number; w: number; h: number };
  biome: Biome;
}

export const ARENA_W = 41;
export const ARENA_H = 31;

/**
 * Arène symétrique (les quatre quarts se répondent : personne n'a un meilleur côté).
 * Quatre salles d'angle reliées par un couloir de ronde, un atrium au centre avec une fosse (gouffre,
 * lave ou eau profonde selon le lieu) et une île où attend la Rage, atteinte au tremplin ou d'un saut glissé.
 */
export function generateArena(seed: number, biome: Biome): Arena {
  const W = ARENA_W, H = ARENA_H, rnd = mulberry32(seed);
  const t = new Uint8Array(W * H).fill(WALL);
  const hazard = biome === "furnace" ? LAVA : CHASM;
  const set = (x: number, y: number, v: number) => { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) t[y * W + x] = v; };
  /** Rectangle reproduit dans les 4 quarts (x, y : coin haut-gauche dans le quart haut-gauche). */
  const rect4 = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      set(x, y, v); set(W - 1 - x, y, v); set(x, H - 1 - y, v); set(W - 1 - x, H - 1 - y, v);
    }
  };
  const cx = (W - 1) / 2, cy = (H - 1) / 2;   // 20, 15
  // salles d'angle et couloir de ronde
  rect4(2, 2, 9, 8, FLOOR);
  rect4(9, 3, 20, 5, FLOOR);          // haut
  rect4(3, 8, 5, 15, FLOOR);          // côté
  // atrium
  rect4(13, 10, 20, 15, FLOOR);
  // liaisons couloir → atrium (au milieu de chaque côté)
  rect4(19, 5, 20, 10, FLOOR);
  rect4(5, 14, 13, 15, FLOOR);
  // passage en diagonale : salle d'angle → coin de l'atrium (une boucle de plus)
  rect4(9, 7, 13, 9, FLOOR);
  rect4(11, 9, 13, 10, FLOOR);
  // fosse et île centrale
  rect4(15, 12, 20, 15, hazard);
  rect4(19, 14, 20, 15, FLOOR);       // île 3 × 3 au centre
  // piliers : un dans chaque salle d'angle, deux dans l'atrium (variantes selon la graine)
  rect4(5, 5, 5, 5, WALL);
  if (rnd() < 0.5) rect4(14, 10, 14, 10, WALL);
  else rect4(16, 10, 16, 10, WALL);
  // flaque (Égouts) ou petites crevasses dans le couloir de ronde
  if (biome === "sewers") { rect4(12, 3, 15, 5, WATER); rect4(3, 10, 5, 12, WATER); }
  else if (rnd() < 0.6) rect4(14, 3, 15, 3, hazard);
  // le centre exact (île) reste du sol
  set(cx, cy, FLOOR);

  const px = (tx: number, ty: number) => ({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
  const mirror4 = (tx: number, ty: number) => [[tx, ty], [W - 1 - tx, ty], [tx, H - 1 - ty], [W - 1 - tx, H - 1 - ty]];
  const spawns: { x: number; y: number }[] = [];
  for (const [x, y] of [...mirror4(4, 3), ...mirror4(7, 7), ...mirror4(16, 4), ...mirror4(4, 11)]) spawns.push(px(x, y));
  const items: Arena["items"] = [];
  const put = (kind: DmItem, tx: number, ty: number) => items.push({ kind, ...px(tx, ty) });
  // angles : armure (haut-gauche, bas-droite), Cœur de vie (les deux autres)
  put("dm_armor", 3, 3); put("dm_armor", W - 4, H - 4);
  put("dm_mega", W - 4, 3); put("dm_mega", 3, H - 4);
  // milieu des côtés : Bouclier en haut et en bas, Célérité et Régénération à gauche et à droite
  put("dm_shield", cx, 4); put("dm_shield", cx, H - 5);
  put("dm_haste", 4, cy); put("dm_regen", W - 5, cy);
  // passages en diagonale : Ombre et Fiole d'arcane
  put("dm_ghost", 11, 8); put("dm_ghost", W - 12, H - 9);
  put("dm_arcane", W - 12, 8); put("dm_arcane", 11, H - 9);
  // potions et éclats le long de la ronde
  for (const [x, y] of mirror4(12, 4)) put("dm_hp", x, y);
  for (const [x, y] of mirror4(4, 9)) put("dm_shard", x, y);
  for (const [x, y] of mirror4(14, 11)) if (t[y * W + x] === FLOOR) put("dm_hp", x, y);
  // la Rage sur l'île
  put("dm_rage", cx, cy);
  // tremplins : de part et d'autre de la fosse, vers l'île
  const pads: ArenaPad[] = [];
  for (const tx of [13, W - 14]) { const a = px(tx, cy), b = px(cx, cy); pads.push({ x: a.x, y: a.y, tx: b.x + (tx < cx ? -18 : 18), ty: b.y }); }
  return { w: W, h: H, tiles: t, spawns, items, pads, center: { x: 13, y: 10, w: W - 26, h: H - 20 }, biome };
}
