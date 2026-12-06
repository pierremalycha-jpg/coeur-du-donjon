// ─────────────────────────────────────────────────────────────
//  Polices du jeu (embarquées dans client/public/fonts, licence
//  SIL OFL 1.1 : voir les fichiers OFL-*.txt à côté) :
//  - Pixelify Sans : texte courant, interface, chiffres en jeu ;
//  - Jacquarda Bastarda 9 : titres, gothique « pixel » médiéval.
// ─────────────────────────────────────────────────────────────

/** Police pixel des textes dessinés dans le canevas Phaser (noms, dégâts…). */
export const PIXEL_FONT = '"Pixelify Sans", "Segoe UI", system-ui, sans-serif';
export const TITLE_FONT = '"Jacquarda Bastarda 9", "Pixelify Sans", serif';

/**
 * Charge les polices avant que Phaser ne dessine son premier texte
 * (sinon le canevas garde la police de secours). Ne bloque jamais plus
 * d'une seconde et demie.
 */
export function loadFonts(): Promise<void> {
  if (!("fonts" in document)) return Promise.resolve();
  const all = Promise.all([
    document.fonts.load('400 16px "Pixelify Sans"'),
    document.fonts.load('700 16px "Pixelify Sans"'),
    document.fonts.load('16px "Jacquarda Bastarda 9"'),
  ]).then(() => undefined, () => undefined);
  return Promise.race([all, new Promise<void>((r) => setTimeout(r, 1500))]);
}
