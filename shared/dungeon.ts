// ─────────────────────────────────────────────────────────────
//  Génération procédurale du donjon + utilitaires de grille.
//  Déterministe à partir d'une graine (seed).
// ─────────────────────────────────────────────────────────────
import { ARENA, BIOME_IDS, HEART_ROOM, LAYOUT, MAP_H, MAP_W, ROOMS, ROUTE, TILE, SHAPE, type Biome, type FeatureKind } from "./constants";

export const WALL = 0;
export const FLOOR = 1;
/** Terrains praticables particuliers : l'eau ralentit les héros, la lave les brûle. */
export const WATER = 2;
export const LAVA = 3;
/** Grille fermée devant la chambre du cœur : un mur tant que les leviers ne sont pas tous actionnés. */
export const GATE = 4;
/** Gouffre : on ne peut pas y marcher, mais la vue et les projectiles passent au-dessus. */
export const CHASM = 5;

export interface Rect { x: number; y: number; w: number; h: number }

export interface Dungeon {
  w: number;
  h: number;
  tiles: Uint8Array;
  rooms: Rect[];
  entrance: number;   // index de la salle d'entrée
  heartRoom: number;  // index de la salle du cœur
  chests: { tx: number; ty: number }[];
  /** Salles spéciales : fontaine de soin, autel du pacte, salle au trésor, leviers. */
  special: { kind: FeatureKind; room: number }[];
  /** Grilles de la chambre du cœur : index de tuile et terrain d'origine (rendu à l'ouverture). */
  gates: { i: number; t: number }[];
  /** Formes de salles posées par le générateur (pont, cloître, colonnade, salle à seuils). */
  shapes: { room: number; kind: "bridge" | "cloister" | "colonnade" | "door" }[];
  biome: Biome;
  /** Raccourcis (C3-B) : murs qui s'ouvrent quand le levier de la salle est actionné. */
  shortcuts: { room: number; tiles: number[] }[];
  /** Niches secrètes : un mur qui sonne creux (door), une niche derrière avec un coffre doré (tx, ty). */
  secrets: { door: number[]; tx: number; ty: number }[];
  /** Écluses des Égouts (C13-C) : couloirs que le Maître inonde un moment. */
  sluices: { tx: number; ty: number; tiles: number[] }[];
  /** Seuils à herse : passages de 1 à 4 tuiles au débouché d'une salle (tx, ty = milieu, en tuiles). */
  chokes: { tiles: number[]; tx: number; ty: number }[];
  /** Salles des clés (une par aile, au bout de son enfilade) ; le serveur y pose les clés. */
  keyRooms: number[];
  /** Le carrefour, l'antichambre et la salle du pont de l'allée (parcours du 09/12). */
  route: { hub: number; ante: number; bridge: number; wings: { vest: number; lever: number; key: number }[] };
}

/** Taille de la carte selon le nombre de héros (vision C12) : environ 100 s de marche par tournée. */
export function mapSizeFor(heroes: number): [number, number] {
  return heroes <= 1 ? SHAPE.size[0] : heroes === 2 ? SHAPE.size[1] : SHAPE.size[2];
}

/**
 * Anneaux du donjon (vision C12) : 0 = vestibule (près de l'entrée), 1 = carrefours et leviers, 2 = abords du cœur.
 * Calculés d'après la distance de marche depuis l'entrée, rapportée à celle du cœur ; -1 hors du sol.
 */
export function ringField(g: Grid, entrance: { tx: number; ty: number }, heart: { tx: number; ty: number }) {
  const open = new Grid(g.w, g.h, g.tiles.map((t) => (t === GATE ? FLOOR : t)));
  const d = bfs(open, [entrance]);
  const far = Math.max(1, d[heart.ty * g.w + heart.tx]);
  const out = new Int8Array(g.w * g.h).fill(-1);
  for (let i = 0; i < d.length; i++) if (d[i] >= 0) out[i] = d[i] < far * SHAPE.rings[0] ? 0 : d[i] < far * SHAPE.rings[1] ? 1 : 2;
  return out;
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
    for (let i = 0; i < t.length; i++) { const c = s.charCodeAt(i) - 48; t[i] = c >= 1 && c <= 5 ? c : WALL; }
    return new Grid(w, h, t);
  }
  toString() {
    let s = "";
    for (let i = 0; i < this.tiles.length; i++) s += String.fromCharCode(48 + this.tiles[i]);
    return s;
  }
  isFloor(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    const t = this.tiles[ty * this.w + tx];
    return t !== WALL && t !== GATE && t !== CHASM;
  }
  /** Rien ne bloque la vue ni les projectiles : sol, eau, lave ou gouffre (pas les murs ni les grilles). */
  isClear(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return false;
    const t = this.tiles[ty * this.w + tx];
    return t !== WALL && t !== GATE;
  }
  isClearAt(px: number, py: number) {
    return this.isClear(Math.floor(px / TILE), Math.floor(py / TILE));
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
export function moveCircle(g: Grid, x: number, y: number, dx: number, dy: number, r: number, slide = 0) {
  const EPS = 0.001;
  if (dx !== 0) {
    let nx = x + dx;
    if (g.circleHitsWall(nx, y, r)) {
      // coin effleuré (héros, slide > 0) : on glisse sur l'autre axe au lieu de buter net
      if (slide > 0) y = cornerNudge(g, x, nx, y, r, slide, Math.abs(dx), dy, false);
      if (g.circleHitsWall(nx, y, r)) {
        if (dx > 0) nx = Math.floor((nx + r) / TILE) * TILE - r - EPS;
        else nx = (Math.floor((nx - r) / TILE) + 1) * TILE + r + EPS;
        if (g.circleHitsWall(nx, y, r)) nx = x;
      }
    }
    x = nx;
  }
  if (dy !== 0) {
    let ny = y + dy;
    if (g.circleHitsWall(x, ny, r)) {
      if (slide > 0) x = cornerNudge(g, y, ny, x, r, slide, Math.abs(dy), dx, true);
      if (g.circleHitsWall(x, ny, r)) {
        if (dy > 0) ny = Math.floor((ny + r) / TILE) * TILE - r - EPS;
        else ny = (Math.floor((ny - r) / TILE) + 1) * TILE + r + EPS;
        if (g.circleHitsWall(x, ny, r)) ny = y;
      }
    }
    y = ny;
  }
  return { x, y };
}

/**
 * Glissement sur un coin (moveCircle des héros) : le pas sur l'axe principal (de m0 à m1) bute sur une tuile
 * qui ne déborde que de « slide » px sur l'axe secondaire (coordonnée s). Renvoie s décalée vers le côté libre
 * d'au plus « step » px (jamais plus vite que le pas lui-même), ou s inchangée si c'est un vrai mur.
 * « other » : déplacement voulu sur l'axe secondaire (on ne glisse pas à contre-sens de l'appui).
 * vert : l'axe principal est y. Calcul pur (grille + nombres) : identique sur le serveur et le client.
 */
function cornerNudge(g: Grid, m0: number, m1: number, s: number, r: number, slide: number, step: number, other: number, vert: boolean) {
  const EPS = 0.001;
  const hits = (m: number, v: number) => vert ? g.circleHitsWall(v, m, r) : g.circleHitsWall(m, v, r);
  const up = (Math.floor((s - r) / TILE) + 1) * TILE + r + EPS - s;    // décalage (+) qui dégage le bord « bas » de la boîte
  const down = s - (Math.floor((s + r) / TILE) * TILE - r - EPS);      // décalage (-) qui dégage le bord « haut »
  let best = 0;
  if (up > 0 && up <= slide && other >= 0 && !hits(m0, s + up) && !hits(m1, s + up)) best = up;
  if (down > 0 && down <= slide && other <= 0 && !hits(m0, s - down) && !hits(m1, s - down) && (best === 0 || down < best)) best = -down;
  if (best === 0) return s;
  return s + Math.sign(best) * Math.min(Math.abs(best), step);
}

/** Vrai si un gouffre se trouve à r tuiles ou moins (ponts et bords : ni repaire, ni caisse). */
export function nearChasm(g: Grid, tx: number, ty: number, r = 1) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (g.tileAt(tx + dx, ty + dy) === CHASM) return true;
  return false;
}

/** Ligne de vue (échantillonnage tous les 1/4 de tuile) : elle passe au-dessus des gouffres. */
export function lineOfSight(g: Grid, x0: number, y0: number, x1: number, y1: number) {
  const dx = x1 - x0, dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  const steps = Math.ceil(dist / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!g.isClearAt(x0 + dx * t, y0 + dy * t)) return false;
  }
  return true;
}

/** Ligne droite praticable à pied (ni mur, ni grille, ni gouffre) : pour décider d'aller tout droit. */
export function lineOfWalk(g: Grid, x0: number, y0: number, x1: number, y1: number) {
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

/** Vrai si au moins une tuile de la salle est atteinte dans ce champ de distances (le centre peut être un îlot ou un gouffre). */
export function roomReached(r: Rect, field: Int32Array, w: number) {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (field[y * w + x] >= 0) return true;
  return false;
}

export function tileInRect(tx: number, ty: number, r: Rect, margin = 0) {
  return tx >= r.x - margin && tx < r.x + r.w + margin && ty >= r.y - margin && ty < r.y + r.h + margin;
}

/** Lieu tiré de la graine (quand le Maître laisse « Au hasard »). */
export const biomeOfSeed = (seed: number): Biome => BIOME_IDS[(seed >>> 3) % BIOME_IDS.length];

/**
 * Génère un donjon : salles rectangulaires reliées par des couloirs de 3 tuiles.
 * Le plan (salles, couloirs, coffres) ne dépend que de la graine ; le lieu y ajoute son terrain.
 * Si les grilles de la chambre du cœur coupaient une autre salle du reste du donjon,
 * on retire un autre plan (dérivé de la même graine : le résultat reste déterministe).
 */
export function generateDungeon(seed: number, biome: Biome = biomeOfSeed(seed), heroes = 4): Dungeon {
  const [w, h] = mapSizeFor(heroes);
  for (let k = 0; k < 20; k++) {
    const d = generatePlan((seed + Math.imul(k, 0x9e3779b1)) >>> 0, biome, false, w, h);
    if (d) return d;
  }
  return generatePlan(seed, biome, true, w, h)!;
}

function generatePlan(seed: number, biome: Biome, force = false, w = MAP_W, h = MAP_H): Dungeon | null {
  const rnd = mulberry32(seed);
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const area = (w * h) / (MAP_W * MAP_H);   // petites cartes : moins de salles, mêmes formes
  const tiles = new Uint8Array(w * h);
  const rooms: Rect[] = [];

  // ── Parcours (refonte du 09/12) ─────────────────────────────────────────────
  // Camp isolé à l'ouest → couloir → Carrefour → trois ailes (une clé, une porte, un levier chacune)
  // → Antichambre (fontaine) → grilles → allée périlleuse (salle du pont) → nef du cœur à l'est.
  // Le plan est posé par gabarit, pas au hasard : chaque salle a un rôle, chaque couloir mène quelque part.
  const R = ROUTE;
  const midY = h >> 1;
  const sc = (v: number, k: number, lo: number) => Math.max(lo, Math.min(v, Math.round(k)));
  const heartW = sc(HEART_ROOM.w, w * 0.165, 11), heartH = sc(HEART_ROOM.h, h * 0.18, 9);
  const hubW = sc(R.hub[0], w * 0.12, 9), hubH = sc(R.hub[1], h * 0.14, 8);
  const anteW = sc(R.ante[0], w * 0.1, 9), anteH = sc(R.ante[1], h * 0.12, 7);
  const campW = sc(R.camp[0], w * 0.08, 7), campH = sc(R.camp[1], h * 0.085, 6);
  const arenas: number[] = [];
  const isArena = (i: number) => arenas.includes(i);
  const add = (r: Rect) => { rooms.push(r); return rooms.length - 1; };
  const at = (cx: number, cy: number, rw: number, rh: number): Rect => ({ x: Math.round(cx - rw / 2), y: Math.round(cy - rh / 2), w: rw, h: rh });
  const camp = add({ x: 2, y: midY - (campH >> 1) + ri(-2, 2), w: campW, h: campH });
  const hub = add(at(w * 0.24, midY + ri(-1, 1), hubW, hubH));
  const ante = add(at(w * 0.5, midY + ri(-1, 1), anteW, anteH));
  const heartHall = add({ x: w - 3 - heartW, y: midY - (heartH >> 1), w: heartW, h: heartH });
  // salle du pont de l'allée : entre l'antichambre et la nef
  const gapX0 = rooms[ante].x + anteW, gapX1 = rooms[heartHall].x;
  const brW = Math.max(7, Math.min(R.bridge[0], gapX1 - gapX0 - 8)), brH = Math.max(7, Math.min(R.bridge[1], heartH - 2));
  const bridgeHall = add(at((gapX0 + gapX1) / 2, midY + ri(-1, 1), brW, brH));
  // bandes des ailes, au-dessus et au-dessous de l'axe central
  const half = Math.ceil(Math.max(heartH, hubH, anteH, brH) / 2) + 3;
  const top = { y0: 2, y1: midY - half }, bot = { y0: midY + half, y1: h - 2 };
  const eTop = rnd() < 0.5;   // la troisième aile, à l'est, est en haut ou en bas ; la crypte prend l'autre coin
  type Cell = { r: number; c: number; x0: number; y0: number; cw: number; ch: number; room: number };
  /** Découpe une bande en cases (rangée 0 = près de l'axe central) et pose une salle dans chacune. */
  const cellsOf = (x0: number, x1: number, band: { y0: number; y1: number }, upper: boolean) => {
    const bw = x1 - x0, bh = band.y1 - band.y0;
    const cols = bw >= 33 ? 3 : 2, rows = bh >= 24 ? 2 : 1;
    const cw = bw / cols, ch = bh / rows;
    const out: Cell[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const yRow = upper ? rows - 1 - r : r;   // rangée 0 au plus près du centre
      out.push({ r, c, x0: x0 + c * cw, y0: band.y0 + yRow * ch, cw, ch, room: -1 });
    }
    return { cells: out, rows, cols };
  };
  const putRoom = (cell: Cell, wr: [number, number], hr: [number, number]) => {
    const rw = Math.max(5, Math.min(ri(wr[0], wr[1]), Math.floor(cell.cw) - 4)), rh = Math.max(5, Math.min(ri(hr[0], hr[1]), Math.floor(cell.ch) - 4));
    const x = ri(Math.ceil(cell.x0) + 2, Math.max(Math.ceil(cell.x0) + 2, Math.floor(cell.x0 + cell.cw) - rw - 2));
    const y = ri(Math.ceil(cell.y0) + 2, Math.max(Math.ceil(cell.y0) + 2, Math.floor(cell.y0 + cell.ch) - rh - 2));
    cell.room = add({ x: Math.max(2, x), y: Math.max(2, Math.min(h - rh - 2, y)), w: rw, h: rh });
    return cell.room;
  };
  const edges: [number, number][] = [];
  const loops: [number, number][] = [];
  const wings: { vest: number; lever: number; key: number; cells: Cell[] }[] = [];
  /**
   * Une aile : le vestibule (près de l'entrée de l'aile) montre tout de suite la porte verrouillée du levier ;
   * la clé est au bout de l'aile, au fond d'une enfilade de salles ; une boucle ramène au vestibule quand c'est possible.
   */
  const wing = (x0: number, x1: number, band: { y0: number; y1: number }, upper: boolean, entryX: number, westWing = false) => {
    const { cells, cols, rows } = cellsOf(x0, x1, band, upper);
    const cell = (r: number, c: number) => cells.find((k) => k.r === r && k.c === c);
    let vc = 0;
    for (let c = 1; c < cols; c++) if (Math.abs(x0 + (c + 0.5) * (x1 - x0) / cols - entryX) < Math.abs(x0 + (vc + 0.5) * (x1 - x0) / cols - entryX)) vc = c;
    // une seule rangée : le vestibule au milieu, sinon la salle du levier boucherait l'enfilade
    if (rows === 1 && cols >= 3) vc = 1;
    const V = cell(0, vc)!;
    const sideCols = [vc - 1, vc + 1].filter((c) => c >= 0 && c < cols);
    // la salle du levier à côté du vestibule, du côté opposé à l'arrivée quand l'arrivée est de biais (le couloir ne la traverse pas)
    const colX = (c: number) => x0 + (c + 0.5) * (x1 - x0) / cols;
    const lPick = ri(0, sideCols.length - 1);
    const lc = sideCols.length > 1 && Math.abs(entryX - colX(vc)) > (x1 - x0) / cols / 4
      ? sideCols.sort((a, b) => Math.abs(colX(b) - entryX) - Math.abs(colX(a) - entryX))[0] : sideCols[lPick];
    // une seule rangée, à l'ouest : le levier côté ouest, l'est reste libre pour rejoindre la crypte ou l'aile est
    const L = cell(0, rows === 1 && westWing ? Math.min(...sideCols) : lc)!;
    putRoom(V, R.vest[0], R.vest[1]);
    putRoom(L, ARENA.w, ARENA.h);
    arenas.push(L.room);
    // enfilade : parcours en profondeur depuis le vestibule, d'abord le long de la rangée, jamais par la salle du levier
    const seen = new Set<Cell>([V, L]);
    const depth = new Map<Cell, number>([[V, 0]]);
    let K = V;
    const dfs = (a: Cell) => {
      const nb = [cell(a.r, a.c - 1), cell(a.r, a.c + 1), cell(a.r + 1, a.c), cell(a.r - 1, a.c)].filter((k): k is Cell => !!k && !seen.has(k));
      for (const b of nb) {
        if (seen.has(b)) continue;
        seen.add(b);
        if (b.room < 0) putRoom(b, R.room[0], R.room[1]);
        edges.push([a.room, b.room]);
        depth.set(b, depth.get(a)! + 1);
        if (depth.get(b)! > depth.get(K)!) K = b;
        dfs(b);
      }
    };
    dfs(V);
    // la salle de la clé : la plus profonde de l'enfilade, un peu plus grande (on s'y bat contre ses gardiens)
    if (K !== V) {
      const r = rooms[K.room], kw = Math.min(R.vault[0], Math.floor(K.cw) - 4), kh = Math.min(R.vault[1], Math.floor(K.ch) - 4);
      if (kw > r.w && kh > r.h) rooms[K.room] = { x: Math.round(K.x0 + (K.cw - kw) / 2), y: Math.round(K.y0 + (K.ch - kh) / 2), w: kw, h: kh };
    }
    // boucle : une salle de l'enfilade voisine du vestibule, autre que la première, y revient directement
    for (const b of [cell(1, vc), cell(0, vc - 1), cell(0, vc + 1)]) {
      if (!b || b === L || b.room < 0 || edges.some(([p, q]) => (p === V.room && q === b.room) || (q === V.room && p === b.room))) continue;
      loops.push([V.room, b.room]); break;
    }
    edges.push([V.room, L.room]);
    wings.push({ vest: V.room, lever: L.room, key: K.room, cells });
    return { V, L, K, cells, cols };
  };
  const leftX1 = Math.floor(w * 0.47), rightX0 = Math.ceil(w * 0.52);
  const wN = wing(3, leftX1, top, true, rooms[hub].x + (hubW >> 1), true);
  const wS = wing(3, leftX1, bot, false, rooms[hub].x + (hubW >> 1), true);
  const wE = wing(rightX0, w - 3, eTop ? top : bot, eTop, rooms[ante].x + (anteW >> 1));
  // la crypte : l'autre coin est, un détour au bout de l'aile voisine (trésor et autel)
  const crypt: number[] = [];
  {
    const { cells } = cellsOf(rightX0, w - 3, eTop ? bot : top, !eTop);
    const far = cells.filter((k) => k.r === Math.max(...cells.map((q) => q.r)));
    const c1 = far[0], c2 = far[far.length - 1];
    if (c1 && c2 && c1 !== c2) {
      crypt.push(putRoom(c1, R.room[0], R.room[1]), putRoom(c2, [R.vault[0] - 2, R.vault[0]], [R.vault[1] - 2, R.vault[1]]));
      edges.push([crypt[0], crypt[1]]);
    }
  }
  const side = eTop ? wS : wN;   // l'aile de l'ouest du même côté que la crypte
  const lastOf = (wg: typeof wN) => wg.cells.filter((k) => k.room >= 0 && k !== wg.L).sort((a, b) => (b.x0 - a.x0) || (b.r - a.r))[0];
  if (crypt.length) edges.push([lastOf(side).room, crypt[0]]);
  // traverse : l'aile ouest et l'aile est du même côté se rejoignent (une grande boucle par le haut ou le bas)
  {
    const wW = eTop ? wN : wS, a = lastOf(wW), b = wE.cells.filter((k) => k.room >= 0 && k !== wE.L).sort((p, q) => (p.x0 - q.x0) || (q.r - p.r))[0];
    if (a && b) loops.push([a.room, b.room]);
  }
  // l'axe : camp → carrefour → ailes ; carrefour → antichambre → aile est ; antichambre → pont → nef
  edges.push([camp, hub], [hub, wN.V.room], [hub, wS.V.room], [hub, ante], [ante, wE.V.room], [ante, bridgeHall], [bridgeHall, heartHall]);
  const treeEdges = edges.length;
  edges.push(...loops);

  const corr = new Uint8Array(w * h);   // tuiles des couloirs : le terrain du lieu ne les bouche jamais
  const lane = new Uint8Array(w * h);   // voie de 2 tuiles au cœur de chaque couloir : ce que garde un goulet
  const carve = (tx: number, ty: number) => {
    if (tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1) tiles[ty * w + tx] = FLOOR;
  };
  for (const r of rooms)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) carve(x, y);
  const centers = rooms.map(roomCenter);

  // 1 = couloir, 2 = axe du couloir (le canal des égouts)
  const mark = (tx: number, ty: number, axis: boolean) => {
    if (tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1) corr[ty * w + tx] = Math.max(corr[ty * w + tx], axis ? 2 : 1);
  };
  const setLane = (tx: number, ty: number) => {
    if (tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1) lane[ty * w + tx] = 1;
  };
  /** Couloir entre deux salles : en L, le coude du côté où il ne traverse aucune autre salle. */
  const carveCorridor = (a: number, b: number) => {
    const A0 = centers[a], B0 = centers[b];
    const hits = (hf: boolean) => {
      let n = 0;
      const test = (x: number, y: number) => { const k = rooms.findIndex((r) => tileInRect(x, y, r, 1)); if (k >= 0 && k !== a && k !== b) n++; };
      if (hf) { for (let x = Math.min(A0.tx, B0.tx); x <= Math.max(A0.tx, B0.tx); x++) test(x, A0.ty); for (let y = Math.min(A0.ty, B0.ty); y <= Math.max(A0.ty, B0.ty); y++) test(B0.tx, y); }
      else { for (let y = Math.min(A0.ty, B0.ty); y <= Math.max(A0.ty, B0.ty); y++) test(A0.tx, y); for (let x = Math.min(A0.tx, B0.tx); x <= Math.max(A0.tx, B0.tx); x++) test(x, B0.ty); }
      return n;
    };
    const hA = hits(true), vA = hits(false);
    return carveLeg(A0, B0, hA === vA ? rnd() < 0.5 : hA < vA);
  };
  const carveLeg = (A: { tx: number; ty: number }, B: { tx: number; ty: number }, horizFirst = rnd() < 0.5) => {
    const hLine = (y: number, x0: number, x1: number) => {
      for (let x = Math.min(x0, x1) - 1; x <= Math.max(x0, x1) + 1; x++)
        for (let k = -1; k <= 1; k++) { carve(x, y + k); mark(x, y + k, k === 0 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1)); if (k >= 0) setLane(x, y + k); }
    };
    const vLine = (x: number, y0: number, y1: number) => {
      for (let y = Math.min(y0, y1) - 1; y <= Math.max(y0, y1) + 1; y++)
        for (let k = -1; k <= 1; k++) { carve(x + k, y); mark(x + k, y, k === 0 && y >= Math.min(y0, y1) && y <= Math.max(y0, y1)); if (k >= 0) setLane(x + k, y); }
    };
    if (horizFirst) { hLine(A.ty, A.tx, B.tx); vLine(B.tx, A.ty, B.ty); }
    else { vLine(A.tx, A.ty, B.ty); hLine(B.ty, A.tx, B.tx); }
    // axe du couloir (pour y resserrer un goulot plus tard)
    const axis: { tx: number; ty: number; horiz: boolean }[] = [];
    const run = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), horiz = y0 === y1;
      for (let i = 0; i <= n; i++) axis.push({ tx: x0 + Math.sign(x1 - x0) * i, ty: y0 + Math.sign(y1 - y0) * i, horiz });
    };
    if (horizFirst) { run(A.tx, A.ty, B.tx, A.ty); run(B.tx, A.ty, B.tx, B.ty); }
    else { run(A.tx, A.ty, A.tx, B.ty); run(A.tx, B.ty, B.tx, B.ty); }
    return axis;
  };
  const loopAxes: ReturnType<typeof carveLeg>[] = [];
  // l'axe central est droit : on suit la même ligne du camp jusqu'à la nef
  edges.forEach(([a, b], k) => {
    const axisEdge = [camp, hub, ante, bridgeHall, heartHall].includes(a) && [camp, hub, ante, bridgeHall, heartHall].includes(b);
    const ax = axisEdge ? carveLeg(centers[a], { tx: centers[b].tx, ty: centers[a].ty }, true).concat(carveLeg({ tx: centers[b].tx, ty: centers[a].ty }, centers[b], false)) : carveCorridor(a, b);
    if (k >= treeEdges) loopAxes.push(ax);
  });
  // alcôves : un court cul-de-sac droit, creusé seulement dans la roche pleine, qui cache un coffre
  const alcoves: { tx: number; ty: number }[] = [];
  const pool = wings.flatMap((wg) => wg.cells.map((k) => k.room)).filter((i) => i >= 0 && !isArena(i) && !wings.some((wg) => wg.key === i || wg.vest === i));
  for (let k = 0, tries = 0; k < Math.max(2, Math.round(R.alcoves * (w * h) / (MAP_W * MAP_H))) && tries < 40 && pool.length; tries++) {
    const r = rooms[pool[ri(0, pool.length - 1)]], c = roomCenter(r);
    const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][ri(0, 3)];
    const len = ri(6, 9);
    const sx = dx > 0 ? r.x + r.w : dx < 0 ? r.x - 1 : c.tx, sy = dy > 0 ? r.y + r.h : dy < 0 ? r.y - 1 : c.ty;
    const E = { tx: sx + dx * len, ty: sy + dy * len };
    if (E.tx < 4 || E.ty < 4 || E.tx > w - 5 || E.ty > h - 5) continue;
    let ok = true;
    for (let s = 0; s <= len + 2 && ok; s++) for (let o = -3; o <= 3 && ok; o++) {
      const x = sx + dx * s + (dy ? o : 0), y = sy + dy * s + (dx ? o : 0);
      if (tiles[y * w + x] !== WALL) ok = false;
    }
    if (!ok) continue;
    carveLeg(c, E, dx !== 0);
    for (let y = E.ty - 1; y <= E.ty + 1; y++) for (let x = E.tx - 1; x <= E.tx + 1; x++) carve(x, y);
    alcoves.push(E); k++;
  }

  // 3) Entrée = le camp ; cœur = la nef
  const entrance = camp, heartRoom = heartHall;
  {
    const hc = roomCenter(rooms[heartRoom]), hr0 = rooms[heartRoom];
    // colonnade : deux rangées de piliers de part et d'autre de l'allée qui mène au cœur
    const pil = hr0.w >= 19 && hr0.h >= 15 ? HEART_ROOM.pillars : hr0.w >= 13 && hr0.h >= 11 ? [[-4, -3], [4, -3], [-4, 3], [4, 3]] : [];
    for (const [dx, dy] of pil) if (tileInRect(hc.tx + dx, hc.ty + dy, hr0, -1)) tiles[(hc.ty + dy) * w + hc.tx + dx] = WALL;
  }

  // 4) Salles spéciales : un levier par aile, la fontaine à l'antichambre, trésor et autel dans la crypte
  const special: Dungeon["special"] = [];
  const leverRooms = wings.map((wg) => wg.lever);
  const keyRooms = wings.map((wg) => wg.key).filter((k) => !leverRooms.includes(k) && !wings.some((wg) => wg.vest === k));
  special.push({ kind: "fountain", room: ante });
  {
    const spare = wings.flatMap((wg) => wg.cells.map((k) => k.room)).filter((i) => i >= 0 && !isArena(i) && !keyRooms.includes(i) && !wings.some((wg) => wg.vest === i));
    const tr = crypt.length ? crypt[1] : spare.splice(ri(0, spare.length - 1), 1)[0];
    const al = crypt.length ? crypt[0] : spare.splice(ri(0, spare.length - 1), 1)[0];
    if (tr !== undefined) special.push({ kind: "treasure", room: tr });
    if (al !== undefined) special.push({ kind: "altar", room: al });
  }
  for (const i of leverRooms) special.push({ kind: "lever", room: i });
  const isSpecial = (i: number) => special.some((sp) => sp.room === i);

  // ── Rythme spatial : chaque forme de salle sert une mécanique (validé par la relecture level design) ──
  const entryC = () => [roomCenter(rooms[entrance])];
  /** Annule une retouche si elle coupe une salle du reste ; sinon rebouche les bouts de couloir isolés. */
  const commit = (before: Uint8Array, corrBefore: Uint8Array) => {
    const reach = bfs(new Grid(w, h, tiles), entryC());
    if (rooms.some((o) => !roomReached(o, reach, w))) { tiles.set(before); corr.set(corrBefore); return false; }
    for (let i = 0; i < tiles.length; i++) if (tiles[i] !== WALL && tiles[i] !== CHASM && reach[i] < 0) { tiles[i] = WALL; corr[i] = 0; }
    return true;
  };
  /**
   * Goulets : sur D tuiles devant chaque entrée de la salle, le couloir se réduit à sa voie de 2 tuiles,
   * et le seuil même de la salle ne dépasse jamais 2 tuiles (les coudes de couloir élargissent la voie).
   */
  const narrow = (r: Rect, D: number) => {
    for (let y = r.y - D; y < r.y + r.h + D; y++) for (let x = r.x - D; x < r.x + r.w + D; x++) {
      if (x <= 0 || y <= 0 || x >= w - 1 || y >= h - 1 || tileInRect(x, y, r)) continue;
      if (rooms.some((o) => tileInRect(x, y, o))) continue;
      const i = y * w + x;
      if (tiles[i] === WALL) continue;
      if (lane[i]) corr[i] = 1;       // goulet toujours sec (pas de canal des égouts)
      else { tiles[i] = WALL; corr[i] = 0; }
    }
    const sides: [number, number][][] = [[], [], [], []];
    for (let x = r.x; x < r.x + r.w; x++) { sides[0].push([x, r.y - 1]); sides[1].push([x, r.y + r.h]); }
    for (let y = r.y; y < r.y + r.h; y++) { sides[2].push([r.x - 1, y]); sides[3].push([r.x + r.w, y]); }
    for (const side of sides) {
      for (let k = 0; k < side.length;) {
        if (tiles[side[k][1] * w + side[k][0]] === WALL) { k++; continue; }
        let e = k; while (e < side.length && tiles[side[e][1] * w + side[e][0]] !== WALL) e++;
        const keep = k + ((e - k - 2) >> 1);
        if (e - k > 2) for (let j = k; j < e; j++) if (j !== keep && j !== keep + 1) { const i = side[j][1] * w + side[j][0]; tiles[i] = WALL; corr[i] = 0; }
        k = e;
      }
    }
  };

  /** Seuils d'une salle : suites de tuiles praticables juste hors de son bord, côté par côté. */
  const entranceRuns = (r: Rect) => {
    const out: number[][] = [];
    const sides: [number, number][][] = [[], [], [], []];
    for (let x = r.x; x < r.x + r.w; x++) { sides[0].push([x, r.y - 1]); sides[1].push([x, r.y + r.h]); }
    for (let y = r.y; y < r.y + r.h; y++) { sides[2].push([r.x - 1, y]); sides[3].push([r.x + r.w, y]); }
    for (const side of sides) for (let k = 0; k < side.length;) {
      const t = tiles[side[k][1] * w + side[k][0]];
      if (t === WALL || t === CHASM) { k++; continue; }
      let e = k; while (e < side.length && tiles[side[e][1] * w + side[e][0]] !== WALL && tiles[side[e][1] * w + side[e][0]] !== CHASM) e++;
      out.push(side.slice(k, e).map(([x, y]) => y * w + x));
      k = e;
    }
    return out;
  };
  // Arènes des leviers : des piliers autour du levier (couvert contre les tirs), et des goulets
  // de 2 tuiles sur les derniers mètres de chaque couloir qui y mène. On reconnaît de loin
  // la salle d'un levier, et on y entre en file sous les coups des défenseurs.
  for (const li of leverRooms) {
    if (!isArena(li)) continue;
    const r = rooms[li], c = roomCenter(r);
    const before = tiles.slice(), corrBefore = corr.slice();
    for (const [dx, dy] of ARENA.pillars) {
      const x = c.tx + dx, y = c.ty + dy;
      if (tileInRect(x, y, r, -1) && !corr[y * w + x]) tiles[y * w + x] = WALL;
    }
    narrow(r, ARENA.neck);
    commit(before, corrBefore);   // jamais au prix d'une salle coupée du reste : sinon l'arène reste telle quelle
    // Une seule entrée (09/12) : la porte du levier. Les autres seuils (couloirs qui traversaient l'arène) sont murés,
    // sauf si cela coupait une salle du reste.
    const runs = entranceRuns(r);
    if (runs.length > 1) {
      const from = bfs(new Grid(w, h, tiles), entryC());
      const dOf = (run: number[]) => Math.min(...run.map((i) => from[i] < 0 ? 1e9 : from[i]));
      runs.sort((a, b) => dOf(a) - dOf(b));
      for (const run of runs.slice(1)) {
        const b2 = tiles.slice(), c2 = corr.slice();
        for (const i of run) { tiles[i] = WALL; corr[i] = 0; }
        commit(b2, c2);
      }
    }
  }

  // Chemins des objectifs : la descente du champ de distances depuis chaque levier (et le cœur)
  const shaped = new Map<number, "bridge" | "cloister" | "colonnade" | "door">();
  const plainRoom = (i: number) => i !== entrance && i !== heartRoom && i !== bridgeHall && i !== hub && !isSpecial(i) && !isArena(i) && !keyRooms.includes(i) && !shaped.has(i);
  const roomAt = (tx: number, ty: number) => rooms.findIndex((r) => tileInRect(tx, ty, r));
  const tracePath = (from: { tx: number; ty: number }, field: Int32Array) => {
    const path: { tx: number; ty: number }[] = [];
    let { tx, ty } = from;
    if (field[ty * w + tx] < 0) return path;
    for (let guard = 0; guard < w * h && field[ty * w + tx] > 0; guard++) {
      path.push({ tx, ty });
      let bx = tx, by = ty, bv = field[ty * w + tx];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const v = field[(ty + dy) * w + tx + dx];
        if (v >= 0 && v < bv) { bv = v; bx = tx + dx; by = ty + dy; }
      }
      tx = bx; ty = by;
    }
    path.push({ tx, ty });
    return path.reverse();   // de l'entrée vers l'objectif
  };
  const fromEntrance = bfs(new Grid(w, h, tiles), entryC());
  const paths = [...leverRooms, heartRoom].map((i) => tracePath(roomCenter(rooms[i]), fromEntrance));
  const leverPaths = paths.slice(0, leverRooms.length);
  /** Salles traversées par un chemin, avec leur position (0 = entrée, 1 = objectif) et les points d'entrée et de sortie. */
  const crossings = (path: { tx: number; ty: number }[]) => {
    const out = new Map<number, { f: number; a: { tx: number; ty: number }; b: { tx: number; ty: number } }>();
    path.forEach((p, k) => {
      const i = roomAt(p.tx, p.ty);
      if (i < 0) return;
      const o = out.get(i);
      if (!o) out.set(i, { f: k / Math.max(1, path.length - 1), a: p, b: p });
      else o.b = p;
    });
    return out;
  };
  const onLeverPath = new Set<number>();
  for (const p of leverPaths) for (const i of crossings(p).keys()) onLeverPath.add(i);

  // Le camp n'a qu'une sortie, un sas de 2 tuiles : on le tient à deux, on n'y est jamais pris à revers.
  // L'allée se resserre aussi devant la salle du pont et devant la nef : on y entre en file, sous le feu.
  for (const i of [camp, bridgeHall, heartRoom]) {
    const before = tiles.slice(), corrBefore = corr.slice();
    narrow(rooms[i], 3);
    commit(before, corrBefore);
  }
  // Allée du cœur : la salle du pont est coupée par un gouffre ; on ne passe que par deux ponts étroits, en haut et en bas.
  // Le passage le plus direct est le plus exposé : la Bourrasque du Maître peut y précipiter les héros.
  {
    const r = rooms[bridgeHall], bw = r.w >= 11 ? 3 : 2, x0 = r.x + ((r.w - bw) >> 1);
    const before = tiles.slice(), corrBefore = corr.slice();
    for (let x = x0; x < x0 + bw; x++) for (let y = r.y; y < r.y + r.h; y++) {
      if (y === r.y + 1 || y === r.y + 2 || y === r.y + r.h - 3 || y === r.y + r.h - 2) continue;
      tiles[y * w + x] = CHASM; corr[y * w + x] = 0;
    }
    if (commit(before, corrBefore)) shaped.set(bridgeHall, "bridge");
  }
  // Salles du pont : un gouffre coupe la salle, franchi par des ponts de 2 tuiles.
  // Duel à distance par-dessus le vide, mêlée forcée sur le pont, et la Bourrasque peut y faire tomber les héros.
  const B = LAYOUT.bridge;
  const tryBridge = (i: number, a: { tx: number; ty: number }, b: { tx: number; ty: number }, path: { tx: number; ty: number }[]) => {
    const r = rooms[i];
    // ponts étalés sur la carte : pas deux salles du pont à moins de spread tuiles
    const ci = roomCenter(r);
    if ([...shaped].some(([j, k]) => k === "bridge" && Math.hypot(roomCenter(rooms[j]).tx - ci.tx, roomCenter(rooms[j]).ty - ci.ty) < B.spread)) return false;
    // gouffre en travers du trajet : d'abord dans le sens où le trajet avance le plus
    const first = Math.abs(b.tx - a.tx) >= Math.abs(b.ty - a.ty);
    for (const vertical of [first, !first]) if (tryBand(i, r, vertical, a, b, path)) return true;
    return false;
  };
  const tryBand = (i: number, r: Rect, vertical: boolean, a: { tx: number; ty: number }, b: { tx: number; ty: number }, path: { tx: number; ty: number }[]) => {
    const along = vertical ? r.w : r.h, across = vertical ? r.h : r.w;
    if (along < B.minLong) return false;
    const bw = along >= B.minLong + 1 ? B.width[1] : B.width[0];
    const lo = Math.max(vertical ? r.x : r.y, Math.min(vertical ? a.tx : a.ty, vertical ? b.tx : b.ty)) + 0;
    const hi = Math.min(vertical ? r.x + r.w : r.y + r.h, Math.max(vertical ? a.tx : a.ty, vertical ? b.tx : b.ty) + 1);
    const o0 = vertical ? r.x : r.y;
    for (let off = Math.max(o0 + B.minHalf, lo + 1); off + bw <= Math.min(o0 + along - B.minHalf, hi - 1); off++) {
      // un couloir qui débouche dans le prolongement du gouffre devient un balcon au-dessus du vide (il mène ailleurs)
      const before = tiles.slice(), corrBefore = corr.slice();
      const c0 = vertical ? r.y : r.x;
      const two = across >= B.twoBridges;
      const spans = two ? [c0 + 1, c0 + across - 3] : [c0 + (across >> 1) - 1];
      for (let k = off; k < off + bw; k++) for (let j = c0; j < c0 + across; j++) {
        if (spans.some((sp) => j === sp || j === sp + 1)) continue;
        const [x, y] = vertical ? [k, j] : [j, k];
        tiles[y * w + x] = CHASM; corr[y * w + x] = 0;
      }
      if (!commit(before, corrBefore)) continue;
      // un seul pont : il faut un détour au plus 40 % plus long que le chemin par le pont
      if (!two) {
        const end = path[path.length - 1];
        const via = bfs(new Grid(w, h, tiles), entryC())[end.ty * w + end.tx];
        const shut = tiles.slice();
        for (const sp of spans) for (let k = off - 1; k <= off + bw; k++) for (const j of [sp, sp + 1]) {
          const [x, y] = vertical ? [k, j] : [j, k];
          if (tileInRect(x, y, r)) shut[y * w + x] = WALL;
        }
        const alt = bfs(new Grid(w, h, shut), entryC())[end.ty * w + end.tx];
        if (alt < 0 || alt > via * B.detour) { tiles.set(before); corr.set(corrBefore); continue; }
      }
      shaped.set(i, "bridge");
      return true;
    }
    return false;
  };
  {
    let n = 0;
    const want = ri(B.count[0], B.count[1]);
    // d'abord sur la route d'un levier, entre 35 et 75 % du trajet ; puis n'importe où sur une route d'objectif
    for (const [win, pool] of [[B.window, leverPaths], [B.windowWide, paths], [[0.05, 0.97], paths]] as const) {
      for (const p of pool) {
        if (n >= want) break;
        const cr = [...crossings(p).entries()].filter(([i, c]) => plainRoom(i) && c.f >= win[0] && c.f <= win[1]);
        for (const [i, c] of cr) if (n < want && tryBridge(i, c.a, c.b, p)) { n++; break; }
      }
    }
  }

  // Cloîtres : un îlot de roche au milieu, qu'on contourne (une boucle pour se dégager), jamais sur la route d'un levier
  {
    let n = 0;
    const want = ri(LAYOUT.cloister.count[0], LAYOUT.cloister.count[1]);
    rooms.forEach((r, i) => {
      if (n >= want || !plainRoom(i) || onLeverPath.has(i) || r.w < LAYOUT.cloister.min[0] || r.h < LAYOUT.cloister.min[1]) return;
      const before = tiles.slice(), corrBefore = corr.slice(), R = LAYOUT.cloister.ring;
      for (let y = r.y + R; y < r.y + r.h - R; y++) for (let x = r.x + R; x < r.x + r.w - R; x++) { tiles[y * w + x] = WALL; corr[y * w + x] = 0; }
      if (commit(before, corrBefore)) { shaped.set(i, "cloister"); n++; }
    });
  }

  // Colonnades : deux rangées de piliers espacés de 2 tuiles (un Ogre passe entre eux), du couvert contre les tirs
  {
    const C = LAYOUT.colonnade;
    const cand = rooms.map((_, i) => i).filter((i) => plainRoom(i) && rooms[i].w >= C.min[0] && rooms[i].h >= C.min[1]);
    let n = Math.floor(rooms.length * C.share);
    for (const i of cand) {
      if (n <= 0) break;
      if (rnd() > 0.5) continue;
      const r = rooms[i], before = tiles.slice(), corrBefore = corr.slice();
      for (const y of [r.y + 2, r.y + r.h - 3]) for (let x = r.x + 2; x <= r.x + r.w - 3; x += 3) { tiles[y * w + x] = WALL; corr[y * w + x] = 0; }
      if (commit(before, corrBefore)) { shaped.set(i, "colonnade"); n--; }
    }
  }

  // Salles à seuils : chaque entrée devient une porte de 2 tuiles (on tient la porte, on y est pris en tenaille)
  rooms.forEach((r, i) => {
    if (!plainRoom(i) || rnd() > LAYOUT.doorShare) return;
    const before = tiles.slice(), corrBefore = corr.slice();
    narrow(r, LAYOUT.doorDepth);
    if (commit(before, corrBefore)) shaped.set(i, "door");
  });

  // Goulots sur les boucles : 3 à 5 tuiles de couloir ramenées à 2 de large, loin des arènes.
  // Jamais sur l'arbre des couloirs : on peut toujours passer ailleurs.
  for (const axis of loopAxes) {
    const L = ri(LAYOUT.loopNeck[0], LAYOUT.loopNeck[1]);
    const free = (p: { tx: number; ty: number }) => roomAt(p.tx, p.ty) < 0
      && !arenas.some((ai) => tileInRect(p.tx, p.ty, rooms[ai], LAYOUT.neckArenaGap));
    let start = -1;
    for (let d = 0; d < axis.length && start < 0; d++) for (const k of [(axis.length >> 1) + d, (axis.length >> 1) - d]) {
      if (k < 0 || k + L > axis.length) continue;
      const seg = axis.slice(k, k + L);
      if (seg.every((p) => p.horiz === seg[0].horiz && free(p))) { start = k; break; }
    }
    if (start < 0) continue;
    const before = tiles.slice(), corrBefore = corr.slice();
    for (const p of axis.slice(start, start + L)) {
      const [x, y] = p.horiz ? [p.tx, p.ty - 1] : [p.tx - 1, p.ty];
      const i = y * w + x;
      if (!lane[i] && roomAt(x, y) < 0) { tiles[i] = WALL; corr[i] = 0; }
      corr[p.ty * w + p.tx] = 1; corr[(p.horiz ? p.ty + 1 : p.ty) * w + (p.horiz ? p.tx : p.tx + 1)] = 1;   // au sec
    }
    commit(before, corrBefore);
  }

  // Salles en L ou en croix : une aile (ou deux, face à face) accolée à une salle ordinaire
  rooms.forEach((r, i) => {
    if (!plainRoom(i) || rnd() > LAYOUT.wingShare) return;
    const sidesW = rnd() < 0.35 ? [0, 1] : [ri(0, 3)];   // croix : deux ailes opposées
    const pair = sidesW.length === 2 && rnd() < 0.5 ? [2, 3] : sidesW;
    for (const side of pair) {
      const len = ri(4, 6), dep = ri(3, 5);
      const horiz = side < 2;   // 0 = haut, 1 = bas, 2 = gauche, 3 = droite
      if ((horiz ? r.w : r.h) < len + 2) continue;
      const o = ri(horiz ? r.x + 1 : r.y + 1, (horiz ? r.x + r.w : r.y + r.h) - len - 1);
      const a: Rect = side === 0 ? { x: o, y: r.y - dep, w: len, h: dep } : side === 1 ? { x: o, y: r.y + r.h, w: len, h: dep }
        : side === 2 ? { x: r.x - dep, y: o, w: dep, h: len } : { x: r.x + r.w, y: o, w: dep, h: len };
      if (a.x < 2 || a.y < 2 || a.x + a.w > w - 2 || a.y + a.h > h - 2) continue;
      let ok = true;
      for (let y = a.y - 1; y <= a.y + a.h && ok; y++) for (let x = a.x - 1; x <= a.x + a.w; x++) {
        if (tileInRect(x, y, r)) continue;
        if (tiles[y * w + x] !== WALL) { ok = false; break; }
      }
      if (!ok) continue;
      // l'aile et sa jonction ne s'érodent pas (Cavernes) : elle reste reliée à sa salle
      for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) { tiles[y * w + x] = FLOOR; corr[y * w + x] = Math.max(corr[y * w + x], 1); }
      for (let k = 0; k < len; k++) {
        const [x, y] = side === 0 ? [o + k, r.y] : side === 1 ? [o + k, r.y + r.h - 1] : side === 2 ? [r.x, o + k] : [r.x + r.w - 1, o + k];
        corr[y * w + x] = Math.max(corr[y * w + x], 1);
      }
    }
  });
  const isShaped = (i: number) => shaped.has(i);

  // Grilles : en travers de l'allée, à la sortie est de l'antichambre. Derrière : la salle du pont puis la nef.
  // Tant que les trois leviers ne sont pas actionnés, l'allée et la nef restent fermées (on les voit à travers les barreaux).
  const sanctum = [heartRoom, bridgeHall];
  const ring: number[] = [];
  {
    const r = rooms[ante], x = r.x + r.w;
    for (let y = r.y; y < r.y + r.h; y++) if (tiles[y * w + x] !== WALL) ring.push(y * w + x);
  }
  // les grilles ne doivent isoler que l'allée et la nef
  if (!force) {
    const closed = tiles.slice();
    for (const i of ring) closed[i] = WALL;
    const reach = bfs(new Grid(w, h, closed), [roomCenter(rooms[entrance])]);
    if (rooms.some((r, i) => !sanctum.includes(i) && !roomReached(r, reach, w))) return null;
    if (sanctum.some((i) => roomReached(rooms[i], reach, w))) return null;
  }

  const planTiles = tiles.slice();
  // 5) Terrain du lieu (tirages à part : le plan reste le même d'un lieu à l'autre)
  applyBiome(biome, mulberry32(seed ^ 0x5bd1e995), { w, h, tiles, rooms, corr, plain: (i) => i !== entrance && i !== heartRoom && !isSpecial(i) && !isShaped(i), loose: (i) => i !== entrance && i !== heartRoom && !isSpecial(i) });
  // filet de sécurité : si le terrain du lieu (érosion, lave) a coupé un passage, on rend au plan
  // les tuiles bouchées qui touchent la partie isolée, jusqu'à ce que tout soit relié sans toucher la lave
  for (let pass = 0; pass < 8; pass++) {
    const safe = bfs(new Grid(w, h, tiles.map((t) => (t === LAVA ? WALL : t))), entryC());
    const lost: number[] = [];
    for (let i = 0; i < tiles.length; i++) if (tiles[i] !== WALL && tiles[i] !== CHASM && tiles[i] !== LAVA && safe[i] < 0) lost.push(i);
    if (!lost.length) break;
    for (const i of lost) {
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = (y + dy) * w + x + dx;
        if ((tiles[k] === WALL || tiles[k] === LAVA) && planTiles[k] !== WALL && planTiles[k] !== CHASM) tiles[k] = FLOOR;
      }
    }
  }

  // 6) Coffres dans environ la moitié des autres salles, un dans la salle au trésor
  const chests: { tx: number; ty: number }[] = [];
  rooms.forEach((r, i) => {
    if (i === entrance || i === heartRoom || isSpecial(i) || rnd() < 0.45) return;
    // jamais dans un gouffre, un îlot ou un pilier du plan (les murs du lieu, eux, sont dégagés ensuite)
    let c = { tx: ri(r.x + 1, r.x + r.w - 2), ty: ri(r.y + 1, r.y + r.h - 2) };
    for (let k = 0; k < 30 && (planTiles[c.ty * w + c.tx] === WALL || nearChasm(new Grid(w, h, planTiles), c.tx, c.ty)); k++)
      c = { tx: ri(r.x + 1, r.x + r.w - 2), ty: ri(r.y + 1, r.y + r.h - 2) };
    if (planTiles[c.ty * w + c.tx] !== WALL && !nearChasm(new Grid(w, h, planTiles), c.tx, c.ty)) chests.push(c);
  });
  // un seul coffre par endroit (09/12, Pierre en voyait 3 dans une pièce) : une alcôve près d'un coffre reste vide
  const lone = (tx: number, ty: number) => chests.every((c) => Math.abs(c.tx - tx) + Math.abs(c.ty - ty) > 7);
  for (const a of alcoves) if (planTiles[a.ty * w + a.tx] === FLOOR && !nearChasm(new Grid(w, h, planTiles), a.tx, a.ty) && !tileInRect(a.tx, a.ty, rooms[heartRoom], 2) && lone(a.tx, a.ty)) chests.push({ tx: a.tx, ty: a.ty });
  // un coffre repose toujours sur du sol sec
  const dry = () => { for (const c of chests) tiles[c.ty * w + c.tx] = FLOOR; };
  const tr = special.find((sp) => sp.kind === "treasure");
  if (tr) {
    const r = rooms[tr.room], c = roomCenter(r);
    // un seul coffre doré, au fond de la salle (il donne du rare ou du légendaire)
    chests.push({ tx: c.tx, ty: r.y + 1 });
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
  const gates = ring.map((i) => ({ i, t: tiles[i] === WALL ? FLOOR : tiles[i] }));
  for (const g of gates) tiles[g.i] = GATE;

  // ── Vision C12 / C3-B : raccourcis ouverts par les leviers, niches secrètes, écluses ──
  const open = new Grid(w, h, tiles.map((t) => (t === GATE ? FLOOR : t)));
  const walk = (i: number) => tiles[i] === FLOOR || tiles[i] === WATER;
  const fromE = bfs(open, entryC());
  const fromH = bfs(open, [roomCenter(rooms[heartRoom])]);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // Raccourci : depuis le bord de la salle du levier, un mur de 1 à 3 tuiles qui débouche bien plus près de l'entrée
  const shortcuts: Dungeon["shortcuts"] = [];
  for (const li of leverRooms) {
    const r = rooms[li];
    let best: { tiles: number[]; gain: number } | null = null;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i0 = y * w + x;
      if (!walk(i0) || fromE[i0] < 0) continue;
      for (const [dx, dy] of DIRS) {
        const run: number[] = [];
        let tx = x + dx, ty = y + dy;
        while (tx > 1 && ty > 1 && tx < w - 2 && ty < h - 2 && tiles[ty * w + tx] === WALL && run.length <= SHAPE.shortcutWall) { run.push(ty * w + tx); tx += dx; ty += dy; }
        if (!run.length || run.length > SHAPE.shortcutWall) continue;
        const j = ty * w + tx;
        if (!walk(j) || fromE[j] < 0 || tileInRect(tx, ty, r) || tileInRect(tx, ty, rooms[heartRoom], 1)) continue;
        // les deux tuiles de part et d'autre du passage restent des murs (pas d'ouverture béante sur un gouffre)
        // gain : vers l'entrée (retour) ou vers le cœur (suite de la tournée), le meilleur des deux
        const gain = Math.max(fromE[i0] - fromE[j], fromH[j] >= 0 ? fromH[i0] - fromH[j] : -999) - run.length;
        if (gain >= SHAPE.shortcutGain && (!best || gain > best.gain)) best = { tiles: run, gain };
      }
    }
    if (best) shortcuts.push({ room: li, tiles: best.tiles });
  }
  // Niches secrètes : creusées dans la roche pleine à côté d'une salle ordinaire, derrière un mur qui sonne creux
  const secrets: Dungeon["secrets"] = [];
  const solid = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1 || tiles[y * w + x] !== WALL) return false;
    return true;
  };
  const candRooms = rooms.map((_, i) => i).filter((i) => i !== entrance && i !== heartRoom && !isSpecial(i));
  for (let k = 0, tries = 0; k < SHAPE.secrets && tries < 80 && candRooms.length; tries++) {
    const i = candRooms[ri(0, candRooms.length - 1)], r = rooms[i];
    const [dx, dy] = DIRS[ri(0, 3)];
    // porte au milieu du côté choisi, niche 3×3 à 2 tuiles derrière
    const c = roomCenter(r);
    const ex = dx > 0 ? r.x + r.w : dx < 0 ? r.x - 1 : c.tx, ey = dy > 0 ? r.y + r.h : dy < 0 ? r.y - 1 : c.ty;
    const nx = ex + dx * 2, ny = ey + dy * 2;
    if (!walk((ey - dy) * w + (ex - dx))) continue;
    // roche pleine de la porte jusqu'au fond de la niche (+1), et 2 tuiles de part et d'autre
    const fx = nx + dx * 2, fy = ny + dy * 2;
    if (!solid(Math.min(ex, fx) - (dx ? 0 : 2), Math.min(ey, fy) - (dy ? 0 : 2), Math.max(ex, fx) + (dx ? 0 : 2), Math.max(ey, fy) + (dy ? 0 : 2))) continue;
    if (secrets.some((sc) => Math.hypot(sc.tx - nx, sc.ty - ny) < 12)) continue;
    const door = [ey * w + ex];
    for (let y = ny - 1; y <= ny + 1; y++) for (let x = nx - 1; x <= nx + 1; x++) tiles[y * w + x] = FLOOR;
    tiles[(ey + dy) * w + ex + dx] = FLOOR;
    secrets.push({ door, tx: nx, ty: ny }); k++;
  }
  // Écluses (Égouts) : trois tronçons de couloir sur le chemin des leviers, que le Maître peut inonder
  const sluices: Dungeon["sluices"] = [];
  if (biome === "sewers") {
    const pts = leverPaths.flatMap((p) => p.slice(Math.floor(p.length * 0.25), Math.floor(p.length * 0.85)))
      .filter((p) => corr[p.ty * w + p.tx] && roomAt(p.tx, p.ty) < 0 && tiles[p.ty * w + p.tx] !== GATE);
    for (let tries = 0; tries < 60 && sluices.length < SHAPE.sluices && pts.length; tries++) {
      const p = pts[ri(0, pts.length - 1)];
      if (sluices.some((sl) => Math.hypot(sl.tx - p.tx, sl.ty - p.ty) < 20)) continue;
      const sel: number[] = [];
      for (let y = p.ty - SHAPE.sluiceR; y <= p.ty + SHAPE.sluiceR; y++) for (let x = p.tx - SHAPE.sluiceR; x <= p.tx + SHAPE.sluiceR; x++) {
        const i = y * w + x;
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && corr[i] && roomAt(x, y) < 0 && tiles[i] === FLOOR) sel.push(i);
      }
      if (sel.length >= 8) sluices.push({ tx: p.tx, ty: p.ty, tiles: sel });
    }
  }
  // Seuils à herse (C13) : chaque passage étroit (≤ 4 tuiles) qui débouche d'une salle, mur à chaque bout.
  // Le Maître ne pose ses herses que là : des points de contrôle lisibles, pensés par le donjon.
  const chokes: Dungeon["chokes"] = [];
  const wallAt = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || tiles[y * w + x] === WALL;
  rooms.forEach((r) => {
    const sides: [number, number][][] = [[], [], [], []];
    for (let x = r.x - 1; x <= r.x + r.w; x++) { sides[0].push([x, r.y - 1]); sides[1].push([x, r.y + r.h]); }
    for (let y = r.y - 1; y <= r.y + r.h; y++) { sides[2].push([r.x - 1, y]); sides[3].push([r.x + r.w, y]); }
    for (const side of sides) for (let k = 0; k < side.length;) {
      if (wallAt(side[k][0], side[k][1])) { k++; continue; }
      let e = k; while (e < side.length && !wallAt(side[e][0], side[e][1])) e++;
      const run = side.slice(k, e).map(([x, y]) => y * w + x);
      if (k > 0 && e < side.length && run.length <= 4 && run.every((i) => tiles[i] === FLOOR || tiles[i] === WATER)
        && !run.some((i) => rooms.some((o) => tileInRect(i % w, Math.floor(i / w), o)))
        && !chokes.some((c) => c.tiles.some((i) => run.includes(i)))) {
        const xs = run.map((i) => i % w), ys = run.map((i) => Math.floor(i / w));
        chokes.push({ tiles: run, tx: (Math.min(...xs) + Math.max(...xs)) / 2, ty: (Math.min(...ys) + Math.max(...ys)) / 2 });
      }
      k = e;
    }
  });
  return { w, h, tiles, rooms, entrance, heartRoom, chests, special, gates, shapes: [...shaped].map(([room, kind]) => ({ room, kind })), biome, shortcuts, secrets, sluices, chokes, keyRooms,
    route: { hub, ante, bridge: bridgeHall, wings: wings.map((wg) => ({ vest: wg.vest, lever: wg.lever, key: wg.key })) } };
}

interface BiomeCtx { w: number; h: number; tiles: Uint8Array; rooms: Rect[]; corr: Uint8Array; plain: (room: number) => boolean; loose?: (room: number) => boolean }

/**
 * Terrain propre au lieu. Les couloirs ne sont jamais bouchés ni couverts de
 * lave : toutes les salles restent reliées par un chemin sans danger.
 */
function applyBiome(biome: Biome, rnd: () => number, ctx: BiomeCtx) {
  const { w, h, tiles, rooms, corr, plain } = ctx;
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
        // jamais sur un seuil : une tuile du bord qui donne sur un passage reste ouverte
        if ([[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([ax, ay]) => !tileInRect(ax, ay, r) && tiles[at(ax, ay)] !== WALL)) continue;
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
    // petites cartes (1 héros) : peu de salles ordinaires ; la Fournaise garde quand même ses bassins
    let lava = 0;
    for (const t of tiles) if (t === LAVA) lava++;
    if (lava < 24 && ctx.loose) rooms.forEach((r, i) => {
      if (plain(i) || !ctx.loose!(i) || r.w < 5 || r.h < 5) return;
      blob(ri(r.x + 1, r.x + r.w - 2), ri(r.y + 1, r.y + r.h - 2), ri(4, 7), LAVA, (x, y) => tileInRect(x, y, r, -1) && !corr[at(x, y)]);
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
