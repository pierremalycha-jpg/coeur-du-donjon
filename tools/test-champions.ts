// Champions, Gel, Bourrasque et caisses lancées par la main du Maître.
// Usage : npx tsx tools/test-champions.ts [url]   (serveur lancé avec CDD_TEST=1 ; CDD_SPEED=4 pour aller plus vite)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { CHAMP, CRATE, MONSTERS, SPELLS, TILE } from "../shared/constants";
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
const fx: Record<string, any[]> = {};
let stats: any = null;
dm.onMessage("err", (m: any) => errs.push(m.m));
dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
dm.onMessage("stats", (m: any) => { stats = m; });
dm.onMessage("mimics", () => {}); dm.onMessage("renown", () => {});
hero.onMessage("fx", () => {}); hero.onMessage("mimics", () => {}); hero.onMessage("err", () => {}); hero.onMessage("stats", () => {});
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
await sleep(300);
dm.send("start"); await sleep(500);
const s = dm.state;
const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
const champs = () => [...s.monsters.entries()].filter(([, m]: any) => ["warlord", "bonelord", "blackknight"].includes(m.kind)) as [string, any][];
const heroP = () => s.players.get(hero.sessionId);
// sol dégagé loin de l'entrée et du cœur
const open = (x: number, y: number, r: number) => {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (grid.tiles[(Math.floor((y + dy * r) / TILE)) * grid.w + Math.floor((x + dx * r) / TILE)] !== 1) return false;
  return true;
};
/** Centre de la tuile de sol la plus proche (le héros n'est jamais téléporté dans un mur). */
const floorNear = (x: number, y: number) => {
  const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
  for (let r = 0; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const i = (ty + dy) * grid.w + tx + dx;
    if (grid.tiles[i] === 1 && open((tx + dx + 0.5) * TILE, (ty + dy + 0.5) * TILE, 10)) return { x: (tx + dx + 0.5) * TILE, y: (ty + dy + 0.5) * TILE };
  }
  return { x, y };
};
const spots: { x: number; y: number }[] = [];
for (let i = 0; i < ent.length && spots.length < 6; i += 5) {
  if (ent[i] < 30 || grid.tiles[i] !== 1) continue;
  const x = (i % grid.w + 0.5) * TILE, y = (Math.floor(i / grid.w) + 0.5) * TILE;
  if (Math.hypot(x - s.heart.x, y - s.heart.y) < 5 * TILE || !open(x, y, 24)) continue;
  if (spots.some((p) => Math.hypot(p.x - x, p.y - y) < 10 * TILE)) continue;
  spots.push({ x, y });
}
check(`emplacements trouvés : ${spots.length}`, spots.length >= 3);

// ── Caisses générées ────────────────────────────────────────
const props = [...s.props.entries()] as [string, any][];
check(`caisses et tonneaux posés dans le donjon : ${props.length} (${props.filter(([, p]) => p.kind === "barrel").length} tonneaux)`, props.length >= Math.round(12 * (s.mapW * s.mapH) / (128 * 96)));   // carte à la taille du groupe (vision C12)

// ── Champions en préparation ────────────────────────────────
const gold0 = s.gold;
dm.send("dm", { a: "champ", k: "warlord", x: spots[0].x, y: spots[0].y }); await sleep(300);
check(`champion posé en préparation, or ${gold0} → ${s.gold}`, champs().length === 1 && gold0 - s.gold === CHAMP.prepCost);
const [, w] = champs()[0] ?? [];
check(`Seigneur ogre : ${w?.maxHp} PV (base ${MONSTERS.warlord.hp})`, w?.kind === "warlord" && w.maxHp >= MONSTERS.warlord.hp);
dm.send("dm", { a: "champ", k: "bonelord", x: spots[1].x, y: spots[1].y }); await sleep(300);
check(`2e champion refusé au niveau 1 (« ${errs.at(-1)} »)`, champs().length === 1 && /Pas plus de 1 champion/.test(errs.at(-1) ?? ""));

// Le héros envoie ses entrées à 60 Hz, comme un vrai client (le Gel s'écoule au fil des entrées)
let seq = 1, inp = { mx: 0, my: 0, d: 0, a: 0 };
const pump = setInterval(() => hero.send("in", { s: seq++, ...inp, k: 0, r: 0 }), 1000 / 60 / speed);
// ── Ouverture : le héros approche de l'ogre ────────────────
dm.send("ready"); await sleep(400);
check(`partie lancée (${s.phase})`, s.phase === "run");
dm.send("test", { mana: 120 });
const wid = champs()[0][0];
dm.send("test", { tp: floorNear(w.x + 2 * TILE, w.y) });
let quake = false, hp0 = heroP().hp;
for (let i = 0; i < 40 && !quake; i++) {
  await sleep(250);
  const m = s.monsters.get(wid);
  if (m && m.st === 1 && m.atk === 7) quake = true;
  // le héros reste collé à l'ogre (sinon il est repoussé)
  if (m && Math.hypot(heroP().x - m.x, heroP().y - m.y) > 3 * TILE) dm.send("test", { tp: floorNear(m.x + 1.5 * TILE, m.y) });
}
check(`l'ogre prépare son Séisme (cercle annoncé) — ogre ${JSON.stringify(s.monsters.get(wid) && { x: Math.round(s.monsters.get(wid).x), y: Math.round(s.monsters.get(wid).y), st: s.monsters.get(wid).st })}, héros ${Math.round(heroP().x)},${Math.round(heroP().y)}`, quake);
await sleep((CHAMP.quake.windup + 0.6) * 1000);
check(`le Séisme frappe (${fx.bossNova?.length ?? 0} onde) — PV du héros ${Math.round(hp0)} → ${Math.round(heroP().hp)}`, (fx.bossNova?.length ?? 0) > 0);
// on l'achève : coffre au sol
dm.send("test", { heroHp: 999 });
const chests0 = [...s.pickups.values()].filter((p: any) => p.kind === "chest").length;
const m0 = s.monsters.get(wid);
if (m0) { dm.send("test", { tp: { x: m0.x + TILE, y: m0.y } }); }
// fin rapide : PV de l'ogre à 1 puis un coup du héros
for (let i = 0; i < 30 && s.monsters.has(wid); i++) {
  const m = s.monsters.get(wid);
  if (m) dm.send("test", { champHp: 1, tp: floorNear(m.x - 1.2 * TILE, m.y) });
  inp.a = 1;
  await sleep(200);
}
inp.a = 0;
check("l'ogre est vaincu par le héros", !s.monsters.has(wid) && (fx.champdown?.length ?? 0) > 0);
await sleep(300);
// vision C1 : un champion vaincu lâche une gerbe de butin (1 rare ou légendaire + 3 objets ordinaires)
const loot = [...s.pickups.values()].filter((p: any) => p.kind === "item").map((p: any) => JSON.parse(p.data).r);
const equipped = (fx.equip ?? []).length;
check(`il lâche une gerbe de butin (${loot.length} au sol [${loot.join(",")}], ${equipped} équipé(s))`, loot.length + equipped >= 4 && (loot.some((r: number) => r >= 2) || equipped > 0));

// ── Champion en partie : recharge et distance aux héros ────
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY }, mana: 120 });
await sleep(200);
dm.send("dm", { a: "champ", k: "blackknight", x: spots[2].x, y: spots[2].y }); await sleep(300);
check(`Chevalier noir posé en partie (mana ${Math.round(s.mana)})`, champs().length === 1 && champs()[0][1].kind === "blackknight");
dm.send("test", { mana: 120 });
dm.send("dm", { a: "champ", k: "bonelord", x: spots[1].x, y: spots[1].y }); await sleep(300);
check(`un autre champion refusé (« ${errs.at(-1)} »)`, champs().length === 1);

// ── Gel : annoncé, fige, puis immunité ──────────────────────
dm.send("test", { tp: spots[3] ?? spots[0], clear: true }); await sleep(300);
const P = heroP();
const fx0 = { x: P.x, y: P.y };
dm.send("test", { mana: 120 });
dm.send("dm", { a: "spell", k: "freeze", x: fx0.x, y: fx0.y }); await sleep(150);
check(`Gel annoncé au sol (${fx.freezewarn?.length ?? 0})`, (fx.freezewarn?.length ?? 0) === 1 && (heroP().frozen ?? 0) === 0);
await sleep((SPELLS.freeze.delay + 0.3) * 1000);
check(`héros gelé (${heroP().frozen.toFixed(2)} s)`, heroP().frozen > 0.5);
// gelé : il ne bouge pas même s'il appuie sur avancer
const x0 = heroP().x;
inp = { mx: 1, my: 0, d: 1, a: 1 };
await sleep(400);
check(`gelé : le héros ne bouge pas (${Math.round(x0)} → ${Math.round(heroP().x)})`, Math.abs(heroP().x - x0) < 2);
inp = { mx: 0, my: 0, d: 0, a: 0 };
await sleep((SPELLS.freeze.dur + 0.2) * 1000);
check(`dégel (${heroP().frozen.toFixed(2)} s)`, heroP().frozen === 0);
dm.send("test", { mana: 120, cdFreeze: 0 });
await sleep(100);
dm.send("dm", { a: "spell", k: "freeze", x: heroP().x, y: heroP().y }); await sleep((SPELLS.freeze.delay + 0.3) * 1000);
check(`immunité : pas de second gel tout de suite (${heroP().frozen.toFixed(2)} s, ${fx.freeze?.at(-1)?.ids?.length ?? "?"} touché)`, heroP().frozen === 0);
await sleep(300);
// ── Bourrasque : repousse ───────────────────────────────────
const g0 = { x: heroP().x, y: heroP().y };
dm.send("test", { mana: 120 });
dm.send("test", { doctrine: "warlord" }); await sleep(100);
dm.send("dm", { a: "spell", k: "gust", x: g0.x - 30, y: g0.y }); await sleep((SPELLS.gust.delay + 0.6) * 1000);
check(`Bourrasque : héros repoussé de ${Math.round(Math.hypot(heroP().x - g0.x, heroP().y - g0.y))} px`, Math.hypot(heroP().x - g0.x, heroP().y - g0.y) > 30);
dm.send("test", { doctrine: "necro" });

// ── Caisse : saisie, lancer, impact ─────────────────────────
dm.send("test", { heroHp: 999, mana: 120 });
await sleep(200);
const hp = heroP();
let best: [string, any] | null = null, bd = Infinity;
s.props.forEach((p: any, id: string) => { const d = Math.hypot(p.x - hp.x, p.y - hp.y); if (p.st === 0 && (p.kind === "crate" || p.kind === "barrel") && d < bd) { bd = d; best = [id, p]; } });
const [cid, crate] = best!;
// le héros vient se placer à 4 tuiles de la caisse (dans la portée du lancer)
const tgt = { x: crate.x + 4 * TILE, y: crate.y };
const ok4 = grid.tiles[Math.floor(tgt.y / TILE) * grid.w + Math.floor(tgt.x / TILE)] === 1;
const aim = floorNear(ok4 ? tgt.x : crate.x, ok4 ? tgt.y : crate.y + TILE);
dm.send("test", { tp: aim, heroHp: 999 });
await sleep(200);
dm.send("dm", { a: "lift", id: cid, x: crate.x, y: crate.y }); await sleep(200);
check(`caisse soulevée (st ${s.props.get(cid)?.st}, z ${s.props.get(cid)?.z})`, s.props.get(cid)?.st === 1 && s.props.get(cid)?.z === CRATE.liftZ);
const hpBefore = heroP().hp, mana0 = s.mana;
dm.send("dm", { a: "throw", id: cid, x: heroP().x, y: heroP().y }); await sleep(150);
check(`caisse en vol (st ${s.props.get(cid)?.st}, ${errs.at(-1)}), mana ${Math.round(mana0)} → ${Math.round(s.mana)}`, s.props.get(cid)?.st === 2);
await sleep(1500);
check(`impact : la caisse se brise (${fx.smash?.length ?? 0})`, !s.props.has(cid) && (fx.smash?.length ?? 0) === 1);
check(`… et touche le héros immobile (${Math.round(hpBefore)} → ${Math.round(heroP().hp)} PV)`, heroP().hp < hpBefore);
// trop loin
let far: [string, any] | null = null;
s.props.forEach((p: any, id: string) => { if (!far && p.st === 0 && (p.kind === "crate" || p.kind === "barrel") && Math.hypot(p.x - heroP().x, p.y - heroP().y) > CRATE.range + 2 * TILE) far = [id, p]; });
if (far) {
  dm.send("test", { mana: 120 });
  await sleep(CRATE.cd * 1000 + 100);
  dm.send("dm", { a: "throw", id: far[0], x: heroP().x, y: heroP().y }); await sleep(200);
  check(`lancer trop lointain refusé (« ${errs.at(-1)} »)`, /Trop loin/.test(errs.at(-1) ?? ""));
}

// ── Statistiques de fin ─────────────────────────────────────
dm.send("test", { time: 0 }); await sleep(800);
check(`stats du Maître : ${stats?.dm?.champs} champions, ${stats?.dm?.frozen} gelé, ${stats?.dm?.crateHits}/${stats?.dm?.thrown} caisses`, stats?.dm?.champs === 2 && stats?.dm?.frozen === 1 && stats?.dm?.thrown >= 1 && stats?.dm?.crateHits >= 1);
check(`stats du héros : ${stats?.heroes?.[0]?.champs} champion abattu`, stats?.heroes?.[0]?.champs === 1);
clearInterval(pump);
await dm.leave(); await hero.leave();
console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
