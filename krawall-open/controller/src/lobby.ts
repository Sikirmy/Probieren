// Lobby auf dem Handy: links wer da ist (im Modus Teams mit Teamwahl), in der Mitte drei Reiter –
// Golfer (Farbe, Charakter), Outfit (Kosmetik) und Match (Einstellungen; ändern darf nur der VIP) –,
// rechts "Bereit" und für den VIP "Match starten".

import {
  BALANCING,
  CHARACTERS,
  COSMETICS,
  COSMETIC_SLOTS,
  COURSE_CHOICES,
  courseChoiceName,
  GAME_MODES,
  HOLE_COUNTS,
  ITEMS,
  ITEM_CATEGORIES,
  ITEM_RESPAWNS,
  MAX_PLAYERS,
  PLAYER_COLORS,
  STAT_LABELS,
  TEAMS,
  TIME_SCALES,
  describeSettings,
  isUnlocked,
  unlockText,
} from '@krawall/shared';
import type { CosmeticSlot, Cosmetics, LobbyPlayer, LobbyState, MatchSettings, PlayerStats } from '@krawall/shared';
import type { Connection } from './connection';
import { buzz } from './device';
import { EmoteButton } from './emotes';
import { sichtButton } from './sicht';
import { loadStats } from './stats';
import { phoneSoundOn, setPhoneSound } from './uisound';
import { GYRO_LABELS, gyroAvailable, gyroMode, setGyroMode, type GyroMode } from './gyro';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  parent.appendChild(node);
  return node;
}

const BUILD_LABEL = { normal: 'normal', rund: 'rund', lang: 'lang', klein: 'klein' } as const;
const HAT_LABEL = { kappe: 'Kappe', bommel: 'Bommelmütze', zylinder: 'Zylinder', schirm: 'Schirmmütze' } as const;

type Tab = 'golfer' | 'outfit' | 'match';

export class LobbyView {
  readonly root: HTMLDivElement;
  /** Spieler hat Farbe, Golfer oder Kosmetik gewählt. */
  onAppearance: (patch: { color?: number; character?: string; cosmetics?: Cosmetics }) => void = () => {};
  onLeave: () => void = () => {};

  private readonly room: HTMLElement;
  private readonly statusLine: HTMLElement;
  private readonly list: HTMLElement;
  private readonly teamBox: HTMLElement;
  private readonly swatches: HTMLButtonElement[] = [];
  /**
   * Eigene Wahl, die das Display noch nicht bestätigt hat. Schnelles Mehrfach-Tippen rechnet von hier weiter
   * statt vom alten Stand (sonst ginge jeder zweite Tipp verloren). Verfällt nach kurzer Zeit.
   */
  private pending: { character?: string; cosmetics?: Cosmetics; until: number } = { until: 0 };
  private readonly characterName: HTMLElement;
  private readonly characterInfo: HTMLElement;
  private readonly mine: HTMLElement;
  private readonly tabButtons = new Map<Tab, HTMLButtonElement>();
  private readonly pages = new Map<Tab, HTMLElement>();
  private readonly outfitRows = new Map<CosmeticSlot, { name: HTMLElement; icon: HTMLElement; lock: HTMLElement }>();
  private readonly statsLine: HTMLElement;
  private readonly matchPage: HTMLElement;
  private readonly readyButton: HTMLButtonElement;
  private readonly startButton: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly summary: HTMLElement;
  private tab: Tab = 'golfer';
  private matchKey = '';
  private state: LobbyState | null = null;
  private me: LobbyPlayer | null = null;
  private stats: PlayerStats = loadStats();
  /** Spieler-Id, bei der der VIP gerade "Raus?" bestätigen muss. */
  private kickArmed: string | null = null;
  private kickTimer = 0;
  private roomCode = '';

  constructor(
    parent: HTMLElement,
    private readonly conn: Connection,
  ) {
    this.root = el('div', 'lobby', parent);
    this.root.hidden = true;

    const bar = el('header', 'lobby-bar', this.root);
    this.room = el('span', 'lobby-room', bar);
    this.statusLine = el('span', 'lobby-status', bar);
    new EmoteButton(bar, this.root, conn);
    sichtButton(bar, 'leave sicht', conn, '📺');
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

    // ── Links: wer ist da (und Teams) ──
    const people = el('section', 'lobby-col people', this.root);
    el('h2', '', people, 'Im Raum');
    this.list = el('div', 'people-list', people);
    this.list.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button.kick') as HTMLButtonElement | null;
      if (button?.dataset.id) this.onKick(button.dataset.id);
    });
    this.teamBox = el('div', 'team-box', people);
    this.teamBox.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!button) return;
      buzz('tap');
      if (button.dataset.shuffle) this.conn.send({ t: 'team', shuffle: true });
      else if (button.dataset.team) this.conn.send({ t: 'team', team: Number(button.dataset.team) });
    });

    // ── Mitte: Reiter ──
    this.mine = el('section', 'lobby-col mine', this.root);
    const tabs = el('div', 'tabs', this.mine);
    for (const [id, label] of [
      ['golfer', '🎨 Golfer'],
      ['outfit', '👕 Outfit'],
      ['match', '⚙️ Match'],
    ] as [Tab, string][]) {
      const button = el('button', 'tab', tabs, label);
      button.addEventListener('click', () => {
        buzz('tap');
        this.showTab(id);
      });
      this.tabButtons.set(id, button);
      this.pages.set(id, el('div', `page page-${id}`, this.mine));
    }

    // Golfer: Farbe und Charakter
    const golfer = this.pages.get('golfer') as HTMLElement;
    el('h2', '', golfer, 'Deine Farbe');
    const colors = el('div', 'colors', golfer);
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
    el('h2', '', golfer, 'Dein Golfer');
    const picker = el('div', 'character', golfer);
    const prev = el('button', 'char-step', picker, '◀');
    const label = el('div', 'char-label', picker);
    this.characterName = el('b', '', label);
    this.characterInfo = el('small', '', label);
    const next = el('button', 'char-step', picker, '▶');
    prev.addEventListener('click', () => this.stepCharacter(-1));
    next.addEventListener('click', () => this.stepCharacter(1));
    el('div', 'page-hint', golfer, 'Hut, Gesicht, Outfit, Schläger und Ball-Spur: Reiter „Outfit“.');

    // Outfit: Kosmetik je Slot
    const outfit = this.pages.get('outfit') as HTMLElement;
    for (const { slot, label: slotLabel } of COSMETIC_SLOTS) {
      const row = el('div', 'outfit-row', outfit);
      el('span', 'outfit-label', row, slotLabel);
      const back = el('button', 'outfit-step', row, '◀');
      const icon = el('span', 'outfit-icon', row);
      const text = el('span', 'outfit-text', row);
      const name = el('b', '', text);
      const lock = el('small', '', text);
      const fwd = el('button', 'outfit-step', row, '▶');
      back.addEventListener('click', () => this.stepCosmetic(slot, -1));
      fwd.addEventListener('click', () => this.stepCosmetic(slot, 1));
      this.outfitRows.set(slot, { name, icon, lock });
    }
    this.statsLine = el('div', 'page-hint stats-line', outfit);

    // Match: Einstellungen (wird bei jeder Änderung neu aufgebaut)
    this.matchPage = this.pages.get('match') as HTMLElement;
    this.matchPage.addEventListener('click', (e) => this.onMatchClick(e));

    // ── Rechts: bereit / Start ──
    const go = el('section', 'lobby-col go-col', this.root);
    this.readyButton = el('button', 'ready', go);
    this.readyButton.addEventListener('click', () => {
      buzz('tap');
      if (this.me) this.conn.send({ t: 'ready', ready: !this.me.ready });
    });
    this.startButton = el('button', 'start', go, 'Match starten');
    this.startButton.addEventListener('click', () => this.conn.send({ t: 'vip', action: 'start' }));
    this.note = el('div', 'lobby-note', go);
    this.summary = el('div', 'lobby-summary', go);
    this.showTab('golfer');
  }

  /** Verbindungszustand anzeigen (leer = alles in Ordnung). */
  setStatus(text: string): void {
    this.statusLine.textContent = text;
    this.root.classList.toggle('offline', text !== '');
  }

  /** Statistik hat sich geändert (nach einem Match): Schlösser neu zeichnen. */
  refreshStats(): void {
    this.stats = loadStats();
    this.redraw();
  }

  update(state: LobbyState, myId: string | null, room: string): void {
    this.state = state;
    this.roomCode = room;
    this.me = state.players.find((p) => p.id === myId) ?? null;
    const me = this.me;
    const players = state.players.filter((p) => p.role === 'player');
    const watchers = state.players.filter((p) => p.role === 'spectator');
    const isPlayer = me?.role === 'player';
    const isVip = me?.isVip === true;
    const vip = state.players.find((p) => p.isVip);
    const teams = state.settings.mode === 'teams';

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
      if (teams && p.team !== null) dot.style.boxShadow = `0 0 0 3px ${TEAMS[p.team].hex}`;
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

    // Teams: eigenes Team wählen, VIP kann mischen.
    this.teamBox.hidden = !teams;
    if (teams) {
      this.teamBox.textContent = '';
      el('h2', '', this.teamBox, 'Teams');
      const grid = el('div', 'team-grid', this.teamBox);
      for (let t = 0; t < state.settings.teamCount; t++) {
        const info = TEAMS[t];
        const members = players.filter((p) => p.team === t).length;
        const button = el('button', `team-btn${me?.team === t ? ' active' : ''}`, grid, `${info.name} · ${members}`);
        button.style.setProperty('--team', info.hex);
        button.dataset.team = String(t);
        button.disabled = !isPlayer;
      }
      if (isVip) {
        const shuffle = el('button', 'team-shuffle', this.teamBox, '🔀 Teams mischen');
        shuffle.dataset.shuffle = '1';
      }
    }

    // Golfer
    const taken = new Set(players.filter((p) => p.id !== myId).map((p) => p.profile.color));
    this.swatches.forEach((swatch, i) => {
      swatch.classList.toggle('active', isPlayer && me?.profile.color === i);
      swatch.classList.toggle('taken', taken.has(i));
      swatch.disabled = !isPlayer || taken.has(i);
    });
    const character = CHARACTERS.find((c) => c.id === this.currentCharacter()) ?? CHARACTERS[0];
    this.characterName.textContent = character.name;
    this.characterInfo.textContent = `${BUILD_LABEL[character.build]} · ${HAT_LABEL[character.hat]}`;
    this.pages.get('golfer')?.classList.toggle('disabled', !isPlayer);
    this.pages.get('outfit')?.classList.toggle('disabled', !isPlayer);

    // Outfit
    const cosmetics = this.currentCosmetics();
    for (const { slot } of COSMETIC_SLOTS) {
      const row = this.outfitRows.get(slot);
      const def = COSMETICS[slot].find((c) => c.id === cosmetics?.[slot]) ?? COSMETICS[slot][0];
      if (!row) continue;
      row.icon.textContent = def.icon;
      row.name.textContent = def.name;
      const locked = COSMETICS[slot].filter((c) => !isUnlocked(c, this.stats));
      const free = COSMETICS[slot].length - locked.length;
      row.lock.textContent = locked.length > 0 ? `${free}/${COSMETICS[slot].length} frei · ${locked[0].icon} ${unlockText(locked[0])}` : `alle ${free} frei`;
    }
    const s = this.stats;
    const part = (key: keyof PlayerStats) => `${s[key]} ${s[key] === 1 ? STAT_LABELS[key][0] : STAT_LABELS[key][1]}`;
    this.statsLine.textContent = `Deine Bilanz: ${part('matches')} · ${part('wins')} · ${part('holes')} · ${part('knockouts')}. Mehr spielen schaltet mehr frei.`;

    // Match-Einstellungen
    this.renderMatch(state.settings, isVip, players.length);
    this.summary.textContent = [courseChoiceName(state.settings.courseId), ...describeSettings(state.settings, BALANCING)].join(' · ');

    // Bereit / Start
    this.readyButton.hidden = !isPlayer;
    this.readyButton.textContent = me?.ready ? '✔ Bereit' : 'Bereit?';
    this.readyButton.classList.toggle('on', me?.ready === true);
    this.startButton.hidden = !isVip;
    this.startButton.disabled = !state.canStart;

    const waiting = players.filter((p) => p.connected && !p.ready).map((p) => p.profile.name);
    let note: string;
    if (!isPlayer) {
      note = players.length >= MAX_PLAYERS ? 'Alle 8 Plätze sind belegt. Du schaust zu und rückst nach, sobald ein Platz frei wird.' : 'Du schaust zu.';
    } else if (isVip) {
      note = state.canStart ? 'Alle bereit – du bist 👑 und startest das Match. Regeln: Reiter „Match“.' : `Du bist 👑. Warte auf: ${waiting.join(', ')}`;
    } else if (!me?.ready) {
      note = 'Golfer und Outfit wählen, dann „Bereit“ tippen.';
    } else {
      note = state.canStart ? `Alle bereit – 👑 ${vip?.profile.name ?? 'der VIP'} startet das Match.` : `Warte auf: ${waiting.join(', ')}`;
    }
    this.note.textContent = note;
  }

  private showTab(tab: Tab): void {
    this.tab = tab;
    for (const [id, button] of this.tabButtons) button.classList.toggle('active', id === tab);
    for (const [id, page] of this.pages) page.hidden = id !== tab;
  }

  /** Reiter "Match": Knöpfe für den VIP, alle anderen lesen mit. */
  private renderMatch(settings: MatchSettings, isVip: boolean, playerCount: number): void {
    const key = `${JSON.stringify(settings)}|${isVip}|${playerCount}|${phoneSoundOn()}|${gyroMode()}`;
    if (key === this.matchKey) return;
    this.matchKey = key;
    const page = this.matchPage;
    page.textContent = '';
    page.classList.toggle('readonly', !isVip);
    if (!isVip) el('div', 'page-hint', page, 'Nur 👑 ändert die Regeln – du siehst, was gilt.');

    const row = (label: string) => {
      const r = el('div', 'set-row', page);
      el('span', 'set-label', r, label);
      return el('div', 'seg', r);
    };
    const option = (seg: HTMLElement, text: string, patch: Partial<MatchSettings>, active: boolean, disabled = false) => {
      const b = el('button', `seg-item${active ? ' active' : ''}`, seg, text);
      b.dataset.patch = JSON.stringify(patch);
      b.disabled = !isVip || disabled;
    };

    const mode = el('div', 'mode-grid', page);
    for (const m of GAME_MODES) {
      const b = el('button', `mode-card${settings.mode === m.id ? ' active' : ''}`, mode);
      el('span', 'mode-icon', b, m.icon);
      el('b', '', b, m.name);
      el('small', '', b, m.short);
      b.dataset.patch = JSON.stringify({ mode: m.id });
      b.disabled = !isVip;
    }

    el('h2', '', page, 'Kurs');
    const courses = el('div', 'mode-grid course-grid', page);
    for (const c of COURSE_CHOICES) {
      const b = el('button', `mode-card${settings.courseId === c.id ? ' active' : ''}`, courses);
      el('span', 'mode-icon', b, c.icon);
      el('b', '', b, c.name);
      el('small', '', b, c.short);
      b.dataset.patch = JSON.stringify({ courseId: c.id });
      b.disabled = !isVip;
    }

    const holes = row('Löcher');
    for (const n of HOLE_COUNTS) option(holes, String(n), { holes: n }, settings.holes === n);

    const bots = row('Bots');
    const minus = el('button', 'seg-item', bots, '−');
    minus.dataset.vip = 'removeBot';
    minus.disabled = !isVip || settings.bots === 0;
    el('span', 'seg-value', bots, String(settings.bots));
    const plus = el('button', 'seg-item', bots, '+');
    plus.dataset.vip = 'addBot';
    plus.disabled = !isVip || playerCount >= MAX_PLAYERS;

    if (settings.mode === 'teams') {
      const teams = row('Teams');
      for (const n of [2, 3, 4] as const) option(teams, String(n), { teamCount: n }, settings.teamCount === n);
      const ff = row('Eigenbeschuss');
      option(ff, 'aus', { friendlyFire: false }, !settings.friendlyFire);
      option(ff, 'an', { friendlyFire: true }, settings.friendlyFire);
    }

    if (settings.mode === 'custom') {
      const melee = row('Nahkampf');
      option(melee, 'an', { melee: true }, settings.melee);
      option(melee, 'aus', { melee: false }, !settings.melee);
      const time = row('Zeitlimit');
      for (const t of TIME_SCALES) option(time, `×${String(t).replace('.', ',')}`, { timeScale: t }, settings.timeScale === t);
      const respawn = row('Boxen');
      for (const r of ITEM_RESPAWNS) option(respawn, `${r} s`, { itemRespawn: r }, settings.itemRespawn === r);
      el('h2', '', page, 'Items (antippen = an/aus)');
      const grid = el('div', 'item-grid', page);
      for (const item of ITEMS) {
        const on = settings.items[item.id] !== false;
        const b = el('button', `item-toggle${on ? ' on' : ''}`, grid);
        b.style.setProperty('--cat', ITEM_CATEGORIES[item.category].hex);
        el('span', '', b, item.icon);
        el('small', '', b, item.name);
        b.dataset.patch = JSON.stringify({ items: { [item.id]: !on } });
        b.disabled = !isVip;
      }
      const all = el('div', 'item-all', page);
      const allOn = el('button', 'seg-item', all, 'Alle an');
      allOn.dataset.patch = JSON.stringify({ items: Object.fromEntries(ITEMS.map((i) => [i.id, true])) });
      allOn.disabled = !isVip;
      const combatOff = el('button', 'seg-item', all, 'Nur Bewegung & Golf');
      combatOff.dataset.patch = JSON.stringify({ items: Object.fromEntries(ITEMS.map((i) => [i.id, !i.combat])) });
      combatOff.disabled = !isVip;
    }

    const camera = row('Kamera');
    option(camera, 'Splitscreen', { camera: 'split' }, settings.camera === 'split');
    option(camera, 'Übersicht', { camera: 'overview' }, settings.camera === 'overview');
    const wind = row('Wind');
    option(wind, 'an', { wind: true }, settings.wind);
    option(wind, 'aus', { wind: false }, !settings.wind);
    const music = row('Musik');
    option(music, 'an', { music: true }, settings.music);
    option(music, 'aus', { music: false }, !settings.music);
    const shadows = row('Schatten');
    option(shadows, 'an', { shadows: true }, settings.shadows);
    option(shadows, 'aus', { shadows: false }, !settings.shadows);

    // Eigene Einstellung dieses Handys – für alle.
    const phone = el('div', 'set-row', page);
    el('span', 'set-label', phone, 'Töne am Handy');
    const seg = el('div', 'seg', phone);
    const on = phoneSoundOn();
    const soundOn = el('button', `seg-item${on ? ' active' : ''}`, seg, 'an');
    soundOn.dataset.phoneSound = '1';
    const soundOff = el('button', `seg-item${!on ? ' active' : ''}`, seg, 'aus');
    soundOff.dataset.phoneSound = '0';

    if (gyroAvailable()) {
      const g = el('div', 'set-row', page);
      el('span', 'set-label', g, 'Gyro-Zielen');
      const gseg = el('div', 'seg', g);
      for (const mode of ['off', 'on', 'inverted'] as const) {
        const b = el('button', `seg-item${gyroMode() === mode ? ' active' : ''}`, gseg, GYRO_LABELS[mode]);
        b.dataset.gyro = mode;
      }
    }
  }

  private onMatchClick(e: Event): void {
    const button = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!button || button.disabled) return;
    buzz('tap');
    if (button.dataset.phoneSound) {
      setPhoneSound(button.dataset.phoneSound === '1');
      this.matchKey = '';
      this.redraw();
    } else if (button.dataset.gyro) {
      // Aus dem Tipp heraus: iOS fragt hier nach der Erlaubnis für die Bewegungssensoren.
      void setGyroMode(button.dataset.gyro as GyroMode).then((mode) => {
        if (mode === 'off' && button.dataset.gyro !== 'off') window.alert('Die Bewegungssensoren wurden nicht erlaubt – Gyro-Zielen bleibt aus.');
        this.matchKey = '';
        this.redraw();
      });
    } else if (button.dataset.vip === 'addBot' || button.dataset.vip === 'removeBot') {
      this.conn.send({ t: 'vip', action: button.dataset.vip });
    } else if (button.dataset.patch) {
      this.conn.send({ t: 'settings', patch: JSON.parse(button.dataset.patch) as Partial<MatchSettings> });
    }
  }

  /** Golfer: noch unbestätigte eigene Wahl, sonst der Stand vom Display. */
  private currentCharacter(): string | undefined {
    const confirmed = this.me?.profile.character;
    if (this.pending.character === undefined || performance.now() > this.pending.until || this.pending.character === confirmed) {
      this.pending.character = undefined;
      return confirmed;
    }
    return this.pending.character;
  }

  private currentCosmetics(): Cosmetics | undefined {
    const confirmed = this.me?.profile.cosmetics;
    const mine = this.pending.cosmetics;
    if (!mine || performance.now() > this.pending.until || JSON.stringify(mine) === JSON.stringify(confirmed)) {
      this.pending.cosmetics = undefined;
      return confirmed;
    }
    return mine;
  }

  private stepCharacter(step: number): void {
    if (this.me?.role !== 'player') return;
    buzz('tap');
    const index = Math.max(0, CHARACTERS.findIndex((c) => c.id === this.currentCharacter()));
    const next = CHARACTERS[(index + step + CHARACTERS.length) % CHARACTERS.length];
    this.pending = { ...this.pending, character: next.id, until: performance.now() + 2000 };
    this.characterName.textContent = next.name;
    this.onAppearance({ character: next.id });
  }

  /** Nächstes freigeschaltetes Teil im Slot wählen (gesperrte werden übersprungen). */
  private stepCosmetic(slot: CosmeticSlot, step: number): void {
    const me = this.me;
    if (me?.role !== 'player') return;
    buzz('tap');
    const list = COSMETICS[slot];
    const current = this.currentCosmetics() ?? me.profile.cosmetics;
    let index = Math.max(0, list.findIndex((c) => c.id === current[slot]));
    for (let i = 0; i < list.length; i++) {
      index = (index + step + list.length) % list.length;
      if (isUnlocked(list[index], this.stats)) break;
    }
    if (list[index].id === current[slot]) return;
    const cosmetics = { ...current, [slot]: list[index].id };
    this.pending = { ...this.pending, cosmetics, until: performance.now() + 2000 };
    this.onAppearance({ cosmetics });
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
    if (this.state) this.update(this.state, this.me?.id ?? null, this.roomCode);
  }
}
