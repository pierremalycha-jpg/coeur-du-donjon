// Test de l'étape 1 de la vision du 07/12 : préparation, épargne, XP, levier (perk, mana, réapparition),
// butin (coffre, objet au sol, équipement par F), orbe de vie, proie marquée, incarnation du boss seul, journal.
// Usage : CDD_TEST=1 CDD_LOG=/tmp/cdd-journal.jsonl npm start, puis  npx tsx tools/test-vision.ts
import fs from "node:fs";
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GAME, HERO, ROOMS, TILE, xpForLevel } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
hero.onMessage("stats", () => {});
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300); dm.send("start"); await sleep(500);
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
check(`préparation de ${GAME.prepTime} s (${Math.round(s.timer)} s)`, Math.abs(s.timer - GAME.prepTime) < 2);
check(`XP du niveau 2 : ${me().xpNext}`, me().xpNext === xpForLevel(1) && xpForLevel(1) === HERO.xpBase);
const gold = s.gold, mana0 = s.mana;
dm.send("ready"); await sleep(500);
check(`or épargné → mana (${gold} or, mana ${Math.round(mana0)} → ${Math.round(s.mana)})`, s.gold === 0 && s.mana > mana0);
dm.send("test", { clear: true, time: 300 }); await sleep(200);

// Levier : perk pour tous, mana de reconstruction, réapparition au levier
const lever = [...s.features.values()].find((f: any) => f.kind === "lever");
const picks0 = me().picks;
dm.send("test", { mana: 0 }); await sleep(100);
let t = Date.now();
while (Date.now() - t < 4000 && lever.v < 2) { dm.send("test", { tp: { x: lever.x, y: lever.y + 10 }, heroHp: 999 }); await sleep(100); }
await sleep(200);
check(`levier actionné → +${me().picks - picks0} choix d'amélioration`, lever.v === 2 && me().picks === picks0 + HERO.leverPerk);
check(`levier perdu → mana de reconstruction (${Math.round(s.mana)})`, s.mana >= GAME.leverRefund * GAME.goldToMana - 1);
dm.send("test", { kill: true }); await sleep(300);
check("héros K.O.", !me().alive);
await sleep(HERO.respawn * 1000 + 800);
check(`réapparition près du levier (${Math.round(Math.hypot(me().x - lever.x, me().y - lever.y) / TILE)} cases)`, me().alive && Math.hypot(me().x - lever.x, me().y - lever.y) < 2 * TILE);

// Butin : un coffre s'ouvre et lâche un objet ; emplacement vide = équipé d'office
const chest = [...s.pickups.entries()].find(([, p]: any) => p.kind === "chest");
if (chest) {
  t = Date.now();
  while (Date.now() - t < 2500 && !fx.open) { dm.send("test", { tp: { x: chest[1].x + 4, y: chest[1].y } }); await sleep(100); }
  await sleep(300);
  check(`coffre ouvert (${fx.open ?? 0}) et objet équipé d'office (${[...me().gear].filter(Boolean).length} emplacement)`, (fx.open ?? 0) >= 1 && [...me().gear].some((g: string) => g));
}
// Emplacement pris : l'objet attend un appui long sur F (message equip), l'ancien tombe au sol
const sp = { x: me().x, y: me().y };
dm.send("test", { gear: 0 }); await sleep(200);
dm.send("test", { drop: 3, x: sp.x + 10, y: sp.y }); await sleep(300);
const item = [...s.pickups.entries()].find(([, p]: any) => p.kind === "item" && JSON.parse(p.data).r === 3);
check("objet légendaire au sol, pas ramassé d'office", !!item && JSON.parse(me().gear[0]).r === 0);
if (item) { hero.send("equip", { id: item[0] }); await sleep(300); }
const w = JSON.parse(me().gear[0] || "null");
check(`légendaire équipé (${w?.leg}) → effet d'arme ${me().weapon}`, !!w && w.r === 3 && me().weapon === w.leg);
check("l'ancienne arme est retombée au sol", [...s.pickups.values()].some((p: any) => p.kind === "item" && JSON.parse(p.data).r === 0));

// Orbe de vie
dm.send("test", { heroHp: 10 }); await sleep(100);
dm.send("test", { orb: { x: me().x + 6, y: me().y } }); await sleep(400);
check(`orbe de vie : PV 10 → ${Math.round(me().hp)}`, me().hp >= 10 + me().maxHp * GAME.orbHeal - 1);

// Incarnation : seul le boss
const n0 = errs.length;
dm.send("test", { spawn: { k: "grunt", x: me().x + 200, y: me().y } }); await sleep(200);
const gid = [...s.monsters.keys()][0];
dm.send("possess", { on: true, id: gid }); await sleep(200);
check(`incarner un monstre ordinaire refusé (${errs[n0] ?? "?"})`, !s.possessed && errs.length > n0);

// Journal
await sleep(200);
dm.send("test", { time: 0.5 }); await sleep(1200);
const file = process.env.CDD_LOG || "/tmp/cdd-journal.jsonl";
const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n") : [];
const last = lines.length ? JSON.parse(lines[lines.length - 1]) : null;
check(`journal de partie écrit (${last ? `${last.winner}, ${last.curve.length} points, leviers ${last.levers}` : "absent"})`, !!last && last.curve.length > 0 && last.levers.length === 1);

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
