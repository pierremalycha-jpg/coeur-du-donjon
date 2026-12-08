// ─────────────────────────────────────────────────────────────
//  Fond animé du menu et du salon, dessiné en basse résolution
//  (pixels visibles, très léger).
//
//  Le décor est un « puits » vertical :
//    - en haut, la salle du menu : mur de pierre, deux torches,
//      lueur du cœur qui bat, braises qui montent ;
//    - au milieu, le sol puis la terre et la roche (racines, os) ;
//    - en bas, une caverne de cristaux.
//  menuCam(1) fait descendre la caméra sous terre (Options,
//  Comment jouer), menuCam(0) la fait remonter. La position de la
//  caméra est publiée dans la variable CSS --cam (0 → 1) : les
//  panneaux HTML glissent exactement avec le décor.
// ─────────────────────────────────────────────────────────────
interface Part { x: number; y: number; vx: number; vy: number; life: number; max: number; hot: boolean; blue: boolean }

let SCALE = 3;
/** Salle du menu peinte avec PixelLab (256 × 144), et le cœur flottant sur l'autel (images animées). */
const HW = 256, HH = 144;
const hall = new Image(); hall.src = "/ui/menu/hall.png";
const heartIm = new Image(); heartIm.src = "/ui/menu/heart-float.png";
/** Points de la salle (coordonnées de l'image) : flammes cyan des torchères, lustres, autel. */
const FLAMES: [number, number][] = [[36, 69], [61, 77], [87, 79], [168, 79], [194, 77], [220, 69]];
const CANDLES: [number, number][] = [[51, 14], [205, 14], [89, 42], [167, 42]];
const ALTAR: [number, number] = [128, 70];
/** Distance de la descente, en hauteurs d'écran (doit valoir le 160vh de menus.css). */
export const DESCENT = 1.6;
const DUR = 1.25;           // durée de la descente (s)

let camFrom = 0, camTo = 0, camT = 1, cam = 0, onArrive: (() => void) | null = null, rumble = 0;
let burstAt: ((x: number, y: number) => void) | null = null;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Fait descendre (1) ou remonter (0) la caméra du menu. */
export function menuCam(target: 0 | 1, done?: () => void) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (target === camTo && camT >= 1) { done?.(); return; }
  camFrom = cam; camTo = target; camT = still ? 1 : 0; onArrive = done ?? null;
  if (still) { cam = target; publish(); onArrive?.(); onArrive = null; }
}
export const menuCamAt = () => camTo;

/** Gerbe d'étincelles à une position de l'écran (pixels CSS), au clic d'un bouton. */
export function menuBurst(x: number, y: number) { burstAt?.(x, y); }

function publish() { document.documentElement.style.setProperty("--cam", cam.toFixed(4)); }

// petit bruit déterministe pour la texture de la roche
function hash(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function startMenuFx(cv: HTMLCanvasElement, active: () => boolean) {
  const c = cv.getContext("2d")!;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const parts: Part[] = [];
  let w = 0, h = 0, t = 0, last = performance.now(), shown = false;
  let world: HTMLCanvasElement = document.createElement("canvas");
  let crystals: { x: number; y: number; s: number; col: string }[] = [];

  // ── Décor fixe : peint une fois par taille d'écran ──
  const paint = () => {
    const H = Math.ceil(h * (DESCENT + 1)) + 2;
    world = document.createElement("canvas");
    world.width = w; world.height = H;
    const g = world.getContext("2d")!;
    const img = g.createImageData(w, H);
    const d = img.data;
    const floor = h;                               // bas de la salle du menu (l'image)
    const caveTop = Math.round(h * (DESCENT + 0.08)); // plafond de la caverne
    const caveBot = Math.round(h * (DESCENT + 0.86)); // sol de la caverne
    const set = (i: number, r: number, gg: number, b: number) => { d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255; };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, n = hash(x, y), n2 = hash(x >> 2, y >> 2);
        // bord irrégulier du plafond et du sol de la caverne
        const ceil = caveTop + Math.round(6 * Math.sin(x * 0.09) + 4 * hash(x >> 3, 7) * 3);
        const grd = caveBot - Math.round(5 * Math.sin(x * 0.05 + 1) + 6 * hash(x >> 3, 9));
        if (y < floor) {
          // mur de briques de la salle, sombre, plus chaud vers le bas
          const k = y / floor;
          const by = Math.floor(y / 8), bx = Math.floor((x + (by % 2) * 8) / 16);
          const mortar = y % 8 === 0 || (x + (by % 2) * 8) % 16 === 0;
          const tone = hash(bx, by) * 4;
          const base = mortar ? 3 : 7 + tone + n * 2;
          set(i, base + 6 * k + 3, base * 0.8 + 1, base + 4 - 3 * k);
        } else if (y < floor + 3) {
          set(i, 46 + n * 8, 36 + n * 6, 42 + n * 6);   // dalle du sol
        } else if (y < ceil) {
          // terre puis roche : strates ondulées
          const depth = (y - floor) / (ceil - floor);
          const band = Math.sin(y * 0.11 + Math.sin(x * 0.03) * 2.2 + n2 * 1.5);
          const r = 34 - depth * 10 + band * 5 + n * 7;
          const gg = 24 - depth * 4 + band * 3 + n * 5;
          const b = 22 + depth * 14 + band * 3 + n * 6;
          set(i, r, gg, b);
          if (n > 0.985) set(i, r + 18, gg + 16, b + 18);   // cailloux
        } else if (y < grd) {
          // vide de la caverne : bleu nuit, plus clair vers les cristaux
          const k = (y - ceil) / (grd - ceil);
          set(i, 10 + k * 8 + n * 3, 12 + k * 12 + n * 3, 26 + k * 22 + n * 4);
        } else {
          set(i, 20 + n * 8, 20 + n * 6, 34 + n * 9);    // sol de la caverne
        }
      }
    }
    g.putImageData(img, 0, 0);
    // la salle (image PixelLab), calée en bas de l'écran du haut, centrée
    if (hall.complete && hall.naturalWidth) g.drawImage(hall, Math.round((w - HW) / 2), h - HH);

    // racines qui pendent sous le sol
    g.fillStyle = "#1a120e";
    for (let k = 0; k < Math.ceil(w / 22); k++) {
      let x = Math.round(hash(k, 3) * w), y = floor + 3;
      const len = 10 + hash(k, 4) * h * 0.22;
      for (let s = 0; s < len; s++) { g.fillRect(x, y + s, 1, 1); if (hash(k, s) > 0.8) x += hash(s, k) > 0.5 ? 1 : -1; }
    }
    // os et crânes enfouis
    for (let k = 0; k < Math.ceil(w / 40); k++) {
      const x = Math.round(hash(k, 11) * (w - 12)) + 4;
      const y = Math.round(floor + 20 + hash(k, 12) * (caveTop - floor - 40));
      g.fillStyle = "#8f8472";
      if (hash(k, 13) > 0.6) {
        g.fillRect(x, y, 5, 4); g.fillRect(x + 1, y + 4, 3, 1);
        g.fillStyle = "#2a2024"; g.fillRect(x + 1, y + 1, 1, 1); g.fillRect(x + 3, y + 1, 1, 1);
      } else { g.fillRect(x, y, 7, 1); g.fillRect(x - 1, y - 1, 1, 3); g.fillRect(x + 7, y - 1, 1, 3); }
    }
    // stalactites au plafond de la caverne
    for (let k = 0; k < Math.ceil(w / 9); k++) {
      const x = Math.round(hash(k, 21) * w), len = 5 + Math.round(hash(k, 22) * 22);
      const top = caveTop + Math.round(6 * Math.sin(x * 0.09)) - 2;
      for (let s = 0; s < len; s++) {
        const wd = Math.max(1, Math.round(4 * (1 - s / len)));
        g.fillStyle = "#2c2a3c"; g.fillRect(x - (wd >> 1), top + s, wd, 1);
        g.fillStyle = "#4a4660"; g.fillRect(x - (wd >> 1), top + s, 1, 1);
      }
      if (hash(k, 23) > 0.7) { g.fillStyle = "#8fd8ff"; g.fillRect(x, top + len + 1, 1, 1); } // goutte
    }
    // cristaux de la caverne (leur lueur est animée)
    crystals = [];
    const cols = ["#6ad6ff", "#b27cff", "#7cffd6"];
    for (let k = 0; k < Math.ceil(w / 18); k++) {
      const x = Math.round(hash(k, 31) * w), s = 4 + Math.round(hash(k, 32) * 9), col = cols[k % 3];
      const y = caveBot - 4 - Math.round(hash(k, 33) * 4);
      crystals.push({ x, y, s, col });
      for (let j = -1; j <= 1; j++) {
        const hx = x + j * Math.round(s * 0.7), hh = j === 0 ? s * 2 : s;
        g.fillStyle = col; g.fillRect(hx - 1, y - hh, 3, hh);
        g.fillStyle = "rgba(255,255,255,.55)"; g.fillRect(hx - 1, y - hh, 1, Math.max(1, hh - 2));
        g.fillStyle = col; g.fillRect(hx, y - hh - 1, 1, 1);
      }
    }
  };

  const resize = () => {
    // une case de l'image = SCALE pixels d'écran : la salle couvre tout l'écran, sans pixels inégaux
    SCALE = Math.max(window.innerWidth / HW, window.innerHeight / HH);
    w = cv.width = Math.min(HW, Math.ceil(window.innerWidth / SCALE)); h = cv.height = Math.min(HH, Math.ceil(window.innerHeight / SCALE)); paint();
  };
  hall.onload = () => paint();
  resize();
  window.addEventListener("resize", resize);

  const glow = (x: number, y: number, r: number, col: string, a: number) => {
    if (y + r < 0 || y - r > h) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  };
  // braises (salle du menu) et poussières bleues (caverne), en coordonnées du décor
  const spawn = (anywhere: boolean) => {
    const deep = Math.random() < 0.35;
    if (deep) {
      const y0 = h * (DESCENT + 0.85);
      parts.push({ x: Math.random() * w, y: anywhere ? h * (DESCENT + 0.1) + Math.random() * h * 0.75 : y0, vx: (Math.random() - 0.5) * 4,
        vy: -(3 + Math.random() * 7), life: 0, max: 5 + Math.random() * 6, hot: Math.random() < 0.3, blue: true });
      return;
    }
    const ox = (w - HW) / 2, oy0 = h - HH;
    if (Math.random() < 0.45) {
      // étincelles cyan qui montent des torchères
      const [fx, fy] = FLAMES[Math.floor(Math.random() * FLAMES.length)];
      parts.push({ x: ox + fx + (Math.random() - 0.5) * 3, y: oy0 + fy - 3, vx: (Math.random() - 0.5) * 3, vy: -(5 + Math.random() * 9),
        life: 0, max: 1.2 + Math.random() * 1.6, hot: Math.random() < 0.4, blue: true });
      return;
    }
    // poussière rose qui flotte dans la lumière du vitrail
    parts.push({ x: Math.random() * w, y: anywhere ? Math.random() * h : h * (0.55 + Math.random() * 0.4), vx: (Math.random() - 0.5) * 3,
      vy: -(1.5 + Math.random() * 4), life: 0, max: 4 + Math.random() * 5, hot: Math.random() < 0.25, blue: false });
  };
  for (let i = 0; i < 50; i++) spawn(true);
  burstAt = (sx, sy) => {
    const x = sx / SCALE, y = sy / SCALE + cam * DESCENT * h;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, v = 10 + Math.random() * 30;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 12, life: 0, max: 0.5 + Math.random() * 0.6, hot: true, blue: cam > 0.5 });
    }
  };

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const on = active();
    if (on !== shown) { shown = on; cv.style.display = on ? "block" : "none"; }
    const real = Math.min(0.25, (now - last) / 1000);   // la caméra suit le vrai temps, même si l'image rame
    const dt = Math.min(0.05, real);
    last = now;
    // caméra : descente / remontée
    if (camT < 1) {
      camT = Math.min(1, camT + real / DUR);
      cam = camFrom + (camTo - camFrom) * ease(camT);
      publish();
      if (camT >= 1) { rumble = 0.35; const f = onArrive; onArrive = null; f?.(); }
    }
    if (!on) return;
    if (!still) t += dt;
    rumble = Math.max(0, rumble - dt);

    const moving = camT < 1;
    const shake = moving ? Math.sin(t * 61) * 0.6 : rumble > 0 ? Math.sin(t * 80) * rumble * 2.5 : 0;
    const oy = Math.round(cam * DESCENT * h + shake);
    c.drawImage(world, 0, -oy);
    const Y = (wy: number) => wy - oy;

    const hx0 = (w - HW) / 2, hy0 = h - HH - oy;
    // lueur du cœur : double battement (toutes les 1,6 s, comme le logo)
    const ph = (t % 1.6) / 1.6;
    const beat = Math.exp(-((ph - 0.08) ** 2) / 0.003) + 0.6 * Math.exp(-((ph - 0.26) ** 2) / 0.004);
    const ax = hx0 + ALTAR[0], ay = hy0 + ALTAR[1];
    // vitrail : rayon de lumière rose qui respire, du haut de l'ogive vers l'autel
    c.save(); c.globalCompositeOperation = "lighter";
    const ray = c.createLinearGradient(0, hy0 + 8, 0, hy0 + 120);
    ray.addColorStop(0, `rgba(217,120,160,${0.10 + 0.04 * Math.sin(t * 0.7)})`); ray.addColorStop(1, "rgba(217,120,160,0)");
    c.fillStyle = ray; c.beginPath();
    c.moveTo(hx0 + 116, hy0 + 8); c.lineTo(hx0 + 140, hy0 + 8); c.lineTo(hx0 + 168, hy0 + 124); c.lineTo(hx0 + 88, hy0 + 124); c.closePath(); c.fill();
    c.restore();
    glow(ax, ay, 46 + 6 * beat, "rgba(220,40,70,1)", 0.22 + 0.2 * beat);
    // le cœur flotte au-dessus de l'autel
    if (heartIm.complete && heartIm.naturalWidth) {
      const n = Math.max(1, Math.round(heartIm.naturalWidth / heartIm.naturalHeight));
      const fw = heartIm.naturalWidth / n, f = Math.min(n - 1, Math.floor(ph * n * 1.6) % n);
      const bob = Math.round(Math.sin(t * 1.3) * 2);
      c.drawImage(heartIm, f * fw, 0, fw, heartIm.naturalHeight, Math.round(ax - fw / 2), Math.round(ay - heartIm.naturalHeight - 2 + bob), fw, heartIm.naturalHeight);
    }

    // brume qui dérive au pied des marches
    for (let i = 0; i < 4; i++) {
      const x = ((t * (4 + i * 1.5) + i * w * 0.31) % (w + 160)) - 80;
      glow(x, hy0 + HH * (0.82 + 0.06 * Math.sin(t * 0.3 + i * 2)), 50 + i * 10, "rgba(120,90,160,1)", 0.09);
    }
    // torchères à flamme cyan et bougies des lustres : halos vacillants
    FLAMES.forEach(([fx, fy], i) => {
      const fl = 0.8 + 0.2 * Math.sin(t * 11 + i * 3.1) * Math.sin(t * 6.7 + i);
      glow(hx0 + fx, hy0 + fy - 2, 20 * fl, "rgba(95,200,215,1)", 0.32);
    });
    CANDLES.forEach(([fx, fy], i) => glow(hx0 + fx, hy0 + fy, 18 + 2 * Math.sin(t * 9 + i), "rgba(255,150,170,1)", 0.18));

    // cristaux : lueur qui respire
    for (let i = 0; i < crystals.length; i++) {
      const k = crystals[i];
      glow(k.x, Y(k.y - k.s), 18 + k.s * 3, k.col, 0.18 + 0.1 * Math.sin(t * 1.7 + i));
    }

    // particules
    if (!still && parts.length < 120 && Math.random() < dt * 26) spawn(false);
    for (let i = parts.length - 1; i >= 0; i--) {
      const e = parts[i];
      e.life += dt;
      e.x += (e.vx + Math.sin(t * 2 + i) * 5) * dt; e.y += e.vy * dt;
      if (e.life > e.max) { parts.splice(i, 1); continue; }
      const sy = Y(e.y);
      if (sy < -4 || sy > h + 4) continue;
      const k = 1 - e.life / e.max;
      c.globalAlpha = Math.min(1, k * 1.6) * (0.55 + 0.45 * Math.sin(t * 9 + i));
      c.fillStyle = e.blue ? (e.hot ? "#d8f4ff" : "#6ad6ff") : e.hot ? "#ffd6e6" : "#c25a74";
      c.fillRect(Math.round(e.x), Math.round(sy), 1, 1);
    }
    c.globalAlpha = 1;

    // gravats qui tombent pendant la descente (vitesse relative à la caméra)
    if (moving) {
      c.fillStyle = "#6a5a50";
      for (let i = 0; i < 24; i++) {
        const x = (hash(i, 77) * w + t * 3) % w, sp = 0.4 + hash(i, 78);
        const y = (hash(i, 79) * h + t * 40 * sp) % h;
        c.globalAlpha = 0.5; c.fillRect(Math.round(x), Math.round(y), 1, 2);
      }
      c.globalAlpha = 1;
    }

    // vignette
    const vg = c.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.85)");
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
  };
  publish();
  requestAnimationFrame(frame);
}
