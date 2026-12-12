// ─────────────────────────────────────────────────────────────
//  Point d'entrée client : menu, salon, HUD (DOM) + jeu (Phaser).
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import { Client, type Room } from "@colyseus/sdk";
import {
  BOSS_INFO, BOSS_KINDS, CLASSES, CLASS_IDS, GAME, HERO_COLORS, HERO, MONSTERS, PERKS, ROOMS, SPELLS, classOf, heroDamage, isBoss,
  perkCount, skillCdFor, KICK, GIANT_HAND, NIGHT, type BossKind, type HeroClass, type SpellKind,
  ITEMS, RELIC, TOMES, WEAPON, BOSS_ORDERS, TALENTS, DM_PROG, DM_RANKS, RENOWN, dmRankOf, dmStartPool, type ItemKind, type TomeKind,
  BIOMES, BIOME_IDS, MIMIC, isBiome, type Biome, INVASION, packSize, LAIR, LAIR_KINDS, LAIR_ROMAN, lairTier,
  DURATIONS, DEFAULT_MINUTES, isDuration, invasionCd,
  CHAMP, CHAMP_INFO, champMax, type ChampKind,
  HERO_RENOWN, heroRankOf, heroRenownFor, legendaryCount, TRIAL, SHAPE,
  ANNEX, ANNEX_IDS, HERSE, DOCTRINES, DOCTRINE_IDS, isDoctrine, SIEGE, TIDE, NEMESIS, type DoctrineKind, type SiegeKind,
  GRIMOIRE, MERCHANT, POWER_KEYS, powerPool, powerCdMult, CAMP, type PowerKind, UNIT_KINDS, UNIT_LV, UNIT_NAMES, UNIT_ROMAN, WELL,
} from "../../shared/constants";
/** Ce qu'apporte chaque rang de repaires (bannière du Maître). */
const LAIR_PERKS = ["",
  `Fournées de 2, les rejetons chassent les héros proches, ${LAIR.max[1]} repaires`,
  `Fournées de 3, chasse plus lointaine, des élites, ${LAIR.max[2]} repaires`,
  `La marée : fournées de 4, les rejetons traquent les héros partout, ${LAIR.max[3]} repaires`];
import { GEAR_SLOTS, SLOT_NAMES, slotIcon, RARITY_NAMES, RARITY_CSS, LEG, AFFIXES, baseOf, canEquip, gearClass, CLASS_LABEL, decodeGear, gearIcon, gearName, gearLines, gearScore, affixOf, slotIndex, type Gear, type GearSlot } from "../../shared/loot";
import { GameScene, ORDER_TOOLS, TOOLS, handOf, bossOf, buildOf, champCount, heroCount, lairCount, orderCd, orderCost, spellCd, spellCost, toolAllowed, toolCost } from "./GameScene";
import { isMuted, onMuteChange, play, toggleMute } from "./sfx";
import { classIcon, paletteIcon } from "./textures";
import { Hand, type HandPose } from "./hand";
import { startMenuFx } from "./menufx";
import { closeAll, initNav, openOverlay, overlayOpen } from "./nav";
import { preloadArt, artPortrait } from "./art";
import { DEFAULTS, onSettings, resetSettings, setSetting, settings, type Settings } from "./settings";
import { applyLocalResult, prof, toggleStart, currentAccount, isLoggedIn, setAccountEndpoint, setRemoteProfile, onProfileChange } from "./profile";
import { renderEndReport } from "./endreport";
import { initRefuge } from "./refuge";
import { clearFeed, onFeedGo, pushFeed } from "./feed";
import { owns, nodeOf, classTitle } from "../../shared/progression";
import { initAccountUi } from "./accountui";
import { renderEndStats, type EndStats } from "./endstats";
import { loadFonts } from "./fonts";
import { boot, goToHost, inviteLink, onHosting, parseInvite, renderInvite, setToast } from "./frontend";
import { installMinimap } from "./minimap";
import { installDmWatch } from "./dmwatch";
import { clearTips, installTips, resetTips } from "./tips";
import { setSoloHandler } from "./solo";
import { initArena, menuMode, onRoomJoined, onRoomLeft, inArena, renderArenaLobby, arenaHud, arenaFx, renderEnd as renderArenaEnd } from "./arena";
import { faceFx, installFace, updateFace } from "./face";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const body = document.body;

// En dev (Vite sur :5173) le serveur est sur :2567 ; en prod, même origine.
const endpoint = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:2567` : location.origin;
const client = new Client(endpoint);
setAccountEndpoint(endpoint);

const scene = new GameScene();
new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  backgroundColor: "#08070a",
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  scene: [scene],
  input: { mouse: { preventDefaultWheel: true } },
});

let room: Room<any, any> | null = null;
/** Icône de la compétence de chaque classe dans la barre d'actions du héros. */
import { ATTACK_ICON, SKILL_ICON, abilityHTML, heroKit, initTips, perkAbility, powerAbility, setTip, type Ability } from "./codex";
initTips();
installFace($("hero-hud"));
/** Vrai quand le joueur quitte la partie de lui-même (menu de pause). */
let leaving = false;
installMinimap(scene);
installDmWatch(scene);
installTips(scene);
$("set-tips-reset").onclick = () => { resetTips(); errorToast("Les conseils s'afficheront de nouveau."); };

// ── Toast ────────────────────────────────────────────────────
let toastTimer = 0;
/** Relance une animation CSS portée par une classe. */
function replay(el: HTMLElement, cls: string) {
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
}
function toast(msg: string, err = false) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.toggle("err", err);
  replay(t, "show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove("show"), 1800);
}
const hand = new Hand();
function errorToast(msg: string) {
  toast(msg, true); play("error");
  hand.act("deny");
  // pas assez de mana / d'or : la barre de ressource tressaute
  if (/mana|d'or/.test(msg)) replay($("dm-fill").parentElement!, "deny");
}
scene.onError = errorToast;
// Vue à la première personne : Échap libère la souris (le navigateur garde la touche) → on ouvre la pause
scene.fps.onLockLost = () => {
  if (body.dataset.screen === "game" && !overlayOpen()) openOverlay("pause");
};
// les améliorations se choisissent au clavier (1, 2, 3) : la souris reste capturée pendant le combat
// la fiche du héros (Tab : carte + build) libère aussi la souris, pour cliquer sur ses choix
scene.fps.isBlocked = () => overlayOpen() || body.dataset.screen !== "game"
  || document.body.dataset.phase === "end" || document.body.dataset.phase === "lobby"
  || (body.classList.contains("mm-big") && body.dataset.role === "hero");
scene.onHand = (ev) => hand.act(ev);

// ── Barres avec « traînée » : la partie perdue reste visible un instant ──
const barPrev = new WeakMap<HTMLElement, number>();
function setBar(fill: HTMLElement, pct: number, flash = false) {
  pct = Math.max(0, Math.min(100, pct));
  const bar = fill.parentElement!;
  let lag = bar.querySelector<HTMLElement>(":scope > .lag");
  if (!lag) { lag = document.createElement("div"); lag.className = "lag"; bar.prepend(lag); }
  const prev = barPrev.get(fill) ?? pct;
  barPrev.set(fill, pct);
  fill.style.width = `${pct}%`;
  if (pct > prev) lag.classList.add("up"); else if (pct < prev) lag.classList.remove("up");
  lag.style.width = `${pct}%`;
  if (flash && pct < prev - 0.3) replay(bar, "hitflash");
}

// ── Orbes (vie du héros, XP, mana du Maître) : le liquide monte et descend ──
const orbPrev = new WeakMap<HTMLElement, number>();
function setOrb(liquid: HTMLElement, pct: number, flash = false) {
  pct = Math.max(0, Math.min(100, pct));
  const prev = orbPrev.get(liquid) ?? pct;
  orbPrev.set(liquid, pct);
  liquid.style.height = `${pct}%`;
  if (flash && pct < prev - 0.3) replay(liquid.parentElement!, "hitflash");
}

// l'éclair blanc d'une barre touchée ne doit pas bloquer ses autres animations (boss enragé…)
document.addEventListener("animationend", (e) => {
  if (e.animationName === "bar-hit") (e.target as HTMLElement).parentElement?.classList.remove("hitflash");
  if (e.animationName === "orb-hit") (e.target as HTMLElement).classList.remove("hitflash");
  if (e.animationName === "deny-shake") (e.target as HTMLElement).classList.remove("deny");
});

// ── Fond animé du menu et du salon ──
startMenuFx($<HTMLCanvasElement>("menu-fx"), () => body.dataset.screen === "menu" || body.dataset.phase === "lobby");

// ── Sons d'interface : survol et clic des boutons ──
let lastHover: Element | null = null;
document.addEventListener("pointerover", (e) => {
  const el = (e.target as Element | null)?.closest?.("button:not(:disabled), .slot, .cls, .perk");
  if (el && el !== lastHover) play("hover");
  lastHover = el ?? null;
});
document.addEventListener("click", (e) => {
  if ((e.target as Element | null)?.closest?.("button:not(.bcard):not(.perk), .slot, .cls")) play("click");
});

// Vignette rouge quand son héros est touché
scene.onHurtMe = () => {
  const v = $("vignette");
  v.classList.remove("hit"); void v.offsetWidth; v.classList.add("hit");
};
$("vignette").addEventListener("animationend", (e) => { if (e.animationName === "vig-hit") $("vignette").classList.remove("hit"); });

// ── Son : bouton et touche M ─────────────────────────────────
const muteBox = $<HTMLInputElement>("set-mute");
const renderMute = (m: boolean) => { muteBox.checked = m; };
renderMute(isMuted());
onMuteChange(renderMute);
muteBox.onchange = () => { if (muteBox.checked !== isMuted()) toggleMute(); };
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement)?.tagName === "INPUT") return;
  if (e.key === "m" || e.key === "M") toggleMute();
});

// ── Réglages : volumes, secousses, éclairs, curseur ──────────
const RANGES: [keyof Settings, string][] = [["volume", "set-volume"], ["music", "set-music"], ["sfx", "set-sfx"], ["shake", "set-shake"], ["mouseSens", "set-sens"]];
const CHECKS: [keyof Settings, string][] = [["flash", "set-flash"], ["hand", "set-hand"], ["glow", "set-glow"], ["toon", "set-toon"], ["fxAuto", "set-fxauto"], ["invertY", "set-inverty"], ["heroTrail", "set-trail"], ["fps3d", "set-fps3d"], ["aa", "set-aa"], ["tips", "set-tips"]];
function renderSettings() {
  for (const [k, id] of RANGES) {
    const v = Math.round((settings[k] as number) * 100);
    $<HTMLInputElement>(id).value = String(v);
    $(`${id}-v`).textContent = k === "shake" && v === 0 ? "aucune" : `${v} %`;
  }
  for (const [k, id] of CHECKS) $<HTMLInputElement>(id).checked = settings[k] as boolean;
  $<HTMLInputElement>("set-fps").checked = settings.heroView === "fps";
  $<HTMLInputElement>("set-fov").value = String(settings.fov);
  $("set-fov-v").textContent = `${settings.fov}°`;
}
$<HTMLInputElement>("set-fov").oninput = (e) => setSetting("fov", Number((e.target as HTMLInputElement).value));
$<HTMLInputElement>("set-fps").onchange = (e) => setSetting("heroView", (e.target as HTMLInputElement).checked ? "fps" : "top");
for (const [k, id] of RANGES) $<HTMLInputElement>(id).oninput = (e) => setSetting(k, Number((e.target as HTMLInputElement).value) / 100 as never);
for (const [k, id] of CHECKS) $<HTMLInputElement>(id).onchange = (e) => setSetting(k, (e.target as HTMLInputElement).checked as never);
// un petit son à chaque réglage de volume, une secousse d'essai pour les secousses
$("set-volume").onchange = $("set-sfx").onchange = () => play("coin");
$("set-shake").onchange = () => scene.shake(220, 0.012);
onSettings(renderSettings);
scene.onFxReduced = (lvl) => toast(lvl === 1 ? "Lueurs coupées pour garder le jeu fluide (voir Réglages)." : "Effets d'image coupés pour garder le jeu fluide (voir Réglages).", false);
renderSettings();
$("set-reset").onclick = () => resetSettings();
void DEFAULTS;

// ── Menu ─────────────────────────────────────────────────────
const nameInput = $<HTMLInputElement>("name");
/** Nom proposé d'office : on peut jouer sans rien taper. */
function randomName() {
  const A = ["Brann", "Ysolde", "Gaspard", "Mira", "Odon", "Lune", "Taillefer", "Rosalie", "Bastien", "Elfride"];
  const B = ["le Brave", "la Rusée", "le Téméraire", "l'Intrépide", "le Fourbe", "la Vive"];
  return `${A[Math.floor(Math.random() * A.length)]} ${B[Math.floor(Math.random() * B.length)]}`.slice(0, 16);
}
nameInput.value = localStorage.getItem("cdd-name") || randomName();
nameInput.onchange = () => localStorage.setItem("cdd-name", nameInput.value.trim());
const codeInput = $<HTMLInputElement>("code");
const params = new URLSearchParams(location.search);
if (params.get("code")) codeInput.value = params.get("code")!;
if (params.get("name")) nameInput.value = params.get("name")!;

async function connect(mode: "create" | "join" | "solo", bots = 3) {
  if (!nameInput.value.trim()) nameInput.value = randomName();
  const name = currentAccount()?.name ?? nameInput.value.trim();
  if (!isLoggedIn()) localStorage.setItem("cdd-name", name);
  // avec un compte, le jeton accompagne la demande : le serveur reprend le nom et la renommée du compte
  const token = currentAccount()?.token;
  $("menu-msg").textContent = "Connexion…";
  try {
    // deathmatch (11/12) : une salle « arena » ; en solo, des bots adversaires
    const arena = menuMode() === "dm";
    if (mode === "create") room = await client.create(arena ? "arena" : "dungeon", { name, token });
    else if (mode === "solo") room = await client.create(arena ? "arena" : "dungeon", arena ? { name, token, bots } : { name, token, solo: bots });
    else {
      const inv = parseInvite(codeInput.value);
      if (!inv || !inv.code) { $("menu-msg").textContent = "Colle le lien d'invitation (ou le code) de la partie."; return; }
      // lien vers le PC d'un autre joueur : on va chercher le jeu chez lui
      if (inv.origin !== location.origin) { $("menu-msg").textContent = "Connexion à l'hôte…"; goToHost(inv.origin, inv.code, name); return; }
      room = await client.joinById(inv.code, { name, token });
    }
  } catch (e: any) {
    $("menu-msg").textContent = mode === "join"
      ? "Impossible de rejoindre : code invalide ou partie déjà lancée."
      : `Serveur injoignable (${e?.message ?? e}).`;
    return;
  }
  $("menu-msg").textContent = "";
  play("confirm");
  if (mode === "create") onHosting();
  onJoined(room);
}
$("btn-create").onclick = () => connect("create");
setSoloHandler((n) => connect("solo", n));
$("btn-join").onclick = () => connect("join");
codeInput.onkeydown = (e) => { if (e.key === "Enter") connect("join"); };

function onJoined(r: Room<any, any>) {
  body.dataset.screen = "game";
  $("room-code").textContent = r.roomId;
  void renderInvite(r.roomId);
  history.replaceState(null, "", `?code=${r.roomId}`);
  onRoomJoined(r);
  scene.attach(r);
  r.onMessage("err", (m: any) => errorToast(m.m));
  r.onMessage("fx", (m: any) => onFx(m));
  r.onMessage("feed", (m: any) => pushFeed(m, body.dataset.role === "dm"));
  r.onMessage("ping", (m: any) => scene.addPing(m));
  onFeedGo((x, y) => scene.dmGoTo(x, y));
  r.onMessage("renown", () => { /* renommée du Maître : désormais dans « result » / « profile » */ });
  r.onMessage("stats", (m: EndStats) => { lastStats = m; renderBoard(); });
  // Fin de partie, invité : le serveur envoie le résultat, ce navigateur l'applique à son profil
  r.onMessage("result", (m: any) => {
    const out = applyLocalResult(m.result, m.day);
    if (out) { lastEnd = { r: m.result, ...out }; renderRenown(); }
  });
  // Fin de partie, compte : le serveur a crédité la partie et renvoie le profil d'avant et d'après
  r.onMessage("profile", (m: any) => {
    setRemoteProfile(m.after);
    lastEnd = { r: m.result, before: m.before, after: m.after, report: m.report };
    renderRenown();
  });
  sendProfile(r);
  // Coupure réseau : le SDK se reconnecte tout seul (le serveur garde la place 20 s).
  // On ne rejoue pas une rafale de vieux déplacements à la reconnexion.
  r.reconnection.maxEnqueuedMessages = 4;
  r.onDrop(() => banner("Connexion perdue…<small>Reconnexion en cours</small>", 0));
  r.onReconnect(() => { $("banner").classList.remove("show"); toast("Reconnecté !"); });
  r.onLeave(() => {
    room = null;
    onRoomLeft();
    clearFeed(); clearTips();
    closeAll();
    scene.detach();
    body.dataset.screen = "menu";
    body.dataset.phase = "lobby";
    body.dataset.role = "none";
    $("menu-msg").textContent = leaving ? "" : "Déconnecté de la partie.";
    leaving = false;
    history.replaceState(null, "", location.pathname);
  });
}

// ── Renommée du Maître : profil local, annoncé au serveur au salon ──
let lastStats: EndStats | null = null;
function renderBoard() {
  renderEndStats($("end-board"), lastStats, room?.sessionId ?? "");
  // la fiche détaillée remplace la liste sommaire des joueurs
  $("end-stats").hidden = !!lastStats;
}
let lastEnd: { r: any; before: any; after: any; report: any } | null = null;
let endShown: unknown = null;
let profileSentAt = 0;
function sendProfile(r: Room<any, any> | null = room) {
  profileSentAt = performance.now();
  r?.send("dmprofile", { xp: prof().dm.xp, start: prof().dm.start });
  r?.send("hprofile", { rank: heroRankOf(prof().hero.xp) });
  // invité : le profil complet (déblocages, maîtrise) ; un compte est lu sur le serveur, qui ignore ce message
  if (!isLoggedIn()) r?.send("prof", prof());
}
const talIcon = (id: string, cls = "") => `<img class="${cls}" src="/ui/talents/${id}.png" alt="" title="${TALENTS[id]?.name} — ${TALENTS[id]?.desc}">`;
let metaKey = "";
function renderMeta(me: any) {
  const box = $("dm-meta");
  const show = me?.role === "dm";
  box.classList.toggle("show", show);
  if (!show) return;
  // le serveur a-t-il bien notre profil ? (retour au salon après une partie, reconnexion…)
  const rank = dmRankOf(prof().dm.xp), R = DM_RANKS[rank], next = DM_RANKS[rank + 1];
  if ((me.dmRank !== rank || [...me.dmStart].join() !== prof().dm.start.join()) && performance.now() - profileSentAt > 600) sendProfile();
  const key = `${prof().dm.xp}|${prof().dm.start.join()}`;
  if (key === metaKey) return;
  metaKey = key;
  $("meta-title").textContent = `${R.title} · rang ${rank + 1}/${DM_RANKS.length}`;
  $("meta-fill").style.width = `${next ? (100 * (prof().dm.xp - R.xp)) / (next.xp - R.xp) : 100}%`;
  $("meta-txt").textContent = next
    ? `${prof().dm.xp} / ${next.xp} de renommée — prochain titre : ${next.title}. ${prof().dm.games} partie${prof().dm.games > 1 ? "s" : ""}, ${prof().dm.wins} victoire${prof().dm.wins > 1 ? "s" : ""}.`
    : `${prof().dm.xp} de renommée — rang maximal. ${prof().dm.games} parties, ${prof().dm.wins} victoires.`;
  const pool = dmStartPool(rank), grid = $("meta-start");
  grid.replaceChildren();
  DM_RANKS.forEach((rk, i) => rk.unlock.forEach((id) => {
    const el = document.createElement("button");
    const open = pool.includes(id);
    el.className = "mstart bcard" + (open ? "" : " locked") + (prof().dm.start.includes(id) ? " sel" : "");
    el.innerHTML = `<img src="/ui/talents/${id}.png" alt="">`;
    el.title = `${TALENTS[id].name} — ${TALENTS[id].desc}` + (open ? "" : ` (rang ${i + 1} : ${rk.title})`);
    if (!open) el.dataset.rank = String(i + 1);
    el.onclick = () => {
      if (!open) { toast(`Débloqué au rang ${i + 1} : ${rk.title}.`); return; }
      toggleStart(id, R.slots); play("click"); sendProfile(); renderMeta(me);
    };
    grid.append(el);
  }));
  $("meta-help").textContent = R.slots === 0
    ? "Joue une partie en Maître pour gagner de la renommée et débloquer tes premiers talents de départ."
    : `Talents de départ : ${prof().dm.start.length}/${R.slots} choisi${R.slots > 1 ? "s" : ""} (acquis dès le début de la partie).`;
}
/** Écran de fin : ce que la partie a rapporté (une seule fois par partie : les barres et les sons ne rejouent pas). */
function renderRenown() {
  const box = $("end-renown");
  if (!lastEnd) { box.replaceChildren(); endShown = null; return; }
  if (endShown === lastEnd) return;
  endShown = lastEnd;
  renderEndReport(box, lastEnd.r, lastEnd.before, lastEnd.after, lastEnd.report, !isLoggedIn());
}

// ── Salon ────────────────────────────────────────────────────
$("btn-hero").onclick = () => room?.send("role", { role: "hero" });
$("btn-dm").onclick = () => room?.send("role", { role: "dm" });
// Prêt : la partie se lance quand tout le monde l'est (compte à rebours de 3 s, annulé au moindre changement)
$("btn-start").onclick = () => {
  const me = room?.state.players.get(room.sessionId);
  room?.send("rdy", { on: !me?.ready }); play("click");
};
$("btn-copy").onclick = () => {
  const url = inviteLink(room?.roomId ?? "");
  navigator.clipboard?.writeText(url).then(() => toast("Lien d'invitation copié !"), () => toast(url));
};
$("btn-ready").onclick = () => room?.send("ready");
$("btn-lobby").onclick = () => room?.send("lobby");

// ── Infobulles de la barre d'action du héros (fiches du kit de sa classe) ──
{
  const kitOf = (i: number) => () => { const me = room?.state.players.get(room.sessionId); if (!me) return null; const k = heroKit(me.cls); return i === 0 ? k[0] : k.find((a) => a.tag === (i === 1 ? "Compétence" : "Mouvement")) ?? null; };
  setTip($("act-atk"), kitOf(0)); setTip($("act-skill"), kitOf(1)); setTip($("act-dash"), kitOf(2));
}

// ── Choix de la classe ───────────────────────────────────────
const classCards = CLASS_IDS.map((cls) => {
  const el = document.createElement("div");
  el.className = "cls";
  const name = document.createElement("span"); name.textContent = CLASSES[cls].name;
  const role = document.createElement("small"); role.textContent = CLASSES[cls].role;
  // portrait animé (PixelLab) : il respire, et marche quand la classe est choisie ou survolée
  el.append(artPortrait(cls, 96, () => el.classList.contains("sel") || el.matches(":hover")), name, role);
  el.onclick = () => { room?.send("cls", { cls }); play("click"); };
  $("class-pick").append(el);
  return { cls, el };
});
function renderClassPick(me: any) {
  if (!me) return;
  classCards.forEach((c) => c.el.classList.toggle("sel", c.cls === me.cls));
  const d = classOf(me.cls);
  // kit de la classe : chaque pouvoir avec son icône, sa touche et ce qu'il fait (retour de test du 08/12)
  const html = `<p class="kit-lead"><b>${d.name}</b> — ${d.desc}</p><div class="ab-list">${heroKit(me.cls).map((a) => `<div class="ab-card">${abilityHTML(a)}</div>`).join("")}</div>`;
  if ($("class-desc").innerHTML !== html) $("class-desc").innerHTML = html;
}

function playerLi(p: any, id: string) {
  const li = document.createElement("li");
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.background = "#" + HERO_COLORS[p.color % 4].toString(16).padStart(6, "0");
  li.append(dot, document.createTextNode(p.name));
  if (id === room?.sessionId) li.classList.add("me");
  return li;
}

let lobbyKey = "";
function renderLobby(s: any) {
  const heroes = $("list-heroes"), dm = $("list-dm"), none = $("list-none");
  let nh = 0, nd = 0, key = "";
  s.players.forEach((p: any, id: string) => {
    key += `${id}:${p.role}:${p.cls}:${p.color}:${p.name}:${p.dmRank}:${p.hRank}:${p.mastery}:${[...p.dmStart].join()}:${p.ready}|`;
    if (p.role === "hero") nh++; else if (p.role === "dm") nd++;
  });
  if (key !== lobbyKey) {
    lobbyKey = key;
    heroes.replaceChildren(); dm.replaceChildren(); none.replaceChildren();
    s.players.forEach((p: any, id: string) => {
      const li = playerLi(p, id);
      if (p.ready || p.bot) { li.classList.add("ready"); li.title = "Prêt"; }
      if (p.role === "hero") {
        li.append(` — ${classOf(p.cls).name}`);
        // maîtrise de la classe (phase 2) et son titre
        if (!p.bot && p.mastery > 1) {
          const m = document.createElement("small"); m.className = "lmastery";
          const t = classTitle(p.cls, p.mastery);
          m.textContent = ` · maîtrise ${p.mastery}${t ? ` (${t})` : ""}`;
          li.append(m);
        }
        // titre de Renommée (vision C11-B)
        const tt = document.createElement("small"); tt.textContent = ` · ${HERO_RENOWN.titles[p.hRank] ?? HERO_RENOWN.titles[0]}`;
        tt.style.color = HERO_RENOWN.colors[p.hRank] ?? HERO_RENOWN.colors[0];
        li.append(tt); heroes.append(li);
      }
      else if (p.role === "dm") {
        const t = document.createElement("span");
        t.className = "ltitle";
        t.innerHTML = `— ${DM_RANKS[p.dmRank]?.title ?? ""} ${[...p.dmStart].map((id: string) => talIcon(id, "lstart")).join("")}`;
        li.append(t); dm.append(li);
      }
      else { li.append(" — n'a pas encore choisi"); none.append(li); }
    });
  }
  const me = s.players.get(room!.sessionId);
  renderClassPick(me);
  renderBossPick(s, me);
  renderBiomePick(s, me);
  renderDocPick(s, me);
  renderTimePick(s, me);
  renderMeta(me);
  $<HTMLButtonElement>("btn-dm").disabled = nd > 0 && me?.role !== "dm";
  $("btn-dm").hidden = nd > 0;
  $("btn-hero").textContent = me?.role === "dm" ? "Passer héros" : "Jouer un héros";
  $<HTMLButtonElement>("btn-hero").disabled = nh >= GAME.maxHeroes && me?.role !== "hero";
  const canStart = nh > 0 || [...s.players.values()].some((p: any) => p.role === "none");
  renderBuildPick(s, me);
  // Prêt : chacun se déclare, la partie part 3 s après le dernier
  const humans = [...s.players.values()].filter((p: any) => !p.bot);
  const nReady = humans.filter((p: any) => p.ready).length;
  $<HTMLButtonElement>("btn-start").disabled = !canStart && !me?.ready;
  $("btn-start").textContent = me?.ready ? "Pas prêt" : humans.length <= 1 ? (nd === 0 ? "Lancer sans Maître" : "Lancer la partie") : "Prêt";
  $("btn-start").classList.toggle("primary", !me?.ready);
  const go = s.rg?.go ?? 0;
  const st = go > 0 ? `Lancement dans ${Math.ceil(go)}…` : humans.length > 1 ? `${nReady}/${humans.length} prêts` + (canStart ? "" : " · il faut au moins un héros") : "";
  if ($("ready-status").textContent !== st) $("ready-status").textContent = st;
  const bk = (isBoss(s.bossKind) ? s.bossKind : "boss") as BossKind;
  if (inArena()) {
    renderArenaLobby(s);
    $("btn-start").textContent = me?.ready ? "Pas prêt" : humans.length <= 1 ? "Lancer le combat" : "Prêt";
    $<HTMLButtonElement>("btn-start").disabled = false;
  }
  $("dm-choice").textContent = nd === 0 ? "" : `Le Maître a choisi : ${MONSTERS[bk].name} · ${isBiome(s.biomePick) ? BIOMES[s.biomePick as Biome].name : "lieu surprise"} · ${isDuration(s.minutes) ? s.minutes : DEFAULT_MINUTES} min`
    + (isDoctrine(s.doctrine) ? ` · doctrine ${DOCTRINES[s.doctrine as DoctrineKind].name} (faiblesse : ${DOCTRINES[s.doctrine as DoctrineKind].weak.toLowerCase()})` : "");
}

// ── Choix du boss (par le Maître, au salon ou pendant la préparation) ──
function bossCards(box: HTMLElement, mini: boolean) {
  return BOSS_KINDS.map((k) => {
    const el = document.createElement("button");
    el.className = "bcard";
    el.title = `${MONSTERS[k].name} — ${BOSS_INFO[k].desc}`;
    const name = document.createElement("span"); name.textContent = mini ? BOSS_INFO[k].short : MONSTERS[k].name;
    el.append(mini ? paletteIcon(k) : artPortrait(k, 72, () => el.classList.contains("sel") || el.matches(":hover")), name);
    el.onclick = () => { room?.send("boss", { k }); play("click"); };
    box.append(el);
    return { k, el };
  });
}
const bossPick = bossCards($("boss-pick"), false), dmBoss = bossCards($("dm-boss"), true);

// ── Choix du lieu (par le Maître, au salon) ──
const BIOME_DOT: Record<string, string> = { random: "#8a7a9a", crypt: "#7c6a60", sewers: "#5fa86a", cavern: "#7fd0f0", furnace: "#ff7a30" };
const biomePick = ["random", ...BIOME_IDS].map((k) => {
  const el = document.createElement("button");
  el.className = "bcard biome";
  // vignette : un coin de mur et de sol du lieu (jeu de tuiles PixelLab) ; « au hasard » : un point d'interrogation
  el.innerHTML = k === "random" ? `<i class="thumb rnd">?</i><span>Au hasard</span>`
    : `<i class="thumb" style="background-image:url(/art/${k}-walls.png)"></i><span>${BIOMES[k as Biome].name}</span>`;
  el.onclick = () => { room?.send("biome", { k }); play("click"); };
  $("biome-pick").append(el);
  return { k, el };
});
function renderBiomePick(s: any, me: any) {
  const k = isBiome(s.biomePick) ? s.biomePick : "random";
  for (const c of biomePick) { c.el.classList.toggle("sel", c.k === k); c.el.disabled = me?.role !== "dm"; }
  $("biome-desc").innerHTML = k === "random" ? "<b>Au hasard</b> — Crypte, égouts, cavernes ou fournaise : la surprise à l'ouverture des portes."
    : `<b>${BIOMES[k as Biome].name}</b> — ${BIOMES[k as Biome].desc}`;
}
// ── Doctrine du Maître (au salon) : deux sorts, une annexe moins chère, une faiblesse connue des héros ──
const DOC_DOT: Record<DoctrineKind, string> = { necro: "#7cff9a", warlord: "#ff8040" };
const docPick = DOCTRINE_IDS.map((k) => {
  const el = document.createElement("button");
  el.className = "bcard biome";
  el.innerHTML = `<i style="background:${DOC_DOT[k]}"></i><span>${DOCTRINES[k].name}</span>`;
  el.onclick = () => { room?.send("doctrine", { k }); play("click"); };
  $("doc-pick").append(el);
  return { k, el };
});
function renderDocPick(s: any, me: any) {
  const k = (isDoctrine(s.doctrine) ? s.doctrine : "necro") as DoctrineKind;
  for (const c of docPick) {
    c.el.classList.toggle("sel", c.k === k); c.el.disabled = me?.role !== "dm";
    const lock = lockOf("doctrine", c.k);
    markLock(c.el, lock, me?.role === "dm");
    c.el.title = me?.role === "dm" && lock ? lock : "";
  }
  const D = DOCTRINES[k];
  const html = `<b>${D.name}</b> — ${D.passive} Pouvoir (J) : ${D.spells.map((x) => SPELLS[x as SpellKind].name).join(", ")}. <i>Faiblesse : ${D.weak}</i>`;
  if ($("doc-desc").innerHTML !== html) $("doc-desc").innerHTML = html;
}
// ── Grimoire du Maître (au salon) : 3 pouvoirs parmi la réserve de sa doctrine ──
let buildDraft: string[] | null = null;   // choix en cours (moins de 3 pouvoirs) : pas encore envoyé
let buildKey = "";
function renderBuildPick(s: any, me: any) {
  const dm = me?.role === "dm";
  const pool = powerPool(s.doctrine), build = buildOf(s);
  const cur = buildDraft ?? build;
  const key = pool.join() + "|" + cur.join() + "|" + dm + "|" + prof().unlocks.join();
  if (key === buildKey) return;
  buildKey = key;
  const box = $("build-pick");
  box.replaceChildren();
  for (const k of pool) {
    const el = document.createElement("button");
    const on = cur.includes(k);
    el.className = "bcard biome power" + (on ? " sel" : "");
    el.innerHTML = `<img src="/ui/powers/${k}.png" alt=""><span>${SPELLS[k].name} <kbd>${POWER_KEYS[k].toUpperCase()}</kbd></span>`;
    setTip(el, powerAbility(k, POWER_KEYS[k]));
    el.disabled = !dm;
    const lock = lockOf("power", k);
    markLock(el, lock, dm);
    if (dm && lock) { el.title = lock; el.onclick = () => { errorToast(lock); play("error"); }; box.append(el); continue; }
    el.onclick = () => {
      let next = [...cur];
      if (next.includes(k)) next = next.filter((x) => x !== k);
      else if (next.length < GRIMOIRE.slots) next.push(k);
      else next = [...next.slice(1), k];   // plein : le plus ancien laisse sa place
      if (next.length === GRIMOIRE.slots) { buildDraft = null; room?.send("build", { list: next }); }
      else buildDraft = next;
      buildKey = ""; renderBuildPick(room!.state, room!.state.players.get(room!.sessionId));
      play("click");
    };
    box.append(el);
  }
  const left = GRIMOIRE.slots - cur.length;
  // la liste des pouvoirs choisis, avec icône et description (façon MOBA) : on sait ce qu'on emporte
  $("build-desc").innerHTML = `<b>Grimoire</b> — ${GRIMOIRE.slots} pouvoirs en main pendant la partie, choisis ici. `
    + (left > 0 ? `<i>Encore ${left} à choisir.</i>` : `Le marchand (N) les fait monter de rang et vend un ${GRIMOIRE.maxSlots}e emplacement.`)
    + `<span class="ab-list">${cur.map((k) => `<span class="ab-card">${abilityHTML(powerAbility(k as PowerKind, POWER_KEYS[k as PowerKind]))}</span>`).join("")}</span>`;
}

// ── Durée de la partie (par le Maître, au salon) ──
const timePick = DURATIONS.map((m) => {
  const el = document.createElement("button");
  el.className = "bcard time";
  el.textContent = `${m} min`;
  el.title = m === DEFAULT_MINUTES ? "Durée conseillée" : m < DEFAULT_MINUTES ? "Partie express" : "Partie longue : le Maître et ses repaires montent en puissance plus lentement";
  el.onclick = () => { room?.send("minutes", { m }); play("click"); };
  $("time-pick").append(el);
  return { m, el };
});
function renderTimePick(s: any, me: any) {
  const m = isDuration(s.minutes) ? s.minutes : DEFAULT_MINUTES;
  for (const c of timePick) { c.el.classList.toggle("sel", c.m === m); c.el.disabled = me?.role !== "dm"; }
}
const WAVE_TITLE = `Invasion : une meute de pillards sort d'un terrier et court vers la sortie du donjon (${packSize(1)} pillards, +${INVASION.packPerHero} par héros en plus). Lâche-la loin de la porte. Si assez de pillards s'échappent, le monde extérieur est envahi et tu gagnes. Une meute toutes les ${invasionCd(DURATIONS[0] * 60)} à ${invasionCd(DURATIONS[DURATIONS.length - 1] * 60)} s selon la durée de la partie. Quand la chambre du cœur s'ouvre, elle devient une horde de squelettes qui charge les héros.`;
const RUSH_TITLE = `Assaut final : une horde de ${packSize(1)} squelettes (+${INVASION.packPerHero} par héros en plus) surgit et charge les héros. Elle peut sortir plus près d'eux que d'habitude.`;

/** Ce choix est-il verrouillé pour moi (Arbre des Ténèbres) ? Rend l'explication, ou "" s'il est libre. */
function lockOf(kind: "boss" | "doctrine" | "power", ref: string): string {
  if (owns(prof().unlocks, kind, ref)) return "";
  const n = nodeOf(`${kind}:${ref}`);
  return n ? `À débloquer au Refuge (Arbre des Ténèbres) : rang ${n.rank + 1} et ${n.cost} Éclats du cœur.` : "";
}
function markLock(el: HTMLElement, lock: string, mine: boolean) {
  el.classList.toggle("lockd", mine && !!lock);
  if (mine && lock) el.dataset.lock = lock; else delete el.dataset.lock;
}
function renderBossPick(s: any, me: any) {
  const k = (isBoss(s.bossKind) ? s.bossKind : "boss") as BossKind;
  const canPick = me?.role === "dm";
  for (const c of [...bossPick, ...dmBoss]) {
    c.el.classList.toggle("sel", c.k === k); c.el.disabled = !canPick;
    const lock = lockOf("boss", c.k);
    markLock(c.el, lock, canPick);
    c.el.title = canPick && lock ? `${MONSTERS[c.k].name} — ${lock}` : `${MONSTERS[c.k].name} — ${BOSS_INFO[c.k].desc}`;
  }
  $("boss-desc").innerHTML = `<b>${MONSTERS[k].name}</b> — ${BOSS_INFO[k].desc}`;
}

// ── Palette du Maître du Donjon ──────────────────────────────
const palette = $("palette");
const folds = new Map<string, HTMLElement>();
const slots = TOOLS.map((t) => {
  const el = document.createElement("div");
  el.className = "slot" + (t.a === "spell" || t.a === "hand" || t.a === "night" ? " spell" : t.a === "wave" ? " spell wave" : "");
  if (t.a === "spell") el.title = SPELLS[t.k as SpellKind].desc;
  if (t.a === "wave") el.title = WAVE_TITLE;
  if (t.a === "mimic") el.title = `Piège un coffre fermé : il mord le héros qui l'ouvre (${MIMIC.bite} dégâts, l'esquive passe au travers) puis se bat. Vaincue, la mimique rend le butin. ${MIMIC.max} à la fois ; elles tressaillent de temps en temps.`;
  if (t.a === "lair") {
    const L = LAIR_KINDS[t.k as keyof typeof LAIR_KINDS], name = MONSTERS[t.k as keyof typeof MONSTERS].name.toLowerCase();
    el.title = `Repaire : produit un ${name} toutes les ${L.every} s (au plus ${L.cap} vivants), plus vite et en plus grand nombre quand tu montes de niveau. Les héros peuvent le détruire.`;
  }
  if (t.a === "champ") el.title = champTitle(t.k as ChampKind);
  if (t.a === "hand") el.title = `Fais descendre ta Main dans le donjon (${GIANT_HAND.cost} mana) et pilote-la toi-même ${GIANT_HAND.life} s : ZQSD pour la déplacer, clic gauche pour gifler, clic droit pour saisir un héros (clic gauche le lance, clic droit le repose). Les héros peuvent la repousser : recharge ${GIANT_HAND.cd} s, ${GIANT_HAND.cdDead} s si elle est détruite. E la rappelle.`;
  if (t.a === "night") el.title = `Ultime de L'Ombre (${NIGHT.cost} mana, recharge ${NIGHT.cd} s) : vise un sol loin des héros. Après ${NIGHT.warn} s d'annonce, le donjon plonge ${NIGHT.dur} s dans le noir ; l'Ombre surgit et tu la pilotes à la première personne, en vision nocturne (griffes au clic gauche, bond au clic droit). Seuls, les héros encaissent ×${NIGHT.alone.mult} ; groupés, bien moins. Repoussée, elle fuit et la nuit s'achève (recharge ${NIGHT.cdDead} s).`;
  if (t.a === "annex") el.title = `Annexe une salle. ${ANNEX.info.nest.desc} Les héros la purifient en y restant ${ANNEX.purify} s sans monstre : ils gagnent un coffre. ${ANNEX.max} au plus.`;
  if (t.a === "herse") el.title = `Herse : en préparation, pose-la en travers d'un couloir (${HERSE.maxLen} cases au plus, jamais de quoi couper le donjon). En jeu, clique dessus pour l'abaisser ${HERSE.down} s (recharge ${HERSE.cd} s). ${HERSE.max} au plus.`;
  if (t.a === "spell") {
    // pouvoirs du grimoire : icône PixelLab et fiche (coût et recharge au rang actuel)
    const ico = document.createElement("img"); ico.src = `/ui/powers/${t.k}.png`; ico.alt = ""; ico.className = "pw-ico";
    el.append(ico);
    setTip(el, () => powerAbility(t.k as PowerKind, t.key, room ? spellCost(room.state, t.k) : undefined, SPELLS[t.k as SpellKind].cd * powerCdMult(room?.state.rg?.ranks?.get(t.k) ?? 1)));
  } else if (t.a === "night") {
    const ico = document.createElement("img"); ico.src = "/ui/powers/night.png"; ico.alt = ""; ico.className = "pw-ico";
    ico.onerror = () => { ico.src = "/ui/powers/dark.png"; };
    el.append(ico);
  } else if (t.a === "hand") {
    const ico = document.createElement("img"); ico.src = "/ui/hand/slap.png"; ico.alt = ""; ico.className = "pw-ico";
    el.append(ico);
  } else el.append(paletteIcon(t.a === "lair" ? `lair_${t.k}` : t.a === "annex" ? "annex" : t.k));
  const name = document.createElement("span"); name.textContent = t.a === "champ" ? CHAMP_INFO[t.k as ChampKind].short : t.label;
  if (t.a !== "spell") { if (!el.title) el.title = t.label; else el.title = `${t.label} — ${el.title}`; }
  const cost = document.createElement("span"); cost.className = "cost";
  const key = document.createElement("b"); key.textContent = t.key.toUpperCase();
  el.append(name, cost, key);
  el.onclick = () => scene.setTool(scene.tool === t ? null : t);
  // un petit espace entre monstres, pièges et sorts
  const prev = TOOLS[TOOLS.indexOf(t) - 1];
  const grp = (x: typeof t) => x.a === "spell" || x.a === "hand" || x.a === "night" ? "spell" : x.a === "lair" ? "lair" : x.a === "wave" ? "wave" : x.a === "champ" ? "champ" : x.a === "annex" || x.a === "herse" ? "build" : "trap";
  // Barre allégée (08/12) : repaires et pièges sont rangés dans un tiroir qui ne montre que le dernier choisi ;
  // il s'ouvre au survol, et les touches 1-4 / 5-8 restent directes
  const f = foldOf(t);
  if (f) {
    let box = folds.get(f);
    if (!box) {
      box = document.createElement("div");
      box.className = "fold";
      box.dataset.fold = f;
      if (f === "trap") { const tag = document.createElement("span"); tag.className = "fold-tag"; tag.textContent = "Pièges 5-8"; box.append(tag); }
      if (prev && grp(prev) !== grp(t)) box.classList.add("grp");
      palette.append(box); folds.set(f, box);
      el.classList.add("cur");
    }
    box.append(el);
  } else {
    if (prev && grp(prev) !== grp(t)) el.classList.add("grp");
    palette.append(el);
  }
  return { t, el, cost, name };
});
/** Tiroir d'un outil (repaires, pièges) ou "" s'il a sa propre case. */
function foldOf(t: { a: string }) { return t.a === "lair" ? "lair" : t.a === "trap" || t.a === "mimic" ? "trap" : ""; }
/** Infobulle de la case Champion (selon le champion choisi). */
function champTitle(k: ChampKind) {
  return `Champion : ${MONSTERS[k].name} — ${CHAMP_INFO[k].desc} Un mini-boss qui garde l'endroit où tu le poses. `
    + `B (ou un clic sur la case) : champion suivant. ${CHAMP.max[0]} à la fois au début, jusqu'à ${CHAMP.max[3]} au niveau ${LAIR.tierAt[3]} ; un toutes les ${CHAMP.cd} s une fois les portes ouvertes. Vaincu, il lâche un coffre.`;
}
// Champion choisi : icône, nom et infobulle suivent le choix
const champSlot = slots.find((sl) => sl.t.a === "champ");
let champShown = champSlot?.t.k ?? "";
function syncChampSlot() {
  if (!champSlot || champSlot.t.k === champShown) return;
  champShown = champSlot.t.k;
  const k = champShown as ChampKind;
  champSlot.el.querySelector("canvas")?.replaceWith(paletteIcon(k));
  champSlot.name.textContent = CHAMP_INFO[k].short;
  champSlot.el.title = champTitle(k);
}
// Repaires posés / limite et rang (au-dessus des quatre repaires)
const lairBadge = document.createElement("span");
lairBadge.className = "lair-badge";
lairBadge.title = "Repaires en jeu / limite. Ils montent de rang (I à IV) avec ton niveau : niveaux " + LAIR.tierAt.join(", ") + ".";
folds.get("lair")?.append(lairBadge);
// Champions en jeu / limite (petite pastille sur la case)
const champBadge = document.createElement("span");
champBadge.className = "champ-badge";
champSlot?.el.append(champBadge);
// Attaques du boss incarné (une rangée qui n'apparaît que quand le Maître l'incarne)
const orderSlots = ORDER_TOOLS.map((t) => {
  const el = document.createElement("div");
  el.className = "slot order";
  const name = document.createElement("span");
  const cost = document.createElement("span"); cost.className = "cost";
  const key = document.createElement("b"); key.textContent = t.key.toUpperCase();
  el.append(name, cost, key);
  el.onclick = () => scene.pickTool(t);
  $("dm-orders").append(el);
  return { t, el, name, cost };
});
// Incarnation du boss
const possessBtn = $<HTMLButtonElement>("btn-possess");
possessBtn.onclick = () => { scene.togglePossess(); possessBtn.blur(); };
let cineTimer = 0;
scene.onPossess = (on) => {
  body.classList.toggle("possessed", on);
  // bandes de cinéma le temps de la plongée vers le boss
  body.classList.toggle("cine", on);
  clearTimeout(cineTimer);
  if (on) cineTimer = window.setTimeout(() => body.classList.remove("cine"), 1500);
  possessBtn.classList.toggle("on", on);
  possessBtn.querySelector("span")!.textContent = on ? "Relâcher" : "Incarner";
  if (on) {
    const m = room?.state.possessId ? room.state.monsters.get(room.state.possessId) : null;
    const boss = m && isBoss(m.kind);
    if (m?.kind === "shade" && (room?.state.rg?.night ?? 0) > 0) banner(`Tu es l'Ombre !<small>Tu vois dans le noir · ZQSD et souris · clic gauche griffes · clic droit bond · les héros isolés (losange rouge) sont des proies</small>`, 3200, "talents/possess");
    else if (m?.kind === "hand") banner(`Ta Main entre dans le donjon !<small>ZQSD bouger · clic gauche gifler · clic droit saisir un héros (clic gauche le lance) · E la rappelle</small>`, 2800, "talents/possess");
    else banner(`Tu incarnes ${boss ? "ton boss" : `ton ${(MONSTERS[m?.kind as keyof typeof MONSTERS]?.name ?? "monstre").toLowerCase()}`} !<small>ZQSD pour bouger, clic pour frapper · E pour relâcher</small>`, 2400, "talents/possess");
  }
};
scene.onToolChange = (tool) => {
  syncChampSlot();
  [...slots, ...orderSlots].forEach((s) => s.el.classList.toggle("sel", s.t === tool));
  // le tiroir garde en façade le dernier repaire / piège choisi
  const sl = slots.find((x) => x.t === tool), f = sl && foldOf(sl.t);
  if (sl && f) for (const o of slots) if (foldOf(o.t) === f) o.el.classList.toggle("cur", o === sl);
};

// ── HUD ──────────────────────────────────────────────────────
const fmt = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
let bannerTimer = 0;
function banner(html: string, ms = 2200, icon = "") {
  const b = $("banner");
  b.innerHTML = (icon ? `<img class="bicon" src="/ui/${icon}.png" alt="">` : "") + html;
  replay(b, "show");
  clearTimeout(bannerTimer);
  if (ms > 0) bannerTimer = window.setTimeout(() => b.classList.remove("show"), ms);
}

function onFx(m: any) {
  faceFx(m, room?.sessionId, room?.state.players.get(room.sessionId));
  if (m.t === "hitmark") scene.arenaHit(m);
  if (arenaFx(m, room?.sessionId ?? "")) return;
  if (m.t === "go") {
    banner("Les portes du donjon s'ouvrent !<small>Détruisez le cœur avant la fin du temps</small>", 2200, "ic-time");
    // la boucle clé → porte → levier, dite une fois en clair (09/12)
    let locked = 0;
    room?.state.features?.forEach((f: any) => { if (f.kind === "lever" && f.lock) locked++; });
    if (locked && room?.state.players.get(room.sessionId)?.role === "hero")
      window.setTimeout(() => banner(`<img class="bicon" src="/art/obj/key.png" alt="">Clé → porte → levier<small>Chaque levier est derrière une porte verrouillée. Prenez les clés (lueur cyan, gardées par des champions), puis avancez contre une porte : elle s'ouvre.</small>`, 5200), 2400);
  }
  if (m.t === "down" && m.id === room?.sessionId) { let lv = false; room?.state.features?.forEach((f: any) => { if (f.kind === "lever" && f.v >= 2) lv = true; });
    banner(`K.O. !<small>Retour ${lv ? "au dernier levier actionné" : "à l'entrée"} dans quelques secondes…</small>`, 2500, "ic-heart"); }
  const meRole = room?.state.players.get(room.sessionId)?.role;
  if (m.t === "fall" && m.id === room?.sessionId) banner("Une trappe !<small>Tu es retombé à l'entrée du donjon… (l'esquive passe par-dessus)</small>", 2400);
  const bn = (k: string) => MONSTERS[(isBoss(k) ? k : "boss") as BossKind].name;
  const art = (k: string) => k === "boss" ? "Le " : k === "shade" ? "" : "La ";
  const fem = m.k === "lich" || m.k === "spider" || m.k === "shade";
  if (m.t === "boss") banner(meRole === "dm"
    ? `${art(m.k)}${bn(m.k)} s'éveille !<small>Tant que ton boss vit, le cœur est invulnérable</small>`
    : `${art(m.k)}${bn(m.k)} s'éveille !<small>Abattez-${fem ? "la" : "le"} : tant que le boss vit, le cœur est invulnérable</small>`, 3200, "ic-boss");
  const RAGE: Record<string, string> = {
    boss: "Plus rapide, onde de choc et renforts",
    lich: "Salves plus larges, téléportations fréquentes",
    spider: "Plus rapide, bonds incessants, nouvelles couvées",
    shade: "Plus rapide, bonds et renforts",
  };
  if (m.t === "bossRage") banner(`${art(m.k)}${bn(m.k)} entre en rage !<small>${RAGE[m.k] ?? RAGE.boss}</small>`, 2200, "ic-boss");
  if (m.t === "die" && isBoss(m.k) && !m.tmp) banner(meRole === "dm"
    ? `${art(m.k)}${bn(m.k)} est ${fem ? "tombée" : "tombé"}…<small>Le cœur est à nouveau vulnérable</small>`
    : `${art(m.k)}${bn(m.k)} est ${fem ? "tombée" : "tombé"} !<small>Le cœur est vulnérable — achevez-le !</small>`, 2800, "ic-boss");
  // ── Étape 3 de la vision : raccourcis, niches secrètes, écluses, Épreuve ──
  // portes des leviers et clés (08/12, clés posées sur un socle depuis le 09/12)
  if (m.t === "key") banner(meRole === "dm" ? "Les héros ont pris une clé<small>Une porte de levier va s'ouvrir</small>"
    : `<img class="bicon" src="/art/obj/key.png" alt="">Une clé ! (${m.n} en poche)<small>Elle ouvre la porte d'un levier : suivez la boussole jusqu'à une porte, avancez contre elle</small>`, 3200);
  if (m.t === "unlock") banner(meRole === "dm" ? "Une porte de levier est ouverte<small>Les héros vont actionner le levier : défends sa salle</small>"
    : "La porte s'ouvre !<small>Le levier est au centre de la salle, gardé : abattez ses gardes et actionnez-le</small>", 2600);
  if (m.t === "shortcut") banner(meRole === "dm" ? "Un raccourci s'ouvre…<small>Le levier a fait tomber un mur : les héros reviennent plus vite</small>" : "Un raccourci s'ouvre !<small>Le levier a fait tomber un mur : la route est plus courte</small>", 2400);
  // objet ramassé : dire clairement ce qu'on a pris et ce qu'on a laissé (retour de test du 08/12)
  if (m.t === "drop" && m.r >= LEG && body.dataset.role === "hero" && !scene.fps.active) toast("✦ Un objet légendaire est apparu : il brille sur la carte (Tab) !");
  if (m.t === "equip" && m.id === room?.sessionId) toast(`Équipé : ${m.n} (${(SLOT_NAMES as Record<string, string>)[m.s] ?? "objet"})${m.o ? ` · ${m.o} reste au sol` : ""}`);
  if (m.t === "hollow" && m.id === room?.sessionId) toast("Ce mur sonne creux… reste collé contre lui.");
  if (m.t === "secret") toast(meRole === "dm" ? "Les héros ont trouvé une niche secrète." : "Niche secrète ! Un coffre doré vous attend.");
  // ── Puits de mana et niveaux d'unités (08/12) ──
  if (m.t === "wellon" && !m.prep) {
    if (meRole === "dm") toast("Puits exploité : tes gobelins porteurs sortent du cœur.");
    else banner("Le Maître exploite un puits de mana<small>Ses gobelins porteurs vont et viennent jusqu'au cœur : abattez-les pour couper sa mana</small>", 2600);
  }
  if (m.t === "unitup") {
    const nm = (UNIT_NAMES as Record<string, string>)[m.k] ?? "monstres";
    if (meRole === "dm") toast(`Tes ${nm} passent au niveau ${m.lv} : plus de PV, plus de dégâts.`);
    else banner(`Le Maître renforce ses ${nm}<small>Niveau ${m.lv} : plus robustes, plus dangereux (et plus d'expérience à prendre)</small>`, 2400);
  }
  if (m.t === "sluice" && meRole === "hero") toast("Les écluses s'ouvrent : le couloir est inondé, on y avance lentement.");
  if (m.t === "trial") banner(meRole === "dm" ? "L'Épreuve est éveillée<small>Ta meute d'élite défend l'autel</small>" : `L'Épreuve commence !<small>Abattez les ${m.n} monstres d'élite en ${TRIAL.time} s : deux objets rares, un seul à garder</small>`, 2600);
  if (m.t === "trialwin") banner(meRole === "dm" ? "L'Épreuve est remportée…" : "Épreuve remportée !<small>Un objet rare vous attend sur l'autel</small>", 2400);
  if (m.t === "trialfail" && meRole === "hero") banner("Épreuve manquée<small>Le temps est écoulé</small>", 2000);
  // ── Étape 2 de la vision : siège, marées, territoire, herses, Némésis ──
  if (m.t === "siege") {
    if (meRole === "dm") banner(`Siège du cœur, palier ${m.n} !<small>Choisis ta défense en haut de l'écran</small>`, 2200, "ic-heart");
    else banner(`Le cœur vacille !<small>Le Maître prépare sa défense…</small>`, 2000, "ic-heart");
  }
  if (m.t === "siegepick") {
    const I = SIEGE.info[m.k as SiegeKind];
    if (I) banner(`${I.name}<small>${I.desc}</small>`, 2600, "ic-boss");
  }
  if (m.t === "rumble" && meRole === "hero") toast("Un grondement… une marée de monstres arrive.");
  if (m.t === "annex" && meRole === "hero") toast("Le Maître a annexé une salle : purifiez son autel (salle vide de monstres) pour un coffre.");
  if (m.t === "purify") banner(meRole === "dm" ? "Une salle est purifiée…<small>Tu perds son effet</small>" : "Salle purifiée !<small>Le Maître perd son emprise ; un coffre apparaît</small>", 2200);
  if (m.t === "nemesis") {
    const victim = room?.state.players.get(m.id)?.name ?? "un héros";
    if (m.id === room?.sessionId) banner(`${m.n} t'a terrassé !<small>Il devient ta Némésis : plus fort, il te traque. Abats-le pour un gros butin.</small>`, 3000, "ic-boss");
    else if (meRole === "dm") toast(`${m.n} devient la Némésis de ${victim}.`);
    else toast(`${m.n} devient la Némésis de ${victim} !`);
  }
  if (m.t === "nemdown") banner(meRole === "dm" ? `${m.n} est tombé…<small>Ta Némésis n'est plus</small>` : `${m.n} est vaincu !<small>Vengeance : triple expérience et butin</small>`, 2400, "ic-boss");
  if (m.t === "savings" && meRole === "dm" && m.v > 0) toast(`Or non dépensé : +${m.v} mana pour commencer.`);
  if (m.t === "lvl" && m.id === room?.sessionId) banner(`Niveau ${m.l} !<small>Un point de compétence : Tab pour le dépenser, au camp (entrée ou levier actionné)</small>`, 1600);
  // Sabotage des leviers et chaînes (08/12)
  if (m.t === "sabwarn") {
    if (meRole === "hero") { banner(`Le Maître sabote un levier !<small>Revenez-y dans les ${SPELLS.sabotage.time} s pour l'en empêcher</small>`, 2400, "ic-boss"); play("roar", undefined, 0.3); }
    else if (meRole === "dm") toast(`Sabotage en cours : ${SPELLS.sabotage.time} s si aucun héros ne revient.`);
  }
  if (m.t === "sabotage") banner(meRole === "dm" ? `Levier saboté !<small>Les héros devront le relancer (${m.n}/${m.of})</small>` : `Un levier est saboté !<small>Relancez-le (${m.n}/${m.of}) ; enchaînez vos leviers pour les protéger</small>`, 2600);
  if (m.t === "sabstop") toast(meRole === "dm" ? "Un héros a déjoué ton sabotage." : "Sabotage déjoué !");
  if (m.t === "chain" && meRole === "dm") toast("Les héros ont enchaîné un levier : tu ne peux plus le saboter.");
  if (m.t === "dmlvl" && meRole === "dm" && m.g) toast(`Niveau ${m.l} : +${m.g} or au marchand (N).`);
  // Objets rares, salles, ordres
  const mine = m.id === room?.sessionId;
  if (m.t === "item" && mine && m.n && ITEMS[m.k as ItemKind]?.rarity !== "common") {
    const d = ITEMS[m.k as ItemKind];
    banner(`<span class="rar ${d.rarity}">${d.rarity === "epic" ? "Relique légendaire" : "Arme rare"}</span>${d.name}<small>${d.desc}</small>`, 2600, `items/${m.k}`);
  }
  if (m.t === "phoenix" && mine) banner("Renaissance !<small>La Plume de phénix t'a relevé… elle est consumée</small>", 2400, "items/phoenix");
  if (m.t === "wave" && m.r) {
    if (meRole === "dm") toast(`Ta horde de ${m.n} squelettes charge les héros !`);
    else { banner(`Le Maître lâche une horde !<small>${m.n} squelettes surgissent près de vous</small>`, 2400); play("roar", undefined, 0.4); }
  } else if (m.t === "wave") {
    if (meRole === "dm") toast(`Ta meute de ${m.n} pillards court vers la sortie !`);
    else { banner(`Des pillards foncent vers la sortie !<small>Défendez la porte du donjon : ${m.n} pillards en route (voir la carte)</small>`, 3000); play("roar", undefined, 0.4); }
  }
  if (m.t === "escape") {
    const left = m.of - m.n;
    if (meRole === "dm") toast(`Un pillard s'est échappé ! Invasion ${m.n}/${m.of}`);
    else toast(left > 0 ? `Un pillard s'est échappé ! Encore ${left} et le monde extérieur est envahi.` : "Le monde extérieur est envahi !", true);
  }
  if (m.t === "lever") {
    if (m.n < m.of && meRole !== "dm") banner(`Levier actionné : ${m.n}/${m.of}<small>Trouvez les autres pour ouvrir la chambre du cœur</small>`, 2200);
  }
  if (m.t === "gates") {
    if (meRole === "dm") banner("Assaut final !<small>Tes repaires lâchent toute leur horde sur les héros · V : une horde qui les charge · repaires posables plus près</small>", 3600);
    else banner("La chambre du cœur est ouverte !<small>Les trois leviers sont actionnés : à l'assaut du cœur</small>", 2800);
  }
  if (m.t === "dmlvl") {
    if (meRole === "dm") banner(`Maître niveau ${m.l} !<small>Choisis un talent dans le panneau de droite</small>`, 2000, "talents/throne");
    else toast(`Le Maître du Donjon gagne en puissance (niveau ${m.l}).`);
  }
  if (m.t === "lairtier") {
    const r = LAIR_ROMAN[m.r];
    if (meRole === "dm") banner(`Repaires au rang ${r} !<small>${LAIR_PERKS[m.r] ?? ""}</small>`, 2600, "talents/horde");
    else banner(`Les repaires du Maître grondent…<small>Rang ${r} : ils crachent leurs monstres ${m.r >= 3 ? "en marée" : "plus vite"}. Détruisez-les !</small>`, 2600);
  }
  if (m.t === "lairdown" && meRole !== "dm") toast("Repaire détruit !");
  if (m.t === "talent" && meRole !== "dm") toast(`Le Maître a acquis : ${m.n}.`);
  if (m.t === "talent" && m.k === "hourglass") toast(`Le Sablier noir dévore ${m.s ?? 15} secondes !`);
  if (m.t === "handdrop" && meRole !== "dm") banner("La Main du Maître descend !<small>Elle gifle, saisit et emporte les héros. Frappez-la, ou d'un coup de pied (clic droit), faites-lui lâcher prise.</small>", 2600, "talents/possess");
  if (m.t === "possess" && meRole !== "dm" && (m.k === "hand" || m.night)) return;
  // Nuit noire (11/12) : annonce, chute de la nuit, aube
  if (m.t === "nightwarn") banner(meRole === "dm" ? "La nuit tombe…<small>Dans un instant, tu verras par les yeux de l'Ombre</small>"
    : "Les torches vacillent…<small>La Nuit noire tombe : regroupez-vous !</small>", 1800, "ic-boss");
  if (m.t === "night" && m.on && meRole !== "dm") banner("Nuit noire !<small>L'Ombre vous traque. Seul, ses griffes déchirent : restez groupés, écoutez son souffle, guettez ses yeux. Un coup de pied (clic droit) l'étourdit.</small>", 4200, "ic-boss");
  if (m.t === "night" && !m.on) toast(m.dawn ? "L'aube revient : les torches se rallument." : "L'Ombre est repoussée : la lumière revient !");
  if (m.t === "possess" && meRole !== "dm") {
    const boss = isBoss(m.k), name = (MONSTERS[m.k as keyof typeof MONSTERS]?.name ?? "monstre").toLowerCase();
    if (m.on && boss) banner("Le Maître incarne son boss !<small>Ses coups sont désormais guidés par une volonté humaine…</small>", 2600, "talents/possess");
    else if (m.on) toast(`Le Maître prend le contrôle d'un ${name} !`);
    else toast(boss ? "Le Maître relâche son boss." : `Le Maître relâche son ${name}.`);
  }
  if (m.t === "elite" && meRole === "dm") toast("Un monstre d'élite surgit !");
  if (meRole === "dm") {
    if (m.t === "item" && m.n && ITEMS[m.k as ItemKind]?.rarity !== "common") toast(`Un héros a trouvé : ${m.n}.`);
    if (m.t === "boss") toast("Ton boss est réveillé : incarne-le avec E !");
  }
}

// ── Choix d'amélioration au passage de niveau ───────────────
let perkKey = "";
let perksHtml = "";
let perkChoices: string[] = [];
function pickPerk(i: number) {
  const id = perkChoices[i];
  if (id && room) { room.send("pick", { id }); play("click"); }
}
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement)?.tagName === "INPUT" || body.dataset.role !== "hero") return;
  const i = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].indexOf(e.key);
  if (i >= 0 && perkChoices.length) pickPerk(i);
});
/** Camp (à la LoL) : salle d'entrée, abords d'un levier actionné, réapparition en cours, préparation. */
function inCamp(s: any, me: any) {
  if (s.phase === "prep" || !me.alive) return true;
  const er = s.entranceRoom, tx = Math.floor(me.x / 32), ty = Math.floor(me.y / 32);
  if (er?.length === 4 && tx >= er[0] - 1 && ty >= er[1] - 1 && tx < er[0] + er[2] + 1 && ty < er[1] + er[3] + 1) return true;
  let ok = false;
  s.features?.forEach((f: any) => { if (f.kind === "lever" && f.v >= 2 && Math.hypot(me.x - f.x, me.y - f.y) < CAMP.leverRadius) ok = true; });
  return ok;
}
/**
 * Fiche du héros (Tab, 08/12) : la grande carte à gauche, le build à droite — points de compétence à dépenser,
 * effets actifs, équipement et améliorations acquises. Elle libère la souris (en vue FPS, la souris tourne la vue).
 */
const sheet = document.createElement("div");
sheet.id = "hero-sheet";
// 09/12 : fiche refaite en inventaire — personnage au centre, emplacements Tête / Torse / Mains / Arme autour,
// statistiques, points de compétence et améliorations, équipe et effets ; la carte reste à gauche.
sheet.innerHTML = `
  <section class="hs-inv">
    <div class="hs-id"></div>
    <div class="doll">
      <div class="doll-fig"></div>
      ${GEAR_SLOTS.map((sl) => `<div class="dslot ${sl}" data-slot="${sl}"><i class="frame"><img alt=""></i><b>${SLOT_NAMES[sl]}</b><span></span></div>`).join("")}
    </div>
    <div class="hs-stats"></div>
  </section>
  <section class="hs-skills"><h3>Améliorations <small></small></h3><p class="hs-where"></p><div class="hs-cards"></div></section>
  <section class="hs-team"><h4>Équipe</h4><ul></ul></section>
  <section class="hs-recap"></section>`;
$("hud").append(sheet);
function renderPerks(me: any) {
  const s = room?.state;
  const open = !!me && body.classList.contains("mm-big") && (body.dataset.phase === "run" || body.dataset.phase === "prep");
  sheet.classList.toggle("show", open);
  const live = !!me && me.picks > 0 && (body.dataset.phase === "run" || body.dataset.phase === "prep");
  const camp = live && !!s && inCamp(s, me);
  // rappel discret hors de la fiche
  const hint = live && !open ? `${me.picks} point${me.picks > 1 ? "s" : ""} de compétence · Tab${camp ? "" : " (au camp : entrée, levier actionné, ou en réapparition)"}` : "";
  if ($("hh-perks").textContent !== hint) $("hh-perks").textContent = hint;
  $("hh-perks").classList.toggle("camp", camp);
  if (!me) { perkChoices = []; return; }
  const all = Object.keys(PERKS).filter((id) => !PERKS[id].cls || PERKS[id].cls === me.cls)
    .sort((a, b) => (PERKS[b].cls ? 1 : 0) - (PERKS[a].cls ? 1 : 0));   // classe propre en premier
  perkChoices = camp ? all.filter((id) => perkCount(me.perks, id) < PERKS[id].max) : [];
  if (open) { renderSheetRecap(me); renderDoll(me); renderSheetTeam(s); }
  const key = all.map((id) => perkCount(me.perks, id)).join() + "|" + (me.picks ?? 0) + "|" + camp + "|" + open;
  if (key === perkKey) return;
  perkKey = key;
  sheet.querySelector(".hs-skills small")!.innerHTML = me.picks ? `<span class="pts">${me.picks}</span> point${me.picks > 1 ? "s" : ""} de compétence à dépenser` : "0 point de compétence en attente";
  sheet.querySelector(".hs-where")!.textContent = !me.picks ? "Chaque niveau et chaque levier en donnent un."
    : camp ? "Tu es au camp : clique (ou touches 1 à 9). Les points non dépensés restent."
    : "Retourne au camp pour les dépenser : salle d'entrée, abords d'un levier actionné, ou pendant ta réapparition.";
  const box = sheet.querySelector(".hs-cards")!;
  box.replaceChildren();
  all.forEach((id) => {
    const d = PERKS[id], n = perkCount(me.perks, id), i = perkChoices.indexOf(id);
    const el = document.createElement("button");
    el.className = "perk" + (d.cls ? " own" : "") + (i < 0 ? " off" : "") + (n >= d.max ? " max" : "");
    el.disabled = i < 0;
    el.innerHTML = `<img class="ab-ico" src="/ui/powers/p_${id}.png" alt=""><b>${i >= 0 ? `<kbd>${i + 1}</kbd>` : ""}${d.name} <em>${n}/${d.max}</em></b><span>${d.desc}</span>`;
    el.onclick = () => pickPerk(i);
    box.append(el);
  });
}

const unitIcons = new Map<string, string>();
/** Icône d'une espèce (celle du repaire), mise en cache en data URL pour les cartes du marchand. */
function unitIcon(k: string) {
  let u = unitIcons.get(k);
  if (!u) { u = paletteIcon(`lair_${k}`).toDataURL(); unitIcons.set(k, u); }
  return u;
}
// ── Marchand des ombres (Maître, en partie) : l'or des niveaux et des héros abattus ──
let talKey = "";
let shopOpen = false;
function toggleShop(on = !shopOpen) { shopOpen = on; talKey = ""; play("click"); }
$("btn-shop").onclick = () => { toggleShop(); $("btn-shop").blur(); };
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement)?.tagName === "INPUT" || body.dataset.role !== "dm" || body.dataset.phase !== "run") return;
  if (e.key === "n" || e.key === "N") toggleShop();
});
function renderTalents(s: any, me: any) {
  const run = me?.role === "dm" && s.phase === "run";
  if (!run) shopOpen = false;
  const gold = Math.floor(s.gold ?? 0);
  $("btn-shop").hidden = !run;
  const gt = `${gold} or`;
  if ($("shop-gold").textContent !== gt) $("shop-gold").textContent = gt;
  $("btn-shop").classList.toggle("ready", run && gold >= Math.min(MERCHANT.talent, MERCHANT.rank[2], MERCHANT.slot));
  const build = buildOf(s);
  const mana = Math.floor(s.mana ?? 0);
  const units = UNIT_KINDS.map((k) => s.rg?.units?.get(k) ?? 1);
  const unitOk = UNIT_KINDS.map((_, i) => units[i] < UNIT_LV.max && mana >= UNIT_LV.cost[units[i] + 1] ? 1 : 0);
  const key = `${shopOpen}|${gold}|${build.join()}|${[...(s.rg?.ranks?.entries?.() ?? [])].join()}|${[...s.dmTalents.entries()].join()}|${units.join()}|${unitOk.join()}`;
  if (key === talKey) return;
  talKey = key;
  const pp = $("perk-pick");
  pp.classList.add("dm");
  pp.classList.remove("camp");
  pp.classList.toggle("show", run && shopOpen);
  pp.querySelector("h3")!.firstChild!.textContent = "Marchand des ombres ";
  $("perk-left").textContent = `(${gold} or)`;
  $("perk-help").textContent = `Or : +${MERCHANT.goldPerLevel} par niveau, +${MERCHANT.goldPerKo} par héros abattu · Mana : tes puits · N pour fermer`;
  const box = $("perk-cards");
  box.replaceChildren();
  const card = (img: string, name: string, desc: string, price: number, extra: string, onBuy: () => void, inMana = false) => {
    const el = document.createElement("button");
    el.className = "perk tal" + ((inMana ? mana : gold) < price ? " poor" : "") + (inMana ? " mana" : "");
    el.innerHTML = `<img src="${img}" alt=""><div><b>${name} <em>${price} ${inMana ? "mana" : "or"}</em></b><span>${desc}</span>${extra ? `<em>${extra}</em>` : ""}</div>`;
    el.onclick = () => { onBuy(); play("click"); };
    box.append(el);
  };
  // niveaux des unités (08/12) : payés en mana, la ressource des puits ; toute l'espèce en profite, monstres en jeu compris
  UNIT_KINDS.forEach((k, i) => {
    const lv = units[i];
    if (lv >= UNIT_LV.max) return;
    const nm = UNIT_NAMES[k];
    card(unitIcon(k), `${nm[0].toUpperCase()}${nm.slice(1)} → niveau ${lv + 1}`,
      `+${Math.round(UNIT_LV.hp * 100)} % de PV et +${Math.round(UNIT_LV.dmg * 100)} % de dégâts par niveau, pour tous tes ${nm} (ceux déjà en jeu aussi).`,
      UNIT_LV.cost[lv + 1], `niveau ${lv}/${UNIT_LV.max}`, () => room?.send("shop", { k: "unit", id: k }), true);
  });
  // pouvoirs du grimoire : rang suivant
  for (const k of build) {
    const r = s.rg?.ranks?.get(k) ?? 1;
    if (r >= GRIMOIRE.maxRank) continue;
    card(`/ui/powers/${k}.png`, `${SPELLS[k as PowerKind].name} → rang ${["", "I", "II", "III"][r + 1]}`, `Recharge −${Math.round(GRIMOIRE.rankCd * 100)} %, coût −${Math.round(GRIMOIRE.rankCost * 100)} %`, MERCHANT.rank[r + 1], "",
      () => room?.send("shop", { k: "rank", id: k }));
  }
  // 4e emplacement
  if (build.length < GRIMOIRE.maxSlots) for (const k of powerPool(s.doctrine)) {
    if (build.includes(k)) continue;
    card(`/ui/powers/${k}.png`, `${GRIMOIRE.maxSlots}e pouvoir : ${SPELLS[k].name} (${POWER_KEYS[k].toUpperCase()})`, SPELLS[k].desc, MERCHANT.slot, "",
      () => room?.send("shop", { k: "slot", id: k }));
  }
  for (const id of Object.keys(TALENTS)) {
    const d = TALENTS[id], n = s.dmTalents.get(id) ?? 0;
    if (n >= d.max) continue;
    card(`/ui/talents/${id}.png`, d.name, d.desc, MERCHANT.talent, `rang ${n + 1}/${d.max}`, () => room?.send("shop", { k: "talent", id }));
  }
}
// ── C9 · Siège du cœur : le Maître choisit une défense à chaque palier ──
const siegeEl = $("siege-pick");
let siegeKey = "";
function renderSiege(s: any, me: any) {
  const list: string[] = s.phase === "run" && s.rg?.siege ? [...s.rg?.siege] : [];
  const on = list.length > 0;
  siegeEl.classList.toggle("on", on);
  if (!on) { siegeKey = ""; return; }
  const dm = me?.role === "dm";
  const key = list.join(",") + s.rg?.siegeStep + dm;
  if (key !== siegeKey) {
    siegeKey = key;
    siegeEl.classList.toggle("wait", !dm);
    siegeEl.querySelector("h4")!.textContent = dm ? `Siège du cœur, palier ${s.rg?.siegeStep} : choisis ta défense` : `Siège, palier ${s.rg?.siegeStep} : le Maître prépare sa défense…`;
    const opts = siegeEl.querySelector(".opts")!;
    opts.replaceChildren(...list.map((k) => {
      const b = document.createElement("button");
      const I = SIEGE.info[k as SiegeKind];
      b.innerHTML = `<b>${I.name}</b>${dm ? I.desc : ""}`;
      b.onclick = () => { room?.send("siege", { k }); play("click"); };
      return b;
    }));
  }
  const t = `${Math.max(0, Math.ceil(s.rg?.siegeT))} s` + (dm ? " — sinon la première défense est prise" : "");
  const sm = siegeEl.querySelector("small")!;
  if (sm.textContent !== t) sm.textContent = t;
}
// ── C7 · Marées : compte à rebours (automatiques) ──
const tideEl = $("tide");
function renderTide(s: any) {
  const on = s.phase === "run";
  tideEl.classList.toggle("on", on);
  if (!on) return;
  const txt = `Marée ${Math.max(0, Math.ceil(s.rg?.tideT))} s`;
  const sp = tideEl.querySelector("span")!;
  if (sp.textContent !== txt) sp.textContent = txt;
}

let dmTalKey = "";
function renderDmProg(s: any) {
  $("dm-lvl").textContent = `Niv. ${s.dmLevel}`;
  const max = s.dmLevel >= DM_PROG.maxLevel;
  $("dm-xp").style.width = `${max ? 100 : (100 * s.dmXp) / s.dmXpNext}%`;
  $("dm-prog").classList.toggle("ready", false);
  const ids: [string, number][] = [];
  s.dmTalents.forEach((n: number, id: string) => ids.push([id, n]));
  const key = ids.map(([i, n]) => i + n).join(",");
  if (key === dmTalKey) return;
  dmTalKey = key;
  $("dm-tal").innerHTML = ids.map(([id, n]) => `<span title="${TALENTS[id]?.name} — ${TALENTS[id]?.desc}"><img src="/ui/talents/${id}.png" alt="">${n > 1 ? `<b>${n}</b>` : ""}</span>`).join("");
}

interface TeamRow { li: HTMLLIElement; txt: HTMLElement; fill: HTMLElement | null }
const teamRows = new Map<string, TeamRow>();
function teamRow(id: string, seen: Set<string>, cls: string, text: string, color = "", hp = -1) {
  seen.add(id);
  let r = teamRows.get(id);
  if (!r) {
    const li = document.createElement("li");
    const txt = document.createElement("span");
    let fill: HTMLElement | null = null;
    if (id === "__dm") {
      const img = document.createElement("img"); img.src = "/ui/talents/throne.png"; img.alt = "";
      li.append(img, txt);
      $("team").prepend(li);
    } else {
      const dot = document.createElement("span"); dot.className = "dot"; dot.style.background = color;
      const bar = document.createElement("div"); bar.className = "bar hp";
      fill = document.createElement("div");
      bar.append(fill);
      li.append(dot, " ", txt, bar);
      $("team").append(li);
    }
    r = { li, txt, fill };
    teamRows.set(id, r);
  }
  if (r.li.className !== cls) r.li.className = cls;
  if (r.txt.textContent !== text) r.txt.textContent = text;
  if (r.fill && hp >= 0) setBar(r.fill, hp, true);
}

// Objectif du moment, sous la barre du cœur : leviers, puis le cœur (ou son boss)
function renderObjective(s: any, boss: boolean, role?: string) {
  let n = 0, of = 0;
  s.features?.forEach((f: any) => { if (f.kind === "lever") { of++; if (f.v >= 2) n++; } });
  const hero = role !== "dm";
  // leviers : une pastille par levier, allumée quand il est actionné
  const txt = s.phase !== "run" ? ""
    : of && n < of ? `<span>Leviers</span>${Array.from({ length: of }, (_, i) => `<i class="pip${i < n ? " on" : ""}"></i>`).join("")}${(s.rg?.keys ?? 0) > 0 ? `<b class="keyc">Clé ×${s.rg.keys}</b>` : ""}`
    : boss ? (hero ? "Abattez le boss" : "Ton boss défend le cœur")
    : hero ? "Détruisez le cœur" : "Chambre du cœur ouverte";
  const el = $("objective");
  if (el.innerHTML !== txt) { el.innerHTML = txt; if (txt) replay(el, "pop"); }
}

// Jauge d'invasion (pillards évadés) et recharge des meutes, visibles des deux camps
function renderInvasion(s: any, role?: string) {
  const el = $("invasion");
  const on = s.invasionMax > 0;
  el.classList.toggle("on", on);
  if (!on) return;
  setBar($("inv-fill"), (100 * s.invasion) / s.invasionMax);
  let scouts = 0;
  s.monsters?.forEach((m: any) => { if (m.kind === "scout") scouts++; });
  const shut = !!s.assault;
  const txt = `Pillards évadés ${s.invasion} / ${s.invasionMax}`;
  if ($("inv-txt").textContent !== txt) $("inv-txt").textContent = txt;
  const hero = role !== "dm";
  // une seule phrase, et seulement quand des pillards courent vers la sortie
  const next = s.phase !== "run" || !scouts ? ""
    : hero ? `${scouts} pillard${scouts > 1 ? "s" : ""} vers la sortie !` : `${scouts} pillard${scouts > 1 ? "s" : ""} en route`;
  if ($("inv-next").textContent !== next) $("inv-next").textContent = next;
  el.classList.toggle("alert", scouts > 0);
  el.classList.toggle("done", shut && !scouts);
}

let lastPhase = "";
function updateHud() {
  if (!room) return;
  const s = room.state;
  if (!s?.players) return;
  const me = s.players.get(room.sessionId);
  body.dataset.phase = s.phase;
  body.dataset.role = me?.role ?? "none";
  updateFace(me);

  if (s.phase === "lobby") {
    renderLobby(s); lastPhase = s.phase;
    for (const r of teamRows.values()) r.li.remove();
    teamRows.clear();
    return;
  }

  if (s.phase !== lastPhase) {
    if (s.phase === "prep") {
      const lieu = isBiome(s.biome) ? BIOMES[s.biome as Biome].name : "";
      if (inArena()) banner(`Prépare-toi…<small>${lieu}</small>`, 2600);
      else if (me?.role === "dm") banner(`Prépare ton donjon !<small>Pose pièges et gardiens, puis ouvre les portes</small>`, 3500);
      else {
        let who = "";
        s.players.forEach((p: any) => { if (p.role === "dm") who = `${p.name}, ${DM_RANKS[p.dmRank]?.title ?? "Maître"}`; });
        banner(`Le Maître prépare ses pièges…<small>${who || lieu}</small>`, 0);
      }
      lastEnd = null; renderRenown();
      lastStats = null; renderBoard();
    }
    if (s.phase === "end") { if (inArena()) renderArenaEnd(); else showEnd(s); }
    lastPhase = s.phase;
  }

  // Minuteur + cœur
  const timer = $("timer");
  timer.textContent = s.phase === "prep" ? `Préparation ${fmt(s.timer)}` : fmt(s.timer);
  timer.classList.toggle("danger", s.phase === "run" && s.timer < 30);
  timer.classList.toggle("prep", s.phase === "prep");
  setBar($("heart-fill"), (100 * s.heart.hp) / s.heart.maxHp, true);
  // dernières secondes : le minuteur bat, un grand décompte s'affiche
  const last = s.phase === "run" && s.timer <= 10 && s.timer > 0;
  timer.classList.toggle("final", last);
  const cd = $("countdown");
  const n = last ? String(Math.ceil(s.timer)) : "";
  if (cd.textContent !== n) { cd.textContent = n; if (n) replay(cd, "tick"); else cd.classList.remove("tick"); }
  // Boss : barre dédiée + cœur protégé tant qu'il est debout
  let boss: any = null;
  s.monsters?.forEach((m: any) => { if (isBoss(m.kind) && !(m.kind === "shade" && m.life > 0)) boss = m; });   // l'Ombre d'une Nuit noire ne protège pas le cœur
  const hb = document.querySelector(".bar.heart")!;
  hb.classList.toggle("shielded", !!boss);
  $("heart-txt").textContent = boss
    ? `Cœur protégé par ${boss.kind === "boss" ? "le Gardien" : boss.kind === "lich" ? "la Liche" : boss.kind === "shade" ? "l'Ombre" : "la Reine"} — ${Math.ceil(s.heart.hp)} / ${s.heart.maxHp}`
    : `Cœur du donjon — ${Math.ceil(s.heart.hp)} / ${s.heart.maxHp}`;
  renderObjective(s, !!boss, me?.role);
  renderInvasion(s, me?.role);
  // Interface épurée en FPS : la vie du cœur (et du gardien) n'apparaît qu'aux abords du cœur,
  // l'invasion seulement quand des pillards ont fui ou courent vers la sortie
  const nearHeart = me?.role === "dm" || (!!me && Math.hypot(me.x - s.heart.x, me.y - s.heart.y) < 12 * 32);
  body.classList.toggle("near-heart", nearHeart || (!!boss && Math.hypot((me?.x ?? 0) - boss.x, (me?.y ?? 0) - boss.y) < 12 * 32));
  body.classList.toggle("inv-live", s.invasion > 0 || $("invasion").classList.contains("alert"));
  renderSiege(s, me);
  const bb = $("boss-bar");
  bb.classList.toggle("show", !!boss);
  if (boss) {
    setBar($("boss-fill"), (100 * boss.hp) / boss.maxHp, true);
    bb.classList.toggle("rage", boss.hp < boss.maxHp * 0.5);
    bb.dataset.k = boss.kind;
    $("boss-txt").textContent = `${MONSTERS[boss.kind as BossKind].name}${boss.hp < boss.maxHp * 0.5 ? (boss.kind === "boss" ? " — ENRAGÉ" : " — ENRAGÉE") : ""} · ${Math.ceil(boss.hp)} / ${boss.maxHp}`;
  }

  // Équipe (lignes conservées d'un rafraîchissement à l'autre : les barres s'animent)
  const seen = new Set<string>();
  if (s.phase === "run" && me?.role !== "dm") {
    let dmName = "";
    s.players.forEach((p: any) => { if (p.role === "dm") dmName = p.name; });
    if (dmName) teamRow("__dm", seen, "dmline", `${dmName} · Maître niv.${s.dmLevel}${s.possessed ? " · incarné" : ""}`);
  }
  s.players.forEach((p: any, id: string) => {
    if (p.role !== "hero" && !(p.role === "ally" && p.alive)) return;
    if (p.role === "ally") { teamRow(id, seen, "ally", `${p.name} · allié`, "#7fe0a0", (100 * p.hp) / p.maxHp); return; }
    teamRow(id, seen, p.alive ? "" : "down",
      `${p.name} · ${classOf(p.cls).name} niv.${p.level}${p.alive ? "" : ` · K.O. ${Math.ceil(p.respawn)}s`}${p.connected ? "" : " · déconnecté"}`,
      "#" + HERO_COLORS[p.color % 4].toString(16).padStart(6, "0"), (100 * p.hp) / p.maxHp);
  });
  for (const [id, r] of teamRows) if (!seen.has(id)) { r.li.remove(); teamRows.delete(id); }

  if (me?.role === "dm") renderTalents(s, me);
  else { if (talKey) { talKey = ""; $("perk-pick").classList.remove("dm", "show"); perkKey = ""; } renderPerks(me?.role === "hero" ? me : null); }
  if (me?.role !== "hero") $("loot-card").hidden = true;
  if (me?.role === "hero") {
    $("hh-name").textContent = me.name;
    $("hh-level").innerHTML = `<small>niv.</small>${me.level}`;
    setOrb($("hh-hp"), (100 * me.hp) / me.maxHp, true);
    $("hh-hp-txt").textContent = `${Math.ceil(me.hp)}`;
    setOrb($("hh-xp"), (100 * me.xp) / me.xpNext);
    renderGear(me);
    renderLootCard(s, me);
    const sk = classOf(me.cls).skill;
    $("hh-skill-name").textContent = sk.name;
    const skIco = `/ui/${SKILL_ICON[me.cls as HeroClass] ?? "talents/flux"}.png`;
    if (!$<HTMLImageElement>("hh-skill-ico").src.endsWith(skIco)) $<HTMLImageElement>("hh-skill-ico").src = skIco;
    const atIco = `/ui/${ATTACK_ICON[me.cls as HeroClass] ?? "items/blade"}.png`;
    if (!$<HTMLImageElement>("hh-atk-ico").src.endsWith(atIco)) $<HTMLImageElement>("hh-atk-ico").src = atIco;
    const skRdy = 1 - me.skillCd / (skillCdFor(me.cls, me.perks) * (me.relics.includes("hourglass") ? RELIC.hourglass : 1) * (1 - (me.gCdr ?? 0) / 100));
    $("act-skill").style.setProperty("--rdy", String(Math.max(0, Math.min(1, skRdy))));
    $("act-skill").classList.toggle("cd", me.skillCd > 0);
    const dRdy = 1 - scene.pred.dashCd / HERO.dashCd;
    $("act-dash").style.setProperty("--rdy", String(Math.max(0, Math.min(1, dRdy))));
    $("act-dash").classList.toggle("cd", scene.pred.dashCd > 0);
    $("act-kick").style.setProperty("--rdy", String(Math.max(0, Math.min(1, 1 - scene.localKickCd / (KICK.cd * (me.relics.includes("colossus") ? RELIC.colossusCd : 1))))));
    $("act-kick").classList.toggle("cd", scene.localKickCd > 0);
    // améliorations : dans l'infobulle de l'orbe d'expérience plutôt qu'à l'écran
    const chips: string[] = [];
    me.perks.forEach((n: number, id: string) => { if (PERKS[id]) chips.push(`${PERKS[id].name}${n > 1 ? ` ×${n}` : ""}`); });
    body.classList.toggle("low-hp", me.alive && me.hp < me.maxHp * 0.3);
    body.classList.toggle("cursed", me.alive && me.cursed > 0);
    const html = chips.join(", ");
    if (html !== perksHtml) {
      perksHtml = html;
      (document.querySelector(".orb.xp") as HTMLElement).title = `Niveau ${me.level}` + (html ? ` — améliorations : ${html}` : "");
    }
    renderRecap(me);
  }

  if (me?.role === "dm") {
    const prep = s.phase === "prep";
    renderBossPick(s, me);
    const res = prep ? s.gold : s.mana;
    const max = prep ? GAME.prepGold : s.manaMax;
    setOrb($("dm-fill"), (100 * res) / max);
    const rtxt = `<b>${Math.floor(res)}</b><small>${prep ? "or" : "mana"}</small>`;
    if ($("dm-txt").innerHTML !== rtxt) $("dm-txt").innerHTML = rtxt;
    const lt = lairTier(s.dmLevel);
    const lb = `Repaires ${lairCount(s)}/${LAIR.max[lt]} · rang ${LAIR_ROMAN[lt]}`;
    if (lairBadge.textContent !== lb) lairBadge.textContent = lb;
    for (const sl of slots) {
      // Barre allégée : en préparation, ni pouvoirs ni pillards (inutilisables) ; en jeu, plus de herse à poser
      const okPhase = prep ? sl.t.a !== "spell" && sl.t.a !== "wave" && sl.t.a !== "hand" && sl.t.a !== "night" : sl.t.a !== "herse";
      const okDoc = okPhase && toolAllowed(sl.t, s);
      if ((sl.el.style.display === "none") === okDoc) sl.el.style.display = okDoc ? "" : "none";
      if (!okDoc) continue;
      if (sl.t.a === "herse") {
        // Herses : posées en préparation (or), abaissées en jeu d'un clic dessus
        sl.cost.textContent = prep ? `${toolCost(sl.t, true, s.bossKind, s.dmTalents)}` : `${s.herses?.size ?? 0}/${HERSE.max}`;
        sl.el.classList.toggle("poor", prep ? res < toolCost(sl.t, true, s.bossKind, s.dmTalents) || (s.herses?.size ?? 0) >= HERSE.max : !(s.herses?.size));
        continue;
      }
      if (sl.t.a === "annex") {
        if (sl.name.textContent !== sl.t.label) sl.name.textContent = sl.t.label;
        const c = toolCost(sl.t, prep, s.bossKind, s.dmTalents, 4, s.doctrine);
        sl.cost.textContent = `${c}`;
        sl.el.classList.toggle("poor", res < c || (s.annexes?.size ?? 0) >= ANNEX.max);
        continue;
      }
      if (sl.t.a === "wave") {
        // Meute de pillards : en jeu seulement, avec recharge, tant que la chambre du cœur est fermée
        const c = toolCost(sl.t, false, s.bossKind, s.dmTalents, heroCount(s));
        // Assaut final (grilles levées) : la meute devient une horde qui charge les héros
        const rush = !prep && !!s.assault;
        if (sl.el.classList.contains("rush") !== rush) {
          sl.el.classList.toggle("rush", rush);
          sl.el.title = rush ? RUSH_TITLE : WAVE_TITLE;
        }
        sl.cost.textContent = prep ? "" : s.cdWave > 0 ? `${Math.ceil(s.cdWave)} s` : `${c}`;
        sl.el.classList.toggle("poor", prep || s.cdWave > 0 || s.mana < c);
        sl.el.style.setProperty("--cd", prep ? "1" : String(Math.min(1, s.cdWave / invasionCd(s.runTime))));
        continue;
      }
      if (sl.t.a === "night") {
        // Nuit noire : en jeu seulement, avec longue recharge
        const cd = s.rg?.cdNight ?? 0, on = (s.rg?.night ?? 0) > 0 || (s.rg?.nightW ?? 0) > 0;
        sl.cost.textContent = on ? "nuit" : cd > 0 ? `${Math.ceil(cd)} s` : `${NIGHT.cost}`;
        sl.el.classList.toggle("poor", on || cd > 0 || s.mana < NIGHT.cost);
        sl.el.style.setProperty("--cd", String(Math.min(1, cd / NIGHT.cd)));
        continue;
      }
      if (sl.t.a === "hand") {
        // Main du Maître : en jeu seulement, une à la fois, avec recharge
        const cd = s.rg?.cdHand ?? 0, out = !!handOf(s);
        sl.cost.textContent = out ? "en jeu" : cd > 0 ? `${Math.ceil(cd)} s` : `${GIANT_HAND.cost}`;
        sl.el.classList.toggle("poor", out || cd > 0 || s.mana < GIANT_HAND.cost);
        sl.el.style.setProperty("--cd", String(Math.min(1, cd / GIANT_HAND.cd)));
        continue;
      }
      if (sl.t.a === "spell") {
        // Sorts : uniquement pendant l'exploration, avec recharge
        const cd = spellCd(s, sl.t.k);
        const c = spellCost(s, sl.t.k);
        sl.cost.textContent = prep ? "" : cd > 0 ? `${Math.ceil(cd)} s` : `${c}`;
        sl.el.classList.toggle("poor", prep || cd > 0 || s.mana < c);
        sl.el.style.setProperty("--cd", prep ? "1" : String(Math.min(1, cd / SPELLS[sl.t.k as SpellKind].cd)));
        const rk = s.rg?.ranks?.get(sl.t.k) ?? 1, nm = rk > 1 ? `${sl.t.label} ${["", "I", "II", "III"][rk]}` : sl.t.label;
        if (sl.name.textContent !== nm) sl.name.textContent = nm;
        continue;
      }
      const c = toolCost(sl.t, prep, s.bossKind, s.dmTalents);
      if (sl.t.a === "champ") {
        // Champion : nombre en jeu / limite, recharge une fois les portes ouvertes
        const full = champCount(s) >= champMax(s.dmLevel), cd = prep ? 0 : s.cdChamp;
        sl.cost.textContent = cd > 0 ? `${Math.ceil(cd)} s` : `${c}`;
        sl.el.classList.toggle("poor", res < c || full || cd > 0);
        sl.el.style.setProperty("--cd", String(Math.min(1, cd / CHAMP.cd)));
        const cb = `${champCount(s)}/${champMax(s.dmLevel)}`;
        if (champBadge.textContent !== cb) champBadge.textContent = cb;
        continue;
      }
      sl.cost.textContent = `${c}`;
      sl.el.classList.toggle("poor", res < c || (sl.t.a === "lair" && lairCount(s) >= LAIR.max[lairTier(s.dmLevel)]));
      // niveau de l'espèce produite par ce repaire (08/12), affiché sur la case
      if (sl.t.a === "lair") {
        const lv = s.rg?.units?.get(sl.t.k) ?? 1, nt = lv >= 2 ? `${sl.t.label} · niv. ${lv}` : sl.t.label;
        if (sl.name.textContent !== nt) sl.name.textContent = nt;
      }
    }
    const b0 = bossOf(s), boss = b0 && s.possessed && s.monsters.get(s.possessId) === b0 ? b0 : null;   // attaques du boss : seulement incarné
    $("dm-orders").classList.toggle("show", !!boss);
    if (boss) {
      const os = BOSS_ORDERS[boss.kind as "boss"];
      for (const sl of orderSlots) {
        const O = os[Number(sl.t.k)], cd = orderCd(s, sl.t.k), oc = orderCost(s, boss.kind, Number(sl.t.k));
        sl.name.textContent = O.name;
        sl.el.title = O.desc;
        sl.cost.textContent = cd > 0 ? `${Math.ceil(cd)} s` : `${oc}`;
        sl.el.classList.toggle("poor", cd > 0 || s.mana < oc || boss.st !== 0);
        sl.el.style.setProperty("--cd", String(Math.min(1, cd / O.cd)));
      }
    }
    if (s.phase === "run") renderDmProg(s);
    renderTide(s);
    $("dm-hint").textContent = s.possessed && handOf(s) ? `Main · ${Math.ceil(handOf(s).life)} s · E la rappelle`
      : s.possessed ? "Monstre incarné · R T Y : attaques du boss · E pour relâcher"
      : s.dark > 0 ? `Ténèbres : ${Math.ceil(s.dark)} s` : "";
  }
  if (s.phase === "run" && $("banner").textContent?.startsWith("Le Maître du Donjon prépare")) $("banner").classList.remove("show");
  arenaHud(s, me, room.sessionId);
}

// Équipement du héros : arme rare (+ niveau de forge), reliques, grimoire
// ── Récapitulatif du héros (menu Échap) ─────────────────────
let recapKey = "";
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
function renderRecap(me: any) {
  const box = $("pause-recap");
  const show = me?.role === "hero" && $("pause").classList.contains("show");
  box.hidden = !show;
  if (!show) return;
  const html = recapHtml(me, true);
  if (html !== null) box.innerHTML = html;
}
/** Fiche (Tab) : effets actifs, statistiques, équipement, améliorations. */
let sheetKey = "";
function renderSheetRecap(me: any) {
  const fx: string[] = [];
  if (me.cursed > 0) fx.push(`<li class="bad"><i class="dot"></i><div><b>Proie marquée</b> <em>${Math.ceil(me.cursed)} s</em><span>+50 % de dégâts subis, plus de soins, les monstres te chassent</span></div></li>`);
  if (me.frozen > 0) fx.push(`<li class="bad"><i class="dot"></i><div><b>Gelé</b> <em>${me.frozen.toFixed(1)} s</em><span>Ni déplacement ni attaque</span></div></li>`);
  if (me.slow > 0) fx.push(`<li class="bad"><i class="dot"></i><div><b>Englué</b> <em>${me.slow.toFixed(1)} s</em><span>Déplacement ralenti</span></div></li>`);
  if (me.invuln > 0.3) fx.push(`<li><i class="dot"></i><div><b>Invulnérable</b> <em>${me.invuln.toFixed(1)} s</em><span>Aucun dégât subi</span></div></li>`);
  if (me.relics?.includes?.("aegis")) fx.push(`<li><i class="dot"></i><div><b>Égide</b> <em>${me.ward > 0 ? `${Math.ceil(me.ward)} s` : "prête"}</em><span>Bloque entièrement le prochain coup</span></div></li>`);
  const fxHtml = `<h4>Effets actifs</h4><ul>${fx.join("") || `<li class="none">Aucun pour l'instant.</li>`}</ul>`;
  const k = fxHtml + recapKeyOf(me);
  if (k === sheetKey) return;
  sheetKey = k;
  sheet.querySelector(".hs-recap")!.innerHTML = fxHtml + (recapHtml(me, false, true) ?? "");
}
/** Inventaire de la fiche : portrait animé au centre, 4 emplacements à la couleur de leur rareté. */
let dollKey = "", dollCls = "";
function renderDoll(me: any) {
  const C = classOf(me.cls);
  const dmg = Math.round(heroDamage(me.cls, me.level, me.dmgBonus + (me.weapon ? WEAPON.flatDmg : 0) + WEAPON.forgeDmg * me.wl) * me.dmgMult);
  const key = `${me.cls}|${me.level}|${[...(me.gear ?? [])].join("|")}|${me.wl}|${Math.ceil(me.hp)}|${me.maxHp}|${dmg}|${Math.round(me.speed)}|${me.gLeech}|${me.gCdr}|${me.gArmor}|${me.name}`;
  if (key === dollKey) return;
  dollKey = key;
  if (dollCls !== me.cls) {
    dollCls = me.cls;
    const fig = sheet.querySelector(".doll-fig")!;
    fig.replaceChildren(artPortrait(me.cls, 132, () => true));
  }
  sheet.querySelector(".hs-id")!.innerHTML = `<b>${esc(me.name)}</b><small>${esc(C.name)} · niveau ${me.level}</small>`;
  GEAR_SLOTS.forEach((sl, i) => {
    const el = sheet.querySelector<HTMLElement>(`.dslot.${sl}`)!;
    const g = decodeGear(me.gear?.[i]);
    el.className = `dslot ${sl} ${g ? "r" + g.r : "empty"}`;
    el.querySelector("img")!.src = `/ui/${g ? gearIcon(g) : slotIcon(sl, me?.cls)}.png`;
    el.querySelector("span")!.textContent = g ? gearName(g) + (sl === "weapon" && me.wl ? ` +${me.wl}` : "") : "vide";
    setTip(el, () => gearTip(sl, i));
  });
  const st = (v: string | number, l: string) => `<span><b>${v}</b>${l}</span>`;
  sheet.querySelector(".hs-stats")!.innerHTML = st(`${Math.ceil(me.hp)}/${me.maxHp}`, "PV") + st(dmg, "dégâts") + st(Math.round(me.speed), "vitesse")
    + st(`${me.gArmor ?? 0} %`, "armure") + st(`${me.gLeech ?? 0} %`, "vol de vie") + st(`−${me.gCdr ?? 0} %`, "recharge");
}
/** Équipe : nom, classe, niveau, vie (comme les points de la carte, même couleur). */
let teamKey = "";
function renderSheetTeam(s: any) {
  const rows: string[] = [];
  s.players.forEach((p: any, id: string) => {
    if (p.role !== "hero" && p.role !== "ally") return;
    const col = p.role === "ally" ? "#80f0a0" : "#" + HERO_COLORS[p.color % 4].toString(16).padStart(6, "0");
    const hp = Math.max(0, Math.min(100, (100 * p.hp) / p.maxHp));
    const what = p.role === "ally" ? "allié" : `${classOf(p.cls).name} niv. ${p.level}`;
    const st = !p.alive ? ` · K.O. ${Math.ceil(p.respawn)} s` : "";
    rows.push(`<li class="${p.alive ? "" : "down"}${id === room?.sessionId ? " me" : ""}"><i style="background:${col}"></i><b>${esc(p.name)}</b><small>${what}${st}</small><span class="bar"><span style="width:${hp}%"></span></span></li>`);
  });
  const html = rows.join("");
  if (html === teamKey) return;
  teamKey = html;
  sheet.querySelector(".hs-team ul")!.innerHTML = html;
}
function recapKeyOf(me: any) {
  const perks: [string, number][] = [];
  me.perks.forEach((n: number, id: string) => { if (PERKS[id]) perks.push([id, n]); });
  return `${me.cls}|${me.level}|${me.maxHp}|${Math.round(me.hp)}|${me.dmgBonus}|${me.dmgMult}|${me.speed}|${[...(me.gear ?? [])].join()}|${me.wl}|${[...me.relics]}|${perks}`;
}
/** Récapitulatif du héros (pause : avec cache ; fiche : toujours). */
function recapHtml(me: any, cached: boolean, sheetView = false): string | null {
  const perks: [string, number][] = [];
  me.perks.forEach((n: number, id: string) => { if (PERKS[id]) perks.push([id, n]); });
  const key = recapKeyOf(me);
  if (cached && key === recapKey) return null;
  if (cached) recapKey = key;
  const C = classOf(me.cls);
  const dmg = Math.round(heroDamage(me.cls, me.level, me.dmgBonus + (me.weapon ? WEAPON.flatDmg : 0) + WEAPON.forgeDmg * me.wl) * me.dmgMult);
  const row = (icon: string, name: string, desc: string, tag = "") =>
    `<li>${icon ? `<img src="/ui/${icon}.png" alt="">` : `<i class="dot"></i>`}<div><b>${esc(name)}</b>${tag ? ` <em>${esc(tag)}</em>` : ""}<span>${esc(desc)}</span></div></li>`;
  const gear: string[] = [];
  GEAR_SLOTS.forEach((sl, i) => {
    const g = decodeGear(me.gear?.[i]);
    if (g) gear.push(row(gearIcon(g), gearName(g) + (sl === "weapon" && me.wl ? ` +${me.wl}` : ""), gearLines(g).join(" · "), `${SLOT_NAMES[sl]} ${RARITY_NAMES[g.r].toLowerCase()}`));
  });
  const pk = perks.map(([id, n]) => { const d = PERKS[id]; return row("", d.name, d.desc, `${n}/${d.max}`); });
  if (sheetView) return `
    <h4>Compétence</h4>
    <ul>${row("", C.skill.name, `${C.skill.desc} · E · ${C.skill.cd} s de recharge`)}</ul>
    <h4>Améliorations acquises</h4>
    <ul>${pk.join("") || `<li class="none">Aucune : dépense tes points au camp.</li>`}</ul>`;
  return `
    <h3>${esc(me.name)} <small>${esc(C.name)} · niveau ${me.level}</small></h3>
    <div class="recap-stats"><span><b>${Math.ceil(me.hp)}</b>/${me.maxHp} PV</span><span><b>${dmg}</b> dégâts</span><span><b>${Math.round(me.speed)}</b> vitesse</span></div>
    <h4>Compétence</h4>
    <ul>${row("", C.skill.name, `${C.skill.desc} · E · ${C.skill.cd} s de recharge`)}</ul>
    <h4>Équipement</h4>
    <ul>${gear.join("") || `<li class="none">Rien pour l'instant : ouvre des coffres, F sur un objet pour l'équiper.</li>`}</ul>
    <h4>Améliorations</h4>
    <ul>${pk.join("") || `<li class="none">Aucune : monte de niveau pour en choisir.</li>`}</ul>`;
}

/**
 * Fiche d'un objet équipé au survol (Tab ou barre du bas, 11/12) : nom à la couleur de sa rareté, emplacement et
 * niveau, chaque statistique, l'effet légendaire, le bonus de forge de l'arme. Lue au moment du survol (équipement à jour).
 */
function gearTip(sl: GearSlot, i: number): Ability | null {
  const me = room?.state.players.get(room.sessionId);
  if (!me || me.role !== "hero") return null;
  const g = decodeGear(me.gear?.[i]);
  const empty = `<div class="it-head"><img src="/ui/${slotIcon(sl, me.cls)}.png" alt=""><div><b>${SLOT_NAMES[sl]}</b><small>Emplacement vide</small></div></div>
    <p class="it-foot">Ouvre des coffres, puis <kbd>F</kbd> sur un objet au sol pour l'équiper.</p>`;
  if (!g) return { icon: "", name: SLOT_NAMES[sl], desc: "", html: empty };
  const col = RARITY_CSS[g.r];
  const main = baseOf(g).main;
  const stats = g.a.map(([k, v]) => `<li class="${k === main ? "main" : ""}">${esc(AFFIXES[k].label(v))}</li>`);
  if (sl === "weapon" && me.wl) stats.push(`<li class="forge">Forge +${me.wl} : +${WEAPON.forgeDmg * me.wl} dégâts</li>`);
  if (sl === "weapon" && me.weapon) stats.push(`<li class="forge">Arme : +${WEAPON.flatDmg} dégâts de base</li>`);
  const leg = g.leg ? `<p class="it-leg">${esc(ITEMS[g.leg].desc)}${g.u ? " <em>(déjà utilisé)</em>" : ""}</p>` : "";
  const cls = gearClass(g);
  return {
    icon: "", name: gearName(g), desc: "", border: col,
    html: `<div class="it-head"><img src="/ui/${gearIcon(g)}.png" alt=""><div><b style="color:${col}">${esc(gearName(g))}${sl === "weapon" && me.wl ? ` +${me.wl}` : ""}</b>`
      + `<small>${RARITY_NAMES[g.r]} · ${SLOT_NAMES[sl]} · objet de niveau ${g.il}</small></div></div>`
      + `<ul class="it-stats">${stats.join("")}</ul>${leg}`
      + (cls ? `<p class="it-foot">Réservé : ${CLASS_LABEL[cls]}</p>` : ""),
  };
}

let gearKey = "";
function renderGear(me: any) {
  const gear: string[] = [...(me.gear ?? [])];
  const key = `${gear.join("|")}|${me.wl}|${me.ward > 0 ? 1 : 0}`;
  if (key === gearKey) return;
  gearKey = key;
  const box = $("hh-gear");
  box.replaceChildren();
  GEAR_SLOTS.forEach((sl, i) => {
    const g = decodeGear(gear[i]);
    const el = document.createElement("span");
    el.className = "gear r" + (g ? g.r : "x") + (g?.leg === "aegis" && me.ward > 0 ? " cd" : "");
    setTip(el, () => gearTip(sl, i));
    const img = document.createElement("img"); img.src = `/ui/${g ? gearIcon(g) : slotIcon(sl, me?.cls)}.png`; img.alt = "";
    el.append(img);
    if (sl === "weapon" && me.wl) { const b = document.createElement("b"); b.textContent = `+${me.wl}`; el.append(b); }
    box.append(el);
  });
}

// ── Carte flottante du butin : chiffre clé comparé, un appui court sur F pour équiper ──
// 09/12 : l'appui long ratait parfois (relâché trop tôt, carte pas encore à jour) → un appui court suffit.
// Un appui = un objet : l'ancien objet, reposé juste à côté, n'est pas repris par le même appui.
let lootKey = "", lootBest = "", lootSent = "", lootSentAt = 0;
addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement)?.tagName === "INPUT" || e.repeat) return;
  if (e.code !== "KeyF" && e.key !== "f" && e.key !== "F") return;
  if (body.dataset.role !== "hero" || !lootBest) return;
  const now = performance.now();
  if (lootBest === lootSent && now - lootSentAt < 800) return;   // déjà demandé, la réponse arrive
  lootSent = lootBest; lootSentAt = now;
  room?.send("equip", { id: lootBest });
  $("loot-card").classList.add("taken");
});
function renderLootCard(s: any, me: any) {
  const card = $("loot-card");
  let best: { id: string; g: Gear } | null = null, bd = 999;
  if (me?.role === "hero" && me.alive && s.phase === "run") s.pickups?.forEach((pk: any, id: string) => {
    if (pk.kind !== "item") return;
    const d = Math.hypot(pk.x - me.x, pk.y - me.y);
    // une arme d'une autre classe ne passe qu'après les objets équipables
    const g = d < 46 ? decodeGear(pk.data) : null;
    const dd = g && !canEquip(g, me.cls) ? d + 100 : d;
    if (g && dd < bd) { bd = dd; best = { id, g }; }
  });
  if (!best) { card.hidden = true; lootKey = ""; lootBest = ""; return; }
  const { id, g } = best as { id: string; g: Gear };
  const mine = canEquip(g, me.cls);
  lootBest = mine ? id : "";
  card.hidden = false;
  const cur = decodeGear(me.gear?.[slotIndex(g.s)]);
  const key = id + "|" + me.cls + "|" + (me.gear ? [...me.gear].join("|") : "");
  if (key === lootKey) return;
  lootKey = key;
  card.classList.remove("taken");
  const main = baseOf(g).main;
  const delta = affixOf(g, main) - affixOf(cur, main);
  const better = gearScore(g) >= gearScore(cur);
  const mainLabel: string = ({ dmg: "dégâts", hp: "PV", cdr: "% recharge", spd: "vitesse", leech: "% vol de vie", armor: "% d'armure" } as Record<string, string>)[main];
  card.style.setProperty("--rar", RARITY_CSS[g.r]);
  card.classList.toggle("leg", g.r >= LEG);
  card.innerHTML = `
    <div class="lc-head"><img src="/ui/${gearIcon(g)}.png" alt=""><div><b>${esc(gearName(g))}</b><small>${RARITY_NAMES[g.r]} · ${SLOT_NAMES[g.s]} · niv. ${g.il}</small></div></div>
    <div class="lc-key ${delta > 0 ? "up" : delta < 0 ? "down" : ""}">${delta > 0 ? "▲ +" : delta < 0 ? "▼ " : "= "}${delta} ${mainLabel}</div>
    <ul>${gearLines(g).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    ${mine ? "" : `<div class="lc-key down">Réservée : ${CLASS_LABEL[gearClass(g)!]}</div>`}
    <div class="lc-foot">${!mine ? "Laisse-la à ton allié" : cur ? `Remplace : ${esc(gearName(cur))}${better ? "" : " <em>(meilleur)</em>"}` : "Emplacement vide"}${mine ? " · <kbd>F</kbd> équiper" : ""}</div>`;
}

function showEnd(s: any) {
  const me = s.players.get(room!.sessionId);
  const heroesWon = s.winner === "heroes";
  const iWon = (me?.role === "dm") !== heroesWon;
  $<HTMLImageElement>("end-icon").src = heroesWon ? "/ui/ic-heart.png" : s.endWhy === "invasion" || me?.role === "dm" ? "/ui/ic-boss.png" : "/ui/ic-time.png";
  $("end").className = me?.role === "none" || !me ? "" : iWon ? "win" : "lose";
  $("end-result").textContent = me?.role === "none" || !me ? "Fin de partie" : iWon ? "Victoire" : "Défaite";
  const invaded = !heroesWon && s.endWhy === "invasion";
  const dmSide = me?.role === "dm";
  $("end-title").textContent = heroesWon ? (dmSide ? "Ton cœur a été brisé…" : "Le cœur du donjon est détruit !")
    : invaded ? (dmSide ? "Tes pillards ont envahi le monde !" : "Les pillards se sont échappés…")
    : dmSide ? "Le donjon a tenu bon !" : "Le temps est écoulé… le cœur bat encore.";
  $("end-sub").textContent = (iWon ? "Victoire" : "Défaite") + (heroesWon ? " — les héros triomphent."
    : invaded ? ` — ${s.invasion} pillards ont franchi la porte du donjon.` : " — le temps est écoulé, le Maître l'emporte.");
  const ul = $("end-stats");
  ul.replaceChildren();
  s.players.forEach((p: any) => {
    if (p.role !== "hero") return;
    const li = document.createElement("li");
    li.textContent = `${p.name} (${classOf(p.cls).name}) — niveau ${p.level}, ${p.kills} monstres vaincus`;
    ul.append(li);
  });
  s.players.forEach((p: any) => {
    if (p.role !== "dm") return;
    const tal: string[] = [];
    s.dmTalents.forEach((n: number, id: string) => tal.push(`${TALENTS[id]?.name ?? id}${n > 1 ? ` ×${n}` : ""}`));
    const li = document.createElement("li");
    li.textContent = `${p.name} (${DM_RANKS[p.dmRank]?.title ?? "Maître"}) — niveau ${s.dmLevel}${tal.length ? ` · ${tal.join(", ")}` : ""}`;
    ul.append(li);
  });
  $("banner").classList.remove("show");
  renderBoard();
  renderRenown();
}

setInterval(updateHud, 100);
initArena({ room: () => room, banner, toast, setOrb });

// ── Main du Maître : pose selon l'action en cours ──
function handFrame() {
  requestAnimationFrame(handFrame);
  const s = room?.state;
  const on = settings.hand && !!s && body.dataset.screen === "game" && body.dataset.role === "dm" && (s.phase === "prep" || s.phase === "run") && !scene.possessed
    && !overlayOpen();
  let pose: HandPose = "open", held = "", ready = false;
  if (on) {
    const t = scene.tool;
    if (scene.dragging) pose = "fist";
    else if (hand.overUi) pose = "point";
    else if (t?.a === "spell") pose = "cast";
    else if (t?.a === "order") pose = "point";
    else if (t) { pose = "pinch"; held = t.k; }
    else ready = !!scene.hover;
  }
  hand.frame(on, pose, held, paletteIcon, ready);
}
requestAnimationFrame(handFrame);
// La gemme du gantelet change de couleur avec le rang du Maître
const HAND_HUES = [0, 0, -60, -60, 55, 55, 130, 130, 170, 170, 210, 250];
const applyHandHue = () => body.style.setProperty("--hand-hue", `${HAND_HUES[dmRankOf(prof().dm.xp)] ?? 0}deg`);
applyHandHue();
setInterval(applyHandHue, 2000);

// Accès de débogage depuis la console du navigateur : cdd.scene, cdd.room
preloadArt();
(window as any).cdd = { scene, get room() { return room; } };

// ── Démarrage : intro du studio puis menu ; lien « auto » = on rejoint tout de suite ──
setToast((m) => toast(m));
// pillard dessiné devant la jauge d'invasion
$("invasion").prepend(paletteIcon("scout"));
initNav({
  escapeBusy: () => body.dataset.role === "dm" && (!!scene.tool || scene.possessed),
  setGameKeys: (on) => { const k = scene.input?.keyboard; if (k) { k.enabled = on; if (!on) k.resetKeys(); } },
  leave: () => { if (room) { leaving = true; void room.leave(true); } },
  role: () => body.dataset.role ?? "none",
});
initAccountUi();
initRefuge(() => openOverlay("refuge"));
// un achat au Refuge, un compte qui change : le serveur du salon reçoit le profil à jour
onProfileChange(() => { if (room) sendProfile(); });
void loadFonts();
boot();
if (params.get("auto") && params.get("code")) void connect("join");
