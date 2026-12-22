// Lobby auf dem grossen Bildschirm: Titel, Beitritts-Karte (QR + Raum-Code) und unter jedem der
// acht Plätze eine Karte mit Name, Status und VIP-Krone. Die Golfer selbst stehen in der 3D-Szene darüber.

import { GAME_TAGLINE, GAME_TITLE, MAX_PLAYERS } from '@krawall/shared';
import { JoinCard } from './JoinCard';

export interface LobbyCard {
  name: string;
  colorHex: string;
  character: string;
  vip: boolean;
  /** Kurzer Status, z. B. "Bereit", "wählt noch …", "getrennt · 42 s". */
  status: string;
  state: 'ready' | 'waiting' | 'lost';
  /** Modus Teams: Teamname und -farbe. */
  team?: { name: string; hex: string };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

interface CardNodes {
  root: HTMLDivElement;
  crown: HTMLSpanElement;
  name: HTMLSpanElement;
  character: HTMLDivElement;
  team: HTMLDivElement;
  status: HTMLDivElement;
  key: string;
}

export class LobbyScreen {
  readonly root: HTMLDivElement;
  readonly join: JoinCard;
  private readonly status: HTMLDivElement;
  private readonly info: HTMLDivElement;
  private readonly spectators: HTMLDivElement;
  private readonly cards: CardNodes[] = [];

  constructor(parent: HTMLElement) {
    this.root = el('div', 'lobby', parent);
    const head = el('div', 'lobby-head', this.root);
    el('div', 'lobby-title', head, GAME_TITLE);
    el('div', 'lobby-tagline', head, GAME_TAGLINE);
    const steps = el('ol', 'lobby-steps', head);
    el('li', '', steps, 'QR-Code mit dem Handy scannen');
    el('li', '', steps, 'Name eingeben, Farbe, Golfer und Outfit wählen');
    el('li', '', steps, '„Bereit“ tippen – der erste Spieler startet');
    const back = el('a', 'lobby-back', head, '← Wobble Fair');
    back.href = '/';
    this.info = el('div', 'lobby-info', head);

    this.join = new JoinCard(this.root, 'join-lobby', 'Kein WLAN-Wechsel nötig: Handy und Bildschirm müssen nur im selben Netz sein.');
    this.status = el('div', 'lobby-status card', this.root);
    this.spectators = el('div', 'lobby-spectators card', this.root);

    const row = el('div', 'lobby-cards', this.root);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const root = el('div', 'lobby-card empty', row);
      const top = el('div', 'lc-name', root);
      const crown = el('span', 'lc-crown', top, '👑');
      const name = el('span', 'lc-text', top);
      const character = el('div', 'lc-character', root);
      const team = el('div', 'lc-team', root);
      const status = el('div', 'lc-status', root);
      this.cards.push({ root, crown, name, character, team, status, key: '' });
    }
    el('div', 'lobby-keys', this.root, 'Am Bildschirm:  G = Bot dazu · ⌫ = Bot weg · T = Tastatur-Spieler · Enter = Start · 🎮 Start = Gamepad mitspielen');
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  /** Match-Einstellungen, z. B. "Kurs Moosgrund · 3 Löcher · 2 Bots". */
  setInfo(text: string): void {
    if (this.info.textContent !== text) this.info.textContent = text;
  }

  setStatus(text: string): void {
    if (this.status.textContent !== text) this.status.textContent = text;
  }

  setSpectators(count: number): void {
    const text = count === 0 ? '' : `👀 ${count} ${count === 1 ? 'schaut' : 'schauen'} zu`;
    if (this.spectators.textContent !== text) this.spectators.textContent = text;
    this.spectators.classList.toggle('hidden', count === 0);
  }

  /** Karte i liegt unter dem Golfer an Platz i; `positions` sind dessen Füsse im Bild (Anteile 0..1). */
  setCards(cards: readonly (LobbyCard | null)[], positions: readonly { x: number; y: number }[]): void {
    for (let i = 0; i < this.cards.length; i++) {
      const nodes = this.cards[i];
      const card = cards[i] ?? null;
      const pos = positions[i];
      const key = card
        ? `${card.name}|${card.colorHex}|${card.character}|${card.vip}|${card.status}|${card.state}|${card.team?.name ?? ''}|${pos.x.toFixed(4)}|${pos.y.toFixed(4)}`
        : `-|${pos.x.toFixed(4)}|${pos.y.toFixed(4)}`;
      if (key === nodes.key) continue;
      nodes.key = key;
      nodes.root.style.left = `${pos.x * 100}%`;
      nodes.root.style.top = `${pos.y * 100}%`;
      nodes.root.classList.toggle('empty', !card);
      nodes.root.dataset.state = card ? card.state : 'empty';
      nodes.root.style.setProperty('--player', card ? card.colorHex : 'transparent');
      nodes.crown.hidden = !card?.vip;
      nodes.name.textContent = card ? card.name : 'frei';
      nodes.character.textContent = card ? card.character : '';
      nodes.team.hidden = !card?.team;
      nodes.team.textContent = card?.team?.name ?? '';
      nodes.team.style.background = card?.team?.hex ?? '';
      nodes.root.style.setProperty('--team', card?.team?.hex ?? 'transparent');
      nodes.status.textContent = card ? card.status : '';
    }
  }
}
