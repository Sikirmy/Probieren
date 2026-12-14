// Geräte-Funktionen des Handys: Vollbild, Querformat, Bildschirm wach halten, Vibration.

import { blip } from './uisound';

let wakeLock: { release(): Promise<void> } | null = null;

async function requestWakeLock(): Promise<void> {
  try {
    // Nur in sicherem Kontext (HTTPS oder localhost) verfügbar.
    wakeLock = (await (navigator as any).wakeLock?.request('screen')) ?? null;
  } catch {
    wakeLock = null;
  }
}

/** Nach einem Tipp aufrufen (Browser verlangen eine Nutzer-Geste). */
export function enterPlayMode(): void {
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    const request = root.requestFullscreen?.({ navigationUI: 'hide' });
    if (request) {
      request
        // Im Vollbild lässt sich die Ausrichtung auf Android sperren; iOS kennt das nicht.
        .then(() => (screen.orientation as any)?.lock?.('landscape'))
        .catch(() => {});
    } else {
      root.webkitRequestFullscreen?.();
    }
  } catch {
    // kein Vollbild (z. B. iPhone): Der Controller funktioniert trotzdem.
  }
  void requestWakeLock();
}

// Die Sperre geht verloren, sobald die Seite in den Hintergrund gerät – beim Zurückkehren neu anfordern.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeLock) void requestWakeLock();
});

const PATTERNS: Record<string, number | number[]> = {
  shot: 35,
  hit: 120,
  stun: [150, 60, 150],
  holeIn: [70, 50, 70, 50, 220],
  lockOn: [40, 40, 40, 40, 40],
  pickup: 25,
  respawn: 200,
  checkpoint: 40,
  lipOut: [40, 50, 40],
  countdown: 30,
  tap: 12,
  warn: [60, 40, 60, 40, 60],
  boom: [200, 50, 120],
};

/** Vibration; wo es keine gibt (iOS Safari), übernimmt das Aufblitzen des Controllers. */
export function buzz(kind: string): boolean {
  blip(kind);
  try {
    return typeof navigator.vibrate === 'function' && navigator.vibrate(PATTERNS[kind] ?? 30);
  } catch {
    return false;
  }
}
