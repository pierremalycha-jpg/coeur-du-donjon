// ─────────────────────────────────────────────────────────────
//  Navigation des menus : Options, Comment jouer, menu de pause.
//
//  - L'écran « menu » est le village (village/VillageScene.ts) ;
//    l'ancien menu principal y devient une fenêtre (Échap,
//    body.vmenu). Options, Comment jouer… : des fenêtres
//    par-dessus, au village comme en jeu.
//  - Échap : ferme la fenêtre du dessus, sinon ouvre la pause
//    (sauf si le Maître tient un outil ou incarne son boss :
//    Échap sert alors à annuler / relâcher).
//  - Flèches haut / bas + Entrée pour naviguer dans les menus.
// ─────────────────────────────────────────────────────────────
import { menuBurst, menuCam } from "./menufx";
import { play } from "./sfx";

type Overlay = "pause" | "settings" | "howto" | "account" | "refuge";
const body = document.body;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const stack: Overlay[] = [];
let moving = false;

interface NavHooks {
  /** Le Maître a-t-il besoin d'Échap pour lui (outil en main, boss incarné) ? */
  escapeBusy(): boolean;
  /** Clavier du jeu coupé tant qu'une fenêtre est ouverte. */
  setGameKeys(on: boolean): void;
  /** Quitter la partie en cours et revenir au menu principal. */
  leave(): void;
  role(): string;
}
let hooks: NavHooks;

const inMenu = () => body.dataset.screen === "menu";
const vmenuOpen = () => inMenu() && body.classList.contains("vmenu");

/** Le menu du village (Échap) : l'ancien menu principal, en fenêtre. */
export function setVillageMenu(on: boolean) {
  if (on === body.classList.contains("vmenu")) return;
  body.classList.toggle("vmenu", on);
  play(on ? "open" : "back");
  if (on) window.setTimeout(() => $("btn-village").focus({ preventScroll: true }), 60);
  else {
    if ($("menu").classList.contains("join")) $("btn-join-back").click();
    (document.activeElement as HTMLElement | null)?.blur?.();
  }
}
export const overlayOpen = () => stack.length > 0;

function visibleButtons(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLButtonElement>(".mbtn, .tab, .deep-head .back")]
    .filter((b) => b.offsetParent !== null && !b.disabled);
}
function focusFirst(root: HTMLElement) {
  const b = root.querySelector<HTMLElement>(".tab.on") ?? visibleButtons(root)[0];
  b?.focus({ preventScroll: true });
}

export function openOverlay(id: Overlay) {
  if (moving || stack.includes(id)) return;
  const el = $(id);
  if (id === "howto") showTab(hooks.role() === "dm" ? "dm" : "hero");
  if (id === "pause") resetLeave();
  play("open");
  stack.push(id);
  el.classList.add("show");
  hooks.setGameKeys(false);
  window.setTimeout(() => focusFirst(el), 30);
}

export function closeOverlay() {
  const id = stack[stack.length - 1];
  if (!id || moving) return;
  const el = $(id);
  play("back");
  if (el.classList.contains("descend")) {
    moving = true;
    menuCam(0, () => {
      moving = false;
      stack.pop();
      el.classList.remove("show", "descend");
      body.classList.remove("deep");
      const back = id === "settings" ? "btn-menu-settings" : id === "account" ? "btn-account" : id === "refuge" ? "btn-refuge" : "btn-menu-howto";
      $(back).focus({ preventScroll: true });
    });
    return;
  }
  stack.pop();
  el.classList.remove("show");
  const under = stack[stack.length - 1];
  if (under) focusFirst($(under));
  else { hooks.setGameKeys(true); (document.activeElement as HTMLElement | null)?.blur?.(); }
}

/** Ferme tout d'un coup (départ de la partie, retour au menu). */
export function closeAll() {
  while (stack.length) {
    const el = $(stack.pop()!);
    el.classList.remove("show", "descend");
  }
  body.classList.remove("deep");
  menuCam(0);
  hooks?.setGameKeys(true);
}

// ── Comment jouer : onglets Héros / Maître ──
function showTab(which: "hero" | "dm") {
  $("tab-hero").classList.toggle("on", which === "hero");
  $("tab-dm").classList.toggle("on", which === "dm");
  $("tab-hero").setAttribute("aria-selected", String(which === "hero"));
  $("tab-dm").setAttribute("aria-selected", String(which === "dm"));
  $("howto-hero").hidden = which !== "hero";
  $("howto-dm").hidden = which !== "dm";
}

// ── Quitter la partie : second clic pour confirmer ──
let leaveArmed = false, leaveTimer = 0;
function resetLeave() {
  leaveArmed = false;
  clearTimeout(leaveTimer);
  $("pause-leave").textContent = "Quitter la partie";
  $("pause-leave").classList.remove("armed");
}

export function initNav(h: NavHooks) {
  hooks = h;
  $("btn-village").onclick = () => setVillageMenu(false);
  $("menu").addEventListener("pointerdown", (e) => { if (e.target === $("menu") && !$("menu").classList.contains("join")) setVillageMenu(false); });
  $("btn-menu-settings").onclick = () => openOverlay("settings");
  $("btn-menu-howto").onclick = () => openOverlay("howto");
  $("btn-lobby-howto").onclick = () => openOverlay("howto");
  $("btn-pause").onclick = () => { $("btn-pause").blur(); if (stack.length) closeOverlay(); else openOverlay("pause"); };
  $("set-close").onclick = () => closeOverlay();
  $("howto-close").onclick = () => closeOverlay();
  $("pause-resume").onclick = () => closeOverlay();
  $("pause-howto").onclick = () => openOverlay("howto");
  $("pause-settings").onclick = () => openOverlay("settings");
  $("pause-leave").onclick = () => {
    if (!leaveArmed) {
      leaveArmed = true;
      $("pause-leave").textContent = "Vraiment quitter ?";
      $("pause-leave").classList.add("armed");
      leaveTimer = window.setTimeout(resetLeave, 4000);
      return;
    }
    resetLeave();
    closeAll();
    hooks.leave();
  };
  $("tab-hero").onclick = () => showTab("hero");
  $("tab-dm").onclick = () => showTab("dm");
  // clic sur le fond sombre d'une fenêtre (en jeu) : on la ferme
  $("btn-account").onclick = () => openOverlay("account");
  $("acc-close").onclick = () => closeOverlay();
  $("rf-close").onclick = () => closeOverlay();
  for (const id of ["pause", "settings", "howto", "account", "refuge"] as Overlay[]) {
    $(id).addEventListener("pointerdown", (e) => { if (e.target === $(id) && !$(id).classList.contains("descend")) closeOverlay(); });
  }

  // un bouton survolé prend le focus : une seule surbrillance, souris ou clavier
  document.addEventListener("pointerover", (e) => {
    const b = (e.target as Element | null)?.closest?.<HTMLButtonElement>(".mbtn");
    if (b && document.activeElement !== b && !b.disabled) b.focus({ preventScroll: true });
  });
  // étincelles au clic d'un bouton du menu
  document.addEventListener("click", (e) => {
    const b = (e.target as Element | null)?.closest?.<HTMLElement>(".mbtn");
    if (!b || !vmenuOpen()) return;
    const r = b.getBoundingClientRect();
    menuBurst(r.left + r.width / 2, r.top + r.height / 2);
  });

  // à l'arrivée sur le menu principal, le premier bouton est déjà choisi (clavier / manette)
  new MutationObserver(() => {
    if (!inMenu()) body.classList.remove("vmenu");
  }).observe(body, { attributes: true, attributeFilter: ["data-screen"] });

  window.addEventListener("keydown", (e) => {
    const typing = (e.target as HTMLElement)?.tagName === "INPUT" && (e.target as HTMLInputElement).type !== "checkbox" && (e.target as HTMLInputElement).type !== "range";
    if (e.key === "Escape") {
      if (stack.length) { e.preventDefault(); closeOverlay(); return; }
      if (vmenuOpen()) {
        e.preventDefault();
        if ($("menu").classList.contains("join")) $("btn-join-back").click();
        else setVillageMenu(false);
        return;
      }
      if (inMenu()) return;   // le village s'en charge (ouvre le menu)
      if (body.dataset.screen === "game" && !hooks.escapeBusy()) { e.preventDefault(); openOverlay("pause"); }
      return;
    }
    // flèches : se déplacer dans la liste de boutons visible
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !typing) {
      const top = stack[stack.length - 1];
      const root = top ? $(top) : vmenuOpen() ? $("menu") : null;
      if (!root || moving) return;
      const list = visibleButtons(root).filter((b) => !b.classList.contains("tab"));
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      const n = i < 0 ? 0 : (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
      list[n].focus({ preventScroll: true });
      play("hover");
    }
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && stack[stack.length - 1] === "howto") {
      showTab(e.key === "ArrowLeft" ? "hero" : "dm");
      play("hover");
    }
  });
}
