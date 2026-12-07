// ─────────────────────────────────────────────────────────────
//  Profil du Maître du Donjon : renommée accumulée de partie en
//  partie, talents de départ choisis. Gardé dans le navigateur.
// ─────────────────────────────────────────────────────────────
import { dmStartValid } from "../../shared/constants";

export interface DmProfile { xp: number; games: number; wins: number; start: string[] }
const KEY = "cdd-dm-profile";

function load(): DmProfile {
  const p: DmProfile = { xp: 0, games: 0, wins: 0, start: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const k of ["xp", "games", "wins"] as const) if (Number.isFinite(raw[k]) && raw[k] >= 0) p[k] = Math.floor(raw[k]);
    p.start = dmStartValid(p.xp, raw.start);
  } catch { /* profil illisible : on repart de zéro */ }
  return p;
}
export const profile: DmProfile = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(profile));

/** Ajoute la renommée d'une partie terminée. */
export function addRenown(v: number, won: boolean) {
  profile.xp += Math.max(0, Math.floor(v));
  profile.games++;
  if (won) profile.wins++;
  save();
}
/** Coche ou décoche un talent de départ (le plus ancien cède sa place si tous les emplacements sont pris). */
export function toggleStart(id: string, slots: number) {
  const i = profile.start.indexOf(id);
  if (i >= 0) profile.start.splice(i, 1);
  else { profile.start.push(id); while (profile.start.length > slots) profile.start.shift(); }
  profile.start = dmStartValid(profile.xp, profile.start);
  save();
}

// ── Renommée des héros (vision C11-B) : titres et légendaires débloqués, aucune puissance brute ──
export interface HeroProfile { xp: number; games: number; wins: number }
const HKEY = "cdd-hero-profile";
function loadHero(): HeroProfile {
  const p: HeroProfile = { xp: 0, games: 0, wins: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(HKEY) ?? "{}");
    for (const k of ["xp", "games", "wins"] as const) if (Number.isFinite(raw[k]) && raw[k] >= 0) p[k] = Math.floor(raw[k]);
  } catch { /* profil illisible */ }
  return p;
}
export const heroProfile: HeroProfile = loadHero();
export function addHeroRenown(v: number, won: boolean) {
  heroProfile.xp += Math.max(0, Math.floor(v));
  heroProfile.games++;
  if (won) heroProfile.wins++;
  localStorage.setItem(HKEY, JSON.stringify(heroProfile));
}
