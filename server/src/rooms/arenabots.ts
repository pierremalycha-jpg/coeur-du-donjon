// ─────────────────────────────────────────────────────────────
//  Bots du deathmatch (11/12) : ils chassent l'adversaire visible le plus proche,
//  tournent autour en tirant (distance) ou foncent au contact (mêlée), sautent et glissent,
//  et vont chercher soins, armure et buffs quand personne n'est en vue.
//  Ils fabriquent des entrées comme un vrai client (même simulation que les joueurs).
// ─────────────────────────────────────────────────────────────
import { CHARGE, HERO_PROJ, TILE, heroDamage } from "../../../shared/constants";
import { DMATCH, DM_MOVE, isDmItem } from "../../../shared/deathmatch";
import { CHASM, Grid, LAVA, bfs, lineOfSight, lineOfWalk } from "../../../shared/dungeon";
import type { HeroInput } from "../../../shared/movement";
import type { GameState, Player } from "./schema";

export interface ArenaHost {
  state: GameState;
  grid: Grid | null;
  hs: Map<string, { queue: HeroInput[] }>;
}

interface Brain {
  seq: number; strafe: number; strafeT: number; goal: string; goalT: number; lastX: number; lastY: number; stuck: number; err: number; jumpT: number;
  tid: string; svx: number; svy: number; slideT: number; hop: boolean; seen: Set<string>; chargeT: number; seenT: number;
}

export class ArenaBots {
  ids = new Set<string>();
  brains = new Map<string, Brain>();
  private tiles = "";
  private fields = new Map<string, Int32Array>();   // « x,y » d'un objet → distances de marche
  /** Précision des bots (0 = parfaite) : erreur de visée en radians. Réglée par l'agent d'équilibrage. */
  aimErr = 0.09;
  /** Temps de réaction (s) : la visée suit le mouvement de la cible avec ce retard (pas de visée parfaite sur un zigzag). */
  react = 0.25;
  /** Chance de voir venir un projectile et de l'esquiver (esquive de côté, ou saut). */
  dodge = 0.3;
  /** Mêlée : ampleur du zigzag en approche, et envie de glisser / d'esquiver vers la cible (par pas). */
  zig = 0.55;
  closeRate = 0.04;
  /** Temps (s) à garder la cible en vue avant de frapper (un humain met un instant à réagir). */
  wait = 0;
  constructor(private host: ArenaHost) {}

  /** Difficulté choisie au salon (voir DMATCH.botLevels). */
  setLevel(n: number) {
    const L = DMATCH.botLevels[Math.max(0, Math.min(DMATCH.botLevels.length - 1, n))];
    this.aimErr = L.aimErr; this.react = L.react; this.dodge = L.dodge; this.zig = L.zig; this.closeRate = L.close; this.wait = L.wait;
  }

  add(id: string) { this.ids.add(id); this.brains.set(id, { seq: 0, strafe: 1, strafeT: 0, goal: "", goalT: 0, lastX: 0, lastY: 0, stuck: 0, err: 0, jumpT: 0, tid: "", svx: 0, svy: 0, slideT: 0, hop: false, seen: new Set(), chargeT: 0, seenT: 0 }); }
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

  /** Le point où l'on retombe d'un saut lancé maintenant (ou en cours) est-il sûr (ni gouffre ni lave, avec une marge) ? */
  /** Dégâts d'un coup de base contre un héros (pour décider d'achever). */
  private power(p: Player) { return heroDamage(p.cls, DMATCH.level, 0) * (DMATCH.pvp[p.cls as keyof typeof DMATCH.pvp] ?? 1); }

  private safeLanding(p: Player, g: Grid, t: number, vx = p.vx ?? 0, vy = p.vy ?? 0) {
    const bad = (x: number, y: number) => { const v = g.terrainAt(x, y); return v === CHASM || v === LAVA; };
    const lx = p.x + vx * t, ly = p.y + vy * t;
    if (bad(p.x + vx * t * 0.85, p.y + vy * t * 0.85)) return false;
    for (const [ox, oy] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) if (bad(lx + ox, ly + oy)) return false;
    return true;
  }

  /** En l'air au-dessus du vide : la direction (contrôle en l'air) qui ramène au-dessus du sol, la plus proche de l'intention. */
  private airSteer(p: Player, g: Grid, mx: number, my: number): [number, number] {
    const z = p.z ?? 0, vz = p.vz ?? 0, G = DM_MOVE.gravity;
    const T = Math.max(0.03, (vz + Math.sqrt(Math.max(0, vz * vz + 2 * G * z))) / G);
    if (this.safeLanding(p, g, T)) return [mx, my];
    const sp = p.speed, gain = Math.min(sp, DM_MOVE.airAccel * sp * T) * 0.5;
    const ia = mx || my ? Math.atan2(my, mx) : Math.atan2(-(p.vy ?? 0), -(p.vx ?? 0));
    let best: [number, number] | null = null, bd = 9;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      if (!this.safeLanding(p, g, T, (p.vx ?? 0) + dx * gain, (p.vy ?? 0) + dy * gain)) continue;
      const d = Math.abs(Math.atan2(Math.sin(a - ia), Math.cos(a - ia)));
      if (d < bd) { bd = d; best = [dx, dy]; }
    }
    return best ?? [mx, my];
  }

  tick(dt: number) {
    const s = this.host.state, g = this.host.grid;
    if (!this.ids.size) return;
    if (s.tiles !== this.tiles) { this.tiles = s.tiles; this.fields.clear(); }
    for (const id of this.ids) {
      const p = s.players.get(id), h = this.host.hs.get(id), b = this.brains.get(id);
      if (!p || !h || !b) continue;
      const inp: HeroInput = { s: ++b.seq, mx: 0, my: 0, d: 0, a: 0, k: 0, q: 0, r: p.aim, j: 0, cr: 0 };
      if (s.phase !== "run" || !p.alive || !g) { b.slideT = 0; b.hop = false; h.queue.push(inp); continue; }
      const ranged = p.cls === "ranger" || p.cls === "mage";
      const air = (p.z ?? 0) > 0;
      // cible : l'adversaire visible le plus proche (une Ombre ne se voit que de près)
      let tgt: Player | null = null, td = 650, tid = "";
      s.players.forEach((o, oid) => {
        if (oid === id || o.role !== "hero" || !o.alive) return;
        const ghost = (o.buffs.get("dm_ghost") ?? 0) > 0 && !((o.buffs.get("dm_reveal") ?? 0) > 0);
        const d = Math.hypot(o.x - p.x, o.y - p.y);
        if (ghost && d > 110) return;
        if (d < td && lineOfSight(g, p.x, p.y, o.x, o.y)) { td = d; tgt = o; tid = oid; }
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
      b.jumpT -= dt;
      if (!t || (lowHp && td > 160)) {
        b.tid = "";
        const w = this.wanted(p);
        if (w) goTo(w.x, w.y);
        if (mx || my) aim = Math.atan2(my, mx);
        // de temps en temps, un saut en courant (le rythme d'un vrai joueur)
        if (b.jumpT <= 0 && Math.random() < 0.01) { inp.j = 1; b.jumpT = 1.5; }
      }
      if (t) {
        // ce que le bot « voit » du mouvement de sa cible : une moyenne qui suit avec un temps de réaction
        // (un changement de direction ou un zigzag le trompe un instant, comme un joueur)
        if (b.tid !== tid) { b.tid = tid; b.svx = 0; b.svy = 0; b.seenT = 0; }
        b.seenT += dt;
        const kr = Math.min(1, dt / this.react);
        b.svx += ((t.vx ?? 0) - b.svx) * kr; b.svy += ((t.vy ?? 0) - b.svy) * kr;
        const spd = p.cls === "ranger" ? HERO_PROJ.h_arrow.speed : p.cls === "mage" ? HERO_PROJ.fire.speed : 0;
        const lead = spd ? td / spd : 0;
        b.err += (Math.random() - 0.5) * 0.3 * dt * 10; b.err *= 0.9;
        const ax = t.x + b.svx * lead, ay = t.y + b.svy * lead;
        aim = Math.atan2(ay - p.y, ax - p.x) + b.err * this.aimErr * 4;
        const tAng = Math.atan2(t.y - p.y, t.x - p.x);
        b.strafeT -= dt;
        if (b.strafeT <= 0) { b.strafe = Math.random() < 0.5 ? -1 : 1; b.strafeT = 0.35 + Math.random() * 0.6; }
        const ux = Math.cos(tAng), uy = Math.sin(tAng);
        if (!(lowHp && td > 160)) {
          if (ranged) {
            const want = p.cls === "mage" ? 200 : 245;
            const fwd = td > want + 40 ? 0.7 : td < want - 60 ? -0.8 : 0;
            mx = ux * fwd - uy * b.strafe; my = uy * fwd + ux * b.strafe;
          } else {
            const reach = lineOfWalk(g, p.x, p.y, t.x, t.y);
            if (reach) {
              // de loin : zigzag pour fausser la visée ; au contact : un pas de côté en frappant
              const side = td > 90 ? this.zig : td < 70 ? 0.6 : 0;
              mx = ux - uy * b.strafe * side; my = uy + ux * b.strafe * side;
            } else goTo(t.x, t.y);
            // combler la distance : glissade (touche gardée), sauts enchaînés, esquive vers la cible
            if (reach && b.slideT <= 0 && (p.slideCd ?? 0) <= 0 && td > 130 && td < 340 && Math.random() < this.closeRate) b.slideT = 0.7;
            if (reach && td > 110 && td < 420) b.hop = true;
            if (reach && td > 75 && td < 170 && p.dashCd <= 0 && Math.random() < this.closeRate) { inp.d = 1; mx = ux; my = uy; }
          }
        }
        // saut d'esquive ou d'attaque de près (coup plongeant pour la mêlée)
        if (b.jumpT <= 0 && td < 260 && Math.random() < 0.025) { inp.j = 1; b.jumpT = 0.9; }
        // ne pas tituber dans un gouffre ou la lave en tournant autour
        const ahead = 26;
        if (!air && (!g.isFloorAt(p.x + mx * ahead, p.y + my * ahead) || g.terrainAt(p.x + mx * ahead, p.y + my * ahead) === LAVA)) { b.strafe = -b.strafe; mx = -mx * 0.5; my = -my * 0.5; }
        const range = p.cls === "warrior" ? 64 : p.cls === "priest" ? 56 : p.cls === "mage" ? 420 : 470;
        inp.a = td < range && b.seenT >= this.wait ? 1 : 0;
        // archère : tir chargé pour achever de loin (flèche lourde, plus rapide et plus longue)
        if (p.cls === "ranger") {
          const heavy = this.power(p) * (1 + CHARGE.mult);
          if (b.chargeT > 0 || (td > 330 && td < 600) || (t.hp <= heavy && td > 160 && td < 600)) {
            inp.a = 0; b.chargeT += dt;
            if (b.chargeT >= CHARGE.full) { inp.c = 1; b.chargeT = 0; }
          }
        }
        if (p.skillCd <= 0 && b.seenT >= this.wait) inp.k = (p.cls === "warrior" && td < 80) || (p.cls === "mage" && td < 110) || (p.cls === "ranger" && td < 130) || (p.cls === "priest" && (td < 150 || p.hp < p.maxHp * 0.5)) ? 1 : 0;
        if (td < 40 && Math.random() < 0.05) inp.b = 1;
        if (td < 60 && Math.random() < 0.02) inp.d = 1;
      } else { b.hop = false; b.chargeT = 0; }
      if (!t || td <= 110 || td >= 420) b.hop = false;
      // esquiver un projectile qui arrive (pas toujours : il faut le voir venir)
      if (!inp.d) s.projectiles.forEach((pr, pid) => {
        if (pr.kind === "e_arrow" || b.seen.has(pid)) return;
        const rx = p.x - pr.x, ry = p.y - pr.y, v2 = pr.vx * pr.vx + pr.vy * pr.vy;
        const tc = (rx * pr.vx + ry * pr.vy) / (v2 || 1);
        if (tc <= 0 || tc > 0.3) return;
        const cx = pr.x + pr.vx * tc - p.x, cy = pr.y + pr.vy * tc - p.y;
        if (Math.hypot(cx, cy) > 22) return;
        b.seen.add(pid);
        if (Math.random() >= this.dodge) return;
        if (p.dashCd <= 0) {
          // de côté, à angle droit de la trajectoire
          const l = Math.sqrt(v2) || 1, sd = Math.random() < 0.5 ? -1 : 1;
          inp.d = 1; mx = (-pr.vy / l) * sd; my = (pr.vx / l) * sd;
        } else if (!air && tc > 0.15 && this.safeLanding(p, g, 0.62)) inp.j = 1;
      });
      if (b.seen.size > 60) b.seen.clear();
      // saut enchaîné (touche gardée) seulement si l'on retombe sur du sol
      if (b.hop && !air && b.slideT <= 0.1 && this.safeLanding(p, g, 0.62, (p.vx ?? 0) * DM_MOVE.hopBoost, (p.vy ?? 0) * DM_MOVE.hopBoost)) inp.j = 1;
      if (inp.j && !air && !this.safeLanding(p, g, 0.62)) inp.j = 0;
      // en l'air au-dessus du vide : se rabattre vers la terre ferme
      if (air) [mx, my] = this.airSteer(p, g, mx, my);
      // glissade : la touche reste gardée le temps de la glissade
      if (b.slideT > 0) { if (inp.j && !air) b.slideT = 0; else { inp.j = 0; inp.cr = 1; if (!air || (p.z ?? 0) < 4) b.slideT -= dt; } }
      // coincé : un pas de côté
      b.stuck = (mx || my) && Math.hypot(p.x - b.lastX, p.y - b.lastY) < 0.4 ? b.stuck + dt : 0;
      b.lastX = p.x; b.lastY = p.y;
      if (b.stuck > 0.6) { const a = Math.random() * Math.PI * 2; mx = Math.cos(a); my = Math.sin(a); b.stuck = 0; b.slideT = 0; if (this.safeLanding(p, g, 0.62, mx * p.speed, my * p.speed)) inp.j = 1; }
      inp.mx = mx; inp.my = my; inp.r = aim;
      h.queue.push(inp);
    }
  }
}
