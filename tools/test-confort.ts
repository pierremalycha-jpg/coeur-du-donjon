// Confort de jeu : fil d'événements du Maître (coups de ses pièges, K.O.) et pings d'équipe des héros.
// Usage : serveur lancé avec CDD_TEST=1, puis  npx tsx tools/test-confort.ts [url]
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { TILE } from "../shared/constants";
import { Grid, bfs, tileInRect } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(process.argv[2] ?? "http://localhost:2567");
const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Brann" });
const mate: any = await client.joinById(dm.roomId, { name: "Ysolde" });
const got = { dm: [] as any[], hero: [] as any[], mate: [] as any[] };
const pings = { dm: [] as any[], hero: [] as any[], mate: [] as any[] };
for (const [k, r] of [["dm", dm], ["hero", hero], ["mate", mate]] as const) {
  r.onMessage("feed", (m: any) => got[k].push(m));
  r.onMessage("ping", (m: any) => pings[k].push(m));
  r.onMessage("*", () => {});
}
dm.send("role", { role: "dm" }); dm.send("test", { calm: true });
hero.send("role", { role: "hero" }); mate.send("role", { role: "hero" });
await sleep(300); dm.send("start"); await sleep(500);
const s = dm.state;
const g = Grid.fromString(s.mapW, s.mapH, s.tiles);
const er = { x: s.entranceRoom[0], y: s.entranceRoom[1], w: s.entranceRoom[2], h: s.entranceRoom[3] };
const ex = Math.floor(s.entranceX / TILE), ey = Math.floor(s.entranceY / TILE);
const fromEntrance = bfs(g, [{ tx: ex, ty: ey }]);
let spot = { tx: 0, ty: 0 }, best = 1e9;
for (let ty = 0; ty < g.h; ty++) for (let tx = 0; tx < g.w; tx++) {
  const d = fromEntrance[ty * g.w + tx];
  if (d < 0 || tileInRect(tx, ty, er, 1) || g.tileAt(tx, ty) !== 1) continue;
  if (d < best) { best = d; spot = { tx, ty }; }
}
dm.send("dm", { a: "trap", k: "spikes", x: (spot.tx + 0.5) * TILE, y: (spot.ty + 0.5) * TILE });
await sleep(200);
check("pointes posées", s.traps.size === 1);

// ── Pings : relayés aux héros seulement, filtrés ──
hero.send("ping", { x: s.entranceX, y: s.entranceY, k: "danger" });
await sleep(250);
check("ping reçu par le coéquipier (et par soi)", pings.mate.length === 1 && pings.hero.length === 1 && pings.mate[0].k === "danger" && pings.mate[0].id === hero.sessionId);
check("le Maître ne voit pas les pings", pings.dm.length === 0);
hero.send("ping", { x: s.entranceX, y: s.entranceY, k: "here" });
await sleep(250);
check("deuxième ping trop rapide ignoré", pings.mate.length === 1);
await sleep(600);
hero.send("ping", { x: s.entranceX, y: s.entranceY, k: "boom" });
mate.send("ping", { x: -500, y: -500, k: "here" });
dm.send("ping", { x: s.entranceX, y: s.entranceY, k: "here" });
await sleep(250);
check("genre inconnu, hors carte, ou envoyé par le Maître : ignorés", pings.mate.length === 1);

// ── Le héros marche sur les pointes : le Maître le lit dans son fil ──
dm.send("ready"); await sleep(300);
const to = bfs(g, [spot]);
let seq = 0;
const t0 = Date.now();
while (!got.dm.some((f) => f.k === "hit") && Date.now() - t0 < 15000) {
  const me = s.players.get(hero.sessionId);
  const tx = Math.floor(me.x / TILE), ty = Math.floor(me.y / TILE);
  let bx = tx, by = ty, bv = to[ty * g.w + tx];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    if (dx && dy && (!g.isFloor(tx + dx, ty) || !g.isFloor(tx, ty + dy))) continue;
    const v = to[(ty + dy) * g.w + tx + dx];
    if (v >= 0 && v < bv) { bv = v; bx = tx + dx; by = ty + dy; }
  }
  // arrivé sur la case : on vise son centre
  if (to[ty * g.w + tx] === 0) { bx = spot.tx; by = spot.ty; }
  const mx = (bx + 0.5) * TILE - me.x, my = (by + 0.5) * TILE - me.y, l = Math.hypot(mx, my) || 1;
  hero.send("in", { s: ++seq, mx: l < 3 ? 0 : mx / l, my: l < 3 ? 0 : my / l, d: 0, a: 0, k: 0, r: 0 });
  await sleep(1000 / 60);
}
const hit = got.dm.find((f) => f.k === "hit");
check(`fil du Maître : ${hit ? `${hit.s} → ${hit.n} −${hit.v}` : "rien"}`, !!hit && hit.s === "Pointes" && hit.n === "Brann" && hit.v > 0);
check("la ligne du fil porte le lieu du coup (clic : la caméra y va)", typeof hit?.x === "number" && typeof hit?.y === "number");
check("les héros ne reçoivent pas les coups des pièges", !got.hero.some((f) => f.k === "hit") && !got.mate.some((f) => f.k === "hit"));

// ── K.O. : annoncé à tout le monde ──
dm.send("test", { kill: true });
await sleep(400);
const ko = got.mate.filter((f) => f.k === "ko").map((f) => f.n).sort();
check(`K.O. annoncés à tous (${ko.join(", ")})`, ko.join() === "Brann,Ysolde" && got.dm.filter((f) => f.k === "ko").length === 2);

check("le K.O. porte son lieu", got.dm.filter((f) => f.k === "ko").every((f) => typeof f.x === "number" && typeof f.y === "number"));

// ── Journal de partie : lieux des K.O., leviers, mana pleine (serveur lancé avec CDD_LOG) ──
if (process.env.CDD_LOG) {
  const fs = await import("node:fs");
  const before = fs.existsSync(process.env.CDD_LOG) ? fs.readFileSync(process.env.CDD_LOG, "utf8").split("\n").filter(Boolean).length : 0;
  dm.send("test", { heart: 0 });
  await sleep(800);
  const rows = fs.existsSync(process.env.CDD_LOG) ? fs.readFileSync(process.env.CDD_LOG, "utf8").split("\n").filter(Boolean) : [];
  const j = rows.length > before ? JSON.parse(rows[rows.length - 1]) : null;
  check(`journal : ${j ? `${j.downsAt?.length} K.O. situés, mana pleine ${j.manaFull} s, leviers ${JSON.stringify(j.leverGaps)}` : "aucune ligne écrite"}`,
    !!j && Array.isArray(j.downsAt) && j.downsAt.length >= 2 && j.downsAt.every((d: any[]) => d.length === 4 && typeof d[1] === "number")
    && Array.isArray(j.leverGaps) && typeof j.manaFull === "number" && typeof j.manaFullPct === "number");
} else console.log("(journal non vérifié : lancer le serveur et le test avec CDD_LOG=<fichier>)");

await hero.leave(); await mate.leave(); await dm.leave();
console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
