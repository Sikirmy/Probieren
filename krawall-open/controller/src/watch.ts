// Zuschauer-Ansicht: Wer mitten in einer Runde beitritt (oder keinen Platz mehr bekommt),
// sieht die Rangliste und spielt ab der nächsten Lobby mit.

import type { DisplayToController, MatchPhase, RankingRow } from '@krawall/shared';
import { renderRanking } from './ranking';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export class WatchView {
  readonly root: HTMLDivElement;
  onLeave: () => void = () => {};

  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly statusLine: HTMLElement;
  private readonly list: HTMLElement;
  private rows: RankingRow[] = [];
  private myId: string | null = null;
  private hole = '';
  private phase: MatchPhase = 'playing';

  constructor(parent: HTMLElement) {
    this.root = el('div', 'watch', parent);
    this.root.hidden = true;
    const bar = el('header', 'lobby-bar', this.root);
    this.title = el('span', 'lobby-room', bar, '👀 Du schaust zu');
    this.statusLine = el('span', 'lobby-status', bar);
    const leave = el('button', 'leave', bar, '✕');
    leave.addEventListener('click', () => {
      if (leave.classList.contains('sure')) this.onLeave();
      else {
        leave.classList.add('sure');
        leave.textContent = 'Raus?';
        window.setTimeout(() => {
          leave.classList.remove('sure');
          leave.textContent = '✕';
        }, 4000);
      }
    });
    this.sub = el('div', 'watch-sub', this.root);
    this.list = el('div', 'rank-list', this.root);
  }

  setStatus(text: string): void {
    this.statusLine.textContent = text;
  }

  setContext(myId: string | null, room: string, phase: MatchPhase): void {
    this.myId = myId;
    this.phase = phase;
    this.title.textContent = `👀 Du schaust zu · Raum ${room}`;
    this.paint();
  }

  onMessage(msg: DisplayToController): void {
    if (msg.t === 'ranking') {
      this.rows = msg.rows;
      this.paint();
    } else if (msg.t === 'hole') {
      this.hole = `${msg.name} · Par ${msg.par}`;
      this.paint();
    }
  }

  private paint(): void {
    const state = this.phase === 'holeResult' ? 'Loch beendet' : this.phase === 'holeIntro' ? 'Gleich geht’s los' : 'Die Runde läuft';
    this.sub.textContent = `${this.hole ? `${this.hole} · ` : ''}${state}. In der nächsten Lobby spielst du mit.`;
    renderRanking(this.list, this.rows, this.myId);
  }
}
