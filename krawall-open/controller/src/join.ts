// Beitritts-Bildschirm: Raum-Code, Name und Farbe.

import { GAME_TITLE, PLAYER_COLORS, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@krawall/shared';
import type { PlayerProfile } from '@krawall/shared';
import { installMode, onInstallChange, promptInstall } from './device';

export function isRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}

export class JoinScreen {
  readonly root: HTMLFormElement;
  private readonly room: HTMLInputElement;
  private readonly name: HTMLInputElement;
  private readonly message: HTMLDivElement;
  private readonly submit: HTMLButtonElement;
  private color: number;

  constructor(
    parent: HTMLElement,
    profile: PlayerProfile,
    initialRoom: string,
    onJoin: (room: string, profile: PlayerProfile) => void,
  ) {
    this.color = profile.color;
    this.root = document.createElement('form');
    this.root.className = 'join';
    this.root.noValidate = true;
    this.root.innerHTML =
      `<h1></h1>` +
      `<label>Raum-Code<input class="room" maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="ABCD" enterkeyhint="next"></label>` +
      `<label>Dein Name<input class="name" maxlength="14" autocomplete="nickname" placeholder="Name" enterkeyhint="go"></label>` +
      `<div class="colors" role="radiogroup" aria-label="Farbe"></div>` +
      `<div class="message" role="alert"></div>` +
      `<button type="submit" class="go">Beitreten</button>` +
      `<div class="install"></div>`;
    (this.root.querySelector('h1') as HTMLElement).textContent = GAME_TITLE;
    this.room = this.root.querySelector('.room') as HTMLInputElement;
    this.name = this.root.querySelector('.name') as HTMLInputElement;
    this.message = this.root.querySelector('.message') as HTMLDivElement;
    this.submit = this.root.querySelector('.go') as HTMLButtonElement;
    this.room.value = isRoomCode(initialRoom) ? initialRoom : '';
    this.name.value = profile.name;

    const colors = this.root.querySelector('.colors') as HTMLDivElement;
    PLAYER_COLORS.forEach((c) => {
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.className = 'swatch';
      swatch.style.background = c.hex;
      swatch.title = c.name;
      swatch.setAttribute('role', 'radio');
      swatch.addEventListener('click', () => {
        this.color = c.id;
        this.paintColor();
      });
      colors.appendChild(swatch);
    });
    this.paintColor();

    this.room.addEventListener('input', () => {
      this.room.value = this.room.value.toUpperCase().replace(/[^A-Z]/g, '');
    });

    this.root.addEventListener('submit', (e) => {
      e.preventDefault();
      const room = this.room.value.trim().toUpperCase();
      if (!isRoomCode(room)) {
        this.setMessage(`Der Raum-Code hat ${ROOM_CODE_LENGTH} Buchstaben – er steht auf dem grossen Bildschirm.`);
        this.room.focus();
        return;
      }
      const name = this.name.value.trim().slice(0, 14) || 'Spieler';
      onJoin(room, { ...profile, name, color: this.color });
    });
    parent.appendChild(this.root);
    const install = this.root.querySelector('.install') as HTMLDivElement;
    const paintInstall = () => this.paintInstall(install);
    onInstallChange(paintInstall);
    paintInstall();
  }

  /** Hinweis "Als App installieren": Knopf auf Android, kurze Anleitung auf dem iPhone, sonst nichts. */
  private paintInstall(node: HTMLDivElement): void {
    const mode = installMode();
    node.textContent = '';
    node.hidden = mode === 'none';
    if (mode === 'button') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'install-btn';
      button.textContent = '📲 Als App installieren – Vollbild, kein Zoomen';
      button.addEventListener('click', () => void promptInstall());
      node.appendChild(button);
    } else if (mode === 'ios') {
      node.innerHTML = '📲 <b>Als App:</b> unten auf <b>Teilen</b> <span class="share-icon">⬆︎</span> tippen, dann <b>„Zum Home-Bildschirm“</b> – danach Krawall vom Home-Bildschirm starten (Vollbild, kein Zoomen).';
    }
  }

  private paintColor(): void {
    this.root.style.setProperty('--player', PLAYER_COLORS[this.color].hex);
    this.root.querySelectorAll('.swatch').forEach((node, i) => {
      node.classList.toggle('active', i === this.color);
      node.setAttribute('aria-checked', String(i === this.color));
    });
  }

  setMessage(text: string): void {
    this.message.textContent = text;
  }

  setBusy(busy: boolean): void {
    this.submit.disabled = busy;
    this.submit.textContent = busy ? 'Verbinde …' : 'Beitreten';
  }
}
