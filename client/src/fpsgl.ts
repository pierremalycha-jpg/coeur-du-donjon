// ─────────────────────────────────────────────────────────────
//  Décor de la vue à la première personne en vraie 3D (WebGL 2),
//  façon PlayStation 1 : murs, sols, plafonds, gouffres et bassins
//  sont de vrais volumes, aux textures lissées (filtrage + mipmaps),
//  éclairés en douceur, avec le tramage et les 15 bits de couleur
//  de la PS1. Les personnages restent des sprites 2D, nets, cernés
//  d'un contour noir façon BD ; les objets à actionner (coffres,
//  leviers, chandeliers, tonneaux, caisses, urnes) sont de vrais
//  volumes low-poly posés au sol, cernés de noir par une coque inversée.
//
//  La scène est rendue en projection plane dans une image tampon,
//  puis une passe finale la redistribue colonne par colonne selon la
//  projection mêlée « Panini » des grands champs de vision (identique
//  au raycaster logiciel, que FpsView garde en repli).
// ─────────────────────────────────────────────────────────────
import { CHASM, GATE, LAVA, WALL, WATER, type Grid } from "../../shared/dungeon";
import type { Tex } from "./fps";
import { MAT, modelMeshes, type ModelKind } from "./fpsmodels";
import { LIGHT_MAX } from "./lightmap";
import { BLOOM, GRADE_GLSL, VIGNETTE } from "./look";

/** Profondeur des gouffres et des bassins (tuiles). */
const PIT = 2.6;
/** Hauteur (et avancée) du pan de voûte biseauté entre mur et plafond. */
const VB = 0.32;
const LIQ = 0.12;

/** Ce que FpsView passe pour construire le décor d'un lieu. */
export interface GLLevel {
  grid: Grid;
  wallH: number;
  walls: Tex[]; floors: Tex[]; cellFloor: (Tex | null)[] | null; ceil: Tex;
  cellWall?: (Tex | null)[] | null;            // murs propres à certaines cases (chambre du cœur)
  noBars?: Set<number> | null;                 // grilles non dessinées (portes 3D des leviers)
  water: Tex[]; lava: Tex[]; bars: Tex; doors: Tex[];
  exitTile: number;
  abyss: number; rim: number; bank: number;   // ABGR
}

/** Un sprite prêt à dessiner (tout en tuiles). */
export interface GLSprite {
  tex: Tex;
  cx: number; cy: number;      // centre au sol
  zb: number; zt: number;      // bas et haut du quad (marge de contour comprise)
  hw: number;                  // demi-largeur du quad (marge comprise)
  s: number;                   // rapetissement des sprites collés à l'œil (SPRITE_NEAR)
  pu: number; pv: number;      // marge du contour, en texels
  k: number;                   // éclairage (0..1,25)
  lt: [number, number, number];   // teinte de la lumière
  tint: [number, number, number];
  fill: [number, number, number] | null;
  flash: number;
  plain: boolean;              // lumineux : ni teinte de lumière
  alpha: number;
  outline: [number, number, number] | null;
  flip: boolean;
}

/** Un objet en volume (coffre, levier, chandelier…), posé au sol, cerné d'un contour (coque inversée). */
export interface GLModel {
  kind: ModelKind;
  cx: number; cy: number; z: number;           // tuiles
  yaw: number; scale: number;
  open: number;                                // couvercle 0..1 ; manette -1..1
  roll: number;                                // basculement (coup reçu, vol)
  k: number;                                   // éclairage minimal
  tint: [number, number, number];
  glow: [number, number, number];              // couleur des parties lumineuses (flammes, fente du levier)
  flash: number;
  outline: [number, number, number] | null;
  ow: number;                                  // épaisseur du contour (pixels)
}

export interface GLDecal {
  cx: number; cy: number; rr: number;          // tuiles
  tex?: Tex; tint: [number, number, number];
  color: [number, number, number]; a: number;
  ring: boolean;
  mode: number;                                // 0 disque, 1 secteur, 2 couloir, 3 image
  dir: number; half: number; lw: number;       // secteur / couloir (lw en tuiles)
  prog: number;                                // -1 : sans progression
}

export interface GLFrame {
  px: number; py: number; dx: number; dy: number; eye: number;
  hor: number; vis: number; t: number;
  plane: number; pan: number; proj: number; hf: number; vmin: number;
  fog: number;                                 // ABGR
  lantern: [number, number, number];
  /** Carte de lumière RGBA (LR texels par tuile, 255 = LIGHT_MAX) ; lightDirty : à renvoyer à la carte graphique. */
  light: Uint8Array; lightW: number; lightH: number; lightDirty: boolean;
  /** Ténèbres du Maître (0..1) : l'image se refroidit et se désature. */
  dark: number;
  /** Étalonnage du lieu (le même que dans la vue du Maître). */
  grade: { tint: [number, number, number]; sat: number; contrast: number };
  door: number;                                // image de la porte (0..9)
  sprites: GLSprite[];
  models: GLModel[];
  decals: GLDecal[];
  /**
   * Vue de dessus du Maître (11/12) : projection oblique (le sol garde exactement les coordonnées de la vue 2D,
   * ce qui est haut monte à l'écran). vp : matrice (colonnes) ; x0..y1 : rectangle vu, en tuiles ; pxw : tuiles par pixel.
   */
  top?: { vp: Float32Array; vpObj: Float32Array; vpSpr: Float32Array; x0: number; y0: number; x1: number; y1: number; pxw: number };
}

const VS_WORLD = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec2 aUv;
layout(location=2) in vec4 aInfo;   // couche de texture, genre, normale x, normale y
layout(location=3) in float aE;
uniform vec3 uCam; uniform vec2 uDir; uniform vec4 uProj;   // pl, ytMin, ytR, (rien)
uniform vec2 uSnap;   // grille d'accrochage des sommets (demi-taille du tampon en pixels)
out vec3 vPos; out vec3 vUvW; flat out float vLayer; flat out int vKind; flat out vec2 vN; out float vE;
uniform bool uTop; uniform mat4 uVP;   // vue du Maître : projection oblique de dessus (11/12)
vec4 project(vec3 p) {
  if (uTop) return uVP * vec4(p, 1.0);
  vec2 o = p.xy - uCam.xy;
  float lat = -uDir.y * o.x + uDir.x * o.y, d = uDir.x * o.x + uDir.y * o.y;
  float n = 0.04, f = 400.0;
  return vec4(lat / uProj.x, -(2.0 * ((uCam.z - p.z) - uProj.y * d) / uProj.z - d), d * (f + n) / (f - n) - 2.0 * f * n / (f - n), d);
}
void main() {
  vPos = aPos; vLayer = aInfo.x; vKind = int(aInfo.y + 0.5); vN = aInfo.zw; vE = aE;
  vec4 c = project(aPos);
  // PS1 : sommets accrochés à la grille des pixels (léger tremblement des polygones)…
  if (c.w > 0.05) { vec2 n = floor(c.xy / c.w * uSnap + 0.5) / uSnap; c.xy = n * c.w; }
  // … et textures plaquées sans correction de perspective (elles « ondulent » sur les grands polygones)
  vUvW = vec3(aUv * c.w, c.w);
  gl_Position = c;
}`;

/**
 * Éclairage commun : lanterne du héros + carte de lumière en couleur (torches, lave, cristaux, sorts),
 * lissée, qui vacille doucement. gKl : part de la lanterne ; gLt : lumière des feux à cette distance.
 */
const SHADE = `
uniform sampler2D uLight; uniform vec2 uGrid; uniform float uVis; uniform vec3 uFog; uniform vec3 uLantern;
float gL; float gKl; vec3 gLt;
float max3(vec3 v) { return max(v.r, max(v.g, v.b)); }
vec3 lightAt(vec2 lp) { return texture(uLight, lp / uGrid).rgb * ${LIGHT_MAX.toFixed(1)}; }
/** Direction (non normée) d'où vient la lumière des feux : le gradient de la carte. */
vec2 lightDir(vec2 lp) {
  const float e = 0.55;
  return vec2(max3(lightAt(lp + vec2(e, 0.0))) - max3(lightAt(lp - vec2(e, 0.0))), max3(lightAt(lp + vec2(0.0, e))) - max3(lightAt(lp - vec2(0.0, e))));
}
/** Lumière totale (lanterne × nl + feux × nt), puis teinte (rgb) et intensité (a). */
vec4 lightMix(float nl, float nt) {
  vec3 tot = uLantern * gKl * nl + gLt * nt;
  float m = max3(tot);
  return vec4(m > 0.001 ? tot / m : uLantern, min(1.25, m));
}
vec4 shadeAt(float d, vec2 lp) {
  float k = 1.0 - d / uVis;
  gKl = k > 0.0 ? pow(k, 1.3) * 1.35 : 0.0;
  vec3 lm = lightAt(lp);
  // les flammes vacillent : une onde lente court sur la lumière des feux
  lm *= 1.0 + 0.085 * sin(uT * 9.7 + lp.x * 1.3 + lp.y * 0.7) * sin(uT * 6.1 - lp.x * 0.6 + lp.y * 1.1);
  gL = max3(lm);
  gLt = lm * max(0.0, 1.0 - d / (uVis * 3.6));
  return lightMix(1.0, 1.0);
}
vec3 mixk(vec3 c, float k) {
  if (k >= 1.0) { float e = k - 1.0; return min(vec3(1.0), vec3(c.r + (1.0 - c.r) * e * 0.3 + c.r * e * 0.5, c.g + (1.0 - c.g) * e * 0.2 + c.g * e * 0.4, c.b + c.b * e * 0.2)); }
  return mix(uFog, c, max(0.0, k));
}`;

const FS_WORLD = `#version 300 es
precision highp float; precision highp sampler2DArray;
in vec3 vPos; in vec3 vUvW; flat in float vLayer; flat in int vKind; flat in vec2 vN; in float vE;
uniform sampler2DArray uTex; uniform vec3 uCam; uniform vec2 uDir; uniform float uT;
uniform vec4 uAnim;   // eau : base, nombre ; lave : base, nombre
uniform float uDoor; uniform vec3 uAbyss; uniform vec3 uRim; uniform vec3 uBank; uniform float uPit;
uniform bool uTopF;
${SHADE}
out vec4 o;
void main() {
  // vue de dessus du Maître : ni plafond, ni poutres, ni voûte (on voit le dessus des murs) ; sans elle, pas de dessus de murs
  if (uTopF ? (vKind == 1 || vKind == 13 || vKind == 14) : vKind == 15) discard;
  vec2 vUv = vUvW.xy / vUvW.z;
  float d = dot(vPos.xy - uCam.xy, uDir);
  vec2 lp = vPos.xy + vN * 0.35;
  vec4 sh = shadeAt(d, lp);
  float k = sh.a;
  bool wall = vKind == 2 || vKind == 5 || vKind == 12 || vKind == 14;
  // au-delà de la lanterne : on voit encore les murs et les sols éclairés par des feux (salles clés lisibles de loin, 09/12)
  if (d > uVis * 1.05 && !((wall || vKind == 0) && gL > 0.12 && d < uVis * 3.0)) { o = vec4(uFog, 1.0); return; }
  vec3 c; bool bright = false;
  if (vKind == 3) c = texture(uTex, vec3(vUv, uAnim.x + mod(floor(uT * 6.0), uAnim.y))).rgb;
  else if (vKind == 4) { c = texture(uTex, vec3(vUv, uAnim.z + mod(floor(uT * 6.0), uAnim.w))).rgb; bright = true; }
  else if (vKind == 5) { c = texture(uTex, vec3(vUv, uDoor)).rgb; k = max(0.72, k); }
  else if (vKind == 6) {
    // liseré clair au bord d'un gouffre : plus large au loin, pour lire le vide de loin
    if (vE > min(0.3, 0.09 + d * 0.03)) discard;
    c = uRim; k = max(0.5, k);
  } else if (vKind == 7) {
    if (vE > min(0.26, 0.14 + d * 0.02)) discard;
    c = uBank;
  } else if (vKind == 11) c = uBank * 0.7;
  else if (vKind == 9) { o = vec4(uAbyss, 1.0); return; }
  else {
    vec4 t = texture(uTex, vec3(vUv, vLayer));
    if (vKind == 10 && t.a < 0.5) discard;
    c = t.rgb;
    if (vKind == 12 || vKind == 14) c *= 0.84;           // plinthes et corniches : pierre plus sombre
    if (vKind == 15) c *= vE > 0.5 ? 0.34 : 0.62;                          // dessus des murs (vue du Maître) : roche sombre, les salles ressortent
    if (vKind == 13) c = c * vec3(0.62, 0.42, 0.3) + vec3(0.05, 0.03, 0.02);   // poutres de bois
  }
  float nl = 1.0, nt = 1.0;
  if (vKind == 1 || vKind == 13) { nl = 0.6; nt = 0.6; }
  // ombrage par facette (normale du triangle) : les volumes et les polygones se lisent, comme sur PS1.
  // La lanterne éclaire depuis l'œil ; les feux, depuis là d'où vient leur lumière (les murs tournés vers une torche s'embrasent).
  if (wall || vKind == 8 || vKind == 13) {
    vec3 N = normalize(cross(dFdx(vPos), dFdy(vPos)));
    vec3 L = normalize(uCam - vPos);
    if (dot(N, L) < 0.0) N = -N;
    nl *= 0.3 + 0.85 * dot(N, L);
    // feux : seule compte l'inclinaison de la facette le long du mur (la carte de lumière ne dit rien de fiable à
    // travers la paroi) : les bosses tournées vers la torche s'éclairent, celles qui lui tournent le dos s'assombrissent
    vec2 g = lightDir(lp); float gl = length(g);
    vec2 nlat = N.xy - vN * dot(N.xy, vN);
    if (gl > 0.02) nt *= clamp(0.92 + 1.3 * dot(nlat, g / gl), 0.5, 1.4);
  }
  if (!(vKind == 5 || vKind == 6)) { sh = lightMix(nl, nt); k = sh.a; }
  vec3 col = bright ? c : c * sh.rgb;
  col = mixk(col, bright ? 1.0 : k);
  // parois d'un gouffre : elles plongent dans le noir du vide
  if (vPos.z < -0.05) col = mix(col, uAbyss, smoothstep(0.0, uPit * 0.9, -vPos.z));
  o = vec4(col, 1.0);
}`;

const VS_QUAD = `#version 300 es
layout(location=0) in vec2 aC;
uniform vec3 uCam; uniform vec2 uDir; uniform vec4 uProj;
uniform vec4 uQ;      // sprite : cx, cy, demi-largeur, s ; marque au sol : cx, cy, rayon, hauteur
uniform vec2 uZ;      // sprite : bas, haut
uniform int uMode;    // 0 sprite, 1 marque au sol
out vec2 vC; out vec3 vPos;
uniform bool uTop; uniform mat4 uVP;   // vue du Maître : projection oblique de dessus (11/12)
vec4 project(vec3 p) {
  if (uTop) return uVP * vec4(p, 1.0);
  vec2 o = p.xy - uCam.xy;
  float lat = -uDir.y * o.x + uDir.x * o.y, d = uDir.x * o.x + uDir.y * o.y;
  float n = 0.04, f = 400.0;
  return vec4(lat / uProj.x, -(2.0 * ((uCam.z - p.z) - uProj.y * d) / uProj.z - d), d * (f + n) / (f - n) - 2.0 * f * n / (f - n), d);
}
void main() {
  vC = aC;
  vec3 p;
  if (uMode == 0) {
    vec2 right = uTop ? vec2(1.0, 0.0) : vec2(-uDir.y, uDir.x);
    float z = mix(uZ.y, uZ.x, aC.y);
    p = vec3(uQ.xy + right * (aC.x - 0.5) * 2.0 * uQ.z * uQ.w, uCam.z + (z - uCam.z) * uQ.w);
  } else {
    p = vec3(uQ.xy + (aC * 2.0 - 1.0) * uQ.z, uQ.w);
  }
  vPos = p;
  gl_Position = project(p);
}`;

const FS_SPRITE = `#version 300 es
precision highp float;
in vec2 vC; in vec3 vPos;
uniform sampler2D uS; uniform vec2 uTs; uniform vec2 uPad; uniform bool uFlip; uniform float uSS;
uniform float uK; uniform vec3 uLt; uniform vec3 uTint; uniform vec4 uFill; uniform float uFlash; uniform bool uPlain;
uniform float uAlpha; uniform vec4 uOutline; uniform vec3 uFog;
out vec4 o;
// Texels nets, bords adoucis : chaque texel garde sa couleur, la frontière entre deux texels (et la silhouette)
// se fond sur un pixel d'écran (texture prémultipliée, filtrage bilinéaire « net »).
vec4 smp(vec2 uv) {
  vec2 p = uv * uTs, w = max(fwidth(p), vec2(1e-4));
  vec2 seam = floor(p + 0.5);
  vec2 q = seam + clamp((p - seam) / w, -0.5, 0.5);
  vec2 m = clamp(min(p, uTs - p) / w + 0.5, 0.0, 1.0);
  return texture(uS, q / uTs) * (m.x * m.y);
}
vec3 mixk(vec3 c, float k) {
  if (k >= 1.0) { float e = k - 1.0; return min(vec3(1.0), vec3(c.r + (1.0 - c.r) * e * 0.3 + c.r * e * 0.5, c.g + (1.0 - c.g) * e * 0.2 + c.g * e * 0.4, c.b + c.b * e * 0.2)); }
  return mix(uFog, c, max(0.0, k));
}
void main() {
  vec2 uv = (vC * (uTs + 2.0 * uPad) - uPad) / uTs;
  if (uFlip) uv.x = 1.0 - uv.x;
  vec4 t = smp(uv);
  float a = t.a, oa = a;
  vec3 col = vec3(0.0);
  if (a > 0.003) {
    vec3 c = t.rgb / a * uTint;
    if (uFill.a > 0.5) c = uFill.rgb;
    c += (1.0 - c) * uFlash;
    if (!uPlain) c *= uLt;
    col = mixk(c, uK);
  }
  if (uOutline.a > 0.5 && a < 0.997) {
    // contour d'au moins un pixel de la vue (et d'au moins un texel) autour de la silhouette
    vec2 e = max(1.0 / uTs, fwidth(uv) * uSS);
    float n = max(max(smp(uv + vec2(e.x, 0.0)).a, smp(uv - vec2(e.x, 0.0)).a), max(smp(uv + vec2(0.0, e.y)).a, smp(uv - vec2(0.0, e.y)).a));
    n = max(n, max(max(smp(uv + e).a, smp(uv - e).a), max(smp(uv + vec2(e.x, -e.y)).a, smp(uv + vec2(-e.x, e.y)).a)));
    oa = max(a, n);
    col = mix(uOutline.rgb, col, a / max(oa, 1e-4));
  }
  if (oa < 0.02) discard;
  o = vec4(col, oa * uAlpha);
}`;

const FS_DECAL = `#version 300 es
precision highp float;
in vec2 vC; in vec3 vPos;
uniform vec3 uCam; uniform vec2 uDir; uniform float uT;
uniform sampler2D uS; uniform int uDm; uniform vec3 uDc; uniform vec3 uDt; uniform float uDa; uniform bool uRing;
uniform vec4 uDp;     // dir, demi-angle, demi-largeur du couloir, progression (-1 : aucune)
uniform vec3 uDcen;   // cx, cy, rayon
${SHADE}
out vec4 o;
void main() {
  float d = dot(vPos.xy - uCam.xy, uDir);
  if (d > uVis * 1.05) discard;
  vec2 q = vPos.xy - uDcen.xy; float rr = uDcen.z;
  vec3 c = uDc; float a;
  float pulse = 0.7 + 0.3 * sin(uT * 12.0);
  if (uDm == 3) {
    vec4 t = texture(uS, q / rr * 0.5 + 0.5);
    if (t.a < 100.0 / 255.0) discard;
    c = t.rgb / t.a * uDt; a = uDa;
  } else if (uDm == 2) {
    vec2 u = vec2(cos(uDp.x), sin(uDp.x));
    float along = dot(q, u), across = abs(-q.x * u.y + q.y * u.x);
    if (along < 0.0 || along > rr || across > uDp.z) discard;
    bool edge = uDp.z - across < 0.1 || (uDp.w >= 0.0 && abs(along - rr * uDp.w) < 0.12);
    a = edge ? min(1.0, uDa + 0.4) : uDa * pulse;
  } else {
    float r = length(q);
    if (r > rr) discard;
    if (uDm == 1) { float da = atan(q.y, q.x) - uDp.x; da = atan(sin(da), cos(da)); if (abs(da) > uDp.y) discard; }
    bool edge = rr - r < 0.12 || (uDp.w >= 0.0 && abs(r - rr * uDp.w) < 0.1);
    if (uRing) { if (rr - r >= 0.14) discard; a = uDa; }
    else a = edge ? min(1.0, uDa + 0.35) : uDa * pulse;
  }
  vec4 sh = shadeAt(d, vPos.xy);
  o = vec4(mixk(c * sh.rgb, sh.a), clamp(a, 0.0, 1.0));
}`;

const VS_MODEL = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aN;
layout(location=2) in vec3 aCol;
layout(location=3) in float aMat;
uniform vec3 uCam; uniform vec2 uDir; uniform vec4 uProj; uniform vec2 uSnap;
uniform mat4 uM; uniform float uHull; uniform float uPxW;
out vec3 vPos; out vec3 vL; out vec3 vCol; flat out float vMat;
uniform bool uTop; uniform mat4 uVP;   // vue du Maître : projection oblique de dessus (11/12)
vec4 project(vec3 p) {
  if (uTop) return uVP * vec4(p, 1.0);
  vec2 o = p.xy - uCam.xy;
  float lat = -uDir.y * o.x + uDir.x * o.y, d = uDir.x * o.x + uDir.y * o.y;
  float n = 0.04, f = 400.0;
  return vec4(lat / uProj.x, -(2.0 * ((uCam.z - p.z) - uProj.y * d) / uProj.z - d), d * (f + n) / (f - n) - 2.0 * f * n / (f - n), d);
}
void main() {
  vec3 p = (uM * vec4(aPos, 1.0)).xyz;
  // coque inversée : la pièce gonflée le long de ses normales lissées, d'une épaisseur constante à l'écran
  if (uHull > 0.0) {
    float d = uTop ? 1.0 : max(0.05, dot(p.xy - uCam.xy, uDir));
    p += normalize(mat3(uM) * aN) * uHull * uPxW * d;
  }
  vPos = p; vL = aPos; vCol = aCol; vMat = aMat;
  vec4 c = project(p);
  if (c.w > 0.05) { vec2 q = floor(c.xy / c.w * uSnap + 0.5) / uSnap; c.xy = q * c.w; }
  gl_Position = c;
}`;

const FS_MODEL = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vL; in vec3 vCol; flat in float vMat;
uniform vec3 uCam; uniform vec2 uDir; uniform float uT;
uniform float uHull; uniform vec3 uOutline; uniform vec3 uTint; uniform vec3 uGlow; uniform float uFlash; uniform float uMinK;
${SHADE}
out vec4 o;
float hash(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  // alpha 0 : les objets restent nets (pas de tramage), comme les sprites
  if (uHull > 0.0) { o = vec4(uOutline, 0.0); return; }
  int m = int(vMat + 0.5);
  if (m == ${MAT.glow}) { o = vec4(min(vec3(1.0), vCol * uGlow), 0.0); return; }
  float d = dot(vPos.xy - uCam.xy, uDir);
  vec4 sh = shadeAt(d, vPos.xy);
  float k = max(sh.a, d < uVis * 1.15 ? uMinK : 0.0);
  vec3 c = vCol * uTint;
  // motifs « texture PS1 » basse résolution, calculés dans le repère de l'objet
  if (m == ${MAT.wood}) {
    float pl = fract(vL.z * 14.0);
    c *= (pl < 0.12 ? 0.55 : 1.0) * (0.82 + 0.3 * hash(vec3(vL.x * 36.0, vL.y * 36.0, vL.z * 14.0)));
  } else if (m == ${MAT.staves}) {
    float a = atan(vL.y, vL.x) / 6.2831853 * 10.0;
    c *= (fract(a) < 0.1 ? 0.55 : 1.0) * (0.82 + 0.3 * hash(vec3(a, vL.z * 26.0, 0.0)));
  } else if (m == ${MAT.bricks}) {
    float row = floor(vL.z * 11.0);
    float u = (vL.x + vL.y) * 6.0 + mod(row, 2.0) * 0.5;
    bool mortar = fract(vL.z * 11.0) < 0.12 || fract(u) < 0.07;
    c *= mortar ? 0.5 : 0.82 + 0.3 * hash(vec3(floor(u), row, 1.0));
  } else if (m == ${MAT.stone} || m == ${MAT.ceramic}) {
    c *= 0.86 + 0.22 * hash(vL * 40.0);
  } else if (m == ${MAT.metal} || m == ${MAT.gold}) {
    c *= 0.9 + 0.18 * hash(vL * 50.0);
  } else if (m == ${MAT.wax}) {
    k = max(k, 0.75);
  } else if (m == ${MAT.crystal}) {
    // cristal (cœur, cristaux, champignons) : lumineux par lui-même, facettes contrastées
    k = max(k, 0.85);
  } else if (m == ${MAT.coins}) {
    float h = hash(vL * 55.0);
    c *= h > 0.8 ? 1.35 : 0.75 + 0.3 * h;
  }
  // ombrage plat par facette, façon PS1 : face tournée vers la lanterne plus claire, dessus éclairé
  vec3 N = normalize(cross(dFdx(vPos), dFdy(vPos)));
  vec3 L = normalize(uCam - vPos);
  if (dot(N, L) < 0.0) N = -N;
  float lam = max(0.0, dot(N, L));
  // lumière venue d'en haut (le dessus des objets ressort) + un peu de la lanterne : les volumes se lisent
  k *= 0.3 + 0.45 * lam + 0.45 * max(0.0, N.z) + 0.12 * max(0.0, dot(N, vec3(0.6, -0.5, 0.62)));
  if (m == ${MAT.metal} || m == ${MAT.gold} || m == ${MAT.coins}) c += c * pow(lam, 10.0) * 1.2;
  if (m == ${MAT.crystal}) c += vec3(0.5) * pow(lam, 6.0);
  c += (1.0 - c) * uFlash;
  o = vec4(mixk(c * sh.rgb, k), 0.0);
}`;

const VS_POST = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
/** Passe 1 : projection mêlée « Panini », tramage PS1 du décor, puis l'arme du héros par-dessus. */
const FS_POST = `#version 300 es
precision highp float;
uniform sampler2D uF; uniform sampler2D uOv; uniform vec2 uWH; uniform float uSS; uniform vec4 uP;   // pl, part cylindrique, demi-angle, échelle au centre
uniform vec3 uY;    // horizon, ytMin, ytR
uniform bool uSmooth; uniform bool uTop;
out vec4 o;
const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void main() {
  vec2 fc = gl_FragCoord.xy / uSS;
  if (!uSmooth) fc = floor(fc) + 0.5;
  float cx = 2.0 * fc.x / uWH.x - 1.0, yv = uWH.y - fc.y, s = uP.y;
  float th = atan(cx * uP.x) * (1.0 - s) + cx * uP.z * s;
  float tx = s == 0.0 ? cx * uP.x : tan(th);
  float v = uP.w * (1.0 + (cos(th) - 1.0) * s);
  float yt = (yv - uY.x) / v;
  vec4 c = uTop ? texture(uF, fc / uWH) : texture(uF, vec2((tx / uP.x + 1.0) * 0.5, 1.0 - (yt - uY.y) / uY.z));
  // décor : tramage 4×4 et couleurs sur 15 bits, comme la PS1 ; les sprites (alpha 0) restent nets
  int i = (int(gl_FragCoord.x) & 3) + (int(gl_FragCoord.y) & 3) * 4;
  c.rgb = mix(c.rgb, floor(c.rgb * 31.0 + B[i] / 16.0) / 31.0, c.a);
  // arme et bras du héros (canevas 2D de la vue, prémultiplié) : pixels nets, bords adoucis
  vec2 p = vec2(fc.x, yv), q = p;
  if (uSmooth) { vec2 seam = floor(p + 0.5); q = seam + clamp((p - seam) * uSS, -0.5, 0.5); }
  vec4 ov = texture(uOv, q / uWH);
  o = vec4(ov.rgb + c.rgb * (1.0 - ov.a), 1.0);
}`;
/** Lueurs : seuil (comme dans la vue du Maître), puis flou gaussien en deux passes. */
const FS_BRIGHT = `#version 300 es
precision highp float;
uniform sampler2D uF; uniform vec2 uRes; uniform float uThreshold;
out vec4 o;
void main() {
  vec3 c = texture(uF, gl_FragCoord.xy / uRes).rgb;
  float l = mix(max(c.r, max(c.g, c.b)), dot(c, vec3(0.299, 0.587, 0.114)), 0.5);
  o = vec4(c * smoothstep(uThreshold, uThreshold + 0.25, l), 1.0);
}`;
const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uF; uniform vec2 uRes; uniform vec2 uOffset;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 s = texture(uF, uv) * 0.227027;
  s += texture(uF, uv + uOffset * 1.384615) * 0.316216;
  s += texture(uF, uv - uOffset * 1.384615) * 0.316216;
  s += texture(uF, uv + uOffset * 3.230769) * 0.070270;
  s += texture(uF, uv - uOffset * 3.230769) * 0.070270;
  o = s;
}`;
/** Image finale : lueurs ajoutées, étalonnage du lieu, vignette (mêmes réglages que la vue du Maître). */
const FS_FINAL = `#version 300 es
precision highp float;
uniform sampler2D uF; uniform sampler2D uB; uniform vec2 uRes; uniform float uBloom;
uniform vec3 uTint; uniform float uSat; uniform float uContrast; uniform float uVig; uniform float uDark;
out vec4 o;
${GRADE_GLSL}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uF, uv).rgb;
  if (uBloom > 0.0) c += texture(uB, uv).rgb * uBloom;
  o = vec4(grade(c, uv, uSat, uContrast, uTint, uVig, uDark), 1.0);
}`;

const rgbOf = (c: number): [number, number, number] => [(c & 255) / 255, ((c >> 8) & 255) / 255, ((c >> 16) & 255) / 255];

interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

export class FpsGL {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private pWorld: WebGLProgram; private pQuad: WebGLProgram; private pDecal: WebGLProgram; private pPost: WebGLProgram; private pModel: WebGLProgram;
  private pBright: WebGLProgram; private pBlur: WebGLProgram; private pFinal: WebGLProgram;
  /** Blocs du décor (8×8 tuiles) : seuls ceux qui sont devant l'œil et à portée de vue sont dessinés. */
  private chunks: { start: number; count: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  /** Qualité : ss = suréchantillonnage (1 rétro, 2 adouci), msaa = échantillons du lissage des arêtes, bloom = lueurs. */
  private q = { ss: 1, msaa: 0, bloom: false };
  private maxSamples = 0;
  private msFbo: WebGLFramebuffer | null = null; private msColor: WebGLRenderbuffer | null = null;
  private tMain?: Target; private tA?: Target; private tB?: Target;
  private ovTex: WebGLTexture;
  private lw = 0; private lh = 0;
  private last?: GLFrame; private lastY = [0, 0];
  /** Triangles dessinés à la dernière image (mesure). */
  stats = { tris: 0, total: 0, calls: 0 };
  private parts = new Map<ModelKind, { vao: WebGLVertexArrayObject; count: number; anim?: "lid" | "handle" | "doorL" | "doorR"; pivot?: [number, number, number] }[]>();
  private mat = new Float32Array(16);
  private u = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private vao: WebGLVertexArrayObject | null = null;
  private nIdx = 0;
  private bufs: WebGLBuffer[] = [];
  private quadVao: WebGLVertexArrayObject;
  private arr: WebGLTexture | null = null;
  private light: WebGLTexture;
  private fbo: WebGLFramebuffer; private fboTex: WebGLTexture; private fboDepth: WebGLRenderbuffer;
  private fw = 0; private fh = 0;
  private sprTex = new Map<Tex, { t: WebGLTexture; used: number }>();
  private frameNo = 0;
  private anim = [0, 1, 0, 1];
  private doorBase = 0;
  private lv?: GLLevel;
  private aniso: number | null = null;

  /** Lève une erreur si WebGL 2 n'est pas disponible (FpsView retombe alors sur le raycaster logiciel). */
  constructor(readonly W: number, readonly H: number) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = W; this.canvas.height = H;
    const gl = this.canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL 2 indisponible");
    this.gl = gl;
    this.pWorld = this.program(VS_WORLD, FS_WORLD);
    this.pQuad = this.program(VS_QUAD, FS_SPRITE);
    this.pDecal = this.program(VS_QUAD, FS_DECAL);
    this.pPost = this.program(VS_POST, FS_POST);
    this.pModel = this.program(VS_MODEL, FS_MODEL);
    this.pBright = this.program(VS_POST, FS_BRIGHT);
    this.pBlur = this.program(VS_POST, FS_BLUR);
    this.pFinal = this.program(VS_POST, FS_FINAL);
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES) as number;
    this.ovTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.ovTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    // maillages des objets (une fois pour toutes)
    for (const [kind, list] of Object.entries(modelMeshes()) as [ModelKind, ReturnType<typeof modelMeshes>[ModelKind]][]) {
      this.parts.set(kind, list.map((pm) => {
        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        const b = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, pm.data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
        gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
        gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
        return { vao, count: pm.count, anim: pm.anim, pivot: pm.pivot };
      }));
    }
    gl.bindVertexArray(null);
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext) this.aniso = ext.TEXTURE_MAX_ANISOTROPY_EXT;
    // quad unité (sprites, marques au sol)
    this.quadVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.quadVao);
    const qb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.light = gl.createTexture()!;
    this.fbo = gl.createFramebuffer()!;
    this.fboTex = gl.createTexture()!;
    this.fboDepth = gl.createRenderbuffer()!;
  }

  destroy() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  /**
   * Qualité du rendu : aa = image deux fois plus fine, arêtes du décor lissées (MSAA) et bords des sprites adoucis ;
   * bloom = lueurs. Sans aa, l'image garde ses gros pixels (rendu « rétro », le plus léger).
   */
  setQuality(ss: number, msaa: number, bloom: boolean) {
    const q = { ss: ss >= 2 ? 2 : 1, msaa: Math.min(this.maxSamples, msaa), bloom };
    if (q.ss === this.q.ss && q.msaa === this.q.msaa && q.bloom === this.q.bloom) return;
    this.q = q;
    this.canvas.width = this.W * q.ss; this.canvas.height = this.H * q.ss;
    this.fw = this.fh = 0;   // tampons refaits à la prochaine image
    for (const t of [this.tMain, this.tA, this.tB]) if (t) { this.gl.deleteFramebuffer(t.fbo); this.gl.deleteTexture(t.tex); }
    this.tMain = this.tA = this.tB = undefined;
  }
  get quality() { return this.q; }

  private target(w: number, h: number): Target {
    const gl = this.gl, tex = gl.createTexture()!, fbo = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, tex, w, h };
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("[gl] " + gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("[gl] " + gl.getProgramInfoLog(p));
    this.u.set(p, new Map());
    return p;
  }
  private U(p: WebGLProgram, n: string) {
    const m = this.u.get(p)!;
    if (!m.has(n)) m.set(n, this.gl.getUniformLocation(p, n));
    return m.get(n)!;
  }

  /** Construit le décor d'un lieu (et le reconstruit quand les grilles du cœur se lèvent). */
  setLevel(lv: GLLevel) {
    const gl = this.gl;
    const texChanged = !this.lv || this.lv.walls !== lv.walls || this.lv.water !== lv.water || this.lv.doors !== lv.doors || this.lv.cellFloor !== lv.cellFloor || this.lv.cellWall !== lv.cellWall;
    this.lv = lv;
    // ── textures du décor : une pile de couches de même taille ──
    const layers: Tex[] = [];
    const idx = new Map<Tex, number>();
    const L = (t: Tex) => { let i = idx.get(t); if (i === undefined) { i = layers.length; layers.push(t); idx.set(t, i); } return i; };
    lv.walls.forEach(L); lv.floors.forEach(L); L(lv.ceil); L(lv.bars);
    if (lv.cellFloor) for (const t of lv.cellFloor) if (t) L(t);
    if (lv.cellWall) for (const t of lv.cellWall) if (t) L(t);
    const wb = layers.length; lv.water.forEach((t) => { layers.push(t); });
    const lb = layers.length; lv.lava.forEach((t) => { layers.push(t); });
    this.doorBase = layers.length; lv.doors.forEach((t) => { layers.push(t); });
    this.anim = [wb, Math.max(1, lv.water.length), lb, Math.max(1, lv.lava.length)];
    if (texChanged || !this.arr) {
      let S = 16;
      for (const t of layers) S = Math.max(S, t.w, t.h);
      S = Math.min(64, S);
      const data = new Uint8Array(S * S * 4 * layers.length);
      const d32 = new Uint32Array(data.buffer);
      layers.forEach((t, l) => {
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
          d32[l * S * S + y * S + x] = t.px[Math.floor(y * t.h / S) * t.w + Math.floor(x * t.w / S)];
      });
      if (this.arr) gl.deleteTexture(this.arr);
      this.arr = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.arr);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, S, S, layers.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      // textures lisses : filtrage bilinéaire et mipmaps (le décor ne « fourmille » plus au loin)
      // décor lissé (bilinéaire + mipmaps) : il se distingue des sprites nets, cernés de noir
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.aniso, 4);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    }
    // ── géométrie ──
    const g = lv.grid, gw = g.w, gh = g.h, T = g.tiles, H = lv.wallH;
    const V: number[] = [], I: number[] = [];
    // x, y, z, u, v, couche, genre, nx, ny, e
    const quad = (p: number[][], uv: number[][], layer: number, kind: number, nx: number, ny: number, e: number[] = [0, 0, 0, 0]) => {
      const b = V.length / 10;
      for (let i = 0; i < 4; i++) V.push(p[i][0], p[i][1], p[i][2], uv[i][0], uv[i][1], layer, kind, nx, ny, e[i]);
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };
    const at = (x: number, y: number) => x < 0 || y < 0 || x >= gw || y >= gh ? WALL : T[y * gw + x];
    const liquid = (t: number) => t === WATER || t === LAVA;
    const open = (t: number) => t !== WALL && t !== CHASM;
    const floorL = lv.floors.map(L), wallL = lv.walls.map(L), ceilL = L(lv.ceil), barsL = L(lv.bars);
    const N4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    // relief des murs : bosses déterministes (mêmes pour un sommet partagé)
    const bumpAt = (x: number, y: number, z: number) => {
      let h = (Math.round(x * 8) * 73856093) ^ (Math.round(y * 8) * 19349663) ^ (Math.round(z * 8) * 83492791);
      h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h ^= h >>> 15;
      return ((h >>> 0) % 1000) / 1000 - 0.5;
    };
    // face verticale sur le bord (tx,ty)→voisin (nx,ny), vue depuis le voisin ; de z0 à z1.
    // Découpée en petits polygones (bossus si bump) : murs de pierre irréguliers façon MediEvil.
    const face = (tx: number, ty: number, nx: number, ny: number, z0: number, z1: number, layer: number, kind: number, vScale = 1, bump = 0, off = 0) => {
      const cx = tx + 0.5 + nx * (0.5 + off), cy = ty + 0.5 + ny * (0.5 + off);
      const rx = ny, ry = -nx;   // droite de celui qui regarde la face
      const ax = cx - rx * 0.5, ay = cy - ry * 0.5;
      const ua = ax * rx + ay * ry;
      const nu = bump ? 3 : 1, nv = bump ? Math.max(2, Math.round((z1 - z0) / 0.45)) : 1;
      const b = V.length / 10;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const u = i / nu, z = z1 + (z0 - z1) * j / nv;
        let x = ax + rx * u, y = ay + ry * u;
        if (bump && i > 0 && i < nu && j > 0 && j < nv) { let k = bumpAt(x, y, z) * bump; if (k > 0) k *= 0.4; x += nx * k; y += ny * k; }
        V.push(x, y, z, ua + u, (H - z) * vScale, layer, kind, nx, ny, 0);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const q = b + j * (nu + 1) + i;
        // diagonales alternées : les facettes accrochent la lumière différemment
        if ((i + j) & 1) I.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1);
        else I.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1);
      }
    };
    // bande horizontale le long d'un bord (dessus d'une plinthe, dessous d'une corniche)
    const ledge = (tx: number, ty: number, nx: number, ny: number, z: number, depth: number, layer: number, kind: number) => {
      const cx = tx + 0.5 + nx * 0.5, cy = ty + 0.5 + ny * 0.5, rx = ny, ry = -nx;
      const ax = cx - rx * 0.5, ay = cy - ry * 0.5, bx = cx + rx * 0.5, by = cy + ry * 0.5;
      quad([[ax, ay, z], [bx, by, z], [bx + nx * depth, by + ny * depth, z], [ax + nx * depth, ay + ny * depth, z]],
        [[ax, ay], [bx, by], [bx + nx * depth, by + ny * depth], [ax + nx * depth, ay + ny * depth]], layer, kind, nx, ny);
    };
    // sol ou plafond découpé (2×2 : la texture ondule moins sous les pieds)
    const flat = (tx: number, ty: number, z: number, layer: number, kind: number, n: number) => {
      const b = V.length / 10;
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) V.push(tx + i / n, ty + j / n, z, tx + i / n, ty + j / n, layer, kind, 0, 0, 0);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = b + j * (n + 1) + i; I.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
    };
    const CH = 8;
    this.chunks = [];
    for (let cy0 = 0; cy0 < gh; cy0 += CH) for (let cx0 = 0; cx0 < gw; cx0 += CH) {
    const iStart = I.length;
    for (let ty = cy0; ty < Math.min(gh, cy0 + CH); ty++) for (let tx = cx0; tx < Math.min(gw, cx0 + CH); tx++) {
      const t = T[ty * gw + tx];
      if (t === WALL) {
        const cwt = lv.cellWall?.[ty * gw + tx];
        const wl = cwt ? L(cwt) : wallL[((tx * 3 + ty * 5) & 0x7fffffff) % wallL.length];
        const door = ty * gw + tx === lv.exitTile && lv.doors.length > 0;
        for (const [nx, ny] of N4) {
          const nt = at(tx + nx, ty + ny);
          if (nt === WALL) continue;
          const z0 = nt === CHASM ? -PIT : liquid(nt) ? -LIQ : 0;
          if (door) face(tx, ty, nx, ny, 0, H, 0, 5, 1 / H);
          else {
            face(tx, ty, nx, ny, z0, H - VB, wl, 2, 1, 0.34);
            // pilastre (demi-colonne) une case sur trois le long des murs droits : rythme les salles
            {
              const rx = ny, ry = -nx;
              const straight = at(tx + rx, ty + ry) === WALL && at(tx - rx, ty - ry) === WALL
                && open(at(tx + rx + nx, ty + ry + ny)) && open(at(tx - rx + nx, ty - ry + ny));
              if (straight && ((tx * rx + ty * ry) % 3 + 3) % 3 === 0 && z0 === 0) {
                const cx = tx + 0.5 + nx * 0.5, cy = ty + 0.5 + ny * 0.5, hw = 0.17, dp = 0.16, top = H - VB * 0.5;
                const ua = cx * rx + cy * ry;
                const P = (u: number, o: number, z: number) => [cx + rx * u + nx * o, cy + ry * u + ny * o, z];
                quad([P(-hw, dp, top), P(hw, dp, top), P(hw, dp, 0), P(-hw, dp, 0)], [[ua - hw, H - top], [ua + hw, H - top], [ua + hw, H], [ua - hw, H]], wl, 12, nx, ny);
                quad([P(-hw, 0, top), P(-hw, dp, top), P(-hw, dp, 0), P(-hw, 0, 0)], [[0, H - top], [dp, H - top], [dp, H], [0, H]], wl, 12, nx, ny);
                quad([P(hw, dp, top), P(hw, 0, top), P(hw, 0, 0), P(hw, dp, 0)], [[0, H - top], [dp, H - top], [dp, H], [0, H]], wl, 12, nx, ny);
                quad([P(-hw, 0, top), P(hw, 0, top), P(hw, dp, top), P(-hw, dp, top)], [[0, 0], [1, 0], [1, dp], [0, dp]], wl, 12, nx, ny);
              }
            }
            // voûte biseautée : un pan incliné relie le haut du mur au plafond
            {
              const cx = tx + 0.5 + nx * 0.5, cy = ty + 0.5 + ny * 0.5, rx = ny, ry = -nx;
              const ax = cx - rx * 0.5, ay = cy - ry * 0.5, bx = cx + rx * 0.5, by = cy + ry * 0.5;
              // les pans voisins se rejoignent en onglet dans les coins rentrants
              const inA = at(tx - rx + nx, ty - ry + ny) === WALL ? VB : 0, inB = at(tx + rx + nx, ty + ry + ny) === WALL ? VB : 0;
              const ua = ax * rx + ay * ry;
              quad([[ax + nx * VB + rx * inA, ay + ny * VB + ry * inA, H], [bx + nx * VB - rx * inB, by + ny * VB - ry * inB, H], [bx, by, H - VB], [ax, ay, H - VB]],
                [[ua + inA, 0], [ua + 1 - inB, 0], [ua + 1, VB * 1.4], [ua, VB * 1.4]], wl, 14, nx, ny);
            }
            if (z0 === 0) { face(tx, ty, nx, ny, 0, 0.11, wl, 12, 1, 0, 0.05); ledge(tx, ty, nx, ny, 0.11, 0.05, wl, 12); }
          }
          if (door && z0 < 0) face(tx, ty, nx, ny, z0, 0, wl, 2);
        }
        // dessus du mur, vu seulement de la vue de dessus du Maître (roche plus sombre loin des salles)
        {
          let edge = false;
          for (let oy = -1; oy <= 1 && !edge; oy++) for (let ox = -1; ox <= 1; ox++) if (at(tx + ox, ty + oy) !== WALL) { edge = true; break; }
          quad([[tx, ty, H - VB], [tx + 1, ty, H - VB], [tx + 1, ty + 1, H - VB], [tx, ty + 1, H - VB]], [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]], ceilL, 15, 0, 0, edge ? [0, 0, 0, 0] : [1, 1, 1, 1]);
        }
        continue;
      }
      // plafond
      flat(tx, ty, H, ceilL, 1, 1);
      // poutres de bois en travers des couloirs et des salles, une case sur quatre
      {
        const hall = at(tx, ty - 1) === WALL && at(tx, ty + 1) === WALL;   // couloir est-ouest : poutres nord-sud
        const bw = 0.1, bz = H - 0.24;
        if (hall ? tx % 4 === 1 : ty % 4 === 1) {
          const box = (x0: number, y0: number, x1: number, y1: number) => {
            quad([[x0, y0, bz], [x1, y0, bz], [x1, y1, bz], [x0, y1, bz]], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ceilL, 13, 0, 0);
            const side = (ax: number, ay: number, bx: number, by: number) =>
              quad([[ax, ay, H], [bx, by, H], [bx, by, bz], [ax, ay, bz]], [[ax + ay, 0], [bx + by, 0], [bx + by, H - bz], [ax + ay, H - bz]], ceilL, 13, 0, 0);
            if (hall) { side(x0, y0, x0, y1); side(x1, y0, x1, y1); } else { side(x0, y0, x1, y0); side(x0, y1, x1, y1); }
          };
          if (hall) box(tx + 0.5 - bw, ty, tx + 0.5 + bw, ty + 1); else box(tx, ty + 0.5 - bw, tx + 1, ty + 0.5 + bw);
        }
      }
      if (t === CHASM) {
        quad([[tx, ty, -PIT], [tx + 1, ty, -PIT], [tx + 1, ty + 1, -PIT], [tx, ty + 1, -PIT]], [[0, 0], [1, 0], [1, 1], [0, 1]], 0, 9, 0, 0);
        // parois du gouffre sous le sol des cases voisines
        for (const [nx, ny] of N4) {
          const nt = at(tx + nx, ty + ny);
          if (nt === WALL || nt === CHASM) continue;
          // face du voisin, vue depuis le gouffre
          face(tx + nx, ty + ny, -nx, -ny, -PIT, liquid(nt) ? -LIQ : 0, wallL[0], 8, 1, 0.3);
        }
        continue;
      }
      if (liquid(t)) {
        const kind = t === WATER ? 3 : 4;
        quad([[tx, ty, -LIQ], [tx + 1, ty, -LIQ], [tx + 1, ty + 1, -LIQ], [tx, ty + 1, -LIQ]], [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]], 0, kind, 0, 0);
        for (const [nx, ny] of N4) {
          const nt = at(tx + nx, ty + ny);
          if (open(nt) && !liquid(nt)) face(tx + nx, ty + ny, -nx, -ny, -LIQ, 0, 0, 11);
        }
        continue;
      }
      // sol
      const fl = lv.cellFloor?.[ty * gw + tx];
      const layer = fl ? L(fl) : floorL[((tx * 7 + ty * 13) & 0x7fffffff) % floorL.length];
      flat(tx, ty, 0, layer, 0, 2);
      // bandes de berge (eau, lave) et liseré du gouffre, posées sur le bord du sol
      for (const [nx, ny] of N4) {
        const nt = at(tx + nx, ty + ny);
        const kind = nt === CHASM ? 6 : liquid(nt) ? 7 : -1;
        if (kind < 0) continue;
        const Wd = 0.3, z = 0.003;
        // bande le long du bord (côté n), e = distance au bord
        const ex = tx + 0.5 + nx * 0.5, ey = ty + 0.5 + ny * 0.5;
        const rx = ny, ry = -nx;
        const p0 = [ex - rx * 0.5, ey - ry * 0.5], p1 = [ex + rx * 0.5, ey + ry * 0.5];
        const q0 = [p0[0] - nx * Wd, p0[1] - ny * Wd], q1 = [p1[0] - nx * Wd, p1[1] - ny * Wd];
        quad([[p0[0], p0[1], z], [p1[0], p1[1], z], [q1[0], q1[1], z], [q0[0], q0[1], z]], [[0, 0], [1, 0], [1, 1], [0, 1]], 0, kind, 0, 0, [0, 0, Wd, Wd]);
      }
      if (t === GATE && !lv.noBars?.has(ty * gw + tx)) {
        // grille : un plan ajouré au milieu de la case, dans le sens de la rangée de grilles
        const alongX = !open(at(tx - 1, ty)) || at(tx - 1, ty) === GATE || at(tx + 1, ty) === GATE || !open(at(tx + 1, ty));
        if (alongX) quad([[tx, ty + 0.5, H], [tx + 1, ty + 0.5, H], [tx + 1, ty + 0.5, 0], [tx, ty + 0.5, 0]], [[tx, 0], [tx + 1, 0], [tx + 1, H], [tx, H]], barsL, 10, 0, 0);
        else quad([[tx + 0.5, ty, H], [tx + 0.5, ty + 1, H], [tx + 0.5, ty + 1, 0], [tx + 0.5, ty, 0]], [[ty, 0], [ty + 1, 0], [ty + 1, H], [ty, H]], barsL, 10, 0, 0);
      }
    }
    // marge d'une tuile : pilastres, parois des gouffres et berges débordent sur les cases voisines
    if (I.length > iStart) this.chunks.push({ start: iStart, count: I.length - iStart, x0: cx0 - 1, y0: cy0 - 1, x1: Math.min(gw, cx0 + CH) + 1, y1: Math.min(gh, cy0 + CH) + 1 });
    }
    // téléversement
    for (const b of this.bufs) gl.deleteBuffer(b);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer()!, ib = gl.createBuffer()!;
    this.bufs = [vb, ib];
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
    const st = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, st, 20);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 36);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(I), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.nIdx = I.length;
    this.lw = 0;   // la carte de lumière est recréée à la prochaine image
  }

  /** Matrice d'une pièce : position, cap, échelle, basculement, puis son mouvement propre (couvercle, manette). */
  private modelMatrix(m: GLModel, anim?: "lid" | "handle" | "doorL" | "doorR", pivot?: [number, number, number]) {
    // composition à la main (colonnes) : M = T · Rz(yaw) · S · Bascule(autour du centre) · Anim(autour du pivot)
    let A = ident();
    if (anim && pivot) {
      // battants de porte : ils pivotent sur leurs gonds (axe vertical), vers l'intérieur de la salle (+y)
      const a = anim === "lid" ? -m.open * 1.9 : anim === "doorL" ? m.open * 1.45 : anim === "doorR" ? -m.open * 1.45 : -m.open * 0.6;
      const R = anim === "lid" ? rotX(a) : anim === "doorL" || anim === "doorR" ? rotZ(a) : rotY(a);
      A = mul(translate(pivot[0], pivot[1], pivot[2]), mul(R, translate(-pivot[0], -pivot[1], -pivot[2])));
    }
    if (m.roll) A = mul(mul(translate(0, 0, 0.2), mul(rotY(m.roll), translate(0, 0, -0.2))), A);
    const M = mul(translate(m.cx, m.cy, m.z), mul(rotZ(m.yaw), mul(scaleM(m.scale), A)));
    this.mat.set(M);
  }

  /** Texture d'un sprite (mise en cache ; oubliée quand elle ne sert plus). */
  private spriteTex(t: Tex) {
    const gl = this.gl;
    let e = this.sprTex.get(t);
    if (!e) {
      const tx = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tx);
      // couleurs prémultipliées par l'alpha : le filtrage ne fait pas baver de liseré sombre aux bords
      const src = new Uint8Array(t.px.buffer, t.px.byteOffset, t.w * t.h * 4), pm = new Uint8Array(src.length);
      for (let i = 0; i < src.length; i += 4) {
        const a = src[i + 3];
        if (a === 255) { pm[i] = src[i]; pm[i + 1] = src[i + 1]; pm[i + 2] = src[i + 2]; pm[i + 3] = 255; }
        else if (a > 0) { pm[i] = src[i] * a / 255; pm[i + 1] = src[i + 1] * a / 255; pm[i + 2] = src[i + 2] * a / 255; pm[i + 3] = a; }
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pm);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      e = { t: tx, used: 0 };
      this.sprTex.set(t, e);
    }
    e.used = this.frameNo;
    return e.t;
  }

  /** Dessine la scène dans son image tampon. L'image n'apparaît qu'à present(), une fois l'arme dessinée. */
  render(f: GLFrame) {
    const gl = this.gl, lv = this.lv;
    if (!lv || !this.vao) return;
    this.frameNo++;
    const { W, H } = this, { ss, msaa } = this.q;
    // ── image tampon en projection plane, assez grande pour la projection mêlée ──
    const margin = 2 / f.vmin;
    const ytMin = -f.hor / f.vmin - margin, ytR = H / f.vmin + 2 * margin;
    const fw0 = f.top ? W : Math.max(16, Math.min(2048, Math.round(2 * f.plane * f.proj))), fh0 = f.top ? H : Math.max(16, Math.min(2048, Math.round(f.proj * ytR)));
    const fw = fw0 * ss, fh = fh0 * ss;
    if (fw !== this.fw || fh !== this.fh) {
      this.fw = fw; this.fh = fh;
      gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const filt = ss > 1 ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth);
      if (msaa > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, msaa, gl.DEPTH_COMPONENT24, fw, fh);
      else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, fw, fh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, msaa > 0 ? null : this.fboDepth);
      if (this.msFbo) { gl.deleteFramebuffer(this.msFbo); gl.deleteRenderbuffer(this.msColor); this.msFbo = this.msColor = null; }
      if (msaa > 0) {
        // arêtes du décor lissées : rendu multi-échantillonné, résolu ensuite dans la texture
        this.msFbo = gl.createFramebuffer()!; this.msColor = gl.createRenderbuffer()!;
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.msColor);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, msaa, gl.RGBA8, fw, fh);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.msFbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msColor);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
      }
    }
    // carte de lumière du moment (renvoyée seulement quand elle a changé)
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.light);
    if (this.lw !== f.lightW || this.lh !== f.lightH) {
      this.lw = f.lightW; this.lh = f.lightH;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.lw, this.lh, 0, gl.RGBA, gl.UNSIGNED_BYTE, f.light);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    } else if (f.lightDirty) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.lw, this.lh, gl.RGBA, gl.UNSIGNED_BYTE, f.light);

    gl.bindFramebuffer(gl.FRAMEBUFFER, msaa > 0 ? this.msFbo : this.fbo);
    gl.viewport(0, 0, fw, fh);
    const fog = rgbOf(f.fog);
    gl.clearColor(fog[0], fog[1], fog[2], 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);

    const common = (p: WebGLProgram) => {
      gl.useProgram(p);
      gl.uniform3f(this.U(p, "uCam"), f.px, f.py, f.eye);
      gl.uniform2f(this.U(p, "uDir"), f.dx, f.dy);
      gl.uniform4f(this.U(p, "uProj"), f.plane, ytMin, ytR, 0);
      gl.uniform1f(this.U(p, "uT"), f.t);
      gl.uniform1f(this.U(p, "uVis"), f.vis);
      gl.uniform3f(this.U(p, "uFog"), fog[0], fog[1], fog[2]);
      gl.uniform3f(this.U(p, "uLantern"), f.lantern[0], f.lantern[1], f.lantern[2]);
      gl.uniform2f(this.U(p, "uGrid"), lv.grid.w, lv.grid.h);
      gl.uniform1i(this.U(p, "uLight"), 1);
      gl.uniform1i(this.U(p, "uTop"), f.top ? 1 : 0);
      if (f.top) gl.uniformMatrix4fv(this.U(p, "uVP"), false, f.top.vp);
    };

    // ── décor : seulement les blocs à portée de vue et devant l'œil ──
    const pw = this.pWorld;
    common(pw);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.arr);
    gl.uniform1i(this.U(pw, "uTex"), 0);
    gl.uniform4f(this.U(pw, "uAnim"), this.anim[0], this.anim[1], this.anim[2], this.anim[3]);
    gl.uniform1f(this.U(pw, "uDoor"), this.doorBase + Math.max(0, Math.min(lv.doors.length - 1, f.door)));
    const ab = rgbOf(lv.abyss), rm = rgbOf(lv.rim), bk = rgbOf(lv.bank);
    gl.uniform3f(this.U(pw, "uAbyss"), ab[0], ab[1], ab[2]);
    gl.uniform3f(this.U(pw, "uRim"), rm[0], rm[1], rm[2]);
    gl.uniform3f(this.U(pw, "uBank"), bk[0], bk[1], bk[2]);
    gl.uniform1f(this.U(pw, "uPit"), PIT);
    gl.uniform1i(this.U(pw, "uTopF"), f.top ? 1 : 0);
    // les sommets restent accrochés à la grille de la vue basse résolution (même tremblement PS1 qu'avant)
    gl.uniform2f(this.U(pw, "uSnap"), fw0 / 2, fh0 / 2);
    gl.bindVertexArray(this.vao);
    {
      // au-delà de trois fois la portée de la lanterne, le décor n'est plus que la couleur du brouillard (voir FS_WORLD)
      const far = f.vis * 3.05 + 1.5, pl = f.plane * 1.12 + 0.08;
      let runStart = -1, runCount = 0, tris = 0, calls = 0;
      const flush = () => { if (runCount) { gl.drawElements(gl.TRIANGLES, runCount, gl.UNSIGNED_INT, runStart * 4); tris += runCount / 3; calls++; } runCount = 0; };
      const tp = f.top;
      for (const c of this.chunks) {
        if (tp) {
          // vue de dessus : les blocs dans le rectangle vu (les murs montent à l'écran : marge au sud)
          if (c.x1 < tp.x0 - 1 || c.x0 > tp.x1 + 1 || c.y1 < tp.y0 - 1 || c.y0 > tp.y1 + 3) continue;
          if (runCount && c.start === runStart + runCount) runCount += c.count;
          else { flush(); runStart = c.start; runCount = c.count; }
          continue;
        }
        const nx = f.px < c.x0 ? c.x0 : f.px > c.x1 ? c.x1 : f.px, ny = f.py < c.y0 ? c.y0 : f.py > c.y1 ? c.y1 : f.py;
        const ddx = nx - f.px, ddy = ny - f.py;
        let on = ddx * ddx + ddy * ddy <= far * far;
        if (on && (ddx !== 0 || ddy !== 0)) {
          let behind = 0, left = 0, right = 0;
          for (let i = 0; i < 4; i++) {
            const ox = (i & 1 ? c.x1 : c.x0) - f.px, oy = (i & 2 ? c.y1 : c.y0) - f.py;
            const d = f.dx * ox + f.dy * oy, lat = -f.dy * ox + f.dx * oy;
            if (d < 0) behind++;
            if (lat > pl * d) right++;
            if (lat < -pl * d) left++;
          }
          if (behind === 4 || left === 4 || right === 4) on = false;
        }
        if (!on) continue;
        if (runCount && c.start === runStart + runCount) runCount += c.count;
        else { flush(); runStart = c.start; runCount = c.count; }
      }
      flush();
      this.stats.tris = tris; this.stats.total = this.nIdx / 3; this.stats.calls = calls;
    }

    // ── marques au sol (pièges, attaques annoncées, chemin lumineux) ──
    gl.bindVertexArray(this.quadVao);
    gl.enable(gl.BLEND);
    // l'alpha du tampon reste à 1 sur le décor (tramé), passe à 0 sous les sprites (nets)
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
    if (f.decals.length) {
      const pd = this.pDecal;
      common(pd);
      gl.uniform1i(this.U(pd, "uMode"), 1);
      gl.uniform1i(this.U(pd, "uS"), 0);
      for (const d of f.decals) {
        if (d.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.spriteTex(d.tex)); }
        gl.uniform4f(this.U(pd, "uQ"), d.cx, d.cy, d.rr, 0.006);
        gl.uniform3f(this.U(pd, "uDcen"), d.cx, d.cy, d.rr);
        gl.uniform1i(this.U(pd, "uDm"), d.mode);
        gl.uniform3f(this.U(pd, "uDc"), d.color[0], d.color[1], d.color[2]);
        gl.uniform3f(this.U(pd, "uDt"), d.tint[0], d.tint[1], d.tint[2]);
        gl.uniform1f(this.U(pd, "uDa"), d.a);
        gl.uniform1i(this.U(pd, "uRing"), d.ring ? 1 : 0);
        gl.uniform4f(this.U(pd, "uDp"), d.dir, d.half, d.lw, d.prog);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    // ── objets en volume : la pièce, puis sa coque inversée (faces arrière seules) pour le contour ──
    if (f.models.length) {
      gl.disable(gl.BLEND);
      gl.depthMask(true); gl.depthFunc(gl.LESS);
      const pm = this.pModel;
      common(pm);
      gl.uniform2f(this.U(pm, "uSnap"), fw0 / 2, fh0 / 2);
      gl.uniform1f(this.U(pm, "uPxW"), f.top ? f.top.pxw : 2 * f.plane / W);
      if (f.top) gl.uniformMatrix4fv(this.U(pm, "uVP"), false, f.top.vpObj);   // objets un peu plus hauts que les murs à l'écran
      // la projection du jeu est en miroir de celle d'OpenGL : les faces tournées vers nous sont « horaires »
      gl.frontFace(gl.CW);
      for (const m of f.models) {
        const list = this.parts.get(m.kind);
        if (!list) continue;
        gl.uniform3f(this.U(pm, "uTint"), m.tint[0], m.tint[1], m.tint[2]);
        gl.uniform3f(this.U(pm, "uGlow"), m.glow[0], m.glow[1], m.glow[2]);
        gl.uniform1f(this.U(pm, "uFlash"), m.flash);
        gl.uniform1f(this.U(pm, "uMinK"), m.k);
        if (m.outline) gl.uniform3f(this.U(pm, "uOutline"), m.outline[0], m.outline[1], m.outline[2]);
        for (const part of list) {
          this.modelMatrix(m, part.anim, part.pivot);
          gl.uniformMatrix4fv(this.U(pm, "uM"), false, this.mat);
          gl.bindVertexArray(part.vao);
          gl.disable(gl.CULL_FACE);
          gl.uniform1f(this.U(pm, "uHull"), 0);
          gl.drawArrays(gl.TRIANGLES, 0, part.count);
          if (m.outline && m.ow > 0) {
            gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
            gl.uniform1f(this.U(pm, "uHull"), m.ow);
            gl.drawArrays(gl.TRIANGLES, 0, part.count);
          }
        }
      }
      gl.disable(gl.CULL_FACE);
      gl.frontFace(gl.CCW);
      gl.bindVertexArray(this.quadVao);
      gl.enable(gl.BLEND);
    }

    // ── sprites, du plus lointain au plus proche ; leurs bords se fondent (l'alpha du tampon s'efface sous eux) ──
    gl.depthFunc(gl.LESS);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    const ps = this.pQuad;
    common(ps);
    gl.uniform1i(this.U(ps, "uMode"), 0);
    gl.uniform1i(this.U(ps, "uS"), 0);
    gl.uniform1f(this.U(ps, "uSS"), ss);
    gl.activeTexture(gl.TEXTURE0);
    for (const s of f.sprites) {
      gl.bindTexture(gl.TEXTURE_2D, this.spriteTex(s.tex));
      gl.depthMask(s.alpha >= 0.5);
      gl.uniform4f(this.U(ps, "uQ"), s.cx, s.cy, s.hw, s.s);
      gl.uniform2f(this.U(ps, "uZ"), s.zb, s.zt);
      gl.uniform2f(this.U(ps, "uTs"), s.tex.w, s.tex.h);
      gl.uniform2f(this.U(ps, "uPad"), s.pu, s.pv);
      gl.uniform1i(this.U(ps, "uFlip"), s.flip ? 1 : 0);
      gl.uniform1f(this.U(ps, "uK"), s.k);
      gl.uniform3f(this.U(ps, "uLt"), s.lt[0], s.lt[1], s.lt[2]);
      gl.uniform3f(this.U(ps, "uTint"), s.tint[0], s.tint[1], s.tint[2]);
      if (s.fill) gl.uniform4f(this.U(ps, "uFill"), s.fill[0], s.fill[1], s.fill[2], 1); else gl.uniform4f(this.U(ps, "uFill"), 0, 0, 0, 0);
      gl.uniform1f(this.U(ps, "uFlash"), s.flash);
      gl.uniform1i(this.U(ps, "uPlain"), s.plain ? 1 : 0);
      gl.uniform1f(this.U(ps, "uAlpha"), s.alpha);
      if (s.outline) gl.uniform4f(this.U(ps, "uOutline"), s.outline[0], s.outline[1], s.outline[2], 1); else gl.uniform4f(this.U(ps, "uOutline"), 0, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    if (msaa > 0) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo);
      gl.blitFramebuffer(0, 0, fw, fh, 0, 0, fw, fh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    this.last = f; this.lastY[0] = ytMin; this.lastY[1] = ytR;

    // textures de sprites oubliées
    if (this.frameNo % 120 === 0) for (const [t, e] of this.sprTex) if (this.frameNo - e.used > 600) { gl.deleteTexture(e.t); this.sprTex.delete(t); }
  }

  /**
   * Passes finales, directement à l'écran (plus de copie vers un canevas 2D) : projection mêlée et tramage PS1,
   * arme du héros (le canevas 2D « overlay » de la vue, envoyé comme texture), lueurs, étalonnage et vignette.
   */
  present(overlay: HTMLCanvasElement | null) {
    const gl = this.gl, f = this.last;
    if (!f) return;
    const { W, H } = this, { ss, bloom } = this.q, OW = W * ss, OH = H * ss;
    if (!this.tMain) this.tMain = this.target(OW, OH);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    // arme : le canevas 2D de la vue devient une texture (prémultipliée)
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.ovTex);
    if (overlay) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    const filt = ss > 1 ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    // ── passe 1 : projection mêlée, tramage, arme ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tMain.fbo);
    gl.viewport(0, 0, OW, OH);
    const pp = this.pPost;
    gl.useProgram(pp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
    gl.uniform1i(this.U(pp, "uF"), 0);
    gl.uniform1i(this.U(pp, "uOv"), 1);
    gl.uniform2f(this.U(pp, "uWH"), W, H);
    gl.uniform1f(this.U(pp, "uSS"), ss);
    gl.uniform1i(this.U(pp, "uSmooth"), ss > 1 ? 1 : 0);
    gl.uniform1i(this.U(pp, "uTop"), f.top ? 1 : 0);
    gl.uniform4f(this.U(pp, "uP"), f.plane, f.pan, f.hf, f.proj);
    gl.uniform3f(this.U(pp, "uY"), f.hor, this.lastY[0], this.lastY[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // ── lueurs : seuil, puis deux allers-retours de flou (mêmes réglages que la vue du Maître) ──
    if (bloom) {
      if (!this.tA) { this.tA = this.target(OW, OH); this.tB = this.target(OW, OH); }
      const tA = this.tA, tB = this.tB!;
      const pb = this.pBright;
      gl.useProgram(pb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, tA.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.tMain.tex);
      gl.uniform1i(this.U(pb, "uF"), 0);
      gl.uniform2f(this.U(pb, "uRes"), OW, OH);
      gl.uniform1f(this.U(pb, "uThreshold"), BLOOM.threshold);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const pl = this.pBlur;
      gl.useProgram(pl);
      gl.uniform1i(this.U(pl, "uF"), 0);
      gl.uniform2f(this.U(pl, "uRes"), OW, OH);
      for (let i = 0; i < 2; i++) {
        const k = (1 + i * 1.3) * ss / 2 * 1.4;
        gl.bindFramebuffer(gl.FRAMEBUFFER, tB.fbo);
        gl.bindTexture(gl.TEXTURE_2D, tA.tex);
        gl.uniform2f(this.U(pl, "uOffset"), k / OW, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, tA.fbo);
        gl.bindTexture(gl.TEXTURE_2D, tB.tex);
        gl.uniform2f(this.U(pl, "uOffset"), 0, k / OH);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    // ── image finale ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, OW, OH);
    const pf = this.pFinal;
    gl.useProgram(pf);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom ? this.tA!.tex : this.ovTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tMain.tex);
    gl.uniform1i(this.U(pf, "uF"), 0);
    gl.uniform1i(this.U(pf, "uB"), 1);
    gl.uniform2f(this.U(pf, "uRes"), OW, OH);
    gl.uniform1f(this.U(pf, "uBloom"), bloom ? BLOOM.strength : 0);
    gl.uniform3f(this.U(pf, "uTint"), f.grade.tint[0], f.grade.tint[1], f.grade.tint[2]);
    gl.uniform1f(this.U(pf, "uSat"), f.grade.sat);
    gl.uniform1f(this.U(pf, "uContrast"), f.grade.contrast);
    gl.uniform1f(this.U(pf, "uVig"), VIGNETTE);
    gl.uniform1f(this.U(pf, "uDark"), f.dark);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// ── petites matrices 4×4 (colonnes, comme WebGL) ──
type M4 = number[];
const ident = (): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const translate = (x: number, y: number, z: number): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaleM = (k: number): M4 => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1];
const rotX = (a: number): M4 => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
const rotY = (a: number): M4 => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
const rotZ = (a: number): M4 => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
function mul(a: M4, b: M4): M4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = v;
  }
  return o;
}
