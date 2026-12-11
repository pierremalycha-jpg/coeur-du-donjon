// Test du 11/12 : menace (monstres qui suivent le niveau des héros, cœur endurci, attente de réapparition, traque).
// Usage : CDD_TEST=1 CDD_SPEED=4 npm start, puis  npx tsx tools/test-menace.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { THREAT, heartArmor, respawnFor, threatHp } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const feeds: any[] = [];
for (const r of [dm, hero]) { r.onMessage("fx", () => {}); r.onMessage("err", () => {}); r.onMessage("stats", () => {}); r.onMessage("mimics", () => {}); }
hero.onMessage("feed", (m: any) => feeds.push(m)); dm.onMessage("feed", () => {});
const s = dm.state;
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" });
await sleep(300);
hero.send("rdy", { on: true }); dm.send("rdy", { on: true });
let t0 = Date.now(); while (s.phase !== "prep" && Date.now() - t0 < 8000) await sleep(100);
dm.send("ready"); await sleep(500);
check(`partie lancée (${s.phase})`, s.phase === "run");
const me = () => [...s.players.values()].find((p: any) => p.role === "hero");

// ── Les monstres en jeu suivent le niveau des héros ──
dm.send("test", { spawn: { k: "grunt", x: s.entranceX + 400, y: s.entranceY }, time: 900 }); await sleep(300);
const grunts = () => [...s.monsters.entries()].filter(([, m]: any) => m.kind === "grunt") as [string, any][];
const before = new Map(grunts().map(([id, m]) => [id, m.maxHp]));
dm.send("test", { heroXp: 4000 }); await sleep(600);
const lv = me().level;
const ratios = grunts().filter(([id]) => before.has(id)).map(([id, m]) => m.maxHp / before.get(id)!);
const want = threatHp(lv);
check(`héros niveau ${lv} : PV des squelettes ×${ratios[0]?.toFixed(2)} (attendu ×${want.toFixed(2)})`, ratios.length > 0 && ratios.every((r) => Math.abs(r - want) < 0.05));

// ── Le cœur encaisse moins ──
dm.send("test", { gates: true }); await sleep(300);
const h0 = s.heart.hp;
dm.send("test", { heart: h0 - 1000 }); await sleep(300);
const took = h0 - s.heart.hp, wantT = 1000 / heartArmor(lv);
check(`1000 dégâts au cœur → ${Math.round(took)} encaissés (attendu ${Math.round(wantT)})`, Math.abs(took - wantT) < 5);

// ── Attente de réapparition selon le niveau ──
dm.send("test", { kill: true }); await sleep(150);
const r = me().respawn;
check(`mort au niveau ${lv} : attente ${r.toFixed(1)} s (attendu ≈ ${respawnFor(lv)} s, max ${THREAT.respawnMax})`, !me().alive && r > respawnFor(lv) - 1 && r <= THREAT.respawnMax);
t0 = Date.now(); while (!me().alive && Date.now() - t0 < 10000) await sleep(100);

// ── Traque : mana pleine → une meute part chasser ──
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } });
t0 = Date.now();
while (!feeds.some((f) => f.k === "hunt") && Date.now() - t0 < 30000) { dm.send("test", { mana: 999, heroHp: 9999 }); await sleep(500); }
const h = feeds.find((f) => f.k === "hunt");
check(`traque lâchée sur ${h?.n} (${h?.v} monstres, ${((Date.now() - t0) / 1000).toFixed(1)} s réelles)`, !!h && h.v >= 3);
dm.leave(); hero.leave();
console.log(ok ? "\nTout est bon." : "\nDes échecs.");
process.exit(ok ? 0 : 1);
