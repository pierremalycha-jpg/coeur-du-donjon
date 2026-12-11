// ─────────────────────────────────────────────────────────────
//  Fil d'événements (en haut à droite, sous la minicarte).
//  - Maître : ce que ses pièges, sa main et ses caisses ont fait
//    (« Pointes → Brann −24 »), les héros tombés dans une trappe.
//  - Tout le monde : qui est K.O., et à cause de quoi.
//  - Maître : un clic sur une ligne y mène la caméra ; X va au dernier lieu signalé.
//  Les coups répétés d'une même source sur un même héros se
//  cumulent sur une seule ligne (mur de flammes, pointes).
// ─────────────────────────────────────────────────────────────
import { play } from "./sfx";

interface FeedMsg { k: "hit" | "pit" | "ko" | "frag" | "dmItem" | "hunt"; n: string; s?: string; v?: number; x?: number; y?: number; a?: string; st?: string; it?: string }
interface Line { el: HTMLElement; key: string; total: number; hits: number; t: number }

const MAX = 6, MERGE_MS = 2500, LIFE_MS = 6500;
const lines: Line[] = [];
let box: HTMLElement | null = null;
/** Maître : un clic sur une ligne qui a un lieu y envoie la caméra (branché par main.ts). */
let goTo: ((x: number, y: number) => void) | null = null;
export function onFeedGo(f: (x: number, y: number) => void) { goTo = f; }
/** Dernier lieu signalé dans le fil (touche X du Maître). */
let lastAt: { x: number; y: number } | null = null;
export function lastFeedAt() { return lastAt; }
/** Un autre fil (journal du Maître, dmwatch.ts) signale un lieu : la touche X y mènera aussi. */
export function noteEventAt(x: number, y: number) { lastAt = { x, y }; }

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function root() {
  if (!box) {
    box = document.createElement("ul");
    box.id = "feed";
    box.setAttribute("aria-live", "polite");
    document.getElementById("hud")?.append(box);
  }
  return box;
}

function add(key: string, html: string, cls: string, at?: { x?: number; y?: number }) {
  const el = document.createElement("li");
  el.className = cls;
  el.innerHTML = html;
  if (at && typeof at.x === "number" && typeof at.y === "number") {
    const x = at.x, y = at.y;
    lastAt = { x, y };
    el.classList.add("go");
    el.title = "Clic : y aller";
    el.addEventListener("pointerdown", (e) => { e.stopPropagation(); goTo?.(x, y); });
  }
  root().prepend(el);
  const l: Line = { el, key, total: 0, hits: 0, t: performance.now() };
  lines.unshift(l);
  while (lines.length > MAX) lines.pop()!.el.remove();
  return l;
}

/** Un message « feed » du serveur. dm : ce joueur est le Maître (il voit aussi les coups de ses pièges). */
export function pushFeed(m: FeedMsg, dm: boolean) {
  const now = performance.now(), who = `<b>${esc(m.n)}</b>`;
  // deathmatch (11/12) : « A [arme] B », séries, gros objets ramassés
  if (m.k === "frag") {
    add("", m.a ? `<b>${esc(m.a)}</b> <small>[${esc(m.s ?? "")}]</small> ${who}${m.st ? ` <span class="v">${esc(m.st)} !</span>` : ""}` : `${who} <small>(${esc(m.s ?? "")})</small> −1`, m.st ? "bad big" : "bad");
    return;
  }
  if (m.k === "dmItem") {
    const NAMES: Record<string, string> = { dm_rage: "la Rage", dm_mega: "un Cœur de vie", dm_shield: "le Bouclier" };
    add("", `${who} prend ${NAMES[m.it ?? ""] ?? "un objet"}`, m.it === "dm_rage" ? "bad big" : "good");
    return;
  }
  if (m.k === "ko") {
    add("", `${who} est K.O.${m.s ? ` <small>(${esc(m.s)})</small>` : ""}`, dm ? "good big" : "bad big", dm ? m : undefined);
    return;
  }
  // traque (11/12) : la mana débordée du Maître lâche une meute sur un héros
  if (m.k === "hunt") {
    add("", dm ? `Ta mana déborde : une traque de ${m.v ?? 3} part chasser ${who}` : `Une traque est lâchée sur ${who} !`, dm ? "good big" : "bad big", dm ? m : undefined);
    return;
  }
  if (!dm) return;
  if (m.k === "pit") {
    add("", `Trappe : ${who} retourne à l'entrée`, "good", m);
    play("coin", undefined, 0.5);
    return;
  }
  // coup d'un piège : cumulé avec la ligne récente de la même source sur le même héros
  const key = `${m.s}|${m.n}`;
  let l = lines.find((x) => x.key === key && now - x.t < MERGE_MS);
  if (!l) { l = add(key, "", "good", m); play("coin", undefined, 0.35); }
  else if (typeof m.x === "number" && typeof m.y === "number") lastAt = { x: m.x, y: m.y };
  l.total += m.v ?? 0; l.hits++; l.t = now;
  l.el.innerHTML = `${esc(m.s ?? "")} → ${who} <span class="v">−${l.total}</span>${l.hits > 1 ? ` <small>×${l.hits}</small>` : ""}`;
  l.el.classList.remove("pop"); void l.el.offsetWidth; l.el.classList.add("pop");
}

export function clearFeed() { for (const l of lines.splice(0)) l.el.remove(); lastAt = null; }

// les lignes s'effacent d'elles-mêmes
setInterval(() => {
  const now = performance.now();
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (now - l.t > LIFE_MS) { l.el.classList.add("out"); window.setTimeout(() => l.el.remove(), 400); lines.splice(i, 1); }
  }
}, 250);
