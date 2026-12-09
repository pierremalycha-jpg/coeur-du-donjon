// ─────────────────────────────────────────────────────────────
//  Boîte de dialogue du village : portrait, nom, texte qui s'écrit
//  lettre par lettre, choix de réponse (souris, flèches + Entrée,
//  ou touches 1 à 9). E / Espace / Entrée : finir la phrase, puis
//  passer à la suivante. Échap : fermer.
// ─────────────────────────────────────────────────────────────
import { play } from "../sfx";

export interface Speaker { name: string; role?: string; portrait?: HTMLCanvasElement | null }
export interface Choice { label: string; run?: () => void; hint?: string; disabled?: boolean }

const $ = (id: string) => document.getElementById(id)!;
let lines: string[] = [];
let choices: Choice[] = [];
let shown = 0, full = "", timer = 0, sel = 0, open = false;
let onClose: (() => void) | null = null;
let gen = 0;   // numéro de la dernière réplique ouverte par say()
const listeners: ((on: boolean) => void)[] = [];

export const dialogOpen = () => open;
export function onDialog(f: (on: boolean) => void) { listeners.push(f); }

/**
 * Affiche une ou plusieurs répliques (l'une après l'autre), puis les choix.
 * Sans choix, la dernière réplique se ferme d'un appui.
 */
export function say(who: Speaker, text: string | string[], ch: Choice[] = [], closed?: () => void) {
  const box = $("v-dialog");
  gen++;
  lines = Array.isArray(text) ? [...text] : [text];
  choices = ch;
  onClose = closed ?? null;
  $("vd-name").textContent = who.name;
  $("vd-role").textContent = who.role ?? "";
  const pf = $("vd-portrait");
  pf.replaceChildren();
  if (who.portrait) pf.append(who.portrait);
  pf.hidden = !who.portrait;
  box.hidden = false;
  if (!open) { open = true; listeners.forEach((f) => f(true)); play("open"); }
  next();
}

function next() {
  full = lines.shift() ?? "";
  shown = 0;
  $("vd-choices").replaceChildren();
  $("vd-more").hidden = true;
  clearInterval(timer);
  const p = $("vd-text");
  p.textContent = "";
  timer = window.setInterval(() => {
    shown = Math.min(full.length, shown + 2);
    p.textContent = full.slice(0, shown);
    if (shown % 6 === 0) play("hover", undefined, 0.25);
    if (shown >= full.length) finishLine();
  }, 28);
}

function finishLine() {
  clearInterval(timer);
  shown = full.length;
  $("vd-text").textContent = full;
  if (lines.length) { $("vd-more").hidden = false; return; }
  if (!choices.length) { $("vd-more").hidden = false; return; }
  const box = $("vd-choices");
  box.replaceChildren();
  sel = Math.max(0, choices.findIndex((c) => !c.disabled));
  choices.forEach((c, i) => {
    const b = document.createElement("button");
    b.className = "vd-choice";
    b.disabled = !!c.disabled;
    b.innerHTML = `<kbd>${i + 1}</kbd><span></span>${c.hint ? `<small></small>` : ""}`;
    b.querySelector("span")!.textContent = c.label;
    if (c.hint) b.querySelector("small")!.textContent = c.hint;
    b.onclick = (e) => { e.stopPropagation(); pick(i); };
    b.onpointerenter = () => { sel = i; mark(); };
    box.append(b);
  });
  mark();
}

function mark() {
  [...$("vd-choices").children].forEach((b, i) => b.classList.toggle("sel", i === sel));
}

function pick(i: number) {
  const c = choices[i];
  if (!c || c.disabled) return;
  play("click");
  // le choix peut ouvrir une autre réplique (say) : on ne ferme que s'il ne l'a pas fait
  const before = gen;
  choices = [];
  c.run?.();
  if (open && gen === before) closeDialog();
}

/** Appui sur E / Espace / Entrée / clic dans la boîte. */
function advance() {
  if (shown < full.length) return finishLine();
  if (lines.length) return next();
  if (choices.length) return pick(sel);
  closeDialog();
}

export function closeDialog() {
  if (!open) return;
  clearInterval(timer);
  open = false;
  $("v-dialog").hidden = true;
  play("back");
  listeners.forEach((f) => f(false));
  const f = onClose; onClose = null;
  f?.();
}

export function initDialog() {
  $("v-dialog").addEventListener("click", () => advance());
  window.addEventListener("keydown", (e) => {
    if (!open) return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeDialog(); return; }
    if (k === "e" || k === "E" || k === " " || k === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); advance(); return; }
    if (/^[1-9]$/.test(k) && shown >= full.length && !lines.length) { e.preventDefault(); e.stopImmediatePropagation(); pick(Number(k) - 1); return; }
    const up = k === "ArrowUp" || k === "z" || k === "Z" || k === "w" || k === "W";
    const down = k === "ArrowDown" || k === "s" || k === "S";
    if ((up || down) && choices.length && shown >= full.length) {
      e.preventDefault(); e.stopImmediatePropagation();
      const n = choices.length;
      for (let j = 0; j < n; j++) { sel = (sel + (down ? 1 : -1) + n) % n; if (!choices[sel].disabled) break; }
      mark(); play("hover");
      return;
    }
    // tant qu'on parle, le reste du clavier ne fait pas marcher le personnage
    if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation();
  }, true);
}
