// Parties en cours sur ce serveur, pour le panneau des expéditions du village.
// Chaque DungeonRoom s'inscrit à sa création et se retire à sa destruction.
import type { OpenGame } from "../../../shared/village";

const games = new Map<string, () => OpenGame | null>();

export function registerGame(id: string, info: () => OpenGame | null) { games.set(id, info); }
export function unregisterGame(id: string) { games.delete(id); }

/** Parties publiques encore au salon et pas pleines. */
export function openGames(): OpenGame[] {
  const out: OpenGame[] = [];
  for (const f of games.values()) { const g = f(); if (g) out.push(g); }
  return out.sort((a, b) => a.host.localeCompare(b.host));
}
