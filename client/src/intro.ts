// ─────────────────────────────────────────────────────────────
//  Intro du studio « La Brochette production » (images PixelLab) :
//  le gril monte dans la nuit, braises animées ; la pique glisse
//  au-dessus ; viande, poivron, oignon, tomate et champignon tombent
//  un par un et s'embrochent ; le feu prend (flammes, fumée), la
//  brochette tourne en grillant, un éclat de lumière la parcourt et
//  le nom du studio s'imprime. ~5,5 s, passable d'un clic ou d'une touche.
// ─────────────────────────────────────────────────────────────
import { play, unlockAudio } from "./sfx";

const W = 320, H = 180;
interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; kind: "fire" | "smoke" | "spark" }

// skewer.png : ligne 1 = la pique seule, ligne 2 = la brochette garnie (150 × 23 chacune)
const SK_W = 150, SK_H = 23;
const PIECES = [{ x: 33, w: 24 }, { x: 60, w: 15 }, { x: 77, w: 15 }, { x: 95, w: 17 }, { x: 114, w: 20 }];
const GRILL_W = 81, GRILL_H = 70, GRILL_N = 8;

const T_GRILL = 0.15, T_ROD = 0.7, T_DROP = 1.1, DROP_GAP = 0.2, T_FIRE = 2.3, T_TEXT = 2.9, T_GLINT = 3.6, T_END = 5.6;
const ROD_X = Math.round((W - SK_W) / 2), ROD_Y = 58;
const GRILL_X = Math.round((W - GRILL_W) / 2), GRILL_Y = 62;

const ease = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
function bounce(k: number) {   // chute avec un petit rebond
  if (k >= 1) return 1;
  if (k < 0.7) { const u = k / 0.7; return u * u; }
  const u = (k - 0.7) / 0.3; return 1 - Math.sin(u * Math.PI) * 0.14;
}
const load = (src: string) => { const im = new Image(); im.src = src; return im; };
const skewer = load("/ui/menu/skewer.png"), grill = load("/ui/menu/grill-fire.png");

/** Joue l'intro dans #intro, puis appelle done(). */
export function playIntro(done: () => void) {
  const box = document.getElementById("intro")!;
  const cv = box.querySelector("canvas")!;
  const c = cv.getContext("2d")!;
  cv.width = W; cv.height = H;
  c.imageSmoothingEnabled = false;
  const parts: P[] = [];
  let start = 0, raf = 0, finished = false, last = 0;
  const fired = new Set<string>();
  const once = (k: string, f: () => void) => { if (!fired.has(k)) { fired.add(k); f(); } };

  unlockAudio();
  box.classList.add("on");

  const finish = () => {
    if (finished) return;
    finished = true;
    box.classList.add("out");
    window.removeEventListener("keydown", skip); box.removeEventListener("pointerdown", skip);
    window.setTimeout(() => { cancelAnimationFrame(raf); box.classList.remove("on", "out", "text"); done(); }, 450);
  };
  const skip = () => { if (performance.now() - start > 300) finish(); };
  window.addEventListener("keydown", skip); box.addEventListener("pointerdown", skip);

  const glow = (x: number, y: number, r: number, col: string, a: number) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  };

  function frame(now: number) {
    if (!start) { start = now; last = now; }
    const t = (now - start) / 1000, dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c.globalCompositeOperation = "source-over";
    c.fillStyle = "#07060a"; c.fillRect(0, 0, W, H);
    const ready = skewer.complete && skewer.naturalWidth > 0 && grill.complete && grill.naturalWidth > 0;

    // chaleur : la lueur du gril monte quand le feu prend
    const heat = t < T_FIRE ? Math.min(0.35, t * 0.3) : Math.min(1, 0.35 + (t - T_FIRE) * 1.4);
    glow(W / 2, GRILL_Y + 20, 120, "rgba(255,110,40,1)", 0.35 * heat);

    // le gril monte du bas
    const gy = Math.round(GRILL_Y + (1 - ease((t - T_GRILL) / 0.55)) * 140);
    if (ready) {
      const gf = Math.floor(t * (t > T_FIRE ? 14 : 9)) % GRILL_N;
      c.drawImage(grill, gf * GRILL_W, 0, GRILL_W, GRILL_H, GRILL_X, gy, GRILL_W, GRILL_H);
    }

    // flammes, étincelles et fumée au-dessus des braises
    if (t > T_FIRE && t < T_END - 0.3) {
      once("fire", () => play("sizzle"));
      for (let k = 0; k < 3; k++) parts.push({ x: GRILL_X + 14 + Math.random() * (GRILL_W - 28), y: gy + 16, vx: (Math.random() - 0.5) * 8, vy: -(22 + Math.random() * 26), life: 0, max: 0.35 + Math.random() * 0.4, kind: "fire" });
      if (Math.random() < 0.5) parts.push({ x: ROD_X + 30 + Math.random() * 100, y: ROD_Y + 4, vx: (Math.random() - 0.5) * 5, vy: -(8 + Math.random() * 9), life: 0, max: 1.8, kind: "smoke" });
      if (Math.random() < 0.3) parts.push({ x: GRILL_X + Math.random() * GRILL_W, y: gy + 14, vx: (Math.random() - 0.5) * 30, vy: -(40 + Math.random() * 40), life: 0, max: 0.9, kind: "spark" });
    }

    // la pique glisse depuis la gauche ; elle tourne doucement quand elle grille (écrasement vertical)
    if (ready && t > T_ROD) {
      once("rod", () => play("skewer"));
      const off = Math.round((1 - ease((t - T_ROD) / 0.4)) * -(W + 20));
      // un tour rapide quand le feu prend, puis un léger roulis
      const u = t - T_FIRE;
      const sy = u < 0 ? 1 : u < 0.5 ? Math.max(0.2, Math.abs(Math.cos(u / 0.5 * Math.PI))) : 0.92 + 0.08 * Math.cos((u - 0.5) * 3);
      const ry = ROD_Y + Math.round(SK_H * (1 - sy) / 2);
      const roast = t > T_FIRE ? Math.min(0.4, (t - T_FIRE) * 0.22) : 0;
      // la pique seule
      c.drawImage(skewer, 0, 0, SK_W, SK_H, ROD_X + off, ry, SK_W, Math.round(SK_H * sy));
      // les morceaux tombent un par un et s'embrochent
      PIECES.forEach((p, i) => {
        const t0 = T_DROP + i * DROP_GAP;
        if (t < t0) return;
        const k = bounce((t - t0) / 0.3);
        once(`p${i}`, () => window.setTimeout(() => play("plop", undefined, 0.9), 200));
        const y = Math.round(-SK_H + (ry + SK_H) * k);
        c.save();
        if (roast) c.filter = `brightness(${1 - roast * 0.6}) sepia(${roast})`;
        c.drawImage(skewer, p.x, SK_H, p.w, SK_H, ROD_X + off + p.x, t - t0 < 0.3 ? y : ry, p.w, t - t0 < 0.3 ? SK_H : Math.round(SK_H * sy));
        c.restore();
        // petit choc à l'arrivée
        if (t - t0 > 0.21 && t - t0 < 0.3) for (let s = 0; s < 3; s++) parts.push({ x: ROD_X + p.x + p.w / 2, y: ROD_Y + 10, vx: (Math.random() - 0.5) * 40, vy: -(10 + Math.random() * 25), life: 0, max: 0.35, kind: "spark" });
      });
      // éclat de lumière qui parcourt la brochette
      if (t > T_GLINT && t < T_GLINT + 0.6) {
        const gx = ROD_X + ((t - T_GLINT) / 0.6) * (SK_W + 40) - 20;
        c.save(); c.globalCompositeOperation = "lighter";
        const g = c.createLinearGradient(gx - 10, 0, gx + 10, 0);
        g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,240,220,.7)"); g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g; c.fillRect(gx - 10, ry - 2, 20, SK_H + 4);
        c.restore();
        once("glint", () => play("skewer", undefined, 0.5));
      }
    }

    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === "spark") p.vy += 90 * dt;
      if (p.life > p.max) { parts.splice(i, 1); continue; }
      const k = p.life / p.max;
      if (p.kind === "smoke") { c.fillStyle = `rgba(150,140,160,${0.22 * (1 - k)})`; c.fillRect(p.x | 0, p.y | 0, 3, 3); continue; }
      if (p.kind === "spark") { c.fillStyle = k < 0.5 ? "#fff2c0" : "#ff9040"; c.fillRect(p.x | 0, p.y | 0, 1, 1); continue; }
      c.fillStyle = k < 0.3 ? "#fff2a0" : k < 0.6 ? "#ffb030" : "#d8401c";
      const s = k < 0.5 ? 2 : 1;
      c.fillRect(p.x | 0, p.y | 0, s, s + 1);
    }

    // vignette
    const vg = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.85)");
    c.fillStyle = vg; c.fillRect(0, 0, W, H);

    if (t > T_TEXT) once("text", () => { box.classList.add("text"); play("fanfare"); });
    if (t > T_END) finish();
    if (!finished) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}
