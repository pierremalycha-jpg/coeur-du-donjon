// Assaut final : une fois les grilles du cœur levées, le Maître garde de quoi agir.
// Usage : npx tsx tools/test-assaut.ts [url] — serveur lancé avec CDD_TEST=1 (CDD_SPEED=4 possible).
// Vérifie : rejetons d'un repaire lointain qui convergent sur les héros, horde lâchée avec V,
// repaire posable plus près des héros qu'avant l'ouverture.
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { ASSAULT, GAME, TILE, packSize } from "../shared/constants";
import { FLOOR, Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

const dm: any = await client.create("dungeon", { name: "Maître", solo: 1 });
const errs: string[] = [], fx: any[] = [];
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => fx.push(m));
dm.onMessage("mimics", () => {});
await sleep(300);
dm.send("start"); await sleep(400);
dm.send("ready"); await sleep(300);
dm.send("test", { hunt: false });   // la traque (11/12) fausserait le compte de la horde
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles.replace(/4/g, "1"));
const park = { x: s.heart.x, y: s.heart.y + 70 };
const hero = () => [...s.players.values()].find((p: any) => p.role === "hero") as any;
const hold = setInterval(() => dm.send("test", { tp: park, heroHp: 9999 }), 200 / speed);
await sleep(600);
const hd = bfs(grid, [{ tx: Math.floor(park.x / TILE), ty: Math.floor(park.y / TILE) }]);
/** Une tuile de sol à environ d tuiles (ligne droite) des héros, loin du cœur et des repaires. */
const spot = (dTiles: number, path?: number) => {
  let best = -1, bd = 1e9;
  for (let i = 0; i < hd.length; i++) {
    if (hd[i] < 0 || grid.tiles[i] !== FLOOR) continue;
    const x = (i % grid.w + 0.5) * TILE, y = (Math.floor(i / grid.w) + 0.5) * TILE;
    const e = path !== undefined ? Math.abs(hd[i] - path) : Math.abs(Math.hypot(x - park.x, y - park.y) / TILE - dTiles);
    if (Math.hypot(x - s.heart.x, y - s.heart.y) < 3 * TILE) continue;
    if (path !== undefined && Math.hypot(x - park.x, y - park.y) < 25 * TILE) continue;   // hors de vue des héros
    if (e < bd) { bd = e; best = i; }
  }
  return { x: (best % grid.w + 0.5) * TILE, y: (Math.floor(best / grid.w) + 0.5) * TILE };
};
const kidsDist = () => {
  const ks = [...s.monsters.values()].filter((m: any) => m.kind === "grunt");
  return ks.length ? Math.min(...ks.map((m: any) => Math.hypot(m.x - hero().x, m.y - hero().y))) / TILE : -1;
};

// 1) Repaire lointain (rang I : ses rejetons ne chassent pas) puis ouverture des grilles
dm.send("test", { mana: 500 });
const far = spot(0, 45);
dm.send("dm", { a: "lair", k: "grunt", x: far.x, y: far.y }); await sleep(12000);
const before = kidsDist();
check(`rejetons restés au repaire avant l'ouverture (le plus proche à ${before.toFixed(1)} tuiles des héros)`, before > 12);
dm.send("test", { gates: true });
let after = 1e9;
for (let t = 0; t < 120; t++) { await sleep(250); const d = kidsDist(); if (d >= 0) after = Math.min(after, d); }
check(`assaut final : les rejetons convergent sur les héros (${before.toFixed(1)} → ${after.toFixed(1)} tuiles)`, after < 3);

// 2) V : une horde qui charge les héros
dm.send("test", { cdWave: 0, mana: 500, clear: true }); await sleep(300);
const h = spot(ASSAULT.placeDist / TILE + 2);
let born = 0;
const seen = new Set<string>();
const watch = setInterval(() => s.monsters.forEach((m: any, id: string) => { if (m.kind === "grunt" && !seen.has(id)) { seen.add(id); born++; } }), 50 / speed);
dm.send("dm", { a: "wave", x: h.x, y: h.y }); await sleep(3000);
clearInterval(watch);
const horde = born;
check(`horde de ${packSize(1)} squelettes lâchée près des héros (${horde}, « ${errs.at(-1) ?? "—"} »)`, horde === packSize(1) && fx.some((f) => f.t === "wave" && f.r));

// 3) Repaire posable à ~5,5 tuiles des héros (7,5 avant l'ouverture)
dm.send("test", { mana: 500, clear: true }); await sleep(300);
const n0 = errs.length;
const near = spot(ASSAULT.placeDist / TILE + 1);
dm.send("dm", { a: "lair", k: "archer", x: near.x, y: near.y }); await sleep(400);
const lairs = [...s.monsters.values()].filter((m: any) => m.kind === "lair").length;
check(`repaire posé à ${(Math.hypot(near.x - hero().x, near.y - hero().y) / TILE).toFixed(1)} tuiles des héros (min. normal ${GAME.spawnMinDist / TILE})`, lairs === 1 && errs.length === n0);

clearInterval(hold);
await dm.leave();
console.log(ok ? "Tout est bon." : "Des vérifications ont échoué.");
process.exit(ok ? 0 : 1);
