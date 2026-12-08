// Test de la progression du Maître (XP, niveaux, talents), de sa main (pièges déplacés, gifle) et de l'incarnation du boss.
// Usage : lancer le serveur avec CDD_TEST=1, puis  npx tsx tools/test-maitre.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { DM_PROG, DM_T, ELITE, GAME, HAND, MONSTERS, MST, TILE, dmXpForLevel, hourglassCut, isBoss, paceOf } from "../shared/constants";
import { Grid, tileInRect } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {};
const errs: string[] = [];
dm.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
hero.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300); dm.send("start"); await sleep(500);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 200 });
await sleep(200);
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const er = s.entranceRoom, entrance = { x: er[0], y: er[1], w: er[2], h: er[3] };
const hx = me().x, hy = me().y;
// Une case libre loin du héros et du cœur, hors de l'entrée (pour les invocations du Maître)
let far = { x: 0, y: 0 };
for (let ty = 2; ty < s.mapH - 2 && !far.x; ty++) for (let tx = 2; tx < s.mapW - 2; tx++) {
  const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
  if (grid.circleHitsWall(x, y, 22) || tileInRect(tx, ty, entrance, 1) || grid.tiles[ty * grid.w + tx] !== 1) continue;   // sol sec (ni eau ni lave)
  if (Math.hypot(x - hx, y - hy) < 16 * TILE || Math.hypot(x - s.heart.x, y - s.heart.y) < 4 * TILE) continue;
  far = { x, y }; break;
}
// Une deuxième case libre, à quelques cases de la première (pour y déplacer un piège)
let far2 = { x: 0, y: 0 };
for (let ty = 2; ty < s.mapH - 2 && !far2.x; ty++) for (let tx = 2; tx < s.mapW - 2; tx++) {
  const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
  if (grid.circleHitsWall(x, y, 22) || tileInRect(tx, ty, entrance, 1) || grid.tiles[ty * grid.w + tx] !== 1) continue;   // sol sec (ni eau ni lave)
  if (Math.hypot(x - hx, y - hy) < 16 * TILE || Math.hypot(x - s.heart.x, y - s.heart.y) < 4 * TILE) continue;
  const d = Math.hypot(x - far.x, y - far.y);
  if (d < 2 * TILE || d > 8 * TILE) continue;
  far2 = { x, y }; break;
}

// ── XP et niveaux ──
check(`niveau de départ 1 (${s.dmXpNext} XP pour le niveau 2)`, s.dmLevel === 1 && s.dmXpNext === dmXpForLevel(1));
dm.send("test", { dmxp: dmXpForLevel(1) + 5 });
await sleep(250);
// 08/12 : un niveau donne de l'or au marchand des ombres (plus de tirage de 3 talents)
check(`niveau 2 atteint, +100 or au marchand (${s.gold})`, s.dmLevel === 2 && s.gold >= 100 && (fx.dmlvl ?? 0) === 1);
const c0 = "flux";
hero.send("shop", { k: "talent", id: c0 });
await sleep(150);
check("un héros ne peut pas acheter au marchand", (s.dmTalents.get(c0) ?? 0) === 0);
dm.send("shop", { k: "talent", id: c0 });
await sleep(250);
check(`talent acheté : ${c0}`, (s.dmTalents.get(c0) ?? 0) === 1 && (fx.talent ?? 0) === 1);

// ── Talents ──
const mm0 = s.manaMax;
dm.send("test", { talent: "reserves" }); await sleep(200);
check(`Réserves abyssales : mana max ${mm0} → ${s.manaMax}`, s.manaMax === mm0 + 30);

dm.send("test", { talent: "thrift" }); await sleep(150);
dm.send("test", { mana: 100 }); await sleep(100);
const m0 = s.mana;
dm.send("dm", { a: "spawn", k: "archer", x: far.x, y: far.y });
await sleep(150);
const paid = m0 - s.mana, want = Math.round(MONSTERS.archer.cost * DM_T.cost(s.dmTalents));
check(`Pacte d'avarice : archer à ${want} mana au lieu de ${MONSTERS.archer.cost} (payé ≈ ${paid.toFixed(1)})`, Math.abs(paid - want) < 1.5);

dm.send("test", { talent: "horde" }); dm.send("test", { talent: "elite" }); dm.send("test", { talent: "elite" });
await sleep(200);
dm.send("test", { clear: true, mana: 9999 }); await sleep(150);
for (let i = 0; i < 12; i++) dm.send("dm", { a: "spawn", k: "grunt", x: far.x + (i % 4) * 4 - 6, y: far.y + Math.floor(i / 4) * 4 - 4 });
await sleep(300);
const grunts = [...s.monsters.values()].filter((m: any) => m.kind === "grunt");
const base = Math.round(MONSTERS.grunt.hp * DM_T.monHp(s.dmTalents) * (s.doctrine === "necro" ? 0.9 : 1));   // Nécromant : PV −10 %
const elites = grunts.filter((m: any) => m.elite);
check(`Horde aguerrie : sbire à ${base} PV au lieu de ${MONSTERS.grunt.hp}`, grunts.some((m: any) => !m.elite && m.maxHp === base));
check(`Élites : ${elites.length}/12 sbires d'élite (PV ×${ELITE.hp})`, elites.length > 0 && elites.every((m: any) => m.maxHp === Math.round(base * ELITE.hp)) && (fx.elite ?? 0) === elites.length);

// ── Main du Maître : déplacer un piège, gifler un monstre ──
dm.send("test", { clear: true, mana: 120 }); await sleep(150);
const trapsAt = (p: { x: number; y: number }) => [...s.traps.entries()].filter(([, t]: any) => Math.hypot(t.x - p.x, t.y - p.y) < TILE * 0.6) as [string, any][];
dm.send("dm", { a: "trap", k: "spikes", x: far.x, y: far.y }); await sleep(200);
const [tid] = trapsAt(far)[0] ?? [""];
const nTraps = s.traps.size, mv0 = s.mana;
dm.send("dm", { a: "move", id: tid, x: far2.x, y: far2.y }); await sleep(200);
const movedTrap = trapsAt(far2)[0]?.[1];
check(`la main déplace un piège (${nTraps} → ${s.traps.size} pièges, coût ≈ ${(mv0 - s.mana).toFixed(1)} mana)`,
  !!tid && !!movedTrap && movedTrap.kind === "spikes" && trapsAt(far).length === 0 && s.traps.size === nTraps
  && (fx.trapMove ?? 0) === 1 && mv0 - s.mana > HAND.moveCost - 2 && mv0 - s.mana < HAND.moveCost + 0.5);
dm.send("dm", { a: "trap", k: "pit", x: far.x, y: far.y }); await sleep(200);
const [tid2] = trapsAt(far)[0] ?? [""];
dm.send("dm", { a: "move", id: tid2, x: far2.x, y: far2.y }); await sleep(200);
check(`déplacement refusé sur une case déjà piégée (« ${errs.at(-1)} »)`, /déjà un piège/.test(errs.at(-1) ?? "") && trapsAt(far).length === 1 && trapsAt(far2).length === 1);
hero.send("dm", { a: "move", id: tid2, x: far.x + TILE, y: far.y }); await sleep(150);
check("un héros ne peut pas déplacer les pièges", trapsAt(far).length === 1);
dm.send("test", { spawn: { k: "brute", x: far.x, y: far.y } }); await sleep(200);
const [bid, brute] = ([...s.monsters.entries()].find(([, m]: any) => m.kind === "brute") ?? ["", null]) as [string, any];
const bhp = brute?.hp ?? 0;
dm.send("dm", { a: "slap", id: bid, x: far.x, y: far.y }); await sleep(200);
check(`gifle : frénésie ${brute?.haste.toFixed(1)} s, PV ${bhp} → ${brute?.hp}`,
  !!brute && brute.haste > HAND.slapHaste - 1 && Math.abs(bhp - brute.hp - Math.round(brute.maxHp * HAND.slapHp)) <= 1 && (fx.slap ?? 0) === 1);
dm.send("dm", { a: "slap", id: bid, x: far.x, y: far.y }); await sleep(150);
check(`deuxième gifle refusée pendant la frénésie (« ${errs.at(-1)} »)`, /aussi vite/.test(errs.at(-1) ?? "") && (fx.slap ?? 0) === 1);

// ── XP gagnée en blessant les héros ──
dm.send("test", { clear: true, heroHp: 999 }); await sleep(150);
const xp0 = s.dmXp, lv0 = s.dmLevel;
dm.send("test", { spawn: { k: "brute", x: me().x + 30, y: me().y } });
await sleep(2500);
const lost = me().maxHp - me().hp;
const xpGain = (s.dmLevel - lv0) * 1000 + s.dmXp - xp0;
check(`XP du Maître quand un héros est blessé (−${Math.round(lost)} PV → +${Math.round(xpGain)} XP)`, lost > 0 && xpGain >= (lost * DM_PROG.xpDmg) / paceOf(s.runTime) - 1);
dm.send("test", { clear: true, heroHp: 999 }); await sleep(100);

// ── Incarnation ──
dm.send("possess", { on: true }); await sleep(200);
check(`incarnation refusée tant que le boss dort (« ${errs.at(-1)} »)`, !s.possessed && /dort/.test(errs.at(-1) ?? ""));
dm.send("test", { tp: { x: far.x, y: far.y } });
dm.send("test", { wake: true }); await sleep(400);
const boss = () => [...s.monsters.values()].find((m: any) => isBoss(m.kind)) as any;
const hp0 = boss().maxHp;
dm.send("test", { talent: "colossus" }); await sleep(200);
check(`Boss colossal : PV max ${hp0} → ${boss().maxHp}`, Math.abs(boss().maxHp - hp0 * 1.2) <= 1);
const bossId = [...s.monsters.entries()].find(([, m]: any) => isBoss(m.kind))?.[0];
dm.send("dm", { a: "slap", id: bossId, x: boss().x, y: boss().y }); await sleep(150);
check(`on ne gifle pas son boss (« ${errs.at(-1)} »)`, /boss/.test(errs.at(-1) ?? "") && boss().haste === 0);
dm.send("possess", { on: true }); await sleep(200);
check("le Maître incarne son boss", s.possessed && (fx.possess ?? 0) === 1);
await sleep(1500);   // fin du réveil
let moved = 0;
for (const [mx, my] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
  const b = boss(), x0 = b.x, y0 = b.y;
  for (let i = 0; i < 25; i++) { dm.send("bin", { mx, my, a: 0, r: Math.atan2(my, mx) }); await sleep(33); }
  moved = Math.max(moved, Math.hypot(boss().x - x0, boss().y - y0));
  if (moved > 40) break;
}
check(`le boss incarné se déplace aux touches (${Math.round(moved)} px)`, moved > 40);
dm.send("bin", { mx: 0, my: 0, a: 0, r: 0 }); await sleep(300);
const bw = fx.bossWind ?? 0;
let st = -1;
for (let i = 0; i < 10 && st !== MST.WINDUP; i++) { dm.send("bin", { mx: 0, my: 0, a: 1, r: 0.5 }); await sleep(40); st = boss().st; }
check("clic : le boss incarné frappe", st === MST.WINDUP && (fx.bossWind ?? 0) > bw);
await sleep(1500);
const bx = boss().x, by = boss().y;
await sleep(1200);   // sans entrée, le boss incarné reste immobile (l'IA est coupée)
check("sans entrée, le boss incarné ne bouge plus", Math.hypot(boss().x - bx, boss().y - by) < 4);
dm.send("possess", { on: false }); await sleep(200);
check("le Maître relâche son boss", !s.possessed);

// ── Sablier noir ──
const t0 = s.timer;

// Sablier noir retiré (vision du 07/12)

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
