// ─────────────────────────────────────────────────────────────
//  Déplacement du héros — exécuté à l'identique sur le serveur
//  (autorité) et sur le client (prédiction + réconciliation).
// ─────────────────────────────────────────────────────────────
import { HERO, INPUT_DT, SLOW_MULT, TERRAIN } from "./constants";
import { CHASM, FLOOR, GATE, Grid, LAVA, WATER, moveCircle } from "./dungeon";
import { DM_MOVE, type ArenaPad } from "./deathmatch";

/** Champs de mouvement d'un héros (présents aussi dans le schéma réseau). */
export interface HeroMotion {
  x: number; y: number;
  dashT: number; dashCd: number;
  dashDx: number; dashDy: number;
  kbx: number; kby: number;
  speed: number;
  slow: number;   // s restantes de ralentissement (toile d'araignée)
  frozen: number; // s restantes de Gel : le héros ne bouge plus (le recul s'applique encore)
  held?: number;  // s restantes dans la poigne de la Main du Maître : ni pas ni esquive
  /** Vitesse de marche courante (px/s) : accélération et freinage façon doom-like (hors esquive et recul). */
  vx?: number; vy?: number;
  /** Deathmatch : hauteur (px) et vitesse verticale, posture (0 debout, 1 accroupi, 2 glissade), glissade en cours et sa recharge. */
  z?: number; vz?: number; pose?: number; slideT?: number; slideCd?: number;
}

/** Options de mouvement du deathmatch : saut, accroupi, glissade, tremplins, survol des gouffres. */
export interface MoveOpts {
  pads: ArenaPad[];
  /** Grille où gouffres et lave se franchissent (en l'air). */
  air: Grid;
  /** Bonus de vitesse (Célérité). */
  haste?: number;
}

/** Grille « vue d'en l'air » : gouffre et lave deviennent du sol (on les survole). */
export function airGrid(g: Grid) {
  return new Grid(g.w, g.h, g.tiles.map((t) => (t === CHASM || t === LAVA ? FLOOR : t === GATE ? GATE : t)));
}

/** Une entrée joueur, échantillonnée à pas fixe (INPUT_DT). */
export interface HeroInput {
  s: number;   // numéro de séquence
  mx: number;  // -1..1
  my: number;  // -1..1
  d: number;   // 1 = esquive demandée sur ce pas
  a: number;   // 1 = attaque demandée sur ce pas
  k: number;   // 1 = compétence spéciale demandée sur ce pas
  q?: number;  // 1 = sort de grimoire demandé sur ce pas
  b?: number;  // 1 = coup de pied demandé sur ce pas
  c?: number;  // archère : tir chargé relâché sur ce pas (charge 0..1)
  r: number;   // angle de visée (radians)
  j?: number;  // deathmatch : saut (touche tenue)
  cr?: number; // deathmatch : accroupi (touche tenue ; en pleine course, déclenche une glissade)
}

export function copyMotion(src: HeroMotion, dst: HeroMotion) {
  dst.x = src.x; dst.y = src.y;
  dst.dashT = src.dashT; dst.dashCd = src.dashCd;
  dst.dashDx = src.dashDx; dst.dashDy = src.dashDy;
  dst.kbx = src.kbx; dst.kby = src.kby;
  dst.speed = src.speed;
  dst.slow = src.slow;
  dst.frozen = src.frozen;
  dst.held = src.held ?? 0;
  dst.vx = src.vx ?? 0; dst.vy = src.vy ?? 0;
  dst.z = src.z ?? 0; dst.vz = src.vz ?? 0; dst.pose = src.pose ?? 0; dst.slideT = src.slideT ?? 0; dst.slideCd = src.slideCd ?? 0;
}

export function stepHero(m: HeroMotion, inp: HeroInput, g: Grid, dt = INPUT_DT, opts?: MoveOpts) {
  if (opts) return stepArena(m, inp, g, dt, opts);
  let mx = inp.mx, my = inp.my;
  const ice = m.frozen > 0 || (m.held ?? 0) > 0;
  if (ice) { mx = 0; my = 0; m.frozen = Math.max(0, m.frozen - dt); }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }

  if (m.dashCd > 0) m.dashCd = Math.max(0, m.dashCd - dt);

  // Déclenchement de l'esquive : direction du mouvement, sinon direction visée
  if (inp.d && !ice && m.dashCd <= 0 && m.dashT <= 0) {
    let ddx = mx, ddy = my;
    if (len < 0.1) { ddx = Math.cos(inp.r); ddy = Math.sin(inp.r); }
    const l = Math.hypot(ddx, ddy) || 1;
    m.dashDx = ddx / l; m.dashDy = ddy / l;
    m.dashT = HERO.dashTime;
    m.dashCd = HERO.dashCd;
  }

  // l'eau freine (même calcul des deux côtés : la prédiction reste exacte)
  const sp = (m.slow > 0 ? m.speed * SLOW_MULT : m.speed) * (g.terrainAt(m.x, m.y) === WATER ? TERRAIN.waterSlow : 1);
  let wx = m.vx ?? 0, wy = m.vy ?? 0;   // vitesse de marche
  let vx: number, vy: number;
  if (m.dashT > 0) {
    vx = m.dashDx * HERO.dashSpeed;
    vy = m.dashDy * HERO.dashSpeed;
    m.dashT = Math.max(0, m.dashT - dt);
    // en sortie d'esquive on repart à pleine allure dans sa direction (pas d'arrêt sec puis de relance)
    wx = m.dashDx * sp; wy = m.dashDy * sp;
  } else if (ice) {
    wx = 0; wy = 0;   // gelé ou tenu : immobile tout de suite
    vx = 0; vy = 0;
  } else {
    // Doom-like : forte accélération vers la vitesse voulue, freinage plus sec encore (arrêt ou demi-tour).
    // Intégration implicite (k·dt / (1 + k·dt)) : stable et sans exp(), le même résultat partout.
    const tx = mx * sp, ty = my * sp;
    const k = (tx !== 0 || ty !== 0) && tx * wx + ty * wy >= 0 ? HERO.accel : HERO.friction;
    const a = k * dt / (1 + k * dt);
    wx += (tx - wx) * a; wy += (ty - wy) * a;
    if (tx === 0 && ty === 0 && wx * wx + wy * wy < 64) { wx = 0; wy = 0; }   // sous 8 px/s : arrêté
    vx = wx; vy = wy;
  }
  if (m.slow > 0) m.slow = Math.max(0, m.slow - dt);

  // Recul (knockback) imposé par le serveur, amorti
  vx += m.kbx; vy += m.kby;
  const damp = Math.max(0, 1 - 9 * dt);
  m.kbx *= damp; m.kby *= damp;
  if (Math.abs(m.kbx) < 2) m.kbx = 0;
  if (Math.abs(m.kby) < 2) m.kby = 0;

  // Corps un peu plus large contre les murs (HERO.wallRadius) ; s'il chevauche déjà une paroi (poussé par
  // un monstre, une herse…), on reprend l'ancien rayon le temps de s'en dégager, sans jamais rester coincé.
  const r = g.circleHitsWall(m.x, m.y, HERO.wallRadius) ? Math.min(HERO.radius, HERO.wallRadius) - 4 : HERO.wallRadius;
  const p = moveCircle(g, m.x, m.y, vx * dt, vy * dt, r, HERO.cornerSlide);
  // contre un mur, la composante de marche qui y pousse est annulée (glissement propre, pas d'élan stocké)
  // (seulement si la marche va dans le sens bloqué : un recul contre le mur ne coupe pas la marche qui s'en éloigne)
  if (vx * wx > 0 && Math.abs(p.x - m.x) < Math.abs(vx * dt) * 0.5) wx = 0;
  if (vy * wy > 0 && Math.abs(p.y - m.y) < Math.abs(vy * dt) * 0.5) wy = 0;
  m.x = p.x; m.y = p.y;
  m.vx = wx; m.vy = wy;
}

/**
 * Deathmatch (11/12) : mouvement façon Quake, sur la même base que stepHero (accélération, esquive, recul).
 * - Espace : saut ; touche gardée, on rebondit à chaque réception et on gagne un peu de vitesse (bunny hop).
 * - En l'air : pas de freinage, on garde son élan ; on peut infléchir sa course (air strafe) sans dépasser sa vitesse.
 * - C (ou Ctrl) : accroupi (lent) ; en pleine course, une glissade rapide qui garde son élan si l'on saute.
 * - Tremplins : propulsent vers leur cible. Gouffres et lave se survolent ; y retomber est l'affaire du serveur.
 * Calcul pur et déterministe : la prédiction du client reste exacte.
 */
function stepArena(m: HeroMotion, inp: HeroInput, g: Grid, dt: number, o: MoveOpts) {
  const A = DM_MOVE;
  let mx = inp.mx, my = inp.my;
  const ice = m.frozen > 0 || (m.held ?? 0) > 0;
  if (ice) { mx = 0; my = 0; m.frozen = Math.max(0, m.frozen - dt); }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  let z = m.z ?? 0, vz = m.vz ?? 0, pose = m.pose ?? 0, slideT = m.slideT ?? 0, slideCd = m.slideCd ?? 0;
  let wx = m.vx ?? 0, wy = m.vy ?? 0;
  if (m.dashCd > 0) m.dashCd = Math.max(0, m.dashCd - dt);
  if (slideCd > 0) slideCd = Math.max(0, slideCd - dt);
  const ground = z <= 0;
  const base = m.speed * (1 + (o.haste ?? 0)) * (m.slow > 0 ? SLOW_MULT : 1);
  const sp = base * (ground && g.terrainAt(m.x, m.y) === WATER ? TERRAIN.waterSlow : 1);

  // esquive (Maj) : comme d'habitude, au sol comme en l'air
  if (inp.d && !ice && m.dashCd <= 0 && m.dashT <= 0) {
    let ddx = mx, ddy = my;
    if (len < 0.1) { ddx = Math.cos(inp.r); ddy = Math.sin(inp.r); }
    const l = Math.hypot(ddx, ddy) || 1;
    m.dashDx = ddx / l; m.dashDy = ddy / l;
    m.dashT = HERO.dashTime; m.dashCd = HERO.dashCd;
    pose = 0; slideT = 0;
  }

  // tremplin : au sol, sur la plaque → envolée vers sa cible
  if (ground && !ice) for (const p of o.pads) {
    if (Math.hypot(p.x - m.x, p.y - m.y) > A.padR) continue;
    const T = (2 * A.padV) / A.gravity;
    vz = A.padV; z = 0.01;
    wx = (p.tx - m.x) / T; wy = (p.ty - m.y) / T;
    pose = 0; slideT = 0;
    break;
  }

  if (z <= 0 && !ice) {
    // posture au sol
    if (inp.cr) {
      const cur = Math.hypot(wx, wy);
      if (pose === 0 && slideCd <= 0 && cur > sp * A.slideMin && m.dashT <= 0) {
        // glissade : élan dans la direction de la course
        const k = Math.max(cur, sp * A.slideSpeed) / (cur || 1);
        wx *= k; wy *= k;
        pose = 2; slideT = A.slideTime; slideCd = A.slideCd + A.slideTime;
      } else if (pose !== 2) pose = 1;
    } else pose = 0;
    // saut (touche gardée : rebond à chaque réception)
    if (inp.j) {
      vz = A.jumpV; z = 0.01;
      const cur = Math.hypot(wx, wy);
      if (len > 0.1 && cur > sp * 0.8) { const k = Math.min(cur * A.hopBoost, sp * A.hopMax) / cur; wx *= k; wy *= k; }
      pose = 0; slideT = 0;
    }
  }

  let vx: number, vy: number;
  if (m.dashT > 0) {
    vx = m.dashDx * HERO.dashSpeed; vy = m.dashDy * HERO.dashSpeed;
    m.dashT = Math.max(0, m.dashT - dt);
    const cur = Math.hypot(wx, wy);
    const keep = Math.max(cur, sp);
    wx = m.dashDx * keep; wy = m.dashDy * keep;
  } else if (ice) {
    wx = 0; wy = 0; vx = 0; vy = 0;
  } else if (z > 0) {
    // en l'air : on garde l'élan, la touche de direction n'ajoute de la vitesse que jusqu'à sp dans sa direction
    if (len > 0.1) {
      const dx = mx / Math.max(len, 1), dy = my / Math.max(len, 1);
      const proj = wx * dx + wy * dy;
      const add = Math.min(Math.max(0, sp * len - proj), A.airAccel * sp * dt);
      wx += dx * add; wy += dy * add;
    }
    vx = wx; vy = wy;
  } else if (pose === 2) {
    // glissade : peu de freinage, on peut à peine l'infléchir
    const a = A.slideFriction * dt / (1 + A.slideFriction * dt);
    wx -= wx * a; wy -= wy * a;
    if (len > 0.1) {
      const cur = Math.hypot(wx, wy), nx = wx + mx * sp * 2 * dt, ny = wy + my * sp * 2 * dt, l2 = Math.hypot(nx, ny) || 1;
      wx = (nx / l2) * cur; wy = (ny / l2) * cur;
    }
    slideT -= dt;
    if (slideT <= 0 || Math.hypot(wx, wy) < sp * 0.6) { slideT = 0; pose = inp.cr ? 1 : 0; }
    vx = wx; vy = wy;
  } else {
    const spd = pose === 1 ? sp * A.crouchMult : sp;
    const tx = mx * spd, ty = my * spd;
    const k = (tx !== 0 || ty !== 0) && tx * wx + ty * wy >= 0 ? HERO.accel : HERO.friction;
    const a = k * dt / (1 + k * dt);
    wx += (tx - wx) * a; wy += (ty - wy) * a;
    if (tx === 0 && ty === 0 && wx * wx + wy * wy < 64) { wx = 0; wy = 0; }
    vx = wx; vy = wy;
  }
  if (m.slow > 0) m.slow = Math.max(0, m.slow - dt);

  // gravité
  if (z > 0 || vz > 0) {
    vz -= A.gravity * dt;
    z += vz * dt;
    if (z <= 0) { z = 0; vz = 0; }
  }

  vx += m.kbx; vy += m.kby;
  const damp = Math.max(0, 1 - 9 * dt);
  m.kbx *= damp; m.kby *= damp;
  if (Math.abs(m.kbx) < 2) m.kbx = 0;
  if (Math.abs(m.kby) < 2) m.kby = 0;

  // en l'air (assez haut), gouffres et lave ne bloquent pas ; au sol, ils restent des murs
  const gg = z > A.clearH ? o.air : g;
  const r = gg.circleHitsWall(m.x, m.y, HERO.wallRadius) ? (o.air.circleHitsWall(m.x, m.y, HERO.wallRadius) ? Math.min(HERO.radius, HERO.wallRadius) - 4 : HERO.wallRadius) : HERO.wallRadius;
  const step = (sx: number, sy: number) => {
    // au-dessus d'un gouffre, un corps posé au sol ne peut que s'en éloigner (la grille du sol le bloquerait sur place)
    const grid = gg === g && g.circleHitsWall(m.x, m.y, r) ? o.air : gg;
    return moveCircle(grid, m.x, m.y, sx, sy, r, HERO.cornerSlide);
  };
  // pas de plus d'une demi-tuile à la fois (élan de tremplin et glissade rapides)
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt / 14));
  let px = m.x, py = m.y;
  for (let i = 0; i < n; i++) { const p = step((vx * dt) / n, (vy * dt) / n); m.x = p.x; m.y = p.y; }
  if (vx * wx > 0 && Math.abs(m.x - px) < Math.abs(vx * dt) * 0.5) wx = 0;
  if (vy * wy > 0 && Math.abs(m.y - py) < Math.abs(vy * dt) * 0.5) wy = 0;
  m.vx = wx; m.vy = wy;
  m.z = z; m.vz = vz; m.pose = pose; m.slideT = slideT; m.slideCd = slideCd;
}
