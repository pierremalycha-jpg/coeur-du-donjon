// ─────────────────────────────────────────────────────────────
//  Butin à la Diablo (vision du 07/12, choix C1-B) : 3 emplacements,
//  4 raretés, des affixes chiffrés, et les anciens objets rares
//  deviennent les effets des légendaires.
//  Un objet se sérialise en JSON compact (champ Player.gear / Pickup.data).
// ─────────────────────────────────────────────────────────────
import { ITEMS, type ItemKind, WEAPON_ITEMS, RELIC_ITEMS } from "./constants";

export type GearSlot = "weapon" | "armor" | "charm";
export const GEAR_SLOTS: GearSlot[] = ["weapon", "armor", "charm"];
export const SLOT_NAMES: Record<GearSlot, string> = { weapon: "Arme", armor: "Armure", charm: "Talisman" };
/** 0 commun (blanc), 1 magique (bleu), 2 rare (jaune), 3 légendaire (orange). */
export const RARITY_NAMES = ["Commun", "Magique", "Rare", "Légendaire"];
export const RARITY_COLORS = [0xe8e2d4, 0x6a9cff, 0xffd84a, 0xff8a2a];
export const RARITY_CSS = ["#e8e2d4", "#6a9cff", "#ffd84a", "#ff8a2a"];

export type AffixKind = "dmg" | "hp" | "spd" | "leech" | "cdr" | "armor";
export const AFFIXES: Record<AffixKind, { label: (v: number) => string; roll: (ilvl: number) => number }> = {
  dmg: { label: (v) => `+${v} dégâts`, roll: (l) => Math.round(2 + l * 0.9 + Math.random() * (1 + l * 0.4)) },
  hp: { label: (v) => `+${v} PV max`, roll: (l) => Math.round(8 + l * 4 + Math.random() * (4 + l * 2)) },
  spd: { label: (v) => `+${v} vitesse`, roll: (l) => Math.round(5 + l * 0.8 + Math.random() * 4) },
  leech: { label: (v) => `${v} % des dégâts rendus en PV`, roll: (l) => Math.round(2 + l * 0.3 + Math.random() * 2) },
  cdr: { label: (v) => `Compétence : −${v} % de recharge`, roll: (l) => Math.round(5 + l * 0.8 + Math.random() * 4) },
  armor: { label: (v) => `−${v} % de dégâts subis`, roll: (l) => Math.round(3 + l * 0.6 + Math.random() * 3) },
};
/** Affixe principal de chaque emplacement (le « chiffre clé » de la carte flottante) et affixes secondaires possibles. */
export const SLOT_MAIN: Record<GearSlot, AffixKind> = { weapon: "dmg", armor: "hp", charm: "cdr" };
const SLOT_EXTRA: Record<GearSlot, AffixKind[]> = {
  weapon: ["leech", "spd", "cdr", "hp"],
  armor: ["armor", "spd", "dmg", "leech"],
  charm: ["spd", "leech", "dmg", "hp", "armor"],
};
/** Plafonds par affixe (cumul des 3 objets), pour éviter les builds incassables. */
export const AFFIX_CAP: Partial<Record<AffixKind, number>> = { leech: 15, cdr: 40, armor: 35 };

export interface Gear { s: GearSlot; r: number; a: [AffixKind, number][]; leg?: ItemKind; il: number }

/** Légendaires : arme = ancienne arme rare, talisman = ancienne relique. L'armure n'a pas de légendaire (rare amélioré). */
export const LEGENDARY: Record<GearSlot, ItemKind[]> = { weapon: WEAPON_ITEMS, armor: [], charm: RELIC_ITEMS };

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Tire une rareté selon la source (poids commun / magique / rare / légendaire). */
export const DROP_WEIGHTS = {
  chest: [50, 35, 13, 2],
  gold: [0, 0, 60, 40],       // coffre de la salle au trésor, champion vaincu
  brute: [30, 45, 22, 3],
  nemesis: [0, 0, 80, 20],
} as const;
export function rollRarity(w: readonly number[]) {
  const tot = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * tot;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return 0;
}

/** Crée un objet. ilvl (1–10) suit l'avancée de la partie : le butin s'améliore minute après minute. */
/** legN : légendaires débloqués par la Renommée des héros (vision C11-B), les premiers de chaque liste. */
export function rollGear(rarity: number, ilvl: number, slot: GearSlot = pick(GEAR_SLOTS), legN = 4): Gear {
  let r = rarity;
  if (r === 3 && LEGENDARY[slot].length === 0) r = 2;
  const g: Gear = { s: slot, r, a: [], il: Math.max(1, Math.min(10, Math.round(ilvl))) };
  const boost = 1 + 0.15 * r;   // les raretés élevées roulent plus haut
  g.a.push([SLOT_MAIN[slot], Math.round(AFFIXES[SLOT_MAIN[slot]].roll(g.il) * boost)]);
  const extras = [...SLOT_EXTRA[slot]].sort(() => Math.random() - 0.5).slice(0, Math.min(r, 2));
  for (const k of extras) g.a.push([k, Math.round(AFFIXES[k].roll(g.il) * (0.6 + 0.1 * r))]);
  if (r === 3) g.leg = pick(LEGENDARY[slot].slice(0, Math.max(1, legN)));
  return g;
}

export function gearName(g: Gear) {
  if (g.leg) return ITEMS[g.leg].name;
  const base = { weapon: ["Lame", "Masse", "Hache"], armor: ["Cuirasse", "Brigandine", "Cotte"], charm: ["Amulette", "Anneau", "Fétiche"] }[g.s];
  const idx = (g.a[0][1] + g.il) % 3;
  const suf = ["", " runique", " ouvragée", ""][g.r];
  return base[idx] + suf;
}
export function gearLines(g: Gear): string[] {
  const out = g.a.map(([k, v]) => AFFIXES[k].label(v));
  if (g.leg) out.push(ITEMS[g.leg].desc);
  return out;
}
export const affixOf = (g: Gear | null | undefined, k: AffixKind) => (g ? g.a.reduce((s, [kk, v]) => s + (kk === k ? v : 0), 0) : 0);

/** Valeur synthétique d'un objet (comparaison rapide). */
export function gearScore(g: Gear | null | undefined) {
  if (!g) return 0;
  const w: Record<AffixKind, number> = { dmg: 3, hp: 0.5, spd: 0.6, leech: 2, cdr: 1, armor: 1.5 };
  return g.a.reduce((s, [k, v]) => s + w[k] * v, 0) + (g.leg ? 25 : 0);
}

export function encodeGear(g: Gear | null) { return g ? JSON.stringify(g) : ""; }
export function decodeGear(s: string | undefined | null): Gear | null {
  if (!s) return null;
  try { const g = JSON.parse(s); return g && GEAR_SLOTS.includes(g.s) && Array.isArray(g.a) ? g : null; } catch { return null; }
}
export const slotIndex = (s: GearSlot) => GEAR_SLOTS.indexOf(s);
