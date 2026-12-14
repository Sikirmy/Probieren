// Lobby auf dem Handy: Farbe und Golfer wählen, "Bereit" melden. Der VIP (erster Spieler)
// startet die Runde, ändert Einstellungen und kann Leute aus dem Raum entfernen.

import { CHARACTERS, HOLE_COUNTS, MAX_PLAYERS, PLAYER_COLORS } from '@krawall/shared';
import type { LobbyPlayer, LobbyState } from '@krawall/shared';
import type { Connection } from './connection';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

const BUILD_LABEL = { normal: 'normal', rund: 'rund', lang: 'lang', klein: 'klein' } as const;
const HAT_LABEL = { kappe: 'Kappe', bommel: 'Bommelmütze', zylinder: 'Zylinder', schirm: 'Schirmmütze' } as const;

export class LobbyView {
  readonly root: HTMLDivElement;
  /** Spieler hat Farbe oder Golfer gewählt. */
  onAppearance: (patch: { color?: number; character?: string }) => void = () => {};
  onLeave: () => void = () => {};

  private readonly room: HTMLElement;
  private readonly statusLine: HTMLElement;
  private readonly list: HTMLElement;
  private readonly swatches: HTMLButtonElement[] = [];
  private readonly characterName: HTMLElement;
  private readonly characterInfo: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly readyButton: HTMLButtonElement;
  private readonly startButton: HTMLButtonElement;
  private readonly shadowButton: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly matchControls: HTMLElement;
  private readonly matchInfo: HTMLElement;
  private readonly holeButtons: HTMLButtonElement[] = [];
  private readonly botCount: HTMLElement;
  private readonly botMinus: HTMLButtonElement;
  private readonly botPlus: HTMLButtonElement;
  private state: LobbyState | null = null;
  private me: LobbyPlayer | null = null;
  /** Spieler-Id, bei der der VIP gerade "Raus?" bestätigen muss. */
  private kickArmed: string | null = null;
  private kickTimer = 0;
  private status = '';

  constructor(
    parent: HTMLElement,
    private readonly conn: Connection,
  ) {
    this.root = el('div', 'lobby', parent);
    this.root.hidden = true;

    const bar = el('header', 'lobby-bar', this.root);
    this.room = el('span', 'lobby-room', bar);
    this.statusLine = el('span', 'lobby-status', bar);
    const leave = el('button', 'leave', bar, '✕');
    leave.addEventListener('click', () => {
      // Zweimal tippen, damit man nicht aus Versehen rausfliegt.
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

    // ── Links: wer ist da ──
    const people = el('section', 'lobby-col people', this.root);
    el('h2', '', people, 'Im Raum');
    this.list = el('div', 'people-list', people);
    this.list.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button.kick') as HTMLButtonElement | null;
      if (button?.dataset.id) this.onKick(button.dataset.id);
    });

    // ── Mitte: eigenes Aussehen ──
    this.mine = el('section', 'lobby-col mine', this.root);
    el('h2', '', this.mine, 'Deine Farbe');
    const colors = el('div', 'colors', this.mine);
    PLAYER_COLORS.forEach((c) => {
      const swatch = el('button', 'swatch', colors);
      swatch.type = 'button';
      swatch.style.background = c.hex;
      swatch.title = c.name;
      swatch.addEventListener('click', () => {
        if (!swatch.disabled) this.onAppearance({ color: c.id });
      });
      this.swatches.push(swatch);
    });
    el('h2', '', this.mine, 'Dein Golfer');
    const picker = el('div', 'character', this.mine);
    const prev = el('button', 'char-step', picker, '◀');
    const label = el('div', 'char-label', picker);
    this.characterName = el('b', '', label);
    this.characterInfo = el('small', '', label);
    const next = el('button', 'char-step', picker, '▶');
    prev.addEventListener('click', () => this.stepCharacter(-1));
    next.addEventListener('click', () => this.stepCharacter(1));

    // ── Match: Länge und Bots (ändert nur der VIP, alle sehen es) ──
    const matchBox = el('div', 'match-box', this.root.querySelector('.mine') as HTMLElement);
    el('h2', '', matchBox, 'Match');
    this.matchInfo = el('div', 'match-info', matchBox);
    this.matchControls = el('div', 'match-controls', matchBox);
    const holes = el('div', 'seg', this.matchControls);
    for (const count of HOLE_COUNTS) {
      const button = el('button', 'seg-item', holes, String(count));
      button.addEventListener('click', () => this.conn.send({ t: 'settings', patch: { holes: count } }));
      this.holeButtons.push(button);
    }
    el('span', 'seg-label', this.matchControls, 'Löcher');
    const bots = el('div', 'seg', this.matchControls);
    this.botMinus = el('button', 'seg-item', bots, '−');
    this.botCount = el('span', 'seg-value', bots, '0');
    this.botPlus = el('button', 'seg-item', bots, '+');
    this.botMinus.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'removeBot' }));
    this.botPlus.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'addBot' }));
    el('span', 'seg-label', this.matchControls, 'Bots');

    // ── Rechts: bereit / Start ──
    const go = el('section', 'lobby-col go-col', this.root);
    this.readyButton = el('button', 'ready', go);
    this.readyButton.addEventListener('click', () => {
      if (this.me) this.conn.send({ t: 'ready', ready: !this.me.ready });
    });
    this.startButton = el('button', 'start', go, 'Match starten');
    this.startButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'start' }));
    this.note = el('div', 'lobby-note', go);
    this.shadowButton = el('button', 'setting', go);
    this.shadowButton.addEventListener('click', () => {
      if (this.state) this.conn.send({ t: 'settings', patch: { shadows: !this.state.settings.shadows } });
    });
  }

  /** Verbindungszustand anzeigen (leer = alles in Ordnung). */
  setStatus(text: string): void {
    this.status = text;
    this.statusLine.textContent = text;
    this.root.classList.toggle('offline', text !== '');
  }

  update(state: LobbyState, myId: string | null, room: string): void {
    this.state = state;
    this.me = state.players.find((p) => p.id === myId) ?? null;
    const me = this.me;
    const players = state.players.filter((p) => p.role === 'player');
    const watchers = state.players.filter((p) => p.role === 'spectator');
    const isPlayer = me?.role === 'player';
    const isVip = me?.isVip === true;
    const vip = state.players.find((p) => p.isVip);

    this.room.textContent = `Raum ${room}`;
    this.root.style.setProperty('--player', PLAYER_COLORS[me?.profile.color ?? 0].hex);

    // Liste: Spieler in Beitritts-Reihenfolge, danach Zuschauer.
    this.list.textContent = '';
    for (const p of [...players, ...watchers]) {
      const row = el('div', 'person', this.list);
      row.classList.toggle('me', p.id === myId);
      row.classList.toggle('lost', !p.connected);
      const dot = el('i', 'person-dot', row);
      dot.style.background = p.role === 'player' ? PLAYER_COLORS[p.profile.color].hex : 'transparent';
      el('span', 'person-name', row, `${p.isVip ? '👑 ' : ''}${p.profile.name}`);
      const info = !p.connected ? '📵' : p.role === 'spectator' ? '👀' : p.isBot ? '🤖' : p.ready ? '✔' : '…';
      el('span', `person-state${p.ready && p.connected ? ' ok' : ''}`, row, info);
      if (isVip && p.id !== myId) {
        const armed = this.kickArmed === p.id;
        const kick = el('button', `kick${armed ? ' sure' : ''}`, row, armed ? 'Raus?' : '✕');
        kick.dataset.id = p.id;
      }
    }
    for (let i = players.length; i < MAX_PLAYERS; i++) el('div', 'person free', this.list, 'frei');

    // Farben: vergebene sind gesperrt.
    const taken = new Set(players.filter((p) => p.id !== myId).map((p) => p.profile.color));
    this.swatches.forEach((swatch, i) => {
      swatch.classList.toggle('active', isPlayer && me?.profile.color === i);
      swatch.classList.toggle('taken', taken.has(i));
      swatch.disabled = !isPlayer || taken.has(i);
    });
    const character = CHARACTERS.find((c) => c.id === me?.profile.character) ?? CHARACTERS[0];
    this.characterName.textContent = character.name;
    this.characterInfo.textContent = `${BUILD_LABEL[character.build]} · ${HAT_LABEL[character.hat]}`;
    this.mine.classList.toggle('disabled', !isPlayer);

    // Bereit / Start
    this.readyButton.hidden = !isPlayer;
    this.readyButton.textContent = me?.ready ? '✔ Bereit' : 'Bereit?';
    this.readyButton.classList.toggle('on', me?.ready === true);
    this.startButton.hidden = !isVip;
    this.startButton.disabled = !state.canStart;
    this.shadowButton.hidden = !isVip;
    this.shadowButton.textContent = `Schatten: ${state.settings.shadows ? 'an' : 'aus'}`;

    // Match-Einstellungen: Der VIP bekommt Knöpfe, alle anderen lesen mit.
    const bots = state.settings.bots;
    this.matchControls.hidden = !isVip;
    this.matchInfo.hidden = isVip;
    this.matchInfo.textContent = `${state.settings.holes} Löcher${bots > 0 ? ` · ${bots} ${bots === 1 ? 'Bot' : 'Bots'}` : ''}`;
    this.holeButtons.forEach((button, i) => button.classList.toggle('active', HOLE_COUNTS[i] === state.settings.holes));
    this.botCount.textContent = String(bots);
    this.botMinus.disabled = bots === 0;
    this.botPlus.disabled = players.length >= MAX_PLAYERS;

    const waiting = players.filter((p) => p.connected && !p.ready).map((p) => p.profile.name);
    let note: string;
    if (!isPlayer) {
      note = players.length >= MAX_PLAYERS ? 'Alle 8 Plätze sind belegt. Du schaust zu und rückst nach, sobald ein Platz frei wird.' : 'Du schaust zu.';
    } else if (isVip) {
      note = state.canStart ? 'Alle bereit – du bist 👑 und startest das Match.' : `Du bist 👑. Warte auf: ${waiting.join(', ')}`;
    } else if (!me?.ready) {
      note = 'Farbe und Golfer wählen, dann „Bereit“ tippen.';
    } else {
      note = state.canStart ? `Alle bereit – 👑 ${vip?.profile.name ?? 'der VIP'} startet das Match.` : `Warte auf: ${waiting.join(', ')}`;
    }
    this.note.textContent = note;
  }

  private stepCharacter(step: number): void {
    if (this.me?.role !== 'player') return;
    const index = Math.max(0, CHARACTERS.findIndex((c) => c.id === this.me?.profile.character));
    const next = CHARACTERS[(index + step + CHARACTERS.length) % CHARACTERS.length];
    this.onAppearance({ character: next.id });
  }

  /** Zweimal tippen entfernt jemanden – nur der VIP sieht die Knöpfe. */
  private onKick(id: string): void {
    window.clearTimeout(this.kickTimer);
    if (this.kickArmed === id) {
      this.kickArmed = null;
      this.conn.send({ t: 'kick', id });
    } else {
      this.kickArmed = id;
      this.kickTimer = window.setTimeout(() => {
        this.kickArmed = null;
        this.redraw();
      }, 4000);
    }
    this.redraw();
  }

  private redraw(): void {
    if (this.state) this.update(this.state, this.me?.id ?? null, this.room.textContent?.replace('Raum ', '') ?? '');
  }
}
