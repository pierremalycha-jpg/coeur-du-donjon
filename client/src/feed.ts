// ─────────────────────────────────────────────────────────────
//  Fil d'événements (en haut à droite, sous la minicarte).
//  - Maître : ce que ses pièges, sa main et ses caisses ont fait
//    (« Pointes → Brann −24 »), les héros tombés dans une trappe.
//  - Tout le monde : qui est K.O., et à cause de quoi.
//  Les coups répétés d'une même source sur un même héros se
//  cumulent sur une seule ligne (mur de flammes, pointes).
// ─────────────────────────────────────────────────────────────
import { play } from "./sfx";

interface FeedMsg { k: "hit" | "pit" | "ko"; n: string; s?: string; v?: number }
interface Line { el: HTMLElement; key: string; total: number; hits: number; t: number }

const MAX = 6, MERGE_MS = 2500, LIFE_MS = 6500;
const lines: Line[] = [];
let box: HTMLElement | null = null;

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

function add(key: string, html: string, cls: string) {
  const el = document.createElement("li");
  el.className = cls;
  el.innerHTML = html;
  root().prepend(el);
  const l: Line = { el, key, total: 0, hits: 0, t: performance.now() };
  lines.unshift(l);
  while (lines.length > MAX) lines.pop()!.el.remove();
  return l;
}

/** Un message « feed » du serveur. dm : ce joueur est le Maître (il voit aussi les coups de ses pièges). */
export function pushFeed(m: FeedMsg, dm: boolean) {
  const now = performance.now(), who = `<b>${esc(m.n)}</b>`;
  if (m.k === "ko") {
    add("", `${who} est K.O.${m.s ? ` <small>(${esc(m.s)})</small>` : ""}`, dm ? "good big" : "bad big");
    return;
  }
  if (!dm) return;
  if (m.k === "pit") {
    add("", `Trappe : ${who} retourne à l'entrée`, "good");
    play("coin", undefined, 0.5);
    return;
  }
  // coup d'un piège : cumulé avec la ligne récente de la même source sur le même héros
  const key = `${m.s}|${m.n}`;
  let l = lines.find((x) => x.key === key && now - x.t < MERGE_MS);
  if (!l) { l = add(key, "", "good"); play("coin", undefined, 0.35); }
  l.total += m.v ?? 0; l.hits++; l.t = now;
  l.el.innerHTML = `${esc(m.s ?? "")} → ${who} <span class="v">−${l.total}</span>${l.hits > 1 ? ` <small>×${l.hits}</small>` : ""}`;
  l.el.classList.remove("pop"); void l.el.offsetWidth; l.el.classList.add("pop");
}

export function clearFeed() { for (const l of lines.splice(0)) l.el.remove(); }

// les lignes s'effacent d'elles-mêmes
setInterval(() => {
  const now = performance.now();
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (now - l.t > LIFE_MS) { l.el.classList.add("out"); window.setTimeout(() => l.el.remove(), 400); lines.splice(i, 1); }
  }
}, 250);
