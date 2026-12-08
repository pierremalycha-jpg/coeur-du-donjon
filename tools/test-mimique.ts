// Test ciblé : la Mimique (coffre piégé du Maître), la main visible des héros et les terrains (eau, lave).
// Usage (serveur lancé avec CDD_TEST=1) : npx tsx tools/test-mimique.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { MIMIC, TERRAIN, TILE } from "../shared/constants";
import { FLOOR, Grid, LAVA, WATER, bfs, tileInRect } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms: number) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(30); return f(); };
let ok = 0, ko = 0;
const check = (label: string, cond: boolean, extra = "") => { cond ? ok++ : ko++; console.log(`${cond ? "  ok " : "ÉCHEC"}  ${label}${extra ? ` (${extra})` : ""}`); };
const url = process.argv[2] ?? "http://localhost:2567";

async function game(biome: string) {
  const client = new Client(url);
  const dm: any = await client.create("dungeon", { name: "MJ" });
  const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
  const fx: any[] = [], errs: string[] = [], mimics: string[][] = [], heroMimics: string[][] = [];
  hero.onMessage("fx", (m: any) => fx.push(m));
  hero.onMessage("mimics", (m: any) => heroMimics.push(m));
  hero.onMessage("err", () => {});
  dm.onMessage("fx", () => {});
  dm.onMessage("mimics", (m: any) => mimics.push(m));
  dm.onMessage("err", (m: any) => errs.push(m.m));
  dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
  dm.send("test", { biome, ...(biome === "furnace" ? { seed: 4242 } : {}) });   // graine fixe : une Fournaise avec de la lave
  await sleep(300); dm.send("start"); await sleep(500);
  const s = dm.state;
  const g = Grid.fromString(s.mapW, s.mapH, s.tiles);
  let seq = 0;
  const idle = (o: any = {}) => hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 0, k: 0, q: 0, r: 0, ...o });
  const me = () => s.players.get(hero.sessionId);
  return { dm, hero, s, g, fx, errs, mimics, heroMimics, idle, me };
}

// ── 1. Mimique et main visible ────────────────────────────────
{
  const { dm, hero, s, g, fx, errs, mimics, heroMimics, idle, me } = await game("crypt");
  check("lieu imposé par le Maître", s.biome === "crypt", s.biome);
  const er = { x: s.entranceRoom[0], y: s.entranceRoom[1], w: s.entranceRoom[2], h: s.entranceRoom[3] };
  const chests = [...s.pickups.entries()].filter(([, p]: any) => p.kind !== "potion" && !tileInRect(Math.floor(p.x / TILE), Math.floor(p.y / TILE), er, 1)
    && Math.hypot(p.x - s.heart.x, p.y - s.heart.y) > 200).map(([id, p]: any) => ({ id, x: p.x, y: p.y }));
  check("au moins trois coffres hors de l'entrée", chests.length >= 3, `${chests.length}`);
  const [c1, c2, c3] = chests;

  dm.send("dm", { a: "mimic", id: "nexistepas", x: 0, y: 0 }); await sleep(150);
  check("refus sans coffre visé", errs.includes("Vise un coffre fermé."));
  const gold0 = s.gold;
  dm.send("dm", { a: "mimic", id: c1.id, x: c1.x, y: c1.y }); await sleep(200);
  check("mimique payée en or pendant la préparation", gold0 - s.gold === MIMIC.prepCost, `${gold0} → ${s.gold}`);
  check("le Maître reçoit la liste des mimiques", mimics.at(-1)?.length === 1 && mimics.at(-1)![0] === c1.id);
  dm.send("dm", { a: "mimic", id: c1.id, x: c1.x, y: c1.y }); await sleep(150);
  check("refus sur un coffre déjà piégé", errs.includes("Ce coffre a déjà des dents."));
  dm.send("dm", { a: "mimic", id: c2.id, x: c2.x, y: c2.y }); await sleep(150);
  dm.send("dm", { a: "mimic", id: c3.id, x: c3.x, y: c3.y }); await sleep(150);
  check("pas plus de deux mimiques", errs.includes(`Pas plus de ${MIMIC.max} mimiques à la fois.`) && mimics.at(-1)?.length === 2);
  check("les héros ne reçoivent jamais la liste", heroMimics.length === 0);
  check("aucune ombre de main pendant la préparation", !fx.some((f) => f.t === "hand"));
  check("le coffre piégé reste un coffre ordinaire dans l'état partagé", s.pickups.get(c1.id)?.kind !== "potion" && s.monsters.size === [...s.monsters.values()].filter((m: any) => m.kind !== "mimic").length);

  dm.send("ready"); await sleep(400);
  // la main : le Maître invoque un squelette loin des héros, les héros reçoivent le geste
  dm.send("test", { mana: 200 });
  dm.send("dm", { a: "spawn", k: "grunt", x: c3.x, y: c3.y }); await sleep(250);
  const hand = fx.find((f) => f.t === "hand");
  check("geste de la main diffusé pendant la partie", !!hand && hand.g === "place", JSON.stringify(hand ?? errs.at(-1)));
  dm.send("test", { clear: 1 });

  // le coffre tressaille de temps à autre
  const loop = setInterval(() => idle(), 50);
  check("le coffre piégé tressaille", await until(() => fx.some((f) => f.t === "twitch" && (f.id === c1.id || f.id === c2.id)), (MIMIC.twitchMax + 1.5) * 1000));

  // le héros ouvre le coffre : morsure, monstre, plus de coffre
  const hp0 = me().hp;
  dm.send("test", { tp: { x: c1.x + 8, y: c1.y } });
  check("la mimique se réveille", await until(() => fx.some((f) => f.t === "mimic"), 2000));
  await sleep(200);
  const bite = fx.find((f) => f.t === "mimic");
  check("le héros est mordu", bite?.b === 1 && me().hp < hp0, `${Math.round(hp0)} → ${Math.round(me().hp)} PV`);
  const mon: any = [...s.monsters.entries()].find(([, m]: any) => m.kind === "mimic");
  check("un monstre Mimique remplace le coffre", !!mon && !s.pickups.has(c1.id));
  check("la liste du Maître est mise à jour", mimics.at(-1)?.length === 1 && mimics.at(-1)![0] === c2.id);

  // on la tue : elle rend le butin sous forme de coffre
  clearInterval(loop);
  const n0 = s.pickups.size, fx0 = fx.length;
  const t0 = Date.now();
  let last = { x: 0, y: 0 };
  while (s.monsters.has(mon[0]) && Date.now() - t0 < 30000) {
    const m: any = s.monsters.get(mon[0]), p = me();
    if (!m) break;
    last = { x: m.x, y: m.y };
    if (p.hp < 80) dm.send("test", { heroHp: 999 });
    const d = Math.hypot(m.x - p.x, m.y - p.y) || 1;
    idle({ mx: d > 30 ? (m.x - p.x) / d : 0, my: d > 30 ? (m.y - p.y) / d : 0, a: 1, r: Math.atan2(m.y - p.y, m.x - p.x) });
    await sleep(1000 / 60);
  }
  await sleep(250);
  check("la mimique meurt sous les coups", !s.monsters.has(mon[0]));
  // (le compte global bouge aussi avec les orbes de vie ramassées : on cherche le coffre là où elle est tombée)
  // (le héros, collé à elle, peut ouvrir le coffre aussitôt : un « open » à cet endroit compte aussi)
  const loot = [...s.pickups.values()].some((pk: any) => pk.kind.startsWith("chest") && Math.hypot(pk.x - last.x, pk.y - last.y) < 40)
    || fx.slice(fx0).some((f) => f.t === "open" && Math.hypot(f.x - last.x, f.y - last.y) < 40);
  check("elle rend le butin dans un coffre", loot, `${n0} → ${s.pickups.size}`);

  // l'esquive évite la morsure
  // élan pris d'un côté dégagé : toutes les cases jusqu'au coffre sont du sol
  const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([dx, dy]) => [16, 32, 48, 64, 70].every((k) =>
    g.tileAt(Math.floor((c2.x + dx * k) / TILE), Math.floor((c2.y + dy * k) / TILE)) === FLOOR && !g.circleHitsWall(c2.x + dx * k, c2.y + dy * k, 12)));
  const [sx, sy] = sides[0] ?? [-1, 0];
  dm.send("test", { heroHp: 999, tp: { x: c2.x + sx * 70, y: c2.y + sy * 70 } });
  await sleep(250);
  const before = fx.length, hp1 = me().hp;
  const dir = { mx: -sx, my: -sy };
  idle({ ...dir, d: 1 });
  for (let i = 0; i < 40; i++) { idle(dir); await sleep(1000 / 60); }
  await sleep(200);
  const second = fx.slice(before).find((f) => f.t === "mimic");
  check("une esquive ouvre le coffre sans se faire mordre", !!second && second.b === 0 && me().hp >= hp1 - 0.5, JSON.stringify(second));
  await dm.leave(); await hero.leave();
}

// ── 2. Terrains : la lave brûle, l'esquive la franchit, pas de piège dessus ──
{
  const { dm, hero, s, g, fx, errs, idle, me } = await game("furnace");
  check("lieu : Fournaise", s.biome === "furnace");
  const lava: { tx: number; ty: number }[] = [];
  for (let ty = 0; ty < g.h; ty++) for (let tx = 0; tx < g.w; tx++) if (g.tileAt(tx, ty) === LAVA) lava.push({ tx, ty });
  check("de la lave sur la carte", lava.length > 0, `${lava.length} cases`);
  const L = lava[Math.floor(lava.length / 2)], lx = (L.tx + 0.5) * TILE, ly = (L.ty + 0.5) * TILE;
  dm.send("dm", { a: "trap", k: "spikes", x: lx, y: ly }); await sleep(150);
  check("pas de piège dans la lave", errs.includes("Pas de piège dans l'eau ni dans la lave."), errs.at(-1));
  dm.send("ready"); await sleep(400);
  const loop = setInterval(() => idle(), 50);
  const hp0 = me().hp;
  dm.send("test", { tp: { x: lx, y: ly } });
  await sleep(TERRAIN.lavaTick * 3000 + 300);
  const lost = hp0 - me().hp;
  check("la lave brûle par à-coups", lost >= TERRAIN.lavaDmg * 2 && lost <= TERRAIN.lavaDmg * 5, `−${Math.round(lost)} PV`);
  check("effet de brûlure diffusé", fx.some((f) => f.t === "burn"));
  dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } }); await sleep(300);
  const hp1 = me().hp; await sleep(TERRAIN.lavaTick * 2000);
  check("hors de la lave, plus de dégâts", me().hp >= hp1);
  clearInterval(loop);
  await dm.leave(); await hero.leave();
}

// ── 3. Égouts : l'eau ralentit ───────────────────────────────
{
  const { dm, hero, s, g, idle, me } = await game("sewers");
  check("lieu : Égouts", s.biome === "sewers");
  // un tronçon horizontal d'eau puis un tronçon de sol sec d'au moins 4 cases, hors de l'entrée
  const run = (kind: number) => { for (let ty = 1; ty < g.h - 1; ty++) for (let tx = 1; tx < g.w - 5; tx++) { let n = 0; while (n < 5 && g.tileAt(tx + n, ty) === kind) n++; if (n >= 5) return { tx, ty }; } return null; };
  const w = run(WATER), f = run(1);
  check("un canal d'eau assez long", !!w);
  dm.send("ready"); await sleep(400);
  const speedOn = async (t: { tx: number; ty: number }) => {
    dm.send("test", { tp: { x: (t.tx + 0.5) * TILE, y: (t.ty + 0.5) * TILE } });
    for (let i = 0; i < 12; i++) { idle(); await sleep(1000 / 60); }
    const x0 = me().x, t0 = Date.now();
    while (Date.now() - t0 < 500) { idle({ mx: 1 }); await sleep(1000 / 60); }
    await sleep(120);
    return (me().x - x0);
  };
  if (w && f) {
    const dw = await speedOn(w), df = await speedOn(f);
    const ratio = dw / df;
    check("l'eau ralentit la marche", ratio > TERRAIN.waterSlow - 0.15 && ratio < TERRAIN.waterSlow + 0.15, `rapport ${ratio.toFixed(2)} pour ${TERRAIN.waterSlow}`);
  }
  await dm.leave(); await hero.leave();
}

console.log(`\n${ok} vérifications réussies, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
