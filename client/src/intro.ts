// ─────────────────────────────────────────────────────────────
//  Intro du studio « La brochette production » : une brochette
//  glisse à l'écran, les morceaux tombent dessus un par un, le gril
//  s'enflamme, puis le nom du studio s'imprime. ~5 s, passable
//  d'un clic ou d'une touche. Dessinée en basse résolution
//  (pixels visibles), comme le reste du jeu.
// ─────────────────────────────────────────────────────────────
import { play, unlockAudio } from "./sfx";

const W = 192, H = 108;
interface P { x: number; y: number; vx: number; vy: number; life: number; max: number; smoke: boolean }

// Les morceaux : [couleur, ombre, reflet, forme]
const PIECES: [string, string, string, "cube" | "round" | "ring"][] = [
  ["#8a4a2a", "#5a2c18", "#b86a3e", "cube"],   // viande
  ["#3f9a3a", "#25661f", "#7ccd5c", "cube"],   // poivron
  ["#d8c0d8", "#9a7a9a", "#f4e8f4", "ring"],   // oignon
  ["#8a4a2a", "#5a2c18", "#b86a3e", "cube"],   // viande
  ["#d8382c", "#8c1e18", "#ff7a5a", "round"],  // tomate
];
const ROD_Y = 34, X0 = 52, STEP = 22;
const T_SLIDE = 0.25, T_DROP = 0.75, DROP_GAP = 0.24, T_FIRE = 2.0, T_TEXT = 2.35, T_END = 5.0;

const ease = (k: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);
function bounce(k: number) {   // chute avec un petit rebond
  if (k >= 1) return 1;
  if (k < 0.7) { const u = k / 0.7; return u * u; }
  const u = (k - 0.7) / 0.3; return 1 - Math.sin(u * Math.PI) * 0.12;
}

/** Joue l'intro dans #intro, puis appelle done(). */
export function playIntro(done: () => void) {
  const box = document.getElementById("intro")!;
  const cv = box.querySelector("canvas")!;
  const c = cv.getContext("2d")!;
  cv.width = W; cv.height = H;
  const parts: P[] = [];
  let start = 0, raf = 0, finished = false;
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

  function cube(x: number, y: number, col: string, dark: string, lite: string, s = 6) {
    c.fillStyle = dark; c.fillRect(x - s, y - s, s * 2, s * 2);
    c.fillStyle = col; c.fillRect(x - s, y - s, s * 2 - 1, s * 2 - 1);
    c.fillStyle = lite; c.fillRect(x - s, y - s, s * 2 - 1, 2); c.fillRect(x - s, y - s, 2, s * 2 - 1);
  }
  function round(x: number, y: number, col: string, dark: string, lite: string) {
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const d = dx * dx + dy * dy;
      if (d > 40) continue;
      c.fillStyle = d > 26 && dx + dy > 0 ? dark : (dx + dy < -5 && d < 24 ? lite : col);
      c.fillRect(x + dx, y + dy, 1, 1);
    }
    c.fillStyle = "#3a8a2a"; c.fillRect(x - 1, y - 7, 3, 2);
  }
  function ring(x: number, y: number, col: string, dark: string, lite: string) {
    for (let k = 0; k < 3; k++) { c.fillStyle = [dark, col, lite][k]; c.fillRect(x - 6 + k * 4, y - 7 + k, 3, 14 - k * 2); }
  }

  function frame(now: number) {
    if (!start) start = now;
    const t = (now - start) / 1000;
    c.fillStyle = "#07060a"; c.fillRect(0, 0, W, H);

    // lueur du gril (monte quand le feu prend)
    const heat = t < T_FIRE ? 0.25 : Math.min(1, 0.25 + (t - T_FIRE) * 1.5);
    const g = c.createRadialGradient(W / 2, 60, 4, W / 2, 60, 80);
    g.addColorStop(0, `rgba(255,120,40,${0.55 * heat})`); g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    // braises et grille
    for (let i = 0; i < 26; i++) {
      const fl = 0.5 + 0.5 * Math.sin(t * 7 + i * 2.3);
      c.fillStyle = `rgba(${200 + 55 * fl | 0},${60 + 80 * fl * heat | 0},20,${0.5 + 0.5 * heat})`;
      c.fillRect(44 + i * 4 + (i % 2), 56 + (i % 3), 3, 2);
    }
    c.fillStyle = "#2a2428"; c.fillRect(38, 52, 116, 2);
    for (let x = 40; x < 154; x += 8) c.fillRect(x, 50, 2, 6);
    c.fillStyle = "#4a4048"; c.fillRect(38, 52, 116, 1);

    // flammes et fumée
    if (t > T_FIRE && t < T_END - 0.3) {
      once("fire", () => play("sizzle"));
      for (let k = 0; k < 4; k++) parts.push({ x: 46 + Math.random() * 100, y: 52, vx: (Math.random() - 0.5) * 6, vy: -(16 + Math.random() * 22), life: 0, max: 0.5 + Math.random() * 0.6, smoke: false });
      if (Math.random() < 0.4) parts.push({ x: 50 + Math.random() * 92, y: ROD_Y, vx: (Math.random() - 0.5) * 4, vy: -(6 + Math.random() * 8), life: 0, max: 1.6, smoke: true });
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += 1 / 60; p.x += p.vx / 60; p.y += p.vy / 60;
      if (p.life > p.max) { parts.splice(i, 1); continue; }
      const k = p.life / p.max;
      if (p.smoke) { c.fillStyle = `rgba(150,140,150,${0.25 * (1 - k)})`; c.fillRect(p.x | 0, p.y | 0, 3, 3); continue; }
      c.fillStyle = k < 0.3 ? "#fff2a0" : k < 0.6 ? "#ffb030" : "#d8401c";
      const s = k < 0.5 ? 2 : 1;
      c.fillRect(p.x | 0, p.y | 0, s, s + 1);
    }

    // la brochette glisse depuis la gauche
    const off = (1 - ease((t - T_SLIDE) / 0.5)) * -170;
    if (t > T_SLIDE + 0.05) once("skewer", () => play("skewer"));
    const bob = t > T_TEXT ? Math.sin((t - T_TEXT) * 3) * 0.6 : 0;
    const ry = Math.round(ROD_Y + bob);
    c.fillStyle = "#6a6a74"; c.fillRect(30 + off, ry, 136, 2);
    c.fillStyle = "#c8c8d4"; c.fillRect(30 + off, ry, 136, 1);
    c.fillStyle = "#c8c8d4"; c.fillRect(166 + off, ry, 3, 1); c.fillRect(169 + off, ry + 1, 2, 0.6);   // pointe
    // anneau de la poignée
    c.strokeStyle = "#a8a8b4"; c.lineWidth = 2; c.beginPath(); c.arc(26 + off, ry + 1, 5, 0, Math.PI * 2); c.stroke();

    // les morceaux tombent un par un
    PIECES.forEach(([col, dark, lite, shape], i) => {
      const t0 = T_DROP + i * DROP_GAP;
      if (t < t0) return;
      const k = bounce((t - t0) / 0.32);
      once(`p${i}`, () => window.setTimeout(() => play("plop", undefined, 0.9), 200));
      const x = X0 + i * STEP, y = Math.round(-14 + (ry + 1 + 14) * k);
      // grillé : les morceaux brunissent quand le feu prend
      const roast = t > T_FIRE ? Math.min(0.35, (t - T_FIRE) * 0.2) : 0;
      c.save(); c.filter = roast ? `brightness(${1 - roast}) sepia(${roast})` : "none";
      if (shape === "cube") cube(x, y, col, dark, lite);
      else if (shape === "round") round(x, y, col, dark, lite);
      else ring(x, y, col, dark, lite);
      c.restore();
      if (roast > 0.15 && shape === "cube") { c.fillStyle = "rgba(30,15,10,.7)"; c.fillRect(x - 5, y - 2, 10, 1); c.fillRect(x - 5, y + 2, 10, 1); }
    });

    if (t > T_TEXT) once("text", () => { box.classList.add("text"); play("fanfare"); });
    if (t > T_END) finish();
    if (!finished) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
}
