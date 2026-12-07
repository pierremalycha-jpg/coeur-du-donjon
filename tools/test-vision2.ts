// Test de l'étape 2 de la vision du 07/12 : doctrine, salles annexées et purification, herses (pose, refus, abaissement),
// marées (retenue puis lâcher), siège du cœur (paliers, choix), sorts de doctrine, Némésis, récit de fin.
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
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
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

// Salle annexée (Ossuaire, moitié prix pour le Nécromant)
const floors: [number, number][] = [];
for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.isFloor(x, y)) floors.push([x, y]);
const shuffled = floors.map((f) => [Math.random(), f] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
let gold0 = s.gold;
for (const [x, y] of shuffled) {
  if (s.annexes.size) break;
  dm.send("dm", { a: "annex", k: "ossuary", x: (x + 0.5) * TILE, y: (y + 0.5) * TILE }); await sleep(40);
}
await sleep(200);
check(`salle annexée (${s.annexes.size}), payée ${gold0 - s.gold} or`, s.annexes.size === 1 && gold0 - s.gold === Math.round(ANNEX.prepCost * 0.5));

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
// Marées : X retient, puis X lâche tout
dm.send("test", { tp: { x: 10 * TILE, y: 10 * TILE } });
dm.send("tide"); await sleep(150);
check("marée retenue (X)", s.rg.tideHold === true);
dm.send("test", { tideT: 0.05 }); await sleep(400);
check(`marée mise en réserve (${s.rg.tideHeld})`, s.rg.tideHeld === 1 && (fx.tide ?? 0) === 0);
const mons0 = s.monsters.size;
dm.send("tide"); await sleep(400);
check("marée annoncée avant de déferler", (fx.tide ?? 0) === 0 && (fx.rumble ?? 0) >= 1);
await sleep(TIDE.warn * 1000 + 300);
check(`marées lâchées d'un coup : ${s.monsters.size - mons0} monstres`, s.rg.tideHeld === 0 && (fx.tide ?? 0) === 1 && s.monsters.size > mons0);

// Sorts de doctrine : le Cri de guerre est refusé au Nécromant
const n1 = errs.length;
dm.send("dm", { a: "spell", k: "warcry", x: me().x, y: me().y }); await sleep(200);
check(`sort d'une autre doctrine refusé (${errs[n1] ?? "?"})`, errs.length > n1);
dm.send("test", { mana: 200 });
dm.send("dm", { a: "spell", k: "raise", x: me().x, y: me().y }); await sleep(200);
check(`Relever les morts lancé (recharge ${Math.round(s.rg.cdRaise)} s)`, s.rg.cdRaise > 0);

// Herse abaissée en jeu : cases fermées après l'annonce
const [hid, hz] = [...s.herses.entries()][0] as [string, any];
dm.send("dm", { a: "hlower", id: hid, x: hz.x, y: hz.y }); await sleep(HERSE.warn * 1000 + 400);
const ht = String(hz.tiles).split(",").map(Number);
check(`herse abaissée (${hz.down.toFixed(1)} s) et cases fermées`, hz.down > 0 && ht.every((i) => Number(s.tiles[i]) === GATE));

// Purification de la salle annexée
const [aid, an] = [...s.annexes.entries()][0] as [string, any];
let t = Date.now();
while (Date.now() - t < (ANNEX.purify + 2) * 1000 && an.v < 2) { dm.send("test", { clear: true, tp: { x: an.x, y: an.y }, heroHp: 999 }); await sleep(150); }
check(`salle purifiée (${aid}) → coffre`, an.v >= 2 && (fx.purify ?? 0) >= 1);

// Némésis : le monstre qui met le héros K.O. prend un nom
dm.send("test", { clear: true }); await sleep(100);
t = Date.now();
while (Date.now() - t < 8000 && me().alive) {
  if (![...s.monsters.values()].some((m: any) => m.kind === "grunt")) for (const [dx, dy] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) dm.send("test", { spawn: { k: "grunt", x: me().x + dx, y: me().y + dy } });
  dm.send("test", { heroHp: 1 }); await sleep(150);
}
await sleep(200);
const nem = [...s.monsters.values()].find((m: any) => m.nem);
check(`Némésis : ${nem?.nemName ?? "aucune"}`, !!nem && !!nem.nemName && (fx.nemesis ?? 0) >= 1);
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
