// Mode solo : le joueur crée une partie où il est Maître du Donjon,
// face à une équipe de héros-bots pilotée par le serveur.
// Le menu appelle startSoloDm(n) ; main.ts fournit la connexion.
let handler: ((bots: number) => void) | null = null;

/** Branché par main.ts : crée la partie solo et entre dans le salon. */
export function setSoloHandler(f: (bots: number) => void) { handler = f; }

/** Lance une partie solo contre `bots` héros-bots (1 à 4, 3 par défaut). */
export function startSoloDm(bots = 3) { handler?.(Math.max(1, Math.min(4, Math.round(bots)))); }

// Bouton du menu principal
document.getElementById("btn-solo")?.addEventListener("click", () => startSoloDm(3));
