// Bilan du journal des parties (parties.jsonl, écrit par le serveur à chaque fin de partie).
// Usage :  npm run journal [fichier]   (par défaut ~/CoeurDuDonjon/parties.jsonl, ou CDD_LOG)
// Montre où les héros tombent et de quoi, le temps passé à chercher chaque levier,
// et combien de temps le Maître reste à mana pleine sans la dépenser.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const file = process.argv[2] || process.env.CDD_LOG || path.join(os.homedir(), "CoeurDuDonjon", "parties.jsonl");
if (!fs.existsSync(file)) { console.log(`Aucun journal ici : ${file}`); process.exit(0); }
const games = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
if (!games.length) { console.log("Journal vide."); process.exit(0); }

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const med = (a: number[]) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
const s = (n: number) => (Number.isNaN(n) ? "—" : `${Math.round(n)} s`);
const top = (m: Record<string, number>, n = 6) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);

console.log(`${games.length} partie(s) dans ${file}`);
const wins = games.filter((g) => g.winner === "heroes").length;
console.log(`Victoires des héros : ${wins}/${games.length} · durée médiane ${s(med(games.map((g) => g.time)))}`);

// ── K.O. : de quoi, et où (les tuiles qui reviennent) ──
const by: Record<string, number> = {}, spots: Record<string, number> = {};
let downs = 0;
for (const g of games) for (const [, tx, ty, src] of g.downsAt ?? []) {
  downs++; by[src] = (by[src] ?? 0) + 1;
  spots[`${g.biome} ${Math.floor(tx / 4) * 4},${Math.floor(ty / 4) * 4}`] = (spots[`${g.biome} ${Math.floor(tx / 4) * 4},${Math.floor(ty / 4) * 4}`] ?? 0) + 1;
}
console.log(`\nK.O. des héros : ${downs} (${(downs / games.length).toFixed(1)} par partie)`);
for (const [k, n] of top(by)) console.log(`  ${k.padEnd(18)} ${n}`);
const hot = top(spots, 5).filter(([, n]) => n > 1);
if (hot.length) { console.log("  Coins où l'on tombe souvent (lieu, tuiles par carrés de 4) :"); for (const [k, n] of hot) console.log(`    ${k} : ${n}`); }

// ── Leviers : temps entre deux leviers (le premier compte depuis l'ouverture des portes) ──
const gaps: number[][] = [];
for (const g of games) (g.leverGaps ?? []).forEach((t: number, i: number) => (gaps[i] ??= []).push(t));
console.log("\nTemps de recherche des leviers (médiane, moyenne) :");
if (!gaps.length) console.log("  aucun levier actionné");
gaps.forEach((a, i) => console.log(`  levier ${i + 1} : ${s(med(a))}, ${s(avg(a))} (${a.length} partie(s))`));

// ── Maître : mana pleine sans rien faire ──
const full = games.filter((g) => typeof g.manaFullPct === "number");
if (full.length) {
  console.log(`\nMaître à mana pleine : ${Math.round(avg(full.map((g) => g.manaFullPct)))} % du temps en moyenne (${s(avg(full.map((g) => g.manaFull)))} par partie)`);
  const idle = full.filter((g) => g.manaFullPct >= 20).length;
  if (idle) console.log(`  ${idle} partie(s) au-dessus de 20 % : le Maître ne savait peut-être pas quoi faire de sa mana.`);
}
