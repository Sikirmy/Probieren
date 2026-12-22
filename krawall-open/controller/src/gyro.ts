// Gyro-Zielen: Das Handy nach links oder rechts drehen dreht die Zielrichtung mit. Gemessen wird die Drehrate um
// die senkrechte Achse der Welt (Richtung der Schwerkraft) – so ist egal, ob das Handy flach, schräg oder
// aufrecht gehalten wird. Eine persönliche Einstellung dieses Handys, nicht des Matches.

export type GyroMode = 'off' | 'on' | 'inverted';

const KEY = 'krawall.gyro';
/** Unterhalb dieser Drehrate (Grad/s) ist es Zittern der Hand, keine Absicht. */
const DEAD_ZONE = 2;

interface MotionPermission {
  requestPermission?: () => Promise<'granted' | 'denied' | 'prompt'>;
}

/** Hat das Gerät überhaupt Bewegungssensoren (bzw. kennt der Browser sie)? */
export function gyroAvailable(): boolean {
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
}

export function gyroMode(): GyroMode {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'on' || value === 'inverted' ? value : 'off';
  } catch {
    return 'off';
  }
}

/**
 * Modus setzen. Muss aus einem Tipp heraus aufgerufen werden: iOS fragt dann nach der Erlaubnis.
 * Liefert den Modus, der danach gilt – 'off', wenn die Erlaubnis verweigert wurde.
 */
export async function setGyroMode(mode: GyroMode): Promise<GyroMode> {
  if (mode !== 'off') {
    const motion = window.DeviceMotionEvent as unknown as MotionPermission | undefined;
    if (typeof motion?.requestPermission === 'function') {
      try {
        // iOS: 'granted' oder 'denied'. Chrome kennt die Frage auch und antwortet ggf. 'prompt' – das ist kein Nein.
        if ((await motion.requestPermission()) === 'denied') mode = 'off';
      } catch {
        // Ohne Nutzer-Geste wirft iOS; dann bleibt es aus.
        mode = 'off';
      }
    }
  }
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // ohne Speicher gilt es bis zum Neuladen
  }
  memo = mode;
  gyro.sync();
  return mode;
}

let memo: GyroMode | null = null;

type Vec = { x: number | null; y: number | null; z: number | null };
const IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Beschleunigung mit einheitlichem Vorzeichen: iOS meldet alle Achsen umgekehrt zur Spezifikation. */
export function spec(v: Vec | null, ios = IOS): { x: number; y: number; z: number } | null {
  if (!v || v.x === null) return null;
  const k = ios ? -1 : 1;
  return { x: v.x * k, y: (v.y ?? 0) * k, z: (v.z ?? 0) * k };
}

/** Rechnet eine Drehrate (Grad/s, Gerätekoordinaten) auf die Drehung um "oben" um (rad/s, links = positiv). */
export function yawRate(
  rate: { alpha: number | null; beta: number | null; gamma: number | null },
  up: { x: number | null; y: number | null; z: number | null },
): number {
  const ux = up.x ?? 0;
  const uy = up.y ?? 0;
  const uz = up.z ?? 0;
  const length = Math.hypot(ux, uy, uz);
  if (length < 3) return 0; // freier Fall oder keine Daten: lieber nichts tun
  // rotationRate: alpha um x, beta um y, gamma um z (rechte Hand) – anders als bei deviceorientation! So steht es
  // in der W3C-Spezifikation und im Quelltext von Chromium und WebKit.
  const deg = ((rate.alpha ?? 0) * ux + (rate.beta ?? 0) * uy + (rate.gamma ?? 0) * uz) / length;
  if (Math.abs(deg) < DEAD_ZONE) return 0;
  return ((deg - Math.sign(deg) * DEAD_ZONE) * Math.PI) / 180;
}

/** Sammelt die Drehung, bis der Controller sie abholt. */
class GyroAim {
  private pending = 0;
  private listening = false;
  /** Zuletzt gemessene Drehrate (rad/s), für die Anzeige. */
  lastRate = 0;
  /** Kam überhaupt schon ein Messwert? (Desktop-Browser melden das Ereignis, aber ohne Daten.) */
  working = false;

  private readonly onMotion = (e: DeviceMotionEvent) => {
    const rate = e.rotationRate;
    const up = spec(e.accelerationIncludingGravity);
    if (!rate || !up || rate.alpha === null) return;
    this.working = true;
    const dt = Math.min(0.1, (e.interval > 1 ? e.interval / 1000 : e.interval) || 1 / 60);
    this.lastRate = yawRate(rate, up);
    this.pending += this.lastRate * dt;
  };

  /** Lauscht nur, solange Gyro an ist. */
  sync(): void {
    const want = (memo ?? gyroMode()) !== 'off' && gyroAvailable();
    if (want === this.listening) return;
    this.listening = want;
    if (want) window.addEventListener('devicemotion', this.onMotion);
    else window.removeEventListener('devicemotion', this.onMotion);
    this.pending = 0;
  }

  /** Seit dem letzten Aufruf gesammelte Drehung in rad (links = positiv), schon mit Umkehrung. */
  take(): number {
    const mode = memo ?? gyroMode();
    const value = this.pending;
    this.pending = 0;
    if (mode === 'off') return 0;
    return mode === 'inverted' ? -value : value;
  }
}

export const gyro = new GyroAim();

export const GYRO_LABELS: Record<GyroMode, string> = { off: 'aus', on: 'an', inverted: 'umgekehrt' };
