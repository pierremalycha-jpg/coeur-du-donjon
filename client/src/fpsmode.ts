// ─────────────────────────────────────────────────────────────
//  Mode « première personne » du héros local : relie la scène
//  Phaser (qui reste l'unique source de vérité : réseau, prédiction,
//  objets du jeu) à la vue en raycasting (fps.ts).
//  - commandes : souris (regard, pointeur capturé), ZQSD/WASD relatifs
//    au regard, flèches gauche/droite pour tourner ;
//  - sprites : héros (avec leur arme), monstres, projectiles, coffres,
//    leviers, cœur, main du Maître… lus dans les vues de la scène ;
//  - premier plan : arme de la classe, réticule, repères de coups,
//    chiffres de dégâts, noms des alliés.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import { CLASSES, HERO_COLORS, INVASION, MST, MONSTERS, TILE, isBoss, type HeroClass, type MonsterKind } from "../../shared/constants";
import { WALL } from "../../shared/dungeon";
import { FpsView, SPRITE_K, type Decal, type Sprite3D, type Tex } from "./fps";
import { fpWeapon } from "./weapons";
import { PIXEL_FONT } from "./fonts";
import { settings } from "./settings";
import { heroTexKey } from "./textures";
import type { HeroDir } from "./pixelart";
import type { GameScene } from "./GameScene";

const wrap = (a: number) => Phaser.Math.Angle.Wrap(a);
const LOW_H = 225;                 // hauteur de la vue basse résolution (pixels)
const SENS = 0.0026;               // radians par pixel de souris (× réglage)
const TURN = 2.6;                  // radians/s aux flèches

interface Float { x: number; y: number; text: string; color: string; size: number; t: number; dur: number; dx: number }
interface Flash { x: number; y: number; color: number; r: number; t: number; dur: number; ring: boolean }

export class FpsMode {
  view?: FpsView;
  hud?: HTMLCanvasElement;
  hctx?: CanvasRenderingContext2D;
  active = false;
  locked = false;
  /** Angle du regard (radians, repère du jeu). */
  yaw = 0;
  private levelKey = "";
  private gridRef: unknown = null;
  private expectUnlock = false;
  private bobT = 0; private bobK = 0;
  private swingT = 0; private swingDur = 0.25; private fin = false;
  private skillT = 0; private skillCls = "";
  private hurts: { a: number; t: number }[] = [];
  private floats: Float[] = [];
  private flashes: Flash[] = [];
  private texCache = new Map<string, Tex>();
  private deadT = 0;
  private lookX = 0;
  /** Appelé quand le joueur libère la souris (Échap) en pleine partie : la scène ouvre la pause. */
  onLockLost: () => void = () => {};
  /** Vrai quand un menu ou un choix d'amélioration demande la souris. */
  isBlocked: () => boolean = () => false;

  constructor(private sc: GameScene) {}

  /** Écouteurs d'entrée (appelé à la fin de GameScene.create). */
  install() {
    const sc = this.sc;
    sc.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (this.active && this.locked) this.lookX += p.movementX;
    });
    sc.input.on("pointerdown", () => {
      if (!this.active || this.locked) return;
      // ce clic sert à reprendre la souris : il ne frappe pas
      sc.wantAtk = false; sc.wantSkill = false;
      if (!this.isBlocked()) sc.input.mouse?.requestPointerLock();
    });
    document.addEventListener("pointerlockchange", () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === sc.game.canvas;
      if (was && !this.locked && this.active && !this.expectUnlock) this.onLockLost();
      this.expectUnlock = false;
    });
    window.addEventListener("resize", () => { if (this.active) this.rebuildView(); });
  }

  get wanted() {
    const sc = this.sc;
    return sc.role === "hero" && settings.heroView === "fps" && !!sc.grid;
  }

  // ── Activation ─────────────────────────────────────────────
  private activate() {
    this.active = true;
    this.rebuildView();
    this.sc.cameras.main.setVisible(false);
    document.body.classList.add("fps");
    this.yaw = this.bestYaw();
  }
  deactivate() {
    if (!this.active) return;
    this.active = false;
    this.view?.destroy(); this.view = undefined;
    this.hud?.remove(); this.hud = undefined;
    this.levelKey = "";
    this.sc.cameras.main.setVisible(true);
    document.body.classList.remove("fps");
    if (this.locked) { this.expectUnlock = true; document.exitPointerLock(); }
  }
  private rebuildView() {
    const parent = document.getElementById("game")!;
    this.view?.destroy();
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.view = new FpsView(parent, Math.round(LOW_H * Math.min(2.4, Math.max(1, aspect))), LOW_H);
    this.levelKey = ""; this.gridRef = null;
    if (!this.hud) {
      this.hud = document.createElement("canvas");
      this.hud.className = "fps-hud";
      parent.appendChild(this.hud);
      this.hctx = this.hud.getContext("2d")!;
    }
    this.hud.width = window.innerWidth; this.hud.height = window.innerHeight;
  }

  /** Direction la plus dégagée autour du héros (à l'arrivée et après une réapparition). */
  private bestYaw() {
    const sc = this.sc, g = sc.grid!;
    let best = 0, bestD = -1;
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      let d = 0;
      while (d < 20 && g.isFloorAt(sc.pred.x + Math.cos(a) * d * TILE, sc.pred.y + Math.sin(a) * d * TILE)) d += 0.25;
      if (d > bestD) { bestD = d; best = a; }
    }
    return best;
  }

  // ── Entrées : appelé par updateLocalHero ─────────────────────
  /** Déplacement (repère du monde) et visée à partir du clavier et de la souris. */
  input(dt: number): { mx: number; my: number; aim: number; held: boolean } {
    const k = this.sc.keys;
    this.yaw = wrap(this.yaw + this.lookX * SENS * settings.mouseSens);
    this.lookX = 0;
    if (k.left.isDown) this.yaw = wrap(this.yaw - TURN * dt);
    if (k.right.isDown) this.yaw = wrap(this.yaw + TURN * dt);
    const fwd = (k.w.isDown || k.z.isDown || k.up.isDown ? 1 : 0) - (k.s.isDown || k.down.isDown ? 1 : 0);
    const str = (k.d.isDown ? 1 : 0) - (k.a.isDown || k.q.isDown ? 1 : 0);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let mx = c * fwd - s * str, my = s * fwd + c * str;
    const l = Math.hypot(mx, my);
    if (l > 1) { mx /= l; my /= l; }
    const held = this.locked && this.sc.input.activePointer.leftButtonDown();
    return { mx, my, aim: this.yaw, held };
  }

  // ── Évènements de la scène ───────────────────────────────────
  onSwing(fin: boolean, cls: string) {
    this.swingDur = classOf(cls).attack === "melee" ? (fin ? 0.34 : 0.24) : 0.2;
    this.swingT = this.swingDur; this.fin = fin;
  }
  onSkill(cls: string) { this.skillT = 0.6; this.skillCls = cls; }
  onFloat(x: number, y: number, text: string, color: string, size: number, dur: number) {
    if (!this.active) return;
    this.floats.push({ x, y, text, color, size, t: 0, dur: dur / 1000, dx: (Math.random() - 0.5) * 0.3 });
    if (this.floats.length > 40) this.floats.shift();
  }
  onFlash(x: number, y: number, color: number, r: number, dur: number, ring: boolean) {
    if (!this.active) return;
    this.flashes.push({ x, y, color, r, t: 0, dur: dur / 1000, ring });
    if (this.flashes.length > 30) this.flashes.shift();
  }
  /** Coup reçu : repère rouge du côté d'où il vient (ennemi ou projectile le plus proche). */
  onHurt() {
    if (!this.active) return;
    const sc = this.sc, s = sc.state, x = sc.pred.x, y = sc.pred.y;
    let best = Infinity, bx = 0, by = 0;
    const look = (ex: number, ey: number) => {
      const d = Math.hypot(ex - x, ey - y);
      if (d < best) { best = d; bx = ex; by = ey; }
    };
    s.monsters?.forEach((m: any) => { if (m.kind !== "lair" && m.hp > 0) look(m.x, m.y); });
    s.projectiles?.forEach((p: any) => { if (!String(p.kind).startsWith("h_") && p.kind !== "fire") look(p.x, p.y); });
    if (best < 12 * TILE) this.hurts.push({ a: Math.atan2(by - y, bx - x), t: 0 });
  }

  // ── Image ────────────────────────────────────────────────────
  /** Appelé à la fin de GameScene.update. */
  frame(dt: number) {
    if (this.wanted !== this.active) { if (this.wanted) this.activate(); else this.deactivate(); }
    if (!this.active || !this.view) return;
    const sc = this.sc, s = sc.state, view = this.view;
    // libère la souris pour les menus et les choix d'amélioration
    if (this.locked && this.isBlocked()) { this.expectUnlock = true; document.exitPointerLock(); }

    if (sc.mapKey !== this.levelKey) {
      this.levelKey = sc.mapKey;
      view.setLevel(sc.grid!, sc.biome, s.seed ?? 1, sc.torchGlows.map((g) => ({ x: g.x, y: g.y })));
      view.setExit(this.exitTile());
      this.gridRef = sc.grid;
    } else if (sc.grid !== this.gridRef) { view.setGrid(sc.grid!); this.gridRef = sc.grid; }

    const meP = s.players.get(sc.me);
    const me = sc.heroes.get(sc.me);
    const alive = !!meP?.alive;
    if (alive && this.deadT > 0) this.yaw = this.bestYaw();
    this.deadT = alive ? 0 : this.deadT + dt;
    const cx = me ? me.rx : sc.pred.x, cy = me ? me.ry : sc.pred.y;
    // balancement de la marche
    const moving = Math.hypot(sc.localMove.x, sc.localMove.y) > 0.1 && alive;
    this.bobK += ((moving ? 1 : 0) - this.bobK) * Math.min(1, dt * 8);
    this.bobT += dt * 9.5 * (meP?.speed ?? 160) / 160;
    const bob = Math.abs(Math.sin(this.bobT)) * 2.2 * this.bobK;
    // secousses de la scène (coups, explosions)
    let shx = 0, shy = 0;
    if (sc.time.now < sc.shakeEnd && settings.shake > 0) {
      const a = sc.shakeAmp * settings.shake * 900;
      shx = (Math.random() - 0.5) * a; shy = (Math.random() - 0.5) * a;
    }
    const t = sc.time.now / 1000;

    const sprites: Sprite3D[] = [];
    const lights: { x: number; y: number; r: number; k: number }[] = [];
    const decals: Decal[] = [];
    this.gather(sprites, lights, decals, cx, cy, dt);

    const dead = this.deadT > 0;
    view.render(
      { x: cx, y: cy, a: this.yaw + shx * 0.004, bob: bob - shy, eye: dead ? Math.max(0.12, 0.6 - this.deadT * 1.6) : 0.6 },
      sprites,
      { vision: (sc.heroCanSeeR / 0.92) / TILE, t, lights, decals, exitPlanks: Math.ceil((s.barricade ?? 1) * 4 - 0.01), exitAlarm: this.scoutCount() > 0 },
    );
    this.drawWeapon(dt, meP, bob);
    this.drawHud(dt, sprites, dead);
  }

  /** Tuile de mur qui porte la porte du donjon (le seuil est contre le mur ouest). */
  private exitTile() {
    const s = this.sc.state, g = this.sc.grid!;
    if (!(s.exitX > 0)) return -1;
    const ty = Math.floor(s.exitY / TILE);
    for (let tx = Math.floor(s.exitX / TILE); tx >= 0; tx--) if (g.tileAt(tx, ty) === WALL) return ty * g.w + tx;
    return -1;
  }
  private scoutCount() {
    let n = 0;
    this.sc.state.monsters?.forEach((m: any) => { if (m.kind === "scout") n++; });
    return n;
  }

  // ── Sprites et lumières lus dans la scène ───────────────────
  private gather(out: Sprite3D[], lights: { x: number; y: number; r: number; k: number }[], decals: Decal[], cx: number, cy: number, dt: number) {
    const sc = this.sc, s = sc.state;
    const near = (x: number, y: number, r = 14) => Math.abs(x - cx) < r * TILE && Math.abs(y - cy) < r * TILE;
    const add = (img: Phaser.GameObjects.Image, x = img.x, y = img.y, extra: Partial<Sprite3D> = {}) => {
      if (!img.visible || img.alpha < 0.04 || !near(x, y)) return null;
      const tex = this.texOf(img);
      if (!tex) return null;
      const tintFill = (img as any).tintFill as boolean;
      const tint = (img as any).tintTopLeft as number;
      const lying = Math.abs(Math.sin(img.rotation)) > 0.7 && !(img.blendMode === Phaser.BlendModes.ADD);
      const sp: Sprite3D = {
        tex, x, y,
        size: Math.abs(img.displayHeight) * SPRITE_K * (lying ? 0.45 : 1),
        wk: lying ? 2 : Math.abs(img.scaleX / (img.scaleY || 1)),
        flip: img.flipX, alpha: img.alpha,
        bright: img.blendMode === Phaser.BlendModes.ADD,
        ...(tintFill ? { fill: tint } : tint !== 0xffffff ? { tint } : {}),
        ...extra,
      };
      out.push(sp);
      return sp;
    };

    // Héros (les autres) : silhouette + arme, orientée selon leur regard
    sc.heroes.forEach((v, id) => {
      if (id === sc.me || !near(v.rx, v.ry)) return;
      const p = s.players.get(id);
      if (!p) return;
      const toMe = Math.atan2(cy - v.ry, cx - v.rx);
      const d = wrap(v.wAng - toMe);
      let dir: HeroDir = "side";
      if (Math.abs(d) < 0.9) dir = "down"; else if (Math.abs(d) > 2.25) dir = "up";
      const flip = dir === "side" && Math.sin(v.wAng - this.yaw) < 0;
      const m = /_(\d)$/.exec(v.body.texture.key);
      const f = m ? Number(m[1]) : 0;
      const base = `hero_${p.cls}_${p.color % 4}`;
      const atk = v.swingT > 0;
      const tex = this.heroTex(base, p.cls, dir, f, atk);
      if (!tex) return;
      // un allié collé à la caméra devient translucide (il ne bouche pas la vue)
      const close = Math.hypot(v.rx - cx, v.ry - cy) / TILE;
      const sp: Sprite3D = {
        tex, x: v.rx, y: v.ry, flip, alpha: v.c.alpha * (close < 1.6 ? 0.25 + 0.75 * Math.max(0, (close - 0.6)) : 1),
        size: tex.h * SPRITE_K,
        ...(p.alive ? {} : { tint: 0x707070 }),
        ...(v.hurtT > 0.6 ? { flash: (v.hurtT - 0.6) * 2 } : {}),
        label: { name: p.name, hp: p.alive ? p.hp / Math.max(1, p.maxHp) : -1, color: HERO_COLORS[p.color % 4] },
      };
      out.push(sp);
      const l = sc.heroLights.get(id);
      lights.push({ x: v.rx, y: v.ry, r: (l ? l.displayWidth / 2 : 3 * TILE), k: 0.45 });
    });

    // Monstres (et repaires), le monstre incarné par le Maître brille
    const possessed = s.possessed && s.possessId ? s.possessId : "";
    sc.monsters.forEach((v, id) => {
      const m = s.monsters.get(id);
      const sp = add(v.img, v.img.x, v.img.y + (m ? 0 : 0));
      if (!sp) return;
      if (m) {
        // regarde à gauche ou à droite de l'écran selon sa direction
        if (m.kind !== "spider" && m.kind !== "spiderling" && m.kind !== "lair") sp.flip = Math.sin(m.dir - this.yaw) < 0;
        if (m.hp > 0 && m.hp < m.maxHp && m.kind !== "lair") sp.label = { name: "", hp: m.hp / m.maxHp, color: 0xd83030 };
        if (isBoss(m.kind)) sp.label = { name: "", hp: m.hp / m.maxHp, color: 0xd83030, boss: true };
        if (id === possessed) {
          sp.aura = 0x9a6cff;
          lights.push({ x: m.x, y: m.y, r: 3 * TILE, k: 0.5 });
        }
        // attaque en préparation : un cercle rouge au sol (de quoi esquiver sans la vue de dessus)
        if (m.st === MST.WINDUP && m.kind !== "lair") {
          const def = MONSTERS[m.kind as MonsterKind];
          const prog = Math.min(1, (m.stT ?? 0) / Math.max(0.1, def?.windup ?? 0.5));
          if (isBoss(m.kind) && (m.ax || m.ay)) decals.push({ x: m.ax, y: m.ay, r: 70, color: 0xff3030, a: 0.25 + 0.4 * prog });
          else if (def && def.range < 3 * TILE) decals.push({ x: m.x, y: m.y, r: def.range + def.radius, color: 0xff3030, a: 0.15 + 0.3 * prog });
        }
      }
    });

    // Projectiles : le feu et les âmes éclairent
    sc.projs.forEach((img) => {
      const sp = add(img);
      if (!sp) return;
      sp.z = 0.35;
      if (sp.bright) { sp.size = Math.max(sp.size ?? 0, 0.35); lights.push({ x: img.x, y: img.y, r: 2.2 * TILE, k: 0.6 }); }
    });
    // Coffres, potions
    sc.pickups.forEach((img) => add(img));
    // Pièges et toiles : posés au sol
    sc.traps.forEach((img) => {
      if (!img.visible || !near(img.x, img.y, 10)) return;
      const tex = this.texOf(img);
      if (tex) decals.push({ x: img.x, y: img.y, r: Math.max(img.displayWidth, img.displayHeight) / 2, tex, a: img.alpha, tint: (img as any).tintTopLeft });
      if (img.texture.key === "flames_grate") { /* les flammes sont des sprites lumineux à part */ }
    });
    sc.zones.forEach((img) => {
      if (!img.visible || !near(img.x, img.y, 10)) return;
      const tex = this.texOf(img);
      if (tex) decals.push({ x: img.x, y: img.y, r: img.displayWidth / 2, tex, a: img.alpha * 0.9 });
    });
    // Salles spéciales : fontaine, autel, leviers…
    sc.feats.forEach((v) => {
      const sp = add(v.img);
      if (sp && v.img.texture.key === "gold") sp.size = 0.35;
      for (const d of v.deco) add(d);
      if (v.glow.visible && near(v.glow.x, v.glow.y)) lights.push({ x: v.glow.x, y: v.glow.y, r: v.glow.displayWidth / 2, k: 0.5 * v.glow.alpha });
    });
    // Cœur du donjon
    if (sc.heartImg) {
      const sp = add(sc.heartImg);
      if (sp) { sp.size = 1.0; sp.bright = true; }
      if (sc.heartImg.visible) lights.push({ x: sc.heartImg.x, y: sc.heartImg.y, r: 5 * TILE, k: 0.8 });
    }
    // Objets suivis à part par la scène (main du Maître, flammes des pièges…)
    for (const e of sc.fpsExtras) {
      if (!e.img.active) continue;
      const sp = add(e.img, e.gx, e.gy, { z: e.z?.() ?? 0 });
      if (sp && e.size) sp.size = e.size;
    }
    // Éclairs des effets (explosions, sorts, coups) : lumière + boule ou anneau
    for (const f of this.flashes) {
      f.t += dt;
      const k = Math.max(0, 1 - f.t / f.dur);
      if (f.ring) decals.push({ x: f.x, y: f.y, r: f.r * (0.2 + 0.8 * (f.t / f.dur)), color: f.color, a: 0.8 * k, ring: true });
      lights.push({ x: f.x, y: f.y, r: Math.max(2 * TILE, f.r * 1.5), k: 0.9 * k });
    }
    this.flashes = this.flashes.filter((f) => f.t < f.dur);
    // invasion : zone où les héros réparent la barricade
    if (s.exitX > 0 && s.barricade < 1 && s.phase === "run") decals.push({ x: s.exitX, y: s.exitY, r: INVASION.repairR, color: 0xffd080, a: 0.55, ring: true });
    // les flammes des pièges éclairent
    sc.traps.forEach((img) => { if (img.texture.key === "flames_grate" && img.visible && (img as any).tintTopLeft !== 0xffffff) lights.push({ x: img.x, y: img.y, r: 2.5 * TILE, k: 0.4 }); });
  }

  /** Texture lisible d'une image Phaser (image de l'atlas découpée, en cache). */
  texOf(img: Phaser.GameObjects.Image): Tex | null {
    const fr = img.frame;
    if (!fr) return null;
    const key = `${img.texture.key}#${fr.name}`;
    let t = this.texCache.get(key);
    if (t) return t;
    const src = fr.source.image as HTMLCanvasElement | HTMLImageElement | undefined;
    if (!src || !(src as any).width) return null;
    const w = Math.max(1, fr.cutWidth), h = Math.max(1, fr.cutHeight);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    try { g.drawImage(src, fr.cutX, fr.cutY, w, h, 0, 0, w, h); } catch { return null; }
    t = { w, h, px: new Uint32Array(g.getImageData(0, 0, w, h).data.buffer) };
    this.texCache.set(key, t);
    return t;
  }

  /** Héros vu par un autre joueur : corps + arme en main (au repos ou en train de frapper). */
  private heroTex(base: string, cls: string, dir: HeroDir, f: number, atk: boolean): Tex | null {
    const key = `H:${base}:${dir}:${f}:${atk ? 1 : 0}`;
    let t = this.texCache.get(key);
    if (t) return t;
    const tm = this.sc.textures;
    const bk = heroTexKey(base, dir, f);
    if (!tm.exists(bk) || !tm.exists(`w_${cls}`)) return null;
    const body = tm.get(bk).getSourceImage() as HTMLCanvasElement;
    const wpn = tm.get(`w_${cls}`).getSourceImage() as HTMLCanvasElement;
    const PAD = 14;
    const W = body.width + PAD * 2, H = body.height + PAD;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    const bx = PAD, by = PAD;
    const bow = cls === "ranger";
    // main qui tient l'arme : à gauche de l'image vu de face, à droite vu de dos, devant de profil
    const hx = dir === "down" ? bx + 4 : dir === "up" ? bx + body.width - 5 : bx + body.width * 0.6;
    const hy = by + body.height * 0.58;
    // angle : arme dressée au repos ; abaissée vers l'avant pendant un coup
    let ang = bow ? 0 : -Math.PI / 2 + (dir === "side" ? 0.5 : dir === "down" ? -0.25 : 0.25);
    if (atk) ang = bow ? 0 : dir === "side" ? 0.35 : dir === "down" ? -1.2 : 1.2;
    const drawW = () => {
      g.save();
      g.translate(Math.round(hx), Math.round(hy));
      if (bow) {
        // arc tenu à la verticale, corde vers le corps
        if (dir === "up") g.scale(-1, 1);
        g.drawImage(wpn, -3, -wpn.height / 2);
      } else {
        g.rotate(ang);
        g.drawImage(wpn, -Math.round(wpn.width * 0.08), -Math.round(wpn.height / 2));
      }
      g.restore();
    };
    if (dir === "up") drawW();
    g.drawImage(body, bx, by);
    if (dir !== "up") drawW();
    // on retire les lignes vides du haut (l'étiquette du nom se pose juste au-dessus de la tête ou de l'arme)
    const full = new Uint32Array(g.getImageData(0, 0, W, H).data.buffer);
    let top = 0;
    while (top < H - 1 && !full.subarray(top * W, top * W + W).some((c) => (c >>> 24) > 100)) top++;
    t = { w: W, h: H - top, px: full.slice(top * W) };
    this.texCache.set(key, t);
    return t;
  }

  // ── Arme au premier plan ─────────────────────────────────────
  private drawWeapon(dt: number, meP: any, bob: number) {
    const view = this.view!, g = view.ctx;
    if (!meP) return;
    const cls = (meP.cls ?? "warrior") as HeroClass;
    const wp = fpWeapon(cls, HERO_COLORS[meP.color % 4]);
    const W = view.W, H = view.H;
    this.swingT = Math.max(0, this.swingT - dt);
    this.skillT = Math.max(0, this.skillT - dt);
    const sw = this.swingT > 0 ? 1 - this.swingT / this.swingDur : 0;   // 0 → 1 pendant le coup
    const alive = !!meP.alive;
    const drop = alive ? 0 : Math.min(1, this.deadT * 2) * 160;
    const bx = Math.sin(this.bobT * 0.5) * 3 * this.bobK, by = bob * 1.4 + drop;
    const t = this.sc.time.now / 1000;
    g.save();
    g.imageSmoothingEnabled = false;

    const img = this.pixCanvas(`fp:${cls}:${meP.color}`, wp.main);
    const off = wp.off ? this.pixCanvas(`fpo:${cls}:${meP.color}`, wp.off) : null;
    const melee = CLASSES[cls].attack === "melee";
    let px = W / 2 + 62 + bx, py = H - 34 + by, rot = 0, sc = 1;
    if (melee) {
      // coup : l'arme part de l'épaule et balaie vers la gauche
      if (sw > 0) {
        const e = sw < 0.25 ? -sw / 0.25 * 0.4 : -0.4 + (sw - 0.25) / 0.75 * (this.fin ? 2.3 : 1.7);
        rot = -e; px -= Math.sin(Math.min(1, sw * 1.4) * Math.PI) * (this.fin ? 120 : 80); py -= Math.sin(sw * Math.PI) * 18;
      }
      if (this.skillT > 0 && cls === "warrior") { const k = 1 - this.skillT / 0.6; rot = -k * Math.PI * 2.2; px -= Math.sin(k * Math.PI) * 120; }
      if (this.skillT > 0 && cls === "priest") { py += Math.sin((1 - this.skillT / 0.6) * Math.PI) * 30; }
    } else if (cls === "ranger") {
      px = W / 2 + 112 + bx; py = H / 2 + 92 + by;
      if (sw > 0) { px += Math.sin(sw * Math.PI) * 6; py += Math.sin(sw * Math.PI) * 5; }
    } else {
      // bâton : poussée vers l'avant au lancer
      if (sw > 0) { const k = Math.sin(sw * Math.PI); px -= k * 26; py -= k * 22; sc = 1 + k * 0.08; rot = -k * 0.15; }
      if (this.skillT > 0) { const k = Math.sin((1 - this.skillT / 0.6) * Math.PI); py -= k * 30; }
    }

    // main gauche : bouclier du guerrier, lumière du prêtre
    if (off) {
      const ox = W / 2 - 150 - bx * 0.6, oy = H - (cls === "warrior" ? 70 : 64) + by * 0.8;
      g.drawImage(off, Math.round(ox), Math.round(oy));
      if (cls === "priest") {
        const k = 0.75 + 0.25 * Math.sin(t * 5) + (this.skillT > 0 ? 1.2 * this.skillT : 0);
        this.glow(g, ox + 26, oy + 14, 16 + 8 * k, `rgba(255,236,150,${0.55 * Math.min(1, k)})`);
        this.glow(g, ox + 26, oy + 14, 6 + 3 * k, "rgba(255,255,230,0.95)");
      }
    }
    g.translate(Math.round(px), Math.round(py));
    g.rotate(rot);
    g.scale(sc, sc);
    g.drawImage(img, -wp.pivot[0], -wp.pivot[1]);
    // pointe du bâton : flamme vivante qui s'embrase au lancer
    if (cls === "mage") {
      const tx = wp.tip[0] - wp.pivot[0], ty = wp.tip[1] - wp.pivot[1];
      const k = 0.8 + 0.2 * Math.sin(t * 13) + (sw > 0 ? Math.sin(sw * Math.PI) * 1.2 : 0) + (this.skillT > 0 ? this.skillT * 2 : 0);
      const cold = this.skillT > 0;
      this.glow(g, tx, ty, 12 + 9 * k, cold ? `rgba(160,220,255,${0.5})` : `rgba(255,140,40,${0.45})`);
      this.glow(g, tx, ty - 2, 5 + 3 * k, cold ? "rgba(240,250,255,0.95)" : "rgba(255,240,170,0.95)");
    }
    g.restore();
  }
  private glow(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.save(); g.globalCompositeOperation = "lighter"; g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
  }
  private pixCache = new Map<string, HTMLCanvasElement>();
  private pixCanvas(key: string, p: { w: number; h: number; data: Uint8ClampedArray }) {
    let c = this.pixCache.get(key);
    if (c) return c;
    c = document.createElement("canvas");
    c.width = p.w; c.height = p.h;
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0);
    this.pixCache.set(key, c);
    return c;
  }

  // ── Interface par-dessus la vue (pleine résolution) ──────────
  private drawHud(dt: number, sprites: Sprite3D[], dead: boolean) {
    const hud = this.hud!, g = this.hctx!, view = this.view!;
    const W = hud.width, H = hud.height;
    const kx = W / view.W, ky = H / view.H;
    g.clearRect(0, 0, W, H);
    // noms et vie des alliés, vie des monstres blessés
    g.textAlign = "center";
    for (const s of sprites) {
      const o = s.out, L = s.label;
      if (!L || !o?.visible || o.depth > 9 || o.depth < 1.6) continue;
      const x = o.sx * kx, y = o.sy * ky - 6;
      const bw = L.boss ? 0 : Math.max(26, Math.min(70, 0.9 * o.scale * kx));
      if (L.hp >= 0 && bw) {
        g.fillStyle = "rgba(0,0,0,.7)"; g.fillRect(x - bw / 2 - 1, y - 5, bw + 2, 6);
        g.fillStyle = L.name ? "#58d068" : "#d83838"; g.fillRect(x - bw / 2, y - 4, bw * L.hp, 4);
      }
      if (L.name) {
        g.font = `bold 14px ${PIXEL_FONT}`;
        g.lineWidth = 4; g.strokeStyle = "#000"; g.strokeText(L.name, x, y - 10);
        g.fillStyle = "#" + L.color.toString(16).padStart(6, "0"); g.fillText(L.name, x, y - 10);
      }
    }
    // chiffres de dégâts et messages flottants
    for (const f of this.floats) {
      f.t += dt;
      const p = view.project(f.x, f.y, 0.7 + f.t * 0.8);
      if (!p) continue;
      const a = Math.max(0, 1 - f.t / f.dur);
      g.globalAlpha = a;
      g.font = `bold ${Math.round(f.size * Math.min(2, Math.max(0.8, p.scale / 40)))}px ${PIXEL_FONT}`;
      g.lineWidth = 4; g.strokeStyle = "#000";
      const x = p.sx * kx + f.dx * 40, y = p.sy * ky;
      g.strokeText(f.text, x, y); g.fillStyle = f.color; g.fillText(f.text, x, y);
    }
    g.globalAlpha = 1;
    this.floats = this.floats.filter((f) => f.t < f.dur);
    // réticule
    if (!dead) {
      const cx = W / 2, cy = H / 2;
      g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(cx - 3, cy - 3, 6, 6);
      g.fillStyle = "rgba(255,240,210,.9)"; g.fillRect(cx - 2, cy - 2, 4, 4);
    }
    // repères de coups reçus : arc rouge du côté de l'attaque
    for (const h of this.hurts) {
      h.t += dt;
      const rel = wrap(h.a - this.yaw) - Math.PI / 2;   // 0 = devant (haut de l'écran)
      const a = Math.max(0, 1 - h.t / 1.1);
      const R = Math.min(W, H) * 0.3;
      g.strokeStyle = `rgba(255,40,30,${0.85 * a})`; g.lineWidth = 10;
      g.beginPath(); g.arc(W / 2, H / 2, R, rel - 0.35, rel + 0.35); g.stroke();
    }
    this.hurts = this.hurts.filter((h) => h.t < 1.1);
    // invite à reprendre la souris
    if (!this.locked && !this.isBlocked() && !dead) {
      g.font = `bold 22px ${PIXEL_FONT}`;
      g.lineWidth = 5; g.strokeStyle = "#000";
      const txt = "Cliquez pour reprendre le contrôle";
      g.strokeText(txt, W / 2, H / 2 + 60); g.fillStyle = "#ffe8b0"; g.fillText(txt, W / 2, H / 2 + 60);
    }
  }
}

const classOf = (cls: string) => CLASSES[cls as HeroClass] ?? CLASSES.warrior;
