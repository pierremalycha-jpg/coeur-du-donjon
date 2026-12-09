// ─────────────────────────────────────────────────────────────
//  Minimap (en haut à droite, Tab pour l'agrandir).
//  Héros : la carte se dévoile au fil de l'exploration de l'équipe ;
//    les coffres y sont marqués même dans le noir, pour donner envie
//    d'aller les chercher. Leviers et cœur apparaissent une fois vus.
//  Maître : tout le donjon, les héros en temps réel, ses monstres et
//    pièges ; un clic sur la carte y envoie la caméra.
// ─────────────────────────────────────────────────────────────
import { HERO_COLORS, TILE, isBoss, isChamp, CHAMP_INFO, type ChampKind } from "../../shared/constants";
import { CHASM, FLOOR, GATE, LAVA, WALL, WATER, lineOfSight } from "../../shared/dungeon";
import { LAIR_TINT, type GameScene } from "./GameScene";
import { LEG, decodeGear } from "../../shared/loot";
import "./minimap.css";

const PX = 4;   // pixels de canevas par tuile (les points restent nets une fois réduits)
const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");
const isTeam = (p: any) => p.role === "hero" || p.role === "ally";

export function installMinimap(scene: GameScene) {
  const body = document.body;
  const box = document.createElement("div");
  box.id = "minimap";
  box.innerHTML = `<canvas></canvas><div class="mm-legend"></div><div class="mm-key">Tab</div>`;
  (document.getElementById("hud") ?? body).append(box);
  const cv = box.querySelector("canvas")!;
  const ctx = cv.getContext("2d")!;
  const legend = box.querySelector<HTMLElement>(".mm-legend")!;

  // couches : terrain (une fois par carte), brouillard des héros (au fil de l'exploration)
  const base = document.createElement("canvas"), fog = document.createElement("canvas");
  let mapKey = "", tilesSeen = "", w = 0, h = 0;
  let explored = new Uint8Array(0);
  const seenLairs = new Set<string>();   // repaires aperçus par l'équipe (héros)
  let fogImg: ImageData | null = null, fogDirty = false;
  let big = false;
  let role = "";

  function buildBase(s: any) {
    w = s.mapW; h = s.mapH;
    base.width = w; base.height = h;
    const bctx = base.getContext("2d")!;
    const img = bctx.createImageData(w, h);
    const t = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h ? WALL : s.tiles.charCodeAt(y * w + x) - 48;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = t(x, y);
      let c: number[];
      if (v === FLOOR) c = [112, 100, 88, 255];
      else if (v === WATER) c = [46, 92, 140, 255];
      else if (v === LAVA) c = [214, 92, 30, 255];
      else if (v === GATE) c = [176, 120, 48, 255];
      else if (v === CHASM) c = [14, 10, 20, 255];   // gouffre : creux sombre bordé par le sol
      else {
        // mur : bord clair s'il touche le sol, pour lire les couloirs
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) for (let dx = -1; dx <= 1; dx++) { const o = t(x + dx, y + dy); if (o !== WALL && o !== GATE) { edge = true; break; } }
        c = edge ? [38, 32, 44, 255] : [0, 0, 0, 0];
      }
      img.data.set(c, (y * w + x) * 4);
    }
    bctx.putImageData(img, 0, 0);
    cv.width = w * PX; cv.height = h * PX;
    box.style.setProperty("--ratio", `${w / h}`);
  }

  function resetFog() {
    explored = new Uint8Array(w * h);
    seenLairs.clear();
    fog.width = w; fog.height = h;
    const fctx = fog.getContext("2d")!;
    fogImg = fctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) fogImg.data.set([6, 5, 9, 255], i * 4);
    fogDirty = true;
  }

  /** Dévoile les tuiles autour de chaque héros (même rayon que le brouillard en jeu). */
  function reveal(s: any) {
    const r = scene.heroCanSeeR / TILE, r2 = r * r;
    s.players.forEach((p: any, id: string) => {
      if (!isTeam(p) || (!p.alive && id !== scene.me)) return;
      const v = scene.heroes.get(id);
      const cx = (v ? v.rx : p.x) / TILE, cy = (v ? v.ry : p.y) / TILE;
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (explored[i]) continue;
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
        if (dx * dx + dy * dy > r2) continue;
        // pas à travers les murs : on ne dévoile que ce que l'équipe voit (un mur, depuis sa face visible)
        const dl = Math.hypot(dx, dy) || 1, back = scene.grid && scene.grid.tileAt(x, y) === WALL ? 0.7 : 0;
        if (scene.grid && !lineOfSight(scene.grid, cx * TILE, cy * TILE, (x + 0.5 - dx / dl * back) * TILE, (y + 0.5 - dy / dl * back) * TILE)) continue;
        explored[i] = 1;
        fogImg!.data[i * 4 + 3] = 0;
        fogDirty = true;
      }
    });
  }
  const seenAt = (x: number, y: number) => role !== "hero" || !!explored[Math.floor(y / TILE) * w + Math.floor(x / TILE)];

  function setBig(on: boolean) {
    // héros : en refermant la fiche au clavier, la vue FPS reprend la souris sans clic de plus
    if (big && !on && role === "hero" && scene.fps.active) scene.fps.requestLock();
    big = on;
    box.classList.toggle("big", on);
    body.classList.toggle("mm-big", on);
    legend.innerHTML = !on ? "" : role === "dm"
      ? `<span><i class="lg hero"></i>Héros</span><span><i class="lg mon"></i>Monstres</span><span><i class="lg lair"></i>Repaires</span><span><i class="lg chest"></i>Coffres</span><span><i class="lg mimic"></i>Mimiques</span><span><i class="lg lever"></i>Leviers</span><span><i class="lg key"></i>Clés et portes</span><span><i class="lg heart"></i>Cœur</span><span><i class="lg well"></i>Puits de mana</span><span><i class="lg scout"></i>Pillards</span><span class="hint">Clic : y aller · Tab : fermer</span>`
      : `<span><i class="lg me"></i>Toi</span><span><i class="lg hero"></i>Équipe</span><span><i class="lg chest"></i>Coffres</span><span><i class="lg legend"></i>Légendaire</span><span><i class="lg lever"></i>Leviers</span><span><i class="lg key"></i>Clés</span><span><i class="lg heart"></i>Cœur</span><span><i class="lg lair"></i>Repaires</span><span><i class="lg well"></i>Puits du Maître</span><span><i class="lg scout"></i>Pillards</span><span><i class="lg exit"></i>Sortie</span><span class="hint">Tab : fermer la fiche</span>`;
  }

  // Tab : agrandir / réduire ; Échap ferme la grande carte avant le menu de pause
  document.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if (!box.classList.contains("on")) return;
    if (document.getElementById("pause")?.classList.contains("show")) return;   // menu de pause ouvert
    if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); setBig(!big); }
    else if (e.key === "Escape" && big) { e.stopPropagation(); setBig(false); }
  }, true);

  // Maître : clic (ou glisser) sur la carte → la caméra y va
  let dragging = false;
  const goTo = (e: PointerEvent, smooth: boolean) => {
    if (role !== "dm" || scene.possessed || !w) return;
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * w * TILE, y = ((e.clientY - r.top) / r.height) * h * TILE;
    const cam = scene.cameras.main;
    if (smooth) cam.pan(x, y, 350, "Sine.easeInOut", true);
    else { cam.panEffect.reset(); cam.centerOn(x, y); }
  };
  cv.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    if (role !== "dm") { setBig(!big); return; }
    dragging = true; cv.setPointerCapture(e.pointerId); goTo(e, true);
  });
  cv.addEventListener("pointermove", (e) => { if (dragging) goTo(e, false); });
  cv.addEventListener("pointerup", () => { dragging = false; });
  box.addEventListener("wheel", (e) => e.stopPropagation());

  function draw(s: any, now: number) {
    const W = w * PX, H = h * PX;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0, W, H);
    if (role === "hero") {
      if (fogDirty) { fog.getContext("2d")!.putImageData(fogImg!, 0, 0); fogDirty = false; }
      ctx.drawImage(fog, 0, 0, W, H);
    }
    const P = (v: number) => (v / TILE) * PX;
    const K = big ? 1 : 1.7;   // petite carte : symboles grossis pour rester lisibles
    const blink = 0.5 + 0.5 * Math.sin(now / 180);
    const dot = (x: number, y: number, r: number, fill: string, stroke = "#000") => {
      ctx.beginPath(); ctx.arc(P(x), P(y), r * K, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      ctx.lineWidth = 2 * K; ctx.strokeStyle = stroke; ctx.stroke();
    };
    const square = (x: number, y: number, r: number, fill: string, stroke = "#000") => {
      r *= K;
      ctx.fillStyle = stroke; ctx.fillRect(P(x) - r - 1.5, P(y) - r - 1.5, 2 * r + 3, 2 * r + 3);
      ctx.fillStyle = fill; ctx.fillRect(P(x) - r, P(y) - r, 2 * r, 2 * r);
    };
    // entrée, et porte du donjon (rouge et clignotante quand des pillards y courent)
    square(s.entranceX, s.entranceY, 4, "#5fd07a");
    let raid = false;
    s.monsters.forEach((m: any) => { if (m.kind === "scout") raid = true; });
    if (s.exitX > 0) {
      const x = P(s.exitX), y = P(s.exitY), r = 6 * K;
      ctx.fillStyle = "#000"; ctx.fillRect(x - r - 1.5, y - r * 1.4 - 1.5, r + 3, r * 2.8 + 3);
      ctx.fillStyle = raid ? `rgba(255, 96, 64, ${0.55 + 0.45 * blink})` : "#fff0c0"; ctx.fillRect(x - r, y - r * 1.4, r, r * 2.8);
    }
    // pièges (Maître seulement : les héros ne les voient pas venir)
    if (role === "dm") s.traps.forEach((t: any) => square(t.x, t.y, 3, "#ff8a3a"));
    // coffres : toujours visibles (c'est l'appât de l'exploration) ; potions une fois vues
    s.pickups.forEach((pk: any, id: string) => {
      if (pk.kind === "potion" || pk.kind === "orb") { if (seenAt(pk.x, pk.y)) dot(pk.x, pk.y, 3, "#e05a6a"); return; }
      if (pk.kind === "item") {
        // objet au sol (09/12) : un légendaire brille partout sur la carte (étoile orange qui pulse) ; un rare, une fois vu
        const r = (scene.pickups.get(id) as any)?.rar ?? decodeGear(pk.data)?.r ?? 0;
        if (r >= LEG) {
          const x = P(pk.x), y = P(pk.y), R0 = (big ? 13 + 5 * blink : 7 + 4 * blink) * K;
          const gr = ctx.createRadialGradient(x, y, 0, x, y, R0 * 2.4);
          gr.addColorStop(0, `rgba(255, 170, 60, ${0.55 + 0.35 * blink})`); gr.addColorStop(1, "rgba(255, 140, 40, 0)");
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, R0 * 2.4, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath();
          for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, rr = i % 2 ? R0 * 0.38 : R0; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
          ctx.closePath(); ctx.fillStyle = "#ffb040"; ctx.fill(); ctx.lineWidth = 1.5 * K; ctx.strokeStyle = "#000"; ctx.stroke();
        } else if (seenAt(pk.x, pk.y)) dot(pk.x, pk.y, r >= 1 ? 3.5 : 2.5, r >= 1 ? "#5fa8ff" : "#e8e2d4");
        return;
      }
      const mimic = role === "dm" && scene.mimicIds.has(id);
      // coffres en rose (comme la légende), coffre doré en or ; clé (09/12) : petite clé cyan, plus grosse
      if (pk.kind === "key") {
        const x = P(pk.x), y = P(pk.y), k = K * 1.15;
        ctx.lineWidth = 3 * k; ctx.strokeStyle = "#000";
        ctx.beginPath(); ctx.arc(x - 3 * k, y, 3 * k, 0, Math.PI * 2); ctx.moveTo(x, y); ctx.lineTo(x + 6 * k, y); ctx.lineTo(x + 6 * k, y + 3 * k); ctx.stroke();
        ctx.lineWidth = 1.6 * k; ctx.strokeStyle = "#8fe6ff";
        ctx.beginPath(); ctx.arc(x - 3 * k, y, 3 * k, 0, Math.PI * 2); ctx.moveTo(x, y); ctx.lineTo(x + 6 * k, y); ctx.lineTo(x + 6 * k, y + 3 * k); ctx.stroke();
        return;
      }
      square(pk.x, pk.y, pk.kind === "chest_gold" ? 6 : 5, mimic ? "#b06bff" : pk.kind === "chest_gold" ? "#ffe27a" : "#e3a3bd");
    });
    // leviers, salle au trésor
    s.features.forEach((f: any) => {
      // puits de mana (08/12) : connus du Maître ; un puits exploité est signalé aux héros (ils peuvent couper la source)
      if (f.kind === "well") {
        if (role === "hero" && f.v < 1 && !seenAt(f.x, f.y)) return;
        const on = f.v >= 1;
        ctx.beginPath(); ctx.arc(P(f.x), P(f.y), 6 * K, 0, Math.PI * 2);
        ctx.fillStyle = on ? `rgba(96, 176, 255, ${0.7 + 0.3 * blink})` : "#3a5a80"; ctx.fill();
        ctx.lineWidth = 2 * K; ctx.strokeStyle = "#000"; ctx.stroke();
        return;
      }
      if (f.kind !== "lever" || !seenAt(f.x, f.y)) return;
      const done = f.v >= 2;
      ctx.beginPath(); ctx.arc(P(f.x), P(f.y), 9 * K, 0, Math.PI * 2);
      ctx.lineWidth = 4 * K; ctx.strokeStyle = "#000"; ctx.stroke();
      ctx.lineWidth = 2.5 * K; ctx.strokeStyle = done ? "#7a7a7a" : `rgba(255, 214, 90, ${0.6 + 0.4 * blink})`; ctx.stroke();
      ctx.fillStyle = done ? "#7a7a7a" : "#ffd65a";
      ctx.fillRect(P(f.x) - 1.5 * K, P(f.y) - 6 * K, 3 * K, 9 * K);
      // levier scellé : sa porte en cyan (il faut une clé)
      if (f.lock && f.kx > 0) { ctx.fillStyle = "#000"; ctx.fillRect(P(f.kx) - 4.5 * K, P(f.ky) - 4.5 * K, 9 * K, 9 * K); ctx.fillStyle = "#8fe6ff"; ctx.fillRect(P(f.kx) - 3 * K, P(f.ky) - 3 * K, 6 * K, 6 * K); }
      if (!done && f.v > 0) { ctx.beginPath(); ctx.moveTo(P(f.x), P(f.y)); ctx.arc(P(f.x), P(f.y), 9 * K, -Math.PI / 2, -Math.PI / 2 + f.v * Math.PI * 2); ctx.closePath(); ctx.fillStyle = "rgba(255,214,90,.55)"; ctx.fill(); }
    });
    // cœur
    if (s.heart && seenAt(s.heart.x, s.heart.y)) {
      const x = P(s.heart.x), y = P(s.heart.y), r = (8 + 2 * blink) * K;
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
      ctx.fillStyle = "#ff3048"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();
    }
    // monstres (Maître), ou ceux que l'équipe voit en ce moment (héros)
    s.monsters.forEach((m: any, id: string) => {
      // repaires : toujours pour le Maître ; pour les héros, une fois aperçus (ils restent notés sur la carte)
      if (m.kind === "lair") {
        if (role === "hero") { if (scene.heroCanSee(m.x, m.y)) seenLairs.add(id); else if (!seenLairs.has(id)) return; }
        const x = P(m.x), y = P(m.y), r = 6 * K;
        ctx.beginPath(); ctx.moveTo(x - r, y + r * 0.7); ctx.lineTo(x, y - r); ctx.lineTo(x + r, y + r * 0.7); ctx.closePath();
        ctx.fillStyle = "#" + (LAIR_TINT[m.sub] ?? 0xffffff).toString(16).padStart(6, "0"); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = "#000"; ctx.stroke();
        return;
      }
      // les pillards sont repérés partout : les héros doivent pouvoir les intercepter
      if (m.kind === "scout") { dot(m.x, m.y, 3.5, `rgba(255, 120, 60, ${0.6 + 0.4 * blink})`, "#000"); return; }
      if (m.kind === "goblin") { if (role === "hero" && !scene.heroCanSee(m.x, m.y)) return; dot(m.x, m.y, 2.5, m.load ? "#8fd0ff" : "#5a8fb0", "#000"); return; }
      if (role === "hero" && !scene.heroCanSee(m.x, m.y)) return;
      if (isBoss(m.kind)) dot(m.x, m.y, 7, "#c03cff", "#000");
      else if (isChamp(m.kind)) dot(m.x, m.y, 5, "#" + CHAMP_INFO[m.kind as ChampKind].tint.toString(16).padStart(6, "0"), "#000");
      else dot(m.x, m.y, 2.5, role === "dm" ? "#a35cff" : "#ff5a5a", "rgba(0,0,0,.6)");
    });
    // héros : points de couleur, halo qui pulse pour le Maître
    s.players.forEach((p: any, id: string) => {
      if (!isTeam(p)) return;
      const v = scene.heroes.get(id);
      const x = v ? v.rx : p.x, y = v ? v.ry : p.y;
      const col = p.role === "ally" ? "#80f0a0" : hex(HERO_COLORS[p.color % 4]);
      if (role === "dm" && p.alive) { ctx.beginPath(); ctx.arc(P(x), P(y), (10 + 6 * blink) * K, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.globalAlpha = 0.5 * (1 - blink) + 0.2; ctx.lineWidth = 2 * K; ctx.stroke(); ctx.globalAlpha = 1; }
      const me = id === scene.me;
      // vue à la première personne : cône du regard
      if (me && scene.fps.active && p.alive) {
        const a = scene.fps.yaw, R = 10 * TILE;
        ctx.beginPath(); ctx.moveTo(P(x), P(y));
        ctx.arc(P(x), P(y), P(R), a - 0.67, a + 0.67); ctx.closePath();
        const gr = ctx.createRadialGradient(P(x), P(y), 0, P(x), P(y), Math.max(1, P(R) - P(0)));
        gr.addColorStop(0, "rgba(255, 240, 200, .5)"); gr.addColorStop(1, "rgba(255, 240, 200, .08)");
        ctx.fillStyle = gr; ctx.fill();
        ctx.strokeStyle = "rgba(255, 240, 200, .6)"; ctx.lineWidth = 1.5; ctx.stroke();
      }
      dot(x, y, me ? 7 : 6, p.alive ? col : "#555", me ? "#fff" : "#000");
      // grande carte : le nom de chaque joueur à côté de son point
      if (big && !me && p.name) {
        ctx.font = `bold ${Math.round(Math.max(18, cv.width / 70))}px sans-serif`; ctx.textAlign = "center";
        ctx.lineWidth = 4; ctx.strokeStyle = "#000"; ctx.strokeText(p.name, P(x), P(y) - 12 * K);
        ctx.fillStyle = p.alive ? col : "#aaa"; ctx.fillText(p.name, P(x), P(y) - 12 * K);
      }
    });
    // champ de la caméra
    if (scene.fps.active) return;
    const wv = scene.cameras.main.worldView;
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.strokeRect(P(wv.x), P(wv.y), P(wv.width), P(wv.height));
  }

  let last = 0;
  function frame(now: number) {
    requestAnimationFrame(frame);
    const s: any = scene.room?.state;
    const show = !!s?.tiles && !!s.heart && body.dataset.screen === "game" && s.phase !== "lobby" && scene.grid != null;
    box.classList.toggle("on", show);
    if (!show) { if (big) setBig(false); mapKey = ""; return; }
    if (now - last < (big ? 33 : 50)) return;   // 20 à 30 images/s suffisent
    last = now;
    const r = scene.role;
    if (r !== role) { role = r; box.dataset.role = r; setBig(big); }
    const key = `${s.seed}:${s.mapW}x${s.mapH}`;
    if (key !== mapKey) { mapKey = key; tilesSeen = s.tiles; buildBase(s); resetFog(); }
    else if (s.tiles !== tilesSeen) { tilesSeen = s.tiles; buildBase(s); }   // grilles levées
    if (role === "hero") reveal(s);
    draw(s, now);
  }
  requestAnimationFrame(frame);
}
