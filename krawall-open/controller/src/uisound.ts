// Optionale Töne am Handy (standardmässig aus): kurze Klicks und Signale, passend zur Vibration.
// Der eigentliche Spielton läuft auf dem grossen Bildschirm.

const KEY = 'krawall.phoneSound';
let ctx: AudioContext | null = null;
let enabled = false;
try {
  enabled = localStorage.getItem(KEY) === '1';
} catch {
  enabled = false;
}

export function phoneSoundOn(): boolean {
  return enabled;
}

export function setPhoneSound(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // egal
  }
  if (on) {
    unlockPhoneSound();
    blip('pickup');
  }
}

/** Bei einer Berührung aufrufen (Browser verlangen eine Geste). */
export function unlockPhoneSound(): void {
  if (!enabled || typeof AudioContext === 'undefined') return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
}

const SOUNDS: Record<string, [number, number, OscillatorType, number?][]> = {
  tap: [[900, 0.03, 'triangle']],
  shot: [[700, 0.06, 'triangle', 250]],
  hit: [[180, 0.12, 'square', 80]],
  stun: [[300, 0.2, 'square', 90]],
  holeIn: [[523, 0.1, 'square'], [659, 0.1, 'square'], [784, 0.18, 'square']],
  lockOn: [[1500, 0.05, 'square'], [1500, 0.05, 'square']],
  pickup: [[660, 0.06, 'square'], [990, 0.08, 'square']],
  checkpoint: [[784, 0.08, 'triangle'], [1046, 0.1, 'triangle']],
  countdown: [[660, 0.08, 'square']],
  warn: [[1200, 0.1, 'square', 600], [1200, 0.1, 'square', 600]],
  boom: [[90, 0.3, 'sawtooth', 40]],
  emote: [[880, 0.06, 'sine', 1320]],
};

/** Kurzer Ton zum Ereignis (nichts, wenn aus). */
export function blip(kind: string): void {
  if (!enabled) return;
  unlockPhoneSound();
  const steps = SOUNDS[kind];
  if (!ctx || !steps) return;
  let t = ctx.currentTime;
  for (const [freq, dur, type, to] of steps) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    t += dur * 0.9;
  }
}
