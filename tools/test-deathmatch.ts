// Deathmatch (11/12) : des bots s'affrontent dans l'arène, un spectateur mesure.
// Usage : CDD_TEST=1 [CDD_SPEED=4] npm start, puis
//   npx tsx tools/test-deathmatch.ts [url] [bots] [parties] [secondes max par partie] [lieu]
// Vérifie le mode (salle « arena », réapparitions, objets ramassés, sauts et glissades),
// puis imprime un bilan par classe (éliminations, morts, dégâts) pour l'équilibrage.
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";

const url = process.argv[2] ?? "http://localhost:2567";
const nBots = Number(process.argv[3] ?? 4);
const games = Number(process.argv[4] ?? 1);
const maxSecs = Number(process.argv[5] ?? 200);
const biome = process.argv[6] ?? "random";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const client = new Client(url);
const tot: Record<string, { frags: number; deaths: number; dmg: number; games: number; wins: number; items: number }> = {};
const itemsTaken: Record<string, number> = {};
const killsBy: Record<string, number> = {};
const selfDeaths: Record<string, number> = {};   // morts sans agresseur (chute, lave) par victime
const duel: Record<string, number> = {};          // « tueur>victime » par classe
let durations: number[] = [];
for (let gi = 0; gi < games; gi++) {
  const room: any = await client.create("arena", { name: "Spectateur", bots: nBots, spectate: true });
  const fx: Record<string, number> = {};
  let stats: any = null;
  room.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; if (m.t === "dmItem") itemsTaken[m.k] = (itemsTaken[m.k] ?? 0) + 1; });
  room.onMessage("feed", (m: any) => {
    if (m.k !== "frag") return;
    killsBy[m.s || "?"] = (killsBy[m.s || "?"] ?? 0) + 1;
    const vc = [...room.state.players.values()].find((p: any) => p.name === m.n)?.cls ?? "?";
    if (m.a) duel[`${m.ac}>${vc}`] = (duel[`${m.ac}>${vc}`] ?? 0) + 1;
    if (!m.a) { const k = `${String(m.n).split(" ")[0]}:${m.s}`; selfDeaths[k] = (selfDeaths[k] ?? 0) + 1; }
  });
  room.onMessage("dmstats", (m: any) => { stats = m; });
  room.onMessage("err", (m: any) => console.log("err", m));
  await sleep(300);
  const s = room.state;
  if (biome !== "random") room.send("dmset", { biome });
  if (gi === 0) {
    const bots = [...s.players.values()].filter((p: any) => p.bot);
    check(`salle arène (match.on=${s.match?.on})`, !!s.match?.on);
    check(`${nBots} bots (${bots.map((b: any) => b.name + "/" + b.cls).join(", ")})`, bots.length === nBots);
  }
  room.send("start");
  await sleep(300);
  if (gi === 0) check(`compte à rebours (${s.phase})`, s.phase === "prep");
  let air = 0, slide = 0, crouch = 0, samples = 0;
  const t0 = Date.now();
  while (s.phase !== "end" && Date.now() - t0 < maxSecs * 1000) {
    await sleep(100);
    s.players.forEach((p: any) => { if (p.role !== "hero" || !p.alive) return; samples++; if (p.z > 0) air++; if (p.pose === 2) slide++; if (p.pose === 1) crouch++; });
  }
  await sleep(300);
  if (gi === 0) {
    check(`des éliminations (${fx.down ?? 0}) et des réapparitions (${fx.respawn ?? 0})`, (fx.down ?? 0) > 0 && (fx.respawn ?? 0) > 0);
    check(`objets ramassés (${fx.dmItem ?? 0})`, (fx.dmItem ?? 0) > 0);
    check(`des sauts (${Math.round((100 * air) / Math.max(1, samples))} % du temps en l'air) et des glissades (${slide})`, air > 0 && slide > 0);
    check(`fin de partie (${s.phase}, ${stats ? "bilan reçu" : "pas de bilan"})`, s.phase === "end" && !!stats);
  }
  if (stats) {
    durations.push(stats.time);
    console.log(`partie ${gi + 1} : ${stats.time} s, ${stats.biome}, ` + stats.rows.map((r: any) => `${r.name} ${r.frags}/${r.deaths} (${r.dmg} dgts, série ${r.best})`).join(" · "));
    stats.rows.forEach((r: any, i: number) => {
      const t = (tot[r.cls] ??= { frags: 0, deaths: 0, dmg: 0, games: 0, wins: 0, items: 0 });
      t.frags += r.frags; t.deaths += r.deaths; t.dmg += r.dmg; t.games++; t.items += r.items; if (i === 0) t.wins++;
    });
  }
  await room.leave();
  await sleep(200);
}
console.log("\nBilan par classe (moyennes par partie) :");
for (const [cls, t] of Object.entries(tot))
  console.log(`  ${cls.padEnd(8)} frags ${(t.frags / t.games).toFixed(1)}  morts ${(t.deaths / t.games).toFixed(1)}  K/D ${(t.frags / Math.max(1, t.deaths)).toFixed(2)}  dégâts ${Math.round(t.dmg / t.games)}  victoires ${t.wins}/${t.games}  objets ${(t.items / t.games).toFixed(1)}`);
console.log("Durée moyenne :", Math.round(durations.reduce((a, b) => a + b, 0) / Math.max(1, durations.length)), "s");
console.log("Éliminations par source :", JSON.stringify(killsBy));
console.log("Objets ramassés :", JSON.stringify(itemsTaken));
console.log("Morts seules (sans agresseur) :", JSON.stringify(selfDeaths));
console.log("Duels (tueur>victime) :", JSON.stringify(duel));
process.exit(ok ? 0 : 1);
