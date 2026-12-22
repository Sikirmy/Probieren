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

/** Läuft der Controller als installierte Web-App (vom Startbildschirm, ohne Browserleiste)? */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Spielt man schon (nach dem Beitritt)? Dann holt jeder Tipp das Vollbild zurück, falls es verloren ging. */
let playMode = false;

/** Nach einem Tipp aufrufen (Browser verlangen eine Nutzer-Geste). */
export function enterPlayMode(): void {
  playMode = true;
  requestFullscreen();
  void requestWakeLock();
}

function requestFullscreen(): void {
  // Als Web-App gestartet ist der Controller schon randlos – ein zusätzliches Vollbild braucht es nicht.
  if (isStandalone() || document.fullscreenElement) return;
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
    // kein Vollbild (z. B. iPhone im Browser): Dort hilft die Web-App vom Startbildschirm.
  }
}

// Vollbild verloren (App gewechselt, Benachrichtigung, Zurück-Geste)? Der nächste Tipp holt es zurück.
document.addEventListener('pointerup', () => {
  if (playMode && !document.fullscreenElement) requestFullscreen();
});

/**
 * Kein versehentliches Zoomen: iOS übergeht "user-scalable=no", deshalb die Gesten selbst abfangen
 * (Auseinanderziehen, Doppeltippen). Auf Android reicht der Viewport-Eintrag; das hier schadet dort nicht.
 */
export function installZoomGuards(): void {
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }
  document.addEventListener(
    'touchmove',
    (e) => {
      // Zwei Finger, die zoomen wollen (iOS meldet scale != 1). Joystick + Wischen gleichzeitig bleiben erlaubt.
      const scale = (e as TouchEvent & { scale?: number }).scale;
      if (scale !== undefined && scale !== 1) e.preventDefault();
    },
    { passive: false },
  );
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
}

// ── Installieren als Web-App ──

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let installPrompt: InstallPrompt | null = null;
const installListeners = new Set<() => void>();

// Android/Chrome bietet das Installieren an; das Ereignis aufheben und erst auf Knopfdruck zeigen.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e as InstallPrompt;
  installListeners.forEach((fn) => fn());
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  installListeners.forEach((fn) => fn());
});

export function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Was der Installieren-Hinweis zeigen soll: Knopf (Android), Anleitung (iPhone) oder nichts. */
export function installMode(): 'button' | 'ios' | 'none' {
  if (isStandalone()) return 'none';
  if (installPrompt) return 'button';
  return isIos() ? 'ios' : 'none';
}

export function onInstallChange(fn: () => void): void {
  installListeners.add(fn);
}

export async function promptInstall(): Promise<void> {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  await prompt.prompt().catch(() => {});
  installListeners.forEach((fn) => fn());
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
  pickup: 25,
  respawn: 200,
  checkpoint: 40,
  lipOut: [40, 50, 40],
  countdown: 30,
  tap: 12,
  warn: [60, 40, 60, 40, 60],
  boom: [200, 50, 120],
  zieht: 220,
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
