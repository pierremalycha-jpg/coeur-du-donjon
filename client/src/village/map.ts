// ─────────────────────────────────────────────────────────────
//  Carte du village (surface) et de l'antre du Maître (dessous).
//
//  Le sol est décrit par SOMMETS (grille W+1 × H+1) : chaque tuile
//  affichée prend la tuile « Wang » qui correspond à ses 4 coins
//  (jeux PixelLab : chemin/herbe, eau/herbe ; dalles/murs de la crypte).
//  Les objets sont posés par leur pied (en tuiles) ; leur emprise au
//  sol bloque le passage. Les PNJ et les points d'intérêt sont aussi
//  ici : le dialogue de chacun est dans talk.ts.
// ─────────────────────────────────────────────────────────────
import { VILLAGE } from "../../../shared/village";

export const T = VILLAGE.tile;
/** Terrain d'un sommet. Surface : G herbe, P chemin, W eau. Antre : F dalle, X mur. */
export type Ter = "G" | "P" | "W" | "F" | "X";

export interface Obj {
  key: string;
  /** Pied de l'objet, en tuiles (centre bas de l'image). */
  x: number; y: number;
  /** Emprise bloquante au sol (px), centrée sur le pied ; 0 = on passe à travers. */
  bw: number; bh: number;
  /** Lumière de nuit : décalage du pied (px), couleur, rayon (px). */
  light?: { dx: number; dy: number; color: number; r: number };
  /** Ne s'affiche que si la condition (déblocage, rang…) est remplie. */
  when?: string;
  /** Teinte (bannières de classe, statues). */
  tint?: number;
  flip?: boolean;
  scale?: number;
}

export type NpcId = "innkeeper" | "sergeant" | "armsmaster" | "crier" | "curator" | "scholar" | "grinche" | "oldman";
export interface Npc { id: NpcId; x: number; y: number; dir: number; layer: 0 | 1; name: string; role: string; wander?: [number, number, number, number] }

/** Point d'intérêt sans personnage : on s'en approche et on appuie sur E. */
export type SpotId = "well" | "rope" | "throne" | "tree" | "sign" | "dummy" | "statues" | "heart" | "pond";
export interface Spot { id: SpotId; x: number; y: number; layer: 0 | 1; label: string; r?: number }

export interface Layer {
  w: number; h: number;
  ter: Ter[][];          // [y][x] sommets
  objs: Obj[];
  spawn: { x: number; y: number };
}

function grid(w: number, h: number, t: Ter): Ter[][] {
  return Array.from({ length: h + 1 }, () => Array.from({ length: w + 1 }, () => t));
}
/** Trait épais de chemin entre deux points (en sommets). */
function line(g: Ter[][], t: Ter, x0: number, y0: number, x1: number, y1: number, r = 1) {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
    disc(g, t, x, y, r);
  }
}
function disc(g: Ter[][], t: Ter, cx: number, cy: number, rx: number, ry = rx) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    if (y < 0 || x < 0 || y >= g.length || x >= g[0].length) continue;
    if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1.0001) g[y][x] = t;
  }
}
function rect(g: Ter[][], t: Ter, x0: number, y0: number, x1: number, y1: number) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (g[y]?.[x]) g[y][x] = t;
}

// ── Surface : le village ─────────────────────────────────────
function surface(): Layer {
  const { w, h } = VILLAGE.layers[0];
  const g = grid(w, h, "G");
  // place du puits, puis les routes vers chaque maison
  disc(g, "P", 23, 17.5, 4.2, 3.4);
  line(g, "P", 23, 17, 23, 11);        // taverne
  line(g, "P", 23, 18, 23, 34);        // la route du sud (vers « le donjon », croient-ils)
  line(g, "P", 20, 17, 11, 16);        // tente de recrutement
  line(g, "P", 11, 16, 11, 10);        // tour de l'érudit
  line(g, "P", 26, 16, 35, 14.6);      // musée
  line(g, "P", 21, 20, 14, 24.5);      // cour d'armes
  line(g, "P", 25, 20, 30, 23);        // panneau des contrats
  line(g, "P", 27, 15, 31, 10);        // chaumière
  disc(g, "W", 38.5, 28, 5.2, 3.3);    // l'étang
  disc(g, "W", 35, 29.5, 2.5, 1.6);

  const objs: Obj[] = [
    { key: "tavern", x: 23, y: 11, bw: 196, bh: 70, light: { dx: 0, dy: -60, color: 0xffb860, r: 150 } },
    { key: "tower", x: 9.6, y: 9.4, bw: 100, bh: 56, light: { dx: 0, dy: -90, color: 0x9ac8ff, r: 110 } },
    { key: "tent", x: 7.6, y: 17.2, bw: 120, bh: 56 },
    { key: "museum", x: 37.6, y: 15, bw: 160, bh: 64, light: { dx: 0, dy: -40, color: 0xd09cff, r: 110 } },
    { key: "forge", x: 9.4, y: 24.4, bw: 140, bh: 60, light: { dx: 10, dy: -30, color: 0xff7a30, r: 130 } },
    { key: "cottage", x: 31.2, y: 9.6, bw: 120, bh: 56, light: { dx: 0, dy: -40, color: 0xffb860, r: 100 } },
    { key: "cottage", x: 41, y: 21, bw: 120, bh: 56, flip: true, light: { dx: 0, dy: -40, color: 0xffb860, r: 100 } },
    { key: "well", x: 23, y: 17.6, bw: 56, bh: 26 },
    { key: "board", x: 31.6, y: 23, bw: 64, bh: 16 },
    { key: "campfire", x: 19, y: 21.2, bw: 60, bh: 22, light: { dx: -10, dy: -14, color: 0xff8a3a, r: 140 } },
    { key: "sign", x: 24.8, y: 28.4, bw: 16, bh: 10 },
    { key: "barrels", x: 27.6, y: 11.2, bw: 52, bh: 26 },
    { key: "barrels", x: 13, y: 21.4, bw: 52, bh: 26, flip: true },
    { key: "dummy", x: 16.4, y: 26.6, bw: 18, bh: 10 },
    { key: "dummy", x: 18.2, y: 25, bw: 18, bh: 10 },
    // bannières des maîtrises de classe (apparaissent au niveau 5, dorées au 20)
    { key: "banner-warrior", x: 13.2, y: 28.6, bw: 8, bh: 8, when: "mastery:warrior" },
    { key: "banner-ranger", x: 14.6, y: 28.6, bw: 8, bh: 8, when: "mastery:ranger" },
    { key: "banner-mage", x: 16, y: 28.6, bw: 8, bh: 8, when: "mastery:mage" },
    { key: "banner-priest", x: 17.4, y: 28.6, bw: 8, bh: 8, when: "mastery:priest" },
  ];
  // lampadaires autour de la place et le long des routes
  for (const [x, y] of [[19.6, 14.6], [26.4, 14.6], [19.4, 20.6], [26.6, 20.6], [22, 25], [24.2, 31], [29, 13], [14, 15], [28.2, 21.4]] as const)
    objs.push({ key: "lamp", x, y, bw: 10, bh: 8, light: { dx: 0, dy: -84, color: 0xffc070, r: 110 } });
  // clôture de la cour d'armes
  for (const x of [12.6, 14.6, 16.6, 18.6]) objs.push({ key: "fence", x, y: 29.6, bw: 64, bh: 10 });
  for (const [x, y, k] of [[8, 12.4, "bush"], [15, 12.6, "bush"], [27.8, 18.4, "bush"], [34, 17.4, "bush"], [35.4, 24, "bush"], [42.4, 27.4, "bush"], [6, 21, "bush"], [29.6, 31.2, "bush"], [20.4, 30.4, "bush"], [18, 9, "bush"]] as const)
    objs.push({ key: k, x, y, bw: 34, bh: 14 });
  // la forêt qui ferme le village (la route du sud passe au milieu)
  const tree = (x: number, y: number, i: number) => objs.push({ key: i % 3 === 0 ? "pine" : "oak", x, y, bw: i % 3 === 0 ? 30 : 40, bh: 18, flip: i % 2 === 1 });
  let i = 0;
  for (let x = 1; x <= w - 1; x += 2.6) { tree(x, 1.6 + (i % 2) * 0.6, i++); if (x < 20.5 || x > 25.5) tree(x + 1.2, h - 0.2 - (i % 2) * 0.5, i++); }
  for (let y = 4.5; y <= h - 2; y += 2.4) { tree(0.8 + (i % 2) * 0.5, y, i++); tree(w - 0.6 - (i % 2) * 0.5, y, i++); }
  for (const [x, y] of [[4, 6], [16.5, 6.6], [37, 6.4], [42, 12], [4.2, 29.5], [33, 32], [43, 32.2], [28, 27.4], [2.8, 13.4]] as const) tree(x, y, i++);
  return { w, h, ter: g, objs, spawn: { x: 23 * T, y: 21.4 * T } };
}

// ── Dessous : l'antre du Maître ──────────────────────────────
function lair(): Layer {
  const { w, h } = VILLAGE.layers[1];
  const g = grid(w, h, "X");
  rect(g, "F", 3, 4, 27, 19);
  rect(g, "F", 12, 2, 18, 4);          // niche de l'Arbre
  rect(g, "F", 13, 19, 17, 21);        // pied de la corde (sous le puits)
  rect(g, "X", 3, 4, 4, 6); rect(g, "X", 26, 4, 27, 6); rect(g, "X", 3, 18, 5, 19); rect(g, "X", 25, 18, 27, 19);
  const objs: Obj[] = [
    { key: "darktree", x: 15, y: 9, bw: 120, bh: 40, light: { dx: 0, dy: -110, color: 0xb070ff, r: 220 } },
    { key: "desk", x: 7.4, y: 12.6, bw: 100, bh: 30, light: { dx: -30, dy: -50, color: 0xffb060, r: 90 } },
    { key: "throne", x: 23, y: 11.4, bw: 70, bh: 30, light: { dx: 0, dy: -60, color: 0xd040ff, r: 120 } },
    { key: "heartobj", x: 15, y: 14.6, bw: 48, bh: 20, light: { dx: 0, dy: -36, color: 0xff3050, r: 150 } },
    // galerie des boss : statue si le boss est débloqué, socle vide sinon
    { key: "pedestal", x: 6.4, y: 17.6, bw: 50, bh: 22 },
    { key: "pedestal", x: 9.4, y: 17.6, bw: 50, bh: 22 },
    { key: "pedestal", x: 20.6, y: 17.6, bw: 50, bh: 22 },
    { key: "pedestal", x: 23.6, y: 17.6, bw: 50, bh: 22 },
    { key: "statue-boss", x: 6.4, y: 17.6, bw: 0, bh: 0, when: "boss:boss" },
    { key: "statue-lich", x: 9.4, y: 17.6, bw: 0, bh: 0, when: "boss:lich" },
    { key: "statue-spider", x: 20.6, y: 17.6, bw: 0, bh: 0, when: "boss:spider" },
    { key: "statue-brute", x: 23.6, y: 17.6, bw: 0, bh: 0, when: "doctrine:warlord" },
    // braseros : un de plus tous les deux rangs de Maître
    ...[[5.2, 8], [24.8, 8], [5.2, 15], [24.8, 15], [11, 5.6], [19, 5.6]].map(([x, y], i) => ({
      key: "brasero", x, y, bw: 20, bh: 12, when: `rank:${i * 2}`, light: { dx: 0, dy: -30, color: 0xff7030, r: 110 },
    } as Obj)),
    // l'or de la cassette de Grinche : grossit avec le rang
    ...[[5.4, 12.8], [9.8, 13.4], [6, 10.6], [10.4, 11.2], [4.8, 14]].map(([x, y], i) => ({ key: "gold", x, y, bw: 0, bh: 0, when: `rank:${1 + i * 2}` } as Obj)),
  ];
  return { w, h, ter: g, objs, spawn: { x: 15 * T, y: 19.6 * T } };
}

export const LAYERS: [Layer, Layer] = [surface(), lair()];

export const NPCS: Npc[] = [
  { id: "innkeeper", x: 20.4, y: 11.9, dir: 0, layer: 0, name: "Mère Bertille", role: "Aubergiste du Chaudron Fêlé" },
  { id: "sergeant", x: 10.6, y: 17.9, dir: 1, layer: 0, name: "Sergente Brunehaut", role: "Recrutement des expéditions" },
  { id: "armsmaster", x: 15.4, y: 25, dir: 0, layer: 0, name: "Maître Tape-Dur", role: "Maître d'armes" },
  { id: "crier", x: 29.6, y: 23.6, dir: 0, layer: 0, name: "Firmin", role: "Crieur public" },
  { id: "curator", x: 35, y: 15.6, dir: 7, layer: 0, name: "Dame Ombeline", role: "Conservatrice du musée des Hauts Faits" },
  { id: "scholar", x: 12.2, y: 10.2, dir: 0, layer: 0, name: "Maître Aldric", role: "Érudit (et un peu sourd)" },
  { id: "oldman", x: 20.6, y: 22.4, dir: 0, layer: 0, name: "Gaston", role: "Habitant (pour combien de temps ?)", wander: [17, 20, 26, 26] },
  { id: "grinche", x: 9.6, y: 13.3, dir: 7, layer: 1, name: "Grinche", role: "Diablotin comptable du donjon" },
];

export const SPOTS: Spot[] = [
  { id: "well", x: 23, y: 18.1, layer: 0, label: "Le puits", r: 46 },
  { id: "sign", x: 24.8, y: 28.6, layer: 0, label: "Le panneau", r: 30 },
  { id: "dummy", x: 17.3, y: 26.2, layer: 0, label: "Mannequin", r: 34 },
  { id: "pond", x: 33, y: 27.4, layer: 0, label: "L'étang", r: 44 },
  { id: "rope", x: 15, y: 20.4, layer: 1, label: "Remonter", r: 40 },
  { id: "throne", x: 23, y: 11.9, layer: 1, label: "Le trône", r: 44 },
  { id: "tree", x: 15, y: 9.4, layer: 1, label: "Arbre des Ténèbres", r: 70 },
  { id: "heart", x: 15, y: 15, layer: 1, label: "Le Cœur", r: 40 },
  { id: "statues", x: 15, y: 17.8, layer: 1, label: "Galerie des boss", r: 0 },
];
