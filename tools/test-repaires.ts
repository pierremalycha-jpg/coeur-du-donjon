// Repaires du Maître : pose, production continue, montée de rang, destruction par un héros, plafond de monstres.
// Usage : npx tsx tools/test-repaires.ts [url]   (serveur lancé avec CDD_TEST=1 ; CDD_SPEED=4 pour aller plus vite)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GAME, LAIR, LAIR_KINDS, MONSTERS, TILE, lairCap } from "../shared/constants";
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
dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
await sleep(300);
dm.send("start"); await sleep(500);
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
const lairs = () => [...s.monsters.entries()].filter(([, m]: any) => m.kind === "lair") as [string, any][];
// tuiles de sol sec loin de l'entrée et du cœur, espacées les unes des autres
const spots: { x: number; y: number }[] = [];
for (let i = 0; i < ent.length && spots.length < 12; i += 7) {
  if (ent[i] < 35 || grid.tiles[i] !== 1) continue;
  const x = (i % grid.w + 0.5) * TILE, y = (Math.floor(i / grid.w) + 0.5) * TILE;
  if (Math.hypot(x - s.heart.x, y - s.heart.y) < 4 * TILE) continue;
  if (spots.some((p) => Math.hypot(p.x - x, p.y - y) < LAIR.minGap + 2 * TILE)) continue;
  spots.push({ x, y });
}
check(`emplacements trouvés : ${spots.length}`, spots.length >= 10);

// ── Pose pendant la préparation ─────────────────────────────
const gold0 = s.gold;
dm.send("dm", { a: "lair", k: "grunt", x: spots[0].x, y: spots[0].y }); await sleep(300);
check(`repaire posé en préparation (${lairs().length}), or ${gold0} → ${s.gold}`, lairs().length === 1 && gold0 - s.gold === LAIR_KINDS.grunt.prepCost);
check(`repaire : espèce ${lairs()[0]?.[1].sub}, ${lairs()[0]?.[1].maxHp} PV`, lairs()[0]?.[1].sub === "grunt" && lairs()[0]?.[1].maxHp === MONSTERS.lair.hp);
dm.send("dm", { a: "lair", k: "archer", x: spots[0].x + TILE, y: spots[0].y }); await sleep(300);
check(`deuxième repaire collé refusé (« ${errs.at(-1)} »)`, /Trop près d'un autre/.test(errs.at(-1) ?? ""));
dm.send("dm", { a: "spawn", k: "grunt", x: spots[1].x, y: spots[1].y }); await sleep(200);

// ── Production ─────────────────────────────────────────────
dm.send("ready"); await sleep(400);
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } });
const guards = [...s.monsters.values()].filter((m: any) => m.kind === "grunt").length;   // gardiens des salles + test
await sleep((LAIR.startDelay + LAIR_KINDS.grunt.every * 2 + 1.5) * 1000);
const kids = () => [...s.monsters.values()].filter((m: any) => m.kind === "grunt").length - guards;
check(`le repaire produit des squelettes (${kids()} après ~${LAIR.startDelay + LAIR_KINDS.grunt.every * 2} s, fx ${fx.nest ?? 0})`, kids() >= 2 && (fx.nest ?? 0) >= 2);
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
const near = () => [...s.monsters.values()].filter((m: any) => m.kind !== "lair" && Math.hypot(m.x - me.x, m.y - me.y) < 10 * TILE).length;
let peak = 0;
bytes = 0;
const t0 = Date.now();
const n0 = near();
for (let i = 0; i < 60; i++) {
  await sleep(500);
  dm.send("test", { heroHp: 9999 });   // le héros tient bon pendant la mesure
  peak = Math.max(peak, s.monsters.size);
  if (i % 8 === 7) console.log(`   t+${(i + 1) / 2}s : ${s.monsters.size} monstres, ${near()} près du héros (${me.alive ? "debout" : "K.O."}), niv ${s.dmLevel}`);
}
const secs = (Date.now() - t0) / 1000;
check(`marée : jusqu'à ${peak} monstres (plafond ${GAME.maxMonsters})`, peak > 50 && peak <= GAME.maxMonsters);
check(`les rejetons convergent sur le héros (${n0} → ${near()} monstres à moins de 10 tuiles)`, near() > n0 + 5);
console.log(`   débit réseau vers un héros : ${bytes ? Math.round(bytes / secs / 1024 * speed) + " Ko/s (temps de jeu)" : "non mesuré"}`);

// ── Destruction par un héros ───────────────────────────────
dm.send("test", { clear: true, mana: 500, heroHp: 9999 }); await sleep(300);
const target = spots[0];
dm.send("dm", { a: "lair", k: "grunt", x: target.x, y: target.y }); await sleep(300);
const lid = lairs()[0]?.[0];
if (!lid) console.log("   pose refusée :", errs.at(-1));
dm.send("test", { lairHp: 30, tp: { x: target.x - 40, y: target.y } }); await sleep(300);
const pot0 = [...s.pickups.values()].filter((p: any) => p.kind === "potion").length;
let seq = 0;
for (let i = 0; i < 120 && lid && s.monsters.has(lid); i++) {
  hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 1, k: 0, q: 0, r: Math.atan2(target.y - me.y, target.x - me.x) });
  await sleep(1000 / 60);
}
check(`le héros détruit le repaire (fx lairdown ${fx.lairdown ?? 0})`, !!lid && !s.monsters.has(lid) && (fx.lairdown ?? 0) >= 1);
check(`le repaire détruit lâche une potion`, [...s.pickups.values()].filter((p: any) => p.kind === "potion").length > pot0);

await hero.leave(); await dm.leave();
console.log(ok ? "\nTOUT EST BON" : "\nDES TESTS ÉCHOUENT");
process.exit(ok ? 0 : 1);
