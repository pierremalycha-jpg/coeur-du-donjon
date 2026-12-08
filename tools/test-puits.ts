// Test du 08/12 : puits de mana (gobelins porteurs) et niveaux des unités du Maître (1 à 5).
// Usage : CDD_TEST=1 npm start (CDD_SPEED=4 conseillé), puis  npx tsx tools/test-puits.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { MONSTERS, UNIT_LV, WELL, unitHp } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
hero.onMessage("stats", () => {}); hero.onMessage("err", () => {}); dm.onMessage("stats", () => {});
const s = dm.state;
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
await sleep(300);
hero.send("rdy", { on: true }); dm.send("rdy", { on: true });
const t0 = Date.now(); while (s.phase !== "prep" && Date.now() - t0 < 8000) await sleep(100);

const wells = () => [...s.features.entries()].filter(([, f]: any) => f.kind === "well") as [string, any][];
check(`puits sur la carte (1 héros) : ${wells().length}`, wells().length === WELL.count[0]);
const heartD = wells().map(([, f]) => Math.round(Math.hypot(f.x - s.heart.x, f.y - s.heart.y) / 32));
check(`puits loin du cœur (${heartD.join(", ")} cases à vol d'oiseau)`, heartD.every((d) => d >= 6));
const natives = [...s.monsters.values()].filter((m: any) => m.kind === "grunt" || m.kind === "archer");

// ── Exploitation en préparation : or ──
const [wid, w] = wells()[0];
const g0 = s.gold;
dm.send("dm", { a: "well", id: wid, x: w.x, y: w.y }); await sleep(200);
check(`puits exploité en préparation (or ${g0} → ${s.gold})`, w.v === 1 && s.gold === g0 - WELL.prepCost);
dm.send("dm", { a: "well", id: wid, x: w.x, y: w.y }); await sleep(200);
check(`deuxième clic refusé (« ${errs.at(-1)} »)`, /déjà/.test(errs.at(-1) ?? "") && s.gold === g0 - WELL.prepCost);

dm.send("ready"); await sleep(500);
check(`partie lancée (${s.phase})`, s.phase === "run");
const natLv = [...s.monsters.values()].filter((m: any) => (m.kind === "grunt" || m.kind === "archer")).map((m: any) => m.lv);
check(`habitants sans niveau (${natLv.length} : ${[...new Set(natLv)].join()})`, natLv.length > 0 && natLv.every((l) => l === 0));
void natives;
// héros à l'entrée, loin de tout ; on vide le donjon pour suivre les porteurs
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY }, clear: true, time: 600 }); await sleep((WELL.respawn / 4 + 2) * 1000);
const gobs = () => [...s.monsters.values()].filter((m: any) => m.kind === "goblin");
check(`porteurs sortis du cœur : ${gobs().length}`, gobs().length === WELL.goblins);

// ── Un voyage complet : puiser puis verser au cœur ──
let filled = false, t = Date.now();
while (Date.now() - t < 90000 && !(fx.welldrop ?? 0)) {
  if (gobs().some((g: any) => g.load)) filled = true;
  dm.send("test", { tp: { x: s.entranceX, y: s.entranceY }, heroHp: 999 });
  await sleep(250);
}
check(`un porteur a puisé (vu chargé : ${filled}, ${fx.gobfill ?? 0} fois) puis versé sa mana au cœur (${fx.welldrop ?? 0} fois, ${((Date.now() - t) / 1000 * 4).toFixed(0)} s de jeu)`, (fx.gobfill ?? 0) > 0 && (fx.welldrop ?? 0) > 0);

// ── Exploitation en partie : mana ──
const [wid2, w2] = wells()[1];
dm.send("test", { mana: 120 }); await sleep(100);
dm.send("dm", { a: "well", id: wid2, x: w2.x, y: w2.y }); await sleep(2500);
check(`deuxième puits exploité en partie (mana ${Math.round(s.mana)}, alerte héros ${fx.wellon ?? 0})`, w2.v === 1 && (fx.wellon ?? 0) >= 1);

// ── Les porteurs abattus sont remplacés ──
const before = gobs().length;
dm.send("test", { hitMons: 999 }); await sleep(400);
check(`porteurs abattus (${before} → ${gobs().length})`, before >= 2 && gobs().length === 0);
await sleep((WELL.respawn / 4 + 3) * 1000);
check(`porteurs remplacés après ${WELL.respawn} s (jeu ×4) : ${gobs().length}`, gobs().length >= 2);

// ── Niveaux des unités ──
dm.send("test", { spawn: { k: "grunt", x: s.heart.x + 64, y: s.heart.y } }); await sleep(200);
const g1 = [...s.monsters.values()].find((m: any) => m.kind === "grunt" && m.lv > 0 && Math.hypot(m.x - (s.heart.x + 64), m.y - s.heart.y) < 40) as any;
check(`squelette niveau 1 (${g1?.lv}, PV ${g1?.maxHp})`, g1?.lv === 1);
const hp1 = g1.maxHp;
dm.send("test", { mana: 10 }); await sleep(100);
dm.send("shop", { k: "unit", id: "grunt" }); await sleep(200);
check(`pas assez de mana : refusé (« ${errs.at(-1)} »)`, /mana/.test(errs.at(-1) ?? "") && (s.rg.units.get("grunt") ?? 1) === 1);
dm.send("test", { mana: 120 }); await sleep(100);
dm.send("shop", { k: "unit", id: "grunt" }); await sleep(200);
check(`squelettes niveau 2 (mana ${Math.round(s.mana)}), celui en jeu suit (PV ${hp1} → ${g1.maxHp})`,
  s.rg.units.get("grunt") === 2 && g1.lv === 2 && Math.abs(g1.maxHp - Math.round(hp1 * unitHp(2))) <= 1 && s.mana >= 120 - UNIT_LV.cost[2] && s.mana < 120 - UNIT_LV.cost[2] + 8 && (fx.unitup ?? 0) === 1);
for (let lv = 3; lv <= UNIT_LV.max; lv++) { dm.send("test", { mana: 150 }); await sleep(80); dm.send("shop", { k: "unit", id: "grunt" }); await sleep(150); }
check(`squelettes niveau 5 (${s.rg.units.get("grunt")}), PV ${g1.maxHp} (×${(g1.maxHp / hp1).toFixed(2)})`, s.rg.units.get("grunt") === 5 && Math.abs(g1.maxHp / hp1 - 2) < 0.1);
dm.send("test", { mana: 150 }); await sleep(80); dm.send("shop", { k: "unit", id: "grunt" }); await sleep(150);
check(`niveau 6 refusé (« ${errs.at(-1)} »)`, /maximum/.test(errs.at(-1) ?? "") && s.rg.units.get("grunt") === 5);
dm.send("test", { spawn: { k: "grunt", x: s.heart.x - 64, y: s.heart.y } }); await sleep(200);
const fresh = [...s.monsters.values()].filter((m: any) => m.kind === "grunt" && Math.hypot(m.x - (s.heart.x - 64), m.y - s.heart.y) < 40) as any[];
check(`nouveau squelette au niveau 5 (PV ${fresh[0]?.maxHp}, base ${MONSTERS.grunt.hp})`, fresh.length >= 1 && fresh[0].lv === 5);
check(`les archers restent au niveau 1`, (s.rg.units.get("archer") ?? 1) === 1);
dm.send("shop", { k: "unit", id: "lair" }); await sleep(150);
check("espèce inconnue ignorée", !s.rg.units.has("lair"));

console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
