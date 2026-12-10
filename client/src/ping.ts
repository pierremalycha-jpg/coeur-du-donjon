// ─────────────────────────────────────────────────────────────
//  Pings d'équipe (héros) : G ou clic molette marque un endroit.
//  - « Ici » par défaut ; « Danger ! » si l'on vise un monstre ;
//    « Coffre » si l'on vise un coffre fermé.
//  - Les coéquipiers le voient 5 s : anneau au sol (vue de dessus),
//    losange et distance par-dessus la vue à la première personne,
//    flèche au bord de l'écran quand il est hors champ.
//  Le serveur le relaie aux seuls héros : le Maître ne le voit pas.
// ─────────────────────────────────────────────────────────────
import { TILE } from "../../shared/constants";

export type PingKind = "here" | "danger" | "chest";
export interface Ping { id: string; x: number; y: number; k: PingKind; name: string; color: number; t0: number }

export const PING_LIFE = 5;   // s
export const PING_LABEL: Record<PingKind, string> = { here: "Ici", danger: "Danger !", chest: "Coffre" };
export const PING_COLOR: Record<PingKind, number> = { here: 0x7fd8ff, danger: 0xff5048, chest: 0xffd060 };

const CHESTS = new Set(["chest", "chest_gold"]);

/**
 * Ce qu'il y a au point visé : un monstre (danger, le ping se colle à lui),
 * un coffre fermé, sinon un simple « ici ». r : rayon de tolérance (px).
 */
export function pingAt(state: any, x: number, y: number, r = TILE * 1.2): { x: number; y: number; k: PingKind } {
  let best: { x: number; y: number; k: PingKind } | null = null, bd = r;
  state.monsters?.forEach((m: any) => {
    if (m.kind === "lair") return;
    const d = Math.hypot(m.x - x, m.y - y);
    if (d < bd) { bd = d; best = { x: m.x, y: m.y, k: "danger" }; }
  });
  if (best) return best;
  bd = r;
  state.pickups?.forEach((p: any) => {
    if (!CHESTS.has(p.kind)) return;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = { x: p.x, y: p.y, k: "chest" }; }
  });
  return best ?? { x, y, k: "here" };
}

export const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");
