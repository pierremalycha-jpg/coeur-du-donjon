// ─────────────────────────────────────────────────────────────
//  Sons du jeu : vrais enregistrements (Freesound, CC0, voir
//  client/public/audio/sfx/CREDITS.md) joués avec Web Audio, avec repli
//  sur les sons synthétisés tant qu'un fichier n'est pas chargé (ou pour
//  les jingles). Pas selon le lieu, ambiance de fond par lieu.
//  Volume réglable, M = muet.
// ─────────────────────────────────────────────────────────────

import { onSettings, settings } from "./settings";

type Wave = OscillatorType;

let ctx: AudioContext | null = null;
let master: GainNode;
let sfxBus: GainNode;
let musicBus: GainNode;
let noiseBuf: AudioBuffer;
/** Les bruitages enregistrés sont plus présents que les anciens sons synthétisés : on les garde sous la musique. */
const SFX_TRIM = 0.5;
let muted = localStorage.getItem("cdd-muted") === "1";
const listeners: ((m: boolean) => void)[] = [];

/** Doit être appelé lors d'un geste de l'utilisateur (clic, touche) : les navigateurs l'exigent. */
export function unlockAudio() {
  if (ctx) { if (ctx.state === "suspended") void ctx.resume(); return; }
  const AC = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.ratio.value = 4;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = muted ? 0 : settings.volume;
  master.connect(comp);
  sfxBus = ctx.createGain(); sfxBus.gain.value = settings.sfx * SFX_TRIM; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = settings.music; musicBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  loadSamples();
}
window.addEventListener("pointerdown", unlockAudio);
window.addEventListener("keydown", unlockAudio);

// Réglages de volume appliqués en direct
onSettings(() => {
  if (!ctx) return;
  master.gain.setTargetAtTime(muted ? 0 : settings.volume, ctx.currentTime, 0.05);
  sfxBus.gain.setTargetAtTime(settings.sfx * SFX_TRIM, ctx.currentTime, 0.05);
  musicBus.gain.setTargetAtTime(settings.music, ctx.currentTime, 0.05);
});

export const isMuted = () => muted;
export function onMuteChange(f: (m: boolean) => void) { listeners.push(f); }
export function toggleMute() {
  muted = !muted;
  localStorage.setItem("cdd-muted", muted ? "1" : "0");
  if (ctx) master.gain.setTargetAtTime(muted ? 0 : settings.volume, ctx.currentTime, 0.05);
  listeners.forEach((f) => f(muted));
}

// ── Briques de base ──────────────────────────────────────────
interface ToneOpts { f: number; to?: number; dur: number; type?: Wave; vol?: number; at?: number; attack?: number; bus?: GainNode; pan?: number }
function tone(o: ToneOpts) {
  if (!ctx) return;
  const t0 = ctx.currentTime + (o.at ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.to), t0 + o.dur);
  const v = o.vol ?? 0.3, a = o.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g); route(g, o.bus, o.pan);
  osc.start(t0); osc.stop(t0 + o.dur + 0.05);
}

interface NoiseOpts { dur: number; f: number; to?: number; q?: number; filter?: BiquadFilterType; vol?: number; at?: number; attack?: number; bus?: GainNode; pan?: number }
function noise(o: NoiseOpts) {
  if (!ctx) return;
  const t0 = ctx.currentTime + (o.at ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.7 + Math.random() * 0.6;
  const flt = ctx.createBiquadFilter();
  flt.type = o.filter ?? "bandpass";
  flt.frequency.setValueAtTime(o.f, t0);
  if (o.to) flt.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + o.dur);
  flt.Q.value = o.q ?? 1;
  const g = ctx.createGain();
  const v = o.vol ?? 0.3, a = o.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(v, t0 + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  src.connect(flt); flt.connect(g); route(g, o.bus, o.pan);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + o.dur + 0.05);
}

function route(node: AudioNode, bus?: GainNode, pan?: number) {
  const out = bus ?? sfxBus;
  if (pan) {
    const p = ctx!.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p); p.connect(out);
  } else node.connect(out);
}

const vary = (f: number, amt = 0.08) => f * (1 + (Math.random() * 2 - 1) * amt);
/** Cri bref : la voix monte (f0 → f1) puis retombe (→ f2), avec un léger chevrotement (vib Hz). */
function yelp(f0: number, f1: number, f2: number, dur: number, type: Wave, vol: number, pan?: number, vib = 22) {
  if (!ctx) return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
  const flt = ctx.createBiquadFilter();
  flt.type = "lowpass"; flt.frequency.value = Math.min(6000, f1 * 3.2); flt.Q.value = 2;
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t0);
  osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.25);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t0 + dur);
  lfo.frequency.value = vib; lg.gain.value = f1 * 0.035;
  lfo.connect(lg); lg.connect(osc.frequency);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  g.gain.setValueAtTime(vol, t0 + dur * 0.6);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(flt); flt.connect(g); route(g, undefined, pan);
  osc.start(t0); lfo.start(t0); osc.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
}

// ── Catalogue des sons ───────────────────────────────────────
type Sfx = (v: number, pan: number) => void;
const SOUNDS: Record<string, Sfx> = {
  swing: (v, pan) => noise({ dur: 0.13, f: 900, to: 3200, q: 1.2, vol: 0.18 * v, attack: 0.03, pan }),
  heavySwing: (v, pan) => { noise({ dur: 0.22, f: 500, to: 2600, q: 1.1, vol: 0.28 * v, attack: 0.04, pan }); tone({ f: 160, to: 70, dur: 0.2, vol: 0.12 * v, pan }); },
  arrow: (v, pan) => { tone({ f: vary(820), to: 380, dur: 0.09, type: "triangle", vol: 0.16 * v, pan }); noise({ dur: 0.08, f: 3000, q: 2, vol: 0.06 * v, pan }); },
  fire: (v, pan) => { noise({ dur: 0.25, f: 400, to: 1400, q: 0.8, vol: 0.2 * v, attack: 0.03, pan }); tone({ f: 120, to: 220, dur: 0.18, type: "sawtooth", vol: 0.05 * v, pan }); },
  // corps de l'impact (vue FPS, notre coup) : basse sourde + souffle grave filtré, joué sous l'échantillon
  impactBody: (v, pan) => {
    tone({ f: vary(120, 0.06), to: 42, dur: 0.16, vol: 0.55 * v, attack: 0.002, pan });
    noise({ dur: 0.09, f: 900, to: 180, q: 0.5, filter: "lowpass", vol: 0.5 * v, attack: 0.001, pan });
  },
  hit: (v, pan) => { noise({ dur: 0.07, f: vary(1600, 0.2), q: 0.9, vol: 0.32 * v, pan }); tone({ f: vary(220), to: 90, dur: 0.09, type: "square", vol: 0.1 * v, pan }); },
  crit: (v, pan) => {
    noise({ dur: 0.16, f: 900, to: 300, q: 0.7, vol: 0.45 * v, pan });
    tone({ f: 140, to: 45, dur: 0.22, type: "sine", vol: 0.45 * v, pan });
    tone({ f: 1900, to: 1400, dur: 0.08, type: "square", vol: 0.06 * v, pan });
  },
  heartHit: (v, pan) => { tone({ f: vary(90), to: 50, dur: 0.18, vol: 0.4 * v, pan }); noise({ dur: 0.1, f: 500, q: 1, vol: 0.15 * v, pan }); },
  hurt: (v, pan) => { tone({ f: 260, to: 90, dur: 0.18, type: "sawtooth", vol: 0.16 * v, pan }); noise({ dur: 0.12, f: 700, q: 0.6, vol: 0.25 * v, pan }); },
  hurtMe: (v) => { tone({ f: 200, to: 60, dur: 0.25, type: "sawtooth", vol: 0.25 * v }); tone({ f: 80, to: 40, dur: 0.3, vol: 0.4 * v }); noise({ dur: 0.15, f: 600, q: 0.5, vol: 0.3 * v }); },
  dieBone: (v, pan) => { for (let i = 0; i < 5; i++) noise({ dur: 0.05, f: vary(2400, 0.3), q: 6, vol: 0.2 * v, at: i * 0.045 + Math.random() * 0.02, pan }); tone({ f: 300, to: 120, dur: 0.2, type: "triangle", vol: 0.08 * v, pan }); },
  dieBig: (v, pan) => { tone({ f: 110, to: 35, dur: 0.6, type: "sawtooth", vol: 0.2 * v, pan }); noise({ dur: 0.5, f: 300, to: 80, q: 0.6, vol: 0.35 * v, pan }); },
  down: (v) => { [440, 370, 311, 220].forEach((f, i) => tone({ f, dur: 0.35, type: "triangle", vol: 0.16 * v, at: i * 0.14 })); },
  lvl: (v) => { [523, 659, 784, 1047].forEach((f, i) => tone({ f, dur: 0.3, type: "triangle", vol: 0.15 * v, at: i * 0.07 })); },
  perk: (v) => { [784, 988, 1319].forEach((f, i) => tone({ f, dur: 0.5, type: "sine", vol: 0.1 * v, at: i * 0.05 })); noise({ dur: 0.4, f: 6000, q: 3, vol: 0.05 * v, attack: 0.1 }); },
  coin: (v, pan) => { tone({ f: 988, dur: 0.08, type: "square", vol: 0.07 * v, pan }); tone({ f: 1319, dur: 0.3, type: "square", vol: 0.07 * v, at: 0.07, pan }); },
  potion: (v, pan) => { for (let i = 0; i < 4; i++) tone({ f: vary(500 + i * 120, 0.1), to: 900 + i * 150, dur: 0.08, vol: 0.12 * v, at: i * 0.06, pan }); },
  pulse: (v, pan) => { tone({ f: 70, to: 30, dur: 0.6, vol: 0.55 * v, pan }); noise({ dur: 0.45, f: 200, to: 60, q: 0.7, vol: 0.3 * v, pan }); },
  heartbeat: (v) => { tone({ f: 58, to: 40, dur: 0.16, vol: 0.5 * v }); tone({ f: 52, to: 36, dur: 0.2, vol: 0.38 * v, at: 0.2 }); },
  slam: (v, pan) => { tone({ f: 95, to: 40, dur: 0.3, vol: 0.45 * v, pan }); noise({ dur: 0.25, f: 250, q: 0.6, vol: 0.3 * v, pan }); },
  spikes: (v, pan) => { noise({ dur: 0.18, f: 5200, q: 4, vol: 0.2 * v, pan }); tone({ f: 1800, to: 2400, dur: 0.12, type: "square", vol: 0.04 * v, pan }); },
  spawn: (v, pan) => { tone({ f: 90, to: 180, dur: 0.5, type: "sawtooth", vol: 0.07 * v, attack: 0.2, pan }); noise({ dur: 0.5, f: 300, to: 1200, q: 3, vol: 0.12 * v, attack: 0.25, pan }); },
  trapSet: (v, pan) => { tone({ f: 600, dur: 0.05, type: "square", vol: 0.08 * v, pan }); tone({ f: 400, dur: 0.06, type: "square", vol: 0.08 * v, at: 0.05, pan }); },
  whirl: (v, pan) => { noise({ dur: 0.45, f: 400, to: 2200, q: 2, vol: 0.35 * v, attack: 0.08, pan }); tone({ f: 120, to: 60, dur: 0.4, vol: 0.2 * v, pan }); },
  volley: (v, pan) => { for (let i = 0; i < 5; i++) tone({ f: vary(900, 0.15), to: 400, dur: 0.08, type: "triangle", vol: 0.12 * v, at: i * 0.025, pan }); },
  nova: (v, pan) => { noise({ dur: 0.6, f: 7000, to: 2500, q: 4, vol: 0.2 * v, attack: 0.02, pan }); [1568, 2093, 2637].forEach((f, i) => tone({ f, dur: 0.6, vol: 0.06 * v, at: i * 0.04, pan })); },
  holy: (v, pan) => { [523, 659, 784, 1047].forEach((f) => tone({ f, dur: 1.0, type: "sine", vol: 0.08 * v, attack: 0.15, pan })); noise({ dur: 0.8, f: 5000, q: 2, vol: 0.04 * v, attack: 0.2, pan }); },
  heal: (v, pan) => tone({ f: 880, to: 1320, dur: 0.25, type: "sine", vol: 0.08 * v, pan }),
  boom: (v, pan) => { noise({ dur: 0.4, f: 1200, to: 120, q: 0.5, filter: "lowpass", vol: 0.5 * v, pan }); tone({ f: 110, to: 40, dur: 0.3, vol: 0.3 * v, pan }); },
  respawn: (v, pan) => { [392, 523, 659].forEach((f, i) => tone({ f, dur: 0.4, type: "triangle", vol: 0.1 * v, at: i * 0.08, pan })); },
  revive: (v, pan) => { [523, 659, 784, 1047, 1319].forEach((f, i) => tone({ f, dur: 0.6, type: "sine", vol: 0.12 * v, at: i * 0.07, pan })); },
  dark: (v) => { tone({ f: 220, to: 55, dur: 1.6, type: "sawtooth", vol: 0.12 * v, attack: 0.1 }); noise({ dur: 1.4, f: 800, to: 100, q: 2, vol: 0.2 * v, attack: 0.1 }); },
  curse: (v, pan) => { tone({ f: 311, to: 290, dur: 0.9, type: "sawtooth", vol: 0.08 * v, attack: 0.05, pan }); tone({ f: 330, to: 300, dur: 0.9, type: "sawtooth", vol: 0.08 * v, attack: 0.05, pan }); tone({ f: 78, dur: 0.9, vol: 0.2 * v, pan }); },
  cleanse: (v, pan) => { noise({ dur: 0.5, f: 6000, q: 3, vol: 0.08 * v, pan }); tone({ f: 1047, to: 1568, dur: 0.4, vol: 0.1 * v, pan }); },
  rumble: (v, pan) => { noise({ dur: 1.2, f: 120, to: 220, q: 0.8, filter: "lowpass", vol: 0.35 * v, attack: 0.4, pan }); for (let i = 0; i < 4; i++) noise({ dur: 0.06, f: vary(1500, 0.4), q: 5, vol: 0.1 * v, at: 0.2 + i * 0.2, pan }); },
  rocks: (v, pan) => {
    noise({ dur: 0.7, f: 900, to: 90, q: 0.4, filter: "lowpass", vol: 0.6 * v, pan });
    tone({ f: 80, to: 30, dur: 0.5, vol: 0.5 * v, pan });
    for (let i = 0; i < 6; i++) noise({ dur: 0.07, f: vary(1100, 0.4), q: 3, vol: 0.2 * v, at: 0.05 + i * 0.06, pan });
  },
  cast: (v, pan) => { tone({ f: 180, to: 360, dur: 1.0, type: "sawtooth", vol: 0.05 * v, attack: 0.3, pan }); noise({ dur: 1.0, f: 600, to: 2400, q: 6, vol: 0.08 * v, attack: 0.5, pan }); },
  raise: (v, pan) => { tone({ f: 110, to: 220, dur: 0.6, type: "square", vol: 0.06 * v, attack: 0.1, pan }); for (let i = 0; i < 4; i++) noise({ dur: 0.05, f: vary(2000, 0.3), q: 6, vol: 0.14 * v, at: 0.15 + i * 0.07, pan }); },
  wail: (v, pan) => { tone({ f: 700, to: 180, dur: 0.9, type: "triangle", vol: 0.12 * v, pan }); tone({ f: 740, to: 190, dur: 0.9, type: "sine", vol: 0.08 * v, pan }); noise({ dur: 0.5, f: 900, q: 1, vol: 0.12 * v, pan }); },
  flame: (v, pan) => { noise({ dur: 1.5, f: 500, to: 900, q: 0.6, filter: "lowpass", vol: 0.3 * v, attack: 0.08, pan }); noise({ dur: 1.4, f: 2500, q: 1.5, vol: 0.06 * v, attack: 0.1, pan }); },
  creak: (v, pan) => { tone({ f: 140, to: 95, dur: 0.25, type: "sawtooth", vol: 0.1 * v, pan }); noise({ dur: 0.2, f: 900, q: 8, vol: 0.08 * v, pan }); },
  fall: (v, pan) => { tone({ f: 900, to: 120, dur: 0.7, type: "triangle", vol: 0.14 * v, pan }); tone({ f: 70, to: 40, dur: 0.3, vol: 0.35 * v, at: 0.65, pan }); },
  // ── Gardien du cœur ──
  roar: (v, pan) => {
    tone({ f: 85, to: 55, dur: 1.4, type: "sawtooth", vol: 0.22 * v, attack: 0.15, pan });
    tone({ f: 128, to: 70, dur: 1.3, type: "sawtooth", vol: 0.12 * v, attack: 0.2, pan });
    noise({ dur: 1.3, f: 400, to: 150, q: 0.7, vol: 0.4 * v, attack: 0.2, pan });
  },
  bossWind: (v, pan) => { tone({ f: 70, to: 140, dur: 0.6, type: "sawtooth", vol: 0.1 * v, attack: 0.3, pan }); noise({ dur: 0.6, f: 200, to: 700, q: 2, vol: 0.15 * v, attack: 0.3, pan }); },
  // monstre ordinaire qui arme son coup (utile en vue à la première personne, où on ne voit pas derrière soi)
  windup: (v, pan) => { tone({ f: 220, to: 360, dur: 0.16, type: "square", vol: 0.05 * v, attack: 0.04, pan }); noise({ dur: 0.18, f: 600, to: 1600, q: 3, vol: 0.06 * v, attack: 0.05, pan }); },
  bossSlam: (v, pan) => { tone({ f: 70, to: 28, dur: 0.55, vol: 0.65 * v, pan }); noise({ dur: 0.45, f: 700, to: 90, q: 0.5, filter: "lowpass", vol: 0.55 * v, pan }); },
  charge: (v, pan) => { noise({ dur: 0.55, f: 300, to: 1800, q: 1.2, vol: 0.35 * v, attack: 0.05, pan }); tone({ f: 60, to: 110, dur: 0.5, type: "sawtooth", vol: 0.15 * v, pan }); },
  wallHit: (v, pan) => { tone({ f: 60, to: 25, dur: 0.5, vol: 0.6 * v, pan }); for (let i = 0; i < 5; i++) noise({ dur: 0.06, f: vary(1300, 0.4), q: 3, vol: 0.2 * v, at: 0.04 + i * 0.05, pan }); },
  shield: (v, pan) => { tone({ f: vary(1250, 0.05), to: 1100, dur: 0.35, type: "triangle", vol: 0.1 * v, pan }); tone({ f: 1870, dur: 0.25, type: "sine", vol: 0.05 * v, pan }); },
  bossDie: (v) => {
    tone({ f: 120, to: 30, dur: 2.0, type: "sawtooth", vol: 0.25 * v, attack: 0.05 });
    noise({ dur: 1.8, f: 800, to: 60, q: 0.4, filter: "lowpass", vol: 0.6 * v });
    [523, 659, 784].forEach((f, i) => tone({ f, dur: 0.8, type: "triangle", vol: 0.08 * v, at: 1.0 + i * 0.12 }));
  },
  // ── Liche & Reine araignée ──
  blink: (v, pan) => { tone({ f: 1200, to: 300, dur: 0.3, type: "sine", vol: 0.14 * v, pan }); noise({ dur: 0.35, f: 4000, to: 800, q: 3, vol: 0.12 * v, pan }); },
  soulVolley: (v, pan) => { for (let i = 0; i < 4; i++) tone({ f: vary(620 + i * 90, 0.05), to: 260, dur: 0.35, type: "triangle", vol: 0.08 * v, at: i * 0.04, pan }); noise({ dur: 0.4, f: 1800, q: 4, vol: 0.08 * v, pan }); },
  lichCall: (v, pan) => { [220, 233, 311].forEach((f, i) => tone({ f, to: f * 0.5, dur: 1.6, type: "sawtooth", vol: 0.08 * v, attack: 0.3, at: i * 0.05, pan })); noise({ dur: 1.5, f: 1200, to: 300, q: 5, vol: 0.12 * v, attack: 0.3, pan }); },
  hiss: (v, pan) => { noise({ dur: 0.6, f: 5000, to: 3000, q: 1.5, vol: 0.3 * v, attack: 0.04, pan }); noise({ dur: 0.4, f: 2200, q: 2, vol: 0.1 * v, at: 0.1, pan }); },
  leap: (v, pan) => { noise({ dur: 0.4, f: 400, to: 2400, q: 1, vol: 0.25 * v, attack: 0.05, pan }); for (let i = 0; i < 6; i++) noise({ dur: 0.03, f: vary(3000, 0.3), q: 8, vol: 0.1 * v, at: i * 0.03, pan }); },
  land: (v, pan) => { tone({ f: 80, to: 30, dur: 0.4, vol: 0.5 * v, pan }); noise({ dur: 0.3, f: 600, to: 120, q: 0.6, filter: "lowpass", vol: 0.4 * v, pan }); },
  spit: (v, pan) => { noise({ dur: 0.2, f: 900, to: 300, q: 2, vol: 0.25 * v, pan }); tone({ f: 300, to: 120, dur: 0.15, type: "triangle", vol: 0.08 * v, pan }); },
  splat: (v, pan) => { noise({ dur: 0.25, f: 500, to: 200, q: 1, filter: "lowpass", vol: 0.3 * v, pan }); },
  skitter: (v, pan) => { for (let i = 0; i < 8; i++) noise({ dur: 0.025, f: vary(3500, 0.3), q: 10, vol: 0.1 * v, at: i * 0.035, pan }); },
  fountain: (v, pan) => { for (let i = 0; i < 3; i++) tone({ f: vary(900 + i * 300, 0.2), to: 1400 + i * 300, dur: 0.12, vol: 0.06 * v, at: i * 0.07, pan }); },
  pact: (v, pan) => { tone({ f: 98, dur: 1.6, type: "sawtooth", vol: 0.12 * v, attack: 0.2, pan }); [392, 466, 554].forEach((f, i) => tone({ f, dur: 1.2, type: "triangle", vol: 0.08 * v, at: 0.2 + i * 0.12, pan })); noise({ dur: 1.0, f: 300, to: 80, q: 1, vol: 0.2 * v, pan }); },
  // objets rares, grimoire, forge, prison, ordres du Maître
  dmlvl: (v) => { [196, 233, 294, 392].forEach((f, i) => tone({ f, dur: 0.5, type: "sawtooth", vol: 0.07 * v, at: i * 0.1 })); tone({ f: 49, dur: 1.0, vol: 0.3 * v, attack: 0.1 }); },
  talent: (v) => { [294, 370, 440, 587].forEach((f, i) => tone({ f, dur: 0.6, type: "triangle", vol: 0.1 * v, at: i * 0.06 })); noise({ dur: 0.6, f: 900, to: 200, q: 2, vol: 0.1 * v, attack: 0.05 }); },
  possess: (v, pan) => { tone({ f: 80, to: 160, dur: 0.7, type: "sawtooth", vol: 0.14 * v, attack: 0.2, pan }); tone({ f: 120, to: 240, dur: 0.7, type: "square", vol: 0.05 * v, attack: 0.2, pan }); noise({ dur: 0.8, f: 300, to: 2400, q: 3, vol: 0.14 * v, attack: 0.3, pan }); },
  elite: (v, pan) => { [784, 1175].forEach((f, i) => tone({ f, dur: 0.3, type: "triangle", vol: 0.07 * v, at: i * 0.06, pan })); },
  zap: (v, pan) => { for (let i = 0; i < 6; i++) noise({ dur: 0.04, f: vary(4200, 0.4), q: 3, vol: 0.18 * v, at: i * 0.03, pan }); tone({ f: 1800, to: 300, dur: 0.18, type: "sawtooth", vol: 0.07 * v, pan }); },
  freeze: (v, pan) => { noise({ dur: 0.3, f: 8000, to: 4000, q: 5, vol: 0.12 * v, pan }); tone({ f: 2093, dur: 0.25, type: "sine", vol: 0.05 * v, pan }); },
  block: (v, pan) => { tone({ f: 1500, to: 1300, dur: 0.4, type: "triangle", vol: 0.16 * v, pan }); tone({ f: 2250, dur: 0.3, type: "sine", vol: 0.06 * v, pan }); noise({ dur: 0.08, f: 3000, q: 2, vol: 0.12 * v, pan }); },
  phoenix: (v, pan) => { noise({ dur: 0.9, f: 400, to: 2400, q: 0.8, vol: 0.25 * v, attack: 0.1, pan }); [523, 784, 1047, 1568].forEach((f, i) => tone({ f, dur: 0.6, type: "triangle", vol: 0.1 * v, at: 0.1 + i * 0.08, pan })); },
  soul: (v, pan) => { tone({ f: 330, to: 110, dur: 0.8, type: "sawtooth", vol: 0.08 * v, attack: 0.05, pan }); tone({ f: 165, to: 55, dur: 0.9, vol: 0.2 * v, pan }); },
  meteor: (v, pan) => { noise({ dur: 0.6, f: 2400, to: 300, q: 0.6, vol: 0.2 * v, attack: 0.4, pan }); },
  ward: (v, pan) => { [659, 880, 1109, 1319].forEach((f, i) => tone({ f, dur: 0.9, type: "sine", vol: 0.08 * v, attack: 0.05, at: i * 0.05, pan })); },
  tome: (v, pan) => { noise({ dur: 0.35, f: 1200, to: 4000, q: 4, vol: 0.1 * v, pan }); tone({ f: 440, to: 880, dur: 0.3, type: "triangle", vol: 0.08 * v, pan }); },
  read: (v, pan) => { for (let i = 0; i < 3; i++) noise({ dur: 0.12, f: vary(2500, 0.2), q: 1.5, vol: 0.1 * v, at: i * 0.1, pan }); [392, 523, 659].forEach((f, i) => tone({ f, dur: 0.7, type: "sine", vol: 0.08 * v, at: 0.25 + i * 0.1, pan })); },
  anvil: (v, pan) => { for (let i = 0; i < 3; i++) { tone({ f: 1760, to: 1700, dur: 0.5, type: "triangle", vol: 0.12 * v, at: i * 0.22, pan }); tone({ f: 2640, dur: 0.3, type: "sine", vol: 0.05 * v, at: i * 0.22, pan }); noise({ dur: 0.05, f: 3000, q: 1, vol: 0.15 * v, at: i * 0.22, pan }); } },
  chains: (v, pan) => { for (let i = 0; i < 7; i++) noise({ dur: 0.06, f: vary(2600, 0.4), q: 7, vol: 0.12 * v, at: i * 0.06, pan }); tone({ f: 140, to: 90, dur: 0.4, type: "sawtooth", vol: 0.06 * v, at: 0.3, pan }); [392, 494, 587].forEach((f, i) => tone({ f, dur: 0.5, type: "triangle", vol: 0.09 * v, at: 0.5 + i * 0.09, pan })); },
  order: (v) => { tone({ f: 110, to: 82, dur: 0.5, type: "sawtooth", vol: 0.1 * v }); tone({ f: 165, to: 123, dur: 0.5, type: "square", vol: 0.04 * v }); },
  rare: (v, pan) => { [659, 831, 988, 1319].forEach((f, i) => tone({ f, dur: 0.5, type: "triangle", vol: 0.12 * v, at: i * 0.06, pan })); noise({ dur: 0.5, f: 7000, q: 3, vol: 0.05 * v, attack: 0.1, pan }); },
  // coup final du héros local : choc sourd puis tintement clair, distinct du coup ordinaire
  killMe: (v) => { tone({ f: 140, to: 60, dur: 0.14, vol: 0.32 * v }); tone({ f: vary(1568, 0.03), dur: 0.16, type: "triangle", vol: 0.1 * v, at: 0.03 }); tone({ f: vary(2093, 0.03), dur: 0.22, type: "sine", vol: 0.07 * v, at: 0.07 }); },
  // un tireur nous met en joue hors du champ : corde qui se tend, sifflement montant
  aimWarn: (v, pan) => { tone({ f: 330, to: 620, dur: 0.22, type: "triangle", vol: 0.09 * v, attack: 0.06, pan }); noise({ dur: 0.2, f: 2400, to: 4200, q: 6, vol: 0.05 * v, attack: 0.08, pan }); },
  tick: (v) => tone({ f: 1400, dur: 0.05, type: "square", vol: 0.05 * v }),
  go: (v) => { [262, 330, 392, 523].forEach((f, i) => tone({ f, dur: 0.5, type: "sawtooth", vol: 0.06 * v, at: i * 0.1 })); tone({ f: 65, dur: 1.2, vol: 0.3 * v }); },
  win: (v) => { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone({ f, dur: 0.4, type: "triangle", vol: 0.14 * v, at: i * 0.12 })); },
  lose: (v) => { [392, 349, 311, 262].forEach((f, i) => tone({ f, dur: 0.55, type: "sawtooth", vol: 0.08 * v, at: i * 0.22 })); },
  error: (v) => { tone({ f: 160, dur: 0.12, type: "square", vol: 0.08 * v }); tone({ f: 120, dur: 0.15, type: "square", vol: 0.08 * v, at: 0.1 }); },
  click: (v) => tone({ f: 700, dur: 0.04, type: "square", vol: 0.05 * v }),
  // ── Polish : esquive, main du Maître, menus ──
  dash: (v, pan) => noise({ dur: 0.22, f: 500, to: 2600, q: 0.8, vol: 0.16 * v, attack: 0.03, pan }),
  grab: (v) => { noise({ dur: 0.07, f: 1800, q: 2, vol: 0.12 * v }); tone({ f: 260, to: 380, dur: 0.09, type: "triangle", vol: 0.1 * v }); },
  drop: (v, pan) => { tone({ f: 150, to: 70, dur: 0.14, type: "sine", vol: 0.25 * v, pan }); noise({ dur: 0.12, f: 400, to: 120, q: 1, vol: 0.14 * v, pan }); },
  slap: (v, pan) => { noise({ dur: 0.09, f: 2600, to: 900, q: 0.7, vol: 0.34 * v, attack: 0.001, pan }); tone({ f: 420, to: 180, dur: 0.1, type: "square", vol: 0.07 * v, pan }); },
  release: (v, pan) => { tone({ f: 240, to: 90, dur: 0.5, type: "sawtooth", vol: 0.09 * v, attack: 0.05, pan }); noise({ dur: 0.5, f: 2000, to: 300, q: 1.2, vol: 0.1 * v, attack: 0.05, pan }); },
  hover: (v) => tone({ f: 980, dur: 0.03, type: "sine", vol: 0.025 * v }),
  // ── Menus : valider, revenir, ouvrir un panneau ──
  confirm: (v) => { noise({ dur: 0.25, f: 700, to: 2400, q: 0.9, vol: 0.1 * v, attack: 0.03 }); [392, 587, 784].forEach((f, i) => tone({ f, dur: 0.35, type: "triangle", vol: 0.08 * v, at: 0.04 + i * 0.05 })); tone({ f: 98, to: 70, dur: 0.4, vol: 0.2 * v }); },
  back: (v) => { tone({ f: 520, to: 300, dur: 0.12, type: "triangle", vol: 0.07 * v }); noise({ dur: 0.1, f: 1500, to: 500, q: 1, vol: 0.05 * v }); },
  open: (v) => { noise({ dur: 0.3, f: 300, to: 1400, q: 0.7, vol: 0.09 * v, attack: 0.08 }); tone({ f: 660, dur: 0.2, type: "sine", vol: 0.04 * v, at: 0.12 }); },
  // ── Intro « La brochette production » ──
  skewer: (v) => { noise({ dur: 0.18, f: 4200, to: 900, q: 2.5, vol: 0.16 * v, attack: 0.002 }); tone({ f: 1900, to: 1500, dur: 0.25, type: "triangle", vol: 0.05 * v }); },
  plop: (v, pan) => { tone({ f: vary(300, 0.15), to: 120, dur: 0.12, type: "sine", vol: 0.3 * v, pan }); noise({ dur: 0.05, f: 2200, q: 1.5, vol: 0.08 * v, pan }); },
  sizzle: (v) => { for (let i = 0; i < 26; i++) noise({ dur: 0.05 + Math.random() * 0.08, f: vary(6500, 0.35), q: 4, vol: (0.03 + Math.random() * 0.05) * v, at: i * 0.06 + Math.random() * 0.04 }); noise({ dur: 1.8, f: 5000, q: 0.6, vol: 0.05 * v, attack: 0.2 }); },
  fanfare: (v) => { [[262, 330, 392], [294, 370, 440], [392, 494, 587, 784]].forEach((ch, i) => ch.forEach((f) => tone({ f, dur: i === 2 ? 1.4 : 0.22, type: "sawtooth", vol: 0.045 * v, at: i * 0.16, attack: 0.01 }))); tone({ f: 98, dur: 1.4, vol: 0.3 * v, at: 0.32 }); noise({ dur: 1.2, f: 7000, q: 1, vol: 0.05 * v, at: 0.32, attack: 0.05 }); },
  // ── Coup de pied (10/12) : cris des monstres renversés, chutes dans le gouffre, la lave, l'eau ──
  cryBone: (v, pan) => { yelp(520, 760, 340, 0.22, "square", 0.07 * v, pan); for (let i = 0; i < 6; i++) noise({ dur: 0.04, f: vary(2600, 0.35), q: 7, vol: 0.13 * v, at: 0.02 + i * 0.035, pan }); },
  cryYelp: (v, pan) => { yelp(vary(430, 0.1), 720, 300, 0.3, "sawtooth", 0.09 * v, pan); noise({ dur: 0.18, f: 1400, q: 2.5, vol: 0.07 * v, attack: 0.02, pan }); },
  crySqueal: (v, pan) => { yelp(vary(900, 0.1), 1500, 650, 0.26, "triangle", 0.13 * v, pan); yelp(vary(1350, 0.1), 2100, 900, 0.2, "square", 0.03 * v, pan); },
  cryGrunt: (v, pan) => { yelp(vary(150, 0.08), 190, 85, 0.4, "sawtooth", 0.16 * v, pan); noise({ dur: 0.35, f: 380, to: 160, q: 1.2, filter: "lowpass", vol: 0.25 * v, attack: 0.03, pan }); },
  cryScreech: (v, pan) => { noise({ dur: 0.3, f: 4800, to: 3400, q: 3, vol: 0.2 * v, attack: 0.01, pan }); yelp(1900, 2600, 1500, 0.22, "sawtooth", 0.04 * v, pan); },
  fallScream: (v, pan) => { yelp(vary(620, 0.08), 700, 110, 1.15, "sawtooth", 0.08 * v, pan, 9); tone({ f: 60, to: 35, dur: 0.35, vol: 0.18 * v, at: 1.25, pan }); noise({ dur: 0.3, f: 500, to: 120, q: 0.7, filter: "lowpass", vol: 0.14 * v, at: 1.25, pan }); },
  splash: (v, pan) => {
    noise({ dur: 0.5, f: 2600, to: 350, q: 0.6, filter: "lowpass", vol: 0.5 * v, attack: 0.005, pan });
    noise({ dur: 0.7, f: 5200, to: 2600, q: 0.8, vol: 0.12 * v, attack: 0.02, at: 0.05, pan });
    tone({ f: 110, to: 55, dur: 0.25, vol: 0.25 * v, pan });
    for (let i = 0; i < 7; i++) tone({ f: vary(420 + i * 40, 0.25), to: 900 + i * 60, dur: 0.07, vol: 0.09 * v, at: 0.45 + i * 0.11 + Math.random() * 0.06, pan });
  },
  lavaBurn: (v, pan) => {
    noise({ dur: 0.35, f: 900, to: 220, q: 0.7, filter: "lowpass", vol: 0.38 * v, pan });
    for (let i = 0; i < 18; i++) noise({ dur: 0.05 + Math.random() * 0.07, f: vary(6200, 0.35), q: 4, vol: (0.04 + Math.random() * 0.06) * v, at: 0.05 + i * 0.07 + Math.random() * 0.04, pan });
    noise({ dur: 1.5, f: 4800, q: 0.6, vol: 0.08 * v, attack: 0.15, pan });
    for (let i = 0; i < 4; i++) tone({ f: vary(90, 0.2), to: 50, dur: 0.18, vol: 0.14 * v, at: 0.3 + i * 0.28, pan });
  },
  kickImpact: (v, pan) => { tone({ f: 120, to: 48, dur: 0.18, vol: 0.4 * v, pan }); noise({ dur: 0.12, f: 1400, to: 400, q: 0.8, vol: 0.3 * v, pan }); },
  count: (v) => { tone({ f: 220, to: 110, dur: 0.3, type: "triangle", vol: 0.22 * v }); tone({ f: 880, dur: 0.06, type: "square", vol: 0.04 * v }); },
};

// ── Échantillons (Freesound, CC0) ────────────────────────────
// Chaque son du jeu peut avoir plusieurs prises (tirées au hasard), un volume
// et une variation de hauteur, pour que les sons répétés ne sonnent pas pareil.
interface Smp { f: string[]; v?: number; r?: number; rate?: number }
const SAMPLES: Record<string, Smp> = {
  swing: { f: ["swing", "swing2", "swing3"], v: 0.55, r: 0.1 },
  heavySwing: { f: ["heavySwing"], v: 0.8, r: 0.06 },
  // vue FPS (08/12 soir) : lame qui fend l'air façon film de kung-fu, poids et craquement de l'impact, souffle de l'esquive
  // (sons synthétisés pour le jeu, pas d'enregistrement tiers)
  // 09/12 : la lame reste en retrait, c'est l'impact sur l'ennemi qui doit dominer
  blade: { f: ["whoosh1", "whoosh2", "whoosh3"], v: 0.42, r: 0.09 },
  bladeHeavy: { f: ["whooshHeavy"], v: 0.5, r: 0.05 },
  thud: { f: ["thud"], v: 1.25, r: 0.07 },
  crunch: { f: ["crunch"], v: 1.1, r: 0.06 },
  dashAir: { f: ["dashAir"], v: 0.7, r: 0.08 },
  dash: { f: ["dash"], v: 0.5, r: 0.1 },
  arrow: { f: ["arrow"], v: 0.6, r: 0.08 },
  volley: { f: ["arrow"], v: 0.8, r: 0.12 },
  fire: { f: ["fire"], v: 0.6, r: 0.06 },
  hit: { f: ["punch1", "punch2", "thwack", "bodyhit", "melee", "hit4"], v: 1.3, r: 0.1 },
  crit: { f: ["meaty", "crit"], v: 1.5, r: 0.05 },
  block: { f: ["block"], v: 0.8, r: 0.06 },
  shield: { f: ["block"], v: 0.6, r: 0.04, rate: 1.15 },
  heartHit: { f: ["heartHit"], v: 0.9, r: 0.05 },
  hurt: { f: ["hurt", "hurt2"], v: 0.6, r: 0.08 },
  hurtMe: { f: ["hurtMe", "hurt", "hurt2"], v: 0.8, r: 0.05 },
  down: { f: ["down"], v: 0.8 },
  dieBone: { f: ["dieBone"], v: 0.7, r: 0.08 },
  dieBig: { f: ["dieBig"], v: 0.9, r: 0.06, rate: 0.85 },
  slam: { f: ["dieBig"], v: 0.8, r: 0.06, rate: 0.75 },
  land: { f: ["dieBig"], v: 0.9, r: 0.05, rate: 0.7 },
  wail: { f: ["wail"], v: 0.5, r: 0.06 },
  splat: { f: ["splat"], v: 0.6, r: 0.1 },
  spit: { f: ["spit"], v: 0.6, r: 0.1 },
  roar: { f: ["roar", "roar2"], v: 0.8, r: 0.06, rate: 0.85 },
  hiss: { f: ["hiss"], v: 0.7, r: 0.05 },
  lichCall: { f: ["lichCall"], v: 0.8, rate: 0.85 },
  soul: { f: ["lichCall"], v: 0.5, r: 0.05, rate: 1.1 },
  skitter: { f: ["skitter"], v: 0.9, r: 0.08 },
  windup: { f: ["windup"], v: 0.35, r: 0.1 },
  raise: { f: ["raise"], v: 0.8, r: 0.05 },
  boom: { f: ["boom"], v: 0.8, r: 0.06 },
  bossSlam: { f: ["bigBoom"], v: 1, r: 0.04 },
  wallHit: { f: ["wallHit"], v: 0.9, r: 0.05 },
  bossDie: { f: ["bossDie"], v: 1 },
  freeze: { f: ["freeze", "ice"], v: 0.7, r: 0.05 },
  whirl: { f: ["gust"], v: 0.6, r: 0.08, rate: 1.3 },
  charge: { f: ["gust"], v: 0.7, r: 0.05, rate: 1.1 },
  heal: { f: ["heal"], v: 0.45, r: 0.05 },
  holy: { f: ["holy"], v: 0.6 },
  ward: { f: ["holy"], v: 0.5, rate: 1.2 },
  nova: { f: ["nova"], v: 0.7, r: 0.05 },
  curse: { f: ["curse"], v: 0.6 },
  dark: { f: ["curse"], v: 0.8, rate: 0.8 },
  cast: { f: ["cast"], v: 0.6, r: 0.05 },
  zap: { f: ["zap"], v: 0.6, r: 0.08 },
  blink: { f: ["blink"], v: 0.6, r: 0.06 },
  revive: { f: ["revive"], v: 0.6 },
  respawn: { f: ["revive"], v: 0.4, rate: 1.1 },
  phoenix: { f: ["phoenix"], v: 0.8 },
  cleanse: { f: ["cleanse"], v: 0.6 },
  meteor: { f: ["meteor"], v: 0.7, r: 0.05 },
  flame: { f: ["flame"], v: 0.6, r: 0.05 },
  spawn: { f: ["portal"], v: 0.45, r: 0.08 },
  pact: { f: ["portal"], v: 0.8, rate: 0.8 },
  possess: { f: ["portal"], v: 0.7, rate: 0.9 },
  creak: { f: ["creak"], v: 0.7, r: 0.08 },
  lever: { f: ["lever2", "creak"], v: 0.9, r: 0.05 },
  trapSet: { f: ["trapSet"], v: 0.6, r: 0.06 },
  spikes: { f: ["spikes"], v: 0.6, r: 0.08 },
  chains: { f: ["chains", "chainPull"], v: 0.7, r: 0.06 },
  gate: { f: ["gate"], v: 0.8 },
  anvil: { f: ["anvil"], v: 0.7, r: 0.04 },
  rumble: { f: ["rumble"], v: 0.6, r: 0.06, rate: 0.8 },
  rocks: { f: ["rocks"], v: 0.9, r: 0.05 },
  coin: { f: ["coin", "coin2"], v: 0.5, r: 0.06 },
  chest: { f: ["chest"], v: 0.8, r: 0.05 },
  potion: { f: ["potion"], v: 0.7, r: 0.06 },
  fountain: { f: ["fountain"], v: 0.7 },
  pulse: { f: ["heartbeat"], v: 1, rate: 0.75 },
  heartbeat: { f: ["heartbeat"], v: 1, r: 0.02 },
  tome: { f: ["tome"], v: 0.6 },
  read: { f: ["page"], v: 0.6 },
  slap: { f: ["slap"], v: 0.9, r: 0.08 },
  cryYelp: { f: ["hurt", "hurt2"], v: 0.75, r: 0.1, rate: 1.35 },
  cryGrunt: { f: ["hurt", "hurt2"], v: 0.9, r: 0.06, rate: 0.72 },
  kickImpact: { f: ["meaty", "bodyhit"], v: 1.3, r: 0.06, rate: 0.85 },
  grab: { f: ["grab"], v: 0.6, r: 0.08 },
  drop: { f: ["drop"], v: 0.7, r: 0.08 },
  leap: { f: ["leap"], v: 0.6, r: 0.05 },
  tick: { f: ["tick"], v: 0.7 },
  go: { f: ["bell"], v: 0.7 },
  // interface
  click: { f: ["click"], v: 0.5, r: 0.05 },
  hover: { f: ["hover"], v: 0.2, r: 0.08 },
  back: { f: ["back"], v: 0.5 },
  open: { f: ["page"], v: 0.5, r: 0.05 },
  confirm: { f: ["tome"], v: 0.5 },
  // pas, par sol
  step_crypt: { f: ["stepStone1", "stepStone2", "stepStone3", "stepStone4"], v: 0.5, r: 0.07 },
  step_sewers: { f: ["stepWet1", "stepWet2", "stepWet3"], v: 0.5, r: 0.07 },
  step_cavern: { f: ["stepGravel1", "stepGravel2", "stepGravel3", "stepGravel4"], v: 0.5, r: 0.07 },
  step_furnace: { f: ["stepStone1", "stepStone3", "stepAsh1", "stepGravel2"], v: 0.5, r: 0.09 },
};
const buffers = new Map<string, AudioBuffer>();
let samplesLoading = false;
function loadSamples() {
  if (samplesLoading || !ctx) return;
  samplesLoading = true;
  const names = new Set<string>();
  Object.values(SAMPLES).forEach((s) => s.f.forEach((f) => names.add(f)));
  names.forEach((n) => {
    fetch(`/audio/sfx/${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
      .then((b) => ctx!.decodeAudioData(b)).then((buf) => { buffers.set(n, buf); }).catch(() => { /* repli : son synthétisé */ });
  });
}
// Sifflements de lame en cours : quand le coup touche, on les écrase pour laisser toute la place à l'impact.
const SWISH = new Set(["blade", "bladeHeavy", "swing", "heavySwing"]);
let swishes: { g: GainNode; at: number }[] = [];
let duckUntil = 0;
const DUCK = 0.18;
/** Le coup du héros local a touché : la lame qui fend l'air s'efface aussitôt derrière l'impact. */
export function duckSwish() {
  if (!ctx) return;
  const t = ctx.currentTime;
  duckUntil = t + 0.18;   // une lame lancée avec un léger retard part déjà étouffée
  swishes = swishes.filter((s) => t - s.at < 0.8);
  for (const s of swishes) { s.g.gain.cancelScheduledValues(t); s.g.gain.setTargetAtTime(s.g.gain.value * DUCK, t, 0.012); }
}
/** Joue l'échantillon d'un son s'il est chargé ; sinon renvoie false (repli synthé). */
function playSample(name: string, v: number, pan: number): boolean {
  const s = SAMPLES[name];
  if (!s || !ctx) return false;
  const ready = s.f.filter((f) => buffers.has(f));
  if (!ready.length) return false;
  const src = ctx.createBufferSource();
  src.buffer = buffers.get(ready[Math.floor(Math.random() * ready.length)])!;
  src.playbackRate.value = (s.rate ?? 1) * (1 + (Math.random() * 2 - 1) * (s.r ?? 0));
  const g = ctx.createGain(); g.gain.value = v * (s.v ?? 1);
  if (SWISH.has(name)) {
    if (ctx.currentTime < duckUntil) g.gain.value *= DUCK;
    swishes.push({ g, at: ctx.currentTime });
  }
  src.connect(g); route(g, undefined, pan);
  src.start();
  return true;
}

let listenerX = 0, listenerY = 0, listenerYaw: number | null = null;
/** Position de l'« oreille » (centre de la caméra) pour l'atténuation et la stéréo ;
 *  avec un regard (vue à la première personne), la stéréo suit la tête et les sons de dos sont un peu étouffés. */
export function setListener(x: number, y: number, yaw: number | null = null) { listenerX = x; listenerY = y; listenerYaw = yaw; }

const lastPlayed = new Map<string, number>();
/**
 * Joue un son. Avec une position, il est atténué selon la distance à la caméra
 * et placé en stéréo. Les sons très répétés sont limités pour éviter la bouillie.
 */
export function play(name: string, pos?: { x: number; y: number }, vol = 1) {
  if (!ctx || muted || ctx.state !== "running") return;
  const f = SOUNDS[name];
  if (!f && !SAMPLES[name]) return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? 0) < 35) return;
  lastPlayed.set(name, now);
  let v = vol, pan = 0;
  if (pos) {
    const dx = pos.x - listenerX, dy = pos.y - listenerY;
    const d = Math.hypot(dx, dy);
    v *= Math.max(0, 1 - Math.max(0, d - 220) / 900);
    if (v < 0.03) return;
    if (listenerYaw === null) pan = Math.max(-0.8, Math.min(0.8, dx / 600));
    else {
      const rel = Math.atan2(dy, dx) - listenerYaw;
      pan = Math.max(-0.8, Math.min(0.8, Math.sin(rel) * Math.min(1, d / 200)));
      if (Math.cos(rel) < -0.3) v *= 0.8;
    }
  }
  if (!playSample(name, v, pan)) f?.(v, pan);
}

/** Son du héros local, placé en stéréo à la main (pan -1 = gauche), sans atténuation ; delay en ms. */
export function playPan(name: string, vol = 1, pan = 0, delay = 0) {
  if (!ctx || muted || ctx.state !== "running") return;
  if (delay > 0) { setTimeout(() => playPan(name, vol, pan), delay); return; }
  if (!playSample(name, vol, pan)) SOUNDS[name]?.(vol, pan);
}

/** Un pas du héros local, selon le sol du lieu. */
export function footstep(biome: string, vol = 1) {
  if (!ctx || muted || ctx.state !== "running") return;
  playSample(`step_${biome}`, vol, 0);
}

// ── Ambiance de lieu ─────────────────────────────────────
// Pas une musique : un fond sonore discret (air de crypte, ruissellement des
// égouts, gouttes des cavernes, lave et braises de la fournaise), en boucle,
// sur le bus des effets, sous la musique de partie.
// 09/12 : ambiances baissées (l'eau des égouts couvrait tout)
const AMB: Record<string, { f: string; v: number }[]> = {
  crypt: [{ f: "ambCrypt", v: 0.3 }],
  sewers: [{ f: "ambSewer", v: 0.14 }],
  cavern: [{ f: "ambCave", v: 0.38 }],
  furnace: [{ f: "ambLava", v: 0.24 }, { f: "ambFire", v: 0.16 }],
};
let ambEls: { el: HTMLAudioElement; g: GainNode }[] = [];
let ambWant = "", ambCur = "";
function applyAmbience() {
  if (!ctx || ambWant === ambCur) return;
  const t = ctx.currentTime;
  const old = ambEls; ambEls = [];
  old.forEach((a) => { a.g.gain.setTargetAtTime(0.0001, t, 0.6); window.setTimeout(() => { a.el.pause(); a.g.disconnect(); }, 3000); });
  ambCur = ambWant;
  (AMB[ambWant] ?? []).forEach((d) => {
    const el = new Audio(`/audio/sfx/${d.f}.mp3`);
    el.loop = true; el.preload = "auto"; el.crossOrigin = "anonymous";
    const g = ctx!.createGain(); g.gain.value = 0.0001;
    ctx!.createMediaElementSource(el).connect(g); g.connect(sfxBus);
    void el.play().catch(() => { ambCur = ""; });
    g.gain.setTargetAtTime(d.v, t, 1.2);
    ambEls.push({ el, g });
  });
}
/** Lance le fond sonore du lieu (crypt, sewers, cavern, furnace). */
export function startAmbience(biome = "crypt") { ambWant = biome; applyAmbience(); }
export function stopAmbience() { ambWant = ""; applyAmbience(); }

// ── Musique : deux pistes (menu, partie) en fichiers, en boucle ──
// Elles passent par le bus « musique » : le réglage de volume et le muet
// s'appliquent. Passage de l'une à l'autre en fondu enchaîné.
const TRACKS: Record<string, string> = { menu: "/audio/menu.mp3", partie: "/audio/partie.mp3" };
const players = new Map<string, { el: HTMLAudioElement; g: GainNode }>();
let wantTrack = "", curTrack = "";

function player(name: string) {
  let p = players.get(name);
  if (!p && ctx) {
    const el = new Audio(TRACKS[name]);
    el.loop = true; el.preload = "auto"; el.crossOrigin = "anonymous";
    const g = ctx.createGain(); g.gain.value = 0.0001;
    ctx.createMediaElementSource(el).connect(g); g.connect(musicBus);
    p = { el, g }; players.set(name, p);
  }
  return p;
}
function applyTrack() {
  if (!ctx || wantTrack === curTrack) return;
  const t = ctx.currentTime;
  const old = players.get(curTrack);
  if (old) {
    old.g.gain.setTargetAtTime(0.0001, t, 0.5);
    window.setTimeout(() => { if (players.get(curTrack) !== old) old.el.pause(); }, 2500);
  }
  curTrack = wantTrack;
  const p = wantTrack ? player(wantTrack) : undefined;
  if (p) {
    if (wantTrack === "partie") p.el.currentTime = 0;   // la musique de partie repart du début
    void p.el.play().catch(() => { curTrack = ""; });
    p.g.gain.cancelScheduledValues(t);
    p.g.gain.setValueAtTime(Math.max(0.0001, p.g.gain.value), t);
    p.g.gain.setTargetAtTime(wantTrack === "partie" ? 0.75 : 0.9, t, 0.6);
  }
}
/** Choisit la piste qui joue ("" = silence). Sans effet tant que l'audio n'est pas débloqué. */
export function playTrack(name: "menu" | "partie" | "") { wantTrack = name; if (name !== "partie") ambWant = ""; applyTrack(); applyAmbience(); }
window.addEventListener("pointerdown", () => { applyTrack(); applyAmbience(); });
window.addEventListener("keydown", () => { applyTrack(); applyAmbience(); });

// Le jeu appelle encore ces fonctions : la musique de partie est choisie par l'écran
// (voir main.ts), elles ne servent plus qu'à garder la même interface.
export function setMusicLevel(_n: number) { /* piste unique */ }
export const musicLevel = () => (curTrack === "partie" ? 0 : -1);
export function startMusic(_level = 0) { /* voir playTrack */ }
export function stopMusic() { /* voir playTrack */ }
