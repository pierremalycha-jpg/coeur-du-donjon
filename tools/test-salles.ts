// Test des salles spéciales : fontaine, autel, trésor, bibliothèque, forge, prison.
// Usage : lancer le serveur avec CDD_TEST=1, puis  npx tsx tools/test-salles.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { ROOMS } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

let tries = 0, dm: any, hero: any, fx: Record<string, number>, feats: any[] = [];
// Les salles spéciales demandent des salles assez grandes : on relance si la carte n'en a pas assez
do {
  if (dm) { await hero.leave(); await dm.leave(); }
  dm = await client.create("dungeon", { name: "MJ" });
  hero = await client.joinById(dm.roomId, { name: "Testeur" });
  fx = {};
  hero.onMessage("fx", (m: any) => { const k = m.t === "heal" && m.src ? `heal:${m.src}` : m.t; fx[k] = (fx[k] ?? 0) + 1; });
  dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
  dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
  await sleep(300); dm.send("start"); await sleep(500);
  feats = [...dm.state.features.values()];
} while (feats.length < 6 + ROOMS.lever.count && ++tries < 6);
const s = dm.state;
const kinds = feats.filter((f) => f.kind !== "lever").map((f) => f.kind).sort().join(", ");
check(`le donjon contient les six salles spéciales (${kinds}, ${tries + 1} carte(s) générée(s))`, kinds === "altar, forge, fountain, library, prison, treasure");
check(`et ${ROOMS.lever.count} leviers`, feats.filter((f) => f.kind === "lever").length === ROOMS.lever.count);
const F = feats.find((f) => f.kind === "fountain"), A = feats.find((f) => f.kind === "altar"), T = feats.find((f) => f.kind === "treasure");
const inRect = (x: number, y: number, f: any) => x >= f.rx * 32 && x < (f.rx + f.rw) * 32 && y >= f.ry * 32 && y < (f.ry + f.rh) * 32;
const chests = [...s.pickups.values()].filter((p: any) => p.kind === "chest_gold" && inRect(p.x, p.y, T));
check(`salle au trésor : ${chests.length} coffres dorés`, chests.length === ROOMS.treasure.chests);
dm.send("ready"); await sleep(600);
const guards = [...s.monsters.values()].filter((m: any) => Math.hypot(m.x - T.x, m.y - T.y) < 4 * 32);
check(`salle au trésor gardée (${guards.map((g: any) => g.kind).join(", ")})`, guards.length >= ROOMS.treasure.guards.length);
const P = feats.find((f) => f.kind === "prison");
const jailers = [...s.monsters.values()].filter((m: any) => Math.hypot(m.x - P.x, m.y - P.y) < 4 * 32);
check(`prison gardée (${jailers.map((g: any) => g.kind).join(", ")})`, jailers.length >= ROOMS.prison.guards.length);
dm.send("test", { clear: true });   // on retire les gardiens pour tester les salles au calme
await sleep(200);
const me = () => s.players.get(hero.sessionId);

// Fontaine : soigne un héros blessé, et se vide
const v0 = F.v;
dm.send("test", { heroHp: 20, tp: { x: F.x + 20, y: F.y + 10 } });
await sleep(2000);
dm.send("test", { tp: { x: F.x + 20, y: F.y + 10 } });
check(`la fontaine soigne (PV 20 → ${Math.round(me().hp)}, effet ${fx["heal:fountain"] ?? 0})`, me().hp > 30 && (fx["heal:fountain"] ?? 0) > 0);
check(`la fontaine se vide (${Math.round(v0)} → ${Math.round(F.v)})`, F.v < v0);

// Autel : pacte après 1 s sur place → dégâts ×1,25, malédiction
const mult0 = me().dmgMult;
const t = Date.now();
while (Date.now() - t < 2500 && !fx.pact) { dm.send("test", { tp: { x: A.x, y: A.y + 6 }, heroHp: 999 }); await sleep(100); }
await sleep(150);   // le message d'effet arrive avant le patch d'état
check(`pacte à l'autel (dégâts ×${(me().dmgMult / mult0).toFixed(2)}, maudit ${me().cursed.toFixed(1)} s)`, (fx.pact ?? 0) === 1 && Math.abs(me().dmgMult / mult0 - ROOMS.altar.dmgMult) < 1e-3 && me().cursed > 0);
check("l'autel est épuisé après usage", A.v === 1);
await sleep(1500);
check("un seul pacte par autel", (fx.pact ?? 0) === 1);

// Maudit : la fontaine ne soigne plus
dm.send("test", { heroHp: 20 });
const hpC = 20;
const t2 = Date.now();
while (Date.now() - t2 < 1500) { dm.send("test", { tp: { x: F.x + 20, y: F.y + 10 } }); await sleep(100); }
check(`maudit : la fontaine ne soigne pas (PV ${hpC} → ${Math.round(me().hp)})`, me().hp <= hpC + 0.5);

// Bibliothèque : 1 s devant le grimoire → sort à 3 charges, une seule fois par héros
const L = feats.find((f) => f.kind === "library");
await sleep(Math.max(0, me().cursed * 1000));
let t3 = Date.now();
while (Date.now() - t3 < 2500 && !fx.read) { dm.send("test", { tp: { x: L.x, y: L.y + 8 }, heroHp: 999 }); await sleep(100); }
await sleep(150);   // le message d'effet arrive avant le patch d'état
check(`bibliothèque : grimoire « ${me().tome} » ×${me().tomeN}`, (fx.read ?? 0) === 1 && me().tome !== "" && me().tomeN === ROOMS.library.charges);
t3 = Date.now();
while (Date.now() - t3 < 1500) { dm.send("test", { tp: { x: L.x, y: L.y + 8 } }); await sleep(100); }
check("bibliothèque : une seule lecture par héros", (fx.read ?? 0) === 1 && (me().usedRooms & 1) === 1);

// Forge : 1,5 s à l'enclume → arme +1
const G = feats.find((f) => f.kind === "forge");
t3 = Date.now();
while (Date.now() - t3 < 3000 && !fx.forge) { dm.send("test", { tp: { x: G.x, y: G.y + 8 }, heroHp: 999 }); await sleep(100); }
await sleep(150);
check(`forge : arme +${me().wl}`, (fx.forge ?? 0) === 1 && me().wl === 1);

// Prison : rester près de la cage libère un chevalier allié qui attaque les monstres
t3 = Date.now();
while (Date.now() - t3 < 4500 && !fx.free) { dm.send("test", { tp: { x: P.x, y: P.y + 30 }, heroHp: 999 }); await sleep(100); }
await sleep(150);
const allyE = [...s.players.entries()].find(([, p]: any) => p.role === "ally") as any;
check(`prison : chevalier libéré (${allyE ? `${allyE[1].name}, ${allyE[1].maxHp} PV` : "aucun"})`, (fx.free ?? 0) === 1 && !!allyE && P.v === 2);
if (allyE) {
  const [aid, ally] = allyE;
  let allyHits = 0;
  hero.onMessage("fx", (m: any) => { if (m.t === "hit" && m.o === aid) allyHits++; });
  dm.send("test", { spawn: { k: "grunt", x: ally.x + 60, y: ally.y } });
  await sleep(3000);
  check(`le chevalier attaque les monstres (${allyHits} coups)`, allyHits > 0);
}

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
