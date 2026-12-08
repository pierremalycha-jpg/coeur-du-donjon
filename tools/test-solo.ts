// Mode solo : un Maître seul crée une partie contre des héros-bots pilotés par le serveur.
// Usage : npx tsx tools/test-solo.ts [url] [nombre de bots] [secondes]
// Vérifie que les bots rejoignent l'équipe, explorent, ouvrent des coffres, actionnent les leviers.
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";

const url = process.argv[2] ?? "http://localhost:2567";
const n = Number(process.argv[3] ?? 3);
const secs = Number(process.argv[4] ?? 150);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const client = new Client(url);
const dm: any = await client.create("dungeon", { name: "Maître solo", solo: n });
const fx: Record<string, number> = {};
dm.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("err", (m: any) => console.log("err", m));
await sleep(400);
const s = dm.state;
const me = s.players.get(dm.sessionId);
const bots = [...s.players.values()].filter((p: any) => p.bot);
check(`le joueur est Maître (${me?.role})`, me?.role === "dm");
check(`${n} héros-bots dans l'équipe (${bots.map((b: any) => b.name).join(", ")})`, bots.length === n && bots.every((b: any) => b.role === "hero"));
dm.send("start");
await sleep(500);
check(`partie en préparation (${s.phase})`, s.phase === "prep");
const chestsLeft = () => [...s.pickups.values()].filter((p: any) => p.kind.startsWith("chest")).length;
const chests0 = chestsLeft();
dm.send("ready");
await sleep(300);
const start = { x: 0, y: 0 };
bots.forEach((b: any) => { start.x += b.x / bots.length; start.y += b.y / bots.length; });
let maxD = 0;
const t0 = Date.now();
while (s.phase === "run" && Date.now() - t0 < secs * 1000) {
  await sleep(1000);
  for (const b of bots as any[]) maxD = Math.max(maxD, Math.hypot(b.x - start.x, b.y - start.y));
  if (Math.round((Date.now() - t0) / 1000) % 15 === 0) {
    const levers = [...s.features.values()].filter((f: any) => f.kind === "lever");
    console.log(`t=${Math.round(s.runTime - s.timer)}s cœur=${Math.round(s.heart.hp)}/${s.heart.maxHp} leviers ${levers.filter((f: any) => f.v >= 2).length}/${levers.length} coffres restants ${chestsLeft()}/${chests0} · clés ${s.rg.keys} · portes ${levers.filter((f: any) => f.lock).length} · coffres à clé ${[...s.pickups.values()].filter((p: any) => p.kind === "chest_key").length} | `
      + bots.map((b: any) => `${b.cls} niv${b.level} ${Math.round(b.hp)}PV${b.alive ? "" : " KO"}`).join(" · "));
  }
}
const chests1 = chestsLeft();
check(`les bots se sont éloignés de l'entrée (${Math.round(maxD)} px)`, maxD > 600);
check(`des coffres ont été ouverts (${chests0 - chests1})`, chests1 < chests0);
check(`au moins un levier actionné (${fx.lever ?? 0})`, (fx.lever ?? 0) > 0);
console.log("fin : phase", s.phase, "gagnant", s.winner || "—", "| fx", JSON.stringify({ lever: fx.lever, gates: fx.gates, item: fx.item, down: fx.down }));
await dm.leave();
process.exit(ok ? 0 : 1);
