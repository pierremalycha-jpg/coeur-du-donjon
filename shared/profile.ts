// ─────────────────────────────────────────────────────────────
//  Profil du joueur (roadmap 1.1) : tout ce qui se garde d'une
//  partie à l'autre, dans un seul objet versionné.
//  Le même code sert au serveur (comptes) et au client (joueur
//  sans compte : profil gardé dans le navigateur).
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, dmStartValid, type HeroClass } from "./constants";

/** Version du format : on l'augmente à chaque changement, et sanitizeProfile sait migrer les anciennes. */
export const PROFILE_VERSION = 1;

export interface SideStats { xp: number; games: number; wins: number }
export interface Profile {
  v: number;
  /** Renommée du Maître, et les talents de départ qu'il a choisis. */
  dm: SideStats & { start: string[] };
  /** Renommée des héros, toutes classes confondues (titres, légendaires de la réserve). */
  hero: SideStats;
  /** Maîtrise de chaque classe (roadmap 2.2) : comptée dès maintenant pour que l'historique ne soit pas perdu. */
  classes: Record<HeroClass, SideStats>;
}

const side = (): SideStats => ({ xp: 0, games: 0, wins: 0 });
export function blankProfile(): Profile {
  return {
    v: PROFILE_VERSION,
    dm: { ...side(), start: [] },
    hero: side(),
    classes: Object.fromEntries(CLASS_IDS.map((c) => [c, side()])) as Record<HeroClass, SideStats>,
  };
}

const MAX = 1e7;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(MAX, Math.floor(v)) : 0);
function readSide(raw: any): SideStats {
  return { xp: num(raw?.xp), games: num(raw?.games), wins: num(raw?.wins) };
}

/** Profil propre et à jour à partir de n'importe quoi (données abîmées, ancienne version, champ manquant). */
export function sanitizeProfile(raw: unknown): Profile {
  const r: any = raw && typeof raw === "object" ? raw : {};
  const p = blankProfile();
  p.dm = { ...readSide(r.dm), start: [] };
  p.dm.start = dmStartValid(p.dm.xp, r.dm?.start);
  p.hero = readSide(r.hero);
  for (const c of CLASS_IDS) p.classes[c] = readSide(r.classes?.[c]);
  return p;
}

/**
 * Reprend la progression des deux anciennes clés du navigateur (cdd-dm-profile et cdd-hero-profile,
 * avant les comptes). Les parties par classe n'étaient pas comptées : elles partent de zéro.
 */
export function fromLegacy(dmRaw: unknown, heroRaw: unknown): Profile {
  return sanitizeProfile({ dm: dmRaw, hero: heroRaw });
}

/** Ce qu'une partie terminée rapporte à un joueur. Calculé par le serveur pour les comptes. */
export interface GameResult { role: "dm" | "hero"; won: boolean; renown: number; cls?: string }

/** Ajoute le résultat d'une partie au profil (le profil passé n'est pas modifié). */
export function applyResult(p0: Profile, r: GameResult): Profile {
  const p = sanitizeProfile(p0);
  const gain = num(r.renown), add = (s: SideStats) => { s.xp = Math.min(MAX, s.xp + gain); s.games++; if (r.won) s.wins++; };
  if (r.role === "dm") add(p.dm);
  else {
    add(p.hero);
    if ((CLASS_IDS as string[]).includes(r.cls ?? "")) add(p.classes[r.cls as HeroClass]);
  }
  return p;
}

/**
 * Plafonds de la reprise d'une progression locale dans un compte neuf. Le navigateur n'est pas une source sûre
 * (on peut y écrire n'importe quoi) : on reprend au plus l'équivalent d'une bonne trentaine de parties par camp.
 */
export const IMPORT_CAP = { dm: 2000, hero: 800, games: 40 };
export function capImport(p0: Profile): Profile {
  const p = sanitizeProfile(p0);
  const cap = (s: SideStats, xp: number) => { s.xp = Math.min(s.xp, xp); s.games = Math.min(s.games, IMPORT_CAP.games); s.wins = Math.min(s.wins, s.games); };
  cap(p.dm, IMPORT_CAP.dm); cap(p.hero, IMPORT_CAP.hero);
  for (const c of CLASS_IDS) cap(p.classes[c], IMPORT_CAP.hero);
  p.dm.start = dmStartValid(p.dm.xp, p.dm.start);
  return p;
}
