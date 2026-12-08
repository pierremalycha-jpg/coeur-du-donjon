// ─────────────────────────────────────────────────────────────
//  Héros-bots du mode solo : une équipe pilotée par le serveur,
//  pour que le Maître du Donjon puisse s'entraîner sans joueurs.
//  Reprend la logique de tools/bots.ts (explorer, ouvrir les coffres,
//  actionner les leviers, puis attaquer le cœur), mais tourne dans la
//  room : les bots fabriquent des entrées comme un vrai client.
// ─────────────────────────────────────────────────────────────
import { CLASSES, GAME, HERO_PROJ, MONSTERS, TILE, paceOf, type HeroClass } from "../../../shared/constants";
import { Grid, bfs, lineOfSight, lineOfWalk } from "../../../shared/dungeon";
import type { HeroInput } from "../../../shared/movement";
import type { GameState, Player } from "./schema";

/** Ce dont les bots ont besoin de la room (sans dépendre de toute la classe). */
export interface BotHost {
  state: GameState;
  grid: Grid | null;
  hs: Map<string, { queue: HeroInput[] }>;
  pickPerk(id: string, perk: unknown): void;
  botPerk(id: string): void;
  gatesOpen: boolean;
}

/** Les bots ouvrent les coffres proches pendant les premières secondes, puis ne pensent plus qu'aux leviers et au cœur. */
const EXPLORE_TIME = 110;

interface Brain { seq: number; lastX: number; lastY: number; stuckT: number; jitterT: number; jx: number; jy: number; pickT: number }

export class HeroBots {
  ids = new Set<string>();
  brains = new Map<string, Brain>();
  private tiles = "";
  private grid: Grid | null = null;
  private heartDist: Int32Array | null = null;
  private wpDoor = false;
  private wpId = "";
  private wpLever = false;
  private wpField: Int32Array | null = null;
  private wpAge = 0;
  private t = 0;
  private exitDist: Int32Array | null = null;
  private guards = new Set<string>();   // bots qui défendent la porte contre la meute en cours

  constructor(private host: BotHost) {}

  add(id: string) { this.ids.add(id); this.brains.set(id, { seq: 0, lastX: 0, lastY: 0, stuckT: 0, jitterT: 0, jx: 0, jy: 0, pickT: 0 }); }
  remove(id: string) { this.ids.delete(id); this.brains.delete(id); }
  clear() { this.ids.clear(); this.brains.clear(); }
  /** Nouvelle partie : on oublie la carte précédente. */
  reset() { this.tiles = ""; this.grid = null; this.heartDist = null; this.exitDist = null; this.wpId = ""; this.wpField = null; this.t = 0; this.guards.clear(); }

  private refresh() {
    const s = this.host.state;
    if (s.tiles === this.tiles && this.grid) return;
    this.tiles = s.tiles;
    this.grid = Grid.fromString(s.mapW, s.mapH, s.tiles);
    this.heartDist = bfs(this.grid, [{ tx: Math.floor(s.heart.x / TILE), ty: Math.floor(s.heart.y / TILE) }]);
    this.exitDist = bfs(this.grid, [{ tx: Math.floor(s.exitX / TILE), ty: Math.floor(s.exitY / TILE) }]);
    this.wpId = ""; this.wpField = null;
  }

  private alive(): Player[] {
    const out: Player[] = [];
    this.host.state.players.forEach((p) => { if (p.role === "hero" && p.alive) out.push(p); });
    return out;
  }

  /** Objectif commun de l'équipe : coffre le plus proche (en début de partie), levier, puis le cœur. */
  private field(): { f: Int32Array; lever: { x: number; y: number } | null } {
    const s = this.host.state, g = this.grid!;
    const done = this.wpId && (this.wpDoor ? !s.features.get(this.wpId)?.lock
      : this.wpLever ? (s.features.get(this.wpId)?.v ?? 2) >= 2 : !s.pickups.has(this.wpId));
    // on garde la cible un moment, sauf si elle est atteinte (évite d'hésiter entre deux coffres)
    if (this.wpId && !done && this.wpField && this.wpAge < 40) {
      const f = s.features.get(this.wpId);
      return { f: this.wpField, lever: this.wpLever && f ? { x: f.x, y: f.y } : null };
    }
    this.wpId = ""; this.wpField = null; this.wpAge = 0;
    const team = this.alive();
    if (!team.length) return { f: this.heartDist!, lever: null };
    const cx = team.reduce((a, p) => a + p.x, 0) / team.length, cy = team.reduce((a, p) => a + p.y, 0) / team.length;
    let best: { id: string; x: number; y: number; lever: boolean } | null = null, bd = Infinity;
    if (s.runTime - s.timer < EXPLORE_TIME * paceOf(s.runTime)) s.pickups.forEach((p, id) => {
      if (p.kind === "potion" || p.kind === "orb" || p.kind === "item") return;
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d < bd) { bd = d; best = { id, x: p.x, y: p.y, lever: false }; }
    });
    // un levier compte comme plus proche qu'un coffre : c'est l'objectif
    // portes scellées (08/12) : avec une clé, on va à la porte ; sans clé, on va chercher un coffre à clé
    let door = false;
    s.features.forEach((f, id) => {
      if (f.kind !== "lever" || f.v >= 2) return;
      if (f.lock && !s.rg.keys) return;
      const x = f.lock ? f.kx : f.x, y = f.lock ? f.ky : f.y;
      const d = Math.hypot(x - cx, y - cy) * 0.7;
      if (d < bd) { bd = d; best = { id, x, y, lever: !f.lock }; door = !!f.lock; }
    });
    s.pickups.forEach((p, id) => {
      if (p.kind !== "chest_key") return;
      const d = Math.hypot(p.x - cx, p.y - cy) * 0.6;
      if (d < bd) { bd = d; best = { id, x: p.x, y: p.y, lever: false }; door = false; }
    });
    if (!best) return { f: this.heartDist!, lever: null };
    const b = best as { id: string; x: number; y: number; lever: boolean };
    this.wpId = b.id; this.wpLever = b.lever; this.wpDoor = door;
    // une porte scellée est une grille (pas du sol) : on vise les cases de sol qui la touchent
    const bx = Math.floor(b.x / TILE), by = Math.floor(b.y / TILE);
    const src = door ? [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ tx: bx + dx, ty: by + dy })).filter((q) => g.isFloor(q.tx, q.ty)) : [];
    this.wpField = bfs(g, src.length ? src : [{ tx: bx, ty: by }]);
    return { f: this.wpField, lever: b.lever ? { x: b.x, y: b.y } : null };
  }

  /**
   * Défense de la porte : quand une meute de pillards court vers la sortie, les bots les plus proches
   * de la porte (deux s'ils sont au moins trois, sinon un) y retournent ; les autres continuent.
   * Une fois la meute passée, un garde reste réparer la barricade.
   */
  private pickGuards(scouts: number) {
    const s = this.host.state, g = this.grid!, ed = this.exitDist!;
    const team: [string, Player][] = [];
    for (const id of this.ids) { const p = s.players.get(id); if (p && p.role === "hero" && p.alive) team.push([id, p]); }
    for (const id of [...this.guards]) if (!team.some(([i]) => i === id)) this.guards.delete(id);
    // la recharge des meutes se voit à l'écran : quand elle touche à sa fin, les gardes rentrent à la porte
    const soon = s.cdWave > 0 && s.cdWave < 6 && !this.host.gatesOpen;
    const want = scouts > 0 || soon ? (team.length >= 3 ? 2 : 1) : s.barricade < 1 ? Math.min(1, this.guards.size) : 0;
    if (this.guards.size > want) [...this.guards].slice(want).forEach((id) => this.guards.delete(id));
    const dist = (p: Player) => { const v = ed[Math.floor(p.y / TILE) * g.w + Math.floor(p.x / TILE)]; return v < 0 ? 1e9 : v; };
    team.sort((a, b) => dist(a[1]) - dist(b[1]));
    for (const [id] of team) { if (this.guards.size >= want) break; this.guards.add(id); }
  }

  /** Appelé à chaque tick de simulation, avant le traitement des entrées des héros. */
  tick(dt: number) {
    const s = this.host.state;
    if (!this.ids.size || !s.tiles || !s.heart) return;
    this.refresh();
    const g = this.grid!;
    const run = s.phase === "run";
    this.t += dt;
    this.wpAge += dt;
    const { f: field0, lever: lever0 } = run ? this.field() : { f: this.heartDist!, lever: null };
    let scouts = 0;
    s.monsters.forEach((m) => { if (m.kind === "scout") scouts++; });
    if (run) this.pickGuards(scouts); else this.guards.clear();
    for (const id of this.ids) {
      const guard = this.guards.has(id);
      const field = guard ? this.exitDist! : field0, lever = guard ? null : lever0;
      const p = s.players.get(id), h = this.host.hs.get(id), b = this.brains.get(id);
      if (!p || !h || !b) continue;
      const inp: HeroInput = { s: ++b.seq, mx: 0, my: 0, d: 0, a: 0, k: 0, q: 0, r: p.aim };
      // point de compétence : dépensé dès qu'il est au camp (entrée, levier actionné) ou pendant sa réapparition
      b.pickT -= dt;
      if (run && p.picks > 0 && b.pickT <= 0) { b.pickT = 0.6; this.host.botPerk(id); }
      if (!run || !p.alive) { h.queue.push(inp); continue; }

      const ranged = p.cls === "ranger" || p.cls === "mage";
      // un tireur vise par-dessus un gouffre ; la mêlée ne poursuit que ce qu'elle peut atteindre à pied
      const see = ranged ? lineOfSight : lineOfWalk;
      // cible : le monstre visible le plus proche
      let target: { x: number; y: number } | null = null, td = ranged ? 250 : 95;
      // les pillards passent avant tout (un garde les voit de plus loin)
      const scoutR = guard ? (ranged ? 300 : 150) : (ranged ? 250 : 110);
      s.monsters.forEach((m) => {
        if (m.kind !== "scout") return;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d < scoutR && (!target || d < td) && see(g, p.x, p.y, m.x, m.y)) { td = d; target = m; }
      });
      // un repaire visible tout près : on le casse avant qu'il ne recrache des monstres
      if (!target) s.monsters.forEach((m) => {
        if (m.kind !== "lair") return;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d < (ranged ? 260 : 170) && (!target || d < td) && see(g, p.x, p.y, m.x, m.y)) { td = d; target = m; }
      });
      if (!target) s.monsters.forEach((m) => {
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d < td && see(g, p.x, p.y, m.x, m.y)) { td = d; target = m; }
      });
      const dh = Math.hypot(s.heart.x - p.x, s.heart.y - p.y);
      const toHeart = !guard && field === this.heartDist;
      let hitHeart = false;
      if (!target && toHeart && dh < (ranged ? 200 : 80) && lineOfSight(g, p.x, p.y, s.heart.x, s.heart.y)) { target = s.heart; hitHeart = true; }

      // déplacement : on descend le champ de distances vers l'objectif
      const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
      const atLever = !!lever && Math.hypot(lever.x - p.x, lever.y - p.y) < 22;
      // le garde se poste devant la porte (sur la barricade, pour la réparer)
      const atDoor = guard && Math.hypot(s.exitX - p.x, s.exitY - p.y) < (scouts ? 2.2 * TILE : 1.2 * TILE);
      const moving = guard ? !atDoor : toHeart ? dh > (ranged ? 150 : 50) : !atLever;
      let mx = 0, my = 0;
      if (moving) {
        let best = field[ty * g.w + tx], bx = tx, by = ty;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (dx && dy && (!g.isFloor(tx + dx, ty) || !g.isFloor(tx, ty + dy))) continue;
          const v = field[(ty + dy) * g.w + tx + dx];
          if (v >= 0 && (best < 0 || v < best)) { best = v; bx = tx + dx; by = ty + dy; }
        }
        mx = (bx + 0.5) * TILE - p.x; my = (by + 0.5) * TILE - p.y;
        // on attend un peu les autres si on est loin devant (l'équipe reste groupée)
        const l = Math.hypot(mx, my) || 1; mx /= l; my /= l;
      }
      // coincé (contre un monstre, un coin de mur) : quelques pas de côté
      b.stuckT = moving && Math.hypot(p.x - b.lastX, p.y - b.lastY) < 0.3 ? b.stuckT + dt : Math.max(0, b.stuckT - dt);
      b.lastX = p.x; b.lastY = p.y;
      if (b.stuckT > 0.8 && b.jitterT <= 0) { const a = Math.random() * Math.PI * 2; b.jx = Math.cos(a); b.jy = Math.sin(a); b.jitterT = 0.45; b.stuckT = 0; }
      if (b.jitterT > 0) { b.jitterT -= dt; mx = b.jx; my = b.jy; }

      const tgt = target as { x: number; y: number; kind?: string; dir?: number } | null;
      let aim = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : (mx || my ? Math.atan2(my, mx) : p.aim);
      // un pillard file droit vers la porte : les tireurs visent devant lui
      if (tgt && ranged && tgt.kind === "scout" && typeof tgt.dir === "number") {
        const lead = (td / (p.cls === "ranger" ? HERO_PROJ.h_arrow.speed : HERO_PROJ.fire.speed)) * MONSTERS.scout.speed;
        aim = Math.atan2(tgt.y + Math.sin(tgt.dir) * lead - p.y, tgt.x + Math.cos(tgt.dir) * lead - p.x);
      }
      if (tgt && !hitHeart) {
        if (ranged) { mx *= 0; my *= 0; if (td < 70) { mx = -Math.cos(aim) * 0.8; my = -Math.sin(aim) * 0.8; } }   // recule devant la mêlée
        else if (td > 40) { mx = Math.cos(aim); my = Math.sin(aim); }                                              // fonce au contact
        else { mx *= 0.3; my *= 0.3; }
      }
      // compétence : quand des monstres sont proches (prêtre : quand l'équipe est blessée)
      let k = 0;
      if (p.skillCd <= 0) {
        if (p.cls === "priest") k = this.alive().some((o) => o.hp < o.maxHp * 0.6 && Math.hypot(o.x - p.x, o.y - p.y) < 160) ? 1 : 0;
        else k = tgt && !hitHeart && td < (p.cls === "ranger" ? 220 : 100) ? 1 : 0;
      }
      const q = 0;
      // esquive de temps en temps quand un monstre colle de trop près
      const d = tgt && !hitHeart && td < 45 && Math.random() < 0.02 ? 1 : 0;
      inp.mx = mx; inp.my = my; inp.a = tgt ? 1 : 0; inp.k = k; inp.q = q; inp.d = d; inp.r = aim;
      h.queue.push(inp);
    }
  }
}

/** Composition de l'équipe de bots selon leur nombre. */
export function botClasses(n: number): HeroClass[] {
  const order: HeroClass[] = ["warrior", "ranger", "priest", "mage"];
  return order.slice(0, Math.max(1, Math.min(GAME.maxHeroes, n)));
}
export const botName = (cls: HeroClass) => `${CLASSES[cls].name} (bot)`;
