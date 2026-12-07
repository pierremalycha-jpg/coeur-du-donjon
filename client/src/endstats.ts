// Statistiques de fin de partie : tableau des héros, fiche du Maître, durée et lieu.
// Le serveur envoie le message « stats » au moment où la partie se termine.
import { BIOMES, classOf, isBiome, type Biome } from "../../shared/constants";

export type HeroStats = {
  id: string; name: string; cls: string; lvl: number; bot: boolean;
  kills: number; dmg: number; heart: number; downs: number; heal: number; lairs: number; levers: number; chests: number; champs?: number;
};
export type DmStats = {
  name: string; lvl: number; kos: number; dmg: number; born: number; lairs: number; traps: number;
  gold: number; mana: number; lost: number; escaped: number; escapedMax: number;
  champs?: number; frozen?: number; thrown?: number; crateHits?: number;
};
export type EndStats = {
  time: number; biome: string; winner: string; why: string; heart: number;
  levers: number; leversOf: number; heroes: HeroStats[]; dm: DmStats | null;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fmt = (n: number) => n >= 10000 ? `${Math.round(n / 1000)} k` : n.toLocaleString("fr-FR");
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const plural = (n: number, one: string, many = one + "s") => `${n} ${n > 1 ? many : one}`;

/** Une distinction par héros au plus, la plus marquante d'abord. */
const TITLES: { k: keyof HeroStats; name: string; what: (n: number) => string; min: number; low?: boolean }[] = [
  { k: "heart", name: "Briseur de cœur", what: (n) => `${fmt(n)} dégâts au cœur`, min: 1 },
  { k: "kills", name: "Boucher", what: (n) => plural(n, "monstre") + " vaincu" + (n > 1 ? "s" : ""), min: 5 },
  { k: "heal", name: "Ange gardien", what: (n) => `${fmt(n)} PV soignés`, min: 30 },
  { k: "champs", name: "Tueur de champions", what: (n) => plural(n, "champion") + " abattu" + (n > 1 ? "s" : ""), min: 1 },
  { k: "lairs", name: "Démolisseur", what: (n) => plural(n, "repaire") + " détruit" + (n > 1 ? "s" : ""), min: 1 },
  { k: "levers", name: "Mécanicien", what: (n) => plural(n, "levier") + " actionné" + (n > 1 ? "s" : ""), min: 1 },
  { k: "chests", name: "Pilleur", what: (n) => plural(n, "coffre") + " ouvert" + (n > 1 ? "s" : ""), min: 1 },
  { k: "downs", name: "Increvable", what: () => "jamais tombé", min: 0, low: true },
];

function titlesFor(heroes: HeroStats[]) {
  const out = new Map<string, string>();
  if (heroes.length < 2) {
    // seul : on met en avant son meilleur fait d'armes, sans compétition
    const h = heroes[0];
    if (!h) return out;
    for (const t of TITLES) {
      const v = h[t.k] as number;
      if (t.low ? v === 0 : v >= t.min) { out.set(h.id, `<b>${t.name}</b> · ${t.what(v)}`); break; }
    }
    return out;
  }
  for (const t of TITLES) {
    const free = heroes.filter((h) => !out.has(h.id));
    if (!free.length) break;
    const vals = heroes.map((h) => h[t.k] as number);
    const best = t.low ? Math.min(...vals) : Math.max(...vals);
    if (t.low ? best !== 0 : best < t.min) continue;
    // titre unique : seulement si un seul héros détient le record
    const holders = heroes.filter((h) => h[t.k] === best);
    if (holders.length !== 1 || out.has(holders[0].id)) continue;
    out.set(holders[0].id, `<b>${t.name}</b> · ${t.what(best)}`);
  }
  return out;
}

export function renderEndStats(box: HTMLElement, st: EndStats | null, meId: string) {
  if (!st) { box.replaceChildren(); box.hidden = true; return; }
  box.hidden = false;
  const lieu = isBiome(st.biome) ? BIOMES[st.biome as Biome].name : "";
  const meta = [`<span>Durée ${clock(st.time)}</span>`];
  if (lieu) meta.push(`<span>${lieu}</span>`);
  meta.push(`<span>Cœur ${st.heart} %</span>`);
  if (st.leversOf) meta.push(`<span>Leviers ${st.levers}/${st.leversOf}</span>`);

  let html = `<div class="es-meta">${meta.join("")}</div>`;
  // courbe des PV du cœur (un point toutes les 10 s) : on voit d'un coup d'œil quand la partie a basculé
  const cv = (st as any).curve as number[] | undefined;
  if (cv && cv.length > 1) {
    const W = 320, Hh = 46, pts = cv.map((v, i) => `${((i / (cv.length - 1)) * W).toFixed(1)},${(Hh - (v / 100) * Hh).toFixed(1)}`).join(" ");
    html += `<div class="es-curve" title="PV du cœur au fil de la partie"><svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" width="100%" height="${Hh}">`
      + `<line x1="0" y1="${Hh / 2}" x2="${W}" y2="${Hh / 2}" stroke="rgba(255,255,255,.15)" stroke-dasharray="3 3"/>`
      + `<polyline points="${pts}" fill="none" stroke="#ff5060" stroke-width="2"/></svg><small>Cœur au fil de la partie</small></div>`;
  }
  // récit : les moments marquants, dans l'ordre (leviers, siège, Némésis, marées lâchées…)
  const story = (st as any).story as { t: number; k: string; text: string }[] | undefined;
  if (story?.length) {
    html += `<ol class="es-story">${story.map((e) => `<li class="k-${esc(e.k)}"><time>${clock(e.t)}</time> ${esc(e.text)}</li>`).join("")}</ol>`;
  }
  const H = st.heroes;
  if (H.length) {
    const showHeal = H.some((h) => h.heal > 0);
    const cols: { k: keyof HeroStats; label: string; tip: string; low?: boolean }[] = [
      { k: "kills", label: "Monstres", tip: "Monstres vaincus (dernier coup)" },
      { k: "dmg", label: "Dégâts", tip: "Dégâts infligés aux monstres et repaires" },
      { k: "heart", label: "Cœur", tip: "Dégâts infligés au cœur du donjon" },
      { k: "downs", label: "Morts", tip: "Fois où le héros est tombé", low: true },
    ];
    if (showHeal) cols.push({ k: "heal", label: "Soins", tip: "PV rendus aux alliés" });
    const best = new Map<string, number>();
    for (const c of cols) {
      const vals = H.map((h) => h[c.k] as number);
      // en or : le meilleur de la colonne, seulement s'il se détache (pas quand tout le monde est à égalité)
      const lo = Math.min(...vals), hi = Math.max(...vals);
      best.set(c.k, H.length > 1 && lo !== hi ? (c.low ? lo : hi) : NaN);
    }
    const titles = titlesFor(H);
    html += `<table class="es-heroes"><thead><tr><th>Héros</th>${cols.map((c) => `<th title="${c.tip}">${c.label}</th>`).join("")}</tr></thead><tbody>`;
    for (const h of [...H].sort((a, b) => b.dmg + 3 * b.heart - (a.dmg + 3 * a.heart))) {
      const t = titles.get(h.id);
      html += `<tr class="${h.id === meId ? "me" : ""}"><td><span class="es-name">${esc(h.name)}</span>`
        + `<small>${classOf(h.cls).name} · niv. ${h.lvl}${h.bot ? " · bot" : ""}</small>${t ? `<em>${t}</em>` : ""}</td>`
        + cols.map((c) => {
          const v = h[c.k] as number;
          const top = v === best.get(c.k) && (c.low || v > 0);
          return `<td class="${top ? "top" : ""}">${fmt(v)}</td>`;
        }).join("") + `</tr>`;
    }
    html += `</tbody></table>`;
  }
  const d = st.dm;
  if (d) {
    const facts: [number | string, string][] = [
      [d.kos, "héros mis K.O."],
      [d.born, d.born > 1 ? "monstres engendrés" : "monstre engendré"],
      [d.lairs, d.lairs > 1 ? "repaires posés" : "repaire posé"],
      [d.traps, d.traps > 1 ? "pièges posés" : "piège posé"],
    ];
    if (d.champs) facts.push([d.champs, d.champs > 1 ? "champions posés" : "champion posé"]);
    if (d.frozen) facts.push([d.frozen, d.frozen > 1 ? "héros gelés" : "héros gelé"]);
    if (d.thrown) facts.push([`${d.crateHits ?? 0}/${d.thrown}`, "caisses au but"]);
    if (d.escaped) facts.push([`${d.escaped}/${d.escapedMax}`, d.escaped > 1 ? "pillards évadés" : "pillard évadé"]);
    facts.push([fmt(d.dmg), "dégâts aux héros"]);
    html += `<div class="es-dm"><div class="es-dm-head"><span class="es-name">${esc(d.name)}</span><small>Maître du donjon · niv. ${d.lvl}</small></div>`
      + `<div class="es-facts">${facts.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>`
      + `<div class="es-spent">${fmt(d.gold)} or et ${fmt(d.mana)} mana dépensés · ${plural(d.lost, "monstre")} perdu${d.lost > 1 ? "s" : ""}</div></div>`;
  }
  box.innerHTML = html;
}
