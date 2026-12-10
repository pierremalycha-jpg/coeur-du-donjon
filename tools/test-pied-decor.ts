// Coup de pied (10/12) : un monstre renversé tombe dans la lave (fournaise), dans l'eau (égouts) ou dans un gouffre et y meurt ;
// un monstre qui pataugeait déjà dans l'eau ne s'y noie pas. Le cri de chaque monstre touché part avec le coup.
// Usage : npx tsx tools/test-pied-decor.ts [url]   (serveur lancé avec CDD_TEST=1)
import { Client } from "../client/node_modules/@colyseus/sdk/build/index.mjs";
import { TILE } from "../shared/constants";
import { CHASM, FLOOR, Grid, LAVA, WATER, bfs } from "../shared/dungeon";

const url = process.argv[2] ?? "http://localhost:2567";
const speed = Number(process.env.CDD_SPEED ?? 1);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms / speed));
let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const client = new Client(url);

async function round(biome: string, liquid: number, name: string) {
  const dm: any = await client.create("dungeon", { name: "Maître" });
  const hero: any = await client.joinById(dm.roomId, { name: "Héros" });
  const fx: Record<string, any[]> = {};
  dm.onMessage("fx", (m: any) => { (fx[m.t] ??= []).push(m); });
  for (const t of ["err", "stats", "mimics", "renown", "journal"]) { dm.onMessage(t, () => {}); hero.onMessage(t, () => {}); }
  hero.onMessage("fx", () => {});
  dm.send("role", { role: "dm" }); dm.send("test", { calm: true, biome }); hero.send("role", { role: "hero" }); hero.send("cls", { cls: "warrior" });
  await sleep(300);
  dm.send("start"); await sleep(500);
  const s = dm.state;
  const grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
  const T = (tx: number, ty: number) => grid.tiles[ty * grid.w + tx];
  const ent = bfs(grid, [{ tx: Math.floor(s.entranceX / TILE), ty: Math.floor(s.entranceY / TILE) }]);
  // liquide ← monstre (1 tuile de sol) ← héros (2 à 3 tuiles de sol), loin du cœur
  const edges: { hx: number; hy: number; mx: number; my: number; r: number }[] = [];
  for (let i = 0; i < grid.tiles.length; i++) {
    if (grid.tiles[i] !== liquid) continue;
    const tx = i % grid.w, ty = Math.floor(i / grid.w);
    if (liquid !== CHASM && T(tx - 1, ty) !== liquid && T(tx + 1, ty) !== liquid) continue;   // une vraie nappe, pas une flaque d'une tuile
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (T(tx + dx, ty + dy) === FLOOR && T(tx + 2 * dx, ty + 2 * dy) === FLOOR && T(tx + 3 * dx, ty + 3 * dy) === FLOOR
        && (liquid === CHASM || (T(tx - dx, ty - dy) === liquid && ent[(ty + 3 * dy) * grid.w + tx + 3 * dx] >= 0))
        && Math.hypot((tx + 0.5) * TILE - s.heart.x, (ty + 0.5) * TILE - s.heart.y) > 4 * TILE) {
        edges.push({ mx: (tx + dx + 0.5) * TILE, my: (ty + dy + 0.5) * TILE, hx: (tx + 2.6 * dx + 0.5) * TILE, hy: (ty + 2.6 * dy + 0.5) * TILE, r: Math.atan2(-dy, -dx) });
      }
    }
  }
  check(`${biome} : bord trouvé, ${name} (${edges.length})`, edges.length > 0);
  let seq = 1; const inp: any = { mx: 0, my: 0, d: 0, a: 0, b: 0, r: 0 };
  const pump = setInterval(() => { hero.send("in", { s: seq++, ...inp, k: 0 }); inp.b = 0; }, 1000 / 60 / speed);
  dm.send("ready"); await sleep(400);
  const grunts = () => [...s.monsters.values()].filter((m: any) => m.kind === "grunt");
  const key = liquid === LAVA ? "mlava" : liquid === CHASM ? "mchasm" : "mwater";
  let fell = false;
  for (const e of edges.slice(0, 4)) {
    dm.send("test", { clear: true, tp: { x: e.hx, y: e.hy }, kickReady: true });
    dm.send("test", { spawn: { k: "grunt", x: e.mx, y: e.my } }); await sleep(300);
    const n0 = fx[key]?.length ?? 0, k0 = fx.kick?.length ?? 0;
    inp.r = e.r; inp.b = 1; await sleep(900);
    const kick = fx.kick?.[k0];
    if (kick?.hit?.[0]?.k !== "grunt") continue;   // raté (le squelette a bougé) : bord suivant
    check(`${biome} : le coup de pied dit qui a été touché (${JSON.stringify(kick.hit)})`, kick.hit[0].k === "grunt");
    const die = fx.die?.at(-1);
    fell = (fx[key]?.length ?? 0) > n0 && grunts().length === 0;
    check(`${biome} : squelette poussé dans ${name} (${grunts().length} restant, « ${key} » ${(fx[key]?.length ?? 0) - n0})`, fell);
    check(`${biome} : sa mort est marquée « ${die?.h} » (pas de cadavre ordinaire)`, die?.h === (liquid === LAVA ? "lava" : liquid === CHASM ? "chasm" : "water"));
    break;
  }
  check(`${biome} : chute testée`, fell);
  if (liquid === WATER) {
    // un squelette qui patauge déjà dans l'eau est renversé, mais ne s'y noie pas
    let wet: { tx: number; ty: number } | null = null;
    for (let i = 0; i < grid.tiles.length && !wet; i++) {
      const tx = i % grid.w, ty = Math.floor(i / grid.w);
      if (T(tx, ty) === WATER && T(tx + 1, ty) === WATER && T(tx + 2, ty) === WATER && T(tx + 3, ty) === WATER && T(tx - 1, ty) === WATER && T(tx - 2, ty) !== 0 && ent[i] >= 0) wet = { tx, ty };
    }
    if (wet) {
      const n0 = fx.mwater?.length ?? 0;
      dm.send("test", { clear: true, tp: { x: (wet.tx - 1.2) * TILE, y: (wet.ty + 0.5) * TILE }, kickReady: true });
      dm.send("test", { spawn: { k: "grunt", x: (wet.tx + 0.5) * TILE, y: (wet.ty + 0.5) * TILE } }); await sleep(300);
      inp.r = 0; inp.b = 1; await sleep(900);
      check(`le squelette qui pataugeait n'est pas noyé (${grunts().length} debout, « mwater » ${(fx.mwater?.length ?? 0) - n0})`, grunts().length === 1 && (fx.mwater?.length ?? 0) === n0);
    } else console.log("(pas de longue nappe d'eau : cas « déjà dans l'eau » non testé)");
  }
  clearInterval(pump);
  await dm.leave(); await hero.leave();
}

await round("furnace", LAVA, "la lave");
await round("sewers", WATER, "l'eau");
for (const b of ["cavern", "crypt"]) await round(b, CHASM, "le gouffre");
console.log(ok ? "\nTOUT EST BON" : "\nDES ÉCHECS");
process.exit(ok ? 0 : 1);
