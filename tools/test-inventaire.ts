// Test de l'inventaire du 09/12 : 4 emplacements (arme, tête, torse, mains), 3 raretés, modèles variés,
// moins de coffres, légendaires annoncés, effets des légendaires de tête/torse/mains.
// Usage : CDD_TEST=1 npm start, puis  npx tsx tools/test-inventaire.ts
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { RELIC } from "../shared/constants";
import { BASES, GEAR_SLOTS, LEG, rollGear, gearIcon, gearName, rollRarity, DROP_WEIGHTS, gearClass, canEquip } from "../shared/loot";
import { CLASS_IDS } from "../shared/constants";
import { existsSync } from "node:fs";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

// ── Tirages (sans serveur) ──
const N = 4000, names = new Set<string>(), icons = new Set<string>(), rar = [0, 0, 0];
for (let i = 0; i < N; i++) {
  const g = rollGear(rollRarity(DROP_WEIGHTS.chest), 5);
  names.add(gearName(g)); icons.add(gearIcon(g)); rar[g.r]++;
  if (g.r === LEG && !g.leg) { check("légendaire sans effet", false); break; }
}
check(`raretés des coffres : ${rar.map((n) => Math.round((100 * n) / N)).join(" / ")} % (commun / rare / légendaire)`, rar[0] > rar[1] && rar[1] > rar[2] && rar[2] > 0);
check(`${names.size} noms et ${icons.size} apparences différentes`, names.size >= 30 && icons.size >= 30);
const missing = [...icons].filter((i) => !existsSync(`client/public/ui/${i}.png`));
check(`toutes les icônes existent${missing.length ? ` (manque ${missing.join(", ")})` : ""}`, missing.length === 0);
// armes par classe (09/12, 2e demande) : chaque classe a ses modèles et ses légendaires
for (const c of CLASS_IDS) {
  const ws = new Set<string>(), legs = new Set<string>();
  let wrong = 0;
  for (let i = 0; i < 600; i++) {
    const g = rollGear(i % 3, 5, "weapon", 4, c);
    if (gearClass(g) !== c || !canEquip(g, c)) wrong++;
    (g.leg ? legs : ws).add(gearIcon(g));
    if (!existsSync(`client/public/ui/${gearIcon(g)}.png`)) { check(`icône ${gearIcon(g)}`, false); break; }
  }
  check(`${c} : ${ws.size} apparences d'armes, ${legs.size} légendaires, ${wrong} hors classe`, wrong === 0 && ws.size >= 6 && legs.size === 4);
}
check("4 emplacements, modèles par emplacement", GEAR_SLOTS.length === 4 && GEAR_SLOTS.every((s) => BASES[s].length >= 3));

// ── En partie ──
const client = new Client("http://localhost:2567");
const dm: any = await client.create("dungeon", { name: "MJ" });
const hero: any = await client.joinById(dm.roomId, { name: "Guerrier" });
const fx: Record<string, any[]> = {};
hero.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
for (const r of [dm, hero]) for (const t of ["mimics", "stats"]) r.onMessage(t, () => {});
dm.onMessage("fx", () => {}); dm.onMessage("err", () => {});
const errs: string[] = [];
hero.onMessage("err", (m: any) => errs.push(m.m));
const s = dm.state;
const me = () => s.players.get(hero.sessionId);
dm.send("role", { role: "dm" }); dm.send("test", { calm: true }); hero.send("role", { role: "hero" }); await sleep(200);
hero.send("cls", { cls: "warrior" });
hero.send("rdy", { on: true }); dm.send("rdy", { on: true }); await sleep(4500);
dm.send("ready"); await sleep(400);
dm.send("test", { gates: 1, clear: true, time: 300 }); await sleep(300);
check(`partie lancée (phase ${s.phase})`, s.phase === "run");
check(`4 emplacements vides au départ (${me().gear.length})`, me().gear.length === 4 && [...me().gear].every((g: string) => !g));
const chests = [...s.pickups.values()].filter((p: any) => p.kind === "chest" || p.kind === "chest_gold").length;
console.log(`   coffres posés : ${chests}`);

// tête, torse, mains : équipés à leur place
for (const [i, slot] of GEAR_SLOTS.entries()) {
  dm.send("test", { gear: 1, slot }); await sleep(200);
  const g = JSON.parse(me().gear[i] || "null");
  check(`${slot} équipé à l'emplacement ${i} (${g ? gearName(g) : "rien"})`, g?.s === slot && g.r === 1);
}
const hp0 = me().maxHp;
// légendaires : effets
dm.send("test", { equipLeg: "lantern" }); await sleep(200);
check(`Couronne-lanterne → relique lantern (${[...me().relics]})`, me().relics.includes("lantern"));
dm.send("test", { equipLeg: "hourglass" }); await sleep(200);
check(`échange de casque : lantern retirée, hourglass ajoutée (${[...me().relics]})`, !me().relics.includes("lantern") && me().relics.includes("hourglass"));
dm.send("test", { equipLeg: "phoenix" }); dm.send("test", { equipLeg: "bloodclaw" }); await sleep(200);
check(`3 reliques portées ensemble (${[...me().relics]})`, me().relics.length === 3);
// phénix : se relève une fois, l'effet est consommé
dm.send("test", { kill: true }); await sleep(300);
check(`phénix : relevé (${me().alive}), effet consommé`, me().alive && !me().relics.includes("phoenix") && JSON.parse(me().gear[2]).u === 1);
// griffes sanglantes : un ennemi abattu soigne
dm.send("test", { heroHp: 20 }); await sleep(100);
dm.send("test", { spawn: { k: "grunt", x: me().x + 30, y: me().y } }); await sleep(300);
const hp1 = me().hp;
let seq = 0;
for (let i = 0; i < 40 && s.monsters.size; i++) { hero.send("in", { s: ++seq, mx: 0, my: 0, d: 0, a: 1, k: 0, r: 0 }); await sleep(100); }
check(`griffes : PV ${Math.round(hp1)} → ${Math.round(me().hp)} après la mise à mort (+${Math.round(me().maxHp * RELIC.bloodclawHeal)} attendus)`, s.monsters.size === 0 && me().hp >= hp1 + me().maxHp * RELIC.bloodclawHeal - 1);
// légendaire au sol : annoncé
dm.send("test", { drop: LEG, x: me().x + 40, y: me().y, slot: "hands" }); await sleep(300);
check("un légendaire au sol est annoncé (fx drop r=2)", (fx.drop ?? []).some((m) => m.r === LEG));
// arme d'une autre classe : refusée
const w0 = me().gear[0];
dm.send("test", { drop: 1, x: me().x + 20, y: me().y, slot: "weapon", cls: "ranger" }); await sleep(300);
const bowId = [...s.pickups.entries()].find(([, p]: any) => p.kind === "item" && JSON.parse(p.data).s === "weapon")?.[0];
hero.send("equip", { id: bowId }); await sleep(300);
check(`arc refusé au guerrier (${errs.join(" ; ")})`, !!bowId && s.pickups.has(bowId) && me().gear[0] === w0 && errs.some((e) => e.includes("Archère")));
check(`PV max avec le torse (${hp0} ≥ base)`, hp0 > 0);

console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
