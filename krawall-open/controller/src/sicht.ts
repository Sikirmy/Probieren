// Fernsicht: Link für einen Bildschirm zu Hause (Laptop, Fernseher). Dort läuft das Bild des grossen Displays
// live mit – auf den eigenen Golfer zugeschnitten. Gesteuert wird weiter mit diesem Handy.

import type { Connection } from './connection';

export function sichtLink(room: string, id: string | null): string {
  const p = id ? `&p=${encodeURIComponent(id)}` : '';
  return `${location.origin}/sicht?room=${room}${p}`;
}

/** Knopf, der den Fernsicht-Link teilt (Teilen-Menü des Handys) oder in die Zwischenablage legt. */
export function sichtButton(parent: HTMLElement, cls: string, conn: Connection, label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = cls;
  button.textContent = label;
  button.title = 'Fernsicht: das Spiel auf einem Bildschirm zu Hause mitschauen';
  parent.appendChild(button);
  let timer = 0;
  const flash = (text: string) => {
    button.textContent = text;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (button.textContent = label), 2500);
  };
  button.addEventListener('click', async () => {
    const url = sichtLink(conn.room, conn.id);
    button.dataset.link = url;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Krawall Open – Fernsicht', text: 'Schau mit auf deinem Bildschirm:', url });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      flash('✓ Link kopiert');
    } catch {
      window.prompt('Diesen Link am Bildschirm zu Hause öffnen:', url);
    }
  });
  return button;
}
