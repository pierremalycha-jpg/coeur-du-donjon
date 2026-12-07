// Test de l'étape 3 de la vision du 07/12 : taille de carte selon les héros, raccourci ouvert par un levier,
// niche secrète, écluse des Égouts, Épreuve (meute d'élite, deux objets rares, un seul gardé), Renommée des héros.
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-vision3.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { SHAPE, TILE, heroRankOf, heroRenownFor, legendaryCount } from "../shared/constants";
import { FLOOR, GATE, Grid, WATER, generateDungeon, mapSizeFor, ringField, roomCenter } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

// ── Générateur : taille, anneaux, raccourcis, niches, écluses (hors serveur) ──
for (const n of [1, 2, 4]) {
  const [w, h] = mapSizeFor(n);
  let sc = 0, se = 0, sl = 0;
  for (let k = 1; k <= 6; k++) {
    const d = generateDungeon(k * 7919, "sewers", n);
    if (d.w !== w || d.h !== h) { check(`taille ${d.w}×${d.h} pour ${n} héros`, false); break; }
    sc += d.shortcuts.length; se += d.secrets.length; sl += d.sluices.length;
    const g = new Grid(d.w, d.h, d.tiles);
    const rf = ringField(g, roomCenter(d.rooms[d.entrance]), roomCenter(d.rooms[d.heartRoom]));
    const ec = roomCenter(d.rooms[d.entrance]), hc = roomCenter(d.rooms[d.heartRoom]);
    if (rf[ec.ty * d.w + ec.tx] !== 0 || rf[hc.ty * d.w + hc.tx] !== 2) check(`anneaux : entrée ${rf[ec.ty * d.w + ec.tx]}, cœur ${rf[hc.ty * d.w + hc.tx]}`, false);
  }
  check(`${n} héros : carte ${w}×${h}, sur 6 cartes ${sc} raccourcis, ${se} niches, ${sl} écluses`, sc >= 4 && se >= 8 && sl >= 12);
}
// ── Renommée des héros ──
check(`Renommée : ${heroRenownFor({ levers: 2, kills: 40, heart: 1500 }, true)} pour une victoire à 2 leviers`, heroRenownFor({ levers: 2, kills: 40, heart: 1500 }, true) === 15 + 20 + 10 + 10 + 35);
check(`rangs : 0 → ${heroRankOf(0)}, 250 → ${heroRankOf(250)} ; légendaires ${legendaryCount(0)} → ${legendaryCount(2)}`, heroRankOf(0) === 0 && heroRankOf(250) === 2 && legendaryCount(0) === 2 && legendaryCount(2) === 4);

// ── Partie à un héros, aux Égouts ──
const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
for (const r of [dm, hero]) { r.onMessage("stats", () => {}); r.onMessage("renown", () => {}); r.onMessage("mimics", () => {}); }
dm.onMessage("fx", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
await sleep(300);
hero.send("hprofile", { rank: 3 }); await sleep(100);
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
check(`rang de Renommée annoncé au salon (${me().hRank})`, me().hRank === 3);
// une graine dont la carte a un raccourci, une niche et des écluses (le générateur est déterministe)
let seed = 1, d0 = generateDungeon(seed, "sewers", 1);
while (!(d0.shortcuts.length && d0.secrets.length && d0.sluices.length && d0.special.some((x) => x.kind === "altar"))) d0 = generateDungeon(++seed, "sewers", 1);
dm.send("test", { biome: "sewers", seed }); await sleep(100);
dm.send("start"); await sleep(600);
check(`carte d'un héros : ${s.mapW}×${s.mapH}, ${s.sluices.size} écluses`, s.mapW === mapSizeFor(1)[0] && s.mapH === mapSizeFor(1)[1] && s.sluices.size > 0);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 400 }); await sleep(200);
const g0 = Grid.fromString(s.mapW, s.mapH, s.tiles);

// Écluse : le couloir s'inonde
const [zid, z] = [...s.sluices.entries()][0] as [string, any];
dm.send("dm", { a: "sluice", id: zid, x: z.x, y: z.y }); await sleep(300);
const zt = String(z.tiles).split(",").map(Number);
const wet = zt.filter((i) => Number(s.tiles[i]) === WATER).length;
check(`écluse ouverte : ${wet}/${zt.length} tuiles inondées, ${Math.round(z.down)} s`, wet >= zt.length * 0.8 && z.down > 0);
dm.send("dm", { a: "sluice", id: zid, x: z.x, y: z.y }); await sleep(150);
check(`écluse en recharge (${errs.at(-1) ?? "?"})`, z.cd > 0);

// Raccourci : le levier qui en a un fait tomber un mur
const levers = [...s.features.entries()].filter(([, f]: any) => f.kind === "lever") as [string, any][];
const before = s.tiles;
let opened = false;
const scRoom = d0.rooms[d0.shortcuts[0].room];
levers.sort(([, a], [, b]) => (a.rx === scRoom.x && a.ry === scRoom.y ? -1 : 0) - (b.rx === scRoom.x && b.ry === scRoom.y ? -1 : 0));
for (const [, f] of levers) {
  const t = Date.now();
  while (Date.now() - t < 4000 && f.v < 2) { dm.send("test", { tp: { x: f.x, y: f.y + 10 }, heroHp: 999 }); await sleep(100); }
  await sleep(200);
  if ((fx.shortcut ?? 0) > 0) { opened = true; break; }
}
let fell = 0;
for (let i = 0; i < before.length; i++) if (before[i] === "0" && s.tiles[i] === String(FLOOR)) fell++;
check(`raccourci ouvert par un levier : ${fell} tuiles de mur tombées`, opened && fell >= 1);

// Niche secrète : on se colle au mur qui sonne creux (côté salle)
const sec = d0.secrets[0], di = sec.door[0], W = d0.w;
const dX = (di % W + 0.5) * TILE, dY = (Math.floor(di / W) + 0.5) * TILE;
// côté salle : à l'opposé de la niche
const ux = Math.sign(dX - (sec.tx + 0.5) * TILE), uy = Math.sign(dY - (sec.ty + 0.5) * TILE);
{
  const t = Date.now();
  while (Date.now() - t < 3500 && !(fx.secret ?? 0)) { dm.send("test", { tp: { x: dX + ux * TILE * 0.85, y: dY + uy * TILE * 0.85 }, heroHp: 999 }); await sleep(100); }
}
await sleep(300);
check(`niche secrète : mur creux entendu (${fx.hollow ?? 0}), ouverte (${fx.secret ?? 0}), coffre doré`, (fx.hollow ?? 0) >= 1 && (fx.secret ?? 0) >= 1 && Number(s.tiles[di]) === FLOOR
  && [...s.pickups.values()].some((p: any) => p.kind === "chest_gold" && Math.hypot(p.x - (sec.tx + 0.5) * TILE, p.y - (sec.ty + 0.5) * TILE) < TILE));

// Épreuve : la meute surgit, on l'abat, deux objets rares, un seul gardé
const trial = [...s.features.values()].find((f: any) => f.kind === "altar") as any;
check("une Épreuve sur la carte", !!trial);
if (trial) {
  let t = Date.now();
  while (Date.now() - t < 3000 && !(fx.trial ?? 0)) { dm.send("test", { tp: { x: trial.x, y: trial.y }, heroHp: 999 }); await sleep(100); }
  await sleep(200); const elites = [...s.monsters.values()].filter((m: any) => m.elite).length;
  check(`Épreuve éveillée : ${elites} monstres d'élite`, (fx.trial ?? 0) >= 1 && elites >= 4);
  dm.send("test", { clear: true }); await sleep(400);
  const items = [...s.pickups.entries()].filter(([, p]: any) => p.kind === "item" && JSON.parse(p.data).r === 2) as [string, any][];
  check(`Épreuve remportée : ${items.length} objets rares`, (fx.trialwin ?? 0) >= 1 && items.length === 2);
  if (items.length === 2) {
    dm.send("test", { tp: { x: items[0][1].x, y: items[0][1].y } }); await sleep(150);
    hero.send("equip", { id: items[0][0] }); await sleep(400);
    check("un objet pris, l'autre disparaît", !s.pickups.has(items[1][0]) && (fx.vanish ?? 0) >= 1);
  }
}
void g0; void SHAPE; void ringField;
console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
