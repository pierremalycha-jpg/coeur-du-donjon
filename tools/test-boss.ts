// Test ciblé des trois boss (Gardien, Liche, Reine araignée) : réveil à 50 %,
// bouclier sur le cœur, attaques sur le héros, rage, mort et cœur de nouveau
// vulnérable. Usage : lancer le serveur avec CDD_TEST=1 (raccourcis de test), puis
//   npx tsx tools/test-boss.ts [boss|lich|spider]   (sans argument : les trois)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { HERO, MONSTERS, isBoss } from "../shared/constants";
import { Grid, lineOfSight } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
const SIGNATURE: Record<string, string[]> = { boss: ["slam:boss", "charge", "bossNova"], lich: ["volley", "blink"], spider: ["slam:spider", "leap", "spit"] };

async function run(kind: string) {
  console.log(`\n── ${MONSTERS[kind as "boss"].name} ──`);
  const dm: any = await client.create("dungeon", { name: "MJ" });
  const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
  const fx: Record<string, number> = {};
  hero.onMessage("fx", (m: any) => {
    const k = m.t === "die" || m.t === "slam" ? `${m.t}:${m.k}` : m.t;
    fx[k] = (fx[k] ?? 0) + 1;
    if (m.t === "die" && m.o === hero.sessionId) fx.myKill = (fx.myKill ?? 0) + 1;   // coup final signé (marque de K.O. côté client)
  });
  dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
  dm.onMessage("err", (m: any) => console.log("refus MJ :", m.m));
  dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
  await sleep(300);
  dm.send("boss", { k: kind });          // choix du boss par le Maître, au salon
  hero.send("boss", { k: "boss" });      // un héros ne peut pas choisir : ignoré
  await sleep(300);
  const s = dm.state;
  let ok = true;
  const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
  check(`le Maître choisit le boss (${s.bossKind})`, s.bossKind === kind);
  dm.send("start"); await sleep(500);
  dm.send("ready"); await sleep(500);
  const H = { x: s.heart.x, y: s.heart.y };
  const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
  /** Case dégagée à distance d du boss, en vue directe (sinon il ne tire pas). */
  const spotNear = (bx: number, by: number, d: number) => {
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12, x = bx + Math.cos(a) * d, y = by + Math.sin(a) * d;
      if (grid.isFloorAt(x, y) && !grid.circleHitsWall(x, y, HERO.radius + 2) && lineOfSight(grid, bx, by, x, y)) return { x, y };
    }
    return { x: bx + d, y: by };
  };
  let seq = 0;
  const boss = () => [...s.monsters.values()].find((m: any) => isBoss(m.kind)) as any;
  const me = () => s.players.get(hero.sessionId);
  async function hit(x: number, y: number, ms: number, from?: { x: number; y: number }) {
    const t = Date.now();
    while (Date.now() - t < ms) {
      if (from) dm.send("test", { tp: from });
      const p = me();
      hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 1, k: 0, r: Math.atan2(y - p.y, x - p.x) });
      await sleep(1000 / 60);
    }
  }

  // 1. Réveil à mi-vie
  check("pas de boss au départ", !boss());
  dm.send("test", { heart: s.heart.maxHp * 0.5 });
  await sleep(400);
  const b = boss();
  check(`${MONSTERS[kind as "boss"].name} se réveille (PV ${b?.hp}/${b?.maxHp})`, !!b && b.kind === kind && fx.boss === 1);

  // 2. Bouclier : le héros frappe le cœur à bout portant, sans effet
  const hp0 = s.heart.hp;
  await hit(H.x, H.y, 1200, { x: H.x - 44, y: H.y });
  check(`cœur intact sous le bouclier (${fx.shield ?? 0} chocs de bouclier)`, s.heart.hp === hp0 && (fx.shield ?? 0) > 0);

  // 3. Le boss attaque le héros resté à distance moyenne (on le soigne pour qu'il tienne)
  const t3 = Date.now();
  while (Date.now() - t3 < 14000 && !(fx.hurt && SIGNATURE[kind].some((k) => fx[k]))) {
    const bb = boss(); if (!bb) break;
    const d = kind === "lich" ? 150 : 50;
    dm.send("test", { tp: spotNear(bb.x, bb.y, d), heroHp: 999 });
    hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 0, k: 0, r: 0 });
    await sleep(120);
  }
  const sig = SIGNATURE[kind].map((k) => `${k} ${fx[k] ?? 0}`).join(", ");
  check(`le boss attaque (${sig}) — héros touché ${fx.hurt ?? 0} fois`, (fx.hurt ?? 0) > 0 && SIGNATURE[kind].some((k) => fx[k]));
  if (kind === "lich") {
    // trop près : la Liche se téléporte
    const t = Date.now();
    while (Date.now() - t < 9000 && !fx.blink) {
      const bb = boss(); if (!bb) break;
      dm.send("test", { tp: spotNear(bb.x, bb.y, 40), heroHp: 999 });
      await sleep(150);
    }
    check(`la Liche se téléporte quand on l'approche (${fx.blink ?? 0})`, (fx.blink ?? 0) > 0);
  }
  if (kind === "spider") {
    const t = Date.now();
    while (Date.now() - t < 12000 && !(fx.web && fx.leap)) {
      const bb = boss(); if (!bb) break;
      dm.send("test", { tp: spotNear(bb.x, bb.y, 140), heroHp: 999 });
      await sleep(150);
    }
    check(`la Reine bondit (${fx.leap ?? 0}) et tisse des toiles (${fx.web ?? 0}, zones ${s.zones.size})`, (fx.leap ?? 0) > 0 && (fx.web ?? 0) > 0);
  }

  // 4. Rage sous 50 % de ses PV, puis mise à mort
  dm.send("test", { bossHp: Math.floor(b.maxHp * 0.4) });
  const t4 = Date.now();
  while (Date.now() - t4 < 3000 && !fx.bossRage) await sleep(50);
  check("le boss entre en rage", (fx.bossRage ?? 0) === 1);
  const t5 = Date.now();
  while (boss() && Date.now() - t5 < 10000) {
    dm.send("test", { bossHp: 5, heroHp: 999 });
    const bb = boss(); if (!bb) break;
    await hit(bb.x, bb.y, 200, { x: bb.x - 40, y: bb.y });
  }
  check(`le boss meurt (effet « die:${kind} » : ${fx[`die:${kind}`] ?? 0})`, !boss() && (fx[`die:${kind}`] ?? 0) === 1);
  check("le coup final est attribué au héros (marque de K.O.)", (fx.myKill ?? 0) >= 1);

  // 5. Le cœur est de nouveau vulnérable
  const hp1 = s.heart.hp;
  await hit(H.x, H.y, 1500, { x: H.x - 44, y: H.y });
  check(`le cœur reprend des dégâts (${Math.round(hp1)} → ${Math.round(s.heart.hp)})`, s.heart.hp < hp1);
  check("pas de second réveil", (fx.boss ?? 0) === 1);
  await hero.leave(); await dm.leave();
  return ok;
}

const kinds = process.argv[2] ? [process.argv[2]] : ["boss", "lich", "spider"];
let all = true;
for (const k of kinds) all = (await run(k)) && all;
console.log(all ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(all ? 0 : 1);
