// ─────────────────────────────────────────────────────────────
//  Butin à la Diablo (vision du 07/12, refait le 09/12) : 4 emplacements
//  (arme, tête, torse, mains), 3 raretés, des modèles variés, des affixes chiffrés, et les anciens objets rares
//  deviennent les effets des légendaires.
//  Un objet se sérialise en JSON compact (champ Player.gear / Pickup.data).
// ─────────────────────────────────────────────────────────────
import { ITEMS, type ItemKind, WEAPON_ITEMS, type HeroClass, CLASS_IDS } from "./constants";

export type GearSlot = "weapon" | "head" | "chest" | "hands";
/** Ordre des emplacements dans Player.gear (l'arme reste en 0). */
export const GEAR_SLOTS: GearSlot[] = ["weapon", "head", "chest", "hands"];
export const SLOT_NAMES: Record<GearSlot, string> = { weapon: "Arme", head: "Tête", chest: "Torse", hands: "Mains" };
/** 09/12 : trois raretés — 0 commun (blanc), 1 rare (bleu), 2 légendaire (orange, brille sur la carte). */
export const RARITY_NAMES = ["Commun", "Rare", "Légendaire"];
export const RARITY_COLORS = [0xe8e2d4, 0x5fa8ff, 0xff9a2a];
export const RARITY_CSS = ["#e8e2d4", "#5fa8ff", "#ff9a2a"];
export const LEG = 2;

export type AffixKind = "dmg" | "hp" | "spd" | "leech" | "cdr" | "armor";
export const AFFIXES: Record<AffixKind, { label: (v: number) => string; roll: (ilvl: number) => number }> = {
  dmg: { label: (v) => `+${v} dégâts`, roll: (l) => Math.round(2 + l * 0.9 + Math.random() * (1 + l * 0.4)) },
  hp: { label: (v) => `+${v} PV max`, roll: (l) => Math.round(8 + l * 4 + Math.random() * (4 + l * 2)) },
  spd: { label: (v) => `+${v} vitesse`, roll: (l) => Math.round(5 + l * 0.8 + Math.random() * 4) },
  leech: { label: (v) => `${v} % des dégâts rendus en PV`, roll: (l) => Math.round(2 + l * 0.3 + Math.random() * 2) },
  cdr: { label: (v) => `Compétence : −${v} % de recharge`, roll: (l) => Math.round(5 + l * 0.8 + Math.random() * 4) },
  armor: { label: (v) => `−${v} % de dégâts subis`, roll: (l) => Math.round(3 + l * 0.6 + Math.random() * 3) },
};
/**
 * Modèles d'objets (09/12) : chaque modèle a son apparence (icône PixelLab commune et rare),
 * son affixe principal (× mul) et ses affixes secondaires possibles — c'est ce qui rend le butin varié.
 */
export interface GearBase { id: string; name: string; rare: string; main: AffixKind; mul: number; extra: AffixKind[]; c?: HeroClass }
/** 09/12 (2) : chaque classe a ses armes ; une arme ne s'équipe que par sa classe (c). Les 4 premières gardent leur index. */
export const BASES: Record<GearSlot, GearBase[]> = {
  weapon: [
    { id: "sword", name: "Épée", rare: "Épée runique", main: "dmg", mul: 1, extra: ["cdr", "hp", "leech"], c: "warrior" },
    { id: "axe", name: "Hache", rare: "Hache de guerre", main: "dmg", mul: 1.2, extra: ["hp", "armor"], c: "warrior" },
    { id: "mace", name: "Masse", rare: "Étoile du matin", main: "dmg", mul: 1.05, extra: ["armor", "hp"], c: "priest" },
    { id: "dagger", name: "Dague", rare: "Croc d'émeraude", main: "dmg", mul: 0.8, extra: ["spd", "leech", "cdr"], c: "ranger" },
    { id: "greatsword", name: "Espadon", rare: "Espadon écarlate", main: "dmg", mul: 1.15, extra: ["hp", "leech"], c: "warrior" },
    { id: "shortbow", name: "Arc court", rare: "Arc de chasse runique", main: "dmg", mul: 0.9, extra: ["spd", "cdr"], c: "ranger" },
    { id: "longbow", name: "Arc long", rare: "Arc long elfique", main: "dmg", mul: 1.1, extra: ["leech", "cdr"], c: "ranger" },
    { id: "crossbow", name: "Arbalète", rare: "Arbalète d'ébène", main: "dmg", mul: 1.2, extra: ["armor", "hp"], c: "ranger" },
    { id: "staff", name: "Bâton", rare: "Bâton de cristal", main: "dmg", mul: 1.1, extra: ["cdr", "hp"], c: "mage" },
    { id: "wand", name: "Baguette", rare: "Baguette étoilée", main: "dmg", mul: 0.85, extra: ["cdr", "spd", "leech"], c: "mage" },
    { id: "tome", name: "Grimoire", rare: "Grimoire des runes", main: "cdr", mul: 1, extra: ["dmg", "hp"], c: "mage" },
    { id: "orb", name: "Orbe", rare: "Orbe du vide", main: "dmg", mul: 1, extra: ["leech", "cdr"], c: "mage" },
    { id: "scepter", name: "Sceptre", rare: "Sceptre solaire", main: "dmg", mul: 0.9, extra: ["cdr", "hp"], c: "priest" },
    { id: "warhammer", name: "Marteau de guerre", rare: "Marteau sacré", main: "dmg", mul: 1.2, extra: ["armor", "hp"], c: "priest" },
  ],
  head: [
    { id: "hood", name: "Capuche", rare: "Capuche étoilée", main: "cdr", mul: 1, extra: ["spd", "leech"] },
    { id: "helm", name: "Casque", rare: "Heaume cornu", main: "armor", mul: 0.8, extra: ["hp", "dmg"] },
    { id: "circlet", name: "Bandeau", rare: "Diadème de saphir", main: "cdr", mul: 0.8, extra: ["leech", "spd", "dmg"] },
  ],
  chest: [
    { id: "tunic", name: "Tunique matelassée", rare: "Robe brodée", main: "hp", mul: 0.8, extra: ["cdr", "spd"] },
    { id: "mail", name: "Cotte de mailles", rare: "Cotte runique", main: "hp", mul: 1, extra: ["armor", "leech"] },
    { id: "plate", name: "Cuirasse", rare: "Cuirasse ouvragée", main: "hp", mul: 1.25, extra: ["armor", "dmg"] },
  ],
  hands: [
    { id: "gloves", name: "Gants de cuir", rare: "Gants cloutés", main: "spd", mul: 1, extra: ["leech", "dmg"] },
    { id: "gauntlets", name: "Gantelets", rare: "Gantelets à pointes", main: "dmg", mul: 0.5, extra: ["armor", "hp"] },
    { id: "wraps", name: "Bandages", rare: "Bandages runiques", main: "leech", mul: 0.8, extra: ["cdr", "spd"] },
  ],
};
/** Plafonds par affixe (cumul des 4 objets), pour éviter les builds incassables. */
export const AFFIX_CAP: Partial<Record<AffixKind, number>> = { leech: 15, cdr: 40, armor: 35 };

/** b : modèle (index dans BASES[s]) ; u : effet légendaire à usage unique déjà consommé (phénix). */
export interface Gear { s: GearSlot; r: number; a: [AffixKind, number][]; leg?: ItemKind; il: number; b?: number; u?: 1 }
export const CLASS_LABEL: Record<HeroClass, string> = { warrior: "Guerrier", ranger: "Archère", mage: "Mage", priest: "Prêtre" };
/** Classe qui peut porter l'objet (armes seulement ; le reste va à tout le monde). */
export const gearClass = (g: Gear): HeroClass | undefined => (g.s === "weapon" ? baseOf(g).c : undefined);
export const canEquip = (g: Gear, cls: string) => { const c = gearClass(g); return !c || c === cls; };

/** Légendaires : arme = anciennes armes rares ; tête, torse, mains = anciennes reliques + 2 effets de mains. */
export const LEGENDARY: Record<GearSlot, ItemKind[]> = {
  weapon: WEAPON_ITEMS, head: ["lantern", "hourglass"], chest: ["aegis", "phoenix"], hands: ["colossus", "bloodclaw"],
};
/** Nom et icône des légendaires portés (l'effet reste celui de ITEMS[leg]). */
export const LEG_INFO: Partial<Record<ItemKind, { name: string; icon: string }>> = {
  flameblade: { name: "Lame ardente", icon: "items/flameblade" },
  frostfang: { name: "Croc de givre", icon: "items/frostfang" },
  thunder: { name: "Marteau-tonnerre", icon: "items/thunder" },
  bloodblade: { name: "Lame sanglante", icon: "items/bloodblade" },
  lantern: { name: "Couronne-lanterne", icon: "gear/crown" },
  hourglass: { name: "Masque du sablier", icon: "gear/mask" },
  aegis: { name: "Cuirasse de l'Égide", icon: "gear/sunplate" },
  phoenix: { name: "Plastron du phénix", icon: "gear/phoenixplate" },
  colossus: { name: "Poings du colosse", icon: "gear/colossus" },
  bloodclaw: { name: "Griffes sanglantes", icon: "gear/bloodclaw" },
};
/** Armes légendaires des autres classes : même effet, autre allure (le guerrier garde LEG_INFO). */
const LEG_ART: Record<string, [string, string][]> = {
  ranger: [["Arc ardent", "flame_bow"], ["Arc de givre", "frost_bow"], ["Arc-tonnerre", "thunder_bow"], ["Arc sanglant", "blood_bow"]],
  mage: [["Bâton ardent", "flame_staff"], ["Bâton de givre", "frost_staff"], ["Bâton-tonnerre", "thunder_staff"], ["Bâton sanglant", "blood_staff"]],
  priest: [["Masse ardente", "flame_mace"], ["Masse de givre", "frost_mace"], ["Masse-tonnerre", "thunder_mace"], ["Masse sanglante", "blood_mace"]],
};
function legInfo(g: Gear) {
  const c = gearClass(g);
  const i = WEAPON_ITEMS.indexOf(g.leg!);
  if (c && LEG_ART[c] && i >= 0) { const [name, id] = LEG_ART[c][i]; return { name, icon: `gear/${id}` }; }
  return LEG_INFO[g.leg!];
}
/** Toutes les icônes d'objets (chemins sous /ui/, sans .png), pour le préchargement. */
export const GEAR_ICONS: string[] = [
  ...Object.values(BASES).flatMap((l) => l.flatMap((b) => [`gear/${b.id}`, `gear/${b.id}_r`])),
  ...Object.values(LEG_INFO).map((i) => i!.icon),
  ...Object.values(LEG_ART).flatMap((l) => l.map(([, id]) => `gear/${id}`)),
];
export const SLOT_ICON: Record<GearSlot, string> = { weapon: "gear/sword", head: "gear/helm", chest: "gear/mail", hands: "gear/gauntlets" };
const CLASS_WEAPON_ICON: Record<string, string> = { warrior: "gear/sword", ranger: "gear/shortbow", mage: "gear/staff", priest: "gear/mace" };
/** Icône d'un emplacement vide (l'arme montre celle de la classe). */
export const slotIcon = (s: GearSlot, cls?: string) => (s === "weapon" && cls && CLASS_WEAPON_ICON[cls]) || SLOT_ICON[s];

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Tire une rareté selon la source (poids commun / rare / légendaire). */
export const DROP_WEIGHTS = {
  chest: [60, 36, 4],
  gold: [0, 65, 35],          // coffre de la salle au trésor, champion vaincu
  brute: [45, 50, 5],
  nemesis: [0, 75, 25],
} as const;
/** 09/12 : moins de coffres ordinaires (part gardée), mais un butin plus varié et plus marquant. */
export const CHEST_KEEP = 0.7;
export function rollRarity(w: readonly number[]) {
  const tot = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * tot;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return 0;
}

/** Crée un objet. ilvl (1–10) suit l'avancée de la partie : le butin s'améliore minute après minute. */
/** legN : légendaires débloqués par la Renommée des héros (vision C11-B), les premiers de chaque liste. */
/** cls : classe à qui l'arme est destinée (celle du héros qui ouvre le coffre, sinon tirée au hasard). */
export function rollGear(rarity: number, ilvl: number, slot: GearSlot = pick(GEAR_SLOTS), legN = 4, cls?: string): Gear {
  const r = Math.max(0, Math.min(LEG, Math.round(rarity)));
  let bi = Math.floor(Math.random() * BASES[slot].length);
  if (slot === "weapon") {
    const c = CLASS_IDS.includes(cls as HeroClass) ? cls : pick(CLASS_IDS);
    bi = pick(BASES.weapon.map((b, i) => (b.c === c ? i : -1)).filter((i) => i >= 0));
  }
  const base = BASES[slot][bi];
  const g: Gear = { s: slot, r, a: [], il: Math.max(1, Math.min(10, Math.round(ilvl))), b: bi };
  const boost = (1 + 0.2 * r) * base.mul;   // les raretés élevées roulent plus haut
  g.a.push([base.main, Math.max(1, Math.round(AFFIXES[base.main].roll(g.il) * boost))]);
  // commun : parfois un petit bonus ; rare : 1 ou 2 ; légendaire : 2, en plus de son effet
  const nx = r === 0 ? (Math.random() < 0.3 ? 1 : 0) : r === 1 ? 1 + (Math.random() < 0.5 ? 1 : 0) : 2;
  const extras = [...base.extra].sort(() => Math.random() - 0.5).slice(0, nx);
  for (const k of extras) g.a.push([k, Math.max(1, Math.round(AFFIXES[k].roll(g.il) * (0.6 + 0.15 * r)))]);
  if (r === LEG) g.leg = pick(LEGENDARY[slot].slice(0, Math.max(1, legN)));
  return g;
}

export const baseOf = (g: Gear) => BASES[g.s][g.b ?? 0] ?? BASES[g.s][0];
export function gearName(g: Gear) {
  if (g.leg) return legInfo(g)?.name ?? ITEMS[g.leg].name;
  const b = baseOf(g);
  return g.r >= 1 ? b.rare : b.name;
}
/** Icône (chemin sous /ui/, sans .png) : chaque modèle a son apparence commune et rare, chaque légendaire la sienne. */
export function gearIcon(g: Gear) {
  if (g.leg) return legInfo(g)?.icon ?? `items/${g.leg}`;
  const b = baseOf(g);
  return `gear/${b.id}${g.r >= 1 ? "_r" : ""}`;
}
export function gearLines(g: Gear): string[] {
  const out = g.a.map(([k, v]) => AFFIXES[k].label(v));
  if (g.leg) out.push(ITEMS[g.leg].desc + (g.u ? " (déjà utilisé)" : ""));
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
