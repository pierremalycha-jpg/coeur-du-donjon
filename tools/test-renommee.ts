// Test de la renommée du Maître : rang et talents de départ validés par le serveur, renommée gagnée en fin de partie.
// Usage : lancer le serveur avec CDD_TEST=1, puis  npx tsx tools/test-renommee.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { DM_RANKS, GAME, RENOWN, dmRankOf, dmStartPool, dmStartValid, renownFor } from "../shared/constants";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const client = new Client("http://localhost:2567");
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

// ── Règles partagées ──
check(`rangs : 0 → ${DM_RANKS[dmRankOf(0)].title}, 449 → ${DM_RANKS[dmRankOf(449)].title}, 450 → ${DM_RANKS[dmRankOf(450)].title}, 99999 → ${DM_RANKS[dmRankOf(99999)].title}`,
  dmRankOf(0) === 0 && dmRankOf(449) === 2 && dmRankOf(450) === 3 && dmRankOf(99999) === DM_RANKS.length - 1);
check("rang 1 : aucun talent de départ, même demandé", dmStartValid(0, ["reserves"]).length === 0 && dmStartPool(0).length === 0);

const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Testeur" });
const renown: any[] = [], heroRenown: any[] = [];
dm.onMessage("fx", () => {}); hero.onMessage("fx", () => {}); dm.onMessage("mimics", () => {});
dm.onMessage("err", () => {}); hero.onMessage("err", () => {});
dm.onMessage("renown", (m: any) => renown.push(m));
hero.onMessage("renown", (m: any) => heroRenown.push(m));
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" });
await sleep(300);
const s = dm.state;
const meDm = () => s.players.get(dm.sessionId), meHero = () => s.players.get(hero.sessionId);

// ── Profil annoncé au salon, revalidé par le serveur ──
dm.send("dmprofile", { xp: 500, start: ["colossus", "horde", "souls"] });
await sleep(200);
check(`500 de renommée : ${DM_RANKS[meDm().dmRank].title}, départ [${[...meDm().dmStart]}] (colossus refusé, 1 emplacement)`,
  meDm().dmRank === 3 && [...meDm().dmStart].join() === "horde");
dm.send("dmprofile", { xp: "n'importe quoi", start: "reserves" });
await sleep(200);
check("profil invalide : rang 1, rien au départ", meDm().dmRank === 0 && meDm().dmStart.length === 0);
dm.send("dmprofile", { xp: 900, start: ["reserves", "reserves", "hourglass", "fangs", "traps"] });
hero.send("dmprofile", { xp: 5000, start: ["colossus"] });
await sleep(200);
check(`900 de renommée : ${DM_RANKS[meDm().dmRank].title}, départ [${[...meDm().dmStart]}] (sans doublon ni Sablier, 2 emplacements)`,
  meDm().dmRank === 4 && [...meDm().dmStart].join() === "reserves,fangs");

// ── Début de partie : les talents de départ sont acquis ──
dm.send("start"); await sleep(500);
const tal = () => [...s.dmTalents.entries()].map(([k, v]: any) => `${k}:${v}`).sort().join();
check(`talents de départ acquis (${tal()}), ceux du héros ignorés`, tal() === "fangs:1,reserves:1");
check(`Réserves abyssales dès le départ : mana max ${s.manaMax}, mana ${Math.round(s.mana)}`, s.manaMax === GAME.manaMax + 30 && Math.abs(s.mana - (GAME.manaStart + 30)) < 1);
dm.send("dmprofile", { xp: 0, start: [] }); await sleep(150);
check("profil figé une fois la partie lancée", meDm().dmRank === 4);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 200 }); await sleep(150);

// ── Fin de partie : renommée ──
dm.send("test", { dmxp: 400 }); await sleep(200);   // quelques niveaux
const t0 = Date.now();
while (Date.now() - t0 < 8000 && s.dmKos < 1) {
  dm.send("test", { heroHp: 1, spawn: { k: "grunt", x: meHero().x + 24, y: meHero().y } });
  await sleep(400);
}
check(`héros mis K.O. comptés (${s.dmKos})`, s.dmKos >= 1);
dm.send("test", { clear: true }); await sleep(100);
const lvl = s.dmLevel, kos = s.dmKos;
dm.send("test", { time: 0.2 });
while (s.phase !== "end") await sleep(100);
await sleep(200);
const want = renownFor(lvl, kos, true);
check(`victoire du Maître niveau ${lvl}, ${kos} K.O. : +${renown[0]?.v} renommée (attendu ${RENOWN.base} + ${RENOWN.perLevel}×${lvl - 1} + ${RENOWN.perKo}×${kos} + ${RENOWN.win} = ${want})`,
  renown.length === 1 && renown[0].v === want && renown[0].won === true && s.dmRenown === want);
check("le héros ne reçoit pas de renommée", heroRenown.length === 0);
check("défaite : pas de prime de victoire", renownFor(lvl, kos, false) === want - RENOWN.win);

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
await hero.leave(); await dm.leave();
process.exit(ok ? 0 : 1);
