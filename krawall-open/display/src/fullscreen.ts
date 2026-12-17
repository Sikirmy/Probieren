// Vollbild am Display: Knopf ⛶ unten rechts und Taste P.
// Browser verlassen das Vollbild beim Neuladen; war es an, holt der erste Tastendruck oder Klick es zurück.
// Als App installiert (manifest.webmanifest, "display": "fullscreen") startet das Display gleich randlos.

const WANTED_KEY = 'krawall.fullscreen';
/** So lange (ms) bleibt der Knopf nach einer Mausbewegung sichtbar. */
const SHOW_MS = 3000;

function isFullscreen(): boolean {
  return document.fullscreenElement !== null || window.matchMedia?.('(display-mode: fullscreen)').matches;
}

function remember(on: boolean): void {
  try {
    sessionStorage.setItem(WANTED_KEY, on ? '1' : '0');
  } catch {
    // ohne Speicher eben nicht über das Neuladen hinweg
  }
}

function wanted(): boolean {
  try {
    return sessionStorage.getItem(WANTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function enterFullscreen(): void {
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => remember(true))
    .catch(() => {});
}

export function toggleFullscreen(): void {
  if (document.fullscreenElement) {
    remember(false);
    void document.exitFullscreen().catch(() => {});
  } else {
    enterFullscreen();
  }
}

export function installFullscreen(root: HTMLElement): void {
  if (!document.documentElement.requestFullscreen) return; // z. B. iPhone-Browser als Display
  const button = document.createElement('button');
  button.className = 'fullscreen-btn';
  button.type = 'button';
  button.title = 'Vollbild (Taste P)';
  button.innerHTML = '<span>⛶</span> Vollbild <kbd>P</kbd>';
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFullscreen();
  });
  root.appendChild(button);

  let hideTimer = 0;
  const paint = () => {
    const full = isFullscreen();
    button.classList.toggle('full', full);
    button.innerHTML = full ? '<span>⛶</span> Vollbild aus <kbd>P</kbd>' : '<span>⛶</span> Vollbild <kbd>P</kbd>';
  };
  const show = () => {
    button.classList.add('show');
    window.clearTimeout(hideTimer);
    // Ausserhalb des Vollbilds bleibt der Knopf stehen; im Vollbild verschwindet er nach kurzer Zeit.
    if (isFullscreen()) hideTimer = window.setTimeout(() => button.classList.remove('show'), SHOW_MS);
  };
  document.addEventListener('fullscreenchange', () => {
    paint();
    show();
  });
  window.addEventListener('mousemove', show);
  paint();
  show();

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFullscreen();
  });

  // War das Vollbild vor dem Neuladen an: beim ersten Tastendruck oder Klick wieder einschalten
  // (ohne Nutzer-Geste erlaubt der Browser es nicht).
  if (wanted() && !isFullscreen()) {
    const again = (e: Event) => {
      if (e instanceof KeyboardEvent && e.code === 'KeyP') return; // P schaltet ohnehin um
      enterFullscreen();
    };
    window.addEventListener('keydown', again, { once: true });
    window.addEventListener('pointerdown', again, { once: true });
  }
}
