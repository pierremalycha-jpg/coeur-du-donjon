// Test des salles spéciales : fontaine, autel, trésor, forge (bibliothèque et prison retirées par la vision du 07/12).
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
} while (feats.length < 4 + ROOMS.lever.count && ++tries < 6);
const s = dm.state;
const kinds = feats.filter((f) => f.kind !== "lever").map((f) => f.kind).sort().join(", ");
check(`le donjon contient les quatre salles spéciales (${kinds}, ${tries + 1} carte(s) générée(s))`, kinds === "altar, forge, fountain, treasure");
check(`et ${ROOMS.lever.count} leviers`, feats.filter((f) => f.kind === "lever").length === ROOMS.lever.count);
const F = feats.find((f) => f.kind === "fountain"), A = feats.find((f) => f.kind === "altar"), T = feats.find((f) => f.kind === "treasure");
const inRect = (x: number, y: number, f: any) => x >= f.rx * 32 && x < (f.rx + f.rw) * 32 && y >= f.ry * 32 && y < (f.ry + f.rh) * 32;
const chests = [...s.pickups.values()].filter((p: any) => p.kind === "chest_gold" && inRect(p.x, p.y, T));
check(`salle au trésor : ${chests.length} coffres dorés`, chests.length === ROOMS.treasure.chests);
dm.send("ready"); await sleep(600);
const guards = [...s.monsters.values()].filter((m: any) => Math.hypot(m.x - T.x, m.y - T.y) < 4 * 32);
check(`salle au trésor gardée (${guards.map((g: any) => g.kind).join(", ")})`, guards.length >= ROOMS.treasure.guards.length);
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

let t3 = Date.now();
// Forge : 1,5 s à l'enclume → les affixes de l'arme sont relancés (jamais en baisse) et l'arme gagne +1
const G = feats.find((f) => f.kind === "forge");
await sleep(Math.max(0, me().cursed * 1000));
dm.send("test", { gear: 1 }); await sleep(200);
const w0 = JSON.parse(me().gear[0] || "null");
check(`arme magique équipée (${w0 ? w0.a.map((a: any) => a.join(" ")).join(", ") : "aucune"})`, !!w0 && w0.r === 1);
t3 = Date.now();
while (Date.now() - t3 < 3000 && !fx.forge) { dm.send("test", { tp: { x: G.x, y: G.y + 8 }, heroHp: 999 }); await sleep(100); }
await sleep(150);
const w1 = JSON.parse(me().gear[0] || "null");
check(`forge : arme +${me().wl}, affixes ${w1 ? w1.a.map((a: any) => a[1]).join("/") : "?"} (avant ${w0 ? w0.a.map((a: any) => a[1]).join("/") : "?"})`,
  (fx.forge ?? 0) === 1 && me().wl === 1 && !!w1 && w1.a.every((a: any, i: number) => a[1] >= w0.a[i][1]));
check("l'ancienne arme ne reste pas au sol", ![...s.pickups.values()].some((p: any) => p.kind === "item"));

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
