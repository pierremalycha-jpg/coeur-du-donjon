// ─────────────────────────────────────────────────────────────
//  Génération procédurale du donjon + utilitaires de grille.
//  Déterministe à partir d'une graine (seed).
// ─────────────────────────────────────────────────────────────
import { BIOME_IDS, MAP_H, MAP_W, TILE, type Biome, type FeatureKind } from "./constants";

export const WALL = 0;
export const FLOOR = 1;
/** Terrains praticables particuliers : l'eau ralentit les héros, la lave les brûle. */
export const WATER = 2;
export const LAVA = 3;

export interface Rect { x: number; y: number; w: number; h: number }

export interface Dungeon {
  w: number;
  h: number;
  tiles: Uint8Array;
  rooms: Rect[];
  entrance: number;   // index de la salle d'entrée
  heartRoom: number;  // index de la salle du cœur
  chests: { tx: number; ty: number }[];
  /** Salles spéciales : fontaine de soin, autel du pacte, salle au trésor. */
  special: { kind: FeatureKind; room: number }[];
  biome: Biome;
}

/** PRNG rapide et déterministe. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Grid {
  constructor(public w: number, public h: number, public tiles: Uint8Array) {}

  static fromString(w: number, h: number, s: string) {
    const t = new Uint8Array(w * h);
    for (let i = 0; i < t.length; i++) { const c = s.charCodeAt(i) - 48; t[i] = c >= 1 && c <= 3 ? c : WALL; }
    return new Grid(w, h, t);
  }
  toString() {
    let s = "";
    for (let i = 0; i < this.tiles.length; i++) s += String.fromCharCode(48 + this.tiles[i]);
    return s;
  }
  isFloor(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    return this.tiles[ty * this.w + tx] !== WALL;
  }
  /** Type de terrain d'une tuile (WALL hors de la carte). */
  tileAt(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return WALL;
    return this.tiles[ty * this.w + tx];
  }
  terrainAt(px: number, py: number) {
    return this.tileAt(Math.floor(px / TILE), Math.floor(py / TILE));
  }
  isFloorAt(px: number, py: number) {
    return this.isFloor(Math.floor(px / TILE), Math.floor(py / TILE));
  }
  /** Vrai si la boîte englobante du cercle touche un mur. */
  circleHitsWall(x: number, y: number, r: number) {
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE);
    const y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++)
      for (let tx = x0; tx <= x1; tx++)
        if (!this.isFloor(tx, ty)) return true;
    return false;
  }
}

/**
 * Déplace un cercle (approximé en boîte) avec glissement le long des murs.
 * Les déplacements sont résolus axe par axe ; un pas ne doit pas dépasser une tuile.
 */
export function moveCircle(g: Grid, x: number, y: number, dx: number, dy: number, r: number) {
  const EPS = 0.001;
  if (dx !== 0) {
    let nx = x + dx;
    if (g.circleHitsWall(nx, y, r)) {
      if (dx > 0) nx = Math.floor((nx + r) / TILE) * TILE - r - EPS;
      else nx = (Math.floor((nx - r) / TILE) + 1) * TILE + r + EPS;
      if (g.circleHitsWall(nx, y, r)) nx = x;
    }
    x = nx;
  }
  if (dy !== 0) {
    let ny = y + dy;
    if (g.circleHitsWall(x, ny, r)) {
      if (dy > 0) ny = Math.floor((ny + r) / TILE) * TILE - r - EPS;
      else ny = (Math.floor((ny - r) / TILE) + 1) * TILE + r + EPS;
      if (g.circleHitsWall(x, ny, r)) ny = y;
    }
    y = ny;
  }
  return { x, y };
}

/** Ligne de vue (échantillonnage tous les 1/4 de tuile). */
export function lineOfSight(g: Grid, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const steps = Math.ceil(dist / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!g.isFloorAt(x0 + dx * t, y0 + dy * t)) return false;
  }
  return true;
}

export function roomCenter(r: Rect) {
  return { tx: Math.floor(r.x + r.w / 2), ty: Math.floor(r.y + r.h / 2) };
}

export function tileInRect(tx: number, ty: number, r: Rect, margin = 0) {
  return tx >= r.x - margin && tx < r.x + r.w + margin && ty >= r.y - margin && ty < r.y + r.h + margin;
}

/** Lieu tiré de la graine (quand le Maître laisse « Au hasard »). */
export const biomeOfSeed = (seed: number): Biome => BIOME_IDS[(seed >>> 3) % BIOME_IDS.length];

/**
 * Génère un donjon : salles rectangulaires reliées par des couloirs de 3 tuiles.
 * Le plan (salles, couloirs, coffres) ne dépend que de la graine ; le lieu y ajoute son terrain.
 */
export function generateDungeon(seed: number, biome: Biome = biomeOfSeed(seed)): Dungeon {
  const rnd = mulberry32(seed);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const w = MAP_W, h = MAP_H;
  const tiles = new Uint8Array(w * h);
  const rooms: Rect[] = [];

  // 1) Placement des salles sans chevauchement
  for (let tries = 0; tries < 400 && rooms.length < 13; tries++) {
    const rw = ri(7, 13), rh = ri(6, 10);
    const r = { x: ri(2, w - rw - 2), y: ri(2, h - rh - 2), w: rw, h: rh };
    const overlaps = rooms.some(o =>
      r.x - 3 < o.x + o.w && r.x + r.w + 3 > o.x && r.y - 3 < o.y + o.h && r.y + r.h + 3 > o.y);
    if (!overlaps) rooms.push(r);
  }

  const corr = new Uint8Array(w * h);   // tuiles des couloirs : le terrain du lieu ne les bouche jamais
  const carve = (tx: number, ty: number) => {
    if (tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1) tiles[ty * w + tx] = FLOOR;
  };
  for (const r of rooms)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) carve(x, y);

  // 2) Arbre couvrant minimal (Prim) + quelques boucles
  const centers = rooms.map(roomCenter);
  const d2 = (a: number, b: number) =>
    (centers[a].tx - centers[b].tx) ** 2 + (centers[a].ty - centers[b].ty) ** 2;
  const inTree = new Set<number>([0]);
  const edges: [number, number][] = [];
  while (inTree.size < rooms.length) {
    let best: [number, number] | null = null, bestD = Infinity;
    for (const a of inTree)
      for (let b = 0; b < rooms.length; b++)
        if (!inTree.has(b) && d2(a, b) < bestD) { bestD = d2(a, b); best = [a, b]; }
    if (!best) break;
    edges.push(best);
    inTree.add(best[1]);
  }
  for (let k = 0; k < 3; k++) {
    const a = ri(0, rooms.length - 1), b = ri(0, rooms.length - 1);
    if (a !== b) edges.push([a, b]);
  }

  // 1 = couloir, 2 = axe du couloir (le canal des égouts)
  const mark = (tx: number, ty: number, axis: boolean) => {
    if (tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1) corr[ty * w + tx] = Math.max(corr[ty * w + tx], axis ? 2 : 1);
  };
  const carveCorridor = (a: number, b: number) => {
    const A = centers[a], B = centers[b];
    const horizFirst = rnd() < 0.5;
    const hLine = (y: number, x0: number, x1: number) => {
      for (let x = Math.min(x0, x1) - 1; x <= Math.max(x0, x1) + 1; x++)
        for (let k = -1; k <= 1; k++) { carve(x, y + k); mark(x, y + k, k === 0 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1)); }
    };
    const vLine = (x: number, y0: number, y1: number) => {
      for (let y = Math.min(y0, y1) - 1; y <= Math.max(y0, y1) + 1; y++)
        for (let k = -1; k <= 1; k++) { carve(x + k, y); mark(x + k, y, k === 0 && y >= Math.min(y0, y1) && y <= Math.max(y0, y1)); }
    };
    if (horizFirst) { hLine(A.ty, A.tx, B.tx); vLine(B.tx, A.ty, B.ty); }
    else { vLine(A.tx, A.ty, B.ty); hLine(B.ty, A.tx, B.tx); }
  };
  for (const [a, b] of edges) carveCorridor(a, b);

  // 3) Entrée = salle la plus à gauche ; cœur = salle la plus éloignée (BFS)
  let entrance = 0;
  rooms.forEach((r, i) => { if (r.x < rooms[entrance].x) entrance = i; });
  const grid = new Grid(w, h, tiles);
  const dist = bfs(grid, [roomCenter(rooms[entrance])]);
  let heartRoom = entrance === 0 ? 1 : 0, far = -1;
  rooms.forEach((r, i) => {
    if (i === entrance) return;
    const c = roomCenter(r);
    const d = dist[c.ty * w + c.tx];
    if (d > far) { far = d; heartRoom = i; }
  });

  // 4) Salles spéciales : trésor loin de l'entrée, fontaine à mi-chemin, autel ailleurs
  const others = rooms.map((r, i) => ({ i, d: dist[roomCenter(r).ty * w + roomCenter(r).tx] }))
    .filter((o) => o.i !== entrance && o.i !== heartRoom && o.d > 0 && rooms[o.i].w >= 5 && rooms[o.i].h >= 5)
    .sort((a, b) => a.d - b.d);
  const special: Dungeon["special"] = [];
  const take = (idx: number) => others.splice(Math.max(0, Math.min(others.length - 1, idx)), 1)[0];
  if (others.length) special.push({ kind: "treasure", room: take(others.length - 1).i });
  if (others.length) special.push({ kind: "fountain", room: take(Math.floor(others.length / 2)).i });
  if (others.length) special.push({ kind: "altar", room: take(Math.floor(rnd() * others.length)).i });
  // Prison plutôt loin, bibliothèque et forge n'importe où (on garde quelques salles ordinaires)
  if (others.length > 2) special.push({ kind: "prison", room: take(Math.floor(others.length * (0.5 + 0.5 * rnd()))).i });
  if (others.length > 2) special.push({ kind: "library", room: take(Math.floor(rnd() * others.length)).i });
  if (others.length > 2) special.push({ kind: "forge", room: take(Math.floor(rnd() * others.length)).i });
  const isSpecial = (i: number) => special.some((sp) => sp.room === i);

  // 5) Terrain du lieu (tirages à part : le plan reste le même d'un lieu à l'autre)
  applyBiome(biome, mulberry32(seed ^ 0x5bd1e995), { w, h, tiles, rooms, corr, plain: (i) => i !== entrance && i !== heartRoom && !isSpecial(i) });

  // 6) Coffres dans environ la moitié des autres salles, 3 dans la salle au trésor
  const chests: { tx: number; ty: number }[] = [];
  rooms.forEach((r, i) => {
    if (i === entrance || i === heartRoom || isSpecial(i) || rnd() < 0.45) return;
    chests.push({ tx: ri(r.x + 1, r.x + r.w - 2), ty: ri(r.y + 1, r.y + r.h - 2) });
  });
  // un coffre repose toujours sur du sol sec
  const dry = () => { for (const c of chests) tiles[c.ty * w + c.tx] = FLOOR; };
  const tr = special.find((sp) => sp.kind === "treasure");
  if (tr) {
    const r = rooms[tr.room], c = roomCenter(r);
    for (const dx of [-1, 0, 1]) chests.push({ tx: c.tx + dx * 2 >= r.x && c.tx + dx * 2 < r.x + r.w ? c.tx + dx * 2 : c.tx, ty: r.y + 1 });
  }

  dry();
  // aucun coffre ne doit être encerclé par la lave : on l'écarte autour de ceux qui le seraient
  for (let rad = 1; rad < 12; rad++) {
    const safe = bfs(new Grid(w, h, tiles.map((t) => (t === LAVA ? WALL : t))), [roomCenter(rooms[entrance])]);
    const cut = chests.filter((c) => safe[c.ty * w + c.tx] < 0);
    if (!cut.length) break;
    for (const c of cut)
      for (let y = c.ty - rad; y <= c.ty + rad; y++) for (let x = c.tx - rad; x <= c.tx + rad; x++)
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && tiles[y * w + x] === LAVA) tiles[y * w + x] = FLOOR;
  }
  return { w, h, tiles, rooms, entrance, heartRoom, chests, special, biome };
}

interface BiomeCtx { w: number; h: number; tiles: Uint8Array; rooms: Rect[]; corr: Uint8Array; plain: (room: number) => boolean }

/**
 * Terrain propre au lieu. Les couloirs ne sont jamais bouchés ni couverts de
 * lave : toutes les salles restent reliées par un chemin sans danger.
 */
function applyBiome(biome: Biome, rnd: () => number, { w, h, tiles, rooms, corr, plain }: BiomeCtx) {
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const at = (x: number, y: number) => y * w + x;
  const inRoom = (x: number, y: number) => rooms.findIndex((r) => tileInRect(x, y, r));
  /** Petite tache de terrain (marche aléatoire) limitée aux tuiles acceptées. */
  const blob = (x: number, y: number, n: number, kind: number, ok: (x: number, y: number) => boolean) => {
    const x0 = x, y0 = y;
    for (let i = 0; i < n * 12 && n > 0; i++) {
      if (ok(x, y) && tiles[at(x, y)] === FLOOR) { tiles[at(x, y)] = kind; n--; }
      if (rnd() < 0.5) x += rnd() < 0.5 ? 1 : -1; else y += rnd() < 0.5 ? 1 : -1;
      if (Math.abs(x - x0) > 2 || Math.abs(y - y0) > 2 || !ok(x, y)) { x = x0; y = y0; }   // la tache reste ramassée
    }
  };

  if (biome === "crypt") {
    // Piliers dans les grandes salles ordinaires : ils coupent les lignes de tir
    rooms.forEach((r, i) => {
      if (!plain(i) || r.w < 9 || r.h < 7) return;
      for (const [px, py] of [[r.x + 2, r.y + 2], [r.x + r.w - 3, r.y + 2], [r.x + 2, r.y + r.h - 3], [r.x + r.w - 3, r.y + r.h - 3]])
        if (!corr[at(px, py)] && rnd() < 0.8) tiles[at(px, py)] = WALL;
    });
  } else if (biome === "sewers") {
    // Canal au milieu des couloirs (il traverse aussi les salles ordinaires) ; trottoirs secs de chaque côté
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (corr[at(x, y)] !== 2 || tiles[at(x, y)] !== FLOOR) continue;
      const room = inRoom(x, y);
      if (room < 0 || plain(room)) tiles[at(x, y)] = WATER;
    }
    // Passerelles : on coupe le canal de temps en temps pour traverser à sec
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++)
      if (tiles[at(x, y)] === WATER && (x * 7 + y * 13) % 6 === 0) tiles[at(x, y)] = FLOOR;
    // Bassins dans quelques salles
    rooms.forEach((r, i) => {
      if (!plain(i) || rnd() < 0.4) return;
      const bw = ri(2, 3), bh = ri(2, 3), bx = ri(r.x + 1, r.x + r.w - bw - 1), by = ri(r.y + 1, r.y + r.h - bh - 1);
      for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) if (tiles[at(x, y)] === FLOOR) tiles[at(x, y)] = WATER;
    });
  } else if (biome === "cavern") {
    // Salles érodées : coins arrondis et bords entaillés (jamais sur un couloir)
    rooms.forEach((r) => {
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        if (corr[at(x, y)]) continue;
        const dx = Math.min(x - r.x, r.x + r.w - 1 - x), dy = Math.min(y - r.y, r.y + r.h - 1 - y);
        if (dx + dy < 2 || ((dx === 0 || dy === 0) && rnd() < 0.3)) tiles[at(x, y)] = WALL;
      }
    });
    // Flaques éparses dans les salles ordinaires
    rooms.forEach((r, i) => {
      if (!plain(i) || rnd() < 0.35) return;
      blob(ri(r.x + 1, r.x + r.w - 2), ri(r.y + 1, r.y + r.h - 2), ri(3, 6), WATER, (x, y) => tileInRect(x, y, r, -1));
    });
  } else if (biome === "furnace") {
    // Bassins de lave dans les salles ordinaires, à l'écart des couloirs
    rooms.forEach((r, i) => {
      if (!plain(i)) return;
      const n = rnd() < 0.5 ? 1 : 2;
      for (let k = 0; k < n; k++)
        blob(ri(r.x + 1, r.x + r.w - 2), ri(r.y + 1, r.y + r.h - 2), ri(4, 8), LAVA, (x, y) => tileInRect(x, y, r, -1) && !corr[at(x, y)]);
    });
  }
}

/**
 * Carte de distances (en pas de tuile) depuis plusieurs sources, 8-connexe
 * sans couper les coins. Sert au pathfinding des monstres (flow field).
 */
export function bfs(g: Grid, sources: { tx: number; ty: number }[], out?: Int32Array) {
  const n = g.w * g.h;
  const dist = out ?? new Int32Array(n);
  dist.fill(-1);
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  for (const s of sources) {
    if (!g.isFloor(s.tx, s.ty)) continue;
    const i = s.ty * g.w + s.tx;
    if (dist[i] === -1) { dist[i] = 0; queue[qt++] = i; }
  }
  while (qh < qt) {
    const i = queue[qh++];
    const x = i % g.w, y = (i - x) / g.w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (!g.isFloor(nx, ny)) continue;
        if (dx && dy && (!g.isFloor(x + dx, y) || !g.isFloor(x, y + dy))) continue;
        const j = ny * g.w + nx;
        if (dist[j] === -1) { dist[j] = dist[i] + 1; queue[qt++] = j; }
      }
  }
  return dist;
}

/**
 * Orientation d'un mur de flammes posé sur une case : il se met en travers
 * du passage le plus étroit. 0 = horizontal (3 cases en x), 1 = vertical.
 */
export function flameDir(g: Grid, tx: number, ty: number): 0 | 1 {
  const run = (dx: number, dy: number) => {
    let n = 0;
    for (let i = 1; i <= 4 && g.isFloor(tx + dx * i, ty + dy * i); i++) n++;
    return n;
  };
  const h = run(1, 0) + run(-1, 0), v = run(0, 1) + run(0, -1);
  return h <= v ? 0 : 1;
}
