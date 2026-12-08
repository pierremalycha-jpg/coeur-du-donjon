// ─────────────────────────────────────────────────────────────
//  Déplacement du héros — exécuté à l'identique sur le serveur
//  (autorité) et sur le client (prédiction + réconciliation).
// ─────────────────────────────────────────────────────────────
import { HERO, INPUT_DT, SLOW_MULT, TERRAIN } from "./constants";
import { Grid, WATER, moveCircle } from "./dungeon";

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
}

export function stepHero(m: HeroMotion, inp: HeroInput, g: Grid, dt = INPUT_DT) {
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

  let vx: number, vy: number;
  if (m.dashT > 0) {
    vx = m.dashDx * HERO.dashSpeed;
    vy = m.dashDy * HERO.dashSpeed;
    m.dashT = Math.max(0, m.dashT - dt);
  } else {
    // l'eau freine (même calcul des deux côtés : la prédiction reste exacte)
    const sp = (m.slow > 0 ? m.speed * SLOW_MULT : m.speed) * (g.terrainAt(m.x, m.y) === WATER ? TERRAIN.waterSlow : 1);
    vx = mx * sp;
    vy = my * sp;
  }
  if (m.slow > 0) m.slow = Math.max(0, m.slow - dt);

  // Recul (knockback) imposé par le serveur, amorti
  vx += m.kbx; vy += m.kby;
  const damp = Math.max(0, 1 - 9 * dt);
  m.kbx *= damp; m.kby *= damp;
  if (Math.abs(m.kbx) < 2) m.kbx = 0;
  if (Math.abs(m.kby) < 2) m.kby = 0;

  const p = moveCircle(g, m.x, m.y, vx * dt, vy * dt, HERO.radius);
  m.x = p.x; m.y = p.y;
}
