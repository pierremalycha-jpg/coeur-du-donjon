// Test ciblé : un héros marche sur une trappe, puis un nécromancien incante sans être dérangé.
// Usage (serveur lancé) : npx tsx tools/test-pieges.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { TILE } from "../shared/constants";
import { Grid, bfs, tileInRect } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client(process.argv[2] ?? "http://localhost:2567");
const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: any[] = [];
hero.onMessage("fx", (m: any) => { if (["fall", "pitcreak", "cast", "raise", "respawn"].includes(m.t)) fx.push({ ...m, at: Date.now() }); });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
dm.onMessage("err", (m: any) => console.log("refus MJ :", m.m));
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300); dm.send("start"); await sleep(500);
const s = dm.state;
const g = Grid.fromString(s.mapW, s.mapH, s.tiles);
const er = { x: s.entranceRoom[0], y: s.entranceRoom[1], w: s.entranceRoom[2], h: s.entranceRoom[3] };
const ex = Math.floor(s.entranceX / TILE), ey = Math.floor(s.entranceY / TILE);
const fromEntrance = bfs(g, [{ tx: ex, ty: ey }]);
// case la plus proche de l'entrée où la pose est autorisée → trappe ; une case ~8 plus loin → nécromancien
let pit = { tx: 0, ty: 0 }, best = 1e9;
for (let ty = 0; ty < g.h; ty++) for (let tx = 0; tx < g.w; tx++) {
  const d = fromEntrance[ty * g.w + tx];
  if (d < 0 || tileInRect(tx, ty, er, 1) || g.tileAt(tx, ty) !== 1) continue;   // sol sec : ni eau ni lave
  if (d < best) { best = d; pit = { tx, ty }; }
}
let necro = pit, nd = 1e9;
for (let ty = 0; ty < g.h; ty++) for (let tx = 0; tx < g.w; tx++) {
  const d = fromEntrance[ty * g.w + tx];
  if (d < 0 || tileInRect(tx, ty, er, 1) || g.tileAt(tx, ty) !== 1) continue;   // sol sec : ni eau ni lave
  const k = Math.abs(d - (best + 7));
  if (k < nd) { nd = k; necro = { tx, ty }; }
}
dm.send("dm", { a: "trap", k: "pit", x: (pit.tx + 0.5) * TILE, y: (pit.ty + 0.5) * TILE });
await sleep(200);
console.log("trappe posée :", [...s.traps.values()].map((t: any) => t.kind), "à", best, "cases de l'entrée");
dm.send("ready"); await sleep(300);

// Le héros marche vers la trappe
const toPit = bfs(g, [pit]);
let seq = 0;
const t0 = Date.now();
while (!fx.some((f) => f.t === "fall") && Date.now() - t0 < 15000) {
  const me = s.players.get(hero.sessionId);
  const tx = Math.floor(me.x / TILE), ty = Math.floor(me.y / TILE);
  let bx = tx, by = ty, bv = toPit[ty * g.w + tx];
  // mêmes voisins que le calcul de distances : huit directions, sans couper les angles de mur
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    if (dx && dy && (!g.isFloor(tx + dx, ty) || !g.isFloor(tx, ty + dy))) continue;
    const v = toPit[(ty + dy) * g.w + tx + dx];
    if (v >= 0 && v < bv) { bv = v; bx = tx + dx; by = ty + dy; }
  }
  let mx = (bx + 0.5) * TILE - me.x, my = (by + 0.5) * TILE - me.y;
  const l = Math.hypot(mx, my) || 1;
  hero.send("in", { s: ++seq, mx: mx / l, my: my / l, d: 0, a: 0, k: 0, r: 0 });
  await sleep(1000 / 60);
}
if (!fx.some((f) => f.t === "fall")) { const me = s.players.get(hero.sessionId); const tx = Math.floor(me.x / TILE), ty = Math.floor(me.y / TILE); console.log("BLOQUÉ", s.biome, "pos", me.x.toFixed(1), me.y.toFixed(1), "tuile", tx, ty, "pit", pit, "dist", toPit[ty * g.w + tx]); for (let y = ty - 4; y <= ty + 4; y++) console.log([...Array(11)].map((_, i) => { const x = tx - 5 + i; return x === pit.tx && y === pit.ty ? "P" : x === tx && y === ty ? "@" : "#.~^"[g.tileAt(x, y)]; }).join("")); process.exit(1); }
const fall = fx.find((f) => f.t === "fall");
await sleep(300);   // l'état arrive juste après le message d'effet
const me = s.players.get(hero.sessionId);
console.log("chute :", !!fall, "| PV", Math.round(me.hp), "/", me.maxHp, "| distance à l'entrée après chute", Math.round(Math.hypot(me.x - s.entranceX, me.y - s.entranceY)));
await sleep(1000);
console.log("trappe supprimée après usage :", s.traps.size === 0);

// Nécromancien : le héros reste immobile sans attaquer
await sleep(2000);
dm.send("dm", { a: "spawn", k: "necro", x: (necro.tx + 0.5) * TILE, y: (necro.ty + 0.5) * TILE });
const t1 = Date.now();
while (!fx.some((f) => f.t === "raise") && Date.now() - t1 < 20000) {
  hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 0, k: 0, r: 0 });
  await sleep(1000 / 60);
}
await sleep(300);
const monsters = [...s.monsters.values()].map((m: any) => m.kind);
console.log("incantation :", fx.some((f) => f.t === "cast"), "| squelette relevé :", fx.some((f) => f.t === "raise"), "| monstres :", monsters.join(","));
await hero.leave(); await dm.leave();
process.exit(0);
