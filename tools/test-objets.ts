// Test des objets rares (armes à effet, reliques), des sorts de grimoire et des ordres du Maître au boss.
// Usage : lancer le serveur avec CDD_TEST=1, puis  npx tsx tools/test-objets.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { BOSS_ORDERS, GAME, MST, TILE, isBoss } from "../shared/constants";
import { Grid, lineOfSight } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {};
const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
await sleep(300); dm.send("start"); await sleep(500);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 200 });
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
// Une case dégagée avec 4 cases libres à droite (loin du cœur)
let spot = { x: s.entranceX, y: s.entranceY };
for (let ty = 2; ty < s.mapH - 2; ty++) for (let tx = 2; tx < s.mapW - 6; tx++) {
  const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
  if (Math.hypot(x - s.heart.x, y - s.heart.y) < 8 * TILE) continue;
  if (grid.circleHitsWall(x, y, 20) || grid.circleHitsWall(x + 4 * TILE, y, 20) || !lineOfSight(grid, x, y, x + 4 * TILE, y)) continue;
  if (grid.circleHitsWall(x, y - TILE, 14) || grid.circleHitsWall(x, y + TILE, 14)) continue;
  spot = { x, y }; break;
}
let seq = 0;
const input = (o: Partial<{ a: number; k: number; q: number; r: number }>) =>
  hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 0, k: 0, q: 0, r: 0, ...o });
const place = () => dm.send("test", { tp: spot, heroHp: 999 });
const monstersNear = () => [...s.monsters.values()].filter((m: any) => Math.hypot(m.x - spot.x, m.y - spot.y) < 5 * TILE);

// ── Marteau-tonnerre : un coup sur 4 déclenche une chaîne d'éclairs ──
place();
dm.send("test", { give: "thunder" });
for (let i = 0; i < 3; i++) dm.send("test", { spawn: { k: "brute", x: spot.x + 44, y: spot.y + (i - 1) * 30 } });
await sleep(300);
check(`arme rare équipée (${me().weapon})`, me().weapon === "thunder");
for (let i = 0; i < 90 && !fx.zap; i++) { place(); input({ a: 1, r: 0 }); await sleep(16); }
check(`Marteau-tonnerre : chaîne d'éclairs (${fx.zap ?? 0})`, (fx.zap ?? 0) > 0);

// ── Lame ardente : le monstre continue de brûler ──
dm.send("test", { clear: true, give: "flameblade" });
await sleep(100);
dm.send("test", { spawn: { k: "brute", x: spot.x + 40, y: spot.y } });
await sleep(200);
for (let i = 0; i < 8; i++) { place(); input({ a: 1, r: 0 }); await sleep(16); }
await sleep(300);
const br: any = monstersNear()[0];
const hpA = br?.hp ?? 0;
check(`Lame ardente : brûlure (${br ? br.burn.toFixed(1) : "?"} s)`, !!br && br.burn > 0);
await sleep(1200);
check(`la brûlure inflige des dégâts sans frapper (${Math.round(hpA)} → ${Math.round(br?.hp ?? 0)})`, !!br && br.hp < hpA);

// ── Égide : bloque un coup ──
dm.send("test", { clear: true, give: "aegis" });
await sleep(100);
place();
dm.send("test", { spawn: { k: "grunt", x: spot.x + 30, y: spot.y } });
let t = Date.now();
while (Date.now() - t < 4000 && !fx.block) { dm.send("test", { tp: spot }); await sleep(100); }
check(`Égide : coup bloqué (recharge ${me().ward.toFixed(1)} s)`, (fx.block ?? 0) > 0 && me().ward > 0);

// ── Plume de phénix : se relève une fois ──
dm.send("test", { give: "phoenix" });
await sleep(100);
t = Date.now();
while (Date.now() - t < 6000 && !fx.phoenix) { dm.send("test", { tp: spot, heroHp: 1 }); await sleep(100); }
check(`Plume de phénix : renaissance (vivant ${me().alive}, ${Math.round(me().hp)} PV, reliques ${[...me().relics].join(",")})`,
  (fx.phoenix ?? 0) === 1 && me().alive && !me().relics.includes("phoenix"));

// ── Âmes : un héros abattu rend de la mana au Maître ──
dm.send("test", { mana: 0 });
t = Date.now();
while (Date.now() - t < 6000 && !fx.soul) { dm.send("test", { tp: spot, heroHp: 1 }); await sleep(100); }
check(`héros K.O. → mana du Maître (${Math.round(s.mana)})`, (fx.soul ?? 0) > 0 && s.mana >= GAME.soulMana - 1);
while (!me().alive) await sleep(200);

// ── Grimoire : météore, chaîne d'éclairs, bénédiction ──
dm.send("test", { clear: true });
await sleep(100);
for (const tome of ["meteor", "chain", "ward"]) {
  dm.send("test", { tome, spawn: { k: "brute", x: spot.x + 90, y: spot.y } });
  place();
  await sleep(250);
  const before = { ...fx };
  for (let i = 0; i < 20; i++) { place(); input({ q: i === 2 ? 1 : 0, r: 0 }); await sleep(16); }
  await sleep(900);
  const key = tome === "meteor" ? "meteor" : tome === "chain" ? "zap" : "ward";
  check(`grimoire ${tome} : effet « ${key} », charges ${me().tomeN}`, (fx[key] ?? 0) > (before[key] ?? 0) && me().tomeN === 2);
  dm.send("test", { clear: true });
  await sleep(100);
}

// ── Ordres du Maître au boss réveillé ──
dm.send("test", { wake: true, mana: 120 });
await sleep(400);
const boss: any = [...s.monsters.values()].find((m: any) => isBoss(m.kind));
check(`boss réveillé (${boss?.kind})`, !!boss);
if (boss) {
  const O = BOSS_ORDERS[boss.kind as "boss"];
  while (boss.st !== MST.MOVE) await sleep(50);
  const m0 = s.mana;
  dm.send("dm", { a: "order", k: "0", x: boss.x + 120, y: boss.y });
  await sleep(150);
  check(`ordre « ${O[0].name} » : le boss prépare l'attaque (état ${boss.st}, mana ${Math.round(m0)} → ${Math.round(s.mana)})`,
    (boss.st === MST.WINDUP || boss.st === MST.CHARGE || boss.st === MST.RECOVER) && s.mana < m0 && s.cdOrder0 > 0);
  dm.send("dm", { a: "order", k: "0", x: boss.x + 120, y: boss.y });
  await sleep(150);
  check(`ordre en recharge refusé (« ${errs[errs.length - 1]} »)`, /pas encore prêt|déjà en pleine attaque/.test(errs[errs.length - 1] ?? ""));
  while (boss.st !== MST.MOVE) await sleep(50);
  const n0 = s.monsters.size;
  dm.send("dm", { a: "order", k: "2", x: boss.x, y: boss.y });
  await sleep(300);
  check(`ordre « ${O[2].name} » : invocation (${n0} → ${s.monsters.size} monstres)`, s.monsters.size > n0);
  dm.send("test", { mana: 0 });
  await sleep(100);
  while (boss.st !== MST.MOVE) await sleep(50);
  dm.send("dm", { a: "order", k: "1", x: boss.x + 60, y: boss.y });
  await sleep(150);
  check(`ordre sans mana refusé (« ${errs[errs.length - 1]} »)`, errs[errs.length - 1] === "Pas assez de mana.");
}

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
