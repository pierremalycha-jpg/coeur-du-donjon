// ─────────────────────────────────────────────────────────────
//  Ce qui se passe dans le donjon, côté Maître :
//  • annonces (« Les héros ont actionné un levier ! Plus que deux »),
//  • journal des événements sous la minimap (clic = la caméra y va),
//  • flèches au bord de l'écran vers les héros hors champ (clic = y aller).
// ─────────────────────────────────────────────────────────────
import { HERO_COLORS, MONSTERS, TILE, isBoss } from "../../shared/constants";
import type { GameScene } from "./GameScene";
import { play } from "./sfx";
import "./dmwatch.css";

const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");
const NUM = ["zéro", "un", "deux", "trois", "quatre", "cinq"];
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function installDmWatch(scene: GameScene) {
  const body = document.body;
  const hud = document.getElementById("hud") ?? body;
  const ann = document.createElement("div"); ann.id = "dm-announce";
  const feed = document.createElement("ul"); feed.id = "dm-feed";
  const arrows = document.createElement("div"); arrows.id = "dm-arrows";
  hud.append(arrows, ann, feed);

  const isDm = () => scene.role === "dm";
  const state = () => scene.room?.state as any;
  const heroName = (id: string) => esc(state()?.players.get(id)?.name ?? "Un héros");
  const heroColor = (id: string) => { const p = state()?.players.get(id); return p ? hex(HERO_COLORS[p.color % 4]) : "#e8b65a"; };
  const panTo = (x: number, y: number) => { if (!scene.possessed) scene.cameras.main.pan(x, y, 450, "Sine.easeInOut", true); };

  // ── Annonce au centre ────────────────────────────────────────
  let annT = 0;
  function announce(title: string, sub: string, tone: "warn" | "good" | "info" = "warn", at?: { x: number; y: number }) {
    ann.className = tone;
    ann.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ""}${at ? `<em>clic : y aller</em>` : ""}`;
    ann.onclick = at ? () => panTo(at.x, at.y) : null;
    ann.classList.toggle("link", !!at);
    void ann.offsetWidth; ann.classList.add("show");
    clearTimeout(annT);
    annT = window.setTimeout(() => ann.classList.remove("show"), 3600);
  }

  // ── Journal ──────────────────────────────────────────────────
  function log(html: string, color = "#e8b65a", at?: { x: number; y: number }) {
    const li = document.createElement("li");
    li.innerHTML = `<i style="background:${color}"></i><span>${html}</span>`;
    if (at) { li.classList.add("link"); li.title = "Clic : la caméra y va"; li.onclick = () => panTo(at.x, at.y); }
    feed.prepend(li);
    while (feed.children.length > 6) feed.lastElementChild!.remove();
    window.setTimeout(() => li.classList.add("old"), 9000);
    window.setTimeout(() => li.remove(), 10000);
  }

  const throttle = new Map<string, number>();
  const once = (key: string, ms: number) => {
    const now = performance.now();
    if ((throttle.get(key) ?? -1e9) + ms > now) return false;
    throttle.set(key, now); return true;
  };

  function onFx(m: any) {
    if (!isDm()) return;
    const at = typeof m.x === "number" ? { x: m.x, y: m.y } : undefined;
    switch (m.t) {
      case "lever": {
        const left = m.of - m.n;
        if (left > 0) {
          announce("Les héros ont actionné un levier !", `Plus que ${NUM[left] ?? left} avant que la chambre du cœur s'ouvre`, "warn", at);
          log(`Levier actionné (${m.n}/${m.of})`, "#ffd65a", at);
          play("creak");
        } else log(`Dernier levier actionné (${m.n}/${m.of})`, "#ffd65a", at);
        break;
      }
      case "gates": log("Les grilles du cœur se lèvent", "#ff3048", at); break;
      case "item":
        if (m.k === "potion") break;
        log(`${heroName(m.id)} ouvre un coffre${m.n ? ` : <b>${esc(m.n)}</b>` : ""}`, heroColor(m.id), at);
        break;
      case "mimic": log(`Ta mimique mord ${heroName(m.id)} !`, "#b06bff", at); break;
      case "down": {
        const p = state()?.players.get(m.id);
        if (p?.role !== "hero") break;
        log(`<b>${heroName(m.id)}</b> est K.O. !`, "#5fd07a", at);
        break;
      }
      case "revive": log(`${heroName(m.id)} est relevé par le prêtre`, heroColor(m.id), at); break;
      case "lvl": log(`${heroName(m.id)} passe niveau ${m.l}`, heroColor(m.id)); break;
      case "read": log(`${heroName(m.id)} lit un grimoire : ${esc(m.n ?? "")}`, heroColor(m.id), at); break;
      case "forge": log(`${heroName(m.id)} forge son arme (+${m.l})`, heroColor(m.id), at); break;
      case "pact": log(`${heroName(m.id)} passe un pacte à l'autel`, "#b06bff", at); break;
      case "free": log("Le prisonnier s'est évadé", "#80f0a0", at); break;
      case "fall": log(`${heroName(m.id)} tombe dans une trappe !`, "#5fd07a", at); break;
      case "die":
        if (isBoss(m.k)) break;
        if (m.k === "brute" && once("brute", 4000)) log(`Ton ${MONSTERS.brute.name.toLowerCase()} est tombé`, "#a35cff", at);
        break;
      case "hit":
        // le cœur encaisse : alerte (au plus toutes les 12 s)
        if (m.h && once("heart", 12000)) {
          announce("Le cœur est attaqué !", "Les héros frappent le cœur du donjon", "warn", at);
          log("Le cœur est attaqué !", "#ff3048", at);
        }
        break;
    }
  }

  // un héros commence à actionner un levier : on prévient tout de suite (la jauge monte)
  const leverV = new Map<string, number>();
  let treasureWarned = false;
  function watchState() {
    const s = state();
    if (!s?.features || s.phase !== "run") { leverV.clear(); treasureWarned = false; return; }
    s.features.forEach((f: any, id: string) => {
      if (f.kind === "lever") {
        const prev = leverV.get(id) ?? 0;
        leverV.set(id, f.v);
        if (f.v > prev && prev === 0 && f.v < 1 && once("lever:" + id, 8000))
          log("Un héros actionne un levier…", "#ffd65a", { x: f.x, y: f.y });
      }
    });
    // un héros entre dans la salle au trésor
    if (!treasureWarned) s.features.forEach((f: any) => {
      if (f.kind !== "treasure") return;
      s.players.forEach((p: any, id: string) => {
        if (treasureWarned || p.role !== "hero" || !p.alive) return;
        const tx = Math.floor(p.x / TILE), ty = Math.floor(p.y / TILE);
        if (tx >= f.rx && ty >= f.ry && tx < f.rx + f.rw && ty < f.ry + f.rh) {
          treasureWarned = true;
          log(`${heroName(id)} entre dans la salle au trésor`, heroColor(id), { x: f.x, y: f.y });
        }
      });
    });
  }

  // ── Flèches vers les héros hors champ ────────────────────────
  const arrowEls = new Map<string, HTMLButtonElement>();
  function updateArrows() {
    const s = state();
    const on = isDm() && !!s?.tiles && (s.phase === "prep" || s.phase === "run") && body.dataset.screen === "game";
    arrows.classList.toggle("on", on);
    if (!on) return;
    const cam = scene.cameras.main, wv = cam.worldView, z = cam.zoom;
    const W = window.innerWidth, H = window.innerHeight;
    // on évite le panneau du Maître en bas de l'écran
    const hudEl = document.getElementById("dm-hud");
    const hudTop = hudEl && hudEl.offsetParent ? hudEl.getBoundingClientRect().top : H;
    const L = 30, T = 30, R = W - 30, B = Math.min(H - 30, hudTop - 26);
    const cx = W / 2, cy = (T + B) / 2;
    // ni sur le chrono / la barre du cœur, ni sur la minimap et le journal
    const rectOf = (id: string) => { const e = document.getElementById(id); return e && e.offsetParent ? e.getBoundingClientRect() : null; };
    const top = rectOf("top"), mm = rectOf("minimap");
    const seen = new Set<string>();
    s.players.forEach((p: any, id: string) => {
      if (p.role !== "hero" || !p.alive) return;
      const v = scene.heroes.get(id);
      const x = v ? v.rx : p.x, y = v ? v.ry : p.y;
      const sx = (x - wv.x) * z, sy = (y - wv.y) * z;
      if (sx > L - 10 && sx < R + 10 && sy > T - 10 && sy < B + 10) return;   // à l'écran
      seen.add(id);
      let el = arrowEls.get(id);
      if (!el) {
        el = document.createElement("button");
        el.className = "dm-arrow";
        el.innerHTML = `<span class="tip"></span><b></b><small></small>`;
        el.onclick = () => { const q = state()?.players.get(id); if (q) panTo(q.x, q.y); };
        arrows.append(el); arrowEls.set(id, el);
      }
      const dx = sx - cx, dy = sy - cy;
      const k = Math.min(dx ? ((dx > 0 ? R : L) - cx) / dx : Infinity, dy ? ((dy > 0 ? B : T) - cy) / dy : Infinity);
      let ex = cx + dx * k, ey = cy + dy * k;
      if (top && ex > top.left - 20 && ex < top.right + 20 && ey < top.bottom + 22) ey = top.bottom + 22;
      if (mm && ex > mm.left - 24 && ey < mm.bottom + 20) ex = mm.left - 24;
      const ang = Math.atan2(dy, dx);
      const col = hex(HERO_COLORS[p.color % 4]);
      el.style.setProperty("--c", col);
      el.style.transform = `translate(${ex}px, ${ey}px)`;
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${ang}rad)`;
      el.querySelector("b")!.textContent = (p.name || "?").slice(0, 1).toUpperCase();
      const dist = Math.round(Math.hypot(x - wv.centerX, y - wv.centerY) / TILE);
      el.querySelector("small")!.textContent = `${dist} m`;
      el.title = `${p.name} — clic : la caméra y va`;
    });
    for (const [id, el] of arrowEls) if (!seen.has(id)) { el.remove(); arrowEls.delete(id); }
  }

  // ── Branchement ──────────────────────────────────────────────
  let room: any = null;
  function frame() {
    requestAnimationFrame(frame);
    if (scene.room !== room) {
      room = scene.room;
      room?.onMessage("fx", onFx);   // un écouteur de plus, à côté de ceux du jeu
      feed.replaceChildren(); ann.classList.remove("show");
    }
    feed.classList.toggle("on", isDm() && state()?.phase === "run");
    if (!isDm()) ann.classList.remove("show");
    watchState();
    updateArrows();
  }
  requestAnimationFrame(frame);
}
