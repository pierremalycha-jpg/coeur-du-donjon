// ─────────────────────────────────────────────────────────────
//  Main du Maître du Donjon : un gantelet qui remplace le curseur.
//  Elle change de pose selon ce qu'elle fait (saisir, poser, lancer
//  un sort, gifler, traîner la carte) et porte l'objet tenu.
//  Purement visuel : c'est la scène qui décide de ce qui se passe.
// ─────────────────────────────────────────────────────────────
export type HandPose = "open" | "pinch" | "fist" | "slap" | "point" | "cast";
export type HandAct = "place" | "grab" | "slap" | "cancel" | "deny";

const SIZE = 92;
/** Point « actif » de chaque pose (bout des doigts), en fraction de l'image. */
const HOT: Record<HandPose, [number, number]> = {
  open: [0.16, 0.2], pinch: [0.22, 0.34], fist: [0.3, 0.4], slap: [0.3, 0.26], point: [0.19, 0.18], cast: [0.3, 0.3],
};
const POSES = Object.keys(HOT) as HandPose[];

export class Hand {
  private el = document.createElement("div");
  private inner = document.createElement("div");
  private held = document.createElement("div");
  private x = -200; private y = -200; private lx = -200;
  private tilt = 0;
  private on = false;
  private pose: HandPose = "open";
  private heldKey = "";
  private tempPose: HandPose | null = null;
  private tempUntil = 0;
  /** La souris survole un bouton de l'interface. */
  overUi = false;

  constructor() {
    this.el.id = "dm-hand";
    this.inner.className = "hand-in open";
    this.held.className = "hand-held";
    this.el.append(this.inner, this.held);
    document.body.append(this.el);
    for (const p of POSES) new Image().src = `/ui/hand/${p}.png`;   // préchargement
    window.addEventListener("pointermove", (e) => {
      this.x = e.clientX; this.y = e.clientY;
      this.overUi = !!(e.target as Element | null)?.closest?.("button, .slot, .perk, .bcard, input, label");
    }, { passive: true });
    window.addEventListener("pointerdown", () => this.el.classList.add("down"));
    window.addEventListener("pointerup", () => this.el.classList.remove("down"));
    document.addEventListener("pointerleave", () => { this.x = -200; this.y = -200; });
    this.inner.addEventListener("animationend", (e) => {
      if (e.animationName.startsWith("hand-act")) this.inner.classList.remove("act-place", "act-grab", "act-slap", "act-cancel", "act-deny");
    });
  }

  /** À appeler à chaque image : visibilité, pose, objet tenu, cible prête à être saisie. */
  frame(on: boolean, pose: HandPose, heldKey: string, makeIcon: (k: string) => HTMLElement, ready: boolean) {
    if (on !== this.on) {
      this.on = on;
      document.body.classList.toggle("hand-on", on);
    }
    if (!on) return;
    const now = performance.now();
    if (this.tempPose && now > this.tempUntil) this.tempPose = null;
    const shown = this.tempPose ?? pose;
    if (shown !== this.pose) {
      this.inner.classList.remove(this.pose);
      this.inner.classList.add(shown);
      this.pose = shown;
    }
    if (heldKey !== this.heldKey) {
      this.heldKey = heldKey;
      this.held.replaceChildren();
      if (heldKey) this.held.append(makeIcon(heldKey));
    }
    this.held.classList.toggle("show", !!heldKey && shown === "pinch");
    this.el.classList.toggle("ready", ready);
    // la main penche dans le sens du mouvement
    const vx = this.x - this.lx;
    this.lx = this.x;
    this.tilt += (Math.max(-16, Math.min(16, vx * 0.9)) - this.tilt) * 0.2;
    const [hx, hy] = HOT[shown];
    this.el.style.transformOrigin = `${hx * SIZE}px ${hy * SIZE}px`;
    this.el.style.transform = `translate3d(${this.x - hx * SIZE}px, ${this.y - hy * SIZE}px, 0) rotate(${this.tilt.toFixed(2)}deg)`;
    // l'objet pend au bout des doigts, un peu décalé pour rester lisible
    this.held.style.left = `${hx * SIZE - 32}px`;
    this.held.style.top = `${hy * SIZE - 6}px`;
  }

  /** Geste ponctuel : poser, saisir, gifler, lâcher, refuser. */
  act(a: HandAct) {
    if (!this.on) return;
    if (a === "slap") { this.tempPose = "slap"; this.tempUntil = performance.now() + 300; }
    if (a === "grab") { this.tempPose = "pinch"; this.tempUntil = performance.now() + 160; }
    if (a === "place" || a === "cancel") { this.tempPose = "open"; this.tempUntil = performance.now() + 170; }
    const c = this.inner.classList;
    c.remove("act-place", "act-grab", "act-slap", "act-cancel", "act-deny");
    void this.inner.offsetWidth;   // relance l'animation
    c.add(`act-${a}`);
  }
}
