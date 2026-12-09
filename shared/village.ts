// ─────────────────────────────────────────────────────────────
//  Le village (Refuge en vue du dessus) : ce que client et serveur
//  partagent. La carte elle-même (décor, PNJ) est côté client.
//  Deux étages : 0 = le village en surface, 1 = l'antre du Maître,
//  juste dessous (le village est bâti sur le donjon sans le savoir).
// ─────────────────────────────────────────────────────────────
export const VILLAGE = {
  tile: 32,
  /** Taille de chaque étage, en tuiles. */
  layers: [{ w: 46, h: 34 }, { w: 30, h: 22 }],
  /** Vitesse de marche (px/s). */
  speed: 120,
  maxClients: 24,
  /** Bulles de discussion : longueur max et délai entre deux messages (ms). */
  sayMax: 80,
  sayGap: 1200,
};

/** Émotes (touches 1 à 5 dans le village). */
export const EMOTES = ["wave", "laugh", "heart", "angry", "zzz"] as const;
export type Emote = (typeof EMOTES)[number];

/** Apparences proposées au village (sprites du jeu). */
export const LOOKS = ["warrior", "ranger", "mage", "priest", "necro"] as const;
export type Look = (typeof LOOKS)[number];
export const isLook = (v: unknown): v is Look => typeof v === "string" && (LOOKS as readonly string[]).includes(v);

/** Partie ouverte affichée au panneau des expéditions. */
export interface OpenGame { id: string; host: string; heroes: number; dm: boolean; biome: string }
