// Invasion : le Maître lâche une meute de pillards qui court vers la porte du donjon.
// Usage : npx tsx tools/test-invasion.ts [url] [essais par équipe]
// Serveur lancé avec CDD_TEST=1 (CDD_SPEED=4 pour aller plus vite).
// Vérifie les règles (recharge, distance, coût, grilles, fin par invasion), puis mesure combien de
// pillards d'une meute de 4 héros (9) passent selon le nombre de héros-bots qui défendent la porte.
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { INVASION, TILE, invasionMax, packSize, invasionCd } from "../shared/constants";
import { Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const reps = Number(process.argv[3] ?? 3);
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

/** Une partie solo avec n héros-bots ; rend la room une fois les portes ouvertes. */
async function game(n: number) {
  const dm: any = await client.create("dungeon", { name: "Maître", solo: n });
  const errs: string[] = [];
  const fx: Record<string, number> = {};
  dm.onMessage("err", (m: any) => errs.push(m.m));
  dm.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
  dm.onMessage("mimics", () => {});
  await sleep(300);
  dm.send("start"); await sleep(400);
  dm.send("ready"); await sleep(300);
  const s = dm.state;
  const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
  const ed = bfs(grid, [{ tx: Math.floor(s.exitX / TILE), ty: Math.floor(s.exitY / TILE) }]);
  /** Une tuile à d tuiles de chemin de la porte. */
  const spot = (d: number) => {
    let best = -1, bd = 1e9;
    for (let i = 0; i < ed.length; i++) if (ed[i] >= 0 && Math.abs(ed[i] - d) < bd) { bd = Math.abs(ed[i] - d); best = i; }
    return { x: (best % grid.w + 0.5) * TILE, y: (Math.floor(best / grid.w) + 0.5) * TILE };
  };
  return { dm, s, errs, fx, spot };
}
const scouts = (s: any) => [...s.monsters.values()].filter((m: any) => m.kind === "scout").length;
/** Attend que la meute soit passée (ou morte). */
async function settle(s: any, maxS = 40) {
  await sleep(1500);
  for (let t = 0; t < maxS * 4 && scouts(s) > 0 && s.phase === "run"; t++) await sleep(250);
}

// ── Règles ──────────────────────────────────────────────────
{
  const { dm, s, errs, fx, spot } = await game(4);
  check(`porte posée (${Math.round(s.exitX)}, ${Math.round(s.exitY)}) · jauge ${s.invasion}/${s.invasionMax}`, s.exitX > 0 && s.invasionMax === invasionMax(4));
  const far = spot(40);
  dm.send("dm", { a: "wave", x: far.x, y: far.y }); await sleep(300);
  check(`première meute refusée au début (« ${errs.at(-1)} »)`, /Prochaine meute/.test(errs.at(-1) ?? ""));
  dm.send("test", { cdWave: 0, mana: 500 });
  const near = spot(INVASION.minPath - 6);
  dm.send("dm", { a: "wave", x: near.x, y: near.y }); await sleep(300);
  check(`trop près de la sortie refusé (« ${errs.at(-1)} »)`, /Trop près/.test(errs.at(-1) ?? ""));
  dm.send("test", { mana: 120 }); await sleep(100);
  dm.send("dm", { a: "wave", x: far.x, y: far.y }); await sleep(3500);
  const n = packSize(4);
  check(`meute de ${n} pillards lâchée (${scouts(s)} en jeu, alerte ${fx.wave ?? 0}, mana ${Math.round(s.mana)})`, scouts(s) === n && fx.wave === 1 && s.mana < 120 - INVASION.costPer * n + 35);
  check(`recharge lancée (${Math.round(s.cdWave)} s)`, s.cdWave > invasionCd(s.runTime) - 5);
  await settle(s);
  check(`meute terminée : ${fx.escape ?? 0} évadés, jauge ${s.invasion}/${s.invasionMax}, barricade ${Math.round(s.barricade * 100)} %`, s.invasion === (fx.escape ?? 0));
  dm.send("test", { gates: true, cdWave: 0, mana: 500 }); await sleep(200);
  dm.send("dm", { a: "wave", x: far.x, y: far.y }); await sleep(300);
  const grunts = [...s.monsters.values()].filter((m: any) => m.kind === "grunt").length;
  check(`chambre du cœur ouverte : la meute devient une horde de squelettes (${grunts})`, grunts >= 1 && scouts(s) === 0);
  // fin par invasion : la jauge est presque pleine et les héros sont loin
  dm.send("test", { invasion: s.invasionMax - 1, tp: { x: s.heart.x, y: s.heart.y + 60 }, wave: { x: spot(14).x, y: spot(14).y, n: 2 } });
  for (let t = 0; t < 120 && s.phase === "run"; t++) await sleep(250);
  check(`le Maître gagne par invasion (phase ${s.phase}, gagnant ${s.winner}, raison ${s.endWhy})`, s.phase === "end" && s.winner === "dm" && s.endWhy === "invasion");
  await dm.leave();
}

// ── Mesure : meute de 9 (4 héros) contre 1 ou 2 gardes postés à la porte ──
// 1 bot → 1 garde ; 3 bots → 2 gardes (le 3e repart). Les bots jouent 40 s (un ou deux niveaux),
// puis se postent à la porte au moment où la meute sort à 40 tuiles de là.
for (const n of [1, 3]) {
  let esc = 0, tot = 0;
  for (let r = 0; r < reps; r++) {
    const { dm, s, fx, spot } = await game(n);
    await sleep(40000);
    const far = spot(40);
    dm.send("test", { wave: { x: far.x, y: far.y, n: 9 }, tp: { x: s.exitX + 70, y: s.exitY } });
    await settle(s, 60);
    esc += fx.escape ?? 0; tot += 9;
    const lv = [...s.players.values()].filter((p: any) => p.bot).map((p: any) => `${p.cls} niv${p.level}`).join(", ");
    console.log(`  ${n} bot(s) [${lv}] : ${fx.escape ?? 0}/9 évadés · barricade ${Math.round(s.barricade * 100)} %`);
    await dm.leave();
  }
  console.log(`MESURE ${n === 1 ? "1 garde" : "2 gardes"} : ${esc}/${tot} pillards évadés (${Math.round((100 * esc) / tot)} %)`);
}
process.exit(ok ? 0 : 1);
