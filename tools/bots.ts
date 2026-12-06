// Test de bout en bout sans navigateur : 4 héros-bots (une classe chacun) contre un MJ-bot.
// Usage : npx tsx tools/bots.ts [url] [nombre de héros] [boss|lich|spider] [equipes] [incarne] [solo] [invasion]
//  « solo » : les héros sont les héros-bots du serveur (mode solo du Maître) au lieu de clients.
//  « invasion » : le MJ-bot lâche des meutes de pillards vers la porte dès qu'il le peut.
//  « unite » : ancien MJ-bot qui pose ses monstres un par un (serveur CDD_TEST=1) au lieu de poser des repaires.
//  CDD_SPEED=k (serveur et script) : partie k fois plus rapide.
//  « equipes » (serveur lancé avec CDD_TEST=1) : chaque héros reçoit d'office une arme rare,
//  une relique et un grimoire, pour mesurer l'équilibrage d'une équipe qui a pillé le donjon.
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { BOSS_ORDERS, CLASS_IDS, GAME, INPUT_DT, INVASION, LAIR, LAIR_KINDS, TILE, isBoss, lairTier, packSize, paceOf } from "../shared/constants";
import { Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const nHeroes = Number(process.argv[3] ?? 4);
const bossKind = process.argv[4] ?? "boss";
const flags = process.argv.slice(5);
const geared = flags.includes("equipes");
const possess = flags.includes("incarne");   // le MJ-bot pilote lui-même son boss
const explore = flags.includes("explore");   // les héros-bots explorent et ouvrent les coffres avant d'aller au cœur
const smartDm = flags.includes("malin");     // le MJ-bot défend le chemin du cœur
const solo = flags.includes("solo");           // héros-bots du serveur
const invasion = flags.includes("invasion");   // le MJ-bot lâche des pillards
const lairs = !flags.includes("unite");        // le MJ-bot pose des repaires (sinon des monstres à l'unité)
const minutesArg = Number(flags.find((f) => f.startsWith("duree="))?.slice(6)) || 0;   // durée en minutes (5, 10, 15, 20)
const biomeArg = flags.find((f) => f.startsWith("lieu="))?.slice(5);
const SPEED = Math.max(1, Number(process.env.CDD_SPEED) || 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / SPEED));
const every = (fn: () => void, ms: number) => setInterval(fn, ms / SPEED);
const log = (...a: unknown[]) => console.log(`[${new Date().toISOString().slice(14, 19)}]`, ...a);

const client = new Client(url);
const dm: any = await client.create("dungeon", solo ? { name: "MJ-bot", solo: nHeroes } : { name: "MJ-bot" });
const heroes: any[] = [];
if (!solo) for (let i = 0; i < nHeroes; i++) heroes.push(await client.joinById(dm.roomId, { name: `Bot-${CLASS_IDS[i % 4]}` }));
const fx: Record<string, number> = {};
const countFx = (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; if (m.t === "end") log("fx", m); };
if (heroes[0]) heroes[0].onMessage("fx", countFx);
heroes.slice(1).forEach((h) => h.onMessage("fx", () => {}));
let dmErrors = 0;
dm.onMessage("fx", solo ? countFx : () => {});
dm.onMessage("renown", () => {});
let mimicsSet = 0;
dm.onMessage("mimics", (ids: string[]) => { mimicsSet = Math.max(mimicsSet, ids.length); });
const errKinds: Record<string, number> = {};
dm.onMessage("err", (m: any) => { dmErrors++; errKinds[m?.m] = (errKinds[m?.m] ?? 0) + 1; });

if (!solo) dm.send("role", { role: "dm" });
heroes.forEach((h, i) => { h.send("role", { role: "hero" }); h.send("cls", { cls: CLASS_IDS[i % 4] }); });
await sleep(300);
dm.send("boss", { k: bossKind });
if (biomeArg) dm.send("biome", { k: biomeArg });
if (minutesArg) dm.send("minutes", { m: minutesArg });
const secsArg = Number(flags.find((f) => f.startsWith("secs="))?.slice(5)) || 0;   // durée libre en secondes (serveur CDD_TEST=1), ex. secs=240 = anciennes parties
if (secsArg) dm.send("test", { runTime: secsArg });
dm.send("start");
await sleep(500);
const s = dm.state;
log("phase", s.phase, "| cœur", s.heart.maxHp, "PV | classes", [...s.players.values()].filter((p: any) => p.role === "hero").map((p: any) => `${p.cls}:${p.maxHp}PV/${p.speed}`).join(", "));
let grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const heartTile = { tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) };
// carte grilles levées : sert au MJ-bot pour savoir par où les héros arriveront au cœur
const openGrid = Grid.fromString(s.mapW, s.mapH, s.tiles.replace(/4/g, "1"));
const heartDistOpen = bfs(openGrid, [heartTile]);
let heartDist = bfs(grid, [heartTile]);
let tilesSeen = s.tiles;
const refreshGrid = () => {
  if (s.tiles === tilesSeen) return;
  tilesSeen = s.tiles; grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
  heartDist = bfs(grid, [heartTile]); wpId = "";
};

const er = { x: s.entranceRoom[0], y: s.entranceRoom[1], w: s.entranceRoom[2], h: s.entranceRoom[3] };
const inEntrance = (tx: number, ty: number) => tx >= er.x - 2 && ty >= er.y - 2 && tx < er.x + er.w + 2 && ty < er.y + er.h + 2;
// chemin le plus court entrée → cœur (en tuiles)
const pathToHeart: { tx: number; ty: number }[] = [];
{
  let tx = Math.floor(s.entranceX / TILE), ty = Math.floor(s.entranceY / TILE);
  for (let n = 0; n < 4000 && heartDistOpen[ty * grid.w + tx] > 0; n++) {
    let best = heartDistOpen[ty * grid.w + tx], bx = tx, by = ty;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const v = heartDistOpen[(ty + dy) * grid.w + tx + dx]; if (v >= 0 && v < best) { best = v; bx = tx + dx; by = ty + dy; } }
    if (bx === tx && by === ty) break;
    tx = bx; ty = by; pathToHeart.push({ tx, ty });
  }
}
const dmPlace = async (a: "trap" | "spawn" | "lair", k: string, tx: number, ty: number) => { dm.send("dm", { a, k, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE }); await sleep(25); };
const lairCount = () => [...s.monsters.values()].filter((m: any) => m.kind === "lair").length;
if (smartDm && lairs) {
  // MJ-bot à repaires : un repaire à un levier, deux sur le chemin du cœur, le reste de l'or en pièges
  const P = pathToHeart.filter((t) => !inEntrance(t.tx, t.ty) && openGrid.tileAt(t.tx, t.ty) === 1 && grid.tileAt(t.tx, t.ty) === 1);
  const n = P.length;
  const lv = [...s.features.values() as any].filter((f: any) => f.kind === "lever");
  if (lv[0]) await dmPlace("lair", "brute", Math.floor(lv[0].x / TILE) + 2, Math.floor(lv[0].y / TILE) + 1);
  for (const [k, f] of [["grunt", 0.85], ["archer", 0.55]] as const) if (n) { const t = P[Math.min(n - 1, Math.floor(f * n))]; await dmPlace("lair", k, t.tx, t.ty); }
  for (const [k, f] of [["flames", 0.7], ["pit", 0.5], ["spikes", 0.35], ["spikes", 0.8]] as const) if (n && s.gold >= 30) { const t = P[Math.min(n - 1, Math.floor(f * n))]; await dmPlace("trap", k, t.tx, t.ty); }
} else if (smartDm) {
  // MJ-bot « malin » : gardiens solides près du cœur, pièges et monstres en relais sur le chemin
  const P = pathToHeart.filter((t) => !inEntrance(t.tx, t.ty) && openGrid.tileAt(t.tx, t.ty) === 1 && grid.tileAt(t.tx, t.ty) === 1);
  const n = P.length;
  const plan: [("trap" | "spawn"), string, number][] = [
    ["spawn", "brute", 0.92], ["spawn", "archer", 0.88], ["spawn", "necro", 0.85], ["spawn", "grunt", 0.9],
    ["trap", "flames", 0.7], ["spawn", "archer", 0.6], ["trap", "pit", 0.5], ["spawn", "grunt", 0.45],
    ["trap", "spikes", 0.35], ["trap", "flames", 0.25], ["spawn", "grunt", 0.75], ["trap", "spikes", 0.8],
  ];
  for (const [a, k, f] of plan) {
    if (!n) break;
    const t = P[Math.min(n - 1, Math.floor(f * n))];
    const jx = a === "spawn" ? Math.round(Math.random() * 2 - 1) : 0, jy = a === "spawn" ? Math.round(Math.random() * 2 - 1) : 0;
    const tx = grid.isFloor(t.tx + jx, t.ty + jy) ? t.tx + jx : t.tx, ty = grid.isFloor(t.tx + jx, t.ty + jy) ? t.ty + jy : t.ty;
    await dmPlace(a, k, tx, ty);
  }
  // chaque levier a sa garde : un ogre ou un archer et des pointes
  let li = 0;
  for (const f of s.features.values() as any) {
    if (f.kind !== "lever") continue;
    const tx = Math.floor(f.x / TILE), ty = Math.floor(f.y / TILE);
    await dmPlace("spawn", li++ % 2 ? "archer" : "brute", tx + 2, ty + 1);
    await dmPlace("trap", "spikes", tx - 1, ty + 1);
  }
  // reste de l'or : squelettes autour du cœur
  for (let i = 0; i < 20 && s.gold >= 20; i++) { const t = P[Math.max(0, n - 1 - Math.floor(Math.random() * 12))]; if (t) await dmPlace("spawn", "grunt", t.tx, t.ty); }
} else for (let i = 0; i < 60 && s.gold >= 20; i++) {
  const tx = Math.floor(Math.random() * s.mapW), ty = Math.floor(Math.random() * s.mapH);
  if (!grid.isFloor(tx, ty)) continue;
  const trap = Math.random() < 0.4;
  const k = trap ? ["spikes", "flames", "pit"][i % 3] : Math.random() < 0.2 ? "necro" : "grunt";
  dm.send("dm", { a: trap ? "trap" : "spawn", k, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
  await sleep(20);
}
log(`MJ-bot ${smartDm ? "malin" : "au hasard"} : or restant ${s.gold} · héros ${explore ? "explorateurs" : "directs"}`);
await sleep(200);
dm.send("ready");
await sleep(200);
if (geared) {
  dm.send("test", { give: "thunder" }); dm.send("test", { give: "aegis" }); dm.send("test", { tome: "meteor" });
}
let orders = 0, bossWokeAt = -1, bossDiedAt = -1, peakMon = 0, lairSent = 0;
const orderLoop = every(() => {
  if (s.phase !== "run") return;
  const boss: any = [...s.monsters.values()].find((m: any) => isBoss(m.kind));
  if (!boss || boss.st !== 0) return;
  // le MJ-bot vise le héros le plus proche du boss
  let tgt: any = null, td = Infinity;
  s.players.forEach((p: any) => { if (p.role === "hero" && p.alive) { const d = Math.hypot(p.x - boss.x, p.y - boss.y); if (d < td) { td = d; tgt = p; } } });
  if (!tgt) return;
  const os = BOSS_ORDERS[boss.kind as "boss"];
  for (let k = 2; k >= 0; k--) {
    if (s[`cdOrder${k}`] > 0 || s.mana < os[k].cost + 10) continue;
    if (k !== 2 && td > 9 * TILE) continue;
    dm.send("dm", { a: "order", k: String(k), x: tgt.x, y: tgt.y });
    orders++;
    break;
  }
}, 400);

// Invasion : une meute dès que la recharge et la mana le permettent, lâchée loin des héros
let waves = 0;
const exitDist = bfs(grid, [{ tx: Math.floor(s.exitX / TILE), ty: Math.floor(s.exitY / TILE) }]);
const waveLoop = every(() => {
  if (!invasion || s.phase !== "run" || s.cdWave > 0) return;
  const alive = [...s.players.values()].filter((p: any) => p.role === "hero" && p.alive);
  const cost = INVASION.costPer * packSize(nHeroes);
  if (s.mana < cost || openGridNow()) return;
  for (let k = 0; k < 60; k++) {
    const i = Math.floor(Math.random() * exitDist.length);
    const d = exitDist[i];
    if (d < INVASION.minPath + 2 || d > INVASION.minPath + 20) continue;
    const x = (i % grid.w + 0.5) * TILE, y = (Math.floor(i / grid.w) + 0.5) * TILE;
    if (alive.some((p: any) => Math.hypot(p.x - x, p.y - y) < GAME.spawnMinDist + 30)) continue;
    dm.send("dm", { a: "wave", x, y }); waves++;
    return;
  }
}, 1000);
const openGridNow = () => !s.tiles.includes("4");

// Talents du Maître : le MJ-bot en choisit un au hasard à chaque niveau
const talents: string[] = [];
const talentLoop = every(() => {
  if (s.phase === "run" && s.dmPicks > 0 && s.dmChoices.length) {
    const id = s.dmChoices[Math.floor(Math.random() * s.dmChoices.length)];
    if (!talents.includes(`${id}@${s.dmLevel}`)) { talents.push(`${id}@${s.dmLevel}`); dm.send("dmpick", { id }); }
  }
}, 700);
// Incarnation : le MJ-bot fonce sur le héros le plus proche et frappe à portée
let possessT = 0;
const pilotLoop = every(() => {
  if (!possess || s.phase !== "run") return;
  const boss: any = [...s.monsters.values()].find((m: any) => isBoss(m.kind));
  if (!boss) return;
  if (!s.possessed) { if (++possessT % 30 === 1) dm.send("possess", { on: true }); return; }
  let tgt: any = null, td = Infinity;
  s.players.forEach((p: any) => { if (p.role === "hero" && p.alive) { const d = Math.hypot(p.x - boss.x, p.y - boss.y); if (d < td) { td = d; tgt = p; } } });
  if (!tgt) return dm.send("bin", { mx: 0, my: 0, a: 0, r: 0 });
  const r = Math.atan2(tgt.y - boss.y, tgt.x - boss.x);
  const reach = boss.kind === "lich" ? 6 * TILE : 70;
  const close = td < reach;
  dm.send("bin", { mx: close && boss.kind !== "lich" ? 0 : Math.cos(r) * (boss.kind === "lich" && td < 4 * TILE ? -1 : 1), my: close && boss.kind !== "lich" ? 0 : Math.sin(r) * (boss.kind === "lich" && td < 4 * TILE ? -1 : 1), a: close ? 1 : 0, r });
}, 1000 / 30);

let mimicsAsked = false;
const dmLoop = every(() => {
  if (s.phase !== "run") return;
  // invasion : le MJ-bot met de côté la mana de la prochaine meute
  if (invasion && !openGridNow() && s.cdWave < 12 && s.mana < INVASION.costPer * packSize(nHeroes) + 25) return;
  const alive = [...s.players.values()].filter((p: any) => p.role === "hero" && p.alive);
  const me: any = alive[Math.floor(Math.random() * alive.length)];
  if (!me) return;
  // deux coffres piégés en début de partie
  if (!mimicsAsked) {
    mimicsAsked = true;
    const chests = [...s.pickups.entries()].filter(([, p]: any) => p.kind !== "potion").sort(() => Math.random() - 0.5).slice(0, 2);
    for (const [id, p] of chests as any) dm.send("dm", { a: "mimic", id, x: p.x, y: p.y });
    return;
  }
  // sorts du Maître (quand ils sont prêts et que la mana le permet)
  if (s.cdRocks <= 0 && s.mana >= 50 && Math.random() < 0.5) { dm.send("dm", { a: "spell", k: "rocks", x: me.x, y: me.y }); return; }
  if (s.cdCurse <= 0 && s.mana >= 60) { dm.send("dm", { a: "spell", k: "curse", x: me.x + 10, y: me.y }); return; }
  if (s.cdDark <= 0 && s.mana >= 75) { dm.send("dm", { a: "spell", k: "dark", x: me.x, y: me.y }); return; }
  if (lairs) {
    // un nouveau repaire entre le héros le plus avancé et le cœur, dès que la limite et la mana le permettent
    const tier = lairTier(s.dmLevel);
    const kinds = ["grunt", "archer", "grunt", "brute", "necro"] as const;
    const k = kinds[Math.floor(Math.random() * kinds.length)];
    if (lairCount() >= LAIR.max[tier] || s.mana < LAIR_KINDS[k].cost) return;
    const lead: any = alive.reduce((b: any, p: any) => { const d = heartDistOpen[Math.floor(p.y / TILE) * grid.w + Math.floor(p.x / TILE)]; return !b || d < b.d ? { p, d } : b; }, null);
    for (let n = 0; n < 40; n++) {
      const a = Math.random() * Math.PI * 2, d = GAME.spawnMinDist + 40 + Math.random() * 160;
      const x = lead.p.x + Math.cos(a) * d, y = lead.p.y + Math.sin(a) * d;
      if (!grid.isFloorAt(x, y)) continue;
      const v = heartDistOpen[Math.floor(y / TILE) * grid.w + Math.floor(x / TILE)];
      if (v < 0 || (smartDm && n < 20 && v >= lead.d)) continue;
      if (alive.some((p: any) => Math.hypot(p.x - x, p.y - y) < GAME.spawnMinDist + 8)) continue;
      dm.send("dm", { a: "lair", k, x, y }); lairSent++;
      return;
    }
    return;
  }
  if (smartDm) {
    // on vise le héros le plus avancé et on fait surgir un monstre entre lui et le cœur
    const lead: any = alive.reduce((b: any, p: any) => { const d = heartDistOpen[Math.floor(p.y / TILE) * grid.w + Math.floor(p.x / TILE)]; return !b || d < b.d ? { p, d } : b; }, null);
    const hd = lead.d;
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, d = GAME.spawnMinDist + 20 + Math.random() * 100;
      const x = lead.p.x + Math.cos(a) * d, y = lead.p.y + Math.sin(a) * d;
      if (!grid.isFloorAt(x, y)) continue;
      const v = heartDistOpen[Math.floor(y / TILE) * grid.w + Math.floor(x / TILE)];
      if (v < 0 || v >= hd) continue;
      const kinds = s.mana > 80 ? ["brute", "necro", "archer"] : ["grunt", "archer", "grunt"];
      dm.send("dm", { a: "spawn", k: kinds[Math.floor(Math.random() * kinds.length)], x, y });
      return;
    }
  }
  for (let k = 0; k < 30; k++) {
    const a = Math.random() * Math.PI * 2, d = GAME.spawnMinDist + 20 + Math.random() * 120;
    const x = me.x + Math.cos(a) * d, y = me.y + Math.sin(a) * d;
    if (!grid.isFloorAt(x, y)) continue;
    const kinds = ["grunt", "grunt", "archer", "brute", "necro"];
    dm.send("dm", { a: "spawn", k: kinds[Math.floor(Math.random() * kinds.length)], x, y });
    break;
  }
}, 1500);

// Exploration : l'équipe va de coffre en coffre (le plus proche du groupe), puis au cœur
// après exploreTime secondes de partie ou quand il n'y a plus de coffre.
// Leviers : sans eux, la chambre du cœur reste fermée. Les héros-bots explorateurs ouvrent aussi les coffres
// proches jusqu'à exploreTime secondes de partie.
const exploreTime = 100;
let wpId = "", wpField: Int32Array = heartDist, chestsOpened = 0, wpLever: any = null;
const wpDone = () => wpLever ? wpLever.v >= 2 : !s.pickups.has(wpId);
const leverField = (withChests: boolean): Int32Array => {
  if (wpId && !wpDone()) return wpField;
  if (wpId && !wpLever) chestsOpened++;
  wpId = ""; wpLever = null;
  const alive = [...s.players.values()].filter((p: any) => p.role === "hero" && p.alive);
  if (!alive.length) return heartDist;
  const cx = alive.reduce((a: number, p: any) => a + p.x, 0) / alive.length, cy = alive.reduce((a: number, p: any) => a + p.y, 0) / alive.length;
  let best: any = null, bd = Infinity;
  if (withChests) s.pickups.forEach((p: any, id: string) => { if (p.kind === "potion") return; const d = Math.hypot(p.x - cx, p.y - cy); if (d < bd) { bd = d; best = { id, p }; } });
  // un levier compte comme plus proche qu'un coffre (c'est l'objectif)
  s.features.forEach((f: any, id: string) => { if (f.kind !== "lever" || f.v >= 2) return; const d = Math.hypot(f.x - cx, f.y - cy) * 0.7; if (d < bd) { bd = d; best = { id, p: f, lever: true }; } });
  if (!best) return heartDist;
  wpId = best.id; wpLever = best.lever ? best.p : null;
  wpField = bfs(grid, [{ tx: Math.floor(best.p.x / TILE), ty: Math.floor(best.p.y / TILE) }]);
  return wpField;
};
const exploreField = (): Int32Array => leverField(explore && s.runTime - s.timer < exploreTime * paceOf(s.runTime));
const atLever = (me: any) => !!wpLever && Math.hypot(wpLever.x - me.x, wpLever.y - me.y) < 24;
const seqs = heroes.map(() => 0);
const skillsUsed: Record<string, number> = {};
const t0 = Date.now();
let tick = 0;
// Défense de la porte (comme les héros-bots du serveur) : quand une meute court vers la sortie,
// ou que la recharge des meutes touche à sa fin, les deux héros les plus proches de la porte y vont.
const guards = new Set<string>();
const exitAt = (p: any) => { const v = exitDist[Math.floor(p.y / TILE) * grid.w + Math.floor(p.x / TILE)]; return v < 0 ? 1e9 : v; };
let guardTicks = 0, runLeft = 0, gatesAt = -1;
while (s.phase === "run" && (Date.now() - t0) * SPEED < (s.runTime + 20) * 1000) {
  runLeft = s.timer;
  if (gatesAt < 0 && openGridNow()) gatesAt = Math.round(s.runTime - s.timer);
  const scoutsN = [...s.monsters.values()].filter((m: any) => m.kind === "scout").length;
  {
    const team = heroes.map((r) => [r.sessionId, s.players.get(r.sessionId)] as [string, any]).filter(([, p]) => p?.alive);
    for (const id of [...guards]) if (!team.some(([i]) => i === id)) guards.delete(id);
    const soon = s.cdWave > 0 && s.cdWave < 6 && !openGridNow();
    const want = scoutsN > 0 || soon ? (team.length >= 3 ? 2 : 1) : s.barricade < 1 ? Math.min(1, guards.size) : 0;
    if (guards.size > want) [...guards].slice(want).forEach((id) => guards.delete(id));
    team.sort((a, b) => exitAt(a[1]) - exitAt(b[1]));
    for (const [id] of team) { if (guards.size >= want) break; guards.add(id); }
    if (guards.size) guardTicks++;
  }
  if (!solo) heroes.forEach((room, i) => {
    const me = s.players.get(room.sessionId);
    // amélioration : les bots prennent la 1re proposée (souvent celle de leur classe)
    if (me?.picks > 0 && me.choices.length && tick % 20 === i) { room.send("pick", { id: me.choices[0] }); }
    if (!me?.alive) { for (let n = 0; n < SPEED; n++) room.send("in", { s: ++seqs[i], mx: 0, my: 0, d: 0, a: 0, k: 0, r: 0 }); return; }
    const ranged = me.cls === "ranger" || me.cls === "mage";
    const guard = guards.has(room.sessionId);
    let target: any = null, td = ranged ? 260 : 90;
    const scoutR = guard ? (ranged ? 300 : 150) : (ranged ? 260 : 110);
    s.monsters.forEach((m: any) => { if (m.kind !== "scout") return; const d = Math.hypot(m.x - me.x, m.y - me.y); if (d < scoutR && (!target || d < td)) { td = d; target = m; } });
    if (!target) s.monsters.forEach((m: any) => { const d = Math.hypot(m.x - me.x, m.y - me.y); if (d < td) { td = d; target = m; } });
    const dh = Math.hypot(s.heart.x - me.x, s.heart.y - me.y);
    if (!target && !guard && dh < (ranged ? 200 : 80)) target = s.heart;
    let mx = 0, my = 0;
    const tx = Math.floor(me.x / TILE), ty = Math.floor(me.y / TILE);
    refreshGrid();
    const field = guard ? exitDist : exploreField();
    const atDoor = guard && Math.hypot(s.exitX - me.x, s.exitY - me.y) < (scoutsN ? 2.2 * TILE : 1.2 * TILE);
    const goal = guard ? !atDoor : field === heartDist ? dh > (ranged ? 150 : 50) : !atLever(me);
    if (goal) {
      let best = field[ty * grid.w + tx], bx = tx, by = ty;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((dx && dy) && (!grid.isFloor(tx + dx, ty) || !grid.isFloor(tx, ty + dy))) continue;
        const v = field[(ty + dy) * grid.w + tx + dx];
        if (v >= 0 && v < best) { best = v; bx = tx + dx; by = ty + dy; }
      }
      mx = (bx + 0.5) * TILE - me.x; my = (by + 0.5) * TILE - me.y;
      const l = Math.hypot(mx, my) || 1; mx /= l; my /= l;
    }
    let aim = target ? Math.atan2(target.y - me.y, target.x - me.x) : Math.atan2(my, mx);
    if (target?.kind === "scout" && ranged) {   // les tireurs visent devant le pillard
      const lead = (td / (me.cls === "ranger" ? 560 : 380)) * 132;
      aim = Math.atan2(target.y + Math.sin(target.dir) * lead - me.y, target.x + Math.cos(target.dir) * lead - me.x);
    }
    if (target && target !== s.heart) { mx *= ranged ? 0 : 0.3; my *= ranged ? 0 : 0.3; }
    // compétence : quand des monstres sont proches (prêtre : quand l'équipe est blessée)
    let k = 0;
    if (me.skillCd <= 0) {
      if (me.cls === "priest") k = [...s.players.values()].some((p: any) => p.role === "hero" && (p.alive ? p.hp < p.maxHp * 0.6
        : me.perks.get("resurrect") && Math.hypot(p.x - me.x, p.y - me.y) < 200)) ? 1 : 0;
      else k = target && target !== s.heart && td < (me.cls === "ranger" ? 220 : 100) ? 1 : 0;
      if (k) skillsUsed[me.cls] = (skillsUsed[me.cls] ?? 0) + 1;
    }
    const q = me.tomeN > 0 && target && target !== s.heart && tick % 30 === i ? 1 : 0;
    // partie accélérée : une entrée par pas de simulation, comme un vrai client
    for (let n = 0; n < SPEED; n++) room.send("in", { s: ++seqs[i], mx, my, d: !n && Math.random() < 0.01 ? 1 : 0, a: target ? 1 : 0, k: n ? 0 : k, q: n ? 0 : q, r: aim });
  });
  await sleep(solo ? 250 : INPUT_DT * 1000);
  const bossNow = [...s.monsters.values()].some((m: any) => isBoss(m.kind));
  if (bossNow && bossWokeAt < 0) bossWokeAt = s.timer;
  if (!bossNow && bossWokeAt >= 0 && bossDiedAt < 0) bossDiedAt = s.timer;
  peakMon = Math.max(peakMon, s.monsters.size);
  if (++tick % (solo ? 60 : 300) === 0) {
    const hs = [...s.players.values()].filter((p: any) => p.role === "hero")
      .map((p: any) => `${p.cls} niv${p.level} ${Math.round(p.hp)}/${p.maxHp}PV ${p.kills}k${p.alive ? "" : " KO"}`).join(" | ");
    const boss: any = [...s.monsters.values()].find((m: any) => isBoss(m.kind));
    log(`t=${Math.round(s.timer)}s MJniv${s.dmLevel} repaires=${lairCount()} cœur=${Math.round(s.heart.hp)} mana=${Math.round(s.mana)}${boss ? ` ${boss.kind.toUpperCase()}=${Math.round(boss.hp)}/${boss.maxHp}` : ""} monstres=${s.monsters.size} gelés=${[...s.monsters.values()].filter((m: any) => m.frozen > 0).length} proj=${s.projectiles.size} || ${hs}`);
  }
}
const tLeft = Math.round(runLeft);
clearInterval(dmLoop); clearInterval(orderLoop); clearInterval(waveLoop); clearInterval(talentLoop); clearInterval(pilotLoop);
log(`MAÎTRE niveau ${s.dmLevel} (${Math.round(s.dmXp)}/${s.dmXpNext} XP) · talents : ${[...s.dmTalents.entries()].map(([k, n]: any) => `${k}×${n}`).join(" ")}${possess ? " · boss incarné" : ""}`);
log(`BOSS ${bossKind} : réveil à t=${Math.round(bossWokeAt)}s, mort à t=${bossDiedAt < 0 ? "—" : Math.round(bossDiedAt) + "s"}`
  + ` (${bossDiedAt < 0 ? "survit" : Math.round(bossWokeAt - bossDiedAt) + " s de combat"}) · ordres du MJ : ${orders}${geared ? " · héros équipés" : ""}`);
log("FIN — phase", s.phase, "gagnant", s.winner, "| compétences utilisées", skillsUsed);
const levers = [...s.features.values()].filter((f: any) => f.kind === "lever");
console.log(`RESULTAT duree=${s.runTime}s gagnant=${s.winner || "?"} raison=${s.endWhy || "?"} heros=${nHeroes} invasion=${s.invasion}/${s.invasionMax} meutes=${waves} coeur=${Math.round(s.heart.hp)}/${s.heart.maxHp} leviers=${levers.filter((f: any) => f.v >= 2).length}/${levers.length} reste=${tLeft}s grilles=${gatesAt}s garde=${Math.round(guardTicks * (solo ? 0.25 : INPUT_DT))}s mjniv=${s.dmLevel} hniv=${[...s.players.values()].filter((p: any) => p.role === "hero").map((p: any) => p.level).join(",")} pic=${peakMon} repairesDetruits=${fx.lairdown ?? 0} repaires=${lairCount()} poses=${lairSent}`);
log("fx reçus", fx, "| refus MJ", dmErrors, errKinds);
log(`coffres visés et ouverts par les héros-bots : ${chestsOpened}`);
log(`lieu : ${s.biome} · coffres piégés par le MJ : ${mimicsSet} · mimiques réveillées : ${fx.mimic ?? 0}`);
log("pièges restants", [...s.traps.values()].map((t: any) => t.kind).join(","));
s.players.forEach((p: any) => {
  if (p.role === "hero") log(`améliorations ${p.cls} niv${p.level}:`, [...p.perks.entries()].map(([k, n]: any) => `${k}×${n}`).join(" "), "| en attente", p.picks);
});
(heroes[0] ?? dm).send("lobby");
await sleep(400);
log("après retour au salon : phase", s.phase);
for (const h of heroes) await h.leave();
await dm.leave();
process.exit(0);
