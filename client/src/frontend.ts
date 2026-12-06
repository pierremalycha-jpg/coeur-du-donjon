// ─────────────────────────────────────────────────────────────
//  Habillage « jeu vidéo » : écran de démarrage, intro du studio,
//  menu principal (héberger / rejoindre / réglages / quitter),
//  liens d'invitation (réseau local et Internet dans l'appli
//  Windows) et choix de la musique selon l'écran.
// ─────────────────────────────────────────────────────────────
import { playIntro } from "./intro";
import { play, playTrack } from "./sfx";

/** API fournie par l'appli de bureau (desktop/preload.cjs). Absente dans un navigateur. */
interface DesktopApi {
  hostInfo(): Promise<{ port: number; lan: string[]; tunnel: string | null; tunnelState: "off" | "starting" | "on" | "error"; tunnelError?: string }>;
  startTunnel(): Promise<void>;
  onHostInfo(f: () => void): void;
  quit(): void;
  toggleFullscreen(): void;
}
const desktop = (window as any).cddDesktop as DesktopApi | undefined;
export const isDesktop = !!desktop;
const body = document.body;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Vrai si cette page est servie par le serveur de ce PC (on est l'hôte). */
const isLocalHost = ["localhost", "127.0.0.1"].includes(location.hostname);

// ── Musique selon l'écran ────────────────────────────────────
function syncMusic() {
  const s = body.dataset.screen, ph = body.dataset.phase;
  playTrack(s === "intro" || s === "start" ? "" : s === "game" && ph !== "lobby" ? "partie" : "menu");
}
new MutationObserver(syncMusic).observe(body, { attributes: true, attributeFilter: ["data-screen", "data-phase"] });

// ── Démarrage : (clic) → intro du studio → menu ──────────────
export function boot() {
  body.classList.toggle("desktop", isDesktop);
  const params = new URLSearchParams(location.search);
  // un lien d'invitation mène droit au menu, panneau « Rejoindre » ouvert
  if (params.get("code")) { body.dataset.screen = "menu"; showJoin(true); return; }
  if (sessionStorage.getItem("cdd-intro")) { body.dataset.screen = "menu"; return; }
  const run = () => {
    body.dataset.screen = "intro";
    playIntro(() => { sessionStorage.setItem("cdd-intro", "1"); body.dataset.screen = "menu"; });
  };
  // Le navigateur n'accepte le son qu'après un geste : on demande un clic.
  // L'appli Windows, elle, peut jouer le son tout de suite.
  if (isDesktop) run();
  else {
    body.dataset.screen = "start";
    const go = () => { window.removeEventListener("keydown", go); $("start").removeEventListener("pointerdown", go); run(); };
    window.addEventListener("keydown", go); $("start").addEventListener("pointerdown", go);
  }
}

// ── Menu principal ───────────────────────────────────────────
function showJoin(on: boolean) {
  $("menu").classList.toggle("join", on);
  if (on) window.setTimeout(() => ($("name") as HTMLInputElement).value ? $("code").focus() : $("name").focus(), 50);
}
$("btn-show-join").onclick = () => { play("open"); showJoin(true); };
$("btn-join-back").onclick = () => { play("back"); showJoin(false); $("menu-msg").textContent = ""; };
$("btn-menu-settings").onclick = () => $("btn-settings").click();
$("btn-quit").onclick = () => desktop?.quit();
window.addEventListener("keydown", (e) => {
  if (e.key === "F11" && desktop) { e.preventDefault(); desktop.toggleFullscreen(); }
  if (e.key === "Escape" && body.dataset.screen === "menu" && $("menu").classList.contains("join")) showJoin(false);
});

/**
 * Lit ce que le joueur a collé : un code seul, ou un lien d'invitation
 * (http://192.168.1.20:2567/?code=abc, https://….trycloudflare.com/?code=abc).
 */
export function parseInvite(raw: string): { code: string; origin: string } | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^[\w-]+$/.test(v)) return { code: v, origin: location.origin };
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `http://${v}`);
    const code = u.searchParams.get("code") ?? "";
    return { code, origin: u.origin };
  } catch { return null; }
}

/** Rejoint une partie hébergée ailleurs : la fenêtre charge le jeu depuis le PC de l'hôte. */
export function goToHost(origin: string, code: string, name: string) {
  const q = new URLSearchParams();
  if (code) q.set("code", code);
  if (name) q.set("name", name);
  q.set("auto", "1");
  location.href = `${origin}/?${q}`;
}

// ── Invitation (salon) ───────────────────────────────────────
let lastCode = "";
let info: Awaited<ReturnType<DesktopApi["hostInfo"]>> | null = null;

/** Meilleur lien à envoyer : Internet s'il est prêt, sinon réseau local, sinon l'adresse de la page. */
export function inviteLink(code: string) {
  if (desktop && isLocalHost && info) {
    if (info.tunnel) return `${info.tunnel}/?code=${code}`;
    if (info.lan[0]) return `http://${info.lan[0]}:${info.port}/?code=${code}`;
  }
  return `${location.origin}${location.pathname}?code=${code}`;
}

function copy(text: string, what: string) {
  navigator.clipboard?.writeText(text).then(() => toastFn(`${what} copié !`), () => toastFn(text));
}
let toastFn: (m: string) => void = () => {};
export function setToast(f: (m: string) => void) { toastFn = f; }

function row(label: string, help: string, value: string | null, status: string) {
  const li = document.createElement("div");
  li.className = "inv";
  const head = document.createElement("div");
  head.innerHTML = `<b></b> <small></small>`;
  head.querySelector("b")!.textContent = label;
  head.querySelector("small")!.textContent = help;
  const line = document.createElement("div"); line.className = "inv-line";
  const field = document.createElement("input"); field.readOnly = true;
  field.value = value ?? status;
  field.classList.toggle("wait", !value);
  field.onfocus = () => field.select();
  const btn = document.createElement("button"); btn.className = "small"; btn.textContent = "Copier";
  btn.disabled = !value;
  btn.onclick = () => value && copy(value, "Lien");
  line.append(field, btn);
  li.append(head, line);
  return li;
}

export async function renderInvite(code: string) {
  lastCode = code;
  const box = $("invite");
  if (!desktop || !isLocalHost) { box.replaceChildren(); return; }
  info = await desktop.hostInfo();
  if (code !== lastCode) return;
  const lan = info.lan[0] ? `http://${info.lan[0]}:${info.port}/?code=${code}` : null;
  const net = info.tunnel ? `${info.tunnel}/?code=${code}` : null;
  const st = info.tunnelState === "error" ? `Indisponible (${info.tunnelError ?? "pas de connexion"})` : "Ouverture du passage Internet…";
  const netRow = row("Par Internet", "(tes amis sont ailleurs)", net, st);
  if (info.tunnelState === "error") {
    // le passage Internet n'a pas pu s'ouvrir : bouton pour réessayer
    const btn = netRow.querySelector("button")!;
    btn.disabled = false; btn.textContent = "Réessayer";
    btn.onclick = () => { void desktop!.startTunnel().then(() => renderInvite(code)); };
  }
  box.replaceChildren(
    netRow,
    row("Même box / Wi-Fi", "(tes amis sont chez toi)", lan, "Aucun réseau local trouvé"),
  );
  const p = document.createElement("p"); p.className = "inv-help";
  p.textContent = "Tes amis ouvrent ce lien dans Chrome ou Edge, ou le collent dans « Rejoindre une partie » de l'appli.";
  box.append(p);
}
if (desktop) desktop.onHostInfo(() => { if (lastCode && body.dataset.phase === "lobby") void renderInvite(lastCode); });

/** Appelé quand on crée une partie depuis l'appli : ouvre le passage Internet. */
export function onHosting() { if (desktop && isLocalHost) void desktop.startTunnel(); }
