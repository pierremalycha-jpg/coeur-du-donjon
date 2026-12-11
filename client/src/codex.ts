// ── Codex des pouvoirs (retour de test du 08/12) ──────────────────────────────
// Pierre : « sans explications on ne comprend pas ce qu'on peut faire ». Chaque pouvoir a une icône PixelLab
// (public/ui/powers) et une fiche courte façon MOBA : nom, touche, coût / recharge, description.
// Ces fiches servent au salon (grimoire du Maître, kit de la classe du héros), dans la fiche Tab (compétences)
// et en infobulle sur les barres d'action.
import { CHARGE, CLASSES, HERO, PERKS, SKILLS, SPELLS, type HeroClass, type PowerKind } from "../../shared/constants";

export interface Ability {
  icon: string;          // chemin de l'image (sans extension) sous /ui/
  name: string;
  key?: string;          // touche affichée
  meta?: string;         // coût, recharge, cumul…
  desc: string;
  tag?: string;          // « Passif », « Attaque »…
  html?: string;         // contenu libre à la place de la carte standard (fiche d'objet…)
  border?: string;       // couleur du cadre (rareté d'un objet)
}

const fmt = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Fiche d'un pouvoir du grimoire du Maître (rang pris en compte pour le coût et la recharge si donnés). */
export function powerAbility(k: PowerKind, key: string, cost?: number, cd?: number): Ability {
  const S = SPELLS[k];
  return { icon: `powers/${k}`, name: S.name, key: key.toUpperCase(), meta: `${cost ?? S.cost} mana · recharge ${fmt(cd ?? S.cd)} s`, desc: S.desc };
}

/** Icône de l'attaque de base de chaque classe. */
export const ATTACK_ICON: Record<HeroClass, string> = { warrior: "items/blade", ranger: "powers/atk_ranger", mage: "powers/atk_mage", priest: "powers/atk_priest" };
/** Icône de la compétence (E) de chaque classe. */
export const SKILL_ICON: Record<HeroClass, string> = { warrior: "powers/sk_warrior", ranger: "powers/sk_ranger", mage: "powers/sk_mage", priest: "powers/sk_priest" };

/** Kit d'une classe : attaque, tir chargé (archère), compétence, esquive, passif. */
export function heroKit(cls: HeroClass): Ability[] {
  const C = CLASSES[cls];
  const atk: Record<HeroClass, string> = {
    warrior: `Coups d'épée en arc devant toi. Le 3e coup enchaîné est un coup final (×${fmt(HERO.comboMult)} dégâts, gros recul).`,
    ranger: "Une flèche à longue portée à chaque clic.",
    mage: "Boule de feu qui explose au contact et brûle tout autour.",
    priest: "Coups de masse lourds, en arc devant toi.",
  };
  const list: Ability[] = [
    { icon: ATTACK_ICON[cls], name: "Attaque", key: "Clic", meta: cls === "ranger" || cls === "mage" ? "distance" : "mêlée", desc: atk[cls], tag: "Attaque" },
  ];
  if (cls === "ranger") list.push({
    icon: "powers/charged", name: "Tir chargé", key: "Maintenir", meta: `${fmt(CHARGE.full)} s pour charger`,
    desc: `Garde le clic enfoncé pour bander l'arc, relâche pour tirer : jusqu'à ×${fmt(1 + CHARGE.mult)} dégâts, la flèche transperce toute la file.`,
    tag: "Attaque",
  });
  list.push({ icon: SKILL_ICON[cls], name: C.skill.name, key: "E", meta: `recharge ${fmt(C.skill.cd)} s`, desc: skillDesc(cls), tag: "Compétence" });
  list.push({ icon: "items/boots", name: "Esquive", key: "Espace", meta: `recharge ${fmt(HERO.dashCd)} s`, desc: "Bond rapide, invulnérable pendant le saut : passe à travers les coups, les pièges et le Gel.", tag: "Mouvement" });
  if (cls === "priest") list.push({ icon: "powers/p_sanctuary", name: "Aura", meta: "passif", desc: `Les alliés proches régénèrent ${fmt(SKILLS.auraRegen)} PV par seconde.`, tag: "Passif" });
  return list;
}

function skillDesc(cls: HeroClass) {
  switch (cls) {
    case "warrior": return "Frappe tout autour de toi et repousse les monstres.";
    case "ranger": return `${SKILLS.volleyCount} flèches en éventail devant toi.`;
    case "mage": return "Gèle et ralentit les monstres proches.";
    case "priest": return `Soigne l'équipe proche (+${SKILLS.holyHeal} PV) et brûle les monstres.`;
  }
}

/** Fiche d'une amélioration (point de compétence). */
export function perkAbility(id: string, n = 0): Ability {
  const d = PERKS[id];
  return { icon: `powers/p_${id}`, name: d.name, meta: `${n}/${d.max}`, desc: d.desc, tag: d.cls ? CLASSES[d.cls as HeroClass].name : "Commune" };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

/** Carte d'un pouvoir (icône à gauche, nom + touche, coût, description). */
export function abilityHTML(a: Ability, small = false) {
  return `<img class="ab-ico" src="/ui/${a.icon}.png" alt=""><div class="ab-txt">`
    + `<b>${esc(a.name)}${a.key ? ` <kbd>${esc(a.key)}</kbd>` : ""}</b>`
    + (a.meta ? `<small>${a.tag ? `${esc(a.tag)} · ` : ""}${esc(a.meta)}</small>` : "")
    + (small ? "" : `<span>${esc(a.desc)}</span>`) + `</div>`;
}

// ── Infobulle façon WoW : suit la souris au-dessus d'un élément qui porte une fiche ──
const tips = new WeakMap<Element, () => Ability | null>();
let tipEl: HTMLDivElement | null = null;
let tipFor: Element | null = null;

/** Associe une fiche (ou une fonction qui la donne au survol) à un élément ; remplace son title natif. */
export function setTip(el: Element, a: Ability | (() => Ability | null)) {
  tips.set(el, typeof a === "function" ? a : () => a);
  el.removeAttribute("title");
  el.classList.add("has-tip");
}

function place(e: MouseEvent) {
  if (!tipEl) return;
  const r = tipEl.getBoundingClientRect();
  let x = e.clientX + 16, y = e.clientY - r.height - 12;
  if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 16;
  if (y < 8) y = e.clientY + 20;
  tipEl.style.left = `${Math.round(x)}px`; tipEl.style.top = `${Math.round(y)}px`;
}

export function initTips() {
  tipEl = document.createElement("div");
  tipEl.id = "ab-tip";
  tipEl.className = "ab-card";
  document.body.append(tipEl);
  addEventListener("mouseover", (e) => {
    let el = e.target as Element | null;
    while (el && !tips.has(el)) el = el.parentElement;
    if (el === tipFor) return;
    tipFor = el;
    const a = el ? tips.get(el)!() : null;
    if (!a) { tipEl!.classList.remove("show"); return; }
    tipEl!.innerHTML = a.html ?? abilityHTML(a);
    tipEl!.style.borderColor = a.border ?? "";
    tipEl!.classList.toggle("item", !!a.html);
    tipEl!.classList.add("show");
    place(e);
  });
  addEventListener("mousemove", (e) => { if (tipFor) place(e); });
  addEventListener("mousedown", () => { tipEl?.classList.remove("show"); tipFor = null; });
}
