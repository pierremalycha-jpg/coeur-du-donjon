// ─────────────────────────────────────────────────────────────
//  Ce qui se passe dans le donjon, côté Maître :
//  • annonces (« Les héros ont actionné un levier ! Plus que deux »),
//  • journal des événements sous la minimap (clic = la caméra y va),
//  • flèches au bord de l'écran vers les héros hors champ (clic = y aller).
// ─────────────────────────────────────────────────────────────
import { HERO_COLORS, MONSTERS, TILE, isBoss } from "../../shared/constants";
import type { GameScene } from "./GameScene";
import { PIXEL_FONT } from "./fonts";
import { noteEventAt } from "./feed";
import { play } from "./sfx";
import "./dmwatch.css";

const hex = (c: number) => "#" + c.toString(16).padStart(6, "0");
const NUM = ["zéro", "un", "deux", "trois", "quatre", "cinq"];
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

let measuredAt = -1e9;
let measured: { hud: DOMRect | null; top: DOMRect | null; minimap: DOMRect | null } = { hud: null, top: null, minimap: null };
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
    if (at) { li.classList.add("link"); li.title = "Clic : la caméra y va (X : dernier événement)"; li.onclick = () => panTo(at.x, at.y); noteEventAt(at.x, at.y); }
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
      case "escape":
        log(`Un pillard s'échappe ! (${m.n}/${m.of})`, "#ff783c", at);
        if (m.of - m.n === 3) announce("L'invasion approche !", `Plus que ${NUM[3]} pillards et le monde extérieur est à toi`, "good", at);
        break;
      case "barricade": log("Les héros ont réparé la barricade", "#e8b65a", at); break;
      case "item":
        if (m.k === "potion") break;
        log(`${heroName(m.id)} ouvre un coffre${m.n ? ` : <b>${esc(m.n)}</b>` : ""}`, heroColor(m.id), at);
        break;
      case "lairdown":
        announce("Un repaire est tombé !", "Les héros l'ont détruit : pose-en un autre plus loin", "warn", at);
        log("Les héros ont détruit un repaire", "#ff783c", at);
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
      case "chasm": log(`${heroName(m.id)} chute dans le gouffre !`, "#5fd07a", at); break;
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
    // les mesures de l'interface forcent une mise en page : on ne les refait que deux fois par seconde
    const nowMs = performance.now();
    if (nowMs - measuredAt > 500) {
      measuredAt = nowMs;
      const rect = (id: string) => { const e = document.getElementById(id); return e && e.offsetParent ? e.getBoundingClientRect() : null; };
      measured = { hud: rect("dm-hud"), top: rect("top"), minimap: rect("minimap") };
    }
    const hudTop = measured.hud ? measured.hud.top : H;
    const L = 30, T = 30, R = W - 30, B = Math.min(H - 30, hudTop - 26);
    const cx = W / 2, cy = (T + B) / 2;
    // ni sur le chrono / la barre du cœur, ni sur la minimap et le journal
    const top = measured.top, mm = measured.minimap;
    const seen = new Set<string>();
    const place = (key: string, x: number, y: number, col: string, glyph: string, sub: string, title: string, cls: string) => {
      const sx = (x - wv.x) * z, sy = (y - wv.y) * z;
      if (sx > L - 10 && sx < R + 10 && sy > T - 10 && sy < B + 10) return;   // à l'écran
      seen.add(key);
      let el = arrowEls.get(key);
      if (!el) {
        el = document.createElement("button");
        el.className = "dm-arrow " + cls;
        el.innerHTML = `<span class="tip"></span><b></b><small></small>`;
        arrows.append(el); arrowEls.set(key, el);
      }
      el.onclick = () => panTo(x, y);
      const dx = sx - cx, dy = sy - cy;
      const k = Math.min(dx ? ((dx > 0 ? R : L) - cx) / dx : Infinity, dy ? ((dy > 0 ? B : T) - cy) / dy : Infinity);
      let ex = cx + dx * k, ey = cy + dy * k;
      if (top && ex > top.left - 20 && ex < top.right + 20 && ey < top.bottom + 22) ey = top.bottom + 22;
      if (mm && ex > mm.left - 24 && ey < mm.bottom + 20) ex = mm.left - 24;
      el.style.setProperty("--c", col);
      el.style.transform = `translate(${ex}px, ${ey}px)`;
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      el.querySelector("b")!.textContent = glyph;
      el.querySelector("small")!.textContent = sub;
      el.title = title;
    };
    const dist = (x: number, y: number) => `${Math.round(Math.hypot(x - wv.centerX, y - wv.centerY) / TILE)} m`;
    s.players.forEach((p: any, id: string) => {
      if (p.role !== "hero" || !p.alive) return;
      const v = scene.heroes.get(id);
      const x = v ? v.rx : p.x, y = v ? v.ry : p.y;
      place(id, x, y, hex(HERO_COLORS[p.color % 4]), (p.name || "?").slice(0, 1).toUpperCase(), dist(x, y), `${p.name} — clic : la caméra y va`, "hero");
    });
    // objectifs à défendre : leviers pas encore actionnés, et le cœur
    s.features.forEach((f: any, id: string) => {
      if (f.kind !== "lever" || f.v >= 2) return;
      place("lv" + id, f.x, f.y, f.v > 0 ? "#ff5030" : "#ffd65a", "L", dist(f.x, f.y), "Levier — clic : la caméra y va", "obj");
    });
    place("heart", s.heart.x, s.heart.y, "#ff3048", "♥", dist(s.heart.x, s.heart.y), "Cœur du donjon — clic : la caméra y va", "obj heart");
    for (const [id, el] of arrowEls) if (!seen.has(id)) { el.remove(); arrowEls.delete(id); }
  }

  // ── Balises sur la carte : leviers et cœur, visibles de loin ─
  let gfx: any = null;
  const labels = new Map<string, any>();
  function label(key: string, text: string, color: string) {
    let t = labels.get(key);
    if (!t || !t.scene) {
      t = scene.add.text(0, 0, text, { fontFamily: PIXEL_FONT, fontSize: "15px", color, stroke: "#000", strokeThickness: 4, resolution: 2 }).setOrigin(0.5, 1).setDepth(62);
      labels.set(key, t);
    }
    t.setText(text).setColor(color).setVisible(true);
    return t;
  }
  function updateBeacons(now: number) {
    const s = state();
    const on = isDm() && !!s?.tiles && !!s.heart && (s.phase === "prep" || s.phase === "run") && !!scene.sys?.displayList;
    if (!on) { gfx?.clear?.(); labels.forEach((t) => t.scene && t.setVisible(false)); return; }
    if (!gfx || !gfx.scene) gfx = scene.add.graphics().setDepth(61);
    gfx.clear();
    labels.forEach((t) => t.scene && t.setVisible(false));
    const z = scene.cameras.main.zoom, k = 1 / z;   // tailles « écran » constantes quel que soit le zoom
    const pu = 0.5 + 0.5 * Math.sin(now / 260);
    s.features.forEach((f: any, id: string) => {
      if (f.kind !== "lever") return;
      const done = f.v >= 2;
      if (done) {
        gfx.lineStyle(2 * k, 0x8a8a8a, 0.6).strokeCircle(f.x, f.y, 22 * k);
        label("lv" + id, "levier ✓", "#a0a0a0").setPosition(f.x, f.y - 26 * k).setScale(k * 0.8);
        return;
      }
      const R = Math.max(40, 30 * k);
      const hot = f.v > 0;
      const col = hot ? 0xff5030 : 0xffd65a;
      gfx.fillStyle(col, 0.08 + 0.06 * pu).fillCircle(f.x, f.y, R);
      gfx.lineStyle(3 * k, col, 0.55 + 0.4 * pu).strokeCircle(f.x, f.y, R);
      gfx.lineStyle(2 * k, col, 0.35 * (1 - pu)).strokeCircle(f.x, f.y, R + 14 * k * pu);
      if (hot) {
        // jauge : un héros est en train de l'actionner
        gfx.lineStyle(6 * k, 0xff5030, 0.95);
        gfx.beginPath(); gfx.arc(f.x, f.y, R + 6 * k, -Math.PI / 2, -Math.PI / 2 + f.v * Math.PI * 2); gfx.strokePath();
      }
      label("lv" + id, hot ? "LEVIER ATTAQUÉ !" : "LEVIER", hot ? "#ff7a5a" : "#ffd65a").setPosition(f.x, f.y - R - 6 * k).setScale(k);
    });
    const h = s.heart, R = Math.max(70, 44 * k);
    gfx.fillStyle(0xff2040, 0.07 + 0.05 * pu).fillCircle(h.x, h.y, R);
    gfx.lineStyle(3.5 * k, 0xff3048, 0.6 + 0.35 * pu).strokeCircle(h.x, h.y, R);
    gfx.lineStyle(2 * k, 0xff3048, 0.4 * (1 - pu)).strokeCircle(h.x, h.y, R + 18 * k * pu);
    const pct = h.maxHp ? Math.round((100 * h.hp) / h.maxHp) : 100;
    label("heart", `CŒUR DU DONJON · ${pct} %`, "#ff6a7a").setPosition(h.x, h.y - R - 6 * k).setScale(k);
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
    updateBeacons(performance.now());
  }
  requestAnimationFrame(frame);
}
