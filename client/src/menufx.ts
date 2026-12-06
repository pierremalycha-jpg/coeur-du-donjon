// ─────────────────────────────────────────────────────────────
//  Fond animé du menu et du salon : lueur du cœur qui bat, deux
//  torches qui vacillent, brume et braises qui montent.
//  Dessiné en basse résolution (pixels visibles, très léger).
// ─────────────────────────────────────────────────────────────
interface Ember { x: number; y: number; vx: number; vy: number; life: number; max: number; hot: boolean }

const SCALE = 3;

export function startMenuFx(cv: HTMLCanvasElement, active: () => boolean) {
  const c = cv.getContext("2d")!;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const embers: Ember[] = [];
  let w = 0, h = 0, t = 0, last = performance.now(), shown = false;
  const resize = () => { w = cv.width = Math.ceil(window.innerWidth / SCALE); h = cv.height = Math.ceil(window.innerHeight / SCALE); };
  resize();
  window.addEventListener("resize", resize);

  const glow = (x: number, y: number, r: number, col: string, a: number) => {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1;
  };
  const spawn = (anywhere: boolean) => {
    // la plupart des braises naissent près des torches, les autres sur toute la largeur
    const r = Math.random();
    const x = r < 0.3 ? w * 0.1 + (Math.random() - 0.5) * 14 : r < 0.6 ? w * 0.9 + (Math.random() - 0.5) * 14 : Math.random() * w;
    const y = r < 0.6 ? h * 0.42 : h + 4;
    embers.push({
      x, y: anywhere ? Math.random() * h : y, vx: (Math.random() - 0.5) * 6, vy: -(8 + Math.random() * 16),
      life: 0, max: 3 + Math.random() * 5, hot: Math.random() < 0.3,
    });
  };
  for (let i = 0; i < 40; i++) spawn(true);

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const on = active();
    if (on !== shown) { shown = on; cv.style.display = on ? "block" : "none"; }
    if (!on) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!still) t += dt;

    // fond : pierre sombre, plus chaude vers le bas
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#07060a"); bg.addColorStop(0.6, "#120a10"); bg.addColorStop(1, "#200c0e");
    c.fillStyle = bg; c.fillRect(0, 0, w, h);

    // lueur du cœur : double battement (toutes les 1,6 s, comme le logo)
    const ph = (t % 1.6) / 1.6;
    const beat = Math.exp(-((ph - 0.08) ** 2) / 0.003) + 0.6 * Math.exp(-((ph - 0.26) ** 2) / 0.004);
    glow(w / 2, h * 0.52, h * (0.5 + 0.05 * beat), "rgba(200,30,50,1)", 0.16 + 0.12 * beat);

    // brume qui dérive
    for (let i = 0; i < 4; i++) {
      const x = ((t * (4 + i * 1.5) + i * w * 0.31) % (w + 160)) - 80;
      glow(x, h * (0.72 + 0.07 * Math.sin(t * 0.3 + i * 2)), 70 + i * 12, "rgba(120,90,140,1)", 0.07);
    }

    // torches murales : halo vacillant + flamme
    for (const tx of [0.1, 0.9]) {
      const fl = 0.8 + 0.2 * Math.sin(t * 13 + tx * 40) * Math.sin(t * 7.3 + tx * 9);
      const x = Math.round(w * tx), y = Math.round(h * 0.42);
      glow(x, y, 62 * fl, "rgba(255,140,50,1)", 0.3);
      c.fillStyle = "#2a2028"; c.fillRect(x - 1, y + 2, 3, 12);            // manche
      c.fillStyle = "#4a3a30"; c.fillRect(x - 3, y, 7, 3);                  // coupelle
      c.fillStyle = "#ff8a30"; c.fillRect(x - 2, y - 5 - Math.round(fl * 2), 5, 5 + Math.round(fl * 2));
      c.fillStyle = "#ffe08a"; c.fillRect(x - 1, y - 3, 3, 3);
    }

    // braises
    if (!still && embers.length < 90 && Math.random() < dt * 22) spawn(false);
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.life += dt;
      e.x += (e.vx + Math.sin(t * 2 + i) * 5) * dt; e.y += e.vy * dt;
      if (e.life > e.max || e.y < -4) { embers.splice(i, 1); continue; }
      const k = 1 - e.life / e.max;
      c.globalAlpha = Math.min(1, k * 1.6) * (0.55 + 0.45 * Math.sin(t * 9 + i));
      c.fillStyle = e.hot ? "#ffd27a" : "#ff6a2a";
      c.fillRect(Math.round(e.x), Math.round(e.y), e.hot ? 2 : 1, e.hot ? 2 : 1);
    }
    c.globalAlpha = 1;

    // vignette
    const vg = c.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.85)");
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
  };
  requestAnimationFrame(frame);
}
