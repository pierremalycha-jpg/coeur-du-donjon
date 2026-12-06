// Vérifie la génération des lieux : tout reste relié, la lave ne barre jamais le chemin,
// les coffres sont au sec, le plan ne change pas d'un lieu à l'autre.
import { BIOME_IDS, BIOMES } from "../shared/constants";
import { FLOOR, Grid, LAVA, WALL, WATER, bfs, generateDungeon, roomCenter } from "../shared/dungeon";

let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const N = Number(process.argv[2] ?? 300);

for (const biome of BIOME_IDS) {
  let unreachable = 0, lavaBlocked = 0, wetChest = 0, planDiff = 0, water = 0, lava = 0, walls = 0, badCenter = 0;
  for (let seed = 1; seed <= N; seed++) {
    const d = generateDungeon(seed * 7919, biome), base = generateDungeon(seed * 7919, "crypt");
    const g = new Grid(d.w, d.h, d.tiles);
    const src = [roomCenter(d.rooms[d.entrance])];
    const dist = bfs(g, src);
    // carte sans la lave : chaque salle et chaque coffre doit rester accessible sans y mettre le pied
    const safe = new Grid(d.w, d.h, d.tiles.map((t) => (t === LAVA ? WALL : t)));
    const sdist = bfs(safe, src);
    for (let i = 0; i < d.tiles.length; i++) {
      if (d.tiles[i] !== WALL && dist[i] < 0) unreachable++;
      if (d.tiles[i] === WATER) water++;
      if (d.tiles[i] === LAVA) lava++;
      if (d.tiles[i] === WALL && base.tiles[i] !== WALL) walls++;
    }
    for (const r of d.rooms) { const c = roomCenter(r); if (sdist[c.ty * d.w + c.tx] < 0) lavaBlocked++; if (d.tiles[c.ty * d.w + c.tx] !== FLOOR && d.tiles[c.ty * d.w + c.tx] !== WATER) badCenter++; }
    for (const c of d.chests) { if (d.tiles[c.ty * d.w + c.tx] !== FLOOR) wetChest++; if (sdist[c.ty * d.w + c.tx] < 0) lavaBlocked++; }
    if (JSON.stringify([d.rooms, d.entrance, d.heartRoom, d.chests, d.special]) !== JSON.stringify([base.rooms, base.entrance, base.heartRoom, base.chests, base.special])) planDiff++;
  }
  console.log(`— ${BIOMES[biome].name} : ${(water / N).toFixed(1)} tuiles d'eau, ${(lava / N).toFixed(1)} de lave, ${(walls / N).toFixed(1)} murs ajoutés par donjon`);
  check(`${BIOMES[biome].name} : aucune tuile isolée sur ${N} donjons`, unreachable === 0);
  check(`${BIOMES[biome].name} : salles et coffres accessibles sans toucher la lave`, lavaBlocked === 0 && badCenter === 0);
  check(`${BIOMES[biome].name} : coffres au sec, même plan que la crypte`, wetChest === 0 && planDiff === 0);
}
if (process.argv[3]) {
  const d = generateDungeon(Number(process.argv[3]), process.argv[4] as any);
  for (let y = 0; y < d.h; y++) console.log([...d.tiles.slice(y * d.w, (y + 1) * d.w)].map((t) => " .~^"[t]).join(""));
}
console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(ok ? 0 : 1);
