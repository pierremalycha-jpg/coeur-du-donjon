// ─────────────────────────────────────────────────────────────
//  Vue isométrique du Maître.
//
//  Le jeu garde ses coordonnées « vue de dessus » partout (serveur,
//  logique, positions des objets). La projection se fait au moment du
//  rendu seulement : chaque objet du monde reçoit une matrice parente.
//   - « sol » (graphismes au sol, décalques, portées, télégraphes) :
//     la projection complète (rotation 45°, écrasement 1/2) ;
//   - « debout » (sprites, textes, barres de vie) : une simple
//     translation vers leur point projeté, l'image reste droite ;
//   - « pré » : objets déjà dessinés en isométrique (carte, murs),
//     posés directement dans l'espace projeté.
//  L'ordre d'affichage des objets debout suit la profondeur isométrique
//  (x + y), ce qui fait passer les monstres devant ou derrière les murs.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";

/**
 * Échelle de la projection : losanges 2:1 de 64 × 32 pour une tuile de 32.
 * Une tuile occupe à l'écran la même surface qu'en vue de dessus.
 */
export const S = 1;
/** Agrandissement des objets debout (sprites, barres) : à l'échelle des tuiles plus larges. */
export const U = 1.25;

export const iso = {
  /** Projection active (le Maître la voit ; héros et vue de dessus restent inchangés). */
  on: false,
};

/** Monde → espace projeté. */
export function toIso(x: number, y: number) { return { x: (x - y) * S, y: (x + y) * S * 0.5 }; }
/** Espace projeté → monde (au niveau du sol). */
export function fromIso(X: number, Y: number) {
  const a = X / S, b = (2 * Y) / S;   // a = x − y, b = x + y
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
/** Direction à l'écran (haut = −y) → direction dans le monde, longueur conservée. */
export function screenDirToWorld(sx: number, sy: number) {
  // un pas vers le haut de l'écran = (−1, −1) dans le monde ; vers la droite = (1, −1)
  const x = sx + 2 * sy, y = 2 * sy - sx, n = Math.hypot(x, y) || 1, l = Math.hypot(sx, sy);
  return { x: (x / n) * l, y: (y / n) * l };
}

type Kind = "flat" | "up" | "pre" | "screen";
type IsoObj = Phaser.GameObjects.GameObject & {
  x: number; y: number; depth: number; scrollFactorX: number;
  __iso?: Kind; __isoW?: boolean; __sk?: number; __k?: number; __gy?: number;
  renderWebGL?: (...a: any[]) => void;
};

const TM = Phaser.GameObjects.Components.TransformMatrix;
const FLAT = new TM(S, S * 0.5, -S, S * 0.5, 0, 0);
const UP = new TM(U, 0, 0, U, 0, 0);
const UP1 = new TM(1, 0, 0, 1, 0, 0);

/** Marque un objet : posé au sol, debout, ou déjà projeté (`sortKey` = x + y du monde pour l'ordre d'affichage). */
export function isoMark<T extends Phaser.GameObjects.GameObject>(o: T, kind: Kind, sortKey?: number): T {
  (o as unknown as IsoObj).__iso = kind;
  if (sortKey !== undefined) (o as unknown as IsoObj).__sk = sortKey;
  return o;
}

/**
 * Objet debout dont le y contient une hauteur (saut, lévitation, caisse en vol, texte qui monte) :
 * `groundY` est le y de son point au sol. En vue de dessus, rien ne change.
 */
export function isoLift<T extends Phaser.GameObjects.GameObject>(o: T, groundY: number): T {
  (o as unknown as IsoObj).__gy = groundY;
  return o;
}

/** Sorte d'un objet non marqué, devinée d'après ce qu'il est. */
function guess(o: any): Kind {
  if (o.scrollFactorX === 0) return "screen";
  if (o.type === "Graphics" || o.type === "RenderTexture" || o.type === "TileSprite" || o.type === "Ellipse") return "flat";
  if (o.type === "Image" || o.type === "Sprite") {
    if (o.originX === 0 && o.originY === 0) return "flat";               // tuiles calées sur la grille (eau, lave, herses)
    const k: string = o.texture?.key ?? "";
    if (k.startsWith("glow") && o.blendMode === Phaser.BlendModes.ADD) return "flat";   // halos de lumière au sol
  }
  return "up";
}
const kindOf = (o: IsoObj): Kind => (o.__iso ??= guess(o));

function wrap(o: IsoObj) {
  if (o.__isoW || typeof o.renderWebGL !== "function") return;
  o.__isoW = true;
  const orig = o.renderWebGL;
  o.renderWebGL = function (this: IsoObj, r: any, src: IsoObj, cam: any, parent?: any) {
    if (!iso.on || parent) return orig.call(this, r, src, cam, parent);
    const k = kindOf(src);
    if (k === "flat") return orig.call(this, r, src, cam, FLAT);
    if (k === "up") {
      // translation vers le point projeté ; les sprites grandissent autour de leur point d'ancrage, pas les textes
      // __gy : y au sol ; l'écart avec y est une hauteur, qui se voit droit vers le haut
      const gy = src.__gy ?? src.y, p = toIso(src.x, gy), m = (src as any).type === "Text" ? UP1 : UP, k2 = m.a;
      p.y -= (gy - src.y) * k2;
      m.e = p.x - src.x * k2; m.f = p.y - src.y * k2;
      return orig.call(this, r, src, cam, m);
    }
    return orig.call(this, r, src, cam, parent);
  };
}

/** Bande des objets « dans la scène » : leur ordre suit la profondeur isométrique. */
const BAND_LO = 5, BAND_HI = 50;

/**
 * Branche la projection sur une scène : chaque objet ajouté est enveloppé,
 * et le tri d'affichage passe par la profondeur isométrique quand elle est active.
 */
export function installIso(scene: Phaser.Scene) {
  const dl = scene.sys.displayList as any;
  for (const o of dl.list) wrap(o);
  scene.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, (o: IsoObj) => wrap(o));
  const plain = dl.sortByDepth;
  dl.sortByDepth = (a: IsoObj, b: IsoObj) => (iso.on ? (a.__k! - b.__k!) : plain(a, b));
  // clés de tri recalculées à chaque image (les monstres bougent), puis tri
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, () => {
    if (!iso.on) return;
    for (const o of dl.list as IsoObj[]) {
      const d = o.depth;
      if (d < BAND_LO || d >= BAND_HI) { o.__k = d; continue; }
      const k = kindOf(o);
      if (k === "flat" || k === "screen") o.__k = BAND_LO + d * 1e-3;   // décalques de la bande : sous les objets debout
      else {
        const sk = k === "pre" ? (o.__sk ?? 0) : o.x + (o.__gy ?? o.y);
        o.__k = BAND_LO + 1 + sk * 1e-4 + d * 1e-7;
      }
    }
    dl.queueDepthSort();
  });
}

// ── Caméra ───────────────────────────────────────────────────

/** Point du monde sous le pointeur (au niveau du sol). */
export function pointerWorld(p: Phaser.Input.Pointer, cam: Phaser.Cameras.Scene2D.Camera) {
  const v = p.positionToCamera(cam) as Phaser.Math.Vector2;
  return iso.on ? fromIso(v.x, v.y) : { x: v.x, y: v.y };
}

/** Centre la caméra sur un point du monde. */
export function camCenter(cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number) {
  const p = iso.on ? toIso(x, y) : { x, y };
  cam.centerOn(p.x, p.y);
}
/** Glisse la caméra vers un point du monde. */
export function camPan(cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number, ms: number) {
  const p = iso.on ? toIso(x, y) : { x, y };
  cam.pan(p.x, p.y, ms, "Sine.easeInOut", true);
}
/** Position à l'écran (pixels de la caméra) d'un point du monde. */
export function worldToScreen(cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number) {
  const p = iso.on ? toIso(x, y) : { x, y };
  const wv = cam.worldView;
  return { x: (p.x - wv.x) * cam.zoom, y: (p.y - wv.y) * cam.zoom };
}
/** Coins (monde) du champ de la caméra : un losange en isométrique. */
export function viewCorners(cam: Phaser.Cameras.Scene2D.Camera) {
  const wv = cam.worldView;
  const pts = [[wv.x, wv.y], [wv.right, wv.y], [wv.right, wv.bottom], [wv.x, wv.bottom]];
  return pts.map(([X, Y]) => (iso.on ? fromIso(X, Y) : { x: X, y: Y }));
}
/** Rectangle du monde qui contient tout le champ de la caméra (pour n'animer que ce qui se voit). */
export function viewBounds(cam: Phaser.Cameras.Scene2D.Camera) {
  if (!iso.on) return cam.worldView;
  const c = viewCorners(cam);
  const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return new Phaser.Geom.Rectangle(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
}
/** Le point du monde est-il dans le champ (avec une marge en pixels du monde) ? */
export function inView(cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number, m = 0) {
  const p = iso.on ? toIso(x, y) : { x, y };
  const wv = cam.worldView;
  return p.x > wv.x - m && p.x < wv.right + m && p.y > wv.y - m && p.y < wv.bottom + m;
}
/** Limites de la caméra pour une carte de W × H pixels. */
export function camBounds(cam: Phaser.Cameras.Scene2D.Camera, W: number, H: number) {
  if (!iso.on) { cam.setBounds(-200, -200, W + 400, H + 400); return; }
  cam.setBounds(-H * S - 200, -200, (W + H) * S + 400, (W + H) * S * 0.5 + 400);
}
/** Point du monde au centre de l'écran. */
export function viewCenter(cam: Phaser.Cameras.Scene2D.Camera) {
  const wv = cam.worldView;
  return iso.on ? fromIso(wv.centerX, wv.centerY) : { x: wv.centerX, y: wv.centerY };
}

/**
 * Distance entre le pointeur et un objet debout au point (x, y) du monde.
 * En isométrique, on vise l'image (le corps, `lift` pixels au-dessus des pieds), pas le sol :
 * la distance se mesure à l'écran, dans l'espace projeté.
 */
export function pickDist(p: Phaser.Input.Pointer, cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number, lift = 0) {
  const v = p.positionToCamera(cam) as Phaser.Math.Vector2;
  if (!iso.on) return Math.hypot(v.x - x, v.y - y);
  const q = toIso(x, y);
  return Math.hypot(v.x - q.x, v.y - (q.y - lift * U));
}
