// Repaires du Maître : pose, production continue, montée de rang, destruction par un héros, plafond de monstres.
// Usage : npx tsx tools/test-repaires.ts [url]   (serveur lancé avec CDD_TEST=1 ; CDD_SPEED=4 pour aller plus vite)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GAME, LAIR, LAIR_KINDS, MONSTERS, TILE, lairCap, TIDE } from "../shared/constants";
import { Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

const dm: any = await client.create("dungeon", { name: "Maître" });
const hero: any = await client.joinById(dm.roomId, { name: "Héros" });
const errs: string[] = [];
const fx: Record<string, number> = {};
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("mimics", () => {}); dm.onMessage("renown", () => {});
hero.onMessage("fx", () => {}); hero.onMessage("mimics", () => {}); hero.onMessage("err", () => {});
let bytes = 0;
hero.connection?.transport?.ws?.addEventListener?.("message", (e: any) => { bytes += e.data?.byteLength ?? e.data?.length ?? 0; });
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
await sleep(300);
dm.send("start"); await sleep(500);
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
const lairs = () => [...s.monsters.entries()].filter(([, m]: any) => m.kind === "lair") as [string, any][];
// tuiles de sol sec loin de l'entrée et du cœur, espacées les unes des autres
const spots: { x: number; y: number }[] = [];
for (let i = 0; i < ent.length && spots.length < LAIR.max[3] + 4; i++) {
  if (ent[i] < 35 || grid.tiles[i] !== 1) continue;
  const x = (i % grid.w + 0.5) * TILE, y = (Math.floor(i / grid.w) + 0.5) * TILE;
  if (Math.hypot(x - s.heart.x, y - s.heart.y) < 4 * TILE) continue;
  if (spots.some((p) => Math.hypot(p.x - x, p.y - y) < LAIR.minGap + 2 * TILE)) continue;
  spots.push({ x, y });
}
check(`emplacements trouvés : ${spots.length}`, spots.length >= LAIR.max[3] + 1);

// ── Pose pendant la préparation ─────────────────────────────
const gold0 = s.gold;
dm.send("dm", { a: "lair", k: "grunt", x: spots[0].x, y: spots[0].y }); await sleep(300);
check(`repaire posé en préparation (${lairs().length}), or ${gold0} → ${s.gold}`, lairs().length === 1 && gold0 - s.gold === LAIR_KINDS.grunt.prepCost);
check(`repaire : espèce ${lairs()[0]?.[1].sub}, ${lairs()[0]?.[1].maxHp} PV`, lairs()[0]?.[1].sub === "grunt" && lairs()[0]?.[1].maxHp === MONSTERS.lair.hp);
{
  const n = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [0, 2]].map(([dx, dy]) => ({ x: spots[0].x + dx * TILE, y: spots[0].y + dy * TILE }))
    .find((p) => grid.tiles[Math.floor(p.y / TILE) * grid.w + Math.floor(p.x / TILE)] === 1)!;
  dm.send("dm", { a: "lair", k: "archer", x: n.x, y: n.y }); await sleep(300);
}
check(`deuxième repaire collé refusé (« ${errs.at(-1)} »)`, /Trop près d'un autre/.test(errs.at(-1) ?? ""));
dm.send("dm", { a: "spawn", k: "grunt", x: spots[1].x, y: spots[1].y }); await sleep(200);

// ── Production ─────────────────────────────────────────────
dm.send("ready"); await sleep(400);
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } });
const guards = [...s.monsters.values()].filter((m: any) => m.kind === "grunt").length;   // gardiens des salles + test
await sleep((TIDE.first + 1.5) * 1000);   // vision, étape 2 : production par marées
const kids = () => [...s.monsters.values()].filter((m: any) => m.kind === "grunt").length - guards;
check(`la première marée sort des squelettes du repaire (${kids()} après ~${TIDE.first} s, fx ${fx.nest ?? 0})`, kids() >= 2 && (fx.nest ?? 0) >= 1);
await sleep(LAIR_KINDS.grunt.every * 4 * 1000);
check(`plafond du rang I respecté (${kids()} ≤ ${lairCap("grunt", 0)})`, kids() <= lairCap("grunt", 0) + 1);

// ── Rang IV ────────────────────────────────────────────────
dm.send("test", { dmxp: 99999 }); await sleep(400);
const [, l0] = lairs()[0];
check(`niveau 10 → rang IV (fx ${fx.lairtier ?? 0}), PV du repaire ${l0.maxHp}`, s.dmLevel === 10 && (fx.lairtier ?? 0) >= 1 && l0.maxHp === Math.round(MONSTERS.lair.hp * LAIR.hp[3]));
const kinds = ["grunt", "archer", "brute", "necro"];
for (let i = 1; i < spots.length && lairs().length < LAIR.max[3] + 1; i++) {
  dm.send("test", { mana: 500 });
  dm.send("dm", { a: "lair", k: kinds[i % 4], x: spots[i].x, y: spots[i].y }); await sleep(150);
}
check(`limite de ${LAIR.max[3]} repaires (${lairs().length}, « ${errs.at(-1)} »)`, lairs().length === LAIR.max[3] && /Pas plus de/.test(errs.at(-1) ?? ""));

// ── Marée : plafond global, chasse, débit réseau ─────────────
const me = [...s.players.values()].find((p: any) => p.role === "hero") as any;
// le héros attend hors de la salle d'entrée (refuge), à une douzaine de tuiles de chemin
{
  const [ex, ey, ew, eh] = [...s.entranceRoom];
  const i = ent.findIndex((d, k) => d >= 12 && d <= 14 && grid.tiles[k] === 1 && !((k % grid.w) >= ex - 1 && (k % grid.w) < ex + ew + 1 && Math.floor(k / grid.w) >= ey - 1 && Math.floor(k / grid.w) < ey + eh + 1));
  dm.send("test", { tp: { x: (i % grid.w + 0.5) * TILE, y: (Math.floor(i / grid.w) + 0.5) * TILE } });
  await sleep(300);
  console.log(`   héros posté en (${i % grid.w}, ${Math.floor(i / grid.w)}) · salle d'entrée ${ex},${ey} ${ew}×${eh} · lu (${Math.floor(me.x / TILE)}, ${Math.floor(me.y / TILE)})`);
}
const near = () => [...s.monsters.values()].filter((m: any) => m.kind !== "lair" && Math.hypot(m.x - me.x, m.y - me.y) < 10 * TILE).length;
let peak = 0, peakNear = 0;
bytes = 0;
const t0 = Date.now();
const n0 = near();
const d0 = new Map<string, number>();
await sleep(6000);   // premières fournées du rang IV
s.monsters.forEach((m: any, id: string) => { if (m.kind !== "lair") d0.set(id, Math.hypot(m.x - me.x, m.y - me.y)); });
for (let i = 0; i < 60; i++) {
  await sleep(500);
  dm.send("test", { heroHp: 9999 });   // le héros tient bon pendant la mesure
  peak = Math.max(peak, s.monsters.size);
  peakNear = Math.max(peakNear, near());
  if (i % 8 === 7) console.log(`   t+${(i + 1) / 2}s : ${s.monsters.size} monstres, ${near()} près du héros (${me.alive ? "debout" : "K.O."}), niv ${s.dmLevel}`);
}
const secs = (Date.now() - t0) / 1000;
const [ex, ey, ew, eh] = [...s.entranceRoom];
const inside = [...s.monsters.values()].filter((m: any) => m.kind !== "lair" && m.kind !== "scout" && m.x >= ex * TILE && m.x < (ex + ew) * TILE && m.y >= ey * TILE && m.y < (ey + eh) * TILE).length;
check(`la salle d'entrée reste un refuge (${inside} monstre(s) dedans)`, inside === 0);
check(`marée : jusqu'à ${peak} monstres (plafond ${GAME.maxMonsters})`, peak > 50 && peak <= GAME.maxMonsters);
let closer = 0, same = 0;
d0.forEach((d, id) => { const m = s.monsters.get(id); if (!m) return; same++; if (Math.hypot(m.x - me.x, m.y - me.y) < d - 2 * TILE) closer++; });
check(`les rejetons chassent le héros (${closer}/${same} se sont rapprochés ; jusqu'à ${peakNear} à moins de 10 tuiles)`, closer > same * 0.5 || peakNear > n0 + 5);
console.log(`   débit réseau vers un héros : ${bytes ? Math.round(bytes / secs / 1024) + " Ko/s" + (speed > 1 ? " (partie accélérée : mesurer sans CDD_SPEED)" : "") : "non mesuré"}`);
// le héros se réfugie : la marée se disperse vers les repaires au lieu d'assiéger la porte
const atDoor = () => [...s.monsters.values()].filter((m: any) => m.kind !== "lair" && Math.hypot(m.x - s.entranceX, m.y - s.entranceY) < 7 * TILE).length;
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } });
await sleep(1500);
const door0 = atDoor();
await sleep(20000);
check(`héros au refuge : les rejetons repartent (${door0} → ${atDoor()} près de la porte)`, atDoor() < Math.max(3, door0 * 0.6));

// ── Destruction par un héros ───────────────────────────────
dm.send("test", { clear: true, mana: 500, heroHp: 9999 }); await sleep(300);
for (let i = 0; i < 80 && !me.alive; i++) await sleep(250);   // s'il est tombé pendant la marée, il se relève
const target = spots[0];
dm.send("dm", { a: "lair", k: "grunt", x: target.x, y: target.y }); await sleep(300);
const lid = lairs()[0]?.[0];
if (!lid) console.log("   pose refusée :", errs.at(-1));
dm.send("test", { lairHp: 30, tp: { x: target.x - 40, y: target.y } }); await sleep(300);
const pot0 = [...s.pickups.values()].filter((p: any) => p.kind === "potion").length;
let seq = 0;
for (let i = 0; i < 360 && lid && s.monsters.has(lid); i++) {
  if (i % 60 === 59) dm.send("test", { heroHp: 9999, tp: { x: target.x - 40, y: target.y } });
  hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 1, k: 0, q: 0, r: Math.atan2(target.y - me.y, target.x - me.x) });
  await sleep(1000 / 60);
}
console.log(`   héros ${me.alive ? "debout" : "K.O."} à ${Math.round(Math.hypot(me.x - target.x, me.y - target.y))} px du repaire, PV repaire ${lid ? s.monsters.get(lid)?.hp : "—"}, erreurs : ${errs.slice(-2).join(" / ")}`);
check(`le héros détruit le repaire (fx lairdown ${fx.lairdown ?? 0})`, !!lid && !s.monsters.has(lid) && (fx.lairdown ?? 0) >= 1);
check(`le repaire détruit lâche une potion`, [...s.pickups.values()].filter((p: any) => p.kind === "potion").length > pot0);

await hero.leave(); await dm.leave();
console.log(ok ? "\nTOUT EST BON" : "\nDES TESTS ÉCHOUENT");
process.exit(ok ? 0 : 1);
