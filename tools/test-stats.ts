// Statistiques de fin de partie : une partie solo (Maître + héros-bots), puis fin forcée,
// et vérification du message « stats » envoyé à tous.
// Usage (serveur lancé avec CDD_TEST=1) : npx tsx tools/test-stats.ts [url] [secondes de jeu]
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";

const url = process.argv[2] ?? "http://localhost:2567";
const secs = Number(process.argv[3] ?? 60);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const client = new Client(url);
const dm: any = await client.create("dungeon", { name: "Maître stats", solo: 3 });
let stats: any = null;
const errs: string[] = [];
dm.onMessage("stats", (m: any) => { stats = m; });
dm.onMessage("fx", () => {});
dm.onMessage("renown", () => {});
dm.onMessage("err", (m: any) => errs.push(m.m));
await sleep(400);
const s = dm.state;
dm.send("start");
await sleep(600);
// Le Maître pose deux repaires et deux pièges près des coffres (essais jusqu'à ce que ça passe)
const spots = [...s.pickups.values()].filter((p: any) => p.kind !== "potion");
let lairs = 0, traps = 0;
for (const c of spots) {
  for (const [dx, dy] of [[48, 0], [-48, 0], [0, 48], [0, -48]]) {
    const n0 = errs.length;
    if (lairs < 2) dm.send("dm", { a: "lair", k: "grunt", x: c.x + dx, y: c.y + dy });
    else if (traps < 2) dm.send("dm", { a: "trap", k: "spikes", x: c.x + dx, y: c.y + dy });
    else break;
    await sleep(120);
    if (errs.length === n0) { if (lairs < 2) lairs++; else traps++; break; }
  }
  if (lairs >= 2 && traps >= 2) break;
}
console.log(`posés : ${lairs} repaires, ${traps} pièges, or restant ${s.gold}`);
dm.send("ready");
await sleep(300);
const t0 = Date.now();
while (s.phase === "run" && Date.now() - t0 < secs * 1000) await sleep(1000);
if (s.phase === "run") dm.send("test", { time: 0 });
await sleep(800);
check(`partie terminée (${s.phase})`, s.phase === "end");
check("message stats reçu", !!stats);
if (stats) {
  console.log(JSON.stringify(stats, null, 1));
  check(`3 héros dans la fiche`, stats.heroes.length === 3);
  check(`durée cohérente (${stats.time} s)`, stats.time > 0 && stats.time <= s.runTime);
  check(`fiche du Maître présente`, !!stats.dm);
  check(`repaires posés comptés (${stats.dm?.lairs} = ${lairs})`, stats.dm?.lairs === lairs);
  check(`pièges posés comptés (${stats.dm?.traps} = ${traps})`, stats.dm?.traps === traps);
  check(`or dépensé > 0 (${stats.dm?.gold})`, stats.dm?.gold > 0);
  const kills = stats.heroes.reduce((a: number, h: any) => a + h.kills, 0);
  const dmg = stats.heroes.reduce((a: number, h: any) => a + h.dmg, 0);
  check(`dégâts des héros cohérents avec les monstres tués (${kills} tués, ${dmg} dégâts)`, kills === 0 || dmg > 0);
  check(`K.O. du Maître = morts des héros (${stats.dm?.kos})`, stats.dm?.kos === stats.heroes.reduce((a: number, h: any) => a + h.downs, 0));
}
await dm.leave();
process.exit(ok ? 0 : 1);
