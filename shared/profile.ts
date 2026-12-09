// ─────────────────────────────────────────────────────────────
//  Profil du joueur (roadmap 1.1, étendu en phase 2) : tout ce qui
//  se garde d'une partie à l'autre, dans un seul objet versionné.
//  Le même code sert au serveur (comptes) et au client (invité :
//  profil gardé dans le navigateur).
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, DM_RANKS, dmRankOf, dmStartValid, type HeroClass } from "./constants";
import {
  ACHIEVEMENTS, CAREER_KEYS, DM_TREE, SHARDS, canBuy, contractOf, contractsFor, masteryOf, type BuyError, type GameResult, type Side,
} from "./progression";

/** Version du format : on l'augmente à chaque changement, et sanitizeProfile sait migrer les anciennes. */
export const PROFILE_VERSION = 2;

export interface SideStats { xp: number; games: number; wins: number }
export interface Daily {
  /** Jour (AAAA-MM-JJ) des contrats en cours ; un autre jour les renouvelle. */
  day: string;
  /** Avancement de chaque contrat du jour (id → compte). */
  n: Record<string, number>;
  /** Contrats du jour déjà payés. */
  done: string[];
  /** A-t-on déjà touché le bonus de première partie aujourd'hui ? */
  bonus: boolean;
}
export interface Profile {
  v: number;
  /** Renommée du Maître, et les talents de départ qu'il a choisis. */
  dm: SideStats & { start: string[] };
  /** Renommée des héros, toutes classes confondues (titres, légendaires de la réserve). */
  hero: SideStats;
  /** Maîtrise de chaque classe : renommée gagnée avec elle. */
  classes: Record<HeroClass, SideStats>;
  /** Éclats du cœur, la monnaie du Refuge (v2). */
  shards: number;
  /** Nœuds de l'Arbre des Ténèbres achetés (v2). */
  unlocks: string[];
  /** Statistiques additionnées de partie en partie, clés « hero.kills », « dm.kos »… (v2) */
  career: Record<string, number>;
  /** Contrats du jour (v2). */
  daily: Daily;
  /** Hauts faits obtenus (v2). */
  achievements: string[];
}

const side = (): SideStats => ({ xp: 0, games: 0, wins: 0 });
export function blankProfile(): Profile {
  return {
    v: PROFILE_VERSION,
    dm: { ...side(), start: [] },
    hero: side(),
    classes: Object.fromEntries(CLASS_IDS.map((c) => [c, side()])) as Record<HeroClass, SideStats>,
    shards: 0, unlocks: [], career: {},
    daily: { day: "", n: {}, done: [], bonus: false },
    achievements: [],
  };
}

const MAX = 1e9;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(MAX, Math.floor(v)) : 0);
const strs = (v: unknown, ok: (s: string) => boolean) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && ok(x)))] : []);
function readSide(raw: any): SideStats {
  return { xp: num(raw?.xp), games: num(raw?.games), wins: num(raw?.wins) };
}
const CAREER_OK = new Set(Object.entries(CAREER_KEYS).flatMap(([s, ks]) => ks.map((k) => `${s}.${k}`)));

/** Profil propre et à jour à partir de n'importe quoi (données abîmées, ancienne version, champ manquant). */
export function sanitizeProfile(raw: unknown): Profile {
  const r: any = raw && typeof raw === "object" ? raw : {};
  const p = blankProfile();
  p.dm = { ...readSide(r.dm), start: [] };
  p.dm.start = dmStartValid(p.dm.xp, r.dm?.start);
  p.hero = readSide(r.hero);
  for (const c of CLASS_IDS) p.classes[c] = readSide(r.classes?.[c]);
  // v1 → v2 : les nouveaux champs partent de zéro (rien à reprendre)
  p.shards = num(r.shards);
  p.unlocks = strs(r.unlocks, (id) => DM_TREE.some((n) => n.id === id));
  for (const [k, v] of Object.entries(r.career ?? {})) if (CAREER_OK.has(k)) p.career[k] = num(v);
  const d = r.daily ?? {};
  p.daily = { day: typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? d.day : "", n: {}, done: strs(d.done, (id) => !!contractOf(id)), bonus: d.bonus === true };
  for (const [k, v] of Object.entries(d.n ?? {})) if (contractOf(k)) p.daily.n[k] = num(v);
  p.achievements = strs(r.achievements, (id) => ACHIEVEMENTS.some((a) => a.id === id));
  return p;
}

/**
 * Reprend la progression des deux anciennes clés du navigateur (cdd-dm-profile et cdd-hero-profile,
 * avant les comptes). Les parties par classe n'étaient pas comptées : elles partent de zéro.
 */
export function fromLegacy(dmRaw: unknown, heroRaw: unknown): Profile {
  return sanitizeProfile({ dm: dmRaw, hero: heroRaw });
}

/** Contrats du jour de ce camp, avec leur avancement. */
export function dailyContracts(p: Profile, day: string, s: Side) {
  const same = p.daily.day === day;
  return contractsFor(day, s).map((id) => {
    const c = contractOf(id)!;
    return { def: c, n: same ? Math.min(c.goal, p.daily.n[id] ?? 0) : 0, done: same && p.daily.done.includes(id) };
  });
}

/** Ce qu'une partie a rapporté, pour l'écran de fin. */
export interface SettleReport {
  renown: number;
  shards: { label: string; v: number }[];
  shardsTotal: number;
  contracts: string[];
  achievements: string[];
  /** Maîtrise de la classe jouée, avant et après (héros). */
  mastery?: { cls: string; from: number; to: number };
  /** Rang de Maître, avant et après. */
  dmRank?: { from: number; to: number };
}

/**
 * Applique une partie terminée au profil (le profil passé n'est pas modifié).
 * `day` : jour local de la partie (AAAA-MM-JJ), pour les contrats et le bonus du jour.
 */
export function settle(p0: Profile, r: GameResult, day: string): { profile: Profile; report: SettleReport } {
  const p = sanitizeProfile(p0);
  const gain = num(r.renown), rep: SettleReport = { renown: gain, shards: [], shardsTotal: 0, contracts: [], achievements: [] };
  const shard = (label: string, v: number) => { if (v > 0) { rep.shards.push({ label, v }); p.shards = Math.min(MAX, p.shards + v); } };
  const add = (s: SideStats) => { s.xp = Math.min(MAX, s.xp + gain); s.games++; if (r.won) s.wins++; };
  const role: Side = r.role === "dm" ? "dm" : "hero";

  // Renommée et maîtrise
  if (role === "dm") {
    const from = dmRankOf(p.dm.xp);
    add(p.dm);
    rep.dmRank = { from, to: dmRankOf(p.dm.xp) };
  } else {
    add(p.hero);
    if ((CLASS_IDS as string[]).includes(r.cls ?? "")) {
      const c = p.classes[r.cls as HeroClass], from = masteryOf(c.xp);
      add(c);
      rep.mastery = { cls: r.cls!, from, to: masteryOf(c.xp) };
    }
  }
  // Cumuls (hauts faits)
  for (const k of CAREER_KEYS[role]) {
    const v = num(r.stats?.[k]);
    if (v) p.career[`${role}.${k}`] = Math.min(MAX, (p.career[`${role}.${k}`] ?? 0) + v);
  }
  // Éclats de la partie
  shard("Partie", SHARDS.game);
  if (r.won) shard("Victoire", SHARDS.win);
  if (p.daily.day !== day) p.daily = { day, n: {}, done: [], bonus: false };
  if (!p.daily.bonus) { p.daily.bonus = true; shard("Première partie du jour", SHARDS.daily); }
  if (rep.mastery && rep.mastery.to > rep.mastery.from) shard(`Maîtrise ${rep.mastery.to}`, SHARDS.masteryLevel * (rep.mastery.to - rep.mastery.from));
  if (rep.dmRank && rep.dmRank.to > rep.dmRank.from) shard(`Rang ${rep.dmRank.to + 1}`, SHARDS.dmRank * (rep.dmRank.to - rep.dmRank.from));
  // Contrats du jour
  for (const id of contractsFor(day, role)) {
    const c = contractOf(id)!;
    if (p.daily.done.includes(id)) continue;
    p.daily.n[id] = Math.min(c.goal, (p.daily.n[id] ?? 0) + c.stat(r));
    if (p.daily.n[id] >= c.goal) { p.daily.done.push(id); rep.contracts.push(id); shard(`Contrat : ${c.text}`, c.reward); }
  }
  // Hauts faits (regardés sur le profil d'après la partie)
  for (const a of ACHIEVEMENTS) {
    if (p.achievements.includes(a.id) || !a.test(p, r)) continue;
    p.achievements.push(a.id); rep.achievements.push(a.id); shard(`Haut fait : ${a.name}`, a.reward);
  }
  rep.shardsTotal = rep.shards.reduce((t, x) => t + x.v, 0);
  return { profile: p, report: rep };
}

/** Achète un nœud de l'Arbre des Ténèbres (le profil passé n'est pas modifié). */
export function buyNode(p0: Profile, id: string): { profile: Profile } | { error: BuyError } {
  const p = sanitizeProfile(p0), ok = canBuy(p, id);
  if (ok !== true) return { error: ok };
  p.shards -= DM_TREE.find((n) => n.id === id)!.cost;
  p.unlocks.push(id);
  // un haut fait peut tomber à l'achat (les trois boss)
  const zoo = ACHIEVEMENTS.find((a) => a.id === "all-bosses")!;
  if (!p.achievements.includes(zoo.id) && zoo.test(p, { role: "dm", won: false, renown: 0, stats: {} })) { p.achievements.push(zoo.id); p.shards += zoo.reward; }
  return { profile: p };
}

/**
 * Plafonds de la reprise d'une progression locale dans un compte neuf. Le navigateur n'est pas une source sûre
 * (on peut y écrire n'importe quoi) : on reprend au plus l'équivalent d'une bonne trentaine de parties par camp,
 * les déblocages permis à ce rang et quelques Éclats ; cumuls, contrats et hauts faits repartent de zéro.
 */
export const IMPORT_CAP = { dm: 2000, hero: 800, games: 40, shards: 300 };
export function capImport(p0: Profile): Profile {
  const p = sanitizeProfile(p0);
  const cap = (s: SideStats, xp: number) => { s.xp = Math.min(s.xp, xp); s.games = Math.min(s.games, IMPORT_CAP.games); s.wins = Math.min(s.wins, s.games); };
  cap(p.dm, IMPORT_CAP.dm); cap(p.hero, IMPORT_CAP.hero);
  for (const c of CLASS_IDS) cap(p.classes[c], IMPORT_CAP.hero);
  p.dm.start = dmStartValid(p.dm.xp, p.dm.start);
  const fresh = blankProfile(), rank = dmRankOf(p.dm.xp);
  p.shards = Math.min(p.shards, IMPORT_CAP.shards);
  p.unlocks = p.unlocks.filter((id) => { const n = DM_TREE.find((x) => x.id === id)!; return n.rank <= rank && (!n.needs || p.unlocks.includes(n.needs)); });
  p.career = fresh.career; p.daily = fresh.daily; p.achievements = fresh.achievements;
  return p;
}

export { DM_RANKS };
export type { GameResult, Side };
