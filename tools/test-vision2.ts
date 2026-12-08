// Test de l'étape 2 de la vision du 07/12 : doctrine, salles annexées et purification, herses (pose, refus, abaissement),
// marées (annoncées, automatiques), siège du cœur (paliers, choix), sorts de doctrine, Némésis, récit de fin.
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-vision2.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { ANNEX, DOCTRINES, HERSE, TIDE, TILE } from "../shared/constants";
import { FLOOR, GATE, Grid, WALL, bfs } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
let stats: any = null;
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
hero.onMessage("stats", (m: any) => { stats = m; }); dm.onMessage("stats", () => {}); hero.onMessage("renown", () => {}); dm.onMessage("renown", () => {});
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300);
const s = dm.state;
const me = () => s.players.get(hero.sessionId);

// Doctrine au salon (Maître seulement)
hero.send("doctrine", { k: "warlord" }); await sleep(150);
check(`un héros ne choisit pas la doctrine (${s.doctrine})`, s.doctrine === "necro");
dm.send("doctrine", { k: "warlord" }); await sleep(150);
check(`doctrine choisie : ${DOCTRINES[s.doctrine as "warlord"]?.name}`, s.doctrine === "warlord");
dm.send("doctrine", { k: "necro" }); await sleep(150);
dm.send("start"); await sleep(600);
const g = Grid.fromString(s.mapW, s.mapH, s.tiles);

// Salle annexée (une seule sorte : le Nid)
const floors: [number, number][] = [];
for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.isFloor(x, y)) floors.push([x, y]);
const shuffled = floors.map((f) => [Math.random(), f] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
let gold0 = s.gold;
for (const [x, y] of shuffled) {
  if (s.annexes.size) break;
  dm.send("dm", { a: "annex", k: "nest", x: (x + 0.5) * TILE, y: (y + 0.5) * TILE }); await sleep(40);
}
await sleep(200);
check(`salle annexée (${s.annexes.size}), payée ${gold0 - s.gold} or`, s.annexes.size === 1 && gold0 - s.gold === ANNEX.prepCost);

// Herses : une refusée parce qu'elle couperait le donjon, une posée ailleurs
gold0 = s.gold;
const n0 = errs.length;
// seuils désignés par le générateur (passages étroits à l'entrée des salles) : les seuls endroits permis
const chokes = String(s.rg.chokes || "").split(";").filter(Boolean).map((p) => p.split(",").map(Number));
check(`seuils à herse désignés (${chokes.length})`, chokes.length >= 6);
const far = shuffled.find(([x, y]) => chokes.every(([cx, cy]) => Math.hypot(cx - x, cy - y) > 4));
if (far) { dm.send("dm", { a: "herse", k: "herse", x: (far[0] + 0.5) * TILE, y: (far[1] + 0.5) * TILE }); await sleep(120); }
check(`herse refusée hors d'un seuil (${errs.slice(n0).join(" / ") || "aucun refus"})`, errs.slice(n0).some((e) => e.includes("seuil")));
// un seuil qui couperait le donjon (cul-de-sac) est refusé ; un autre est accepté
const herseLine = (tx: number, ty: number) => {
  const line = (dx: number, dy: number) => {
    const out = [ty * g.w + tx];
    for (const sgn of [-1, 1]) {
      let x = tx + dx * sgn, y = ty + dy * sgn;
      while (g.isFloor(x, y)) { out.push(y * g.w + x); x += dx * sgn; y += dy * sgn; if (out.length > HERSE.maxLen) return null; }
      if (g.tileAt(x, y) !== WALL) return null;
    }
    return out;
  };
  return [line(1, 0), line(0, 1)].filter(Boolean).sort((a: any, b: any) => a.length - b.length)[0] as number[] | undefined;
};
const ent = [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }];
const base = bfs(new Grid(g.w, g.h, g.tiles.map((t) => (t === GATE ? FLOOR : t))), ent);   // les niches secrètes sont déjà isolées
const cuts = (line: number[]) => {
  const test = new Grid(g.w, g.h, g.tiles.map((t) => (t === GATE ? FLOOR : t)));
  for (const i of line) test.tiles[i] = WALL;
  const flow = bfs(test, ent);
  return test.tiles.some((t, i) => t === FLOOR && flow[i] < 0 && base[i] >= 0 && !line.includes(i));
};
const at = ([x, y]: number[]) => [Math.floor(x), Math.floor(y)] as const;
const cutSpot = chokes.find((c) => { const l = herseLine(...at(c)); return l && cuts(l); });
if (cutSpot) { dm.send("dm", { a: "herse", k: "herse", x: (cutSpot[0] + 0.5) * TILE, y: (cutSpot[1] + 0.5) * TILE }); await sleep(150); }
check(`seuil en cul-de-sac refusé (${cutSpot ? errs.slice(n0).filter((e) => !e.includes("seuil")).join(" / ") || "aucun refus" : "aucun sur cette carte"})`, !cutSpot || errs.slice(n0).some((e) => e.includes("couperait")));
for (const c of chokes) {
  if (s.herses.size) break;
  const l = herseLine(...at(c));
  if (l && cuts(l)) continue;
  dm.send("dm", { a: "herse", k: "herse", x: (c[0] + 0.5) * TILE, y: (c[1] + 0.5) * TILE }); await sleep(60);
}
await sleep(200);
check(`herse posée sur un seuil (${s.herses.size}), payée ${gold0 - s.gold} or`, s.herses.size >= 1 && s.gold < gold0);
// un repaire, pour les marées
for (const [x, y] of shuffled.slice(0, 300)) {
  if ([...s.monsters.values()].some((m: any) => m.kind === "lair")) break;
  dm.send("dm", { a: "lair", k: "grunt", x: (x + 0.5) * TILE, y: (y + 0.5) * TILE }); await sleep(30);
}

dm.send("ready"); await sleep(400);
check(`première marée dans ${Math.round(s.rg.tideT)} s`, Math.abs(s.rg.tideT - TIDE.first) < 1.5);
// Marées automatiques : un grondement 2 s avant, puis les repaires lâchent leurs monstres
dm.send("test", { tp: { x: 10 * TILE, y: 10 * TILE } });
const mons0 = s.monsters.size, r0 = fx.rumble ?? 0, t0 = fx.tide ?? 0;
dm.send("test", { tideT: TIDE.warn + 0.3 }); await sleep(800);
check("marée annoncée par un grondement", (fx.rumble ?? 0) > r0 && (fx.tide ?? 0) === t0);
await sleep(TIDE.warn * 1000 + 300);
check(`marée lâchée : ${s.monsters.size - mons0} monstres`, (fx.tide ?? 0) > t0 && s.monsters.size > mons0);
await sleep(5000);

// Siège : paliers, choix du Maître (Effondrement : les grilles retombent)
dm.send("test", { clear: true, heart: Math.round(s.heart.maxHp * 0.95) }); await sleep(400);
check(`siège, palier ${s.rg.siegeStep} : ${[...s.rg.siege].join(", ")}`, s.rg.siegeStep >= 1 && s.rg.siege.length === 3);
dm.send("siege", { k: "horde" }); await sleep(300);
check("défense choisie (horde)", s.rg.siege.length === 0);
dm.send("test", { heart: Math.round(s.heart.maxHp * 0.6) }); await sleep(400);
check(`palier ${s.rg.siegeStep} proposé sans redite (${[...s.rg.siege].join(", ")})`, s.rg.siegeStep === 2 && s.rg.siege.length === 2 && ![...s.rg.siege].includes("horde"));
dm.send("siege", { k: "collapse" }); await sleep(300);
check(`Effondrement : grilles retombées (${Math.round(s.rg.collapse)} s)`, s.rg.collapse > 0 && !s.assault);

// Récit de fin
dm.send("test", { time: 0.5 }); await sleep(1500);
const story = stats?.story ?? [];
check(`récit de fin : ${story.length} moments (${story.map((e: any) => e.k).join(", ")})`, story.length >= 3 && stats?.doctrine === "necro");
console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
