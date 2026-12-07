// Vérifie la génération des lieux : tout reste relié, la lave ne barre jamais le chemin,
// les coffres sont au sec, le plan ne change pas d'un lieu à l'autre.
import { ARENA, BIOME_IDS, BIOMES } from "../shared/constants";
import { ROOMS } from "../shared/constants";
import { CHASM, FLOOR, GATE, Grid, LAVA, WALL, WATER, bfs, generateDungeon, roomCenter, roomReached } from "../shared/dungeon";

let ok = true;
const check = (label: string, cond: boolean) => { console.log(`${cond ? "OK " : "ÉCHEC"} ${label}`); ok &&= cond; };
const N = Number(process.argv[2] ?? 300);

for (const biome of BIOME_IDS) {
  let unreachable = 0, lavaBlocked = 0, wetChest = 0, planDiff = 0, water = 0, lava = 0, walls = 0, badCenter = 0;
  let heartOpen = 0, leverBad = 0, noGate = 0, path = 0, inArena = 0, wideNeck = 0;
  for (let seed = 1; seed <= N; seed++) {
    const d = generateDungeon(seed * 7919, biome), base = generateDungeon(seed * 7919, "crypt");
    // grilles levées (fin de partie) : tout doit être relié
    const opened = d.tiles.slice();
    for (const gt of d.gates) opened[gt.i] = gt.t;
    for (const sc of d.secrets) for (const i of sc.door) opened[i] = FLOOR;   // niches secrètes : ouvertes en fin de partie
    const g = new Grid(d.w, d.h, opened);
    const src = [roomCenter(d.rooms[d.entrance])];
    const dist = bfs(g, src);
    // grilles baissées : le cœur est hors d'atteinte, les leviers non (et sans toucher la lave)
    const closed = bfs(new Grid(d.w, d.h, d.tiles.map((t) => (t === LAVA ? WALL : t))), src);
    const hc = roomCenter(d.rooms[d.heartRoom]);
    if (closed[hc.ty * d.w + hc.tx] >= 0) heartOpen++;
    if (!d.gates.length || d.gates.some((gt) => d.tiles[gt.i] !== GATE)) noGate++;
    const levers = d.special.filter((sp) => sp.kind === "lever");
    if (levers.length !== ROOMS.lever.count) leverBad++;
    for (const l of levers) { const c = roomCenter(d.rooms[l.room]); if (closed[c.ty * d.w + c.tx] < 0) leverBad++; }
    path += dist[hc.ty * d.w + hc.tx];
    // leviers au centre d'une arène, qu'on n'aborde que par des goulets de 2 tuiles au plus
    for (const l of levers) {
      const r = d.rooms[l.room];
      if (r.w < ARENA.w[0] || r.h < ARENA.h[0]) continue;
      inArena++;
      const open = (x: number, y: number) => d.tiles[y * d.w + x] !== WALL;
      const sides = [
        [...Array(r.w).keys()].map((k) => open(r.x + k, r.y - 1)), [...Array(r.w).keys()].map((k) => open(r.x + k, r.y + r.h)),
        [...Array(r.h).keys()].map((k) => open(r.x - 1, r.y + k)), [...Array(r.h).keys()].map((k) => open(r.x + r.w, r.y + k)),
      ];
      // (rare : si un goulet devait couper une salle du reste, l'arène garde ses couloirs larges)
      if (sides.some((side) => { let run = 0; return side.some((o) => (run = o ? run + 1 : 0) > 2); })) wideNeck++;
    }
    // carte sans la lave : chaque salle et chaque coffre doit rester accessible sans y mettre le pied
    const safe = new Grid(d.w, d.h, opened.map((t) => (t === LAVA ? WALL : t)));
    const sdist = bfs(safe, src);
    for (let i = 0; i < d.tiles.length; i++) {
      if (opened[i] !== WALL && opened[i] !== CHASM && dist[i] < 0) unreachable++;
      if (d.tiles[i] === WATER) water++;
      if (d.tiles[i] === LAVA) lava++;
      if (d.tiles[i] === WALL && base.tiles[i] !== WALL) walls++;
    }
    // chaque salle atteinte sans la lave (son centre peut être un îlot de cloître ou un gouffre) ;
    // les salles à objet (entrée, cœur, spéciales) gardent un centre praticable
    const keyRooms = new Set([d.entrance, d.heartRoom, ...d.special.map((sp) => sp.room)]);
    d.rooms.forEach((r, i) => {
      if (!roomReached(r, sdist, d.w)) lavaBlocked++;
      const c = roomCenter(r), t = d.tiles[c.ty * d.w + c.tx];
      if (keyRooms.has(i) && t !== FLOOR && t !== WATER) badCenter++;
    });
    for (const c of d.chests) { if (d.tiles[c.ty * d.w + c.tx] !== FLOOR) wetChest++; if (sdist[c.ty * d.w + c.tx] < 0) lavaBlocked++; }
    if (JSON.stringify([d.rooms, d.entrance, d.heartRoom, d.chests, d.special]) !== JSON.stringify([base.rooms, base.entrance, base.heartRoom, base.chests, base.special])) planDiff++;
  }
  console.log(`— ${BIOMES[biome].name} : ${(water / N).toFixed(1)} tuiles d'eau, ${(lava / N).toFixed(1)} de lave, ${(walls / N).toFixed(1)} murs ajoutés par donjon`);
  check(`${BIOMES[biome].name} : aucune tuile isolée sur ${N} donjons`, unreachable === 0);
  check(`${BIOMES[biome].name} : salles et coffres accessibles sans toucher la lave`, lavaBlocked === 0 && badCenter === 0);
  if (process.env.DBG) console.log({ wetChest, planDiff });
  check(`${BIOMES[biome].name} : coffres au sec, même plan que la crypte`, wetChest === 0 && planDiff === 0);
  check(`${BIOMES[biome].name} : ${(100 * inArena / (N * ROOMS.lever.count)).toFixed(1)} % des leviers dans une arène, entrées en goulets de 2 tuiles (${wideNeck} arènes sur ${inArena} gardent des entrées larges)`, inArena >= 0.95 * N * ROOMS.lever.count && wideNeck <= 0.02 * inArena);
  check(`${BIOMES[biome].name} : chambre du cœur fermée par des grilles, ${ROOMS.lever.count} leviers accessibles (chemin entrée → cœur : ${(path / N).toFixed(0)} cases)`, heartOpen === 0 && leverBad === 0 && noGate === 0);
}
if (process.argv[3]) {
  const d = generateDungeon(Number(process.argv[3]), process.argv[4] as any);
  for (let y = 0; y < d.h; y++) console.log([...d.tiles.slice(y * d.w, (y + 1) * d.w)].map((t) => " .~^#"[t]).join(""));
}
console.log(ok ? "\nTout est bon." : "\nCertains contrôles ont échoué.");
process.exit(ok ? 0 : 1);
