// ─────────────────────────────────────────────────────────────
//  Conseils de première fois : une petite bulle en haut de l'écran,
//  la première fois qu'on rencontre quelque chose (premier levier,
//  premier point de compétence, mana pleine du Maître…). Chaque
//  conseil ne s'affiche qu'une fois par navigateur ; les réglages
//  permettent de les couper ou de les revoir.
// ─────────────────────────────────────────────────────────────
import { CHAINS, GAME, TILE } from "../../shared/constants";
import type { GameScene } from "./GameScene";
import { settings } from "./settings";
import { play } from "./sfx";

const KEY = "cdd-tips";
const SHOW_MS = 9000;

function loadSeen(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]")); } catch { return new Set(); }
}
const seen = loadSeen();
const queue: string[] = [];
const queued = new Set<string>();
let box: HTMLElement | null = null;
let hideT = 0, busy = false;

/** Conseils connus (id → texte). */
const TIPS: Record<string, string> = {
  // héros
  h_go: "Suivez la <b>boussole</b> jusqu'aux <b>3 leviers</b> : ils ouvrent la chambre du cœur. <kbd>G</kbd> marque un endroit pour l'équipe.",
  h_lever: `Restez près du levier pour l'actionner, puis encore ${CHAINS.time} s pour le <b>verrouiller</b> : sinon le Maître peut le saboter.`,
  h_picks: "Point de compétence ! Dépensez-le avec <kbd>Tab</kbd> au camp : salle d'entrée, levier actionné ou pendant la réapparition.",
  h_low: "Peu de vie : une <b>potion</b> au sol rend 50 PV. Esquivez (<kbd>Espace</kbd>) les coups annoncés en rouge.",
  h_down: "K.O. : vous revenez au <b>dernier levier actionné</b>. Profitez de l'attente pour dépenser vos points (<kbd>Tab</kbd>).",
  h_aim: "Une <b>mire rouge</b> au bord de l'écran : un tireur vous vise hors du champ. Esquivez ou mettez-vous à couvert.",
  // Maître
  d_prep: "Préparation : posez des <b>repaires</b> et des <b>pièges</b> (touches de la barre du bas) avant l'ouverture des portes. Ils restent en main : cliquez plusieurs fois.",
  d_go: "<kbd>Espace</kbd> : la caméra passe d'un héros à l'autre. <kbd>X</kbd> : au dernier événement. Un clic sur une ligne du fil y mène aussi.",
  d_full: "Mana pleine : elle ne monte plus. Dépensez-la (monstres, pièges, sorts) plutôt que de la perdre.",
  d_lever: `Un levier vient de tomber : il vous rend ${GAME.leverRefund * GAME.goldToMana} de mana. Ripostez près du prochain !`,
  d_shift: "Astuce : tenez <kbd>Maj</kbd> en cliquant pour garder une mimique, une meute ou un nid en main et en poser plusieurs.",
};

function save() { try { localStorage.setItem(KEY, JSON.stringify([...seen])); } catch { /* stockage plein ou interdit */ } }

function root() {
  if (!box) {
    box = document.createElement("div");
    box.id = "tip";
    box.setAttribute("role", "status");
    box.addEventListener("pointerdown", (e) => { e.stopPropagation(); hide(); });
    document.getElementById("hud")?.append(box);
  }
  return box;
}

function hide() {
  clearTimeout(hideT);
  box?.classList.remove("show");
  busy = false;
  window.setTimeout(next, 600);
}

function next() {
  if (busy) return;
  const id = queue.shift();
  if (!id) return;
  queued.delete(id);
  busy = true;
  const el = root();
  el.innerHTML = `<i>Conseil</i>${TIPS[id]}<small>clic pour fermer</small>`;
  void el.offsetWidth; el.classList.add("show");
  play("tick", undefined, 0.6);
  hideT = window.setTimeout(hide, SHOW_MS);
}

/** Affiche le conseil `id` s'il n'a jamais été vu (et que les conseils sont activés). */
export function tip(id: string) {
  if (!settings.tips || !TIPS[id] || seen.has(id) || queued.has(id)) return;
  seen.add(id); save();
  queue.push(id); queued.add(id);
  next();
}

/** Réglages : revoir tous les conseils. */
export function resetTips() { seen.clear(); save(); }

/** Fin de partie, retour au menu : on vide ce qui attendait. */
export function clearTips() { queue.length = 0; queued.clear(); clearTimeout(hideT); box?.classList.remove("show"); busy = false; }

/** Surveille l'état de la partie (deux fois par seconde) et déclenche les conseils au bon moment. */
export function installTips(scene: GameScene) {
  let leversDone = -1;
  window.setInterval(() => {
    const s = scene.state;
    if (!settings.tips || !s || document.body.dataset.screen !== "game") return;
    // deathmatch : ni leviers ni cœur, les conseils du donjon n'ont pas lieu d'être
    if (scene.arena) return;
    const me = s.players?.get(scene.me);
    if (scene.role === "hero" && me) {
      if (s.phase !== "run") return;
      tip("h_go");
      if (me.picks > 0) tip("h_picks");
      if (!me.alive) tip("h_down");
      else if (me.hp < me.maxHp * 0.35) tip("h_low");
      s.features?.forEach((f: any) => {
        if (f.kind === "lever" && f.v < 2 && Math.hypot(f.x - me.x, f.y - me.y) < 3 * TILE) tip("h_lever");
      });
    } else if (scene.role === "dm") {
      if (s.phase === "prep") tip("d_prep");
      if (s.phase !== "run") { leversDone = -1; return; }
      tip("d_go");
      if (s.mana >= s.manaMax - 0.5) tip("d_full");
      let n = 0;
      s.features?.forEach((f: any) => { if (f.kind === "lever" && f.v >= 2) n++; });
      if (leversDone >= 0 && n > leversDone) tip("d_lever");
      leversDone = n;
      if (s.timer < s.runTime - 120) tip("d_shift");
    }
  }, 500);
}
