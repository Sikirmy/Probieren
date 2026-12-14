// Emote-Knopf mit Rad: Tippen öffnet acht Emotes, ein Tipp schickt eines an den grossen Bildschirm.
// Für Spieler (Lobby und Controller) und Zuschauer.

import { EMOTES, EMOTE_COOLDOWN_MS } from '@krawall/shared';
import type { Connection } from './connection';
import { buzz } from './device';

export class EmoteButton {
  readonly button: HTMLButtonElement;
  private readonly wheel: HTMLDivElement;
  private last = 0;

  constructor(bar: HTMLElement, overlayParent: HTMLElement, private readonly conn: Connection) {
    this.button = document.createElement('button');
    this.button.className = 'emote-btn';
    this.button.textContent = '😀';
    this.button.title = 'Emote senden';
    bar.appendChild(this.button);
    this.wheel = document.createElement('div');
    this.wheel.className = 'emote-wheel';
    const ring = document.createElement('div');
    ring.className = 'emote-ring';
    EMOTES.forEach((emote, i) => {
      const b = document.createElement('button');
      b.className = 'emote-item';
      b.style.setProperty('--a', `${(i / EMOTES.length) * 360}deg`);
      b.innerHTML = `<span>${emote.icon}</span><small></small>`;
      (b.querySelector('small') as HTMLElement).textContent = emote.text;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.send(emote.id);
      });
      ring.appendChild(b);
    });
    const close = document.createElement('button');
    close.className = 'emote-close';
    close.textContent = '✕';
    ring.appendChild(close);
    this.wheel.appendChild(ring);
    overlayParent.appendChild(this.wheel);
    this.button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.wheel.classList.toggle('show');
    });
    this.wheel.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.target === this.wheel || e.target === close) this.wheel.classList.remove('show');
    });
  }

  private send(id: string): void {
    const now = performance.now();
    this.wheel.classList.remove('show');
    if (now - this.last < EMOTE_COOLDOWN_MS) return;
    this.last = now;
    buzz('emote');
    this.conn.send({ t: 'emote', id });
    this.button.classList.remove('sent');
    void this.button.offsetWidth;
    this.button.classList.add('sent');
  }
}
