// ─────────────────────────────────────────────────────────────
//  Panneau « Compte » du menu principal (roadmap 1.2) :
//  se connecter, créer un compte (en reprenant la progression du
//  navigateur), voir sa progression, se déconnecter.
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, CLASSES, DM_RANKS, HERO_RENOWN, dmRankOf, heroRankOf } from "../../shared/constants";
import {
  currentAccount, localHasProgress, localProfile, login, logout, onProfileChange, prof, profileReady, refreshAccount, register,
} from "./profile";
import { play } from "./sfx";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

let mode: "login" | "new" = "login";
let busy = false;

function setMode(m: "login" | "new") {
  mode = m;
  $("account").classList.toggle("new", m === "new");
  for (const [id, on] of [["acc-tab-login", m === "login"], ["acc-tab-new", m === "new"]] as const) {
    $(id).classList.toggle("on", on); $(id).setAttribute("aria-selected", String(on));
  }
  $("acc-submit").textContent = m === "login" ? "Se connecter" : "Créer le compte";
  $<HTMLInputElement>("acc-pass").autocomplete = m === "login" ? "current-password" : "new-password";
  const lp = localProfile();
  $("acc-import-row").hidden = !localHasProgress();
  $("acc-import-txt").textContent = `Reprendre la progression de ce navigateur (${plural(lp.dm.games + lp.hero.games, "partie")})`;
  msg("");
}
function msg(t: string, good = false) {
  $("acc-msg").textContent = t;
  $("acc-msg").classList.toggle("good", good);
}

/** Résumé de progression : les deux camps et la maîtrise de chaque classe. */
function summary(): string {
  const p = prof();
  if (!profileReady()) return `<p class="set-note">Chargement du profil…</p>`;
  const dr = dmRankOf(p.dm.xp), dn = DM_RANKS[dr + 1], hr = heroRankOf(p.hero.xp), hn = HERO_RENOWN.ranks[hr + 1];
  const classes = CLASS_IDS.map((c) => `<span><b>${CLASSES[c].name}</b>${plural(p.classes[c].games, "partie")}</span>`).join("");
  return `<div class="acc-side"><h3>Maître du Donjon <small>${DM_RANKS[dr].title}</small></h3>`
    + `<p>${p.dm.xp} de renommée${dn ? ` · prochain titre à ${dn.xp}` : " · rang maximal"} · ${plural(p.dm.games, "partie")}, ${plural(p.dm.wins, "victoire")}</p></div>`
    + `<div class="acc-side"><h3>Héros <small style="color:${HERO_RENOWN.colors[hr]}">${HERO_RENOWN.titles[hr]}</small></h3>`
    + `<p>${p.hero.xp} de renommée${hn ? ` · prochain titre à ${hn}` : " · rang maximal"} · ${plural(p.hero.games, "partie")}, ${plural(p.hero.wins, "victoire")}</p>`
    + `<div class="acc-classes">${classes}</div></div>`;
}

function render() {
  const a = currentAccount();
  $("acc-out").hidden = !!a;
  $("acc-in").hidden = !a;
  const btn = $("btn-account"), name = $<HTMLInputElement>("name");
  btn.classList.toggle("on", !!a);
  btn.textContent = a ? `Compte · ${a.name}` : "Invité · Se connecter";
  // avec un compte, on joue sous son nom de compte (le serveur l'impose de toute façon)
  name.readOnly = !!a;
  name.closest(".who")?.classList.toggle("locked", !!a);
  if (a) { name.value = a.name; $("acc-who").textContent = a.name; $("acc-summary").innerHTML = summary(); }
}

async function submit(e: Event) {
  e.preventDefault();
  if (busy) return;
  const name = $<HTMLInputElement>("acc-name").value.trim(), pass = $<HTMLInputElement>("acc-pass").value;
  if (!name || !pass) { msg("Indique ton nom de joueur et ton mot de passe."); return; }
  if (mode === "new" && pass !== $<HTMLInputElement>("acc-pass2").value) { msg("Les deux mots de passe ne sont pas identiques."); return; }
  busy = true; msg(mode === "login" ? "Connexion…" : "Création du compte…", true);
  const r = mode === "login" ? await login(name, pass) : await register(name, pass, localHasProgress() && $<HTMLInputElement>("acc-import").checked);
  busy = false;
  if (!r.ok) { msg(r.message ?? "Échec."); play("error"); return; }
  $<HTMLInputElement>("acc-pass").value = $<HTMLInputElement>("acc-pass2").value = "";
  play("confirm");
  render();
}

export function initAccountUi() {
  $("acc-tab-login").onclick = () => { setMode("login"); play("click"); };
  $("acc-tab-new").onclick = () => { setMode("new"); play("click"); };
  $("acc-form").addEventListener("submit", (e) => void submit(e));
  $("acc-logout").onclick = async () => { await logout(); play("back"); setMode("login"); render(); };
  onProfileChange(render);
  setMode("login");
  render();
  void refreshAccount();
}
