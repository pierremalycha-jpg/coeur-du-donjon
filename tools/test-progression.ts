// Progression hors partie (roadmap, phase 2) : Éclats, Arbre des Ténèbres, maîtrise de classe, contrats du jour,
// hauts faits, rythme sur une centaine de parties ; puis, serveur lancé, les verrous du salon et le résultat envoyé aux invités.
// Usage : npx tsx tools/test-progression.ts            (règles seules, sans serveur)
//         npx tsx tools/test-progression.ts http://localhost:2567   (serveur lancé avec CDD_TEST=1)
import { DM_RANKS, HERO_RENOWN, dmRankOf, heroRankOf } from "../shared/constants";
import { blankProfile, buyNode, capImport, dailyContracts, sanitizeProfile, settle, type Profile } from "../shared/profile";
import { CONTRACTS, DM_TREE, MASTERY, SHARDS, contractsFor, masteryOf, masteryXp, owns, type GameResult } from "../shared/progression";

let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const dmGame = (won: boolean, extra: Record<string, number> = {}, renown = 110): GameResult =>
  ({ role: "dm", won, renown, stats: { lvl: 5, kos: 3, traps: 6, born: 30, frozen: 1, thrown: 1, champs: 1, lairs: 1, ...extra } });
const heroGame = (cls: string, won: boolean, extra: Record<string, number> = {}, renown = 60): GameResult =>
  ({ role: "hero", won, renown, cls, stats: { kills: 30, levers: 2, chests: 4, heart: 600, downs: 2, lairs: 1, champs: 0, ...extra } });

// ── Maîtrise ──
check(`maîtrise : niveau 1 à 0, 2 à ${masteryXp(2)}, 20 à ${masteryXp(20)} de renommée de classe`, masteryOf(0) === 1 && masteryOf(masteryXp(2)) === 2 && masteryOf(masteryXp(20)) === 20 && masteryOf(1e9) === MASTERY.max);
check(`maîtrise 20 ≈ 25 parties d'une classe (à 60 de renommée : ${Math.round(masteryXp(20) / 60)})`, masteryXp(20) / 60 >= 20 && masteryXp(20) / 60 <= 32);

// ── Contrats du jour ──
const a = contractsFor("2026-12-09", "hero"), b = contractsFor("2026-12-09", "hero"), d = contractsFor("2026-12-09", "dm");
check(`contrats du jour fixes (${a.join(", ")}) et distincts`, a.join() === b.join() && new Set(a).size === 3 && a.every((id) => id.startsWith("h-")));
check(`contrats du Maître (${d.join(", ")})`, new Set(d).size === 3 && d.every((id) => id.startsWith("d-")));
const days = new Set(Array.from({ length: 14 }, (_, i) => contractsFor(`2026-12-${String(i + 1).padStart(2, "0")}`, "hero").join()));
check(`ils changent d'un jour à l'autre (${days.size} tirages différents sur 14 jours)`, days.size >= 10);

// ── Une partie : renommée, Éclats, bonus du jour, cumuls ──
let p = blankProfile();
let out = settle(p, dmGame(true), "2026-12-09");
check(`victoire du Maître : +${out.report.shardsTotal} Éclats (${out.report.shards.map((s) => `${s.label} ${s.v}`).join(", ")})`,
  out.profile.shards === out.report.shardsTotal && out.report.shards.some((s) => s.label === "Première partie du jour") && out.report.achievements.includes("first-dm-win"));
check("cumuls du Maître comptés", out.profile.career["dm.kos"] === 3 && out.profile.career["dm.traps"] === 6 && !out.profile.career["hero.kills"]);
p = out.profile;
out = settle(p, dmGame(false), "2026-12-09");
check(`deuxième partie du jour : pas de bonus du jour (${out.report.shards.map((s) => s.label).join(", ")})`, !out.report.shards.some((s) => s.label === "Première partie du jour") && out.report.shards[0].v === SHARDS.game);
out = settle(out.profile, dmGame(false), "2026-12-10");
check("nouveau jour : bonus revenu, contrats remis à zéro", out.report.shards.some((s) => s.label === "Première partie du jour") && out.profile.daily.day === "2026-12-10");

// ── Contrat rempli sur plusieurs parties ──
const cid = contractsFor("2026-12-11", "dm").find((id) => !["d-win", "d-level"].includes(id))!;
const cdef = CONTRACTS.find((c) => c.id === cid)!;
const key = Object.entries({ "d-kos": "kos", "d-traps": "traps", "d-born": "born", "d-frozen": "frozen", "d-champs": "champs", "d-thrown": "thrown" }).find(([k]) => k === cid)?.[1] ?? "kos";
let q = blankProfile();
const half = Math.ceil(cdef.goal / 2);
let o1 = settle(q, dmGame(false, { [key]: half }), "2026-12-11");
let o2 = settle(o1.profile, dmGame(false, { [key]: half }), "2026-12-11");
let o3 = settle(o2.profile, dmGame(false, { [key]: half }), "2026-12-11");
check(`contrat « ${cdef.text} » : ${dailyContracts(o1.profile, "2026-12-11", "dm").find((c) => c.def.id === cid)?.n}/${cdef.goal}, puis rempli et payé une seule fois`,
  !o1.report.contracts.includes(cid) && o2.report.contracts.includes(cid) && !o3.report.contracts.includes(cid)
  && o2.report.shards.some((s) => s.v === cdef.reward && s.label.startsWith("Contrat")));

// ── Héros : maîtrise par classe, hauts faits ──
let h = blankProfile();
const g1 = settle(h, heroGame("mage", true, { downs: 0 }), "2026-12-09");
check(`partie de mage : maîtrise ${g1.report.mastery?.from} → ${g1.report.mastery?.to}, hauts faits ${g1.report.achievements.join(", ")}`,
  g1.profile.classes.mage.games === 1 && g1.profile.classes.warrior.games === 0 && g1.report.achievements.includes("first-hero-win") && g1.report.achievements.includes("untouchable"));
h = g1.profile;
for (const c of ["warrior", "ranger", "priest"]) h = settle(h, heroGame(c, false), "2026-12-09").profile;
check("une partie de chaque classe : « Couteau suisse »", h.achievements.includes("all-classes"));

// ── Arbre des Ténèbres ──
let t = blankProfile();
check("départ : Gardien, Nécromant, Gel, Bourrasque possédés ; la Liche non", owns(t.unlocks, "boss", "boss") && owns(t.unlocks, "doctrine", "necro") && owns(t.unlocks, "power", "freeze") && !owns(t.unlocks, "boss", "lich"));
check("achat refusé sans le rang", (buyNode({ ...t, shards: 999 }, "boss:lich") as any).error === "rank");
t = sanitizeProfile({ ...t, dm: { xp: DM_RANKS[2].xp }, shards: 50 });
check("achat refusé sans assez d'Éclats", (buyNode(t, "boss:lich") as any).error === "shards");
t.shards = 500;
const bought = buyNode(t, "boss:lich") as { profile: Profile };
check(`Liche achetée : ${t.shards} → ${bought.profile.shards} Éclats`, bought.profile.unlocks.includes("boss:lich") && bought.profile.shards === 500 - DM_TREE.find((n) => n.id === "boss:lich")!.cost);
check("pas deux fois", (buyNode(bought.profile, "boss:lich") as any).error === "owned");
const rich = sanitizeProfile({ ...bought.profile, dm: { xp: 99999 }, shards: 9999 });
check("la Reine demande la Liche avant elle", (buyNode(sanitizeProfile({ ...rich, unlocks: [] }), "boss:spider") as any).error === "needs");
const zoo = buyNode(rich, "boss:spider") as { profile: Profile };
check("les trois boss : haut fait « Zoo des profondeurs »", zoo.profile.achievements.includes("all-bosses"));
check("nœud inconnu refusé", (buyNode(rich, "boss:dragon") as any).error === "unknown");

// ── Profil abîmé, ancienne version, reprise plafonnée ──
const v1 = sanitizeProfile({ v: 1, dm: { xp: 300, games: 3, wins: 2, start: ["traps"] }, hero: { xp: 50 }, unlocks: ["boss:lich", "triche"], shards: -5, career: { "hero.kills": 10, "n'importe": 3 } });
check("profil v1 migré en v2 (champs neufs à zéro, inconnus retirés)", v1.v === 2 && v1.dm.xp === 300 && v1.shards === 0 && v1.unlocks.join() === "boss:lich" && v1.career["hero.kills"] === 10 && !("n'importe" in v1.career));
const capped = capImport(sanitizeProfile({ dm: { xp: 50000 }, shards: 99999, unlocks: DM_TREE.map((n) => n.id), achievements: ["butcher"] }));
check(`reprise plafonnée : ${capped.shards} Éclats, déblocages [${capped.unlocks}] (rang ${dmRankOf(capped.dm.xp) + 1}), aucun haut fait`,
  capped.shards === 300 && capped.unlocks.every((id) => DM_TREE.find((n) => n.id === id)!.rank <= dmRankOf(capped.dm.xp)) && capped.achievements.length === 0);

// ── Rythme : une centaine de parties ──
let sim = blankProfile();
const start = new Date(2026, 11, 1);
let firstAll = 0;
for (let i = 0; i < 200; i++) {
  const day = new Date(start.getTime() + Math.floor(i / 3) * 86400e3);   // 3 parties par jour
  const dstr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const won = i % 2 === 0;
  sim = settle(sim, i % 2 ? dmGame(won, {}, won ? 140 : 90) : heroGame(["warrior", "ranger", "mage", "priest"][(i >> 1) % 4], won, {}, won ? 85 : 45), dstr).profile;
  for (const n of DM_TREE) { const r = buyNode(sim, n.id); if ("profile" in r) sim = r.profile; }
  if (!firstAll && DM_TREE.every((n) => sim.unlocks.includes(n.id))) firstAll = i + 1;
}
const dmGames = sim.dm.games;
console.log(`   200 parties (100 par camp) : Maître rang ${dmRankOf(sim.dm.xp) + 1}/${DM_RANKS.length}, héros titre ${heroRankOf(sim.hero.xp) + 1}/${HERO_RENOWN.ranks.length}, `
  + `maîtrises ${Object.values(sim.classes).map((c) => masteryOf(c.xp)).join("/")}, arbre complet à la partie ${firstAll}, ${sim.shards} Éclats restants, ${sim.achievements.length} hauts faits`);
check("après 100 parties de Maître : rang maximal à peine atteint", dmGames === 100 && dmRankOf(sim.dm.xp) >= DM_RANKS.length - 2);
check("l'arbre ne se complète pas avant une soixantaine de parties", firstAll >= 60);

// ── Serveur : verrous du salon, résultat envoyé à l'invité ──
const url = process.argv[2];
if (url) {
  const { Client } = await import("../client/node_modules/@colyseus/sdk/build/index.mjs");
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const client = new Client(url);
  const dm: any = await client.create("dungeon", { name: "MJ invité" });
  const hero: any = await client.joinById(dm.roomId, { name: "Héros invité" });
  const errs: string[] = [], results: any[] = [];
  for (const r of [dm, hero]) { r.onMessage("fx", () => {}); r.onMessage("mimics", () => {}); r.onMessage("renown", () => {}); r.onMessage("stats", () => {}); }
  dm.onMessage("err", (m: any) => errs.push(m.m)); hero.onMessage("err", () => {});
  dm.onMessage("result", (m: any) => results.push(m)); hero.onMessage("result", (m: any) => results.push(m));
  dm.send("test", { calm: true, locks: true });
  dm.send("role", { role: "dm" }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "priest" });
  await sleep(300);
  const s = dm.state;
  dm.send("boss", { k: "lich" }); dm.send("doctrine", { k: "warlord" }); dm.send("build", { list: ["freeze", "gust", "curse"] });
  await sleep(300);
  check(`verrous : Liche, Seigneur de guerre et Marquer refusés (${errs.length} messages : « ${errs[0]} »)`,
    s.bossKind === "boss" && s.doctrine === "necro" && ![...s.rg.build].includes("curse") && errs.length === 3);
  // l'invité annonce son profil : il a débloqué la Liche et Marquer une proie
  dm.send("prof", sanitizeProfile({ dm: { xp: 500 }, unlocks: ["boss:lich", "power:curse"] }));
  hero.send("prof", sanitizeProfile({ classes: { priest: { xp: masteryXp(6) } } }));
  await sleep(250);
  dm.send("boss", { k: "lich" }); dm.send("build", { list: ["freeze", "gust", "curse"] });
  await sleep(300);
  check(`déblocages annoncés : Liche (${s.bossKind}) et grimoire [${[...s.rg.build]}]`, s.bossKind === "lich" && [...s.rg.build].includes("curse"));
  check(`maîtrise du prêtre affichée au salon : ${s.players.get(hero.sessionId).mastery}`, s.players.get(hero.sessionId).mastery === 6);
  dm.send("prof", sanitizeProfile({}));
  await sleep(250);
  check("profil sans déblocage : boss et grimoire ramenés aux choix de départ", s.bossKind === "boss" && ![...s.rg.build].includes("curse"));
  dm.send("start"); await sleep(500);
  dm.send("ready"); await sleep(400);
  dm.send("test", { clear: true, time: 0.2 });
  while (s.phase !== "end") await sleep(100);
  await sleep(400);
  const rd = results.find((r) => r.result.role === "dm"), rh = results.find((r) => r.result.role === "hero");
  check(`résultat envoyé aux invités : Maître +${rd?.result.renown} (niveau ${rd?.result.stats.lvl}), prêtre +${rh?.result.renown} (${rh?.result.stats.kills} monstres)`,
    results.length === 2 && rd.result.won === true && rh.result.cls === "priest" && typeof rh.result.stats.downs === "number" && /^\d{4}-\d{2}-\d{2}$/.test(rd.day));
  await hero.leave(); await dm.leave();
}

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(ok ? 0 : 1);
