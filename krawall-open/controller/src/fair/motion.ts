// Bewegungssteuerung: aus den Rohwerten des Handys werden Lenken, Kippen, Zielen, Schwung, Stoss, Schütteln, Ziehen.
// Jede Bewegung hat in den Spielen auch eine Bedienung zum Tippen – Sensoren gibt es nur über https.

import { spec, yawRate } from '../gyro';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Ein Messwert, schon einheitlich gerechnet. */
export interface Sample {
  dt: number;
  /** Zeigt nach oben, Geräte-Achsen, etwa 9,81 lang. */
  up: Vec3;
  /** Beschleunigung ohne Schwerkraft (m/s²). */
  acc: Vec3;
  /** Drehrate um x, y, z (Grad/s). */
  rot: Vec3;
}

export interface Swing {
  /** -1 links … 1 rechts */
  x: number;
  /** Kraft 0..1 */
  v: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z);

/** Vektor aus Geräte-Achsen in Bildschirm-Achsen (rechts, oben) drehen. `angle` = screen.orientation.angle. */
export function toScreen(v: Vec3, angle: number): Vec3 {
  const a = (angle * Math.PI) / 180;
  const c = Math.round(Math.cos(a));
  const s = Math.round(Math.sin(a));
  return { x: c * v.x - s * v.y, y: s * v.x + c * v.y, z: v.z };
}

/** Lenkrad: wie weit ist das Handy im Uhrzeigersinn gedreht? -1..1 bei etwa 35°. */
export function steerOf(up: Vec3): number {
  const g = len(up) || 1;
  const raw = Math.asin(clamp(-up.x / g, -1, 1)) / 0.6;
  const dead = Math.sign(raw) * Math.max(0, Math.abs(raw) - 0.06);
  return clamp(dead, -1, 1);
}

/**
 * Schwung mit dem Handy: Der stärkste Moment zählt. Ausholen ist oft selbst schon ein kleiner Schwung – darum darf
 * kurz danach ein stärkerer folgen; der Hauptbildschirm nimmt dann den neueren.
 */
export class SwingDetector {
  private rest = 0;
  private open = -1;
  private peak = 0;
  private yaw = 0;
  private last = 0;
  private since = 9;

  feed(s: Sample): Swing | null {
    this.rest -= s.dt;
    this.since += s.dt;
    const power = Math.max(len(s.acc) / 15, len(s.rot) / 330);
    const turn = yawRate({ alpha: s.rot.x, beta: s.rot.y, gamma: s.rot.z }, s.up) * s.dt;
    if (this.open < 0) {
      // Nachschwingen ist schwächer als der Schlag, der Schlag stärker als das Ausholen.
      const need = this.since < 0.55 ? Math.max(1, this.last * 1.05) : 1;
      if (power < need || this.rest > 0) return null;
      this.open = 0;
      this.peak = 0;
      this.yaw = 0;
    }
    this.peak = Math.max(this.peak, power);
    this.yaw += turn;
    this.open += s.dt;
    if (this.open < 0.05 || (this.open < 0.15 && power > this.peak * 0.65)) return null;
    this.open = -1;
    this.rest = 0.1;
    this.last = this.peak;
    this.since = 0;
    // yawRate zählt nach links positiv.
    return { x: clamp(-this.yaw / 0.5, -1, 1), v: clamp(0.35 + (this.peak - 1) * 0.4, 0, 1) };
  }
}

/** Kurzer, harter Ruck: Bauchstoss oder Ziehen. */
export class JerkDetector {
  private rest = 0;

  constructor(
    private readonly acc: number,
    private readonly rot: number,
    private readonly pause: number,
  ) {}

  feed(s: Sample): boolean {
    this.rest -= s.dt;
    if (this.rest > 0 || (len(s.acc) < this.acc && len(s.rot) < this.rot)) return false;
    this.rest = this.pause;
    return true;
  }
}

/** Schütteln: dreimal hin und her innerhalb einer guten halben Sekunde. */
export class ShakeDetector {
  private readonly turns: number[] = [];
  private last: Vec3 | null = null;
  private time = 0;

  feed(s: Sample): boolean {
    this.time += s.dt;
    if (len(s.acc) < 9) return false;
    if (this.last && this.last.x * s.acc.x + this.last.y * s.acc.y + this.last.z * s.acc.z > 0) return false;
    this.last = s.acc;
    this.turns.push(this.time);
    while (this.turns.length > 0 && this.time - this.turns[0] > 0.65) this.turns.shift();
    if (this.turns.length < 4) return false;
    this.turns.length = 0;
    return true;
  }
}

export type MotionState = 'fehlt' | 'frage' | 'aus' | 'an';

const KEY = 'wobble.motion';

class Motion {
  /** Kommen wirklich Werte an? */
  live = false;
  onSample: ((s: Sample) => void) | null = null;
  onChange: () => void = () => {};
  private wanted = true;
  private listening = false;
  private gravity: Vec3 | null = null;
  private lastAt = 0;

  constructor() {
    try {
      this.wanted = localStorage.getItem(KEY) !== 'aus';
    } catch {
      this.wanted = true;
    }
    if (this.wanted && this.available && !this.asks) this.listen(true);
  }

  get available(): boolean {
    return 'DeviceMotionEvent' in window;
  }

  /** iPhone: Der Browser gibt Werte erst nach einer Frage heraus. */
  private get asks(): boolean {
    return typeof (window.DeviceMotionEvent as unknown as { requestPermission?: unknown })?.requestPermission === 'function';
  }

  get state(): MotionState {
    if (!this.available) return 'fehlt';
    if (!this.wanted) return 'aus';
    return this.live ? 'an' : 'frage';
  }

  /** Muss direkt aus einem Tipp heraus kommen. */
  async enable(on = true): Promise<void> {
    this.wanted = on;
    try {
      localStorage.setItem(KEY, on ? 'an' : 'aus');
    } catch {
      // gilt dann bis zum Neuladen
    }
    if (!on || !this.available) {
      this.listen(false);
      this.live = false;
      this.onChange();
      return;
    }
    if (this.asks) {
      try {
        const ask = (window.DeviceMotionEvent as unknown as { requestPermission: () => Promise<string> }).requestPermission;
        if ((await ask.call(window.DeviceMotionEvent)) === 'denied') this.wanted = false;
      } catch {
        // Ohne Nutzer-Geste wirft iOS: beim nächsten Tipp erneut.
      }
    }
    if (this.wanted) this.listen(true);
    this.onChange();
  }

  get wish(): boolean {
    return this.wanted;
  }

  private listen(on: boolean): void {
    if (on === this.listening) return;
    this.listening = on;
    if (on) window.addEventListener('devicemotion', this.handle);
    else window.removeEventListener('devicemotion', this.handle);
  }

  private readonly handle = (e: DeviceMotionEvent) => {
    const up = spec(e.accelerationIncludingGravity);
    if (!up) return;
    const now = performance.now();
    const dt = clamp((now - this.lastAt) / 1000, 0.004, 0.1);
    this.lastAt = now;
    // Ohne eigenen Messwert die Schwerkraft als langsamen Mittelwert abziehen.
    const g = (this.gravity ??= { ...up });
    const k = Math.min(1, dt * 4);
    for (const axis of ['x', 'y', 'z'] as const) g[axis] += (up[axis] - g[axis]) * k;
    const acc = spec(e.acceleration) ?? { x: up.x - g.x, y: up.y - g.y, z: up.z - g.z };
    const r = e.rotationRate;
    if (!this.live) {
      this.live = true;
      this.onChange();
    }
    this.onSample?.({ dt, up, acc, rot: { x: r?.alpha ?? 0, y: r?.beta ?? 0, z: r?.gamma ?? 0 } });
  };
}

export const motion = new Motion();

export function screenAngle(): number {
  return screen.orientation?.angle ?? ((window as unknown as { orientation?: number }).orientation ?? 0);
}
