// ─────────────────────────────────────────────────────────────
//  Profil du joueur, côté client (roadmap 1.1 et 1.2).
//
//  - Avec un compte : le profil vient du serveur, qui le crédite
//    lui-même en fin de partie (message « profile »). Le client
//    ne fait que l'afficher.
//  - Sans compte (invité) : le profil est gardé dans ce navigateur
//    (clé cdd-profile), et peut être repris à la création du compte.
//
//  Les deux anciennes clés (cdd-dm-profile, cdd-hero-profile) sont
//  reprises une fois, puis laissées en place (retour en arrière possible).
// ─────────────────────────────────────────────────────────────
import { dmStartValid } from "../../shared/constants";
import { blankProfile, buyNode, fromLegacy, sanitizeProfile, settle, type GameResult, type Profile, type SettleReport } from "../../shared/profile";
import { BUY_ERROR } from "../../shared/progression";

const LOCAL = "cdd-profile", ACC = "cdd-account";
const readJson = (k: string): unknown => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };

function loadLocal(): Profile {
  const raw = readJson(LOCAL);
  if (raw) return sanitizeProfile(raw);
  const p = fromLegacy(readJson("cdd-dm-profile"), readJson("cdd-hero-profile"));
  localStorage.setItem(LOCAL, JSON.stringify(p));
  return p;
}
let local = loadLocal();
const saveLocal = () => localStorage.setItem(LOCAL, JSON.stringify(local));

export interface Account { token: string; name: string }
let account: Account | null = (() => {
  const a: any = readJson(ACC);
  return a && typeof a.token === "string" && typeof a.name === "string" ? { token: a.token, name: a.name } : null;
})();
/** Profil du compte, tel que le serveur l'a envoyé (null tant qu'il n'est pas arrivé). */
let remote: Profile | null = null;
const pending = blankProfile();

/** Profil affiché : celui du compte si l'on est connecté, sinon celui de ce navigateur. */
export const prof = (): Profile => (account ? remote ?? pending : local);
export const currentAccount = () => account;
export const isLoggedIn = () => !!account;
/** Le profil du compte est-il bien arrivé du serveur ? (sinon, on affiche un profil vide en attendant) */
export const profileReady = () => !account || !!remote;
/** La progression de ce navigateur vaut-elle d'être reprise dans un compte ? */
export const localHasProgress = () => local.dm.games + local.hero.games > 0;
export const localProfile = () => local;

const listeners: (() => void)[] = [];
export const onProfileChange = (fn: () => void) => { listeners.push(fn); };
const changed = () => { for (const f of listeners) f(); };

// ── Invité : le serveur envoie le résultat de la partie, le navigateur l'applique (même calcul que pour un compte) ──
/** Applique une partie terminée au profil de ce navigateur (invité seulement : un compte est crédité par le serveur). */
export function applyLocalResult(r: GameResult, day: string): { before: Profile; after: Profile; report: SettleReport } | null {
  if (account) return null;
  const before = local, out = settle(local, r, day);
  local = out.profile; saveLocal(); changed();
  return { before, after: local, report: out.report };
}
/** Coche ou décoche un talent de départ (le plus ancien cède sa place si tous les emplacements sont pris). */
export function toggleStart(id: string, slots: number) {
  const p = prof(), start = [...p.dm.start];
  const i = start.indexOf(id);
  if (i >= 0) start.splice(i, 1);
  else { start.push(id); while (start.length > slots) start.shift(); }
  p.dm.start = dmStartValid(p.dm.xp, start);   // pour un compte, le serveur l'enregistre en recevant « dmprofile »
  if (!account) saveLocal();
  changed();
}

// ── Compte ──
let endpoint = "";
export function setAccountEndpoint(url: string) { endpoint = url; }

export interface AccountReply { ok: boolean; message?: string }
async function call(path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${endpoint}/api/account/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...(account ? { Authorization: `Bearer ${account.token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.message ?? `Erreur ${res.status}`), { status: res.status });
  return data;
}
function signedIn(data: any) {
  account = { token: data.token, name: data.name };
  localStorage.setItem(ACC, JSON.stringify(account));
  localStorage.setItem("cdd-name", data.name);
  remote = sanitizeProfile(data.profile);
  changed();
}
const offline = (e: any) => (e?.status ? e.message : "Serveur injoignable : réessaie dans un instant.");

export async function login(name: string, password: string): Promise<AccountReply> {
  try { signedIn(await call("login", { name, password })); return { ok: true }; } catch (e: any) { return { ok: false, message: offline(e) }; }
}
/** Crée le compte ; reprend si demandé la progression de ce navigateur (plafonnée par le serveur). */
export async function register(name: string, password: string, importLocal: boolean): Promise<AccountReply> {
  try {
    signedIn(await call("register", { name, password, import: importLocal ? local : undefined }));
    return { ok: true };
  } catch (e: any) { return { ok: false, message: offline(e) }; }
}
/** Achète un nœud de l'Arbre des Ténèbres (compte : sur le serveur ; invité : dans ce navigateur). */
export async function buy(id: string): Promise<AccountReply> {
  if (!account) {
    const out = buyNode(local, id);
    if ("error" in out) return { ok: false, message: BUY_ERROR[out.error] };
    local = out.profile; saveLocal(); changed();
    return { ok: true };
  }
  try { remote = sanitizeProfile((await call("buy", { id })).profile); changed(); return { ok: true }; }
  catch (e: any) { return { ok: false, message: offline(e) }; }
}
export async function logout() {
  if (account) await call("logout", {}).catch(() => { /* jeton déjà oublié côté serveur : sans importance */ });
  account = null; remote = null;
  localStorage.removeItem(ACC);
  changed();
}
/**
 * Recharge le profil du compte. Une session expirée déconnecte ; un serveur injoignable garde le compte
 * (on réessaiera), mais affiche un profil vide plutôt que celui du navigateur.
 */
export async function refreshAccount(): Promise<void> {
  if (!account) return;
  try { remote = sanitizeProfile((await call("me")).profile); changed(); }
  catch (e: any) { if (e?.status === 401) { account = null; remote = null; localStorage.removeItem(ACC); changed(); } }
}
/** Fin de partie : le serveur a crédité le compte et envoie le profil d'après. */
export function setRemoteProfile(p: unknown) {
  if (!account) return;
  remote = sanitizeProfile(p); changed();
}
export type { GameResult, Profile, SettleReport };
