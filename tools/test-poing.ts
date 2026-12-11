// Gestes de la main du Maître (11/12) : Poing du ciel (T) et Claque (Y).
// Usage : npx tsx tools/test-poing.ts [url]   (serveur lancé avec CDD_TEST=1)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { FIST, TILE } from "../shared/constants";
import { FLOOR, Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

const dm: any = await client.create("dungeon", { name: "Maître" });
const hero: any = await client.joinById(dm.roomId, { name: "Héros" });
const errs: string[] = [];
const fx: Record<string, any[]> = {};
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
for (const r of [dm, hero]) for (const t of ["stats", "mimics", "renown", "journal", "feed"]) r.onMessage(t, () => {});
hero.onMessage("fx", () => {}); hero.onMessage("err", () => {});
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
await sleep(300);
dm.send("test", { seed: 5 });
dm.send("start"); await sleep(500);
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const T = (tx: number, ty: number) => grid.tiles[ty * grid.w + tx];
const heroP = () => s.players.get(hero.sessionId);
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
let spot: { x: number; y: number } | null = null;
for (let i = 0; i < ent.length && !spot; i++) {
  if (ent[i] < 12) continue;
  const tx = i % grid.w, ty = Math.floor(i / grid.w);
  let good = true;
  for (let dy = -2; dy <= 2 && good; dy++) for (let dx = -2; dx <= 6 && good; dx++) if (T(tx + dx, ty + dy) !== FLOOR) good = false;
  if (good) spot = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
}
check("sol dégagé trouvé", !!spot);
const P = spot!;
let seq = 1;
const pump = setInterval(() => { hero.send("in", { s: seq++, mx: 0, my: 0, d: 0, a: 0, b: 0, r: 0, k: 0 }); }, 1000 / 60);
dm.send("ready"); await sleep(400);
check(`partie lancée (${s.phase})`, s.phase === "run");

// ── Poing du ciel ──
dm.send("test", { tp: P, mana: 200, heroHp: 999 }); await sleep(300);
const hp0 = heroP().hp;
dm.send("dm", { a: "fist", k: "punch", x: P.x + 10, y: P.y });
await sleep(150);
check("annonce du poing envoyée", (fx.punchwarn?.length ?? 0) === 1);
check("mana payé", s.mana <= 200 - FIST.punch.cost + 1);
check(`recharge lancée (${s.rg.cdPunch.toFixed(1)} s)`, s.rg.cdPunch > FIST.punch.cd - 1);
await sleep(FIST.punch.delay * 1000 + 50);
check("le poing s'abat", (fx.punch?.length ?? 0) === 1);
check(`héros touché (${hp0} → ${heroP().hp})`, heroP().hp < hp0);
check(`héros assommé (${heroP().frozen.toFixed(2)} s)`, heroP().frozen > 0.3);
dm.send("dm", { a: "fist", k: "punch", x: P.x, y: P.y });
await sleep(150);
check(`deuxième poing refusé pendant la recharge (« ${errs.at(-1)} »)`, (fx.punchwarn?.length ?? 0) === 1 && !!errs.length);

// ── Claque : projette vers l'est ──
await sleep(1500);
dm.send("test", { tp: P, mana: 200 }); await sleep(400);
const x0 = heroP().x, hp1 = heroP().hp;
dm.send("dm", { a: "fist", k: "smack", x: P.x, y: P.y, dx: 1, dy: 0 });
await sleep(FIST.smack.delay * 1000 + 450);
check("la claque tombe", (fx.smack?.length ?? 0) === 1);
check(`héros giflé (${hp1} → ${heroP().hp})`, heroP().hp < hp1);
check(`héros projeté vers l'est (${Math.round(heroP().x - x0)} px)`, heroP().x - x0 > 40);

// ── Refus : préparation, mur ──
dm.send("dm", { a: "fist", k: "smack", x: 1, y: 1, dx: 1, dy: 0 });
await sleep(150);
check(`claque refusée sur un mur ou en recharge (« ${errs.at(-1)} »)`, (fx.smackwarn?.length ?? 0) === 1);

clearInterval(pump);
await dm.leave(); await hero.leave();
console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
