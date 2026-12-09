// ─────────────────────────────────────────────────────────────
//  Le village partagé : les joueurs connectés au même serveur s'y
//  croisent entre deux parties. Les positions viennent des clients
//  (c'est un lieu de promenade, pas de combat) : le serveur se
//  contente de les borner. Il relaie aussi bulles et émotes, et
//  tient la liste des parties publiques en attente de joueurs.
// ─────────────────────────────────────────────────────────────
import { Room, type Client } from "colyseus";
import { schema, t, type SchemaType } from "@colyseus/schema";
import { VILLAGE, EMOTES, isLook } from "../../../shared/village";
import { accounts } from "../accounts";
import { openGames } from "./registry";

export const Walker = schema({
  name: t.string().default(""),
  title: t.string().default(""),
  look: t.string().default("warrior"),
  x: t.float32().default(0),
  y: t.float32().default(0),
  dir: t.uint8().default(0),           // 0..7 : sud, sud-est, est, nord-est, nord, nord-ouest, ouest, sud-ouest
  moving: t.boolean().default(false),
  layer: t.uint8().default(0),
  busy: t.boolean().default(false),    // en dialogue ou dans un menu (petits points au-dessus de la tête)
}, "Walker");
export type Walker = SchemaType<typeof Walker>;

export const GameInfo = schema({
  id: t.string().default(""),
  host: t.string().default(""),
  heroes: t.uint8().default(0),
  dm: t.boolean().default(false),
  biome: t.string().default(""),
}, "GameInfo");

export const VillageState = schema({
  players: t.map(Walker),
  games: t.array(GameInfo),
}, "VillageState");
export type VillageState = SchemaType<typeof VillageState>;

const clean = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, n) : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export class VillageRoom extends Room<{ state: VillageState }> {
  maxClients = VILLAGE.maxClients;
  lastSay = new Map<string, number>();
  lastEmo = new Map<string, number>();
  gamesKey = "";

  onCreate() {
    this.state = new VillageState();
    this.setPatchRate(66);
    this.onMessage("mv", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (!p) return;
      const layer = m?.l === 1 ? 1 : 0;
      const L = VILLAGE.layers[layer];
      const x = num(m?.x), y = num(m?.y), d = num(m?.d);
      if (x === null || y === null) return;
      p.layer = layer;
      p.x = Math.max(0, Math.min(L.w * VILLAGE.tile, x));
      p.y = Math.max(0, Math.min(L.h * VILLAGE.tile, y));
      if (d !== null) p.dir = Math.max(0, Math.min(7, Math.round(d)));
      p.moving = !!m?.m;
    });
    this.onMessage("look", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      if (!p) return;
      if (isLook(m?.look)) p.look = m.look;
      if (typeof m?.title === "string") p.title = clean(m.title, 40);
    });
    this.onMessage("busy", (c, m: any) => { const p = this.state.players.get(c.sessionId); if (p) p.busy = !!m?.on; });
    this.onMessage("say", (c, m: any) => {
      const p = this.state.players.get(c.sessionId);
      const text = clean(m?.t, VILLAGE.sayMax);
      const now = Date.now();
      if (!p || !text || now - (this.lastSay.get(c.sessionId) ?? 0) < VILLAGE.sayGap) return;
      this.lastSay.set(c.sessionId, now);
      this.broadcast("said", { id: c.sessionId, t: text });
    });
    this.onMessage("emo", (c, m: any) => {
      if (!this.state.players.has(c.sessionId) || !(EMOTES as readonly string[]).includes(m?.k)) return;
      const now = Date.now();
      if (now - (this.lastEmo.get(c.sessionId) ?? 0) < 500) return;
      this.lastEmo.set(c.sessionId, now);
      this.broadcast("emo", { id: c.sessionId, k: m.k });
    });
    this.clock.setInterval(() => this.syncGames(), 1500);
    this.syncGames();
  }

  syncGames() {
    const list = openGames();
    const key = JSON.stringify(list);
    if (key === this.gamesKey) return;
    this.gamesKey = key;
    this.state.games.clear();
    for (const g of list) {
      const e = new GameInfo();
      e.id = g.id; e.host = g.host; e.heroes = g.heroes; e.dm = g.dm; e.biome = g.biome;
      this.state.games.push(e);
    }
  }

  onJoin(client: Client, options: any) {
    const p = new Walker();
    const u = accounts.byToken(options?.token);
    p.name = u?.name ?? (clean(options?.name, 16) || "Voyageur");
    if (isLook(options?.look)) p.look = options.look;
    p.title = clean(options?.title, 40);
    const x = num(options?.x), y = num(options?.y);
    p.layer = options?.l === 1 ? 1 : 0;
    const L = VILLAGE.layers[p.layer];
    p.x = x === null ? L.w * VILLAGE.tile / 2 : Math.max(0, Math.min(L.w * VILLAGE.tile, x));
    p.y = y === null ? L.h * VILLAGE.tile / 2 : Math.max(0, Math.min(L.h * VILLAGE.tile, y));
    this.state.players.set(client.sessionId, p);
  }

  onLeave(client: Client) {
    this.state.players.delete(client.sessionId);
    this.lastSay.delete(client.sessionId);
    this.lastEmo.delete(client.sessionId);
  }
}
