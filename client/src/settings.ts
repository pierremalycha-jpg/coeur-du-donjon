// ─────────────────────────────────────────────────────────────
//  Réglages du joueur (volumes, secousses, éclairs, curseur),
//  gardés dans le navigateur.
// ─────────────────────────────────────────────────────────────
export interface Settings {
  volume: number;   // 0–1 : volume général
  music: number;    // 0–1
  sfx: number;      // 0–1
  shake: number;    // 0–1.5 : intensité des secousses de caméra (1 = normale)
  flash: boolean;   // éclairs plein écran
  hand: boolean;    // gantelet du Maître à la place du curseur
  glow: boolean;    // lueurs (les flammes, la lave, les cristaux et les sorts rayonnent)
  toon: boolean;    // rendu cel shading (aplats de lumière en paliers, contours encrés)
  fxAuto: boolean;  // alléger ces effets tout seul si le jeu n'est pas fluide
  heroView: "fps" | "top";   // héros : vue à la première personne ou vue de dessus
  mouseSens: number;         // 0.3–2.5 : sensibilité de la souris en vue à la première personne
  fov: number;               // 60–110 : champ de vision horizontal (degrés) en vue à la première personne
  invertY: boolean;          // regard vertical inversé (souris vers le haut = baisser la tête)
  heroTrail: boolean;        // héros en FPS : chemin lumineux au sol vers l'objectif (la boussole reste toujours)
  aa: boolean;               // anti-crénelage : image plus fine, arêtes et bords des sprites adoucis (les deux vues)
  fps3d: boolean;            // héros en FPS : décor en vraie 3D façon PS1 (WebGL) ; sinon raycaster logiciel
  dm3d: boolean;             // Maître : donjon vu du ciel en 3D (murs, objets, main) ; sinon l'ancienne vue de dessus 2D
  tips: boolean;             // conseils de première fois (tips.ts)
}
export const DEFAULTS: Settings = { volume: 0.8, music: 0.5, sfx: 0.9, shake: 1, flash: true, hand: true, glow: true, toon: true, fxAuto: true, heroView: "fps", mouseSens: 1, fov: 77, invertY: false, heroTrail: true, fps3d: true, dm3d: true, aa: true, tips: true };
const KEY = "cdd-settings";

function load(): Settings {
  const out = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
      if (typeof raw[k] === typeof DEFAULTS[k]) (out as any)[k] = raw[k];
    }
  } catch { /* réglages illisibles : valeurs par défaut */ }
  out.volume = clamp(out.volume, 0, 1); out.music = clamp(out.music, 0, 1); out.sfx = clamp(out.sfx, 0, 1);
  out.shake = clamp(out.shake, 0, 1.5);
  out.mouseSens = clamp(out.mouseSens, 0.3, 2.5);
  out.fov = Math.round(clamp(out.fov, 60, 110));
  if (out.heroView !== "top") out.heroView = "fps";
  return out;
}
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : a));

export const settings: Settings = load();
const listeners: (() => void)[] = [];
export function onSettings(f: () => void) { listeners.push(f); }
export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]) {
  settings[k] = v;
  localStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((f) => f());
}
export function resetSettings() {
  Object.assign(settings, DEFAULTS);
  localStorage.setItem(KEY, JSON.stringify(settings));
  listeners.forEach((f) => f());
}
