// Le village partagé (menu principal) : arrivée, déplacements bornés, bulles de discussion
// limitées, émotes, et liste des parties publiques ouvertes (les privées n'y figurent pas).
// Usage : serveur lancé, puis  npx tsx tools/test-village.ts [url]
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { VILLAGE } from "../shared/village";

const url = process.argv[2] ?? "http://localhost:2567";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

const client = new Client(url);
const a: any = await client.joinOrCreate("village", { name: "Alix", look: "mage", x: 300, y: 300 });
const b: any = await client.joinOrCreate("village", { name: "<b>Bob</b>", look: "pirate" });
await sleep(300);
check("les deux joueurs sont dans le même village", a.roomId === b.roomId && a.state.players.size === 2);
const pb = a.state.players.get(b.sessionId);
check(`apparence inconnue remplacée (${pb?.look})`, pb?.look === "warrior");
check(`nom nettoyé (« ${pb?.name} »)`, !!pb && !pb.name.includes("<"));

// ── Déplacements bornés à la carte ──
a.send("mv", { x: 99999, y: -50, d: 3, m: true, l: 0 });
await sleep(250);
const pa = b.state.players.get(a.sessionId);
const W = VILLAGE.layers[0].w * VILLAGE.tile, H = VILLAGE.layers[0].h * VILLAGE.tile;
check(`position ramenée dans la carte (${pa?.x}, ${pa?.y})`, pa && pa.x <= W && pa.x >= 0 && pa.y >= 0 && pa.y <= H && pa.moving === true && pa.dir === 3);
a.send("mv", { x: 100, y: 100, d: 0, m: false, l: 1 });
await sleep(250);
check("passage dans l'antre (couche 1)", b.state.players.get(a.sessionId)?.layer === 1);

// ── Bulles : longueur et cadence ──
const said: any[] = [];
b.onMessage("said", (m: any) => said.push(m));
const emo: any[] = [];
b.onMessage("emo", (m: any) => emo.push(m));
a.send("say", { t: "x".repeat(200) });
a.send("say", { t: "trop vite" });
await sleep(300);
check(`bulle reçue, coupée à ${VILLAGE.sayMax} caractères`, said.length === 1 && said[0].t.length <= VILLAGE.sayMax && said[0].id === a.sessionId);
check("deuxième bulle trop rapide ignorée", said.length === 1);
a.send("emo", { k: "wave" });
a.send("emo", { k: "pas-une-emote" });
await sleep(300);
check("émote connue relayée, inconnue ignorée", emo.length === 1 && emo[0].k === "wave");
a.send("busy", { on: true });
await sleep(200);
check("« occupé » (dialogue ouvert) visible des autres", b.state.players.get(a.sessionId)?.busy === true);

// ── Parties ouvertes : seules les publiques, au salon ──
const pub: any = await client.create("dungeon", { name: "Hôtesse", public: true });
const priv: any = await client.create("dungeon", { name: "Secret" });
await sleep(1900);
const ids = () => [...a.state.games].map((g: any) => g.id);
check(`partie publique listée (${ids().join(", ")})`, ids().includes(pub.roomId));
check("partie privée absente", !ids().includes(priv.roomId));
const g = [...a.state.games].find((x: any) => x.id === pub.roomId);
check(`hôte et nombre de héros (${g?.host}, ${g?.heroes})`, g?.host === "Hôtesse");
const joined: any = await client.joinById(pub.roomId, { name: "Recrue" });
check("on rejoint la partie publique par son identifiant", joined.roomId === pub.roomId);
await pub.leave(); await joined.leave(); await priv.leave();
await sleep(1900);
check("partie fermée retirée de la liste", !ids().includes(pub.roomId));

await b.leave();
await sleep(200);
check("départ d'un joueur", a.state.players.size === 1);
await a.leave();
console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
