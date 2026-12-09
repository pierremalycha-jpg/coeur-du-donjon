// ─────────────────────────────────────────────────────────────
//  Le Refuge (roadmap 2.1) : l'écran entre les parties.
//  - Arbre des Ténèbres : ce que le Maître débloque (rang + Éclats).
//  - Maîtrises : la progression de chaque classe de héros.
//  - Contrats : les 3 objectifs du jour de chaque camp.
//  - Hauts faits : une fois pour toutes, certains cachés.
//  Grinche, le diablotin comptable du donjon, commente.
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, CLASSES, DM_RANKS, SPELLS, TALENTS, dmRankOf, type HeroClass } from "../../shared/constants";
import {
  ACHIEVEMENTS, CLASS_TITLES, DM_TREE, MASTERY, MASTERY_TITLE_LEVELS, BUY_ERROR, canBuy, dayOf, masteryOf, masteryXp, type TreeNode,
} from "../../shared/progression";
import { dailyContracts } from "../../shared/profile";
import { artPortrait } from "./art";
import { buy, isLoggedIn, onProfileChange, prof } from "./profile";
import { play } from "./sfx";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Tab = "tree" | "mastery" | "contracts" | "achievements";
let tab: Tab = "tree";
let busy = false;

/** Grinche, diablotin comptable : une remarque à chaque visite. */
const QUIPS = [
  "« Les Éclats ne poussent pas sur les stalactites. Enfin si, mais il faut casser des cœurs pour ça. »",
  "« Une Liche, c'est un investissement. Elle ne mange pas, ne dort pas, et terrorise le personnel. »",
  "« J'ai compté les héros tombés dans la trappe cette semaine. J'ai dû acheter un deuxième boulier. »",
  "« Le Seigneur de guerre ? Excellent pour le moral des troupes. Désastreux pour le budget pièges. »",
  "« On m'a demandé si la Reine araignée était sympathique. J'ai ri. Puis j'ai fermé la porte à clé. »",
  "« Un contrat est un contrat. Même signé avec du sang de gobelin. Surtout signé avec du sang de gobelin. »",
  "« Les héros appellent ça “le Refuge”. Moi j'appelle ça “la salle d'attente”. »",
];

function nodeIcon(n: TreeNode): string {
  if (n.kind === "power") return `<img src="/ui/powers/${n.ref}.png" alt="">`;
  if (n.kind === "doctrine") return `<img src="/ui/powers/${n.ref === "warlord" ? "warcry" : "raise"}.png" alt="">`;
  return "";   // boss : portrait dessiné à part
}

function renderTree(box: HTMLElement) {
  const p = prof(), rank = dmRankOf(p.dm.xp), R = DM_RANKS[rank], next = DM_RANKS[rank + 1];
  const pct = next ? (100 * (p.dm.xp - R.xp)) / (next.xp - R.xp) : 100;
  box.innerHTML = `<div class="rf-head"><div><b>${R.title}</b> <small>rang ${rank + 1}/${DM_RANKS.length}</small></div>`
    + `<small>${p.dm.xp} de renommée${next ? ` · « ${next.title} » à ${next.xp}` : " · rang maximal"}</small>`
    + `<div class="bar xp"><div style="width:${pct}%"></div></div></div>`
    + `<p class="rf-note">Chaque nœud demande un rang de Maître et des Éclats. Le Gardien, la doctrine Nécromant, Gel, Bourrasque et le pouvoir de ta doctrine sont acquis d'office.</p>`;
  const list = document.createElement("div");
  list.className = "rf-tree";
  for (const n of [...DM_TREE].sort((a, b) => a.rank - b.rank)) {
    const ok = canBuy(p, n.id), owned = p.unlocks.includes(n.id);
    const el = document.createElement("div");
    el.className = "rf-node" + (owned ? " owned" : ok === true ? " ready" : ok === "rank" || ok === "needs" ? " locked" : "");
    const fig = document.createElement("div");
    fig.className = "rf-fig";
    if (n.kind === "boss") fig.append(artPortrait(n.ref, 56, () => el.matches(":hover")));
    else fig.innerHTML = nodeIcon(n);
    const kind = n.kind === "boss" ? "Boss du cœur" : n.kind === "doctrine" ? "Doctrine" : `Pouvoir · ${SPELLS[n.ref as keyof typeof SPELLS]?.name ?? n.name}`;
    const txt = document.createElement("div");
    txt.className = "rf-txt";
    txt.innerHTML = `<b>${n.name}</b><small>${kind} · rang ${n.rank + 1} (${DM_RANKS[n.rank].title})</small><p>${n.desc}</p>`;
    const btn = document.createElement("button");
    btn.className = "rf-buy";
    if (owned) { btn.textContent = "Débloqué"; btn.disabled = true; }
    else {
      btn.innerHTML = `Débloquer <span class="cost"><i class="shard"></i>${n.cost}</span>`;
      btn.disabled = ok !== true;
      btn.title = ok === true ? "" : BUY_ERROR[ok];
      if (ok === "rank") btn.innerHTML = `Rang ${n.rank + 1} requis`;
      if (ok === "needs") btn.innerHTML = `Après : ${DM_TREE.find((x) => x.id === n.needs)?.name}`;
      btn.onclick = async () => {
        if (busy) return;
        busy = true;
        const r = await buy(n.id);
        busy = false;
        if (!r.ok) { play("error"); $("rf-msg").textContent = r.message ?? "Échec."; return; }
        play("talent");
        $("rf-msg").textContent = `${n.name} : débloqué ! Il t'attend dans le salon.`;
      };
    }
    el.append(fig, txt, btn);
    list.append(el);
  }
  box.append(list);
  // l'échelle des rangs : ce que chaque titre ouvre (talents de départ, nœuds de l'arbre)
  const ladder = document.createElement("details");
  ladder.className = "rf-ladder";
  ladder.innerHTML = `<summary>Les ${DM_RANKS.length} rangs du Maître</summary><ol>${DM_RANKS.map((r, i) => {
    const opens = [...r.unlock.map((id) => TALENTS[id].name), ...DM_TREE.filter((n) => n.rank === i).map((n) => n.name)];
    return `<li class="${i <= rank ? "got" : ""}"><b>${r.title}</b> <small>${r.xp}</small>${opens.length ? ` — ${opens.join(", ")}` : ""}</li>`;
  }).join("")}</ol>`;
  box.append(ladder);
}

function renderMastery(box: HTMLElement) {
  const p = prof();
  box.innerHTML = `<p class="rf-note">Chaque classe a sa maîtrise (niveaux 1 à ${MASTERY.max}), gagnée en la jouant : un titre aux niveaux ${MASTERY_TITLE_LEVELS.join(", ")} et des Éclats à chaque niveau. Les compétences alternatives arrivent bientôt.</p>`;
  const grid = document.createElement("div");
  grid.className = "rf-classes";
  for (const c of CLASS_IDS) {
    const s = p.classes[c], lvl = masteryOf(s.xp), lo = masteryXp(lvl), hi = masteryXp(lvl + 1);
    const pct = lvl >= MASTERY.max ? 100 : (100 * (s.xp - lo)) / (hi - lo);
    const el = document.createElement("div");
    el.className = "rf-class";
    el.append(artPortrait(c, 72, () => el.matches(":hover")));
    const txt = document.createElement("div");
    txt.innerHTML = `<b>${CLASSES[c].name}</b> <small>niveau ${lvl}/${MASTERY.max}</small>`
      + `<div class="bar xp mastery"><div style="width:${pct}%"></div></div>`
      + `<small>${s.games} partie${s.games > 1 ? "s" : ""}, ${s.wins} victoire${s.wins > 1 ? "s" : ""}${lvl < MASTERY.max ? ` · niveau ${lvl + 1} à ${hi}` : ""}</small>`
      + `<ul>${CLASS_TITLES[c as HeroClass].map((t, i) => `<li class="${lvl >= MASTERY_TITLE_LEVELS[i] ? "got" : ""}">${MASTERY_TITLE_LEVELS[i]} · ${t}</li>`).join("")}</ul>`;
    el.append(txt);
    grid.append(el);
  }
  box.append(grid);
}

function renderContracts(box: HTMLElement) {
  const p = prof(), day = dayOf();
  const side = (s: "hero" | "dm", title: string) => `<div class="rf-contracts"><h3>${title}</h3>${dailyContracts(p, day, s).map(({ def, n, done }) =>
    `<div class="rf-contract${done ? " done" : ""}"><span>${def.text}</span><small>${done ? "Rempli" : `${n} / ${def.goal}`} · <i class="shard"></i>${def.reward}</small>`
    + `<div class="bar xp"><div style="width:${(100 * n) / def.goal}%"></div></div></div>`).join("")}</div>`;
  box.innerHTML = `<p class="rf-note">Trois contrats par camp, les mêmes pour tout le monde aujourd'hui. Ils se renouvellent à minuit. La première partie du jour rapporte aussi un bonus.</p>`
    + side("hero", "Héros") + side("dm", "Maître du Donjon");
}

function renderAchievements(box: HTMLElement) {
  const p = prof(), got = new Set(p.achievements);
  box.innerHTML = `<p class="rf-note">${got.size} / ${ACHIEVEMENTS.length} hauts faits. Certains sont cachés : à toi de trouver comment.</p>`
    + `<div class="rf-achs">${ACHIEVEMENTS.map((a) => {
      const has = got.has(a.id), hide = a.hidden && !has;
      return `<div class="rf-ach${has ? " got" : ""}"><b>${hide ? "???" : a.name}</b><small>${hide ? "Haut fait caché." : a.desc}</small><small class="cost"><i class="shard"></i>${a.reward}</small></div>`;
    }).join("")}</div>`;
}

function render() {
  if (!$("refuge").classList.contains("show")) return;
  const p = prof();
  $("rf-shards").innerHTML = `<i class="shard"></i> ${p.shards} Éclats du cœur`;
  $("rf-where").textContent = isLoggedIn() ? "" : "Invité : progression gardée dans ce navigateur.";
  for (const t of ["tree", "mastery", "contracts", "achievements"] as Tab[]) {
    $(`rf-tab-${t}`).classList.toggle("on", t === tab);
    $(`rf-tab-${t}`).setAttribute("aria-selected", String(t === tab));
  }
  const box = $("rf-body");
  const scroll = box.scrollTop;
  box.replaceChildren();
  if (tab === "tree") renderTree(box);
  else if (tab === "mastery") renderMastery(box);
  else if (tab === "contracts") renderContracts(box);
  else renderAchievements(box);
  box.scrollTop = scroll;
}

export function openRefugeTab(t: Tab) { tab = t; render(); }
let openFn: () => void = () => {};
/** Ouvre le Refuge sur un onglet (les PNJ du village y mènent). */
export function showRefuge(t: Tab = tab) {
  tab = t;
  $("rf-quip").textContent = QUIPS[Math.floor(Math.random() * QUIPS.length)];
  $("rf-msg").textContent = "";
  openFn();
  render();
}
export function initRefuge(open: () => void) {
  openFn = open;
  $("btn-refuge").onclick = () => showRefuge();
  for (const t of ["tree", "mastery", "contracts", "achievements"] as Tab[]) $(`rf-tab-${t}`).onclick = () => { tab = t; $("rf-msg").textContent = ""; play("click"); render(); };
  onProfileChange(render);
}
