// ── Portrait du héros façon Doom (11/12) ──────────────────────────────────────
// Pierre : « le portrait du joueur que l'on incarne, avec des réactions à la Doom ». Un buste PixelLab par classe
// (public/art/face/<classe>.png : une planche de 8 expressions de 48 × 48) affiché à gauche de l'orbe de vie.
// Le visage regarde à gauche et à droite au repos, grimace sous les coups (cri de stupeur pour un gros coup),
// sourit après un ennemi achevé, un niveau ou un objet, hurle en lançant sa compétence ou en enchaînant les
// victimes, se couvre de sang sous 35 % de PV et s'éteint au K.O.

export const FACE_STATES = ["idle", "side", "pain", "ouch", "grin", "rage", "dead", "hurt"] as const;
export type FaceState = (typeof FACE_STATES)[number];
/** Réactions déclenchées par le jeu, de la moins à la plus prioritaire. */
type Reaction = "grin" | "rage" | "pain" | "ouch";
const PRIO: Record<Reaction, number> = { grin: 1, rage: 2, pain: 3, ouch: 4 };

const CELL = 48;          // taille d'une expression dans la planche (px)
const SCALE = 2;          // affichage net, sans flou (entier)

let root: HTMLDivElement | null = null;
let pic: HTMLDivElement | null = null;
let cls = "";
let react: Reaction | null = null;
let reactUntil = 0;
let glanceUntil = 0, glanceFlip = false, nextGlance = 0;
let kills: number[] = [];
let shown = "";

/** Crée le cadre du portrait au début du HUD du héros. */
export function installFace(host: HTMLElement) {
  root = document.createElement("div");
  root.id = "hh-face";
  root.innerHTML = `<div class="face-pic"></div><i class="face-flash"></i>`;
  pic = root.querySelector(".face-pic");
  root.style.setProperty("--face", `${CELL * SCALE}px`);
  host.prepend(root);
}

/** Lance une réaction ; une réaction plus faible n'interrompt pas une plus forte encore en cours. */
export function faceReact(r: Reaction, ms: number) {
  const now = performance.now();
  if (react && now < reactUntil && PRIO[react] > PRIO[r]) return;
  react = r; reactUntil = now + ms;
  if (r === "pain" || r === "ouch") flash(r === "ouch");
}

function flash(big: boolean) {
  if (!root) return;
  root.classList.remove("hit", "big"); void root.offsetWidth;
  root.classList.add("hit"); root.classList.toggle("big", big);
}

/**
 * Événements du serveur (« fx ») qui font réagir le visage : coup reçu, ennemi achevé par nous,
 * compétence, niveau, objet ramassé ou équipé.
 */
export function faceFx(m: any, myId: string | undefined, me: any) {
  if (!myId || me?.role !== "hero") return;
  const now = performance.now();
  switch (m.t) {
    case "hurt":
      if (m.id !== myId) return;
      // un coup qui emporte plus d'un cinquième de la vie : stupeur, sinon grimace
      faceReact(m.v >= (me.maxHp || 100) * 0.2 ? "ouch" : "pain", m.v >= (me.maxHp || 100) * 0.2 ? 850 : 480);
      return;
    case "die":
      if (m.o !== myId) return;
      kills = kills.filter((t) => now - t < 3500);
      kills.push(now);
      // trois victimes d'affilée : cri de guerre ; sinon sourire carnassier
      if (kills.length >= 3) faceReact("rage", 1300);
      else faceReact("grin", 1100);
      return;
    case "skill":
      if (m.id === myId) faceReact("rage", 750);
      return;
    case "lvl": case "equip":
      if (m.id === myId) faceReact("grin", 1600);
      return;
    case "item":
      if (m.id === myId) faceReact("grin", 1400);
      return;
  }
}

/** À appeler souvent (chaque image de rendu suffit) : choisit l'expression à montrer. */
export function updateFace(me: any) {
  if (!root || !pic) return;
  const hero = me?.role === "hero";
  root.hidden = !hero;
  if (!hero) return;
  if (me.cls !== cls) {
    cls = me.cls;
    pic.style.backgroundImage = `url(/art/face/${cls}.png)`;
  }
  const now = performance.now();
  let st: FaceState, flip = false;
  if (!me.alive) { st = "dead"; react = null; }
  else if (react && now < reactUntil) st = react;
  else {
    react = null;
    // coup d'œil à gauche ou à droite de temps en temps, comme dans Doom
    if (now > nextGlance) {
      glanceFlip = Math.random() < 0.5;
      glanceUntil = now + 500 + Math.random() * 500;
      nextGlance = glanceUntil + 1400 + Math.random() * 2600;
    }
    const low = me.hp < me.maxHp * 0.35;
    if (now < glanceUntil && !low) { st = "side"; flip = glanceFlip; }
    else st = low ? "hurt" : "idle";
  }
  const key = `${st}|${flip}`;
  if (key === shown) return;
  shown = key;
  pic.style.backgroundPosition = `${-FACE_STATES.indexOf(st) * CELL * SCALE}px 0`;
  pic.classList.toggle("flip", flip);
  root.dataset.face = st;
}
