// ─────────────────────────────────────────────────────────────
//  Comptes des joueurs (roadmap 1.2).
//  Un compte = un nom unique + un mot de passe (haché avec scrypt)
//  + le profil (shared/profile.ts). Le serveur calcule et crédite
//  lui-même les gains de fin de partie : le client ne peut plus
//  gonfler sa progression.
//
//  Stockage : un fichier JSON (CDD_DATA/comptes.json, par défaut
//  ~/CoeurDuDonjon/comptes.json), réécrit de façon atomique. Toute
//  la lecture/écriture passe par AccountStore : le jour où il faudra
//  une vraie base de données, seul ce fichier change.
// ─────────────────────────────────────────────────────────────
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express, { type Application, type Request, type Response } from "express";
import { blankProfile, sanitizeProfile, capImport, settle, buyNode, type Profile, type GameResult, type SettleReport } from "../../shared/profile";
import { BUY_ERROR, dayOf } from "../../shared/progression";

export const ACCOUNT = {
  nameMin: 3, nameMax: 16,
  passMin: 6, passMax: 128,
  sessionDays: 90,
  /** Essais de connexion ratés tolérés par adresse, sur la fenêtre ci-dessous. */
  maxFails: 10, failWindowMs: 10 * 60 * 1000,
  /** Créations de compte par adresse et par heure. */
  maxSignups: 5,
};

interface UserRec { id: string; name: string; salt: string; hash: string; created: string; profile: Profile }
interface SessionRec { user: string; exp: number }
interface Db { v: 1; users: Record<string, UserRec>; sessions: Record<string, SessionRec> }

/** Lettres (accents compris), chiffres, espace, tiret, apostrophe, point, souligné. */
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u;
export function checkName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (n.length < ACCOUNT.nameMin || n.length > ACCOUNT.nameMax || !NAME_RE.test(n)) return null;
  return n;
}
/** Clé d'unicité : « Brann », « brann » et « BRANN » sont le même compte. */
const keyOf = (name: string) => name.normalize("NFC").toLocaleLowerCase("fr");
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function scrypt(password: string, salt: string): Promise<string> {
  return new Promise((res, rej) => crypto.scrypt(password.normalize("NFC"), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k.toString("hex")))));
}

export type AccountError = "name" | "password" | "taken" | "credentials" | "busy";
export class AccountStore {
  private db: Db;
  private saveTimer: NodeJS.Timeout | null = null;
  constructor(readonly file: string) {
    this.db = { v: 1, users: {}, sessions: {} };
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (raw && raw.v === 1 && raw.users && raw.sessions) {
        this.db = raw;
        for (const u of Object.values(this.db.users)) u.profile = sanitizeProfile(u.profile);
      }
    } catch (e: any) {
      if (e?.code !== "ENOENT") {
        // fichier abîmé : on le met de côté plutôt que de l'écraser
        const aside = `${file}.illisible-${Date.now()}`;
        try { fs.renameSync(file, aside); } catch { /* rien à sauver */ }
        console.warn(`Comptes : ${file} illisible, mis de côté sous ${aside}`);
      }
    }
    this.purgeSessions();
  }

  /** Écriture atomique (fichier temporaire puis renommage), regroupée si plusieurs changements arrivent d'un coup. */
  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => { this.saveTimer = null; this.flush(); }, 200);
  }
  flush() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
  private purgeSessions() {
    const now = Date.now();
    for (const [k, s] of Object.entries(this.db.sessions)) if (s.exp < now || !this.db.users[s.user]) delete this.db.sessions[k];
  }
  private newSession(user: string): string {
    const token = crypto.randomBytes(32).toString("base64url");
    this.db.sessions[sha(token)] = { user, exp: Date.now() + ACCOUNT.sessionDays * 86400e3 };
    this.save();
    return token;
  }

  async register(nameRaw: unknown, password: unknown, imported?: unknown): Promise<{ token: string; user: UserRec } | AccountError> {
    const name = checkName(nameRaw);
    if (!name) return "name";
    if (typeof password !== "string" || password.length < ACCOUNT.passMin || password.length > ACCOUNT.passMax) return "password";
    const id = keyOf(name);
    if (this.db.users[id]) return "taken";
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await scrypt(password, salt);
    if (this.db.users[id]) return "taken";   // créé pendant le hachage
    const profile = imported ? capImport(sanitizeProfile(imported)) : blankProfile();
    const user: UserRec = { id, name, salt, hash, created: new Date().toISOString(), profile };
    this.db.users[id] = user;
    return { token: this.newSession(id), user };
  }

  async login(nameRaw: unknown, password: unknown): Promise<{ token: string; user: UserRec } | AccountError> {
    const name = typeof nameRaw === "string" ? nameRaw.normalize("NFC").replace(/\s+/g, " ").trim() : "";
    const user = this.db.users[keyOf(name)];
    // on hache même sans compte : le temps de réponse ne dit pas si le nom existe
    const hash = await scrypt(typeof password === "string" ? password.slice(0, ACCOUNT.passMax) : "", user?.salt ?? "0".repeat(32));
    if (!user || !crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.hash, "hex"))) return "credentials";
    return { token: this.newSession(user.id), user };
  }

  logout(token: string) { delete this.db.sessions[sha(token)]; this.save(); }

  /** Compte lié à ce jeton, ou null (jeton inconnu ou expiré). */
  byToken(token: unknown): UserRec | null {
    if (typeof token !== "string" || token.length > 200) return null;
    const s = this.db.sessions[sha(token)];
    if (!s) return null;
    if (s.exp < Date.now()) { delete this.db.sessions[sha(token)]; this.save(); return null; }
    return this.db.users[s.user] ?? null;
  }
  byId(id: string): UserRec | null { return this.db.users[id] ?? null; }

  /** Crédite une partie terminée (`day` : jour local du serveur). Rend le profil d'avant, celui d'après et le compte rendu. */
  credit(id: string, r: GameResult, day: string = dayOf()): { before: Profile; after: Profile; report: SettleReport } | null {
    const u = this.db.users[id];
    if (!u) return null;
    const before = u.profile, out = settle(before, r, day);
    u.profile = out.profile;
    this.save();
    return { before, after: u.profile, report: out.report };
  }
  /** Achète un nœud de l'Arbre des Ténèbres. */
  buy(id: string, node: unknown): { profile: Profile } | { message: string } {
    const u = this.db.users[id];
    if (!u || typeof node !== "string") return { message: BUY_ERROR.unknown };
    const out = buyNode(u.profile, node);
    if ("error" in out) return { message: BUY_ERROR[out.error] };
    u.profile = out.profile;
    this.save();
    return out;
  }
  /** Talents de départ choisis par le Maître (déjà validés contre sa renommée). */
  setStart(id: string, start: string[]) {
    const u = this.db.users[id];
    if (!u || u.profile.dm.start.join() === start.join()) return;
    u.profile = sanitizeProfile({ ...u.profile, dm: { ...u.profile.dm, start } });
    this.save();
  }
}

export function defaultAccountFile() {
  return process.env.CDD_DATA ? path.join(process.env.CDD_DATA, "comptes.json") : path.join(os.homedir(), "CoeurDuDonjon", "comptes.json");
}
export const accounts = new AccountStore(defaultAccountFile());
// Colyseus gère l'arrêt (Ctrl+C, SIGTERM) et finit par process.exit : l'écriture en attente part à ce moment-là.
process.once("exit", () => { try { accounts.flush(); } catch (e) { console.error("Comptes : sauvegarde impossible", e); } });

const ERR: Record<AccountError, [number, string]> = {
  name: [400, `Nom de ${ACCOUNT.nameMin} à ${ACCOUNT.nameMax} caractères (lettres, chiffres, espace, tiret, apostrophe).`],
  password: [400, `Mot de passe de ${ACCOUNT.passMin} caractères au moins.`],
  taken: [409, "Ce nom est déjà pris."],
  credentials: [401, "Nom ou mot de passe incorrect."],
  busy: [429, "Trop d'essais. Réessaie dans quelques minutes."],
};

/** Petit compteur par adresse : protège la connexion et la création de compte contre les essais en rafale. */
class Limiter {
  private hits = new Map<string, number[]>();
  constructor(private max: number, private windowMs: number) {}
  blocked(ip: string) { return this.recent(ip).length >= this.max; }
  hit(ip: string) { const h = this.recent(ip); h.push(Date.now()); this.hits.set(ip, h); }
  private recent(ip: string) { const t = Date.now() - this.windowMs; return (this.hits.get(ip) ?? []).filter((x) => x > t); }
}

const publicUser = (u: UserRec) => ({ name: u.name, profile: u.profile });
const bearer = (req: Request) => (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");

/** Routes HTTP des comptes, sous /api/account. */
export function mountAccountRoutes(app: Application, store: AccountStore = accounts) {
  const fails = new Limiter(ACCOUNT.maxFails, ACCOUNT.failWindowMs), signups = new Limiter(ACCOUNT.maxSignups, 3600e3);
  const testing = process.env.CDD_TEST === "1";
  const r = express.Router();
  // Le client de développement (Vite, autre port) et les liens d'hôte appellent l'API d'une autre origine.
  // Aucun cookie : l'authentification passe par l'en-tête Authorization, donc ouvrir CORS ne donne rien de plus.
  r.use((req, res, next) => {
    res.set({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Cache-Control": "no-store" });
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  r.use(express.json({ limit: "16kb" }));
  const fail = (res: Response, e: AccountError) => res.status(ERR[e][0]).json({ error: e, message: ERR[e][1] });
  const ipOf = (req: Request) => req.ip ?? "?";

  r.post("/register", async (req, res) => {
    const ip = ipOf(req);
    if (!testing && signups.blocked(ip)) return fail(res, "busy");
    const out = await store.register(req.body?.name, req.body?.password, req.body?.import);
    if (typeof out === "string") return fail(res, out);
    signups.hit(ip);
    res.json({ token: out.token, ...publicUser(out.user) });
  });
  r.post("/login", async (req, res) => {
    const ip = ipOf(req);
    if (!testing && fails.blocked(ip)) return fail(res, "busy");
    const out = await store.login(req.body?.name, req.body?.password);
    if (typeof out === "string") { fails.hit(ip); return fail(res, out); }
    res.json({ token: out.token, ...publicUser(out.user) });
  });
  r.get("/me", (req, res) => {
    const u = store.byToken(bearer(req));
    if (!u) return res.status(401).json({ error: "session", message: "Session expirée : reconnecte-toi." });
    res.json(publicUser(u));
  });
  r.post("/logout", (req, res) => { store.logout(bearer(req)); res.json({ ok: true }); });
  r.post("/buy", (req, res) => {
    const u = store.byToken(bearer(req));
    if (!u) return res.status(401).json({ error: "session", message: "Session expirée : reconnecte-toi." });
    const out = store.buy(u.id, req.body?.id);
    if ("message" in out) return res.status(400).json({ error: "buy", message: out.message });
    res.json({ profile: out.profile });
  });
  app.use("/api/account", r);
}
