// ─────────────────────────────────────────────────────────────
//  Cap vers l'objectif en vue à la première personne :
//  leviers pas encore actionnés (le plus proche à pied), puis le cœur.
//  Une carte des distances à pied est calculée une fois par objectif
//  (et refaite quand les grilles du cœur se lèvent) : la boussole
//  indique la direction du chemin, pas celle du vol d'oiseau, ce qui
//  reste juste dans les dédales.
// ─────────────────────────────────────────────────────────────
import { TILE } from "../../shared/constants";
import { LAVA, WATER, lineOfSight, type Grid } from "../../shared/dungeon";

export interface GuideTarget {
  kind: "lever" | "heart" | "key" | "door";
  id: string;
  x: number; y: number;       // px du jeu
  /** Distance à pied (tuiles) ; Infinity si aucun chemin. */
  walk: number;
  /** Direction à suivre (angle monde) : vers le prochain point visible du chemin. */
  bearing: number;
  /** Points du chemin devant le héros (px du jeu), pour le chemin lumineux au sol. */
  trail: { x: number; y: number }[];
}

export interface GuideInfo {
  main: GuideTarget | null;
  /** Autres leviers à actionner (direction à vol d'oiseau). */
  others: { x: number; y: number; bearing: number }[];
  /** Leviers actionnés / total. */
  done: number; of: number;
}

const INF = 1e9;

export class FpsGuide {
  private fields = new WeakMap<Grid, Map<string, Float32Array>>();

  /** Champ des distances à pied jusqu'à la tuile (tx, ty) : Dijkstra en 4 directions, eau et lave plus chères. */
  private field(g: Grid, key: string, tx: number, ty: number): Float32Array {
    let m = this.fields.get(g);
    if (!m) this.fields.set(g, m = new Map());
    let f = m.get(key);
    if (f) return f;
    const W = g.w, H = g.h, N = W * H;
    f = new Float32Array(N).fill(INF);
    // tas binaire minimal (indices de tuiles, coût dans f)
    const heap: number[] = [];
    const push = (i: number) => {
      heap.push(i);
      let k = heap.length - 1;
      while (k > 0) { const p = (k - 1) >> 1; if (f![heap[p]] <= f![heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1, r = l + 1;
          let s = k;
          if (l < heap.length && f![heap[l]] < f![heap[s]]) s = l;
          if (r < heap.length && f![heap[r]] < f![heap[s]]) s = r;
          if (s === k) break;
          [heap[s], heap[k]] = [heap[k], heap[s]]; k = s;
        }
      }
      return top;
    };
    const start = ty * W + tx;
    if (start < 0 || start >= N) { m.set(key, f); return f; }
    f[start] = 0; push(start);
    const done = new Uint8Array(N);
    while (heap.length) {
      const i = pop();
      if (done[i]) continue;
      done[i] = 1;
      const x = i % W, y = (i / W) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0), ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
        if (!g.isFloor(nx, ny)) continue;
        const j = ny * W + nx, t = g.tiles[j];
        const c = f[i] + (t === LAVA ? 4 : t === WATER ? 1.6 : 1);
        if (c < f[j]) { f[j] = c; push(j); }
      }
    }
    m.set(key, f);
    return f;
  }

  /** Objectif du moment pour un héros en (x, y). */
  update(g: Grid, state: any, x: number, y: number): GuideInfo {
    const levers: { id: string; x: number; y: number }[] = [];
    const doors: { id: string; x: number; y: number }[] = [];
    let of = 0, done = 0;
    state.features?.forEach((f: any, id: string) => {
      if (f.kind !== "lever") return;
      of++;
      if (f.v >= 2) done++;
      else if (f.lock) doors.push({ id, x: f.kx, y: f.ky });
      else levers.push({ id, x: f.x, y: f.y });
    });
    const keys: { id: string; x: number; y: number }[] = [];
    state.pickups?.forEach((p: any, id: string) => { if (p.kind === "chest_key") keys.push({ id, x: p.x, y: p.y }); });
    // portes scellées (08/12) : levier ouvert d'abord ; sinon, avec une clé, la porte ; sans clé, un coffre à clé
    const left = levers.length + doors.length;
    type C = { kind: GuideTarget["kind"]; id: string; x: number; y: number };
    let cands: C[] = left === 0 || !(done < of)
      ? (state.heart ? [{ kind: "heart", id: "heart", x: state.heart.x, y: state.heart.y }] : [])
      : levers.length ? levers.map((l) => ({ kind: "lever" as const, ...l }))
      : (state.rg?.keys ?? 0) > 0 ? doors.map((l) => ({ kind: "door" as const, ...l }))
      : keys.map((k) => ({ kind: "key" as const, ...k }));
    if (!cands.length && state.heart) cands = [{ kind: "heart", id: "heart", x: state.heart.x, y: state.heart.y }];
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE), here = ty * g.w + tx;
    let main: GuideTarget | null = null, bestF: Float32Array | null = null;
    for (const c of cands) {
      const f = this.field(g, `${c.kind}:${c.id}`, Math.floor(c.x / TILE), Math.floor(c.y / TILE));
      const walk = here >= 0 && here < f.length ? f[here] : INF;
      if (!main || walk < main.walk) { main = { ...c, walk: walk >= INF ? Infinity : walk, bearing: 0, trail: [] }; bestF = f; }
    }
    const others = main?.kind === "heart" ? [] : [...levers, ...doors].filter((l) => !main || l.id !== main.id).map((l) => ({ x: l.x, y: l.y, bearing: Math.atan2(l.y - y, l.x - x) }));
    if (!main) return { main, others, done, of };
    main.bearing = Math.atan2(main.y - y, main.x - x);
    if (bestF && Number.isFinite(main.walk)) {
      // on descend le champ des distances : les tuiles du chemin, dans l'ordre
      const path: { x: number; y: number }[] = [];
      let cx = tx, cy = ty;
      for (let n = 0; n < 40; n++) {
        let bx = cx, by = cy, bv = bestF[cy * g.w + cx];
        for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + ox, ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
          const v = bestF[ny * g.w + nx];
          if (v < bv) { bv = v; bx = nx; by = ny; }
        }
        if (bx === cx && by === cy) break;
        cx = bx; cy = by;
        path.push({ x: (cx + 0.5) * TILE, y: (cy + 0.5) * TILE });
      }
      // direction : le point du chemin le plus loin qu'on voit d'ici (les coins du dédale restent justes)
      let aim = path[0];
      for (const p of path) {
        if (!lineOfSight(g, x, y, p.x, p.y)) break;
        aim = p;
      }
      if (path.length > 2 && aim) main.bearing = Math.atan2(aim.y - y, aim.x - x);
      main.trail = path.slice(0, 12);
    }
    return { main, others, done, of };
  }
}
