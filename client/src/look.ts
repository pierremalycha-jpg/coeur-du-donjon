// ─────────────────────────────────────────────────────────────
//  Identité visuelle commune aux deux vues (09/12) : la vue des héros (décor 3D, WebGL 2)
//  et la vue du Maître (Phaser) partagent les mêmes lueurs (seuil, force), le même
//  étalonnage, la même vignette et le même voile des Ténèbres.
//  Les morceaux de GLSL ci-dessous sont écrits pour passer en GLSL ES 1.0 comme en 3.0.
// ─────────────────────────────────────────────────────────────

/** Lueurs (bloom) : ce qui dépasse le seuil rayonne ; même réglage dans les deux vues. */
export const BLOOM = { threshold: 0.68, strength: 0.62 };
/** Vignette commune. */
export const VIGNETTE = 0.35;
/** Ténèbres du Maître : part de la lumière des torches qui reste, et assombrissement de la vue du Maître. */
export const DARK = { torchLeft: 0.06, dmDim: 0.28, fade: 1.4 };

/**
 * Étalonnage final : saturation, contraste et teinte du lieu, vignette ; sous les Ténèbres (dark 0..1)
 * l'image se désature et tire vers le bleu nuit.
 */
export const GRADE_GLSL = `
vec3 grade(vec3 c, vec2 uv, float sat, float contrast, vec3 tint, float vig, float dark) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, sat * (1.0 - 0.35 * dark));
  c = (c - 0.5) * contrast + 0.5;
  c *= tint * mix(vec3(1.0), vec3(0.8, 0.86, 1.08), dark);
  float v = smoothstep(1.05, 0.35, length((uv - 0.5) * vec2(1.0, 0.9)) * 1.45);
  c *= mix(1.0, v, min(1.0, vig + 0.3 * dark));
  return clamp(c, 0.0, 1.0);
}`;
