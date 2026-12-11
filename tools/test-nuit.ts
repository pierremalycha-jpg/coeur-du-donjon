// Nuit noire (11/12) : ultime de L'Ombre. Le Maître plonge le donjon dans le noir, l'Ombre surgit et il la pilote.
// Usage : npx tsx tools/test-nuit.ts [url]   (serveur lancé avec CDD_TEST=1)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GAME, NIGHT, TILE, visionNow } from "../shared/constants";
import { FLOOR, Grid, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

const dm: any = await client.create("dungeon", { name: "Maître" });
const hero: any = await client.joinById(dm.roomId, { name: "Héros" });
const ally: any = await client.joinById(dm.roomId, { name: "Allié" });
const errs: string[] = [];
const fx: Record<string, any[]> = {}, hfx: Record<string, number> = {};
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
hero.onMessage("fx", (m: any) => { hfx[m.t] = (hfx[m.t] ?? 0) + 1; });
for (const r of [dm, hero, ally]) for (const t of ["stats", "mimics", "renown", "journal"]) r.onMessage(t, () => {});
for (const r of [hero, ally]) r.onMessage("err", () => {});
ally.onMessage("fx", () => {});
dm.send("role", { role: "dm" }); dm.send("test", { calm: true, hunt: false }); hero.send("role", { role: "hero" }); ally.send("role", { role: "hero" });
await sleep(300);
const s = dm.state;
dm.send("boss", { k: "shade" }); await sleep(200);
check(`L'Ombre choisie comme boss (${s.bossKind})`, s.bossKind === "shade");
dm.send("start"); await sleep(500);
dm.send("ready"); await sleep(400);
check(`partie lancée (${s.phase})`, s.phase === "run");
check(`première nuit pas avant ${NIGHT.firstAt} s (recharge ${Math.round(s.rg.cdNight)} s)`, s.rg.cdNight > NIGHT.firstAt - 3);

const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const T = (tx: number, ty: number) => grid.tiles[ty * grid.w + tx];
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
const spotAt = (minD: number, maxD: number) => {
  for (let i = 0; i < ent.length; i++) {
    if (ent[i] < minD || ent[i] > maxD) continue;
    const tx = i % grid.w, ty = Math.floor(i / grid.w);
    let good = true;
    for (let dy = -2; dy <= 2 && good; dy++) for (let dx = -2; dx <= 2 && good; dx++) if (T(tx + dx, ty + dy) !== FLOOR) good = false;
    if (good) return { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
  }
  return null;
};
const far = spotAt(22, 60)!;
check("sol dégagé loin des héros trouvé", !!far);
const heroP = () => s.players.get(hero.sessionId);
const shade = () => [...s.monsters.entries()].find(([, m]: any) => m.kind === "shade") as [string, any] | undefined;

dm.send("test", { clear: true, mana: 200 }); await sleep(200);
let n = errs.length;
dm.send("dm", { a: "night", x: far.x, y: far.y }); await sleep(200);
check(`trop tôt : refusé (« ${errs.at(-1)} »)`, errs.length === n + 1 && s.rg.nightW === 0);
dm.send("test", { cdNight: 0, mana: 200 }); await sleep(150);
n = errs.length;
dm.send("dm", { a: "night", x: s.entranceX + 40, y: s.entranceY }); await sleep(200);
check(`près des héros : refusé (« ${errs.at(-1)} »)`, errs.length === n + 1 && s.rg.nightW === 0);
const mana0 = s.mana;
dm.send("dm", { a: "night", x: far.x, y: far.y }); await sleep(300);
check(`annoncée : ${s.rg.nightW.toFixed(1)} s d'annonce, ${Math.round(mana0 - s.mana)} mana`, s.rg.nightW > 0 && Math.abs(mana0 - s.mana - NIGHT.cost) <= 2);
check("les héros sont prévenus (nightwarn)", (hfx.nightwarn ?? 0) === 1);
await sleep(NIGHT.warn * 1000 + 300);
const sh = shade();
check(`la nuit tombe : ${s.rg.night.toFixed(1)} s, torches soufflées (dark ${s.dark.toFixed(1)})`, s.rg.night > NIGHT.dur - 2 && s.dark > 0);
check(`l'Ombre surgit au point visé et le Maître l'incarne (${sh ? Math.round(Math.hypot(sh[1].x - far.x, sh[1].y - far.y)) : "?"} px)`, !!sh && s.possessed && s.possessId === sh[0] && Math.hypot(sh[1].x - far.x, sh[1].y - far.y) < 10);
check(`vision des héros : ${Math.round(visionNow(s.dark, false, s.rg.night))} px (au lieu de ${GAME.heroVision})`, visionNow(s.dark, false, s.rg.night) === GAME.heroVision * NIGHT.vision);
check(`l'Ombre surgie n'est pas le boss du cœur (vie ${sh?.[1].life.toFixed(1)} s)`, (sh?.[1].life ?? 0) > 0);

// pilotage : l'Ombre fonce sur le héros isolé et le griffe
const h0 = heroP();
dm.send("test", { tp: { x: far.x + 3 * TILE, y: far.y } }); await sleep(250);
// (le hook tp déplace les deux héros ensemble : le héros visé est épaulé)
const hp0 = heroP().hp;
const aim = () => { const m = shade()![1], p = heroP(); return Math.atan2(p.y - m.y, p.x - m.x); };
let t0 = Date.now();
const steer = setInterval(() => {
  const m = shade()?.[1], p = heroP();
  if (!m || !p) return;
  const d = Math.hypot(p.x - m.x, p.y - m.y), a = aim();
  dm.send("bin", { mx: d > 40 ? Math.cos(a) : 0, my: d > 40 ? Math.sin(a) : 0, a: d < 60 ? 1 : 0, g: 0, r: a });
}, 33);
while (Date.now() - t0 < 3000 && heroP().hp >= hp0) await sleep(50);
clearInterval(steer);
const dmgG = hp0 - heroP().hp;
check(`griffes : le héros (épaulé par son allié) perd ${Math.round(dmgG)} PV`, dmgG > 0);
check("grognement avant les coups (shadewind) et griffes (shadeclaw)", (fx.shadewind?.length ?? 0) > 0 && (fx.shadeclaw?.length ?? 0) > 0);
check(`dégâts réduits sur un héros épaulé (×${NIGHT.alone.grouped}) : ${Math.round(dmgG)} PV`, dmgG < NIGHT.claw.dmg * 3);

// coup de pied d'un héros : l'Ombre est étourdie
let seq = 1;
const m1 = shade()![1];
const ka = Math.atan2(m1.y - heroP().y, m1.x - heroP().x);
for (let i = 0; i < 6; i++) { hero.send("in", { s: seq++, mx: 0, my: 0, d: 0, a: 0, b: i === 1 ? 1 : 0, r: ka, k: 0 }); await sleep(30); }
await sleep(250);
check("coup de pied : l'Ombre est étourdie (shadedaze)", (fx.shadedaze?.length ?? 0) > 0);

// la repousser met fin à la nuit
const [sid] = shade()!;
dm.send("test", { hitMons: 0 }); await sleep(50);
for (let i = 0; i < 40 && shade(); i++) {
  // les héros frappent : on simule par des coups de mêlée
  const m = shade()![1], a = Math.atan2(m.y - heroP().y, m.x - heroP().x);
  hero.send("in", { s: seq++, mx: 0, my: 0, d: 0, a: 1, b: 0, r: a, k: 0 });
  ally.send("in", { s: seq, mx: 0, my: 0, d: 0, a: 1, b: 0, r: a, k: 0 });
  await sleep(60);
}
if (shade()) {
  // trop solide pour ce test : la nuit s'achève à l'aube
  await sleep((s.rg.night + 0.5) * 1000);
  check(`à l'aube l'Ombre se dissipe (shadeout), le Maître la relâche, torches rallumées`, !shade() && !s.possessed && s.rg.night === 0 && s.dark === 0 && (fx.shadeout?.length ?? 0) > 0);
} else {
  await sleep(200);
  check(`repoussée : la nuit s'achève (${s.rg.night}), recharge longue (${Math.round(s.rg.cdNight)} s)`, s.rg.night === 0 && s.dark === 0 && s.rg.cdNight > NIGHT.cd);
}
check(`${sid} : plus aucune Ombre`, !shade());

// L'Ombre éveillée (cœur à moitié) : la nuit fait incarner le boss lui-même
dm.send("test", { wake: true }); await sleep(300);
const boss = shade();
check("L'Ombre se réveille comme boss du cœur", !!boss && (boss[1].life ?? 0) === 0);
dm.send("test", { cdNight: 0, mana: 200 }); await sleep(150);
dm.send("dm", { a: "night", x: 0, y: 0 }); await sleep(NIGHT.warn * 1000 + 400);
check("nuit avec l'Ombre éveillée : le Maître incarne son boss, pas de seconde Ombre", s.possessed && s.possessId === boss?.[0] && [...s.monsters.values()].filter((m: any) => m.kind === "shade").length === 1);

console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
