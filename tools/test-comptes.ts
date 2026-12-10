// Comptes des joueurs (roadmap 1.2) : création, connexion, reprise plafonnée, profil imposé par le serveur,
// gains crédités par le serveur en fin de partie, sauvegarde sur disque.
// Usage : serveur lancé avec CDD_TEST=1 et CDD_DATA=<dossier jetable>, puis
//   npx tsx tools/test-comptes.ts [url] [dossier CDD_DATA]
import fs from "node:fs";
import path from "node:path";
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { DM_RANKS, dmRankOf, heroRankOf, renownFor } from "../shared/constants";
import { IMPORT_CAP } from "../shared/profile";

const url = process.argv[2] ?? "http://localhost:2567";
const dataDir = process.argv[3] ?? process.env.CDD_DATA;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

async function api(p: string, body?: unknown, token?: string) {
  const res = await fetch(`${url}/api/account/${p}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) as any };
}
const tag = Date.now().toString(36).slice(-5);
const dmName = `Maître ${tag}`, heroName = `Héros-${tag}`;

// ── Création et connexion ──
check("nom trop court refusé", (await api("register", { name: "ab", password: "secret123" })).status === 400);
check("nom avec balise refusé", (await api("register", { name: "<b>x</b>", password: "secret123" })).status === 400);
check("mot de passe trop court refusé", (await api("register", { name: dmName, password: "123" })).status === 400);
const reg = await api("register", { name: dmName, password: "secret123" });
check(`création de « ${dmName} » (profil vierge)`, reg.status === 200 && typeof reg.data.token === "string" && reg.data.profile.dm.xp === 0 && reg.data.profile.v === 2);
check("même nom en majuscules : déjà pris", (await api("register", { name: dmName.toUpperCase(), password: "autre123" })).status === 409);
check("mauvais mot de passe refusé", (await api("login", { name: dmName, password: "faux" })).status === 401);
check("compte inconnu : même réponse", (await api("login", { name: "Personne Ici", password: "secret123" })).status === 401);
const log = await api("login", { name: dmName.toLowerCase(), password: "secret123" });
check("connexion sans tenir compte des majuscules", log.status === 200 && log.data.name === dmName);
const dmToken: string = log.data.token;
check("profil lu avec le jeton", (await api("me", undefined, dmToken)).data.name === dmName);
check("sans jeton : refusé", (await api("me")).status === 401);
const old = await api("logout", {}, reg.data.token);
check("déconnexion : le jeton ne marche plus", old.status === 200 && (await api("me", undefined, reg.data.token)).status === 401);

// ── Reprise de la progression du navigateur, plafonnée ──
const imp = await api("register", {
  name: heroName, password: "secret123",
  import: { dm: { xp: 99999, games: 500, wins: 900, start: ["colossus"] }, hero: { xp: 300, games: 4, wins: 2 }, classes: { mage: { xp: 300, games: 4, wins: 2 } } },
});
const ip = imp.data.profile;
check(`reprise plafonnée : Maître ${ip?.dm.xp} (≤ ${IMPORT_CAP.dm}), ${ip?.dm.games} parties, ${ip?.dm.wins} victoires ; héros ${ip?.hero.xp}`,
  imp.status === 200 && ip.dm.xp === IMPORT_CAP.dm && ip.dm.games === IMPORT_CAP.games && ip.dm.wins <= ip.dm.games && ip.hero.xp === 300 && ip.classes.mage.games === 4);
check("talent de départ repris seulement s'il est débloqué", ip.dm.start.length === 0 || ip.dm.start.every((id: string) => id !== "colossus" || dmRankOf(ip.dm.xp) >= 6));
const heroToken: string = imp.data.token;

// ── En partie : le serveur impose le nom et la renommée du compte ──
const client = new Client(url);
const dm: any = await client.create("dungeon", { name: "Usurpateur", token: dmToken });
const hero: any = await client.joinById(dm.roomId, { name: "Autre nom", token: heroToken });
let dup = false;
try { await client.joinById(dm.roomId, { name: "Double", token: heroToken }); } catch { dup = true; }
check("le même compte ne peut pas entrer deux fois", dup);
const profiles: Record<string, any[]> = { dm: [], hero: [] };
for (const r of [dm, hero]) { r.onMessage("fx", () => {}); r.onMessage("err", () => {}); r.onMessage("mimics", () => {}); r.onMessage("renown", () => {}); r.onMessage("stats", () => {}); }
dm.onMessage("profile", (m: any) => profiles.dm.push(m));
hero.onMessage("profile", (m: any) => profiles.hero.push(m));
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "mage" });
await sleep(300);
const s = dm.state, meDm = () => s.players.get(dm.sessionId), meHero = () => s.players.get(hero.sessionId);
check(`noms imposés par les comptes : « ${meDm().name} », « ${meHero().name} »`, meDm().name === dmName && meHero().name === heroName);
dm.send("dmprofile", { xp: 5000, start: ["colossus"] });
hero.send("hprofile", { rank: 4 });
await sleep(200);
check(`renommée annoncée ignorée : Maître ${DM_RANKS[meDm().dmRank].title}, héros rang ${meHero().hRank}`, meDm().dmRank === 0 && meDm().dmStart.length === 0 && meHero().hRank === heroRankOf(300));

// ── Fin de partie : gains crédités par le serveur ──
dm.send("start"); await sleep(500);
dm.send("ready"); await sleep(400);
dm.send("test", { clear: true, time: 0.2 });
while (s.phase !== "end") await sleep(100);
await sleep(400);
const pd = profiles.dm[0], ph = profiles.hero[0];
const want = renownFor(s.dmLevel, s.dmKos, true);
check(`Maître crédité : +${pd?.result.renown} (attendu ${want}), ${pd?.before.dm.xp} → ${pd?.after.dm.xp}, 1 partie, 1 victoire`,
  profiles.dm.length === 1 && pd.result.renown === want && pd.after.dm.xp === want && pd.after.dm.games === 1 && pd.after.dm.wins === 1);
check(`héros crédité : +${ph?.result.renown}, ${ph?.before.hero.xp} → ${ph?.after.hero.xp}, maîtrise du mage ${ph?.before.classes.mage.games} → ${ph?.after.classes.mage.games} parties`,
  profiles.hero.length === 1 && ph.result.renown > 0 && ph.after.hero.xp === 300 + ph.result.renown && ph.after.classes.mage.games === 5 && ph.after.hero.wins === 2);
check("le serveur garde le profil crédité", (await api("me", undefined, dmToken)).data.profile.dm.xp === want);
check(`Éclats crédités par le serveur : +${pd?.report.shardsTotal} (${pd?.report.shards.map((x: any) => x.label).join(", ")})`,
  pd.report.shardsTotal >= 35 && pd.after.shards === pd.report.shardsTotal && pd.report.achievements.includes("first-dm-win"));
const early = await api("buy", { id: "boss:lich" }, dmToken);
check(`achat trop tôt refusé par le serveur : « ${early.data.message} »`, early.status === 400);
check("achat sans jeton refusé", (await api("buy", { id: "power:curse" })).status === 401);
await hero.leave(); await dm.leave();

// ── Sauvegarde sur disque ──
if (dataDir) {
  await sleep(400);
  const file = path.join(dataDir, "comptes.json");
  const db = JSON.parse(fs.readFileSync(file, "utf8"));
  const users = Object.values(db.users) as any[];
  const u = users.find((x) => x.name === dmName);
  check(`fichier ${file} : ${users.length} comptes, profil à jour`, !!u && u.profile.dm.xp === want);
  check("mots de passe hachés (jamais en clair dans le fichier)", !fs.readFileSync(file, "utf8").includes("secret123") && /^[0-9a-f]{128}$/.test(u.hash));
  check("jetons hachés (jamais en clair dans le fichier)", !fs.readFileSync(file, "utf8").includes(dmToken));
}

console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(ok ? 0 : 1);
