// Controller-Bildschirm: links Joystick, Mitte Minikarte (Wischen = Zielrichtung drehen),
// rechts die Aktions-Buttons bzw. im Schlag-Modus Winkel, Power-Leiste und Schlag-Button.
// Der Joystick-Zustand geht mit 30 Hz raus, Buttons sofort als Ereignis.

import { BALANCING, HELD, INPUT_SEND_RATE, ITEMS_BY_ID, PLAYER_COLORS } from '@krawall/shared';
import type {
  ButtonId,
  ControllerMode,
  DisplayToController,
  LobbyState,
  MatchPhase,
  MsgHoleResult,
  MsgMatchResult,
  MsgYou,
  RankingRow,
} from '@krawall/shared';
import type { Connection } from './connection';
import { buzz } from './device';
import { Joystick } from './joystick';
import { Minimap } from './minimap';
import { renderRanking } from './ranking';

/** So lange muss ein Item-Slot gedrückt bleiben, damit das Item weggeworfen wird (ms). */
const DROP_HOLD_MS = 650;

/** Zieldrehung in rad pro Pixel Wischen: zügig beim Laufen, fein im Schlag-Modus. */
const AIM_SENSITIVITY = 0.008;
const AIM_SENSITIVITY_SHOT = 0.0025;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

export class Pad {
  readonly root: HTMLDivElement;
  /** Wird gerufen, wenn der Spieler den Raum verlassen will. */
  onLeave: () => void = () => {};

  private readonly joystick: Joystick;
  private readonly minimap: Minimap;
  private readonly nameNode: HTMLElement;
  private readonly rank: HTMLElement;
  private readonly points: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly veilWait: HTMLElement;
  private readonly strokes: HTMLElement;
  private readonly strokesLabel: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly holeName: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly veilText: HTMLElement;
  private readonly veilSub: HTMLElement;
  private readonly veilRanking: HTMLElement;
  private readonly againButton: HTMLButtonElement;
  private readonly lobbyButton: HTMLButtonElement;
  private readonly count: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly endRoundButton: HTMLButtonElement;
  private readonly toast: HTMLElement;
  private readonly powerFill: HTMLElement;
  private readonly powerLabel: HTMLElement;
  private readonly angleNodes: HTMLElement[] = [];
  private readonly sneakButton: HTMLButtonElement;
  private readonly slotButtons: HTMLButtonElement[] = [];
  private readonly itemName: HTMLElement;
  private readonly lockAlert: HTMLElement;
  /** Gewählter Item-Slot; gehört dem Display, kurz nach eigenem Tippen gilt die eigene Wahl. */
  private slot = 0;
  private slotTouchedAt = 0;
  private lastItems = '';

  private you: MsgYou | null = null;
  private mode: ControllerMode = 'run';
  /** Aufsummierte Zieldrehung in rad; das Display wertet die Differenz aus. */
  private aim = 0;
  private held = 0;
  private seq = 0;
  private angleIndex = BALANCING.shot.defaultAngle;
  private angleTouchedAt = 0;
  private shotPressedAt: number | null = null;
  private toastTimer = 0;
  private status = '';
  private sendTimer = 0;
  private frame = 0;
  private myId: string | null = null;
  private isVip = false;
  private vipName = '';
  private phase: MatchPhase = 'playing';
  private phaseLeft = 0;
  private ranking: RankingRow[] = [];
  private holeIndex = 0;
  private holeTotal = 1;
  private holeResult: MsgHoleResult | null = null;
  private matchResult: MsgMatchResult | null = null;

  constructor(
    parent: HTMLElement,
    private readonly conn: Connection,
  ) {
    this.root = el('div', 'pad', parent);
    this.root.hidden = true;

    // ── Info-Leiste ──
    const bar = el('header', 'bar', this.root);
    const who = el('span', 'who', bar);
    el('i', 'dot', who);
    this.nameNode = el('span', '', who);
    const stats = el('span', 'stats', bar);
    this.rank = el('b', 'rank', stats, '–');
    stats.append(' Platz · ');
    this.points = el('b', '', stats, '0');
    stats.append(' P · ');
    this.strokes = el('b', '', stats, '0');
    this.strokesLabel = el('span', '', stats, ' Schläge');
    stats.append(' · Loch ');
    this.dist = el('b', '', stats, '–');
    stats.append(' m');
    this.clock = el('span', 'clock', bar);
    this.holeName = el('span', 'hole', bar);
    const leave = el('button', 'leave', bar, '☰');
    leave.addEventListener('click', () => this.menu.classList.toggle('show'));

    // ── Links: Joystick ──
    const stickZone = el('section', 'zone stick', this.root);
    el('div', 'zone-hint', stickZone, 'Laufen');
    this.joystick = new Joystick(stickZone);

    // ── Mitte: Minikarte, Wischen dreht die Zielrichtung ──
    const aimZone = el('section', 'zone aim', this.root);
    const canvas = el('canvas', 'map', aimZone);
    this.minimap = new Minimap(canvas);
    this.hint = el('div', 'zone-hint', aimZone, '↔ Wischen = umsehen');
    // Item-Slots: tippen wählt, lange drücken wirft weg; der Item-Knopf setzt das gewählte ein.
    this.itemName = el('div', 'item-name', aimZone);
    const slots = el('div', 'slots', aimZone);
    for (let i = 0; i < BALANCING.items.slots; i++) this.slotButtons.push(this.bindSlot(el('button', 'slot', slots), i));
    this.bindAim(aimZone);

    // ── Rechts: Aktionen (Laufen) ──
    const run = el('section', 'zone actions run', this.root);
    this.bindAim(run);
    this.sneakButton = this.button(run, 'btn sneak', 'Schleichen', () => this.toggleSneak());
    this.button(run, 'btn item', 'Item', () => this.useItem());
    this.button(run, 'btn club', 'Schläger', () => this.press('club'));
    this.button(run, 'btn dive', 'Hecht', () => this.press('dive'));
    this.button(run, 'btn jump', 'Sprung', () => this.press('jump'));

    // ── Rechts: Schlag-Modus ──
    const shot = el('section', 'zone actions shot', this.root);
    const angles = el('div', 'angles', shot);
    BALANCING.shot.angles.forEach((angle) => {
      const node = el('div', 'angle', angles, `${angle.deg}°`);
      el('small', '', node, angle.label);
      this.angleNodes.push(node);
    });
    this.bindAngles(angles);
    const power = el('div', 'power', shot);
    const over = el('div', 'over', power);
    over.style.left = `${100 / BALANCING.shot.overchargeMax}%`;
    this.powerFill = el('div', 'fill', power);
    const mark = el('div', 'mark', power);
    mark.style.left = `${100 / BALANCING.shot.overchargeMax}%`;
    this.powerLabel = el('div', 'label', power);
    const row = el('div', 'shot-row', shot);
    const side = el('div', 'shot-side', row);
    this.button(side, 'btn mini', 'Item', () => this.useItem());
    this.button(side, 'btn mini', 'Schläger', () => this.press('club'));
    this.button(side, 'btn mini', 'Sprung', () => this.press('jump'));
    this.button(side, 'btn mini', 'Hecht', () => this.press('dive'));
    const shotButton = el('button', 'btn shotbtn', row, 'SCHLAG');
    el('small', '', shotButton, 'halten · loslassen');
    this.bindShot(shotButton);

    // ── Überlagerungen ──
    this.veil = el('div', 'veil', this.root);
    this.veilText = el('div', 'veil-text', this.veil);
    this.veilSub = el('div', 'veil-sub', this.veil);
    this.veilRanking = el('div', 'rank-list', this.veil);
    this.veilWait = el('div', 'veil-sub veil-wait', this.veil);
    const veilButtons = el('div', 'veil-buttons', this.veil);
    this.againButton = el('button', 'again', veilButtons, 'Nochmal spielen');
    this.againButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'next' }));
    this.lobbyButton = el('button', 'again second', veilButtons, 'Zur Lobby');
    this.lobbyButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'backToLobby' }));
    // Countdown vor dem Abschlag: liegt über allem, fängt aber keine Berührung ab (umsehen geht schon).
    this.lockAlert = el('div', 'lock-alert', this.root, '⚠ Suchdackel im Anflug – Hecht!');
    this.count = el('div', 'count', this.root);
    this.toast = el('div', 'toast', this.root);

    // ── Menü: Raum verlassen, als VIP die Runde beenden ──
    this.menu = el('div', 'menu', this.root);
    const sheet = el('div', 'menu-sheet', this.menu);
    this.endRoundButton = el('button', 'menu-item end-match', sheet, '👑 Match beenden – zurück zur Lobby');
    this.endRoundButton.addEventListener('click', () => {
      this.menu.classList.remove('show');
      this.conn.send({ t: 'vip', action: 'backToLobby' });
    });
    const leaveRoom = el('button', 'menu-item danger', sheet, 'Raum verlassen');
    leaveRoom.addEventListener('click', () => {
      this.menu.classList.remove('show');
      this.onLeave();
    });
    const close = el('button', 'menu-item', sheet, 'Weiterspielen');
    close.addEventListener('click', () => this.menu.classList.remove('show'));

    this.setMode('run');
    this.highlightAngle();
  }

  // ───────────────────────── Eingabe ─────────────────────────

  private button(parent: HTMLElement, className: string, label: string, onDown: () => void): HTMLButtonElement {
    const button = el('button', className, parent, label);
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      button.classList.add('down');
      onDown();
    });
    const up = () => button.classList.remove('down');
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('pointerleave', up);
    return button;
  }

  /** Einmaliger Druck (Sprung, Hechtsprung): sofort als Ereignis senden. */
  private press(button: ButtonId): void {
    this.conn.send({ t: 'btn', b: button, d: 1 });
  }

  private toggleSneak(): void {
    this.held ^= HELD.sneak;
    const on = (this.held & HELD.sneak) !== 0;
    this.sneakButton.classList.toggle('on', on);
    this.conn.send({ t: 'btn', b: 'sneak', d: on ? 1 : 0 });
  }

  /** Gewähltes Item einsetzen. */
  private useItem(): void {
    this.conn.send({ t: 'item', a: 'use', slot: this.slot });
  }

  /** Item-Slot: kurzer Tipp wählt, langes Drücken wirft das Item weg. */
  private bindSlot(button: HTMLButtonElement, index: number): HTMLButtonElement {
    let timer = 0;
    let dropped = false;
    const clear = () => {
      window.clearTimeout(timer);
      button.classList.remove('holding');
    };
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropped = false;
      button.classList.add('holding');
      timer = window.setTimeout(() => {
        dropped = true;
        button.classList.remove('holding');
        this.conn.send({ t: 'item', a: 'drop', slot: index });
      }, DROP_HOLD_MS);
    });
    button.addEventListener('pointerup', () => {
      clear();
      if (dropped) return;
      this.slot = index;
      this.slotTouchedAt = performance.now();
      this.conn.send({ t: 'item', a: 'select', slot: index });
      this.paintSlots();
    });
    button.addEventListener('pointercancel', clear);
    button.addEventListener('pointerleave', clear);
    return button;
  }

  /** Slots neu zeichnen: Icons, Auswahl und der Name des gewählten Items. */
  private paintSlots(): void {
    const items = this.you?.items ?? [];
    this.slotButtons.forEach((button, i) => {
      const item = items[i] ? ITEMS_BY_ID.get(items[i] as string) : undefined;
      button.textContent = item ? item.icon : '';
      button.classList.toggle('filled', item !== undefined);
      button.classList.toggle('active', i === this.slot && item !== undefined);
    });
    const selected = items[this.slot] ? ITEMS_BY_ID.get(items[this.slot] as string) : undefined;
    this.itemName.textContent = selected ? selected.name : '';
  }

  /** Wischen auf freier Fläche dreht Kamera und Zielrichtung. */
  private bindAim(zone: HTMLElement): void {
    let pointer: number | null = null;
    let lastX = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (pointer !== null || (e.target as HTMLElement).closest('button, .angles')) return;
      pointer = e.pointerId;
      lastX = e.clientX;
      zone.setPointerCapture(e.pointerId);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointer) return;
      // Nach rechts wischen = nach rechts drehen = Winkel wird kleiner.
      this.aim -= (e.clientX - lastX) * (this.mode === 'shot' ? AIM_SENSITIVITY_SHOT : AIM_SENSITIVITY);
      lastX = e.clientX;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === pointer) pointer = null;
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  /** Winkelstufe: antippen oder mit dem Finger über die Reihe wischen. */
  private bindAngles(row: HTMLElement): void {
    const pick = (e: PointerEvent) => {
      const rect = row.getBoundingClientRect();
      const index = Math.floor(((e.clientX - rect.left) / rect.width) * this.angleNodes.length);
      this.setAngle(Math.min(this.angleNodes.length - 1, Math.max(0, index)));
    };
    let active = false;
    row.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      active = true;
      row.setPointerCapture(e.pointerId);
      pick(e);
    });
    row.addEventListener('pointermove', (e) => {
      if (active) pick(e);
    });
    const end = () => (active = false);
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', end);
  }

  private setAngle(index: number): void {
    this.angleTouchedAt = performance.now();
    if (index === this.angleIndex) return;
    this.angleIndex = index;
    this.highlightAngle();
    this.conn.send({ t: 'angle', i: index });
  }

  private highlightAngle(): void {
    this.angleNodes.forEach((node, i) => node.classList.toggle('active', i === this.angleIndex));
  }

  /** Schlag-Button: gedrückt halten lädt auf, loslassen schlägt. */
  private bindShot(button: HTMLButtonElement): void {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      button.setPointerCapture(e.pointerId);
      this.setShotHeld(true);
      button.classList.add('down');
    });
    const up = () => {
      this.setShotHeld(false);
      button.classList.remove('down');
    };
    button.addEventListener('pointerup', up);
    button.addEventListener('pointercancel', up);
    button.addEventListener('lostpointercapture', up);
  }

  private setShotHeld(held: boolean): void {
    if (held === ((this.held & HELD.shot) !== 0)) return;
    this.held = held ? this.held | HELD.shot : this.held & ~HELD.shot;
    this.shotPressedAt = held ? performance.now() : null;
    this.conn.send({ t: 'btn', b: 'shot', d: held ? 1 : 0 });
  }

  // ───────────────────────── Nachrichten vom Display ─────────────────────────

  onMessage(msg: DisplayToController): void {
    switch (msg.t) {
      case 'you': {
        const rankChanged = this.you?.rank !== msg.rank;
        this.you = msg;
        if (msg.mode !== this.mode) this.setMode(msg.mode);
        else if (msg.mode === 'spectate' && rankChanged) this.updateVeil();
        // Die Winkelstufe gehört dem Display; kurz nach eigenem Tippen aber nicht zurückspringen.
        if (performance.now() - this.angleTouchedAt > 400 && msg.angle !== this.angleIndex) {
          this.angleIndex = msg.angle;
          this.highlightAngle();
        }
        // Items: Der gewählte Slot gehört dem Display; kurz nach eigenem Tippen aber nicht zurückspringen.
        if (performance.now() - this.slotTouchedAt > 400) this.slot = msg.slot;
        const items = `${msg.items.join('|')}#${this.slot}`;
        if (items !== this.lastItems) {
          this.lastItems = items;
          this.paintSlots();
        }
        this.lockAlert.classList.toggle('show', msg.lock);
        this.root.classList.toggle('locked', msg.lock);
        if (msg.mode === 'stunned' && this.mode === 'stunned') this.veilText.textContent = `💫 Getroffen! ${msg.stun.toFixed(1)} s`;
        this.rank.textContent = `${msg.rank}.`;
        this.points.textContent = String(msg.score);
        this.setLeft(msg.left);
        this.strokes.textContent = String(msg.strokes);
        this.strokesLabel.textContent = msg.strokes === 1 ? ' Schlag' : ' Schläge';
        this.dist.textContent = msg.dist.toFixed(0);
        break;
      }
      case 'hole':
        this.minimap.setHole(msg);
        this.holeIndex = msg.index;
        this.holeTotal = msg.total;
        this.holeName.textContent = `${msg.index + 1}/${msg.total} ${msg.name} · Par ${msg.par}`;
        this.holeResult = null;
        this.matchResult = null;
        this.updateVeil();
        break;
      case 'holeResult':
        this.holeResult = msg;
        this.updateVeil();
        break;
      case 'matchResult':
        this.matchResult = msg;
        this.updateVeil();
        break;
      case 'fx':
        buzz(msg.k);
        // Aufblitzen für Geräte ohne Vibration (iOS Safari) – und als Bestätigung für alle.
        this.root.classList.remove('flash');
        void this.root.offsetWidth;
        this.root.classList.add('flash');
        break;
      case 'notice':
        this.showToast(msg.text);
        break;
      case 'ranking':
        this.ranking = msg.rows;
        if (this.veil.classList.contains('show') && this.phase !== 'matchResult') renderRanking(this.veilRanking, this.ranking, this.myId);
        break;
      default:
        break;
    }
  }

  /** Wer bin ich, wer ist VIP, in welcher Phase ist die Runde – kommt aus `welcome`, `lobby` und `phase`. */
  setContext(lobby: LobbyState, myId: string | null, phase: MatchPhase, left: number): void {
    const me = lobby.players.find((p) => p.id === myId);
    const vip = lobby.players.find((p) => p.isVip);
    this.myId = myId;
    this.isVip = me?.isVip === true;
    this.vipName = vip?.profile.name ?? '';
    if (phase !== this.phase) {
      // Schlussphase und Verlängerung ansagen – ab jetzt läuft die Zeit gegen einen.
      if (phase === 'finishCountdown') this.showToast(`⏱ Jemand ist im Loch – noch ${left} Sekunden!`);
      if (phase === 'overtime') this.showToast(`⏱ Verlängerung – noch ${left} Sekunden!`);
    }
    this.phase = phase;
    this.setLeft(left);
    if (me) {
      // Name und Farbe so, wie das Display sie vergeben hat (die Wunschfarbe kann belegt gewesen sein).
      const color = PLAYER_COLORS[me.profile.color].hex;
      this.root.style.setProperty('--player', color);
      this.minimap.color = color;
      this.nameNode.textContent = me.profile.name;
    }
    this.endRoundButton.hidden = !this.isVip;
    this.updateVeil();
  }

  /** Restzeit der Phase: Uhr in der Leiste, grosser Countdown vor dem Abschlag und in den letzten Sekunden. */
  private setLeft(left: number): void {
    this.phaseLeft = left;
    const running = this.phase === 'playing' || this.phase === 'finishCountdown' || this.phase === 'overtime';
    const urgent = this.phase === 'finishCountdown' || this.phase === 'overtime';
    this.clock.textContent = running ? `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    this.clock.classList.toggle('urgent', urgent);
    const big = left > 0 && (this.phase === 'holeIntro' || (urgent && left <= 10 && this.mode !== 'spectate'));
    this.count.textContent = big ? String(left) : '';
    this.count.classList.toggle('show', big);
    this.count.classList.toggle('faint', big && urgent);
    if (this.phase === 'holeResult') this.veilWait.textContent = this.waitText();
  }

  private waitText(): string {
    if (this.phase !== 'holeResult') return '';
    const what = this.holeIndex + 1 >= this.holeTotal ? 'Endstand' : 'Nächstes Loch';
    return `${what} in ${this.phaseLeft} s`;
  }

  /** Verbindungszustand anzeigen (leer = alles in Ordnung). */
  setStatus(text: string): void {
    this.status = text;
    this.updateVeil();
  }

  private setMode(mode: ControllerMode): void {
    this.mode = mode;
    this.root.dataset.mode = mode;
    // Ansicht wechselt: Ein noch gehaltener Schlag-Button gilt als losgelassen.
    if (mode !== 'shot') this.setShotHeld(false);
    this.hint.textContent = mode === 'shot' ? '↔ Wischen = fein zielen' : '↔ Wischen = umsehen';
    this.updateVeil();
  }

  private updateVeil(): void {
    let text = this.status;
    let sub = '';
    let wait = '';
    let ranking: RankingRow[] | null = null;
    let again = '';
    let toLobby = false;
    if (!text) {
      if (this.phase === 'matchResult' && this.matchResult) {
        // Endstand: wer gewonnen hat, der eigene Platz, und der VIP entscheidet, wie es weitergeht.
        const result = this.matchResult;
        const winners = result.rows.filter((row) => result.winners.includes(row.id)).map((row) => row.name);
        const won = this.myId !== null && result.winners.includes(this.myId);
        text = won ? '🏆 Du gewinnst!' : `🏆 ${winners.join(' und ')} ${winners.length === 1 ? 'gewinnt' : 'gewinnen'}!`;
        const place = result.rows.findIndex((row) => row.id === this.myId);
        if (place >= 0) sub = `Du: ${place + 1}. Platz mit ${result.rows[place].score} Punkten`;
        ranking = result.rows;
        if (this.isVip) {
          again = 'Nochmal spielen';
          toLobby = true;
        } else wait = this.vipName ? `👑 ${this.vipName} entscheidet, wie es weitergeht.` : '';
      } else if (this.phase === 'holeResult' && this.holeResult) {
        // Nach dem Loch: die eigenen Punkte mit Erklärung, darunter der Stand.
        const lines = this.holeResult.you ?? [];
        const sum = lines.reduce((total, line) => total + line.points, 0);
        const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : '0');
        text = `Loch ${this.holeIndex + 1}/${this.holeTotal}: ${signed(sum)} Punkte`;
        sub = lines.map((line) => `${line.detail} ${signed(line.points)}`).join(' · ');
        ranking = this.ranking;
        wait = this.waitText();
        if (this.isVip) again = 'Weiter';
      } else if (this.mode === 'respawn') text = '💦 Zurück zum Checkpoint …';
      else if (this.mode === 'stunned') text = '💫 Getroffen!';
      else if (this.mode === 'spectate' && this.you) {
        const strokes = `${this.you.strokes} ${this.you.strokes === 1 ? 'Schlag' : 'Schlägen'}`;
        text = `⛳ Eingelocht mit ${strokes}!`;
        sub = `${this.you.score} Punkte · ${this.you.rank}. Platz`;
        ranking = this.ranking;
        wait = 'Die anderen spielen noch …';
      }
    }
    this.veilText.textContent = text;
    this.veilSub.textContent = sub;
    this.veilWait.textContent = wait;
    this.veil.classList.toggle('show', text !== '');
    this.veilRanking.hidden = ranking === null;
    if (ranking) renderRanking(this.veilRanking, ranking, this.myId);
    this.againButton.textContent = again;
    this.againButton.classList.toggle('show', again !== '');
    this.lobbyButton.classList.toggle('show', toLobby);
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 5000);
  }

  // ───────────────────────── Takt ─────────────────────────

  start(): void {
    this.stop();
    this.sendTimer = window.setInterval(() => this.sendState(), 1000 / INPUT_SEND_RATE);
    const loop = () => {
      this.render();
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  stop(): void {
    window.clearInterval(this.sendTimer);
    cancelAnimationFrame(this.frame);
  }

  private sendState(): void {
    if (!this.conn.ready) return;
    this.conn.send({
      t: 'in',
      s: this.seq++,
      mx: Number(this.joystick.x.toFixed(2)),
      my: Number(this.joystick.y.toFixed(2)),
      ay: Number(this.aim.toFixed(4)),
      h: this.held,
    });
  }

  private render(): void {
    this.minimap.draw(this.you, this.angleIndex);
    if (this.mode !== 'shot') return;

    // Power-Leiste: beim Halten lokal mitlaufen lassen (flüssiger als die 10-Hz-Meldungen des Displays).
    const s = BALANCING.shot;
    let charge = this.you && this.you.charge >= 0 ? this.you.charge : 0;
    if (this.shotPressedAt !== null) {
      const t = (performance.now() - this.shotPressedAt) / 1000;
      const local = t <= s.chargeTime ? t / s.chargeTime : Math.min(s.overchargeMax, 1 + ((t - s.chargeTime) / s.overchargeTime) * (s.overchargeMax - 1));
      // Bestätigt das Display das Aufladen nicht (z. B. Ball inzwischen weg), bleibt die Leiste leer.
      charge = t < 0.35 || (this.you && this.you.charge >= 0) ? local : 0;
    }
    this.powerFill.style.setProperty('--p', `${(charge / s.overchargeMax) * 100}%`);
    this.powerLabel.textContent = charge > 0 ? `${Math.round(charge * 100)} %` : '';
  }
}
