// Coup de pied des héros et Main du Maître (08/12).
// Usage : npx tsx tools/test-pied-main.ts [url]   (serveur lancé avec CDD_TEST=1)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GIANT_HAND, KICK, TILE } from "../shared/constants";
import { CHASM, FLOOR, Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

const dm: any = await client.create("dungeon", { name: "Maître" });
const hero: any = await client.joinById(dm.roomId, { name: "Héros" });
const ally: any = await client.joinById(dm.roomId, { name: "Allié" });   // deuxième héros : libère son camarade
const errs: string[] = [];
const fx: Record<string, any[]> = {};
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
for (const r of [dm, hero]) for (const t of ["stats", "mimics", "renown", "journal"]) r.onMessage(t, () => {});
for (const r of [hero, ally]) { r.onMessage("fx", () => {}); r.onMessage("err", () => {}); }
for (const t of ["stats", "mimics", "renown", "journal"]) ally.onMessage(t, () => {});
ally.send("role", { role: "hero" });
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
await sleep(300);
dm.send("test", { seed: Number(process.env.SEED ?? 3) });   // graine 3 : un bord de gouffre pour la chute
dm.send("start"); await sleep(500);
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const T = (tx: number, ty: number) => grid.tiles[ty * grid.w + tx];
const heroP = () => s.players.get(hero.sessionId);
const mons = (k: string) => [...s.monsters.entries()].filter(([, m]: any) => m.kind === k) as [string, any][];
// une bande de sol dégagée (5 × 3 tuiles) loin de l'entrée
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
let spot: { x: number; y: number } | null = null;
for (let i = 0; i < ent.length && !spot; i++) {
  if (ent[i] < 25) continue;
  const tx = i % grid.w, ty = Math.floor(i / grid.w);
  let good = true;
  for (let dy = -2; dy <= 2 && good; dy++) for (let dx = -2; dx <= 7 && good; dx++) if (T(tx + dx, ty + dy) !== FLOOR) good = false;
  if (good && Math.hypot((tx + 0.5) * TILE - s.heart.x, (ty + 0.5) * TILE - s.heart.y) > 8 * TILE) spot = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
}
check("bande de sol dégagée trouvée", !!spot);
const P = spot!;

let seq = 1, inp: any = { mx: 0, my: 0, d: 0, a: 0, b: 0, r: 0 };
let allyOn = false;
const pump = setInterval(() => {
  hero.send("in", { s: seq, ...inp, k: 0 });
  // l'allié reste immobile, sauf quand il doit aider (mêmes entrées que le héros)
  ally.send("in", { s: seq, ...(allyOn ? inp : { mx: 0, my: 0, d: 0, a: 0, b: 0, r: 0 }), k: 0 });
  seq++; inp.b = 0;
}, 1000 / 60 / speed);
const kick = async (r = 0) => { inp.r = r; inp.b = 1; await sleep(120); inp.b = 0; };

dm.send("ready"); await sleep(400);
check(`partie lancée (${s.phase})`, s.phase === "run");

// ── Coup de pied : un squelette recule et tombe ──
dm.send("test", { clear: true, tp: P });
dm.send("test", { spawn: { k: "grunt", x: P.x + 1.3 * TILE, y: P.y } }); await sleep(400);
let [, g] = mons("grunt")[0] ?? [];
const gx0 = g?.x ?? 0, ghp = g?.hp ?? 0;
await kick(0); await sleep(150);
check(`squelette renversé (à terre ${g?.down?.toFixed(2)} s)`, (g?.down ?? 0) > 0.8);
await sleep(400);
check(`… repoussé de ${Math.round((g?.x ?? 0) - gx0)} px, ${ghp - (g?.hp ?? 0)} PV perdus seulement`, (g?.x ?? 0) - gx0 > 30 && ghp - g.hp <= KICK.dmg + 1);
const kicks0 = fx.kick?.length ?? 0;
await kick(0); await sleep(150);
check(`recharge : pas de 2e coup de pied tout de suite (${(fx.kick?.length ?? 0) - kicks0})`, (fx.kick?.length ?? 0) === kicks0);
await sleep(2000); dm.send("test", { kickReady: true });
check("le squelette s'est relevé", (g?.down ?? 1) === 0);

// ── Ogre : renversé moins longtemps ──
dm.send("test", { clear: true, tp: P });
dm.send("test", { spawn: { k: "brute", x: P.x + 1.4 * TILE, y: P.y } }); await sleep(300);
await kick(0); await sleep(100); [, g] = mons("brute")[0] ?? [];
await kick(0); await sleep(100);
check(`ogre renversé plus brièvement (${g?.down?.toFixed(2)} s)`, (g?.down ?? 0) > 0 && g.down <= KICK.downBrute);
dm.send("test", { kickReady: true }); await sleep(100);

// ── Gouffre : le squelette poussé au bord y tombe ──
let edge: { hx: number; hy: number; mx: number; my: number; r: number } | null = null;
for (let i = 0; i < grid.tiles.length && !edge; i++) {
  if (grid.tiles[i] !== CHASM) continue;
  const tx = i % grid.w, ty = Math.floor(i / grid.w);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // gouffre ← monstre (1 tuile) ← héros (2 tuiles), tout en sol
    if (T(tx + dx, ty + dy) === FLOOR && T(tx + 2 * dx, ty + 2 * dy) === FLOOR && T(tx + 3 * dx, ty + 3 * dy) === FLOOR
      && T(tx + dx - dy, ty + dy - dx) !== 0 && ent[(ty + 3 * dy) * grid.w + tx + 3 * dx] >= 0) {
      edge = { mx: (tx + dx + 0.5) * TILE, my: (ty + dy + 0.5) * TILE, hx: (tx + 2.6 * dx + 0.5) * TILE, hy: (ty + 2.6 * dy + 0.5) * TILE, r: Math.atan2(-dy, -dx) };
      break;
    }
  }
}
if (edge) {
  dm.send("test", { clear: true, tp: { x: edge.hx, y: edge.hy } });
  dm.send("test", { spawn: { k: "grunt", x: edge.mx, y: edge.my } }); await sleep(300);
  const n0 = fx.mchasm?.length ?? 0;
  await kick(edge.r); await sleep(700);
  check(`squelette jeté dans le gouffre (${mons("grunt").length} restant)`, (fx.mchasm?.length ?? 0) > n0 && mons("grunt").length === 0);
  dm.send("test", { kickReady: true }); await sleep(100);
} else console.log(`(pas de bord de gouffre utilisable sur cette carte, ${grid.tiles.filter((t) => t === CHASM).length} tuiles de gouffre : chute non testée)`);

// ── Main du Maître ──
dm.send("test", { clear: true, tp: P, mana: 300 });
await sleep(200);
const hp0 = heroP().hp;
dm.send("dm", { a: "hand", x: P.x + 10, y: P.y }); await sleep(150);
check(`ombre de la Main annoncée (mana ${Math.round(s.mana)})`, (fx.handdrop?.length ?? 0) === 1 && s.mana <= 300 - GIANT_HAND.cost + 1);
dm.send("dm", { a: "hand", x: P.x, y: P.y }); await sleep(100);
check(`2e Main refusée (« ${errs.at(-1)} »)`, /déjà/.test(errs.at(-1) ?? ""));
await sleep(GIANT_HAND.descend * 1000 + 300);
const hand = () => mons("hand")[0]?.[1];
check(`la Main est là, pilotée (${s.possessed}), ${hand()?.maxHp} PV`, !!hand() && s.possessed && s.possessId === mons("hand")[0][0]);
check(`l'impact blesse le héros dessous (${Math.round(hp0)} → ${Math.round(heroP().hp)})`, heroP().hp < hp0);

const bin = (o: any) => dm.send("bin", { mx: 0, my: 0, a: 0, g: 0, r: 0, ...o });
let pinT: any = null;
const hold = (o: any) => { clearInterval(pinT); pinT = setInterval(() => bin(o), 30 / speed); };
// saisie
dm.send("test", { tp: { x: hand().x + 20, y: hand().y }, handGrabCd: 0, heroHp: 999 }); await sleep(800);
hold({ g: 1 }); await sleep(120); hold({}); await sleep(GIANT_HAND.grab.windup * 1000 + 300);
const heldP = () => s.players.get(hand()?.sub || "x");
const victim = hand()?.sub;
check(`un héros est saisi (held ${heldP()?.held?.toFixed(2)})`, (heldP()?.held ?? 0) > 0);
// la Main l'emporte
const hx0 = heldP()!.x;
hold({ mx: 1 }); await sleep(600); hold({});
check(`le héros suit la Main (${Math.round(heldP()!.x - hx0)} px)`, heldP()!.x - hx0 > 25 && Math.abs(heldP()!.x - hand().x) < 2);
// il se débat
allyOn = true;
for (let i = 0; i < GIANT_HAND.grab.struggle + 1; i++) { inp.a = 1; await sleep(50); inp.a = 0; await sleep(50); }
await sleep(100); allyOn = false;
check(`le héros s'arrache en martelant le clic (${fx.handlet?.at(-1)?.k})`, s.players.get(victim).held === 0 && hand()?.sub === "" && fx.handlet?.at(-1)?.k === "free");
// saisie puis lancer
await sleep(400);
dm.send("test", { tp: { x: hand().x + 20, y: hand().y }, handGrabCd: 0, heroHp: 999 }); await sleep(600);
hold({ g: 1 }); await sleep(120); hold({}); await sleep(GIANT_HAND.grab.windup * 1000 + 300);
const v2 = hand()?.sub, hp1 = s.players.get(v2)?.hp ?? 0;
hold({ a: 1, r: Math.PI }); await sleep(150); hold({});
await sleep(300);
check(`héros lancé (${fx.handlet?.at(-1)?.k}, ${Math.round(hp1)} → ${Math.round(s.players.get(v2)?.hp ?? 0)} PV)`, fx.handlet?.at(-1)?.k === "toss" && (s.players.get(v2)?.hp ?? 999) < hp1);
// gifle
await sleep(1200);
dm.send("test", { tp: { x: hand().x + 30, y: hand().y }, heroHp: 999 }); await sleep(600);
const hp2 = heroP().hp, n0 = fx.handslap?.length ?? 0;
hold({ a: 1, r: 0 }); await sleep(GIANT_HAND.slap.windup * 1000 + 200); hold({});
await sleep(200);
check(`gifle (${Math.round(hp2)} → ${Math.round(heroP().hp)} PV)`, (fx.handslap?.length ?? 0) > n0 && heroP().hp < hp2);
// un allié arrive et la Main tient le héros : un coup de pied de l'allié la fait lâcher
await sleep(1500);
dm.send("test", { tp: { x: hand().x + 20, y: hand().y }, handGrabCd: 0, heroHp: 999 }); await sleep(600);
hold({ g: 1 }); await sleep(120); hold({}); await sleep(GIANT_HAND.grab.windup * 1000 + 300);
const heldId = hand()?.sub;
const was = !!heldId;
const kicker = heldId === hero.sessionId ? "Allié" : "Héros";
// les deux frappent du pied vers la Main : seul celui qui n'est pas tenu le peut
allyOn = true; inp.r = Math.PI; inp.b = 1;
await sleep(250); allyOn = false;
check(`coup de pied de l'allié : la Main lâche le héros (tenu avant : ${was}, libérateur : ${kicker})`, was && hand()?.sub === "" && s.players.get(heldId)?.held === 0);

// rappel (E)
dm.send("possess", { on: false }); await sleep(300);
check(`Main rappelée : partie (${mons("hand").length}), recharge ${Math.round(s.rg.cdHand)} s`, mons("hand").length === 0 && s.rg.cdHand > GIANT_HAND.cd - 3);
dm.send("dm", { a: "hand", x: P.x, y: P.y }); await sleep(150);
check(`relancée trop tôt : refusée (« ${errs.at(-1)} »)`, /reprend des forces/.test(errs.at(-1) ?? ""));
// Main détruite → recharge plus longue
dm.send("test", { cdHand: 0, mana: 300 }); await sleep(100);
dm.send("dm", { a: "hand", x: P.x + 3 * TILE, y: P.y }); await sleep(GIANT_HAND.descend * 1000 + 300);
dm.send("test", { hitMons: 99999 }); await sleep(300);
check(`Main détruite : recharge ${Math.round(s.rg.cdHand)} s, Maître libéré (${!s.possessed})`, mons("hand").length === 0 && s.rg.cdHand > GIANT_HAND.cdDead - 3 && !s.possessed);

clearInterval(pump); clearInterval(pinT);
console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
await dm.leave(); await hero.leave(); await ally.leave();
process.exit(ok ? 0 : 1);
