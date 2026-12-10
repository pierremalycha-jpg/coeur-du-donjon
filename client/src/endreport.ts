// ─────────────────────────────────────────────────────────────
//  Écran de fin : ce que la partie a rapporté (roadmap 1.3 et 2.x).
//  Renommée et titre, maîtrise de la classe, Éclats du cœur ligne à
//  ligne, contrats remplis, hauts faits, déblocages devenus possibles.
//  Le même affichage sert au compte (profil envoyé par le serveur) et
//  à l'invité (profil calculé dans le navigateur).
// ─────────────────────────────────────────────────────────────
import { DM_RANKS, HERO_RENOWN, RENOWN, TALENTS, dmRankOf, heroRankOf, legendaryCount } from "../../shared/constants";
import { type GameResult, type Profile, type SettleReport } from "../../shared/profile";
import { CLASS_TITLES, DM_TREE, MASTERY, MASTERY_TITLE_LEVELS, achievementOf, classTitle, contractOf, masteryOf, masteryXp } from "../../shared/progression";
import { CLASSES, type HeroClass } from "../../shared/constants";
import { play } from "./sfx";

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Une barre qui part de `from` % et se remplit jusqu'à `to` % une fois l'écran posé. */
function bar(from: number, to: number, cls = "") {
  return `<div class="bar xp ${cls}" data-to="${Math.max(0, Math.min(100, to))}"><div style="width:${Math.max(0, Math.min(100, from))}%"></div></div>`;
}

export function renderEndReport(box: HTMLElement, r: GameResult, before: Profile, after: Profile, rep: SettleReport, guest: boolean) {
  const parts: string[] = [];
  const st = r.stats;
  if (r.role === "dm") {
    const r0 = dmRankOf(before.dm.xp), r1 = dmRankOf(after.dm.xp), R = DM_RANKS[r1], next = DM_RANKS[r1 + 1];
    const pct = (xp: number) => (next ? (100 * (xp - R.xp)) / (next.xp - R.xp) : 100);
    const why = [`partie +${RENOWN.base}`, `niveau ${st.lvl ?? 1} +${RENOWN.perLevel * ((st.lvl ?? 1) - 1)}`, `${st.kos ?? 0} K.O. +${RENOWN.perKo * Math.min(st.kos ?? 0, 20)}`];
    if (r.won) why.push(`victoire +${RENOWN.win}`);
    parts.push(`<b>Renommée +${rep.renown}</b><small>${why.join(" · ")}</small>`,
      bar(r1 > r0 ? 0 : pct(before.dm.xp), pct(after.dm.xp)),
      `<span>${R.title} — rang ${r1 + 1}/${DM_RANKS.length}</span>`,
      next ? `<span class="step">Encore ${next.xp - after.dm.xp} de renommée pour « ${next.title} »</span>` : `<span class="step">Rang maximal atteint.</span>`);
    if (r1 > r0) {
      const talents = DM_RANKS.slice(r0 + 1, r1 + 1).flatMap((x) => x.unlock).map((id) => TALENTS[id].name);
      const nodes = DM_TREE.filter((n) => n.rank > r0 && n.rank <= r1).map((n) => n.name);
      parts.push(`<span class="rankup">Nouveau titre : ${R.title} !</span>`);
      if (talents.length) parts.push(`<span class="step good">Talents de départ débloqués : ${talents.join(", ")}.</span>`);
      if (nodes.length) parts.push(`<span class="step good">Dans l'Arbre des Ténèbres : ${nodes.join(", ")} (Refuge).</span>`);
    }
  } else {
    const H = HERO_RENOWN, r0 = heroRankOf(before.hero.xp), r1 = heroRankOf(after.hero.xp), next = H.ranks[r1 + 1];
    const pct = (xp: number) => (next ? (100 * (xp - H.ranks[r1])) / (next - H.ranks[r1]) : 100);
    const why = [`partie +${H.base}`];
    if (st.levers) why.push(`${plural(st.levers, "levier")} +${H.perLever * st.levers}`);
    if (st.kills) why.push(`${st.kills} monstres +${Math.round(H.perKill * Math.min(st.kills, H.maxKills))}`);
    if (st.heart) why.push(`cœur +${Math.round(H.perHeart * st.heart)}`);
    if (r.won) why.push(`victoire +${H.win}`);
    parts.push(`<b>Renommée +${rep.renown}</b><small>${why.join(" · ")}</small>`,
      bar(r1 > r0 ? 0 : pct(before.hero.xp), pct(after.hero.xp)),
      `<span style="color:${H.colors[r1]}">${H.titles[r1]}</span>`,
      next ? `<span class="step">Encore ${next - after.hero.xp} de renommée pour « ${H.titles[r1 + 1]} »</span>` : `<span class="step">Rang maximal atteint.</span>`);
    if (r1 > r0) parts.push(`<span class="rankup">Nouveau titre : ${H.titles[r1]} !${legendaryCount(r1) > legendaryCount(r0) ? " Un nouveau légendaire de chaque sorte rejoint la réserve." : ""}</span>`);
    // Maîtrise de la classe jouée
    const m = rep.mastery;
    if (m) {
      const c = m.cls as HeroClass, xp = after.classes[c].xp, lvl = m.to;
      const lo = masteryXp(lvl), hi = masteryXp(lvl + 1);
      const pctM = (x: number) => (lvl >= MASTERY.max ? 100 : (100 * (x - lo)) / (hi - lo));
      const nextTitle = MASTERY_TITLE_LEVELS.findIndex((l) => l > lvl);
      parts.push(`<span class="mastery">Maîtrise ${CLASSES[c].name} : niveau ${lvl}${m.to > m.from ? ` <em>(+${m.to - m.from})</em>` : ""}</span>`,
        bar(m.to > m.from ? 0 : pctM(before.classes[c].xp), pctM(xp), "mastery"));
      const t = classTitle(c, lvl);
      if (m.to > m.from && t && classTitle(c, m.from) !== t) parts.push(`<span class="rankup">Titre de classe : ${t} !</span>`);
      else if (nextTitle >= 0) parts.push(`<span class="step">Titre « ${CLASS_TITLES[c][nextTitle]} » au niveau ${MASTERY_TITLE_LEVELS[nextTitle]}</span>`);
    }
  }
  // Éclats du cœur
  if (rep.shardsTotal) {
    parts.push(`<div class="shards"><b><i class="shard"></i> +${rep.shardsTotal} Éclats du cœur</b>`
      + `<small class="shard-why">${rep.shards.map((s) => `${s.label} +${s.v}`).join(" · ")}</small>`
      + `<span class="step">${after.shards} Éclats en réserve : à dépenser au Refuge.</span></div>`);
  }
  for (const id of rep.contracts) parts.push(`<span class="step good">Contrat rempli : ${contractOf(id)?.text}</span>`);
  for (const id of rep.achievements) parts.push(`<span class="ach">Haut fait : <b>${achievementOf(id)?.name}</b> — ${achievementOf(id)?.desc}</span>`);
  if (guest) parts.push(`<span class="step guest">Progression gardée dans ce navigateur : crée un compte (menu principal) pour la garder sur le serveur.</span>`);
  box.innerHTML = parts.join("");
  // les barres se remplissent une fois l'écran de fin posé
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const b of box.querySelectorAll<HTMLElement>(".bar[data-to]")) (b.firstElementChild as HTMLElement).style.width = `${b.dataset.to}%`;
  }));
  const up = r.role === "dm" ? (rep.dmRank && rep.dmRank.to > rep.dmRank.from) : heroRankOf(after.hero.xp) > heroRankOf(before.hero.xp) || (rep.mastery && rep.mastery.to > rep.mastery.from);
  if (up) window.setTimeout(() => play(r.role === "dm" ? "dmlvl" : "lvl"), 1400);
  if (rep.achievements.length) window.setTimeout(() => play("rare"), 2200);
}
export { masteryOf };
