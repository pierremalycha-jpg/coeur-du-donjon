// ─────────────────────────────────────────────────────────────
//  Progression hors partie (roadmap, phase 2).
//
//  Règle d'or : on progresse en OPTIONS, jamais en puissance brute.
//  Un joueur ancien a plus de choix (boss, doctrines, pouvoirs),
//  de titres et de hauts faits ; il ne frappe pas plus fort.
//
//  Tout ce fichier est pur (aucun accès au réseau ni au stockage) :
//  le serveur l'utilise pour les comptes, le client pour les invités.
//
//  Rythme visé (décision du 09/12) : l'essentiel se débloque en une
//  centaine de parties, soit 40 à 60 heures.
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, CLASSES, DM_RANKS, dmRankOf, type HeroClass } from "./constants";

// ── Éclats du cœur : la monnaie du Refuge ───────────────────────
export const SHARDS = {
  game: 10,          // toute partie terminée
  win: 10,           // victoire
  daily: 15,         // première partie du jour
  masteryLevel: 15,  // chaque niveau de maîtrise de classe
  dmRank: 25,        // chaque nouveau rang de Maître
};

// ── Arbre des Ténèbres : ce que le Maître achète avec ses Éclats ─
// Chaque nœud demande un rang (renommée) ET des Éclats : le rang dit « quand », les Éclats disent « dans quel ordre ».
export type UnlockKind = "boss" | "doctrine" | "power";
export interface TreeNode { id: string; kind: UnlockKind; ref: string; name: string; desc: string; rank: number; cost: number; needs?: string }
export const DM_TREE: TreeNode[] = [
  { id: "power:curse", kind: "power", ref: "curse", name: "Marquer une proie", rank: 1, cost: 100,
    desc: "Pouvoir du grimoire. Un héros marqué attire tes monstres et encaisse plus. Il se sent observé : il a raison." },
  { id: "boss:lich", kind: "boss", ref: "lich", name: "La Liche", rank: 2, cost: 200,
    desc: "Boss du cœur. Tire de loin, se téléporte, relève les morts. Déteste qu'on l'approche (et les courants d'air)." },
  { id: "doctrine:warlord", kind: "doctrine", ref: "warlord", name: "Seigneur de guerre", rank: 4, cost: 250,
    desc: "Doctrine. Champions plus nombreux et plus solides, Cri de guerre. Les pièges coûtent plus : on préfère cogner." },
  { id: "power:sabotage", kind: "power", ref: "sabotage", name: "Sabotage", rank: 5, cost: 280,
    desc: "Pouvoir du grimoire. Ta main force un levier déjà actionné. Les héros adorent recommencer." },
  { id: "boss:spider", kind: "boss", ref: "spider", name: "La Reine araignée", rank: 7, cost: 380,
    desc: "Boss du cœur. Bondit, crache sa toile, pond des petites. Les héros arachnophobes sont priés de rester au camp.", needs: "boss:lich" },
  { id: "power:dark", kind: "power", ref: "dark", name: "Ténèbres", rank: 9, cost: 400,
    desc: "Pouvoir du grimoire. La vue des héros se réduit de moitié. Tes monstres, eux, n'ont jamais eu peur du noir." },
];
/** Déblocages possédés dès la première partie : de quoi jouer une partie complète et comprendre le jeu. */
export const STARTER = ["boss:boss", "doctrine:necro", "power:freeze", "power:gust", "power:raise", "power:warcry"];

export const nodeOf = (id: string) => DM_TREE.find((n) => n.id === id);
/** Ce déblocage est-il acquis ? (`kind:ref`, par exemple « boss:lich ») */
export const owns = (unlocks: readonly string[], kind: UnlockKind, ref: string) => {
  const id = `${kind}:${ref}`;
  return STARTER.includes(id) || unlocks.includes(id) || !DM_TREE.some((n) => n.id === id);   // inconnu de l'arbre : libre
};
export type BuyError = "unknown" | "owned" | "rank" | "needs" | "shards";
/** Peut-on acheter ce nœud ? (rend la raison sinon) */
export function canBuy(p: { dm: { xp: number }; shards: number; unlocks: string[] }, id: string): true | BuyError {
  const n = nodeOf(id);
  if (!n) return "unknown";
  if (p.unlocks.includes(id)) return "owned";
  if (dmRankOf(p.dm.xp) < n.rank) return "rank";
  if (n.needs && !p.unlocks.includes(n.needs)) return "needs";
  if (p.shards < n.cost) return "shards";
  return true;
}
export const BUY_ERROR: Record<BuyError, string> = {
  unknown: "Ce déblocage n'existe pas.",
  owned: "Déjà débloqué.",
  rank: "Rang de Maître insuffisant.",
  needs: "Il faut d'abord débloquer le nœud précédent.",
  shards: "Pas assez d'Éclats du cœur.",
};

// ── Maîtrise de classe : niveaux 1 à 20, environ 25 parties par classe ─
export const MASTERY = { max: 20, k: 30, pow: 1.35 };
/** Renommée de classe nécessaire pour atteindre ce niveau. */
export const masteryXp = (lvl: number) => (lvl <= 1 ? 0 : Math.round(MASTERY.k * Math.pow(lvl - 1, MASTERY.pow)));
export function masteryOf(xp: number) {
  let l = 1;
  while (l < MASTERY.max && xp >= masteryXp(l + 1)) l++;
  return l;
}
/** Titres de classe, gagnés aux niveaux 5, 10, 15 et 20. */
export const CLASS_TITLES: Record<HeroClass, [string, string, string, string]> = {
  warrior: ["Cogneur de crânes", "Mur de fer", "Fléau des ogres", "Légende à la lame ébréchée"],
  ranger: ["Œil-de-faucon", "Pluie de flèches", "Tireuse des ombres", "Celle qui ne rate jamais (presque)"],
  mage: ["Allumeur de torches", "Brûleur de grimoires", "Archimage sourcilleux", "Celui qui a gelé la lave"],
  priest: ["Porteur d'eau bénite", "Bandagiste en chef", "Saint des causes perdues", "Ressusciteur à la chaîne"],
};
export const MASTERY_TITLE_LEVELS = [5, 10, 15, 20];
export function classTitle(cls: string, lvl: number): string | null {
  if (!(CLASS_IDS as string[]).includes(cls)) return null;
  let t: string | null = null;
  MASTERY_TITLE_LEVELS.forEach((l, i) => { if (lvl >= l) t = CLASS_TITLES[cls as HeroClass][i]; });
  return t;
}

// ── Contrats du jour : 3 par camp, les mêmes pour tout le monde ce jour-là ─
export type Side = "dm" | "hero";
export interface ContractDef { id: string; side: Side; text: string; goal: number; reward: number; stat: (r: GameResult) => number }
const st = (k: string) => (r: GameResult) => Math.max(0, r.stats[k] ?? 0);
export const CONTRACTS: ContractDef[] = [
  // Héros
  { id: "h-kills", side: "hero", text: "Vaincs 80 monstres", goal: 80, reward: 25, stat: st("kills") },
  { id: "h-levers", side: "hero", text: "Actionne 5 leviers", goal: 5, reward: 30, stat: st("levers") },
  { id: "h-chests", side: "hero", text: "Ouvre 10 coffres", goal: 10, reward: 25, stat: st("chests") },
  { id: "h-heart", side: "hero", text: "Inflige 2 000 dégâts au cœur", goal: 2000, reward: 30, stat: st("heart") },
  { id: "h-win", side: "hero", text: "Gagne une partie en héros", goal: 1, reward: 35, stat: (r) => (r.won ? 1 : 0) },
  { id: "h-lairs", side: "hero", text: "Détruis 3 repaires du Maître", goal: 3, reward: 30, stat: st("lairs") },
  { id: "h-clean", side: "hero", text: "Finis une partie sans être mis K.O.", goal: 1, reward: 35, stat: (r) => ((r.stats.downs ?? 1) === 0 ? 1 : 0) },
  ...CLASS_IDS.map((c): ContractDef => ({
    id: `h-cls-${c}`, side: "hero", text: `Joue 2 parties en ${CLASSES[c].name}`, goal: 2, reward: 25, stat: (r) => (r.cls === c ? 1 : 0),
  })),
  // Maître
  { id: "d-kos", side: "dm", text: "Mets 6 héros K.O.", goal: 6, reward: 30, stat: st("kos") },
  { id: "d-level", side: "dm", text: "Atteins le niveau 6 du Maître", goal: 1, reward: 25, stat: (r) => ((r.stats.lvl ?? 0) >= 6 ? 1 : 0) },
  { id: "d-traps", side: "dm", text: "Pose 15 pièges", goal: 15, reward: 25, stat: st("traps") },
  { id: "d-win", side: "dm", text: "Gagne une partie en Maître", goal: 1, reward: 35, stat: (r) => (r.won ? 1 : 0) },
  { id: "d-born", side: "dm", text: "Fais surgir 60 monstres", goal: 60, reward: 25, stat: st("born") },
  { id: "d-frozen", side: "dm", text: "Gèle 5 héros", goal: 5, reward: 30, stat: st("frozen") },
  { id: "d-champs", side: "dm", text: "Pose 4 champions", goal: 4, reward: 30, stat: st("champs") },
  { id: "d-thrown", side: "dm", text: "Lance 6 caisses sur les héros", goal: 6, reward: 25, stat: st("thrown") },
];
export const contractOf = (id: string) => CONTRACTS.find((c) => c.id === id);
/** Jour local au format AAAA-MM-JJ : les contrats et le bonus du jour changent à minuit. */
export const dayOf = (d: Date = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** Les 3 contrats d'un camp pour ce jour (tirage fixe : le même jour, le même tirage partout). */
export function contractsFor(day: string, side: Side): string[] {
  const pool = CONTRACTS.filter((c) => c.side === side).map((c) => c.id);
  const out: string[] = [];
  let h = hash(`${day}|${side}`);
  while (out.length < 3 && pool.length) { h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0; out.push(pool.splice(h % pool.length, 1)[0]); }
  return out;
}

// ── Hauts faits : une fois pour toutes, certains cachés ─────────
export interface AchievementDef { id: string; name: string; desc: string; reward: number; hidden?: boolean; test: (p: ProgressView, r: GameResult) => boolean }
/** Ce que les hauts faits regardent : le profil après la partie (cumuls compris). */
export interface ProgressView { dm: { xp: number; games: number; wins: number }; hero: { xp: number; games: number; wins: number }; classes: Record<string, { xp: number; games: number }>; career: Record<string, number>; unlocks: string[] }
const c = (p: ProgressView, k: string) => p.career[k] ?? 0;
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first-hero-win", name: "Premier sang", desc: "Gagner une partie en héros.", reward: 30, test: (p) => p.hero.wins >= 1 },
  { id: "first-dm-win", name: "Rire démoniaque", desc: "Gagner une partie en Maître.", reward: 30, test: (p) => p.dm.wins >= 1 },
  { id: "butcher", name: "Boucher", desc: "Vaincre 500 monstres.", reward: 40, test: (p) => c(p, "hero.kills") >= 500 },
  { id: "mechanic", name: "Mécanicien du dimanche", desc: "Actionner 50 leviers.", reward: 40, test: (p) => c(p, "hero.levers") >= 50 },
  { id: "looter", name: "Pilleur compulsif", desc: "Ouvrir 150 coffres.", reward: 40, test: (p) => c(p, "hero.chests") >= 150 },
  { id: "heartbreaker", name: "Briseur de cœurs", desc: "Infliger 30 000 dégâts au cœur, au total.", reward: 50, test: (p) => c(p, "hero.heart") >= 30000 },
  { id: "untouchable", name: "Intouchable", desc: "Gagner une partie en héros sans être mis K.O.", reward: 40, test: (_p, r) => r.role === "hero" && r.won && (r.stats.downs ?? 1) === 0 },
  { id: "punching-bag", name: "Souffre-douleur", desc: "Être mis K.O. 100 fois. On apprend de ses erreurs, paraît-il.", reward: 30, test: (p) => c(p, "hero.downs") >= 100 },
  { id: "all-classes", name: "Couteau suisse", desc: "Jouer au moins une partie avec chaque classe.", reward: 40, test: (p) => CLASS_IDS.every((k) => (p.classes[k]?.games ?? 0) >= 1) },
  { id: "mastery-10", name: "Spécialiste", desc: "Atteindre la maîtrise 10 d'une classe.", reward: 50, test: (p) => CLASS_IDS.some((k) => masteryOf(p.classes[k]?.xp ?? 0) >= 10) },
  { id: "mastery-20", name: "Légende vivante", desc: "Atteindre la maîtrise 20 d'une classe.", reward: 100, test: (p) => CLASS_IDS.some((k) => masteryOf(p.classes[k]?.xp ?? 0) >= 20) },
  { id: "lair-breaker", name: "Agent immobilier", desc: "Détruire 25 repaires du Maître.", reward: 40, test: (p) => c(p, "hero.lairs") >= 25 },
  { id: "jailer", name: "Geôlier zélé", desc: "Mettre 100 héros K.O. en Maître.", reward: 50, test: (p) => c(p, "dm.kos") >= 100 },
  { id: "engineer", name: "Ingénieur en sécurité", desc: "Poser 300 pièges.", reward: 40, test: (p) => c(p, "dm.traps") >= 300 },
  { id: "breeder", name: "Éleveur de monstres", desc: "Faire surgir 2 000 monstres.", reward: 40, test: (p) => c(p, "dm.born") >= 2000 },
  { id: "ice-age", name: "Ère glaciaire", desc: "Geler 50 héros.", reward: 40, test: (p) => c(p, "dm.frozen") >= 50 },
  { id: "crate-thrower", name: "Livraison express", desc: "Lancer 100 caisses sur les héros.", reward: 40, test: (p) => c(p, "dm.thrown") >= 100 },
  { id: "no-traps-win", name: "Pacifiste des pièges", desc: "Gagner une partie en Maître sans poser un seul piège.", reward: 50, hidden: true, test: (_p, r) => r.role === "dm" && r.won && (r.stats.traps ?? 1) === 0 },
  { id: "all-bosses", name: "Zoo des profondeurs", desc: "Débloquer les trois boss du cœur.", reward: 50, test: (p) => p.unlocks.includes("boss:lich") && p.unlocks.includes("boss:spider") },
  { id: "sovereign", name: "Le Cœur incarné", desc: `Atteindre le rang de Maître maximal.`, reward: 100, test: (p) => dmRankOf(p.dm.xp) >= DM_RANKS.length - 1 },
  { id: "both-sides", name: "Agent double", desc: "Gagner 10 parties de chaque côté.", reward: 60, test: (p) => p.hero.wins >= 10 && p.dm.wins >= 10 },
  { id: "centurion", name: "Habitué des lieux", desc: "Jouer 100 parties.", reward: 80, test: (p) => p.hero.games + p.dm.games >= 100 },
];
export const achievementOf = (id: string) => ACHIEVEMENTS.find((a) => a.id === id);

// ── Résultat d'une partie, tel que le serveur l'envoie ───────────
/** Ce qu'une partie terminée rapporte à un joueur. Calculé par le serveur, appliqué au profil par settle(). */
export interface GameResult {
  role: Side;
  won: boolean;
  /** Renommée gagnée (calculée par le serveur avec renownFor / heroRenownFor). */
  renown: number;
  /** Classe jouée (héros). */
  cls?: string;
  /** Statistiques de la partie (celles de l'écran de fin) : kills, levers, chests, heart, downs, lairs, champs / lvl, kos, traps, born, frozen, thrown… */
  stats: Record<string, number>;
}
/** Statistiques additionnées d'une partie à l'autre (pour les hauts faits). */
export const CAREER_KEYS: Record<Side, string[]> = {
  hero: ["kills", "levers", "chests", "heart", "downs", "lairs", "champs"],
  dm: ["kos", "traps", "born", "frozen", "thrown", "champs", "lairs"],
};
