// ─────────────────────────────────────────────────────────────
//  Deathmatch (11/12), interface : choix du mode au menu, réglages du salon,
//  tableau des scores, buffs, armure et bouclier, annonces (élimination, série,
//  réapparition), marqueur de touche et écran de fin.
//  main.ts appelle initArena() une fois, puis arenaHud() à chaque rafraîchissement.
// ─────────────────────────────────────────────────────────────
import { BIOMES, BIOME_IDS, CLASSES, isBiome, type Biome, type HeroClass } from "../../shared/constants";
import { DMATCH, DM_ARMOR, DM_ITEMS, DM_ITEM_COLOR, type DmItem } from "../../shared/deathmatch";
import { play } from "./sfx";
import "./arena.css";

type Room = any;
interface Deps {
  room: () => Room | null;
  banner: (html: string, ms?: number, icon?: string) => void;
  toast: (m: string, err?: boolean) => void;
  setOrb: (el: HTMLElement, pct: number, flash?: boolean) => void;
}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: string) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const body = document.body;
let D: Deps;

/** Mode choisi au menu principal (gardé d'une visite à l'autre). */
export type MenuMode = "dvh" | "dm";
export function menuMode(): MenuMode { return body.dataset.menuMode === "dm" ? "dm" : "dvh"; }
function setMenuMode(m: MenuMode) {
  body.dataset.menuMode = m;
  localStorage.setItem("cdd-mode", m);
  $("mode-dvh").classList.toggle("sel", m === "dvh");
  $("mode-dm").classList.toggle("sel", m === "dm");
  $("mode-dvh").setAttribute("aria-selected", String(m === "dvh"));
  $("mode-dm").setAttribute("aria-selected", String(m === "dm"));
  $("btn-create").textContent = m === "dm" ? "Héberger un deathmatch" : "Héberger une partie";
  $("btn-solo").textContent = m === "dm" ? "Jouer seul (contre des bots)" : "Jouer seul (Maître)";
  $("btn-solo").title = m === "dm" ? "Un deathmatch contre trois bots" : "Tu es le Maître du Donjon, face à trois héros-bots";
  $("mode-desc").textContent = m === "dm"
    ? "Chacun pour soi dans une arène : sauts, glissades, bonus à ramasser. Le premier à 15 éliminations gagne."
    : "Les héros brisent le cœur du donjon, le Maître le défend.";
}

export function initArena(deps: Deps) {
  D = deps;
  setMenuMode(localStorage.getItem("cdd-mode") === "dm" ? "dm" : "dvh");
  $("mode-dvh").onclick = () => { setMenuMode("dvh"); play("click"); };
  $("mode-dm").onclick = () => { setMenuMode("dm"); play("click"); };
  buildLobbyPanel();
}

/** Appelé quand on entre dans une salle : marque l'interface (arène ou donjon). */
export function onRoomJoined(r: Room) {
  body.dataset.game = r?.name === "arena" ? "arena" : "dungeon";
  // en deathmatch, Espace saute : l'esquive passe sur Maj
  const kbd = document.querySelector("#act-dash kbd");
  if (kbd) kbd.textContent = r?.name === "arena" ? "Maj" : "Espace";
  if (r?.name !== "arena") return;
  r.onMessage("dmstats", (m: any) => { lastStats = m; renderEnd(); });
}
export function onRoomLeft() { delete body.dataset.game; lastStats = null; scoreKey = ""; }
export const inArena = () => body.dataset.game === "arena";

// ── Salon ─────────────────────────────────────────────────────
function pickRow(id: string, label: string, opts: { v: number | string; t: string }[], send: (v: any) => void) {
  const row = document.createElement("div");
  row.className = "pick-row";
  row.innerHTML = `<h3>${label}</h3><div class="biome-pick" id="${id}"></div>`;
  const box = row.querySelector("div")!;
  for (const o of opts) {
    const b = document.createElement("button");
    b.className = "bcard biome"; b.dataset.v = String(o.v);
    b.innerHTML = `<span>${o.t}</span>`;
    b.onclick = () => { send(o.v); play("click"); };
    box.append(b);
  }
  return row;
}
function buildLobbyPanel() {
  const p = $("arena-panel");
  const send = (k: string) => (v: any) => D.room()?.send("dmset", { [k]: v });
  p.append(
    pickRow("dm-frags", "Score", DMATCH.fragLimits.map((v) => ({ v, t: `${v} éliminations` })), send("frags")),
    pickRow("dm-mins", "Durée", DMATCH.minutes.map((v) => ({ v, t: `${v} min` })), send("minutes")),
    pickRow("dm-bots", "Bots", [0, 1, 2, 3, 5, 7].map((v) => ({ v, t: v ? `${v}` : "aucun" })), send("bots")),
    pickRow("dm-botlv", "Niveau des bots", DMATCH.botLevels.map((L, v) => ({ v, t: L.name })), send("botLevel")),
    pickRow("dm-biome", "Lieu", [{ v: "random", t: "Au hasard" }, ...BIOME_IDS.map((k) => ({ v: k, t: BIOMES[k].name }))], send("biome")),
  );
  const help = document.createElement("p");
  help.className = "boss-desc";
  help.innerHTML = "<b>Commandes</b> — Espace : sauter (garde-la : sauts enchaînés, de plus en plus vite) · C ou Ctrl : s'accroupir, en pleine course : glissade · Maj : esquive · clic : arme · E : compétence · clic droit : coup de pied. "
    + "Ramasse soins, armure, <span style=\"color:#50e8ff\">Bouclier</span>, <span style=\"color:#ff5040\">Rage</span>, Célérité, Ombre… Les tremplins verts envoient sur l'île centrale.";
  p.append(help);
}
export function renderArenaLobby(s: any) {
  if (!inArena()) return;
  const m = s.match;
  const sel = (id: string, v: any) => $(id).querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("sel", b.dataset.v === String(v)));
  sel("dm-frags", m.fragLimit); sel("dm-mins", m.minutes); sel("dm-bots", m.bots); sel("dm-botlv", m.botLevel ?? 0);
  sel("dm-biome", isBiome(s.biomePick) ? s.biomePick : "random");
}

// ── En partie ─────────────────────────────────────────────────
let scoreKey = "";
let lastStats: any = null;
const BUFF_ICON: DmItem[] = ["dm_rage", "dm_haste", "dm_regen", "dm_ghost", "dm_shield"];
let buffKey = "";
export function arenaHud(s: any, me: any, meId: string) {
  if (!inArena() || !s?.match || s.phase === "lobby") return;
  // tableau des scores (en haut à droite)
  const rows: [string, any][] = [];
  s.players.forEach((p: any, id: string) => { if (p.role === "hero") rows.push([id, p]); });
  rows.sort((a, b) => b[1].frags - a[1].frags || a[1].deaths - b[1].deaths);
  const key = rows.map(([id, p]) => `${id}:${p.frags}:${p.deaths}:${p.alive}`).join("|") + s.match.fragLimit;
  if (key !== scoreKey) {
    scoreKey = key;
    $("dm-board").innerHTML = `<li class="head"><span>${s.match.fragLimit} pour gagner</span><b>☠</b><i>✝</i></li>` + rows.map(([id, p], i) =>
      `<li class="${id === meId ? "me" : ""}${p.alive ? "" : " dead"}"><span>${i + 1}. ${esc(p.name)} <small>${CLASSES[p.cls as HeroClass]?.name ?? ""}</small></span><b>${p.frags}</b><i>${p.deaths}</i></li>`).join("");
  }
  // mon score, et l'écart avec la tête (en haut, au milieu)
  if (me && me.role === "hero") {
    const lead = rows[0]?.[1], mine = me.frags, rank = rows.findIndex(([id]) => id === meId) + 1;
    const top = lead && rows[0][0] !== meId ? `Tête : ${esc(lead.name)} ${lead.frags}` : rows.length > 1 && mine > (rows[1]?.[1].frags ?? 0) ? `Tu mènes de ${mine - (rows[1]?.[1].frags ?? 0)}` : "";
    const html = `<b>${mine}</b><small>/${s.match.fragLimit}</small> <em>${rank}ᵉ</em> <span>${top}</span>`;
    if ($("dm-me").innerHTML !== html) $("dm-me").innerHTML = html;
    // l'orbe de droite montre l'armure (plus d'expérience en deathmatch), le bouclier s'ajoute au texte des PV
    D.setOrb($("hh-xp"), (100 * me.armor) / DM_ARMOR.max);
    const lv = `<small>armure</small>${me.armor}`;
    if ($("hh-level").innerHTML !== lv) $("hh-level").innerHTML = lv;
    const sh = (me.buffs?.get?.("dm_shield") ?? 0) > 0 ? ` <i class="sh">+${Math.ceil(me.shield)}</i>` : "";
    const hp = `${Math.ceil(me.hp)}${sh}`;
    if ($("hh-hp-txt").innerHTML !== hp) $("hh-hp-txt").innerHTML = hp;
    body.classList.toggle("dm-over", me.hp > me.maxHp);
    body.classList.toggle("dm-rage", (me.buffs?.get?.("dm_rage") ?? 0) > 0);
    body.classList.toggle("dm-ghost", (me.buffs?.get?.("dm_ghost") ?? 0) > 0);
    // buffs actifs, avec leur temps restant
    const parts: string[] = [];
    for (const k of BUFF_ICON) {
      const t = me.buffs?.get?.(k) ?? 0;
      if (t > 0) parts.push(`<div class="buff${t < 3 ? " ending" : ""}" style="--c:#${DM_ITEM_COLOR[k].toString(16).padStart(6, "0")}" title="${DM_ITEMS[k].name} — ${DM_ITEMS[k].desc}"><img src="/ui/dm/${k}.png" alt=""><b>${Math.ceil(t)}</b></div>`);
    }
    const bk = parts.join("");
    if (bk !== buffKey) { buffKey = bk; $("dm-buffs").innerHTML = bk; }
    // réapparition
    const rs = !me.alive && s.phase === "run" ? `Réapparition dans ${Math.ceil(me.respawn)}…` : "";
    if ($("dm-respawn").textContent !== rs) $("dm-respawn").textContent = rs;
  }
}

/** Effets réservés au deathmatch (renvoie vrai s'il a été pris en charge). */
export function arenaFx(m: any, meId: string): boolean {
  if (!inArena()) return false;
  const s = D.room()?.state;
  switch (m.t) {
    case "go": D.banner("Combattez !<small>Premier à " + (s?.match?.fragLimit ?? 15) + " éliminations</small>", 1800, "ic-boss"); play("roar", undefined, 0.6); return true;
    case "down": if (m.id === meId) return true; return false;
    case "hitmark": {
      const x = $("hitmark");
      x.classList.toggle("kill", !!m.k); x.classList.remove("on"); void x.offsetWidth; x.classList.add("on");
      play(m.k ? "crit" : "hit", undefined, m.k ? 0.9 : 0.55);
      return true;
    }
    case "frag":
      D.banner(`Tu as éliminé ${esc(m.n)}${m.st ? `<small>${esc(m.st)} !</small>` : ""}`, 1500);
      play(m.st ? "dmlvl" : "killMe", undefined, 0.7);
      return true;
    case "fragged":
      D.banner(m.n ? `Éliminé par ${esc(m.n)}<small>${esc(m.s ?? "")}</small>` : `${m.s === "Chute" ? "Tombé dans le vide" : m.s === "Lave" ? "Brûlé dans la lave" : "Éliminé"}<small>−1 point</small>`, 2200, "ic-boss");
      return true;
    case "lead":
      if (m.id === meId) { D.toast("Tu prends la tête !"); play("coin"); }
      else D.toast(`${m.n} prend la tête.`);
      return true;
    case "dmItem":
      if (m.id === meId) {
        const it = DM_ITEMS[m.k as DmItem];
        if (it) D.toast(`${it.name} — ${it.desc}`);
        play(m.k === "dm_hp" || m.k === "dm_mega" || m.k === "dm_regen" ? "potion" : m.k === "dm_rage" ? "roar" : m.k === "dm_shield" || m.k === "dm_armor" || m.k === "dm_shard" ? "shield" : "tome", undefined, 0.8);
      }
      return true;
    case "dmItemBack": {
      const it = DM_ITEMS[m.k as DmItem];
      if (it && m.k === "dm_rage") D.toast(`La ${it.name} est de retour sur l'île !`);
      return true;
    }
    case "shieldBreak": if (m.id === meId) play("block"); return false;
    case "end": return true;
    case "respawn": return false;
  }
  return false;
}

/** Écran de fin du deathmatch. */
export function renderEnd() {
  const r = D.room();
  if (!inArena() || !r || !lastStats) return;
  const meId = r.sessionId, st = lastStats;
  const win = st.winner === meId;
  const w = st.rows.find((x: any) => x.id === st.winner);
  $("end").className = win ? "win" : "lose";
  $("end-result").textContent = win ? "Victoire" : "Défaite";
  $("end-title").textContent = win ? "Tu remportes le deathmatch !" : w ? `${w.name} remporte le deathmatch` : "Fin du combat";
  $<HTMLImageElement>("end-icon").src = "/ui/ic-boss.png";
  $("end-sub").hidden = true;
  $("end-stats").hidden = true;
  const b = $("end-board");
  b.hidden = false;
  b.innerHTML = `<table class="dm-end"><thead><tr><th></th><th>Héros</th><th>Élim.</th><th>Morts</th><th>Dégâts</th><th>Meilleure série</th><th>Objets</th></tr></thead><tbody>`
    + st.rows.map((x: any, i: number) => `<tr class="${x.id === meId ? "me" : ""}"><td>${i + 1}</td><td>${esc(x.name)} <small>${CLASSES[x.cls as HeroClass]?.name ?? ""}</small></td><td><b>${x.frags}</b></td><td>${x.deaths}</td><td>${x.dmg}</td><td>${x.best}</td><td>${x.items}</td></tr>`).join("")
    + `</tbody></table><p class="dm-end-sub">${Math.floor(st.time / 60)} min ${st.time % 60} s · ${isBiome(st.biome) ? BIOMES[st.biome as Biome].name : ""}</p>`;
  $("end-renown").innerHTML = "";
}
