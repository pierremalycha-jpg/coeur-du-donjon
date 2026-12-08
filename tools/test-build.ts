// Test du 08/12 : salon « Prêt », grimoire du Maître (3 emplacements) et marchand, Sabotage de levier et chaînes,
// points de compétence des héros dépensés au camp.
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-build.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { CHAINS, GRIMOIRE, HERO, LOBBY, MERCHANT, SPELLS, TILE } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const fx: Record<string, number> = {}; const errs: string[] = [];
hero.onMessage("fx", (m: any) => { fx[m.t] = (fx[m.t] ?? 0) + 1; });
dm.onMessage("fx", () => {}); dm.onMessage("mimics", () => {}); dm.onMessage("err", (m: any) => errs.push(m.m));
hero.onMessage("stats", () => {}); hero.onMessage("err", () => {});
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300);

// ── Grimoire au salon ──
check(`grimoire par défaut : ${[...s.rg.build].join(", ")}`, s.rg.build.length === GRIMOIRE.slots && s.rg.build.includes("raise"));
dm.send("build", { list: ["sabotage", "curse", "freeze"] }); await sleep(200);
check(`grimoire choisi : ${[...s.rg.build].join(", ")}`, [...s.rg.build].join() === "sabotage,curse,freeze");
dm.send("build", { list: ["sabotage", "warcry", "freeze"] }); await sleep(200);
check("pouvoir de l'autre doctrine refusé", [...s.rg.build].join() === "sabotage,curse,freeze");
hero.send("build", { list: ["gust", "curse", "freeze"] }); await sleep(200);
check("un héros ne touche pas au grimoire", [...s.rg.build].join() === "sabotage,curse,freeze");

// ── Prêt ──
hero.send("rdy", { on: true }); await sleep(200);
check("un seul prêt : pas de compte à rebours", s.rg.go === 0 && s.phase === "lobby");
dm.send("rdy", { on: true }); await sleep(200);
check(`tous prêts : compte à rebours (${s.rg.go.toFixed(1)} s)`, s.rg.go > 0 && s.rg.go <= LOBBY.countdown);
dm.send("minutes", { m: 5 }); await sleep(200);
check("le Maître change la durée : tout le monde redevient « pas prêt »", s.rg.go === 0 && !me().ready && !s.players.get(dm.sessionId).ready);
hero.send("rdy", { on: true }); dm.send("rdy", { on: true }); await sleep(200);
hero.send("rdy", { on: false }); await sleep(200);
check("un joueur se rétracte : compte à rebours annulé", s.rg.go === 0 && s.phase === "lobby");
hero.send("rdy", { on: true }); await sleep(LOBBY.countdown * 1000 + 600);
check(`lancement après le compte à rebours (phase ${s.phase})`, s.phase === "prep");

// ── Points de compétence au camp ──
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 300 }); await sleep(200);
const lever = [...s.features.values()].find((f: any) => f.kind === "lever");
const far = { x: lever.x, y: lever.y + 10 };
dm.send("test", { heroXp: 400 }); await sleep(200);
const pts = me().picks;
check(`des niveaux → ${pts} points de compétence`, pts >= 1 && me().choices.length === 0);
// au milieu du donjon, loin du camp
dm.send("test", { tp: { x: s.heart.x - 8 * TILE, y: s.heart.y } }); await sleep(250);
hero.send("pick", { id: "vigor" }); await sleep(200);
const outCamp = me().picks === pts;
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } }); await sleep(250);
hero.send("pick", { id: "vigor" }); await sleep(200);
check(`hors du camp : refusé (${outCamp}) ; à l'entrée : dépensé (${me().picks}/${pts})`, outCamp && me().picks === pts - 1 && me().perks.get("vigor") === 1);
hero.send("pick", { id: "multishot" }); await sleep(150);
check("compétence d'une autre classe refusée", !me().perks.get("multishot"));

// ── Levier : actionné, saboté, relancé sans nouvelle récompense, enchaîné ──
let t = Date.now();
const p0 = me().picks;
while (Date.now() - t < 4000 && lever.v < 2) { dm.send("test", { tp: far, heroHp: 999 }); await sleep(100); }
await sleep(150);
check(`levier actionné : +${me().picks - p0} point`, lever.v === 2 && me().picks === p0 + HERO.leverPerk);
// le Maître essaie de saboter alors qu'un héros garde le levier
dm.send("test", { mana: 120 }); await sleep(100);
dm.send("dm", { a: "spell", k: "sabotage", x: lever.x, y: lever.y }); await sleep(200);
check(`sabotage refusé : levier gardé (« ${errs.at(-1)} »)`, lever.sab === 0 && /garde/.test(errs.at(-1) ?? ""));
// le héros part ; Gel n'est pas dans le grimoire
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY } }); await sleep(250);
check(`chaînes commencées puis relâchées (${lever.chain.toFixed(2)})`, lever.chain > 0 && lever.chain < 1);
dm.send("dm", { a: "spell", k: "gust", x: s.entranceX + 9 * TILE, y: s.entranceY }); await sleep(150);
check(`Bourrasque hors du grimoire refusée (« ${errs.at(-1)} »)`, /grimoire/.test(errs.at(-1) ?? ""));
const mana0 = s.mana;
dm.send("dm", { a: "spell", k: "sabotage", x: lever.x, y: lever.y }); await sleep(300);
check(`sabotage lancé (${lever.sab.toFixed(2)}, mana ${Math.round(mana0)} → ${Math.round(s.mana)}, alerte héros ${fx.sabwarn ?? 0})`, lever.sab > 0 && s.mana < mana0 && (fx.sabwarn ?? 0) === 1);
await sleep(SPELLS.sabotage.time * 1000 + 400);
check(`levier saboté : il retombe (${lever.v})`, lever.v < 2 && (fx.sabotage ?? 0) === 1);
const p1 = me().picks;
t = Date.now();
while (Date.now() - t < 4000 && lever.v < 2) { dm.send("test", { tp: far, heroHp: 999 }); await sleep(100); }
await sleep(150);
check(`levier relancé sans nouveau point (${me().picks - p1})`, lever.v === 2 && me().picks === p1);
t = Date.now();
while (Date.now() - t < (CHAINS.time + 2) * 1000 && lever.chain < 1) { dm.send("test", { tp: far, heroHp: 999 }); await sleep(150); }
check(`levier enchaîné en restant ${CHAINS.time} s (${fx.chain ?? 0})`, lever.chain >= 1 && (fx.chain ?? 0) >= 1);
dm.send("test", { tp: { x: s.entranceX, y: s.entranceY }, cdSab: 0, mana: 120 }); await sleep(250);
dm.send("dm", { a: "spell", k: "sabotage", x: lever.x, y: lever.y }); await sleep(200);
check(`levier enchaîné : sabotage refusé (« ${errs.at(-1)} »)`, lever.sab === 0 && /enchaîné/.test(errs.at(-1) ?? ""));

// ── Marchand des ombres ──
dm.send("test", { gold: 0 }); await sleep(100);
dm.send("test", { dmxp: 200 }); await sleep(200);
check(`un niveau → ${s.gold} or`, s.gold === MERCHANT.goldPerLevel);
dm.send("shop", { k: "rank", id: "sabotage" }); await sleep(200);
check("pas assez d'or : rien acheté", !s.rg.ranks.get("sabotage") && s.gold === MERCHANT.goldPerLevel);
dm.send("test", { gold: 200 }); await sleep(100);
dm.send("shop", { k: "rank", id: "sabotage" }); await sleep(200);
check(`Sabotage rang II acheté (${MERCHANT.rank[2]} or, reste ${s.gold})`, s.rg.ranks.get("sabotage") === 2 && s.gold === 200 - MERCHANT.rank[2]);
dm.send("test", { gold: 500 }); await sleep(100);
dm.send("shop", { k: "slot", id: "gust" }); await sleep(200);
check(`4e emplacement : ${[...s.rg.build].join(", ")}`, s.rg.build.length === 4 && s.rg.build.includes("gust"));
dm.send("shop", { k: "slot", id: "raise" }); await sleep(200);
check("pas de 5e emplacement", s.rg.build.length === 4);
dm.send("shop", { k: "talent", id: "fangs" }); await sleep(200);
check(`talent acheté (reste ${s.gold} or)`, s.dmTalents.get("fangs") === 1 && s.gold === 500 - MERCHANT.slot - MERCHANT.talent);

console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
