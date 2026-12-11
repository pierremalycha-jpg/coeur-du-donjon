// ─────────────────────────────────────────────────────────────
//  ArenaRoom — mode Deathmatch (11/12) : héros contre héros, chacun pour soi.
//  Reprend la simulation des héros de DungeonRoom (déplacement, attaques, compétences,
//  projectiles) et y ajoute : dégâts entre héros, saut/glissade, objets de la carte,
//  buffs temporaires, score aux éliminations, réapparitions et bots.
// ─────────────────────────────────────────────────────────────
import type { Client } from "colyseus";
import { CLASSES, HERO, TILE, classOf, heroDamage, isBiome, type HeroClass } from "../../../shared/constants";
import { DMATCH, DM_ARMOR, DM_ITEMS, DM_MOVE, generateArena, isDmItem, type Arena, type DmItem } from "../../../shared/deathmatch";
import { BIOME_IDS } from "../../../shared/constants";
import { CHASM, Grid, LAVA } from "../../../shared/dungeon";
import { airGrid, type MoveOpts } from "../../../shared/movement";
import { DungeonRoom } from "./DungeonRoom";
import { ArenaBots } from "./arenabots";
import { Feature, Heart, Match, Pickup, Player } from "./schema";

interface Respawn { kind: DmItem; x: number; y: number; t: number }
interface FragStat { dmg: number; streak: number; best: number; items: number }

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export class ArenaRoom extends DungeonRoom {
  pvp = true;
  maxClients = DMATCH.maxPlayers;
  arena: Arena | null = null;
  air: Grid | null = null;
  opts: MoveOpts | null = null;
  itemT: Respawn[] = [];
  fstat = new Map<string, FragStat>();
  lastHit = new Map<string, { by: string; t: number }>();   // dernier agresseur (une chute après un coup lui revient)
  aBots = new ArenaBots(this);
  dmClock = 0;
  lavaAcc = new Map<string, number>();
  spect = new Set<string>();

  onCreate(options?: any) {
    super.onCreate({ ...(options ?? {}), solo: 0 });
    const m = new Match();
    m.on = true; m.fragLimit = DMATCH.fragDefault; m.minutes = DMATCH.minutesDefault;
    m.bots = Math.max(0, Math.min(DMATCH.maxPlayers - 1, Math.floor(Number(options?.bots) || 0)));
    m.botLevel = DMATCH.botLevelDefault;
    this.aBots.setLevel(m.botLevel);
    this.state.match = m;
    this.state.biomePick = "random";
    // réglages du salon (n'importe quel joueur : pas de Maître ici)
    this.onMessage("dmset", (_c, msg: any) => {
      if (this.state.phase !== "lobby") return;
      const mt = this.state.match;
      if (isNum(msg?.frags) && (DMATCH.fragLimits as readonly number[]).includes(msg.frags)) mt.fragLimit = msg.frags;
      if (isNum(msg?.minutes) && (DMATCH.minutes as readonly number[]).includes(msg.minutes)) mt.minutes = msg.minutes;
      if (isNum(msg?.bots)) { mt.bots = Math.max(0, Math.min(DMATCH.maxPlayers - 1, Math.floor(msg.bots))); this.syncBots(); }
      if (isNum(msg?.botLevel) && msg.botLevel >= 0 && msg.botLevel < DMATCH.botLevels.length) { mt.botLevel = Math.floor(msg.botLevel); this.aBots.setLevel(mt.botLevel); }
      if (msg?.biome === "random" || isBiome(msg?.biome)) this.state.biomePick = msg.biome;
      this.unreadyAll();
    });
  }

  onJoin(client: Client, options: any) {
    super.onJoin(client, { ...(options ?? {}), solo: 0 });
    const p = this.state.players.get(client.sessionId);
    // spectateur (tests d'équilibrage : les bots s'affrontent sans lui)
    if (p) p.role = options?.spectate ? "none" : "hero";
    if (options?.spectate) this.spect.add(client.sessionId);
    this.fstat.set(client.sessionId, newFrag());
    this.syncBots();
  }

  onLeave(client: Client) {
    this.fstat.delete(client.sessionId);
    this.spect.delete(client.sessionId);
    // plus aucun humain : les bots s'en vont aussi
    if (!this.clients.some((c) => c.sessionId !== client.sessionId)) {
      for (const id of this.aBots.ids) { this.state.players.delete(id); this.hs.delete(id); }
      this.aBots.clear();
    }
    super.onLeave(client);
    this.syncBots();
  }

  /** Les rôles ne changent pas en deathmatch (tout le monde est héros). */
  setRole(_c: Client, _role: unknown) {}
  setBots(_c: Client, _n: number) {}

  /** Ajuste le nombre de bots au salon (jamais plus de places que DMATCH.maxPlayers). */
  syncBots() {
    const s = this.state;
    if (s.phase !== "lobby") return;
    const humans = this.humans().filter((p) => p.role === "hero").length;
    const want = Math.max(0, Math.min(s.match.bots, DMATCH.maxPlayers - humans));
    const ids = [...this.aBots.ids];
    while (ids.length > want) { const id = ids.pop()!; s.players.delete(id); this.hs.delete(id); this.aBots.remove(id); this.fstat.delete(id); }
    const order: HeroClass[] = ["warrior", "ranger", "mage", "priest"];
    const NAMES = ["Brutus", "Sybille", "Morgane", "Anselme", "Garance", "Ulric", "Iseult"];
    for (let i = ids.length; i < want; i++) {
      const b = new Player();
      const used = new Set<number>(); s.players.forEach((o) => used.add(o.color));
      let color = 0; while (used.has(color)) color++;
      b.color = color; b.cls = order[i % 4]; b.role = "hero"; b.bot = true; b.ready = true;
      b.name = `${NAMES[i % NAMES.length]} (bot)`;
      const id = this.newId("bot");
      s.players.set(id, b);
      this.hs.set(id, { queue: [], atkCd: 0, combo: 0, comboT: 0, hitN: 0 });
      this.aBots.add(id);
      this.fstat.set(id, newFrag());
    }
  }

  // ── Crochets du combat ────────────────────────────────────
  foes(id: string): [string, Player][] {
    if (this.state.phase !== "run") return [];
    const out: [string, Player][] = [];
    this.state.players.forEach((o, oid) => { if (oid !== id && o.role === "hero" && o.alive) out.push([oid, o]); });
    return out;
  }

  moveOpts(p: Player): MoveOpts | undefined {
    if (!this.opts) return undefined;
    return { ...this.opts, haste: (p.buffs.get("dm_haste") ?? 0) > 0 ? DM_ITEMS.dm_haste.v : 0 };
  }

  power(p: Player) {
    return heroDamage(p.cls, DMATCH.level, 0);
  }

  heroAttack(id: string, p: Player, h: any, aim: number) {
    this.revealAndUnprotect(p);
    // coup plongeant : en retombant d'un saut, la mêlée frappe plus fort (géré dans pvpHit via la hauteur)
    super.heroAttack(id, p, h, aim);
    if ((p.buffs.get("dm_haste") ?? 0) > 0) h.atkCd /= 1 + 0.3;
  }

  chargedShot(id: string, p: Player, h: any, aim: number, c: number) {
    this.revealAndUnprotect(p);
    super.chargedShot(id, p, h, aim, c);
    if ((p.buffs.get("dm_haste") ?? 0) > 0) h.atkCd /= 1 + 0.3;
  }

  useSkill(id: string, p: Player, aim: number) {
    this.revealAndUnprotect(p);
    const hp0 = p.hp;
    super.useSkill(id, p, aim);
    // la Lumière sacrée du prêtre ne soigne que lui, à DMATCH.selfHealMult, en deathmatch
    if (p.cls === "priest") p.hp = Math.min(Math.max(p.maxHp, hp0), hp0 + Math.max(0, p.hp - hp0) * DMATCH.selfHealMult);
  }

  heroKick(id: string, p: Player, h: any, aim: number) {
    this.revealAndUnprotect(p);
    super.heroKick(id, p, h, aim);
  }

  revealAndUnprotect(p: Player) {
    if ((p.buffs.get("dm_ghost") ?? 0) > 0) p.buffs.set("dm_reveal", 1);
    if (p.invuln > 0 && p.invuln <= DMATCH.spawnInvuln) p.invuln = 0;
  }

  /** Les gouffres sont gérés par la réception (on peut sauter par-dessus). */
  fallCheck(_id: string, _p: Player) { return false; }

  /** Pas d'aura de soin pour les autres en deathmatch : le prêtre se régénère seul, lentement. */
  priestAura(dt: number) {
    this.state.players.forEach((p) => {
      if (p.role === "hero" && p.alive && p.cls === "priest" && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + DMATCH.priestRegen * dt);
    });
  }

  reachMult() { return DMATCH.meleeReach; }

  pvpHit(by: string, oid: string, o: Player, dmg: number, kx: number, ky: number, knock: number, heavy: boolean, src = "") {
    const s = this.state, a = s.players.get(by);
    if (!a || by === oid || !o.alive || s.phase !== "run") return;
    // un coup de mêlée passe sous les pieds d'un sauteur (et inversement)
    const melee = !src || src === "Tourbillon" || src === "Coup de pied";
    if (melee && Math.abs((a.z ?? 0) - (o.z ?? 0)) > DM_MOVE.hitH) return;
    if (o.invuln > 0 || o.dashT > 0) return;
    let v = dmg * (DMATCH.pvp[a.cls as HeroClass] ?? 1);
    if ((a.buffs.get("dm_rage") ?? 0) > 0) v *= DM_ITEMS.dm_rage.v;
    // difficulté : les bots frappent moins fort un joueur humain
    if (a.bot && !o.bot) v *= DMATCH.botLevels[s.match.botLevel]?.dmg ?? 1;
    // coup plongeant : la mêlée frappe plus fort en retombant
    if (melee && (a.z ?? 0) > 8 && (a.vz ?? 0) < 0) v *= DMATCH.plungeMult;
    knock *= src === "Coup de pied" ? DMATCH.knock.kick : melee ? DMATCH.knock.melee : DMATCH.knock.ranged;
    const dealt = this.hurt(oid, o, v, kx, ky, knock, by, src || weaponOf(a.cls));
    const fs = this.fstat.get(by);
    if (fs) fs.dmg += dealt;
    if (dealt > 0) this.clients.find((c) => c.sessionId === by)?.send("fx", {
      t: "hitmark", v: Math.round(dealt), k: o.hp <= 0 ? 1 : 0, h: heavy ? 1 : 0, m: melee ? 1 : 0,
      // où et dans quel sens : le client fait réagir la cible, gicler les éclats et secouer la caméra (11/12)
      id: oid, x: Math.round(o.x), y: Math.round(o.y), kx: Math.round(kx * 100) / 100, ky: Math.round(ky * 100) / 100,
    });
  }

  /** Applique des dégâts à un héros (bouclier, puis armure, puis PV). Renvoie les PV réellement retirés. */
  hurt(oid: string, o: Player, dmg: number, kx: number, ky: number, knock: number, by: string, src: string) {
    if (!o.alive) return 0;
    let v = dmg;
    const shT = o.buffs.get("dm_shield") ?? 0;
    if (shT > 0 && o.shield > 0) {
      const take = Math.min(o.shield, v);
      o.shield -= take; v -= take;
      if (o.shield <= 0) { o.buffs.delete("dm_shield"); this.broadcast("fx", { t: "shieldBreak", id: oid, x: Math.round(o.x), y: Math.round(o.y) }); }
      else this.broadcast("fx", { t: "block", id: oid, x: o.x, y: o.y });
    }
    if (v > 0 && o.armor > 0) {
      const take = Math.min(o.armor, v * DM_ARMOR.absorb);
      o.armor = Math.max(0, Math.round(o.armor - take)); v -= take;
    }
    const hpLoss = Math.min(o.hp, v);
    o.hp -= v;
    o.kbx += kx * knock; o.kby += ky * knock;
    if (by) this.lastHit.set(oid, { by, t: this.dmClock });
    this.broadcast("fx", { t: "hurt", id: oid, x: o.x, y: o.y - 16, v: Math.round(dmg), kx: Math.round(kx * 100) / 100, ky: Math.round(ky * 100) / 100 });
    if (o.hp <= 0) this.frag(oid, o, by, src);
    return hpLoss;
  }

  /** Élimination : score, série, annonce, réapparition. by = "" : mort seul (chute, lave). */
  frag(oid: string, o: Player, by: string, src: string) {
    const s = this.state;
    o.hp = 0; o.alive = false; o.respawn = DMATCH.respawn;
    o.kbx = 0; o.kby = 0; o.vx = 0; o.vy = 0; o.dashT = 0; o.z = 0; o.vz = 0; o.pose = 0; o.slideT = 0;
    o.buffs.clear(); o.shield = 0; o.armor = 0;
    o.deaths++;
    const vs = this.fstat.get(oid); if (vs) vs.streak = 0;
    // une chute ou la lave juste après un coup : l'élimination revient à l'agresseur
    if (!by) { const lh = this.lastHit.get(oid); if (lh && this.dmClock - lh.t < 4) by = lh.by; }
    this.lastHit.delete(oid);
    const a = by && by !== oid ? s.players.get(by) : undefined;
    this.broadcast("fx", { t: "down", id: oid, x: o.x, y: o.y });
    if (a) {
      a.frags++; a.kills++;
      const fs = this.fstat.get(by);
      let streak = "";
      if (fs) {
        fs.streak++; fs.best = Math.max(fs.best, fs.streak);
        for (const [n, label] of DMATCH.streaks) if (fs.streak === n) streak = label;
      }
      this.broadcast("feed", { k: "frag", a: a.name, ac: a.cls, n: o.name, s: src, aid: by, vid: oid, st: streak, x: Math.round(o.x), y: Math.round(o.y) });
      this.clients.find((c) => c.sessionId === by)?.send("fx", { t: "frag", n: o.name, st: streak, f: a.frags });
      this.clients.find((c) => c.sessionId === oid)?.send("fx", { t: "fragged", n: a.name, s: src });
    } else {
      o.frags -= DMATCH.suicide;
      this.broadcast("feed", { k: "frag", a: "", n: o.name, s: src, vid: oid, x: Math.round(o.x), y: Math.round(o.y) });
      this.clients.find((c) => c.sessionId === oid)?.send("fx", { t: "fragged", n: "", s: src });
    }
    this.updateLeader();
    if (a && a.frags >= s.match.fragLimit) this.finish();
  }

  updateLeader() {
    let best = "", bf = -1e9;
    this.state.players.forEach((p, id) => { if (p.role === "hero" && (p.frags > bf || (p.frags === bf && best && p.deaths < this.state.players.get(best)!.deaths))) { bf = p.frags; best = id; } });
    if (best !== this.state.match.leader) {
      this.state.match.leader = best;
      if (best && bf > 0 && this.state.phase === "run") this.broadcast("fx", { t: "lead", id: best, n: this.state.players.get(best)!.name });
    }
  }

  // ── Partie ────────────────────────────────────────────────
  tryStart() {
    const s = this.state;
    if (s.phase !== "lobby") return;
    this.syncBots();
    s.players.forEach((p, id) => { p.role = this.spect.has(id) ? "none" : "hero"; p.ready = false; });
    if (this.countRole("hero") === 0) return;
    s.rg.go = 0;
    const seed = this.testSeed ?? (Math.random() * 0xffffffff) >>> 0;
    const biome = isBiome(s.biomePick) ? s.biomePick : BIOME_IDS[(seed >>> 5) % BIOME_IDS.length];
    const A = generateArena(seed, biome);
    this.arena = A;
    this.dungeon = null;
    this.grid = new Grid(A.w, A.h, A.tiles);
    this.air = airGrid(this.grid);
    this.opts = { pads: A.pads, air: this.air };
    this.gatesOpen = true;
    s.biome = biome; s.seed = seed;
    s.mapW = A.w; s.mapH = A.h;
    s.tiles = this.grid.toString();
    const c = A.center;
    s.entranceX = (c.x + c.w / 2) * TILE; s.entranceY = (c.y + c.h / 2) * TILE;
    s.entranceRoom.clear(); s.entranceRoom.push(c.x, c.y, c.w, c.h);
    s.exitX = -9999; s.exitY = -9999;
    const heart = new Heart();
    heart.x = -9999; heart.y = -9999; heart.hp = 0; heart.maxHp = 0;
    s.heart = heart;
    this.clearEntities();
    s.features.clear(); s.annexes.clear(); s.herses.clear(); s.sluices.clear();
    s.rg.chokes = ""; s.rg.keys = 0;
    for (const pd of A.pads) {
      const f = new Feature();
      f.kind = "pad"; f.x = pd.x; f.y = pd.y; f.kx = pd.tx; f.ky = pd.ty; f.v = 1;
      f.rx = Math.floor(pd.x / TILE); f.ry = Math.floor(pd.y / TILE); f.rw = 1; f.rh = 1;
      s.features.set(this.newId("f"), f);
    }
    this.itemT = [];
    for (const it of A.items) this.spawnItem(it.kind, it.x, it.y);
    s.runTime = (this.testRunTime || s.match.minutes * 60);
    s.minutes = s.match.minutes;
    this.pace = 1;
    s.winner = ""; s.endWhy = "";
    this.fstat.clear(); this.lastHit.clear();
    this.aBots.reset();
    let i = 0;
    s.players.forEach((p, id) => {
      if (p.role !== "hero") return;
      this.fstat.set(id, newFrag());
      this.resetFighter(p);
      const sp = A.spawns[(i++ * 5) % A.spawns.length];
      p.x = sp.x; p.y = sp.y;
      const h = this.hs.get(id);
      if (h) { h.queue.length = 0; h.atkCd = 0; h.combo = 0; h.comboT = 0; h.hitN = 0; (h as any).kickCd = 0; }
    });
    s.match.leader = "";
    s.phase = "prep";
    s.timer = 3;
    this.lock();
  }

  resetFighter(p: Player) {
    const cls = classOf(p.cls);
    p.level = DMATCH.level; p.xp = 0; p.xpNext = 0;
    p.dmgBonus = 0; p.hpBonus = 0; p.kills = 0; p.frags = 0; p.deaths = 0;
    p.maxHp = DMATCH.hp[p.cls as HeroClass] ?? cls.hp; p.hp = p.maxHp;
    p.speed = DMATCH.speed[p.cls as HeroClass] ?? cls.speed;
    p.skillCd = 0; p.dmgMult = 1;
    p.perks.clear(); p.choices.clear(); p.picks = 0; p.cursed = 0;
    p.weapon = ""; p.wl = 0; p.relics.clear(); p.gear.clear(); p.gLeech = 0; p.gCdr = 0; p.gArmor = 0; p.ward = 0; p.usedRooms = 0;
    p.alive = true; p.respawn = 0; p.invuln = DMATCH.spawnInvuln;
    p.dashT = 0; p.dashCd = 0; p.dashDx = 0; p.dashDy = 0; p.kbx = 0; p.kby = 0; p.vx = 0; p.vy = 0; p.slow = 0; p.frozen = 0; p.held = 0;
    p.z = 0; p.vz = 0; p.pose = 0; p.slideT = 0; p.slideCd = 0;
    p.armor = 0; p.shield = 0; p.buffs.clear();
  }

  startRun() {
    const s = this.state;
    s.phase = "run";
    s.timer = s.runTime;
    this.elapsed = 0;
    this.broadcast("fx", { t: "go", dm: 1 });
  }

  /** Point de réapparition : le plus loin des adversaires vivants (un peu de hasard parmi les meilleurs). */
  respawnHero(p: Player) {
    const A = this.arena;
    if (!A) return;
    const foes: Player[] = [];
    this.state.players.forEach((o) => { if (o !== p && o.role === "hero" && o.alive) foes.push(o); });
    const scored = A.spawns.map((sp) => ({ sp, d: foes.length ? Math.min(...foes.map((o) => Math.hypot(o.x - sp.x, o.y - sp.y))) : Math.random() }));
    scored.sort((a, b) => b.d - a.d);
    const pick = scored[Math.floor(Math.random() * Math.min(3, scored.length))].sp;
    const frags = p.frags, deaths = p.deaths;
    this.resetFighter(p);
    p.frags = frags; p.deaths = deaths;
    p.x = pick.x; p.y = pick.y;
    const h = [...this.state.players.entries()].find(([, o]) => o === p)?.[0];
    if (h) { const hs = this.hs.get(h); if (hs) { hs.atkCd = 0; (hs as any).kickCd = 0; } }
    this.broadcast("fx", { t: "respawn", x: p.x, y: p.y });
  }

  spawnItem(kind: DmItem, x: number, y: number) {
    const pk = new Pickup();
    pk.kind = kind; pk.x = x; pk.y = y;
    this.state.pickups.set(this.newId("p"), pk);
  }

  /** Ramassage des objets de la carte. */
  updatePickups() {
    const s = this.state;
    s.players.forEach((h, hid) => {
      if (h.role !== "hero" || !h.alive || (h.z ?? 0) > 30) return;
      for (const [pid, pk] of [...s.pickups.entries()]) {
        if (!isDmItem(pk.kind) || Math.hypot(h.x - pk.x, h.y - pk.y) > 22) continue;
        if (!this.applyDmItem(hid, h, pk.kind)) continue;
        s.pickups.delete(pid);
        this.itemT.push({ kind: pk.kind, x: pk.x, y: pk.y, t: DM_ITEMS[pk.kind].respawn });
        const fs = this.fstat.get(hid); if (fs) fs.items++;
        this.broadcast("fx", { t: "dmItem", id: hid, k: pk.kind, x: Math.round(pk.x), y: Math.round(pk.y) });
        if (DM_ITEMS[pk.kind].big) this.broadcast("feed", { k: "dmItem", n: h.name, it: pk.kind });
      }
    });
  }

  applyDmItem(hid: string, h: Player, k: DmItem) {
    const D = DM_ITEMS[k];
    switch (k) {
      case "dm_hp":
        if (h.hp >= h.maxHp) return false;
        h.hp = Math.min(h.maxHp, h.hp + D.v); return true;
      case "dm_mega":
        if (h.hp >= h.maxHp * DM_ARMOR.overMax) return false;
        h.hp = Math.min(h.maxHp * DM_ARMOR.overMax, h.hp + D.v); return true;
      case "dm_armor": case "dm_shard":
        if (h.armor >= DM_ARMOR.max) return false;
        h.armor = Math.min(DM_ARMOR.max, h.armor + D.v); return true;
      case "dm_shield":
        h.shield = D.v; h.buffs.set("dm_shield", D.t!); return true;
      case "dm_arcane": {
        const hs = this.hs.get(hid) as any;
        if (h.skillCd <= 0 && h.dashCd <= 0 && !(hs?.kickCd > 0)) return false;
        h.skillCd = 0; h.dashCd = 0; if (hs) hs.kickCd = 0;
        return true;
      }
      default:
        h.buffs.set(k, D.t!); return true;
    }
  }

  tick(dt: number) {
    const s = this.state;
    this.dmClock += dt;
    this.aBots.tick(dt);
    switch (s.phase) {
      case "lobby":
        if (s.rg.go > 0) { s.rg.go -= dt; if (s.rg.go <= 0) { s.rg.go = 0; this.tryStart(); } }
        this.updateHeroes(dt, false);
        break;
      case "prep":
        s.timer -= dt;
        this.updateHeroes(dt, false);
        if (s.timer <= 0) this.startRun();
        break;
      case "run":
        s.timer -= dt;
        this.elapsed += dt;
        this.updateHeroes(dt, true);
        this.updateProjectiles(dt);
        this.updateZones(dt);
        this.updateArena(dt);
        this.updatePickups();
        if (s.phase === "run" && s.timer <= 0) { s.timer = 0; this.finish(); }
        break;
      case "end":
        s.timer -= dt;
        this.updateHeroes(dt, false);
        if (s.timer <= 0) this.toLobby();
        break;
      default:
        this.updateHeroes(dt, false);
    }
  }

  /** Buffs, surplus de PV, lave et gouffres, réapparition des objets. */
  updateArena(dt: number) {
    const s = this.state, g = this.grid!;
    s.players.forEach((p, id) => {
      if (p.role !== "hero") return;
      for (const [k, v] of [...p.buffs.entries()]) {
        const nv = v - dt;
        if (nv <= 0) { p.buffs.delete(k); if (k === "dm_shield") p.shield = 0; }
        else p.buffs.set(k, nv);
      }
      if (!p.alive) return;
      if ((p.buffs.get("dm_regen") ?? 0) > 0 && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + DM_ITEMS.dm_regen.v * dt);
      if (p.hp > p.maxHp) p.hp = Math.max(p.maxHp, p.hp - DM_ARMOR.overDecay * dt);
      if ((p.z ?? 0) > 0) return;
      const t = g.terrainAt(p.x, p.y);
      if (t === CHASM) {
        this.broadcast("fx", { t: "chasm", id, x: Math.round(p.x), y: Math.round(p.y) });
        p.invuln = 0; p.dashT = 0;
        this.hurt(id, p, 9999, 0, 0, 0, "", "Chute");
      } else if (t === LAVA && p.dashT <= 0) {
        // la lave brûle par à-coups (4 par seconde)
        const acc = (this.lavaAcc.get(id) ?? 0) + dt;
        if (acc >= 0.25) { this.lavaAcc.set(id, 0); p.invuln = 0; this.hurt(id, p, DMATCH.lavaDps * 0.25, 0, 0, 0, "", "Lave"); }
        else this.lavaAcc.set(id, acc);
      }
    });
    for (const r of this.itemT) r.t -= dt;
    const due = this.itemT.filter((r) => r.t <= 0);
    if (due.length) {
      this.itemT = this.itemT.filter((r) => r.t > 0);
      for (const r of due) {
        this.spawnItem(r.kind, r.x, r.y);
        if (DM_ITEMS[r.kind].big) this.broadcast("fx", { t: "dmItemBack", k: r.kind, x: Math.round(r.x), y: Math.round(r.y) });
      }
    }
  }

  finish() {
    const s = this.state;
    if (s.phase !== "run") return;
    this.updateLeader();
    s.phase = "end";
    s.winner = s.match.leader;
    s.endWhy = "frags";
    s.timer = DMATCH.endTime;
    const st = this.arenaStats();
    this.broadcast("fx", { t: "end", w: s.winner, dm: 1 });
    this.broadcast("dmstats", st);
  }

  arenaStats() {
    const s = this.state;
    const rows: any[] = [];
    s.players.forEach((p, id) => {
      if (p.role !== "hero") return;
      const f = this.fstat.get(id) ?? newFrag();
      rows.push({ id, name: p.name, cls: p.cls, bot: p.bot, frags: p.frags, deaths: p.deaths, dmg: Math.round(f.dmg), best: f.best, items: f.items });
    });
    rows.sort((a, b) => b.frags - a.frags || a.deaths - b.deaths);
    return { time: Math.round(this.elapsed), biome: s.biome, winner: s.winner, rows, fragLimit: s.match.fragLimit };
  }

  toLobby() {
    super.toLobby();
    this.arena = null; this.opts = null;
    this.state.players.forEach((p) => { p.alive = true; p.z = 0; p.vz = 0; p.pose = 0; p.buffs.clear(); p.armor = 0; p.shield = 0; if (p.bot) p.ready = true; });
    this.syncBots();
  }

  // Ce qui n'existe pas en deathmatch
  endGame() { this.finish(); }
}

function newFrag(): FragStat { return { dmg: 0, streak: 0, best: 0, items: 0 }; }
function weaponOf(cls: string) {
  return cls === "warrior" ? "Épée" : cls === "ranger" ? "Arc" : cls === "mage" ? "Boule de feu" : cls === "priest" ? "Masse" : CLASSES.warrior.name;
}
