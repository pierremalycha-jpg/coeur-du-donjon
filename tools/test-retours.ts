// Test des retours du 08/12 : objets cassables (caisses, tonneaux, urnes, chandeliers), tir chargé de l'archère,
// équipement d'un objet par F (message qui nomme l'objet laissé au sol).
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-retours.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { BREAK, TILE } from "../shared/constants";
import { Grid } from "../shared/dungeon";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Archère" });
const fx: Record<string, any[]> = {};
hero.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
for (const r of [dm, hero]) for (const t of ["mimics", "err", "stats"]) r.onMessage(t, () => {});
dm.onMessage("fx", () => {});
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); await sleep(200);
hero.send("cls", { cls: "ranger" });
hero.send("rdy", { on: true }); dm.send("rdy", { on: true }); await sleep(4500);
dm.send("ready"); await sleep(400);
dm.send("test", { gates: 1, clear: true, time: 300 }); await sleep(300);
check(`partie lancée (phase ${s.phase})`, s.phase === "run");
const g = Grid.fromString(s.mapW, s.mapH, s.tiles);

let seq = 0;
const input = (o: any) => hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 0, k: 0, r: 0, ...o });
/** Place l'archère à 24 px d'un objet, sur une case libre, et renvoie l'angle vers lui. */
async function standBy(p: any) {
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    const x = p.x + dx * 24, y = p.y + dy * 24;
    if (g.isFloorAt(x, y)) { dm.send("test", { tp: { x, y } }); await sleep(250); return Math.atan2(p.y - y, p.x - x); }
  }
  return null;
}

// ── Objets cassables ──
const kinds = new Map<string, number>();
s.props.forEach((p: any) => kinds.set(p.kind, (kinds.get(p.kind) ?? 0) + 1));
check(`objets posés : ${[...kinds].map(([k, n]) => `${n} ${k}`).join(", ")}`, (kinds.get("urn") ?? 0) + (kinds.get("candle") ?? 0) > 0 && (kinds.get("crate") ?? 0) > 0);
check("chaque objet a ses PV", [...s.props.values()].every((p: any) => p.hp === (BREAK.hp[p.kind] ?? 1)));
// urne : une flèche la brise
const urnEntry = [...s.props.entries()].find(([, p]: any) => p.kind === "urn" || p.kind === "candle") as [string, any];
const a1 = await standBy(urnEntry[1]);
input({ a: 1, r: a1 }); await sleep(500);
check(`une flèche brise ${urnEntry[1].kind === "urn" ? "l'urne" : "le chandelier"} (fx break : ${fx.break?.length ?? 0})`, !s.props.has(urnEntry[0]) && (fx.break?.length ?? 0) === 1);
// caisse : deux coups
const crateEntry = [...s.props.entries()].find(([, p]: any) => p.kind === "crate") as [string, any];
const a2 = await standBy(crateEntry[1]);
input({ a: 1, r: a2 }); await sleep(500);
check(`caisse : 1er coup, elle tient (PV ${crateEntry[1].hp})`, s.props.has(crateEntry[0]) && crateEntry[1].hp === 1 && (fx.propHit?.length ?? 0) >= 1);
input({ a: 1, r: a2 }); await sleep(500);
check("caisse : 2e coup, elle se brise", !s.props.has(crateEntry[0]));
// le Maître ne peut pas soulever une urne
const urn2 = [...s.props.entries()].find(([, p]: any) => p.kind === "urn" || p.kind === "candle") as [string, any] | undefined;
if (urn2) { dm.send("dm", { a: "lift", id: urn2[0], x: 0, y: 0 }); await sleep(200); check("la main ne soulève pas une urne ni un chandelier", urn2[1].st === 0); }

// ── Tir chargé ──
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } }); await sleep(300);
const seen = new Set<string>();
const watch = setInterval(() => s.projectiles.forEach((p: any) => seen.add(p.kind)), 20);
input({ a: 1, r: 0 }); await sleep(450);
input({ c: 1, r: 0 }); await sleep(120);
clearInterval(watch);
check(`clic : flèche normale, relâché chargé : flèche lourde (${[...seen].join(", ")})`, seen.has("h_arrow") && seen.has("h_power"));
const swings = (fx.swing ?? []).filter((m) => m.id === hero.sessionId);
check("le tir chargé est annoncé aux autres (swing f=2)", swings.some((m) => m.f === 2));

// ── Équipement : un appui, un objet, et le message nomme ce qui reste au sol ──
const at = { x: me().x, y: me().y };
dm.send("test", { drop: 1, x: at.x, y: at.y, slot: "weapon" }); await sleep(400);
dm.send("test", { drop: 2, x: at.x + 6, y: at.y, slot: "weapon" }); await sleep(400);
const item = [...s.pickups.entries()].find(([, p]: any) => p.kind === "item") as [string, any];
hero.send("equip", { id: item[0] }); await sleep(300);
const eq = (fx.equip ?? []).at(-1);
check(`échange d'arme : « ${eq?.n} », « ${eq?.o} » reste au sol`, !!eq?.n && !!eq?.o);

console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
