// Déplacement du héros (shared/movement.ts) sans serveur : accélération / freinage doom-like,
// glissement le long des murs et sur les coins, corps plus large contre les murs, déterminisme.
// Usage : npx tsx tools/test-mouvement.ts
import { HERO, INPUT_DT, TILE } from "../shared/constants";
import { Grid, moveCircle } from "../shared/dungeon";
import { copyMotion, stepHero, type HeroInput, type HeroMotion } from "../shared/movement";

let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };

// 0 = mur, 1 = sol. Ligne 4 : un mur percé d'une porte d'une tuile (colonne 6).
const MAP = [
  "0000000000000",
  "0111111111110",
  "0111111111110",
  "0111111111110",
  "0000001000000",
  "0111111111110",
  "0111111111110",
  "0000000000000",
];
const g = Grid.fromString(MAP[0].length, MAP.length, MAP.join(""));
const SP = 160;
const hero = (x: number, y: number): HeroMotion => ({ x, y, dashT: 0, dashCd: 0, dashDx: 0, dashDy: 0, kbx: 0, kby: 0, speed: SP, slow: 0, frozen: 0, held: 0, vx: 0, vy: 0 });
let seq = 0;
const inp = (mx: number, my: number, d = 0): HeroInput => ({ s: ++seq, mx, my, d, a: 0, k: 0, r: 0 });
const run = (m: HeroMotion, mx: number, my: number, secs: number) => { for (let i = 0; i < Math.round(secs / INPUT_DT); i++) stepHero(m, inp(mx, my), g); };
const speed = (m: HeroMotion) => Math.hypot(m.vx ?? 0, m.vy ?? 0);

// 1) Élan : vite à pleine allure, jamais au-delà, arrêt net mais pas instantané
{
  const m = hero(2.5 * TILE, 2.5 * TILE);
  run(m, 1, 0, 1 / 60);
  check(`le premier pas ne part pas à pleine vitesse (${speed(m).toFixed(0)} px/s)`, speed(m) < SP * 0.4);
  run(m, 1, 0, 0.1 - 1 / 60);
  check(`≥ 75 % de la vitesse en 0,1 s (${(speed(m) / SP * 100).toFixed(0)} %)`, speed(m) >= SP * 0.75);
  let max = 0;
  for (let i = 0; i < 30; i++) { run(m, 1, 0, 1 / 60); max = Math.max(max, speed(m)); }
  check(`≥ 98 % de la vitesse en 0,6 s, sans la dépasser (${max.toFixed(1)} px/s)`, max >= SP * 0.98 && max <= SP + 1e-6);
  run(m, 0, 0, 0.2);
  check(`arrêt en 0,2 s (${speed(m).toFixed(1)} px/s)`, speed(m) === 0);
}
// 2) Vitesse max inchangée sur la durée (équilibrage) : 1 s de marche ≈ 1 s × vitesse, moins l'élan
{
  const m = hero(1.5 * TILE, 5.5 * TILE);
  const x0 = m.x;
  run(m, 1, 0, 1);
  const d = m.x - x0;
  check(`1 s de marche : ${d.toFixed(1)} px (vitesse ${SP}, perte d'élan < 12 px)`, d > SP - 12 && d <= SP);
}
// 3) Glissement le long d'un mur en diagonale : on avance sur l'axe libre, sans accroche
{
  const m = hero(2.5 * TILE, TILE + HERO.wallRadius + 0.5);   // contre le mur du haut
  const x0 = m.x, y0 = m.y;
  run(m, Math.SQRT1_2, -Math.SQRT1_2, 0.5);
  check(`diagonale contre un mur : glisse de ${(m.x - x0).toFixed(1)} px, se tient à ${(m.y - TILE).toFixed(1)} px de la paroi (corps souple ${HERO.bodyRadius})`, m.x - x0 > 0.5 * SP * Math.SQRT1_2 * 0.8 && Math.abs(m.y - (TILE + HERO.bodyRadius)) < 1);
  check(`aucune vitesse stockée dans le mur (vy = ${(m.vy ?? 0).toFixed(2)})`, Math.abs(m.vy ?? 0) < 1e-9);
}
// 4) Coin de porte : décalé de 6 px de l'axe d'une porte d'une tuile, on y entre en poussant tout droit
{
  const cx = 6.5 * TILE;
  const m = hero(cx + 6, 2.5 * TILE);
  run(m, 0, 1, 1.2);
  check(`porte d'une tuile prise à 6 px de son axe : franchie (y ${(m.y / TILE).toFixed(2)} tuiles)`, m.y > 5 * TILE);
  // sans glissement de coin (comme les monstres), le même pas bute
  let x = cx + 6, y = 2.5 * TILE;
  for (let i = 0; i < 72; i++) { const p = moveCircle(g, x, y, 0, SP * INPUT_DT, HERO.wallRadius); x = p.x; y = p.y; }
  check(`sans glissement (monstres, moveCircle d'avant) : bloqué devant le coin (y ${(y / TILE).toFixed(2)})`, y < 4 * TILE);
  // trop décalé (vrai mur) : pas de glissement magique
  const w = hero(cx + 14, 2.5 * TILE);
  run(w, 0, 1, 1.2);
  check(`à 14 px de l'axe : c'est le mur, on reste devant (y ${(w.y / TILE).toFixed(2)})`, w.y < 4 * TILE);
}
// 5) Corps plus large mais jamais coincé : un héros poussé à 12,5 px d'un mur repart
{
  const m = hero(3.5 * TILE, TILE + 12.5);
  run(m, 1, 0, 0.3);
  check(`collé à 12,5 px d'un mur (rayon ${HERO.wallRadius}) : il avance quand même (${(m.x - 3.5 * TILE).toFixed(1)} px)`, m.x - 3.5 * TILE > 20);
  run(m, 0, 1, 0.3);
  check(`et s'écarte du mur (${(m.y - TILE).toFixed(1)} px de la paroi)`, m.y - TILE > HERO.wallRadius);
}
// 5 bis) Corps souple : pas plus près d'une paroi que HERO.bodyRadius, sauf entre deux parois ; jamais de saut
{
  const m = hero(3.5 * TILE, 2.5 * TILE);
  run(m, 0, -1, 1);
  check(`face à un mur : arrêt à ${(m.y - TILE).toFixed(1)} px de la paroi (corps souple ${HERO.bodyRadius})`, Math.abs(m.y - TILE - HERO.bodyRadius) < 0.5);
  const e = hero(3.5 * TILE, TILE + HERO.wallRadius + 0.01);
  let maxJump = 0;
  for (let i = 0; i < 12; i++) { const y0 = e.y; stepHero(e, inp(0, 0), g); maxJump = Math.max(maxJump, Math.abs(e.y - y0)); }
  check(`posé à 14 px d'un mur : s'en écarte en douceur (${(e.y - TILE).toFixed(1)} px après 0,2 s, au plus ${maxJump.toFixed(2)} px par pas)`, Math.abs(e.y - TILE - HERO.bodyRadius) < 0.5 && maxJump <= HERO.bodyEase * INPUT_DT + 1e-6);
  // gouffre : bord approché au corps dur (les chutes et les ponts n'en dépendent pas)
  const C = Grid.fromString(6, 5, "000000" + "011150" + "011150" + "011150" + "000000");
  const c = hero(1.5 * TILE, 2.5 * TILE);
  for (let i = 0; i < 60; i++) stepHero(c, inp(1, 0), C);
  check(`bord de gouffre : approché à ${(4 * TILE - c.x).toFixed(1)} px (corps dur)`, Math.abs(4 * TILE - c.x - HERO.wallRadius) < 0.5);
  // couloir en escalier (caverne) : on longe des marches de mur sans à-coup latéral
  const S = Grid.fromString(10, 8, "0000000000" + "0111000000" + "0111100000" + "0111110000" + "0111111000" + "0111111100" + "0111111110" + "0000000000");
  const st = hero(1.5 * TILE, 1.5 * TILE);
  let jerk = 0, px = st.x, py = st.y;
  for (let i = 0; i < 150; i++) { stepHero(st, inp(Math.SQRT1_2, Math.SQRT1_2), S); jerk = Math.max(jerk, Math.hypot(st.x - px, st.y - py)); px = st.x; py = st.y; }
  check(`mur en escalier : au plus ${jerk.toFixed(2)} px par pas (vitesse ${(SP * INPUT_DT).toFixed(2)})`, jerk <= SP * INPUT_DT + HERO.bodyEase * INPUT_DT + 0.01 && st.x > 5 * TILE);
}
// 6) Esquive : intacte, et on en ressort lancé (pas d'arrêt sec)
{
  const m = hero(2.5 * TILE, 5.5 * TILE);
  const x0 = m.x;
  stepHero(m, inp(1, 0, 1), g);
  run(m, 1, 0, HERO.dashTime);
  check(`esquive : ${(m.x - x0).toFixed(0)} px en ${HERO.dashTime} s`, m.x - x0 > HERO.dashSpeed * HERO.dashTime * 0.9);
  check(`sortie d'esquive à pleine allure (${speed(m).toFixed(0)} px/s)`, speed(m) > SP * 0.95);
}
// 7) Déterminisme : rejouer les mêmes entrées depuis une copie (réconciliation client) donne le même état
{
  const a = hero(2.5 * TILE, 2.5 * TILE), inputs: HeroInput[] = [];
  for (let i = 0; i < 240; i++) inputs.push(inp(Math.cos(i * 0.13), Math.sin(i * 0.07), i % 97 === 5 ? 1 : 0));
  inputs.slice(0, 100).forEach((i) => stepHero(a, i, g));
  const b = hero(0, 0); copyMotion(a, b);
  inputs.slice(100).forEach((i) => { stepHero(a, i, g); stepHero(b, i, g); });
  check(`réconciliation : même position et même vitesse (${a.x.toFixed(3)},${a.y.toFixed(3)})`, a.x === b.x && a.y === b.y && a.vx === b.vx && a.vy === b.vy);
}

console.log(ok ? "\nTout est bon." : "\nDes vérifications ont échoué.");
process.exit(ok ? 0 : 1);
