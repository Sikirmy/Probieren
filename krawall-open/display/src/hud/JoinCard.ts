// Beitritts-Karte auf dem Display: Raum-Code, QR-Code und Adresse für das Handy.
// Steht gross in der Lobby; während einer Runde blendet Taste J sie für Nachzügler ein.

import { CONTROLLER_PATH } from '@krawall/shared';
import { qrSvg } from '../net/qr';
import type { RelayStatus } from '../net/RelayClient';

/**
 * Adresse, unter der Handys den Controller erreichen. Läuft das Display unter "localhost",
 * wird die Adresse des Rechners im lokalen Netz eingesetzt – "localhost" wäre auf dem Handy das Handy selbst.
 */
export function joinBase(lanAddresses: string[]): string {
  const { protocol, hostname, port } = location;
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const host = local && lanAddresses.length > 0 ? lanAddresses[0] : hostname;
  return `${protocol}//${host}${port ? `:${port}` : ''}${CONTROLLER_PATH}`;
}

export class JoinCard {
  readonly root: HTMLDivElement;
  private readonly qr: HTMLDivElement;
  private readonly code: HTMLDivElement;
  private readonly address: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private lastKey = '';

  constructor(
    parent: HTMLElement,
    className: string,
    private readonly onlineHint: string,
  ) {
    this.root = document.createElement('div');
    this.root.className = `join card ${className}`;
    this.root.innerHTML =
      '<div class="join-title">Mit dem Handy mitspielen</div>' +
      '<div class="join-qr"></div>' +
      '<div class="join-label">Raum-Code</div>' +
      '<div class="join-code"></div>' +
      '<div class="join-address"></div>' +
      '<div class="join-hint"></div>';
    this.qr = this.root.querySelector('.join-qr') as HTMLDivElement;
    this.code = this.root.querySelector('.join-code') as HTMLDivElement;
    this.address = this.root.querySelector('.join-address') as HTMLDivElement;
    this.hint = this.root.querySelector('.join-hint') as HTMLDivElement;
    parent.appendChild(this.root);
  }

  update(status: RelayStatus, room: string | null, lanAddresses: string[]): void {
    const key = `${status}|${room}|${lanAddresses.join(',')}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.root.classList.toggle('offline', status !== 'online' || !room);
    if (status !== 'online' || !room) {
      this.qr.innerHTML = '';
      this.code.textContent = status === 'connecting' ? '…' : '– – – –';
      this.address.textContent = '';
      this.hint.textContent =
        status === 'connecting' ? 'Verbinde mit dem Relay-Server …' : 'Kein Relay-Server erreichbar – Handys können gerade nicht beitreten.';
      return;
    }
    const base = joinBase(lanAddresses);
    this.qr.innerHTML = qrSvg(`${base}?room=${room}`);
    this.code.textContent = room;
    this.address.textContent = base.replace(/^https?:\/\//, '');
    this.hint.textContent = this.onlineHint;
  }

  get visible(): boolean {
    return !this.root.classList.contains('hidden');
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }
}
