// Gouffres et ponts : la vue et les tirs passent au-dessus, on n'y marche pas, et la Bourrasque y fait tomber.
// Usage : npx tsx tools/test-chute.ts [url]   (serveur lancé avec CDD_TEST=1)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { FALL, SPELLS, TILE } from "../shared/constants";
import { CHASM, FLOOR, Grid, lineOfSight, lineOfWalk, nearChasm } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

// une partie dont la carte a au moins une salle du pont
let dm: any, hero: any, s: any, grid: Grid | null = null;
for (let k = 0; k < 6 && !grid; k++) {
  dm = await client.create("dungeon", { name: "Maître" });
  hero = await client.joinById(dm.roomId, { name: "Héros" });
  for (const c of [dm, hero]) for (const t of ["fx", "mimics", "err", "stats", "renown"]) c.onMessage(t, () => {});
  dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
  await sleep(300);
  dm.send("doctrine", { k: "warlord" }); await sleep(100); dm.send("start"); await sleep(500);
  s = dm.state;
  if (s.tiles.includes(String.fromCharCode(48 + CHASM))) grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
  else { await hero.leave(); await dm.leave(); }
}
check("une carte avec un gouffre a été générée", !!grid);
if (!grid) process.exit(1);
const g = grid;
const fx: Record<string, any[]> = {};
dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });

// bord du gouffre : une tuile de sol ferme (3×3 sans gouffre ni mur à l'opposé) dont la voisine est du vide
let edge: { tx: number; ty: number; dx: number; dy: number } | null = null;
for (let i = 0; i < g.tiles.length && !edge; i++) {
  if (g.tiles[i] !== FLOOR) continue;
  const tx = i % g.w, ty = (i - tx) / g.w;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (g.tileAt(tx + dx, ty + dy) !== CHASM || g.tileAt(tx + 2 * dx, ty + 2 * dy) !== CHASM) continue;
    if (g.tileAt(tx - dx, ty - dy) !== FLOOR || g.tileAt(tx - 2 * dx, ty - 2 * dy) !== FLOOR) continue;
    // pas au bout d'un pont : le vide doit être franc des deux côtés
    if (!nearChasm(g, tx - dy * 2, ty - dx * 2, 0) && g.tileAt(tx + dx - dy, ty + dy - dx) === CHASM && g.tileAt(tx + dx + dy, ty + dy + dx) === CHASM) { edge = { tx, ty, dx, dy }; break; }
  }
}
check("un bord de gouffre trouvé", !!edge);
if (!edge) process.exit(1);
const ex = (edge.tx + 0.5) * TILE, ey = (edge.ty + 0.5) * TILE;
const ax = ex + edge.dx * 3.5 * TILE, ay = ey + edge.dy * 3.5 * TILE;
check("vue et tirs passent au-dessus du gouffre", lineOfSight(g, ex, ey, ex + edge.dx * 1.6 * TILE, ey + edge.dy * 1.6 * TILE));
check("on ne marche pas tout droit au-dessus du gouffre", !lineOfWalk(g, ex, ey, ax, ay));

let seq = 1;
const pump = setInterval(() => hero.send("in", { s: seq++, mx: 0, my: 0, d: 0, a: 0, k: 0, r: 0 }), 1000 / 60 / speed);
dm.send("ready"); await sleep(600);
check(`partie lancée (${s.phase})`, s.phase === "run");
const heroP = () => s.players.get(hero.sessionId);

// recul faible : on reste au bord
dm.send("test", { heroHp: 999, tp: { x: ex, y: ey } }); await sleep(400);
const hp0 = heroP().hp;
check(`le héros attend au bord (${heroP().x | 0}, ${heroP().y | 0})`, Math.hypot(heroP().x - ex, heroP().y - ey) < 8);

// Bourrasque derrière lui, vers le vide : il tombe
dm.send("test", { mana: 200 });
dm.send("dm", { a: "spell", k: "gust", x: ex - edge.dx * 40, y: ey - edge.dy * 40 });
await sleep((SPELLS.gust.delay + 0.5) * 1000);
const p = heroP(), t = g.tileAt(Math.floor(p.x / TILE), Math.floor(p.y / TILE));
const lost = hp0 - p.hp;
check(`Bourrasque vers le vide : chute (${fx.chasm?.length ?? 0}), ${Math.round(lost)} PV perdus (≈ ${Math.round(p.maxHp * FALL.dmg)} + souffle)`, (fx.chasm?.length ?? 0) === 1 && lost >= p.maxHp * FALL.dmg);
check(`le héros se relève sur la terre ferme (tuile ${t}), sonné (${p.slow.toFixed(1)} s)`, t === FLOOR && !nearChasm(g, Math.floor(p.x / TILE), Math.floor(p.y / TILE)) && p.slow > 0);

clearInterval(pump);
await hero.leave(); await dm.leave();
console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(ok ? 0 : 1);
