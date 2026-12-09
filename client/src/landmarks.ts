// ─────────────────────────────────────────────────────────────
//  Repères du donjon (09/12) : ce qui rend les lieux clés lisibles
//  d'un coup d'œil, dans la vue des héros comme dans celle du Maître.
//  - portes des leviers : chaque seuil d'une salle de levier est une
//    porte (fermée à clé tant que le levier est scellé) ;
//  - mobilier des salles clés (obélisques et braseros du cœur,
//    braseros autour du levier, chandelles de l'autel).
// ─────────────────────────────────────────────────────────────
import { CHASM, GATE, WALL, type Grid } from "../../shared/dungeon";

export interface DoorRun {
  fid: string;            // levier derrière la porte
  tiles: number[];        // cases du seuil (grilles tant que la porte est fermée)
  cx: number; cy: number; // milieu du seuil (tuiles, plan de la porte au milieu des cases)
  nx: number; ny: number; // normale vers l'extérieur de la salle
  w: number;              // largeur (cases)
}

/** Seuils des salles de levier (1 à 2 cases de large ; au-delà, on garde des grilles). */
export function leverDoorRuns(g: Grid, features: any): DoorRun[] {
  const out: DoorRun[] = [];
  features?.forEach((f: any, fid: string) => {
    if (f.kind !== "lever" || !(f.rw > 0)) return;
    const sides: { cells: [number, number][]; nx: number; ny: number }[] = [
      { cells: [], nx: 0, ny: -1 }, { cells: [], nx: 0, ny: 1 }, { cells: [], nx: -1, ny: 0 }, { cells: [], nx: 1, ny: 0 },
    ];
    for (let x = f.rx; x < f.rx + f.rw; x++) { sides[0].cells.push([x, f.ry - 1]); sides[1].cells.push([x, f.ry + f.rh]); }
    for (let y = f.ry; y < f.ry + f.rh; y++) { sides[2].cells.push([f.rx - 1, y]); sides[3].cells.push([f.rx + f.rw, y]); }
    const open = (x: number, y: number) => { const t = g.tileAt(x, y); return t !== WALL && t !== CHASM; };
    for (const sd of sides) for (let k = 0; k < sd.cells.length;) {
      if (!open(sd.cells[k][0], sd.cells[k][1])) { k++; continue; }
      let e = k; while (e < sd.cells.length && open(sd.cells[e][0], sd.cells[e][1])) e++;
      const run = sd.cells.slice(k, e);
      k = e;
      if (run.length > 2) continue;
      const xs = run.map((c) => c[0]), ys = run.map((c) => c[1]);
      out.push({
        fid, tiles: run.map(([x, y]) => y * g.w + x), w: run.length, nx: sd.nx, ny: sd.ny,
        cx: (Math.min(...xs) + Math.max(...xs) + 1) / 2, cy: (Math.min(...ys) + Math.max(...ys) + 1) / 2,
      });
    }
  });
  return out;
}

/** La porte est-elle fermée (une de ses cases est encore une grille) ? */
export function doorShut(g: Grid, d: DoorRun) { return d.tiles.some((i) => g.tiles[i] === GATE); }

/** Rectangle de la salle d'une clé (« x,y,w,h » dans data), ou null. */
export function keyRoom(p: any): { x: number; y: number; w: number; h: number } | null {
  const v = String(p?.data ?? "").split(",").map(Number);
  return v.length === 4 && v.every(Number.isFinite) ? { x: v[0], y: v[1], w: v[2], h: v[3] } : null;
}
