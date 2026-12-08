// ─────────────────────────────────────────────────────────────
//  Pixel art du jeu, décrit en grilles de caractères (1 lettre =
//  1 pixel, « . » = transparent). Aucun fichier image : tout est
//  rasterisé au lancement, contour sombre et ombre ajoutés
//  automatiquement. Ce module ne dépend pas de Phaser (il sert
//  aussi aux icônes du menu et à l'aperçu hors navigateur).
// ─────────────────────────────────────────────────────────────

export type Grid = string[];
export type Palette = Record<string, string>;

/** Palette commune. T/t/L = couleur d'équipe (remplacées par héros). */
export const PAL: Palette = {
  k: "#1a1218", e: "#1a1218", w: "#ffffff",
  s: "#f2c79a", S: "#c98d64",
  G: "#e2e6ee", g: "#a3aab8", m: "#5f6676",
  r: "#d8403a", R: "#8a2020",
  Y: "#f5c84c", y: "#b5832a",
  b: "#7a4e2c", B: "#4a2e1a",
  d: "#5a3e2c", D: "#33241a",
  N: "#6aa84a", n: "#3d6b2c",
  P: "#8a5ae0", p: "#4c2a96", q: "#c0a0ff",
  W: "#f3efe2", V: "#bdb49c",
  h: "#8a5428",
  u: "#ece4d0", U: "#a89e86",
  x: "#ff4030", f: "#7dff9a",
  O: "#7fa64c", Q: "#4c6c2c", o: "#a8c870",
  c: "#4a4250", C: "#716878", j: "#2c2630",
  a: "#ffb040", A: "#e8580c", Z: "#fff2b0",
  v: "#6a2836", F: "#3a1420", E: "#a83a40",
  i: "#2b1a3a", I: "#4a2c66", l: "#6a4890",
  T: "#cc3333", t: "#7a1c1c", L: "#ff7a7a",
  // Liche (âmes cyan), araignées, toiles, eau des fontaines
  H: "#7ff0e0", J: "#2a9a90",
  K: "#1c1422", M: "#45304f", X: "#e0384a", z: "#eef4ff",
  "1": "#2e6cc0", "2": "#7ab8f0", "3": "#1a3570",
};

export const OUTLINE = "#140e12";

// ── Héros : tête (lignes 0-7) + corps (8-11) + jambes/robe (12-15) ──
const HEADS: Record<string, Grid> = {
  warrior: [
    ".......rr.......",
    "......mrrm......",
    ".....mGGGGm.....",
    "....mGGGGGgm....",
    "....mGwGGGgm....",
    "....gmmmmmmg....",
    "....msesseSm....",
    ".....mSSSSm.....",
  ],
  ranger: [
    "................",
    "......nnnn......",
    ".....nNNNNn.....",
    "....nNNNNNNn....",
    "....nNhhhhNn....",
    "....nhssssSn....",
    "....nsesseSn....",
    ".....nSSSSn.....",
  ],
  mage: [
    ".......pp.......",
    "......pPPp......",
    "......pPqp......",
    ".....pPPqPp.....",
    ".....YYYYYY.....",
    "..ppPPPPPPPPpp..",
    ".....sesseS.....",
    ".....WWWWWW.....",
  ],
  priest: [
    "................",
    "......VVVV......",
    ".....VWWWWV.....",
    "....VWWYWWWV....",
    "....VWYYYWWV....",
    "....VWWYWWWV....",
    "....VsesseSV....",
    ".....VSSSSV.....",
  ],
};
const BODY: Grid = [
  "....aTTTTTTa....",
  "...aaLTTTTtaa...",
  "...sTLTTTTTts...",
  "....BBBYYBBB....",
];
const LEGS: Grid[] = [
  ["....tTTttTTt....", ".....dd..dd.....", ".....DD..DD.....", "................"],
  ["....tTTttTTt....", ".....dd..dd.....", ".....dd..DD.....", ".....DD........."],
  ["....tTTttTTt....", ".....dd..dd.....", ".....DD..dd.....", ".........DD....."],
];
const ROBE: Grid[] = [
  ["....tTTTTTTt....", "...tTTTTTTTTt...", "...tttTTTTttt...", "....DD....DD...."],
  ["....tTTTTTTt....", "...tTTTTTTTTt...", "...ttTTTTTTtt...", ".....DD..DD....."],
  ["....tTTTTTTt....", "...tTTTTTTTTt...", "...tttTTTTttt...", "....DD....DD...."],
];
const CLASS_STYLE: Record<string, { accent: string; robe: boolean; robeCol?: [string, string]; belt?: string }> = {
  warrior: { accent: "g", robe: false },
  ranger: { accent: "n", robe: false, belt: "....bbbYYbbb...." },
  mage: { accent: "p", robe: true, belt: "....pppYYppp...." },
  priest: { accent: "V", robe: true, robeCol: ["W", "V"], belt: "....TTTYYTTT...." },
};

// ── Vues de dos et de profil (profil = tourné vers la droite) ──
const HEADS_BACK: Record<string, Grid> = {
  warrior: [
    ".......rr.......",
    "......mrrm......",
    ".....mGGGGm.....",
    "....mGGGGGgm....",
    "....mGGGGGgm....",
    "....gGGGGGgg....",
    "....mgGGGGgm....",
    ".....mmmmmm.....",
  ],
  ranger: [
    "................",
    "......nnnn......",
    ".....nNNNNn.....",
    "....nNNNNNNn....",
    "....nNNNNNNn....",
    "....nNNnNNNn....",
    "....nNNnNNNn....",
    ".....nnnnnn.....",
  ],
  mage: [
    ".......pp.......",
    "......pPPp......",
    "......pPPp......",
    ".....pPPPPp.....",
    ".....YYYYYY.....",
    "..ppPPPPPPPPpp..",
    "......WWWW......",
    ".....pPPPPp.....",
  ],
  priest: [
    "................",
    "......VVVV......",
    ".....VWWWWV.....",
    "....VWWWWWWV....",
    "....VWWWWWWV....",
    "....VWWWWWWV....",
    "....VVWWWWVV....",
    ".....VVVVVV.....",
  ],
};
const HEADS_SIDE: Record<string, Grid> = {
  warrior: [
    "......rr........",
    ".....rrmm.......",
    ".....mGGGGm.....",
    "....mGGGGGGm....",
    "....mGGGGwGm....",
    "....gmmmmmmmm...",
    "....mgGssesS....",
    ".....mgSSSS.....",
  ],
  ranger: [
    "................",
    ".....nnnn.......",
    "....nNNNNn......",
    "...nNNNNNNn.....",
    "...nNNNhhhNn....",
    "...nNNhsssss....",
    "....nNhssesS....",
    ".....nnSSSS.....",
  ],
  mage: [
    "......pp........",
    ".....pPPp.......",
    ".....pPqp.......",
    "....pPPqPp......",
    "....YYYYYY......",
    "..ppPPPPPPPPPpp.",
    "....WsssesS.....",
    "....pWWWWWW.....",
  ],
  priest: [
    "................",
    ".....VVVV.......",
    "....VWWWWV......",
    "...VWWWWWWV.....",
    "...VWWWWWWV.....",
    "...VWWWVssss....",
    "...VWWVssseS....",
    "....VVVSSSS.....",
  ],
};
const BODY_BACK: Grid = [
  "....aTTTTTTa....",
  "...aatTTTTtaa...",
  "...stTTTTTTts...",
  "....BBBBBBBB....",
];
const BODY_SIDE: Grid = [
  ".....aTTTTa.....",
  ".....aLTTTt.....",
  ".....aLTTsst....",
  ".....BBBBYB.....",
];
const LEGS_SIDE: Grid[] = [
  [".....tTTTt......", "......ddd.......", "......dDD.......", "......DDDD......"],
  [".....tTTTt......", ".....dd.dd......", ".....d...dd.....", "....DD...DDD...."],
  [".....tTTTt......", "......dd.d......", "......dd.d......", ".....DDD.DD....."],
];
const ROBE_SIDE: Grid[] = [
  [".....tTTTt......", ".....tTTTTt.....", "....tttTTTtt....", "......DDDD......"],
  [".....tTTTt......", ".....tTTTTt.....", "....ttTTTTtt....", "....DD...DDD...."],
  [".....tTTTt......", ".....tTTTTt.....", "....tttTTTtt....", ".....DDD.DD....."],
];

/** Orientations d'un héros : face (vers le bas), dos (vers le haut), profil (vers la droite ; miroir pour la gauche). */
export const HERO_DIRS = ["down", "up", "side"] as const;
export type HeroDir = typeof HERO_DIRS[number];

/** Sprite d'un héros : classe + image d'animation (0 = repos, 1/2 = pas) + orientation. */
export function heroGrid(cls: string, frame: number, dir: HeroDir = "down"): Grid {
  const st = CLASS_STYLE[cls] ?? CLASS_STYLE.warrior;
  const side = dir === "side", back = dir === "up";
  const heads = side ? HEADS_SIDE : back ? HEADS_BACK : HEADS;
  const body = (side ? BODY_SIDE : back ? BODY_BACK : BODY).map((r) => r.replace(/a/g, st.accent));
  if (st.belt) {
    if (side) body[3] = st.belt.slice(1, 15).replace(/^\.\.\./, "....").padEnd(16, ".").replace("....bbbYYbbb", ".....bbbbYb").replace("....pppYYppp", ".....ppppYp").replace("....TTTYYTTT", ".....TTTTYT").padEnd(16, ".").slice(0, 16);
    else body[3] = back ? st.belt.replace(/Y/g, st.belt[4]) : st.belt;
  }
  let low = (st.robe ? (side ? ROBE_SIDE : ROBE) : (side ? LEGS_SIDE : LEGS))[frame % 3];
  if (st.robeCol) low = low.map((r) => r.replace(/T/g, st.robeCol![0]).replace(/t/g, st.robeCol![1]));
  return [...heads[cls] ?? heads.warrior, ...body, ...low];
}

// ── Monstres ─────────────────────────────────────────────────
export const MON: Record<string, Grid[]> = {
  // Mimique : un coffre qui a des dents, une langue et deux petits pieds
  mimic: [[
    "................",
    "................",
    "...bbbbbbbbbb...",
    "..bBbbbbbbbbBb..",
    "..yYyyyyyyyyYy..",
    "..bxkbbbbbbxkb..",
    "..BwBwBwBwBwBB..",
    "..kkkkkkkkkkkk..",
    "..krrrrrrrrrrk..",
    "..kwkrRRRRrkwk..",
    "..BwBwBwBwBwBB..",
    "..yYyyyyyyyyYy..",
    "..BBBBBBBBBBBB..",
    "...k........k...",
    "..kk........kk..",
    "................",
  ], [
    "................",
    "................",
    "................",
    "...bbbbbbbbbb...",
    "..bBbbbbbbbbBb..",
    "..yYyyyyyyyyYy..",
    "..bxkbbbbbbxkb..",
    "..BwBwBwBwBwBB..",
    "..krrrrrrrrrrk..",
    "..BwBwBwBwBwBB..",
    "..yYyyyyyyyyYy..",
    "..BBBBBBBBBBBB..",
    "..kk........kk..",
    "...k........k...",
    "................",
    "................",
  ]],
  grunt: [[
    "................",
    ".....uuuuuu.....",
    "....uuuuuuuU....",
    "....ukkuukkU....",
    "....uxkuuxkU....",
    "....uuuUUuuU....",
    ".....ukukuU.....",
    "......UUUU....g.",
    "....uuUuuUuu.gG.",
    "...uU.ukku.UugG.",
    "...u..uuuu..uG..",
    "...U..ukku..Ub..",
    "......uUUu......",
    ".....uU..Uu.....",
    ".....uu..uu.....",
    "................",
  ], [
    "................",
    ".....uuuuuu.....",
    "....uuuuuuuU....",
    "....ukkuukkU....",
    "....uxkuuxkU....",
    "....uuuUUuuU....",
    ".....ukukuU.....",
    "......UUUU....g.",
    "....uuUuuUuu.gG.",
    "...uU.ukku.UugG.",
    "...u..uuuu..uG..",
    "...U..ukku..Ub..",
    "......uUUu......",
    ".....uU..Uu.....",
    ".....uu...uu....",
    "...........U....",
  ]],
  archer: [[
    "................",
    "......BBBB......",
    ".....BbbbbB.....",
    "....BbOOOObB..y.",
    "..QQbOxOOxObQQyu",
    "....bOOkkOOb..yu",
    ".....bOooOb...yu",
    "....nbbbbbbn.Oyu",
    "...On.nnnn.nOOyu",
    "...O..nnnn....yu",
    "......BYYB....y.",
    "......nnnn......",
    ".....dd..dd.....",
    ".....DD..DD.....",
    "................",
  ], [
    "................",
    "......BBBB......",
    ".....BbbbbB.....",
    "....BbOOOObB..y.",
    "..QQbOxOOxObQQyu",
    "....bOOkkOOb..yu",
    ".....bOooOb...yu",
    "....nbbbbbbn.Oyu",
    "...On.nnnn.nOOyu",
    "...O..nnnn....yu",
    "......BYYB....y.",
    "......nnnn......",
    ".....dd..dd.....",
    ".....dd..DD.....",
    ".....DD.........",
  ]],
  brute: [[
    "........................",
    "..........QQQQ..........",
    "........QQOOOOQQ........",
    ".......QOOOOOOOOQ.......",
    ".......QOxkOOxkOQ.......",
    ".......QOOOOOOOOQ.......",
    "......QQOuOOOOuOQQ......",
    "......QOOuQQQQuOOQ....bb",
    "....QQOOOOOOOOOOOOQQ.bBb",
    "...QOOOoOOOOOOOOoOOOQbBb",
    "..QOOOoOOOOOOOOOOoOOObb.",
    "..QOOOOOObOOOOObOOOOObB.",
    "..QOOQOOOObOOObOOOQOOOb.",
    "..QOOQOOOOObbbOOOOQOObO.",
    "..QooQQOOOOOOOOOOQQoOO..",
    "..QooQ.QOOOOOOOOQ..QQ...",
    "...QQ..BBBBBBBBBB.......",
    ".......BbbbbbbbbB.......",
    ".......QOOO..OOOQ.......",
    ".......QOOQ..QOOQ.......",
    "......QOOOQ..QOOOQ......",
    "......dddd....dddd......",
    "........................",
  ], [
    "........................",
    "..........QQQQ..........",
    "........QQOOOOQQ........",
    ".......QOOOOOOOOQ.......",
    ".......QOxkOOxkOQ.......",
    ".......QOOOOOOOOQ.......",
    "......QQOuOOOOuOQQ......",
    "......QOOuQQQQuOOQ....bb",
    "....QQOOOOOOOOOOOOQQ.bBb",
    "...QOOOoOOOOOOOOoOOOQbBb",
    "..QOOOoOOOOOOOOOOoOOObb.",
    "..QOOOOOObOOOOObOOOOObB.",
    "..QOOQOOOObOOObOOOQOOOb.",
    "..QOOQOOOOObbbOOOOQOObO.",
    "..QooQQOOOOOOOOOOQQoOO..",
    "..QooQ.QOOOOOOOOQ..QQ...",
    "...QQ..BBBBBBBBBB.......",
    ".......BbbbbbbbbB.......",
    ".......QOOO..OOOQ.......",
    ".......QOOQ..QOOOQ......",
    "......QOOOQ...dddd......",
    "......dddd..............",
    "........................",
  ]],
  necro: [[
    "................",
    "......IIII......",
    ".....IllllI.....",
    "....IlliilI.....",
    "....IliuuiI.....",
    "....Ilf.ufI..Z..",
    "....IIuUuII.aYa.",
    "...IIliiilII.y..",
    "..uIllIiIllIu.y.",
    "...IllIiIllI..y.",
    "...IllIYIllI..y.",
    "...IlllilllI..y.",
    "..IllllillllI.y.",
    "..IlllliilllI...",
    "...IIIIIIIIII...",
    "................",
  ], [
    "................",
    "......IIII......",
    ".....IllllI.....",
    "....IlliilI.....",
    "....IliuuiI.....",
    "....Ilf.ufI..Z..",
    "....IIuUuII.aYa.",
    "...IIliiilII.y..",
    "..uIllIiIllIu.y.",
    "...IllIiIllI..y.",
    "...IllIYIllI..y.",
    "...IlllilllI..y.",
    "...IlllillllI.y.",
    "..IIllliilllI...",
    "....IIIIIIIII...",
    "................",
  ]],
  boss: [[
    "................................",
    "......m....................m....",
    ".....mg...................gm....",
    ".....mgg.......FFFF......ggm....",
    "......mgg....FFvvvvFF...ggm.....",
    ".......mggFFvvEEEEvvvFFggm......",
    "..........FvEEEEEEEEvvF.........",
    "..........FvjjjjjjjjjvF.........",
    "..........FvjaajjjaajvF.........",
    "..........FvjjjjjjjjjvF.........",
    "...........FvvvEEvvvvF..........",
    "......ccCCCFFvvvvvvvFFCCCcc.....",
    ".....cCCCCCcFFFFFFFFFcCCCCCc....",
    ".....cCCCCCcFvvAAAvvFcCCCCCc....",
    ".....cCCCCCcFvAaaaAvFcCCCCCc....",
    "......cccccFvAaZZaAvFFccccc.....",
    "......vvF.FFvAaaaaAvvF.FvvF.....",
    ".....vEvF.FvvvAaaAvvvF.FvEvF....",
    ".....vEvF.FvvvvAAvvvvF.FvEvF..cc",
    ".....vvvF.FFvvvvvvvvFF.FvvvFcCCc",
    "....ccCCc..FFFFFFFFFF..cCCcccCCc",
    "....cCCCc..ccccccccccc.cCCCc.cc.",
    "....ccccc..cCCCcccCCCc..cccc.c..",
    "...........cCCCc.cCCCc......c...",
    "...........FvvvF.FvvvF..........",
    "...........FvEvF.FvEvF..........",
    "..........FvvvvF.FvvvvF.........",
    "..........ccccc...ccccc.........",
    "................................",
  ], [
    "................................",
    "......m....................m....",
    ".....mg...................gm....",
    ".....mgg.......FFFF......ggm....",
    "......mgg....FFvvvvFF...ggm.....",
    ".......mggFFvvEEEEvvvFFggm......",
    "..........FvEEEEEEEEvvF.........",
    "..........FvjjjjjjjjjvF.........",
    "..........FvjaajjjaajvF.........",
    "..........FvjjjjjjjjjvF.........",
    "...........FvvvEEvvvvF..........",
    "......ccCCCFFvvvvvvvFFCCCcc.....",
    ".....cCCCCCcFFFFFFFFFcCCCCCc....",
    ".....cCCCCCcFvvAAAvvFcCCCCCc....",
    ".....cCCCCCcFvAaaaAvFcCCCCCc....",
    "......cccccFvAaZZaAvFFccccc.....",
    "......vvF.FFvAaaaaAvvF.FvvF.....",
    ".....vEvF.FvvvAaaAvvvF.FvEvF....",
    ".....vEvF.FvvvvAAvvvvF.FvEvF..cc",
    ".....vvvF.FFvvvvvvvvFF.FvvvFcCCc",
    "....ccCCc..FFFFFFFFFF..cCCcccCCc",
    "....cCCCc..ccccccccccc.cCCCc.cc.",
    "....ccccc..cCCCcccCCCc..cccc.c..",
    "...........cCCCc.cCCCc......c...",
    "...........FvvvF.FvvvF..........",
    "...........FvEvF..FvvvF.........",
    "..........FvvvvF..FvEvF.........",
    "..........ccccc..FvvvvF.........",
    "..................ccccc.........",
  ]],
};

// ── Objets, pièges, armes ────────────────────────────────────
export const ITEMS: Record<string, Grid> = {
  heart: [
    "..........Z...........",
    ".........ZLZ..........",
    "........ZLLLt.........",
    ".......ZLLLLLt........",
    "......ZLLwLLLtt.......",
    ".....ZLLwLLLLLtt......",
    ".....LLLLLLLLLttt.....",
    "....ZLLLLLLLLLtttt....",
    "....LLLLLLLLLLtttt....",
    "...ZLLLLLLLLLtttttt...",
    "...LLLLLLLLLLtttttt...",
    "....TTTTTTTTTttttt....",
    "....tTTTTTTTTtttFt....",
    ".....tTTTTTTtttFF.....",
    "......tTTTTttttF......",
    ".......tTTTtttF.......",
    "........ttttFF........",
    ".........tFFF.........",
    "..........FF..........",
    "......................",
    "......................",
    ".....cCCCCCCCCCCc.....",
    "....cCCjCCCCCCjCCc....",
    "....cccccccccccccc....",
    ".....cCCCCCCCCCCc.....",
    "......cccccccccc......",
  ],
  chest: [
    "..............",
    "...bbbbbbbb...",
    "..bBbbbbbbBb..",
    ".bBbbbbbbbbBb.",
    ".yYyyyyyyyyYy.",
    ".bbbbbYYbbbbb.",
    ".BbbbbYkbbbbB.",
    ".BbbbbbbbbbbB.",
    ".BbbbbbbbbbbB.",
    ".yYyyyyyyyyYy.",
    ".BBBBBBBBBBBB.",
    "..............",
  ],
  // Caisse en bois (la main du Maître la lance sur les héros)
  crate: [
    "..............",
    ".BBBBBBBBBBBB.",
    ".BhbbbbbbbbhB.",
    ".BbhbbdbbbhbB.",
    ".BbbhbdbbhbbB.",
    ".BdddhdbhdddB.",
    ".BbbbbhhbbbbB.",
    ".BbbbbhhbbbbB.",
    ".BdddhdbhdddB.",
    ".BbbhbdbbhbbB.",
    ".BbhbbdbbbhbB.",
    ".BhbbbbbbbbhB.",
    ".BBBBBBBBBBBB.",
    "..............",
  ],
  // Tonneau de poudre (explosion plus large)
  barrel: [
    "....BBBBBB....",
    "...BbhhhhbB...",
    "..BbhbbbbhbB..",
    "..mmmmmmmmmm..",
    "..BbbbbbbbdB..",
    "..BbbrrrrbdB..",
    "..BbbrkkrbdB..",
    "..BbbrrrrbdB..",
    "..BbbbbbbbdB..",
    "..mmmmmmmmmm..",
    "..BbbbbbbbdB..",
    "...BbbbbbdB...",
    "....BBBBBB....",
    "..............",
  ],
  potion: [
    "...bb...",
    "...UU...",
    "...UU...",
    "..rrrr..",
    ".rwrrrr.",
    ".rwrrrR.",
    ".rrrrrR.",
    "..RRRR..",
  ],
  spikes_idle: [
    "..............",
    ".cjcCcjcCcjcc.",
    ".jkjcjkjcjkjc.",
    ".cjcCcjcCcjcc.",
    ".CcCcCcCcCcCc.",
    ".cjcCcjcCcjcc.",
    ".jkjcjkjcjkjc.",
    ".cjcCcjcCcjcc.",
    ".CcCcCcCcCcCc.",
    ".cjcCcjcCcjcc.",
    ".jkjcjkjcjkjc.",
    ".cjcCcjcCcjcc.",
    ".cccccccccccc.",
    "..............",
  ],
  spikes_on: [
    "..............",
    "..G...G...G...",
    ".Gg..Gg..Gg...",
    ".Gmg.Gmg.Gmg..",
    ".cmjcCmjcCmjc.",
    "..G...G...G...",
    ".Gg..Gg..Gg...",
    ".Gmg.Gmg.Gmg..",
    ".cmjcCmjcCmjc.",
    "..G...G...G...",
    ".Gg..Gg..Gg...",
    ".Gmg.Gmg.Gmg..",
    ".cmjcCmjcCmjc.",
    "..............",
  ],
  flames_grate: [
    "................................................",
    ".cccccccccccccccccccccccccccccccccccccccccccccc.",
    ".cCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCc.",
    ".cCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCc.",
    ".cCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCc.",
    ".cCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCc.",
    ".cCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCc.",
    ".cCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCc.",
    ".cCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCjkCc.",
    ".cCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCjjCc.",
    ".cCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCc.",
    ".cccccccccccccccccccccccccccccccccccccccccccccc.",
    "................................................",
  ],
  pit_closed: [
    "...............",
    ".BBBBBBBBBBBBB.",
    ".BbbbbbbbbbbbB.",
    ".BbbbbbbbbbbbB.",
    ".BBBBBBBBBBBBB.",
    ".BbbbbbbbbbbbB.",
    ".BbbbbbbbbbgbB.",
    ".BbbbbbbbbbbbB.",
    ".BBBBBBBBBBBBB.",
    ".BbbbbbbbbbbbB.",
    ".BbbbbbbbbbbbB.",
    ".BBBBBBBBBBBBB.",
    "...............",
  ],
  pit_open: [
    ".................",
    ".BBBBBBBBBBBBBBB.",
    ".BjjjjjjjjjjjjjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjkkkkkkkkkkkjB.",
    ".BjjjjjjjjjjjjjB.",
    ".BBBBBBBBBBBBBBB.",
    ".................",
  ],
  rock: [
    "...........",
    "...cCCc....",
    "..cCGCCc...",
    ".cCCCCCCc..",
    ".cCCCCCCCc.",
    ".jcCCCCCcj.",
    "..jjcccjj..",
    "...........",
  ],
  bone: ["u....u", "uuuuuu", "u....u"],
  arrow: [
    "..........",
    "rr.....G..",
    "rbbbbbbGG.",
    "rr.....G..",
    "..........",
  ],
  h_arrow: [
    "...........",
    "PP......G..",
    "PbbbbbbbGG.",
    "PP......G..",
    "...........",
  ],
  // armes en main (pointées vers la droite, poignée à gauche)
  w_warrior: [
    "......g..............",
    "bbbbYYgGGGGGGGGGGGGG.",
    "bbbbYYgwwwwwwwwwwwwGG",
    "bbbbYYgGGGGGGGGGGGGG.",
    "......g..............",
  ],
  w_ranger: [
    "..yy.......",
    "...yy......",
    "....yu.....",
    "....yu.....",
    ".....yu....",
    ".....yu....",
    ".....yu....",
    ".....yu....",
    "....yu.....",
    "....yu.....",
    "...yy......",
    "..yy.......",
  ],
  w_mage: [
    "..............qq..",
    "bbbbbbbbbbbbbqPPq.",
    "BBBBBBBBBBBBBqPwPq",
    "..............qq..",
  ],
  w_priest: [
    "............gGg..",
    "...........gGYGg.",
    "bbbbbbbbbbbgYYYg.",
    "BBBBBBBBBBBgGYGg.",
    "............gGg..",
  ],
};

// ── Rendu ────────────────────────────────────────────────────
export interface PixImage { w: number; h: number; data: Uint8ClampedArray }

export function parseHex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Rasterise une grille en pixels RGBA (1 caractère = 1 pixel), avec
 * 1 px de marge, un contour sombre et une ombre portée optionnelle.
 */
export function rasterize(grid: Grid, pal: Palette = PAL, opts: { outline?: boolean; shadow?: number } = {}): PixImage {
  const gw = Math.max(...grid.map((r) => r.length)), gh = grid.length;
  const w = gw + 2, h = gh + 2;
  const data = new Uint8ClampedArray(w * h * 4);
  const solid = new Uint8Array(w * h);
  const set = (x: number, y: number, rgb: [number, number, number], a = 255) => {
    const i = (y * w + x) * 4;
    data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = a;
  };
  // ombre : ellipse pixelisée sous le sprite
  if (opts.shadow) {
    let bottom = 0, left = gw, right = 0;
    grid.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch !== ".") { bottom = Math.max(bottom, y); left = Math.min(left, x); right = Math.max(right, x); }
    }));
    const cx = (left + right) / 2 + 1, cy = bottom + 1, rx = ((right - left) / 2 + 1) * opts.shadow, ry = Math.max(1.5, rx * 0.3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - cx - 0.5) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) set(x, y, [0, 0, 0], 90);
    }
  }
  grid.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === ".") return;
    const col = pal[ch];
    if (!col) return;
    set(x + 1, y + 1, parseHex(col));
    solid[(y + 1) * w + x + 1] = 1;
  }));
  if (opts.outline !== false) {
    const o = parseHex(OUTLINE);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (solid[y * w + x]) continue;
      const n = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && solid[yy * w + xx] === 1;
      if (n(x - 1, y) || n(x + 1, y) || n(x, y - 1) || n(x, y + 1)) set(x, y, o);
    }
  }
  return { w, h, data };
}

/** Palette avec la couleur d'équipe d'un héros. */
export function teamPalette(color: number): Palette {
  const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
  const hx = (k: number, add = 0) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v * k + add))).toString(16).padStart(2, "0")).join("");
  return { ...PAL, T: hx(1), t: hx(0.6), L: hx(1, 60) };
}

/** Palette de cœur (cristal rouge) : réutilise T/t/L. */
export const HEART_PAL: Palette = { ...PAL, T: "#d81c3c", t: "#7a0a1e", L: "#ff7488", Z: "#ffd0d8", F: "#3a0410" };

// ── Tuiles du donjon (16×16, dessinées puis agrandies ×2) ────
/** Générateur pseudo-aléatoire déterministe. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type FloorStyle = "stone" | "entrance" | "heart" | "treasure" | "altar" | "fountain" | "library" | "forge" | "prison";
const FLOOR_COLS: Record<FloorStyle, [string, string, string, string]> = {
  //          base       clair      sombre     joint
  stone: ["#3a3437", "#463f44", "#302a2e", "#221d20"],
  entrance: ["#2f3a48", "#3b4858", "#25303c", "#151b23"],
  heart: ["#4a2a2e", "#5a3238", "#3a1e22", "#1e0e10"],
  treasure: ["#4a4030", "#5c5038", "#3a3224", "#221c12"],
  altar: ["#382a42", "#46344f", "#2c2034", "#1a1220"],
  library: ["#3e3026", "#4c3b2e", "#30251d", "#1c1510"],
  forge: ["#3c2c26", "#4e3328", "#2e211c", "#1e1210"],
  prison: ["#30343a", "#3c4148", "#262a30", "#15181c"],
  fountain: ["#2c3c3c", "#384c4a", "#243232", "#141e1e"],
};

/** Dalle de sol 16×16 : grande pierre biseautée (parfois fendue en deux), grain, fissures. */
export function floorTile(style: FloorStyle, seed: number, cols: readonly string[] = FLOOR_COLS[style]): PixImage {
  const R = rng(seed * 7919 + 13);
  const [base, light, dark, joint] = cols.map(parseHex);
  const w = 16, h = 16, data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, c: [number, number, number]) => {
    const i = (y * w + x) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  };
  // une dalle, ou deux demi-dalles (horizontales ou verticales)
  const split = R() < 0.35 ? (R() < 0.5 ? "h" : "v") : "";
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const lx = split === "v" ? x % 8 : x, ly = split === "h" ? y % 8 : y;
    const W2 = split === "v" ? 8 : 16, H2 = split === "h" ? 8 : 16;
    let c = base;
    if (lx === W2 - 1 || ly === H2 - 1) c = joint;
    else if (lx === 0 || ly === 0) c = light;
    else if (lx === W2 - 2 || ly === H2 - 2) c = dark;
    else if (R() < 0.07) c = R() < 0.45 ? light : dark;
    set(x, y, c);
  }
  // fissure
  if (R() < 0.22) {
    let x = Math.floor(R() * 9) + 3, y = Math.floor(R() * 4) + 2;
    for (let i = 0; i < 6 && y < 14; i++) { set(x, y, joint); x += R() < 0.5 ? (R() < 0.5 ? 1 : -1) : 0; x = Math.max(1, Math.min(13, x)); y += 1; }
  }
  // caillou / éclat
  if (R() < 0.2) {
    const x = Math.floor(R() * 11) + 2, y = Math.floor(R() * 11) + 2;
    set(x, y, light); set(x + 1, y, dark); set(x, y + 1, dark);
  }
  return { w, h, data };
}

/** Face avant d'un mur (briques) 16×16. */
export function wallFaceTile(seed: number, cols: readonly string[] = ["#5a4a44", "#6e5c54", "#463832", "#2a201c", "#7c6a60"]): PixImage {
  const R = rng(seed * 104729 + 7);
  const C = cols.map(parseHex);
  const w = 16, h = 16, data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, c: [number, number, number]) => {
    const i = (y * w + x) * 4; data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / 4), yy = y % 4;
    const off = row % 2 ? 4 : 0;
    const shade = R() < 0.3 ? 1 : 0;
    for (let x = 0; x < w; x++) {
      const xx = (x + off) % 8;
      let c = shade ? C[1] : C[0];
      if (yy === 3 || xx === 7) c = C[3];
      else if (yy === 0) c = C[4];
      else if (yy === 2 && R() < 0.4) c = C[2];
      set(x, y, c);
    }
  }
  // assombrir le bas (pied du mur)
  for (let x = 0; x < w; x++) { set(x, 15, C[3]); set(x, 14, C[2]); }
  return { w, h, data };
}

/** Dessus de mur (masse sombre vue du dessus) 16×16. */
export function wallTopTile(seed: number, cols: readonly string[] = ["#241e22", "#2e272c", "#1a1518", "#3a3238"]): PixImage {
  const R = rng(seed * 31337 + 3);
  const C = cols.map(parseHex);
  const w = 16, h = 16, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const c = R() < 0.1 ? C[R() < 0.5 ? 1 : 2] : C[0];
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
  }
  return { w, h, data };
}

/** Torche murale (posée sur une face de mur). */
export const TORCH: Grid = [
  "...Z...",
  "..ZaZ..",
  "..aAa..",
  "...A...",
  "..bBb..",
  "...b...",
  "...B...",
];

// ── Liche, Reine araignée et salles spéciales ────────────────
/** Petite toile de caractères pour dessiner des formes (ellipses, traits). */
function charCanvas(w: number, h: number) {
  const g = Array.from({ length: h }, () => Array<string>(w).fill("."));
  const px = (x: number, y: number, c: string) => {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < w && y < h) g[y][x] = c;
  };
  return {
    px,
    line(x0: number, y0: number, x1: number, y1: number, c: string) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let i = 0; i <= n; i++) px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
    },
    ell(cx: number, cy: number, rx: number, ry: number, c: string) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) g[y][x] = c;
      }
    },
    rows: () => g.map((r) => r.join("")),
  };
}

/** Reine araignée (vue de face, plongeante) : pattes alternées selon l'image. */
function spiderGrid(frame: number, small = false): Grid {
  const k = small ? 0.42 : 1;
  const W = small ? 17 : 36, H = small ? 12 : 27, cx = W / 2;
  const cv = charCanvas(W, H);
  const knees = [[10, 3], [12, 8], [12.5, 14], [10.5, 19.5]], feet = [[15.5, 7], [17, 11.5], [17, 17.5], [15, 24.5]];
  const legs = small ? [0, 1, 2, 3] : [0, 1, 2, 3];
  for (const side of [-1, 1]) for (const i of legs) {
    const up = (i + frame + (side > 0 ? 1 : 0)) % 2 ? 1 : -1;
    const hx = cx + side * 4 * k, hy = (10 + i * 2.2) * k;
    const kx = cx + side * knees[i][0] * k, ky = (knees[i][1] + up) * k;
    const fx = cx + side * (feet[i][0] - (up > 0 ? 1 : 0)) * k, fy = (feet[i][1] + up * 0.5) * k;
    cv.line(hx, hy, kx, ky, "K"); cv.line(kx, ky, fx, fy, "K");
    if (!small) { cv.px(kx, ky, "l"); cv.line(hx, hy + 1, kx, ky + 1, "K"); }
  }
  if (small) {
    cv.ell(cx, 4.2, 3.6, 3.2, "M"); cv.px(cx - 1, 3, "l");
    cv.ell(cx, 7.6, 2.4, 1.9, "M");
    cv.px(cx - 1.5, 7.2, "X"); cv.px(cx + 0.5, 7.2, "X");
    return cv.rows();
  }
  cv.ell(cx, 8, 7.5, 7, "M");                    // abdomen
  cv.ell(cx - 2.5, 5, 2.6, 1.6, "l");             // reflet
  cv.line(cx - 0.5, 6, cx - 0.5, 10, "X"); cv.line(cx - 1.5, 6, cx + 0.5, 6, "X"); cv.line(cx - 1.5, 10, cx + 0.5, 10, "X");
  cv.ell(cx, 17.5, 5.2, 4.2, "M");               // céphalothorax
  cv.line(cx - 4, 15, cx + 3, 15, "K");
  for (const [dx, dy] of [[-3, 16], [2, 16], [-1.5, 17], [0.5, 17], [-4, 18], [3, 18]]) cv.px(cx + dx, dy, "X");
  cv.px(cx - 1.5, 16, "w"); cv.px(cx + 0.5, 16, "w");
  cv.line(cx - 2, 21, cx - 2, 23, "W"); cv.line(cx + 1, 21, cx + 1, 23, "W");   // crochets
  return cv.rows();
}

const LICH_BODY: Grid = [
  "........Y..Y..Y.......JJ..",
  "........YYYYYYY......JHHJ.",
  ".......iiiiiiiii....JHwHHJ",
  "......iIIIIIIIIIi...JHHHHJ",
  ".....iIIlllllllIIi...JHHJ.",
  ".....iIluuuuuuulIi....JJ..",
  ".....iIuuuuuuuuuIi....bb..",
  ".....iIuHHuuuHHuIi....b...",
  ".....iIuJHuuuHJuIi....b...",
  ".....iIUuuuUuuuUIi....b...",
  "......iIUuUUUuUIi.....b...",
  "......iiIuUuUuIii.....b...",
  "....iiIIiiUUUiiIIii...b...",
  "...iIIlIIiiiiiIIlIIi.ub...",
  "..iIllIlIIHHHIIlIllIuub...",
  ".uuIllIlIHJwJHIlIllIiub...",
  ".uuIllIlIIHHHIIlIllIi.b...",
  "..iIllIlIIiiiIIlIllIi.b...",
  "..iIllIllIIIIIllIllIi.b...",
  "..iIllIllIIlIIllIllIi.b...",
  "..iIlllIllIlIllIlllIi.b...",
  "...iIllIllIlIllIllIi..b...",
  "...iIlllIlIlIlIlllIi..b...",
  "...iIlllllIlIlllllIi..b...",
  "....iIllllIlIllllIi...b...",
  "....iIlIlIlIlIlIlIi...B...",
];
MON.lich = [
  ["..........................", ...LICH_BODY, ".....iI.iI.iI.iI.i........", "......i..i..i..i.........."],
  // lévitation : le corps monte d'un pixel, les lambeaux de la robe ondulent
  [...LICH_BODY, "....iI.iI.iI.iI.iI.......", ".....i..i..i..i..i.......", ".........................."],
];
MON.spider = [spiderGrid(0), spiderGrid(1)];
MON.spiderling = [spiderGrid(0, true), spiderGrid(1, true)];

// Pillard : petit gobelin voûté qui file vers la sortie, un sac de butin sur le dos
const SCOUT_TOP = [
  "................",
  "................",
  "......nnnn......",
  "..n..nNNNNn..n..",
  "..nNnNxNNxNnNn..",
  "...nNNNNNNNNn...",
  "....nNkkkkNn....",
  ".yyy.nNNNNn.....",
  "yYYYybbBBbbn....",
  "yYYYYbBBBBbNn...",
  "yYYYybbBBbb.Nn..",
  ".yyy.bbbbbb..n..",
];
MON.scout = [
  [...SCOUT_TOP, ".....nn..nn.....", "....nn....nn....", "....kk....kk....", "................"],
  [...SCOUT_TOP, "......nnnn......", "......nn.n......", ".....kk..kk.....", "................"],
];
MON.goblin = MON.scout;


Object.assign(ITEMS, {
  soul: [
    "....JHH...",
    "..JHHwwH..",
    "JJHHwwwwH.",
    "..JHHwwH..",
    "....JHH...",
  ],
  webball: [
    "..zzzz..",
    ".zVzzVz.",
    "zzzVVzzz",
    "zVzzzzVz",
    "zzVzzVzz",
    ".zzVVzz.",
    "..zzzz..",
  ],
  gold: [
    "....Y.......",
    "...YyY..Y...",
    "..YZYyYYyY..",
    ".YyYYZYyYyY.",
    "yYyyYyyYyyYy",
  ],
  fountain: [
    "...........JH...........",
    "..........J22H..........",
    ".........2.22.2.........",
    "........2..cC..2........",
    ".......2...cC...2.......",
    "...........cC...........",
    "..........cCCc..........",
    ".........cCGGCc.........",
    "....ccccccCCCCcccccc....",
    "..ccCCCCCCCCCCCCCCCCcc..",
    ".cCGGCCCCCCCCCCCCCCCGCc.",
    "cCC1111111111111111111Cc",
    "cC12222122221222212221Cc",
    "cC11111211111211111121Cc",
    "cC31111111111111111113Cc",
    ".cC333111111111111333Cc.",
    "..jcCCC333333333333CCcj.",
    "...jjcCCCCCCCCCCCCCcjj..",
    ".....jjjjjjjjjjjjjjjj...",
  ],
  fountain_dry: [
    "........................",
    "........................",
    "........................",
    "...........cC...........",
    "...........cC...........",
    "...........cC...........",
    "..........cCCc..........",
    ".........cCGGCc.........",
    "....ccccccCCCCcccccc....",
    "..ccCCCCCCCCCCCCCCCCcc..",
    ".cCGGCCCCCCCCCCCCCCCGCc.",
    "cCCjjjjjjjjjjjjjjjjjjCCc",
    "cCjjjjjjjjjjjjjjjjjjjjCc",
    "cCjjjjjjjjj33jjjjjjjjjCc",
    "cCjjjjjjjjjjjjjjjjjjjjCc",
    ".cCjjjjjjjjjjjjjjjjjjCc.",
    "..jcCCCjjjjjjjjjjjjCCcj.",
    "...jjcCCCCCCCCCCCCCcjj..",
    ".....jjjjjjjjjjjjjjjj...",
  ],
  altar: [
    "..Z..................Z..",
    ".aYa.......PP.......aYa.",
    "..W.......PqqP.......W..",
    "..W.......uuuu.......W..",
    "..W......uPuuPu......W..",
    "..V......uuUUuu......V..",
    ".ccc......uUUu......ccc.",
    "cCCCCCCCCCCCCCCCCCCCCCCc",
    "cCGGCCCCCCCCCCCCCCCCGGCc",
    "jcccccccccccccccccccccj",
    ".cCCvCCCCCCpPpCCCCCvCCc.",
    ".cCvEvCCCCCPqPCCCCvEvCc.",
    ".cCCvCCCCCCpPpCCCCCvCCc.",
    ".cCCCCCCCCCCCCCCCCCCCCc.",
    ".jcccccccccccccccccccj..",
    "..jjjjjjjjjjjjjjjjjjjj..",
  ],
  altar_used: [
    "........................",
    "........................",
    "........................",
    "..........uuuu..........",
    ".........uUuuUu.........",
    ".........uuUUuu.........",
    ".ccc......uUUu......ccc.",
    "cCCCCCCCCCCCCCCCCCCCCCCc",
    "cCGGCCCCCCCCCCCCCCCCGGCc",
    "jcccccccccccccccccccccj",
    ".cCCjCCCCCCjjjCCCCCjCCc.",
    ".cCjjjCCCCCjjjCCCCjjjCc.",
    ".cCCjCCCCCCjjjCCCCCjCCc.",
    ".cCCCCCCCCCCCCCCCCCCCCc.",
    ".jcccccccccccccccccccj..",
    "..jjjjjjjjjjjjjjjjjjjj..",
  ],
} as Record<string, Grid>);

// ── Repaires du Maître ────────────────────────────────────────
/** Lueur d'un repaire selon l'espèce qu'il produit : [vive, sourde]. */
export const LAIR_GLOW: Record<string, [string, string]> = {
  grunt: ["#f4ecd0", "#8a8068"],
  archer: ["#b8f070", "#4c7a2c"],
  brute: ["#ffb040", "#a0501c"],
  necro: ["#d090ff", "#6a3aa0"],
};
/**
 * Repaire : un tertre de roche percé d'une gueule sombre d'où luisent des yeux.
 * « @ » = lueur vive, « % » = lueur sourde (palette selon l'espèce). Image 1 : les yeux clignent.
 */
export function lairGrid(frame: number): Grid {
  const W = 26, H = 19, cx = 12.5, rows: string[] = [];
  const eyes = frame ? [[10, 12], [15, 12], [8, 15], [17, 15]] : [[10, 12], [15, 12]];
  for (let y = 0; y < H; y++) {
    let r = "";
    for (let x = 0; x < W; x++) {
      const nx = (x - cx) / 12.5, ny = (y - 18) / 17;
      if (nx * nx + ny * ny > 1) {
        // os épars au pied du tertre
        r += (y === 18 && (x === 1 || x === 24)) || (y === 17 && (x === 0 || x === 25)) ? "u" : ".";
        continue;
      }
      const mx = (x - cx) / 6, my = (y - 18.5) / 10;
      const maw = mx * mx + my * my;
      if (maw <= 1) {
        const eye = eyes.some(([ex, ey]) => (x === ex || x === ex + 1) && y === ey);
        if (eye) { r += "@"; continue; }
        r += maw > 0.72 ? (y > 15 ? "@" : "%") : y > 16 ? "%" : "k";
        continue;
      }
      // roche : sommet éclairé, flancs, base sombre, quelques taches
      const speck = (x * 7 + y * 13) % 11 === 0;
      const top = ny < -0.72, base = y > 15;
      r += speck ? "C" : base ? "j" : top ? "C" : (x + y) % 5 === 0 ? "j" : "c";
    }
    rows.push(r);
  }
  return rows;
}
