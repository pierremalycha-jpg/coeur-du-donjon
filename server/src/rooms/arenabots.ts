// ─────────────────────────────────────────────────────────────
//  Bots du deathmatch (11/12) : ils chassent l'adversaire visible le plus proche,
//  tournent autour en tirant (distance) ou foncent au contact (mêlée), sautent et glissent,
//  et vont chercher soins, armure et buffs quand personne n'est en vue.
//  Ils fabriquent des entrées comme un vrai client (même simulation que les joueurs).
// ─────────────────────────────────────────────────────────────
import { HERO_PROJ, TILE } from "../../../shared/constants";
import { isDmItem } from "../../../shared/deathmatch";
import { Grid, bfs, lineOfSight, lineOfWalk } from "../../../shared/dungeon";
import type { HeroInput } from "../../../shared/movement";
import type { GameState, Player } from "./schema";

export interface ArenaHost {
  state: GameState;
  grid: Grid | null;
  hs: Map<string, { queue: HeroInput[] }>;
}

interface Brain { seq: number; strafe: number; strafeT: number; goal: string; goalT: number; lastX: number; lastY: number; stuck: number; err: number; jumpT: number }

export class ArenaBots {
  ids = new Set<string>();
  brains = new Map<string, Brain>();
  private tiles = "";
  private fields = new Map<string, Int32Array>();   // « x,y » d'un objet → distances de marche
  /** Précision des bots (0 = parfaite) : erreur de visée en radians. Réglée par l'agent d'équilibrage. */
  aimErr = 0.09;
  constructor(private host: ArenaHost) {}

  add(id: string) { this.ids.add(id); this.brains.set(id, { seq: 0, strafe: 1, strafeT: 0, goal: "", goalT: 0, lastX: 0, lastY: 0, stuck: 0, err: 0, jumpT: 0 }); }
  remove(id: string) { this.ids.delete(id); this.brains.delete(id); }
  clear() { this.ids.clear(); this.brains.clear(); }
  reset() { this.tiles = ""; this.fields.clear(); }

  private field(x: number, y: number) {
    const k = `${Math.floor(x / TILE)},${Math.floor(y / TILE)}`;
    let f = this.fields.get(k);
    if (!f) { f = bfs(this.host.grid!, [{ tx: Math.floor(x / TILE), ty: Math.floor(y / TILE) }]); this.fields.set(k, f); }
    return f;
  }

  /** Objet le plus intéressant pour ce bot (le besoin compte plus que la distance). */
  private wanted(p: Player): { x: number; y: number } | null {
    const s = this.host.state, g = this.host.grid!;
    let best: { x: number; y: number } | null = null, bs = -1e9;
    const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
    s.pickups.forEach((pk) => {
      if (!isDmItem(pk.kind)) return;
      const f = this.field(pk.x, pk.y), d = f[ty * g.w + tx];
      if (d < 0) return;
      const hurt = 1 - p.hp / p.maxHp;
      const want = pk.kind === "dm_hp" ? (hurt > 0.05 ? 30 + 80 * hurt : -1e9)
        : pk.kind === "dm_mega" ? 40 + 90 * hurt
        : pk.kind === "dm_armor" ? (p.armor < 100 ? 55 - p.armor * 0.3 : -1e9)
        : pk.kind === "dm_shard" ? (p.armor < 100 ? 15 : -1e9)
        : pk.kind === "dm_rage" ? 90
        : pk.kind === "dm_arcane" ? (p.skillCd > 1 ? 20 : -1e9)
        : 40;
      const sc = want - d * 2.2;
      if (sc > bs) { bs = sc; best = pk; }
    });
    return best;
  }

  tick(dt: number) {
    const s = this.host.state, g = this.host.grid;
    if (!this.ids.size) return;
    if (s.tiles !== this.tiles) { this.tiles = s.tiles; this.fields.clear(); }
    for (const id of this.ids) {
      const p = s.players.get(id), h = this.host.hs.get(id), b = this.brains.get(id);
      if (!p || !h || !b) continue;
      const inp: HeroInput = { s: ++b.seq, mx: 0, my: 0, d: 0, a: 0, k: 0, q: 0, r: p.aim, j: 0, cr: 0 };
      if (s.phase !== "run" || !p.alive || !g) { h.queue.push(inp); continue; }
      const ranged = p.cls === "ranger" || p.cls === "mage";
      // cible : l'adversaire visible le plus proche (une Ombre ne se voit que de près)
      let tgt: Player | null = null, td = 650;
      s.players.forEach((o, oid) => {
        if (oid === id || o.role !== "hero" || !o.alive) return;
        const ghost = (o.buffs.get("dm_ghost") ?? 0) > 0 && !((o.buffs.get("dm_reveal") ?? 0) > 0);
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        if (ghost && d > 110) return;
        if (d < td && lineOfSight(g, p.x, p.y, o.x, o.y)) { td = d; tgt = o; }
      });
      let mx = 0, my = 0, aim = p.aim;
      const t = tgt as Player | null;
      const lowHp = p.hp < p.maxHp * 0.35;
      // déplacement vers un objet (pas de cible, ou en fuite quand il reste peu de PV)
      const goTo = (x: number, y: number) => {
        const f = this.field(x, y), tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
        let best = f[ty * g.w + tx], bx = tx, by = ty;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx && dy && (!g.isFloor(tx + dx, ty) || !g.isFloor(tx, ty + dy))) continue;
          const v = f[(ty + dy) * g.w + tx + dx];
          if (v >= 0 && (best < 0 || v < best)) { best = v; bx = tx + dx; by = ty + dy; }
        }
        if (best === 0) { mx = x - p.x; my = y - p.y; } else { mx = (bx + 0.5) * TILE - p.x; my = (by + 0.5) * TILE - p.y; }
        const l = Math.hypot(mx, my) || 1; mx /= l; my /= l;
      };
      if (!t || (lowHp && td > 160)) {
        const w = this.wanted(p);
        if (w) goTo(w.x, w.y);
        if (mx || my) aim = Math.atan2(my, mx);
        // de temps en temps, un saut en courant (le rythme d'un vrai joueur)
        b.jumpT -= dt;
        if (b.jumpT <= 0 && Math.random() < 0.01) { inp.j = 1; b.jumpT = 1.5; }
      }
      if (t) {
        // visée : avance sur la cible selon la vitesse du projectile, plus une petite erreur qui change lentement
        const spd = p.cls === "ranger" ? HERO_PROJ.h_arrow.speed : p.cls === "mage" ? HERO_PROJ.fire.speed : 0;
        const lead = spd ? td / spd : 0;
        b.err += (Math.random() - 0.5) * 0.3 * dt * 10; b.err *= 0.9;
        const ax = t.x + (t.vx ?? 0) * lead, ay = t.y + (t.vy ?? 0) * lead;
        aim = Math.atan2(ay - p.y, ax - p.x) + b.err * this.aimErr * 4;
        b.strafeT -= dt;
        if (b.strafeT <= 0) { b.strafe = Math.random() < 0.5 ? -1 : 1; b.strafeT = 0.5 + Math.random() * 0.9; }
        const ux = Math.cos(aim), uy = Math.sin(aim);
        if (!(lowHp && td > 160)) {
          if (ranged) {
            const want = p.cls === "mage" ? 200 : 260;
            const fwd = td > want + 40 ? 0.7 : td < want - 60 ? -0.8 : 0;
            mx = ux * fwd - uy * b.strafe; my = uy * fwd + ux * b.strafe;
          } else {
            const reach = lineOfWalk(g, p.x, p.y, t.x, t.y);
            if (reach) { mx = ux + (td < 70 ? -uy * b.strafe * 0.6 : 0); my = uy + (td < 70 ? ux * b.strafe * 0.6 : 0); }
            else goTo(t.x, t.y);
            // glissade pour combler la distance, saut pour esquiver de près
            if (td > 150 && td < 320 && Math.random() < 0.03) inp.cr = 1;
          }
        }
        b.jumpT -= dt;
        if (b.jumpT <= 0 && td < 260 && Math.random() < 0.025) { inp.j = 1; b.jumpT = 0.9; }
        // ne pas tituber dans un gouffre ou la lave en tournant autour
        const ahead = 26;
        if (!g.isFloorAt(p.x + mx * ahead, p.y + my * ahead) || g.terrainAt(p.x + mx * ahead, p.y + my * ahead) === 3) { b.strafe = -b.strafe; mx = -mx * 0.5; my = -my * 0.5; }
        const range = p.cls === "warrior" ? 64 : p.cls === "priest" ? 56 : p.cls === "mage" ? 420 : 470;
        inp.a = td < range ? 1 : 0;
        if (p.skillCd <= 0) inp.k = (p.cls === "warrior" && td < 80) || (p.cls === "mage" && td < 110) || (p.cls === "ranger" && td < 200) || (p.cls === "priest" && (td < 150 || p.hp < p.maxHp * 0.5)) ? 1 : 0;
        if (td < 40 && Math.random() < 0.05) inp.b = 1;
        if (td < 60 && Math.random() < 0.02) inp.d = 1;
      }
      // coincé : un pas de côté
      b.stuck = (mx || my) && Math.hypot(p.x - b.lastX, p.y - b.lastY) < 0.4 ? b.stuck + dt : 0;
      b.lastX = p.x; b.lastY = p.y;
      if (b.stuck > 0.6) { const a = Math.random() * Math.PI * 2; mx = Math.cos(a); my = Math.sin(a); b.stuck = 0; inp.j = 1; }
      inp.mx = mx; inp.my = my; inp.r = aim;
      h.queue.push(inp);
    }
  }
}
