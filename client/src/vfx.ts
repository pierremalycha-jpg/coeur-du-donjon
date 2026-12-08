// Effets animés « Nuit de Velours » (faits avec l'atelier d'effets de PixelLab) :
// art/fx/<clé>.png = une bande d'images de même taille, jouée une fois (ou en boucle pour les projectiles).
// Les effets vivants sont listés dans scene.fxLive : la vue FPS les dessine aussi (sprites lumineux).
import Phaser from "phaser";

interface FxDef { w: number; h: number; fps: number; loop?: boolean; oy?: number; z?: number }
export const FX: Record<string, FxDef> = {
  impact: { w: 64, h: 64, fps: 18, z: 0.35 },
  slash: { w: 96, h: 96, fps: 18, z: 0.35 },
  explosion: { w: 96, h: 96, fps: 16, z: 0.2 },
  smoke: { w: 64, h: 64, fps: 14, z: 0.1 },
  heal: { w: 80, h: 112, fps: 14, oy: 92 / 112 },
  shockwave: { w: 112, h: 64, fps: 16, oy: 40 / 64 },
  ice: { w: 144, h: 72, fps: 7, oy: 56 / 72 },
  soul: { w: 40, h: 40, fps: 12, loop: true },
  fireball: { w: 40, h: 40, fps: 14, loop: true },
};

export function preloadFx(scene: Phaser.Scene) {
  for (const [k, d] of Object.entries(FX)) scene.load.spritesheet(`fx_${k}`, `art/fx/${k}.png`, { frameWidth: d.w, frameHeight: d.h });
}

export function makeFxAnims(scene: Phaser.Scene) {
  for (const [k, d] of Object.entries(FX)) {
    if (!scene.textures.exists(`fx_${k}`) || scene.anims.exists(`fx_${k}`)) continue;
    scene.anims.create({ key: `fx_${k}`, frames: scene.anims.generateFrameNumbers(`fx_${k}`), frameRate: d.fps, repeat: d.loop ? -1 : 0 });
  }
}

export const hasFx = (scene: Phaser.Scene, k: string) => scene.anims.exists(`fx_${k}`);

/** Hauteur (en tuiles) au-dessus du sol où la vue FPS place l'effet. */
export const fxZ = (img: Phaser.GameObjects.Sprite) => (img as any).fxZ as number | undefined;

/**
 * Joue un effet en (x, y). size = hauteur affichée en pixels du monde (défaut : taille d'origine).
 * Renvoie le sprite, ou null si l'image n'est pas chargée.
 */
export function playFx(scene: Phaser.Scene, k: string, x: number, y: number, o: { size?: number; depth?: number; rot?: number; alpha?: number; add?: boolean; flip?: boolean; speed?: number; start?: number } = {}) {
  const d = FX[k];
  if (!d || !hasFx(scene, k)) return null;
  const sp = scene.add.sprite(x, y, `fx_${k}`).setDepth(o.depth ?? 27).setOrigin(0.5, d.oy ?? 0.5);
  if (o.size) sp.setScale(o.size / d.h);
  if (o.rot) sp.setRotation(o.rot);
  if (o.flip) sp.setFlipY(true);
  if (o.alpha !== undefined) sp.setAlpha(o.alpha);
  if (o.add) sp.setBlendMode(Phaser.BlendModes.ADD);
  (sp as any).fxZ = d.z ?? 0;
  const live: Set<Phaser.GameObjects.Sprite> = ((scene as any).fxLive ??= new Set());
  live.add(sp);
  sp.play({ key: `fx_${k}`, timeScale: o.speed ?? 1, startFrame: o.start ?? 0 });
  if (!d.loop) sp.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => { live.delete(sp); sp.destroy(); });
  else sp.once(Phaser.GameObjects.Events.DESTROY, () => live.delete(sp));
  return sp;
}
