// ─────────────────────────────────────────────────────────────
//  Post-traitement (WebGL) de la caméra du jeu, en deux étapes :
//   1. Lueurs : les zones claires (flammes, lave, cristaux, sorts)
//      sont isolées, floutées à demi-résolution puis rajoutées à l'image.
//   2. Rendu : aplats et contours façon cel shading, étalonnage des
//      couleurs propre au lieu, vignette, ondulation de chaleur,
//      aberration chromatique brève quand le héros est touché.
// ─────────────────────────────────────────────────────────────
import Phaser from "phaser";
import { BLOOM, GRADE_GLSL, VIGNETTE } from "./look";

const PostFX = Phaser.Renderer.WebGL.Pipelines.PostFXPipeline;
type Target = Phaser.Renderer.WebGL.RenderTarget;

const BRIGHT = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform float uThreshold;
varying vec2 outTexCoord;
void main() {
  vec4 c = texture2D(uMainSampler, outTexCoord);
  // moyenne entre la composante la plus vive et la luminosité perçue : les flammes et les cristaux passent, pas un simple coffre
  float l = mix(max(c.r, max(c.g, c.b)), dot(c.rgb, vec3(0.299, 0.587, 0.114)), 0.5);
  gl_FragColor = vec4(c.rgb * smoothstep(uThreshold, uThreshold + 0.25, l), 1.0);
}`;

const BLUR = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uOffset;
varying vec2 outTexCoord;
void main() {
  vec4 s = texture2D(uMainSampler, outTexCoord) * 0.227027;
  s += texture2D(uMainSampler, outTexCoord + uOffset * 1.384615) * 0.316216;
  s += texture2D(uMainSampler, outTexCoord - uOffset * 1.384615) * 0.316216;
  s += texture2D(uMainSampler, outTexCoord + uOffset * 3.230769) * 0.070270;
  s += texture2D(uMainSampler, outTexCoord - uOffset * 3.230769) * 0.070270;
  gl_FragColor = s;
}`;

const TOON = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform vec2 uRes;
uniform float uTime;
uniform float uToon;
uniform float uSat;
uniform float uContrast;
uniform float uVig;
uniform float uHit;
uniform float uHeat;
uniform vec3 uTint;
uniform float uDark;
uniform float uAA;
varying vec2 outTexCoord;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
${GRADE_GLSL}
// Anti-crénelage (FXAA, version courte) : là où la luminosité change brusquement, on mélange le long du bord.
vec3 fxaa(vec2 uv, vec2 px, vec3 m) {
  float lNW = luma(texture2D(uMainSampler, uv + vec2(-1.0, -1.0) * px).rgb), lNE = luma(texture2D(uMainSampler, uv + vec2(1.0, -1.0) * px).rgb);
  float lSW = luma(texture2D(uMainSampler, uv + vec2(-1.0, 1.0) * px).rgb), lSE = luma(texture2D(uMainSampler, uv + vec2(1.0, 1.0) * px).rgb);
  float lM = luma(m);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.04, lMax * 0.125)) return m;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), vec2(-8.0), vec2(8.0)) * px;
  vec3 a = 0.5 * (texture2D(uMainSampler, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(uMainSampler, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(uMainSampler, uv - dir * 0.5).rgb + texture2D(uMainSampler, uv + dir * 0.5).rgb);
  float lB = luma(b);
  return (lB < lMin || lB > lMax) ? a : b;
}
void main() {
  vec2 px = 1.0 / uRes;
  vec2 uv = outTexCoord;
  // chaleur : l'image ondule très légèrement
  uv += vec2(sin(uv.y * 80.0 + uTime * 2.6), cos(uv.x * 60.0 + uTime * 2.1)) * px * uHeat;
  vec4 src = texture2D(uMainSampler, uv);
  vec3 c = uAA > 0.5 ? fxaa(uv, px, src.rgb) : src.rgb;
  // coup reçu : le rouge et le bleu se décalent un instant vers les bords
  if (uHit > 0.001) {
    vec2 d = (uv - 0.5) * uHit * 0.02;
    c.r = texture2D(uMainSampler, uv + d).r;
    c.b = texture2D(uMainSampler, uv - d).b;
  }
  if (uToon > 0.5) {
    // aplats : la luminosité perçue est ramenée à quelques paliers (les dégradés de lumière deviennent des bandes)
    float l = luma(c);
    float g = sqrt(l) * 8.0;
    float q = (floor(g) + smoothstep(0.3, 0.7, fract(g))) / 8.0;
    c *= mix(1.0, q * q / max(l, 0.004), 0.9);
    // encre : trait sombre là où la luminosité change brusquement
    float e = abs(luma(texture2D(uMainSampler, uv + vec2(px.x, 0.0)).rgb) - luma(texture2D(uMainSampler, uv - vec2(px.x, 0.0)).rgb))
            + abs(luma(texture2D(uMainSampler, uv + vec2(0.0, px.y)).rgb) - luma(texture2D(uMainSampler, uv - vec2(0.0, px.y)).rgb));
    c *= 1.0 - 0.62 * smoothstep(0.2, 0.5, e);
  }
  // étalonnage du lieu, vignette, voile des Ténèbres : la même fonction que dans la vue des héros
  gl_FragColor = vec4(grade(c, outTexCoord, uSat, uContrast, uTint, uVig, uDark), src.a);
}`;

/** Lueurs : seuil → flou gaussien à demi-résolution → addition. */
export class GlowPipeline extends PostFX {
  strength = BLOOM.strength;
  threshold = BLOOM.threshold;

  constructor(game: Phaser.Game) {
    super({ game, name: "GlowFX", shaders: [{ name: "bright", fragShader: BRIGHT }, { name: "blur", fragShader: BLUR }] } as any);
  }

  onDraw(target: Target) {
    const [bright, blur] = this.shaders;
    const h1 = this.halfFrame1, h2 = this.halfFrame2;
    this.set1f("uThreshold", this.threshold, bright);
    this.bindAndDraw(target, h1, true, true, bright);
    for (let i = 0; i < 2; i++) {
      const k = 1 + i * 1.3;
      this.set2f("uOffset", k / h1.width, 0, blur);
      this.bindAndDraw(h1, h2, true, true, blur);
      this.set2f("uOffset", 0, k / h1.height, blur);
      this.bindAndDraw(h2, h1, true, true, blur);
    }
    this.blendFramesAdditive(target, h1, this.fullFrame1, this.strength);
    this.copyToGame(this.fullFrame1);
  }
}

/** Rendu final : cel shading, étalonnage, vignette, chaleur, aberration. */
export class ToonPipeline extends PostFX {
  toon = true;
  tint: [number, number, number] = [1, 1, 1];
  sat = 1; contrast = 1; vignette = VIGNETTE; heat = 0; hit = 0;
  /** Ténèbres du Maître (0..1) et anti-crénelage. */
  dark = 0; aa = false;

  constructor(game: Phaser.Game) {
    super({ game, name: "ToonFX", fragShader: TOON });
  }

  onPreRender() {
    this.set2f("uRes", this.renderer.width, this.renderer.height);
    this.set1f("uTime", (this.game.loop.time / 1000) % 1000);
    this.set1f("uToon", this.toon ? 1 : 0);
    this.set1f("uSat", this.sat);
    this.set1f("uContrast", this.contrast);
    this.set1f("uVig", this.vignette);
    this.set1f("uHit", this.hit);
    this.set1f("uHeat", this.heat);
    this.set1f("uDark", this.dark);
    this.set1f("uAA", this.aa ? 1 : 0);
    this.set3f("uTint", this.tint[0], this.tint[1], this.tint[2]);
  }
}

/** Installe les deux étapes sur une caméra (WebGL seulement). Renvoie null en rendu Canvas. */
export function installPostFx(scene: Phaser.Scene, cam: Phaser.Cameras.Scene2D.Camera): { glow: GlowPipeline; toon: ToonPipeline } | null {
  const r = scene.renderer;
  if (!(r instanceof Phaser.Renderer.WebGL.WebGLRenderer)) return null;
  if (!r.pipelines.postPipelineClasses.has("GlowFX")) r.pipelines.addPostPipeline("GlowFX", GlowPipeline);
  if (!r.pipelines.postPipelineClasses.has("ToonFX")) r.pipelines.addPostPipeline("ToonFX", ToonPipeline);
  cam.setPostPipeline(["GlowFX", "ToonFX"]);
  const glow = cam.getPostPipeline("GlowFX") as GlowPipeline, toon = cam.getPostPipeline("ToonFX") as ToonPipeline;
  return glow && toon && !Array.isArray(glow) && !Array.isArray(toon) ? { glow, toon } : null;
}
