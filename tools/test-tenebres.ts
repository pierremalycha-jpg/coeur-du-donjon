// Test du 09/12 : le pouvoir « Ténèbres » revient dans le grimoire du Maître (les torches s'éteignent,
// la vision des héros tombe de moitié pendant 9 s).
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-tenebres.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { GAME, LOBBY, POWER_KEYS, SPELLS, powerPool, visionNow } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
hero.onMessage("stats", () => {}); hero.onMessage("err", () => {}); hero.onMessage("mimics", () => {});
const s = dm.state;
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300);

check(`Ténèbres dans la réserve des deux doctrines (touche ${POWER_KEYS.dark.toUpperCase()})`, powerPool("necro").includes("dark") && powerPool("warlord").includes("dark"));
dm.send("build", { list: ["dark", "freeze", "gust"] }); await sleep(200);
check(`grimoire : ${[...s.rg.build].join(", ")}`, [...s.rg.build].join() === "dark,freeze,gust");
dm.send("dm", { a: "spell", k: "dark", x: 100, y: 100 }); await sleep(200);
check("au salon : sans effet", s.dark === 0 && s.cdDark === 0);

hero.send("rdy", { on: true }); dm.send("rdy", { on: true }); await sleep(LOBBY.countdown * 1000 + 600);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 300, mana: 100 }); await sleep(300);
const mana0 = s.mana;
dm.send("dm", { a: "spell", k: "dark", x: s.entranceX, y: s.entranceY }); await sleep(300);
check(`lancé : ${s.dark.toFixed(1)} s de noir, recharge ${s.cdDark.toFixed(0)} s, ${Math.round(mana0 - s.mana)} mana`,
  s.dark > SPELLS.dark.dur - 1 && s.cdDark > SPELLS.dark.cd - 2 && mana0 - s.mana >= SPELLS.dark.cost - 2 && mana0 - s.mana <= SPELLS.dark.cost + 1);
check("les héros sont prévenus (effet « dark »)", (fx.dark ?? 0) === 1);
check(`vision des héros : ${visionNow(s.dark)} px au lieu de ${GAME.heroVision}`, visionNow(s.dark) === GAME.heroVision * SPELLS.dark.vision && visionNow(0) === GAME.heroVision);
const n = errs.length;
dm.send("test", { mana: 100 }); await sleep(100);
dm.send("dm", { a: "spell", k: "dark", x: s.entranceX, y: s.entranceY }); await sleep(200);
check(`relancé trop tôt : refusé (« ${errs.at(-1)} »)`, errs.length === n + 1 && /prêt/.test(errs.at(-1) ?? ""));
await sleep(SPELLS.dark.dur * 1000);
check("les torches se rallument à la fin du sort", s.dark === 0 && s.cdDark > 0);

console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
