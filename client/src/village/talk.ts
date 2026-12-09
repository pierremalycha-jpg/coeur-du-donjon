// ─────────────────────────────────────────────────────────────
//  Ce que disent les habitants du village et de l'antre.
//  Chaque PNJ « métier » ouvre un panneau du jeu (expéditions,
//  maîtrises, contrats, hauts faits, Arbre des Ténèbres, réglages) ;
//  les autres sont là pour l'ambiance… et pour quelques secrets.
//  Ton : Dungeon Keeper, en plus poli.
// ─────────────────────────────────────────────────────────────
import { CLASS_IDS, CLASSES, DM_RANKS, HERO_RENOWN, dmRankOf, heroRankOf, type HeroClass } from "../../../shared/constants";
import { ACHIEVEMENTS, DM_TREE, classTitle, dayOf, masteryOf } from "../../../shared/progression";
import { dailyContracts } from "../../../shared/profile";
import { LOOKS, type Look, type OpenGame } from "../../../shared/village";
import { isLoggedIn, prof, currentAccount } from "../profile";
import { say, type Choice, type Speaker } from "./dialog";
import { NPCS, type NpcId, type SpotId } from "./map";

export interface VillageHooks {
  host(pub: boolean): void;
  joinCode(): void;
  joinGame(id: string): void;
  solo(bots: number): void;
  refuge(tab: "tree" | "mastery" | "contracts" | "achievements"): void;
  howto(): void;
  settings(): void;
  account(): void;
  games(): OpenGame[];
  online(): number;
  connected(): boolean;
  look(): Look;
  setLook(l: Look): void;
  descend(): void;
  ascend(): void;
  /** Effet « tu vois double » (chopes en trop). */
  tipsy(): void;
  portrait(id: NpcId): HTMLCanvasElement | null;
  /** Un petit secret trouvé : compteur local, pour les clins d'œil des PNJ. */
  secret(id: string): void;
}

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const store = (k: string) => Number(localStorage.getItem(`cdd-v-${k}`) ?? 0);
const bump = (k: string) => { const n = store(k) + 1; localStorage.setItem(`cdd-v-${k}`, String(n)); return n; };

function who(id: NpcId, h: VillageHooks): Speaker {
  const n = NPCS.find((x) => x.id === id)!;
  return { name: n.name, role: n.role, portrait: h.portrait(id) };
}
const me = () => currentAccount()?.name ?? (localStorage.getItem("cdd-name") || "voyageur");
const heroTitle = () => HERO_RENOWN.titles[heroRankOf(prof().hero.xp)];
const dmTitle = () => DM_RANKS[dmRankOf(prof().dm.xp)].title;
const games = () => prof().hero.games + prof().dm.games;
function partOfDay() {
  const h = new Date().getHours();
  return h < 6 ? "nuit" : h < 12 ? "matin" : h < 18 ? "après-midi" : h < 22 ? "soir" : "nuit";
}

// ── Mère Bertille, l'aubergiste ──────────────────────────────
const RUMORS = [
  "On dit que le puits de la place fait des bruits la nuit. Des bruits de… comptabilité.",
  "Un héros a juré avoir tiré trois fois le même levier. Il l'a juste tiré trois fois, le pauvre.",
  "Les mimiques, c'est comme les belles-mères : ça a l'air d'un coffre jusqu'à ce que ça mord.",
  "Gaston dit qu'il a vu une liche faire ses courses au marché. Gaston dit beaucoup de choses.",
  "Paraît que le Maître du Donjon est quelqu'un d'ici. Moi je dis : regardez qui ne paie jamais sa tournée.",
  "Le mannequin de Maître Tape-Dur a demandé une augmentation. Il l'a eue : un deuxième seau sur la tête.",
  "Si un coffre te fait un clin d'œil, ne lui fais pas de clin d'œil en retour.",
  "Dame Ombeline garde des hauts faits cachés dans son musée. Même elle ne sait pas tous où ils sont.",
  "Les héros-bots ? Ils viennent de loin, ils ne parlent pas, mais ils laissent de bons pourboires.",
];
function innkeeper(h: VillageHooks) {
  const s = who("innkeeper", h), g = games();
  const hello = g === 0
    ? `Bienvenue au Chaudron Fêlé, ${me()} ! Première fois au village ? Ça se voit : tu as encore tes deux sourcils.`
    : g < 20 ? `Ah, ${me()} ! ${heroTitle()}, à ce qu'on raconte. Bon ${partOfDay()} à toi.`
    : `${me()} ! Ta chope t'attend. ${g} expéditions… Tu devrais avoir ton nom gravé sur un tabouret.`;
  const menu = (): Choice[] => [
    { label: isLoggedIn() ? "Le registre (mon compte)" : "Signer le registre (créer un compte)", hint: isLoggedIn() ? "" : "pour garder sa progression", run: () => h.account() },
    { label: "Des rumeurs ?", run: () => say(s, pick(RUMORS), menu()) },
    { label: "Une chope, s'il vous plaît", run: () => {
      const n = bump("chopes");
      if (n % 10 === 0) { h.tipsy(); h.secret("chopes"); say(s, `${n} chopes ! Tu… tu vois double ? Moi aussi je te vois double. Assieds-toi un peu, mon grand.`, menu()); }
      else say(s, pick(["Et une chope ! C'est la maison qui… non, c'est toi qui paies.", "Bière brune, brassée avec l'eau du puits. Elle a un petit goût de… cave.", "Tiens. Bois doucement, la dernière fois un guerrier a voulu se battre contre l'escalier."]), menu());
    } },
    { label: "Au revoir" },
  ];
  say(s, hello, menu());
}

// ── Sergente Brunehaut : les expéditions (héberger, rejoindre) ──
function sergeant(h: VillageHooks) {
  const s = who("sergeant", h);
  const list = h.games();
  const gameChoices: Choice[] = list.slice(0, 5).map((g) => ({
    label: `Rejoindre l'expédition de ${g.host}`,
    hint: `${g.heroes} héros · ${g.dm ? "Maître présent" : "pas encore de Maître"}`,
    run: () => h.joinGame(g.id),
  }));
  const open = list.length
    ? `${list.length === 1 ? "Une expédition attend" : `${list.length} expéditions attendent`} des volontaires. Alors, on s'engage ?`
    : h.connected() ? "Aucune expédition en partance. Tu montes la tienne ? Les autres la verront ici même." : "Le messager ne passe plus (serveur injoignable). Tu peux toujours rejoindre avec une invitation.";
  say(s, [games() === 0 ? "Halte ! Toi, là. Tu as l'air… vivant. C'est un bon début pour un aventurier." : `Toujours vivant, ${me()} ? Parfait, j'ai du travail.`, open], [
    ...gameChoices,
    { label: "Monter une expédition ouverte", hint: "visible au village", run: () => h.host(true), disabled: !h.connected() },
    { label: "Monter une expédition privée", hint: "sur invitation", run: () => h.host(false), disabled: !h.connected() },
    { label: "Rejoindre avec une invitation", run: () => h.joinCode() },
    { label: "Et si je veux jouer le méchant ?", run: () => say(s, "Le méchant ? Je n'en sais rien. Mais à ta place, je ne me pencherais pas trop au-dessus du puits."), },
    { label: "Plus tard" },
  ]);
}

// ── Maître Tape-Dur : maîtrises et apparence ─────────────────
const TIPS: Record<HeroClass, string> = {
  warrior: "Guerrier : le troisième coup d'un enchaînement fait mal. Très mal. Compte jusqu'à trois. Si tu sais compter.",
  ranger: "Rôdeuse : la distance, c'est la vie. Le corps-à-corps, c'est pour les gens qui aiment les bandages.",
  mage: "Mage : tes sorts traversent tout. Sauf ton propre manque d'armure. Reste derrière le guerrier.",
  priest: "Prêtre : un héros à terre, c'est un héros qui t'attend. Les morts ne se relèvent pas tout seuls. Enfin, pas chez nous.",
};
const LOOK_NAMES: Record<Look, string> = { warrior: "Guerrier", ranger: "Rôdeuse", mage: "Mage", priest: "Prêtre", necro: "Nécromancien (louche)" };
function armsmaster(h: VillageHooks) {
  const s = who("armsmaster", h), p = prof();
  const best = [...CLASS_IDS].sort((a, b) => (p.classes[b]?.xp ?? 0) - (p.classes[a]?.xp ?? 0))[0];
  const lvl = masteryOf(p.classes[best]?.xp ?? 0);
  const t = classTitle(best, lvl);
  const hello = lvl <= 1 ? "Garde haute ! Coude droit ! Non, l'AUTRE droit. On a du pain sur la planche, toi et moi."
    : `${CLASSES[best].name} de niveau ${lvl}${t ? `, « ${t} »` : ""}. Pas mal. Pas bien non plus. Pas mal.`;
  say(s, hello, [
    { label: "Mes maîtrises de classe", run: () => h.refuge("mastery") },
    { label: "Changer d'allure", hint: `actuellement : ${LOOK_NAMES[h.look()]}`, run: () => say(s, "Choisis ta tenue. Le fer, ça ne fait pas le héros. Mais ça aide à ne pas mourir.", LOOKS.map((l) => ({
      label: LOOK_NAMES[l],
      disabled: l === "necro" && dmRankOf(p.dm.xp) < 1,
      hint: l === "necro" && dmRankOf(p.dm.xp) < 1 ? "il faut un rang de Maître" : l === h.look() ? "porté" : "",
      run: () => { h.setLook(l); say(s, l === "necro" ? "…Je ne vais pas poser de questions. Je ne veux PAS savoir." : "Ça te va bien. Enfin, mieux que la dernière fois."); },
    }))) },
    { label: "Un conseil ?", run: () => say(s, TIPS[pick(CLASS_IDS)]) },
    { label: "Rompez" },
  ]);
}

// ── Firmin, le crieur : les contrats du jour ─────────────────
function crier(h: VillageHooks) {
  const s = who("crier", h), p = prof(), day = dayOf();
  const all = [...dailyContracts(p, day, "hero"), ...dailyContracts(p, day, "dm")];
  const left = all.filter((c) => !c.done);
  const ann = left.length
    ? `Oyez, oyez ! Aujourd'hui, le village récompense qui saura : ${left.slice(0, 2).map((c) => c.def.text.toLowerCase()).join(", et ")}${left.length > 2 ? ", et d'autres encore" : ""} !`
    : "Oyez ! Tous les contrats du jour sont remplis ! Revenez demain, ou… restez, j'aime le public.";
  say(s, [ann, pick([
    "Les contrats se renouvellent à minuit. Moi aussi. Enfin, je dors.",
    "On m'a payé pour crier. Personne n'a dit combien de temps. OYEZ !",
    `Dernières nouvelles : ${me()} a déjà ${p.achievements.length} haut${p.achievements.length > 1 ? "s" : ""} fait${p.achievements.length > 1 ? "s" : ""} ! Applaudissez ! …Bon.`,
  ])], [
    { label: "Voir les contrats", run: () => h.refuge("contracts") },
    { label: "Merci, Firmin" },
  ]);
}

// ── Dame Ombeline : le musée des Hauts Faits ─────────────────
function curator(h: VillageHooks) {
  const s = who("curator", h), p = prof();
  const n = p.achievements.length, tot = ACHIEVEMENTS.length, hid = ACHIEVEMENTS.filter((a) => a.hidden && !p.achievements.includes(a.id)).length;
  const hello = n === 0 ? "Bienvenue au musée. Votre vitrine est… comment dire… d'une sobriété remarquable."
    : n < tot / 2 ? `${n} hauts faits sur ${tot}. Une collection qui se construit. Ne touchez pas aux vitrines, je viens de les épousseter.`
    : `${n} sur ${tot} ! On parlera de vous dans les manuels. En note de bas de page, mais tout de même.`;
  say(s, hello, [
    { label: "Visiter le musée (hauts faits)", run: () => h.refuge("achievements") },
    { label: "Et les hauts faits cachés ?", run: () => say(s, hid
      ? pick([
        `Il vous en reste ${hid} de cachés. Un indice ? Certains Maîtres gagnent sans le moindre piège. Les fous.`,
        `${hid} secrets dorment encore ici. Un indice : on raconte qu'un héros est tombé si souvent qu'on lui a donné un titre.`,
        `${hid}. Un indice : un Maître habile fait parfois chuter les héros… de haut.`,
      ])
      : "Vous les avez tous trouvés. J'en suis presque vexée.") },
    { label: "Au revoir, madame" },
  ]);
}

// ── Maître Aldric, l'érudit : aide et réglages ───────────────
function scholar(h: VillageHooks) {
  const s = who("scholar", h);
  const mishear = pick(["Hein ? Un donjon ? Un JAMBON ? Ah, un donjon. Oui, j'ai écrit un livre là-dessus.", "Parlez plus fort, jeune gens ! J'ai passé quarante ans à côté d'une salle de pièges à pointes.", "Bonjour bonjour ! Vous venez pour la leçon ? Ou pour la soupe ? La leçon est meilleure. La soupe aussi."]);
  say(s, mishear, [
    { label: "Comment on joue ?", run: () => h.howto() },
    { label: "Régler le monde (options)", run: () => h.settings() },
    { label: "Racontez-moi le donjon", run: () => say(s, [
      "Sous chaque village tranquille dort un donjon. Sous celui-ci… eh bien. Disons qu'il ne dort pas beaucoup.",
      "Au fond bat un Cœur. Les héros veulent le briser, le Maître veut le défendre. Et les villageois veulent juste qu'on arrête de faire du bruit après minuit.",
      "Le reste, c'est de la comptabilité. Demandez au diablotin. …Quel diablotin ? Je n'ai rien dit.",
    ]) },
    { label: "Au revoir, maître" },
  ]);
}

// ── Gaston, l'habitant ───────────────────────────────────────
function oldman(h: VillageHooks) {
  const s = who("oldman", h);
  say(s, pick([
    "Moi j'te dis qu'y a un diablotin qui sort du puits la nuit. Avec des lunettes. Et un registre.",
    "J'ai été héros, dans le temps. J'ai pris une flèche dans le genou. Puis dans l'autre. Puis j'ai arrêté.",
    "Le feu de camp, c'est moi qui l'entretiens. Personne m'a demandé. J'aime bien les flammes.",
    "Tu sais pourquoi le panneau du sud indique le donjon à trois lieues ? Parce que personne veut savoir qu'il est en dessous.",
    `${games() > 30 ? "Toi, je t'ai vu passer souvent. T'as l'air fatigué. Fais une pause, va donc caresser l'étang." : "Nouveau ? Va voir la Sergente sous sa tente. Ou la Mère Bertille, sa soupe guérit tout. Sauf la soupe."}`,
  ]));
}

// ── Grinche, au fond du puits ─────────────────────────────────
const GRINCHE = [
  "Les Éclats ne poussent pas sur les stalactites. Enfin si, mais il faut casser des cœurs pour ça.",
  "Une Liche, c'est un investissement. Elle ne mange pas, ne dort pas, et terrorise le personnel.",
  "J'ai compté les héros tombés dans la trappe cette semaine. J'ai dû acheter un deuxième boulier.",
  "Les héros appellent ça « le Refuge ». Moi j'appelle ça « la salle d'attente ».",
  "Le village du dessus ? Excellents voisins. Ils ne posent jamais de questions sur les cris.",
];
function grinche(h: VillageHooks) {
  const s = who("grinche", h), p = prof();
  const first = !store("grinche");
  bump("grinche");
  const owned = DM_TREE.filter((n) => p.unlocks.includes(n.id)).length;
  say(s, first ? [
    "Ah ! Un visiteur. Par le puits, en plus. Personne ne passe par le puits. Sauf le personnel. Et toi, apparemment.",
    "Grinche, comptable du donjon. Je tiens les comptes du Maître : sa renommée, ses Éclats du cœur, ce qu'il peut s'offrir.",
    "Tu veux jouer le méchant ? Assieds-toi sur le trône. Tu veux du pouvoir ? Parle à l'Arbre. Tu veux un reçu ? Moi.",
  ] : `${dmTitle()}, ${p.shards} Éclats en caisse, ${owned}/${DM_TREE.length} branches de l'Arbre. ${pick(GRINCHE)}`, [
    { label: "L'Arbre des Ténèbres (déblocages)", run: () => h.refuge("tree") },
    { label: "Mes comptes", run: () => say(s, `Rang : ${dmTitle()} (${p.dm.xp} de renommée). Éclats du cœur : ${p.shards}. Parties de Maître : ${p.dm.games}, dont ${p.dm.wins} victoires. ${p.dm.games ? `Taux de réussite : ${Math.round((100 * p.dm.wins) / p.dm.games)} %. ${p.dm.wins * 2 > p.dm.games ? "Rentable." : "On en reparlera."}` : "Le registre est vierge. Ça me donne des frissons."}`) },
    { label: "C'est vrai, ce qu'on dit sur le village ?", run: () => say(s, "Qu'il est bâti sur le donjon ? Pure calomnie. C'est le donjon qui est bâti sous le village. Nuance juridique.") },
    { label: "Je remonte" },
  ]);
}

// ── Points d'intérêt ─────────────────────────────────────────
const NARR: Speaker = { name: "" };
export function useSpot(id: SpotId, h: VillageHooks) {
  if (id === "well") {
    const n = store("well");
    return say({ name: "Le puits" }, n ? "Le seau t'attend. Il a l'air de savoir où il va." : "Un vieux puits. Tout au fond, une lueur violette… et un bruit de boulier ?", [
      { label: "Descendre dans le seau", run: () => { bump("well"); h.descend(); } },
      { label: "Jeter une pièce", run: () => say(NARR, pick(["Plouf. Quelqu'un, en bas, dit « merci ».", "La pièce ne fait aucun bruit. Puis, très loin : « …reçu. »", "Elle remonte. Avec un reçu."])) },
      { label: "Laisser le puits tranquille" },
    ]);
  }
  if (id === "rope") return say({ name: "La corde" }, "La corde du seau pend dans la lumière du puits.", [{ label: "Remonter au village", run: () => h.ascend() }, { label: "Rester en bas" }]);
  if (id === "throne") {
    return say({ name: "Le trône" }, "Un trône froid, taillé pour quelqu'un qui aime regarder les héros échouer. Il est à ta taille.", [
      { label: "S'asseoir : partie solo contre 3 héros-bots", run: () => h.solo(3), disabled: !h.connected() },
      { label: "Contre 2 héros-bots (plus doux)", run: () => h.solo(2), disabled: !h.connected() },
      { label: "Contre 4 héros-bots (pour les cruels)", run: () => h.solo(4), disabled: !h.connected() },
      { label: "Pas aujourd'hui" },
    ]);
  }
  if (id === "tree") return say({ name: "L'Arbre des Ténèbres" }, "Les branches murmurent ton rang, et le prix de chaque pouvoir. Les cristaux pulsent quand tu as de quoi payer.", [{ label: "Écouter l'Arbre (déblocages)", run: () => h.refuge("tree") }, { label: "S'éloigner" }]);
  if (id === "heart") return say(NARR, pick(["Le Cœur du donjon bat lentement. Il bat pour toi. Enfin, pour le donjon.", "Tu poses la main sur le Cœur. Il est tiède. Il a l'air de te reconnaître.", "Boum. Boum. Quelque part, un héros frissonne sans savoir pourquoi."]));
  if (id === "sign") return say({ name: "Le panneau" }, "« Donjon du Cœur → 3 lieues ». En dessous, gratté au couteau : « ou juste sous vos pieds ».");
  if (id === "dummy") {
    const n = bump("dummy");
    if (n === 50) { h.secret("dummy"); return say(who("armsmaster", h), "CINQUANTE coups ! Le mannequin a posé sa démission. Bon, je vais devoir t'en trouver un autre. Il s'appelle aussi Bernard."); }
    return say(NARR, n % 10 === 0 ? `Pof. (${n} coups. Le mannequin te regarde avec reproche.)` : pick(["Pof.", "Paf !", "Le seau sur sa tête sonne comme une cloche.", "Le mannequin encaisse. Il a l'habitude."]));
  }
  if (id === "pond") {
    const n = bump("pond");
    if (n === 7) { h.secret("pond"); return say(NARR, "Tu jettes un caillou. Une main squelettique sort de l'eau, te le rend, et replonge. Tu décides de ne jamais en parler."); }
    return say(NARR, pick(["L'étang reflète les lanternes du village. C'est calme. Presque trop.", "Une grenouille te dévisage. Elle a vu des choses.", "Plouf. Des ronds dans l'eau. Tu te sens mieux."]));
  }
}

export function talkTo(id: NpcId, h: VillageHooks) {
  ({ innkeeper, sergeant, armsmaster, crier, curator, scholar, oldman, grinche } as Record<NpcId, (h: VillageHooks) => void>)[id](h);
}

/** Bulle d'ambiance au-dessus d'un PNJ quand on passe près de lui. */
export const BARKS: Record<NpcId, string[]> = {
  innkeeper: ["Soupe du jour : la même qu'hier !", "Entrez, il fait meilleur dedans !", "Qui a encore laissé une hache dans le tonneau ?"],
  sergeant: ["On recrute !", "Garde-à-vous !", "Expédition au départ !"],
  armsmaster: ["Un, deux ! Un, deux !", "Plus haut, le bouclier !", "Le mannequin ne se défend pas. Toi si."],
  crier: ["Oyez, oyez !", "Contrats du jour !", "Dernières nouvelles !"],
  curator: ["Ne touchez pas les vitrines.", "Silence, c'est un musée.", "Les hauts faits, c'est par ici."],
  scholar: ["Hmm ? Quoi ?", "Où ai-je mis mes lunettes…", "Fascinant. Absolument fascinant."],
  oldman: ["Hé, toi !", "Y fait frais, hein ?", "Le puits… le puits !"],
  grinche: ["Douze… treize… QUI m'a fait perdre le compte ?", "Les comptes sont faux. Encore.", "Un client !"],
};
